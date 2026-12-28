// Party (giocatore senza party, Union Cross/Photon offline: I-056) e classifiche della home
// (Rankings). Azioni di json/server_api.json (docs/notes/server.md#party-ranking).
//
// Classifiche (risposta con la chiave di radice indicata, rankingStatus 2 = elenco, 1/3 = messaggio;
// il client sceglie la richiesta per scheda: propria posizione, prime posizioni o confine):
// - Lux, 129 /ranking/weekly/user (luxRankingWeekly), 130 /ranking/monthly/user
//   (luxRankingMonthly), 131/132 .../own (luxRankingWeeklyOwn/MonthlyOwn), 133 /ranking/lux e
//   134 /ranking/lux/own (luxRanking), 178 /ranking/lux/border (luxRankingBorder):
//   {rankingDatas[], rankingStatus int, rankingTermStart, rankingTermEnd "YYYY-MM-DD HH:MM:SS",
// lastRank int}; elemento = {userData: {user (senza
// nativeTagName), userDetail}, userAvatar, lux uint64,
//   rank int}.
//   Senza la 133: «200 ERROR :133» toccando Rankings (banco 14-10).
// - High score, 135/136/179 (highscoreRanking,...Own,...Border): server/routes-hsc.js (elemento = record completo del giocatore).
// - Party, 137/138/184 (partyRanking,...Own,...Border): rankingDatas, rankingStatus,
//   lastRank, updateTime, nextUpdateTime; row = {party (as in 83), lux uint64, rank uint} (parser at 687548 of the arm64 client).
//   The header (c52ce4) shows the emblem of the Union, the title and the end only when /ranking/reward/check {type 2} names an open
//   ranking: PARTY_RANKING, a row of the `ranking` table (servedMasterRows). A number without a row would crash the client.
// - Coliseum, 139/140/180 (colosseumRanking,...Own,...Border): server/routes-colosseum.js.
// The player and their party win ties with the companions.
//
// Party: 83 /party, 86 /party/member/list, 81 PUT /party/notice e 24 /payment/info hanno gia' uno
// schema verificato (api_responses_ww431.json). Qui:
// - 82 POST /party/login: userParty; party/partyLeader si leggono solo
// se userParty.partyId != 0, isAbsenceLeader int.
// - 87 GET /party/search/active {playStyle, rank, agreeType, memberCount} (fits): partyList[]; vuoto = nessun party da proporre.
// Il crash di Party/Party Search (dopo /party/login) non e' nelle risposte: il client
// carica il layout PartyTopScene_ver131.json, assente da ogni risorsa WW:
// layout originali JP in recon/tools/jp_coco_layouts.txt.
//
// Recruiting (81, 91 to 104): party-recruit.js has the rules, docs/notes/server.md#recruiting what the client does with the answers.
//
// The client looks up the leader in partyUserList. Chain:
// 83 /party, 86 /party/member/list, 81 /party/notice, 84 /party/detail (solo con partyId), 82 /party/login.
// - 79 POST /party/create {name, message, playStyle, agreeType}: userParty, party, firstReward int.
// - party: chatId 1 e chatEndpointUrl = servizio di chat di routes-chat.js (I-210; prima 0 e vuoto, chat non servita).
// - 86 con getDetail: ogni elemento = elemento giocatore + (userKeyblade,
//   userRanking, lastStageId, comment, linkPlatformId, userColosseumRanking/userPvpRanking int, raidHelpNumber).
// - 84 GET /party/detail: {rank uint}, «Party Ranking» in the window of a party.
// - 80 POST /party/update e 85 POST /party/leave: solo userParty.

const { BOT_BASE, BOT_PARTY_BASE, PARTIES } = require('./bots');
const recruit = require('./party-recruit');

