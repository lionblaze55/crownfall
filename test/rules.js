// Tests the rules without a browser: matches replay exactly, troops take the right bridge, and nobody
// gets stuck. Takes about a minute.   node test/rules.js
const { load, playGame, check, done } = require('./lib.js');
const ctx = load();
const { Sim, CARDS, STAGES } = ctx;
const walkers = Object.keys(CARDS).filter(c => CARDS[c].type === 'troop' && !CARDS[c].air);

// ---------- the same commands always give the same match (multiplayer depends on it)
{
  let same = 0;
  const games = 24;
  for (let g = 0; g < games; g++) {
    const a = STAGES[g % STAGES.length],
      b = STAGES[(g * 7 + 3) % STAGES.length],
      log = [];
    const setup = { seed: 500 + g, erate: [1, 2, 0.5, 3][g % 4], rules: a.rules };
    const S = playGame(ctx, [a.deck, b.deck], [a.ai, b.ai], { ...setup, log });
    // replay the commands through a save and load halfway, like a multiplayer resync
    let R = Sim.create({ ...setup, decks: [a.deck, b.deck] });
    log.forEach((commands, i) => {
      if (i === log.length >> 1) R = Sim.restore(Sim.serialize(R));
      R.ev = [];
      Sim.step(R, commands);
    });
    if (Sim.hash(R) === Sim.hash(S)) same++;
  }
  check(same === games, `replays match: ${same} of ${games}`);
}

// Puts one card on the field, whatever is in the hand. Returns its first unit, or null.
function deploy(card, owner, x, y) {
  const deck = [card, ...ctx.CARD_IDS.filter(c => c !== card)].slice(0, 8);
  const S = Sim.create({ seed: 5, decks: [deck, deck] });
  if (!Sim.canDeploy(S, owner, card, x, y)) return null;
  S.players[owner].e = 560;
  S.players[owner].hand[0] = card;
  Sim.step(S, [{ p: owner, c: card, x, y }]);
  return { S, unit: S.ents.find(e => e.owner === owner && e.k === 'troop') };
}

// ---------- every walking troop reaches the river from every tile, over the nearest bridge
{
  let total = 0;
  const stuck = [],
    wrong = [];
  for (const card of walkers)
    for (const owner of [0, 1])
      for (let x = 0.5; x < 18; x++)
        for (let ly = 17.5; ly < 32; ly++) {
          const start = deploy(card, owner, x, owner ? 32 - ly : ly);
          if (!start) continue;
          const { S, unit } = start;
          total++;
          let t = 0;
          while (t < 700 && unit.hp > 0 && (owner ? unit.y < 15 : unit.y > 17)) {
            S.ev = [];
            Sim.step(S, []);
            t++;
          }
          const where = `${card} player ${owner} (${x}, ${ly})`;
          if (t >= 700) stuck.push(where);
          else if (!CARDS[card].swim && unit.hp > 0 && Math.abs(x - 9) > 1 && unit.x < 9 !== x < 9) wrong.push(where);
        }
  check(!stuck.length, `troops reach the river: ${total - stuck.length} of ${total} ${stuck.slice(0, 5).join(', ')}`);
  check(!wrong.length, `troops use the bridge on their side: ${wrong.length} wrong ${wrong.slice(0, 5).join(', ')}`);
}

