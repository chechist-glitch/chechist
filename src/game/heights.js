// AZAHAR game - WAYS IN AT HEIGHT: the entrances of the upper storeys (buildMarket().entrances: balcony doors,
// terraces, galleries, the doors at the top of the fire escapes, the mirador windows) into the rooms behind them, and
// inside a LEVEL: the doorway to the next room, the core's stairs and lift to the storey above or below.
//
//   OUTSIDE  standing on an entrance's platform within its width, a soft glow pulses in it with a chevron over it
//            (amber; blue for a window): E goes in. Arriving there by a climb or a jump (Movimiento's 'mantle' /
//            'land' with high) goes in by itself.
//   IN       the room is built (o.build: the destruction's floors - its cards, its structure, every piece a target),
//            and the storeys round it (above, below, beside), because the tower's facade slabs are one piece from
//            the ground to the roof: while inside they fade out (o.cover), a cutaway like a doll's house - only once
//            the camera has closed in, so the empty tower is never seen. The player walks from the entrance into
//            the room's plane, the camera frames the room at its height, a soft light fills it.
//   LEVEL    a doorway to the next room or the core's stairs / lift glows when the player stands at it: E takes it
//            (the next room is built and framed, the player comes in at its side of the link; a flash covers the cut).
//   OUT      at an outside entrance of the room (the one he came in by, or another) E goes out: back on its platform
//            (player.place), the facade comes back, the street camera.
//
//   game.heights = createHeights(game, { entrances, floors, build, cover });   (src/dev/play_entry.js)
//     build(floor) -> { walk } | null   the room of a floor record, built (its walk: floorY, x0, x1, zRel, levels, stairs)
//     cover(rect) -> sprites            what stands in front of the room's plane over rect { x0, x1, y0, y1, z }
//   every step (game.js): heights.update(dt, player, input) -> true while a transition drives the player
//   heights.active, heights.z (the plane inside, else null), heights.room ({ ceiling, front } for weapon.js)

import { roomWorld } from './rooms.js';
import { smoothstep, clamp } from './springs.js';
import { CAM_D } from '../constants.js';

export const HEIGHTS_TUNING = {
  enterTime: 0.9, leaveTime: 0.8, linkTime: 0.45,   // seconds of the transitions
  reach: 8,            // px beyond an entrance's width that still counts as in it
  near: 90,            // px: an entrance this close glows faintly (strongly when the player is in it)
  zoom: 1.75, pitch: 3, // the camera inside (a room's framing)
  light: 1.25,         // the soft light that fills a room while inside
  coverFrom: 0.55,     // share of the way in after which the facade fades (the camera is close by then)
  around: 1,           // storeys above and below that are built round the room
};

/**
 * @param {Object} game
 * @param {{entrances?: Object[], floors?: Object[], build?: Function, cover?: Function, tune?: Object}} o
 */
