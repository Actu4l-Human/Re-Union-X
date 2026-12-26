#!/usr/bin/env node
// The options of this server (options.js): the page, how a choice is stored in the save, and what it changes in the game.
//   node server/test-options.js [master_data]
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'khux-test-options-'));
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
process.env.KHUX_MASTER_DIR = path.resolve(process.argv[2] || process.env.KHUX_MASTER_DIR || path.join(__dirname, 'master_data'));
process.env.KHUX_SAVE = path.join(dir, 'save.json');
process.env.KHUX_PET = '1';
delete process.env.KHUX_BOTS;
const { _test: t } = require('./server');
const run = (name, fn) => { fn(); console.log(`ok ${name}`); };

function web(method, url) {
  const out = {};
  t.respondOptionsWeb({ writeHead(code) { out.code = code; }, end(body) { out.body = String(body); } }, { method, url });
  return out;
}
const choose = (id, value) => web('POST', `/web/options/${id}/${value}`);
const saved = () => JSON.parse(fs.readFileSync(process.env.KHUX_SAVE, 'utf8')).serverOptions;
// what the page shows: { option: [choices, chosen] }
function shown() {
  const groups = {};
  for (const [, id, value, on] of web('GET', '/web/options').body.matchAll(/<input type="radio" name="([a-z]+)" value="(\d)"( checked)?>/g)) {
    groups[id] ||= [[], null];
    groups[id][0].push(Number(value));
    if (on) groups[id][1] = Number(value);
  }
  return groups;
}
const DEFAULTS = { cross: [[0, 1, 2, 3, 4, 5], 1], raid: [[0, 1, 2, 3], 3], support: [[0, 1, 2, 3, 4, 5], 5],
  relief: [[0, 1], 1], party: [[0, 1], 1], ranking: [[0, 1], 1] };
const reset = () => { delete t.player.serverOptions; delete t.player.party; };

run('page_shows_every_option_with_its_default', () => {
  assert.strictEqual(web('GET', '/web/options').code, 200);
  assert.deepStrictEqual(shown(), DEFAULTS);
});

run('a_choice_is_saved_and_shown_again', () => {
  assert.deepStrictEqual([choose('cross', 4).code, choose('ranking', 0).code], [200, 200]);
  assert.deepStrictEqual(saved(), { cross: 4, ranking: 0 });
  assert.deepStrictEqual(shown(), { ...DEFAULTS, cross: [DEFAULTS.cross[0], 4], ranking: [[0, 1], 0] });
  reset();
});

run('a_bad_request_changes_nothing', () => {
  for (const url of ['cross/6', 'raid/4', 'party/2', 'cross/-1', 'cross/x', 'cross/', 'cross', 'unknown/1', 'constructor/1', '__proto__/1', 'cross/1/1']) {
    const { code, body } = web('POST', `/web/options/${url}`);
    assert.deepStrictEqual([code, JSON.parse(body).ok], [400, false], url);
  }
  assert.strictEqual(t.player.serverOptions, undefined);
  assert.strictEqual(web('GET', '/web/options/cross/3').code, 404);
});

// the page's own script, with requests that are answered by hand
run('the_page_shows_what_the_server_saved', () => {
  const html = web('GET', '/web/options').body, on = {}, sent = [];
  const radios = [...html.matchAll(/<input type="radio" name="([a-z]+)" value="(\d)"( checked)?>/g)].map(([, name, value, checked]) => {
    const el = { name, value, parentNode: { parentNode: { getAttribute: () => '' } }, get checked() { return on[name] === el; }, set checked(v) { if (v) on[name] = el; } };
    el.checked = Boolean(checked);
    return el;
  });
  require('vm').runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(html)[1], {
    document: { getElementById: () => ({ style: {}, appendChild() {} }), querySelectorAll: () => radios, createElement: () => ({}) },
    XMLHttpRequest: function () { this.open = (method, url) => { this.url = url; }; this.send = () => sent.push(this); }, setTimeout() {}, clearTimeout() {},
  });
  const tap = (value) => { const el = radios.find((r) => r.name === 'cross' && r.value === String(value)); el.checked = true; el.onchange(); return sent[sent.length - 1]; };
  const answer = (x, status) => { x.status = status; if (status) x.onload(); else x.onerror(); return Number(on.cross.value); };
  const first = tap(3), second = tap(5);
  assert.deepStrictEqual([first.url, second.url], ['/web/options/cross/3', '/web/options/cross/5']);
  assert.strictEqual(answer(second, 0), 1); // not saved: back to the one before
  assert.strictEqual(answer(first, 200), 3); // saved after all
  assert.strictEqual(answer(tap(2), 500), 3);
  assert.strictEqual(answer(tap(2), 200), 2);
});
run('a_damaged_save_falls_back_to_the_defaults', () => {
  for (const bad of [{ cross: 9, raid: -1, support: '5', relief: null, party: 0.5, ranking: true }, 'x', null, []]) {
    t.player.serverOptions = bad;
    assert.deepStrictEqual(shown(), DEFAULTS);
  }
  reset();
  t.player.serverOptions = 'x';
  assert.strictEqual(choose('cross', 2).code, 200);
  assert.deepStrictEqual(saved(), { cross: 2 });
  reset();
});

