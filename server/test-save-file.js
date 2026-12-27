// I-486: a damaged save never becomes a new player (node server/test-save-file.js)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { readSave } = require('./save-file');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rx-save-'));
const file = path.join(dir, 'player.json');
const player = { name: 'Ro}xas "{', created: true, tutorialPhase: 995, lux: 1234567, note: 'back\\slash " é ★' };
const good = JSON.stringify(player, null, 1);
const older = JSON.stringify({ name: 'Old', filler: 'x'.repeat(5000) }, null, 1);

try {
  assert.deepStrictEqual(readSave(file), { data: null, from: 'none' }, 'no file: a new game');
  // the damage of the report: a shorter save written over a longer one
  const mixed = good + older.slice(good.length);
  fs.writeFileSync(file, mixed);
  let r = readSave(file);
  assert.strictEqual(r.from, 'repaired');
  assert.deepStrictEqual(r.data, player);
  assert.strictEqual(fs.readFileSync(file + '.damaged', 'utf8'), mixed, 'the damaged file is kept');
  // a good save, then the file cut short, empty, or full of zeros: the backup of the last start
  fs.writeFileSync(file, good);
  assert.strictEqual(readSave(file).from, 'file');
  for (const bad of [good.slice(0, 40), '', '\0'.repeat(100), '[1]', 'null']) {
    fs.writeFileSync(file, bad);
    r = readSave(file);
    assert.strictEqual(r.from, 'backup', JSON.stringify(bad.slice(0, 10)));
    assert.deepStrictEqual(r.data, player);
    assert.strictEqual(fs.readFileSync(file + '.damaged', 'utf8'), bad);
  }
  // the save deleted on purpose: a new game, not the backup
  fs.rmSync(file);
  assert.deepStrictEqual(readSave(file), { data: null, from: 'none' });
  // unreadable and no backup
  fs.rmSync(file + '.bak');
  fs.writeFileSync(file, 'garbage');
  assert.strictEqual(readSave(file).from, 'lost');
  assert.strictEqual(fs.readFileSync(file + '.damaged', 'utf8'), 'garbage');
  // the real server starts with the repaired player
  fs.writeFileSync(file, mixed);
  const run = spawnSync(process.execPath, ['-e', "require('./server.js'); setTimeout(() => process.exit(0), 50)"],
    { cwd: __dirname, env: { ...process.env, KHUX_SAVE: file }, encoding: 'utf8' });
  assert.match(run.stdout, /\[save\].*1234567 Lux/, 'the server loads the player: ' + (run.stdout + run.stderr).slice(-400));
  console.log('test-save-file: OK');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
