// The options of this server (Other > Notices > Options, GET /web/options): how many generated companions the player meets, who they
// are and how they act. The choices live in the save (player.serverOptions), so an update of the app keeps them and a copied save
// takes them along. A new option = a row of SECTIONS and its use in server.js.
'use strict';
const { ROSTER_SIZE, UNION_COLOURS } = require('./bots');
const special = require('./special-pages');
const parts = require('./catalog-pages');
const { catalogHead, section, CARD_CSS, esc } = require('./detail-cards');
const { BAR_CSS } = require('./game-catalog-pages');

const upTo = (max) => Array.from({ length: max + 1 }, (_, n) => [n, String(n)]);
const SWITCH = [[0, 'Off'], [1, 'On']];
const NEXT_ROOM = 'It counts from the next room you open.';
// The page from top to bottom: [id, icon, title, rows]. id of a row: the surface of bots.js, or a name of its own with `of`, the surface it
// belongs to. A row with choices ([value, label]) is an option; def: the choice of a save that has none; when: shown once saved.
// A row without is a list with a page of its own (crewPage): the companions the player wants first, as many as the option `of` can ask for;
// medal: the page describes the Medal each of them lends
const SECTIONS = [
  ['cross', 'avatar', 'Union Cross companions', [
    { id: 'cross', choices: upTo(5), def: 1, name: 'Companions', when: NEXT_ROOM,
      text: 'They join your room, follow you and fight the same enemies.' },
    { id: 'crew', of: 'cross', name: 'Who joins',
      text: 'They join your Union Cross rooms before anyone else, in the order you chose them.' },
    { id: 'power', of: 'cross', choices: [25, 50, 75, 100].map((n) => [n, `${n}%`]), def: 50, name: 'Strength', when: NEXT_ROOM,
      text: 'How much of your damage a companion of your level or above deals. Those below it deal less. You stay the damage MVP.' },
    { id: 'help', of: 'cross', choices: [[1, '1 s'], [5, '5 s'], [10, '10 s'], [20, '20 s'], [0, 'Never']], def: 5, name: 'Help after a knockout', when: NEXT_ROOM,
      text: 'How long it takes until they get you up again.' },
  ]],
  ['raid', 'raid', 'Raids', [
    { id: 'raid', choices: upTo(3), def: 3, name: 'Raid helpers', when: 'It counts from the next raid fight you lose.',
      text: 'After a raid fight you lose, they take HP from your boss: up to 12.5% with one, 20% with two, 25% with three. Those below your level take less.' },
    { id: 'helpers', of: 'raid', name: 'Who helps',
      text: 'They strike before anyone else, in the order you chose them. The first one also brings the raid boss of a companion.' },
    { id: 'relief', choices: SWITCH, def: 1, name: 'Raid boss of a companion', when: 'It counts from the next boss you defeat.',
      text: 'Once a day, after you defeat your own boss, you can fight a second one that has already lost up to 40% of its HP.' },
  ]],
  ['support', 'medal', 'Shared Medals', [
    { id: 'support', choices: upTo(5), def: 5, name: 'Supporters', when: 'You see it in the next supporter list.',
      text: 'Players offered before a quest, each with a shared Medal.' },
    { id: 'lenders', of: 'support', medal: true, name: 'Who lends a Medal',
      text: 'They come first in the supporter list, in the order you chose them. The higher their own level, the stronger the Medal they lend.' },
  ]],
  ['others', 'avatar', 'Parties and rankings', [
    { id: 'party', choices: SWITCH, def: 1, name: 'Parties', when: 'Open Party again to see it.',
      text: 'Two parties you can join, and companions who join yours.' },
    { id: 'chat', choices: SWITCH, def: 1, name: 'Party chat', when: 'It counts from the next message.',
      text: 'The members of your party answer you, and tell what they do and what you did together.' },
    { id: 'ranking', choices: SWITCH, def: 1, name: 'Rankings', when: 'Open the Rankings again to see it.',
      text: 'The companions compete with you for Lux, in the High Score Challenge and in the Coliseum. Your prizes do not depend on them.' },
    { id: 'pace', of: 'ranking', choices: [[0, '0'], [50, '½'], [100, '1'], [200, '2'], [400, '4']], def: 100, name: 'Levels a day', when: 'It counts from the next day.',
      text: 'What a companion gains on average. Each has their own pace: those behind you hurry, those ahead take it easier.' },
  ]],
];
const ROWS = SECTIONS.flatMap(([, , , rows]) => rows), OPTIONS = ROWS.filter((r) => r.choices), CREWS = ROWS.filter((r) => !r.choices);
const surfaceOf = (row) => row.of || row.id;
const offers = (o, v) => o.choices.some(([value]) => value === v);

