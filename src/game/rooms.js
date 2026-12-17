// AZAHAR game - ENTERING THE SHOPS (ref/interiores/CONTRATO.md, "Entrar"). For every slot of the street a room is
// built behind the shop window; standing in a door and pressing UP walks the player in:
//   1. control is taken, the player walks to the door's centre and then from z = 0 to the room's walk plane
//      (z = 38.4 + walk.zRel) in ~0.55 s - the perspective shrinks the character by itself;
//   2. the slot's `cutaway` sprites fade out, the street lights dim a little, the director frames the room and
//      racks the focus from the player to the back of the room;
//   3. inside, the physics world is the room's (walk plane, mezzanines as ledges, stairs as ramps);
//   4. DOWN at the door walks back out and undoes it all.
//
// const rooms = createRooms(engine, { shops, makeRoom, sprites, bus, director });
// every step: rooms.update(dt, player, input, avatar)  -> true while a transition owns the player

import { createWorld } from './physics.js';
import { placePiece } from '../art/city/core.js';
import { CAM_D } from '../constants.js';
import { smoothstep } from './springs.js';

const FACADE_Z = 38.4;
const P = (z) => CAM_D / (CAM_D + z);

/** Build one room into the scene; returns the live objects. */
function buildRoom(engine, slot, room) {
  const scene = engine.scene, byZ = new Map(), sprites = [], lights = [];
  const layerAt = (zRel) => {
    const z = FACADE_Z + zRel;
    if (!byZ.has(z)) byZ.set(z, scene.addLayer({ name: `room:${slot.id}:${zRel}`, z, lit: true }));
    return byZ.get(z);
  };
  for (const L of room.layers) {
    const layer = layerAt(L.zRel), p = P(layer.z), piece = L.piece;
    if (!piece) continue;
    if (piece.albedo) sprites.push(layer.add(piece, { x: L.x * p, y: L.y * p, scale: p }));
    else {
      const r = placePiece(layer, piece, L.x * p, L.y * p, { scale: p, lights: false });
      sprites.push(...r.sprites);
    }
  }
  for (const l of room.lights) {
    lights.push(scene.addLight({ ...l, z: FACADE_Z + (l.zRel || 0), size: l.size || 4 }));
  }
  const z0 = FACADE_Z + 1, z1 = FACADE_Z + room.info.depth;
  return { slot, room, sprites, lights, layers: [...byZ.values()], z0, z1 };
}

function roomWorld(room) {
  return createWorld({
    floorY: room.walk.floorY || 0, x0: room.walk.x0, x1: room.walk.x1,
    ledges: (room.levels || []).map((l) => ({ x0: l.x0, x1: l.x1, y: l.floorY })),
    ramps: (room.stairs || []).map((s) => ({ x0: s.x0, x1: s.x1, y0: s.fromY, y1: s.toY })),
  });
}

/**
 * @param {Object} engine
 * @param {Object} o  { shops: slot[], makeRoom(kind, slot, seed), sprites: street sprites with .cutaway, bus,
 *                      director, floor: (room, slot) => void (optional ground planes), tune }
 */