// ---------- in real matches, hardly anyone stands still for three seconds without a reason
{
  let units = 0,
    stalled = 0;
  for (let g = 0; g < 30; g++) {
    ctx.reseed(1000 + g);
    const a = STAGES[g % STAGES.length],
      b = STAGES[(g * 7 + 3) % STAGES.length],
      seen = new Map();
    playGame(ctx, [a.deck, b.deck], [a.ai, b.ai], {
      seed: 100 + g,
      onTick(S) {
        if (S.tick % 20) return;
        for (const e of S.ents) {
          if (e.k !== 'troop' || e.air || e.hp <= 0) continue;
          const last = seen.get(e.id);
          if (!last) units++;
          const busy = e.lock || e.deploy > 0 || e.frz > 0 || e.stun > 0 || e.wind > 0;
          const still = last && !busy && Math.hypot(e.x - last.x, e.y - last.y) < 0.25 ? last.still + 1 : 0;
          if (still === 3) stalled++;
          seen.set(e.id, { x: e.x, y: e.y, still });
        }
      },
    });
  }
  check(stalled / units < 0.005, `troops standing still in matches: ${stalled} of ${units}`);
}
// ---------- the abilities added in 1.9, each on a small staged field
{
  const field = () => Sim.create({ seed: 9, decks: [ctx.DEFAULT_DECK, ctx.DEFAULT_DECK] });
  // Plays a card for a player whatever is in the hand, and returns the units it made.
  const put = (S, p, card, x, y) => {
    const before = new Set(S.ents.map(e => e.id));
    S.players[p].e = 560;
    S.players[p].hand[0] = card;
    Sim.step(S, [{ p, c: card, x, y }]);
    return S.ents.filter(e => !before.has(e.id));
  };
  // Runs some ticks and returns the events of all of them.
  const run = (S, ticks) => {
    const events = [];
    for (let i = 0; i < ticks && !S.over; i++) {
      S.ev = [];
      Sim.step(S, []);
      events.push(...S.ev);
    }
    return events;
  };
  const speed = (S, u) => {
    const x = u.x,
      y = u.y;
    run(S, 1);
    return Math.hypot(u.x - x, u.y - y) * ctx.TICK;
  };

  {
    const S = field(),
      guards = put(S, 0, 'pavisers', 9, 24.5);
    for (let i = 0; i < 2; i++) {
      put(S, 1, 'zap', guards[0].x, guards[0].y);
      run(S, 6);
    }
    const held = guards.every(g => g.hp === g.maxHp && g.shield === 0);
    put(S, 1, 'zap', guards[0].x, guards[0].y);
    run(S, 6);
    check(held && guards.every(g => g.hp <= 0), 'a shield soaks whole hits, then the troop is as fragile as it looks');
  }
  {
    const S = field(),
      [knight] = put(S, 0, 'knight', 9, 24);
    run(S, 25);
    const normal = speed(S, knight);
    put(S, 0, 'wardrums', knight.x, knight.y);
    run(S, 8);
    const raged = knight.rage > 0 && speed(S, knight) > normal * 1.2;
    run(S, 200);
    check(raged && knight.rage === 0, 'War Drums speed troops up for a while');
  }
  {
    const S = field(),
      [giant] = put(S, 0, 'giant', 3.5, 19);
    put(S, 1, 'rimecaster', 3.5, 12);
    run(S, 25);
    const normal = speed(S, giant);
    let t = 0;
    while (giant.slow <= 0 && t++ < 300) run(S, 1);
    check(giant.slow > 0 && speed(S, giant) < normal * 0.8, 'the Rimecaster slows what it hits');
  }
  {
    const S = field();
    put(S, 0, 'stormcaller', 3.5, 19);
    put(S, 1, 'brutes', 3.5, 13);
    const chains = run(S, 300).filter(e => e.e === 'chain');
    check(chains.length > 0 && Math.max(...chains.map(e => e.pts.length)) === 3, 'the Stormcaller hits three enemies at once');
  }
  {
    const S = field();
    put(S, 0, 'sunlance', 9, 21);
    put(S, 1, 'giant', 9, 13);
    const beams = run(S, 400).filter(e => e.e === 'beam');
    const stages = [0, 1, 2].map(st => beams.filter(b => b.st === st).length);
    check(
      stages.every(n => n > 0) && beams[0].st === 0,
      'the Sunlance beam grows through three strengths: ' + stages.join(', ') + ' hits',
    );
  }
  {
    const S = field(),
      [giant] = put(S, 0, 'giant', 9, 26);
    giant.hp = 1000;
    put(S, 0, 'sister', 10.5, 26);
    const pulses = run(S, 70).filter(e => e.e === 'healpulse').length;
    check(giant.hp > 1000 && pulses > 0, 'the Lantern Sister heals troops near her');
  }
}

