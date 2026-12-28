#!/usr/bin/env node
// PvP Part 4 Task 4 (plan docs/superpowers/plans/2026-12-01-pvp-part4.md): the generator context built by server.js
// (pvpOpponentCtx) from the real master tables and the gacha catalog, and a generated opponent for an original week.
//   node server/test-pvp-ctx.js [master folder]
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const MASTER = path.resolve(process.argv[2] || path.join(__dirname, 'master_data'));
const SAVE = path.join(os.tmpdir(), `khux-test-pvpctx-${process.pid}.json`);
try { fs.unlinkSync(SAVE); } catch { /* new */ }
process.env.KHUX_MASTER_DIR = MASTER;
process.env.KHUX_SAVE = SAVE;
process.env.KHUX_PET = '1';
process.on('exit', () => { try { fs.unlinkSync(SAVE); } catch { /* gone */ } });
const log = console.log;
const quiet = (fn) => { console.log = () => {}; try { return fn(); } finally { console.log = log; } };
const { _test: t } = quiet(() => require('./server'));
const opponents = require('./pvp-opponents');
const rows = (n) => JSON.parse(fs.readFileSync(path.join(MASTER, n + '.json'), 'utf8'));

const week = rows('pvp').find((r) => r.pvpId === 201805);
const ctx = quiet(() => t.pvpOpponentCtx(week, 300000));
/** a test that asks the PvP routes at the end of the story, because PvP opens late, and always in the same week: the opponents change with it */
const inPvp = (fn) => () => {
  const real = Date.now, [last] = rows('stage').filter((r) => r.stageKind === 1).sort((a, b) => b.id - a.id);
  t.player.stageScores = { [last.stageId]: 1 };
  Date.now = () => Date.UTC(2026, 9, 14, 9);
  try { fn((p, body) => quiet(() => t.pvp().respond(p, body ? 'POST' : 'GET', body).body)); } finally { Date.now = real; }
};
/** the top ten, the player between two others, and one at each prize border */
const rankings = (get) => {
  quiet(() => t.pvp().setBattles(5, 2));
  return ['pvp', 'pvp/own', 'pvp/border'].map((p) => Object.values(get(`/ranking/${p}`))[1].rankingDatas);
};
const tests = {
  pool_from_catalog() {
    assert.ok(ctx.pool.length > 100, `pool ${ctx.pool.length}`);
    assert.strictEqual(ctx.weekDate, '2018-05-01');
    assert.ok(ctx.pool.some((m) => m.role === 'support') && ctx.pool.some((m) => m.role === 'attack'));
    const medal = new Map(rows('medal').map((r) => [r.medalId, r]));
    for (const m of ctx.pool) assert.ok(medal.get(m.medalId).type === 1 && m.medalId < 1000000);
  },
  // user 01-12: the medals released up to the story date, used only when the week's medals cannot reach the band
  late_pool_by_story_date() {
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(ctx.lateDate), `lateDate ${ctx.lateDate}`);
    assert.ok(Array.isArray(ctx.poolLate));
    if (ctx.lateDate > ctx.weekDate) assert.ok(ctx.poolLate.length >= ctx.pool.length);
    else assert.strictEqual(ctx.poolLate.length, 0);
    const late = quiet(() => t.pvpOpponentCtx({ ...week, startTime: '2016-04-07 07:00:00' }, 300000));
    if (late.lateDate > '2016-04-07') assert.ok(late.poolLate.length >= late.pool.length);
  },
  keyblade_series_of_week() {
    const kb = rows('keyblade');
    const cat = (id) => kb.find((r) => r.keybladeId === id).category;
    assert.deepStrictEqual(ctx.keybladeRows.map((s) => s[0].category), week.holdKeyblade.slice(0, week.validHoldKeyblade).map(cat));
    for (const s of ctx.keybladeRows) {
      assert.ok(s.length >= 1 && s.every((r) => r.category === s[0].category));
      for (let i = 1; i < s.length; i++) assert.ok(s[i].lv >= s[i - 1].lv);
    }
  },
  normal_traits_only() {
    const sk = new Map(rows('shuffleskill').map((r) => [r.shuffleSkillId, r]));
    assert.ok(ctx.traits.length > 0);
    for (const x of ctx.traits) assert.strictEqual(sk.get(x.shuffleSkillId).type, 1);
  },
  parts_from_boards() {
    const board = new Set(rows('sphereMasu').flatMap((r) => r.rewardSelect.map((s, i) => (s === 20 || s === 23 ? r.rewardId[i] : 0))).filter(Boolean));
    for (const g of [1, 2]) {
      for (const type of [2, 3, 4, 5, 6, 7]) assert.ok((ctx.parts[g][type] || []).length > 0, `gender ${g} type ${type}`);
      for (const r of [...ctx.parts[g][2], ...ctx.parts[g][7]]) assert.ok(board.has(r.avatarPartsId), `part ${r.avatarPartsId} not a board reward`);
      for (const type of [2, 3, 4, 5, 6, 7]) for (const r of ctx.parts[g][type]) assert.strictEqual(r.gender, g);
    }
  },
  keyblade_element_keys() {
    const e = ctx.keybladeElement(ctx.keybladeRows[0][0], 7000001, 16000001, [8000001, 8000002, 8000003], 10, 5);
    assert.deepStrictEqual(Object.keys(e).sort(), ['burst', 'category', 'deckMedals', 'getDatetime', 'isFavorite', 'keybladeId',
      'skillUpperTotalAttack', 'skillUpperTotalBurst', 'skillUpperTotalDefence', 'skillUpperTotalHp', 'subslotRate', 'totalAttack',
      'totalDefense', 'userDeckId', 'userKeybladeId', 'userKeybladeSubslotId'].sort());
    assert.strictEqual(e.userKeybladeSubslotId, 7000001);
    assert.ok(ctx.petParts.length > 100 && ctx.petParts.every((r) => r.petPartsId && r.partsType));
  },
  generates_for_the_week() {
    const snap = { element: { supportUserId: 1, userName: 'Me', keybladeId: 1 }, userAvatar: { gender: 1 }, userMedals: [], userSkills: [] };
    for (let tier = 1; tier <= 8; tier++) {
      const o = opponents.generate(snap, { vsUserId: 100001, name: 'Corvin', tier, seed: tier }, ctx);
      assert.strictEqual(o.userDecks.length, week.validHoldKeyblade);
      for (const d of o.userDecks) assert.ok(d.deckMedals.every((x) => x > 0), `tier ${tier} deck ${d.deckMedals}`);
    }
  },
  // the cards, the battle and the rankings gave every opponent the title of the player, and the rankings their level too
  opponents_have_titles_and_levels_of_their_own: inPvp((get) => {
    const table = new Map(rows('title').map((r) => [r.titleId, r])), given = new Map(); // given: the word that comes with an outfit
    for (const { rewardSelect, rewardId } of rows('sphereMasu')) rewardSelect.forEach((kind, i) => { if (kind === 23) given.set(rewardId[i], rewardId[rewardSelect.indexOf(7)]); });
    const title = (x) => [x.titleLeftId, x.titleRightId, x.titlePlateId], own = { titleLeftId: 1003, titleRightId: 1004, titlePlateId: 1003 };
    const met = [], meet = (x, avatar) => {
      for (const id of title(x)) assert.ok(table.has(id) && !(table.get(id).require === 4 && table.get(id).value > x.level), `level ${x.level} with «${table.get(id)?.title}»`);
      met.push({ title: title(x).join(), fits: given.get(avatar.bodyPartsId) === x.titlePlateId });
    };
    Object.assign(t.player, own);
    for (const { supportUser: card } of get('/pvp/vs_list').vsUsers) {
      const { userData } = get('/pvp/start', { vsUserId: card.supportUserId }).pvp;
      assert.deepStrictEqual(title(userData.userDetail), title(card), 'in the battle as on the card');
      meet(card, card.userAvatar);
    }
    const [top, [above, me, below], border] = rankings(get);
    for (const x of [...top, above, below, ...border]) meet(x.userData.userDetail, x.userAvatar);
    const level = (x) => x.userData.userDetail.level, levels = [...top, ...border].map(level);
    assert.deepStrictEqual([title(me.userData.userDetail), level(me)], [title(own), t.luxRankFor(t.player.lux)], 'the player');
    assert.deepStrictEqual(levels, [...levels].sort((a, b) => b - a), 'a better rank, a higher level');
    assert.ok(levels[0] > levels[9] && levels[9] > levels[10], `levels ${levels}`);
    assert.ok(met.every((x) => x.title !== title(own).join()), 'nobody has the title of the player');
    const words = met.flatMap((x) => x.title.split(',').slice(0, 2)), most = Math.max(...words.map((word) => words.filter((w) => w === word).length));
    assert.ok(most < met.length / 3, `${most} of ${met.length} like the same word`);
    assert.ok(met.filter((x) => x.fits).length > met.length / 2, 'most titles come with the outfit');
  }),
  // it was matched to the player's, so for a beginner the best of 100,000 players had what beginners have
  equipment_in_the_rankings_fits_the_rank: inPvp((get) => {
    const medal = new Map(rows('medal').map((r) => [r.medalId, r])), cards = get('/pvp/vs_list').vsUsers, [top, [, me], border] = rankings(get);
    const gear = (x) => x.userMedals.map((m) => ({ rare: medal.get(m.medalId).rare, grown: m.level / medal.get(m.medalId).maxLv })); // grown: 1 at the last level
    const says = (x) => `${x.userPvpRanking.rank}: ${gear(x).map((m) => `${m.rare}* ${Math.round(100 * m.grown)}%`).join(', ')}`;
    const attack = ({ userKeyblades: all }) => all.reduce((sum, k) => sum + k.totalAttack, 0) / all.length;
    for (const x of top) assert.ok(gear(x).every((m) => m.rare === 7 && m.grown > 0.89), says(x));
    const last = border[border.length - 1], middle = border[Math.floor(border.length / 2)];
    assert.ok(gear(last).every((m) => m.rare <= 4 && m.grown < 0.32), says(last));
    assert.ok(attack(top[0]) > 1.5 * attack(middle) && attack(middle) > 1.5 * attack(last), [top[0], middle, last].map(attack).join(' > '));
    // the opponents to fight still match the player: a new one meets the weakest of the week, who have about twice as much
    assert.ok(cards.every((c) => c.attackAverage < 3 * attack(me)), `cards ${cards.map((c) => c.attackAverage)} for a player with ${attack(me)}`);
  }),
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try { fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); }
}
if (failed) { console.log(`${failed} failed`); process.exit(1); }
console.log('all ok');
