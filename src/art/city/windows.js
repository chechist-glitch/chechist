// AZAHAR - city kit, windows, doors and roller shutters: the openings of a facade slab, built as flat layers.
//
// LEVELS of an opening (see LV in core.js): the glass / the room painted behind it = 0, curtains, blinds and
// figures = 1, sashes and glazing bars = 2, roller shutters (persianas) and boards = 3, the wall = 4, a proud
// surround = 6, the sill = 8. So a window is five or six paper layers that slide against each other.
// "Deep" lit windows go one step further: the opening is a real HOLE in the wall and the room is a separate
// card a few px BEHIND the wall (positive dz), with its side walls and floor painted on the card's margins.

import { mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, toGlyphs } from '../font.js';
import { M, LV, LIGHT, GLOWS, Rng, Slab, glow, dim, led } from './core.js';
import { poster, windowSpill, poolGlow } from './fixtures.js';

const G = PAL.glass;

/** Every window state. The first eight are unlit, the rest glow. */
export const WINDOW_STATES = ['dark', 'curtain', 'plant', 'cat', 'broken', 'boarded', 'shutter', 'halfshutter',
  'warm', 'sheer', 'silhouette', 'cold', 'tv', 'blind', 'shade', 'magenta', 'litshutter', 'amber'];
/** Sash layouts. */
export const WINDOW_KINDS = ['sash', 'grid', 'french', 'steel', 'ribbon', 'plain', 'arch'];

const ROOM_GLOW = { warm: 'warm', sheer: 'warm', silhouette: 'warm', cold: 'fluor', tv: 'tv', blind: 'warm', shade: 'warm', magenta: 'magenta', litshutter: 'warm', amber: 'amber' };
const DEEP_OK = { warm: 1, silhouette: 1, cold: 1, tv: 1, magenta: 1, amber: 1 };
/** Margins (px) and depth (world px behind the wall slab) of the room card of a deep window. */
const CARD = { mx: 9, mt: 2, mb: 5, dz: 10 };

/** @returns {boolean} true if the state is a lit one */
export const isLit = (state) => !!ROOM_GLOW[state];

/**
 * Pick a window state. `n` is a smooth 0..1 value (e.g. valueNoise2 over bay / floor) so that lit windows come
 * in clusters; above `o.lit` (default 0.6) the window is lit.
 * @param {number} n @param {Rng} rnd @param {{lit?: number, derelict?: number}} [o]  derelict: 0..1 share of
 *        broken / boarded windows among the unlit ones (default 0.08)
 * @returns {string}
 */
export function windowState(n, rnd, o = {}) {
  if (n > (o.lit === undefined ? 0.6 : o.lit)) {
    return rnd.pick(['warm', 'warm', 'warm', 'sheer', 'sheer', 'sheer', 'silhouette', 'cold', 'cold', 'tv', 'tv', 'blind', 'blind', 'shade', 'magenta', 'litshutter', 'amber']);
  }
  if (rnd.chance(o.derelict === undefined ? 0.08 : o.derelict)) return rnd.pick(['broken', 'boarded']);
  return rnd.pick(['dark', 'dark', 'dark', 'dark', 'dark', 'curtain', 'curtain', 'curtain', 'halfshutter', 'halfshutter', 'shutter', 'shutter', 'plant', 'plant', 'cat']);
}

// ---------------------------------------------------------------------------------------------------------
// Behind the glass
// ---------------------------------------------------------------------------------------------------------

function darkGlass(s, x, y, w, h, rnd) {
  s.rect(x, y, w, h, { c: G[0], h: LV.glass, g: GLOSS.glass, e: 0 });
  s.rect(x, y, w, Math.max(2, Math.round(h * rnd.range(0.18, 0.4))), G[1]);
  s.clipped(x, y, w, h, () => {
    const gx = x + rnd.int(2, Math.max(2, w - 4));
    const len = Math.round(Math.min(w, h) * 0.6);
    s.line(gx + len, y + 2, gx - 2, y + 4 + len, G[2]);
    if (rnd.chance(0.6)) s.line(gx + len + 3, y + 2, gx + 3, y + 2 + len, G[1]);
  });
}

/** Vertical folds of a curtain: mats = [dark, mid, light]. */
function folds(s, x, y, w, h, mats, rnd) {
  let phase = rnd.range(0, 4);
  for (let i = 0; i < w; i++) {
    phase += rnd.range(0.55, 1.25);
    s.vline(x + i, y, h, mats[[1, 2, 1, 0][Math.floor(phase) & 3]]);
  }
}

/** Head and shoulders, bottom row at yb. */
function bust(s, cx, yb, m) {
  s.roundRect(cx - 5, yb - 7, 11, 9, 3, m).oval(cx - 2, yb - 13, 5, 6, m).rect(cx - 1, yb - 8, 3, 2, m);
}

const CAT = ['.#.....#.', '.##...##.', '.#######.', '.#######.', '.#######.', '..#####..', '.#######.', '#########', '#########'];

/**
 * A lit room seen through a window: back wall on level 0, furniture and people on level 1. Used both inside
 * a wall recess and on the card of a deep window.
 */
