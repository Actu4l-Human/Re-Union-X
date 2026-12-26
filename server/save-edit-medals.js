// Save editor: Medals. A page for each one the player owns (a stack is one), and every Medal of the game to get new ones.
// The limits are those of the Medal's own row, the EXP is the start of its level on the game's curves (docs/notes/medaglie.md).
'use strict';
const { Refused, number } = require('./save-editor');
const { guiltRange } = require('./medal-guilt');
const { expToReach } = require('./medal-skill');
const { isCutinAlias } = require('./make-cutin-alias');

const INTERNAL = 7; // medalId 1-7: the empty slot and the attacks of Nova and the Spirit
const ATTRIBUTE = { 1: ['Power', 'p'], 2: ['Speed', 'g'], 3: ['Magic', 'm'] }, SIDE = { 1: 'Upright', 2: 'Reversed' };
const TAGS = [['7', '7\u2605'], ['6', '6\u2605'], ['5', '5\u2605'], ['low', '1-4\u2605'], ['use', 'To use up']];
const ATTACK = 1; // medal.type of the ones that fight
const BONUS_STEP = 5; // Chip and Dale give 5 or a multiple of it
const MOST_COPIES = 999;
const TRAIT = 1, SPECIAL_TRAIT = 2; // shuffleskill.type; 901 and 902 are parts of Nova
const NEW = 'new-';