export function createHeights(game, o = {}) {
  const T = { ...HEIGHTS_TUNING, ...(o.tune || {}) };
  const engine = game.engine, scene = engine.scene, bus = game.bus;
  const all = o.entrances || [], outside = all.filter((e) => !e.to && e.room), links = all.filter((e) => e.to && e.toRoom);
  const floors = o.floors || [];
  const light = scene.addLight({ type: 'point', color: [1, 0.9, 0.78], intensity: 0, radius: 160, size: 8, castShadow: false, enabled: false });
  light.lookFree = true;
  let phase = 'out', t = 0, cur = null, ent = null, link = null, streetWorld = null, from = null, z = null, covered = [], glowT = 0;

  // the cards of a room hang on the facade layer with a dz, and the painter sorts LAYERS (dz only inside one): the
  // player's layer could never come between them. The cards behind the walk plane move to layers of their own depth
  // (the same sprite objects, at the same place in the world: the destruction's pieces keep working on them)
  const depthLayers = new Map();
  function toDepthLayers(sprites, minZ) {
    for (const s of sprites || []) {
      const F = s.layer;
      if (!F || s._dead) continue;
      const z = F.z + (s.dz || 0);
      if (z < minZ || String(F.name).startsWith('floor:')) continue;
      const key = Math.round(z * 2) / 2;
      let L = depthLayers.get(key);
      if (!L) { L = scene.addLayer({ name: 'floor:' + key, z: key, lit: F.lit !== false }); depthLayers.set(key, L); }
      const i = F.sprites.indexOf(s);
      if (i < 0) continue;
      const pF = CAM_D / (CAM_D + F.z), pL = CAM_D / (CAM_D + L.z);
      F.sprites.splice(i, 1);
      s.x = s.x / pF * pL; s.y = s.y / pF * pL; s.scale = (s.scale === undefined ? 1 : s.scale) * pL / pF; s.dz = z - key;
      s.layer = L; s._seq = L._seq++; L.sprites.push(s);
    }
  }
  /** the room of a floor record: built (and cached), with its physics world and its plane */
  const rooms = new Map();
  function room(f) {
    if (!f) return null;
    let r = rooms.get(f.id);
    if (!r) {
      const b = o.build ? o.build(f) : null;
      if (!b || !b.walk) return null;
      r = { f, walk: b.walk, world: roomWorld({ walk: b.walk, stairs: b.walk.stairs || [], levels: b.walk.levels || [] }), z: (f.zFacade || 0) + (b.walk.zRel || 0) };
      toDepthLayers(b.sprites, r.z - 0.5);
      rooms.set(f.id, r);
    }
    return r;
  }
  /** the storeys round a room (above, below, beside it in the same stretch): built so the cutaway shows rooms */
  function buildAround(r) {
    for (const g of floors) {
      if (g === r.f || g.building !== r.f.building || Math.abs((g.floor || 0) - (r.f.floor || 0)) > T.around) continue;
      if (g.x1 < r.f.x0 - 260 || g.x0 > r.f.x1 + 260) continue;
      room(g);
    }
  }
  /** fade what stands in front of the room (a doll's house): a = 0 all there .. 1 gone */
  function setCover(r, a) {
    if (a > 0 && !covered.length && o.cover) {
      const h = (r.f.y1 - r.f.y0) || 80;
      covered = (o.cover({ x0: r.f.x0 - 120, x1: r.f.x1 + 120, y0: r.f.y0 - h, y1: r.f.y1 + h, z: r.z }) || [])
        .filter((q) => q.layer && q.layer.z + (q.dz || 0) < r.z - 1);          // (never what stands behind the player)
      for (const s of covered) s._a0 = s.alpha === undefined ? 1 : s.alpha;
    }
    for (const s of covered) { s.alpha = s._a0 * (1 - a); s.visible = a < 0.995; }
    if (a <= 0) covered = [];
  }
  /** the camera inside a room: its middle a little towards the player, at its height */
  function framing(r, py) {
    const w = r.walk;
    return { x: (w.x0 + w.x1) / 2, follow: 0.5, y: w.floorY + 40 + Math.max(0, py - w.floorY) * 0.6, zoom: T.zoom, pitch: T.pitch,
      focusZ: r.z - 10, zone: 1.4, shiftY: 0 };
  }
  const inEntrance = (p, e, slack = T.reach) => p.grounded && Math.abs(p.y - e.y) < 6 && p.x >= e.x0 - slack && p.x <= e.x1 + slack;
  const atLink = (p, l) => p.grounded && Math.abs(p.x - l.x) < 12 && Math.abs(p.y - (cur ? cur.walk.floorY : l.y)) < 10;

  function enter(e) {
    const r = room(e.room);
    if (!r) return false;
    buildAround(r);
    const p = game.player;
    cur = r; ent = e; phase = 'entering'; t = 0; streetWorld = streetWorld || p.world;
    from = { x: p.x, y: p.y, z: game.planeZ };
    p.control = false; p.vx = 0; p.vy = 0;
    if (bus) bus.emit('enter', { floor: e.floor, kind: e.kind });
    return true;
  }
  function leave(e) {
    const p = game.player;
    ent = e; phase = 'leaving'; t = 0; from = { x: p.x, y: p.y, z };
    p.control = false; p.vx = 0;
  }
  function take(l) {
    const r = room(l.toRoom);
    if (!r) return;
    buildAround(r);
    link = l; phase = 'linking'; t = 0;
    game.player.control = false; game.player.vx = 0;
  }
  // arriving at an entrance by a climb or a jump goes in by itself
  if (bus) for (const ev of ['mantle', 'land']) bus.on(ev, (e) => {
    if (phase !== 'out' || !e || !e.high) return;
    const p = game.player;
    const hit = outside.find((q) => Math.abs((e.y === undefined ? p.y : e.y) - q.y) < 8 && p.x >= q.x0 - T.reach && p.x <= q.x1 + T.reach);
    if (hit && p.control !== false) enter(hit);
  });

  /** the glow of an entrance or a link: a soft column and a chevron over it, pulsing */
  function glow(x, y, zz, strong, col) {
    const k = strong ? 1 : 0.45, pulse = 0.75 + 0.25 * Math.sin(glowT * 6);
    scene.spawn({ x, y: y + 22, z: zz - 3, life: 1 / 60, size: [16 * k, 16 * k], color: col, alpha: [0.22 * k * pulse, 0.22 * k * pulse], blend: 'add', shape: 'soft' });
    const top = y + 50 + 3 * Math.sin(glowT * 4);
    for (const [dx, dy] of [[-3, 0], [-1.5, 1.5], [0, 3], [1.5, 1.5], [3, 0]]) {
      scene.spawn({ x: x + dx, y: top + dy, z: zz - 4, life: 1 / 60, size: [1.3, 1.3], color: col, alpha: [k * pulse, k * pulse], blend: 'add' });
    }
  }
  const AMBER = [1, 0.72, 0.3], BLUE = [0.5, 0.85, 1], GREEN = [0.5, 1, 0.7];

  const heights = {
    tune: T,
    entrances: outside, links,
    /** true while the player is in (or going into / out of) a room of the upper storeys */
    get active() { return phase !== 'out'; },
    get phase() { return phase; },
    /** the depth of the plane the player walks on inside (null outside) */
    get z() { return z; },
    /** the current room ({ f, walk, world, z }) or null */
    get current() { return phase === 'out' ? null : cur; },
    /** for weapon.js: the room's ceiling and its front, null outside */
    get room() { return phase === 'inside' && cur ? { ceiling: (cur.f.y1 || cur.walk.floorY + 80), front: cur.f.zFacade || 0 } : null; },
    /** One step. Returns true while a transition drives the player. */
    update(dt, p, input) {
      const A = input.a, use = A.use && A.use.pressed;
      glowT += dt;
      if (phase === 'out') {
        if (!outside.length) return false;
        let best = null, bd = T.near;
        for (const e of outside) {
          const d = Math.max(0, Math.max(e.x0 - p.x, p.x - e.x1)) + Math.abs(p.y - e.y) * 0.5;
          if (d < bd) { bd = d; best = e; }
        }
        if (best) {
          const inIt = inEntrance(p, best);
          glow(best.x, best.y, best.z, inIt, best.kind === 'ventana' ? BLUE : AMBER);
          if (inIt && use && p.control !== false) enter(best);
        }
        return phase !== 'out';
      }
      const r = cur, w = r.walk, director = game.director;
      if (phase === 'entering' || phase === 'leaving') {
        t += dt;
        const dur = phase === 'entering' ? T.enterTime : T.leaveTime, u = Math.min(1, t / dur), s = smoothstep(0, 1, u);
        const k = phase === 'entering' ? s : 1 - s;
        // walk: to the entrance's middle on its platform, then through it (the depth and the floor change, x stays)
        const gx = clamp(ent.x, w.x0 + 14, w.x1 - 14);
        if (phase === 'entering') {
          p.x = from.x + (gx - from.x) * Math.min(1, u * 2);
          p.y = from.y + (w.floorY - from.y) * smoothstep(0.35, 1, u);
          z = from.z + (r.z - from.z) * smoothstep(0.2, 1, u);
        } else {
          p.x = from.x + (gx - from.x) * Math.min(1, u * 2.5);
          p.y = w.floorY + (ent.y - w.floorY) * smoothstep(0.3, 0.9, u);
          z = r.z + (ent.z - r.z) * smoothstep(0, 0.8, u);
        }
        p.state = 'walk'; p.gait = (p.gait + dt * 1.6) % 1;
        setCover(r, smoothstep(T.coverFrom, 1, k));
        light.enabled = k > 0.02;
        Object.assign(light, { x: (w.x0 + w.x1) / 2, y: w.floorY + 52, z: r.z - 14, intensity: T.light * k, radius: Math.max(140, (w.x1 - w.x0) * 0.75) });
        if (director) director.frame(k > 0.02 ? framing(r, p.y) : null);
        if (u >= 1) {
          if (phase === 'entering') {
            phase = 'inside';
            if (p.place) p.place(gx, w.floorY, r.world); else { p.world = r.world; p.x = gx; p.y = w.floorY; }
            p.depth = 0;
          } else {
            phase = 'out';
            setCover(r, 0); light.enabled = false; z = null;
            if (p.place) p.place(ent.x, ent.y, streetWorld); else { p.world = streetWorld; p.x = ent.x; p.y = ent.y; }
            if (director) director.frame(null);
            if (bus) bus.emit('exit', { floor: r.f.id });
            cur = null; streetWorld = null;
          }
          p.control = true;
        }
        return true;
      }
      if (phase === 'linking') {
        t += dt;
        const u = Math.min(1, t / T.linkTime);
        // the cut: halfway the player is in the next room (a flash of exposure covers it)
        if (u >= 0.5 && link) {
          const nr = room(link.toRoom), back = links.find((l) => l.floor === link.to && l.to === r.f.id);
          const nx = clamp(back ? back.x : link.x, nr.walk.x0 + 14, nr.walk.x1 - 14);
          setCover(r, 0);
          cur = nr; z = nr.z; link = null;
          if (p.place) p.place(nx, nr.walk.floorY, nr.world); else { p.world = nr.world; p.x = nx; p.y = nr.walk.floorY; }
          setCover(nr, 1);
          Object.assign(light, { x: (nr.walk.x0 + nr.walk.x1) / 2, y: nr.walk.floorY + 52, z: nr.z - 14, radius: Math.max(140, (nr.walk.x1 - nr.walk.x0) * 0.75) });
          if (game.cameraHit) game.cameraHit({ flash: -0.5 });
        }
        if (director) director.frame(framing(cur, p.y));
        if (u >= 1) { phase = 'inside'; p.control = true; }
        return true;
      }
      // inside: the framing follows the player's height; the links and the outside entrances of this room glow
      if (director) director.frame(framing(r, p.y));
      for (const l of links) {
        if (l.floor !== r.f.id) continue;
        const at = atLink(p, l);
        if (Math.abs(p.x - l.x) < T.near) glow(l.x, w.floorY, r.z - 6, at, l.kind === 'puerta' ? GREEN : AMBER);
        if (at && use && p.control) { take(l); return true; }
      }
      for (const e of outside) {
        if (e.floor !== r.f.id) continue;
        const at = p.grounded && Math.abs(p.y - w.floorY) < 10 && p.x >= e.x0 - T.reach && p.x <= e.x1 + T.reach;
        if (Math.abs(p.x - e.x) < T.near) glow(e.x, w.floorY, r.z - 6, at, BLUE);
        if (at && use && p.control) { leave(e); return true; }
      }
      return false;
    },
  };
  return heights;
}
