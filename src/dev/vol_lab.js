// AZAHAR dev - the VOLUME LAB: a neutral tech-demo scene for PIXEL VOLUMES. No game-world design here: clean test
// objects in a tidy night setting on wet ground, a few coloured lights.
//
// Everything is painted by the small helpers below straight into SpriteData buffers, following the ART RULES of
// flat-layer volumes - read it as a cookbook:
//   - think in LAYERS like cut paper: every construction element sits on a flat level with an INTEGER height in
//     texels (glass 0, wall 4, frame 6, sill 8, cornice 10 ...). put() / box() take that level; done() turns the
//     levels into the height channel. The engine slices the sprite into one flat layer per level.
//   - round things are stacks of shrinking flat shapes, each with its own tone and its own pixels;
//   - surface texture (bricks, planks, leaves) is COLOUR only, never height;
//   - light is painted the pixel-art way by done(): 1 px highlight on the top / left rim of every level, 1 px
//     shade on the bottom / right rim. The engine adds real light, contact shadows and parallax on top;
//   - whatever stands off by more than a dozen texels is a separate part with its own dz (balcony, railing,
//     awning, sign on rods, foliage clumps). A part that touches a surface raised q texels sits at dz = -q / p(z).

import { createSpriteData, setRelief } from '../art/spritedata.js';
import { CAM_D } from '../constants.js';

// ------------------------------------------------------------------------------------------ tiny painter

const P = (z) => CAM_D / (CAM_D + z);
const hash = (x, y, s = 0) => {
  let h = (Math.imul(x | 0, 0x9E3779B1) ^ Math.imul(y | 0, 0x85EBCA77) ^ Math.imul(s | 0, 0xC2B2AE3D)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297A2D39) >>> 0; h ^= h >>> 15;
  return (h >>> 8) / 16777216;
};
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** A sprite under construction: SpriteData + the level of every texel (-1 = transparent) + "leave my colour alone" flags. */
function mk(w, h) { return { w, h, sd: createSpriteData(w, h), L: new Int16Array(w * h).fill(-1), raw: new Uint8Array(w * h) }; }
/** One texel: colour (sRGB 0..255), integer level (texels towards the camera), gloss 0..255. */
function put(c, x, y, col, lvl = 0, gloss = 40) {
  x |= 0; y |= 0;
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const i = (y * c.w + x) * 4, a = c.sd.albedo;
  a[i] = col[0]; a[i + 1] = col[1]; a[i + 2] = col[2]; a[i + 3] = 255;
  c.sd.emissive[i] = c.sd.emissive[i + 1] = c.sd.emissive[i + 2] = 0;
  c.sd.normal[i + 2] = gloss;
  c.L[y * c.w + x] = lvl;
  c.raw[y * c.w + x] = 0;
}
/** Filled rectangle (top-left origin), optional tone jitter per texel (jit = relative amplitude). */
function box(c, x, y, w, h, col, lvl = 0, gloss = 40, jit = 0, seed = 0) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    put(c, xx, yy, jit ? mul(col, 1 + (hash(xx, yy, seed) - 0.5) * jit) : col, lvl, gloss);
  }
}
/** Remove texels again (see-through holes). */
function cut(c, x, y, w, h) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    if (xx < 0 || yy < 0 || xx >= c.w || yy >= c.h) continue;
    const i = (yy * c.w + xx) * 4;
    c.sd.albedo[i] = c.sd.albedo[i + 1] = c.sd.albedo[i + 2] = c.sd.albedo[i + 3] = 0;
    c.L[yy * c.w + xx] = -1;
  }
}
/** Emissive colour of an opaque texel; glowing texels keep their painted colour (no rim shading). */
function glow(c, x, y, col) {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h || c.L[y * c.w + x] < 0) return;
  const i = (y * c.w + x) * 4, e = c.sd.emissive;
  e[i] = col[0]; e[i + 1] = col[1]; e[i + 2] = col[2];
  c.raw[y * c.w + x] = 1;
}
/**
 * Finish a sprite: pixel-art rim light (top / left rims of every level lighter, bottom / right rims darker),
 * normals from the integer levels (flat on plateaus, tilted only on level edges) and the height channel.
 * @param {Object} c  from mk()
 * @param {{ax?:number, ay?:number, rim?:number, flat?:boolean}} [o]  anchor (texels from the left / bottom),
 *        rim = strength of the painted rim light (default 1, 0 = none), flat = no heights (a plain card)
 */
function done(c, o = {}) {
  const { w, h, sd, L } = c, a = sd.albedo, n = sd.normal, rim = o.rim === undefined ? 1 : o.rim;
  const lv = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : L[y * w + x]);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const l = L[y * w + x], i = (y * w + x) * 4;
    if (l < 0) continue;
    const up = lv(x, y - 1), dn = lv(x, y + 1), lf = lv(x - 1, y), rt = lv(x + 1, y);
    if (rim > 0 && !c.raw[y * w + x]) {
      let k = 1;
      if (up < l || lf < l) k = 1 + 0.2 * rim * (up < l && lf < l ? 1.4 : 1);
      else if (dn < l || rt < l) k = 1 - 0.22 * rim;
      if (k !== 1) { a[i] *= k; a[i + 1] *= k; a[i + 2] *= k; }
    }
    // level edges tilt the normal away from the higher side; silhouettes stay flat
    const gx = (rt < 0 ? l : rt) - (lf < 0 ? l : lf), gy = (up < 0 ? l : up) - (dn < 0 ? l : dn);
    let nx = -gx * 0.3, ny = -gy * 0.3;
    const g = Math.hypot(nx, ny);
    if (g > 1.1) { nx *= 1.1 / g; ny *= 1.1 / g; }
    const len = Math.sqrt(nx * nx + ny * ny + 1);
    n[i] = nx / len * 127 + 128; n[i + 1] = ny / len * 127 + 128;
    out[y * w + x] = l;
  }
  if (!o.flat) setRelief(sd, out);
  sd.frames = [{ x: 0, y: 0, w, h, ax: o.ax || 0, ay: o.ay || 0 }];
  return sd;
}

// -------------------------------------------------------------------------------------------- round things

