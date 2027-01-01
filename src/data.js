'use strict';
// Game data: timing constants, every card, spawned units, formations, arena themes and Acts I and II
// of the campaign. This is the file to edit for balance changes. docs/Modding.md explains each field.
//
// Card ids (knight, giant, ...) are internal and never shown; `n` is the name players see. Don't rename
// ids: saves, decks and multiplayer refer to cards by id. Add new cards at the end of CARDS: account codes
// (account.js) store them by their place in it.
const TICK = 20, // simulation steps per second
  DT = 1 / TICK,
  AW = 18, // arena width in tiles
  AH = 32, // arena height
  RY0 = 15, // the river lies between these two rows
  RY1 = 17,
  BR = [3.5, 14.5]; // x of the bridges, one per lane
// Lane layouts. The game plays on two lanes everywhere; the others work (pass lanes to Sim.create, see
// docs/Modding.md) but no menu offers them. x: where each lane's bridge and tower are; bw: half the width of a
// bridge; hp: tower health compared with two lanes, so every layout takes about as long to win.
const LANE_SETS = {
  1: { x: [9], bw: 1.6, hp: 1.4 },
  2: { x: [3.5, 14.5], bw: 1, hp: 1 },
  3: { x: [3, 9, 15], bw: 1, hp: 0.8 },
  4: { x: [2.25, 6.75, 11.25, 15.75], bw: 1, hp: 0.65 },
};
let BRW = 1; // half the width of a bridge in the current layout
// Mana is counted in small units so it can grow by a whole number every tick: 56 units = 1 mana, which
// takes 2.8 seconds at the normal rate. The bar holds 10.
const EU = 56,
  EMAX = 560;
const REG_T = 180 * TICK, // normal time: 3 minutes
  X2_T = 120 * TICK, // double mana starts after 2
  OT_T = 60 * TICK; // overtime: 1 minute of triple mana
// Match lengths a host can pick, in seconds of normal time. Double mana takes the last third, and overtime
// is a minute, or half the match if that's shorter.
const MATCH_LENGTHS = [60, 120, 180, 300, 480];
// The one place the version is set. The Android build, the release workflow and the updater all read it.
// Two players need the same version, because they run the same simulation.
const VERSION = '1.13.0';

// prettier-ignore
const RARE = {
  common: { c1: '#9fb1bf', c2: '#647787', glow: '#dfe9f2', n: 'Common' },
  uncommon: { c1: '#86b96f', c2: '#4f7f43', glow: '#c9f0b0', n: 'Uncommon' },
  rare: { c1: '#4f9fe0', c2: '#2c639c', glow: '#aedcff', n: 'Rare' },
  epic: { c1: '#a77bd6', c2: '#6c4a9a', glow: '#e3c0ff', n: 'Epic' },
  legendary: { c1: '#ffb52e', c2: '#c9601f', glow: '#ffe9a0', n: 'Legendary' },
};

