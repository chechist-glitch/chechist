// AZAHAR destruction - THE GAME BRIDGE: the street breaks under the game (src/game/*), without changing the game.
//
//   const game = createGame(engine, { ... });          // the street is built
//   const bridge = attachDestruction(engine, game);     // { destruct, street, throwGrenade() }
//
// - registers the street (street.js) and parks three cars at the edge of the road; the debris land on the ground
// - runs destruct.update ONCE per rendered frame (it wraps game.draw): the game steps at 120 Hz, up to 12 steps per
//   frame, and the destruction budgets are per update
// - BULLETS: the game's ray only knows the game's colliders, so the bridge fills game.weapon.hitTest: the same ray
//   marched over the destructible slabs near the walk plane (texels within 30 of its z: the market, the props
//   against the facades, the kerb; 20 for buildings). The tracer stops on the first solid texel and the game's
//   'impact' carries that Target (surface 'target'): only that slab is struck. Other 'impact's (crates, walls) hit
//   whatever is there.
// - UNITS: the game speaks those of src/destruct (a bullet 30, a grenade 100)
// - EVENTS back to the bus: every explosion of the destruction (grenades, gas bottles, cars) as 'explode'
//   { x, y, z, radius, energy, source: 'destruct' } (ignored by this bridge) and its shakes as 'shake' (0..1)
// - GRENADES: an ability (game.abilities): G (keyboard) or Y (gamepad) throws one from the hand, low into the depth
//   of the street, at the shop in front of the player; bridge.throwGrenade() does the same from scripts
// - colliders of the game (crates to jump on) that lose most of their slab stop colliding
// - VEHICLES (vehicles.js): Vida's traffic; a stopped vehicle's parts are registered (doors, wheels ... fly off)
// - 3D SHOTS: game.weapon.hitTest3 - a shot curving towards the camera meets what stands on its way at any depth,
//   the near pavement and the foreground included (their static layers are registered a moment after the start)
// - THE UPPER STOREYS (floors.js, with o.market = buildMarket()'s info): the first hole in a storey opens onto its
//   room and the structure of the building, all of it breakable; a storey whose columns are gone comes down
// - THE ROOMS (rooms.js): inside the shops everything breaks too - the room's walls and every thing on its own
//   (registered when the player walks in / Vida dresses the room); inside, a shot strikes the first thing of the
//   room under it on screen, whatever its depth

import { createDestruct, placeDestructible } from './index.js';
import { makeSceneDestructible } from './street.js';
import { attachRooms, ROOM_BODIES } from './rooms.js';
import { attachFloors } from './floors.js';
import { attachVehicles } from './vehicles.js';
import { makeCar } from '../art/city/vehicles.js';
import { parallax } from '../constants.js';
import { LIVING } from './materials.js';

/**
 * @param {Object} engine
 * @param {Object} game  createGame(...)
 * @param {{seed?: number, maxBodies?: number, maxLights?: number, xMin?: number, xMax?: number, grenade?: Object,
 *          keys?: boolean, parked?: Array|false}} [o]  grenade: { energy, radius, fuse } of the thrown grenades
 *          (default 150, 80, 1.5); keys: false = no keyboard / gamepad listener (scripts only); parked: cars parked at
 *          the edge of the road, [[x, seed, 'hatch'|'saloon', 'left'|'right'], ...] (default three; false = none)
 */
