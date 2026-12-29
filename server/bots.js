'use strict';
const { mulberry32, buildDecks, slotFits, TIERS, pickLook } = require('./pvp-opponents');
const { statsAt } = require('./medal-level');

const BOT_BASE = 200000;
const BOT_MEDAL_BASE = 8200000; // reserve 100 ids per bot for its medal and traits
const BOT_KB_BASE = 7200000;
const BOT_PARTY_BASE = 300000;
const ROSTER_SIZE = 24;
const COLLECTOR = { name: 'Collector', text: 'Loves lending a favorite Medal.', activity: 'support' };
const VANGUARD = { name: 'Vanguard', text: 'Always up for a raid boss fight.', activity: 'raid' };
const GUIDE = { name: 'Guide', text: 'Likes leading the way in Union Cross.', activity: 'cross' };
// Invented names distinct from the PvP opponents, and what each of them says in their profile and in the bubble at home. The bubble draws two
// lines and leaves out the rest: 19 letters fit in a line, narrow ones a few more. Whoever has the name can be a man or a woman, a beginner
// or a veteran
const COMPANIONS = {
  Ansel: [GUIDE, 'What a view! Worth the climb.'], Brisa: [COLLECTOR, 'Light as a breeze!'],
  Cadoc: [VANGUARD, 'Always up for a good fight!'], Delphi: [COLLECTOR, 'I knew you would come by.'],
  Eamon: [GUIDE, 'I will watch your back.'], Faye: [COLLECTOR, 'A little magic helps!'],
  Garrick: [GUIDE, 'The world is my stage!'], Hollis: [GUIDE, 'I know every tree in these woods.'],
  Isolde: [COLLECTOR, 'Legends start small.'], Jarek: [VANGUARD, 'Strong today, stronger tomorrow!'],
  Kestrel: [GUIDE, 'I see everything from up here.'], Linnea: [COLLECTOR, 'There is always time for flowers.'],
  Marek: [VANGUARD, 'Ready when you are!'], Nyra: [VANGUARD, 'The night is still young.'],
  Osric: [GUIDE, 'After you, my friend!'], Petra: [VANGUARD, 'Solid as a rock.'],
  Rurik: [GUIDE, 'New shores are calling!'], Sable: [COLLECTOR, 'Black goes with everything.'],
  Thane: [VANGUARD, 'My word is my bond.'], Ulla: [COLLECTOR, 'Where there is a will...'],
  Varek: [VANGUARD, 'Less talk, more Lux!'], Wynn: [VANGUARD, 'Win or lose, have fun!'],
  Yara: [COLLECTOR, 'Go with the flow.'], Zephyr: [GUIDE, 'I follow the west wind.'],
};
const NAMES = Object.keys(COMPANIONS);
const personality = ({ name }) => COMPANIONS[name][0];
const UNIONS = ['Ursus', 'Anguis', 'Unicornis', 'Vulpes', 'Leopardus']; // unionId 1-5
const UNION_COLOURS = ['#2c7a83', '#5a5ea6', '#a8221b', '#c8447d', '#68682a']; // of their emblems, dark enough for white letters
const SURFACES = ['support', 'ranking', 'profile', 'party', 'chat', 'raid', 'relief', 'cross'];

function on(surface, env = process.env) {
  const value = env.KHUX_BOTS;
  if (value === '0' || !SURFACES.includes(surface)) return false;
  return !value || value === '1' || value.split(',').some((s) => s.trim() === surface);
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
    const index = j + 1, all = UNIONS.length, turn = j % (2 * all);
    return { index, userId: BOT_BASE + index, name, message: COMPANIONS[name][1], seed: ((base >>> 0) * 131 + index * 7919) >>> 0,
      unionId: 1 + ((base >>> 0) + (turn < all ? turn : 2 * all - 1 - turn)) % all, // through the Unions and back: each gets strong and weak ones
      luxFactor: Math.round(600 * Math.pow(0.025, j / (ROSTER_SIZE - 1))) / 100 }; // what they start with, times the player's Lux
  });
}

