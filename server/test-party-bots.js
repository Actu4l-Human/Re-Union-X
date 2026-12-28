#!/usr/bin/env node
'use strict';
const assert = require('assert');
const clock = require('./clock');
const { respondChat } = require('./routes-chat');
const { respondPartyRanking, routePartyRanking, LUX_KEYS, PARTY_KEYS } = require('./routes-party-ranking');
const run = (name, fn) => { fn(); console.log(`ok ${name}`); };
const now = '2026-11-30 09:00:00';
function world(withBots = true) {
  const player = { name: 'Player', lux: 1000000, week: 0 };
  const presents = [];
  const deps = {
    player, clock, ret: () => ({}), send: (_, code, body) => { assert.strictEqual(code, 200); return body; },
    realNow: () => Date.UTC(2026, 10, 30, 9), serverTime: () => now, serverTimeAt: (ms) => clock.fakeString(ms, 0),
    userObject: () => ({ userId: 1 }), userDetailData: () => ({}), userAvatarData: () => ({}),
    publicUrl: 'http://localhost', outTime: () => now, savePlayer() {}, addPresent: (...args) => presents.push(args),
    selfElement: (_, partyId) => ({ supportUserId: 1, partyId }), keyblade: () => ({}), weeklyLux: () => player.week, lastStoryQuest: () => 1,
  };
  if (withBots) Object.assign(deps, {
    recruit: { player, now: Date.UTC(2026, 10, 30, 9), day: 9000, wants: () => false, tell() {}, greet() {} },
    botMembers: (indexes, _, partyId) => indexes.map((i) => ({ supportUserId: 200000 + i, partyId, userRanking: { lux: 10 * i }, comment: 'Welcome' })),
    rivalParties: () => [2, 3].map((i) => ({ party: { partyId: 300000 + i }, lux: 400 * i })),
    botParties: (_, leads = [2, 3]) => leads.map((i) => ({ leaderIndex: i, members: [i, i + 3],
      party: { partyId: 300000 + i, name: `Group ${i}`, message: 'Welcome', leaderUserId: 200000 + i },
      partyLeader: { supportUserId: 200000 + i } })),
  });
  if (withBots) deps.botRows = () => Array.from({ length: 24 }, (_, i) => ({
    userData: { user: { userId: 200001 + i }, userDetail: {} }, userAvatar: {}, lux: 999989 + i,
  }));
  if (withBots) Object.assign(deps, { lastLuxRank: () => 14, lastPartyRank: () => 2 });
  const call = (path, body = {}) => respondPartyRanking(deps, {}, routePartyRanking(path), path, body);
  return { player, deps, call, presents };
}

