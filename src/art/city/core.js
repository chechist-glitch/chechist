// AZAHAR - city kit, core: the Piece contract helpers, seeded RNG, the dark-city material ramps, the LEVEL
// conventions of flat-layer volumes ("lonchas"), the Slab builder (Surface + anchor + lights + child slabs)
// and the small shared painters (stacks of shrinking shapes, edge pass, neon / LED lettering).
//
// FLAT-LAYER VOLUMES - how every sprite of the kit is authored
//   - The height of a texel is an INTEGER LEVEL (0 .. LV.max = 12), one flat level per construction element.
//     The engine draws every level as its own flat slice, so heights are plateaus: never slopes, never noise.
//     Surface texture (joints, grain, stains, corrugation) is painted in colour only.
//   - UNITS: the Surface height channel of pix.js is in px; one px of Surface height = one texel of relief =
//     one level (LEVELS_PER_HEIGHT_PX = 1). finish() rounds to integers, clamps to 0 .. LV.max, zeroes the
//     height of transparent texels, builds the normals from those same integer levels (flat on plateaus, a
//     gentle tilt on level edges only) and writes the levels with setRelief (RELIEF_SCALE = 0.25 per unit of
//     normal.A, so A = 4 x level).
//   - Round things are stacks of shrinking flat shapes (ball, revolve, revolveH, pillow below), each level in
//     its own flat tone, lighter towards the front; edges() adds the hand-style 1 px lit edge (top / left) and
//     1 px shaded edge (bottom / right) of every level.
//   - Anything deeper than LV.max levels is split into separate child slabs with their own dz.

import { Surface, mulberry32, mix, ramp, mat, parse } from '../pix.js';
import { PAL, GLOSS, NEON } from '../palette.js';
import { setRelief, RELIEF_SCALE } from '../spritedata.js';
import { FONT_SMALL, FONT_TALL, layoutText, glyphOf, measureText, vertChar } from '../font.js';
import { parallax } from '../../constants.js';

// ---------------------------------------------------------------------------------------------------------
// Levels and depth offsets
// ---------------------------------------------------------------------------------------------------------

/** Surface height px per level (they are the same unit; written out so nobody has to guess). */
export const LEVELS_PER_HEIGHT_PX = 1;

/**
 * Standard LEVELS (integer texels of height towards the camera) of a facade slab. Every building, shopfront
 * and window of the kit uses them, so pieces by different generators stack consistently.
 */
export const LV = Object.freeze({
  glass: 0,     // window glass and the room painted behind it; the back of every recess
  leaf: 1,      // door leaves; curtains, blinds and figures right behind the glass
  sash: 2,      // sashes, mullions, glazing bars
  grille: 3,    // roller-shutter curtains, security grilles, lettering and neon on the glass
  wall: 4,      // THE WALL FACE
  band: 5,      // string courses, plates, conduits and cables, fascia boards, tile bands
  frame: 6,     // window / door surrounds, junction boxes, small fixtures
  pilaster: 7,  // pilasters, piers, outer half of a drainpipe
  sill: 8,      // sills, ledges, drainpipes, wall lamps
  cornice: 10,  // cornices, canopies, the lip of a parapet
  max: 12,      // nothing in one sprite is higher than this: deeper things are child slabs
});

/** World px of depth per level on the facade plane (z = 38.4, p = 0.909): 1 / p. */
export const DZ_PER_LEVEL = 1.1;
/** dz (world px) of a child slab that is mounted ON the wall face of a facade slab (its level 0 = the wall face). */
export const DZ_FLUSH = -5;
/** dz (world px) of a child slab that must clear everything a facade slab carries (sills, cornices). */
export const DZ_CLEAR = -12;
/** dz of something `levels` texels nearer the camera (negative), for stacking child slabs. */
export const dzOf = (levels) => -Math.ceil(levels * DZ_PER_LEVEL);

// ---------------------------------------------------------------------------------------------------------
// Seeded random numbers
// ---------------------------------------------------------------------------------------------------------

/** 32-bit FNV-1a hash of a string (to derive sub-seeds from labels). */
export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Seeded random stream. fork(label) gives an independent sub-stream, so adding detail to one part of a
 * generator never changes what the other parts draw.
 */
export class Rng {
  /** @param {number} seed  any integer */
  constructor(seed) {
    this.seed = (seed >>> 0) || 1;
    // scramble, so that neighbouring seeds (1, 2, 3 ...) start with unrelated values
    let z = Math.imul(this.seed ^ 0x9e3779b9, 0x85ebca6b);
    z = Math.imul(z ^ (z >>> 15), 0xc2b2ae35);
    this._f = mulberry32((z ^ (z >>> 13)) >>> 0);
  }
  /** @returns {number} uniform in [0, 1) */
  next() { return this._f(); }
  /** @returns {number} uniform float in [a, b) */
  range(a, b) { return a + (b - a) * this._f(); }
  /** @returns {number} uniform integer in [a, b] (both included) */
  int(a, b) { return a + Math.floor(this._f() * (b - a + 1)); }
  /** @returns {boolean} true with probability p */
  chance(p) { return this._f() < p; }
  /** @returns {*} a random element */
  pick(arr) { return arr[Math.floor(this._f() * arr.length)]; }
  /** @returns {Array} a shuffled copy */
  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this._f() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  /** @returns {Rng} independent stream derived from this seed and a label */
  fork(label) { return new Rng((Math.imul(this.seed ^ hashStr(String(label)), 0x9e3779b1) ^ 0x85ebca6b) >>> 0); }
}

// ---------------------------------------------------------------------------------------------------------
// Materials: mid-dark, desaturated ramps (5 tones, dark -> light) derived from the shared PAL
// ---------------------------------------------------------------------------------------------------------

const R5 = (base) => ramp(base, 5);