function paintRoom(s, x, y, w, h, state, rnd) {
  const W = GLOWS[ROOM_GLOW[state] || 'warm'];
  const dark = { c: PAL.coat[0], e: dim(W[0], 0.3), h: LV.leaf, g: 0.1 };
  s.clipped(x, y, w, h, () => {
    if (state === 'tv') {
      // a dark room lit only by the screen: three flat zones of blue fanning out from the set
      s.rect(x, y, w, h, { c: G[1], e: dim(W[0], 0.4), h: 0, g: GLOSS.glass });
      const side = rnd.chance(0.5) ? 0 : 1;
      const tx = side ? x + w - 8 : x + 2;
      const far = side ? x - 2 : x + w + 2;
      s.poly([tx + 3, y + h - 8, far, y + 2, far, y + h + 4], { e: dim(W[0], 0.75), atop: true });
      s.poly([tx + 3, y + h - 8, far, y + Math.round(h * 0.45), far, y + h + 4], { e: dim(W[1], 0.6), atop: true });
      s.rect(tx - 1, y + h - 11, 8, 7, { e: dim(W[1], 0.75), atop: true });
      s.rect(tx, y + h - 10, 6, 5, { c: PAL.neonWhiteOff[1], e: W[3], h: LV.leaf, g: GLOSS.glass }).rect(tx + 2, y + h - 5, 2, 2, dark).rect(tx - 1, y + h - 3, 8, 3, dark);
      const sx = side ? x + 2 : x + w - 14;
      s.roundRect(sx, y + h - 8, 12, 9, 2, dark).oval(sx + 4, y + h - 13, 5, 6, dark);
      s.px(side ? sx + 8 : sx + 4, y + h - 11, { e: dim(W[2], 0.8), atop: true });
      return;
    }
    // not a flat block of colour: a dim ground, the lamp's pool of light on it (below), things in the half-light
    s.rect(x, y, w, h, glow(mix(W[1], PAL.coat[1], 0.35), 0.36, 0));
    s.rect(x, y, w, Math.max(2, Math.round(h * 0.2)), glow(mix(W[2], PAL.coat[1], 0.3), 0.4, 0));
    const dado = Math.round(h * 0.3);
    s.rect(x, y + h - dado, w, dado, glow(mix(W[1], PAL.coat[0], 0.45), 0.26, 0));
    const clip = [x, y, w, h];
    if (rnd.chance(0.5)) poolGlow(s, rnd.chance(0.5) ? x + w - 3 : x + 3, y + h * 0.6, w * 0.4, h * 0.5, rnd.pick([PAL.winCool[2], PAL.winCool[1], PAL.winAmber[1]]), 0.24, clip);
    if (state === 'cold') {
      for (let xx = x + 3; xx < x + w; xx += 4) s.vline(xx, y + h - dado, dado, { e: dim(W[0], 0.9), atop: true });
      s.hline(x, y + h - dado + 3, w, { e: dim(W[0], 0.9), atop: true });
      s.rect(x, y + 3, w, 8, glow(W[0], 0.95, LV.leaf));
      for (let xx = x + rnd.int(5, 8); xx < x + w; xx += rnd.int(6, 9)) s.vline(xx, y + 3, 8, { e: dim(W[1], 0.5), atop: true });
      s.hline(x + (w >> 1) - 4, y + 1, 8, { c: PAL.neonWhiteOff[2], e: W[3], h: 0, g: GLOSS.glass });
      for (let i = 0; i < 3; i++) { const bx = x + 2 + rnd.int(0, Math.max(1, w - 6)); s.rect(bx, y + h - rnd.int(4, 7), 2, 7, dark); }
      if (rnd.chance(0.45)) bust(s, x + rnd.int(7, Math.max(7, w - 7)), y + h, dark);
      return;
    }
    if (state === 'magenta') {
      const cols = [PAL.neonCyan[2], PAL.neonAmber[2], PAL.neonGreen[2], PAL.neonMagenta[3], PAL.neonViolet[2]];
      for (let i = 0; i < w - 2; i += 3) s.px(x + 1 + i, y + 3 + Math.round(2 * Math.sin(i * 0.5)), { c: PAL.neonWhiteOff[1], e: cols[(i / 3) % cols.length], h: 0 });
      s.rect(x + 2, y + 9, 7, 9, glow(PAL.winCool[1], 0.5, 0)).frame(x + 2, y + 9, 7, 9, dark);
      bust(s, x + w - 8, y + h, dark);
      if (w > 22) bust(s, x + w - 17, y + h + 2, dark);
      return;
    }
    // warm / silhouette / amber: a living room
    const lx = x + rnd.int(4, Math.max(4, w - 5));
    if (state === 'amber') {
      s.vline(lx, y, 5, dark).rect(lx - 1, y + 5, 3, 3, { c: PAL.paper[3], e: W[3], h: LV.leaf, g: GLOSS.glass });
    } else {
      s.vline(lx, y, 3, dark).rect(lx - 2, y + 3, 5, 1, { c: PAL.paper[2], e: W[2], h: LV.leaf }).rect(lx - 3, y + 4, 7, 2, { c: PAL.paper[3], e: W[3], h: LV.leaf, g: GLOSS.glass });
    }
    poolGlow(s, lx, y + 6, w * 0.65, h * 0.8, W[2], 0.5, clip);
    const px = lx > x + (w >> 1) ? x + 3 : x + w - 10;
    s.rect(px, y + 11, 7, 6, glow(W[0], 0.9, 0)).frame(px, y + 11, 7, 6, dark);
    // one more thing in the half-light: a tall cabinet, a coat on a hook, a poster
    const q2 = rnd.int(0, 3), ox = lx > x + (w >> 1) ? x + 1 : x + w - 8;
    if (q2 === 0 && h > 20) s.rect(ox, y + h - 19, 7, 19, dark).vline(ox + (lx > ox ? 6 : 0), y + h - 19, 19, { e: dim(W[1], 0.4), atop: true });
    else if (q2 === 1) s.rect(ox + 2, y + 8, 4, 10, { c: rnd.pick([M.canvasRed[0], M.canvasBlue[0], M.cloth[1]]), e: dim(W[0], 0.35), h: LV.leaf });
    else if (q2 === 2 && w > 16) s.rect(x + (w >> 1) - 3, y + 4, 6, 8, { c: PAL.paper[1], e: dim(rnd.pick([W[1], PAL.winCool[1], PAL.winMagenta[0]]), 0.4), h: 0 });
    if (rnd.chance(0.6)) {
      const sx = x + rnd.int(1, Math.max(1, w - 12));
      s.hline(sx, y + h - dado - 3, 10, dark);
      for (let i = 0; i < 9; i += rnd.int(1, 2)) s.vline(sx + i, y + h - dado - 3 - rnd.int(3, 5), 5, { e: dim(rnd.pick([W[0], PAL.winCool[1], PAL.winMagenta[1], W[2]]), 0.6), atop: true });
      s.hline(sx, y + h - dado - 3, 10, dark);
    }
    if (state === 'silhouette' || rnd.chance(0.3)) bust(s, x + rnd.int(7, Math.max(7, w - 7)), y + h, dark);
    else if (rnd.chance(0.5)) s.roundRect(x + rnd.int(1, Math.max(1, w - 15)), y + h - 7, 14, 8, 2, dark);
  });
}