const LUX_KEYS = {
  '/ranking/weekly/user': 'luxRankingWeekly', '/ranking/monthly/user': 'luxRankingMonthly',
  '/ranking/weekly/user/own': 'luxRankingWeeklyOwn', '/ranking/monthly/user/own': 'luxRankingMonthlyOwn',
  '/ranking/lux': 'luxRanking', '/ranking/lux/own': 'luxRanking', '/ranking/lux/border': 'luxRankingBorder',
};
// High Score (135/136/179) is answered by routes-hsc.js (Events Part 8 Task 5), the Coliseum (139/140/180) by routes-colosseum.js
// (Coliseum Part 1 Task 3)
const PARTY_KEYS = {
  '/ranking/party': 'partyRanking', '/ranking/party/own': 'partyRankingOwn', '/ranking/party/border': 'partyRankingBorder',
};

const PARTY_RANKING = 2; // the type of the Party tab in /ranking/reward/check, and the number and category of its row

// the requests of recruiting -> whether only the leader of a party can make them
const RECRUIT = {
  '/party/notice': false, '/party/applicant/list': false, '/party/invite/search': false, '/party/invite/list': false,
  '/party/offer/list': false, '/party/offer/agree/170119': false, '/party/offer/reject': false,
  '/party/applicant/agree': true, '/party/applicant/reject': true, '/party/invite/offer/170119': true, '/party/invite/cancel': true,
  '/party/leader/change': true, '/party/admin/appoint': true, '/party/admin/dismiss': true, '/party/member/expel': true,
};

function routePartyRanking(p) {
  if (p === '/party/login') return 'partylogin';
  if (p === '/party/create') return 'partycreate';
  if (p === '/party/application/160310') return 'partyapply';
  if (p === '/party/application/list') return 'partyemptylist';
  if (p in RECRUIT) return 'partyrecruit';
  if (p === '/party/update') return 'partyupdate';
  if (p === '/party/leave') return 'partyleave';
  if (p === '/party') return 'party';
  if (p === '/party/member/list') return 'partymembers';
  if (p === '/party/detail') return 'partydetail';
  if (p === '/party/search/active') return 'partysearch';
  if (LUX_KEYS[p] || PARTY_KEYS[p]) return 'rankinglist';
  return null;
}

// periodo della classifica: settimana o mese in corso (ora del server, "YYYY-MM-DD HH:MM:SS"). I-131: with the 08:00 UTC
// resets of the Weeklies and of the month (clock.weekStartOf/weekEnd, monthEndOf/monthEnd), shown in fake time (serverTimeAt)
function term({ realNow, serverTimeAt, clock }, monthly) {
  const r = realNow();
  const start = monthly ? clock.monthEndOf(clock.monthIndex(r) - 1) : clock.weekStartOf(clock.weekIndex(r));
  const end = monthly ? clock.monthEnd(r) : clock.weekEnd(r);
  return { start: serverTimeAt(start), end: serverTimeAt(end - 1000) };
}

const PARTY_ID = 1;
const FIRST_PARTY_JEWELS = 100;

/** The party of the player as the client takes it: userParty, party (undefined without one) and partyId, the elements of its companions (members)
 *  and which of them leads it (host, undefined when the player does) */
function partyNow({ player, botMembers, botParties, outTime, serverTime, chatUrl }) {
  const now = serverTime(), pt = player.party, flagFirstReward = player.partyFirstRewardDone ? 1 : 0;
  if (!pt) return { partyId: 0, members: [], userParty: { userId: 1, partyId: 0, isJoin: 0, isLeader: 0, isAdmin: 0, flagFirstReward, joinDate: now } };
  const members = Array.isArray(pt.members) && botMembers ? botMembers(pt.members, now, pt.host ? BOT_PARTY_BASE + pt.host : PARTY_ID) : [];
  const host = pt.host && members.find((m) => m.supportUserId === BOT_BASE + pt.host);
  const partyId = host ? BOT_PARTY_BASE + pt.host : PARTY_ID, since = outTime(pt.createDate);
  const party = host ? botParties(now, [pt.host])[0].party : {
    partyId, unionId: player.unionId || 0, rank: 1, name: pt.name, playStyle: pt.playStyle, agreeType: pt.agreeType, message: pt.message, leaderUserId: 1,
    adminUserIds: (pt.admins || []).map((index) => BOT_BASE + index), chatId: 1, chatEndpointUrl: chatUrl || '',
  };
  return {
    partyId, members, host,
    userParty: { userId: 1, partyId, isJoin: 1, isLeader: host ? 0 : 1, isAdmin: 0, flagFirstReward, joinDate: since },
    party: { ...party, memberCount: 1 + members.length, leaderAppointDate: since, newcomerDate: since },
  };
}

