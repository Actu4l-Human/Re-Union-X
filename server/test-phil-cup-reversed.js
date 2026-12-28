// I-527: The Phil Cup! (15-26 December 2017, notice 35137) and Reversed Medal Proud Mode Style Quests! (29 January - 4 February 2018,
// notice 36373), from their original quest rows and maps.
//   node server/test-phil-cup-reversed.js      (needs the regenerated game_data / master_data; skipped without them)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');

const read = (d, f) => { const p = path.join(__dirname, d, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };
const index = read('game_data', 'events.json'), stages = read('master_data', 'stage.json'), maps = read('game_data', 'event_maps.json'), enemies = read('master_data', 'enemy.json');
if (!index || !stages || !maps || !enemies) { console.log('test-phil-cup-reversed: no regenerated data, skipped'); process.exit(0); }
const byId = new Map(stages.map((s) => [s.stageId, s])), mapOf = new Map(maps.map((m) => [m.stageId, m])), foe = new Map(enemies.map((e) => [e.enemyId, e]));

function check(census, start, notice, n, pattern, require6) {
  const e = index.entries.find((x) => x.censusId === census);
  assert.ok(e && e.available, `${census} is served`);
  assert.deepStrictEqual([e.start.slice(0, 10), e.noticeIds, e.quests.length], [start, [notice], n]);
  for (const q of e.quests) {
    assert.ok(q.served && q.ap === 5 && pattern.test(q.name), q.name);
    const s = byId.get(q.stageId), m = mapOf.get(q.stageId);
    assert.ok(s && m && m.enemies.length, `stage row and map of ${q.name}`);
    for (const x of m.enemies) assert.ok(foe.has(x.enemyId), `${q.name}: enemy ${x.enemyId}`);
    assert.strictEqual(s.hardmodeRequire, require6, `restriction of ${q.name}`);
  }
  return e;
}
// Phil Cup: Medals with a Special Attack Bonus value of 4 or less, no continues
const cup = check('EV-1542', '2017-12-15', 35137, 15, /^No Continues: Phil Cup Round \d+\/15$/, 6);
assert.ok(cup.quests.every((q) => byId.get(q.stageId).disableContinue === 1), 'no continues');
// Round 15: Blitz Spear, not the Flutterings of the later map (khuxwiki and the footage of the run)
const last = mapOf.get(cup.quests[14].stageId).enemies;
assert.ok(last.some((x) => x.enemyId === 11523) && !last.some((x) => x.enemyId === 11527));
assert.ok(last.every((x) => x.level === 650), 'LV 650');
// Reversed Medals only, a fixed Keyblade per quest
const rev = check('EV-1543', '2018-01-29', 36373, 10, /^Reversed Medal Challenge #\d+$/, 3);
assert.strictEqual(new Set(rev.quests.map((q) => q.name)).size, 10);
console.log('test-phil-cup-reversed: OK');