/**
 * Profile of a round thing as n flat steps. Step i is d[i + 1] - d[i] texels thick, its back plane lies d[i]
 * texels in front of the middle plane and it reaches r[i] from the axis. The steps follow the circle at EQUAL
 * ANGLES, not at equal depths: wide thick discs at the back, quickly shrinking thinner ones towards the camera
 * and a small cap in front. That is what makes a stack of flat discs read as a ball (equal depths, or radii
 * taken at the back of every disc, give a barrel).
 * @param {number} R  radius, texels   @param {number} n  number of steps
 */
function dome(R, n) {
  const d = [], r = [], a = Math.PI / 2 / n;
  for (let i = 0; i <= n; i++) d.push(Math.round(R * Math.sin(i * a)));
  for (let i = 0; i < n; i++) r.push(i ? R * Math.cos((i + 0.5) * a) : R);
  return { d, r, n };
}
/** Step of a dome profile that a point `rho` from the axis lies on (-1 = outside). */
function stepAt(pf, rho) { let i = -1; while (i + 1 < pf.n && rho <= pf.r[i + 1]) i++; return i; }
/** n colours from a (back) to b (front). */
const ramp = (a, b, n) => Array.from({ length: n }, (_, i) => mixc(a, b, n > 1 ? i / (n - 1) : 1));

/**
 * The pixels of disc i of a ball (dx, dy from its centre, r = its radius): three flat tones - a light crescent
 * towards the top-left, a shade crescent towards the bottom-right - and a faint pattern of its own.
 */
function discTone(i, x, y, dx, dy, r) {
  const o = r * 0.2, di = (x + y) & 1;
  const hl = Math.hypot(dx - o, dy - o) / r, sh = Math.hypot(dx + o, dy + o) / r;   // crescents hugging the rim
  if (r < 6) return hl > 0.95 ? 1.1 : (sh > 0.95 ? 0.84 : 1);
  if (hl > 0.97) return 1.13;
  if (hl > 0.9) return di ? 1.13 : 1;                           // one dithered step between two tones
  if (sh > 0.97) return 0.8;
  if (sh > 0.9) return di ? 0.8 : 1;
  return i % 3 === 1 && x % 4 === 1 && y % 4 === 1 ? 1.1 : 1;   // every third disc is dotted
}

/**
 * Ball as ONE sprite: a dome height map of n flat discs (see dome). Every disc has its own tone (c0 at the back
 * to c1 in front) and its own pixels; the cap carries a glint.
 * @param {number} d  diameter, texels  @param {number[]} c0  @param {number[]} c1  @param {number} n  discs
 * @param {{glow?: number[], segs?: number, centre?: boolean}} [o]  glow = emissive colour (a lamp globe),
 *        segs = painted sectors (they show a rolling ball turning), centre = anchor in the middle, not at the foot
 */
function makeBall(d, c0, c1, n, o = {}) {
  const c = mk(d, d), R = d / 2, pf = dome(R, n), cols = ramp(c0, c1, n);
  for (let y = 0; y < d; y++) for (let x = 0; x < d; x++) {
    const dx = x + 0.5 - R, dy = y + 0.5 - R, i = stepAt(pf, Math.hypot(dx, dy));
    if (i < 0) continue;
    const dark = o.segs ? Math.floor((Math.atan2(dy, dx) + Math.PI) * o.segs / Math.PI) & 1 : 0;
    put(c, x, y, mul(cols[i], dark ? 0.5 : (o.glow ? 1 : discTone(i, x, y, dx, dy, pf.r[i]))), pf.d[i + 1], 130);
    if (o.glow && !dark) glow(c, x, y, mul(o.glow, 0.4 + 0.6 * (i + 1) / n));
  }
  return done(c, { ax: R, ay: o.centre ? R : 0, rim: o.glow ? 0 : 1 });
}

/**
 * The owner's example: the same ball built as a STACK of n separate thick discs. Every disc is a sprite of its
 * own - one plateau as thick as its step of the dome - with its own tone and pixels; disc i sits q texels in
 * front of the ball's middle plane (sprite.dz = -q / p). All discs share one centre: anchor = disc centre.
 * @returns {{sd: Object, q: number}[]}
 */
function makeDiscBall(d, c0, c1, n) {
  const R = d / 2, pf = dome(R, n), cols = ramp(c0, c1, n), out = [];
  for (let i = 0; i < n; i++) {
    const r = pf.r[i], h = Math.ceil(r), c = mk(h * 2, h * 2), th = pf.d[i + 1] - pf.d[i];
    for (let y = 0; y < h * 2; y++) for (let x = 0; x < h * 2; x++) {
      const dx = x + 0.5 - h, dy = y + 0.5 - h;
      if (Math.hypot(dx, dy) <= r) put(c, x, y, mul(cols[i], discTone(i, x, y, dx, dy, r)), th, 130);
    }
    out.push({ sd: done(c, { ax: h, ay: h }), q: pf.d[i] });
  }
  return out;
}

/**
 * Paint rows y .. y + h - 1 as the front of an upright cylinder of radius R around x = cx: n flat strips a side
 * at the levels of dome(R, n) (+ lift), lighter towards the front and on the left. paint(x, y) may scale the tone.
 */
function shaft(c, cx, y, h, R, n, col, gloss = 90, lift = 0, paint = null) {
  const pf = dome(R, n);
  for (let yy = y; yy < y + h; yy++) for (let x = Math.floor(cx - R); x < Math.ceil(cx + R); x++) {
    const dx = x + 0.5 - cx, i = stepAt(pf, Math.abs(dx));
    if (i < 0) continue;
    const k = (0.62 + 0.38 * (i + 1) / n) * (i < n - 1 ? (dx < 0 ? 1.06 : 0.9) : 1) * (paint ? paint(x, yy) : 1);
    put(c, x, yy, mul(col, k), lift + pf.d[i + 1], gloss);
  }
}

/** Round column seen from the front: a shaft of flat strips, a base and a capital standing 2 proud of it. */
function makeColumn(w, h, base) {
  const c = mk(w, h), cx = w / 2, R = cx - 2, t = Math.round(R) + 2;
  shaft(c, cx, 0, h, R, 4, base, 90, 0, (x, y) => (y % 25 === 12 ? 0.8 : 1));       // drum joints: colour only
  box(c, 0, h - 7, w, 7, mul(base, 0.84), t, 70, 0.08, 3); box(c, 1, h - 10, w - 2, 3, mul(base, 0.94), t - 1, 70);
  box(c, 0, 0, w, 5, base, t, 70, 0.08, 4); box(c, 1, 5, w - 2, 3, mul(base, 0.86), t - 1, 70);
  return done(c, { ax: cx, ay: 0 });
}

