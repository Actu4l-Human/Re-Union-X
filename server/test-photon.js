// Photon emulator tests (Union Cross, I-056): protocol round trip, handshake, lobby/game responders, encryption, bad input.
//   node server/test-photon.js
'use strict';
const assert = require('assert');
const P = require('./photon');

let failed = 0;
const run = (name, fn) => { try { fn(); console.log(`ok ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message}`); } };

// ---- helpers: build client datagrams, parse server datagrams ----
const cmd = (type, channel, flags, seq, payload) => {
  const h = Buffer.alloc(12);
  h[0] = type; h[1] = channel; h[2] = flags; h.writeUInt32BE(12 + payload.length, 4); h.writeUInt32BE(seq, 8);
  return Buffer.concat([h, payload]);
};
const datagram = (cmds, peerId = 0xffff) => {
  const h = Buffer.alloc(12); h.writeUInt16BE(peerId, 0); h[3] = cmds.length; h.writeUInt32BE(1000, 4); h.writeUInt32BE(7, 8);
  return Buffer.concat([h, ...cmds]);
};
const request = (op, params) => Buffer.concat([Buffer.from([0xf3, 2, op]), P.wParams(params)]);
const parse = (buf) => {
  const out = []; let o = 12;
  const n = buf[3];
  for (let i = 0; i < n; i++) { const len = buf.readUInt32BE(o + 4); out.push({ type: buf[o], channel: buf[o + 1], payload: buf.subarray(o + 12, o + len) }); o += len; }
  return out;
};
// Walk a server message by the WW 4.3.1 client's rules (Protocol16 popType / popArray). The client has no int[] type 'n':
// it returns null for an unknown type without skipping the bytes, so every later parameter of the message is lost.
const SIZES = { '*': 0, b: 1, o: 1, k: 2, i: 4, f: 4, l: 8, d: 8 };
function clientSkip(b, p, type = String.fromCharCode(b[p++])) {
  if (type in SIZES) return p + SIZES[type];
  if (type === 's') return p + 2 + b.readUInt16BE(p);
  if (type === 'x') return p + 4 + b.readInt32BE(p);
  let n = b.readUInt16BE(p); p += 2;
  if (type === 'h') { while (n--) p = clientSkip(b, clientSkip(b, p)); return p; }
  if (type === 'z') { while (n--) p = clientSkip(b, p); return p; }
  if (type === 'y') { const item = String.fromCharCode(b[p++]); while (n--) p = clientSkip(b, p, item); return p; }
  throw new Error(`the client cannot decode type '${type}'`);
}
function clientDecode(payload) {
  if (payload[1] === 3 || payload[1] === 4) {
    let p = payload[1] === 3 ? clientSkip(payload, 5) : 3;
    let n = payload.readUInt16BE(p); p += 2;
    while (n--) p = clientSkip(payload, p + 1);
    assert.strictEqual(p, payload.length, 'the client does not read the whole message');
  }
  return P.decodeMessage(payload);
}
function rig() {
  const sent = []; const logs = [];
  const h = P.createHandler((...a) => logs.push(a.join(' ')), (buf, port, addr) => sent.push({ buf, port, addr }), '10.0.0.5:5055');
  const rinfo = { address: '1.2.3.4', port: 4000 };
  const send = (cmds) => { sent.length = 0; h.onMessage(datagram(cmds), rinfo); return sent.flatMap((s) => parse(s.buf)); };
  const msgs = (cmds) => cmds.filter((c) => c.type === 6 || c.type === 8).map((c) => clientDecode(c.payload));
  const connect = () => send([cmd(2, 0xff, 1, 1, Buffer.alloc(40))]);
  const ask = (op, params) => msgs(send([cmd(6, 0, 1, ++rig.seq, request(op, params))]));
  rig.seq = 1;
  return { h, logs, sent, send, msgs, connect, ask, peer: () => h.peers.get('1.2.3.4:4000') };
}

run('protocol16_round_trip', () => {
  const params = { 255: 'room', 254: 1, 249: { a: 1 } };
  const d = P.decodeMessage(P.opResponse(230, 0, null, params));
  assert.strictEqual(d.kind, 'RESPONSE'); assert.strictEqual(d.op, 230); assert.strictEqual(d.rc, 0);
  assert.deepStrictEqual(d.params, { 255: 'room', 254: 1, 249: { a: 1 } });
  const e = P.decodeMessage(P.eventMsg(255, params));
  assert.strictEqual(e.kind, 'EVENT'); assert.strictEqual(e.code, 255); assert.deepStrictEqual(e.params, d.params);
  // the 3-argument form (op, rc, params) of the plan works too
  assert.deepStrictEqual(P.decodeMessage(P.opResponse(230, 0, params)).params, params);
});

run('connect_handshake', () => {
  const r = rig();
  const cmds = r.connect();
  assert(cmds.some((c) => c.type === 3), 'no VERIFY_CONNECT');
  assert(cmds.some((c) => c.type === 1), 'no ACK');
  const p = r.peer();
  assert(p && p.verified);
  const v = cmds.find((c) => c.type === 3);
  assert.strictEqual(v.payload.readUInt16BE(0), p.id, 'peer id in VERIFY_CONNECT');
});

