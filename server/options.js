// The options of this server (Other > Notices > Options, GET /web/options): how many generated companions the player meets.
// The choices live in the save (player.serverOptions), so an update of the app keeps them and a copied save takes them along.
// A new option = a row of OPTIONS and its use in server.js (botCount).
'use strict';
const special = require('./special-pages');
const parts = require('./catalog-pages');
const { catalogHead, section, CARD_CSS, esc } = require('./detail-cards');
const { BAR_CSS } = require('./game-catalog-pages');

// id: the surface of bots.js; max: the highest choice (1 = a switch); def: the choice of a save that has none; when: shown once saved
const OPTIONS = [
  { id: 'cross', max: 5, def: 1, name: 'Union Cross companions', when: 'It counts from the next room you open.',
    text: 'They join your room, follow you and fight the same enemies. Each one deals half of your damage.' },
  { id: 'raid', max: 3, def: 3, name: 'Raid helpers', when: 'It counts from the next raid fight you lose.',
    text: 'After a raid fight you lose, they take HP from your boss: 12.5% with one, 20% with two, 25% with three.' },
  { id: 'support', max: 5, def: 5, name: 'Supporters', when: 'You see it in the next supporter list.',
    text: 'Players offered before a quest with a strong shared Medal.' },
  { id: 'relief', max: 1, def: 1, name: 'Raid boss of a companion', when: 'It counts from the next boss you defeat.',
    text: 'Once a day, after you defeat your own boss, you can fight a second one that has already lost HP.' },
  { id: 'party', max: 1, def: 1, name: 'Parties', when: 'Open Party again to see it.',
    text: 'Two parties you can join, members for your own party, and answers in the party chat.' },
  { id: 'ranking', max: 1, def: 1, name: 'Lux rankings', when: 'Open the Rankings again to see it.',
    text: 'Generated players above and below you on the Lux boards.' },
];
const valid = (o, v) => Number.isInteger(v) && v >= 0 && v <= o.max;

/** the player's choice for an option; saved: player.serverOptions, whatever a save holds there */
function valueOf(saved, id) {
  const o = OPTIONS.find((x) => x.id === id), v = saved?.[id];
  return valid(o, v) ? v : o.def;
}

/** the choices to save once `value` is chosen for `id` */
function choose(saved, { id, value }) {
  const kept = OPTIONS.filter((o) => valid(o, saved?.[o.id])).map((o) => [o.id, saved[o.id]]);
  return { ...Object.fromEntries(kept), [id]: value };
}

/** POST /web/options/<id>/<value> -> { id, value }, or null when there is no such choice */
function parse(url) {
  const m = /^\/web\/options\/([a-z]+)\/(\d)$/.exec(url), o = m && OPTIONS.find((x) => x.id === m[1]);
  return o && valid(o, Number(m[2])) ? { id: o.id, value: Number(m[2]) } : null;
}

const CSS = special.CSS + CARD_CSS + BAR_CSS
  + '.op{display:flex;flex-wrap:wrap;align-items:center;gap:6px 16px;padding:9px 0;border-top:1px solid #1d5878}.op:first-child{border-top:0}'
  + '.ot{flex:1 1 240px;min-width:0;line-height:1.35}.ot b{display:block;color:#fff;font-size:16px}.ot small{color:#b9cfdc;font-size:14px}'
  + '.seg{flex:none;display:flex;border:1px solid #5d8aa6;border-radius:10px;overflow:hidden}.seg label{position:relative}'
  + '.seg input{position:absolute;left:0;top:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}'
  + '.seg span{display:block;box-sizing:border-box;min-width:42px;padding:9px 8px;border-left:1px solid #2f6f93;background:#083048;color:#d9e6ee;font:bold 15px/20px sans-serif;text-align:center}'
  + '.seg label:first-child span{border-left:0}.seg input:checked+span{background:#007f91;color:#fff;box-shadow:inset 0 0 0 2px #7beaf7}'
  + '.seg input:focus+span{box-shadow:inset 0 0 0 3px #ffcd4a}';

// a choice is sent at once; if it cannot be saved the page goes back to the one before. «Saved» covers a row: it goes away by itself
const JS = '(function(){var box=document.getElementById("said"),was={},all=document.querySelectorAll(".seg input"),i,timer;'
  + 'function say(cls,head,sub){clearTimeout(timer);if(cls==="pinmsg")timer=setTimeout(function(){box.style.display="none";},4000);box.className=cls;box.innerHTML="";var b=document.createElement("div"),s=document.createElement("small");b.textContent=head;s.textContent=sub;box.appendChild(b);box.appendChild(s);box.style.display="block";}'
  + 'function pick(){var el=this,x=new XMLHttpRequest();function undo(){was[el.name].checked=true;say("pinmsg err","Could not save","Nothing was changed. Try again.");}'
  + 'x.open("POST","/web/options/"+el.name+"/"+el.value);x.onerror=undo;'
  + 'x.onload=function(){if(x.status!==200)return undo();was[el.name]=el;el.checked=true;say("pinmsg","Saved.",el.parentNode.parentNode.getAttribute("data-when"));};x.send("");}'
  + 'for(i=0;i<all.length;i++){if(all[i].checked)was[all[i].name]=all[i];all[i].onchange=pick;}})();';

function optionRow(o, now) {
  const choices = Array.from({ length: o.max + 1 }, (_, v) => `<label><input type="radio" name="${o.id}" value="${v}"${v === now ? ' checked' : ''}><span>${o.max === 1 ? ['Off', 'On'][v] : v}</span></label>`);
  return `<div class="op"><div class="ot"><b id="t-${o.id}">${esc(o.name)}</b><small>${esc(o.text)}</small></div>`
    + `<div class="seg" role="radiogroup" aria-labelledby="t-${o.id}" data-when="${esc(o.when)}">${choices.join('')}</div></div>`;
}

/** allowed(id): false for what the server was started without (KHUX_BOTS); such an option is not shown */
function optionsPage(saved, allowed = () => true) {
  const rows = OPTIONS.filter((o) => allowed(o.id)).map((o) => optionRow(o, valueOf(saved, o.id)));
  return parts.PAGE_HEAD('Options', CSS) + '<body class="hb">' + catalogHead({ title: 'Options', ic: 'mog' })
    + '<p class="n">Saved with your game. No restart needed.</p>'
    + section('companions', 'avatar', 'Generated companions', rows.join('') || '<p class="n">This server was started without companions.</p>')
    + `<div id="said" class="pinmsg" role="status"></div>${parts.backBar('/web/notices')}<script>${JS}</script></body></html>`;
}

module.exports = { OPTIONS, valueOf, choose, parse, optionsPage };
