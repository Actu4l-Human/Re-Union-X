// I-493, I-519: points of the enemies of the High Score Challenges.
//
// Many maps of the worldwide challenges are lost: they are generated from the wiki pages, or copies of the Japanese ones, with the base
// row of each enemy (label hscBaseRows). The original rows gave many more points: what players reported then (private hsc_ranking.json:
// 55M at rank 5,000 in March 2018, 175M in May 2018, 119M in October 2018 ...) is far above a full clear with ours.
// The battle pays exactly the `score` of each enemy beaten x (1 + the rates of the bonus medals in the deck), nothing else (bench 27-12:
// quest 4003798, squad after squad). So the rule: a full clear with the five best bonus medals of the challenge, each one once, is worth
// MARGIN times its goal, the highest of the top point prize and of the top rank border: a run that skips some squads still reaches it.
// A quest worth less gets rows of its own: a copy of each enemy's row with `score` multiplied by one factor, HP, attack and everything
// else the same. Prizes and borders stay the original ones; a quest worth more stays as it is.
//
// I-523, I-525: the base rows mix two scales. The commoner enemies have the points of mid 2016; the final worldwide table (2021) gives most
// of them ten times as much, and so do the original event rows from January 2018 on (Shadow LV 25 853 and 8529, as in footage of FFRK
// Warrior of Light). The stronger and newer ones have the same points in both. In the challenges of 2018 and later listed in `original`
// the first ones get the exact points of that table, and only the others take the factor the goal still needs. The challenges of 2016
// and 2017 stay on one factor: their event rows still had the points of the base ones.
'use strict';

const MARGIN = 1.2;
const ORIGINAL_SCALE = 25000; // points at LV 1 from which a base row is a strong enemy, on the original scale already
// a base row whose original points are those of the 2021 table (Map id -> row); event rows and strong enemies are not
const isKnown = (id, src, table) => { const t = table && table.get(id); return !!t && id < 100000 && src.score[0] < ORIGINAL_SCALE && t.name === src.name && t.score[0] > 0; };
const bonusOf = (e) => 1 + [...((e.hsc && e.hsc.bonusMedals) || [])].map((x) => x.rate).sort((a, b) => b - a).slice(0, 5).reduce((t, r) => t + r, 0) / 10000;
const goalOf = (e) => Math.max(0, ...['milestones', 'thresholds'].flatMap((k) => ((e.hsc && e.hsc[k]) || []).map((m) => m.score || 0)));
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
  // the rooms a room leads to: its doors when the map places them (EV-0368: three one-way arms, only one can be walked), else the next one
  const nextOf = areas.map((a, k) => {
    const doors = ((a.layout && a.layout.doors) || []).map((d) => d.to).filter((n) => Number.isInteger(n) && areas[n]);
    return doors.length ? doors : a.next && a.next.length ? a.next : k + 1 < areas.length ? [k + 1] : [];
  });
  const from = (k) => { const s = new Set([k]); for (const x of s) for (const n of nextOf[x]) s.add(n); return s; };
  // the last room ends the walk unless the start can be reached again from it: nobody is asked to walk back into the end of another arm
  if (!from(areas.length - 1).has(0)) nextOf[areas.length - 1] = [];
  const reach = areas.map((_, k) => from(k));
  const own = areas.map((a) => squads(a).reduce((t, m) => t + worth(m), 0));
  // rooms that lead to each other are walked together, whatever the order
  const memo = [];
  const walk = (k) => {
    if (memo[k] !== undefined) return memo[k];
    const group = [...reach[k]].filter((n) => reach[n].has(k));
    const out = group.flatMap((n) => nextOf[n]).filter((n) => !group.includes(n));
    const v = group.reduce((t, n) => t + own[n], 0) + Math.max(0, ...out.map(walk));
    for (const n of group) memo[n] = v;
    return v;
  };
  return walk(0) + target + (map.targetWith || []).reduce((t, m) => t + worth(m), 0);
}

