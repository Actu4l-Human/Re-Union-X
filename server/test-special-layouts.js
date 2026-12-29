// I-505: the ★-5★ Evolve Medals quests have the rooms, teams and treasures of their khuxwiki pages (special_layouts.json), and drop
// as many Medals as before: the one-room map put three teams of copies of the target next to each other.
'use strict';
const assert = require('assert');
const { layoutEntry } = require('./make-special');
const layouts = require('./special_layouts.json').quests;
const ids = { 'Poison Apple': 93, 'High Wizard': 111, Wizard: 11, 'Prize Egg': 1006 };
const base = (name) => ids[name] || 5000 + name.length;
const x = (name, enemyId) => ({ name, enemyId, n: 1, reward: 970048 });
const map = { stageId: 970570, world: 1, name: '4★ Evolve Medals', room: 'Rooftop', target: 'Poison Apple', targetId: 10093, targetReward: 970048, level: 45,
  enemies: [[x('Poison Apple', 93), x('Prize Egg', 1006)], [x('Poison Apple', 93), x('High Wizard', 111)]], treasures: [], rooms: 1 };
const row = { submissionId: [10093, 0, 111], submissionIdType: [1, 0, 1], submissionRequire: [12, 3, 4], submissionNum: [1, 20, 1], validSubmission: 3 };
const m = layoutEntry(map, layouts[970570], row, base);
assert.deepStrictEqual(m.areas.map((a) => [a.room, a.roomCodes[0], a.enemies.length, a.chests]),
  [['Rooftop', 'DB_0003_00_00', 5, 2], ['Attic', 'DB_0002_00_00', 3, 2], ['Moogle Shop', 'DB_0001_00_00', 4, 1]]);
assert.strictEqual(m.targetArea, 2);
const all = m.areas.flatMap((a) => a.enemies.flat());
assert.strictEqual(all.length, 24, 'enemies besides the target');
assert.ok(!all.some((e) => e.enemyId === 93), 'no copies of the target');
const hw = m.areas[1].enemies.find((g) => g.some((e) => e.enemyId === 111));
assert.strictEqual(hw.length, 1, 'the High Wizard stands alone, as on the page');
assert.strictEqual(all.filter((e) => e.reward > 1).length, 4, 'as many drops as the one-room map');
for (const a of m.areas) for (const i of a.chance || []) assert.ok(a.enemies[i].every((e) => e.reward === 1), 'a chance team carries no Medal');
assert.throws(() => layoutEntry(map, layouts[970570], { ...row, submissionId: [10093, 0, 777] }, base), /objective enemy 777/);
assert.throws(() => layoutEntry(map, layouts[970570], { ...row, submissionNum: [1, 99, 1] }, base), /99 enemies asked/);
assert.throws(() => layoutEntry({ ...map, target: 'Invisible' }, layouts[970570], row, base), /target/);
// every layout: one target, in the last room; every room has a code
for (const [id, q] of Object.entries(layouts)) {
  const t = q.areas.flatMap((a, k) => a.groups.filter((g) => g.target).map(() => k));
  assert.deepStrictEqual(t, [q.areas.length - 1], id);
  assert.ok(q.areas.every((a) => /^[A-Z]{2}_\d{4}_\d{2}_\d{2}$/.test(a.code)), id);
}
console.log(`test-special-layouts: OK (${Object.keys(layouts).length} quests)`);