export function createRooms(engine, o) {
  const T = { enterTime: 0.6, walkToDoor: 140, dimStreet: 0.55, zoomIn: 1.42, ...(o.tune || {}) };
  const built = (o.shops || []).map((slot, i) => {
    const room = o.makeRoom(slot.kind, slot, 11 + i * 7);
    const b = buildRoom(engine, slot, room);
    b.world = roomWorld(room);
    b.cutaways = (o.sprites || []).filter((s) => s.cutaway === slot.id);
    if (o.floor) o.floor(b);
    return b;
  });
  const roomLights = new Set(built.flatMap((b) => b.lights));
  let streetWorld = null, cur = null, phase = 'street', t = 0, fromX = 0, k = 0, rack = 0;
  const dimmed = [];

  function setDim(a) {
    if (!dimmed.length) for (const l of engine.scene.lights) if (!roomLights.has(l)) dimmed.push([l, l.intensity]);
    for (const [l, i0] of dimmed) if (!l._noDim) l.intensity = i0 * (1 - (1 - T.dimStreet) * a);
  }
  function setCut(b, a) {
    for (const s of b.cutaways) { s.alpha = 1 - a; s.visible = a < 0.995; }
  }
  const doorOf = (b) => b.slot.doorX + b.slot.doorW / 2;
  const rooms = {
    built, tune: T,
    get phase() { return phase; },
    get current() { return cur; },
    /** depth of the plane the player walks on right now */
    z: 0,
    /** the slot whose door the player stands in (street side), or null */
    doorHere(player) {
      if (phase !== 'street' || !player.grounded) return null;
      return built.find((b) => Math.abs(player.x - doorOf(b)) < b.slot.doorW / 2 + 4) || null;
    },
    /** One step. Returns true while a transition drives the player (the controller must not run). */
    update(dt, player, input, avatar) {
      const A = input.a;
      if (phase === 'street') {
        const b = rooms.doorHere(player);
        if (b && A.up.pressed && player.control) {
          cur = b; phase = 'entering'; t = 0; fromX = player.x; streetWorld = player.world;
          player.control = false; player.vx = 0;
          if (o.bus) o.bus.emit('enter', { shop: b.slot });
        }
        return false;
      }
      const b = cur, zIn = FACADE_Z + b.room.walk.zRel, dx = doorOf(b);
      if (phase === 'entering' || phase === 'leaving') {
        t += dt;
        const u = Math.min(1, t / T.enterTime), s = smoothstep(0, 1, u);
        k = phase === 'entering' ? s : 1 - s;
        // walk: first to the door's centre, then in (the depth changes, x stays)
        player.x = phase === 'entering' ? fromX + (dx - fromX) * Math.min(1, u * 2) : dx;
        player.y = 0;
        rooms.z = zIn * k;
        player.state = 'walk'; player.gait = (player.gait + dt * 1.6) % 1; player.facing = player.facing || 1;
        setCut(b, k); setDim(k);
        if (o.director) o.director.frame(k > 0.02 ? rooms.framing(b, phase === 'entering') : null);
        if (u >= 1) {
          if (phase === 'entering') { phase = 'inside'; player.world = b.world; rack = 0; }
          else {
            phase = 'street'; player.world = streetWorld; rooms.z = 0; setCut(b, 0); setDim(0);
            if (o.director) o.director.frame(null);
            if (o.bus) o.bus.emit('exit', { shop: b.slot });
            cur = null;
          }
          player.control = true;
        }
        return true;
      }
      // inside: rack the focus to the back of the room for a moment after arriving, then follow the player
      rack += dt;
      rooms.z = zIn;
      if (o.director) o.director.frame(rooms.framing(b, true, rack));
      const atDoor = Math.abs(player.x - dx) < b.slot.doorW / 2 + 4 && player.y < 2 && player.grounded;
      if (atDoor && A.down.pressed && player.control) {
        phase = 'leaving'; t = 0; player.control = false; player.vx = 0; player.crouching = false;
        player.world = streetWorld;
      }
      return phase === 'leaving';
    },
    /** The director framing of a room (time since arrival -> where the focus is). */
    framing(b, inside, since = 0) {
      const zIn = FACADE_Z + b.room.walk.zRel;
      const cx = (b.slot.roomX0 + b.slot.roomX1) / 2;
      const back = FACADE_Z + b.room.info.depth * 0.9;
      const f = { x: cx, y: b.slot.roomH > 120 ? 100 : 74, zoom: (o.director ? o.director.tune.zoom : 1) * T.zoomIn * (b.slot.roomH > 120 ? 0.92 : 1), follow: 0.4, pitch: 3.5 };
      // the rack: player -> the back of the room (0.4 .. 2.2 s after arriving) -> player again
      if (inside && since > 0.35 && since < 2.2) { f.focusZ = back; f.zone = 0.7; }
      else f.focusZ = phase === 'entering' || phase === 'leaving' ? zIn * k : zIn;
      return f;
    },
  };
  return rooms;
}
