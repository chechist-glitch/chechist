// AZAHAR - city kit, shopfronts: twelve kinds of ground-floor business, each a self-contained MODULE that a
// building embeds into its ground storey (or makeShop() returns alone).
//
// HOW A SHOPFRONT GETS ITS DEPTH (flat layers only):
//   - the glazing is a real HOLE in the wall slab; frames, mullions, grilles and lettering "on the glass" are
//     opaque texels on levels 1..3 inside that hole;
//   - the interior is a flat ROOM CARD behind the wall (POSITIVE dz = CARD_DZ), painted with its side walls on
//     the margins and its floor at the bottom, so it slides against the frame like a real room;
//   - counters, customers, machines stand on a second, mostly transparent MID CARD (dz = MID_DZ);
//   - the sign, the awning / canopy and things on the pavement are child slabs IN FRONT (negative dz).
// Draw order for an assembler: parts by descending dz, the wall slab itself at dz 0 (Slab.done() sorts the
// parts; parts with dz > 0 must be drawn BEFORE the parent).
// Interior emission is deliberately dim (the engine multiplies emission by 6): walls ~0.3..0.5 of a window
// tone, only lamps, screens and tubes are bright.

import { mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, FONT_SMALL } from '../font.js';
import { M, LV, LIGHT, GLOWS, DZ_FLUSH, DZ_CLEAR, Rng, Slab, glow, dim, edges, led, neonText, tube } from './core.js';
import { paintDoor, paintShutter } from './windows.js';
import { poster, graffiti, numberPlate, intercom } from './fixtures.js';
import { makeNeonSign, makeOpenNeon, makeLightbox, makeLedTicker, makePharmacyCross, makeSmallSign, makeArrowSign, makeBladeSign } from './signs.js';
import { makeAwning, makeCanopy } from './attachments.js';
import { makeInterior, INTERIOR_OF, INTERIOR_DZ } from './interiors.js';

/** The shop kinds. */
export const SHOP_TYPES = ['bar', 'food', 'pharmacy', 'repair', 'laundromat', 'pawn', 'noodle', 'hotel', 'arcade', 'grocer', 'locutorio', 'closed'];

/** dz of the room card / of the mid card behind a shopfront (world px, positive = behind the wall slab). */
export const CARD_DZ = 18;
export const MID_DZ = 7;

const FASCIA = 24;     // rows above the opening (the sign zone)
const RISER = 13;      // height of the stall riser under a shop window
const PIER = 7;        // wall left standing at both ends of the bay
const MX = 14;         // card margins: sides, top, bottom
const MT = 4;
const MB = 6;
const K = 0.5;         // base emission of interior walls

const IR = PAL.iron;
const dark = (G, k = 0.25, h = 1) => ({ c: PAL.coat[0], e: dim(G[0], k), h, g: 0.1 });

// ---------------------------------------------------------------------------------------------------------
// Interior painters (on cards; coordinates are card px)
// ---------------------------------------------------------------------------------------------------------

/** Back wall, ceiling band, floor and the side walls on the margins. Returns the y of the floor line. */
function room(c, G, o = {}) {
  const s = c.s;
  const k = o.k || K;
  const fl = o.floor === undefined ? 14 : o.floor;
  s.rect(0, 0, c.w, c.h, glow(G[1], k, 0));
  s.rect(0, 0, c.w, 6, glow(G[2], k * 0.95, 0));
  const fy = c.h - fl;
  s.rect(0, fy, c.w, fl, glow(G[0], k * 1.3, 0));
  s.hline(0, fy, c.w, glow(G[0], k * 0.7, 0));
  if (o.tiles) for (let x = (o.tiles >> 1); x < c.w; x += o.tiles) s.line(x, fy + 1, x + (x - c.w / 2) * 0.35, c.h, glow(G[0], k * 0.8, 0));
  s.rect(0, 0, MX - 2, c.h, glow(G[0], k * 1.5, 0)).rect(c.w - MX + 2, 0, MX - 2, c.h, glow(G[0], k * 1.5, 0));
  return fy;
}

const BOTTLES = [PAL.winAmber[2], PAL.winGreen[2], PAL.neonRed[1], PAL.winCool[3], PAL.winAmber[3], PAL.winGreen[1], PAL.neonViolet[1], PAL.winWarm[3]];
const BOXES = [PAL.neonWhite[1], PAL.winCool[2], PAL.winGreen[2], PAL.neonRed[1], PAL.winWarm[2], PAL.neonWhite[2], PAL.winMagenta[2], PAL.winAmber[2]];

/** A shelf board at row y with things standing on it. kind: 'bottles' | 'boxes' | 'jars' | 'tins' | 'mixed'. */
function shelf(s, x, y, w, kind, rnd, G, k = 0.7) {
  s.rect(x, y, w, 2, { c: IR[1], e: dim(G[0], 0.45), h: 0, g: 0.2 });
  let px = x + 1;
  while (px < x + w - 2) {
    const what = kind === 'mixed' ? rnd.pick(['bottles', 'boxes', 'jars', 'tins']) : kind;
    if (rnd.chance(0.12)) { px += rnd.int(2, 5); continue; }
    if (what === 'bottles') {
      const bh = rnd.int(5, 9);
      const col = rnd.pick(BOTTLES);
      s.rect(px, y - bh + 2, 2, bh - 2, glow(col, k, 0)).px(px, y - bh, glow(col, k * 0.8, 0)).px(px, y - bh + 1, glow(col, k * 0.8, 0));
      px += rnd.chance(0.3) ? 4 : 3;
    } else if (what === 'boxes') {
      const bw = rnd.int(3, 6);
      const bh = rnd.int(4, 8);
      const col = rnd.pick(BOXES);
      s.rect(px, y - bh, bw, bh, glow(col, k * 0.75, 0));
      if (bw > 3) s.hline(px + 1, y - bh + 2, bw - 2, glow(col, k * 0.45, 0));
      px += bw + 1;
    } else if (what === 'jars') {
      const col = rnd.pick(BOTTLES);
      s.rect(px, y - 5, 3, 5, glow(col, k * 0.8, 0)).hline(px, y - 6, 3, { c: IR[2], e: dim(G[0], 0.5), h: 0 });
      px += 4;
    } else {
      const n = rnd.int(1, 3);
      const col = rnd.pick(BOXES);
      for (let i = 0; i < n; i++) s.rect(px, y - 3 - i * 3, 3, 2, glow(col, k * 0.7, 0));
      px += 4;
    }
  }
}

/** Standing person as a silhouette, feet at yb; `coat` (optional Mat) dresses the torso (apron, white coat). */
function person(s, cx, yb, hgt, m, coat) {
  s.oval(cx - 3, yb - hgt, 7, 8, m);
  s.roundRect(cx - 6, yb - hgt + 8, 13, Math.round(hgt * 0.42), 3, m);
  s.rect(cx - 5, yb - hgt + 8 + Math.round(hgt * 0.4), 11, hgt - 8 - Math.round(hgt * 0.4), m);
  if (coat) {
    s.rect(cx - 4, yb - hgt + 11, 9, hgt - 12, coat);
    s.tri(cx - 1, yb - hgt + 11, cx + 1, yb - hgt + 11, cx, yb - hgt + 16, m);
  }
}

/** Head and shoulders seen from behind / in front, bottom row at yb. */
function bust(s, cx, yb, m) {
  s.roundRect(cx - 6, yb - 9, 13, 10, 3, m).oval(cx - 3, yb - 16, 7, 8, m);
}

/** A bar stool, seat top at y, feet at yb. */
function stool(s, cx, y, yb, m) {
  s.rect(cx - 4, y, 9, 2, m).vline(cx, y + 2, yb - y - 2, m).hline(cx - 3, yb - 1, 7, m).hline(cx - 2, y + Math.round((yb - y) * 0.6), 5, m);
}

/** A hanging lamp: cord from the top to y, shade, glowing mouth. */
function pendant(s, cx, y, G, o = {}) {
  s.vline(cx, 0, y, { c: IR[0], e: dim(G[0], 0.3), h: 0 });
  if (o.ball) {
    const C = o.color || G[2];
    s.circle(cx, y + 3, 3, { c: mix(C, PAL.paper[2], 0.4), e: dim(C, 0.95), h: 1, g: GLOSS.glass }).px(cx - 1, y + 2, { c: PAL.paper[3], e: G[3], h: 1 });
    s.hline(cx - 1, y, 3, { c: IR[1], e: 0, h: 1 }).hline(cx - 1, y + 7, 3, { c: IR[1], e: 0, h: 1 });
  } else {
    s.poly([cx - 1, y, cx + 1, y, cx + 4, y + 4, cx - 4, y + 4], { c: IR[1], e: dim(G[0], 0.3), h: 1 });
    s.hline(cx - 3, y + 5, 7, { c: PAL.paper[3], e: G[3], h: 1, g: GLOSS.glass });
  }
}

