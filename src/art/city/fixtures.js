// AZAHAR - city kit, fixtures: weathering (painted in COLOUR ONLY - it never touches the levels) and the small
// things that are bolted to walls (pipes, conduits, boxes, vents, cameras, lamps, posters). Everything here
// draws into a Surface that already holds a wall; coordinates are surface px (top-left origin, +y down).

import { Surface, mix, hash2 } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, toGlyphs } from '../font.js';
import { M, LV, LIGHT, GLOWS, Rng, led, plate, revolve } from './core.js';

// ---------------------------------------------------------------------------------------------------------
// Weathering - colour only
// ---------------------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------------------
// Light on walls: emission ADDED (max) to the opaque texels, in a grain that thins out with the distance,
// so the wall's own texture shows through it and nothing already glowing (a sign, a lit window) is dimmed
// ---------------------------------------------------------------------------------------------------------

const rgbOf = (hex) => { const c = parseInt(hex.slice(1), 16); return [(c >> 16) & 255, (c >> 8) & 255, c & 255]; };
function addGlow(s, px, py, rgb, v) {
  const i = py * s.w + px;
  if (!s.albedo[i * 4 + 3] || hash2(px, py, 71) >= v * 2.6) return;           // a random grain, like light on a rough wall
  const q = i * 3, E = s.emissive;
  E[q] = Math.max(E[q], Math.round(rgb[0] * v)); E[q + 1] = Math.max(E[q + 1], Math.round(rgb[1] * v)); E[q + 2] = Math.max(E[q + 2], Math.round(rgb[2] * v));
}

/**
 * The light of a lit window on the wall round it: a halo round the opening x, y, w, h, the light falling further
 * under the sill. Never inside the opening.
 * @param {Surface} s @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {string} hex  colour of the light (an entry of a GLOWS ramp) @param {{r?: number, k?: number}} [o]
 *        r: reach in px (default 9); k: strength at the frame (default 0.3)
 */
export function windowSpill(s, x, y, w, h, hex, o = {}) {
  const R = o.r || 9, K = o.k === undefined ? 0.3 : o.k, rgb = rgbOf(hex);
  const x0 = Math.max(0, x - R), x1 = Math.min(s.w, x + w + R), y0 = Math.max(0, y - R), y1 = Math.min(s.h, y + h + Math.round(R * 2.2));
  for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
    if (px >= x && px < x + w && py >= y && py < y + h) continue;
    const dx = Math.max(x - px, 0, px - (x + w - 1)), dy = py < y ? (y - py) * 1.4 : py >= y + h ? (py - y - h + 1) / 2.2 : 0;
    const f = 1 - Math.hypot(dx, dy) / R;
    if (f > 0) addGlow(s, px, py, rgb, K * f * f);
  }
  return s;
}

/**
 * A pool of light round (cx, cy), rx x ry, strongest at its centre: a lamp in a room seen through a window.
 * @param {Surface} s @param {number} cx @param {number} cy @param {number} rx @param {number} ry @param {string} hex
 * @param {number} k  strength at the centre @param {number[]} [clip]  [x, y, w, h]: only inside it
 */
export function poolGlow(s, cx, cy, rx, ry, hex, k, clip = null) {
  const rgb = rgbOf(hex), c = clip || [0, 0, s.w, s.h];
  const x0 = Math.max(0, c[0], Math.floor(cx - rx)), x1 = Math.min(s.w, c[0] + c[2], Math.ceil(cx + rx));
  const y0 = Math.max(0, c[1], Math.floor(cy - ry)), y1 = Math.min(s.h, c[1] + c[3], Math.ceil(cy + ry));
  for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
    const f = 1 - Math.hypot((px - cx) / Math.max(1, rx), (py - cy) / Math.max(1, ry));
    if (f > 0) addGlow(s, px, py, rgb, k * f);
  }
  return s;
}

/**
 * A wash of coloured light over a rectangle, strongest on the side it comes from ('left' | 'right' | 'up' |
 * 'down' = from below), falling off with the square of the distance.
 * @param {Surface} s @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {string} hex @param {number} k  strength on that side @param {string} [from]
 */
