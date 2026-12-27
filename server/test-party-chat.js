// What the companions write in the party chat (party-chat.js). Run with node server/test-party-chat.js.
'use strict';
const assert = require('assert');
const { dayNews, moment, answer } = require('./party-chat');
const { MAX_CHARS } = require('./routes-chat');
const { TALK_STAMPS } = require('./stamp-table');

let failed = 0;
const run = (name, fn) => { try { fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.error(`FAIL ${name}: ${e.message}`); } };
const times = (n) => Array.from({ length: n }, (_, i) => i);
const ME = { name: 'Actual', lux: 1000, quest: 300 };

// A night of a party of three, led by 200003, in which nobody reaches anything special. `was` and `now` change what the second one did
const [LEADER, SECOND, THIRD] = [200003, 200006, 200009];
function night({ was, now, ...facts } = {}) {
  const quiet = { was: { lux: 500, level: 41, quest: 201 }, now: { lux: 510, level: 41, quest: 203 }, weekLux: 35, week: { raid: 0, union: 2 } };
  const crew = [LEADER, SECOND, THIRD].map((userId) => ({ userId, ...quiet }));
  Object.assign(crew[1], { was: { ...quiet.was, ...was }, now: { ...quiet.now, ...now } });
  return dayNews({ crew, me: ME, away: 1, place: 0, day: 1, told: {}, ...facts });
}
/** the news is the same on every day of the calendar: one message of `userId` that matches */
const always = (facts, userId, text) => times(12).forEach((day) => {
  const news = night({ ...facts, day });
  assert.deepStrictEqual(news.map((m) => m.userId), [userId]);
  assert.match(news[0].text, text);
});

run('now_and_then_somebody_tells_about_the_day', () => {
  const nights = times(40).map((day) => night({ day })), told = nights.flat();
  assert(nights.every((news) => news.length <= 1) && told.length > 10 && told.length < 30, `${told.length} messages in 40 days`);
  assert.deepStrictEqual(new Set(told.map((m) => m.userId)), new Set([LEADER, SECOND, THIRD]), 'everyone has a turn');
  for (const { text } of told) assert.match(text, /Quest 203\b|LV 41\b|\b35 Lux|: 0 raids, 2 Union Cross runs/, 'the numbers are theirs');
});

run('whoever_passes_you_in_lux_says_so', () => {
  always({ was: { lux: 990 }, now: { lux: 1001 } }, SECOND, /you.*Lux|Lux.*yours/);
  always({ was: { lux: 990, level: 49, quest: 298 }, now: { lux: 1001, level: 51, quest: 301 } }, SECOND, /you.*Lux|Lux.*yours/); // only the most important thing
  const silent = (was, now) => times(12).forEach((day) => night({ was, now, day }).forEach((m) => assert.doesNotMatch(m.text, /passed|yours/)));
  silent({ lux: 990 }, { lux: 1000 }); // you win a tie on the board
  silent({ lux: 1001 }, { lux: 1100 }); // ahead of you already
});

run('whoever_gets_further_than_you_in_the_story_says_so', () => {
  always({ was: { quest: 298 }, now: { quest: 301 } }, SECOND, /Quest 301\b/);
  always({ was: { quest: 300 }, now: { quest: 303 } }, SECOND, /Quest 303\b/);
});

run('neck_and_neck_it_is_worth_a_message_a_week', () => {
  const told = {}, days = (facts) => times(15).filter((day) => night({ ...facts, day, told }).some((m) => /passed|yours|Catch up|ahead/.test(m.text)));
  assert.deepStrictEqual(days({ was: { lux: 990 }, now: { lux: 1001 } }), [0, 7, 14]);
  assert.deepStrictEqual(days({ was: { quest: 298 }, now: { quest: 301 } }), [0, 7, 14], 'the story is another matter');
});

run('round_numbers_are_worth_a_message', () => {
  always({ was: { level: 49 }, now: { level: 51 } }, SECOND, /LV 50\b/);
  always({ was: { quest: 398 }, now: { quest: 401 } }, SECOND, /Quest 400\b/);
  // one of them is enough, and none beside something more important
  const both = { was: { level: 49 }, now: { level: 51 } }, crew = [LEADER, SECOND].map((userId) => ({ userId, was: { lux: 1, level: 49, quest: 1 }, now: { lux: 2, level: 51, quest: 2 }, weekLux: 1 }));
  assert.deepStrictEqual(new Set(times(12).map((day) => night({ crew, day }).map((m) => m.userId).join())), new Set([String(LEADER), String(SECOND)]));
  always({ ...both, place: 1 }, LEADER, /1st/);
});

run('the_leader_tells_how_the_week_ended', () => {
  for (const [place, text] of [[1, /1st/], [2, /2nd/], [3, /3rd/]]) always({ place }, LEADER, text);
});