/** The room of a deep window as its own piece: side walls on the margins, floor at the bottom. */
function roomCard(w, h, state, rnd) {
  const c = new Slab('room', w + 2 * CARD.mx, h + CARD.mt + CARD.mb);
  const W = GLOWS[ROOM_GLOW[state] || 'warm'];
  c.s.rect(0, 0, c.w, c.h, glow(mix(W[0], PAL.coat[0], 0.3), 0.55, 0));
  c.s.rect(0, c.h - CARD.mb, c.w, CARD.mb, glow(W[1], 0.4, 0));
  paintRoom(c.s, CARD.mx, CARD.mt, w, h, state, rnd);
  return c.done();
}

function paintUnlit(s, x, y, w, h, state, rnd, o) {
  darkGlass(s, x, y, w, h, rnd);
  if (state === 'curtain') {
    const C = o.curtain || rnd.pick([M.canvasCream, M.plasterRose, M.canvasBlue, M.cloth, M.canvasOchre]);
    const mats = [0, 1, 2].map((i) => ({ c: C[i], h: LV.leaf, g: GLOSS.glass, e: 0 }));
    const gap = rnd.chance(0.4) ? rnd.int(2, 5) : 0;
    const half = (w - gap) >> 1;
    folds(s, x, y, half, h, mats, rnd);
    folds(s, x + w - half, y, half, h, mats, rnd);
    s.rect(x, y, w, 2, { sh: -1, atop: true });
  } else if (state === 'plant') {
    const n = w > 22 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const px = x + 2 + Math.round(((w - 8) * i) / Math.max(1, n - 1));
      const ph = rnd.int(6, 12);
      s.blotch(px + 2, y + h - 4 - ph / 2, 3.5, ph / 2, { c: PAL.leaf[rnd.int(0, 1)], h: LV.leaf, g: GLOSS.leaf, e: 0 }, { seed: rnd.int(1, 999), rough: 0.8 });
      s.speckle(px, y + h - 4 - ph, 6, ph, { c: PAL.leaf[2], atop: true }, { density: 0.12, seed: rnd.int(1, 999) });
      s.rect(px, y + h - 4, 5, 4, { c: M.terracotta[1], h: LV.leaf, e: 0 }).hline(px, y + h - 4, 5, M.terracotta[3]);
    }
  } else if (state === 'cat') {
    const cx = x + rnd.int(2, Math.max(2, w - 11));
    s.art(cx, y + h - 9, CAT, { '#': { c: PAL.hair[0], h: LV.leaf, g: 0.1, e: 0 } });
    const eye = rnd.chance(0.5) ? 'green' : 'amber';
    led(s, cx + 3, y + h - 6, eye);
    led(s, cx + 5, y + h - 6, eye);
  } else if (state === 'broken') {
    const cx = x + rnd.int(6, Math.max(6, w - 6));
    const cy = y + rnd.int(8, Math.max(8, h - 10));
    const pts = [];
    const n = rnd.int(6, 8);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = (i & 1 ? rnd.range(2, 4) : rnd.range(5, 9));
      pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 1.2);
    }
    s.clipped(x, y, w, h, () => {
      for (let i = 0; i < n; i += 2) s.line(pts[i * 2], pts[i * 2 + 1], cx + (pts[i * 2] - cx) * 3, cy + (pts[i * 2 + 1] - cy) * 3, G[3]);
      s.poly(pts, { c: PAL.iron[0], g: 0.05 }).poly(pts, G[4], true);
    });
  }
}

// ---------------------------------------------------------------------------------------------------------
// Sashes, shutters, boards
// ---------------------------------------------------------------------------------------------------------

function sash(s, x, y, w, h, kind, SR) {
  const m = { c: SR[2], h: LV.sash, g: GLOSS.paint, e: 0 };
  const cx = x + (w >> 1);
  if (kind === 'grid' || kind === 'arch') {
    s.frame(x, y, w, h, m, 2).vline(cx, y, h, m);
    for (const t of [1 / 3, 2 / 3]) s.hline(x, y + Math.round(h * t), w, m);
  } else if (kind === 'french') {
    const ph = Math.round(h * 0.22);
    s.frame(x, y, w, h, m, 2);
    s.rect(x + 2, y + h - ph - 2, w - 4, ph, { c: SR[1], h: LV.sash, g: GLOSS.paint, e: 0 });
    for (const px of [x + 4, cx + 3]) s.frame(px, y + h - ph, (w >> 1) - 7, ph - 4, SR[0]).hline(px, y + h - 5, (w >> 1) - 7, SR[3]);
    s.rect(cx - 1, y, 2, h, m);
    for (const t of [0.26, 0.52]) s.hline(x, y + Math.round(h * t), w, m);
    s.px(cx + 1, y + Math.round(h * 0.6), { c: M.brass[3], h: LV.sash });
  } else if (kind === 'steel') {
    s.frame(x, y, w, h, m, 1);
    const nx = Math.max(2, Math.round(w / 7));
    const ny = Math.max(2, Math.round(h / 8));
    for (let i = 1; i < nx; i++) s.vline(x + Math.round((w * i) / nx), y, h, m);
    for (let j = 1; j < ny; j++) s.hline(x, y + Math.round((h * j) / ny), w, m);
  } else if (kind === 'ribbon') {
    s.frame(x, y, w, h, m, 1);
    const n = Math.max(2, Math.round(w / 13));
    for (let i = 1; i < n; i++) s.vline(x + Math.round((w * i) / n), y, h, m);
    s.hline(x, y + Math.round(h * 0.3), w, m);
  } else if (kind === 'plain') {
    s.frame(x, y, w, h, m, 1);
  } else {
    s.frame(x, y, w, h, m, 1).rect(cx - 1, y, 2, h, m).px(cx - 2, y + (h >> 1), { c: SR[4], h: LV.sash }).px(cx + 1, y + (h >> 1) + 1, { c: SR[4], h: LV.sash });
  }
}