run('join_lobby', () => {
  const r = rig(); r.connect();
  const m = r.ask(229, { 213: 'lobby' });
  const resp = m.find((x) => x.kind === 'RESPONSE');
  assert(resp && resp.op === 229 && resp.rc === 0);
  const codes = m.filter((x) => x.kind === 'EVENT').map((x) => x.code);
  assert(codes.includes(226) && codes.includes(230), `events ${codes}`);
});

run('join_random_none', () => {
  const r = rig(); r.connect();
  const resp = r.ask(225, {}).find((x) => x.kind === 'RESPONSE');
  assert(resp && resp.rc === 32760, JSON.stringify(resp));
});

// the served party lobby has no Button_LockStart and the 4.3.1 client crashes when it opens; disconnected before, it shows its own
// connection error window (docs/notes/union_cross.md «Begin with Party»)
run('party_room_is_disconnected_before_its_lobby_opens', () => {
  const r = rig(); r.connect();
  const types = (room) => r.send([cmd(6, 0, 1, ++rig.seq, request(225, { 248: { hash: room } }))]).map((c) => c.type);
  assert.deepStrictEqual(types({ ubct: false, Kf2K: false }), [1, 6]); // Begin Now: ACK and response
  assert.deepStrictEqual(types({ T9fo: 300003, ubct: true, Kf2K: false }), [1, 4]); // Begin with Party: ACK and DISCONNECT
});
run('master_redirect_then_join', () => {
  const r = rig(); r.connect();
  const red = r.ask(226, { 255: 'room1' }).find((x) => x.kind === 'RESPONSE');
  assert(red && red.params[230] === '10.0.0.5:5055' && red.params[255] === 'room1', JSON.stringify(red));
  r.ask(230, { 221: 'tok' });
  assert.strictEqual(r.peer().role, 'game');
  const m = r.ask(226, { 255: 'room1', 249: { hash: { 1: 'x' } } });
  const resp = m.find((x) => x.kind === 'RESPONSE');
  assert(resp && resp.rc === 0 && resp.params[254] === 1, JSON.stringify(resp));
  assert(m.some((x) => x.kind === 'EVENT' && x.code === 255), 'no Join event');
});

// Synthetic WW records. Decode the outgoing bytes independently of the server's writer.
function flipRecord(bytes) {
  const seed = bytes.readUInt32LE(0);
  for (let i = 0; i < bytes.length - 8; i++) bytes[i + 8] ^= ((seed + i) * 214013 + 2531011) >>> 16;
  return bytes;
}
function record(body) {
  const bytes = Buffer.alloc(8 + body.length);
  bytes.writeUInt32LE(0x12345678, 0);
  bytes.writeUInt32LE(body.length, 4);
  body.copy(bytes, 8);
  return { bytes: flipRecord(bytes).toString('hex') };
}
const companion = { userId: 200007, name: 'Hollis', look: { gender: 1, hairPartsId: 31, hairColorPartsId: 32, facePartsId: 33, bodyPartsId: 34,
  skinPartsId: 35, accessoriesPartsIds: [36, 37] } };
const crew = ['Hollis', 'Linnea', 'Faye', 'Marek', 'Nyra', 'Osric'].map((name, i) => ({ userId: 200007 + i, name, look: { ...companion.look, hairPartsId: 41 + i } }));
// what a room gets (server.js crossCompany): the companions, each with their share of the player's damage in percent, and the seconds until they help
const company = (bots, rules) => ({ crew: bots.map((bot) => ({ power: 50, ...bot })), help: 5, ...rules });
const local = Buffer.alloc(42);
local.writeBigUInt64LE(1n); local.write('Local', 8); local[41] = 1;
const words = (...n) => { const b = Buffer.alloc(4 * n.length); n.forEach((v, i) => b.writeInt32LE(v, i * 4)); return b; };
const player = { Qt1D: record(local), QPEA: record(words(1, 2, 3, 4, 5, 1025, 6, 7, 8, 9, 10, 11)), m7Tm: record(Buffer.alloc(44, 3)), LL4A: false, 255: 'Local', extra: 9 };
const body = (value) => flipRecord(Buffer.from(value.bytes, 'hex')).subarray(8);
// the player's field state (JT8W) and walk (event 3), as the 4.3.1 client writes them; facing -1 looks right
const field = ({ state = 2, target = -1, area = 0, boss = 0, x, y, facing = -1 }) => {
  const b = Buffer.alloc(34);
  b.writeInt32LE(state); b.writeInt32LE(target, 4); b.writeUInt16LE(area, 12); b[15] = boss;
  b.writeInt32LE(x * 256, 16); b.writeInt32LE(y * 256, 20); b.writeInt8(facing, 33);
  return record(b);
};
const readField = (value) => { const b = body(value); return { state: b.readInt32LE(0), target: b.readInt32LE(4), area: b.readUInt16LE(12), boss: b[15],
  from: [b.readInt32LE(16) / 256, b.readInt32LE(20) / 256], to: [b.readInt32LE(24) / 256, b.readInt32LE(28) / 256], walking: b[32] }; };
