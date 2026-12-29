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
process.env.KHUX_AVATAR_IMG = dir; // no outfit has a card, until a test adds one
delete process.env.KHUX_BOTS;
const { _test: t } = require('./server');
const run = (name, fn) => { fn(); console.log(`ok ${name}`); };

function web(method, url) {
  const out = {};
  t.respondOptionsWeb({ writeHead(code) { out.code = code; }, end(body) { out.body = String(body); } }, { method, url });
  return out;
}
const choose = (id, value) => web('POST', `/web/options/${id}/${value}`);
const pick = (index, on = 1, list = 'crew') => choose(`${list}/${index}`, on);
const saved = () => JSON.parse(fs.readFileSync(process.env.KHUX_SAVE, 'utf8')).serverOptions;
// what the page shows: { option: [choices, chosen] }
function shown() {
  const groups = {};
  for (const [, id, value, on] of web('GET', '/web/options').body.matchAll(/<input type="radio" name="([a-z]+)" value="(\d+)"( checked)?>/g)) {
    groups[id] ||= [[], null];
    groups[id][0].push(Number(value));
    if (on) groups[id][1] = Number(value);
  }
  return groups;
}
const DEFAULTS = { cross: [[0, 1, 2, 3, 4, 5], 1], power: [[25, 50, 75, 100], 50], help: [[1, 5, 10, 20, 0], 5],
  raid: [[0, 1, 2, 3], 3], support: [[0, 1, 2, 3, 4, 5], 5],
  relief: [[0, 1], 1], party: [[0, 1], 1], chat: [[0, 1], 1], ranking: [[0, 1], 1], pace: [[0, 50, 100, 200, 400], 100] };
const reset = () => { delete t.player.serverOptions; delete t.player.party; };

run('page_shows_every_option_with_its_default', () => {
  assert.strictEqual(web('GET', '/web/options').code, 200);
  assert.deepStrictEqual(shown(), DEFAULTS);
});

run('a_choice_is_saved_and_shown_again', () => {
  assert.deepStrictEqual([choose('cross', 4).code, choose('ranking', 0).code, choose('power', 100).code, choose('help', 0).code], [200, 200, 200, 200]);
  assert.deepStrictEqual(saved(), { cross: 4, ranking: 0, power: 100, help: 0 });
  assert.deepStrictEqual(shown(), { ...DEFAULTS, cross: [DEFAULTS.cross[0], 4], power: [DEFAULTS.power[0], 100], help: [DEFAULTS.help[0], 0], ranking: [[0, 1], 0] });
  reset();
});

run('a_bad_request_changes_nothing', () => {
  for (const url of ['cross/6', 'raid/4', 'party/2', 'cross/-1', 'cross/x', 'cross/', 'cross', 'unknown/1', 'constructor/1', '__proto__/1', 'cross/1/1',
    'cross/05', 'power/30', 'power/0', 'help/7', 'crew', 'crew/3', 'crew/0/1', 'crew/25/1', 'crew/3/2', 'crew/x/1', 'crew/03/1',
    'helpers/3', 'helpers/0/1', 'lenders/25/1', 'raid/1/1']) {
    const { code, body } = web('POST', `/web/options/${url}`);
    assert.deepStrictEqual([code, JSON.parse(body).ok], [400, false], url);
  }
  assert.strictEqual(t.player.serverOptions, undefined);
  assert.strictEqual(web('GET', '/web/options/cross/3').code, 404);
});

