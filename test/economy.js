// Tests chests, the store, the daily reward and the weekly challenges, then prints how long unlocking takes for a few
// kinds of players.   node test/economy.js
const { load, check, done } = require('./lib.js');
const ctx = load(4242);
const {
  WELCOME,
  WEEK_CHEST,
  CARDS,
  CARD_IDS,
  START_CARDS,
  STAGES,
  TIERS,
  CHESTS,
  CHEST_IDS,
  CARD_PRICE,
  REFUND,
  PAY_TIMES,
  LEVEL_CROWNS,
  STREAK,
  TASKS,
  Eco,
} = ctx;
const rnd = ctx.Math.random;
const start = () => ({
  unlocked: START_CARDS.slice(),
  spare: {},
  chests: [],
  crowns: 0,
  daily: { day: 0, streak: 0 },
  week: null,
});
const at = (day, hour = 12) => new Date(2027, 0, 4 + day, hour); // day 0 is a Monday
const tier = id => TIERS.indexOf(CARDS[id].rar);

// ---------- cards and chests
check(
  CARD_IDS.every(c => TIERS.includes(CARDS[c].rar)),
  'every card has a tier',
);
check(
  TIERS.every(t => CARD_IDS.some(c => CARDS[c].rar === t)),
  'every tier has cards',
);
for (const id of CHEST_IDS) {
  const C = CHESTS[id],
    N = 20000,
    seen = TIERS.map(() => 0);
  check(Math.abs(C.odds.reduce((a, b) => a + b) - 100) < 1e-9, `${C.n}: the odds add up to 100%`);
  for (let i = 0; i < N; i++) seen[TIERS.indexOf(Eco.rollTier(C.odds, 0, rnd))]++;
  const off = Math.max(...seen.map((n, i) => Math.abs((n / N) * 100 - C.odds[i])));
  check(off < 1.5, `${C.n}: 20,000 cards come out as advertised (at most ${off.toFixed(2)} points off)`);
  let least = true,
    count = true;
  for (let i = 0; i < 300; i++) {
    const got = Eco.open(start(), id, false, rnd);
    least = least && Math.max(...got.map(g => tier(g.id))) >= TIERS.indexOf(C.least);
    count = count && got.length === C.cards;
  }
  check(least && count, `${C.n}: always ${C.cards} cards, one of them at least ${C.least}`);
}
for (let i = 1; i < CHEST_IDS.length; i++) {
  const [a, b] = [CHESTS[CHEST_IDS[i - 1]], CHESTS[CHEST_IDS[i]]];
  check(b.cards > a.cards && b.price > a.price && b.odds[4] > a.odds[4], `${b.n} beats ${a.n}`);
}
{
  const d = start();
  Eco.add(d, 'whelp');
  Eco.add(d, 'whelp');
  Eco.add(d, 'whelp');
  Eco.add(d, 'knight');
  check(Eco.copies(d, 'whelp') === 3 && d.unlocked.filter(c => c === 'whelp').length === 1, 'copies of a card add up');
  check(Eco.destroy(d, 'whelp', 99) === 2 * REFUND.rare && Eco.copies(d, 'whelp') === 1, 'only the spares can be destroyed');
  check(
    Eco.tradable(d, 'whelp') === 1 && Eco.tradable(d, 'knight') === 1,
    'the last copy can be traded, but a starting card stays',
  );
  check(Eco.remove(d, 'knight') && !Eco.remove(d, 'knight') && Eco.copies(d, 'knight') === 1, 'even if asked twice');
  Eco.add(d, 'whelp');
  d.deal = { give: ['whelp'] };
  check(Eco.spares(d, 'whelp') === 1 && Eco.tradable(d, 'whelp') === 1, 'one copy promised in a trade leaves the other free');
  d.deal = { give: ['whelp', 'whelp'] };
  check(Eco.spares(d, 'whelp') === 0 && Eco.destroy(d, 'whelp', 1) === 0, 'promised copies can’t be destroyed');
}
{
  // destroying everything has to give back much less than a chest costs, or chests would pay for themselves
  const d = start();
  d.unlocked = CARD_IDS.slice();
  for (const id of CHEST_IDS) {
    d.crowns = 0;
    for (let i = 0; i < 4000; i++) for (const g of Eco.open(d, id, false, rnd)) Eco.destroy(d, g.id, 1);
    const back = d.crowns / 4000 / CHESTS[id].price;
    check(back < 0.5, `${CHESTS[id].n}: destroying it all gives back ${Math.round(back * 100)}% of its price`);
  }
}
{
  let fine = true;
  for (let i = 0; i < 500; i++) {
    const d = start();
    for (const c of WELCOME) fine = fine && Eco.open(d, c, true, rnd).every(g => g.fresh);
  }
  check(fine, `the ${WELCOME.length} free chests never hold a duplicate`);
}