// ---------- the abilities added in 1.12: fire, lava, the troll, the Phoenix and the Batmother
{
  const field = o => Sim.create({ seed: 9, decks: [ctx.DEFAULT_DECK, ctx.DEFAULT_DECK], ...o });
  const put = (S, p, card, x, y) => {
    const had = new Set(S.ents.map(e => e.id));
    S.players[p].e = 560;
    S.players[p].hand[0] = card;
    Sim.step(S, [{ p, c: card, x, y }]);
    return S.ents.filter(e => !had.has(e.id));
  };
  const run = (S, ticks) => {
    const events = [];
    for (let i = 0; i < ticks && !S.over; i++) {
      S.ev = [];
      Sim.step(S, []);
      events.push(...S.ev);
    }
    return events;
  };
  // Stands a unit somewhere, awake.
  const move = (u, x, y) => Object.assign(u, { x, y, px: x, py: y, deploy: 0 });

  {
    const S = field(),
      [giant] = put(S, 1, 'giant', 9, 12),
      bows = put(S, 0, 'cinderbows', 9, 20);
    move(giant, 9, 14.5);
    bows.forEach((b, i) => move(b, 8.5 + i, 19));
    let t = 0;
    while (!(giant.burn > 0) && t++ < 100) run(S, 1);
    bows.forEach(b => (b.hp = 0));
    run(S, 12);
    const hp = giant.hp;
    run(S, 20);
    check(giant.burn > 0 && giant.hp < hp, 'a burning troop goes on losing health');
    put(S, 0, 'freeze', giant.x, giant.y);
    run(S, 30);
    check(giant.burn === 0, 'freezing it puts the fire out');
  }
  {
    const S = field(),
      [golem] = put(S, 1, 'golem', 9, 12),
      bows = put(S, 0, 'cinderbows', 9, 20);
    move(golem, 9, 14.5);
    bows.forEach((b, i) => move(b, 8.5 + i, 19));
    run(S, 80);
    check(golem.hp < golem.maxHp && golem.burn === 0, 'lava troops take the arrows but don’t burn');
  }
  {
    const S = field(),
      [turtle] = put(S, 0, 'slagback', 9, 20),
      [knight] = put(S, 1, 'knight', 9, 12),
      [ember] = put(S, 1, 'emberlings', 9, 12),
      [bat] = put(S, 1, 'bats', 9, 12),
      [mine] = put(S, 0, 'giant', 9, 24);
    move(turtle, 9, 20).hp = 1;
    turtle.hp = 0;
    const events = run(S, 1);
    for (const u of [knight, ember, bat, mine]) move(u, 9, 20).frz = 60;
    const all = [knight, ember, bat, mine].map(u => u.hp);
    run(S, 15);
    const hurt = [knight, ember, bat, mine].map((u, i) => u.hp < all[i]);
    check(events.some(e => e.e === 'pool') && hurt[0], 'a dead Slagback leaves lava that hurts what stands in it');
    check(!hurt[1] && !hurt[2] && !hurt[3], 'but not lava troops, flyers or its own side');
    run(S, 100);
    check(S.pools.length === 0, 'and it cools down again');
  }
  {
    const S = field(),
      [troll] = put(S, 0, 'troll', 9, 25);
    run(S, 25);
    troll.hp = 1000;
    troll.hitT = S.tick;
    run(S, 45);
    const early = troll.hp;
    run(S, 60);
    check(early === 1000 && troll.hp > 1200, `the Bridge Troll heals once nobody has hurt him for a while (${troll.hp})`);
    troll.hp = 1000;
    troll.burn = 200;
    troll.burnD = 1;
    run(S, 100);
    check(troll.hp < 1000, 'fire keeps him from healing');
  }
  {
    const S = field(),
      [bird] = put(S, 0, 'phoenix', 9, 26);
    run(S, 25);
    bird.hp = 0;
    run(S, 2);
    const egg = S.ents.find(e => e.card === 'egg');
    check(egg && egg.k === 'bld', 'a dead Phoenix leaves an egg');
    run(S, 85);
    const back = S.ents.find(e => e.card === 'phoenix');
    check(back && back.hp < back.maxHp && !S.ents.includes(egg), 'the egg hatches into a weaker one');
    back.hp = 0;
    run(S, 90);
    check(!S.ents.some(e => e.card === 'phoenix' || e.card === 'egg'), 'which leaves no second egg');
    const R = field(),
      [bird2] = put(R, 0, 'phoenix', 9, 26);
    run(R, 25);
    bird2.hp = 0;
    run(R, 2);
    R.ents.find(e => e.card === 'egg').hp = 0;
    run(R, 90);
    check(!R.ents.some(e => e.card === 'phoenix'), 'a broken egg stays broken');
  }
  {
    const S = field(),
      [golem] = put(S, 0, 'golem', 9, 25);
    run(S, 25);
    golem.hp = 0;
    run(S, 2);
    check(S.ents.filter(e => e.card === 'slaglet').length === 2, 'two Slaglets crawl out of a dead Magma Golem');
  }
  {
    const S = field(),
      [witch] = put(S, 0, 'batmother', 9, 26);
    run(S, 60);
    const first = S.ents.filter(e => e.card === 'bat').length;
    witch.hp = 0;
    run(S, 2);
    const last = S.ents.filter(e => e.card === 'bat');
    check(
      first === 2 && last.length === 5 && last.every(b => b.air),
      'the Batmother sends out two bats, and three more when she falls',
    );
  }
  {
    const S = field(),
      [newt] = put(S, 0, 'salamander', 9, 18);
    let wet = false;
    for (let i = 0; i < 120 && newt.hp > 0; i++) {
      run(S, 1);
      if (newt.y > 15 && newt.y < 17 && Math.abs(newt.x - 9) < 3) wet = true;
    }
    check(wet, 'the Salamander swims across between the bridges');
  }
  {
    // a save and load in the middle of all that changes nothing
    const deck = ['emberlings', 'cinderbows', 'slagback', 'magmancer', 'phoenix', 'batmother', 'golem', 'troll'];
    const log = [],
      setup = { seed: 12, feat: ctx.ALL_FEAT, arena: 'lava' };
    const S = playGame(ctx, [deck, deck], [STAGES[9].ai, STAGES[9].ai], { ...setup, log });
    let R = Sim.create({ ...setup, decks: [deck, deck] }),
      loads = 0;
    for (const commands of log) {
      if (R.pools.length && R.ents.some(e => e.burn > 0) && R.tick % 7 === 0 && ++loads) R = Sim.restore(Sim.serialize(R));
      R.ev = [];
      Sim.step(R, commands);
    }
    check(loads > 5 && Sim.hash(S) === Sim.hash(R), `fires, pools and eggs survive a save and load (${loads} times)`);
  }
}

