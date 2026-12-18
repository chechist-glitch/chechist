// AZAHAR life - ASPHALT of the street in fine pixel art (one texel = one world px on the ground): aggregate grain,
// crack networks (water stands in them: glossier), patched repairs with shiny tar seams, the polished tracks of the
// wheels, tram rails in their concrete bed, worn lane markings, arrows and a zebra crossing, a worn yellow kerb line,
// manhole covers (steam comes out of two), gully grates by the kerb, oil stains with a thin-film rainbow, puddles and
// the wet gutter, litter trodden into the surface (caps, butts, cans, paper, gum).
// The near PAVEMENT (the one on the camera's side): concrete slabs with their joints, worn, cracked and sunk ones, the
// yellow tactile paving along the kerb, the kerb stones, a drain, gum, butts, leaves.
//
//   makeAsphalt(seed, { w, d, lanes, gutter, covers, tracks, rails, crossing, arrows, manholes, litter, puddles })
//   makePavement(seed, { w, d })                     -> SpriteData (ground tile: albedo sRGB, normal.xy grain,
//                                                       normal.B = gloss, normal.A = 255)
//   installGround(engine, info, opts) -> { set(on), stats() }   the road, the near pavement, the steam of the manholes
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
  const tracks = o.tracks || (o.lanes ? [D * 0.33, D * 0.72] : []);
  const wheel = (y) => tracks.reduce((a, t) => a + Math.exp(-((y - t) ** 2) / 40), 0) * 0.5;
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
    gloss[i] = (o.matte ? 0.3 : 0.5) + big * 0.12 + (r < 0.045 ? 0.15 : 0) + wheel(y) * (o.matte ? 0.45 : 0.2);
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
  for (let k = 0; k < Math.round(W / (o.crackEvery || 90)); k++) crack(R() * W, R() * D, R() * Math.PI * 2, 20 + R() * 60, 0);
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
    const yc = o.centre === undefined ? Math.round(D * 0.52) : o.centre;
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

  // ---- long repair strips along a lane (a trench filled again: darker and smoother, shiny tar seams)
  for (const [x0, x1, y0, y1] of o.strips || []) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = idx(x, y);
    if (kind[i] === 5 || kind[i] === 6) continue;
    const edge = y === y0 || y === y1 || x === x0 || x === x1;
    kind[i] = edge ? 3 : 2;
    val[i] = edge ? 14 : 30 + vnoise(x / 13, y / 4, seed + 180, W / 13) * 7 + (hash(x, y, seed + 181) < 0.03 ? 9 : 0);
    gloss[i] = edge ? 0.95 : 0.4; nx[i] *= 0.4; ny[i] *= 0.4;
  }
  // ---- stop lines: a bold white bar across a lane (along the depth), worn by the wheels
  for (const [sx, y0, y1] of o.stops || []) for (let y = y0; y <= y1; y++) for (let x = sx; x < sx + 7; x++) {
    const i = idx(x, y);
    if (kind[i] === 5 || kind[i] === 6 || hash(x, y, seed + 185) < 0.12 + wheel(y) * 0.8) continue;
    kind[i] = 4; val[i] = 188; tint[i * 3] = 1; tint[i * 3 + 1] = 0.99; tint[i * 3 + 2] = 0.95; gloss[i] = 0.5; nx[i] *= 0.3; ny[i] *= 0.3;
  }
  // ---- painted numbers (a speed limit): 3 x 5 digits, each cell 4 px along the road and 3 rows deep (they are seen
  //      edge on: stretched in depth they read)
  const DIG = { 0: '111101101101111', 3: '111001111001111', 5: '111100111001111' };
  for (const [nx0, ny0, str, dir] of o.numbers || []) {
    [...String(str)].forEach((ch, ci) => {
      const g = DIG[ch]; if (!g) return;
      for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) {
        if (g[r * 3 + c] !== '1') continue;
        // read from the driver's seat: the top of the digits towards the far kerb for the lane going right
        const col = dir > 0 ? c : 2 - c, row = dir > 0 ? 4 - r : r;
        for (let dx = 0; dx < 4; dx++) for (let dy = 0; dy < 3; dy++) {
          const x = nx0 + (ci * 4 + col) * 4 * dir + dx, y = ny0 + row * 3 + dy, i = idx(x, y);
          if (kind[i] === 5 || hash(x, y, seed + 190) < 0.18) continue;
          kind[i] = 4; val[i] = 180; tint[i * 3] = 1; tint[i * 3 + 1] = 0.99; tint[i * 3 + 2] = 0.95; gloss[i] = 0.5;
        }
      }
    });
  }

  // ---- tram rails: a steel head polished by the wheels, the groove beside it (water in it), a concrete bed
  for (const ry of o.rails || []) for (let x = 0; x < W; x++) {
    for (let y = ry - 3; y <= ry + 4; y++) {
      const i = idx(x, y);
      if (kind[i] === 5 || kind[i] === 6) continue;
      kind[i] = 3;
      if (y === ry) { val[i] = 118 + hash(x, y, seed + 120) * 20; tint[i * 3] = 0.94; tint[i * 3 + 1] = 0.97; tint[i * 3 + 2] = 1.05; gloss[i] = 0.97; nx[i] = 0; ny[i] = 0.2; }
      else if (y === ry + 1) { val[i] = 9; gloss[i] = 0.95; nx[i] = 0; ny[i] = 0; }
      else if (y === ry - 1) { val[i] = 70; tint[i * 3] = tint[i * 3 + 1] = tint[i * 3 + 2] = 1; gloss[i] = 0.6; ny[i] = -0.2; }
      else { val[i] = 50 + vnoise(x / 7, y, seed + 121, W / 7) * 10; tint[i * 3] = tint[i * 3 + 1] = 1; tint[i * 3 + 2] = 1.02; gloss[i] = 0.32; }
    }
    if (x % 24 === 0) for (let y = ry - 3; y <= ry + 4; y++) { const i = idx(x, y); if (kind[i] === 3 && y !== ry && y !== ry + 1) val[i] -= 12; }   // the joints of the bed
  }

  // ---- the zebra crossing: bars along the road, worn where the wheels run
  if (o.crossing) {
    const [cx0, cx1] = o.crossing;
    for (let b = 0; b < D; b += 30) for (let y = b + 6; y < Math.min(D - 2, b + 20); y++) for (let x = cx0; x < cx1; x++) {
      const i = idx(x, y);
      if (kind[i] === 1 || kind[i] === 3 || kind[i] === 5 || kind[i] === 6) continue;
      if (hash(x, y, seed + 130) < 0.16 + wheel(y) * 0.9 + vnoise(x / 9, y / 4, seed + 131, W / 9) * 0.2) continue;
      kind[i] = 4; val[i] = 182; tint[i * 3] = 1; tint[i * 3 + 1] = 0.99; tint[i * 3 + 2] = 0.95; gloss[i] = 0.5; nx[i] *= 0.3; ny[i] *= 0.3;
    }
  }
  // ---- lane arrows along the road
  for (const [ax, ay, dir] of o.arrows || []) {
    const len = 46;
    const ink = (x, y, salt) => {
      const i = idx(x, y);
      if (kind[i] === 1 || kind[i] === 3 || hash(x, y, seed + salt) < 0.22) return;
      kind[i] = 4; val[i] = 176; tint[i * 3] = 1; tint[i * 3 + 1] = 0.99; tint[i * 3 + 2] = 0.95; gloss[i] = 0.5;
    };
    for (let k = 0; k < len - 14; k++) for (let w = -1; w <= 1; w++) ink(ax + dir * k, ay + w, 140);
    for (let k = 0; k < 14; k++) for (let w = -Math.round((14 - k) * 0.6); w <= Math.round((14 - k) * 0.6); w++) ink(ax + dir * (len - 14 + k), ay + w, 141);
  }
  // ---- more manhole covers (round on the street: one texel = one world px each way), cast with a pattern
  for (const [mx, my, mr] of o.manholes || []) {
    const r0 = mr || 12;
    for (let y = my - r0 - 2; y <= my + r0 + 2; y++) for (let x = mx - r0 - 2; x <= mx + r0 + 2; x++) {
      const d = Math.hypot(x - mx, y - my), i = idx(x, y);
      if (d > r0 + 1.2) continue;
      if (d > r0) { kind[i] = 3; val[i] = 12; gloss[i] = 0.3; continue; }
      kind[i] = 5;
      const ring = Math.abs(d - r0 + 2) < 0.8, petal = Math.abs(Math.sin(Math.atan2(y - my, x - mx) * 4 + d * 0.5)) < 0.3;
      val[i] = ring ? 96 : petal ? 78 : 52 + hash(x, y, seed + 150) * 8;
      tint[i * 3] = 0.98; tint[i * 3 + 1] = 0.95; tint[i * 3 + 2] = 0.94;
      gloss[i] = ring || petal ? 0.92 : 0.7; nx[i] = 0; ny[i] = ring ? 0.3 : 0;
    }
  }
  // ---- puddles (still water: a mirror, dark) and the wet gutter along the kerb
  const pud = (px, py, rx, ry, k) => {
    for (let y = Math.floor(py - ry - 3); y <= py + ry + 3; y++) for (let x = Math.floor(px - rx - 4); x <= px + rx + 4; x++) {
      const q = Math.hypot((x - px) / rx, (y - py) / ry) + (vnoise(x / 6, y / 3, seed + 160 + k, 1e9) - 0.5) * 0.7;
      if (q > 1) continue;
      const i = idx(x, y);
      if (kind[i] === 5 || kind[i] === 6) continue;
      val[i] = val[i] * (q > 0.85 ? 0.8 : 0.55); gloss[i] = q > 0.85 ? 0.9 : 1.0; nx[i] = 0; ny[i] = 0;
    }
  };
  for (let k = 0; k < (o.puddles || 0); k++) pud(R() * W, 6 + R() * (D - 12), 10 + R() * 26, 3 + R() * 7, k);
  if (o.gutter) for (let x = 0; x < W; x++) for (let y = 0; y < 3 + Math.round(vnoise(x / 30, 0, seed + 170, W / 30) * 4); y++) { const i = idx(x, y); if (kind[i] !== 5 && kind[i] !== 6) { val[i] *= 0.7; gloss[i] = Math.max(gloss[i], 0.94); nx[i] = 0; ny[i] = 0; } }
  // ---- litter trodden into the surface
  for (let k = 0; k < (o.litter || 0); k++) {
    const x = Math.floor(R() * W), y = Math.floor(R() * D), t = R();
    const dot = (dx, dy, c, g = 0.4) => { const i = idx(x + dx, y + dy); if (kind[i] === 5 || kind[i] === 6) return; val[i] = c[3]; tint[i * 3] = c[0]; tint[i * 3 + 1] = c[1]; tint[i * 3 + 2] = c[2]; gloss[i] = g; };
    if (t < 0.25) { dot(0, 0, [1, 0.98, 0.92, 150]); dot(1, 0, [1.3, 0.8, 0.5, 110]); }                     // a butt
    else if (t < 0.4) { const c = R() < 0.5 ? [1.4, 0.5, 0.4, 120] : [0.6, 0.8, 1.4, 110]; dot(0, 0, c, 0.7); dot(1, 0, c, 0.7); }   // a cap
    else if (t < 0.5) { for (let dx = 0; dx < 4; dx++) dot(dx, 0, [1, 1, 1.05, dx === 1 ? 170 : 120], 0.85); dot(1, 1, [1.2, 0.5, 0.5, 90], 0.7); }   // a flattened can
    else if (t < 0.7) { for (let dx = 0; dx < 3; dx++) for (let dy = 0; dy < 2; dy++) dot(dx, dy, [1, 0.97, 0.88, 120 + (dx + dy) * 6], 0.2); }   // paper
    else { dot(0, 0, [0.9, 0.9, 0.95, 22], 0.6); dot(1, 0, [0.9, 0.9, 0.95, 26], 0.6); }                   // gum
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
 * The near pavement: square slabs of concrete (32 px, a metre) in rows from the kerb, each its own tone, some worn,
 * cracked or sunk (water stands in them); the kerb stones; the yellow tactile paving along the kerb; a drain; gum,
 * butts and leaves. Row 0 is the kerb (the road side).
 * @param {number} seed @param {{w?: number, d?: number, row0?: number}} [o]
 */
export function makePavement(seed, o = {}) {
  const W = o.w || 512, D = o.d || 232;
  const sd = createSpriteData(W, D);
  const R = rng(seed);
  const val = new Float32Array(W * D), tint = new Float32Array(W * D * 3).fill(1), gloss = new Float32Array(W * D);
  const nx = new Float32Array(W * D), ny = new Float32Array(W * D);
  const S = 32, K = 6, T = 12;                 // slab, kerb stones, tactile strip (from the kerb)
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const r = hash(x, y, seed + 2);
    if (y < K) {                               // the kerb: granite blocks, the edge worn bright
      const blk = Math.floor(x / 48);
      val[i] = 78 + hash(blk, 0, seed + 3) * 14 + (r - 0.5) * 14 + (y === 0 ? 18 : 0) - (x % 48 === 0 ? 30 : 0);
      tint[i * 3 + 2] = 1.04; gloss[i] = 0.3; nx[i] = (r - 0.5) * 0.2; ny[i] = y === 0 ? 0.4 : 0;
      continue;
    }
    if (y < K + T) {                           // tactile paving: yellow tiles with raised bars (go) or dots (stop)
      const tx = x % 30, ty = y - K, tile = Math.floor(x / 30);
      const dots = hash(tile, 1, seed + 4) < 0.25;
      const bump = dots ? ((tx % 6) >= 2 && (tx % 6) <= 3 && (ty % 4) >= 1 && (ty % 4) <= 2) : ((tx % 7) >= 2 && (tx % 7) <= 4 && ty >= 2 && ty <= T - 3);
      const worn = vnoise(x / 20, y / 6, seed + 5, W / 20);
      val[i] = (bump ? 150 : 118) * (0.8 + worn * 0.25) - (tx === 0 || ty === 0 ? 40 : 0);
      tint[i * 3] = 1.25; tint[i * 3 + 1] = 1.0; tint[i * 3 + 2] = 0.38;
      gloss[i] = bump ? 0.5 : 0.35; ny[i] = bump ? 0.35 : 0;
      continue;
    }
    const sy = y - K - T, slabX = Math.floor(x / S), slabY = Math.floor(sy / S);
    const joint = x % S === 0 || sy % S === 0;
    const sh = hash(slabX, slabY, seed + 6);
    let v = 70 + sh * 16 + (r - 0.5) * 10 + vnoise(x / 11, y / 7, seed + 7, W / 11) * 8;
    if (r < 0.04) v += 14;
    if (joint) { v = 26; gloss[i] = 0.7; } else gloss[i] = 0.22 + sh * 0.08;
    if (hash(slabX, slabY, seed + 8) < 0.12) { v *= 0.8; gloss[i] = 0.85; }            // a sunk slab: water stands in it
    val[i] = v;
    tint[i * 3] = 0.98; tint[i * 3 + 1] = 0.98; tint[i * 3 + 2] = 1.02;
    nx[i] = (hash(x, y, seed + 9) - 0.5) * 0.16; ny[i] = (hash(x, y, seed + 10) - 0.5) * 0.16;
  }
  // cracks across a few slabs
  for (let k = 0; k < W / 60; k++) {
    let x = R() * W, y = K + T + R() * (D - K - T), dir = R() * Math.PI * 2;
    for (let s2 = 0; s2 < 18 + R() * 30; s2++) {
      const yy = Math.round(y), i = ((yy % D + D) % D) * W + ((Math.round(x) % W) + W) % W;
      if (yy > K + T && yy < D) { val[i] = 18; gloss[i] = 0.8; }
      dir += (R() - 0.5) * 0.8; x += Math.cos(dir); y += Math.sin(dir) * 0.6;
    }
  }
  // a drain in the slabs, gum, butts, leaves
  const dot = (x, y, c, g) => { x = ((x % W) + W) % W; if (y < K + T || y >= D) return; const i = y * W + x; val[i] = c[3]; tint[i * 3] = c[0]; tint[i * 3 + 1] = c[1]; tint[i * 3 + 2] = c[2]; gloss[i] = g; nx[i] = 0; ny[i] = 0; };
  for (let gx = 0; gx < W; gx += 256) { const x0 = gx + 90, y0 = K + T + 40; for (let y = y0; y < y0 + 10; y++) for (let x = x0; x < x0 + 26; x++) dot(x, y, [1, 1, 1.02, (x - x0) % 3 === 0 || y === y0 || y === y0 + 9 ? 84 : 10], 0.85); }
  for (let k = 0; k < W * D / 260; k++) {
    const x = Math.floor(R() * W), y = Math.floor(R() * D), t = R();
    if (t < 0.45) dot(x, y, [0.9, 0.9, 0.95, 30 + R() * 14], 0.55);                      // gum
    else if (t < 0.7) { dot(x, y, [1, 0.98, 0.92, 150], 0.3); dot(x + 1, y, [1.3, 0.8, 0.5, 110], 0.3); }   // a butt
    else { const c = R() < 0.5 ? [1.2, 0.8, 0.4, 90] : [0.9, 1.1, 0.5, 70]; dot(x, y, c, 0.4); dot(x + 1, y, c, 0.4); dot(x, y + 1, c, 0.4); }   // a leaf
  }
  const row0 = o.row0 || 0;
  for (let i = 0; i < W * D; i++) {
    const yy = (i / W) | 0, xx = i - yy * W;
    const o4 = (((yy + row0) % D) * W + xx) * 4, v = val[i];
    for (let q = 0; q < 3; q++) sd.albedo[o4 + q] = Math.max(0, Math.min(255, v * tint[i * 3 + q]));
    sd.albedo[o4 + 3] = 255;
    sd.normal[o4] = 128 + Math.round(Math.max(-1, Math.min(1, nx[i])) * 127);
    sd.normal[o4 + 1] = 128 + Math.round(Math.max(-1, Math.min(1, ny[i])) * 127);
    sd.normal[o4 + 2] = Math.round(Math.max(0, Math.min(1, gloss[i])) * 255);
    sd.normal[o4 + 3] = 255;
  }
  return sd;
}