/** Roller blind (persiana) of slats on level 3 covering rows y .. y + cover. */
function persiana(s, x, y, w, cover, PR, rnd, glowRamp) {
  for (let j = 0; j < cover; j++) s.hline(x, y + j, w, { c: PR[j & 1 ? 1 : 2], h: LV.grille, g: GLOSS.paint, e: 0 });
  s.rect(x, y + cover - 2, w, 2, { c: PR[0], h: LV.grille, e: 0 }).hline(x, y + cover - 2, w, PR[3]);
  s.vline(x, y, cover, PR[0]).vline(x + w - 1, y, cover, PR[0]);
  if (rnd.chance(0.5)) s.hline(x + 1, y + rnd.int(3, Math.max(3, cover - 6)), w - 2, PR[3]);
  if (glowRamp) {
    const rows = rnd.int(2, 4);
    const y0 = y + cover - 4 - rows * 2 - rnd.int(0, Math.max(0, cover >> 2));
    for (let r = 0; r < rows; r++) for (let i = 2; i < w - 2; i += 2) s.px(x + i, y0 + r * 2, { c: PAL.paper[2], e: glowRamp[2], g: GLOSS.glass });
  }
}

// ---------------------------------------------------------------------------------------------------------
// Public painters
// ---------------------------------------------------------------------------------------------------------

/**
 * Paint a window into the wall of a slab.
 * @param {Slab} b  the wall slab
 * @param {number} x  left of the OPENING in the wall, px @param {number} y  top @param {number} w @param {number} h
 * @param {Object} [o]
 * @param {string} [o.kind]   one of WINDOW_KINDS (default 'sash')
 * @param {string} [o.state]  one of WINDOW_STATES (default 'dark')
 * @param {Rng} [o.rnd]       random stream for the details
 * @param {string[]} [o.sash]     ramp of the sashes (default dark anodised metal)
 * @param {string[]} [o.shutter]  ramp of the roller blind (default dull green)
 * @param {string[]} [o.curtain]  ramp of unlit curtains (default: seeded)
 * @param {boolean} [o.deep]  lit rooms become a hole in the wall plus a room card behind it (default false)
 * @param {{R: string[], t?: number, key?: boolean}} [o.surround]  proud surround on LV.frame, t px wide (default 2)
 * @param {{R: string[], over?: number, t?: number}} [o.sill]  sill on LV.sill, `over` px wider each side (default 2), t px tall (default 3)
 * @param {boolean} [o.lights]  register a faint light for every lit window (default: only TV rooms flicker)
 * @returns {string} the state that was painted
 */