// Every card. The fields:
//   n name, d description, cost mana, rar tier (see TIERS in economy.js), count how many units, tags hints for the AI
//   type  troop | building | spell
//   hp, dmg  health and damage per hit;  hs seconds between hits;  spd tiles per second
//   rng   range in tiles;  minRng blind spot;  splash radius of the hit
//   tg    what it can hit: g ground, ag air and ground, b buildings and towers only
//   r     radius for collisions;  mass how hard it is to push;  vis size on screen
//   life  seconds a building lasts;  spawn, spawnEvery, deathSpawn, summon...: units it creates
//   shield  extra health that soaks whole hits;  slow seconds its hits slow the target by a third
//   chain, chainRng  how many enemies its lightning jumps to, and how far;  ramp damage multipliers after 0, 2 and 4
//   seconds on one target;  healEvery, healAmt, healRad  a healing pulse around the troop;  rage (spells) seconds of
//   faster movement and attacks each wave gives
//   burn [damage per second, seconds] sets what it hits on fire;  pool [radius, seconds, damage per second] the lava it
//   leaves when it dies;  shotPool the same for every shot;  fireproof  fire and lava do nothing to it
//   regen [health per second, seconds] heals once it hasn't been hurt for that long;  swim  crosses the river anywhere
//   hatch, hatchT  what a building turns into, and after how many seconds
//   spells: rad radius, waves hits, waveT ticks between them, tmul share of the damage towers take,
//   stun and frz seconds, delay ticks (or spd) until it lands
// prettier-ignore
const CARDS = {
  knight: { n: 'Shieldbearer', cost: 3, type: 'troop', rar: 'common', hp: 1766, dmg: 202, hs: 1.2, spd: 1.0, rng: 0.7, r: 0.45, mass: 6, tg: 'g', vis: 1.0, tags: ['melee', 'mini'], d: 'A sturdy swordsman. Cheap, tough and reliable on defense or offense.' },
  archers: { n: 'Longbows', cost: 3, type: 'troop', rar: 'common', count: 2, hp: 289, dmg: 102, hs: 0.9, spd: 1.0, rng: 5, r: 0.35, mass: 3, tg: 'ag', proj: 'arrow', vis: 0.9, tags: ['ranged', 'aa'], d: 'A pair of sharp-eyed longbowmen. They hit air and ground.' },
  goblins: { n: 'Scamps', cost: 2, type: 'troop', rar: 'common', count: 3, hp: 218, dmg: 130, hs: 1.1, spd: 1.75, rng: 0.5, r: 0.32, mass: 2, tg: 'g', vis: 0.78, tags: ['swarm', 'dps', 'cheap'], d: 'Three nimble stabbers. Fast, cheap and furious.' },
  bonehorde: { n: 'Bone Horde', cost: 3, type: 'troop', rar: 'uncommon', count: 12, hp: 92, dmg: 81, hs: 1.0, spd: 1.5, rng: 0.45, r: 0.25, mass: 1, tg: 'g', vis: 0.7, tags: ['swarm', 'dps'], d: 'A rattling horde of twelve skeletons. Shreds tanks, fears splash.' },
  giant: { n: 'Stonehulk', cost: 5, type: 'troop', rar: 'uncommon', hp: 4500, dmg: 274, hs: 1.5, spd: 0.75, rng: 0.8, r: 0.75, mass: 18, tg: 'b', vis: 1.65, tags: ['tank', 'win'], d: 'Slow and enormous. Ignores troops and pounds buildings.' },
  rifleman: { n: 'Rifleman', cost: 4, type: 'troop', rar: 'uncommon', hp: 600, dmg: 186, hs: 1.0, spd: 1.0, rng: 5.5, r: 0.4, mass: 5, tg: 'ag', proj: 'bullet', vis: 1.0, tags: ['ranged', 'aa', 'support'], d: 'A long-range sharpshooter. Keep her safe behind a tank.' },
  ironclad: { n: 'Ironclad', cost: 4, type: 'troop', rar: 'rare', hp: 1300, dmg: 720, hs: 1.6, spd: 1.5, rng: 0.8, r: 0.5, mass: 8, tg: 'g', vis: 1.05, tags: ['dps', 'tankkiller', 'melee'], d: 'Clanking armor, devastating blade. Melts tanks.' },
  bomber: { n: 'Bone Lobber', cost: 2, type: 'troop', rar: 'common', hp: 304, dmg: 225, hs: 1.8, spd: 1.0, rng: 4.5, r: 0.35, mass: 3, tg: 'g', proj: 'bomb', splash: 1.5, vis: 0.85, tags: ['splash', 'ranged', 'cheap'], d: 'A giggling skeleton that lobs bombs at groups of ground troops.' },
  bats: { n: 'Duskwings', cost: 3, type: 'troop', rar: 'common', count: 3, hp: 230, dmg: 107, hs: 1.0, spd: 2.0, rng: 1.6, r: 0.3, mass: 2, tg: 'ag', air: true, proj: 'spit', vis: 0.8, tags: ['air', 'aa', 'dps', 'swarm'], d: 'A screeching flock that flies over the river and everything else.' },
  valkyrie: { n: 'Shieldmaiden', cost: 4, type: 'troop', rar: 'uncommon', hp: 1908, dmg: 267, hs: 1.5, spd: 1.0, rng: 0.7, r: 0.5, mass: 7, tg: 'g', splash: 1.6, spin: true, vis: 1.05, tags: ['splash', 'melee', 'mini'], d: 'Spins her axe through everything around her.' },
  whelp: { n: 'Whelp', cost: 4, type: 'troop', rar: 'rare', hp: 1000, dmg: 148, hs: 1.5, spd: 1.5, rng: 3.5, r: 0.55, mass: 6, tg: 'ag', air: true, proj: 'fire', splash: 1.5, vis: 1.1, tags: ['air', 'aa', 'splash'], d: 'A young dragon with a fiery temper. Splash damage from the sky.' },
  boar: { n: 'Tusk Charger', cost: 4, type: 'troop', rar: 'uncommon', hp: 1900, dmg: 337, hs: 1.6, spd: 2.1, rng: 0.8, r: 0.55, mass: 8, tg: 'b', jump: true, swim: true, vis: 1.1, tags: ['win', 'fast'], d: 'Leaps the river and charges straight at buildings.' },
  pyro: { n: 'Pyromancer', cost: 5, type: 'troop', rar: 'rare', hp: 640, dmg: 256, hs: 1.4, spd: 1.0, rng: 5.5, r: 0.4, mass: 5, tg: 'ag', proj: 'orb', splash: 1.5, vis: 1.0, tags: ['ranged', 'aa', 'splash', 'support'], d: 'Hurls exploding fireballs into crowds of air and ground troops.' },
  lancer: { n: 'Lancer', cost: 5, type: 'troop', rar: 'epic', hp: 1843, dmg: 392, hs: 1.4, spd: 1.0, rng: 1.2, r: 0.6, mass: 10, tg: 'g', charge: true, vis: 1.2, tags: ['win', 'melee', 'dps'], d: 'After a short run he charges at double speed for double damage.' },
  skybomber: { n: 'Sky Bomber', cost: 5, type: 'troop', rar: 'epic', hp: 1950, dmg: 640, hs: 2.0, spd: 1.0, rng: 0.3, r: 0.6, mass: 8, tg: 'b', air: true, deathDmg: 272, vis: 1.25, tags: ['win', 'air'], d: 'Drifts to buildings and drops heavy bombs. Explodes when popped.' },
  colossus: { n: 'Colossus', cost: 7, type: 'troop', rar: 'legendary', hp: 3610, dmg: 767, hs: 1.8, spd: 0.75, rng: 1.2, r: 0.8, mass: 20, tg: 'g', vis: 1.6, tags: ['tank', 'tankkiller', 'melee'], d: 'An unstoppable armored titan. Slow, heavy and terrifying.' },
  cannon: { n: 'Ballista', cost: 3, type: 'building', rar: 'common', hp: 824, dmg: 212, hs: 0.9, rng: 5.5, r: 0.9, tg: 'g', life: 30, proj: 'cball', vis: 1.0, tags: ['building', 'defense'], d: 'A bolt-firing turret that distracts ground troops. Decays over 30s.' },
  tomb: { n: 'Bone Tomb', cost: 3, type: 'building', rar: 'uncommon', hp: 524, r: 0.9, life: 40, spawn: 'skel', spawnEvery: 3.1, deathSpawn: 4, vis: 1.0, tags: ['building', 'spawner'], d: 'Raises a skeleton every few seconds. Four more burst out when destroyed.' },
  fireball: { n: 'Firepot', cost: 4, type: 'spell', rar: 'uncommon', dmg: 689, rad: 2.5, tmul: 0.3, spd: 12, knock: true, tags: ['spell'], d: 'Blasts an area and knocks back small troops.' },
  arrows: { n: 'Volley', cost: 3, type: 'spell', rar: 'common', dmg: 122, waves: 3, rad: 4, tmul: 0.3, spd: 16, tags: ['spell', 'aswarm'], d: 'Three volleys rain on a wide area. Perfect against swarms.' },
  zap: { n: 'Sparkbolt', cost: 2, type: 'spell', rar: 'common', dmg: 192, rad: 2.5, tmul: 0.3, delay: 4, stun: 0.5, tags: ['spell', 'aswarm'], d: 'Lightning strikes instantly and stuns everything briefly.' },
  freeze: { n: 'Frostbind', cost: 4, type: 'spell', rar: 'epic', dmg: 150, rad: 3, tmul: 0.3, delay: 4, frz: 4, tags: ['spell'], d: 'Freezes troops, buildings and towers solid for 4 seconds.' },
  rocket: { n: 'Thunderkeg', cost: 6, type: 'spell', rar: 'rare', dmg: 1484, rad: 2, tmul: 0.3, spd: 8, tags: ['spell'], d: 'Massive damage to a small area. Slow to arrive.' },
  gobdrop: { n: 'Scamp Sack', cost: 3, type: 'spell', rar: 'epic', spd: 10, spawn: 'goblins', anywhere: true, tags: ['win', 'spell'], d: 'Fling a sack of scamps anywhere in the arena.' },
  spearlings: { n: 'Spearlings', cost: 2, type: 'troop', rar: 'common', count: 3, hp: 150, dmg: 77, hs: 1.7, spd: 1.75, rng: 5, r: 0.32, mass: 2, tg: 'ag', proj: 'spear', vis: 0.78, tags: ['ranged', 'aa', 'swarm', 'cheap'], d: 'Three scamps with throwing spears. Cheap ranged chip damage that hits air.' },
  brutes: { n: 'Brutes', cost: 5, type: 'troop', rar: 'common', count: 5, hp: 636, dmg: 159, hs: 1.4, spd: 1.0, rng: 0.7, r: 0.45, mass: 5, tg: 'g', vis: 0.98, tags: ['melee', 'dps', 'tankkiller'], d: 'Five burly axe-swingers. Shred tanks, but splash makes them sad.' },
  gargoyle: { n: 'Gargoyle', cost: 3, type: 'troop', rar: 'uncommon', hp: 800, dmg: 312, hs: 1.6, spd: 1.5, rng: 1.6, r: 0.5, mass: 5, tg: 'ag', air: true, vis: 1.0, tags: ['air', 'aa', 'dps'], d: 'A stone-winged brute that hits hard and soaks a surprising amount of damage.' },
  mortar: { siege: true, n: 'Siege Lobber', cost: 4, type: 'building', rar: 'uncommon', hp: 1200, dmg: 330, hs: 4.5, rng: 11.5, minRng: 3, r: 0.9, tg: 'g', life: 30, proj: 'mbomb', splash: 1.5, vis: 1.0, tags: ['building', 'siege', 'splash'], d: 'Lobs shells from very long range. Blind to anything standing right next to it.' },
  pump: { n: 'Amber Well', cost: 6, type: 'building', rar: 'rare', hp: 888, r: 0.9, life: 70, gen: 7.5, vis: 1.0, tags: ['building', 'econ'], d: 'Taps amber sap: one mana every 7.5 seconds while it stands. Protect your investment.' },
  ramcrew: { n: 'Log Rammers', cost: 4, type: 'troop', rar: 'rare', hp: 967, dmg: 286, hs: 0.4, spd: 1.0, rng: 0.4, r: 0.6, mass: 9, tg: 'b', charge: true, kamikaze: true, spawn: 'brute', deathSpawn: 2, vis: 1.05, tags: ['win', 'melee'], d: 'Two brutes and a log. Charges a building, smashes it, then the brutes keep swinging.' },
  hexwitch: { n: 'Hexwitch', cost: 5, type: 'troop', rar: 'legendary', hp: 696, dmg: 110, hs: 1.1, spd: 1.0, rng: 5, r: 0.4, mass: 5, tg: 'ag', proj: 'hexbolt', splash: 1.0, summon: 'skel', summonN: 3, summonEvery: 7, summonFirst: 1, vis: 1.0, tags: ['ranged', 'aa', 'splash', 'support', 'spawner'], d: 'Raises three skeletons every seven seconds and hexes crowds from range.' },
  sprite: { n: 'Frost Sprite', cost: 1, type: 'troop', rar: 'common', hp: 190, dmg: 110, hs: 0.3, spd: 2.0, rng: 2.5, r: 0.28, mass: 1, tg: 'ag', kamikaze: true, splash: 1.5, frz: 1.2, vis: 0.7, tags: ['cheap', 'splash'], d: 'Leaps onto enemies and bursts into ice, freezing everything nearby for a moment.' },
  blight: { n: 'Blight', cost: 4, type: 'spell', rar: 'epic', dmg: 70, waves: 8, waveT: 20, rad: 3.5, tmul: 0.3, delay: 4, tags: ['spell', 'aswarm'], d: 'A choking spore cloud that eats away at everything inside for eight seconds.' },
  pavisers: { n: 'Pavisers', cost: 3, type: 'troop', rar: 'uncommon', count: 3, hp: 110, shield: 260, dmg: 118, hs: 1.1, spd: 1.5, rng: 0.7, r: 0.34, mass: 3, tg: 'g', vis: 0.86, tags: ['melee', 'mini', 'dps'], d: 'Three guards behind tall shields. A shield soaks up one whole hit, however big, before it breaks.' },
  wardrums: { n: 'War Drums', cost: 2, type: 'spell', rar: 'epic', rage: 0.7, waves: 12, waveT: 10, rad: 3.5, delay: 4, tags: ['spell', 'buff'], d: 'Your troops and buildings in the circle move and attack a third faster for six seconds.' },
  sister: { n: 'Lantern Sister', cost: 4, type: 'troop', rar: 'rare', hp: 1000, dmg: 110, hs: 1.3, spd: 1.0, rng: 4.5, r: 0.4, mass: 5, tg: 'ag', proj: 'lumen', healEvery: 1.5, healAmt: 70, healRad: 3, vis: 1.0, tags: ['ranged', 'aa', 'support'], d: 'Her lantern heals every friendly troop near her, herself included, as long as she stands.' },
  rimecaster: { n: 'Rimecaster', cost: 3, type: 'troop', rar: 'epic', hp: 620, dmg: 90, hs: 1.5, spd: 1.0, rng: 5.5, r: 0.4, mass: 5, tg: 'ag', proj: 'rime', splash: 1.0, slow: 2.5, vis: 1.0, tags: ['ranged', 'aa', 'splash', 'support'], d: 'Shards of ice that slow everything they hit by a third: troops, buildings and towers.' },
  sunlance: { n: 'Sunlance', cost: 5, type: 'building', rar: 'legendary', hp: 1100, dmg: 30, hs: 0.4, rng: 6, r: 0.9, tg: 'ag', life: 35, ramp: [1, 4, 12], vis: 1.0, tags: ['building', 'defense', 'tankkiller'], d: 'A crystal spire. Its beam burns hotter the longer it stays on one target, so it melts tanks and wastes itself on swarms.' },
  stormcaller: { n: 'Stormcaller', cost: 4, type: 'troop', rar: 'legendary', hp: 640, dmg: 170, hs: 1.6, spd: 1.0, rng: 5, r: 0.4, mass: 5, tg: 'ag', chain: 3, chainRng: 3, vis: 1.0, tags: ['ranged', 'aa', 'splash', 'support'], d: 'Her lightning strikes one enemy, then jumps to two more nearby.' },
  mend: { n: 'Mend', cost: 3, type: 'spell', rar: 'rare', heal: 140, waves: 4, waveT: 15, rad: 3.5, delay: 4, tags: ['spell', 'heal'], d: 'Soothing amber light. Heals your troops and buildings in the area four times.' },
  // added in 1.12: the lava troops, a troll and the Batmother
  emberlings: { n: 'Emberlings', cost: 2, type: 'troop', rar: 'common', count: 4, hp: 180, dmg: 86, hs: 1.0, spd: 1.75, rng: 0.5, r: 0.28, mass: 1, tg: 'g', burn: [30, 2], fireproof: true, vis: 0.75, tags: ['swarm', 'cheap', 'dps'], d: 'Four sparks with legs. Whatever they bite keeps burning.' },
  cinderbows: { n: 'Cinderbows', cost: 4, type: 'troop', rar: 'uncommon', count: 2, hp: 390, dmg: 108, hs: 1.1, spd: 1.0, rng: 5, r: 0.35, mass: 3, tg: 'ag', proj: 'ember', burn: [45, 3], fireproof: true, vis: 0.92, tags: ['ranged', 'aa', 'support'], d: 'Two archers with burning arrows. The fire does more than the arrow.' },
  slagback: { n: 'Slagback', cost: 4, type: 'troop', rar: 'uncommon', hp: 1850, dmg: 205, hs: 1.5, spd: 1.0, rng: 0.8, r: 0.55, mass: 9, tg: 'g', pool: [1.8, 5, 90], fireproof: true, vis: 1.0, tags: ['melee', 'mini'], d: 'A tortoise with a shell full of lava. When it breaks, the lava spills and stays.' },
  magmancer: { n: 'Magmancer', cost: 5, type: 'troop', rar: 'rare', hp: 700, dmg: 200, hs: 1.7, spd: 1.0, rng: 5.5, r: 0.4, mass: 5, tg: 'g', proj: 'lava', splash: 1.4, shotPool: [1.1, 2, 80], fireproof: true, vis: 1.0, tags: ['ranged', 'splash', 'support'], d: 'Lobs lava at the ground. Every shot leaves a small pool that burns what walks through it.' },
  obsidian: { n: 'Obsidian Guard', cost: 4, type: 'troop', rar: 'rare', hp: 960, shield: 900, dmg: 240, hs: 1.4, spd: 1.0, rng: 0.8, r: 0.5, mass: 9, tg: 'g', fireproof: true, vis: 1.05, tags: ['melee', 'mini'], d: 'Carries a slab of black glass as a shield. Nothing gets past it until it breaks.' },
  troll: { n: 'Bridge Troll', cost: 6, type: 'troop', rar: 'rare', hp: 3000, dmg: 430, hs: 1.9, spd: 0.75, rng: 1.0, r: 0.7, mass: 16, tg: 'g', regen: [140, 2.5], vis: 1.5, tags: ['tank', 'melee', 'tankkiller'], d: 'Leave him alone for a moment and his wounds close again. Fire doesn’t give him that moment.' },
  golem: { n: 'Magma Golem', cost: 7, type: 'troop', rar: 'epic', hp: 4200, dmg: 275, hs: 2.0, spd: 0.75, rng: 0.9, r: 0.75, mass: 18, tg: 'b', spawn: 'slaglet', deathSpawn: 2, fireproof: true, vis: 1.75, tags: ['tank', 'win'], d: 'Marches on buildings. When it falls apart, two smaller Slagbacks crawl out of the pieces.' },
  salamander: { n: 'Salamander', cost: 5, type: 'troop', rar: 'epic', hp: 2100, dmg: 310, hs: 1.4, spd: 1.8, rng: 0.9, r: 0.55, mass: 7, tg: 'b', burn: [70, 3], swim: true, fireproof: true, vis: 1.05, tags: ['win', 'fast'], d: 'Swims the river, lava or not, runs for a building and sets it on fire.' },
  phoenix: { n: 'Phoenix', cost: 5, type: 'troop', rar: 'legendary', hp: 900, dmg: 190, hs: 1.3, spd: 1.5, rng: 1.8, r: 0.55, mass: 6, tg: 'ag', air: true, proj: 'fire', splash: 1.0, burn: [35, 2], spawn: 'egg', deathSpawn: 1, fireproof: true, vis: 1.15, tags: ['air', 'aa', 'splash', 'dps'], d: 'When it dies it leaves an egg. Break it within four seconds, or the Phoenix is back.' },
  batmother: { n: 'Batmother', cost: 5, type: 'troop', rar: 'legendary', hp: 900, dmg: 210, hs: 1.4, spd: 1.0, rng: 1.6, r: 0.45, mass: 5, tg: 'g', summon: 'bat', summonN: 2, summonEvery: 6, summonFirst: 1, spawn: 'bat', deathSpawn: 3, vis: 1.0, tags: ['melee', 'support', 'spawner'], d: 'Two bats fly out of her cloak every six seconds, and three more when she falls.' },
};
// Spawned-only units
// prettier-ignore
const UNITS = Object.assign({}, CARDS, {
  skel: { n: 'Skeleton', type: 'troop', rar: 'common', hp: 81, dmg: 81, hs: 1.0, spd: 1.5, rng: 0.45, r: 0.25, mass: 1, tg: 'g', vis: 0.7, art: 'bonehorde' },
  brute: { n: 'Brute', type: 'troop', rar: 'common', hp: 636, dmg: 159, hs: 1.4, spd: 1.0, rng: 0.7, r: 0.45, mass: 5, tg: 'g', vis: 0.98, art: 'brutes', tags: ['melee'] },
  bat: { n: 'Bat', type: 'troop', rar: 'common', hp: 150, dmg: 80, hs: 1.1, spd: 2.0, rng: 1.2, r: 0.28, mass: 1, tg: 'ag', air: true, vis: 0.72, art: 'bats' },
  slaglet: { n: 'Slaglet', type: 'troop', rar: 'common', hp: 640, dmg: 110, hs: 1.4, spd: 1.0, rng: 0.7, r: 0.42, mass: 5, tg: 'b', pool: [1.3, 3, 80], fireproof: true, vis: 0.72, art: 'slagback', tags: ['melee'] },
  dummy: { n: 'Straw Dummy', type: 'building', rar: 'common', hp: 620, r: 0.5, vis: 1.0, tags: ['building'] }, // in the training camp
  egg: { n: 'Phoenix Egg', type: 'building', rar: 'common', hp: 520, r: 0.45, hatch: 'phoenix', hatchT: 4, vis: 1.0, tags: ['building'] },
});
const CARD_IDS = Object.keys(CARDS);
// Units no card makes: the comeback wall and the bosses. Boss fields: slam radius of its blows, wade walks through
// the river, acts what it does every actEvery seconds, in turn (see bossAct in sim.js), deck what its helpers play.
// prettier-ignore
Object.assign(UNITS, {
  wall: { n: 'Barricade', type: 'building', rar: 'common', hp: 1900, r: 1.0, life: 30, vis: 1.0, tags: ['building'] },
  gravemaw: { n: 'Gravemaw', type: 'troop', rar: 'legendary', cost: 8, hp: 40000, dmg: 500, hs: 2.2, spd: 0.45, rng: 1.2, r: 1.5, mass: 1000, tg: 'ag', slam: 2.2, wade: true, boss: true, vis: 2.5, acts: ['summon', 'rocks', 'roar'], actEvery: 9, minion: 'skel', minions: 5, tags: ['tank'] },
  cinderhulk: { n: 'Cinderhulk', type: 'troop', rar: 'legendary', cost: 8, hp: 34000, dmg: 380, hs: 2.0, spd: 0.45, rng: 1.2, r: 1.5, mass: 1000, tg: 'ag', slam: 2.6, wade: true, boss: true, fireproof: true, vis: 2.5, acts: ['rocks', 'rocks', 'roar'], actEvery: 7, minion: 'brute', minions: 2, tags: ['tank'] },
  rimeheart: { n: 'Rimeheart', type: 'troop', rar: 'legendary', cost: 8, hp: 52000, dmg: 520, hs: 2.4, spd: 0.45, rng: 1.2, r: 1.5, mass: 1000, tg: 'ag', slam: 2.2, wade: true, boss: true, vis: 2.5, acts: ['freeze', 'summon', 'rocks'], actEvery: 8, minion: 'skel', minions: 4, tags: ['tank'] },
});

