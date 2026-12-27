// node server/test-medal-boost-cap.js  (I-489: limits of the Boost Medals from the original table; the served master has them)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { patch } = require('./medal-boost-cap');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khux-cap-'));
const row = (medalId, name, rare, cap, type = 1) => ({ medalId, name, rare, type, addMaxAttack: cap, addMaxDefense: cap });
const caps = () => JSON.parse(fs.readFileSync(path.join(dir, 'medal.json'), 'utf8')).map((r) => r.addMaxAttack);
const log = console.log;
try {
  console.log = console.warn = () => {};
  const donor = path.join(dir, 'donor.json');
  fs.writeFileSync(donor, JSON.stringify([row(7, 'SN++ - Terra', 7, 5000), row(8, 'Prime - Olaf', 7, 2000), row(9, 'Prime - Olaf', 6, 1000)]));
  const mine = [row(1, 'SN++ - Terra', 7, 1000), row(5000001, 'SN++ - Terra', 7, 1000), row(2, 'Prime - Olaf', 7, 1000), row(3, 'Prime - Olaf', 6, 1000),
    row(4, 'Unknown', 7, 1000), row(5, 'SN++ - Terra', 7, 0, 4)];
  fs.writeFileSync(path.join(dir, 'medal.json'), JSON.stringify(mine));
  assert.equal(patch(dir, path.join(dir, 'none.json')).changed, 0, 'no original table: nothing changes');
  const out = patch(dir, donor);
  assert.deepEqual(caps(), [5000, 5000, 2000, 1000, 1000, 0]);
  assert.deepEqual([out.changed, out.unknown.length], [3, 1]);
  assert.equal(patch(dir, donor).changed, 0, 'idempotent');
  fs.writeFileSync(donor, JSON.stringify([row(7, 'SN++ - Terra', 7, 5000), row(8, 'SN++ - Terra', 7, 3000)]));
  assert.throws(() => patch(dir, donor), /two limits/);
} finally { console.log = log; fs.rmSync(dir, { recursive: true, force: true }); }

const master = path.join(process.argv[2] || path.join(__dirname, 'master_data'), 'medal.json');
if (fs.existsSync(master)) {
  const M = JSON.parse(fs.readFileSync(master, 'utf8')).filter((r) => r.type === 1 && r.rare === 7);
  const seen = (re) => [...new Set(M.filter((r) => re.test(r.name)).map((r) => r.addMaxAttack))].sort();
  assert.deepEqual(seen(/^SN\+\+ - /), [5000]);
  assert.deepEqual(seen(/^(SN|Supernova)\+ - /), [3000]);
  assert.deepEqual(seen(/^(SN|Supernova) - /), [1000, 3000]);
  assert.deepEqual(seen(/^Prime - /), [2000]);
}
console.log('OK test-medal-boost-cap');