/** A box: one plateau `depth` texels above its back plane, with a recessed panel and a boss on it. */
function makeCube(s, depth, base) {
  const c = mk(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const e = Math.min(x, y, s - 1 - x, s - 1 - y);
    if (e < 3) put(c, x, y, mul(base, 0.95), depth, 70);
    else put(c, x, y, mul(base, (((x - 3) >> 2) & 1 ? 0.74 : 0.8) + (hash(x >> 2, y, 5) - 0.5) * 0.05), depth - 2, 60);
  }
  const m = s >> 1;
  for (let y = -3; y < 3; y++) for (let x = -3; x < 3; x++) if (Math.abs(x + 0.5) + Math.abs(y + 0.5) < 3.6) put(c, m + x, m + y, [226, 220, 196], depth + 1, 170);
  return done(c, { ax: m, ay: 0 });
}

/** Stepped pyramid seen from the front: the lowest terrace is the nearest one, every terrace above is set back. */
function makePyramid(half, stepW, stepH, rise, base) {
  const levels = Math.floor(half / stepW), c = mk(half * 2, levels * stepH);
  for (let l = 0; l < levels; l++) {
    const a = half - l * stepW, y0 = c.h - (l + 1) * stepH;
    for (let y = y0; y < y0 + stepH; y++) for (let x = half - a; x < half + a; x++) {
      const joint = (y - y0) % 4 === 3 || (x + ((y - y0) >> 2) * 4 + l * 3) % 8 === 0;       // masonry: colour only
      put(c, x, y, mul(base, (joint ? 0.76 : 0.96 + (hash(x >> 3, y >> 2, 9 + l) - 0.5) * 0.1) * (0.8 + 0.2 * l / levels)), (levels - l) * rise, 50);
    }
  }
  return done(c, { ax: half, ay: 0 });
}

/** Torus: a ring whose round cross-section is three nested flat rings, with a see-through hole. */
function makeTorus(R, rt, base) {
  const s = Math.ceil((R + rt) * 2), c = mk(s, s), m = s / 2, pf = dome(rt, 3);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = x + 0.5 - m, dy = y + 0.5 - m, i = stepAt(pf, Math.abs(Math.hypot(dx, dy) - R));
    if (i < 0) continue;
    const seg = Math.floor((Math.atan2(dy, dx) + Math.PI) * 6 / Math.PI) & 1;       // painted segments: colour only
    put(c, x, y, mul(base, 0.6 + 0.14 * (i + 1) - seg * 0.08), pf.d[i + 1], 150);
  }
  return done(c, { ax: m, ay: 0 });
}

// --------------------------------------------------------------------------------------------- buildings

const FONT = {
  A: '01110100011000111111100011000110001', E: '11111100001000011110100001000011111', L: '10000100001000010000100001000011111',
  N: '10001110011010110011100011000110001', R: '11110100011000111110101001001010001', T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110',
};
const STONE = [126, 126, 136], PALE = [182, 176, 164], CREAM = [212, 202, 180], GLASS = [16, 22, 36], IRON = [44, 48, 58];

/** Parts mounted in front of a facade. All return SpriteData with the origin at the bottom-left. */
function makeRailing(w, h, col) {                   // bars with see-through gaps, 1 texel thick
  const c = mk(w, h);
  box(c, 0, 0, w, 2, col, 1, 140); box(c, 0, h - 1, w, 1, col, 1, 140);
  for (let x = 0; x < w; x += 4) box(c, x, 2, 1, h - 3, mul(col, 0.9), 1, 140);
  box(c, 0, 0, 2, h, col, 2, 140); box(c, w - 2, 0, 2, h, col, 2, 140); box(c, (w >> 1) - 1, 0, 2, h, col, 2, 140);
  return done(c);
}
function makeBalconyFloor(w, depth, col) {          // a slab standing `depth` texels off the wall, two corbels under it
  const c = mk(w, 10);
  box(c, 0, 0, w, 5, col, depth, 60, 0.08, 2);
  for (let x = 8; x < w - 8; x += 5) put(c, x, 2, mul(col, 0.82), depth, 60);
  for (const x of [10, w - 16]) { box(c, x, 5, 6, 3, mul(col, 0.8), depth - 4, 60); box(c, x + 1, 8, 4, 2, mul(col, 0.7), depth - 8, 60); }
  return done(c);
}
function makeAwning(w, a, b) {                      // a canopy as 4 terraces: every band stands further off than the one above
  const c = mk(w, 18);
  for (let y = 0; y < 18; y++) for (let x = 0; x < w; x++) {
    const band = y < 4 ? 0 : (y < 9 ? 1 : (y < 14 ? 2 : 3));
    if (band === 3 && y >= 16 && (x % 8) >= 4) continue;                          // scalloped valance
    put(c, x, y, mul((x >> 3) & 1 ? a : b, 0.86 + band * 0.05), 3 + band * 3, 35);
  }
  return done(c);
}
function makeAC(col) {                              // a box 9 off the wall, fan recessed 2, louvres painted
  const c = mk(26, 16);
  box(c, 0, 0, 26, 16, col, 9, 110, 0.04, 4);
  for (let y = 3; y < 13; y += 2) box(c, 15, y, 9, 1, mul(col, 0.55), 9, 60);
  for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d < 5.5) put(c, x, y, d < 1.5 ? mul(col, 0.9) : (((Math.atan2(y - 7.5, x - 7.5) * 3 / Math.PI + 6) | 0) & 1 ? [40, 44, 52] : [26, 28, 36]), d < 1.5 ? 8 : 7, 90);
  }
  return done(c);
}
function makeSign(text, plate, ink, lit) {          // a board 2 thick with raised glowing letters
  const w = text.length * 6 + 7, c = mk(w, 13);
  box(c, 0, 0, w, 13, plate, 2, 90); box(c, 1, 1, w - 2, 11, mul(plate, 0.62), 1, 70);
  text.split('').forEach((ch, k) => {
    for (let j = 0; j < 7; j++) for (let i = 0; i < 5; i++) if (FONT[ch][j * 5 + i] === '1') { put(c, 4 + k * 6 + i, 3 + j, ink, 3, 160); glow(c, 4 + k * 6 + i, 3 + j, lit); }
  });
  return done(c);
}
function makeRod(len, col) { const c = mk(2, 2); box(c, 0, 0, 2, 2, col, len, 140); return done(c, { rim: 0 }); }
function makePipe(h, col) {                         // drainpipe: a 3 px strip at level 3 between two 1 px strips at level 2
  const c = mk(7, h);
  for (let y = 0; y < h; y++) {
    const br = y % 46 === 20 || y % 46 === 21;
    if (br) box(c, 0, y, 7, 1, mul(col, 0.7), 4, 150);
    else { put(c, 1, y, mul(col, 0.8), 2, 160); box(c, 2, y, 3, 1, col, 3, 170); put(c, 5, y, mul(col, 0.7), 2, 160); }
  }
  return done(c, { rim: 0.5 });
}

