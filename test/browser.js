// Plays the built game in a real browser: menus, campaign, story, every arena, sounds, both kinds of
// multiplayer and the update popup. Build first (python3 build.py), then: node test/browser.js
// Needs Playwright (npm install && npx playwright install chromium). Screenshots go to test/out/.
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const { PeerServer } = require('peer');
const { chromium } = require('playwright');
const { ROOT, check, done } = require('./lib.js');

const OUT = path.join(__dirname, 'out');
const PORT = 8790,
  SIGNAL = 9000;
const url = query => `http://127.0.0.1:${PORT}/${query || ''}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Waits for something to become true in the page.
const until = (page, fn, arg, timeout = 30000) => page.waitForFunction(fn, arg, { timeout });

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const page0 = fs.readFileSync(path.join(ROOT, 'dist', 'index.html'));
  const server = http.createServer((q, r) => r.end(page0)).listen(PORT, '127.0.0.1');
  const signaling = PeerServer({ port: SIGNAL, host: '127.0.0.1', path: '/' }); // the server room codes use, run locally
  // software WebGL, sound without a tap, and real local addresses for WebRTC
  const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];
  const browser = await chromium.launch({ args: [...args, '--disable-features=WebRtcHideLocalIpsWithMdns'] });
  const errors = [];

  // Opens the game in its own profile (or a shared one, so two pages can talk). save: progress to start with. Unless it
  // says otherwise, today's daily reward is already taken, so its popup isn't in the way. fresh: a real new player, with
  // the welcome and all.
  async function open(name, { query, save = {}, setup, context, fresh } = {}) {
    const ctx = context || (await browser.newContext({ viewport: { width: 412, height: 860 } }));
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    if (setup) await p.addInitScript(setup);
    if (!fresh)
      await p.addInitScript(s => {
        const t = new Date(),
          day = Math.floor(Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) / 864e5);
        if (!localStorage.getItem('crownfall.save'))
          localStorage.setItem('crownfall.save', JSON.stringify({ daily: { day, streak: 1 }, ...s }));
      }, save);
    await p.goto(url(query));
    await until(p, () => window.UI && document.querySelector('#scr-title.on'));
    return p;
  }
  // ONLY=decks,training node test/browser.js runs just those parts.
  const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
  const part = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(false, `${name}: ${e.message.split('\n')[0]}`);
    } finally {
      // a part that failed halfway mustn't leave battles running, or they slow down everything after it
      for (const c of browser.contexts()) await c.close();
    }
  };
  const AUTO = { think: 0.5, react: 0.4, err: 0.05, aggro: 6, jitter: 0.3, smart: 0.9 };

  // Knocks down everything the loser has, so the battle ends right away.
  const settle = (p, loser) =>
    p.evaluate(side => {
      for (const e of Battle.S.ents) if (e.owner === side && (e.boss || e.k === 'tower')) e.hp = 0;
      Battle.ff(4);
    }, loser);

  await part('campaign', async () => {
    const p = await open('campaign', { save: { beaten: 29, name: 'Rowan' } });
    await p.click('#bCampaign');
    check((await p.locator('.mnode').count()) === 30, 'campaign map shows 30 stages');
    await p.locator('.stage').nth(1).click();
    await p.click('#mGo');
    await until(p, () => document.querySelector('#story.on'));
    await p.click('#stSkip');
    await until(p, () => Battle.active());
    await p.evaluate(() => Battle.forfeit());
    await until(p, () => document.querySelector('#story.on, #end.on'));
    check(true, 'a stage plays from story to results');
    await p.context().close();
  });

  // Plays a card in a lesson the way a player would. slot: in the hand; x, y: on the field.
  async function playAt(p, slot, x, y, tap) {
    const [ax, ay, bx, by] = await p.evaluate(
      ([s, x, y]) => {
        const r = R.L.cards[s],
          q = R.project(x, y, 0),
          lift = CARDS[Battle.S.players[0].hand[s]].type === 'spell' ? 0 : R.S * 1.1; // troops land above the finger
        return [r.x + r.w / 2, r.y + r.h / 2, q[0], q[1] + lift];
      },
      [slot, x, y],
    );
    if (tap) {
      await p.mouse.click(ax, ay);
      const [tx, ty] = await p.evaluate(([x, y]) => R.project(x, y, 0), [x, y]);
      return p.mouse.click(tx, ty);
    }
    await p.mouse.move(ax, ay);
    await p.mouse.down();
    await p.mouse.move((ax + bx) / 2, (ay + by) / 2, { steps: 3 });
    await p.mouse.move(bx, by, { steps: 3 });
    await p.mouse.up();
  }
  const asks = (p, card) => until(p, c => Learn.asked && Learn.asked.card === c, card);
  const spoken = (p, text) => until(p, t => (document.querySelector('#tut.on')?.innerText || '').includes(t), text);

  await part('training', async () => {
    const p = await open('training', { fresh: true });
    await p.click('#ntLearn');
    await asks(p, 'knight');
    const t0 = await p.evaluate(() => Battle.S.tick);
    await sleep(600);
    check((await p.evaluate(() => Battle.S.tick)) === t0, 'training: a new player can start right away, and time waits for them');
    await p.screenshot({ path: path.join(OUT, 'training.png') });
    await playAt(p, 0, 3.5, 21);
    await spoken(p, 'on the circle');
    check(await p.evaluate(() => !Battle.S.players[0].spent), 'training: the wrong spot gets a hint and keeps the card');
    await playAt(p, 0, 9, 23.5);
    await asks(p, 'goblins');
    await playAt(p, 0, 3.5, 21.5);
    await spoken(p, 'without dragging');
    await playAt(p, 0, 3.5, 21.5, true);
    await asks(p, 'archers');
    await playAt(p, 0, 14.5, 22.5);
    await until(p, () => document.querySelector('#lnNext'));
    let d = await p.evaluate(() => Save.d);
    check(d.learn.join() === 'cards' && d.crowns === 15, 'training: playing cards by dragging and tapping finishes the lesson');
    await p.click('#lnNext');
    await asks(p, 'giant');
    await p.evaluate(() => __back());
    await p.click('#lpNo');
    check(
      (await p.evaluate(() => !Battle.active() && !Learn.active && !document.querySelector('#tut.on'))) &&
        (await p.isVisible('#scr-learn')),
      'training: Back offers to leave a lesson',
    );
    await p.evaluate(() => void Learn.start(3));
    await until(p, () => Battle.S && Battle.S.players[0].hand[0] === 'archers');
    await playAt(p, 0, 4.5, 20);
    await p.locator('#tut button', { hasText: 'Try again' }).click();
    check(await p.evaluate(() => Learn.active), 'training: losing a lesson’s battle lets you try again');
    await p.evaluate(() => (Learn.stop(), void Learn.start(6)));
    await asks(p, 'archers');
    await playAt(p, await p.evaluate(() => Battle.S.players[0].hand.indexOf('knight')), 5, 19.5);
    await spoken(p, 'they fly');
    check(true, 'training: the wrong card gets an explanation');
    await p.evaluate(() => {
      Learn.stop();
      Save.d.learn = Learn.ids().slice(0, 7);
      void Learn.start(7);
    });
    await p.click('#stFree');
    await p.click('#ubSkip');
    await p.locator('#ubAll button', { hasText: 'Done' }).click();
    await p.locator('#tut button', { hasText: 'Next' }).click();
    await p.locator('#coll .card:not(.locked):not(.indeck)').first().click();
    await p.locator('#deck8 .card').nth(2).click();
    await p.locator('#tut button', { hasText: 'Put it back' }).click();
    await until(p, () => document.querySelector('#lnNext'));
    d = await p.evaluate(() => Save.d);
    check(
      d.learn.length === 8 && d.crowns === 30 && d.chests.some(c => c.from === 'learn') && d.deck[2] === 'goblins',
      'training: the last lesson opens a chest, swaps a card and back, and pays a crate',
    );
    await p.context().close();
  });

  await part('tips', async () => {
    const p = await open('tips');
    await p.click('#bCampaign');
    await p.locator('.stage').nth(1).click();
    check(await p.isVisible('#mLearn'), 'tips: the first battle mentions the training camp');
    await p.click('#mGo');
    while (!(await p.evaluate(() => Battle.active()))) {
      await p.click('#stSkip').catch(() => {});
      await sleep(200);
    }
    await p.evaluate(() => {
      Battle.ff(80);
      Battle.S.players[0].hand[1] = 'archers';
      Battle.S.players[0].e = 500;
      Sim.place(Battle.S, 1, 'bats', 4, 14);
    });
    await spoken(p, 'They fly');
    check(true, 'tips: Pell names a card that helps');
    await p.evaluate(() => Battle.ff(1500));
    check(await p.evaluate(() => Battle.S.players[1].spent > 0), 'tips: Pip plays from the start');
    await p.evaluate(() => Battle.forfeit());
    await until(p, () => !Coach.on && !document.querySelector('#tut.on'));
    await p.context().close();
  });

  await part('progress', async () => {
    const p = await open('progress', { save: { xp: 90 } });
    await p.click('#bSkirm');
    await until(p, () => Battle.active());
    await p.evaluate(prof => {
      Battle.setAi2(prof);
      Battle.ff(6000);
    }, AUTO);
    await until(p, () => document.querySelector('#end.on'));
    const after = await p.evaluate(() => [
      Save.d.xp,
      UI.level(),
      Save.d.crowns,
      Save.d.unlocked.length,
      +(document.querySelector('#end .earned .sum') || { textContent: 0 }).textContent,
    ]);
    check(after[0] > 90 && after[1] === 2, 'progress: a skirmish gives XP, win or lose');
    check(after[2] >= 20 && after[2] === after[4], `progress: and the crowns the results screen shows (${after[2]})`);
    check(after[3] === 8, 'progress: levels no longer hand out cards');
    await p.screenshot({ path: path.join(OUT, 'xp.png') });
    await p.context().close();

    const q = await open('cheats', { save: { xp: 250, beaten: 4, crowns: 700 } });
    await q.click('#bSettings');
    const code = async text => {
      if (!(await q.locator('#chIn').isVisible())) await q.click('#bCheats');
      await q.fill('#chIn', text);
      await q.press('#chIn', 'Enter');
      return q.evaluate(() => [Save.d.unlocked.length, Save.d.xp, Save.d.beaten, CARD_IDS.length, Save.d.crowns]);
    };
    for (const old of ['letmein', 'unlockall', 'resetall']) {
      const wrong = await code(old);
      check(wrong[0] === 8 && wrong[1] === 250 && (await q.locator('#chIn').isVisible()), `cheats: "${old}" does nothing`);
    }
    const all = await code('unlock-all-now');
    check(all[0] === all[3] && all[1] === 250, `cheats: unlock-all-now unlocks all ${all[3]} cards`);
    const none = await code('reset-all-now');
    check(
      none[0] === 8 && none[1] === 0 && none[2] === 0 && none[4] === 0,
      'cheats: reset-all-now goes back to the starter cards, no XP and no crowns',
    );
    await q.context().close();
  });

  // Settles what the next chests hold. rolls: for every card a number for its tier, then one for the card.
  const rig = (p, rolls) =>
    p.evaluate(r => {
      const open = Eco.open;
      Eco.open = (d, id) => open(d, id, false, () => (r.length ? r.shift() : Math.random()));
    }, rolls);

  await part('store', async () => {
    const p = await open('store', { save: { xp: 10, crowns: 5000 } });
    await p.click('#bStore');
    check(
      (await p.locator('.chest').count()) === 4 && (await p.locator('.sale').count()) === 3,
      'store: four chests and three cards',
    );
    await p.screenshot({ path: path.join(OUT, 'store.png') });
    // look at a chest, then leave without buying
    await p.click('[data-chest=iron]');
    const odds = await p.locator('.odd b').allTextContents();
    check(odds.join() === (await p.evaluate(() => CHESTS.iron.odds.map(o => o + '%').join())), 'store: a chest shows its odds');
    await p.click('#stNo');
    check((await p.evaluate(() => Save.d.crowns)) === 5000, 'store: looking costs nothing');
    // a legendary, and a common and an uncommon the player has
    await rig(p, [0.9999, 0, 0, 0, 0, 0]);
    await p.click('[data-chest=royal]');
    await p.click('#stBuy');
    const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem('crownfall.save')));
    const s = await saved();
    check(
      s.crowns === 5000 - 850 && s.unlocked.length === 9 && Object.values(s.spare).reduce((a, b) => a + b) === 2,
      `store: a chest costs 850, and its cards are saved before it opens, duplicates too (${s.crowns})`,
    );
    await until(p, () => Unbox.phase === 'wait');
    await p.click('#unbox', { position: { x: 200, y: 500 } });
    const seen = [];
    for (let i = 0; i < 3; i++) {
      await until(p, () => document.querySelector('#ubSay.on'));
      seen.push(await p.textContent('#ubSay b'));
      await p.click('#unbox', { position: { x: 200, y: 300 } });
      if (i < 2) await until(p, () => !document.querySelector('#ubSay.on'));
    }
    check(seen[0] === 'Common' && seen[2] === 'Legendary', `store: the best card comes last (${seen.join(', ')})`);
    await until(p, () => Unbox.phase === 'all');
    await sleep(500);
    await p.screenshot({ path: path.join(OUT, 'unboxed.png') });
    check((await p.locator('#ubAll .got').count()) === 3, 'store: the summary shows all three');
    await p.locator('#ubAll button', { hasText: 'Destroy duplicates' }).click();
    const left = await saved();
    check(
      left.crowns === s.crowns + 35 && !Object.keys(left.spare).length && left.unlocked.length === 9,
      'store: the duplicates can be destroyed right there',
    );
    await p.locator('#ubAll button', { hasText: 'Open another' }).click();
    check((await saved()).crowns < s.crowns - 200 && (await p.isVisible('#ubSkip')), 'store: Open another buys the next one');
    await p.evaluate(() => window.__back());
    await p.evaluate(() => window.__back());
    check((await p.evaluate(() => Unbox.phase)) === null && (await p.isVisible('#scr-store')), 'store: Back leaves the unboxing');
    // a card of the week
    await p.evaluate(() => ((Save.d.crowns = 6000), Store.build()));
    const id = await p.evaluate(() => Save.d.week.cards.find(c => !Save.d.unlocked.includes(c)));
    await p.click(`[data-card=${id}]`);
    await p.click('#stBuy');
    const bought = await p.evaluate(id => [Save.d.unlocked.includes(id), 6000 - Save.d.crowns === CARD_PRICE[CARDS[id].rar]], id);
    check(
      bought[0] && bought[1] && (await p.locator(`[data-card=${id}].own`).count()) === 1,
      'store: a card of the week can be bought once',
    );
    await p.evaluate(() => ((Save.d.crowns = 0), Store.build()));
    await p.click('[data-chest=crate]');
    check((await p.locator('#stBuy').count()) === 0, 'store: no crowns, no chest');
    await p.context().close();
  });

  await part('rewards', async () => {
    const p = await open('rewards', { save: { xp: 10, daily: { day: 0, streak: 0 } } });
    await p.click('#dyGo');
    check(
      await p.evaluate(() => Save.d.crowns === STREAK[0] && Save.d.daily.streak === 1),
      'rewards: the daily popup pays day 1',
    );
    await p.reload();
    await until(p, () => window.UI && document.querySelector('#scr-title.on'));
    check(!(await p.isVisible('#dyGo')), 'rewards: it comes once a day');
    await p.evaluate(() => (Save.d.daily.day--, UI.show('title')));
    await p.click('#dyGo');
    check(
      await p.evaluate(() => Save.d.crowns === STREAK[0] + STREAK[1] && Save.d.daily.streak === 2),
      'rewards: day 2 pays more',
    );
    // a challenge that's one spell short
    await p.evaluate(
      () =>
        (Save.d.week.tasks = [
          { id: 'play', have: 9 },
          { id: 'troops', have: 0 },
          { id: 'boss', have: 0 },
        ]),
    );
    await p.click('#bSkirm');
    await until(p, () => Battle.active());
    await p.evaluate(prof => {
      Battle.setAi2(prof);
      Battle.ff(6000);
    }, AUTO);
    await until(p, () => document.querySelector('#end.on'));
    const [end, troops, paid] = await p.evaluate(() => [
      document.querySelector('#end .lines').textContent,
      Save.d.week.tasks[1].have,
      Save.d.week.tasks[0].have,
    ]);
    check(end.includes('Finish 10 battles') && paid === 10, 'rewards: a finished challenge is on the results screen');
    check(troops > 3, `rewards: the cards you play count (${troops} troops)`);
    await sleep(1500);
    await p.screenshot({ path: path.join(OUT, 'results.png') });
    await p.locator('#end button').last().click();
    await p.click('#bStore');
    await p.click('#tabRewards');
    check((await p.locator('.task.done').count()) === 1, 'rewards: and ticked off in the store');
    await p.screenshot({ path: path.join(OUT, 'rewards.png') });
    await p.context().close();
  });

  await part('new player', async () => {
    const p = await open('new player', { fresh: true });
    check((await p.locator('.gifts canvas').count()) === 3, 'new player: three free chests are waiting');
    await sleep(500);
    await p.screenshot({ path: path.join(OUT, 'welcome.png') });
    await p.click('#ntOk');
    for (let i = 0; i < 3; i++) {
      await p.click('#ubSkip');
      await p.locator('#ubAll button', { hasText: 'Done' }).click();
    }
    const d = await p.evaluate(() => Save.d);
    check(
      d.unlocked.length === 14 && !Object.keys(d.spare).length && !d.chests.length && d.crowns === 0,
      `new player: six new cards, no duplicates (${d.unlocked.length} cards)`,
    );
    await p.reload();
    await until(p, () => window.UI && document.querySelector('#scr-title.on'));
    check(!(await p.isVisible('#modal')), 'new player: the welcome comes once');
    await p.context().close();
  });

  await part('spares', async () => {
    const p = await open('spares', { save: { unlocked: ['whelp', 'zap'], spare: { whelp: 2, zap: 1, knight: 4 } } });
    await p.click('#bDeck');
    check(
      (await p.textContent('#coll .card:has-text("Whelp") .many')) === '×3',
      'spares: the collection shows how many you have',
    );
    await p.locator('#sparePanel').scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(OUT, 'spares.png') });
    await p.click('[data-spare=whelp]');
    await p.click('#spOne');
    check(
      await p.evaluate(() => Save.d.crowns === REFUND.rare && Eco.copies(Save.d, 'whelp') === 2),
      'spares: destroying one pays for one',
    );
    await p.click('#bDestroyAll');
    check(await p.evaluate(() => Eco.copies(Save.d, 'whelp') === 2), 'spares: Destroy all asks first');
    await p.click('#bDestroyAll');
    check(
      await p.evaluate(
        () =>
          Save.d.crowns === 2 * REFUND.rare + 5 * REFUND.common &&
          Save.d.unlocked.length === 10 &&
          !Object.keys(Save.d.spare).length,
      ),
      'spares: and leaves one of each',
    );
    check(!(await p.isVisible('#sparePanel')), 'spares: then the panel is gone');
    await p.context().close();
  });

  await part('weekly chest', async () => {
    const p = await open('weekly chest');
    await p.evaluate(() => {
      Save.d.week.tasks = [
        { id: 'win', have: 6 },
        { id: 'boss', have: 1 },
        { id: 'play', have: 9 },
      ];
      Save.d.week.chest = 'royal';
      Store.go('rewards');
      UI.show('store');
    });
    check((await p.textContent('.task.all')).includes('Royal Chest'), 'weekly chest: the store says which one it is');
    await p.screenshot({ path: path.join(OUT, 'weekly.png') });
    await p.click('#scr-store [data-back]');
    await p.click('#bSkirm');
    await until(p, () => Battle.active());
    await p.evaluate(prof => {
      Battle.setAi2(prof);
      Battle.ff(6000);
    }, AUTO);
    await until(p, () => document.querySelector('#end.on'));
    await sleep(1800);
    await p.screenshot({ path: path.join(OUT, 'weekly-won.png') });
    check((await p.textContent('#end .reward')).includes('Royal Chest'), 'weekly chest: finishing the third challenge wins it');
    await p.locator('#end button', { hasText: 'Open the chest' }).click();
    await p.click('#ubSkip');
    check((await p.locator('#ubAll .got').count()) === 3, 'weekly chest: and it opens right away');
    await p.context().close();
  });

  await part('campaign chest', async () => {
    const p = await open('campaign chest', { save: { beaten: 9, set: { story: 0 }, seen: { act1: 1 } } });
    await p.click('#bCampaign');
    await p.click('.mnode[data-i="9"]');
    check((await p.textContent('.prize')).includes('Knight’s Chest'), 'campaign chest: the stage says what it gives');
    await p.click('#mGo');
    await until(p, () => Battle.active());
    await settle(p, 1);
    await until(p, () => document.querySelector('#end.on'));
    check(await p.evaluate(() => Save.d.chests.map(c => c.kind).join() === 'iron'), 'campaign chest: winning adds it');
    await sleep(1800);
    await p.screenshot({ path: path.join(OUT, 'chest-won.png') });
    // closing the game instead of opening it
    await p.reload();
    await until(p, () => window.UI && document.querySelector('#scr-title.on'));
    check(
      await p.evaluate(() => document.querySelector('#bStore').classList.contains('dot')),
      'campaign chest: it waits in the store',
    );
    await p.click('#bStore');
    await p.click('#stFree');
    await until(p, () => Unbox.phase === 'wait');
    await p.click('#ubSkip');
    await p.locator('#ubAll button').last().click();
    check(await p.evaluate(() => !Save.d.chests.length && !Unbox.phase), 'campaign chest: opened once, for free');
    await p.context().close();
  });

  await part('old save', async () => {
    const p = await open('old save', {
      save: {
        v: 2,
        name: 'Rowan',
        xp: 900,
        unlocked: ['knight', 'whelp', 'boar'],
        beaten: 12,
        stars: { 0: 3 },
        set: { vol: 65, mus: 0 },
      },
    });
    const d = await p.evaluate(() => Save.d);
    check(
      d.xp === 0 && d.beaten === 0 && d.unlocked.length === 8 && !Object.keys(d.stars).length,
      'old save: progress starts over',
    );
    check(d.name === 'Rowan' && d.set.vol === 65 && d.set.mus === 0, 'old save: the name and settings stay');
    check((await p.textContent('#modalBox')).includes('Everyone starts over'), 'old save: and the player is told');
    await p.click('#ntOk');
    check((await p.locator('.gifts canvas').count()) === 3, 'old save: the free chests come after that');
    await p.click('#ntLater');
    await p.evaluate(() => ((Save.d.xp = 5), Save.save()));
    await p.reload();
    await until(p, () => window.UI && document.querySelector('#scr-title.on'));
    check(await p.evaluate(() => Save.d.xp === 5 && !Save.d.notice), 'old save: that happens once');
    await p.context().close();
  });

  // Two devices and one account. sig: the matchmaking server, run locally.
  await part('account', async () => {
    const query = `?sig=127.0.0.1:${SIGNAL}`;
    const mine = {
      name: 'Rowan',
      xp: 1234,
      crowns: 777,
      beaten: 7,
      stars: { 0: 3, 4: 2 },
      unlocked: ['whelp', 'colossus', 'zap'],
      chests: [{ kind: 'royal', from: 'stage' }],
      spare: { zap: 3, knight: 1 },
      bosses: { gravemaw: 2 },
      runBest: 6,
    };
    const a = await open('old device', { query, save: mine }),
      b = await open('new device', { query, save: { name: 'Nobody', crowns: 5, set: { vol: 12 } } });
    const code = async p => {
      await p.evaluate(() => UI.show('settings'));
      await p.click('#bExport');
      return p.inputValue('#acOut');
    };
    const enter = async (p, text) => {
      await p.evaluate(() => UI.show('settings'));
      await p.click('#bImport');
      await p.fill('#acIn', text);
      await p.click('#acNext');
    };
    const text = await code(a);
    check(
      /^CF[\w-]{200,}$/.test(text) && !text.includes('Rowan'),
      `account: the code is one long string (${text.length} characters)`,
    );
    await a.screenshot({ path: path.join(OUT, 'account-code.png') });
    await enter(b, text.slice(0, -9));
    check(await b.isVisible('#acNext'), 'account: a cut-off code is refused');
    await b.evaluate(() => UI.closeModal());
    await enter(b, text.slice(0, 60) + '\n ' + text.slice(60));
    check(
      (await b.textContent('#modalBox')).includes('Rowan') && (await b.evaluate(() => Save.d.crowns)) === 5,
      'account: it asks before replacing anything',
    );
    await b.click('#acYes');
    const got = await b.evaluate(() => Save.d);
    const same = ['name', 'xp', 'crowns', 'beaten', 'runBest'].every(k => got[k] === mine[k]);
    check(
      same &&
        got.unlocked.length === 11 &&
        got.stars[4] === 2 &&
        got.bosses.gravemaw === 2 &&
        got.chests[0].kind === 'royal' &&
        got.spare.zap === 3,
      'account: cards, crowns, campaign and chests all arrive',
    );
    check(got.set.vol === 12, 'account: the new device keeps its own settings');
    await until(b, () => document.querySelector('#acSt').textContent.includes('has been cleared'));
    await until(a, () => document.querySelector('#modalBox').textContent.includes('Account moved'));
    const old = await a.evaluate(() => Save.d);
    check(old.xp === 0 && old.crowns === 0 && old.unlocked.length === 8, 'account: the old device is cleared right away');
    check(old.acct.id !== got.acct.id && !old.acct.shared, 'account: and has a new account of its own');
    await b.screenshot({ path: path.join(OUT, 'account-moved.png') });
    await b.click('#acOk');
    await a.click('#ntOk');
    await a.click('#ntLater');

    // move it on while the old device is off, then switch that one back on
    const next = await code(b);
    const bCtx = b.context();
    await b.close();
    await enter(a, next);
    await a.click('#acYes');
    await until(a, () => document.querySelector('#acSt').textContent.includes('isn’t online'));
    check((await a.evaluate(() => Save.d.crowns)) === 777, 'account: it also moves while the old device is off');
    const b2 = await bCtx.newPage();
    await b2.goto(url(query));
    await until(b2, () => window.UI && Save.d && Save.d.notice === 'moved', null, 40000);
    check(await b2.evaluate(() => Save.d.crowns === 0), 'account: which is cleared once it comes back online');
    await until(a, () => Seat.state === 'cleared');
    check((await a.evaluate(() => Save.d.crowns)) === 777, 'account: the newest device keeps it');
    await a.context().close();
    await bCtx.close();
  });

  await part('decks', async () => {
    const mine = ['knight', 'archers', 'giant', 'bats', 'zap', 'fireball', 'cannon', 'whelp'];
    const p = await open('decks', {
      save: { deck: mine, unlocked: mine.concat('goblins', 'arrows', 'bonehorde', 'rifleman', 'boar', 'valkyrie') },
    });
    await p.click('#bDeck');
    const deck = () => p.evaluate(() => Save.d.deck.join());
    const starter = await p.evaluate(() => DEFAULT_DECK.join());
    check((await deck()) === mine.join(), 'decks: an older save keeps its deck as preset 1');
    await p.locator('#deckTabs button').nth(1).click();
    check((await deck()) === starter, 'decks: the other presets start as the starter deck');
    await p.click('#bShuffle');
    const shuffled = await deck();
    const legal = await p.evaluate(() => new Set(Save.d.deck).size === 8 && Save.d.deck.every(c => Save.d.unlocked.includes(c)));
    check(shuffled !== starter && legal, 'decks: Shuffle deals eight different cards you own');
    await p.click('#bUndo');
    check((await deck()) === starter, 'decks: Undo brings the deck back');
    await p.click('#bShuffle');
    const kept = await deck();
    await p.locator('#deckTabs button').nth(0).click();
    await p.click('#bStarter');
    check((await deck()) === starter, 'decks: Starter deck resets the preset');
    await p.screenshot({ path: path.join(OUT, 'decks.png') });
    // what a restart does: read the save again
    await p.evaluate(() => {
      Save.load();
      UI.show('deck');
    });
    await p.locator('#deckTabs button').nth(1).click();
    check((await deck()) === kept, 'decks: presets are still there after closing the game');
    await p.click('[data-back]:visible');
    await p.click('#bSkirm');
    await until(p, () => Battle.active());
    check(
      await p.evaluate(
        kept => Battle.S.players[0].hand.concat(Battle.S.players[0].queue).sort().join() === kept.split(',').sort().join(),
        kept,
      ),
      'decks: the selected preset is the deck you play with',
    );
    await p.context().close();
  });

  // Takes a card whenever it's this page's turn, until the battle starts.
  const pickCards = p =>
    p.evaluate(
      () =>
        new Promise(ok => {
          const iv = setInterval(() => {
            if (Battle.active()) return (clearInterval(iv), ok(true));
            const my = document.querySelector('#scr-draft.on #dTurn:not(.wait)');
            if (!my || my.textContent.includes('ready')) return;
            const free = document.querySelectorAll('#dPool .card:not(.gone)');
            const id = free[Math.floor(free.length / 2)].dataset.card;
            document.querySelector(`#dPool [data-card=${id}]`).click();
            const again = document.querySelector(`#dPool [data-card=${id}]`);
            if (again && !again.classList.contains('gone')) again.click();
          }, 120);
        }),
    );

  await part('draft', async () => {
    const p = await open('draft');
    await p.click('#bPlay');
    await p.locator('#cDraft button').nth(1).click();
    await p.click('#bCustomGo');
    await until(p, () => document.querySelector('#scr-draft.on'));
    await p.screenshot({ path: path.join(OUT, 'draft.png') });
    await pickCards(p);
    const [mine, theirs] = await p.evaluate(() =>
      Battle.S.players.slice(0, 2).map(q => q.hand.concat(q.q || q.queue || q.deck || [])),
    );
    const all = new Set(mine.concat(theirs));
    check(mine.length >= 8 && all.size === 16, `draft: both sides get eight different cards (${all.size})`);
    await p.context().close();

    // leaving in the middle goes back to a working menu
    const q = await open('draft left');
    await q.click('#bPlay');
    await q.locator('#cDraft button').nth(1).click();
    await q.click('#bCustomGo');
    await until(q, () => document.querySelector('#scr-draft.on'));
    await q.click('#dBack');
    await sleep(2500);
    check(
      await q.evaluate(() => !Modes.drafting() && !Battle.active() && !document.querySelector('#scr-draft.on')),
      'draft: Back leaves it for good',
    );
    await q.context().close();
  });

  await part('gauntlet', async () => {
    const p = await open('gauntlet', { save: {} });
    await p.click('#bRun');
    await p.click('#rNew');
    const start = await p.evaluate(() => Save.d.run.deck.slice());
    const fight = async loser => {
      await p.click('#rGo');
      await until(p, () => Battle.active());
      await settle(p, loser);
      await until(p, () => document.querySelector('#end.on'));
      await sleep(600);
    };
    await fight(1);
    check(await p.evaluate(() => Save.d.run.n === 1 && Save.d.run.offer.length === 3), 'gauntlet: a win offers three rewards');
    await p.screenshot({ path: path.join(OUT, 'gauntlet-win.png') });
    await p.locator('#end button').first().click();
    await until(p, () => document.querySelector('#scr-run.on #rOffers'));
    // a reload keeps the run and the same rewards
    const offer = await p.evaluate(() => JSON.stringify(Save.d.run.offer));
    await p.reload();
    await until(p, () => window.UI && document.querySelector('#scr-title.on'));
    await p.click('#bRun');
    check(await p.evaluate(o => JSON.stringify(Save.d.run.offer) === o, offer), 'gauntlet: closing the game keeps the run');
    const card = await p.evaluate(() => Save.d.run.offer.findIndex(o => o.card));
    await p.locator('#rOffers .offer').nth(card).click();
    await p.screenshot({ path: path.join(OUT, 'gauntlet-reward.png') });
    await p.locator('#rDeck .card').nth(3).click();
    const deck = await p.evaluate(() => Save.d.run.deck);
    check(
      deck.filter((c, i) => c !== start[i]).length === 1 && new Set(deck).size === 8,
      'gauntlet: a new card replaces the one you tap',
    );
    await fight(1);
    await p.locator('#end button').first().click();
    const perk = await p.evaluate(() => Save.d.run.offer.findIndex(o => o.perk));
    await p.locator('#rOffers .offer').nth(perk).click();
    await p.click('#rTake');
    check(
      await p.evaluate(() => Object.keys(Save.d.run.perks).length === 1 && !Save.d.run.offer),
      'gauntlet: a perk joins the run',
    );
    await fight(0);
    check(
      await p.evaluate(() => Save.d.run === null && Save.d.runBest === 2),
      'gauntlet: one loss ends the run and keeps the best',
    );
    await p.locator('#end button').first().click();
    await until(p, () => document.querySelector('#scr-run.on #rNew'));
    await p.context().close();
  });

  await part('boss', async () => {
    const p = await open('boss');
    await p.click('#bBoss');
    await p.click('[data-boss=gravemaw]');
    await until(p, () => Battle.active());
    await p.evaluate(() => Battle.ff(900));
    await sleep(500);
    await p.screenshot({ path: path.join(OUT, 'boss.png') });
    check(
      await p.evaluate(() => Battle.S.players[2].spent > 0 && Battle.S.players[1].spent > 0),
      'boss: the partner and the helpers play cards',
    );
    await settle(p, 1);
    await until(p, () => document.querySelector('#end.on'));
    check(await p.evaluate(() => Save.d.bosses.gravemaw > 0 && Save.d.xp > 0), 'boss: winning is remembered and gives XP');
    await p.screenshot({ path: path.join(OUT, 'boss-win.png') });
    await p.context().close();
  });

  await part('powers', async () => {
    const p = await open('powers', { save: { xp: 500 } });
    await p.click('#bSkirm');
    await until(p, () => Battle.active());
    await sleep(500);
    check(!(await p.locator('#power.on').count()), 'powers: no buttons before a tower falls');
    await p.evaluate(() => (Battle.S.ents.find(e => e.owner === 0 && e.k === 'tower' && !e.king).hp = 0));
    await p.waitForSelector('#power.on button');
    await p.screenshot({ path: path.join(OUT, 'powers.png') });
    await p.locator('#power button').first().click();
    await until(p, () => !Battle.S.players[0].offer && !document.querySelector('#power.on'));
    check(true, 'powers: a lost tower brings up three buttons, and tapping one uses it');
    await p.context().close();
  });

  await part('match length', async () => {
    const p = await open('match length');
    await p.click('#bPlay');
    await p.locator('#cLen button', { hasText: '1 min' }).click();
    await p.click('#bCustomGo');
    await until(p, () => Battle.active());
    check(await p.evaluate(() => Battle.S.regT === 60 * TICK), 'match length: a custom battle can last one minute');
    await p.context().close();
  });

  await part('arenas', async () => {
    const p = await open('arenas');
    const themes = await p.evaluate(() => Object.keys(THEMES));
    for (const theme of themes) {
      await p.evaluate(theme => {
        UI.show(null);
        const decks = [Save.d.deck, STAGES[5].deck];
        Battle.start({ mode: 'ai', me: 0, seed: 7, decks, names: ['You', 'Bot'], aiProf: STAGES[5].ai, theme, oppSub: theme });
        Battle.ff(160);
        for (let i = 0; i < 40; i++) Battle.frame(1 / 30);
      }, theme);
      await p.screenshot({ path: path.join(OUT, `arena-${theme}.png`) });
    }
    check(true, `all ${themes.length} arenas draw`);
    await p.context().close();
  });

  await part('2D fallback', async () => {
    const p = await open('2D fallback', { query: '?r2d=1' });
    await p.click('#bSkirm');
    await until(p, () => Battle.active() && Battle.S.tick > 20);
    check(!(await p.evaluate(() => R.mode3d)), 'the 2D fallback runs a battle');
    await p.context().close();
  });

  await part('window sizes', async () => {
    const p = await open('window sizes');
    await p.click('#bSkirm');
    await until(p, () => Battle.active() && Battle.S.tick > 5);
    for (const [width, height] of [
      [1920, 1080],
      [1366, 650],
      [900, 420],
      [376, 932],
      [280, 700],
    ]) {
      await p.setViewportSize({ width, height });
      await until(p, ([w, h]) => R.W === w && R.H === h, [width, height]);
      const fits = await p.evaluate(() => {
        const inside = b => b.x >= 0 && b.y >= 0 && b.x + b.w <= innerWidth && b.y + b.h <= innerHeight;
        return [R.L.next, R.L.elix, ...R.L.cards].every(inside);
      });
      check(fits, `the hand and mana bar fit a ${width} by ${height} window`);
    }
    await p.context().close();
  });

  await part('sound', async () => {
    const p = await open('sound');
    const bad = await p.evaluate(() =>
      Object.keys(Sound._R).filter(name => {
        const samples = Sound._R[name]();
        return samples.some(v => !isFinite(v)) || Math.max(...samples.map(Math.abs)) < 0.05;
      }),
    );
    check(!bad.length, 'every sound renders ' + bad.join(', '));
    await p.context().close();
  });

  // Two players in a lobby: both tap Ready.
  async function bothReady(a, b) {
    for (const p of [a, b]) await p.waitForSelector('#scr-lobby.on #lbReady:visible', { timeout: 60000 });
    for (const p of [a, b]) await p.click('#lbReady');
  }
  // Two players who are about to start: let bots play both sides for a while and compare the games.
  async function compare(name, a, b) {
    for (const p of [a, b]) await until(p, () => Battle.active());
    for (const p of [a, b]) await p.evaluate(prof => Battle.setAuto(prof), AUTO);
    for (const p of [a, b]) await until(p, () => Battle.S.tick > 400, null, 150000);
    const states = await Promise.all([a, b].map(p => p.evaluate(() => [Battle.desyncs, Battle.S.players[0].spent])));
    check(
      states.every(s => s[0] === 0 && s[1] > 0),
      `${name}: both games agree after 20 seconds` +
        (states.every(s => s[0] === 0 && s[1] > 0) ? '' : ' ' + JSON.stringify(states)),
    );
  }

  await part('room codes', async () => {
    const query = `?sig=127.0.0.1:${SIGNAL}`;
    const a = await open('host', { query, save: { netRules: { len: 300 } } }),
      b = await open('guest', { query });
    await a.click('#bFriend');
    await a.click('#bHost');
    const code = (await a.textContent('.code')).trim();
    await sleep(500);
    await b.click('#bFriend');
    await b.fill('#joinCode', code);
    await b.click('#bJoin');
    await bothReady(a, b);
    await compare('room code', a, b);
    const lengths = await Promise.all([a, b].map(p => p.evaluate(() => Battle.S.regT / TICK)));
    check(lengths.join() === '300,300', 'room code: both play the match length the host picked');
    // the menu button forfeits, after a second tap. (A match given up in the first 45 seconds gives no XP.)
    await until(b, () => Battle.S.tick > 46 * TICK, null, 60000);
    await b.evaluate(() => UI.pause());
    await b.click('#pQuit');
    check(await b.evaluate(() => !Battle.S.over), 'room code: one tap on Forfeit only asks again');
    await b.click('#pQuit');
    for (const p of [a, b]) await until(p, () => document.querySelector('#end.on'));
    const xp = await Promise.all([a, b].map(p => p.evaluate(() => Save.d.xp)));
    check(xp[0] === 100 && xp[1] === 60, `room code: forfeiting ends it for both, and both get XP (${xp})`);
    await a.context().close();
    await b.context().close();
  });

  // Opens a room on a and lets b join it. The room's address is left on a's screen.
  async function join(a, b) {
    await b.click('#bFriend');
    await b.fill('#joinCode', (await a.textContent('.code')).trim());
    await b.click('#bJoin');
  }

  await part('lobby and trading', async () => {
    const query = `?sig=127.0.0.1:${SIGNAL}`;
    const a = await open('trader A', {
        query,
        save: { name: 'Rowan', unlocked: ['whelp', 'zap', 'colossus'], spare: { zap: 2 }, deck: ['whelp'] },
      }),
      b = await open('trader B', { query, save: { name: 'Wren', unlocked: ['boar', 'zap', 'freeze', 'mend'] } });
    const owns = (p, id) => p.evaluate(id => Save.d.unlocked.includes(id), id);
    const count = async () => (await Promise.all([a, b].map(p => p.evaluate(() => Save.d.unlocked.length)))).join();
    await a.click('#bFriend');
    await a.click('#bHost');
    await a.waitForSelector('#scr-lobby.on .code');
    check(await a.isVisible('#rulesPanel'), 'lobby: the host waits there, with the code and the rules');
    await sleep(500);
    await a.screenshot({ path: path.join(OUT, 'lobby-waiting.png') });
    await join(a, b);
    for (const p of [a, b]) await p.waitForSelector('#lbTrade:visible');
    await sleep(1500);
    check(!(await a.evaluate(() => Battle.active())), 'lobby: nothing starts by itself');
    await a.locator('#fLen button', { hasText: '5 min' }).click();
    await until(b, () => document.querySelector('#lbRulesText').textContent.includes('5 minutes'));
    check(!(await b.isVisible('#rulesPanel')), 'lobby: the guest sees the host’s rules');
    await a.click('#lbReady');
    await until(b, () => document.querySelectorAll('#lbSeats .seat')[1].classList.contains('ok'));
    await a.screenshot({ path: path.join(OUT, 'lobby.png') });
    await a.click('#lbReady');
    check(!(await b.evaluate(() => Battle.active())), 'lobby: one player ready isn’t enough');

    // two for one
    await a.click('#lbTrade');
    const listed = await a.locator('#trCards .card').evaluateAll(els =>
      els
        .map(e => e.dataset.card)
        .sort()
        .join(),
    );
    check(listed === 'colossus,whelp,zap', `trading: everything but the starting cards is listed (${listed})`);
    await a.click('#trCards [data-card=whelp]');
    await a.click('#trTheirs');
    await a.click('#trCards [data-card=boar]');
    await a.click('#trCards [data-card=mend]');
    await a.screenshot({ path: path.join(OUT, 'trade.png') });
    await a.click('#trSend');
    await b.waitForSelector('#lbOffer #tYes');
    await b.screenshot({ path: path.join(OUT, 'trade-offer.png') });
    await b.click('#tYes');
    check((await count()) === '11,12', 'trading: the first tap on Accept only asks again');
    await b.click('#tYes');
    for (const p of [a, b]) await p.waitForSelector('#tdOk');
    await a.screenshot({ path: path.join(OUT, 'trade-done.png') });
    const right = [
      await owns(a, 'boar'),
      await owns(a, 'mend'),
      !(await owns(a, 'whelp')),
      await owns(b, 'whelp'),
      !(await owns(b, 'boar')),
    ];
    check(right.every(Boolean) && (await count()) === '12,11', 'trading: one card for two, and they really move');
    const saved = await a.evaluate(() => JSON.parse(localStorage.getItem('crownfall.save')));
    check(
      !saved.unlocked.includes('whelp') && saved.decks.every(d => d.length === 8 && d.every(c => saved.unlocked.includes(c))),
      'trading: it’s saved, and the traded card has left the decks',
    );
    for (const p of [a, b]) await p.click('#tdOk');

    // a gift
    await a.click('#lbTrade');
    await a.click('#trMine');
    await a.click('#trCards [data-card=colossus]');
    for (let i = 0; i < 5; i++) await a.click('#trCards [data-card=zap]');
    check((await a.textContent('#trTable [data-card=zap] .many')) === '×3', 'trading: no more copies than you have');
    await a.click('#trTable [data-card=zap]');
    await a.screenshot({ path: path.join(OUT, 'trade-copies.png') });
    check((await a.textContent('#trSend')) === 'Send as a gift', 'trading: cards for nothing are a gift');
    await a.click('#trSend');
    await b.waitForSelector('#lbOffer #tYes');
    check((await b.textContent('#lbOffer')).includes('gift'), 'trading: and the other player is told so');
    await b.click('#tYes');
    for (const p of [a, b]) await p.click('#tdOk');
    check((await owns(b, 'colossus')) && !(await owns(a, 'colossus')), 'trading: gifts move too');
    const zaps = await Promise.all([a, b].map(p => p.evaluate(() => Eco.copies(Save.d, 'zap'))));
    check(zaps.join() === '1,3', `trading: two copies moved, one stayed (${zaps})`);

    // declined, and taken back
    await b.click('#lbTrade');
    await b.click('#trCards [data-card=freeze]');
    await b.click('#trSend');
    await a.click('#tNo');
    await until(b, () => document.querySelector('#trSend'));
    check(await owns(b, 'freeze'), 'trading: a declined offer changes nothing');
    await b.click('#trSend');
    await a.waitForSelector('#lbOffer #tYes');
    await b.click('#trOff');
    await until(a, () => !document.querySelector('#tYes'));
    check(true, 'trading: an offer can be taken back');

    // the line drops between the two halves of a trade: b has moved its card, a never hears about it
    await b.click('#trSend');
    await a.waitForSelector('#lbOffer #tYes');
    await b.evaluate(() => {
      const conn = Lobby.net.conn,
        send = conn.send;
      conn.send = m => (m.t === 'swap' ? setTimeout(() => conn.close(), 50) : send(m));
    });
    await a.click('#tYes');
    await until(a, () => document.querySelector('#scr-friend.on'));
    check(!(await owns(a, 'freeze')) && !(await owns(b, 'freeze')), 'trading: a line that drops halfway leaves one side waiting');
    for (const p of [a, b])
      await p.evaluate(() => {
        UI.closeModal();
        Lobby.leave();
        UI.show('title');
      });
    await a.click('#bFriend');
    await a.click('#bHost');
    await a.waitForSelector('#scr-lobby.on .code');
    await sleep(500);
    await join(a, b);
    await a.waitForSelector('#tdOk');
    check(
      (await owns(a, 'freeze')) && !(await a.evaluate(() => Save.d.deal)),
      'trading: it’s finished the next time the two meet',
    );
    await a.click('#tdOk');

    // and then they play, and come back
    await bothReady(a, b);
    for (const p of [a, b]) await until(p, () => Battle.active() && Battle.S.tick > 20, null, 60000);
    await b.evaluate(() => Battle.forfeit());
    for (const p of [a, b]) {
      await until(p, () => document.querySelector('#end.on'));
      await p.locator('#end button', { hasText: 'Back to the lobby' }).click();
      await p.waitForSelector('#scr-lobby.on #lbReady:visible');
    }
    await bothReady(a, b);
    for (const p of [a, b]) await until(p, () => Battle.active() && Battle.S.tick > 20, null, 60000);
    check(true, 'lobby: after a battle both can go back and play again');
    await b.context().close();
    await until(a, () => document.querySelector('#end.on') || Battle.S.over, null, 40000);
    check(true, 'lobby: a friend who disappears ends the match');
    await a.context().close();
  });

  // Two friends in one boss fight, then a draft, over a room code.
  for (const [name, rules] of [
    ['co-op', { game: 'boss', boss: 'rimeheart' }],
    ['online draft', { draft: 1 }],
  ])
    await part(name, async () => {
      const query = `?sig=127.0.0.1:${SIGNAL}`;
      const a = await open(name + ' host', { query, save: { netRules: rules } }),
        b = await open(name + ' guest', { query });
      await a.click('#bFriend');
      await a.click('#bHost');
      const code = (await a.textContent('.code')).trim();
      await sleep(500);
      await b.click('#bFriend');
      await b.fill('#joinCode', code);
      await b.click('#bJoin');
      await bothReady(a, b);
      if (rules.draft) await Promise.all([a, b].map(pickCards));
      await compare(name, a, b);
      if (rules.draft) {
        const decks = await Promise.all(
          [a, b].map(p => p.evaluate(() => JSON.stringify(Battle.S.players.map(q => q.hand.length)))),
        );
        check(decks[0] === decks[1], 'online draft: both phones agree on the decks');
      } else {
        for (const p of [a, b]) await until(p, () => Battle.S.players.every(q => q.spent > 0), null, 60000);
        const spent = await Promise.all([a, b].map(p => p.evaluate(() => Battle.S.players.map(q => q.spent > 0).join())));
        check(
          spent.every(x => x === 'true,true,true'),
          `co-op: both players and the boss's helpers play (${spent})`,
        );
        // a lost tower gives both of them a power, picked separately
        await a.screenshot({ path: path.join(OUT, 'co-op.png') });
        await b.evaluate(() => UI.pause());
        await b.click('#pQuit');
        await b.click('#pQuit');
        for (const p of [a, b]) await until(p, () => document.querySelector('#end.on'));
        check((await a.textContent('#end')).includes('partner gave up'), 'co-op: giving up ends it for both');
        for (const p of [a, b]) await p.locator('#end button', { hasText: 'Rematch' }).click();
        for (const p of [a, b])
          await until(p, () => !document.querySelector('#end.on') && Battle.active() && Battle.S.tick > 100, null, 60000);
        check(
          await b.evaluate(() => Battle.S.boss === 'rimeheart' && Battle.desyncs === 0),
          'co-op: a rematch starts the boss fight again',
        );
      }
      await a.context().close();
      await b.context().close();
    });

  await part('room retry', async () => {
    const query = `?sig=127.0.0.1:${SIGNAL}`;
    const a = await open('host', { query }),
      bad = await open('blocked guest', { query }),
      b = await open('guest', { query });
    // a guest whose network lets nothing through
    await bad.evaluate(() => (Net.cfg.ice = { iceServers: [], iceTransportPolicy: 'relay' }));
    await a.click('#bFriend');
    await a.click('#bHost');
    await sleep(500);
    await join(a, bad);
    await until(a, () => document.querySelector('#lbStatus').textContent.includes('Opponent found'));
    await until(bad, () => document.querySelector('#modalBox').textContent.includes("won't connect"), null, 40000);
    check(true, 'room retry: a blocked guest is told why');
    await until(a, () => document.querySelector('#lbStatus').textContent.includes('still open'), null, 10000);
    check(true, 'room retry: the room stays open');
    await join(a, b);
    await bothReady(a, b);
    await compare('room retry', a, b);
    for (const p of [a, bad, b]) await p.context().close();
  });

  await part('relay', async () => {
    // both players' networks refuse direct connections, so everything goes through a TURN server
    const Turn = require('node-turn');
    const turn = new Turn({
      listeningPort: 3479,
      listeningIps: ['127.0.0.1'],
      relayIps: ['127.0.0.1'],
      authMech: 'long-term',
      credentials: { u: 'p' },
    });
    turn.start();
    const query = `?sig=127.0.0.1:${SIGNAL}`;
    const a = await open('relay host', { query }),
      b = await open('relay guest', { query });
    const ice = { iceTransportPolicy: 'relay', iceServers: [{ urls: 'turn:127.0.0.1:3479', username: 'u', credential: 'p' }] };
    for (const p of [a, b]) await p.evaluate(ice => (Net.cfg.ice = ice), ice);
    await a.click('#bFriend');
    await a.click('#bHost');
    await sleep(500);
    await join(a, b);
    await bothReady(a, b);
    await compare('relay', a, b);
    for (const p of [a, b]) await p.context().close();
    turn.stop();
  });

  await part('invite', async () => {
    const query = `?sig=127.0.0.1:${SIGNAL}`;
    const a = await open('inviting host', { query });
    await a.click('#bFriend');
    await a.click('#bHost');
    const link = await a.textContent('#invite');
    check(/\?join=[A-Z0-9]{5}$/.test(link), 'invite: the room shows a link');
    await sleep(500);
    const ctx = await browser.newContext({ viewport: { width: 412, height: 860 } });
    const b = await ctx.newPage();
    b.on('pageerror', e => errors.push('invited: ' + e.message));
    await b.goto(link + '&' + query.slice(1));
    await bothReady(a, b);
    await compare('invite', a, b);
    await a.context().close();
    await ctx.close();
  });

  await part('LAN', async () => {
    // Stands in for LanBridge.kt: two tabs pass the text along, cut into awkward pieces like TCP does.
    const setup = () => {
      const channel = new BroadcastChannel('lan'),
        inbox = [];
      let role = null;
      channel.onmessage = ({ data }) => {
        if (data.join && role === 'host') inbox.push('\u0001');
        else if (data.from && role && data.from !== role)
          for (let i = 0; i < data.text.length; i += 50) inbox.push(data.text.slice(i, i + 50));
      };
      window.AndroidLan = {
        ips: () => '192.168.1.37',
        host: () => ((role = 'host'), 'ok'),
        join: ip => (ip === '192.168.1.37' ? ((role = 'guest'), channel.postMessage({ join: 1 }), 'ok') : 'err'),
        poll: () => inbox.shift() || '',
        send: text => channel.postMessage({ from: role, text }),
        close() {},
        quit() {},
      };
    };
    const context = await browser.newContext({ viewport: { width: 412, height: 860 } });
    const a = await open('LAN host', { setup, context }),
      b = await open('LAN guest', { setup, context });
    for (const p of [a, b]) {
      await p.click('#bFriend');
      await p.click('#tabLan');
    }
    await a.click('#bLanHost');
    await b.fill('#lanCode', (await a.textContent('.code')).trim());
    await b.click('#bLanJoin');
    await bothReady(a, b);
    await compare('LAN', a, b);
    await context.close();
  });

  await part('volume', async () => {
    const volume = async set => {
      const p = await open('volume', { save: set && { v: 1, set } });
      const vol = await p.evaluate(() => Save.d.set.vol);
      await p.context().close();
      return vol;
    };
    check((await volume()) === 30, 'volume: new players start at 30');
    check((await volume({ vol: 80 })) === 30, 'volume: the old default is lowered');
    check((await volume({ vol: 65 })) === 65, 'volume: a chosen volume is kept');
  });

  await part('updates', async () => {
    // Stands in for UpdateBridge.kt
    const setup = () => {
      window.calls = [];
      window.AndroidUpdate = { check: manual => calls.push('check ' + manual), install: () => calls.push('install') };
    };
    const p = await open('updates', { setup });
    const calls = () => p.evaluate(() => window.calls.join(', '));
    const release = { version: '9.0.0', notes: '• <b>Bold</b> new things\n• Fixes', size: 300000 };
    check((await calls()) === 'check false', 'updates: checks when the game opens');
    await p.evaluate(r => Updates.onChecked(r, false), release);
    check((await p.textContent('.notes')).includes('<b>Bold</b>'), 'updates: popup shows the notes as plain text');
    await p.screenshot({ path: path.join(OUT, 'update.png') });
    await p.click('#uGo');
    await p.evaluate(() => Updates.onProgress(40));
    check((await p.textContent('#uStatus')).includes('40%'), 'updates: shows download progress');
    check((await calls()).endsWith('install'), 'updates: Update starts the install');
    await p.evaluate(() => Updates.onInstallFailed());
    check(await p.isEnabled('#uGo'), 'updates: a failed download can be retried');
    await p.click('#uNever');
    await p.evaluate(() => localStorage.removeItem('crownfall.updateCheck'));
    await p.reload();
    await until(p, () => window.UI && document.querySelector('#scr-title.on'));
    check((await calls()) === '', "updates: Don't show again stops the checks");
    await p.click('#bSettings');
    await p.screenshot({ path: path.join(OUT, 'settings.png'), fullPage: true });
    await p.click('#bUpd');
    check((await calls()) === 'check true', 'updates: Check now still works');
    await p.click('#tUpd');
    check(await p.evaluate(() => Updates.autoOn()), 'updates: Settings turns the checks back on');
    // a release found during a battle waits until it's over
    await p.click('#scr-settings [data-back]');
    await p.click('#bSkirm');
    await until(p, () => Battle.active());
    await p.evaluate(r => Updates.onChecked(r, false), release);
    check(!(await p.isVisible('#uGo')), 'updates: no popup during a battle');
    await p.evaluate(() => UI.show('title'));
    check(await p.isVisible('#uGo'), 'updates: popup appears back on the title screen');
    await p.context().close();
  });

  await part('browser version', async () => {
    const p = await open('browser version');
    await p.click('#bSettings');
    check(!(await p.isVisible('#updRows')), 'no update settings in the browser');
    await p.context().close();
  });

  check(!errors.length, 'no errors in the page ' + errors.slice(0, 5).join(' | '));
  await browser.close();
  server.close();
  // done() below ends the PeerJS server too
  done();
})();
