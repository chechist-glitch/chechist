// AZAHAR art - player: the PUPPET. The character as a LIVE SKELETON, redrawn as pixel art every time it moves: a
// small 3D model of rounded pieces on the skeleton (volume.js) CUT INTO THIN SLICES in depth - one flat card per
// slice, at its own depth (sprite stacking: the volume shows when the camera orbits, tilts and zooms) - drawn from a
// pose that has physics in it instead of a stored frame.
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
// Methods (procedural animation with physics, after the GDC animation bootcamps - Overgrowth's few key poses blended
// continuously and chased by springs, Rain World's points and sticks):
//   active ragdoll   springs on every joint chase the key pose; contacts (hands on holds, planted feet) are exact
//   foot IK          planted feet stand on the world under them; the gait advances with the distance walked
//   weight           the body leans into accelerations, the arms and the head counter it; the hips give on landing
//   squash/stretch   the whole volume squashes on landing and stretches on take-off and in fast falls (the volume keeps)
//   anticipation     a take-off dips the hips before the stretch; recoil and blasts kick the springs
//   smears           fast moves (a sprint, a flip, a roll, a kick off a wall) leave a dithered trail behind the body
//   verlet           the plastic hem and the glowing cables are chains of points and sticks (Verlet integration) with
//                    gravity, wind and inertia, pulled softly towards the pose
//
// Drop-in for createAvatar (src/game/avatar.js): layer, sprites, fill, fillDz, z, scale, visible, clip, frame, aim,
// update(p, t), snapshot(), place(alpha), muzzle(p), shoulder(p). The simulation (update) runs in fixed steps, so
// scripted captures stay deterministic (the breeze is a function of time).

import { shade } from './raster.js';
import { piecesOf, sliceInto, VOLUME, MATS } from './volume.js';
import { poseOf, CLIPS, SCALE } from './poses.js';
import { skeleton, muzzleOf } from './character.js';
import { CLIMB } from './poses.js';
import { createSpriteData } from '../spritedata.js';
import { CAM_D } from '../../constants.js';

