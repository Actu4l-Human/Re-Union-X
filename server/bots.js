'use strict';
const { mulberry32, buildDecks, TIERS, pickLook } = require('./pvp-opponents');
const { statsAt } = require('./medal-level');

const BOT_BASE = 200000;
const BOT_MEDAL_BASE = 8200000; // reserve 100 ids per bot for its medal and traits
const BOT_KB_BASE = 7200000;
const BOT_PARTY_BASE = 300000;
const ROSTER_SIZE = 24;
const COMMENT = 'Generated companion';
// Invented names distinct from the PvP opponents.
const NAMES = ['Ansel', 'Brisa', 'Cadoc', 'Delphi', 'Eamon', 'Faye', 'Garrick', 'Hollis', 'Isolde', 'Jarek', 'Kestrel', 'Linnea',
  'Marek', 'Nyra', 'Osric', 'Petra', 'Rurik', 'Sable', 'Thane', 'Ulla', 'Varek', 'Wynn', 'Yara', 'Zephyr'];
const CHAT_LINES = ['Welcome to the party!', 'Nice to see you!', 'Good luck on your quests!', 'Thanks!',
  'Let us take on a raid soon.', 'Great work today!', 'May your heart be your guiding key.',
  'I am grinding Lux this week.', 'Anyone up for Union Cross?', 'See you later!'];
const DEFAULT_ON = ['support', 'ranking', 'profile', 'party', 'chat', 'raid'];
const SURFACES = [...DEFAULT_ON, 'relief', 'cross'];

function on(surface, env = process.env) {
  const value = env.KHUX_BOTS;
  if (value === '0') return false;
  if (!value || value === '1') return DEFAULT_ON.includes(surface);
  return SURFACES.includes(surface) && value.split(',').some((s) => s.trim() === surface);
}

function isBot(userId) {
  const id = Number(userId);
  return id > BOT_BASE && id <= BOT_BASE + ROSTER_SIZE;
}

function roster(seed) {
  const base = Number(seed) || 0;
  const rng = mulberry32(base), names = NAMES.slice();
  for (let j = names.length - 1; j > 0; j--) {
    const k = Math.floor(rng() * (j + 1));
    [names[j], names[k]] = [names[k], names[j]];
  }
  return names.map((name, j) => {
    const index = j + 1;
    return { index, userId: BOT_BASE + index, name, seed: ((base >>> 0) * 131 + index * 7919) >>> 0,
      luxFactor: Math.round(600 * Math.pow(0.025, j / (ROSTER_SIZE - 1))) / 100 };
  });
}

// Use the strongest row of the first Keyblade series and share one attack medal from its deck.
function build(bot, ctx, ownAvatar) {
  const rows = ctx.keybladeRows.map((series) => series[series.length - 1]);
  if (!rows.length || !ctx.pool.length) return null;
  const rng = mulberry32(bot.seed), tier = TIERS[TIERS.length - 1];
  const deck = buildDecks(rng, ctx.pool, rows.slice(0, 1), TIERS.length)[0] || [];
  if (!deck.length) return null;
  const shared = deck.find((m) => m.role === 'attack') || deck[0];
  const userMedalId = BOT_MEDAL_BASE + bot.index * 100 + 1;
  const left = ctx.traits.slice(), traits = [];
  const count = Math.min(left.length, tier.traits[1]);
  for (let k = 0; k < count; k++) {
    const tr = left.splice(Math.floor(rng() * left.length), 1)[0];
    const { shuffleSkillId, type } = typeof tr === 'number' ? { shuffleSkillId: tr, type: 1 } : tr;
    traits.push({ userShuffleSkillId: userMedalId + 1 + k, shuffleSkillId, type, getDatetime: ctx.now, userMedalId });
  }
  const userMedal = { userMedalId, medalId: shared.medalId, number: 1, level: shared.maxLv, exp: 0,
    attackUpperNumber: 0, defenseUpperNumber: 0, burstUpperNumber: tier.sab, lock: 0, upperCost: 0, guiltFactor: 0,
    userSkills: [], userShuffleSkills: traits, getDatetime: ctx.now };
  let attack = 0, defense = 0;
  for (const m of deck) {
    const stats = statsAt(m, m.maxLv);
    attack += stats.attack;
    defense += stats.defense;
  }
  const userKeyblade = ctx.keybladeElement(rows[0], BOT_KB_BASE + bot.index, 0, [], attack, defense);
  const userAvatar = [1, 2].some((g) => ctx.parts?.[g]?.[2]?.length)
    ? { ...ownAvatar, ...pickLook(mulberry32(bot.seed * 13 + 5), ctx.parts) } : ownAvatar;
  return { index: bot.index, userId: bot.userId, name: bot.name, luxFactor: bot.luxFactor, level: 300,
    unionId: 1 + Math.floor(rng() * 5), keybladeId: rows[0].keybladeId, userAvatar, userMedal, userSkills: [], userKeyblade };
}

function element(profile, base, partyId = 0) {
  return { ...base, supportUserId: profile.userId, userName: profile.name, level: profile.level, unionId: profile.unionId,
    keybladeId: profile.keybladeId, partyId, isParty: partyId ? 1 : 0, userMedal: profile.userMedal, userSkills: [], userAvatar: profile.userAvatar };
}

function raidUser(profile) {
  return { userId: profile.userId, name: profile.name, level: profile.level, userAvatar: profile.userAvatar };
}

function luxOf(profile, playerLux) {
  return Math.round(Math.max(Number(playerLux) || 0, 100000) * profile.luxFactor);
}

function daily(list, day, count) {
  if (!list.length) return [];
  const start = (day * count) % list.length;
  return Array.from({ length: count }, (_, i) => list[(start + i) % list.length]);
}

module.exports = { BOT_BASE, BOT_MEDAL_BASE, BOT_KB_BASE, BOT_PARTY_BASE, ROSTER_SIZE, COMMENT, NAMES, CHAT_LINES, SURFACES,
  on, isBot, roster, build, element, raidUser, luxOf, daily };
