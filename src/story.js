'use strict';
// Story data: Act III, its arenas, the six regions, the cast, and the dialogue for every stage.
// ui.js plays it (playStory) and draws the world map from REGIONS.

// --- Act III arenas
// prettier-ignore
Object.assign(THEMES, {
  desert: { g1: '#d6ac64', g2: '#c99f58', edge: '#a87a3e', path: '#ecd2a0', water: '#2fb0c8', water2: '#86e0e8', stone: '#d8b88a', deco: 'cactus', sky: '#e8a860', border: '#a8743a' },
  ice: { g1: '#b4c8d8', g2: '#a6bccd', edge: '#7c96ac', path: '#e4eef5', water: '#5fb0d8', water2: '#c8ecff', stone: '#b8c8d8', deco: 'rocks', sky: '#9fc0dc', border: '#6f8aa0', ice: true },
  stone: { g1: '#8e9a7c', g2: '#838f72', edge: '#5e6656', path: '#c8bc9e', water: '#3f8fb0', water2: '#8fd0e8', stone: '#a8a8a0', deco: 'rocks', sky: '#5a6470', border: '#4a5048' },
  lava: { g1: '#4a4048', g2: '#42383f', edge: '#2a2228', path: '#8a7a70', water: '#ff6a1a', water2: '#ffc04a', stone: '#5a5058', deco: 'rocks', sky: '#3a1a14', border: '#1f1416', lava: true },
  ruins: { g1: '#7fae8f', g2: '#74a284', edge: '#4f7d68', path: '#cfc3a0', water: '#2f9fa8', water2: '#7fd8d0', stone: '#a9b0a0', deco: 'mushrooms', sky: '#3f6f66', border: '#2f4f48' },
  storm: { g1: '#7d8f8a', g2: '#72847f', edge: '#55665f', path: '#b8ad94', water: '#3d6f8a', water2: '#8ab8d0', stone: '#8f948f', deco: 'flowers', sky: '#2f3a44', border: '#252e36' },
  eclipse: { g1: '#5f557a', g2: '#564c70', edge: '#3a3354', path: '#a89cc8', water: '#7a4ad6', water2: '#c6a0ff', stone: '#8a809e', deco: 'bones', sky: '#1d1830', border: '#16122a' },
});