// ---------- match length: the clock, double mana and overtime follow the length the host picks
{
  const S = Sim.create({ seed: 3, decks: [ctx.DEFAULT_DECK, ctx.DEFAULT_DECK], len: 60 });
  let doubled = -1;
  while (!S.over && S.tick < 5000) {
    S.ev = [];
    Sim.step(S, []);
    if (doubled < 0 && Sim.manaRate(S) === 2) doubled = S.tick;
  }
  check(
    doubled === 40 * ctx.TICK && S.tick === 90 * ctx.TICK,
    `a one-minute match doubles mana at 0:40 and ends by 1:30 (${doubled / 20}s, ${S.tick / 20}s)`,
  );
  const normal = Sim.create({ seed: 3, decks: [ctx.DEFAULT_DECK, ctx.DEFAULT_DECK] });
  check(
    normal.regT === 180 * ctx.TICK && normal.x2T === 120 * ctx.TICK && normal.otT === 60 * ctx.TICK,
    'the normal match is still three minutes',
  );
}

// ---------- the other lane layouts (not in any menu) still replay exactly, and two lanes come back after them
{
  const hashes = lanes =>
    [0, 1].map(() => {
      ctx.reseed(77);
      return Sim.hash(playGame(ctx, [STAGES[3].deck, STAGES[8].deck], [STAGES[9].ai, STAGES[9].ai], { seed: 31, lanes }));
    });
  const same = [1, 3, 4].filter(lanes => {
    const [a, b] = hashes(lanes);
    return a === b;
  });
  const S = Sim.create({ seed: 1, decks: [ctx.DEFAULT_DECK, ctx.DEFAULT_DECK] });
  check(
    same.length === 3 && ctx.BR.length === 2 && S.ents.filter(e => e.k === 'tower').length === 6,
    'other lane layouts replay exactly: ' + same.join(', '),
  );
}

