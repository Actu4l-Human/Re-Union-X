// Moogle Shop con l'orologio finto (I-021): node server/test-moogleshop.js
'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path');
// salvataggio temporaneo: mai server/save/
const SAVE = path.join(os.tmpdir(), `khux-test-moogleshop-${process.pid}.json`);
try { fs.unlinkSync(SAVE); } catch { /* nuovo */ }
process.env.KHUX_SAVE = SAVE;
process.env.KHUX_REVISION = '117';
delete process.env.KHUX_REAL_NOW;
delete process.env.KHUX_SERVER_TIME;
const at = (iso) => { const ms = Date.parse(iso); Date.now = () => ms; };
at('2026-10-16T15:00:00Z');
const log = console.log; const quiet = (fn) => { console.log = () => {}; try { return fn(); } finally { console.log = log; } };
const { _test: t } = quiet(() => require('./server'));
const errors = []; const check = (ok, msg) => { if (!ok) errors.push(msg); };
const call = (fn, ...a) => { let b = null; quiet(() => fn({ writeHead() {}, end(x) { b = JSON.parse(x.toString('utf8')); } }, ...a)); return b; };
call(t.respondUserCreate, { name: 'Prova', unionId: 1 });

// offerte a tempo: scadenza = lunedi' dopo, 08:00 finto (prima: endDate fissata alla generazione, «2137 days left»)
const rows = t.servedMasterRows('moogleshop', Date.now());
const timed = rows.filter((r) => r.display);
check(timed.length >= 2, `${timed.length} offerte a tempo`); // I-164: the timed rows of moogleshop_source.json (weekly)
check(timed.every((r) => r.endDate === '2020-10-19 08:00:00'), `scadenze ${timed.map((r) => r.endDate)}`);
check(rows.filter((r) => !r.display).every((r) => r.endDate === t.masterRows('moogleshop').find((x) => x.moogleshopId === r.moogleshopId).endDate),
  'righe permanenti cambiate');

// scambi: quelli delle offerte a tempo ripartono la settimana dopo, gli altri restano
const id = (timed.find((r) => r.count) || timed[0]).moogleshopId, perm = rows.find((r) => !r.display).moogleshopId;
t.moogleshopBought(); // fissa la settimana corrente (un save senza moogleshopWeek riparte da zero sulle offerte a tempo)
Object.assign(t.player.moogleshopBought, { [id]: 3, [perm]: 1 });
check(t.moogleshopBought()[id] === 3, 'scambi della settimana persi');
at('2026-10-19T09:00:00Z');
const b = t.moogleshopBought();
check(!b[id] && b[perm] === 1, `dopo il lunedi': ${JSON.stringify(b)}`);
check(t.servedMasterRows('moogleshop', Date.now()).find((r) => r.moogleshopId === id).endDate === '2020-10-26 08:00:00', 'scadenza della settimana dopo');

// I-164: a new save (no story quest past 880) sees an empty shop and cannot buy (no error popup: plain ret)
check(quiet(() => t.moogleshopListed()).length === 0, 'shop aperto prima della quest 881');
t.player.freeStone = 100000;
const before = t.player.freeStone;
const r = call(t.respondMoogleshopBuy, { moogleshopId: perm });
check(r && r.ret !== undefined && !r.userData && t.player.freeStone === before, `acquisto prima della 881: ${JSON.stringify(r).slice(0, 120)}`);

// I-164: the table is written in sortId order, the universal Trait Medal first of the Items rows (the client keeps table order)
const items = t.masterRows('moogleshop').filter((x) => x.type === 2);
check(items[0] && items[0].itemId === 9000999, `prima riga Items: ${items[0] && items[0].itemId}`);

// a 6★ Scrooge from the Shop passes its skill on for certain, like every other Scrooge: one is enough (official issue #12)
const LAST_QUEST = t.masterRows('stage').find((x) => x.id === 979).stageId;
const BASE = { userMedalId: 100001, medalId: t.masterRows('medal').find((x) => x.type === 1 && x.rare === 6).medalId, level: 1, exp: 0 };
Object.assign(t.player, { stageScores: { [LAST_QUEST]: 0 }, money: 1e7 });
const onSale = new Set(quiet(() => t.moogleshopListed()).map((x) => x.moogleshopId));
const scrooges = t.servedMasterRows('moogleshop', Date.now()).filter((x) => x.skillId && onSale.has(x.moogleshopId));
const maxLv = new Map(t.masterRows('skill').map((x) => [x.skillId, x.maxLv]));
check(scrooges.length > 0, 'no skill Medal on sale after the story');
const random = Math.random;
Math.random = () => 0.9999; // the worst luck
for (const { moogleshopId, skillId, skillLv, price } of scrooges) {
  Object.assign(t.player, { freeStone: price, medals: [{ ...BASE }], medalSkills: {} });
  const [bought] = call(t.respondMoogleshopBuy, { moogleshopId }).userMedals;
  const done = call(t.respondMedalEnhance, { baseUserMedalId: BASE.userMedalId, componentUserMedalIds: [bought.userMedalId], numbers: [1], isOverwriteSkill: 1 });
  check(skillLv === maxLv.get(skillId) && done.successOverwrite === 1,
    `skill ${skillId}: on sale at LV ${skillLv} of ${maxLv.get(skillId)}, one Medal passed it on: ${done.successOverwrite}`);
}
Math.random = random;

try { fs.unlinkSync(SAVE); } catch { /* gia' tolto */ }
if (errors.length) { console.log('FAIL\n' + errors.join('\n')); process.exit(1); }
console.log('test-moogleshop: OK');