/** A window painted into a facade (v = px above the facade's bottom): glass 0, frame 6, bars 5, sill 8, lintel 6. */
function paintWindow(c, H, x, v, w, h, lit, sill) {
  const R = (xx, vv, ww, hh, col, lvl, gloss) => box(c, xx, H - vv - hh, ww, hh, col, lvl, gloss);
  R(x - 3, v - 3, w + 6, h + 6, CREAM, 6, 70);
  R(x, v, w, h, GLASS, 0, 235);
  const tv = v + Math.round(h * 0.62);
  if (lit) for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const fold = (xx % 6 === 0) ? 0.62 : (xx % 6 === 1 ? 0.86 : 1);                // curtain folds: colour only
    put(c, x + xx, H - v - h + yy, mul(lit, 0.9 * fold), 0, 60); glow(c, x + xx, H - v - h + yy, mul(lit, 0.5 * fold));
  }
  R(x + (w >> 1) - 1, v, 2, h, CREAM, 5, 70); R(x, tv, w, 2, CREAM, 5, 70);
  if (sill) R(x - 5, v - 6, w + 10, 3, PALE, 8, 60);
  R(x - 4, v + h + 3, w + 8, 3, PALE, 7, 50);
}

/**
 * Building A (300 x 236): a brick front as cut paper. Levels: glass 0, door leaf 1, wall 4, plinth / courses /
 * frames 6, quoins / lintels 7, sills / lower cornice 8, doorstep 9, cornice 10. Balcony, railing, awning, AC
 * unit, sign on rods and drainpipe are separate parts in front (parts: x, v = px from the wall's bottom-left,
 * q = texels in front of the wall's back plane).
 */
function makeBuildingA() {
  const W = 300, H = 236, Q = 4, c = mk(W, H);
  const R = (x, v, w, h, col, lvl, gloss, jit, seed) => box(c, x, H - v - h, w, h, col, lvl, gloss, jit, seed);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {                       // brick: colour only, one level
    const v = H - 1 - y, course = Math.floor(v / 5), off = (course & 1) * 6, bi = Math.floor((x + off) / 12);
    if (v % 5 === 0 || (x + off) % 12 === 0) put(c, x, y, [84, 70, 70], Q, 20);
    else put(c, x, y, mul([146, 82, 68], 1 + (hash(bi, course, 7) - 0.5) * 0.26), Q, 45);
  }
  R(0, 0, W, 14, STONE, 6, 60, 0.07, 3);
  for (let x = 24; x < W; x += 25) R(x, 0, 1, 14, mul(STONE, 0.72), 6, 40);
  R(0, 86, W, 4, PALE, 6, 50, 0.05, 5); R(0, 156, W, 3, PALE, 6, 50, 0.05, 6);
  R(0, 220, W, 4, STONE, 8, 50, 0.06, 7); R(0, 224, W, 12, PALE, 10, 50, 0.05, 8);
  for (let x = 3; x < W; x += 8) R(x, 216, 4, 4, STONE, 7, 50);                   // dentils
  for (let k = 0; 14 + k * 12 < 214; k++) {                                       // quoins
    const wq = (k & 1) ? 9 : 14, v = 14 + k * 12;
    R(0, v, wq, 11, mul(STONE, 1.04), 7, 50, 0.08, k); R(W - wq, v, wq, 11, mul(STONE, 1.04), 7, 50, 0.08, k + 40);
  }
  const lits = { 1: [255, 198, 120], 6: [140, 206, 255], 4: [255, 176, 110] };
  [30, 98, 166, 234].forEach((x, i) => { paintWindow(c, H, x, 100, 36, 44, lits[i], true); paintWindow(c, H, x, 168, 36, 40, lits[i + 4], true); });
  // ground floor: door (frame 6, leaf 1), shop window, small window
  R(28, 0, 48, 3, PALE, 9, 60, 0.05, 9);
  R(31, 3, 42, 70, CREAM, 6, 70);
  R(34, 3, 36, 64, [40, 84, 80], 1, 60);
  for (const [px, pv, pw, ph] of [[38, 8, 12, 22], [54, 8, 12, 22], [38, 36, 12, 26], [54, 36, 12, 26]]) {
    R(px, pv, pw, ph, [32, 68, 66], 1, 60); R(px + 1, pv + 1, pw - 2, ph - 2, [46, 96, 90], 1, 60);
  }
  R(66, 34, 2, 3, [222, 196, 110], 2, 220);
  R(100, 16, 92, 58, CREAM, 6, 70); R(103, 19, 86, 52, GLASS, 0, 240); R(145, 19, 2, 52, CREAM, 5, 70);
  for (let xx = 0; xx < 86; xx++) for (let yy = 0; yy < 52; yy++) if (xx !== 42 && xx !== 43) glow(c, 103 + xx, H - 71 + yy, yy > 40 ? [30, 66, 74] : [14, 34, 44]);
  paintWindow(c, H, 226, 26, 36, 40, null, true);
  const wall = done(c);
  const parts = [
    { sd: makeBalconyFloor(126, 12, [96, 96, 106]), x: 87, v: 150, q: Q },
    { sd: makeRailing(126, 20, IRON), x: 87, v: 159, q: Q + 11 },
    { sd: makeAwning(98, [176, 58, 54], [224, 214, 192]), x: 97, v: 68, q: Q },
    { sd: makeAC([162, 168, 174]), x: 240, v: 76, q: Q },
    { sd: makeRod(10, [70, 70, 82]), x: 36, v: 82, q: Q }, { sd: makeRod(10, [70, 70, 82]), x: 62, v: 82, q: Q },
    { sd: makeSign('LUNA', [36, 34, 50], [255, 176, 214], [255, 70, 150]), x: 33, v: 77, q: Q + 9, glow: 1 },
    { sd: makePipe(214, [70, 104, 98]), x: 270, v: 0, q: Q },
  ];
  return { wall, parts, w: W, h: H };
}