const walk = (x, y, toX, toY, area = 0) => {
  const b = Buffer.alloc(20);
  [x, y, toX, toY].forEach((v, i) => b.writeInt32LE(v * 256, i * 4)); b.writeUInt16LE(area, 16); b[18] = 1; b.writeInt8(toX > x ? -1 : 1, 19);
  return record(b);
};
const readWalk = (value) => { const b = body(value); return { from: [b.readInt32LE(0) / 256, b.readInt32LE(4) / 256],
  to: [b.readInt32LE(8) / 256, b.readInt32LE(12) / 256], area: b.readUInt16LE(16), walking: b[18], facing: b.readInt8(19) }; };
// the damage records: CGSB<user, enemy> with the enemy's generation, the total and the attack; vv54<user> with the total
const hit = (user, enemy) => { const b = Buffer.alloc(12); b.writeBigUInt64LE(user); b.writeInt32LE(enemy, 8); return `CGSB${b.toString('base64')}`; };
const damage = (generation, total, attack = 0) => { const b = Buffer.alloc(20); b.writeUInt32LE(generation); b.writeBigUInt64LE(total, 4); b.writeUInt32LE(attack, 12); return b; };
const total = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(n); return b; };
// tLFJ, 12 bytes: i32 knockouts since the last Continue, 7 bytes of time, u8 flags (2: down)
const knockout = (count, down) => ({ tLFJ1: record(Buffer.from([count, 0, 0, 0, 0xe4, 7, 12, 25, 8, 43, 54, down ? 2 : 0])) });
// Never from a companion itself: for a helper in the room the client plays burst effect 15031, which does not load, and crashes
const helpKey = (() => { const pair = Buffer.alloc(16); pair.writeBigUInt64LE(0n); pair.writeBigUInt64LE(1n, 8); return `tHgM${pair.toString('base64')}`; })();
function withTimers(check) {
  const real = global.setTimeout, timers = [];
  global.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return { unref() {} }; };
  try { check(timers); } finally { global.setTimeout = real; }
}
function withRoom(check) {
  const prev = process.env.KHUX_PHOTON_MAXP;
  try {
    delete process.env.KHUX_PHOTON_MAXP;
    const r = rig(); r.connect();
    r.ask(230, { 221: 'tok' });
    check(r, (props = player, room = { 255: { byte: 6 } }) => r.ask(226, { 255: 'room1', 248: room, 249: props }));
  } finally {
    if (prev === undefined) delete process.env.KHUX_PHOTON_MAXP;
    else process.env.KHUX_PHOTON_MAXP = prev;
  }
}
function solo(messages) {
  assert.deepStrictEqual(messages.map((m) => [m.kind, m.params[252]]), [['RESPONSE', [1]], ['EVENT', [1]]]);
  assert.strictEqual(messages[1].code, 255);
}
// what the companions publish after the player's property change: [actor, room properties] of each event 253
const publishedBy = (r, props) => {
  const [response, own, ...rest] = r.ask(252, { 251: props });
  assert.deepStrictEqual([response.kind, response.rc], ['RESPONSE', 0]);
  assert.deepStrictEqual(own, { kind: 'EVENT', code: 253, params: { 253: 0, 254: 1, 251: P.decodeMessage(P.eventMsg(0, { 1: { hash: props } })).params[1] } });
  return rest.map((m) => {
    assert.deepStrictEqual([m.kind, m.code, m.params[253]], ['EVENT', 253, 0]);
    return [m.params[254], m.params[251]];
  });
};
// the companions' walks among messages: [actor, from, to]
const walksIn = (messages) => messages.map((m) => {
  const { from, to, walking } = readWalk(m.params[245]);
  assert.deepStrictEqual([m.kind, m.code, walking], ['EVENT', 3, 1]);
  return [m.params[254], from, to];
});
// a room with these companions, the player at 400, 700. report: the player's walk, sent once a second while a finger is on the screen;
// rest: what follows when no other report comes
const withWalks = (bots, check) => withRoom((r, join) => withTimers((timers) => {
  r.h.setCompanions(company(bots)); join();
  publishedBy(r, { JT8W1: field({ x: 400, y: 700 }) });
  const report = (...at) => { timers.length = 0; return walksIn(r.ask(253, { 244: 3, 245: walk(...at) })); };
  const rest = () => {
    r.sent.length = 0;
    timers.splice(0).forEach(({ fn, ms }) => { assert.ok(ms > 1000 && ms < 2000, `after ${ms} ms`); fn(); });
    return walksIn(r.msgs(r.sent.flatMap((s) => parse(s.buf))));
  };
  check({ r, report, rest, timers });
}));
// the same for a room with one companion: its properties (null: nothing)
const published = (r, props) => {
  const all = publishedBy(r, props);
  if (!all.length) return null;
  assert.deepStrictEqual(all.map(([actor]) => actor), [2]);
  return all[0][1];
};

run('no_companion_keeps_room_solo', () => withRoom((r, join) => {
  solo(join());
  assert.strictEqual(published(r, { JT8W1: field({ x: 400, y: 700 }) }), null);
  assert.deepStrictEqual(r.ask(253, { 244: 3, 245: walk(400, 700, 900, 700) }), []);
}));