module.exports = (ctx) => {
  const { player, masterRows, game } = ctx;
  let memo;
  function table() {
    if (memo) return memo;
    const list = masterRows('medal'), rows = new Map(list.map((r) => [r.medalId, r])), before = new Map();
    for (const r of list) if (r.validEvolve && rows.has(r.evolveId)) before.set(r.evolveId, [...(before.get(r.evolveId) || []), r]);
    return memo = { rows, before, real: list.filter((r) => r.medalId > INTERNAL && !isCutinAlias(r, rows)), bursts: new Map(masterRows('burst').map((b) => [b.burstId, b])) };
  }
  const row = (id) => table().rows.get(id);
  const kind = (r) => [ATTRIBUTE[r.attribute]?.[0], SIDE[r.darklight], r.type === ATTACK && `STR ${number(r.maxAttack)}`, r.groupId && 'Boosted'].filter(Boolean).join(', ');
  const look = (r) => ({ name: r.name, badge: `${r.rare}\u2605`, tone: ATTRIBUTE[r.attribute]?.[1], tag: r.type === ATTACK ? (r.rare >= 5 ? String(r.rare) : 'low') : 'use' });
  const patch = (id, values) => { player.medalState = { ...player.medalState, [id]: { ...player.medalState?.[id], ...values } }; };

  // ---- the limits of a Medal ----------------------------------------------------------------------------------------------------
  const tier = (r) => r.guiltValue || row(r.groupId)?.guiltValue || 0; // of a Boosted one: guilt-burst.js
  const limits = (r) => ({
    attackUpperNumber: r.addMaxAttack || 0, defenseUpperNumber: r.addMaxDefense || 0, upperCost: Math.max(0, (r.cost || 0) - (r.minCost || 0)),
    burstUpperNumber: r.validBurst ? table().bursts.get(r.burstId)?.maxEnhanceCount || 0 : 0, guiltFactor: tier(r) ? guiltRange(masterRows('guiltProb'), tier(r)).max : 0,
  });
  const atLevel = (r, level) => ({ level, exp: level === 1 ? 0 : game.medalExpToPass(r, level - 1) });
  /** first and best Special Attack Bonuses count for Nova: noted now, so that no quest shows their popup later */
  const noteGuilt = () => game.guiltBurst().lists();

  // ---- edits --------------------------------------------------------------------------------------------------------------------
  function strongest(id, r) {
    const top = limits(r);
    if (!game.isGuiltUnlocked()) delete top.guiltFactor;
    patch(id, { ...atLevel(r, r.maxLv), ...top });
    noteGuilt();
  }

  const installed = (id, type) => (player.medalTraits?.[id] || []).filter((t) => traits().get(t.shuffleSkillId)?.type === type);
  let traitMemo;
  const traits = () => traitMemo ||= new Map(masterRows('shuffleskill').map((t) => [t.shuffleSkillId, t]));
  /** the Special Trait comes first, as the Spirit Training puts it */
  function setTraits(id, type, list) {
    const all = type === SPECIAL_TRAIT ? [...list, ...installed(id, TRAIT)] : [...installed(id, SPECIAL_TRAIT), ...list];
    player.medalTraits ||= {};
    if (all.length) player.medalTraits[id] = all; else delete player.medalTraits[id];
  }
  function setTrait(id, type, slot, shuffleSkillId) {
    const list = installed(id, type).slice();
    if (!shuffleSkillId) list.splice(slot, 1);
    else {
      player.nextShuffleSkillId = (player.nextShuffleSkillId || 1000) + 1;
      list[Math.min(slot, list.length)] = { userShuffleSkillId: player.nextShuffleSkillId, shuffleSkillId, type: 0, getDatetime: ctx.now() };
    }
    setTraits(id, type, list);
  }

  function setSkill(id, skillId, level) {
    const s = masterRows('skill').find((x) => x.skillId === skillId), lv = level || s.maxLv, had = player.medalSkills?.[id];
    if (!had) player.nextUserSkillId = (player.nextUserSkillId || 0) + 1;
    (player.medalSkills ||= {})[id] = { userSkillId: had?.userSkillId || player.nextUserSkillId, skillId, level: lv, exp: expToReach(masterRows('skillExp').find((x) => x.expId === s.expType).value, lv), getDatetime: ctx.now() };
  }

  /** another form of the same Medal: level 1 as after an Evolve, and nothing the form has no room for */
  function setForm(m, id) {
    const r = row(id), top = limits(r), u = m.userMedalId;
    game.noteAlbumSeen(m);
    patch(u, { medalId: id, ...atLevel(r, 1), ...Object.fromEntries(Object.entries(top).map(([k, max]) => [k, Math.min(m[k] || 0, max)])) });
    setTraits(u, TRAIT, installed(u, TRAIT).slice(0, r.shuffleskillSlot));
    setTraits(u, SPECIAL_TRAIT, installed(u, SPECIAL_TRAIT).slice(0, r.spShuffleskillSlot));
    if (!r.skillSlot && player.medalSkills) delete player.medalSkills[u];
    noteGuilt();
  }

  /** gone like a Medal used up in a Level Up: its number is never given again, the Album keeps it */
  function remove(id) {
    game.takeOffMedal(id);
    patch(id, { removed: true });
    for (const key of ['medalTraits', 'medalSkills', 'medalLocks']) if (player[key]) delete player[key][id];
    if (player.traitPending) player.traitPending = player.traitPending.filter((t) => t.userMedalId !== id);
    if (player.pet?.training?.medals) player.pet.training.medals = player.pet.training.medals.filter((x) => x !== id);
    if (player.supportUserMedalId === id) delete player.supportUserMedalId;
  }

  function get(r, n) {
    game.grantItem(3, r.medalId, n);
    if (game.medalCells() > game.maxMedal()) throw new Refused('Your Medal storage is full. Make room first.');
    return player.medals.slice(-n).map((m) => m.userMedalId);
  }

  // ---- pages --------------------------------------------------------------------------------------------------------------------
  /** the forms of a Medal: those before it, as far as there is only one way back, and those it evolves into */
  function forms(m) {
    const { rows, before } = table(), first = player.medals?.find((x) => x.userMedalId === m.userMedalId)?.medalId, path = [];
    for (let r = rows.get(first) || rows.get(m.medalId); r && !path.includes(r); r = r.validEvolve ? rows.get(r.evolveId) : null) path.push(r);
    const back = () => (before.get(path[0].medalId) || []).filter((r) => Boolean(r.groupId) === Boolean(path[0].groupId) && !path.includes(r));
    for (let r = back(); r.length === 1; r = back()) path.unshift(r[0]);
    return path.some((r) => r.medalId === m.medalId) ? path : [rows.get(m.medalId)];
  }

  function strength(m, r) {
    const id = m.userMedalId, top = limits(r), range = tier(r) ? guiltRange(masterRows('guiltProb'), tier(r)) : null;
    const bonus = (key, name, step, text) => (top[key] ? [{ id: key, kind: 'number', name, text, value: m[key] || 0, min: 0, max: top[key], step, set: (v) => { patch(id, { [key]: v }); return `${name}: ${number(v)}.`; } }] : []);
    return [
      ...(r.maxLv > 1 ? [{ id: 'level', kind: 'number', name: 'Level', text: `${number(m.exp || 0)} EXP`, value: m.level || 1, min: 1, max: r.maxLv,
        set: (v) => { patch(id, atLevel(r, v)); return `Level ${v}, ${number(atLevel(r, v).exp)} EXP.`; } }] : []),
      ...bonus('attackUpperNumber', 'STR bonus', BONUS_STEP, 'As from Chip'), ...bonus('defenseUpperNumber', 'DEF bonus', BONUS_STEP, 'As from Dale'),
      ...bonus('upperCost', 'Cost reduction', 1, `As from Cid. It costs ${r.cost - (m.upperCost || 0)} now.`),
      ...(top.burstUpperNumber ? [{ id: 'dots', kind: 'choice', name: 'Special Attack dots', value: m.burstUpperNumber || 0, choices: Array.from({ length: top.burstUpperNumber + 1 }, (_, i) => ({ id: i, name: String(i) })),
        set: (v) => { patch(id, { burstUpperNumber: v, ...(v < top.burstUpperNumber && m.guiltFactor ? { guiltFactor: 0 } : {}) }); return `${v} dots.`; } }] : []),
      ...(range ? [{ id: 'guilt', kind: 'number', name: 'Special Attack Bonus', text: 'In percent. It needs all dots, so they are filled too.', value: Math.round((m.guiltFactor || 0) / 100), min: range.min / 100, max: range.max / 100, orZero: true,
        off: game.isGuiltUnlocked() ? undefined : 'It opens with Story Quest 34.', set: (v) => { patch(id, { guiltFactor: v * 100, ...(v ? { burstUpperNumber: top.burstUpperNumber } : {}) }); noteGuilt(); return `+${v}%.`; } }] : []),
      { id: 'strongest', kind: 'button', name: 'Full strength', text: 'All of the above at its highest. Traits and the skill stay.', label: 'Do it', set: () => { strongest(id, r); return `${r.name} is at full strength.`; } },
    ];
  }

  function extras(m, r) {
    const id = m.userMedalId, none = { id: 0, name: 'None' }, clean = (s) => s.replace(/%%/g, '%');
    const choices = (type) => [none, ...[...traits().values()].filter((t) => t.type === type && t.shuffleSkillId !== 901 && t.shuffleSkillId !== 902).map((t) => ({ id: t.shuffleSkillId, name: clean(t.name) }))];
    const slots = (type, n, name) => Array.from({ length: n || 0 }, (_, i) => ({ id: `t${type}-${i}`, kind: 'choice', name: n > 1 ? `${name} ${i + 1}` : name, value: installed(id, type)[i]?.shuffleSkillId || 0,
      choices: choices(type), find: 'Find a trait', set: (v) => { setTrait(id, type, i, v); return v ? `${clean(traits().get(v).name)}.` : `${name} removed.`; } }));
    const own = player.medalSkills?.[id], skills = masterRows('skill'), s = own && skills.find((x) => x.skillId === own.skillId);
    return [...slots(SPECIAL_TRAIT, r.spShuffleskillSlot, 'Special Trait'), ...slots(TRAIT, r.shuffleskillSlot, 'Trait'),
      ...(r.skillSlot ? [{ id: 'skill', kind: 'choice', name: 'Skill', value: own?.skillId || 0, find: 'Find a skill', choices: [none, ...skills.map((x) => ({ id: x.skillId, name: x.name, text: x.description.replace(/\s+/g, ' ') }))],
        set: (v) => { if (v) setSkill(id, v); else delete player.medalSkills[id]; return v ? `${skills.find((x) => x.skillId === v).name}, at its highest level.` : 'No skill.'; } }] : []),
      ...(s ? [{ id: 'skillLevel', kind: 'number', name: 'Skill level', text: `${number(own.exp)} EXP`, value: own.level, min: 1, max: s.maxLv, set: (v) => { setSkill(id, own.skillId, v); return `${s.name}, level ${v}.`; } }] : []),
    ];
  }

  function one(m) {
    const r = row(m.medalId), id = m.userMedalId, locked = Boolean(player.medalLocks?.[id]), path = r.validPack ? [] : forms(m);
    const keep = [{ id: 'lock', kind: 'choice', name: 'Lock', value: locked ? 1 : 0, choices: [{ id: 0, name: 'Off' }, { id: 1, name: 'On' }],
      set: (v) => { game.ask(game.respondMedalLock, { userMedalIds: [id], isLocks: [v] }); return v ? 'Locked.' : 'Unlocked.'; } }];
    // more than 99 of one Medal are several stacks: here they are one number
    const copies = r.validPack ? game.stackedMedalList().filter((c) => c.medalId === m.medalId && Boolean(player.medalLocks?.[c.userMedalId]) === locked).flatMap((c) => c.copies) : m.copies;
    if (r.validPack) keep.push({ id: 'copies', kind: 'number', name: 'Copies', value: copies.length, min: 1, max: Math.max(MOST_COPIES, copies.length), off: locked ? 'Unlock it first.' : undefined, set: (v) => {
      if (v > copies.length) get(r, v - copies.length); else copies.slice(v).forEach(remove);
      return `${number(v)} copies.`;
    } });
    keep.push({ id: 'remove', kind: 'button', name: 'Remove', text: 'It also leaves the decks it is in. The Album keeps it.', label: 'Remove', off: locked ? 'Unlock it first.' : undefined,
      ask: copies.length > 1 ? `Remove all ${number(copies.length)} copies?` : 'Remove this Medal?', set: () => { copies.forEach(remove); return `${r.name} is gone.`; } });
    const more = r.validPack ? [] : extras(m, r);
    return { title: r.name, ic: 'medal', note: `${r.rare}\u2605 ${kind(r)}`, sections: [
      ...(r.validPack ? [] : [{ id: 'strength', ic: 'skill', title: 'Strength', fields: [
        ...(path.length > 1 ? [{ id: 'form', kind: 'choice', name: 'Form', text: 'Another form starts at level 1, as after an Evolve.', value: m.medalId,
          choices: path.map((x) => ({ id: x.medalId, name: `${x.rare}\u2605 ${x.name}`, text: kind(x) })), set: (v) => { setForm(m, v); return `It is ${row(v).name} now.`; } }] : []),
        ...strength(m, r)] }]),
      ...(more.length ? [{ id: 'extras', ic: 'mog', title: 'Traits and skill', fields: more }] : []),
      { id: 'medal', ic: 'medal', title: 'This Medal', fields: keep },
    ] };
  }

  function fresh(r) {
    const have = game.userMedalList().filter((m) => m.medalId === r.medalId).length;
    const done = (n) => `${n > 1 ? `${number(n)} copies of ` : ''}${r.name} ${n > 1 ? 'are' : 'is'} yours, first in your list.`;
    return { title: r.name, ic: 'medal', note: `${r.rare}\u2605 ${kind(r)}. You have ${number(have)}.`, back: 'medals/new', sections: [{ id: 'new', ic: 'medal', title: 'Get this Medal', fields: [
      { id: 'get', kind: 'button', name: 'New, at level 1', label: 'Get it', set: () => { get(r, 1); return done(1); } },
      ...(r.validPack ? [] : [{ id: 'strong', kind: 'button', name: 'At full strength', text: 'Highest level, bonuses and dots', label: 'Get it', set: () => { strongest(get(r, 1)[0], r); return done(1); } }]),
      ...(r.validPack ? [{ id: 'many', kind: 'number', name: 'Several copies', value: null, min: 1, max: MOST_COPIES, set: (v) => { get(r, v); return done(v); } }] : []),
    ] }] };
  }

  const order = (a, b) => b.rare - a.rare || a.name.localeCompare(b.name) || a.medalId - b.medalId;
  const every = () => ({ title: 'New Medals', ic: 'medal', sections: [{ id: 'every', ic: 'medal', title: 'Every Medal of the game', list: { find: 'Find a Medal', tags: TAGS, to: `medals/${NEW}`,
    items: table().real.slice().sort(order).map((r) => ({ id: r.medalId, text: kind(r), ...look(r) })) } }] });
  function owned() {
    const cells = game.stackedMedalList().sort((a, b) => b.userMedalId - a.userMedalId);
    return { title: 'Medals', ic: 'medal', sections: [
      { id: 'more', ic: 'unlocked', title: 'New Medals', links: [{ to: 'medals/new', name: 'Get new Medals', text: `Choose from ${number(table().real.length)}` }] },
      { id: 'owned', ic: 'medal', title: 'Your Medals', list: { find: 'Find a Medal', tags: TAGS, to: 'medals/', items: cells.filter((m) => row(m.medalId)).map((m) => {
        const r = row(m.medalId);
        return { id: m.userMedalId, text: [r.maxLv > 1 && `Level ${m.level || 1}`, kind(r), m.number > 1 && `${m.number} copies`].filter(Boolean).join(', '), ...look(r) };
      }) } },
    ] };
  }

  function page(item) {
    if (!item) return owned();
    if (item === 'new') return every();
    if (item.startsWith(NEW)) { const r = row(Number(item.slice(NEW.length))); return r && table().real.includes(r) ? fresh(r) : null; }
    const m = game.stackedMedalList().find((x) => String(x.userMedalId) === item);
    return m && row(m.medalId) ? one(m) : null;
  }
  return { id: 'medals', name: 'Medals', ic: 'medal', about: () => `${number(game.userMedalList().length)} are yours. Levels, bonuses, traits, skills and new ones`, page };
};
