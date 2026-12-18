// AZAHAR - city kit, attachments: the child slabs that hang on a facade and give it real depth in parallax -
// balconies with see-through railings, AC units, awnings and canopies, fire stairs, ladders, satellite dishes,
// laundry lines, planters, cable spans with festoon bulbs, bracket lamps and exhaust ducts.
//
// DEPTH: an attachment's own level 0 is the wall face it is mounted on, so hang it with dz = DZ_FLUSH (-5)
// on a facade slab. Things that reach further out than 12 levels are trees of slabs: e.g. a balcony is
//   root (floor plate, corbels and the rail returns: a 12-level stack) -> clutter on the floor (dz -7)
//   -> the front railing (dz -14, flat and see-through) -> cloth / planters outside the railing (dz -16).
// All dz of parts are relative to the piece's own reference plane (world px, negative = nearer).

import { Surface, mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY } from '../font.js';
import { M, LIGHT, GLOWS, Rng, Slab, dzOf, edges, glow, dim, pillow, ball, revolve, revolveH, plate, led } from './core.js';
import { rustRun } from './fixtures.js';

const IRON = PAL.iron;

// ---------------------------------------------------------------------------------------------------------
// Small shared painters
// ---------------------------------------------------------------------------------------------------------

/** A terracotta (or plastic) pot with a plant, bottom-centre at (cx, yb). Levels base+1 .. base+3. */
export function potPlant(s, cx, yb, rnd, base = 0, o = {}) {
  const pw = o.pw || rnd.int(5, 8);
  const ph = o.ph || rnd.int(4, 7);
  const P = o.pot || rnd.pick([M.terracotta, M.terracotta, M.paintBlue, M.paintWhite, M.rubber]);
  const kind = o.kind || rnd.pick(['bush', 'bush', 'spiky', 'tall', 'flowers', 'cactus']);
  const L = rnd.chance(0.5) ? M.leaf : PAL.moss;
  const x0 = Math.round(cx - pw / 2);
  const top = yb - ph;
  const leafM = (t, lv) => ({ c: L[t], h: base + lv, g: GLOSS.leaf, e: 0 });
  if (kind === 'spiky') {
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + (i - 3) * 0.33; const len = rnd.int(7, 12); s.line(cx, top, Math.round(cx + Math.cos(a) * len), Math.round(top + Math.sin(a) * len), leafM(1 + (i & 1), 2)); }
    s.line(cx, top, cx, top - rnd.int(9, 13), leafM(3, 3));
  } else if (kind === 'tall') {
    const hh = rnd.int(12, 20);
    s.vline(cx, top - hh, hh, { c: M.bark[1], h: base + 2 });
    for (let i = 0; i < 4; i++) { const yy = top - hh + i * 4; const d = i & 1 ? 1 : -1; s.oval(cx + (d > 0 ? 0 : -5), yy - 2, 6, 4, leafM(1 + (i % 3), 2 + (i & 1))); }
    s.oval(cx - 3, top - hh - 4, 7, 5, leafM(2, 3));
  } else if (kind === 'cactus') {
    const hh = rnd.int(8, 13);
    s.roundRect(cx - 2, top - hh, 4, hh, 2, leafM(2, 2)).vline(cx - 1, top - hh + 1, hh - 1, L[3]);
    s.rect(cx + 2, top - hh + 4, 3, 2, leafM(1, 2)).rect(cx + 3, top - hh + 1, 2, 4, leafM(2, 2));
    if (rnd.chance(0.5)) s.px(cx, top - hh - 1, { c: PAL.flower[3], h: base + 3 });
  } else {
    const rx = rnd.int(4, 6);
    const ry = rnd.int(4, 6);
    s.blotch(cx, top - ry + 1, rx, ry, leafM(1, 2), { seed: rnd.int(1, 9999), rough: 0.7 });
    s.blotch(cx - 1, top - ry, rx - 2, ry - 2, leafM(2, 3), { seed: rnd.int(1, 9999), rough: 0.7 });
    s.speckle(cx - rx, top - 2 * ry, rx * 2, ry * 2, { c: L[3], atop: true }, { density: 0.1, seed: rnd.int(1, 9999) });
    if (kind === 'flowers') {
      const F = rnd.pick([PAL.flower, PAL.orange, PAL.tileYellow, PAL.clothWhite]);
      s.scatter(cx - rx, top - 2 * ry + 1, rx * 2, ry * 2 - 2, rnd.int(3, 6), rnd.int(1, 9999), (px, py) => { if (s.opaque(px, py)) s.px(px, py, { c: F[3], atop: true }); });
    }
  }
  s.poly([x0, top, x0 + pw - 1, top, x0 + pw - 2, yb - 1, x0 + 1, yb - 1], { c: P[2], h: base + 2, g: GLOSS.brick, e: 0 });
  s.hline(x0, top, pw, { c: P[3], h: base + 3 }).vline(x0 + pw - 2, top + 1, ph - 1, P[1]);
}

/** A butane bottle (the orange "bombona"), bottom-centre at (cx, yb): 9 x 17 px, levels base+1 .. base+3. */
export function gasBottle(s, cx, yb, base = 0) {
  const O = M.paintOrange;
  revolve(s, cx + 0.5, yb - 13, yb - 1, 4.5, 3, base, O, { g: GLOSS.paint });
  s.hline(cx - 3, yb - 14, 8, { c: O[3], h: base + 2 }).hline(cx - 2, yb - 15, 6, { c: O[2], h: base + 2 });
  s.rect(cx - 2, yb - 17, 6, 2, { c: IRON[2], h: base + 2, g: GLOSS.iron }).px(cx + 1, yb - 18, { c: M.brass[3], h: base + 2 });
  s.hline(cx - 4, yb - 9, 9, O[1]).hline(cx - 4, yb - 1, 9, O[0]);
}

/** A folding chair seen from the front, bottom-centre at (cx, yb). */
export function chair(s, cx, yb, rnd, base = 0) {
  const C = rnd.pick([M.paintWhite, M.paintGreen, M.woodPale, M.paintRed]);
  const m = { c: C[2], h: base + 1, g: GLOSS.plastic };
  s.vline(cx - 5, yb - 20, 20, m).vline(cx + 5, yb - 20, 20, m);
  s.rect(cx - 5, yb - 20, 11, 6, { c: C[2], h: base + 1, g: GLOSS.plastic }).hline(cx - 5, yb - 20, 11, C[3]);
  for (let x = cx - 3; x < cx + 5; x += 2) s.vline(x, yb - 19, 4, C[1]);
  s.rect(cx - 6, yb - 10, 13, 3, { c: C[3], h: base + 3, g: GLOSS.plastic }).hline(cx - 6, yb - 8, 13, C[1]);
  s.vline(cx - 6, yb - 7, 7, { c: C[1], h: base + 3 }).vline(cx + 6, yb - 7, 7, { c: C[1], h: base + 3 });
}

/** A plastic crate (or a stack of them), bottom-left at (x, yb): 12 x 8 each. */
export function crateStack(s, x, yb, n, rnd, base = 0) {
  for (let i = 0; i < n; i++) {
    const C = rnd.pick([M.paintRed, M.paintBlue, M.paintYellow, M.paintGreen, M.rubber]);
    const y = yb - 8 * (i + 1);
    const ox = i ? rnd.int(-1, 1) : 0;
    s.rect(x + ox, y, 12, 8, { c: C[2], h: base + 3, g: GLOSS.plastic });
    s.hline(x + ox, y, 12, C[3]).hline(x + ox, y + 7, 12, C[0]);
    for (let xx = x + ox + 2; xx < x + ox + 11; xx += 3) s.rect(xx, y + 2, 2, 4, { c: C[0], h: base + 2 });
  }
}

/** A plastic stool, bottom-centre at (cx, yb): 13 x 15 px, levels base+1 .. base+3. */
export function plasticStool(s, cx, yb, rnd, base = 0) {
  const C = rnd.pick([M.paintRed, M.paintBlue, M.paintGreen, M.paintWhite, M.paintYellow]);
  const leg = { c: C[1], h: base + 1, g: GLOSS.plastic };
  s.line(cx - 4, yb - 12, cx - 6, yb - 1, leg).line(cx + 4, yb - 12, cx + 6, yb - 1, leg);
  s.line(cx - 1, yb - 12, cx - 2, yb - 1, { c: C[0], h: base + 1 }).line(cx + 1, yb - 12, cx + 2, yb - 1, { c: C[0], h: base + 1 });
  s.hline(cx - 5, yb - 6, 11, leg);
  s.rect(cx - 5, yb - 15, 11, 3, { c: C[2], h: base + 3, g: GLOSS.plastic }).hline(cx - 5, yb - 15, 11, C[4]).hline(cx - 5, yb - 13, 11, C[1]);
}

/** A knotted rubbish bag, bottom-centre at (cx, yb): about 13 x 11 px, levels base+1 .. base+3. */
export function rubbishBag(s, cx, yb, rnd, base = 0) {
  const C = rnd.chance(0.75) ? M.paintBlack : rnd.pick([M.paintBlue, M.paintGreen, M.cloth]);
  const rx = rnd.int(5, 7);
  const ry = rnd.int(4, 5);
  ball(s, cx + 0.5, yb - ry, rx, 3, base, C, { ry, g: GLOSS.plastic });
  s.rect(cx - 1, yb - 2 * ry - 2, 3, 3, { c: C[2], h: base + 2, g: GLOSS.plastic }).px(cx, yb - 2 * ry - 3, { c: C[3], h: base + 2 });
  s.line(cx - rx + 2, yb - ry - 1, cx - 1, yb - 2 * ry + 1, { c: C[4], atop: true }).px(cx + 2, yb - ry + 1, { c: C[4], atop: true });
}

/** A hanging piece of cloth, top-left at (x, y). kind: 'shirt' | 'trousers' | 'sheet' | 'towel' | 'socks' | 'dress' | 'pants'. Level 1. */
export function garment(s, x, y, kind, rnd, level = 1) {
  const C = rnd.pick([M.cloth, M.cloth, M.canvasBlue, M.canvasRed, M.canvasOchre, M.plasterRose, M.paintTeal, M.canvasCream, M.paintBlack, M.canvasGreen]);
  const m = { c: C[2], h: level, g: GLOSS.cloth, e: 0 };
  const dk = C[1];
  const lt = C[3];
  let w = 0;
  if (kind === 'shirt') {
    w = 15;
    s.poly([x + 3, y, x + 11, y, x + 14, y + 3, x + 12, y + 6, x + 11, y + 5, x + 11, y + 15, x + 3, y + 15, x + 3, y + 5, x + 2, y + 6, x, y + 3], m);
    s.vline(x + 7, y + 1, 14, dk).line(x + 5, y, x + 7, y + 2, lt).line(x + 9, y, x + 7, y + 2, lt).hline(x + 3, y + 15, 9, dk);
  } else if (kind === 'trousers') {
    w = 11;
    s.rect(x, y, 11, 5, m).rect(x, y + 5, 5, 17, m).rect(x + 6, y + 5, 5, 17, m);
    s.hline(x, y, 11, lt).vline(x + 4, y + 5, 17, dk).vline(x + 10, y + 1, 21, dk).hline(x, y + 21, 5, dk).hline(x + 6, y + 21, 5, dk);
  } else if (kind === 'sheet') {
    w = rnd.int(22, 34);
    const hh = rnd.int(16, 24);
    s.rect(x, y, w, hh, m);
    for (let i = 0; i < w; i++) if (Math.sin(i * 0.7 + x) > 0.3) s.px(x + i, y + hh, m);
    for (let i = 3 + rnd.int(0, 3); i < w - 2; i += rnd.int(5, 8)) s.vline(x + i, y + 1, hh - 1, dk).vline(x + i + 1, y + 1, hh - 3, lt);
    if (rnd.chance(0.4)) for (let j = 4; j < hh - 2; j += 5) s.hline(x, y + j, w, { c: mix(C[2], PAL.tileBlue[1], 0.4), atop: true });
  } else if (kind === 'towel') {
    w = rnd.int(8, 11);
    const hh = rnd.int(12, 18);
    s.rect(x, y, w, hh, m).hline(x, y + hh - 3, w, lt).hline(x, y + hh - 1, w, dk).vline(x + w - 1, y, hh, dk);
    for (let i = 0; i < w; i += 2) s.px(x + i, y + hh, m);
  } else if (kind === 'socks') {
    w = 9;
    for (const ox of [0, 5]) s.rect(x + ox, y, 3, 7, m).rect(x + ox, y + 6, 4, 2, m).px(x + ox, y, lt);
  } else if (kind === 'dress') {
    w = 13;
    s.poly([x + 4, y, x + 8, y, x + 9, y + 6, x + 12, y + 19, x, y + 19, x + 3, y + 6], m);
    s.px(x + 4, y, lt).px(x + 8, y, lt).line(x + 6, y + 7, x + 5, y + 18, dk).line(x + 8, y + 7, x + 9, y + 18, dk).hline(x + 3, y + 6, 7, dk);
  } else {
    w = 9;
    s.poly([x, y, x + 8, y, x + 8, y + 3, x + 5, y + 6, x + 3, y + 6, x, y + 3], m);
    s.hline(x, y, 9, lt);
  }
  // pegs
  s.px(x + 1, y - 1, { c: M.woodPale[3], h: level }).px(x + Math.max(2, w - 2), y - 1, { c: M.woodPale[3], h: level });
  return w;
}

