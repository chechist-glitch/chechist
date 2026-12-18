// AZAHAR art - player: the PUPPET. The character as a LIVE SKELETON, redrawn as pixel art every time it moves: the
// same eight flat layers as the sheet (character.js PARTS: lonchas with whole height levels), but drawn from a pose
// that has physics in it instead of a stored frame.
//
//   key pose    what the controller asks for (player.js p.state / p.anim -> poses.js), at a continuous phase: gait
//               cycles and flips are sampled anywhere, keyed clips are blended between their frames
//   springs     the drawn pose CHASES the key pose (damped springs per channel: hips, lean, head, arms, the coat's
//               flare / lift / sway, the scarf tail, the hair tuft, the antenna), so it has weight and overshoot;
//               the body's own acceleration pushes them: leaning into a start and back on a skid, the coat and the
//               scarf flying out when the body brakes or falls, the hips giving on a landing, the antenna wobbling,
//               a breeze; the bus kicks them (a shot: recoil; an explosion: a shove away from it; a camera shake)
//   contacts    hands and planted feet are not springs: hands stay on what they hold (the key pose puts them there),
//               planted feet stand on what is under them (foot IK on the world: kerbs, crates, stair steps)
//   aim         the aiming arms and the gun are drawn turned to player.aimLocal about the shoulder (IK), never a
//               rotated sprite; muzzle(p) / shoulder(p) come from that skeleton
//   pixels      the drawn pose is snapped to the texel grid with hysteresis (no shimmer when it barely moves) and
//               redrawn only when the snapped pose changes; the redraw rasterises each part straight at 58 px
//               (raster.js), relights its levels and re-uploads one small texture (engine.updateTexture)
//
// Drop-in for createAvatar (src/game/avatar.js): layer, sprites, fill, fillDz, z, scale, visible, clip, frame, aim,
// update(p, t), snapshot(), place(alpha), muzzle(p), shoulder(p). The simulation (update) runs in fixed steps, so
// scripted captures stay deterministic (the breeze is a function of time).

import { Cel } from './raster.js';
import { poseOf, CLIPS, SCALE } from './poses.js';
import { skeleton, drawPart, PARTS, PART_DZ, muzzleOf } from './character.js';
import { createSpriteData, RELIEF_SCALE } from '../spritedata.js';
import { levelNormals } from '../city/core.js';
import { CAM_D } from '../../constants.js';

const CW = 80, CH = 82, OX = 40, OY = 74;          // one part's cel: the feet at texel (OX, OY)
/** clips whose poses are functions of a continuous phase (poseOf takes a fractional frame) */
const CONTINUOUS = { idle: 1, walk: 1, run: 1, crouchWalk: 1, climb: 1, hang: 1, shimmy: 1, flip: 1, roll: 1 };

/** spring channels: [natural frequency Hz, damping ratio]; the drawn pose chases the key pose through these */
export const PUPPET_TUNING = {
  // the body is quick and firm (an athlete, not a marionette); the cloth keeps some flow
  hip: [12, 0.72], lean: [9, 0.78], head: [8, 0.66], arm: [13, 0.68], foot: [15, 0.82],
  flare: [3.4, 0.38], lift: [4, 0.42], sway: [3, 0.36], scarf: [2.8, 0.3], hair: [6, 0.32], antenna: [9, 0.14], kick: [12, 0.5],
  // pushes (design units per unit of body acceleration, world px/s^2)
  leanAccel: 0.00026, leanMax: 0.24, flareAccel: 0.09, liftFall: 1.1, scarfAccel: 0.12, hairAccel: 2.2, antennaAccel: 2.2,
  land: 0.22,          // the hips give by landSpeed x this (design px/s of the hip spring)
  recoil: 7,           // the aim kicks up (rad/s) on a shot
  blast: 140,          // px/s shove of an explosion of energy 100 next to the player
  wind: 0.18,          // breeze on the coat and the scarf
  snap: 0.62,          // hysteresis of the texel grid (texels)
  cliff: 3, rim: 3,    // normals: how steep a level edge and the silhouette tilt (the engine's rim light lives there)
  gap: 0.7,            // air between the cards of every part (sprite.gap: the kit's exploded drawing)
  // light: a faint eye light (the scene's neons carve the figure), and its own small lights that light around it
  fill: 0.3, fillRadius: 70, visor: [0.35, 0.9, 1.0, 0.7, 46], led: [1.0, 0.3, 0.85, 0.5, 30],   // r, g, b, intensity, radius
  // the rim rig: the two scene lights that weigh most where the player stands lend their colour to two kickers
  // just behind the figure (a light from behind only catches the tilted edges and the silhouette: neon cut-outs)
  kickGain: 1.6, kickMax: 1.5, kickRim: 3.5, kickRadius: 46, kickBack: 16, kickSide: 14, kickEvery: 0.25,
  // and the pixel-art way: the silhouette texels that face those lights are painted with their colour, glowing
  rimPaint: 0.9, rimGlow: 0.3, rimLight: 0.35, rimMin: 0.3,
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, u) => a + (b - a) * u;

