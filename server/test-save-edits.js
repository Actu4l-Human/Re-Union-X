#!/usr/bin/env node
// The areas of the save editor (save-edit-*.js): what follows from a value changes with it, as when the game itself changes it. The
// game's own requests are the measure wherever there is one. The editor's own part is in test-save-editor.js.
//   node server/test-save-edits.js [master_data]
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khux-test-save-edits-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const MASTER = process.env.KHUX_MASTER_DIR = path.resolve(process.argv[2] || process.env.KHUX_MASTER_DIR || path.join(__dirname, 'master_data'));
if (!fs.existsSync(path.join(MASTER, 'medal.json'))) { console.log('test-save-edits: SKIP (no master data)'); process.exit(0); }
const DARK = fs.existsSync(path.join(process.env.KHUX_DARK_MASTER_DIR || path.join(__dirname, 'dark_master'), 'darkCard.json'));
process.env.KHUX_SAVE = path.join(dir, 'player.json');
process.env.KHUX_PET = '1';
// two Cross Boards in every Story week, the second open once the first is complete
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'khux-test-save-edits-data-'));
process.on('exit', () => fs.rmSync(data, { recursive: true, force: true }));
const CROSS = [2900001, 2900002], DAY = 86400000;
const weekCoin = Object.fromEntries(Array.from({ length: 2200 }, (_, i) => [new Date(Date.UTC(2016, 0, 1) + i * DAY).toISOString().slice(0, 10), 1]));
process.env.KHUX_MULTI_BOARDS = path.join(data, 'multi_boards.json');
fs.writeFileSync(process.env.KHUX_MULTI_BOARDS, JSON.stringify({ coins: { 1: CROSS }, weekCoin, openAfter: { [CROSS[1]]: CROSS[0] } }));
// Events around the first Story week, 2016-04-07 to 04-13. EV-NOW is a rerun of EV-PAST: the same quest, Event Coins of their own
const STAGES = JSON.parse(fs.readFileSync(path.join(MASTER, 'stage.json'), 'utf8'));
const quests = (from, to, ok = () => true) => STAGES.filter((r) => r.stageId >= from && r.stageId < to && ok(r)).map((r) => r.stageId);
const [COINS] = quests(4000000, 4010000, (r) => r.validClearGetItem === 1 && r.clearGetItemType[0] === 2 && r.submissionRewardType.slice(0, 3).every((x) => x === 15));
const [ONE, TWO, SCORE, TIME, UNION, FIRST, DATED, DAILY, NEXT] = quests(4000000, 4010000, (r) => !r.validClearGetItem && r.submissionRewardType.slice(0, 3).join() === '2,3,3');
const [NOWHERE] = quests(4000000, 4010000, (r) => /^sMpn_\d+$/.test(r.mapName) && r.submissionRewardType.slice(0, 2).every(Boolean));
const event = (censusId, start, end, stageIds, more) => ({ censusId, evStageId: stageIds[0], name: censusId, start, end, available: true, stageIds, quests: stageIds.map((stageId) => ({ stageId, served: true })), ...more });
const jewels = (num) => [{ type: 2, id: 0, num }];
const ranks = (key, values) => ({ brackets: values.map((v, i) => ({ startRank: 3 - i, endRank: 3 - i, rewards: jewels(100 * (i + 1)) })), thresholds: values.map((v, i) => ({ startRank: 3 - i, endRank: 3 - i, [key]: v })) });
process.env.KHUX_EVENT_INDEX = path.join(data, 'events.json');
fs.writeFileSync(process.env.KHUX_EVENT_INDEX, JSON.stringify({ boardSets: { past: { censusIds: ['EV-PAST'] }, now: { censusIds: ['EV-NOW'] } }, entries: [
  event('EV-PAST', '2016-04-01', '2016-04-05', [COINS], { boardSet: 'past' }),
  event('EV-NOW', '2016-04-07', '2016-04-13', [COINS], { boardSet: 'now', quests: [{ stageId: COINS, served: true, sharedWith: 'EV-PAST' }] }),
  event('EV-BONUS', '2016-04-01', '2016-04-05', [ONE, TWO], { communityBonus: { ready: true, stageIds: [ONE, TWO], rewards: jewels(500) } }),
  event('EV-SCORE', '2016-04-01', '2016-04-05', [SCORE], { hsc: { rankingId: 1, ...ranks('score', [1000, 5000, 9000]), milestones: [{ score: 2000, rewards: jewels(7) }, { score: 9000, rewards: jewels(9) }] } }),
  event('EV-TIME', '2016-04-01', '2016-04-05', [TIME], { timeTrial: { run: 1, stageIds: [TIME], ...ranks('time', [6000, 4000, 2000]) } }),
  event('EV-UNION', '2016-04-01', '2016-04-05', [UNION], { communityBonus: { readyUnions: [1, 2], byUnion: { 1: [UNION], 2: [TWO] }, rewards: jewels(900) } }),
  event('EV-WEEKS', '2016-04-07', '2016-04-27', [FIRST, DATED, DAILY, NEXT], {
    rows: [['2016-04-07', '2016-04-20', [FIRST, DATED, DAILY]], ['2016-04-21', '2016-04-27', [NEXT]]].map(([start, end, stageIds]) => ({ evStageId: stageIds[0], start, end, available: true, stageIds })),
    quests: [{ stageId: FIRST }, { stageId: DATED, openFrom: '2016-04-14' }, { stageId: DAILY, days: ['2016-04-15'] }, { stageId: NEXT }].map((q) => ({ ...q, served: true })) }),
  event('EV-NOWHERE', '2016-04-01', '2016-04-05', [NOWHERE]),
  event('EV-LATER', '2018-01-01', '2018-01-07', [ONE]),
] }));
const CID = [970010, 970020], [GIFT] = quests(970000, 980000, (r) => r.validClearGetItem === 1 && r.clearGetItemType[0] === 2);
const special = (key, stageIds, more) => ({ key, evStageId: stageIds[0], name: key, periods: [1], days: 'all', stageIds, useAp: stageIds.map(() => 1), ...more });
process.env.KHUX_SPECIAL_INDEX = path.join(data, 'special.json');
fs.writeFileSync(process.env.KHUX_SPECIAL_INDEX, JSON.stringify({ catalog: { evStageId: 7000, stageIds: [970000], useAp: [0] }, entries: [
  ...CID.map((id, i) => special(`cid-${i}`, [id], { resetGroup: 'cid' })), special('cid-again', [CID[0]]), special('gift', [GIFT]), special('later', [970030], { periods: [5] })] }));
