// AZAHAR destruction - THE GAME BRIDGE: the street breaks under the game (src/game/*), without changing the game.
//
//   const game = createGame(engine, { ... });          // the street is built
//   const bridge = attachDestruction(engine, game);     // { destruct, street, throwGrenade() }
//
// - registers the street (street.js) and parks three cars at the edge of the road; the debris land on the ground
// - runs destruct.update ONCE per rendered frame (it wraps game.draw): the game steps at 120 Hz, up to 12 steps per
//   frame, and the destruction budgets are per update
// - BULLETS: the game's ray only knows the game's colliders, so on 'shoot' the same ray is marched over the
//   destructible slabs near the walk plane (texels within 30 of its z: the market, the props against the facades,
//   the kerb; 20 for buildings); the first solid texel before the game's own hit is struck when the tracer gets
//   there (distance / tracer speed), and the game's own 'impact' of that shot is then ignored. Other 'impact's
//   (crates, walls) go through.
//   (The tracer itself still flies on to the game's hit: the weapon is the gameplay session's.)
// - UNITS: game bullet energy 1 -> 30 here, game explode energy 3 -> 100 (a grenade)
// - EVENTS back to the bus: every explosion of the destruction (grenades, gas bottles, cars) as 'explode'
//   { x, y, z, radius, energy, source: 'destruct' } (ignored by this bridge) and its shakes as 'shake' (0..1)
// - GRENADES: an ability (game.abilities): G (keyboard) or Y (gamepad) throws one from the hand, low into the depth
//   of the street, at the shop in front of the player; bridge.throwGrenade() does the same from scripts
// - colliders of the game (crates to jump on) that lose most of their slab stop colliding

import { createDestruct, placeDestructible } from './index.js';
import { makeSceneDestructible } from './street.js';
import { raycast } from '../game/physics.js';
import { makeCar } from '../art/city/vehicles.js';
import { parallax } from '../constants.js';

// the game already speaks destruct units (energy 30 = a bullet, 100 = a hand grenade), so nothing is rescaled
const BULLET = 30, EXPLODE = 100;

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
  const destruct = createDestruct(engine, { autoUpdate: false, seed: o.seed || 23, maxBodies: o.maxBodies || 1200, maxLights: o.maxLights || 6 });
  // (never the player's puppet nor the shots: animated sprites are not slabs)
  const street = makeSceneDestructible(destruct, engine, { xMin: o.xMin, xMax: o.xMax, exclude: [game.avatar && game.avatar.layer, game.weapon && game.weapon.layer].filter(Boolean) });
  // cars parked at the edge of the road (the street keeps its road for the traffic: these are the game's own)
  if (o.parked !== false) {
    const layer = engine.scene.addLayer({ name: 'aparcados', z: -60, lit: true }), pk = parallax(layer.z);
    for (const [X, seed, body, side] of o.parked || [[380, 12, 'hatch', 'left'], [1240, 3, 'saloon', 'right'], [1880, 8, 'hatch', 'left']]) {
      const c = placeDestructible(destruct, layer, makeCar(seed, { body, side, lights: 'parked' }), X * pk, -6 * pk, { caster: 1, lights: (l) => l.type === 'point' });
      for (const t of c.targets) street.targets.push(t);
    }
  }
  const GR = { energy: 150, radius: 80, fuse: 1.5, ...(o.grenade || {}) };

  // ---- one destruction update per rendered frame, on the game clock
  const timers = [];
  let last = game.time;
  const draw = game.draw;
  game.draw = function () {
    const now = game.time;
    for (let i = timers.length - 1; i >= 0; i--) if (timers[i].t <= now) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
    // one update per frame; a long gap (a capture that jumps ahead, a stall) is caught up in steps of 1/60 s
    let dt = Math.max(0, now - last);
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
    quiet++;
    try { destruct.explode({ x: e.x, y: e.y, z: e.z || 0, radius: e.radius, energy: e.energy === undefined ? EXPLODE : e.energy }); } finally { quiet--; }
  });
  const skips = [];             // game impacts to ignore: shots that a destructible stopped first
  bus.on('impact', (e) => {
    const now = game.time;
    const k = skips.findIndex((s) => Math.abs(s - now) < 0.05);
    if (k >= 0) { skips.splice(k, 1); return; }
    const d = e.dir || [1, 0];
    destruct.impact({ x: e.x, y: e.y, z: e.z || 0, dir: [d[0], d[1], 0], energy: e.energy || BULLET });
  });
  bus.on('shoot', (e) => {
    const T = game.weapon.tune, d = e.dir || [1, 0], z = e.z || 0;
    const h = raycast(game.player.world, e.x, e.y, d[0], d[1], T.range);
    const tGame = h ? h.t : T.range;
    const hit = march(e.x, e.y, z, d[0], d[1], tGame);
    if (!hit) return;
    const now = game.time;
    if (h) skips.push(now + tGame / T.speed);
    timers.push({ t: now + hit.t / T.speed, fn: () => destruct.impact({ x: hit.x, y: hit.y, z: hit.z, dir: [d[0], d[1], 0], energy: T.energy || BULLET, target: hit.target }) });
  });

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
    destruct.throwGrenade({ x: p.x + dir * 10, y: p.y + 46, z: z - 2, vx: dir * (street ? 60 : 220) + p.vx * 0.4, vy: street ? 100 : 200,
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

  return { destruct, street, throwGrenade, grenade: GR };
}