// maps (event_gen_maps.json entries), entries (events.json, with hsc), enemies (master rows). Changes the enemy ids of the maps that
// need it and returns {rows: new enemy rows, report}. Idempotent: rows and ids of an earlier run are taken back first.
// imported {items (event_maps.json), full {stageId: points of the best path of the copied original map}}: the copy of an original
// map gets the new ids through enemySwaps (recon/tools/import_event_stages.py)
// imported.table: the 2021 enemy table; imported.original {stageId: {known, strong}}: points of the best path from the enemies of
// isKnown (at the table's points) and from the others (at ours); {} for a generated map, whose path is read here
function apply(maps, entries, enemies, imported = { items: [], full: {} }) {
  const byId = new Map(enemies.filter((e) => !isScoreRow(e.enemyId)).map((e) => [e.enemyId, e]));
  const rowOf = (id) => { const r = byId.get(id); if (!r) throw new Error(`hsc-score: no enemy row ${id}`); return r; };
  const top = new Map(); // quest -> points a full clear has to be worth without bonus medals
  for (const e of entries) {
    if (e.hsc && (e.hsc.milestones || []).length) for (const q of e.quests || []) top.set(q.stageId, goalOf(e) * MARGIN / bonusOf(e));
  }
  const rows = new Map(), from = new Map(), report = [];
  const partsOf = (stageId) => (imported.table && (imported.original || {})[stageId]) || null;
  const factorOf = (o, need) => Math.max(1, (need - o.known) / o.strong);
  // a generated map: the smallest factor whose best path is worth the goal (the richest arm can change with it)
  const mapFactor = (map, need) => {
    const worth = (f) => bestPath(map, (id) => ({ ...rowOf(id), score: points(id, f)(rowOf(id)) }));
    let lo = 1, hi = 1000;
    if (worth(lo) >= need) return lo;
    for (let i = 0; i < 40; i++) { const f = (lo + hi) / 2; if (worth(f) >= need) hi = f; else lo = f; }
    return hi;
  };
  const points = (id, factor) => (src) => {
    if (!isKnown(id, src, imported.table)) return src.score.map((s) => s * factor);
    const t = imported.table.get(id).score;
    return src.score.map((s, i) => t[Math.min(i, t.length - 1)]);
  };
  const copyRow = (stageId, id, factor, scoreOf) => {
    const src = rowOf(id);
    let nid = cloneId(stageId, id);
    // two rows with the same last digits (the monthly rows 1906011508, 1906111508): the second one takes a free number from 99999 down
    if ((from.get(nid) ?? id) !== id) for (nid = cloneId(stageId, 99999); (from.get(nid) ?? id) !== id; nid--);
    from.set(nid, id);
    if (!rows.has(nid)) rows.set(nid, { ...JSON.parse(JSON.stringify(src)), enemyId: nid, score: (scoreOf ? scoreOf(src) : src.score.map((s) => s * factor)).map((s) => Math.min(2000000000, Math.max(0, Math.round(s)))) });
    return nid;
  };
  for (const map of maps) {
    if (!top.has(map.stageId)) continue;
    const members = [...new Set([...(map.enemies || []).flat(), ...(map.areas || []).flatMap(squads), ...(map.targetWith || [])])];
    for (const m of members) m.enemyId = baseIdOf(m.enemyId);
    if (map.targetId) map.targetId = baseIdOf(map.targetId);
    const full = bestPath(map, rowOf), need = top.get(map.stageId), o = partsOf(map.stageId);
    if (!o && (!(full > 0) || full >= need)) { report.push({ stageId: map.stageId, full, need, factor: 1 }); continue; }
    const factor = o ? mapFactor(map, need) : need / full, own = (id) => {
      if (id >= 100000) throw new Error(`hsc-score: quest ${map.stageId}: enemy ${id} is not a base id`); // baseIdOf reads it back at the next run
      return copyRow(map.stageId, id, factor, o && points(id, factor));
    };
    for (const m of members) m.enemyId = own(m.enemyId);
    if (map.targetId) map.targetId = own(map.targetId);
    report.push({ stageId: map.stageId, full, need, factor });
  }
  for (const [k, full] of Object.entries(imported.full || {})) {
    const stageId = Number(k), item = imported.items.find((x) => x.stageId === stageId), need = top.get(stageId);
    if (!item || !need) continue;
    const o = partsOf(stageId);
    if (!o && full >= need) { report.push({ stageId, full, need, factor: 1 }); continue; }
    const factor = o ? factorOf(o, need) : need / full, seen = new Map();
    const own = (id) => { if (!seen.has(id)) seen.set(id, copyRow(stageId, id, factor, o && points(id, factor))); return seen.get(id); };
    for (const m of item.enemies) m.enemyId = own(m.enemyId);
    item.targets = item.targets.map(own);
    item.enemySwaps = [...(item.enemySwaps || []), ...[...seen].map(([from, to]) => ({ from, to }))];
    report.push({ stageId, full, need, factor });
  }
  return { rows: [...rows.values()], report };
}

module.exports = { apply, bestPath, scoreAt, cloneId, baseIdOf, isScoreRow, bonusOf, goalOf, MARGIN, isKnown };