/** the party of companions with this number, one of deps.botParties; undefined for any other number */
function botParty({ player, botParties }, now, partyId) {
  const lead = partyId - BOT_PARTY_BASE;
  if (!PARTIES.includes(lead) || (lead === PARTIES[0] && recruit.leads(player))) return;
  return botParties?.(now, [lead])[0];
}

/** the reward of the player's first party ever: 1 when it is paid now */
function firstJoin({ player, addPresent }) {
  if (player.partyFirstRewardDone) return 0;
  player.partyFirstRewardDone = 1;
  addPresent(2, 0, FIRST_PARTY_JEWELS, 'First Party Bonus');
  return 1;
}
/** the player joins a party of companions, one of deps.botParties */
function joinParty(deps, { party: { name, message }, members, leaderIndex }) {
  deps.player.party = { name, message, playStyle: 0, agreeType: 0, createDate: deps.realNow(), members, host: leaderIndex };
  deps.onPartyChange?.();
  const firstReward = firstJoin(deps);
  deps.savePlayer();
  deps.greet?.();
  return firstReward;
}
function leaveParty(deps) {
  console.log(`  [party] sciolto «${deps.player.party.name}»`);
  deps.weeklyLux(); // a week that is over ends first, with the place of this party
  delete deps.player.party;
  deps.onPartyChange?.(); // I-365: leaving drops the Weekly party total
  deps.savePlayer();
}

/** whether a party fits the filters of the search. 0 is «Any», and «Members» is 1 for 1 to 10, 2 for 11 to 20 and 3 for 21 to 29 */
const fits = ({ playStyle, rank, agreeType, memberCount }, filter) =>
  Object.entries({ playStyle, rank, agreeType, memberCount: Math.ceil(memberCount / 10) }).every(([key, is]) => [0, is].includes(Number(filter[key]) || 0));

const NEWS = 3; // new members that the game announces at a time: each gets a window of its own
const LEVELS = 50; // the steps of the level filter: 1 is up to LV 50, 7 everything above LV 300
// Why something cannot be done. The client shows the text in its error window and goes on
const LEADER_ONLY = 'Only the leader of a party can do this.';
const TOO_LATE = 'This is no longer open.\nPlease open the page again.';
const NOT_FREE = 'This player cannot join your party.';
const FULL = 'Your party is full.\nOpen invitations count, too.';
const IN_PARTY = 'Please leave your party first.\nThis invitation stays open.'; // failedStatus has no number for it: 1 is another Union, 2 a full party
const NO_MEMBER = 'This player is not in your party.';
const STAY = 'Your members want you\nto lead this party.';

