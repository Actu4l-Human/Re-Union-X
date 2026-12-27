// node server/test-dark-scene.js
// The unfinished scene of a Dark Road quest stays with the save that started the quest
'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const { keepScene } = require('./dark-scene');

const phone = fs.mkdtempSync(path.join(os.tmpdir(), 'khux-dark-scene-'));
process.on('exit', () => fs.rmSync(phone, { recursive: true, force: true }));
const save = (name) => path.join(phone, 'saves', name, 'player.json');
const start = (name) => keepScene('/dark/stage/boss/start', {}, save(name));
// what the client reads at the login; anything but 0 makes it drop the scene it remembers
function unfinished(name) {
  const answer = { darkStageResumption: { worldStageId: 0, bossStageId: 0, eventStageId: 0, pveStageId: 0 } };
  keepScene('/dark/user', answer, save(name));
  const { bossStageId, ...others } = answer.darkStageResumption;
  assert.deepStrictEqual(others, { worldStageId: 0, eventStageId: 0, pveStageId: 0 });
  return bossStageId !== 0;
}
const run = (name, fn) => { fn(); console.log(`ok ${name}`); };

run('one_save_on_a_pc', () => {
  delete process.env.KHUX_RESOURCE_STATE;
  start('A');
  assert.deepStrictEqual([unfinished('A'), unfinished('B'), fs.readdirSync(phone)], [false, false, []]);
  process.env.KHUX_RESOURCE_STATE = path.join(phone, 'resource.state');
});

run('nothing_changes_before_the_first_quest', () => {
  assert.deepStrictEqual([unfinished('A'), unfinished('B')], [false, false]);
});

run('the_scene_stays_with_its_save', () => {
  start('A');
  assert.deepStrictEqual([unfinished('A'), unfinished('B'), unfinished('C')], [false, true, true]);
  assert.deepStrictEqual([unfinished('B'), unfinished('A')], [true, false], 'asking changes nothing');
  start('B');
  assert.deepStrictEqual([unfinished('A'), unfinished('B')], [true, false]);
  start('B');
  assert.deepStrictEqual([unfinished('A'), unfinished('B')], [true, false]);
});

run('other_answers_stay_as_they_are', () => {
  const answer = { darkUserAsset: { bp: 4 } };
  for (const p of ['/dark/stage/boss/clear', '/dark/mypage', '/dark/user/option']) keepScene(p, answer, save('C'));
  assert.deepStrictEqual([answer, unfinished('B')], [{ darkUserAsset: { bp: 4 } }, false]);
});
console.log('test-dark-scene: OK');