/** City material ramps: 5 tones each, [2] is the local colour. All derived from PAL with mix() / ramp(). */
export const M = {
  // masonry
  conc: R5(mix(PAL.concrete[1], PAL.asphalt[2], 0.3)),
  concWarm: R5(mix(PAL.stone[1], PAL.asphalt[2], 0.25)),
  concDark: R5(mix(PAL.concrete[0], PAL.asphalt[1], 0.35)),
  plaster: R5(mix(PAL.plaster[1], PAL.stone[0], 0.35)),
  plasterPale: R5(mix(PAL.whitewash[1], PAL.plaster[1], 0.4)),
  plasterGreen: R5(mix(PAL.persiana[1], PAL.stone[1], 0.62)),
  plasterRose: R5(mix(PAL.terracotta[1], PAL.stone[1], 0.6)),
  plasterBlue: R5(mix(PAL.denim[1], PAL.stone[1], 0.65)),
  plasterOchre: R5(mix(PAL.albero[1], PAL.stone[1], 0.55)),
  stone: R5(mix(PAL.stone[1], PAL.asphalt[2], 0.2)),
  brick: R5(mix(PAL.brick[1], PAL.asphalt[1], 0.3)),
  brickDark: R5(mix(PAL.brick[0], PAL.asphalt[1], 0.4)),
  // glazed tile
  tileTeal: R5(mix(PAL.tileGreen[1], PAL.asphalt[2], 0.5)),
  tileOx: R5(mix(PAL.brick[1], PAL.asphalt[1], 0.45)),
  tileBlue: R5(mix(PAL.tileBlue[2], PAL.asphalt[2], 0.55)),
  tileMustard: R5(mix(PAL.tileYellow[1], PAL.stone[0], 0.5)),
  tileCream: R5(mix(PAL.tileWhite[1], PAL.plaster[1], 0.45)),
  tileBlack: R5(mix(PAL.iron[2], PAL.glass[1], 0.4)),
  // metal
  metal: R5(mix(PAL.steel[1], PAL.asphalt[2], 0.4)),
  metalPale: R5(mix(PAL.steel[2], PAL.asphalt[3], 0.35)),
  frame: R5(mix(PAL.iron[3], PAL.steel[0], 0.4)),
  iron: PAL.iron,
  rust: PAL.rust,
  rustDark: R5(mix(PAL.rust[1], PAL.iron[2], 0.5)),
  brass: R5(mix(PAL.brass[1], PAL.stone[0], 0.3)),
  copper: R5(mix(PAL.copper[1], PAL.stone[0], 0.3)),
  // paint on metal / wood
  paintGreen: R5(mix(PAL.persiana[1], PAL.asphalt[2], 0.4)),
  paintRed: R5(mix(PAL.plasticRed[1], PAL.asphalt[1], 0.45)),
  paintBlue: R5(mix(PAL.plasticBlue[1], PAL.asphalt[2], 0.5)),
  paintYellow: R5(mix(PAL.plasticYellow[1], PAL.stone[0], 0.4)),
  paintOrange: R5(mix(PAL.orange[1], PAL.stone[0], 0.35)),
  paintCream: R5(mix(PAL.awningCream[1], PAL.stone[1], 0.3)),
  paintTeal: R5(mix(PAL.verdigris[0], PAL.asphalt[2], 0.35)),
  paintWhite: R5(mix(PAL.clothWhite[1], PAL.stone[1], 0.35)),
  paintBlack: R5(mix(PAL.iron[2], PAL.asphalt[1], 0.5)),
  // organic / soft
  wood: PAL.woodDark,
  woodPale: R5(mix(PAL.wood[1], PAL.stone[0], 0.3)),
  rubber: R5(PAL.rubber[1]),
  canvasRed: R5(mix(PAL.awningRed[1], PAL.asphalt[1], 0.3)),
  canvasGreen: R5(mix(PAL.awningGreen[1], PAL.asphalt[1], 0.25)),
  canvasBlue: R5(mix(PAL.denim[1], PAL.asphalt[1], 0.3)),
  canvasCream: R5(mix(PAL.awningCream[1], PAL.stone[0], 0.3)),
  canvasOchre: R5(mix(PAL.albero[1], PAL.stone[0], 0.4)),
  paper: R5(mix(PAL.paper[2], PAL.stone[1], 0.35)),
  cloth: R5(mix(PAL.clothWhite[1], PAL.stone[1], 0.3)),
  terracotta: R5(mix(PAL.terracotta[1], PAL.stone[0], 0.25)),
  leaf: PAL.leaf,
  leafLight: PAL.leafLight,
  bark: R5(mix(PAL.woodDark[1], PAL.stone[0], 0.4)),
  asphalt: PAL.asphalt,
  pavement: R5(mix(PAL.pavement[1], PAL.asphalt[2], 0.35)),
  glass: PAL.glass,
};

/** sRGB colour -> linear [r, g, b] (for light colours). @param {string} c @param {number} [gain] */
export function lin(c, gain = 1) {
  const [r, g, b] = parse(c);
  const f = (v) => +(Math.pow(v / 255, 2.2) * gain).toFixed(4);
  return [f(r), f(g), f(b)];
}

/** Linear light colours by name (hue of the matching neon / window ramps). */
export const LIGHT = {
  warm: lin(PAL.winWarm[3]),
  amber: lin(PAL.neonAmber[2]),
  sodium: lin(PAL.winAmber[3]),
  cool: lin(PAL.winCool[3]),
  tv: lin(PAL.winCool[2]),
  green: lin(PAL.neonGreen[2]),
  fluor: lin(PAL.winGreen[3]),
  magenta: lin(PAL.neonMagenta[2]),
  cyan: lin(PAL.neonCyan[2]),
  red: lin(PAL.neonRed[2]),
  violet: lin(PAL.neonViolet[2]),
  white: lin(PAL.neonWhite[2]),
  blue: lin(PAL.neonBlue[2]),
};

/** Emissive ramp (dim .. hot core) of a neon colour name: 'magenta' -> PAL.neonMagenta. */
export const neonRamp = (name) => PAL['neon' + name[0].toUpperCase() + name.slice(1)];

/**
 * Emissive ramps (4 tones, dim -> bright) by LIGHT name, for lit rooms, lamps, screens and panels:
 * GLOWS.warm[1] is a mid glow, GLOWS.warm[3] a bulb. Keys match LIGHT.
 */
export const GLOWS = {
  warm: PAL.winWarm, amber: PAL.winAmber, sodium: PAL.winAmber, cool: PAL.winCool, tv: PAL.winCool,
  fluor: PAL.winGreen, green: PAL.neonGreen, magenta: PAL.winMagenta, cyan: PAL.neonCyan, red: PAL.neonRed,
  violet: PAL.neonViolet, white: PAL.neonWhite, blue: PAL.neonBlue,
};

/** A colour dimmed towards black (emissive levels): k = 1 keeps it, 0.5 is half as bright. */
export const dim = (c, k) => mix('#000000', c, k);

/**
 * Mat of something that GLOWS (lit room wall, backlit panel, screen): the albedo is the same hue but dark
 * (what you see when the light is switched off), the emission is the colour dimmed by k.
 * @param {string} c  the visible colour @param {number} [k]  emissive level 0..1 (default 0.7)
 * @param {number} [h]  level (default: leave the height alone) @param {number} [g]  gloss (default glass)
 */
export function glow(c, k = 0.7, h, g = GLOSS.glass) {
  const m = { c: mix(c, PAL.glass[0], 0.6), e: dim(c, k), g };
  if (h !== undefined) m.h = h;
  return m;
}

