// Save editor: missions, what the game counts per day, and the raids. None of these pays by itself: the game does, when it is played.
'use strict';
const { number } = require('./save-editor');
const clock = require('./clock');

const RAID_MAX = 99; // routes-raid.js MAX_LEVEL
const TABS = [[2, 'Daily missions'], [3, 'Weekly missions'], [1, 'Beginner missions'], [4, 'Limited missions']]; // mission.missionType

module.exports = (ctx) => {
  const { player, game } = ctx;
  const total = (counts) => Object.values(counts || {}).reduce((a, b) => a + Number(b || 0), 0);
  const reset = (id, name, text, used, set, off) => ({ id, kind: 'button', name, text, label: 'Reset', off: used ? undefined : off, set });

  function missions([type, name]) {
    const open = game.openMissions(type).length, alone = type === 3 && !game.inParty();
    return { id: `missions${type}`, kind: 'button', name, text: `${number(open)} are open.`, label: 'Finish', off: alone ? 'Join a party first: they are missions of a party.' : open ? undefined : 'Nothing left to finish.',
      set: () => { game.finishMissions(type); return `${number(open)} are finished. Get the rewards in Missions.`; } };
  }

  // the key of a raid's level: story/<boss>, <event>/<tier>, with cat: for the kept raid and ~out outside its hours (routes-raid.js)
  function raidName(key) {
    const [, kept, id, outside] = /^(cat:)?(.*?)(~out)?$/.exec(key), entry = game.raidEntries().find((e) => e.key === id);
    const name = id.startsWith('story/') ? id.slice(6) : entry ? [entry.boss, entry.tier].filter(Boolean).join(', ') : id;
    return name + (kept ? ' (kept raid)' : '') + (outside ? ' (outside its hours)' : '');
  }

  function page() {
    const day = clock.dayIndex(ctx.now()), tries = player.pvp?.days?.[day] || 0, draws = player.gacha?.day === day ? total(player.gacha.used) : 0, bought = total(player.moogleshopBought);
    const claimed = player.loginBonus?.lastDay === day, boss = player.raid?.boss, second = player.raid?.relief, levels = Object.keys(player.raid?.levels || {});
    return { title: 'Missions and raids', ic: 'daily', sections: [
      { id: 'missions', ic: 'done', title: 'Missions', note: 'Those about your level, story or Medals follow from them.', fields: TABS.map(missions) },
      { id: 'today', ic: 'daily', title: 'Today', fields: [
        reset('pvp', 'PvP tries', `${number(tries)} used today.`, tries, () => { delete player.pvp.days[day]; return 'All PvP tries are back.'; }, 'None used today.'),
        reset('draws', 'Free and limited draws', `${number(draws)} used today.`, draws, () => { player.gacha.used = {}; return 'The draws of today are back.'; }, 'None used today.'),
        reset('login', 'Login Bonus', 'You get the next one at your next login. It counts as another day.', claimed, () => { player.loginBonus.lastDay = null; return 'The next Login Bonus is waiting.'; }, 'It is waiting for you.'),
        reset('moogle', 'Moogle Shop', `${number(bought)} bought.`, bought, () => { player.moogleshopBought = {}; return 'The Moogle Shop is full again.'; }, 'Nothing bought.'),
      ] },
      { id: 'raids', ic: 'raid', title: 'Raids', fields: [
        { id: 'boss', kind: 'button', name: 'Raid Boss', text: boss ? `${raidName(boss.key)}, level ${boss.level}` : '', label: 'Send away', off: boss ? undefined : 'None is here.', ask: 'Send it away without a fight? It gives no reward.', set: () => { player.raid.boss = null; return 'The Raid Boss is gone.'; } },
        { id: 'relief', kind: 'button', name: 'Raid Boss of a companion', label: 'Send away', off: second ? undefined : 'None is here.', ask: 'Send it away without a fight? It gives no reward.', set: () => { player.raid.relief = null; return 'The Raid Boss is gone.'; } },
        ...levels.map((key, i) => ({ id: `r${i}`, kind: 'number', name: raidName(key), text: 'Level of the next one', value: player.raid.levels[key], min: 1, max: RAID_MAX, set: (v) => { player.raid.levels[key] = v; return `${raidName(key)} comes back at level ${v}.`; } })),
      ] },
    ] };
  }
  return { id: 'limits', name: 'Missions and raids', ic: 'daily', about: () => 'Missions, PvP tries, daily draws, Login Bonus, Raid Bosses', page: (item) => (item ? null : page()) };
};
