// Writes the tables in docs/Cards.md from src/data.js. Run it after changing a card:
//   node tools/cards-page.js
const fs = require('fs'),
  path = require('path');
const { ROOT, load } = require('../test/lib.js');
const { CARDS, STAGES } = load();
const file = path.join(ROOT, 'docs', 'Cards.md');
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
let page = fs.readFileSync(file, 'utf8');
for (const [name, text] of Object.entries(tables))
  page = page.replace(new RegExp(`(<!-- ${name} -->\n)[\\s\\S]*?(\n<!-- end -->)`), (_, a, b) => `${a}\n${text}\n${b}`);
fs.writeFileSync(file, page);
console.log('updated docs/Cards.md');