// ---------------------------------------------------------------------------------------------------------
// Export: Surface -> SpriteData with integer levels
// ---------------------------------------------------------------------------------------------------------

/**
 * Normals from integer levels: flat on plateaus, tilted only on level edges. A one-level step tilts the two
 * texels beside it by about 27 degrees, any bigger step by at most `cliff` levels' worth (45 degrees for 2).
 * @param {import('../spritedata.js').SpriteData} sd  receives normal.RG
 * @param {Float32Array} H  levels, row 0 = top
 * @param {{wrap?: boolean, cliff?: number, rim?: number}} [o]  wrap: the sprite tiles seamlessly; cliff: clamp of a
 *        neighbour difference in levels (default 2); rim: step assumed at the silhouette (default 1)
 */
export function levelNormals(sd, H, o = {}) {
  const { w, h } = sd;
  const A = sd.albedo;
  const N = sd.normal;
  const lim = o.cliff === undefined ? 2 : o.cliff;
  const rim = Math.min(lim, o.rim === undefined ? 1 : o.rim);
  const wrap = !!o.wrap;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!A[i * 4 + 3]) { N[i * 4] = 128; N[i * 4 + 1] = 128; continue; }
      const c = H[i];
      const d = (xx, yy) => {
        if (wrap) { xx = (xx + w) % w; yy = (yy + h) % h; } else if (xx < 0 || yy < 0 || xx >= w || yy >= h) return 0;
        const j = yy * w + xx;
        if (!A[j * 4 + 3]) return -rim;
        const v = H[j] - c;
        return v > lim ? lim : v < -lim ? -lim : v;
      };
      const gx = (d(x + 1, y - 1) + 2 * d(x + 1, y) + d(x + 1, y + 1) - d(x - 1, y - 1) - 2 * d(x - 1, y) - d(x - 1, y + 1)) / 8;
      const gy = (d(x - 1, y + 1) + 2 * d(x, y + 1) + d(x + 1, y + 1) - d(x - 1, y - 1) - 2 * d(x, y - 1) - d(x + 1, y - 1)) / 8;
      const inv = 127.5 / Math.sqrt(gx * gx + gy * gy + 1);
      N[i * 4] = Math.round(127.5 - gx * inv);
      N[i * 4 + 1] = Math.round(127.5 + gy * inv);
    }
  }
}

/**
 * Surface -> relief SpriteData. Rounds the height channel to integer levels (0 .. maxLevel), zeroes it on
 * transparent texels, exports colour / gloss / emission with toSprite(), builds the normals from the SAME
 * integer levels (levelNormals) and stores the levels with setRelief.
 * @param {Surface} s
 * @param {{maxLevel?: number, wrap?: boolean, cliff?: number, rim?: number, meta?: Object}} [o]
 * @returns {import('../spritedata.js').SpriteData}  with sd.relief = { scale: 0.25, max: highest level }
 */
export function finish(s, o = {}) {
  const n = s.w * s.h;
  const H = s.height;
  const A = s.albedo;
  const top = o.maxLevel === undefined ? LV.max : o.maxLevel;
  for (let i = 0; i < n; i++) {
    if (!A[i * 4 + 3]) { H[i] = 0; continue; }
    const v = Math.round(H[i] * LEVELS_PER_HEIGHT_PX);
    H[i] = v < 0 ? 0 : v > top ? top : v;
  }
  const sd = s.toSprite(o.meta ? { meta: o.meta } : {});
  levelNormals(sd, H, o);
  setRelief(sd, H, RELIEF_SCALE);
  return sd;
}

// ---------------------------------------------------------------------------------------------------------
// Slab: a Surface that becomes a Piece
// ---------------------------------------------------------------------------------------------------------

/**
 * Builder of one Piece: a Surface (`s`, top-left origin, +y down) plus an anchor, the lights the piece emits
 * and its child slabs. light() / attach() / fxAt() take SURFACE coordinates and store them relative to the
 * anchor with +y up, as the Piece contract wants.
 */
export class Slab {
  /**
   * @param {string} name
   * @param {number} w  texels @param {number} h  texels
   * @param {{ax?: number|'center', ay?: number, casts?: boolean}} [o]  anchor texel: ax from the LEFT (default 0,
   *        'center' = floor(w / 2)), ay from the BOTTOM (default 0); casts: suggested shadow caster
   */
  constructor(name, w, h, o = {}) {
    this.name = name;
    this.w = Math.max(1, Math.round(w));
    this.h = Math.max(1, Math.round(h));
    /** @type {Surface} */
    this.s = new Surface(this.w, this.h);
    this.ax = o.ax === 'center' ? Math.floor(this.w / 2) : Math.round(o.ax || 0);
    this.ay = Math.round(o.ay || 0);
    this.casts = !!o.casts;
    this.lights = [];
    this.parts = [];
    this.fx = [];
  }

  /**
   * Add a light at surface position (x, y) (y measured DOWN from the top edge; fractions allowed).
   * @param {number} x @param {number} y
   * @param {Object} spec  { type, color, intensity, radius, dz, size, dir, angle, x2, y2, volumetric, flicker, tag };
   *        x2 / y2 (tube end) are surface coordinates too. Defaults: point, dz -6, intensity 1, radius 80.
   * @returns {this}
   */
  light(x, y, spec) {
    const l = { type: 'point', dz: -6, intensity: 1, radius: 80, flicker: null, ...spec, dx: x - this.ax, dy: this.h - this.ay - y };
    if (spec.x2 !== undefined) { l.x2 = spec.x2 - this.ax; l.y2 = this.h - this.ay - spec.y2; }
    this.lights.push(l);
    return this;
  }

  /**
   * Attach a child Piece so that its anchor lands on surface position (x, y) (y = row boundary measured down
   * from the top edge: y = this.h puts a bottom-anchored child on this slab's bottom edge).
   * @param {Object} piece  a Piece @param {number} x @param {number} y
   * @param {number} [dz]  world px relative to this slab's reference plane (negative = nearer the camera)
   * @returns {this}
   */
  attach(piece, x, y, dz = 0) {
    this.parts.push({ piece, dx: Math.round(x) - this.ax, dy: this.h - this.ay - Math.round(y), dz });
    return this;
  }

  /** Mark a spot where the scene may spawn an effect (kind: 'steam' | 'drip' | 'smoke' | 'spark'). @returns {this} */
  fxAt(x, y, kind, dz = -6) {
    this.fx.push({ kind, dx: x - this.ax, dy: this.h - this.ay - y, dz });
    return this;
  }