// ---------- day and night
// Cards that change with the time of day. Everything else plays the same around the clock. dmg, spd and heal are
// multipliers that follow the sky; hp is set when the unit is made. Skeletons count as Bone Horde.
// prettier-ignore
const WHEN = {
  sunlance: { day: { dmg: 1.2 }, night: { dmg: 0.75 }, d: 'Day: 20% more damage. Night: 25% less.' },
  knight: { day: { dmg: 1.2 }, d: 'Day: 20% more damage.' },
  archers: { day: { dmg: 1.15 }, d: 'Day: 15% more damage.' },
  valkyrie: { day: { dmg: 1.15 }, d: 'Day: 15% more damage.' },
  mend: { day: { heal: 1.25 }, d: 'Day: heals 25% more.' },
  bonehorde: { night: { hp: 1.3 }, d: 'Night: 30% more health.' },
  tomb: { night: {}, d: 'Night: its skeletons have 30% more health.' },
  bats: { night: { dmg: 1.15, spd: 1.15 }, d: 'Night: 15% more damage and speed.' },
  gargoyle: { night: { spd: 1.25 }, d: 'Night: 25% faster.' },
  hexwitch: { night: { dmg: 1.2 }, d: 'Night: 20% more damage, and her skeletons have 30% more health.' },
  sister: { night: { heal: 1.6 }, d: 'Night: heals 60% more.' },
  blight: { night: { dmg: 1.2 }, d: 'Night: 20% more damage.' },
  batmother: { night: { dmg: 1.2 }, d: 'Night: 20% more damage, and her bats 15% more damage and speed.' },
};
WHEN.skel = WHEN.bonehorde;
WHEN.bat = WHEN.bats;

