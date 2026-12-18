// AZAHAR game - ENTERING THE SHOPS (ref/interiores/CONTRATO.md, "Entrar"). For every slot of the street a room is
// built behind the shop window (makeRoom of the interiors kit, src/art/city/interiors.js); standing in a door and
// pressing E (the use key) or UP walks the player in:
//   1. control is taken, the player walks to the door's centre and then from z = 0 to the room's walk plane
//      (z = 38.4 + walk.zRel) in ~0.6 s - the perspective shrinks the character by itself;
//   2. the door of the slot opens (its `door` sprites fade first), the `cutaway` wall in front of the room fades
//      out, the street lights dim a little, the room lights come on (eased down a little inside: the rooms are small
//      and bright), the player's fill light comes up, the exposure adapts like an eye, the director frames the
//      room and keeps the player and the whole room in focus (the street in front goes soft and clears);
//   3. inside, the physics world is the room's (walk plane, mezzanines as ledges, stairs as ramps); going up the
//      stairs the player also moves back in depth, to the mezzanine's plane (levels[].zRel / stairs[].zRel);
//   4. DOWN (or E, the use key) at the door walks back out and undoes it all.
//
// WHY EVERY CARD GETS ITS OWN LAYER. The engine paints layers far to near (no depth test). The kit's placeRoom puts
// all the cards on the facade layer (z 38.4), which is right for a room seen from the street but would paint the
// back wall over a player walking at z ~ 120. Here every card goes on a layer at its real depth, so the player is
// drawn between the cards behind and the cards in front of the walk plane. The floor, the side walls and the
// mezzanine floors are the room's engine planes; the street's placeholder box of that slot is taken away, and so is
// the painted window interior the kit's shop module still carries behind the glass (makeInterior cards on the facade
// layer: they would cover the room and the player; storefront.js could build the modules with interior: false).
//
// LIGHT BUDGET. From the street only the first `streetLights` lights of a room are on (the light spilling onto the
// pavement and the main one inside), without shadows: those cost ~4 ms at 1920 x 804 on the bar's stretch of street
// (RTX 2080 Ti). Inside, all of them (the contract allows 6 per room, 2 with shadows).
//
// const rooms = createRooms(engine, { shops, makeRoom, cutaways, doors, placeholders, bus, director });
// every step: rooms.update(dt, player, input, avatar)  -> true while a transition owns the player

import { createWorld } from './physics.js';
import { placePiece } from '../art/city/core.js';
import { CAM_D } from '../constants.js';
import { smoothstep, approach } from './springs.js';

const FACADE_Z = 38.4;
const P = (z) => CAM_D / (CAM_D + z);

/** Street sprites of a slot: a flat list of sprites tagged { [tag]: id }, or groups { id, sprites } (market.js). */
function spritesOf(list, tag, id) {
  const out = [];
  for (const e of list || []) {
    if (e && Array.isArray(e.sprites)) { if (e.id === id) out.push(...e.sprites); }
    else if (e && e[tag] === id) out.push(e);
  }
  return out;
}

/** Live sprites of a placement: sprites, arrays of them, or placer handles { sprites } (world/atlas.js), nested. */
function flatSprites(v, out = []) {
  if (!v) return out;
  if (Array.isArray(v)) { for (const e of v) flatSprites(e, out); return out; }
  if (v.layer && v.tex) { out.push(v); return out; }
  if (v.sprites) flatSprites(v.sprites, out);
  return out;
}

/**
 * Take the street's room of a slot off the facade layer. Two shapes: the old stand-in box (storefront.js
 * addPlaceholderRoom: { sprites, planes, light }, all of it goes) and the real room the street now places itself
 * (market.js -> placeRoom: { room, sprites, lights, grounds, walls }): its CARDS go (on the facade layer they would
 * be painted over a player walking inside), its floor, walls and lights stay and are the room's.
 */
function takeStreetRoom(scene, ph) {
  for (const s of flatSprites(ph.sprites)) { if (s.layer && s.layer.remove) s.layer.remove(s); else s.visible = false; }
  if (ph.room) return { lights: ph.lights || [], planes: [...(ph.grounds || []), ...(ph.walls || [])] };
  for (const pl of ph.planes || []) scene.removePlane(pl);
  if (ph.light) scene.removeLight(ph.light);
  return null;
}

