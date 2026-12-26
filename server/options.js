// The options of this server (Other > Notices > Options, GET /web/options): how many generated companions the player meets, who they
// are and how they act. The choices live in the save (player.serverOptions), so an update of the app keeps them and a copied save
// takes them along. A new option = a row of OPTIONS and its use in server.js.
'use strict';
const { ROSTER_SIZE } = require('./bots');
const special = require('./special-pages');
const parts = require('./catalog-pages');
const { catalogHead, section, CARD_CSS, esc } = require('./detail-cards');
const { BAR_CSS } = require('./game-catalog-pages');

const upTo = (max) => Array.from({ length: max + 1 }, (_, n) => [n, String(n)]);
const SWITCH = [[0, 'Off'], [1, 'On']];
const NEXT_ROOM = 'It counts from the next room you open.';
// id: the surface of bots.js, or a name of its own with `of`, the surface it belongs to; choices: [value, label]; def: the choice of a
// save that has none; when: shown once saved
const OPTIONS = [
  { id: 'cross', choices: upTo(5), def: 1, name: 'Companions', when: NEXT_ROOM,
    text: 'They join your room, follow you and fight the same enemies.' },
  { id: 'power', of: 'cross', choices: [25, 50, 75, 100].map((n) => [n, `${n}%`]), def: 50, name: 'Strength', when: NEXT_ROOM,
    text: 'How much of your damage each of them deals. You stay the damage MVP.' },
  { id: 'help', of: 'cross', choices: [[1, '1 s'], [5, '5 s'], [10, '10 s'], [20, '20 s'], [0, 'Never']], def: 5, name: 'Help after a knockout', when: NEXT_ROOM,
    text: 'How long it takes until they get you up again.' },
  { id: 'raid', choices: upTo(3), def: 3, name: 'Raid helpers', when: 'It counts from the next raid fight you lose.',
    text: 'After a raid fight you lose, they take HP from your boss: 12.5% with one, 20% with two, 25% with three.' },
  { id: 'support', choices: upTo(5), def: 5, name: 'Supporters', when: 'You see it in the next supporter list.',
    text: 'Players offered before a quest with a strong shared Medal.' },
  { id: 'relief', choices: SWITCH, def: 1, name: 'Raid boss of a companion', when: 'It counts from the next boss you defeat.',
    text: 'Once a day, after you defeat your own boss, you can fight a second one that has already lost HP.' },
  { id: 'party', choices: SWITCH, def: 1, name: 'Parties', when: 'Open Party again to see it.',
    text: 'Two parties you can join, members for your own party, and answers in the party chat.' },
  { id: 'ranking', choices: SWITCH, def: 1, name: 'Lux rankings', when: 'Open the Rankings again to see it.',
    text: 'Generated players above and below you on the Lux boards.' },
];
const surfaceOf = (o) => o.of || o.id;
const offers = (o, v) => o.choices.some(([value]) => value === v);

/** the player's choice for an option; saved: player.serverOptions, whatever a save holds there */
function valueOf(saved, id) {
  const o = OPTIONS.find((x) => x.id === id), v = saved?.[id];
  return offers(o, v) ? v : o.def;
}

const CREW_MAX = 5; // the companions of a full room
const isCompanion = (index) => Number.isInteger(index) && index >= 1 && index <= ROSTER_SIZE;
/** the companions the player chose for Union Cross (their index of bots.js), in the order they were chosen */
const crewOf = (saved) => [...new Set(Array.isArray(saved?.crew) ? saved.crew : [])].filter(isCompanion).slice(0, CREW_MAX);

/** POST /web/options/<id>/<value> or /web/options/crew/<index>/<0|1> -> a change for choose(), or null when there is no such choice */
function parse(url) {
  const [, id, value, on] = /^\/web\/options\/([a-z]+)\/(\d+)(?:\/([01]))?$/.exec(url) || [];
  if (String(Number(value)) !== value) return null;
  if (id === 'crew') return on && isCompanion(Number(value)) ? { id, index: Number(value), on: on === '1' } : null;
  const o = !on && OPTIONS.find((x) => x.id === id);
  return o && offers(o, Number(value)) ? { id, value: Number(value) } : null;
}

