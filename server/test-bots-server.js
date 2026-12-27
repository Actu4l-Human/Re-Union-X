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
const { respondPartyRanking } = require('./routes-party-ranking');
const request = (path, body) => call((res) => respondPartyRanking(t.partyDeps(), res, t.route(path), path, body));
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
  assert.ok(members.some((m) => m.supportUserId === t.botReply('Hi', 2).userId));
  assert.strictEqual(request('/ranking/lux').luxRanking.rankingDatas[12].userData.user.userId, 1);
  request('/party/leave');
  assert.strictEqual(request('/party/create', { name: 'Mine' }).party.memberCount, 9);
  assert.strictEqual(t.player.chat.messages.at(-1).userId, 200001);
});
run('companions_gain_lux_on_their_own', () => {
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
  const board = () => request('/ranking/lux').luxRanking;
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
run('companions_move_on_in_the_story', () => {
  const quests = () => request('/party/member/list').partyUserList.filter((m) => t.botById(m.supportUserId)).map((m) => m.lastStageId);
  const real = Date.now, at = (...utc) => { Date.now = () => Date.UTC(...utc); return quests(); };
  try {
    t.player.lux = 1000000;
    t.player.bots = { seed: 42 };
    const before = at(2026, 9, 7, 9), after = at(2026, 9, 14, 9);
    assert.strictEqual(before.length, 8);
    assert.ok(new Set(before).size > 4, `quests ${before}`);
    assert.ok(after.every((q, i) => q >= before[i]) && after.some((q, i) => q > before[i]), `quests ${before} -> ${after}`);
    t.player.lux = 3e16;
    t.player.bots = { seed: 42 };
    assert.deepStrictEqual(new Set(quests()), new Set([979]), 'the story ends at Quest 979');
  } finally { Date.now = real; }
});
run('parties_compete_by_the_lux_of_the_week', () => {
  const board = () => request('/ranking/party').partyRanking.rankingDatas, ids = () => board().map((row) => row.party.partyId).sort();
  const memberSum = () => request('/party/member/list').partyUserList.reduce((sum, m) => sum + m.userRanking.lux, 0);
  const real = Date.now;
  try {
    Date.now = () => Date.UTC(2026, 9, 7, 9); // a Wednesday
    t.player.lux = 1000000;
    t.player.bots = { seed: 42 };
    t.botProfiles();
    Date.now = () => Date.UTC(2026, 9, 9, 9);
    t.player.weeklyLux = { period: require('./clock').weekIndex(Date.now()), lux: 5000 };
    const rows = board(), mine = rows.find((row) => row.party.partyId === 1);
    assert.deepStrictEqual(ids(), [1, 300002, 300003]);
    assert.deepStrictEqual(mine.party, request('/party').party);
    assert.deepStrictEqual(Object.keys(rows.find((row) => row !== mine).party).sort(), Object.keys(mine.party).sort());
    assert.strictEqual(mine.lux, memberSum());
    assert.ok(mine.lux > 5000 && rows.every((row, i) => row.rank === i + 1 && (!i || rows[i - 1].lux >= row.lux)));
    assert.strictEqual(rows.reduce((sum, row) => sum + row.lux, 0), 5000 + t.botProfiles().reduce((sum, p) => sum + p.weekLux, 0), 'every companion counts for one party');
    request('/party/leave');
    assert.deepStrictEqual(ids(), [300001, 300002, 300003]);
    request('/party/application/160310', { partyId: 300003 });
    assert.deepStrictEqual([ids(), board().find((row) => row.party.partyId === 300003).party.memberCount], [[300001, 300002, 300003], 9]);
    assert.strictEqual(board().find((row) => row.party.partyId === 300003).lux, memberSum());
    t.player.serverOptions = { ranking: 0 };
    assert.deepStrictEqual(ids(), [300003]);
    t.player.serverOptions = { party: 0 };
    assert.deepStrictEqual(board().map((row) => [row.rank, row.lux]), [[1, 5000]], 'without companions the player is alone');
  } finally { Date.now = real; delete t.player.serverOptions; delete t.player.party; delete t.player.weeklyLux; }
});
// what the game does for one request: `body` goes out encrypted with the key of the session, or plain to the chat service
const http = (url, body) => {
  const req = Object.assign(new (require('events'))(), { url, method: body ? 'POST' : 'GET', headers: {} });
  let out;
  t.handler('http')(req, { writeHead() {}, end(buf) { out = JSON.parse(buf); } });
  if (body) req.emit('data', Buffer.from(url.startsWith('/chatsvc') ? JSON.stringify(body) : require('./khux-codec').encode(body, http('/system/session').sharedSecurityKey)));
  req.emit('end');
  return out;
};
run('the_party_tab_says_when_the_week_ends', () => {
  const open = (type) => http('/ranking/reward/check', { type });
  const { rankingTermStart, rankingTermEnd } = request('/ranking/lux').luxRanking;
  const row = t.servedMasterRows('ranking', Date.now()).find((r) => r.rankingId === open(2).openRankingIds[0]);
  assert.deepStrictEqual([row.startDatetime, row.endDatetime], [rankingTermStart, rankingTermEnd], 'the same week as the Solo tab');
  assert.deepStrictEqual(Object.keys(row).sort(), Object.keys(t.masterRows('ranking')[0]).sort(), 'the game wants every column');
  assert.deepStrictEqual([open(2).lastRankingResults, open(4).openRankingIds], [[], []], 'no results window, and Solo needs no row');
});
run('the_party_tab_shows_the_place_of_last_week', () => {
  const board = () => request('/ranking/party/own').partyRankingOwn;
  const real = Date.now, at = (...utc) => { Date.now = () => Date.UTC(...utc); };
  try {
    at(2026, 9, 5, 9); // a Monday
    t.player.lux = 1000000;
    t.player.bots = { seed: 42 };
    t.botProfiles();
    at(2026, 9, 11, 9);
    const { lastRank, rankingDatas: [best, middle, last] } = board(), { partyId } = last.party;
    assert.strictEqual(lastRank, 0);
    request('/party/application/160310', { partyId });
    const sunday = JSON.stringify(t.player), period = t.weekIndex(Date.now());
    [[3, 0], [2, middle.lux - last.lux], [1, best.lux - last.lux]].forEach(([place, lux]) => {
      // on Monday the player's own number starts again, whoever asks first
      for (const first of [() => request('/party/leave'), () => board(), () => request('/party/member/list'), () => t.partyDeps().weeklyLux()]) {
        at(2026, 9, 11, 9);
        Object.assign(t.player, JSON.parse(sunday), { weeklyLux: { period, lux } });
        assert.strictEqual(board().rankingDatas.find((row) => row.party.partyId === partyId).rank, place);
        at(2026, 9, 12, 9);
        first();
        assert.deepStrictEqual([board().lastRank, t.partyDeps().weeklyLux()], [place, 0]);
      }
    });
    for (const off of [{ ranking: 0 }, { party: 0 }]) {
      t.player.serverOptions = off;
      assert.deepStrictEqual([board().rankingDatas.length, board().lastRank], [1, 0], 'without rivals there is no place');
    }
  } finally { Date.now = real; delete t.player.serverOptions; delete t.player.party; delete t.player.weeklyLux; }
});
// the party chat as the game sees it: [who, text] of every message
const written = () => http('/chatsvc/chat/message/1?count=1000&startIndex=0').entry.map((m) => [Number(m.nickName), m.messageData]);
const unread = () => http('/chatsvc/user?getChatEntry=1&getBlockEntry=1').chatEntry[0].chatUnreadCount;
const write = (messageData) => http('/chatsvc/chat/message/1/0', { messageData });
/** a player who joins the party of 200003 on Monday, October 5, 2026; fn gets the function that sets the clock */
const chatting = (fn) => () => {
  const real = Date.now, at = (day) => { Date.now = () => Date.UTC(2026, 9, day, 9); };
  try {
    at(5);
    Object.assign(t.player, { lux: 1000000, bots: { seed: 42 } });
    delete t.player.chat;
    request('/party/application/160310', { partyId: 300003 });
    assert.deepStrictEqual(written(), [[200003, 'Welcome to the party!']]);
    fn(at);
  } finally { Date.now = real; for (const k of ['chat', 'party', 'weeklyLux', 'serverOptions', 'multiRoom']) delete t.player[k]; }
};
run('the_party_writes_about_its_days', chatting((at) => {
  const members = () => new Map(request('/party/member/list').partyUserList.slice(1).map((m) => [m.supportUserId, m]));
  let count = 1, before = members();
  t.player.weeklyLux = { period: t.weekIndex(Date.now()), lux: 1e9 };
  for (let day = 6; day <= 26; day++) {
    at(day);
    const waiting = unread(), news = written().slice(count), now = members(); // the game asks for unread messages every minute: that begins the day
    count += news.length;
    assert.ok(waiting === count && news.length <= 2, `${news.length} messages on day ${day}, ${waiting} of ${count} unread`);
    if (day === 12) assert.ok(news.some(([id, text]) => id === 200003 && text.includes('1st')), `after the first week: ${news}`);
    for (const [id, text] of news) {
      const between = (rx, key) => { const n = Number(rx.exec(text)?.[1]); assert.ok(!n || (n > before.get(id)[key] && n <= now.get(id)[key]), `${text}: ${before.get(id)[key]} to ${now.get(id)[key]}`); };
      between(/Quest (\d+)/, 'lastStageId');
      between(/LV (\d+)/, 'level');
    }
    before = now;
  }
  assert.ok(count > 6, `${count} messages in three weeks`);
}));
run('whoever_you_pass_in_battle_says_so', chatting((at) => {
  const pass = (index) => { t.player.lux = t.botById(200000 + index).lux - 5; t.addBattleLux(10); };
  const told = () => written().filter(([, text]) => /passed me|more Lux than me/.test(text)).map(([id]) => id);
  pass(4);
  assert.deepStrictEqual(told(), [], 'somebody of another party');
  pass(6);
  assert.deepStrictEqual(told(), [200006]);
  pass(9);
  assert.deepStrictEqual(told(), [200006], 'once a day');
  at(6);
  pass(9);
  pass(6);
  assert.deepStrictEqual(told(), [200006, 200009]);
  at(7);
  pass(6);
  assert.deepStrictEqual(told(), [200006, 200009], 'once a week');
  at(12);
  pass(6);
  assert.deepStrictEqual(told(), [200006, 200009, 200006]);
}));
run('whoever_played_union_cross_with_you_writes_about_it', chatting(() => {
  const { multiStageId } = t.masterRows('multiStage')[0];
  const finish = (...crew) => {
    t.player.multiRoom = { roomId: 1, multiStageId, cleared: false, timeMissionIds: [], crew };
    call((res) => t.respondMultiClear(res, {}));
    return written().slice(1).map(([id]) => id);
  };
  assert.deepStrictEqual(finish(), []);
  assert.deepStrictEqual(finish(200001), [], 'not in your party');
  assert.deepStrictEqual(finish(200001, 200006), [200006]);
  assert.deepStrictEqual(finish(200006), [200006], 'once a day');
}));
run('companions_answer_with_their_own_numbers', chatting((at) => {
  const { name, level, quest } = t.botById(200003), ask = (text) => { write(text); return written().at(-1); };
  for (const [text, number] of [[`${name}, what is your level?`, `LV ${level}`], [`and the story, ${name}?`, `Quest ${quest}`]]) {
    const [id, answer] = ask(text);
    assert.ok(id === 200003 && answer.includes(number), answer);
  }
  assert.strictEqual(ask('ISTAMP:TALKS:5')[1], 'ISTAMP:TALKS:4');
  at(8); // the parties have gained Lux since Monday
  const places = [300003, 300002].map((partyId) => {
    request('/party/leave');
    request('/party/application/160310', { partyId });
    const place = request('/ranking/party').partyRanking.rankingDatas.findIndex((row) => row.party.partyId === partyId);
    assert.match(ask('How is our party doing?')[1], new RegExp(['1st', '2nd', '3rd'][place]), 'as on the board');
    return place;
  });
  assert.notStrictEqual(places[0], places[1]);
}));
run('messages_of_a_party_you_left_are_hidden', chatting(() => {
  write('Hello');
  const here = written();
  request('/party/leave');
  request('/party/application/160310', { partyId: 300002 });
  assert.deepStrictEqual(written(), [[1, 'Hello'], [200002, 'Welcome to the party!']]);
  assert.strictEqual(unread(), 2);
  request('/party/leave');
  request('/party/application/160310', { partyId: 300003 });
  assert.deepStrictEqual(written().slice(0, 3), here, 'they are back when you are');
}));
run('the_party_chat_can_be_switched_off', chatting((at) => {
  t.player.serverOptions = { chat: 0 };
  write('Hello');
  at(12);
  unread();
  assert.deepStrictEqual(written(), [[200003, 'Welcome to the party!'], [1, 'Hello']]);
}));
console.log('test-bots-server: OK');