// What a companion carries grows with their level. A Medal has got up to two levels for each of theirs. After the last level of its rarity it
// evolves into the next Medal of its line, which is never weaker. Where the line ends, or the story has not come to its next Medal yet, the
// levels left over add to the Special Attack and bring Traits. A Keyblade has got an upgrade for every three levels
const MEDAL_LEVELS = 2, EXTRA = 50, KEYBLADE_LEVELS = 3;
const LAST_LEVEL = { 3: 40, 4: 60, 5: 80, 6: 100, 7: 120 }; // of a Medal by rarity; nobody uses one below 3★

/** the Medals of a pool (pvp-opponents.js buildMedalPool) in lines of those that evolve into each other: { id: the last Medal, [rarity]: a Medal
 *  of the pool }; rows: the game's table. Several Medals can evolve into the same one, 99 puppies into 101 Dalmatians, and are one line then */
function medalLines(pool, rows) {
  const next = new Map(rows.filter((r) => r.validEvolve).map((r) => [r.medalId, r.evolveId])), lines = new Map();
  for (const medal of pool) {
    let id = medal.medalId;
    while (next.has(id)) id = next.get(id);
    if (!lines.has(id)) lines.set(id, { id });
    lines.get(id)[medal.rare] ??= medal;
  }
  return [...lines.values()].filter((line) => Object.keys(LAST_LEVEL).some((rare) => line[rare]));
}

/** the Medal that so many levels have made of a line, with its level and what is left over; undefined when the line begins at a higher rarity */
function raise(line, levels) {
  const top = Math.max(...Object.keys(LAST_LEVEL).filter((rare) => line[rare]));
  let rare = 3, level = levels;
  while (rare < top && level > LAST_LEVEL[rare]) level -= LAST_LEVEL[rare++];
  return line[rare] && { ...line[rare], level: Math.min(level, LAST_LEVEL[rare]), over: Math.max(0, level - LAST_LEVEL[rare]) };
}

// What a companion wears is the whole set of one avatar board: the clothes with all their pieces and, in every other set, the hair that belongs
// to them. It is a set that a player of their level could have got by the time the story has come to, and that nobody else wears. New favourites
// come after every SEASON weeks of the story, for each of them in a week of their own. Gender, face, skin and hair colour never change
const SEASON = 26;

/** what there is to wear, by gender: { sets: [{ body, hair }], hairs: [{ id }] }, each with the level or the day that opens it. rows: the game's
 *  table avatarParts; boards: [{ ids: the parts that an avatar board gives, level: a level that opens it, from: or the day of its first sale }] */
function wardrobe(rows, boards) {
  const parts = new Map(rows.filter((r) => r.status === 1).map((r) => [r.avatarPartsId, r])), all = { 1: { sets: [], hairs: [] }, 2: { sets: [], hairs: [] } };
  for (const { ids, level, from } of boards) {
    const given = ids.map((id) => parts.get(id)).filter(Boolean);
    for (const gender of [1, 2]) {
      const [body, hair] = [2, 3].map((type) => given.find((r) => r.partsType === type && r.gender === gender));
      if (body) all[gender].sets.push({ body, hair: hair?.avatarPartsId, level, from });
      else if (hair) all[gender].hairs.push({ id: hair.avatarPartsId, level, from });
    }
  }
  return all;
}

/** the avatars of all companions, in the order of the list. The last ones start with the lowest level, so with the fewest sets: they choose first.
 *  ctx: pvpOpponentCtx of the server with wardrobe and date (the day the story has come to) */
