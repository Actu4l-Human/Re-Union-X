#!/usr/bin/env node
'use strict';
const assert = require('assert');
const clock = require('./clock');
const { respondChat } = require('./routes-chat');
const { respondPartyRanking, routePartyRanking, LUX_KEYS } = require('./routes-party-ranking');
const run = (name, fn) => { fn(); console.log(`ok ${name}`); };
const now = '2026-11-30 09:00:00';
function world(withBots = true) {
  const player = { name: 'Player', lux: 1000000 };
  const presents = [];
  const deps = {
    player, clock, ret: () => ({}), send: (_, code, body) => { assert.strictEqual(code, 200); return body; },
    realNow: () => Date.UTC(2026, 10, 30, 9), serverTime: () => now, serverTimeAt: (ms) => clock.fakeString(ms, 0),
    userObject: () => ({ userId: 1 }), userDetailData: () => ({}), userAvatarData: () => ({}),
    publicUrl: 'http://localhost', outTime: () => now, savePlayer() {}, addPresent: (...args) => presents.push(args),
    selfElement: (_, partyId) => ({ supportUserId: 1, partyId }), keyblade: () => ({}), weeklyLux: () => 0, lastStoryQuest: () => 1,
  };
  if (withBots) Object.assign(deps, {
    recruits: () => [1, 4, 7, 10, 13, 16, 19, 22],
    botMembers: (indexes, _, partyId) => indexes.map((i) => ({ supportUserId: 200000 + i, partyId })),
    botParties: () => [2, 3].map((i) => ({ leaderIndex: i, members: [i, i + 3],
      party: { partyId: 300000 + i, name: `Group ${i}`, message: 'Welcome', leaderUserId: 200000 + i },
      partyLeader: { supportUserId: 200000 + i } })),
  });
  if (withBots) deps.botRows = () => Array.from({ length: 24 }, (_, i) => ({
    userData: { user: { userId: 200001 + i }, userDetail: {} }, userAvatar: {}, lux: 999989 + i,
  }));
  const call = (path, body = {}) => respondPartyRanking(deps, {}, routePartyRanking(path), path, body);
  return { player, deps, call, presents };
}

run('lux_board', () => {
  for (const [path, key] of Object.entries(LUX_KEYS)) {
    const { rankingDatas: rows, lastRank } = world().call(path)[key];
    assert.strictEqual(rows.length, 25);
    assert.strictEqual(lastRank, 25);
    rows.forEach((r, i) => {
      assert.strictEqual(r.rank, i + 1);
      if (i) assert.ok(rows[i - 1].lux >= r.lux);
    });
    assert.strictEqual(rows[12].userData.user.userId, 1);
    assert.strictEqual(rows[13].lux, 1000000);
    assert.strictEqual(world(false).call(path)[key].lastRank, 1);
  }
  assert.deepStrictEqual(world().call('/ranking/party').partyRanking.rankingDatas, []);
});
const apply = '/party/application/160310';
run('own_party_has_members', () => {
  const { call } = world();
  assert.strictEqual(call('/party/create').firstReward, 1);
  const { party, partyUserList } = call('/party/member/list');
  assert.strictEqual(partyUserList.length, 9);
  assert.strictEqual(partyUserList[0].supportUserId, 1);
  assert.strictEqual(party.memberCount, 9);
  assert.strictEqual(party.leaderUserId, 1);
});
run('without_bot_deps', () => {
  const { call } = world(false);
  call('/party/create');
  const { party, partyUserList } = call('/party/member/list');
  assert.strictEqual(partyUserList.length, 1);
  assert.strictEqual(party.memberCount, 1);
});
run('search_and_join', () => {
  const { call, deps } = world();
  const results = call('/party/search/active').partyList;
  assert.deepStrictEqual(results, []);
  const out = call(apply, { partyId: 300002 });
  assert.strictEqual(out.failedStatus, 0);
  assert.deepStrictEqual(out.partyApplicant, {});
  assert.strictEqual(out.firstReward, 1);
  assert.strictEqual(out.userParty.isLeader, 0);
  assert.strictEqual(out.party.leaderUserId, 200002);
  assert.strictEqual(call('/party/login').partyLeader.supportUserId, 200002);
  assert.ok(call('/party/member/list').partyUserList.every((x) => x.partyId === 300002));
  assert.strictEqual(call('/party/update', { name: 'Changed' }).party.name, 'Group 2');
  assert.deepStrictEqual(call('/party/search/active').partyList, []);
  assert.strictEqual(call(apply, { partyId: 300003 }).failedStatus, 1);
  delete deps.botMembers;
  const solo = call('/party/login');
  assert.strictEqual(solo.party.memberCount, 1);
  assert.strictEqual(solo.partyLeader.supportUserId, 1);
  assert.strictEqual(solo.userParty.isLeader, 1);
  assert.strictEqual(call('/party/update', { name: 'Solo' }).party.name, 'Solo');
});
run('existing_party_keeps_weekly_progress', () => {
  const { call, deps, player, presents } = world();
  player.party = { name: 'Original', createDate: 123 };
  deps.onPartyChange = () => assert.fail('existing membership must not restart weekly counters');
  assert.strictEqual(call('/party/login').party.memberCount, 9);
  assert.strictEqual(call('/party/member/list').partyUserList.length, 9);
  assert.deepStrictEqual(presents, []);
});
run('apply_unknown_party', () => {
  const { call, player } = world();
  const refused = call(apply, { partyId: 5 });
  assert.strictEqual(refused.failedStatus, 1);
  assert.deepStrictEqual(refused.partyApplicant, {});
  assert.deepStrictEqual(refused.party, {});
  assert.strictEqual(player.party, undefined);
});
run('leave', () => {
  const { call, player, presents } = world();
  call(apply, { partyId: 300003 });
  call('/party/leave');
  assert.strictEqual(player.party, undefined);
  assert.strictEqual(call('/party/create').firstReward, 0);
  assert.deepStrictEqual(presents, [[2, 0, 100, 'First Party Bonus']]);
});
run('chat_reply', () => {
  for (const reply of [true, false]) {
    const { call, deps } = world();
    call('/party/create');
    if (reply) deps.botReply = () => ({ userId: 200001, text: 'Hello' });
    let out;
    const res = { writeHead(code) { assert.strictEqual(code, 200); }, end(buf) { out = JSON.parse(buf); } };
    respondChat(deps, res, 'chatsvc', 'POST', '/chatsvc/chat/message/1/0', { messageData: 'Hi' });
    respondChat(deps, res, 'chatsvc', 'GET', '/chatsvc/chat/message/1');
    assert.deepStrictEqual(out.entry.map((m) => m.nickName), reply ? ['1', '200001'] : ['1']);
    assert.deepStrictEqual(out.entry.map((m) => m.messageData), reply ? ['Hi', 'Hello'] : ['Hi']);
  }
});
console.log('test-party-bots: OK');
