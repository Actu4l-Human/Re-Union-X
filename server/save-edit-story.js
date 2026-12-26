// Save editor: the story and the Avatar Boards. Going forward pays what the game pays, through the game's own functions: the first
// clear of a quest (Keyblades are among them), an objective, a node. Going back makes the quests new again, with their first rewards.
'use strict';
const { Refused, number } = require('./save-editor');

const TUTORIAL = 7; // the tutorial ends with this quest (server.js respondTutorialStatus)
const MODES = {
  story: { kind: 1, first: 1, last: 979, name: 'Story' },
  proud: { kind: 4, first: 1000001, last: 1000979, name: 'Proud Mode' },
};
// board type -> item type of its coin (server.js grantItem)
const COIN = { 1: 14, 2: 14, 3: 17, 4: 15, 5: 16, 9: 32, 11: 36 };

module.exports = (ctx) => {
  const { player, masterRows, game } = ctx;
  const cleared = (r) => r.stageId in (player.stageScores ||= {});
  const marks = (r) => (player.clearMissions ||= {})[r.stageId] || [];
  const rowsOf = (m) => masterRows('stage').filter((r) => r.stageKind === m.kind && r.id >= m.first && r.id <= m.last).sort((a, b) => a.id - b.id);
  const numberOf = (m, r) => r.id - m.first + 1;
  const lastOf = (m, rows) => { let last = null; for (const r of rows) { if (!cleared(r)) break; last = r; } return last; };

  function roomForRewards() {
    if (game.medalCells() > game.maxMedal()) throw new Refused('Your Medal storage is too small for the rewards. Make room first.');
  }

  /** the first `n` quests are finished, the others are not */
  function finish(m, rows, n) {
    const done = rows.filter((r) => numberOf(m, r) <= n), fresh = done.filter((r) => !cleared(r));
    for (const r of rows.slice(done.length)) { delete player.stageScores[r.stageId]; delete player.clearMissions[r.stageId]; }
    for (const r of fresh) {
      player.stageScores[r.stageId] = 0;
      player.clearMissions[r.stageId] = marks(r);
      if (r.validClearGetItem) game.grantClearItems(r);
      if (r.validClearGetTitle && r.clearGetTitle) game.grantItem(7, r.clearGetTitle, 1);
    }
    roomForRewards();
    const last = done[done.length - 1];
    if (m === MODES.story) player.lastClearStageId = last ? last.stageId : 0;
    // as after a quest, with none open
    Object.assign(player, { currentStageId: last ? last.stageId : game.startStageId, stageInProgress: false, currentStageSkip: 0, steal: null, enemyDrops: null, chestDrops: null });
    return fresh.length;
  }

  const missing = (rows) => rows.filter(cleared).flatMap((r) => [1, 2, 3].slice(0, r.validSubmission).filter((n) => !marks(r).includes(n)).map((n) => [r, n]));
  function complete(rows) {
    const list = missing(rows);
    for (const [r, n] of list) {
      game.grantObjectiveReward(r, n);
      player.clearMissions[r.stageId] = [...marks(r), n].sort((a, b) => a - b);
    }
    roomForRewards();
    return list.length;
  }

  function mode(key, note, most, off) {
    const m = MODES[key], rows = rowsOf(m), last = lastOf(m, rows), now = last ? numberOf(m, last) : 0, open = missing(rows).length;
    return { id: key, ic: 'done', title: m.name, note, fields: [
      { id: key, kind: 'number', name: 'Last finished quest', text: last ? `${last.name}, ${last.mapName}` : 'None yet.', value: now, min: key === 'story' ? TUTORIAL : 0, max: Math.max(now, most), off,
        set: (v) => { const n = finish(m, rows, v); return n ? `Quest ${v} is finished. The rewards of ${number(n)} quests are yours.` : `Quest ${v + 1} is your next one.`; } },
      { id: `${key}-objectives`, kind: 'button', name: 'Objectives', text: open ? `${number(open)} are open in your finished quests.` : 'All done in your finished quests.', label: 'Complete all',
        off: off || (open ? undefined : 'All done in your finished quests.'), ask: `Mark ${number(open)} objectives as done and get their rewards?`,
        set: () => `${number(complete(rows))} objectives are done, their rewards are yours.` },
    ] };
  }

  const story = () => {
    const released = game.proudReleased();
    return { title: 'Story', ic: 'done', sections: [
      mode('story', 'Going forward gives the rewards of every quest on the way. Going back makes the quests after it new again.', MODES.story.last),
      mode('proud', '', released, released ? undefined : 'Not open yet at this point of the story.'),
    ] };
  };

  // ---- Avatar Boards ----------------------------------------------------------------------------------------------------------
  function unlock(board) {
    const left = game.boardNodeProgress(board.sphereBoardId);
    game.grantItem(COIN[board.type], 0, left.coinsLeft, { coinSet: game.eventBoards().focusSet() }); // what the nodes cost, for the game to take
    game.ask(game.respondSphereUpdate, { sphereBoardId: board.sphereBoardId, allOpen: 1 });
    if (game.boardNodeProgress(board.sphereBoardId).unlocked < left.nodes) throw new Refused(`The game does not open ${board.boardName} now.`);
  }

  function boards() {
    const rows = new Map(masterRows('sphere').map((r) => [r.sphereBoardId, r]));
    const list = () => game.userSphereAll().userSphereDatas.map((d) => ({ ...d, row: rows.get(d.sphereBoardId), nodes: game.boardNodeProgress(d.sphereBoardId) })).filter((d) => d.row && d.nodes);
    const listed = list(), open = listed.filter((d) => d.nodes.unlocked < d.nodes.nodes), mine = open.filter((d) => d.isBuy);
    function all() {
      let done = 0;
      for (let next = mine; next.length; next = list().filter((d) => d.isBuy && d.nodes.unlocked < d.nodes.nodes)) { // a complete board can open another
        next.forEach((d) => unlock(d.row));
        done += next.length;
      }
      roomForRewards();
      return `${number(done)} boards are complete, their rewards are yours.`;
    }
    return { title: 'Avatar Boards', ic: 'unlocked', note: 'Free here. You get everything on the board, and its title.', sections: [
      { id: 'all', ic: 'unlocked', title: 'All boards', fields: [{ id: 'all', kind: 'button', name: 'Your boards', text: `${number(listed.length - open.length)} of ${number(listed.length)} are complete.`, label: 'Unlock all',
        off: mine.length ? undefined : 'All complete.', ask: `Unlock ${number(mine.length)} boards?`, set: all }] },
      { id: 'open', ic: 'todo', title: 'Not complete', note: open.length ? '' : 'None.', fields: open.map((d) => ({ id: `b${d.sphereBoardId}`, kind: 'button', name: d.row.boardName,
        text: `${d.nodes.unlocked} of ${d.nodes.nodes} nodes are open.`, label: 'Unlock', off: d.isBuy ? undefined : 'Buy it in the game first.',
        set: () => { unlock(d.row); roomForRewards(); return `${d.row.boardName} is complete.`; } })) },
    ] };
  }

  const PAGES = { '': story, boards };
  const questNow = () => { const r = lastOf(MODES.story, rowsOf(MODES.story)); return r ? r.id : 0; };
  return [
    { id: 'story', name: 'Story', ic: 'done', about: () => `Quest ${questNow()} is finished. Quests, objectives and Proud Mode`, page: (item) => (item ? null : PAGES['']()) },
    { id: 'boards', name: 'Avatar Boards', ic: 'unlocked', about: () => 'Unlock boards with all their rewards', page: (item) => (item ? null : PAGES.boards()) },
  ];
};
