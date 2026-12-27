// What the companions reach on the High Score and the Coliseum board (bot-standings.js). Run with node server/test-bot-standings.js
'use strict';
const assert = require('assert');
const { scaleOf, standing, board } = require('./bot-standings');
const { SEASONS, seasonCurve } = require('./make-colosseum');

let failed = 0;
const run = (name, fn) => { try { fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.error(`FAIL ${name}: ${e.message}`); } };
const range = (n, first = 0) => Array.from({ length: n }, (_, i) => first + i);

// the brackets of a board, lowest first, with the score each of them needs
const BOARD = [{ startRank: 40001, endRank: 100000, score: 2000 }, { startRank: 10001, endRank: 40000, score: 47000 }, { startRank: 1001, endRank: 10000, score: 80000 }, { startRank: 1, endRank: 1000, score: 114000 }];
const PLAYERS = 100000;
const mate = (level, k = 0) => ({ seed: 1000 + 7919 * k, level });
const crew = range(24).map((k) => mate(300 - 11 * k, k));
const DAY = 86400000, START = Date.UTC(2026, 9, 5, 8);
// 200 is the level a player usually had at the time of this event
const event = { key: 'EV-1', ...scaleOf(BOARD), usual: 200, start: START };
const at = (days, over = {}) => standing({ ...event, ...over }, START + days * DAY);
const fits = ({ score, rank, since }, thresholds, players, now) => {
  assert(Number.isInteger(rank) && rank > 1000 && rank <= players && Number.isInteger(score) && score > 0, `rank ${rank} of ${players} with ${score}`);
  assert(since >= START && since <= now, 'reached during the event, not later than now');
  const bracket = thresholds.findLast((t) => score >= t.score);
  assert(rank >= bracket.startRank && rank <= bracket.endRank, `rank ${rank} with ${score} points, ${bracket.startRank} to ${bracket.endRank} have that`);
};

run('the_scale_goes_through_the_brackets', () => {
  const { scoreAt, players } = scaleOf(BOARD);
  assert.strictEqual(players, PLAYERS);
  for (const { endRank, score } of BOARD) assert.strictEqual(scoreAt(endRank), score);
  const way = range(PLAYERS / 50).map((k) => scoreAt(PLAYERS - 50 * k));
  assert(way.every((score, i) => !i || score > way[i - 1]), 'every better rank has more');
  assert(scoreAt(1) > 114000);
  assert.strictEqual(scaleOf([{ startRank: 2, endRank: 50, score: 10 }, { startRank: 1, endRank: 1, score: 20 }]).scoreAt(1), 20);
});

run('everyone_has_a_rank_and_a_score_that_fits_it', () => {
  for (const day of [1, 2, 4, 6.9, 30]) for (const who of crew) fits(at(day)(who), BOARD, PLAYERS, START + day * DAY);
});

run('a_higher_level_gets_further', () => {
  const mean = (level, over) => Math.exp(range(200).reduce((sum, k) => sum + Math.log(at(7, over)(mate(level, k)).rank), 0) / 200);
  const [low, usual, high] = [50, 200, 300].map((level) => Math.round(mean(level)));
  assert(low > 40000 && low < 70000, `level 50: about ${low}`);
  assert(usual > 5000 && usual < 15000, `the usual level: about ${usual}`);
  assert(high > 2000 && high < 5000, `level 300: about ${high}`);
  assert(mean(200, { usual: 100 }) < usual / 2, 'the same companion is far ahead at an event of an earlier time');
});

run('some_do_better_at_one_event_than_at_another', () => {
  const order = (key) => crew.map((who) => [at(7, { key })(who).rank, who.seed]).sort((a, b) => a[0] - b[0]).map(([, id]) => id).join();
  assert.strictEqual(order('EV-1'), order('EV-1'));
  assert(new Set(range(6).map((k) => order(`EV-${k}`))).size > 3);
});

run('they_join_one_after_the_other', () => {
  const joined = (hour) => crew.filter((who) => at(hour / 24)(who)).length;
  assert.deepStrictEqual([joined(-5), joined(24)], [0, 24]);
  assert(joined(7) > 4 && joined(7) < 20, `${joined(7)} of 24 after seven hours`);
});

run('scores_only_ever_grow', () => {
  for (const who of crew) {
    const way = range(280, 4).map((k) => at(k / 4)(who)); // ten weeks: some events have no end
    way.forEach((now, i) => { if (i) assert(now.score >= way[i - 1].score && now.rank <= way[i - 1].rank && now.since >= way[i - 1].since, `${JSON.stringify(way[i - 1])} -> ${JSON.stringify(now)}`); });
    assert(way[24].score > way[0].score, 'more after a week than on the second day');
    assert(at(70)({ ...who, level: who.level + 20 }).score > way.at(-1).score, 'and later only with a higher level');
    assert.deepStrictEqual(at(700)(who), way.at(-1));
  }
  const total = (day) => crew.reduce((sum, who) => sum + at(day)(who).score, 0);
  assert(total(1) > 0.3 * total(7) && total(1) < 0.9 * total(7), `${total(1)} of ${total(7)} on the first day`);
  assert(total(7) > 0.9 * total(70), 'most of it in the first week');
});

