// I-528: petPartsOffset, where the parts of a Spirit attach (legs, tail, ears, mask, hat, bag, shadow; in 1/1000 of a unit), from the
// 2021 worldwide server (ReLux donation). The 5.0.1 master has the table empty: the long or tall species (Weaselstar, Otterstar, Axolstar,
// Tortoistar, Giraffestar ...) were drawn with the attach points of the first species. The first 18 series have no row: the rest position.
'use strict';
const fs = require('fs'), path = require('path');
const { DONOR_DIR } = require('./enemy-counters-2021');

function readDonor(dir = DONOR_DIR) {
  const f = path.join(dir, 'petPartsOffset.json');
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}

// only the rows of the parts we serve: the table also has three of the Dark Road range
const offsetRows = (donor, parts) => {
  const ids = new Set(parts.map((p) => p.petPartsId));
  return donor.filter((r) => ids.has(r.petPartsId)).sort((a, b) => a.petPartsId - b.petPartsId);
};

function patch(masterDir) {
  const donor = readDonor();
  if (!donor) { console.warn(`pet offsets: ${DONOR_DIR} not readable, petPartsOffset left as it is`); return null; }
  const rows = offsetRows(donor, JSON.parse(fs.readFileSync(path.join(masterDir, 'petParts.json'), 'utf8')));
  fs.writeFileSync(path.join(masterDir, 'petPartsOffset.json'), JSON.stringify(rows));
  console.log(`pet offsets: ${rows.length} rows`);
  return rows;
}

module.exports = { offsetRows, readDonor, patch };
if (require.main === module) patch(process.argv[2] || path.join(__dirname, 'master_data'));