/** the answer to a request of recruiting, or the text why it cannot be done */
function recruiting(deps, p, body) {
  const { player, recruit: world, outTime } = deps, now = deps.serverTime();
  const own = world && recruit.leads(player) ? player.party : null; // the party that the player leads
  if (RECRUIT[p] && !own) return LEADER_ONLY;
  const { asking, invited } = own || { asking: [], invited: [] };
  const indexOf = (userId) => Number(userId) - BOT_BASE;
  const people = (list) => list.flatMap(({ index }) => deps.botMembers([index], now, 0));
  const current = () => { const { userParty, party } = partyNow(deps); return { userParty, party }; };
  const saved = (answer) => { deps.savePlayer(); return answer; };
  const see = (list) => {
    const fresh = list.filter((x) => !x.seen);
    for (const x of fresh) x.seen = 1;
    if (fresh.length) deps.savePlayer();
  };
  // status: 0 open, 1 accepted, 2 declined or cancelled
  const applicant = ({ index, at }, status = 0) => ({ userId: BOT_BASE + index, partyId: PARTY_ID, message: recruit.words('asking', index), status,
    applicationDate: outTime(at), agreeDate: outTime(at), partyApplicantId: BOT_BASE + index });
  const offer = (userId, partyId, message, at, partyOfferId, status = 0) => ({ userId, partyId, message, status, offerDate: outTime(at), agreeDate: outTime(at), partyOfferId });
  const sent = ({ index, at, message }, status) => offer(BOT_BASE + index, PARTY_ID, message, at, BOT_BASE + index, status);

  const open = world && recruit.offerTo(world), from = open && deps.botParties(now).find((x) => x.leaderIndex === open.lead);
  const received = (status) => offer(1, from.party.partyId, recruit.words('offer', open.lead), open.at, from.party.partyId, status);

  switch (p) {
    case '/party/notice': {
      const joined = own ? own.joined.splice(0, NEWS) : [];
      const answer = { hasNewOffer: from && !open.seen ? 1 : 0, isApply: 0, hasNewApplicant: asking.some((a) => !a.seen) ? 1 : 0, isNewLeader: 0,
        newcomerUsers: joined.flatMap((index) => people([{ index }]).map(({ supportUserId, userName }) => (
          { userName, userId: supportUserId, joinDate: now, message: recruit.words('joined', index) }))) };
      return joined.length ? saved(answer) : answer;
    }
    case '/party/applicant/list':
      see(asking);
      return { partyApplicants: asking.map((a) => applicant(a)), partyUserList: people(asking) };
    case '/party/applicant/agree':
    case '/party/applicant/reject': {
      const asked = asking.find(({ index }) => index === indexOf(body.partyApplicantId)), agreed = p === '/party/applicant/agree';
      if (!asked) return TOO_LATE;
      if (agreed && recruit.full(own)) return FULL;
      if (agreed) recruit.join(world, asked.index);
      else recruit.sendAway(world, asked.index);
      return saved({ ...current(), failedStatus: 0, firstReward: 0, partyApplicant: applicant(asked, agreed ? 1 : 2) });
    }
    case '/party/invite/search': {
      const level = Number(body.level) || 0, found = own ? people(recruit.free(own).map((index) => ({ index }))) : [];
      return { partyUserList: found.filter((m) => !level || Math.min(7, Math.ceil(m.level / LEVELS)) === level) };
    }
    case '/party/invite/offer/170119': {
      const index = indexOf(body.userId), asked = asking.some((a) => a.index === index);
      if (!asked && !recruit.free(own).includes(index)) return NOT_FREE;
      if (recruit.full(own)) return FULL;
      if (asked) recruit.join(world, index); // both want it
      else own.invited.push({ index, at: world.now, message: String(body.message || '') });
      return saved({ failedStatus: 0 });
    }
    case '/party/invite/list':
      return { partyOffers: invited.map((i) => sent(i)), partyUserList: people(invited) };
    case '/party/invite/cancel': {
      const taken = invited.find(({ index }) => index === indexOf(body.partyOfferId));
      if (!taken) return TOO_LATE;
      own.invited = invited.filter((i) => i !== taken);
      return saved({ partyOffer: sent(taken, 2) });
    }
    case '/party/offer/list':
      if (from) see([open]);
      return { partyOffers: from ? [received()] : [], partyList: from ? [{ party: from.party, partyLeader: from.partyLeader }] : [] };
    case '/party/offer/agree/170119':
    case '/party/offer/reject':
      if (from?.party.partyId !== Number(body.partyOfferId)) return TOO_LATE;
      if (player.party && p !== '/party/offer/reject') return IN_PARTY; // a member's screen would show nothing after an answer without an error
      open.closed = 1;
      if (p === '/party/offer/reject') return saved({ partyOffer: received(2) });
      joinParty(deps, from);
      return { ...current(), failedStatus: 0, partyOffer: received(1) };
    case '/party/leader/change':
      return STAY;
    default: { // a member: promote, demote, remove
      const index = indexOf(body.appointId ?? body.dismissId ?? body.expelId);
      if (!own.members.includes(index)) return NO_MEMBER;
      if (p === '/party/member/expel') recruit.sendAway(world, index);
      else own.admins = [...own.admins.filter((i) => i !== index), ...(p === '/party/admin/appoint' ? [index] : [])];
      return saved(current());
    }
  }
}

