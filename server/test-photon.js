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
function rig() {
  const sent = []; const logs = [];
  const h = P.createHandler((...a) => logs.push(a.join(' ')), (buf, port, addr) => sent.push({ buf, port, addr }), '10.0.0.5:5055');
  const rinfo = { address: '1.2.3.4', port: 4000 };
  const send = (cmds) => { sent.length = 0; h.onMessage(datagram(cmds), rinfo); return sent.flatMap((s) => parse(s.buf)); };
  const msgs = (cmds) => cmds.filter((c) => c.type === 6 || c.type === 8).map((c) => P.decodeMessage(c.payload));
  const connect = () => send([cmd(2, 0xff, 1, 1, Buffer.alloc(40))]);
  const ask = (op, params) => msgs(send([cmd(6, 0, 1, ++rig.seq, request(op, params))]));
  rig.seq = 1;
  return { h, logs, send, msgs, connect, ask, peer: () => h.peers.get('1.2.3.4:4000') };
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
const companion = { userId: 200007, name: 'Hollis' };
const local = Buffer.alloc(42);
local.writeBigUInt64LE(1n); local.write('Local', 8); local[41] = 1;
const player = { Qt1D: record(local), QPEA: record(Buffer.alloc(48, 7)), m7Tm: record(Buffer.alloc(44, 3)), LL4A: false, 255: 'Local', extra: 9 };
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

run('no_identity_keeps_room_solo', () => withRoom((r, join) => {
  solo(join());
  assert.deepStrictEqual(r.ask(253, { 244: 7, 245: 'x' }), []);
}));

run('companion_joins_with_distinct_game_identity', () => withRoom((r, join) => {
  r.h.setCompanion(companion);
  const messages = join();
  const [response, self, bot] = messages;
  assert.deepStrictEqual(response.params[252], [1]);
  assert.deepStrictEqual(response.params[249], { 1: player });
  assert.deepStrictEqual(self, { kind: 'EVENT', code: 255, params: { 254: 1, 252: [1], 249: player } });
  assert.deepStrictEqual(messages.slice(1).map((m) => [m.kind, m.code]), [['EVENT', 255], ['EVENT', 255]]);
  assert.strictEqual(bot.params[254], 2);
  assert.deepStrictEqual(bot.params[252], [1, 2]);
  const { Qt1D, ...other } = bot.params[249];
  const bytes = flipRecord(Buffer.from(Qt1D.bytes, 'hex'));
  assert.strictEqual(bytes.readUInt32LE(4), 42);
  assert.strictEqual(bytes.readBigUInt64LE(8), 200007n);
  assert.strictEqual(bytes.toString('utf8', 16), 'Hollis' + '\0'.repeat(28)); // name padding and no pet
  assert.deepStrictEqual(other, { QPEA: player.QPEA, LL4A: false });
  const state = { JT8W1: record(Buffer.alloc(34)) };
  const changes = r.ask(252, { 251: state }).filter((m) => m.code === 253);
  assert.deepStrictEqual(changes.map((m) => m.params), [{ 253: 0, 254: 1, 251: state }]);
  const move = { 244: 3, 245: record(Buffer.alloc(20)) };
  assert.deepStrictEqual(r.ask(253, move), []);
  assert.deepStrictEqual(r.ask(253, move), []);
  r.h.setCompanion(null);
  solo(join());
}));

run('recreated_room_uses_current_companion_with_petless_player', () => withRoom((r, join) => {
  const plain = Buffer.from(local); plain[41] = 0;
  const props = { Qt1D: record(plain), QPEA: player.QPEA, LL4A: true };
  r.h.setCompanion(companion);
  assert.strictEqual(join()[2].params[254], 2);
  r.h.setCompanion({ userId: 200011, name: 'Linnea' });
  const bot = join(props)[2].params[249];
  assert.strictEqual(bot.LL4A, true);
  const bytes = flipRecord(Buffer.from(bot.Qt1D.bytes, 'hex'));
  assert.strictEqual(bytes.readBigUInt64LE(8), 200011n);
  assert.strictEqual(bytes.toString('utf8', 16, 22), 'Linnea');
}));

run('malformed_actor_or_duplicate_identity_keeps_room_solo', () => withRoom((r, join) => {
  r.h.setCompanion(companion);
  const duplicate = Buffer.from(local); duplicate.writeBigUInt64LE(200007n);
  for (const props of [null, 'unknown', {}, { ...player, Qt1D: record(duplicate) }, { ...player, Qt1D: record(local.subarray(1)) },
    { ...player, Qt1D: { bytes: '0000000000000000' + '00'.repeat(42) } }, { ...player, QPEA: record(Buffer.alloc(47)) },
    { ...player, QPEA: 'unknown' }, { ...player, LL4A: 1 }, { ...player, m7Tm: null },
    { ...player, Qt1D: record(Buffer.alloc(42)) }]) solo(join(props));
}));

run('one_seat_keeps_room_solo', () => withRoom((r, join) => {
  r.h.setCompanion(companion);
  solo(join(player, { 255: { byte: 1 } }));
  solo(join(player, { 255: '6' }));
  process.env.KHUX_PHOTON_MAXP = '1';
  solo(join());
  solo(join(player, {}));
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

// Photon answers while the server thread is busy (phone 07-12 / companion 08-12: a /multi/clear of several seconds on a phone held
// the event loop; the client's PING went unanswered, it disconnected and reported 1040 connectionErrorReturn). The emulator runs in
// its own thread: a CONNECT sent while the main thread blocks for 1.5 s is answered at once. The client socket lives in a worker too,
// so the reply time is not delayed by the block either.
async function photonThreadTest() {
  const { Worker } = require('worker_threads');
  const port = 40000 + (process.pid % 20000);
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
  const port = 40000 + (process.pid % 20000);
  const label = thread ? 'worker_companion' : 'socket_companion';
  let listener, timer;
  try {
    process.env.KHUX_PHOTON_THREAD = thread ? '1' : '0';
    delete process.env.KHUX_PHOTON_MAXP;
    process.env.KHUX_BIND_HOST = '127.0.0.1';
    const packet = datagram([cmd(2, 0xff, 1, 1, Buffer.alloc(40)), cmd(6, 0, 1, 2, request(230, { 221: 'tok' })),
      cmd(6, 0, 1, 3, request(226, { 255: 'room1', 249: player }))]);
    const reply = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('no UDP reply')), 2000);
      client.once('message', resolve);
      client.once('error', reject);
      listener = P.startPhoton(port, (_, line) => {
        if (line?.startsWith('listening on udp://')) client.send(packet, port, '127.0.0.1');
      }, '127.0.0.1:' + port);
      assert.strictEqual(listener instanceof require('worker_threads').Worker, thread);
      listener.setCompanion(companion);
    });
    const joins = parse(reply).filter((c) => c.type === 6).map((c) => P.decodeMessage(c.payload)).filter((m) => m.code === 255);
    assert.deepStrictEqual(joins.map((m) => m.params[254]), [1, 2]);
    assert.strictEqual(flipRecord(Buffer.from(joins[1].params[249].Qt1D.bytes, 'hex')).readBigUInt64LE(8), 200007n);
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
