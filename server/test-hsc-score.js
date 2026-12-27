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
const entry = (stageId, score, border, rates = [2000, 1500, 1000, 1000, 1000, 500]) => ({ quests: [{ stageId }],
  hsc: { milestones: [{ score: 10 }, { score }], thresholds: border ? [{ score: 5 }, { score: border }] : [], bonusMedals: rates.map((rate) => ({ rate })) } });

// levels between two knots, a curve that goes below 0
assert.strictEqual(h.scoreAt(enemies[0], 51), 150);
assert.strictEqual(h.scoreAt(enemies[2], 101), 0);
// best path: 200 + 3,000 (the richer branch) + 200 + target 50
const rowOf = (id) => enemies.find((e) => e.enemyId === id);
assert.strictEqual(h.bestPath(mapOf(4003900), rowOf), 3450);
// the doors of the rooms rule when the map places them: two one-way arms (0 -> 1 or 2 -> 3), and a way back from the last room counts only when it leads to the start
{
  const room = (n, ...to) => ({ enemies: n ? [[{ enemyId: 1, n, level: 1 }]] : [], layout: { doors: to.map((t) => ({ to: t })) } });
  assert.strictEqual(h.bestPath({ level: 1, areas: [room(0, 1, 2), room(1, 3), room(5, 3), room(0, 2)] }, rowOf), 500);
  assert.strictEqual(h.bestPath({ level: 1, areas: [room(0, 1, 2), room(1, 0), room(5, 0, 3), room(0, 2)] }, rowOf), 600, 'two way doors: every room');
  assert.strictEqual(h.bestPath({ level: 1, areas: [room(0, 1, 2), room(1, 3), room(5, 3), room(0, 0)] }, rowOf), 600, 'back to the start: every arm');
}

// a challenge worth too little gets its own rows; another keeps the base ones; a quest with no prizes is never touched
const maps = [mapOf(4003900), mapOf(4003901), mapOf(4003902)];
const out = h.apply(maps, [entry(4003900, 60000, 69000), entry(4003901, 4000)], enemies);
const all = new Map([...enemies, ...out.rows].map((e) => [e.enemyId, e]));
assert.strictEqual(h.bonusOf(entry(1, 10)), 1.65, 'the five best bonus medals, each one once');
assert.strictEqual(h.goalOf(entry(1, 60000, 69000)), 69000, 'the highest of the point prizes and of the rank borders');
assert.ok(Math.abs(h.bestPath(maps[0], (id) => all.get(id)) * 1.65 / h.MARGIN / 69000 - 1) < 0.01, 'a full clear with the five bonus medals is worth the top prize and the margin');
const own = all.get(maps[0].areas[0].enemies[0][0].enemyId);
assert.deepStrictEqual([own.enemyId, own.name, own.hp, own.baseLv], [1390000001, 'E1', [10, 1010, 0], [1, 101, 0]], 'only the points change');
assert.ok(own.score[0] > 1000 && all.get(maps[0].targetId).score[1] === 0);
assert.deepStrictEqual(maps[1], mapOf(4003901));
assert.deepStrictEqual(maps[2], mapOf(4003902));
assert.deepStrictEqual(enemies[0].score, [100, 200, 0], 'the base row stays');
// a second run gives the same result
const again = h.apply(maps, [entry(4003900, 60000, 69000), entry(4003901, 4000)], [...enemies, ...out.rows]);
assert.deepStrictEqual(again.rows, out.rows);

// the copy of an original map: ids through enemySwaps, long ids by their last five digits
const items = [{ stageId: 4003816, enemies: [m(1, 1), m(1, 4), m(170910114, 1)], targets: [170910114] }];
const imp = h.apply([], [entry(4003816, 2750)], enemies, { items, full: { 4003816: 1000 } });
assert.deepStrictEqual(items[0].enemySwaps, [{ from: 1, to: 1381600001 }, { from: 170910114, to: 1381610114 }]);
assert.deepStrictEqual(items[0].targets, [1381610114]);
assert.deepStrictEqual(imp.rows.map((r) => r.score), [[200, 400, 0], [1000, 1000, 0]]);
const two = [{ stageId: 4003816, enemies: [m(170910114, 1), m(10114, 1), m(170910114, 1)], targets: [10114] }];
const twoOut = h.apply([], [entry(4003816, 2750)], [...enemies, row(10114, [1, 1, 0])], { items: two, full: { 4003816: 1000 } });
assert.deepStrictEqual(two[0].enemySwaps, [{ from: 170910114, to: 1381610114 }, { from: 10114, to: 1381699999 }], 'two rows with the same last digits');
assert.deepStrictEqual([two[0].targets, twoOut.rows.map((r) => r.score[0])], [[1381699999], [1000, 2]]);

// the served data: every High Score quest (generated, or the copy of an original map) reaches its top prize and its top rank border
// with its five best bonus medals, and squads to spare
const data = (p) => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, p), 'utf8')); } catch { return null; } };
const gen = data('game_data/event_gen_maps.json'), ev = data('game_data/events.json'), en = data('master_data/enemy.json'), maps2 = data('game_data/event_maps.json');
if (gen && ev && en && maps2) {
  const full = data('event_config.json').hscImportedFull;
  const rows = new Map(en.map((e) => [e.enemyId, e])), byStage = new Map(gen.map((g) => [g.stageId, g])), items2 = new Map(maps2.map((x) => [x.stageId, x]));
  let n = 0;
  for (const e of ev.entries.filter((x) => x.available && x.hsc && x.hsc.milestones.length)) for (const q of e.quests) {
    const map = byStage.get(q.stageId), item = items2.get(q.stageId);
    let worth;
    if (map) worth = h.bestPath(map, (id) => rows.get(id));
    else {
      assert.ok(full[q.stageId] > 0, `${e.censusId} quest ${q.stageId}: no points of the original map (event_config.json hscImportedFull)`);
      const swap = (item.enemySwaps || []).find((x) => h.isScoreRow(x.to) && rows.get(x.from).score.some((v) => v > 1000));
      const k = swap ? rows.get(swap.from).score.findIndex((v) => v > 1000) : 0;
      worth = full[q.stageId] * (swap ? rows.get(swap.to).score[k] / rows.get(swap.from).score[k] : 1);
    }
    const share = worth * h.bonusOf(e) / h.goalOf(e);
    assert.ok(share >= h.MARGIN * 0.995, `${e.censusId} quest ${q.stageId}: a full clear with the bonus medals is worth ${share.toFixed(2)} of the top prize`);
    n++;
  }
  assert.ok(n >= 70, `${n} challenges`);
}
console.log('test-hsc-score: OK');