// deps: send, ret, serverTime, serverTimeAt, realNow, clock, player, userObject, userDetailData, userAvatarData, savePlayer,
// selfElement(now, partyId), keyblade(), recruit (the world of party-recruit.js, null without companions in parties)
function respondPartyRanking(deps, res, kind, p, body) {
  const { send, ret, serverTime, player, recruit: world } = deps;
  const settle = () => { if (world && recruit.leads(player) && recruit.settle(world)) deps.savePlayer(); };
  settle();
  if (kind === 'partyrecruit') {
    const answer = recruiting(deps, p, body || {});
    return typeof answer === 'string' ? send(res, 400, { ret: { ...ret(), error: answer } }) : send(res, 200, { ret: ret(), ...answer });
  }
  if (kind === 'partyemptylist') return send(res, 200, { ret: ret(), partyApplicants: [], partyList: [] }); // 89: a request of the player is answered at once
  const now = serverTime();
  if (kind === 'partysearch') {
    const found = player.party || !deps.botParties ? [] : deps.botParties(now).filter(({ party }) => fits(party, body || {}));
    const partyList = found.map(({ party, partyLeader }) => ({ party, partyLeader }));
    return send(res, 200, { ret: ret(), partyList });
  }
  let firstReward = 0;
  if (kind === 'partycreate') {
    player.party = {
      name: String(body?.name || `${player.name}'s Party`), message: String(body?.message || ''),
      playStyle: Number(body?.playStyle) || 0, agreeType: Number(body?.agreeType) || 0, createDate: deps.realNow(),
    };
    deps.onPartyChange?.(); // I-365: the Weekly party total starts from the creation
    firstReward = firstJoin(deps);
    settle(); // the first companions
    deps.savePlayer();
    console.log(`  [party] creato «${player.party.name}» (playStyle ${player.party.playStyle}, agreeType ${player.party.agreeType})` +
      (firstReward ? `, primo party: ${FIRST_PARTY_JEWELS} jewel nei Presents` : ''));
  }
  let requestedId = 0;
  if (kind === 'partyapply') {
    const id = typeof body?.partyId === 'string' ? Number(body.partyId) : body?.partyId;
    if (Number.isSafeInteger(id) && id > 0) requestedId = id;
    const target = requestedId && !player.party && deps.botParties?.(now).find((x) => x.party.partyId === requestedId);
    if (target) firstReward = joinParty(deps, target);
  }
  if (kind === 'partyleave' && player.party) leaveParty(deps);
  const pt = player.party;
  if (kind === 'partyupdate' && pt && !partyNow(deps).host) {
    for (const k of ['name', 'message']) if (typeof body?.[k] === 'string') pt[k] = body[k];
    for (const k of ['playStyle', 'agreeType']) if (body && k in body) pt[k] = Number(body[k]) || 0;
    deps.savePlayer();
    console.log(`  [party] modificato: ${JSON.stringify(pt)}`);
  }
  const { userParty, party, partyId, members, host } = partyNow(deps);
  const withParty = (o) => (pt ? { ret: ret(), userParty, party, ...o } : { ret: ret(), userParty, ...o });
  if (kind === 'partycreate') return send(res, 200, withParty({ firstReward }));
  if (kind === 'partyapply') {
    // Action 88 reads the applicant even for an immediate join. One local applicant per party makes the ID stable on retry.
    const accepted = !!host && partyId === requestedId;
    const date = accepted ? userParty.joinDate : now;
    const partyApplicant = {
      userId: 1, partyId: requestedId, message: typeof body?.message === 'string' ? body.message : '', status: accepted ? 1 : 0,
      applicationDate: date, agreeDate: date, partyApplicantId: accepted ? partyId : 0,
    };
    if (!accepted) console.log(`  [party] apply refused: partyId ${requestedId}, body keys ${Object.keys(body || {}).join(',')}`);
    return send(res, 200, { ret: ret(), userParty, party: party || {
      partyId: 0, unionId: player.unionId || 0, rank: 0, name: '', playStyle: 0, agreeType: 0, message: '', memberCount: 0,
      leaderUserId: 0, adminUserIds: [], leaderAppointDate: now, newcomerDate: now, chatId: 0, chatEndpointUrl: '',
    }, failedStatus: accepted ? 0 : 1, partyApplicant, firstReward });
  }
  if (kind === 'partyupdate' || kind === 'partyleave') return send(res, 200, withParty({}));
  const leader = () => host || deps.selfElement(now, partyId);
  // the parties by the Lux their members gained this week: the sum of the «Weekly Lux» in their bubbles
  const board = () => {
    const own = party ? [{ party, lux: members.reduce((sum, m) => sum + m.userRanking.lux, deps.weeklyLux()) }] : [];
    return [...own, ...(deps.rivalParties?.(now) || [])].sort((a, b) => b.lux - a.lux).map((row, i) => ({ party: row.party, lux: row.lux, rank: i + 1 }));
  };
  if (kind === 'party' || kind === 'partymembers' || kind === 'partydetail') {
    const id = Number(body?.partyId ?? 0), asked = id === 0 ? partyId : id;
    if (kind === 'partydetail') return send(res, 200, { ret: ret(), rank: board().find((row) => row.party.partyId === asked)?.rank || 0 });
    if (asked !== partyId) {
      const other = botParty(deps, now, asked);
      return send(res, 200, {
        ret: ret(), userParty, party: other?.party,
        ...(kind === 'party' ? { partyLeader: other?.partyLeader } : { partyUserList: other ? deps.botMembers(other.members, now, asked) : [] }),
      });
    }
    if (kind === 'party') return send(res, 200, withParty(pt ? { partyLeader: leader() } : {}));
    const partyUserList = pt ? [{
      ...deps.selfElement(now, partyId),
      userKeyblade: deps.keyblade(), userRanking: { lux: deps.weeklyLux(), rank: deps.luxRank?.() || 1 }, lastStageId: deps.lastStoryQuest(),
      comment: player.comment || '', linkPlatformId: '', userColosseumRanking: deps.colosseumRank?.() || 0, userPvpRanking: deps.pvpRank?.() || 0, raidHelpNumber: player.raid?.helped?.[1] || 0,
    }, ...members] : [];
    return send(res, 200, withParty({ partyUserList }));
  }
  if (kind === 'partylogin') {
    return send(res, 200, pt
      ? withParty({ isAbsenceLeader: 0, partyLeader: leader() })
      : { ret: ret(), userParty, isAbsenceLeader: 0 });
  }
  const t = term(deps, /monthly/.test(p));
  const base = { rankingStatus: 2, rankingTermStart: t.start, rankingTermEnd: t.end, lastRank: 0,
    updateTime: now, nextUpdateTime: t.end };
  if (LUX_KEYS[p]) {
    // userData.user (il client cerca "user" dentro "userData") e userData.userDetail,
    // come in GET /user; con user e userDetail piatti: «200 ERROR:133» (banco 14-10)
    const me = { userData: { user: deps.userObject(now), userDetail: deps.userDetailData() },
      userAvatar: deps.userAvatarData(), lux: player.lux || 0 };
    const rows = [me, ...(deps.botRows ? deps.botRows(now) : [])].sort((a, b) => b.lux - a.lux);
    rows.forEach((row, i) => { row.rank = i + 1; });
    // «Last Week»: the player's place, 0 = none yet; alone on the board it is 1
    return send(res, 200, { ret: ret(), [LUX_KEYS[p]]: { ...base, rankingDatas: rows, lastRank: deps.lastLuxRank ? deps.lastLuxRank() : 1 } });
  }
  const rankingDatas = board();
  return send(res, 200, { ret: ret(), [PARTY_KEYS[p]]: { ...base, rankingDatas, lastRank: rankingDatas.some((row) => row.party !== party) ? deps.lastPartyRank() : 0 } });
}

module.exports = { routePartyRanking, respondPartyRanking, partyNow, LUX_KEYS, PARTY_KEYS, PARTY_RANKING };