run('companion_joins_with_its_own_identity_and_look', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion]));
  const [response, self, bot, ...rest] = join();
  assert.deepStrictEqual(rest, []);
  assert.deepStrictEqual([response.params[252], response.params[249]], [[1], { 1: player }]);
  assert.deepStrictEqual(self, { kind: 'EVENT', code: 255, params: { 254: 1, 252: [1], 249: player } });
  assert.deepStrictEqual([bot.code, bot.params[254], bot.params[252]], [255, 2, [1, 2]]);
  const { Qt1D, QPEA, ...other } = bot.params[249];
  assert.strictEqual(body(Qt1D).readBigUInt64LE(0), 200007n);
  assert.strictEqual(body(Qt1D).toString('utf8', 8), 'Hollis' + '\0'.repeat(28)); // name padding and no pet
  assert.deepStrictEqual(body(QPEA), words(31, 32, 33, 34, 35, 1025, 6, 36, 37, 0, 0, 0)); // the player's Keyblade in hand
  assert.deepStrictEqual(other, { LL4A: false });
}));

run('three_companions_join_one_after_the_other', () => withRoom((r, join) => {
  r.h.setCompanions(company(crew.slice(0, 3)));
  const [response, ...joins] = join();
  assert.deepStrictEqual([response.params[252], response.params[249]], [[1], { 1: player }]);
  assert.deepStrictEqual(joins.map((m) => [m.code, m.params[254], m.params[252]]), [[255, 1, [1]], [255, 2, [1, 2]], [255, 3, [1, 2, 3]], [255, 4, [1, 2, 3, 4]]]);
  assert.deepStrictEqual(joins.slice(1).map((m) => {
    const card = body(m.params[249].Qt1D);
    return [card.readBigUInt64LE(0), card.toString('utf8', 8).replace(/\0+$/, ''), body(m.params[249].QPEA).readInt32LE(0)];
  }), [[200007n, 'Hollis', 41], [200008n, 'Linnea', 42], [200009n, 'Faye', 43]]);
}));

run('the_room_size_limits_the_companions', () => withRoom((r, join) => {
  r.h.setCompanions(company(crew.slice(0, 5)));
  const actors = (room) => join(player, room).slice(1).map((m) => m.params[254]);
  assert.deepStrictEqual(actors({ 255: { byte: 4 } }), [1, 2, 3, 4]);
  assert.deepStrictEqual(actors({ 255: { byte: 2 } }), [1, 2]);
  r.h.setCompanions(company(crew));
  assert.deepStrictEqual(actors({}), [1, 2, 3, 4, 5, 6]); // no limit given: five companions
  assert.deepStrictEqual(actors({ 255: { byte: 0 } }), [1, 2, 3, 4, 5, 6]);
  solo(join(player, { 255: { byte: 1 } }));
  solo(join(player, { 255: '6' }));
  process.env.KHUX_PHOTON_MAXP = '3';
  assert.deepStrictEqual(actors({ 255: { byte: 6 } }), [1, 2, 3]);
}));

run('each_room_takes_the_current_companions', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion]));
  assert.strictEqual(join().length, 3);
  r.h.setCompanions(company([{ ...companion, userId: 200011, name: 'Linnea' }]));
  const bot = body(join()[2].params[249].Qt1D);
  assert.strictEqual(bot.readBigUInt64LE(0), 200011n);
  assert.strictEqual(bot.toString('utf8', 8, 14), 'Linnea');
  r.h.setCompanions(company([]));
  solo(join());
  assert.strictEqual(published(r, { JT8W1: field({ x: 400, y: 700 }) }), null);
}));

// the player's own spot is the only one known to be walkable: a companion put inside a wall cannot leave it
run('companion_enters_every_area_on_the_players_spot_and_steps_ahead', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion])); join();
  const place = (at) => readField(published(r, { JT8W1: field(at) }).JT8W200007);
  assert.deepStrictEqual(place({ state: 4, x: 400, y: 700 }), { state: 4, target: -1, area: 0, boss: 0, from: [400, 700], to: [500, 700], walking: 1 });
  assert.deepStrictEqual(place({ x: 400, y: 700 }), { state: 2, target: -1, area: 0, boss: 0, from: [400, 700], to: [500, 700], walking: 1 });
  assert.deepStrictEqual(place({ area: 1, x: 2700, y: 500, facing: 1 }), { state: 2, target: -1, area: 1, boss: 0, from: [2700, 500], to: [2600, 500], walking: 1 });
}));

// Straight to the player a companion walks into walls, and the client puts a partner right only when it is 512 units off
run('companions_keep_to_the_players_path', () => withWalks(crew.slice(0, 3), ({ report }) => {
  assert.deepStrictEqual(report(400, 700, 900, 700), []); // the player has not left yet
  assert.deepStrictEqual(report(1400, 700, 1500, 700), [[2, [500, 700], [1300, 700]], [3, [480, 700], [1240, 700]], [4, [460, 700], [1180, 700]]]);
  // round a corner: 100, 160 and 220 units behind along the path, not across it
  assert.deepStrictEqual(report(1400, 850, 1400, 1500), [[2, [1300, 700], [1400, 750]], [3, [1240, 700], [1390, 700]], [4, [1180, 700], [1330, 700]]]);
  assert.deepStrictEqual(report(1400, 1450, 1400, 1500), [[2, [1400, 750], [1400, 1350]], [3, [1390, 700], [1400, 1290]], [4, [1330, 700], [1400, 1230]]]);
  assert.deepStrictEqual(report(2000, 400, 2100, 400, 1), []); // the other area's state has not arrived yet
}));