// ---------- arena effects, one per region (see REGIONS in story.js and updArena in sim.js)
// prettier-ignore
const ARENA_FX = {
  forest: { n: 'Thickets', d: 'Ground troops in the thickets stay hidden until something comes close, or they attack.' },
  desert: { n: 'Sandstorms', d: 'Every half minute a sandstorm cuts everyone’s long range by a third for seven seconds.' },
  ice: { n: 'Slippery ice', d: 'Ground troops slide: they walk faster, but turn and stop late.' },
  stone: { n: 'Rockfall', d: 'Boulders crash down now and then. A shadow shows where, two seconds ahead.' },
  lava: { n: 'Lava surges', d: 'Lava washes over one of the bridges every 25 seconds. It glows first, so stay off.' },
  hollow: { n: 'Endless night', d: 'The sun never rises here. Night cards are always at their best.' },
};
// The thickets of forest arenas: x, y. In front of each bridge, on both sides.
const THICKETS = [
    [3.5, 20.6],
    [14.5, 20.6],
    [3.5, 11.4],
    [14.5, 11.4],
  ],
  THICKET_R = 1.7;

// ---------- breakable bridges
// Troops with at least `heavy` mass wear a bridge down by their mass each time they cross. At `cap` it creaks for a
// moment, then breaks until it's rebuilt. The other bridge always holds until then.
const BRIDGE = { heavy: 7, cap: 32, warn: 2 * TICK, down: 15 * TICK, dmg: 250 };