/** the player's choice for an option; saved: player.serverOptions, whatever a save holds there */
function valueOf(saved, id) {
  const o = OPTIONS.find((x) => x.id === id), v = saved?.[id];
  return offers(o, v) ? v : o.def;
}

const isCompanion = (index) => Number.isInteger(index) && index >= 1 && index <= ROSTER_SIZE;
const optionOf = (list) => OPTIONS.find((o) => o.id === list.of);
const most = (list) => Math.max(...optionOf(list).choices.map(([value]) => value));
const mostInWords = (list) => ['none', 'one', 'two', 'three', 'four', 'five'][most(list)];
const listOf = (id) => CREWS.find((c) => c.id === id);
/** the companions the player put on a list (their index of bots.js), in the order they were chosen */
const crewOf = (saved, id) => [...new Set(Array.isArray(saved?.[id]) ? saved[id] : [])].filter(isCompanion).slice(0, most(listOf(id)));

/** POST /web/options/<option>/<value> or /web/options/<list>/<index>/<0|1> -> a change for choose(), or null when there is no such choice */
function parse(url) {
  const [, id, value, on] = /^\/web\/options\/([a-z]+)\/(\d+)(?:\/([01]))?$/.exec(url) || [];
  const row = ROWS.find((r) => r.id === id), n = Number(value);
  if (!row || String(n) !== value) return null;
  if (!row.choices) return on && isCompanion(n) ? { id, index: n, on: on === '1' } : null;
  return !on && offers(row, n) ? { id, value: n } : null;
}

/** the choices to save once a change is made; null: one companion too many */
function choose(saved, { id, value, index, on }) {
  const kept = Object.fromEntries(OPTIONS.filter((o) => offers(o, saved?.[o.id])).map((o) => [o.id, saved[o.id]]));
  for (const list of CREWS) kept[list.id] = crewOf(saved, list.id);
  if (!index) kept[id] = value;
  else if (!on) kept[id] = kept[id].filter((i) => i !== index);
  else if (!kept[id].includes(index)) kept[id].push(index);
  if (index && kept[id].length > most(listOf(id))) return null;
  for (const list of CREWS) if (!kept[list.id].length) delete kept[list.id];
  return kept;
}
/** what the page says when choose() refuses one more */
const crewFull = (id) => `You already chose ${mostInWords(listOf(id))} companions. Tap one of them to take it out first.`;