export function washGlow(s, x, y, w, h, hex, k, from = 'left') {
  const rgb = rgbOf(hex), x0 = Math.max(0, x), x1 = Math.min(s.w, x + w), y0 = Math.max(0, y), y1 = Math.min(s.h, y + h);
  for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
    const t = from === 'left' ? (px - x) / w : from === 'right' ? (x + w - 1 - px) / w : from === 'up' ? (py - y) / h : (y + h - 1 - py) / h;
    const f = 1 - t;
    if (f > 0) addGlow(s, px, py, rgb, k * f * f);
  }
  return s;
}

/**
 * Big soft patches of dirt and of slightly cleaner wall: calm clusters, never per-pixel noise.
 * @param {Surface} s @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {number} seed @param {number} [k]  strength, 1 = default
 */
export function grime(s, x, y, w, h, seed, k = 1) {
  s.noise(x, y, w, h, [null, null, null, null, null, { sh: -0.3 * k, atop: true }, { sh: -0.55 * k, atop: true }], { scale: 46, seed, octaves: 2 });
  s.noise(x, y, w, h, [{ sh: 0.3 * k, atop: true }, null, null, null, null, null, null], { scale: 38, seed: seed + 17, octaves: 2 });
  return s;
}

/**
 * Rain streaks hanging from a horizontal edge (under parapets, sills, bands).
 * @param {Surface} s @param {number} x @param {number} y  the edge @param {number} w  its length
 * @param {number} maxLen  longest streak in px @param {number} seed
 * @param {{density?: number, mat?: Object}} [o]  density: streaks per px of edge (default 0.05); mat: default darkens
 */
export function streaks(s, x, y, w, maxLen, seed, o = {}) {
  const rnd = new Rng(seed);
  const n = Math.max(1, Math.round(w * (o.density === undefined ? 0.05 : o.density)));
  for (let i = 0; i < n; i++) {
    s.stain(x + rnd.int(0, Math.max(0, w - 1)), y, Math.max(3, Math.round(maxLen * rnd.range(0.3, 1))), {
      width: rnd.pick([2, 2, 3, 3, 4]), seed: rnd.int(1, 99999), wobble: 0.7, taper: 0.7, fade: 0.6,
      mat: o.mat || { sh: rnd.pick([-0.5, -0.7, -1]), atop: true },
    });
  }
  return s;
}

/** A rust run below a bolt, bracket or pipe joint. */
export function rustRun(s, x, y, len, seed, width = 2) {
  return s.stain(x, y, len, { width, seed, wobble: 0.6, mat: { c: PAL.rust[1], a: 0.5, atop: true } });
}

/** A wandering crack running down from (x, y): dark line with a lighter lip on its upper part. R = wall ramp. */
export function crack(s, x, y, len, seed, R) {
  const rnd = new Rng(seed);
  const pts = [x, y];
  let cx = x;
  let cy = y;
  while (cy < y + len) { cy += rnd.int(3, 7); cx += rnd.int(-3, 3); pts.push(cx, Math.min(cy, y + len)); }
  const half = pts.slice(0, Math.max(4, (pts.length >> 2) * 2));
  s.polyline(half.map((v, i) => (i & 1 ? v : v + 1)), { c: R[3], atop: true });
  s.polyline(pts, { c: R[0], atop: true });
  if (pts.length > 8) {
    const k = (rnd.int(1, (pts.length >> 1) - 2)) * 2;
    s.line(pts[k], pts[k + 1], pts[k] + rnd.pick([-6, 6]), pts[k + 1] + rnd.int(3, 6), { c: R[0], atop: true });
  }
  return s;
}

/**
 * A patch of fallen render that shows the brick underneath, one level below the wall face.
 * @param {Surface} s @param {number} cx @param {number} cy @param {number} rx @param {number} ry
 * @param {number} seed @param {string[]} R  wall ramp (for the broken edge) @param {number} [level]  default wall - 1
 */