// --- Act III: the Eclipse
// prettier-ignore
STAGES.push(
  { act: 3, name: 'The Gloamwarden', title: 'Eclipse Gate', theme: 'eclipse', deck: ['gargoyle', 'bats', 'tomb', 'bonehorde', 'freeze', 'hexwitch', 'mortar', 'zap'], ai: { think: 0.5, react: 0.4, err: 0.03, aggro: 7.2, jitter: 0.25, smart: 0.92 }, mul: { hp: 1.11, dmg: 1.11 }, reward: [], av: { skin: '#8a8aa0', hair: '#2a2238', helm: 'horned', beard: false, coat: '#2a2238', eyes: 'void' }, quote: 'None pass the gate while the sun sleeps.', taunts: ['Turn back.', 'Darkness!', 'Hm. Strong.', 'Ngh.'] },
  { act: 3, name: 'Mortis, Hollowed', title: 'Hollow Boneyard', theme: 'boneyard', deck: ['bonehorde', 'tomb', 'hexwitch', 'blight', 'skybomber', 'sprite', 'giant', 'zap'], ai: { think: 0.48, react: 0.38, err: 0.03, aggro: 7.1, jitter: 0.25, smart: 0.93 }, mul: { hp: 1.33, dmg: 1.33 }, reward: [], av: { skin: '#cfc8e0', hair: '#cfc8e0', helm: 'skull', beard: false, coat: '#2a2238', eyes: 'void' }, quote: 'It whispers so sweetly, little champion.', taunts: ['Rattle!', 'Join us.', 'Clever bones.', 'Crack.'] },
  { act: 3, name: 'Sable & Shade', title: 'Drowned Ruins', theme: 'ruins', deck: ['knight', 'ironclad', 'lancer', 'rifleman', 'arrows', 'fireball', 'cannon', 'valkyrie'], ai: { think: 0.46, react: 0.36, err: 0.025, aggro: 7.0, jitter: 0.22, smart: 0.94 }, mul: { hp: 1.01, dmg: 1.01 }, reward: [], av: { skin: '#d8d0e0', hair: '#1a1622', helm: 'horned', beard: false, coat: '#1f2b3a', eyes: 'cold' }, quote: 'We swore an oath to the old crown. We keep it still.', taunts: ['For the oath.', 'Steel!', 'Honourable.', 'Hm.'] },
  { act: 3, name: 'Mother Moth', title: 'Lantern Glade', theme: 'dusk', deck: ['bats', 'gargoyle', 'whelp', 'skybomber', 'freeze', 'blight', 'archers', 'spearlings'], ai: { think: 0.45, react: 0.35, err: 0.02, aggro: 7.0, jitter: 0.22, smart: 0.95 }, mul: { hp: 1.06, dmg: 1.06 }, reward: [], av: { skin: '#e8e0c8', hair: '#c8b890', helm: 'tiara', beard: false, coat: '#6a5a3a', eyes: 'wide' }, quote: 'All my children fly toward the last light. So will you.', taunts: ['Flutter.', 'To the light!', 'Pretty.', 'Oh!'] },
  { act: 3, name: 'Warden Cinder', title: 'Thunderhead Pass', theme: 'storm', deck: ['colossus', 'pyro', 'rocket', 'mortar', 'valkyrie', 'zap', 'knight', 'archers'], ai: { think: 0.43, react: 0.34, err: 0.02, aggro: 6.9, jitter: 0.2, smart: 0.95 }, mul: { hp: 1.01, dmg: 1.01 }, rules: { storm: 9 }, reward: [], av: { skin: '#b07a5a', hair: '#3a3a44', helm: 'feather', beard: true, coat: '#3a4450', eyes: 'angry' }, quote: 'The storm takes a tower from both of us. I can spare one.', taunts: ['Thunder!', 'Hold fast.', 'Good timing.', 'Gah.'] },
  { act: 3, name: 'The Pale Choir', title: 'Frozen Hollow', theme: 'snow', deck: ['freeze', 'sprite', 'hexwitch', 'mend', 'ironclad', 'rifleman', 'bats', 'tomb'], ai: { think: 0.41, react: 0.32, err: 0.02, aggro: 6.9, jitter: 0.2, smart: 0.96 }, mul: { hp: 1.04, dmg: 1.04 }, reward: [], av: { skin: '#eef4ff', hair: '#ffffff', helm: 'hood', beard: false, coat: '#8aa0c8', eyes: 'cold' }, quote: 'Sing with us. Softly. Forever.', taunts: ['Hush.', 'Sing!', 'Lovely voice.', 'Off-key.'] },
  { act: 3, name: 'The Ashen Herald', title: 'Magma Rift', theme: 'lava', deck: ['pump', 'colossus', 'ramcrew', 'fireball', 'rocket', 'gargoyle', 'brutes', 'zap'], ai: { think: 0.39, react: 0.3, err: 0.015, aggro: 6.8, jitter: 0.18, smart: 0.97 }, mul: { hp: 0.97, dmg: 0.97 }, rules: { erate: [1, 1.12] }, reward: [], av: { skin: '#6a5a5a', hair: '#ff8a3c', helm: 'flame', beard: false, coat: '#2a1a1a', eyes: 'fire' }, quote: 'I announce the end of things. Today, it is you.', taunts: ['Hear me!', 'Ash!', 'Noted.', 'Cinders.'] },
  { act: 3, name: 'Gravelord Umber', title: 'Shattered Throne', theme: 'royal', deck: ['ramcrew', 'giant', 'hexwitch', 'lancer', 'blight', 'fireball', 'whelp', 'sprite'], ai: { think: 0.37, react: 0.28, err: 0.01, aggro: 6.8, jitter: 0.16, smart: 0.98 }, mul: { hp: 1.08, dmg: 1.08 }, reward: [], av: { skin: '#a8a0b0', hair: '#5a4a6a', helm: 'crown', beard: true, coat: '#3a2a4a', eyes: 'hollow' }, quote: 'Aurelian kept the throne warm for me.', taunts: ['Kneel.', 'Mine!', 'Bold.', 'Insolent.'] },
  { act: 3, name: 'The Eclipse Knight', title: 'The Last Bridge', theme: 'eclipse', deck: ['ironclad', 'lancer', 'boar', 'rifleman', 'freeze', 'zap', 'cannon', 'bats'], ai: { think: 0.34, react: 0.26, err: 0.0, aggro: 6.7, jitter: 0.14, smart: 1 }, mul: { hp: 0.96, dmg: 0.96 }, rules: { storm: 11, erate: [1, 1.08] }, reward: [], av: { skin: '#5a5070', hair: '#1a1622', helm: 'horned', beard: false, coat: '#1a1424', eyes: 'void' }, quote: 'Only one of us crosses this bridge.', taunts: ['Halt.', 'Fall!', 'Worthy.', '...'] },
  { act: 3, name: 'The Hollow King', title: 'Throne of the Eclipse', theme: 'eclipse', deck: ['colossus', 'hexwitch', 'ramcrew', 'whelp', 'blight', 'freeze', 'gargoyle', 'mortar'], ai: { think: 0.3, react: 0.22, err: 0.0, aggro: 6.6, jitter: 0.12, smart: 1 }, mul: { hp: 0.98, dmg: 0.98 }, rules: { storm: 10, erate: [1, 1.1], towerHp: [1, 1.25], startE: [7, 5] }, reward: [], av: { kind: 'hollow', skin: '#3a3354', hair: '#1a1622', helm: 'crown', beard: false, coat: '#16122a', eyes: 'void' }, quote: 'Seven shards. One crown. No sun.', taunts: ['Kneel.', 'DARK.', 'Hm.', 'Impossible.'] },
);

