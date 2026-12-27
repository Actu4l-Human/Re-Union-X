// Companion roster and generated profiles. Run with node server/test-bots.js.
'use strict';
const assert = require('assert');
const bots = require('./bots');
const { statsAt } = require('./medal-level');

let failed = 0;
const run = (name, fn) => { try { fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); } };

const avatar = { gender: 1, hairPartsId: 5 };
const LAST = { 3: 40, 4: 60, 5: 80, 6: 100, 7: 120 }; // the last level of a Medal by rarity, as in the game's table
// Twelve lines of Medals from 3★ to `top`★ (medalId = line x 10 + rarity), every fourth one of support Medals, and two series of Keyblades
// (keybladeId = series x 1000 + upgrade) with 3 to 5 slots
const LINES = 12, SLOTS = (upgrade) => (upgrade < 4 ? 3 : upgrade < 10 ? 4 : 5);
const medalOf = (id, rare) => ({ medalId: id * 10 + rare, rare, role: id % 4 ? 'attack' : 'support', attribute: 1 + id % 3, darklight: 1 + id % 2, maxLv: LAST[rare],
  attack: 1000 * rare, maxAttack: 1000 * rare + 990, defense: 500 * rare, maxDefense: 500 * rare + 490, burstSteps: Math.min(5, rare - 2), traitSlots: rare < 7 ? 1 : 3 });
function context(top = 7) {
  return {
    keybladeRows: [1, 2].map((category) => Array.from({ length: 120 }, (_, lv) => ({ keybladeId: 1000 * category + lv, category, lv, validConsist: SLOTS(lv) }))),
    lines: Array.from({ length: LINES }, (_, k) => ({ id: k + 1, ...Object.fromEntries([3, 4, 5, 6, 7].filter((r) => r <= top).map((r) => [r, medalOf(k + 1, r)])) })),
    traits: [101, 102, { shuffleSkillId: 103, type: 2 }], parts: null, now: '2018-01-02 10:00:00', expAt: (medalId, level) => medalId + level,
    keybladeElement: (row, userKeybladeId, userDeckId, deckMedals, totalAttack, totalDefense) =>
      ({ userKeybladeId, keybladeId: row.keybladeId, userDeckId, deckMedals, totalAttack, totalDefense }),
  };
}
const rareOf = (m) => m.medalId % 10, lineOf = (m) => Math.floor(m.medalId / 10);
/** all the levels that somebody has given a Medal since it was 3★ */
const made = (m) => Object.keys(LAST).filter((r) => r < rareOf(m)).reduce((sum, r) => sum + LAST[r], 0) + m.level;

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

