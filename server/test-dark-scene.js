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
// The launcher duplicates player.json byte for byte, including the mark of a Quest already in progress.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darkscene-')), state = path.join(dir, 'dark_scene.state');
  const open = (id) => darkScene({ file: state, saveFile: path.join(dir, id, 'player.json'), log() {} });
  const start = (s, dark) => s.before('POST', '/dark/stage/boss/start', dark);
  const original = { bossOpen: 8, sceneMark: 'existing' }, owner = open('s111');
  fs.writeFileSync(state, JSON.stringify({ save: original.sceneMark }));
  assert.deepStrictEqual([user(owner, original), user(open('s222'), {})], [0, 1], 'previous mark-only state');
  start(owner, original);
  const copy = JSON.parse(JSON.stringify(original)), other = open('s222');
  assert.deepStrictEqual([user(owner, original), user(other, copy)], [0, 1], 'a copy does not inherit a pending scene');
  assert.ok(!fs.readFileSync(state, 'utf8').includes('s111'), 'no save path in the device mark');
  start(owner, original);
  const restarted = open('s222');
  assert.strictEqual(user(restarted, copy), 1);
  start(restarted, copy);
  assert.deepStrictEqual([user(open('s222'), copy), user(owner, original)], [0, 1], 'the copy can start its own Quest');
  assert.strictEqual(owner.before('POST', '/dark/stage/boss/retire', original), true);
  assert.deepStrictEqual([user(owner, original), user(restarted, copy), original.bossOpen, copy.bossOpen], [0, 0, 8, 8]);
  fs.rmSync(dir, { recursive: true, force: true });
}
console.log('test-dark-scene: OK');
