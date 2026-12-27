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
// Only the Lux and the party board include companions. The player and their party win ties.
//
// Party: 83 /party, 86 /party/member/list, 81 PUT /party/notice e 24 /payment/info hanno gia' uno
// schema verificato (api_responses_ww431.json). Qui:
// - 82 POST /party/login: userParty; party/partyLeader si leggono solo
// se userParty.partyId != 0, isAbsenceLeader int.
// - 87 GET /party/search/active: partyList[]; vuoto = nessun party da proporre.
// Il crash di Party/Party Search (dopo /party/login) non e' nelle risposte: il client
// carica il layout PartyTopScene_ver131.json, assente da ogni risorsa WW:
// layout originali JP in recon/tools/jp_coco_layouts.txt.
//
// The client looks up the leader in partyUserList. Chain:
// 83 /party, 86 /party/member/list, 81 /party/notice, 84 /party/detail (solo con partyId), 82 /party/login.
// - 79 POST /party/create {name, message, playStyle, agreeType}: userParty, party, firstReward int.
// - party: chatId 1 e chatEndpointUrl = servizio di chat di routes-chat.js (I-210; prima 0 e vuoto, chat non servita).
// - 86 con getDetail: ogni elemento = elemento giocatore + (userKeyblade,
//   userRanking, lastStageId, comment, linkPlatformId, userColosseumRanking/userPvpRanking int, raidHelpNumber).
// - 84 GET /party/detail: {rank uint}.
// - 80 POST /party/update e 85 POST /party/leave: solo userParty.

const { BOT_BASE, BOT_PARTY_BASE } = require('./bots');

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