// up to quest 750 the story is in the first Story week, after it in October 2018: PvP began in May 2018
process.env.KHUX_GACHA_BANNERS = path.join(data, 'gacha.json');
fs.writeFileSync(process.env.KHUX_GACHA_BANNERS, JSON.stringify({ banners: [], story: [[1, 750, '2016-04-07'], [751, 979, '2018-10-09']] }));
const RAID = 980001;
process.env.KHUX_RAID_MODELS = path.join(data, 'raid_models.json');
fs.writeFileSync(process.env.KHUX_RAID_MODELS, '{}');
process.env.KHUX_RAID_INDEX = path.join(data, 'raids.json');
fs.writeFileSync(process.env.KHUX_RAID_INDEX, JSON.stringify({ entries: [{ key: 'WW-1/Beginner', censusId: 'WW-1', family: 'weekly', start: '2016-04-01', end: '2016-04-05', tier: 'Beginner', boss: 'Behemoth', available: true, stageId: RAID, evStageId: 8001 }] }));
const { _test: t } = require('./server');
const { player } = t;
const log = console.log;
const run = (name, fn) => { console.log = () => {}; try { reset(); fn(); } finally { console.log = log; } console.log(`ok ${name}`); };

function reset() {
  for (const n of fs.readdirSync(dir)) fs.rmSync(path.join(dir, n), { recursive: true });
  for (const k of Object.keys(player)) delete player[k];
  Object.assign(player, { name: 'Test', created: true, unionId: 1, gender: 1, lux: 0, money: 0, freeStone: 0, spherePoint: 0, medals: [], materials: {}, titles: [], keyblades: [], stageScores: {}, clearMissions: {} });
}
function request(method, address, body) {
  const out = {};
  t.respondSaveEditor({ writeHead(code) { out.code = code; }, end(b) { out.text = String(b); } }, { method, url: `/web/save/${address}`, headers: { 'content-type': 'application/json' } }, body);
  return out;
}
const fields = (address) => { const { code, text } = request('GET', address); assert.strictEqual(code, 200, address); return JSON.parse(/id="data">([\s\S]*?)<\/script>/.exec(text)[1]).fields; };
const shown = (address, id) => fields(address)[id].value;
const edit = (address, field, value) => JSON.parse(request('POST', address, { field, value }).text);
const set = (address, field, value = true) => { const r = edit(address, field, value); assert.ok(r.ok, `${address} ${field}=${value}: ${r.why}`); return r.said; };
const refused = (address, field, value = true) => { request('GET', address); // on a new save the game sets up its week as a page asks for it
  const before = JSON.stringify(player), r = edit(address, field, value); assert.strictEqual(r.ok, false); assert.strictEqual(JSON.stringify(player), before); return r.why; };
const game = (respond, body) => { let out; respond({ writeHead() {}, end(b) { out = JSON.parse(b); } }, body); return out; };

const rows = t.masterRows('medal'), row = (id) => rows.find((r) => r.medalId === id);
const own = (medalId, n = 1) => { t.grantItem(3, medalId, n); return player.medals.at(-n).userMedalId; };
const medal = (id) => t.userMedalList().find((m) => m.userMedalId === id);
const MUSHU = { 3: 21033, 4: 21034, 6: 21036, 7: 300120 };
const FODDER = rows.find((r) => r.type === 1 && r.rare === 1 && !r.validPack && r.materialExp > 0 && r.medalId > 7).medalId;
const PACK = rows.find((r) => r.validPack && r.type !== 1 && r.rare <= 6 && !r.validEvolve).medalId;

// ---- the player --------------------------------------------------------------------------------------------------------------
run('a_level_is_where_its_lux_starts', () => {
  for (const lv of [2, 10, 73, 300, fields('player').level.max]) {
    set('player', 'level', lv);
    assert.deepStrictEqual([t.luxRankFor(player.lux), shown('player', 'lux')], [lv, player.lux]);
    if (Number.isSafeInteger(player.lux)) assert.strictEqual(t.luxRankFor(player.lux - 1), lv - 1); // the last levels need more Lux than a double counts one by one
  }
  set('player', 'level', 1);
  assert.strictEqual(player.lux, 0);
});

run('new_levels_pay_what_a_battle_pays', () => {
  const lux = t.masterRows('player').find((r) => r.lv === 20).needExp;
  t.addBattleLux(lux);
  const paid = player.spherePoint;
  assert.ok(paid > 0);
  reset();
  set('player', 'lux', lux);
  assert.strictEqual(player.spherePoint, paid);
});

run('the_lux_of_this_week_is_its_own_number', () => {
  set('player', 'week', 5000);
  set('player', 'week', 1200);
  assert.deepStrictEqual([player.weeklyLux.lux, player.lux, t.partyDeps().weeklyLux()], [1200, 0, 1200]);
});

