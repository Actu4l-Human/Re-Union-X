// Save editor: the quests of the Events tab (events and raids) and of the Special tab, as far as the story has reached them. A quest is
// new, cleared, or complete with its objectives (save-edit-records.js). An event keeps its own record of each quest, since a rerun
// starts it anew (routes-events.js), and the best score or time of its ranking (routes-hsc.js, routes-swift.js).
//
//   set { id, name, text: when, start?, now: it is in its tab, ids: stage ids, done(id): objectives or undefined, clear(row, objectives),
//         back(row, objectives?), ranking?(): fields }
'use strict';
const { number, roomForRewards } = require('./save-editor');
const recordsOf = require('./save-edit-records');
const { niceDay } = require('./special-pages');
const { rowState, playerName } = require('./calendar-util');
const { listable } = require('./event-calendar');
const { catalogRows } = require('./raid-calendar');
const special = require('./special');
const { bracketText } = require('./routes-hsc');
const { timeText } = require('./routes-swift');

const { objectivesOf } = recordsOf;
const MOST = 999999999; // the client reads a score as a 32-bit number
const REACHED = ['now', 'kept', 'can', 'other']; // calendar-util.js rowState; the others are later in the story, or not built
const STATES = [{ id: 'new', name: 'New' }, { id: 'cleared', name: 'Cleared' }, { id: 'complete', name: 'Complete' }];
const SAID = { new: 'is new again', cleared: 'is cleared', complete: 'is complete' };
const TAGS = [['now', 'Open now'], ['todo', 'Not complete'], ['done', 'Complete']];
const dates = (from, to) => (to && to !== from ? `${niceDay(from)} to ${niceDay(to)}` : niceDay(from));