function routePartyRanking(p) {
  if (p === '/party/login') return 'partylogin';
  if (p === '/party/create') return 'partycreate';
  if (p === '/party/application/160310') return 'partyapply';
  if (PARTY_EMPTY_LISTS[p]) return 'partyemptylist';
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
// Elenchi del party sempre vuoti (un solo giocatore sul server; schemi del 15-10):
// 89 91 98 con la chiave partyUserList (stringa), 100 102
const PARTY_EMPTY_LISTS = {
  '/party/application/list': { partyApplicants: [], partyList: [] },
  '/party/applicant/list': { partyApplicants: [], partyUserList: [] },
  '/party/invite/search': { partyUserList: [] },
  '/party/invite/list': { partyOffers: [], partyUserList: [] },
  '/party/offer/list': { partyOffers: [], partyList: [] },
};

// deps: send, ret, serverTime, serverTimeAt, realNow, clock, player, userObject, userDetailData, userAvatarData, savePlayer,
// selfElement(now, partyId), keyblade()
function respondPartyRanking(deps, res, kind, p, body) {
  const { send, ret, serverTime, player } = deps;
  if (kind === 'partyemptylist') return send(res, 200, { ret: ret(), ...PARTY_EMPTY_LISTS[p] });
  const now = serverTime();
  if (kind === 'partysearch') {
    const partyList = player.party || !deps.botParties ? [] : deps.botParties(now).map(({ party, partyLeader }) => ({ party, partyLeader }));
    return send(res, 200, { ret: ret(), partyList });
  }
  const noParty = () => ({ userId: 1, partyId: 0, isJoin: 0, isLeader: 0, isAdmin: 0, flagFirstReward: player.partyFirstRewardDone ? 1 : 0, joinDate: now });
  const firstJoin = () => {
    if (player.partyFirstRewardDone) return 0;
    player.partyFirstRewardDone = 1;
    deps.addPresent(2, 0, FIRST_PARTY_JEWELS, 'First Party Bonus');
    return 1;
  };
  let firstReward = 0;
  if (kind === 'partycreate') {
    player.party = {
      name: String(body?.name || `${player.name}'s Party`), message: String(body?.message || ''),
      playStyle: Number(body?.playStyle) || 0, agreeType: Number(body?.agreeType) || 0, createDate: deps.realNow(),
      members: deps.recruits ? deps.recruits() : [],
    };
    deps.onPartyChange?.(); // I-365: the Weekly party total starts from the creation
    firstReward = firstJoin();
    deps.savePlayer();
    deps.greet?.();
    console.log(`  [party] creato «${player.party.name}» (playStyle ${player.party.playStyle}, agreeType ${player.party.agreeType})` +
      (firstReward ? `, primo party: ${FIRST_PARTY_JEWELS} jewel nei Presents` : ''));
  }
  let requestedId = 0;
  if (kind === 'partyapply') {
    const id = typeof body?.partyId === 'string' ? Number(body.partyId) : body?.partyId;
    if (Number.isSafeInteger(id) && id > 0) requestedId = id;
    const target = requestedId && !player.party && deps.botParties?.(now).find((x) => x.party.partyId === requestedId);
    if (target) {
      player.party = { name: target.party.name, message: target.party.message, playStyle: 0, agreeType: 0,
        createDate: deps.realNow(), members: target.members, host: target.leaderIndex };
      deps.onPartyChange?.();
      firstReward = firstJoin();
      deps.savePlayer();
      deps.greet?.();
    }
  }
  if (kind === 'partyleave' && player.party) {
    console.log(`  [party] sciolto «${player.party.name}»`);
    deps.weeklyLux(); // a week that is over ends first, with the place of this party
    delete player.party;
    deps.onPartyChange?.(); // I-365: leaving drops the Weekly party total
    deps.savePlayer();
  }
  const pt = player.party;
  if (pt && !pt.host && !pt.members?.length && kind !== 'partycreate' && kind !== 'partyapply') {
    const recruits = deps.recruits?.();
    if (recruits?.length) {
      pt.members = recruits;
      deps.savePlayer();
      deps.greet?.();
    }
  }
  const members = Array.isArray(pt?.members) && deps.botMembers ? deps.botMembers(pt.members, now, pt.host ? BOT_PARTY_BASE + pt.host : PARTY_ID) : [];
  const host = pt?.host && members.find((m) => m.supportUserId === BOT_BASE + pt.host);
  const partyId = !pt ? 0 : host ? BOT_PARTY_BASE + pt.host : PARTY_ID;
  if (kind === 'partyupdate' && pt && !host) {
    for (const k of ['name', 'message']) if (typeof body?.[k] === 'string') pt[k] = body[k];
    for (const k of ['playStyle', 'agreeType']) if (body && k in body) pt[k] = Number(body[k]) || 0;
    deps.savePlayer();
    console.log(`  [party] modificato: ${JSON.stringify(pt)}`);
  }
  const userParty = pt
    ? { userId: 1, partyId, isJoin: 1, isLeader: host ? 0 : 1, isAdmin: 0, flagFirstReward: player.partyFirstRewardDone ? 1 : 0, joinDate: deps.outTime(pt.createDate) }
    : noParty();
  const party = pt && {
    partyId, unionId: host ? host.unionId : player.unionId || 0, rank: host ? 3 : 1, name: pt.name, playStyle: pt.playStyle,
    agreeType: pt.agreeType, message: pt.message, memberCount: 1 + members.length, leaderUserId: host ? host.supportUserId : 1, adminUserIds: [],
    leaderAppointDate: deps.outTime(pt.createDate), newcomerDate: deps.outTime(pt.createDate), chatId: 1, chatEndpointUrl: deps.chatUrl || '',
  };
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
  if (kind === 'party' || kind === 'partyupdate' || kind === 'partyleave') return send(res, 200, withParty({}));
  if (kind === 'partydetail') return send(res, 200, { ret: ret(), rank: 0 });
  if (kind === 'partymembers') {
    const partyUserList = pt ? [{
      ...deps.selfElement(now, partyId),
      userKeyblade: deps.keyblade(), userRanking: { lux: deps.weeklyLux(), rank: 1 }, lastStageId: deps.lastStoryQuest(),
      comment: player.comment || '', linkPlatformId: '', userColosseumRanking: 0, userPvpRanking: 0, raidHelpNumber: player.raid?.helped?.[1] || 0,
    }, ...members] : [];
    return send(res, 200, withParty({ partyUserList }));
  }
  if (kind === 'partylogin') {
    return send(res, 200, pt
      ? withParty({ isAbsenceLeader: 0, partyLeader: host || deps.selfElement(now, partyId) })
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
  // the parties by the Lux their members gained this week: the sum of the «Weekly Lux» in their bubbles
  const own = party ? [{ party, lux: members.reduce((sum, m) => sum + m.userRanking.lux, deps.weeklyLux()) }] : [];
  const rivals = deps.rivalParties?.(now) || [];
  const rankingDatas = [...own, ...rivals].sort((a, b) => b.lux - a.lux).map((row, i) => ({ party: row.party, lux: row.lux, rank: i + 1 }));
  return send(res, 200, { ret: ret(), [PARTY_KEYS[p]]: { ...base, rankingDatas, lastRank: rivals.length ? deps.lastPartyRank() : 0 } });
}

module.exports = { routePartyRanking, respondPartyRanking, LUX_KEYS, PARTY_KEYS, PARTY_RANKING };
