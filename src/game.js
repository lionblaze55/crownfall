'use strict';
// Runs one battle: steps the simulation in real time, passes events to the renderer and sound, handles
// dragging cards, and keeps two phones in step in multiplayer.
//
// Multiplayer is lockstep. Each phone sends its commands stamped with a tick a few ticks ahead (D), and
// nobody simulates a tick until both sides' commands for it have arrived. Every 40 ticks the phones compare
// a hash of the state; if they ever differ, the host sends its whole state and the guest continues from it.
//
// To keep troops moving smoothly, each phone also reports how many ticks of commands it has in hand. The one
// that's ahead runs up to 5% slower until they line up, and D grows while the other side is running short.
//
// In a boss fight both players are on side 0. The host sits in seat 0 and also plays the boss's helpers, sending their
// cards along with its own; the guest sits in seat 2.
//
// Messages: f = commands for tick n (sometimes with q, the report above), h = state hash, s = full state, emo = emote, ff = forfeit,
// bye = left, ping/pong = round-trip time.
const Battle = (() => {
  let S = null, // the simulation state
    mode = 'none',
    me = 0, // our side of the field: 0 bottom, 1 top
    seat = 0, // our hand: the same as me, or 2 as the second player of a boss fight
    ni = 0, // our index in the network arrays: 0 host, 1 guest
    ally = null, // the bot partner in a boss fight
    ai = null, // the opponent, in 'ai' mode
    ai2 = null, // plays our side too, for tests
    conn = null,
    acc = 0, // real time not simulated yet
    paused = false,
    still = false; // standing still until we play a card, in the training camp
  let theme = 'meadow',
    opts = null,
    onEnd = null,
    endShown = false,
    endTimer = 0;
  let local = [], // our commands waiting for the next tick
    seq = 0,
    pending = [], // cards played but not on the field yet, drawn as ghosts
    played = []; // every card we've played in this battle, for the weekly challenges
  // lockstep
  let D = 3, // how many ticks ahead commands are sent; follows the connection
    D0 = 3, // D at the start: no commands exist for ticks before this
    sent = -1, // last tick we sent commands for
    inp = [new Map(), new Map()], // tick -> commands, per player
    hashes = new Map(),
    rHashes = new Map(), // the other phone's hashes
    stallT = 0, // how long we've been waiting for the other side
    desyncs = 0,
    lastRecv = 0,
    rtt = 0; // round-trip time in ms
  let got = -1, // last tick the other side's commands arrived for
    spare = 0, // how many ticks of their commands we have in hand, averaged
    low = [9, 9], // the least we had in hand, in this second and the one before
    lowT = 0,
    pace = 1, // clock speed that brings the two phones in line
    dT = 0, // time since D last changed
    easy = 0; // reports in a row with plenty in hand
  // What the renderer needs besides the simulation: selection, drag, messages.
  const ui = {
    me: 0,
    theme: 'meadow',
    sel: null,
    drag: null,
    pending: [],
    pendingCost: 0,
    toast: null,
    pausable: false,
    oppAvatar: null,
    oppSub: '',
    netInfo: '',
    netWarn: false,
    shake: true,
    noHud: false,
    lesson: false, // no clock and no crown count
    spots: [], // circles on the field to put a card in: { x, y, r }
  };
  let demo = null,
    auto = null,
    lesson = false; // is this a lesson of the training camp?

  // Starts a battle. o.mode is 'ai' or 'net'; o.me is the side this player controls; o.onEnd gets the result. The other
  // fields go to Sim.create or the HUD.
  function start(o) {
    opts = o;
    mode = o.mode;
    me = o.me || 0;
    seat = o.seat || me;
    ni = seat ? 1 : 0;
    theme = o.theme || 'meadow';
    S = Sim.create({
      seed: o.seed,
      decks: o.decks,
      names: o.names,
      mods: o.mods,
      erate: o.erate,
      startE: o.startE,
      lanes: o.lanes,
      len: o.len,
      rules: o.rules,
      feat: o.feat,
      arena: regionOf(theme).id,
      perks: o.perks,
      boss: o.boss,
    });
    lesson = !!o.lesson;
    ally = null;
    R.clear();
    acc = 0;
    paused = still = false;
    endShown = false;
    endTimer = 0;
    local = [];
    pending = [];
    seq = 0;
    played = [];
    ai = null;
    ai2 = null;
    if (mode === 'ai' && o.boss) ally = new AIPlayer(0, o.allyProf, { seat: 2 });
    if (mode === 'ai' || (o.boss && ni === 0))
      ai = new AIPlayer(1, o.aiProf, {
        passive: o.passive,
        onEmote: o.boss
          ? null
          : s => {
              R.bubble(1, s);
              Sound.play('emote');
            },
      });
    Object.assign(ui, {
      me,
      seat,
      theme,
      sel: null,
      drag: null,
      pending: [],
      pendingCost: 0,
      toast: null,
      pausable: true, // the top-left menu button. Its menu pauses a match against the computer, not one against a friend.
      oppAvatar: o.oppAvatar || null,
      oppSub: o.oppSub || '',
      netInfo: '',
      netWarn: false,
      noHud: false,
      lesson,
      spots: [],
    });
    onEnd = o.onEnd || null;
    if (mode === 'net') {
      conn = o.conn;
      D = D0 = o.delay || 3;
      got = D - 1;
      spare = D;
      low = [9, 9];
      lowT = dT = easy = 0;
      pace = 1;
      sent = D - 1;
      inp = [new Map(), new Map()];
      hashes.clear();
      rHashes.clear();
      stallT = 0;
      desyncs = 0;
      lastRecv = performance.now();
      conn.setHandler(onNet);
      conn.onclose = r => {
        if (S && !S.over) {
          finish(-2, r || 'Opponent disconnected');
        }
      };
    }
    if (lesson) return;
    Sound.music('battle', { dark: ['eclipse', 'storm', 'boneyard', 'volcano', 'marsh', 'lava'].indexOf(o.theme) >= 0 });
    Sound.setIntense(0);
    Sound.ambience(o.theme || 'meadow');
    R.banner('FIGHT!', '#f39a4a', 1.2);
    setTimeout(() => Sound.play('horn', 0.55), 100);
  }
  // Ends the battle and lets go of the connection.
  function stop() {
    S = null;
    mode = 'none';
    ai = null;
    if (conn) {
      conn.onclose = null;
    }
  }
  // Is a battle running?
  function active() {
    return !!S && mode !== 'none';
  }

  // --------- network messages during battle
  function onNet(m) {
    lastRecv = performance.now();
    if (!S) {
      if (opts && opts.onNetIdle) opts.onNetIdle(m);
      return;
    }
    switch (m.t) {
      case 'f':
        inp[1 - ni].set(
          m.n,
          (m.c || []).map(c => ({ p: S.boss ? (ni === 1 ? (c.p === 1 ? 1 : 0) : 2) : 1 - me, c: c.c, x: c.x, y: c.y, s: c.s })),
        );
        got = Math.max(got, m.n);
        if (Array.isArray(m.q) && m.q.length === 3 && m.q.every(Number.isFinite)) adjust(m.q);
        break;
      case 'h':
        rHashes.set(m.n, m.h);
        checkHash(m.n);
        break;
      case 's':
        if (ni === 1) applySnap(m);
        break;
      case 'emo':
        R.bubble(S.boss ? 0 : 1 - me, String(m.s).slice(0, 24));
        Sound.play('emote');
        break;
      case 'ping':
        conn.send({ t: 'pong', ts: m.ts });
        break;
      case 'pong':
        rtt = performance.now() - m.ts;
        break;
      case 'bye':
        finish(-2, S.boss ? 'Your partner left' : 'Opponent left the match');
        break;
      case 'ff':
        if (S.boss) finish(1, 'Your partner gave up');
        else finish(me, 'Opponent forfeited');
        break;
      default:
        if (opts && opts.onNetIdle) opts.onNetIdle(m);
    }
  }
  // Uses the other phone's report: the least and the average number of ticks it had in hand, and its D.
  function adjust([theirLow, theirSpare, theirD]) {
    // both sides see the same network delay, so what's left of the difference is how far we're ahead
    const ahead = (theirSpare - spare - (D - theirD)) / 2;
    pace = 1 - Math.max(-0.05, Math.min(0.05, ahead * 0.04));
    easy = theirLow > 2.5 ? easy + 1 : 0;
    if (theirLow < 0.6 && D < 12 && dT > 1) {
      D++;
      dT = 0;
    } else if (easy > 40 && D > 3) {
      D--;
      easy = 0;
    }
  }
  // Keeps track of how many ticks of commands we have in hand.
  function measure(dt) {
    const n = got + 1 - S.tick - acc / DT;
    spare += (n - spare) * Math.min(1, dt * 2);
    low[0] = Math.min(low[0], n);
    lowT += dt;
    dT += dt;
    if (lowT > 1) {
      low = [n, low[0]];
      lowT = 0;
    }
  }
  // Compares both phones' hashes for tick n once both are in. On a mismatch the host sends its state.
  function checkHash(n) {
    if (!hashes.has(n) || !rHashes.has(n)) return;
    if (hashes.get(n) !== rHashes.get(n)) {
      desyncs++;
      if (ni === 0) conn.send({ t: 's', n: S.tick, st: Sim.serialize(S) });
    }
    hashes.delete(n);
    rHashes.delete(n);
  }
  // Guest: replaces the state with the host's, then re-runs the ticks it was ahead by.
  function applySnap(m) {
    const cur = S.tick;
    const NS = Sim.restore(m.st);
    // re-simulate forward if we were ahead
    while (NS.tick < cur) {
      const T = NS.tick;
      Sim.step(NS, cmdsFor(T));
      NS.ev = [];
    }
    S = NS;
    desyncs++;
  }
  // Both players' commands for tick T.
  function cmdsFor(T) {
    return (inp[0].get(T) || []).concat(inp[1].get(T) || []);
  }

  // --------- frame
  function frame(dt) {
    if (!S) return;
    if (ui.toast) {
      ui.toast.t -= dt;
      if (ui.toast.t <= 0) ui.toast = null;
    }
    if (!paused && !S.over) {
      acc += mode === 'net' ? dt * pace : dt;
      let steps = 0;
      if (mode === 'net') {
        const maxSteps = 6;
        let stalled = false;
        while (acc >= DT && steps < maxSteps) {
          const T = S.tick;
          if (auto && sent < T + D) {
            const c = auto.tick(S);
            if (c) local.push({ p: seat, c: c.c, x: c.x, y: c.y, s: seq++ });
          }
          if (ai && sent < T + D) {
            const c = ai.tick(S);
            if (c) local.push({ p: 1, c: c.c, x: c.x, y: c.y, s: seq++ });
          }
          while (sent < T + D) {
            sent++;
            const cs = local.splice(0);
            inp[ni].set(sent, cs);
            const m = { t: 'f', n: sent, c: cs.map(c => ({ p: S.boss ? c.p : undefined, c: c.c, x: c.x, y: c.y, s: c.s })) };
            if (sent % 5 === 0) m.q = [Math.min(...low), spare, D].map(v => Math.round(v * 100) / 100);
            conn.send(m);
          }
          if (T >= D0 && !inp[1 - ni].has(T)) {
            stalled = true;
            break;
          }
          doStep(cmdsFor(T));
          if (T > 700) {
            inp[0].delete(T - 700);
            inp[1].delete(T - 700);
          }
          if (S.tick % 40 === 0) {
            hashes.set(S.tick, Sim.hash(S));
            conn.send({ t: 'h', n: S.tick, h: hashes.get(S.tick) });
            checkHash(S.tick);
          }
          acc -= DT;
          steps++;
          if (S.over) break;
        }
        // waiting: hold the clock too, so play goes on from here instead of jumping ahead
        if (stalled) {
          stallT += dt;
          acc = Math.min(acc, DT);
        } else stallT = 0;
        measure(dt);
        ui.netWarn = stallT > 0.6;
        ui.netInfo =
          (stallT > 0.6 ? 'Waiting for opponent… ' : '') +
          (rtt ? Math.round(rtt) + 'ms' : '') +
          (desyncs ? ' · resync ' + desyncs : '');
        if (stallT > 12) finish(-2, 'Connection lost');
        if (Math.random() < dt / 2) conn.send({ t: 'ping', ts: performance.now() });
      } else {
        if (local.length) still = false;
        else if (still) acc = 0;
        while (acc >= DT && steps < 5) {
          const cs = local.splice(0);
          if (ai) {
            const c = ai.tick(S);
            if (c) {
              c.p = 1;
              cs.push(c);
            }
          }
          if (ai2) {
            const c = ai2.tick(S);
            if (c) {
              c.p = 0;
              cs.push(c);
            }
          }
          if (ally) {
            const c = ally.tick(S);
            if (c) {
              c.p = 2;
              cs.push(c);
            }
          }
          doStep(cs);
          acc -= DT;
          steps++;
          if (S.over) break;
        }
        if (acc > DT * 5) acc = DT * 5;
      }
    }
    // pending (issued but not executed) commands
    ui.pending = pending.map(p => p.c);
    ui.pendingCost = pending.reduce((a, p) => a + CARDS[p.c].cost, 0);
    const alpha = paused || S.over ? 1 : Math.min(1, acc / DT);
    R.frame(S, alpha, paused ? 0 : dt, ui);
    if (S.over && !endShown) {
      endTimer += dt;
      if (endTimer > 1.6) {
        endShown = true;
        showEnd();
      }
    }
  }
  // One simulation tick, plus the effects and sounds for what happened in it.
  function doStep(cmds) {
    Sim.step(S, cmds);
    const ev = S.ev;
    S.ev = [];
    // clear executed pendings
    pending = pending.filter(p => p.tick > S.tick - 1);
    if (ev.length) {
      R.onEvents(ev, S);
      sounds(ev);
      for (const e of ev) if (e.e === 'play' && e.seat === seat) played.push(e.card);
      if (opts && opts.onEv) opts.onEv(ev, S);
    }
    if (S.tick === S.x2T) Sound.setIntense(1);
  }
  // Plays the sounds for a batch of events.
  function sounds(ev) {
    Sound.events(ev, S, me);
  }

  // Ends the match for a reason outside the rules (forfeit, lost connection). winner -2 means nobody.
  function finish(winner, reason) {
    if (!S || S.over) return;
    S.over = true;
    S.winner = winner;
    S.reason = reason;
    endTimer = 1.0;
  }
  // Hands the result to the results screen.
  function showEnd() {
    Sound.play(S.winner === me ? 'win' : S.winner === -1 ? 'crown' : 'lose');
    if (onEnd)
      onEnd({ winner: S.winner, me, crowns: [S.players[0].crowns, S.players[1].crowns], reason: S.reason, mode, S, played });
  }

  // --------- commands
  // Short message over the battlefield, like "Not enough mana!".
  function toast(s) {
    ui.toast = { s, t: 1.6 };
    Sound.play('error');
  }
  // Plays the card in a hand slot at a spot, if it's affordable and allowed there. The simulation checks again when the
  // command runs.
  function tryDeploy(slot, wx, wy, how) {
    if (!S || S.over || paused) return false;
    const P = S.players[seat],
      id = P.hand[slot];
    if (!id) return false;
    const d = CARDS[id];
    if (pending.some(p => p.c === id)) return false;
    const el = P.e / EU - ui.pendingCost;
    if (el + 1e-9 < d.cost) {
      toast('Not enough mana!');
      return false;
    }
    if (!Sim.canDeploy(S, me, id, wx, wy)) {
      toast(d.type === 'spell' ? 'Out of bounds' : "Can't deploy there");
      return false;
    }
    // in a lesson it may not be what was asked for
    const no = lesson && opts.guard(id, wx, wy, how);
    if (no) {
      Pell.note(no);
      return false;
    }
    const c = { p: seat, c: id, x: wx, y: wy, s: seq++ };
    local.push(c);
    pending.push({ c: id, tick: mode === 'net' ? Math.max(S.tick, sent + 1) : S.tick });
    ui.sel = null;
    Sound.play('card');
    return true;
  }
  // Shows an emote and sends it to the other player.
  function emote(s) {
    if (!S) return;
    R.bubble(me, s);
    Sound.play('emote');
    if (mode === 'net' && conn) conn.send({ t: 'emo', s });
  }

  // --------- input
  // Snaps a drop position: troops and buildings to tile centres, spells to quarter tiles.
  function snap(def, wx, wy) {
    if (def.type === 'spell')
      return [
        Math.round(Math.min(AW - 0.5, Math.max(0.5, wx)) * 4) / 4,
        Math.round(Math.min(AH - 0.5, Math.max(0.5, wy)) * 4) / 4,
      ];
    return [Math.min(AW - 0.5, Math.max(0.5, Math.floor(wx) + 0.5)), Math.min(AH - 0.5, Math.max(0.5, Math.floor(wy) + 0.5))];
  }
  // Is the point inside this HUD rectangle?
  function hit(r, x, y) {
    return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
  }
  // Is this screen point over the battlefield?
  function inArena(x, y) {
    if (y > R.L.panelY - 4 || y < R.L.top) return false;
    const w = R.pick(x, y);
    return w.x >= -0.6 && w.x <= AW + 0.6 && w.y >= -0.6 && w.y <= AH + 0.6;
  }
  // Moves the dragged card. Troops land a little above the finger so it doesn't hide them.
  function updateDrag(x, y) {
    const dg = ui.drag;
    dg.sx = x;
    dg.sy = y;
    if (Math.hypot(x - dg.x0, y - dg.y0) > 9) dg.moved = true;
    const lift = dg.def.type === 'spell' ? 0 : R.S * 1.1;
    dg.overArena = dg.moved && inArena(x, y - lift);
    const pw = R.pick(x, y - lift);
    const [wx, wy] = snap(dg.def, pw.x, pw.y);
    dg.wx = wx;
    dg.wy = wy;
    dg.valid = Sim.canDeploy(S, me, dg.card, wx, wy);
  }
  // Finger down: pause or menu button, pick up a card, or place the card that was tapped before.
  function down(x, y) {
    if (!S || S.over) return;
    if (ui.pausable && hit(R.L.pause, x, y)) {
      if (window.UI) UI.pause();
      return;
    }
    for (let i = 0; i < 4; i++) {
      if (hit(R.L.cards[i], x, y - (ui.sel === i ? -10 : 0))) {
        const id = S.players[seat].hand[i];
        if (!id) return;
        ui.drag = { slot: i, card: id, def: CARDS[id], x0: x, y0: y, sx: x, sy: y, moved: false, overArena: false, valid: false };
        Sound.play('click', 0.6);
        return;
      }
    }
    if (ui.sel !== null && inArena(x, y)) {
      const id = S.players[seat].hand[ui.sel],
        d = CARDS[id];
      if (!d) return;
      const pw = R.pick(x, y);
      const [wx, wy] = snap(d, pw.x, pw.y);
      tryDeploy(ui.sel, wx, wy, 'tap');
    }
  }
  // Finger moved.
  function move(x, y) {
    if (ui.drag) updateDrag(x, y);
  }
  // Finger up: drop the dragged card, or select it if it was only tapped.
  function up(x, y) {
    const dg = ui.drag;
    if (!dg) return;
    updateDrag(x, y);
    ui.drag = null;
    if (dg.overArena) {
      if (!tryDeploy(dg.slot, dg.wx, dg.wy, 'drag')) ui.sel = lesson ? null : dg.slot; // still picked up, for another try
    } else if (!dg.moved) {
      ui.sel = ui.sel === dg.slot ? null : dg.slot;
    }
  }
  // The system took the touch away.
  function cancelDrag() {
    ui.drag = null;
  }

  // --------- background demo battle for menus
  // One frame of a bot-against-bot match behind the menus. Restarts itself when it ends.
  function demoFrame(dt) {
    if (!demo || demo.S.over || demo.S.tick > 3000) {
      const a = STAGES[Math.floor(Math.random() * STAGES.length)],
        b = STAGES[Math.floor(Math.random() * STAGES.length)];
      demo = {
        S: Sim.create({ seed: Math.floor(Math.random() * 1e9), decks: [a.deck, b.deck], names: ['A', 'B'] }),
        a0: new AIPlayer(0, Object.assign({}, b.ai, { aggro: 6.5 })),
        a1: new AIPlayer(1, Object.assign({}, a.ai, { aggro: 6.5 })),
        acc: 0,
        theme: a.theme,
      };
      R.clear();
    }
    demo.acc += dt;
    let n = 0;
    while (demo.acc >= DT && n < 4) {
      const cs = [];
      const c0 = demo.a0.tick(demo.S);
      if (c0) {
        c0.p = 0;
        cs.push(c0);
      }
      const c1 = demo.a1.tick(demo.S);
      if (c1) {
        c1.p = 1;
        cs.push(c1);
      }
      Sim.step(demo.S, cs);
      const ev = demo.S.ev;
      demo.S.ev = [];
      R.onEvents(ev, demo.S);
      demo.acc -= DT;
      n++;
    }
    R.frame(demo.S, Math.min(1, demo.acc / DT), dt, { me: 0, theme: demo.theme, noHud: true, shake: false });
  }
  // Forgets the demo match.
  function resetDemo() {
    demo = null;
  }

  return {
    start,
    stop,
    active,
    frame,
    down,
    move,
    up,
    cancelDrag,
    emote,
    demoFrame,
    resetDemo,
    get S() {
      return S;
    },
    get mode() {
      return mode;
    },
    get me() {
      return me;
    },
    get ui() {
      return ui;
    },
    pause(v) {
      if (mode === 'ai') paused = v;
    },
    get paused() {
      return paused;
    },
    forfeit() {
      if (!S || S.over) return;
      if (mode === 'net' && conn) conn.send({ t: 'ff' });
      finish(1 - me, 'Forfeit');
      endTimer = 1.6;
    },
    ff(n) {
      for (let i = 0; i < n && S && !S.over; i++) {
        const cs = local.splice(0);
        if (ai) {
          const c = ai.tick(S);
          if (c) {
            c.p = 1;
            cs.push(c);
          }
        }
        if (ai2) {
          const c = ai2.tick(S);
          if (c) {
            c.p = 0;
            cs.push(c);
          }
        }
        if (ally) {
          const c = ally.tick(S);
          if (c) {
            c.p = 2;
            cs.push(c);
          }
        }
        doStep(cs);
      }
    },
    // The comeback powers we can pick from right now, or null.
    get offer() {
      return S && !S.over ? S.players[seat].offer : null;
    },
    pickPower(id) {
      if (S && !S.over) local.push({ p: seat, c: '!' + id, x: 0, y: 0, s: seq++ });
    },
    // For the training camp: time stops until we play a card.
    hold(v) {
      still = v;
    },
    setAi2(prof) {
      ai2 = prof ? new AIPlayer(0, prof) : null;
    },
    setAuto(prof) {
      auto = prof ? new AIPlayer(me, prof, { seat }) : null;
    },
    get desyncs() {
      return desyncs;
    },
  };
})();
