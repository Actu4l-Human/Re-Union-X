// Save editor: what the player has a number of. Jewels, coins, tickets, materials and the Medal storage.
'use strict';
const { number } = require('./save-editor');
const { ticketsOf } = require('./gacha');

// The client reads these as 32-bit numbers and adds rewards to them: far enough from the end
const MOST = 999999999, MOST_MATERIALS = 99999;
// [field of the save, name, icon of the coin icons / Shop icons, what it is for]
const COINS = [
  ['money', 'Munny', '', ''],
  ['spherePoint', 'Avatar Coins', 'coin/avatar', 'For the Avatar Boards'],
  ['limitedVipPoint', 'Limited VIP Coins', 'coin/vip', 'For the VIP Coin Boards'],
  ['raidSpherePoint', 'Raid Coins', 'coin/raid', 'For the Raid Boards'],
  ['multiPoint', 'Cross Coins', 'coin/cross', 'For the Cross Boards'],
];
const TICKETS = [
  ['drawTicket1', 'Bronze Tickets', 'shop/bronze', ''],
  ['drawTicket2', 'Silver Tickets', 'shop/silver', ''],
  ['drawTicket3', 'Gold Tickets', 'shop/gold', ''],
  ['limitedDrawTicket1', 'Platinum Tickets', 'shop/platinum', ''],
  ['drawPoints', 'Draw Points', '', ''],
  ['stageSkipTicket', 'Skip Tickets', '', 'Skip a quest with its three objectives done'],
  ['superSkipTicket', 'Skip Tickets+', '', 'Skip any quest you have cleared'],
];

module.exports = (ctx) => {
  const { player, masterRows, game } = ctx;
  const icon = (key) => { const [kind, name] = key.split('/'); return !name ? undefined : kind === 'coin' ? game.coinIcon(name) : `/web/gacha/icon/${name}.png`; };
  const amount = (box, key, name, img, text) => ({ id: key, kind: 'number', name, text, img, value: box[key] || 0, min: 0, max: MOST, set: (v) => { box[key] = v; return `${number(v)} ${name}.`; } });
  const ofPlayer = ([key, name, img, text]) => amount(player, key, name, icon(img), text);

  // The launcher's «Manage > Jewels» marks a save whose Jewels were set by hand, for good (docs/site/installer.json): so does this
  function setJewels(v) {
    player.freeStone = v;
    player.whale = { since: player.whale?.since || ctx.now(), count: (player.whale?.count || 0) + 1 };
    return `${number(v)} Jewels.`;
  }

  const tickets = () => ticketsOf(player);
  function eventCoins() {
    const sets = game.eventBoardSets(), now = game.eventBoards().focusSet(), names = new Map(masterRows('sphere').map((r) => [r.sphereBoardId, r.boardName]));
    return [...new Set([...(now ? [now] : []), ...Object.keys(player.eventCoins || {})])].map((key) => {
      const boards = (sets[key]?.boardIds || []).map((id) => names.get(id)).filter(Boolean);
      return { ...amount((player.eventCoins ||= {}), key, 'Event Coins', icon('coin/event'), boards.length ? `For ${boards.slice(0, 3).join(', ')}` : `For the event ${key}`), id: `event-${key}` };
    });
  }

  function coliseumCoins() {
    const { liveSeason, coinsOf, addCoins } = game.colosseum();
    return liveSeason() ? [{ ...amount({}, 'coliseum', 'Coliseum Coins', icon('coin/coliseum'), 'For the boards of this season'), value: coinsOf(), set: (v) => { addCoins(v - coinsOf()); return `${number(v)} Coliseum Coins.`; } }] : [];
  }

  function storage() {
    const min = Math.min(game.medalRoom(), game.medalMaxLimit); // it grows with the Medals
    return { id: 'storage', kind: 'number', name: 'Medal storage', text: `${number(game.medalCells())} slots are used.`, value: game.maxMedal(), min, max: game.medalMaxLimit,
      off: min === game.medalMaxLimit ? 'You have all there is.' : undefined, set: (v) => { player.medalMaxExtra = v - min; return `Room for ${number(v)} Medals.`; } };
  }

  const page = () => {
    const owned = (player.materials ||= {});
    return { title: 'Items', ic: 'jewel', sections: [
      { id: 'coins', ic: 'jewel', title: 'Jewels and coins', fields: [
        { id: 'freeStone', kind: 'number', name: 'Jewels', text: 'Marks this save with the Whale badge, as the launcher does.', img: icon('shop/jewel'), value: player.freeStone || 0, min: 0, max: MOST, set: setJewels },
        ...COINS.map(ofPlayer), ...coliseumCoins(), ...eventCoins()] },
      { id: 'tickets', ic: 'ticket', title: 'Tickets', fields: [
        { ...amount(tickets(), 'draw', 'Draw Tickets', icon('shop/draw')), id: 'ticketDraw' },
        { ...amount(tickets(), 'seasonal', 'Seasonal tickets', icon('shop/seasonal'), 'Holiday Draw Tickets, Spooky Cookies and Moogle Points are one stock.'), id: 'ticketSeasonal' },
        ...TICKETS.map(ofPlayer)] },
      { id: 'storage', ic: 'medal', title: 'Storage', fields: [storage()] },
      { id: 'materials', ic: 'material', title: 'Materials', fields: [
        { id: 'materials', kind: 'number', name: 'All materials', text: 'Sets every one of them to the same number.', value: null, min: 0, max: MOST_MATERIALS,
          set: (v) => { for (const r of masterRows('material')) owned[r.materialId] = v; return `${number(v)} of every material.`; } },
        ...masterRows('material').slice().sort((a, b) => a.category - b.category || a.sortId - b.sortId).map((r) => ({
          id: `m${r.materialId}`, kind: 'number', name: r.name, value: owned[r.materialId] || 0, min: 0, max: MOST_MATERIALS, set: (v) => { owned[r.materialId] = v; return `${number(v)} ${r.name}.`; } }))] },
    ] };
  };
  return { id: 'items', name: 'Items', ic: 'jewel', about: () => `${number(player.freeStone || 0)} Jewels. Coins, tickets, storage and materials`, page: (item) => (item ? null : page()) };
};
