// Last week's Lux (weekly-results.js): who gained the most, which Union did, and the page about it. Run with node server/test-weekly-results.js.
'use strict';
const assert = require('assert');
const weekly = require('./weekly-results');

let failed = 0;
const run = (name, fn) => { try { fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); } };

// twelve companions, one Union after the other, and what each of them gained
const companions = Array.from({ length: 12 }, (_, k) => ({ index: k + 1, name: `Companion ${k + 1}`, unionId: 1 + (k % 5) }));
const GAINED = [900, 800, 700, 600, 500, 400, 300, 200, 100, 90, 80, 70];
/** the week of a player of Vulpes (4) who gained `own` */
const week = (own) => weekly.results({ week: 700, lux: GAINED, own, union: 4 }, companions);
const place = ({ players }) => 1 + players.findIndex((p) => !p.who);

run('players_by_what_they_gained', () => {
  const { players } = week(450);
  assert.deepStrictEqual(players.map((p) => p.lux), [900, 800, 700, 600, 500, 450, 400, 300, 200, 100, 90, 80, 70]);
  assert.deepStrictEqual(players[5], { who: null, unionId: 4, lux: 450 });
  assert.deepStrictEqual(players[0], { who: companions[0], unionId: 1, lux: 900 });
  assert.strictEqual(place(week(0)), 13);
});

run('unions_by_what_their_players_gained', () => {
  assert.deepStrictEqual(week(0).unions.map((u) => [u.name, u.lux, u.players]),
    [['Ursus', 1380, 3], ['Anguis', 1170, 3], ['Unicornis', 900, 2], ['Vulpes', 700, 3], ['Leopardus', 590, 2]]);
});

run('you_and_your_union_win_a_tie', () => {
  assert.deepStrictEqual([499, 500, 900].map((own) => place(week(own))), [6, 5, 1]);
  assert.deepStrictEqual([679, 680].map((own) => week(own).unions[0].name), ['Ursus', 'Vulpes']); // Ursus has 1380, the others of Vulpes 700
});

run('the_row_in_notices', () => {
  assert.strictEqual(weekly.summary(week(0)), 'Your Union came 4th. You were 13th of 13 by Lux gained.');
  assert.strictEqual(weekly.summary(week(850)), 'Your Union won! You were 2nd of 13 by Lux gained.');
});

/** the rows of the page as the player reads them: [Unions, players] */
const shown = (own, more = {}) => {
  const html = weekly.resultsPage(week(own), { name: 'Me', partyPlace: 0, cardOf: () => null, ...more });
  const text = (s) => s.replace(/<[^>]+>/g, '|').split('|').map((x) => x.trim()).filter(Boolean).join(' ');
  return html.split('<details').slice(1).map((part) => [...part.matchAll(/<div class="wk[^"]*"[^>]*>(.*?)<\/div>/g)].map((m) => text(m[1])));
};

run('the_page_lists_unions_and_the_top_ten', () => {
  const [unions, players] = shown(450);
  assert.deepStrictEqual(unions, ['1 Ursus 3 players 1,380', '2 Anguis 3 players 1,170', '3 Vulpes your Union 3 players 1,150', '4 Unicornis 2 players 900',
    '5 Leopardus 2 players 590']);
  assert.strictEqual(players.length, 10);
  assert.deepStrictEqual(players.slice(4, 7), ['5 C Companion 5 Leopardus 500', '6 M Me you Vulpes 450', '7 C Companion 6 Ursus 400']);
});

run('outside_the_top_ten_you_come_last', () => {
  const [, players] = shown(75);
  assert.strictEqual(players.length, 11);
  assert.deepStrictEqual(players.slice(9), ['10 C Companion 10 Leopardus 90', '12 M Me you Vulpes 75']);
});

run('names_pictures_and_the_party', () => {
  const page = (more) => weekly.resultsPage(week(0), { name: 'Me', partyPlace: 0, cardOf: () => null, ...more });
  const odd = page({ name: '<b>"Me"' });
  assert.ok(odd.includes('&lt;b&gt;&quot;Me&quot;') && odd.includes('>&lt;</span>'), 'a name is text, and so is its first letter');
  const seen = [], html = page({ cardOf: (who) => { seen.push(who); return who === companions[1] ? '/web/avatar/img/v1/7.png' : null; } });
  assert.strictEqual(html.split('src="/web/avatar/img/v1/7.png"').length, 2);
  assert.ok(seen.includes(null), 'the player has a picture too');
  const colour = (name) => html.split(`<b>${name}`)[0].match(/.*(#\w{6})/s)[1]; // of the picture before the name
  assert.deepStrictEqual([colour('Companion 4'), colour('Companion 5')].map((c) => c === colour('Me')), [true, false], 'the colour of the Union, Vulpes');
  assert.ok(page({ partyPlace: 2 }).includes('Your party came 2nd of 3.'));
  assert.ok(!page({}).includes('Your party'), 'nothing about a party you did not have');
});

console.log(failed ? `${failed} FAILED` : 'test-weekly-results: OK');
process.exitCode = failed ? 1 : 0;
