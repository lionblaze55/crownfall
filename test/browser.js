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

  // Opens the game in its own profile (or a shared one, so two pages can talk). save: progress to start with.
  async function open(name, { query, save, setup, context } = {}) {
    const ctx = context || (await browser.newContext({ viewport: { width: 412, height: 860 } }));
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(`${name}: ${e.message}`));
    if (setup) await p.addInitScript(setup);
    if (save) await p.addInitScript(s => localStorage.setItem('crownfall.save', s), JSON.stringify(save));
    await p.goto(url(query));
    await until(p, () => window.UI && document.querySelector('#scr-title.on'));
    return p;
  }
  // ONLY=decks,tutorial node test/browser.js runs just those parts.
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

  await part('tutorial', async () => {
    const p = await open('tutorial');
    await p.click('#bCampaign');
    await p.locator('.stage').nth(1).click();
    await p.click('#mGo');
    while (!(await p.evaluate(() => Battle.active()))) {
      await p.click('#stSkip').catch(() => {});
      await sleep(200);
    }
    await until(p, () => document.querySelector('#tut.on'));
    check(await p.evaluate(() => Battle.paused), 'tutorial: the first stage opens with a panel and waits');
    for (let i = 0; i < 3; i++) await p.click('#tutNext');
    const asks = await p.evaluate(() => UI.tut.step === 3 && !Battle.paused && document.querySelector('#tutHand.on') !== null);
    check(asks, 'tutorial: it asks for a card to be played');
    await p.evaluate(() => Battle.ff(200));
    check(await p.evaluate(() => Battle.S.players[1].spent === 0), 'tutorial: the opponent waits meanwhile');
    await p.screenshot({ path: path.join(OUT, 'tutorial.png') });
    await p.click('#tutSkip');
    await p.evaluate(() => Battle.ff(1500));
    check(
      await p.evaluate(() => Battle.S.players[1].spent > 0 && !document.querySelector('#tut.on')),
      'tutorial: afterwards the opponent fights back',
    );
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
      Save.d.unlocked.length,
      !!document.querySelector('#end .xpline'),
    ]);
    check(after[0] > 90 && after[3], 'progress: a skirmish gives XP, win or lose');
    check(after[1] === 2 && after[2] === 10, `progress: a new level unlocks two cards (level ${after[1]}, ${after[2]} cards)`);
    await p.screenshot({ path: path.join(OUT, 'xp.png') });
    await p.context().close();

    const q = await open('cheats', { save: { xp: 250, beaten: 4 } });
    await q.click('#bSettings');
    const code = async text => {
      if (!(await q.locator('#chIn').isVisible())) await q.click('#bCheats');
      await q.fill('#chIn', text);
      await q.press('#chIn', 'Enter');
      return q.evaluate(() => [Save.d.unlocked.length, Save.d.xp, Save.d.beaten, CARD_IDS.length]);
    };
    const wrong = await code('letmein');
    check(wrong[0] === 8 && (await q.locator('#chIn').isVisible()), 'cheats: a wrong code does nothing');
    const all = await code('unlockall');
    check(all[0] === all[3] && all[1] === 250, `cheats: unlockall unlocks all ${all[3]} cards`);
    const none = await code('resetall');
    check(none[0] === 8 && none[1] === 0 && none[2] === 0, 'cheats: resetall goes back to 0 XP and the starter cards');
    await q.context().close();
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

  // Knocks down everything the loser has, so the battle ends right away.
  const settle = (p, loser) =>
    p.evaluate(side => {
      for (const e of Battle.S.ents) if (e.owner === side && (e.boss || e.k === 'tower')) e.hp = 0;
      Battle.ff(4);
    }, loser);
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
    const p = await open('gauntlet');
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

  // Two players, already connected: let bots play both sides for a while and compare the games.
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
    await until(a, () => document.querySelector('#modalBox').textContent.includes('Opponent found'));
    await until(bad, () => document.querySelector('#modalBox').textContent.includes("won't connect"), null, 40000);
    check(true, 'room retry: a blocked guest is told why');
    await until(a, () => document.querySelector('#modalBox').textContent.includes('still open'), null, 10000);
    check(true, 'room retry: the room stays open');
    await join(a, b);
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
