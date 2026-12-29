// I-526: the Coliseum Challenge of 3-9 October 2016 (notice 21482): 50 One-on-One quests on their original maps.
//   node server/test-coliseum-challenge-2016.js      (needs the regenerated game_data / master_data; skipped without them)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');

const read = (d, f) => { const p = path.join(__dirname, d, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const index = read('game_data', 'events.json'), stages = read('master_data', 'stage.json'), maps = read('game_data', 'event_maps.json');
if (!index || !stages || !maps) { console.log('test-coliseum-challenge-2016: no regenerated data, skipped'); process.exit(0); }

const e = index.entries.find((x) => x.censusId === 'EV-1541');
assert.ok(e && e.available, 'the event is served');
assert.deepStrictEqual([e.start.slice(0, 10), e.noticeIds, e.quests.length], ['2016-10-03', [21482], 50]);
assert.ok(e.quests.every((q) => q.served && q.ap === 5), 'every quest is served, 5 AP');
assert.deepStrictEqual(['★:', '★★:', '★★★:'].map((s) => e.quests.filter((q) => q.name.startsWith(`One-on-One ${s}`)).length), [10, 25, 15]);
const byId = new Map(stages.map((s) => [s.stageId, s])), mapOf = new Map(maps.map((m) => [m.stageId, m]));
const gems = [], jewels = [];
for (const q of e.quests) {
  const s = byId.get(q.stageId), m = mapOf.get(q.stageId);
  assert.ok(s, `stage row of ${q.name}`);
  assert.deepStrictEqual([m.enemies.length, m.enemies[0].n, m.enemies[0].level], [1, 1, q.level], q.name);
  for (let k = 0; k < 3; k++) {
    if (s.submissionRewardType[k] === 5) gems.push([q.name, s.submissionItemId[k], s.submissionItemNum[k]]);
    if (s.submissionRewardType[k] === 2) jewels.push(s.submissionItemNum[k]);
  }
}
assert.deepStrictEqual(gems.sort((a, b) => a[1] - b[1]), [['One-on-One ★★: Round 25/25', 48, 1], ['One-on-One ★★★: Round 15/15', 49, 1], ['One-on-One ★: Round 10/10', 50, 1]]);
assert.deepStrictEqual(jewels, Array(10).fill(100));
console.log('test-coliseum-challenge-2016: OK');