run('the_time_of_a_score_is_when_it_was_reached', () => {
  for (const day of [1, 3, 7]) for (const who of crew) {
    const { since, score } = at(day)(who);
    assert.strictEqual(standing(event, since)(who).score, score);
    assert((standing(event, since - 60000)(who)?.score || 0) < score, 'a minute earlier it was lower');
  }
  assert(new Set(crew.map((who) => at(7)(who).since)).size > 20, 'everyone at a time of their own');
});

run('boards_with_one_or_two_brackets', () => {
  for (const thresholds of [[{ startRank: 1, endRank: 5000000, score: 1000 }], [{ startRank: 100001, endRank: 10000000, score: 200000 }, { startRank: 1, endRank: 100000, score: 200001 }]]) {
    const scale = scaleOf(thresholds);
    for (const level of [1, 100, 999]) for (const day of [1, 9]) fits(at(day, scale)(mate(level)), thresholds, scale.players, START + day * DAY);
  }
});

run('every_season_of_the_coliseum', () => {
  for (const { colosseumStageId, month } of SEASONS) {
    const curve = seasonCurve([{ colosseumStageId, round: 1, arrivalStageCount: 110 }]), season = { key: colosseumStageId, scoreAt: curve.round, players: curve.players };
    const ends = [curve.players, 50000, 10000, 2500].filter((r) => r <= curve.players); // where brackets end
    for (const who of crew) {
      const now = at(7, season)(who);
      assert(now.rank > 1000 && now.rank <= curve.players && Number.isInteger(now.score) && now.score >= 1 && now.score < 4000, `${month}: ${JSON.stringify(now)}`);
      for (const end of ends) assert(now.rank <= end || now.score <= curve.round(end), `${month}: ${JSON.stringify(now)}, rank ${end} has ${curve.round(end)}`);
    }
    assert(new Set(crew.map((who) => at(7, season)(who).score)).size > 8, `${month}: not all the same`);
  }
});

// The board: the player's entry ({ score, rank }) and those of the companions, everybody with their rank
const mates = (...list) => list.map(([who, score, rank, since = 0]) => ({ who, score, rank, since }));
const shown = (me, list) => board(me, list).map((x) => [x.who || 'me', x.score, x.rank]);
run('the_board_puts_everyone_in_order', () => {
  assert.deepStrictEqual(shown({ score: 50000, rank: 10001 }, mates(['c', 47500, 39000], ['a', 90000, 5000], ['d', 2100, 90000], ['b', 50000, 12000])),
    [['a', 90000, 5000], ['me', 50000, 10001], ['b', 50000, 12000], ['c', 47500, 39000], ['d', 2100, 90000]], 'and the player wins a tie');
  assert.deepStrictEqual(shown(null, mates(['b', 1, 9], ['a', 2, 5])), [['a', 2, 5], ['b', 1, 9]], 'a player who has not played');
});

run('nobody_with_a_lower_score_has_a_better_rank', () => {
  // the player's rank is the best of its bracket and the prizes go by it: it stays, whoever has more gets one in front of it
  assert.deepStrictEqual(shown({ score: 48000, rank: 10001 }, mates(['b', 60000, 30000], ['a', 61000, 29000], ['c', 90000, 4000], ['d', 47500, 39000])),
    [['c', 90000, 4000], ['a', 61000, 9999], ['b', 60000, 10000], ['me', 48000, 10001], ['d', 47500, 39000]]);
  assert.deepStrictEqual(shown({ score: 79999, rank: 10001 }, mates(['a', 79990, 10001], ['b', 79980, 10001])), [['me', 79999, 10001], ['a', 79990, 10002], ['b', 79980, 10003]]);
  // where everybody is first by the prizes, the player has their place among the companions
  assert.deepStrictEqual(shown({ score: 100, rank: 1 }, mates(['a', 300, 1200], ['b', 200, 1500], ['c', 90, 2000])), [['a', 300, 1], ['b', 200, 2], ['me', 100, 3], ['c', 90, 2000]]);
});

run('of_two_with_the_same_score_the_earlier_one_is_ahead', () => {
  assert.deepStrictEqual(shown({ score: 1, rank: 90000 }, mates(['late', 80, 7000, 9], ['early', 80, 7400, 3], ['a', 90, 6000, 9])),
    [['a', 90, 6000], ['early', 80, 7000], ['late', 80, 7400], ['me', 1, 90000]]);
  assert.deepStrictEqual(shown(null, mates(['b', 1, 9000, 2], ['a', 1, 9000, 1])).map((x) => x[2]), [9000, 9001], 'nobody shares a rank');
});

if (failed) { console.log(`test-bot-standings: ${failed} FAILED`); process.exit(1); }
console.log('test-bot-standings: OK');
