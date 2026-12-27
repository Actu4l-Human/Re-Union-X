// What the companions reach on the boards with a score: the High Score Challenge of the week (routes-hsc.js) and the Coliseum
// (routes-colosseum.js). A companion gets a place among the players of the time, by their level, and the score which that place had on
// the original board. It follows from the companion, the event and the week in which it began for this save (server.js beganAt). The
// player's prizes do not depend on it.
'use strict';
const { mulberry32 } = require('./pvp-opponents');

const BEST = 1000; // the best players of the world: no companion gets a place, and so a score, among them
const KEEN = 1 / 200; // this part of the other players was ahead of somebody at twice the usual level of the time
const LUCK = 0.2; // so much better or worse than their level somebody does at one event
const EVERY = 14 * 3600000; // ms between two tries of a companion: twelve a week
const TRIES = 100; // after these only a higher level gets a companion any further
const FIRST_TRY = 0.4; // how far the first of them brings a companion on the way to their place
const CATCH_UP = 0.4; // the most of the way still left that another one adds
const ABOVE = 0.1; // rank 1 has so much more than the highest bracket needs

/** the score that goes with a rank on a board with `thresholds` (ranked-rewards.js, lowest bracket first), and how many players it had */
function scaleOf(thresholds) {
  const points = thresholds.map((t) => [t.endRank, t.score]);
  points.push([1, points.at(-1)[1] * (1 + ABOVE)]);
  const scoreAt = (rank) => {
    const i = Math.max(1, points.findIndex(([r]) => r <= rank)), [from, low] = points[i - 1], [to, high] = points[i];
    return low + (high - low) * Math.log(from / rank) / Math.log(from / to);
  };
  return { scoreAt, players: points[0][0] };
}

const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** How far the companions have got in an event at `now`: key (its own, for their luck), scoreAt and players (its scale), usual (the level
 *  of a player of the time) and start, when it began; times in ms. Returns ({ seed, level }) -> { score, rank, since }, since: when they
 *  reached it, or null for a companion who has not taken part yet. A score only ever grows, because an event need not have an end */
function standing({ key, scoreAt, players, usual, start }, now) {
  return ({ seed, level }) => {
    const rng = mulberry32(hash(`${key}/${seed}`)), first = start + rng() * EVERY, ahead = level / usual * (1 - LUCK + 2 * LUCK * rng());
    const place = (BEST + (players - BEST) * KEEN ** (ahead / 2)) / players;
    let way = 0, reached = null;
    for (let k = 0; k < TRIES && first + k * EVERY <= now; k++) {
      way = k ? way + (1 - way) * CATCH_UP * rng() : FIRST_TRY;
      const rank = Math.round(players * place ** way), score = Math.round(scoreAt(rank));
      if (!reached || score > reached.score) reached = { score, rank, since: first + k * EVERY };
    }
    return reached;
  };
}

/** Everybody on a board, best first, with their rank. me: { score, rank } of the player, null when they have not played; mates: the same of
 *  the companions, with since. The player's rank is the best of its bracket (ranked-rewards.js shownRank) and stays: a companion with a
 *  higher score gets one before it, the others one behind it. Only when there is no rank left before it, the player's is the next one */
function board(me, mates) {
  const ranks = mates.map((m) => m.rank).sort((a, b) => a - b), sorted = [...mates].sort((a, b) => b.score - a.score || a.since - b.since);
  const ahead = me ? sorted.filter((m) => m.score > me.score).length : sorted.length, mine = me ? Math.max(me.rank, ahead + 1) : Infinity;
  let last = 0;
  const place = (entry, rank) => ({ ...entry, rank: last = Math.max(last + 1, rank) });
  return [...sorted.slice(0, ahead).map((m, i) => place(m, Math.min(ranks[i], mine - ahead + i))), ...(me ? [place(me, mine)] : []),
    ...sorted.slice(ahead).map((m, i) => place(m, ranks[ahead + i]))];
}

module.exports = { scaleOf, standing, board };