// ---------- comeback powers: losing a tower offers three of these, and the player picks one
// prettier-ignore
const POWERS = {
  surge: { n: 'Mana Surge', d: '4 mana at once' },
  wall: { n: 'Barricade', d: 'A wall in the broken lane' },
  rally: { n: 'Rally', d: 'Heal and speed up your troops' },
  quake: { n: 'Quake', d: 'Stun and hurt invaders' },
  masons: { n: 'Masons', d: 'Repair your towers by 20%' },
  guard: { n: 'Castle Guard', d: 'Three free Pavisers' },
};
const POWER_IDS = Object.keys(POWERS);

// ---------- Gauntlet perks. max: how often one run can take it.
// prettier-ignore
const PERKS = {
  more: { n: 'Extra Hands', d: 'Cards with two to five troops bring one more. Scamps come in fours.', max: 1 },
  hide: { n: 'Thick Hides', d: 'Your troops and buildings have 8% more health.', max: 4 },
  edge: { n: 'Whetstones', d: 'Your troops and buildings do 8% more damage.', max: 4 },
  stone: { n: 'Strong Walls', d: 'Your towers and castle have 15% more health.', max: 3 },
  well: { n: 'Deep Well', d: 'Your mana fills 7% faster.', max: 3 },
  early: { n: 'Early Start', d: 'Begin each battle with 2 more mana.', max: 2 },
  haste: { n: 'Running Start', d: 'Troops move and attack a third faster for their first 3 seconds.', max: 2 },
  ember: { n: 'Hot Embers', d: 'Your damage spells do 20% more.', max: 2 },
  salvage: { n: 'Salvage', d: 'Knocking down a tower gives you 4 mana.', max: 1 },
  second: { n: 'Second Wind', d: 'Begin each battle with a comeback power to pick.', max: 1 },
};
const PERK_IDS = Object.keys(PERKS);

// ---------- boss fights
// prettier-ignore
const BOSSES = {
  gravemaw: { theme: 'boneyard', deck: ['bonehorde', 'bomber', 'goblins', 'spearlings', 'bats', 'knight', 'tomb', 'gargoyle'], d: 'Raises skeletons and drops headstones. Bring something that clears crowds.' },
  cinderhulk: { theme: 'volcano', deck: ['bomber', 'whelp', 'brutes', 'emberlings', 'bats', 'valkyrie', 'slagback', 'cinderbows'], d: 'Rains fire on whatever stands still. Keep your troops spread out.' },
  rimeheart: { theme: 'ice', deck: ['sprite', 'archers', 'gargoyle', 'knight', 'bats', 'pavisers', 'spearlings', 'rimecaster'], d: 'Freezes your towers, then walks right past them. The toughest of the three.' },
};
const BOSS_LEN = 240; // seconds to beat a boss