/**
 * Take away the kit's window interior of a slot: the multiplane cards (shops.js -> makeInterior) hang on the facade
 * layer from the left jamb of the opening (x0, on the ground line) at dz INTERIOR_DZ + their depth. Untagged sprites
 * anchored there, deeper than the shopfront's own slabs (cutaway and door at dz ~10), are those cards.
 */
function removeWindowInterior(scene, slot) {
  const F = scene.layers.find((l) => l.name === 'facade');
  if (!F) return 0;
  const pF = P(F.z);
  let n = 0;
  for (const s of F.sprites) {
    if (s._dead || s.cutaway || s.door || s.room || s.dz <= 12) continue;
    if (Math.abs(s.x / pF - slot.x0) > 3 || Math.abs(s.y / pF) > 2) continue;
    F.remove(s);
    n++;
  }
  return n;
}

/** Build one room into the scene (lights and planes too, unless the street already placed them: own); returns the
 *  live objects. */
function buildRoom(engine, slot, room, own = null) {
  const scene = engine.scene, byZ = new Map(), sprites = [], lights = [], planes = [];
  const layerAt = (zRel) => {
    const z = FACADE_Z + zRel;
    if (!byZ.has(z)) byZ.set(z, scene.addLayer({ name: `room:${slot.id}:${zRel}`, z, lit: true }));
    return byZ.get(z);
  };
  for (const L of room.layers) {
    const layer = layerAt(L.zRel), p = P(layer.z), piece = L.piece;
    if (!piece) continue;
    if (piece.albedo) sprites.push(layer.add(piece, { x: L.x * p, y: L.y * p, scale: p }));
    else sprites.push(...placePiece(layer, piece, L.x * p, L.y * p, { scale: p, lights: false }).sprites);
  }
  if (own) { lights.push(...own.lights); planes.push(...own.planes); }
  else for (const l of room.lights) {
    const spec = { ...l, z: FACADE_Z + (l.zRel || 0), size: l.size || 4 };
    delete spec.zRel;
    if (l.dir) { spec.dirX = l.dir[0]; spec.dirY = l.dir[1]; spec.dirZ = l.dir[2]; delete spec.dir; }
    lights.push(scene.addLight(spec));
  }
  if (room.planes && !own) {
    for (const g of room.planes.grounds || []) planes.push(scene.addGround(g));
    for (const w of room.planes.walls || []) planes.push(scene.addWall(w));
  }
  const z0 = FACADE_Z + 1, z1 = FACADE_Z + room.info.depth;
  return { slot, room, sprites, lights, planes, layers: [...byZ.values()], z0, z1 };
}

/**
 * The physics of a room. Stairs are ramps from (x0, fromY) to (x1, toY), squeezed so that both ends stay inside the
 * walk plane for a player HW px wide, and a level is stretched to meet the top of a stair that ends beyond its edge
 * (the salon's stair tops out 40 px right of its mezzanine): walking up always lands on the floor above. Ledges and
 * ramps keep their zRel (the depth of that floor).
 */
const HW = 11;
export function roomWorld(room) {
  const w = room.walk, lo = w.x0 + HW + 3, hi = w.x1 - HW - 3;   // the top is reached before the wall: step on
  const ramps = (room.stairs || []).map((s) => {
    const x0 = Math.max(s.x0, lo), x1 = Math.min(s.x1, hi);
    const at = (x) => s.fromY + (s.toY - s.fromY) * (x - s.x0) / Math.max(s.x1 - s.x0, 1e-6);
    return { x0, x1, y0: at(x0), y1: at(x1), top: Math.max(s.fromY, s.toY), zRel: s.zRel };
  });
  for (const r of ramps) {                      // the squeezed ramp still has to reach the top floor
    if (r.y1 >= r.y0) r.y1 = r.top; else r.y0 = r.top;
  }
  const ledges = (room.levels || []).map((l) => {
    let x0 = l.x0, x1 = l.x1;
    for (const r of ramps) {
      if (Math.abs(r.top - l.floorY) > 2) continue;
      const tx = r.y1 >= r.y0 ? r.x1 : r.x0;
      x0 = Math.min(x0, tx - HW - 4); x1 = Math.max(x1, tx + HW + 4);     // room for the whole box past the top
    }
    return { x0, x1, y: l.floorY, zRel: l.zRel };
  });
  return createWorld({ floorY: w.floorY || 0, x0: w.x0, x1: w.x1, ledges, ramps });
}

