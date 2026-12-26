// Save editor: Dark Road. Battle Points, level, quest, cards and items, with the limits of its own tables (dark-battle.js).
'use strict';
const { number } = require('./save-editor');
const darkResource = require('./dark-resource');
const { state, playableOpen, addCard } = require('./dark-battle');

const MOST = 999999999; // darkMisc 20002: the most BP a battle pays
const CARD = 201, ITEM = 301; // item types of the shop, the drops and the start
const PLAYABLE = 1; // darkBossStage.scenarioType: 2 is a main mission, not in the game

module.exports = (ctx) => {
  const { player } = ctx, tables = {}, rows = (name) => (tables[name] ||= darkResource.masterRows(name)); // the module reads the file every time
  const misc = (id, def) => rows('darkMisc').find((r) => r.miscId === id)?.value ?? def;
  const started = () => Boolean(player.dark?.asset) && rows('darkPlayer').length > 0;
  const now = () => ctx.serverTime();

  /** the cards and items the game can give */
  const given = (type) => new Set([...rows('darkInitItem').filter((r) => r.category === type), ...rows('darkItemshop').filter((r) => r.itemType === type), ...rows('darkEnemyDropList').filter((r) => r.rewardType === type)].map((r) => r.itemId));

  function setCopies(d, cardId, n) {
    const had = d.cards.find((c) => c.cardId === cardId);
    if (!n) {
      d.cards = d.cards.filter((c) => c !== had);
      d.deck = d.deck.map((id) => (id === cardId ? 0 : id));
    } else if (had) had.enhanceCount = n - 1;
    else addCard(d, cardId, n, now());
  }
  function setItem(d, materialId, n) {
    const had = d.materials.find((m) => m.materialId === materialId);
    if (had) had.number = n;
    else d.materials.push({ userMaterialId: Math.max(0, ...d.materials.map((m) => m.userMaterialId)) + 1, materialId, number: n, getDatetime: now() });
    if (!n && had) for (const slot of d.equips[0].darkUserMaterialEquipSlots) if (slot.userMaterialId === had.userMaterialId) slot.userMaterialId = 0;
  }

  function page() {
    if (!started()) return { title: 'Dark Road', ic: 'lock', note: 'Open Dark Road once in the game first.', sections: [] };
    const d = state(player.dark, now()), top = misc(10402, 10) + 1, most = misc(10401, 999999);
    const quests = rows('darkBossStage').filter((r) => r.scenarioType === PLAYABLE && r.openId <= misc(10501, 118)), at = quests.find((r) => r.openId === playableOpen(d.bossOpen));
    const real = given(CARD), cards = rows('darkCard').filter((r) => real.has(r.cardId)), copies = (id) => { const c = d.cards.find((x) => x.cardId === id); return c ? c.enhanceCount + 1 : 0; };
    const made = new Set([...given(ITEM), ...rows('darkMaterialRecipe').map((r) => r.materialId)]), items = rows('darkMaterial').filter((r) => made.has(r.materialId)).sort((a, b) => a.type - b.type || a.sortId - b.sortId);
    return { title: 'Dark Road', ic: 'lock', sections: [
      { id: 'dark', ic: 'bonus', title: 'Progress', fields: [
        { id: 'bp', kind: 'number', name: 'Battle Points', value: d.asset.bp, min: 0, max: MOST, set: (v) => { d.asset.bp = v; return `${number(v)} BP.`; } },
        { id: 'level', kind: 'number', name: 'Level', text: 'HP and the other values follow from it.', value: d.level, min: 1, max: misc(10206, 99), set: (v) => { d.level = v; return `Level ${v} in Dark Road.`; } },
        { id: 'quest', kind: 'number', name: 'Next quest', text: 'It opens the World Battles up to there. The quests before it pay nothing.', value: at ? at.battleNumber : null, min: 1, max: quests[quests.length - 1].battleNumber,
          set: (v) => { d.bossOpen = quests.find((r) => r.battleNumber === v).openId; delete d.session; return `Quest ${v} is next.`; } },
        { id: 'amulet', kind: 'number', name: 'Amulets', text: 'To continue a lost battle', value: d.asset.amulet || 0, min: 0, max: most, set: (v) => { d.asset.amulet = v; return `${number(v)} Amulets.`; } },
      ] },
      { id: 'cards', ic: 'medal', title: 'Cards', note: `Number of copies: each one after the first makes the card stronger, up to +${top - 1}.`, fields: [
        { id: 'cards', kind: 'button', name: 'Every card at its strongest', text: `${number(cards.filter((r) => copies(r.cardId) > 0).length)} of ${number(cards.length)} are yours.`, label: 'Get all', off: cards.every((r) => copies(r.cardId) === top) ? 'You have them all.' : undefined,
          set: () => { cards.forEach((r) => setCopies(d, r.cardId, top)); return `Every card is yours at +${top - 1}.`; } },
        ...cards.map((r) => ({ id: `c${r.cardId}`, kind: 'number', name: r.name, value: copies(r.cardId), min: 0, max: top, set: (v) => { setCopies(d, r.cardId, v); return v ? `${r.name} +${v - 1}.` : `${r.name} is gone.`; } }))] },
      { id: 'items', ic: 'material', title: 'Items and accessories', fields: items.map((r) => ({ id: `i${r.materialId}`, kind: 'number', name: r.name, text: r.description, value: d.materials.find((m) => m.materialId === r.materialId)?.number || 0, min: 0, max: most,
        set: (v) => { setItem(d, r.materialId, v); return `${number(v)} ${r.name}.`; } })) },
    ] };
  }
  return { id: 'dark', name: 'Dark Road', ic: 'lock', about: () => (started() ? `Level ${player.dark.level}. BP, level, quest, cards and items` : 'Not started yet'), page: (item) => (item ? null : page()) };
};
