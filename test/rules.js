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
done();