/** zRel of the floor the player stands on inside a room (the walk plane, a mezzanine, or part way up a stair). */
function standingZRel(b, p) {
  const W = b.world, base = b.room.walk.zRel;
  if (p.y < 1) return base;
  for (const r of W.ramps) {
    if (p.x < r.x0 - 1 || p.x > r.x1 + 1 || r.zRel === undefined) continue;
    const k = Math.max(0, Math.min(1, p.y / Math.max(r.top, 1)));
    return base + (r.zRel - 3 - base) * k;
  }
  for (const l of W.ledges) if (l.zRel !== undefined && p.y >= l.y - 2 && p.x >= l.x0 - 2 && p.x <= l.x1 + 2) return l.zRel - 3;
  return null;                                  // in the air somewhere else: keep the depth
}

/**
 * @param {Object} engine
 * @param {Object} o
 * @param {Object[]} o.shops        slots (CONTRATO.md)
 * @param {Function} o.makeRoom     (kind, slot, seed) => room (CONTRATO.md)
 * @param {Object[]} [o.cutaways]   street sprites tagged { cutaway: id }, or groups { id, sprites }
 * @param {Object[]} [o.doors]      street sprites tagged { door: id }, or groups { id, sprites }
 * @param {Object[]} [o.placeholders]  the street's rooms: { id, room, sprites, lights, grounds, walls } (market.js
 *                                  placeRoom: the room is adopted, its cards moved to layers of their own) or the old
 *                                  stand-in boxes { id, sprites, planes, light } (removed)
 * @param {Object} [o.bus] @param {Object} [o.director]
 * @param {Function} [o.floor]      (builtRoom) => void: extra planes for rooms without their own (test rooms)
 * @param {Object} [o.tune]         { enterTime, dimStreet, roomZoom, streetLights, streetShadows, insideExposure,
 *                                  insideLight, insideFill, insideZone, adapt }
 */
