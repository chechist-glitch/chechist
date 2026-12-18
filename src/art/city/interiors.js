// AZAHAR - city kit, shop INTERIORS as a multiplane set of flat layers (references: ref/interiores/*.jpg, redrawn in
// pixel art - nothing of the photos is copied).
//
// HOW AN INTERIOR IS BUILT
//   An interior is seen only through the opening of a shopfront. It is a stack of flat cards parallel to the screen
//   at REAL depths behind the wall (`d`, world px behind the front card), like a toy theatre:
//     front    things right behind the glass (stools, crates, a sign hanging inside)
//     counter  the counter or the machines, with the customers in front of it
//     staff    the people behind the counter and what stands on the back of it
//     shelves  back-bar shelves, things hung on the wall, menus, screens
//     back     the back wall: fully opaque, the only card that must cover the whole opening
//   Every card except the back one is a SHELL around its objects: two WINGS (the side walls of the room cut at that
//   depth: everything left of x = 0 and right of x = w), a CEILING band above `ceil` and a FLOOR band below y = 0. Seen
//   from an angle the wings and bands of the deeper cards peek out one behind the other: the room reads as a room
//   without a single slanted pixel. Deeper cards are larger (margins grow with d) so that they still fill the
//   opening when the camera moves - their content keeps its real size and shrinks with true perspective.
//   Every card is a flat-layer slab (levels 0 .. 6 for its objects); the building gives it piece.gap like any part.
//
// ROOM COORDINATES used by the painters: x from the left jamb of the opening (0 .. w), y UP from the floor (0 = the
// floor line = the street's ground line). Scale: a person is 74 px, a counter top 38 - 42 px, the ceiling ~84 px.
//
// API
//   makeInterior(kind, seed, { w, h, lit }) -> Piece. Anchor: the room origin (left jamb, floor). Attach it to a
//   shopfront at the opening's left edge on the ground line, with a small POSITIVE dz (INTERIOR_DZ): its cards are
//   parts behind it at dz = their depth.

import { mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, FONT_SMALL, FONT_TALL, toGlyphs } from '../font.js';
import { M, LIGHT, GLOWS, Rng, Slab, dim, revolve, ball, neonText, placePiece } from './core.js';
import { makeGroundTile } from './ground.js';
import { parallax } from '../../constants.js';
import { recordBond } from './bond.js';

/** The interior kinds. */
export const INTERIOR_KINDS = ['bar', 'fideos', 'taller', 'recreativos', 'lavanderia', 'farmacia'];
/** dz at which a shopfront hangs its interior (world px behind the module's wall slab). */
export const INTERIOR_DZ = 3;
/** Height of the ceiling above the floor, px. */
export const CEIL = 84;
/** Vertical scale of the room on the cards: the kit's storeys are lower than life (a door is 68 px, a person 74),
 *  so the interior is drawn in life-size room units and squeezed by this factor to fit the opening. */
export const ROOM_SY = 0.84;

const IR = PAL.iron;

// ---------------------------------------------------------------------------------------------------------
// One card of the set
// ---------------------------------------------------------------------------------------------------------

/** Set by makeRoom while it paints: cards of a ROOM are exactly the room's width and height, life size (no
 *  squeeze), and have no shell - the room's floor and side walls are real engine planes (see makeRoom). */
let ROOM = null;

class Card {
  /**
   * @param {string} name @param {number} w  opening width @param {number} d  depth behind the front card (world px)
   * @param {{back?: boolean, ceil?: number, below?: number}} [o]  below: rows under the floor (rooms only: a stairwell)
   */
  constructor(name, w, d, o = {}) {
    this.d = d;
    this.w = w;
    if (ROOM) {
      this.room = true;
      this.mx = 0;
      this.sy = 1;
      this.ceil = o.ceil || Math.min(ROOM.h - 4, ROOM.h > 120 ? ROOM.h - 6 : 86);
      this.top = ROOM.h;
      this.fl = o.below || 0;
      this.oy = 0;                         // painting origin raised by oy (floors.js: the level of a mezzanine)
    } else {
      this.mx = 6 + Math.round(d * 0.9);
      this.sy = ROOM_SY;
      this.ceil = o.ceil || CEIL;
      this.top = Math.round(this.ceil * ROOM_SY) + 8 + Math.round(d * 0.45);
      this.fl = 3 + Math.round(d * 0.34);
    }
    this.b = new Slab(name, w + 2 * this.mx, this.top + this.fl, { ax: this.mx, ay: this.fl });
    this.s = this.b.s;
  }
  /** surface x of room x */
  X(x) { return Math.round(this.mx + x); }
  /** surface row of the TOP of a texel at height y (its bottom edge is at y), room units squeezed by ROOM_SY */
  Y(y) { return this.top - Math.round((y + (this.oy || 0)) * this.sy) - 1; }
  /** rows [y0, y1) of the surface covered by room heights y .. y + h (at least one row when h >= 1) */
  span(y, h) {
    y += this.oy || 0;
    const a = Math.round(y * this.sy);
    const b = Math.max(a + (h >= 1 ? 1 : 0), Math.round((y + h) * this.sy));
    return [this.top - b, b - a];
  }
  /** filled rectangle, bottom-left at room (x, y) */
  r(x, y, w, h, m) { const [t, n] = this.span(y, h); if (n > 0) this.s.rect(this.X(x), t, Math.round(w), n, m); return this; }
  p(x, y, m) { this.s.px(this.X(x), this.Y(y), m); return this; }
  hl(x, y, len, m) { this.s.hline(this.X(x), this.Y(y), Math.round(len), m); return this; }
  vl(x, y, len, m) { const [t, n] = this.span(y, len); if (n > 0) this.s.rect(this.X(x), t, 1, n, m); return this; }
  ln(x0, y0, x1, y1, m) { this.s.line(this.X(x0), this.Y(y0), this.X(x1), this.Y(y1), m); return this; }
  /** text with its TOP at height y */
  text(str, x, y, m, align = 'center', font = FONT_TINY) { this.s.text(str, this.X(x), this.Y(y), { font, mat: m, align }); return this; }
  /** a light inside the room at (x, y), dz relative to this card (negative = towards the street) */
  light(x, y, spec) { this.b.light(this.X(x) + 0.5, this.Y(y) + 0.5, spec); return this; }
  /** the room shell at this depth: side walls, ceiling, floor. wall / ceiling / floor: mats */
  shell(wall, ceiling, floor, o = {}) {
    if (this.room) return this;            // rooms: the side walls, floor and ceiling are engine planes
    const { w, mx, top, fl, s } = this;
    const lw = o.left === undefined ? 0 : o.left, rw = o.right === undefined ? 0 : o.right;
    s.rect(0, 0, mx - lw, top + fl, wall);
    s.rect(mx + w + rw, 0, mx - rw, top + fl, wall);
    const cy = top - Math.round(this.ceil * this.sy);
    s.rect(0, 0, w + 2 * mx, cy, ceiling);
    s.rect(0, top, w + 2 * mx, fl, floor);
    // the cut edges: a darker line where each wing meets the opening, a lit lip under the ceiling
    s.vline(mx - lw - 1, cy, top - cy, { sh: -1.2, atop: true });
    s.vline(mx + w + rw, cy, top - cy, { sh: -1.2, atop: true });
    s.hline(0, cy - 1, w + 2 * mx, { sh: 0.6, atop: true });
    s.hline(0, top, w + 2 * mx, { sh: 0.5, atop: true });
    return this;
  }
  done() { return this.b.done({ maxLevel: 6 }); }
}

// ---------------------------------------------------------------------------------------------------------
// Loose objects: every thing that can fall or break on its own is its OWN piece (src/destruct registers them one
// by one): 'sala-<material>-<thing>', with piece.loose = { material, breaks }. While a room paints (makeRoom,
// floors.js), loose() paints the thing on a small slab of its own instead of on the card, and the room places it
// a little in front of its card. Elsewhere (makeInterior, the shops' small interiors) it paints on the card.
// ---------------------------------------------------------------------------------------------------------

/** The materials of loose things and whether they break (glass shatters, a wrench does not). */
export const LOOSE_MATERIALS = Object.freeze({
  vidrio: { breaks: true }, ceramica: { breaks: true }, madera: { breaks: true }, papel: { breaks: true }, pantalla: { breaks: true },
  metal: { breaks: false }, plastico: { breaks: false }, tela: { breaks: false },
});

/** While a room paints: the loose things painted so far, [{ piece, x, y, card, dd }] (room units, bottom-left). */
let LOOSE = null;

/** A small slab painted with the same calls as a Card: room units, y up, origin at its bottom-left. */
class Item {
  constructor(name, w, h) { this.w = w; this.h = h; this.ceil = h; this.b = new Slab(name, w, h); this.s = this.b.s; this.room = true; }
  X(x) { return Math.round(x); }
  Y(y) { return this.h - Math.round(y) - 1; }
  span(y, h) { const a = Math.round(y), b = Math.max(a + (h >= 1 ? 1 : 0), Math.round(y + h)); return [this.h - b, b - a]; }
  r(x, y, w, h, m) { const [t, n] = this.span(y, h); if (n > 0) this.s.rect(this.X(x), t, Math.round(w), n, m); return this; }
  p(x, y, m) { this.s.px(this.X(x), this.Y(y), m); return this; }
  hl(x, y, len, m) { this.s.hline(this.X(x), this.Y(y), Math.round(len), m); return this; }
  vl(x, y, len, m) { const [t, n] = this.span(y, len); if (n > 0) this.s.rect(this.X(x), t, 1, n, m); return this; }
  ln(x0, y0, x1, y1, m) { this.s.line(this.X(x0), this.Y(y0), this.X(x1), this.Y(y1), m); return this; }
  text(str, x, y, m, align = 'center', font = FONT_TINY) { this.s.text(str, this.X(x), this.Y(y), { font, mat: m, align }); return this; }
  done() { return this.b.done({ maxLevel: 6 }); }
}

/**
 * Paint a thing that can fall on its own. In a room it goes on its own slab 'sala-<material>-<thing>' (placed dd
 * card-depth units in front of the card c); elsewhere straight on the card.
 * @param {Object} c  the card @param {string} material  one of LOOSE_MATERIALS @param {string} thing
 * @param {number} x @param {number} y  bottom-left of its box (room units) @param {number} w @param {number} h
 * @param {function(Object, number, number): void} paint  paints the thing with its box's bottom-left at (ox, oy)
 */
export function loose(c, material, thing, x, y, w, h, paint, dd = 2) {
  if (!LOOSE || !c.room || c instanceof Item) { paint(c, x, y); return; }
  const pad = 1, it = new Item('sala-' + material + '-' + thing, Math.ceil(w) + 2 * pad, Math.ceil(h) + 2 * pad);
  paint(it, pad, pad);
  const piece = it.done();
  piece.loose = { material, breaks: (LOOSE_MATERIALS[material] || { breaks: true }).breaks };
  LOOSE.push({ piece, x: Math.round(x) - pad, y: Math.round(y + (c.oy || 0)) - pad, w: it.w, card: c, dd });
}

// ---------------------------------------------------------------------------------------------------------
// Small painters (room coordinates)
// ---------------------------------------------------------------------------------------------------------

/** lit material: albedo c, emission c dimmed by k (interiors glow softly: the engine multiplies emission by 6) */
const lit = (c, k, h = 0, g = 0.2) => ({ c: mix(c, PAL.coat[0], 0.6), e: dim(c, Math.min(1, k * 2.1)), h, g });
/** a dark silhouette rim-lit by the room light G */
const sil = (G, k = 0.22, h = 1) => ({ c: PAL.coat[0], e: dim(G, k), h, g: 0.1 });

/** tiles on a wall area: joints in colour only */
function tiles(c, x, y, w, h, base, joint, size = 6, rnd) {
  // on the surface grid (regular joints whatever ROOM_SY is), bottom row of the area = a joint-free row
  const [t, n] = c.span(y, h), sx = c.X(x), s = c.s;
  s.rect(sx, t, Math.round(w), n, base);
  for (let r = t + n - size; r > t; r -= size) s.hline(sx, r, Math.round(w), joint);
  for (let xx = sx + size; xx < sx + w; xx += size) s.vline(xx, t, n, joint);
  if (rnd) for (let i = 0; i < Math.round((w * n) / 400); i++) {
    const tx = sx + size * rnd.int(0, Math.max(0, Math.floor(w / size) - 1)), ty = t + n - size * rnd.int(1, Math.max(1, Math.floor(n / size)));
    s.rect(tx + 1, ty + 1, size - 1, size - 1, { sh: rnd.pick([-0.4, 0.3, -0.7]), atop: true });
  }
}

/** a bottle standing at (x, y): a 2-level round stack, neck, cap, highlight */
function bottle(c, x, y, col, G, rnd) {
  loose(c, 'vidrio', 'botella', x - 2, y, 5, 11, (t, ox, oy) => bottleAt(t, ox + 2, oy, col, G, rnd), 1);
}
function bottleAt(c, x, y, col, G, rnd) {
  const hgt = rnd.int(7, 10), hw = rnd.pick([1, 1.5]);
  const R = [mix(col, '#000000', 0.5), mix(col, '#000000', 0.25), col, mix(col, '#ffffff', 0.3), mix(col, '#ffffff', 0.6)];
  revolve(c.s, c.X(x) + 0.5, c.Y(y + hgt - 4), c.Y(y), hw + 0.5, 2, 1, R.map((t) => t), { g: GLOSS.glass });
  c.r(x, y + hgt - 4, 1, 3, lit(R[2], 0.35, 2, GLOSS.glass)).p(x, y + hgt - 1, lit(R[3], 0.3, 2));
  c.p(x - (hw > 1 ? 1 : 0), y + 2, { e: dim(G, 0.9), atop: true });
}

/** a person seen from behind / the front: head, shoulders, torso, legs to the floor (or cut by `cut`) */
function person(c, cx, y0, hgt, m, o = {}) {
  const head = Math.round(hgt * 0.13), sh = Math.round(hgt * 0.24);
  const yHead = y0 + hgt - head;
  c.s.oval(c.X(cx - 3), c.Y(y0 + hgt - 1), 7, head + 1, m);
  c.r(cx - 7, yHead - sh, 15, sh, m).r(cx - 6, yHead - sh - 3, 13, 3, m);
  c.r(cx - 6, y0 + Math.round(hgt * 0.38), 13, yHead - sh - y0 - Math.round(hgt * 0.38), m);
  if (!o.seated) c.r(cx - 5, y0, 4, Math.round(hgt * 0.42), m).r(cx + 1, y0, 4, Math.round(hgt * 0.42), m);
  if (o.shirt) c.r(cx - 5, yHead - sh - 2, 11, sh - 1, o.shirt);
  if (o.rim) c.vl(cx - 7, yHead - sh, sh, o.rim).vl(cx - 4, yHead, head, o.rim);
}

/** a bar stool: round seat (a stack of 2 levels), chrome legs, a foot ring */
function stool(c, cx, seat, seatM, legM, ringM) {
  loose(c, 'metal', 'taburete', cx - 6, 0, 13, seat + 5, (t, ox) => stoolAt(t, ox + 6, seat, seatM, legM, ringM), 1);
}
function stoolAt(c, cx, seat, seatM, legM, ringM) {
  c.r(cx - 5, seat, 11, 3, seatM).r(cx - 4, seat + 3, 9, 1, seatM);
  c.hl(cx - 5, seat + 2, 11, { sh: 0.8, atop: true });
  c.ln(cx - 3, seat - 1, cx - 5, 0, legM).ln(cx + 3, seat - 1, cx + 5, 0, legM).vl(cx, 1, seat - 1, legM);
  c.hl(cx - 4, Math.round(seat * 0.33), 9, ringM);
}

/** a fluorescent tube on the ceiling (ceiling of this card) */
function tubeLamp(c, x, w, G) {
  loose(c, 'vidrio', 'fluorescente', x - 1, c.ceil - 4, w + 2, 4, (t, ox, oy) => {
    t.r(ox, oy + 1, w + 2, 3, { c: M.metalPale[1], e: dim(G[0], 0.4), h: 1, g: GLOSS.metal });
    t.r(ox + 1, oy, w, 1, { c: PAL.paper[4], e: G[3], h: 2, g: GLOSS.glass });
  }, 1);
}

/** a bare bulb on a cord */
function bulb(c, x, y, G) {
  c.vl(x, y + 3, c.ceil - y - 3, { c: IR[0], e: dim(G[0], 0.3), h: 1 });
  loose(c, 'vidrio', 'bombilla', x - 3, y - 3, 7, 7, (t, ox, oy) => {
    const bx = ox + 3, by = oy + 3;
    t.r(bx - 1, by + 2, 3, 2, { c: IR[1], e: dim(G[0], 0.3), h: 2 });
    ball(t.s, t.X(bx) + 0.5, t.Y(by) + 0.5, 2.2, 2, 2, [PAL.paper[2], PAL.paper[3], PAL.paper[4], PAL.paper[4]], { g: GLOSS.glass, e: [G[3], G[3]], flat: true });
  }, 1);
}

/** a framed poster / picture on a wall */
function poster(c, x, y, w, h, rnd, G, k = 0.25) {
  loose(c, 'papel', 'cartel', x - 1, y - 1, w + 2, h + 2, (t, ox, oy) => posterAt(t, ox + 1, oy + 1, w, h, rnd, G, k), 1);
}
function posterAt(c, x, y, w, h, rnd, G, k) {
  c.r(x - 1, y - 1, w + 2, h + 2, lit(M.wood[0], k * 0.6, 1));
  const cols = [PAL.neonRed[0], PAL.winAmber[1], PAL.denim[1], PAL.leaf[1], PAL.terracotta[1], PAL.paper[2]];
  c.r(x, y, w, h, lit(rnd.pick(cols), k, 1));
  c.r(x + 1, y + 1, w - 2, Math.round(h * 0.45), lit(rnd.pick(cols), k * 1.1, 1));
  if (h > 8) c.hl(x + 1, y + h - 3, w - 2, lit(PAL.paper[3], k, 1));
}

/** a menu / price board: board, frame, rows of tiny text */
function priceBoard(c, x, y, w, h, rows, board, ink, frame) {
  c.r(x - 1, y - 1, w + 2, h + 2, frame).r(x, y, w, h, board);
  rows.forEach((t, i) => c.text(t, x + 2, y + h - 2 - i * 6, ink, 'left'));
}

/** steam: a few pale emissive wisps (the scene adds the moving steam with the fx spot) */
function wisps(c, x, y, h, rnd, G) {
  for (let k = 0; k < 3; k++) {
    let px = x + rnd.int(-2, 2);
    for (let yy = y; yy < y + h; yy += 2) {
      px += rnd.pick([-1, 0, 0, 1]);
      if (rnd.chance(0.7)) c.p(px, yy, { c: mix(PAL.paper[3], G, 0.3), e: dim(PAL.paper[2], 0.32 * (1 - (yy - y) / h)), h: 3, g: 0.1 });
    }
  }
}