/**
 * Building B (220 x 150), a different kind of front: smooth plaster (3), pilasters (6), parapet (8, 9), a roll-up
 * door in a frame (leaf 1, frame 5; the slats are colour only), a porthole (ring 6, glass 0), three steps as
 * terraces (12, 9, 6) up to a door (leaf 1, frame 5), a sign band with raised glowing letters (plate 5 and 4,
 * letters 6). Parts: a round duct lying across two pilasters, a lamp over the door.
 */
function makeBuildingB() {
  const W = 220, H = 150, Q = 3, c = mk(W, H);
  const R = (x, v, w, h, col, lvl, gloss, jit, seed) => box(c, x, H - v - h, w, h, col, lvl, gloss, jit, seed);
  const PLASTER = [112, 132, 142], TRIM = [198, 196, 184], METAL = [84, 100, 128];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {                       // stains: colour only
    put(c, x, y, mul(PLASTER, 1 + (hash(x >> 3, y >> 4, 21) - 0.5) * 0.1 + (hash(x, y, 22) - 0.5) * 0.04), Q, 40);
  }
  R(0, 0, W, 10, mul(STONE, 0.9), 5, 60, 0.07, 23);
  for (const x of [0, 70, 140, 210]) R(x, 10, 10, 126, TRIM, 6, 50, 0.04, x);
  R(0, 136, W, 11, TRIM, 8, 50, 0.04, 24); R(0, 147, W, 3, mul(TRIM, 1.05), 9, 50);
  // middle bay: roll-up door, sign band
  R(82, 0, 56, 84, mul(TRIM, 0.9), 5, 60);
  for (let v = 0; v < 80; v++) R(86, v, 48, 1, mul(METAL, v % 4 === 3 ? 0.66 : (v % 4 === 0 ? 1.12 : 0.92)), 1, 150);
  R(107, 6, 6, 3, [30, 34, 44], 3, 120);
  R(84, 92, 52, 15, [34, 36, 50], 5, 80); R(85, 93, 50, 13, [24, 26, 38], 4, 60);
  'TALLER'.split('').forEach((ch, k) => {
    for (let j = 0; j < 7; j++) for (let i = 0; i < 5; i++) if (FONT[ch][j * 5 + i] === '1') {
      put(c, 92 + k * 6 + i, H - 103 + j, [255, 214, 150], 6, 160); glow(c, 92 + k * 6 + i, H - 103 + j, [255, 150, 40]);
    }
  });
  // left bay: porthole (a flat ring around the glass) and a vent
  for (let y = -16; y < 16; y++) for (let x = -16; x < 16; x++) {
    const d = Math.hypot(x + 0.5, y + 0.5), px = 40 + x, py = H - 62 + y;
    if (d < 12) { put(c, px, py, [40, 78, 70], 0, 230); glow(c, px, py, [34, 96, 74]); }
    else if (d < 15.5) put(c, px, py, TRIM, 6, 70);
    if (d < 12 && (x === 0 || x === -1 || y === 0 || y === -1)) put(c, px, py, TRIM, 5, 70);
  }
  R(22, 104, 36, 12, mul(TRIM, 0.8), 5, 60);
  for (let v = 106; v < 114; v += 2) R(24, v, 32, 1, [36, 40, 50], 5, 60);
  // right bay: three steps, a door with a small lit pane
  R(152, 0, 56, 4, STONE, 12, 60, 0.06, 25); R(156, 4, 48, 4, STONE, 9, 60, 0.06, 26); R(160, 8, 40, 4, STONE, 6, 60, 0.06, 27);
  R(164, 12, 32, 68, TRIM, 5, 70); R(167, 12, 26, 65, [112, 54, 46], 1, 60);
  R(170, 16, 20, 26, [96, 46, 40], 1, 60); R(189, 46, 2, 3, [222, 196, 110], 2, 220);
  for (let yy = 0; yy < 14; yy++) for (let xx = 0; xx < 12; xx++) { put(c, 174 + xx, H - 72 + yy, [200, 170, 110], 0, 200); glow(c, 174 + xx, H - 72 + yy, [120, 96, 54]); }
  const wall = done(c);
  const duct = mk(74, 9), lamp = mk(12, 7);
  for (let y = 0; y < 9; y++) for (let x = 0; x < 74; x++) {                      // a lying cylinder: 3 strips a side
    const lv = [2, 4, 4, 5, 5, 5, 4, 4, 2][y];
    put(duct, x, y, mul([150, 156, 162], (x % 18 === 0 ? 0.6 : 1) * (0.6 + lv * 0.08) * (y < 4 ? 1.06 : 0.94)), lv, 170);
  }
  box(lamp, 0, 0, 12, 5, IRON, 6, 120); box(lamp, 1, 5, 10, 2, [255, 226, 170], 5, 200);
  for (let x = 1; x < 11; x++) { glow(lamp, x, 5, [255, 200, 120]); glow(lamp, x, 6, [255, 200, 120]); }
  const parts = [{ sd: done(duct, { rim: 0.6 }), x: 3, v: 120, q: 6 }, { sd: done(lamp), x: 174, v: 84, q: Q }];
  return { wall, parts, w: W, h: H };
}