STAGES[0].len = 240; // the tutorial takes its time
// The cards added in 1.9 are won from the champions who suit them.
for (const [i, card] of [
  [7, 'rimecaster'],
  [8, 'sunlance'],
  [9, 'pavisers'],
  [15, 'sister'],
  [19, 'wardrums'],
  [24, 'stormcaller'],
])
  STAGES[i].reward.push(card);
// The order cards unlock in as you level up: the campaign's reward order, then anything left over.
const UNLOCK_ORDER = [];
for (const st of STAGES)
  for (const c of st.reward) if (UNLOCK_ORDER.indexOf(c) < 0 && START_CARDS.indexOf(c) < 0) UNLOCK_ORDER.push(c);
for (const c of CARD_IDS) if (UNLOCK_ORDER.indexOf(c) < 0 && START_CARDS.indexOf(c) < 0) UNLOCK_ORDER.push(c);
const XP_LEVEL = 100, // experience per level
  LEVEL_CARDS = 2; // cards unlocked by each new level

// The rule twists a campaign stage plays with. They come in one at a time, so there's one new thing to learn per stage.
const ALL_FEAT = { day: true, arena: true, bridge: true, power: true };
const FEAT_FROM = { day: 1, power: 2, arena: 3, bridge: 4 }; // first stage (0-based) that has each
function stageFeat(i) {
  return {
    day: i >= FEAT_FROM.day,
    power: i >= FEAT_FROM.power,
    arena: i >= FEAT_FROM.arena,
    bridge: i >= FEAT_FROM.bridge,
  };
}

// --- regions of the realm: every arena belongs to one
// prettier-ignore
const REGIONS = [
  { id: 'forest', name: 'Greenwood', themes: ['meadow', 'forest', 'farm', 'autumn', 'marsh'], col: '#6aa84f', dk: '#4f8a3e' },
  { id: 'desert', name: 'Sunscorch Desert', themes: ['canyon', 'badlands', 'desert'], col: '#e6c27a', dk: '#c9944a' },
  { id: 'ice', name: 'Frostreach', themes: ['snow', 'ice', 'cliffs'], col: '#dce9f2', dk: '#9fb8cc' },
  { id: 'stone', name: 'Stonecrown Peaks', themes: ['stone', 'royal', 'ruins', 'boneyard', 'storm', 'dusk'], col: '#9aa08e', dk: '#6a7062' },
  { id: 'lava', name: 'Ember Wastes', themes: ['volcano', 'forge', 'lava'], col: '#5a3a36', dk: '#ff7a2a' },
  { id: 'hollow', name: 'The Hollow', themes: ['eclipse'], col: '#3a3354', dk: '#c6a0ff' },
];
// The region an arena belongs to.
function regionOf(theme) {
  return REGIONS.find(r => r.themes.indexOf(theme) >= 0) || REGIONS[0];
}

