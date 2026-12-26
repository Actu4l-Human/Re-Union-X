// Union Cross companion (KHUX_BOTS surface «cross»): one generated player in the local player's room.
// The WW 4.3.1 client has the whole co-op. It draws a partner, walks it and plays its attacks from what the partner's own client
// sends. This module writes those records from what the local player does (docs/notes/union_cross.md «Companion»).
'use strict';

const UNIT = 256;         // positions are sent in 1/256 of a map unit
const GAP = 100 * UNIT;   // the distance the companion keeps from the player
// An attack in no burst table: the client swings the partner's Keyblade. Not 0: the served table has an empty row 0, the client takes
// it for a Medal, plays no animation and waits for its end (the enemy turn never comes).
const SWING = 1;

// Game records inside Photon byte arrays: u32 seed, u32 length, then the body masked byte by byte from the seed.
function mask(seed, body) {
  const out = Buffer.from(body);
  for (let i = 0; i < out.length; i++) out[i] ^= (Math.imul(seed + i, 0x343fd) + 0x269ec3) >>> 16;
  return out;
}
/** the clear body of a `size` byte record, null for any other value */
function open(value, size) {
  const raw = Buffer.from(value?.bytes || '', 'hex');
  return raw.length === size + 8 && raw.readUInt32LE(4) === size ? mask(raw.readUInt32LE(0), raw.subarray(8)) : null;
}
function seal(body) {
  const seed = Date.now() >>> 0;
  const head = Buffer.alloc(8);
  head.writeUInt32LE(seed, 0);
  head.writeUInt32LE(body.length, 4);
  return { bytes: Buffer.concat([head, mask(seed, body)]).toString('hex') };
}
const halve = (body, at) => body.writeBigUInt64LE(body.readBigUInt64LE(at) / 2n, at);

/**
 * bot: { userId, name, look } (look: the userAvatar fields); player: the actor properties the client joined with.
 * null when those are not readable: the room stays solo.
 */
function createCompanion({ userId, name, look }, player) {
  const self = open(player?.Qt1D, 42), worn = open(player?.QPEA, 48);
  if (!self || !worn || typeof player.LL4A !== 'boolean') return null;
  const playerId = self.readBigUInt64LE(0), id = BigInt(userId);

  // Qt1D: u64 user id, 33 bytes of name, u8 pet (none)
  const card = Buffer.alloc(42);
  card.writeBigUInt64LE(id, 0);
  card.write(name, 8, 32);
  // QPEA: hair, hair colour, face, body, skin, two words of the Keyblade in hand (kept: the player's own), five accessories
  [look.hairPartsId, look.hairColorPartsId, look.facePartsId, look.bodyPartsId, look.skinPartsId].forEach((part, i) => worn.writeInt32LE(part, i * 4));
  for (let i = 0; i < 5; i++) worn.writeInt32LE(look.accessoriesPartsIds[i] || 0, 28 + i * 4);

  let area = -1, at = [0, 0], to = [0, 0];   // where the companion walks from and to

  // JT8W<user id>, 34 bytes: i32 state (0 leaving the area, 1 in battle, 2 on the field, 3 at the goal, 4 loading), i32 enemy,
  // i32 enemy generation, u16 area, u8, u8 boss, i32 x, y, x and y of the walk, u8 walking, i8 facing (-1 looks right).
  // The companion does what the player does, from its own place. It enters an area on the player's spot, the only one known to be
  // walkable (put inside a wall it could not leave), and steps ahead.
  function state(body) {
    if (body.readUInt16LE(12) !== area) {
      area = body.readUInt16LE(12);
      at = [body.readInt32LE(16), body.readInt32LE(20)];
      to = [at[0] - body.readInt8(33) * GAP, at[1]];
    }
    [...at, ...to].forEach((v, i) => body.writeInt32LE(v, 16 + i * 4));
    body[32] = 1;
    return seal(body);
  }

  return {
    properties: { Qt1D: seal(card), QPEA: seal(worn), LL4A: player.LL4A },

    /** the companion's room properties after the player's, or null */
    changes(props) {
      const out = {};
      for (const [key, value] of Object.entries(props)) {
        if (key === `JT8W${playerId}`) {
          const body = open(value, 34);
          if (body) out[`JT8W${id}`] = state(body);
        } else if (key === `vv54${playerId}`) {   // u64 total damage: half, so the player stays the damage MVP
          const body = open(value, 8);
          if (body) { halve(body, 0); out[`vv54${id}`] = seal(body); }
        } else if (key.startsWith('CGSB')) {
          // CGSB<base64 of u64 user id, i32 enemy>, 20 bytes: u32 enemy generation, u64 total damage, u32 attack (burstId), u32.
          // The client plays the increase as the partner's next attack.
          const body = open(value, 20), target = Buffer.from(key.slice(4), 'base64');
          if (!body || target.length !== 12) continue;
          target.writeBigUInt64LE(id, 0);
          halve(body, 4);
          body.writeUInt32LE(SWING, 12);
          body.writeUInt32LE(0, 16);
          out[`CGSB${target.toString('base64')}`] = seal(body);
        }
      }
      return Object.keys(out).length ? out : null;
    },

    /**
     * a support for a player just knocked out, or null. tLFJ<user id>, 12 bytes: i32 knockout number, 7 bytes of time, u8 flags (2: down).
     * tHgM<base64 of u64 helper, u64 player>: i32 knockout number, i32 supports given for it. The player gets up when the supports of all
     * helpers reach the knockout number. The helper is 0, nobody in the room: for one who is, the client plays burst effect 15031, which
     * does not load from our resources, and crashes.
     */
    support(props) {
      const body = open(props[`tLFJ${playerId}`], 12);
      if (!body || !(body[11] & 2)) return null;
      const knockout = body.readInt32LE(0), pair = Buffer.alloc(16), help = Buffer.alloc(8);
      pair.writeBigUInt64LE(playerId, 8);
      help.writeInt32LE(knockout, 0);
      help.writeInt32LE(knockout, 4);
      return { [`tHgM${pair.toString('base64')}`]: seal(help) };
    },

    /** event 3, 20 bytes: i32 x, y, x and y of the walk, u16 area, u8 walking, i8 facing. The companion's walk after the player's, or null */
    walk(value) {
      const body = open(value, 20);
      if (!body || body.readUInt16LE(16) !== area) return null;
      const dx = body.readInt32LE(0) - to[0], dy = body.readInt32LE(4) - to[1];
      const far = Math.hypot(dx, dy);
      if (far <= GAP) return null;
      at = to;
      to = [at[0] + Math.round(dx * (far - GAP) / far), at[1] + Math.round(dy * (far - GAP) / far)];
      [...at, ...to].forEach((v, i) => body.writeInt32LE(v, i * 4));
      body.writeInt8(dx > 0 ? -1 : 1, 19);
      return seal(body);
    },
  };
}

module.exports = { createCompanion };
