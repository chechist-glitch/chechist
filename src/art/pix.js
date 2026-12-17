// AZAHAR - pix.js: the pixel-art drawing toolkit. Every sprite of the game is painted with this file.
//
// QUICK TOUR
//   import { Surface } from './pix.js';  import { PAL, GLOSS, NEON } from './palette.js';
//   const s = new Surface(64, 48);                          // transparent, flat, matte, dark
//   s.rect(0, 0, 64, 48, { c: PAL.whitewash[3], h: 0, g: GLOSS.plaster })     // colour + relief + gloss at once
//    .bevel(8, 8, 20, 30, { depth: -2, width: 2 })          // sink a panel (height only)
//    .rect(10, 10, 16, 26, PAL.wood[2])                     // a bare colour is a Mat too
//    .line(40, 4, 60, 20, { c: PAL.neonMagentaOff[1], e: PAL.neonMagenta[2] }, 2)   // glowing tube
//    .stain(30, 0, 22, { width: 4, seed: 7 })               // damp streak: shades what is already there
//    .highlightEdges({ by: 'height' });                     // 1 px light / dark edge treatment on the relief
//   const sprite = s.toSprite();                            // -> SpriteData (albedo, normal + gloss, emissive)
//
// CONVENTIONS
//   - Coordinates: origin top-left, +x right, +y DOWN, integer pixels (non-integers are rounded). Rectangles
//     are (x, y, w, h); shapes given by points include their end points. Everything clips to the surface
//     (and to the optional clip rectangle, see Surface.clip) and every drawing method returns `this`.
//   - A Surface has four parallel channels: `albedo` (RGBA bytes, alpha is 0 or 255), `emissive` (RGB bytes),
//     `height` (Float32, in px: 0 = base plane, positive = towards the viewer) and `gloss` (Float32 0..1).
//   - Everything is drawn with a MAT (see the Mat typedef): a plain object that says what to write into which
//     channel. Omitted fields leave their channel untouched.
//   - Height is true relief in px. Rough guide: plaster grain 0.2-0.5, mortar joints -0.5..-1, mouldings and
//     frames 1-3, pipes = their radius, a door recess -3..-5, balconies / signs 4-8. Normals are derived from
//     height with a Sobel filter when the sprite is exported (strength 1 = geometrically true).
//   - Colours: '#rrggbb', '#rgb', [r, g, b] (0..255) or 0xRRGGBB. Colour utilities return '#rrggbb' strings.
//
// PERFORMANCE: a Mat is compiled once per call; inner loops touch typed arrays only. Per-pixel callbacks
// (fill, eachPixel, t-functions) are fine for sprite-sized areas: return ready-made Mat constants from them
// rather than building objects per pixel.

import { createSpriteData } from './spritedata.js';
import { FONT_SMALL, layoutText, measureText } from './font.js';

/**
 * A colour: '#rrggbb', '#rgb', [r, g, b] with 0..255 components, or the number 0xRRGGBB.
 * @typedef {string|number|number[]} Colour
 */

/**
 * The brush. A plain object; every field is optional and an omitted field leaves that channel untouched.
 * A bare Colour is accepted wherever a Mat is expected (= { c: colour }); null / undefined / false = "draw nothing".
 * @typedef {Object} MatSpec
 * @property {Colour} [c]      albedo colour; the pixel becomes opaque
 * @property {number} [a]      opacity of `c`, 0..1 (default 1). Below 1 the colour is mixed into the existing
 *                             colour and transparent pixels are left alone (a tint: use sparingly, it leaves the palette)
 * @property {number} [sh]     shade the EXISTING colour by this many tone steps (negative = darker and bluer,
 *                             positive = lighter and warmer; fractions allowed, see shift()). Opaque pixels only
 * @property {Colour|0} [e]    emissive colour (sRGB; the engine multiplies it by ~6, so mid values already glow);
 *                             0 switches the emission off
 * @property {number} [h]      set the height to this value, px
 * @property {number} [dh]     add to the height (emboss with positive, engrave with negative values)
 * @property {number} [hmax]   raise the height to at least this value (max with the existing height)
 * @property {number} [hmin]   lower the height to at most this value (min with the existing height)
 * @property {number} [g]      set the gloss, 0 (matte plaster) .. 1 (mirror / glass / puddle)
 * @property {boolean} [erase] cut a hole: alpha 0 and every other channel cleared (other fields are ignored)
 * @property {boolean} [atop]  paint only where the surface is already opaque (decals, stains, shading)
 * @property {boolean} [under] paint only where the surface is still transparent (draw "behind")
 */
/** @typedef {MatSpec|Colour|null|undefined|false} Mat */

// ---------------------------------------------------------------------------------------------------------
// Small maths
// ---------------------------------------------------------------------------------------------------------

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const clamp8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/**
 * Seedable random number generator (mulberry32).
 * @param {number} seed  any integer
 * @returns {() => number} function returning uniform numbers in [0, 1)
 */
export function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stateless integer hash of a lattice point: the same (x, y, seed) always gives the same number.
 * @param {number} x  integer
 * @param {number} y  integer
 * @param {number} [seed]
 * @returns {number} uniform in [0, 1)
 */
