'use strict';
// The training camp: short lessons in which the player does the thing being taught, and the tips in the first battles of
// the campaign. Pell the crow does the talking.
//
// Every lesson is an async function that reads top to bottom: put something on the field, ask for a card, wait for what
// happens, react to it. Its argument is the kit made in kit() below. When the player leaves, whatever the lesson is
// waiting for throws GONE, which ends the function.

// ==================== Pell's speech bubble, the finger and the frames around things
const Pell = (() => {
  const $ = id => document.getElementById(id);
  let face = null,
    fly = null,
    hideT = 0;
  // **bold**, and {you} for the player's name
  const words = s =>
    s
      .replace(/\{you\}/g, () => UI.esc(Save.d.name === 'Player' ? 'champion' : Save.d.name))
      .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  // Says something. o.low: sit at the bottom of the field instead of the top. o.btn: { label: what it does }.
  // o.menu: over a menu, out of the way of this element. o.tip: small, and gone after a while.
  function say(text, o = {}) {
    const box = $('tut');
    clearTimeout(hideT);
    box.innerHTML = `<div class="pt"></div><div class="bd"><div class="tx">${words(text)}</div><div class="goal"></div><div class="note"></div><div class="row"></div></div>`;
    face = face || Art.avatar(CAST.pell.av, 128, 0);
    box.querySelector('.pt').appendChild(face);
    const row = box.querySelector('.row');
    for (const [label, f] of Object.entries(o.btn || {})) {
      const b = document.createElement('button');
      b.className = 'btn small' + (row.children.length ? ' ghost' : '');
      b.textContent = label;
      b.onclick = () => {
        Sound.play('click');
        f();
      };
      row.appendChild(b);
    }
    box.style.top = box.style.bottom = 'auto';
    if (o.menu) {
      const r = o.menu.getBoundingClientRect();
      if (r.top + r.height / 2 > innerHeight / 2) box.style.top = '70px';
      else box.style.bottom = '24px';
    } else if (o.low) box.style.bottom = innerHeight - R.L.panelY + 10 + 'px';
    else box.style.top = R.L.top + 12 + 'px';
    box.classList.toggle('tip', !!o.tip);
    box.classList.remove('on');
    void box.offsetWidth; // start the animation again
    box.classList.add('on');
    Sound.play('caw', o.tip ? 0.3 : 0.45);
    if (o.tip) hideT = setTimeout(hide, 6500);
  }
  // A second line under the text, when something was tried that isn't it.
  function note(text) {
    const n = $('tut').querySelector('.note');
    if (!n) return;
    n.innerHTML = words(text);
    n.classList.remove('on');
    void n.offsetWidth;
    n.classList.add('on');
    Sound.play('error');
  }
  // The goal line with its bar. part: 0 to 1.
  function goal(text, part) {
    const g = $('tut').querySelector('.goal');
    if (!g) return;
    if (!g.firstChild) g.innerHTML = '<span></span><i><u></u></i>';
    g.firstChild.textContent = text;
    g.querySelector('u').style.width = Math.round(Math.max(0, Math.min(1, part)) * 100) + '%';
  }
  function hide() {
    clearTimeout(hideT);
    unpoint();
    $('tut').classList.remove('on');
  }
  // Puts the pulsing frame around a rectangle on the screen.
  function frame(x, y, w, h) {
    Object.assign($('tutRing').style, { left: x - 5 + 'px', top: y - 5 + 'px', width: w + 4 + 'px', height: h + 4 + 'px' });
    $('tutRing').classList.add('on');
  }
  const around = el => {
    const r = el.getBoundingClientRect();
    frame(r.left, r.top, r.width, r.height);
  };
  // The finger shows how: from one point to another, dragging or with two taps.
  function finger(a, b, tap) {
    const h = $('tutHand'),
      at = ([x, y], s = 1) => `translate(${x}px,${y}px) scale(${s})`;
    if (fly) fly.cancel();
    h.classList.add('on');
    fly = h.animate(
      tap
        ? [
            { transform: at(a, 1.5), opacity: 0 },
            { transform: at(a, 1.3), opacity: 1, offset: 0.12 },
            { transform: at(a, 0.8), opacity: 1, offset: 0.22 },
            { transform: at(a, 1.3), opacity: 1, offset: 0.32 },
            { transform: at(b, 1.3), opacity: 1, offset: 0.62 },
            { transform: at(b, 0.8), opacity: 1, offset: 0.72 },
            { transform: at(b, 1.5), opacity: 0 },
          ]
        : [
            { transform: at(a, 1.3), opacity: 0 },
            { transform: at(a), opacity: 1, offset: 0.15 },
            { transform: at(b), opacity: 1, offset: 0.75 },
            { transform: at(b, 1.4), opacity: 0 },
          ],
      { duration: tap ? 2600 : 2000, iterations: Infinity, easing: 'ease-in-out' },
    );
  }
  function unpoint() {
    if (fly) fly.cancel();
    fly = null;
    $('tutRing').classList.remove('on');
    $('tutHand').classList.remove('on');
  }
  return { say, note, goal, hide, frame, around, finger, unpoint };
})();