const CW = 80, CH = 82, OX = 40, OY = 74;          // one part's cel: the feet at texel (OX, OY)
/** clips whose poses are functions of a continuous phase (poseOf takes a fractional frame) */
const CONTINUOUS = { idle: 1, walk: 1, run: 1, crouchWalk: 1, climb: 1, hang: 1, shimmy: 1, flip: 1, roll: 1, sit: 1 };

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
  fps: 24,             // new drawings a second at most (the root still moves every frame)
  // squash and stretch (a spring on the height of the volume), its kicks
  squash: [6, 0.38], squashLand: 0.012, stretchJump: 4.5, stretchFall: 1 / 4000,
  // smears: from what speed (x the run), how far behind (s of motion)
  smearSpeed: 0.95, smearLag: 0.035,
  // verlet: gravity (world px/s^2), damping per step, pull towards the pose per step, constraint passes, cable slack
  vGravity: 900, vDamp: 0.985, vPull: 0.06, vIter: 3, slack: 1.18,
  // electricity: chance of an arc per drawing, how jagged
  arcChance: 0.5, arcJag: 1.6,
  zSpread: 1.1,        // world px of depth between two slices, in texels of depth (1 = touching cards)
  // light: a faint eye light (the scene's neons carve the figure), and its own small lights that light around it
  fill: 0.3, fillRadius: 70, visor: [1.0, 0.72, 0.32, 0.6, 40], led: [0.35, 0.85, 1.0, 0.55, 44],   // goggles, travel device (r, g, b, intensity, radius)
  arcLight: [0.72, 0.86, 1.0, 1.3, 60],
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
function poseAt(clip, f, o) {
  const n = CLIPS[clip].n;
  if (CONTINUOUS[clip]) return poseOf(clip, ((f % n) + n) % n, o);
  const i0 = clamp(Math.floor(f), 0, n - 1), u = clamp(f - i0, 0, 1), i1 = Math.min(n - 1, i0 + 1);
  const A = poseOf(clip, i0, o);
  if (i1 === i0 || u < 0.02) return A;
  const B = poseOf(clip, i1, o);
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
  const NS = VOLUME.NZ, COLS = 8, ROWS = Math.ceil(NS / COLS);
  const fxy = (k) => [(k % COLS) * CW, Math.floor(k / COLS) * CH];
  const atlas = createSpriteData(CW * COLS, CH * ROWS);
  atlas.frames = Array.from({ length: NS }, (_, k) => ({ x: fxy(k)[0], y: fxy(k)[1], w: CW, h: CH, ax: OX, ay: CH - OY }));
  // (no relief: every slice is one flat card - the stack of cards is the volume)
  atlas.meta = { kind: 'player' };
  const tex = engine.createTexture(atlas);
  const layer = engine.scene.addLayer({ name: 'player', z: o.z || 0, lit: true });
  // slice k sits at its depth (back first): dz = -(depth of the slice) (+ dz = away from the camera)
  const sliceZ = (k) => VOLUME.Z0 + (k + 0.5) * VOLUME.DZ;
  const sprites = Array.from({ length: NS }, (_, k) => layer.add(tex, { dz: -sliceZ(k) * SCALE * T.zSpread, order: k, caster: 0, frame: k }));
  for (const [k, s] of sprites.entries()) s.frame = k;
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
  const own = [T.visor, T.led, T.arcLight].map(([r, g, b, i, rad]) => {
    const L = engine.scene.addLight({ type: 'point', color: [r, g, b], intensity: i, radius: rad, size: 3, castShadow: false });
    L._noDim = true; L.lookFree = true;
    return L;
  });
  // the slices: a material id per texel (0 = empty), on a grid padded by one texel all round (neighbours by index),
  // and the painted box of each
  const PW = CW + 2, PWH = PW * (CH + 2), ids = new Uint8Array(NS * PWH), sbb = Array.from({ length: NS }, () => [CW, CH, -1, -1]);
  const putId = (k, i, m) => {
    const x = i % CW, y = (i - x) / CW, b = sbb[k], dt2 = MATS[m].dither;
    // see-through materials: the plastic leaves every other texel to what is under it, a smear two in three
    if (dt2 === 1 && ((x + y) & 1)) return;               // (the same texels in every slice: see-through columns)
    if (dt2 === 2 && (x + 2 * y) % 3) return;
    ids[k * PWH + (y + 1) * PW + x + 1] = m;
    if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y < b[1]) b[1] = y; if (y > b[3]) b[3] = y;
  };
  const matTab = [];
  const matFor = (m, k) => matTab[m * 64 + k] || (matTab[m * 64 + k] = sliceMat(m, k));
  // the materials of the slices, a little lighter towards the front (cached by material and slice)
  const matOf = new Map();
  const sliceMat = (m, k) => {
    const key = m * 64 + k;
    let q = matOf.get(key);
    if (!q) { q = shade(MATS[m], 0.8 + 0.3 * k / Math.max(1, NS - 1), { lv: 1 }); matOf.set(key, q); }
    return q;
  };
  const union = new Uint8Array((CW + 2) * (CH + 2));
  let drawKey = '';
  const boxes = Array.from({ length: NS }, () => null);   // where each slice's cel is painted in the atlas

  // live state: the springs (design units), the last body velocity, the snapped pose last drawn
  const sp = {
    hipX: S0(), hipY: S0(36), lean: S0(0.04), head: S0(), fsh: S0(), fel: S0(), bsh: S0(), bel: S0(),
    ffx: S0(4.5), ffy: S0(), bfx: S0(-4.5), bfy: S0(),
    flare: S0(0.1), lift: S0(), sway: S0(), scarf: S0(0.2), hairX: S0(), hairY: S0(), antenna: S0(), kick: S0(), shove: S0(), charm: S0(), sq: S0(1),
  };
  const snapped = {}, last = { vx: 0, vy: 0, t: null, landT: -1 };
  // VERLET chains in world px: the plastic hem (front, mid, back: 4 points from the coat down to the hem) and two
  // cables (rig -> bracelet, rig -> gauge); { pts: [{x, y, px, py}], rest: [] }
  const chains = { front: null, mid: null, back: null, c1: null, c2: null };
  let chainFacing = 0, arcNow = null, drawnN = 0;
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
    bus.on('jump', () => { sp.hipY.v -= 40; sp.sq.v += T.stretchJump; });                  // the take-off: a dip, then the stretch
    bus.on('stand', () => { sp.sq.v -= 1.5; });                                            // getting up: a squash as the weight comes forward
    bus.on('land', (e) => { sp.sq.v -= (+e.speed || 0) * T.squashLand; });                  // the landing: squash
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

  /** design px (body space, facing right) <-> world px */
  const toW = (p, q) => ({ x: p.x + q[0] * SCALE * (p.facing || 1), y: p.y + q[1] * SCALE });
  const toD = (p, w) => [(w.x - p.x) / SCALE * (p.facing || 1), (w.y - p.y) / SCALE];
  /** a chain of n points from a to b at rest */
  const makeChain = (p, a, b, n) => ({ pts: Array.from({ length: n }, (_, i) => { const q = toW(p, [a[0] + (b[0] - a[0]) * i / (n - 1), a[1] + (b[1] - a[1]) * i / (n - 1)]); return { x: q.x, y: q.y, px: q.x, py: q.y }; }), len: Math.hypot(b[0] - a[0], b[1] - a[1]) * SCALE / (n - 1) });
  /**
   * VERLET: the plastic hem and the cables. Every point keeps its velocity (x - previous x), falls, feels the wind,
   * and is pulled a little towards where the pose puts it; then the sticks between points keep their length.
   * Anchors (the top of a hem chain, both ends of a cable) are pinned to the skeleton.
   */
  function verlet(p, L, dt, wind) {
    const K2 = skeleton(L, false), Tt = K2.T, hip = K2.hip, cf = L.coat;
    const hemY = (dy) => Math.max(1.5, hip[1] - 17.5 + dy);
    const ends = {
      front: [Tt(5.6, 0), [hip[0] + 4.6 + 0.5 * cf.sway, hemY(cf.lift * 0.35)]],
      mid: [[hip[0] - 0.6, hip[1] - 1.5], [hip[0] - 2.2 - cf.flare * 5 + 0.3 * cf.sway, hemY(cf.lift * 0.75 - 1)]],
      back: [Tt(-6.8, 5), [hip[0] - 8.2 - cf.flare * 11, hemY(cf.lift + cf.flare * 2.5)]],
    };
    const fa = K2.arms.front, d = [fa.wr[0] - fa.el[0], fa.wr[1] - fa.el[1]], dl = Math.hypot(d[0], d[1]) || 1;
    const cab = { c1: [Tt(-7.2, 9.5), [fa.wr[0] - d[0] / dl * 1.4, fa.wr[1] - d[1] / dl * 1.4]], c2: [Tt(-7.2, 12.5), Tt(2.6, 3.4)] };
    const f = p.facing || 1, jump = chainFacing !== f || !chains.front || Math.abs(p.x - (chains.px || p.x)) > 40 || Math.abs(p.y - (chains.py || p.y)) > 40;
    chains.px = p.x; chains.py = p.y;
    if (jump || L.spin) {                                     // turned round, teleported, or spinning: back to rest
      chainFacing = f;
      for (const k of ['front', 'mid', 'back']) chains[k] = makeChain(p, ends[k][0], ends[k][1], 4);
      for (const k of ['c1', 'c2']) { chains[k] = makeChain(p, cab[k][0], cab[k][1], 6); chains[k].len *= T.slack; }
      return;
    }
    const g = T.vGravity * dt * dt, wx = wind * 40 * dt * dt * f;
    const solve = (ch, a, b, pull) => {
      const P2 = ch.pts, n = P2.length;
      for (let i = 0; i < n; i++) {
        const q = P2[i], vx = (q.x - q.px) * T.vDamp, vy = (q.y - q.py) * T.vDamp;
        q.px = q.x; q.py = q.y; q.x += vx + wx; q.y += vy - g;
        if (pull) { const r = toW(p, [a[0] + (b[0] - a[0]) * i / (n - 1), a[1] + (b[1] - a[1]) * i / (n - 1)]); q.x += (r.x - q.x) * T.vPull; q.y += (r.y - q.y) * T.vPull; }
      }
      const A2 = toW(p, a), B2 = toW(p, b);
      for (let it = 0; it < T.vIter; it++) {
        P2[0].x = A2.x; P2[0].y = A2.y;
        if (!pull) { P2[n - 1].x = B2.x; P2[n - 1].y = B2.y; }
        for (let i = 0; i + 1 < n; i++) {
          const q = P2[i], r = P2[i + 1], dx = r.x - q.x, dy = r.y - q.y, dd = Math.hypot(dx, dy) || 1e-6, k = (dd - ch.len) / dd * 0.5;
          const wq = i === 0 ? 0 : 1, wr = !pull && i + 1 === n - 1 ? 0 : 1, ws = wq + wr || 1;
          q.x += dx * k * 2 * wq / ws; q.y += dy * k * 2 * wq / ws; r.x -= dx * k * 2 * wr / ws; r.y -= dy * k * 2 * wr / ws;
        }
        const fy = (p.world && p.world.floorY) || 0;
        for (const q of P2) if (q.y < p.y + 1 && q.y < fy + 1) q.y = Math.max(q.y, fy + 1);
      }
    };
    for (const k of ['front', 'mid', 'back']) solve(chains[k], ends[k][0], ends[k][1], true);
    for (const k of ['c1', 'c2']) solve(chains[k], cab[k][0], cab[k][1], false);
  }

  /** the drawn pose for the controller state (springs advanced by dt) */
  function step(p, t, dt) {
    const f = p.facing || 1;
    const [clip, fr] = keyOf(p, t);
    const P = poseAt(clip, fr, p.seatH === null || p.seatH === undefined ? undefined : { seat: p.seatH });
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
    const leanIn = clamp(ax * T.leanAccel, -T.leanMax, T.leanMax);
    const lean = spring(sp.lean, P.lean + leanIn, T.lean, dt);
    // counterbalance: the arms swing against the lean, the head keeps level
    const head = spring(sp.head, P.head - leanIn * 0.6, T.head, dt);
    const arms = { front: { sh: spring(sp.fsh, P.arms.front.sh - leanIn * 1.4, T.arm, dt), el: spring(sp.fel, P.arms.front.el, T.arm, dt) },
      back: { sh: spring(sp.bsh, P.arms.back.sh - leanIn * 1.4, T.arm, dt), el: spring(sp.bel, P.arms.back.el, T.arm, dt) } };
    const sq = clamp(spring(sp.sq, 1 + (air ? clamp(Math.abs(p.vy) * T.stretchFall, 0, 0.12) : 0), T.squash, dt), 0.8, 1.2);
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
    const charm = clamp(spring(sp.charm, 0, [2.6, 0.22], dt, -ax * 0.012 + (air ? 0 : 0)), -1, 1);
    const L = { ...P, hip: [hx, hy + drop], lean, head, arms, coat, scarf: clamp(scarf, -0.5, 1.35), hair: [clamp(hair[0], -3, 3), clamp(hair[1], -2.5, 2.5)], feet, charm, sq };
    // smears: how far behind the body its trail lies (design px, body space), or a turn behind a flip / roll
    const fast = Math.abs(p.vx) > p.tune.run * T.smearSpeed || clip === 'flip' || clip === 'roll' || clip === 'wallJump' || clip === 'longJump';
    L.smear = fast ? (P.spin ? { spin: -0.45 * Math.sign(P.spin || -1) } : { dx: -p.vx * f * T.smearLag / SCALE, dy: -p.vy * T.smearLag / SCALE }) : null;
    // the verlet chains: anchored on the skeleton of this pose, simulated in the world
    verlet(p, L, dt, wind);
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

  /** snap the live pose to the texel grid (hysteresis) and redraw the slices if it changed */
  function redraw() {
    if (!drawn) return;
    // pixel art moves on its own beat: at most T.fps new drawings a second
    if (drawnT >= 0 && last.t - drawnT < 1 / T.fps - 1e-6) return;
    drawnT = last.t;
    const L = drawn, g = 1 / SCALE;              // one texel in design px
    const D = {
      ...L,
      hip: [snap('hx', L.hip[0], g), snap('hy', L.hip[1], g)], lean: snap('lean', L.lean, 0.035), head: snap('head', L.head, 0.05),
      arms: { front: { sh: snap('fsh', L.arms.front.sh, 0.05), el: snap('fel', L.arms.front.el, 0.05) }, back: { sh: snap('bsh', L.arms.back.sh, 0.05), el: snap('bel', L.arms.back.el, 0.05) } },
      feet: { front: [snap('ffx', L.feet.front[0], g), snap('ffy', L.feet.front[1], g)], back: [snap('bfx', L.feet.back[0], g), snap('bfy', L.feet.back[1], g)] },
      coat: { flare: snap('fl', L.coat.flare, 0.04), lift: snap('li', L.coat.lift, g * 0.7), sway: snap('sw', L.coat.sway, 0.3) },
      scarf: snap('sc', L.scarf, 0.05), hair: [snap('hrx', L.hair[0], g * 0.7), snap('hry', L.hair[1], g * 0.7)],
      spin: L.spin ? snap('spin', L.spin, Math.PI / 32) : 0, charm: snap('ch', L.charm || 0, 0.12), sq: snap('sq', L.sq || 1, 0.02),
    };
    // the verlet chains in design px (body space): the plastic hem, the cables
    const pl = av._p, cd = (ch) => ch.pts.map((q) => toD(pl, q));
    if (pl && chains.front && !L.spin) {
      D.hem = { front: cd(chains.front).slice(1), mid: cd(chains.mid).slice(1), back: cd(chains.back).slice(1) };
      D.cables = [{ pts: cd(chains.c1), zc: 5 }, { pts: cd(chains.c2), zc: 6.2 }];
    }
    // electricity: an arc now and then between the antenna and the coil, always to the wrist while firing
    drawnN++;
    let seed = (drawnN * 2654435761) >>> 0;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const Kd = skeleton(D, false), Td = Kd.T, abd = L.antennaBend || 0;
    const jag = (a, b, n) => { const pts = [a]; for (let i = 1; i < n; i++) { const u = i / n, nx = -(b[1] - a[1]), ny = b[0] - a[0], nl = Math.hypot(nx, ny) || 1, o = (rnd() - 0.5) * 2 * T.arcJag; pts.push([a[0] + (b[0] - a[0]) * u + nx / nl * o, a[1] + (b[1] - a[1]) * u + ny / nl * o]); } pts.push(b); return pts; };
    D.arcs = [];
    const tipA = Td(-10.6 - abd * 5, 38.5 - Math.abs(abd) * 1.5), coil = Td(-10.8, 21.5);
    if (rnd() < T.arcChance) D.arcs.push({ pts: jag(tipA, coil, 6), zc: 0, sparks: [[tipA[0] + (rnd() - 0.5) * 3, tipA[1] + rnd() * 2], [coil[0] + (rnd() - 0.5) * 3, coil[1] + (rnd() - 0.5) * 2]] });
    if (pl && pl.aim < 0.12) { const fa = Kd.arms.front; D.arcs.push({ pts: jag(Td(-7.2, 12), fa.wr, 7), zc: 4.5, sparks: [fa.wr] }); }
    arcNow = D.arcs.length ? D.arcs[0].pts[Math.floor(D.arcs[0].pts.length / 2)] : null;
    D.pulse = (last.t * 1.3) % 1; D.needle = Math.sin(last.t * 2.3) * 0.9 + (pl ? Math.min(1, Math.abs(pl.vx) / 200) : 0);
    if (L.hands) D.hands = Object.fromEntries(Object.entries(L.hands).map(([k, v]) => [k, [snap('h' + k + 'x', v[0], g), snap('h' + k + 'y', v[1], g)]]));
    const ab = snap('ant', L.antennaBend, 0.1), am = av.aim ? snap('aim', aimAng, 0.03) : 0;
    const rims = kickPick.filter(Boolean).map((q) => {
      const L = q.L, dx = (L.x - cur.x) * cur.facing, dy = L.y - (cur.y + 32), d = Math.hypot(dx, dy) || 1;
      const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 8)) * (Math.PI / 8);
      return { dx: Math.cos(a), dy: Math.sin(a), c: L.color.map((v) => Math.round(v * 8) / 8), k: Math.round(Math.min(1, q.w * T.rimPaint) * 8) / 8 };
    });
    // (the electricity, the cloth and the pulses move all the time: every beat is a new drawing)
    K = skeleton(D, false); K.antenna = ab;
    KA = av.aim ? skeleton(D, true, am) : null;
    if (KA) KA.antenna = ab;

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    // cut the pieces into the slices (material ids), then one pass per slice: colour lighter towards the front, the
    // card's lit / shaded edges, the neon cut-outs on the whole figure's outline, the normals of a flat card
    const q0 = performance.now();
    for (let k = 0; k < NS; k++) {
      const b = sbb[k], base = k * PWH;
      if (b[2] >= b[0]) for (let y = b[1]; y <= b[3]; y++) ids.fill(0, base + (y + 1) * PW + b[0] + 1, base + (y + 1) * PW + b[2] + 2);
      b[0] = CW; b[1] = CH; b[2] = -1; b[3] = -1;
    }
    const pieces = piecesOf(K, KA || K, D), grid = { ox: OX, oy: OY, w: CW, h: CH, s: SCALE };
    const spinOf = (a) => (a ? { a, px: (D.pivot || [0, 0])[0], py: (D.pivot || [0, 0])[1] } : null);
    // the smear first (behind): the body's trail, dithered, in the middle slices
    if (L.smear) {
      const sm = L.smear, off = (q) => [q[0] + (sm.dx || 0), q[1] + (sm.dy || 0)];
      const trail = pieces.filter((q) => q.m <= 5 || q.m === 14).map((q) => ({ ...q, m: 24, a: q.a && off(q.a), b: q.b && off(q.b), c: q.c && off(q.c), pts: q.pts && q.pts.map(off) }));
      sliceInto(trail, grid, (k, i, m) => { if (k > 4 && k < NS - 5) putId(k, i, m); }, spinOf((D.spin || 0) + (sm.spin || 0)), D.sq);
    }
    sliceInto(pieces, grid, putId, spinOf(D.spin), D.sq);
    const q1 = performance.now(); av.prof.slice += q1 - q0;
    union.fill(0);
    for (let k = 0; k < NS; k++) {
      const b = sbb[k], base = k * PWH;
      if (b[2] < b[0]) continue;
      for (let y = b[1]; y <= b[3]; y++) for (let x = b[0], o = (y + 1) * PW + x + 1; x <= b[2]; x++, o++) if (ids[base + o]) union[o] = 1;
    }
    const A = atlas.albedo, Nm = atlas.normal, Em = atlas.emissive, AW = atlas.w, nr = rims.length;
    const rimK = T.rim / 8;
    for (let k = 0; k < NS; k++) {
      const b = sbb[k], base = k * PWH, [FX, FY] = fxy(k), old = boxes[k];
      // clear what the slice left in the atlas last time
      if (old) for (let y = old[1]; y < old[1] + old[3]; y++) {
        const di = ((FY + y) * AW + FX + old[0]) * 4;
        A.fill(0, di, di + old[2] * 4); Em.fill(0, di, di + old[2] * 4);
        for (let x = 0; x < old[2]; x++) { Nm[di + x * 4] = 128; Nm[di + x * 4 + 1] = 128; Nm[di + x * 4 + 2] = 0; }
      }
      const ok = b[2] >= b[0];
      const X0 = ok ? b[0] : 0, Y0 = ok ? b[1] : 0, X1 = ok ? b[2] : -1, Y1 = ok ? b[3] : -1;
      for (let y = Y0; y <= Y1; y++) {
        let o = base + (y + 1) * PW + X0 + 1, u = (y + 1) * PW + X0 + 1, di = ((FY + y) * AW + FX + X0) * 4;
        for (let x = X0; x <= X1; x++, o++, u++, di += 4) {
          const m = ids[o];
          if (!m) continue;
          const M = matFor(m, k);
          const up = ids[o - PW] === 0, dn = ids[o + PW] === 0, lf = ids[o - 1] === 0, rt = ids[o + 1] === 0;
          const ul = ids[o - PW - 1] === 0, ur = ids[o - PW + 1] === 0, dl = ids[o + PW - 1] === 0, dr = ids[o + PW + 1] === 0;
          let f = 1;
          if (M.ol !== false) { if (up) f *= 1.22; else if (dn) f *= 0.74; if (lf) f *= 1.08; else if (rt) f *= 0.88; }
          let r = M.c[0] * f, g = M.c[1] * f, bl = M.c[2] * f;
          let er = M.e ? M.e[0] : 0, eg = M.e ? M.e[1] : 0, eb = M.e ? M.e[2] : 0;
          // neon cut-outs on the whole figure's outline, on the side facing a rim light
          if (nr && M.ol !== false) {
            const nx = (union[u + 1] ? 0 : 2) - (union[u - 1] ? 0 : 2) + (union[u - PW + 1] ? 0 : 1) + (union[u + PW + 1] ? 0 : 1) - (union[u - PW - 1] ? 0 : 1) - (union[u + PW - 1] ? 0 : 1);
            const ny = (union[u - PW] ? 0 : 2) - (union[u + PW] ? 0 : 2) + (union[u - PW - 1] ? 0 : 1) + (union[u - PW + 1] ? 0 : 1) - (union[u + PW - 1] ? 0 : 1) - (union[u + PW + 1] ? 0 : 1);
            if (nx || ny) {
              const nl = Math.hypot(nx, ny), ux = nx / nl, uy = ny / nl;
              for (let q2 = 0; q2 < nr; q2++) {
                const q = rims[q2], d = ux * q.dx + uy * q.dy - T.rimMin;
                if (d <= 0) continue;
                const w = d / (1 - T.rimMin) * q.k, gl = 255 * T.rimGlow * w, li = T.rimLight * w;
                er += q.c[0] * gl; eg += q.c[1] * gl; eb += q.c[2] * gl;
                r += (q.c[0] * 255 - r) * li; g += (q.c[1] * 255 - g) * li; bl += (q.c[2] * 255 - bl) * li;
              }
            }
          }
          // the plastic twinkles: a few specks along its edges catch the light (the lens turns them into bokeh)
          if (M.dither === 1 && (up || lf || ur || ul)) {
            const hsh = ((x * 73856093) ^ (y * 19349663) ^ (k * 83492791) ^ (drawnN * 2654435761)) >>> 0;
            if (hsh % 100 < 9) { er += 170; eg += 210; eb += 255; r = 255; g = 255; bl = 255; }
          }
          A[di] = r > 255 ? 255 : r; A[di + 1] = g > 255 ? 255 : g; A[di + 2] = bl > 255 ? 255 : bl; A[di + 3] = 255;
          Em[di] = er > 255 ? 255 : er; Em[di + 1] = eg > 255 ? 255 : eg; Em[di + 2] = eb > 255 ? 255 : eb;
          // a flat card's normal: facing the camera, tilted out along this slice's own silhouette
          if (up || dn || lf || rt || ul || ur || dl || dr) {
            const gx = ((ur ? 1 : 0) + (rt ? 2 : 0) + (dr ? 1 : 0) - (ul ? 1 : 0) - (lf ? 2 : 0) - (dl ? 1 : 0)) * rimK;
            const gy = ((dl ? 1 : 0) + (dn ? 2 : 0) + (dr ? 1 : 0) - (ul ? 1 : 0) - (up ? 2 : 0) - (ur ? 1 : 0)) * rimK;
            const inv = 127.5 / Math.sqrt(gx * gx + gy * gy + 1);
            Nm[di] = Math.round(127.5 + gx * inv); Nm[di + 1] = Math.round(127.5 - gy * inv);
          } else { Nm[di] = 128; Nm[di + 1] = 128; }
          Nm[di + 2] = M.g; Nm[di + 3] = 255;
        }
      }
      const dirty = old ? [Math.min(old[0], X0), Math.min(old[1], Y0), Math.max(old[0] + old[2], X1 + 1), Math.max(old[1] + old[3], Y1 + 1)] : [X0, Y0, X1 + 1, Y1 + 1];
      boxes[k] = ok ? [X0, Y0, X1 - X0 + 1, Y1 - Y0 + 1] : null;
      const q3 = performance.now();
      if (dirty[2] > dirty[0] && dirty[3] > dirty[1]) engine.updateTexture(tex, atlas, { x: FX + dirty[0], y: FY + dirty[1], w: dirty[2] - dirty[0], h: dirty[3] - dirty[1] });
      av.prof.upload += performance.now() - q3;
    }
    av.prof.edgesRim += performance.now() - q1;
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
    redraws: 0, redrawMs: 0, prof: { slice: 0, edgesRim: 0, upload: 0 },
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
      // the goggles in front of the face, the travel device on the chest (it pulses), the light of an arc
      const hd = K ? K.head : [3, 66], dev = K ? K.T(3.8, 15.5) : [4, 50];
      own[0].x = x + (hd[0] + 6) * SCALE * cur.facing; own[0].y = y + (hd[1] + 1.5) * SCALE; own[0].z = z - 7;
      own[1].x = x + (dev[0] + 3) * SCALE * cur.facing; own[1].y = y + dev[1] * SCALE; own[1].z = z - 8;
      own[1].intensity = T.led[3] * (0.7 + 0.3 * Math.sin(last.t * 5.5));
      own[2].intensity = arcNow ? T.arcLight[3] * (0.7 + 0.3 * Math.sin(last.t * 90)) : 0;
      if (arcNow) { own[2].x = x + arcNow[0] * SCALE * cur.facing; own[2].y = y + arcNow[1] * SCALE; own[2].z = z; }
      for (const L of own) L.enabled = av.visible !== false;
      own[2].enabled = own[2].enabled && !!arcNow;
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
