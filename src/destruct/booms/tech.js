// AZAHAR destruction - TECHNIQUE LAB (fourth round, after the owner: «sigo viendo esas esferas, quiero otras formas de
// hacerlo»). The SAME blast at the same place with the same camera, wind and shock wave; only the way it is MADE and
// DRAWN changes. Quick prototypes, not polished. Every technique draws into FLAT PIXEL CANVASES stacked in depth (the
// engine's lonchas: one canvas per depth band, from the road to the facade), or into hard cubes, so the blast fills
// several layers of the street: the near band covers the people, the far band is covered by them.
//
//   rejilla    3D grid of cubes: the hidden voxel bodies are binned into fixed cells (8 px, 4 depth bands); a cell with
//              enough matter is a hard-edged cube (face + its sides as lonchas). Nothing round.
//   automata   cellular automaton of 2 px cells, one grid per depth band: fire rises, spreads and burns out into smoke,
//              smoke drifts with the wind, dust falls and piles; the wave shoves cells outward.
//   fluido     a 2D fluid per band (advected density, heat and velocity, buoyancy, the air of the force field), drawn
//              POSTERIZED to a few tones with ordered dithering and hard 4 px pixels.
//   dibujada   classic 2D effects animation drawn by code frame by frame at 12 fps, split in layers: back smoke puffs,
//              the fireball in colour bands with a dark outline, front sparks and speed lines.
//   cascotes   almost all the mass is the world: a stronger blast of the real destruction (bricks, glass, metal) with
//              fine dust and very little fire.
//   finas      thousands of 1-2 px points (sparks, smoke grains, sand) with the physics and the wind.
//   hilos      every flying piece draws a ribbon of pixels behind it; the ribbons drift and twist in the wind.
//   luz        mostly light and wave: a huge flash and duck, the front drawn as a dithered ring, dust lifted, things
//              shaken; very little matter.
//   mezcla     a core of cubes (rejilla) and smoke of the posterized fluid.

import { createSpriteData, setRelief } from '../../art/spritedata.js';
import { glowDuck } from '../../engine/renderer.js';
import { blastLight } from './common.js';

export const BANDS = [-48, -22, 2, 24];
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const FIRE = [[255, 252, 220], [255, 232, 150], [255, 196, 70], [255, 136, 38], [214, 64, 28], [120, 32, 20]];
const SMOKE = [[96, 90, 88], [72, 67, 66], [52, 48, 48], [36, 33, 34]];
const bandOf = (z) => { let b = 0; for (let i = 1; i < BANDS.length; i++) if (Math.abs(BANDS[i] - z) < Math.abs(BANDS[b] - z)) b = i; return b; };
const fireCol = (T) => FIRE[Math.max(0, Math.min(5, Math.floor((1 - T) * 6)))];

/** A flat pixel canvas at depth dz: put pixels (texel ix, iy from the bottom-left), clear, upload once a frame. */
function canvas(engine, layer, X0, Y0, W, H, dz) {
  const sd = createSpriteData(W, H), em0 = new Uint8ClampedArray(sd.emissive);
  const sprite = layer.add(sd, { x: X0, y: Y0, dz, caster: -1 });
  let dirty = false, any = false;
  return {
    W, H, X0, Y0, dz, sd, sprite,
    clear() { if (!any) return; sd.albedo.fill(0); sd.emissive.set(em0); any = false; dirty = true; },
    put(ix, iy, c, glow) {
      ix |= 0; iy |= 0;
      if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
      const k = ((H - 1 - iy) * W + ix) * 4;
      sd.albedo[k] = c[0]; sd.albedo[k + 1] = c[1]; sd.albedo[k + 2] = c[2]; sd.albedo[k + 3] = 255;
      if (glow) { sd.emissive[k] = c[0] * glow; sd.emissive[k + 1] = c[1] * glow; sd.emissive[k + 2] = c[2] * glow; }
      any = true; dirty = true;
    },
    block(ix, iy, n, c, glow) { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) this.put(ix + x, iy + y, c, glow); },
    line(x0, y0, x1, y1, c, glow) {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      for (let i = 0; i <= n; i++) this.put(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c, glow);
    },
    upload() { if (!dirty) return; engine.updateTexture(sprite.tex, sd); dirty = false; sprite.emissive = 1 / glowDuck(engine.post); },
  };
}

