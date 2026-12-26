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
const refused = (address, field, value = true) => { const before = JSON.stringify(player), r = edit(address, field, value); assert.strictEqual(r.ok, false); assert.strictEqual(JSON.stringify(player), before); return r.why; };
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
