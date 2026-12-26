// Companion roster and generated profiles. Run with node server/test-bots.js.
'use strict';
const assert = require('assert');
const bots = require('./bots');

let failed = 0;
const run = (name, fn) => { try { fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); } };

const avatar = { gender: 1, hairPartsId: 5 };
function context() {
  const medal = (medalId, rare, role) => ({ medalId, rare, role, attribute: 1, darklight: 1, maxLv: 100,
    attack: 1000 * rare, maxAttack: 2000 * rare, defense: 500 * rare, maxDefense: 1000 * rare });
  return {
    keybladeRows: [[{ keybladeId: 4000, validConsist: 1 }, { keybladeId: 4010, validConsist: 2 }]],
    pool: [medal(101, 4, 'attack'), medal(102, 5, 'attack'), medal(103, 6, 'support'), medal(104, 7, 'attack')],
    traits: [101, 102, { shuffleSkillId: 103, type: 2 }], parts: null, now: '2018-01-02 10:00:00',
    keybladeElement: (row, userKeybladeId, userDeckId, deckMedals, totalAttack, totalDefense) =>
      ({ userKeybladeId, keybladeId: row.keybladeId, userDeckId, deckMedals, totalAttack, totalDefense }),
  };
}

run('roster_stable', () => {
  const list = bots.roster(42), names = list.map((b) => b.name);
  assert.deepStrictEqual(list, bots.roster(42));
  assert.strictEqual(list.length, 24);
  assert.deepStrictEqual(list.map((b) => b.userId), Array.from({ length: 24 }, (_, i) => 200001 + i));
  assert.strictEqual(new Set(names).size, 24);
  assert(names.every((name) => bots.NAMES.includes(name)));
  assert.notDeepStrictEqual(names, bots.roster(43).map((b) => b.name));
  assert(!bots.isBot(200000) && bots.isBot('200001') && bots.isBot(200024) && !bots.isBot(200025));
});

run('switch', () => {
  assert.strictEqual(bots.on('support', {}), true);
  assert.strictEqual(bots.on('support', { KHUX_BOTS: '' }), true);
  assert.strictEqual(bots.on('support', { KHUX_BOTS: '0' }), false);
  assert.strictEqual(bots.on('ranking', { KHUX_BOTS: 'support,ranking' }), true);
  assert.strictEqual(bots.on('party', { KHUX_BOTS: 'support,ranking' }), false);
  assert.strictEqual(bots.on('profile', {}), true);
  assert.strictEqual(bots.on('profile', { KHUX_BOTS: 'profile' }), true);
  assert.strictEqual(bots.on('relief', {}), true);
  assert.strictEqual(bots.on('cross', {}), true);
  assert.strictEqual(bots.on('cross', { KHUX_BOTS: '1' }), true);
  assert.strictEqual(bots.on('cross', { KHUX_BOTS: '0' }), false);
  assert.strictEqual(bots.on('cross', { KHUX_BOTS: 'support,ranking' }), false);
  assert.strictEqual(bots.on('relief', { KHUX_BOTS: 'unknown, relief ' }), true);
  assert.strictEqual(bots.on('unknown', { KHUX_BOTS: 'unknown, relief ' }), false);
});

run('strong_shared_medal', () => {
  const [first, second] = bots.roster(42), ctx = context();
  const p = bots.build(first, ctx, avatar), m = p.userMedal;
  assert.strictEqual(m.medalId, 104);
  assert.strictEqual(m.level, 100);
  assert.strictEqual(m.burstUpperNumber, 4);
  assert.strictEqual(m.userMedalId, 8200101);
  assert.strictEqual(bots.build(second, ctx, avatar).userMedal.userMedalId, 8200201);
  assert.deepStrictEqual(m.userShuffleSkills.map((t) => [t.shuffleSkillId, t.type]).sort(), [[101, 1], [102, 1], [103, 2]]);
  assert.deepStrictEqual(m.userShuffleSkills.map((t) => t.userShuffleSkillId), [8200102, 8200103, 8200104]);
  assert(m.userShuffleSkills.every((t) => t.userMedalId === m.userMedalId));
  assert.deepStrictEqual(p.userKeyblade, { userKeybladeId: 7200001, keybladeId: 4010, userDeckId: 0,
    deckMedals: [], totalAttack: 26000, totalDefense: 13000 });
});

run('no_pool', () => {
  const bot = bots.roster(42)[0];
  assert.strictEqual(bots.build(bot, { ...context(), pool: [] }, avatar), null);
  assert.strictEqual(bots.build(bot, { ...context(), keybladeRows: [] }, avatar), null);
});

run('element_identity', () => {
  const bot = bots.roster(42)[0], p = bots.build(bot, context(), avatar);
  const e = bots.element(p, { titleLeftId: 7, supportUserId: 1 }, 1);
  assert.strictEqual(e.supportUserId, bot.userId);
  assert.strictEqual(e.userName, bot.name);
  assert.strictEqual(e.partyId, 1);
  assert.strictEqual(e.isParty, 1);
  assert.strictEqual(e.titleLeftId, 7);
  assert.deepStrictEqual(bots.raidUser(p), { userId: bot.userId, name: bot.name, level: 300, userAvatar: avatar });
});

run('lux', () => {
  assert.strictEqual(bots.luxOf({ luxFactor: 6 }, 0), 600000);
  assert.strictEqual(bots.roster(42).filter((p) => bots.luxOf(p, 1000000) > 1000000).length, 12);
});

run('daily', () => {
  const list = Array.from({ length: 24 }, (_, i) => i + 1);
  assert.deepStrictEqual(bots.daily(list, 0, 5), [1, 2, 3, 4, 5]);
  assert.deepStrictEqual(bots.daily(list, 4, 5), [21, 22, 23, 24, 1]);
  assert.deepStrictEqual(bots.daily(list, 5, 5), [2, 3, 4, 5, 6]);
  assert.deepStrictEqual(bots.daily([], 3, 5), []);
});

if (failed) { console.log(`test-bots: ${failed} FAILED`); process.exit(1); }
console.log('test-bots: OK');
