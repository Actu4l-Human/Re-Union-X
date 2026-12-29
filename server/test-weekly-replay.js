#!/usr/bin/env node
//   node server/test-weekly-replay.js
'use strict';
const assert = require('assert');
const { noticesPage } = require('./routes-info-album');
const run = (name, fn) => { fn(); console.log(`ok ${name}`); };

run('replay_link_only_in_game_with_progress', () => {
  const notices = [{ date: '12/01', tag: 'INFO', title: 'News', body: ['Welcome'] }];
  const replay = '1/3 <Story> & "more"';
  const html = noticesPage(0, { notices, replay });
  assert.ok(html.includes('href="/web/replay"'));
  assert.ok(html.includes('1/3 &lt;Story&gt; &amp; &quot;more&quot;'));
  assert.ok(!noticesPage(0, { notices }).includes('/web/replay'));
  assert.strictEqual(noticesPage(0, { notices, web: true, replay }), noticesPage(0, { notices, web: true }));
});

const { catalog, round: select, record, page } = require('./weekly-replay');
const round = (rows, week, saved) => select(catalog(rows), week, saved);
const battle = (id, fields) => ({ id, stageId: id * 30, stageKind: 1, name: `Battle ${id}`, mapName: 'Forest',
  onlyDrama: 0, branchType: 0, validSubmission: 2, submissionRequire: [10, 28, 0], ...fields });
const rows = [battle(410, { name: 'A <b> & "B"' }), battle(600, { submissionRequire: [12, 10, 0] }), battle(930)];
const targets = (r) => r.quests.map((q) => q.stageId);

run('rotates_playable_story_battles_independently_of_row_order', () => {
  const catalog = [...rows, battle(560), battle(720), battle(870), battle(1), battle(500, { onlyDrama: 1 }),
    battle(555, { branchType: 1 }), battle(640, { stageKind: 4 }), battle(690, { stageId: 900001 }),
    battle(780, { validSubmission: 1 }), battle(978, { onlyDrama: 1 }), battle(979), battle(980)];
  const first = targets(round(catalog, 42)), next = targets(round(catalog, 43));
  assert.deepStrictEqual(targets(round([...catalog].reverse(), 42)), first);
  assert.strictEqual(first.length, 3);
  assert.strictEqual(next.length, 3);
  assert.deepStrictEqual([...first, ...next].sort((a, b) => a - b), [12300, 16800, 18000, 21600, 26100, 27900]);
});

run('needs_three_distinct_valid_battles', () => {
  for (const list of [[], [rows[0], rows[1], null, {}, rows[0], battle(720, { stageId: 18000 }),
    battle(750, { stageId: 0 }), battle(780, { name: '' }), battle(800, { submissionRequire: null })]]) {
    assert.strictEqual(round(list, 42), null);
  }
  assert.strictEqual(record(null, 12300), null);
});

run('only_the_first_clear_counts_and_only_for_this_week', () => {
  const fresh = round(rows, 42);
  assert.match(fresh.summary, /0\/3/);
  assert.strictEqual(record(fresh, 410), null); // quest number is not a stageId
  const saved = record(fresh, 12300);
  assert.deepStrictEqual(saved, { week: 42, done: [12300] });
  assert.deepStrictEqual(fresh.done, []);
  const current = round(rows, 42, { week: 42, done: [12300, 12300, 99999] });
  assert.deepStrictEqual(current.done, [12300]);
  assert.match(current.summary, /1\/3/);
  assert.strictEqual(record(current, 12300), null);
  assert.deepStrictEqual(round(rows, 43, saved).done, []);
  assert.deepStrictEqual(round(rows, 42, { week: 42, done: '12300' }).done, []);
  const two = round(rows, 42, record(current, 18000));
  const complete = round(rows, 42, record(two, 27900));
  assert.match(complete.summary, /complete/i);
  assert.strictEqual(record(complete, 27900), null);
});

run('page_shows_the_quests_and_their_own_status', () => {
  const html = page(round(rows, 42, { week: 42, done: [12300] }));
  assert.ok(html.includes('A &lt;b&gt; &amp; &quot;B&quot;'));
  const text = html.split('</head>')[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Quest 410 .*? Cleared/);
  assert.match(text, /Quest 600 .*?Battle 600 .*?To do/);
  assert.match(text, /Quest 930 .*?Battle 930 .*?To do/);
  assert.match(text, /Monday.*08:00 UTC/);
  assert.match(text, /skip/i);
  assert.deepStrictEqual(Array.from(html.matchAll(/href="([^"]+)"/g), (m) => m[1]), ['/web/notices']);
});