// ==================== the lessons
const Learn = (() => {
  const $ = id => document.getElementById(id);
  const GONE = { gone: true };
  let run = 0, // goes up whenever a lesson starts or is left, which ends the one before
    cur = -1, // the lesson under way
    asked = null, // the card being waited for, see play()
    free = null, // cards that may be played as the player likes, see let()
    fielded = false; // is there a battle on screen?

  // prettier-ignore
  const LESSONS = [
    {
      id: 'cards', n: 'Playing cards', d: 'Put troops on the field.', ic: 'knight',
      async go(t) {
        t.field();
        t.quiet();
        t.foe('dummy', 9, 18.6);
        await t.play({ say: 'Hello, {you}! I’m Pell. The cards down there are your army. **Drag the Shieldbearer** onto the circle.', card: 'knight', at: [9, 23.5] });
        t.say('He walks and fights by himself. You decide who goes, where and when.');
        await t.until(() => !t.foes().length, 30);
        await t.nice();
        t.foe('dummy', 3.5, 18.6);
        t.foe('dummy', 14.5, 18.6);
        await t.play({ say: 'You can also do it with two taps: **tap the card, then tap the field**. Scamps to the left, please.', card: 'goblins', at: [3.5, 21.5], tap: true });
        await t.play({ say: 'Now Longbows to the right, whichever way you like better. They shoot from a distance.', card: 'archers', at: [14.5, 22.5], still: false });
        t.say('Look at them go. That straw never stood a chance.');
        await t.until(() => !t.foes().length, 30);
      },
    },
    {
      id: 'mana', n: 'Mana', d: 'What cards cost, and when to play them.', ic: 'giant',
      async go(t) {
        t.field({ mana: 1.5, rate: 1.4 });
        t.quiet();
        t.foe('dummy', 9, 18.6);
        t.markMana();
        await t.play({ say: 'The bar at the bottom is **mana**, and the number on a card is its price. The Stonehulk costs 5. **Play him as soon as you can afford him.**', card: 'giant', at: [9, 23.5], still: false });
        await t.nice();
        for (;;) {
          t.field({ mana: 4, rate: 2.4 });
          t.quiet();
          for (const x of [4, 9, 14]) t.foe('dummy', x, 18.6, 4);
          const need = 15, time = 25;
          t.let(['goblins', 'knight', 'archers'], true);
          t.say('Mana keeps coming, but the bar stops at 10 and the rest is wasted. So keep spending: **use 15 mana before the time is up.**', { low: true });
          t.markMana();
          const won = await t.until(s => {
            const n = t.me().spent;
            Pell.goal(`${Math.min(need, n)} of ${need} mana · ${Math.max(0, Math.ceil(time - s))} s`, n / need);
            return n >= need ? 'yes' : s > time ? 'no' : 0;
          });
          if (won === 'yes') break;
          await t.again('Time’s up. Don’t save your cards, just throw them out there. It’s only straw.');
        }
      },
    },
    {
      id: 'towers', n: 'Towers and crowns', d: 'How a battle is won.', ic: 'goblins',
      async go(t) {
        for (;;) {
          t.field({ dmg: 1.8, foeDmg: 0.35 });
          t.tower(1, 0).hp = 1400;
          await t.play({ say: 'Two towers guard the castle up there. Troops cross the river at the nearest bridge. **Send Scamps over the left one.** That tower is half broken already.', card: 'goblins', at: [3.5, 20], low: true });
          t.say('In they go! Every tower you knock down is a **crown**.', { low: true });
          if (await t.until(() => !t.tower(1, 0), 30)) break;
          await t.again('They didn’t make it. Once more, over the left bridge.');
        }
        await t.nice('CROWN!');
        for (;;) {
          t.tower(1, 2).hp = 1900;
          await t.play({ say: 'With that tower gone you can play troops **on his side too**. Put the Shieldbearer right there.', card: 'knight', at: [4.5, 12.5], r: 2.2, low: true });
          await t.play({ say: 'The castle is the big one: **knock it down and you win at once.** Give him some Longbows.', card: 'archers', at: [4.5, 13.5], r: 2.6, still: false, low: true });
          t.say('Go on, go on, go on!', { low: true });
          if (await t.until(() => t.over() || (!t.mine().length && 'lost'), 50) === true) break;
          await t.again('So close. Send them again, he can’t take much more.');
          t.unfield();
        }
        await t.until(s => s > 1.4);
      },
    },
    {
      id: 'tank', n: 'Big ones in front', d: 'Attack with cards that help each other.', ic: 'archers',
      async go(t) {
        for (let n = 0; ; n++) {
          t.field({ foeDmg: 1.5, rate: 0.01 });
          t.tower(1, 0).hp = t.tower(1, 1).hp = 1700;
          t.let(['archers', 'giant']);
          t.say(n < 2 ? 'These towers hit hard. **Knock one down and keep a Longbow alive.** You have both cards and enough mana. Who goes first?'
            : 'Same again. Stonehulk first, and **wait until he’s on the bridge** before you send the Longbows after him.', { low: true });
          let bows = false;
          const end = await t.until(s => {
            const alive = t.mine().filter(e => e.card === 'archers').length;
            bows = bows || alive > 0;
            if (!t.tower(1, 0) || !t.tower(1, 1)) return alive ? 'won' : 'alone';
            if (bows && !alive) return 'shot';
            return s > 75 || (bows && !t.mine().length) ? 'slow' : 0;
          });
          if (end === 'won') break;
          await t.again({
            shot: 'They shot your Longbows. A tower shoots at whoever gets there first, so let the **Stonehulk** take the arrows and send the Longbows in behind him.',
            alone: 'The tower’s down, but the Longbows didn’t live to see it. Give the Stonehulk a head start, then send them.',
          }[end] || 'That took too long. Both on the same side, the big one in front.');
        }
      },
    },
    {
      id: 'defend', n: 'Defending', d: 'Stop a Stonehulk before he gets to your tower.', ic: 'cannon',
      async go(t) {
        for (;;) {
          t.field({ rate: 0.01 });
          const hulk = t.foe('giant', 3.5, 13);
          const full = t.tower(0, 0).hp;
          await t.play({ say: 'A Stonehulk, and he’s heading for your tower! He only cares about **buildings**. Put the **Ballista** on the circle and he’ll go for that instead.', card: 'cannon', at: [8.5, 21.5] });
          t.say('See him turn? Now both your towers can shoot at him.');
          await t.until(() => hulk.y > 17.8 || hulk.hp <= 0, 25);
          if (hulk.hp > 0)
            await t.play({ say: 'He never hits back at troops, so surround him. **Drop the Bone Horde right on top of him.**', card: 'bonehorde', at: [hulk.x, Math.max(18.5, hulk.y)], r: 2.5 });
          t.say('Twelve skeletons, one Stonehulk. Poor fellow.');
          if (await t.until(() => hulk.hp <= 0, 30)) {
            const left = t.tower(0, 0);
            if (left && left.hp >= full * 0.95) t.say('And not a scratch on your tower.');
            break;
          }
          await t.again('He got through. Let’s try that again.');
        }
      },
    },
    {
      id: 'spells', n: 'Spells', d: 'Aim at crowds, and get two for one.', ic: 'fireball',
      async go(t) {
        for (;;) {
          t.field();
          t.quiet();
          const horde = t.foes('bonehorde', 4, 12.5);
          t.say('Uh-oh. Twelve skeletons, coming right at you.');
          await t.until(() => horde.some(e => e.y > 17), 12);
          const mid = k => horde.reduce((a, e) => a + e[k], 0) / horde.length;
          await t.play({ say: 'Spells hit everything in a circle, **anywhere on the field**. Volley is made for crowds. **Drop it on them!**', card: 'arrows', at: [mid('x'), mid('y') + 0.7], r: 2.2 });
          await t.until(s => s > 3.2 || !t.foes().length);
          const got = 12 - t.foes().length;
          if (got >= 9) {
            t.say(`**${got} of them with one card.** That’s what I call a good trade.`);
            break;
          }
          await t.again(`Only ${got}. Aim for the middle of the crowd.`);
        }
        await t.nice();
        for (;;) {
          t.field();
          const bows = t.foes('archers', 3.5, 9.2);
          for (const b of bows) b.spd = 0;
          const tower = t.tower(1, 0), full = tower.hp;
          await t.play({ say: 'Two Longbows are standing right by their tower, and Firepot hurts towers as well. **Hit the tower and both Longbows in one throw.**', card: 'fireball', low: true });
          await t.until(s => s > 2.4);
          const burnt = tower.hp < full, down = bows.every(b => b.hp <= 0);
          if (burnt && down) break;
          await t.again(down ? 'The Longbows are gone, but you missed the tower. Aim between them.' : burnt ? 'The tower felt that, but there’s a Longbow left. Aim between them.' : 'That only singed the grass. Aim between the tower and the Longbows.');
        }
      },
    },
    {
      id: 'counter', n: 'The right card', d: 'Every card has something that beats it.', ic: 'bats',
      async go(t) {
        t.field({ hp: 1.7, dmg: 1.6 });
        t.quiet();
        const waves = [
          { foe: 'bats', say: 'Duskwings! They **fly** over everything. Who can hit them?', ok: ['archers'], yes: 'Right! Anything that shoots upwards will do.',
            no: { knight: 'The Shieldbearer can’t reach them, they fly.', cannon: 'The Ballista only shoots at the ground.' } },
          { foe: 'bonehorde', say: 'A whole **horde**. Twelve of them, but every one is weak. What now?', ok: ['arrows'], yes: 'Three mana for twelve skeletons. That’s a bargain.',
            no: { knight: 'One sword against twelve skeletons? They’d surround him.', giant: 'He only hits buildings. He’d walk right past them.' } },
          { foe: 'giant', say: 'One **big** one with lots of health. Which card brings him down?', ok: ['bonehorde'], yes: 'Lots of small hits. He can’t do a thing about it.',
            no: { arrows: 'Volley is for small fry. He’d hardly notice.', archers: 'They’d get there, but he’d be at your tower long before.' } },
          { foe: 'archers', say: 'Two Longbows, and they’re **weak up close**. Who gets to them quickly?', ok: ['goblins'], yes: 'Fast, cheap, and all over them.',
            no: { giant: 'Too slow, and he only hits buildings.', cannon: 'They shoot from almost as far away. Go and get them.' } },
        ];
        for (const [k, w] of waves.entries()) {
          t.clear();
          const them = t.foes(w.foe, 4, 13);
          t.say('Who’s this, then?');
          await t.until(() => them.some(e => e.y > 15.2 || e.y > 14 && e.card === 'giant'), 9);
          const cards = [...w.ok, ...Object.keys(w.no)];
          for (let i = 0; i < k + 1; i++) cards.push(cards.shift()); // the answer isn't always in the same place
          const at = w.ok[0] === 'arrows' ? [them[0].x, them[0].y + 1] : [5, 19.5];
          await t.play({ say: w.say, card: w.ok[0], hand: cards, wrong: w.no, at, r: 4, blind: true });
          t.say(w.yes);
          Pell.goal(`${k + 1} of ${waves.length}`, (k + 1) / waves.length);
          await t.until(s => s > 1.5 && !t.foes().length, 14);
        }
      },
    },
    {
      id: 'deck', n: 'Chests and your deck', d: 'Get new cards and put them to use.', ic: 'chest',
      async go(t) {
        const d = Save.d;
        t.unfield();
        if (d.chests.length) {
          UI.show('store');
          const n = d.chests.length;
          t.show('#stFree', 'Battles pay **crowns**, and crowns buy chests. You already have one waiting. **Open it!**');
          await t.until(() => d.chests.length < n && !Unbox.phase);
        } else {
          UI.show('store');
          await t.next('This is the store. Battles pay **crowns**, and crowns buy chests with new cards. A few cards are on sale every week too.');
        }
        t.keep();
        UI.show('deck');
        await t.next('This is your **deck**: the eight cards you take into battle. All your other cards are in the collection further down.', { menu: $('deck8') });
        const spare = () => document.querySelector('#coll .card:not(.locked):not(.indeck)');
        if (spare()) {
          const before = d.deck.join();
          for (let done = false; !done; ) {
            const el = spare();
            el.scrollIntoView({ block: 'center' });
            t.show('#coll .card:not(.locked):not(.indeck)', 'Let’s swap one. **Tap a card you don’t have in your deck yet.**');
            await t.until(() => document.querySelector('#coll .card.sel') || t.changed());
            $('deck8').scrollIntoView({ block: 'center' });
            t.show('#deck8', 'Good. Now **tap the card it should replace.**');
            done = await t.until(() => d.deck.join() !== before || (!document.querySelector('#coll .card.sel') && 'again')) === true;
          }
          Pell.unpoint();
        }
        const has = f => d.deck.some(c => f(CARDS[c]));
        const line = (ok, s) => `<br>${ok ? '✓' : '✗'} ${s}`;
        const list =
          line(has(c => c.tg === 'ag' && c.type !== 'spell'), 'something that hits flyers') +
          line(has(c => c.type === 'spell'), 'a spell for crowds') +
          line(has(c => (c.tags || []).includes('win') || (c.tags || []).includes('tank')), 'something big to attack with') +
          line(d.deck.reduce((a, c) => a + CARDS[c].cost, 0) / 8 <= 4.3, 'not too expensive overall');
        const choice = await t.next('A good deck has:' + list, { menu: $('deck8'), btn: t.changed() ? ['Keep my swap', 'Put it back'] : ['Got it'] });
        if (choice === 1) t.putBack();
      },
    },
  ];

  // ---------- what a lesson can do
  function kit(i) {
    const mine = ++run,
      S = () => Battle.S;
    let deck0 = null,
      following = 0;
    const t = {
      // ---- the field
      // Starts a fresh practice battle. mana to start with, rate: how fast it comes, hp, dmg, foeDmg: multipliers.
      field(o = {}) {
        asked = null;
        free = null;
        Pell.unpoint();
        if (!fielded) UI.kit.enterBattle();
        fielded = true;
        $('hudBtns').classList.remove('on'); // nobody to send emotes to
        Battle.start({
          mode: 'ai',
          me: 0,
          seed: 7,
          decks: [START_CARDS, START_CARDS],
          names: [Save.d.name, LESSONS[i].n],
          mods: [
            { hp: o.hp || 1, dmg: o.dmg || 1 },
            { hp: 1, dmg: o.foeDmg || 1 },
          ],
          startE: o.mana === undefined ? 10 : o.mana,
          erate: o.rate || 1,
          len: 1200,
          theme: 'meadow',
          feat: {},
          aiProf: {},
          passive: true,
          lesson: true,
          oppSub: `Lesson ${i + 1} of ${LESSONS.length}`,
          guard,
          onEv,
        });
        hand([]);
      },
      unfield() {
        asked = free = null;
        Pell.unpoint();
        if (fielded) UI.kit.leaveBattle();
        fielded = false;
      },
      // Towers don't shoot in this one.
      quiet() {
        for (const e of S().ents) if (e.k === 'tower') e.rng = -99;
      },
      // Puts one enemy on the field. hp: multiplier.
      foe(id, x, y, hp) {
        const u = Sim.place(S(), 1, id, x, y)[0];
        if (hp) u.hp = u.maxHp = u.maxHp * hp;
        return u;
      },
      // Without arguments: every enemy on the field. With them: puts a whole card's worth there.
      foes: (id, x, y) => (id ? Sim.place(S(), 1, id, x, y) : S().ents.filter(e => e.owner === 1 && e.k !== 'tower' && e.hp > 0)),
      mine: () => S().ents.filter(e => e.owner === 0 && e.k !== 'tower' && e.hp > 0),
      // Takes everyone off the field.
      clear() {
        for (const e of S().ents) if (e.k !== 'tower') e.hp = 0;
        S().ents = S().ents.filter(e => e.hp > 0);
        S().projs = [];
      },
      // Tower w (0 left, 1 right, 2 castle) of a side, while it stands.
      tower: (side, w) => S().ents.find(e => e.k === 'tower' && e.owner === side && e.lane === w && e.hp > 0),
      me: () => S().players[0],
      over: () => S().over,

      // ---- talking and asking
      say: (text, o) => Pell.say(text, o),
      // Waits for cond(seconds) to be true and returns it. max: gives up after that many seconds and returns false.
      until: (cond, max) =>
        new Promise((ok, no) => {
          let secs = 0,
            last = performance.now();
          const iv = setInterval(() => {
            const now = performance.now(),
              stop = (f, v) => (clearInterval(iv), f(v));
            if (mine !== run) return stop(no, GONE);
            if (!(Battle.active() && Battle.paused) && !document.hidden) secs += Math.min(0.5, (now - last) / 1000);
            last = now;
            const v = cond(secs);
            if (v) stop(ok, v);
            else if (max && secs > max) stop(ok, false);
          }, 80);
        }),
      // Says something with a button and waits for it. o.btn: the labels. Returns which one.
      async next(text, o = {}) {
        let hit = -1;
        clearInterval(following);
        Pell.unpoint();
        if (fielded) Battle.hold(true);
        Pell.say(text, { ...o, btn: Object.fromEntries((o.btn || ['Next']).map((l, k) => [l, () => (hit = k)])) });
        await t.until(() => hit >= 0);
        if (fielded) Battle.hold(false);
        return hit;
      },
      // Something didn't work out.
      async again(text) {
        Sound.play('lose', 0.4);
        hand([]);
        await t.next(text, { btn: ['Try again'] });
      },
      // Something did.
      async nice(word) {
        R.banner(word || ['NICE!', 'WELL DONE!', 'THAT’S IT!'][Math.floor(Math.random() * 3)], '#f2c14e', 1.1);
        Sound.play('crown', 0.7);
        await t.until(s => s > 1.1);
      },
      // Asks for a card and waits until it's played. The match stands still meanwhile, unless still is false.
      // at, r: where it has to go and how near; blind: don't draw that on the field. hand: other cards to choose from;
      // wrong: why not, for each of them. tap: it has to be done with two taps.
      async play(o) {
        let got = null;
        asked = { r: 1.6, ...o, done: ev => (got = ev) };
        Pell.say(o.say, o);
        hand(o.hand || [o.card]);
        if (o.still !== false) {
          t.me().e = EMAX;
          Battle.hold(true);
        }
        Battle.ui.spots = o.at && !o.blind ? [{ x: o.at[0], y: o.at[1], r: Math.min(1.4, asked.r) }] : [];
        if (o.at && !o.blind) setTimeout(point, 100); // by then the camera is in place
        await t.until(() => got);
        Battle.ui.spots = [];
        return got;
      },
      // Lets the player use these cards freely. again: they come back after being played.
      let(cards, again) {
        free = again ? cards : [];
        hand(cards);
      },
      // Frames the mana bar.
      markMana() {
        const E = R.L.elix,
          x = E.gx - E.gr;
        Pell.frame(x, E.y - 6, E.x + E.w - x + 8, E.h + 12);
      },

      // ---- menus
      // Says something about an element on the screen and frames it.
      show(sel, text) {
        const el = document.querySelector(sel);
        if (!el) return Pell.say(text, { menu: document.body });
        Pell.say(text, { menu: el });
        Pell.around(el);
        // it moves with the page
        clearInterval(following);
        following = setInterval(() => {
          const e = document.querySelector(sel);
          if (mine !== run || !e || !$('tutRing').classList.contains('on')) return clearInterval(following);
          if (Unbox.phase) $('tut').classList.remove('on');
          Pell.around(e);
        }, 200);
      },
      keep: () => (deck0 = Save.d.deck.slice()),
      changed: () => deck0.join() !== Save.d.deck.join(),
      putBack() {
        deck0.forEach((c, k) => (Save.d.deck[k] = c));
        Save.save();
        UI.refresh();
      },
    };
    return t;
  }
  // Puts these cards in the hand. Nothing comes after them.
  function hand(cards) {
    const P = Battle.S.players[0];
    P.hand = [0, 1, 2, 3].map(k => cards[k] || null);
    P.queue = [null, null, null, null];
  }
  // Shows with the finger how to get a card to its spot.
  function point() {
    const o = asked;
    if (!o || !o.at || o.blind) return;
    const c = R.L.cards[0],
      to = R.project(o.at[0], o.at[1], 0);
    Pell.finger([c.x + c.w / 2, c.y + c.h / 2], [to[0], to[1]], o.tap);
  }
  window.addEventListener('resize', () => setTimeout(point, 100));
  // May this card be played here? Returns what's wrong with it, or nothing. how: 'tap' or 'drag'.
  function guard(card, x, y, how) {
    const o = asked;
    if (!o) return free ? '' : 'Wait and watch for a moment.';
    if (o.wrong && o.wrong[card]) return o.wrong[card];
    if (o.tap && how !== 'tap') return 'That works too! But try it without dragging now: **tap the card, then the circle.**';
    if (o.at && Math.hypot(x - o.at[0], y - o.at[1]) > o.r) return o.blind ? 'Closer to them!' : 'Put it on the circle.';
    return '';
  }
  // Events of the practice battle.
  function onEv(evs) {
    for (const ev of evs) {
      if (ev.e !== 'play' || ev.seat !== 0) continue;
      if (asked) {
        const o = asked;
        asked = null;
        hand([]);
        Pell.unpoint();
        o.done(ev);
      } else if (free && free.length) hand(free);
    }
  }

  // ---------- starting and ending a lesson
  async function start(i) {
    cur = i;
    fielded = Battle.active() && fielded;
    Sound.music('menu');
    const t = kit(i);
    try {
      await LESSONS[i].go(t);
      if (fielded) {
        R.banner('LESSON DONE!', '#f2c14e', 1.4);
        Sound.play('win', 0.8);
        await t.until(s => s > 1.5);
      } else Sound.play('win', 0.8);
      finish(i);
    } catch (e) {
      if (e !== GONE) throw e;
    }
  }
  // Ends the lesson and everything it put on the screen.
  function stop() {
    run++;
    cur = -1;
    asked = free = null;
    Pell.hide();
    if (fielded) UI.kit.leaveBattle();
    fielded = false;
  }
  // The reward, and what comes next.
  function finish(i) {
    const d = Save.d,
      first = !d.learn.includes(LESSONS[i].id);
    stop();
    let extra = '';
    if (first) {
      d.learn.push(LESSONS[i].id);
      d.crowns += LESSON_PAY;
      extra = `<div class="prize">+${LESSON_PAY} ${UI.kit.crownSvg()}</div>`;
      if (d.learn.length === LESSONS.length) {
        d.chests.push({ kind: 'crate', from: 'learn' });
        extra += `<p>That was the last one. There’s a ${CHESTS.crate.n} for you in the store.</p>`;
      }
      Save.save();
    }
    UI.show('learn');
    const next = LESSONS.findIndex((l, k) => k > i && !d.learn.includes(l.id)),
      n = next >= 0 ? next : LESSONS.findIndex(l => !d.learn.includes(l.id));
    const box = UI.modal(
      `<div class="lbl">Lesson ${i + 1} of ${LESSONS.length}</div><h3 class="ol">${LESSONS[i].n}: done!</h3>${extra}${n < 0 ? '<p>You know everything I know. Pip the Squire is waiting for his first battle with you.</p>' : ''}<div class="row"><button class="btn small ghost" id="lnList">All lessons</button><button class="btn" id="lnNext">${n < 0 ? 'Battle Pip' : 'Next: ' + LESSONS[n].n}</button></div>`,
    );
    const go = f => () => {
      Sound.play('click');
      UI.closeModal();
      f();
    };
    box.querySelector('#lnList').onclick = go(() => {});
    box.querySelector('#lnNext').onclick = go(() => (n < 0 ? UI.stage(0) : start(n)));
  }
  // The menu button, and Back, in the middle of a lesson.
  function pause() {
    const i = cur;
    Battle.pause(true);
    const box = UI.modal(
      `<h3 class="ol">${LESSONS[i].n}</h3><div class="row" style="flex-direction:column;align-items:center"><button class="btn green" id="lpGo">▶ Go on</button><button class="btn small blue" id="lpRe">Start this lesson again</button><button class="btn small red" id="lpNo">Leave the training</button></div>`,
    );
    const on = (id, f) =>
      (box.querySelector(id).onclick = () => {
        Sound.play('click');
        UI.closeModal();
        Battle.pause(false);
        f();
      });
    on('#lpGo', () => {});
    on('#lpRe', () => (stop(), start(i)));
    on('#lpNo', () => (stop(), UI.show('learn')));
  }

  // ---------- the list
  function build() {
    const L = $('learnList'),
      d = Save.d,
      next = LESSONS.findIndex(l => !d.learn.includes(l.id));
    L.innerHTML = `<div class="hint" style="margin:4px 4px 0">${next < 0 ? 'All done. You can play any of them again.' : `Short lessons, and you do the fighting. Each one pays ${LESSON_PAY} ${UI.kit.crownSvg()} the first time, and there’s a chest at the end.`}</div>`;
    const add = (ic, html, cls, f) => {
      const el = document.createElement('div');
      el.className = 'stage ' + cls;
      el.innerHTML = '<div class="av"></div><div class="info">' + html + '</div>';
      el.firstChild.appendChild(ic);
      el.onclick = () => {
        Sound.play('click');
        f();
      };
      L.appendChild(el);
    };
    LESSONS.forEach((l, i) => {
      const done = d.learn.includes(l.id);
      add(
        l.ic === 'chest' ? Chests.picture('crate', 70) : Art.portrait(l.ic, 96, 0),
        `<div class="nm">${i + 1}. ${l.n}</div><div class="ar">${l.d}</div>`,
        'lesson' + (done ? ' done' : i === next ? ' next' : ''),
        () => start(i),
      );
    });
    add(
      Art.avatar(STAGES[0].av, 96, 1),
      '<div class="nm">Free practice</div><div class="ar">Your own deck against an opponent who never plays a card</div>',
      'lesson',
      () => UI.stage(-1),
    );
  }

  return {
    LESSONS,
    build,
    start,
    pause,
    stop,
    guard: (...a) => guard(...a),
    // Every lesson's id, for a save that has no need of them.
    ids: () => LESSONS.map(l => l.id),
    get active() {
      return cur >= 0;
    },
    // For the tests: what is being asked for right now.
    get asked() {
      return asked;
    },
  };
})();