// ---------------------------------------------------------------------------------------------------------
// Railings (flat, see-through)
// ---------------------------------------------------------------------------------------------------------

/** Railing styles. */
export const RAILING_STYLES = ['bars', 'iron', 'mesh', 'solid', 'glass', 'cross'];

/**
 * A flat, see-through railing section as a Piece (anchor bottom-left). Used as the front of balconies,
 * fire-escape platforms and roof edges; level 0 with the handrail one level proud.
 * @param {number} w @param {number} h  height to the top of the handrail (default 30)
 * @param {string} style  one of RAILING_STYLES @param {Rng} rnd
 * @param {{R?: string[], name?: string}} [o]  R: metal ramp (default wrought iron)
 * @returns {Object} Piece
 */
export function makeRailing(w, h, style, rnd, o = {}) {
  const R = o.R || IRON;
  const b = new Slab(o.name || 'barandilla', w, h);
  const s = b.s;
  const bar = { c: R[2], h: 0, g: GLOSS.iron };
  const hi = { c: R[4], h: 1, g: GLOSS.iron };
  const rail = { c: R[3], h: 1, g: GLOSS.iron };
  if (style === 'solid') {
    // concrete parapet with weep slots, a tube handrail above it
    const C = o.wall || M.conc;
    const ph = Math.round(h * 0.68);
    s.rect(0, h - ph, w, ph, { c: C[2], h: 0, g: GLOSS.concrete });
    s.hline(0, h - ph, w, C[3]).hline(0, h - 1, w, C[1]);
    s.noise(0, h - ph, w, ph, [null, null, null, null, { sh: -0.5, atop: true }], { scale: 16, seed: rnd.int(1, 9999) });
    for (let x = 5 + rnd.int(0, 4); x < w - 6; x += rnd.int(12, 18)) {
      s.rect(x, h - 4, 4, 2, { erase: true });
      s.stain(x + 2, h - ph + 1, rnd.int(5, ph - 6), { width: 2, seed: rnd.int(1, 9999), mat: { sh: -0.6, atop: true } });
    }
    for (let x = 1; x < w; x += 14) s.vline(Math.min(w - 1, x), 1, h - ph - 1, bar);
    s.vline(w - 1, 1, h - ph - 1, bar);
    s.rect(0, 0, w, 2, rail).hline(0, 0, w, hi);
    return b.done();
  }
  const posts = [];
  const step = style === 'glass' ? 22 : style === 'mesh' ? 20 : 24;
  const n = Math.max(1, Math.round((w - 2) / step));
  for (let i = 0; i <= n; i++) posts.push(Math.round(((w - 2) * i) / n));
  if (style === 'bars') {
    for (let x = 2; x < w - 1; x += 4) s.vline(x, 2, h - 4, bar);
  } else if (style === 'iron') {
    // twisted bars with collars, a band of rings under the handrail, scrolls between the bars
    const ring = 6;
    for (let x = 3; x < w - 3; x += 6) {
      s.vline(x, 2 + ring, h - 4 - ring, bar);
      s.px(x, Math.round(h * 0.55), hi).px(x - 1, Math.round(h * 0.55) + 1, bar).px(x + 1, Math.round(h * 0.55) + 1, bar);
    }
    s.hline(0, 2 + ring, w, bar);
    for (let x = 3; x + 5 < w; x += 6) s.oval(x + 1, 3, 5, 5, bar, true);
    for (let x = 6; x + 3 < w - 3; x += 12) {
      s.spiral(x, h - 9, 2.6, 0.6, 90, 500, bar);
      s.spiral(x, Math.round(h * 0.42), 2.6, 0.6, 270, 680, bar);
    }
  } else if (style === 'mesh') {
    for (let i = 0; i < n; i++) {
      const x0 = posts[i] + 2;
      const x1 = posts[i + 1];
      s.fill(x0, 4, x1 - x0, h - 8, (x, y) => ((x + y) & 1 ? bar : null));
      s.frame(x0, 3, x1 - x0, h - 6, bar);
    }
  } else if (style === 'glass') {
    for (let i = 0; i < n; i++) {
      const x0 = posts[i] + 3;
      const x1 = posts[i + 1] - 1;
      const gm = { c: PAL.glass[3], h: 0, g: GLOSS.glass };
      s.frame(x0, 4, x1 - x0, h - 7, { c: PAL.glass[2], h: 0, g: GLOSS.glass });
      s.line(x0 + 3, h - 8, x0 + 9, 8, gm).line(x0 + 7, h - 8, x0 + 11, 12, gm);
    }
  } else {
    // 'cross': industrial X bracing
    for (let i = 0; i < n; i++) {
      s.line(posts[i] + 1, 3, posts[i + 1], h - 3, bar).line(posts[i] + 1, h - 3, posts[i + 1], 3, bar);
    }
    s.hline(0, Math.round(h / 2), w, bar);
  }
  for (const x of posts) s.rect(x, 1, 2, h - 1, { c: R[2], h: 1, g: GLOSS.iron }).vline(x, 1, h - 1, R[3]);
  s.hline(0, h - 3, w, rail);
  s.rect(0, 0, w, 2, rail).hline(0, 0, w, hi);
  if (style === 'iron' || style === 'bars') for (const x of [posts[0], posts[posts.length - 1]]) s.px(x, 0, hi).px(x + 1, 0, hi);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Balcony
// ---------------------------------------------------------------------------------------------------------

/**
 * A balcony: a tree of slabs with real depth.
 *   root     floor plate (level 12 = 13 px deep), stepped corbels, the handrail returns at both ends
 *   clutter  what stands on the floor (plants, butane bottle, chair, crates), dz -7
 *   railing  the see-through front, dz -14
 *   cloth    towels over the handrail / planters hooked outside, dz -16
 * Anchor: the LEFT end of the floor's TOP line (put it on the bottom of a French window).
 * @param {number} seed
 * @param {{w?: number, style?: string, railH?: number, R?: string[], iron?: string[], clutter?: number,
 *          cloth?: boolean, planters?: boolean, name?: string}} [o]
 *        w: width px (default 64); style: one of RAILING_STYLES; railH: handrail height px (default 30);
 *        R: ramp of the floor slab; iron: ramp of the railing; clutter: 0..1 how much stands on it (default 0.6)
 * @returns {Object} Piece
 */
export function makeBalcony(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 64;
  const style = o.style || rnd.pick(RAILING_STYLES);
  const railH = o.railH || 30;
  const R = o.R || M.conc;
  const I = o.iron || rnd.pick([IRON, IRON, M.paintGreen, M.paintBlack, M.frame]);
  const below = 10;
  const b = new Slab(o.name || 'balcon', w, railH + below, { ax: 0, ay: below, casts: true });
  const s = b.s;
  const fy = railH;
  // floor plate: its front edge
  s.rect(0, fy, w, 4, { c: R[2], h: 12, g: GLOSS.concrete });
  s.hline(0, fy, w, R[4]).hline(0, fy + 1, w, R[3]).hline(0, fy + 3, w, R[1]);
  s.noise(0, fy + 1, w, 3, [null, null, null, { sh: -0.6, atop: true }], { scale: 9, seed: rnd.int(1, 9999) });
  // corbels: three steps getting shallower downwards
  const nc = Math.max(2, Math.round(w / 34));
  for (let i = 0; i < nc; i++) {
    const cx = Math.round(4 + ((w - 12) * i) / Math.max(1, nc - 1));
    s.rect(cx, fy + 4, 4, 2, { c: R[2], h: 11, g: GLOSS.concrete });
    s.rect(cx, fy + 6, 4, 2, { c: R[1], h: 7, g: GLOSS.concrete });
    s.rect(cx, fy + 8, 4, 2, { c: R[1], h: 3, g: GLOSS.concrete });
    s.vline(cx, fy + 4, 6, R[3]);
  }
  // drips under the edge
  for (let i = 0; i < Math.round(w / 16); i++) s.stain(rnd.int(2, w - 3), fy + 2, rnd.int(2, 3), { width: 1, seed: rnd.int(1, 9999), mat: { sh: -1, atop: true } });
  // the handrail and the bottom rail run back to the wall at both ends
  const ret = style === 'solid' ? { c: (o.wall || M.conc)[1], h: 12, g: GLOSS.concrete } : { c: I[2], h: 12, g: GLOSS.iron };
  for (const x of [0, w - 2]) {
    if (style === 'solid') s.rect(x, Math.round(railH * 0.32), 2, fy - Math.round(railH * 0.32), ret);
    s.rect(x, 0, 2, 2, { c: I[3], h: 12, g: GLOSS.iron });
    if (style !== 'solid') s.rect(x, fy - 3, 2, 1, ret);
  }
  // what stands on the floor
  const k = o.clutter === undefined ? 0.6 : o.clutter;
  if (k > 0) {
    const c = new Slab('balcon-trastos', w - 6, railH + 4);
    let x = 4 + rnd.int(0, 6);
    while (x < c.w - 8) {
      if (rnd.chance(k)) {
        const what = rnd.pick(['plant', 'plant', 'plant', 'bottle', 'chair', 'crates', 'plant']);
        if (what === 'plant') { potPlant(c.s, x + 3, c.h, rnd); x += rnd.int(8, 12); }
        else if (what === 'bottle') { gasBottle(c.s, x + 4, c.h); x += 12; }
        else if (what === 'chair' && x + 14 < c.w) { chair(c.s, x + 7, c.h, rnd); x += 16; }
        else if (x + 13 < c.w) { crateStack(c.s, x, c.h, rnd.int(1, 2), rnd); x += 15; }
        else x += 6;
      } else x += rnd.int(6, 14);
    }
    edges(c.s, { top: 0.6, left: 0.4, bottom: -0.6, right: -0.4 });
    b.attach(c.done(), 3, fy, dzOf(6));
  }
  b.attach(makeRailing(w, railH, style, rnd.fork('rail'), { R: I, wall: o.wall, name: 'balcon-barandilla' }), 0, fy, dzOf(12));
  // cloth over the handrail / planters hooked on the outside
  const cloth = o.cloth === undefined ? rnd.chance(0.35) : o.cloth;
  const planters = o.planters === undefined ? rnd.chance(0.35) : o.planters;
  if (cloth || planters) {
    const c = new Slab('balcon-colgado', w, railH + 8);
    if (cloth) {
      let x = rnd.int(3, 10);
      while (x < w - 12) { x += garment(c.s, x, 1, rnd.pick(['towel', 'towel', 'sheet', 'pants']), rnd) + rnd.int(3, 12); if (rnd.chance(0.4)) break; }
      c.s.clip(0, 0, w, railH + 8);
    }
    if (planters) {
      const pw = Math.min(w - 8, rnd.int(18, 34));
      const px = rnd.int(3, Math.max(3, w - pw - 3));
      paintPlanterBox(c.s, px, 6, pw, rnd, 0);
    }
    b.attach(c.done(), 0, fy + 7, dzOf(12) - 2);
  }
  edges(s);
  return b.done();
}

/** A planter trough with foliage and trailing strands: top-left of the foliage zone at (x, y). */
function paintPlanterBox(s, x, y, w, rnd, base) {
  const P = rnd.pick([M.terracotta, M.paintGreen, M.woodPale, M.rubber]);
  const L = rnd.chance(0.5) ? M.leaf : PAL.moss;
  const by = y + 9;
  // foliage: a calm mass in two tones with a few light leaves
  const f = new Surface(w + 4, 12);
  for (let i = 0; i < Math.ceil(w / 7); i++) f.blotch(4 + i * 7 + rnd.range(-1, 1), 7 + rnd.range(-1, 1), rnd.range(3.5, 5), rnd.range(3, 5), { c: L[1], g: GLOSS.leaf }, { seed: rnd.int(1, 9999), rough: 0.7 });
  pillow(f, { n: 2, width: 2.5, base });
  f.eachPixel((px, py, r, g, bb, a, i) => (a && f.height[i] > base + 1 ? { c: L[2] } : null));
  f.speckle(0, 0, f.w, f.h, { c: L[3], atop: true }, { density: 0.07, seed: rnd.int(1, 9999) });
  s.blit(f, x - 2, y - 2);
  const flowers = rnd.chance(0.6);
  if (flowers) {
    const F = rnd.pick([PAL.flower, PAL.flower, PAL.orange, PAL.tileYellow, PAL.clothWhite]);
    s.scatter(x, y - 1, w, 8, Math.round(w / 4), rnd.int(1, 9999), (px, py) => { if (s.opaque(px, py)) { s.px(px, py, { c: F[3], atop: true }); if (s.opaque(px + 1, py)) s.px(px + 1, py, { c: F[2], atop: true }); } });
  }
  s.rect(x, by, w, 5, { c: P[2], h: base + 2, g: GLOSS.brick }).hline(x, by, w, { c: P[3], h: base + 3 }).hline(x, by + 4, w, P[1]);
  for (let xx = x + 3 + rnd.int(0, 3); xx < x + w - 2; xx += rnd.int(3, 7)) {
    const len = rnd.int(3, 9);
    for (let j = 0; j < len; j++) s.px(xx + (j % 3 === 2 ? 1 : 0), by + 5 + j, { c: L[1 + (j & 1)], h: base + 1, g: GLOSS.leaf });
  }
}

/**
 * A window box / pot row / hanging basket with plants and a few flowers.
 * Anchor: bottom-left of the trough (trailing strands hang below it).
 * @param {number} seed @param {{w?: number, kind?: 'box'|'pots'|'basket', name?: string}} [o]
 * @returns {Object} Piece
 */
export function makePlanter(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(['box', 'box', 'pots', 'basket']);
  const w = o.w || rnd.int(22, 40);
  if (kind === 'pots') {
    const b = new Slab(o.name || 'macetas', w, 30);
    for (let x = 5; x < w - 4; x += rnd.int(9, 13)) potPlant(b.s, x, 30, rnd, 0);
    edges(b.s, { top: 0.6, left: 0.4, bottom: -0.6, right: -0.4 });
    return b.done();
  }
  if (kind === 'basket') {
    const b = new Slab(o.name || 'cesta-colgante', 21, 38, { ax: 10, ay: 37 });
    const s = b.s;
    for (const [x0, x1] of [[10, 3], [10, 17]]) s.line(x0, 0, x1, 20, { c: IRON[3], h: 0 });
    s.vline(10, 0, 18, { c: IRON[3], h: 0 });
    paintPlanterBox(s, 3, 13, 15, rnd, 0);
    s.poly([3, 27, 17, 27, 14, 31, 6, 31], { c: M.woodPale[1], h: 2, g: GLOSS.wood });
    return b.done();
  }
  const b = new Slab(o.name || 'jardinera', w + 4, 26, { ax: 2, ay: 10 });
  paintPlanterBox(b.s, 2, 2, w, rnd, 0);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// AC unit
// ---------------------------------------------------------------------------------------------------------

/**
 * Outdoor unit of an air conditioner on wall brackets: a box 10 levels deep with the fan recessed behind
 * its guard, a pipe run and a condensate drip (fx 'drip'). Anchor: bottom-centre of the brackets.
 * @param {number} seed @param {{size?: 'small'|'large', R?: string[], name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeACUnit(seed, o = {}) {
  const rnd = new Rng(seed);
  const large = (o.size || (rnd.chance(0.3) ? 'large' : 'small')) === 'large';
  const R = o.R || rnd.pick([M.paintWhite, M.paintCream, M.metalPale, M.paintWhite]);
  const bw = large ? 38 : 30;
  const bh = large ? 28 : 21;
  const b = new Slab(o.name || 'aire-acondicionado', bw + 8, bh + 12, { ax: 'center', casts: true });
  const s = b.s;
  const x0 = 2;
  const y0 = 2;
  // brackets and the pipe run (behind / beside the box)
  for (const x of [x0 + 3, x0 + bw - 5]) {
    s.rect(x, y0 + bh, 2, 5, { c: IRON[2], h: 9, g: GLOSS.iron });
    s.rect(x, y0 + bh + 5, 2, 3, { c: IRON[1], h: 4, g: GLOSS.iron });
  }
  const px = x0 + bw + 1;
  s.rect(px, y0 + 6, 2, bh + 4, { c: M.paintWhite[1], h: 2, g: GLOSS.plastic }).vline(px, y0 + 6, bh + 4, M.paintWhite[3]);
  s.rect(x0 + bw, y0 + 6, 2, 2, { c: M.paintWhite[1], h: 2 });
  s.sag(px + 3, y0 + 2, px + 3, y0 + bh + 9, 1, { c: PAL.rubber[0], h: 1 });
  // the box
  s.rect(x0, y0, bw, bh, { c: R[2], h: 10, g: GLOSS.paint });
  s.hline(x0, y0, bw, R[4]).hline(x0, y0 + 1, bw, R[3]).hline(x0, y0 + bh - 1, bw, R[0]).vline(x0 + bw - 1, y0 + 1, bh - 1, R[1]);
  // fan: recess, blades, guard rings
  const r = Math.floor(bh / 2) - 3;
  const cx = x0 + r + 4;
  const cy = y0 + Math.floor(bh / 2);
  s.circle(cx, cy, r + 1, { c: R[1], h: 10, g: GLOSS.paint });
  s.circle(cx, cy, r, { c: IRON[0], h: 8, g: 0.2 });
  const ph = rnd.range(0, 2);
  for (let k = 0; k < 3; k++) {
    const a = ph + (k * Math.PI * 2) / 3;
    s.poly([cx, cy, cx + Math.cos(a) * (r - 1), cy + Math.sin(a) * (r - 1), cx + Math.cos(a + 0.8) * (r - 1), cy + Math.sin(a + 0.8) * (r - 1)].map(Math.round), { c: IRON[2], h: 8 });
  }
  const guard = { c: R[1], h: 9, g: GLOSS.metal };
  for (let rr = r - 2; rr > 1; rr -= 3) s.circle(cx, cy, rr, guard, true);
  s.hline(cx - r, cy, 2 * r + 1, guard).vline(cx, cy - r, 2 * r + 1, guard);
  s.circle(cx, cy, 1, { c: R[3], h: 10, g: GLOSS.metal });
  // service side: louvres, label, LED
  const sx = cx + r + 4;
  const sw = x0 + bw - 3 - sx;
  for (let y = y0 + 4; y < y0 + bh - 8; y += 2) s.hline(sx, y, sw, R[1]);
  s.rect(sx, y0 + bh - 7, Math.min(sw, 7), 4, { c: M.paper[3], h: 10 }).hline(sx + 1, y0 + bh - 5, Math.min(sw, 7) - 2, M.paper[1]);
  if (rnd.chance(0.6)) led(s, x0 + bw - 3, y0 + bh - 4, rnd.chance(0.8) ? 'green' : 'red');
  // weather
  s.noise(x0, y0 + 2, bw, bh - 2, [null, null, null, null, { sh: -0.5, atop: true }], { scale: 12, seed: rnd.int(1, 9999) });
  if (rnd.chance(0.6)) rustRun(s, x0 + rnd.int(3, bw - 4), y0 + bh - 6, rnd.int(3, 5), rnd.int(1, 9999), 2);
  edges(s);
  b.fxAt(x0 + bw - 4, y0 + bh + 1, 'drip', -10);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Awnings and canopies
// ---------------------------------------------------------------------------------------------------------

/**
 * A cloth awning sloping out from the wall: the slope is a staircase of 12 levels (top row at the wall, the
 * front bar 12 levels out), the valance hangs from the front. Anchor: TOP-LEFT (the wall line).
 * fx 'drip' points along the valance.
 * @param {number} seed
 * @param {{w?: number, drop?: number, R?: string[], R2?: string[]|null, text?: string|null,
 *          valance?: 'straight'|'scallop'|'zigzag', name?: string}} [o]
 *        w: width (default 70); drop: height of the sloping part in px (default 18); R / R2: canvas ramps of the
 *        stripes (R2 null = plain); text: lettering on the valance
 * @returns {Object} Piece
 */
export function makeAwning(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 70;
  const drop = o.drop || 18;
  const R = o.R || rnd.pick([M.canvasRed, M.canvasGreen, M.canvasBlue, M.canvasCream, M.canvasOchre]);
  const R2 = o.R2 === undefined ? (rnd.chance(0.65) ? (R === M.canvasCream ? rnd.pick([M.canvasRed, M.canvasGreen, M.canvasBlue]) : M.canvasCream) : null) : o.R2;
  const val = o.valance || rnd.pick(['straight', 'scallop', 'zigzag']);
  const vh = 8;
  const b = new Slab(o.name || 'toldo', w, drop + vh + 2, { ax: 0, ay: drop + vh + 2, casts: true });
  const s = b.s;
  const sw = rnd.pick([5, 6, 8]);
  const stripe = (x) => (R2 && Math.floor(x / sw) % 2 ? R2 : R);
  // roller cassette at the wall
  s.rect(0, 0, w, 2, { c: M.metalPale[2], h: 2, g: GLOSS.metal }).hline(0, 0, w, M.metalPale[4]);
  // the slope: row j is level 1 .. 12
  for (let j = 0; j < drop; j++) {
    const lv = 1 + Math.round((11 * j) / (drop - 1));
    const tone = lv >= 9 ? 3 : lv >= 4 ? 2 : 1;
    for (let x = 0; x < w; x++) s.px(x, 2 + j, { c: stripe(x)[tone], h: lv, g: GLOSS.cloth });
  }
  // sag folds and dirt (colour only)
  for (let x = rnd.int(6, 14); x < w - 4; x += rnd.int(12, 22)) s.line(x, 3, x + rnd.int(-2, 2), 1 + drop, { sh: -0.6, atop: true });
  s.noise(0, 2, w, drop, [null, null, null, null, { sh: -0.5, atop: true }], { scale: 13, seed: rnd.int(1, 9999) });
  // front bar and valance
  const vy = 2 + drop;
  s.hline(0, vy - 1, w, { c: M.metalPale[1], h: 12, g: GLOSS.metal });
  for (let x = 0; x < w; x++) {
    let len = vh - 2;
    if (val === 'scallop') len = vh - 3 + Math.round(2.4 * Math.abs(Math.sin(((x + 0.5) * Math.PI) / 8)));
    else if (val === 'zigzag') len = vh - 3 + Math.abs((x % 8) - 4) - 1;
    s.vline(x, vy, Math.max(3, len), { c: stripe(x)[2], h: 12, g: GLOSS.cloth });
  }
  s.hline(0, vy, w, { sh: 0.6, atop: true });
  if (o.text) {
    const tw = s.measure(o.text, FONT_TINY).w;
    const tx = Math.round((w - tw) / 2);
    s.rect(tx - 2, vy, tw + 4, vh - 2, { c: R[1], h: 12, g: GLOSS.cloth });
    s.text(o.text, tx, vy + 1, { font: FONT_TINY, mat: M.canvasCream[4] });
  }
  for (let x = 6 + rnd.int(0, 8); x < w - 3; x += rnd.int(14, 26)) b.fxAt(x, vy + vh - 1, 'drip', -14);
  return b.done();
}

/**
 * A rigid canopy over an entrance: a 12-level plate hung on two tie rods, with downlights under it.
 * Anchor: TOP-LEFT of the tie-rod anchors (the wall line). Lights: one spot per downlight (tag 'lamp').
 * @param {number} seed
 * @param {{w?: number, R?: string[], lamps?: number, color?: string, text?: string|null, name?: string}} [o]
 *        lamps: number of downlights (default by width); color: LIGHT name (default 'warm'); text: fascia lettering
 * @returns {Object} Piece
 */
export function makeCanopy(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 60;
  const R = o.R || rnd.pick([M.metal, M.paintBlack, M.paintGreen, M.paintRed]);
  const color = o.color || 'warm';
  const rise = 14;
  const ph = o.text ? 9 : 5;
  const b = new Slab(o.name || 'marquesina', w, rise + ph + 3, { ax: 0, ay: rise + ph + 3, casts: true });
  const s = b.s;
  // tie rods: from the wall (level 0) down to the front of the plate (level 11)
  for (const x of [Math.round(w * 0.14), Math.round(w * 0.86)]) {
    s.rect(x - 1, 0, 3, 2, { c: IRON[3], h: 1, g: GLOSS.iron });
    for (let j = 2; j < rise; j++) s.px(x, j, { c: IRON[j & 1 ? 3 : 2], h: Math.round((11 * j) / rise), g: GLOSS.iron });
  }
  s.rect(0, rise, w, ph, { c: R[2], h: 12, g: GLOSS.paint });
  s.hline(0, rise, w, R[4]).hline(0, rise + 1, w, R[3]).hline(0, rise + ph - 1, w, R[0]);
  for (let x = 4; x < w - 2; x += 9) s.px(x, rise + 2, R[4]);
  if (o.text) s.text(o.text, Math.round(w / 2), rise + 2, { font: FONT_TINY, mat: { c: M.brass[4], h: 12 }, align: 'center' });
  // underside: a recessed soffit with downlights
  s.rect(2, rise + ph, w - 4, 2, { c: R[1], h: 9, g: GLOSS.paint });
  const n = o.lamps === undefined ? Math.max(1, Math.round(w / 28)) : o.lamps;
  const G = GLOWS[color] || GLOWS.warm;
  for (let i = 0; i < n; i++) {
    const x = Math.round((w * (i + 0.5)) / n);
    s.rect(x - 2, rise + ph, 4, 2, { c: PAL.paper[3], e: G[3], h: 9, g: GLOSS.glass });
    b.light(x, rise + ph + 2, { type: 'spot', dir: [0, -1, 0.1], angle: 0.8, color: LIGHT[color] || LIGHT.warm, intensity: 1.2, radius: 92, dz: -12, volumetric: 0.25, tag: 'lamp' });
  }
  edges(s, { x: 0, y: rise, w, h: ph + 2 });
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Fire stairs and ladders
// ---------------------------------------------------------------------------------------------------------

/**
 * A steel fire escape over several floors: platforms (12-level plates with their braces), the stair flights
 * between them (dz -5), the front railings (dz -14) and a drop ladder (dz -15).
 * Anchor: LEFT end of the TOP line of the LOWEST platform.
 * @param {number} seed
 * @param {{floors?: number, floorH?: number, w?: number, R?: string[], ladder?: boolean, name?: string}} [o]
 *        floors: number of platforms (default 3); floorH: storey height px (default 74); w: width (default 78)
 * @returns {Object} Piece
 */
export function makeFireEscape(seed, o = {}) {
  const rnd = new Rng(seed);
  const floors = o.floors || 3;
  const fh = o.floorH || 74;
  const w = o.w || 78;
  const R = o.R || rnd.pick([IRON, M.paintBlack, M.rustDark, M.paintGreen, M.frame]);
  const railH = 28;
  const below = 12;
  const H = (floors - 1) * fh + railH + below;
  const b = new Slab(o.name || 'escalera-incendios', w, H, { ax: 0, ay: below, casts: true });
  const s = b.s;
  const yOf = (k) => H - below - k * fh;           // top line of platform k (0 = lowest)
  const st = new Slab('escalera-tramos', w, H);
  const rl = new Slab('escalera-barandillas', w, H);
  const bar = { c: R[2], h: 0, g: GLOSS.iron };
  for (let k = 0; k < floors; k++) {
    const y = yOf(k);
    // platform: grating edge, 12 levels deep
    s.rect(0, y, w, 3, { c: R[1], h: 12, g: GLOSS.iron });
    s.hline(0, y, w, R[3]);
    for (let x = 1; x < w; x += 3) s.px(x, y + 1, R[0]);
    // braces: from the wall below up to the front edge
    for (const x of [3, w - 5]) for (let j = 0; j < 9; j++) s.rect(x, y + 3 + j, 2, 1, { c: R[j & 1 ? 2 : 1], h: Math.round(11 - (11 * j) / 8), g: GLOSS.iron });
    // rail returns
    for (const x of [0, w - 2]) { s.rect(x, y - railH, 2, 2, { c: R[3], h: 12, g: GLOSS.iron }); s.rect(x, y - Math.round(railH / 2), 2, 1, { c: R[2], h: 12, g: GLOSS.iron }); }
    // front railing: handrail, mid rail, bars
    const ry = y - railH;
    for (let x = 2; x < w - 1; x += 5) rl.s.vline(x, ry + 1, railH - 1, bar);
    rl.s.hline(0, y - Math.round(railH / 2), w, bar);
    rl.s.rect(0, ry, w, 2, { c: R[3], h: 1, g: GLOSS.iron }).hline(0, ry, w, R[4]);
    rl.s.rect(0, ry, 2, railH, { c: R[2], h: 1, g: GLOSS.iron }).rect(w - 2, ry, 2, railH, { c: R[2], h: 1, g: GLOSS.iron });
    // the flight up to the next platform
    if (k < floors - 1) {
      const up = k & 1;
      const xa = up ? w - 12 : 11;
      const xb = up ? 14 : w - 15;
      const ya = y;
      const yb = yOf(k + 1) + 3;
      const str = { c: R[2], h: 1, g: GLOSS.iron };
      st.s.line(xa, ya, xb, yb, str, 2);
      st.s.line(xa, ya - 5, xb, yb - 5, { c: R[1], h: 0, g: GLOSS.iron });
      const n = Math.round((ya - yb) / 5);
      for (let i = 1; i < n; i++) {
        const tx = Math.round(xa + ((xb - xa) * i) / n);
        const ty = Math.round(ya + ((yb - ya) * i) / n);
        st.s.rect(tx - 2, ty - 3, 5, 1, { c: R[3], h: 1, g: GLOSS.iron });
      }
      // flight handrail
      st.s.line(xa, ya - 24, xb, yb - 24, { c: R[3], h: 1, g: GLOSS.iron });
      for (let i = 0; i <= 3; i++) { const tx = Math.round(xa + ((xb - xa) * i) / 3); const ty = Math.round(ya + ((yb - ya) * i) / 3); st.s.vline(tx, ty - 24, 20, bar); }
    }
    if (rnd.chance(0.5)) rustRun(s, rnd.int(6, w - 6), y + 3, rnd.int(3, 6), rnd.int(1, 9999), 1);
  }
  edges(s);
  b.attach(st.done(), 0, H, dzOf(4));
  b.attach(rl.done(), 0, H, dzOf(12));
  if (o.ladder !== false) {
    const lh = Math.min(fh - 26, 48);
    const ld = new Slab('escalera-escala', 12, lh + railH);
    for (const x of [1, 10]) ld.s.rect(x, 0, 1, ld.h, { c: R[3], h: 0, g: GLOSS.iron });
    for (let y = 3; y < ld.h - 1; y += 4) ld.s.hline(2, y, 8, { c: R[2], h: 0, g: GLOSS.iron });
    b.attach(ld.done(), rnd.chance(0.5) ? 4 : w - 16, H - below + lh, dzOf(12) - 1);
  }
  return b.done();
}

/**
 * A fixed access ladder bolted to a wall (rails on stand-offs). Anchor: bottom-centre.
 * @param {number} seed @param {{h?: number, R?: string[], name?: string}} [o]  h: height px (default 80)
 * @returns {Object} Piece
 */
export function makeLadder(seed, o = {}) {
  const rnd = new Rng(seed);
  const h = o.h || 80;
  const R = o.R || rnd.pick([IRON, M.metal, M.rustDark]);
  const b = new Slab(o.name || 'escala', 15, h, { ax: 'center' });
  const s = b.s;
  for (let y = 3; y < h - 1; y += 5) s.hline(3, y, 9, { c: R[2], h: 3, g: GLOSS.iron });
  for (const x of [2, 11]) {
    s.rect(x, 0, 2, h, { c: R[2], h: 4, g: GLOSS.iron }).vline(x, 0, h, R[4]);
    for (let y = 6; y < h - 4; y += 28) { s.rect(x - 2 + (x > 6 ? 4 : 0), y, 2, 3, { c: R[1], h: 2, g: GLOSS.iron }); if (rnd.chance(0.4)) rustRun(s, x, y + 3, rnd.int(4, 9), rnd.int(1, 9999), 1); }
  }
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Dishes, laundry, cables, lamps, ducts
// ---------------------------------------------------------------------------------------------------------

/**
 * A satellite dish on a wall arm: the dish is a recessed stack (rim high, centre low), the feed horn sits
 * in front of it. Anchor: bottom-centre of the mount.
 * @param {number} seed @param {{size?: number, dir?: number, R?: string[], name?: string}} [o]
 *        size: diameter px (default 15..21); dir: -1 looks left, 1 right
 * @returns {Object} Piece
 */
export function makeDish(seed, o = {}) {
  const rnd = new Rng(seed);
  const d = o.size || rnd.pick([15, 17, 21]);
  const dir = o.dir || (rnd.chance(0.5) ? 1 : -1);
  const R = o.R || rnd.pick([M.paintWhite, M.metalPale, M.paintCream]);
  const w = d + 12;
  const h = d + 9;
  const b = new Slab(o.name || 'parabolica', w, h, { ax: 'center' });
  const s = b.s;
  const cx = Math.floor(w / 2) - dir * 2;
  const cy = Math.floor(d / 2) + 1;
  const r = d / 2;
  // mount: mast and elbow
  s.rect(cx - 1 + dir * 2, cy + 2, 2, h - cy - 2, { c: IRON[2], h: 1, g: GLOSS.iron });
  s.rect(cx - 3 + dir * 2, h - 3, 6, 3, { c: IRON[3], h: 2, g: GLOSS.iron });
  // the dish: rim 5, then 4 and 3 towards the middle (a shallow bowl), slightly squashed
  const rx = r * 0.88;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / r;
      const q = Math.sqrt(dx * dx + dy * dy);
      if (q >= 1) continue;
      const lv = q > 0.82 ? 5 : q > 0.45 ? 4 : 3;
      const shade = (dx * dir + dy) * 0.5;
      const tone = lv === 5 ? 4 : shade > 0.25 ? 3 : shade > -0.2 ? 2 : 1;
      s.px(x, y, { c: R[tone], h: lv, g: GLOSS.paint });
    }
  }
  // feed arm and horn
  const fx = Math.round(cx + dir * rx * 0.9);
  const fy = Math.round(cy + r * 0.2);
  s.line(Math.round(cx - dir * rx * 0.2), Math.round(cy + r * 0.85), fx, fy, { c: IRON[3], h: 6, g: GLOSS.iron });
  s.rect(fx - 1, fy - 2, 3, 4, { c: M.metalPale[1], h: 7, g: GLOSS.plastic }).px(fx, fy - 2, M.metalPale[4]);
  if (rnd.chance(0.5)) rustRun(s, cx - 2, Math.round(cy + r * 0.3), rnd.int(3, 6), rnd.int(1, 9999), 1);
  s.sag(cx + dir * 2, cy + 4, cx + dir * 2 + 1, h - 1, 2, { c: PAL.rubber[0], h: 1 });
  return b.done();
}

/** Garment kinds of a laundry line. */
export const GARMENTS = ['shirt', 'trousers', 'sheet', 'towel', 'socks', 'dress', 'pants'];

/**
 * A washing line with clothes between two pulleys. Anchor: TOP-LEFT (the left pulley).
 * @param {number} seed @param {{w?: number, drop?: number, fill?: number, name?: string}} [o]
 *        w: span px (default 90); drop: sag px (default 5); fill: 0..1 how full the line is (default 0.75)
 * @returns {Object} Piece
 */
export function makeLaundryLine(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 90;
  const drop = o.drop === undefined ? 5 : o.drop;
  const fill = o.fill === undefined ? 0.75 : o.fill;
  const b = new Slab(o.name || 'tendedero', w, drop + 32, { ax: 0, ay: drop + 32, casts: true });
  const s = b.s;
  const lineY = (x) => 3 + Math.round(4 * drop * (x / (w - 1)) * (1 - x / (w - 1)));
  s.sag(0, 3, w - 1, 3, drop, { c: PAL.paper[1], h: 0 });
  s.sag(0, 1, w - 1, 1, Math.max(1, drop - 2), { c: PAL.paper[0], h: 0 });
  for (const x of [0, w - 3]) s.rect(x, 0, 3, 5, { c: IRON[3], h: 1, g: GLOSS.iron }).px(x + 1, 2, IRON[1]);
  let x = rnd.int(5, 10);
  while (x < w - 16) {
    if (rnd.chance(fill)) {
      const kind = rnd.pick(GARMENTS);
      const gw = kind === 'sheet' ? 30 : 15;
      if (x + gw > w - 4) break;
      x += garment(s, x, lineY(x + 5) + 1, kind, rnd) + rnd.int(1, 4);
    } else x += rnd.int(6, 14);
  }
  return b.done();
}

/**
 * A bundle of sagging cables across the street, optionally with festoon bulbs, a hanging street lamp or a
 * pair of old trainers. Anchor: TOP-LEFT. Lights: 'tube' along the festoon, spot under the lamp.
 * @param {number} seed
 * @param {{w?: number, n?: number, drop?: number, festoon?: boolean|string, lamp?: boolean, shoes?: boolean, name?: string}} [o]
 *        w: span px (default 160); n: cables (default 3); drop: deepest sag px (default 14); festoon: true or a
 *        LIGHT name ('warm', 'amber', 'mixed')
 * @returns {Object} Piece
 */
export function makeCableSpan(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 160;
  const n = o.n || 3;
  const drop = o.drop || 14;
  const festoon = o.festoon === undefined ? rnd.chance(0.4) : o.festoon;
  const lamp = o.lamp === undefined ? rnd.chance(0.3) : o.lamp;
  const shoes = o.shoes === undefined ? rnd.chance(0.2) : o.shoes;
  const b = new Slab(o.name || 'cables', w, drop + 26, { ax: 0, ay: drop + 26 });
  const s = b.s;
  const sagY = (x, y0, d) => y0 + 4 * d * (x / (w - 1)) * (1 - x / (w - 1));
  for (let i = 0; i < n; i++) {
    const y0 = 1 + i * 2 + rnd.int(0, 2);
    const d = drop * rnd.range(0.45, 1);
    s.sag(0, y0, w - 1, y0 + rnd.int(-1, 2), d, { c: PAL.rubber[i % 3], h: 0, g: 0.3 }, i === 0 && rnd.chance(0.4) ? 2 : 1);
  }
  if (festoon) {
    const mixed = festoon === 'mixed';
    const name = typeof festoon === 'string' && !mixed ? festoon : 'warm';
    const cols = mixed ? ['amber', 'red', 'green', 'cyan', 'magenta'] : [name];
    const d = drop * 0.8;
    s.sag(0, 4, w - 1, 4, d, { c: PAL.rubber[0], h: 0 });
    let k = 0;
    for (let x = 8; x < w - 6; x += 11, k++) {
      const y = Math.round(sagY(x, 4, d));
      const G = GLOWS[cols[k % cols.length]] || GLOWS.warm;
      const dead = rnd.chance(0.08);
      s.vline(x, y + 1, 2, { c: PAL.rubber[1], h: 0 });
      s.rect(x - 1, y + 3, 3, 3, dead ? { c: PAL.paper[1], h: 1, g: GLOSS.glass } : { c: PAL.paper[3], e: G[G.length - 1], h: 1, g: GLOSS.glass });
      if (!dead) s.px(x - 1, y + 3, { c: PAL.paper[2], e: G[G.length - 2], h: 1 }).px(x + 1, y + 5, { c: PAL.paper[2], e: G[G.length - 2], h: 1 });
    }
    b.light(8, sagY(8, 4, d) + 5, { type: 'tube', x2: w - 8, y2: sagY(w - 8, 4, d) + 5, color: LIGHT[mixed ? 'amber' : name] || LIGHT.warm, intensity: 0.7, radius: 60, dz: -4, tag: 'festoon' });
  }
  if (lamp) {
    const x = Math.round(w * rnd.range(0.35, 0.65));
    const y = Math.round(sagY(x, 2, drop * 0.7));
    s.vline(x, y, 5, { c: IRON[2], h: 0 });
    s.poly([x - 1, y + 5, x + 1, y + 5, x + 6, y + 11, x - 6, y + 11], { c: M.paintGreen[1], h: 1, g: GLOSS.paint });
    s.hline(x - 6, y + 11, 13, M.paintGreen[3]).line(x - 1, y + 5, x - 6, y + 10, M.paintGreen[3]);
    s.rect(x - 2, y + 12, 5, 2, { c: PAL.paper[3], e: GLOWS.sodium[3], h: 1, g: GLOSS.glass });
    b.light(x + 0.5, y + 14, { type: 'spot', dir: [0, -1, 0], angle: 0.95, color: LIGHT.sodium, intensity: 1.5, radius: 150, dz: -2, volumetric: 0.4, tag: 'street' });
  }
  if (shoes) {
    const x = Math.round(w * rnd.range(0.15, 0.85));
    const y = Math.round(sagY(x, 2, drop * 0.7));
    s.vline(x, y, 9, { c: PAL.paper[1], h: 0 }).vline(x + 3, y, 6, { c: PAL.paper[1], h: 0 });
    s.rect(x - 2, y + 9, 4, 3, { c: M.paintRed[2], h: 1 }).hline(x - 2, y + 11, 5, M.paintWhite[3]);
    s.rect(x + 2, y + 6, 4, 3, { c: M.paintRed[1], h: 1 }).hline(x + 2, y + 8, 5, M.paintWhite[2]);
  }
  return b.done();
}

/**
 * A lantern on a wrought-iron wall arm. Anchor: the wall end of the arm (on `side`).
 * Lights: a volumetric spot under the lantern (tag 'street').
 * @param {number} seed
 * @param {{side?: 'left'|'right', color?: string, arm?: number, style?: 'lantern'|'globe'|'shade', name?: string}} [o]
 *        color: LIGHT name (default 'sodium'); arm: reach px (default 24)
 * @returns {Object} Piece
 */
export function makeBracketLamp(seed, o = {}) {
  const rnd = new Rng(seed);
  const side = o.side || (rnd.chance(0.5) ? 'left' : 'right');
  const color = o.color || 'sodium';
  const arm = o.arm || 24;
  const style = o.style || rnd.pick(['lantern', 'globe', 'shade']);
  const G = GLOWS[color] || GLOWS.sodium;
  const w = arm + 9;
  const h = 34;
  const b = new Slab(o.name || 'farol-de-brazo', w, h, { ax: side === 'left' ? 0 : w - 1, ay: h - 8 });
  const s = b.s;
  const d = side === 'left' ? 1 : -1;
  const X = (v) => (side === 'left' ? v : w - 1 - v);
  const I = { c: IRON[2], h: 2, g: GLOSS.iron };
  // wall plate, arm, scroll
  s.rect(side === 'left' ? 0 : w - 2, 2, 2, 16, { c: IRON[3], h: 1, g: GLOSS.iron });
  for (let i = 0; i <= arm; i++) s.rect(X(i), 7, 1, 2, { c: IRON[i > arm * 0.6 ? 3 : 2], h: 2 + Math.round((8 * i) / arm), g: GLOSS.iron });
  s.spiral(X(8), 13, 5, 1, side === 'left' ? 200 : -20, side === 'left' ? 640 : -460, I);
  s.line(X(1), 17, X(13), 9, I);
  const lx = X(arm);
  // the lantern hangs from the end of the arm, 10 levels out
  s.vline(lx, 9, 3, { c: IRON[3], h: 10, g: GLOSS.iron });
  const gm = (k) => ({ c: mix(G[3], PAL.paper[2], 0.5), e: G[k], h: 10, g: GLOSS.glass });
  if (style === 'globe') {
    ball(s, lx + 0.5, 18.5, 5.5, 2, 9, [PAL.paper[1], PAL.paper[2], PAL.paper[3], PAL.paper[4]], { g: GLOSS.glass, e: [G[2], G[3]], flat: true });
    s.rect(lx - 2, 11, 5, 2, { c: IRON[2], h: 10, g: GLOSS.iron });
  } else if (style === 'shade') {
    s.poly([lx - 1, 12, lx + 1, 12, lx + 7, 18, lx - 7, 18], { c: M.paintGreen[1], h: 10, g: GLOSS.paint });
    s.line(lx - 1, 12, lx - 7, 18, M.paintGreen[3]).hline(lx - 7, 18, 15, M.paintGreen[0]);
    s.rect(lx - 2, 19, 5, 3, gm(3));
  } else {
    s.poly([lx - 1, 11, lx + 1, 11, lx + 5, 14, lx - 5, 14], { c: IRON[2], h: 11, g: GLOSS.iron }).hline(lx - 5, 14, 11, IRON[4]);
    s.poly([lx - 4, 15, lx + 4, 15, lx + 3, 24, lx - 3, 24], gm(2));
    s.rect(lx - 1, 17, 3, 5, gm(3));
    s.vline(lx - 4, 15, 2, IRON[2]).vline(lx + 4, 15, 2, IRON[2]).line(lx - 4, 15, lx - 3, 24, { c: IRON[2], e: 0, h: 11 }).line(lx + 4, 15, lx + 3, 24, { c: IRON[2], e: 0, h: 11 });
    s.rect(lx - 3, 25, 7, 1, { c: IRON[3], h: 11, e: 0, g: GLOSS.iron }).px(lx, 26, { c: IRON[3], h: 11 });
  }
  b.light(lx + 0.5, 22, { type: 'spot', dir: [0, -1, 0.1], angle: 1.05, color: LIGHT[color] || LIGHT.sodium, intensity: 1.5, radius: 150, dz: -14, volumetric: 0.4, tag: 'street' });
  return b.done();
}

/**
 * A kitchen exhaust duct climbing a wall: a three-level round stack with flanges, straps and a cowl on top.
 * fx 'steam' at the cowl. Anchor: bottom-centre.
 * @param {number} seed @param {{h?: number, R?: string[], name?: string}} [o]  h: height px (default 150)
 * @returns {Object} Piece
 */
export function makeDuctRun(seed, o = {}) {
  const rnd = new Rng(seed);
  const h = o.h || 150;
  const R = o.R || M.metalPale;
  const b = new Slab(o.name || 'conducto', 17, h, { ax: 'center', casts: true });
  const s = b.s;
  const cx = 8.5;
  revolve(s, cx, 9, h - 8, 4.5, 3, 4, R, { g: GLOSS.metal });
  for (let y = 22 + rnd.int(0, 8); y < h - 14; y += rnd.int(24, 30)) {
    s.rect(3, y, 11, 2, { c: R[3], h: 8, g: GLOSS.metal }).hline(3, y + 1, 11, R[1]);
    if (rnd.chance(0.4)) s.rect(1, y + 8, 15, 2, { c: IRON[2], h: 3, g: GLOSS.iron });
    if (rnd.chance(0.35)) rustRun(s, rnd.int(5, 11), y + 2, rnd.int(5, 14), rnd.int(1, 9999), 1);
  }
  // cowl
  s.rect(4, 6, 9, 3, { c: R[1], h: 6, g: GLOSS.metal });
  s.poly([8, 0, 9, 0, 15, 5, 2, 5], { c: R[2], h: 8, g: GLOSS.metal }).line(8, 0, 2, 5, R[4]).hline(2, 5, 14, R[0]);
  // elbow into the wall at the bottom
  revolveH(s, 3, 13, h - 5.5, 4.5, 3, 1, R, { g: GLOSS.metal });
  s.rect(2, h - 11, 2, 11, { c: R[3], h: 5, g: GLOSS.metal });
  s.noise(0, 0, 17, h, [null, null, null, null, { sh: -0.5, atop: true }], { sx: 6, sy: 26, seed: rnd.int(1, 9999) });
  edges(s, { top: 0.5, left: 0.3, bottom: -0.5, right: -0.3 });
  b.fxAt(8, 4, 'steam', -10);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Bolted-on additions: cages, annexes, plastic sheeting, scaffolds
// ---------------------------------------------------------------------------------------------------------

/**
 * A window cage: a steel-mesh box bolted over a window or balcony door, with a grating floor, a ribbed sheet
 * roof and whatever is stored in it. A tree: root (floor, brackets, roof and the rails back to the wall: a
 * 12-level stack) -> the things inside (dz -7) -> the mesh front (dz -14).
 * Anchor: the LEFT end of the floor's TOP line.
 * @param {number} seed
 * @param {{w?: number, h?: number, R?: string[], roof?: string[], bulb?: boolean, name?: string}} [o]
 *        w: width (default 46); h: floor to roof px (default 48); R: steel ramp; roof: sheet ramp;
 *        bulb: a bare bulb burns inside (default: seeded) - it registers a small light (tag 'lamp')
 * @returns {Object} Piece
 */
export function makeCage(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 46;
  const h = o.h || 48;
  const R = o.R || rnd.pick([IRON, M.rustDark, M.paintGreen, M.frame, M.paintBlue]);
  const T = o.roof || rnd.pick([M.metalPale, M.rustDark, M.paintTeal, M.canvasBlue, M.paintGreen]);
  const below = 8;
  const roofH = 6;
  const b = new Slab(o.name || 'jaula', w, roofH + h + below, { ax: 0, ay: below, casts: true });
  const s = b.s;
  const fy = roofH + h;
  // roof sheet sloping to the front (levels 4 .. 12), ribs in colour
  for (let j = 0; j < roofH; j++) s.rect(0, j, w, 1, { c: T[2], h: 4 + Math.round((8 * j) / (roofH - 1)), g: GLOSS.metal });
  for (let x = 0; x < w; x += 4) s.vline(x, 0, roofH, T[3]).vline(Math.min(w - 1, x + 2), 0, roofH, T[1]);
  s.hline(0, roofH - 1, w, T[0]);
  // grating floor on its brackets
  s.rect(0, fy, w, 3, { c: R[1], h: 12, g: GLOSS.iron }).hline(0, fy, w, R[3]);
  for (let x = 1; x < w; x += 3) s.px(x, fy + 1, R[0]);
  for (const x of [3, w - 5]) for (let j = 0; j < 5; j++) s.rect(x, fy + 3 + j, 2, 1, { c: R[j & 1 ? 2 : 1], h: 10 - 2 * j, g: GLOSS.iron });
  // rails back to the wall at both ends
  for (const x of [0, w - 2]) {
    s.rect(x, roofH, 2, 2, { c: R[3], h: 12, g: GLOSS.iron });
    s.rect(x, roofH + Math.round(h / 2), 2, 1, { c: R[2], h: 12, g: GLOSS.iron });
  }
  // inside: a clothes line under the roof and things on the floor
  const c = new Slab('jaula-trastos', w - 6, h);
  c.s.hline(0, 2, c.w, { c: PAL.paper[1], h: 1 });
  let x = rnd.int(2, 6);
  while (x < c.w - 9) {
    const what = rnd.pick(['plant', 'plant', 'crates', 'bottle', 'cloth', 'cloth', 'gap']);
    if (what === 'plant') { potPlant(c.s, x + 4, c.h, rnd); x += rnd.int(9, 12); }
    else if (what === 'crates' && x + 13 < c.w) { crateStack(c.s, x, c.h, rnd.int(1, 3), rnd); x += 14; }
    else if (what === 'bottle') { gasBottle(c.s, x + 4, c.h); x += 11; }
    else if (what === 'cloth' && x + 16 < c.w) x += garment(c.s, x, 4, rnd.pick(['towel', 'shirt', 'pants', 'socks']), rnd) + 2;
    else x += rnd.int(5, 9);
  }
  if (o.bulb === undefined ? rnd.chance(0.35) : o.bulb) {
    const bx = rnd.int(6, Math.max(6, c.w - 7));
    c.s.vline(bx, 0, 6, { c: PAL.rubber[0], h: 1 });
    c.s.rect(bx - 1, 6, 3, 3, { c: PAL.paper[3], e: GLOWS.warm[3], h: 2, g: GLOSS.glass });
    b.light(3 + bx + 0.5, roofH + 8, { color: LIGHT.warm, intensity: 0.7, radius: 44, dz: -8, tag: 'lamp' });
  }
  edges(c.s, { top: 0.6, left: 0.4, bottom: -0.6, right: -0.4 });
  b.attach(c.done(), 3, fy, dzOf(6));
  b.attach(makeRailing(w, h, 'mesh', rnd.fork('malla'), { R, name: 'jaula-malla' }), 0, fy, dzOf(12));
  edges(s);
  return b.done();
}

/**
 * A bolted-on room: an enclosed box of corrugated sheet hung on the facade over steel brackets, with a small
 * window (lit or dark), a vent and a replaced sheet or two. One 12-level stack.
 * Anchor: bottom-left of the BOX (the brackets hang below the anchor line).
 * @param {number} seed
 * @param {{w?: number, h?: number, R?: string[], lit?: boolean, name?: string}} [o]  w: default 50..70; h: height of
 *        the box (default 44); lit: the window glows (default: seeded) and registers a faint light (tag 'window')
 * @returns {Object} Piece
 */
export function makeMezzanine(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || rnd.int(50, 70);
  const h = o.h || 44;
  const R = o.R || rnd.pick([M.metalPale, M.paintTeal, M.rustDark, M.paintCream, M.metal, M.paintBlue]);
  const lit = o.lit === undefined ? rnd.chance(0.6) : o.lit;
  const below = 10;
  const top = 4;
  const b = new Slab(o.name || 'anexo', w, top + h + below, { ax: 0, ay: below, casts: true });
  const s = b.s;
  for (let j = 0; j < top; j++) s.rect(0, j, w, 1, { c: M.metal[j === top - 1 ? 3 : 2], h: 9 + j, g: GLOSS.metal });
  s.rect(1, top, w - 2, h, { c: R[2], h: 11, g: GLOSS.metal });
  const lt = mix(R[2], R[3], 0.6);
  const dk = mix(R[2], R[1], 0.6);
  for (let x = 1; x < w - 1; x++) { const k = x % 4; if (k === 0) s.vline(x, top, h, lt); else if (k === 2) s.vline(x, top, h, dk); }
  // a replaced sheet and the lap joint
  s.rect(rnd.int(4, Math.max(4, w - 22)), top, 16, h, { c: rnd.pick([M.rustDark[2], M.metalPale[1], M.paintGreen[1]]), a: 0.5, atop: true });
  s.hline(1, top + Math.round(h * 0.56), w - 2, { sh: -0.8, atop: true });
  // steel frame
  for (const x of [0, w - 2]) s.rect(x, top, 2, h, { c: IRON[2], h: 12, g: GLOSS.iron });
  s.rect(0, top + h - 3, w, 3, { c: IRON[1], h: 12, g: GLOSS.iron }).hline(0, top + h - 3, w, IRON[3]);
  // window, three levels behind the sheet
  const ww = rnd.int(18, Math.max(18, Math.min(28, w - 26)));
  const wh = 17;
  const wx = rnd.chance(0.5) ? 6 : w - ww - 6;
  const wy = top + 7;
  const gname = rnd.pick(['warm', 'warm', 'fluor', 'tv', 'amber']);
  const G = GLOWS[gname];
  if (lit) {
    s.rect(wx, wy, ww, wh, glow(G[1], 0.6, 8)).rect(wx, wy, ww, 4, glow(G[2], 0.6, 8));
    if (rnd.chance(0.6)) {
      const px = wx + rnd.int(4, Math.max(4, ww - 9));
      const fig = { c: PAL.coat[0], e: dim(G[0], 0.3), h: 8, g: 0.1 };
      s.clipped(wx, wy, ww, wh, () => s.roundRect(px - 3, wy + wh - 7, 11, 9, 3, fig).oval(px, wy + wh - 13, 5, 6, fig));
    }
  } else {
    s.rect(wx, wy, ww, wh, { c: PAL.glass[0], h: 8, g: GLOSS.glass }).rect(wx, wy, ww, 5, PAL.glass[1]);
    s.line(wx + ww - 4, wy + 2, wx + ww - 10, wy + 8, PAL.glass[2]);
  }
  s.frame(wx - 1, wy - 1, ww + 2, wh + 2, { c: M.frame[2], h: 12, g: GLOSS.metal, e: 0 }).vline(wx + (ww >> 1), wy, wh, { c: M.frame[2], h: 9, e: 0 });
  // vent on the other side, rust and damp
  const vx = wx < w / 2 ? w - 16 : 5;
  s.rect(vx, top + 9, 10, 8, { c: R[1], h: 12, g: GLOSS.metal });
  for (let y = top + 10; y < top + 16; y += 2) s.hline(vx + 1, y, 8, IRON[1]);
  rustRun(s, vx + rnd.int(2, 7), top + 17, rnd.int(5, 12), rnd.int(1, 9999), 2);
  s.stain(rnd.int(4, w - 5), top, rnd.int(8, 18), { width: 2, seed: rnd.int(1, 9999), mat: { sh: -0.6, atop: true } });
  // brackets stepping back to the wall
  for (const x of [5, w - 7]) for (let j = 0; j < below; j++) s.rect(x, top + h + j, 2, 1, { c: IRON[j & 1 ? 2 : 1], h: Math.max(1, Math.round(11 - (11 * j) / (below - 1))), g: GLOSS.iron });
  edges(s);
  if (lit) b.light(wx + ww / 2, wy + wh / 2, { color: LIGHT[gname], intensity: 0.4, radius: 40, dz: -14, flicker: gname === 'tv' ? 'tv' : null, tag: 'window' });
  return b.done();
}

/**
 * Plastic sheeting stretched from the wall out to a rope - the lean-to roof of a street stall. The slope is a
 * staircase of 12 levels like the awning's; the free edge sags between its ties and may hang loose at one
 * end. Anchor: TOP-LEFT (the wall line). fx 'drip' at the low points of the edge.
 * @param {number} seed
 * @param {{w?: number, drop?: number, R?: string[], name?: string}} [o]  w: default 80; drop: height of the slope in
 *        px (default 20); R: sheet ramp (default blue / green / pale)
 * @returns {Object} Piece
 */
export function makeTarp(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 80;
  const drop = o.drop || 20;
  const R = o.R || rnd.pick([M.canvasBlue, M.canvasBlue, M.canvasGreen, M.cloth, M.canvasOchre]);
  const ties = Math.max(2, Math.round(w / 32));
  const span = (w - 1) / ties;
  const loose = rnd.chance(0.4) ? (rnd.chance(0.5) ? 0 : ties) : -1;
  const H = drop + 10;
  const b = new Slab(o.name || 'lona', w, H, { ax: 0, ay: H, casts: true });
  const s = b.s;
  const lenAt = (x) => {
    const f = (x / span) % 1;
    let len = drop + Math.round(14.4 * f * (1 - f));
    if (loose >= 0) { const d = Math.abs(x - loose * span); if (d < 12) len += Math.round((12 - d) * 0.5); }
    return Math.min(H, len);
  };
  const mats = [];
  for (let lv = 1; lv <= 12; lv++) mats.push({ c: R[lv >= 9 ? 3 : lv >= 4 ? 2 : 1], h: lv, g: GLOSS.plastic });
  for (let x = 0; x < w; x++) {
    const len = lenAt(x);
    for (let j = 0; j < len; j++) s.px(x, j, mats[Math.min(11, Math.round((11 * j) / (drop - 1)))]);
  }
  // creases from the ties, a taped patch, eyelets (colour only)
  for (let i = 0; i <= ties; i++) {
    const tx = Math.min(w - 1, Math.round(i * span));
    s.line(tx, lenAt(tx) - 1, tx + rnd.int(-9, 9), 2, { sh: -0.6, atop: true });
    s.px(tx, lenAt(tx) - 2, { c: M.metalPale[4], atop: true });
  }
  if (rnd.chance(0.6)) s.rect(rnd.int(6, Math.max(6, w - 16)), rnd.int(5, Math.max(5, drop - 8)), rnd.int(6, 10), rnd.int(4, 6), { c: rnd.pick([M.metalPale[3], M.canvasCream[3], M.canvasBlue[3]]), atop: true });
  s.noise(0, 0, w, H, [null, null, null, null, { sh: -0.5, atop: true }], { scale: 15, seed: rnd.int(1, 9999) });
  s.hline(0, 0, w, { c: IRON[2], atop: true });
  for (let i = 0; i < ties; i++) { const mx = Math.round((i + 0.5) * span); b.fxAt(mx, lenAt(mx), 'drip', -14); }
  return b.done();
}

/**
 * A scaffold standing in front of a facade. A tree: root (plank decks 12 levels deep on their transoms, a
 * ladder) -> the front frame of standards, ledgers, guard rails, toe boards and braces (dz -16) -> debris
 * netting over part of it (dz -18). An amber warning lamp hangs on one standard (light tag 'indicator').
 * Anchor: bottom-left (the base plates stand on the pavement).
 * @param {number} seed
 * @param {{w?: number, lifts?: number, liftH?: number, firstH?: number, net?: boolean, R?: string[], name?: string}} [o]
 *        w: default 120; lifts: number of decks (default 2); liftH: px between decks (default 74); firstH: height
 *        of the first deck over the pavement (default liftH); net: debris netting (default: seeded)
 * @returns {Object} Piece
 */
export function makeScaffold(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 120;
  const lifts = o.lifts || 2;
  const lh = o.liftH || 74;
  const first = o.firstH || lh;
  const R = o.R || M.metalPale;
  const P = M.woodPale;
  const H = first + (lifts - 1) * lh + 30;
  const b = new Slab(o.name || 'andamio', w, H, { casts: true });
  const s = b.s;
  const fr = new Slab('andamio-frente', w, H);
  const f = fr.s;
  const nb = Math.max(1, Math.round(w / 44));
  const bay = (w - 3) / nb;
  const deckY = (k) => H - first - (k - 1) * lh;          // top line of deck k (1 = lowest)
  const tube = { c: R[1], h: 0, g: GLOSS.metal };
  for (let k = 1; k <= lifts; k++) {
    const y = deckY(k);
    s.rect(0, y, w, 3, { c: P[2], h: 12, g: GLOSS.wood });
    s.hline(0, y, w, P[3]).hline(0, y + 2, w, P[1]);
    for (let x = rnd.int(10, 26); x < w - 4; x += rnd.int(20, 36)) s.vline(x, y, 3, P[0]);
    for (let i = 0; i <= nb; i++) s.rect(Math.round(bay * i), y + 3, 3, 2, { c: R[1], h: 11, g: GLOSS.metal });
    f.rect(0, y - 5, w, 4, { c: P[1], h: 1, g: GLOSS.wood }).hline(0, y - 5, w, P[3]);
    f.rect(0, y + 1, w, 2, { c: R[2], h: 1, g: GLOSS.metal }).hline(0, y + 1, w, R[4]);
    f.hline(0, y - 15, w, tube);
    f.rect(0, y - 28, w, 2, { c: R[3], h: 1, g: GLOSS.metal }).hline(0, y - 28, w, R[4]);
    // one diagonal brace under every deck
    const i = (k + rnd.int(0, nb - 1)) % nb;
    const xa = Math.round(bay * i) + 1;
    const xb = Math.round(bay * (i + 1)) + 1;
    const yb = k === 1 ? H - 3 : deckY(k - 1) - 28;
    if (k & 1) f.line(xa, yb, xb, y + 3, tube); else f.line(xa, y + 3, xb, yb, tube);
  }
  for (let i = 0; i <= nb; i++) {
    const x = Math.round(bay * i);
    f.rect(x, 0, 3, H, { c: R[2], h: 1, g: GLOSS.metal }).vline(x, 0, H, R[4]).vline(x + 2, 0, H, R[1]);
    f.rect(x - 1, H - 2, 5, 2, { c: IRON[2], h: 1, g: GLOSS.iron });
    for (let k = 1; k <= lifts; k++) f.rect(x - 1, deckY(k), 5, 3, { c: R[3], h: 2, g: GLOSS.metal });
  }
  // warning lamp on a standard
  const wx = Math.round(bay * rnd.int(0, nb));
  f.rect(wx - 1, H - 44, 5, 3, { c: M.paintYellow[2], h: 3, g: GLOSS.plastic });
  f.rect(wx - 1, H - 48, 5, 4, { c: PAL.neonAmberOff[1], e: PAL.neonAmber[2], h: 3, g: GLOSS.glass });
  b.light(wx + 1.5, H - 46, { color: LIGHT.amber, intensity: 0.8, radius: 50, dz: -20, flicker: 'buzz', tag: 'indicator' });
  // ladder up to the first deck, close to the wall
  const lx = Math.round(bay * rnd.int(0, nb - 1)) + 8;
  for (const x of [lx, lx + 9]) s.rect(x, deckY(1) - 16, 1, first + 16, { c: R[3], h: 6, g: GLOSS.metal });
  for (let y = deckY(1) - 13; y < H - 1; y += 5) s.hline(lx + 1, y, 8, { c: R[2], h: 6, g: GLOSS.metal });
  edges(s);
  b.attach(fr.done(), 0, H, dzOf(12) - 2);
  if (o.net === undefined ? rnd.chance(0.7) : o.net) {
    const i0 = rnd.int(0, nb - 1);
    const n = rnd.int(1, Math.max(1, nb - i0));
    const nx = Math.round(bay * i0) + 3;
    const nw = Math.round(bay * (i0 + n)) - nx;
    const k0 = rnd.int(0, lifts - 1);
    const bottom = k0 === 0 ? H - rnd.int(4, 30) : deckY(k0) - 6;
    const N = rnd.pick([M.canvasGreen, M.canvasBlue, M.paintOrange]);
    const net = new Slab('andamio-red', nw, bottom - 2);
    const nm = { c: N[2], h: 0, g: GLOSS.plastic };
    const hem = { c: N[1], h: 0, g: GLOSS.plastic };
    net.s.fill(0, 0, nw, net.h, (x, y) => ((x + y) & 1 ? nm : null));
    for (let y = 0; y < net.h; y += 18) net.s.hline(0, y, nw, hem);
    for (let x = 0; x < nw; x += Math.max(8, Math.round(bay))) net.s.vline(x, 0, net.h, hem);
    net.s.vline(nw - 1, 0, net.h, hem);
    if (rnd.chance(0.5)) { const tx = rnd.int(4, Math.max(4, nw - 22)); const ty = rnd.int(10, Math.max(10, net.h - 30)); net.s.poly([tx, ty, tx + 16, ty + 3, tx + 12, ty + 20, tx + 2, ty + 14], { erase: true }); }
    b.attach(net.done(), nx, bottom, dzOf(12) - 4);
  }
  return b.done();
}

/**
 * Pipes running ALONG a facade: one to three horizontal pipes of different sizes on steel stays, each a round stack
 * of shrinking flat levels (revolveH) on its own standoff, so the bundle reads as pipes at several depths. Flanges,
 * straps, a valve wheel, rust runs and, now and then, an elbow that drops into the wall or a dripping joint.
 * Anchor: TOP-LEFT (the top of the highest stay). fx: 'drip' / 'steam' at leaky joints.
 * @param {number} seed
 * @param {{w?: number, n?: number, R?: string[], name?: string}} [o]  w: length px (default 160); n: pipes (1 .. 3)
 * @returns {Object} Piece
 */
export function makePipeRun(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.max(24, Math.round(o.w || 160));
  const n = Math.max(1, Math.min(3, o.n || rnd.int(1, 3)));
  const R0 = o.R || rnd.pick([M.metal, M.metalPale, M.rustDark, M.paintGreen, M.metal]);
  const pipes = [];
  let y = 3;
  for (let i = 0; i < n; i++) {
    const r = i === 0 ? rnd.pick([3.5, 4.5, 5.5]) : rnd.pick([2.5, 3, 3.5]);
    pipes.push({ y: y + r, r, base: i === 0 ? 4 : 1 + rnd.int(0, 2), R: i && rnd.chance(0.4) ? rnd.pick([M.paintYellow, M.paintRed, M.metalPale, M.copper]) : R0 });
    y += Math.ceil(2 * r) + rnd.int(1, 3);
  }
  const h = y + 4;
  const b = new Slab(o.name || 'tuberias', w, h, { ax: 0, ay: h, casts: true });
  const s = b.s;
  // stays: a wall plate and an arm per pipe, every 28 .. 40 px
  for (let x = rnd.int(4, 12); x < w - 4; x += rnd.int(28, 40)) {
    s.rect(x, 0, 3, h - 2, { c: IRON[2], h: 1, g: GLOSS.iron }).vline(x, 0, h - 2, IRON[3]);
    for (const p of pipes) s.rect(x - 1, Math.round(p.y + p.r) - 1, 5, 2, { c: IRON[1], h: p.base, g: GLOSS.iron });
  }
  for (const p of pipes) {
    const levels = Math.max(2, Math.round(p.r));
    revolveH(s, 0, w - 1, p.y, p.r, levels, p.base, p.R, { g: GLOSS.metal });
    // flanges and straps
    for (let x = rnd.int(10, 30); x < w - 6; x += rnd.int(36, 60)) {
      s.rect(x, Math.floor(p.y - p.r) - 1, 2, Math.ceil(2 * p.r) + 2, { c: p.R[3], h: p.base + levels + 1, g: GLOSS.metal });
      s.vline(x + 1, Math.floor(p.y - p.r) - 1, Math.ceil(2 * p.r) + 2, { c: p.R[1], atop: true });
      if (rnd.chance(0.25)) { rustRun(s, x + 1, Math.ceil(p.y + p.r), rnd.int(6, 16), rnd.int(1, 9999), 1); b.fxAt(x + 1, p.y + p.r + 1, 'drip', -4); }
    }
  }
  // a valve wheel on the big pipe
  if (rnd.chance(0.5)) {
    const p = pipes[0];
    const vx = rnd.int(16, w - 16);
    s.rect(vx - 1, Math.floor(p.y - p.r) - 4, 3, 4, { c: IRON[2], h: p.base + 3, g: GLOSS.iron });
    s.circle(vx, Math.floor(p.y - p.r) - 6, 3, { c: M.paintRed[2], h: p.base + 5, g: GLOSS.paint });
    s.px(vx, Math.floor(p.y - p.r) - 6, { c: M.paintRed[0], h: p.base + 5 });
  }
  s.noise(0, 0, w, h, [null, null, null, null, { sh: -0.45, atop: true }], { sx: 18, sy: 6, seed: rnd.int(1, 9999) });
  edges(s, { top: 0.5, left: 0.3, bottom: -0.6, right: -0.3 });
  if (rnd.chance(0.3)) b.fxAt(rnd.int(10, w - 10), 2, 'steam', -8);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// The second level over the street: galleries on posts and the metal stairs that climb to them
// ---------------------------------------------------------------------------------------------------------

/**
 * A gallery on posts, w wide, its deck at height h: a steel grating deck on a truss, posts down to the street every
 * ~120 px, the railing in front of the deck (its own slab, standing off), a festoon of bulbs under the handrail.
 * Anchor: bottom-left, at street level. Light: one festoon (tag 'festoon').
 * @param {number} seed @param {{w?: number, h?: number, R?: string[], name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeGallery(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 300), h = Math.round(o.h || 104), R = o.R || rnd.pick([IRON, M.paintBlack, M.rustDark, M.paintGreen]);
  const steel = (k, lv) => ({ c: R[k], h: lv, g: GLOSS.iron, e: 0 });
  // posts and the truss under the deck: one slab from the street to the deck
  const b = new Slab(o.name || 'pasarela', w, h + 4, { casts: true });
  const s = b.s;
  const posts = [4];
  for (let x = 120 + rnd.int(-10, 10); x < w - 20; x += 120 + rnd.int(-10, 10)) posts.push(x);
  posts.push(w - 8);
  for (const x of posts) s.rect(x, 12, 4, h - 8, steel(2, 6)).vline(x, 12, h - 8, steel(3, 6)).rect(x - 2, h + 1, 8, 3, steel(1, 7));
  s.rect(0, 0, w, 4, steel(2, 6)).hline(0, 0, w, steel(4, 7));                                 // deck edge
  s.rect(0, 9, w, 2, steel(2, 5));                                                            // truss chord
  for (let x = 0; x < w - 6; x += 12) s.line(x, 4, x + 6, 9, steel(1, 5)).line(x + 6, 9, x + 12, 4, steel(1, 5));
  for (let x = 2; x < w; x += 3) s.px(x, 2, steel(0, 5));                                      // grating
  edges(s);
  // the railing, standing off in front of the deck
  const rail = makeRailing(w, 26, rnd.pick(['bars', 'iron', 'mesh']), rnd.fork('rail'), { R, name: 'pasarela-barandilla' });
  b.attach(rail, 0, 2, -10);
  // bulbs strung under the handrail
  const fes = new Slab('pasarela-guirnalda', w, 8);
  for (let x = 6; x < w; x += 14) { const y = 2 + Math.round(3 * Math.sin((x / w) * Math.PI * 4)); fes.s.px(x, y + 2, { c: PAL.paper[4], e: GLOWS.warm[3], h: 4 }).px(x, y + 1, { c: IRON[1], h: 4 }); }
  for (let x = 0; x < w - 1; x++) fes.s.px(x, 2 + Math.round(3 * Math.sin((x / w) * Math.PI * 4)), { c: IRON[0], h: 3 });
  fes.light(w / 2, 4, { type: 'tube', x2: w - 6, y2: 4, color: LIGHT.warm, intensity: 0.7, radius: 110, dz: -4, tag: 'festoon' });
  b.attach(fes.done(), 0, -18, -12);
  return b.done();
}

/**
 * A metal stair climbing h px from the street to a landing, w wide: stringers, treads, a handrail; the landing at
 * the top. Anchor: bottom-left. @param {number} seed @param {{w?: number, h?: number, R?: string[], side?: 'left'|'right'}} [o]
 * side: where it climbs to (default right)
 * @returns {Object} Piece
 */
export function makeMetalStair(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 70), h = Math.round(o.h || 104), R = o.R || rnd.pick([IRON, M.paintBlack, M.rustDark]);
  const right = o.side !== 'left';
  const steel = (k, lv) => ({ c: R[k], h: lv, g: GLOSS.iron, e: 0 });
  const b = new Slab(o.name || 'escalera-metalica', w, h + 26, { casts: true });
  const s = b.s, n = Math.max(6, Math.round(h / 9));
  const X = (t) => (right ? t : w - 1 - t);
  for (let k = 0; k < n; k++) {
    const t = Math.round((k * (w - 14)) / n), y = h + 26 - 1 - Math.round(((k + 1) * h) / n);
    s.rect(Math.min(X(t), X(t + 8)), y, 9, 2, steel(3, 6));
  }
  s.line(X(0), h + 25, X(w - 14), 26, steel(2, 7)).line(X(0), h + 23, X(w - 14), 24, steel(1, 6));     // stringers
  s.line(X(0), h + 2, X(w - 14), 0, steel(3, 8));                                                         // handrail
  for (let k = 0; k <= n; k += 2) { const t = Math.round((k * (w - 14)) / n), y = h + 25 - Math.round((k * h) / n); s.vline(X(t), y - 23, 23, steel(2, 7)); }
  s.rect(Math.min(X(w - 16), X(w - 1)), 24, 16, 4, steel(2, 6)).vline(X(w - 1), 0, 28, steel(3, 7));     // landing
  s.vline(X(1), h + 2, 24, steel(2, 7));
  edges(s);
  return b.done();
}

/**
 * A bay window box (mirador) standing out of a facade, w x h: glazed front with mullions and a lit room behind,
 * a cap you can stand on, a sill, brackets under it. Anchor: bottom-left. Each part at its own depth: the box
 * front (this slab), the cap and the sill (parts in front).
 * @param {number} seed @param {{w?: number, h?: number, R?: string[], glow?: string}} [o]
 * @returns {Object} Piece
 */
export function makeBay(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 60), h = Math.round(o.h || 56), R = o.R || rnd.pick([M.paintCream, M.paintWhite, M.metalPale, M.paintGreen]);
  const G = GLOWS[o.glow || rnd.pick(['warm', 'amber', 'cool', 'tv'])] || GLOWS.warm;
  const b = new Slab(o.name || 'mirador', w, h, { casts: true });
  const s = b.s;
  s.rect(0, 0, w, h, { c: R[2], h: 5, g: GLOSS.paint, e: 0 }).frame(0, 0, w, h, { c: R[3], h: 6, g: GLOSS.paint, e: 0 }, 2);
  const gx = 4, gy = 6, gw = w - 8, gh = h - 16;
  s.rect(gx, gy, gw, gh, { c: mix(G[1], PAL.coat[0], 0.5), e: dim(G[1], 0.55), h: 1, g: GLOSS.glass });
  for (let x = gx + Math.round(gw / 3); x < gx + gw - 2; x += Math.round(gw / 3)) s.vline(x, gy, gh, { c: R[3], h: 4, e: 0 });
  s.hline(gx, gy + Math.round(gh * 0.3), gw, { c: R[3], h: 4, e: 0 });
  if (rnd.chance(0.5)) s.rect(gx + 2, gy + gh - 10, 8, 10, { c: PAL.coat[0], e: dim(G[0], 0.25), h: 2 });     // someone inside
  s.rect(0, h - 8, w, 8, { c: R[1], h: 5, g: GLOSS.paint, e: 0 });
  edges(s);
  const cap = new Slab('mirador-techo', w + 6, 4);
  cap.s.rect(0, 0, w + 6, 4, { c: R[3], h: 5, g: GLOSS.metal, e: 0 }).hline(0, 0, w + 6, { c: R[4], h: 6, e: 0 });
  b.attach(cap.done(), -3, 0, -6);
  const sill = new Slab('mirador-repisa', w + 4, 6);
  sill.s.rect(0, 0, w + 4, 3, { c: R[3], h: 5, g: GLOSS.paint, e: 0 });
  for (const x of [4, w - 2]) sill.s.line(x, 3, x - 3, 5, { c: PAL.iron[2], h: 5, e: 0 });
  b.attach(sill.done(), -2, h + 3, -4);
  return b.done();
}

/**
 * A door at height (onto a gallery, a terrace, a fire escape landing): steel door in its frame, a lamp over it,
 * a number plate. Anchor: bottom-left. Light: the lamp (tag 'lamp').
 * @param {number} seed @param {{w?: number, h?: number}} [o] @returns {Object} Piece
 */
/**
 * A short bar of a sign's pole: a row of them at several depths reads as a pole reaching out of a wall towards the
 * camera (the parallax spreads them). Anchor: centre.
 * @param {number} seed @param {{w?: number, name?: string}} [o]  w: bar length (default 12)
 * @returns {Object} Piece
 */
export function makeSignPole(seed, o = {}) {
  const w = Math.round(o.w || 12);
  const b = new Slab(o.name || 'banderola-brazo', w, 4, { ax: 'center', ay: 2 });
  b.s.rect(0, 0, w, 4, { c: M.metal[2], h: 3, g: GLOSS.metal, e: 0 }).hline(0, 0, w, { c: M.metalPale[3], h: 4, g: GLOSS.metal, e: 0 }).hline(0, 3, w, { c: PAL.iron[0], h: 2, e: 0 });
  return b.done();
}

export function makeHighDoor(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 26), h = Math.round(o.h || 50);
  const R = rnd.pick([M.metal, M.paintGreen, M.paintRed, M.paintBlack]);
  const b = new Slab(o.name || 'puerta-alta', w + 8, h + 10);
  const s = b.s;
  s.rect(0, 10, w + 8, h, { c: M.frame[2], h: 6, g: GLOSS.metal, e: 0 }).rect(4, 12, w, h - 2, { c: R[2], h: 3, g: GLOSS.metal, e: 0 });
  for (let y = 16; y < h + 6; y += 9) s.hline(6, y, w - 4, { c: R[1], h: 3, e: 0 });
  s.rect(w - 2, 10 + Math.round(h * 0.55), 3, 2, { c: M.metalPale[3], h: 5, e: 0 });
  s.rect(Math.round(w / 2) - 1, 2, 10, 5, { c: M.metal[1], h: 7, e: 0 }).rect(Math.round(w / 2), 6, 8, 2, { c: PAL.paper[4], e: GLOWS.warm[3], h: 7 });
  s.rect(4, 4, 7, 5, { c: PAL.tileBlue[2], h: 6, e: 0 });
  edges(s);
  b.light(Math.round(w / 2) + 4, 8, { color: LIGHT.warm, intensity: 0.5, radius: 50, dz: -4, tag: 'lamp' });
  return b.done();
}
