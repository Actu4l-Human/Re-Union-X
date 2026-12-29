// I-528: attach points of the Spirit parts from the 2021 worldwide table (pet-offsets-2021.js)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const t = require('./pet-offsets-2021');

assert.deepStrictEqual(t.offsetRows([{ petPartsId: 9 }, { petPartsId: 7 }, { petPartsId: 10308044 }], [{ petPartsId: 7 }, { petPartsId: 8 }, { petPartsId: 9 }]),
  [{ petPartsId: 7 }, { petPartsId: 9 }], 'only the parts served, in order');

const dir = process.env.KHUX_MASTER_DIR || path.join(__dirname, 'master_data');
const read = (n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
if (fs.existsSync(path.join(dir, 'petPartsOffset.json')) && t.readDonor()) {
  const rows = read('petPartsOffset.json'), by = new Map(rows.map((r) => [r.petPartsId, r]));
  assert.strictEqual(by.size, rows.length, 'one row per part');
  // every head, legs and body from series 019 on has its row
  const need = read('petParts.json').filter((p) => [4, 6, 8].includes(p.partsType) && p.petPartsId % 1000 > 18 && p.petPartsId < 400000);
  assert.deepStrictEqual(need.filter((p) => !by.has(p.petPartsId)).map((p) => p.petPartsId), []);
  const w = by.get(308093); // Brown Weaselstar Body: the back legs and the tail at the end of the long body
  assert.deepStrictEqual([w.bodyLeftFrontLegX, w.bodyLeftBackLegX, w.bodyRightBackLegX, w.bodyTailX, w.bodyShadowScale], [0, 120000, 127000, 128000, 13000]);
  assert.strictEqual(by.get(306093).baseY, 25000);
}
console.log('test-pet-offsets: OK');
