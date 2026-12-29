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
t.player.created = true; // nothing is counted for somebody who has not started to play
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
run('equipment_fits_the_level_and_the_time', () => {
  const medals = new Map(t.masterRows('medal').map((r) => [r.medalId, r])), blades = new Map(t.masterRows('keyblade').map((r) => [r.keybladeId, r]));
  const list = [...t.botProfiles()].sort((a, b) => a.level - b.level), date = String(t.storyCtx().shopFrom).slice(0, 10);
  const time = new Set(t.pvpOpponentCtx({ startTime: date, holdKeyblade: [], validHoldKeyblade: 0 }, 0).pool.map((m) => m.medalId));
  const worth = ({ userMedal: m }) => medals.get(m.medalId).rare * 1000 + m.level;
  for (const { name, level, userMedal, keybladeId, deck } of list) {
    for (const m of deck.userMedals) {
      const row = medals.get(m.medalId);
      assert.ok(time.has(m.medalId) && m.level >= 1 && m.level <= row.maxLv, `${name}: ${row.name} LV ${m.level}`);
      assert.strictEqual(m.exp, m.level > 1 ? t.medalExpToPass(row, m.level - 1) : 0, `${name}: the EXP of ${row.name} LV ${m.level}`);
    }
    assert.ok(deck.userMedals.includes(userMedal));
    assert.strictEqual(deck.userMedals.length, blades.get(keybladeId).validConsist);
    assert.strictEqual(blades.get(keybladeId).lv, Math.floor(level / 3));
  }
  assert.ok(worth(list.at(-1)) > worth(list[0]) + 1000, `level ${list[0].level} lends ${worth(list[0])}, level ${list.at(-1).level} lends ${worth(list.at(-1))}`);
  // somebody who has gone far: their Medals have all that they can have, and no more
  const { lux } = t.player.bots, bursts = new Map(t.masterRows('burst').map((r) => [r.burstId, r]));
  t.player.bots.lux = lux.map(() => Number.MAX_SAFE_INTEGER);
  for (const { name, userMedal, deck } of t.botProfiles()) {
    for (const { medalId, burstUpperNumber } of deck.userMedals) assert.strictEqual(burstUpperNumber, bursts.get(medals.get(medalId).burstId).maxEnhanceCount, `${name}: ${medals.get(medalId).name}`);
    assert.strictEqual(userMedal.userShuffleSkills.length, medals.get(userMedal.medalId).shuffleskillSlot, `${name}: the Traits of ${medals.get(userMedal.medalId).name}`);
  }
  t.player.bots.lux = lux;
  // the rule counts the levels of a whole line, so it has to know the last level of each rarity
  for (const r of t.masterRows('medal').filter((m) => m.type === 1 && m.burstId > 0 && !m.validPack && m.medalId < 1000000 && m.rare > 2)) assert.strictEqual(r.maxLv, [40, 60, 80, 100, 120][r.rare - 3], r.name);
});
const storyAt = (quest) => ({ [t.masterRows('stage').find((r) => r.stageKind === 1 && r.id === quest).stageId]: 1 }); // player.stageScores
run('outfits_fit_the_level_and_the_time', () => {
  const { index } = JSON.parse(fs.readFileSync(path.join(__dirname, 'game_data', 'avatar_boards.json'), 'utf8')), twins = new Set(Object.values(index).map((e) => e.twin));
  const rewards = new Map(t.masterRows('sphereMasu').map((r) => [r.masuId, r.rewardId.filter((_, i) => [19, 20, 23].includes(r.rewardSelect[i]))]));
  const parts = new Map(t.masterRows('avatarParts').map((r) => [r.avatarPartsId, r])), basic = [1, 2, 7, 8, 11, 12, 13, 14], { stageScores, bots: state, lux } = t.player;
  for (const [quest, had] of [[1, 0], [310, 200000], [600, 1000000], [979, 1000000000]]) { // and the Lux of the player
    Object.assign(t.player, { lux: had, bots: { seed: 42 }, stageScores: storyAt(quest) });
    const date = t.storyCtx().periodStart, worn = new Set();
    for (const { name, level, userAvatar: a } of t.botProfiles()) {
      const { name: outfit, gender, setCloth } = parts.get(a.bodyPartsId), who = `${name}, level ${level}, on ${date}: ${outfit}`;
      // the same boards that a player of this level and time could open or buy
      const boards = t.masterRows('sphere').filter((b) => {
        const sale = index[b.sphereBoardId], opens = sale ? sale.level <= level || sale.window?.[0] <= date : b.type === 1 && !b.price && b.openParam <= level && !twins.has(b.sphereBoardId);
        return opens && rewards.get(b.masuId)?.includes(a.bodyPartsId);
      });
      assert.ok(boards.length || basic.includes(a.bodyPartsId), who);
      assert.deepStrictEqual(a.accessoriesPartsIds, setCloth, who);
      const hair = boards.flatMap((b) => rewards.get(b.masuId)).find((id) => parts.get(id).partsType === 3 && parts.get(id).gender === gender);
      if (hair) assert.strictEqual(a.hairPartsId, hair, who);
      assert.strictEqual(parts.get(a.hairPartsId).gender, gender, who);
      worn.add(outfit);
    }
    assert.strictEqual(worn.size, 24, `different outfits on ${date}`);
    if (quest === 1) assert.ok(basic.some((id) => worn.has(parts.get(id).name)), 'at the start of the story nobody wears the clothes that everybody starts with');
  }
  Object.assign(t.player, { stageScores, bots: state, lux });
});
run('clothes_change_with_the_story_not_with_the_shop', () => {
  const real = Date.now, { stageScores, bots: state, lux, serverOptions } = t.player, weeks = [];
  try { // from Quest 836 to the next step of the story the Shop has six weeks, which repeat. New outfits go on sale in them
    Object.assign(t.player, { lux: 1000000, bots: { seed: 42 }, stageScores: storyAt(836), serverOptions: { pace: 0 } });
    for (let week = 0; week < 6; week++) {
      Date.now = () => Date.UTC(2026, 9, 6 + 7 * week, 9);
      weeks.push({ shop: t.storyCtx().shopFrom, worn: t.botProfiles().map((p) => p.userAvatar.bodyPartsId) });
    }
  } finally { Date.now = real; Object.assign(t.player, { stageScores, bots: state, lux, serverOptions }); }
  assert.strictEqual(new Set(weeks.map(({ shop }) => shop)).size, 6);
  for (const { shop, worn } of weeks) assert.deepStrictEqual(worn, weeks[0].worn, `the Shop week of ${shop}`);
});
run('a_board_without_its_rewards_gives_nothing_to_wear', () => {
  const all = t.botProfiles().length, { seed } = t.player.bots, row = t.masterRows('sphereMasu').find((r) => r.sphereBoardId === 2100001), { masuId } = row;
  try {
    row.masuId = 0; // the row of the board is missing
    t.player.bots.seed = seed + 1; // so that they get dressed again
    assert.strictEqual(t.botProfiles().length, all);
  } finally { row.masuId = masuId; t.player.bots.seed = seed; }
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
run('titles_fit_the_outfit_the_story_and_the_level', () => {
  const table = new Map(t.masterRows('title').map((r) => [r.titleId, r])), quests = new Map(t.masterRows('stage').filter((r) => r.stageKind === 1).map((r) => [r.clearGetTitle, r.id]));
  const outfits = new Map(); // and the word that its board gives
  for (const { rewardSelect, rewardId } of t.masterRows('sphereMasu')) rewardSelect.forEach((kind, i) => { if (kind === 23) outfits.set(rewardId[i], rewardId[rewardSelect.indexOf(7)]); });
  const title = ({ titleLeftId, titleRightId, titlePlateId }) => ({ titleLeftId, titleRightId, titlePlateId }), own = { titleLeftId: 1003, titleRightId: 1004, titlePlateId: 1003 };
  const { stageScores, bots: state, lux } = t.player, before = title(t.player), from = { outfit: 0, story: 0, level: 0 };
  for (const [quest, had] of [[1, 0], [310, 200000], [600, 1000000], [979, 1000000000]]) { // and the Lux of the player
    Object.assign(t.player, { lux: had, bots: { seed: 30 }, stageScores: storyAt(quest), ...own }); // three of them would get a title that is too long
    const board = new Map(request('/ranking/lux').luxRanking.rankingDatas.map((row) => [row.userData.user.userId, title(row.userData.userDetail)]));
    assert.deepStrictEqual(board.get(1), own);
    for (const p of t.botProfiles()) {
      const theirs = title(t.botElement(p, t.serverTime())), words = [theirs.titleLeftId, theirs.titleRightId].map((id) => table.get(id)), outfit = table.get(outfits.get(p.userAvatar.bodyPartsId));
      const who = `${p.name}, level ${p.level}, Quest ${p.quest}, with the outfit of «${outfit?.title}»: ${words.map((r) => r?.title).join(' ')}`;
      for (const r of words) {
        const kind = r && r === outfit ? 'outfit' : quests.get(r?.titleId) <= p.quest ? 'story' : r?.require === 4 && r.value >= 75 && r.value <= p.level ? 'level' : ''; // «Reached LV 10», «Rookie», suits nobody for long
        assert.ok(kind, who);
        from[kind]++;
      }
      assert.ok(words.map((r) => r.title).join(' ').length <= 25, `the game cuts off ${who}`);
      assert.ok(words.some((r) => r.titleId === theirs.titlePlateId), who);
      if (outfit && !/\b(of|or)$|^of\b|^(Extremely|Let's Build|A Snowman|Both of Us)$/i.test(outfit.title)) assert.strictEqual(theirs.titlePlateId, outfit.titleId, who);
      assert.deepStrictEqual(board.get(p.userId), theirs, who);
    }
  }
  Object.assign(t.player, { stageScores, bots: state, lux, ...before });
  assert.ok(Object.values(from).every((n) => n > 5), `where the words come from: ${JSON.stringify(from)}`);
});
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
  const real = Date.now, saved = t.player.bots, at = (...utc) => {
    Date.now = () => Date.UTC(...utc);
    return { support: t.supportBots().map((p) => p.name), raid: t.raidHelpers().map((p) => p.name), cross: t.crossCompanions().map((p) => p.name) };
  };
  try {
    t.player.bots = { seed: 42 };
    const day = at(2026, 9, 6, 9);
    assert.strictEqual(t.reliefHost().name, day.raid[0], 'the first helper brings the second boss');
    assert.deepStrictEqual(at(2026, 9, 7, 7, 30), day); // another day in UTC, the same day in the game: it ends at 08:00
    const next = at(2026, 9, 7, 8, 30);
    assert.notDeepStrictEqual(next.support, day.support);
  } finally { Date.now = real; t.player.bots = saved; }
});
run('off', () => {
  const child = require('child_process').spawnSync(process.execPath,
    ['-e', "process.exit(require('./server')._test.supportBots().length === 0 ? 0 : 1)"],
    { cwd: __dirname, env: { ...process.env, KHUX_BOTS: '0' } });
  assert.strictEqual(child.status, 0, child.stderr?.toString());
});
const joining = () => t.crossCompanions().map(({ power, ...who }) => who);
run('cross_uses_the_current_roster', () => {
  const second = t.botProfiles()[1];
  try {
    assert.ok(t.botProfiles().some((p) => p.userId === t.crossCompanions()[0].userId));
    t.player.party = { members: [second.index] };
    assert.deepStrictEqual(joining(), [{ userId: second.userId, name: second.name, look: second.userAvatar }]);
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
run('in_a_cross_room_the_level_of_a_companion_counts', () => {
  // 93019: level 50, with companions of level 28 and 14, whose shares are whole: 28% and 14%. The tests below go on with 1000000
  for (const lux of [93019, 1000000]) {
    t.player.lux = lux;
    t.player.bots = { seed: t.player.bots.seed }; // a save from before they had a Lux of their own
    const own = t.luxRankFor(lux), profiles = t.botProfiles(), weaker = profiles.filter((p) => p.level < own);
    assert.ok(weaker.length && weaker.length < profiles.length, `${weaker.length} of them are below level ${own}`);
    for (const p of profiles) {
      t.player.party = { members: [p.index] };
      const [{ power }] = t.crossCompanions(), share = 50 * p.level / own, who = `${p.name}, level ${p.level} of ${own}: ${power}%`;
      assert.ok(share >= 50 ? power === 50 : power >= share && power < share + 1, who);
    }
    delete t.player.party;
  }
});
run('selected_profile', () => {
  const p = t.botProfiles()[0];
  const profile = (userId) => call(t.respondUserProfile, { userId });
  const out = profile(p.userId);
  assert.strictEqual(out.userData.user.userName, p.name);
  assert.strictEqual(out.userData.user.userId, p.userId);
  assert.strictEqual(out.userData.userDetail.unionId, p.unionId);
  assert.deepStrictEqual(out.userRanking, { rank: 1, lux: 6000000 });
  assert.strictEqual(out.userRecord.getLux, 6000000);
  assert.strictEqual(out.userData.userPoint.lux, 6000000);
  assert.strictEqual(out.userData.userDetail.luxRank, t.luxRankFor(6000000));
  for (const id of [undefined, 1, 200025]) assert.strictEqual(profile(id).userData.user.userId, 1);
  process.env.KHUX_BOTS = '0';
  try { assert.strictEqual(profile(p.userId).userData.user.userId, 1); } finally { delete process.env.KHUX_BOTS; }
});
run('a_profile_shows_the_whole_equipment', () => {
  const slots = new Map(t.masterRows('keyblade').map((r) => [r.keybladeId, r.validConsist]));
  for (const p of t.botProfiles()) {
    const { userMedals, userKeyblade, petBaseSlotMedal } = call(t.respondUserProfile, { userId: p.userId });
    const equipped = userKeyblade.deckMedals.map((id) => userMedals.find((m) => m.userMedalId === id));
    assert.strictEqual(userKeyblade.keybladeId, p.keybladeId);
    assert.strictEqual(equipped.filter(Boolean).length, slots.get(p.keybladeId), `${p.name}: a Medal in every slot, and the client gets them all`);
    assert.ok(equipped.some((m) => m.medalId === p.userMedal.medalId), `${p.name}: with the Medal they lend`);
    assert.strictEqual(petBaseSlotMedal, 0, `${p.name} has no Spirit`);
  }
});
run('a_profile_shows_no_points_of_the_player', () => {
  const { money, spherePoint, sphereBonus, guiltBurst } = t.player, hpOf = new Map(t.masterRows('player').map((r) => [r.lv, r.hp]));
  const shown = (userId) => {
    const { money: munny, spherePoint: coins, guiltBurstLv: nova, baseHp, hp, maxHp, lux, totalLux } = call(t.respondUserProfile, { userId }).userData.userPoint;
    return { munny, coins, nova, hp: [baseHp, hp, maxHp], lux: [lux, totalLux] };
  };
  Object.assign(t.player, { money: 111, spherePoint: 222, sphereBonus: { hp: 333, ap: 0, cost: 0 }, guiltBurst: { first: [1, 2], max: [] } });
  const own = hpOf.get(t.luxRankFor(t.player.lux)) + 333;
  assert.deepStrictEqual(shown(1), { munny: 111, coins: 222, nova: 2, hp: [own, own, own], lux: [t.player.lux, t.player.lux] });
  for (const p of t.botProfiles()) assert.deepStrictEqual(shown(p.userId), { munny: 0, coins: 0, nova: 0, hp: Array(3).fill(hpOf.get(p.level)), lux: [p.lux, p.lux] }, p.name);
  Object.assign(t.player, { money, spherePoint, sphereBonus, guiltBurst });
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
  assert.deepStrictEqual(joining(), [{ userId: leader.supportUserId, name: leader.userName, look: leader.userAvatar }]);
  assert.ok(members.some((m) => m.supportUserId === t.botReply('Hi', 2).userId));
  assert.strictEqual(request('/ranking/lux').luxRanking.rankingDatas[12].userData.user.userId, 1);
  request('/party/leave');
  assert.strictEqual(request('/party/create', { name: 'Mine' }).party.memberCount, 4);
  assert.strictEqual(t.player.chat.messages.at(-1).userId, 200001);
});
run('a_party_plays_like_its_leader_and_lets_everybody_in', () => {
  const { party, bots: had } = t.player, AUTO = 3, detail = (userId) => call(t.respondUserProfile, { userId });
  Object.assign(t.player, { party: undefined, bots: { seed: 42 } }); // one leader is Hardcore, the other one Core
  const { partyList } = request('/party/search/active'), styles = partyList.map((row) => row.party.playStyle);
  assert.deepStrictEqual(styles, [200002, 200003].map((userId) => detail(userId).userData.userDetail.playFrequently), 'as in the profile of the leader');
  assert.notStrictEqual(styles[0], styles[1]);
  assert.deepStrictEqual(partyList.map((row) => row.party.agreeType), [AUTO, AUTO], 'a request is accepted at once');
  assert.deepStrictEqual(styles.map((playStyle) => request('/party/search/active', { playStyle }).partyList), partyList.map((row) => [row]));
  const before = { name: 'Old', message: '', playStyle: 0, agreeType: 0, createDate: 5 }; // what the save of a member keeps
  t.player.party = { ...before, host: 3, members: [3, 6, 9] };
  const seen = ({ name, message, playStyle, agreeType, rank, unionId, leaderUserId }) => ({ name, message, playStyle, agreeType, rank, unionId, leaderUserId });
  for (const joined of [request('/party/login'), request('/party/member/list'), detail(200003), detail(1)]) {
    assert.deepStrictEqual(seen(joined.party), seen(partyList[1].party), 'the same party from the inside');
    assert.strictEqual(joined.party.memberCount, 4);
  }
  t.player.party = { ...before, playStyle: 1, agreeType: 2, members: [1, 4] };
  const own = request('/party/login').party;
  assert.deepStrictEqual([own.name, own.playStyle, own.agreeType, own.leaderUserId], ['Old', 1, 2, 1], 'the player decides for a party of their own');
  Object.assign(t.player, { party, bots: had });
});
run('everybody_says_something_of_their_own', () => {
  const { party, bots: { seed } } = t.player, own = new Map(require('./bots').roster(seed).map((b) => [b.userId, b.message]));
  assert.strictEqual(new Set(own.values()).size, 24);
  for (const [userId, message] of own) assert.strictEqual(call(t.respondUserProfile, { userId }).userData.user.comment, message);
  const joined = { name: 'Old', message: 'Generated companion', playStyle: 0, agreeType: 0, createDate: 5 }; // what a save from before kept
  t.player.party = { ...joined, host: 3, members: [3, 6, 9] };
  const shown = request('/party/member/list');
  assert.deepStrictEqual(shown.partyUserList.slice(1).map((m) => [m.supportUserId, m.comment]), [200003, 200006, 200009].map((id) => [id, own.get(id)]));
  assert.strictEqual(shown.party.message, own.get(200003), 'the leader speaks for the party');
  t.player.party = { ...joined, message: 'My own words', members: [1, 4] };
  assert.strictEqual(request('/party/member/list').party.message, 'My own words');
  delete t.player.party;
  assert.deepStrictEqual(request('/party/search/active').partyList.map((row) => row.party.message), [own.get(200002), own.get(200003)]);
  t.player.party = party;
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
run('a_battle_over_the_end_of_a_week_counts_in_the_new_one', () => {
  const board = () => request('/ranking/lux').luxRanking;
  const place = ({ rankingDatas }) => rankingDatas.find((row) => row.userData.user.userId === 1).rank;
  const real = Date.now, had = t.player.party, party = { host: 3, members: [3, 6, 9] };
  try {
    for (const [what, now] of Object.entries({ 'in a party': { party }, 'without the chat': { party, serverOptions: { chat: 0 } }, 'without a party': {} })) {
      Date.now = () => Date.UTC(2026, 9, 11, 9); // a Sunday
      Object.assign(t.player, { lux: 3000000, bots: { seed: 42 }, party: undefined, serverOptions: {} }, now);
      const sunday = place(board());
      assert.ok(sunday > 1, `number ${sunday}`);
      Date.now = () => Date.UTC(2026, 9, 12, 9);
      t.addBattleLux(9000000000); // the first thing the server hears of on Monday
      assert.deepStrictEqual([board().lastRank, place(board())], [sunday, 1], what);
    }
  } finally { Date.now = real; t.player.party = had; delete t.player.serverOptions; }
});
run('companions_move_on_in_the_story', () => {
  const quests = () => request('/party/member/list').partyUserList.filter((m) => t.botById(m.supportUserId)).map((m) => m.lastStageId);
  const real = Date.now, had = t.player.party, at = (...utc) => { Date.now = () => Date.UTC(...utc); return quests(); };
  try {
    t.player.party = { host: 3, members: [3, 6, 9, 12, 15, 18, 21, 24] };
    t.player.lux = 1000000;
    t.player.bots = { seed: 42 };
    const before = at(2026, 9, 7, 9), after = at(2026, 9, 14, 9);
    assert.strictEqual(before.length, 8);
    assert.ok(new Set(before).size > 4, `quests ${before}`);
    assert.ok(after.every((q, i) => q >= before[i]) && after.some((q, i) => q > before[i]), `quests ${before} -> ${after}`);
    t.player.lux = 3e16;
    t.player.bots = { seed: 42 };
    assert.deepStrictEqual(new Set(quests()), new Set([979]), 'the story ends at Quest 979');
  } finally { Date.now = real; t.player.party = had; }
});
run('the_window_of_every_party', () => {
  const { party: had, lux, bots: crew } = t.player, real = Date.now;
  try {
    Date.now = () => Date.UTC(2026, 9, 9, 9);
    Object.assign(t.player, { lux: 1000000, bots: { seed: 42 } });
    for (const [party, own] of [[undefined, 0], [{ host: 3, members: [3, 6, 9] }, 300003], [{ name: 'Mine', createDate: 5, members: [1, 4, 8] }, 1]]) {
      t.player.party = party;
      const rows = request('/ranking/party').partyRanking.rankingDatas;
      assert.strictEqual(rows.length, 3);
      for (const { party: shown, rank } of rows) {
        const { partyId, leaderUserId, memberCount, name } = shown;
        const [top, list, detail] = ['/party', '/party/member/list', '/party/detail'].map((path) => request(path, { partyId }));
        assert.deepStrictEqual([top.party, list.party, detail.rank], [shown, shown, rank], name);
        assert.strictEqual(top.partyLeader.supportUserId, leaderUserId);
        const ids = list.partyUserList.map((m) => m.supportUserId);
        assert.deepStrictEqual([ids.length, ids.includes(leaderUserId), ids.includes(1)], [memberCount, true, partyId === own], name);
        assert.ok(list.partyUserList.every((m) => m.partyId === partyId));
      }
      for (const partyId of [300099, ...(own === 1 ? [300001] : [])]) {
        const top = request('/party', { partyId }), list = request('/party/member/list', { partyId });
        assert.deepStrictEqual([top.party, top.partyLeader, list.party, list.partyUserList], [undefined, undefined, undefined, []]);
        assert.strictEqual(request('/party/detail', { partyId }).rank, 0);
      }
    }
  } finally { Date.now = real; Object.assign(t.player, { party: had, lux, bots: crew }); }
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
    const inParty = t.botProfiles().filter((p) => ![10, 13, 16, 19, 22].includes(p.index)); // these five would be in the one the player leads
    assert.strictEqual(rows.reduce((sum, row) => sum + row.lux, 0), 5000 + inParty.reduce((sum, p) => sum + p.weekLux, 0), 'nobody counts for two parties');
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
/** a page of the web window: its HTML, or the code of an error */
const web = (url) => {
  const req = Object.assign(new (require('events'))(), { url, method: 'GET', headers: {} });
  let code, body;
  t.handler('http')(req, { writeHead(c) { code = c; }, end(buf) { body = String(buf); } });
  req.emit('end');
  return code === 200 ? body : code;
};
/** the Sunday, October 11, 2026, of a player of Anguis whose companions came on Monday. fn gets the function that sets the clock to a day of
 *  October, and one that says what the player has gained that week */
const onSunday = (fn) => () => {
  const real = Date.now, at = (day) => { Date.now = () => Date.UTC(2026, 9, day, 9); }, had = t.player.unionId;
  try {
    at(5);
    Object.assign(t.player, { lux: 1000000, bots: { seed: 42 }, unionId: 2 });
    t.botProfiles();
    at(11);
    const period = t.weekIndex(Date.now());
    fn(at, (lux) => { t.player.weeklyLux = { period, lux }; });
  } finally { Date.now = real; t.player.unionId = had; for (const k of ['weeklyLux', 'serverOptions', 'party']) delete t.player[k]; }
};
const parade = () => http('/ranking/pvpParade').pvpParade.rankingPvpTopRanker;
run('last_weeks_top_ten_march_once', onSunday((at, gained) => {
  assert.deepStrictEqual(parade(), [], 'not before the week is over');
  gained(0);
  at(12);
  const ten = parade();
  assert.deepStrictEqual(ten.map((x) => x.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepStrictEqual(ten.map((x) => x.point), ten.map((x) => x.point).sort((a, b) => b - a));
  for (const x of ten) { // what the game reads of a PvP ranker (test-pvp-routes.js)
    assert.deepStrictEqual(Object.keys(x), ['userData', 'userKeyblade', 'userAvatar', 'rank', 'point']);
    assert.ok(t.botById(x.userData.user.userId) && x.userKeyblade.userKeybladeId && x.userAvatar.accessoriesPartsIds.length <= 5);
  }
  const page = web('/web/results');
  assert.ok(ten.every((x) => page.includes(`>${x.userData.user.userName}<`)), 'the same ten as on the page');
  assert.deepStrictEqual(parade(), [], 'once');
  at(18);
  assert.deepStrictEqual(parade(), [], 'the same week');
  at(19);
  assert.strictEqual(parade().length, 10, 'the next Monday');
}));
run('you_march_with_them', onSunday((at, gained) => {
  gained(9000000000000);
  at(12);
  const [first] = parade();
  assert.deepStrictEqual([first.userData.user.userId, first.userData.user.userName, first.rank], [1, t.player.name, 1]);
  assert.strictEqual(first.point, 4294967295, 'the game takes 32 bits');
  assert.deepStrictEqual(first.userAvatar, t.partyDeps().userAvatarData());
  assert.ok(first.userKeyblade.userKeybladeId);
}));
run('no_results_without_companions_on_the_boards', onSunday((at) => {
  at(12);
  t.player.serverOptions = { ranking: 0 };
  assert.deepStrictEqual([parade(), web('/web/results')], [[], 404]);
  assert.ok(!web('/web/notices').includes('/web/results'));
}));
run('nothing_to_show_after_a_long_break', onSunday((at) => {
  at(11 + 21); // back on a Sunday: the last week they played is not last week
  assert.deepStrictEqual([parade(), web('/web/results')], [[], 404]);
}));
run('nothing_to_show_to_a_player_who_had_no_union_yet', onSunday((at) => {
  t.player.unionId = 0; // still in the tutorial
  at(12);
  assert.ok(!web('/web/notices').includes('/web/results'));
  t.player.unionId = 3;
  assert.deepStrictEqual([parade(), web('/web/results')], [[], 404]);
  delete t.player.bots;
  web('/web/notices');
  assert.strictEqual(t.player.bots, undefined, 'the list of notices does not bring the companions');
}));
run('last_week_in_notices', onSunday((at, gained) => {
  assert.strictEqual(web('/web/results'), 404, 'nothing to show in the first week');
  assert.ok(!web('/web/notices').includes('/web/results'));
  gained(9000000000000);
  at(12);
  assert.match(web('/web/notices'), /href="\/web\/results"[^\n]*?Your Union won! You were 1st of 25 by Lux gained\./);
  t.player.unionId = 5; // moved after the login
  const page = web('/web/results');
  assert.match(page, /1<\/b>[^\n]*?Anguis[^\n]*?your Union[^\n]*?Leopardus/, 'the Union of last week');
  assert.ok(page.includes('9,000,000,000,000'));
  at(18);
  assert.strictEqual(web('/web/results'), page, 'all week');
}));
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
    for (const k of ['chat', 'partyOffer']) delete t.player[k];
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
run('nobody_claims_to_be_ahead_after_a_battle_over_the_change_of_day', chatting((at) => {
  t.player.lux = t.botById(200006).lux + 5; // passed overnight
  at(6);
  t.addBattleLux(1e7); // and first again with this battle, by which the server learns of the new day
  const news = written().slice(1).map(([, text]) => text);
  assert.ok(news.some((text) => /passed me|more Lux than me/.test(text)) && !news.some((text) => /just passed you|My Lux is higher/.test(text)), `${news}`);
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
run('a_refused_party_room_is_explained_in_the_party_chat', chatting((at) => {
  let count = 1;
  const press = (code, ...crew) => {
    t.player.multiRoom = { roomId: 1, crew };
    http('/system/errorlog', { errorMessages: [{ type: 100, code, message: 'connectionErrorReturn' }] });
    const news = written().slice(count);
    count += news.length;
    return news;
  };
  assert.deepStrictEqual(press('1040', 200006), [], 'a connection that was really lost');
  assert.deepStrictEqual(press('1043', 200001, 200006), [[200006, 'Tap Begin Now and I will come with you!']], 'the one who would come along');
  assert.deepStrictEqual(press('1043', 200006), [], 'once a day');
  at(6);
  written(); // whatever the new day brings
  count = written().length;
  const [[id, text]] = press('1043', 200001); // the player has chosen somebody else for Union Cross
  assert.ok(request('/party/member/list').partyUserList.some((m) => m.supportUserId === id) && /Tap Begin Now/.test(text) && !/I will come/.test(text), `${id}: ${text}`);
  delete t.player.party;
  at(7);
  http('/system/errorlog', { errorMessages: [{ type: 100, code: '1043' }] }); // without a party nobody writes, and nothing breaks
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
// The Weekly Missions as the game lists them: how many Raid Bosses, how much Lux and how many Union Cross quests the one with the highest goal shows
const weeklyRows = () => t.masterRows('mission').filter((r) => r.missionType === 3 && r.conditionId !== 90);
const weekly = () => {
  const shown = new Map(http('/user/mission/list').missions.map((m) => [m.id, m.numUpper]));
  return [6, 9, 12].map((condition) => Math.max(...weeklyRows().filter((r) => r.conditionId === condition && shown.has(r.id)).map((r) => shown.get(r.id))));
};
run('the_party_counts_for_the_weekly_missions', chatting((at) => {
  const members = () => request('/party/member/list').partyUserList.slice(1), own = () => [t.player.lux, t.partyDeps().weeklyLux()];
  const others = () => http('/user/mission/list').missions.filter((m) => t.masterRows('mission').some((r) => r.id === m.id && r.missionType !== 3 && ['raid', 'lux', 'union'].includes(t.MISSION_COUNTER[r.conditionId])));
  t.player.missions = {};
  assert.deepStrictEqual(weekly(), [0, 0, 0]);
  const before = own(), sums = [0, 0];
  for (const sunday of [11, 18, 25]) { // three weeks, from Monday to Sunday
    for (let day = sunday - 5; day <= sunday; day++) { at(day); weekly(); }
    const [raids, lux, runs] = weekly(), theirs = members().reduce((sum, m) => sum + m.userRanking.lux, 0) / 10;
    assert.ok(theirs > 1000 && lux <= theirs && lux > theirs - 7, `a tenth of their Lux of the week: ${lux} of ${theirs}`);
    const told = members().map(({ userName }) => { write(`${userName}, how are our missions?`); return written().at(-1)[1]; });
    const sum = (rx) => told.reduce((n, text) => n + Number(rx.exec(text)?.[1] || 0), 0);
    if (sunday === 11) assert.ok(sum(/(\d+) raid/) >= raids && sum(/(\d+) Union/) >= runs, 'what they did before the player joined does not count');
    else assert.deepStrictEqual([sum(/(\d+) raid/), sum(/(\d+) Union/)], [raids, runs], 'as they say in the chat');
    sums[0] += raids;
    sums[1] += runs;
  }
  assert.ok(sums.every((n) => n > 3 && n < 25), `${sums} Raid Bosses and Union Cross quests in three weeks`);
  assert.deepStrictEqual(own(), before, 'the Lux stays theirs');
  assert.ok(others().length > 1 && others().every((m) => m.numUpper === 0), 'the player has the other missions alone');
  request('/party/leave');
  request('/party/application/160310', { partyId: 300002 });
  assert.deepStrictEqual(weekly(), [0, 0, 0], 'another party begins again');
  t.player.serverOptions = { party: 0 };
  at(31);
  assert.deepStrictEqual(weekly(), [0, 0, 0], 'without companions the player is alone');
}));
run('a_day_of_the_companions_counts_once', chatting((at) => {
  t.player.missions = {};
  for (let day = 6; day <= 18; day++) { at(day); weekly(); }
  const counted = weekly(), later = (ask) => { at(1); ask(); at(18); return weekly(); }; // the date of the device is wrong for a moment
  assert.ok(counted[0] + counted[2] > 0 && counted[1] > 1000, `${counted}`);
  assert.deepStrictEqual(later(() => http('/party/member/list')), counted, 'nothing twice');
  const again = later(weekly); // the game has shown the missions of that week meanwhile, so these begin again
  assert.deepStrictEqual([again[0], again[2]], [counted[0], counted[2]], 'nothing lost');
}));
run('a_week_that_ends_without_the_player_counts_to_its_end', chatting((at) => {
  // on Friday all Weekly Missions are completed, except that one has `missing` Lux to go
  const friday = (missing) => {
    at(5);
    t.player.missions = {};
    for (const k of ['bots', 'vip']) delete t.player[k];
    Object.assign(t.player, { bots: { seed: 42 }, presents: [] });
    t.botProfiles();
    at(9);
    weekly();
    const active = weeklyRows().filter((r) => t.player.missions[r.id]);
    assert.strictEqual(active.length, 10);
    for (const r of active) t.player.missions[r.id].count = r.targetNum[0] - (r.targetNum[0] === 30000000 ? missing : 0);
    return t.weekIndex(Date.now());
  };
  const rewards = () => t.player.presents.filter((p) => p.comment === 'Weekly Mission reward').length;
  const week = friday(1);
  at(12); // back on Monday
  const [, lux] = weekly();
  assert.deepStrictEqual([rewards(), t.player.vip?.earnedWeek], [11, week], 'all ten, and the one for completing them');
  assert.ok(lux > 0 && lux < 1e6, 'and Monday counts for the new week');
  friday(1);
  at(23); // a whole week without the player
  weekly();
  assert.deepStrictEqual([rewards(), t.player.vip], [9, undefined], 'nobody plays for somebody who is not there');
  friday(0);
  at(23); // the same missions are back
  assert.ok(weekly()[1] < 1e6);
  assert.strictEqual(rewards(), 11);
  friday(1);
  t.player.party.members = [];
  at(12);
  weekly();
  assert.deepStrictEqual([rewards(), t.player.vip], [9, undefined], 'alone');
}));
run('companions_add_their_lux_boost', chatting((at) => {
  const look = () => http('/party/lux_up_time').luxUp, press = () => call((res) => t.respondLuxUpTime(res, 'PUT')).luxUp, sums = [], first = [];
  delete t.player.luxBoost;
  assert.deepStrictEqual(look(), { magnification: 0, available: false, restrictionKind: 1 }, 'not on the day of joining');
  for (let day = 6; day <= 26; day++) {
    at(day);
    const early = look().magnification, count = written().length;
    assert.ok(look().available, 'the player still has theirs');
    if (early) first.push(day);
    const { magnification, available } = press(), factor = t.clearLuxFactor(0);
    assert.ok(!available && magnification >= early + 500 && magnification <= 4500 && magnification % 500 === 0, `${early} -> ${magnification}`);
    assert.deepStrictEqual([press(), look()], [look(), { magnification, available, restrictionKind: 0 }], 'once a day');
    const now = Date.now();
    Date.now = () => now + 3600000;
    assert.deepStrictEqual([look().magnification, factor], [0, t.clearLuxFactor(0) * (1 + magnification / 10000)], 'for an hour');
    sums.push(magnification);
    const told = written().slice(count).filter(([, text]) => /Lux Boost/.test(text));
    assert.ok(told.length <= 1 && told.every(([id]) => request('/party/member/list').partyUserList.some((m) => m.supportUserId === id)), `${told}`);
  }
  assert.ok(new Set(sums).size > 3 && first.length > 0 && first.length < 14, `${sums}, somebody was first on ${first}`);
  assert.ok(written().filter(([, text]) => /Lux Boost/.test(text)).length > 10);
  const day = sums.findIndex((n) => n > 500) + 6 + 21; // from here on without their part
  at(day);
  t.player.serverOptions = { party: 0 };
  assert.strictEqual(press().magnification, 500, 'without companions the player is alone');
}));
run('a_lux_boost_belongs_to_the_party', chatting((at) => {
  delete t.player.luxBoost;
  const look = () => http('/party/lux_up_time').luxUp.magnification, press = () => call((res) => t.respondLuxUpTime(res, 'PUT')).luxUp.magnification;
  /** how many say that they would join in */
  const promises = () => request('/party/member/list').partyUserList.slice(1).filter(({ userName }) => { write(`${userName}, Lux Boost?`); return /join in/.test(written().at(-1)[1]); }).length;
  assert.strictEqual(promises(), 0, 'the button is locked on the day of joining');
  for (let day = 6; day <= 10; day++) {
    at(day);
    const early = look(), many = promises();
    assert.strictEqual(press(), early + 500 * (1 + many), 'they keep their word');
    assert.strictEqual(promises(), 0);
  }
  assert.ok(look() > 500);
  request('/party/leave');
  assert.strictEqual(look(), 500, 'only the own one is left');
}));
run('a_profile_shows_how_much_somebody_plays', () => {
  const styles = Array.from({ length: 24 }, (_, i) => call(t.respondUserProfile, { userId: 200001 + i }).userData.userDetail.playFrequently);
  assert.deepStrictEqual([...new Set(styles)].sort(), [1, 2, 3], 'Casual, Core and Hardcore');
});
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
run('recruiting_from_another_party', chatting((at) => {
  const board = () => new Map(request('/ranking/party').partyRanking.rankingDatas.map(({ party, lux }) => [party.partyId, { lux, members: party.memberCount }]));
  const bot = (index) => t.botProfiles().find((p) => p.index === index), { unionId, name } = bot(5), had = t.player.unionId;
  const profile = (userId) => { const { party, userData: { userDetail } } = call(t.respondUserProfile, { userId }); return [userDetail.partyId, party.partyId, userDetail.unionId]; };
  /** invites them and returns who has joined half an hour later */
  const invite = () => {
    const now = Date.now();
    assert.strictEqual(http('/party/invite/offer/170119', { userId: 200005, message: 'Join us!' }).failedStatus, 0);
    Date.now = () => now + 31 * 60000;
    return http('/party/notice').newcomerUsers.map((u) => u.userId);
  };
  t.player.unionId = 1 + unionId % 5;
  request('/party/leave');
  http('/party/create', { name: 'Mine', message: '', playStyle: 1, agreeType: 1 });
  at(8);
  const before = board();
  assert.ok(before.get(300002).lux > before.get(1).lux);
  assert.deepStrictEqual(invite(), []);
  assert.ok(written().at(-1)[1].startsWith(`${name} said no`), written().at(-1)[1]);
  assert.deepStrictEqual(profile(200005), [300002, 300002, unionId]);
  t.player.weeklyLux = { period: t.weekIndex(Date.now()), lux: 1e12 }; // now the player's party is ahead of theirs
  assert.deepStrictEqual(invite(), [200005]);
  assert.strictEqual(written().at(-1)[0], 200005);
  const { weekLux } = bot(5), after = board();
  assert.deepStrictEqual([after.get(300002), after.get(1)],
    [{ lux: before.get(300002).lux - weekLux, members: 7 }, { lux: before.get(1).lux + 1e12 + weekLux, members: 5 }]);
  assert.deepStrictEqual([profile(200005), profile(1)], [[1, 1, t.player.unionId], [1, 1, t.player.unionId]], 'the client compares the Unions of the leader and the member');
  assert.deepStrictEqual(profile(200010), [0, 0, bot(10).unionId], 'somebody without a party');
  http('/party/member/expel', { expelId: 200005 });
  assert.deepStrictEqual([profile(200005), board().get(300002)], [[300002, 300002, unionId], before.get(300002)], 'back where they were');
  t.player.unionId = had;
}));
run('last_weeks_place_is_that_of_the_party_you_lead', chatting((at) => {
  const board = () => request('/ranking/party/own').partyRankingOwn;
  request('/party/leave');
  http('/party/create', { name: 'Mine', message: '', playStyle: 1, agreeType: 1 });
  at(11);
  t.player.party.members = [1];
  const { rankingDatas: [best, , { party, lux }] } = board();
  assert.strictEqual(party.partyId, 1);
  t.player.weeklyLux = { period: t.weekIndex(Date.now()), lux: best.lux - lux - 1 }; // just behind the best, but ahead of it with others
  assert.strictEqual(board().rankingDatas[1].party.partyId, 1);
  at(12);
  assert.strictEqual(board().lastRank, 2);
}));
run('a_new_day_brings_requests_or_an_invitation', chatting((at) => {
  at(6);
  assert.strictEqual(http('/party/notice').hasNewOffer, 1);
  const { partyOffers: [offer], partyList: [{ party }] } = http('/party/offer/list');
  assert.deepStrictEqual([offer.partyId, party.partyId], [300002, 300002], 'the player is in the other one');
  request('/party/leave');
  assert.strictEqual(http('/party/offer/agree/170119', { partyOfferId: offer.partyOfferId }).party.partyId, 300002);
  assert.deepStrictEqual(written(), [[200002, 'Welcome to the party!']]);
  request('/party/leave');
  http('/party/create', { name: 'Mine', message: '', playStyle: 1, agreeType: 2 });
  for (let day = 7; day <= 26; day++) { at(day); unread(); }
  assert.strictEqual(http('/party/applicant/list').partyApplicants.length, 3);
  t.player.serverOptions = { party: 0 };
  assert.deepStrictEqual([http('/party/notice').hasNewApplicant, http('/party/applicant/list').partyApplicants, call(t.respondUserProfile, { userId: 200005 }).party.partyId], [0, [], 0]);
}));
run('the_party_chat_can_be_switched_off', chatting((at) => {
  t.player.serverOptions = { chat: 0 };
  write('Hello');
  at(12);
  unread();
  assert.deepStrictEqual(written(), [[200003, 'Welcome to the party!'], [1, 'Hello']]);
  t.player.serverOptions = { party: 0 };
  delete t.player.bots;
  assert.deepStrictEqual([written(), t.player.bots], [[[1, 'Hello']], undefined], 'without parties there is nobody to look for');
}));
// The boards with a score. `fn` gets the function that sets the clock to a time in the week of October 5, 2026, which begins on Monday at 08:00 UTC
const competing = (fn) => () => {
  const real = Date.now, story = t.player.stageScores;
  try {
    const at = (days) => { Date.now = () => Date.UTC(2026, 9, 5, 8) + days * 86400000; };
    at(3);
    Object.assign(t.player, { lux: 1000000, bots: { seed: 42 }, stageScores: { ...story, [t.masterRows('stage').find((r) => r.stageKind === 1 && r.id === 979).stageId]: 1 } }); // only past events can be kept
    fn(at);
  } finally { Date.now = real; t.player.stageScores = story; for (const k of ['events', 'hsc', 'colosseum', 'pvp', 'party', 'serverOptions', 'weeklyLux']) delete t.player[k]; }
};
const rows = (url) => call((res) => (t.route(url) === 'hscranking' ? t.hsc().respondRanking : t.colosseum().ranking)(res, url));
const list = (url) => Object.values(rows(url)).find((x) => x.rankingDatas).rankingDatas;
const idOf = (row) => row.userData.user.userId, mine = (all) => all.find((row) => idOf(row) === 1);
/** a board with the player and all companions: complete rows, best first, everybody with a rank of their own */
function checkBoard(all, score) {
  assert.deepStrictEqual(all.map(idOf).sort((a, b) => a - b), [1, ...Array.from({ length: 24 }, (_, i) => 200001 + i)]);
  all.forEach((row, i) => { if (i) assert.ok(score(row) <= score(all[i - 1]) && row.rank > all[i - 1].rank, `${score(all[i - 1])} at ${all[i - 1].rank}, ${score(row)} at ${row.rank}`); });
  for (const row of all.filter((r) => idOf(r) !== 1)) {
    const { name, level, userMedal } = t.botById(idOf(row));
    assert.deepStrictEqual(Object.keys(row), Object.keys(mine(all)), 'the game needs every field');
    assert.deepStrictEqual([row.userData.user.userName, row.userData.userDetail.level], [name, level]);
    const ids = row.userMedals.map((m) => m.userMedalId);
    assert.ok(ids.length >= 3 && ids.includes(userMedal.userMedalId), `${ids.length} Medals`);
    assert.deepStrictEqual(row.userKeyblade.deckMedals, ids);
  }
}
const challenges = t.saveEditorCtx().game.eventEntries().filter((e) => e.available && e.hsc?.thresholds?.length > 5).sort((a, b) => (a.start < b.start ? -1 : 1));
run('companions_compete_in_the_high_score_challenge', competing((at) => {
  const event = challenges.find((e) => e.censusId === 'EV-0563'), score = (row) => row.lux; // September 2018
  t.player.events = { kept: event.censusId };
  const before = list('/ranking/highscore/own');
  checkBoard(before, score);
  assert.deepStrictEqual([before.at(-1).rank, score(before.at(-1))], [100000, 0], 'the player has not played');
  const goal = event.hsc.thresholds[2]; // 10,001 to 20,000
  t.hsc().setBest(event.stageIds[0], goal.score);
  const all = list('/ranking/highscore/own'), me = mine(all);
  checkBoard(all, score);
  assert.deepStrictEqual([me.rank, score(me)], [goal.startRank, goal.score], 'their own rank, as without companions');
  assert.ok(all.indexOf(me) > 0 && all.indexOf(me) < 24, `the player is number ${all.indexOf(me) + 1}`);
  assert.strictEqual(t.hsc().highScoreRank(event.censusId), me.rank);
  assert.deepStrictEqual(list('/ranking/highscore'), all.slice(0, 10), 'Top 10');
  assert.deepStrictEqual(list('/ranking/highscore/border').map((row) => [idOf(row), row.rank, row.lux]), [...event.hsc.thresholds].reverse().map((x) => [1, x.startRank, x.score]));
  at(6.9);
  const late = new Map(list('/ranking/highscore/own').map((row) => [idOf(row), score(row)]));
  assert.ok(all.every((row) => late.get(idOf(row)) >= score(row)) && late.get(200001) + late.get(200002) > score(all.find((r) => idOf(r) === 200001)) + score(all.find((r) => idOf(r) === 200002)), 'they go on until Sunday');
  t.player.serverOptions = { ranking: 0 };
  assert.deepStrictEqual(list('/ranking/highscore/own').map((row) => [idOf(row), row.rank]), [[1, goal.startRank]]);
}));
run('companions_never_lose_a_result', competing((at) => {
  const events = challenges.slice(-2).map((e) => ({ kept: e.censusId }));
  const results = () => new Map([...list('/ranking/highscore/own').map((row) => [`score of ${idOf(row)}`, row.lux]),
    ...list('/ranking/colosseum/own').map((row) => [`round of ${idOf(row)}`, row.userColosseum.userStageTotalCount])]);
  t.colosseum().setProgress(t.colosseum().liveSeason().id, 1); // the story stays in this month, so the season has no end
  [t.player.events] = events;
  at(400); // a clock that is wrong once
  results();
  at(3);
  let had = results();
  assert.strictEqual(had.size, 50);
  const later = (day) => {
    at(day);
    const now = results();
    for (const [what, before] of had) assert.ok(now.get(what) >= before, `day ${day}, ${what}: ${before}, then ${now.get(what)}`);
    had = now;
  };
  for (let day = 4; day < 45; day++) later(day);
  [, t.player.events] = events;
  at(50);
  results();
  [t.player.events] = events;
  later(59); // the event is back after two weeks
}));
run('the_same_companions_are_further_ahead_at_an_early_event', competing(() => {
  const middle = (event) => { t.player.events = { kept: event.censusId }; return list('/ranking/highscore/own')[12].rank / event.hsc.thresholds[0].endRank; };
  const early = challenges[0], late = challenges.at(-1);
  assert.ok(early.start < '2017' && late.start > '2020', `${early.start} to ${late.start}`);
  assert.ok(middle(early) < middle(late) / 2, `${middle(early)} and ${middle(late)} of the players`);
}));
run('companions_compete_in_the_coliseum', competing(() => {
  const score = (row) => row.userColosseum.userStageTotalCount, rounds = t.masterRows('colosseum').filter((r) => r.colosseumStageId === 800).sort((a, b) => a.round - b.round);
  const places = () => request('/party/member/list').partyUserList.map((m) => [m.supportUserId, m.userColosseumRanking]);
  t.player.colosseum = { kept: 800 };
  t.player.party = { host: 2, members: [2, 5, 8] };
  assert.strictEqual(rows('/ranking/colosseum/own').colosseumRankingOwn.rankingStatus, 4, 'the player has not taken part');
  const top = list('/ranking/colosseum');
  assert.ok(top.length === 10 && !mine(top), 'the others have');
  assert.deepStrictEqual(places()[0], [1, 0]);
  t.colosseum().setProgress(800, 70);
  const all = list('/ranking/colosseum/own'), me = mine(all);
  checkBoard(all, score);
  assert.deepStrictEqual([score(me), me.rank], [70, 10001]);
  assert.deepStrictEqual(list('/ranking/colosseum'), all.slice(0, 10), 'Top 10');
  for (const { userColosseum: { userRank, userStageCount, userStageTotalCount }, arrivalTime } of all) {
    assert.strictEqual(rounds.slice(0, userRank - 1).reduce((n, r) => n + r.arrivalStageCount, 0) + userStageCount, userStageTotalCount);
    assert.ok(arrivalTime <= t.serverTime(), arrivalTime);
  }
  assert.strictEqual(t.colosseum().shownRankNow(), me.rank, 'the tile in Quests');
  assert.deepStrictEqual(places(), [1, 200002, 200005, 200008].map((id) => [id, all.find((row) => idOf(row) === id).rank]), 'and the bubbles at home');
}));
run('where_everybody_gets_the_first_prize_your_place_is_among_the_companions', competing((at) => {
  t.player.colosseum = { kept: 900 }; // May 2016: one prize for the ranks 1 to 5,000,000
  t.colosseum().setProgress(900, 2);
  const all = list('/ranking/colosseum/own');
  assert.strictEqual(mine(all).rank, all.indexOf(mine(all)) + 1);
  assert.ok(mine(all).rank > 5, `number ${mine(all).rank}`);
  assert.strictEqual(t.colosseum().shownRankNow(), mine(all).rank);
  at(6.9);
  const event = t.saveEditorCtx().game.eventEntries().find((e) => e.censusId === 'EV-0114'); // January 2017: one for the ranks 1 to 50,000
  t.player.events = { kept: event.censusId };
  t.hsc().setBest(event.stageIds[0], event.hsc.thresholds.at(-1).score);
  const { rank } = mine(list('/ranking/highscore/own'));
  assert.ok(rank > 1, `number ${rank}`);
  assert.strictEqual(call((res) => t.hsc().respondRewardCheck(res, { type: 5 })).lastRankingResults[0].lastRank, rank, 'the results popup says the same');
}));
/** the rankings in a profile: Lux and place, the status and place in the Coliseum, and PvP */
function shownPlaces(userId) {
  const { userRanking, userColosseumRanking: { colosseumStatus, rank }, userPvpRanking } = call(t.respondUserProfile, { userId });
  return { lux: userRanking, coliseum: [colosseumStatus, rank], pvp: userPvpRanking };
}
const NO_PVP = { rank: 0, class: 0, point: 0 };
run('profiles_show_the_places_of_the_boards', competing(() => {
  t.player.colosseum = { kept: 800 };
  assert.deepStrictEqual(shownPlaces(1).coliseum, [1, 0], '1 draws «---» without a round cleared, and 0 would hide the PvP place as well');
  t.colosseum().setProgress(800, 70);
  for (const tie of [false, true]) {
    const { lux } = t.player.bots;
    if (tie) t.player.lux = lux[6] = lux[5]; // the player and two companions
    const { rankingDatas } = request('/ranking/lux/own').luxRanking, rounds = new Map(list('/ranking/colosseum/own').map((row) => [idOf(row), row.rank]));
    assert.strictEqual(rankingDatas.length, 25);
    for (const row of rankingDatas) {
      assert.deepStrictEqual(shownPlaces(idOf(row)), { lux: { lux: row.lux, rank: row.rank }, coliseum: [2, rounds.get(idOf(row))], pvp: NO_PVP }, row.userData.user.userName);
    }
    t.player.party = { host: 2, members: [2, 5, 6] };
    const places = new Map(rankingDatas.map((row) => [idOf(row), row.rank]));
    assert.deepStrictEqual(request('/party/member/list').partyUserList.map((m) => m.userRanking.rank), [1, 200002, 200005, 200006].map((id) => places.get(id)), 'the list of the party');
  }
  t.player.serverOptions = { ranking: 0 };
  assert.deepStrictEqual(shownPlaces(1), { lux: { lux: t.player.lux, rank: 1 }, coliseum: [2, 10001], pvp: NO_PVP }, 'alone on the boards');
  assert.deepStrictEqual(shownPlaces(200005), { lux: { lux: t.botById(200005).lux, rank: 0 }, coliseum: [1, 0], pvp: NO_PVP }, 'nobody else is on them');
}));
run('your_pvp_place_is_in_your_profile_your_bubble_and_in_quests', competing(() => {
  const bubbles = () => request('/party/member/list').partyUserList.map((m) => m.userPvpRanking);
  const tile = () => call(t.respondStageAchievements).stageAchievement.pvpRanking;
  t.player.party = { host: 2, members: [2, 5] };
  t.pvp().setWeek(t.pvp().weekState().open[0].pvpId);
  assert.deepStrictEqual([shownPlaces(1).pvp, bubbles(), tile()], [NO_PVP, [0, 0, 0], { rankingStatus: 2, userPvpRanking: NO_PVP }], 'no battle this week');
  t.pvp().setBattles(5, 2);
  const { userPvpRanking } = mine(t.pvp().respond('/ranking/pvp/own', 'GET').body.pvpRankingOwn.rankingDatas);
  assert.ok(userPvpRanking.rank > 1 && userPvpRanking.point > 0, JSON.stringify(userPvpRanking));
  assert.deepStrictEqual([shownPlaces(1).pvp, bubbles()], [userPvpRanking, [userPvpRanking.rank, 0, 0]]);
  assert.deepStrictEqual(tile(), { rankingStatus: 2, userPvpRanking }, 'the Coliseum tile');
  assert.deepStrictEqual(shownPlaces(200005).pvp, NO_PVP, 'the companions do not fight there');
}));
console.log('test-bots-server: OK');
