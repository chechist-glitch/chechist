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
import { FONT_TINY, toGlyphs } from '../font.js';
import { M, LIGHT, GLOWS, Rng, Slab, dim, revolve, ball, neonText, placePiece } from './core.js';
import { makeGroundTile } from './ground.js';
import { parallax } from '../../constants.js';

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
   * @param {{back?: boolean, ceil?: number}} [o]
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
      this.fl = 0;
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
  Y(y) { return this.top - Math.round(y * this.sy) - 1; }
  /** rows [y0, y1) of the surface covered by room heights y .. y + h (at least one row when h >= 1) */
  span(y, h) {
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
  text(str, x, y, m, align = 'center') { this.s.text(str, this.X(x), this.Y(y), { font: FONT_TINY, mat: m, align }); return this; }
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
  c.r(cx - 5, seat, 11, 3, seatM).r(cx - 4, seat + 3, 9, 1, seatM);
  c.hl(cx - 5, seat + 2, 11, { sh: 0.8, atop: true });
  c.ln(cx - 3, seat - 1, cx - 5, 0, legM).ln(cx + 3, seat - 1, cx + 5, 0, legM).vl(cx, 1, seat - 1, legM);
  c.hl(cx - 4, Math.round(seat * 0.33), 9, ringM);
}

/** a fluorescent tube on the ceiling (ceiling of this card) */
function tubeLamp(c, x, w, G) {
  c.r(x - 1, c.ceil - 3, w + 2, 3, { c: M.metalPale[1], e: dim(G[0], 0.4), h: 1, g: GLOSS.metal });
  c.r(x, c.ceil - 4, w, 1, { c: PAL.paper[4], e: G[3], h: 2, g: GLOSS.glass });
}

/** a bare bulb on a cord */
function bulb(c, x, y, G) {
  c.vl(x, y + 3, c.ceil - y - 3, { c: IR[0], e: dim(G[0], 0.3), h: 1 });
  c.r(x - 1, y + 2, 3, 2, { c: IR[1], e: dim(G[0], 0.3), h: 2 });
  ball(c.s, c.X(x) + 0.5, c.Y(y) + 0.5, 2.2, 2, 2, [PAL.paper[2], PAL.paper[3], PAL.paper[4], PAL.paper[4]], { g: GLOSS.glass, e: [G[3], G[3]], flat: true });
}

