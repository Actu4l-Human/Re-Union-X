// I-493: points of the enemies of the rebuilt High Score Challenge maps (hsc-score.js)
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path');
const h = require('./hsc-score');

const row = (enemyId, score, more = {}) => ({ enemyId, name: `E${enemyId}`, validGrowth: 2, baseLv: [1, 101, 0], hp: [10, 1010, 0], score, ...more });
const enemies = [row(1, [100, 200, 0]), row(2, [1000, 1000, 0]), row(10003, [50, -50, 0]), row(170910114, [500, 500, 0])];
const m = (enemyId, n, level) => ({ enemyId, n, ...(level ? { level } : {}) });
const mapOf = (stageId) => { // a start area, two branches, the target area; `enemies` shares the members of the areas as make-events.js does
  const a = [m(1, 2)], b = [m(1, 1, 51)], c = [m(2, 3)], d = [m(1, 1, 101)];
  return { stageId, level: 1, targetId: 10003, enemies: [a, b, c, d], areas: [{ enemies: [a], next: [1, 2] }, { enemies: [b], next: [3] }, { enemies: [c] }, { enemies: [d] }] };
};
const entry = (stageId, score) => ({ quests: [{ stageId }], hsc: { milestones: [{ score: 10 }, { score }] } });

// levels between two knots, a curve that goes below 0
assert.strictEqual(h.scoreAt(enemies[0], 51), 150);
assert.strictEqual(h.scoreAt(enemies[2], 101), 0);
// best path: 200 + 3,000 (the richer branch) + 200 + target 50
const rowOf = (id) => enemies.find((e) => e.enemyId === id);
assert.strictEqual(h.bestPath(mapOf(4003900), rowOf), 3450);

// a challenge worth too little gets its own rows; another keeps the base ones; a quest with no prizes is never touched
const maps = [mapOf(4003900), mapOf(4003901), mapOf(4003902)];
const out = h.apply(maps, [entry(4003900, 69000), entry(4003901, 7000)], enemies);
const all = new Map([...enemies, ...out.rows].map((e) => [e.enemyId, e]));
assert.ok(Math.abs(h.bestPath(maps[0], (id) => all.get(id)) * h.FULL_BONUS / 69000 - 1) < 0.01, 'a full clear with +65% reaches the top prize');
const own = all.get(maps[0].areas[0].enemies[0][0].enemyId);
assert.deepStrictEqual([own.enemyId, own.name, own.hp, own.baseLv], [1390000001, 'E1', [10, 1010, 0], [1, 101, 0]], 'only the points change');
assert.ok(own.score[0] > 1000 && all.get(maps[0].targetId).score[1] === 0);
assert.deepStrictEqual(maps[1], mapOf(4003901));
assert.deepStrictEqual(maps[2], mapOf(4003902));
assert.deepStrictEqual(enemies[0].score, [100, 200, 0], 'the base row stays');
// a second run gives the same result
const again = h.apply(maps, [entry(4003900, 69000), entry(4003901, 7000)], [...enemies, ...out.rows]);
assert.deepStrictEqual(again.rows, out.rows);

// the copy of an original map: ids through enemySwaps, long ids by their last five digits
const items = [{ stageId: 4003816, enemies: [m(1, 1), m(1, 4), m(170910114, 1)], targets: [170910114] }];
const imp = h.apply([], [entry(4003816, 3300)], enemies, { items, full: { 4003816: 1000 } });
assert.deepStrictEqual(items[0].enemySwaps, [{ from: 1, to: 1381600001 }, { from: 170910114, to: 1381610114 }]);
assert.deepStrictEqual(items[0].targets, [1381610114]);
assert.deepStrictEqual(imp.rows.map((r) => r.score), [[200, 400, 0], [1000, 1000, 0]]);
assert.throws(() => h.apply([], [entry(4003816, 3300)], [...enemies, row(10114, [1, 1, 0])], { items: [{ stageId: 4003816, enemies: [m(170910114, 1), m(10114, 1)], targets: [] }], full: { 4003816: 1000 } }), /share the id/);

// the served data: no rebuilt challenge is worth less than MIN_SHARE of its top prize
const data = (p) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, p), 'utf8')); } catch { return null; } };
const gen = data('game_data/event_gen_maps.json'), ev = data('game_data/events.json'), en = data('master_data/enemy.json');
if (gen && ev && en) {
  const rows = new Map(en.map((e) => [e.enemyId, e])), byStage = new Map(gen.map((g) => [g.stageId, g]));
  let n = 0;
  for (const e of ev.entries.filter((x) => x.available && x.hsc && x.hsc.milestones.length)) for (const q of e.quests) {
    const map = byStage.get(q.stageId);
    if (!map) continue;
    const share = h.bestPath(map, (id) => rows.get(id)) / Math.max(...e.hsc.milestones.map((x) => x.score));
    assert.ok(share >= h.MIN_SHARE, `${e.censusId} quest ${q.stageId}: a full clear is worth ${share.toFixed(2)} of the top prize`);
    n++;
  }
  assert.ok(n >= 25, `${n} challenges`);
}
console.log('test-hsc-score: OK');
