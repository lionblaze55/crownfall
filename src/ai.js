'use strict';
// The computer opponent. It plays by the same rules as a person: it sees the same state, pays for its
// cards and goes through Sim.canDeploy. Difficulty comes from its profile:
//   think   seconds between decisions
//   react   seconds before it notices a new threat
//   err     chance of careless plays, and noise in its choices
//   aggro   mana it saves up before starting an attack
//   jitter  how far off its placements are, in tiles
//   smart   how often it sees good spell plays and supports a push
class AIPlayer {
  // pid: which side it plays (0 or 1). prof: the difficulty profile above. opts.passive makes a dummy that never plays.
  constructor(pid, prof, opts) {
    this.p = pid;
    this.seat = (opts && opts.seat) || pid; // whose hand it plays: 2 for the partner in a boss fight
    this.prof = Object.assign({ think: 1.5, react: 1.2, err: 0.2, aggro: 8.5, jitter: 0.8, smart: 0.5 }, prof || {});
    this.timer = Math.round(TICK * (1.5 + Math.random()));
    this.seen = new Map();
    this.passive = !!(opts && opts.passive);
    this.onEmote = (opts && opts.onEmote) || null;
    this.lastEmote = -999;
  }
  // World y to local y, so the AI can always think of itself as the bottom player.
  ly(y) {
    return this.p === 0 ? y : AH - y;
  }
  // Local y back to world y.
  wy(ly) {
    return this.p === 0 ? ly : AH - ly;
  }
  // Called every tick. Returns a command {c: card, x, y}, or null.
  tick(S) {
    if (this.passive || S.over) return null;
    Sim.useLanes(S);
    for (const ev of S.ev) this.react(S, ev);
    const power = this.pickPower(S);
    if (power) return power;
    if (--this.timer > 0) return null;
    this.timer = Math.max(3, Math.round(this.prof.think * (0.6 + Math.random() * 0.8) * TICK));
    try {
      return this.decide(S);
    } catch (e) {
      console.warn('AI', e);
      return null;
    }
  }
  // After losing a tower: thinks for a moment, then picks the comeback power that helps most right now.
  pickPower(S) {
    const o = this.me(S).offer;
    if (!o) {
      this.offerT = 0;
      return null;
    }
    this.offerT = (this.offerT || 0) + 1;
    if (this.offerT < TICK * (1 + this.prof.react)) return null;
    this.offerT = 0;
    const troops = S.ents.filter(e => e.k === 'troop'),
      foes = troops.filter(e => e.owner !== this.p && !e.air && this.ly(e.y) > 17).reduce((a, e) => a + this.costShare(e), 0),
      own = troops.filter(e => e.owner === this.p).reduce((a, e) => a + this.costShare(e), 0);
    const v = {
      surge: this.elixir(S) < 6.5 ? 4 : 1,
      wall: foes > 2 ? 3.5 : 2.5,
      guard: 3,
      masons: 3,
      quake: foes,
      rally: own * 0.6,
    };
    const best = o.slice().sort((a, b) => v[b] - v[a])[Math.random() < this.prof.err ? 2 : 0];
    return { c: '!' + best, x: 0, y: 0 };
  }
  // Sends an emote now and then when a tower falls, the match ends or it plays a card.
  react(S, ev) {
    if (!this.onEmote || S.tick - this.lastEmote < TICK * 6) return;
    const tw = this.prof.taunts || ['Ha!', 'Wow!', 'Grr!', '...'];
    if (ev.e === 'towerdown' && Math.random() < 0.7) {
      this.lastEmote = S.tick;
      this.onEmote(ev.owner === this.p ? tw[3] : tw[0]);
    } else if (ev.e === 'end') {
      this.lastEmote = S.tick;
      this.onEmote(ev.winner === this.p ? tw[0] : tw[2]);
    } else if (ev.e === 'play' && ev.p === this.p && Math.random() < 0.04) {
      this.lastEmote = S.tick;
      this.onEmote(tw[1]);
    }
  }
  // ---- helpers
  me(S) {
    return S.players[this.seat];
  }
  // Mana as a whole-ish number (the simulation counts in 1/56ths).
  elixir(S) {
    return this.me(S).e / EU;
  }
  // This opponent's standing towers, and the player's.
  myTowers(S) {
    return S.ents.filter(e => e.k === 'tower' && e.owner === this.p);
  }
  enemyTowers(S) {
    return S.ents.filter(e => e.k === 'tower' && e.owner !== this.p);
  }
  // Finds a legal spot near (x, local y), adding this opponent's jitter. Troops back off towards their own side until
  // one fits.
  place(S, cid, x, ly) {
    const j = this.prof.jitter;
    let tries = 0,
      X = x,
      LY = ly;
    while (tries < 8) {
      const xx = Math.round((X + (Math.random() - 0.5) * j * (tries ? 0.5 : 1)) * 2) / 2;
      const yy = Math.round((LY + (Math.random() - 0.5) * j * (tries ? 0.5 : 1)) * 2) / 2;
      const cx = Math.min(17.5, Math.max(0.5, xx)),
        cy = this.wy(Math.min(31.5, Math.max(0.5, yy)));
      if (Sim.canDeploy(S, this.p, cid, cx, cy)) return { c: cid, x: cx, y: cy };
      tries++;
      if (CARDS[cid].type !== 'spell') {
        LY = Math.max(LY, 17.5) + 0.5;
        X = X + (X < 9 ? 0.5 : -0.5);
      }
    }
    return null;
  }
  // Which way the middle of the arena is from x: 1, -1, or this opponent's own fixed choice when x is the middle.
  inward(x) {
    if (this.side === undefined) this.side = Math.random() < 0.5 ? -1 : 1;
    return x < 8.9 ? 1 : x > 9.1 ? -1 : this.side;
  }
  // An x beside lane x that isn't hidden behind the king tower, for troops that start from the back row.
  backX(lx) {
    const x = lx + this.inward(lx) * 1.5;
    if (x > 6.5 && x < 11.5) return lx < 8.9 ? 6.5 : lx > 9.1 ? 11.5 : 9 + this.side * 3;
    return x;
  }
  // What one unit is worth in mana: a third of the card's cost for a group of three.
  costShare(e) {
    const d = UNITS[e.card];
    if (!d) return 0;
    const c = d.cost || 0.5;
    return c / (d.count || 1);
  }