run('the_number_of_union_cross_companions', () => {
  const names = () => t.crossCompanions().map((c) => c.name);
  assert.strictEqual(names().length, 1);
  let before = [];
  for (let n = 0; n <= 5; n++) {
    choose('cross', n);
    assert.strictEqual(new Set(names()).size, n);
    assert.deepStrictEqual(names().slice(0, -1), before, 'one more joins those already there');
    before = names();
  }
  const [, second, third] = t.botProfiles();
  t.player.party = { members: [second.index, third.index] };
  assert.deepStrictEqual(names().slice(0, 2), [second.name, third.name]); // the party comes first
  assert.strictEqual(new Set(names()).size, 5);
  for (const c of t.crossCompanions()) assert.ok(c.userId > 200000 && Array.isArray(c.look.accessoriesPartsIds));
  reset();
});

run('the_number_of_supporters_and_raid_helpers', () => {
  assert.deepStrictEqual([t.supportBots().length, t.raidHelpers().length], [5, 3]);
  choose('support', 2); choose('raid', 1);
  assert.deepStrictEqual([t.supportBots().length, t.raidHelpers().length], [2, 1]);
  choose('support', 0); choose('raid', 0);
  assert.deepStrictEqual([t.supportBots().length, t.raidHelpers().length], [0, 0]);
  assert.ok(t.reliefHost(), 'the other raid option does not depend on the number of helpers');
  choose('relief', 0);
  assert.strictEqual(t.reliefHost(), null);
  reset();
});

run('rankings_and_parties_can_be_switched_off', () => {
  const { respondPartyRanking } = require('./routes-party-ranking');
  const request = (url, body) => {
    let out;
    respondPartyRanking(t.partyDeps(), { writeHead() {}, end(b) { out = JSON.parse(b); } }, t.route(url), url, body);
    return out;
  };
  const rows = () => request('/ranking/lux').luxRanking.rankingDatas.length;
  const parties = () => request('/party/search/active').partyList.length;
  assert.deepStrictEqual([rows(), parties()], [25, 2]);
  choose('ranking', 0); choose('party', 0);
  assert.deepStrictEqual([rows(), parties()], [1, 0]);
  t.player.party = { name: 'Mine', members: [1], createDate: 1 };
  assert.strictEqual(request('/party/member/list').partyUserList.length, 1);
  assert.strictEqual(t.botReply(0), null, 'members who are switched off do not answer');
  choose('party', 1);
  assert.strictEqual(t.botReply(0).userId, 200001);
  reset();
});

run('khux_bots_wins_over_the_page', () => {
  choose('cross', 5);
  process.env.KHUX_BOTS = 'cross,raid';
  try {
    assert.deepStrictEqual(Object.keys(shown()), ['cross', 'raid']);
    assert.deepStrictEqual([t.crossCompanions().length, t.supportBots().length], [5, 0]);
    process.env.KHUX_BOTS = '0';
    assert.deepStrictEqual(shown(), {});
    assert.deepStrictEqual([t.crossCompanions().length, t.raidHelpers().length, t.reliefHost()], [0, 0, null]);
  } finally { delete process.env.KHUX_BOTS; reset(); }
});

run('the_notices_open_the_page_in_the_game_only', () => {
  const { noticesPage } = require('./routes-info-album');
  assert.strictEqual(t.route('/web/options'), 'optionsweb');
  assert.strictEqual(t.route('/web/options/cross/3'), 'optionsweb');
  assert.strictEqual(noticesPage(Date.now()).split('href="/web/options"').length, 2);
  assert.ok(!noticesPage(Date.now(), { web: true }).includes('/web/options')); // the project site has no server
});
console.log('test-options: OK');