export function paintWindow(b, x, y, w, h, o = {}) {
  const s = b.s;
  const rnd = o.rnd || new Rng(1);
  const kind = o.kind || 'sash';
  const state = o.state || 'dark';
  const SR = o.sash || M.frame;
  const PR = o.shutter || M.paintGreen;
  const lit = isLit(state);
  const W = lit ? GLOWS[ROOM_GLOW[state]] : null;
  const deep = !!o.deep && !!DEEP_OK[state];
  const ft = kind === 'grid' || kind === 'french' || kind === 'arch' ? 2 : 1;
  const ix = x + ft;
  const iy = y + ft;
  const iw = w - ft * 2;
  const ih = h - ft * 2;

  if (deep) {
    s.rect(x, y, w, h, { erase: true });
    b.attach(roomCard(w, h, state, rnd.fork('room')), x - CARD.mx, y + h + CARD.mb, CARD.dz);
  } else if (lit) {
    s.rect(x, y, w, h, { c: G[0], h: LV.glass, g: GLOSS.glass, e: 0 });
    paintRoom(s, x, y, w, h, state, rnd.fork('room'));
  } else {
    paintUnlit(s, x, y, w, h, state === 'boarded' || state === 'shutter' ? 'dark' : state, rnd.fork('glass'), o);
  }

  // curtains, blinds and shades right behind the glass (level 1)
  if (state === 'warm' || state === 'silhouette' || state === 'amber' || state === 'magenta') {
    if (rnd.chance(0.8)) {
      const cw = rnd.int(3, Math.max(3, Math.min(7, w >> 2)));
      const mats = [dim(W[1], 0.55), dim(W[1], 0.8), dim(W[2], 0.8)].map((e, i) => ({ c: M.canvasCream[1 + i], e, h: LV.leaf, g: GLOSS.glass }));
      folds(s, ix, iy, cw, ih, mats, rnd);
      folds(s, ix + iw - cw, iy, cw, ih, mats, rnd);
    }
  } else if (state === 'sheer') {
    const mats = [dim(W[1], 0.5), dim(W[2], 0.48), dim(W[2], 0.6)].map((e, i) => ({ c: M.canvasCream[1 + i], e, h: LV.leaf, g: GLOSS.glass }));
    folds(s, x, y, w, h, mats, rnd);
    poolGlow(s, x + rnd.int(2, Math.max(2, w - 2)), y + h * rnd.range(0.3, 0.6), w * 0.45, h * 0.45, W[2], 0.5, [x, y, w, h]);     // the lamp behind the sheer
    if (rnd.chance(0.4)) s.clipped(x, y, w, h, () => bust(s, x + rnd.int(7, Math.max(7, w - 7)), y + h, { e: dim(W[0], 0.9), atop: true }));
    s.rect(x, y, w, 3, { e: dim(W[1], 0.7), atop: true });
  } else if (state === 'blind') {
    const open = rnd.chance(0.5) ? rnd.int(4, Math.max(4, h >> 2)) : 0;
    const gapM = { c: PAL.paper[2], e: dim(W[2], 0.55), h: LV.leaf, g: GLOSS.glass };
    const slatM = { c: M.paintCream[2], e: dim(W[0], 0.7), h: LV.leaf, g: GLOSS.paint };
    for (let j = 0; j < h - open; j++) s.hline(x, y + j, w, j & 1 ? gapM : slatM);
    if (rnd.chance(0.6)) { const by = y + rnd.int(4, Math.max(4, h - open - 6)); const bx = x + rnd.int(2, Math.max(2, w - 9)); s.rect(bx, by, 6, 2, gapM); }
    s.vline(x + w - 3, y, h - open + 2, { c: M.paintCream[0], e: 0 });
    poolGlow(s, x + rnd.int(2, Math.max(2, w - 2)), y + h * 0.4, w * 0.5, h * 0.5, W[2], 0.42, [x, y, w, h]);
  } else if (state === 'shade') {
    const cover = Math.round(h * rnd.range(0.4, 0.7));
    s.rect(x, y, w, cover, { c: M.canvasCream[2], e: dim(W[1], 0.55), h: LV.leaf, g: GLOSS.cloth });
    s.hline(x, y + cover - 1, w, { c: M.canvasCream[0], e: dim(W[0], 0.8) }).px(x + (w >> 1), y + cover, { c: M.canvasCream[0], e: 0, h: LV.leaf });
  } else if (state === 'litshutter') {
    s.rect(x, y, w, h, { c: G[0], h: LV.glass, e: 0 });
  }

  sash(s, x, y, w, h, kind, SR);

  // in front of the sash: roller blinds and boards (level 3)
  if (state === 'shutter' || state === 'litshutter') persiana(s, ix, iy, iw, ih, PR, rnd, state === 'litshutter' ? W : null);
  else if (state === 'halfshutter') persiana(s, ix, iy, iw, Math.round(ih * rnd.range(0.35, 0.75)), PR, rnd, null);
  else if (state === 'boarded') {
    const WD = M.wood;
    if (rnd.chance(0.4)) {
      s.rect(ix, iy, iw, ih, { c: M.woodPale[2], h: LV.grille, g: GLOSS.wood, e: 0 });
      s.noise(ix, iy, iw, ih, [M.woodPale[1], M.woodPale[2], M.woodPale[2], M.woodPale[3]], { sx: 14, sy: 2, seed: rnd.int(1, 999) });
      if (iw >= 20) s.text(rnd.pick([toGlyphs('CERRADO'), toGlyphs('NO PASAR'), toGlyphs('PELIGRO')]).slice(0, Math.floor(iw / 4)), ix + (iw >> 1), iy + (ih >> 1) - 2, { font: FONT_TINY, mat: PAL.iron[1], align: 'center' });
      for (const [px, py] of [[ix + 1, iy + 1], [ix + iw - 2, iy + 1], [ix + 1, iy + ih - 2], [ix + iw - 2, iy + ih - 2]]) s.px(px, py, M.metalPale[4]);
    } else {
      let yy = iy + rnd.int(0, 2);
      while (yy < iy + ih - 4) {
        const bh = rnd.int(6, 9);
        const hh = Math.min(bh, iy + ih - yy);
        s.rect(ix, yy, iw, hh, { c: WD[2 + (rnd.chance(0.3) ? 1 : 0)], h: LV.grille, g: GLOSS.wood, e: 0 });
        s.noise(ix, yy, iw, hh, [WD[1], WD[2], WD[2], WD[3]], { sx: 12, sy: 1.5, seed: rnd.int(1, 999) });
        s.hline(ix, yy, iw, WD[3]).hline(ix, yy + hh - 1, iw, WD[1]).px(ix + 1, yy + 2, M.metalPale[4]).px(ix + iw - 2, yy + 2, M.metalPale[4]);
        yy += bh + rnd.int(1, 3);
      }
    }
    if (iw >= 18 && rnd.chance(0.4)) poster(s, ix + rnd.int(1, iw - 14), iy + rnd.int(2, Math.max(2, ih - 18)), 12, 15, rnd);
  }

  if (kind === 'arch') {
    const AR = (o.surround && o.surround.R) || M.stone;
    const ry = Math.min(h * 0.4, w / 2);
    const cxf = x + w / 2;
    const am = { c: AR[2], h: LV.frame, g: GLOSS.stone, e: 0 };
    const rim = { c: AR[3], h: LV.frame, g: GLOSS.stone, e: 0 };
    s.fill(x, y, w, Math.ceil(ry), (px, py) => {
      const dx = (px + 0.5 - cxf) / (w / 2);
      const dy = (y + ry - (py + 0.5)) / ry;
      const d = dx * dx + dy * dy;
      return d > 1.16 ? am : d > 1 ? rim : null;
    });
  }
  if (o.surround) {
    const t = o.surround.t || 2;
    const R = o.surround.R;
    s.rect(x - t, y - t, w + 2 * t, t, { c: R[3], h: LV.frame, g: GLOSS.stone });
    s.rect(x - t, y, t, h, { c: R[3], h: LV.frame, g: GLOSS.stone }).rect(x + w, y, t, h, { c: R[2], h: LV.frame, g: GLOSS.stone });
    if (!o.sill) s.rect(x - t, y + h, w + 2 * t, t, { c: R[2], h: LV.frame, g: GLOSS.stone });
    if (o.surround.key) s.poly([x + (w >> 1) - 3, y - t - 2, x + (w >> 1) + 3, y - t - 2, x + (w >> 1) + 2, y + 1, x + (w >> 1) - 2, y + 1], { c: R[4], h: LV.pilaster, g: GLOSS.stone });
  }
  if (o.sill) {
    const over = (o.sill.over === undefined ? 2 : o.sill.over) + (o.surround ? o.surround.t || 2 : 0);
    const t = o.sill.t || 3;
    const R = o.sill.R;
    s.rect(x - over, y + h, w + 2 * over, t, { c: R[3], h: LV.sill, g: GLOSS.stone }).hline(x - over, y + h + t - 1, w + 2 * over, R[1]);
    // damp runs from under the ends of the sill: irregular, faint
    for (const sx of [x - over + 1, x + w + over - 2]) {
      if (rnd.chance(0.55)) s.stain(sx, y + h + t, rnd.int(5, 18), { width: rnd.pick([1, 2, 2, 3]), seed: rnd.int(1, 9999), fade: 0.7, mat: { sh: -0.45, atop: true } });
    }
  }
  // the light of the room on the wall round the window
  if (lit && o.spill !== false) windowSpill(s, x - ft, y - ft, w + 2 * ft, h + 2 * ft, W[2], { k: state === 'litshutter' ? 0.14 : 0.26 });
  if (state === 'tv') b.light(x + w / 2, y + h / 2, { color: LIGHT.tv, intensity: 0.5, radius: 46, dz: -8, flicker: 'tv', tag: 'window' });
  else if (lit && o.lights) b.light(x + w / 2, y + h / 2, { color: LIGHT[ROOM_GLOW[state]], intensity: 0.4, radius: 42, dz: -8, tag: 'window' });
  return state;
}