export function brickPatch(s, cx, cy, rx, ry, seed, R, level = LV.wall - 1) {
  const w = rx * 2 + 8;
  const h = ry * 2 + 8;
  const p = new Surface(w, h).blotch(w / 2, h / 2, rx, ry, M.brick[0], { seed, rough: 0.9 });
  p.bricks(0, 0, w, h, 8, 4, (bx, by, bw, bh, col, row, r) => {
    p.rect(bx, by, bw - 1, bh - 1, { c: M.brick[1 + Math.floor(r * 2.6)], atop: true });
  }, { seed });
  p.outline(R[1], { where: 'inside', sides: 'tl' }).outline(R[3], { where: 'inside', sides: 'b' });
  s.blit(p, Math.round(cx - w / 2), Math.round(cy - h / 2), { dh: level });
  return s;
}

const POSTER_WORDS = [toGlyphs('SE BUSCA'), 'スト', toGlyphs('CIRCO'), toGlyphs('VOTA'), toGlyphs('OFERTA'), toGlyphs('FIESTA'), toGlyphs('CLASES'), 'ウリ', toGlyphs('MUDANZAS'), 'ネコ', toGlyphs('LUCHA'), 'カシ', toGlyphs('BAILE'), toGlyphs('HOY'), toGlyphs('LIBRE'), 'カイ', toGlyphs('TARDE'), toGlyphs('VEN')];

/**
 * One pasted paper poster with a tiny layout (header, picture, text lines, tear-off tabs), wrinkles and a
 * lifted corner. Colour only unless `level` is given.
 * @param {Surface} s @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {Rng} rnd @param {number} [level]
 */
export function poster(s, x, y, w, h, rnd, level) {
  const T = rnd.pick([M.paper, M.paper, M.canvasCream, M.paintYellow, M.plasterRose, M.paintTeal, M.cloth]);
  const ink = rnd.pick([PAL.iron[1], PAL.burgundy[1], PAL.tileBlue[0], PAL.awningGreen[0], PAL.iron[0]]);
  const base = { c: T[3], g: GLOSS.matte };
  if (level !== undefined) base.h = level;
  s.rect(x, y, w, h, base);
  s.clipped(x, y, w, h, () => {
    const soft = mix(T[3], ink, 0.55);
    const v = rnd.int(0, 3);
    let ty = y + 2;
    if (v === 0) {
      const hb = Math.max(4, Math.round(h * 0.3));
      s.rect(x, y, w, hb, ink);
      if (w >= 14) s.text(rnd.pick(POSTER_WORDS), x + (w >> 1), y + Math.max(0, (hb - 5) >> 1), { font: FONT_TINY, mat: T[4], align: 'center' });
      ty = y + hb + 2;
    } else if (v === 1) {
      const r = Math.max(2, Math.min(w, h) / 4);
      s.circle(x + (w >> 1), y + 2 + r, r, ink).circle(x + (w >> 1) - 1, y + 1 + r, Math.max(1, r - 2), soft);
      ty = y + 5 + 2 * r;
    } else if (v === 2) {
      if (w >= 14) s.text(rnd.pick(POSTER_WORDS), x + (w >> 1), y + 2, { font: FONT_TINY, mat: ink, align: 'center' });
      ty = y + 10;
    } else {
      for (let i = -h; i < w; i += 6) s.line(x + i, y + h - 1, x + i + h, y, soft, 2);
      s.rect(x + 2, y + (h >> 1) - 3, w - 4, 7, T[4]);
      if (w >= 16) s.text(rnd.pick(POSTER_WORDS), x + (w >> 1), y + (h >> 1) - 2, { font: FONT_TINY, mat: ink, align: 'center' });
      ty = y + h;
    }
    for (let yy = ty; yy < y + h - (v === 2 ? 6 : 2); yy += 2) s.hline(x + 2, yy, Math.round((w - 4) * rnd.range(0.5, 1)), soft);
    if (v === 2) for (let xx = x + 1; xx < x + w - 1; xx += 3) s.vline(xx, y + h - 5, 5, soft);
    s.noise(x, y, w, h, [null, null, null, { sh: -0.6, atop: true }], { scale: 6, seed: rnd.int(1, 9999) });
    s.vline(x + w - 1, y, h, T[1]).hline(x, y + h - 1, w, T[1]);
    const cx = rnd.chance(0.5) ? x : x + w - 3;
    s.tri(cx, y, cx + 2, y, cx + (cx === x ? 0 : 2), y + 2, T[4]);
  });
  return s;
}

