// I-506: gauge cost and variable power of the special attacks after version 2.3.1 (burst-original-fix.js), in the module and in the
// local master when there is one.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { originalFix, GAUGE, ROWS } = require('./burst-original-fix');
const rows = [{ burstId: 10476, gauge: 3 }, { burstId: 10496, gauge: 2, sp1: 13000 }, { burstId: 1, gauge: 3 }];
assert.deepStrictEqual(originalFix(rows), [10476, 10496]);
assert.deepStrictEqual([rows[0].gauge, rows[1].gauge, rows[1].sp1, rows[2].gauge], [0, 2, 18000, 3]);
assert.deepStrictEqual(originalFix(rows), [], 'a second run changes nothing');
const ids = Object.values(GAUGE).flat();
assert.strictEqual(new Set(ids).size, ids.length);
const file = path.join(__dirname, 'master_data', 'burst.json');
if (fs.existsSync(file)) {
  const live = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok([...ids, ...Object.keys(ROWS).map(Number)].every((id) => live.some((b) => b.burstId === id)), 'every row in the master');
  assert.deepStrictEqual(originalFix(live), [], 'master_data/burst.json: run node server/burst-original-fix.js');
}
console.log('test-burst-original-fix: OK');