// Formation offsets (precomputed literals so every engine agrees)
// prettier-ignore
const FORM = {
  1: [[0, 0]],
  2: [[-0.6, 0], [0.6, 0]],
  3: [[0, -0.5], [-0.55, 0.4], [0.55, 0.4]],
  4: [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]],
  5: [[0, 0], [-0.7, -0.5], [0.7, -0.5], [-0.7, 0.55], [0.7, 0.55]],
  6: [[-0.7, -0.5], [0, -0.5], [0.7, -0.5], [-0.7, 0.5], [0, 0.5], [0.7, 0.5]],
  12: [[0, -0.45], [0.45, 0], [0, 0.45], [-0.45, 0], [0, -1.1], [0.78, -0.78], [1.1, 0], [0.78, 0.78], [0, 1.1], [-0.78, 0.78], [-1.1, 0], [-0.78, -0.78]],
};

const START_CARDS = ['knight', 'archers', 'goblins', 'giant', 'arrows', 'fireball', 'cannon', 'bonehorde'];

// Arena themes
// prettier-ignore
const THEMES = {
  meadow: { g1: '#7fcf5a', g2: '#73c04f', edge: '#5c9e3c', path: '#d9c38f', water: '#3db4e8', water2: '#7fd9ff', stone: '#b9b4a8', deco: 'flowers', sky: '#9be36f', border: '#4c8a32' },
  forest: { g1: '#5fae4a', g2: '#529f40', edge: '#3d7a2e', path: '#b89a68', water: '#2f9fc9', water2: '#6cd0ee', stone: '#9a9a8a', deco: 'mushrooms', sky: '#3f7d34', border: '#2f5f25' },
  boneyard: { g1: '#9aa886', g2: '#8d9b7a', edge: '#6f7b5f', path: '#c4b89c', water: '#5a8f7a', water2: '#8fd1a8', stone: '#a7a39a', deco: 'bones', sky: '#59614e', border: '#4a5240' },
  canyon: { g1: '#e2b56c', g2: '#d6a85e', edge: '#b9874a', path: '#f0d49b', water: '#3fa7d6', water2: '#86d6f5', stone: '#c99a63', deco: 'cactus', sky: '#d39a55', border: '#a06d36' },
  farm: { g1: '#94d067', g2: '#86c25b', edge: '#6a9e45', path: '#cfae75', water: '#3db4e8', water2: '#7fd9ff', stone: '#b5a78a', deco: 'hay', sky: '#8ccc5e', border: '#5d8a3a' },
  cliffs: { g1: '#76bc9a', g2: '#6ab08e', edge: '#62a98a', path: '#e7e0c8', water: '#5fc3f0', water2: '#b6ecff', stone: '#c9d2d6', deco: 'clouds', sky: '#bfe8ff', border: '#6f9fb3' },
  forge: { g1: '#8b8f96', g2: '#7f838a', edge: '#5d6066', path: '#b0a294', water: '#e8762d', water2: '#ffc04a', stone: '#6b6e74', deco: 'anvils', sky: '#4a4d52', border: '#3a3c40', lava: true },
  snow: { g1: '#bccfdf', g2: '#afc4d6', edge: '#86a0b6', path: '#e6eff6', water: '#6fb7de', water2: '#d8f3ff', stone: '#a9bccb', deco: 'pines', sky: '#cfe4f2', border: '#8fa9bd', ice: true },
  volcano: { g1: '#6d5a52', g2: '#64524a', edge: '#4a3c36', path: '#8a6d5a', water: '#ff5a1f', water2: '#ffd04a', stone: '#57483f', deco: 'rocks', sky: '#3a2a25', border: '#2c201c', lava: true },
  autumn: { g1: '#b5b85a', g2: '#a9ab52', edge: '#7f8a3c', path: '#e0c08a', water: '#3fa0c8', water2: '#86d0ee', stone: '#bcae98', deco: 'flowers', sky: '#c9874a', border: '#8a5a2a' },
  marsh: { g1: '#6f9a6a', g2: '#648e60', edge: '#4a6f4c', path: '#a8a07a', water: '#4f8f7a', water2: '#9fd6b8', stone: '#8f948a', deco: 'mushrooms', sky: '#3f5f52', border: '#2f4a3c' },
  dusk: { g1: '#7f93b8', g2: '#7488ad', edge: '#55688f', path: '#d8c6d8', water: '#5a6fd6', water2: '#a8b8ff', stone: '#a89cb8', deco: 'flowers', sky: '#4a3d6e', border: '#3a2f55' },
  badlands: { g1: '#c9805a', g2: '#bd7550', edge: '#9a5a3c', path: '#ecc89a', water: '#3fa7d6', water2: '#86d6f5', stone: '#b87a5a', deco: 'cactus', sky: '#b85a3a', border: '#7a3a22' },
  royal: { g1: '#86d06a', g2: '#79c35e', edge: '#5aa042', path: '#e8d7a8', water: '#3aa9e6', water2: '#9be3ff', stone: '#d8d0bf', deco: 'banners', sky: '#7ec85e', border: '#b8902f' },
};