  // One decision. In order: careless mistakes, finishing off a low tower with a spell, defending, healing, investing in
  // an Amber Well, supporting a push, starting an attack.
  decide(S) {
    const P = this.me(S),
      el = this.elixir(S);
    const hand = P.hand.map(c => ({ c, d: CARDS[c] }));
    const afford = hand.filter(h => h.d.cost <= el + 1e-9);
    const enemies = S.ents.filter(e => e.owner !== this.p && e.k !== 'tower' && e.hp > 0 && !Sim.hidden(S, e));
    const mine = S.ents.filter(e => e.owner === this.p && e.k === 'troop' && e.hp > 0);

    // dumb mistakes for easier opponents
    if (Math.random() < this.prof.err * 0.5 && afford.length && el >= 4) {
      const h = afford[Math.floor(Math.random() * afford.length)];
      if (h.d.type !== 'spell') return this.place(S, h.c, 1.5 + Math.random() * 15, 18 + Math.random() * 12);
    }

    // ---- threats on my side
    const now = S.tick;
    const threats = [];
    for (const e of enemies) {
      const ly = this.ly(e.y);
      if (ly < 12.5 && e.k === 'troop') continue;
      if (e.k === 'bld' && ly < 16) continue;
      if (!this.seen.has(e.id)) this.seen.set(e.id, now);
      if (now - this.seen.get(e.id) < this.prof.react * TICK) continue;
      threats.push(e);
    }
    if (this.seen.size > 400) this.seen.clear();
    const tCost = threats.reduce((a, e) => a + this.costShare(e), 0);

    // finisher spells on low towers
    if (Math.random() < this.prof.smart) {
      for (const h of afford) {
        if (h.d.type !== 'spell' || !h.d.dmg) continue;
        const tot = h.d.dmg * h.d.tmul * (h.d.waves || 1) * S.players[this.p].mul.dmg;
        for (const t of this.enemyTowers(S)) {
          if (t.hp > 0 && t.hp <= tot * 0.97 && (!t.king || this.me(S).crowns >= 0)) return { c: h.c, x: t.x, y: t.y };
        }
      }
    }

    if (threats.length && tCost >= 1.2) {
      const r = this.defend(S, afford, threats, tCost, el);
      if (r) return r;
      // can't answer yet - save up unless leaking
      if (el < 9.5) return null;
    }

    // ---- heal a battered push
    const mend = afford.find(h => h.d.heal);
    if (mend && Math.random() < this.prof.smart + 0.2) {
      const hurtU = mine.filter(u => u.hp < u.maxHp * 0.7 && u.maxHp - u.hp > 250);
      if (hurtU.length) {
        let best = null;
        for (const c of hurtU) {
          let v = 0;
          for (const u of mine) {
            const dx = u.x - c.x,
              dy = u.y - c.y;
            if (dx * dx + dy * dy <= 9) v += Math.min(u.maxHp - u.hp, 560);
          }
          if (!best || v > best.v) best = { v, c };
        }
        if (best && best.v >= 700)
          return { c: mend.c, x: Math.round(best.c.x * 2) / 2, y: Math.round((best.c.y + (this.p === 0 ? -1 : 1)) * 2) / 2 };
      }
    }
    // ---- drum up a push that has reached the enemy's side
    const drums = afford.find(h => h.d.rage);
    if (drums && Math.random() < this.prof.smart) {
      const front = mine.filter(u => this.ly(u.y) < 15 && u.rage <= 0);
      let best = null;
      for (const c of front) {
        let v = 0;
        for (const u of front) {
          const dx = u.x - c.x,
            dy = u.y - c.y;
          if (dx * dx + dy * dy <= 9) v += this.costShare(u);
        }
        if (!best || v > best.v) best = { v, c };
      }
      if (best && best.v >= 5)
        return { c: drums.c, x: Math.round(best.c.x * 2) / 2, y: Math.round((best.c.y + (this.p === 0 ? -1 : 1)) * 2) / 2 };
    }
    // ---- invest in a sap pump when things are calm
    const pump = afford.find(h => h.d.tags.includes('econ'));
    if (pump && !threats.length && el >= 8 && S.tick < S.regT && this.myTowers(S).length === S.lanes + 1 && Math.random() < 0.6) {
      return this.place(S, pump.c, 9 + (Math.random() < 0.5 ? -3 : 3), 30.5);
    }

    // ---- offense
    const push = mine.filter(u => this.ly(u.y) < 20);
    const pushCost = push.reduce((a, e) => a + this.costShare(e), 0);
    if (push.length && pushCost >= 3 && el >= 3) {
      const tank = push.reduce((b, u) => (!b || u.maxHp > b.maxHp ? u : b), null);
      const sup = afford.filter(
        h =>
          h.d.type === 'troop' &&
          (h.d.tags.includes('support') ||
            h.d.tags.includes('ranged') ||
            h.d.tags.includes('splash') ||
            h.d.tags.includes('dps')) &&
          !h.d.tags.includes('tank'),
      );
      if (sup.length && tank && Math.random() < 0.5 + this.prof.smart * 0.4) {
        const h = sup[Math.floor(Math.random() * sup.length)];
        const tly = this.ly(tank.y);
        return this.place(S, h.c, tank.x, Math.max(17.5, tly + 2.5));
      }
      // spell support when enemy defenders cluster near our tank
      const sp = afford.filter(h => h.d.type === 'spell' && h.d.dmg);
      for (const h of sp) {
        const r = this.bestSpell(
          S,
          h,
          enemies.filter(e => this.ly(e.y) < 17),
        );
        if (r && r.v >= h.d.cost * 1.1) return r.cmd;
      }
    }

    if (el >= this.prof.aggro || el >= 9.8) {
      return this.attack(S, afford, el);
    }
    return null;
  }

