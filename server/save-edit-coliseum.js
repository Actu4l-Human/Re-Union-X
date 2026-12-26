// Save editor: the Coliseum, season by season (routes-colosseum.js). Forward pays the rounds on the way, with their tiers and ranks; back
// takes nothing away, and they can be earned again.
'use strict';
const { number } = require('./save-editor');
const { monthName, UNLOCK_QUEST } = require('./routes-colosseum');

const ENDLESS = 999; // the rounds the client counts in a tier without an end
const MOST = 999999999; // as the coins of save-edit-wallet.js
const REACHED = ['now', 'kept', 'can']; // routes-colosseum.js rowState

module.exports = (ctx) => {
  const coliseum = () => ctx.game.colosseum();
  const seasons = () => (coliseum().catalogCtx().unlocked ? coliseum().catalogRows().filter((s) => REACHED.includes(s.state)).reverse() : []);
  const at = (s) => (s.userStageTotalCount ? `Tier ${s.userRank}, round ${s.userStageCount}` : 'Not begun');

  function seasonPage(s) {
    const id = s.colosseumStageId, { setProgress, setCoins, seasonDetail } = coliseum(), { tiers, best } = seasonDetail(id);
    let end = 0;
    const spans = tiers.map((t) => { const from = end + 1; end += t.rounds || ENDLESS; return { ...t, from, to: end }; });
    const open = spans.filter((t) => !t.endless && t.to > best);
    const reach = (round) => {
      const paid = setProgress(id, round);
      return paid ? `Round ${number(round)} is cleared. The rewards of ${number(paid)} rounds are yours.` : `Round ${number(round + 1)} is your next one.`;
    };
    return { title: monthName(s.month), ic: 'raid', note: 'Going forward gives the rewards of every round on the way. Going back makes the rounds after it new again.', sections: [
      { id: 'rounds', ic: 'done', title: 'Rounds', fields: [
        { id: 'round', kind: 'number', name: 'Last cleared round', text: `${at(s)}. The season has ${number(end)} rounds.`, value: best, min: 0, max: end, set: reach },
        { id: 'tier', kind: 'choice', name: 'Finish a tier', value: null, off: open.length ? undefined : 'All are finished.',
          choices: open.map((t) => ({ id: t.tier, name: `Tier ${t.tier}`, text: `Rounds ${number(t.from)} to ${number(t.to)}` })), set: (tier) => reach(spans.find((t) => t.tier === tier).to) },
      ] },
      { id: 'coins', ic: 'jewel', title: 'Coins', fields: [
        { id: 'coins', kind: 'number', name: 'Coliseum Coins', text: 'For the boards of this season', img: ctx.game.coinIcon('coliseum'), value: s.coins, min: 0, max: MOST, set: (v) => { setCoins(id, v); return `${number(v)} Coliseum Coins.`; } },
      ] },
    ] };
  }
  const list = () => ({ title: 'Coliseum', ic: 'raid', note: seasons().length ? 'The seasons your story has reached so far.' : `The Coliseum opens with story quest ${UNLOCK_QUEST}.`, sections: [
    { id: 'seasons', ic: 'later', title: 'Seasons', links: seasons().map((s) => ({ to: `coliseum/${s.colosseumStageId}`, name: monthName(s.month), text: `${number(s.coins)} coins`, value: at(s) })) },
  ] });
  return { id: 'coliseum', name: 'Coliseum', ic: 'raid', about: () => 'Rounds, tiers and coins of each season',
    page(item) {
      if (!item) return list();
      const s = seasons().find((x) => String(x.colosseumStageId) === item);
      return s ? seasonPage(s) : null;
    } };
};
