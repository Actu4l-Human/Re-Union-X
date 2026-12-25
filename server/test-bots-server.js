#!/usr/bin/env node
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khux-test-bots-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
process.env.KHUX_MASTER_DIR = path.resolve(process.argv[2] || process.env.KHUX_MASTER_DIR || path.join(__dirname, 'master_data'));
process.env.KHUX_SAVE = path.join(dir, 'save.json');
process.env.KHUX_PET = '1';
delete process.env.KHUX_BOTS;
const { _test: t } = require('./server');
const run = (name, fn) => { fn(); console.log(`ok ${name}`); };

run('profiles_built', () => {
  const list = t.botProfiles();
  assert.ok(list.length >= 1 && list.length <= 24, 'need medal and keyblade master tables and gacha catalog');
  const combat = new Set(t.masterRows('medal').filter((m) => m.type === 1).map((m) => m.medalId));
  for (const p of list) assert.ok(combat.has(p.userMedal.medalId));
  assert.strictEqual(t.botProfiles(), list);
  assert.ok(JSON.parse(fs.readFileSync(process.env.KHUX_SAVE, 'utf8')).bots.seed > 0);
  assert.strictEqual(t.botById(String(list[0].userId)), list[0]);
  assert.strictEqual(t.botById(1), undefined);
});
run('element_has_required_keys', () => {
  const e = t.botElement(t.botProfiles()[0], t.serverTime());
  assert.ok(e.supportUserId > 200000 && e.userMedal && Array.isArray(e.userSkills) && e.userAvatar);
});
const call = (fn, body) => {
  let out;
  fn({ writeHead(code) { assert.strictEqual(code, 200); }, end(buf) { out = JSON.parse(buf); } }, body);
  return out;
};
run('on_by_default', () => {
  const list = t.supportBots();
  assert.ok(list.length >= 1 && list.length <= 5);
  const chosen = list[0];
  const start = (supportUserId) => call(t.respondStageStart, { stageId: 1010, userKeybladeId: 1, supportUserId }).supportUsers;
  assert.strictEqual(start(chosen.userId)[0].userMedal.userMedalId, chosen.userMedal.userMedalId);
  assert.deepStrictEqual(start(0), []);
  assert.strictEqual(start(1)[0].supportUserId, 1);
  const last = t.botProfiles().at(-1);
  t.player.party = { members: [last.index] };
  assert.strictEqual(t.supportBots()[0].userId, last.userId);
  assert.strictEqual(start(last.userId)[0].isParty, 1);
  delete t.player.party;
});
run('off', () => {
  const child = require('child_process').spawnSync(process.execPath,
    ['-e', "process.exit(require('./server')._test.supportBots().length === 0 ? 0 : 1)"],
    { cwd: __dirname, env: { ...process.env, KHUX_BOTS: '0' } });
  assert.strictEqual(child.status, 0, child.stderr?.toString());
});
run('cross_uses_the_current_roster', () => {
  const [first, second] = t.botProfiles();
  assert.strictEqual(t.crossCompanion(), null);
  process.env.KHUX_BOTS = 'cross';
  try {
    assert.deepStrictEqual(t.crossCompanion(), { userId: first.userId, name: first.name });
    t.player.party = { members: [second.index] };
    assert.deepStrictEqual(t.crossCompanion(), { userId: second.userId, name: second.name });
  } finally {
    delete t.player.party;
    delete process.env.KHUX_BOTS;
  }
});
run('selected_profile', () => {
  t.player.lux = 1000000;
  const p = t.botProfiles()[0];
  const profile = (userId) => call(t.respondUserProfile, { userId });
  const out = profile(p.userId);
  assert.strictEqual(out.userData.user.userName, p.name);
  assert.strictEqual(out.userData.user.userId, p.userId);
  assert.strictEqual(out.userData.userDetail.unionId, p.unionId);
  assert.deepStrictEqual(out.userMedals, [p.userMedal]);
  assert.strictEqual(out.userKeyblade.userKeybladeId, p.userKeyblade.userKeybladeId);
  assert.deepStrictEqual(out.userRanking, { rank: 1, lux: 6000000 });
  assert.strictEqual(out.userRecord.getLux, 6000000);
  for (const id of [undefined, 1, 200025]) assert.strictEqual(profile(id).userData.user.userId, 1);
  process.env.KHUX_BOTS = '0';
  try { assert.strictEqual(profile(p.userId).userData.user.userId, 1); } finally { delete process.env.KHUX_BOTS; }
});
run('party_integration', () => {
  const { respondPartyRanking } = require('./routes-party-ranking');
  const request = (path, body) => call((res) => respondPartyRanking(t.partyDeps(), res, t.route(path), path, body));
  const { partyList } = request('/party/search/active');
  assert.deepStrictEqual(partyList.map((row) => row.party.partyId), [300002, 300003]);
  const joined = request('/party/application/160310', { partyId: partyList[0].party.partyId, message: 'Hi' });
  assert.strictEqual(joined.partyApplicant.message, 'Hi');
  assert.strictEqual(joined.party.memberCount, 9);
  assert.strictEqual(t.player.chat.messages[0].userId, 200002);
  assert.strictEqual(t.player.chat.messages[0].messageData, 'Welcome to the party!');
  const members = request('/party/member/list').partyUserList;
  process.env.KHUX_BOTS = 'cross';
  try {
    const leader = partyList[0].partyLeader;
    assert.deepStrictEqual(t.crossCompanion(), { userId: leader.supportUserId, name: leader.userName });
    process.env.KHUX_BOTS = '0';
    assert.strictEqual(t.crossCompanion(), null);
  } finally { delete process.env.KHUX_BOTS; }
  assert.ok(members.some((m) => m.supportUserId === t.botReply(2).userId));
  assert.strictEqual(request('/ranking/lux').luxRanking.rankingDatas[12].userData.user.userId, 1);
  request('/party/leave');
  assert.strictEqual(request('/party/create', { name: 'Mine' }).party.memberCount, 9);
  assert.strictEqual(t.player.chat.messages.at(-1).userId, 200001);
});
console.log('test-bots-server: OK');
