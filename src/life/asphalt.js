// AZAHAR life - ASPHALT of the street in fine pixel art (one texel = one world px on the ground): aggregate grain,
// crack networks (water stands in them: glossier), patched repairs with shiny tar seams, worn lane markings and a
// worn yellow kerb line, a manhole cover, gully grates by the kerb, oil stains with a thin-film rainbow.
//
//   makeAsphalt(seed, { w, d, lanes, gutter, covers }) -> SpriteData (ground tile: albedo sRGB, normal.xy grain,
//                                                          normal.B = gloss, normal.A = 255)
//   installGround(engine, info) -> { set(on), stats() }   puts it on the market's road and on the near strip
//
// Row 0 of a ground tile is its FAR edge (larger z). Deterministic.

import { createSpriteData } from '../art/spritedata.js';

function rng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash = (x, y, s) => {
  let h = (Math.imul(x | 0, 0x9E3779B1) ^ Math.imul(y | 0, 0x85EBCA77) ^ Math.imul(s | 0, 0xC2B2AE3D)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297A2D39) >>> 0; h ^= h >>> 15;
  return (h >>> 8) / 16777216;
};
function vnoise(x, y, s, w) {   // periodic in x with period w (the tile repeats)
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const W = Math.max(1, Math.round(w));
  const h = (a, b) => hash(((a % W) + W) % W, b, s);
  return (h(xi, yi) * (1 - u) + h(xi + 1, yi) * u) * (1 - v) + (h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u) * v;
}

/**
 * @param {number} seed
 * @param {{w?: number, d?: number, lanes?: boolean, gutter?: boolean, covers?: boolean, oil?: number}} [o]
 */
