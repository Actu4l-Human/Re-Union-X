#!/usr/bin/env node
'use strict';
// Recruiting for a party of one's own, as the client sees it: requests to join, invitations in both directions, removing and promoting
const assert = require('assert');
const { respondPartyRanking, routePartyRanking } = require('./routes-party-ranking');
const { newDay } = require('./party-recruit');
const run = (name, fn) => { fn(); console.log(`ok ${name}`); };

const START = Date.UTC(2026, 10, 30, 9), MINUTE = 60000, DAY = 1440 * MINUTE;
const APPLY = '/party/application/160310', OFFER = '/party/invite/offer/170119', AGREE = '/party/offer/agree/170119';
const DECLINE = 1, MANUAL = 2, AUTO = 3;
const id = (index) => 200000 + index, indexOf = (userId) => userId - 200000;

/** a player and 24 companions; wants: who would come. at(day, minutes) moves the clock and lets the days in between pass */
function world({ party, wants = () => true } = {}) {
  const player = { name: 'Player', lux: 0, ...(party && { party }) }, told = [], presents = [], saved = { times: 0 };
  let day = 0, minutes = 0;
  const now = () => START + day * DAY + minutes * MINUTE;
  const recruit = () => ({ player, now: now(), day: 9000 + day, wants: (index) => wants(index), tell: (...what) => told.push(what), greet: () => told.push(['greet']) });
  const deps = () => ({
    player, recruit: recruit(), ret: () => ({}), realNow: now, serverTime: () => 'now', outTime: (ms) => `at ${(ms - START) / MINUTE}`,
    send: (_, code, body) => (code === 200 ? body : { code, text: body.ret.error }), savePlayer: () => { saved.times += 1; },
    addPresent: (...args) => presents.push(args), selfElement: (_, partyId) => ({ supportUserId: 1, partyId }), keyblade: () => ({}), weeklyLux: () => 0, lastStoryQuest: () => 1,
    botMembers: (indexes, _, partyId) => indexes.map((i) => ({ supportUserId: id(i), userName: `C${i}`, level: 15 * i, partyId, userRanking: { lux: 0 } })),
    botParties: (_, leads = [2, 3]) => leads.map((lead) => ({ leaderIndex: lead, members: [lead, lead + 3], partyLeader: { supportUserId: id(lead) },
      party: { partyId: 300000 + lead, name: `Group ${lead}`, message: '', leaderUserId: id(lead) } })),
  });
  const call = (path, body = {}) => respondPartyRanking(deps(), {}, routePartyRanking(path), path, body);
  return {
    player, told, presents, saved, call,
    at(toDay, toMinutes = 0) {
      minutes = toMinutes;
      while (day < toDay) { day += 1; newDay(recruit()); }
      day = toDay;
    },
    found: (agreeType = MANUAL) => call('/party/create', { name: 'Mine', agreeType }),
    members: () => call('/party/member/list').partyUserList.slice(1).map((m) => indexOf(m.supportUserId)),
    asking: () => call('/party/applicant/list').partyApplicants.map((a) => indexOf(a.userId)),
    invited: () => call('/party/invite/list').partyOffers.map((o) => indexOf(o.userId)),
    search: (level = 0) => call('/party/invite/search', { level }).partyUserList.map((m) => indexOf(m.supportUserId)),
    news: () => call('/party/notice'),
  };
}