const birthday = () => {
  const req = Object.assign(new (require('events'))(), { url: '/user/birthday', method: 'GET', headers: {} });
  let out;
  t.handler('http')(req, { writeHead() {}, end(b) { out = JSON.parse(b); } });
  req.emit('end');
  return out.birthday;
};
run('a_birthday_is_a_month_of_a_year', () => {
  assert.deepStrictEqual([birthday(), refused('player', 'birthMonth', 5)], [0, 'Set the year first.']);
  set('player', 'birthYear', 1990);
  set('player', 'birthMonth', 5);
  assert.deepStrictEqual([birthday(), player.birthday], [199005, '1990-05-01 00:00:00']);
  game(t.respondUserCreate, { name: 'Test', unionId: 1, birthday: '2001-11-01 00:00:00' }); // as the client sends it
  const { birthYear, birthMonth } = fields('player');
  assert.deepStrictEqual([birthYear.value, birthMonth.value, birthYear.min, birthYear.max], [2001, 11, 1910, 2016]);
  assert.ok(request('GET', 'player').text.includes('>2001</button>')); // a year, not 2,001
  set('player', 'birthYear', 1988);
  assert.strictEqual(birthday(), 198811);
});

run('the_other_gender_wears_its_own_clothes', () => {
  const genderOf = new Map(t.masterRows('avatarParts').map((r) => [r.avatarPartsId, r.gender]));
  for (const v of [2, 1]) {
    set('player/avatar', 'gender', v);
    const a = player.avatar;
    assert.deepStrictEqual([player.gender, a.gender], [v, v]);
    for (const id of [a.hairPartsId, a.bodyPartsId, a.facePartsId]) assert.ok([0, v].includes(genderOf.get(id) ?? 0), `part ${id} on ${v}`);
  }
});

run('what_is_worn_cannot_be_removed', () => {
  const [title, other] = t.masterRows('title').filter((r) => r.category !== 1).map((r) => r.titleId);
  set('player/titles', 'title-get', title); set('player/titles', 'title-get', other);
  set('player/titles', 'titleLeftId', title);
  assert.strictEqual(refused('player/titles', 'title-remove', title), 'The game does not allow this value.');
  set('player/titles', 'title-remove', other);
  assert.deepStrictEqual(player.titles, [title]);
});

// ---- items -------------------------------------------------------------------------------------------------------------------
run('jewels_set_by_hand_mark_the_save', () => {
  set('items', 'freeStone', 500);
  const { since } = player.whale;
  set('items', 'freeStone', 500); // nothing changes
  set('items', 'freeStone', 900);
  assert.deepStrictEqual(player.whale, { since, count: 2 });
  set('items', 'money', 10);
  assert.strictEqual(player.whale.count, 2);
});

run('the_medal_storage_becomes_what_was_set', () => {
  own(FODDER, 300);
  player.medalMaxExtra = 2900; // bought room beyond the end: more Medals raise the room they start from
  const { value, min, max } = fields('items').storage;
  assert.deepStrictEqual([value, max], [3000, 3000]);
  for (const v of [min, 1501, max]) { set('items', 'storage', v); assert.deepStrictEqual([t.maxMedal(), shown('items', 'storage')], [v, v]); }
});

run('coliseum_coins_are_those_of_the_live_season', () => {
  assert.strictEqual(fields('items').coliseum, undefined); // it opens later in the story
  set('story', 'story', 140);
  for (const n of [700, 30]) { set('items', 'coliseum', n); assert.strictEqual(t.colosseum().coinsOf(), n); }
});

// ---- Medals ------------------------------------------------------------------------------------------------------------------
// the measure is the game's Level Up: with the EXP the editor gives a level, one point less is not enough for it
run('a_medal_level_is_where_its_exp_starts', () => {
  const curves = new Map(rows.filter((r) => r.type === 1 && r.maxLv >= 60 && r.medalId > 7).map((r) => [r.expType, r.medalId]));
  assert.ok(curves.size > 1);
  for (const [, medalId] of curves) for (const lv of [2, 31, row(medalId).maxLv]) {
    player.money = 1e9;
    const id = own(medalId);
    const feed = (level, exp) => { player.medalState[id] = { level, exp }; game(t.respondMedalEnhance, { baseUserMedalId: id, componentUserMedalIds: [own(FODDER)], numbers: [], isGreatSuccess: 0 }); return medal(id); };
    set(`medals/${id}`, 'level', lv);
    const { level, exp } = medal(id), gain = feed(1, 0).exp;
    assert.strictEqual(level, lv);
    assert.ok(gain > 0);
    if (exp >= gain) assert.deepStrictEqual([feed(lv - 1, exp - gain - 1).level, feed(lv - 1, exp - gain).level], [lv - 1, lv], `medal ${medalId} level ${lv}`);
    else assert.ok(feed(1, 0).level >= lv);
  }
});

run('a_form_can_be_changed_and_changed_back', () => {
  const id = own(MUSHU[4]), at = `medals/${id}`;
  set(at, 'level', 30);
  for (const form of [MUSHU[3], MUSHU[7], MUSHU[4]]) {
    set(at, 'form', form);
    assert.deepStrictEqual([medal(id).medalId, medal(id).level, medal(id).exp, shown(at, 'form')], [form, 1, 0, form]);
  }
});

run('a_form_keeps_only_what_it_has_room_for', () => {
  const id = own(MUSHU[4]), at = `medals/${id}`;
  set(at, 'form', MUSHU[7]);
  set(at, 'strongest');
  const traits = Object.keys(fields(at)).filter((k) => k.startsWith('t1-'));
  assert.strictEqual(traits.length, row(MUSHU[7]).shuffleskillSlot);
  for (const slot of traits) set(at, slot, fields(at)[slot].items[1][0]);
  set(at, 'form', MUSHU[3]);
  const low = row(MUSHU[3]), now = medal(id);
  assert.strictEqual(player.medalTraits[id].length, low.shuffleskillSlot);
  assert.ok(now.attackUpperNumber <= low.addMaxAttack && now.defenseUpperNumber <= low.addMaxDefense && now.upperCost <= low.cost - low.minCost);
});