/**
 * A round porthole window: glass disc on level 0 inside a ring on LV.frame.
 * @param {Slab} b @param {number} cx @param {number} cy @param {number} r  radius of the glass
 * @param {{R?: string[], glow?: string|null, rnd?: Rng}} [o]  R: ring ramp; glow: GLOWS name of the light inside (null = dark)
 */
export function paintPorthole(b, cx, cy, r, o = {}) {
  const s = b.s;
  const R = o.R || M.metalPale;
  s.circle(cx, cy, r + 2, { c: R[2], h: LV.frame, g: GLOSS.metal, e: 0 });
  if (o.glow) {
    const W = GLOWS[o.glow];
    s.circle(cx, cy, r, glow(W[1], 0.8, LV.glass)).circle(cx - 1, cy - 1, Math.max(1, r - 3), glow(W[2], 0.8, LV.glass));
  } else {
    s.circle(cx, cy, r, { c: G[0], h: LV.glass, g: GLOSS.glass, e: 0 });
    s.arc(cx, cy, r - 2, r - 2, 190, 260, G[2]);
  }
  s.hline(cx - r, cy, 2 * r + 1, { c: R[1], h: LV.sash, e: 0 }).vline(cx, cy - r, 2 * r + 1, { c: R[1], h: LV.sash, e: 0 });
  for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) s.px(cx + dx * (r + 1), cy + dy * (r + 1), R[4]);
  return b;
}

/**
 * Paint a door. (x, y, w, h) is the OPENING, which reaches the ground at y + h. Leaf on LV.leaf (1) with a
 * 1 px shadow gap around it, hardware on LV.sash, optional proud frame on LV.frame.
 * @param {Slab} b @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {Object} [o]
 * @param {'steel'|'wood'|'glass'|'service'} [o.kind]  default 'steel'
 * @param {Rng} [o.rnd]
 * @param {string[]} [o.R]      ramp of the leaf (default: seeded paint)
 * @param {{R: string[], t?: number}} [o.frame]  proud frame (left, right, top), t px wide (default 2)
 * @param {string|null} [o.glow]  GLOWS name of the light behind the glazing ('glass' doors and the little window of
 *        'steel' doors); null = dark
 * @param {boolean} [o.hole]    'glass' doors: leave the glazing as a real hole (a room card sits behind it)
 * @param {boolean} [o.step]    stone threshold (default true)
 */