function dress(list, ctx, ownAvatar) {
  if (![1, 2].some((g) => ctx.parts?.[g]?.[2]?.length)) return list.map(() => ownAvatar);
  const worn = new Set(), week = Date.parse(ctx.date) / 86400000 / WEEK; // worn: names, because many sets are there for both genders
  return [...list].reverse().map((bot) => {
    const person = pickLook(mulberry32(bot.seed * 13 + 5), ctx.parts), { sets, hairs } = ctx.wardrobe[person.gender];
    const open = ({ level, from }) => level <= bot.level || from <= ctx.date;
    const liked = favourites(bot, sets.filter(open), ({ body }) => body.avatarPartsId, Math.floor((week + bot.index) / SEASON));
    const { body, hair } = (liked.find(({ it }) => !worn.has(it.body.name)) || liked[0]).it;
    worn.add(body.name);
    return { ...ownAvatar, ...person, bodyPartsId: body.avatarPartsId, accessoriesPartsIds: body.validSetCloth ? body.setCloth : [],
      hairPartsId: hair ?? favourites(bot, hairs.filter(open), (style) => style.id)[0].it.id };
  }).reverse();
}

/** what a companion likes, the best first; always the same for them, until a new season */
const favourites = (bot, list, idOf, season = 0) => list.map((it) => ({ it, liking: chance(bot.seed + season, idOf(it)) })).sort((a, b) => b.liking - a.liking);

// A title is two words and a plate. The game's table does not say where a word goes: one for somebody or something goes second, any other goes
// first, as in «Crimson Captain» and «Curious Witch»
const SECOND = new Set(('Doctor|Magician|Captain|Rival|King|Foreteller|Moogle|Seer|Hades|Queen|Beauty|Vanquisher|Legion|Leader|Veteran|Ace|Hero|Master'
  + '|Boy|Girl|Superstar|Best Friend|Witch|Machine|Mechanic|Robot|Papa|Mama|No. XIII|Uncle|Aunty|Bunny|Santa|Nick|Judy|Sire|Maid|Dude|Child|Number 13'
  + '|Nobody|Nightmare|Party Animal|Beast|King of the Sea|Mermaid|Gentleman|Lady|Munnyonaire|Leading Lady|Present|Lone Wolf|Homebody|Terra|Ventus|Fairy'
  + '|Husband|Wife|Partner|Boyfriend|Girlfriend|Version|Memories|Charm|Researcher|Smasher|Nurse|Souvenir|Clothes Horse|Seven Wonders|Munny Pouch'
  + '|Ship Captain|Sea Captain|Dreamer of Cats|Werewolf|Shapeshifter|Messenger|Head Honcho|Prez|Fawn|Bunny Rabbit|Student|Waterboy|Dragon|Conqueror'
  + '|Swordsman|Gladiator|Brawler|Dessert|Cowboy|Sheep Herder|Genius|Bandit|Scarer|Curiosity|Newcomer|Outsider|Scaredy-Cat|Movie Star|Upcoming Master'
  + '|Boy Genius|Guitarist|Skeleton|Companion|Casual Dude|Casual Chick|Reindeer|Santa Claus|Chocolatier|Sweetie|Cutie|Monsters|Easter Egg|Paragon'
  + '|Today\'s Hero|Committee Head|Rai|Fuu|Trio|Peace Bearer|Popstar|Cupid|Magic Mirror|Toy Soldier|Toy Wizard|Sweet Princess').split('|'));
const UNUSED = new Set('Child of|Day of|Spirit of|Heir of|Formerly of|of Hearts|Trick Or|Extremely|Let\'s Build|A Snowman|Both of Us|Hag'.split('|')); // half a title, or rude
const GENDER = { King: 1, Queen: 2 }; // the outfits bring the right ones, a story quest gives these two to everybody

const LETTERS = 25; // as many always fit on a plate; the game cuts off the last word of a title that is too wide

/** the title of a companion or a PvP opponent: the word that comes with the outfit, or else the one they like best of those they have got on the
 *  way, on its plate, and the best one that fits beside it. words: [{ id, name, board: the parts that an avatar board gives, quest: or a story
 *  quest, level: or a level }] */
function title(bot, { gender, bodyPartsId }, words) {
  const all = words.filter(({ name }) => !UNUSED.has(name) && (GENDER[name] ?? gender) === gender);
  const got = favourites(bot, all.filter(({ quest, level }) => quest <= bot.quest || level <= bot.level), ({ id }) => id).map(({ it }) => it);
  const best = [...all.filter(({ board }) => board?.includes(bodyPartsId)), ...got], [main] = best, goesSecond = (word) => SECOND.has(word?.name);
  const other = best.find((word) => goesSecond(word) !== goesSecond(main) && main.name.length + 1 + word.name.length <= LETTERS);
  const [first, second] = goesSecond(main) ? [other, main] : [main, other];
  return { titleLeftId: first?.id ?? 0, titleRightId: second?.id ?? 0, titlePlateId: main?.id ?? 0 }; // 0: the game's «None»
}

