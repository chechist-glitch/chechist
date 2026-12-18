// AZAHAR game - PLACEHOLDER WEAPON: a short carbine. Tracers fly along the walk plane, sparks and a flash where they
// hit, a brass casing. It only REPORTS what happens: the Destruction session (src/destruct/*) listens to the bus
// and breaks things.
//
// THE MUZZLE FLASH, every shot a new one:
//   flame     pixel-art fire in three stacked LONCHAS (outer red, middle, white core: cards at three depths in front
//             of the shooter), each a different procedural shape every shot, plus side petals and a hot star; three
//             phases in ~75 ms (full jet, larger and cooler, broken wisps)
//   light     ONE strong point light WITH SHADOWS, re-fired every shot (a long burst never piles lights up). It
//             stands a little ahead of the muzzle and well in front of the shooter's plane (flashFront): shadows are
//             ray-cast against flat caster planes, so a light only a few px in front of the shooter's plane would
//             blow the shooter's own silhouette up ~13x over everything behind - a dark disc in the middle of the
//             flash. From flashFront the shooter, the lamp posts and the stalls throw shadows 2-4x their size on the
//             facades. A second, small light just behind the shooter's plane rims them (profile light).
//   particles sparks thrown forward, a smoke ring and, after a burst, smoke rising from the barrel: all ADDITIVE
//             (smoke at night reads as a lit haze; an alpha puff in the dark street reads as a dark blot)
//   heat      a short heat haze round the muzzle (engine.post.heat, applied in the lens pass)
//
// SHOTS AT THE CAMERA: aimed BELOW the horizontal the shot does not only go down, it curves to the front, towards the
// camera (z -), more the further down it is aimed (curve): a little down it strikes the street in front of the
// player, far down it flies past the lens. Such a bullet is a 3D FLYER drawn as a glowing trail of particles (they
// grow and blur as it comes: the foreground's bokeh takes the bright points), with its own small light; a whoosh with
// Doppler as it passes (weapon.volume, Web Audio) and a small camera hit when it passes very close. It strikes the
// first thing on its 3D path: weapon.hitTest3 (Destruction, the foreground layers too) or the ground; the sparks of
// that hit partly fly at the camera, and 'impact' carries dir3 [dx, dy, dz] for the debris.
//
//   emits  'shoot'   { x, y, z, dir: [dx, dy], weapon: 'carbine' }
//          'impact'  { x, y, z, dir: [dx, dy], energy, normal: [nx, ny], surface, target? }   bullet hit; surface:
//                    'solid' | 'floor' | 'wall' (the walk plane's own shapes) | 'target' (found by hitTest); target:
//                    ONLY the object weapon.hitTest returned (src/destruct reads e.target as one of its Targets)
//   hit test hook:   weapon.hitTest = (x, y, z, dx, dy, maxT) => ({ t, x, y, z?, normal?: [nx, ny], target? }) | null
//                    lets another system (Destruction's stalls, posts, shop windows) stop the bullet: the nearest of
//                    it and the walk plane's raycast wins. Without it bullets only meet the crates, the floor and the
//                    ends of the street.
//   explode helper:  weapon.explode(x, y, radius = 60, energy = 100) emits 'explode' { x, y, z, radius, energy } (a
//                    test button for the Destruction session; no grenade exists yet)
//   Units as src/destruct/index.js: world px, energy 30 = a bullet, 100 = a hand grenade at its centre.
//
// Engine cost: one forward layer (tracers + flame share one texture: one draw call), three pooled lights (one with
// shadows), a few particles per shot.

import { createSpriteData } from '../art/spritedata.js';
import { raycast } from './physics.js';
import { CAM_D } from '../constants.js';

export const WEAPON_TUNING = {
  rate: 9,            // shots per second while the trigger is held
  speed: 2600,        // tracer speed, px/s
  range: 900,
  spread: 0.018,      // radians
  energy: 30,         // per bullet, for 'impact' (src/destruct units: 30 = a bullet, 100 = a hand grenade)
  recoil: 30,         // px/s pushed back on the player per shot (on the ground)
  // the flame: how long it lives (s), its size (1 = a jet 52 px long)
  flameTime: 0.075, flameScale: 1,
  // shots aimed down curve to the camera: how much (0 = never), from which downward slope (sin) to full, how far to
  // the side of the lens they pass at full curve (px, by the aim's x); a very close pass hits the camera (px, trauma)
  curve: 1, curveFrom: 0.06, curveFull: 0.4, curveSide: 40, passNear: 30, passHit: 0.12,
  // the shot light: peak intensity, radius, how long it lasts (s), source size (px: small = hard shadows), how far
  // ahead of the muzzle and how far in front of the shooter's plane it stands (px), specular gain
  flashIntensity: 5, flashRadius: 380, flashTime: 0.06, flashSize: 1.2, flashOut: 10, flashFront: 34, flashSpec: 2.2,
  // the rim light on the shooter: intensity, radius, depth behind the shooter's plane
  rimIntensity: 2.4, rimRadius: 70, rimBack: 10,
  // particles per shot: sparks, smoke ring puffs; barrel smoke: heat a shot adds, how fast it cools (per s)
  sparks: 9, ring: 9, barrelHeat: 1, barrelCool: 0.9,
  // heat haze: strength (internal uv offset), radius (fraction of the screen height), how long (s)
  heat: 0.0017, heatRadius: 0.075, heatTime: 0.14,
};

