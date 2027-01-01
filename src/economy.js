'use strict';
// Crowns and what they buy: card tiers, chests, the weekly cards, battle pay, the daily reward and the weekly
// challenges. Only numbers and rules here, no screens (those are in store.js), so the tests can run it without a browser.
//
// This is the file to edit to make unlocking faster or slower. `node test/economy.js` prints how long it takes with the
// numbers below. Nothing here can be bought with real money.
const TIERS = ['common', 'uncommon', 'rare', 'epic', 'legendary'];

// Buying a card outright, and what a spare copy is worth when it's destroyed.
const CARD_PRICE = { common: 400, uncommon: 1000, rare: 2200, epic: 5000, legendary: 10000 },
  REFUND = { common: 10, uncommon: 25, rare: 75, epic: 200, legendary: 600 };

// The chests. cards: how many are inside. odds: chance in percent of each tier, in the order of TIERS, for every card.
// least: the last card is never below this tier.
// prettier-ignore
const CHESTS = {
  crate: { n: 'Squire’s Crate', cards: 1, price: 150, odds: [90, 9.1, 0.85, 0.045, 0.005], least: 'common', d: 'Rope, planks and hope.' },
  iron: { n: 'Knight’s Chest', cards: 2, price: 325, odds: [80, 17, 2.8, 0.18, 0.02], least: 'common', d: 'Iron bands and a proper lock.' },
  royal: { n: 'Royal Chest', cards: 3, price: 850, odds: [66, 27, 6.2, 0.7, 0.1], least: 'uncommon', d: 'Straight from Aurelian’s vault.' },
  sunfall: { n: 'Sunfall Chest', cards: 5, price: 1800, odds: [48, 36, 12.8, 2.8, 0.4], least: 'rare', d: 'Warm to the touch. It hums.' },
};
const CHEST_IDS = Object.keys(CHESTS);
// What a new player finds waiting. These three never hold a card they already have.
const LESSON_PAY = 15; // crowns for a lesson of the training camp, once each
const WELCOME = ['crate', 'iron', 'royal'];

// ---------- what a battle pays
// win, draw or loss, plus something for every crown (tower) you took, times how hard the battle was.
const PAY = { win: 20, draw: 12, loss: 6, crown: 6 };
const PAY_TIMES = { easy: 0.6, normal: 1, hard: 1.3, brutal: 1.6, friend: 1.3, boss: 1.5, stage: 1, replay: 0.7 };
const LEVEL_CROWNS = 20; // for every new level
// Beating a campaign stage for the first time. Stages with a `chest` in data.js or story.js give that as well.
const stagePay = i => 20 + 2 * i;

// ---------- the daily reward: crowns for day 1, 2, 3... of a streak. After the last one it stays there.
const STREAK = [20, 30, 40, 50, 65, 80, 120];

// ---------- weekly challenges, three at a time. stat: what they count, see countBattle.
// prettier-ignore
const TASKS = {
  play: { d: 'Finish 10 battles', stat: 'battles', goal: 10, pay: 60 },
  win: { d: 'Win 6 battles', stat: 'wins', goal: 6, pay: 80 },
  crowns: { d: 'Take 15 towers', stat: 'towers', goal: 15, pay: 80 },
  triple: { d: 'Win 3 battles with all three crowns', stat: 'triples', goal: 3, pay: 90 },
  wall: { d: 'Win 2 battles without losing a tower', stat: 'clean', goal: 2, pay: 80 },
  hard: { d: 'Beat 2 Hard or Brutal bots', stat: 'hard', goal: 2, pay: 100 },
  stage: { d: 'Win 3 campaign battles', stat: 'stages', goal: 3, pay: 70 },
  run: { d: 'Win 5 Gauntlet battles', stat: 'runs', goal: 5, pay: 100 },
  boss: { d: 'Beat a boss', stat: 'bosses', goal: 1, pay: 100 },
  troops: { d: 'Play 80 troop cards', stat: 'troops', goal: 80, pay: 60 },
  spells: { d: 'Cast 25 spells', stat: 'spells', goal: 25, pay: 60 },
  build: { d: 'Put up 12 buildings', stat: 'buildings', goal: 12, pay: 60 },
  small: { d: 'Play 40 cards that cost 2 mana or less', stat: 'small', goal: 40, pay: 70 },
  big: { d: 'Play 20 cards that cost 5 mana or more', stat: 'big', goal: 20, pay: 70 },
};
const TASKS_A_WEEK = 3;
// Finishing all of them gives a chest on top. Which one is drawn at the start of the week, with these odds in percent.
const WEEK_CHEST = { crate: 55, iron: 32, royal: 11, sunfall: 2 };