/** Water tank on a stand (44 x 62): round body (5 strips a side), hoops 1 proud, a roof of three round tiers, far legs low, near legs high. */
function makeTank() {
  const W = 44, H = 62, c = mk(W, H), cx = W / 2, body = [108, 128, 122], steel = [64, 68, 80];
  box(c, 6, 46, 3, 16, mul(steel, 0.7), 2, 120); box(c, W - 9, 46, 3, 16, mul(steel, 0.7), 2, 120);
  box(c, 11, 46, 3, 16, steel, 17, 120); box(c, W - 14, 46, 3, 16, steel, 17, 120);
  box(c, 2, 43, W - 4, 3, mul(steel, 1.2), 21, 110);
  shaft(c, cx, 9, 34, 20, 5, body, 110, 0, (x, y) => (hash(x >> 2, y >> 3, 61) < 0.25 ? 0.92 : 1));
  for (const y of [12, 25, 38]) shaft(c, cx, y, 2, 20, 5, mul(steel, 1.3), 150, 1);
  shaft(c, cx, 6, 3, 18, 4, mul(body, 0.8), 90); shaft(c, cx, 3, 3, 12, 3, mul(body, 0.74), 90); shaft(c, cx, 1, 2, 5, 2, mul(body, 0.7), 90);
  box(c, cx - 1, 0, 2, 1, steel, 3, 120);
  return done(c, { ax: cx, ay: 0 });
}

// ---------------------------------------------------------------------------- tree, bush, lamp post, walker

/** Tree trunk (16 x h): a round stem of 3 strips a side with a wider foot; bark is colour only. */
function makeTrunk(h) {
  const c = mk(16, h), bark = (x, y) => (hash(x, y >> 3, 31) < 0.3 ? 0.8 : 1);
  shaft(c, 8, 0, h - 5, 6, 3, [104, 78, 62], 30, 0, bark);
  shaft(c, 8, h - 5, 5, 8, 3, [96, 72, 58], 30, 0, bark);
  return done(c, { ax: 8, ay: 0, rim: 0.5 });
}

/**
 * A foliage slab: a lumpy flat blob with two smaller sheets on it (levels 1, 2, 3), shifted towards the top-left
 * where the light comes from. Leaves are colour only (2 x 2 px specks in three tones). Anchor = centre.
 */
function makeBlob(rx, ry, base, seed, flowers) {
  const w = rx * 2, h = ry * 2, c = mk(w, h);
  const a1 = hash(seed, 1, 40) * 6.28, a2 = hash(seed, 2, 40) * 6.28, a3 = hash(seed, 3, 40) * 6.28;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x + 0.5 - rx) / rx, dy = (y + 0.5 - ry) / ry, ang = Math.atan2(dy, dx);
    const lump = 0.86 + 0.07 * Math.sin(3 * ang + a1) + 0.045 * Math.sin(5 * ang + a2) + 0.025 * Math.sin(9 * ang + a3);
    if (Math.hypot(dx, dy) > lump) continue;
    const d2 = Math.hypot(dx + 0.12, dy + 0.16) / lump, lv = d2 < 0.36 ? 3 : (d2 < 0.7 ? 2 : 1);
    const t = hash(x >> 1, y >> 1, seed + 50);
    let col = mul(base, 0.74 + lv * 0.1 + (t < 0.22 ? -0.12 : (t > 0.86 ? 0.14 : 0)));
    if (flowers && hash(x >> 1, y >> 1, seed + 60) > 0.93) col = flowers;
    put(c, x, y, col, lv, 30);
  }
  return done(c, { ax: rx, ay: ry, rim: 0.7 });
}
/** Crown of the tree: [x, y from the crown's centre (px, +y up), rx, ry, q = texels towards the camera, tone 0..1]. */
const TREE = [
  [6, 4, 40, 31, -14, 0], [-9, -5, 36, 29, -7, 0.12], [0, 0, 46, 35, 0, 0.26], [-34, -13, 14, 11, 6, 0.4],
  [-12, 8, 34, 26, 9, 0.46], [36, 9, 13, 10, 13, 0.5], [13, -2, 30, 23, 17, 0.6], [-6, 6, 25, 19, 25, 0.74],
  [8, 12, 17, 13, 32, 0.88], [-4, 10, 10, 8, 38, 1],
];
/** A bush: four shrinking slabs, [x, y, rx, ry, q, tone]. */
const BUSH = [[0, 0, 22, 13, 0, 0.2], [-5, 1, 17, 11, 5, 0.45], [4, 2, 12, 8, 9, 0.7], [-2, 3, 7, 5, 12, 0.95]];
const LEAF0 = [30, 78, 62], LEAF1 = [132, 186, 96];

/** Lamp post (16 x 110): stepped foot (6, 5), round pole (2, 3), a collar (4), a cup (5). The globe is a ball of its own. */
function makeLampPost() {
  const c = mk(16, 110), col = [56, 60, 74];
  box(c, 2, 105, 12, 5, mul(col, 0.9), 6, 120); box(c, 4, 100, 8, 5, col, 5, 120);
  shaft(c, 8, 4, 96, 2.5, 2, mul(col, 1.15), 160);
  box(c, 4, 40, 8, 2, mul(col, 1.2), 4, 150); box(c, 3, 0, 10, 4, mul(col, 1.1), 5, 140);
  return done(c, { ax: 8, ay: 0 });
}

/** Placeholder character: a flat card (no heights), 4 walk frames of 16 x 34, facing right. */
function makeWalker(coat) {
  const fw = 16, fh = 34, c = mk(fw * 4, fh), skin = [204, 158, 128], leg = [44, 48, 70];
  for (let f = 0; f < 4; f++) {
    const ox = f * fw, s = f & 1 ? 2 : 0, a = f === 1 ? 1 : (f === 3 ? -1 : 0);
    box(c, ox + 5, 2, 6, 6, skin); box(c, ox + 5, 1, 6, 2, [50, 38, 40]); put(c, ox + 9, 4, [30, 26, 30]);
    box(c, ox + 4, 8, 8, 12, coat); box(c, ox + 4, 14, 8, 1, mul(coat, 0.7));
    box(c, ox + 3 - a, 9, 2, 9, mul(coat, 0.82)); box(c, ox + 11 + a, 9, 2, 9, mul(coat, 0.82));
    box(c, ox + 5 - (a > 0 ? s : 0), 20, 3, 12, leg); box(c, ox + 8 + (a < 0 ? s : 0), 20, 3, 12, mul(leg, 0.85));
    box(c, ox + 4 - (a > 0 ? s : 0), 32, 4, 2, [28, 26, 30]); box(c, ox + 8 + (a < 0 ? s : 0), 32, 4, 2, [28, 26, 30]);
  }
  const sd = done(c, { flat: true, rim: 0.6 });
  sd.frames = [0, 1, 2, 3].map((f) => ({ x: f * fw, y: 0, w: fw, h: fh, ax: 8, ay: 0 }));
  return sd;
}