// --- acts
// prettier-ignore
const ACTS = [
  { n: 1, title: 'Act I', name: 'The Realm', lines: ['Every spring, the champions of the realm gather for the Crown Trials.', 'Beat them all and you may stand before the King and ask a single boon.', 'You are a stable-hand from Lantern Keep with a borrowed deck and a very opinionated crow.'] },
  { n: 2, title: 'Act II', name: 'The Wildlands', lines: ['The King\'s crown was never one crown. It is seven shards, bound together by old sunlight.', 'Six were lost in the Wildlands long ago, and one by one they are waking up.', 'Queen Seraphine of Sunfall is hunting them. You need to reach them first.'] },
  { n: 3, title: 'Act III', name: 'The Eclipse', lines: ['Seraphine was right. The Crown was never a prize. It was a lock.', 'With the shards scattered, the Hollow King wakes beneath a black sun.', 'The champions you fought now march beside you. One last road into the dark.'] },
];
// prettier-ignore
const EPILOGUE = ['The seventh shard clicks into place and the sun comes back all at once.', 'The Hollow King\'s towers crumble into harmless ash and some very confused moths.', 'Seraphine reforges the Crown and, to everyone\'s surprise, hands it to you.', 'You hand it to Pell. Pell is wearing it now. Nobody has the heart to argue.', 'The Crown Trials return next spring. You are, of course, the champion to beat.'];

// --- cast: who can speak. stage: index of a STAGES entry to borrow the avatar from
// prettier-ignore
const CAST = {
  pell: { name: 'Pell', av: { kind: 'crow', coat: '#2e8c88' } },
  aurelian: { name: 'King Aurelian', stage: 9 },
  seraphine: { name: 'Queen Seraphine', stage: 19 },
  hollow: { name: 'The Hollow King', stage: 29 },
  wren: { name: 'Marksman Wren', stage: 3 }, hamm: { name: 'Sir Hamm', stage: 4 }, ysolde: { name: 'Frostmother Ysolde', stage: 7 }, ashka: { name: 'Pyre Lord Ashka', stage: 8 },
  kesh: { name: 'Huntress Kesh', stage: 10 }, lune: { name: 'Sister Lune', stage: 12 }, maren: { name: 'Abbess Maren', stage: 15 }, brask: { name: 'Captain Brask', stage: 13 },
};
// stages where a Sunfall shard is recovered (0-based)
const SHARDS = [9, 11, 13, 15, 17, 19, 29];

