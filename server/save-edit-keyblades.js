// Save editor: Keyblades. The level of an owned one, its Special Attack gauge, and new ones. There is no way to remove one: the game
// gives back at its next start every Keyblade whose quest is cleared (server.js grantMissingKeyblades).
'use strict';
const { number } = require('./save-editor');

const STARLIGHT = 1; // its userKeybladeId; it is not in player.keyblades
const GAUGE = 10000; // a gauge in the save
const KEYBLADE = 13; // item type of a reward

module.exports = (ctx) => {
  const { player, masterRows, game } = ctx;
  let memo;
  function table() {
    if (memo) return memo;
    const rows = new Map(masterRows('keyblade').map((r) => [r.keybladeId, r])), later = new Set([...rows.values()].map((r) => r.evolveId)), chainOf = new Map();
    const chains = [...rows.values()].filter((r) => !later.has(r.keybladeId)).map((root) => {
      const chain = [];
      for (let r = root; r; r = rows.get(r.evolveId)) { chain.push(r); chainOf.set(r.keybladeId, chain); }
      return chain;
    });
    return memo = { rows, chains, chainOf };
  }
  const plain = (r) => r.name.replace(/ \+\d+(\.\d+)?$/, '');

  /** what a lower level no longer holds: Medals in its closed slots, and gauges over the new end of any Keyblade */
  function fit(k, row) {
    const slots = Math.min(5, row.validConsist || 3), sets = player.keybladeDeckSets?.[k.userKeybladeId] || {};
    for (const deck of [k.userKeybladeId === STARLIGHT ? player.deck : player.keybladeDecks?.[k.userKeybladeId], sets[2], sets[3]]) for (let i = slots; i < (deck || []).length; i++) deck[i] = 0;
    const open = new Set(masterRows('keybladeSubslot').filter((r) => r.category === row.category && (r.lv ?? 0) <= row.lv).map((r) => r.slotNumber)), sub = player.keybladeSubslots?.[k.userKeybladeId] || {};
    for (const slot of Object.keys(sub)) if (!open.has(Number(slot))) sub[slot] = 0;
    for (const x of game.ownedKeyblades()) if (x.burst > game.kbEvo().fullGauge(x)) setGauge(x, game.kbEvo().fullGauge(x));
  }
  const saved = (k) => player.keyblades.find((x) => x.userKeybladeId === k.userKeybladeId);
  function setGauge(k, burst) { if (k.userKeybladeId === STARLIGHT) player.keybladeBurst = burst; else saved(k).burst = burst; }

  function setLevel(k, id) {
    const { rows, chainOf } = table(), chain = chainOf.get(k.keybladeId), at = (x) => chain.findIndex((r) => r.keybladeId === x), steps = at(id) - at(k.keybladeId);
    if (k.userKeybladeId === STARLIGHT) player.starlightKeybladeId = id; else saved(k).keybladeId = id;
    if (steps > 0) player.keybladeEnhanceCount = (player.keybladeEnhanceCount || 0) + steps;
    fit(k, rows.get(id));
    return `${rows.get(id).name} is yours.`;
  }

  function one(k) {
    const { rows, chainOf } = table(), row = rows.get(k.keybladeId), full = game.kbEvo().fullGauge(k) / GAUGE;
    return { title: row.name, ic: 'skill', sections: [{ id: 'keyblade', ic: 'skill', title: plain(row), fields: [
      { id: 'level', kind: 'choice', name: 'Level', text: `${row.validConsist} Medal slots`, value: k.keybladeId, find: 'Find a level, for example +35',
        choices: chainOf.get(k.keybladeId).map((r) => ({ id: r.keybladeId, name: r.name, text: `${r.validConsist} Medal slots, ${r.maxBurstGauge} gauges` })), set: (v) => setLevel(k, v) },
      { id: 'gauge', kind: 'number', name: 'Special Attack gauge', text: `Full at ${full}.`, value: Math.floor(k.burst / GAUGE), min: 0, max: full, set: (v) => { setGauge(k, v * GAUGE); return `${v} gauges are full.`; } },
    ] }] };
  }

  function source(chain) {
    const stage = masterRows('stage').find((s) => (s.clearGetItemType || []).some((t, i) => t === KEYBLADE && s.clearGetItemId[i] === chain[0].keybladeId));
    return !stage ? '' : stage.stageKind === 1 ? `Story Quest ${stage.id} gives it.` : stage.stageKind === 4 ? `Proud Quest ${stage.id - 1000000} gives it.` : 'A Special Quest gives it.';
  }
  function all() {
    const { rows, chains, chainOf } = table(), owned = game.ownedKeyblades(), have = new Set(owned.map((k) => chainOf.get(k.keybladeId)));
    const missing = chains.filter((c) => !have.has(c));
    return { title: 'Keyblades', ic: 'skill', sections: [
      { id: 'owned', ic: 'done', title: 'Your Keyblades', links: owned.map((k) => ({ to: `keyblades/${k.userKeybladeId}`, name: rows.get(k.keybladeId).name, text: `${rows.get(k.keybladeId).validConsist} Medal slots` })) },
      { id: 'missing', ic: 'todo', title: 'Not yours yet', note: missing.length ? '' : 'None: you have them all.', fields: missing.map((c) => ({ id: `k${c[0].keybladeId}`, kind: 'button', name: plain(c[0]), text: source(c), label: 'Get',
        set: () => { game.grantKeyblade(c[0].keybladeId); return `${plain(c[0])} is yours.`; } })) },
    ] };
  }
  const page = (item) => { if (!item) return all(); const k = game.ownedKeyblades().find((x) => String(x.userKeybladeId) === item); return k ? one(k) : null; };
  return { id: 'keyblades', name: 'Keyblades', ic: 'skill', about: () => `${number(game.ownedKeyblades().length)} of ${number(table().chains.length)} are yours. Levels, gauges and new ones`, page };
};
