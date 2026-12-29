#!/usr/bin/env node
// The weekly replay through Notices and Story, with the game's master tables.
'use strict';
const assert = require('assert');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khux-replay-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
process.env.KHUX_LOG_DIR = dir;
process.env.KHUX_SAVE = path.join(dir, 'player.json');
process.env.KHUX_RESOURCE_STATE = path.join(dir, 'resource.state');
process.env.KHUX_MASTER_DIR = path.resolve(process.argv[2] || process.env.KHUX_MASTER_DIR || path.join(__dirname, 'master_data'));
process.env.KHUX_BOTS = '0';
delete process.env.KHUX_REAL_NOW;
const now = Date.now;
Date.now = () => Date.UTC(2026, 11, 28, 7, 59);
const { _test: t } = require('./server');
function get(url) {
  const req = Object.assign(new EventEmitter(), { url, method: 'GET', headers: {} });
  let status, html;
  t.handler('http')(req, { writeHead(code) { status = code; }, end(buf) { html = String(buf); } });
  req.emit('end');
  return status === 200 ? html : status;
}
const call = (fn, body) => fn({ writeHead(code) { assert.strictEqual(code, 200); }, end() {} }, body);
const start = (stageId, stageSkip = 0) => call(t.respondStageStart, { stageId, stageSkip, userKeybladeId: 1 });
const clear = (stageId) => call(t.respondStageClear, { stageId, getPoint: { lux: 10 }, clearMissionIds: [] });
const page = () => get('/web/replay');
const link = () => get('/web/notices').includes('href="/web/replay"');
const story = t.masterRows('stage').filter((r) => r.stageKind === 1);
const quest = (id) => story.find((r) => r.id === id);
try {
  call(t.respondUserCreate, { name: 'Test', unionId: 1 });
  t.player.stageScores = { [quest(978).stageId]: 0 };
  assert.strictEqual(link(), false);
  assert.strictEqual(page(), 404);
  t.player.stageScores[quest(979).stageId] = 0;
  assert.ok(link());
  const initial = page();
  assert.match(initial, /0\/3/);
  const targets = Array.from(initial.matchAll(/Quest (\d+)/g), ([, id]) => quest(Number(id)).stageId);
  assert.strictEqual(new Set(targets).size, 3);
  const [a, b, c] = targets;
  for (const id of targets) t.player.stageScores[id] = 100;
  start(a, 1); clear();
  start(b, 2); clear();
  start(a); clear(b);
  clear(c);
  start(quest(1).stageId); clear();
  assert.match(page(), /0\/3/, 'skips, mismatched, unsolicited and unrelated clears do not count');
  start(a); clear(); start(a); clear();
  assert.match(page(), /1\/3/);
  assert.match(get('/web/notices'), /1\/3 Story quests/);
  start(c); clear(); start(b); clear();
  assert.match(page(), /Weekly replay complete!/);
  const saved = JSON.parse(fs.readFileSync(process.env.KHUX_SAVE, 'utf8'));
  assert.deepStrictEqual([...saved.weeklyReplay.done].sort(), [...targets].sort());
  for (const id of targets) assert.strictEqual(saved.stageScores[id], 100, 'keep the best Lux record');
  Date.now = () => Date.UTC(2026, 11, 28, 8);
  assert.match(page(), /0\/3/);
  assert.ok(!page().includes('Weekly replay complete!'));
  delete t.player.stageScores[quest(979).stageId];
  assert.strictEqual(page(), 404, 'a save moved back in Story is no longer eligible');
  console.log('test-replay-server: OK');
} finally { Date.now = now; }
