#!/usr/bin/env node
// A retire sent by the client to clear another save's scene must not abandon this save's own battle.
'use strict';
const assert = require('assert');
const EventEmitter = require('events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dark-switch-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
process.env.KHUX_SAVE = path.join(dir, 'player.json');
process.env.KHUX_LOG_DIR = dir;
process.env.KHUX_RESOURCE_STATE = path.join(dir, 'resource.state');
process.env.KHUX_DARK_RESOURCE_DIR = dir;
fs.mkdirSync(path.join(dir, '11', 'index'), { recursive: true });
const { _test: t } = require('./server');
const mark = path.join(dir, 'dark_scene.state');
function call(method, url) {
  const req = Object.assign(new EventEmitter(), { method, url, headers: {} });
  let response;
  t.handler('http')(req, { writeHead(code) { assert.strictEqual(code, 200); }, end(buf) { response = JSON.parse(buf); } });
  req.emit('end');
  return response;
}
const user = () => call('GET', '/dark/user?m=2').darkStageResumption.bossStageId;
const retire = () => call('POST', '/dark/stage/boss/retire');
call('POST', '/dark/stage/boss/start');
const pending = t.player.dark.session;
assert.strictEqual(pending.kind, 'boss');
fs.writeFileSync(mark, JSON.stringify({ save: 'another-player' }));
assert.strictEqual(user(), 1);
assert.ok(retire().ret);
assert.deepStrictEqual(t.player.dark.session, pending, 'a client acknowledgement must leave the open battle alone');
assert.strictEqual(user(), 0);
assert.ok(retire().ret);
assert.strictEqual(t.player.dark.session, null, 'the player can still give up');
console.log('test-dark-scene-server: OK');
