// The save editor (Other > Notices > Save editor, GET /web/save): the player changes the save by the game's own rules.
// An area (save-edit-*.js) describes its pages as data, sections of fields. A field declares what it accepts and how to set it: the
// page offers exactly that and the server takes exactly that. A new thing to edit = a new field in its area.
//
//   area    { id, name, ic, about(): line of the hub, page(item): page or null }   item: the rest of the address ('' = the area itself)
//   page    { title, ic, note?, back?: address below /web/save, sections: [section] }
//   section { id, ic, title, note?, fields?: [field], links?: [{ to, name, text?, img?, value? }], list?: { find, tags?: [[id, name]], items: [item], to } }
//   field   { id, kind, name, text?, img?, value, off?: why it cannot change now, set(value): what was done, in words }
//     number  { min, max, step?, orZero?: 0 is accepted too, plain?: 1990, not 1,990 }     text  { max, min? }
//     choice  { choices: [item], find?, tags?, ask?: the question after it }
//     button  { label, ask?: the question before it }
//   item    { id, name, text?, img?, tag?, badge?, tone?: its colour, p g m }   a choice, or a row of a long list
'use strict';
const { PAGE_HEAD, backBar } = require('./catalog-pages');
const { CSS: BASE_CSS } = require('./special-pages');
const { catalogHead, section: card, CARD_CSS, esc } = require('./detail-cards');
const { BAR_CSS } = require('./game-catalog-pages');
const backups = require('./save-backups');
const client = require('./save-editor-client');

const ROOT = '/web/save';

/** A change the game's rules do not allow: the player reads the message. */
class Refused extends Error {}

/** After the rewards of a change. game: what server.js gives the areas */
function roomForRewards(game) {
  if (game.medalCells() > game.maxMedal()) throw new Refused('Your Medal storage is too small for the rewards. Make room first.');
}

const letters = (s) => [...s].length;
const number = (n) => n.toLocaleString('en-US');
const ACCEPTS = {
  number: (f, v) => (f.orZero && v === 0) || (Number.isInteger(v) && v >= f.min && v <= f.max && (v - f.min) % (f.step || 1) === 0),
  choice: (f, v) => f.choices.some((c) => c.id === v),
  text: (f, v) => typeof v === 'string' && letters(v) <= f.max && letters(v.trim()) >= (f.min || 0) && !/[\u0000-\u001f\u007f]/.test(v),
  button: (f, v) => v === true,
};

const fieldsOf = (page) => page.sections.flatMap((s) => s.fields || []);

/** `player` becomes `saved`; the object itself stays, the whole server holds it */
function replace(player, saved) {
  for (const k of Object.keys(player)) delete player[k];
  Object.assign(player, saved);
}

/** Sets a field, all of it or nothing. ctx: { player, savePlayer, dir: the folder of the save, now(): ms } */
function change(ctx, page, id, value) {
  const { player } = ctx, f = fieldsOf(page).find((x) => x.id === id);
  if (!f) throw new Refused('This can no longer be changed. Open the page again.');
  if (f.off) throw new Refused(f.off);
  if (!ACCEPTS[f.kind](f, value)) throw new Refused('The game does not allow this value.');
  if (f.kind !== 'button' && value === f.value) return 'It already has this value.';
  const before = JSON.stringify(player);
  if (!player.backToTitle) backups.write(ctx.dir, player, ctx.now()); // one per visit: the title clears it (server.js startSession)
  try {
    const said = f.set(value);
    player.backToTitle = true;
    ctx.savePlayer();
    return said;
  } catch (e) {
    replace(player, JSON.parse(before));
    ctx.savePlayer(); // a function of the game may have saved on the way
    throw e;
  }
}

/** The fields of things the player has or does not have. all: [item]; has: a Set of ids; fixed: ids that cannot be removed now, and why */
function collection({ id, one, all, has, fixed = new Set(), why = '', add, remove }) {
  const missing = all.filter((x) => !has.has(x.id)), own = all.filter((x) => has.has(x.id));
  const loose = own.filter((x) => !fixed.has(x.id)), name = (list, v) => list.find((x) => x.id === v).name;
  const none = missing.length ? undefined : 'You have them all.';
  return [
    { id: `${id}-get`, kind: 'choice', name: `Get ${one}`, text: `${number(own.length)} of ${number(all.length)} are yours.`, value: null, choices: missing, off: none,
      set: (v) => { add(v); return `${name(missing, v)} is yours.`; } },
    { id: `${id}-all`, kind: 'button', name: 'Get them all', text: `${number(missing.length)} are missing.`, label: 'Get all', off: none, ask: `Get ${number(missing.length)} at once?`,
      set: () => { missing.forEach((x) => add(x.id)); return `${number(missing.length)} more are yours.`; } },
    { id: `${id}-remove`, kind: 'choice', name: `Remove ${one}`, text: why, value: null, choices: loose, off: loose.length ? undefined : 'Nothing to remove.',
      set: (v) => { remove(v); return `${name(loose, v)} is gone.`; } },
  ];
}

