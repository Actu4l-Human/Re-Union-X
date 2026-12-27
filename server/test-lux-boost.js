// Events Part 9c: the Home Lux Boost (lux-boost.js; route GET/PUT /party/lux_up_time, action 105).
//   node server/test-lux-boost.js
'use strict';
const assert = require('assert');
const lb = require('./lux-boost');

const T = Date.parse('2026-11-23T18:00:00Z'); // Monday 10:00 a.m. PST
const H = 3600000;
const party = { name: 'P', createDate: Date.parse('2026-11-01T18:00:00Z') };

assert.strictEqual(lb.MAGNIFICATION, 500);
assert.strictEqual(lb.DURATION_MS, H);
// fresh state (old save) in a party: available
assert.deepStrictEqual(lb.status(undefined, T, party), { magnification: 0, available: true, restrictionKind: 0 });
// activation: +5% for 60 minutes, no second use the same Pacific day
const a = lb.activate(undefined, T, party);
assert.strictEqual(a.ok, true);
assert.deepStrictEqual(lb.status(a.state, T + 1000, party), { magnification: 500, available: false, restrictionKind: 0 });
assert.strictEqual(lb.factor(a.state, T + 59 * 60000), 1.05);
assert.strictEqual(lb.factor(a.state, T + H), 1, 'the hour is over');
assert.strictEqual(lb.factor(undefined, T), 1);
const again = lb.activate(a.state, T + 10 * 60000, party);
assert.strictEqual(again.ok, false, 'pressed twice: refused');
assert.strictEqual(again.state.at, T, 'the window is not extended');
// 11:30 p.m. PT: runs past midnight; the button is back after midnight, a new press restarts the hour
const late = Date.parse('2026-11-24T07:30:00Z'); // Monday 11:30 p.m. PST
const l = lb.activate({ day: '2026-11-22', at: 0 }, late, party);
const after = late + 40 * 60000; // Tuesday 12:10 a.m.
assert.deepStrictEqual(lb.status(l.state, after, party), { magnification: 500, available: true, restrictionKind: 0 }, 'new day: available, the boost still running');
const l2 = lb.activate(l.state, after, party);
assert.strictEqual(l2.ok, true);
assert.strictEqual(l2.state.at, after);
assert.strictEqual(lb.factor(l2.state, after + 50 * 60000), 1.05, 'a new press restarts the hour');
// no party: hidden, refused
assert.deepStrictEqual(lb.status(undefined, T, null), { magnification: 0, available: false, restrictionKind: 0 });
assert.strictEqual(lb.activate(undefined, T, null).ok, false);
// party created today (Pacific): not usable, the button explains (restrictionKind 1); created yesterday: usable
const today = { createDate: Date.parse('2026-11-23T09:00:00Z') }; // Monday 1:00 a.m. PST
assert.deepStrictEqual(lb.status(undefined, T, today), { magnification: 0, available: false, restrictionKind: 1 });
assert.strictEqual(lb.activate(undefined, T, today).ok, false);
const yesterday = { createDate: Date.parse('2026-11-23T07:00:00Z') }; // Sunday 11:00 p.m. PST
assert.strictEqual(lb.status(undefined, T, yesterday).available, true);
assert.strictEqual(lb.pacificDay(Date.parse('2026-11-23T07:59:00Z')), '2026-11-22');
// Everybody in the party has a Lux Boost a day, and they add up (the news of the original game of 1 September 2016)
const together = lb.activate(undefined, T, party, [3, 6, 9]).state;
assert.deepStrictEqual(lb.status(together, T, party), { magnification: 2000, available: false, restrictionKind: 0 }, 'three companions join in');
assert.deepStrictEqual([T, T + H].map((now) => lb.factor(together, now)), [1.2, 1]);
// a companion can be first: the player still has theirs, each lasts an hour, and nobody has a second one on the same day
const first = lb.join(undefined, T, [6]), later = T + 40 * 60000, both = lb.activate(first, later, party, [3, 6]).state;
assert.deepStrictEqual(lb.status(first, T, party), { magnification: 500, available: true, restrictionKind: 0 });
assert.deepStrictEqual([later, T + H, later + H].map((now) => lb.status(both, now, party).magnification), [1500, 1000, 0]);
assert.deepStrictEqual(lb.ready(both, later, [3, 6, 9]), [9]);
// over midnight: a new day, and a new one restarts their hour instead of adding to it
const night = lb.join(lb.join(undefined, late, [6]), after, [6]);
assert.deepStrictEqual([after, late + H, after + H].map((now) => lb.status(night, now, party).magnification), [500, 500, 0]);
assert.deepStrictEqual(lb.ready(lb.join(undefined, T, [6]), T - 86400000 * 3, [6]), [6], 'a clock that had been wrong');

// routes: GET / PUT /party/lux_up_time and the Lux factor of /stage/clear (server.js)
{
  const fs = require('fs'), os = require('os'), path = require('path');
  const SAVE = path.join(os.tmpdir(), `khux-test-luxboost-${process.pid}.json`);
  try { fs.unlinkSync(SAVE); } catch { /* new */ }
  process.env.KHUX_SAVE = SAVE; delete process.env.KHUX_SERVER_TIME; delete process.env.KHUX_LUXUP_SPIKE;
  const realNow = Date.now; let now = T; Date.now = () => now;
  const log = console.log; const quiet = (fn) => { console.log = () => {}; try { return fn(); } finally { console.log = log; } };
  const { _test: t } = quiet(() => require('./server'));
  const call = (fn, ...a) => { let b = null; quiet(() => fn({ writeHead() {}, end(x) { b = JSON.parse(x.toString('utf8')); } }, ...a)); return b; };
  call(t.respondUserCreate, { name: 'Prova', unionId: 1 });
  t.player.party = party;
  assert.deepStrictEqual(call(t.respondLuxUpTime, 'GET').luxUp, { magnification: 0, available: true, restrictionKind: 0 });
  assert.strictEqual(t.clearLuxFactor(0), 1);
  assert.deepStrictEqual(call(t.respondLuxUpTime, 'PUT').luxUp, { magnification: 500, available: false, restrictionKind: 0 }, 'PUT activates');
  assert.strictEqual(t.player.luxBoost.at, T);
  now = T + 5 * 60000;
  assert.deepStrictEqual(call(t.respondLuxUpTime, 'PUT').luxUp, { magnification: 500, available: false, restrictionKind: 0 }, 'second PUT: same answer');
  assert.strictEqual(t.player.luxBoost.at, T, 'not extended');
  assert.strictEqual(t.clearLuxFactor(0), 1.05, 'Lux x 1.05 inside the hour');
  now = T + H;
  assert.strictEqual(t.clearLuxFactor(0), 1);
  t.player.party = null;
  assert.deepStrictEqual(call(t.respondLuxUpTime, 'GET').luxUp, { magnification: 0, available: false, restrictionKind: 0 }, 'no party');
  Date.now = realNow;
  try { fs.unlinkSync(SAVE); } catch { /* gone */ }
}
console.log('test-lux-boost: OK');
