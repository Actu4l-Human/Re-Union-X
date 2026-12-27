// Events Part 9c (docs/superpowers/plans/2026-11-22-events-part9c-lux-boost.md): the Home «Lux Boost» button.
// Original rules (notices 20682, 30716, 30792): +5% Lux for the party for 60 minutes, once a day, usable again after
// 12:00 a.m. PT, only in a party, not on the day of joining it. Everybody in the party has one, and they add up (news of 1 September 2016).
// Client (bench 22-11): GET /party/lux_up_time (action 105) at every Home answers luxUp {magnification (1/10000: 500 shows
// «5% Lux Boost!»), available, restrictionKind (1 = «cannot use this feature on the day you joined the party»)}; the
// button shows when available or restrictionKind 1; OK on its confirmation sends PUT /party/lux_up_time (no parameters).
// State: player.luxBoost = {day: Pacific day of the last use, at: ms of the activation, crew: [{ index, at }], the same of the companions}.
'use strict';

const MAGNIFICATION = 500;
const DURATION_MS = 3600000;
const PT_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
const pacificDay = (ms) => PT_DAY.format(new Date(ms));

const active = ({ at }, nowMs) => nowMs >= at && nowMs < at + DURATION_MS;
/** how many of the party have theirs on */
const running = (state, nowMs) => (state ? [state, ...(state.crew || [])].filter((one) => active(one, nowMs)).length : 0);
const joinedToday = (party, nowMs) => !!(party && party.createDate && pacificDay(party.createDate) === pacificDay(nowMs));

function status(state, nowMs, party) {
  const restrictionKind = joinedToday(party, nowMs) ? 1 : 0;
  const available = !!party && !restrictionKind && !(state && state.day === pacificDay(nowMs));
  return { magnification: running(state, nowMs) * MAGNIFICATION, available, restrictionKind };
}

/** those of `indexes` (companions) who still have theirs today */
function ready(state, nowMs, indexes) {
  const today = pacificDay(nowMs), used = (state?.crew || []).filter(({ at }) => pacificDay(at) === today).map(({ index }) => index);
  return indexes.filter((index) => !used.includes(index));
}
/** the state after those of `indexes` who can have used theirs */
function join(state, nowMs, indexes) {
  const now = ready(state, nowMs, indexes), today = pacificDay(nowMs);
  const others = (state?.crew || []).filter((one) => !now.includes(one.index) && (pacificDay(one.at) === today || active(one, nowMs)));
  return { ...state, crew: [...others, ...now.map((index) => ({ index, at: nowMs }))] };
}

function activate(state, nowMs, party, joining = []) {
  if (!status(state, nowMs, party).available) return { state: state || {}, ok: false };
  return { state: { ...join(state, nowMs, joining), day: pacificDay(nowMs), at: nowMs }, ok: true };
}

// Lux factor at a moment (the /stage/clear of a quest)
const factor = (state, nowMs) => 1 + (running(state, nowMs) * MAGNIFICATION) / 10000;

module.exports = { MAGNIFICATION, DURATION_MS, pacificDay, status, ready, join, activate, factor };