  /**
   * Merge another (unfinished) Slab into this one with its top-left corner at (x, y): the zone is cut out
   * first (so holes of the module stay holes), then the module's texels are copied with all channels, and
   * its lights, parts and fx are re-based onto this slab.
   * @param {Slab} mod @param {number} x @param {number} y
   * @returns {this}
   */
  embed(mod, x, y) {
    x = Math.round(x); y = Math.round(y);
    this.s.rect(x, y, mod.w, mod.h, { erase: true });
    this.s.blit(mod.s, x, y);
    // module-relative (dx, dy) -> relative to this slab's anchor
    const ox = x + mod.ax - this.ax;
    const oy = (this.h - this.ay) - (y + mod.h) + mod.ay;
    for (const l of mod.lights) {
      const c = { ...l, dx: l.dx + ox, dy: l.dy + oy };
      if (l.x2 !== undefined) { c.x2 = l.x2 + ox; c.y2 = l.y2 + oy; }
      this.lights.push(c);
    }
    for (const p of mod.parts) this.parts.push({ piece: p.piece, dx: p.dx + ox, dy: p.dy + oy, dz: p.dz });
    for (const f of mod.fx) this.fx.push({ ...f, dx: f.dx + ox, dy: f.dy + oy });
    return this;
  }

  /**
   * Finish the sprite and return the Piece.
   * @param {Object} [o]  options of finish()
   * @returns {Piece}  (typedef at the end of this file)
   */
  done(o = {}) {
    const p = { name: this.name, sprite: finish(this.s, o), w: this.w, h: this.h, ax: this.ax, ay: this.ay, casts: this.casts };
    // the joint map of its walls (bond.js), on the piece and on its SpriteData
    if (this.s.bonds && this.s.bonds.length) {
      p.bonds = p.sprite.bonds = this.s.bonds;
      p.bond = p.sprite.bond = this.s.bonds.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a));
    }
    if (this.parts.length) p.parts = this.parts.slice().sort((a, b) => b.dz - a.dz);
    if (this.lights.length) p.lights = this.lights;
    if (this.fx.length) p.fx = this.fx;
    return p;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Level painters
// ---------------------------------------------------------------------------------------------------------

/**
 * The hand-style edge treatment of flat layers: every level step gets a 1 px lighter edge where it faces the
 * light (top / left) and a 1 px darker edge on the other side (bottom / right). Works on the height channel,
 * so call it after the levels are painted. Subtle by default.
 * @param {Surface} s
 * @param {{top?: number, left?: number, bottom?: number, right?: number, x?: number, y?: number, w?: number, h?: number}} [o]
 *        tone steps per side (defaults 0.8, 0.5, -0.8, -0.5) and an optional region
 * @returns {Surface}
 */
export function edges(s, o = {}) {
  return s.highlightEdges({
    by: 'height', min: 0.5,
    top: o.top === undefined ? 0.8 : o.top, left: o.left === undefined ? 0.5 : o.left,
    bottom: o.bottom === undefined ? -0.8 : o.bottom, right: o.right === undefined ? -0.5 : o.right,
    x: o.x, y: o.y, w: o.w, h: o.h,
  });
}

/**
 * "Lighter towards the front": shade every opaque texel of a region by its level, k tone steps per level
 * above `base` (levels below it get darker).
 * @param {Surface} s
 * @param {{k?: number, base?: number, x?: number, y?: number, w?: number, h?: number}} [o]  k default 0.4
 * @returns {Surface}
 */
export function terrace(s, o = {}) {
  const k = o.k === undefined ? 0.4 : o.k;
  const base = o.base || 0;
  const cache = new Map();
  return s.eachPixel((x, y, r, g, b, a, i) => {
    if (!a) return null;
    const L = Math.round(s.height[i]) - base;
    if (!L) return null;
    let m = cache.get(L);
    if (!m) { m = mat({ sh: L * k, atop: true }); cache.set(L, m); }
    return m;
  }, o);
}

/**
 * Turn a painted silhouette into a soft stack: every opaque texel gets an integer level by its distance to
 * the silhouette (base + lo at the rim .. base + n in the middle). For bags, cloth, foliage clumps, cushions.
 * It SETS the height of every opaque texel of the region, so use it on a surface of its own and blit().
 * @param {Surface} s
 * @param {{n?: number, width?: number, base?: number, lo?: number, x?: number, y?: number, w?: number, h?: number}} [o]
 *        n: levels above base in the middle (default 3); width: px from the rim to the top level (default
 *        n * 1.5); lo: level offset of the rim (default 1)
 * @returns {Surface}
 */
export function pillow(s, o = {}) {
  const n = o.n || 3;
  const base = o.base || 0;
  const lo = o.lo === undefined ? 1 : o.lo;
  s.heightFromAlpha({ depth: n, width: o.width || n * 1.5, profile: 'round', mode: 'set', base: 0, x: o.x, y: o.y, w: o.w, h: o.h });
  const [x0, y0, x1, y1] = s._region(o.x, o.y, o.w, o.h);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * s.w + x;
      if (!s.albedo[i * 4 + 3]) { s.height[i] = 0; continue; }
      const v = Math.round(s.height[i]);
      s.height[i] = base + (v < lo ? lo : v > n ? n : v);
    }
  }
  return s;
}

/** Radii of the shrinking shapes of a round stack: level k (0-based) has radius out[k]; at least 1 px apart. */
function stackRadii(r, n) {
  const out = [r];
  for (let k = 1; k < n; k++) {
    const v = Math.min(out[k - 1] - 1, r * Math.sqrt(Math.max(0, 1 - (k / n) * (k / n))));
    if (v < 0.75) break;
    out.push(v);
  }
  return out;
}

/** Tone index of level k (0-based) of an n-level stack on a ramp of `len` tones: dark rim -> light front. */
function stackTone(k, n, len) {
  const t = n <= 1 ? 2 : 1 + (k * 2.2) / (n - 1);
  return Math.max(0, Math.min(len - 1, Math.round(t)));
}

const matCache = new Map();
/** Cached compiled mat { c, h, g, e }. */
function cm(c, h, g, e) {
  const key = c + '|' + h + '|' + g + '|' + (e || '');
  let m = matCache.get(key);
  if (!m) {
    if (matCache.size > 4000) matCache.clear();
    const spec = { c, h, g };
    if (e) spec.e = e;
    m = mat(spec);
    matCache.set(key, m);
  }
  return m;
}

/**
 * A ball (or ellipsoid) as a stack of shrinking discs: level base + 1 is the full disc, each higher level a
 * smaller one in a lighter tone; the lower right of every ring is one tone darker (light from the top-left).
 * @param {Surface} s @param {number} cx  centre (may be x.5) @param {number} cy @param {number} r  radius px
 * @param {number} n  number of levels @param {number} base  level under the ball @param {string[]} R  ramp
 * @param {{ry?: number, g?: number, e?: string[], flat?: boolean}} [o]  ry: vertical radius (default r);
 *        g: gloss; e: emissive colour per level (glowing globes); flat: no light-side toning
 * @returns {Surface}
 */