// A tap is one report. After the last one the player still walks to its destination, up to a screen away.
run('companions_close_up_when_the_player_stops', () => withWalks(crew.slice(0, 2), ({ r, report, rest, timers }) => {
  assert.deepStrictEqual(report(400, 700, 1200, 700), []);
  assert.deepStrictEqual(rest(), [[2, [500, 700], [1100, 700]], [3, [480, 700], [1040, 700]]]);
  assert.deepStrictEqual(report(1200, 700, 1200, 1500), []); // the player got there, and so did they
  assert.deepStrictEqual(rest(), [[2, [1100, 700], [1200, 1400]], [3, [1040, 700], [1200, 1340]]]);
  // it did not: they go to their places behind where it is, and no longer count on that destination
  assert.deepStrictEqual(report(1200, 1000, 1200, 1500), [[2, [1200, 900], [1200, 900]], [3, [1200, 840], [1200, 840]]]);
  const [older] = timers;
  assert.deepStrictEqual(report(1200, 1300, 1200, 1500), [[2, [1200, 900], [1200, 1200]], [3, [1200, 840], [1200, 1140]]]);
  r.sent.length = 0; older.fn();
  assert.deepStrictEqual(r.sent, [], 'only the last report counts');
}));

// facing -1 looks right. After a correction the server does not know where they come from: they look where the player does
run('companions_look_where_they_walk', () => withWalks([companion], ({ r, rest, timers }) => {
  const looks = (...at) => { timers.length = 0; return r.ask(253, { 244: 3, 245: walk(...at) }).map((m) => readWalk(m.params[245]).facing); };
  assert.deepStrictEqual(looks(900, 700, 1200, 700), [-1]);
  assert.strictEqual(rest().length, 1); // on to the destination
  assert.deepStrictEqual(looks(1000, 700, 1200, 700), [-1]); // the player is not there yet
  assert.deepStrictEqual(looks(600, 700, 500, 700), [1]);
}));

run('companions_do_not_close_up_on_a_place_the_player_cannot_reach', () => withWalks([companion], ({ r, report, rest }) => {
  report(900, 700, 1600, 700);
  // it has not moved in a second: a wall. The companion is reminded of its place, where the client puts it if a corner stopped it
  assert.deepStrictEqual(report(900, 700, 1610, 700), [[2, [800, 700], [800, 700]]]);
  assert.deepStrictEqual(rest(), []);
  report(1000, 700, 1800, 700);
  const fought = (state, x) => readField(published(r, { JT8W1: field({ state, target: 3, x, y: 700 }) }).JT8W200007);
  assert.deepStrictEqual(fought(1, 1200).to, [1100, 700]);
  assert.deepStrictEqual(rest(), []); // a fight ended the walk
  const { from, to } = fought(2, 1350);
  assert.deepStrictEqual([from, to], [[1350, 700], [1250, 700]]); // after it the companion comes from beside the player
}));

run('companions_enter_an_area_side_by_side', () => withRoom((r, join) => {
  r.h.setCompanions(company(crew.slice(0, 3))); join();
  const place = (at) => publishedBy(r, { JT8W1: field(at) }).map(([actor, props], i) => {
    assert.deepStrictEqual(Object.keys(props), [`JT8W${crew[i].userId}`]);
    const { from, to } = readField(Object.values(props)[0]);
    return [actor, from, to];
  });
  assert.deepStrictEqual(place({ x: 400, y: 700 }), [[2, [400, 700], [500, 700]], [3, [400, 700], [480, 700]], [4, [400, 700], [460, 700]]]);
  assert.deepStrictEqual(place({ area: 1, x: 2700, y: 500, facing: 1 }), [[2, [2700, 500], [2600, 500]], [3, [2700, 500], [2620, 500]], [4, [2700, 500], [2640, 500]]]);
}));

run('every_companion_deals_half_of_the_players_damage', () => withRoom((r, join) => {
  r.h.setCompanions(company(crew.slice(0, 3))); join();
  const out = publishedBy(r, { [hit(1n, 12)]: record(damage(3, 9001n, 10566)), vv541: record(total(9001n)) });
  assert.deepStrictEqual(out.map(([actor, props]) => [actor, Object.fromEntries(Object.entries(props).map(([k, v]) => [k, body(v)]))]),
    [[2, 200007n], [3, 200008n], [4, 200009n]].map(([actor, id]) => [actor, { [hit(id, 12)]: damage(3, 4500n, 1), [`vv54${id}`]: total(4500n) }]));
}));

run('companion_fights_the_same_enemy_for_half_the_damage', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion])); join();
  published(r, { JT8W1: field({ x: 400, y: 700 }) });
  assert.deepStrictEqual(readField(published(r, { JT8W1: field({ state: 1, target: 12, boss: 1, x: 420, y: 700 }) }).JT8W200007),
    { state: 1, target: 12, area: 0, boss: 1, from: [420, 700], to: [500, 700], walking: 1 });
  const out = published(r, { [hit(1n, 12)]: record(damage(3, 9001n, 10566)), [hit(1n, 13)]: record(damage(0, 50n)), vv541: record(total(9051n)) });
  assert.deepStrictEqual(Object.keys(out).sort(), [hit(200007n, 12), hit(200007n, 13), 'vv54200007'].sort());
  // a Keyblade swing, never the player's Medal: attack 1 is in no burst table. Attack 0 is an empty row there, which hangs the client's turn
  assert.deepStrictEqual(body(out[hit(200007n, 12)]), damage(3, 4500n, 1));
  assert.deepStrictEqual(body(out[hit(200007n, 13)]), damage(0, 25n, 1));
  assert.deepStrictEqual(body(out.vv54200007), total(4525n));
  assert.strictEqual(readField(published(r, { JT8W1: field({ state: 3, x: 900, y: 700 }) }).JT8W200007).state, 3); // the goal
}));