run('after_a_few_days_the_leader_welcomes_you_back', () => {
  always({ away: 3 }, LEADER, /back|again/);
  times(12).forEach((day) => night({ day, away: 2 }).forEach((m) => assert.doesNotMatch(m.text, /back|again/)));
});

run('a_moment_is_worth_one_message_a_day', () => {
  const told = {}, users = [{ userId: SECOND, damage: 1234 }, { userId: THIRD, damage: 1234 }];
  const said = (kind, day, who = users) => moment(kind, who, { day, told });
  assert.match(said('help', 1).text, /1,234 HP/);
  assert.strictEqual(said('help', 1), null);
  assert.ok(said('cross', 1), 'another kind');
  assert.deepStrictEqual(new Set(times(12).map((k) => said('help', k + 2).userId)), new Set([SECOND, THIRD]), 'everyone has a turn');
  assert.strictEqual(said('help', 20, []), null);
  // somebody you pass again and again says so once a week
  const passed = (day, ...ids) => said('passed', day, ids.map((userId) => ({ userId })))?.userId;
  assert.deepStrictEqual([passed(1, SECOND), passed(1, THIRD), passed(2, SECOND), passed(2, SECOND, THIRD), passed(7, SECOND), passed(8, SECOND)],
    [SECOND, undefined, undefined, THIRD, undefined, SECOND]);
  assert.strictEqual(passed(-300, SECOND), SECOND, 'a clock that had been wrong');
});

run('who_turned_an_invitation_down_is_told_every_time', () => {
  const told = {}, said = (...names) => moment('refused', [{ userId: SECOND, names }], { day: 1, told }).text;
  assert.match(said('Jarek'), /^Jarek said no\./);
  assert.match(said('Jarek'), /^Jarek said no\./);
  assert.match(said('Jarek', 'Nyra'), /^Jarek & Nyra said no\./);
  assert.match(said('Jarek', 'Nyra', 'Ulla'), /^Jarek & 2 more said no\./);
});

run('two_messages_at_most_the_most_important_first', () => {
  const news = night({ away: 9, place: 2, was: { lux: 990, level: 49 }, now: { lux: 1001, level: 51 } });
  assert.strictEqual(news.length, 2);
  assert.match(news[0].text, /back|again/);
  assert.match(news[1].text, /2nd/);
});

const PARTY = [{ userId: LEADER, name: 'Zephyr', lux: 2000, level: 62, quest: 533, weekLux: 1234, raids: 0, joins: true, week: { raid: 0, union: 0 }, boosts: true },
  { userId: SECOND, name: 'Ulla', lux: 500, level: 41, quest: 253, weekLux: 35, raids: 12, joins: false, week: { raid: 2, union: 1 }, boosts: false }];
/** the answers to `text`, as if it were the 1st, 2nd, 3rd... message of the chat */
const asked = (text, facts = {}) => times(8).map((n) => answer({ text, n, crew: PARTY, me: ME, place: 2, bossUp: false, host: 0, stamps: TALK_STAMPS, ...facts }));
const allMatch = (answers, text, userId) => answers.forEach((a) => {
  assert.match(a.text, text);
  if (userId) assert.strictEqual(a.userId, userId);
});

run('a_name_picks_who_answers', () => {
  for (const text of ['Ulla, how are you?', 'how are you ulla', 'ULLA!']) assert(asked(text).every((a) => a.userId === SECOND), text);
  assert.deepStrictEqual(new Set(asked('how are you?').map((a) => a.userId)), new Set([LEADER, SECOND]), 'without a name they take turns');
  assert(asked('Ullage').some((a) => a.userId === LEADER), 'a name is a whole word');
});

run('answers_are_true', () => {
  allMatch(asked('Zephyr, what level are you?'), /LV 62\b/, LEADER);
  allMatch(asked('how much lux do you have, ulla?'), /LV 41\b.*ahead/, SECOND);
  allMatch(asked('Zephyr, where are you in the story?'), /Quest 533\b/, LEADER);
  allMatch(asked('which quest, Ulla?'), /Quest 253\b.*ahead/, SECOND);
  allMatch(asked('how is our party doing?'), /2nd/);
  allMatch(asked('are we winning this week?', { place: 1 }), /1st/);
  allMatch(asked('Zephyr, Union Cross?'), /room/, LEADER);
  allMatch(asked('ulla, co-op quest?'), /Options/, SECOND);
});

run('answers_about_what_they_do_for_the_party', () => {
  for (const text of ['Ulla, how are our missions?', 'any raids for the Weekly Missions, ulla?']) allMatch(asked(text), /^This week: 2 raids, 1 Union Cross run\.$/, SECOND);
  allMatch(asked('Zephyr, what about the weekly missions?'), /[Nn]othing yet/, LEADER);
  allMatch(asked('Lux Boost now, Zephyr?'), /join/, LEADER);
  allMatch(asked('Can you boost, Ulla?'), /[Nn]ot today/, SECOND);
});