export function ball(s, cx, cy, r, n, base, R, o = {}) {
  const ry = o.ry || r;
  const g = o.g === undefined ? GLOSS.paint : o.g;
  const radii = stackRadii(Math.min(r, ry), n);
  const m = radii.length;
  const k0 = Math.min(r, ry);
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = (x + 0.5 - cx) / r;
      const dy = (y + 0.5 - cy) / ry;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= 1) continue;
      let k = 0;
      while (k + 1 < m && d * k0 < radii[k + 1]) k++;
      let tone = stackTone(k, m, R.length);
      if (!o.flat && k < m - 1 && dx + dy > 0.45) tone = Math.max(0, tone - 1);
      s._pt(x, y, cm(R[tone], base + 1 + k, g, o.e ? o.e[Math.min(k, o.e.length - 1)] : 0));
    }
  }
  return s;
}

/**
 * A solid of revolution with a VERTICAL axis (pole, pipe, tank, trunk, bottle, bollard) as a stack of
 * shrinking vertical strips. hw may vary per row (cones, tapers); every row is stacked by its own width.
 * @param {Surface} s @param {number} cx  axis x (may be x.5) @param {number} y0  first row @param {number} y1  last row
 * @param {number|((y: number) => number)} hw  half-width in px (number or function of the row)
 * @param {number} n  levels @param {number} base  level under it @param {string[]} R  ramp
 * @param {{g?: number, e?: string[], flat?: boolean, tones?: number[]}} [o]  tones: ramp index per level (0-based)
 * @returns {Surface}
 */
export function revolve(s, cx, y0, y1, hw, n, base, R, o = {}) {
  const g = o.g === undefined ? GLOSS.paint : o.g;
  const f = typeof hw === 'function' ? hw : null;
  let radii = f ? null : stackRadii(hw, n);
  for (let y = Math.round(y0); y <= Math.round(y1); y++) {
    const r = f ? f(y) : hw;
    if (!(r > 0.4)) continue;
    if (f) radii = stackRadii(r, n);
    const m = radii.length;
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x + 0.5 - cx;
      const d = Math.abs(dx);
      if (d >= r) continue;
      let k = 0;
      while (k + 1 < m && d < radii[k + 1]) k++;
      let tone = o.tones ? o.tones[Math.min(k, o.tones.length - 1)] : stackTone(k, m, R.length);
      if (!o.flat && k < m - 1 && dx > r * 0.4) tone = Math.max(0, tone - 1);
      s._pt(x, y, cm(R[tone], base + 1 + k, g, o.e ? o.e[Math.min(k, o.e.length - 1)] : 0));
    }
  }
  return s;
}

/**
 * Like revolve() but with a HORIZONTAL axis (ducts, horizontal pipes, awning rolls, tank barrels).
 * @param {Surface} s @param {number} x0  first column @param {number} x1  last column @param {number} cy  axis y
 * @param {number|((x: number) => number)} hh  half-height in px @param {number} n @param {number} base
 * @param {string[]} R @param {{g?: number, e?: string[], flat?: boolean, tones?: number[]}} [o]
 * @returns {Surface}
 */
export function revolveH(s, x0, x1, cy, hh, n, base, R, o = {}) {
  const g = o.g === undefined ? GLOSS.paint : o.g;
  const f = typeof hh === 'function' ? hh : null;
  let radii = f ? null : stackRadii(hh, n);
  for (let x = Math.round(x0); x <= Math.round(x1); x++) {
    const r = f ? f(x) : hh;
    if (!(r > 0.4)) continue;
    if (f) radii = stackRadii(r, n);
    const m = radii.length;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      const dy = y + 0.5 - cy;
      const d = Math.abs(dy);
      if (d >= r) continue;
      let k = 0;
      while (k + 1 < m && d < radii[k + 1]) k++;
      let tone = o.tones ? o.tones[Math.min(k, o.tones.length - 1)] : stackTone(k, m, R.length);
      if (!o.flat && k < m - 1 && dy > r * 0.4) tone = Math.max(0, tone - 1);
      s._pt(x, y, cm(R[tone], base + 1 + k, g, o.e ? o.e[Math.min(k, o.e.length - 1)] : 0));
    }
  }
  return s;
}

/**
 * A flat plate on its own level with the classic 1 px light top / left and dark bottom / right lines.
 * @param {Surface} s @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {string[]} R  ramp @param {number} level @param {{tone?: number, g?: number, e?: string}} [o]
 * @returns {Surface}
 */
export function plate(s, x, y, w, h, R, level, o = {}) {
  const t = o.tone === undefined ? 2 : o.tone;
  const g = o.g === undefined ? GLOSS.paint : o.g;
  const m = { c: R[t], h: level, g };
  if (o.e) m.e = o.e;
  s.rect(x, y, w, h, m);
  if (w > 2 && h > 2) {
    s.hline(x, y, w, R[Math.min(R.length - 1, t + 1)]).vline(x, y, h, R[Math.min(R.length - 1, t + 1)]);
    s.hline(x, y + h - 1, w, R[Math.max(0, t - 1)]).vline(x + w - 1, y, h, R[Math.max(0, t - 1)]);
  }
  return s;
}

/** One LED / indicator texel: glassy dot that glows in a neon colour name ('red', 'green', 'amber' ...). */
export function led(s, x, y, color = 'red', level) {
  const on = neonRamp(color);
  const m = { c: mix(on[1], PAL.iron[0], 0.45), e: on[2], g: GLOSS.glass };
  if (level !== undefined) m.h = level;
  return s.px(x, y, m);
}

// ---------------------------------------------------------------------------------------------------------
// Lettering that glows
// ---------------------------------------------------------------------------------------------------------

/**
 * Size of a string as drawn by Surface.text / neonText (box of the capitals).
 * @param {string} str @param {import('../font.js').Font} font
 * @param {{tracking?: number, vertical?: boolean, spacing?: number}} [o]
 * @returns {{w: number, h: number}}
 */
export function textSize(str, font, o = {}) {
  if (o.vertical) {
    const gap = o.spacing === undefined ? 2 : o.spacing;
    let w = 0;
    let h = 0;
    for (const ch of Array.from(String(str))) {
      const g = glyphOf(font, vertChar(ch));
      if (g.w > w) w = g.w;
      h += font.cap + gap + (g.y0 < 0 ? -g.y0 : 0);
    }
    return { w, h: Math.max(0, h - gap) };
  }
  const m = measureText(str, font, o.tracking);
  return { w: m.w, h: m.h };
}