run('full_strength_is_the_end_of_every_limit', () => {
  set('story', 'story', 40);
  const id = own(MUSHU[7]), at = `medals/${id}`, r = row(MUSHU[7]);
  set(at, 'strongest');
  const f = fields(at);
  for (const key of ['level', 'attackUpperNumber', 'defenseUpperNumber', 'upperCost', 'guilt']) if (f[key]) assert.strictEqual(f[key].value, f[key].max, key);
  assert.deepStrictEqual([medal(id).level, f.dots.value], [r.maxLv, f.dots.items.length - 1]);
});

run('a_special_attack_bonus_needs_every_dot', () => {
  const id = own(MUSHU[7]), at = `medals/${id}`;
  assert.strictEqual(refused(at, 'guilt', 10), 'It opens with Story Quest 34.');
  set('story', 'story', 34);
  const { dots, guilt } = fields(at), all = dots.items.length - 1;
  set(at, 'guilt', guilt.max);
  assert.deepStrictEqual([medal(id).burstUpperNumber, medal(id).guiltFactor], [all, guilt.max * 100]);
  set(at, 'dots', all - 1);
  assert.strictEqual(medal(id).guiltFactor, 0);
});

run('copies_count_every_stack', () => {
  const id = own(PACK, 138), at = `medals/${id}`, count = () => t.userMedalList().filter((m) => m.medalId === PACK).length;
  assert.strictEqual(shown(at, 'copies'), 138);
  for (const n of [120, 50, 1, 140]) { set(at, 'copies', n); assert.deepStrictEqual([count(), shown(at, 'copies')], [n, n]); }
  set(at, 'remove');
  assert.strictEqual(count(), 0);
});

run('a_locked_medal_stays', () => {
  const id = own(MUSHU[4]), at = `medals/${id}`;
  set(at, 'lock', 1);
  assert.strictEqual(refused(at, 'remove'), 'Unlock it first.');
  set(at, 'lock', 0);
  set(at, 'remove');
  assert.strictEqual(medal(id), undefined);
});

run('a_removed_medal_leaves_every_deck', () => {
  const [id, other] = [own(MUSHU[4]), own(MUSHU[4])], deck = () => [id, other, 0, 0, 0];
  Object.assign(player, { deck: deck(), keybladeDecks: { 7: deck() }, keybladeDeckSets: { 7: { 2: deck() } }, supportUserMedalId: id });
  set(`medals/${id}`, 'remove');
  for (const d of [player.deck, player.keybladeDecks[7], player.keybladeDeckSets[7][2]]) assert.deepStrictEqual(d, [0, other, 0, 0, 0]);
  assert.strictEqual(player.supportUserMedalId, undefined);
  assert.strictEqual(request('GET', `medals/${id}`).code, 404);
});

run('a_full_storage_takes_no_medal', () => {
  own(FODDER, 3000);
  assert.strictEqual(refused(`medals/new-${MUSHU[7]}`, 'get'), 'Your Medal storage is full. Make room first.');
});

// ---- Keyblades ---------------------------------------------------------------------------------------------------------------
run('a_lower_keyblade_level_closes_its_slots', () => {
  const at = 'keyblades/1', levels = fields(at).level.items.map((x) => x[0]), slots = (id) => t.masterRows('keyblade').find((r) => r.keybladeId === id).validConsist;
  const [low, top] = [levels[0], levels.at(-1)];
  assert.ok(slots(low) < slots(top));
  set(at, 'level', top);
  player.deck = Array.from({ length: 5 }, () => own(MUSHU[4]));
  const kept = player.deck.slice(0, slots(low));
  set(at, 'level', low);
  assert.deepStrictEqual(player.deck, [...kept, ...Array(5 - kept.length).fill(0)]);
  const [k] = t.ownedKeyblades();
  assert.deepStrictEqual([k.keybladeId, k.burst <= t.kbEvo().fullGauge(k)], [low, true]);
});

// ---- the story ---------------------------------------------------------------------------------------------------------------
run('going_forward_pays_every_quest_once', () => {
  set('story', 'story', 30);
  assert.strictEqual(t.stageNumber(t.lastStoryStageId()), 30);
  const owned = t.ownedKeyblades().length, wallet = () => [player.freeStone, player.money, player.spherePoint, player.medals.length];
  t.grantMissingKeyblades(); // what the game's next start would still owe
  assert.strictEqual(t.ownedKeyblades().length, owned);
  assert.ok(owned > 1);
  const first = wallet();
  set('story', 'story-objectives');
  const full = wallet();
  assert.ok(full.some((n, i) => n > first[i]));
  assert.strictEqual(refused('story', 'story-objectives'), 'All done in your finished quests.');
  set('story', 'story', 20);
  assert.deepStrictEqual([t.stageNumber(t.lastStoryStageId()), wallet()], [20, full]); // going back takes nothing away
});

run('proud_mode_waits_for_the_story', () => {
  set('story', 'story', 20);
  assert.strictEqual(refused('story', 'proud', 1), 'Not open yet at this point of the story.');
});

run('a_board_is_free_and_pays_everything_on_it', () => {
  set('story', 'story', 60);
  player.spherePoint = 7;
  const [id, f] = Object.entries(fields('boards')).find(([k]) => /^b\d/.test(k)), boardId = Number(id.slice(1)), before = player.sphereBonus?.attack || 0;
  assert.strictEqual(f.kind, 'button');
  const parts = (player.avatarParts || []).length;
  set('boards', id);
  assert.ok(player.spherePoint >= 7);
  const cells = t.userSphereAll().userSphereDatas.find((d) => d.sphereBoardId === boardId);
  assert.ok(cells);
  assert.ok((player.sphereBonus?.attack || 0) > before || (player.avatarParts || []).length > parts, 'the board paid something');
  assert.strictEqual(refused('boards', id), 'This can no longer be changed. Open the page again.');
});

// Cross Boards share their price rows, which carry the number of another board
run('a_cross_board_is_free_too', () => {
  player.multiPoint = 7;
  const listed = () => CROSS.filter((id) => `b${id}` in fields('boards'));
  assert.deepStrictEqual(listed(), [CROSS[0]]);
  set('boards', `b${CROSS[0]}`);
  assert.deepStrictEqual([player.multiPoint, listed()], [7, [CROSS[1]]]);
});

