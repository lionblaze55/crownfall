// Shared by the tests: loads the rules without a browser, and plays bot matches.
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const ROOT = path.join(__dirname, '..');

// Loads the game data, rules and AI into their own context. Math.random is replaced with a seeded one so
// every run gives the same result; reseed(n) restarts it.
function load(seed = 1) {
  let q = seed;
  const random = () => (q = (q * 16807) % 2147483647) / 2147483647;
  const ctx = vm.createContext({ console, Math: Object.assign(Object.create(Math), { random }) });
  const names = [
    'CARDS',
    'CARD_IDS',
    'UNITS',
    'STAGES',
    'DEFAULT_DECK',
    'TICK',
    'Sim',
    'AIPlayer',
    'LANE_SETS',
    'BR',
    'REGIONS',
    'BOSSES',
    'BOSS_LEN',
    'POWER_IDS',
    'PERK_IDS',
    'PERKS',
    'WHEN',
    'THICKETS',
    'BRIDGE',
    'ARENA_FX',
    'POWERS',
    'regionOf',
    'stageFeat',
    'ALL_FEAT',
    'START_CARDS',
    'XP_LEVEL',
    'TIERS',
    'CHESTS',
    'CHEST_IDS',
    'CARD_PRICE',
    'REFUND',
    'PAY_TIMES',
    'LEVEL_CROWNS',
    'STREAK',
    'WELCOME',
    'WEEK_CHEST',
    'TASKS',
    'Eco',
  ];
  const source = ['data.js', 'story.js', 'economy.js', 'sim.js', 'ai.js']
    .map(f => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'))
    .join('\n');
  vm.runInContext(source + `\nObject.assign(globalThis, { ${names.join(', ')} });`, ctx, { filename: 'game.js' });
  ctx.reseed = n => (q = n);
  return ctx;
}

// Plays a whole match between two AI profiles (three in a boss fight: the third is the partner). onTick(S) runs after
// every tick; log collects the commands.
function playGame(ctx, decks, profiles, { onTick, log, ...options } = {}) {
  const S = ctx.Sim.create({ seed: 1, decks, ...options });
  const bots = profiles.map((p, i) => new ctx.AIPlayer(ctx.Sim.teamOf(i), p, { seat: i }));
  while (!S.over) {
    const commands = bots.map(b => ({ ...b.tick(S), p: b.seat })).filter(c => c.c);
    if (log) log.push(commands);
    S.ev = [];
    ctx.Sim.step(S, commands);
    if (onTick) onTick(S);
  }
  return S;
}

// Prints a result and remembers failures; done() ends the process with the right exit code.
let failed = 0;
function check(ok, text) {
  console.log((ok ? '  ok    ' : '  FAIL  ') + text);
  if (!ok) failed++;
}
const done = () => process.exit(failed ? 1 : 0);

module.exports = { ROOT, load, playGame, check, done };
