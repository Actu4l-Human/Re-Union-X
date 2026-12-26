// Save editor: PvP, the battles of this game week (routes-pvp.js). Points, rank and prizes follow from them. Battles set here use no
// try and count for no mission: they were not fought.
'use strict';
const { Refused, number } = require('./save-editor');
const { MOST_BATTLES, WIN_POINTS, OTHER_POINTS } = require('./pvp-rules');
const { bracketText } = require('./routes-hsc');
const { niceDay } = require('./special-pages');

const NOT_OPEN = 'PvP opens when your story reaches May 2018, by quest 751. You also need the Keyblades of one of its weeks.';
const many = (n, one, more) => `${number(n)} ${n === 1 ? one : more}`;
const place = (rank) => bracketText({ startRank: rank, endRank: rank });

module.exports = (ctx) => {
  const { masterRows, game } = ctx;

  function weekField({ week, open, won, other }) {
    const names = new Map(masterRows('keyblade').map((r) => [r.keybladeId, r.name])), year = (w) => w.startTime.slice(0, 4);
    const keyblades = (w) => w.holdKeyblade.slice(0, w.validHoldKeyblade).map((id) => names.get(id)).join(', ');
    // the story can have gone back since the week began: it still plays to its end
    const all = (week && !open.some((w) => w.pvpId === week.pvpId) ? [...open, week] : open).slice().reverse();
    return { id: 'week', kind: 'choice', name: 'Original week', text: week ? keyblades(week) : 'None is on this week.', value: week ? week.pvpId : null, find: 'Find a date or a Keyblade',
      tags: [...new Set(all.map(year))].map((y) => [y, y]), choices: all.map((w) => ({ id: w.pvpId, name: niceDay(w.startTime.slice(0, 10)), text: keyblades(w), tag: year(w) })),
      ask: won || other ? 'It begins without battles. You keep the prizes you have.' : undefined, label: 'Play it',
      set: (id) => { game.pvp().setWeek(id); return `The PvP of ${niceDay(all.find((w) => w.pvpId === id).startTime.slice(0, 10))} is on this week.`; } };
  }

  function battleFields({ won, other, brackets }) {
    const most = Math.max(MOST_BATTLES, won + other); // the game can add its own to the battles set here
    function fight(w, o) {
      if (w + o > most) throw new Refused(`A week has ${MOST_BATTLES} battles at most.`);
      const paid = game.pvp().setBattles(w, o), now = game.pvp().weekState();
      return `${number(now.points)} points, ranked ${place(now.rank)}.${paid ? ` ${many(paid, 'point prize is', 'point prizes are')} in your Presents.` : ''}`;
    }
    // the last rank needs no win, but a week without a battle has no prize
    const reach = (id) => { const { wins } = brackets.find((b) => b.rankingRewardId === id); return fight(wins, Math.max(other, wins ? 0 : 1)); };
    return [
      { id: 'won', kind: 'number', name: 'Battles won', text: `${WIN_POINTS} points each. Your rank follows from them.`, value: won, min: 0, max: most - other, set: (v) => fight(v, other) },
      { id: 'other', kind: 'number', name: 'Battles lost or drawn', text: `${OTHER_POINTS} points each.`, value: other, min: 0, max: most - won, set: (v) => fight(won, v) },
      { id: 'rank', kind: 'choice', name: 'Reach a rank', text: 'With the battles won that it needs.', value: null, set: reach,
        choices: brackets.slice().reverse().map((b) => ({ id: b.rankingRewardId, name: bracketText(b), text: b.wins ? many(b.wins, 'battle won', 'battles won') : 'One battle, won or lost' })) },
    ];
  }

  function page() {
    const s = game.pvp().weekState(), title = 'PvP', ic = 'raid';
    if (!s.week && !s.open.length) return { title, ic, note: NOT_OPEN, sections: [] };
    const sections = [{ id: 'week', ic: 'weekday', title: 'This week', note: 'Every week plays one of the original weeks your story has reached and your Keyblades can enter.', fields: [weekField(s)] }];
    if (s.week) {
      sections.push({ id: 'battles', ic: 'done', title: 'Battles of this week', fields: battleFields(s),
        note: `${number(s.points)} points, ranked ${place(s.rank)}. ${s.prizes.filter((p) => p.paid).length} of ${s.prizes.length} point prizes are yours. The prize of your rank comes when the week ends.`,
        links: [{ to: 'limits', name: 'PvP tries', text: 'Get the tries of today back in Missions and raids' }] });
    }
    return { title, ic, sections };
  }
  return { id: 'pvp', name: 'PvP', ic: 'raid', about: () => 'The week, battles won, points and rank', page: (item) => (item ? null : page()) };
};
