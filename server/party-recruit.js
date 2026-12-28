// Who joins the party that the player leads, and who invites the player. Here are the rules; routes-party-ranking.js answers the requests of the
// client's screens for it (docs/notes/server.md#recruiting).
//
// A party starts with three companions, and somebody else asks to join it at once. From then on one of them asks on every other day. The player
// can invite all the others, except the leaders of the other two parties. Whoever has no party always comes, a member of another party only
// while the player's party has gained at least as much Lux this week (wants). Nobody leaves unless the player removes them.
//
// The party keeps in the save, next to its members:
//   asking   [{ index, at, seen }]     requests to join
//   invited  [{ index, at, message }]  invitations without an answer
//   joined   [index]                   who came while the player was not looking, until the game has shown it
//   admins   [index]                   sub-leaders
//   sent     { index: day }            who was sent away last on which day: a request declined, or a member removed
// player.partyOffer { lead, at, day, seen, closed } is the last invitation that the player got.
//
// A world is { player, now, day (of the game), wants(index), tell(kind, ...indexes) (party-chat.js MOMENTS), greet() }.
'use strict';
const { PARTIES, ROSTER_SIZE, partyOf } = require('./bots');
const { dice } = require('./party-chat');

const DECLINE = 1, AUTO = 3; // agreeType, «Approval» in the client; 2 is Manual, and 0 a party from before anybody read it
const START = 3; // companions at the start
const ROOM = 8; // companions that fit in, as many as each of the other two parties has. With all of them the player's party would win every week
const WAITING = 3; // requests at a time
const WEEK = 7; // days before somebody who was sent away asks again, and from one invitation of the player to the next
const MINUTE = 60000;
const ANSWER = [5, 10, 15, 20, 25, 30]; // minutes, until a companion answers an invitation
const OPEN = 72 * 60 * MINUTE; // an invitation, as the client says on its page
const EVERYBODY = Array.from({ length: ROSTER_SIZE }, (_, k) => k + 1);

const WORDS = {
  asking: ['May I join your party?', 'Is there room for one more?', 'I would like to play with you!'],
  joined: ['Thanks for having me!', 'I am glad to be here!', 'Let us win this week!'],
  offer: ['Come and join us!', 'We could use your help!', 'Would you like to join our party?'],
};
/** what somebody writes along with it, always the same */
const words = (kind, index) => dice(index)(WORDS[kind]);

const leads = (player) => Boolean(player.party && !player.party.host);
const apart = (a, b, span) => Math.abs(a - b) >= span; // so a clock that is set back does not make anybody wait for longer
const without = (list, index) => list.filter((x) => (x.index ?? x) !== index);

/** no room for one more; whoever is invited has a place already */
const full = ({ members, invited }) => members.length + invited.length >= ROOM;

/** the companions that the player can invite, first those without a party */
function free({ members, asking, invited }) {
  const taken = new Set([...PARTIES.slice(1), ...members, ...[...asking, ...invited].map(({ index }) => index)]);
  const inParty = (index) => partyOf(index, members) > 0;
  return EVERYBODY.filter((index) => !taken.has(index)).sort((a, b) => inParty(a) - inParty(b));
}

/** a companion joins; news: the player did not just do it, so the game has to tell */
function join({ player: { party }, tell }, index, news = false) {
  party.asking = without(party.asking, index);
  party.invited = without(party.invited, index);
  party.members.push(index);
  if (news) party.joined.push(index);
  tell('joined', index);
}

/** the player declines a request or removes a member */
function sendAway({ player: { party }, day }, index) {
  for (const list of ['members', 'asking', 'joined', 'admins']) party[list] = without(party[list], index);
  party.sent[index] = day;
}

/** somebody asks to join */
function ask({ player: { party }, now, day, wants }, pick) {
  if (party.agreeType === DECLINE || party.asking.length >= WAITING) return;
  const ready = free(party).filter((index) => (!(index in party.sent) || apart(day, party.sent[index], WEEK)) && wants(index));
  if (ready.length) party.asking.push({ index: pick(ready), at: now });
}

/** a new party of the player, or one from before there was any recruiting: that one keeps its members */
function found(world) {
  const { player: { party }, day, greet } = world;
  Object.assign(party, { asking: [], invited: [], joined: [], admins: [], sent: {} });
  if (!party.members?.length) {
    party.members = EVERYBODY.filter((index) => partyOf(index) === 1).slice(0, START);
    greet();
  }
  ask(world, dice(day));
}

/** What has happened in the party that the player leads since the last look; to be called before anything of it is shown. Returns whether it changed */
function settle(world) {
  const { player: { party }, now, wants, tell } = world, isNew = !party.asking;
  if (isNew) found(world);
  const before = party.members.length;
  const answered = party.invited.filter(({ index, at }) => apart(now, at, MINUTE * dice(Math.floor(at / MINUTE) + index)(ANSWER))).map(({ index }) => index);
  const refused = answered.filter((index) => !wants(index));
  party.invited = party.invited.filter(({ index }) => !refused.includes(index));
  for (const index of answered) if (!refused.includes(index)) join(world, index, true);
  if (party.agreeType === AUTO) for (const { index } of party.asking) if (!full(party)) join(world, index, true);
  if (refused.length) tell('refused', ...refused);
  return isNew || answered.length > 0 || party.members.length > before;
}

/** a new day of the game: somebody may ask to join, or another party invites a player who leads none */
function newDay(world) {
  const { player, now, day } = world, pick = dice(day);
  if (leads(player)) {
    if (player.party.asking && pick([true, false])) ask(world, pick);
  } else if (!player.partyOffer || apart(day, player.partyOffer.day, WEEK)) {
    player.partyOffer = { lead: pick(PARTIES.slice(1).filter((lead) => lead !== player.party?.host)), at: now, day };
  }
}

/** the invitation that the player can still answer, or null */
function offerTo({ player, now }) {
  const { party, partyOffer: offer } = player;
  return offer && !offer.closed && !leads(player) && offer.lead !== party?.host && !apart(now, offer.at, OPEN) ? offer : null;
}

module.exports = { AUTO, words, leads, full, free, join, sendAway, settle, newDay, offerTo };
