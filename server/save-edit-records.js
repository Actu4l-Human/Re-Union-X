// Save editor: the record of a quest, as /stage/clear leaves it (server.js respondStageClear). Forward pays what was never paid, through
// the game's own functions; back takes nothing away, and what the quest gives can be earned again.
'use strict';

const objectivesOf = (row) => [1, 2, 3].slice(0, row.validSubmission);

module.exports = ({ player, game }) => {
  const scores = () => (player.stageScores ||= {}), marks = () => (player.clearMissions ||= {});
  /** the objectives done, undefined for a quest never cleared */
  const done = (id) => (id in scores() ? marks()[id] || [] : undefined);

  /** the record alone: cleared with these objectives, or never cleared (undefined) */
  function write(id, objectives) {
    if (objectives) { scores()[id] ??= 0; marks()[id] = objectives; } else { delete scores()[id]; delete marks()[id]; }
  }

  /** cleared, these objectives done too */
  function clear(row, objectives) {
    const before = marks()[row.stageId] || [];
    if (!done(row.stageId)) {
      if (row.validClearGetItem) game.grantClearItems(row);
      if (row.validClearGetTitle && row.clearGetTitle) game.grantItem(7, row.clearGetTitle, 1);
    }
    for (const n of objectives) if (!before.includes(n)) game.grantObjectiveReward(row, n);
    write(row.stageId, [...new Set([...before, ...objectives])].sort((a, b) => a - b));
  }
  return { done, write, clear };
};
module.exports.objectivesOf = objectivesOf;