/**
 * A cluster of overlapping posters inside a zone (some half torn away: their strips of paper remain).
 * @param {Surface} s @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {Rng} rnd @param {number} [level]
 */
export function posters(s, x, y, w, h, rnd, level) {
  const n = Math.max(1, Math.round((w * h) / 520 * rnd.range(0.6, 1.2)));
  for (let i = 0; i < n; i++) {
    const pw = rnd.int(12, Math.max(12, Math.min(24, w - 2)));
    const ph = rnd.int(14, Math.max(14, Math.min(30, h - 1)));
    const px = x + rnd.int(0, Math.max(0, w - pw));
    const py = y + rnd.int(0, Math.max(0, h - ph));
    if (rnd.chance(0.25)) {
      // torn remains: a few ragged strips of paper
      const T = M.paper;
      for (let k = 0; k < 3; k++) s.blotch(px + rnd.int(2, pw - 2), py + rnd.int(2, ph - 2), rnd.int(2, 5), rnd.int(2, 4), { c: T[2 + (k & 1)], atop: true }, { seed: rnd.int(1, 999), rough: 0.9 });
    } else poster(s, px, py, pw, ph, rnd, level);
  }
  return s;
}

/**
 * A spray-paint tag: a few loopy strokes, an underline and drips. Colour only, only on existing texels.
 * @param {Surface} s @param {number} x @param {number} y @param {number} w @param {number} h @param {Rng} rnd
 */
export function graffiti(s, x, y, w, h, rnd) {
  const col = rnd.pick([PAL.neonCyanOff[1], PAL.neonMagentaOff[1], PAL.tileYellow[1], PAL.clothWhite[2], PAL.plasticRed[1], PAL.neonGreenOff[1], PAL.neonVioletOff[1]]);
  const m = { c: col, atop: true };
  const n = Math.max(3, Math.round(w / 9));
  const pts = [];
  for (let i = 0; i <= n; i++) pts.push([x + 2 + ((w - 4) * i) / n + rnd.range(-2, 2), y + 2 + rnd.range(0, Math.max(1, h - 5))]);
  s.clipped(x - 1, y - 2, w + 2, h + 12, () => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      s.bezier(a[0], a[1], (a[0] + b[0]) / 2 + rnd.range(-5, 5), Math.min(a[1], b[1]) - rnd.range(0, h * 0.5), b[0], b[1], m, rnd.chance(0.35) ? 2 : 1);
    }
    s.bezier(x + 1, y + h - 2, x + w / 2, y + h + 1, x + w - 2, y + h - 3, m);
    for (let i = 0; i < 2; i++) s.stain(x + rnd.int(3, Math.max(3, w - 3)), y + h - 2, rnd.int(3, 8), { width: 1, seed: rnd.int(1, 999), mat: m, wobble: 0, fade: 0.3 });
  });
  return s;
}

/** A little sticker (colour only). */
export function sticker(s, x, y, rnd) {
  const c = rnd.pick([PAL.plasticRed[1], PAL.plasticYellow[2], PAL.plasticBlue[1], PAL.clothWhite[2], PAL.neonGreenOff[1], PAL.neonMagentaOff[1]]);
  const w = rnd.int(3, 5);
  const h = rnd.int(2, 4);
  s.rect(x, y, w, h, { c, atop: true }).px(x, y, { sh: 1, atop: true }).px(x + w - 1, y + h - 1, { sh: -1, atop: true });
  return s;
}

// ---------------------------------------------------------------------------------------------------------
// Pipes, conduits, boxes
// ---------------------------------------------------------------------------------------------------------