/**
 * Put the asphalt on the market's road (the reflective ground at GROUND.road depth) and the slabs on the near
 * pavement towards the lens; steam out of two manholes (opts.steam: false leaves it out). The old tiles are kept
 * and come back with set(false).
 */
export function installGround(engine, info, opts = {}) {
  const scene = engine.scene;
  const swaps = [], plumes = [];
  // the road: one tile of 2048 (the street repeats it about once); rows from the kerb (y = -z - 16): lane R at z -72
  // has its wheels at z -58 / -90, lane L (-104) at -90 / -122
  const RW = 2048, MAN = [[340, 44, 12], [1180, 80, 12], [1760, 40, 11]];
  for (const g of scene.grounds) {
    if (!g.reflective || g.lit === false) continue;
    const depth = g.z1 - g.z0;
    if (Math.abs(g.z1 + 16) < 2 && depth > 60 && depth < 200) {          // the road, up to the kerb
      const D = Math.round(depth);
      const sd = makeAsphalt(31, { w: RW, d: D, lanes: true, gutter: true, covers: true, row0: ((Math.round(-g.z1) % D) + D) % D,
        tracks: [42, 74, 106], rails: [24, 58], crossing: [600, 740], arrows: [[1300, 62, 1], [1560, 92, -1]], manholes: MAN,
        litter: 520, puddles: 14, crackEvery: 60, matte: true, centre: 72, stops: [[586, 2, 70], [748, 74, 110]],
        numbers: [[980, 47, '30', 1], [1870, 79, '30', -1]], strips: [[880, 1460, 31, 44], [1900, 2040, 86, 98]] });
      // the painted puddles are the mirrors now: the plane's own (procedural) puddles and its tint come down
      swaps.push({ g, old: [g.tex, g.tileW, g.tileD, g.puddles, g.tint], tex: scene._resolveTex(sd), tw: RW, td: D, puddles: Math.min(g.puddles, 0.3), tint: [1, 1, 1.04] });
      if (opts.steam !== false) for (const [mx, my] of MAN.slice(0, 2)) for (let X = mx; X < 2600; X += RW) {
        plumes.push(scene.addPlume({ x: X, y: g.y, z: -16 - my, h: 110, w: 16, spread: 2.4, wind: 0.5, rise: 13, density: 0.16, kind: 'steam', color: [0.8, 0.84, 0.9], sheets: 1, soft: 1 }));
      }
    } else if (g.z1 < -100 && g.z0 < -200) {                                 // the near pavement towards the lens
      const D = Math.round(g.z1 - g.z0);
      const sd = makePavement(57, { w: 512, d: D, row0: ((Math.round(-g.z1) % D) + D) % D });
      swaps.push({ g, old: [g.tex, g.tileW, g.tileD, g.puddles, g.tint], tex: scene._resolveTex(sd), tw: 512, td: D, puddles: Math.min(g.puddles, 0.3), tint: [0.85, 0.85, 0.9] });
    }
  }
  const set = (on) => {
    for (const s of swaps) {
      if (on) { s.g.tex = s.tex; s.g.tileW = s.tw; s.g.tileD = s.td; s.g.puddles = s.puddles; s.g.tint = s.tint; } else { [s.g.tex, s.g.tileW, s.g.tileD, s.g.puddles, s.g.tint] = s.old; }
    }
    for (const p of plumes) p.enabled = on;
  };
  set(true);
  return { set, stats: () => ({ swapped: swaps.length, vents: plumes.length }) };
}