  // Which lane to attack: the one with the weakest tower, otherwise a favourite it sticks to.
  laneChoice(S) {
    const up = S.br ? S.br.findIndex(b => b.d <= 0 && b.c <= 0) : -1;
    if (S.br && S.br.some(b => b.d > 5 * TICK) && up >= 0) return up; // one bridge is down: use the other
    const et = this.enemyTowers(S).filter(t => !t.king);
    if (et.length === 0) return Math.floor(Math.random() * BR.length);
    if (et.length === 1) return et[0].lane;
    const by = et.slice().sort((a, b) => a.hp - b.hp);
    if (by[1].hp - by[0].hp > 200) return by[0].lane;
    if (this.lane === undefined || !et.some(t => t.lane === this.lane))
      this.lane = et[Math.floor(Math.random() * et.length)].lane;
    return this.lane;
  }
  // Starts a push: a siege building, a tower-hunter at the bridge, a tank from the back, or the cheapest troop to cycle
  // cards.
  attack(S, afford, el) {
    const lane = this.laneChoice(S),
      lx = BR[lane],
      inw = this.inward(lx);
    const siege = afford.find(h => h.d.tags.includes('siege'));
    if (siege && Math.random() < 0.35) {
      const c = this.place(S, siege.c, lx + inw, 18.5);
      if (c) return c;
    }
    const wins = afford.filter(h => h.d.tags.includes('win') || h.d.tags.includes('tank'));
    if (wins.length) {
      const h = wins[Math.floor(Math.random() * wins.length)];
      const d = h.d;
      if (h.c === 'gobdrop') {
        const t = this.enemyTowers(S).find(t => t.lane === lane) || this.enemyTowers(S)[0];
        if (t) return { c: h.c, x: t.x + inw, y: this.wy(this.ly(t.y) + 1.5) };
      }
      if (d.tags.includes('tank') && el < 9.5) return this.place(S, h.c, this.backX(lx), 30.5);
      return this.place(S, h.c, lx, 17.5);
    }
    // nothing to push with: at full mana, play something rather than waste it. The cheapest troop at the back;
    // with no troop in hand, a building in the middle, or a damage spell on the weakest tower.
    if (el < 9.5) return null;
    const tro = afford.filter(h => h.d.type === 'troop').sort((a, b) => a.d.cost - b.d.cost);
    if (tro.length) {
      const h = tro[0];
      if (h.d.tags.includes('ranged')) return this.place(S, h.c, lx, 27.5);
      return this.place(S, h.c, this.backX(lx), 30.5);
    }
    const bld = afford.find(h => h.d.type === 'building' && !h.d.tags.includes('econ'));
    if (bld) return this.place(S, bld.c, BR.length === 2 ? 9 - inw * 0.5 : lx + inw * 2.5, 21.5);
    const spell = afford.find(h => h.d.type === 'spell' && h.d.dmg);
    const tower = this.enemyTowers(S).reduce((b, t) => (!b || t.hp < b.hp ? t : b), null);
    if (spell && tower) return { c: spell.c, x: tower.x, y: tower.y };
    return null;
  }