// ---- backups ------------------------------------------------------------------------------------------------------------------

// What the client already holds of this server: an older copy of these would give its data the number of other data
const SESSION = ['sessionRevision', 'sessionRealMs', 'sessionPet', 'clockOffset', 'storySig', 'storyRev', 'hscListSig', 'hscListRev', 'apFreeSig', 'apFreeRev', 'jpVoiceSig', 'jpVoiceRev', 'pvpWeekSig', 'pvpWeekRev', 'installSig', 'installRev'];
function restore(ctx, saved) {
  const { player } = ctx, session = Object.fromEntries(SESSION.filter((k) => k in player).map((k) => [k, player[k]]));
  if (player.backToTitle) backups.write(ctx.dir, player, ctx.now()); // change() has already kept a save that was not edited yet
  replace(player, { ...saved, ...session });
}

// not a date: the server does not know the time zone of the phone
function ago(ms) {
  const [n, unit] = ms < 3600000 ? [ms / 60000, 'minute'] : ms < 86400000 ? [ms / 3600000, 'hour'] : [ms / 86400000, 'day'];
  return n < 1 ? 'Just now' : `${Math.floor(n)} ${unit}${n < 2 ? '' : 's'} ago`;
}
const backupArea = (ctx) => ({
  id: 'backups', name: 'Backups', ic: 'later',
  about: () => { const n = backups.list(ctx.dir).length; return n ? `Go back to your save as it was: ${n} kept` : 'None yet: one is made before your first change'; },
  page: (item) => (item ? null : {
    title: 'Backups', ic: 'later', note: `Made before your first change of each visit. The newest ${backups.KEEP} are kept.`,
    sections: [{ id: 'backups', ic: 'later', title: 'Your save as it was',
      note: backups.list(ctx.dir).length ? '' : 'None yet.',
      fields: backups.list(ctx.dir).map((id) => {
        const saved = backups.read(ctx.dir, id); // now: the copy made before a restore can be the one that pushes this file out
        return { id: `b${id}`, kind: 'button', name: ago(ctx.now() - id), text: ctx.summary(saved), label: 'Restore',
          ask: 'Go back to this save? What you did after it is undone. The save as it is now becomes a backup too.',
          set: () => { restore(ctx, saved); return 'The backup is your save again.'; } };
      }) }],
  }),
});

// ---- pages --------------------------------------------------------------------------------------------------------------------

