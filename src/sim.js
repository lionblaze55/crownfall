'use strict';
// The rules of the game. Sim holds no state of its own: create() returns a plain object S, and step()
// moves it forward one tick (1/20 s). Nothing here draws, plays sound or reads the clock.
//
// It has to be deterministic. In multiplayer both phones run their own copy from the same seed and only
// exchange the cards played, so one difference in the last decimal makes the two games drift apart:
//   - only + - * / Math.sqrt and Math.floor/round; no sin, cos, pow or atan2 (engines may round differently)
//   - random numbers only from rng(S), never Math.random
//   - loop over arrays in order, never over object keys
//
// Coordinates are tiles: x 0..18, y 0..32. Player 0 is at the bottom (large y), player 1 at the top.
// The river is y 15..17, crossed by bridges at x 3.5 and 14.5.
//
// What happens is reported in S.ev as small event objects ({e: 'death', ...}); the renderer and the sound
// code turn those into effects.
const Sim = (() => {
  // Tower stats: health, damage, seconds between shots, range, radius (in tiles).
  const TW = {
    princess: { hp: 2534, dmg: 90, hs: 0.8, rng: 7.5, r: 1.5 },
    king: { hp: 4008, dmg: 109, hs: 1.0, rng: 7.0, r: 2.0 },
  };
  // Projectile speeds, tiles per second.
  const PSPD = {
    arrow: 14,
    bullet: 24,
    fire: 9,
    orb: 10,
    spit: 14,
    bomb: 7,
    cball: 13,
    tarrow: 17,
    kball: 12,
    drop: 6,
    spear: 13,
    hexbolt: 11,
    mbomb: 5,
    rime: 11,
    lumen: 12,
    ember: 14,
    lava: 8,
  };
  // Switches the arena to S's lane layout. BR and BRW are shared with the renderer and the AI, so every way
  // into the simulation calls this first.
  function useLanes(S) {
    const n = (S && S.lanes) || 2,
      set = LANE_SETS[n] || LANE_SETS[2];
    if (BR.length !== set.x.length || BR[0] !== set.x[0]) {
      BR.length = 0;
      for (const x of set.x) BR.push(x);
    }
    BRW = set.bw;
    cur = S || null;
  }
  // The match being worked on. Helpers deep in the simulation read the time of day, the sand and the bridges from it.
  let cur = null;
  // Players 0 and 1 are the two sides. In a boss fight, player 2 is the partner of player 0: own hand and mana, same
  // side.
  const teamOf = p => (p === 2 ? 0 : p);
  // 0: this match has no time of day, 1: day, 2: night. Night falls with double mana.
  function phase(S) {
    if (S.feat && S.feat.arena && S.arena === 'hollow') return 2;
    if (!S.feat || !S.feat.day) return 0;
    return S.tick >= S.x2T ? 2 : 1;
  }
  // A card's day or night multiplier (key: dmg, spd, heal or hp).
  function tod(S, card, key) {
    const w = WHEN[card];
    if (!w) return 1;
    const ph = phase(S),
      m = ph === 1 ? w.day : ph === 2 ? w.night : null;
    return (m && m[key]) || 1;
  }
  // How many times player p took a Gauntlet perk.
  function perk(S, p, id) {
    const k = S.players[p].perks;
    return (k && k[id]) || 0;
  }
  // Is the bridge of this lane standing?
  function bridgeUp(i) {
    return !(cur && cur.br && cur.br[i] && cur.br[i].d > 0);
  }
  // Can this unit cross the river anywhere?
  const wades = u => !!u.boss || (!!UNITS[u.card] && !!UNITS[u.card].swim);
  // The bridge nearest to x. When two are equally near, each player keeps to their left.
  // open: skip bridges that are down, unless they all are.
  function nearBridge(x, owner, open) {
    let best = BR[0],
      bd = 1e9;
    for (let i = 0; i < BR.length; i++) {
      const k = owner === 1 ? BR.length - 1 - i : i,
        d = Math.abs(x - BR[k]) + (open && !bridgeUp(k) ? 1000 : 0);
      if (d < bd - 1e-9) {
        bd = d;
        best = BR[k];
      }
    }
    return best;
  }
  // Which lane x belongs to.
  function laneOf(x) {
    return BR.indexOf(nearBridge(x, 0));
  }

  // Where a tower stands. w: the lane, counted from the left; anything past the last lane is the king.
  // A tower in the middle lane stands a little forward, clear of the king behind it.
  function towerPos(owner, w) {
    const king = w >= BR.length || w < 0,
      x = king ? 9 : BR[w],
      off = Math.abs(x - 9);
    const yb = king ? 29.0 : off < 0.1 ? 24.0 : off < 3 ? 24.5 : 25.5;
    return { x, y: owner === 0 ? yb : AH - yb };
  }
  // Seeded random number in 0..1 (xorshift). Its state lives in S, so both players get the same sequence.
  function rng(S) {
    let x = S.rng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    S.rng = x >>> 0;
    return S.rng / 4294967296;
  }
  // New match. o: seed, decks [2], names [2], mods (health and damage multipliers per player), erate (mana rate), startE
  // (starting mana), lanes (1 to 4), len (seconds of normal time), rules (the campaign stage's special rules, see
  // docs/Modding.md), feat (which of day, arena, bridge and power are on), arena (region id, for its effect), perks
  // (per player: {perk: level}), boss (a boss id: decks and names then have a third entry, the partner).
  function create(o) {
    const er = +o.erate > 0 ? +o.erate : 1,
      se = o.startE >= 0 ? +o.startE : 5,
      lanes = LANE_SETS[o.lanes] ? +o.lanes : 2,
      len = +o.len >= 30 && +o.len <= 1200 ? Math.round(+o.len) : REG_T / TICK;
    const S = {
      lanes,
      regT: len * TICK,
      x2T: Math.round((len * 2) / 3) * TICK,
      otT: Math.min(60, Math.round(len / 2)) * TICK,
      erate: er,
      rules: o.rules || null,
      tick: 0,
      rng: o.seed >>> 0 || 1234567,
      nid: 1,
      ents: [],
      projs: [],
      spells: [],
      pools: [], // lava on the ground: {owner, x, y, r, t ticks left, T, dmg every half second}
      ruins: [],
      ev: [],
      over: false,
      winner: -1,
      reason: '',
      ot: false,
      players: [],
      feat: null,
      arena: o.arena || '',
      fx: null, // the arena effect under way: {k, t ticks left, on, lane}
      fxT: 12 * TICK, // ticks until the next one
      marks: [], // spots about to be struck: {x, y, r, t, T, dmg, side it hits (-1 both), kind, frz}
      br: null, // bridges: w wear, c ticks of creaking left, d ticks until rebuilt
      boss: o.boss && UNITS[o.boss] ? o.boss : '',
    };
    const f = o.feat || {};
    S.feat = { day: !!f.day, arena: !!f.arena, bridge: !!f.bridge && lanes > 1, power: !!f.power };
    if (S.feat.bridge) S.br = LANE_SETS[lanes].x.map(() => ({ w: 0, c: 0, d: 0 }));
    useLanes(S);
    for (let p = 0; p < (S.boss ? 3 : 2); p++) {
      const deck = o.decks[p].slice(0, 8);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(rng(S) * (i + 1));
        const t = deck[i];
        deck[i] = deck[j];
        deck[j] = t;
      }
      const mul = (o.mods && o.mods[p]) || { hp: 1, dmg: 1 },
        perks = (o.perks && o.perks[p]) || {},
        pk = id => +perks[id] || 0;
      S.players.push({
        e: Math.min(
          EMAX,
          Math.round(
            ((o.rules && o.rules.startE && o.rules.startE[p] !== undefined ? o.rules.startE[p] : se) + 2 * pk('early')) * EU,
          ),
        ),
        hand: deck.slice(0, 4),
        queue: deck.slice(4),
        crowns: 0,
        awake: false,
        mul: { hp: mul.hp * (1 + 0.08 * pk('hide')), dmg: mul.dmg * (1 + 0.08 * pk('edge')) },
        perks,
        offer: null, // the three comeback powers to pick from
        owed: 0, // offers still to come after this one
        lost: 0, // lane of the last tower lost
        name: (o.names && o.names[p]) || 'Player ' + (p + 1),
        spent: 0,
      });
      // a boss has no towers, and a partner shares yours
      for (let w = 0; w <= lanes && !(S.boss && p > 0); w++) {
        const pos = towerPos(p, w),
          st = w === lanes ? TW.king : TW.princess;
        const hp = Math.round(
          st.hp *
            mul.hp *
            LANE_SETS[lanes].hp *
            (1 + 0.15 * pk('stone')) *
            ((o.rules && o.rules.towerHp && o.rules.towerHp[p]) || 1),
        );
        S.ents.push({
          id: S.nid++,
          k: 'tower',
          king: w === lanes,
          lane: w,
          owner: p,
          x: pos.x,
          y: pos.y,
          px: pos.x,
          py: pos.y,
          r: st.r,
          hp,
          maxHp: hp,
          dmg: Math.round(st.dmg * mul.dmg),
          hsT: Math.round(st.hs * TICK),
          rng: st.rng,
          cd: 0,
          tgt: 0,
          air: false,
          mass: 1e9,
          frz: 0,
          stun: 0,
          slow: 0,
          rage: 0,
          burn: 0,
          burnD: 0,
          shield: 0,
          last: -99,
          hitT: -99,
          fx: 0,
          fy: p === 0 ? -1 : 1,
        });
      }
    }
    if (S.boss) {
      const b = mkUnit(S, 1, S.boss, 9, 4.5, 3 * TICK);
      b.boss = true;
      b.act = 0;
      b.actT = Math.round(UNITS[S.boss].actEvery * TICK);
      b.phase = 0;
      b.back = 0;
    }
    for (let p = 0; p < S.players.length; p++) if (perk(S, p, 'second')) owe(S, p);
    return S;
  }

  const sideOf = y => (y >= RY1 ? 0 : y <= RY0 ? 1 : 2); // 0 bottom, 1 top, 2 river
  // Distance between two entities' centres.
  function dist(a, b) {
    const dx = a.x - b.x,
      dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function towerAlive(S, owner, lane) {
    for (const e of S.ents) if (e.k === 'tower' && e.owner === owner && e.lane === lane && e.hp > 0) return true;
    return false;
  }

  // Is this point on top of a standing tower?
  function inTowerFoot(S, x, y) {
    for (const e of S.ents)
      if (e.k === 'tower' && e.hp > 0) {
        const h = e.king ? 2.0 : 1.5;
        if (Math.abs(x - e.x) < h && Math.abs(y - e.y) < h) return true;
      }
    return false;
  }
  // Can player p deploy card id at x,y?
  function canDeploy(S, p, id, x, y) {
    const d = CARDS[id];
    if (!d) return false;
    useLanes(S);
    if (x < 0.5 || x > AW - 0.5 || y < 0.5 || y > AH - 0.5) return false;
    if (d.type === 'spell') return true;
    if (y > RY0 && y < RY1) return false;
    if (inTowerFoot(S, x, y)) return false;
    p = teamOf(p);
    const ly = p === 0 ? y : AH - y; // local y (own side is ly >= 17)
    if (ly >= RY1) return true;
    if (S.boss) return false; // no towers to break, so no pocket
    // pocket: the enemy tower of that lane is destroyed
    if (ly >= 11 && !towerAlive(S, 1 - p, laneOf(x))) return true;
    return false;
  }

  // Adds one unit or building. deployT: ticks before it can act.
  function mkUnit(S, p, uid, x, y, deployT) {
    const d = UNITS[uid],
      m = S.players[p].mul;
    const hp = Math.round(d.hp * m.hp * tod(S, uid, 'hp'));
    const hsT = Math.round((d.hs || 1) * TICK);
    const u = {
      id: S.nid++,
      k: d.type === 'building' ? 'bld' : 'troop',
      card: uid,
      owner: p,
      x,
      y,
      px: x,
      py: y,
      r: d.r,
      mass: d.type === 'building' ? 1e9 : d.mass || 4,
      hp,
      maxHp: hp,
      dmg: Math.round((d.dmg || 0) * m.dmg),
      hsT,
      windT: Math.max(1, Math.round(hsT * (d.proj ? 0.35 : 0.45))),
      cd: 0,
      wind: 0,
      spd: d.spd || 0,
      rng: d.rng || 0,
      sight: Math.max(5.5, (d.rng || 0) + 0.5),
      tg: d.tg || 'g',
      air: !!d.air,
      splash: d.splash || 0,
      proj: d.proj || '',
      deploy: deployT,
      deployT,
      tgt: 0,
      lock: false,
      frz: 0,
      stun: 0,
      slow: 0, // ticks of slowed movement and attacks left
      rage: perk(S, p, 'haste') && d.type !== 'building' ? deployT + 3 * TICK * perk(S, p, 'haste') : 0, // ticks of faster movement and attacks left
      burn: 0, // ticks of burning left
      burnD: 0, // damage of it, every half second
      shield: d.shield ? Math.round(d.shield * m.hp) : 0, // soaks damage before health does
      ramp: 0, // ticks spent on the same target, for attacks that grow stronger
      healT: d.healEvery ? Math.round(d.healEvery * TICK) : 0,
      chD: 0,
      chg: false,
      last: -99,
      hitT: -99,
      fx: 0,
      fy: p === 0 ? -1 : 1,
      born: S.tick,
      life: d.life ? d.life * TICK : 0,
      spT: d.spawnEvery ? Math.round(d.spawnEvery * TICK) : 0,
      minRng: d.minRng || 0,
      smT: d.summon ? Math.round((d.summonFirst || d.summonEvery) * TICK) : 0,
      genT: d.gen ? Math.round(d.gen * TICK) : 0,
      hatT: d.hatch ? Math.round(d.hatchT * TICK) : 0,
    };
    if (u.k === 'bld') u.spCd = Math.round(TICK * 1.2);
    S.ents.push(u);
    return u;
  }
  // Keeps a unit inside the arena.
  function clampPos(u) {
    if (u.x < u.r) u.x = u.r;
    if (u.x > AW - u.r) u.x = AW - u.r;
    if (u.y < u.r) u.y = u.r;
    if (u.y > AH - u.r) u.y = AH - u.r;
  }
  // Adds all the units of a card in its formation (FORM in data.js).
  function spawnGroup(S, p, uid, x, y, deployT) {
    const d = UNITS[uid],
      n = (d.count || 1) + (d.count > 1 && d.count <= 5 && perk(S, p, 'more') ? 1 : 0),
      f = FORM[n] || FORM[1];
    const out = [];
    for (let i = 0; i < n; i++) {
      const ox = f[i][0],
        oy = p === 0 ? f[i][1] : -f[i][1];
      const u = mkUnit(S, p, uid, x + ox, y + oy, deployT);
      clampPos(u);
      riverFix(u, true);
      out.push(u);
    }
    return out;
  }

  // Plays a card for player p. Commands can come from the network, so everything is checked again here and bad ones are
  // ignored.
  function apply(S, p, c) {
    const P = S.players[p];
    if (!P || !c || typeof c.c !== 'string') return;
    if (c.c[0] === '!') return usePower(S, p, c.c.slice(1));
    const slot = P.hand.indexOf(c.c);
    if (slot < 0) return;
    const d = CARDS[c.c];
    const cost = d.cost * EU;
    if (P.e < cost) return;
    const x = +c.x,
      y = +c.y;
    if (!(x === x) || !(y === y)) return;
    if (!canDeploy(S, p, c.c, x, y)) return;
    P.e -= cost;
    P.spent += d.cost;
    P.hand[slot] = P.queue.shift();
    P.queue.push(c.c);
    const seat = p;
    p = teamOf(p);
    S.ev.push({ e: 'play', p, seat, card: c.c, x, y });
    if (d.type === 'spell') {
      const kp = towerPos(p, -1);
      const sx = kp.x,
        sy = kp.y + (p === 0 ? -1.5 : 1.5);
      let t;
      if (d.delay) t = d.delay;
      else {
        const dx = x - sx,
          dy = y - sy;
        t = Math.max(4, Math.round((Math.sqrt(dx * dx + dy * dy) / d.spd) * TICK));
      }
      S.spells.push({ id: S.nid++, type: c.c, owner: p, x, y, sx, sy, t, T: t, wave: 0 });
      S.ev.push({ e: 'cast', type: c.c, owner: p, x, y, sx, sy, T: t });
    } else {
      const us = spawnGroup(S, p, c.c, x, y, TICK);
      S.ev.push({ e: 'deploy', p, card: c.c, x, y, ids: us.map(u => u.id) });
    }
  }

  // ---------- comeback powers
  // Gives player p three powers to pick from, now or after the pick they still have open.
  function owe(S, p) {
    const P = S.players[p];
    if (P.offer) {
      P.owed++;
      return;
    }
    const pool = POWER_IDS.slice(),
      o = [];
    while (o.length < 3) o.push(pool.splice(Math.floor(rng(S) * pool.length), 1)[0]);
    P.offer = o;
    S.ev.push({ e: 'offer', p, o });
  }
  // Player p picks one of the powers on offer.
  function usePower(S, p, id) {
    const P = S.players[p],
      t = teamOf(p);
    if (!P.offer || P.offer.indexOf(id) < 0) return;
    P.offer = null;
    const lx = BR[P.lost] || BR[0],
      front = t === 0 ? 1 : -1; // towards the player's own back row
    if (id === 'surge') P.e = Math.min(EMAX, P.e + 4 * EU);
    else if (id === 'wall') mkUnit(S, t, 'wall', lx, 16 + front * 4.5, TICK);
    else if (id === 'guard') spawnGroup(S, t, 'pavisers', lx, 16 + front * 7.5, TICK);
    else
      for (const e of S.ents) {
        if (e.hp <= 0) continue;
        const own = e.owner === t;
        if (id === 'rally' && own && e.k !== 'tower') {
          e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.4);
          e.rage = Math.max(e.rage, 5 * TICK);
        } else if (id === 'masons' && own && e.k === 'tower') e.hp = Math.min(e.maxHp, e.hp + Math.round(e.maxHp * 0.2));
        else if (id === 'quake' && !own && e.k === 'troop' && !e.air && sideOf(e.y) === t) {
          hurt(S, e, 200);
          e.stun = Math.max(e.stun, e.boss ? TICK : 2.5 * TICK);
          e.wind = 0;
          e.chg = false;
          e.chD = 0;
        }
      }
    S.ev.push({ e: 'power', p, team: t, id, x: lx, y: 16 + front * 7 });
    if (P.owed > 0) {
      P.owed--;
      owe(S, p);
    }
  }

  // Wakes the king tower, which sleeps until it's hit or a side tower falls.
  function wake(S, owner) {
    if (S.players[owner].awake) return;
    S.players[owner].awake = true;
    S.ev.push({ e: 'wake', owner });
  }
  // Takes health off an entity. Dead ones are removed at the end of the tick, in step().
  function hurt(S, e, amt) {
    if (e.hp <= 0 || amt <= 0) return;
    e.hitT = S.tick;
    // a shield takes the whole hit that breaks it; nothing carries over to health
    if (e.shield > 0) {
      e.shield -= amt;
      if (e.shield <= 0) {
        e.shield = 0;
        S.ev.push({ e: 'shieldbreak', id: e.id, x: e.x, y: e.y });
      }
      return;
    }
    e.hp -= amt;
    if (e.k === 'tower' && e.king) wake(S, e.owner);
  }
  // Can something with this targeting hit e? 'g' ground, 'ag' air and ground, 'b' buildings and towers.
  function canHit(tg, e) {
    if (tg === 'b') return e.k === 'tower' || e.k === 'bld' || !!e.boss;
    if (tg === 'g' && e.air) return false;
    return true;
  }
  // Heals a player's troops and buildings (not towers) in a circle. Returns how many it healed.
  function heal(S, owner, x, y, rad, amt) {
    let n = 0;
    for (const e of S.ents) {
      if (e.owner !== owner || e.hp <= 0 || e.k === 'tower') continue;
      const dx = e.x - x,
        dy = e.y - y;
      if (dx * dx + dy * dy > (rad + e.r * 0.6) * (rad + e.r * 0.6)) continue;
      if (e.hp < e.maxHp) n++;
      e.hp = Math.min(e.maxHp, e.hp + amt);
    }
    return n;
  }
  // Speeds up a player's troops and buildings in a circle for a number of ticks.
  function enrage(S, owner, x, y, rad, ticks) {
    for (const e of S.ents) {
      if (e.owner !== owner || e.hp <= 0 || e.k === 'tower') continue;
      const dx = e.x - x,
        dy = e.y - y;
      if (dx * dx + dy * dy > (rad + e.r * 0.6) * (rad + e.r * 0.6)) continue;
      if (e.rage < ticks) e.rage = ticks;
    }
  }
  // Area damage. o: {tg, tmul, stun, frz, slow, knock}
  function area(S, owner, x, y, rad, dmg, o) {
    for (const e of S.ents) {
      if (e.owner === owner || e.hp <= 0) continue;
      if (o.tg === 'g' && e.air) continue;
      const dx = e.x - x,
        dy = e.y - y,
        d = Math.sqrt(dx * dx + dy * dy);
      if (d > rad + e.r * 0.6) continue;
      hurt(S, e, e.k === 'tower' ? dmg * (o.tmul || 1) : dmg);
      if (o.slow && e.slow < o.slow) e.slow = o.slow;
      if (o.burn) ignite(e, o.burn, S.players[owner].mul.dmg);
      if (o.frz) e.burn = e.burnD = 0; // ice puts fires out
      if (e.boss) continue; // bosses shrug off stuns, freezing and shoves
      if (o.stun && e.k !== 'tower') {
        e.stun = Math.max(e.stun, o.stun);
        e.wind = 0;
        e.chg = false;
        e.chD = 0;
      }
      if (o.stun && e.k === 'tower') {
        e.stun = Math.max(e.stun, o.stun);
      }
      if (o.frz) {
        e.frz = Math.max(e.frz, o.frz);
        e.wind = 0;
        e.chg = false;
        e.chD = 0;
      }
      if (o.knock && e.k === 'troop' && e.mass <= 6 && d > 0.001) {
        e.x += (dx / d) * 0.8;
        e.y += (dy / d) * 0.8;
        clampPos(e);
        riverFix(e, true);
      }
    }
  }
  // ---------- fire. Both kinds hurt every half second, and towers take a third.
  const fireproof = e => e.k !== 'tower' && !!UNITS[e.card].fireproof;
  // Sets e on fire. b: a card's burn; mul: the damage multiplier of whoever did it. A new fire only replaces a weaker one.
  function ignite(e, b, mul) {
    if (e.hp <= 0 || fireproof(e)) return;
    const dmg = (b[0] * mul) / 2;
    e.burn = Math.max(e.burn, Math.round(b[1] * TICK));
    e.burnD = Math.max(e.burnD, dmg);
  }
  function updBurn(S, e) {
    if (--e.burn % 10 === 0) hurt(S, e, e.k === 'tower' ? e.burnD * 0.33 : e.burnD);
    if (e.burn <= 0) e.burn = e.burnD = 0;
  }
  // Spills lava. p: a card's pool or shotPool.
  function spill(S, owner, x, y, p) {
    const T = Math.round(p[1] * TICK);
    S.pools.push({ owner, x, y, r: p[0], t: T, T, dmg: (p[2] * S.players[owner].mul.dmg) / 2 });
    S.ev.push({ e: 'pool', x, y, r: p[0], T });
  }
  function updPools(S) {
    for (const q of S.pools) {
      if (--q.t % 10) continue;
      for (const e of S.ents) {
        if (e.owner === q.owner || e.hp <= 0 || e.air || fireproof(e)) continue;
        const dx = e.x - q.x,
          dy = e.y - q.y;
        if (Math.sqrt(dx * dx + dy * dy) < q.r + e.r * 0.4) hurt(S, e, e.k === 'tower' ? q.dmg * 0.33 : q.dmg);
      }
    }
    S.pools = S.pools.filter(q => q.t > 0);
  }

  // Range is measured edge to edge.
  function inRange(u, t) {
    return dist(u, t) - u.r - t.r <= reach(u);
  }
  // A unit's range right now: sandstorms shorten long ones.
  function reach(u) {
    return u.rng > 2 && cur && cur.fx && cur.fx.k === 'desert' && cur.fx.on ? u.rng * 0.65 : u.rng;
  }
  // Is e keeping still in a thicket (forest arenas)? Attacking or being hit gives it away for a moment.
  function hidden(S, e) {
    if (S.arena !== 'forest' || !S.feat.arena || e.k !== 'troop' || e.air || e.boss) return false;
    if (S.tick - e.last < 30 || S.tick - e.hitT < 30) return false;
    for (const q of THICKETS) {
      const dx = e.x - q[0],
        dy = e.y - q[1];
      if (dx * dx + dy * dy < THICKET_R * THICKET_R) return true;
    }
    return false;
  }
  // Can u see e? Hidden troops only show up close.
  function sees(S, u, e) {
    return !hidden(S, e) || dist(u, e) - u.r - e.r < 1.8;
  }

  // walking distance for ground troops: straight on the same side, otherwise through the best bridge
  const BRY = [RY0 - 0.3, RY1 + 0.3];
  // Walking distance from u to t over the bridge at bx.
  function viaBridge(u, t, bx) {
    const us = sideOf(u.y),
      up = t.y < u.y;
    const inY = up ? BRY[1] : BRY[0],
      outY = up ? BRY[0] : BRY[1];
    const dx0 = u.x - bx,
      dy0 = us === 2 ? 0 : u.y - inY,
      dx1 = t.x - bx,
      dy1 = t.y - outY;
    return Math.sqrt(dx0 * dx0 + dy0 * dy0) + Math.abs(inY - outY) + Math.sqrt(dx1 * dx1 + dy1 * dy1);
  }
  // Does u have to cross the river to reach t? Flyers and the river-jumping Tusk Charger never do.
  function crosses(u, t) {
    if (u.air || wades(u)) return false;
    const us = sideOf(u.y),
      ts = sideOf(t.y);
    return !(us === ts && us !== 2);
  }
  // on its own half a troop sticks to the lane (bridge) of the half it stands on, like the player expects
  function laneBridge(u) {
    if (sideOf(u.y) !== u.owner) return -1;
    return nearBridge(u.x, u.owner, true);
  }
  // The bridge that gives the shortest walk from u to t.
  function bestBridge(u, t) {
    let best = BR[0],
      bd = 1e9;
    for (let i = 0; i < BR.length; i++) {
      const d = viaBridge(u, t, BR[i]) + (bridgeUp(i) ? 0 : 1000);
      if (d < bd) {
        bd = d;
        best = BR[i];
      }
    }
    return best;
  }
  // Walking distance, over a bridge if needed.
  function pathDist(u, t) {
    if (!crosses(u, t)) return dist(u, t);
    const lb = laneBridge(u);
    return viaBridge(u, t, lb >= 0 ? lb : bestBridge(u, t));
  }
  // What u should go for: the nearest thing in sight it can hit, otherwise the closest enemy tower on foot.
  function findTarget(S, u) {
    let best = null,
      bd = 1e9;
    for (const e of S.ents) {
      if (e.owner === u.owner || e.hp <= 0) continue;
      if (!canHit(u.tg, e)) continue;
      const d = dist(u, e) - e.r;
      if (d > u.sight || !sees(S, u, e)) continue;
      // don't abandon the lane to chase something that is only close as the crow flies
      if (crosses(u, e) && pathDist(u, e) - e.r > u.sight + 1.5) continue;
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    if (best) return best;
    // default: closest enemy tower by walking distance (or any building for building-targeters)
    bd = 1e9;
    for (const e of S.ents) {
      if (e.owner === u.owner || e.hp <= 0) continue;
      if (!(e.k === 'tower' || e.boss || (u.tg === 'b' && e.k === 'bld'))) continue;
      if (e.boss && !canHit(u.tg, e)) continue;
      let d = pathDist(u, e);
      if (e.k === 'tower' && e.king) d += 1.5; // slight preference for princess towers
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }
  // Where to walk next: the bridge entry, then its far end, then the target.
  function waypoint(u, t) {
    if (!crosses(u, t)) return t;
    const us = sideOf(u.y),
      up = t.y < u.y;
    let bx;
    if (us === 2) bx = nearBridge(u.x, 0, true);
    else {
      const lb = laneBridge(u);
      bx = lb >= 0 ? lb : bestBridge(u, t);
    }
    const exitY = up ? RY0 - 0.7 : RY1 + 0.7;
    if (us === 2) return { x: bx, y: exitY };
    const entryY = up ? RY1 + 0.3 : RY0 - 0.3;
    if (Math.abs(u.x - bx) > 0.6 || Math.abs(u.y - entryY) > 1.4) return { x: bx, y: entryY };
    return { x: bx, y: exitY };
  }
  // steer ground troops around towers and buildings that block the straight line to their waypoint,
  // so a unit placed right behind a tower walks around it instead of pushing into it forever
  function avoid(S, u, t, mx, my, d) {
    let best = null,
      bp = 1e9;
    for (const s of S.ents) {
      if (s === t || s === u || s.hp <= 0) continue;
      // static bodies, plus allies that have stopped to fight (walk round them, don't queue behind them)
      const ally =
        s.k === 'troop' && s.owner === u.owner && !s.air && (s.lock || s.deploy > 0) && (u.y < RY0 - 1.2 || u.y > RY1 + 1.2);
      if (!ally && s.k !== 'tower' && s.k !== 'bld') continue;
      const ox = s.x - u.x,
        oy = s.y - u.y,
        proj = ox * mx + oy * my;
      if (proj <= 0 || proj > (ally ? Math.min(d, u.r + s.r + 0.6) : Math.min(d + s.r, 3.2))) continue;
      const rr = ally ? (u.r + s.r) * 0.9 + 0.04 : u.r + s.r * 0.92 + 0.08,
        lat = ox * my - oy * mx;
      if (Math.abs(lat) >= rr) continue;
      if (proj < bp) {
        bp = proj;
        best = s;
      }
    }
    if (!best) return [mx, my];
    const ox = best.x - u.x,
      oy = best.y - u.y,
      od = Math.sqrt(ox * ox + oy * oy) || 1e-6;
    let lat = ox * my - oy * mx;
    // dead centre: go round on the side facing the middle of the arena
    if (Math.abs(lat) < 1e-3) lat = (best.x < 9 ? -1 : 1) * (my < 0 ? 1 : -1) * -1;
    const sg = lat > 0 ? 1 : -1;
    // tangent to the obstacle, on the side away from its centre
    let tx = (-oy / od) * sg,
      ty = (ox / od) * sg;
    if (tx * mx + ty * my < 0) {
      tx = -tx;
      ty = -ty;
    }
    const pull = od < u.r + best.r + 0.3 ? 0.25 : 0;
    let nx = tx - (ox / od) * pull,
      ny = ty - (oy / od) * pull;
    const nl = Math.sqrt(nx * nx + ny * ny) || 1;
    return [nx / nl, ny / nl];
  }
  // keep ground units out of the river except on bridges
  function riverFix(u, force) {
    if (u.air || u.k !== 'troop' || u.boss) return;
    if (wades(u) && !force) return;
    if (u.y <= RY0 || u.y >= RY1) return;
    const b = nearBridge(u.x, 0);
    if (!bridgeUp(BR.indexOf(b))) {
      u.y = (u.y > RY0 + 0.3 && u.y < RY1 - 0.3 ? u.y : u.py) <= 16 ? RY0 : RY1;
      return;
    }
    const lim = Math.max(0.2, BRW - u.r * 0.6);
    if (Math.abs(u.x - b) <= lim) return;
    if (Math.abs(u.x - b) < BRW + 0.6) {
      u.x = u.x < b ? b - lim : b + lim;
      return;
    }
    u.y = u.py <= 16 ? RY0 : RY1;
  }

  // Fires a projectile that homes in on t. PSPD has the speeds.
  function spawnProj(S, u, t, dmg, kind, splash, tg) {
    S.projs.push({
      id: S.nid++,
      owner: u.owner,
      kind,
      x: u.x,
      y: u.y,
      sx: u.x,
      sy: u.y,
      tid: t.id,
      tx: t.x,
      ty: t.y,
      spd: PSPD[kind] || 12,
      dmg,
      splash,
      tg,
      d0: Math.max(0.1, dist(u, t)),
      from: u.id,
      slow: u.card && UNITS[u.card].slow ? Math.round(UNITS[u.card].slow * TICK) : 0,
      card: u.card || '',
    });
    S.ev.push({ e: 'shoot', id: u.id, kind, x: u.x, y: u.y });
  }
  // Lightning that jumps from the target to the nearest enemies, one after another.
  function chainHit(S, u, t, dmg, d) {
    const hit = [t],
      pts = [[t.x, t.y, t.air ? 1 : 0]];
    hurt(S, t, dmg);
    let last = t;
    while (hit.length < d.chain) {
      let best = null,
        bd = 1e9;
      for (const e of S.ents) {
        if (e.owner === u.owner || e.hp <= 0 || hit.indexOf(e) >= 0 || !canHit(u.tg, e)) continue;
        const dd = dist(last, e) - e.r;
        if (dd <= d.chainRng && dd < bd) {
          bd = dd;
          best = e;
        }
      }
      if (!best) break;
      hurt(S, best, dmg);
      hit.push(best);
      pts.push([best.x, best.y, best.air ? 1 : 0]);
      last = best;
    }
    S.ev.push({ e: 'chain', id: u.id, x: u.x, y: u.y, pts });
  }

  // The moment an attack lands or a shot leaves.
  function doHit(S, u, t) {
    u.last = S.tick;
    let dmg = u.card ? u.dmg * tod(S, u.card, 'dmg') : u.dmg;
    if (u.chg) {
      dmg *= 2;
      u.chg = false;
      u.chD = 0;
      S.ev.push({ e: 'chargehit', id: u.id, x: t.x, y: t.y });
    }
    if (u.k === 'tower') {
      spawnProj(S, u, t, dmg, u.king ? 'kball' : 'tarrow', 0, 'ag');
    } else if (u.boss) {
      const d = UNITS[u.card];
      area(S, u.owner, t.x, t.y, d.slam, dmg, { tg: 'ag', tmul: 0.8, knock: true });
      S.ev.push({ e: 'slam', id: u.id, tid: t.id, x: t.x, y: t.y, r: d.slam });
    } else if (u.card === 'skybomber') {
      S.projs.push({
        id: S.nid++,
        owner: u.owner,
        kind: 'drop',
        x: u.x,
        y: u.y,
        sx: u.x,
        sy: u.y,
        tid: t.id,
        tx: t.x,
        ty: t.y,
        spd: 6,
        dmg,
        splash: 1.5,
        tg: 'g',
        d0: 0.1,
        from: u.id,
        fall: 8,
      });
      S.ev.push({ e: 'shoot', id: u.id, kind: 'drop', x: u.x, y: u.y });
    } else if (CARDS[u.card] && CARDS[u.card].kamikaze) {
      const d = CARDS[u.card];
      if (d.splash)
        area(S, u.owner, t.x, t.y, d.splash, dmg, { tg: u.tg === 'b' ? 'ag' : u.tg, frz: d.frz ? Math.round(d.frz * TICK) : 0 });
      else hurt(S, t, dmg);
      S.ev.push({ e: 'melee', id: u.id, tid: t.id, x: t.x, y: t.y, big: true, kami: u.card });
      u.hp = 0;
    } else if (UNITS[u.card] && UNITS[u.card].ramp) {
      // a beam that grows hotter the longer it stays on one target
      const st = u.ramp < 2 * TICK ? 0 : u.ramp < 4 * TICK ? 1 : 2;
      hurt(S, t, dmg * UNITS[u.card].ramp[st]);
      S.ev.push({ e: 'beam', id: u.id, tid: t.id, x: t.x, y: t.y, st });
    } else if (UNITS[u.card] && UNITS[u.card].chain) {
      chainHit(S, u, t, dmg, UNITS[u.card]);
    } else if (u.proj) {
      spawnProj(S, u, t, dmg, u.proj, u.splash, u.tg === 'b' ? 'ag' : u.tg);
    } else if (CARDS[u.card] && CARDS[u.card].spin) {
      area(S, u.owner, u.x, u.y, u.splash + u.r, dmg, { tg: 'g' });
      S.ev.push({ e: 'melee', id: u.id, tid: t.id, x: t.x, y: t.y, spin: true });
    } else {
      hurt(S, t, dmg);
      const b = UNITS[u.card] && UNITS[u.card].burn;
      if (b) ignite(t, b, S.players[u.owner].mul.dmg);
      S.ev.push({ e: 'melee', id: u.id, tid: t.id, x: t.x, y: t.y, big: dmg > 400 });
    }
  }

  // shared attack-state machine for anything with a target in range
  function attackTick(S, u, t) {
    for (let n = tempo(S, u); n > 0; n--) {
      if (u.cd > 0) u.cd--;
      if (u.wind > 0) {
        u.wind--;
        if (u.wind === 0) {
          doHit(S, u, t);
          u.cd = Math.max(0, u.hsT - u.windT);
        }
      } else if (u.cd <= 0) {
        u.wind = u.windT;
      }
    }
  }
  // How many attack steps u takes this tick: normally 1; every third tick a raged unit takes 2 and a slowed
  // one takes none. Whole steps keep the arithmetic exact on every phone.
  function tempo(S, u) {
    const fast = u.rage > 0,
      slow = u.slow > 0;
    if (fast === slow || (S.tick + u.id) % 3) return 1;
    return fast ? 2 : 0;
  }

  // One tick of a tower: pick the nearest target in range and shoot. Towers have no wind-up.
  function updTower(S, u, idx) {
    if (u.king && !S.players[u.owner].awake) return;
    if (u.frz > 0) {
      u.frz--;
      return;
    }
    if (u.stun > 0) {
      u.stun--;
      u.wind = 0;
      return;
    }
    let t = (u.tgt && idx.get(u.tgt)) || null;
    if (t && (t.hp <= 0 || dist(u, t) - t.r > reach(u))) t = null;
    if (!t) {
      let bd = 1e9;
      for (const e of S.ents) {
        if (e.owner === u.owner || e.hp <= 0 || e.k === 'tower') continue;
        const d = dist(u, e) - e.r;
        if (d <= reach(u) && d < bd && sees(S, u, e)) {
          bd = d;
          t = e;
        }
      }
      if (t !== null && t.id !== u.tgt) {
        u.wind = 0;
      }
    }
    u.tgt = t ? t.id : 0;
    if (!t) {
      if (u.cd > 0) u.cd--;
      u.wind = 0;
      return;
    }
    // towers: no windup
    if (u.cd > 0 && tempo(S, u)) u.cd--;
    u.fx = t.x - u.x;
    u.fy = t.y - u.y;
    if (u.cd <= 0) {
      doHit(S, u, t);
      u.cd = u.hsT;
    }
  }

  // One tick of a building: it decays, then makes mana, spawns a unit or shoots, depending on the card.
  function updBuilding(S, u, idx) {
    if (u.deploy > 0) {
      u.deploy--;
      return;
    }
    if (u.life) {
      u.hp -= u.maxHp / u.life;
      if (u.hp <= 0) {
        u.hp = 0;
        return;
      }
    }
    if (u.frz > 0) {
      u.frz--;
      u.ramp = 0;
      return;
    }
    if (u.stun > 0) {
      u.stun--;
      u.wind = 0;
      u.ramp = 0;
      return;
    }
    const d = UNITS[u.card];
    if (d.hatch) {
      if (--u.hatT <= 0) {
        // back with part of its health, and without another egg
        const s = mkUnit(S, u.owner, d.hatch, u.x, u.y, 6);
        s.hp = Math.round(s.maxHp * 0.6);
        s.reborn = true;
        u.hp = 0;
        S.ev.push({ e: 'hatch', id: s.id, x: u.x, y: u.y });
      }
      return;
    }
    if (d.gen) {
      if (--u.genT <= 0) {
        u.genT = Math.round(d.gen * TICK);
        const P = S.players[u.owner];
        P.e = Math.min(EMAX, P.e + EU);
        S.ev.push({ e: 'gen', id: u.id, x: u.x, y: u.y, owner: u.owner });
      }
      return;
    }
    if (d.spawn) {
      if (--u.spCd <= 0) {
        u.spCd = u.spT;
        const oy = u.owner === 0 ? -1.1 : 1.1;
        const s = mkUnit(S, u.owner, d.spawn, u.x, u.y + oy, 6);
        clampPos(s);
        riverFix(s, true);
        S.ev.push({ e: 'spawn', id: s.id, x: s.x, y: s.y, card: d.spawn, from: u.id });
      }
      return;
    }
    if (!u.dmg) return;
    let t = (u.tgt && idx.get(u.tgt)) || null;
    if (t && (t.hp <= 0 || !inRange(u, t) || (u.minRng && dist(u, t) < u.minRng))) t = null;
    if (!t) {
      let bd = 1e9;
      for (const e of S.ents) {
        if (e.owner === u.owner || e.hp <= 0 || (e.k === 'tower' && !d.siege) || !canHit(u.tg, e)) continue;
        const dd = dist(u, e) - e.r - u.r;
        if (u.minRng && dist(u, e) < u.minRng) continue;
        if (dd <= reach(u) && dd < bd && sees(S, u, e)) {
          bd = dd;
          t = e;
        }
      }
      if (t && t.id !== u.tgt) u.wind = 0;
    }
    if (!t || t.id !== u.tgt) u.ramp = 0;
    u.tgt = t ? t.id : 0;
    if (!t) {
      if (u.cd > 0) u.cd--;
      u.wind = 0;
      return;
    }
    u.ramp++;
    u.fx = t.x - u.x;
    u.fy = t.y - u.y;
    attackTick(S, u, t);
  }

  // One tick of a troop: retarget a few times a second, attack if in range, otherwise walk.
  function updTroop(S, u, idx) {
    if (u.deploy > 0) {
      u.deploy--;
      if (u.deploy === 0) S.ev.push({ e: 'ready', id: u.id });
      return;
    }
    if (u.frz > 0) {
      u.frz--;
      return;
    }
    if (u.stun > 0) {
      u.stun--;
      u.wind = 0;
      return;
    }
    if (u.smT && --u.smT <= 0) {
      const d = UNITS[u.card];
      u.smT = Math.round(d.summonEvery * TICK);
      const f = FORM[d.summonN] || FORM[3],
        ids = [];
      for (let i = 0; i < d.summonN; i++) {
        const s2 = mkUnit(S, u.owner, d.summon, u.x + f[i][0] * 1.3, u.y + (u.owner === 0 ? 0.9 : -0.9) + f[i][1] * 0.6, 8);
        clampPos(s2);
        riverFix(s2, true);
        ids.push(s2.id);
      }
      S.ev.push({ e: 'summon', id: u.id, x: u.x, y: u.y, ids });
    }
    if (u.healT && --u.healT <= 0) {
      const d = UNITS[u.card];
      u.healT = Math.round(d.healEvery * TICK);
      if (heal(S, u.owner, u.x, u.y, d.healRad, Math.round(d.healAmt * S.players[u.owner].mul.dmg * tod(S, u.card, 'heal'))))
        S.ev.push({ e: 'healpulse', id: u.id, x: u.x, y: u.y, rad: d.healRad });
    }
    const re = UNITS[u.card].regen;
    if (re && u.hp < u.maxHp && S.tick - u.hitT > re[1] * TICK && S.tick % 10 === 0) {
      u.hp = Math.min(u.maxHp, u.hp + Math.round(re[0] / 2));
      S.ev.push({ e: 'regen', id: u.id, x: u.x, y: u.y });
    }
    if (u.boss && bossTick(S, u)) return;
    let t = (u.tgt && idx.get(u.tgt)) || null;
    if (t && t.hp <= 0) t = null;
    const attacking = t && u.lock && inRange(u, t);
    if (!attacking && (!t || (S.tick + u.id) % 4 === 0)) {
      const nt = findTarget(S, u);
      if (nt !== t) {
        t = nt;
        u.lock = false;
        u.wind = 0;
      }
    }
    u.tgt = t ? t.id : 0;
    if (!t) return;
    if (inRange(u, t)) {
      u.lock = true;
      u.fx = t.x - u.x;
      u.fy = t.y - u.y;
      if (u.vx !== undefined) slide(u, 0, 0, 0.12);
      attackTick(S, u, t);
      return;
    }
    u.lock = false;
    if (u.wind > 0) u.wind = 0;
    if (u.cd > 0) u.cd--;
    const wp = waypoint(u, t);
    const dx = wp.x - u.x,
      dy = wp.y - u.y,
      d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1e-6) return;
    const spd = u.spd * (u.chg ? 2 : 1);
    let mv = spd * DT;
    if (u.rage > 0) mv *= 1.35;
    if (u.slow > 0) mv *= 0.65;
    mv *= tod(S, u.card, 'spd');
    const icy = !u.air && !u.boss && S.arena === 'ice' && S.feat.arena;
    if (icy) mv *= 1.12;
    if (u.phase) mv *= 1 + 0.2 * u.phase; // an angrier boss
    if (wp === t) {
      const need = d - (u.r + t.r + reach(u)) + 0.02;
      if (need < mv) mv = Math.max(0, need);
    }
    if (mv > d) mv = d;
    let mx = dx / d,
      my = dy / d;
    if (!u.air) {
      const av = avoid(S, u, t, mx, my, d);
      mx = av[0];
      my = av[1];
    }
    if (icy) slide(u, mx * mv, my * mv, 0.16);
    else {
      u.x += mx * mv;
      u.y += my * mv;
    }
    if (S.br && u.mass >= BRIDGE.heavy && !u.air && !wades(u)) wear(S, u);
    u.fx = mx;
    u.fy = my;
    if (CARDS[u.card] && CARDS[u.card].charge && !u.chg) {
      u.chD += mv;
      if (u.chD >= 2.5) {
        u.chg = true;
        S.ev.push({ e: 'charge', id: u.id });
      }
    }
  }

  // Movement on ice: the unit's speed only drifts towards where it wants to go, by the fraction k each tick.
  function slide(u, wx, wy, k) {
    u.vx = (u.vx || 0) + (wx - (u.vx || 0)) * k;
    u.vy = (u.vy || 0) + (wy - (u.vy || 0)) * k;
    u.x += u.vx;
    u.y += u.vy;
  }

  // ---------- bridges
  // A heavy unit wears the bridge once per crossing.
  function wear(S, u) {
    const on = u.y > RY0 && u.y < RY1;
    if (on && !u.onBr) S.br[laneOf(u.x)].w += u.mass;
    u.onBr = on;
  }
  // Creaking, breaking and rebuilding.
  function updBridges(S) {
    const busy = S.br.some(b => b.c > 0 || b.d > 0);
    for (let i = 0; i < S.br.length; i++) {
      const b = S.br[i];
      if (b.d > 0) {
        if (--b.d === 0) {
          b.w = 0;
          S.ev.push({ e: 'bridgeup', lane: i, x: BR[i] });
        }
      } else if (b.c > 0) {
        if (--b.c === 0) {
          b.d = BRIDGE.down;
          S.ev.push({ e: 'bridgedown', lane: i, x: BR[i] });
          // whoever is on it is hurt and scrambles to the nearer bank
          for (const e of S.ents)
            if (e.k === 'troop' && !e.air && !wades(e) && e.y > RY0 && e.y < RY1 && Math.abs(e.x - BR[i]) < BRW + 0.7) {
              hurt(S, e, BRIDGE.dmg);
              e.stun = Math.max(e.stun, TICK / 2);
              e.y = e.y <= 16 ? RY0 : RY1;
            }
        }
      } else if (b.w >= BRIDGE.cap && !busy) {
        b.c = BRIDGE.warn;
        S.ev.push({ e: 'bridgecrack', lane: i, x: BR[i] });
        return;
      }
    }
  }

  // ---------- arena effects
  // Marks a spot that is struck t ticks later. side: the side it hits, or -1 for both.
  function mark(S, kind, x, y, r, t, dmg, side, frz) {
    S.marks.push({ x, y, r, t, T: t, dmg, side, kind, frz: frz || 0 });
    S.ev.push({ e: 'mark', kind, x, y, r, t });
  }
  function updMarks(S) {
    S.marks = S.marks.filter(m => {
      if (--m.t > 0) return true;
      for (let p = 0; p < 2; p++)
        if (m.side < 0 || m.side === p) area(S, 1 - p, m.x, m.y, m.r, m.dmg, { tg: 'ag', tmul: 0.35, frz: m.frz, knock: !m.frz });
      S.ev.push({ e: 'strike', kind: m.kind, x: m.x, y: m.y, r: m.r });
      return false;
    });
  }
  // Starts and runs the effect of the region the arena is in.
  function updArena(S) {
    const f = S.fx;
    if (f) {
      if (f.k === 'lava' && f.on && f.t % 10 === 0)
        for (const e of S.ents)
          if (
            e.k === 'troop' &&
            !e.air &&
            !e.boss &&
            !fireproof(e) &&
            e.y > RY0 - 0.4 &&
            e.y < RY1 + 0.4 &&
            Math.abs(e.x - BR[f.lane]) < BRW + 0.7
          ) {
            hurt(S, e, 80);
            if (e.slow < 20) e.slow = 20;
          }
      if (--f.t > 0) return;
      if (!f.on) {
        f.on = true;
        f.t = f.k === 'lava' ? 50 : 7 * TICK;
        S.ev.push({ e: 'arena', k: f.k, on: true, lane: f.lane });
      } else {
        S.ev.push({ e: 'arena', k: f.k, on: false, lane: f.lane });
        S.fx = null;
      }
      return;
    }
    if (S.arena !== 'lava' && S.arena !== 'desert' && S.arena !== 'stone') return;
    if (--S.fxT > 0) return;
    if (S.arena === 'stone') {
      S.fxT = 11 * TICK;
      mark(S, 'rock', 2 + rng(S) * 14, 5 + rng(S) * 22, 1.7, 2 * TICK, 240, -1);
      return;
    }
    S.fxT = (S.arena === 'lava' ? 20 : 21) * TICK;
    S.fx = { k: S.arena, on: false, t: 2.5 * TICK, lane: Math.floor(rng(S) * BR.length) };
    S.ev.push({ e: 'arenawarn', k: S.arena, lane: S.fx.lane });
  }

  // ---------- bosses
  // One tick of a boss on top of ordinary walking and hitting. Returns true if it does nothing else this tick.
  function bossTick(S, u) {
    const d = UNITS[u.card];
    // at two thirds and one third of its health it is driven back to the far side, and comes back angrier
    if (u.phase < 2 && u.hp < u.maxHp * (u.phase ? 1 / 3 : 2 / 3)) {
      u.phase++;
      u.back = 5 * TICK;
      u.tgt = 0;
      u.wind = 0;
      S.ev.push({ e: 'bossphase', id: u.id, x: u.x, y: u.y, n: u.phase });
      summon(S, u, 'brute', 2);
    }
    if (u.back > 0) {
      u.back--;
      if (u.y > 5) u.y = Math.max(5, u.y - 0.2);
      u.x += (9 - u.x) * 0.03;
      u.fx = 0;
      u.fy = 1;
      return true;
    }
    if (--u.actT <= 0) {
      u.actT = Math.round((d.actEvery - u.phase) * TICK);
      bossAct(S, u, d, d.acts[u.act++ % d.acts.length]);
    }
    return false;
  }
  function summon(S, u, uid, n) {
    const f = FORM[n] || FORM[4],
      ids = [];
    for (let i = 0; i < f.length; i++) {
      const s = mkUnit(S, u.owner, uid, u.x + f[i][0] * 2.4, u.y + 1.8 + f[i][1], 10);
      clampPos(s);
      riverFix(s, true);
      ids.push(s.id);
    }
    S.ev.push({ e: 'summon', id: u.id, x: u.x, y: u.y + 1.5, ids });
  }
  function bossAct(S, u, d, act) {
    S.ev.push({ e: 'bossact', id: u.id, act, x: u.x, y: u.y });
    if (act === 'summon') summon(S, u, d.minion, d.minions);
    else if (act === 'roar') {
      // shoves everyone near it away and drives its helpers on
      for (const e of S.ents) {
        if (e.hp <= 0 || e.k !== 'troop' || e === u) continue;
        if (e.owner === u.owner) {
          e.rage = Math.max(e.rage, 5 * TICK);
          continue;
        }
        const dx = e.x - u.x,
          dy = e.y - u.y,
          l = Math.sqrt(dx * dx + dy * dy);
        if (l > 5 || l < 0.001) continue;
        e.x += (dx / l) * 1.6;
        e.y += (dy / l) * 1.6;
        e.stun = Math.max(e.stun, TICK);
        clampPos(e);
        riverFix(e, true);
      }
    } else {
      // three marked spots: on troops or buildings of the players, or on their towers when freezing
      const pool = S.ents.filter(e => e.owner !== u.owner && e.hp > 0 && (act === 'freeze' ? e.k === 'tower' : e.k !== 'tower'));
      for (let i = 0; i < (act === 'freeze' ? 2 : 3); i++) {
        const e = pool.length ? pool.splice(Math.floor(rng(S) * pool.length), 1)[0] : null;
        const x = e ? e.x : 2 + rng(S) * 14,
          y = e ? e.y : 18 + rng(S) * 8;
        if (act === 'freeze') mark(S, 'ice', x, y, 2, 2 * TICK, 120, 0, 4 * TICK);
        else mark(S, d.n === 'Cinderhulk' ? 'fire' : 'rock', x, y, 1.8, 2 * TICK, 420, 0);
      }
    }
  }

  // Moves a projectile. Returns false once it has landed.
  function updProj(S, pr, idx) {
    const t = idx.get(pr.tid) || null;
    if (t && t.hp > 0) {
      pr.tx = t.x;
      pr.ty = t.y;
    }
    if (pr.fall !== undefined) {
      pr.fall--;
      if (pr.fall > 0) return true;
      impact(S, pr, t);
      return false;
    }
    const dx = pr.tx - pr.x,
      dy = pr.ty - pr.y,
      d = Math.sqrt(dx * dx + dy * dy);
    const st = pr.spd * DT;
    if (d <= st) {
      pr.x = pr.tx;
      pr.y = pr.ty;
      impact(S, pr, t);
      return false;
    }
    pr.x += (dx / d) * st;
    pr.y += (dy / d) * st;
    return true;
  }
  // A projectile lands: splash or a single hit.
  function impact(S, pr, t) {
    const d = (pr.card && UNITS[pr.card]) || {};
    if (d.shotPool) spill(S, pr.owner, pr.tx, pr.ty, d.shotPool);
    if (pr.splash) area(S, pr.owner, pr.tx, pr.ty, pr.splash, pr.dmg, { tg: pr.tg, slow: pr.slow, burn: d.burn });
    else if (t && t.hp > 0) {
      hurt(S, t, pr.dmg);
      if (pr.slow && t.slow < pr.slow) t.slow = pr.slow;
      if (d.burn) ignite(t, d.burn, S.players[pr.owner].mul.dmg);
    }
    S.ev.push({ e: 'impact', kind: pr.kind, x: pr.tx, y: pr.ty, tid: t ? t.id : 0, air: t ? t.air : false });
  }

  // Counts down a spell in flight, then applies it (once per wave). Returns false when it's done.
  function updSpell(S, sp) {
    if (--sp.t > 0) return true;
    const d = CARDS[sp.type];
    if (sp.type === 'gobdrop') {
      const us = spawnGroup(S, sp.owner, 'goblins', sp.x, sp.y, 6);
      S.ev.push({ e: 'spell', type: sp.type, x: sp.x, y: sp.y, owner: sp.owner, ids: us.map(u => u.id) });
      return false;
    }
    if (d.heal) heal(S, sp.owner, sp.x, sp.y, d.rad, Math.round(d.heal * S.players[sp.owner].mul.dmg * tod(S, sp.type, 'heal')));
    else if (d.rage) enrage(S, sp.owner, sp.x, sp.y, d.rad, Math.round(d.rage * TICK));
    else
      area(S, sp.owner, sp.x, sp.y, d.rad, d.dmg * tod(S, sp.type, 'dmg') * (1 + 0.2 * perk(S, sp.owner, 'ember')), {
        tg: 'ag',
        tmul: d.tmul,
        stun: d.stun ? Math.round(d.stun * TICK) : 0,
        frz: d.frz ? Math.round(d.frz * TICK) : 0,
        knock: d.knock,
      });
    S.ev.push({ e: 'spell', type: sp.type, x: sp.x, y: sp.y, owner: sp.owner, wave: sp.wave });
    if (d.waves && ++sp.wave < d.waves) {
      sp.t = d.waveT || 6;
      return true;
    }
    return false;
  }

  // Pushes overlapping units apart, heavier ones giving way less, and keeps them out of towers, buildings and the river.
  function collide(S) {
    const tr = [];
    for (const e of S.ents) if (e.hp > 0 && e.k === 'troop') tr.push(e);
    const n = tr.length;
    for (let i = 0; i < n; i++) {
      const a = tr[i];
      for (let j = i + 1; j < n; j++) {
        const b = tr[j];
        if (a.air !== b.air) continue;
        if ((wades(a) && a.y > RY0 && a.y < RY1) || (wades(b) && b.y > RY0 && b.y < RY1)) continue;
        const dx = b.x - a.x,
          dy = b.y - a.y,
          rs = (a.r + b.r) * 0.9;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rs * rs) continue;
        let d = Math.sqrt(d2),
          nx,
          ny;
        if (d < 1e-6) {
          nx = (a.id + b.id) & 1 ? 1 : -1;
          ny = 0;
          d = 0;
        } else {
          nx = dx / d;
          ny = dy / d;
        }
        const ov = (rs - d) * 0.5;
        const ma = a.deploy > 0 ? a.mass * 4 : a.mass,
          mb = b.deploy > 0 ? b.mass * 4 : b.mass;
        const wa = mb / (ma + mb),
          wb = ma / (ma + mb);
        a.x -= nx * ov * wa;
        a.y -= ny * ov * wa;
        b.x += nx * ov * wb;
        b.y += ny * ov * wb;
        // two walkers meeting head-on (e.g. two giants on a bridge): both keep to their right and slide past
        if (!a.lock && !b.lock && !(a.deploy > 0) && !(b.deploy > 0) && a.owner !== b.owner) {
          const la = Math.sqrt(a.fx * a.fx + a.fy * a.fy),
            lb = Math.sqrt(b.fx * b.fx + b.fy * b.fy);
          if (la > 1e-6 && lb > 1e-6 && (a.fx * b.fx + a.fy * b.fy) / (la * lb) < -0.5) {
            const sa = Math.min(0.06, ov * 0.6);
            a.x += (-a.fy / la) * sa;
            a.y += (a.fx / la) * sa;
            b.x += (-b.fy / lb) * sa;
            b.y += (b.fx / lb) * sa;
          }
        }
      }
    }
    // static bodies
    for (const s of S.ents) {
      if (s.hp <= 0 || (s.k !== 'tower' && s.k !== 'bld')) continue;
      if (s.k === 'tower' && s.king && false) continue;
      for (const a of tr) {
        if (a.air) continue;
        const dx = a.x - s.x,
          dy = a.y - s.y,
          rs = a.r + s.r * 0.92;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rs * rs) continue;
        let d = Math.sqrt(d2),
          nx,
          ny;
        if (d < 1e-6) {
          nx = 0;
          ny = a.owner === 0 ? 1 : -1;
          d = 0;
        } else {
          nx = dx / d;
          ny = dy / d;
        }
        a.x = s.x + nx * rs;
        a.y = s.y + ny * rs;
      }
    }
    for (const a of tr) {
      clampPos(a);
      riverFix(a, false);
    }
  }

  // What a death causes: crowns and a waking king for a tower, spawned units or an explosion for some cards.
  function onDeath(S, e) {
    const d = UNITS[e.card];
    if (e.k === 'tower') {
      S.ruins.push({ owner: e.owner, lane: e.lane, x: e.x, y: e.y, king: e.king, t: S.tick });
      const other = 1 - e.owner;
      if (e.king) {
        S.players[other].crowns = S.lanes + 1;
      } else {
        S.players[other].crowns++;
        wake(S, e.owner);
        if (perk(S, other, 'salvage')) S.players[other].e = Math.min(EMAX, S.players[other].e + 4 * EU);
        if (S.feat.power)
          for (let p = 0; p < S.players.length; p++)
            if (teamOf(p) === e.owner) {
              S.players[p].lost = e.lane;
              owe(S, p);
            }
      }
      S.ev.push({ e: 'towerdown', owner: e.owner, king: e.king, x: e.x, y: e.y, lane: e.lane });
      return;
    }
    if (e.boss) S.bossDead = true;
    S.ev.push({ e: 'death', id: e.id, card: e.card, x: e.x, y: e.y, owner: e.owner, air: e.air, k: e.k });
    if (d && d.pool) spill(S, e.owner, e.x, e.y, d.pool);
    if (d && d.deathSpawn && !e.reborn) {
      const f = FORM[d.deathSpawn] || FORM[4];
      for (let i = 0; i < d.deathSpawn; i++) {
        const s = mkUnit(S, e.owner, d.spawn, e.x + f[i][0] * 0.8, e.y + f[i][1] * 0.8, 4);
        if (s.k === 'bld' && s.y > RY0 - 0.5 && s.y < RY1 + 0.5) s.y = s.py = s.y <= 16 ? RY0 - 0.5 : RY1 + 0.5; // an egg doesn't float
        clampPos(s);
        riverFix(s, true);
      }
    }
    if (d && d.deathDmg) {
      S.projs.push({
        id: S.nid++,
        owner: e.owner,
        kind: 'drop',
        x: e.x,
        y: e.y,
        sx: e.x,
        sy: e.y,
        tid: 0,
        tx: e.x,
        ty: e.y,
        spd: 6,
        dmg: Math.round(d.deathDmg * S.players[e.owner].mul.dmg),
        splash: 2,
        tg: 'g',
        d0: 0.1,
        from: 0,
        fall: 14,
      });
    }
  }

  // Ends the match. winner: 0, 1 or -1 for a draw.
  function end(S, winner, reason) {
    S.over = true;
    S.winner = winner;
    S.reason = reason;
    S.ev.push({ e: 'end', winner, reason });
  }

  // Advances the match by one tick with the commands for that tick. The order in here matters for determinism.
  function step(S, cmds) {
    if (S.over) return;
    useLanes(S);
    if (cmds && cmds.length) {
      const cs = cmds.slice().sort((a, b) => a.p - b.p || (a.s || 0) - (b.s || 0));
      for (const c of cs) apply(S, c.p, c);
    }
    const rate = S.ot ? 3 : S.tick >= S.x2T ? 2 : 1;
    const add = rate * (S.erate || 1),
      pe = S.rules && S.rules.erate;
    for (let pi = 0; pi < S.players.length; pi++) {
      const P = S.players[pi];
      P.e += (pe ? add * pe[teamOf(pi)] : add) * (1 + 0.07 * perk(S, pi, 'well'));
      if (P.e > EMAX) P.e = EMAX;
    }
    // story rule: a storm that strikes a random point of the arena every few seconds (hits both sides)
    if (S.rules && S.rules.storm && S.tick > 3 * TICK && S.tick % Math.round(S.rules.storm * TICK) === 0) {
      const x = 1.5 + rng(S) * 15,
        y = 3 + rng(S) * 26;
      for (const pp of [0, 1]) area(S, pp, x, y, 1.6, 95, { tg: 'ag', tmul: 0.35, stun: Math.round(0.5 * TICK) });
      S.ev.push({ e: 'storm', x, y });
    }
    if (S.feat.arena) updArena(S);
    if (S.marks.length) updMarks(S);
    if (S.pools.length) updPools(S);
    if (S.br) updBridges(S);
    for (const e of S.ents) {
      e.px = e.x;
      e.py = e.y;
    }
    const idx = new Map();
    for (const e of S.ents) idx.set(e.id, e);
    // spells
    if (S.spells.length) S.spells = S.spells.filter(sp => updSpell(S, sp));
    // entities
    const list = S.ents.slice();
    for (const u of list) {
      if (u.hp <= 0) continue;
      if (u.rage > 0) u.rage--;
      if (u.slow > 0) u.slow--;
      if (u.burn > 0) updBurn(S, u);
      if (u.hp <= 0) continue;
      if (u.k === 'tower') updTower(S, u, idx);
      else if (u.k === 'bld') updBuilding(S, u, idx);
      else updTroop(S, u, idx);
    }
    if (S.projs.length) S.projs = S.projs.filter(p => updProj(S, p, idx));
    collide(S);
    // deaths
    let any = false;
    for (const e of S.ents)
      if (e.hp <= 0) {
        any = true;
        break;
      }
    if (any) {
      const dead = S.ents.filter(e => e.hp <= 0);
      S.ents = S.ents.filter(e => e.hp > 0);
      for (const e of dead) onDeath(S, e);
    }
    const c0 = S.players[0].crowns,
      c1 = S.players[1].crowns;
    S.tick++;
    if (S.boss) {
      // beat the boss before the clock runs out or the castle falls. Crowns: one, plus one per tower still up.
      if (S.bossDead) {
        S.players[0].crowns = 1 + S.ents.filter(e => e.k === 'tower' && !e.king).length;
        end(S, 0, 'boss');
      } else if (c1 > S.lanes) end(S, 1, 'king');
      else if (S.tick >= S.regT) end(S, 1, 'time');
      else if (S.tick === S.x2T) S.ev.push({ e: 'x2' });
      return;
    }
    const all = S.lanes + 1; // every tower: only a fallen king gives that many crowns
    if (c0 >= all || c1 >= all) {
      end(S, c0 >= all ? 0 : 1, 'king');
      return;
    }
    if (S.ot && c0 !== c1) {
      end(S, c0 > c1 ? 0 : 1, 'sudden');
      return;
    }
    if (S.tick === S.x2T) S.ev.push({ e: 'x2' });
    if (S.tick === S.regT) {
      if (c0 !== c1) {
        end(S, c0 > c1 ? 0 : 1, 'time');
        return;
      }
      S.ot = true;
      S.ev.push({ e: 'ot' });
    }
    if (S.tick >= S.regT + S.otT) {
      // tiebreaker: lowest tower hp loses
      const low = [1e9, 1e9];
      for (const e of S.ents) if (e.k === 'tower') low[e.owner] = Math.min(low[e.owner], e.hp);
      if (low[0] === low[1]) end(S, -1, 'draw');
      else end(S, low[0] > low[1] ? 0 : 1, 'tiebreak');
    }
  }

  // Seconds left on the clock.
  function timeLeft(S) {
    if (S.ot) return Math.max(0, (S.regT + S.otT - S.tick) / TICK);
    return Math.max(0, (S.regT - S.tick) / TICK);
  }
  // The mana multiplier of the clock right now: 1, 2 in the last third, 3 in overtime.
  function manaRate(S) {
    return S.ot ? 3 : S.tick >= S.x2T ? 2 : 1;
  }
  // Short fingerprint of the state, to notice when two phones have drifted apart.
  function hash(S) {
    let h = 2166136261 >>> 0;
    const mix = v => {
      v = v | 0;
      h ^= v & 255;
      h = Math.imul(h, 16777619);
      h ^= (v >>> 8) & 255;
      h = Math.imul(h, 16777619);
      h ^= (v >>> 16) & 255;
      h = Math.imul(h, 16777619);
      h ^= (v >>> 24) & 255;
      h = Math.imul(h, 16777619);
    };
    mix(S.tick);
    mix(S.players[0].e);
    mix(S.players[1].e);
    mix(S.ents.length);
    mix(S.projs.length);
    mix(S.pools.length);
    mix(S.fxT);
    if (S.players[2]) mix(S.players[2].e);
    if (S.br) for (const b of S.br) mix(b.w * 1000 + b.c + b.d);
    for (const e of S.ents) {
      mix(e.id);
      mix(Math.round(e.hp * 10) + (e.shield | 0));
      mix(Math.round(e.x * 1000));
      mix(Math.round(e.y * 1000));
    }
    return (h >>> 0).toString(36);
  }
  // The whole state as text, for resyncing the guest. Events are left out.
  function serialize(S) {
    const ev = S.ev;
    S.ev = [];
    const s = JSON.stringify(S);
    S.ev = ev;
    return s;
  }
  // The state back from serialize().
  function restore(str) {
    const S = JSON.parse(str);
    S.ev = [];
    useLanes(S);
    return S;
  }

  // Puts a card's units on the field without playing it, ready to go. Only for the training camp.
  function place(S, p, uid, x, y) {
    useLanes(S);
    const us = spawnGroup(S, p, uid, x, y, 1);
    for (const u of us) u.deploy = 0;
    return us;
  }

  return {
    create,
    place,
    step,
    canDeploy,
    timeLeft,
    manaRate,
    hash,
    serialize,
    restore,
    towerPos,
    useLanes,
    laneOf,
    nearBridge,
    TW,
    sideOf,
    towerAlive,
    inTowerFoot,
    teamOf,
    phase,
    hidden,
  };
})();