export function createRooms(engine, o) {
  const T = {
    enterTime: 0.6, dimStreet: 0.55, roomZoom: 1.95, streetLights: 2, streetShadows: false,   // roomZoom: the shot of a room (the street's is far wider)
    insideExposure: 0.8,    // exposure inside a shop (x the street's): the rooms are small and bright
    insideLight: 0.8,       // the room's lights x this while the player is inside
    insideFill: 4,          // the player's fill light x this inside, and closer to the player (insideFillDz): the
    insideFillDz: -22,      // rooms light their back walls and counters, the walk plane between them stays dark
    insideFillR: 1.25,      // ... and its radius x this
    insideZone: 2.4,        // focus zone around the player inside (x the street's): the room stays sharp
    adapt: 0.35,            // seconds (time constant) of the eye adapting to the exposure
    insideFog: 0.3,         // the street's fog x this inside: the haze is the street's, indoors it greyed the
    insideHaze: 0.4,        // player out like a ghost; light shafts and scattering x insideHaze
    ...(o.tune || {}),
  };
  const scene = engine.scene;
  const cutaways = o.cutaways || o.sprites || [];
  const built = (o.shops || []).map((slot, i) => {
    const ph = (o.placeholders || []).find((r) => r.id === slot.id);
    const room = ph && ph.room ? ph.room : o.makeRoom(slot.kind, slot, 11 + i * 7);
    const own = ph ? takeStreetRoom(scene, ph) : null;
    removeWindowInterior(scene, slot);
    const b = buildRoom(engine, slot, room, own);
    b.i0 = b.lights.map((l) => l.intensity);
    b.world = roomWorld(room);
    b.cutaways = spritesOf(cutaways, 'cutaway', slot.id);
    b.doors = spritesOf(o.doors, 'door', slot.id);
    if (o.floor && !room.planes) o.floor(b);
    return b;
  });
  const roomLights = new Set(built.flatMap((b) => b.lights));
  let streetWorld = null, cur = null, phase = 'street', t = 0, fromX = 0, k = 0, rack = 0, fill0 = null, fillR0 = null, atm = null;
  let gateX = 0;                                    // where the player passes the shopfront: the door, or a hole in it
  const dimmed = [];

  /** a: 0 street .. 1 inside. The street lights dim (snapshot taken as the player goes in, so lights added since are
   *  left alone), the room's lights ease down to insideLight, the player's fill light comes up. */
  function setDim(a, b, avatar) {
    if (!dimmed.length) for (const l of scene.lights) if (!roomLights.has(l) && !l.driver) dimmed.push([l, l.intensity]);
    for (const [l, i0] of dimmed) if (!l._noDim) l.intensity = i0 * (1 - (1 - T.dimStreet) * a);
    if (b) b.lights.forEach((l, i) => { l.intensity = b.i0[i] * (1 - (1 - T.insideLight) * a); });
    if (avatar && avatar.fill) {
      if (fill0 === null) { fill0 = avatar.fill.intensity; fillR0 = avatar.fill.radius; }
      avatar.fill.intensity = fill0 * (1 + (T.insideFill - 1) * a);
      avatar.fill.radius = fillR0 * (1 + (T.insideFillR - 1) * a);
      avatar.fillDz = -46 + (46 + T.insideFillDz) * a;
    }
    // the street's haze thins out indoors (snapshot as the player goes in, given back on the street)
    const post = engine.post;
    if (!atm) atm = { fog: scene.fog ? scene.fog.density : 0, shafts: post.shafts, scatter: post.scatter };
    if (scene.fog) scene.fog.density = atm.fog * (1 - (1 - T.insideFog) * a);
    if (atm.shafts !== undefined) post.shafts = atm.shafts * (1 - (1 - T.insideHaze) * a);
    if (atm.scatter !== undefined) post.scatter = atm.scatter * (1 - (1 - T.insideHaze) * a);
    if (a === 0) { dimmed.length = 0; atm = null; }     // back on the street: the next entry takes a fresh snapshot
  }
  function setCut(b, a) {
    for (const s of b.cutaways) { s.alpha = 1 - a; s.visible = a < 0.995; }
    const d = smoothstep(0, 0.4, a);                     // the door opens first
    for (const s of b.doors) { s.alpha = 1 - d; s.visible = d < 0.995; }
  }
  /** street mode: only the first lights of a room (shadows only if streetShadows); inside: all of them */
  for (const b of built) b.shadows = b.lights.map((l) => l.castShadow);
  function setLights(b, all) {
    b.lights.forEach((l, i) => { l.enabled = all || i < T.streetLights; l.castShadow = b.shadows[i] && (all || T.streetShadows); });
  }
  for (const b of built) setLights(b, false);
  const doorOf = (b) => b.slot.doorX + b.slot.doorW / 2;
  const rooms = {
    built, tune: T,
    get phase() { return phase; },
    get current() { return cur; },
    /** depth of the plane the player walks on right now */
    z: 0,
    /** exposure factor for the frame (1 on the street, insideExposure inside, adapting like an eye): game.draw */
    exposure: 1,
    /** the opening of the shop the player is in or going into ({ x0, x1, y0, y1, z }), else null: occluders.js
     *  clears what stands in front of it */
    get opening() { return cur ? { x0: cur.slot.x0, x1: cur.slot.x1, y0: 0, y1: cur.slot.openH || 80, z: FACADE_Z } : null; },
    /** inside a room (game/weapon.js): the height of its ceiling and the depth of its glass front, else null */
    get ceiling() { return cur && phase !== 'street' ? ((cur.world && cur.world.floorY) || 0) + (cur.slot.roomH || 110) : null; },
    get front() { return cur && phase !== 'street' ? FACADE_Z : null; },
    /** HOLES: (b, x) => true when the shopfront of room b is broken through at world x (a gap the player fits
     *  through). Set by the page (src/dev/play_entry.js, from the destruction's pieces); null = doors only. */
    openAt: null,
    /** the room whose shopfront has a hole where the player stands (street side, or inside), or null */
    holeHere(player) {
      if (!rooms.openAt || !player.grounded || player.y > 2) return null;
      const inRoom = (b) => player.x > b.world.x0 + 10 && player.x < b.world.x1 - 10;
      if (phase === 'inside') return cur && inRoom(cur) && rooms.openAt(cur, player.x) ? cur : null;
      if (phase !== 'street') return null;
      return built.find((b) => player.x > b.slot.x0 + 6 && player.x < b.slot.x1 - 6 && inRoom(b) && rooms.openAt(b, player.x)) || null;
    },
    /** the slot whose door the player stands in (street side), or null */
    doorHere(player) {
      if (phase !== 'street' || !player.grounded) return null;
      if (player.y > 2) return null;                             // a walkway or a fire escape over a door
      return built.find((b) => Math.abs(player.x - doorOf(b)) < b.slot.doorW / 2 + 4) || null;
    },
    /** One step. Returns true while a transition drives the player (the controller must not run). */
    update(dt, player, input, avatar) {
      const A = input.a;
      // the eye adapts: towards insideExposure as the player goes in, back to 1 on the street
      const ex = phase === 'street' ? 1 : 1 + (T.insideExposure - 1) * (phase === 'inside' ? 1 : k);
      rooms.exposure += (ex - rooms.exposure) * approach(dt, T.adapt);
      if (phase === 'street') {
        const want = (A.up.pressed && !player.stairFoot) || (A.use && A.use.pressed);
        // the door, else a hole broken in the shopfront; at the foot of a fire escape up boards the stairs: only E
        const door = want && player.control ? rooms.doorHere(player) : null, hole = want && player.control && !door ? rooms.holeHere(player) : null;
        const b = door || hole;
        if (b) {
          gateX = door ? doorOf(b) : player.x;
          cur = b; phase = 'entering'; t = 0; fromX = player.x; streetWorld = player.world; dimmed.length = 0;
          player.control = false; player.vx = 0;
          setLights(b, true);
          if (o.bus) o.bus.emit('enter', { shop: b.slot });
        }
        return false;
      }
      const b = cur, zIn = FACADE_Z + b.room.walk.zRel, dx = gateX;
      if (phase === 'entering' || phase === 'leaving') {
        t += dt;
        const u = Math.min(1, t / T.enterTime), s = smoothstep(0, 1, u);
        k = phase === 'entering' ? s : 1 - s;
        // walk: first to the door's centre (or the hole), then in (the depth changes, x stays)
        player.x = phase === 'entering' ? fromX + (dx - fromX) * Math.min(1, u * 2) : dx;
        player.y = 0;
        rooms.z = zIn * k;
        player.state = 'walk'; player.gait = (player.gait + dt * 1.6) % 1; player.facing = player.facing || 1;
        setCut(b, k); setDim(k, b, avatar);
        if (o.director) o.director.frame(k > 0.02 ? rooms.framing(b, phase === 'entering') : null);
        if (u >= 1) {
          if (phase === 'entering') { phase = 'inside'; player.world = b.world; rack = 0; }
          else {
            phase = 'street'; player.world = streetWorld; rooms.z = 0; setCut(b, 0); setDim(0, b, avatar); setLights(b, false);
            if (o.director) o.director.frame(null);
            if (o.bus) o.bus.emit('exit', { shop: b.slot });
            cur = null;
          }
          player.control = true;
        }
        return true;
      }
      // inside: the framing follows the player; the depth follows the floor the player stands on (up the stairs to
      // the mezzanine)
      rack += dt;
      const zr = standingZRel(b, player);
      if (zr !== null) rooms.z += (FACADE_Z + zr - rooms.z) * approach(dt, 0.06);
      if (o.director) o.director.frame(rooms.framing(b, true, rack, player.y));
      const atDoor = Math.abs(player.x - doorOf(b)) < b.slot.doorW / 2 + 4 && player.y < 2 && player.grounded;
      if ((A.down.pressed || (A.use && A.use.pressed)) && player.control && (atDoor || rooms.holeHere(player))) {
        gateX = atDoor ? doorOf(b) : player.x;
        phase = 'leaving'; t = 0; player.control = false; player.vx = 0; player.crouching = false;
        player.world = streetWorld;
      }
      return phase === 'leaving';
    },
    /**
     * The director framing of a room: the room's middle a little towards the player, at its own height (py: the
     * player's height, a mezzanine lifts the frame). The focus stays on the player with a deep zone, so the whole room
     * is sharp and only the street in front (stalls, posts) goes soft.
     */
    framing(b, inside, since = 0, py = 0) {
      const zIn = FACADE_Z + b.room.walk.zRel;
      const cx = (b.slot.roomX0 + b.slot.roomX1) / 2;
      const tall = b.slot.roomH > 120;
      const f = { x: cx, y: (tall ? 100 : 58) + Math.max(0, py) * 0.6, zoom: T.roomZoom * (tall ? 0.9 : 1), follow: 0.45, pitch: 3.5 };
      const moving = phase === 'entering' || phase === 'leaving';
      // the focus: the middle of the room, the zone from the glass to the back wall (director: focusNear 26 x zone)
      const mid = FACADE_Z + b.room.info.depth / 2, zone = Math.max(T.insideZone, (mid - FACADE_Z + 4) / 26);
      const kk = moving ? k : 1;
      f.focusZ = (moving ? zIn * k : rooms.z) * (1 - kk) + mid * kk;
      f.zone = 1 + (zone - 1) * kk;
      return f;
    },
  };
  return rooms;
}