const CSS = `${BASE_CSS}${CARD_CSS}${BAR_CSS}`
  + '#page .chd h1{flex:0 1 auto!important;white-space:normal}' // the names of some events are long; phone-css.js keeps a heading on one line
  + '.op{display:flex;align-items:center;gap:6px 12px;padding:8px 0;border-top:1px solid #1d5878;color:#fff;text-decoration:none}.op:first-child{border-top:0}'
  + '.op .pic{flex:none;width:44px;height:44px;object-fit:contain}.ot{flex:1 1 200px;min-width:0;line-height:1.35}.ot b{display:block;font-size:16px}.ot small{color:#b9cfdc;font-size:14px}'
  + '.vb{flex:none;min-width:88px;max-width:46%;min-height:40px;padding:6px 14px;border:1px solid #5d8aa6;border-radius:10px;background:#083048;color:#ffcd4a;font:bold 16px/1.25 sans-serif;text-align:right;cursor:pointer}'
  + '.vb.act{border-color:#ffb98a;background:linear-gradient(#f08a3a,#d4541c);color:#fff;text-align:center}.vb[disabled]{opacity:.45;cursor:default}'
  + 'a.op:after{content:"";flex:none;border-style:solid;border-width:7px 0 7px 11px;border-color:transparent transparent transparent #ffcd4a}a.op .val{color:#ffcd4a;font-weight:bold}'
  + '.seg{flex:none;display:flex;flex-wrap:wrap;border:1px solid #5d8aa6;border-radius:10px;overflow:hidden}'
  + '.seg button{min-width:44px;min-height:40px;padding:6px 10px;border:0;border-left:1px solid #2f6f93;background:#083048;color:#d9e6ee;font:bold 15px sans-serif;cursor:pointer}.seg button:first-child{border-left:0}'
  + '.seg button[aria-checked=true]{background:#007f91;color:#fff;box-shadow:inset 0 0 0 2px #7beaf7}'
  + 'button:focus{outline:3px solid #ffcd4a;outline-offset:-3px}'
  // the window over the page: a number, a text, a question or a long list (save-editor-client.js)
  + 'body.busy #page,body.busy .win{opacity:.6;pointer-events:none}'
  + '.win{display:none;position:fixed;top:8px;bottom:8px;left:8px;right:8px;max-width:620px;margin:0 auto;z-index:8;box-sizing:border-box;flex-direction:column;background:#0b3d5c;border:2px solid #39a7cf;border-radius:10px;padding:10px 14px;box-shadow:0 6px 18px rgba(0,0,0,.6)}'
  + '.win.on{display:flex}.win.low{bottom:auto;max-height:calc(100% - 16px);overflow:auto}.win h2{color:#fff;font-size:19px;margin:0 0 2px}.win h2:before{content:none}.win p{margin:0 0 8px;color:#d9e6ee;font-size:15px;line-height:1.4}'
  + '.win .acts{display:flex;justify-content:flex-end;gap:10px;margin-top:10px}.win .acts .vb{max-width:none;text-align:center;color:#fff}'
  + '.win .in{width:100%;box-sizing:border-box;padding:8px 12px;border:2px solid #7beaf7;border-radius:10px;background:#04263b;color:#ffcd4a;font:bold 24px sans-serif}'
  + '.npad{display:flex;gap:14px}.npad>div{flex:1 1 0;min-width:0}.keys{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}.keys button{min-height:44px;border:1px solid #5d8aa6;border-radius:8px;background:#083048;color:#fff;font:bold 19px sans-serif;cursor:pointer}.keys button:active{background:#00a6bb}'
  + '.found{flex:1 1 auto;min-height:0;overflow:auto;margin-top:8px}.found .op{width:100%;box-sizing:border-box;border:0;border-top:1px solid #1d5878;background:none;font:inherit;text-align:left;cursor:pointer;padding:6px 4px}.found .op.on{background:#0d5f86}'
  + '.inpage .found{overflow:visible}.more{color:#b9cfdc;text-align:center;padding:10px}'
  + '.bdg{flex:none;width:44px;text-align:center;font-weight:bold;font-size:17px;color:#d9e6ee}.bdg.p{color:#ff6b8a}.bdg.g{color:#6be05a}.bdg.m{color:#7ab4ff}';

const pic = (img) => (img ? `<img class="pic" src="${esc(img)}" alt="" loading="lazy">` : '');
const words = (name, text) => `<div class="ot"><b>${esc(name)}</b>${text ? `<small>${esc(text)}</small>` : ''}</div>`;
const chosen = (f) => f.choices.find((c) => c.id === f.value);
/** few and short choices are all shown, the others open a window */
const inRow = (f) => f.value !== null && f.choices.length <= 6 && f.choices.every((c) => !c.img && !c.text && letters(c.name) <= 9);

const CONTROL = {
  number: (f) => ['', f.value === null ? 'Set' : f.plain ? String(f.value) : number(f.value)],
  text: (f) => ['', f.value || 'None'],
  choice: (f) => ['', chosen(f)?.name || 'Choose'],
  button: (f) => [' act', f.label],
};
function fieldRow(f) {
  const off = f.off ? ' disabled' : '';
  if (f.kind === 'choice' && inRow(f)) {
    return `<div class="op">${pic(f.img)}${words(f.name, f.off || f.text)}<div class="seg" role="radiogroup" aria-label="${esc(f.name)}">${f.choices.map((c, i) =>
      `<button type="button" role="radio" data-f="${esc(f.id)}" data-i="${i}" aria-checked="${c.id === f.value}"${off}>${esc(c.name)}</button>`).join('')}</div></div>`;
  }
  const [cls, text] = CONTROL[f.kind](f);
  return `<div class="op">${pic(f.img)}${words(f.name, f.off || f.text)}<button type="button" class="vb${cls}" data-f="${esc(f.id)}" aria-label="${esc(`${f.name}: ${text}`)}"${off}>${esc(text)}</button></div>`;
}
const linkRow = (l) => `<a class="op" href="${ROOT}/${esc(l.to)}">${pic(l.img)}${words(l.name, l.text)}${l.value === undefined ? '' : `<span class="val">${esc(l.value)}</span>`}</a>`;