run('all_boards_means_those_that_open_on_the_way_too', () => {
  player.multiPoint = 7;
  set('boards', 'all');
  assert.deepStrictEqual([player.multiPoint, refused('boards', 'all')], [7, 'All complete.']);
});

// ---- event, raid and Special quests --------------------------------------------------------------------------------------------
// what a quest leaves behind: what the player got, and the records
const got = () => JSON.parse(JSON.stringify({ jewels: player.freeStone, coins: player.eventCoins, raidCoins: player.raidSpherePoint, medals: player.medals.map((m) => m.medalId), materials: player.materials,
  presents: (player.presents || []).map((p) => [p.resourceType, p.resourceId, p.number]), cleared: player.events?.cleared, objectives: player.clearMissions, quests: Object.keys(player.stageScores) }));
const play = (stageId, more = {}) => game(t.respondStageClear, { stageId, clearMissionIds: [1, 2, 3], getPoint: {}, ...more });
/** the same thing in the game and in the editor, each on a new save */
function sameAsPlayed(playing, editing, seen = got) {
  reset();
  playing();
  const played = seen();
  reset();
  editing();
  assert.deepStrictEqual(seen(), played);
  return played;
}

run('a_quest_is_finished_as_in_the_game', () => {
  const event = sameAsPlayed(() => play(COINS), () => set('events/EV-NOW', `q${COINS}`, 'complete'));
  assert.ok(event.jewels > 0 && event.coins.now > 0);
  const raid = sameAsPlayed(() => play(RAID), () => set('events/WW-1', `q${RAID}`, 'complete'));
  assert.deepStrictEqual(raid.objectives, { [RAID]: [1, 2, 3] });
  assert.ok(sameAsPlayed(() => play(CID[0]), () => set('special/970010', `q${CID[0]}`, 'complete')).medals.length > 0);
});

run('a_map_without_a_name_is_left_out', () => {
  const page = () => request('GET', 'events/EV-NOWHERE').text;
  assert.ok(!page().includes('sMpn'));
  set('events/EV-NOWHERE', `q${NOWHERE}`, 'cleared');
  assert.match(page(), />0 of \d objectives</);
});
run('a_cleared_quest_keeps_its_objectives_for_later', () => {
  for (const [at, id] of [['events/EV-NOW', COINS], [`special/${GIFT}`, GIFT]]) {
    sameAsPlayed(() => play(id, { clearMissionIds: [] }), () => set(at, `q${id}`, 'cleared'));
    sameAsPlayed(() => { play(id, { clearMissionIds: [1] }); play(id); }, () => { play(id, { clearMissionIds: [1] }); assert.strictEqual(shown(at, `q${id}`), 'cleared'); set(at, `q${id}`, 'complete'); });
  }
});

run('a_rerun_has_its_own_progress', () => {
  const at = `q${COINS}`, state = () => [shown('events/EV-PAST', at), shown('events/EV-NOW', at), COINS in player.stageScores];
  set('events/EV-NOW', at, 'complete');
  assert.deepStrictEqual(state(), ['new', 'complete', true]);
  const coins = player.eventCoins.now;
  set('events/EV-PAST', at, 'complete');
  assert.deepStrictEqual(player.eventCoins, { now: coins, past: coins });
  set('events/EV-NOW', at, 'new');
  assert.deepStrictEqual(state(), ['complete', 'new', true]);
  set('events/EV-PAST', at, 'cleared');
  assert.deepStrictEqual([state(), player.clearMissions[COINS]], [['cleared', 'new', true], []]);
  set('events/EV-PAST', at, 'new');
  assert.deepStrictEqual([state(), COINS in player.clearMissions], [['new', 'new', false], false]);
  assert.deepStrictEqual(player.eventCoins, { now: coins, past: coins }); // nothing is taken away
});

run('the_bonus_of_an_event_comes_with_its_last_quest', () => {
  const bonus = () => (player.presents || []).filter((p) => p.number === 500).length;
  set('events/EV-BONUS', `q${ONE}`, 'complete');
  assert.strictEqual(bonus(), 0);
  set('events/EV-BONUS', 'all');
  assert.strictEqual(bonus(), 1);
  assert.strictEqual(refused('events/EV-BONUS', 'all'), 'All complete.');
  set('events/EV-BONUS', 'again');
  assert.deepStrictEqual([shown('events/EV-BONUS', `q${ONE}`), shown('events/EV-BONUS', `q${TWO}`)], ['new', 'new']);
  assert.strictEqual(refused('events/EV-BONUS', 'again'), 'None is cleared.');
  set('events/EV-BONUS', 'all');
  assert.strictEqual(bonus(), 2);
});

run('the_bonus_of_another_event_stays_paid', () => {
  set('events/EV-UNION', `q${UNION}`, 'complete');
  player.unionId = 2; // other quests count for this Union
  set('events/EV-NOW', `q${COINS}`, 'complete');
  set('events/EV-NOW', `q${COINS}`, 'new');
  player.unionId = 1;
  t.eventRoutes().payBonuses(); // as at the next login
  assert.strictEqual(player.presents.filter((p) => p.number === 900).length, 1);
});

