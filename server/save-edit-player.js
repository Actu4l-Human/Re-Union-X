// Save editor: the player. Level and Lux, AP, name, Union, birthday, titles, and the avatar with its parts.
'use strict';
const { Refused, collection, number } = require('./save-editor');
const { MONTHS } = require('./routes-colosseum');

const UNIONS = ['Ursus', 'Anguis', 'Unicornis', 'Vulpes', 'Leopardus']; // unionId 1-5
const AP_LIMIT = 9999; // ours: a level up goes past the full bar, and the game has no other limit
const NAME_BYTES = 32; // the client's userName (server.js userObject)
// what a new girl wears; a new boy: BASE_AVATAR of server.js
const GIRL = { gender: 2, hairPartsId: 41002, hairColorPartsId: 51008, facePartsId: 20019, bodyPartsId: 12, skinPartsId: 30006, accessoriesPartsIds: [109012] };
const PART = { 2: 'Clothes', 3: 'Hairstyle', 7: 'Accessory' }; // partsType; faces, skins and hair colors are everybody's
const WORN = { titleLeftId: 1001, titleRightId: 1002, titlePlateId: 1001 }; // and what shows without a choice

module.exports = (ctx) => {
  const { player, masterRows, game } = ctx;
  const levels = masterRows('player').filter((r) => r.lv >= 1 && r.lv <= game.miscValue(100, 999)).sort((a, b) => a.lv - b.lv);
  const top = levels[levels.length - 1];
  const lux = () => player.lux || 0;

  function birthday() {
    const born = game.birthMonth(), year = Math.floor(born / 100) || null, month = born % 100 || null;
    const set = (y, m) => { player.birthday = `${y}-${String(m).padStart(2, '0')}-01 00:00:00`; return `Your birthday is in ${MONTHS[m - 1]} ${y}.`; }; // as the client sends it
    return [
      { id: 'birthYear', kind: 'number', plain: true, name: 'Year of birth', value: year, min: game.miscValue(905, 1910), max: game.miscValue(906, 2016), set: (v) => set(v, month || 1) },
      { id: 'birthMonth', kind: 'choice', name: 'Month of birth', value: month, choices: MONTHS.map((name, i) => ({ id: i + 1, name })), off: year ? undefined : 'Set the year first.', set: (v) => set(year, v) },
    ];
  }

  // the level is not saved: it follows from the Lux. New levels pay their Avatar Coins, as when Lux is earned
  function setLux(value) {
    const before = game.luxRankFor(lux()), coins = player.spherePoint || 0;
    player.lux = value;
    game.payLevelUpCoins(before);
    const paid = player.spherePoint - coins;
    return `Level ${game.luxRankFor(value)}, ${number(value)} Lux.${paid > 0 ? ` The new levels paid ${number(paid)} Avatar Coins.` : ''}`;
  }

  function main() {
    const lv = game.luxRankFor(lux()), next = levels.find((r) => r.lv === lv + 1);
    return { title: 'Player', ic: 'avatar', sections: [
      { id: 'level', ic: 'lux', title: 'Level', fields: [
        { id: 'level', kind: 'number', name: 'Level', text: next ? `Level ${next.lv} starts at ${number(next.needExp)} Lux.` : 'The highest level.', value: lv, min: 1, max: top.lv,
          set: (v) => setLux(levels.find((r) => r.lv === v).needExp) },
        { id: 'lux', kind: 'number', name: 'Lux', text: 'The level follows from it.', value: lux(), min: 0, max: top.needExp, set: setLux },
        { id: 'ap', kind: 'number', name: 'AP', text: `A full bar is ${game.maxAp()}. More is fine.`, value: game.apState().ap, min: 0, max: AP_LIMIT,
          set: (v) => { player.ap = v; player.apTime = ctx.now(); return `${number(v)} AP.`; } },
        { id: 'week', kind: 'number', name: 'Lux this week', text: 'Your party sees it.', value: game.weeklyLux(), min: 0, max: top.needExp,
          set: (v) => { game.weeklyLux(v - game.weeklyLux()); return `${number(v)} Lux this week.`; } },
      ] },
      { id: 'profile', ic: 'avatar', title: 'Profile', fields: [
        { id: 'name', kind: 'text', name: 'Name', value: player.name, min: 1, max: NAME_BYTES, set: (v) => {
          if (Buffer.byteLength(v) > NAME_BYTES) throw new Refused('This name is too long for the game.');
          player.name = v;
          return `Your name is ${v}.`;
        } },
        { id: 'comment', kind: 'text', name: 'Comment', text: 'Your avatar says it.', value: player.comment || '', max: 20, set: (v) => { player.comment = v; return 'Your comment is changed.'; } },
        { id: 'union', kind: 'choice', name: 'Union', value: player.unionId, choices: UNIONS.map((name, i) => ({ id: i + 1, name })), set: (v) => { player.unionId = v; return `You are in ${UNIONS[v - 1]}.`; } },
        ...birthday(),
      ], links: [
        { to: 'player/titles', name: 'Titles', text: 'Wear, get or remove titles', value: number((player.titles || []).length) },
        { to: 'player/avatar', name: 'Avatar', text: 'Boy or girl, clothes and accessories', value: number((player.avatarParts || []).length) },
      ] },
    ] };
  }

  function titles() {
    const rows = masterRows('title'), given = new Set(rows.filter((r) => r.category === 1).map((r) => r.titleId));
    const item = (r) => ({ id: r.titleId, name: r.title, text: r.description }), mine = new Set(player.titles || []);
    const worn = (key) => player[key] ?? WORN[key], owned = rows.filter((r) => given.has(r.titleId) || mine.has(r.titleId)).map(item);
    const wear = (id, name) => ({ id, kind: 'choice', name, value: worn(id), choices: owned, find: 'Find a title', set: (v) => { player[id] = v; return 'Your title is changed.'; } });
    return { title: 'Titles', ic: 'medal', sections: [
      { id: 'worn', ic: 'medal', title: 'Your title', fields: [wear('titleLeftId', 'First word'), wear('titleRightId', 'Second word'), wear('titlePlateId', 'Nameplate')] },
      { id: 'owned', ic: 'unlocked', title: 'All titles', fields: collection({ id: 'title', one: 'a title', all: rows.filter((r) => !given.has(r.titleId)).map(item), has: mine,
        fixed: new Set(Object.keys(WORN).map(worn)), why: 'Not the ones you wear.', add: (v) => game.grantItem(7, v, 1), remove: (v) => { player.titles = player.titles.filter((x) => x !== v); } }) },
    ] };
  }

  function avatar() {
    const given = new Set(game.avatarDefaultIds()), now = player.avatar || game.baseAvatar;
    const looks = [now, ...Object.values(player.avatarPatterns || {})];
    const used = new Set(looks.flatMap((a) => [a.hairPartsId, a.bodyPartsId, ...(a.accessoriesPartsIds || [])]));
    const parts = masterRows('avatarParts').filter((r) => PART[r.partsType] && r.status === 1 && !given.has(r.avatarPartsId));
    return { title: 'Avatar', ic: 'avatar', sections: [
      { id: 'look', ic: 'avatar', title: 'Your avatar', fields: [{ id: 'gender', kind: 'choice', name: 'Boy or girl', text: 'Changing it puts on the clothes of a new player. Your parts stay yours.',
        value: now.gender, choices: [{ id: 1, name: 'Boy' }, { id: 2, name: 'Girl' }], set: (v) => {
          game.ask(game.respondAvatarUpdate, { updateAvatarData: [{ ...(v === 2 ? GIRL : game.baseAvatar), myCoordinateNo: player.avatarCoordinate || 1, defaultFlag: 1 }] });
          player.gender = v;
          return `Your avatar is a ${v === 2 ? 'girl' : 'boy'}.`;
        } }] },
      { id: 'parts', ic: 'unlocked', title: 'Clothes, hairstyles and accessories', fields: collection({ id: 'part', one: 'a part',
        all: parts.map((r) => ({ id: r.avatarPartsId, name: r.name, text: `${PART[r.partsType]}, ${r.gender === 2 ? 'girl' : 'boy'}` })),
        has: new Set([...(player.avatarParts || []), ...used]), fixed: used, why: 'Not the ones in your outfits.',
        add: (v) => game.grantItem(20, v, 1), remove: (v) => { player.avatarParts = player.avatarParts.filter((x) => x !== v); if (player.avatarPartAt) delete player.avatarPartAt[v]; } }) },
    ] };
  }

  const PAGES = { '': main, titles, avatar };
  return { id: 'player', name: 'Player', ic: 'avatar', about: () => `Level ${game.luxRankFor(lux())}. Lux, AP, name, birthday, Union, titles and avatar`, page: (item) => (Object.hasOwn(PAGES, item) ? PAGES[item]() : null) };
};
