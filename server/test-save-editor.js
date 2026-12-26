#!/usr/bin/env node
// The save editor's own part (save-editor.js, save-backups.js): what it accepts, all or nothing, the backups and the way back to the
// title. The rules of each area are in its test (test-save-edit-*.js).
//   node server/test-save-editor.js [master_data]
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khux-test-save-editor-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
process.env.KHUX_MASTER_DIR = path.resolve(process.argv[2] || process.env.KHUX_MASTER_DIR || path.join(__dirname, 'master_data'));
process.env.KHUX_SAVE = path.join(dir, 'player.json');
const { _test: t } = require('./server');
const { handle, Refused } = require('./save-editor');
const { player } = t;
const log = console.log;
const run = (name, fn) => { console.log = () => {}; try { reset(); fn(); } finally { console.log = log; } console.log(`ok ${name}`); };

let clock = 1798200000000;
const ctx = () => ({ ...t.saveEditorCtx(), now: () => clock });
const saved = () => JSON.parse(fs.readFileSync(process.env.KHUX_SAVE, 'utf8'));
const backups = () => fs.readdirSync(dir).filter((n) => n.startsWith('backup-')).sort();
const file = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
function reset() {
  for (const n of fs.readdirSync(dir)) fs.rmSync(path.join(dir, n));
  for (const k of Object.keys(player)) delete player[k];
  Object.assign(player, { name: 'Test', created: true, lux: 0, freeStone: 100, comment: 'Hi', medals: [], sessionRevision: 500, apFreeRev: 2 });
  t.saveEditorCtx().savePlayer();
}

// an area with a field of each kind
const DEMO = (c) => ({ id: 'demo', name: 'Demo', ic: 'mog', about: () => 'All kinds', page: (item) => (item ? null : { title: 'Demo', ic: 'mog', sections: [{ id: 'all', ic: 'mog', title: 'All', fields: [
  { id: 'stones', kind: 'number', name: 'Jewels', value: c.player.freeStone, min: 0, max: 1000, step: 10, set: (v) => { c.player.freeStone = v; return `${v} Jewels.`; } },
  { id: 'side', kind: 'choice', name: 'Side', value: 1, choices: [{ id: 1, name: 'Light' }, { id: 2, name: 'Dark' }], set: (v) => { c.player.side = v; return 'Done.'; } },
  { id: 'comment', kind: 'text', name: 'Comment', value: c.player.comment, max: 5, min: 1, set: (v) => { c.player.comment = v; return 'Done.'; } },
  { id: 'wipe', kind: 'button', name: 'Wipe', label: 'Wipe', set: () => { delete c.player.comment; return 'Done.'; } },
  { id: 'locked', kind: 'button', name: 'Locked', label: 'Go', off: 'Not today.', set: () => { throw new Error('reached'); } },
  { id: 'rule', kind: 'button', name: 'Rule', label: 'Go', set: () => { c.player.freeStone = 1; throw new Refused('One more star is needed.'); } },
  { id: 'bug', kind: 'button', name: 'Bug', label: 'Go', set: () => { c.player.medals.push({}); return c.player.nothing.here; } },
] }] }) });
function call(method, url, body, headers) {
  const out = handle({ method, url, json: true, body, ...headers }, ctx(), [DEMO]);
  return { ...out, json: out.type === 'application/json' ? JSON.parse(out.text) : null };
}
const edit = (field, value, url = '/web/save/demo') => call('POST', url, { field, value });

run('a_change_is_saved_and_the_page_comes_back_drawn_again', () => {
  const { code, json } = edit('stones', 250);
  assert.deepStrictEqual([code, json.ok, json.said], [200, true, '250 Jewels.']);
  assert.ok(json.page.includes('>250</button>'));
  assert.strictEqual(saved().freeStone, 250);
  assert.strictEqual(edit('comment', 'Héy 5').code, 200); // letters, not bytes
  assert.deepStrictEqual([edit('side', 2).code, edit('wipe', true).code], [200, 200]);
  assert.deepStrictEqual([saved().side, saved().comment], [2, undefined]);
});

run('what_a_field_does_not_accept_changes_nothing', () => {
  const before = JSON.stringify(player);
  const bad = { stones: [-10, 1010, 15, 1.5, '20', NaN, null, undefined, Infinity], side: [3, '1', null], comment: ['', '   ', 'Too long', 5, 'a\nb'], wipe: [false, 1, undefined],
    locked: [true], unknown: [1], __proto__x: [1], constructor: [1] };
  for (const [field, values] of Object.entries(bad)) for (const v of values) assert.strictEqual(edit(field, v).code, 400, `${field} = ${v}`);
  assert.strictEqual(edit('locked', true).json.why, 'Not today.');
  for (const body of [undefined, null, 'x', []]) assert.strictEqual(call('POST', '/web/save/demo', body).code, 400);
  assert.strictEqual(JSON.stringify(player), before);
  assert.deepStrictEqual(backups(), []);
});

run('an_edit_that_fails_halfway_is_taken_back', () => {
  const rule = edit('rule', true), bug = edit('bug', true);
  assert.deepStrictEqual([rule.code, rule.json.why], [400, 'One more star is needed.']);
  assert.deepStrictEqual([bug.code, bug.json.why], [500, 'Something went wrong. Nothing was changed.']);
  assert.deepStrictEqual([player.freeStone, player.medals, player.backToTitle], [100, [], undefined]);
  assert.strictEqual(saved().freeStone, 100);
});

