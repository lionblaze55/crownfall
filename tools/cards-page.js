// Writes the tables in docs/ (cards, twists, perks, bosses) from src/data.js. Run it after changing any of them:
//   node tools/cards-page.js
const fs = require('fs'),
  path = require('path');
const { ROOT, load } = require('../test/lib.js');
const { CARDS, STAGES, UNITS, WHEN, ARENA_FX, POWERS, PERKS, BOSSES, REGIONS } = load();
const TARGET = { g: 'ground', ag: 'air and ground', b: 'buildings' };

const from = id => {
  const stage = STAGES.findIndex(s => s.reward.includes(id));
  return stage < 0 ? 'the start' : `stage ${stage + 1}`;
};
const table = (type, head, row) => {
  const cards = Object.entries(CARDS).filter(([, d]) => d.type === type);
  cards.sort((a, b) => a[1].cost - b[1].cost || a[1].n.localeCompare(b[1].n));
  const lines = [head, head.map(() => '---'), ...cards.map(([id, d]) => row(d, id))];
  return lines.map(l => `| ${l.join(' | ')} |`).join('\n');
};
const each = d => (d.count > 1 ? ` ×${d.count}` : '');
const tables = {
  troops: table('troop', ['Card', 'Mana', 'Health', 'Damage', 'Hits', 'You get it from', 'What it does'], (d, id) => [
    `**${d.n}**`,
    d.cost,
    d.hp + each(d),
    d.dmg + each(d),
    TARGET[d.tg],
    from(id),
    d.d,
  ]),
  buildings: table('building', ['Card', 'Mana', 'Health', 'Lasts', 'You get it from', 'What it does'], (d, id) => [
    `**${d.n}**`,
    d.cost,
    d.hp,
    d.life + ' s',
    from(id),
    d.d,
  ]),
  spells: table('spell', ['Card', 'Mana', 'Damage', 'Radius', 'You get it from', 'What it does'], (d, id) => [
    `**${d.n}**`,
    d.cost,
    d.dmg ? d.dmg + (d.waves > 1 ? ` ×${d.waves}` : '') : d.heal ? `heals ${d.heal} ×${d.waves}` : '-',
    d.rad ? d.rad + ' tiles' : '-',
    from(id),
    d.d,
  ]),
};
const rows = (head, list) => [head, head.map(() => '---'), ...list].map(l => `| ${l.join(' | ')} |`).join('\n');
const listOf = (what, o) =>
  rows(
    [what, 'What it does'],
    Object.values(o).map(x => [`**${x.n}**`, x.d]),
  );
const REGION_NAME = id => REGIONS.find(r => r.id === id).name;
const pages = {
  'Cards.md': {
    ...tables,
    night: rows(
      ['Card', 'Change'],
      Object.keys(WHEN)
        .filter(id => CARDS[id])
        .map(id => [`**${CARDS[id].n}**`, WHEN[id].d]),
    ),
  },
  'How-to-play.md': {
    arenas: rows(
      ['Region', 'Effect', 'What it does'],
      Object.entries(ARENA_FX).map(([id, x]) => [REGION_NAME(id), `**${x.n}**`, x.d]),
    ),
    powers: listOf('Power', POWERS),
  },
  'Game-modes.md': {
    perks: rows(
      ['Perk', 'What it does', 'How often'],
      Object.values(PERKS).map(x => [`**${x.n}**`, x.d, x.max === 1 ? 'once' : `up to ${x.max} times`]),
    ),
    bosses: rows(
      ['Boss', 'Health', 'What to expect'],
      Object.entries(BOSSES).map(([id, b]) => [`**${UNITS[id].n}**`, UNITS[id].hp, b.d]),
    ),
  },
};
for (const [name, parts] of Object.entries(pages)) {
  const file = path.join(ROOT, 'docs', name);
  let page = fs.readFileSync(file, 'utf8');
  for (const [part, text] of Object.entries(parts))
    page = page.replace(new RegExp(`(<!-- ${part} -->\n)[\\s\\S]*?(<!-- end -->)`), (_, a, b) => `${a}\n${text}\n\n${b}`);
  fs.writeFileSync(file, page);
  console.log('updated docs/' + name);
}
