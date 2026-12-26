// After tools/android/update.js installs our version the game has to load its tables again: the app's own update may have given it the official
// ones at the same KHUX_REVISION. The first session after an install raises the master revision once, and it never falls
// (player.installSig / installRev, like jpVoiceRev).
//   node server/test-installed.js   (KHUX_SAVE is a temporary file)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const SAVE = process.env.KHUX_SAVE = path.join(os.tmpdir(), `khux-test-installed-${process.pid}.json`);
process.on('exit', () => fs.rmSync(SAVE, { force: true }));
const log = console.log;
const quiet = (fn) => { console.log = () => {}; try { return fn(); } finally { console.log = log; } };
const { _test: t } = quiet(() => require('./server'));
let failed = 0;
const run = (name, fn) => { try { fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); } };
const p = t.player, revision = () => quiet(() => t.masterRevisionNow());

run('a_server_never_installed_changes_nothing', () => {
  p.created = true;
  quiet(() => t.startSession());
  assert.strictEqual(p.installRev, undefined);
});
run('each_install_raises_the_revision_once', () => {
  const before = revision();
  for (const [stamp, rise] of [['2026-12-26T21:15:00.000Z', 1], ['2026-12-26T21:15:00.000Z', 1], ['2026-12-30T08:00:00.000Z', 2]]) {
    t.installSession(stamp);
    assert.strictEqual(revision(), before + rise, stamp);
  }
});
run('a_save_that_moves_to_a_server_never_installed_loads_its_tables_too', () => {
  const before = revision();
  t.installSession('');
  assert.strictEqual(revision(), before + 1);
});
console.log(failed ? `${failed} FAIL` : 'all ok');
process.exitCode = failed ? 1 : 0;