/** the choices to save once `change` is made; null: one companion too many */
function choose(saved, change) {
  const kept = Object.fromEntries(OPTIONS.filter((o) => offers(o, saved?.[o.id])).map((o) => [o.id, saved[o.id]]));
  let crew = crewOf(saved);
  if (change.id !== 'crew') kept[change.id] = change.value;
  else if (!change.on) crew = crew.filter((index) => index !== change.index);
  else if (!crew.includes(change.index)) crew = [...crew, change.index];
  if (crew.length > CREW_MAX) return null;
  return crew.length ? { ...kept, crew } : kept;
}

const CSS = special.CSS + CARD_CSS + BAR_CSS
  + '.op{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:9px 0;border-top:1px solid #1d5878}.op:first-child{border-top:0}'
  + '.ot{flex:1 1 240px;min-width:0;line-height:1.35}.ot b{display:block;color:#fff;font-size:16px}.ot small{color:#b9cfdc;font-size:14px}'
  + '.seg{flex:none;display:flex;border:1px solid #5d8aa6;border-radius:10px;overflow:hidden}.seg label{position:relative}'
  + '.seg input{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}'
  + '.seg span{display:block;box-sizing:border-box;min-width:42px;padding:9px 8px;border-left:1px solid #2f6f93;background:#083048;color:#d9e6ee;font:bold 15px/20px sans-serif;text-align:center}'
  + '.seg label:first-child span{border-left:0}.seg input:checked+span{background:#007f91;color:#fff;box-shadow:inset 0 0 0 2px #7beaf7}'
  + '.seg input:focus+span{box-shadow:inset 0 0 0 3px #ffcd4a}'
  + '.more{flex:none;padding:9px 18px;border:1px solid #5d8aa6;border-radius:10px;background:#083048;color:#fff;font:bold 15px/20px sans-serif;text-decoration:none}'
  // who joins: as many columns as fit
  + '.crew{display:flex;flex-wrap:wrap;margin:0 -4px}'
  + '.mate{position:relative;box-sizing:border-box;flex:1 1 260px;display:flex;align-items:center;margin:4px;padding:6px 10px 6px 6px;border-radius:10px;background:#083048;cursor:pointer}'
  + '.mate input{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}'
  + '.mate .pic{flex:none;width:54px;height:54px;margin-right:10px;border-radius:8px;background:#0d4260;overflow:hidden}.mate .pic img{display:block;width:54px;height:54px}'
  + '.mate .pic .ic{width:34px;height:34px;margin:10px}'
  + '.mate .ot{flex:1 1 0}.mate .no{flex:none;box-sizing:border-box;width:32px;height:32px;margin-left:8px;border:2px solid #5d8aa6;border-radius:8px;color:#fff;font:bold 17px/28px sans-serif;text-align:center}'
  + '.mate i{position:absolute;left:0;top:0;right:0;bottom:0;border-radius:10px;pointer-events:none}'
  + '.mate input:checked~i{box-shadow:inset 0 0 0 2px #7beaf7}.mate input:checked~.no{background:#007f91;border-color:#7beaf7}.mate input:focus~i{box-shadow:inset 0 0 0 3px #ffcd4a}';

// A choice is sent at once; if it cannot be saved the page goes back to the one before. «Saved» covers a row: it goes away by itself.
// A tick (who joins) carries its place in the order the server saved.
const JS = '(function(){var box=document.getElementById("said"),was={},all=document.querySelectorAll("input"),i,timer;'
  + 'function say(cls,head,sub){clearTimeout(timer);if(cls==="pinmsg")timer=setTimeout(function(){box.style.display="none";},4000);box.className=cls;box.innerHTML="";var b=document.createElement("div"),s=document.createElement("small");b.textContent=head;s.textContent=sub;box.appendChild(b);box.appendChild(s);box.style.display="block";}'
  + 'function order(crew){for(var k=0;k<all.length;k++){var index=Number(all[k].name.split("/")[1]),at=crew.indexOf(index);document.getElementById("no-"+index).textContent=at<0?"":at+1;}}'
  + 'function pick(){var el=this,tick=el.type==="checkbox",on=el.checked,x=new XMLHttpRequest();'
  + 'function undo(why){if(tick)el.checked=!on;else was[el.name].checked=true;say("pinmsg err","Could not save",why||"Nothing was changed. Try again.");}'
  + 'x.open("POST","/web/options/"+el.name+"/"+(tick?(on?1:0):el.value));x.onerror=function(){undo();};'
  + 'x.onload=function(){if(x.status!==200){var why="";try{why=JSON.parse(x.responseText).tell;}catch(e){}return undo(why);}'
  + 'el.checked=tick?on:true;if(tick)order(JSON.parse(x.responseText).crew);else was[el.name]=el;say("pinmsg","Saved.",el.parentNode.parentNode.getAttribute("data-when"));};x.send("");}'
  + 'for(i=0;i<all.length;i++){if(all[i].checked)was[all[i].name]=all[i];all[i].onchange=pick;}})();';
