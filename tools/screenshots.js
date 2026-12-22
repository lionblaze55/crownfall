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
    localStorage.setItem('crownfall.save', JSON.stringify({ beaten: 24, name: 'Rowan', stars, seen, unlocked: [] }));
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
  await browser.close();
})();