  // Tries a spell on every target and returns the best spot, with v = the mana value it would destroy there.
  bestSpell(S, h, targets) {
    const d = h.d;
    if (!d.dmg) return null;
    const tot = d.dmg * (d.waves || 1);
    let best = null;
    const travel = d.delay ? d.delay / TICK : 1.0;
    for (const c of targets) {
      // predict center
      const spd = (UNITS[c.card] && UNITS[c.card].spd) || 0;
      const dirY = c.owner === 0 ? -1 : 1;
      const cx = c.x,
        cy = c.y + (c.deploy > 0 ? 0 : dirY * spd * travel * 0.6);
      let v = 0;
      for (const e of targets) {
        const dx = e.x - cx,
          dy = e.y - cy;
        if (dx * dx + dy * dy > d.rad * d.rad) continue;
        const frac = Math.min(1, tot / Math.max(1, e.hp));
        v += this.costShare(e) * (frac >= 1 ? 1.15 : frac * 0.7);
      }
      for (const t of this.enemyTowers(S)) {
        const dx = t.x - cx,
          dy = t.y - cy;
        if (dx * dx + dy * dy <= (d.rad + 1) * (d.rad + 1)) v += 0.8;
      }
      if (!best || v > best.v) best = { v, cmd: { c: h.c, x: Math.round(cx * 4) / 4, y: Math.round(cy * 4) / 4 } };
    }
    return best;
  }