// ==================== tips in the first battles
// Pell watches the first chapters of the campaign and says something when there's something to say. Each tip has: when
// (returns what to fill into the text, or nothing), say, and card (one to frame, if it's in the hand).
const Coach = (() => {
  const CHAPTERS = 3,
    EVERY = 9; // seconds between tips, at least
  let iv = null,
    last = 0,
    full = 0,
    said = {};
  const side = e => (e.x < 9 ? 'left' : 'right');
  const small = e => e.k === 'troop' && e.maxHp < 300;
  const inHand = f => Battle.S.players[0].hand.find(c => c && f(CARDS[c], c) && Battle.S.players[0].e >= CARDS[c].cost * EU);
  // Enemies on our side of the river, or about to be.
  const near = () => Battle.S.ents.filter(e => e.owner === 1 && e.k === 'troop' && e.hp > 0 && e.y > 13);
  // prettier-ignore
  const TIPS = [
    { id: 'air', say: 'They fly! **{card}** can reach them.', when() {
      const f = near().find(e => e.air);
      const card = f && inHand(c => c.type !== 'spell' && c.tg === 'ag');
      return card && { card };
    } },
    { id: 'crowd', say: 'A crowd, all in one place. **{card}** would clear them out.', when() {
      const c = near().filter(small);
      const e = c.find(a => c.filter(b => Math.hypot(a.x - b.x, a.y - b.y) < 2.5).length >= 4);
      const card = e && inHand((d, id) => id === 'arrows' || id === 'fireball');
      return card && { card };
    } },
    { id: 'hulk', say: 'He only goes for buildings. Surround him with small troops: **{card}**.', when() {
      const e = near().find(u => u.tg === 'b' && u.maxHp > 2500);
      const card = e && inHand((d, id) => id === 'bonehorde' || id === 'goblins' || id === 'brutes');
      return card && { card };
    } },
    { id: 'lane', say: 'Someone’s coming down the **{side}**. Put a troop in front of them.', when() {
      const e = near().find(u => !Battle.S.ents.some(o => o.owner === 0 && o.k === 'troop' && Math.abs(o.x - u.x) < 5 && o.y > u.y - 3));
      return e && Battle.S.players[0].e >= 3 * EU && { side: side(e) };
    } },
    { id: 'full', say: 'Your mana is **full**, and the rest is going to waste. Play something, even if it’s just behind your towers.', when: () => full > 3 && {} },
    { id: 'nearly', say: 'Their {side} tower is nearly down. **{card}** could finish it.', when() {
      const w = Battle.S.ents.find(e => e.owner === 1 && e.k === 'tower' && !e.king && e.hp < 350);
      const card = w && inHand((d, id) => id === 'fireball' || id === 'arrows');
      return card && { side: side(w), card };
    } },
    { id: 'crown', say: 'That’s a crown! Now you can play troops **on that side** too.', when: () => Battle.S.players[0].crowns > 0 && {} },
    { id: 'double', say: 'Last minute or so: **mana comes twice as fast**. Keep them busy.', when: () => Battle.S.tick >= Battle.S.x2T && {} },
  ];
  function tick() {
    const S = Battle.S;
    if (!S || S.over) return stop();
    if (Battle.paused || document.hidden) return;
    full = S.players[0].e >= EMAX ? full + 0.25 : 0;
    if (S.tick < 3 * TICK || performance.now() - last < EVERY * 1000) return;
    for (const tip of TIPS) {
      if ((said[tip.id] || 0) >= 2) continue;
      const v = tip.when();
      if (!v) continue;
      said[tip.id] = ['crown', 'double'].includes(tip.id) ? 2 : (said[tip.id] || 0) + 1;
      last = performance.now();
      Pell.unpoint();
      Pell.say(tip.say.replace('{card}', v.card ? CARDS[v.card].n : '').replace('{side}', v.side), { tip: true });
      if (v.card) {
        const r = R.L.cards[S.players[0].hand.indexOf(v.card)];
        Pell.frame(r.x, r.y, r.w, r.h);
      }
      return;
    }
  }
  function start(stage) {
    stop();
    if (stage < 0 || stage >= CHAPTERS || Save.d.set.tips === 0) return;
    said = {};
    full = 0;
    last = performance.now() - EVERY * 1000;
    iv = setInterval(tick, 250);
  }
  function stop() {
    if (!iv) return;
    clearInterval(iv);
    iv = null;
    Pell.hide();
  }
  return {
    start,
    stop,
    // A card was played, so the frame around it has done its job.
    played: () => iv && Pell.unpoint(),
    get on() {
      return !!iv;
    },
  };
})();
