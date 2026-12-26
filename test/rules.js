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
          else if (card !== 'boar' && unit.hp > 0 && Math.abs(x - 9) > 1 && unit.x < 9 !== x < 9) wrong.push(where);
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
done();