/** A lit screen in a dark casing. */
function screen(s, x, y, w, h, color, rnd, o = {}) {
  const C = GLOWS[color] || GLOWS.tv;
  s.rect(x, y, w, h, { c: IR[1], e: 0, h: o.h || 0, g: GLOSS.plastic });
  if (o.off) { s.rect(x + 1, y + 1, w - 2, h - 2, { c: PAL.glass[0], e: 0, g: GLOSS.glass }); return; }
  s.rect(x + 1, y + 1, w - 2, h - 2, { c: mix(C[2], PAL.glass[0], 0.5), e: dim(C[2], 0.85), g: GLOSS.glass });
  const v = rnd.int(0, 3);
  if (v === 0) for (let j = 2; j < h - 2; j += 2) s.hline(x + 2, y + j, rnd.int(1, Math.max(1, w - 4)), { e: C[3], atop: true });
  else if (v === 1) s.rect(x + 1, y + 1 + Math.round((h - 2) * 0.55), w - 2, Math.round((h - 2) * 0.45), { e: dim(C[1], 0.9), atop: true });
  else if (v === 2) { s.px(x + rnd.int(2, w - 3), y + rnd.int(2, h - 3), { e: C[3], atop: true }); s.px(x + rnd.int(2, w - 3), y + rnd.int(2, h - 3), { e: PAL.neonRed[2], atop: true }); }
  else s.rect(x + 2, y + 2, Math.max(1, (w - 4) >> 1), h - 4, { e: C[3], atop: true });
}

/** A counter seen from the front: dark panelled front, lighter top edge. */
function counter(s, x, y, w, h, R, G) {
  s.rect(x, y, w, h, { c: R[1], e: dim(G[0], 0.32), h: 1, g: GLOSS.wood });
  s.rect(x, y, w, 2, { c: R[3], e: dim(G[1], 0.6), h: 1, g: GLOSS.wood });
  for (let px = x + 5; px < x + w - 3; px += 9) s.vline(px, y + 4, h - 5, { c: R[0], e: dim(G[0], 0.2), h: 1 });
  s.hline(x, y + h - 3, w, { c: M.brass[2], e: dim(G[1], 0.5), h: 1, g: GLOSS.metal });
}

/** A backlit menu / price board: a lit panel with rows of tiny text and price dots. */
function menuBoard(s, x, y, w, h, G, rnd, k = 0.75) {
  s.rect(x, y, w, h, glow(G[2], k, 0));
  s.frame(x, y, w, h, { c: IR[1], e: 0 });
  for (let j = 3; j < h - 2; j += 3) {
    s.hline(x + 2, y + j, rnd.int(Math.round(w * 0.3), Math.round(w * 0.6)), { e: dim(G[0], 0.6), c: IR[1] });
    s.hline(x + w - 5, y + j, 3, { e: dim(PAL.neonRed[1], 0.8), c: PAL.neonRedOff[0] });
  }
}

/** A front-loading washing machine (17 x 19): the door is a ring with a dark or tumbling drum. */
function washer(s, x, y, rnd, G, dryer) {
  const W = M.paintWhite;
  s.rect(x, y, 17, 19, { c: W[2], e: dim(G[1], 0.42), h: 0, g: GLOSS.paint });
  s.hline(x, y, 17, { c: W[3], e: dim(G[2], 0.5) }).vline(x + 16, y, 19, { c: W[1], e: dim(G[0], 0.6) });
  s.rect(x + 2, y + 2, 6, 2, { c: IR[1], e: 0 });
  const run = rnd.chance(0.4);
  led(s, x + 13, y + 2, run ? 'green' : 'red');
  if (run) s.px(x + 3, y + 3, { e: PAL.neonCyan[2], c: PAL.neonCyanOff[0] });
  const cy = y + (dryer ? 11 : 12);
  s.circle(x + 8, cy, 6, { c: M.metalPale[3], e: dim(G[1], 0.5), h: 1, g: GLOSS.metal });
  s.circle(x + 8, cy, 4, { c: PAL.glass[0], e: dim(G[0], 0.25), h: 0, g: GLOSS.glass });
  if (run) {
    const C = rnd.pick([PAL.winCool[2], PAL.winMagenta[2], PAL.winWarm[2], PAL.neonWhite[1]]);
    s.arc(x + 8, cy, 3, 3, rnd.int(0, 180), rnd.int(200, 330), { c: mix(C, IR[0], 0.4), e: dim(C, 0.7) }, 2);
  } else s.px(x + 6, cy - 2, { c: PAL.glass[3], e: dim(G[1], 0.5) });
}

/** An arcade cabinet (21 x 60), feet at yb: lit marquee, screen, control panel with buttons, coin door. */
function cabinet(s, x, yb, rnd) {
  const col = rnd.pick(['magenta', 'cyan', 'amber', 'green', 'violet', 'red']);
  const C = GLOWS[col];
  const P = rnd.pick([M.paintBlack, M.paintBlue, M.paintRed, M.paintTeal]);
  const body = { c: P[1], e: dim(C[0], 0.3), h: 0, g: GLOSS.plastic };
  s.rect(x, yb - 60, 21, 60, body);
  s.vline(x, yb - 60, 60, { c: P[3], e: dim(C[1], 0.35) }).vline(x + 20, yb - 60, 60, { c: P[0], e: 0 });
  // marquee
  s.rect(x + 1, yb - 59, 19, 8, { c: mix(C[2], IR[0], 0.4), e: dim(C[C.length - 2], 0.85), g: GLOSS.glass });
  s.rect(x + 4, yb - 57, 13, 1, { e: C[C.length - 1], c: PAL.paper[3] }).rect(x + 6, yb - 54, 9, 1, { e: C[C.length - 1], c: PAL.paper[3] });
  // hood, screen
  s.rect(x + 1, yb - 50, 19, 2, { c: IR[0], e: 0 });
  screen(s, x + 2, yb - 48, 17, 15, rnd.pick(['tv', 'magenta', 'green', 'amber', 'cyan']), rnd);
  // control panel sticks out one level
  s.rect(x - 1, yb - 31, 23, 6, { c: P[2], e: dim(C[0], 0.45), h: 1, g: GLOSS.plastic }).hline(x - 1, yb - 31, 23, { c: P[4], e: dim(C[1], 0.5), h: 1 });
  s.rect(x + 3, yb - 31, 1, 3, { c: IR[0], e: 0, h: 1 }).px(x + 3, yb - 32, { c: PAL.neonRedOff[1], e: PAL.neonRed[2], h: 1 });
  for (const [bx, cn] of [[9, 'amber'], [12, 'cyan'], [15, 'red'], [18, 'green']]) s.px(x + bx, yb - 29, { c: PAL.paper[2], e: GLOWS[cn][2], h: 1 });
  // coin door
  s.rect(x + 6, yb - 20, 9, 11, { c: IR[1], e: 0 }).rect(x + 8, yb - 18, 2, 3, { c: IR[0], e: dim(PAL.neonAmber[1], 0.9) }).rect(x + 11, yb - 18, 2, 3, { c: IR[0], e: dim(PAL.neonAmber[1], 0.9) });
  s.hline(x + 1, yb - 4, 19, { c: P[0], e: 0 });
}

// ---------------------------------------------------------------------------------------------------------
// The shell: wall, fascia, opening, riser
// ---------------------------------------------------------------------------------------------------------

/**
 * @typedef {Object} ShopPlan
 * @property {number} ox  left of the opening @property {number} ow  its width
 * @property {number} oy  top of the opening (the lintel) @property {number} oh  its height (to the ground)
 * @property {{x: number, w: number}|null} door
 * @property {{x: number, w: number}[]} wins
 */

/** Where the door and the windows go. door: 'left' | 'right' | 'centre' | 'none'. */
function plan(w, h, door, doorW = 34) {
  const ox = PIER;
  const ow = w - 2 * PIER;
  const p = { ox, ow, oy: FASCIA, oh: h - FASCIA, door: null, wins: [] };
  if (door === 'left') { p.door = { x: ox, w: doorW }; p.wins.push({ x: ox + doorW + 4, w: ow - doorW - 4 }); }
  else if (door === 'right') { p.door = { x: ox + ow - doorW, w: doorW }; p.wins.push({ x: ox, w: ow - doorW - 4 }); }
  else if (door === 'centre') {
    const dx = ox + Math.round((ow - doorW) / 2);
    p.door = { x: dx, w: doorW };
    p.wins.push({ x: ox, w: dx - ox - 4 }, { x: dx + doorW + 4, w: ox + ow - dx - doorW - 4 });
  } else p.wins.push({ x: ox, w: ow });
  return p;
}

/** Stall riser under a window: tiles, panelled wood or a metal kick plate, with a projecting sill on top. */
function riser(s, x, w, h, T, style, rnd) {
  const y = h - RISER;
  if (style === 'tile') {
    const A = rnd.pick([M.tileTeal, M.tileOx, M.tileBlue, M.tileBlack, M.tileMustard]);
    s.rect(x, y, w, RISER, { c: A[2], h: LV.grille, g: GLOSS.tile, e: 0 });
    for (let j = 0; j < RISER; j += 4) for (let i = (j / 4) & 1 ? 0 : 4; i < w; i += 8) s.rect(x + i, y + j, Math.min(4, w - i), 4, A[1]);
    for (let j = 3; j < RISER; j += 4) s.hline(x, y + j, w, A[0]);
    for (let i = 3; i < w; i += 4) s.vline(x + i, y, RISER, { sh: -0.7, atop: true });
  } else if (style === 'wood') {
    s.rect(x, y, w, RISER, { c: T[2], h: LV.grille, g: GLOSS.paint, e: 0 });
    const n = Math.max(1, Math.round(w / 22));
    for (let i = 0; i < n; i++) {
      const px = x + 2 + Math.round(((w - 4) * i) / n);
      const pw = Math.round((w - 4) / n) - 2;
      s.frame(px, y + 3, pw, RISER - 5, T[1]).hline(px + 1, y + RISER - 3, pw - 1, T[3]).vline(px + pw - 1, y + 4, RISER - 7, T[3]);
    }
  } else {
    const A = M.metal;
    s.rect(x, y, w, RISER, { c: A[1], h: LV.grille, g: GLOSS.metal, e: 0 });
    for (let j = 2; j < RISER - 1; j += 3) s.hline(x + 1, y + j, w - 2, A[2]);
    for (let i = 3; i < w - 2; i += 10) s.px(x + i, y + 1, A[4]).px(x + i, y + RISER - 2, A[0]);
  }
  s.noise(x, y + 5, w, RISER - 5, [null, null, null, { sh: -0.6, atop: true }, { sh: -1, atop: true }], { scale: 7, seed: rnd.int(1, 9999) });
  s.rect(x - 1, y - 2, w + 2, 2, { c: T[3], h: LV.band, g: GLOSS.paint, e: 0 }).hline(x - 1, y - 1, w + 2, T[1]);
}