export function makeAsphalt(seed, o = {}) {
  const W = o.w || 512, D = o.d || 112;
  const sd = createSpriteData(W, D);
  const R = rng(seed);
  // per-texel fields
  const val = new Float32Array(W * D), tint = new Float32Array(W * D * 3), gloss = new Float32Array(W * D);
  const nx = new Float32Array(W * D), ny = new Float32Array(W * D);
  const kind = new Uint8Array(W * D);   // 0 asphalt, 1 crack, 2 patch, 3 seam, 4 paint, 5 metal, 6 pit, 7 oil
  const idx = (x, y) => (((y % D) + D) % D) * W + (((x % W) + W) % W);

  // ---- base: aggregate in a dark binder, two scales of tone (old worn lanes are lighter)
  const wheel = (y) => (o.lanes ? Math.exp(-((y / D - 0.33) ** 2) / 0.004) + Math.exp(-((y / D - 0.72) ** 2) / 0.004) : 0) * 0.5;
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const big = vnoise(x / 64, y / 24, seed, W / 64) * 0.6 + vnoise(x / 17, y / 9, seed + 1, W / 17) * 0.4;
    const r = hash(x, y, seed + 2);
    let v = 40 + big * 12 + wheel(y) * 10;
    if (r < 0.045) v += 9 + hash(x, y, seed + 3) * 14;        // light stones
    else if (r < 0.16) v -= 10;                                // pits in the binder
    else v += (hash(x, y, seed + 4) - 0.5) * 6;
    val[i] = v;
    tint[i * 3] = 0.94; tint[i * 3 + 1] = 0.97; tint[i * 3 + 2] = 1.06;
    gloss[i] = 0.5 + big * 0.12 + (r < 0.045 ? 0.15 : 0) + wheel(y) * 0.2;
    nx[i] = (hash(x, y, seed + 5) - 0.5) * 0.18; ny[i] = (hash(x, y, seed + 6) - 0.5) * 0.18;
  }

  // ---- patched repairs: smoother, darker, framed by a shiny tar seam
  const nPatch = Math.round(W / 140);
  for (let k = 0; k < nPatch; k++) {
    const pw = 30 + Math.floor(R() * 70), pd = 10 + Math.floor(R() * Math.min(40, D * 0.4));
    const px = Math.floor(R() * W), py = Math.floor(R() * (D - pd));
    for (let y = py; y < py + pd; y++) for (let x = px; x < px + pw; x++) {
      const jag = hash(x, y, seed + 70 + k) < 0.12;
      const edge = y === py || y === py + pd - 1 || x === px || x === px + pw - 1;
      const i = idx(x, y);
      if (edge && !jag) { kind[i] = 3; val[i] = 16; gloss[i] = 0.95; nx[i] = 0; ny[i] = 0; continue; }
      kind[i] = 2;
      val[i] = 31 + vnoise(x / 9, y / 5, seed + 80 + k, 1e9) * 8 + (hash(x, y, seed + 81) < 0.03 ? 8 : 0) + (hash(x, y, seed + 82) - 0.5) * 4;
      gloss[i] = 0.72; nx[i] *= 0.4; ny[i] *= 0.4;
    }
  }

  // ---- cracks: random walks with branches, water stands in them
  const crack = (x, y, dir, len, depth) => {
    for (let s = 0; s < len; s++) {
      const i = idx(Math.round(x), Math.round(y));
      if (kind[i] !== 3) {
        kind[i] = 1; val[i] = 14; gloss[i] = 0.9;
        const j = idx(Math.round(x), Math.round(y) - 1);
        if (kind[j] === 0) { val[j] -= 7; ny[j] = 0.25; }      // the lip of the crack catches the light
      }
      dir += (R() - 0.5) * 0.9;
      x += Math.cos(dir); y += Math.sin(dir) * 0.55;
      if (y < 0 || y >= D) break;
      if (depth < 2 && R() < 0.035) crack(x, y, dir + (R() < 0.5 ? 1 : -1) * (0.6 + R()), len * 0.4, depth + 1);
    }
  };
  for (let k = 0; k < Math.round(W / 90); k++) crack(R() * W, R() * D, R() * Math.PI * 2, 20 + R() * 60, 0);
  // a long crack along the joint of two lanes
  if (o.lanes) crack(0, D * 0.52, 0, W * 0.8, 1);

  // ---- markings (worn): centre dashes, a continuous yellow line by the kerb
  const paint = (x, y, c, wear) => {
    const i = idx(x, y);
    if (kind[i] === 1 || hash(x, y, seed + 90) < wear) return;
    kind[i] = 4; val[i] = c[3]; tint[i * 3] = c[0]; tint[i * 3 + 1] = c[1]; tint[i * 3 + 2] = c[2];
    gloss[i] = 0.55; nx[i] *= 0.3; ny[i] *= 0.3;
  };
  if (o.lanes) {
    const yc = Math.round(D * 0.52);
    for (let x = 0; x < W; x++) {
      if ((x % 64) >= 36) continue;
      const wear = 0.25 + 0.5 * vnoise(x / 11, 0, seed + 91, W / 11);
      for (let y = yc - 1; y <= yc + 1; y++) paint(x, y, [1, 0.98, 0.92, 170], wear);
    }
    for (let x = 0; x < W; x++) {
      const wear = 0.2 + 0.45 * vnoise(x / 15, 3, seed + 92, W / 15);
      for (const y of [3, 4, 7, 8]) paint(x, y, [1.25, 1.0, 0.45, 150], wear);
    }
  }

  // ---- covers: a manhole, gully grates by the kerb
  if (o.covers) {
    const mx = Math.round(W * 0.31), my = Math.round(D * 0.62), mr = 13;
    for (let y = my - mr - 1; y <= my + mr + 1; y++) for (let x = mx - mr - 2; x <= mx + mr + 2; x++) {
      const dy = y - my;                              // one texel = one world px each way: round on the street
      const d = Math.hypot(x - mx, dy);
      const i = idx(x, y);
      if (d > mr + 1.2) continue;
      if (d > mr) { kind[i] = 3; val[i] = 12; gloss[i] = 0.3; continue; }
      kind[i] = 5;
      const ring = Math.abs(d - mr + 2) < 0.8 || Math.abs(d - mr * 0.45) < 0.7;
      const grid = ((Math.floor((x - mx + 30) / 3) + Math.floor((dy + 30) / 3)) & 1) === 0;
      val[i] = ring ? 92 : grid ? 70 : 54;
      tint[i * 3] = 0.95; tint[i * 3 + 1] = 0.95; tint[i * 3 + 2] = 1.02;
      gloss[i] = ring ? 0.9 : 0.8;
      nx[i] = 0; ny[i] = ring ? 0.3 : 0;
    }
  }
  if (o.gutter) {
    for (let g = 0; g < 2; g++) {
      const gx = Math.round(W * (0.12 + g * 0.5)), gy = 10;
      for (let y = gy; y < gy + 6; y++) for (let x = gx; x < gx + 30; x++) {
        const i = idx(x, y);
        const frame = y === gy || y === gy + 5 || x === gx || x === gx + 29;
        const bar = (x - gx) % 3 === 0;
        kind[i] = frame || bar ? 5 : 6;
        val[i] = frame ? 78 : bar ? 64 : 6;
        tint[i * 3] = tint[i * 3 + 1] = tint[i * 3 + 2] = 1;
        gloss[i] = frame || bar ? 0.85 : 0.05;
        nx[i] = 0; ny[i] = 0;
      }
    }
  }

  // ---- oil: thin-film rainbow rings where cars stand
  const nOil = o.oil === undefined ? Math.round(W / 170) : o.oil;
  for (let k = 0; k < nOil; k++) {
    const ox = R() * W, oy = (o.lanes ? D * (0.12 + R() * 0.3) : R() * D), rx = 7 + R() * 12, ry = (7 + R() * 12) * 0.8;
    for (let y = Math.floor(oy - ry - 2); y <= oy + ry + 2; y++) for (let x = Math.floor(ox - rx - 3); x <= ox + rx + 3; x++) {
      const q = Math.hypot((x - ox) / rx, (y - oy) / ry) + (vnoise(x / 4, y / 2, seed + 100 + k, 1e9) - 0.5) * 0.5;
      if (q > 1) continue;
      const i = idx(x, y);
      if (kind[i] === 5 || kind[i] === 6) continue;
      kind[i] = 7;
      // thickness falls off to the rim: hue bands of a thin film (purple, blue, green, gold) on near-black
      const ph = (1 - q) * 3.2 + vnoise(x / 6, y / 3, seed + 110 + k, 1e9) * 0.8;
      const c = [0.5 + 0.5 * Math.cos(6.283 * (ph + 0.0)), 0.5 + 0.5 * Math.cos(6.283 * (ph + 0.33)), 0.5 + 0.5 * Math.cos(6.283 * (ph + 0.67))];
      val[i] = 30 + 26 * (1 - q);
      tint[i * 3] = 0.35 + c[0] * 1.1; tint[i * 3 + 1] = 0.35 + c[1] * 1.1; tint[i * 3 + 2] = 0.35 + c[2] * 1.1;
      gloss[i] = 1.0; nx[i] = 0; ny[i] = 0;
    }
  }

  // ---- write. The engine maps texel row r to the depths z = -r (mod D): row0 = the row of the kerb edge, so that
  // the features drawn from the kerb (y = 0) land where they belong.
  const row0 = o.row0 || 0;
  for (let i = 0; i < W * D; i++) {
    const yy = (i / W) | 0, xx = i - yy * W;
    const o4 = (((yy + row0) % D) * W + xx) * 4, v = val[i];
    sd.albedo[o4] = Math.max(0, Math.min(255, v * tint[i * 3]));
    sd.albedo[o4 + 1] = Math.max(0, Math.min(255, v * tint[i * 3 + 1]));
    sd.albedo[o4 + 2] = Math.max(0, Math.min(255, v * tint[i * 3 + 2]));
    sd.albedo[o4 + 3] = 255;
    sd.normal[o4] = 128 + Math.round(Math.max(-1, Math.min(1, nx[i])) * 127);
    sd.normal[o4 + 1] = 128 + Math.round(Math.max(-1, Math.min(1, ny[i])) * 127);
    sd.normal[o4 + 2] = Math.round(Math.max(0, Math.min(1, gloss[i])) * 255);
    sd.normal[o4 + 3] = 255;
  }
  return sd;
}

