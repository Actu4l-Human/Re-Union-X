// I-524: trait slots of the 2021 worldwide medal table (trait-slots-2021.js)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const t = require('./trait-slots-2021');

const row = (medalId, name, rare, attribute, maxAttack, shuffleskillSlot) => ({ medalId, name, rare, attribute, maxAttack, shuffleskillSlot });
const donor = [row(1, 'HD Ava [EX+]', 7, 3, 100, 5), row(2, 'Xion [EX+]', 7, 1, 100, 3), row(3, 'Xion [EX+]', 7, 1, 120, 5), row(4, 'HD Xion', 7, 1, 100, 2), row(5, 'Trait Medal #1', 6, 1, 1, 3)];
const ours = [row(11, 'HD Ava [EX+]', 7, 3, 999, 3), row(12, 'Xion [EX+]', 7, 1, 100, 3), row(13, 'Xion [EX+]', 7, 1, 120, 3), row(14, 'Xion [EX+]', 7, 1, 130, 3),
  row(15, 'HD Xion', 7, 1, 100, 3), row(16, 'Trait Medal #1', 6, 1, 1, 0), row(17, 'HD Ava [EX+]', 6, 3, 100, 3)];
const rep = t.applySlots(ours, donor);
assert.deepStrictEqual(ours.map((r) => r.shuffleskillSlot), [5, 3, 5, 3, 3, 0, 3], 'one value by name, a boosted copy by its strength, an unknown one kept, never fewer, never on a Medal without slots');
assert.deepStrictEqual([rep.raised, rep.fewer.map((r) => r.medalId)], [2, [15]]);
assert.strictEqual(t.applySlots(ours, donor).raised, 0, 'a second run changes nothing');

// the served table
const file = path.join(process.env.KHUX_MASTER_DIR || path.join(__dirname, 'master_data'), 'medal.json');
const table = t.readDonor();
if (fs.existsSync(file) && table) {
  const medals = JSON.parse(fs.readFileSync(file, 'utf8')), byId = new Map(medals.map((m) => [m.medalId, m.shuffleskillSlot]));
  assert.strictEqual(t.applySlots(medals, table).raised, 0, 'every Medal has at least the slots of the 2021 table');
  // HD Ava, Ira, Invi [EX+] 5; Xion [EX+] 3, its copies +1000 3 and +2000 5 (text of the original Deal: «5 Trait Slots»)
  assert.deepStrictEqual([301590, 301593, 311595, 301526, 2301526, 3301526].map((id) => byId.get(id)), [5, 5, 5, 3, 3, 5]);
}
console.log('test-trait-slots: OK');

// I-532: a Scrooge (a skill Medal, type 2) has no trait slot and no Special Trait slot in the 2021 table; battle Medals never go down
{
  const row = (o) => ({ name: 'Scrooge', rare: 5, attribute: 0, type: 2, maxAttack: 0, shuffleskillSlot: 1, spShuffleskillSlot: 1, ...o });
  const ours = [row({}), row({ name: 'Kairi', type: 1 }), row({ name: 'Sir Kyroo', type: 10 })];
  const donor = [row({ shuffleskillSlot: 0, spShuffleskillSlot: 0 }), row({ name: 'Kairi', type: 1, shuffleskillSlot: 0, spShuffleskillSlot: 0 }), row({ name: 'Sir Kyroo', type: 10 })];
  const rep = t.applySlots(ours, donor);
  require('assert').deepStrictEqual(ours.map((m) => [m.shuffleskillSlot, m.spShuffleskillSlot]), [[0, 0], [1, 1], [1, 1]]);
  require('assert').strictEqual(rep.emptied, 1);
  console.log('test-trait-slots: Scrooge without slots OK');
}