/** a blister pack (a phone case, a charger) on a peg board */
function pack(c, x, y, rnd, k = 0.3) {
  const col = rnd.pick([PAL.neonRed[1], PAL.denim[2], PAL.paper[3], PAL.coat[2], PAL.plasticYellow[1], PAL.leaf[1], PAL.neonMagenta[1], PAL.winCool[2]]);
  c.r(x, y, 5, 8, lit(mix(PAL.glass[2], PAL.paper[3], 0.5), k * 0.6, 2, GLOSS.plastic)).r(x + 1, y + 1, 3, 5, lit(col, k, 3, GLOSS.plastic)).p(x + 2, y + 7, lit(PAL.coat[0], 0.05, 3));
}

/** a lit screen showing the city at night: sky, towers, a few lit windows */
function cityScreen(c, x, y, w, h, rnd, lvl = 3) {
  c.r(x, y, w, h, { c: PAL.winCool[0], e: dim(PAL.winCool[1], 0.8), h: lvl, g: GLOSS.glass });
  for (let xx = x; xx < x + w - 1;) {
    const bw = Math.min(rnd.int(2, 4), x + w - xx), bh = rnd.int(3, Math.max(4, h - 4));
    c.r(xx, y, bw, bh, { c: PAL.coat[0], e: dim(PAL.winCool[0], 0.4), h: lvl, g: GLOSS.glass });
    for (let k = 0; k < Math.ceil((bw * bh) / 5); k++) c.p(xx + rnd.int(0, bw - 1), y + rnd.int(0, bh - 1), { e: rnd.pick([PAL.winAmber[2], PAL.neonWhite[2], PAL.winWarm[3]]), atop: true });
    xx += bw + rnd.int(0, 1);
  }
}

/** a monitor sz px wide with a pulse trace, bottom-left at (x, y) */
function monitor(c, x, y, sz, G, rnd) {
  loose(c, 'pantalla', 'monitor', x, y, sz, Math.max(8, Math.round(sz * 0.75)), (t, ox, oy) => monitorAt(t, ox, oy, sz, G, rnd), 1);
}
function monitorAt(c, x, y, sz, G, rnd) {
  const h = Math.max(8, Math.round(sz * 0.75));
  c.r(x, y, sz, h, lit(PAL.clothWhite[2], 0.14, 3, GLOSS.plastic)).r(x + 1, y + 1, sz - 2, h - 2, { c: PAL.coat[0], e: dim(PAL.neonCyan[0], 0.8), h: 4, g: GLOSS.glass });
  const ph = rnd.range(0, 3);
  for (let k = 0; k < sz - 4; k++) c.p(x + 2 + k, Math.min(y + h - 2, y + Math.round(h / 2) + Math.round(1.5 * Math.sin(k * 1.3 + ph)) + (k % 5 === 0 ? 2 : 0)), { e: G[2], atop: true });
}

/** a medical cart on castors with a monitor on top, 18 px wide */
function monitorCart(c, x, white, G, rnd) {
  c.r(x, 3, 18, 30, lit(white, 0.12, 2, GLOSS.plastic)).hl(x, 18, 18, lit(PAL.coat[2], 0.08, 3)).r(x + 2, 22, 14, 2, lit(M.metal[2], 0.15, 3));
  c.hl(x + 1, 2, 16, lit(M.metal[1], 0.1, 2)).p(x + 2, 1, lit(PAL.coat[0], 0.05, 2)).p(x + 15, 1, lit(PAL.coat[0], 0.05, 2));
  c.vl(x + 9, 33, 3, lit(M.metal[2], 0.15, 2));
  monitor(c, x + 1, 36, 16, G, rnd);
}

/** a sleeping capsule seen end-on: the shell, the porthole warm when someone is in */
function capsule(c, x, y, pw, ph, on) {
  const shell = mix(PAL.clothWhite[1], PAL.leaf[0], 0.2), sm = lit(shell, 0.12, 2, GLOSS.plastic);
  c.r(x, y, pw, ph, sm);
  c.r(x + 2, y + 2, pw - 4, ph - 4, on ? { c: mix(PAL.winWarm[1], PAL.coat[0], 0.3), e: dim(PAL.winWarm[2], 0.6), h: 3, g: GLOSS.glass } : lit(mix(PAL.coat[1], shell, 0.3), 0.06, 3, GLOSS.glass));
  c.p(x + 2, y + 2, sm).p(x + pw - 3, y + 2, sm).p(x + 2, y + ph - 3, sm).p(x + pw - 3, y + ph - 3, sm);
  c.r(x + 3, y + 3, pw - 6, 2, lit(PAL.paper[3], on ? 0.35 : 0.1, 4));
  if (on) c.p(x + Math.round(pw / 2), y + ph - 4, { c: PAL.paper[4], e: PAL.winWarm[3], h: 4 });
  c.hl(x + 1, y + ph - 1, pw - 2, lit(PAL.clothWhite[3], 0.2, 3));
}

/**
 * The thick frame of the opening, just behind the glass: a jamb at each side (none over the door), a bulkhead with
 * a strip light under it, a threshold. Room coordinates: ox0 .. ox1 = the opening, oh its height.
 */
function frameCard(kind, w, ox0, ox1, oh, door) {
  const c = new Card(kind + '-marco', w, 0);
  const jamb = lit(mix(PAL.coat[1], PAL.iron[1], 0.5), 0.06, 4, GLOSS.metal), edge = lit(PAL.iron[2], 0.12, 5, GLOSS.metal);
  const t = 5, bh = Math.max(6, Math.min(12, Math.round(oh * 0.1)));
  c.r(ox0, oh - bh, ox1 - ox0, bh, jamb).hl(ox0, oh - bh, ox1 - ox0, edge);
  c.hl(ox0 + 4, oh - bh, ox1 - ox0 - 8, { c: PAL.paper[4], e: dim(PAL.neonWhite[2], 0.45), h: 5, g: GLOSS.glass });
  for (let x = ox0 + 6; x < ox1 - 6; x += 18) c.vl(x, oh - bh + 2, bh - 3, { sh: -0.6, atop: true });
  if (door.x0 > ox0 + t + 1) c.r(ox0, 0, t, oh - bh, jamb).vl(ox0 + t - 1, 0, oh - bh, edge);
  if (door.x1 < ox1 - t - 1) c.r(ox1 - t, 0, t, oh - bh, jamb).vl(ox1 - t, 0, oh - bh, edge);
  c.r(ox0, 0, ox1 - ox0, 2, lit(M.stone[2], 0.08, 3, GLOSS.stone));
  return c;
}

/**
 * The upper storey of a two-storey slot for the kinds that paint only one: the upper wall with shelves of boxes on
 * the back card, a storage mezzanine (slab edge, railing, boxes, a ladder on the right) at mid depth, a bulb.
 */
function loft(kind, cards, w, H, rnd, lights, ctx) {
  const up = 92;
  const bk = cards.reduce((a, c) => (c.d > a.d ? c : a));
  bk.r(0, up - 6, w, H - up + 6, lit(mix(PAL.coat[1], PAL.wood[1], 0.3), 0.1));
  for (let y = up + 12; y < H - 14; y += 22) {
    bk.r(2, y - 2, w - 4, 2, lit(M.wood[1], 0.18, 2, GLOSS.wood));
    for (let x = 4; x < w - 8; x += rnd.int(7, 11)) bk.r(x, y, rnd.int(5, 8), rnd.int(5, 12), lit(rnd.pick([PAL.paper[2], PAL.terracotta[1], M.wood[2], PAL.denim[1]]), 0.14, 3));
  }
  const d = Math.round(bk.d * 0.55);
  const gl = new Card(kind + '-altillo', w, d);
  gl.r(0, up - 6, w, 6, lit(M.metal[1], 0.12, 3, GLOSS.metal)).hl(0, up - 1, w, lit(M.metal[3], 0.25, 4));
  gl.hl(0, up + 20, w - 14, lit(M.metalPale[2], 0.25, 4, GLOSS.metal)).hl(0, up + 10, w - 14, lit(M.metalPale[2], 0.2, 4));
  for (let x = 2; x < w - 14; x += 14) gl.vl(x, up, 20, lit(M.metalPale[2], 0.2, 4));
  for (let x = 6; x < w - 30; x += rnd.int(16, 26)) gl.r(x, up, rnd.int(8, 12), rnd.int(6, 12), lit(rnd.pick([M.wood[1], PAL.paper[2], PAL.terracotta[1]]), 0.14, 3));
  const lx = w - 11;
  gl.vl(lx, 0, up + 22, lit(M.metalPale[2], 0.2, 4)).vl(lx + 7, 0, up + 22, lit(M.metalPale[2], 0.2, 4));
  for (let y = 5; y < up + 20; y += 6) gl.hl(lx, y, 8, lit(M.metalPale[3], 0.25, 4));
  bulb(gl, Math.round(w * 0.4), H - 18, GLOWS.warm);
  cards.push(gl);
  ctx.levels.push({ floorY: up, d, x0: 0, x1: w - 13 });
  ctx.stairs.push({ x0: lx - 1, x1: lx + 8, fromY: 0, toY: up, d });
  ctx.spots.push({ x: 0.35, d, y: up, pose: 'de pie' });
  lights.push([gl, w * 0.4, H - 20, { color: LIGHT.warm, intensity: 0.8, radius: 90, dz: -4, tag: 'lamp' }]);
}

// ---------------------------------------------------------------------------------------------------------
// The interiors
// ---------------------------------------------------------------------------------------------------------