/** Hard cubes (rejilla): an 8 px cube per palette tone, its face drawn with a lit top edge and a dark right edge. */
function cubeSheet() {
  const tones = [...FIRE, ...SMOKE, [128, 112, 92]], S = 8, sd = createSpriteData(S * tones.length, S);
  const h = new Float32Array(sd.w * sd.h);
  tones.forEach((c, i) => {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = (y * sd.w + i * S + x) * 4, f = y === 0 ? 1.25 : x === S - 1 || y === S - 1 ? 0.65 : x === 0 ? 1.1 : 1;
      sd.albedo[k] = Math.min(255, c[0] * f); sd.albedo[k + 1] = Math.min(255, c[1] * f); sd.albedo[k + 2] = Math.min(255, c[2] * f); sd.albedo[k + 3] = 255;
      if (i < FIRE.length) { sd.emissive[k] = c[0] * (1 - i * 0.12); sd.emissive[k + 1] = c[1] * (1 - i * 0.12); sd.emissive[k + 2] = c[2] * (1 - i * 0.12); }
      sd.normal[k + 2] = 20;
      h[y * sd.w + i * S + x] = S;
    }
  });
  setRelief(sd, h, 1);
  sd.frames = tones.map((_, i) => ({ x: i * S, y: 0, w: S, h: S, ax: S / 2, ay: S / 2 }));
  return { sd, fire: (T) => Math.max(0, Math.min(5, Math.floor((1 - T) * 6))), smoke: (k) => FIRE.length + Math.min(3, k), dust: FIRE.length + SMOKE.length };
}

/** Points: a light particle system on the force field (fine sparks, smoke grains, sand, trail points). */
function points(forces, rnd) {
  const P = [];
  const air = [0, 0, 0];
  return {
    P,
    add(q) { if (P.length < 9000) P.push({ vx: 0, vy: 0, vz: 0, T: 0, t: 0, life: 1, k: 3, g: 0, lift: 0, cool: 1, ...q }); },
    update(dt) {
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        p.t += dt;
        if (p.t >= p.life) { P[i] = P[P.length - 1]; P.pop(); continue; }
        forces.air(p.x, p.y, p.z, air);
        const e = Math.exp(-p.k * dt);
        p.vx = air[0] + (p.vx - air[0]) * e; p.vy = air[1] + (p.vy - air[1]) * e; p.vz = air[2] + (p.vz - air[2]) * e;
        p.vy += (p.lift * p.T - p.g) * dt;
        p.T = Math.max(0, p.T - p.cool * dt);
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const gy = p.z < -16 ? -6 : 0;
        if (p.y < gy) { p.y = gy; p.vy = 0; p.vx *= 0.8; p.vz *= 0.8; }
        if (p.z > 33) { p.z = 33; p.vz = -Math.abs(p.vz) * 0.2; }
      }
    },
  };
}