export function paintDoor(b, x, y, w, h, o = {}) {
  const s = b.s;
  const rnd = o.rnd || new Rng(1);
  const kind = o.kind || 'steel';
  const D = o.R || rnd.pick([M.paintGreen, M.paintBlue, M.paintRed, M.metal, M.paintTeal, M.paintBlack]);
  const W = o.glow ? GLOWS[o.glow] : null;
  const leaf = { c: D[2], h: LV.leaf, g: GLOSS.paint, e: 0 };
  s.rect(x, y, w, h, { c: PAL.iron[0], h: LV.glass, g: 0.1, e: 0 });
  const lx = x + 1;
  const ly = y + 1;
  const lw = w - 2;
  const lh = h - 1;
  if (kind === 'wood') {
    const WD = o.R || M.wood;
    s.rect(lx, ly, lw, lh, { c: WD[2], h: LV.leaf, g: GLOSS.wood, e: 0 });
    s.noise(lx, ly, lw, lh, [WD[1], WD[2], WD[2], WD[2], WD[3]], { sx: 2.2, sy: 24, seed: rnd.int(1, 999) });
    const half = lw >> 1;
    s.vline(lx + half, ly, lh, WD[0]).vline(lx + half - 1, ly, lh, WD[3]);
    for (const px of [lx + 3, lx + half + 3]) {
      const pw = half - 6;
      const rows = [[ly + 4, Math.round(lh * 0.24)], [ly + 8 + Math.round(lh * 0.24), Math.round(lh * 0.34)], [ly + 12 + Math.round(lh * 0.58), lh - 16 - Math.round(lh * 0.58)]];
      rows.forEach(([py, ph], i) => {
        s.frame(px, py, pw, ph, WD[0]).hline(px + 1, py + ph - 1, pw - 1, WD[3]).vline(px + pw - 1, py + 1, ph - 1, WD[3]);
        s.rect(px + 2, py + 2, pw - 4, ph - 4, WD[2]).hline(px + 2, py + 2, pw - 4, WD[4]).vline(px + 2, py + 2, ph - 4, WD[3]);
        if (i === 1 && pw >= 8) { const cx = px + (pw >> 1); const cy = py + (ph >> 1); s.poly([cx, cy - 5, cx + 2, cy, cx, cy + 5, cx - 2, cy], WD[3]).line(cx, cy + 5, cx + 2, cy, WD[0]); }
      });
    }
    const BR = M.brass;
    for (const sy of [ly + 2, ly + 6 + Math.round(lh * 0.24), ly + 10 + Math.round(lh * 0.58), ly + lh - 3]) for (let sx = lx + 2; sx < lx + lw - 1; sx += 5) s.px(sx, sy, BR[3]);
    s.oval(lx + half + 2, ly + Math.round(lh * 0.45), 4, 5, { c: BR[2], h: LV.sash, g: GLOSS.metal }, true).px(lx + half + 3, ly + Math.round(lh * 0.45), { c: BR[4], h: LV.sash });
    s.rect(lx + half - 4, ly + Math.round(lh * 0.52), 2, 5, { c: PAL.iron[2], h: LV.sash, g: GLOSS.iron }).px(lx + half - 4, ly + Math.round(lh * 0.52), PAL.iron[4]);
    s.noise(lx, ly + lh - 10, lw, 10, [null, null, { sh: -0.6, atop: true }, { sh: -1, atop: true }], { scale: 5, seed: rnd.int(1, 999) });
  } else if (kind === 'glass') {
    const AL = o.R || M.metalPale;
    const fm = { c: AL[2], h: LV.sash, g: GLOSS.metal, e: 0 };
    if (o.hole) s.rect(lx, ly, lw, lh, { erase: true });
    else if (W) { s.rect(lx, ly, lw, lh, glow(W[1], 0.75, LV.glass)); s.rect(lx, ly, lw, Math.round(lh * 0.25), glow(W[2], 0.8, LV.glass)); } else darkGlass(s, lx, ly, lw, lh, rnd);
    s.frame(lx, ly, lw, lh, fm, 2);
    s.rect(lx, ly + lh - 9, lw, 9, { c: AL[1], h: LV.sash, g: GLOSS.metal, e: 0 }).hline(lx, ly + lh - 9, lw, AL[3]);
    s.rect(lx + 3, ly + Math.round(lh * 0.5), lw - 6, 2, { c: AL[4], h: LV.grille, g: GLOSS.metal, e: 0 }).hline(lx + 3, ly + Math.round(lh * 0.5) + 1, lw - 6, AL[1]);
    s.rect(lx + 4, ly + 8, 9, 7, { c: M.paper[3], h: LV.grille, e: 0 }).text(rnd.pick(['24H', toGlyphs('SI'), toGlyphs('VEN')]), lx + 5, ly + 9, { font: FONT_TINY, mat: PAL.iron[1] });
  } else if (kind === 'service') {
    s.rect(lx, ly, lw, lh, leaf);
    s.rect(lx + 3, ly + 4, lw - 6, Math.round(lh * 0.22), { c: D[0] });
    for (let yy = ly + 4; yy < ly + 4 + Math.round(lh * 0.22); yy += 2) s.hline(lx + 3, yy, lw - 6, D[3]);
    const ty = ly + Math.round(lh * 0.42);
    s.tri(lx + (lw >> 1), ty, lx + (lw >> 1) - 4, ty + 7, lx + (lw >> 1) + 4, ty + 7, PAL.plasticYellow[2]).vline(lx + (lw >> 1), ty + 2, 3, PAL.iron[0]).px(lx + (lw >> 1), ty + 6, PAL.iron[0]);
    s.rect(lx + lw - 5, ly + Math.round(lh * 0.55), 3, 4, { c: M.brass[2], h: LV.sash, g: GLOSS.metal }).px(lx + lw - 4, ly + Math.round(lh * 0.55) + 2, M.brass[0]);
    s.noise(lx, ly, lw, lh, [null, null, null, { sh: -0.6, atop: true }], { scale: 9, seed: rnd.int(1, 999) });
    s.stain(lx + rnd.int(3, lw - 3), ly + 4 + Math.round(lh * 0.22), rnd.int(10, 22), { width: 2, seed: rnd.int(1, 999), mat: { c: PAL.rust[1], a: 0.45, atop: true } });
  } else {
    s.rect(lx, ly, lw, lh, leaf);
    // two pressed panels, painted (lines only)
    const p1 = Math.round(lh * 0.36);
    for (const [py, ph] of [[ly + 17, p1 - 14], [ly + p1 + 8, lh - p1 - 20]]) {
      if (ph < 6) continue;
      s.frame(lx + 4, py, lw - 8, ph, D[1]).hline(lx + 5, py + ph - 1, lw - 9, D[3]).vline(lx + lw - 5, py + 1, ph - 1, D[3]);
    }
    // wired-glass window
    const gw = Math.min(12, lw - 12);
    const gx = lx + ((lw - gw) >> 1);
    s.rect(gx - 1, ly + 3, gw + 2, 13, { c: D[1], h: LV.leaf });
    if (W) s.rect(gx, ly + 4, gw, 11, glow(W[1], 0.6, LV.glass)); else s.rect(gx, ly + 4, gw, 11, { c: G[0], h: LV.glass, g: GLOSS.glass });
    for (let i = 2; i < gw; i += 3) s.vline(gx + i, ly + 4, 11, { sh: -1.2, atop: true });
    for (let j = 2; j < 11; j += 3) s.hline(gx, ly + 4 + j, gw, { sh: -1.2, atop: true });
    // kick plate, handle, hinges
    s.rect(lx + 1, ly + lh - 9, lw - 2, 8, { c: M.metalPale[1], h: LV.leaf, g: GLOSS.metal });
    s.hline(lx + 1, ly + lh - 9, lw - 2, M.metalPale[3]).hline(lx + 3, ly + lh - 5, lw - 9, M.metalPale[2]).hline(lx + 6, ly + lh - 3, lw - 14, M.metalPale[0]);
    s.rect(lx + lw - 6, ly + Math.round(lh * 0.5), 3, 7, { c: M.metalPale[2], h: LV.sash, g: GLOSS.metal }).rect(lx + lw - 9, ly + Math.round(lh * 0.5) + 1, 5, 1, { c: M.metalPale[4], h: LV.sash, g: GLOSS.metal });
    s.px(lx + lw - 5, ly + Math.round(lh * 0.5) + 4, PAL.iron[0]);
    for (const t of [0.12, 0.5, 0.88]) s.rect(lx, ly + Math.round(lh * t), 1, 3, { c: D[4], h: LV.sash });
    s.noise(lx, ly, lw, lh, [null, null, null, { sh: -0.6, atop: true }], { scale: 10, seed: rnd.int(1, 999) });
  }
  if (o.frame) {
    const t = o.frame.t || 2;
    const R = o.frame.R;
    s.rect(x - t, y - t, w + 2 * t, t, { c: R[3], h: LV.frame, g: GLOSS.stone });
    s.rect(x - t, y, t, h, { c: R[3], h: LV.frame, g: GLOSS.stone }).rect(x + w, y, t, h, { c: R[2], h: LV.frame, g: GLOSS.stone });
  }
  if (o.step !== false) s.rect(x - 1, y + h - 2, w + 2, 2, { c: M.stone[3], h: LV.band, g: GLOSS.stone, e: 0 }).hline(x - 1, y + h - 1, w + 2, M.stone[1]);
  return b;
}