run('a_high_score_pays_up_to_it', () => {
  const at = 'events/EV-SCORE', records = () => ({ ...got(), scores: player.hsc });
  assert.strictEqual(refused(at, 'score', 6000), 'Clear its quest first.');
  sameAsPlayed(() => play(SCORE, { getPoint: { score: 6000 } }), () => { set(at, `q${SCORE}`, 'complete'); set(at, 'score', 6000); }, records);
  const paid = () => player.presents.reduce((n, p) => n + p.number, 0), first = paid();
  set(at, 'score', 1500);
  assert.deepStrictEqual([shown(at, 'score'), paid()], [1500, first]);
  set(at, 'score', 6000);
  assert.strictEqual(paid(), first + 100 + 7); // the second rank adds 100 to the first, and the milestone at 2,000 points
  sameAsPlayed(() => { play(SCORE, { getPoint: { score: 6000 } }); play(SCORE, { getPoint: { score: 9500 } }); }, () => { set(at, `q${SCORE}`, 'complete'); set(at, 'score', 6000); set(at, 'score', 9500); }, records);
  set(at, `q${SCORE}`, 'new');
  assert.deepStrictEqual([shown(at, `q${SCORE}`), player.hsc], ['new', {}]);
});

run('a_best_time_pays_up_to_it', () => {
  const at = 'events/EV-TIME', records = () => ({ ...got(), times: player.swift });
  sameAsPlayed(() => play(TIME, { conditions: { '37_0': 4000 } }), () => { set(at, `q${TIME}`, 'complete'); set(at, 'time', 4000); }, records);
  set(at, 'time', 6000);
  assert.deepStrictEqual(player.swift['EV-TIME'], { best: 6000, paidIndex: 0 });
  set(at, 'time', 0);
  assert.deepStrictEqual(player.swift, {});
  play(TIME, { conditions: { '37_0': 4321 } }); // between two ranks: shown as it is
  assert.strictEqual(shown(at, 'time'), 4321);
});

run('only_what_the_story_has_reached', () => {
  function listed(address) {
    const { items, to } = JSON.parse(/id="data">([\s\S]*?)<\/script>/.exec(request('GET', address).text)[1]).lists.list;
    for (const [id] of items) assert.strictEqual(request('GET', `${to}${id}`.replace('/web/save/', '')).code, 200, `${to}${id}`);
    return items;
  }
  assert.deepStrictEqual(listed('events').map((x) => x[0]).sort(), ['EV-BONUS', 'EV-NOW', 'EV-NOWHERE', 'EV-PAST', 'EV-SCORE', 'EV-TIME', 'EV-UNION', 'EV-WEEKS', 'WW-1']);
  assert.strictEqual(request('GET', 'events/EV-LATER').code, 404);
  assert.deepStrictEqual(Object.keys(fields('events/EV-WEEKS')), [`q${FIRST}`]); // the others open in a later week
  assert.deepStrictEqual(listed('special').map((x) => x[0]), ['7000', ...CID, GIFT].map(String)); // each quest once
  assert.strictEqual(listed('events').find((x) => x[0] === 'EV-NOW')[4], 'now todo');
});

run('everything_reached_at_once', () => {
  set('events', 'all');
  assert.ok([COINS, ONE, TWO, SCORE, TIME, RAID].every((id) => player.clearMissions[id].length === 3));
  assert.deepStrictEqual(Object.keys(player.eventCoins).sort(), ['now', 'past']);
  assert.strictEqual(refused('events', 'all'), 'All complete.');
});

// Daily Cid starts again in the week after all of its quests are complete
run('a_cid_quest_made_new_again_does_not_reset_the_others', () => {
  set('special', 'all');
  assert.strictEqual(typeof player.special.resetDone.cid, 'number');
  set('special/970010', `q${CID[0]}`, 'new');
  assert.deepStrictEqual([player.special.resetDone, player.clearMissions[CID[1]]], [{}, [1, 2, 3]]);
});

// ---- the Coliseum ----------------------------------------------------------------------------------------------------------------
run('coliseum_rounds_are_cleared_as_in_the_game', () => {
  assert.strictEqual(request('GET', 'coliseum/800').code, 404); // opens with story quest 130
  const JUNE = 1000, at = `coliseum/${JUNE}`; // 2016-06: each of its ranks gives other Medals
  const { tierRound } = require('./colosseum-rules'), start = () => { reset(); set('story', 'story', 130); player.colosseum = { kept: JUNE }; player.medals = []; player.presents = []; };
  const season = () => { const { cleared, bestAt, ...st } = player.colosseum.seasons[JUNE]; return { ...st, medals: player.medals.map((m) => m.medalId), presents: player.presents.map((p) => [p.resourceType, p.resourceId, p.number]) }; };
  start();
  const c = t.colosseum(), { tiers } = c.liveSeason();
  const last = c.seasonDetail(JUNE).ranked.map((r) => r.rounds).sort((a, b) => a - b)[2] + 1; // past the third rank
  for (let n = 1; n <= last; n++) {
    const { tier, round } = tierRound(tiers, n);
    player.colosseum.fight = { season: JUNE, tier, round }; // as POST /colosseum/start leaves it
    game(c.clear, { rank: tier, stageCount: round });
  }
  const played = season();
  assert.deepStrictEqual([played.last, played.ranked.paidIndex, played.tierRewards.length > 1], [last, 2, true]);
  start();
  set(at, 'round', last);
  assert.deepStrictEqual(season(), played);
  set(at, 'round', 5);
  assert.deepStrictEqual([season().last, season().open, season().tierRewards, season().coins], [5, 6, [], played.coins]);
  set(at, 'tier', 1);
  assert.deepStrictEqual([season().last, season().tierRewards], [tiers[0].rounds, [1]]);
  set(at, 'round', 0);
  assert.deepStrictEqual(player.colosseum.seasons[JUNE], { last: 0, open: 1, coins: season().coins, cleared: [], tierRewards: [], bestAt: null });
  set(at, 'coins', 77);
  assert.strictEqual(c.coinsOf(), 77);
});