run('lux_board', () => {
  for (const [path, key] of Object.entries(LUX_KEYS)) {
    const { rankingDatas: rows, lastRank } = world().call(path)[key];
    assert.strictEqual(rows.length, 25);
    assert.strictEqual(lastRank, 14);
    rows.forEach((r, i) => {
      assert.strictEqual(r.rank, i + 1);
      if (i) assert.ok(rows[i - 1].lux >= r.lux);
    });
    assert.strictEqual(rows[12].userData.user.userId, 1);
    assert.strictEqual(rows[13].lux, 1000000);
    assert.strictEqual(world(false).call(path)[key].lastRank, 1);
  }
});
run('party_board', () => {
  const shown = ({ call }, path = '/ranking/party') => {
    const board = call(path)[PARTY_KEYS[path]];
    assert.deepStrictEqual([board.rankingStatus, board.lastRank], [2, board.rankingDatas.length > 1 ? 2 : 0], 'no rivals, no place');
    return board.rankingDatas.map((row) => [row.rank, row.party.partyId, row.lux]);
  };
  const places = ({ call }) => [1, 300002, 300003].map((partyId) => call('/party/detail', { partyId }).rank); // «Party Ranking» in the window of each
  const w = world();
  assert.deepStrictEqual(shown(w), [[1, 300003, 1200], [2, 300002, 800]], 'without a party');
  assert.deepStrictEqual(places(w), [0, 2, 1]);
  w.call('/party/create');
  w.player.week = 800; // and the 10, 40 and 70 of the first three companions
  for (const path of Object.keys(PARTY_KEYS)) assert.deepStrictEqual(shown(w, path), [[1, 300003, 1200], [2, 1, 920], [3, 300002, 800]]);
  assert.deepStrictEqual([places(w), w.call('/party/detail').rank], [[2, 3, 1], 2], 'without a number it is the party of the player');
  w.player.week = 1080;
  assert.deepStrictEqual(shown(w), [[1, 1, 1200], [2, 300003, 1200], [3, 300002, 800]], 'a tie is yours');
  assert.deepStrictEqual(places(w), [1, 3, 2]);
  const alone = world(false);
  assert.deepStrictEqual(shown(alone), []);
  alone.call('/party/create');
  assert.deepStrictEqual(shown(alone), [[1, 1, 0]]);
  assert.deepStrictEqual(places(alone), [1, 0, 0]);
});
const apply = '/party/application/160310';
run('own_party_has_members', () => {
  const { call } = world();
  assert.strictEqual(call('/party/create').firstReward, 1);
  const { party, partyUserList } = call('/party/member/list');
  assert.deepStrictEqual(partyUserList.map((m) => m.supportUserId), [1, 200001, 200004, 200007]);
  assert.strictEqual(party.memberCount, 4);
  assert.strictEqual(party.leaderUserId, 1);
});
run('without_bot_deps', () => {
  const { call } = world(false);
  call('/party/create');
  const { party, partyUserList } = call('/party/member/list');
  assert.strictEqual(partyUserList.length, 1);
  assert.strictEqual(party.memberCount, 1);
});
run('immediate_agreement_survives_retry', () => {
  const { call, deps, presents } = world();
  const request = { partyId: 300002, message: 'Let me join!' };
  const joined = call(apply, request);
  const { partyApplicantId } = joined.partyApplicant;
  assert.deepStrictEqual(joined.partyApplicant, {
    userId: 1, partyId: 300002, message: 'Let me join!', status: 1, applicationDate: now, agreeDate: now, partyApplicantId,
  });
  assert.ok(Number.isSafeInteger(partyApplicantId) && partyApplicantId > 0);
  assert.strictEqual(joined.party.message, 'Welcome');
  assert.strictEqual(joined.userParty.isJoin, 1);
  deps.serverTime = () => '2026-11-30 09:01:00';
  deps.realNow = () => Date.UTC(2026, 10, 30, 9, 1);
  deps.onPartyChange = () => assert.fail('retry must not reset weekly counters');
  deps.greet = () => assert.fail('retry must not repeat the greeting');
  const retry = call(apply, request);
  assert.strictEqual(retry.failedStatus, 0);
  assert.deepStrictEqual(retry.partyApplicant, joined.partyApplicant);
  assert.deepStrictEqual(retry.userParty, joined.userParty);
  assert.strictEqual(retry.firstReward, 0);
  assert.deepStrictEqual(presents, [[2, 0, 100, 'First Party Bonus']]);
});
run('search_and_join', () => {
  const { call, deps } = world();
  const results = call('/party/search/active').partyList;
  assert.deepStrictEqual(results.map((x) => [x.party.partyId, x.partyLeader.supportUserId]), [[300002, 200002], [300003, 200003]]);
  for (const row of results) assert.deepStrictEqual(Object.keys(row).sort(), ['party', 'partyLeader']);
  const out = call(apply, { partyId: results[0].party.partyId });
  assert.strictEqual(out.failedStatus, 0);
  assert.strictEqual(out.partyApplicant.message, '');
  assert.strictEqual(out.firstReward, 1);
  assert.strictEqual(out.userParty.isLeader, 0);
  assert.strictEqual(out.party.leaderUserId, 200002);
  assert.strictEqual(call('/party/login').partyLeader.supportUserId, 200002);
  assert.ok(call('/party/member/list').partyUserList.every((x) => x.partyId === 300002));
  assert.strictEqual(call('/party/update', { name: 'Changed' }).party.name, 'Group 2');
  assert.deepStrictEqual(call('/party/search/active').partyList, []);
  const refused = call(apply, { partyId: 300003 });
  assert.strictEqual(refused.failedStatus, 1);
  assert.strictEqual(refused.firstReward, 0);
  assert.strictEqual(refused.partyApplicant.partyApplicantId, 0);
  assert.strictEqual(refused.partyApplicant.partyId, 300003);
  assert.deepStrictEqual(refused.userParty, out.userParty);
  assert.deepStrictEqual(refused.party, out.party);
  assert.strictEqual(call('/party/login').partyLeader.supportUserId, 200002);
  delete deps.botMembers;
  const solo = call('/party/login');
  assert.strictEqual(solo.party.memberCount, 1);
  assert.strictEqual(solo.partyLeader.supportUserId, 1);
  assert.strictEqual(solo.userParty.isLeader, 1);
  assert.strictEqual(call('/party/update', { name: 'Solo' }).party.name, 'Solo');
});
run('the_filters_of_the_search', () => {
  const { call, deps } = world();
  const group = (partyId, playStyle, rank, agreeType, memberCount) => ({ party: { partyId, playStyle, rank, agreeType, memberCount }, partyLeader: {} });
  deps.botParties = () => [group(1, 1, 3, 3, 1), group(2, 3, 3, 2, 10), group(3, 3, 5, 3, 11), group(4, 2, 1, 3, 29)];
  const found = (filter) => call('/party/search/active', filter).partyList.map((row) => row.party.partyId);
  assert.deepStrictEqual(found({ playStyle: 0, rank: 0, agreeType: 0, memberCount: 0 }), [1, 2, 3, 4], '0 is Any');
  assert.deepStrictEqual(found({ playStyle: 3 }), [2, 3]);
  assert.deepStrictEqual(found({ rank: 3 }), [1, 2]);
  assert.deepStrictEqual(found({ agreeType: 3 }), [1, 3, 4]);
  assert.deepStrictEqual([1, 2, 3].map((memberCount) => found({ memberCount })), [[1, 2], [3], [4]], '1 to 10, 11 to 20 and 21 to 29');
  assert.deepStrictEqual(found({ playStyle: 3, rank: 5, agreeType: 3, memberCount: 2 }), [3], 'all of them together');
  assert.deepStrictEqual(found({ playStyle: 1, rank: 5 }), []);
});
run('existing_party_keeps_weekly_progress', () => {
  const { call, deps, player, presents } = world();
  player.party = { name: 'Original', createDate: 123 };
  deps.onPartyChange = () => assert.fail('existing membership must not restart weekly counters');
  assert.strictEqual(call('/party/login').party.memberCount, 4);
  assert.strictEqual(call('/party/member/list').partyUserList.length, 4);
  assert.deepStrictEqual(presents, []);
});
run('refused_application_preserves_own_party', () => {
  const { call, deps } = world();
  const mine = call('/party/create', { name: 'Mine' });
  deps.onPartyChange = () => assert.fail('refusal must not reset weekly counters');
  for (const partyId of [1, 300002]) {
    const refused = call(apply, { partyId });
    assert.strictEqual(refused.failedStatus, 1);
    assert.deepStrictEqual(refused.userParty, mine.userParty);
    assert.deepStrictEqual(refused.party, mine.party);
  }
});
run('apply_unknown_or_unavailable_party', () => {
  for (const [withBots, partyId] of [[true, 5], [false, 300002], [true, undefined], [true, [300002]]]) {
    const { call, player, presents, deps } = world(withBots);
    if (!withBots) assert.deepStrictEqual(call('/party/search/active').partyList, []);
    deps.onPartyChange = () => assert.fail('refusal must not reset weekly counters');
    const refused = call(apply, { partyId, message: 'Hello' });
    assert.strictEqual(refused.failedStatus, 1);
    assert.strictEqual(refused.firstReward, 0);
    assert.deepStrictEqual(refused.partyApplicant, {
      userId: 1, partyId: typeof partyId === 'number' ? partyId : 0, message: 'Hello', status: 0,
      applicationDate: now, agreeDate: now, partyApplicantId: 0,
    });
    assert.strictEqual(refused.userParty.isJoin, 0);
    assert.strictEqual(refused.userParty.partyId, 0);
    assert.strictEqual(refused.party.partyId, 0);
    assert.strictEqual(refused.party.memberCount, 0);
    assert.strictEqual(player.party, undefined);
    assert.deepStrictEqual(presents, []);
  }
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
    if (reply) Object.assign(deps, { botReply: () => ({ userId: 200001, text: 'Hello' }), isMember: (id) => id === 200001 });
    let out;
    const res = { writeHead(code) { assert.strictEqual(code, 200); }, end(buf) { out = JSON.parse(buf); } };
    respondChat(deps, res, 'chatsvc', 'POST', '/chatsvc/chat/message/1/0', { messageData: 'Hi' });
    respondChat(deps, res, 'chatsvc', 'GET', '/chatsvc/chat/message/1');
    assert.deepStrictEqual(out.entry.map((m) => m.nickName), reply ? ['1', '200001'] : ['1']);
    assert.deepStrictEqual(out.entry.map((m) => m.messageData), reply ? ['Hi', 'Hello'] : ['Hi']);
  }
});
console.log('test-party-bots: OK');
