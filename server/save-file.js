// The player's save on disk (I-486): reading a damaged file must never turn into a new player that overwrites it.
//   readSave(file) -> { data, from } with from = 'file' | 'repaired' | 'backup', or { data: null, from: 'none' | 'lost' }
// - 'repaired': a whole save followed by leftovers of an older, longer file (an export over an existing file that the phone did not
//   cut: Android 17, 27-12) is read up to its closing brace;
// - 'backup': the file is empty or cut short: the last save that could be read (<file>.bak, written at every start);
// - 'lost': unreadable and no backup: a new player starts. In all three cases the damaged file is kept as <file>.damaged.
'use strict';

const fs = require('fs');

// index after the brace that closes the first top-level object, or -1 (strings and escapes respected)
function endOfObject(text) {
  let i = 0;
  while (i < text.length && /[\s\uFEFF]/.test(text[i])) i++;
  if (text[i] !== '{') return -1;
  for (let depth = 0, inString = false; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

function parseSave(text) {
  const ok = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
  try { return { data: ok(JSON.parse(text)), repaired: false }; } catch { /* below */ }
  const end = endOfObject(text);
  if (end < 0) return { data: null, repaired: false };
  try { return { data: ok(JSON.parse(text.slice(0, end).replace(/^\uFEFF/, ''))), repaired: true }; } catch { return { data: null, repaired: false }; }
}

const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };

// a copy that is on the disk for good before it takes its name
function writeBackup(file, text) {
  const tmp = file + '.bak.tmp', fd = fs.openSync(tmp, 'w');
  try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file + '.bak');
}

function readSave(file) {
  const text = readText(file);
  const damaged = text !== null;
  if (damaged) {
    const { data, repaired } = parseSave(text);
    if (data) {
      try {
        if (repaired) fs.writeFileSync(file + '.damaged', text);
        writeBackup(file, repaired ? JSON.stringify(data, null, 1) : text);
      } catch (e) { console.warn(`[save] backup not written: ${e.message}`); }
      return { data, from: repaired ? 'repaired' : 'file' };
    }
    fs.writeFileSync(file + '.damaged', text); // on an error here the server stops: better than overwriting the only copy
  }
  // no file at all = a new game: a backup is not used, the player may have asked to start over
  const { data } = damaged ? parseSave(readText(file + '.bak') || '') : { data: null };
  if (data) return { data, from: 'backup' };
  return { data: null, from: damaged ? 'lost' : 'none' };
}

module.exports = { readSave, parseSave, endOfObject };
