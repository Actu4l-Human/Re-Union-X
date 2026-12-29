// I-495: a Dark Road scene owed to one save is not played in another (dark-scene.js)
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { darkScene } = require('./dark-scene');
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'darkscene-')), 'dark_scene.json');
const s = darkScene({ file, log() {} });
const user = (sc, dark) => sc.after('GET', '/dark/user', dark, { darkStageResumption: { worldStageId: 0, bossStageId: 0 } }).darkStageResumption.bossStageId;
const a = {}, b = {};
assert.deepStrictEqual([user(s, a), user(s, b)], [0, 0], 'no Quest started on this device');
s.before('POST', '/dark/stage/boss/start', a);
assert.strictEqual(user(s, a), 0, 'its own scene stays');
assert.strictEqual(s.before('POST', '/dark/stage/boss/retire', a), false, 'a player who gives up');
assert.strictEqual(user(s, b), 1, 'another save clears it');
assert.strictEqual(user(darkScene({ file, log() {} }), b), 1, 'also after a restart of the server, until the client confirms');
assert.strictEqual(s.before('POST', '/dark/stage/boss/retire', b), true);
assert.deepStrictEqual([user(s, b), user(s, a), fs.existsSync(file)], [0, 0, false], 'once only');
// both saves play: the last one that started a Quest owns the scene
s.before('POST', '/dark/stage/boss/start', a); s.before('POST', '/dark/stage/boss/start', b);
assert.deepStrictEqual([user(s, b), user(s, a)], [0, 1]);
// a Quest started after the answer: the retire of that battle is the player's
s.before('POST', '/dark/stage/boss/start', a);
assert.strictEqual(s.before('POST', '/dark/stage/boss/retire', a), false);
assert.strictEqual(user(s, a), 0);
assert.deepStrictEqual(s.after('GET', '/dark/user/card', b, { x: 1 }), { x: 1 }, 'other answers untouched');
fs.rmSync(path.dirname(file), { recursive: true, force: true });
// a device updated from the fork, whose dark.scene held the path of the save that owes the scene
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darkscene-')), state = path.join(dir, 'dark_scene.state');
  fs.writeFileSync(path.join(dir, 'dark.scene'), 'saveA');
  const owner = darkScene({ file: state, saveFile: 'saveA', log() {} });
  assert.strictEqual(user(owner, {}), 0, 'the save that owes the scene keeps it');
  const other = darkScene({ file: state, saveFile: 'saveB', log() {} });
  assert.strictEqual(user(other, {}), 1, 'another save clears it');
  assert.strictEqual(other.before('POST', '/dark/stage/boss/retire', {}), true);
  assert.strictEqual(user(darkScene({ file: state, saveFile: 'saveA', log() {} }), {}), 0, 'once only');
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('test-dark-scene: OK');