const CSS = special.CSS + CARD_CSS + BAR_CSS
  + '.op{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:9px 0;border-top:1px solid #1d5878}.op:first-child{border-top:0}'
  + '.ot{flex:1 1 240px;min-width:0;line-height:1.35}.ot b{display:block;color:#fff;font-size:16px}.ot small{color:#b9cfdc;font-size:14px}'
  + '.seg{flex:none;display:flex;border:1px solid #5d8aa6;border-radius:10px;overflow:hidden}.seg label{position:relative}'
  + '.seg input{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}'
  + '.seg span{display:block;box-sizing:border-box;min-width:42px;padding:9px 8px;border-left:1px solid #2f6f93;background:#083048;color:#d9e6ee;font:bold 15px/20px sans-serif;text-align:center}'
  + '.seg label:first-child span{border-left:0}.seg input:checked+span{background:#007f91;color:#fff;box-shadow:inset 0 0 0 2px #7beaf7}'
  + '.seg input:focus+span{box-shadow:inset 0 0 0 3px #ffcd4a}'
  + '.more{flex:none;padding:9px 18px;border:1px solid #5d8aa6;border-radius:10px;background:#083048;color:#fff;font:bold 15px/20px sans-serif;text-decoration:none}'
  // a list of companions: as many columns as fit
  + '.crew{display:flex;flex-wrap:wrap;margin:0 -4px}'
  + '.mate{position:relative;box-sizing:border-box;flex:1 1 260px;display:flex;align-items:center;margin:4px;padding:6px 10px 6px 6px;border-radius:10px;background:#083048;cursor:pointer}'
  + '.mate input{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}'
  + '.mate .pic{flex:none;width:54px;height:54px;margin-right:10px;border-radius:8px;background:#0d4260;overflow:hidden;color:#fff;font:bold 26px/54px sans-serif;text-align:center}'
  + '.mate .pic img{display:block;width:54px;height:54px}'
  + '.mate .in{margin-left:6px;color:#7beaf7;font-weight:normal;font-size:14px}.mate em{display:block;color:#ffe9a8;font-style:normal}'
  + '.mate .ot{flex:1 1 0}.mate .no{flex:none;box-sizing:border-box;width:32px;height:32px;margin-left:8px;border:2px solid #5d8aa6;border-radius:8px;color:#fff;font:bold 17px/28px sans-serif;text-align:center}'
  + '.mate i{position:absolute;left:0;top:0;right:0;bottom:0;border-radius:10px;pointer-events:none}'
  + '.mate input:checked~i{box-shadow:inset 0 0 0 2px #7beaf7}.mate input:checked~.no{background:#007f91;border-color:#7beaf7}.mate input:focus~i{box-shadow:inset 0 0 0 3px #ffcd4a}';

// A choice is sent at once; if it cannot be saved the page goes back to the one before. «Saved» covers a row: it goes away by itself.
// A tick (a companion of a list) carries its place in the order the server saved.
const JS = '(function(){var box=document.getElementById("said"),was={},all=document.querySelectorAll("input"),i,timer;'
  + 'function say(cls,head,sub){clearTimeout(timer);if(cls==="pinmsg")timer=setTimeout(function(){box.style.display="none";},4000);box.className=cls;box.innerHTML="";var b=document.createElement("div"),s=document.createElement("small");b.textContent=head;s.textContent=sub;box.appendChild(b);box.appendChild(s);box.style.display="block";}'
  + 'function order(crew){for(var k=0;k<all.length;k++){var index=Number(all[k].name.split("/")[1]),at=crew.indexOf(index);document.getElementById("no-"+index).textContent=at<0?"":at+1;}}'
  + 'function pick(){var el=this,tick=el.type==="checkbox",on=el.checked,x=new XMLHttpRequest();'
  + 'function undo(why){if(tick)el.checked=!on;else was[el.name].checked=true;say("pinmsg err","Could not save",why||"Nothing was changed. Try again.");}'
  + 'x.open("POST","/web/options/"+el.name+"/"+(tick?(on?1:0):el.value));x.onerror=function(){undo();};'
  + 'x.onload=function(){if(x.status!==200){var why="";try{why=JSON.parse(x.responseText).tell;}catch(e){}return undo(why);}'
  + 'el.checked=tick?on:true;if(tick)order(JSON.parse(x.responseText).crew);else was[el.name]=el;say("pinmsg","Saved.",el.parentNode.parentNode.getAttribute("data-when"));};x.send("");}'
  + 'for(i=0;i<all.length;i++){if(all[i].checked)was[all[i].name]=all[i];all[i].onchange=pick;}})();';