const CREW_FULL = 'You already chose five companions. Tap one of them to take it out first.';

function optionRow(o, now) {
  const choices = o.choices.map(([v, label]) => `<label><input type="radio" name="${o.id}" value="${v}"${v === now ? ' checked' : ''}><span>${label}</span></label>`);
  return `<div class="op"><div class="ot"><b id="t-${o.id}">${esc(o.name)}</b><small>${esc(o.text)}</small></div>`
    + `<div class="seg" role="radiogroup" aria-labelledby="t-${o.id}" data-when="${esc(o.when)}">${choices.join('')}</div></div>`;
}
const crewRow = (names) => '<div class="op"><div class="ot"><b>Who joins</b><small>'
  + (names.length ? `${esc(names.join(', '))} first, then the members of your party and others.` : 'The members of your party first, then others who change every day.')
  + '</small></div><a class="more" href="/web/options/crew">Choose</a></div>';
const page = (title, body, back) => parts.PAGE_HEAD(title, CSS) + '<body class="hb">' + catalogHead({ title, ic: 'mog' }) + body
  + `<div id="said" class="pinmsg" role="status"></div>${parts.backBar(back)}<script>${JS}</script></body></html>`;

/** crew: the names of the chosen companions; allowed(surface): false for what the server was started without (KHUX_BOTS), not shown */
function optionsPage(saved, crew = [], allowed = () => true) {
  const row = (o) => optionRow(o, valueOf(saved, o.id)), shown = OPTIONS.filter((o) => allowed(surfaceOf(o)));
  const cross = shown.filter((o) => surfaceOf(o) === 'cross').map(row), other = shown.filter((o) => surfaceOf(o) !== 'cross').map(row);
  if (cross.length) cross.splice(1, 0, crewRow(crew));
  return page('Options', '<p class="n">Saved with your game. No restart needed.</p>'
    + (cross.length ? section('cross', 'avatar', 'Union Cross companions', cross.join('')) : '')
    + (other.length ? section('companions', 'avatar', 'Other generated players', other.join('')) : '')
    + (shown.length ? '' : '<p class="n">This server was started without companions.</p>'), '/web/notices');
}

/** who joins the Union Cross rooms; companions: [{ index, name, outfit, card (its picture, or null), party }] */
function crewPage(saved, companions) {
  const crew = crewOf(saved), count = valueOf(saved, 'cross');
  const rows = companions.map(({ index, name, outfit, card, party }) => {
    const at = crew.indexOf(index);
    return `<label class="mate"><input type="checkbox" name="crew/${index}"${at < 0 ? '' : ' checked'}><span class="pic">${card ? `<img src="${esc(card)}" alt="" loading="lazy">` : special.icon('avatar')}</span>`
      + `<span class="ot"><b>${esc(name)}</b><small>${esc([outfit, party && 'in your party'].filter(Boolean).join(', '))}</small></span><span class="no" id="no-${index}">${at < 0 ? '' : at + 1}</span><i></i></label>`;
  });
  return page('Who joins', '<p class="n">Tap up to five. They join your Union Cross rooms before anyone else, in the order you chose them.</p>'
    + `<p class="n">${count ? `${count} of your companions come${count === 1 ? 's' : ''} along now` : 'No companion comes along now'}: you set that number under Options.</p>`
    + `<div class="crew" data-when="${NEXT_ROOM}">${rows.join('')}</div>`, '/web/options');
}

module.exports = { OPTIONS, CREW_FULL, valueOf, crewOf, choose, parse, optionsPage, crewPage };
