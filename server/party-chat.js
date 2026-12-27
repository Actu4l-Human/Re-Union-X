// What the companions of the player's party write in the party chat: the news of a day (dayNews), a word about what they just did with the
// player (moment) and answers (answer). Every number is their own; server.js collects them and stores the messages (routes-chat.js).
'use strict';
const { mulberry32 } = require('./pvp-opponents');
const { MAX_CHARS } = require('./routes-chat');

const WELCOME = 'Welcome to the party!';

/** picks one of a list by chance, but always the same for the same number: a day, or a message */
function dice(n) {
  const rng = mulberry32((n * 2654435761) >>> 0);
  return (list) => list[Math.floor(rng() * list.length)];
}
const count = (n) => n.toLocaleString('en-US');
const fit = (...texts) => texts.find((text) => text.length <= MAX_CHARS);

// told ({ what: day }, player.bots.told) keeps when something was written about last, so nobody repeats themselves
const RIVALRY = 7; // days before the same companion writes again about who passed whom
const due = (told, what, day, days) => !(what in told) || Math.abs(day - told[what]) >= days;

const NEWS_A_DAY = 2;
const AWAY = 3; // so many days without the player, and the party is glad to have them back
const SMALL_TALK = [true, false, false]; // on one of three days without news
const LAST_WEEK = ['We came 1st last week! Well done!', 'We came 2nd last week. So close!', 'We came 3rd last week. We can do better!'];
// How a companion gets ahead of the player between two days; a tie is the player's, as on the Lux board
const AHEAD = {
  lux: () => ['I just passed you in Lux!', 'My Lux is higher than yours now!'],
  quest: (quest) => [`I am at Quest ${quest} now. Catch up!`, `Quest ${quest}! I am ahead of you now.`],
};
// Round numbers: the step, and the texts about the last one on the way
const ROUND = {
  level: [50, (level) => [`I reached LV ${level}!`, `LV ${level}! I am getting stronger.`]],
  quest: [100, (quest) => [`I made it to Quest ${quest}!`, `Quest ${quest}! The story goes on.`]],
};
const milestones = (who) => Object.entries(ROUND).flatMap(([what, [step, texts]]) => {
  const n = who.now[what] - (who.now[what] % step);
  return n > who.was[what] ? [{ who, texts: texts(n) }] : [];
});
const plural = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
/** what somebody did this week for the Weekly Missions of the party, next to their Lux; '' when that is nothing */
const share = ({ raid, union }) => (raid + union ? `This week: ${plural(raid, 'raid')}, ${plural(union, 'Union Cross run')}.` : '');
const smallTalk = ({ was, now, weekLux, week }) => [
  now.quest > was.quest && `I am at Quest ${now.quest} now. And you?`,
  now.level > was.level && `LV ${now.level} and counting!`,
  now.lux > was.lux && `I gained ${count(weekLux)} Lux this week.`,
  share(week),
].filter(Boolean);

/** The messages of a new day: [{ userId, text }]. crew: the members, their leader first: userId, was and now (lux, level and quest at the last
 *  day counted and today), weekLux and week (bots.deeds); me: the player's name, lux and quest; away: the days since the last one counted;
 *  place: of the party in a week that has just ended, else 0 */
function dayNews({ crew, me, away, place, day, told }) {
  const pick = dice(day), news = [];
  const say = ({ userId }, texts) => news.push({ userId, text: pick(texts) });
  if (away >= AWAY) say(crew[0], ['Welcome back! We missed you.', fit(`Good to see you again, ${me.name}!`, 'Good to see you again!')]);
  if (place) say(crew[0], [LAST_WEEK[place - 1]]);
  for (const [what, texts] of Object.entries(AHEAD)) {
    for (const who of crew) {
      const topic = `${what}/${who.userId}`, passed = who.was[what] <= me[what] && who.now[what] > me[what];
      if (!passed || news.length === NEWS_A_DAY || news.some(({ userId }) => userId === who.userId) || !due(told, topic, day, RIVALRY)) continue;
      told[topic] = day;
      say(who, texts(who.now[what]));
    }
  }
  if (news.length) return news;
  const reached = crew.flatMap(milestones);
  if (reached.length) {
    const { who, texts } = pick(reached);
    say(who, texts);
  } else if (pick(SMALL_TALK)) {
    const who = pick(crew), texts = smallTalk(who);
    if (texts.length) say(who, texts);
  }
  return news;
}

// What the player and a companion just did
const MOMENTS = {
  passed: () => ['You passed me in Lux! Well done!', 'You have more Lux than me now!'],
  help: ({ damage }) => [`I took ${count(damage)} HP off the boss!`, `Your boss lost ${count(damage)} HP to me!`],
  host: () => ['My raid boss is up. Can you help me?', 'I found a raid boss! Come and help!'],
  hosted: () => ['We beat my raid boss! Thank you!', 'My raid boss is gone. Thanks to you!'],
  cross: () => ['That was a good Union Cross run!', 'Union Cross with you is fun!'],
  boost: () => ['My Lux Boost is on. Let us play!', 'I used my Lux Boost. Off we go!'],
  door: ({ joins }) => [joins ? 'Tap Begin Now and I will come with you!' : 'The party room is stuck. Tap Begin Now!'],
  joined: () => ['Hello! I am new here.', 'Hi everyone! Thanks for having me.'],
  refused: ({ names: [first, ...others] }) => [`${[first, ...(others.length > 1 ? [`${others.length} more`] : others)].join(' & ')} said no. We need Lux!`],
};
/** One of `users` (userId, damage, joins, names: of the companions it is about) writes about it: { userId, text }, or null when there is
 *  nothing new to say. Each kind once a day, but an answer to the player's invitations every time */