// The client waits 30 s for a partner, then opens its Continue window. The player gets up when the supports for this knockout reach the
// knockout number.
run('companion_helps_a_knocked_out_player_up', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion])); join();
  withTimers((timers) => {
    const helpAfter = (props) => {
      assert.strictEqual(published(r, props), null); // not at once
      assert.strictEqual(timers.length, 1);
      const { fn, ms } = timers.pop();
      assert.ok(ms > 0 && ms < 30000, `after ${ms} ms`);
      r.sent.length = 0; fn();
      return r.msgs(r.sent.flatMap((s) => parse(s.buf))).map((m) => {
        assert.deepStrictEqual([m.kind, m.code, m.params[253], m.params[254]], ['EVENT', 253, 0, 2]);
        return Object.fromEntries(Object.entries(m.params[251]).map(([k, v]) => [k, body(v)]));
      });
    };
    assert.deepStrictEqual(helpAfter(knockout(1, true)), [{ [helpKey]: words(1, 1) }]);
    assert.strictEqual(published(r, knockout(1, false)), null); // up again
    assert.strictEqual(timers.length, 0);
    assert.deepStrictEqual(helpAfter(knockout(2, true)), [{ [helpKey]: words(2, 2) }]);
    published(r, knockout(3, true));
    r.h.setCompanions(null); join(); // another room before the help arrives
    r.sent.length = 0; timers.pop().fn();
    assert.deepStrictEqual(r.sent, []);
  });
}));

run('three_companions_send_one_support', () => withRoom((r, join) => {
  r.h.setCompanions(company(crew.slice(0, 3))); join();
  withTimers((timers) => {
    assert.deepStrictEqual(publishedBy(r, knockout(2, true)), []);
    r.sent.length = 0;
    timers.forEach(({ fn }) => fn());
    const help = r.msgs(r.sent.flatMap((s) => parse(s.buf)));
    assert.deepStrictEqual(help.map((m) => [m.code, m.params[254], Object.keys(m.params[251])]), [[253, 2, [helpKey]]]);
    assert.deepStrictEqual(body(help[0].params[251][helpKey]), words(2, 2));
  });
}));

run('the_chosen_strength_of_the_companions', () => {
  // [percent, the player's damage, a companion's]: always less than the player, who stays the damage MVP
  for (const [power, mine, theirs] of [[25, 9001n, 2250n], [75, 9001n, 6750n], [100, 9001n, 9000n], [100, 1n, 0n], [100, 0n, 0n]]) withRoom((r, join) => {
    r.h.setCompanions(company([{ ...companion, power }])); join();
    const out = published(r, { [hit(1n, 12)]: record(damage(3, mine)), vv541: record(total(mine)) });
    assert.deepStrictEqual([body(out[hit(200007n, 12)]), body(out.vv54200007)], [damage(3, theirs, 1), total(theirs)], `${power}% of ${mine}`);
  });
});

run('each_companion_deals_a_share_of_their_own', () => withRoom((r, join) => {
  r.h.setCompanions(company([{ ...crew[0], power: 75 }, { ...crew[1], power: 14 }])); join();
  const out = publishedBy(r, { [hit(1n, 12)]: record(damage(3, 9001n)), vv541: record(total(9001n)) });
  assert.deepStrictEqual(out.map(([actor, props], i) => [actor, body(props[hit(BigInt(200007 + i), 12)]), body(props[`vv54${200007 + i}`])]),
    [[2, damage(3, 6750n, 1), total(6750n)], [3, damage(3, 1260n, 1), total(1260n)]]);
}));

run('the_chosen_time_until_the_companions_help', () => withRoom((r, join) => withTimers((timers) => {
  for (const [help, after] of [[1, [1000]], [20, [20000]], [0, []]]) { // 0: never
    timers.length = 0;
    r.h.setCompanions(company([companion], { help })); join();
    assert.strictEqual(published(r, knockout(1, true)), null);
    assert.deepStrictEqual(timers.map(({ ms }) => ms), after);
  }
})));

run('other_room_traffic_stays_the_players', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion])); join();
  assert.strictEqual(published(r, { YinI: true, JV3j: record(Buffer.alloc(12)), hoKGAQAAAAAAAAABAAAA: record(Buffer.alloc(12)) }), null);
  assert.strictEqual(published(r, { JT8W1: 'bad', vv541: { bytes: 'ff' }, CGSBxx: record(Buffer.alloc(20)) }), null);
  published(r, { JT8W1: field({ x: 400, y: 700 }) });
  for (const message of [{ 244: 7, 245: walk(900, 700, 1400, 700) }, { 244: 3, 245: 'bad' }, { 244: 3 }]) assert.deepStrictEqual(r.ask(253, message), []);
}));