  // Scores every affordable card against the current threats (does it hit air, splash a swarm, melt a tank, distract a
  // building-hunter) and plays the best one.
  defend(S, afford, threats, tCost, el) {
    const air = threats.filter(e => e.air),
      ground = threats.filter(e => !e.air);
    const swarm = threats.filter(e => e.maxHp < 420).length;
    const big = threats.reduce((m, e) => Math.max(m, e.maxHp), 0);
    const bTarget = threats.some(e => e.tg === 'b');
    const splashy = threats.some(e => e.splash > 0);
    // lead threat = closest to my towers
    const lead = threats.reduce((b, e) => (!b || this.ly(e.y) > this.ly(b.y) ? e : b), null);
    const leadLy = this.ly(lead.y);
    let best = null;
    for (const h of afford) {
      const d = h.d;
      let s = 0;
      if (d.tags.includes('econ')) continue;
      if (d.type === 'spell') {
        if (!d.dmg || d.rage) continue;
        if (Math.random() > this.prof.smart + 0.15) continue;
        const r = this.bestSpell(S, h, threats);
        if (!r) continue;
        s = (r.v - d.cost) * 2.2 + (swarm >= 3 ? 1.5 : 0);
        if (h.c === 'zap' && threats.some(e => e.chg)) s += 2;
        if (!best || s > best.s) best = { s, cmd: r.cmd };
        continue;
      }
      const hitsAir = d.tg === 'ag';
      if (air.length && !ground.length && !hitsAir) continue;
      if (air.length) s += hitsAir ? ((3 * air.reduce((a, e) => a + this.costShare(e), 0)) / Math.max(1, tCost)) * 3 : -2;
      if (swarm >= 3) s += d.splash ? 4 : (d.count || 1) >= 3 ? -2.5 : 0;
      if (big > 1300) {
        if (d.tags.includes('dps') || d.tags.includes('tankkiller')) s += 4;
        if ((d.count || 1) >= 3 && !splashy) s += 2.5;
      }
      if (bTarget && d.type === 'building') s += 4.5;
      if (d.type === 'building' && !bTarget && big < 1300) s -= 1;
      if (d.tags.includes('win') && h.c !== 'boar') s -= 2.5;
      if (d.tags.includes('tank')) s -= 1.5;
      s += (tCost - d.cost) * 0.6;
      if (d.hp && d.hp * (d.count || 1) < 400 && splashy) s -= 2;
      s += Math.random() * this.prof.err * 4;
      let cmd = null;
      const llx = Sim.nearBridge(lead.x, this.p),
        linw = this.inward(llx);
      // a building goes between the lane and the middle, in front of the towers
      if (d.type === 'building') cmd = this.place(S, h.c, BR.length === 2 ? 9 - linw * 0.5 : llx + linw * 2.5, 21.5);
      else if (d.air) cmd = this.place(S, h.c, lead.x, Math.min(30.5, Math.max(17.5, leadLy + 2)));
      else if ((d.rng || 0) >= 3) cmd = this.place(S, h.c, llx + linw * 1.5, Math.min(28.5, Math.max(17.5, leadLy + 5)));
      else if ((d.count || 1) >= 3 && big > 1300) cmd = this.place(S, h.c, lead.x, Math.min(30.5, Math.max(17.5, leadLy + 1)));
      else cmd = this.place(S, h.c, lead.x, Math.min(30.5, Math.max(17.5, leadLy + (leadLy > 22 ? 1.5 : 3))));
      if (!cmd) continue;
      if (!best || s > best.s) best = { s, cmd };
    }
    if (best && best.s > 0.5) return best.cmd;
    if (best && el >= 9) return best.cmd;
    return null;
  }
}
