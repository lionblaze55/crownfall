'use strict';
// The player's account. It lives on the device: a random id and everything they've earned, in the save (Save in ui.js).
// There's no server that keeps a copy.
//
// Account packs all of that into one long code and reads it back. Entering the code on another device moves the account:
// Seat makes sure only the device that claimed it last keeps it, and the others start over.
const Account = (() => {
  const FORMAT = 1; // raise it when the list in pack() changes, and keep reading the old ones

  // A new account: 128 random bits. since: when this device claimed it, in ms. shared: has its code ever been shown
  // or entered here? Only then can there be a second copy to look for.
  function fresh() {
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    return { id, since: Date.now(), shared: false };
  }
  // The short form people see: the first eight characters.
  const tag = id => (id.slice(0, 4) + '-' + id.slice(4, 8)).toUpperCase();

  // 32-bit FNV-1a hash of some bytes. Catches a mistyped or cut-off code.
  function sum(bytes) {
    let h = 0x811c9dc5;
    for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
    return h;
  }
  // Stirs the bytes with a stream that starts from the checksum, and stirs them back the same way. It keeps the code from
  // being readable text; it isn't meant to stop anyone who reads this file.
  function stir(bytes, seed) {
    let q = seed || 1;
    return bytes.map(b => {
      q ^= q << 13;
      q ^= q >>> 17;
      q ^= q << 5;
      return b ^ (q & 255);
    });
  }

  // Cards are stored by their place in CARDS, so new cards have to go at the end of that table.
  const nums = ids => ids.map(c => CARD_IDS.indexOf(c));
  const ids = list => list.map(i => CARD_IDS[i]).filter(Boolean);

  // Everything worth keeping, as one code.
  function pack(d) {
    const data = [
      FORMAT,
      d.acct.id,
      d.acct.since,
      d.name,
      d.xp,
      d.crowns,
      d.wins,
      d.beaten,
      STAGES.map((_, i) => d.stars[i] || 0).join(''),
      nums(d.unlocked),
      Object.entries(d.spare).map(([c, n]) => [CARD_IDS.indexOf(c), n]),
      d.decks.map(nums),
      d.deckSel,
      d.chests.map(c => [c.kind, c.from]),
      [d.daily.day, d.daily.streak],
      d.week ? [d.week.n, nums(d.week.cards), d.week.tasks.map(t => [t.id, t.have]), d.week.chest] : 0,
      d.runBest,
      d.run || 0,
      d.bosses,
      Object.keys(d.seen || {}),
      d.deal || 0,
      d.deals,
    ];
    const bytes = new TextEncoder().encode(JSON.stringify(data)),
      h = sum(bytes),
      all = [h >>> 24, (h >>> 16) & 255, (h >>> 8) & 255, h & 255, ...stir(bytes, h)];
    return (
      'CF' +
      btoa(String.fromCharCode(...all))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
    );
  }
  // Reads a code. Returns the parts of a save, or null if it isn't a whole and valid one.
  function unpack(code) {
    try {
      const text = String(code).replace(/\s+/g, ''); // messengers like to wrap long lines
      if (!text.startsWith('CF')) return null;
      const all = Uint8Array.from(atob(text.slice(2).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      const h = ((all[0] << 24) | (all[1] << 16) | (all[2] << 8) | all[3]) >>> 0,
        bytes = stir(all.slice(4), h);
      if (sum(bytes) !== h) return null;
      const [
        format,
        id,
        since,
        name,
        xp,
        crowns,
        wins,
        beaten,
        stars,
        cards,
        spare,
        decks,
        deckSel,
        chests,
        daily,
        week,
        runBest,
        run,
        bosses,
        seen,
        deal,
        deals,
      ] = JSON.parse(new TextDecoder().decode(bytes));
      if (format !== FORMAT) return null;
      const d = {
        acct: { id, since, shared: true },
        name: String(name).slice(0, 16),
        xp,
        crowns,
        wins,
        beaten,
        stars: {},
        unlocked: ids(cards),
        spare: Object.fromEntries(spare.filter(([i]) => CARD_IDS[i]).map(([i, n]) => [CARD_IDS[i], n])),
        decks: decks.map(ids),
        deckSel,
        chests: chests.filter(([kind]) => CHESTS[kind]).map(([kind, from]) => ({ kind, from })),
        daily: { day: daily[0], streak: daily[1] },
        week: week
          ? {
              n: week[0],
              cards: ids(week[1]),
              tasks: week[2].filter(t => TASKS[t[0]]).map(([id, have]) => ({ id, have })),
              chest: week[3],
            }
          : null,
        runBest,
        run: run || null,
        bosses,
        seen: Object.fromEntries(seen.map(k => [k, 1])),
        deal: deal || null,
        deals,
      };
      [...stars].forEach((s, i) => +s && (d.stars[i] = +s));
      return d;
    } catch (e) {
      return null;
    }
  }
  return { fresh, tag, sum, pack, unpack };
})();

// ==================== one account, one device
// Every device that has shown or entered an account's code takes a seat under that account's name on the matchmaking
// server, the same free one that room codes use. Only one can sit there. If the seat is taken, the two devices compare
// when each of them claimed the account: the newer one keeps it, the older one clears itself. The server only passes the
// messages on and never sees the progress or the account id, just a hash of it.
//
// Both devices have to be online with the game open for this. Until then, the new one tries again every so often.
const Seat = (() => {
  let holding = null, // our line, once we have the seat
    asking = null, // a line for asking whoever has it
    timer = 0,
    wait = 0, // seconds until the next try
    state = 'off', // off, trying, alone, cleared
    listener = null; // told about every change of state, for the dialog after an import
  const name = () =>
    'seat-' +
    Account.sum(new TextEncoder().encode('seat' + Save.d.acct.id)).toString(36) +
    Account.sum(new TextEncoder().encode(Save.d.acct.id + 'seat')).toString(36);

  function set(s) {
    state = s;
    if (listener) listener(s);
  }
  function hangUp() {
    clearTimeout(timer);
    for (const l of [holding, asking]) if (l) l.close();
    holding = asking = null;
  }
  function again(seconds) {
    hangUp();
    timer = setTimeout(take, seconds * 1000);
  }
  // Tries again later, less and less often.
  function retry() {
    wait = Math.min(300, wait * 2 || 15);
    again(wait);
  }
  // Starts over right now, for example when the game comes back to the front.
  function start() {
    wait = 0;
    hangUp();
    if (!Save.d.acct.shared) return set('off');
    if (state !== 'cleared') set('trying');
    take();
  }
  function take() {
    hangUp();
    if (!Save.d.acct.shared) return;
    const mine = Save.d.acct;
    holding = Net.line(name(), {
      open: () => {
        wait = 0;
        if (state !== 'cleared') set('alone');
      },
      taken: ask,
      err: retry,
      lost: retry,
      // someone else has this account too
      msg: m => {
        const theirs = m.payload && m.payload.since;
        if (m.type !== 'OFFER' || !(theirs > 0) || theirs === mine.since) return;
        holding.send('ANSWER', m.src, { since: mine.since });
        if (theirs > mine.since)
          setTimeout(lose, 300, mine.id); // once the answer is out
        else set('cleared');
      },
    });
  }
  // The seat is taken: ask whoever has it.
  function ask() {
    hangUp();
    const mine = Save.d.acct;
    asking = Net.line(name() + '-' + Net.randCode(8).toLowerCase(), {
      open: () => {
        asking.send('OFFER', Net.lineName(name()), { since: mine.since });
        timer = setTimeout(retry, 8000); // no answer: probably a line that died a moment ago
      },
      err: retry,
      lost: retry,
      msg: m => {
        const theirs = m.payload && m.payload.since;
        if (m.type !== 'ANSWER' || !(theirs > 0)) return;
        if (theirs > mine.since) return lose(mine.id);
        set('cleared');
        again(3); // they've left the seat, so take it
      },
    });
  }
  // This device had the older claim. The account is gone from here; a new one starts.
  function lose(id) {
    if (Save.d.acct.id !== id) return;
    hangUp();
    Lobby.leave();
    Save.startOver();
    Save.d.notice = 'moved'; // the welcome comes after it
    Save.save();
    set('off');
    UI.refresh();
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Save.d && Save.d.acct.shared) start();
  });
  window.addEventListener('online', () => Save.d && Save.d.acct.shared && start());
  return {
    start,
    get state() {
      return state;
    },
    listen: f => (listener = f),
  };
})();