run('unreadable_player_keeps_room_solo', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion]));
  for (const props of [null, 'unknown', {}, { ...player, Qt1D: record(local.subarray(1)) }, { ...player, QPEA: 'unknown' }, { ...player, LL4A: 1 }]) solo(join(props));
}));

run('one_seat_keeps_room_solo', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion]));
  solo(join(player, { 255: { byte: 1 } }));
  solo(join(player, { 255: '6' }));
  process.env.KHUX_PHOTON_MAXP = '1';
  solo(join());
  solo(join(player, {}));
}));

// KHUX_PHOTON_PCHG=0 turns the property events off, and the companion acts only through them
run('no_property_events_keeps_room_solo', () => withRoom((r, join) => {
  r.h.setCompanions(company([companion]));
  process.env.KHUX_PHOTON_PCHG = '0';
  try { solo(join()); } finally { delete process.env.KHUX_PHOTON_PCHG; }
}));

run('encryption_round_trip', () => {
  const a = P.newDh(), b = P.newDh();
  const sa = P.modPow(BigInt('0x' + b.pub.toString('hex')), a.secret, P.PRIME);
  const sb = P.modPow(BigInt('0x' + a.pub.toString('hex')), b.secret, P.PRIME);
  assert.strictEqual(sa, sb);
  const plain = Buffer.from('hello union cross, this is a payload');
  const vs = P.cipherVariants(sa);
  const v = vs[0];
  const back = P.tryDecrypt(v, P.encryptWith(v, plain));
  assert(back && back.pt.equals(plain));
  const other = P.cipherVariants(sb)[0];
  const back2 = P.tryDecrypt(other, P.encryptWith(v, plain));
  assert(back2 && back2.pt.equals(plain), 'other side decrypts');
});

run('bad_datagram', () => {
  const r = rig();
  r.h.onMessage(Buffer.from([1, 2, 3]), { address: '1.2.3.4', port: 4000 });
  assert(r.logs.length >= 1, 'no log line');
  // a truncated command and garbage payload never throw either
  r.connect();
  r.h.onMessage(datagram([cmd(6, 0, 1, 9, Buffer.from([0xf3, 2, 226, 0xff, 0xff, 1]))]), { address: '1.2.3.4', port: 4000 });
  r.h.onMessage(Buffer.alloc(30, 0xff), { address: '1.2.3.4', port: 4000 });
});

// a fragment header announcing a huge message is refused before any allocation; an offset past the total too
const frag = (seq, start, cnt, num, total, off, data) => {
  const h = Buffer.alloc(20); h.writeUInt32BE(start, 0); h.writeUInt32BE(cnt, 4); h.writeUInt32BE(num, 8); h.writeUInt32BE(total, 12); h.writeUInt32BE(off, 16);
  return cmd(8, 0, 1, seq, Buffer.concat([h, data]));
};
run('fragment_limits', () => {
  const r = rig(); r.connect();
  r.send([frag(10, 10, 2, 0, 0x7fffffff, 0, Buffer.alloc(8))]);
  assert.ok(!Object.keys(r.peer().frags || {}).length, 'huge total held');
  r.send([frag(11, 11, 2, 0, 100, 96, Buffer.alloc(8))]);
  assert.ok(!Object.keys(r.peer().frags || {}).length, 'offset past the total held');
  assert.ok(r.logs.some((l) => /rejected/.test(l)), 'not logged');
  // a real two-fragment message still reassembles
  const msg = request(229, { 213: 'x'.repeat(30) });
  const half = Math.ceil(msg.length / 2);
  r.send([frag(12, 12, 2, 0, msg.length, 0, msg.subarray(0, half))]);
  const m = r.msgs(r.send([frag(13, 12, 2, 1, msg.length, half, msg.subarray(half))]));
  assert.ok(m.some((x) => x.kind === 'RESPONSE' && x.op === 229), 'reassembled request not answered');
});

run('fragment_stale_dropped', () => {
  const r = rig(); r.connect();
  const realNow = Date.now; let t = realNow();
  Date.now = () => t;
  try {
    r.send([frag(20, 20, 3, 0, 300, 0, Buffer.alloc(100))]);
    assert.strictEqual(Object.keys(r.peer().frags).length, 1);
    t += 60000;
    r.send([frag(30, 30, 3, 0, 300, 0, Buffer.alloc(100))]);
    assert.deepStrictEqual(Object.keys(r.peer().frags), ['30'], 'stale message kept');
    for (let i = 0; i < 20; i++) r.send([frag(40 + i * 3, 40 + i * 3, 3, 0, 300, 0, Buffer.alloc(100))]);
    assert.ok(Object.keys(r.peer().frags).length <= 8, 'pending messages not capped');
  } finally { Date.now = realNow; }
});

run('peers_capped', () => {
  const r = rig();
  for (let i = 0; i < 200; i++) r.h.onMessage(datagram([cmd(2, 0xff, 1, 1, Buffer.alloc(40))]), { address: '9.9.9.9', port: 1000 + i });
  assert.ok(r.h.peers.size <= P.MAX_PEERS, `peers ${r.h.peers.size}`);
  const realNow = Date.now; const t = realNow();
  Date.now = () => t + 3600000;
  try {
    r.h.onMessage(datagram([cmd(2, 0xff, 1, 1, Buffer.alloc(40))]), { address: '8.8.8.8', port: 1 });
    assert.strictEqual(r.h.peers.size, 1, 'quiet peers kept');
  } finally { Date.now = realNow; }
});