export function hash2(x, y, seed = 0) {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul((seed | 0) + 0x9e3779b9, 0x2545f491)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Smooth value noise on the integer lattice (one octave, period-free).
 * @param {number} x  position in lattice cells (divide pixel coordinates by the feature size you want)
 * @param {number} y
 * @param {number} [seed]
 * @returns {number} 0..1
 */
export function valueNoise2(x, y, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/**
 * Fractal value noise (sum of octaves of valueNoise2), normalised to 0..1 (values cluster around 0.5).
 * @param {number} x  position in cells of the largest feature
 * @param {number} y
 * @param {number} [octaves]  default 3
 * @param {number} [seed]
 * @param {number} [gain]  amplitude ratio between octaves, default 0.5
 * @param {number} [lacunarity]  frequency ratio between octaves, default 2
 * @returns {number} 0..1
 */
export function fbm2(x, y, octaves = 3, seed = 0, gain = 0.5, lacunarity = 2) {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2(x, y, seed + o * 131);
    norm += amp;
    amp *= gain;
    x = x * lacunarity + 17.3;
    y = y * lacunarity + 9.7;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------------------------------------
// Colour utilities
// ---------------------------------------------------------------------------------------------------------

const parseCache = new Map();

function parseString(s) {
  if (s.charCodeAt(0) === 35) {
    if (s.length === 7) { const v = parseInt(s.slice(1), 16); if (v === v) return v; }
    if (s.length === 4) {
      const v = parseInt(s.slice(1), 16);
      if (v === v) return (((v >> 8) & 15) * 17 << 16) | (((v >> 4) & 15) * 17 << 8) | ((v & 15) * 17);
    }
  }
  throw new Error(`pix: bad colour "${s}" (use '#rrggbb', '#rgb', [r, g, b] or 0xRRGGBB)`);
}

/** Any Colour -> packed 0xRRGGBB integer. */
function pack(c) {
  if (typeof c === 'string') {
    let v = parseCache.get(c);
    if (v === undefined) { v = parseString(c); parseCache.set(c, v); }
    return v;
  }
  if (typeof c === 'number') return c & 0xffffff;
  if (c && c.length >= 3) return (clamp8(c[0]) << 16) | (clamp8(c[1]) << 8) | clamp8(c[2]);
  throw new Error(`pix: bad colour ${String(c)}`);
}

const hex2 = (v) => (v < 16 ? '0' : '') + v.toString(16);
const packedHex = (v) => '#' + hex2((v >> 16) & 255) + hex2((v >> 8) & 255) + hex2(v & 255);

/**
 * Parse any Colour.
 * @param {Colour} c
 * @returns {number[]} [r, g, b], 0..255 integers (a new array)
 */
export function parse(c) {
  const v = pack(c);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * @param {Colour} c
 * @returns {string} '#rrggbb'
 */
export function toHex(c) { return packedHex(pack(c)); }

/**
 * Linear mix of two colours in sRGB.
 * @param {Colour} a
 * @param {Colour} b
 * @param {number} t  0 = a, 1 = b
 * @returns {string} '#rrggbb'
 */
export function mix(a, b, t) {
  const p = pack(a);
  const q = pack(b);
  t = clamp01(t);
  const r = ((p >> 16) & 255) + (((q >> 16) & 255) - ((p >> 16) & 255)) * t;
  const g = ((p >> 8) & 255) + (((q >> 8) & 255) - ((p >> 8) & 255)) * t;
  const bl = (p & 255) + ((q & 255) - (p & 255)) * t;
  return packedHex((clamp8(r) << 16) | (clamp8(g) << 8) | clamp8(bl));
}

/**
 * Relative luminance of a colour (Rec. 709 weights on the sRGB bytes, no gamma).
 * @param {Colour} c
 * @returns {number} 0..1
 */
export function luminance(c) {
  const v = pack(c);
  return (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
}

/**
 * @param {Colour} c
 * @returns {number[]} [h, s, v] with h in degrees 0..360, s and v in 0..1
 */
export function rgbToHsv(c) {
  const p = pack(c);
  const r = ((p >> 16) & 255) / 255;
  const g = ((p >> 8) & 255) / 255;
  const b = (p & 255) / 255;
  const mx = Math.max(r, g, b);
  const d = mx - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d + 6) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return [h * 60, mx === 0 ? 0 : d / mx, mx];
}

/**
 * @param {number} h  hue in degrees (any value, wraps)
 * @param {number} s  0..1
 * @param {number} v  0..1
 * @returns {string} '#rrggbb'
 */
export function hsvToRgb(h, s, v) {
  h = (((h % 360) + 360) % 360) / 60;
  s = clamp01(s);
  v = clamp01(v);
  const i = Math.floor(h);
  const f = h - i;
  const p = v * (1 - s);
  const q = v * (1 - s * f);
  const t = v * (1 - s * (1 - f));
  const [r, g, b] = [[v, t, p], [q, v, p], [p, v, t], [p, q, v], [t, p, v], [v, p, q]][i % 6];
  return packedHex((clamp8(r * 255) << 16) | (clamp8(g * 255) << 8) | clamp8(b * 255));
}

// --- OKLab (perceptual) helpers used by shift() ------------------------------------------------------------
const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const toSrgb = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055) * 255;

function packedToLab(p) {
  const r = toLin((p >> 16) & 255);
  const g = toLin((p >> 8) & 255);
  const b = toLin(p & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function labToPacked(L, a, b) {
  // reduce chroma until the colour fits the sRGB gamut (keeps hue and lightness)
  for (let it = 0; it < 12; it++) {
    const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
    const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
    const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
    const r = toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
    const g = toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
    const bl = toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
    if (it === 11 || (r > -1.5 && r < 256.5 && g > -1.5 && g < 256.5 && bl > -1.5 && bl < 256.5)) {
      return (clamp8(r) << 16) | (clamp8(g) << 8) | clamp8(bl);
    }
    a *= 0.9;
    b *= 0.9;
  }
  return 0;
}

// Shadows drift towards blue-violet, lights towards warm yellow (art bible rule 2).
// The drift is an additive tint in OKLab (a, b) per tone step, so neutral and saturated colours move by the
// same perceptual amount: greys become blue-greys, oranges go to red-brown, greens to teal, yellows to ochre.
const SHADOW_A = 0.006;
const SHADOW_B = -0.022;
const LIGHT_A = 0.003;
const LIGHT_B = 0.018;

function shiftPacked(p, steps, hueShift) {
  if (steps === 0) return p;
  let [L, a, b] = packedToLab(p);
  const n = Math.abs(steps);
  const k = ((1 - Math.pow(0.85, n)) / 0.15) * hueShift;       // ~n for small n, saturates for long ramps
  if (steps < 0) {
    const L2 = L * Math.pow(0.845, n);
    const sc = Math.pow(L2 / Math.max(L, 1e-4), 0.5);          // chroma follows lightness: constant saturation
    a = (a + SHADOW_A * k) * sc;
    b = (b + SHADOW_B * k) * sc;
    L = L2;
  } else {
    // dark colours climb by the inverse of the shadow step, bright ones approach white asymptotically
    const L2 = Math.min(L / Math.pow(0.845, n), 1 - (1 - L) * Math.pow(0.79, n));
    const sc = Math.pow((1 - L2) / Math.max(1 - L, 1e-4), 0.3) * Math.pow(L2 / Math.max(L, 1e-4), 0.5);
    a = (a + LIGHT_A * k) * sc;
    b = (b + LIGHT_B * k) * sc;
    L = L2;
  }
  return labToPacked(L, a, b);
}

/**
 * Lighter / darker version of a colour WITH hue shift, the way a pixel artist builds a ramp: negative steps
 * are darker and drift towards blue-violet, positive steps are lighter and drift towards warm yellow.
 * One step is about one tone of a 5-tone PAL ramp. Never returns pure black / grey for coloured input.
 * @param {Colour} colour
 * @param {number} steps  e.g. -2 .. +2 (fractions allowed)
 * @param {number} [hueShift]  strength of the hue drift, default 1 (0 = only lightness)
 * @returns {string} '#rrggbb'
 */
export function shift(colour, steps, hueShift = 1) {
  return packedHex(shiftPacked(pack(colour), steps, hueShift));
}

/**
 * Build a hue-shifted ramp around a base colour, dark to light.
 * @param {Colour} base
 * @param {number} [steps]  number of tones, default 5
 * @param {{at?: number, hueShift?: number, contrast?: number}} [o]
 *        at: index of the base colour inside the ramp (default: the middle tone);
 *        hueShift: strength of the hue drift (default 1); contrast: tone steps between neighbours (default 1)
 * @returns {string[]} '#rrggbb' strings, dark to light
 */
export function ramp(base, steps = 5, o = {}) {
  const at = o.at === undefined ? Math.floor(steps / 2) : o.at;
  const contrast = o.contrast === undefined ? 1 : o.contrast;
  const hs = o.hueShift === undefined ? 1 : o.hueShift;
  const p = pack(base);
  const out = [];
  for (let i = 0; i < steps; i++) out.push(packedHex(shiftPacked(p, (i - at) * contrast, hs)));
  return out;
}

const shadeCache = new Map();
/** shift() on packed colours with a cache; q = tone steps * 4 (integer). */
function shadePacked(p, q) {
  const key = p + (q + 512) * 16777216;
  let v = shadeCache.get(key);
  if (v === undefined) {
    if (shadeCache.size > 80000) shadeCache.clear();
    v = shiftPacked(p, q / 4, 1);
    shadeCache.set(key, v);
  }
  return v;
}

// ---------------------------------------------------------------------------------------------------------
// Mat compilation
// ---------------------------------------------------------------------------------------------------------

class CMat {
  constructor() {
    this.skip = false; this.erase = false;
    this.hasC = false; this.r = 0; this.g = 0; this.b = 0; this.a = 1;
    this.shq = 0;
    this.hasE = false; this.er = 0; this.eg = 0; this.eb = 0;
    this.hMode = 0; this.h = 0; this.dh = 0;
    this.hasG = false; this.gl = 0;
    this.only = 0;       // 1 = atop (opaque only), 2 = under (transparent only)
    this.once = false;   // internal: touch every pixel at most once per operation
  }
}

/**
 * Compile a Mat into the internal form (parses colours once).
 * @param {Mat|CMat} m
 * @param {CMat} [k]  scratch object to reuse
 * @returns {CMat}
 */
function compile(m, k) {
  if (!k) k = new CMat();
  if (m instanceof CMat) { Object.assign(k, m); k.once = false; return k; }
  k.skip = false; k.erase = false; k.hasC = false; k.a = 1; k.shq = 0; k.hasE = false;
  k.hMode = 0; k.h = 0; k.dh = 0; k.hasG = false; k.only = 0; k.once = false;
  if (m === null || m === undefined || m === false) { k.skip = true; return k; }
  if (typeof m !== 'object' || Array.isArray(m)) {
    const v = pack(m);
    k.hasC = true; k.r = (v >> 16) & 255; k.g = (v >> 8) & 255; k.b = v & 255;
    return k;
  }
  if (m.erase) { k.erase = true; return k; }
  if (m.c !== undefined && m.c !== null) {
    const v = pack(m.c);
    k.hasC = true; k.r = (v >> 16) & 255; k.g = (v >> 8) & 255; k.b = v & 255;
    if (m.a !== undefined) k.a = clamp01(m.a);
  }
  if (m.sh) k.shq = Math.max(-480, Math.min(480, Math.round(m.sh * 4)));
  if (m.e !== undefined && m.e !== null) {
    const v = m.e === 0 ? 0 : pack(m.e);
    k.hasE = true; k.er = (v >> 16) & 255; k.eg = (v >> 8) & 255; k.eb = v & 255;
  }
  if (m.h !== undefined) { k.hMode = 1; k.h = +m.h; } else if (m.hmax !== undefined) { k.hMode = 2; k.h = +m.hmax; } else if (m.hmin !== undefined) { k.hMode = 3; k.h = +m.hmin; }
  if (m.dh) k.dh = +m.dh;
  if (m.g !== undefined) { k.hasG = true; k.gl = clamp01(m.g); }
  if (m.atop) k.only = 1; else if (m.under) k.only = 2;
  if (!k.hasC && !k.shq && !k.hasE && !k.hMode && !k.dh && !k.hasG) k.skip = true;
  return k;
}

/**
 * Precompile a Mat (optional optimisation for per-pixel callbacks: build the mats once, return them from fn).
 * The result is accepted wherever a Mat is expected.
 * @param {Mat} m
 * @returns {Mat}
 */
export function mat(m) { return compile(m); }

/** Write one pixel (index i) of surface s with compiled mat k. No bounds check. */
function put(s, i, k) {
  if (k.skip) return;
  if (k.once) {
    const st = s._stamp;
    if (st[i] === s._gen) return;
    st[i] = s._gen;
  }
  const A = s.albedo;
  const p = i << 2;
  if (k.erase) {
    A[p] = 0; A[p + 1] = 0; A[p + 2] = 0; A[p + 3] = 0;
    const q = i * 3;
    s.emissive[q] = 0; s.emissive[q + 1] = 0; s.emissive[q + 2] = 0;
    s.height[i] = 0; s.gloss[i] = 0;
    return;
  }
  if (k.only !== 0 && (A[p + 3] !== 0) !== (k.only === 1)) return;
  if (k.hasC) {
    if (k.a >= 1) { A[p] = k.r; A[p + 1] = k.g; A[p + 2] = k.b; A[p + 3] = 255; }
    else if (A[p + 3] !== 0) {
      const a = k.a;
      A[p] += (k.r - A[p]) * a; A[p + 1] += (k.g - A[p + 1]) * a; A[p + 2] += (k.b - A[p + 2]) * a;
    }
  }
  if (k.shq !== 0 && A[p + 3] !== 0) {
    const v = shadePacked((A[p] << 16) | (A[p + 1] << 8) | A[p + 2], k.shq);
    A[p] = (v >> 16) & 255; A[p + 1] = (v >> 8) & 255; A[p + 2] = v & 255;
  }
  if (k.hasE) { const q = i * 3; const E = s.emissive; E[q] = k.er; E[q + 1] = k.eg; E[q + 2] = k.eb; }
  if (k.hMode !== 0) {
    const H = s.height;
    if (k.hMode === 1) H[i] = k.h;
    else if (k.hMode === 2) { if (H[i] < k.h) H[i] = k.h; }
    else if (H[i] > k.h) H[i] = k.h;
  }
  if (k.dh !== 0) s.height[i] += k.dh;
  if (k.hasG) s.gloss[i] = k.gl;
}

// ---------------------------------------------------------------------------------------------------------
// Dither patterns and profiles
// ---------------------------------------------------------------------------------------------------------

function bayer(n) {
  let m = [0];
  let size = 1;
  while (size < n) {
    const s2 = size * 2;
    const r = new Array(s2 * s2);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = m[y * size + x] * 4;
        r[y * s2 + x] = v; r[y * s2 + x + size] = v + 2;
        r[(y + size) * s2 + x] = v + 3; r[(y + size) * s2 + x + size] = v + 1;
      }
    }
    m = r;
    size = s2;
  }
  return Float32Array.from(m, (v) => (v + 0.5) / (n * n));
}

/**
 * Threshold patterns for dither(), gradient(), noise(), blotch() ... (`pattern` option):
 * 'bayer4' (default, ordered 4x4), 'bayer8' (finer ordered 8x8), 'bayer2', 'checker' (only none / checkerboard /
 * all), 'hlines' and 'vlines' (alternate 1 px lines), 'noise' (random, seedable: organic, for dirt and foliage).
 */
export const PATTERNS = {
  bayer4: { n: 4, t: bayer(4) },
  bayer8: { n: 8, t: bayer(8) },
  bayer2: { n: 2, t: bayer(2) },
  checker: { n: 2, t: Float32Array.of(0.25, 0.75, 0.75, 0.25) },
  hlines: { n: 2, t: Float32Array.of(0.25, 0.25, 0.75, 0.75) },
  vlines: { n: 2, t: Float32Array.of(0.25, 0.75, 0.25, 0.75) },
  noise: { n: 0, t: null },
};

function getPattern(name) {
  if (!name) return PATTERNS.bayer4;
  const p = PATTERNS[name];
  if (!p) throw new Error(`pix: unknown dither pattern "${name}"`);
  return p;
}

/** Threshold (0..1, never 0 or 1) of pattern p at pixel (x, y). */
function thresh(p, x, y, seed) {
  if (p.n === 0) return 0.02 + 0.96 * hash2(x, y, seed);
  const n = p.n;
  return p.t[(y & (n - 1)) * n + (x & (n - 1))];
}

/** Pick the band of an n-tone ramp for parameter t (0..1), dither width d (0..1) and threshold thr. */
function rampIndex(n, t, d, thr) {
  const p = t * n - 0.5;
  if (p <= 0) return 0;
  if (p >= n - 1) return n - 1;
  const i = Math.floor(p);
  const f = p - i;
  if (d <= 0) return f >= 0.5 ? i + 1 : i;
  return (f - 0.5) / d + 0.5 > thr ? i + 1 : i;
}

/** Edge profile 0..1 for t = 0 (edge) .. 1 (plateau). */
function profile(name, t) {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  switch (name) {
    case 'linear': return t;
    case 'smooth': return t * t * (3 - 2 * t);
    case 'flat': return 1;
    default: return Math.sqrt(1 - (1 - t) * (1 - t));   // 'round': quarter circle
  }
}

function sideMask(sides) {
  if (sides === undefined || sides === null) return 15;
  if (typeof sides === 'string') {
    let m = 0;
    if (sides.includes('t')) m |= 1;
    if (sides.includes('l')) m |= 2;
    if (sides.includes('b')) m |= 4;
    if (sides.includes('r')) m |= 8;
    return m;
  }
  return (sides.top ? 1 : 0) | (sides.left ? 2 : 0) | (sides.bottom ? 4 : 0) | (sides.right ? 8 : 0);
}

function flatPoints(pts) {
  if (pts.length && typeof pts[0] !== 'number') {
    const out = [];
    for (const p of pts) out.push(Math.round(p[0]), Math.round(p[1]));
    return out;
  }
  return Array.from(pts, Math.round);
}

// ---------------------------------------------------------------------------------------------------------
// Surface
// ---------------------------------------------------------------------------------------------------------

/**
 * A pixel-art canvas with parallel albedo / emissive / height / gloss channels. See the header of this file.
 */
export class Surface {
  /**
   * @param {number} w  width in px
   * @param {number} h  height in px
   */
  constructor(w, h) {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    /** @type {number} */ this.w = w;
    /** @type {number} */ this.h = h;
    /** RGBA bytes, 4 per pixel, row 0 = top. Alpha is 0 or 255. @type {Uint8ClampedArray} */
    this.albedo = new Uint8ClampedArray(w * h * 4);
    /** RGB bytes, 3 per pixel. @type {Uint8ClampedArray} */
    this.emissive = new Uint8ClampedArray(w * h * 3);
    /** Relief in px, 1 per pixel (0 = base plane, + = towards the viewer). @type {Float32Array} */
    this.height = new Float32Array(w * h);
    /** Gloss 0..1, 1 per pixel. @type {Float32Array} */
    this.gloss = new Float32Array(w * h);
    /** Strength of the normals built at export (1 = geometrically true relief). @type {number} */
    this.normalStrength = 1;
    /** Optional anchor [ax, ay] used by Surface.sheet (ax from the left, ay from the BOTTOM). @type {number[]|null} */
    this.anchor = null;
    /** Optional free-form meta copied into the SpriteData by toSprite(). @type {Object|null} */
    this.meta = null;
    /** Normals of the last buildNormals(): 2 bytes per pixel (x right, y up; 128 = flat). @type {Uint8Array|null} */
    this.normals = null;
    this._cx0 = 0; this._cy0 = 0; this._cx1 = w; this._cy1 = h;
    this._stamp = null;
    this._gen = 0;
  }

  // --- internals ---------------------------------------------------------------------------------------

  /** Start a "touch every pixel once" operation for compiled mat k. */
  _once(k) {
    if (!this._stamp) this._stamp = new Uint32Array(this.w * this.h);
    this._gen++;
    k.once = true;
    return k;
  }

  /** Inclusive horizontal span, clipped. */
  _span(x0, x1, y, k) {
    if (y < this._cy0 || y >= this._cy1) return;
    if (x0 < this._cx0) x0 = this._cx0;
    if (x1 >= this._cx1) x1 = this._cx1 - 1;
    const row = y * this.w;
    for (let i = row + x0, e = row + x1; i <= e; i++) put(this, i, k);
  }

  _pt(x, y, k) {
    if (x < this._cx0 || x >= this._cx1 || y < this._cy0 || y >= this._cy1) return;
    put(this, y * this.w + x, k);
  }

  /** Brush dab of diameter t centred on (x, y). */
  _dot(x, y, t, k) {
    if (t <= 1) { this._pt(x, y, k); return; }
    const o = (t - 1) >> 1;
    const r = t / 2;
    for (let j = 0; j < t; j++) {
      const dy = j + 0.5 - r;
      const half = Math.sqrt(Math.max(0, r * r - dy * dy));
      this._span(x - o + Math.round(r - half), x - o + Math.round(r + half) - 1, y - o + j, k);
    }
  }

  _line(x0, y0, x1, y1, k, t) {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this._dot(x0, y0, t, k);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  /** Rows of single spans [lo[j], hi[j]] starting at row y0; outline = only the 1 px border. */
  _rows(y0, lo, hi, n, k, outline) {
    for (let j = 0; j < n; j++) {
      const a = lo[j];
      const b = hi[j];
      if (b < a) continue;
      if (!outline || j === 0 || j === n - 1) { this._span(a, b, y0 + j, k); continue; }
      const ia = Math.max(a + 1, lo[j - 1], lo[j + 1]);
      const ib = Math.min(b - 1, hi[j - 1], hi[j + 1]);
      if (ia > ib) this._span(a, b, y0 + j, k);
      else { this._span(a, ia - 1, y0 + j, k); this._span(ib + 1, b, y0 + j, k); }
    }
  }

  /** Region (default: whole surface) intersected with the clip rectangle -> [x0, y0, x1, y1), ints. */
  _region(x, y, w, h) {
    let x0 = x === undefined ? 0 : Math.round(x);
    let y0 = y === undefined ? 0 : Math.round(y);
    let x1 = w === undefined ? this.w : x0 + Math.round(w);
    let y1 = h === undefined ? this.h : y0 + Math.round(h);
    if (x0 < this._cx0) x0 = this._cx0;
    if (y0 < this._cy0) y0 = this._cy0;
    if (x1 > this._cx1) x1 = this._cx1;
    if (y1 > this._cy1) y1 = this._cy1;
    return [x0, y0, x1, y1];
  }

  // --- state and queries -------------------------------------------------------------------------------

  /**
   * Restrict every following drawing op to a rectangle (intersected with the surface). Call without
   * arguments to remove the restriction.
   * @param {number} [x] @param {number} [y] @param {number} [w] @param {number} [h]
   * @returns {this}
   */
  clip(x, y, w, h) {
    if (x === undefined) { this._cx0 = 0; this._cy0 = 0; this._cx1 = this.w; this._cy1 = this.h; return this; }
    x = Math.round(x); y = Math.round(y);
    this._cx0 = Math.max(0, x); this._cy0 = Math.max(0, y);
    this._cx1 = Math.min(this.w, x + Math.round(w)); this._cy1 = Math.min(this.h, y + Math.round(h));
    return this;
  }

  /**
   * Run fn(this) with the clip rectangle narrowed to (x, y, w, h), then restore the previous clip.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {(s: Surface) => void} fn
   * @returns {this}
   */
  clipped(x, y, w, h, fn) {
    const sv = [this._cx0, this._cy0, this._cx1, this._cy1];
    x = Math.round(x); y = Math.round(y);
    this._cx0 = Math.max(sv[0], x); this._cy0 = Math.max(sv[1], y);
    this._cx1 = Math.min(sv[2], x + Math.round(w)); this._cy1 = Math.min(sv[3], y + Math.round(h));
    try { fn(this); } finally { [this._cx0, this._cy0, this._cx1, this._cy1] = sv; }
    return this;
  }

  /** @returns {boolean} true if (x, y) is inside the surface and opaque. */
  opaque(x, y) {
    x = Math.round(x); y = Math.round(y);
    return x >= 0 && y >= 0 && x < this.w && y < this.h && this.albedo[(y * this.w + x) * 4 + 3] !== 0;
  }

  /** @returns {string|null} '#rrggbb' of the pixel, or null when it is transparent / outside. */
  colorAt(x, y) {
    if (!this.opaque(x, y)) return null;
    const p = (Math.round(y) * this.w + Math.round(x)) * 4;
    return packedHex((this.albedo[p] << 16) | (this.albedo[p + 1] << 8) | this.albedo[p + 2]);
  }

  /** @returns {number} height in px at (x, y) (0 outside the surface). */
  heightAt(x, y) {
    x = Math.round(x); y = Math.round(y);
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.height[y * this.w + x] : 0;
  }

  /**
   * Reset the whole surface (ignores the clip): transparent, no emission, height 0, gloss 0; then, if a mat
   * is given, fill everything with it.
   * @param {Mat} [m]
   * @returns {this}
   */
  clear(m) {
    this.albedo.fill(0); this.emissive.fill(0); this.height.fill(0); this.gloss.fill(0);
    return m === undefined ? this : this.rect(0, 0, this.w, this.h, m);
  }

  // --- primitives --------------------------------------------------------------------------------------

  /**
   * One pixel.
   * @param {number} x @param {number} y @param {Mat} m
   * @returns {this}
   */
  px(x, y, m) {
    this._pt(Math.round(x), Math.round(y), compile(m));
    return this;
  }

  /**
   * Horizontal line of `len` px starting at (x, y) and going right.
   * @param {number} x @param {number} y @param {number} len @param {Mat} m
   * @returns {this}
   */
  hline(x, y, len, m) {
    x = Math.round(x);
    this._span(x, x + Math.round(len) - 1, Math.round(y), compile(m));
    return this;
  }

  /**
   * Vertical line of `len` px starting at (x, y) and going down.
   * @param {number} x @param {number} y @param {number} len @param {Mat} m
   * @returns {this}
   */
  vline(x, y, len, m) {
    x = Math.round(x); y = Math.round(y);
    const k = compile(m);
    for (let j = 0, n = Math.round(len); j < n; j++) this._pt(x, y + j, k);
    return this;
  }

  /**
   * Filled rectangle.
   * @param {number} x  left @param {number} y  top @param {number} w @param {number} h @param {Mat} m
   * @returns {this}
   */
  rect(x, y, w, h, m) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const k = compile(m);
    if (k.skip) return this;
    for (let j = 0; j < h; j++) this._span(x, x + w - 1, y + j, k);
    return this;
  }

  /**
   * Rectangle outline drawn INSIDE (x, y, w, h).
   * @param {number} x @param {number} y @param {number} w @param {number} h @param {Mat} m
   * @param {number} [t]  thickness in px, default 1
   * @returns {this}
   */
  frame(x, y, w, h, m, t = 1) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const k = compile(m);
    if (k.skip || w <= 0 || h <= 0) return this;
    t = Math.max(1, Math.min(t, Math.ceil(Math.min(w, h) / 2)));
    for (let j = 0; j < h; j++) {
      if (j < t || j >= h - t) this._span(x, x + w - 1, y + j, k);
      else { this._span(x, x + t - 1, y + j, k); this._span(x + w - t, x + w - 1, y + j, k); }
    }
    return this;
  }

  /**
   * Rectangle with pixel-art rounded corners (r = 1 cuts one corner pixel, r = 2 a 2+1 step, ...).
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {number} r  corner radius in px (clamped to half the smaller side)
   * @param {Mat} m
   * @param {boolean} [outline]  true = only the 1 px border
   * @returns {this}
   */
  roundRect(x, y, w, h, r, m, outline = false) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const k = compile(m);
    if (k.skip || w <= 0 || h <= 0) return this;
    r = Math.max(0, Math.min(Math.round(r), Math.floor(Math.min(w, h) / 2)));
    const lo = new Int32Array(h);
    const hi = new Int32Array(h);
    for (let j = 0; j < h; j++) {
      const jj = Math.min(j, h - 1 - j);
      const inset = jj < r ? Math.ceil(r - Math.sqrt(r * r - (r - jj) * (r - jj)) - 1e-6) : 0;
      lo[j] = x + inset;
      hi[j] = x + w - 1 - inset;
    }
    this._rows(y, lo, hi, h, k, outline);
    return this;
  }

  /**
   * Ellipse inscribed in the box (x, y, w, h) - use this one when you need an EVEN diameter.
   * @param {number} x @param {number} y @param {number} w @param {number} h @param {Mat} m
   * @param {boolean} [outline]  true = only the 1 px border
   * @returns {this}
   */
  oval(x, y, w, h, m, outline = false) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const k = compile(m);
    if (k.skip || w <= 0 || h <= 0) return this;
    const lo = new Int32Array(h);
    const hi = new Int32Array(h);
    for (let j = 0; j < h; j++) {
      const dy = (j + 0.5 - h / 2) / (h / 2);
      const half = (w / 2) * Math.sqrt(Math.max(0, 1 - dy * dy));
      lo[j] = x + Math.round(w / 2 - half);
      hi[j] = x + Math.round(w / 2 + half) - 1;
    }
    this._rows(y, lo, hi, h, k, outline);
    return this;
  }

  /**
   * Ellipse centred on the pixel (cx, cy) with radii rx, ry: it covers (2 rx + 1) x (2 ry + 1) px.
   * @param {number} cx @param {number} cy @param {number} rx @param {number} ry @param {Mat} m
   * @param {boolean} [outline]
   * @returns {this}
   */
  ellipse(cx, cy, rx, ry, m, outline = false) {
    rx = Math.round(rx); ry = Math.round(ry);
    return this.oval(Math.round(cx) - rx, Math.round(cy) - ry, 2 * rx + 1, 2 * ry + 1, m, outline);
  }

  /**
   * Circle centred on the pixel (cx, cy): diameter 2 r + 1 px.
   * @param {number} cx @param {number} cy @param {number} r @param {Mat} m @param {boolean} [outline]
   * @returns {this}
   */
  circle(cx, cy, r, m, outline = false) { return this.ellipse(cx, cy, r, r, m, outline); }

  /**
   * Bresenham line from (x0, y0) to (x1, y1), both included.
   * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {Mat} m
   * @param {number} [thick]  brush diameter in px, default 1 (2 = 2x2 square, 4+ = round brush)
   * @returns {this}
   */
  line(x0, y0, x1, y1, m, thick = 1) {
    const k = compile(m);
    if (k.skip) return this;
    if (thick > 1) this._once(k);
    this._line(Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), k, Math.round(thick));
    return this;
  }

  /**
   * Connected line segments through a list of points.
   * @param {number[]|number[][]} pts  [x0, y0, x1, y1, ...] or [[x0, y0], [x1, y1], ...]
   * @param {Mat} m
   * @param {number} [thick]  brush diameter, default 1
   * @param {boolean} [closed]  also join the last point to the first
   * @returns {this}
   */
  polyline(pts, m, thick = 1, closed = false) {
    const p = flatPoints(pts);
    const k = this._once(compile(m));
    if (k.skip) return this;
    const n = p.length >> 1;
    for (let i = 0; i + 1 < n; i++) this._line(p[i * 2], p[i * 2 + 1], p[i * 2 + 2], p[i * 2 + 3], k, thick);
    if (closed && n > 2) this._line(p[n * 2 - 2], p[n * 2 - 1], p[0], p[1], k, thick);
    return this;
  }

  /**
   * Filled polygon (even-odd scanline fill). The vertices and the edges between them are included.
   * @param {number[]|number[][]} pts  [x0, y0, x1, y1, ...] or [[x0, y0], ...]
   * @param {Mat} m
   * @param {boolean} [outline]  true = only the 1 px outline
   * @returns {this}
   */
  poly(pts, m, outline = false) {
    const p = flatPoints(pts);
    const n = p.length >> 1;
    const k = this._once(compile(m));
    if (k.skip || n < 2) return this;
    if (!outline) {
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < n; i++) { y0 = Math.min(y0, p[i * 2 + 1]); y1 = Math.max(y1, p[i * 2 + 1]); }
      y0 = Math.max(y0, this._cy0);
      y1 = Math.min(y1, this._cy1 - 1);
      const xs = [];
      for (let y = y0; y <= y1; y++) {
        xs.length = 0;
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          const ya = p[i * 2 + 1];
          const yb = p[j * 2 + 1];
          if (ya === yb) continue;
          if (y >= Math.min(ya, yb) && y < Math.max(ya, yb)) xs.push(p[i * 2] + ((y - ya) * (p[j * 2] - p[i * 2])) / (yb - ya));
        }
        xs.sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i += 2) this._span(Math.ceil(xs[i] - 1e-9), Math.floor(xs[i + 1] + 1e-9), y, k);
      }
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this._line(p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1], k, 1);
    }
    return this;
  }

  /**
   * Filled triangle (vertices included).
   * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2
   * @param {Mat} m
   * @returns {this}
   */
  tri(x0, y0, x1, y1, x2, y2, m) { return this.poly([x0, y0, x1, y1, x2, y2], m); }

  /**
   * Per-pixel fill: calls fn for every pixel of the rectangle and draws the Mat it returns (null = skip).
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {(x: number, y: number) => Mat} fn  receives absolute surface coordinates
   * @returns {this}
   */
  fill(x, y, w, h, fn) {
    const [x0, y0, x1, y1] = this._region(x, y, w, h);
    const k = new CMat();
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const m = fn(px, py);
        if (m !== null && m !== undefined && m !== false) put(this, py * this.w + px, compile(m, k));
      }
    }
    return this;
  }

  /**
   * Quadratic Bezier curve from (x0, y0) to (x1, y1) with control point (cx, cy).
   * @param {number} x0 @param {number} y0 @param {number} cx @param {number} cy @param {number} x1 @param {number} y1
   * @param {Mat} m @param {number} [thick]  brush diameter, default 1
   * @returns {this}
   */
  bezier(x0, y0, cx, cy, x1, y1, m, thick = 1) {
    const n = Math.max(4, Math.ceil((Math.hypot(cx - x0, cy - y0) + Math.hypot(x1 - cx, y1 - cy)) / 3));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const u = 1 - t;
      pts.push(u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1);
    }
    return this.polyline(pts, m, thick);
  }

  /**
   * A hanging cable / garland between two points: a parabola that sags `drop` px below the straight line
   * at its middle.
   * @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1
   * @param {number} drop  sag in px (positive = down)
   * @param {Mat} m @param {number} [thick]  brush diameter, default 1
   * @returns {this}
   */
  sag(x0, y0, x1, y1, drop, m, thick = 1) {
    return this.bezier(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2 + 2 * drop, x1, y1, m, thick);
  }

  /**
   * Elliptical arc (outline). Angles in degrees: 0 = right (+x), 90 = DOWN, 180 = left, 270 = up; the arc
   * runs from a0 to a1 (a1 > a0 = clockwise on screen).
   * @param {number} cx @param {number} cy @param {number} rx @param {number} ry
   * @param {number} a0 @param {number} a1 @param {Mat} m @param {number} [thick]
   * @returns {this}
   */
  arc(cx, cy, rx, ry, a0, a1, m, thick = 1) { return this.spiral(cx, cy, rx, rx, a0, a1, m, thick, ry / (rx || 1)); }

  /**
   * Spiral / volute: like arc() but the radius changes linearly from r0 (at angle a0) to r1 (at angle a1).
   * Wrought-iron scrolls: e.g. spiral(cx, cy, 6, 1, 0, 540, iron).
   * @param {number} cx @param {number} cy @param {number} r0 @param {number} r1
   * @param {number} a0  start angle, degrees (0 = right, 90 = down) @param {number} a1  end angle
   * @param {Mat} m @param {number} [thick]
   * @param {number} [squash]  y radius / x radius, default 1
   * @returns {this}
   */
  spiral(cx, cy, r0, r1, a0, a1, m, thick = 1, squash = 1) {
    const len = (Math.abs(a1 - a0) * Math.PI / 180) * Math.max(Math.abs(r0), Math.abs(r1), 1);
    const n = Math.max(6, Math.ceil(len / 1.5));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const a = (a0 + (a1 - a0) * t) * Math.PI / 180;
      const r = r0 + (r1 - r0) * t;
      pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * squash);
    }
    return this.polyline(pts, m, thick);
  }

  /**
   * Draw a small piece of hand-drawn ASCII pixel art: one string per row, one character per pixel.
   * @param {number} x  left @param {number} y  top
   * @param {string[]|string} rows  array of strings, or one string with '\n' between rows (rows are trimmed,
   *        empty rows are dropped). '.' and ' ' are always "skip".
   * @param {Object<string, Mat>} legend  Mat for each character, e.g. { '#': PAL.iron[1], o: { c: '#fff', e: '#fc8' } }
   * @param {{flipX?: boolean, flipY?: boolean}} [o]
   * @returns {this}
   */
  art(x, y, rows, legend, o = {}) {
    x = Math.round(x); y = Math.round(y);
    if (typeof rows === 'string') rows = rows.split('\n').map((r) => r.trim()).filter((r) => r.length > 0);
    const ks = Object.create(null);
    const H = rows.length;
    for (let j = 0; j < H; j++) {
      const row = rows[o.flipY ? H - 1 - j : j];
      const W = row.length;
      for (let i = 0; i < W; i++) {
        const ch = row[o.flipX ? W - 1 - i : i];
        if (ch === '.' || ch === ' ') continue;
        let k = ks[ch];
        if (k === undefined) {
          if (!(ch in legend)) throw new Error(`pix.art: character "${ch}" is not in the legend`);
          k = ks[ch] = compile(legend[ch]);
        }
        this._pt(x + i, y + j, k);
      }
    }
    return this;
  }

  /**
   * Layout helper for brick / block / tile courses: calls fn once per brick of a running bond that covers the
   * rectangle. Each brick cell is clipped to the rectangle; draw the brick INSIDE its cell and leave the gap
   * for the joint yourself (e.g. rect(cx, cy, cw - 1, ch - 1, ...)).
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {number} bw  brick cell width (brick + joint) @param {number} bh  course height (brick + joint)
   * @param {(cx: number, cy: number, cw: number, ch: number, col: number, row: number, rnd: number) => void} fn
   *        cx, cy, cw, ch = the clipped cell; col / row = brick indices; rnd = stable random 0..1 per brick
   * @param {{offset?: number, seed?: number}} [o]  offset: shift of odd courses as a fraction of bw
   *        (default 0.5 = running bond, 0 = stacked); seed for rnd
   * @returns {this}
   */
  bricks(x, y, w, h, bw, bh, fn, o = {}) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const off = Math.round(bw * (o.offset === undefined ? 0.5 : o.offset));
    const seed = o.seed || 0;
    for (let row = 0, cy = y; cy < y + h; row++, cy += bh) {
      const ch = Math.min(bh, y + h - cy);
      let cx = x - (row & 1 ? off : 0);
      for (let col = 0; cx < x + w; col++, cx += bw) {
        const a = Math.max(cx, x);
        const b = Math.min(cx + bw, x + w);
        if (b > a) fn(a, cy, b - a, ch, col, row, hash2(col, row, seed));
      }
    }
    return this;
  }

  // --- dither, gradients, textures ---------------------------------------------------------------------

  /**
   * Ordered dither of two mats over a rectangle.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {Mat} matA  drawn where the pattern says "A" (null = leave those pixels alone)
   * @param {Mat} matB  drawn where the pattern says "B" (null = leave alone)
   * @param {number|((x: number, y: number) => number)} t  proportion of B, 0..1 (0 = all A, 0.5 = half, 1 = all B);
   *        a function receives absolute pixel coordinates
   * @param {{pattern?: string, seed?: number, ox?: number, oy?: number}} [o]  pattern: see PATTERNS (default
   *        'bayer4'); seed: for 'noise'; ox / oy: shift of the pattern (patterns are anchored to the surface
   *        origin so neighbouring dithers line up)
   * @returns {this}
   */
  dither(x, y, w, h, matA, matB, t, o = {}) {
    const [x0, y0, x1, y1] = this._region(x, y, w, h);
    const ka = compile(matA);
    const kb = compile(matB);
    const pat = getPattern(o.pattern);
    const ox = o.ox | 0;
    const oy = o.oy | 0;
    const seed = o.seed | 0;
    const isFn = typeof t === 'function';
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const tv = isFn ? t(px, py) : t;
        put(this, py * this.w + px, tv > thresh(pat, px + ox, py + oy, seed) ? kb : ka);
      }
    }
    return this;
  }

  /**
   * Stepped gradient: the rectangle is split into one band per ramp entry, optionally with dithered
   * transitions. The ramp entries are Mats, so this also makes shading falloffs: e.g.
   * gradient(x, y, w, 6, [{ sh: -2 }, { sh: -1 }, null], { dither: 1 }) = soft shadow under a ledge.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {Mat[]} rampMats  2 or more Mats (colours of a PAL ramp, or any Mats; null entries leave pixels alone)
   * @param {{dir?: 'down'|'up'|'right'|'left', t?: (x: number, y: number) => number, dither?: number,
   *          pattern?: string, seed?: number}} [o]
   *        dir: direction in which the ramp runs from its first to its last entry (default 'down');
   *        t: custom parameter function (absolute px -> 0..1) instead of dir, e.g. radial distance;
   *        dither: 0 = hard bands (default), 1 = fully dithered transitions, in between = partly; pattern: see PATTERNS
   * @returns {this}
   */
  gradient(x, y, w, h, rampMats, o = {}) {
    const rx = Math.round(x);
    const ry = Math.round(y);
    const rw = Math.max(1, Math.round(w));
    const rh = Math.max(1, Math.round(h));
    const [x0, y0, x1, y1] = this._region(x, y, w, h);
    const ks = rampMats.map((m) => compile(m));
    const n = ks.length;
    const d = o.dither === true ? 1 : +o.dither || 0;
    const pat = getPattern(o.pattern);
    const seed = o.seed | 0;
    const dir = o.dir || 'down';
    const tf = o.t;
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        let t;
        if (tf) t = tf(px, py);
        else if (dir === 'down') t = (py - ry + 0.5) / rh;
        else if (dir === 'up') t = 1 - (py - ry + 0.5) / rh;
        else if (dir === 'right') t = (px - rx + 0.5) / rw;
        else t = 1 - (px - rx + 0.5) / rw;
        put(this, py * this.w + px, ks[rampIndex(n, t, d, thresh(pat, px, py, seed))]);
      }
    }
    return this;
  }

  /**
   * Soft ambient-occlusion band: shades what is already there, strongest at one side of the rectangle and
   * fading out with dither towards the opposite side. For the gentle baked AO under ledges, sills, in corners.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {{from?: 'top'|'bottom'|'left'|'right', steps?: number, dither?: number, pattern?: string}} [o]
   *        from: the dark side (default 'top'); steps: tone steps at the dark side (default 1.5, positive = darker);
   *        dither: 0..1 (default 0.7)
   * @returns {this}
   */
  ao(x, y, w, h, o = {}) {
    const s = o.steps === undefined ? 1.5 : o.steps;
    const dir = { top: 'down', bottom: 'up', left: 'right', right: 'left' }[o.from || 'top'];
    return this.gradient(x, y, w, h, [{ sh: -s, atop: true }, { sh: -s / 2, atop: true }, null],
      { dir, dither: o.dither === undefined ? 0.7 : o.dither, pattern: o.pattern });
  }

  /**
   * Organic tone patches: fractal noise mapped onto a ramp of Mats (clusters, not per-pixel noise).
   * Entries may be null to leave pixels untouched, e.g. noise(x, y, w, h, [null, null, { sh: -1 }]) darkens
   * about a third of the area in patches.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {Mat[]} rampMats  2 or more Mats, low noise -> first entry
   * @param {{scale?: number, sx?: number, sy?: number, octaves?: number, seed?: number, dither?: number,
   *          contrast?: number, bias?: number, pattern?: string}} [o]
   *        scale: size of the largest patches in px (default 8; sx / sy override it per axis: sy > sx gives
   *        vertical streaks); octaves: default 2; seed: default 1; dither: 0..1 dithered band edges (default 0);
   *        contrast: default 1 (higher = more of the extreme entries); bias: -1..1 shifts towards the first
   *        (negative) or last (positive) entries
   * @returns {this}
   */
  noise(x, y, w, h, rampMats, o = {}) {
    const [x0, y0, x1, y1] = this._region(x, y, w, h);
    const ks = rampMats.map((m) => compile(m));
    const n = ks.length;
    const sx = o.sx || o.scale || 8;
    const sy = o.sy || o.scale || 8;
    const oct = o.octaves || 2;
    const seed = o.seed === undefined ? 1 : o.seed;
    const d = +o.dither || 0;
    const con = (o.contrast === undefined ? 1 : o.contrast) * 2.4;
    const bias = (o.bias || 0) * 0.5 + 0.5;
    const pat = getPattern(o.pattern);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const t = (fbm2(px / sx, py / sy, oct, seed) - 0.5) * con + bias;
        put(this, py * this.w + px, ks[rampIndex(n, clamp01(t), d, thresh(pat, px, py, seed))]);
      }
    }
    return this;
  }

  /**
   * Sprinkle small pixel clusters (grit, pores, chipped paint, leaves, stars).
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {Mat} m
   * @param {{density?: number, seed?: number, size?: number}} [o]  density: clusters per pixel (default 0.03);
   *        seed: default 1; size: largest cluster in px, 1..4 (default 1: single pixels; 2-4 mixes dots,
   *        2 px dashes, L shapes and 2x2 blocks)
   * @returns {this}
   */
  speckle(x, y, w, h, m, o = {}) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const k = this._once(compile(m));
    if (k.skip || w <= 0 || h <= 0) return this;
    const rnd = mulberry32(o.seed === undefined ? 1 : o.seed);
    const size = Math.max(1, Math.min(4, o.size || 1));
    const count = Math.round((o.density === undefined ? 0.03 : o.density) * w * h);
    for (let i = 0; i < count; i++) {
      const px = x + Math.floor(rnd() * w);
      const py = y + Math.floor(rnd() * h);
      const s = 1 + Math.floor(rnd() * size);
      const v = rnd();
      this._pt(px, py, k);
      if (s >= 2) { if (v < 0.5) this._pt(px + 1, py, k); else this._pt(px, py + 1, k); }
      if (s >= 3) { if (v < 0.25 || v >= 0.75) this._pt(px + 1, py + 1, k); else this._pt(px - 1, py, k); }
      if (s >= 4) { this._pt(px + 1, py, k); this._pt(px, py + 1, k); }
    }
    return this;
  }

  /**
   * Drip streak running DOWN from (x, y): damp under a sill, rust below a bolt, dirt below a vent. The streak
   * wobbles, tapers and breaks up towards its end.
   * @param {number} x  centre of the streak at its top @param {number} y  top
   * @param {number} length  length in px
   * @param {{width?: number, mat?: Mat, seed?: number, wobble?: number, taper?: number, fade?: number}} [o]
   *        width: width at the top in px (default 3); mat: default { sh: -1, atop: true } (darkens what is
   *        there); seed: default 1; wobble: sideways wander in px (default 1); taper: 0 = constant width ..
   *        1 = ends in a point (default 0.8); fade: fraction of the length that breaks up in dither (default 0.5)
   * @returns {this}
   */
  stain(x, y, length, o = {}) {
    x = Math.round(x); y = Math.round(y); length = Math.round(length);
    const k = compile(o.mat === undefined ? { sh: -1, atop: true } : o.mat);
    if (k.skip || length <= 0) return this;
    const width = o.width === undefined ? 3 : o.width;
    const seed = o.seed === undefined ? 1 : o.seed;
    const wob = o.wobble === undefined ? 1 : o.wobble;
    const taper = o.taper === undefined ? 0.8 : o.taper;
    const fade = o.fade === undefined ? 0.5 : o.fade;
    for (let j = 0; j < length; j++) {
      const t = (j + 0.5) / length;
      const wv = width * (1 - taper * Math.pow(t, 1.4)) * (0.75 + 0.5 * valueNoise2(j / 5, seed * 7.1, seed));
      const c = x + (valueNoise2(j / 9, seed * 3.3 + 40, seed) - 0.5) * 2 * wob * Math.min(1, t * 3);
      const a = Math.round(c - wv / 2);
      const b = Math.max(a, Math.round(c + wv / 2) - 1);
      const keep = fade > 0 ? clamp01((1 - t) / fade) : 1;
      if (keep >= 1) this._span(a, b, y + j, k);
      else {
        // break up into vertical dashes (noise stretched along the streak), not into a regular dither
        for (let px = a; px <= b; px++) if (keep > 0.12 + 0.88 * valueNoise2(px * 0.83 + seed * 1.7, j / 3.2, seed + 5)) this._pt(px, y + j, k);
      }
    }
    return this;
  }

  /**
   * Organic blob with a noisy outline: damp patches, repaired plaster, moss, puddles, foliage masses.
   * @param {number} cx  centre @param {number} cy @param {number} rx  radii in px @param {number} ry
   * @param {Mat} m
   * @param {{seed?: number, rough?: number, scale?: number, dither?: number, pattern?: string}} [o]
   *        seed: default 1; rough: how irregular the outline is, 0 = ellipse .. 1 = very ragged (default 0.5);
   *        scale: size of the outline lobes in px (default: a third of the larger radius, at least 3);
   *        dither: 0 = hard edge (default) .. 1 = the whole blob dissolves outwards in dither
   * @returns {this}
   */
  blotch(cx, cy, rx, ry, m, o = {}) {
    const k = compile(m);
    if (k.skip) return this;
    const seed = o.seed === undefined ? 1 : o.seed;
    const rough = o.rough === undefined ? 0.5 : o.rough;
    const sc = o.scale || Math.max(3, Math.max(rx, ry) / 3);
    const d = +o.dither || 0;
    const pat = getPattern(o.pattern);
    const m1 = 1 + rough * 0.6;
    const [x0, y0, x1, y1] = this._region(cx - rx * m1 - 1, cy - ry * m1 - 1, rx * m1 * 2 + 3, ry * m1 * 2 + 3);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const dx = (px - cx) / rx;
        const dy = (py - cy) / ry;
        const dist = Math.sqrt(dx * dx + dy * dy) + (fbm2(px / sc, py / sc, 2, seed) - 0.5) * 2.2 * rough;
        if (dist >= 1) continue;
        if (d > 0 && (1 - dist) / d < thresh(pat, px, py, seed)) continue;
        put(this, py * this.w + px, k);
      }
    }
    return this;
  }

  /**
   * Call fn at `count` random positions inside a rectangle (place leaves, rivets, flowers, stars ...).
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {number} count @param {number} seed
   * @param {(x: number, y: number, rnd: () => number, i: number) => void} fn  integer position, the RNG (for
   *        further per-item variation) and the item index
   * @returns {this}
   */
  scatter(x, y, w, h, count, seed, fn) {
    const rnd = mulberry32(seed);
    for (let i = 0; i < count; i++) {
      const px = Math.round(x) + Math.floor(rnd() * w);
      const py = Math.round(y) + Math.floor(rnd() * h);
      fn(px, py, rnd, i);
    }
    return this;
  }

  // --- edge and tone operations on existing pixels -----------------------------------------------------

  /**
   * Outline the silhouette (the border between opaque and transparent pixels).
   * @param {Mat} m
   * @param {{where?: 'outside'|'inside', sides?: string|{top?: boolean, left?: boolean, bottom?: boolean, right?: boolean},
   *          diagonal?: boolean, edge?: boolean, x?: number, y?: number, w?: number, h?: number}} [o]
   *        where: 'outside' (default) paints the transparent pixels that touch the shape (the sprite grows by
   *        1 px), 'inside' repaints the outermost opaque pixels; sides: which sides of the shape get the line,
   *        a string of the letters t l b r or an object (default: all four) - 'br' = the classic selective
   *        dark line on the bottom / right; diagonal: also pixels that touch only by a corner (default false);
   *        edge: treat the area beyond the surface border as transparent (default true); x, y, w, h: region
   * @returns {this}
   */
  outline(m, o = {}) {
    const k = compile(m);
    if (k.skip) return this;
    const [x0, y0, x1, y1] = this._region(o.x, o.y, o.w, o.h);
    const W = this.w;
    const H = this.h;
    const A = this.albedo;
    const inside = o.where === 'inside';
    const sides = sideMask(o.sides);
    const diag = !!o.diagonal;
    const beyond = o.edge === false ? 1 : 0;
    const op = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) op[i] = A[i * 4 + 3] ? 1 : 0;
    const O = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? beyond : op[y * W + x]);
    const T = sides & 1; const L = sides & 2; const B = sides & 4; const R = sides & 8;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * W + x;
        let hit;
        if (inside) {
          if (!op[i]) continue;
          hit = (T && !O(x, y - 1)) || (L && !O(x - 1, y)) || (B && !O(x, y + 1)) || (R && !O(x + 1, y))
            || (diag && ((T && L && !O(x - 1, y - 1)) || (T && R && !O(x + 1, y - 1)) || (B && L && !O(x - 1, y + 1)) || (B && R && !O(x + 1, y + 1))));
        } else {
          if (op[i]) continue;
          hit = (T && O(x, y + 1)) || (L && O(x + 1, y)) || (B && O(x, y - 1)) || (R && O(x - 1, y))
            || (diag && ((T && L && O(x + 1, y + 1)) || (T && R && O(x - 1, y + 1)) || (B && L && O(x + 1, y - 1)) || (B && R && O(x - 1, y - 1))));
        }
        if (hit) put(this, i, k);
      }
    }
    return this;
  }

  /**
   * The selective 1 px edge treatment: lighten the top / left edges and darken the bottom / right edges.
   * by 'alpha' (default) works on the silhouette; by 'height' works on the RELIEF: a pixel is an edge
   * where its neighbour is lower by more than `min` px (or transparent), so raised frames, panels, bricks and
   * pipes get their light and dark lines automatically after you have painted colour and height.
   * Pixels that are both a light and a dark edge (outer corners, 1 px lines) are left unchanged.
   * @param {{top?: number|Mat, left?: number|Mat, bottom?: number|Mat, right?: number|Mat, by?: 'alpha'|'height',
   *          min?: number, edge?: boolean, x?: number, y?: number, w?: number, h?: number}} [o]
   *        top / left / bottom / right: tone steps (number, as in Mat.sh) or a Mat, 0 / false = off
   *        (defaults: top 1, left 1, bottom -1, right -1); min: height difference that counts as an edge
   *        (default 0.5 px); edge: whether the surface border counts as an edge (default: true for 'alpha',
   *        false for 'height'); x, y, w, h: region (default: whole surface)
   * @returns {this}
   */
  highlightEdges(o = {}) {
    const [x0, y0, x1, y1] = this._region(o.x, o.y, o.w, o.h);
    const W = this.w;
    const Hh = this.h;
    const A = this.albedo;
    const Hm = this.height;
    const byH = o.by === 'height';
    const min = o.min === undefined ? 0.5 : o.min;
    const border = o.edge === undefined ? !byH : !!o.edge;
    const side = (v, def) => {
      if (v === undefined) v = def;
      if (!v) return null;
      return compile(typeof v === 'number' ? { sh: v, atop: true } : v);
    };
    const kt = side(o.top, 1);
    const kl = side(o.left, 1);
    const kb = side(o.bottom, -1);
    const kr = side(o.right, -1);
    const lower = (i, x, y) => {
      if (x < 0 || y < 0 || x >= W || y >= Hh) return border;
      const j = y * W + x;
      if (!A[j * 4 + 3]) return true;
      return byH && Hm[j] < Hm[i] - min;
    };
    const rw = x1 - x0;
    const rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return this;
    const code = new Uint8Array(rw * rh);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * W + x;
        if (!A[i * 4 + 3]) continue;
        code[(y - y0) * rw + (x - x0)] = (lower(i, x, y - 1) ? 1 : 0) | (lower(i, x - 1, y) ? 2 : 0) | (lower(i, x, y + 1) ? 4 : 0) | (lower(i, x + 1, y) ? 8 : 0);
      }
    }
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const c = code[(y - y0) * rw + (x - x0)];
        if (!c) continue;
        const light = (c & 1 && kt) || (c & 2 && kl);
        const dark = (c & 4 && kb) || (c & 8 && kr);
        if (light && dark) continue;
        const k = light || dark;
        if (k) put(this, y * W + x, k);
      }
    }
    return this;
  }

  /**
   * Gentle baked ambient occlusion from the RELIEF: darken every opaque pixel that sits at the foot of a
   * higher neighbour (the wall next to a pipe, a frame or a ledge; the bottom of a groove). Run it once
   * after the heights are painted.
   * @param {{steps?: number, min?: number, sides?: string|Object, x?: number, y?: number, w?: number, h?: number}} [o]
   *        steps: how much darker, in tone steps (default 1); min: height difference that occludes (default
   *        1 px); sides: where the higher neighbour may be - letters t l b r or an object (default all four;
   *        'tl' darkens only pixels below / right of a protrusion); x, y, w, h: region (default: whole surface)
   * @returns {this}
   */
  occlude(o = {}) {
    const [x0, y0, x1, y1] = this._region(o.x, o.y, o.w, o.h);
    const W = this.w;
    const Hh = this.h;
    const Hm = this.height;
    const min = o.min === undefined ? 1 : o.min;
    const sides = sideMask(o.sides);
    const k = compile({ sh: -(o.steps === undefined ? 1 : o.steps), atop: true });
    const hits = [];
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * W + x;
        const lim = Hm[i] + min;
        if ((sides & 1 && y > 0 && Hm[i - W] > lim) || (sides & 2 && x > 0 && Hm[i - 1] > lim)
          || (sides & 4 && y < Hh - 1 && Hm[i + W] > lim) || (sides & 8 && x < W - 1 && Hm[i + 1] > lim)) hits.push(i);
      }
    }
    for (let j = 0; j < hits.length; j++) put(this, hits[j], k);
    return this;
  }

  /**
   * Shade the existing pixels of a rectangle by tone steps with hue shift (negative = darker / bluer,
   * positive = lighter / warmer). Same as rect(x, y, w, h, { sh: steps, atop: true }); remember that every
   * primitive accepts { sh } so you can shade ellipses, polygons, dithers and blotches too.
   * @param {number} x @param {number} y @param {number} w @param {number} h @param {number} steps
   * @returns {this}
   */
  shade(x, y, w, h, steps) { return this.rect(x, y, w, h, { sh: steps, atop: true }); }

  /**
   * Mix a colour into the existing pixels of a rectangle.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {Colour} colour @param {number} [amount]  0..1, default 0.5
   * @returns {this}
   */
  tint(x, y, w, h, colour, amount = 0.5) { return this.rect(x, y, w, h, { c: colour, a: amount, atop: true }); }

  /**
   * Replace one exact colour: every opaque pixel of colour `from` is drawn with the Mat `to`.
   * @param {Colour} from
   * @param {Mat} to
   * @param {{x?: number, y?: number, w?: number, h?: number}} [o]  region (default: whole surface)
   * @returns {this}
   */
  replace(from, to, o = {}) {
    const [x0, y0, x1, y1] = this._region(o.x, o.y, o.w, o.h);
    const f = pack(from);
    const fr = (f >> 16) & 255; const fg = (f >> 8) & 255; const fb = f & 255;
    const k = compile(to);
    const A = this.albedo;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const p = (y * this.w + x) * 4;
        if (A[p + 3] && A[p] === fr && A[p + 1] === fg && A[p + 2] === fb) put(this, p >> 2, k);
      }
    }
    return this;
  }

  /**
   * Visit every pixel (opaque or not) of a region; draw the Mat returned by fn (null / undefined = leave).
   * @param {(x: number, y: number, r: number, g: number, b: number, a: number, i: number) => Mat} fn
   *        r, g, b, a = current albedo bytes (a is 0 or 255); i = pixel index (y * w + x) for direct access
   *        to this.height[i], this.gloss[i], this.emissive[3 * i]
   * @param {{x?: number, y?: number, w?: number, h?: number}} [o]  region (default: whole surface)
   * @returns {this}
   */
  eachPixel(fn, o = {}) {
    const [x0, y0, x1, y1] = this._region(o.x, o.y, o.w, o.h);
    const A = this.albedo;
    const k = new CMat();
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * this.w + x;
        const p = i * 4;
        const m = fn(x, y, A[p], A[p + 1], A[p + 2], A[p + 3], i);
        if (m !== null && m !== undefined && m !== false) put(this, i, compile(m, k));
      }
    }
    return this;
  }

  // --- height tools ------------------------------------------------------------------------------------

  /** Combine value v into the height of pixel i. mode: 0 add, 1 set (base + v), 2 max(base + v). */
  _h(i, v, mode, base) {
    const H = this.height;
    if (mode === 0) H[i] += v;
    else if (mode === 1) H[i] = base + v;
    else if (H[i] < base + v) H[i] = base + v;
  }

  /**
   * Raise (or sink) a rectangle with bevelled edges - HEIGHT ONLY, colours are untouched.
   * axis 'both' = a plate / panel / brick; axis 'x' = profile across x only = a VERTICAL pipe or column;
   * axis 'y' = a HORIZONTAL pipe, rail or moulding. Negative depth (or inset: true) sinks a recess.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {{depth?: number, width?: number, profile?: 'round'|'linear'|'smooth'|'flat', axis?: 'both'|'x'|'y',
   *          inset?: boolean, mode?: 'add'|'set'|'max', base?: number, atop?: boolean}} [o]
   *        depth: height of the plateau in px (default 1); width: width of the bevel in px (default 2 for
   *        'both'; half the thickness for 'x' / 'y', i.e. a full half-round); profile: shape of the bevel
   *        (default 'round' = quarter circle; 'flat' = vertical walls); inset: negate depth; mode: 'add'
   *        (default) adds to the existing relief, 'set' writes base + bevel, 'max' keeps whichever is higher;
   *        base: reference height for 'set' / 'max' (default 0); atop: only opaque pixels
   * @returns {this}
   */
  bevel(x, y, w, h, o = {}) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const axis = o.axis || 'both';
    let depth = o.depth === undefined ? 1 : o.depth;
    if (o.inset) depth = -depth;
    const bw = o.width === undefined ? (axis === 'x' ? w / 2 : axis === 'y' ? h / 2 : 2) : Math.max(0.01, o.width);
    const mode = o.mode === 'set' ? 1 : o.mode === 'max' ? 2 : 0;
    const base = o.base || 0;
    const [x0, y0, x1, y1] = this._region(x, y, w, h);
    const A = this.albedo;
    for (let py = y0; py < y1; py++) {
      const dy = Math.min(py - y + 0.5, y + h - py - 0.5);
      for (let px = x0; px < x1; px++) {
        const i = py * this.w + px;
        if (o.atop && !A[i * 4 + 3]) continue;
        const dx = Math.min(px - x + 0.5, x + w - px - 0.5);
        const d = axis === 'x' ? dx : axis === 'y' ? dy : Math.min(dx, dy);
        this._h(i, depth * profile(o.profile, d / bw), mode, base);
      }
    }
    return this;
  }

  /**
   * Elliptical dome (or pit with negative depth) - HEIGHT ONLY. Studs, rivets, knobs, bosses, dents.
   * @param {number} cx  centre pixel @param {number} cy @param {number} rx  radii in px @param {number} ry
   * @param {{depth?: number, mode?: 'add'|'set'|'max', base?: number}} [o]  depth: height at the centre
   *        (default: the smaller radius = a hemisphere); mode / base: as in bevel()
   * @returns {this}
   */
  dome(cx, cy, rx, ry, o = {}) {
    cx = Math.round(cx); cy = Math.round(cy);
    const depth = o.depth === undefined ? Math.min(rx, ry) : o.depth;
    const mode = o.mode === 'set' ? 1 : o.mode === 'max' ? 2 : 0;
    const base = o.base || 0;
    const ax = rx + 0.5;
    const ay = ry + 0.5;
    const [x0, y0, x1, y1] = this._region(cx - Math.ceil(rx), cy - Math.ceil(ry), 2 * Math.ceil(rx) + 1, 2 * Math.ceil(ry) + 1);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const d2 = ((px - cx) / ax) ** 2 + ((py - cy) / ay) ** 2;
        if (d2 < 1) this._h(py * this.w + px, depth * Math.sqrt(1 - d2), mode, base);
      }
    }
    return this;
  }

  /**
   * Pillow bevel from the silhouette: every opaque pixel is raised according to its distance to the nearest
   * transparent pixel. Gives characters, props and foliage rounded, rim-light-friendly normals.
   * @param {{depth?: number, width?: number, profile?: 'round'|'linear'|'smooth', mode?: 'add'|'set'|'max',
   *          base?: number, edge?: boolean, x?: number, y?: number, w?: number, h?: number}} [o]
   *        depth: height reached at `width` px from the silhouette (default 3); width: default 4;
   *        profile: default 'round'; mode / base: as in bevel() (default 'add'); edge: the surface border
   *        counts as silhouette (default true); x, y, w, h: region to write (default: whole surface)
   * @returns {this}
   */
  heightFromAlpha(o = {}) {
    const depth = o.depth === undefined ? 3 : o.depth;
    const width = Math.max(0.01, o.width === undefined ? 4 : o.width);
    const mode = o.mode === 'set' ? 1 : o.mode === 'max' ? 2 : 0;
    const base = o.base || 0;
    const edge = o.edge !== false;
    const [x0, y0, x1, y1] = this._region(o.x, o.y, o.w, o.h);
    if (x1 <= x0 || y1 <= y0) return this;
    const m = Math.ceil(width) + 2;
    const ex0 = Math.max(0, x0 - m);
    const ey0 = Math.max(0, y0 - m);
    const ex1 = Math.min(this.w, x1 + m);
    const ey1 = Math.min(this.h, y1 + m);
    const ew = ex1 - ex0 + 2;
    const eh = ey1 - ey0 + 2;
    const BIG = 1e6;
    const D = new Float32Array(ew * eh).fill(BIG);
    const A = this.albedo;
    const out = edge ? 0 : BIG;
    for (let j = 0; j < eh; j++) {
      for (let i = 0; i < ew; i++) {
        const sx = ex0 + i - 1;
        const sy = ey0 + j - 1;
        if (sx < 0 || sy < 0 || sx >= this.w || sy >= this.h) D[j * ew + i] = out;
        else if (i === 0 || j === 0 || i === ew - 1 || j === eh - 1) D[j * ew + i] = BIG;
        else if (!A[(sy * this.w + sx) * 4 + 3]) D[j * ew + i] = 0;
      }
    }
    const S = Math.SQRT2;
    for (let j = 1; j < eh - 1; j++) {
      for (let i = 1; i < ew - 1; i++) {
        const q = j * ew + i;
        let d = D[q];
        if (d === 0) continue;
        d = Math.min(d, D[q - 1] + 1, D[q - ew] + 1, D[q - ew - 1] + S, D[q - ew + 1] + S);
        D[q] = d;
      }
    }
    for (let j = eh - 2; j >= 1; j--) {
      for (let i = ew - 2; i >= 1; i--) {
        const q = j * ew + i;
        let d = D[q];
        if (d === 0) continue;
        d = Math.min(d, D[q + 1] + 1, D[q + ew] + 1, D[q + ew + 1] + S, D[q + ew - 1] + S);
        D[q] = d;
      }
    }
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const d = D[(py - ey0 + 1) * ew + (px - ex0 + 1)];
        if (d > 0) this._h(py * this.w + px, depth * profile(o.profile, (d - 0.5) / width), mode, base);
      }
    }
    return this;
  }

  /**
   * Add roughness to the height channel (rough plaster, stone, bark, asphalt). Colours are untouched.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {{amp?: number, scale?: number, octaves?: number, seed?: number, grain?: number, atop?: boolean}} [o]
   *        amp: amplitude of the smooth bumps in px, +- (default 0.4); scale: bump size in px (default 3);
   *        octaves: default 2; seed: default 1; grain: amplitude of per-pixel grit in px (default 0);
   *        atop: only opaque pixels (default true)
   * @returns {this}
   */
  heightNoise(x, y, w, h, o = {}) {
    const [x0, y0, x1, y1] = this._region(x, y, w, h);
    const amp = o.amp === undefined ? 0.4 : o.amp;
    const sc = o.scale || 3;
    const oct = o.octaves || 2;
    const seed = o.seed === undefined ? 1 : o.seed;
    const grain = o.grain || 0;
    const atop = o.atop !== false;
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const i = py * this.w + px;
        if (atop && !this.albedo[i * 4 + 3]) continue;
        let v = (fbm2(px / sc, py / sc, oct, seed) - 0.5) * 2.4 * amp;
        if (grain) v += (hash2(px, py, seed + 77) - 0.5) * 2 * grain;
        this.height[i] += v;
      }
    }
    return this;
  }

  /**
   * Cheap relief from the painting itself: lighter pixels are raised, darker ones sunk (joints, cracks and
   * painted detail get a little depth for free). Adds (luminance - 0.5) * depth to the height of opaque pixels.
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @param {{depth?: number}} [o]  depth in px between black and white (default 1)
   * @returns {this}
   */
  heightFromTone(x, y, w, h, o = {}) {
    const [x0, y0, x1, y1] = this._region(x, y, w, h);
    const depth = o.depth === undefined ? 1 : o.depth;
    const A = this.albedo;
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const p = (py * this.w + px) * 4;
        if (A[p + 3]) this.height[p >> 2] += ((0.2126 * A[p] + 0.7152 * A[p + 1] + 0.0722 * A[p + 2]) / 255 - 0.5) * depth;
      }
    }
    return this;
  }

  /**
   * Build the normal map from the height channel (Sobel filter) into this.normals. toSprite() calls this
   * itself, so you only need it to change the strength: buildNormals({ strength: 1.5 }) is remembered.
   * Convention (SpriteData contract): x = right, y = UP on screen, flat = (128, 128); with H(x, yDown) the
   * normal is normalize(-dH/dx, +dH/dyDown, 1 / strength): the upper rim of a dome faces up, its left rim
   * faces left. Transparent pixels keep whatever height they have (0 by default), so a raised sprite gets
   * outward-facing normals along its silhouette.
   * @param {{strength?: number}} [o]  strength: 1 = geometrically true relief (default: this.normalStrength)
   * @returns {this}
   */
  buildNormals(o = {}) {
    if (o.strength !== undefined) this.normalStrength = o.strength;
    const s = this.normalStrength / 8;
    const { w, h } = this;
    const H = this.height;
    const N = this.normals && this.normals.length === w * h * 2 ? this.normals : new Uint8Array(w * h * 2);
    for (let y = 0; y < h; y++) {
      const r0 = (y > 0 ? y - 1 : 0) * w;
      const r1 = y * w;
      const r2 = (y < h - 1 ? y + 1 : y) * w;
      for (let x = 0; x < w; x++) {
        const xl = x > 0 ? x - 1 : 0;
        const xr = x < w - 1 ? x + 1 : x;
        const gx = (H[r0 + xr] + 2 * H[r1 + xr] + H[r2 + xr] - H[r0 + xl] - 2 * H[r1 + xl] - H[r2 + xl]) * s;
        const gy = (H[r2 + xl] + 2 * H[r2 + x] + H[r2 + xr] - H[r0 + xl] - 2 * H[r0 + x] - H[r0 + xr]) * s;
        const inv = 127.5 / Math.sqrt(gx * gx + gy * gy + 1);
        const q = (r1 + x) * 2;
        N[q] = Math.round(127.5 - gx * inv);
        N[q + 1] = Math.round(127.5 + gy * inv);
      }
    }
    this.normals = N;
    return this;
  }

  // --- compositing -------------------------------------------------------------------------------------

  /**
   * Copy another surface onto this one: all four channels, only where the source is opaque.
   * @param {Surface} src
   * @param {number} dx  destination of the source rectangle's left @param {number} dy  ... and top
   * @param {{flipX?: boolean, flipY?: boolean, sx?: number, sy?: number, sw?: number, sh?: number, dh?: number,
   *          height?: 'set'|'add'|'keep', under?: boolean, atop?: boolean}} [o]
   *        flipX / flipY: mirror the copied rectangle; sx, sy, sw, sh: source rectangle (default: all of src);
   *        dh: added to the copied heights (default 0) - e.g. the thickness of a prop standing proud of a wall;
   *        height: 'set' (default) writes src height + dh, 'add' adds src height + dh to the existing relief
   *        (posters, decals, paint on bricks), 'keep' leaves the destination height alone;
   *        under: copy only onto transparent destination pixels; atop: only onto opaque ones
   * @returns {this}
   */
  blit(src, dx, dy, o = {}) {
    dx = Math.round(dx); dy = Math.round(dy);
    const sx = Math.max(0, Math.round(o.sx || 0));
    const sy = Math.max(0, Math.round(o.sy || 0));
    const sw = Math.min(src.w - sx, o.sw === undefined ? src.w : Math.round(o.sw));
    const sh = Math.min(src.h - sy, o.sh === undefined ? src.h : Math.round(o.sh));
    const dh = o.dh || 0;
    const hm = o.height === 'add' ? 1 : o.height === 'keep' ? 2 : 0;
    const only = o.atop ? 1 : o.under ? 2 : 0;
    const SA = src.albedo; const SE = src.emissive; const SH = src.height; const SG = src.gloss;
    const A = this.albedo; const E = this.emissive; const H = this.height; const G = this.gloss;
    for (let j = 0; j < sh; j++) {
      const y = dy + j;
      if (y < this._cy0 || y >= this._cy1) continue;
      const srow = (sy + (o.flipY ? sh - 1 - j : j)) * src.w;
      for (let i = 0; i < sw; i++) {
        const x = dx + i;
        if (x < this._cx0 || x >= this._cx1) continue;
        const si = srow + sx + (o.flipX ? sw - 1 - i : i);
        if (!SA[si * 4 + 3]) continue;
        const di = y * this.w + x;
        if (only !== 0 && (A[di * 4 + 3] !== 0) !== (only === 1)) continue;
        const sp = si * 4; const dp = di * 4;
        A[dp] = SA[sp]; A[dp + 1] = SA[sp + 1]; A[dp + 2] = SA[sp + 2]; A[dp + 3] = 255;
        E[di * 3] = SE[si * 3]; E[di * 3 + 1] = SE[si * 3 + 1]; E[di * 3 + 2] = SE[si * 3 + 2];
        if (hm === 0) H[di] = SH[si] + dh; else if (hm === 1) H[di] += SH[si] + dh;
        G[di] = SG[si];
      }
    }
    return this;
  }

  /**
   * Fill a rectangle by repeating another surface (azulejo bands, brick fields, railings, fabric patterns).
   * @param {Surface} src  the tile
   * @param {number} x @param {number} y @param {number} w @param {number} h  area to cover
   * @param {{ox?: number, oy?: number, dh?: number, height?: 'set'|'add'|'keep', under?: boolean, atop?: boolean}} [o]
   *        ox, oy: offset of the pattern inside the area in px (default 0); the rest as in blit()
   * @returns {this}
   */
  tile(src, x, y, w, h, o = {}) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    const ox = (((o.ox | 0) % src.w) + src.w) % src.w;
    const oy = (((o.oy | 0) % src.h) + src.h) % src.h;
    this.clipped(x, y, w, h, () => {
      for (let ty = y - oy; ty < y + h; ty += src.h) {
        for (let tx = x - ox; tx < x + w; tx += src.w) this.blit(src, tx, ty, o);
      }
    });
    return this;
  }

  /**
   * Make a rectangle left-right symmetric: its left half is mirrored onto its right half (all channels,
   * transparency included). Paint one half (or one quadrant, then mirrorX + mirrorY) of a symmetric motif.
   * @param {number} [x] @param {number} [y] @param {number} [w] @param {number} [h]  default: whole surface
   * @returns {this}
   */
  mirrorX(x = 0, y = 0, w = this.w, h = this.h) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w >> 1; i++) this._copyPx(x + i, y + j, x + w - 1 - i, y + j);
    }
    return this;
  }

  /**
   * Make a rectangle top-bottom symmetric: its top half is mirrored onto its bottom half.
   * @param {number} [x] @param {number} [y] @param {number} [w] @param {number} [h]  default: whole surface
   * @returns {this}
   */
  mirrorY(x = 0, y = 0, w = this.w, h = this.h) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    for (let j = 0; j < h >> 1; j++) {
      for (let i = 0; i < w; i++) this._copyPx(x + i, y + j, x + i, y + h - 1 - j);
    }
    return this;
  }

  _copyPx(sx, sy, dx, dy) {
    const W = this.w;
    if (sx < 0 || sy < 0 || sx >= W || sy >= this.h || dx < 0 || dy < 0 || dx >= W || dy >= this.h) return;
    const s = sy * W + sx;
    const d = dy * W + dx;
    for (let c = 0; c < 4; c++) this.albedo[d * 4 + c] = this.albedo[s * 4 + c];
    for (let c = 0; c < 3; c++) this.emissive[d * 3 + c] = this.emissive[s * 3 + c];
    this.height[d] = this.height[s];
    this.gloss[d] = this.gloss[s];
  }

  /** @returns {Surface} an independent copy (channels, normalStrength, anchor, meta; not the clip). */
  clone() { return this.crop(0, 0, this.w, this.h); }

  /**
   * Copy a rectangle into a new Surface (parts outside this surface come out transparent).
   * @param {number} x @param {number} y @param {number} w @param {number} h
   * @returns {Surface}
   */
  crop(x, y, w, h) {
    x = Math.round(x); y = Math.round(y);
    const out = new Surface(w, h);
    out.normalStrength = this.normalStrength;
    out.anchor = this.anchor ? this.anchor.slice() : null;
    out.meta = this.meta ? { ...this.meta } : null;
    for (let j = 0; j < out.h; j++) {
      const sy = y + j;
      if (sy < 0 || sy >= this.h) continue;
      for (let i = 0; i < out.w; i++) {
        const sx = x + i;
        if (sx < 0 || sx >= this.w) continue;
        const s = sy * this.w + sx;
        const d = j * out.w + i;
        out.albedo[d * 4] = this.albedo[s * 4]; out.albedo[d * 4 + 1] = this.albedo[s * 4 + 1];
        out.albedo[d * 4 + 2] = this.albedo[s * 4 + 2]; out.albedo[d * 4 + 3] = this.albedo[s * 4 + 3];
        out.emissive[d * 3] = this.emissive[s * 3]; out.emissive[d * 3 + 1] = this.emissive[s * 3 + 1];
        out.emissive[d * 3 + 2] = this.emissive[s * 3 + 2];
        out.height[d] = this.height[s];
        out.gloss[d] = this.gloss[s];
      }
    }
    return out;
  }

  /** Mirror the whole surface left-right IN PLACE (use clone().flipX() to keep the original). @returns {this} */
  flipX() {
    const { w, h } = this;
    for (let y = 0; y < h; y++) {
      for (let i = 0; i < w >> 1; i++) this._swapPx(y * w + i, y * w + w - 1 - i);
    }
    return this;
  }

  /** Mirror the whole surface top-bottom IN PLACE. @returns {this} */
  flipY() {
    const { w, h } = this;
    for (let y = 0; y < h >> 1; y++) {
      for (let i = 0; i < w; i++) this._swapPx(y * w + i, (h - 1 - y) * w + i);
    }
    return this;
  }

  _swapPx(a, b) {
    let t;
    for (let c = 0; c < 4; c++) { t = this.albedo[a * 4 + c]; this.albedo[a * 4 + c] = this.albedo[b * 4 + c]; this.albedo[b * 4 + c] = t; }
    for (let c = 0; c < 3; c++) { t = this.emissive[a * 3 + c]; this.emissive[a * 3 + c] = this.emissive[b * 3 + c]; this.emissive[b * 3 + c] = t; }
    t = this.height[a]; this.height[a] = this.height[b]; this.height[b] = t;
    t = this.gloss[a]; this.gloss[a] = this.gloss[b]; this.gloss[b] = t;
  }

  // --- text --------------------------------------------------------------------------------------------

  /**
   * Draw text with one of the bitmap fonts of font.js (FONT_TINY, FONT_SMALL, FONT_BOLD, FONT_TALL,
   * FONT_DISPLAY). (x, y) is the TOP-LEFT of the capital-letter box of the first line: capitals cover rows
   * y .. y + font.cap - 1, accents rise up to font.ascent rows above y, descenders hang up to font.descent
   * rows below. '\n' starts a new line.
   * @param {string} str
   * @param {number} x  left, centre or right of the text according to `align` @param {number} y  top of the capitals
   * @param {{font?: import('./font.js').Font, mat?: Mat, align?: 'left'|'center'|'right', tracking?: number,
   *          lineHeight?: number, vertical?: boolean, spacing?: number, shadow?: Mat, outline?: Mat}} [o]
   *        font: default FONT_SMALL; mat: default '#ffffff' (any Mat: e.g. { c, e } for neon letters,
   *        { c, dh: 1 } for raised letters); tracking: gap between glyphs in px (default font.tracking);
   *        lineHeight: default font.lineHeight; vertical: stack the letters top to bottom (vertical signs),
   *        with `spacing` px between them (default 2); shadow: Mat of a 1 px drop shadow (down-right);
   *        outline: Mat drawn on the 8 neighbours of every ink pixel first
   * @returns {this}
   */
  text(str, x, y, o = {}) {
    const font = o.font || FONT_SMALL;
    x = Math.round(x); y = Math.round(y);
    const pass = (ox, oy, k) => {
      layoutText(str, font, x + ox, y + oy, o, (g, gx, gy) => {
        for (let r = 0; r < g.rows.length; r++) {
          let bits = g.rows[r];
          const yy = gy + g.y0 + r;
          for (let c = 0; bits; c++, bits >>>= 1) if (bits & 1) this._pt(gx + c, yy, k);
        }
      });
    };
    if (o.outline) {
      const k = this._once(compile(o.outline));
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) if (ox || oy) pass(ox, oy, k);
    }
    if (o.shadow) pass(1, 1, compile(o.shadow));
    pass(0, 0, compile(o.mat === undefined ? '#ffffff' : o.mat));
    return this;
  }

  /**
   * Size of a string (box of the capitals; accents and descenders stick out by font.ascent / font.descent).
   * @param {string} str
   * @param {import('./font.js').Font} [font]  default FONT_SMALL
   * @param {number} [tracking]  default font.tracking
   * @returns {{w: number, h: number, lines: number}}
   */
  measure(str, font = FONT_SMALL, tracking) { return measureText(str, font, tracking); }

  // --- output ------------------------------------------------------------------------------------------

  /**
   * Export as SpriteData (see spritedata.js): albedo (RGB 0 where transparent), normal (built from the height
   * channel with this.normalStrength; gloss in B) and emissive (0 where transparent).
   * @param {{frames?: import('./spritedata.js').SpriteFrame[], meta?: Object, strength?: number}} [o]
   *        frames: frame rectangles if this surface is a hand-made sheet; meta: free-form extras (merged over
   *        this.meta); strength: normal strength for this export
   * @returns {import('./spritedata.js').SpriteData}
   */
  toSprite(o = {}) {
    const { w, h } = this;
    this.buildNormals(o.strength === undefined ? {} : { strength: o.strength });
    const sd = createSpriteData(w, h);
    const A = this.albedo; const E = this.emissive; const G = this.gloss; const N = this.normals;
    for (let i = 0, n = w * h; i < n; i++) {
      const p = i * 4;
      sd.normal[p] = N[i * 2];
      sd.normal[p + 1] = N[i * 2 + 1];
      sd.normal[p + 2] = Math.round(clamp01(G[i]) * 255);
      if (!A[p + 3]) continue;
      sd.albedo[p] = A[p]; sd.albedo[p + 1] = A[p + 1]; sd.albedo[p + 2] = A[p + 2]; sd.albedo[p + 3] = 255;
      sd.emissive[p] = E[i * 3]; sd.emissive[p + 1] = E[i * 3 + 1]; sd.emissive[p + 2] = E[i * 3 + 2];
    }
    if (o.frames) sd.frames = o.frames;
    if (o.meta || this.meta) sd.meta = { ...(this.meta || {}), ...(o.meta || {}) };
    return sd;
  }

  /**
   * Pack several surfaces into ONE SpriteData sheet with a frame per surface (animations, sprite families).
   * Normals are built per surface before packing, so frames never bleed into each other.
   * @param {Surface[]} surfaces  in frame order
   * @param {{pad?: number, anchors?: number[]|number[][], maxWidth?: number, meta?: Object}} [o]
   *        pad: transparent gap between frames in px (default 1); anchors: one [ax, ay] for all frames or one
   *        pair per frame - ax in px from the frame's LEFT, ay from the frame's BOTTOM (default: the surface's
   *        own .anchor, else bottom centre [floor(w / 2), 0]); maxWidth: wrap rows beyond this width
   *        (default 2048); meta: copied to the sheet
   * @returns {import('./spritedata.js').SpriteData}  with frames[i] = { x, y, w, h, ax, ay }
   */
  static sheet(surfaces, o = {}) {
    const pad = o.pad === undefined ? 1 : o.pad;
    const maxW = o.maxWidth || 2048;
    const pos = [];
    let x = 0;
    let y = 0;
    let rowH = 0;
    let W = 1;
    for (const s of surfaces) {
      if (x > 0 && x + s.w > maxW) { x = 0; y += rowH + pad; rowH = 0; }
      pos.push([x, y]);
      x += s.w + pad;
      W = Math.max(W, x - pad);
      rowH = Math.max(rowH, s.h);
    }
    const sd = createSpriteData(W, Math.max(1, y + rowH));
    sd.frames = [];
    surfaces.forEach((s, i) => {
      const part = s.toSprite();
      const [fx, fy] = pos[i];
      for (let j = 0; j < s.h; j++) {
        const from = j * s.w * 4;
        const to = ((fy + j) * W + fx) * 4;
        sd.albedo.set(part.albedo.subarray(from, from + s.w * 4), to);
        sd.normal.set(part.normal.subarray(from, from + s.w * 4), to);
        sd.emissive.set(part.emissive.subarray(from, from + s.w * 4), to);
      }
      let an = o.anchors;
      if (an && typeof an[0] !== 'number') an = an[i];
      if (!an) an = s.anchor || [Math.floor(s.w / 2), 0];
      sd.frames.push({ x: fx, y: fy, w: s.w, h: s.h, ax: an[0], ay: an[1] });
    });
    if (o.meta) sd.meta = { ...o.meta };
    return sd;
  }
}