// Campaign stages. ai: think(s) react(s) err aggro jitter smart. chest: what beating it the first time gives, besides crowns
// prettier-ignore
const STAGES = [
  { name: 'Pip the Squire', title: 'Training Meadow', theme: 'meadow', deck: ['knight', 'archers', 'goblins', 'giant', 'arrows', 'fireball', 'cannon', 'bonehorde'], ai: { think: 2.4, react: 2.2, err: 0.45, aggro: 9.6, jitter: 1.6, smart: 0.2 }, mul: { hp: 0.85, dmg: 0.85 }, chest: 'crate', av: { skin: '#f2c7a0', hair: '#c8742b', helm: 'squire', beard: false, coat: '#6fa8dc', eyes: 'wide' }, quote: 'Um... is this the right arena?', taunts: ['Oops!', 'Good luck!', 'Wow!', 'Hehe!'] },
  { name: 'Grizzle', title: 'Scamp Thicket', theme: 'forest', deck: ['goblins', 'bonehorde', 'bats', 'bomber', 'zap', 'arrows', 'boar', 'cannon'], ai: { think: 1.9, react: 1.7, err: 0.33, aggro: 8.8, jitter: 1.2, smart: 0.35 }, mul: { hp: 0.88, dmg: 0.88 }, av: { skin: '#7cc44a', hair: '#3a2a18', helm: 'goblin', beard: false, coat: '#8a5a2b', eyes: 'sly' }, quote: 'Shinies! Give Grizzle the shinies!', taunts: ['Hee hee!', 'Mine!', 'Grr!', 'Stab stab!'] },
  { name: 'Old Mortis', title: 'Whispering Boneyard', theme: 'boneyard', deck: ['tomb', 'bonehorde', 'giant', 'bomber', 'archers', 'knight', 'arrows', 'fireball'], ai: { think: 1.7, react: 1.5, err: 0.27, aggro: 8.6, jitter: 1.0, smart: 0.45 }, mul: { hp: 0.91, dmg: 0.91 }, av: { skin: '#e8e4d8', hair: '#e8e4d8', helm: 'skull', beard: false, coat: '#4b3a5c', eyes: 'hollow' }, quote: 'Rattle... rattle... your crowns are mine.', taunts: ['Rattle!', 'Heh heh.', 'Rise!', '...'] },
  { name: 'Marksman Wren', title: 'Sunscorch Canyon', theme: 'canyon', deck: ['archers', 'rifleman', 'pyro', 'knight', 'cannon', 'arrows', 'fireball', 'giant'], ai: { think: 1.5, react: 1.3, err: 0.22, aggro: 8.4, jitter: 0.9, smart: 0.55 }, mul: { hp: 0.9, dmg: 0.9 }, av: { skin: '#e0ac7e', hair: '#3b2416', helm: 'feather', beard: false, coat: '#b5562b', eyes: 'focused' }, quote: 'Hold still. This will only sting a little.', taunts: ['Bullseye!', 'Too slow!', 'Nice shot.', 'Hmph.'] },
  { name: 'Sir Hamm', title: 'Bristleback Farm', theme: 'farm', deck: ['boar', 'ironclad', 'zap', 'arrows', 'cannon', 'bats', 'bonehorde', 'knight'], ai: { think: 1.25, react: 1.1, err: 0.17, aggro: 8.0, jitter: 0.7, smart: 0.65 }, mul: { hp: 0.99, dmg: 0.99 }, av: { skin: '#f0b89a', hair: '#7a4a22', helm: 'none', beard: true, coat: '#3f7d3a', eyes: 'happy' }, quote: 'Hog roast tonight! Yours, mind.', taunts: ['HOG RIDER-- er, BOAR!', 'Hah!', 'Yeehaw!', 'Oof.'] },
  { name: 'Skyqueen Vessa', title: 'Cloudspire Cliffs', theme: 'cliffs', deck: ['whelp', 'bats', 'skybomber', 'rifleman', 'freeze', 'arrows', 'knight', 'valkyrie'], ai: { think: 1.05, react: 0.95, err: 0.13, aggro: 7.8, jitter: 0.6, smart: 0.72 }, mul: { hp: 1, dmg: 1 }, av: { skin: '#f6d2c0', hair: '#e9f4ff', helm: 'tiara', beard: false, coat: '#5aa0d8', eyes: 'cool' }, quote: 'Look up, little ground-walker.', taunts: ['Soar!', 'Look up!', 'Lovely.', 'Hmm.'] },
  { name: 'Ironjaw', title: 'The Great Forge', theme: 'forge', deck: ['giant', 'colossus', 'pyro', 'rifleman', 'whelp', 'fireball', 'zap', 'bonehorde'], ai: { think: 0.9, react: 0.8, err: 0.1, aggro: 8.6, jitter: 0.5, smart: 0.8 }, mul: { hp: 1.04, dmg: 1.04 }, av: { skin: '#c98d6a', hair: '#222', helm: 'horned', beard: true, coat: '#555b66', eyes: 'angry' }, quote: 'I forge titans. You forge excuses.', taunts: ['CRUSH!', 'Ha!', 'Strong!', 'Grrr.'] },
  { name: 'Frostmother Ysolde', title: 'Glacier Hollow', theme: 'ice', deck: ['freeze', 'rocket', 'valkyrie', 'cannon', 'tomb', 'archers', 'lancer', 'zap'], ai: { think: 0.75, react: 0.65, err: 0.07, aggro: 7.6, jitter: 0.4, smart: 0.88 }, mul: { hp: 1.03, dmg: 1.03 }, av: { skin: '#dfe9f2', hair: '#bfe3ff', helm: 'ice', beard: false, coat: '#3e6f9a', eyes: 'cold' }, quote: 'Patience. Everything freezes eventually.', taunts: ['Chill.', 'Frozen!', 'Cold one.', 'Brr.'] },
  { name: 'Pyre Lord Ashka', title: 'Cinder Caldera', theme: 'volcano', deck: ['fireball', 'rocket', 'pyro', 'bomber', 'whelp', 'giant', 'valkyrie', 'lancer'], ai: { think: 0.6, react: 0.5, err: 0.05, aggro: 7.4, jitter: 0.3, smart: 0.94 }, mul: { hp: 1.01, dmg: 1.01 }, av: { skin: '#a8553a', hair: '#ff7b2e', helm: 'flame', beard: false, coat: '#3a1d17', eyes: 'fire' }, quote: 'Everything burns. Especially towers.', taunts: ['BURN!', 'Ha ha ha!', 'Hot!', 'Grr.'] },
  { name: 'King Aurelian', title: 'The Golden Throne', theme: 'royal', deck: ['ironclad', 'boar', 'rifleman', 'valkyrie', 'zap', 'fireball', 'cannon', 'bats'], ai: { think: 0.45, react: 0.35, err: 0.02, aggro: 7.2, jitter: 0.2, smart: 1.0 }, mul: { hp: 1.03, dmg: 1.03 }, chest: 'iron', av: { skin: '#f0c49c', hair: '#f5f5f5', helm: 'crown', beard: true, coat: '#7b2d8e', eyes: 'regal' }, quote: 'Kneel, and I may let you keep one tower.', taunts: ['Kneel.', 'Hah!', 'Well played.', 'Hmm...'] },
];
// Act II: the Wildlands
// prettier-ignore
STAGES.push(
  { act: 2, name: 'Huntress Kesh', title: 'Amberwood Hollow', theme: 'autumn', deck: ['spearlings', 'sprite', 'knight', 'archers', 'boar', 'arrows', 'zap', 'cannon'], ai: { think: 0.55, react: 0.45, err: 0.04, aggro: 7.4, jitter: 0.3, smart: 0.9 }, mul: { hp: 1, dmg: 1 }, av: { skin: '#d9a27a', hair: '#b5462a', helm: 'hood', beard: false, coat: '#5f7a3a', eyes: 'focused' }, quote: 'The woods have eyes. Mostly mine.', taunts: ['Tracked you.', 'Swift!', 'Clean shot.', 'Tch.'] },
  { act: 2, name: 'Brother Grub', title: 'Mirefen Marsh', theme: 'marsh', deck: ['brutes', 'spearlings', 'tomb', 'bomber', 'zap', 'fireball', 'giant', 'sprite'], ai: { think: 0.52, react: 0.42, err: 0.035, aggro: 7.3, jitter: 0.3, smart: 0.9 }, mul: { hp: 1.13, dmg: 1.13 }, av: { skin: '#b8c48a', hair: '#4a3a22', helm: 'shaggy', beard: true, coat: '#6a5a3a', eyes: 'happy' }, quote: 'Mud is just ground that learned to hug.', taunts: ['Squelch!', 'Hah!', 'Nice one.', 'Bleh.'] },
  { act: 2, name: 'Sister Lune', title: 'Moonwell Rise', theme: 'dusk', deck: ['gargoyle', 'whelp', 'bats', 'rifleman', 'freeze', 'arrows', 'valkyrie', 'sprite'], ai: { think: 0.5, react: 0.4, err: 0.03, aggro: 7.2, jitter: 0.25, smart: 0.92 }, mul: { hp: 1.03, dmg: 1.03 }, av: { skin: '#e8d8f0', hair: '#d8e0ff', helm: 'tiara', beard: false, coat: '#4a3d6e', eyes: 'cool' }, quote: 'The stars told me you would come. They laughed a bit.', taunts: ['Moonrise.', 'Look up.', 'Lovely.', 'Hm.'] },
  { act: 2, name: 'Captain Brask', title: 'Dune Sea Battery', theme: 'desert', deck: ['mortar', 'rifleman', 'knight', 'cannon', 'rocket', 'arrows', 'giant', 'spearlings'], ai: { think: 0.48, react: 0.38, err: 0.03, aggro: 7.2, jitter: 0.25, smart: 0.93 }, mul: { hp: 1.05, dmg: 1.05 }, av: { skin: '#c98d6a', hair: '#3a2a1a', helm: 'feather', beard: true, coat: '#8a3a22', eyes: 'focused' }, quote: 'Range, elevation, fire. You are well within all three.', taunts: ['FIRE!', 'Bracket!', 'Good hit.', 'Reload!'] },
  { act: 2, name: 'Ruk & Rok', title: 'Splintered Crossing', theme: 'forest', deck: ['ramcrew', 'brutes', 'gobdrop', 'zap', 'arrows', 'valkyrie', 'bats', 'cannon'], ai: { think: 0.45, react: 0.36, err: 0.025, aggro: 7.0, jitter: 0.25, smart: 0.94 }, mul: { hp: 1.02, dmg: 1.02 }, av: { skin: '#efb48a', hair: '#8a4a22', helm: 'shaggy', beard: true, coat: '#7a5a3a', eyes: 'angry' }, quote: 'Ruk holds the log. Rok holds the other end. You hold still.', taunts: ['BONK!', 'Heave!', 'Oof, nice.', 'Ow.'] },
  { act: 2, name: 'Abbess Maren', title: 'Lantern Cloister', theme: 'stone', deck: ['mend', 'giant', 'rifleman', 'pyro', 'knight', 'zap', 'archers', 'freeze'], ai: { think: 0.42, react: 0.34, err: 0.02, aggro: 7.0, jitter: 0.2, smart: 0.95 }, mul: { hp: 1.02, dmg: 1.02 }, av: { skin: '#f2d0b8', hair: '#f0e8dc', helm: 'hood', beard: false, coat: '#e0a040', eyes: 'happy' }, quote: 'I will mend what you break. Every single time.', taunts: ['Be well.', 'Patience.', 'Kindly done.', 'Oh dear.'] },
  { act: 2, name: 'Hexmother Vey', title: 'Gloomroot Bog', theme: 'marsh', deck: ['hexwitch', 'tomb', 'bonehorde', 'blight', 'giant', 'bats', 'sprite', 'fireball'], ai: { think: 0.4, react: 0.32, err: 0.02, aggro: 6.9, jitter: 0.2, smart: 0.96 }, mul: { hp: 1.21, dmg: 1.21 }, av: { skin: '#c9e0b0', hair: '#2a1a3a', helm: 'witch', beard: false, coat: '#3a2450', eyes: 'sly' }, quote: 'Rise, my darlings. Supper has arrived.', taunts: ['Cackle!', 'Rise!', 'Clever.', 'Hss.'] },
  { act: 2, name: 'Plaguelord Sorn', title: 'Ashen Fields', theme: 'boneyard', deck: ['blight', 'mortar', 'bomber', 'bonehorde', 'gargoyle', 'colossus', 'tomb', 'zap'], ai: { think: 0.37, react: 0.3, err: 0.015, aggro: 6.9, jitter: 0.2, smart: 0.97 }, mul: { hp: 1.17, dmg: 1.17 }, av: { skin: '#a8b090', hair: '#4a4a3a', helm: 'skull', beard: false, coat: '#4a5a3a', eyes: 'hollow' }, quote: 'Breathe deep. It helps it spread.', taunts: ['Cough.', 'Spread!', 'Hmph.', 'Rot.'] },
  { act: 2, name: 'Magnate Oriel', title: 'Amber Refinery', theme: 'forge', deck: ['pump', 'colossus', 'lancer', 'mend', 'rocket', 'gargoyle', 'brutes', 'zap'], ai: { think: 0.34, react: 0.28, err: 0.01, aggro: 6.8, jitter: 0.15, smart: 0.98 }, mul: { hp: 0.99, dmg: 0.99 }, av: { skin: '#f0c49c', hair: '#c9a040', helm: 'crown', beard: true, coat: '#c97a20', eyes: 'regal' }, quote: 'Every drop of sap is profit. Every tower is a line item.', taunts: ['Profit!', 'Invest!', 'Costly.', 'A loss.'] },
  { act: 2, name: 'Queen Seraphine', title: 'Sunfall Citadel', theme: 'dusk', deck: ['ramcrew', 'hexwitch', 'lancer', 'whelp', 'freeze', 'fireball', 'sprite', 'mortar'], ai: { think: 0.3, react: 0.24, err: 0.0, aggro: 6.6, jitter: 0.12, smart: 1.0 }, mul: { hp: 1.13, dmg: 1.13 }, chest: 'royal', av: { skin: '#e8c0a0', hair: '#f2d27a', helm: 'crown', beard: false, coat: '#3a2f55', eyes: 'regal' }, quote: 'The sun sets on every crown but mine.', taunts: ['Bow.', 'Radiant.', 'Well fought.', 'Hm!'] },
);
const DEFAULT_DECK = START_CARDS.slice();