/** a framed poster / picture on a wall */
function poster(c, x, y, w, h, rnd, G, k = 0.25) {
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
  // 1.5 m wide: walls of phone cases in blister packs to the ceiling, a TV with a city view, the seller on a stool
  // behind a low glass counter of chargers, a REPARACIÓN neon box, bare bulbs and a teal tube, cables everywhere
  kiosco(w, rnd, lights, ctx) {
    const CY = PAL.neonCyan, WA = GLOWS.warm;
    const wallM = lit(mix(PAL.wood[1], PAL.coat[1], 0.4), 0.1);
    const out = [];
    const pack = (c, x, y) => {
      const col = rnd.pick([PAL.neonRed[1], PAL.denim[2], PAL.paper[3], PAL.coat[2], PAL.plasticYellow[1], PAL.leaf[1], PAL.neonMagenta[1]]);
      c.r(x, y, 5, 8, lit(mix(PAL.glass[2], PAL.paper[3], 0.5), 0.2, 2, GLOSS.plastic)).r(x + 1, y + 1, 3, 6, lit(col, 0.3, 3, GLOSS.plastic)).p(x + 2, y + 7, lit(PAL.coat[0], 0.05, 3));
    };
    const bk = new Card('kiosco-fondo', w, 64);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    for (let y = 46; y < bk.ceil - 9; y += 10) for (let x = 2; x < w - 6; x += 6) pack(bk, x, y);
    const tw = Math.min(30, w - 16), tx = Math.round((w - tw) / 2);
    bk.r(tx - 1, 36, tw + 2, 18, lit(PAL.coat[0], 0.05, 2)).r(tx, 37, tw, 16, { c: PAL.winCool[1], e: PAL.winCool[2], h: 3, g: GLOSS.glass });
    for (let x = tx + 2; x < tx + tw - 2; x += 3) bk.vl(x, 38, rnd.int(3, 10), { e: rnd.pick([PAL.winCool[3], PAL.neonWhite[2], PAL.winAmber[1]]), atop: true });
    out.push(bk);
    const sh = new Card('kiosco-paredes', w, 40);
    for (const [x0, x1] of [[0, Math.round(w * 0.22)], [Math.round(w * 0.78), w]]) for (let y = 30; y < sh.ceil - 9; y += 10) for (let x = x0 + 1; x < x1 - 4; x += 6) pack(sh, x, y);
    const nx = Math.round(w * 0.5);
    sh.r(nx - 16, sh.ceil - 14, 32, 9, lit(PAL.coat[0], 0.05, 3)).text('REPARA', nx, sh.ceil - 7, { c: PAL.neonRed[1], e: PAL.neonRed[2], h: 4 });
    bulb(sh, 6, sh.ceil - 12, WA); bulb(sh, w - 7, sh.ceil - 10, WA);
    for (let k = 0; k < 5; k++) sh.ln(rnd.int(0, w), sh.ceil - 1, rnd.int(0, w), sh.ceil - rnd.int(6, 14), lit(PAL.rubber[0], 0.05, 2));
    out.push(sh);
    const st = new Card('kiosco-vendedor', w, 22);
    person(st, Math.round(w * 0.5), 0, 62, sil(CY[1], 0.22), { seated: true, shirt: lit(PAL.coat[3], 0.1, 2) });
    st.r(Math.round(w * 0.5) - 5, 0, 10, 22, lit(PAL.coat[1], 0.06, 1));
    ctx.spots.push({ x: 0.5, d: 22, pose: 'sentado' });
    out.push(st);
    const ct = new Card('kiosco-mostrador', w, 6);
    for (const [x0, x1] of [[0, Math.round(w * 0.36)], [Math.round(w * 0.64), w]]) {
      ct.r(x0, 0, x1 - x0, 34, lit(mix(PAL.wood[1], PAL.coat[1], 0.2), 0.12, 2, GLOSS.wood)).r(x0, 34, x1 - x0, 2, lit(PAL.wood[3], 0.2, 3));
      for (let y = 4; y < 30; y += 10) for (let x = x0 + 1; x < x1 - 4; x += 6) pack(ct, x, y);
      ct.r(x0 + 2, 36, 12, 6, lit(PAL.paper[3], 0.3, 4)).text('FUNDA', x0 + 8, 41, { c: PAL.coat[0], e: 0, h: 5 });
    }
    out.push(ct);
    lights.push([sh, w * 0.5, sh.ceil - 3, { color: LIGHT.cyan, intensity: 0.9, radius: 80, dz: -4, tag: 'lamp' }]);
    lights.push([st, w * 0.5, 50, { color: LIGHT.cool, intensity: 0.6, radius: 50, dz: -6, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- CLÍNICA
  // narrow and deep: an operating lamp on a ceiling arm over a reclining chair, monitors with green traces on
  // carts, prosthetic arms hanging on the wall, shelves of jars, a curtain, cold tubes and a red neon cross
  clinica(w, rnd, lights, ctx) {
    const CY = PAL.neonCyan, RD = PAL.neonRed, GR = PAL.neonGreen;
    const wallM = lit(mix(PAL.tileWhite[1], PAL.verdigris[0], 0.35), 0.12, 0, 0.3);
    const white = mix(PAL.clothWhite[2], PAL.verdigris[1], 0.25);
    const monitor = (c, x, y, sz) => {
      c.r(x, y, sz + 3, sz, lit(white, 0.14, 3, GLOSS.plastic)).r(x + 2, y + 2, sz - 2, sz - 4, { c: PAL.coat[0], e: dim(CY[0], 0.8), h: 4, g: GLOSS.glass });
      for (let k = 0; k < sz - 4; k++) c.p(x + 2 + k, y + 4 + Math.round(1.5 * Math.sin(k * 1.3)) + (k % 5 === 0 ? 2 : 0), { e: GR[2], atop: true });
    };
    const out = [];
    const bk = new Card('clinica-fondo', w, 64);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    tiles(bk, 0, 0, w, 30, lit(mix(PAL.tileWhite[1], PAL.verdigris[1], 0.3), 0.12, 0, GLOSS.tile), lit(PAL.coat[1], 0.06), 6, rnd);
    const cx = Math.round(w * 0.7);
    bk.r(cx, 0, Math.round(w * 0.22), 62, lit(mix(PAL.paper[2], PAL.verdigris[1], 0.3), 0.12, 1, GLOSS.cloth));
    for (let x = cx + 2; x < cx + Math.round(w * 0.22); x += 3) bk.vl(x, 2, 58, lit(PAL.paper[1], 0.08, 1));
    for (let x = 6; x < Math.round(w * 0.6); x += rnd.int(9, 13)) bk.r(x, 54, 3, rnd.int(8, 12), lit(rnd.pick([PAL.paper[2], M.metal[2]]), 0.12, 1));
    tubeLamp(bk, Math.round(w * 0.3), Math.round(w * 0.3), PAL.neonWhite);
    out.push(bk);
    const sh = new Card('clinica-pared', w, 46);
    for (let k = 0; k < 3; k++) {                                              // prosthetic arms on hooks
      const x = 6 + k * 9;
      sh.vl(x + 2, 64, 6, lit(M.metal[2], 0.15, 2)).r(x, 40, 5, 24, lit(rnd.pick([PAL.coat[2], PAL.paper[2], M.metal[2]]), 0.18, 3, GLOSS.metal)).r(x - 1, 34, 7, 6, lit(M.metal[1], 0.15, 3));
      sh.r(x + 1, 46, 3, 2, lit(PAL.neonRed[0], 0.3, 4));
    }
    for (const y of [44, 56]) {
      sh.r(Math.round(w * 0.36), y - 2, Math.round(w * 0.3), 2, lit(white, 0.18, 2));
      for (let x = Math.round(w * 0.36) + 2; x < Math.round(w * 0.66) - 4; x += 5) sh.r(x, y, 4, rnd.int(5, 8), lit(mix(PAL.glass[2], PAL.albero[1], 0.4), 0.22, 3, GLOSS.glass)).hl(x, y + 4, 4, lit(PAL.paper[4], 0.2, 3));
    }
    monitor(sh, w - 26, 50, 16);
    out.push(sh);
    const st = new Card('clinica-sillon', w, 26);
    const ch = Math.round(w * 0.5);
    st.r(ch - 14, 0, 28, 4, lit(white, 0.14, 2, GLOSS.plastic)).r(ch - 4, 4, 8, 12, lit(M.metal[2], 0.12, 2, GLOSS.metal));
    st.r(ch - 20, 16, 34, 6, lit(mix(PAL.clothWhite[2], PAL.coat[2], 0.2), 0.16, 3, GLOSS.plastic)).r(ch + 10, 20, 8, 22, lit(mix(PAL.clothWhite[2], PAL.coat[2], 0.2), 0.16, 4, GLOSS.plastic)).r(ch + 11, 42, 7, 6, lit(PAL.clothWhite[3], 0.16, 4));
    st.r(ch - 26, 12, 8, 6, lit(PAL.coat[2], 0.1, 3));
    st.vl(ch, 74, st.ceil - 74, lit(M.metalPale[2], 0.15, 2)).ln(ch, 74, ch - 12, 66, lit(M.metalPale[2], 0.15, 3));
    st.r(ch - 20, 62, 16, 4, lit(M.metalPale[3], 0.25, 4, GLOSS.metal));
    for (let k = 0; k < 4; k++) st.p(ch - 18 + k * 4, 62, { c: PAL.paper[4], e: PAL.neonWhite[3], h: 5 });
    monitor(st, 4, 40, 14);
    st.r(4, 0, 16, 40, lit(white, 0.12, 2, GLOSS.plastic)).hl(6, 20, 12, lit(PAL.coat[2], 0.1, 3));
    ctx.spots.push({ x: 0.5, d: 26, pose: 'tumbado' }, { x: 0.25, d: 26, pose: 'de pie' });
    out.push(st);
    const fr = new Card('clinica-mesa', w, 6);
    fr.r(2, 0, Math.round(w * 0.3), 34, lit(white, 0.12, 2, GLOSS.plastic)).r(0, 34, Math.round(w * 0.3) + 4, 2, lit(white, 0.18, 3));
    for (let y = 6; y < 32; y += 9) fr.hl(4, y, Math.round(w * 0.3) - 4, lit(PAL.coat[2], 0.08, 3)).r(Math.round(w * 0.15), y + 3, 4, 1, lit(M.metalPale[3], 0.2, 3));
    fr.r(6, 36, 14, 4, lit(M.metal[2], 0.18, 4)).r(22, 36, 6, 7, lit(mix(PAL.glass[2], PAL.albero[1], 0.4), 0.2, 4, GLOSS.glass));
    fr.r(w - 14, 0, 10, 16, lit(M.metal[1], 0.1, 3)).r(w - 15, 16, 12, 2, lit(M.metal[2], 0.12, 3));
    out.push(fr);
    lights.push([bk, w * 0.5, bk.ceil - 6, { color: LIGHT.cool, intensity: 1.0, radius: 110, dz: -30, tag: 'lamp' }]);
    lights.push([st, w * 0.5 - 12, 60, { type: 'spot', dir: [0, -1, 0.1], angle: 0.7, color: LIGHT.white, intensity: 1.8, radius: 90, dz: -4, tag: 'lamp' }]);
    lights.push([sh, w - 18, 56, { color: LIGHT.green, intensity: 0.4, radius: 40, dz: -4, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- HOTEL CÁPSULA
  // double height: two decks of capsules with warm portholes, a steel gallery with its railing on the upper deck,
  // the reception desk, a shoe rack and a drinks machine below, green tubes, an EXIT sign
  capsulas(w, rnd, lights, ctx) {
    const H = ctx.h, two = H >= 150, up = two ? 92 : 0;
    const wallM = lit(mix(PAL.tileWhite[1], PAL.leaf[0], 0.3), 0.1, 0, 0.3);
    const shellM = mix(PAL.clothWhite[1], PAL.leaf[0], 0.2);
    const pod = (c, x, y, pw, ph) => {
      c.r(x, y, pw, ph, lit(shellM, 0.12, 2, GLOSS.plastic));
      c.r(x + 2, y + 2, pw - 4, ph - 4, { c: mix(PAL.winWarm[1], PAL.coat[0], 0.3), e: dim(PAL.winWarm[2], 0.6), h: 3, g: GLOSS.glass });
      c.r(x + 3, y + 3, pw - 6, 3, lit(PAL.paper[3], 0.35, 4)).p(x + Math.round(pw / 2), y + ph - 4, { c: PAL.paper[4], e: PAL.winWarm[3], h: 4 });
      c.hl(x + 1, y + ph - 1, pw - 2, lit(PAL.clothWhite[3], 0.2, 3));
    };
    const out = [];
    const bk = new Card('capsulas-fondo', w, 64);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    const pw = 22, ph = 18, n = Math.max(2, Math.floor((w - 20) / (pw + 2)));
    const px0 = Math.round((w - n * (pw + 2)) / 2);
    for (let r = 0; r < (two ? 2 : 1); r++) for (let i = 0; i < n; i++) pod(bk, px0 + i * (pw + 2), up + 6 + r * (ph + 2), pw, ph);
    if (two) for (let r = 0; r < 3; r++) for (let i = Math.floor(n / 2) - 1; i <= Math.floor(n / 2); i++) pod(bk, px0 + i * (pw + 2), 4 + r * (ph + 2) + 6, pw, ph);
    for (let x = px0 + Math.floor(n / 2) * (pw + 2) - 2; x < px0 + Math.floor(n / 2) * (pw + 2); x++) bk.vl(x, 4, (two ? 88 : 60), lit(M.metal[2], 0.15, 3));
    tubeLamp(bk, Math.round(w * 0.2), Math.round(w * 0.25), PAL.winGreen);
    tubeLamp(bk, Math.round(w * 0.55), Math.round(w * 0.25), PAL.winGreen);
    out.push(bk);
    if (two) {
      // the upper deck: its slab edge and railing at the front of the mezzanine
      const gl = new Card('capsulas-galeria', w, 34);
      gl.r(0, up - 6, w, 6, lit(M.metal[1], 0.12, 3, GLOSS.metal)).hl(0, up - 1, w, lit(M.metal[3], 0.25, 4));
      gl.hl(0, up + 22, w, lit(M.metalPale[2], 0.25, 4, GLOSS.metal)).hl(0, up + 12, w, lit(M.metalPale[2], 0.2, 4));
      for (let x = 2; x < w; x += 18) gl.vl(x, up, 22, lit(M.metalPale[2], 0.2, 4));
      gl.r(Math.round(w * 0.45), up - 14, 30, 7, lit(PAL.paper[3], 0.3, 4)).text('HUÉSPED', Math.round(w * 0.45) + 15, up - 9, { c: PAL.coat[0], e: 0, h: 5 });
      tubeLamp(gl, Math.round(w * 0.15), Math.round(w * 0.3), PAL.winGreen);
      ctx.levels.push({ floorY: up, d: 34 });
      ctx.spots.push({ x: 0.3, d: 34, y: up, pose: 'de pie' });
      out.push(gl);
    }
    const st = new Card('capsulas-recepcion', w, 22);
    const rx = Math.round(w * 0.06), rw = Math.round(w * 0.3);
    st.r(rx, 0, rw, 34, lit(mix(PAL.wood[1], PAL.coat[1], 0.3), 0.12, 2, GLOSS.wood)).r(rx - 2, 34, rw + 4, 3, lit(M.metal[3], 0.25, 3, GLOSS.metal));
    st.r(rx + 8, 37, 10, 7, lit(PAL.coat[1], 0.1, 4)).r(rx + 9, 38, 8, 5, { c: PAL.winCool[1], e: PAL.winCool[2], h: 5 });
    person(st, rx + Math.round(rw * 0.6), 0, 64, sil(PAL.winGreen[2], 0.2));
    st.r(rx + 2, 50, 20, 7, lit(PAL.paper[3], 0.3, 2)).text('RECEP', rx + 12, 56, { c: PAL.coat[0], e: 0, h: 3 });
    const vx = w - 28;
    st.r(vx, 0, 20, 56, lit(PAL.leaf[0], 0.18, 2, GLOSS.plastic)).r(vx + 2, 18, 12, 32, { c: PAL.winGreen[0], e: dim(PAL.winGreen[2], 0.6), h: 3, g: GLOSS.glass });
    for (let y = 22; y < 48; y += 6) for (let x = vx + 3; x < vx + 13; x += 3) st.r(x, y, 2, 3, lit(rnd.pick([PAL.neonRed[1], PAL.plasticYellow[1], PAL.denim[2]]), 0.4, 4));
    st.r(vx - 30, 0, 26, 40, lit(mix(PAL.wood[1], PAL.coat[1], 0.3), 0.1, 2));
    for (let y = 4; y < 38; y += 8) for (let x = vx - 28; x < vx - 6; x += 7) st.r(x, y, 5, 3, lit(rnd.pick([PAL.coat[2], PAL.paper[2], PAL.neonRed[0]]), 0.15, 3));
    ctx.spots.push({ x: 0.2, d: 22, pose: 'detrás del mostrador' });
    out.push(st);
    const fr = new Card('capsulas-entrada', w, 4);
    fr.r(Math.round(w * 0.42), 0, Math.round(w * 0.16), 1, lit(PAL.coat[0], 0.04, 1));
    fr.r(w - 30, up + (two ? 50 : 48), 24, 8, { c: PAL.neonRed[0], e: PAL.neonRed[1], h: 3 }).text('SALIDA', w - 18, up + (two ? 57 : 55), { c: PAL.paper[4], e: PAL.neonRed[3], h: 4 });
    out.push(fr);
    lights.push([bk, w * 0.5, (two ? 150 : 80), { color: LIGHT.fluor, intensity: 1.1, radius: 140, dz: -30, tag: 'lamp' }]);
    lights.push([bk, w * 0.5, up + 20, { color: LIGHT.warm, intensity: 0.7, radius: 90, dz: -8, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- SALÓN DE JUEGOS
  // wide and two storeys high: rows of slot machines with bright toppers and screens, stools, a mezzanine with
  // more machines behind its railing, a stair on the right, purple and amber tubes in rows, smoke
  salon(w, rnd, lights, ctx) {
    const H = ctx.h, two = H >= 150, up = two ? 92 : 0;
    const PU = PAL.neonViolet, AM = PAL.neonAmber;
    const wallM = lit(mix(PAL.coat[1], PU[0], 0.35), 0.08);
    const SC = [PAL.neonCyan, PAL.neonMagenta, AM, PAL.neonGreen, PAL.neonRed, PU];
    const slot = (c, x, y, sw, sh, lvl, k) => {
      const S = rnd.pick(SC);
      c.r(x, y, sw, sh, lit(PAL.coat[0], 0.08, lvl)).r(x - 1, y + sh - 9, sw + 2, 9, { c: S[0], e: dim(S[2], k), h: lvl + 1, g: GLOSS.glass });
      c.r(x + 2, y + Math.round(sh * 0.45), sw - 4, Math.round(sh * 0.3), { c: S[0], e: dim(rnd.pick(SC)[2], k * 0.9), h: lvl + 1, g: GLOSS.glass });
      c.r(x - 1, y + Math.round(sh * 0.36), sw + 2, 3, lit(PAL.coat[2], 0.12, lvl + 2)).vl(x, y + 2, sh - 4, { e: dim(S[1], 0.6), atop: true }).vl(x + sw - 1, y + 2, sh - 4, { e: dim(S[1], 0.6), atop: true });
    };
    const tubes = (c, y, col) => { for (let x = 4; x < w - 30; x += rnd.int(50, 70)) c.r(x, y, rnd.int(26, 40), 1, { c: PAL.paper[4], e: col[2], h: 2, g: GLOSS.glass }); };
    const out = [];
    const bk = new Card('salon-fondo', w, 64);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    for (let x = 10; x < w - 20; x += 22) slot(bk, x, 0, 16, 50, 1, 0.7);
    if (two) for (let x = 14; x < w - 24; x += 24) slot(bk, x, up + 4, 16, 46, 1, 0.65);
    tubes(bk, two ? 84 : 80, AM);
    out.push(bk);
    if (two) {
      const gl = new Card('salon-entreplanta', w, 40);
      gl.r(0, up - 8, w, 8, lit(PAL.coat[1], 0.1, 3)).hl(0, up - 1, w, lit(AM[1], 0.5, 4));
      for (let x = 8; x < w - 50; x += 30) slot(gl, x, up, 18, 54, 2, 0.8);
      gl.hl(0, up + 20, w - 44, lit(M.brass[3], 0.3, 5, GLOSS.metal)).hl(0, up + 10, w - 44, lit(M.brass[2], 0.2, 5));
      for (let x = 2; x < w - 44; x += 16) gl.vl(x, up, 20, lit(M.brass[2], 0.25, 5));
      tubes(gl, H - 8, PU);
      // the stair on the right: a flight of steps from the floor to the mezzanine
      const sx = w - 44;
      for (let k = 0; k < 12; k++) gl.r(sx + k * 3, Math.round(k * up / 12), 44 - k * 3, Math.round(up / 12) + 1, lit(mix(PAL.coat[1], PU[0], 0.3), 0.12, 2));
      gl.ln(sx, 18, sx + 36, up + 18, lit(M.metalPale[3], 0.3, 4)).ln(sx, 8, sx + 36, up + 8, lit(M.metalPale[2], 0.2, 4));
      ctx.levels.push({ floorY: up, d: 40, x0: 0, x1: w - 44 });
      ctx.stairs.push({ x0: sx, x1: w - 4, fromY: 0, toY: up, d: 40 });
      ctx.spots.push({ x: 0.3, d: 40, y: up, pose: 'jugando' }, { x: 0.55, d: 40, y: up, pose: 'jugando' });
      out.push(gl);
    }
    for (const [d, k, i] of [[24, 0.75, 0], [8, 0.6, 1]]) {
      const c = new Card('salon-fila' + i, w, d);
      for (let x = (i ? 4 : 18); x < w - (two ? 50 : 6); x += i ? 46 : 34) {
        slot(c, x, 0, i ? 22 : 18, i ? 66 : 58, 2, k);
        c.r(x + 4, 22, 10, 3, lit(PAL.neonRed[0], 0.2, 3)).vl(x + 9, 0, 22, lit(M.metalPale[2], 0.15, 2));
      }
      if (i === 0) tubes(c, two ? up - 12 : 82, PU);
      ctx.spots.push({ x: i ? 0.25 : 0.6, d, pose: 'jugando' });
      out.push(c);
    }
    ctx.fx.push({ type: 'smoke', x: 0.5, y: two ? 120 : 60, d: 30 });
    lights.push([bk, w * 0.5, H - 10, { color: LIGHT.violet, intensity: 1.2, radius: 160, dz: -30, tag: 'lamp' }]);
    lights.push([out[out.length - 1], w * 0.3, 60, { color: LIGHT.amber, intensity: 0.9, radius: 110, dz: -4, tag: 'lamp' }]);
    if (two) lights.push([out[1], w * 0.5, H - 10, { color: LIGHT.magenta, intensity: 0.8, radius: 120, dz: -4, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- CLUB
  // a red stairwell going down: walls plastered with posters, steps receding into red haze, a handrail, the
  // doorman, the CLUB DE BAILE ABIERTO neon box, bass light pulsing at the bottom
  club(w, rnd, lights, ctx) {
    const RD = PAL.neonRed;
    const wallM = lit(mix(RD[0], PAL.coat[0], 0.45), 0.3);
    const out = [];
    const bk = new Card('club-fondo', w, 64);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, lit(mix(RD[0], RD[1], 0.3), 0.6));
    for (let k = 0; k < 6; k++) bk.r(rnd.int(0, w - 10), rnd.int(10, 70), rnd.int(6, 12), rnd.int(8, 14), { c: RD[0], e: dim(RD[1], 0.5), h: 1 });
    out.push(bk);
    // the flight of steps going DOWN from the door to the back: every step a card at its depth, each lower
    const steps = 6;
    for (let k = 0; k < steps; k++) {
      const d = 12 + k * 8;
      const c = new Card('club-escalon' + k, w, d);
      const y = Math.max(0, 22 - k * 4);
      c.r(Math.round(w * 0.2), 0, Math.round(w * 0.6), y + 3, lit(mix(RD[0], PAL.coat[0], 0.6), 0.18 + 0.05 * k, 2));
      c.hl(Math.round(w * 0.2), y + 2, Math.round(w * 0.6), lit(RD[1], 0.35 + 0.05 * k, 3));
      c.r(0, 0, Math.round(w * 0.2), 90, wallM).r(Math.round(w * 0.8), 0, Math.round(w * 0.2), 90, wallM);
      for (let i = 0; i < 2; i++) poster(c, rnd.pick([2, Math.round(w * 0.82)]), rnd.int(30, 70), rnd.int(8, Math.max(9, Math.round(w * 0.16))), rnd.int(10, 16), rnd, RD[1], 0.25);
      c.p(Math.round(w * 0.22), y + 22, lit(M.metalPale[2], 0.2, 4)).p(Math.round(w * 0.78), y + 22, lit(M.metalPale[2], 0.2, 4));
      out.push(c);
    }
    const fr = new Card('club-portero', w, 4);
    person(fr, Math.round(w * 0.1) + 6, 0, 72, sil(RD[1], 0.25));
    ctx.spots.push({ x: 0.15, d: 4, pose: 'portero' }, { x: 0.5, d: 40, pose: 'bajando' });
    out.push(fr);
    ctx.stairs.push({ x0: Math.round(w * 0.2), x1: Math.round(w * 0.8), fromY: 0, toY: -40, d: 40 });
    ctx.fx.push({ type: 'smoke', x: 0.5, y: 30, d: 50 }, { type: 'flicker', x: 0.5, y: 40, d: 60 });
    lights.push([bk, w * 0.5, 30, { color: LIGHT.red, intensity: 1.6, radius: 150, dz: -10, tag: 'lamp', flicker: 'buzz' }]);
    lights.push([out[2], w * 0.5, 70, { color: LIGHT.red, intensity: 0.8, radius: 80, dz: -2, tag: 'lamp' }]);
    return out;
  },

  // ------------------------------------------------------------------------------------------- SÚPER 24 H
  // wide: aisles of shelving running into the room, a wall of lit drinks fridges at the back, the till with its
  // counter, a display case and the cashier, an OFERTAS 24H board, a red LED clock, white tube rows, a chair
  super(w, rnd, lights, ctx) {
    const WH = PAL.neonWhite;
    const wallM = lit(mix(PAL.clothWhite[1], PAL.winCool[0], 0.3), 0.12, 0, 0.3);
    const white = mix(PAL.clothWhite[2], PAL.winCool[1], 0.2);
    const BOX = [PAL.neonRed[1], PAL.plasticYellow[2], PAL.denim[2], PAL.leaf[1], PAL.paper[3], PAL.neonAmber[1], PAL.terracotta[2], PAL.neonMagenta[1]];
    const stock = (c, x0, x1, y0, rows, lvl, k = 0.3) => {
      for (let r = 0; r < rows; r++) {
        const y = y0 + r * 11;
        c.r(x0, y, x1 - x0, 2, lit(white, 0.2, lvl)).hl(x0, y + 1, x1 - x0, lit(PAL.plasticYellow[2], 0.3, lvl + 1));
        for (let x = x0 + 1; x < x1 - 3;) { const bw = rnd.int(2, 5), bh = rnd.int(4, 8); c.r(x, y + 2, bw, bh, lit(rnd.pick(BOX), k, lvl + 1, GLOSS.plastic)); x += bw + (rnd.chance(0.15) ? 1 : 0); }
      }
    };
    const tubes = (c, y) => { for (let x = 6; x < w - 40; x += rnd.int(60, 80)) tubeLamp(c, x, rnd.int(30, 44), WH); };
    const out = [];
    const bk = new Card('super-fondo', w, 64);
    bk.s.rect(0, 0, bk.b.w, bk.b.h, wallM);
    const f0 = Math.round(w * 0.3), f1 = Math.round(w * 0.82);
    for (let x = f0; x < f1; x += 22) {
      bk.r(x, 0, 21, 62, lit(M.metal[1], 0.12, 1)).r(x + 2, 4, 17, 54, { c: mix(PAL.winCool[1], PAL.coat[0], 0.3), e: dim(PAL.winCool[2], 0.55), h: 2, g: GLOSS.glass });
      for (let y = 8; y < 56; y += 8) for (let xx = x + 3; xx < x + 18; xx += 3) bk.r(xx, y, 2, 5, lit(rnd.pick(BOX), 0.5, 3, GLOSS.glass));
    }
    bk.r(Math.round(w * 0.62), 66, 18, 7, lit(PAL.coat[0], 0.05, 1)).text('3:17', Math.round(w * 0.62) + 9, 72, { c: PAL.neonRed[0], e: PAL.neonRed[2], h: 2 });
    stock(bk, 4, f0 - 6, 6, 6, 1);
    tubes(bk);
    out.push(bk);
    // aisles: shelving units that run into the room are seen end-on as tall narrow stacks at several depths
    for (const [d, i] of [[46, 0], [30, 1]]) {
      const c = new Card('super-pasillo' + i, w, d);
      const x0 = Math.round(w * (0.08 + i * 0.06)), x1 = Math.round(w * (0.4 + i * 0.05));
      c.r(x0, 0, x1 - x0, 4, lit(M.metal[1], 0.1, 2));
      stock(c, x0, x1, 4, 5 - i, 2, 0.35);
      c.r(x0 - 2, 2, 2, 58 - i * 10, lit(M.metal[2], 0.15, 3)).r(x1, 2, 2, 58 - i * 10, lit(M.metal[2], 0.15, 3));
      c.r(x1 - 14, 60 - i * 10, 14, 8, lit(PAL.plasticYellow[2], 0.4, 3)).text('HOY', x1 - 7, 67 - i * 10, { c: PAL.coat[0], e: 0, h: 4 });
      if (i === 1) tubes(c);
      out.push(c);
    }
    const ct = new Card('super-caja', w, 16);
    const cx0 = Math.round(w * 0.58), cx1 = Math.round(w * 0.86);
    person(ct, Math.round((cx0 + cx1) / 2) + 6, 0, 66, sil(WH[1], 0.2), { shirt: lit(PAL.coat[1], 0.08, 2) });
    ct.r(cx0, 0, cx1 - cx0, 40, lit(white, 0.14, 3, GLOSS.plastic)).r(cx0 - 2, 40, cx1 - cx0 + 4, 3, lit(M.metal[3], 0.25, 4, GLOSS.metal));
    ct.r(cx0 + 4, 43, 22, 12, lit(mix(PAL.glass[2], PAL.winWarm[1], 0.4), 0.35, 4, GLOSS.glass)).r(cx1 - 18, 43, 10, 9, lit(PAL.coat[1], 0.1, 5)).r(cx1 - 17, 44, 8, 6, { c: PAL.winCool[1], e: PAL.winCool[2], h: 6 });
    ct.r(cx0 + 30, 43, 4, 6, lit(PAL.leaf[1], 0.3, 5));
    ctx.spots.push({ x: 0.72, d: 16, pose: 'cajera' });
    out.push(ct);
    const fr = new Card('super-entrada', w, 4);
    fr.r(Math.round(w * 0.02), 0, Math.round(w * 0.12), 26, lit(PAL.terracotta[1], 0.15, 2)).r(Math.round(w * 0.03), 26, Math.round(w * 0.1), 10, lit(PAL.neonRed[0], 0.15, 3));
    const ch = Math.round(w * 0.2);
    fr.r(ch, 16, 14, 2, lit(M.metal[2], 0.15, 3)).vl(ch, 0, 34, lit(M.metal[2], 0.15, 3)).vl(ch + 13, 0, 16, lit(M.metal[2], 0.15, 3));
    fr.r(Math.round(w * 0.04), 50, 30, 20, lit(PAL.coat[0], 0.05, 2)).text('OFERTAS', Math.round(w * 0.04) + 15, 66, { c: PAL.plasticYellow[2], e: dim(PAL.plasticYellow[2], 0.6), h: 3 }).text('24 H', Math.round(w * 0.04) + 15, 58, { c: PAL.plasticYellow[2], e: dim(PAL.plasticYellow[2], 0.6), h: 3 });
    ctx.spots.push({ x: 0.22, d: 4, pose: 'sentado' });
    out.push(fr);
    lights.push([bk, w * 0.5, 82, { color: LIGHT.white, intensity: 1.4, radius: 170, dz: -30, tag: 'lamp' }]);
    lights.push([out[2], w * 0.4, 84, { color: LIGHT.white, intensity: 1.0, radius: 120, dz: -2, tag: 'lamp' }]);
    lights.push([bk, w * 0.55, 30, { color: LIGHT.cool, intensity: 0.6, radius: 80, dz: -6, tag: 'lamp' }]);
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
  const ctx = { h: H, spots: [], fx: [], levels: [], stairs: [] };
  const lights = [];
  ROOM = { h: H };
  let cards;
  try {
    cards = fn(W, rnd, lights, ctx);
    for (const [c, x, y, spec] of lights) c.light(x, y, spec);
  } finally { ROOM = null; }
  const dMax = Math.max(...cards.map((c) => c.d));
  const zF = Math.max(8, Math.round(D * 0.08));
  const zOf = (d) => Math.round(zF + (d / dMax) * (D - zF));
  const walkZ = Math.round(D * 0.42);
  // the way in: nothing in front of the walking plane stands in the doorway
  const dx0 = Math.round(slot.doorX - X0) - 3, dx1 = Math.round(slot.doorX + slot.doorW - X0) + 3;
  for (const c of cards) {
    if (c.d === dMax || zOf(c.d) >= walkZ) continue;
    c.s.rect(Math.max(0, dx0), c.Y(Math.min(H, 80)), Math.max(0, dx1 - Math.max(0, dx0)), c.Y(0) - c.Y(Math.min(H, 80)) + 1, { erase: true });
  }
  const layers = [], outLights = [];
  for (const c of cards.sort((a, b) => b.d - a.d)) {
    const piece = c.done();
    piece.gap = 1.0;
    const zRel = zOf(c.d);
    for (const l of piece.lights || []) {
      const o = { ...l, x: X0 + l.dx, y: l.dy, zRel: Math.max(1, Math.min(D - 1, zRel + (l.dz || 0))) };
      delete o.dx; delete o.dy; delete o.dz;
      outLights.push(o);
    }
    delete piece.lights;
    layers.push({ piece, x: X0, y: 0, zRel });
  }
  // the light of the room falling out onto the pavement
  const main = outLights[0];
  outLights.unshift({ type: 'spot', x: (slot.x0 + slot.x1) / 2, y: Math.min(H, slot.openH || 80) - 6, zRel: 6, dir: [0, -0.55, -0.85], angle: 0.9,
    color: main ? main.color : LIGHT.warm, intensity: 1.3, radius: 170, volumetric: 0.5, tag: 'shop', castShadow: true });
  outLights.length = Math.min(outLights.length, 6);
  outLights.forEach((l, i) => { if (l.castShadow === undefined) l.castShadow = i === 1; });
  const [ft, ftint, wtint, gloss] = SHELLS[kind];
  const floorTex = tileTex(ft, 3), wallTex = tileTex('concrete', 7);
  const planes = {
    grounds: [{ x0: X0, x1: X1, z0: 38.4, z1: 38.4 + D, y: 0, tex: floorTex, tileW: 32, tileD: 32, gloss, puddles: 0.15, seed: 5, tint: ftint }],
    walls: [
      { x: X0, z0: 38.4, z1: 38.4 + D, y0: 0, y1: H, tex: wallTex, tileW: 64, tileH: 64, facing: 1, gloss: 0.3, tint: wtint },
      { x: X1, z0: 38.4, z1: 38.4 + D, y0: 0, y1: H, tex: wallTex, tileW: 64, tileH: 64, facing: -1, gloss: 0.3, tint: wtint },
    ],
  };
  const levels = ctx.levels.map((l) => ({ floorY: l.floorY, x0: X0 + (l.x0 || 0), x1: X0 + (l.x1 === undefined ? W : l.x1), zRel: zOf(l.d) }));
  for (const l of levels) planes.grounds.push({ x0: l.x0, x1: l.x1, z0: 38.4 + l.zRel, z1: 38.4 + D, y: l.floorY, tex: floorTex, tileW: 32, tileD: 32, gloss: gloss * 0.8, puddles: 0, seed: 6, tint: ftint });
  const spots = ctx.spots.map((p) => ({ x: Math.round(X0 + p.x * W), y: p.y || 0, zRel: zOf(p.d), pose: p.pose }));
  for (const [x, d, pose] of SPOTS[kind] || []) spots.push({ x: Math.round(X0 + x * W), y: 0, zRel: zOf(d), pose });
  const fx = ctx.fx.map((f) => ({ type: f.type, x: Math.round(X0 + f.x * W), y: f.y, zRel: zOf(f.d) }));
  for (const [type, x, y, d] of FX[kind] || []) fx.push({ type, x: Math.round(X0 + x * W), y, zRel: zOf(d) });
  return {
    layers, lights: outLights, planes, spots, fx,
    walk: { zRel: walkZ, x0: X0 + 6, x1: X1 - 6, floorY: 0 },
    levels, stairs: ctx.stairs.map((s) => ({ x0: X0 + s.x0, x1: X0 + s.x1, fromY: s.fromY, toY: s.toY, zRel: zOf(s.d) })),
    door: { x: slot.doorX, w: slot.doorW },
    info: { kind, width: W, depth: D, storeys: H >= 150 ? 2 : 1, cards: layers.map((l) => ({ name: l.piece.name, zRel: l.zRel })) },
  };
}

/**
 * Put a room in a scene: its cards on `layer` (the facade layer, z = 38.4) at dz = zRel and scale p (one texel =
 * one world px), its planes and its lights. The cards are drawn behind everything the facade layer carries at
 * dz <= 0, so the building's own wall around the opening covers the room.
 * @param {Object} scene  engine scene @param {Object} layer  the facade layer @param {Object} room  from makeRoom
 * @returns {{sprites: Object[], lights: Object[], grounds: Object[], walls: Object[]}}
 */
export function placeRoom(scene, layer, room) {
  const p = parallax(layer.z);
  const out = { sprites: [], lights: [], grounds: [], walls: [] };
  for (const L of room.layers) out.sprites.push(...placePiece(layer, L.piece, L.x * p, L.y * p, { dz: L.zRel - (layer.z - 38.4), scale: p, lights: false }).sprites);
  for (const g of room.planes.grounds) out.grounds.push(scene.addGround(g));
  for (const w of room.planes.walls) out.walls.push(scene.addWall(w));
  for (const l of room.lights) {
    const spec = { ...l, z: 38.4 + l.zRel };
    delete spec.zRel;
    if (l.dir) { spec.dirX = l.dir[0]; spec.dirY = l.dir[1]; spec.dirZ = l.dir[2]; delete spec.dir; }
    const light = scene.addLight(spec);
    light.tag = l.tag;
    out.lights.push(light);
  }
  return out;
}