function optionRow(o, now) {
  const choices = o.choices.map(([v, label]) => `<label><input type="radio" name="${o.id}" value="${v}"${v === now ? ' checked' : ''}><span>${label}</span></label>`);
  return `<div class="op"><div class="ot"><b id="t-${o.id}">${esc(o.name)}</b><small>${esc(o.text)}</small></div>`
    + `<div class="seg" role="radiogroup" aria-labelledby="t-${o.id}" data-when="${esc(o.when)}">${choices.join('')}</div></div>`;
}
const crewRow = (list, names) => `<div class="op"><div class="ot"><b>${esc(list.name)}</b><small>`
  + (names.length ? `${esc(names.join(', '))} first, then the members of your party and others.` : 'The members of your party first, then others who change every day.')
  + `</small></div><a class="more" href="/web/options/${list.id}" aria-label="Choose: ${esc(list.name)}">Choose</a></div>`;
const page = (title, body, back) => parts.PAGE_HEAD(title, CSS) + '<body class="hb">' + catalogHead({ title, ic: 'mog' }) + body
  + `<div id="said" class="pinmsg" role="status"></div>${parts.backBar(back)}<script>${JS}</script></body></html>`;

/** namesOf(list id): the companions on it; allowed(surface): false for what the server was started without (KHUX_BOTS), not shown */
function optionsPage(saved, namesOf, allowed) {
  const cards = SECTIONS.map(([id, icon, title, rows]) => {
    const shown = rows.filter((r) => allowed(surfaceOf(r))).map((r) => (r.choices ? optionRow(r, valueOf(saved, r.id)) : crewRow(r, namesOf(r.id))));
    return shown.length ? section(id, icon, title, shown.join('')) : '';
  }).join('');
  return page('Options', `<p class="n">Saved with your game. No restart needed.</p>${cards || '<p class="n">This server was started without companions.</p>'}`, '/web/notices');
}

/** the picture of somebody in a list (.pic): the card of their outfit, or without one their initial in the colour of their Union */
const portrait = (card, name, unionId) => (card ? `<span class="pic"><img src="${esc(card)}" alt="" loading="lazy"></span>`
  : `<span class="pic" style="background:${UNION_COLOURS[unionId - 1]}" aria-hidden="true">${esc([...name][0])}</span>`);

/** the page of a list; companions: [{ index, name, unionId, level, strength (bots.js), outfit, card (its picture, or null), party,
 *  personality?: { name, text }, medal: { name, kind, effect } }] */
function crewPage(list, saved, companions) {
  const crew = crewOf(saved, list.id), option = optionOf(list);
  const about = list.medal ? ({ medal }) => `<em>${esc(medal.name)}</em>${esc(`${medal.kind}. ${medal.effect}`)}`
    : ({ level, strength, outfit }) => `<em>LV\u00a0${level} \u00b7 ${Math.round(100 * strength)}%</em>${esc(outfit)}`;
  const rows = companions.map((c) => {
    const at = crew.indexOf(c.index), style = c.personality;
    const favorite = style ? `<em>${esc(style.name)}</em>${esc(style.text)}` : '';
    return `<label class="mate"><input type="checkbox" name="${list.id}/${c.index}"${at < 0 ? '' : ' checked'}>${portrait(c.card, c.name, c.unionId)}`
      + `<span class="ot"><b>${esc(c.name)}${c.party ? '<span class="in">in your party</span>' : ''}</b><small>${about(c)}${favorite}</small></span><span class="no" id="no-${c.index}">${at < 0 ? '' : at + 1}</span><i></i></label>`;
  });
  return page(list.name, `<p class="n">Tap up to ${mostInWords(list)}. ${esc(list.text)}</p>`
    + (list.medal ? '' : '<p class="n">The percentage is their strength: 100% from your own level on, less below it.</p>')
    + `<p class="n">You set their number under Options. It is ${valueOf(saved, list.of)} now.</p>`
    + `<div class="crew" data-when="${esc(option.when)}">${rows.join('')}</div>`, '/web/options');
}

module.exports = { OPTIONS, CREWS, valueOf, crewOf, choose, parse, crewFull, portrait, optionsPage, crewPage };
