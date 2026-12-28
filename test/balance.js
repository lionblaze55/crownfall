// Balance numbers, from bots playing each other. Not a pass/fail test.
//   node test/balance.js campaign [games]   how often a decent player beats each stage (default 60 games each)
//   node test/balance.js cards [games]      each card's win rate in random decks (default 2000 games)
const { load, playGame } = require('./lib.js');
const [what = 'campaign', count] = process.argv.slice(2);
const ctx = load(3);
const { CARDS, CARD_IDS, STAGES } = ctx;
const DECENT = { think: 0.8, react: 0.65, err: 0.08, aggro: 7.6, jitter: 0.4, smart: 0.85 };
const score = S => (S.winner === 0 ? 1 : S.winner < 0 ? 0.5 : 0);
const percent = v => (v * 100).toFixed(0).padStart(3) + '%';

if (what === 'campaign') {
  // roughly what a player owns by then
  const deck = i =>
    i < 2
      ? ctx.DEFAULT_DECK
      : i < 7
        ? ['knight', 'archers', 'rifleman', 'giant', 'arrows', 'fireball', 'bats', 'zap']
        : ['lancer', 'rifleman', 'whelp', 'valkyrie', 'giant', 'fireball', 'zap', 'bats'];
  const games = +count || 60;
  STAGES.forEach((stage, i) => {
    let won = 0;
    for (let g = 0; g < games; g++) {
      ctx.reseed(900 + g * 7 + i);
      const mods = [{ hp: 1, dmg: 1 }, stage.mul];
      won += score(
        playGame(ctx, [deck(i), stage.deck], [DECENT, stage.ai], {
          seed: 50 + g * 13 + i,
          mods,
          rules: stage.rules,
          len: stage.len,
          feat: ctx.stageFeat(i),
          arena: ctx.regionOf(stage.theme).id,
        }),
      );
    }
    console.log(String(i + 1).padStart(2), percent(won / games), '#'.repeat((won / games) * 40), stage.name);
  });
} else {
  const games = +count || 2000,
    stats = {};
  let q = 12345;
  const random = n => (q = (q * 16807) % 2147483647) % n;
  // something to push with, a damage spell and something that hits air, then anything
  const randomDeck = () => {
    const deck = [];
    const pick = ok => {
      const pool = CARD_IDS.filter(c => !deck.includes(c) && ok(CARDS[c]));
      deck.push(pool[random(pool.length)]);
    };
    pick(c => c.tags.includes('win') || c.tags.includes('tank'));
    pick(c => c.type === 'spell' && c.dmg);
    pick(c => c.type === 'troop' && c.tg === 'ag');
    while (deck.length < 8) pick(() => true);
    return deck;
  };
  for (let g = 0; g < games; g++) {
    const decks = [randomDeck(), randomDeck()];
    ctx.reseed(1 + g);
    const s = score(playGame(ctx, decks, [DECENT, DECENT], { seed: 1 + g, feat: ctx.ALL_FEAT, arena: ctx.REGIONS[g % 6].id }));
    decks.forEach((d, p) => d.forEach(c => ((stats[c] ??= { n: 0, w: 0 }).n++, (stats[c].w += p ? 1 - s : s))));
  }
  for (const [c, v] of Object.entries(stats).sort((a, b) => b[1].w / b[1].n - a[1].w / a[1].n))
    console.log(percent(v.w / v.n), String(v.n).padStart(6) + ' games ', CARDS[c].n);
}