// --- dialogue per stage: pre (before battle), win, lose. 'foe' is the stage opponent. {you} is the player's name.
// prettier-ignore
const STORY = [
  { pre: [['pell', 'Psst. That\'s Pip. First trial. He has been practising on scarecrows.'], ['foe', 'I\'ll go easy on you! Mostly because I don\'t know how to go hard.'], ['pell', 'Play troops behind your towers, then push. Even I could do it, and I have wings.']], win: [['foe', 'You won! Can I keep the scarecrow?'], ['pell', 'One down. Grizzle is next. Hold your nose.']], lose: [['pell', 'Lost to Pip. We will never speak of this. Again?']] },
  { pre: [['foe', 'Shinies! Grizzle smells shinies on you!'], ['pell', 'He means your buttons. Keep your buttons, {you}.']], win: [['foe', 'Grizzle keeps one button. For luck.'], ['pell', 'He took a button. Fine. Onward.']], lose: [['foe', 'All the shinies! Hee!']] },
  { pre: [['pell', 'The Boneyard. Old Mortis guards it. He is grumpier lately.'], ['foe', 'The ground is restless, child. Something beneath it is... listening.'], ['pell', 'That is not ominous at all.']], win: [['foe', 'Go then. But if the graves start humming, run.'], ['pell', 'Humming graves. Noted. Ignored.']], lose: [['foe', 'Rattle... rest a while. The dead are patient.']] },
  { pre: [['foe', 'I can hit a moth at a hundred paces. Smaller target than your towers.'], ['pell', 'Longbows and riflemen. Bring something that hits from range too.']], win: [['foe', 'Good eye. Better than mine today.'], ['wren', 'If you reach the King, tell him his towers have been flickering. All of them.']], lose: [['foe', 'Steady hands win. Breathe, then try again.']] },
  { pre: [['foe', 'Welcome to the farm! Mind the boars, they are working.'], ['pell', 'Working at what?'], ['foe', 'Charging! At towers! Very good boys.']], win: [['foe', 'Ha! Hog roast is on me. Literally, the hogs are fine.'], ['pell', 'I liked him. Half the realm is behind us now.']], lose: [['foe', 'Back to the pen with you! Kindly.']] },
  { pre: [['foe', 'The air is my kingdom, little ground-walker.'], ['pell', 'She flies everything. Bring arrows, or anything that looks up.']], win: [['foe', 'The winds shifted for you. Remember that the wind is shifting for everyone.'], ['pell', 'Cryptic. I hate cryptic.']], lose: [['foe', 'Look up next time.']] },
  { pre: [['foe', 'I forge titans. What do you forge?'], ['pell', 'Excuses, mostly. Kidding! Be brave, {you}.']], win: [['foe', 'Hm. My forge fires have burned cold this month. Not my best titans.'], ['pell', 'Fires burning cold. Towers flickering. Graves humming. I\'m keeping a list.']], lose: [['foe', 'Back to the anvil, both of us.']] },
  { pre: [['foe', 'Patience. Everything freezes eventually.'], ['pell', 'Her frost is creeping south. Even the river at home had ice last week. In spring.']], win: [['foe', 'This frost is not mine, child. Something is stealing the warmth out of the world.'], ['pell', 'Add it to the list.']], lose: [['foe', 'Stay a while. Stay forever.']] },
  { pre: [['foe', 'Everything burns. Especially towers.'], ['pell', 'Last trial before the King. Don\'t get singed.']], win: [['foe', 'My flames sputter. Something is drinking the light.'], ['ashka', 'Ask the King what he is hiding beneath that crown.']], lose: [['foe', 'Ash to ash. Come back when you are fireproof.']] },
  { pre: [['aurelian', 'So. The stable-hand from Lantern Keep reaches my throne.'], ['aurelian', 'Beat me, and ask your boon. Lose, and muck my stables for a year.'], ['pell', 'Not the stables. Win, {you}.']], win: [['aurelian', 'Well fought. Your boon, then? No, let me guess. You want the truth.'], ['aurelian', 'This crown is a single shard of the Sunfall Crown. Seven shards, and I hold one. It is cracking.'], ['aurelian', 'The other six lie in the Wildlands. Queen Seraphine is gathering them. Find them before she does.'], ['pell', 'So we are going on an adventure. I packed snacks. For me.']], lose: [['aurelian', 'The stables await. Or try again, if you dare.']] },
  { pre: [['pell', 'The Wildlands. Shards wake up here and make the animals strange.'], ['foe', 'You hunt the glowing stone too? Then we hunt each other.']], win: [['foe', 'Take your stone. It kept howling at night anyway.'], ['pell', 'That makes two shards. The King\'s, and this one.']], lose: [['foe', 'The hunter becomes the hunted. Again.']] },
  { pre: [['foe', 'Welcome to the marsh! Shoes off, please. Actually, keep them on.'], ['pell', 'Brother Grub found a shard in the mud. He uses it as a nightlight.']], win: [['foe', 'Fine, take the nightlight. I\'ll sleep with the frogs.'], ['pell', 'Three shards. Seraphine\'s people were here yesterday. We are close behind her.']], lose: [['foe', 'Stay for soup! It\'s mud soup.']] },
  { pre: [['foe', 'The stars told me you would come.'], ['pell', 'Did they tell you we would win?'], ['foe', 'They laughed a bit.']], win: [['lune', 'The stars are going out, one by one. Seraphine knows why. Ask her before it\'s too late.'], ['pell', 'Four shards. And the stars are going out. Lovely.']], lose: [['foe', 'The stars are still laughing.']] },
  { pre: [['foe', 'Range, elevation, fire. You\'re well within all three.'], ['pell', 'Siege lobbers outrange everything. Get close, and they can\'t touch you.']], win: [['foe', 'Ceasefire! Take the shard. Seraphine offered me gold for it. Odd how badly she wants it.'], ['pell', 'Five. Seraphine wants them badly. So do we. That\'s a race.']], lose: [['foe', 'Bracket and fire. Recalibrate, champion.']] },
  { pre: [['foe', 'Ruk holds the log.'], ['foe', 'Rok holds the other end.'], ['pell', 'Ram crews. Something has to stand between that log and our towers.']], win: [['foe', 'Ruk is sad. Rok is also sad. Bridge is yours.'], ['pell', 'The road to Sunfall is open. Seraphine is waiting at the Citadel.']], lose: [['foe', 'BONK. Again tomorrow?']] },
  { pre: [['maren', 'Rest a moment, traveller. Then fight me properly.'], ['pell', 'She heals everything. Burst her troops down quickly, or not at all.']], win: [['maren', 'Seraphine came here weeks ago. She was not greedy, {you}. She was frightened.'], ['pell', 'Frightened. Of what? Six shards now. One left in the Wildlands.']], lose: [['maren', 'Let me mend that. Then try again.']] },
  { pre: [['foe', 'Rise, my darlings. Supper has arrived.'], ['pell', 'Skeletons every few seconds. Spells that hit wide will help.']], win: [['foe', 'Take your shiny pebble. The dark under the bog has been singing to it.'], ['pell', 'Singing to it. Like the graves back home. Mortis warned us.']], lose: [['foe', 'Cackle! Back to the cauldron with you.']] },
  { pre: [['foe', 'Breathe deep. It helps it spread.'], ['pell', 'He serves something. Look at his eyes, {you}. Same as the bog.']], win: [['foe', 'The Hollow will wake with or without the shards. It only needs them scattered.'], ['pell', '...Scattered? We have been gathering them. Oh no.']], lose: [['foe', 'Cough. Rot. Return.']] },
  { pre: [['foe', 'Every drop of sap is profit. Every shard is a fortune.'], ['pell', 'He bought a shard. He bought it. Win it back.']], win: [['foe', 'A loss on the quarterly report. Seraphine paid triple for the others, you know.'], ['pell', 'Seraphine has the rest. The Citadel. Now.']], lose: [['foe', 'Invest more. Try again.']] },
  { pre: [['seraphine', 'Stable-hand. You carry five shards that do not belong to you.'], ['seraphine', 'Give them to me, or take mine by force. Choose quickly. The sun is setting.'], ['pell', 'Everyone keeps saying that. Win, {you}.']], win: [['seraphine', 'Stop! Listen to me. The Crown was never a prize. It was a lock, and we have broken it.'], ['seraphine', 'Beneath Sunfall sleeps the Hollow King. Scattered shards wake him. I gathered them to forge the lock again.'], ['hollow', 'Too late, little queen.'], ['pell', 'Who said that? Why is the sun going out? {you}, why is the sun going OUT?']], lose: [['seraphine', 'You do not understand what is coming. Try again, before it arrives.']] },
  { pre: [['seraphine', 'The Hollow King took the last shard, and the sun with it. His wardens hold the Eclipse Gate.'], ['seraphine', 'I will ride with you, {you}. So will the others. Everyone you fought.'], ['pell', 'Group trip! Bring torches.']], win: [['seraphine', 'The gate is open. Beyond it, the Hollow takes what it touches.'], ['pell', 'Even old friends, I bet. I hate that I bet that.']], lose: [['pell', 'The gate held. Catch your breath. Try again.']] },
  { pre: [['foe', 'Child. You came back. The humming is so beautiful now.'], ['pell', 'Mortis! Oh, Mortis. The Hollow got him.'], ['seraphine', 'Defeat him and the hold may break. Be kind. Be quick.']], win: [['foe', '...The humming stopped. Thank you, child. Go. I will guard the graves.'], ['pell', 'He is himself again. So it can be undone.']], lose: [['foe', 'Stay. Listen to the song.']] },
  { pre: [['foe', 'We are Sable and Shade. We swore an oath to the old crown.'], ['seraphine', 'Then help us remake it!'], ['foe', 'Our oath is to the crown, not its children. Prove you are worthy of it.']], win: [['foe', 'Worthy. Our blades are yours, heir of Lantern Keep.'], ['pell', 'Heir? Heir to WHAT? Nobody tells me anything.']], lose: [['foe', 'Not yet worthy. Rise and try again.']] },
  { pre: [['foe', 'All my children fly toward the last light. So will you.'], ['pell', 'Duskwings, whelps, gargoyles. Anything that hits air, bring it.'], ['lune', 'I read her stars, {you}. She is lonely. That\'s all the Hollow needs.']], win: [['foe', 'Oh. Your light is warm. Go on. My children will light your way.'], ['pell', 'Moths are following us now. They like Seraphine\'s hair.']], lose: [['foe', 'Flutter, flutter, into the dark.']] },
  { pre: [['foe', 'The storm takes from both of us. I can spare a tower.'], ['pell', 'Lightning strikes the field every few seconds. Don\'t clump up.'], ['wren', 'I\'ll watch the ridges. Go.']], win: [['foe', 'The pass is yours. The storm was never mine to command.'], ['pell', 'Damp. I am extremely damp.']], lose: [['foe', 'The thunder decides. Not you.']] },
  { pre: [['foe', 'Sing with us. Softly. Forever.'], ['ysolde', 'They took my frost and made it a song. Silence them, {you}.']], win: [['ysolde', 'The cold is mine again. And it will not be used against the living.'], ['pell', 'Two thirds of the way. My feathers have icicles.']], lose: [['foe', 'Hush now.']] },
  { pre: [['foe', 'I announce the end of things.'], ['ashka', 'He stole my fire to light his forge. Let\'s take it back.'], ['pell', 'He gets mana faster than us here. Be efficient.']], win: [['foe', 'The herald... falls silent.'], ['ashka', 'My flames burn true again. I\'ll light the road to the throne.']], lose: [['foe', 'Hear the end. Again.']] },
  { pre: [['foe', 'Aurelian kept the throne warm for me.'], ['aurelian', 'Get off my chair, Umber.'], ['pell', 'Royalty. Everyone shouting about chairs.']], win: [['aurelian', 'Thank you, {you}. The throne is a chair. The crown is a duty. Go finish it.'], ['pell', 'Only the bridge and the King remain.']], lose: [['foe', 'Kneel to the new throne.']] },
  { pre: [['foe', 'Only one of us crosses this bridge.'], ['seraphine', 'Storms and his mana both. This is his best knight.'], ['pell', 'We have come so far. Don\'t look down. Seriously, the bridge is very high.']], win: [['foe', 'Cross, then. He is waiting. He has always been waiting.'], ['pell', 'Last fight, {you}. Whatever happens, you were a terrible stable-hand and a great champion.']], lose: [['foe', 'The bridge stands. You do not.']] },
  { pre: [['hollow', 'Seven shards. One crown. No sun.'], ['seraphine', 'Everyone is here, {you}. Every champion you beat is holding his armies back. Just reach the throne.'], ['hollow', 'My keep is stronger, my mana deeper, and my storm never stops. And yet you came.'], ['pell', 'Seraphine\'s light gives you seven mana to start. Make it count.']], win: [['hollow', 'The light... how... is there so much of it?'], ['seraphine', 'The seventh shard! Quickly, together!'], ['pell', 'Did we just win? We won. We WON!']], lose: [['hollow', 'Rest in the dark, little champion. Then come back. I enjoy this.']] },
];