/** Cut a glazed opening: hole, frame and mullions on LV.sash, optional transom bar, a little glare. */
function glaze(s, x, y, w, h, T, rnd, o = {}) {
  s.rect(x, y, w, h, { erase: true });
  const fm = { c: T[2], h: LV.sash, g: GLOSS.paint, e: 0 };
  s.frame(x, y, w, h, fm, 2);
  s.hline(x, y, w, T[1]).vline(x, y, h, T[3]);
  const n = o.panes === undefined ? Math.max(1, Math.round(w / 34)) : o.panes;
  for (let i = 1; i < n; i++) s.rect(x + Math.round((w * i) / n) - 1, y, 2, h, fm);
  if (o.transom) s.rect(x, y + o.transom, w, 2, fm);
  if (o.glare !== false) {
    const g = { c: PAL.glass[3], h: LV.leaf, g: GLOSS.glass, e: 0 };
    const gx = x + rnd.int(6, Math.max(6, w - 16));
    const gy = y + (o.transom || 0) + rnd.int(6, 12);
    s.line(gx + 6, gy, gx, gy + 6, g).line(gx + 10, gy + 1, gx + 5, gy + 6, g);
  }
}

/** Lettering painted on the glass (level 1, not emissive). */
function glassText(s, str, cx, y, col = M.canvasCream[4]) {
  s.text(str, cx, y, { font: FONT_TINY, mat: { c: col, h: LV.leaf, g: GLOSS.paint, e: 0 }, align: 'center' });
}

// ---------------------------------------------------------------------------------------------------------
// The twelve shops
// ---------------------------------------------------------------------------------------------------------

const TRIMS = () => [M.paintGreen, M.paintRed, M.paintBlue, M.paintBlack, M.wood, M.paintTeal, M.metal, M.paintCream];

/**
 * Build one shopfront as an (unfinished) Slab module of w x h texels: wall, fascia, opening, door, interior
 * cards, sign, awning, lights. Buildings embed it with Slab.embed(); makeShop() finishes it alone.
 * @param {string} type  one of SHOP_TYPES
 * @param {number} w  bay width px (70 .. 160; default 104) @param {number} h  storey height px (default 92)
 * @param {Rng} rnd
 * @param {{wall?: string[], trim?: string[], door?: 'left'|'right'|'centre'|'none', sign?: boolean, awning?: boolean,
 *          lit?: boolean, text?: string, interior?: boolean}} [o]  wall: ramp of the building; trim: ramp of the shopfront joinery;
 *          interior: false = keep the two painted cards even where a multiplane interior exists (interiors.js);
 *          lit: false = closed for the night (dark interior, sign off)
 * @returns {Slab}
 */
export function buildShop(type, w = 104, h = 92, rnd = new Rng(1), o = {}) {
  if (!SHOP_TYPES.includes(type)) throw new Error(`city: unknown shop type "${type}"`);
  const R = o.wall || M.conc;
  const T = o.trim || rnd.pick(TRIMS());
  const m = new Slab('tienda-' + type, w, h);
  const s = m.s;
  s.rect(0, 0, w, h, { c: R[2], h: LV.wall, g: GLOSS.plaster });
  const doorSide = o.door || (type === 'hotel' || type === 'arcade' ? 'centre' : type === 'closed' ? rnd.pick(['left', 'right']) : rnd.pick(['left', 'right']));
  const p = plan(w, h, w < 84 && doorSide === 'centre' ? 'left' : doorSide, type === 'hotel' ? 40 : 34);
  // fascia board and the trim around the opening
  s.rect(PIER - 2, 2, w - 2 * PIER + 4, FASCIA - 3, { c: T[1], h: LV.band, g: GLOSS.paint });
  s.hline(PIER - 2, 2, w - 2 * PIER + 4, T[3]).hline(PIER - 2, FASCIA - 2, w - 2 * PIER + 4, T[0]);
  s.rect(PIER - 3, FASCIA - 1, w - 2 * PIER + 6, 2, { c: T[3], h: LV.frame, g: GLOSS.paint }).hline(PIER - 3, FASCIA, w - 2 * PIER + 6, T[1]);
  s.rect(p.ox - 2, FASCIA + 1, 2, h - FASCIA - 1, { c: T[2], h: LV.band, g: GLOSS.paint }).rect(p.ox + p.ow, FASCIA + 1, 2, h - FASCIA - 1, { c: T[2], h: LV.band, g: GLOSS.paint });
  s.rect(p.ox, FASCIA + 1, p.ow, h - FASCIA - 1, { c: T[1], h: LV.grille, g: GLOSS.paint });
  const ctx = { m, s, w, h, p, R, T, rnd, o, lit: o.lit !== false };
  // the cards: both span the whole opening plus margins
  const cw = p.ow + 2 * MX;
  const ch = p.oh - 1 + MT + MB;
  ctx.card = new Slab('tienda-fondo', cw, ch);
  ctx.mid = new Slab('tienda-medio', cw, ch);
  ctx.cx = (x) => x - p.ox + MX;                  // module x -> card x
  ctx.floorY = ch - MB;                           // card row of the ground line
  ctx.sillY = ch - MB - RISER;                    // card row of the window sill
  SHOPS[type](ctx);
  // lit shops with a multiplane interior (interiors.js) get it instead of the two painted cards
  const ik = o.interior === false || !ctx.lit ? null : INTERIOR_OF[type];
  const inner = ik ? makeInterior(ik, rnd.fork('interior').int(1, 999999), { w: p.ow }) : null;
  if (inner) m.attach(inner, p.ox, h, INTERIOR_DZ);
  else {
    if (ctx.card.used !== false) m.attach(ctx.card.done(), p.ox - MX, h + MB, CARD_DZ);
    if (ctx.mid.used) m.attach(ctx.mid.done(), p.ox - MX, h + MB, MID_DZ);
  }
  return m;
}

/** Window bay of a shop: riser + glazing. Returns the window rectangle. */
function shopWindow(ctx, win, o = {}) {
  const { s, h, p, T, rnd } = ctx;
  const rh = o.riser === false ? 0 : RISER;
  if (rh) riser(s, win.x, win.w, h, T, o.riserStyle || rnd.pick(['tile', 'wood', 'metal']), rnd);
  const gy = p.oy + 1;
  const gh = h - rh - gy - (rh ? 2 : 0);
  glaze(s, win.x, gy, win.w, gh, T, rnd, o);
  return { x: win.x, y: gy, w: win.w, h: gh };
}

/**
 * An OPEN front instead of a glazed window: the bay is a hole down to the floor (the interior shows through, see
 * interiors.js), the roller shutter rolled up in its box under the lintel, a worn threshold. Returns the rectangle.
 */
function openFront(ctx, win) {
  const { m, s, h, p, rnd } = ctx;
  const gy = p.oy + 1;
  s.rect(win.x, gy, win.w, h - gy, { erase: true });
  paintShutter(m, win.x, gy, win.w, h - gy, { rnd: rnd.fork('open'), open: 0.9, keep: true });
  s.rect(win.x - 1, h - 2, win.w + 2, 2, { c: M.stone[2], h: LV.band, g: GLOSS.stone }).hline(win.x - 1, h - 1, win.w + 2, M.stone[0]);
  return { x: win.x, y: gy, w: win.w, h: h - gy };
}

/** The shop door (glass with a hole by default) with its threshold. */
function shopDoor(ctx, o = {}) {
  const { m, s, h, p, T, rnd } = ctx;
  if (!p.door) return null;
  const d = p.door;
  const y = p.oy + 1;
  const dh = h - y;
  if (o.kind === 'open') {
    s.rect(d.x, y, d.w, dh, { erase: true });
    s.rect(d.x, y, 2, dh, { c: T[2], h: LV.sash, g: GLOSS.paint }).rect(d.x + d.w - 2, y, 2, dh, { c: T[2], h: LV.sash, g: GLOSS.paint }).rect(d.x, y, d.w, 2, { c: T[2], h: LV.sash, g: GLOSS.paint });
  } else if (o.kind === 'double') {
    const AL = o.R || M.metalPale;
    const fm = { c: AL[2], h: LV.sash, g: GLOSS.metal, e: 0 };
    s.rect(d.x, y, d.w, dh, { erase: true });
    s.frame(d.x, y, d.w, dh, fm, 2).rect(d.x + (d.w >> 1) - 1, y, 2, dh, fm);
    s.rect(d.x, h - 8, d.w, 8, { c: AL[1], h: LV.sash, g: GLOSS.metal }).hline(d.x, h - 8, d.w, AL[3]);
    for (const hx of [d.x + (d.w >> 1) - 4, d.x + (d.w >> 1) + 2]) s.rect(hx, y + Math.round(dh * 0.4), 2, 12, { c: M.brass[3], h: LV.grille, g: GLOSS.metal }).px(hx, y + Math.round(dh * 0.4), M.brass[4]);
  } else {
    paintDoor(m, d.x, y, d.w, dh, { kind: o.kind || 'glass', hole: true, rnd: rnd.fork('door'), R: o.R, glow: o.glow || null, step: false });
  }
  s.rect(d.x - 1, h - 2, d.w + 2, 2, { c: M.stone[3], h: LV.band, g: GLOSS.stone }).hline(d.x - 1, h - 1, d.w + 2, M.stone[1]);
  return { x: d.x, y, w: d.w, h: dh };
}