/**
 * Vertical drainpipe, 5 px wide, as a two-level stack (LV.pilaster outer, LV.sill front) with socket collars
 * and wall straps; some joints bleed rust.
 * @param {Surface} s @param {number} x  left of the pipe @param {number} y0 @param {number} y1  first / last row
 * @param {string[]} R  ramp @param {Rng} rnd
 */
export function drainpipe(s, x, y0, y1, R, rnd) {
  x = Math.round(x);
  revolve(s, x + 2.5, y0, y1, 2.5, 2, LV.frame, R, { g: GLOSS.metal });
  for (let y = y0 + rnd.int(8, 26); y < y1 - 10; y += rnd.int(40, 56)) {
    s.rect(x - 1, y, 7, 2, { c: R[3], h: LV.sill, g: GLOSS.metal }).hline(x - 1, y + 1, 7, R[1]);
    s.rect(x - 3, y + 6, 11, 2, { c: R[1], h: LV.band, g: GLOSS.iron }).px(x - 3, y + 6, R[3]).px(x + 7, y + 6, R[3]);
    s.rect(x, y + 6, 5, 2, { c: R[2], h: LV.sill, g: GLOSS.metal }).hline(x, y + 7, 5, R[0]);
    if (rnd.chance(0.5)) rustRun(s, x + 6, y + 8, rnd.int(8, 22), rnd.int(1, 9999));
  }
  return s;
}

/**
 * A 2 px conduit along an axis-aligned path, on LV.band, with clips one level up.
 * @param {Surface} s @param {number[]} pts  [x0, y0, x1, y1, ...]: top-left corners of the 2 px path
 * @param {string[]} R @param {{level?: number}} [o]
 */
export function conduit(s, pts, R, o = {}) {
  const level = o.level === undefined ? LV.band : o.level;
  const g = GLOSS.metal;
  for (let i = 0; i + 3 < pts.length; i += 2) {
    const x0 = Math.round(pts[i]);
    const y0 = Math.round(pts[i + 1]);
    const x1 = Math.round(pts[i + 2]);
    const y1 = Math.round(pts[i + 3]);
    if (y0 === y1) {
      const a = Math.min(x0, x1);
      const len = Math.abs(x1 - x0) + 2;
      s.rect(a, y0, len, 1, { c: R[3], h: level, g }).rect(a, y0 + 1, len, 1, { c: R[1], h: level, g });
      for (let x = a + 7; x < a + len - 5; x += 18) s.rect(x, y0 - 1, 2, 4, { c: R[2], h: level + 1, g }).px(x, y0 - 1, R[4]);
    } else {
      const a = Math.min(y0, y1);
      const len = Math.abs(y1 - y0) + 2;
      s.rect(x0, a, 1, len, { c: R[3], h: level, g }).rect(x0 + 1, a, 1, len, { c: R[1], h: level, g });
      for (let y = a + 7; y < a + len - 5; y += 18) s.rect(x0 - 1, y, 4, 2, { c: R[2], h: level + 1, g }).px(x0 - 1, y, R[4]);
    }
  }
  return s;
}

/** A sagging cable on the wall (1 px, LV.band). */
export function cable(s, x0, y0, x1, y1, drop, col = PAL.rubber[0], level = LV.band) {
  return s.sag(x0, y0, x1, y1, drop, { c: col, h: level, g: 0.3 });
}

/** A 7 x 8 junction box on LV.frame. */
export function junctionBox(s, x, y, R) {
  plate(s, x, y, 7, 8, R, LV.frame, { g: GLOSS.paint });
  s.hline(x + 1, y + 2, 5, R[1]).px(x + 1, y + 1, R[4]).px(x + 5, y + 6, R[0]);
  return s;
}

/** A louvred vent: frame on LV.band, slats painted inside it. */
export function vent(s, x, y, w, h, R) {
  s.rect(x, y, w, h, { c: R[2], h: LV.band, g: GLOSS.paint });
  s.rect(x + 1, y + 1, w - 2, h - 2, { c: PAL.iron[0], h: LV.wall, g: 0.2 });
  for (let yy = y + 1; yy < y + h - 1; yy += 2) s.hline(x + 1, yy, w - 2, R[3]);
  return s;
}