export function attachDestruction(engine, game, o = {}) {
  const bus = game.bus;
  const destruct = createDestruct(engine, { autoUpdate: false, seed: o.seed || 23, maxBodies: (o.maxBodies || 1200) + ROOM_BODIES, maxLights: o.maxLights || 6 });
  // (never the player's puppet nor the shots: animated sprites are not slabs)
  // (with the market's storeys: the whole height of the facades and towers; else about two storeys)
  const street = makeSceneDestructible(destruct, engine, { xMin: o.xMin, xMax: o.xMax, yMax: o.yMax || (o.market ? 4000 : undefined), exclude: [game.avatar && game.avatar.layer, game.weapon && game.weapon.layer].filter(Boolean) });
  // cars parked at the edge of the road (the street keeps its road for the traffic: these are the game's own)
  if (o.parked !== false) {
    const layer = engine.scene.addLayer({ name: 'aparcados', z: -60, lit: true }), pk = parallax(layer.z);
    for (const [X, seed, body, side] of o.parked || [[380, 12, 'hatch', 'left'], [1240, 3, 'saloon', 'right'], [1880, 8, 'hatch', 'left']]) {
      const c = placeDestructible(destruct, layer, makeCar(seed, { body, side, lights: 'parked' }), X * pk, -6 * pk, { caster: 1, lights: (l) => l.type === 'point' });
      for (const t of c.targets) street.targets.push(t);
    }
  }
  const GR = { energy: 150, radius: 80, fuse: 1.5, ...(o.grenade || {}) };
  // (the tower slabs above two storeys are prepared when a storey of their building is opened - floors.js - not in
  // idle time: there are hundreds of them)
  if (o.market) for (const t of street.targets) if (t.Y0 > 230) t.noIdle = true;
  const rooms = attachRooms(destruct, game, engine);
  const floors = o.market ? attachFloors(destruct, engine, o.market) : null;
  const vehicles = attachVehicles(destruct, game);
  // ---- the near pavement and the foreground (in front of the road: Vida's front_*, the market's fg*): their static
  // layers, registered once they are all in place (they are installed after this bridge). Moving ones never.
  const FRONT_SKIP = /trf_|robot|drone|people|walk|pass|animal|cat|dog|steam|player|shots|escombros|destruct|poderes|meteorito|crater|aparcados|room:|dress:/;
  let frontDone = false;
  function registerFront() {
    frontDone = true;
    const scene = engine.scene, reg = new Set(destruct.targets.map((t) => t.sprite));
    let n = 0;
    for (const layer of scene.layers) {
      if (!layer.lit || layer._debris || layer.z >= -60 || layer.z < -320 || FRONT_SKIP.test(layer.name)) continue;
      for (const s of layer.sprites.slice()) {
        if (s._dead || !s.visible || s.blend !== 'opaque' || s.holo || reg.has(s)) continue;
        const fr = s.tex._frames[Math.max(0, Math.min(s.tex._frames.length - 1, s.frame | 0))];
        if (fr.w * fr.h < 24) continue;
        const name = s.kitPiece || (s.tex.data && s.tex.data.name) || layer.name;
        if (LIVING.test(name)) continue;
        const t = destruct.register(s, { pieceName: name });
        if (t) { t.front = true; n++; }
      }
    }
    return n;
  }

  // ---- one destruction update per rendered frame, on the game clock
  let last = game.time;
  const draw = game.draw;
  game.draw = function () {
    const now = game.time;
    // one update per frame; a long gap (a capture that jumps ahead, a stall) is caught up in steps of 1/60 s
    let dt = Math.max(0, now - last);
    if (!frontDone && game.time > 0.4) registerFront();
    if (rooms) rooms.update();
    if (floors) floors.update(dt);
    if (dt <= 1 / 30) destruct.update(dt);
    else for (let n = 0; dt > 1e-6 && n < 240; n++) { const h = Math.min(dt, 1 / 60); destruct.update(h); dt -= h; }
    last = now;
    watchColliders();
    return draw.apply(this, arguments);
  };

  // ---- events: game -> destruction
  let quiet = 0;                // > 0 while an explosion from the bus is running (no echo, no double shake)
  bus.on('explode', (e) => {
    if (e.source === 'destruct') return;
    if (vehicles) vehicles.remember('explode', e);
    quiet++;
    try { destruct.explode({ x: e.x, y: e.y, z: e.z || 0, radius: e.radius, energy: e.energy === undefined ? 100 : e.energy, color: e.color }); } finally { quiet--; }
  });
  const isTarget = (t) => !!t && typeof t === 'object' && typeof t.solidAt === 'function';
  bus.on('impact', (e) => {
    const d = e.dir3 || e.dir || [1, 0];
    const ev = { x: e.x, y: e.y, z: e.z || 0, dir: [d[0], d[1], d[2] || 0], energy: e.energy === undefined ? 30 : e.energy, target: isTarget(e.target) ? e.target : undefined };
    if (vehicles) vehicles.remember('impact', ev);
    destruct.impact(ev);
  });
  // ---- 3D shots (a shot curving towards the camera): the first destructible texel along the path (x, y, z) + t (dx, dy,
  // dz), t in px of the path; every slab is met at its own depth, the foreground's included
  function march3(x, y, z, dx, dy, dz, maxT) {
    let best = null;
    for (const t of destruct.targets) {
      if (t._launched) continue;
      let t0 = 0, t1 = best ? best.t : maxT;
      const zA = t.zFront - 6, zB = t.zBase + 6;
      if (Math.abs(dz) > 1e-6) { let a = (zA - z) / dz, b = (zB - z) / dz; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (z < zA || z > zB) continue;
      if (Math.abs(dx) > 1e-9) { let a = (t.X0 - x) / dx, b = (t.X1 - x) / dx; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (x < t.X0 || x > t.X1) continue;
      if (Math.abs(dy) > 1e-9) { let a = (t.Y0 - y) / dy, b = (t.Y1 - y) / dy; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (y < t.Y0 || y > t.Y1) continue;
      if (t0 > t1) continue;
      const step = Math.max(0.5, t.texelWorld * 0.8);
      for (let s = t0; s <= t1 && (!best || s < best.t); s += step) {
        const X = x + dx * s, Y = y + dy * s, code = t.solidAt(X, Y);
        if (!code) continue;
        // (a building's wall stands at its own depth; anything else is met where the path crosses it)
        const Zp = z + dz * s;
        if (t.kind === 'building' && Math.abs(t.zOfCode(code - 1) - Zp) > 10) continue;
        best = { t: s, x: X, y: Y, z: Zp, target: t };
        break;
      }
    }
    return best;
  }
  if (game.weapon) {
    game.weapon.hitTest3 = (x, y, z, dx, dy, dz, maxT) => {
      if (!frontDone) registerFront();
      const h = march3(x, y, z, dx, dy, dz, maxT);
      return h && { t: h.t, x: h.x, y: h.y, z: h.z, normal: [-dx, -dy], target: h.target };
    };
  }
  // the bullets stop on what breaks (see the header)
  if (game.weapon && 'hitTest' in game.weapon) {
    game.weapon.hitTest = (x, y, z, dx, dy, maxT) => {
      let h = march(x, y, z, dx, dy, maxT);
      const r = rooms && rooms.march(x, y, z, dx, dy, h ? h.t : maxT);
      if (r) h = r;
      return h && { t: h.t, x: h.x, y: h.y, z: h.z, normal: [-dx, -dy], target: h.target };
    };
  }

  // ---- events: destruction -> game
  destruct.on('shake', (e) => { if (!quiet) bus.emit('shake', { strength: Math.min(1, e.strength) }); });
  destruct.on('explode', (e) => { if (!quiet && !e.quiet) bus.emit('explode', { ...e, source: 'destruct' }); });

  /** The first solid texel of a destructible slab near the plane z along the ray, before maxT. */
  function march(x, y, z, dx, dy, maxT) {
    let best = null;
    for (const t of destruct.targets) {
      const reach = t.kind === 'building' ? 20 : 30;
      if (t.zFront > z + reach || t.zBase < z - reach) continue;
      // the ray's span inside the slab's box
      let t0 = 0, t1 = maxT;
      if (Math.abs(dx) > 1e-9) { let a = (t.X0 - x) / dx, b = (t.X1 - x) / dx; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (x < t.X0 || x > t.X1) continue;
      if (Math.abs(dy) > 1e-9) { let a = (t.Y0 - y) / dy, b = (t.Y1 - y) / dy; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (y < t.Y0 || y > t.Y1) continue;
      if (t0 > t1 || (best && t0 > best.t)) continue;
      const step = Math.max(0.5, t.texelWorld * 0.8);
      for (let s = t0; s <= t1 && (!best || s < best.t); s += step) {
        const X = x + dx * s, Y = y + dy * s, code = t.solidAt(X, Y);
        if (!code) continue;
        // (only a texel that really stands near the plane: a facade's relief may reach forward, its wall does not)
        const Z = t.zOfCode(code - 1);
        if (Math.abs(Z - z) <= reach) { best = { t: s, x: X, y: Y, z: Z, target: t }; break; }
      }
    }
    return best;
  }

  // ---- grenades
  let want = false, cool = 0, padY = false;
  /**
   * Throw a grenade from the player's hand. On the street it is lobbed low into the depth, at the shop in front
   * of the player (through its window or door; off the wall if there is none); inside a shop, forward.
   */
  function throwGrenade() {
    const p = game.player, z = game.rooms ? game.rooms.z : 0, street = z === 0;
    const dir = p.facing || 1;
    destruct.throwGrenade({ x: p.x + dir * 10, y: p.y + 36, z: z - 2, vx: dir * (street ? 60 : 220) + p.vx * 0.4, vy: street ? 100 : 200,
      vz: street ? 80 : 0, fuse: GR.fuse, energy: GR.energy, radius: GR.radius });
  }
  game.abilities.push({
    name: 'granada',
    update(dt) {
      cool -= dt;
      const pads = o.keys !== false && typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
      const pad = pads && [...pads].find((q) => q && q.connected);
      const y = !!(pad && pad.buttons[3] && pad.buttons[3].pressed);
      if (y && !padY) want = true;
      padY = y;
      if (want && cool <= 0 && game.player.control) { throwGrenade(); cool = 0.5; }
      want = false;
    },
  });
  if (o.keys !== false && typeof window !== 'undefined') window.addEventListener('keydown', (e) => { if (e.code === 'KeyG' && !e.repeat) want = true; });

  // ---- the game's colliders that stand for a destructible slab (crates): gone when most of it is gone
  const colliders = [];
  for (const s of game.player.world.solids) {
    const pts = [];
    for (const t of destruct.targets) {
      if (t.zFront > 4 || t.zBase < -4 || t.X1 < s.x0 || t.X0 > s.x1 || t.Y1 < s.y0 || t.Y0 > s.y1) continue;
      for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) {
        const X = s.x0 + (s.x1 - s.x0) * (0.1 + 0.2 * i), Y = s.y0 + (s.y1 - s.y0) * (0.12 + 0.25 * j);
        if (t.solidAt(X, Y)) pts.push(t, X, Y);
      }
    }
    if (pts.length >= 18) colliders.push({ s, pts });
  }
  let colCheck = 0;
  function watchColliders() {
    if (!colliders.length || ++colCheck % 10) return;
    for (let i = colliders.length - 1; i >= 0; i--) {
      const c = colliders[i];
      let n = 0;
      for (let k = 0; k < c.pts.length; k += 3) if (c.pts[k].solidAt(c.pts[k + 1], c.pts[k + 2])) n++;
      if (n > c.pts.length / 3 * 0.3) continue;
      const W = game.player.world.solids, j = W.indexOf(c.s);
      if (j >= 0) W.splice(j, 1);
      colliders.splice(i, 1);
    }
  }

  /**
   * The smoke of a shot, at the muzzle (x, y, z) along dir [dx, dy] (k = how much, 1 = a shot): wisps that drift
   * out of the barrel, rise and linger a few seconds, lit by the street, and a breath of it into the smoke of the
   * blasts (the fluid, smoke.js) so it joins it. For the game's weapons (weapon.js).
   */
  function muzzleSmoke(x, y, z, dir = [1, 0], k = 1) {
    const sys = destruct._sys, fx = sys.fx;
    for (let i = 0; i < Math.round(2 + 2 * k); i++) fx.puff(x + dir[0] * (4 + 6 * i), y + dir[1] * (4 + 6 * i), z - 2, 2.5 + 1.5 * k);
    if (sys.smoke) sys.smoke.emit({ x: x + dir[0] * 8, y, z, r: 6, soot: 0.5 * k, heat: 0.4 * k, up: 10, dur: 0.15 });
  }
  return { destruct, street, rooms, floors, vehicles, throwGrenade, muzzleSmoke, grenade: GR, registerFront };
}
