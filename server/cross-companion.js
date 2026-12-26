// Union Cross companions (KHUX_BOTS surface «cross»): generated players in the local player's room.
// The WW 4.3.1 client has the whole co-op. It draws a partner, walks it and plays its attacks from what the partner's own client
// sends. This module writes those records from what the local player does (docs/notes/union_cross.md «Companion»).
'use strict';

const UNIT = 256;         // positions are sent in 1/256 of a map unit
// Formation, by the companion's index from 0: how far behind the player it keeps on its path, and its step ahead when it enters an area
const gapOf = (place) => (100 + 60 * place) * UNIT;
const stepOf = (place) => (100 - 20 * place) * UNIT;
// How far off its place (map units) the client lets a partner be before it puts it there: battleMisc 1309, as server.js serves it.
// Originally 512, too much for a companion: one that a corner stopped stayed behind while the player stood on the next landing.
const STRAY = 300;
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

/**
 * crew: [{ userId, name, look }] (look: the userAvatar fields); power: the percentage of the player's damage each one deals; help: the
 * seconds until they help a knocked-out player, 0 = never; player: the actor properties the client joined with.
 * null when there is no companion or those are not readable: the room stays solo.
 */
function createCompanions({ crew: bots, power, help }, player) {
  if (!bots.length) return null;
  const self = open(player?.Qt1D, 42), worn = open(player?.QPEA, 48);
  if (!self || !worn || typeof player.LL4A !== 'boolean') return null;
  const playerId = self.readBigUInt64LE(0);

  // The player's path through the area: where it was at each report. The companions keep to it: straight to the player they walk into walls.
  let area = -1, path = [];
  let assumed = false; // the end of the path is where the player was going, not a place it reported
  let last = null;     // the player's last report of the walk it is on: { x, y }
  // the player is actor 1; at, to: where the companion walks from and to
  const crew = bots.map(({ userId }, place) => ({ actor: place + 2, id: BigInt(userId), gap: gapOf(place), step: stepOf(place), at: [0, 0], to: [0, 0] }));

  const joins = crew.map(({ actor, id }, place) => {
    const { name, look } = bots[place];
    // Qt1D: u64 user id, 33 bytes of name, u8 pet (none)
    const card = Buffer.alloc(42);
    card.writeBigUInt64LE(id, 0);
    card.write(name, 8, 32);
    // QPEA: hair, hair colour, face, body, skin, two words of the Keyblade in hand (kept: the player's own), five accessories
    [look.hairPartsId, look.hairColorPartsId, look.facePartsId, look.bodyPartsId, look.skinPartsId].forEach((part, i) => worn.writeInt32LE(part, i * 4));
    for (let i = 0; i < 5; i++) worn.writeInt32LE(look.accessoriesPartsIds[i] || 0, 28 + i * 4);
    return { actor, properties: { Qt1D: seal(card), QPEA: seal(worn), LL4A: player.LL4A } };
  });

  // JT8W<user id>, 34 bytes: i32 state (0 leaving the area, 1 in battle, 2 on the field, 3 at the goal, 4 loading), i32 enemy,
  // i32 enemy generation, u16 area, u8, u8 boss, i32 x, y, x and y of the walk, u8 walking, i8 facing (-1 looks right).
  // A companion does what the player does, from its own place. It enters an area and comes out of a fight on the player's spot, the only
  // one known to be walkable (put inside a wall it could not leave). In a new area, with no path behind the player yet, it steps ahead.
  function place(body) {
    const spot = [body.readInt32LE(16), body.readInt32LE(20)], facing = body.readInt8(33);
    last = null;
    if (body.readUInt16LE(12) !== area) {
      area = body.readUInt16LE(12);
      path = [];
      assumed = false;
      for (const c of crew) c.to = [spot[0] - facing * c.step, spot[1]];
    }
    extend(spot);
    for (const c of crew) {
      c.at = spot;
      c.to = behind(c.gap) || c.to;
    }
  }
  function extend(spot, isAssumed = false) {
    if (assumed) path.pop();
    assumed = isAssumed;
    path.push(spot);
  }
  /** the point of the path `gap` before its end, null while the path is shorter */
  function behind(gap) {
    for (let i = path.length - 1; i > 0; i--) {
      const [x, y] = path[i], dx = path[i - 1][0] - x, dy = path[i - 1][1] - y, leg = Math.hypot(dx, dy);
      if (leg >= gap) return [x + Math.round(dx * gap / leg), y + Math.round(dy * gap / leg)];
      gap -= leg;
    }
    return null;
  }
  /** sends the companions on to their places on the path; those that move, or all that have one */
  const follow = (all = false) => crew.filter((c) => {
    const to = behind(c.gap);
    if (!to || (!all && to[0] === c.to[0] && to[1] === c.to[1])) return false;
    c.at = c.to;
    c.to = to;
    return true;
  });
  const writeWalk = (body, { at, to }, offset) => [...at, ...to].forEach((v, i) => body.writeInt32LE(v, offset + i * 4));
  /** turns the player's damage at `at` into a companion's: below the player's own, who stays the damage MVP */
  function share(body, at) {
    const mine = body.readBigUInt64LE(at), part = mine * BigInt(power) / 100n;
    body.writeBigUInt64LE(part && part === mine ? mine - 1n : part, at);
  }

  return {
    /** [{ actor, properties }]: the companions in the order they join */
    joins,
    /** ms until support() is to be sent */
    helpAfter: help * 1000,

    /** [{ actor, props }]: the companions' room properties after the player's; empty when there are none */
    changes(props) {
      const out = crew.map(({ actor }) => ({ actor, props: {} }));
      for (const [key, value] of Object.entries(props)) {
        if (key === `JT8W${playerId}`) {
          const body = open(value, 34);
          if (!body) continue;
          place(body);
          body[32] = 1;
          crew.forEach((c, i) => { writeWalk(body, c, 16); out[i].props[`JT8W${c.id}`] = seal(body); });
        } else if (key === `vv54${playerId}`) {   // u64 total damage
          const body = open(value, 8);
          if (!body) continue;
          share(body, 0);
          const total = seal(body);
          crew.forEach((c, i) => { out[i].props[`vv54${c.id}`] = total; });
        } else if (key.startsWith('CGSB')) {
          // CGSB<base64 of u64 user id, i32 enemy>, 20 bytes: u32 enemy generation, u64 total damage, u32 attack (burstId), u32.
          // The client plays the increase as the partner's next attack.
          const body = open(value, 20), target = Buffer.from(key.slice(4), 'base64');
          if (!body || target.length !== 12) continue;
          share(body, 4);
          body.writeUInt32LE(SWING, 12);
          body.writeUInt32LE(0, 16);
          const damage = seal(body);
          crew.forEach((c, i) => {
            target.writeBigUInt64LE(c.id, 0);
            out[i].props[`CGSB${target.toString('base64')}`] = damage;
          });
        }
      }
      return out.filter((c) => Object.keys(c.props).length);
    },

    /**
     * the room's one support for a player just knocked out, or null. tLFJ<user id>, 12 bytes: i32 knockout number, 7 bytes of time, u8
     * flags (2: down).
     * tHgM<base64 of u64 helper, u64 player>: i32 knockout number, i32 supports given for it. The player gets up when the supports of all
     * helpers reach the knockout number. The helper is 0, nobody in the room: for one who is, the client plays burst effect 15031, which
     * does not load from our resources, and crashes. This one record covers the whole knockout number, however many companions there are.
     */
    support(props) {
      const body = help && open(props[`tLFJ${playerId}`], 12);
      if (!body || !(body[11] & 2)) return null;
      const knockout = body.readInt32LE(0), pair = Buffer.alloc(16), given = Buffer.alloc(8);
      pair.writeBigUInt64LE(playerId, 8);
      given.writeInt32LE(knockout, 0);
      given.writeInt32LE(knockout, 4);
      return { [`tHgM${pair.toString('base64')}`]: seal(given) };
    },

    /**
     * event 3, 20 bytes: i32 x, y, x and y of the walk, u16 area, u8 walking, i8 facing. The client reports a walk once a second, only
     * while a finger is on the screen. null, or the companions' own walks, [{ actor, data }]: `now`, and `rest()` when no other report
     * comes: the player goes on to its destination, up to a screen away, unless a wall holds it.
     */
    walk(value) {
      const body = open(value, 20);
      if (!body || body.readUInt16LE(16) !== area) return null;
      const report = { x: body.readInt32LE(0), y: body.readInt32LE(4) }, goal = [body.readInt32LE(8), body.readInt32LE(12)];
      const held = last?.x === report.x && last?.y === report.y, corrected = assumed, facing = body.readInt8(19);
      last = report;
      const walks = (moved) => moved.map((c) => {
        writeWalk(body, c, 0);
        body.writeInt8(Math.sign(c.at[0] - c.to[0]) || facing, 19); // not to a side: as the player looks
        return { actor: c.actor, data: seal(body) };
      });
      extend([report.x, report.y]);
      const moved = follow(held); // the player stands, its finger still down: remind them all, a corner may have stopped some
      if (corrected) for (const c of moved) c.at = c.to; // where they were going may be out of reach
      return {
        now: walks(moved),
        rest() {
          if (held || last !== report) return [];
          extend(goal, true);
          return walks(follow());
        },
      };
    },
  };
}

module.exports = { createCompanions, STRAY };