/** Hang the main sign on the fascia; falls back to a narrower lightbox when the neon does not fit. */
function hangSign(ctx, make, alt) {
  const { m, w } = ctx;
  if (ctx.o.sign === false) return;
  let sign = make();
  if (sign.w > w - 4 && alt) sign = alt();
  if (sign.w > w + 10) return;
  m.attach(sign, Math.round(w / 2), FASCIA - 2 + Math.max(0, Math.round((sign.h - FASCIA) / 2)), DZ_FLUSH - 2);
}

/** The glow a lit shop throws onto the pavement. */
function shopLight(ctx, win, color, o = {}) {
  if (!ctx.lit) return;
  ctx.m.light(win.x + 6, win.y + win.h * 0.55, {
    type: 'tube', x2: win.x + win.w - 6, y2: win.y + win.h * 0.55, color: LIGHT[color] || LIGHT.warm,
    intensity: (o.intensity || 0.9) * 0.8, radius: o.radius || 104, dz: -14, flicker: o.flicker || null, tag: 'shop',
  });
}

const SHOPS = {
  // -------------------------------------------------------------------------------------------- BAR
  bar(ctx) {
    const { m, s, p, rnd, card, mid, T } = ctx;
    const G = GLOWS.amber;
    const fy = room(card, GLOWS.warm, { k: 0.42 });
    const c = card.s;
    // back bar: mirror, three shelves of bottles lit from below, the till, a TV in the corner
    const bx = MX + 4;
    const bw = card.w - 2 * MX - 8;
    c.rect(bx, 12, bw, 30, glow(PAL.winCool[1], 0.4, 0));
    c.frame(bx - 1, 11, bw + 2, 32, { c: M.wood[1], e: dim(G[0], 0.4) });
    for (const sy of [22, 32, 42]) { c.hline(bx, sy + 2, bw, glow(GLOWS.warm[3], 0.75, 0)); shelf(c, bx, sy, bw, 'bottles', rnd, G); }
    screen(c, card.w - MX - 20, 8, 15, 11, 'tv', rnd);
    for (let x = MX + 14; x < card.w - MX - 8; x += rnd.int(22, 30)) pendant(c, x, 5, GLOWS.warm);
    person(c, bx + Math.round(bw * rnd.range(0.3, 0.7)), fy - 14, 44, dark(G));
    // counter, stools and regulars on the mid card
    mid.used = true;
    const ms = mid.s;
    const ctop = ctx.floorY - 28;
    counter(ms, MX - 2, ctop, card.w - 2 * MX + 4, 28, M.wood, G);
    for (let x = MX + 10; x < card.w - MX - 10; x += rnd.int(17, 24)) {
      stool(ms, x, ctx.floorY - 20, ctx.floorY, dark(G, 0.2));
      if (rnd.chance(0.5)) bust(ms, x, ctx.floorY - 19, dark(G, 0.22));
      else if (rnd.chance(0.5)) ms.rect(x - 1, ctop - 5, 3, 5, glow(PAL.winAmber[2], 0.8, 1));
    }
    const deep = ctx.lit && ctx.o.interior !== false;
    const win = deep ? openFront(ctx, p.wins[0]) : shopWindow(ctx, p.wins[0], { transom: 11, riserStyle: rnd.pick(['tile', 'wood']) });
    // café curtain on a brass rail, lettering on the glass (only on the glazed front)
    if (!deep && rnd.chance(0.55)) {
      const cy = win.y + Math.round(win.h * 0.56);
      s.hline(win.x + 2, cy - 1, win.w - 4, { c: M.brass[3], h: LV.leaf, g: GLOSS.metal, e: 0 });
      for (let x = win.x + 2; x < win.x + win.w - 2; x++) s.vline(x, cy, win.y + win.h - 2 - cy, { c: M.canvasCream[1 + ((x * 7) % 5 > 2 ? 1 : 0) + (x % 3 === 0 ? 1 : 0)], e: dim(GLOWS.warm[1], 0.35), h: LV.leaf, g: GLOSS.cloth });
    }
    if (!deep) glassText(s, rnd.pick(['CAÑAS', 'TAPAS', 'VERMUT', 'CAFÉ']), win.x + Math.round(win.w / 2), win.y + 15);
    shopDoor(ctx, { kind: 'glass', R: T });
    m.attach(makeOpenNeon(rnd.int(1, 9999), { icon: rnd.pick(['jarra', 'copa', 'nota']), size: 16, color: rnd.pick(['amber', 'magenta', 'cyan']) }), win.x + Math.round(win.w * 0.72), win.y + 36, 2);
    const name = ctx.o.text || rnd.pick(['BAR NEBLINA', 'BAR EL GALLO', 'LA GOTERA', 'BAR ECLIPSE', 'EL FARO']);
    hangSign(ctx, () => makeNeonSign(rnd.int(1, 9999), { text: name, icon: rnd.pick(['copa', 'jarra', null]), color: rnd.pick(['magenta', 'amber', 'red']), broken: rnd.chance(0.2) }),
      () => makeNeonSign(rnd.int(1, 9999), { text: 'BAR', font: 'display', icon: 'copa' }));
    shopLight(ctx, win, 'amber');
  },

  // -------------------------------------------------------------------------------------------- FOOD STALL
  food(ctx) {
    const { m, s, h, p, rnd, card, T } = ctx;
    const G = GLOWS.fluor;
    const c = card.s;
    const fy = room(card, G, { k: 0.45 });
    // white tiles, hood, griddle, shelves of cups and boxes, the cook
    for (let y = 8; y < fy; y += 5) c.hline(MX - 2, y, card.w - 2 * MX + 4, glow(G[1], 0.36, 0));
    for (let x = MX; x < card.w - MX; x += 6) c.vline(x, 6, fy - 6, glow(G[1], 0.36, 0));
    const hx = MX + Math.round((card.w - 2 * MX) * 0.5);
    c.poly([hx - 4, 6, hx + 30, 6, hx + 36, 20, hx - 10, 20], { c: M.metalPale[1], e: dim(G[1], 0.5), h: 0, g: GLOSS.metal }).hline(hx - 10, 20, 47, { c: M.metalPale[3], e: dim(G[2], 0.7) });
    c.rect(hx - 8, ctx.sillY - 9, 42, 9, { c: M.metal[1], e: dim(G[0], 0.6), h: 0, g: GLOSS.metal }).hline(hx - 8, ctx.sillY - 9, 42, { c: M.metal[3], e: dim(G[2], 0.6) });
    for (let i = 0; i < 4; i++) c.rect(hx - 4 + i * 9, ctx.sillY - 11, 5, 2, glow(rnd.pick([PAL.winAmber[2], PAL.neonRed[1], PAL.winWarm[3]]), 0.8, 0));
    shelf(c, MX + 2, 30, hx - MX - 16, 'tins', rnd, G);
    shelf(c, MX + 2, 44, hx - MX - 16, 'boxes', rnd, G);
    person(c, MX + Math.round((hx - MX) * 0.55), fy - 8, 48, dark(G, 0.3));
    c.rect(MX + Math.round((hx - MX) * 0.55) - 4, fy - 59, 9, 3, { c: M.paintWhite[3], e: dim(G[2], 0.7), h: 1 });
    for (let i = 0; i < 3; i++) menuBoard(c, MX + 2 + i * 27, 7, 25, 14, GLOWS.warm, rnd);
    // the hatch: no glass, a steel ledge with sauces, the shutter rolled almost all the way up
    const win = p.wins[0];
    const gy = p.oy + 1;
    riser(s, win.x, win.w, h, T, 'metal', rnd);
    s.rect(win.x, gy, win.w, h - RISER - gy, { erase: true });
    paintShutter(m, win.x, gy, win.w, h - RISER - gy, { rnd: rnd.fork('sh'), open: 0.84, keep: true });
    s.rect(win.x - 2, h - RISER - 3, win.w + 4, 3, { c: M.metalPale[3], h: LV.sill, g: GLOSS.metal }).hline(win.x - 2, h - RISER - 1, win.w + 4, M.metalPale[1]);
    for (let x = win.x + 6; x < win.x + win.w - 26; x += rnd.int(4, 6)) {
      const C = rnd.pick([M.paintRed, M.paintYellow, M.paintWhite]);
      s.rect(x, h - RISER - 9, 2, 6, { c: C[2], h: LV.sill, g: GLOSS.plastic }).px(x, h - RISER - 10, { c: C[3], h: LV.sill });
      if (x > win.x + 22) break;
    }
    s.rect(win.x + win.w - 20, h - RISER - 8, 12, 5, { c: M.paper[3], h: LV.sill }).hline(win.x + win.w - 19, h - RISER - 6, 10, M.paper[1]);
    shopDoor(ctx, { kind: 'service' });
    m.fxAt(win.x + win.w * 0.7, gy + 16, 'steam', 4);
    const name = ctx.o.text || rnd.pick(['BOCATAS 24H', 'CHURROS', 'PLANCHA 24H', 'BOCADILLOS']);
    hangSign(ctx, () => makeLightbox(rnd.int(1, 9999), { text: name, glow: rnd.pick(['amber', 'warm', 'white']), inverse: false, icon: null, tired: false }));
    if (ctx.o.awning !== false) m.attach(makeAwning(rnd.int(1, 9999), { w: win.w + 8, drop: 11, text: 'ABIERTO' }), win.x - 4, FASCIA + 1, DZ_FLUSH);
    shopLight(ctx, { x: win.x, y: gy, w: win.w, h: h - RISER - gy }, 'fluor', { intensity: 1.1 });
  },

  // -------------------------------------------------------------------------------------------- PHARMACY
  pharmacy(ctx) {
    const { m, s, p, rnd, card, mid } = ctx;
    const G = GLOWS.fluor;
    const c = card.s;
    const fy = room(card, GLOWS.white, { k: 0.34, tiles: 9 });
    c.rect(MX - 2, 0, card.w - 2 * MX + 4, 3, glow(PAL.neonWhite[2], 0.9, 0));
    for (let x = MX + 2; x < card.w - MX - 20; x += 34) {
      c.rect(x, 9, 30, fy - 9, { c: M.paintWhite[1], e: dim(PAL.neonWhite[1], 0.3), h: 0 });
      for (let sy = 19; sy < fy - 3; sy += 10) shelf(c, x + 1, sy, 28, 'boxes', rnd, GLOWS.white, 0.62);
    }
    c.rect(card.w - MX - 16, 12, 12, 12, glow(G[2], 0.8, 0));
    c.rect(card.w - MX - 12, 13, 4, 10, glow(PAL.neonWhite[3], 0.9, 0)).rect(card.w - MX - 15, 16, 10, 4, glow(PAL.neonWhite[3], 0.9, 0));
    mid.used = true;
    counter(mid.s, Math.round(card.w * 0.45), ctx.floorY - 24, Math.round(card.w * 0.4), 24, M.paintWhite, GLOWS.white);
    screen(mid.s, Math.round(card.w * 0.5), ctx.floorY - 33, 11, 9, 'tv', rnd, { h: 1 });
    person(card.s, Math.round(card.w * 0.68), fy - 6, 46, dark(G, 0.3), { c: M.paintWhite[2], e: dim(PAL.neonWhite[1], 0.42), h: 1 });
    const win = shopWindow(ctx, p.wins[0], { riserStyle: 'metal' });
    s.rect(win.x + 2, win.y + win.h - 12, win.w - 4, 3, { c: M.canvasGreen[2], h: LV.leaf, g: GLOSS.paint, e: 0 });
    glassText(s, rnd.pick(['GUARDIA', 'ÓPTICA', 'DIETÉTICA']), win.x + Math.round(win.w / 2), win.y + win.h - 21, M.canvasGreen[4]);
    shopDoor(ctx, { kind: 'double' });
    hangSign(ctx, () => makeLightbox(rnd.int(1, 9999), { text: ctx.o.text || 'FARMACIA', glow: 'green', icon: 'cruz', inverse: rnd.chance(0.4), tired: false }));
    m.attach(makePharmacyCross(rnd.int(1, 9999), { side: 'left', size: 7 }), ctx.w - 2, 20, DZ_CLEAR - 6);
    if (ctx.w > 96) m.attach(makeLedTicker(rnd.int(1, 9999), { text: 'FARMACIA 24H   GUARDIA   ', color: 'green', w: Math.min(70, win.w - 6) }), win.x + Math.round(win.w / 2), win.y + 26, 2);
    shopLight(ctx, win, 'fluor', { intensity: 1.1 });
  },

  // -------------------------------------------------------------------------------------------- REPAIR SHOP
  repair(ctx) {
    const { m, s, p, rnd, card, mid } = ctx;
    const G = GLOWS.cool;
    const c = card.s;
    const fy = room(card, G, { k: 0.26 });
    // pegboard with tools, shelves of sets (some switched on), the bench with its lamp
    const px0 = MX + 3;
    c.rect(px0, 9, 40, 22, { c: M.woodPale[1], e: dim(GLOWS.warm[0], 0.45), h: 0 });
    for (let i = 0; i < 9; i++) { const tx = px0 + 3 + i * 4; const tl = rnd.int(5, 14); c.vline(tx, 12, tl, { c: IR[2], e: dim(G[0], 0.3) }); if (i % 3 === 0) c.rect(tx - 1, 12 + tl, 3, 2, { c: M.paintRed[1], e: dim(PAL.neonRed[0], 0.5) }); }
    for (const sy of [22, 36, 50]) {
      const sx = px0 + 46;
      const sw = card.w - MX - sx - 2;
      c.rect(sx, sy, sw, 2, { c: IR[1], e: dim(G[0], 0.4), h: 0 });
      for (let x = sx + 1; x + 11 < sx + sw; x += rnd.int(12, 15)) screen(c, x, sy - 10, 11, 10, rnd.pick(['tv', 'tv', 'green', 'amber']), rnd, { off: rnd.chance(0.45) });
    }
    const lx = px0 + 18;
    c.rect(px0 - 2, fy - 18, 44, 3, { c: M.wood[2], e: dim(GLOWS.warm[1], 0.5), h: 0 });
    c.poly([lx, fy - 34, lx + 10, fy - 19, lx - 10, fy - 19], glow(GLOWS.warm[2], 0.5, 0));
    c.poly([lx - 3, fy - 38, lx + 3, fy - 38, lx + 5, fy - 34, lx - 5, fy - 34], { c: M.paintGreen[1], e: 0, h: 1 }).hline(lx - 4, fy - 33, 9, { c: PAL.paper[3], e: GLOWS.warm[3], h: 1 });
    bust(c, lx + 13, fy - 18, dark(G, 0.3));
    c.px(lx + 2, fy - 20, { c: PAL.paper[3], e: PAL.neonWhite[3] });
    // old sets stacked right in the window, notes taped to the glass
    mid.used = true;
    let x = MX + rnd.int(8, 16);
    while (x + 16 < card.w - MX) {
      let y = ctx.sillY;
      const n = rnd.int(1, 3);
      for (let i = 0; i < n; i++) { const sw = rnd.int(13, 17); const sh = rnd.int(10, 13); y -= sh; screen(mid.s, x + rnd.int(0, 2), y, sw, sh, rnd.pick(['tv', 'tv', 'magenta', 'green']), rnd, { off: rnd.chance(0.5), h: 1 }); }
      x += rnd.int(19, 30);
    }
    const win = shopWindow(ctx, p.wins[0], { riserStyle: rnd.pick(['metal', 'wood']) });
    const notes = ['MÓVILES', 'TV', 'RADIOS', 'SE ARREGLA', 'PILAS', 'HOY NO'];
    for (let i = 0; i < 2; i++) {
      const t = rnd.pick(notes);
      const tw = s.measure(t, FONT_TINY).w + 4;
      const nx = win.x + rnd.int(4, Math.max(4, win.w - tw - 4));
      const ny = win.y + 6 + i * rnd.int(11, 15);
      s.rect(nx, ny, tw, 9, { c: M.paper[3], h: LV.leaf, e: 0 }).text(t, nx + 2, ny + 2, { font: FONT_TINY, mat: PAL.iron[1] });
    }
    shopDoor(ctx, { kind: 'glass' });
    hangSign(ctx, () => makeNeonSign(rnd.int(1, 9999), { text: ctx.o.text || rnd.pick(['RAYO', 'EL CHISPAS', 'TELE-RAYO']), sub: 'REPARACIONES', icon: 'rayo', color: 'cyan', color2: 'amber', font: 'tall', broken: rnd.chance(0.4) }),
      () => makeLightbox(rnd.int(1, 9999), { text: 'REPARACIONES', font: 'small', tired: true }));
    shopLight(ctx, win, 'tv', { intensity: 0.7, flicker: 'tv' });
  },

  // -------------------------------------------------------------------------------------------- LAUNDROMAT
  laundromat(ctx) {
    const { m, s, p, rnd, card, mid } = ctx;
    const G = GLOWS.cool;
    const c = card.s;
    const fy = room(card, GLOWS.white, { k: 0.36, tiles: 10 });
    c.rect(MX - 2, 2, card.w - 2 * MX + 4, 2, glow(PAL.neonWhite[3], 0.95, 0));
    // dryers above, washers below, along the back wall
    const x0 = MX + 3;
    const n = Math.floor((card.w - 2 * MX - 6) / 18);
    for (let i = 0; i < n; i++) { washer(c, x0 + i * 18, fy - 40, rnd, GLOWS.white, true); washer(c, x0 + i * 18, fy - 20, rnd, GLOWS.white, false); }
    c.rect(x0, fy - 52, n * 18 - 1, 9, glow(PAL.neonCyan[1], 0.5, 0));
    c.text('AUTOSERVICIO', x0 + 4, fy - 50, { font: FONT_TINY, mat: glow(PAL.neonWhite[3], 0.95, 0) });
    c.circle(card.w - MX - 9, 14, 5, glow(PAL.neonWhite[2], 0.8, 0)).line(card.w - MX - 9, 14, card.w - MX - 9, 11, { c: IR[0], e: 0 }).line(card.w - MX - 9, 14, card.w - MX - 7, 15, { c: IR[0], e: 0 });
    // a bench and somebody waiting with a phone
    mid.used = true;
    const bx = MX + rnd.int(8, Math.max(8, card.w - 2 * MX - 44));
    mid.s.rect(bx, ctx.floorY - 12, 34, 3, { c: M.woodPale[2], e: dim(G[1], 0.4), h: 1 }).vline(bx + 2, ctx.floorY - 9, 9, dark(G)).vline(bx + 31, ctx.floorY - 9, 9, dark(G));
    bust(mid.s, bx + 12, ctx.floorY - 12, dark(G, 0.3));
    mid.s.rect(bx + 6, ctx.floorY - 11, 13, 11, dark(G, 0.3));
    mid.s.px(bx + 17, ctx.floorY - 18, { c: PAL.paper[3], e: PAL.winCool[3], h: 1 });
    mid.s.rect(bx + 24, ctx.floorY - 22, 9, 10, { c: M.paintBlue[1], e: dim(G[1], 0.4), h: 1 }).hline(bx + 24, ctx.floorY - 22, 9, { c: M.cloth[3], e: dim(G[2], 0.5), h: 1 });
    const win = shopWindow(ctx, p.wins[0], { riserStyle: 'tile' });
    for (let i = 0; i < 5; i++) { const r = rnd.int(2, 5); s.circle(win.x + rnd.int(8, win.w - 8), win.y + rnd.int(8, 30), r, { c: PAL.glass[4], h: LV.leaf, g: GLOSS.glass, e: 0 }, true); }
    shopDoor(ctx, { kind: 'glass', R: M.metalPale });
    hangSign(ctx, () => makeLightbox(rnd.int(1, 9999), { text: ctx.o.text || rnd.pick(['LAVANDERÍA', 'BURBUJA', 'LAVA Y SECA']), glow: 'cyan', icon: 'camisa', inverse: false }));
    shopLight(ctx, win, 'cool', { intensity: 1.1 });
  },

  // -------------------------------------------------------------------------------------------- PAWN SHOP
  pawn(ctx) {
    const { m, s, p, rnd, card } = ctx;
    const G = GLOWS.amber;
    const c = card.s;
    const fy = room(card, GLOWS.warm, { k: 0.34 });
    // guitars on the wall, sets and radios on shelves, trays of watches, the cage of the counter
    for (let i = 0; i < 3; i++) {
      const gx = MX + 8 + i * 13;
      const C = rnd.pick([M.wood, M.paintRed, M.woodPale, M.paintBlack]);
      c.vline(gx, 9, 16, { c: IR[1], e: dim(G[0], 0.4) }).rect(gx - 1, 8, 3, 3, { c: C[1], e: dim(G[0], 0.5) });
      c.oval(gx - 4, 24, 9, 11, { c: C[2], e: dim(G[1], 0.5), h: 0 }).oval(gx - 3, 21, 7, 6, { c: C[2], e: dim(G[1], 0.5), h: 0 }).px(gx, 28, { c: IR[0], e: 0 });
    }
    const sx = MX + 48;
    for (const sy of [22, 37]) {
      c.rect(sx, sy, card.w - MX - sx - 2, 2, { c: IR[1], e: dim(G[0], 0.4) });
      for (let x = sx + 1; x + 12 < card.w - MX - 2; x += rnd.int(13, 17)) {
        if (rnd.chance(0.5)) screen(c, x, sy - 10, 12, 10, 'tv', rnd, { off: rnd.chance(0.5) });
        else { c.rect(x, sy - 7, 11, 7, { c: M.wood[2], e: dim(G[1], 0.45) }); c.circle(x + 3, sy - 4, 2, { c: IR[0], e: 0 }).hline(x + 6, sy - 5, 4, { c: PAL.paper[3], e: dim(G[2], 0.8) }); }
      }
    }
    c.rect(MX + 2, ctx.sillY - 12, card.w - 2 * MX - 4, 12, { c: M.paintBlack[1], e: dim(G[0], 0.5), h: 0 });
    c.rect(MX + 3, ctx.sillY - 11, card.w - 2 * MX - 6, 4, glow(PAL.winWarm[3], 0.6, 0));
    for (let x = MX + 5; x < card.w - MX - 4; x += 3) c.px(x, ctx.sillY - 9, { c: M.brass[4], e: PAL.neonAmber[rnd.chance(0.3) ? 3 : 2] });
    person(c, card.w - MX - 14, fy - 4, 46, dark(G, 0.3));
    neonText(c, 'COMPRO ORO', MX + 6, 46, { font: FONT_SMALL, color: 'red', level: 1 });
    // security grille over the glass
    const win = shopWindow(ctx, p.wins[0], { riserStyle: 'metal', glare: false });
    const gm = { c: IR[3], h: LV.grille, g: GLOSS.iron, e: 0 };
    s.clipped(win.x + 2, win.y + 2, win.w - 4, win.h - 4, () => {
      for (let i = -win.h; i < win.w; i += 7) { s.line(win.x + i, win.y, win.x + i + win.h, win.y + win.h, gm); s.line(win.x + i + win.h, win.y, win.x + i, win.y + win.h, gm); }
    });
    shopDoor(ctx, { kind: 'steel', glow: 'warm' });
    if (p.door) intercom(s, p.door.x < 20 ? 0 : ctx.w - 8, ctx.h - 52, rnd);
    hangSign(ctx, () => makeNeonSign(rnd.int(1, 9999), { text: ctx.o.text || rnd.pick(['EMPEÑOS', 'COMPRO ORO', 'MONTE LUNA']), icon: 'gema', color: 'amber', color2: 'red' }),
      () => makeLightbox(rnd.int(1, 9999), { text: 'EMPEÑOS', glow: 'amber', icon: 'gema' }));
    m.attach(makeSmallSign(rnd.int(1, 9999), { kind: 'cambio' }), win.x + Math.round(win.w / 2), win.y + 24, 2);
    shopLight(ctx, win, 'amber', { intensity: 0.8 });
  },

  // -------------------------------------------------------------------------------------------- NOODLE BAR
  noodle(ctx) {
    const { m, s, p, rnd, card, mid, T } = ctx;
    const G = GLOWS.amber;
    const c = card.s;
    const fy = room(card, GLOWS.warm, { k: 0.4 });
    // the pass: steaming pots under a hood, menu strips, round paper lamps
    const kx = MX + 4;
    const kw = card.w - 2 * MX - 8;
    c.rect(kx, 26, kw, 20, glow(PAL.winAmber[1], 0.55, 0)).frame(kx - 1, 25, kw + 2, 22, { c: M.wood[1], e: dim(G[0], 0.4) });
    for (let x = kx + 6; x + 10 < kx + kw; x += rnd.int(14, 20)) {
      c.rect(x, 37, 10, 8, { c: M.metal[1], e: dim(G[0], 0.6), h: 0, g: GLOSS.metal }).hline(x - 1, 37, 12, { c: M.metal[3], e: dim(G[2], 0.6) });
      c.polyline([x + 3, 35, x + 2, 32, x + 4, 29], glow(PAL.neonWhite[1], 0.5, 0)).polyline([x + 7, 35, x + 8, 31, x + 6, 28], glow(PAL.neonWhite[1], 0.5, 0));
    }
    person(c, kx + Math.round(kw * rnd.range(0.3, 0.7)), 46, 30, dark(G, 0.3));
    for (let x = kx + 2; x + 7 < kx + kw; x += 10) { c.rect(x, 9, 7, 14, glow(PAL.paper[4], 0.5, 0)); for (let j = 2; j < 12; j += 3) c.hline(x + 2, 9 + j, 3, { c: IR[0], e: dim(PAL.neonRed[0], 0.6) }); }
    mid.used = true;
    const ms = mid.s;
    for (let x = MX + 12; x < card.w - MX - 6; x += rnd.int(24, 34)) pendant(ms, x, 4 + rnd.int(0, 4), GLOWS.warm, { ball: true, color: rnd.pick([PAL.neonRed[1], PAL.neonAmber[1], PAL.neonRed[2]]) });
    const ctop = ctx.floorY - 26;
    counter(ms, MX - 2, ctop, card.w - 2 * MX + 4, 26, M.wood, G);
    for (let x = MX + 9; x < card.w - MX - 8; x += rnd.int(15, 20)) {
      stool(ms, x, ctx.floorY - 18, ctx.floorY, dark(G, 0.2));
      if (rnd.chance(0.55)) { bust(ms, x, ctx.floorY - 17, dark(G, 0.22)); ms.rect(x - 3, ctop - 3, 7, 3, { c: M.paintWhite[2], e: dim(G[2], 0.6), h: 1 }); }
    }
    const deep = ctx.lit && ctx.o.interior !== false;
    const win = deep ? openFront(ctx, p.wins[0]) : shopWindow(ctx, p.wins[0], { riserStyle: 'wood', transom: 0 });
    if (!deep) glassText(s, rnd.pick(['CALDO  FIDEOS  ARROZ', 'FIDEOS A MANO', 'SOPA DEL DÍA']).slice(0, Math.floor(win.w / 4.2)), win.x + Math.round(win.w / 2), win.y + win.h - 10, M.canvasCream[4]);
    // open doorway with a short cloth curtain in three strips
    const d = shopDoor(ctx, { kind: 'open' });
    if (d) {
      const C = rnd.pick([M.canvasRed, M.canvasBlue, M.canvasOchre]);
      const sw = Math.floor((d.w - 4) / 3);
      for (let i = 0; i < 3; i++) {
        s.rect(d.x + 2 + i * sw, d.y + 2, sw - 1, 19 + (i === 1 ? 1 : 0), { c: C[2], h: LV.sash, g: GLOSS.cloth, e: 0 });
        s.vline(d.x + 2 + i * sw, d.y + 2, 19, C[3]).hline(d.x + 2 + i * sw, d.y + 13, sw - 1, C[1]);
      }
      s.rect(d.x + 1, d.y + 1, d.w - 2, 2, { c: M.woodPale[2], h: LV.grille, g: GLOSS.wood });
    }
    m.fxAt(win.x + win.w * 0.5, win.y + 8, 'steam', 6);
    hangSign(ctx, () => makeNeonSign(rnd.int(1, 9999), { text: ctx.o.text || rnd.pick(['FIDEOS', 'CALDOS', 'EL CUENCO', 'SOPA Y FIDEO']), icon: 'cuenco', color: rnd.pick(['red', 'amber']), color2: 'amber', font: 'display' }),
      () => makeNeonSign(rnd.int(1, 9999), { text: 'FIDEOS', icon: null, font: 'tall', color: 'red' }));
    shopLight(ctx, win, 'amber');
  },

  // -------------------------------------------------------------------------------------------- HOTEL
  hotel(ctx) {
    const { m, s, w, h, p, rnd, card, mid } = ctx;
    const G = GLOWS.warm;
    const c = card.s;
    const fy = room(card, G, { k: 0.42, floor: 16 });
    // everything that matters sits behind the door: checker floor, key rack and clock, the clerk at the desk
    for (let x = 0; x < card.w; x += 8) for (let j = 0; j < 2; j++) c.rect(x + (j ? 4 : 0), fy + 1 + j * 8, 4, 8, glow(G[1], 0.36, 0));
    const mx = ctx.cx(p.door ? p.door.x + p.door.w / 2 : ctx.w / 2);
    const kx = Math.round(mx - 15);
    c.rect(kx, 10, 30, 21, { c: M.wood[1], e: dim(G[0], 0.6), h: 0 }).frame(kx, 10, 30, 21, { c: M.wood[3], e: dim(G[1], 0.5) });
    for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { if (rnd.chance(0.7)) c.px(kx + 3 + i * 5, 13 + j * 5, { c: M.brass[4], e: PAL.winWarm[3] }); c.px(kx + 3 + i * 5, 14 + j * 5, { c: IR[0], e: 0 }); }
    c.circle(kx - 9, 16, 5, glow(PAL.paper[4], 0.6, 0)).line(kx - 9, 16, kx - 9, 13, { c: IR[0], e: 0 }).line(kx - 9, 16, kx - 7, 17, { c: IR[0], e: 0 });
    c.rect(kx + 36, 12, 11, 14, glow(PAL.winCool[1], 0.5, 0)).frame(kx + 36, 12, 11, 14, { c: M.brass[2], e: dim(G[1], 0.6) });
    person(c, Math.round(mx + 5), fy - 10, 44, dark(G, 0.3));
    mid.used = true;
    const ms = mid.s;
    counter(ms, Math.round(mx - 24), ctx.floorY - 30, 48, 30, M.wood, G);
    const lx = Math.round(mx - 12);
    ms.vline(lx, ctx.floorY - 38, 8, { c: M.brass[2], e: dim(G[1], 0.6), h: 1 }).rect(lx - 4, ctx.floorY - 43, 9, 5, { c: M.paintGreen[2], e: dim(PAL.winGreen[2], 0.8), h: 1, g: GLOSS.glass });
    ms.hline(lx - 3, ctx.floorY - 38, 7, { c: PAL.paper[3], e: G[3], h: 1 });
    ms.rect(Math.round(mx + 9), ctx.floorY - 34, 5, 4, { c: M.brass[3], e: dim(G[2], 0.7), h: 1, g: GLOSS.metal }).px(Math.round(mx + 11), ctx.floorY - 35, { c: M.brass[4], e: G[3], h: 1 });
    // narrow side windows with sheer curtains, a glazed double door in the middle
    for (const win of p.wins) {
      const r = shopWindow(ctx, win, { riserStyle: 'wood', glare: false, panes: 1 });
      for (let x = r.x + 2; x < r.x + r.w - 2; x++) {
        if (x > r.x + r.w * 0.38 && x < r.x + r.w * 0.62) continue;
        s.vline(x, r.y + 2, r.h - 4, { c: M.canvasCream[1 + ((x * 5) % 3)], e: dim(G[1], 0.4 + ((x * 5) % 3) * 0.06), h: LV.leaf, g: GLOSS.cloth });
      }
    }
    const d = shopDoor(ctx, { kind: 'double', R: M.brass });
    if (d) {
      s.rect(d.x - 8, h - 46, 6, 9, { c: M.brass[2], h: LV.band, g: GLOSS.metal }).hline(d.x - 7, h - 43, 4, M.brass[0]).hline(d.x - 7, h - 41, 4, M.brass[0]).px(d.x - 5, h - 45, M.brass[4]);
      m.attach(makeCanopy(rnd.int(1, 9999), { w: d.w + 22, text: null, R: rnd.pick([M.paintBlack, M.paintRed, M.paintGreen]) }), d.x - 11, FASCIA - 12, DZ_FLUSH);
      m.light(d.x + d.w / 2, d.y + d.h * 0.5, { color: LIGHT.warm, intensity: 0.9, radius: 110, dz: -14, tag: 'shop' });
    }
    const name = ctx.o.text || rnd.pick(['HOTEL ALBA', 'PENSIÓN LUCERO', 'HOSTAL NIEBLA', 'HOTEL ÓRBITA']);
    if (ctx.o.sign !== false) {
      const sign = makeNeonSign(rnd.int(1, 9999), { text: name, icon: rnd.pick(['luna', 'estrella', 'cama']), color: rnd.pick(['cyan', 'violet', 'magenta']), border: true, broken: rnd.chance(0.3) });
      if (sign.w <= w + 6) m.attach(sign, Math.round(w / 2), 11, DZ_FLUSH - 2);
      else m.attach(makeBladeSign(rnd.int(1, 9999), { text: 'HOTEL', side: 'left' }), w - 3, 30, DZ_CLEAR - 4);
    }
  },

  // -------------------------------------------------------------------------------------------- ARCADE
  arcade(ctx) {
    const { m, s, p, rnd, card, mid } = ctx;
    const G = GLOWS.violet;
    const c = card.s;
    const fy = room(card, [PAL.neonViolet[0], '#2a1a5c', PAL.neonViolet[1], PAL.neonViolet[2]], { k: 0.4, floor: 12 });
    for (let x = MX + 6; x < card.w - MX - 10; x += 26) c.rect(x, 2, 16, 2, glow(PAL.neonViolet[2], 0.95, 0));
    c.scatter(MX, fy + 2, card.w - 2 * MX, 9, Math.round(card.w / 5), rnd.int(1, 9999), (px, py, r) => c.px(px, py, glow(rnd.pick([PAL.neonMagenta[1], PAL.neonCyan[1], PAL.neonAmber[1]]), 0.6, 0)));
    for (let x = MX + 2; x + 21 < card.w - MX; x += 24) cabinet(c, x, fy + 3, rnd);
    mid.used = true;
    for (let x = MX + rnd.int(12, 26); x < card.w - MX - 20; x += rnd.int(30, 52)) person(mid.s, x, ctx.floorY, rnd.int(50, 56), dark(G, 0.22));
    // a change machine by the door
    const cmx = card.w - MX - 12;
    mid.s.rect(cmx, ctx.floorY - 34, 11, 34, { c: M.paintYellow[1], e: dim(PAL.neonAmber[0], 0.6), h: 1 });
    mid.s.rect(cmx + 2, ctx.floorY - 31, 7, 5, glow(PAL.neonAmber[2], 0.85, 1)).rect(cmx + 3, ctx.floorY - 20, 5, 2, { c: IR[0], e: 0, h: 1 });
    for (const win of p.wins) {
      const r = shopWindow(ctx, win, { riserStyle: 'metal' });
      if (r.w > 26) glassText(s, rnd.pick(['PINBALL', 'BILLAR', 'MARCIANOS', 'FUTBOLÍN']), r.x + Math.round(r.w / 2), r.y + r.h - 10, PAL.neonCyanOff[2]);
    }
    shopDoor(ctx, { kind: 'open' });
    hangSign(ctx, () => makeNeonSign(rnd.int(1, 9999), { text: ctx.o.text || 'RECREATIVOS', icon: 'estrella', color: 'magenta', color2: 'cyan', border: true, broken: false }),
      () => makeNeonSign(rnd.int(1, 9999), { text: 'JUEGOS', icon: 'estrella', color: 'magenta', color2: 'cyan', border: false, font: 'tall' }));
    shopLight(ctx, { x: p.ox, y: p.oy, w: p.ow, h: p.oh }, 'violet', { intensity: 0.8, flicker: 'tv' });
  },

  // -------------------------------------------------------------------------------------------- GROCER
  grocer(ctx) {
    const { m, s, h, p, rnd, card } = ctx;
    const G = GLOWS.warm;
    const c = card.s;
    const fy = room(card, G, { k: 0.46 });
    c.rect(MX - 2, 2, card.w - 2 * MX + 4, 2, glow(PAL.neonWhite[2], 0.8, 0));
    for (const sy of [18, 29, 40, 51]) shelf(c, MX + 2, sy, card.w - 2 * MX - 4, sy < 30 ? 'tins' : 'mixed', rnd, G);
    // things hanging from the ceiling rail: strings of garlic and peppers, sausages
    for (let x = MX + 8; x < card.w - MX - 6; x += rnd.int(9, 15)) {
      const len = rnd.int(8, 14);
      const C = rnd.pick([PAL.paper[3], PAL.neonRed[1], PAL.winAmber[1]]);
      c.vline(x, 5, 3, { c: IR[1], e: 0 });
      for (let j = 0; j < len; j += 2) c.rect(x - 1, 8 + j, 2, 2, glow(C, 0.6, 1));
    }
    person(c, card.w - MX - 16, fy - 6, 44, dark(G, 0.3));
    const win = shopWindow(ctx, p.wins[0], { riserStyle: rnd.pick(['tile', 'wood']) });
    glassText(s, rnd.pick(['FRUTA', 'PAN', 'HIELO', 'LECHE']), win.x + Math.round(win.w / 2), win.y + 10);
    shopDoor(ctx, { kind: 'glass' });
    // fruit stand on the pavement in front of the window
    const sw = Math.min(win.w + 4, 70);
    const st = new Slab('puesto-fruta', sw, 30);
    const FR = [[PAL.orange[2], PAL.orange[3]], [PAL.plasticRed[1], PAL.plasticRed[3]], [M.leafLight[2], M.leafLight[4]], [PAL.plasticYellow[2], PAL.plasticYellow[4]], [PAL.burgundy[2], PAL.burgundy[4]]];
    for (let tier = 0; tier < 2; tier++) {
      const ty = tier * 11;
      for (let x = tier * 3; x + 15 <= sw - tier * 3; x += 17) {
        const C = rnd.pick(FR);
        const lv = 2 + (1 - tier) * 0 + tier * 4;
        st.s.rect(x, ty + 5, 16, 9, { c: M.woodPale[2], h: lv, g: GLOSS.wood }).hline(x, ty + 5, 16, M.woodPale[4]).hline(x, ty + 9, 16, M.woodPale[1]).hline(x, ty + 13, 16, M.woodPale[0]);
        for (let i = 0; i < 5; i++) st.s.circle(x + 2 + i * 3 + (i & 1), ty + 3 + (i & 1), 2, { c: C[0], h: lv + 1, g: GLOSS.leaf }).px(x + 1 + i * 3 + (i & 1), ty + 2 + (i & 1), C[1]);
        st.s.rect(x + 5, ty + 7, 6, 4, { c: M.paper[4], h: lv + 1 }).hline(x + 6, ty + 9, 4, PAL.iron[1]);
      }
    }
    st.s.rect(1, 23, 2, 7, { c: M.wood[1], h: 1 }).rect(sw - 3, 23, 2, 7, { c: M.wood[1], h: 1 }).rect(0, 22, sw, 2, { c: M.wood[2], h: 6 });
    edges(st.s);
    m.attach(st.done(), win.x - 2, h, DZ_CLEAR);
    if (ctx.o.awning !== false) m.attach(makeAwning(rnd.int(1, 9999), { w: win.w + 10, drop: 13, text: rnd.pick(['FRUTAS', 'ULTRAMARINOS', 'DESDE 1962']) }), win.x - 5, FASCIA + 1, DZ_FLUSH);
    hangSign(ctx, () => makeLightbox(rnd.int(1, 9999), { text: ctx.o.text || rnd.pick(['ULTRAMARINOS', 'FRUTAS LOLA', 'COLMADO', 'LA DESPENSA']), glow: rnd.pick(['warm', 'white', 'green']), inverse: false }));
    shopLight(ctx, win, 'warm', { intensity: 1 });
  },

  // -------------------------------------------------------------------------------------------- LOCUTORIO
  locutorio(ctx) {
    const { m, s, p, rnd, card, mid } = ctx;
    const G = GLOWS.cool;
    const c = card.s;
    const fy = room(card, G, { k: 0.36, tiles: 8 });
    c.rect(MX - 2, 2, card.w - 2 * MX + 4, 2, glow(PAL.neonWhite[2], 0.9, 0));
    // three world clocks, a rate board, booths with screens
    for (let i = 0; i < 3; i++) { const cx = MX + 12 + i * 15; c.circle(cx, 14, 5, glow(PAL.neonWhite[2], 0.7, 0)).line(cx, 14, cx + rnd.int(-3, 3), 14 + rnd.int(-3, 3), { c: IR[0], e: 0 }).line(cx, 14, cx, 11, { c: IR[0], e: 0 }); }
    menuBoard(c, MX + 56, 8, Math.max(20, card.w - 2 * MX - 60), 16, GLOWS.cool, rnd, 0.7);
    for (let x = MX + 2; x + 19 < card.w - MX; x += 21) {
      c.rect(x, fy - 34, 20, 34, { c: M.woodPale[1], e: dim(G[0], 0.5), h: 0 });
      c.rect(x + 19, fy - 38, 2, 38, { c: M.woodPale[2], e: dim(G[1], 0.4), h: 0 });
      screen(c, x + 3, fy - 30, 13, 10, 'tv', rnd, { off: rnd.chance(0.3) });
      c.rect(x + 3, fy - 17, 13, 2, { c: IR[1], e: dim(G[0], 0.5) });
    }
    mid.used = true;
    for (let x = MX + 12; x < card.w - MX - 8; x += 21 * rnd.int(1, 2)) if (rnd.chance(0.7)) bust(mid.s, x, ctx.floorY - 10, dark(G, 0.26));
    const win = shopWindow(ctx, p.wins[0], { riserStyle: 'metal' });
    for (let i = 0; i < 2; i++) poster(s, win.x + 4 + i * 20, win.y + win.h - 24 - i * 3, 15, 19, rnd, LV.leaf);
    glassText(s, 'LLAMADAS  RED  FAX', win.x + Math.round(win.w / 2), win.y + 5, PAL.neonCyanOff[2]);
    shopDoor(ctx, { kind: 'glass' });
    hangSign(ctx, () => makeLightbox(rnd.int(1, 9999), { text: ctx.o.text || 'LOCUTORIO', glow: rnd.pick(['cyan', 'blue', 'white']), inverse: true, tired: rnd.chance(0.3) }));
    if (ctx.w > 96) m.attach(makeLedTicker(rnd.int(1, 9999), { text: 'LLAMADAS 0,10  ENVÍOS  RECARGAS  ', color: 'cyan', w: Math.min(76, win.w - 4) }), win.x + Math.round(win.w / 2), win.y + 30, 2);
    shopLight(ctx, win, 'cool', { intensity: 0.9 });
  },

  // -------------------------------------------------------------------------------------------- CLOSED
  closed(ctx) {
    const { m, s, h, p, rnd } = ctx;
    ctx.card.used = false;
    const y = p.oy + 1;
    for (const win of p.wins) {
      paintShutter(m, win.x, y, win.w, h - y, { rnd: rnd.fork('s' + win.x), posters: rnd.chance(0.7), leak: rnd.chance(0.25) ? 'warm' : null, R: rnd.pick([M.metal, M.metalPale, M.paintGreen, M.paintBlue]) });
      if (rnd.chance(0.8)) graffiti(s, win.x + 5, y + rnd.int(18, 30), Math.min(win.w - 10, rnd.int(26, 44)), rnd.int(10, 16), rnd);
      if (rnd.chance(0.6)) {
        const nx = win.x + Math.round(win.w / 2) - 19;
        s.rect(nx, y + 10, 38, 15, { c: M.paintYellow[3], h: LV.grille, g: GLOSS.matte }).frame(nx, y + 10, 38, 15, PAL.iron[1]);
        s.text('SE ALQUILA', nx + 2, y + 12, { font: FONT_TINY, mat: PAL.iron[0] }).text(String(rnd.int(600, 699)) + ' ' + rnd.int(10, 99) + ' ' + rnd.int(10, 99), nx + 3, y + 19, { font: FONT_TINY, mat: PAL.burgundy[1] });
      }
    }
    if (p.door) {
      const d = p.door;
      if (rnd.chance(0.5)) paintShutter(m, d.x, y, d.w, h - y, { rnd: rnd.fork('d'), R: M.metal, tag: true });
      else paintDoor(m, d.x, y, d.w, h - y, { kind: rnd.pick(['steel', 'service']), rnd: rnd.fork('door') });
      numberPlate(s, d.x + d.w + 2 > ctx.w - 16 ? d.x - 14 : d.x + d.w + 3, y + 8, String(rnd.int(1, 98)));
    }
    if (ctx.o.sign !== false && rnd.chance(0.7)) {
      const sign = makeLightbox(rnd.int(1, 9999), { text: ctx.o.text || rnd.pick(['BAZAR', 'MERCERÍA', 'VIDEOCLUB', 'ZAPATERÍA', 'TELAS']), off: true, icon: null });
      if (sign.w <= ctx.w - 4) m.attach(sign, Math.round(ctx.w / 2), FASCIA - 3, DZ_FLUSH - 2);
    }
  },
};

/**
 * One shopfront as a finished Piece (a strip of wall w x h with the shop in it). Anchor: bottom-left.
 * @param {number} seed
 * @param {{type?: string, w?: number, h?: number, wall?: string[], trim?: string[], door?: string, sign?: boolean,
 *          awning?: boolean, text?: string}} [o]  see buildShop()
 * @returns {Object} Piece
 */
export function makeShop(seed, o = {}) {
  const rnd = new Rng(seed);
  const type = o.type || rnd.pick(SHOP_TYPES);
  const m = buildShop(type, o.w || 104, o.h || 92, rnd, o);
  edges(m.s);
  return m.done();
}
