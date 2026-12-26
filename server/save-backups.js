// Backups of the save, made by the save editor before the first change of a visit. They are files beside the save, never a folder: the
// launcher deletes a save file by file and fails on a folder. Same text layout as the save: the launcher reads and imports it by lines.
'use strict';
const fs = require('fs');
const path = require('path');

const KEEP = 10;
const NAME = /^backup-(\d{13})\.json$/;
const fileOf = (dir, id) => path.join(dir, `backup-${id}.json`);

/** ids (the ms they were made), newest first */
const list = (dir) => fs.readdirSync(dir).map((n) => NAME.exec(n)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => b - a);

function write(dir, player, now) {
  const id = Math.max(now, (list(dir)[0] || 0) + 1);
  const file = fileOf(dir, id);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(player, null, 1));
  fs.renameSync(`${file}.tmp`, file);
  for (const old of list(dir).slice(KEEP)) fs.rmSync(fileOf(dir, old));
  return id;
}

const read = (dir, id) => JSON.parse(fs.readFileSync(fileOf(dir, id), 'utf8'));

module.exports = { KEEP, list, write, read };