run('send_error_logged', () => {
  const logs = [];
  const sock = { send: (buf, port, addr, cb) => cb(new Error('EHOSTUNREACH')) };
  P.sendLogged(sock, (...a) => logs.push(a.join(' ')))(Buffer.alloc(1), 5, '1.1.1.1');
  assert.ok(logs.length === 1 && /send to 1\.1\.1\.1:5 failed: EHOSTUNREACH/.test(logs[0]) && !/not started/.test(logs[0]), logs[0]);
});

// a port the OS hands out: Windows reserves whole UDP ranges (netsh int ipv4 show excludedportrange protocol=udp)
const freePort = () => new Promise((resolve) => {
  const s = require('dgram').createSocket('udp4');
  s.bind(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// Photon answers while the server thread is busy (phone 07-12 / companion 08-12: a /multi/clear of several seconds on a phone held
// the event loop; the client's PING went unanswered, it disconnected and reported 1040 connectionErrorReturn). The emulator runs in
// its own thread: a CONNECT sent while the main thread blocks for 1.5 s is answered at once. The client socket lives in a worker too,
// so the reply time is not delayed by the block either.
async function photonThreadTest() {
  const { Worker } = require('worker_threads');
  const port = await freePort();
  const sock = P.startPhoton(port, () => {}, '127.0.0.1:' + port);
  try {
    await new Promise((r) => setTimeout(r, 400));   // bind
    const pkt = datagram([cmd(2, 0xff, 1, 1, Buffer.alloc(40))]);
    const client = new Worker(`
      const { parentPort, workerData } = require('worker_threads');
      const s = require('dgram').createSocket('udp4');
      s.on('message', () => { parentPort.postMessage(Date.now()); s.close(); });
      s.send(Buffer.from(workerData.pkt), workerData.port, '127.0.0.1');
      parentPort.postMessage('sent:' + Date.now());`, { eval: true, workerData: { pkt: [...pkt], port } });
    const got = new Promise((resolve) => { let sent = 0; client.on('message', (m) => {
      if (typeof m === 'string') { sent = Number(m.slice(5)); const end = Date.now() + 1500; while (Date.now() < end) { /* busy server */ } }
      else resolve(m - sent);
    }); });
    const ms = await Promise.race([got, new Promise((r) => setTimeout(() => r(Infinity), 4000))]);
    client.terminate();
    if (ms > 600) throw new Error(`Photon reply ${ms} ms after the CONNECT while the server thread was busy (expected < 600)`);
    console.log(`ok photon_answers_while_server_busy (${ms} ms)`);
  } catch (e) { failed++; console.log(`FAIL photon_answers_while_server_busy: ${e.message}`); }
  finally { if (sock && sock.terminate) await sock.terminate(); else if (sock && sock.close) sock.close(); }
}

async function listenerCompanionTest(thread) {
  const env = ['KHUX_PHOTON_THREAD', 'KHUX_PHOTON_MAXP', 'KHUX_BIND_HOST'].map((key) => [key, process.env[key]]);
  const client = require('dgram').createSocket('udp4');
  const port = await freePort();
  const label = thread ? 'worker_companion' : 'socket_companion';
  let listener, timer;
  try {
    process.env.KHUX_PHOTON_THREAD = thread ? '1' : '0';
    delete process.env.KHUX_PHOTON_MAXP;
    process.env.KHUX_BIND_HOST = '127.0.0.1';
    const packet = datagram([cmd(2, 0xff, 1, 1, Buffer.alloc(40)), cmd(6, 0, 1, 2, request(230, { 221: 'tok' })),
      cmd(6, 0, 1, 3, request(226, { 255: 'room1', 249: player }))]);
    const joins = await new Promise((resolve, reject) => {
      const got = [];
      timer = setTimeout(() => reject(new Error('no four Joins over UDP')), 2000);
      client.on('message', (reply) => {
        got.push(...parse(reply).filter((c) => c.type === 6).map((c) => clientDecode(c.payload)).filter((m) => m.code === 255));
        if (got.length >= 4) resolve(got);
      });
      client.once('error', reject);
      listener = P.startPhoton(port, (_, line) => {
        if (line?.startsWith('listening on udp://')) client.send(packet, port, '127.0.0.1');
      }, '127.0.0.1:' + port);
      assert.strictEqual(listener instanceof require('worker_threads').Worker, thread);
      listener.setCompanions(company(crew.slice(0, 3)));
    });
    assert.deepStrictEqual(joins.map((m) => m.params[254]), [1, 2, 3, 4]);
    assert.deepStrictEqual(joins.slice(1).map((m) => body(m.params[249].Qt1D).readBigUInt64LE(0)), [200007n, 200008n, 200009n]);
    console.log(`ok ${label}`);
  } catch (e) { failed++; console.log(`FAIL ${label}: ${e.message}`); }
  finally {
    clearTimeout(timer);
    client.close();
    if (listener?.terminate) await listener.terminate(); else listener?.close();
    for (const [key, value] of env) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

photonThreadTest().then(() => listenerCompanionTest(false)).then(() => listenerCompanionTest(true)).then(() => {
  if (failed) { console.log(`test-photon: ${failed} FAILED`); process.exit(1); }
  console.log('test-photon: OK');
});