/** Wet paving tile (32 x 32): flagstones in colour, gloss varies a little; puddles come from the engine. */
function makeGroundTile() {
  const c = mk(32, 32);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const row = y >> 4, off = row * 8, joint = y % 16 === 0 || (x + off) % 16 === 0;
    const t = 1 + (hash((x + off) >> 4, row, 11) - 0.5) * 0.16 + (hash(x, y, 12) - 0.5) * 0.06;
    put(c, x, y, joint ? [30, 32, 40] : mul([62, 66, 78], t), 0, joint ? 150 : 190 + (hash(x >> 1, y >> 1, 13) * 50 | 0));
  }
  return done(c, { flat: true, rim: 0 });
}

/**
 * Build the volume lab into an engine.
 * @param {Object} engine  from createEngine
 * @returns {{anchors: Object}}  named world points (for the dev page's markers)
 */
export function buildVolLab(engine) {
  const scene = engine.scene;
  engine.camera.x = 380;
  scene.ambient.sky = [0.075, 0.095, 0.16];
  scene.ambient.ground = [0.04, 0.036, 0.05];
  const zB = 40, pB = P(zB), zT = 25.6, pT = P(zT), pF = P(-144);
  const fronts = scene.addLayer({ name: 'fronts', z: zB });
  const trees = scene.addLayer({ name: 'trees', z: zT });         // = caster plane 2
  const play = scene.addLayer({ name: 'play', z: 0 });
  const fg = scene.addLayer({ name: 'foreground', z: -144 });

  // ---- gallery of primitives on the gameplay plane (z = 0: layer px = world px)
  const colSd = makeColumn(20, 100, [190, 184, 170]);
  const b64 = makeBall(64, [92, 26, 46], [250, 186, 110], 6), b32 = makeBall(32, [44, 36, 110], [196, 170, 250], 4);
  const b16 = makeBall(16, [24, 84, 60], [190, 236, 130], 3), b8 = makeBall(8, [150, 96, 24], [255, 226, 120], 2);
  play.add(makePyramid(48, 8, 8, 4, [150, 132, 110]), { x: -100, y: 0, caster: 0 });
  play.add(colSd, { x: -20, y: 0, caster: 0 });
  play.add(makeCube(36, 14, [86, 110, 150]), { x: 30, y: 0, caster: 0 });
  play.add(b16, { x: 30, y: 36, dz: -7 });                        // on the cube: its middle plane 7 texels forward
  play.add(colSd, { x: 80, y: 0, caster: 0 });
  play.add(makeTorus(19, 9, [200, 150, 70]), { x: 138, y: 0, caster: 0 });
  play.add(b8, { x: 184, y: 0 }); play.add(b16, { x: 204, y: 0, caster: 0 }); play.add(b32, { x: 240, y: 0, caster: 0 });
  play.add(b64, { x: 300, y: 0, caster: 0 });                     // a ball as ONE sprite with a dome of 6 levels
  // ... and the same ball as a stack of 6 separate thick discs, each at its own dz
  for (const d of makeDiscBall(64, [20, 56, 92], [240, 226, 170], 6)) play.add(d.sd, { x: 384, y: 32, dz: -d.q, caster: d.q ? -1 : 0 });

  // ---- two fronts at z = 40; their parts stand q texels off the wall's back plane (dz = -q / p)
  const mount = (b, x) => {
    fronts.add(b.wall, { x, y: 0 });
    for (const part of b.parts) fronts.add(part.sd, { x: x + part.x, y: part.v, dz: -part.q / pB });
  };
  const xA = Math.round(440 * pB), xB = Math.round(880 * pB);
  mount(makeBuildingA(), xA);
  mount(makeBuildingB(), xB);
  fronts.add(makeTank(), { x: xB + 150, y: 150, dz: 28 });        // on the roof, behind the parapet

  // ---- trees: a trunk and a crown of ten foliage slabs at their own depths; bushes of four slabs
  const trunkSd = makeTrunk(86), leafSd = TREE.map((s, i) => makeBlob(s[2], s[3], mixc(LEAF0, LEAF1, s[5]), 70 + i));
  const bushSd = BUSH.map((s, i) => makeBlob(s[2], s[3], mixc(LEAF0, LEAF1, s[5]), 90 + i, i > 1 ? [236, 150, 190] : null));
  const plant = (X, flip) => {
    trees.add(trunkSd, { x: X * pT, y: 0, caster: 2 });
    TREE.forEach((s, i) => trees.add(leafSd[i], { x: X * pT + (flip ? -s[0] : s[0]), y: 108 + s[1], dz: -s[4] / pT, flipX: flip, caster: s[4] ? -1 : 2 }));
  };
  const bush = (X, flip) => BUSH.forEach((s, i) => trees.add(bushSd[i], { x: X * pT + (flip ? -s[0] : s[0]), y: 13 + s[1], dz: -s[4] / pT, flipX: flip }));
  plant(826, false); plant(1196, true); plant(-232, true);
  bush(792, false); bush(858, true); bush(1150, false);

  // ---- lamp post: the globe is a small glowing ball of three discs; its light hangs just in front of it
  play.add(makeLampPost(), { x: 620, y: 0 });
  play.add(makeBall(14, [170, 120, 70], [255, 240, 200], 3, { glow: [255, 200, 120] }), { x: 620, y: 110, emissive: 1.3 });
  scene.addLight({ x: 620, y: 117, z: -14, color: [1.0, 0.82, 0.58], intensity: 2.6, radius: 440, size: 6 });

  // ---- the same pylon (column + lantern ball) in rows at four depths, drawn at scale p so it keeps its world size
  const lanterns = [makeBall(16, [150, 96, 50], [255, 236, 190], 3, { glow: [255, 180, 90] }), makeBall(16, [40, 96, 120], [200, 246, 255], 3, { glow: [80, 200, 255] })];
  [96, 176, 320, 576].forEach((z, r) => {
    const layer = scene.addLayer({ name: 'row' + z, z }), p = P(z), k = 1 - 0.1 * r, half = 382 / p + 40;
    const o = { y: 0, scale: p, step: r < 2 ? 1 : 2, tint: [0.8 * k, 0.86 * k, k] };
    for (let X = Math.ceil((110 - half) / 160) * 160 + r * 50; X < 900 + half; X += 160) {
      layer.add(colSd, { ...o, x: X * p });
      layer.add(lanterns[r & 1], { ...o, x: X * p, y: 100 * p });
    }
  });

  // ---- big things close to the camera (foreground layer at z = -144: 1.6 layer px per world px)
  fg.add(colSd, { x: -95 * pF, y: 0, scale: 2.2 });
  fg.add(colSd, { x: 1050 * pF, y: 0, scale: 2.2, flipX: true });
  fg.add(b64, { x: 700 * pF, y: 0, scale: 2 });

  // ---- things that move: a flat animated walker, a rolling ball carrying a light, a light circling the balls
  const walker = play.add(makeWalker([70, 96, 150]), { x: 620, y: 0, caster: 0 });
  const roller = play.add(makeBall(24, [36, 30, 52], [226, 160, 200], 3, { segs: 3, glow: [255, 60, 150], centre: true }), { x: 500, y: 12, dz: -40 });
  const rollLight = scene.addLight({ x: 500, y: 16, z: -54, color: [1.0, 0.3, 0.6], intensity: 1.3, radius: 150, size: 4, castShadow: false });
  const dot = mk(3, 3);
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]]) { put(dot, x, y, [255, 236, 200]); glow(dot, x, y, [255, 220, 170]); }
  const spark = play.add(done(dot, { flat: true, rim: 0, ax: 1.5, ay: 1.5 }), { x: 342, y: 52, dz: -55, emissive: 2 });
  const orbit = scene.addLight({ x: 342, y: 52, z: -55, color: [1.0, 0.9, 0.75], intensity: 1.7, radius: 230, size: 4 });

  // ---- wet ground, static lights
  const tile = makeGroundTile();
  scene.addGround({ x0: -90000, x1: 90000, z0: 2400, z1: 12000, tex: tile, tileW: 32, tileD: 32, lit: false, reflective: false, tint: [0.2, 0.21, 0.27] });
  scene.addGround({ x0: -9000, x1: 9000, z0: -330, z1: 2400, tex: tile, tileW: 32, tileD: 32, gloss: 0.9, puddles: 0.5, seed: 3 });
  scene.addLight({ x: 150, y: 96, z: -64, color: [0.3, 0.75, 1.0], intensity: 1.9, radius: 320, size: 5 });
  scene.addLight({ x: -120, y: 110, z: -40, color: [0.62, 0.42, 1.0], intensity: 1.5, radius: 280, size: 5 });
  scene.addLight({ x: (xB + 180) / pB, y: 92, z: zB - 16, color: [1.0, 0.8, 0.55], intensity: 1.6, radius: 170, size: 4 });
  scene.addLight({ x: 1090, y: 60, z: -30, color: [1.0, 0.35, 0.6], intensity: 1.4, radius: 300, size: 5 });
  // key light of the gallery: high on the front left, where the painted tones of the round things expect it
  scene.addLight({ x: 236, y: 150, z: -120, color: [1.0, 0.93, 0.82], intensity: 1.5, radius: 400, size: 8 });

  // in the exploded drawing (engine.volumes.explode > 1) the lights step back with the layers they light and reach
  // further, so the pulled-apart layers stay lit
  const lights = scene.lights.slice(), rest = lights.map((l) => l.z), plane = rest.map((z) => (z > 0 ? zB : 0));
  const reach = lights.map((l) => l.radius);
  scene.onUpdate((t) => {
    const w = t * 0.17 + 2, a = t * 0.8, e = Math.max(1, engine.volumes.explode);
    walker.x = 620 + 120 * Math.sin(w); walker.flipX = Math.cos(w) < 0; walker.frame = Math.floor(t * 6) % 4;
    roller.x = rollLight.x = 500 + 400 * Math.sin(t * 0.2 + 0.6); roller.rot = -(roller.x - 500) / 12;
    orbit.x = spark.x = 342 + 86 * Math.cos(a); orbit.y = spark.y = 52 + 34 * Math.sin(a);
    spark.dz = -55 + 15 * Math.sin(a + 1);
    for (let i = 0; i < lights.length; i++) {
      lights[i].z = plane[i] + ((lights[i] === orbit ? spark.dz : rest[i]) - plane[i]) * e;
      lights[i].radius = reach[i] * (1 + e) / 2;
    }
    fg.visible = e < 2;                    // exploded, the foreground props would reach the lens: leave them out
  });
  // named world points for the dev page's markers (markers=1): they check the picture against engine.project
  return {
    // camera moves for the dev page (cine=demo): low and looking up, a dutch angle that levels out, a crane up
    shots: {
      demo: {
        shake: 0.6, seed: 7,
        keys: [
          { t: 0, x: 160, y: 34, shiftY: -6, zoom: 1.12, pitch: 12, roll: -5, fisheye: 0.22 },
          { t: 5, x: 470, y: 52, shiftY: -14, zoom: 1.02, pitch: 9, roll: 2.5, fisheye: 0.2 },
          { t: 10, x: 760, y: 92, shiftY: -30, zoom: 1.06, pitch: 5, roll: -1.5, fisheye: 0.16 },
          { t: 14, x: 900, y: 132, shiftY: -52, zoom: 1, pitch: 2, roll: 0, fisheye: 0.1 },
        ],
      },
    },
    anchors: {
      domeCap: [300, 32, -32], discCap: [384, 32, -32], pyramidStep: [-148, 8, -24], lampGlobe: [620, 117, -7],
      doorFrameA: [(xA + 31) / pB, 73 / pB, zB - 6 / pB], corniceA: [xA / pB, 236 / pB, zB - 10 / pB],
      signA: [(xA + 33) / pB, 90 / pB, zB - 13 / pB], stepB: [(xB + 152) / pB, 4 / pB, zB - 12 / pB],
    },
  };
}