// the frames of the sheet
const JW = 52, JH = 23, JV = 6;               // jets: 6 shapes x 3 phases
const PW = 25, PV = 4;                         // side petals: 4 shapes x 3 phases
const JET0 = 2, PET0 = JET0 + JV * 3;
const smooth01 = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
// the fire ramp, cool to hot: deep red, orange, yellow, white
const RAMP = [[205, 58, 22], [255, 132, 40], [255, 210, 96], [255, 248, 222]];
// the three lonchas of the flame: depth (in front of the shooter), size, tint, emissive gain
const CARDS = [
  { dz: -5, scale: 1.2, tint: [1, 0.62, 0.42], em: 0.9 },
  { dz: -7, scale: 1, tint: [1, 0.92, 0.78], em: 1.3 },
  { dz: -9, scale: 0.62, tint: [1, 1, 1], em: 1.8 },
];

function seeded(s) {
  let a = s >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function valueNoise(seed) {
  const h = (x, y) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 982451653); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}

function makeFxSheet() {
  // row 0: tracer streak 40 x 3 (hot core, orange tail) and the muzzle star 17 x 17; then the jets (one column per
  // shape, one row per phase) and the side petals
  const W = Math.max(60, JV * (JW + 1)), H = 24 + 3 * (JH + 1) + 3 * (PW + 1), sd = createSpriteData(W, H);
  const put = (x, y, r, g, b, a) => {
    const i = (y * W + x) * 4;
    sd.albedo[i] = r * a; sd.albedo[i + 1] = g * a; sd.albedo[i + 2] = b * a; sd.albedo[i + 3] = 255 * a;
    sd.emissive[i] = r * a; sd.emissive[i + 1] = g * a; sd.emissive[i + 2] = b * a;
  };
  // a texel of fire: heat 0..1 to a ramp band (ordered dither between the bands: pixel art, not a gradient)
  const fire = (x, y, heat, alpha) => {
    if (heat <= 0.02 || alpha <= 0.03) return;
    const hd = heat + (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.14;
    const c = RAMP[hd > 0.72 ? 3 : hd > 0.48 ? 2 : hd > 0.24 ? 1 : 0];
    put(x, y, c[0], c[1], c[2], Math.min(1, alpha));
  };
  for (let x = 0; x < 40; x++) {
    const u = x / 39;                                       // 0 = tail, 1 = head
    const k = Math.pow(u, 1.6);
    put(x, 1, 255, 150 + 100 * k, 60 + 180 * k, Math.min(1, 0.15 + k));
    if (u > 0.55) { put(x, 0, 255, 140, 50, (u - 0.55) * 0.9); put(x, 2, 255, 140, 50, (u - 0.55) * 0.9); }
  }
  for (let y = 0; y < 17; y++) for (let x = 0; x < 17; x++) {
    const dx = x - 8, dy = y - 8, r = Math.hypot(dx, dy);
    const ray = Math.max(Math.exp(-Math.abs(dy) * 1.3) * Math.max(0, 1 - Math.abs(dx) / 9), Math.exp(-Math.abs(dx) * 1.6) * Math.max(0, 1 - Math.abs(dy) / 6));
    const a = Math.min(1, Math.max(ray, Math.max(0, 1 - r / 4.5)));
    if (a > 0.04) put(43 + x, y, 255, 200 + 55 * Math.max(0, 1 - r / 3), 110 + 140 * Math.max(0, 1 - r / 2.5), a);
  }
  const frames = [{ x: 0, y: 0, w: 40, h: 3, ax: 39, ay: 1.5 }, { x: 43, y: 0, w: 17, h: 17, ax: 8.5, ay: 8.5 }];
  // JETS: a tongue of fire along +x from the muzzle (anchor at the left middle): narrow at the muzzle, a bulge, a
  // ragged pointed tip, a hot ball further out; phase 1 grows and cools, phase 2 breaks up into wisps
  const C = (JH - 1) / 2;
  for (let v = 0; v < JV; v++) {
    const R = seeded(v * 7919 + 13), n = valueNoise(v * 31 + 7), m = valueNoise(v * 57 + 3);
    const maxW = 5.5 + R() * 3.5, bulge = 0.22 + R() * 0.18, k1 = 8 + R() * 9, p1 = R() * 6.28;
    const len = 0.72 + R() * 0.28, ballU = 0.5 + R() * 0.25, ballR = 2.5 + R() * 2.5, tilt = (R() - 0.5) * 2.4;
    for (let ph = 0; ph < 3; ph++) {
      const ox = v * (JW + 1), oy = 24 + ph * (JH + 1);
      const grow = [1, 1.14, 1.24][ph], cool = [0, 0.2, 0.42][ph], hole = [0, 0.3, 0.55][ph];
      for (let y = 0; y < JH; y++) for (let x = 0; x < JW; x++) {
        const u = x / (JW - 1) / (len * grow);
        if (u > 1) continue;
        const dy = y - C - tilt * u * u * grow;
        let w = maxW * grow * (u < bulge ? 0.3 + 0.7 * (u / bulge) : Math.pow((1 - u) / (1 - bulge), 0.85)) * (1 + 0.2 * Math.sin(u * k1 + p1));
        const nn = n(x * 0.34 + ph * 2.3, y * 0.5 + ph * 3.1);
        w *= 0.65 + 0.7 * nn;
        let heat = Math.abs(dy) < w ? (1 - Math.abs(dy) / Math.max(w, 0.6)) * (1 - 0.5 * u) + (u < 0.12 ? 0.25 : 0) : 0;
        const bd = Math.hypot(x - ballU * len * grow * (JW - 1), dy) / (ballR * grow);
        if (bd < 1) heat = Math.max(heat, (1 - bd) * 0.95 + 0.1);
        if (heat <= 0) continue;
        if (m(x * 0.45, y * 0.45 + ph * 1.7) < hole * (0.4 + u)) continue;
        heat -= cool * (0.6 + 0.4 * u);
        fire(ox + x, oy + y, heat, (heat * 2.6 + 0.2) * (ph === 2 ? 0.8 : 1));
      }
      frames.push({ x: ox, y: oy, w: JW, h: JH, ax: 0, ay: C + 0.5 });
    }
  }
  // PETALS: the side flash round the muzzle (perpendicular to the barrel) and two short forward spikes
  const PC = (PW - 1) / 2, PY = 24 + 3 * (JH + 1);
  for (let v = 0; v < PV; v++) {
    const R = seeded(v * 104729 + 3), n = valueNoise(v * 13 + 91);
    const petals = [
      { a: Math.PI / 2 + (R() - 0.5) * 0.5, l: 6 + R() * 6 }, { a: -Math.PI / 2 + (R() - 0.5) * 0.5, l: 6 + R() * 6 },
      { a: Math.PI / 4 + (R() - 0.5) * 0.4, l: 3 + R() * 5 }, { a: -Math.PI / 4 + (R() - 0.5) * 0.4, l: 3 + R() * 5 },
    ];
    for (let ph = 0; ph < 3; ph++) {
      const ox = v * (PW + 1), oy = PY + ph * (PW + 1);
      const grow = [1, 1.2, 1.35][ph], cool = [0, 0.25, 0.5][ph];
      for (let y = 0; y < PW; y++) for (let x = 0; x < PW; x++) {
        const px = x - PC, py = PC - y;
        let heat = Math.max(0, 1 - Math.hypot(px, py) / (2.2 * grow)) * 1.1;
        for (const P of petals) {
          const ca = Math.cos(P.a), sa = Math.sin(P.a), along = px * ca + py * sa, across = Math.abs(-px * sa + py * ca), L = P.l * grow;
          if (along <= 0 || along >= L) continue;
          const w = (1.9 * (1 - along / L) + 0.5) * (0.7 + 0.6 * n(x * 0.6 + ph * 2, y * 0.6));
          if (across < w) heat = Math.max(heat, (1 - along / L) * (1 - 0.6 * across / w) + 0.15);
        }
        if (ph === 2 && n(x * 0.7, y * 0.7 + 5) < 0.5) continue;
        heat -= cool;
        fire(ox + x, oy + y, heat, heat * 2.4 + 0.15);
      }
      frames.push({ x: ox, y: oy, w: PW, h: PW, ax: PC + 0.5, ay: PC + 0.5 });
    }
  }
  sd.frames = frames;
  return sd;
}

/**
 * @param {Object} engine
 * @param {Object} o  { bus, getWorld: () => physics world, getZ: () => plane depth,
 *                     room: () => null on the street | { ceiling: y, front: z } inside a shop }
 */
export function createWeapon(engine, o) {
  const T = { ...WEAPON_TUNING, ...(o.tune || {}) };
  const scene = engine.scene, bus = o.bus;
  const tex = engine.createTexture(makeFxSheet());
  const layer = scene.addLayer({ name: 'shots', z: 0, lit: false });
  // the flame: three lonchas, the side petals, the hot star
  const cards = CARDS.map((c) => layer.add(tex, { frame: JET0, blend: 'add', visible: false, emissive: c.em, tint: c.tint, dz: c.dz }));
  const petal = layer.add(tex, { frame: PET0, blend: 'add', visible: false, emissive: 1.5, dz: -8 });
  const star = layer.add(tex, { frame: 1, blend: 'add', visible: false, emissive: 1.8, dz: -10 });
  const tracers = [];
  for (let i = 0; i < 10; i++) tracers.push({ s: layer.add(tex, { frame: 0, blend: 'add', visible: false, emissive: 2.6, dz: -6 }), live: false });
  // the shot light (with shadows), the rim light on the shooter, the light of the hit (lookFree: the general light
  // reach of the look - src/engine/atmos.js lightReach - does not shrink them)
  const mLight = scene.addLight({ type: 'point', color: [1, 0.74, 0.44], intensity: 0, radius: T.flashRadius, size: T.flashSize, falloff: 0.5, castShadow: true, specular: T.flashSpec, enabled: false });
  const rLight = scene.addLight({ type: 'point', color: [1, 0.66, 0.36], intensity: 0, radius: T.rimRadius, size: 2, castShadow: false, rim: 2.5, enabled: false });
  const iLight = scene.addLight({ type: 'point', color: [1, 0.62, 0.3], intensity: 0, radius: 70, size: 2, castShadow: false, enabled: false });
  mLight.lookFree = rLight.lookFree = iLight.lookFree = true;
  const flame = { t: 1, ang: 0, v: [0, 0, 0], jit: [0, 0, 0], pv: 0, s: 1, peak: 1 };
  // the 3D flyers: bullets at the camera and the sparks of their hits; each leaves particles along its path
  const flyers = [];
  const bLight = scene.addLight({ type: 'point', color: [1, 0.8, 0.5], intensity: 0, radius: 90, size: 2, castShadow: false, enabled: false });
  bLight.lookFree = true;
  const NEAR_Z = -CAM_D + 14;                      // a flyer never gets closer to the lens than this
  let time = 0, lastPassHit = -9;                  // (a close pass hits the camera at most every 0.45 s)
  let actx = null;
  /** the whoosh of a bullet passing: band-passed noise and a tone falling (Doppler), panned to its side */
  function whoosh(pan, near) {
    if (w.onWhoosh) { w.onWhoosh(pan, near); return; }   // (the game's sound plays it: src/audio/game.js)
    const vol = w.volume * near;
    if (!(vol > 0.001) || typeof window === 'undefined') return;
    try {
      if (!actx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; actx = new AC(); }
      if (actx.state === 'suspended') actx.resume();
      const t0 = actx.currentTime, len = 0.34, n = Math.floor(actx.sampleRate * len);
      const buf = actx.createBuffer(1, n, actx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const src = actx.createBufferSource(); src.buffer = buf;
      const bp = actx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 5;
      bp.frequency.setValueAtTime(3200, t0); bp.frequency.exponentialRampToValueAtTime(420, t0 + len);
      const tone = actx.createOscillator(), tg = actx.createGain();
      tone.frequency.setValueAtTime(1700, t0); tone.frequency.exponentialRampToValueAtTime(320, t0 + len); tg.gain.value = 0.25;
      const g = actx.createGain();
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.5 * vol, t0 + len * 0.42); g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
      const out = actx.createStereoPanner ? actx.createStereoPanner() : null;
      src.connect(bp); bp.connect(g); tone.connect(tg); tg.connect(g);
      if (out) { out.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(out); out.connect(actx.destination); } else g.connect(actx.destination);
      src.start(t0); tone.start(t0); src.stop(t0 + len); tone.stop(t0 + len);
    } catch (e) { actx = null; }
  }
  /** a bullet at the camera: its 3D path, what it strikes first (Destruction's hitTest3, else the ground) */
  /** how much a shot aimed with (dx, dy) curves to the camera, 0..1 (see the header) */
  const curveOf = (dy) => (T.curve > 0 ? Math.min(1, T.curve * smooth01((-dy - T.curveFrom) / (T.curveFull - T.curveFrom))) : 0);
  /** the 3D path of a curved shot: direction, what it strikes first (or where it reaches the lens) */
  function curvedRay(mx, my, z, dx, dy, kc) {
    // between the aimed direction (in the plane) and one at the side of the lens, by how far down it is aimed
    const cam = engine.camera, tx = (cam.x || 0) + dx * T.curveSide - mx, ty = (cam.y || 0) - 4 - my, tz = NEAR_Z - z, tl = Math.hypot(tx, ty, tz);
    let ux = dx * (1 - kc) + tx / tl * kc, uy = dy * (1 - kc) + ty / tl * kc, uz = tz / tl * kc;
    const L = Math.hypot(ux, uy, uz); ux /= L; uy /= L; uz /= L;
    const tCam = (NEAR_Z - z) / uz;                                     // where it would reach the lens
    let hit = null;
    const fy = (o.getWorld().floorY || 0);
    if (uy < -1e-3) { const tg = (my - fy) / -uy; if (tg < tCam) hit = { t: tg, x: mx + ux * tg, y: fy, z: z + uz * tg, nx: 0, ny: 1, target: null, surface: 'floor' }; }
    if (w.hitTest3) {
      const h = w.hitTest3(mx, my, z, ux, uy, uz, hit ? hit.t : tCam);
      if (h && h.t >= 0 && (!hit || h.t < hit.t)) { const n = h.normal || [-ux, -uy]; hit = { t: h.t, x: h.x, y: h.y, z: h.z, nx: n[0], ny: n[1], target: h.target, surface: 'target' }; }
    }
    return { ux, uy, uz, hit, len: hit ? hit.t : tCam };
  }
  function fireCurved(mx, my, z, dx, dy, kc) {
    const r = curvedRay(mx, my, z, dx, dy, kc);
    flyers.push({ kind: 'bullet', x: mx, y: my, z, ux: r.ux, uy: r.uy, uz: r.uz, d: 0, len: r.len, hit: r.hit, passed: false, sp: T.speed });
  }
  /** sparks of a hit near the camera: some fly at it */
  function sparks3(x, y, z, n) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, s = 80 + 220 * rnd();
      flyers.push({ kind: 'spark', x, y: y + 1, z: z - 2, vx: Math.cos(a) * s * 0.6, vy: 60 + 200 * rnd(), vz: -(120 + 420 * rnd()) * (i % 3 ? 1 : 0.2), life: 0.25 + 0.35 * rnd(), age: 0 });
    }
  }
  /** one step of the flyers: move, leave their trail of particles, strike, pass the lens */
  function flyStep(dt) {
    let lit = null;
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i];
      if (f.kind === 'spark') {
        const x0 = f.x, y0 = f.y, z0 = f.z;
        f.age += dt; f.vy -= 600 * dt; f.x += f.vx * dt; f.y += f.vy * dt; f.z = Math.max(NEAR_Z, f.z + f.vz * dt);
        if (f.y < 0) { f.y = 0; f.vy = Math.abs(f.vy) * 0.3; }
        for (let k = 0; k < 2; k++) { const q = k / 2; scene.spawn({ x: x0 + (f.x - x0) * q, y: y0 + (f.y - y0) * q, z: z0 + (f.z - z0) * q, life: 0.06, size: [1.4, 0.4], color: [1, 0.75, 0.4], alpha: [1, 0], blend: 'add' }); }
        if (f.age >= f.life || f.z <= NEAR_Z) flyers.splice(i, 1);
        continue;
      }
      // a bullet: its trail from where it was to where it is (more particles, bigger, the nearer the lens)
      const d0 = f.d; f.d = Math.min(f.len, f.d + f.sp * dt);
      const steps = Math.min(16, Math.ceil((f.d - d0) / 7));
      for (let k = 1; k <= steps; k++) {
        const s = d0 + (f.d - d0) * k / steps, X = f.x + f.ux * s, Y = f.y + f.uy * s, Z = f.z + f.uz * s, nr = Math.max(0, -Z / CAM_D);
        scene.spawn({ x: X, y: Y, z: Z, life: 0.06 + 0.1 * nr, size: [2.4 * (1 + 2 * nr), 0.6], color: [1, 0.86, 0.6], alpha: [0.95, 0], blend: 'add', shape: nr > 0.4 ? 'soft' : 'pixel' });
      }
      const X = f.x + f.ux * f.d, Y = f.y + f.uy * f.d, Z = f.z + f.uz * f.d, nr = Math.max(0, -Z / CAM_D);
      scene.spawn({ x: X, y: Y, z: Z, life: 0.04, size: [3.5 * (1 + 3 * nr), 3], color: [1, 0.95, 0.8], alpha: [1, 0.4], blend: 'add', shape: 'soft' });
      lit = { x: X, y: Y, z: Z - 2 };
      // passing the lens: the whoosh (as it comes close), a camera hit when it passes right by
      if (!f.passed && Z < -CAM_D * 0.6) {
        f.passed = true;
        const cam = engine.camera, off = Math.hypot(X - cam.x, Y - (cam.y || 0));
        const near = Math.max(0, 1 - off / 260);
        whoosh((X - cam.x) / 200, 0.35 + 0.65 * near);
        if (off < T.passNear && bus && time - lastPassHit > 0.45) { lastPassHit = time; bus.emit('camhit', { shake: T.passHit, zoom: 0.012 }); }
      }
      if (f.d >= f.len) {
        flyers.splice(i, 1);
        const h = f.hit;
        if (h) {
          sparks(h.x, h.y, h.z, h.nx, h.ny, 5, true);
          sparks3(h.x, h.y, h.z, 7);
          Object.assign(iLight, { x: h.x + h.nx * 3, y: h.y + h.ny * 3, z: h.z - 4 });
          impactT = 0;
          if (bus) {
            const e = { x: h.x, y: h.y, z: h.z, dir: [f.ux, f.uy], dir3: [f.ux, f.uy, f.uz], energy: T.energy, normal: [h.nx, h.ny], surface: h.surface };
            if (h.target) e.target = h.target;
            bus.emit('impact', e);
          }
        }
      }
    }
    bLight.enabled = !!lit;
    if (lit) Object.assign(bLight, lit, { intensity: 1.6 });
  }
  let cool = 0, impactT = 1, seed = 12345, shots = 0, barrel = 0, sinceShot = 1, smokeAcc = 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = (n, not) => { let k = Math.floor(rnd() * n); if (k === not) k = (k + 1) % n; return k; };

  function sparks(x, y, z, nx, ny, n, hot) {
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(ny, nx) + (rnd() - 0.5) * 2.2, sp = 80 + 260 * rnd();
      scene.spawn({ x, y, z: z - 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 40, life: 0.15 + 0.3 * rnd(),
        size: [1.4, 0.6], color: hot ? [1, 0.7, 0.35] : [0.9, 0.85, 0.8], alpha: [1, 0], blend: 'add', gravity: 600, drag: 2 });
    }
    // a puff of dust, faint and additive (never a dark blot on the night street)
    for (let i = 0; i < 3; i++) {
      scene.spawn({ x, y, z: z - 1, vx: nx * 20 + (rnd() - 0.5) * 30, vy: ny * 20 + 10 + rnd() * 10, life: 0.5 + 0.4 * rnd(),
        size: [3, 9], color: [0.2, 0.19, 0.18], alpha: [0.5, 0], blend: 'add', shape: 'soft', gravity: -10, drag: 3 });
    }
  }

  /** the particles of a shot at the muzzle: sparks thrown forward and a smoke ring opening round the barrel */
  function muzzleBurst(mx, my, z, dx, dy) {
    for (let i = 0; i < T.sparks; i++) {
      const side = i < 2, a = Math.atan2(dy, dx) + (side ? (i ? 1.45 : -1.45) + (rnd() - 0.5) * 0.4 : (rnd() - 0.5) * 0.7);
      const sp = side ? 120 + 120 * rnd() : 260 + 380 * rnd();
      scene.spawn({ x: mx + dx * 4, y: my + dy * 4, z: z - 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.06 + 0.16 * rnd(),
        size: [1.8, 0.5], color: [1, 0.82, 0.45], alpha: [1, 0], blend: 'add', gravity: 300, drag: 3 });
    }
    // the ring: puffs on a circle round the barrel axis (seen edge-on: a line across the barrel spread in depth)
    const px = -dy, py = dx;
    for (let i = 0; i < T.ring; i++) {
      const th = (i / T.ring) * Math.PI * 2 + rnd() * 0.4, c = Math.cos(th), s = Math.sin(th), sp = 40 + 30 * rnd();
      scene.spawn({ x: mx + dx * 6 + px * c * 3, y: my + dy * 6 + py * c * 3, z: z - 5 + s * 4,
        vx: px * c * sp + dx * 30, vy: py * c * sp + dy * 30 + 6, life: 0.35 + 0.25 * rnd(),
        size: [2, 9 + 4 * rnd()], color: [0.2, 0.18, 0.17], alpha: [0.55, 0], blend: 'add', shape: 'soft', gravity: -30, drag: 5, turbulence: 18 });
    }
  }

  function fire(player, avatar, dir) {
    const z = o.getZ(), [mx, my] = avatar.muzzle(player);
    // free aim (aim.js): the angle of the sight, else the facing
    const base = player.aimAng === null || player.aimAng === undefined ? (dir > 0 ? 0 : Math.PI) : player.aimAng;
    const ang = base + (rnd() - 0.5) * 2 * T.spread;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    // aimed below the horizontal: the shot curves to the camera (see the header), progressively
    const kc = curveOf(dy);
    // inside a shop the room's ceiling stops the shot (its physics world has none), and what lies in front of the
    // room's glass front (the street's facade, its cables, seen above the cutaway) is out of reach
    const room = o.room ? o.room() : null;
    let range = T.range;
    if (room && room.ceiling !== null && dy > 0.02) range = Math.min(range, Math.max(1, (room.ceiling - my) / dy));
    let hit = raycast(o.getWorld(), mx, my, dx, dy, range);
    if (!hit && range < T.range) hit = { t: range, x: mx + dx * range, y: my + dy * range, nx: 0, ny: -1, shape: null };
    if (w.hitTest) {
      const h = w.hitTest(mx, my, z, dx, dy, hit ? hit.t : range);
      if (h && h.t >= 0 && (!hit || h.t < hit.t)) {
        const n = h.normal || [-dx, -dy];
        hit = { t: h.t, x: h.x, y: h.y, z: h.z, nx: n[0], ny: n[1], shape: null, target: h.target, ext: true };
      }
    }
    // the sight: a shot that gets to the point under it without meeting anything strikes what is there, at its depth
    const S = player.aimHit, Q = player.aimPlane;
    if (S && Q && !(room && room.front !== null && S.z < room.front)) {
      const tq = Math.hypot(Q[0] - mx, Q[1] - my);
      if (tq < range && (!hit || hit.t > tq)) hit = { t: tq, x: S.x, y: S.y, z: S.z, nx: -dx, ny: -dy, shape: null, target: S.hit && S.hit.target, ext: true };
    }
    const len = hit ? hit.t : T.range;
    if (kc > 0.02 && !room) fireCurved(mx, my, z, dx, dy, Math.min(1, kc));
    else {
      const tr = tracers.find((t) => !t.live) || tracers[shots % tracers.length];
      Object.assign(tr, { live: true, x: mx, y: my, dx, dy, d: 0, len, hit, z });
    }
    // a new flame: other shapes for the three lonchas and the petals, its own size, tilt and strength
    flame.t = 0; flame.ang = ang;
    flame.v[0] = pick(JV, -1); flame.v[1] = pick(JV, flame.v[0]); flame.v[2] = pick(JV, flame.v[1]); flame.pv = pick(PV, flame.pv);
    for (let i = 0; i < 3; i++) flame.jit[i] = (rnd() - 0.5) * 0.22;
    flame.s = T.flameScale * (0.82 + 0.45 * rnd());
    flame.peak = 0.8 + 0.4 * rnd();
    muzzleBurst(mx, my, z, dx, dy);
    if (w.smoke) w.smoke(mx + dx * 4, my + dy * 4, z, [dx, dy], 1);
    shots++;
    barrel += T.barrelHeat; sinceShot = 0;
    // the casing: a little brass spark thrown up and back
    scene.spawn({ x: mx - dir * 12, y: my + 1, z: z - 3, vx: -dir * (40 + 40 * rnd()), vy: 90 + 60 * rnd(), life: 0.7,
      size: [1, 1], color: [0.9, 0.7, 0.3], alpha: [1, 0.6], blend: 'alpha', lit: true, gravity: 700, drag: 0.5 });
    if (bus) bus.emit('shoot', { x: mx, y: my, z, dir: [dx, dy], weapon: 'carbine' });
    if (player.grounded) player.vx -= dir * T.recoil;
  }

  /** the heat haze round a world point (engine.post.heat, read by the lens pass): k 0..1 */
  function haze(x, y, z, k) {
    const post = engine.post;
    if (!post) return;
    if (k <= 0.001) { if (post.heat) post.heat[3] = 0; return; }
    const cv = engine.gl && engine.gl.canvas, q = engine.project(x, y, z);
    const W = (cv && (cv.clientWidth || cv.width)) || 1, H = (cv && (cv.clientHeight || cv.height)) || 1;
    post.heat = [q.x / W, 1 - q.y / H, T.heatRadius, T.heat * k];
  }

  const w = {
    tune: T, layer,
    /** null, or (x, y, z, dx, dy, maxT) => { t, x, y, z?, normal?, target? } | null (see the header) */
    hitTest: null,
    /** null, or (x, y, z, dx, dy, dz, maxT) => { t, x, y, z, normal?, target? } | null: the first thing on a 3D path
     *  (the shots at the camera; Destruction, the foreground layers included) */
    hitTest3: null,
    /** Where a shot from (mx, my, z) at angle ang would go when it curves to the camera: { x, y, z, end } (end:
     *  true = it strikes there, false = it reaches the lens), or null when it does not curve (aim.js's guide). */
    curvedPath(mx, my, z, ang) {
      const dx = Math.cos(ang), dy = Math.sin(ang), kc = curveOf(dy);
      if (kc <= 0.02 || (o.room && o.room())) return null;
      const r = curvedRay(mx, my, z, dx, dy, kc), L = Math.min(r.len, (-CAM_D * 0.55 - z) / r.uz);
      return { x: mx + r.ux * L, y: my + r.uy * L, z: z + r.uz * L, end: !!r.hit && r.len <= L };
    },
    /** volume of the whoosh of a bullet passing the camera (0 = silent; the options menu may drive it) */
    volume: 0.5,
    /** null, or (x, y, z, [dx, dy], k) => the destruction's smoke out of the barrel (src/destruct/game.js
     *  muzzleSmoke: wisps of 3-6 s); while it is set the weapon's own barrel wisps stay off */
    smoke: null,
    get shots() { return shots; },
    /** one simulation step */
    update(dt, player, avatar, input, enabled = true) {
      cool -= dt;
      if (enabled && input.a.shoot.held && cool <= 0 && player.control) {
        cool = 1 / T.rate;
        player.aim = 0;                    // the arms come up (avatar.muzzle(p) is already the raised gun's)
        fire(player, avatar, player.facing);
      }
      const z = o.getZ(), pz = CAM_D / (CAM_D + z);
      layer.z = z;
      const [mx, my] = avatar.muzzle(player);
      const dx = Math.cos(flame.ang), dy = Math.sin(flame.ang);
      // the flame, on the muzzle while it lives: phase 0 full, 1 larger and cooler, 2 wisps
      flame.t += dt;
      const on = flame.t < T.flameTime, ph = flame.t < T.flameTime * 0.3 ? 0 : flame.t < T.flameTime * 0.62 ? 1 : 2;
      for (let i = 0; i < 3; i++) {
        const s = cards[i];
        s.visible = on && !(ph === 2 && i === 2);          // the white core is gone by the wisps
        if (!s.visible) continue;
        s.frame = JET0 + flame.v[i] * 3 + ph;
        s.x = mx * pz; s.y = my * pz;
        s.rot = -(flame.ang + flame.jit[i]);
        s.scale = CARDS[i].scale * flame.s * pz;
        s.alpha = ph === 2 ? 0.75 : 1;
      }
      petal.visible = on && ph < 2;
      if (petal.visible) { petal.frame = PET0 + flame.pv * 3 + ph; petal.x = (mx + dx * 2) * pz; petal.y = (my + dy * 2) * pz; petal.rot = -flame.ang; petal.scale = flame.s * pz; }
      star.visible = on && ph === 0;
      if (star.visible) { star.x = (mx + dx * 3) * pz; star.y = (my + dy * 3) * pz; star.rot = -flame.ang; star.scale = (0.9 + 0.5 * flame.s) * pz; }
      // the shot light: ahead of the muzzle, in front of the shooter; the rim light just behind them
      const fk = Math.max(0, 1 - flame.t / T.flashTime), f2 = fk * fk * flame.peak;
      mLight.enabled = rLight.enabled = fk > 0;
      if (fk > 0) {
        Object.assign(mLight, { x: mx + dx * T.flashOut, y: my + dy * T.flashOut, z: z - T.flashFront, intensity: T.flashIntensity * f2 });
        Object.assign(rLight, { x: mx - dx * 2, y: my + 2, z: z + T.rimBack, intensity: T.rimIntensity * f2 });
      }
      // barrel smoke: a burst heats the barrel; once it stops, a thin wisp rises from the muzzle while it cools
      sinceShot += dt;
      // (a single shot smokes for half a second, a long burst for ~8 s; each wisp lives 2-3.5 s)
      barrel = Math.max(0, Math.min(8, barrel - T.barrelCool * dt));
      if (!w.smoke && sinceShot > 0.12 && barrel > 0.55) {
        smokeAcc += dt * (5 + 2.5 * barrel);
        for (; smokeAcc >= 1; smokeAcc--) {
          scene.spawn({ x: mx + (rnd() - 0.5) * 2, y: my + 1, z: z - 4, vx: (rnd() - 0.5) * 7, vy: 12 + 12 * rnd(), life: 2 + 1.5 * rnd(),
            size: [1.5, 8 + 4 * rnd()], color: [0.13, 0.13, 0.14], alpha: [0.4 * Math.min(1, 0.3 + barrel / 4), 0], blend: 'add', shape: 'soft', gravity: -18, drag: 1, turbulence: 12 });
        }
      } else smokeAcc = 0;
      // heat haze: the flash, then (milder) the hot barrel
      const hk = Math.max(Math.max(0, 1 - flame.t / T.heatTime), sinceShot > 0.12 ? 0.35 * Math.min(1, barrel / 6) : 0);
      haze(mx + dx * 8, my + dy * 8 + 4, z, hk);
      time += dt;
      flyStep(dt);
      impactT += dt;
      const ik = Math.max(0, 1 - impactT / 0.08);
      iLight.intensity = 1.8 * ik; iLight.enabled = ik > 0;
      for (const t of tracers) {
        if (!t.live) { t.s.visible = false; continue; }
        t.d += T.speed * dt;
        const head = Math.min(t.d, t.len);
        const hx = t.x + t.dx * head, hy = t.y + t.dy * head;
        const s = t.s;
        s.visible = true;
        s.x = hx * pz; s.y = hy * pz;
        s.rot = -Math.atan2(t.dy, t.dx);
        s.flipX = false;
        s.scale = Math.min(1, head / 40 + 0.2) * pz;
        if (t.d >= t.len) {
          t.live = false; s.visible = false;
          if (t.hit) {
            const h = t.hit;
            const hz = h.z === undefined ? t.z : h.z;
            sparks(h.x, h.y, hz, h.nx, h.ny, 7, true);
            Object.assign(iLight, { x: h.x + h.nx * 3, y: h.y + h.ny * 3, z: hz - 4 });
            impactT = 0;
            if (bus) {
              const e = { x: h.x, y: h.y, z: hz, dir: [t.dx, t.dy], energy: T.energy, normal: [h.nx, h.ny],
                surface: h.ext ? 'target' : h.shape ? 'solid' : (h.ny > 0.5 ? 'floor' : 'wall') };
              if (h.target) e.target = h.target;
              bus.emit('impact', e);
            }
          }
        }
      }
    },
    /** Emit an 'explode' event (a test hook for the Destruction session) with sparks and a big shake. */
    explode(x, y, radius = 60, energy = 100) {
      const z = o.getZ();
      sparks(x, y, z, 0, 1, 24, true);
      if (bus) { bus.emit('explode', { x, y, z, radius, energy }); bus.emit('shake', { strength: Math.min(1, 0.6 * energy / 100) }); }
    },
  };
  return w;
}