/** ctx: pvpOpponentCtx of the server with lines (medalLines), words (title) and expAt(medalId, level), the EXP a Medal has when it reaches a level;
 *  userAvatar: what dress gives this companion */
function build(bot, ctx, userAvatar) {
  // the more they like a line of Medals, the more levels it has got, from 70% to all of them
  const own = favourites(bot, ctx.lines, (line) => line.id)
    .map(({ it, liking }) => raise(it, Math.max(1, Math.round(MEDAL_LEVELS * bot.level * (0.7 + 0.3 * liking))))).filter(Boolean)
    .sort((a, b) => b.rare - a.rare || b.level - a.level || b.over - a.over);
  const shared = own.find((m) => m.role === 'attack') || own[0], series = favourites(bot, ctx.keybladeRows, ([first]) => first.category)[0]?.it;
  if (!shared || !series) return null;
  const row = series[Math.min(series.length - 1, Math.floor(bot.level / KEYBLADE_LEVELS))];
  const [deck] = buildDecks(() => 0, own, [row], TIERS.length); // the best first
  if (!deck.includes(shared)) deck[Math.max(0, deck.findIndex((_, slot) => slotFits(shared, row, slot)))] = shared;
  const extra = ({ over }) => Math.floor(over / EXTRA);
  const idOf = (k) => BOT_MEDAL_BASE + bot.index * 100 + 1 + 10 * k, userMedalId = idOf(0);
  const rng = mulberry32(bot.seed), left = ctx.traits.slice(), traits = [];
  const count = Math.min(left.length, shared.traitSlots, extra(shared));
  for (let k = 0; k < count; k++) {
    const tr = left.splice(Math.floor(rng() * left.length), 1)[0];
    const { shuffleSkillId, type } = typeof tr === 'number' ? { shuffleSkillId: tr, type: 1 } : tr;
    traits.push({ userShuffleSkillId: userMedalId + 1 + k, shuffleSkillId, type, getDatetime: ctx.now, userMedalId });
  }
  const medal = (m, id, userShuffleSkills) => ({ userMedalId: id, medalId: m.medalId, number: 1, level: m.level, exp: ctx.expAt(m.medalId, m.level),
    attackUpperNumber: 0, defenseUpperNumber: 0, burstUpperNumber: Math.min(m.burstSteps, extra(m)), lock: 0, upperCost: 0, guiltFactor: 0,
    userSkills: [], userShuffleSkills, getDatetime: ctx.now });
  const userMedal = medal(shared, userMedalId, traits), userMedals = deck.map((m, k) => (m === shared ? userMedal : medal(m, idOf(k + 1), [])));
  let attack = 0, defense = 0;
  for (const m of deck) {
    const stats = statsAt(m, m.level);
    attack += stats.attack;
    defense += stats.defense;
  }
  const keyblade = (medals) => ctx.keybladeElement(row, BOT_KB_BASE + bot.index, 0, medals.map((m) => m.userMedalId), attack, defense);
  return { index: bot.index, userId: bot.userId, name: bot.name, message: bot.message, seed: bot.seed, lux: bot.lux, weekLux: bot.weekLux, level: bot.level,
    quest: bot.quest, unionId: bot.unionId, title: title(bot, userAvatar, ctx.words), keybladeId: row.keybladeId, userAvatar, userMedal, userSkills: [], userKeyblade: keyblade([]),
    deck: { userMedals, userKeyblade: keyblade(userMedals) } }; // the profile, and «View Equipment» of the High Score and the Coliseum board
}