export function createTech(ctx, name) {
  const { engine, forces, kit, vox } = ctx, rnd = kit.rnd, scene = engine.scene;
  const layer = scene.addLayer({ name: 'tech', z: 0, lit: true });
  const T = { name, canv: null, X: 0, Y: 0, Z: 0, t: -1, born: false };
  const W = 420, H = 300;
  let cv = null, cubes = null, pool = [], pts = null, fl = null, ca = null, puffs = null, trails = null;
  const ensureCanvas = (X) => { if (!cv) cv = BANDS.map((z) => canvas(engine, layer, Math.round(X - W / 2), -8, W, H, z)); return cv; };
  const toC = (c, x, y) => [x - c.X0, y - c.Y0];

  // ---------------------------------------------------------------------------------------------------- start
  T.start = (X, Y, Z, k = 1) => {
    T.X = X; T.Y = Y; T.Z = Z; T.t = 0; T.born = true;
    ensureCanvas(X);
    const c0 = { x: X, y: Y + 30, z: Z };
    if (name !== 'luz') blastLight(kit, X, Y, Z, { centre: c0, tempColor: true, ballSpec: 2.2, ballSize: 3 });
    else blastLight(kit, X, Y, Z, { centre: c0, tempColor: true, flashI: 22, ballI: 7, radius: 900, duck: 0.88, duckLife: 1.6, ballSize: 2 });
    forces.addWave({ x: X, y: Y + 4, z: Z, speed: 1100, reach: name === 'luz' ? 480 : 320, strength: name === 'luz' ? 1200 : 700, width: 54, life: 0.9, dust: 0 });
    forces.addFlow({ x: X, y: Y + 24, z: Z, strength: 130, radius: 60, life: 1.3, rise: 0.15 });
    const sphere = () => { const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u); return [s * Math.cos(a), u, s * Math.sin(a)]; };
    if (name === 'rejilla' || name === 'mezcla') {
      if (!cubes) cubes = cubeSheet();
      for (let i = 0; i < 420; i++) { const d = sphere(), f = Math.cbrt(rnd()), sp = 300 * (0.25 + 0.75 * f);
        vox.add({ type: 'fire', x: X + d[0] * 4, y: Y + 14 + d[1] * 4, z: Z + d[2] * 6, vx: d[0] * sp, vy: d[1] * sp * 0.85 + 30, vz: d[2] * sp, size: 7, T: 0.8 + 0.2 * (1 - f) }); }
      if (name === 'rejilla') for (let i = 0; i < 160; i++) { const d = sphere(), sp = 120 * rnd();
        vox.add({ type: 'smoke', x: X + d[0] * 12, y: Y + 24 + d[1] * 12, z: Z + d[2] * 14, vx: d[0] * sp, vy: d[1] * sp * 0.6 + 20, vz: d[2] * sp, size: 9, T: 0.4, grow: 0.3, pal: 'char' }); }
    }
    if (name === 'fluido' || name === 'mezcla') fl = makeFluids(X, Y, Z, name === 'mezcla');
    if (name === 'automata') ca = makeAutomata(X, Y, Z);
    if (name === 'dibujada') puffs = makeDrawn(X, Y, Z);
    if (name === 'finas' || name === 'cascotes' || name === 'luz' || name === 'hilos') {
      pts = points(forces, rnd);
      const nF = name === 'finas' ? 2600 : name === 'hilos' ? 300 : name === 'cascotes' ? 120 : 60;
      for (let i = 0; i < nF; i++) { const d = sphere(), f = Math.cbrt(rnd()), sp = 320 * (0.2 + 0.8 * f);
        pts.add({ kind: 'fire', x: X + d[0] * 3, y: Y + 14 + d[1] * 3, z: Z + d[2] * 6, vx: d[0] * sp, vy: d[1] * sp + 40, vz: d[2] * sp, T: 0.75 + 0.25 * rnd(), life: 0.8 + 1.2 * rnd(), k: 2.2, lift: 260, g: 60, cool: 0.5 + 0.4 * rnd() }); }
      const nS = name === 'finas' ? 2200 : name === 'cascotes' ? 900 : name === 'luz' ? 0 : 0;
      for (let i = 0; i < nS; i++) { const d = sphere(), sp = 160 * rnd();
        pts.add({ kind: 'smoke', x: X + d[0] * 14, y: Y + 20 + d[1] * 14, z: Z + d[2] * 16, vx: d[0] * sp, vy: d[1] * sp * 0.6 + 25, vz: d[2] * sp, T: 0.3, life: 1.8 + 1.6 * rnd(), k: 4, lift: 60, g: 12, cool: 0.2, shade: Math.floor(rnd() * 4) }); }
      const nD = name === 'finas' ? 900 : name === 'cascotes' ? 1600 : 0;
      for (let i = 0; i < nD; i++) { const a = rnd() * Math.PI, sp = 380 * rnd();
        pts.add({ kind: 'dust', x: X + (rnd() - 0.5) * 20, y: Y + 4, z: Z + (rnd() - 0.5) * 20, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.7, vz: (rnd() - 0.5) * sp, life: 1.5 + 1.2 * rnd(), k: name === 'cascotes' ? 1.8 : 1.2, g: 300, T: 0 }); }
      if (name === 'hilos') {
        trails = [];
        for (let i = 0; i < 46; i++) { const a = Math.PI * (0.05 + 0.9 * rnd()), sp = 260 + 260 * rnd(), hot = rnd() < 0.45;
          trails.push({ x: X, y: Y + 10, z: Z + (rnd() - 0.5) * 50, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: (rnd() - 0.6) * 200, hot, pts: [], t: 0, life: 0.9 + 0.9 * rnd() }); }
      }
    }
  };

  // ----------------------------------------------------------------------------------------- fluid (posterized)
  function makeFluids(X, Y, Z, smokeOnly) {
    const N = 4, GW = Math.floor(W / N), GH = Math.floor(H / N);
    return BANDS.map((bz, bi) => {
      const n = GW * GH, d = new Float32Array(n), h = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n);
      const d2 = new Float32Array(n), h2 = new Float32Array(n), u2 = new Float32Array(n), v2 = new Float32Array(n);
      const w = Math.max(0, 1 - Math.abs(bz - Z) / 70);       // how much of the blast reaches this band
      const cx = (X - (X - W / 2)) / N, cy = (Y + 22 + 8) / N;
      for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
        const r = Math.hypot(i - cx, (j - cy) * 1.1), q = j * GW + i;
        if (r < 15) { d[q] = w * (1 - r / 15) * 2.2; h[q] = smokeOnly ? 0.25 * w : w * (1 - r / 18); u[q] = (i - cx) / (r + 1) * 150 * w; v[q] = (j - cy) / (r + 1) * 130 * w + 30; }
      }
      return { N, GW, GH, d, h, u, v, d2, h2, u2, v2, bz, bi };
    });
  }
  const air = [0, 0, 0];
  function stepFluid(F, dt) {
    const { N, GW, GH, d, h, u, v, d2, h2, u2, v2 } = F, X0 = cv[0].X0, Y0 = cv[0].Y0;
    const S = (a, x, y) => { x = Math.max(0, Math.min(GW - 1.001, x)); y = Math.max(0, Math.min(GH - 1.001, y)); const i = x | 0, j = y | 0, fx = x - i, fy = y - j, q = j * GW + i;
      return (a[q] * (1 - fx) + a[q + 1] * fx) * (1 - fy) + (a[q + GW] * (1 - fx) + a[q + GW + 1] * fx) * fy; };
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const q = j * GW + i, x = i - u[q] * dt / N, y = j - v[q] * dt / N;
      d2[q] = S(d, x, y) * Math.exp(-0.12 * dt); h2[q] = S(h, x, y) * Math.exp(-0.9 * dt);
      u2[q] = S(u, x, y); v2[q] = S(v, x, y);
    }
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const q = j * GW + i;
      if (d2[q] < 0.01 && h2[q] < 0.01) { d[q] = 0; h[q] = 0; u[q] = 0; v[q] = 0; continue; }
      forces.air(X0 + i * N, Y0 + j * N, F.bz, air);
      const e = Math.exp(-1.6 * dt);
      u[q] = air[0] + (u2[q] - air[0]) * e;
      v[q] = air[1] + (v2[q] - air[1]) * e + (h2[q] * 150 - 12 * (1 - h2[q])) * dt;
      d[q] = d2[q]; h[q] = h2[q];
    }
  }
  function drawFluid(F, c, fireToo) {
    const { N, GW, GH, d, h } = F;
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const q = j * GW + i, dd = d[q];
      if (dd < 0.06) continue;
      const hot = fireToo && h[q] > 0.25;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const bx = i * N + x, by = j * N + y, th = BAYER[(by & 3) * 4 + (bx & 3)];
        if (dd < 0.35 && dd / 0.35 < th) continue;                    // thin edge: dithered
        if (hot) { const tone = Math.min(5, Math.max(0, Math.floor((1 - h[q]) * 6 + th - 0.5))); c.put(bx, by, FIRE[tone], 1 - tone * 0.14); }
        else { const tone = Math.min(3, Math.max(0, Math.floor((1.2 - dd) * 3 + th - 0.5))); c.put(bx, by, SMOKE[tone], 0); }
      }
    }
  }

  // ------------------------------------------------------------------------------------------ cellular automaton
  function makeAutomata(X, Y, Z) {
    const C = 2, GW = W / C, GH = H / C;
    return BANDS.map((bz) => {
      const typ = new Uint8Array(GW * GH), life = new Float32Array(GW * GH), w = Math.max(0, 1 - Math.abs(bz - Z) / 70);
      return { C, GW, GH, typ, life, bz, w, seeded: 0 };
    });
  }
  function stepAutomata(A, dt, t) {
    const { GW, GH, typ, life, C } = A, X0 = cv[0].X0;
    const cx = Math.round(W / 2 / C), cy = Math.round((T.Y + 22 + 8) / C);
    // the burst: rings of fire cells seeded for the first 0.2 s
    if (t < 0.22 && A.w > 0) {
      const r = 3 + t * 90, n = Math.round(260 * A.w);
      for (let k = 0; k < n; k++) { const a = rnd() * Math.PI * 2, rr = r * Math.sqrt(rnd()), i = Math.round(cx + Math.cos(a) * rr), j = Math.round(cy + Math.sin(a) * rr * 0.85);
        if (i > 0 && j > 0 && i < GW && j < GH) { const q = j * GW + i; typ[q] = rnd() < 0.15 ? 3 : 1; life[q] = 0.5 + 0.7 * rnd(); } }
    }
    const wind = forces.windAt(T.X, forces.time);
    // update from top to bottom for rising (fire, smoke), alternate x order
    const flip = (A.f = !A.f);
    for (let j = GH - 2; j >= 1; j--) for (let ii = 1; ii < GW - 1; ii++) {
      const i = flip ? ii : GW - 1 - ii, q = j * GW + i, ty = typ[q];
      if (ty === 0) continue;
      life[q] -= dt;
      forces.air(X0 + i * C, j * C - 8, A.bz, air);
      const push = Math.abs(air[0]) > 220 || Math.abs(air[1]) > 220 ? [Math.sign(air[0]) * (Math.abs(air[0]) > 220), Math.sign(air[1]) * (Math.abs(air[1]) > 220)] : null;
      if (ty === 1) {                       // fire: rises, licks sideways, spreads a little, burns out into smoke
        if (life[q] <= 0) { typ[q] = 2; life[q] = 1.4 + 1.4 * rnd(); continue; }
        const di = push ? push[0] : (rnd() < 0.3 ? (rnd() < 0.5 ? -1 : 1) : 0), dj = push ? push[1] : (rnd() < 0.55 ? 1 : 0);
        const p = (j + dj) * GW + i + di;
        if (typ[p] === 0) { typ[p] = 1; life[p] = life[q]; typ[q] = rnd() < 0.25 ? 2 : 0; life[q] = 1 + rnd(); }
      } else if (ty === 2) {                // smoke: drifts with the air (no wind: it spreads sideways), thins out
        if (life[q] <= 0) { typ[q] = 0; continue; }
        const di = push ? push[0] : (rnd() < Math.min(0.9, Math.abs(wind) / 120 + 0.15) ? (wind > 8 ? 1 : wind < -8 ? -1 : rnd() < 0.5 ? -1 : 1) : 0);
        const dj = push ? push[1] : (rnd() < 0.25 ? 1 : rnd() < 0.08 ? -1 : 0);
        const p = (j + dj) * GW + i + di;
        if (typ[p] === 0) { typ[p] = 2; life[p] = life[q]; typ[q] = 0; }
      } else if (ty === 3) {                // dust / grit: falls, slides, piles
        const below = (j - 1) * GW + i;
        if (j > 4 && typ[below] === 0) { typ[below] = 3; life[below] = life[q]; typ[q] = 0; }
        else { const s = rnd() < 0.5 ? -1 : 1; if (j > 4 && typ[below + s] === 0) { typ[below + s] = 3; typ[q] = 0; } }
      }
    }
  }
  function drawAutomata(A, c) {
    const { GW, GH, typ, life, C } = A;
    for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
      const q = j * GW + i, ty = typ[q];
      if (!ty) continue;
      if (ty === 1) { const tone = Math.min(5, Math.max(0, Math.floor((1.2 - life[q]) * 4.5))); c.block(i * C, j * C, C, FIRE[tone], 1 - tone * 0.14); }
      else if (ty === 2) c.block(i * C, j * C, C, SMOKE[Math.min(3, Math.floor((i * 7 + j * 3) % 5 === 0 ? 0 : 1 + (life[q] < 0.8 ? 1 : 0)))], 0);
      else c.block(i * C, j * C, C, [128, 112, 92], 0);
    }
  }

  // ------------------------------------------------------------------------------- drawn 2D animation (12 fps)
  function makeDrawn(X, Y, Z) {
    const P = [];
    for (let i = 0; i < 9; i++) { const a = rnd() * Math.PI * 2; P.push({ kind: 'ball', x: X + Math.cos(a) * 14, y: Y + 30 + Math.sin(a) * 10, z: 2, vx: Math.cos(a) * 110, vy: Math.sin(a) * 70 + 40, r: 20 + 12 * rnd(), g: 1.8, seed: rnd() * 9 }); }
    for (let i = 0; i < 12; i++) { const a = rnd() * Math.PI * 2; P.push({ kind: 'puff', x: X + Math.cos(a) * 24, y: Y + 36 + Math.sin(a) * 16, z: rnd() < 0.5 ? -22 : 24, vx: Math.cos(a) * 80, vy: Math.sin(a) * 35 + 25, r: 16 + 12 * rnd(), g: 1.3, born: 0.15 + 0.25 * rnd(), seed: rnd() * 9 }); }
    for (let i = 0; i < 26; i++) { const a = Math.PI * (0.05 + 0.9 * rnd()); P.push({ kind: 'spark', x: X, y: Y + 20, z: -48, vx: Math.cos(a) * (300 + 300 * rnd()), vy: Math.sin(a) * (300 + 300 * rnd()), r: 0, g: 0 }); }
    return P;
  }
  function stepDrawn(P, dt) {
    for (const p of P) {
      forces.air(p.x, p.y, p.z, air);
      const k = p.kind === 'spark' ? 0.8 : 1.2, e = Math.exp(-k * dt);
      p.vx = air[0] + (p.vx - air[0]) * e; p.vy = air[1] + (p.vy - air[1]) * e;
      if (p.kind === 'spark') p.vy -= 500 * dt; else p.vy += (p.kind === 'ball' ? 30 : 8) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.r) p.r *= 1 + p.g * dt * Math.exp(-T.t * 1.2);
    }
  }
  function drawDrawn(P, t) {
    const tt = Math.floor(t * 12) / 12;                     // on twos: the drawing changes 12 times a second
    for (const p of P) {
      const c = cv[bandOf(p.z)], [cx, cy] = toC(c, p.x, p.y);
      if (p.kind === 'spark') { if (tt > 0.6) continue; c.line(cx, cy, cx - p.vx * 0.03, cy - p.vy * 0.03, FIRE[1], 1.2); continue; }
      if (p.kind === 'puff' && tt < p.born) continue;
      const age = p.kind === 'ball' ? tt : tt - p.born, fade = p.kind === 'ball' ? Math.max(0, 1 - age / 1.3) : Math.max(0, 1 - age / 2.2);
      const r = Math.round(p.r * (p.kind === 'ball' ? Math.max(0.2, fade) : 1));
      if (r < 2) continue;
      // not a disc: a lumpy cartoon outline (lobes), spiky while the fireball is young
      const lobes = p.kind === 'ball' ? 7 : 5, spike = p.kind === 'ball' ? Math.max(0, 0.35 - age) : 0;
      const R = r * 1.4;
      for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
        const ang = Math.atan2(y, x), lob = 1 + 0.18 * Math.sin(ang * lobes + p.seed) + 0.08 * Math.sin(ang * (lobes * 2 + 1) - p.seed * 2) + spike * Math.max(0, Math.sin(ang * 11 + p.seed)) * 1.4;
        const dd = Math.hypot(x, y) / (r * lob);
        if (dd > 1) continue;
        const edge = dd > 1 - 1.5 / r;
        if (p.kind === 'ball') {
          // colour bands: the heart cools with the age, the outline is dark red
          const band = edge ? 5 : Math.min(4, Math.floor(dd * 3 + age * 4.5));
          c.put(cx + x, cy + y, FIRE[band], edge ? 0.3 : 1 - band * 0.15);
        } else {
          const hl = x + y < -r * 0.4 && dd > 0.55 && !edge;   // lit rim, top-left
          c.put(cx + x, cy + y, edge ? [22, 20, 22] : hl ? SMOKE[0] : SMOKE[2], 0);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------------------------- update / draw
  T.update = (dt) => {
    if (!T.born) return;
    T.t += dt;
    if (fl) for (const F of fl) stepFluid(F, dt);
    if (ca) for (const A of ca) stepAutomata(A, dt, T.t);
    if (puffs) stepDrawn(puffs, dt);
    if (pts) pts.update(dt);
    // the fronts lift fine dust from the ground where they pass (luz, cascotes)
    if (pts && (name === 'luz' || name === 'cascotes')) for (const wv of forces.waves) {
      if (wv.k < 0.15) continue;
      const n = Math.round(dt * 900 * wv.k);
      for (let i = 0; i < n; i++) { const a = rnd() * Math.PI * 2, x = wv.x + Math.cos(a) * wv.r, z = wv.z + Math.sin(a) * wv.r * 0.6;
        if (z > 32 || z < -110) continue;
        pts.add({ kind: 'dust', x, y: 1, z, vx: Math.cos(a) * wv.v * 0.3, vy: 40 + 120 * rnd() * wv.k, vz: Math.sin(a) * wv.v * 0.2, life: 0.8 + 0.8 * rnd(), k: 2.5, g: 160, T: 0 }); }
    }
    if (trails) for (const tr of trails) {
      if (tr.t < tr.life) {
        tr.t += dt; tr.vy -= 420 * dt; tr.x += tr.vx * dt; tr.y += tr.vy * dt; tr.z += tr.vz * dt;
        if (tr.y < 0) { tr.y = 0; tr.vy *= -0.3; tr.vx *= 0.6; }
        tr.pts.push({ x: tr.x, y: tr.y, z: tr.z, t: 0 });
      }
      for (const p of tr.pts) { forces.air(p.x, p.y, p.z, air); p.t += dt; p.x += air[0] * dt * 0.8; p.y += (air[1] * 0.8 + 14) * dt; }
      while (tr.pts.length && tr.pts[0].t > 1.6) tr.pts.shift();
    }
    // draw
    for (const c of cv) c.clear();
    if (name === 'rejilla' || name === 'mezcla') drawCubes();
    if (fl) fl.forEach((F, i) => drawFluid(F, cv[i], name === 'fluido'));
    if (ca) ca.forEach((A, i) => drawAutomata(A, cv[i]));
    if (puffs) drawDrawn(puffs, T.t);
    if (pts) for (const p of pts.P) {
      const c = cv[bandOf(p.z)], [x, y] = toC(c, p.x, p.y);
      if (p.kind === 'fire') { const big = p.T > 0.7 ? 2 : 1; if (p.T > 0.15) c.block(x, y, big, fireCol(p.T), 1.1); else c.put(x, y, SMOKE[1], 0); }
      else if (p.kind === 'smoke') c.block(x, y, 2, SMOKE[p.shade], 0);
      else c.put(x, y, [128, 112, 92], 0);
    }
    if (trails) for (const tr of trails) {
      for (let i = 1; i < tr.pts.length; i++) {
        const a = tr.pts[i - 1], b = tr.pts[i], c = cv[bandOf(b.z)], [x0, y0] = toC(c, a.x, a.y), [x1, y1] = toC(c, b.x, b.y);
        const age = b.t;
        if (tr.hot && age < 0.35) c.line(x0, y0, x1, y1, fireCol(1 - age * 2), 1.1);
        else c.line(x0, y0, x1, y1, SMOKE[Math.min(3, Math.floor(age * 2.5))], 0);
      }
    }
    if (name === 'luz') drawRings();
    for (const c of cv) c.upload();
  };

  function drawRings() {
    // the shock front: a dithered ring of pale pixels on the band nearest the blast (the air "seen" bending)
    for (const wv of forces.waves) {
      if (wv.k < 0.1) continue;
      const c = cv[bandOf(wv.z)], [cx, cy] = toC(c, wv.x, wv.y), r = wv.r, n = Math.round(r * 6);
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, x = Math.round(cx + Math.cos(a) * r), y = Math.round(cy + Math.sin(a) * r * 0.7);
        if (y < 0) continue;
        if (BAYER[((y & 3) * 4 + (x & 3))] < wv.k * 0.8) c.put(x, y, [200, 210, 220], 0.15 * wv.k);
      }
    }
  }

  function drawCubes() {
    // bin the hidden voxel bodies into an 8 px grid in 4 depth bands; one hard cube per cell with enough matter
    const G = 8, cells = new Map();
    for (const v of vox.list) {
      const s = vox.sizeOf(v);
      if (s < 1.5) continue;
      if (name === 'mezcla' && v.type !== 'fire') continue;
      const key = Math.round(v.x / G) + ',' + Math.round(v.y / G) + ',' + bandOf(v.z);
      let c = cells.get(key);
      if (!c) { c = { m: 0, T: 0, fire: 0, n: 0, x: Math.round(v.x / G) * G, y: Math.round(v.y / G) * G, z: BANDS[bandOf(v.z)] }; cells.set(key, c); }
      c.m += s * s / 64; c.n++; c.T = Math.max(c.T, v.T); if (v.type === 'fire') c.fire++;
    }
    let k = 0;
    for (const c of cells.values()) {
      if (c.m < 0.5) continue;
      let sp = pool[k];
      if (!sp) sp = pool[k] = layer.add(cubes.sd, { caster: 0 });
      k++;
      sp.visible = true; sp.x = c.x; sp.y = c.y; sp.dz = c.z; sp.step = 4;
      const fire = c.fire > c.n / 2 && c.T > 0.2;
      sp.frame = fire ? cubes.fire(c.T) : cubes.smoke(Math.min(3, Math.floor(c.m)));
      sp.emissive = fire ? 1 / glowDuck(engine.post) : 0;
    }
    for (; k < pool.length; k++) pool[k].visible = false;
  }

  return T;
}

export const TECHS = {
  rejilla: 'Rejilla de cubos', automata: 'Autómata de píxeles', fluido: 'Fluido posterizado', dibujada: 'Animación dibujada en capas',
  cascotes: 'Cascotes del mundo', finas: 'Partículas finas', hilos: 'Hilos y estelas', luz: 'Luz y onda', mezcla: 'Mezcla: cubos + fluido',
};