/** A round extractor: ring on LV.frame around a recess with fan blades and a hub. */
export function fanVent(s, cx, cy, r, R) {
  s.circle(cx, cy, r, { c: R[2], h: LV.frame, g: GLOSS.paint });
  s.circle(cx, cy, r - 1, { c: PAL.iron[0], h: LV.grille, g: 0.2 });
  for (let a = 0; a < 3; a++) {
    const t = a * 2.094 + 0.5;
    s.line(cx, cy, cx + Math.round(Math.cos(t) * (r - 2)), cy + Math.round(Math.sin(t) * (r - 2)), PAL.iron[2]);
  }
  s.hline(cx - r + 1, cy, 2 * r - 1, { c: R[1], h: LV.band }).vline(cx, cy - r + 1, 2 * r - 1, { c: R[1], h: LV.band });
  s.px(cx, cy, { c: R[4], h: LV.frame });
  return s;
}

/** Electric meter cabinet (15 x 19) on LV.pilaster with two dial windows, a seal and a status LED. */
export function meterBox(s, x, y, rnd) {
  const R = M.metalPale;
  plate(s, x, y, 15, 19, R, LV.pilaster);
  s.frame(x + 1, y + 1, 13, 17, R[1]);
  for (const wx of [x + 3, x + 8]) {
    s.rect(wx, y + 3, 4, 4, { c: PAL.glass[1], h: LV.frame, g: GLOSS.glass }).px(wx + 1, y + 4, PAL.paper[3]).px(wx + 2, y + 5, PAL.glass[3]);
  }
  led(s, x + 12, y + 10, rnd.chance(0.7) ? 'green' : 'red');
  s.rect(x + 3, y + 10, 6, 3, M.paper[3]).hline(x + 4, y + 11, 4, M.paper[1]);
  s.px(x + 11, y + 14, R[0]).px(x + 11, y + 15, R[4]);
  return s;
}

/** Intercom panel (8 x 15) on LV.band: camera eye, name tags, buttons and an LED. */
export function intercom(s, x, y, rnd) {
  const R = M.metalPale;
  plate(s, x, y, 8, 15, R, LV.band, { g: GLOSS.metal });
  s.rect(x + 3, y + 2, 2, 2, { c: PAL.glass[0], g: GLOSS.glass }).px(x + 3, y + 2, PAL.glass[3]);
  for (let r = 0; r < 4; r++) s.hline(x + 1, y + 6 + r * 2, 3, M.paper[3]).px(x + 5, y + 6 + r * 2, R[0]).px(x + 6, y + 6 + r * 2, R[4]);
  led(s, x + 6, y + 2, rnd.chance(0.5) ? 'green' : 'red');
  return s;
}

/**
 * CCTV camera on a short arm (levels LV.band .. 9), with its red LED.
 * @param {Surface} s @param {number} x  x of the wall plate @param {number} y  top @param {number} [dir]  1 = looks right, -1 = left
 */
export function cctv(s, x, y, dir = 1) {
  const F = M.frame;
  const B = M.paintWhite;
  s.rect(x, y, 3, 5, { c: F[2], h: LV.band, g: GLOSS.iron });
  s.rect(dir > 0 ? x + 2 : x - 3, y + 1, 4, 2, { c: F[1], h: LV.pilaster, g: GLOSS.iron });
  const bx = dir > 0 ? x + 3 : x - 10;
  s.rect(bx, y + 3, 10, 4, { c: B[2], h: 9, g: GLOSS.plastic }).hline(bx, y + 3, 10, B[3]).hline(bx, y + 6, 10, B[1]);
  s.rect(dir > 0 ? bx + 8 : bx, y + 4, 2, 2, { c: PAL.glass[0], g: GLOSS.glass });
  led(s, dir > 0 ? bx + 6 : bx + 3, y + 5, 'red');
  return s;
}