function element(profile, base, partyId = 0) {
  return { ...base, ...profile.title, supportUserId: profile.userId, userName: profile.name, level: profile.level, unionId: profile.unionId,
    keybladeId: profile.keybladeId, partyId, isParty: partyId ? 1 : 0, userMedal: profile.userMedal, userSkills: [], userAvatar: profile.userAvatar };
}

/** how much of `most` a companion does in a battle beside a player of level `own`: all of it from that level on, less below it. It divides
 *  last, so that a whole result stays whole */
const strength = (level, own, most = 1) => Math.min(most, most * level / own);

function raidUser(profile) {
  return { userId: profile.userId, name: profile.name, level: profile.level, userAvatar: profile.userAvatar };
}

// The companions' own progress. It counts in levels: a level costs more Lux the higher it is, so one pace suits a beginner and a veteran.
// need: the Lux at which level 1, 2, 3... begins; a level has a fraction, the part of the way to the next one
function levelAt(lux, need) {
  const level = need.findIndex((n) => n > lux);
  return level < 0 ? need.length : level + (lux - need[level - 1]) / (need[level] - need[level - 1]);
}
function luxAt(level, need) {
  const full = Math.floor(level);
  return full < need.length ? Math.round(need[full - 1] + (level - full) * (need[full] - need[full - 1])) : need[need.length - 1];
}

// The companions form three parties, each named after the one who leads it: 1 to 3 in the roster. A party that the player leads takes the
// place of the first one. Its companions (crew) can come from all three (party-recruit.js), and the rest of the first one has no party then
const PARTIES = [1, 2, 3];
/** the party of a companion, 0: none; crew: the companions in the party that the player leads, undefined when the player leads none */
function partyOf(index, crew) {
  const party = 1 + (index - 1) % PARTIES.length;
  if (!crew) return party;
  return crew.includes(index) ? 1 : party === 1 ? 0 : party;
}
/** the Lux the companions of a party have gained since the week began */
const partyLux = ({ lux, from }, party, crew) => lux.reduce((sum, had, k) => (partyOf(k + 1, crew) === party ? sum + had - from[k] : sum), 0);
/** the place of the player's party among them; the player has gained `gained` that week, and wins a tie */
function partyPlace(state, party, gained, crew) {
  const own = partyLux(state, party, crew) + gained;
  return 1 + PARTIES.filter((other) => other !== party && partyLux(state, other, crew) > own).length;
}

const WEEK = 7; // days, from Monday to Monday; also the most that counts after a break
const NEAR = 20; // as many levels behind the player, a companion gains twice as much; as many ahead, half as much
const chance = (seed, n) => mulberry32((seed + n * 2654435761) >>> 0)(); // 0 to 1, always the same for a companion and a day (or a Medal)
const habit = ({ seed }) => 0.5 + chance(seed, 0); // 0.5 to 1.5: how much somebody plays

// What somebody does on a day for the party they are in with the player. The rates are for a companion who plays as much as most of them do
const DICE = { raid: 1, union: 2, boost: 3 };
const does = (bot, day, what, rate) => chance(bot.seed, day + DICE[what] * 100000) < rate * habit(bot);
/** the Raid Bosses they defeat and the Union Cross quests they complete from one day to another. Eight companions do about four of each in a
 *  week, a quarter of the highest goals of the Weekly Missions */
function deeds(bot, from, to = from) {
  const sum = { raid: 0, union: 0 };
  for (let day = from; day <= to; day++) for (const what of Object.keys(sum)) if (does(bot, day, what, 0.07)) sum[what]++;
  return sum;
}
/** whether they have time for their Lux Boost along with the player's, and whether they use it before the player does (they have time then, too) */
const joinsBoost = (bot, day) => does(bot, day, 'boost', 0.5);
const startsBoost = (bot, day) => does(bot, day, 'boost', 0.05);
/** «Play Style» in a profile, and of the party that somebody leads: 1 Casual, 2 Core, 3 Hardcore */
const playStyle = (bot) => 1 + Math.floor(3 * (habit(bot) - 0.5));