const KINDS = {
  // ------------------------------------------------------------------------------------------- BAR DE BARRIO
  // zinc bar with stools, a back bar of bottles over magenta LED strips, tiled walls, bulbs and a ceiling fan,
  // an old TV in the corner, a kitchen door lit teal
  bar(w, rnd, lights) {
    const W = GLOWS.warm, MG = PAL.neonMagenta, CY = PAL.neonCyan;
    const tile = lit(mix(PAL.tileWhite[2], PAL.winWarm[1], 0.55), 0.17, 0, GLOSS.tile);
    const joint = lit(mix(PAL.tileWhite[0], PAL.winWarm[0], 0.5), 0.1);
    const ceilM = lit(mix(PAL.coat[1], PAL.winWarm[0], 0.3), 0.12);
    const floorM = lit(mix(PAL.coat[1], PAL.terracotta[0], 0.35), 0.1, 0, 0.5);
    const wingM = (k) => lit(mix(PAL.tileWhite[1], PAL.winWarm[0], 0.45), k, 0, GLOSS.tile);
    const out = [];

    // back wall
    const bk = new Card('bar-fondo', w, 58);
    tiles(bk, -bk.mx, 0, w + 2 * bk.mx, CEIL, tile, joint, 6, rnd);
    bk.r(-bk.mx, CEIL, w + 2 * bk.mx, bk.top, ceilM).r(-bk.mx, -bk.fl, w + 2 * bk.mx, bk.fl, floorM);
    bk.r(-bk.mx, 0, w + 2 * bk.mx, 10, lit(mix(PAL.tileWhite[1], PAL.coat[1], 0.5), 0.12));   // dado of darker tiles
    const dx = Math.round(w * 0.78);
    bk.r(dx, 0, 20, 58, lit(PAL.coat[1], 0.1, 1)).r(dx + 2, 0, 16, 55, lit(mix(CY[0], CY[1], 0.4), 0.45, 0));   // kitchen door, teal light
    bk.r(dx + 2, 50, 16, 5, lit(CY[2], 0.7, 0));
    poster(bk, Math.round(w * 0.12), 50, 13, 17, rnd, W[1]);
    poster(bk, Math.round(w * 0.5) - 8, 64, 16, 11, rnd, W[1]);
    tubeLamp(bk, Math.round(w * 0.32), Math.round(w * 0.36), PAL.winCool);
    out.push(bk);

    // shelves of the back bar
    const sh = new Card('bar-estantes', w, 42);
    sh.shell(wingM(0.2), ceilM, floorM);
    const s0 = Math.round(w * 0.24), s1 = Math.round(w * 0.74);
    for (const y of [44, 57]) {
      sh.r(s0, y - 2, s1 - s0, 2, lit(M.wood[1], 0.25, 2, GLOSS.wood));
      sh.r(s0 + 1, y - 3, s1 - s0 - 2, 1, { c: MG[1], e: MG[2], h: 2, g: GLOSS.glass });
      for (let x = s0 + 2; x < s1 - 2; x += rnd.int(3, 4)) bottle(sh, x, y, rnd.pick([PAL.winAmber[1], PAL.leaf[0], PAL.wood[1], PAL.winGreen[1], PAL.paper[2], PAL.brick[1]]), MG[2], rnd);
    }
    // glasses on a lower shelf
    sh.r(s0, 37, s1 - s0, 1, lit(M.metalPale[2], 0.3, 2));
    for (let x = s0 + 2; x < s1 - 4; x += 3) sh.r(x, 38, 2, 3, lit(mix(PAL.glass[2], MG[1], 0.2), 0.3, 2, GLOSS.glass));
    // wall shelf on the left, a chalk menu, the TV on its bracket
    for (const y of [52, 63]) {
      sh.r(-4, y - 2, Math.round(w * 0.16) + 4, 2, lit(M.wood[1], 0.22, 2, GLOSS.wood)).r(-4, y - 3, Math.round(w * 0.16) + 3, 1, { c: MG[1], e: MG[2], h: 2 });
      for (let x = -2; x < Math.round(w * 0.16) - 1; x += 3) bottle(sh, x, y, rnd.pick([PAL.winAmber[1], PAL.leaf[0], PAL.wood[1]]), MG[2], rnd);
    }
    priceBoard(sh, Math.round(w * 0.78) - 8, 46, 26, 22, [toGlyphs('NAMA') + '5', toGlyphs('SAKE') + '6', toGlyphs('YAKI') + '4'], lit('#24302a', 0.08, 1), { c: PAL.paper[3], e: dim(PAL.paper[2], 0.35), h: 2 }, lit(M.wood[1], 0.2, 1));
    const tvx = w - 20;
    sh.r(tvx + 6, 70, 2, 8, lit(IR[1], 0.1, 1)).r(tvx - 2, 68, 18, 2, lit(IR[1], 0.1, 2));
    sh.r(tvx - 3, 70, 20, 14, lit(PAL.coat[1], 0.12, 3)).r(tvx - 1, 72, 13, 10, { c: PAL.winCool[1], e: PAL.winCool[2], h: 4, g: GLOSS.glass });
    sh.r(tvx + 13, 73, 2, 6, lit(PAL.coat[2], 0.15, 3));
    for (let j = 0; j < 3; j++) sh.hl(tvx, 74 + j * 3, rnd.int(5, 11), { e: PAL.winCool[3], atop: true });
    out.push(sh);

    // the bartender and the coffee machine
    const st = new Card('bar-camarero', w, 28);
    st.shell(wingM(0.18), ceilM, floorM);
    const bx = Math.round(w * rnd.range(0.38, 0.62));
    person(st, bx, 0, 70, sil(W[1], 0.2), { shirt: lit(mix(PAL.clothWhite[1], W[1], 0.3), 0.07, 2), rim: { e: dim(MG[1], 0.7), atop: true } });
    st.r(Math.round(w * 0.1), 38, 16, 13, lit(M.metalPale[1], 0.25, 3, GLOSS.metal)).r(Math.round(w * 0.1) + 2, 46, 12, 3, lit(M.metalPale[3], 0.35, 4, GLOSS.metal));
    st.r(Math.round(w * 0.1) + 4, 40, 2, 4, lit(IR[1], 0.1, 4)).r(Math.round(w * 0.1) + 9, 40, 2, 4, lit(IR[1], 0.1, 4));
    bulb(st, Math.round(w * 0.2), 70, W);
    bulb(st, Math.round(w * 0.82), 70, W);
    // the ceiling fan: hub and two blades seen edge-on
    const fx = Math.round(w * 0.55);
    st.vl(fx, 76, 8, lit(IR[1], 0.1, 1)).r(fx - 2, 73, 5, 3, lit(IR[1], 0.12, 2));
    st.r(fx - 20, 74, 18, 1, lit(M.wood[1], 0.2, 2)).r(fx + 3, 74, 18, 1, lit(M.wood[1], 0.2, 2));
    out.push(st);

    // the zinc counter: front panels, top, taps, the tapas case, customers on the stools
    const ct = new Card('bar-barra', w, 14);
    ct.shell(wingM(0.15), ceilM, floorM);
    const ZN = M.metalPale.map((c) => mix(c, PAL.winWarm[1], 0.3));
    const c0 = 2, c1 = w - 6, top = 40;
    ct.r(c0, 0, c1 - c0, top, lit(ZN[1], 0.09, 2, GLOSS.metal));
    for (let x = c0 + Math.round((c1 - c0) / 4); x < c1 - 4; x += Math.round((c1 - c0) / 4)) ct.vl(x, 4, top - 8, lit(ZN[0], 0.18, 2)).vl(x + 1, 4, top - 8, lit(ZN[2], 0.25, 2));
    ct.r(c0 - 2, top, c1 - c0 + 4, 3, lit(ZN[2], 0.22, 4, GLOSS.metal)).hl(c0 - 2, top + 2, c1 - c0 + 4, lit(ZN[4], 0.32, 4));
    ct.r(c0, 0, c1 - c0, 3, lit(PAL.coat[1], 0.08, 2));
    ct.hl(c0, 6, c1 - c0, lit(M.brass[3], 0.4, 4, GLOSS.metal));                                  // foot rail
    for (let x = c0 + 4; x < c1; x += 16) ct.vl(x, 4, 2, lit(M.brass[2], 0.3, 4));
    const tx = Math.round(w * 0.55);
    ct.r(tx - 4, top + 3, 9, 2, lit(ZN[3], 0.45, 5)).vl(tx, top + 5, 9, lit(ZN[4], 0.5, 5));
    ct.r(tx - 6, top + 12, 13, 2, lit(ZN[4], 0.5, 5, GLOSS.metal));
    for (const k of [-5, 0, 5]) ct.r(tx + k, top + 14, 1, 5, lit(PAL.coat[0], 0.1, 6)).p(tx + k, top + 19, lit(PAL.neonRed[1], 0.4, 6));
    const vx = Math.round(w * 0.12);
    ct.r(vx, top + 3, 30, 13, lit(mix(PAL.glass[2], W[2], 0.4), 0.45, 3, GLOSS.glass)).r(vx, top + 15, 30, 1, lit(W[3], 0.8, 4));
    for (let x = vx + 2; x < vx + 28; x += 6) ct.r(x, top + 5, 5, 2, lit(rnd.pick([PAL.winAmber[2], PAL.terracotta[2], PAL.albero[2]]), 0.6, 4));
    for (let x = vx + 34; x < c1 - 4; x += rnd.int(9, 15)) if (Math.abs(x - tx) > 8) ct.r(x, top + 3, 2, 4, lit(PAL.winAmber[2], 0.55, 4, GLOSS.glass)).p(x, top + 7, lit(PAL.paper[4], 0.4, 4));
    // customers on the stools, their backs to the street
    const seats = [];
    for (let x = 10; x < w - 8; x += rnd.int(19, 25)) seats.push(x);
    for (const x of seats) if (rnd.chance(0.45)) person(ct, x, 30, 46, sil(W[1], 0.16, 4), { seated: true, rim: { e: dim(rnd.pick([MG[1], CY[1], W[2]]), 0.7), atop: true } });
    out.push(ct);

    // stools in front of the counter
    const fr = new Card('bar-taburetes', w, 0);
    fr.shell(wingM(0.12), ceilM, floorM);
    for (const x of seats) stool(fr, x, 30, lit(M.wood[1], 0.22, 4, GLOSS.wood), lit(M.metalPale[1], 0.08, 2, GLOSS.metal), lit(M.metalPale[2], 0.1, 3));
    out.push(fr);

    lights.push([bk, w * 0.5, CEIL - 6, { color: LIGHT.warm, intensity: 1.5, radius: 120, dz: -30, tag: 'lamp' }]);
    lights.push([bk, w * 0.86, 30, { color: LIGHT.cyan, intensity: 0.5, radius: 60, dz: -6, tag: 'lamp' }]);
    lights.push([sh, w * 0.5, 40, { color: LIGHT.magenta, intensity: 0.7, radius: 70, dz: -6, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- BARRA DE FIDEOS
  // a steel counter with stools, the cook in front of steaming pots under the hood, ladles hanging, bowls and
  // jars on shelves, menu boards, a small red shrine, the pink ABIERTO neon, red paper lanterns, a teal tube
  fideos(w, rnd, lights) {
    const T = PAL.winCool, R = PAL.neonRed, PK = PAL.neonMagenta;
    const tile = lit(mix(PAL.tileWhite[2], PAL.winWarm[1], 0.45), 0.15, 0, GLOSS.tile);
    const joint = lit(mix(PAL.tileWhite[0], PAL.coat[1], 0.4), 0.09);
    const ceilM = lit(mix(PAL.coat[1], PAL.winWarm[0], 0.25), 0.1);
    const floorM = lit(mix(PAL.coat[1], PAL.stone[0], 0.4), 0.1, 0, 0.6);
    const wingM = (k) => lit(mix(PAL.tileWhite[1], PAL.winWarm[0], 0.5), k, 0, GLOSS.tile);
    const ST = M.metalPale.map((c) => mix(c, PAL.winWarm[1], 0.22));
    const out = [];

    const bk = new Card('fideos-fondo', w, 58);
    tiles(bk, -bk.mx, 0, w + 2 * bk.mx, CEIL, tile, joint, 5, rnd);
    bk.r(-bk.mx, CEIL, w + 2 * bk.mx, bk.top, ceilM).r(-bk.mx, -bk.fl, w + 2 * bk.mx, bk.fl, floorM);
    // grease and age: darker stains rising from the stove
    for (let i = 0; i < 5; i++) bk.r(rnd.int(0, Math.round(w * 0.4)), rnd.int(30, 60), rnd.int(4, 12), rnd.int(6, 20), { sh: -0.6, atop: true });
    // menu boards high on the wall
    const mw = Math.min(40, Math.round(w * 0.3));
    priceBoard(bk, Math.round(w * 0.5) - mw - 1, 64, mw, 16, [toGlyphs('RAMEN') + ' 8', toGlyphs('UDON') + ' 7', toGlyphs('GYOZA') + ' 6'], lit(PAL.paper[3], 0.3, 1), { c: R[0], e: dim(R[0], 0.4), h: 2 }, lit(M.wood[0], 0.2, 1));
    priceBoard(bk, Math.round(w * 0.5) + 1, 64, mw, 16, [toGlyphs('SOPA') + ' 6', toGlyphs('ARROZ') + ' 5', toGlyphs('TE') + ' 2'], lit(PAL.paper[3], 0.3, 1), { c: R[0], e: dim(R[0], 0.4), h: 2 }, lit(M.wood[0], 0.2, 1));
    // the shrine: a red box with a tiny flame
    const shx = Math.round(w * 0.66);
    bk.r(shx, 44, 12, 14, lit(R[0], 0.35, 1)).r(shx + 2, 46, 8, 9, lit(mix(R[0], R[1], 0.5), 0.6, 1)).p(shx + 5, 49, { c: PAL.paper[4], e: PAL.neonAmber[3], h: 2 }).p(shx + 6, 49, { c: PAL.paper[4], e: R[2], h: 2 });
    bk.r(shx - 1, 43, 14, 1, lit(M.wood[1], 0.3, 2));
    // exhaust fan
    bk.r(Math.round(w * 0.5) + 2, 44, 12, 12, lit(ST[1], 0.18, 1)).s.circle(bk.X(Math.round(w * 0.5) + 8), bk.Y(50), 4, lit(ST[0], 0.15, 1));
    tubeLamp(bk, Math.round(w * 0.3), Math.round(w * 0.4), T);
    out.push(bk);

    // the kitchen wall: hood, ladles, shelves of bowls and jars, the ABIERTO neon
    const sh = new Card('fideos-cocina', w, 42);
    sh.shell(wingM(0.18), ceilM, floorM);
    const hx0 = -2, hx1 = Math.round(w * 0.34);
    sh.s.poly([sh.X(hx0), sh.Y(CEIL - 4), sh.X(hx1), sh.Y(CEIL - 4), sh.X(hx1 + 6), sh.Y(58), sh.X(hx0 - 2), sh.Y(58)], lit(ST[2], 0.25, 3, GLOSS.metal));
    sh.hl(hx0 - 2, 58, hx1 - hx0 + 8, lit(ST[4], 0.5, 4)).hl(hx0 - 2, 59, hx1 - hx0 + 8, lit(ST[1], 0.2, 4));
    for (let x = hx0 + 2; x < hx1 + 2; x += 3) sh.hl(x, 59 + ((x >> 1) & 1), 2, lit(ST[0], 0.15, 3));
    for (let x = 4; x < hx1 - 2; x += rnd.int(5, 7)) {                                            // ladles and strainers
      sh.vl(x, 44, 12, lit(ST[3], 0.35, 4, GLOSS.metal));
      if (rnd.chance(0.5)) sh.s.circle(sh.X(x), sh.Y(43), 2, lit(ST[2], 0.3, 4, GLOSS.metal)); else sh.r(x - 1, 42, 3, 2, lit(ST[2], 0.3, 4));
    }
    const s0 = Math.round(w * 0.38), s1 = Math.round(w * 0.62);
    for (const y of [50, 60]) {
      sh.r(s0, y - 2, s1 - s0, 2, lit(ST[2], 0.3, 2, GLOSS.metal));
      for (let x = s0 + 1; x < s1 - 5; x += rnd.int(6, 8)) {
        if (y === 60) { sh.r(x, y, 4, rnd.int(4, 6), lit(rnd.pick([PAL.winAmber[1], R[0], PAL.leaf[1], PAL.paper[2]]), 0.4, 3, GLOSS.glass)); sh.hl(x, y + 5, 4, lit(R[1], 0.4, 3)); }
        else for (let k = 0; k < rnd.int(2, 4); k++) sh.r(x, y + k * 2, 6, 2, lit(k & 1 ? PAL.paper[3] : PAL.paper[4], 0.35, 3));
      }
    }
    neonText(sh.s, '営業中', sh.X(Math.round(w * 0.82)), sh.Y(70), { color: 'magenta', level: 4, align: 'center' });
    // bowls on a wall bracket at the right
    const rx = w - Math.round(w * 0.14);
    sh.r(rx, 54, Math.round(w * 0.14) + 4, 2, lit(ST[2], 0.3, 2));
    for (let k = 0; k < 5; k++) sh.r(rx + 2, 56 + k * 2, 9, 2, lit(k & 1 ? PAL.paper[3] : PAL.paper[4], 0.35, 3));
    out.push(sh);

    // the cook, the stove with its pots and the steam
    const st = new Card('fideos-cocinero', w, 28);
    st.shell(wingM(0.15), ceilM, floorM);
    const sx1 = Math.round(w * 0.34);
    st.r(-2, 0, sx1 + 2, 34, lit(ST[1], 0.1, 3, GLOSS.metal)).r(-2, 34, sx1 + 2, 2, lit(ST[2], 0.22, 4, GLOSS.metal));
    st.r(2, 8, sx1 - 8, 16, lit(ST[0], 0.15, 3)).hl(2, 22, sx1 - 8, lit(ST[3], 0.3, 4));
    for (let x = 4; x < sx1 - 6; x += 5) st.p(x, 28, lit(PAL.neonRed[1], 0.5, 4));
    // pots: drums of 3 levels with rims, lids, steam
    let px = 2;
    for (let k = 0; k < 3 && px < sx1 - 6; k++) {
      const pw = rnd.int(9, 14), ph = rnd.int(8, 12);
      revolve(st.s, st.X(px + pw / 2), st.Y(36 + ph), st.Y(36), pw / 2, 3, 2, ST, { g: GLOSS.metal });
      st.hl(px - 1, 36 + ph, pw + 2, lit(ST[4], 0.5, 6));
      wisps(st, px + (pw >> 1), 38 + ph, 26, rnd, PAL.winWarm[2]);
      px += pw + 3;
    }
    const cx = Math.round(w * rnd.range(0.5, 0.62));
    person(st, cx, 0, 70, sil(PAL.winWarm[1], 0.18), { shirt: lit(mix(PAL.paper[2], PAL.winWarm[1], 0.3), 0.1, 2) });
    st.hl(cx - 3, 40, 7, lit(PAL.paper[4], 0.3, 3)).vl(cx, 36, 4, lit(PAL.paper[4], 0.3, 3));       // apron strings
    // prep counter on the right with a steel bowl and a bottle
    const px0 = Math.round(w * 0.7);
    st.r(px0, 0, w - px0 + 2, 36, lit(ST[1], 0.1, 3, GLOSS.metal)).r(px0, 36, w - px0 + 2, 2, lit(ST[2], 0.22, 4));
    st.r(px0 + 4, 38, 10, 3, lit(ST[3], 0.4, 4)).r(px0 + 18, 38, 2, 8, lit(PAL.leaf[0], 0.35, 4, GLOSS.glass));
    out.push(st);

    // the counter with bowls, chopsticks, sauces
    const ct = new Card('fideos-barra', w, 14);
    ct.shell(wingM(0.13), ceilM, floorM);
    const c0 = Math.round(w * 0.2), c1 = Math.round(w * 0.74), top = 38;
    ct.r(c0, 0, c1 - c0, top, lit(ST[1], 0.09, 2, GLOSS.metal)).r(c0 - 2, top, c1 - c0 + 4, 3, lit(ST[2], 0.2, 4, GLOSS.metal)).hl(c0 - 2, top + 2, c1 - c0 + 4, lit(ST[3], 0.28, 4));
    for (let x = c0 + 10; x < c1 - 4; x += 12) ct.vl(x, 3, top - 6, lit(ST[0], 0.15, 2));
    ct.r(c0, 0, c1 - c0, 3, lit(PAL.coat[1], 0.08, 2));
    for (let x = c0 + 3; x < c1 - 8; x += rnd.int(10, 16)) {
      const k = rnd.int(0, 2);
      if (k === 0) ct.r(x, top + 3, 8, 3, lit(PAL.paper[4], 0.4, 5)).hl(x + 1, top + 5, 6, lit(R[1], 0.4, 5));
      else if (k === 1) ct.r(x, top + 3, 4, 6, lit(M.wood[2], 0.3, 5)).vl(x + 1, top + 9, 4, lit(M.woodPale[3], 0.4, 5)).vl(x + 2, top + 9, 3, lit(M.woodPale[3], 0.4, 5));
      else ct.r(x, top + 3, 2, 7, lit(rnd.pick([R[0], PAL.leaf[0], PAL.wood[1]]), 0.4, 5, GLOSS.glass)).p(x, top + 10, lit(PAL.paper[4], 0.4, 5));
    }
    // a bin and a crate of bottles at the sides
    ct.r(4, 0, 10, 14, lit(ST[1], 0.18, 3, GLOSS.metal)).r(3, 14, 12, 2, lit(ST[3], 0.3, 4));
    ct.r(w - 18, 0, 15, 12, lit(PAL.leaf[0], 0.18, 3)).hl(w - 18, 6, 15, lit(PAL.leaf[1], 0.2, 4));
    out.push(ct);

    // stools and the red lanterns hanging just inside the opening
    const fr = new Card('fideos-taburetes', w, 0);
    fr.shell(wingM(0.1), ceilM, floorM);
    for (let x = c0 + 8; x < c1 - 4; x += Math.max(14, Math.round((c1 - c0) / 4))) stool(fr, x, 28, lit(R[0], 0.2, 4, GLOSS.paint), lit(PAL.coat[2], 0.12, 2), lit(PAL.coat[3], 0.12, 3));
    for (const lx of [6, w - 7]) {
      fr.vl(lx, 66, CEIL - 66, lit(IR[0], 0.1, 1));
      ball(fr.s, fr.X(lx) + 0.5, fr.Y(58) + 0.5, 5, 3, 3, [R[0], R[0], R[1], R[2], R[3]], { g: GLOSS.cloth, e: [dim(R[1], 0.7), R[1], R[2]], ry: 7 });
      fr.r(lx - 3, 65, 7, 1, lit(PAL.coat[0], 0.1, 6)).r(lx - 3, 51, 7, 1, lit(PAL.coat[0], 0.1, 6)).vl(lx, 47, 4, lit(PAL.albero[2], 0.3, 6));
    }
    out.push(fr);

    lights.push([bk, w * 0.5, CEIL - 6, { color: LIGHT.cyan, intensity: 0.9, radius: 110, dz: -30, tag: 'lamp' }]);
    lights.push([st, w * 0.2, 50, { color: LIGHT.warm, intensity: 0.9, radius: 80, dz: -4, tag: 'lamp' }]);
    lights.push([fr, 6, 58, { color: LIGHT.red, intensity: 0.6, radius: 60, dz: -4, tag: 'lamp', flicker: null }]);
    lights.push([fr, w - 7, 58, { color: LIGHT.red, intensity: 0.6, radius: 60, dz: -4, tag: 'lamp', flicker: null }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- TALLER DE ELECTRÓNICA
  // a workbench under a pegboard of phones, screwdrivers and cable coils, old CRT monitors, a magnifier lamp with a
  // teal ring, a warm desk lamp, a lit green circuit board, labelled parts boxes, cables everywhere, a cold tube
  taller(w, rnd, lights) {
    const T = PAL.winCool, GR = PAL.neonGreen, WA = GLOWS.warm;
    const wallM = lit(mix(PAL.tileWhite[1], PAL.verdigris[0], 0.35), 0.12, 0, 0.3);
    const ceilM = lit(mix(PAL.coat[1], PAL.verdigris[0], 0.3), 0.08);
    const floorM = lit(mix(PAL.coat[1], PAL.stone[0], 0.5), 0.08, 0, 0.5);
    const wingM = (k) => lit(mix(PAL.tileWhite[0], PAL.verdigris[0], 0.4), k, 0, 0.3);
    const beige = mix(PAL.paper[2], PAL.stone[1], 0.4);
    const crt = (c, x, y, sz, h = 3) => {
      c.r(x, y, sz + 4, sz, lit(beige, 0.16, h, GLOSS.plastic)).r(x + 2, y + 2, sz - 2, sz - 4, { c: mix(T[1], GR[0], 0.3), e: dim(mix(T[2], GR[1], 0.3), 0.75), h: h + 1, g: GLOSS.glass });
      c.hl(x + 3, y + sz - 4, sz - 5, { e: T[3], atop: true }).r(x + sz, y + 2, 2, 3, lit(PAL.coat[2], 0.1, h));
    };
    const out = [];

    const bk = new Card('taller-fondo', w, 58);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    bk.r(-bk.mx, CEIL, w + 2 * bk.mx, bk.top, ceilM).s.rect(0, bk.top, bk.b.w, bk.fl, floorM);
    for (let i = 0; i < 6; i++) bk.r(rnd.int(-bk.mx, w + bk.mx), rnd.int(10, 70), rnd.int(8, 20), rnd.int(6, 16), { sh: rnd.pick([-0.5, 0.3]), atop: true });
    tubeLamp(bk, Math.round(w * 0.3), Math.round(w * 0.4), T);
    out.push(bk);

    // pegboard and the shelves of junk
    const sh = new Card('taller-panel', w, 42);
    sh.shell(wingM(0.14), ceilM, floorM);
    const p0 = Math.round(w * 0.25), p1 = Math.round(w * 0.75);
    sh.r(p0, 38, p1 - p0, 30, lit(mix(PAL.wood[1], PAL.albero[1], 0.4), 0.16, 1));
    for (let y = 40; y < 68; y += 3) for (let x = p0 + 1; x < p1; x += 3) sh.p(x, y, lit(PAL.coat[0], 0.04, 1));
    for (let x = p0 + 4; x < p1 - 4; x += rnd.int(5, 7)) {
      const k = rnd.int(0, 2);
      if (k === 0) sh.r(x, 55, 3, 7, lit(rnd.pick([PAL.coat[2], PAL.paper[3], PAL.coat[1]]), 0.2, 3, GLOSS.plastic)).r(x, 58, 3, 3, { c: T[1], e: dim(T[2], 0.6), h: 4, g: GLOSS.glass });
      else if (k === 1) sh.vl(x, 42, 9, lit(rnd.pick([PAL.neonRed[1], PAL.plasticYellow[1], PAL.denim[1], PAL.leaf[1]]), 0.3, 3)).vl(x, 51, 4, lit(M.metalPale[3], 0.3, 3));
      else sh.s.circle(sh.X(x), sh.Y(58), 3, lit(PAL.rubber[0], 0.1, 3), true);
    }
    for (const [x0, x1] of [[-6, p0 - 4], [p1 + 4, w + 6]]) {
      for (const y of [46, 62]) {
        sh.r(x0, y - 2, x1 - x0, 2, lit(M.wood[1], 0.18, 2));
        for (let x = x0 + 1; x < x1 - 5; x += rnd.int(6, 9)) sh.r(x, y, rnd.int(5, 7), rnd.int(4, 6), lit(rnd.pick([beige, PAL.coat[2], M.metal[2]]), 0.16, 3, GLOSS.plastic)).p(x + 1, y + 1, lit(rnd.pick([GR[1], PAL.neonRed[1], PAL.neonAmber[1]]), 0.8, 4));
      }
    }
    crt(sh, p0 - 2, 70, 12); crt(sh, p1 - 14, 70, 12);
    crt(sh, Math.round(w * 0.48), 70, 10);
    for (const x of [p0 - 8, p1 + 6]) for (let k = 0; k < 4; k++) sh.ln(x + k * 2, 76, x + k * 2 + rnd.int(-3, 3), 40 + rnd.int(0, 10), lit(rnd.pick([PAL.rubber[0], PAL.neonRed[0], PAL.coat[1]]), 0.12, 2));
    out.push(sh);

    // things standing on the bench: CRTs, the magnifier lamp, the desk lamp, the glowing board
    const st = new Card('taller-banco', w, 26);
    st.shell(wingM(0.12), ceilM, floorM);
    crt(st, Math.round(w * 0.08), 38, 18, 2);
    crt(st, Math.round(w * 0.72), 38, 18, 2);
    const bx = Math.round(w * 0.42);
    st.r(bx - 2, 38, 30, 4, { c: GR[0], e: dim(GR[1], 0.8), h: 3, g: GLOSS.plastic });
    for (let x = bx; x < bx + 26; x += 3) st.p(x, 40, { c: GR[2], e: GR[2], h: 4 });
    const mx = Math.round(w * 0.36);
    st.ln(mx - 6, 38, mx, 52, lit(M.metalPale[2], 0.2, 3)).s.circle(st.X(mx + 3), st.Y(53), 4, { c: T[2], e: T[2], h: 4, g: GLOSS.glass }, true);
    st.p(mx + 3, 53, { c: T[1], e: dim(T[3], 0.8), h: 4 });
    const lx = Math.round(w * 0.62);
    st.ln(lx + 8, 38, lx + 6, 50, lit(PAL.coat[2], 0.1, 3)).ln(lx + 6, 50, lx, 48, lit(PAL.coat[2], 0.1, 3)).r(lx - 4, 45, 6, 3, lit(PAL.coat[2], 0.12, 4)).hl(lx - 4, 44, 6, { c: PAL.paper[4], e: WA[3], h: 5 });
    out.push(st);

    // the workbench and the parts boxes under it
    const ct = new Card('taller-mesa', w, 14);
    ct.shell(wingM(0.1), ceilM, floorM);
    ct.r(2, 34, w - 4, 3, lit(M.wood[1], 0.18, 3, GLOSS.wood)).hl(2, 36, w - 4, lit(M.wood[3], 0.25, 4));
    ct.r(4, 0, Math.round(w * 0.25), 34, lit(PAL.coat[2], 0.08, 2));
    for (let y = 4; y < 32; y += 8) ct.hl(5, y + 6, Math.round(w * 0.25) - 2, lit(PAL.coat[3], 0.1, 3)).r(Math.round(w * 0.12), y + 3, 4, 1, lit(M.metalPale[3], 0.2, 3));
    ct.vl(Math.round(w * 0.3), 0, 34, lit(PAL.coat[1], 0.06, 2)).vl(w - 6, 0, 34, lit(PAL.coat[1], 0.06, 2));
    const labels = [toGlyphs('RESIST'), toGlyphs('CONDEN'), toGlyphs('TRANSI')];
    const bw = Math.round((w * 0.6) / 3) - 2;
    for (let i = 0; i < 3; i++) for (const y of [18, 6]) {
      const x = Math.round(w * 0.34) + i * (bw + 2);
      ct.r(x, y, bw, 10, lit(mix(PAL.glass[2], PAL.paper[2], 0.4), 0.12, 2, GLOSS.plastic)).r(x + 2, y + 6, bw - 4, 3, lit(PAL.paper[3], 0.2, 3));
      if (y === 18) ct.text(labels[i].slice(0, Math.max(2, Math.floor((bw - 4) / 4))), x + bw / 2, y + 8, { c: PAL.coat[0], e: 0, h: 3 });
    }
    for (let k = 0; k < 3; k++) ct.ln(rnd.int(10, w - 10), 34, rnd.int(10, w - 10), rnd.int(4, 20), lit(rnd.pick([PAL.neonRed[0], PAL.rubber[0]]), 0.2, 3));
    out.push(ct);

    const fr = new Card('taller-cajas', w, 0);
    fr.shell(wingM(0.08), ceilM, floorM);
    fr.r(Math.round(w * 0.5), 0, 22, 12, lit(mix(PAL.glass[2], PAL.paper[2], 0.4), 0.12, 3, GLOSS.plastic)).r(Math.round(w * 0.5) + 3, 4, 16, 4, lit(PAL.paper[3], 0.2, 4));
    fr.text(toGlyphs('PANT'), Math.round(w * 0.5) + 11, 7, { c: PAL.coat[0], e: 0, h: 4 });
    fr.r(Math.round(w * 0.5) + 3, 12, 14, 3, { c: GR[0], e: dim(GR[1], 0.5), h: 4 });
    fr.r(Math.round(w * 0.76), 0, 20, 11, lit(mix(PAL.glass[2], PAL.paper[2], 0.4), 0.12, 3, GLOSS.plastic)).r(Math.round(w * 0.76) + 4, 4, 12, 4, lit(PAL.paper[3], 0.2, 4));
    fr.r(6, 0, 16, 9, lit(M.woodPale[1], 0.14, 3));
    out.push(fr);

    lights.push([bk, w * 0.5, CEIL - 6, { color: LIGHT.cyan, intensity: 0.9, radius: 110, dz: -30, tag: 'lamp' }]);
    lights.push([st, w * 0.6, 44, { color: LIGHT.warm, intensity: 0.8, radius: 60, dz: -3, tag: 'lamp' }]);
    lights.push([st, w * 0.46, 40, { color: LIGHT.green, intensity: 0.5, radius: 50, dz: -3, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- RECREATIVOS
  // two rows of arcade cabinets receding into the room, patterned carpet, purple and cyan tubes on the ceiling,
  // posters, the RECREATIVOS board over the change counter at the back with the attendant
  recreativos(w, rnd, lights) {
    const PU = PAL.neonViolet, CY = PAL.neonCyan, MG = PAL.neonMagenta;
    const wallM = lit(mix(PAL.coat[1], PU[0], 0.3), 0.1);
    const ceilM = lit(mix(PAL.coat[1], PU[0], 0.35), 0.1);
    const carpet = lit(mix(PAL.coat[0], PU[0], 0.35), 0.08, 0, 0.1);
    const wingM = (k) => lit(mix(PAL.coat[2], PU[0], 0.35), k);
    const SCR = [CY, MG, PAL.neonAmber, PAL.neonGreen, PAL.neonRed, PU];
    const cab = (c, x, cw, h, lvl, k = 0.85) => {
      const S = rnd.pick(SCR), body = rnd.pick([PAL.coat[0], PAL.coat[1], mix(PAL.coat[0], PAL.neonRed[0], 0.3)]);
      c.r(x, 0, cw, h, lit(body, 0.1, lvl)).r(x + 1, h - 8, cw - 2, 6, { c: S[0], e: dim(S[1], k), h: lvl + 1, g: GLOSS.glass });
      c.r(x + 2, Math.round(h * 0.5), cw - 4, Math.round(h * 0.28), { c: S[0], e: dim(S[2], k), h: lvl + 1, g: GLOSS.glass });
      for (let k = 0; k < 3; k++) c.p(x + rnd.int(3, cw - 4), Math.round(h * 0.52) + rnd.int(1, Math.max(1, Math.round(h * 0.25) - 2)), { e: rnd.pick([PAL.paper[4], S[3]]), atop: true });
      c.r(x - 1, Math.round(h * 0.42), cw + 2, 3, lit(body, 0.14, lvl + 2)).p(x + 3, Math.round(h * 0.45), lit(PAL.neonRed[2], 0.9, lvl + 3)).p(x + cw - 4, Math.round(h * 0.45), lit(PAL.neonAmber[2], 0.9, lvl + 3));
      c.r(x + Math.round(cw / 2) - 2, 10, 4, 5, lit(PAL.coat[2], 0.1, lvl + 1)).p(x + Math.round(cw / 2), 13, { c: PAL.neonRed[1], e: PAL.neonRed[2], h: lvl + 2 });
      c.vl(x, 2, h - 4, { e: dim(S[1], 0.5), atop: true });
    };
    const floorPattern = (c) => {
      const f = c.fl;
      c.s.rect(0, c.top, c.b.w, f, carpet);
      for (let i = 0; i < Math.round(c.b.w * f / 14); i++) c.s.px(rnd.int(0, c.b.w - 1), c.top + rnd.int(0, Math.max(0, f - 1)), { c: rnd.pick([MG[0], CY[0], PAL.neonAmber[0], PU[0]]), e: 0, h: 0 });
    };
    const out = [];

    const bk = new Card('recreativos-fondo', w, 64);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    bk.r(-bk.mx, CEIL, w + 2 * bk.mx, bk.top, ceilM);
    floorPattern(bk);
    const bw = Math.min(56, Math.round(w * 0.5));
    bk.r(Math.round(w / 2 - bw / 2), 58, bw, 12, lit(PAL.plasticYellow[1], 0.4, 1)).r(Math.round(w / 2 - bw / 2) - 1, 57, bw + 2, 1, lit(PAL.coat[0], 0.05, 1));
    bk.text(toGlyphs('RECREATIVOS').slice(0, Math.floor(bw / 4.4)), w / 2, 67, { c: PAL.coat[0], e: 0, h: 2 });
    for (let i = 0; i < 4; i++) poster(bk, rnd.int(-bk.mx + 4, w + bk.mx - 16), rnd.int(30, 60), rnd.int(9, 13), rnd.int(12, 17), rnd, PU[1], 0.3);
    bk.r(Math.round(w * 0.5) - 14, 0, 28, 26, lit(PAL.coat[2], 0.12, 2)).r(Math.round(w * 0.5) - 14, 26, 28, 2, lit(M.metalPale[2], 0.2, 3));
    person(bk, Math.round(w * 0.5), 0, 46, sil(CY[1], 0.25, 1), { seated: true });
    bk.r(Math.round(w * 0.5) - 4, 0, 8, 26, lit(PAL.coat[2], 0.12, 2));
    tubeLamp(bk, Math.round(w * 0.3), Math.round(w * 0.4), CY);
    out.push(bk);

    // the rows: at each depth one cabinet on the left and one on the right, nearer = further out
    const depths = [48, 34, 20, 6];
    depths.forEach((d, i) => {
      const c = new Card('recreativos-fila' + i, w, d);
      c.shell(wingM(0.1 + 0.03 * i), ceilM, carpet);
      floorPattern(c);
      const cw = 14 + i * 2, h = 50 + i * 4;
      const off = Math.round(w * (0.1 + 0.1 * (3 - i)) * 0.5);
      const k = 0.85 - 0.12 * i;                   // the nearer the row, the more the light falls off towards the glass
      // a row of cabinets on each side of the aisle; wide rooms get as many as fit
      const n = Math.max(1, Math.floor((w * 0.34) / (cw + 3)));
      for (let j = 0; j < n; j++) {
        cab(c, off - 6 + j * (cw + 3), cw, h, 2, k);
        cab(c, w - off - cw + 6 - j * (cw + 3), cw, h, 2, k);
      }
      if (i === 1) { c.r(Math.round(w * 0.42), 22, 7, 2, lit(PAL.neonRed[0], 0.3, 3)).vl(Math.round(w * 0.42) + 3, 0, 22, lit(M.metalPale[2], 0.2, 2)); }
      // ceiling tubes alternating purple / cyan
      const tc = i & 1 ? CY : PU;
      c.r(Math.round(w * (i & 1 ? 0.58 : 0.12)), CEIL - 3, Math.round(w * 0.3), 1, { c: PAL.paper[4], e: tc[2], h: 2, g: GLOSS.glass });
      out.push(c);
    });
    lights.push([bk, w * 0.5, CEIL - 6, { color: LIGHT.cyan, intensity: 0.8, radius: 110, dz: -30, tag: 'lamp' }]);
    lights.push([out[out.length - 1], w * 0.2, CEIL - 4, { color: LIGHT.violet, intensity: 1.0, radius: 90, dz: -2, tag: 'lamp' }]);
    lights.push([out[2], w * 0.7, CEIL - 4, { color: LIGHT.cyan, intensity: 0.8, radius: 80, dz: -2, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- LAVANDERÍA
  // a row of front-loaders with clothes tumbling behind the portholes, a dryer and a vending machine, notices on the
  // cream wall, white tubes, a warm doorway at the back, white plastic chairs and a folding table, steam
  lavanderia(w, rnd, lights) {
    const WH = PAL.neonWhite, WA = GLOWS.warm;
    const wallM = lit(mix(PAL.plaster[2], PAL.winCool[1], 0.25), 0.14, 0, 0.3);
    const ceilM = lit(mix(PAL.plaster[1], PAL.winCool[0], 0.35), 0.12);
    const floorM = lit(mix(PAL.plaster[1], PAL.stone[0], 0.5), 0.12, 0, 0.7);
    const wingM = (k) => lit(mix(PAL.plaster[1], PAL.winCool[0], 0.3), k, 0, 0.3);
    const white = mix(PAL.clothWhite[2], PAL.winCool[1], 0.2);
    const washer = (c, x, y, sz) => {
      c.r(x, y, sz, sz + 8, lit(white, 0.16, 2, GLOSS.plastic)).r(x, y + sz + 4, sz, 4, lit(mix(white, PAL.coat[2], 0.3), 0.12, 3));
      c.p(x + 2, y + sz + 6, { c: PAL.neonRed[1], e: PAL.neonRed[2], h: 3 }).hl(x + sz - 8, y + sz + 6, 5, { c: PAL.coat[1], e: dim(PAL.neonGreen[1], 0.5), h: 3 });
      const cx = c.X(x + sz / 2), cy = c.Y(y + sz / 2 + 1);
      c.s.circle(cx, cy, sz * 0.38, lit(M.metalPale[2], 0.2, 4, GLOSS.metal));
      c.s.circle(cx, cy, sz * 0.38 - 1.5, { c: mix(PAL.glass[1], PAL.denim[1], 0.4), e: dim(PAL.winCool[1], 0.4), h: 3, g: GLOSS.glass });
      for (let k = 0; k < 4; k++) c.s.px(cx + rnd.int(-2, 2), cy + rnd.int(0, 2), { c: rnd.pick([PAL.neonRed[0], PAL.denim[1], PAL.paper[3], PAL.leaf[1]]), e: 0, h: 3 });
      c.s.px(cx - 2, cy - 2, { e: PAL.paper[3], atop: true });
    };
    const chair = (c, x, flip) => {
      const m = lit(mix(PAL.clothWhite[2], PAL.paper[2], 0.3), 0.18, 3, GLOSS.plastic);
      c.r(x, 16, 14, 3, m).ln(x + 1, 15, x, 0, m).ln(x + 12, 15, x + 13, 0, m).ln(x + (flip ? 13 : 1), 18, x + (flip ? 14 : 0), 34, m);
      c.r(x + (flip ? 0 : 2), 22, 12, 2, m).ln(x + (flip ? 1 : 13), 19, x + (flip ? 1 : 13), 24, m);
    };
    const out = [];

    const bk = new Card('lavanderia-fondo', w, 58);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    bk.r(-bk.mx, CEIL, w + 2 * bk.mx, bk.top, ceilM).s.rect(0, bk.top, bk.b.w, bk.fl, floorM);
    for (let i = 0; i < 5; i++) bk.r(rnd.int(-bk.mx, w + bk.mx), rnd.int(10, 76), rnd.int(10, 26), rnd.int(6, 18), { sh: rnd.pick([-0.4, 0.25]), atop: true });
    const dx = Math.round(w * 0.76);
    bk.r(dx, 0, 16, 56, lit(PAL.coat[1], 0.08, 1)).r(dx + 2, 0, 12, 53, lit(mix(WA[1], PAL.plaster[2], 0.3), 0.55, 0)).p(dx + 8, 46, { c: PAL.paper[4], e: WA[3], h: 1 });
    for (let i = 0; i < 4; i++) { const x = rnd.int(Math.round(w * 0.2), Math.round(w * 0.65)); bk.r(x, rnd.int(50, 66), 9, 11, lit(PAL.paper[3], 0.25, 1)); }
    bk.r(Math.round(w * 0.4), 60, 18, 9, lit(PAL.paper[3], 0.3, 1)).hl(Math.round(w * 0.4) + 2, 66, 14, lit(PAL.neonRed[0], 0.3, 1));
    tubeLamp(bk, Math.round(w * 0.2), Math.round(w * 0.6), WH);
    out.push(bk);

    // the row of machines along the back
    const sh = new Card('lavanderia-maquinas', w, 42);
    sh.shell(wingM(0.14), ceilM, floorM);
    const sz = 18, n = Math.max(2, Math.min(4, Math.floor((w * 0.6) / (sz + 1))));
    const x0 = Math.round(w * 0.5 - (n * (sz + 1)) / 2);
    for (let i = 0; i < n; i++) washer(sh, x0 + i * (sz + 1), 0, sz);
    sh.r(x0, 26, sz + 8, 12, lit(white, 0.15, 2, GLOSS.plastic)).r(x0 + 3, 29, sz, 5, lit(mix(white, PAL.coat[2], 0.4), 0.1, 3));      // the dryer on top
    sh.r(x0 + 2 * (sz + 1), 26, 8, 4, lit(PAL.denim[1], 0.15, 3)).r(x0 + 2 * (sz + 1) + 10, 26, 6, 5, lit(PAL.paper[3], 0.2, 3));
    const vx = Math.round(w * 0.12);
    sh.r(vx, 0, 16, 46, lit(white, 0.15, 2, GLOSS.plastic)).r(vx + 2, 26, 12, 16, { c: PAL.winAmber[0], e: dim(PAL.winAmber[2], 0.6), h: 3, g: GLOSS.glass });
    for (let k = 0; k < 3; k++) sh.r(vx + 3 + k * 4, 18, 3, 3, { c: PAL.denim[1], e: dim(PAL.neonBlue[1], 0.6), h: 3 });
    for (let k = 0; k < 3; k++) wisps(sh, Math.round(w * (0.35 + 0.15 * k)), 60, 22, rnd, WH[1]);
    tubeLamp(sh, Math.round(w * 0.15), Math.round(w * 0.7), WH);
    out.push(sh);

    // a side washer and the folding table
    const st = new Card('lavanderia-mesa', w, 24);
    st.shell(wingM(0.12), ceilM, floorM);
    washer(st, -4, 0, 22);
    const tx = Math.round(w * 0.62);
    st.r(tx, 26, 26, 2, lit(PAL.paper[2], 0.18, 3)).ln(tx + 4, 25, tx + 20, 0, lit(PAL.coat[2], 0.08, 2)).ln(tx + 20, 25, tx + 4, 0, lit(PAL.coat[2], 0.08, 2));
    st.r(tx + 4, 28, 12, 3, lit(PAL.denim[1], 0.15, 4)).r(tx + 6, 31, 9, 2, lit(PAL.neonRed[0], 0.15, 4));
    out.push(st);

    const fr = new Card('lavanderia-sillas', w, 6);
    fr.shell(wingM(0.1), ceilM, floorM);
    chair(fr, Math.round(w * 0.14), false);
    chair(fr, Math.round(w * 0.74), true);
    out.push(fr);

    lights.push([bk, w * 0.5, CEIL - 6, { color: LIGHT.white, intensity: 1.2, radius: 120, dz: -30, tag: 'lamp' }]);
    lights.push([bk, w * 0.8, 40, { color: LIGHT.warm, intensity: 0.6, radius: 50, dz: -4, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- FARMACIA DE GUARDIA
  // white shelving to the ceiling full of boxes and bottles, side shelving in front, the white counter with its green
  // band, the night hatch and a screen, a green LED cross on the back wall, cold light everywhere
  farmacia(w, rnd, lights) {
    const GR = PAL.neonGreen, WH = PAL.neonWhite;
    const white = mix(PAL.clothWhite[2], PAL.winCool[1], 0.25);
    const wallM = lit(mix(PAL.clothWhite[1], PAL.winCool[1], 0.3), 0.18, 0, 0.3);
    const ceilM = lit(mix(PAL.clothWhite[1], PAL.winCool[0], 0.3), 0.16);
    const floorM = lit(mix(PAL.clothWhite[1], PAL.stone[0], 0.3), 0.14, 0, 0.7);
    const wingM = (k) => lit(mix(PAL.clothWhite[1], PAL.winCool[0], 0.25), k, 0, 0.3);
    const BOX = [PAL.paper[3], PAL.denim[2], PAL.neonRed[1], PAL.leaf[1], PAL.plasticYellow[1], PAL.neonCyan[1], PAL.clothWhite[3], PAL.neonMagenta[1]];
    const shelving = (c, x0, x1, y0, rows, lvl) => {
      c.r(x0, y0, x1 - x0, rows * 11 + 2, lit(white, 0.2, lvl, GLOSS.plastic));
      for (let r = 0; r < rows; r++) {
        const y = y0 + 2 + r * 11;
        c.r(x0 + 1, y, x1 - x0 - 2, 9, lit(mix(white, PAL.coat[2], 0.35), 0.12, lvl));
        for (let x = x0 + 2; x < x1 - 3;) {
          const bw = rnd.int(2, 4), bh = rnd.int(4, 8);
          c.r(x, y, bw, bh, lit(rnd.pick(BOX), 0.3, lvl + 1, GLOSS.plastic));
          if (bw > 2) c.hl(x, y + bh - 2, bw, lit(PAL.paper[4], 0.3, lvl + 1));
          x += bw + (rnd.chance(0.2) ? 2 : 0);
        }
        c.hl(x0, y, x1 - x0, lit(PAL.paper[4], 0.3, lvl + 1));
      }
    };
    const out = [];

    const bk = new Card('farmacia-fondo', w, 58);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    bk.r(-bk.mx, CEIL, w + 2 * bk.mx, bk.top, ceilM).s.rect(0, bk.top, bk.b.w, bk.fl, floorM);
    shelving(bk, Math.round(w * 0.18), Math.round(w * 0.82), 34, 4, 1);
    const cx = Math.round(w * 0.1), cy = 66;
    bk.r(cx - 2, cy - 6, 5, 13, { c: GR[0], e: GR[2], h: 2, g: GLOSS.glass }).r(cx - 6, cy - 2, 13, 5, { c: GR[0], e: GR[2], h: 2, g: GLOSS.glass });
    tubeLamp(bk, Math.round(w * 0.25), Math.round(w * 0.5), WH);
    out.push(bk);

    // side shelving that stands nearer, on both sides
    const sh = new Card('farmacia-estanterias', w, 36);
    sh.shell(wingM(0.16), ceilM, floorM);
    shelving(sh, -8, Math.round(w * 0.14), 4, 6, 2);
    shelving(sh, Math.round(w * 0.86), w + 8, 4, 6, 2);
    out.push(sh);

    // the counter with its green band, the hatch, the screen
    const ct = new Card('farmacia-mostrador', w, 18);
    ct.shell(wingM(0.14), ceilM, floorM);
    const c0 = Math.round(w * 0.2), c1 = Math.round(w * 0.8), top = 36;
    ct.r(c0, 0, c1 - c0, top, lit(white, 0.14, 2, GLOSS.plastic)).r(c0, top - 5, c1 - c0, 3, { c: GR[0], e: dim(GR[1], 0.35), h: 3 }).r(c0, 0, c1 - c0, 3, { c: GR[0], e: dim(GR[0], 0.3), h: 3 });
    ct.r(c0 - 2, top, c1 - c0 + 4, 2, lit(white, 0.22, 4, GLOSS.plastic));
    const hx = Math.round((c0 + c1) / 2) - 8;
    ct.r(hx, 14, 16, 7, lit(M.metalPale[2], 0.18, 3, GLOSS.metal)).r(hx + 2, 16, 12, 3, lit(PAL.coat[0], 0.05, 3));
    const sx = Math.round(w * 0.32);
    ct.r(sx, top + 2, 12, 9, lit(PAL.coat[1], 0.1, 4)).r(sx + 1, top + 3, 10, 7, { c: PAL.winCool[1], e: PAL.winCool[2], h: 5, g: GLOSS.glass }).r(sx + 5, top, 2, 2, lit(PAL.coat[1], 0.1, 4));
    for (let x = c0 + Math.round((c1 - c0) * 0.6); x < c1 - 4; x += rnd.int(4, 6)) ct.r(x, top + 2, 3, rnd.int(3, 6), lit(rnd.pick(BOX), 0.3, 4));
    out.push(ct);

    const fr = new Card('farmacia-expositor', w, 4);
    fr.shell(wingM(0.12), ceilM, floorM);
    shelving(fr, -6, Math.round(w * 0.12), 0, 3, 3);
    fr.r(Math.round(w * 0.42), 0, Math.round(w * 0.16), 2, lit(PAL.coat[1], 0.06, 1));              // the door mat
    out.push(fr);

    lights.push([bk, w * 0.5, CEIL - 6, { color: LIGHT.white, intensity: 1.4, radius: 130, dz: -30, tag: 'lamp' }]);
    lights.push([bk, w * 0.1, 66, { color: LIGHT.green, intensity: 0.6, radius: 60, dz: -4, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- KIOSCO DE MÓVILES
  // 1.5 m wide and packed to the ceiling: peg boards of phone cases in blister packs on the back wall and on racks
  // against both side walls, the TV with a city view, the seller on a stool at his work desk between two low glass
  // counters, a スマホ neon box, a rail of packs hanging from the lintel, a bare bulb, a teal tube, cables
  kiosco(w, rnd, lights, ctx) {
    const top = 86, lin = Math.min(top, ctx.lintel || top), CY = PAL.neonCyan, WA = GLOWS.warm;
    const board = lit(mix(PAL.wood[2], PAL.coat[1], 0.35), 0.13, 1, GLOSS.wood);
    const out = [];
    const bk = new Card('kiosco-fondo', w, 64, { ceil: top });
    bk.s.rect(0, 0, bk.b.w, bk.b.h, lit(mix(PAL.wood[1], PAL.coat[1], 0.5), 0.08));
    bk.r(0, 0, w, top, board);
    for (let y = 4; y < top - 10; y += 10) for (let x = 2; x < w - 5; x += 6) if (rnd.chance(0.8)) pack(bk, x, y, rnd, 0.26);
    const tw = Math.min(36, w - 12), tx = Math.round((w - tw) / 2);
    bk.r(tx - 2, 32, tw + 4, 22, lit(PAL.coat[0], 0.04, 2));
    loose(bk, 'pantalla', 'tele', tx - 2, 32, tw + 4, 22, (t, ox, oy) => { t.r(ox, oy, tw + 4, 22, lit(PAL.coat[0], 0.04, 2)); cityScreen(t, ox + 2, oy + 2, tw, 18, rnd); });
    for (let x = 1; x < w - 7; x += rnd.int(8, 12)) bk.r(x, top - 7, rnd.int(6, 9), 6, lit(rnd.pick([PAL.paper[2], PAL.terracotta[1], M.wood[2]]), 0.12, 2));
    out.push(bk);
    // racks against both side walls, the neon box over the middle, cables under the ceiling
    const rk = new Card('kiosco-estantes', w, 44, { ceil: top });
    const rw = Math.max(9, Math.round(w * 0.26));
    for (const x0 of [0, w - rw]) {
      rk.r(x0, 0, rw, top, board).vl(x0 ? x0 : rw - 1, 0, top, lit(M.wood[3], 0.2, 2));
      for (let y = 4; y < top - 8; y += 10) for (let x = x0 + 1; x < x0 + rw - 4; x += 6) pack(rk, x, y, rnd, 0.32);
    }
    const nx = Math.round(w / 2);
    rk.r(nx - 15, lin - 16, 30, 13, lit(PAL.coat[0], 0.05, 3));
    neonText(rk.s, 'スマホ', rk.X(nx), rk.Y(lin - 5), { font: FONT_SMALL, color: 'magenta', level: 4, align: 'center' });
    for (let k = 0; k < 6; k++) rk.ln(rnd.int(0, w), top, rnd.int(0, w), top - rnd.int(4, 12), lit(PAL.rubber[0], 0.05, 2));
    out.push(rk);
    // the seller at his work desk: a laptop, a phone opened on the mat, the bulb over his head
    const st = new Card('kiosco-vendedor', w, 24, { ceil: top });
    const sx = Math.round(w / 2);
    person(st, sx, 0, 62, sil(CY[1], 0.22), { seated: true, shirt: lit(PAL.denim[1], 0.1, 2), rim: { e: dim(CY[1], 0.6), atop: true } });
    st.r(sx - 14, 0, 28, 26, lit(M.wood[1], 0.12, 2, GLOSS.wood)).r(sx - 15, 26, 30, 2, lit(M.wood[3], 0.2, 3));
    loose(st, 'pantalla', 'portatil', sx + 4, 28, 9, 6, (t, ox, oy) => t.r(ox, oy, 9, 6, lit(PAL.coat[1], 0.1, 4)).r(ox + 1, oy + 1, 7, 4, { c: PAL.winCool[1], e: PAL.winCool[2], h: 5, g: GLOSS.glass }));
    loose(st, 'plastico', 'movil', sx - 12, 28, 6, 3, (t, ox, oy) => t.r(ox, oy, 6, 2, lit(M.metal[2], 0.2, 4)).p(ox + 4, oy + 2, lit(PAL.neonRed[1], 0.5, 5)));
    bulb(st, Math.max(4, Math.round(w * 0.2)), top - 14, WA);
    out.push(st);
    // two low glass counters full of chargers, packs on their fronts, price tags
    const ct = new Card('kiosco-mostrador', w, 10, { ceil: top });
    const cw = Math.max(10, Math.round(w * 0.36));
    for (const [x0, x1] of [[0, cw], [w - cw, w]]) {
      ct.r(x0, 0, x1 - x0, 28, lit(mix(PAL.wood[1], PAL.coat[1], 0.2), 0.12, 2, GLOSS.wood));
      ct.r(x0, 28, x1 - x0, 7, lit(mix(PAL.glass[2], CY[0], 0.3), 0.25, 3, GLOSS.glass)).hl(x0, 35, x1 - x0, lit(M.metalPale[3], 0.3, 4));
      for (let x = x0 + 2; x < x1 - 4; x += 5) ct.r(x, 29, 3, 4, lit(rnd.pick([PAL.coat[2], PAL.paper[3], PAL.neonMagenta[1]]), 0.35, 4, GLOSS.glass));
      for (let y = 4; y < 24; y += 10) for (let x = x0 + 1; x < x1 - 4; x += 6) pack(ct, x, y, rnd, 0.3);
      for (let x = x0 + 1; x < x1 - 6; x += rnd.int(7, 10)) ct.r(x, 36, rnd.int(5, 7), rnd.int(4, 8), lit(rnd.pick([PAL.paper[3], PAL.clothWhite[2], PAL.coat[2]]), 0.2, 4));
    }
    ct.r(1, 44, 17, 7, lit(PAL.paper[3], 0.3, 5)).text('¥980', 9, 50, { c: PAL.neonRed[0], e: 0, h: 6 });
    out.push(ct);
    // a rail of packs hanging from the lintel, loose cables
    const fr = new Card('kiosco-colgados', w, 2, { ceil: top });
    fr.hl(0, lin - 2, w, lit(M.metal[2], 0.2, 2, GLOSS.metal));
    for (let x = 2; x < w - 5; x += 6) if (rnd.chance(0.75)) { fr.vl(x + 2, lin - 5, 3, lit(M.metal[1], 0.1, 2)); pack(fr, x, lin - 13, rnd, 0.35); }
    for (let k = 0; k < 3; k++) { const x = rnd.int(2, w - 2); fr.ln(x, lin, x + rnd.int(-6, 6), lin - rnd.int(12, 26), lit(PAL.rubber[0], 0.05, 2)); }
    out.push(fr);
    ctx.spots.push({ x: 0.5, d: 24, pose: 'sentado' }, { x: 0.5, d: 4, pose: 'cliente' });
    lights.push([rk, w * 0.5, top - 3, { color: LIGHT.cyan, intensity: 0.9, radius: 80, dz: -4, tag: 'lamp' }]);
    lights.push([st, w * 0.2, top - 16, { color: LIGHT.warm, intensity: 0.7, radius: 60, dz: -2, tag: 'lamp' }]);
    lights.push([bk, w * 0.5, 42, { color: LIGHT.cool, intensity: 0.5, radius: 45, dz: -6, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- CLÍNICA
  // narrow and deep: the back room door, a curtain and a small shelf of spare hands at the back, carts with
  // monitors at both sides, the reclining chair under the operating lamp on its ceiling arm, an IV stand, a peg
  // panel of prosthetic arms and a cabinet of jars against the walls, the red neon cross and the 医院 box
  clinica(w, rnd, lights, ctx) {
    const top = 86, lin = Math.min(top, ctx.lintel || top), RD = PAL.neonRed, GR = PAL.neonGreen;
    const white = mix(PAL.clothWhite[2], PAL.verdigris[1], 0.25);
    const plastic = (k, h) => lit(white, k, h, GLOSS.plastic);
    const out = [];
    const bk = new Card('clinica-fondo', w, 72, { ceil: top });
    bk.s.rect(0, 0, bk.b.w, bk.b.h, lit(mix(PAL.tileWhite[1], PAL.verdigris[0], 0.35), 0.12, 0, 0.3));
    tiles(bk, 0, 0, w, 30, lit(mix(PAL.tileWhite[1], PAL.verdigris[1], 0.3), 0.12, 0, GLOSS.tile), lit(PAL.coat[1], 0.06), 6, rnd);
    const cx0 = Math.round(w * 0.62), cw = Math.round(w * 0.3);
    bk.r(cx0, 0, cw, top - 10, lit(mix(PAL.paper[2], PAL.verdigris[1], 0.3), 0.12, 1, GLOSS.cloth)).hl(cx0 - 2, top - 10, cw + 4, lit(M.metalPale[2], 0.2, 2));
    for (let x = cx0 + 2; x < cx0 + cw; x += 3) bk.vl(x, 2, top - 14, lit(PAL.paper[1], 0.08, 1));
    const dx = Math.round(w * 0.3);
    bk.r(dx, 0, 18, 58, lit(PAL.coat[1], 0.06, 1)).r(dx + 2, 0, 14, 55, lit(PAL.coat[0], 0.03, 0)).r(dx + 13, 26, 2, 4, lit(M.metalPale[3], 0.2, 2));
    bk.r(4, 54, Math.round(w * 0.2), 2, plastic(0.18, 2));
    for (let x = 6; x < Math.round(w * 0.2); x += 5) bk.r(x, 56, 3, rnd.int(6, 10), lit(rnd.pick([M.metal[2], PAL.paper[2], PAL.coat[2]]), 0.15, 2));
    tubeLamp(bk, Math.round(w * 0.3), Math.round(w * 0.4), PAL.neonWhite);
    out.push(bk);
    // carts with monitors at both sides
    const md = new Card('clinica-carros', w, 50, { ceil: top });
    monitorCart(md, 2, white, GR, rnd);
    monitorCart(md, w - 20, white, GR, rnd);
    out.push(md);
    // the chair, the operating lamp, the IV stand
    const ch = new Card('clinica-sillon', w, 30, { ceil: top });
    const cx = Math.round(w * 0.52), seat = lit(mix(PAL.clothWhite[2], PAL.coat[2], 0.2), 0.16, 3, GLOSS.plastic);
    ch.r(cx - 14, 0, 28, 3, plastic(0.12, 2)).r(cx - 4, 3, 8, 12, lit(M.metal[2], 0.12, 2, GLOSS.metal));
    ch.r(cx - 16, 15, 28, 6, seat).r(cx + 8, 19, 7, 24, seat).r(cx + 9, 43, 6, 6, lit(PAL.clothWhite[3], 0.16, 4));
    for (let k = 0; k < 4; k++) ch.r(cx - 18 - k * 3, 14 - k * 3, 4, 4, seat);
    ch.hl(cx - 14, 26, 12, lit(M.metalPale[2], 0.2, 4)).vl(cx - 14, 21, 5, lit(M.metalPale[2], 0.2, 4));
    ch.vl(cx, 72, top - 72, lit(M.metalPale[2], 0.15, 2)).ln(cx, 72, cx - 14, 64, lit(M.metalPale[2], 0.15, 3));
    ch.r(cx - 24, 60, 20, 4, lit(M.metalPale[3], 0.25, 4, GLOSS.metal));
    for (let k = 0; k < 4; k++) ch.p(cx - 22 + k * 5, 60, { c: PAL.paper[4], e: PAL.neonWhite[3], h: 5 });
    const iv = Math.max(6, Math.round(w * 0.22));
    ch.vl(iv, 0, 62, lit(M.metalPale[2], 0.15, 2)).r(iv - 3, 0, 7, 1, lit(M.metal[1], 0.1, 2)).r(iv - 2, 54, 4, 7, lit(mix(PAL.glass[2], PAL.leaf[1], 0.3), 0.3, 3, GLOSS.glass));
    out.push(ch);
    // against the walls: the peg panel of arms over a cabinet of jars (left), a tall cabinet with a monitor (right)
    const sd = new Card('clinica-paredes', w, 14, { ceil: top });
    const lw = Math.max(12, Math.round(w * 0.24));
    sd.r(0, 32, lw, 40, lit(mix(PAL.tileWhite[1], PAL.coat[1], 0.3), 0.1, 1));
    for (let x = 2; x < lw - 4; x += 7) {
      sd.vl(x + 2, 66, 5, lit(M.metal[2], 0.15, 2)).r(x, 42, 5, 24, lit(rnd.pick([PAL.coat[2], PAL.paper[2], M.metal[2]]), 0.18, 3, GLOSS.metal));
      sd.r(x - 1, 36, 7, 6, lit(M.metal[1], 0.15, 3)).r(x + 1, 50, 3, 2, lit(RD[0], 0.3, 4));
    }
    sd.r(0, 0, lw + 2, 28, plastic(0.12, 2)).r(0, 28, lw + 4, 2, plastic(0.18, 3));
    for (let y = 7; y < 28; y += 7) sd.hl(1, y, lw, lit(PAL.coat[2], 0.08, 3)).r(Math.round(lw / 2), y + 2, 3, 1, lit(M.metalPale[3], 0.2, 3));
    for (let x = 1; x < lw; x += 4) { const jh = rnd.int(4, 7); loose(sd, 'vidrio', 'bote', x, 30, 3, jh, (t, ox, oy) => t.r(ox, oy, 3, jh, lit(mix(PAL.glass[2], PAL.albero[1], 0.4), 0.22, 4, GLOSS.glass)), 1); }
    const rx = w - Math.max(12, Math.round(w * 0.2));
    sd.r(rx, 0, w - rx, 40, plastic(0.12, 2));
    for (let y = 8; y < 40; y += 8) sd.hl(rx + 1, y, w - rx - 2, lit(PAL.coat[2], 0.08, 3));
    monitor(sd, rx + 1, 42, Math.min(14, w - rx - 4), GR, rnd);
    out.push(sd);
    // the red cross and the 医院 box hanging away from the door
    const fr = new Card('clinica-cruz', w, 2, { ceil: top });
    const doorC = ctx.door ? (ctx.door.x0 + ctx.door.x1) / 2 : w / 2;
    const bx = doorC > w / 2 ? Math.round(w * 0.24) : Math.round(w * 0.76);
    fr.r(bx - 17, lin - 18, 34, 16, lit(PAL.coat[0], 0.05, 3)).vl(bx - 12, lin - 2, 4, lit(M.metal[1], 0.1, 2)).vl(bx + 12, lin - 2, 4, lit(M.metal[1], 0.1, 2));
    neonText(fr.s, '医院', fr.X(bx), fr.Y(lin - 4), { font: FONT_TALL, color: 'white', level: 4, align: 'center' });
    const kx = doorC > w / 2 ? 4 : w - 20;
    fr.r(kx + 5, lin - 36, 6, 16, { c: RD[1], e: RD[2], h: 4, g: GLOSS.glass }).r(kx, lin - 31, 16, 6, { c: RD[1], e: RD[2], h: 4, g: GLOSS.glass });
    fr.r(kx + 6, lin - 35, 4, 14, { c: RD[2], e: RD[3], h: 5 }).r(kx + 1, lin - 30, 14, 4, { c: RD[2], e: RD[3], h: 5 });
    out.push(fr);
    ctx.spots.push({ x: 0.5, d: 30, y: 20, pose: 'tumbado' }, { x: 0.3, d: 30, pose: 'de pie' });
    lights.push([bk, w * 0.5, top - 6, { color: LIGHT.cool, intensity: 1.0, radius: 110, dz: -30, tag: 'lamp' }]);
    lights.push([ch, w * 0.52 - 14, 58, { type: 'spot', dir: [0, -1, 0.1], angle: 0.7, color: LIGHT.white, intensity: 1.8, radius: 90, dz: -4, tag: 'lamp' }]);
    lights.push([fr, kx + 8, lin - 28, { color: LIGHT.red, intensity: 0.5, radius: 50, dz: -2, tag: 'lamp', flicker: 'neon' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- HOTEL CÁPSULA
  // a column of capsules with its ladder at the back, the upper deck of capsules behind a steel gallery (two
  // storeys), the reception desk and its clerk, shoe lockers and the lit drinks machine, green tubes, the green
  // 非常口 box, an umbrella stand and a plant at the door
  capsulas(w, rnd, lights, ctx) {
    const H = ctx.h, two = H >= 150, up = 92, top = two ? H - 6 : 86;
    ctx.twoStorey = two;
    const wallM = lit(mix(PAL.tileWhite[1], PAL.leaf[0], 0.3), 0.1, 0, 0.3);
    const pw = 20, ph = 16;
    const out = [];
    const bk = new Card('capsulas-fondo', w, 72, { ceil: top });
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    const nCol = w >= 160 ? 2 : 1, colX = Math.round(w / 2 - (nCol * (pw + 2)) / 2);
    const lowTop = two ? up - 8 : top - 6;
    for (let r = 0; 3 + r * (ph + 2) + ph <= lowTop; r++) for (let i = 0; i < nCol; i++) capsule(bk, colX + i * (pw + 2), 3 + r * (ph + 2), pw, ph, rnd.chance(0.7));
    const lx = colX - 5;
    bk.vl(lx, 0, lowTop, lit(M.metalPale[2], 0.2, 3)).vl(lx + 3, 0, lowTop, lit(M.metalPale[2], 0.2, 3));
    for (let y = 4; y < lowTop; y += 6) bk.hl(lx, y, 4, lit(M.metalPale[3], 0.25, 3));
    if (two) {
      const n = Math.max(2, Math.floor((w - 16) / (pw + 2))), px0 = Math.round((w - n * (pw + 2)) / 2);
      for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) capsule(bk, px0 + i * (pw + 2), up + 8 + r * (ph + 2), pw, ph, rnd.chance(0.75));
    }
    for (let k = 0; k < 4; k++) bk.r(rnd.int(2, Math.max(3, colX - 16)), rnd.int(40, 70), 7, 9, lit(rnd.pick([PAL.paper[3], PAL.plasticYellow[2], PAL.paper[2]]), 0.18, 1));
    tubeLamp(bk, Math.round(w * 0.15), Math.round(w * 0.25), PAL.winGreen);
    tubeLamp(bk, Math.round(w * 0.6), Math.round(w * 0.25), PAL.winGreen);
    out.push(bk);
    if (two) {
      // the gallery: slab edge, tubes under it, railing, a ladder up on the right
      const gl = new Card('capsulas-galeria', w, 44, { ceil: top });
      gl.r(0, up - 6, w, 6, lit(M.metal[1], 0.12, 3, GLOSS.metal)).hl(0, up - 1, w, lit(M.metal[3], 0.25, 4));
      for (let x = 6; x < w - 30; x += Math.max(40, Math.round(w / 3))) gl.r(x, up - 8, 26, 2, { c: PAL.paper[4], e: PAL.winGreen[3], h: 4, g: GLOSS.glass });
      gl.hl(0, up + 22, w - 16, lit(M.metalPale[2], 0.25, 4, GLOSS.metal)).hl(0, up + 12, w - 16, lit(M.metalPale[2], 0.2, 4));
      for (let x = 2; x < w - 16; x += 16) gl.vl(x, up, 22, lit(M.metalPale[2], 0.2, 4));
      const sx = Math.round(w * 0.45);
      gl.r(sx - 14, up - 17, 28, 9, lit(PAL.paper[3], 0.3, 4)).text('ゲスト', sx, up - 9, { c: PAL.coat[0], e: 0, h: 5 });
      gl.vl(w - 13, 0, up + 22, lit(M.metalPale[2], 0.2, 4)).vl(w - 5, 0, up + 22, lit(M.metalPale[2], 0.2, 4));
      for (let y = 5; y < up + 20; y += 6) gl.hl(w - 13, y, 9, lit(M.metalPale[3], 0.25, 4));
      ctx.levels.push({ floorY: up, d: 44, x0: 0, x1: w - 16 });
      ctx.stairs.push({ x0: w - 14, x1: w - 4, fromY: 0, toY: up, d: 44 });
      ctx.spots.push({ x: 0.3, d: 44, y: up, pose: 'de pie' });
      out.push(gl);
    }
    // the reception desk and its clerk (left), the shoe lockers and the drinks machine (right)
    const md = new Card('capsulas-recepcion', w, 26, { ceil: top });
    const rx = 3, rw = Math.max(26, Math.round(w * 0.3));
    person(md, rx + Math.round(rw * 0.55), 0, 64, sil(PAL.winGreen[2], 0.2), { shirt: lit(PAL.leaf[1], 0.1, 2) });
    md.r(rx, 0, rw, 34, lit(mix(PAL.wood[1], PAL.coat[1], 0.3), 0.12, 2, GLOSS.wood)).r(rx - 1, 34, rw + 2, 3, lit(M.metal[3], 0.25, 3, GLOSS.metal));
    md.r(rx + 4, 37, 10, 7, lit(PAL.coat[1], 0.1, 4)).r(rx + 5, 38, 8, 5, { c: PAL.winCool[1], e: PAL.winCool[2], h: 5 });
    md.r(rx + 2, 52, 30, 9, lit(PAL.paper[3], 0.3, 2)).text('フロント', rx + 17, 59, { c: PAL.coat[0], e: 0, h: 3 }, 'center', FONT_SMALL);
    const vx = w - 22;
    md.r(vx, 0, 20, 58, lit(PAL.leaf[0], 0.18, 2, GLOSS.plastic)).r(vx + 2, 16, 12, 34, { c: PAL.winGreen[0], e: dim(PAL.winGreen[2], 0.6), h: 3, g: GLOSS.glass });
    md.r(vx + 1, 52, 18, 4, { c: PAL.winGreen[1], e: PAL.winGreen[3], h: 3 });
    for (let y = 20; y < 48; y += 6) for (let x = vx + 3; x < vx + 13; x += 3) md.r(x, y, 2, 3, lit(rnd.pick([PAL.neonRed[1], PAL.plasticYellow[1], PAL.denim[2]]), 0.4, 4));
    if (w >= 120) {
      const kx0 = vx - 30;
      md.r(kx0, 0, 27, 44, lit(mix(PAL.wood[1], PAL.coat[1], 0.3), 0.1, 2));
      for (let y = 3; y < 42; y += 8) for (let x = kx0 + 2; x < kx0 + 25; x += 6) md.r(x, y, 5, 6, lit(mix(PAL.paper[2], PAL.wood[2], 0.5), 0.14, 3)).p(x + 4, y + 3, lit(M.metalPale[3], 0.2, 4));
    }
    ctx.spots.push({ x: (rx + rw * 0.55) / w, d: 26, pose: 'recepcionista' }, { x: (w - 36) / w, d: 26, pose: 'de pie' });
    out.push(md);
    // at the door: the green exit box, an umbrella stand, a plant
    const fr = new Card('capsulas-entrada', w, 4, { ceil: top });
    const doorC = ctx.door ? (ctx.door.x0 + ctx.door.x1) / 2 : w / 2;
    const ex = doorC > w / 2 ? Math.round(w * 0.2) : Math.round(w * 0.8), ey = two ? up - 10 : Math.min(top, ctx.lintel || top) - 4;
    fr.r(ex - 20, ey - 15, 40, 15, { c: PAL.leaf[0], e: dim(PAL.neonGreen[1], 0.5), h: 3, g: GLOSS.glass });
    fr.s.text('非常口', fr.X(ex), fr.Y(ey - 2), { font: FONT_TALL, mat: { c: PAL.paper[4], e: PAL.neonWhite[3], h: 4 }, align: 'center' });
    const ux = doorC > w / 2 ? 3 : w - 12;
    fr.r(ux, 0, 9, 14, lit(M.metal[2], 0.14, 3, GLOSS.metal));
    for (let k = 0; k < 3; k++) fr.vl(ux + 2 + k * 2, 14, rnd.int(8, 14), lit(rnd.pick([PAL.denim[2], PAL.neonRed[1], PAL.coat[2]]), 0.15, 4));
    const px = doorC > w / 2 ? 16 : w - 26;
    fr.r(px, 0, 9, 9, lit(PAL.terracotta[1], 0.12, 3));
    for (let k = 0; k < 9; k++) fr.ln(px + 4, 9, px + 4 + rnd.int(-8, 8), 9 + rnd.int(8, 20), lit(PAL.leaf[rnd.int(1, 3)], 0.12, 4));
    out.push(fr);
    lights.push([bk, w * 0.5, top - 4, { color: LIGHT.fluor, intensity: 1.1, radius: 140, dz: -30, tag: 'lamp' }]);
    lights.push([bk, w * 0.5, two ? up + 24 : 34, { color: LIGHT.warm, intensity: 0.7, radius: 90, dz: -8, tag: 'lamp' }]);
    lights.push([md, w - 12, 34, { color: LIGHT.green, intensity: 0.5, radius: 50, dz: -4, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- SALÓN DE JUEGOS
  // rows of slot machines with lit toppers, screens and button decks, stools, a big screen on the back wall, a
  // mezzanine of machines behind a brass railing with its stair on the right (two storeys), rows of violet and
  // amber tubes at every depth, a スロット stand sign, smoke
  salon(w, rnd, lights, ctx) {
    const H = ctx.h, two = H >= 150, up = 92, top = two ? H - 6 : 86;
    ctx.twoStorey = two;
    const PU = PAL.neonViolet, AM = PAL.neonAmber;
    const SC = [PAL.neonCyan, PAL.neonMagenta, AM, PAL.neonGreen, PAL.neonRed, PU];
    const machine = (c, x, y, mw, mh, lvl, k) => {
      const S = rnd.pick(SC), S2 = rnd.pick(SC);
      c.r(x, y, mw, mh, lit(PAL.coat[0], 0.08, lvl));
      c.r(x - 1, y + mh - 9, mw + 2, 9, { c: S[0], e: dim(S[2], k), h: lvl + 1, g: GLOSS.glass }).hl(x, y + mh - 5, mw, { e: dim(S[3], k), atop: true });
      c.r(x + 2, y + Math.round(mh * 0.45), mw - 4, Math.round(mh * 0.3), { c: S2[0], e: dim(S2[2], k * 0.9), h: lvl + 1, g: GLOSS.glass });
      for (let i = 0; i < 3; i++) c.r(x + 3 + Math.round(i * (mw - 6) / 3), y + Math.round(mh * 0.5), Math.max(1, Math.round((mw - 8) / 3) - 1), Math.max(2, Math.round(mh * 0.18)), { e: dim(PAL.neonWhite[2], k * 0.7), atop: true });
      c.r(x - 1, y + Math.round(mh * 0.36), mw + 2, 3, lit(PAL.coat[2], 0.12, lvl + 2)).vl(x, y + 2, mh - 4, { e: dim(S[1], 0.6), atop: true }).vl(x + mw - 1, y + 2, mh - 4, { e: dim(S[1], 0.6), atop: true });
    };
    const tubeRow = (c, y, col) => { for (let x = rnd.int(2, 12); x < w - 20; x += rnd.int(40, 60)) c.r(x, y, rnd.int(22, 34), 1, { c: PAL.paper[4], e: col[2], h: 2, g: GLOSS.glass }); };
    const seat = lit(PU[0], 0.2, 4), leg = lit(M.metalPale[1], 0.08, 2, GLOSS.metal), ring = lit(M.metalPale[2], 0.1, 3);
    const out = [];
    // back wall: a row of machines, the big screen, tubes
    const bk = new Card('salon-fondo', w, 76, { ceil: top });
    bk.s.rect(0, 0, bk.b.w, bk.b.h, lit(mix(PAL.coat[1], PU[0], 0.35), 0.08));
    for (let x = 8; x < w - 18; x += 20) machine(bk, x, 0, 14, 44, 1, 0.65);
    const scw = Math.min(60, Math.round(w * 0.4)), scx = Math.round((w - scw) / 2), scy = two ? up + 30 : 54;
    if (scy + 26 < top) {
      bk.r(scx - 2, scy - 2, scw + 4, 26, lit(PAL.coat[0], 0.05, 2)).r(scx, scy, scw, 22, { c: PU[0], e: dim(PU[2], 0.6), h: 3, g: GLOSS.glass });
      for (let i = 0; i < 3; i++) bk.r(scx + 4 + i * Math.round((scw - 8) / 3), scy + 4, Math.round((scw - 8) / 3) - 3, 14, { c: PAL.paper[3], e: dim(rnd.pick([AM[3], PAL.neonWhite[3], PAL.neonRed[2]]), 0.8), h: 4 });
    }
    if (two) for (let x = 14; x < w - 24; x += 22) machine(bk, x, up + 2, 14, 40, 1, 0.6);
    tubeRow(bk, top - 2, AM);
    out.push(bk);
    if (two) {
      // the mezzanine: slab with a gold lip, a row of machines on it, brass railing, the stair on the right
      const sw = w >= 160 ? 44 : 30;
      const gl = new Card('salon-entreplanta', w, 48, { ceil: top });
      gl.r(0, up - 8, w - sw, 8, lit(PAL.coat[1], 0.1, 3)).hl(0, up - 1, w - sw, lit(AM[1], 0.5, 4)).hl(0, up - 8, w - sw, lit(AM[0], 0.3, 4));
      tubeRow(gl, up - 11, PU);
      for (let x = 8; x < w - sw - 20; x += 28) machine(gl, x, up, 16, 50, 2, 0.8);
      gl.hl(0, up + 20, w - sw, lit(M.brass[3], 0.3, 5, GLOSS.metal)).hl(0, up + 10, w - sw, lit(M.brass[2], 0.2, 5));
      for (let x = 2; x < w - sw; x += 16) gl.vl(x, up, 20, lit(M.brass[2], 0.25, 5));
      const sx = w - sw, n = 12;
      for (let k = 0; k < n; k++) gl.r(sx + Math.round(k * (sw - 6) / n), Math.round(k * up / n), sw - Math.round(k * (sw - 6) / n), Math.round(up / n) + 1, lit(mix(PAL.coat[1], PU[0], 0.3), 0.12 + 0.01 * k, 2));
      gl.ln(sx, 18, w - 6, up + 18, lit(M.brass[3], 0.3, 4)).ln(sx, 8, w - 6, up + 8, lit(M.brass[2], 0.2, 4));
      tubeRow(gl, top - 2, PU);
      ctx.levels.push({ floorY: up, d: 48, x0: 0, x1: w - sw });
      ctx.stairs.push({ x0: sx, x1: w - 4, fromY: 0, toY: up, d: 48 });
      ctx.spots.push({ x: 0.3, d: 48, y: up, pose: 'jugando' }, { x: 0.55, d: 48, y: up, pose: 'jugando' });
      out.push(gl);
    }
    // two rows of machines with their stools: the far one across, the near one at both sides of the way in
    for (const [d, k, i] of [[30, 0.75, 0], [12, 0.6, 1]]) {
      const c = new Card('salon-fila' + i, w, d, { ceil: top });
      const mw = i ? 20 : 17, step = i ? 30 : 26, x1 = w - (two ? (w >= 160 ? 50 : 36) : 6);
      for (let x = i ? 4 : 14; x + mw < x1; x += step) {
        if (i && Math.abs(x + mw / 2 - w / 2) < w * 0.16) continue;
        machine(c, x, 0, mw, i ? 64 : 56, 2, k);
        stool(c, x + Math.round(mw / 2), 20, seat, leg, ring);
      }
      tubeRow(c, i ? (two ? up - 14 : top - 3) : top - 4, i ? PU : AM);
      ctx.spots.push({ x: i ? 0.2 : 0.62, d, pose: 'jugando' });
      out.push(c);
    }
    // the stand sign at the side away from the door
    const fr = new Card('salon-cartel', w, 2, { ceil: top });
    const doorC = ctx.door ? (ctx.door.x0 + ctx.door.x1) / 2 : w / 2;
    const tx = doorC > w / 2 ? 18 : w - 18;
    fr.vl(tx, 0, 36, lit(M.brass[2], 0.2, 3)).r(tx - 8, 0, 17, 2, lit(M.brass[1], 0.15, 3));
    fr.r(tx - 7, 36, 15, 34, lit(PAL.coat[0], 0.05, 3));
    neonText(fr.s, 'スロット', fr.X(tx), fr.Y(68), { font: FONT_SMALL, color: 'amber', level: 4, align: 'center', vertical: true, spacing: 1 });
    out.push(fr);
    ctx.fx.push({ type: 'smoke', x: 0.5, y: two ? 120 : 60, d: 30 });
    lights.push([bk, w * 0.5, top - 4, { color: LIGHT.violet, intensity: 1.2, radius: 160, dz: -30, tag: 'lamp' }]);
    lights.push([out[out.length - 2], w * 0.3, 60, { color: LIGHT.amber, intensity: 0.9, radius: 110, dz: -4, tag: 'lamp' }]);
    if (two) lights.push([out[1], w * 0.4, up - 12, { color: LIGHT.magenta, intensity: 0.8, radius: 120, dz: -4, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- CLUB
  // a landing behind the door and a red stairwell going DOWN under the street: every step is a riser card at its
  // depth plus a tread plane one step lower, the side walls plastered with posters, a handrail, the dance floor
  // glowing red at the bottom, the クラブ neon on the back wall, the doorman on the landing
  club(w, rnd, lights, ctx) {
    const H = ctx.h, RD = PAL.neonRed, top = H >= 150 ? H - 6 : 86, drop = 40, n = 6, d0 = 14, run = 8;
    ctx.twoStorey = true;
    ctx.floorD = d0;
    ctx.minY = -drop;
    ctx.walkD = d0 - 4;
    const below = drop + 2, dB = d0 + n * run + 10;
    const wallM = (k) => lit(mix(RD[0], PAL.coat[0], 0.5), k);
    const out = [];
    const bk = new Card('club-fondo', w, dB, { ceil: top, below });
    bk.s.rect(0, 0, bk.b.w, bk.b.h, lit(mix(RD[0], RD[1], 0.25), 0.45));
    const gx = Math.round(w * 0.22), gw = w - 2 * gx;
    bk.r(gx, -drop, gw, 52, { c: RD[1], e: RD[2], h: 0 });
    for (let k = 0; k < 3; k++) person(bk, gx + 8 + rnd.int(0, Math.max(1, gw - 16)), -drop, rnd.int(40, 48), { c: PAL.coat[0], e: dim(RD[0], 0.4), h: 1 });
    for (let k = 0; k < 6; k++) poster(bk, rnd.int(0, w - 12), rnd.int(24, Math.max(25, top - 30)), rnd.int(8, 12), rnd.int(10, 15), rnd, RD[1], 0.3);
    bk.r(Math.round(w / 2) - 21, 18, 42, 16, lit(PAL.coat[0], 0.05, 2));
    neonText(bk.s, 'クラブ', bk.X(Math.round(w / 2)), bk.Y(31), { font: FONT_TALL, color: 'red', level: 4, align: 'center' });
    out.push(bk);
    const sx0 = Math.max(6, Math.round(w * 0.12)), sx1 = w - sx0;
    for (let k = 1; k <= n; k++) {
      const d = d0 + (k - 1) * run, yTop = -Math.round(((k - 1) * drop) / n), yBot = -Math.round((k * drop) / n);
      const c = new Card('club-escalon' + k, w, d, { ceil: top, below });
      c.r(sx0, yBot, sx1 - sx0, yTop - yBot, lit(mix(RD[0], PAL.coat[0], 0.6), 0.14 + 0.05 * k, 2));
      c.hl(sx0, yTop - 1, sx1 - sx0, lit(RD[1], 0.3 + 0.06 * k, 3));
      c.r(0, yBot, sx0, top - yBot, wallM(0.22 + 0.04 * k)).r(sx1, yBot, w - sx1, top - yBot, wallM(0.22 + 0.04 * k));
      if (rnd.chance(0.8)) poster(c, rnd.int(0, Math.max(0, sx0 - 8)), rnd.int(20, 60), 7, rnd.int(9, 14), rnd, RD[1], 0.25);
      if (rnd.chance(0.8)) poster(c, sx1 + rnd.int(0, Math.max(0, w - sx1 - 8)), rnd.int(20, 60), 7, rnd.int(9, 14), rnd, RD[1], 0.25);
      c.r(sx0 + 1, yTop + 22, 2, 1, lit(M.metalPale[2], 0.3, 4)).r(sx1 - 3, yTop + 22, 2, 1, lit(M.metalPale[2], 0.3, 4));
      ctx.grounds.push({ x0: sx0, x1: sx1, d0: d, d1: d + run, y: yBot, tint: [0.42, 0.12, 0.12] });
      out.push(c);
    }
    ctx.grounds.push({ x0: 0, x1: w, d0: d0 + n * run, d1: dB, y: -drop, tint: [0.5, 0.1, 0.1] });
    const fr = new Card('club-portero', w, 4, { ceil: top });
    const doorC = ctx.door ? (ctx.door.x0 + ctx.door.x1) / 2 : w / 2;
    const px = doorC > w / 2 ? 10 : w - 10;
    person(fr, px, 0, 72, sil(RD[1], 0.25), { shirt: lit(PAL.coat[1], 0.06, 2) });
    out.push(fr);
    ctx.spots.push({ x: px / w, d: 4, pose: 'portero' }, { x: 0.5, d: d0 + 3 * run, y: -Math.round(drop / 2), pose: 'bajando' });
    ctx.stairs.push({ x0: sx0, x1: sx1, fromY: 0, toY: -drop, d: d0 + (n * run) / 2 });
    ctx.fx.push({ type: 'smoke', x: 0.5, y: -10, d: dB - 6 }, { type: 'flicker', x: 0.5, y: 0, d: dB - 2 });
    lights.push([bk, w * 0.5, -12, { color: LIGHT.red, intensity: 1.6, radius: 150, dz: -6, tag: 'lamp', flicker: 'buzz' }]);
    lights.push([out[3], w * 0.5, 40, { color: LIGHT.red, intensity: 0.7, radius: 70, dz: -2, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- SÚPER 24 H
  // wide and deep: the wall of lit drinks fridges and the shelves at the back with the red LED clock, gondolas of
  // stock with yellow price strips and hanging 特売 boards in rows, the till with its counter, a bun case, the till
  // screen and a plant, the cashier behind it, a customer on a chair by the window, baskets, the 特売 24時間 board
  super(w, rnd, lights, ctx) {
    const top = 86, lin = Math.min(top, ctx.lintel || top), WH = PAL.neonWhite;
    const white = mix(PAL.clothWhite[2], PAL.winCool[1], 0.2);
    const BOX = [PAL.neonRed[1], PAL.plasticYellow[2], PAL.denim[2], PAL.leaf[1], PAL.paper[3], PAL.neonAmber[1], PAL.terracotta[2], PAL.neonMagenta[1]];
    const stock = (c, x0, x1, y0, rows, lvl, k = 0.3) => {
      for (let r = 0; r < rows; r++) {
        const y = y0 + r * 11;
        c.r(x0, y, x1 - x0, 2, lit(white, 0.2, lvl)).hl(x0, y + 1, x1 - x0, lit(PAL.plasticYellow[2], 0.3, lvl + 1));
        for (let x = x0 + 1; x < x1 - 3;) {
          const bw = rnd.int(2, 5), bh = rnd.int(4, 8), pm = lit(rnd.pick(BOX), k, lvl + 1, GLOSS.plastic), xx = x;
          if (rnd.chance(0.33)) loose(c, rnd.chance(0.5) ? 'plastico' : 'papel', 'producto', xx, y + 2, bw, bh, (t, ox, oy) => t.r(ox, oy, bw, bh, pm), 1);
          else c.r(x, y + 2, bw, bh, pm);
          x += bw + (rnd.chance(0.15) ? 1 : 0);
        }
      }
    };
    const tubes = (c, y) => { for (let x = 6; x < w - 30; x += rnd.int(50, 70)) c.r(x - 1, y - 2, 32, 2, lit(M.metalPale[1], 0.2, 1)).r(x, y - 3, 30, 1, { c: PAL.paper[4], e: WH[3], h: 2, g: GLOSS.glass }); };
    const out = [];
    const bk = new Card('super-fondo', w, 84, { ceil: top });
    bk.s.rect(0, 0, bk.b.w, bk.b.h, lit(mix(PAL.clothWhite[1], PAL.winCool[0], 0.3), 0.12, 0, 0.3));
    const f0 = Math.round(w * 0.3), f1 = Math.round(w * 0.86);
    for (let x = f0; x + 21 <= f1; x += 22) {
      bk.r(x, 0, 21, 64, lit(M.metal[1], 0.12, 1)).r(x + 2, 4, 17, 56, { c: mix(PAL.winCool[1], PAL.coat[0], 0.3), e: dim(PAL.winCool[2], 0.55), h: 2, g: GLOSS.glass });
      for (let y = 8; y < 58; y += 8) for (let xx = x + 3; xx < x + 18; xx += 3) bk.r(xx, y, 2, 5, lit(rnd.pick(BOX), 0.5, 3, GLOSS.glass));
      bk.vl(x + 17, 20, 18, lit(M.metalPale[3], 0.3, 3));
    }
    stock(bk, 3, f0 - 4, 6, 6, 1);
    for (let x = f0; x < f1 - 20; x += rnd.int(24, 34)) bk.r(x, 68, rnd.int(14, 20), 10, lit(rnd.pick([PAL.plasticYellow[2], PAL.neonRed[1], PAL.paper[3]]), 0.3, 1));
    const ckx = Math.round(w * 0.64);
    bk.r(ckx - 10, 66, 20, 8, lit(PAL.coat[0], 0.05, 2)).text('3:17', ckx, 72, { c: PAL.neonRed[0], e: PAL.neonRed[2], h: 3 });
    tubes(bk, top);
    out.push(bk);
    // gondolas in rows on the left, with hanging sale boards
    for (const [d, i] of [[62, 0], [44, 1]]) {
      const c = new Card('super-pasillo' + i, w, d, { ceil: top });
      const x0 = Math.round(w * (0.04 + i * 0.05)), x1 = Math.round(w * (0.5 + i * 0.04));
      for (const [a, b] of [[x0, Math.round((x0 + x1) / 2) - 6], [Math.round((x0 + x1) / 2) + 6, x1]]) {
        if (b - a < 12) continue;
        c.r(a, 0, b - a, 4, lit(M.metal[1], 0.1, 2));
        stock(c, a, b, 4, 5 - i, 2, 0.35);
        c.r(a - 2, 2, 2, 56 - i * 8, lit(M.metal[2], 0.15, 3)).r(b, 2, 2, 56 - i * 8, lit(M.metal[2], 0.15, 3));
      }
      const hx = Math.round((x0 + x1) / 2);
      c.vl(hx - 8, 76 - i * 4, top - 76 + i * 4, lit(M.metal[1], 0.1, 2)).vl(hx + 8, 76 - i * 4, top - 76 + i * 4, lit(M.metal[1], 0.1, 2));
      c.r(hx - 14, 62 - i * 4, 28, 14, lit(PAL.plasticYellow[2], 0.4, 3)).text('特売', hx, 74 - i * 4, { c: PAL.neonRed[0], e: 0, h: 4 }, 'center', FONT_TALL);
      if (i === 1) tubes(c, top - 2);
      ctx.spots.push({ x: (x1 + 4) / w, d: d - 6, pose: 'comprando' });
      out.push(c);
    }
    // the cashier and, in front of her, the till: counter, bun case, screen, register, a plant
    const cx0 = Math.round(w * 0.58), cx1 = Math.round(w * 0.88);
    const st = new Card('super-cajera', w, 24, { ceil: top });
    person(st, Math.round((cx0 + cx1) / 2) + 8, 0, 66, sil(WH[1], 0.2), { shirt: lit(PAL.coat[1], 0.08, 2), rim: { e: dim(PAL.winCool[2], 0.5), atop: true } });
    st.r(Math.round((cx0 + cx1) / 2) + 2, 64, 13, 3, lit(PAL.coat[1], 0.08, 2));
    out.push(st);
    const ct = new Card('super-caja', w, 16, { ceil: top });
    // the till counter: a grey-blue front (not a white wall in front of the walking plane), a pale top edge
    ct.r(cx0, 0, cx1 - cx0, 40, lit(mix(white, PAL.coat[1], 0.5), 0.07, 3, GLOSS.plastic)).hl(cx0, 39, cx1 - cx0, lit(white, 0.16, 3)).r(cx0 - 2, 40, cx1 - cx0 + 4, 3, lit(M.metal[3], 0.25, 4, GLOSS.metal)).r(cx0, 0, cx1 - cx0, 4, lit(PAL.coat[1], 0.08, 3));
    for (let x = cx0 + 10; x < cx1 - 6; x += 22) ct.vl(x, 5, 32, lit(PAL.coat[0], 0.05, 3));
    ct.r(cx0 + 4, 43, 24, 12, lit(mix(PAL.glass[2], PAL.winWarm[1], 0.4), 0.35, 4, GLOSS.glass));
    for (let x = cx0 + 6; x < cx0 + 26; x += 5) ct.r(x, 45, 4, 3, lit(PAL.albero[2], 0.4, 5));
    loose(ct, 'metal', 'caja-registradora', cx1 - 18, 43, 10, 9, (t, ox, oy) => t.r(ox, oy, 10, 9, lit(PAL.coat[1], 0.1, 5)).r(ox + 1, oy + 1, 8, 6, { c: PAL.winCool[1], e: PAL.winCool[2], h: 6 }));
    loose(ct, 'ceramica', 'maceta', cx0 + 30, 43, 10, 12, (t, ox, oy) => {
      t.r(ox + 2, oy, 6, 4, lit(PAL.terracotta[1], 0.2, 5));
      for (let k = 0; k < 6; k++) t.ln(ox + 5, oy + 4, ox + 5 + rnd.int(-4, 4), oy + 4 + rnd.int(3, 7), lit(PAL.leaf[2], 0.2, 5));
    });
    ct.r(cx1 - 34, 43, 12, 6, lit(PAL.paper[3], 0.25, 5));
    ctx.spots.push({ x: ((cx0 + cx1) / 2 + 8) / w, d: 24, pose: 'cajera' });
    out.push(ct);
    // by the window: the customer on his chair, a stack of baskets, the sale board
    const fr = new Card('super-entrada', w, 4, { ceil: top });
    const doorC = ctx.door ? (ctx.door.x0 + ctx.door.x1) / 2 : w * 0.6;
    const chx = doorC > w * 0.4 ? Math.round(w * 0.16) : Math.round(w * 0.7);
    fr.r(chx, 16, 14, 2, lit(M.metal[2], 0.15, 3)).vl(chx, 0, 34, lit(M.metal[2], 0.15, 3)).vl(chx + 13, 0, 16, lit(M.metal[2], 0.15, 3));
    person(fr, chx + 6, 10, 52, sil(WH[1], 0.14, 4), { seated: true, shirt: lit(PAL.coat[1], 0.06, 4) });
    loose(fr, 'plastico', 'cestas', chx - 20, 0, 14, 18, (t, ox, oy) => {
      t.r(ox, oy, 14, 18, lit(PAL.neonRed[0], 0.15, 2));
      for (let y = 3; y < 18; y += 4) t.hl(ox, oy + y, 14, lit(PAL.neonRed[1], 0.2, 3));
    });
    const bx = doorC > w * 0.4 ? Math.round(w * 0.04) : Math.round(w * 0.9) - 40;
    fr.r(bx, lin - 34, 40, 30, lit(PAL.coat[0], 0.05, 2));
    fr.s.text('特売', fr.X(bx + 20), fr.Y(lin - 8), { font: FONT_TALL, mat: { c: PAL.plasticYellow[2], e: dim(PAL.plasticYellow[2], 0.6), h: 3 }, align: 'center' });
    fr.s.text('24時間', fr.X(bx + 20), fr.Y(lin - 22), { font: FONT_TALL, mat: { c: PAL.plasticYellow[2], e: dim(PAL.plasticYellow[2], 0.6), h: 3 }, align: 'center' });
    ctx.spots.push({ x: (chx + 6) / w, d: 4, y: 10, pose: 'sentado' });
    out.push(fr);
    lights.push([bk, w * 0.5, top - 4, { color: LIGHT.white, intensity: 1.4, radius: 170, dz: -30, tag: 'lamp' }]);
    lights.push([out[2], w * 0.4, top - 4, { color: LIGHT.white, intensity: 1.0, radius: 120, dz: -2, tag: 'lamp' }]);
    lights.push([bk, w * 0.58, 30, { color: LIGHT.cool, intensity: 0.6, radius: 80, dz: -6, tag: 'lamp' }]);
    return out;
  },
};

/**
 * A shop interior as a multiplane set of flat cards (see the header).
 * @param {string} kind  one of the keys of KINDS (INTERIOR_KINDS once all exist)
 * @param {number} seed
 * @param {{w?: number, lit?: boolean, name?: string}} [o]  w: width of the opening (default 104)
 * @returns {Object|null} Piece (anchor: room origin), or null for an unknown kind. info: { kind, cards: [{name, d}] }
 */
export function makeInterior(kind, seed, o = {}) {
  const fn = KINDS[kind];
  if (!fn) return null;
  const w = Math.max(40, Math.round(o.w || 104));
  const rnd = new Rng(seed);
  const lights = [];
  const cards = fn(w, rnd, lights);
  for (const [c, x, y, spec] of lights) if (o.lit !== false) c.light(x, y, spec);
  cards.sort((a, b) => a.d - b.d);
  const pieces = cards.map((c) => ({ c, p: c.done() }));
  const root = pieces[0].p;
  root.name = o.name || 'interior-' + kind;
  root.parts = pieces.slice(1).map(({ c, p }) => ({ piece: p, dx: 0, dy: 0, dz: c.d - cards[0].d })).sort((a, b) => b.dz - a.dz);
  root.info = { kind, cards: cards.map((c) => ({ name: c.b.name, d: c.d })) };
  return root;
}

/** Which interior a shop type gets (shops.js). */
export const INTERIOR_OF = { bar: 'bar', noodle: 'fideos', repair: 'taller', arcade: 'recreativos', laundromat: 'lavanderia', pharmacy: 'farmacia' };

// =========================================================================================================
// ROOMS: the street <-> interiors contract (ref/interiores/CONTRATO.md)
// =========================================================================================================
//
// makeRoom(kind, slot, seed) paints the same kind of set as makeInterior but at LIFE SIZE for a room the player can
// walk into: one texel = one world px, the cards exactly as wide as the room (slot.roomX0 .. roomX1) and as high as
// slot.roomH, spread from just behind the glass (zRel ~ 0.08 x depth) to the back wall at zRel = depth. The floor,
// the two side walls and the floor of a mezzanine are REAL ENGINE PLANES (scene.addGround / addWall) returned in
// `planes` (an additive field of the contract): the floor recedes, the side walls have their true perspective and
// the cards stand in between. placeRoom() puts everything in a scene.

/** Every kind of the contract with its default footprint (for benches) and its depth in world px (3 .. 6 m). */
export const ROOM_KINDS = {
  bar: { w: 210, h: 92, depth: 190 }, fideos: { w: 210, h: 92, depth: 170 }, lavanderia: { w: 210, h: 92, depth: 180 },
  taller: { w: 130, h: 92, depth: 150 }, clinica: { w: 130, h: 92, depth: 240 }, farmacia: { w: 130, h: 92, depth: 160 },
  kiosco: { w: 65, h: 92, depth: 120 }, recreativos: { w: 380, h: 92, depth: 240 }, super: { w: 400, h: 92, depth: 250 },
  capsulas: { w: 300, h: 166, depth: 200 }, salon: { w: 380, h: 166, depth: 240 }, club: { w: 110, h: 92, depth: 220 },
};

// what the cards of a room are made of (their names: 'sala-<material>-<card>'): tiles, concrete, wood, plaster
const WALL_MAT = { bar: 'ceramica', fideos: 'ceramica', lavanderia: 'ceramica', taller: 'hormigon', clinica: 'ceramica', farmacia: 'ceramica',
  kiosco: 'madera', recreativos: 'hormigon', super: 'yeso', capsulas: 'plastico', salon: 'yeso', club: 'hormigon' };

// floor tile, its tint, wall tint, gloss of the floor
const SHELLS = {
  bar: ['slabs', [0.5, 0.36, 0.3], [0.62, 0.52, 0.42], 0.6], fideos: ['slabs', [0.5, 0.44, 0.36], [0.6, 0.55, 0.46], 0.7],
  lavanderia: ['slabs', [0.62, 0.62, 0.6], [0.64, 0.64, 0.6], 0.8], taller: ['concrete', [0.38, 0.42, 0.4], [0.4, 0.5, 0.48], 0.4],
  clinica: ['slabs', [0.5, 0.58, 0.56], [0.42, 0.52, 0.5], 0.8], farmacia: ['slabs', [0.7, 0.74, 0.74], [0.66, 0.7, 0.72], 0.85],
  kiosco: ['concrete', [0.4, 0.36, 0.32], [0.36, 0.3, 0.26], 0.4], recreativos: ['concrete', [0.26, 0.16, 0.36], [0.3, 0.22, 0.4], 0.2],
  super: ['slabs', [0.66, 0.68, 0.68], [0.6, 0.64, 0.66], 0.85], capsulas: ['slabs', [0.5, 0.56, 0.48], [0.46, 0.54, 0.46], 0.7],
  salon: ['plate', [0.3, 0.2, 0.36], [0.28, 0.2, 0.36], 0.7], club: ['concrete', [0.6, 0.16, 0.16], [0.5, 0.14, 0.14], 0.5],
};
const SPOTS = {
  bar: [[0.3, 14, 'sentado en la barra'], [0.6, 14, 'sentado en la barra'], [0.5, 28, 'camarero']], fideos: [[0.45, 14, 'sentado'], [0.55, 28, 'cocinero']],
  taller: [[0.5, 20, 'trabajando en el banco']], recreativos: [[0.3, 34, 'jugando'], [0.7, 20, 'jugando'], [0.5, 60, 'encargado']],
  lavanderia: [[0.2, 6, 'sentado esperando'], [0.5, 40, 'cargando la lavadora']], farmacia: [[0.5, 22, 'farmacéutico'], [0.45, 10, 'cliente']],
};
const FX = { fideos: [['steam', 0.2, 50, 28]], lavanderia: [['steam', 0.45, 62, 42]], recreativos: [['screen', 0.3, 30, 20], ['screen', 0.7, 30, 34]],
  kiosco: [['screen', 0.5, 45, 64]], taller: [['screen', 0.15, 45, 26], ['flicker', 0.5, 80, 58]], bar: [['screen', 0.85, 76, 42]] };

const texCache = new Map();
const tileTex = (kind, seed) => {
  const k = kind + ':' + seed;
  if (!texCache.has(k)) texCache.set(k, makeGroundTile(kind, seed).sprite);
  return texCache.get(k);
};

/**
 * A walk-in room for one shop slot of the street (CONTRATO.md).
 * @param {string} kind  one of the keys of ROOM_KINDS
 * @param {{x0: number, x1: number, openH: number, doorX: number, doorW: number, roomX0: number, roomX1: number,
 *          roomH: number, maxDepth: number, id?: string}} slot  world px (see the contract)
 * @param {number} seed
 * @returns {Object} { layers: [{piece, x, y, zRel}], lights: [...], walk, levels, stairs, door, fx, spots, planes:
 *          { grounds: [...], walls: [...] }, info: { kind, width, depth, storeys } } - every x / y in world px,
 *          every depth as zRel (world px behind the facade plane, z = 38.4 + zRel)
 */
export function makeRoom(kind, slot, seed = 1) {
  const fn = KINDS[kind];
  const spec = ROOM_KINDS[kind];
  if (!fn || !spec) throw new Error(`city: unknown room kind "${kind}"`);
  const X0 = Math.round(slot.roomX0), X1 = Math.round(slot.roomX1), W = Math.max(40, X1 - X0);
  const H = Math.max(60, Math.round(slot.roomH || spec.h));
  const D = Math.max(120, Math.min(260, Math.min(slot.maxDepth || 260, spec.depth)));
  const rnd = new Rng(seed);
  const dx0 = Math.round(slot.doorX - X0) - 3, dx1 = Math.round(slot.doorX + slot.doorW - X0) + 3;
  // painters may set: twoStorey (they paint the upper storey themselves), floorD (the floor plane ends at that
  // depth), minY (lowest y, for a stairwell), walkD (depth of the walking plane), grounds (extra floor planes)
  // lintel: underside of the bulkhead of the opening (frameCard): signs hung lower than that stay in view
  const oh = Math.min(H, Math.round(slot.openH || (H > 120 ? 150 : 80))), lintel = oh - Math.max(6, Math.min(12, Math.round(oh * 0.1)));
  const ctx = { h: H, door: { x0: dx0, x1: dx1 }, lintel, spots: [], fx: [], levels: [], stairs: [], grounds: [] };
  const lights = [];
  ROOM = { h: H };
  LOOSE = [];
  let cards, frame, things;
  try {
    cards = fn(W, rnd, lights, ctx);
    if (H >= 150 && !ctx.twoStorey) loft(kind, cards, W, H, rnd, lights, ctx);
    for (const [c, x, y, spec] of lights) c.light(x, y, spec);
    frame = frameCard(kind, W, Math.round(slot.x0 - X0), Math.round(slot.x1 - X0), oh, ctx.door);
  } finally { ROOM = null; things = LOOSE; LOOSE = null; }
  const dMax = Math.max(...cards.map((c) => c.d));
  const zF = Math.max(8, Math.round(D * 0.08));
  const zOf = (d) => Math.round(zF + (d / dMax) * (D - zF));
  const walkZ = ctx.walkD === undefined ? Math.round(D * 0.42) : zOf(ctx.walkD);
  // the way in: nothing in front of the walking plane stands in the doorway
  for (const c of cards) {
    if (c.d === dMax || zOf(c.d) >= walkZ) continue;
    c.s.rect(Math.max(0, dx0), c.Y(Math.min(H, 80)), Math.max(0, dx1 - Math.max(0, dx0)), c.Y(0) - c.Y(Math.min(H, 80)) + 1, { erase: true });
  }
  // the loose things, a little in front of their cards (none in the doorway in front of the walking plane)
  const looseLayers = [];
  for (const q of things) {
    const zRel = Math.max(1, zOf(q.card.d) - 2 * q.dd);
    if (zRel < walkZ && q.x + q.w > dx0 && q.x < dx1 && q.y < 80) continue;
    looseLayers.push({ piece: q.piece, x: X0 + q.x, y: q.y, zRel, loose: q.piece.loose });
  }
  // the thick frame of the opening, just behind the glass (never erased: it has no jamb over the door)
  frame.z = Math.max(2, Math.round(zF * 0.4));
  cards.push(frame);
  const layers = [], outLights = [];
  for (const c of cards.sort((a, b) => b.d - a.d)) {
    const piece = c.done();
    piece.gap = 1.0;
    piece.name = 'sala-' + (WALL_MAT[kind] || 'yeso') + '-' + piece.name;            // walls / cards by their material
    const zRel = c.z === undefined ? zOf(c.d) : c.z;
    for (const l of piece.lights || []) {
      const o = { ...l, x: X0 + l.dx, y: l.dy, zRel: Math.max(1, Math.min(D - 1, zRel + (l.dz || 0))) };
      delete o.dx; delete o.dy; delete o.dz;
      outLights.push(o);
    }
    delete piece.lights;
    layers.push({ piece, x: X0, y: 0, zRel });
  }
  // the walls between this shop and the next, running in depth: strips of brick at mid depth, both sides on one
  // piece (pieces that break; the side planes stay, for the light), and a fill of concrete behind the back wall, so a
  // hole never shows the far rows. The strips stand at depths the cards already use: the game moves a room's cards
  // to one layer per depth, where every sprite is a draw (one piece per depth: +1 draw a room, not +2)
  const cardZ = [...new Set(layers.map((l) => l.zRel))].filter((z) => z >= zF);
  const wallZ = [...new Set([D * 0.5].map((t) => cardZ.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), cardZ[0])))];
  for (const z of wallZ) layers.push({ piece: partyWalls(W, H, slot.id), x: X0 - 4, y: 0, zRel: z });
  layers.push({ piece: backFill(W, H), x: X0, y: 0, zRel: D + 30 });
  layers.push(...looseLayers);
  // the light of the room falling out onto the pavement
  const main = outLights[0];
  outLights.unshift({ type: 'spot', x: (slot.x0 + slot.x1) / 2, y: Math.min(H, slot.openH || 80) - 6, zRel: 6, dir: [0, -0.55, -0.85], angle: 0.9,
    color: main ? main.color : LIGHT.warm, intensity: 1.3, radius: 170, volumetric: 0.5, tag: 'shop', castShadow: true });
  outLights.length = Math.min(outLights.length, 6);
  outLights.forEach((l, i) => { if (l.castShadow === undefined) l.castShadow = i === 1; });
  const [ft, ftint, wtint, gloss] = SHELLS[kind];
  const floorTex = tileTex(ft, 3), wallTex = tileTex('concrete', 7);
  const planes = {
    grounds: [{ x0: X0, x1: X1, z0: 38.4, z1: 38.4 + (ctx.floorD === undefined ? D : zOf(ctx.floorD)), y: 0, tex: floorTex, tileW: 32, tileD: 32, gloss, puddles: 0.15, seed: 5, tint: ftint }],
    walls: [
      { x: X0, z0: 38.4, z1: 38.4 + D, y0: ctx.minY || 0, y1: H, tex: wallTex, tileW: 64, tileH: 64, facing: 1, gloss: 0.3, tint: wtint },
      { x: X1, z0: 38.4, z1: 38.4 + D, y0: ctx.minY || 0, y1: H, tex: wallTex, tileW: 64, tileH: 64, facing: -1, gloss: 0.3, tint: wtint },
    ],
  };
  const levels = ctx.levels.map((l) => ({ floorY: l.floorY, x0: X0 + (l.x0 || 0), x1: X0 + (l.x1 === undefined ? W : l.x1), zRel: zOf(l.d) }));
  for (const g of ctx.grounds) planes.grounds.push({ x0: X0 + g.x0, x1: X0 + g.x1, z0: 38.4 + zOf(g.d0), z1: 38.4 + zOf(g.d1), y: g.y, tex: floorTex, tileW: 32, tileD: 32, gloss, puddles: 0, seed: 7, tint: g.tint || ftint });
  for (const l of levels) planes.grounds.push({ x0: l.x0, x1: l.x1, z0: 38.4 + l.zRel, z1: 38.4 + D, y: l.floorY, tex: floorTex, tileW: 32, tileD: 32, gloss: gloss * 0.8, puddles: 0, seed: 6, tint: ftint });
  const spots = ctx.spots.map((p) => ({ x: Math.round(X0 + p.x * W), y: p.y || 0, zRel: zOf(p.d), pose: p.pose }));
  for (const [x, d, pose] of SPOTS[kind] || []) spots.push({ x: Math.round(X0 + x * W), y: 0, zRel: zOf(d), pose });
  const fx = ctx.fx.map((f) => ({ type: f.type, x: Math.round(X0 + f.x * W), y: f.y, zRel: zOf(f.d) }));
  for (const [type, x, y, d] of FX[kind] || []) fx.push({ type, x: Math.round(X0 + x * W), y, zRel: zOf(d) });
  return {
    layers, lights: outLights, planes, spots, fx,
    walk: { zRel: walkZ, x0: X0 + 6, x1: X1 - 6, floorY: 0 },
    frame: { zRel: frame.z },
    levels, stairs: ctx.stairs.map((s) => ({ x0: X0 + s.x0, x1: X0 + s.x1, fromY: s.fromY, toY: s.toY, zRel: zOf(s.d) })),
    door: { x: slot.doorX, w: slot.doorW },
    info: { kind, width: W, depth: D, storeys: H >= 150 ? 2 : 1, cards: layers.map((l) => ({ name: l.piece.name, zRel: l.zRel })) },
  };
}

const WALLS = new Map();
/** The party walls of a room w x h: two brick strips 8 px wide at x 0 and w, on one piece w + 8 wide, with their
 *  bonds ('muro-local-<shop>': src/destruct registers it as the building, brick by brick). Cached. */
function partyWalls(w, h, id = 'x') {
  const key = 'm' + w + ':' + h + ':' + id;
  if (!WALLS.has(key)) {
    const b = new Slab('muro-local-' + id, w + 8, h), s = b.s, B = PAL.brick;
    for (const x of [0, w]) {
      s.rect(x, 0, 8, h, { c: mix(B[0], PAL.concrete[1], 0.6), h: 4, g: GLOSS.concrete, e: 0 });          // one level: one loncha, one draw
      s.bricks(x, 0, 8, h, 8, 4, (cx, cy, cw, ch, col, row, r) => s.rect(cx, cy, Math.max(1, cw - 1), Math.max(1, ch - 1), { c: B[r > 0.82 ? 3 : r < 0.18 ? 1 : 2], h: 4, g: GLOSS.concrete, e: 0 }), { seed: w + x, offset: 0.5 });
      recordBond(s, { kind: 'ladrillo', x, y: 0, w: 8, h, bw: 8, bh: 4, offset: 4 });
    }
    WALLS.set(key, b.done());
  }
  return WALLS.get(key);
}
/** The last layer behind a shop: its load-bearing back wall, dark cast concrete, w x h ('estructura-muro-carga':
 *  src/destruct keeps the 'estructura-' pieces standing). Cached. */
function backFill(w, h) {
  const key = 'f' + w + ':' + h;
  if (!WALLS.has(key)) {
    const b = new Slab('estructura-muro-carga', w, h);
    b.s.rect(0, 0, w, h, { c: mix(PAL.concrete[0], PAL.coat[0], 0.6), h: 2, g: GLOSS.concrete, e: 0 });
    b.s.noise(0, 0, w, h, [null, null, { sh: -0.3, atop: true }, { sh: 0.15, atop: true }], { scale: 14, seed: w * 7 + h });
    for (let y = 20; y < h; y += 24) b.s.hline(0, y, w, { sh: -0.4, atop: true });
    WALLS.set(key, b.done());
  }
  return WALLS.get(key);
}

/**
 * Put a room in a scene: its cards on `layer` (the facade layer, z = 38.4) at dz = zRel and scale p (one texel =
 * one world px), its planes and its lights. The cards are drawn behind everything the facade layer carries at
 * dz <= 0, so the building's own wall around the opening covers the room.
 * @param {Object} scene  engine scene @param {Object} layer  the facade layer @param {Object} room  from makeRoom
 * @param {{placer?: Object, tags?: Object, maxLights?: number, shadows?: number}} [o]  placer: a createPlacer()
 *        of src/world/atlas.js (the cards go through the layer's atlas; their sprites exist after its commit());
 *        tags: sprite tags of every card; maxLights: keep the light onto the pavement and the strongest others up
 *        to this count; shadows: how many of the kept lights may cast shadows (default: as the room says)
 * @returns {{sprites: Object[], lights: Object[], grounds: Object[], walls: Object[]}}  sprites: live sprites, or
 *          the placer's handles ({ sprites } filled by commit())
 */
export function placeRoom(scene, layer, room, o = {}) {
  const p = parallax(layer.z);
  const out = { sprites: [], lights: [], grounds: [], walls: [] };
  for (const L of room.layers) {
    const opts = { dz: L.zRel - (layer.z - 38.4), scale: p, lights: false };
    if (o.placer) out.sprites.push(o.placer.place(layer, L.piece, L.x * p, L.y * p, { ...opts, each: o.tags ? () => ({ tags: o.tags }) : undefined }));
    else out.sprites.push(...placePiece(layer, L.piece, L.x * p, L.y * p, { ...opts, sprite: o.tags ? { tags: o.tags } : undefined }).sprites);
  }
  for (const g of room.planes.grounds) out.grounds.push(scene.addGround(g));
  for (const w of room.planes.walls) out.walls.push(scene.addWall(w));
  let kept = room.lights;
  if (o.maxLights !== undefined && kept.length > o.maxLights) {
    const rest = kept.slice(1).sort((a, b) => (b.intensity || 1) * (b.radius || 80) - (a.intensity || 1) * (a.radius || 80));
    kept = [kept[0], ...rest.slice(0, Math.max(0, o.maxLights - 1))];
  }
  let shadows = o.shadows === undefined ? Infinity : o.shadows;
  for (const l of kept) {
    const spec = { ...l, z: 38.4 + l.zRel };
    if (spec.castShadow) { if (shadows > 0) shadows--; else spec.castShadow = false; }
    delete spec.zRel;
    if (l.dir) { spec.dirX = l.dir[0]; spec.dirY = l.dir[1]; spec.dirZ = l.dir[2]; delete spec.dir; }
    const light = scene.addLight(spec);
    light.tag = l.tag;
    out.lights.push(light);
  }
  return out;
}

/**
 * The painting kit of the rooms, for the other room generators of the city kit (floors.js): the Card class, the
 * small painters and inRoom(h, fn), which runs fn with the cards in ROOM mode (life size, h tall, no shell).
 */
export const ROOM_KIT = {
  Card, lit, sil, person, stool, tubeLamp, bulb, poster, tiles, bottle, wisps, monitor, capsule, pack, cityScreen, tileTex,
  loose,
  /** run fn with the cards in ROOM mode; returns { result, loose } (the loose things painted meanwhile).
   *  o.loose false: the loose things are painted on the cards (a baked room) */
  inRoom(h, fn, o = {}) {
    ROOM = { h };
    LOOSE = o.loose === false ? null : [];
    try { return { result: fn(), loose: LOOSE || [] }; } finally { ROOM = null; LOOSE = null; }
  },
};