/**
 * A roll-down steel shutter in an opening that reaches the ground: housing box on LV.band, guides on the
 * wall level, the curtain of slats on LV.grille (painted ribs, one flat level).
 * @param {Slab} b @param {number} x @param {number} y @param {number} w @param {number} h
 * @param {Object} [o]
 * @param {string[]} [o.R]     ramp (default galvanised metal)
 * @param {Rng} [o.rnd]
 * @param {number} [o.open]    0 = closed .. 1 = fully rolled up (the opening below is left as the caller painted it)
 * @param {boolean} [o.keep]   do not fill the opening first (the caller painted an interior or cut a hole)
 * @param {boolean} [o.tag]    spray a graffiti tag on it
 * @param {boolean} [o.posters] paste posters
 * @param {string|null} [o.leak]  GLOWS name: a line of light under the closed shutter
 */
export function paintShutter(b, x, y, w, h, o = {}) {
  const s = b.s;
  const rnd = o.rnd || new Rng(1);
  const R = o.R || M.metal;
  const open = o.open || 0;
  if (!o.keep) s.rect(x, y, w, h, { c: PAL.iron[0], h: LV.glass, g: 0.1, e: 0 });
  const y0 = y + 6;
  const cover = Math.max(4, Math.round((h - 6) * (1 - open)));
  const rib = [R[3], R[2], R[1]];
  for (let j = 0; j < cover; j++) s.hline(x + 2, y0 + j, w - 4, { c: rib[j % 3], h: LV.grille, g: GLOSS.metal, e: 0 });
  s.noise(x + 2, y0, w - 4, cover, [null, null, null, { sh: -0.5, atop: true }, { sh: -0.9, atop: true }], { scale: 16, seed: rnd.int(1, 999) });
  for (let i = 0; i < 2; i++) if (cover > 12) s.rect(x + 2, y0 + rnd.int(1, Math.floor((cover - 6) / 3)) * 3, w - 4, 3, { sh: 0.5, atop: true });
  const by = y0 + cover - 3;
  s.rect(x + 2, by, w - 4, 3, { c: R[1], h: LV.grille, g: GLOSS.metal, e: 0 }).hline(x + 2, by, w - 4, R[4]).hline(x + 2, by + 2, w - 4, R[0]);
  s.rect(x + (w >> 1) - 3, by + 1, 6, 1, R[4]).rect(x + (w >> 1) - 1, by - 2, 2, 2, { c: M.brass[3], h: LV.grille, g: GLOSS.metal });
  if (!open) s.speckle(x + 2, by - 8, w - 4, 8, { c: PAL.rust[1], atop: true }, { density: 0.04, size: 2, seed: rnd.int(1, 999) });
  s.rect(x, y0, 2, h - 6, { c: R[1], h: LV.wall, g: GLOSS.metal, e: 0 }).rect(x + w - 2, y0, 2, h - 6, { c: R[1], h: LV.wall, g: GLOSS.metal, e: 0 });
  s.vline(x, y0, h - 6, R[3]).vline(x + w - 2, y0, h - 6, R[3]);
  s.rect(x - 1, y, w + 2, 6, { c: R[2], h: LV.band, g: GLOSS.metal, e: 0 }).hline(x - 1, y, w + 2, R[4]).hline(x - 1, y + 5, w + 2, R[0]);
  s.px(x + 1, y + 2, R[0]).px(x + w - 2, y + 2, R[0]);
  if (o.posters && cover > 30) {
    const n = rnd.int(1, 3);
    for (let i = 0; i < n; i++) poster(s, x + 4 + rnd.int(0, Math.max(0, w - 26)), y0 + cover - rnd.int(26, Math.max(26, Math.min(cover - 2, 44))), rnd.int(12, 18), rnd.int(15, 22), rnd);
  }
  if (o.leak && !open) s.hline(x + 2, y + h - 1, w - 4, glow(GLOWS[o.leak][2], 0.8, LV.glass));
  return b;
}