/** A small enamel plate with a number or short word (LV.band). Returns its width. */
export function numberPlate(s, x, y, text, R = M.tileBlue) {
  const w = s.measure(String(text), FONT_TINY).w + 4;
  plate(s, x, y, w, 9, R, LV.band, { g: GLOSS.tile });
  s.text(String(text), x + 2, y + 2, { font: FONT_TINY, mat: PAL.tileWhite[3] });
  return w;
}

/**
 * A wall lamp that really lights: draws the fitting and registers its light on the slab.
 * @param {import('./core.js').Slab} b @param {number} x  centre x @param {number} y  centre y
 * @param {'bulkhead'|'tube'|'spot'} kind @param {string} [color]  LIGHT / GLOWS name (default 'warm')
 * @param {{len?: number, dir?: number, flicker?: string|null, intensity?: number, radius?: number}} [o]
 *        len: tube length (default 22); dir: side the spot arm goes (1 right, -1 left)
 */
export function wallLamp(b, x, y, kind, color = 'warm', o = {}) {
  const s = b.s;
  const W = GLOWS[color] || GLOWS.warm;
  const F = M.frame;
  const glass = (lv, k) => ({ c: mix(W[3], PAL.paper[2], 0.5), e: W[k], h: lv, g: GLOSS.glass });
  if (kind === 'tube') {
    const len = o.len || 22;
    const x0 = Math.round(x - len / 2);
    s.rect(x0, y - 1, len, 3, { c: M.metalPale[1], h: LV.frame, g: GLOSS.metal }).hline(x0, y - 1, len, M.metalPale[3]);
    s.rect(x0 + 2, y, len - 4, 1, glass(LV.pilaster, 3)).px(x0 + 1, y, M.metalPale[0]).px(x0 + len - 2, y, M.metalPale[0]);
    b.light(x0 + 2, y + 1.5, { type: 'tube', x2: x0 + len - 2, y2: y + 1.5, color: LIGHT[color], intensity: o.intensity || 0.9, radius: o.radius || 70, dz: -10, flicker: o.flicker === undefined ? null : o.flicker, tag: 'lamp' });
  } else if (kind === 'spot') {
    const d = o.dir || 1;
    s.rect(x - 1, y - 1, 3, 3, { c: F[2], h: LV.band, g: GLOSS.iron });
    s.rect(x, y - 5, 1, 4, { c: F[1], h: LV.frame, g: GLOSS.iron });
    s.rect(d > 0 ? x : x - 6, y - 6, 7, 1, { c: F[2], h: LV.pilaster, g: GLOSS.iron });
    const hx = x + d * 6;
    s.rect(hx - 1, y - 6, 3, 2, { c: F[2], h: LV.sill, g: GLOSS.iron });
    s.rect(hx - 2, y - 4, 5, 2, { c: F[1], h: LV.sill, g: GLOSS.iron }).hline(hx - 2, y - 4, 5, F[3]);
    s.rect(hx - 1, y - 2, 3, 1, glass(LV.sill, 3));
    b.light(hx + 0.5, y - 1, { type: 'spot', dir: [0, -1, 0.15], angle: 0.75, color: LIGHT[color], intensity: o.intensity || 1.4, radius: o.radius || 96, dz: -12, volumetric: 0.3, flicker: o.flicker === undefined ? null : o.flicker, tag: 'lamp' });
  } else {
    s.rect(x - 5, y - 3, 11, 7, { c: F[1], h: LV.band, g: GLOSS.iron });
    s.oval(x - 4, y - 2, 9, 5, { c: M.metalPale[2], h: LV.pilaster, g: GLOSS.metal });
    s.oval(x - 3, y - 1, 7, 3, glass(LV.sill, 2)).hline(x - 1, y, 3, glass(LV.sill, 3));
    s.vline(x - 2, y - 1, 3, { c: F[0], e: 0 }).vline(x + 2, y - 1, 3, { c: F[0], e: 0 });
    b.light(x + 0.5, y + 1, { type: 'point', color: LIGHT[color], intensity: o.intensity || 1.1, radius: o.radius || 72, dz: -12, flicker: o.flicker === undefined ? null : o.flicker, tag: 'lamp' });
  }
  return b;
}