// the page's own script, with requests that are answered by hand
run('the_page_shows_what_the_server_saved', () => {
  const html = web('GET', '/web/options').body, on = {}, sent = [];
  const radios = [...html.matchAll(/<input type="radio" name="([a-z]+)" value="(\d+)"( checked)?>/g)].map(([, name, value, checked]) => {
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
  for (const bad of [{ cross: 9, raid: -1, support: '5', relief: null, party: 0.5, ranking: true, power: 60, help: 3, crew: 'x', helpers: 3 }, 'x', null, [], { crew: { 0: 1 } }]) {
    t.player.serverOptions = bad;
    assert.deepStrictEqual(shown(), DEFAULTS);
    assert.strictEqual(t.crossCompanions().length, 1);
    assert.deepStrictEqual([chosen(), chosen('helpers'), chosen('lenders')], [[], [], []]);
  }
  const odd = [4, 4, 0, 25, '2', 2.5, null, 9, 10, 11, 12, 13];
  t.player.serverOptions = { crew: odd, helpers: odd };
  assert.deepStrictEqual([chosen(), chosen('helpers')], [[4, 9, 10, 11, 12], [4, 9, 10]]);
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

// the companions ticked on a page of all 24
function chosen(list = 'crew') {
  const all = [...web('GET', `/web/options/${list}`).body.matchAll(/<input type="checkbox" name="([a-z]+)\/(\d+)"( checked)?>/g)];
  assert.deepStrictEqual([all.length, new Set(all.map(([, name]) => name))], [24, new Set([list])]);
  return all.filter(([, , , on]) => on).map(([, , index]) => Number(index));
}

run('chosen_companions_join_first_in_the_order_chosen', () => {
  const names = () => t.crossCompanions().map((c) => c.name), all = t.botProfiles(), name = (index) => all.find((p) => p.index === index).name;
  choose('cross', 5);
  const before = names(), [a, b, c] = all.filter((p) => !before.includes(p.name)).map((p) => p.index);
  assert.deepStrictEqual([JSON.parse(pick(b).body), JSON.parse(pick(a).body), JSON.parse(pick(b).body)],
    [{ ok: true, crew: [b] }, { ok: true, crew: [b, a] }, { ok: true, crew: [b, a] }]);
  assert.deepStrictEqual(saved(), { cross: 5, crew: [b, a] });
  assert.deepStrictEqual(names(), [name(b), name(a), ...before.slice(0, 3)], 'the others stay the same and move up');
  t.player.party = { members: [a, c] };
  assert.deepStrictEqual(names().slice(0, 3), [name(b), name(a), name(c)], 'then the party');
  delete t.player.party;
  choose('cross', 1);
  assert.deepStrictEqual(names(), [name(b)], 'how many join is the other option');
  assert.deepStrictEqual(chosen().sort((x, y) => x - y), [a, b].sort((x, y) => x - y));
  pick(b, 0);
  assert.deepStrictEqual([names(), saved()], [[name(a)], { cross: 1, crew: [a] }]);
  pick(a, 0); pick(a, 0);
  assert.deepStrictEqual(saved(), { cross: 1 });
  reset();
});

run('chosen_raid_helpers_and_lenders_come_first_too', () => {
  const all = t.botProfiles(), name = (index) => all.find((p) => p.index === index).name;
  const now = { crew: () => t.crossCompanions().map((c) => c.name), helpers: () => t.raidHelpers().map((h) => h.name), lenders: () => t.supportBots().map((p) => p.name) };
  for (const [list, count] of [['helpers', 'raid'], ['lenders', 'support']]) {
    const others = Object.keys(now).filter((k) => k !== list), rest = () => others.map((k) => now[k]());
    const before = now[list](), untouched = rest(), [a, b, c] = all.filter((p) => !before.includes(p.name)).map((p) => p.index);
    assert.deepStrictEqual([JSON.parse(pick(b, 1, list).body), JSON.parse(pick(a, 1, list).body)], [{ ok: true, crew: [b] }, { ok: true, crew: [b, a] }]);
    assert.deepStrictEqual(saved(), { [list]: [b, a] });
    assert.deepStrictEqual(now[list](), [name(b), name(a), ...before].slice(0, before.length));
    assert.deepStrictEqual(rest(), untouched, 'each list counts for its own kind of help');
    t.player.party = { members: [a, c] };
    assert.deepStrictEqual(now[list]().slice(0, 3), [name(b), name(a), name(c)], 'then the party');
    delete t.player.party;
    choose(count, 1);
    assert.deepStrictEqual(now[list](), [name(b)], 'how many come is the other option');
    assert.ok(web('GET', '/web/options').body.includes(`${name(b)}, ${name(a)} first`), 'the options page says who was chosen');
    pick(b, 0, list);
    assert.deepStrictEqual([now[list](), saved()], [[name(a)], { [count]: 1, [list]: [a] }]);
    reset();
  }
});

run('the_first_chosen_helper_brings_the_second_raid_boss', () => {
  const { index, name } = t.botProfiles().find((p) => p.name !== t.reliefHost().name);
  pick(index, 1, 'helpers'); choose('raid', 0);
  assert.strictEqual(t.reliefHost().name, name);
  reset();
});

run('every_crew_card_says_what_the_companion_likes_to_do', () => {
  const { personality } = require('./bots');
  for (const list of ['crew', 'helpers', 'lenders']) {
    const page = web('GET', `/web/options/${list}`).body;
    for (const p of t.botProfiles()) {
      const row = page.split(`name="${list}/${p.index}"`)[1].split('</label>')[0], style = personality(p);
      assert.ok(row.includes(style.name) && row.includes(style.text), `${list}: ${p.name}`);
    }
  }
});

run('crew_cards_escape_personalities_and_still_work_without_one', () => {
  const { crewPage, CREWS } = require('./options'), list = CREWS.find((c) => c.id === 'crew');
  const mate = { index: 1, name: 'Jo', unionId: 1, level: 20, strength: 1, outfit: 'Blue' };
  const card = (c) => crewPage(list, {}, [c]).split('name="crew/1"')[1].split('</label>')[0];
  const styled = card({ ...mate, personality: { name: '<Guide>', text: 'Here & there' } });
  assert.ok(styled.includes('&lt;Guide&gt;') && styled.includes('Here &amp; there'));
  const plain = card(mate);
  assert.ok(plain.includes('Blue') && plain.includes('Jo') && !plain.includes('undefined'));
});

run('the_lender_page_describes_each_medal', () => {
  const page = web('GET', '/web/options/lenders').body, medals = new Map(t.masterRows('medal').map((r) => [r.medalId, r])), text = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  for (const { index, name, userMedal } of t.botProfiles()) {
    const row = page.split(`name="lenders/${index}"`)[1].split('</label>')[0], medal = medals.get(userMedal.medalId);
    for (const part of [name, `${medal.name}\u00a0${medal.rare}\u2605 LV\u00a0${userMedal.level}`, ['', 'Power', 'Speed', 'Magic'][medal.attribute], ['', 'Upright', 'Reversed'][medal.darklight]]) assert.ok(row.includes(text(part)), `${name}: ${part}`);
  }
  assert.ok(!web('GET', '/web/options/helpers').body.includes('Upright'));
});

run('the_next_room_gets_the_chosen_rules', () => {
  const rules = () => { const { crew, help } = t.crossCompany(); return [crew.length, crew[0].power, help]; };
  pick(t.botProfiles().find((p) => p.level >= t.luxRankFor(t.player.lux)).index); // with their full strength
  assert.deepStrictEqual(rules(), [1, 50, 5]);
  choose('cross', 3); choose('power', 100); choose('help', 0);
  assert.deepStrictEqual(rules(), [3, 100, 0]);
  reset();
});

run('the_pages_show_how_strong_each_companion_is', () => {
  const { lux, bots } = t.player;
  Object.assign(t.player, { lux: 1000000, bots: { seed: bots.seed } }); // so that some are above the player and some below
  const own = t.luxRankFor(t.player.lux), shown = (level) => `LV\u00a0${level} \u00b7 ${level >= own ? 100 : Math.round(100 * level / own)}%`;
  assert.ok(t.botProfiles().some((p) => p.level < own));
  for (const list of ['crew', 'helpers']) {
    const page = web('GET', `/web/options/${list}`).body;
    for (const { index, name, level } of t.botProfiles()) assert.ok(page.split(`name="${list}/${index}"`)[1].split('</label>')[0].includes(shown(level)), `${list}: ${name}, ${shown(level)}`);
  }
  assert.ok(!web('GET', '/web/options/lenders').body.includes('their strength')); // there the Medal counts
  Object.assign(t.player, { lux, bots });
});

run('without_a_card_of_the_outfit_the_picture_is_the_initial_in_the_colour_of_the_union', () => {
  const all = t.botProfiles(), letter = (pic) => pic.replace(/<[^>]+>/g, '');
  const pics = (list) => { const page = web('GET', `/web/options/${list}`).body; return all.map(({ index }) => page.split(`name="${list}/${index}"`)[1].match(/<span class="pic".*?<\/span>/)[0]); };
  for (const list of ['crew', 'helpers', 'lenders']) {
    assert.deepStrictEqual(pics(list).map(letter), all.map((p) => p.name[0]), list);
    const unions = new Map(pics(list).map((pic, k) => [pic.match(/#\w+/)[0], all[k].unionId]));
    assert.deepStrictEqual([...unions.values()].sort(), [1, 2, 3, 4, 5], `${list}: one colour for each Union`);
  }
  const worn = new Map(all.map((p) => [p.userAvatar.bodyPartsId, p.name])); // the boards that give what somebody wears
  const given = t.masterRows('sphereMasu').flatMap((r) => r.rewardId.flatMap((id, i) => (r.rewardSelect[i] === 23 && worn.has(id) ? { board: r.sphereBoardId, name: worn.get(id) } : [])));
  const { board } = given[0], names = given.filter((g) => g.board === board).map((g) => g.name);
  fs.writeFileSync(path.join(dir, 'cards.json'), JSON.stringify({ version: 3, ids: [board] }));
  const now = pics('crew'), card = (pic) => pic.includes(`<img src="/web/avatar/img/v3/${board}.png"`);
  assert.deepStrictEqual(all.map((p, k) => [p.name, card(now[k]), letter(now[k])]), all.map((p) => (names.includes(p.name) ? [p.name, true, ''] : [p.name, false, p.name[0]])));
  fs.rmSync(path.join(dir, 'cards.json'));
});

run('at_most_five_companions_are_chosen', () => {
  for (const index of [3, 9, 12, 20, 24]) assert.strictEqual(pick(index).code, 200);
  const refused = pick(7);
  assert.deepStrictEqual([refused.code, JSON.parse(refused.body).ok], [409, false]);
  assert.match(JSON.parse(refused.body).tell, /five/);
  assert.deepStrictEqual(saved(), { crew: [3, 9, 12, 20, 24] });
  assert.deepStrictEqual([pick(3, 0).code, pick(7).code, saved().crew], [200, 200, [9, 12, 20, 24, 7]]);
  reset();
  for (const index of [3, 9, 12]) assert.strictEqual(pick(index, 1, 'helpers').code, 200);
  const fourth = pick(7, 1, 'helpers');
  assert.strictEqual(fourth.code, 409);
  assert.match(JSON.parse(fourth.body).tell, /three/); // a raid has three helpers at most
  assert.deepStrictEqual(saved(), { helpers: [3, 9, 12] });
  reset();
});

run('the_page_names_every_companion', () => {
  const [first, second] = t.botProfiles();
  t.player.party = { members: [first.index] };
  const page = web('GET', '/web/options/crew').body;
  const row = (index) => page.split(`name="crew/${index}"`)[1].split('</label>')[0];
  assert.ok(row(first.index).includes(first.name) && row(first.index).includes('in your party'));
  assert.ok(row(second.index).includes(second.name) && !row(second.index).includes('in your party'));
  assert.ok(web('GET', '/web/options').body.includes('href="/web/options/crew"'));
  pick(second.index);
  assert.ok(web('GET', '/web/options').body.includes(second.name), 'the options page says who was chosen');
  reset();
});

// the page's own script: a tick that is not saved goes away again, the numbers follow the order the server saved
run('the_page_shows_the_saved_choice', () => {
  const html = web('GET', '/web/options/crew').body, sent = [], node = {};
  const boxes = [3, 9].map((index) => ({ type: 'checkbox', name: `crew/${index}`, checked: false, parentNode: { parentNode: { getAttribute: () => '' } } }));
  require('vm').runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(html)[1], {
    document: { getElementById: (id) => (node[id] ||= { style: {}, appendChild() {} }), querySelectorAll: () => boxes, createElement: () => ({}) },
    XMLHttpRequest: function () { this.open = (method, url) => { this.url = url; }; this.send = () => sent.push(this); }, setTimeout() {}, clearTimeout() {}, JSON, Number,
  });
  const tap = (box) => { box.checked = !box.checked; box.onchange(); return sent[sent.length - 1]; };
  const answer = (x, status, reply) => { x.status = status; x.responseText = JSON.stringify(reply); x.onload(); };
  const marks = () => [3, 9].map((index) => node[`no-${index}`].textContent);
  const nine = tap(boxes[1]);
  assert.strictEqual(nine.url, '/web/options/crew/9/1');
  answer(nine, 200, { ok: true, crew: [9] });
  answer(tap(boxes[0]), 200, { ok: true, crew: [9, 3] });
  assert.deepStrictEqual([marks(), boxes.map((b) => b.checked)], [[2, 1], [true, true]]);
  const out = tap(boxes[1]);
  assert.strictEqual(out.url, '/web/options/crew/9/0');
  answer(out, 200, { ok: true, crew: [3] });
  assert.deepStrictEqual(marks(), [1, '']);
  answer(tap(boxes[1]), 409, { ok: false, tell: 'five' });
  assert.deepStrictEqual([marks(), boxes[1].checked], [[1, ''], false]);
  sent.length = 0; tap(boxes[0]); sent[0].onerror();
  assert.deepStrictEqual([marks(), boxes[0].checked], [[1, ''], true]);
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
  assert.strictEqual(t.botReply('Hi', 0), null, 'members who are switched off do not answer');
  choose('party', 1);
  assert.strictEqual(t.botReply('Hi', 0).userId, 200001);
  choose('chat', 0);
  assert.strictEqual(t.botReply('Hi', 0), null);
  reset();
});

run('khux_bots_wins_over_the_page', () => {
  choose('cross', 5);
  process.env.KHUX_BOTS = 'cross,raid';
  try {
    assert.deepStrictEqual(Object.keys(shown()), ['cross', 'power', 'help', 'raid']);
    assert.deepStrictEqual([t.crossCompanions().length, t.supportBots().length], [5, 0]);
    process.env.KHUX_BOTS = 'raid';
    assert.deepStrictEqual([Object.keys(shown()), ...['crew', 'helpers', 'lenders'].map((list) => web('GET', `/web/options/${list}`).code)], [['raid'], 404, 200, 404]);
    assert.deepStrictEqual(web('GET', '/web/options').body.match(/\/web\/options\/[a-z]+(?=")/g), ['/web/options/helpers']);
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
