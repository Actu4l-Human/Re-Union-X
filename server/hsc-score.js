// I-493: points of the enemies of the rebuilt High Score Challenge maps.
//
// The maps of the 2016-2018 worldwide challenges are lost and generated from the wiki pages with the base row of each enemy
// (label hscBaseRows). From October 2016 on the original rows gave many more points: with ours a full clear was worth 5-30 % of
// the top prize. What players reported then (private hsc_ranking.json) gives one rule: the top point prize = a full clear with about
// +65 % of bonus medals (FULL_BONUS; 7 readings of 2017-2018 with it: 4.33M / 4.39M, 10.6M / 10.6M, 3.67M / 3.64M, 30.6M / 30.3M ...).
// A generated map whose best path is worth less than MIN_SHARE of the top prize gets rows of its own: a copy of each enemy's row with
// `score` multiplied by one factor, HP, attack and everything else the same. Prizes and thresholds stay the original ones. The
// challenges of July-September 2016 are above MIN_SHARE and match the one reading we have (349,277), so they stay as they are.
'use strict';

const FULL_BONUS = 1.65, MIN_SHARE = 0.4;
const ID_BASE = 1300000000, ID_END = 1399999999; // 13 SSS EEEEE: last 3 digits of the quest, last 5 of the base enemy id (as the original month rows)
const cloneId = (stageId, enemyId) => ID_BASE + (stageId % 1000) * 100000 + (enemyId % 100000);
const isScoreRow = (id) => id >= ID_BASE && id <= ID_END;
const baseIdOf = (id) => (isScoreRow(id) ? id % 100000 : id);

// score of a row at a level: linear between the baseLv knots, never negative
function scoreAt(row, lv) {
  const n = row.validGrowth, b = row.baseLv, s = row.score;
  let v = s[n - 1];
  if (lv <= b[0]) v = s[0];
  else for (let i = 1; i < n; i++) if (lv <= b[i]) { v = s[i - 1] + (s[i] - s[i - 1]) * (lv - b[i - 1]) / (b[i] - b[i - 1]); break; }
  return Math.max(0, v);
}

const squads = (area) => area.enemies.flat();
// points of the best path of a generated map: an area leads to `next` (branches) or to the following one
function bestPath(map, rowOf) {
  const worth = (m, n = m.n) => scoreAt(rowOf(m.enemyId), m.level || map.level) * n;
  const target = map.targetId ? scoreAt(rowOf(map.targetId), map.level) : 0;
  const areas = map.areas && map.areas.length ? map.areas : [{ enemies: map.enemies }];
  const best = [];
  for (let k = areas.length - 1; k >= 0; k--) {
    const next = areas[k].next && areas[k].next.length ? areas[k].next : k + 1 < areas.length ? [k + 1] : [];
    best[k] = squads(areas[k]).reduce((t, m) => t + worth(m), 0) + Math.max(0, ...next.map((n) => best[n]));
  }
  return best[0] + target + (map.targetWith || []).reduce((t, m) => t + worth(m), 0);
}

// maps (event_gen_maps.json entries), entries (events.json, with hsc), enemies (master rows). Changes the enemy ids of the maps that
// need it and returns {rows: new enemy rows, report}. Idempotent: rows and ids of an earlier run are taken back first.
// imported {items (event_maps.json), full {stageId: points of the best path of the copied original map}}: the copy of an original
// map gets the new ids through enemySwaps (recon/tools/import_event_stages.py)
function apply(maps, entries, enemies, imported = { items: [], full: {} }) {
  const byId = new Map(enemies.filter((e) => !isScoreRow(e.enemyId)).map((e) => [e.enemyId, e]));
  const rowOf = (id) => { const r = byId.get(id); if (!r) throw new Error(`hsc-score: no enemy row ${id}`); return r; };
  const top = new Map();
  for (const e of entries) {
    const ms = (e.hsc && e.hsc.milestones) || [];
    if (ms.length) for (const q of e.quests || []) top.set(q.stageId, Math.max(...ms.map((m) => m.score)));
  }
  const rows = new Map(), from = new Map(), report = [];
  const copyRow = (stageId, id, factor) => {
    const nid = cloneId(stageId, id), src = rowOf(id);
    if ((from.get(nid) ?? id) !== id) throw new Error(`hsc-score: quest ${stageId}: enemies ${from.get(nid)} and ${id} share the id ${nid}`);
    from.set(nid, id);
    if (!rows.has(nid)) rows.set(nid, { ...JSON.parse(JSON.stringify(src)), enemyId: nid, score: src.score.map((s) => Math.min(2000000000, Math.max(0, Math.round(s * factor)))) });
    return nid;
  };
  for (const map of maps) {
    if (!top.has(map.stageId)) continue;
    const members = [...new Set([...(map.enemies || []).flat(), ...(map.areas || []).flatMap(squads), ...(map.targetWith || [])])];
    for (const m of members) m.enemyId = baseIdOf(m.enemyId);
    if (map.targetId) map.targetId = baseIdOf(map.targetId);
    const full = bestPath(map, rowOf), prize = top.get(map.stageId);
    if (!(full > 0) || full >= prize * MIN_SHARE) { report.push({ stageId: map.stageId, full, prize, factor: 1 }); continue; }
    const factor = prize / FULL_BONUS / full, own = (id) => copyRow(map.stageId, id, factor);
    for (const m of members) m.enemyId = own(m.enemyId);
    if (map.targetId) map.targetId = own(map.targetId);
    report.push({ stageId: map.stageId, full, prize, factor });
  }
  for (const [k, full] of Object.entries(imported.full || {})) {
    const stageId = Number(k), item = imported.items.find((x) => x.stageId === stageId), prize = top.get(stageId);
    if (!item || !prize) continue;
    const factor = prize / FULL_BONUS / full, seen = new Map();
    const own = (id) => { if (!seen.has(id)) seen.set(id, copyRow(stageId, id, factor)); return seen.get(id); };
    for (const m of item.enemies) m.enemyId = own(m.enemyId);
    item.targets = item.targets.map(own);
    item.enemySwaps = [...(item.enemySwaps || []), ...[...seen].map(([from, to]) => ({ from, to }))];
    report.push({ stageId, full, prize, factor });
  }
  return { rows: [...rows.values()], report };
}

module.exports = { apply, bestPath, scoreAt, cloneId, baseIdOf, isScoreRow, FULL_BONUS, MIN_SHARE };