/** what the page's script needs of a field or a list */
function packed(page) {
  const items = (list) => list.map((c) => [c.id, c.name, c.text || '', c.img || '', c.tag || '', c.badge || '', c.tone || '']);
  const fields = Object.fromEntries(fieldsOf(page).filter((f) => !f.off).map((f) => [f.id, { kind: f.kind, name: f.name, value: f.value, min: f.min, max: f.max, step: f.step,
    orZero: f.orZero, plain: f.plain, ask: f.ask, label: f.label, find: f.find, tags: f.tags, items: f.choices && items(f.choices) }]));
  const lists = Object.fromEntries(page.sections.filter((s) => s.list).map((s) => [s.id, { find: s.list.find, tags: s.list.tags, to: `${ROOT}/${s.list.to}`, items: items(s.list.items) }]));
  return JSON.stringify({ fields, lists }).replace(/</g, '\\u003c');
}

/** the part of a page that a change draws again */
function body(page) {
  return catalogHead({ title: page.title, ic: page.ic }) + (page.note ? `<p class="n">${esc(page.note)}</p>` : '')
    + page.sections.map((s) => card(s.id, s.ic, s.title, (s.note ? `<p class="n">${esc(s.note)}</p>` : '') + (s.fields || []).map(fieldRow).join('') + (s.links || []).map(linkRow).join('')
      + (s.list ? `<div class="inpage" data-list="${esc(s.id)}"></div>` : ''))).join('')
    + `<script type="application/json" id="data">${packed(page)}</script>`;
}
function html(page, back) {
  return PAGE_HEAD(page.title, CSS) + `<body class="hb"><div id="page">${body(page)}</div><div class="win" id="win" role="dialog" aria-modal="true" aria-labelledby="wname"></div>`
    + `<div id="said" class="pinmsg" role="status"></div>${backBar(back)}<script>(${client})()</script></body></html>`;
}

function hub(ctx, areas) {
  return { title: 'Save editor', ic: 'mog',
    note: ctx.player.backToTitle ? 'Saved. Close this window: the game goes back to the title and loads your changes.'
      : 'Each value keeps to the rules of the game. A backup is made before your first change.',
    sections: [{ id: 'areas', ic: 'avatar', title: ctx.summary(ctx.player), links: areas.map((a) => ({ to: a.id, name: a.name, text: a.about() })) }] };
}

/** GET a page, POST { field, value } to its address. req: { method, url, json: is the body declared as JSON, body } -> { code, type, text } */
function handle(req, ctx, makeAreas) {
  const HTML = 'text/html; charset=utf-8', json = (code, o) => ({ code, type: 'application/json', text: JSON.stringify(o) });
  const areas = [...makeAreas.flatMap((make) => make(ctx)), backupArea(ctx)];
  const [, id = '', item = ''] = new RegExp(`^${ROOT}(?:/([a-z]+)(?:/([\\w-]+))?)?$`).exec(req.url.split('?')[0]) || [null, '-'];
  const find = () => (id ? areas.find((a) => a.id === id)?.page(item) : hub(ctx, areas));
  const page = find();
  if (!page) return { code: 404, type: HTML, text: 'not found' };
  if (req.method !== 'POST') return { code: 200, type: HTML, text: html(page, item ? `${ROOT}/${page.back ?? id}` : id ? ROOT : '/web/notices') };
  // another site open on this device can send a form here, but not JSON
  if (!req.json) return json(415, { ok: false, why: 'JSON only' });
  try {
    const said = change(ctx, page, req.body?.field, req.body?.value);
    console.log(`[save editor] ${id}/${item} ${req.body.field}: ${said}`);
    const next = find();
    return json(200, { ok: true, said, page: next ? body(next) : null });
  } catch (e) {
    if (e instanceof Refused) return json(400, { ok: false, why: e.message });
    console.log(`[save editor] ${id}/${item} ${req.body?.field}: ${e.stack}`);
    return json(500, { ok: false, why: 'Something went wrong. Nothing was changed.' });
  }
}

module.exports = { ROOT, Refused, roomForRewards, handle, collection, number };
