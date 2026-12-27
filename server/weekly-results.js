// Last week's Lux: what every player and every Union gained from Monday to Sunday. bots.js keeps the numbers in the save when a week ends
// (player.bots.last). Notices shows them all the next week, on a page of their own (GET /web/results), and the best ten march at the first login
// (luxParade of server.js). The original parade of the Unions needs an animation that our data does not have (docs/notes/server.md#lux-parade).
'use strict';
const { UNIONS, PARTIES } = require('./bots');
const special = require('./special-pages');
const parts = require('./catalog-pages');
const { catalogHead, section, CARD_CSS, esc } = require('./detail-cards');
const { BAR_CSS } = require('./game-catalog-pages');
const { ord } = require('./colosseum-pages');

const TOP = 10; // as many as march

/** last: a week as bots.advance keeps it; companions: the roster -> players: [{ who (null: the player), unionId, lux }] and unions: [{ unionId,
 *  name, lux, players (how many) }], from the most Lux to the least. The player wins a tie, and so does the player's Union */
function results(last, companions) {
  const players = [{ who: null, unionId: last.union, lux: last.own },
    ...companions.map((who) => ({ who, unionId: who.unionId, lux: last.lux[who.index - 1] }))];
  const unions = UNIONS.map((name, k) => {
    const members = players.filter((p) => p.unionId === k + 1);
    return { unionId: k + 1, name, lux: members.reduce((sum, p) => sum + p.lux, 0), players: members.length };
  });
  const most = (a, b) => b.lux - a.lux;
  return { players: players.sort(most), unions: unions.sort((a, b) => most(a, b) || (b.unionId === last.union) - (a.unionId === last.union)) };
}

/** the row in Notices */
function summary({ players, unions }) {
  const mine = players.findIndex((p) => !p.who), union = 1 + unions.findIndex((u) => u.unionId === players[mine].unionId);
  return `Your Union ${union === 1 ? 'won!' : `came ${ord(union)}.`} You were ${ord(mine + 1)} of ${players.length} by Lux gained.`;
}

const CSS = special.CSS + CARD_CSS + BAR_CSS
  + '.wk{display:flex;align-items:center;margin:5px 0;padding:7px 14px 7px 4px;border-radius:10px;background:#083048;line-height:1.35}'
  + '.wk.me{box-shadow:inset 0 0 0 2px #7beaf7}.wk .no{flex:none;width:42px;color:#ffcd4a;font:bold 19px/1.2 sans-serif;text-align:center}'
  + '.wk .pic{flex:none;width:48px;height:48px;margin-right:12px;border-radius:8px;background:#0d4260;overflow:hidden}.wk .pic img{display:block;width:48px;height:48px}'
  + '.wk .pic .ic{width:30px;height:30px;margin:9px}'
  + '.wk .ot{flex:1 1 0;min-width:0}.wk .ot b{display:block;color:#fff;font-size:16px}.wk .ot small{color:#b9cfdc;font-size:14px}'
  + '.wk .in{margin-left:8px;color:#7beaf7;font-weight:normal;font-size:14px}.wk .lx{flex:none;margin-left:10px;color:#ffe9a8;font:bold 16px/1.2 sans-serif}';

/** a row; mark: what a row of the player says; share: how far its bar goes, up to 1 */
const row = ({ place, mark, pic = '', name, about, lux, share = 0 }) => `<div class="wk${mark ? ' me' : ''}"`
  + `${share ? ` style="background:linear-gradient(90deg,#0f5573 ${Math.round(100 * share)}%,#083048 0)"` : ''}><b class="no">${place}</b>${pic}<span class="ot"><b>${esc(name)}`
  + `${mark ? `<span class="in">${mark}</span>` : ''}</b><small>${about}</small></span><span class="lx">${lux.toLocaleString('en-US')}</span></div>`;

/** the page; name: the player's, partyPlace: of the player's party (0: none), cardOf(who): the picture of somebody's outfit, or null */
function resultsPage({ players, unions }, { name, partyPlace, cardOf }) {
  const mine = players.findIndex((p) => !p.who), most = unions[0].lux || 1;
  const unionRows = unions.map((u, k) => row({ place: k + 1, mark: u.unionId === players[mine].unionId ? 'your Union' : '', name: u.name,
    about: `${u.players} players`, lux: u.lux, share: u.lux / most }));
  const playerRow = ({ who, unionId, lux }, k) => {
    const card = cardOf(who), pic = card ? `<img src="${esc(card)}" alt="" loading="lazy">` : special.icon('avatar');
    return row({ place: k + 1, mark: who ? '' : 'you', pic: `<span class="pic">${pic}</span>`, name: who ? who.name : name, about: UNIONS[unionId - 1], lux });
  };
  const playerRows = players.flatMap((p, k) => (k < TOP || k === mine ? playerRow(p, k) : []));
  return parts.PAGE_HEAD('Last week', CSS) + '<body class="hb">' + catalogHead({ title: 'Last week', ic: 'mog' })
    + '<p class="n">The Lux everyone gained from Monday to Sunday.</p>' + section('unions', 'lux', 'Unions', unionRows.join(''))
    + section('players', 'avatar', 'Top ten', playerRows.join('') + (partyPlace ? `<p class="n">Your party came ${ord(partyPlace)} of ${PARTIES.length}.</p>` : ''))
    + '<p class="n">The top ten also march in a parade at your first login of a new week. The game data only has the scene of the PVP parade, so you see the PVP badge there.</p>'
    + `${parts.backBar('/web/notices')}</body></html>`;
}

module.exports = { TOP, results, summary, resultsPage };