// ---------- the twists: night, arenas, bridges, powers, perks and bosses
const { ALL_FEAT, REGIONS, BOSSES, BRIDGE, THICKETS, POWER_IDS, WHEN } = ctx;
const T = ctx.TICK;
// A match with no bots: run(S, ticks) steps it, put(S, p, card, x, y) plays a card for free and returns what it made.
const fresh = o => Sim.create({ seed: 5, decks: [ctx.DEFAULT_DECK, ctx.DEFAULT_DECK], ...o });
const run = (S, n, each) => {
  for (let i = 0; i < n && !S.over; i++) {
    S.ev = [];
    Sim.step(S, []);
    if (each) each(S);
  }
};
const put = (S, p, c, x, y) => {
  const had = new Set(S.ents.map(e => e.id));
  S.players[p].e = 560;
  S.players[p].hand[0] = c;
  S.ev = [];
  Sim.step(S, [{ p, c, x, y }]);
  return S.ents.filter(e => !had.has(e.id));
};

{
  const hashes = (o, decks, bots) =>
    [0, 1].map(() => {
      ctx.reseed(77);
      return Sim.hash(playGame(ctx, decks, bots, { seed: 31, ...o }));
    });
  const two = [STAGES[3].deck, STAGES[8].deck],
    bot = STAGES[9].ai;
  const bad = REGIONS.map(r => r.id).filter(arena => {
    const [a, b] = hashes({ feat: ALL_FEAT, arena, perks: [{ more: 1, well: 2, second: 1 }, {}] }, two, [bot, bot]);
    return a !== b;
  });
  for (const boss of Object.keys(BOSSES)) {
    const [a, b] = hashes({ feat: ALL_FEAT, boss, len: ctx.BOSS_LEN }, [two[0], BOSSES[boss].deck, two[1]], [bot, bot, bot]);
    if (a !== b) bad.push(boss);
  }
  check(!bad.length, 'every arena and boss fight replays exactly with all twists on' + (bad.length ? ': not ' + bad : ''));

  // the state sent to a phone that fell out of step carries everything
  ctx.reseed(5);
  const S = fresh({ feat: ALL_FEAT, arena: 'ice' });
  const bots = [0, 1].map(i => new ctx.AIPlayer(i, bot, { seat: i }));
  const step = (X, cs) => ((X.ev = []), Sim.step(X, cs));
  for (let i = 0; i < 1500; i++)
    step(
      S,
      bots.map((b, p) => ({ ...b.tick(S), p })).filter(c => c.c),
    );
  const C = Sim.restore(Sim.serialize(S));
  {
    for (let i = 0; i < 400; i++) {
      step(S, []);
      step(C, []);
    }
    check(Sim.hash(S) === Sim.hash(C), 'a match goes on the same from a sent state');
  }
}
{
  const S = fresh({ feat: { day: true } });
  const before = Sim.phase(S);
  const day = put(S, 0, 'bonehorde', 9, 25)[0].maxHp;
  while (S.tick < S.x2T) run(S, 1);
  const night = put(S, 0, 'bonehorde', 9, 25)[0].maxHp;
  check(
    before === 1 && Sim.phase(S) === 2 && Math.abs(night / day - WHEN.bonehorde.night.hp) < 0.02,
    `night falls with double mana, and skeletons get tougher (${day} to ${night} health)`,
  );
  check(Sim.phase(fresh({})) === 0, 'without the twist there is no time of day');
}
{
  // a broken bridge sends troops round by the other one, and comes back
  const S = fresh({ feat: { bridge: true } });
  put(S, 0, 'giant', 3.5, 18);
  S.br[0].w = BRIDGE.cap;
  let lanes = new Set(),
    down = 0,
    crossed = 0;
  run(S, BRIDGE.warn + 2);
  check(S.br[0].d > 0 && S.br[1].d === 0, 'a worn bridge breaks and the other one holds');
  const [g] = put(S, 0, 'knight', 3.5, 19);
  run(S, 600, () => {
    if (S.br[0].d > 0) down++;
    if (g.hp > 0 && g.y < 16.2 && g.y > 15.2) lanes.add(g.x < 9 ? 0 : 1);
    if (g.y < 14) crossed = 1;
  });
  check(down > 200 && down <= BRIDGE.down && S.br[0].d === 0, `it is rebuilt after ${BRIDGE.down / T} seconds`);
  check(crossed && lanes.size === 1 && lanes.has(1), 'troops walk round by the bridge that stands');
}
{
  const S = fresh({ feat: { arena: true }, arena: 'forest' });
  const [k] = put(S, 0, 'knight', THICKETS[0][0], THICKETS[0][1]);
  run(S, 20);
  k.x = THICKETS[0][0];
  k.y = THICKETS[0][1];
  k.last = k.hitT = -999;
  check(Sim.hidden(S, k), 'a troop in a thicket is hidden');
  k.last = S.tick;
  check(!Sim.hidden(S, k), 'and gives itself away by attacking');
}
{
  const S = fresh({ feat: { arena: true }, arena: 'lava' });
  let hurt = 0,
    warned = 0,
    on = 0;
  run(S, 60 * T, () => {
    for (const e of S.ev) {
      if (e.e === 'arenawarn') warned = warned || S.tick;
      if (e.e === 'arena' && e.on) {
        on = on || S.tick;
        const [g] = put(S, 0, 'giant', 9, 25);
        g.x = ctx.BR[S.fx.lane];
        g.y = 16;
        g.dep = 0;
        const hp = g.hp;
        run(S, 20);
        hurt = hurt || hp - g.hp;
      }
    }
  });
  check(warned && on > warned && hurt > 0, `lava warns before it washes over a bridge, and burns (${hurt} damage)`);
}
{
  const S = fresh({ feat: { power: true } });
  const tower = S.ents.find(e => e.k === 'tower' && e.owner === 0 && !e.king);
  tower.hp = 0;
  run(S, 2);
  const offer = S.players[0].offer;
  check(offer && offer.length === 3 && new Set(offer).size === 3 && !S.players[1].offer, 'losing a tower offers three powers');
  Sim.step(S, [{ p: 0, c: '!nonsense', x: 0, y: 0 }]);
  Sim.step(S, [{ p: 1, c: '!' + offer[0], x: 0, y: 0 }]);
  check(S.players[0].offer === offer, 'only the powers on offer can be picked, and only by their player');
  const broke = POWER_IDS.filter(id => {
    const X = fresh({ feat: { power: true } });
    put(X, 0, 'knight', 9, 24);
    put(X, 1, 'knight', 9, 9);
    X.players[0].e = 100;
    X.players[0].offer = [id, 'surge', 'wall'];
    X.ents[0].hp = Math.min(X.ents[0].hp, 900);
    const n = X.ents.length,
      foe = X.ents.find(e => e.k === 'troop' && e.owner === 1),
      own = X.ents.find(e => e.k === 'troop' && e.owner === 0),
      mine = X.ents.filter(e => e.k === 'tower' && e.owner === 0);
    foe.y = 20;
    own.hp = 100;
    for (const t of mine) t.hp = Math.round(t.maxHp / 2);
    const foeHp = foe.hp;
    X.ev = [];
    Sim.step(X, [{ p: 0, c: '!' + id, x: 0, y: 0 }]);
    const did = {
      surge: X.players[0].e > 250,
      wall: X.ents.some(e => e.card === 'wall'),
      rally: own.hp > 100 && own.rage > 0,
      quake: foe.hp < foeHp && foe.stun > 0,
      masons: mine.every(t => t.hp > t.maxHp * 0.6),
      guard: X.ents.length === n + 3,
    };
    return !did[id] || X.players[0].offer;
  });
  check(!broke.length, 'every comeback power does its job' + (broke.length ? ': not ' + broke : ''));
}
{
  const S = fresh({ perks: [{ hide: 2, stone: 1, early: 1, more: 1 }, {}] });
  const [t0, t1] = [0, 1].map(p => S.ents.find(e => e.k === 'tower' && e.owner === p && e.king).maxHp);
  const mana = S.players[0].e - S.players[1].e;
  const a = put(S, 0, 'goblins', 9, 24),
    b = put(S, 1, 'goblins', 9, 8);
  check(
    a.length === b.length + 1 && a[0].maxHp > b[0].maxHp && t0 > t1 && mana > 0,
    `perks work: ${a.length} Scamps, tougher troops and towers, more mana`,
  );
}
{
  // a boss fight: no enemy towers, the partner has a hand of their own, and killing the boss wins
  const S = fresh({
    boss: 'gravemaw',
    decks: [ctx.DEFAULT_DECK, BOSSES.gravemaw.deck, ctx.DEFAULT_DECK],
    len: ctx.BOSS_LEN,
    feat: ALL_FEAT,
  });
  const boss = S.ents.find(e => e.boss);
  const [ally] = put(S, 2, 'knight', 9, 24);
  check(
    S.ents.filter(e => e.k === 'tower').length === 3 && boss && ally.owner === 0 && S.players.length === 3,
    'a boss fight has one castle, a boss, and two players on one side',
  );
  run(S, 100);
  boss.hp = 0;
  run(S, 2);
  check(S.over && S.winner === 0 && S.players[0].crowns === 3, 'bringing down the boss wins, with a crown per tower left');
  const L = fresh({ boss: 'gravemaw', decks: [ctx.DEFAULT_DECK, BOSSES.gravemaw.deck, ctx.DEFAULT_DECK], len: ctx.BOSS_LEN });
  run(L, 9999);
  check(
    L.over && L.winner === 1 && L.tick <= ctx.BOSS_LEN * T,
    `with nobody defending, the boss wins (${Math.round(L.tick / T)}s)`,
  );
}
{
  // nobody gets stuck: with every twist on, no ground troop stands around with nothing to do for long
  let stuck = 0,
    seen = 0;
  for (let g = 0; g < 12; g++) {
    ctx.reseed(g + 40);
    const still = new Map();
    playGame(ctx, [STAGES[(g * 3) % 30].deck, STAGES[(g * 5 + 2) % 30].deck], [STAGES[12].ai, STAGES[12].ai], {
      seed: g + 9,
      feat: ALL_FEAT,
      arena: REGIONS[g % 6].id,
      onTick: S => {
        for (const e of S.ents) {
          if (e.k !== 'troop' || e.hp <= 0) continue;
          const o = still.get(e.id);
          if (!o) seen++;
          if (!o || Math.abs(o.x - e.x) + Math.abs(o.y - e.y) > 0.4 || e.stun || e.frz || S.tick - e.last < 60)
            still.set(e.id, { x: e.x, y: e.y, t: S.tick });
          else if (S.tick - o.t === 160) stuck++;
        }
      },
    });
  }
  check(stuck / seen < 0.01, `with every twist on, troops don't get stuck (${stuck} of ${seen})`);
}
done();
