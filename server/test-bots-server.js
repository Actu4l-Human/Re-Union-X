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
run('the_companions_of_the_day_change_with_the_day_of_the_game', () => {
  const real = Date.now, at = (...utc) => { Date.now = () => Date.UTC(...utc); return t.supportBots().map((p) => p.index); };
  try {
    const day = at(2026, 9, 6, 9);
    assert.deepStrictEqual(at(2026, 9, 7, 7, 30), day); // another day in UTC, the same day in the game: it ends at 08:00
    assert.notDeepStrictEqual(at(2026, 9, 7, 8, 30), day);
  } finally { Date.now = real; }
});
run('off', () => {
  const child = require('child_process').spawnSync(process.execPath,
    ['-e', "process.exit(require('./server')._test.supportBots().length === 0 ? 0 : 1)"],
    { cwd: __dirname, env: { ...process.env, KHUX_BOTS: '0' } });
  assert.strictEqual(child.status, 0, child.stderr?.toString());
});
run('cross_uses_the_current_roster', () => {
  const second = t.botProfiles()[1];
  try {
    assert.ok(t.botProfiles().some((p) => p.userId === t.crossCompanions()[0].userId));
    t.player.party = { members: [second.index] };
    assert.deepStrictEqual(t.crossCompanions(), [{ userId: second.userId, name: second.name, look: second.userAvatar }]);
    process.env.KHUX_BOTS = '0';
    assert.deepStrictEqual(t.crossCompanions(), []);
  } finally {
    delete t.player.party;
    delete process.env.KHUX_BOTS;
  }
});
run('the_client_puts_a_stray_companion_right_sooner', () => {
  const served = t.servedMasterRows('battleMisc', Date.now()), original = t.masterRows('battleMisc');
  const limit = (rows) => rows.find((r) => r.battleMiscId === 1309).value, others = (rows) => rows.filter((r) => r.battleMiscId !== 1309);
  assert.deepStrictEqual([limit(original), limit(served)], [512, 300]);
  assert.deepStrictEqual(others(served), others(original));
});
// JoinGame dresses the companion while the room opens: a look it cannot read would keep every room closed
run('every_bot_can_join_a_cross_room', () => {
  const { createCompanions } = require('./cross-companion');
  const record = (size) => { const b = Buffer.alloc(8 + size); b.writeUInt32LE(size, 4); return { bytes: b.toString('hex') }; };
  const client = { Qt1D: record(42), QPEA: record(48), LL4A: false };
  for (const p of t.botProfiles()) {
    t.player.party = { members: [p.index] };
    assert.ok(createCompanions(t.crossCompany(), client), p.name);
  }
  delete t.player.party;
});
run('selected_profile', () => {
  t.player.lux = 1000000;
  t.player.bots = { seed: t.player.bots.seed }; // a save from before they had a Lux of their own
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
  assert.strictEqual(out.userData.userPoint.lux, 6000000);
  assert.strictEqual(out.userData.userDetail.luxRank, t.luxRankFor(6000000));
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
  const leader = partyList[0].partyLeader;
  assert.deepStrictEqual(t.crossCompanions(), [{ userId: leader.supportUserId, name: leader.userName, look: leader.userAvatar }]);
  assert.ok(members.some((m) => m.supportUserId === t.botReply(2).userId));
  assert.strictEqual(request('/ranking/lux').luxRanking.rankingDatas[12].userData.user.userId, 1);
  request('/party/leave');
  assert.strictEqual(request('/party/create', { name: 'Mine' }).party.memberCount, 9);
  assert.strictEqual(t.player.chat.messages.at(-1).userId, 200001);
});
run('companions_gain_lux_on_their_own', () => {
  const { respondPartyRanking } = require('./routes-party-ranking');
  const request = (path) => call((res) => respondPartyRanking(t.partyDeps(), res, t.route(path), path));
  const board = () => new Map(request('/ranking/lux').luxRanking.rankingDatas.filter((row) => t.botById(row.userData.user.userId))
    .map((row) => [row.userData.user.userId, { lux: row.lux, level: row.userData.userDetail.luxRank }]));
  const party = () => request('/party/member/list').partyUserList.filter((m) => t.botById(m.supportUserId));
  const real = Date.now, at = (...utc) => { Date.now = () => Date.UTC(...utc); return board(); };
  try {
    t.player.lux = 1000000;
    t.player.bots = { seed: 42 };
    const wednesday = at(2026, 9, 7, 9);
    assert.strictEqual(wednesday.size, 24);
    assert.ok(party().every((m) => m.userRanking.lux === 0), 'nothing gained this week yet');
    assert.deepStrictEqual(at(2026, 9, 8, 7), wednesday, 'the day of the game ends at 08:00 UTC');
    const thursday = at(2026, 9, 8, 9), gained = (id) => thursday.get(id).lux - wednesday.get(id).lux;
    assert.ok([...thursday.keys()].every((id) => gained(id) >= 0));
    assert.ok([...thursday.keys()].filter((id) => gained(id) > 0).length > 12);
    for (const { lux, level } of thursday.values()) assert.strictEqual(level, t.luxRankFor(lux));
    assert.ok(party().length > 0);
    for (const m of party()) {
      assert.deepStrictEqual([m.userRanking.lux, m.level], [gained(m.supportUserId), thursday.get(m.supportUserId).level]);
    }
    const kept = JSON.parse(fs.readFileSync(process.env.KHUX_SAVE, 'utf8')).bots;
    assert.deepStrictEqual(new Set(kept.lux), new Set([...thursday.values()].map((c) => c.lux)));
    t.player.lux = 5000000000; // what the player gains is theirs alone
    assert.deepStrictEqual(board(), thursday);
    t.player.serverOptions = { pace: 0 };
    assert.deepStrictEqual(at(2026, 9, 9, 9), thursday);
    t.player.serverOptions = { pace: 400 };
    const saturday = at(2026, 9, 10, 9);
    assert.notDeepStrictEqual(saturday, thursday);
    t.player.bots = kept; // a restored backup brings back what they had
    assert.deepStrictEqual(at(2026, 9, 8, 9), thursday);
  } finally { Date.now = real; delete t.player.serverOptions; }
});
run('the_board_shows_the_place_of_last_week', () => {
  const { respondPartyRanking } = require('./routes-party-ranking');
  const board = () => call((res) => respondPartyRanking(t.partyDeps(), res, t.route('/ranking/lux'), '/ranking/lux')).luxRanking;
  const place = ({ rankingDatas }) => rankingDatas.find((row) => row.userData.user.userId === 1).rank;
  const real = Date.now, at = (...utc) => { Date.now = () => Date.UTC(...utc); return board(); };
  try {
    t.player.lux = 1000000;
    t.player.bots = { seed: 42 };
    assert.strictEqual(at(2026, 9, 11, 9).lastRank, 0); // a Sunday, their first day
    t.player.lux = 3000000;
    const sunday = place(board());
    assert.ok(sunday > 1 && sunday < 13);
    assert.strictEqual(at(2026, 9, 12, 9).lastRank, sunday);
    t.player.lux = 9000000000;
    const tuesday = at(2026, 9, 13, 9);
    assert.deepStrictEqual([tuesday.lastRank, place(tuesday)], [sunday, 1]);
    t.player.serverOptions = { ranking: 0 };
    assert.strictEqual(board().lastRank, 1, 'alone on the board, as in the official version');
  } finally { Date.now = real; delete t.player.serverOptions; }
});
console.log('test-bots-server: OK');
