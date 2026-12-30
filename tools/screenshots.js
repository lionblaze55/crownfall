// Takes the website's screenshots into site/assets/shots/ (as PNG; see docs/Releasing.md for WebP).
//   python3 build.py && node tools/screenshots.js
const fs = require('fs'),
  path = require('path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..'),
  OUT = path.join(ROOT, 'site', 'assets', 'shots');
const BOT = { think: 0.5, react: 0.4, err: 0, aggro: 5.5, jitter: 0.3, smart: 1 };
// arena, campaign stage to take the opponent from, random seed, seconds into the match
const BATTLES = [
  ['meadow', 9, 11, 142],
  ['desert', 13, 4, 146],
  ['ice', 7, 21, 150],
  ['lava', 26, 8, 138],
  ['eclipse', 29, 15, 144],
];

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 400, height: 800 }, deviceScaleFactor: 2 });
  const shot = name => page.screenshot({ path: path.join(OUT, name + '.png') });
  const wait = ms => page.waitForTimeout(ms);
  await page.addInitScript(() => {
    const stars = {};
    for (let i = 0; i < 24; i++) stars[i] = 1 + ((i * 7) % 3);
    const seen = { act1: 1, act2: 1, act3: 1 };
    localStorage.setItem(
      'crownfall.save',
      JSON.stringify({ beaten: 24, name: 'Rowan', crowns: 2450, stars, seen, unlocked: [] }),
    );
  });
  await page.goto('file://' + path.join(ROOT, 'dist', 'index.html'));
  await page.evaluate(() => (Save.d.unlocked = CARD_IDS.slice()));
  await wait(1500);
  await shot('title');
  await page.click('#bCampaign');
  await wait(900);
  await page.evaluate(() => (document.getElementById('stageList').scrollTop = 0));
  await wait(400);
  await shot('map');
  await page.click('.mnode[data-i="24"]');
  await page.click('#mGo');
  await wait(2500);
  await shot('story');
  await page.click('#stSkip');
  await wait(3500);
  await page.evaluate(() => (Battle.stop(), document.getElementById('hudBtns').classList.remove('on'), UI.show('deck')));
  await wait(900);
  await shot('deck');
  for (const [theme, stage, seed, seconds] of BATTLES) {
    await page.evaluate(
      ({ theme, stage, seed, seconds, BOT }) => {
        UI.show(null);
        Battle.pause(false);
        let q = seed;
        Math.random = () => (q = (q * 16807) % 2147483647) / 2147483647;
        const foe = STAGES[stage];
        const deck = ['lancer', 'rifleman', 'whelp', 'valkyrie', 'giant', 'fireball', 'bats', 'brutes'];
        const oppAvatar = Art.avatar(foe.av, 96, 1);
        const names = ['Rowan', foe.name];
        Battle.start({
          mode: 'ai',
          me: 0,
          seed,
          decks: [deck, foe.deck],
          names,
          aiProf: BOT,
          theme,
          oppAvatar,
          oppSub: foe.title,
        });
        Battle.setAi2(BOT);
        Battle.ff(20 * (seconds - 6));
        for (let i = 0; i < 180; i++) Battle.frame(1 / 30);
        Battle.S.players[0].e = 500; // a full bar, so the hand isn't greyed out
        Battle.frame(1 / 60);
        Battle.pause(true);
      },
      { theme, stage, seed, seconds, BOT },
    );
    await shot('battle-' + theme);
  }
  // after nightfall, a boss fight, and a Gauntlet reward
  await page.evaluate(BOT => {
    const start = o => {
      Battle.pause(false);
      Battle.start({ mode: 'ai', me: 0, aiProf: BOT, feat: ALL_FEAT, oppSub: '', ...o });
      Battle.setAi2(BOT);
    };
    window.still = (o, seconds) => {
      start(o);
      Battle.ff(20 * (seconds - 6));
      for (let i = 0; i < 180; i++) Battle.frame(1 / 30);
      for (const p of Battle.S.players) p.offer = null;
      Battle.S.players[0].e = 500;
      Battle.frame(1 / 60);
      Battle.pause(true);
    };
  }, BOT);
  await page.evaluate(() =>
    still(
      {
        seed: 5,
        theme: 'meadow',
        names: ['Rowan', STAGES[12].name],
        decks: [['lancer', 'hexwitch', 'bats', 'bonehorde', 'giant', 'fireball', 'sister', 'brutes'], STAGES[12].deck],
        oppAvatar: Art.avatar(STAGES[12].av, 96, 1),
      },
      132,
    ),
  );
  await shot('night');
  await page.evaluate(() => {
    const deck = ['lancer', 'rifleman', 'whelp', 'valkyrie', 'giant', 'fireball', 'archers', 'brutes'];
    still(
      {
        seed: 8,
        theme: BOSSES.gravemaw.theme,
        boss: 'gravemaw',
        len: BOSS_LEN,
        rules: { erate: [1, 0.6] },
        allyProf: STAGES[9].ai,
        names: ['Rowan', 'Gravemaw', 'Wren'],
        oppSub: 'with Wren',
        decks: [deck, BOSSES.gravemaw.deck, STAGES[3].deck],
      },
      62,
    );
  });
  await shot('boss');
  await page.evaluate(() => {
    Battle.stop();
    document.getElementById('hudBtns').classList.remove('on');
    const deck = ['giant', 'zap', 'archers', 'arrows', 'spearlings', 'knight', 'brutes', 'bomber'];
    const foe = { name: 'Sir Moss', av: STAGES[4].av, theme: 'meadow', deck: STAGES[4].deck, quote: '' };
    Save.d.run = {
      n: 4,
      deck,
      perks: { hide: 1, well: 2 },
      foe,
      offer: [{ card: 'whelp' }, { card: 'stormcaller' }, { perk: 'ember' }],
    };
    Save.d.runBest = 7;
    UI.show('run');
    document.getElementById('toast').style.visibility = 'hidden';
  });
  await wait(900);
  await shot('gauntlet');
  // the store, and a legendary coming out of a chest
  await page.evaluate(() => {
    Save.d.unlocked = START_CARDS.concat('bomber', 'zap', 'rifleman');
    Save.d.week.cards = ['valkyrie', 'whelp', 'stormcaller'];
    UI.show('store');
  });
  await wait(900);
  await shot('store');
  await page.evaluate(() => Unbox.open('sunfall', [{ id: 'hexwitch', fresh: true, n: 1 }]));
  await page.waitForFunction(() => Unbox.phase === 'wait');
  await page.click('#unbox');
  await page.waitForFunction(() => document.querySelector('#ubSay.on'));
  await wait(900);
  await shot('unboxing');
  await browser.close();
})();