/** blend two poses (numbers, arrays and nested objects); hands only where both have them */
function blend(A, B, u) {
  if (typeof A === 'number') return typeof B === 'number' ? lerp(A, B, u) : A;
  if (Array.isArray(A)) return A.map((v, i) => lerp(v, B && B[i] !== undefined ? B[i] : v, u));
  if (A && typeof A === 'object') {
    const o = {};
    for (const k in A) o[k] = B && k in B ? blend(A[k], B[k], u) : A[k];
    return o;
  }
  return u < 0.5 ? A : B;
}

/** the key pose of a clip at a continuous frame f */
function poseAt(clip, f) {
  const n = CLIPS[clip].n;
  if (CONTINUOUS[clip]) return poseOf(clip, ((f % n) + n) % n);
  const i0 = clamp(Math.floor(f), 0, n - 1), u = clamp(f - i0, 0, 1), i1 = Math.min(n - 1, i0 + 1);
  const A = poseOf(clip, i0);
  if (i1 === i0 || u < 0.02) return A;
  const B = poseOf(clip, i1);
  if (!A.hands !== !B.hands) return u < 0.5 ? A : B;
  return blend(A, B, u);
}

/** which clip the controller state shows, at which continuous frame */
function keyOf(p, t) {
  if (p.anim && CLIPS[p.anim.clip]) return [p.anim.clip, p.anim.f === undefined ? p.anim.frame : p.anim.f];
  const K = SCALE;
  switch (p.state) {
    case 'walk': case 'run': return [p.state, p.gait * CLIPS[p.state].n];
    case 'jump': return ['jump', clamp((300 * K - p.vy) / (180 * K), 0, 1)];
    case 'fall': return ['fall', 0.5 + 0.5 * Math.sin(t * 9)];
    case 'land': return ['land', clamp(p.stateTime / 0.16, 0, 1)];
    case 'crouch': return ['crouch', 0.5 + 0.5 * Math.sin(t * 3)];
    default: return ['idle', t * 4];
  }
}

/** a damped spring: x chases target */
function spring(s, target, [hz, zeta], dt, push = 0) {
  const w = 2 * Math.PI * hz;
  s.v += (w * w * (target - s.x) - 2 * zeta * w * s.v + push) * dt;
  s.x += s.v * dt;
  return s.x;
}
const S0 = (x = 0) => ({ x, v: 0 });

/**
 * @param {Object} engine
 * @param {Object} [o]  { z = 0, fill (intensity of the eye light, default 0.75), tune (PUPPET_TUNING overrides) }
 */