run('every_union_gets_its_share', () => {
  const ahead = new Set();
  for (let seed = 0; seed < 40; seed++) {
    const list = bots.roster(seed), unions = bots.UNIONS.map((_, k) => list.filter((b) => b.unionId === k + 1));
    assert.deepStrictEqual(unions.map((members) => members.length).sort(), [4, 5, 5, 5, 5]);
    const lux = unions.map((members) => members.reduce((sum, b) => sum + b.luxFactor, 0));
    assert(Math.max(...lux) < 1.5 * Math.min(...lux), `Lux to start with: ${lux}`);
    ahead.add(list[0].unionId);
  }
  assert.strictEqual(ahead.size, 5, 'the strongest companion is not always in the same Union');
  const bot = bots.roster(42)[3];
  assert.strictEqual(bots.build({ ...bot, level: 50 }, context(), avatar).unionId, bot.unionId);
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

run('a_strong_companion_lends_a_strong_medal', () => {
  const [first, second] = bots.roster(42).map((b) => ({ ...b, level: 400 })), ctx = context();
  const m = bots.build(first, ctx, avatar).userMedal;
  assert.deepStrictEqual([rareOf(m), m.level, m.burstUpperNumber], [7, 120, 5]);
  assert.strictEqual(m.exp, m.medalId + 120, 'with the EXP that goes with its level');
  assert.strictEqual(m.userMedalId, 8200101);
  assert.strictEqual(bots.build(second, ctx, avatar).userMedal.userMedalId, 8200201);
  assert.deepStrictEqual(m.userShuffleSkills.map((t) => [t.shuffleSkillId, t.type]).sort(), [[101, 1], [102, 1], [103, 2]]);
  assert.deepStrictEqual(m.userShuffleSkills.map((t) => t.userShuffleSkillId), [8200102, 8200103, 8200104]);
  assert(m.userShuffleSkills.every((t) => t.userMedalId === m.userMedalId));
});

run('a_medal_gains_up_to_two_levels_with_each_level_of_a_companion_and_evolves', () => {
  const ctx = context(), lines = new Set();
  for (const bot of bots.roster(42)) {
    let before = null;
    for (let level = 1; level <= 400; level++) {
      const { userMedal: m } = bots.build({ ...bot, level }, ctx, avatar), all = made(m), who = `${bot.name}, level ${level}: ${rareOf(m)}★ LV ${m.level}`;
      assert(m.level >= 1 && m.level <= LAST[rareOf(m)] && all <= 2 * level && all >= Math.min(400, Math.floor(1.4 * level)), who);
      assert(m.userShuffleSkills.length <= 3 && (all === 400 || !m.burstUpperNumber && !m.userShuffleSkills.length), `${who} has Traits before its last level`);
      if (before) {
        assert(all >= made(before) && m.burstUpperNumber >= before.burstUpperNumber && m.userShuffleSkills.length >= before.userShuffleSkills.length, `${who} is worse than before`);
        assert.strictEqual(lineOf(m), lineOf(before), `${who} is another Medal than before`);
      }
      before = m;
    }
    assert(ctx.lines[lineOf(before) - 1][3].role === 'attack', 'a Medal that attacks');
    lines.add(lineOf(before));
  }
  assert(lines.size >= 5, `the 24 lend ${lines.size} different Medals`);
});

run('medals_go_as_far_as_the_story', () => {
  const m = bots.build({ ...bots.roster(42)[0], level: 400 }, context(5), avatar).userMedal;
  assert.deepStrictEqual([rareOf(m), m.level, m.burstUpperNumber, m.userShuffleSkills.length], [5, 80, 3, 1], 'with all that a Medal of this kind can have');
  // the next rarity appears: the Medal goes on where its levels would have taken it
  const later = bots.build({ ...bots.roster(42)[0], level: 400 }, context(6), avatar).userMedal;
  assert.deepStrictEqual([rareOf(later), lineOf(later)], [6, lineOf(m)]);
  // some lines begin later: for those who have not come that far they do not exist yet
  const ctx = context(), late = { id: 99, 6: medalOf(99, 6), 7: medalOf(99, 7) }, lent = (level) => bots.roster(42).map((b) => lineOf(bots.build({ ...b, level }, { ...ctx, lines: [late, ...ctx.lines.slice(0, 2)] }, avatar).userMedal));
  assert(!lent(60).includes(99));
  assert(lent(200).includes(99));
});

run('a_keyblade_of_their_own_with_an_upgrade_every_three_levels', () => {
  const series = new Set();
  for (const bot of bots.roster(42)) {
    const at = (level) => bots.build({ ...bot, level }, context(), avatar), [first] = [at(1).keybladeId];
    for (const [level, upgrade] of [[1, 0], [3, 1], [76, 25], [300, 100], [900, 119]]) assert.strictEqual(at(level).keybladeId, first + upgrade, `${bot.name}, level ${level}`);
    const { keybladeId, userKeyblade } = at(76), { totalAttack, totalDefense, ...rest } = userKeyblade;
    assert.deepStrictEqual(rest, { userKeybladeId: 7200000 + bot.index, keybladeId, userDeckId: 0, deckMedals: [] });
    series.add(Math.floor(first / 1000));
  }
  assert.strictEqual(series.size, 2, 'not everybody has the same one');
});

run('a_full_deck_for_the_boards', () => {
  for (const bot of bots.roster(42)) for (const level of [5, 22, 76, 159, 400]) {
    const p = bots.build({ ...bot, level }, context(), avatar), { userMedals, userKeyblade } = p.deck, ids = userMedals.map((m) => m.userMedalId);
    assert.strictEqual(userMedals.length, SLOTS(p.keybladeId % 1000), 'a Medal in every slot of the Keyblade');
    assert.deepStrictEqual(userKeyblade, { ...p.userKeyblade, deckMedals: ids });
    assert(new Set(ids).size === ids.length && ids.every((id) => id > 8200000 + bot.index * 100 && id < 8200100 + bot.index * 100), `ids ${ids}`);
    assert.strictEqual(new Set(userMedals.map(lineOf)).size, ids.length, 'no Medal twice');
    assert.deepStrictEqual(userMedals.find((m) => m.medalId === p.userMedal.medalId), p.userMedal, 'with the Medal they lend');
    for (const m of userMedals) {
      assert.deepStrictEqual(Object.keys(m), Object.keys(p.userMedal));
      assert(made(m) >= Math.min(400, Math.floor(1.4 * level)), `level ${level} with ${rareOf(m)}★ LV ${m.level}`);
    }
    if (level === 159) assert(new Set(userMedals.map(made)).size > 1, `${bot.name} has favourites, so not all Medals are as far`);
    const stats = userMedals.map((m) => statsAt(medalOf(lineOf(m), rareOf(m)), m.level)), sum = (k) => stats.reduce((all, s) => all + s[k], 0);
    assert.deepStrictEqual([userKeyblade.totalAttack, userKeyblade.totalDefense], [sum('attack'), sum('defense')]);
  }
});

run('lines_of_medals', () => {
  const row = (medalId, evolveId) => ({ medalId, evolveId, validEvolve: evolveId ? 1 : 0 }), medal = (medalId, rare) => ({ medalId, rare });
  const rows = [row(1, 2), row(2, 3), row(3, 4), row(4, 0), row(11, 13), row(12, 13), row(13, 0), row(21, 0), row(31, 32), row(32, 0)];
  // 4 is not released yet, 11 and 12 evolve into the same one (like the 99 puppies of 101 Dalmatians), 21 is too weak to be lent and 31 has no
  // Medal of the time at all
  const pool = [medal(1, 2), medal(2, 3), medal(3, 4), medal(11, 5), medal(12, 5), medal(13, 6), medal(21, 2)];
  assert.deepStrictEqual(bots.medalLines(pool, rows), [{ id: 4, 2: pool[0], 3: pool[1], 4: pool[2] }, { id: 13, 5: pool[3], 6: pool[5] }]);
});

run('a_companion_below_the_players_level_is_weaker', () => {
  const pairs = [[76, 76], [159, 76], [38, 76], [19, 76], [1, 1]]; // [the companion's level, the player's]
  assert.deepStrictEqual(pairs.map(([level, own]) => bots.strength(level, own)), [1, 1, 0.5, 0.25, 1]);
});

run('nothing_to_carry', () => {
  const bot = { ...bots.roster(42)[0], level: 50 };
  assert.strictEqual(bots.build(bot, { ...context(), lines: [] }, avatar), null);
  assert.strictEqual(bots.build(bot, { ...context(), keybladeRows: [] }, avatar), null);
});

run('element_identity', () => {
  const bot = bots.roster(42)[0], p = bots.build({ ...bot, level: 50 }, context(), avatar);
  const e = bots.element(p, { titleLeftId: 7, supportUserId: 1 }, 1);
  assert.strictEqual(e.supportUserId, bot.userId);
  assert.strictEqual(e.userName, bot.name);
  assert.strictEqual(e.partyId, 1);
  assert.strictEqual(e.isParty, 1);
  assert.strictEqual(e.titleLeftId, 7);
  assert.deepStrictEqual(bots.raidUser({ ...p, level: 84 }), { userId: bot.userId, name: bot.name, level: 84, userAvatar: avatar });
});

// The companions' own progress. A level costs 3% more Lux than the one before it, as in most of the game's own table
const NEED = Array.from({ length: 999 }, (_, i) => Math.round(1000 * (1.03 ** i - 1)));
const levelOf = (lux) => NEED.filter((n) => n <= lux).length;
const game = (level, pace = 1) => () => ({ lux: NEED[level - 1], need: NEED, pace, gained: () => 0 });
const from = (level, day = 5000) => { const state = { seed: 42 }; bots.advance(state, day, game(level)); return state; };

run('companions_start_around_the_player', () => {
  const state = { seed: 42 }, place = (lux) => 1 + state.lux.filter((x) => x > lux).length;
  bots.advance(state, 5000, () => ({ lux: 1000000, need: NEED, pace: 1 }));
  assert.deepStrictEqual([state.lux.length, state.lux[0], state.lux[23], place(1000000)], [24, 6000000, 150000, 13]);
  const beginner = { seed: 42 };
  bots.advance(beginner, 5000, () => ({ lux: 0, need: NEED, pace: 1 }));
  assert.strictEqual(beginner.lux[0], 600000);
});

run('a_day_counts_once', () => {
  const state = from(200), start = state.lux;
  bots.advance(state, 5000, game(200));
  assert.deepStrictEqual(state.lux, start);
  bots.advance(state, 5001, game(200));
  const next = state.lux;
  assert(next.every((lux, k) => lux >= start[k]) && next.some((lux, k) => lux > start[k]));
  bots.advance(state, 4990, game(200)); // the clock of the phone had been wrong
  assert.deepStrictEqual(state.lux, next);
  bots.advance(state, 4991, game(200));
  assert.notDeepStrictEqual(state.lux, next);
});

run('a_clock_that_goes_back_counts_no_day_twice', () => {
  const state = from(200, 5002);
  for (let day = 5003; day <= 5008; day++) bots.advance(state, day, game(200));
  const before = structuredClone(state);
  for (const day of [5007, 5008, 5003, 5008]) bots.advance(state, day, game(300)); // 5005 is a Monday
  assert.deepStrictEqual(state, before);
});
run('each_at_their_own_pace', () => {
  const state = from(200), gains = Array(24).fill(0);
  for (let day = 5001; day <= 5200; day++) { // everyone at the player's level again every morning
    state.lux = Array(24).fill(NEED[199]);
    bots.advance(state, day, game(200));
    state.lux.forEach((lux, k) => { gains[k] += Math.log((lux / 1000 + 1) / 1.03 ** 199) / Math.log(1.03) / 200; });
  }
  const mean = gains.reduce((a, b) => a + b) / 24;
  assert(mean > 0.85 && mean < 1.3, `one level a day on average, not ${mean}`);
  assert(Math.max(...gains) > 2 * Math.min(...gains) && Math.min(...gains) > 0.4, `habits ${gains.map((g) => g.toFixed(2))}`);
});

run('your_place_follows_from_how_much_you_play', () => {
  const place = (levels, pace = 1) => {
    const state = { seed: 42 };
    for (let day = 0; day <= 60; day++) bots.advance(state, 5000 + day, game(200 + Math.floor(levels * day), pace));
    return 1 + state.lux.filter((lux) => lux > NEED[199 + Math.floor(levels * 60)]).length;
  };
  assert.deepStrictEqual([place(4), place(0)], [1, 25]);
  const steady = place(1.5);
  assert(steady > 1 && steady < 25, `place ${steady}`);
  assert(place(1.5, 2) > steady, 'the higher their pace, the harder to stay ahead');
});

run('they_stay_near_the_player', () => {
  const state = from(100), spread = () => Math.max(...state.lux.map(levelOf)) - Math.min(...state.lux.map(levelOf));
  for (let day = 1; day <= 100; day++) bots.advance(state, 5000 + day, game(100 + day));
  const levels = state.lux.map(levelOf);
  assert(levels.every((level) => Math.abs(level - 200) <= 50), `levels ${levels}`);
  assert(spread() > 10);
});

run('no_progress_when_switched_off', () => {
  const state = from(200), start = state.lux;
  for (let day = 5001; day < 5030; day++) bots.advance(state, day, game(230, 0));
  assert.deepStrictEqual(state.lux, start);
});

run('a_break_counts_as_a_week_at_most', () => {
  const away = from(200), week = { ...from(200), day: 5093 };
  bots.advance(away, 5100, game(200));
  bots.advance(week, 5100, game(200));
  assert.deepStrictEqual(away.lux, week.lux);
  const short = { ...from(200), day: 5094 };
  bots.advance(short, 5100, game(200));
  assert.notDeepStrictEqual(short.lux, week.lux);
});

run('what_they_gained_this_week', () => {
  const state = from(200, 5002), gained = () => state.lux.map((lux, k) => lux - state.from[k]); // 5005 is a Monday
  assert(gained().every((n) => n === 0));
  bots.advance(state, 5004, game(200));
  const sunday = state.lux;
  assert(gained().some((n) => n > 0));
  bots.advance(state, 5005, game(200));
  assert.deepStrictEqual(gained(), state.lux.map((lux, k) => lux - sunday[k]));
  const away = from(200, 5002), daily = from(200, 5002);
  for (let day = 5003; day <= 5007; day++) bots.advance(daily, day, game(200));
  bots.advance(away, 5007, game(200)); // over the weekend and back on Wednesday
  assert.deepStrictEqual(away, daily);
});

run('your_place_last_week', () => {
  const state = from(200, 5002);
  bots.advance(state, 5004, game(200));
  assert.strictEqual(state.place, undefined, 'no week before the first one');
  const sunday = 1 + state.lux.filter((lux) => lux > NEED[219]).length;
  bots.advance(state, 5005, game(220));
  assert.strictEqual(state.place, sunday);
  bots.advance(state, 5008, game(400));
  assert.strictEqual(state.place, sunday, 'the same all week');
});

run('your_party_last_week', () => {
  // a week from Monday to Monday (5005 to 5012) in the party of one of the first three companions; before the end the board shows `sums`
  const week = (party, lux) => {
    const state = from(200, 5005), asked = [], player = () => ({ ...game(200)(), party, gained: (n) => { asked.push(n); return lux; } });
    bots.advance(state, 5011, player);
    const sums = bots.PARTIES.map((p) => bots.partyLux(state, p));
    bots.advance(state, 5012, player);
    assert.deepStrictEqual(asked, [5005 / 7], 'asks for the week that ends');
    return { place: state.partyPlace, sums };
  };
  const { place, sums } = week(0, 0), order = [...bots.PARTIES].sort((a, b) => sums[b - 1] - sums[a - 1]), [best, middle, last] = order;
  assert.strictEqual(place, 0, 'no party, no place');
  assert.strictEqual(sums.reduce((a, b) => a + b), (() => { const s = from(200, 5005); bots.advance(s, 5011, game(200)); return s.lux.reduce((sum, x, k) => sum + x - s.from[k], 0); })(), 'everyone is in one party');
  assert.deepStrictEqual([best, middle, last].map((p) => week(p, 0).place), [1, 2, 3]);
  const gap = sums[best - 1] - sums[last - 1];
  assert.deepStrictEqual([week(last, gap - 1).place, week(last, gap).place], [2, 1], 'you win a tie');
});

run('last_week_is_kept', () => {
  const player = (own, union) => () => ({ ...game(200)(), union, gained: () => own }), state = from(200, 5005); // a Monday
  bots.advance(state, 5011, player(5, 4));
  assert.strictEqual(state.last, undefined, 'no week before the first one');
  const sunday = state.lux.map((lux, k) => lux - state.from[k]);
  bots.advance(state, 5012, player(77, 4));
  assert.deepStrictEqual(state.last, { week: 5005 / 7, lux: sunday, own: 77, union: 4 });
  bots.advance(state, 5018, player(99, 2));
  assert.deepStrictEqual([state.last.lux, state.last.own], [sunday, 77], 'the same all week');
  bots.advance(state, 5019, player(99, 2));
  assert.deepStrictEqual([state.last.week, state.last.own, state.last.union], [5012 / 7, 99, 2]);
});

run('a_week_without_the_player_has_no_results', () => {
  const week = (day) => Math.floor(day / 7), player = () => ({ ...game(200)(), union: 1 });
  for (let start = 5005; start <= 5011; start++) { // from Monday to Sunday
    for (let away = 1; away <= 30; away++) {
      const state = from(200, 5000), back = start + away; // the player was there the week before, too
      for (const day of [start, back]) bots.advance(state, day, player);
      assert.strictEqual(state.last.week === week(back) - 1, [5000, start].some((day) => week(day) === week(back) - 1), `played on ${start}, back after ${away} days`);
    }
  }
});

run('results_and_a_clock_that_was_wrong', () => {
  const state = from(200, 5005), on = (day, own) => bots.advance(state, day, () => ({ ...game(200)(), union: 1, gained: () => own }));
  on(5012, 77); // a Monday
  const { last } = state;
  for (const day of [5004, 5012]) on(day, 0); // eight days back, and right again
  assert.strictEqual(state.last, last, 'the week is over already');
  for (const day of [5019, 5012]) on(day, 3); // a week ahead, and right again
  for (let day = 5013; day <= 5019; day++) on(day, 88);
  assert.deepStrictEqual([state.last.week, state.last.own], [5012 / 7, 88], 'the week as it really was');
});

run('every_day_with_the_player_is_told', () => {
  const state = from(200, 5002), told = [], on = (day) => bots.advance(state, day, () => ({ ...game(200)(), did: (...what) => told.push(what) }));
  const days = () => told.splice(0).map(([day]) => day), before = state.lux;
  on(5003);
  on(5003);
  on(5006); // over the end of a week, 5005 is a Monday
  assert.deepStrictEqual(told.reduce((sum, [, lux]) => sum.map((had, k) => had + lux[k]), before), state.lux, 'with the Lux that everybody has gained on it');
  assert.deepStrictEqual(days(), [5003, 5004, 5005, 5006]);
  on(5014); // the last week counts, from 5008 on
  assert.deepStrictEqual(days(), [5008, 5009, 5010, 5011, 5012, 5013, 5014]);
  on(5028);
  assert.deepStrictEqual(days(), [5026, 5027, 5028], 'not the end of a week that the player has missed');
});

run('busy_companions_do_more_for_the_party', () => {
  const list = [1, 2, 3, 4].flatMap((seed) => bots.roster(seed)), year = Array.from({ length: 364 }, (_, k) => 5005 + k);
  const what = { raid: (bot, day) => bots.deeds(bot, day).raid, union: (bot, day) => bots.deeds(bot, day).union, joins: bots.joinsBoost, starts: bots.startsBoost };
  const aWeek = (does, those) => those.reduce((sum, bot) => sum + year.filter((day) => does(bot, day)).length, 0) / those.length / 52;
  for (const [name, does] of Object.entries(what)) {
    const [casual, core, hardcore] = [1, 2, 3].map((style) => aWeek(does, list.filter((bot) => bots.playStyle(bot) === style)));
    assert(casual > 0 && casual < core && core < hardcore, `${name}: ${casual}, ${core}, ${hardcore}`);
  }
  for (const name of ['raid', 'union']) { // a full party of eight does about a quarter of the highest goals: 15 Raid Bosses, 16 Union Cross quests
    const eight = 8 * aWeek(what[name], list);
    assert(eight > 3 && eight < 5, `${name}: ${eight}`);
  }
  for (const bot of list.slice(0, 5)) {
    const days = year.slice(0, 7).map((day) => bots.deeds(bot, day)), sum = (key) => days.reduce((n, day) => n + day[key], 0);
    assert.deepStrictEqual(bots.deeds(bot, year[0], year[6]), { raid: sum('raid'), union: sum('union') }, 'a week is the sum of its days');
  }
});

run('the_last_level_is_the_end', () => {
  const state = from(998);
  const start = state.lux;
  for (let day = 5001; day < 5400; day++) bots.advance(state, day, game(999, 4));
  assert(state.lux.every((lux, k) => lux === Math.max(start[k], NEED[998])), 'at the last level, and nobody loses Lux');
});

run('their_place_in_the_story', () => {
  const quest = (bot, level) => bots.questAt(bot, NEED[level - 1], NEED, 979), list = bots.roster(42);
  const at100 = list.map((bot) => quest(bot, 100)), mean = at100.reduce((a, b) => a + b) / 24;
  assert(mean > 360 && mean < 440, `about four quests a level: ${at100}`);
  assert(new Set(at100).size > 12 && Math.max(...at100) < 2 * Math.min(...at100), `quests ${at100}`);
  for (const bot of list) {
    const way = Array.from({ length: 999 }, (_, i) => quest(bot, i + 1));
    assert(way[0] >= 1 && way[998] === 979 && way.every((q, i) => Number.isInteger(q) && (!i || q >= way[i - 1])), 'nobody goes back in the story');
  }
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