module.exports = (ctx) => {
  const { player, masterRows, game } = ctx, records = recordsOf(ctx);
  let rows = null;
  const rowsOf = (set) => { rows ||= new Map(masterRows('stage').map((r) => [r.stageId, r])); return set.ids.map((id) => rows.get(id)).filter(Boolean); };

  // ---- the sets ---------------------------------------------------------------------------------------------------------------
  function eventSet(e, state) {
    const events = game.events(), hsc = game.hsc(), swift = game.swift(), id = e.censusId;
    const ids = events.questsOf(e).map((q) => q.stageId).sort((a, b) => a - b), done = (stageId) => events.clearedIn(id, stageId);
    const score = e.hsc && ids.find(hsc.isHscStage), timed = e.timeTrial ? ids.filter(swift.isTimeTrialStage) : [], anyOf = (list) => list.some(done);
    const record = (row) => records.write(row.stageId, events.clearedAnywhere(row.stageId));
    return {
      id, name: playerName(e.catalogName || e.name) || id, text: dates(e.start, e.end), start: e.start, now: state === 'now' || state === 'kept', ids, done,
      clear(row, objectives) { events.onStageClear(row.stageId, objectives, id); record(row); },
      back(row, objectives) {
        events.goBack(id, row.stageId, objectives);
        record(row);
        if (score && !anyOf([score])) hsc.setBest(score, 0);
        if (timed.length && !anyOf(timed)) swift.setBest(timed[0], 0);
      },
      ranking: () => [...(score ? [scoreField(e, score, anyOf([score]))] : []), ...(timed.length ? [timeField(e, timed[0], anyOf(timed))] : [])],
    };
  }
  const notYet = (cleared) => (cleared ? undefined : 'Clear its quest first.');
  function scoreField(e, stageId, cleared) {
    const hsc = game.hsc(), best = hsc.bestOfStage(stageId), next = Math.min(...[...e.hsc.thresholds, ...(e.hsc.milestones || [])].map((x) => x.score).filter((n) => n > best));
    return { id: 'score', kind: 'number', name: 'High score', text: Number.isFinite(next) ? `The next reward is at ${number(next)}.` : 'You have every reward.', value: best, min: 0, max: MOST, off: notYet(cleared),
      set: (v) => { hsc.setBest(stageId, v); return `${number(v)} is your high score.`; } };
  }
  function timeField(e, stageId, cleared) {
    const swift = game.swift(), best = swift.bestOf(e.censusId) || 0, { thresholds, brackets } = e.timeTrial;
    const times = thresholds.map((t, i) => ({ id: t.time, name: timeText(t.time), text: `Ranked ${bracketText(brackets[i])}` })).reverse();
    if (best && !times.some((t) => t.id === best)) times.unshift({ id: best, name: timeText(best), text: 'Your time' });
    return { id: 'time', kind: 'choice', name: 'Best time', text: 'The time each rank needs.', value: best, choices: [{ id: 0, name: 'None' }, ...times], off: notYet(cleared),
      set: (v) => { swift.setBest(stageId, v); return v ? `${timeText(v)} is your best time.` : 'You have no time yet.'; } };
  }

  const plain = { done: records.done, clear: records.clear, back: (row, objectives) => records.write(row.stageId, objectives) };
  const raidSet = (r, state) => ({ ...plain, id: r.censusId, name: r.bosses.join(', '), text: `Raid, ${dates(r.start, r.end)}`, start: r.start, now: state === 'now' || state === 'kept',
    ids: r.entries.filter((e) => e.available).map((e) => e.stageId) });

  /** the Events tab: what is open now, then the newest first */
  function eventsTab() {
    const inStory = (list, c, set) => list.map((x) => [x, rowState(x, c)]).filter(([, state]) => REACHED.includes(state)).map(([x, state]) => set(x, state));
    return [...inStory(game.eventEntries().filter(listable), game.events().catalogCtx(), eventSet), ...inStory(catalogRows({ entries: game.raidEntries() }), game.raid().catalogCtx(), raidSet)]
      .sort((a, b) => b.now - a.now || b.start.localeCompare(a.start));
  }

  /** the Special tab. The week versions of a quest can be the same quest again: listed once */
  function specialTab() {
    const index = game.specialIndex(), c = game.specialCtx(), open = new Set(special.currentEntries(index, c).flatMap((en) => en.stageIds)), seen = new Set();
    const later = (en) => Math.min(...en.periods) > c.period || (en.campaign ? en.campaign.start : en.from || '') > c.shopTo;
    const sets = [];
    if (index.catalog) sets.push({ ...plain, id: String(index.catalog.evStageId), name: 'Training Grounds', text: 'Every day', now: true, ids: index.catalog.stageIds });
    for (const en of index.entries) {
      if (en.removed || en.absent || later(en) || en.stageIds.every((id) => seen.has(id))) continue;
      en.stageIds.forEach((id) => seen.add(id));
      const when = en.campaign ? dates(en.campaign.start, en.campaign.end) : en.days === 'all' ? 'Every day' : en.days.join(', ');
      sets.push({ ...plain, id: String(en.evStageId), name: en.weekTitle && !en.name.includes(en.weekTitle) ? `${en.name}: ${en.weekTitle}` : en.name, text: en.vip ? `VIP, ${when}` : when,
        now: en.stageIds.some((id) => open.has(id)), ids: en.stageIds,
        // «all complete, a new week can start them again» (server.js specialResetCheck) is no longer so
        back(row, objectives) { plain.back(row, objectives); if (en.resetGroup) delete player.special?.resetDone?.[en.resetGroup]; } });
    }
    return sets.sort((a, b) => b.now - a.now);
  }

  // ---- the pages --------------------------------------------------------------------------------------------------------------
  function stateOf(set, row) {
    const done = set.done(row.stageId);
    return !done ? 'new' : objectivesOf(row).every((n) => done.includes(n)) ? 'complete' : 'cleared';
  }
  const complete = (set, row) => set.clear(row, objectivesOf(row));

  function questField(set, row) {
    const value = stateOf(set, row), all = objectivesOf(row).length;
    const place = /^sMpn_\d+$/.test(row.mapName) ? '' : row.mapName; // 352 event quests have only the internal name of their map
    return { id: `q${row.stageId}`, kind: 'choice', name: row.name, text: [place, value === 'cleared' && `${set.done(row.stageId).length} of ${all} objectives`].filter(Boolean).join('. '),
      value, choices: all ? STATES : STATES.filter((s) => s.id !== 'cleared'),
      set(v) {
        if (v === 'complete') complete(set, row);
        else if (v === 'cleared' && value === 'new') set.clear(row, []);
        else set.back(row, v === 'cleared' ? [] : undefined);
        roomForRewards(game);
        return `${row.name} ${SAID[v]}.`;
      } };
  }
  function allField(sets, name) {
    const quests = sets.flatMap((set) => rowsOf(set).map((row) => [set, row])), open = quests.filter(([set, row]) => stateOf(set, row) !== 'complete');
    return { id: 'all', kind: 'button', name, text: `${number(quests.length - open.length)} of ${number(quests.length)} are complete.`, label: 'Complete all', off: open.length ? undefined : 'All complete.',
      ask: `Complete ${number(open.length)} quests and get their rewards?`,
      set() { open.forEach(([set, row]) => complete(set, row)); roomForRewards(game); return `${number(open.length)} quests are complete, their rewards are yours.`; } };
  }
  function againField(set) {
    const begun = rowsOf(set).filter((row) => set.done(row.stageId));
    return { id: 'again', kind: 'button', name: 'Start over', text: 'You keep what the quests gave you, and can earn it again.', label: 'Make new', off: begun.length ? undefined : 'None is cleared.',
      ask: `Make ${number(begun.length)} quests new again?`, set() { begun.forEach((row) => set.back(row)); return `${number(begun.length)} quests are new again.`; } };
  }

  function setPage(set, ic) {
    const quests = rowsOf(set), ranking = set.ranking?.() || [];
    return { title: set.name, ic, note: set.text, sections: [
      ...(ranking.length ? [{ id: 'ranking', ic: 'bonus', title: 'Ranking', fields: ranking }] : []),
      ...(quests.length > 1 ? [{ id: 'together', ic: 'done', title: 'All its quests', fields: [allField([set], 'All quests'), againField(set)] }] : []),
      { id: 'quests', ic: 'todo', title: 'Quests', fields: quests.map((row) => questField(set, row)) },
    ] };
  }
  function listPage(area, title, ic, find, sets) {
    const items = sets.map((set) => {
      const quests = rowsOf(set), n = quests.filter((row) => stateOf(set, row) === 'complete').length, all = n === quests.length;
      return { id: set.id, name: set.name, text: set.text, tag: `${set.now ? 'now ' : ''}${all ? 'done' : 'todo'}`, badge: `${n}/${quests.length}`, tone: all ? 'g' : '' };
    });
    return { title, ic, note: 'What your story has reached so far. More come as it goes on.', sections: [
      { id: 'together', ic: 'done', title: 'All at once', fields: [allField(sets, 'All quests')] },
      { id: 'list', ic, title, note: items.length ? '' : 'None yet.', list: { find, tags: TAGS, items, to: `${area}/` } },
    ] };
  }
  const area = (id, name, ic, about, find, sets) => ({ id, name, ic, about: () => about, page(item) {
    if (!item) return listPage(id, name, ic, find, sets());
    const set = sets().find((s) => s.id === item);
    return set ? setPage(set, ic) : null;
  } });
  return [
    area('events', 'Event quests', 'camp', 'Events and raids: quests, objectives, high scores and best times', 'Find an event', eventsTab),
    area('special', 'Special quests', 'weekday', 'Daily and VIP quests, and their objectives', 'Find a quest', specialTab),
  ];
};