export function createPuppet(engine, o = {}) {
  const T = { ...PUPPET_TUNING, ...(o.tune || {}) };
  // the texture: one cel per part side by side, redrawn in place
  const atlas = createSpriteData(CW * PARTS.length, CH);
  atlas.frames = PARTS.map((_, k) => ({ x: k * CW, y: 0, w: CW, h: CH, ax: OX, ay: CH - OY }));
  atlas.relief = { scale: RELIEF_SCALE, max: 0 };
  atlas.meta = { kind: 'player' };
  const tex = engine.createTexture(atlas);
  const layer = engine.scene.addLayer({ name: 'player', z: o.z || 0, lit: true });
  const sprites = PARTS.map((part, k) => layer.add(tex, { dz: PART_DZ[part], order: k, caster: 0, frame: k }));
  for (const [k, s] of sprites.entries()) { s.frame = k; s.gap = T.gap; }
  const fill = engine.scene.addLight({ type: 'point', color: [0.62, 0.74, 1.0], intensity: o.fill === undefined ? T.fill : o.fill, radius: T.fillRadius, size: 10, castShadow: false, rim: 1.6 });
  fill._noDim = true;
  const kick = [0, 1].map(() => {
    const L = engine.scene.addLight({ type: 'point', color: [1, 0.3, 0.9], intensity: 0, radius: T.kickRadius, size: 4, castShadow: false, rim: T.kickRim, specular: 0.4 });
    L._noDim = true; L.lookFree = true;
    return L;
  });
  let kickT = -1;
  const kickPick = [null, null];
  /** the two scene lights that light the place the most (intensity x colour / distance), not the player's own */
  function pickKick(x, y, z) {
    let a = null, wa = 0, b = null, wb = 0;
    for (const L of engine.scene.lights) {
      if (!L.enabled || L === fill || own.includes(L) || kick.includes(L)) continue;
      const dx = L.x - x, dy = L.y - y, dz = (L.z || 0) - z, d2 = dx * dx + dy * dy + dz * dz, r = L.radius || 120;
      if (d2 > r * r * 1.5) continue;
      const w = (L.driver ? L.driver.value : 1) * (L.intensity || 0) * Math.max(L.color[0], L.color[1], L.color[2]) / (1 + d2 / 3600);
      if (w > wa) { b = a; wb = wa; a = L; wa = w; } else if (w > wb) { b = L; wb = w; }
    }
    kickPick[0] = a ? { L: a, w: wa } : null; kickPick[1] = b ? { L: b, w: wb } : null;
  }
  // its own small lights: the visor and the pack's LED light what is around the player (they ride on the skeleton)
  const own = [T.visor, T.led].map(([r, g, b, i, rad]) => {
    const L = engine.scene.addLight({ type: 'point', color: [r, g, b], intensity: i, radius: rad, size: 3, castShadow: false });
    L._noDim = true; L.lookFree = true;
    return L;
  });
  const cels = PARTS.map(() => new Cel(CW, CH, OX, OY, SCALE));
  const scratch = createSpriteData(CW, CH), lv = new Float32Array(CW * CH), union = new Uint8Array(CW * CH);
  const partKeys = PARTS.map(() => ''), boxes = PARTS.map(() => null);   // what each part's cel shows, where

  // live state: the springs (design units), the last body velocity, the snapped pose last drawn
  const sp = {
    hipX: S0(), hipY: S0(36), lean: S0(0.04), head: S0(), fsh: S0(), fel: S0(), bsh: S0(), bel: S0(),
    ffx: S0(4.5), ffy: S0(), bfx: S0(-4.5), bfy: S0(),
    flare: S0(0.1), lift: S0(), sway: S0(), scarf: S0(0.2), hairX: S0(), hairY: S0(), antenna: S0(), kick: S0(), shove: S0(),
  };
  const snapped = {}, last = { vx: 0, vy: 0, t: null, landT: -1 };
  let K = null, KA = null, drawn = null, busOn = null, aimAng = 0, drawnT = -1, aimSk = null, handsBusy = false;
  /** the aiming skeleton of the latest pose (pure maths, no drawing): the gun up and turned to the aim, as the weapon
   *  needs it in the very step it fires, before any redraw */
  const aimSkeleton = (p) => {
    if (!drawn) return null;
    // (the recoil is only drawn: the shot leaves along the aim itself, from the muzzle turned exactly to it)
    const a = p ? clamp(p.aimLocal === null || p.aimLocal === undefined ? 0 : p.aimLocal, -1.5, 1.5) : aimAng;
    if (!aimSk || aimSk._a !== a) { aimSk = handsBusy ? skeleton(drawn, false) : skeleton(drawn, true, a); aimSk._a = a; }
    return aimSk;
  };
  const cur = { x: 0, y: 0, z: o.z || 0, facing: 1 }, prev = { ...cur };

  /** keep a value on the grid of step g until it moves more than T.snap steps away from it */
  const snap = (key, v, g) => {
    const s = snapped[key];
    if (s === undefined || Math.abs(v - s) > g * T.snap) snapped[key] = Math.round(v / g) * g;
    return snapped[key];
  };

  /** the ground under a world x near height y (foot IK): solid tops, ledges, ramps, the floor */
  function groundAt(W, x, y) {
    let best = W.floorY || 0;
    const hiY = y + 14 * SCALE, loY = y - 10 * SCALE;
    const take = (gy) => { if (gy <= hiY && gy > best) best = gy; };
    for (const s of W.solids) if (x >= s.x0 && x <= s.x1) take(s.y1);
    for (const l of W.ledges) if (x >= l.x0 && x <= l.x1 && l.y <= y + 2) take(l.y);
    for (const r of W.ramps) {
      if (r.gate && y <= (W.floorY || 0) + 0.5) continue;
      if (x < r.x0 || x > r.x1) continue;
      take(r.y0 + (r.y1 - r.y0) * (x - r.x0) / Math.max(r.x1 - r.x0, 1e-6));
    }
    return Math.max(best, loY);
  }

  function onBus(bus) {
    bus.on('shoot', () => { sp.kick.v += T.recoil; sp.lean.v -= 1.6; sp.shove.v -= 30; });
    bus.on('explode', (e) => {
      const pl = av._p; if (!pl) return;
      const dx = pl.x - (+e.x || 0), dy = pl.y + 30 * SCALE - (+e.y || 0), d = Math.hypot(dx, dy);
      const R = Math.max(40, (+e.radius || 60) * 4), s = clamp((+e.energy || 30) / 100, 0, 2) * clamp(1 - d / R, 0, 1);
      if (s <= 0) return;
      const dir = (dx >= 0 ? 1 : -1) * (pl.facing || 1);               // away from the blast, in body space
      sp.shove.v += dir * s * T.blast; sp.lean.v += dir * s * 5; sp.hipY.v -= s * 60;
      sp.flare.v -= dir * s * 9; sp.scarf.v -= dir * s * 12; sp.hairX.v -= dir * s * 60; sp.antenna.v -= dir * s * 20; sp.lift.v += s * 30;
    });
    bus.on('shake', (e) => { const s = clamp(+e.strength || 0, 0, 1); sp.hipY.v -= s * 25; sp.antenna.v += s * 14; sp.hairY.v += s * 30; });
  }

  /** the drawn pose for the controller state (springs advanced by dt) */
  function step(p, t, dt) {
    const f = p.facing || 1;
    const [clip, fr] = keyOf(p, t);
    const P = poseAt(clip, fr);
    // the body's acceleration (body space: + = forward), clamped (a landing is a step change)
    const ax = clamp((p.vx - last.vx) / dt * f, -2500, 2500), ay = clamp((p.vy - last.vy) / dt, -3000, 3000);
    last.vx = p.vx; last.vy = p.vy;
    const air = p.support === null || p.support === undefined ? !p.grounded : false;
    // landing: the hips give
    if (p.landSpeed && p.state === 'land' && p.stateTime < 0.02 && last.landT !== p.landSpeed) { sp.hipY.v -= p.landSpeed * T.land; last.landT = p.landSpeed; }
    const wind = T.wind * (0.6 + 0.4 * Math.sin(t * 0.7) + 0.25 * Math.sin(t * 2.3 + 1)) * -f;   // from +x, in body space
    // ---- springs
    const shove = spring(sp.shove, 0, T.hip, dt);
    const hx = spring(sp.hipX, P.hip[0], T.hip, dt) + shove * 0.04, hy = spring(sp.hipY, P.hip[1], T.hip, dt);
    const lean = spring(sp.lean, P.lean + clamp(ax * T.leanAccel, -T.leanMax, T.leanMax), T.lean, dt);
    const head = spring(sp.head, P.head, T.head, dt);
    const arms = { front: { sh: spring(sp.fsh, P.arms.front.sh, T.arm, dt), el: spring(sp.fel, P.arms.front.el, T.arm, dt) },
      back: { sh: spring(sp.bsh, P.arms.back.sh, T.arm, dt), el: spring(sp.bel, P.arms.back.el, T.arm, dt) } };
    const coat = {
      flare: spring(sp.flare, P.coat.flare + wind * 0.5, T.flare, dt, ax * T.flareAccel),
      lift: spring(sp.lift, P.coat.lift, T.lift, dt, (air ? -ay : 0) * T.liftFall * 0.1),
      sway: spring(sp.sway, P.coat.sway, T.sway, dt, ax * 0.01),
    };
    const scarf = spring(sp.scarf, P.coat.flare + 0.25 + Math.min(1, Math.abs(p.vx) / (212 * SCALE)) * 0.3 + wind, T.scarf, dt, ax * T.scarfAccel);
    const hair = [spring(sp.hairX, 0, T.hair, dt, -ax * T.hairAccel * 0.1), spring(sp.hairY, 0, T.hair, dt, (air ? -ay : 0) * 0.02)];
    const antenna = spring(sp.antenna, Math.min(1, Math.abs(p.vx) / (212 * SCALE)) * 0.4, T.antenna, dt, ax * T.antennaAccel * 0.001 - (air ? ay * 0.0006 : 0));
    // ---- feet: planted feet stand on the world (foot IK), lifted ones swing on springs
    const feet = {};
    const grounded = p.grounded && p.mode !== 'slide' && p.mode !== 'roll' && !P.spin;
    for (const side of ['front', 'back']) {
      const kf = P.feet[side], sx = side === 'front' ? sp.ffx : sp.bfx, sy = side === 'front' ? sp.ffy : sp.bfy;
      if (grounded && kf[1] < 1.5 && p.world) {
        const gy = groundAt(p.world, p.x + kf[0] * SCALE * f, p.y);
        sx.x = kf[0]; sx.v = 0; sy.x = kf[1] + (gy - p.y) / SCALE; sy.v = 0;
      } else { spring(sx, kf[0], T.foot, dt); spring(sy, kf[1], T.foot, dt); }
      feet[side] = [sx.x, sy.x];
    }
    // a foot lower than the body's support (an edge) brings the hips down with it
    const drop = Math.min(0, feet.front[1], feet.back[1]) * 0.6;
    // the cloth and the springs have their reach: past it they would tear the drawing apart
    coat.flare = clamp(coat.flare, -0.6, 1.25); coat.lift = clamp(coat.lift, -7, 9); coat.sway = clamp(coat.sway, -2.5, 2.5);
    const L = { ...P, hip: [hx, hy + drop], lean, head, arms, coat, scarf: clamp(scarf, -0.5, 1.35), hair: [clamp(hair[0], -3, 3), clamp(hair[1], -2.5, 2.5)], feet };
    L.antennaBend = clamp(antenna, -1.1, 1.1);
    // aim: the arms turn to player.aimLocal (up +), the head follows a little
    const aiming = p.aim < p.tune.aimHold && CLIPS[clip].aim !== false;
    const kick = spring(sp.kick, 0, T.kick, dt);
    aimAng = clamp((p.aimLocal === null || p.aimLocal === undefined ? 0 : p.aimLocal) + kick * 0.6, -1.5, 1.5);
    if (aiming) L.head = head - aimAng * 0.35;
    av.clip = clip; av.frame = Math.floor(fr); av.aim = aiming;
    handsBusy = CLIPS[clip].aim === false;
    aimSk = null;
    return L;
  }

  /** neon cut-outs: silhouette texels whose outward side faces a rim light take its colour (glow + a lighter tone) */
  function paintRim(cel, rims) {
    if (!rims.length) return;
    const { w, h, c, e, noOl } = cel, [bx0, by0, bx1, by1] = cel.bb, hits = [];
    const empty = (x, y) => x < 0 || y < 0 || x >= w || y >= h || !union[y * w + x];     // outside the whole figure
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
      const i = y * w + x;
      if (!c[i * 4 + 3] || noOl[i]) continue;
      let nx = 0, ny = 0;
      for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) if ((j || k) && empty(x + k, y + j)) { nx += k; ny -= j; }
      const nl = Math.hypot(nx, ny);
      if (!nl) continue;
      nx /= nl; ny /= nl;
      let r = 0, g = 0, b = 0, lit = 0;
      for (const q of rims) {
        const d = nx * q.dx + ny * q.dy - T.rimMin;
        if (d <= 0) continue;
        const s = d / (1 - T.rimMin) * q.k;
        r += q.c[0] * s; g += q.c[1] * s; b += q.c[2] * s; lit = Math.max(lit, s);
      }
      if (lit > 0) hits.push(i, r, g, b, lit);
    }
    for (let q = 0; q < hits.length; q += 5) {
      const i = hits[q], r = hits[q + 1], g = hits[q + 2], b = hits[q + 3], lit = hits[q + 4];
      e[i * 3] = Math.min(255, e[i * 3] + r * 255 * T.rimGlow); e[i * 3 + 1] = Math.min(255, e[i * 3 + 1] + g * 255 * T.rimGlow); e[i * 3 + 2] = Math.min(255, e[i * 3 + 2] + b * 255 * T.rimGlow);
      const m = T.rimLight * lit;
      c[i * 4] = Math.min(255, c[i * 4] + (r / Math.max(lit, 1e-3) * 255 - c[i * 4]) * m);
      c[i * 4 + 1] = Math.min(255, c[i * 4 + 1] + (g / Math.max(lit, 1e-3) * 255 - c[i * 4 + 1]) * m);
      c[i * 4 + 2] = Math.min(255, c[i * 4 + 2] + (b / Math.max(lit, 1e-3) * 255 - c[i * 4 + 2]) * m);
    }
  }

  /** snap the live pose to the texel grid (hysteresis) and redraw the parts if it changed */
  function redraw() {
    if (!drawn) return;
    // pixel art moves on its own beat: at most 30 new drawings a second
    if (drawnT >= 0 && last.t - drawnT < 1 / 30 - 1e-6) return;
    drawnT = last.t;
    const L = drawn, g = 1 / SCALE;              // one texel in design px
    const D = {
      ...L,
      hip: [snap('hx', L.hip[0], g), snap('hy', L.hip[1], g)], lean: snap('lean', L.lean, 0.035), head: snap('head', L.head, 0.05),
      arms: { front: { sh: snap('fsh', L.arms.front.sh, 0.05), el: snap('fel', L.arms.front.el, 0.05) }, back: { sh: snap('bsh', L.arms.back.sh, 0.05), el: snap('bel', L.arms.back.el, 0.05) } },
      feet: { front: [snap('ffx', L.feet.front[0], g), snap('ffy', L.feet.front[1], g)], back: [snap('bfx', L.feet.back[0], g), snap('bfy', L.feet.back[1], g)] },
      coat: { flare: snap('fl', L.coat.flare, 0.04), lift: snap('li', L.coat.lift, g * 0.7), sway: snap('sw', L.coat.sway, 0.3) },
      scarf: snap('sc', L.scarf, 0.05), hair: [snap('hrx', L.hair[0], g * 0.7), snap('hry', L.hair[1], g * 0.7)],
      spin: L.spin ? snap('spin', L.spin, Math.PI / 32) : 0,
    };
    if (L.hands) D.hands = Object.fromEntries(Object.entries(L.hands).map(([k, v]) => [k, [snap('h' + k + 'x', v[0], g), snap('h' + k + 'y', v[1], g)]]));
    const ab = snap('ant', L.antennaBend, 0.1), am = av.aim ? snap('aim', aimAng, 0.03) : 0;
    const rims = kickPick.filter(Boolean).map((q) => {
      const L = q.L, dx = (L.x - cur.x) * cur.facing, dy = L.y - (cur.y + 32), d = Math.hypot(dx, dy) || 1;
      const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 8)) * (Math.PI / 8);
      return { dx: Math.cos(a), dy: Math.sin(a), c: L.color.map((v) => Math.round(v * 8) / 8), k: Math.round(Math.min(1, q.w * T.rimPaint) * 8) / 8 };
    });
    const common = JSON.stringify([D.hip, D.lean, D.spin, rims]);
    const partKey = {
      backArm: [D.arms.back, D.hands, av.aim, am], frontArm: [D.arms.front, D.hands, av.aim, am], gun: [D.arms.front, D.hands, av.aim, am, D.sling],
      backLeg: [D.feet.back, D.tilt.back], frontLeg: [D.feet.front, D.tilt.front], pack: [ab], body: [D.head, D.hair], coat: [D.coat, D.scarf],
    };
    const keys = PARTS.map((part) => common + JSON.stringify(partKey[part]));
    if (keys.every((k, i) => k === partKeys[i])) return;
    K = skeleton(D, false); K.antenna = ab;
    KA = av.aim ? skeleton(D, true, am) : null;
    if (KA) KA.antenna = ab;
    let top = atlas.relief.max;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    // draw the parts that changed, then the figure's whole silhouette (all the cels), then the neon cut-outs on it
    const changed = [];
    for (let k = 0; k < PARTS.length; k++) {
      if (keys[k] === partKeys[k]) continue;
      partKeys[k] = keys[k];
      const cel = cels[k].clear();
      cel.spin(D.spin || 0, ...(D.pivot || [0, 0]));
      drawPart(cel, PARTS[k], K, D, KA);
      cel.rot = null;
      cel.edges();
      cel.outline(0.55);
      changed.push(k);
    }
    if (rims.length) {
      union.fill(0);
      for (const cl of cels) {
        const [x0, y0, x1, y1] = cl.bb;
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (cl.c[(y * CW + x) * 4 + 3]) union[y * CW + x] = 1;
      }
      for (const k of changed) paintRim(cels[k], rims);
    }
    for (const k of changed) {
      const cel = cels[k];
      // relight this part's painted box (plus a rim) in a compact scratch SpriteData
      const [bx0, by0, bx1, by1] = cel.bb, ok = bx1 >= bx0;
      const X0 = ok ? Math.max(0, bx0 - 1) : 0, Y0 = ok ? Math.max(0, by0 - 1) : 0;
      const bw = ok ? Math.min(CW - 1, bx1 + 1) - X0 + 1 : 0, bh = ok ? Math.min(CH - 1, by1 + 1) - Y0 + 1 : 0;
      // clear what the part left in the atlas last time, then write the new box
      const old = boxes[k];
      if (old) for (let y = old[1]; y < old[1] + old[3]; y++) {
        const di = (y * atlas.w + k * CW + old[0]) * 4;
        atlas.albedo.fill(0, di, di + old[2] * 4); atlas.emissive.fill(0, di, di + old[2] * 4);
        for (let x = 0; x < old[2]; x++) { atlas.normal[di + x * 4] = 128; atlas.normal[di + x * 4 + 1] = 128; atlas.normal[di + x * 4 + 2] = 0; atlas.normal[di + x * 4 + 3] = 0; }
      }
      const dirty = old ? [Math.min(old[0], X0), Math.min(old[1], Y0), Math.max(old[0] + old[2], X0 + bw), Math.max(old[1] + old[3], Y0 + bh)] : [X0, Y0, X0 + bw, Y0 + bh];
      boxes[k] = bw ? [X0, Y0, bw, bh] : null;
      if (bw) {
        const n = bw * bh, C = { w: bw, h: bh, albedo: scratch.albedo.subarray(0, n * 4), normal: scratch.normal.subarray(0, n * 4), emissive: scratch.emissive.subarray(0, n * 4) };
        const H = lv.subarray(0, n);
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
          const j = y * bw + x, i = (Y0 + y) * CW + X0 + x;
          C.normal[j * 4] = 128; C.normal[j * 4 + 1] = 128; C.normal[j * 4 + 2] = cel.g[i]; C.normal[j * 4 + 3] = 255;
          C.emissive[j * 4 + 3] = 255;
          if (!cel.c[i * 4 + 3]) { C.albedo[j * 4 + 3] = 0; C.emissive[j * 4] = C.emissive[j * 4 + 1] = C.emissive[j * 4 + 2] = 0; H[j] = 0; continue; }
          C.albedo[j * 4] = cel.c[i * 4]; C.albedo[j * 4 + 1] = cel.c[i * 4 + 1]; C.albedo[j * 4 + 2] = cel.c[i * 4 + 2]; C.albedo[j * 4 + 3] = 255;
          C.emissive[j * 4] = cel.e[i * 3]; C.emissive[j * 4 + 1] = cel.e[i * 3 + 1]; C.emissive[j * 4 + 2] = cel.e[i * 3 + 2];
          H[j] = cel.lv[i];
        }
        levelNormals(C, H, { cliff: T.cliff, rim: T.rim });   // steep edges and silhouette: the neon behind carves them (rim)
        for (let y = 0; y < bh; y++) {
          const di = ((Y0 + y) * atlas.w + k * CW + X0) * 4;
          for (let x = 0; x < bw; x++) {
            const j = y * bw + x, a = C.albedo[j * 4 + 3] ? Math.min(255, Math.round(H[j] / RELIEF_SCALE)) : 0;
            C.normal[j * 4 + 3] = a;
            if (a * RELIEF_SCALE > top) top = a * RELIEF_SCALE;
          }
          atlas.albedo.set(C.albedo.subarray(y * bw * 4, (y + 1) * bw * 4), di);
          atlas.normal.set(C.normal.subarray(y * bw * 4, (y + 1) * bw * 4), di);
          atlas.emissive.set(C.emissive.subarray(y * bw * 4, (y + 1) * bw * 4), di);
        }
      }
      atlas.relief.max = top;
      if (dirty[2] > dirty[0]) engine.updateTexture(tex, atlas, { x: k * CW + dirty[0], y: dirty[1], w: dirty[2] - dirty[0], h: dirty[3] - dirty[1] });
    }
    av.redraws++;
    if (t0) av.redrawMs += performance.now() - t0;
  }

  const av = {
    fill, layer, sprites, tex, tune: T,
    /** the player's own lights (visor, pack LED) and the rim rig's two kickers */
    lights: own, kickers: kick,
    /** where the fill light sits: depth in front of the puppet's plane (world px; rooms.js brings it closer inside) */
    fillDz: -46,
    /** the clip and frame of the key pose, and whether the arms aim */
    clip: 'idle', frame: 0, aim: false,
    /** redraws so far and the ms they took (a cost probe) */
    redraws: 0, redrawMs: 0,
    get z() { return cur.z; },
    set z(v) { cur.z = v; },
    scale: 1,
    visible: true,
    _p: null,
    /** One simulation step: the pose chases the controller state. @param {Object} p  player.js @param {number} t */
    update(p, t) {
      av._p = p;
      if (p.bus && busOn !== p.bus) { busOn = p.bus; onBus(p.bus); }
      const dt = last.t === null ? 1 / 120 : clamp(t - last.t, 1 / 480, 1 / 30);
      last.t = t;
      drawn = step(p, t, dt);
      cur.x = p.x; cur.y = p.y; cur.facing = p.facing || 1;
      cur.z += p.depth || 0;                                    // a facade being climbed takes the body deeper
      for (const s of sprites) { s.flipX = cur.facing < 0; s.visible = av.visible !== false; }
    },
    /** Remember where the puppet is (call once at the start of every simulation step). */
    snapshot() { prev.x = cur.x; prev.y = cur.y; prev.z = cur.z; },
    /** Draw the current pose (if it changed) and put the sprites between the last two steps. */
    place(alpha = 1) {
      redraw();
      const x = prev.x + (cur.x - prev.x) * alpha, y = prev.y + (cur.y - prev.y) * alpha, z = prev.z + (cur.z - prev.z) * alpha;
      layer.z = z;
      const pz = CAM_D / (CAM_D + z);
      fill.x = x - cur.facing * 20; fill.y = y + 45; fill.z = z + av.fillDz;
      // the visor in front of the face, the LED on the pack behind
      const hd = K ? K.head : [3, 66], led = K ? K.T(-10.6, 15.5) : [-9, 52];
      own[0].x = x + (hd[0] + 6) * SCALE * cur.facing; own[0].y = y + (hd[1] + 1.5) * SCALE; own[0].z = z - 7;
      own[1].x = x + (led[0] - 2) * SCALE * cur.facing; own[1].y = y + led[1] * SCALE; own[1].z = z + 4;
      for (const L of own) L.enabled = av.visible !== false;
      // the rim rig: re-pick the lights now and then (a step of the simulation clock), place the kickers behind
      if (kickT < 0 || last.t - kickT > T.kickEvery || last.t < kickT) { kickT = last.t; pickKick(x, y + 32, z); }
      kickPick.forEach((q, k) => {
        const K2 = kick[k];
        if (!q || av.visible === false) { K2.intensity = 0; K2.enabled = false; return; }
        const L = q.L, dx = L.x - x, dy = L.y - (y + 32), d = Math.hypot(dx, dy) || 1;
        K2.enabled = true;
        K2.color[0] = L.color[0]; K2.color[1] = L.color[1]; K2.color[2] = L.color[2];
        K2.intensity = Math.min(T.kickMax, q.w * T.kickGain);
        K2.x = x + dx / d * T.kickSide; K2.y = y + 32 + dy / d * T.kickSide; K2.z = z + T.kickBack;
      });
      for (const s of sprites) { s.x = x * pz; s.y = y * pz; s.scale = av.scale * pz; s.rot = 0; }
    },
    /** World point of the muzzle (plane coordinates): the raised gun turned to the aim (the slung one while the hands
     *  are busy), from the latest pose. */
    muzzle(p) {
      const k = aimSkeleton(p);
      if (!k) return [p.x, p.y + 36 * SCALE];
      const m = muzzleOf(k.gun);
      return [p.x + m[0] * SCALE * (p.facing || 1) * av.scale, p.y + m[1] * SCALE * av.scale];
    },
    /** World point of the aiming shoulder (the pivot of the aim). */
    shoulder(p) {
      const k = aimSkeleton(p);
      if (!k) return [p.x, p.y + 44.5];
      const s = k.arms.front.sh;
      return [p.x + s[0] * SCALE * (p.facing || 1) * av.scale, p.y + s[1] * SCALE * av.scale];
    },
  };
  return av;
}
