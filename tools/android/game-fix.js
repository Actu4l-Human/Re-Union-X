// Fixes a bug in the game's own program (libcocos2dcpp.so of WW 4.3.1, arm64), which can leave the game on its loading screen for ever.
// The thread that sends the requests looks into their queue, gives the lock of the queue back, and only then goes to sleep. A request that comes in
// between wakes nobody. Here the thread goes to sleep with that lock, and the sleep itself gives it back, so nothing can come in between.
// The whole story: docs/notes/server.md, "Loading screen that never ends".
'use strict';

/** [place in the file, instruction of the original, instruction of the fix] */
const EDITS = [
  [17781884, '9169d397', '1f2003d5'],   // the queue is empty: keep its lock
  [17781984, '3b0300b4', '3b0b00b4'],   // no request in it after all: look again, because the sleep below needs the lock
  [17782092, 'f61300f9', 'f51300f9'],   // sleep with the lock of the queue instead of one of its own
  [17782100, '6f64d397', '1f2003d5'],   // that lock is taken already
];

/** 'original', 'fixed', or 'other' for a program that is not the one above */
function state(program) {
  const has = (word) => EDITS.every((e) => program.toString('hex', e[0], e[0] + 4) === e[word]);
  return has(1) ? 'original' : has(2) ? 'fixed' : 'other';
}

/** a copy of the program with the fix */
function fix(program) {
  const fixed = Buffer.from(program);
  for (const [at, , word] of EDITS) fixed.write(word, at, 'hex');
  return fixed;
}

module.exports = { state, fix };