const Eco = (() => {
  const pick = (a, rnd) => a[Math.floor(rnd() * a.length)];
  const cardsOf = tier => CARD_IDS.filter(c => CARDS[c].rar === tier);

  // ---------- chests
  // A random tier. from: the lowest one allowed; the odds of the rest keep their proportions.
  function rollTier(odds, from, rnd) {
    const open = odds.map((o, i) => (i < from ? 0 : o));
    let x = rnd() * open.reduce((a, b) => a + b, 0);
    for (let i = 0; i < open.length; i++) if ((x -= open[i]) < 0) return TIERS[i];
    return TIERS[TIERS.length - 1];
  }
  // Opens a chest: adds its cards to the save and returns them, best card last: [{ id, fresh, n }]. fresh: the first copy;
  // n: how many the player has now. gift: only cards they don't have, from the next tier up if theirs has run out. The save changes right
  // away, so closing the game mid-animation loses nothing.
  function open(d, chest, gift, rnd = Math.random) {
    const C = CHESTS[chest],
      got = [];
    for (let i = 0; i < C.cards; i++) {
      let tier = TIERS.indexOf(rollTier(C.odds, i === C.cards - 1 ? TIERS.indexOf(C.least) : 0, rnd));
      const missing = () => cardsOf(TIERS[tier]).filter(c => !copies(d, c));
      while (gift && !missing().length && tier < TIERS.length - 1) tier++;
      const id = pick(gift && missing().length ? missing() : cardsOf(TIERS[tier]), rnd);
      add(d, id);
      got.push({ id, fresh: copies(d, id) === 1, n: copies(d, id) });
    }
    const rank = g => TIERS.indexOf(CARDS[g.id].rar) + (g.fresh ? 0.5 : 0);
    return got.sort((a, b) => rank(a) - rank(b));
  }

  // ---------- copies of cards. d.unlocked lists every card the player has; d.spare counts the copies beyond the first.
  const copies = (d, id) => (d.unlocked.indexOf(id) < 0 ? 0 : 1 + (d.spare[id] || 0));
  function add(d, id) {
    if (copies(d, id)) d.spare[id] = (d.spare[id] || 0) + 1;
    else d.unlocked.push(id);
  }
  // Takes one copy away, a spare if there is one. The first copy of a starting card always stays.
  function remove(d, id) {
    if (d.spare[id]) {
      if (!--d.spare[id]) delete d.spare[id];
    } else if (copies(d, id) && START_CARDS.indexOf(id) < 0) d.unlocked = d.unlocked.filter(c => c !== id);
    else return false;
    return true;
  }
  // Copies promised to someone in a trade that isn't finished, see trade.js.
  const promised = (d, id) => (d.deal ? d.deal.give.filter(c => c === id).length : 0);
  // How many copies can be destroyed, and how many can be traded away.
  const spares = (d, id) => Math.max(0, Math.min(d.spare[id] || 0, copies(d, id) - promised(d, id)));
  const tradable = (d, id) => Math.max(0, copies(d, id) - (START_CARDS.indexOf(id) >= 0 ? 1 : 0) - promised(d, id));
  // Destroys up to n spare copies. Returns the crowns they gave.
  function destroy(d, id, n) {
    const k = Math.min(n, spares(d, id)),
      pay = k * REFUND[CARDS[id].rar];
    for (let i = 0; i < k; i++) remove(d, id);
    d.crowns += pay;
    return pay;
  }

  // Pays for something. Returns false if there aren't enough crowns.
  function spend(d, n) {
    if (d.crowns < n) return false;
    d.crowns -= n;
    return true;
  }

  // ---------- days and weeks, by the device's own calendar. Weeks start on Monday.
  const dayOf = t => Math.floor(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5);
  const weekOf = t => Math.floor((dayOf(t) + 3) / 7);
  // Milliseconds until next Monday.
  function weekLeft(t) {
    const days = 7 - ((t.getDay() + 6) % 7);
    return new Date(t.getFullYear(), t.getMonth(), t.getDate() + days) - t;
  }

  // The daily reward waiting for the player: { streak, pay }, or null if today's is taken. Missing a day starts over.
  function daily(d, t) {
    const today = dayOf(t),
      last = d.daily.day;
    // yesterday's date again: someone flew west across a few time zones
    if (today === last || today === last - 1) return null;
    const streak = today === last + 1 ? d.daily.streak + 1 : 1;
    return { streak, pay: STREAK[Math.min(streak, STREAK.length) - 1] };
  }
  function takeDaily(d, t) {
    const w = daily(d, t);
    if (!w) return null;
    d.daily = { day: dayOf(t), streak: w.streak };
    d.crowns += w.pay;
    return w;
  }

  // ---------- the week: three cards for sale and three challenges, new every Monday
  // The cards are ones the player doesn't have: usually a cheap one, a middling one and a dear one.
  function newCards(d, rnd) {
    const out = [];
    for (const odds of [
      [50, 40, 10, 0, 0],
      [0, 35, 45, 20, 0],
      [0, 0, 30, 45, 25],
    ]) {
      const free = c => d.unlocked.indexOf(c) < 0 && out.indexOf(c) < 0,
        left = odds.map((o, i) => (cardsOf(TIERS[i]).some(free) ? o : 0));
      const any = left.some(o => o > 0) ? cardsOf(rollTier(left, 0, rnd)).filter(free) : CARD_IDS.filter(free);
      if (any.length) out.push(pick(any, rnd));
    }
    return out;
  }
  function newTasks(old, rnd) {
    const out = [];
    while (out.length < TASKS_A_WEEK) {
      const id = pick(Object.keys(TASKS), rnd);
      if (!out.some(x => x.id === id) && !old.some(x => x.id === id)) out.push({ id, have: 0 });
    }
    return out;
  }
  function weekChest(rnd) {
    let x = rnd() * 100;
    return CHEST_IDS.find(c => (x -= WEEK_CHEST[c]) < 0) || CHEST_IDS[0];
  }
  // Starts a new week if there is one. Returns true if it did.
  function turnWeek(d, t, rnd = Math.random) {
    const n = weekOf(t);
    if (d.week && d.week.n === n) return false;
    d.week = { n, cards: newCards(d, rnd), tasks: newTasks(d.week ? d.week.tasks : [], rnd), chest: weekChest(rnd) };
    return true;
  }

  // ---------- after a battle
  // b describes it: { win, draw, crowns, lost (towers lost), times (from PAY_TIMES), length (0 to 1, for short matches),
  // kind ('stage' | 'run' | 'boss' | ''), hard, first (stage number if it was beaten for the first time), played (cards) }.
  // Adds the crowns to the save and returns the lines for the results screen: [{ text, n }]. The chest for finishing the
  // week's last challenge goes to d.chests.
  function battle(d, b) {
    const out = [],
      add = (text, n) => {
        n = Math.round(n);
        if (n <= 0) return;
        d.crowns += n;
        out.push({ text, n });
      };
    const k = b.times * b.length;
    add(b.win ? 'Victory' : b.draw ? 'Draw' : 'Battle', (b.win ? PAY.win : b.draw ? PAY.draw : PAY.loss) * k);
    // in a boss fight the crowns are for towers of your own that are still standing
    if (b.crowns)
      add(b.crowns + (b.crowns > 1 ? ' towers' : ' tower') + (b.kind === 'boss' ? ' left' : ''), b.crowns * PAY.crown * k);
    if (b.first !== undefined) add('First win here', stagePay(b.first));
    const finished = count(d, b);
    for (const x of finished) add(TASKS[x.id].d, TASKS[x.id].pay);
    if (finished.length && d.week.tasks.every(x => x.have >= TASKS[x.id].goal))
      d.chests.push({ kind: d.week.chest, from: 'week' });
    return out;
  }
  // Moves the weekly challenges on. Returns the ones this battle finished.
  function count(d, b) {
    const of = f => b.played.filter(f).length,
      type = t => of(c => CARDS[c].type === t);
    const stats = {
      battles: 1,
      wins: +b.win,
      towers: b.kind === 'boss' ? 0 : b.crowns,
      triples: +(b.win && b.crowns >= 3),
      clean: +(b.win && b.lost === 0 && b.kind !== 'boss'),
      hard: +(b.win && !!b.hard),
      stages: +(b.win && b.kind === 'stage'),
      runs: +(b.win && b.kind === 'run'),
      bosses: +(b.win && b.kind === 'boss'),
      troops: type('troop'),
      spells: type('spell'),
      buildings: type('building'),
      small: of(c => CARDS[c].cost <= 2),
      big: of(c => CARDS[c].cost >= 5),
    };
    return d.week.tasks.filter(x => {
      const T = TASKS[x.id];
      if (x.have >= T.goal) return false;
      x.have = Math.min(T.goal, x.have + stats[T.stat]);
      return x.have >= T.goal;
    });
  }

  return {
    open,
    copies,
    add,
    remove,
    spares,
    tradable,
    destroy,
    spend,
    rollTier,
    dayOf,
    weekOf,
    weekLeft,
    daily,
    takeDaily,
    turnWeek,
    battle,
  };
})();