/**
 * Neon TUBE lettering. Every ink texel becomes a glass tube one level proud of what is under it: albedo = the
 * switched-off tube (NEON.<colour>.off family), emission = the lit tube; fonts with 3 px stems (FONT_DISPLAY)
 * get a hot core inside a saturated body. Letters listed in `dead` stay unlit (the tube is still there).
 * @param {Surface} s @param {string} str @param {number} x  left / centre / right by align @param {number} y  top of the capitals
 * @param {{font?: import('../font.js').Font, color?: string, level?: number, align?: 'left'|'center'|'right',
 *          tracking?: number, vertical?: boolean, spacing?: number, dead?: number[]}} [o]
 *        color: neon name (default 'magenta'); level: level of the TUBE (default 1); dead: character indices
 * @returns {{x: number, y: number, w: number, h: number}} box of the capitals in surface coordinates
 */
export function neonText(s, str, x, y, o = {}) {
  const font = o.font || FONT_TALL;
  const N = NEON[o.color || 'magenta'];
  const level = o.level === undefined ? 1 : o.level;
  const size = textSize(str, font, o);
  const x0 = Math.round(o.align === 'center' ? x - size.w / 2 : o.align === 'right' ? x - size.w : x);
  const pad = 1;
  const mw = size.w + pad * 2;
  const mh = size.h + font.ascent + font.descent + pad * 2;
  const mask = new Int16Array(mw * mh);
  let gi = 0;
  layoutText(str, font, pad, pad + font.ascent, { tracking: o.tracking, vertical: o.vertical, spacing: o.spacing }, (g, gx, gy) => {
    gi++;
    for (let r = 0; r < g.rows.length; r++) {
      let bits = g.rows[r];
      const yy = gy + g.y0 + r;
      for (let c = 0; bits; c++, bits >>>= 1) {
        const xx = gx + c;
        if ((bits & 1) && xx >= 0 && yy >= 0 && xx < mw && yy < mh) mask[yy * mw + xx] = gi;
      }
    }
  });
  const dead = o.dead || [];
  const thick = font.cap >= 14;
  const mBody = mat({ ...N.body, h: level });
  const mBright = mat({ ...N.bright, h: level });
  const mCore = mat({ ...N.core, h: level });
  const mOff = mat({ ...N.off, h: level });
  const ink = (i, j) => i >= 0 && j >= 0 && i < mw && j < mh && mask[j * mw + i] > 0;
  for (let j = 0; j < mh; j++) {
    for (let i = 0; i < mw; i++) {
      const m = mask[j * mw + i];
      if (!m) continue;
      const px = x0 - pad + i;
      const py = y - pad - font.ascent + j;
      if (dead.includes(m - 1)) s._pt(px, py, mOff);
      else if (thick && ink(i - 1, j) && ink(i + 1, j) && ink(i, j - 1) && ink(i, j + 1)) s._pt(px, py, mCore);
      else s._pt(px, py, thick ? mBody : mBright);
    }
  }
  return { x: x0, y, w: size.w, h: size.h };
}

/**
 * A neon tube along a polyline (borders, arrows, underlines): 1 px, bright.
 * @param {Surface} s @param {number[]} pts  [x0, y0, x1, y1, ...] @param {string} color  neon name
 * @param {number} [level]  default 1 @param {boolean} [closed]
 * @returns {Surface}
 */
export function tube(s, pts, color, level = 1, closed = false) {
  return s.polyline(pts, { ...NEON[color].bright, h: level }, 1, closed);
}

/**
 * The faint reflection of glowing tubes / bulbs on what is right behind them: every opaque, non-emissive
 * texel that touches a strongly emissive one receives a dim copy of its colour (emissive channel only).
 * @param {Surface} s @param {{k?: number, min?: number, x?: number, y?: number, w?: number, h?: number}} [o]
 *        k: fraction of the neighbour's emission (default 0.2); min: emission that counts as a tube (default 150)
 * @returns {Surface}
 */
export function spill(s, o = {}) {
  const k = o.k === undefined ? 0.2 : o.k;
  const thr = o.min === undefined ? 150 : o.min;
  const [x0, y0, x1, y1] = s._region(o.x, o.y, o.w, o.h);
  const E = s.emissive;
  const A = s.albedo;
  const W = s.w;
  const hits = [];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * W + x;
      if (!A[i * 4 + 3] || E[i * 3] || E[i * 3 + 1] || E[i * 3 + 2]) continue;
      let best = 0;
      let bq = -1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if ((!dx && !dy) || xx < 0 || yy < 0 || xx >= W || yy >= s.h) continue;
          const q = (yy * W + xx) * 3;
          const v = Math.max(E[q], E[q + 1], E[q + 2]);
          if (v >= thr && v > best) { best = v; bq = q; }
        }
      }
      if (bq >= 0) hits.push(i, E[bq] * k, E[bq + 1] * k, E[bq + 2] * k);
    }
  }
  for (let j = 0; j < hits.length; j += 4) {
    const q = hits[j] * 3;
    E[q] = hits[j + 1]; E[q + 1] = hits[j + 2]; E[q + 2] = hits[j + 3];
  }
  return s;
}

/**
 * A dot-matrix LED field: `cols` x `rows` LEDs on a pitch of 2 px (1 px LED + 1 px gap), showing a string.
 * Unlit LEDs are visible as dark dots. Colour only: it does not touch the height channel.
 * @param {Surface} s @param {number} x  left of the first LED @param {number} y  top of the first LED
 * @param {number} cols @param {number} rows @param {string} str
 * @param {{font?: import('../font.js').Font, color?: string, scroll?: number, row?: number, pitch?: number}} [o]
 *        color: neon name (default 'red'); scroll: LED columns the text is shifted left; row: first text row
 *        (default 1); pitch: default 2
 * @returns {Surface}
 */
export function ledMatrix(s, x, y, cols, rows, str, o = {}) {
  const font = o.font || FONT_SMALL;
  const on = neonRamp(o.color || 'red');
  const pitch = o.pitch || 2;
  const mask = new Uint8Array(cols * rows);
  layoutText(str, font, -(o.scroll || 0), o.row === undefined ? 1 : o.row, {}, (g, gx, gy) => {
    for (let r = 0; r < g.rows.length; r++) {
      let bits = g.rows[r];
      const yy = gy + g.y0 + r;
      for (let c = 0; bits; c++, bits >>>= 1) {
        const xx = gx + c;
        if ((bits & 1) && xx >= 0 && yy >= 0 && xx < cols && yy < rows) mask[yy * cols + xx] = 1;
      }
    }
  });
  const mOn = mat({ c: mix(on[1], PAL.iron[0], 0.4), e: on[2], g: GLOSS.glass });
  const mOff = mat({ c: mix(on[0], PAL.iron[0], 0.7), e: 0 });
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) s._pt(x + i * pitch, y + j * pitch, mask[j * cols + i] ? mOn : mOff);
  return s;
}