/** Lets the days of the game up to `today` pass for the companions of `state` (player.bots): seed, day (the last one counted), lux (of each, in
 *  the order of the roster), week and from (their Lux when that week began), place and partyPlace (of the player and of the player's party
 *  when the last week ended, none in their first week) and last, the Lux gained in the last week that the player was there for and that is over:
 *  { week, lux (of each), own (the player's), union (the player's unionId) }. player(): lux, need, pace (the levels gained on an average day),
 *  party (which of PARTIES the player is in), crew (partyOf), union, gained(week), the player's Lux of a week, and did(day, lux), which is told
 *  what everybody has gained on each day of a week that the player was there for. Returns false when `today` is counted already */
function advance(state, today, player) {
  if (today <= state.day && today > state.day - WEEK) return false; // a clock further back than that had been wrong before: start from there
  const { lux, need, pace, party, crew, union, gained, did } = player(), list = roster(state.seed), mine = levelAt(lux, need), played = state.week;
  const open = (day) => {
    const week = Math.floor(day / WEEK);
    if (state.week === week) return;
    if (state.from) {
      const own = gained(state.week);
      state.place = 1 + state.lux.filter((theirs) => theirs > lux).length;
      state.partyPlace = party ? partyPlace(state, party, own, crew) : 0;
      if (week === played + 1) state.last = { week: played, lux: state.lux.map((has, k) => has - state.from[k]), own, union };
    }
    Object.assign(state, { week, from: state.lux });
  };
  if (!state.lux) {
    Object.assign(state, { day: today, lux: list.map((bot) => Math.round(Math.max(lux, 100000) * bot.luxFactor)) });
    open(today);
  }
  for (let day = Math.max(state.day, today - WEEK) + 1; day <= today; day++) {
    open(day);
    const before = state.lux;
    state.lux = before.map((had, k) => {
      const level = levelAt(had, need), behind = mine - level, form = 2 * chance(list[k].seed, day);
      return Math.max(had, luxAt(level + pace * habit(list[k]) * form * (behind > 0 ? 1 + behind / NEAR : NEAR / (NEAR - behind)), need));
    });
    if ([played, Math.floor(today / WEEK)].includes(state.week)) did?.(day, state.lux.map((has, k) => has - before[k]));
  }
  state.day = today;
  return true;
}

// Each companion draws independently so that choosing one by name leaves the others in order. For a favourite activity the square root
// of a uniform draw has the same odds as the better of two draws. The first raid helper also brings the relief boss.
function volunteers(others, day, count, surface) {
  if (!count || !others.length) return [];
  const activity = surface === 'relief' ? 'raid' : surface, offset = 1 + SURFACES.indexOf(activity);
  const draws = others.map((bot) => {
    const roll = chance(bot.seed + offset, day);
    return { bot, score: personality(bot).activity === activity ? Math.sqrt(roll) : roll };
  });
  return draws.sort((a, b) => b.score - a.score).slice(0, count).map(({ bot }) => bot);
}

function daily(list, day, count) {
  if (!list.length) return [];
  const start = (day * count) % list.length;
  return Array.from({ length: count }, (_, i) => list[(start + i) % list.length]);
}

const QUESTS = 4; // the story quests that go with a level, as in two saves of a tester: Quest 310 at LV 76, all 979 before LV 296
/** the story quest a companion is at, `last` at most: it follows from their level, and some care more for the story than others */
const questAt = (bot, lux, need, last) => Math.min(last, Math.round(levelAt(lux, need) * QUESTS * (0.75 + 0.5 * chance(bot.seed, 1)))); // day 1 is long past
/** the level that usually goes with a story quest */
const levelOf = (quest) => quest / QUESTS;

module.exports = { BOT_BASE, BOT_MEDAL_BASE, BOT_KB_BASE, BOT_PARTY_BASE, ROSTER_SIZE, NAMES, UNIONS, UNION_COLOURS, SURFACES, PARTIES,
  on, isBot, roster, personality, volunteers, medalLines, wardrobe, dress, title, build, element, strength, raidUser, partyOf, partyLux, partyPlace, advance, deeds, joinsBoost, startsBoost, playStyle, questAt, levelOf, daily };