// ---------- days and weeks
{
  const d = start(),
    pays = [];
  for (let i = 0; i < 9; i++) pays.push(Eco.takeDaily(d, at(i)).pay);
  check(pays.join() === [...STREAK, STREAK[6], STREAK[6]].join(), `the daily reward grows with the streak (${pays})`);
  check(!Eco.daily(d, at(8, 23)), 'it comes once a day');
  check(!Eco.daily(d, at(7)), 'flying west does not break the streak');
  check(Eco.daily(d, at(10)).streak === 1, 'missing a day starts over');
  check(Eco.daily(d, at(-300)).streak === 1, 'a clock that was wrong does not lock you out');
  const w = Eco.weekOf(at(0));
  check([0, 6].every(i => Eco.weekOf(at(i, 23)) === w) && Eco.weekOf(at(7, 0)) === w + 1, 'weeks run from Monday to Sunday');
  check(Eco.weekLeft(at(6, 23)) === 36e5 && Eco.weekLeft(at(0, 0)) === 7 * 864e5, 'the countdown ends on Monday at midnight');
}
{
  const d = start();
  let fine = true;
  for (let w = 0; w < 200; w++) {
    const old = d.week && d.week.tasks.map(t => t.id);
    fine = fine && Eco.turnWeek(d, at(w * 7), rnd) && !Eco.turnWeek(d, at(w * 7 + 6), rnd);
    const { cards, tasks } = d.week;
    fine = fine && new Set(cards).size === 3 && cards.every(c => !d.unlocked.includes(c));
    fine = fine && new Set(tasks.map(t => t.id)).size === 3 && !(old && tasks.some(t => old.includes(t.id)));
  }
  check(fine, 'every week has three cards you don’t have and three challenges the last week didn’t');
  d.unlocked = CARD_IDS.slice(1);
  Eco.turnWeek(d, at(7000), rnd);
  check(d.week.cards.join() === CARD_IDS[0], 'with one card missing, that card is for sale');
  d.unlocked = CARD_IDS.slice();
  Eco.turnWeek(d, at(7007), rnd);
  check(d.week.cards.length === 0, 'with every card owned there is nothing left to sell');
}

// ---------- battles
const fight = o => ({ win: true, draw: false, crowns: 3, lost: 0, times: 1, length: 1, kind: '', played: [], ...o });
{
  const d = start();
  d.week = {
    n: 0,
    cards: [],
    tasks: [
      { id: 'win', have: 5 },
      { id: 'spells', have: 0 },
      { id: 'boss', have: 0 },
    ],
  };
  const lines = Eco.battle(d, fight({ played: ['zap', 'knight', 'arrows'] }));
  check(d.crowns === lines.reduce((a, l) => a + l.n, 0), `a battle pays what the results screen says (${d.crowns})`);
  check(
    lines.some(l => l.text === TASKS.win.d) && d.week.tasks[1].have === 2,
    'it moves the challenges on and pays finished ones',
  );
  const again = Eco.battle(d, fight({}));
  check(!again.some(l => l.text === TASKS.win.d), 'a challenge pays once');
  d.week.tasks = [
    { id: 'win', have: 6 },
    { id: 'spells', have: 25 },
    { id: 'play', have: 9 },
  ];
  d.week.chest = 'royal';
  Eco.battle(d, fight({}));
  Eco.battle(d, fight({}));
  check(d.chests.length === 1 && d.chests[0].kind === 'royal', 'finishing the last of the three gives the week’s chest, once');
  check(Object.values(WEEK_CHEST).reduce((a, b) => a + b) === 100, 'the odds for that chest add up to 100%');
  const won = Eco.battle(start0(), fight({}))[0].n;
  check(won > Eco.battle(start0(), fight({ win: false, crowns: 0 }))[0].n, 'winning pays more than losing');
}
function start0() {
  return { ...start(), week: { n: 0, cards: [], tasks: [] } };
}