// ---------------------------------------------------------------------------------------------------------
// The Piece contract and how to put a Piece on an engine layer
// ---------------------------------------------------------------------------------------------------------

/**
 * What every generator of the kit returns.
 * @typedef {Object} Piece
 * @property {string} name
 * @property {import('../spritedata.js').SpriteData} sprite  one flat-layer slab: integer levels in normal.A
 *           (A = 4 x level, sprite.relief = { scale: 0.25, max }), gloss in normal.B, emission in emissive
 * @property {number} w  texels  @property {number} h  texels
 * @property {number} ax  anchor texel from the LEFT  @property {number} ay  anchor texel from the BOTTOM
 *           (exactly the ax / ay of the engine's layer.add)
 * @property {{piece: Piece, dx: number, dy: number, dz: number}[]} [parts]  child slabs: dx, dy = their anchor
 *           relative to this anchor in texels (= layer px), +y up; dz in WORLD px relative to this slab,
 *           negative = nearer the camera, positive = BEHIND it (rooms behind glass, roofs, backing slabs)
 * @property {Object[]} [lights]  { dx, dy (texels from the anchor, +y up), dz (world px), type: 'point' | 'spot' |
 *           'tube', color: [r, g, b] linear, intensity, radius (world px), size?, dir? ([x, y, z], spot), angle?
 *           (half-angle, radians), x2?, y2? (tube end, like dx / dy), volumetric? (strength), flicker?: 'neon' |
 *           'buzz' | 'tv' | null, tag?: 'street' | 'shop' | 'sign' | 'lamp' | 'window' | 'festoon' | 'indicator' |
 *           'warning' | 'vehicle' | 'fg' }
 * @property {{kind: string, dx: number, dy: number, dz: number}[]} [fx]  places where the scene may spawn an
 *           effect: 'steam' | 'drip' | 'smoke' | 'spark' | 'beacon' (far city: a blinking warning light)
 * @property {number} [gap]  the exploded drawing of this slab (sprite.gap) - with gapAnchor, gapAir, gapBack,
 *           gapSpread: see "The exploded drawing of a slab" above flattenPiece
 * @property {boolean} [casts]  suggested shadow caster
 * @property {Object} [info]  generator-specific facts (sizes, rows, where things are)
 * @property {boolean} [ground]  a ground tile for scene.addGround, not a layer sprite (ground.js)
 */

// ---------------------------------------------------------------------------------------------------------
// The exploded drawing of a slab: piece.gap
// ---------------------------------------------------------------------------------------------------------
//
// A Piece may carry  gap  (and optionally gapAnchor, gapAir, gapBack, gapSpread). It is drawn with sprite.gap = gap:
// every flat level of the slab is pulled apart from the next one (a face of level L sits L x (1 + gap) texels in
// front of the slab's back instead of L), each layer keeping its own thickness - cut-paper cards with air between
// them, a visible cut edge and a contact shadow. The DEPTH MAP of the slab (gapDepth) moves everything that hangs
// on it the same way, so the painter's order of the kit still holds:
//   gapAnchor  the level that stays where it was authored (default 0; facades use LV.wall: the wall face stays put,
//              recesses sink BEHIND it, frames / sills / cornices come forward)
//   a child at authored dz (level Lc = -dz / perLevel) moves to where level Lc of the stretched slab is; beyond the
//   slab's top level it keeps going at gapSpread x (default 1); behind level 0 (rooms behind glass, roof sets) it
//   follows the sunk glass and stretches by gapBack (default 1)
//   gapAir     world px of extra air between the slab and every child in front of it (brackets, standoffs)
// Lights and fx of a slab move with the same map. Pieces without gap are untouched (identity).

/** Global factor on every piece.gap (1 = as authored, 0 = the old packed volumes). placePiece's o.gap multiplies it. */
export const GAP_SCALE = { value: 1 };

/**
 * Depth map of a slab with piece.gap: authored dz relative to the slab's reference plane -> drawn dz.
 * @param {Piece} p @param {number} d  world px, negative = nearer @param {number} u  world px of depth per level
 * @param {number} [k]  factor on p.gap
 * @returns {number}
 */
export function gapDepth(p, d, u = DZ_PER_LEVEL, k = 1) {
  const g = p.gap > 0 ? p.gap * k * GAP_SCALE.value : 0;
  if (!g) return d;
  const E = 1 + g;
  const a = p.gapAnchor || 0;
  const top = Math.max(a, p.sprite && p.sprite.relief ? p.sprite.relief.max : LV.max);
  const L = -d / u;
  if (L < 0) return a * u * (E - 1) + d * (p.gapBack || 1);
  if (L <= top) return -(a * u + (L - a) * u * E);
  return -(a * u + (top - a) * u * E + (L - top) * u * (p.gapSpread || 1));
}

/**
 * Piece tree -> flat draw list, FAR to NEAR (descending dz; the root's reference plane is dz 0, so parts with dz > 0
 * come before it). x, y: each slab's ANCHOR relative to the root anchor in texels, +y up; dz in world px: where its
 * SPRITE goes (pieces with gap are re-based by gapDepth, see above); ref = the slab's reference plane (what its own
 * lights / fx / parts dz are relative to, before gapDepth).
 * @param {Piece} piece
 * @param {number} [u]  world px of depth per level (default DZ_PER_LEVEL: the facade layer at scale 1)
 * @param {number} [k]  factor on every piece.gap (default 1)
 * @returns {{piece: Piece, sprite: Object, x: number, y: number, dz: number, ref: number, ax: number, ay: number}[]}
 */
export function flattenPiece(piece, u = DZ_PER_LEVEL, k = 1) {
  const out = [];
  const walk = (p, x, y, ref) => {
    out.push({ piece: p, sprite: p.sprite, x, y, dz: ref + gapDepth(p, 0, u, k), ref, ax: p.ax, ay: p.ay, i: out.length });
    if (p.parts) {
      const air = p.gap > 0 && p.gapAir ? p.gapAir * k * GAP_SCALE.value : 0;
      for (const c of p.parts) walk(c.piece, x + c.dx, y + c.dy, ref + gapDepth(p, c.dz, u, k) - (c.dz < 0 ? air : 0));
    }
  };
  walk(piece, 0, 0, 0);
  return out.sort((a, b) => b.dz - a.dz || a.i - b.i);
}