// ---- PvP -------------------------------------------------------------------------------------------------------------------------
const pvpWeek = () => require('./clock').weekIndex(t.sessionRealMs());
const pvpNow = () => t.pvp().respond('/pvp', 'GET').body.pvp;
const offered = () => fields('pvp').week.items.map((x) => x[0]); // the newest first
/** a story in 2018 and the newest PvP week its Keyblades can enter */
const openPvp = () => { set('story', 'story', 751); set('pvp', 'week', offered()[0]); player.presents = []; };
const fought = () => ({ ...Object.fromEntries(['wins', 'played', 'points', 'paid'].map((k) => [k, player.pvp[k][pvpWeek()]])), presents: got().presents });
/** battles of the game: 1 won, 2 lost. How many a day allows is not looked at here */
function fight(...results) {
  for (const resultType of results) {
    player.pvp.days = {};
    const [{ supportUser }] = t.pvp().respond('/pvp/vs_list', 'GET').body.vsUsers;
    assert.ok(t.pvp().respond('/pvp/start', 'POST', { vsUserId: supportUser.supportUserId }).body.pvp);
    t.pvp().respond('/pvp/clear', 'POST', { resultType });
  }
}

run('pvp_opens_with_the_story', () => {
  assert.deepStrictEqual(fields('pvp'), {});
  set('story', 'story', 751);
  assert.deepStrictEqual(Object.keys(fields('pvp')), ['week']); // none is on this week: the game week began in 2016
  const dates = new Map(t.masterRows('pvp').map((r) => [r.pvpId, r.startTime.slice(0, 10)])), ids = offered();
  assert.ok(ids.length > 1 && ids.every((id, i) => dates.get(id) <= '2018-10-15' && (!i || dates.get(id) < dates.get(ids[i - 1]))));
  for (const id of ids) {
    set('pvp', 'week', id);
    assert.deepStrictEqual([pvpNow().pvpId, t.pvp().achievementsRanking().rankingStatus], [id, 2]);
  }
});

run('pvp_battles_set_here_are_as_good_as_fought', () => {
  const played = sameAsPlayed(() => { openPvp(); fight(1, 2, 1, 1, 2, 1, 1); }, () => { openPvp(); set('pvp', 'won', 5); set('pvp', 'other', 2); }, fought);
  assert.deepStrictEqual([played.wins, played.played, played.points, played.paid.length, played.presents.length > 0], [5, 7, 520, 2, true]);
  fight(1);
  assert.deepStrictEqual([pvpNow().pvpPoint, shown('pvp', 'won'), shown('pvp', 'other')], [620, 6, 2]);
});

run('fewer_pvp_battles_take_no_prize_away', () => {
  openPvp();
  const prizes = () => player.presents.length, paid = () => player.pvp.paid[pvpWeek()].length;
  set('pvp', 'won', 5);
  const [first, all] = [prizes(), paid()];
  set('pvp', 'won', 3);
  assert.deepStrictEqual([prizes(), paid(), all], [first, 1, 2]);
  set('pvp', 'won', 5);
  assert.ok(prizes() > first && paid() === all);
  set('pvp', 'won', 0);
  assert.strictEqual(t.pvp().respond('/ranking/pvp/own', 'GET').body.pvpRankingOwn.rankingStatus, 4); // «You did not participate»
});

run('a_week_has_seventy_pvp_battles_at_most', () => {
  openPvp();
  set('pvp', 'other', 40); // ten a day, with VIP
  assert.strictEqual(refused('pvp', 'won', 31), 'The game does not allow this value.');
  assert.strictEqual(refused('pvp', 'rank', fields('pvp').rank.items[0][0]), 'A week has 70 battles at most.');
  set('pvp', 'won', 30);
  // battles set here use no try, so the game can still add its own to them
  set('pvp', 'other', 0);
  set('pvp', 'won', 70);
  fight(1, 1);
  set('pvp', 'won', 71);
  assert.strictEqual(refused('pvp', 'won', 72), 'The game does not allow this value.');
});

run('a_pvp_rank_comes_with_its_wins_and_pays_when_the_week_ends', () => {
  openPvp();
  const { items } = fields('pvp').rank, prize = new Map(t.masterRows('rankingReward').map((r) => [r.rankingRewardId, r]));
  assert.ok(items.length > 5 && new Set(items.map((x) => x[0])).size === items.length);
  for (const [id, name] of items) {
    set('pvp', 'rank', id);
    const { pvpRank } = pvpNow(), { startRank, endRank } = prize.get(id);
    assert.ok(startRank <= pvpRank && pvpRank <= endRank, `${name}: ${pvpRank}`);
  }
  for (const [id, name] of [items[0], items.at(-1)]) { // the last one needs no win, but the game pays nobody without a battle
    reset();
    openPvp();
    set('pvp', 'rank', id);
    player.presents = [];
    assert.strictEqual(t.pvp().settleWeeks(t.sessionRealMs() + 7 * DAY), 1, name);
    assert.deepStrictEqual([t.pvp().rewardCheck().rankingRewardIds, player.presents.length], [[id], prize.get(id).validReward]);
  }
});

run('another_pvp_week_begins_without_battles', () => {
  openPvp();
  const [newest, older] = offered();
  set('pvp', 'won', 5);
  const prizes = player.presents.length;
  set('pvp', 'week', older);
  assert.deepStrictEqual([pvpNow().pvpId, pvpNow().pvpPoint, shown('pvp', 'won'), player.presents.length], [older, 0, 0, prizes]);
  set('pvp', 'won', 3);
  assert.ok(player.presents.length > prizes); // its own point prizes
  assert.strictEqual(t.pvp().liveWeek(t.sessionRealMs() + 7 * DAY).pvp.pvpId, newest); // the game goes on after it
});