run('answers_about_raids_follow_the_raid', () => {
  allMatch(asked('a raid, Ulla?'), /12 raids/, SECOND);
  allMatch(asked('a raid, Zephyr?'), /[Nn]o raid boss/, LEADER);
  allMatch(asked('a raid, Zephyr?', { bossUp: true }), /[Yy]our raid boss/, LEADER);
  allMatch(asked('any raid boss?', { bossUp: true, host: SECOND }), /[Mm]y raid boss|raid boss.*me/, SECOND);
  allMatch(asked('a raid, Zephyr?', { host: 200001 }), /raid boss is up/, LEADER);
});

run('small_talk', () => {
  allMatch(asked('Hello!'), /^(Hi|Hey|Hello)\b/);
  assert(asked('hi').some((a) => a.text.includes('Actual')));
  allMatch(asked('Thank you'), /welcome|Anytime/);
  allMatch(asked('good night'), /See you|heart/);
  allMatch(asked('Well done, Ulla!'), /Thank/, SECOND);
  allMatch(asked('Sure!'), /Great|count on/);
  allMatch(asked('hi zephyr, how is the raid?', { bossUp: true }), /[Yy]our raid boss/, LEADER); // a question counts more than a greeting
});

run('anything_else_gets_their_own_news', () => {
  for (const text of ['qwertz', '...', '\u5143\u6c17?']) allMatch(asked(text), /Quest (533|253)\b|LV (62|41)\b|(1,234|35) Lux|[Aa]sk me/);
});

run('a_sticker_gets_a_sticker', () => {
  allMatch(asked('ISTAMP:TALKS:5'), /^ISTAMP:TALKS:4$/); // «HELP!» gets «OK»
  for (const id of TALK_STAMPS) for (const { text } of asked(`ISTAMP:TALKS:${id}`)) assert(TALK_STAMPS.some((x) => text === `ISTAMP:TALKS:${x}`), text);
  for (const { text } of asked('ISTAMP:TALKS:5', { stamps: [] })) assert.doesNotMatch(text, /ISTAMP/); // the game closes on a sticker it does not know
});

run('every_message_fits_the_chat', () => {
  const most = { lux: 999999999999, level: 999, quest: 979 }, week = { raid: 7, union: 7 };
  const big = { userId: LEADER, name: 'Kestrel', ...most, weekLux: 999999999999, raids: 99999, damage: 999999999999, week };
  const seen = new Set();
  const see = (text) => { seen.add(text); assert(text.length <= MAX_CHARS && /^[\x20-\x7e]+$/.test(text), `«${text}» has ${text.length} characters`); };
  for (const day of times(60)) {
    const nights = [{}, { away: 3 }, { place: 1 }, { place: 2 }, { place: 3 }, { lux: 0 }, { quest: 900 }, { quest: 899 }, { level: 949 }];
    for (const { away = 1, place = 0, ...was } of nights) {
      const crew = [{ userId: LEADER, was: { ...most, ...was }, now: most, weekLux: big.weekLux, week }];
      for (const m of dayNews({ crew, me: { ...ME, quest: was.quest === 900 ? 950 : 979, lux: was.lux === 0 ? 1 : most.lux }, away, place, day, told: {} })) see(m.text);
    }
  }
  for (const kind of ['passed', 'help', 'host', 'hosted', 'cross', 'door', 'boost']) for (const day of times(12)) see(moment(kind, [big], { day, told: {} }).text);
  see(moment('door', [{ ...big, joins: true }], { day: 1, told: {} }).text);
  for (const day of times(12)) see(moment('joined', [big], { day, told: {} }).text);
  for (const n of [1, 2, 14]) see(moment('refused', [{ ...big, names: times(n).map(() => big.name) }], { day: 1, told: {} }).text);
  const said = ['hi', 'thanks', 'bye', 'lux', 'story', 'party', 'raid', 'union cross', 'missions', 'boost', 'how are you', 'qwertz', 'ISTAMP:TALKS:10'];
  for (const text of said) for (const n of times(12)) for (const me of [ME, { name: 'W'.repeat(30), ...most, lux: 1e13 }]) {
    for (const more of [{}, { bossUp: true }, { host: LEADER }]) for (const joins of [true, false]) {
      see(answer({ text, n, crew: [{ ...big, joins, boosts: joins, week: joins ? week : { raid: 0, union: 0 } }], me, place: 3, bossUp: false, host: 0, stamps: TALK_STAMPS, ...more }).text);
    }
  }
  assert(seen.size > 40, `only ${seen.size} different messages`);
});

if (failed) { console.log(`test-party-chat: ${failed} FAILED`); process.exit(1); }
console.log('test-party-chat: OK');
