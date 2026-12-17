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
import { FONT_TINY } from '../font.js';
import { M, LIGHT, GLOWS, Rng, Slab, dim, revolve, ball, neonText } from './core.js';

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

class Card {
  /**
   * @param {string} name @param {number} w  opening width @param {number} d  depth behind the front card (world px)
   * @param {{back?: boolean, ceil?: number}} [o]
   */
  constructor(name, w, d, o = {}) {
    this.d = d;
    this.w = w;
    this.mx = 6 + Math.round(d * 0.9);
    this.ceil = o.ceil || CEIL;
    this.top = Math.round(this.ceil * ROOM_SY) + 8 + Math.round(d * 0.45);
    this.fl = 3 + Math.round(d * 0.34);
    this.b = new Slab(name, w + 2 * this.mx, this.top + this.fl, { ax: this.mx, ay: this.fl });
    this.s = this.b.s;
  }
  /** surface x of room x */
  X(x) { return Math.round(this.mx + x); }
  /** surface row of the TOP of a texel at height y (its bottom edge is at y), room units squeezed by ROOM_SY */
  Y(y) { return this.top - Math.round(y * ROOM_SY) - 1; }
  /** rows [y0, y1) of the surface covered by room heights y .. y + h (at least one row when h >= 1) */
  span(y, h) {
    const a = Math.round(y * ROOM_SY);
    const b = Math.max(a + (h >= 1 ? 1 : 0), Math.round((y + h) * ROOM_SY));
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
    const { w, mx, top, fl, s } = this;
    const lw = o.left === undefined ? 0 : o.left, rw = o.right === undefined ? 0 : o.right;
    s.rect(0, 0, mx - lw, top + fl, wall);
    s.rect(mx + w + rw, 0, mx - rw, top + fl, wall);
    const cy = top - Math.round(this.ceil * ROOM_SY);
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
    priceBoard(sh, Math.round(w * 0.78) - 8, 46, 26, 22, ['CAÑA 2,5', 'VINO 3', 'TAPA 4,5'], lit('#24302a', 0.08, 1), { c: PAL.paper[3], e: dim(PAL.paper[2], 0.35), h: 2 }, lit(M.wood[1], 0.2, 1));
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
    priceBoard(bk, Math.round(w * 0.5) - mw - 1, 64, mw, 16, ['RAMEN 8', 'UDON 7', 'GYOZA 6'], lit(PAL.paper[3], 0.3, 1), { c: R[0], e: dim(R[0], 0.4), h: 2 }, lit(M.wood[0], 0.2, 1));
    priceBoard(bk, Math.round(w * 0.5) + 1, 64, mw, 16, ['SOPA 6', 'ARROZ 5', 'TÉ 2'], lit(PAL.paper[3], 0.3, 1), { c: R[0], e: dim(R[0], 0.4), h: 2 }, lit(M.wood[0], 0.2, 1));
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
    neonText(sh.s, 'ABIERTO', sh.X(Math.round(w * 0.82)), sh.Y(70), { color: 'magenta', level: 4, align: 'center' });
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