run('a_party_starts_with_three_and_a_request', () => {
  const w = world(), { party } = w.found();
  assert.strictEqual(party.memberCount, 4);
  assert.deepStrictEqual(w.members(), [1, 4, 7]);
  assert.deepStrictEqual(w.told, [['greet']]);
  assert.strictEqual(w.news().hasNewApplicant, 1);
  const { partyApplicants, partyUserList } = w.call('/party/applicant/list'), [asked] = partyApplicants;
  assert.strictEqual(partyApplicants.length, 1);
  assert.deepStrictEqual(partyUserList.map((m) => m.supportUserId), [asked.userId]);
  assert.ok(![1, 4, 7, 2, 3].includes(indexOf(asked.userId)), 'neither a member nor the leader of another party');
  assert.deepStrictEqual([asked.partyId, asked.status, asked.applicationDate], [1, 0, 'at 0']);
  assert.ok(asked.message && asked.partyApplicantId > 0);
  assert.strictEqual(w.news().hasNewApplicant, 0, 'the player has seen it');
  assert.strictEqual(w.asking().length, 1, 'but not answered it');
});
run('accept_a_request', () => {
  const w = world();
  w.found();
  const { partyApplicantId, userId } = w.call('/party/applicant/list').partyApplicants[0];
  const out = w.call('/party/applicant/agree', { partyApplicantId });
  assert.deepStrictEqual([out.failedStatus, out.partyApplicant.status, out.party.memberCount, out.userParty.isLeader], [0, 1, 5, 1]);
  assert.ok(w.members().includes(indexOf(userId)));
  assert.deepStrictEqual(w.asking(), []);
  assert.deepStrictEqual(w.news().newcomerUsers, [], 'no news: the player did it');
  assert.ok(w.saved.times > 0);
  const again = w.call('/party/applicant/agree', { partyApplicantId });
  assert.strictEqual(again.code, 400);
  assert.ok(again.text);
});
run('decline_a_request', () => {
  let only;
  const w = world({ wants: (index) => !only || index === only });
  w.found();
  const { partyApplicantId, userId } = w.call('/party/applicant/list').partyApplicants[0];
  only = indexOf(userId);
  assert.strictEqual(w.call('/party/applicant/reject', { partyApplicantId }).partyApplicant.status, 2);
  assert.ok(!w.members().includes(only));
  w.at(6);
  assert.deepStrictEqual(w.asking(), [], 'not again within a week');
  w.at(30);
  assert.deepStrictEqual(w.asking(), [only]);
});
run('approval', () => {
  const closed = world();
  closed.found(DECLINE);
  closed.at(30);
  assert.deepStrictEqual([closed.asking(), closed.members()], [[], [1, 4, 7]]);
  const open = world();
  open.found(AUTO);
  const [fourth] = open.members().filter((index) => ![1, 4, 7].includes(index));
  assert.ok(fourth);
  assert.deepStrictEqual(open.asking(), []);
  const [news] = open.news().newcomerUsers;
  assert.deepStrictEqual([news.userId, news.userName], [id(fourth), `C${fourth}`]);
  assert.ok(news.joinDate && news.message);
  assert.deepStrictEqual(open.news().newcomerUsers, [], 'told once');
  assert.deepStrictEqual(open.told.at(-1), ['joined', fourth]);
  open.at(10);
  assert.ok(open.members().length > 5);
  for (const day of [90, 120]) { open.at(day); assert.strictEqual(open.members().length, 8, 'while there is room'); }
  assert.strictEqual(open.asking().length, 3);
});
run('whoever_waits_is_in_once_nobody_has_to_ask', () => {
  const w = world();
  w.found();
  w.at(60);
  const waiting = w.asking();
  assert.strictEqual(waiting.length, 3);
  w.call('/party/update', { agreeType: AUTO });
  assert.deepStrictEqual(w.news().newcomerUsers.map((u) => indexOf(u.userId)), waiting);
  assert.deepStrictEqual([w.members(), w.asking()], [[1, 4, 7, ...waiting], []]);
});
run('room_for_eight', () => {
  const w = world(), full = (out) => assert.ok(out.code === 400 && /full/.test(out.text), JSON.stringify(out));
  w.found();
  const [asked] = w.asking(), agree = (index) => w.call('/party/applicant/agree', { partyApplicantId: id(index) });
  const five = w.search().slice(0, 5);
  for (const index of five) assert.strictEqual(w.call(OFFER, { userId: id(index) }).failedStatus, 0);
  full(w.call(OFFER, { userId: id(w.search()[0]) }));
  full(w.call(OFFER, { userId: id(asked) }));
  full(agree(asked));
  assert.deepStrictEqual([w.members(), w.asking(), w.invited()], [[1, 4, 7], [asked], five], 'nothing has changed');
  w.call('/party/invite/cancel', { partyOfferId: id(five[0]) });
  assert.strictEqual(agree(asked).party.memberCount, 5);
  w.at(0, 31);
  assert.strictEqual(w.members().length, 8);
  w.at(60);
  const [next] = w.asking();
  full(agree(next));
  w.call('/party/member/expel', { expelId: id(1) });
  assert.strictEqual(agree(next).party.memberCount, 9);
});
run('somebody_asks_on_every_other_day', () => {
  const w = world();
  w.found();
  for (let day = 1; day <= 60; day++) w.at(day);
  assert.strictEqual(w.asking().length, 3, 'no more until the player has answered');
  let came = 0;
  const v = world();
  v.found(DECLINE);
  v.call('/party/update', { agreeType: MANUAL });
  for (let day = 1; day <= 24; day++) {
    v.at(day);
    for (const { partyApplicantId } of v.call('/party/applicant/list').partyApplicants) { v.call('/party/applicant/reject', { partyApplicantId }); came += 1; }
  }
  assert.ok(came >= 7 && came <= 17, `${came} in 24 days`);
});
run('invite_somebody', () => {
  const w = world();
  w.found(DECLINE);
  const free = w.search();
  assert.strictEqual(free.length, 24 - 3 - 2);
  assert.ok(![1, 2, 3, 4, 7].some((index) => free.includes(index)));
  assert.deepStrictEqual(free.slice(0, 5), [10, 13, 16, 19, 22], 'first those without a party');
  assert.strictEqual(w.call(OFFER, { userId: id(13), message: 'Join us!' }).failedStatus, 0);
  assert.ok(!w.search().includes(13));
  const { partyOffers: [sent], partyUserList } = w.call('/party/invite/list');
  assert.deepStrictEqual([sent.userId, sent.partyId, sent.message, sent.status, sent.offerDate], [id(13), 1, 'Join us!', 0, 'at 0']);
  assert.deepStrictEqual(partyUserList.map((m) => m.supportUserId), [id(13)]);
  w.at(0, 1);
  assert.deepStrictEqual([w.invited(), w.news().newcomerUsers], [[13], []], 'an answer takes a while');
  w.at(0, 31);
  const [news] = w.news().newcomerUsers;
  assert.strictEqual(news.userId, id(13));
  assert.deepStrictEqual([w.invited(), w.members()], [[], [1, 4, 7, 13]]);
});
run('the_game_announces_three_new_members_at_a_time', () => {
  const w = world();
  w.found(DECLINE);
  for (const index of [10, 13, 16, 19, 22]) w.call(OFFER, { userId: id(index) });
  w.at(0, 31);
  assert.deepStrictEqual([w.news(), w.news(), w.news()].map(({ newcomerUsers }) => newcomerUsers.length), [3, 2, 0]);
});
run('an_invitation_can_be_turned_down', () => {
  const w = world({ wants: (index) => ![5, 6].includes(index) });
  w.found(DECLINE);
  for (const index of [5, 6]) w.call(OFFER, { userId: id(index) });
  w.at(0, 31);
  assert.deepStrictEqual([w.invited(), w.members(), w.news().newcomerUsers], [[], [1, 4, 7], []]);
  assert.deepStrictEqual(w.told.slice(1), [['refused', 5, 6]], 'together');
  assert.ok(w.search().includes(5), 'the player can try again');
  w.call(OFFER, { userId: id(5) });
  w.at(0, 62);
  assert.deepStrictEqual([w.invited(), w.told.at(-1)], [[], ['refused', 5]]);
});
run('cancel_an_invitation', () => {
  const w = world();
  w.found(DECLINE);
  w.call(OFFER, { userId: id(13) });
  const { partyOfferId } = w.call('/party/invite/list').partyOffers[0];
  assert.strictEqual(w.call('/party/invite/cancel', { partyOfferId }).partyOffer.userId, id(13));
  w.at(0, 31);
  assert.deepStrictEqual([w.invited(), w.members()], [[], [1, 4, 7]]);
  assert.strictEqual(w.call('/party/invite/cancel', { partyOfferId }).code, 400);
});
run('inviting_somebody_who_asked_is_a_yes', () => {
  const w = world();
  w.found();
  const [index] = w.asking();
  assert.strictEqual(w.call(OFFER, { userId: id(index) }).failedStatus, 0);
  assert.ok(w.members().includes(index));
  assert.deepStrictEqual([w.asking(), w.invited()], [[], []]);
});
run('who_cannot_be_invited', () => {
  const w = world();
  w.found(DECLINE);
  for (const userId of [id(1), id(2), id(3), id(25), 1, undefined]) assert.strictEqual(w.call(OFFER, { userId }).code, 400, `${userId}`);
  assert.deepStrictEqual(w.invited(), []);
});
run('level_filter', () => {
  const w = world(); // companion n has level 15 n
  w.found(DECLINE);
  assert.deepStrictEqual(w.search(1), []);
  assert.deepStrictEqual(w.search(2).sort((a, b) => a - b), [5, 6], '51 to 100');
  assert.deepStrictEqual(w.search(7).sort((a, b) => a - b), [21, 22, 23, 24], '301 and more');
});
run('remove_members', () => {
  const w = world({ wants: () => false });
  w.found();
  const out = w.call('/party/member/expel', { expelId: id(4) });
  assert.deepStrictEqual([out.party.memberCount, out.userParty.isLeader], [3, 1]);
  assert.deepStrictEqual(w.members(), [1, 7]);
  assert.ok(w.search().includes(4));
  for (const index of [1, 7]) w.call('/party/member/expel', { expelId: id(index) });
  w.at(20);
  assert.strictEqual(w.call('/party/login').party.memberCount, 1, 'nobody comes back on their own');
  assert.strictEqual(w.call('/party/member/expel', { expelId: id(4) }).code, 400);
});
run('promote_and_demote', () => {
  const w = world();
  w.found();
  assert.deepStrictEqual(w.call('/party').party.adminUserIds, []);
  assert.deepStrictEqual(w.call('/party/admin/appoint', { appointId: id(4) }).party.adminUserIds, [id(4)]);
  assert.deepStrictEqual(w.call('/party/admin/appoint', { appointId: id(4) }).party.adminUserIds, [id(4)]);
  assert.deepStrictEqual(w.call('/party/admin/dismiss', { dismissId: id(4) }).party.adminUserIds, []);
  w.call('/party/admin/appoint', { appointId: id(4) });
  assert.deepStrictEqual(w.call('/party/member/expel', { expelId: id(4) }).party.adminUserIds, []);
});
run('the_player_stays_the_leader', () => {
  const w = world(), { party } = w.found();
  const out = w.call('/party/leader/change', { appointId: id(4) });
  assert.strictEqual(out.code, 400);
  assert.ok(out.text);
  assert.deepStrictEqual(w.call('/party').party, party);
});
run('another_party_invites_the_player_once_a_week', () => {
  const w = world();
  w.at(1);
  assert.strictEqual(w.news().hasNewOffer, 1);
  const { partyOffers: [offer], partyList: [from] } = w.call('/party/offer/list');
  assert.deepStrictEqual([offer.userId, offer.partyId, offer.status], [1, from.party.partyId, 0]);
  assert.strictEqual(from.partyLeader.supportUserId, from.party.leaderUserId);
  assert.ok(offer.message);
  assert.strictEqual(w.news().hasNewOffer, 0);
  w.call('/party/offer/reject', { partyOfferId: offer.partyOfferId });
  assert.deepStrictEqual(w.call('/party/offer/list'), { ret: {}, partyOffers: [], partyList: [] });
  w.at(7);
  assert.strictEqual(w.news().hasNewOffer, 0);
  w.at(8);
  assert.strictEqual(w.news().hasNewOffer, 1);
  w.at(10, 1439);
  assert.strictEqual(w.call('/party/offer/list').partyOffers.length, 1);
  w.at(11);
  assert.deepStrictEqual(w.call('/party/offer/list').partyOffers, [], 'gone after 72 hours');
});
run('accept_an_invitation', () => {
  const w = world();
  w.at(1);
  const { partyOffers: [first] } = w.call('/party/offer/list');
  const out = w.call(AGREE, { partyOfferId: first.partyOfferId });
  assert.deepStrictEqual([out.failedStatus, out.userParty.isLeader, out.party.partyId, out.partyOffer.status], [0, 0, first.partyId, 1]);
  assert.deepStrictEqual(w.presents, [[2, 0, 100, 'First Party Bonus']]);
  assert.strictEqual(w.call(AGREE, { partyOfferId: first.partyOfferId }).code, 400);
  w.at(8);
  const { partyOffers: [second] } = w.call('/party/offer/list');
  assert.notStrictEqual(second.partyId, first.partyId, 'the other one');
  const refused = w.call(AGREE, { partyOfferId: second.partyOfferId });
  assert.ok(refused.code === 400 && /leave your party/.test(refused.text), 'not as a member of a party');
  assert.strictEqual(w.call('/party').party.partyId, first.partyId);
  w.call('/party/leave');
  assert.strictEqual(w.call(AGREE, { partyOfferId: second.partyOfferId }).party.partyId, second.partyId, 'it is still open');
  assert.strictEqual(w.presents.length, 1);
});
run('a_leader_gets_no_invitations', () => {
  const w = world();
  w.at(1);
  const { partyOfferId } = w.call('/party/offer/list').partyOffers[0];
  w.found();
  assert.deepStrictEqual([w.news().hasNewOffer, w.call('/party/offer/list').partyOffers], [0, []]);
  assert.strictEqual(w.call(AGREE, { partyOfferId }).code, 400);
  w.at(30);
  assert.strictEqual(w.news().hasNewOffer, 0);
  assert.strictEqual(w.call('/party').userParty.isLeader, 1);
});
run('a_member_cannot_recruit', () => {
  const w = world();
  w.call(APPLY, { partyId: 300002 });
  assert.deepStrictEqual([w.search(), w.asking(), w.invited()], [[], [], []]);
  for (const [path, body] of [[OFFER, { userId: id(13) }], ['/party/member/expel', { expelId: id(5) }], ['/party/admin/appoint', { appointId: id(5) }],
    ['/party/leader/change', { appointId: id(5) }]]) assert.strictEqual(w.call(path, body).code, 400, path);
  assert.deepStrictEqual(w.members(), [2, 5]);
});
run('a_party_from_before', () => {
  const party = (members) => ({ name: 'Old', message: '', playStyle: 0, agreeType: 0, createDate: 5, ...(members && { members }) });
  const full = world({ party: party([1, 4, 7, 10, 13, 16, 19, 22]) });
  assert.deepStrictEqual(full.members(), [1, 4, 7, 10, 13, 16, 19, 22]);
  assert.deepStrictEqual([full.asking().length, full.told], [1, []]);
  for (const members of [undefined, []]) assert.deepStrictEqual(world({ party: party(members) }).members(), [1, 4, 7]);
});
run('without_companions', () => {
  const player = { name: 'Player', party: { name: 'Mine', createDate: 5 } };
  const deps = { player, ret: () => ({}), realNow: () => START, serverTime: () => 'now', outTime: () => 'then', send: (_, code, body) => (code === 200 ? body : { code }), savePlayer: assert.fail };
  const call = (path, body = {}) => respondPartyRanking(deps, {}, routePartyRanking(path), path, body);
  assert.deepStrictEqual(call('/party/notice'), { ret: {}, hasNewOffer: 0, isApply: 0, hasNewApplicant: 0, isNewLeader: 0, newcomerUsers: [] });
  assert.deepStrictEqual(call('/party/applicant/list'), { ret: {}, partyApplicants: [], partyUserList: [] });
  assert.deepStrictEqual(call('/party/invite/search'), { ret: {}, partyUserList: [] });
  assert.deepStrictEqual(call('/party/invite/list'), { ret: {}, partyOffers: [], partyUserList: [] });
  assert.deepStrictEqual(call('/party/offer/list'), { ret: {}, partyOffers: [], partyList: [] });
  assert.strictEqual(call(OFFER, { userId: id(5) }).code, 400);
});
run('everybody_is_in_one_place', () => {
  const w = world({ wants: (index) => index % 5 !== 0 });
  w.found();
  for (let day = 1; day <= 60; day++) {
    w.at(day);
    const members = w.members(), asking = w.asking(), invited = w.invited(), all = [...members, ...asking, ...invited, ...w.search(), 2, 3];
    assert.deepStrictEqual([...all].sort((a, b) => a - b), Array.from({ length: 24 }, (_, k) => k + 1), `day ${day}`);
    const pick = (list) => list[day % list.length];
    if (day % 3 === 0 && asking.length) w.call(`/party/applicant/${day % 2 ? 'agree' : 'reject'}`, { partyApplicantId: id(pick(asking)) });
    if (day % 4 === 0) w.call(OFFER, { userId: id(pick(w.search())) });
    if (day % 7 === 0 && members.length) w.call('/party/member/expel', { expelId: id(pick(members)) });
    assert.ok(w.news().newcomerUsers.length <= 3);
  }
  assert.ok(w.members().length > 3);
});
console.log('test-party-recruit: OK');
