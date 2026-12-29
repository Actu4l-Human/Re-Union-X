// Weekly replay after Story Quest 979. Only { week, done } belongs in the save.
'use strict';
const { CSS } = require('./special-pages');
const { PAGE_HEAD, backBar, pill } = require('./catalog-pages');
const { catalogHead, section, esc } = require('./detail-cards');
const { BAR_CSS } = require('./game-catalog-pages');

// An active objective to defeat enemies, a named enemy, the target or all enemies (make-story-oltre.js objectiveCodes).
const DEFEAT = new Set([3, 4, 12, 28]);
function battle(r) {
  return r?.stageKind === 1 && Number.isInteger(r.id) && r.id >= 300 && r.id < 979 && !r.onlyDrama && !r.branchType
    && Number.isInteger(r.stageId) && r.stageId > 0 && r.stageId < 100000 && typeof r.name === 'string' && r.name.trim()
    && Array.isArray(r.submissionRequire) && r.submissionRequire.some((code, i) => i < r.validSubmission && DEFEAT.has(code));
}

// week: clock.weekIndex. Space the three quests across the story and advance each by one battle per week.
function round(rows, week, saved) {
  if (!Array.isArray(rows) || !Number.isSafeInteger(week)) return null;
  const pool = [], ids = new Set(), numbers = new Set();
  for (const r of rows) {
    if (!battle(r) || ids.has(r.stageId) || numbers.has(r.id)) continue;
    ids.add(r.stageId);
    numbers.add(r.id);
    pool.push(r);
  }
  const n = pool.length;
  if (n < 3) return null;
  pool.sort((a, b) => a.id - b.id);
  const start = (week % n + n) % n;
  const quests = [0, 1, 2].map((i) => pool[(start + Math.floor(i * n / 3)) % n]);
  const done = saved?.week === week && Array.isArray(saved.done)
    ? quests.filter((q) => saved.done.includes(q.stageId)).map((q) => q.stageId) : [];
  const summary = done.length === 3 ? 'Weekly replay complete!' : `${done.length}/3 Story quests cleared`;
  return { quests, done, week, summary };
}

function record(current, stageId) {
  if (!current || current.done.includes(stageId) || !current.quests.some((q) => q.stageId === stageId)) return null;
  return { week: current.week, done: [...current.done, stageId] };
}

function page({ quests, done, summary }) {
  const title = 'Weekly replay';
  const list = quests.map((q) => {
    const status = done.includes(q.stageId) ? pill('now', '', 'Cleared') : pill('can', '', 'To do');
    return `<div class="ab"><span><b class="v">Quest ${q.id}</b> ${esc(q.name)} ${status}</span></div>`;
  }).join('');
  return PAGE_HEAD(title, CSS + BAR_CSS) + '<body class="hb">' + catalogHead({ title, ic: 'weekday' })
    + '<p>Open Story and replay these quests in any order. Clear each one without using a Skip Ticket.</p>'
    + section('quests', 'skill', esc(summary), list)
    + '<p class="n">The quests and your progress reset every Monday at 08:00 UTC.</p>'
    + backBar('/web/notices') + '</body></html>';
}

module.exports = { round, record, page };