run('a_pvp_week_plays_to_its_end_when_the_story_goes_back', () => {
  openPvp();
  const { pvpId } = pvpNow();
  set('story', 'story', 700);
  assert.deepStrictEqual([offered(), shown('pvp', 'week')], [[pvpId], pvpId]);
  set('pvp', 'won', 3);
  assert.deepStrictEqual([pvpNow().pvpId, pvpNow().pvpPoint], [pvpId, 300]);
});
// the client keeps the PvP tables it has loaded, with the dates of one week, until a login brings a higher revision
run('the_game_loads_the_tables_of_another_pvp_week', () => {
  const live = () => t.servedMasterRows('pvp', t.sessionRealMs()).filter((r) => !r.startTime.startsWith('2015-01-01')).map((r) => r.pvpId);
  openPvp();
  t.startSession();
  const [newest, older] = offered(), rev = t.sessionRevision();
  t.startSession();
  assert.deepStrictEqual([t.sessionRevision(), live()], [rev, [newest]]);
  set('pvp', 'week', older);
  t.startSession();
  assert.deepStrictEqual([t.sessionRevision(), live()], [rev + 1, [older]]);
  const [copy] = Object.keys(fields('backups'));
  set('backups', copy);
  t.startSession();
  assert.deepStrictEqual([t.sessionRevision(), live()], [rev + 2, [newest]]);
});

// the client loads its tables again only when a login brings another version of them, and it keeps the highest it has seen
run('the_game_loads_its_tables_again_when_the_story_goes_back', () => {
  let version = 0;
  const login = () => { const last = version; t.startSession(); version = t.sessionRevision(); return Math.sign(version - last); };
  openPvp();
  login();
  assert.strictEqual(login(), 0);
  set('story', 'story', 700);
  assert.deepStrictEqual([login(), login()], [1, 0]);
  set('story', 'story', 751);
  assert.strictEqual(login(), 1);
  const [copy] = Object.keys(fields('backups')); // at quest 700
  set('backups', copy);
  assert.deepStrictEqual([shown('story', 'story'), login(), login()], [700, 1, 0]);
});
run('another_pvp_week_and_an_earlier_story_in_one_visit_load_the_tables', () => {
  openPvp();
  t.startSession();
  const version = t.sessionRevision();
  set('pvp', 'week', offered()[1]);
  set('story', 'story', 700);
  t.startSession();
  assert.ok(t.sessionRevision() > version, `${version} -> ${t.sessionRevision()}`);
});

// the weekly missions for PvP battles began with the week of September 18, 2018
run('the_pvp_missions_follow_the_week', () => {
  openPvp();
  const dates = new Map(t.masterRows('pvp').map((r) => [r.pvpId, r.startTime.slice(0, 10)])), [before, after] = [offered().find((id) => dates.get(id) < '2018-09-18'), offered().find((id) => dates.get(id) >= '2018-09-18')];
  const weekly = (id) => { set('pvp', 'week', id); t.startSession(); return t.missionsData().some((m) => m.id === 4901); };
  assert.deepStrictEqual([weekly(before), weekly(after), weekly(before)], [false, true, false]);
});
run('a_login_after_two_months_keeps_the_pvp_prize', () => {
  openPvp();
  set('pvp', 'won', 5);
  const now = pvpWeek(), { pvp } = player;
  for (const k of ['weeks', 'wins', 'played', 'points', 'paid']) { pvp[k][now - 9] = pvp[k][now]; delete pvp[k][now]; }
  pvp.settledBefore = now - 9;
  player.presents = [];
  t.startSession();
  assert.deepStrictEqual([t.pvp().settleWeeks(), player.presents.length > 0], [1, true]);
});
// ---- missions, limits, the Spirit, Dark Road ---------------------------------------------------------------------------------
run('finished_missions_wait_for_the_player', () => {
  const daily = () => { const ids = new Set(t.masterRows('mission').filter((r) => r.missionType === 2).map((r) => r.id)); return t.missionsData().filter((m) => ids.has(m.id)); };
  assert.ok(daily().some((m) => m.status === 0));
  const wealth = JSON.stringify([player.freeStone, player.money, player.materials]);
  set('limits', 'missions2');
  assert.ok(daily().length && daily().every((m) => m.status === 1));
  assert.strictEqual(JSON.stringify([player.freeStone, player.money, player.materials]), wealth);
  game(t.respondMissionReceive, { receiveMissionIds: daily().map((m) => m.id) });
  assert.ok(daily().every((m) => m.status === 2));
  assert.strictEqual(refused('limits', 'missions2'), 'Nothing left to finish.');
  assert.strictEqual(refused('limits', 'missions3'), 'Join a party first: they are missions of a party.');
});

run('todays_tries_come_back', () => {
  const day = require('./clock').dayIndex(t.realNow());
  player.pvp = { days: { [day]: 5, [day - 1]: 5 } };
  set('limits', 'pvp');
  assert.deepStrictEqual(player.pvp.days, { [day - 1]: 5 });
});

run('spirit_parts_it_wears_stay', () => {
  assert.deepStrictEqual(fields('spirit'), {});
  set('story', 'story', 20);
  const { items } = fields('spirit')['part-get'], [a, b] = items.map((x) => x[0]);
  set('spirit', 'part-get', a); set('spirit', 'part-get', b);
  player.pet.coordinates = { ...player.pet.coordinates, 1: { ...player.pet.coordinates?.[1], hat: a } };
  assert.strictEqual(refused('spirit', 'part-remove', a), 'The game does not allow this value.');
  set('spirit', 'part-remove', b);
  assert.deepStrictEqual([a in player.pet.parts, b in player.pet.parts], [true, false]);
});

if (!DARK) console.log('skip a_dark_road_card_that_is_gone_leaves_the_deck (no Dark Road tables)');
else run('a_dark_road_card_that_is_gone_leaves_the_deck', () => {
  assert.deepStrictEqual(fields('dark'), {}); // not opened yet
  require('./dark-battle').state(player.dark = {}, t.serverTime());
  const card = player.dark.cards[0].cardId;
  player.dark.deck[0] = card;
  set('dark', `c${card}`, 0);
  assert.ok(!player.dark.deck.includes(card) && !player.dark.cards.some((c) => c.cardId === card));
  set('dark', `c${card}`, 3);
  assert.strictEqual(player.dark.cards.find((c) => c.cardId === card).enhanceCount, 2);
});
console.log('test-save-edits: OK');