run('only_a_page_of_this_server_can_change_the_save', () => {
  assert.strictEqual(call('POST', '/web/save/demo', { field: 'stones', value: 0 }, { json: false }).code, 415);
  assert.strictEqual(player.freeStone, 100);
  assert.deepStrictEqual(['/web/save/none', '/web/save/demo/1', '/web/save/demo/../demo', '/web/savedemo', '/web/save/DEMO'].map((u) => call('GET', u).code), [404, 404, 404, 404, 404]);
});

run('the_game_goes_back_to_the_title_once', () => {
  const dat = () => { let out; t.respondTutorialStatus({ writeHead() {}, end(b) { out = JSON.parse(b); } }); return out.ret.versionDat; };
  const rev = dat();
  edit('stones', 0);
  assert.strictEqual(dat(), rev + 1);
  assert.strictEqual(saved().backToTitle, true);
  t.startSession();
  assert.strictEqual(dat(), t.sessionRevision());
});

run('one_backup_for_each_visit', () => {
  edit('stones', 200); edit('stones', 300);
  assert.strictEqual(backups().length, 1);
  assert.strictEqual(file(backups()[0]).freeStone, 100);
  t.startSession(); // the next login
  edit('stones', 400); // the clock has not moved: never the same name
  assert.deepStrictEqual(backups().map((n) => file(n).freeStone), [100, 300]);
});

run('a_backup_comes_back_and_the_save_it_replaces_is_kept', () => {
  edit('stones', 200);
  t.startSession();
  player.sessionRevision = 700; player.apFreeRev = 5; player.installRev = 3;
  clock += 7200000;
  const [id] = backups().map((n) => /\d+/.exec(n)[0]);
  const page = call('GET', '/web/save/backups').text, given = t.userMedalList().length; // those of every new player
  assert.ok(page.includes('2 hours ago') && page.includes(`Level 1, 100 Jewels, ${given} Medals`));
  const same = player;
  assert.strictEqual(edit(`b${id}`, true, '/web/save/backups').code, 200);
  assert.strictEqual(t.player, same);
  assert.strictEqual(player.freeStone, 100);
  assert.deepStrictEqual([player.sessionRevision, player.apFreeRev, player.installRev], [700, 5, 3]); // what the client holds of this server
  assert.strictEqual(player.backToTitle, true);
  assert.deepStrictEqual(backups().map((n) => file(n).freeStone), [100, 200]);
  edit('stones', 900); // still the same visit: the save it replaces was edited after its backup
  edit(`b${id}`, true, '/web/save/backups');
  assert.deepStrictEqual(backups().map((n) => file(n).freeStone), [100, 200, 900]);
});

run('used_up_medals_are_not_counted', () => {
  const given = t.userMedalList().length, title = () => /(\d+) Medals<\/h2>/.exec(call('GET', '/web/save').text)[1];
  player.medals = [{ userMedalId: 101, medalId: 21034 }, { userMedalId: 102, medalId: 21034 }];
  assert.strictEqual(Number(title()), given + 2);
  player.medalState = { 101: { removed: true } };
  assert.strictEqual(Number(title()), given + 1);
});
// the copy made before the restore is one too many, and the oldest goes: the one the player asked for
run('the_oldest_of_ten_backups_comes_back', () => {
  for (let i = 0; i < 10; i++) { t.startSession(); edit('stones', i * 10); }
  t.startSession();
  const [oldest] = backups();
  assert.deepStrictEqual([backups().length, file(oldest).freeStone, player.freeStone], [10, 100, 90]);
  const { code, json } = edit(`b${/\d+/.exec(oldest)[0]}`, true, '/web/save/backups');
  assert.deepStrictEqual([code, json.said, player.freeStone], [200, 'The backup is your save again.', 100]);
  assert.strictEqual(file(backups().at(-1)).freeStone, 90);
});

// the launcher: SaveStore.delete removes the files of the folder one by one (a folder in it = «cannot delete»), and reads a save by lines
run('backups_are_ten_files_the_launcher_can_delete_and_read', () => {
  for (let i = 0; i < 12; i++) { t.startSession(); edit('stones', i * 10); }
  assert.strictEqual(backups().length, 10);
  assert.ok(fs.readdirSync(dir, { withFileTypes: true }).every((f) => f.isFile()));
  assert.ok(fs.readFileSync(path.join(dir, backups()[9]), 'utf8').split('\n').includes(' "freeStone": 100,'));
});

run('the_notices_open_it_in_the_game_only', () => {
  const { noticesPage } = require('./routes-info-album');
  assert.deepStrictEqual(['/web/save', '/web/save/medals/12', '/web/savedemo'].map((u) => t.route(u) === 'saveweb'), [true, true, false]);
  assert.strictEqual(noticesPage(Date.now()).split('href="/web/save"').length, 2);
  assert.ok(!noticesPage(Date.now(), { web: true }).includes('/web/save')); // the project site has no save
});
run('names_stay_text', () => {
  player.comment = '</script><img src=x onerror=alert(1)>"\'';
  const { text } = call('GET', '/web/save/demo');
  assert.ok(!text.includes('<img src=x') && !text.includes('</script><img'));
  assert.strictEqual(JSON.parse(/id="data">([\s\S]*?)<\/script>/.exec(text)[1]).fields.comment.value, player.comment);
});
console.log('test-save-editor: OK');
