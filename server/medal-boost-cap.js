// How far Boost Medals (Chip, Dale) raise STR and DEF (I-489): addMaxAttack / addMaxDefense of the 6★ and 7★ Medals. Our first table
// had 1000 for all of them; the mid-2021 WW table (private, not in the repository: KHUX_DONOR_MEDAL) has the real limits: 7★ Prime
// 2000, Supernova+ 3000, SN++ 5000, Supernova 1000 or 3000 from Medal to Medal, the others 1000. Matched by name and rarity (no name
// has two limits there); the boosted copies have the limits of their normal Medal. The notices' «Maximum STR» (STR + limit) agree.
//   node server/medal-boost-cap.js [master folder]   (idempotent; also called by make-game-tables.js)
'use strict';
const fs = require('fs');
const path = require('path');
const { norm } = require('./medal-boost');

const DONOR_MEDAL = process.env.KHUX_DONOR_MEDAL
  || path.join('D:', path.sep, 'Progetto_Restauro_KH_UX', 'Reddit Donators', 'ReLux Team', 'KHUX_pacchetto_18_11_2026', 'pkg', 'server_master', 'medal.json');
const keyOf = (r) => `${norm(r.name)}|${r.rare}`;

function patch(masterDir, donorFile = DONOR_MEDAL) {
  const out = { changed: 0, unknown: [] };
  let donor;
  try { donor = JSON.parse(fs.readFileSync(donorFile, 'utf8')); }
  catch { console.warn(`medal-boost-cap: ${donorFile} not readable: limits of the Boost Medals NOT updated`); return out; }
  const caps = new Map();
  for (const d of donor) {
    if (d.type !== 1 || d.rare < 6) continue;
    const cap = [d.addMaxAttack, d.addMaxDefense], known = caps.get(keyOf(d));
    if (known && String(known) !== String(cap)) throw new Error(`medal-boost-cap: two limits for ${d.name} ${d.rare}★`);
    caps.set(keyOf(d), cap);
  }
  const file = path.join(masterDir, 'medal.json');
  const medals = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const r of medals) {
    if (r.type !== 1 || r.rare < 6) continue;
    const cap = caps.get(keyOf(r));
    if (!cap) { out.unknown.push(`${r.medalId} ${r.name} ${r.rare}★`); continue; }
    if (r.addMaxAttack === cap[0] && r.addMaxDefense === cap[1]) continue;
    [r.addMaxAttack, r.addMaxDefense] = cap;
    out.changed++;
  }
  if (out.changed) fs.writeFileSync(file, JSON.stringify(medals));
  console.log(`medal-boost-cap: ${out.changed} rows changed, ${out.unknown.length} without an original row (kept)`);
  return out;
}

module.exports = { patch };
if (require.main === module) patch(process.argv[2] || path.join(__dirname, 'master_data'));
