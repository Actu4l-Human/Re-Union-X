// I-524: number of trait slots of each Medal, from the medal table of the 2021 worldwide server (ReLux donation).
// make-game-tables.js deduces it from the Tier alone (khuxwiki «Trait Slots»: 1, 2, 3; Supernova and Prime 5), so HD Ava [EX+] and the
// other Medals of the wiki's exceptions had 3 instead of 5. A Medal is found by name, rarity and attribute; copies with another number of
// slots (Xion [EX+]: 3, its copy with +2000 strength 5) by their strength too. Only upwards: where the table has fewer slots than we
// serve, players may have unlocked those traits already, so ours stay (`fewer` in the report).
'use strict';
const fs = require('fs'), path = require('path');
const { DONOR_DIR } = require('./enemy-counters-2021');

const keyOf = (m) => `${String(m.name || '').toLowerCase().replace(/[^a-z0-9+#]/g, '')}|${m.rare}|${m.attribute}`;

function readDonor(dir = DONOR_DIR) {
  const f = path.join(dir, 'medal.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}

// medals: our rows, changed in place. A Medal without slots (support, Trait Medals) is never given any
function applySlots(medals, donor) {
  const byKey = new Map();
  for (const d of donor) { const k = keyOf(d); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(d); }
  const rep = { raised: 0, emptied: 0, fewer: [], unknown: 0 };
  for (const m of medals) {
    if (!(m.shuffleskillSlot > 0)) continue;
    let rows = byKey.get(keyOf(m)) || [];
    const values = (list) => new Set(list.map((d) => d.shuffleskillSlot));
    if (values(rows).size > 1) rows = rows.filter((d) => d.maxAttack === m.maxAttack);
    if (values(rows).size !== 1) { rep.unknown++; continue; }
    const n = rows[0].shuffleskillSlot;
    // I-532: a skill Medal (type 2, Scrooge) takes no trait and no Special Trait: one put there was lost with the Medal
    if (m.type === 2 && !n) { m.shuffleskillSlot = 0; m.spShuffleskillSlot = rows[0].spShuffleskillSlot || 0; rep.emptied++; continue; }
    if (n > m.shuffleskillSlot) { m.shuffleskillSlot = n; rep.raised++; } else if (n < m.shuffleskillSlot) rep.fewer.push(m);
  }
  return rep;
}

function patch(masterDir) {
  const donor = readDonor(), file = path.join(masterDir, 'medal.json');
  if (!donor) { console.warn(`trait slots: ${DONOR_DIR} not readable, the slots stay deduced from the Tier`); return null; }
  const medals = JSON.parse(fs.readFileSync(file, 'utf8')), rep = applySlots(medals, donor);
  if (rep.raised || rep.emptied) fs.writeFileSync(file, JSON.stringify(medals));
  console.log(`trait slots: ${rep.raised} Medals raised to the 2021 table, ${rep.emptied} skill Medals without slots, ${rep.fewer.length} with fewer there kept, ${rep.unknown} not in it`);
  return rep;
}

module.exports = { applySlots, readDonor, patch };
if (require.main === module) patch(process.argv[2] || path.join(__dirname, 'master_data'));