function moment(kind, users, { day, told }) {
  const pick = dice(day), topic = ({ userId }) => `${kind}/${userId}`;
  const there = kind === 'passed' ? users.filter((u) => due(told, topic(u), day, RIVALRY)) : users;
  if (!there.length || (kind !== 'refused' && !due(told, kind, day, 1))) return null;
  const who = pick(there);
  told[kind] = day;
  if (kind === 'passed') told[topic(who)] = day;
  return { userId: who.userId, text: pick(MOMENTS[kind](who)) };
}

const THIS_WEEK = ['We are 1st this week! Keep it up!', 'We are 2nd this week. We can still win!', 'We are 3rd this week. We need more Lux!'];
const HELP = 5, OK = 4, CHEERFUL = [10, 12, 27]; // stickers of stamp-table.js
const comparison = (mine, theirs) => (theirs > mine ? 'I am ahead of you.' : theirs < mine ? 'You are ahead of me.' : 'Just like you!');
function sticker(who, { said, stamps }) {
  const known = (said.endsWith(`:${HELP}`) ? [OK] : CHEERFUL).filter((id) => stamps.includes(id)); // the client crashes on one it does not know
  return known.length ? known.map((id) => `ISTAMP:TALKS:${id}`) : ['Nice sticker!'];
}
function raids({ userId, raids: helped }, { bossUp, host }) {
  if (userId === host) return ['My raid boss is still up. Help me!'];
  if (bossUp) return ['Your raid boss is waiting. Go for it!'];
  if (host) return ['A raid boss is up. Somebody needs help!'];
  return [helped ? `I helped you in ${plural(helped, 'raid')} so far.` : 'No raid boss yet. Quests bring them out.'];
}
function ownNews({ quest, level, weekLux }) {
  const news = [`I am at Quest ${quest} now.`, `LV ${level}, and still going!`, 'Ask me about raids, Lux or the story.'];
  return weekLux ? [...news, `I gained ${count(weekLux)} Lux this week.`] : news;
}
// What a message is about: the first row that matches it, so a question counts more than a greeting
const TOPICS = [
  [/^istamp:/, sticker],
  [/\b(missions?|weekly|weeklies)\b/, ({ week }) => [share(week) || 'Nothing yet this week. Sorry!']],
  [/\bboosts?\b/, ({ boosts }) => [boosts ? 'Press the button and I will join in!' : 'Not today. Ask me again tomorrow!']],
  [/\b(union cross|co-?op|multiplayer|room)\b/, ({ joins }) => [joins ? 'Open a room and I will join you!' : 'Choose me in Options and I will join.']],
  [/\b(raids?|boss|bosses)\b/, raids],
  [/\b(our|the) party\b|\b(rank|ranks|ranking|rankings|win|winning)\b/, (who, { place }) => [THIS_WEEK[place - 1]]],
  [/\b(lux|levels?|lv|strong)\b/, ({ lux, level }, { me }) => {
    const answer = `LV ${level}. ${comparison(me.lux, lux)}`;
    return [fit(`${count(lux)} Lux, ${answer}`, answer)];
  }],
  [/\b(story|quests?|where are you)\b/, ({ quest }, { me }) => [`Quest ${quest}. ${comparison(me.quest, quest)}`]],
  [/\b(thanks|thank you|thx|ty)\b/, () => ['You are welcome!', 'Anytime!']],
  [/\b(congrats|congratulations|well done|good job|great job|good luck|nice|awesome|gg)\b/, () => ['Thank you!', 'Thanks! You too!']],
  [/\b(bye|good ?night|see (you|ya) (later|soon|tomorrow)|cya)\b/, () => ['See you later!', 'May your heart be your guiding key.']],
  [/\b(hi|hey|hello|hiya|good (morning|evening))\b/, (who, { me }) => [fit(`Hi, ${me.name}!`, 'Hi!'), fit(`Hey, ${me.name}! Good to see you.`, 'Hey! Good to see you.')]],
  [/^(yes|yeah|sure|ok|okay|of course)\b/, () => ['Great!', 'I knew I could count on you!']],
  [/(?:)/, ownNews],
];

/** The answer to `text`, the message number `n` of the chat: { userId, text }. crew: the members: userId, name, lux, level, quest, weekLux,
 *  raids (the number they helped in), joins (whether they come along to Union Cross), week (what they did for the Weekly Missions, bots.deeds)
 *  and boosts (whether they would add their Lux Boost to the player's now). The rest is what an answer can be about: me (the
 *  player's name, lux and quest), place (of the party this week), bossUp (a raid boss of the player), host (whose raid boss waits for the
 *  player, 0 without one) and stamps (the stickers the client knows) */
function answer({ text, n, crew, ...facts }) {
  const pick = dice(n), said = text.toLowerCase(), [, about] = TOPICS.find(([words]) => words.test(said));
  const who = crew.find(({ name }) => new RegExp(`\\b${name}\\b`, 'i').test(text)) || (about === raids && crew.find(({ userId }) => userId === facts.host)) || pick(crew);
  return { userId: who.userId, text: pick(about(who, { ...facts, said })) };
}

module.exports = { WELCOME, dice, dayNews, moment, answer };