/**
 * Put the asphalt on the market's road (the reflective ground at GROUND.road depth) and on the near strip
 * towards the lens. The old tiles are kept and come back with set(false).
 */
export function installGround(engine, info, opts = {}) {
  const scene = engine.scene;
  const swaps = [];
  for (const g of scene.grounds) {
    if (!g.reflective || g.lit === false) continue;
    const depth = g.z1 - g.z0;
    if (Math.abs(g.z1 + 16) < 2 && depth > 60 && depth < 200) {          // the road, up to the kerb
      const D = Math.round(depth);
      const sd = makeAsphalt(31, { w: 512, d: D, lanes: true, gutter: true, covers: true, row0: ((Math.round(-g.z1) % D) + D) % D });
      swaps.push({ g, old: [g.tex, g.tileW, g.tileD], tex: scene._resolveTex(sd), tw: 512, td: D });
    } else if (g.z1 < -100 && g.z0 < -200) {                                 // the strip towards the lens
      const sd = makeAsphalt(57, { w: 256, d: 116, lanes: false, oil: 2 });
      swaps.push({ g, old: [g.tex, g.tileW, g.tileD], tex: scene._resolveTex(sd), tw: 256, td: 116 });
    }
  }
  const set = (on) => {
    for (const s of swaps) {
      if (on) { s.g.tex = s.tex; s.g.tileW = s.tw; s.g.tileD = s.td; } else { [s.g.tex, s.g.tileW, s.g.tileD] = s.old; }
    }
  };
  set(true);
  return { set, stats: () => ({ swapped: swaps.length }) };
}