// ---------- how long it takes
// Plays weeks of battles for one kind of player and notes the day each number of cards was reached. They buy one of the
// week's cards when they can afford it, and otherwise the best chest they can.
function live({ perDay, skill, daysOff = 0 }, day0 = 0) {
  const d = start(),
    marks = {};
  // opens a chest and destroys the duplicates
  const unbox = (kind, gift) => {
    for (const g of Eco.open(d, kind, gift, rnd)) if (!g.fresh) Eco.destroy(d, g.id, 1);
  };
  for (const c of WELCOME) unbox(c, true);
  let xp = 0,
    stage = 0,
    games = 0,
    saving = 0;
  for (let day = 0; day < 3000; day++) {
    if (rnd() < daysOff) continue;
    const t = at(day0 + day);
    if (Eco.turnWeek(d, t, rnd)) saving = 0;
    Eco.takeDaily(d, t);
    for (let g = 0; g < perDay; g++) {
      games++;
      const camp = stage < 30 && rnd() < 0.5,
        win = rnd() < skill,
        kind = camp ? 'stage' : rnd() < 0.25 ? 'run' : rnd() < 0.15 ? 'boss' : '',
        hard = !kind && rnd() < 0.4;
      const played = Array.from({ length: 16 }, () => d.unlocked[Math.floor(rnd() * d.unlocked.length)]);
      const times = kind === 'boss' ? PAY_TIMES.boss : hard ? PAY_TIMES.hard : 1;
      const crowns = win ? 1 + Math.floor(rnd() * 3) : rnd() < 0.5 ? 1 : 0;
      Eco.battle(
        d,
        fight({ win, crowns, lost: rnd() < 0.4 ? 0 : 1, times, kind, hard, played, first: camp && win ? stage : undefined }),
      );
      const before = Math.floor(xp / 100);
      xp += win ? (camp ? 60 : 40) : 12;
      d.crowns += (Math.floor(xp / 100) - before) * LEVEL_CROWNS;
      if (camp && win) {
        if (STAGES[stage].chest) unbox(STAGES[stage].chest);
        stage++;
      }
      while (d.chests.length) unbox(d.chests.pop().kind);
      // shopping
      const left = CARD_IDS.length - d.unlocked.length,
        cost = c => CARD_PRICE[CARDS[c].rar];
      const wish = d.week.cards.filter(c => !d.unlocked.includes(c)).sort((a, b) => cost(b) - cost(a));
      const buy = wish.find(c => cost(c) <= d.crowns);
      if (buy && left < 26) {
        d.crowns -= cost(buy);
        d.unlocked.push(buy);
      }
      const goal = left > 26 ? 'crate' : left > 20 ? 'iron' : left > 12 ? 'royal' : 'sunfall';
      const hold = left <= 8 && wish.length ? cost(wish[wish.length - 1]) : 0; // near the end, save for a card instead
      while (d.crowns >= CHESTS[goal].price + hold && d.unlocked.length < CARD_IDS.length) {
        Eco.spend(d, CHESTS[goal].price);
        unbox(goal);
      }
    }
    for (const n of [15, 20, 30, 36, 40]) if (d.unlocked.length >= n && !marks[n]) marks[n] = { day: day + 1, games };
    if (marks[40]) break;
  }
  return marks;
}
console.log('\n  Typical days until a player owns this many cards (battles played):');
const people = [
  ['a match or two a day', { perDay: 2, skill: 0.55, daysOff: 0.2 }],
  ['five matches a day', { perDay: 5, skill: 0.6, daysOff: 0.05 }],
  ['fifteen matches a day', { perDay: 15, skill: 0.65 }],
];
for (const [name, who] of people) {
  const runs = Array.from({ length: 200 }, () => live(who));
  const mid = (n, k) => runs.map(r => r[n][k]).sort((a, b) => a - b)[100];
  const cells = [15, 20, 30, 36, 40].map(n => `${n}: ${mid(n, 'day')} (${mid(n, 'games')})`);
  console.log(`    ${name.padEnd(24)}${cells.join('   ')}`);
  if (who.perDay === 5) {
    check(mid(20, 'day') <= 21, 'a regular player has half the cards within three weeks');
    check(mid(40, 'day') >= 200 && mid(40, 'day') <= 330, 'and every card after most of a year');
  }
}
done();