/**
 * Every light of a Piece tree, re-based on the root anchor (dx, dy, x2, y2 in texels, +y up; dz in world px).
 * @param {Piece} piece @param {number} [u] @param {number} [k]  as flattenPiece
 * @returns {Object[]} copies of the light specs
 */
export function pieceLights(piece, u = DZ_PER_LEVEL, k = 1) {
  const out = [];
  for (const n of flattenPiece(piece, u, k)) {
    for (const l of n.piece.lights || []) {
      const c = { ...l, dx: n.x + l.dx, dy: n.y + l.dy, dz: n.ref + gapDepth(n.piece, l.dz || 0, u, k) };
      if (l.x2 !== undefined) { c.x2 = n.x + l.x2; c.y2 = n.y + l.y2; }
      out.push(c);
    }
  }
  return out;
}

/** Every fx spot of a Piece tree, re-based on the root anchor like pieceLights. @param {Piece} piece */
export function pieceFx(piece, u = DZ_PER_LEVEL, k = 1) {
  const out = [];
  for (const n of flattenPiece(piece, u, k)) for (const f of n.piece.fx || []) out.push({ ...f, dx: n.x + f.dx, dy: n.y + f.dy, dz: n.ref + gapDepth(n.piece, f.dz || 0, u, k) });
  return out;
}

/**
 * Put a Piece with all its child slabs on an engine layer and add its lights to the scene.
 * Sprites: layer.add(slab.sprite, { x, y, ax, ay, dz }) - positions in LAYER PX (texels at scale 1), dz in world
 * px. Lights live in WORLD space: a point d layer px from the layer origin is d / p world px, p = parallax(layer.z).
 * Not for ground Pieces (those go to scene.addGround, see ground.js).
 * @param {Object} layer  engine Layer (uses layer.add, layer.z and layer.scene.addLight / flicker)
 * @param {Piece} piece
 * @param {number} x  LAYER PX of the root anchor  @param {number} y  LAYER PX, +y up, 0 = the layer's ground line
 * @param {{dz?: number, flipX?: boolean, scale?: number, caster?: number, tint?: number[], emissive?: number,
 *          lights?: boolean|((light: Object) => boolean), lightGain?: number, radiusGain?: number,
 *          castShadow?: boolean, flicker?: boolean, gap?: number, sprite?: Object}} [o]
 *        dz: offset of the whole piece from the layer plane; flipX: mirror the piece about its anchor (parts,
 *        lights and spot directions included); caster: caster channel for the ROOT slab (others cast nothing);
 *        lights: false = none, or a filter (e.g. l => l.tag === 'street'); lightGain / radiusGain: multipliers;
 *        castShadow: for the lights (default: only tags 'street' and 'shop' cast); flicker: false = no drivers;
 *        gap: factor on the exploded drawing of the pieces that carry piece.gap (default 1, 0 = packed volumes as
 *        authored; sprites, parts, lights and fx all follow gapDepth);
 *        sprite: extra fields for every layer.add (order, relief, step ...)
 * @returns {{sprites: Object[], lights: Object[], fx: {kind: string, x: number, y: number, z: number}[]}}
 *          the live engine objects, and the fx spots in WORLD coordinates
 */
export function placePiece(layer, piece, x, y, o = {}) {
  const scene = layer.scene;
  const p = parallax(layer.z);
  const k = o.scale === undefined ? 1 : o.scale;
  const sx = o.flipX ? -k : k;
  const dz0 = o.dz || 0;
  const out = { sprites: [], lights: [], fx: [] };
  const wantLights = o.lights !== false && scene && typeof scene.addLight === 'function';
  let seq = 0;
  const gk = o.gap === undefined ? 1 : o.gap;
  const u = k / p;                                  // world px of depth per level of a slab on this layer
  const at = (n, d) => n.ref + gapDepth(n.piece, d || 0, u, gk);
  for (const n of flattenPiece(piece, u, gk)) {
    const g = n.piece.gap > 0 ? n.piece.gap * gk * GAP_SCALE.value : 0;
    const sprite = layer.add(n.sprite, {
      gap: g, ...o.sprite, x: x + n.x * sx, y: y + n.y * k, ax: n.ax, ay: n.ay, dz: dz0 + n.dz, flipX: !!o.flipX, scale: k,
      caster: n.piece === piece && o.caster !== undefined ? o.caster : -1, tint: o.tint, emissive: o.emissive,
    });
    out.sprites.push(sprite);
    for (const f of n.piece.fx || []) out.fx.push({ kind: f.kind, x: (x + (n.x + f.dx) * sx) / p, y: (y + (n.y + f.dy) * k) / p, z: layer.z + dz0 + at(n, f.dz) });
    const own = n.piece.lights || [];
    if (!wantLights || !own.length) continue;
    // a slab whose lights all flicker the same way (a neon sign) flickers with them
    const same = own[0].flicker && own.every((l) => l.flicker === own[0].flicker);
    let shared = null;
    for (const l of own) {
      seq++;
      if (typeof o.lights === 'function' && !o.lights(l)) continue;
      const spec = {
        type: l.type || 'point', x: (x + (n.x + l.dx) * sx) / p, y: (y + (n.y + l.dy) * k) / p, z: layer.z + dz0 + at(n, l.dz),
        color: l.color, intensity: (l.intensity === undefined ? 1 : l.intensity) * (o.lightGain === undefined ? 1 : o.lightGain),
        radius: (l.radius || 80) * (o.radiusGain === undefined ? 1 : o.radiusGain), volumetric: l.volumetric || 0,
        castShadow: o.castShadow === undefined ? l.tag === 'street' || l.tag === 'shop' : o.castShadow,
      };
      if (l.size !== undefined) spec.size = l.size;
      if (spec.type === 'spot') {
        const d = l.dir || [0, -1, 0];
        spec.dirX = o.flipX ? -d[0] : d[0]; spec.dirY = d[1]; spec.dirZ = d[2] || 0;
        if (l.angle !== undefined) spec.angle = l.angle;
      }
      if (spec.type === 'tube' && l.x2 !== undefined) { spec.x2 = (x + (n.x + l.x2) * sx) / p; spec.y2 = (y + (n.y + l.y2) * k) / p; spec.z2 = spec.z; }
      if (l.flicker && o.flicker !== false && typeof scene.flicker === 'function') {
        if (!same || !shared) {
          const driver = scene.flicker({ type: l.flicker, seed: hashStr(piece.name + ':' + seq) % 9973 + 1 });
          if (same) { shared = driver; sprite.driver = driver; }
          spec.driver = driver;
        } else spec.driver = shared;
      }
      const light = scene.addLight(spec);
      light.tag = l.tag;
      out.lights.push(light);
    }
  }
  return out;
}

export { Surface };
