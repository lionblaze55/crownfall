'use strict';
// The player's progress and settings: one object, Save.d, kept as JSON in the page's localStorage. Call Save.save() after
// changing it.
const DECK_SLOTS = 5; // deck presets
const Save = {
  d: null,
  // A new player's save.
  blank() {
    return {
      v: 3, // the format. 3 was the start of crowns and chests, and everyone began again then.
      acct: Account.fresh(), // see account.js
      xp: 0, // experience from every kind of match
      crowns: 0, // the currency
      chests: [], // chests waiting to be opened: { kind, from }, from 'start', 'stage' or 'week'
      daily: { day: 0, streak: 0 }, // the last daily reward taken
      week: null, // this week's cards and challenges, see Eco.turnWeek
      custom: null,
      name: 'Player',
      unlocked: START_CARDS.slice(), // every card they have
      spare: {}, // extra copies: { card id: how many }
      deck: null, // the deck in use; always the same array as the chosen preset, so editing one edits the other
      decks: null,
      deckSel: 0,
      stars: {}, // towers taken per campaign stage, at best
      beaten: 0,
      learn: [], // lessons of the training camp that are done, by id
      wins: 0,
      run: null, // the Gauntlet run under way, see modes.js
      runBest: 0,
      bosses: {}, // most towers left per boss beaten
      deal: null, // a trade we accepted and haven't heard back about, see trade.js
      deals: [], // ids of the last trades, to answer a friend who missed the end of one
      notice: '', // something to tell the player on the title screen: 'chests', 'moved' or 'welcome', see Store.greet
      set: { sfx: 1, mus: 1, vol: 30, shake: 1, hq: 1 },
    };
  },
  load() {
    let s = null;
    try {
      s = JSON.parse(localStorage.getItem('crownfall.save') || 'null');
    } catch (e) {}
    if (s && s.v < 3) {
      // From before chests: only the name and the settings stay. (Before v2 the default volume was 80; lower it for
      // players who never moved the slider.)
      if (s.v < 2 && s.set && s.set.vol === 80) delete s.set.vol;
      s = { name: s.name, set: s.set, custom: s.custom, netRules: s.netRules, notice: 'chests' };
      for (const k of Object.keys(s)) if (s[k] === undefined) delete s[k];
    }
    const begin = !s || s.notice === 'chests';
    this.use(s || {});
    if (begin) this.welcome();
    this.save();
  },
  // The free chests every new player starts with.
  welcome() {
    this.d.chests = WELCOME.map(kind => ({ kind, from: 'start' }));
    if (!this.d.notice) this.d.notice = 'welcome';
  },
  // Takes these parts of a save, fills in the rest and repairs what doesn't fit: cards that don't exist, decks with cards
  // the player doesn't have.
  use(s) {
    const d = (this.d = Object.assign(this.blank(), s));
    d.set = Object.assign(this.blank().set, s.set || {});
    d.unlocked = CARD_IDS.filter(c => START_CARDS.indexOf(c) >= 0 || d.unlocked.indexOf(c) >= 0);
    d.spare = Object.fromEntries(Object.entries(d.spare || {}).filter(([c, n]) => d.unlocked.indexOf(c) >= 0 && n > 0));
    const own = c => d.unlocked.indexOf(c) >= 0;
    const fix = deck => {
      const out = (Array.isArray(deck) ? deck : []).filter((c, i, a) => own(c) && a.indexOf(c) === i).slice(0, 8);
      while (out.length < 8) out.push(START_CARDS.concat(d.unlocked).find(c => out.indexOf(c) < 0));
      return out;
    };
    const decks = Array.isArray(d.decks) ? d.decks : [d.deck];
    d.decks = Array.from({ length: DECK_SLOTS }, (_, i) => fix(decks[i] || DEFAULT_DECK));
    d.deckSel = d.deckSel >= 0 && d.deckSel < DECK_SLOTS ? Math.floor(d.deckSel) : 0;
    d.deck = d.decks[d.deckSel];
    if (!Array.isArray(d.learn)) d.learn = [];
    Eco.turnWeek(d, new Date());
  },
  // Back to the start with a new account. The name and the settings stay.
  startOver() {
    const { name, set, custom, netRules } = this.d;
    this.use({ name, set, custom, ...(netRules ? { netRules } : {}) });
    this.welcome();
    this.save();
  },
  // How many cards a list of unlocked cards comes to; everyone has the starters.
  count: cards => new Set(START_CARDS.concat(cards)).size,
  save() {
    try {
      localStorage.setItem('crownfall.save', JSON.stringify(this.d));
    } catch (e) {}
  },
};
