// AZAHAR - city kit, rooftops: water tanks, ducts and plant, antennas and masts, stair heads, skylights,
// chimneys, billboard scaffolds with an advert, parapet sections - and makeRoofSet(), which lines a seeded
// selection of them up along the roof of a building.
//
// Roof clutter stands BEHIND the parapet of a facade, so a building attaches the set with POSITIVE dz
// (ROOF_DZ, farther than the wall). Round things are stacks of shrinking flat shapes; nothing is higher than
// 12 levels (a tank is a 6-level stack: at this distance that already reads as a drum).

import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, toGlyphs } from '../font.js';
import { M, LIGHT, GLOWS, Rng, Slab, edges, glow, ball, revolve, revolveH, led } from './core.js';
import { rustRun } from './fixtures.js';
import { makeAdPanel, makeNeonSign } from './signs.js';
import { makeRailing } from './attachments.js';

/** dz at which a building hangs its roof set (world px behind the facade slab). */
export const ROOF_DZ = 26;

const IR = PAL.iron;

/** Kinds of makeRoofItem. */
export const ROOF_ITEMS = ['tank', 'tankPoly', 'tankSteel', 'acRow', 'shack', 'ducts', 'chiller', 'antenna', 'mast', 'stairhead', 'skylight', 'chimney',
  'vents', 'solar', 'dishes'];
/** The kinds that makeRoofSet puts in its back row (the rest stand in front of them). */
const BIG_ITEMS = ['tank', 'tankPoly', 'tankSteel', 'shack', 'mast', 'stairhead', 'chiller'];

/**
 * One piece of rooftop clutter. Anchor: bottom-centre (it stands on the roof line).
 * @param {string} kind  one of ROOF_ITEMS
 * @param {number} seed
 * @param {{name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeRoofItem(kind, seed, o = {}) {
  const rnd = new Rng(seed);
  if (kind === 'tank') {
    // water tank on a steel stand: wooden staves (or riveted plate) with hoops, conical cap, ladder or fill pipe
    const hw = rnd.pick([13, 15, 17]);
    const dh = rnd.int(26, 34);
    const leg = rnd.int(14, 26);
    const cap = Math.round(hw * 0.7);
    const w = 2 * hw + 10;
    const h = 2 + cap + dh + 3 + leg;
    const cx = w >> 1;
    const b = new Slab(o.name || 'deposito', w, h, { ax: 'center', casts: true });
    const s = b.s;
    const W = rnd.pick([M.wood, M.wood, M.woodPale, M.rustDark]);
    const y1 = 2 + cap;
    const y2 = y1 + dh;
    for (const x of [cx - hw + 3, cx + hw - 5]) s.rect(x, y2 + 2, 2, leg + 1, { c: IR[2], h: 2, g: GLOSS.iron });
    s.rect(cx - 1, y2 + 2, 2, leg + 1, { c: IR[1], h: 1, g: GLOSS.iron });
    s.line(cx - hw + 4, y2 + 4, cx + hw - 5, y2 + leg, { c: IR[2], h: 1 }).line(cx + hw - 5, y2 + 4, cx - hw + 4, y2 + leg, { c: IR[2], h: 1 });
    s.rect(cx - hw, y2, 2 * hw, 3, { c: IR[3], h: 5, g: GLOSS.iron });
    revolve(s, cx, y1, y2 - 1, hw, 5, 0, W, { g: W === M.rustDark ? GLOSS.rust : GLOSS.wood });
    for (let x = cx - hw + 1; x < cx + hw; x += 3) s.vline(x, y1, dh, { sh: -0.5, atop: true });
    for (let y = y1 + 4; y < y2 - 2; y += rnd.int(7, 10)) s.hline(cx - hw, y, 2 * hw, { c: IR[2], atop: true }).hline(cx - hw, y - 1, 2 * hw, { sh: 0.5, atop: true });
    for (let j = 0; j < cap; j++) revolve(s, cx, 2 + j, 2 + j, 1 + (j * (hw + 1)) / (cap - 1), 5, 0, M.metal, { g: GLOSS.metal });
    s.vline(cx, 0, 2, { c: IR[3], h: 3 });
    const lx = cx + hw + 1;
    if (rnd.chance(0.5)) s.rect(lx, y1 + 8, 2, h - y1 - 8, { c: IR[2], h: 2, g: GLOSS.iron }).rect(lx - 2, y1 + 8, 3, 2, { c: IR[3], h: 3 });
    else {
      s.rect(lx, y1 + 2, 1, h - y1 - 2, { c: IR[3], h: 6, g: GLOSS.iron }).rect(lx + 3, y1 + 2, 1, h - y1 - 2, { c: IR[3], h: 6, g: GLOSS.iron });
      for (let y = y1 + 4; y < h - 1; y += 3) s.hline(lx + 1, y, 2, { c: IR[2], h: 6 });
    }
    if (rnd.chance(0.6)) rustRun(s, rnd.int(cx - hw + 4, cx + hw - 4), y2 - rnd.int(6, 12), rnd.int(5, 10), rnd.int(1, 9999), 1);
    return b.done();
  }
  if (kind === 'tankPoly') {
    // ribbed plastic tanks on a low steel frame, a feed pipe along their feet
    const n = rnd.int(1, 3);
    const R = rnd.pick([M.paintBlue, M.paintBlack, M.paintBlue, M.paintTeal]);
    const th = rnd.int(24, 30);
    const w = n * 23 + 3;
    const h = th + 9;
    const b = new Slab(o.name || 'deposito-plastico', w, h, { ax: 'center', casts: true });
    const s = b.s;
    s.rect(1, h - 5, w - 2, 2, { c: IR[3], h: 3, g: GLOSS.iron });
    for (let x = 3; x < w - 2; x += 11) s.rect(x, h - 3, 2, 3, { c: IR[2], h: 2, g: GLOSS.iron });
    for (let i = 0; i < n; i++) {
      const cx = 13 + i * 23;
      const y0 = h - 5 - th;
      revolve(s, cx, y0 + 5, h - 6, 10, 5, 0, R, { g: GLOSS.plastic });
      [4, 6, 8, 9, 10].forEach((q, j) => revolve(s, cx, y0 + j, y0 + j, q, 5, 0, R, { g: GLOSS.plastic }));
      s.rect(cx - 2, y0 - 2, 5, 2, { c: R[1], h: 4, g: GLOSS.plastic }).hline(cx - 2, y0 - 2, 5, R[3]);
      for (let y = y0 + 9; y < h - 8; y += 5) s.hline(cx - 10, y, 20, { sh: -0.7, atop: true }).hline(cx - 10, y + 1, 20, { sh: 0.4, atop: true });
      if (rnd.chance(0.5)) s.rect(cx - 4, y0 + 12, 8, 6, { c: M.paintCream[2], atop: true }).hline(cx - 3, y0 + 14, 5, { c: R[0], atop: true });
    }
    s.rect(2, h - 8, w - 4, 2, { c: M.metalPale[2], h: 6, g: GLOSS.metal }).hline(2, h - 8, w - 4, M.metalPale[4]);
    for (let i = 0; i < n; i++) s.rect(12 + i * 23, h - 9, 3, 4, { c: M.brass[2], h: 7, g: GLOSS.metal });
    return b.done();
  }
  if (kind === 'tankSteel') {
    // horizontal steel tank on saddles
    const b = new Slab(o.name || 'deposito-acero', 62, 36, { ax: 'center', casts: true });
    const s = b.s;
    const R = rnd.pick([M.metalPale, M.paintWhite, M.paintTeal, M.rustDark]);
    for (const x of [12, 46]) s.rect(x, 26, 5, 10, { c: IR[2], h: 3, g: GLOSS.iron });
    revolveH(s, 4, 57, 15, 12, 6, 0, R, { g: GLOSS.metal });
    for (const x of [3, 58]) for (let j = -9; j <= 9; j++) s.px(x, 15 + j, { c: R[1], h: 2, g: GLOSS.metal });
    for (const x of [20, 40]) s.vline(x, 4, 23, { sh: -0.6, atop: true });
    s.rect(28, 1, 6, 3, { c: R[1], h: 6, g: GLOSS.metal }).hline(28, 1, 6, R[4]);
    s.text(String(rnd.int(2, 9)) + '000 L', 22, 13, { font: FONT_TINY, mat: { c: R[0], atop: true } });
    rustRun(s, rnd.int(10, 50), 22, rnd.int(4, 8), rnd.int(1, 9999), 2);
    if (rnd.chance(0.5)) { s.rect(50, 28, 2, 8, { c: M.copper[2], h: 4, g: GLOSS.metal }); s.rect(47, 27, 8, 2, { c: M.paintRed[2], h: 7, g: GLOSS.paint }); }
    return b.done();
  }
  if (kind === 'acRow') {
    // a rack of condenser units, each with its fan, refrigerant lines along the rack
    const n = rnd.int(2, 4);
    const w = n * 21 + 3;
    const b = new Slab(o.name || 'condensadoras', w, 26, { ax: 'center', casts: true });
    const s = b.s;
    s.rect(0, 18, w, 2, { c: IR[3], h: 4, g: GLOSS.iron });
    for (let x = 2; x < w - 1; x += 10) s.rect(x, 20, 2, 6, { c: IR[2], h: 2, g: GLOSS.iron });
    s.hline(1, 22, w - 2, { c: M.copper[2], h: 3, g: GLOSS.metal });
    for (let i = 0; i < n; i++) {
      const x = 2 + i * 21;
      const A = rnd.pick([M.paintWhite, M.paintCream, M.metalPale]);
      const y = rnd.chance(0.3) ? 1 : 3;
      s.rect(x, y, 19, 18 - y, { c: A[2], h: 8, g: GLOSS.paint }).hline(x, y, 19, A[4]).hline(x, 17, 19, A[0]);
      s.circle(x + 7, y + 7, 5, { c: IR[0], h: 6, g: 0.2 }).circle(x + 7, y + 7, 5, { c: A[1], h: 8 }, true);
      s.hline(x + 3, y + 7, 9, { c: A[1], h: 7 }).vline(x + 7, y + 3, 9, { c: A[1], h: 7 });
      for (let yy = y + 3; yy < y + 12; yy += 2) s.hline(x + 14, yy, 4, A[1]);
      if (rnd.chance(0.5)) led(s, x + 16, 15, 'green');
      if (rnd.chance(0.4)) rustRun(s, x + rnd.int(2, 16), 13, rnd.int(3, 5), rnd.int(1, 9999), 1);
    }
    edges(s);
    b.fxAt(w >> 1, 2, 'drip', 0);
    return b.done();
  }
  if (kind === 'shack') {
    // a rooftop hut of corrugated sheet: door, a window (often lit), roof sheet held down with bricks and tyres
    const w = rnd.int(52, 74);
    const b = new Slab(o.name || 'chabola', w, 44, { ax: 'center', casts: true });
    const s = b.s;
    const R = rnd.pick([M.metal, M.rustDark, M.paintTeal, M.paintCream, M.paintBlue]);
    s.rect(2, 10, w - 4, 34, { c: R[2], h: 4, g: GLOSS.metal });
    for (let x = 2; x < w - 2; x++) { const k = (x - 2) & 3; if (k === 0) s.vline(x, 10, 34, { c: R[3], atop: true }); else if (k === 2) s.vline(x, 10, 34, { c: R[1], atop: true }); }
    s.rect(rnd.int(6, w - 22), 10, 12, 34, { c: rnd.pick([M.rustDark[2], M.metalPale[2], M.paintGreen[1]]), a: 0.5, atop: true });
    s.noise(2, 10, w - 4, 34, [null, null, null, null, { sh: -0.5, atop: true }], { scale: 12, seed: rnd.int(1, 9999) });
    const left = rnd.chance(0.5);
    const dx = left ? 5 : w - 19;
    const wx = left ? 25 : 7;
    const ww = w - 32;
    s.rect(dx, 16, 14, 28, { c: IR[0], h: 0 }).rect(dx + 1, 17, 12, 27, { c: M.wood[1], h: 1, g: GLOSS.wood }).px(dx + 11, 31, M.brass[3]);
    for (let y = 22; y < 42; y += 6) s.hline(dx + 2, y, 10, M.wood[0]);
    const key = rnd.chance(0.65) ? rnd.pick(['warm', 'tv', 'amber', 'fluor', 'warm']) : null;
    if (key) {
      const G = GLOWS[key];
      s.rect(wx, 18, ww, 14, glow(G[1], 0.7, 0)).rect(wx, 18, ww, 4, glow(G[2], 0.7, 0));
      s.rect(wx + rnd.int(2, Math.max(2, ww - 9)), 24, 6, 8, { c: PAL.coat[0], h: 0, e: 0 });
      b.light(wx + ww / 2, 25, { color: LIGHT[key], intensity: 0.5, radius: 46, dz: -6, tag: 'window', flicker: key === 'tv' ? 'tv' : null });
    } else s.rect(wx, 18, ww, 14, { c: PAL.glass[0], h: 0, g: GLOSS.glass }).rect(wx, 18, ww, 5, PAL.glass[1]);
    s.frame(wx - 1, 17, ww + 2, 16, { c: M.frame[2], h: 5, g: GLOSS.metal, e: 0 }).vline(wx + (ww >> 1), 18, 14, { c: M.frame[2], h: 5, g: GLOSS.metal, e: 0 });
    s.rect(0, 6, w, 4, { c: M.metal[1], h: 7, g: GLOSS.metal }).hline(0, 6, w, M.metal[3]).hline(0, 9, w, M.metal[0]);
    for (let x = 1; x < w; x += 4) s.px(x, 7, M.metal[2]);
    for (let k = rnd.int(2, 3); k > 0; k--) {
      const x = rnd.int(3, w - 12);
      if (rnd.chance(0.5)) s.rect(x, 3, 6, 3, { c: M.brickDark[2], h: 7, g: GLOSS.brick }).hline(x, 3, 6, M.brickDark[3]);
      else s.roundRect(x, 2, 9, 4, 2, { c: PAL.rubber[1], h: 7, g: 0.3 }).hline(x + 3, 3, 3, PAL.rubber[0]);
    }
    revolve(s, (left ? w - 7 : 6) + 0.5, 0, 7, 1.5, 2, 7, M.metalPale, { g: GLOSS.metal });
    edges(s);
    b.fxAt(left ? w - 7 : 6, 0, 'smoke', 0);
    return b.done();
  }
  if (kind === 'ducts') {
    // a run of rectangular duct with an elbow up and a fan box
    const w = rnd.int(70, 110);
    const b = new Slab(o.name || 'conductos', w, 40, { ax: 'center', casts: true });
    const s = b.s;
    const R = M.metalPale;
    for (let x = 8; x < w - 6; x += 22) s.rect(x, 30, 2, 10, { c: IR[2], h: 2, g: GLOSS.iron });
    s.rect(0, 18, w - 18, 12, { c: R[2], h: 6, g: GLOSS.metal });
    s.hline(0, 18, w - 18, R[4]).hline(0, 29, w - 18, R[0]);
    for (let x = 14; x < w - 20; x += 16) s.rect(x, 17, 2, 14, { c: R[3], h: 7, g: GLOSS.metal }).vline(x + 1, 17, 14, R[1]);
    s.rect(w - 30, 2, 12, 28, { c: R[2], h: 6, g: GLOSS.metal }).vline(w - 30, 2, 28, R[4]).vline(w - 19, 2, 28, R[0]);
    s.rect(w - 32, 0, 16, 3, { c: R[1], h: 8, g: GLOSS.metal }).hline(w - 32, 0, 16, R[3]);
    s.rect(w - 17, 14, 17, 22, { c: M.metal[1], h: 8, g: GLOSS.metal }).hline(w - 17, 14, 17, M.metal[3]);
    s.circle(w - 9, 25, 6, { c: IR[0], h: 6, g: 0.2 }).circle(w - 9, 25, 6, { c: M.metal[3], h: 8 }, true);
    s.line(w - 13, 25, w - 5, 25, { c: IR[3], h: 7 }).line(w - 9, 21, w - 9, 29, { c: IR[3], h: 7 });
    s.noise(0, 0, w, 40, [null, null, null, null, { sh: -0.5, atop: true }], { scale: 14, seed: rnd.int(1, 9999) });
    edges(s);
    b.fxAt(w - 24, 0, 'steam', 0);
    return b.done();
  }
  if (kind === 'chiller') {
    // a big air-handling unit: two fans on top (seen as slots), louvred sides, a control box with LEDs
    const w = rnd.pick([54, 66]);
    const b = new Slab(o.name || 'climatizadora', w, 38, { ax: 'center', casts: true });
    const s = b.s;
    const R = rnd.pick([M.paintCream, M.metalPale, M.paintWhite]);
    s.rect(2, 34, w - 4, 4, { c: IR[2], h: 3, g: GLOSS.iron });
    s.rect(0, 6, w, 28, { c: R[2], h: 9, g: GLOSS.paint });
    s.hline(0, 6, w, R[4]).hline(0, 33, w, R[0]);
    for (let x = 4; x < w - 18; x += 24) {
      s.rect(x, 10, 20, 18, { c: IR[1], h: 8, g: 0.2 });
      for (let y = 11; y < 27; y += 2) s.hline(x + 1, y, 18, { c: R[1], h: 8 });
    }
    s.rect(w - 13, 10, 10, 14, { c: M.metal[1], h: 10, g: GLOSS.metal }).hline(w - 13, 10, 10, M.metal[3]);
    led(s, w - 11, 13, 'green'); led(s, w - 8, 13, rnd.chance(0.5) ? 'amber' : 'green'); led(s, w - 5, 13, 'red');
    for (const x of [Math.round(w * 0.28), Math.round(w * 0.68)]) { s.rect(x - 8, 2, 16, 4, { c: R[1], h: 7, g: GLOSS.paint }).hline(x - 8, 2, 16, R[3]); for (let i = -6; i < 7; i += 3) s.vline(x + i, 3, 3, IR[1]); }
    s.noise(0, 6, w, 28, [null, null, null, null, { sh: -0.5, atop: true }], { scale: 12, seed: rnd.int(1, 9999) });
    rustRun(s, rnd.int(4, w - 5), 28, rnd.int(3, 6), rnd.int(1, 9999), 2);
    edges(s);
    return b.done();
  }
  if (kind === 'antenna') {
    // a TV aerial: mast, boom, a row of elements, a guy wire
    const h = rnd.int(44, 64);
    const b = new Slab(o.name || 'antena', 31, h, { ax: 'center' });
    const s = b.s;
    const m = { c: IR[3], h: 1, g: GLOSS.metal };
    s.rect(15, 6, 1, h - 6, m);
    const n = rnd.int(1, 2);
    for (let k = 0; k < n; k++) {
      const y = 8 + k * rnd.int(12, 16);
      const dir = rnd.chance(0.5) ? 1 : -1;
      s.hline(dir > 0 ? 8 : 2, y, 21, m);
      for (let i = 0; i < 6; i++) s.vline(dir > 0 ? 9 + i * 3 : 22 - i * 3, y - 4 + Math.round(i * 0.4), 9 - Math.round(i * 0.8), { c: IR[4], h: 1 });
    }
    s.line(15, 14, 2, h - 1, { c: IR[1], h: 0 });
    if (rnd.chance(0.4)) s.rect(13, h - 12, 5, 6, { c: M.metalPale[1], h: 2, g: GLOSS.plastic });
    return b.done();
  }
  if (kind === 'mast') {
    // a lattice radio mast with a red warning light, small dishes and drums
    const h = rnd.int(90, 130);
    const b = new Slab(o.name || 'torre-radio', 34, h, { ax: 'center' });
    const s = b.s;
    const R = M.paintRed;
    const hwAt = (y) => 2 + ((y - 6) / (h - 6)) * 9;
    for (let y = 6; y < h; y++) {
      const hw = Math.round(hwAt(y));
      const band = Math.floor((y - 6) / 16) & 1;
      const m = { c: band ? M.paintWhite[2] : R[2], h: 1, g: GLOSS.paint };
      s.px(17 - hw, y, m).px(17 + hw, y, m);
    }
    for (let y = 6; y + 10 < h; y += 10) {
      const a = Math.round(hwAt(y));
      const c = Math.round(hwAt(y + 10));
      s.line(17 - a, y, 17 + c, y + 10, { c: IR[3], h: 0 }).line(17 + a, y, 17 - c, y + 10, { c: IR[3], h: 0 }).hline(17 - a, y, 2 * a + 1, { c: IR[4], h: 1 });
    }
    s.vline(17, 0, 7, { c: IR[4], h: 1 });
    s.rect(16, 0, 3, 3, { c: PAL.neonRedOff[1], e: PAL.neonRed[2], h: 2, g: GLOSS.glass });
    for (let i = 0; i < rnd.int(1, 3); i++) {
      const y = rnd.int(22, h - 30);
      const sx = rnd.chance(0.5) ? -1 : 1;
      ball(s, 17 + sx * (hwAt(y) + 4), y, 4, 2, 1, M.paintWhite, { g: GLOSS.paint });
    }
    b.light(17.5, 1.5, { color: LIGHT.red, intensity: 0.8, radius: 46, dz: -2, tag: 'warning' });
    return b.done();
  }
  if (kind === 'stairhead') {
    // the little house where the stairs reach the roof: door, lamp, vent pipe
    const w = rnd.int(44, 58);
    const b = new Slab(o.name || 'caseton', w, 48, { ax: 'center', casts: true });
    const s = b.s;
    const R = rnd.pick([M.conc, M.concWarm, M.plaster, M.brickDark]);
    s.rect(0, 4, w, 44, { c: R[2], h: 4, g: GLOSS.plaster });
    s.rect(0, 0, w, 5, { c: R[1], h: 6, g: GLOSS.concrete }).hline(0, 0, w, R[3]).hline(0, 4, w, R[0]);
    s.noise(0, 5, w, 43, [null, null, null, null, { sh: -0.4, atop: true }], { scale: 16, seed: rnd.int(1, 9999) });
    const dx = rnd.int(5, w - 23);
    s.rect(dx, 14, 18, 34, { c: IR[0], h: 0 });
    const D = rnd.pick([M.paintGreen, M.paintBlue, M.metal, M.rustDark]);
    s.rect(dx + 1, 15, 16, 33, { c: D[2], h: 1, g: GLOSS.paint }).frame(dx + 3, 18, 12, 12, D[1]).frame(dx + 3, 33, 12, 12, D[1]).px(dx + 14, 31, M.brass[3]);
    const lx = dx + 9;
    s.rect(lx - 3, 9, 7, 3, { c: IR[2], h: 6, g: GLOSS.iron }).hline(lx - 2, 12, 5, { c: PAL.paper[3], e: GLOWS.sodium[3], h: 6, g: GLOSS.glass });
    b.light(lx + 0.5, 13, { type: 'spot', dir: [0, -1, 0.2], angle: 0.9, color: LIGHT.sodium, intensity: 0.9, radius: 60, dz: -8, tag: 'lamp' });
    const vx = dx > w / 2 ? 6 : w - 9;
    revolve(s, vx + 1.5, 20, 47, 1.5, 2, 4, M.metalPale, { g: GLOSS.metal });
    for (let i = 0; i < 2; i++) s.stain(rnd.int(2, w - 3), 5, rnd.int(6, 16), { width: 2, seed: rnd.int(1, 9999), mat: { sh: -0.6, atop: true } });
    edges(s);
    return b.done();
  }
  if (kind === 'skylight') {
    // a ridge skylight, some panes lit from below
    const w = rnd.int(46, 70);
    const b = new Slab(o.name || 'lucernario', w, 20, { ax: 'center' });
    const s = b.s;
    const lit = rnd.chance(0.6);
    const G = rnd.pick([GLOWS.warm, GLOWS.fluor, GLOWS.cool]);
    s.rect(0, 14, w, 6, { c: M.conc[1], h: 3, g: GLOSS.concrete }).hline(0, 14, w, M.conc[3]);
    for (let j = 0; j < 12; j++) {
      const inset = Math.round((11 - j) * 0.9);
      for (let x = inset; x < w - inset; x++) {
        const pane = Math.floor((x - inset) / 9);
        const on = lit && (pane * 7 + seed) % 3 !== 0;
        s.px(x, 2 + j, on ? { c: PAL.glass[2], e: G[j < 4 ? 1 : 2], h: 2, g: GLOSS.glass } : { c: PAL.glass[j < 5 ? 2 : 1], h: 2, g: GLOSS.glass });
      }
    }
    for (let x = 4; x < w - 3; x += 9) s.line(x + 5, 2, x, 13, { c: M.frame[3], h: 3, e: 0, g: GLOSS.metal });
    s.hline(10, 1, w - 20, { c: M.frame[4], h: 3, g: GLOSS.metal }).hline(0, 13, w, { c: M.frame[2], h: 3, e: 0 });
    if (lit) b.light(w / 2, 6, { color: LIGHT.warm, intensity: 0.5, radius: 50, dz: -4, tag: 'window' });
    return b.done();
  }
  if (kind === 'chimney') {
    // a brick stack with pots, or a steel flue with a cowl; fx smoke
    const b = new Slab(o.name || 'chimenea', 24, 46, { ax: 'center', casts: true });
    const s = b.s;
    if (rnd.chance(0.5)) {
      const R = M.brickDark;
      s.rect(3, 12, 18, 34, { c: R[1], h: 4, g: GLOSS.brick });
      s.bricks(3, 12, 18, 34, 6, 3, (cx, cy, cw, ch, col, row, r) => s.rect(cx, cy, cw - 1, ch - 1, { c: R[r > 0.8 ? 3 : 2], atop: true }), { seed });
      s.rect(1, 9, 22, 4, { c: M.stone[2], h: 6, g: GLOSS.stone }).hline(1, 9, 22, M.stone[4]);
      for (const x of [6, 14]) { revolve(s, x + 2, 2, 8, 2.5, 2, 4, M.terracotta, { g: GLOSS.brick }); s.rect(x, 1, 5, 1, { c: M.terracotta[3], h: 6 }); }
      s.stain(12, 13, 20, { width: 5, seed, mat: { sh: -0.8, atop: true } });
    } else {
      const R = M.metalPale;
      revolve(s, 12, 8, 45, 4.5, 3, 0, R, { g: GLOSS.metal });
      for (const y of [16, 30]) s.rect(6, y, 12, 2, { c: R[3], h: 4, g: GLOSS.metal });
      s.poly([11, 0, 12, 0, 19, 6, 4, 6], { c: R[2], h: 4, g: GLOSS.metal }).hline(4, 6, 16, R[0]).rect(8, 6, 8, 2, { c: R[1], h: 2 });
      s.line(12, 20, 1, 45, { c: IR[1], h: 0 });
    }
    edges(s);
    b.fxAt(12, 1, 'smoke', 0);
    return b.done();
  }
  if (kind === 'vents') {
    // a row of small things: mushroom vents, a spinning cowl, pipes
    const w = rnd.int(40, 64);
    const b = new Slab(o.name || 'ventilaciones', w, 22, { ax: 'center' });
    const s = b.s;
    for (let x = 6; x < w - 5; x += rnd.int(10, 15)) {
      const v = rnd.int(0, 2);
      if (v === 0) {
        revolve(s, x + 0.5, 10, 21, 1.5, 2, 0, M.metalPale, { g: GLOSS.metal });
        ball(s, x + 0.5, 8, 4.5, 3, 0, M.metalPale, { ry: 3, g: GLOSS.metal });
      } else if (v === 1) {
        revolve(s, x + 0.5, 12, 21, 2.5, 2, 0, M.metal, { g: GLOSS.metal });
        ball(s, x + 0.5, 8, 5, 3, 0, M.metal, { g: GLOSS.metal });
        for (let i = -4; i <= 4; i += 2) s.line(x + i, 4, x + i + 1, 12, { sh: -0.8, atop: true });
      } else {
        revolve(s, x + 0.5, 6, 21, 1.5, 2, 0, M.rustDark, { g: GLOSS.rust });
        s.rect(x - 2, 4, 5, 2, { c: M.rustDark[3], h: 3 });
      }
    }
    return b.done();
  }
  if (kind === 'solar') {
    // tilted panels on a frame: the slope is a small staircase of levels
    const n = rnd.int(2, 3);
    const b = new Slab(o.name || 'placas', n * 22 + 2, 24, { ax: 'center' });
    const s = b.s;
    for (let i = 0; i < n; i++) {
      const x = 1 + i * 22;
      s.rect(x + 2, 16, 1, 8, { c: IR[2], h: 1 }).rect(x + 17, 16, 1, 8, { c: IR[2], h: 1 });
      for (let j = 0; j < 14; j++) s.rect(x, 3 + j, 20, 1, { c: j % 5 === 4 ? M.metalPale[2] : PAL.glass[j < 5 ? 2 : 1], h: 1 + Math.floor(j / 3), g: GLOSS.glass });
      for (let xx = x + 4; xx < x + 20; xx += 5) s.vline(xx, 3, 14, { c: M.metalPale[2], atop: true });
      s.frame(x, 3, 20, 14, { c: M.metalPale[3], atop: true });
      s.line(x + 12, 5, x + 7, 12, { c: PAL.glass[4], atop: true });
    }
    return b.done();
  }
  // 'dishes': a cluster of satellite dishes on a pole
  const b = new Slab(o.name || 'parabolicas', 40, 40, { ax: 'center' });
  const s = b.s;
  s.rect(19, 8, 2, 32, { c: IR[2], h: 1, g: GLOSS.iron });
  for (let i = 0; i < 3; i++) {
    const cx = [10, 29, 21][i];
    const cy = [14, 18, 7][i];
    const r = [8, 7, 5][i];
    const R = rnd.pick([M.paintWhite, M.metalPale, M.paintCream]);
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      const q = Math.hypot((x + 0.5 - cx) / (r * 0.85), (y + 0.5 - cy) / r);
      if (q >= 1) continue;
      s.px(x, y, { c: R[q > 0.8 ? 4 : (x - cx) + (y - cy) > 2 ? 1 : 2], h: q > 0.8 ? 4 : q > 0.4 ? 3 : 2, g: GLOSS.paint });
    }
    s.line(cx, cy + r - 1, cx + (i === 1 ? -5 : 5), cy, { c: IR[3], h: 5 }).px(cx + (i === 1 ? -5 : 5), cy, { c: M.metalPale[1], h: 6 });
  }
  return b.done();
}

/**
 * A billboard scaffold for a roof edge: steel trestle, catwalk with a railing, a big advert on top with its
 * own lamp rail. Anchor: bottom-centre. Lights: those of the advert (tag 'sign') plus the small lamp spots.
 * @param {number} seed
 * @param {{brand?: string, w?: number, h?: number, neon?: string|null, name?: string}} [o]  w / h: size of the advert
 *        (default 150 x 84); neon: put tube lettering with this text on top of the frame
 * @returns {Object} Piece
 */
export function makeBillboard(seed, o = {}) {
  const rnd = new Rng(seed);
  const pw = o.w || 150;
  const ph = o.h || 84;
  const leg = 30;
  const RAIL = 11;
  const y0 = ph + 8 + RAIL;
  const b = new Slab(o.name || 'valla', pw + 8, y0 + leg, { ax: 'center', casts: true });
  const s = b.s;
  const m = { c: IR[2], h: 1, g: GLOSS.iron };
  // trestle
  for (let x = 6; x < pw + 4; x += Math.round((pw - 4) / Math.max(2, Math.round(pw / 46)))) {
    s.rect(x, 6, 2, y0 + leg - 6, { c: IR[3], h: 1, g: GLOSS.iron });
    s.line(x + 1, y0 + 2, Math.min(pw + 6, x + 22), y0 + leg - 1, m).line(Math.min(pw + 6, x + 22), y0 + 2, x + 1, y0 + leg - 1, m);
  }
  s.rect(2, y0 + leg - 3, pw + 4, 3, { c: IR[3], h: 2, g: GLOSS.iron });
  // catwalk
  s.rect(0, y0, pw + 8, 3, { c: IR[2], h: 6, g: GLOSS.iron }).hline(0, y0, pw + 8, IR[4]);
  for (let x = 1; x < pw + 8; x += 3) s.px(x, y0 + 1, IR[0]);
  edges(s);
  const ad = makeAdPanel(rnd.int(1, 9999), { brand: o.brand, w: pw, h: ph });
  b.attach(ad, Math.round((pw + 8) / 2), y0 - RAIL, -3);
  b.attach(makeRailing(pw + 8, RAIL, 'bars', rnd.fork('r'), { name: 'valla-barandilla' }), 0, y0, -8);
  // lamp arms over the top edge
  for (let x = 24; x < pw - 10; x += 38) {
    s.rect(x, 0, 1, 7, { c: IR[3], h: 2 }).rect(x - 2, 0, 5, 2, { c: IR[2], h: 8, g: GLOSS.iron });
    s.hline(x - 1, 2, 3, { c: PAL.paper[3], e: GLOWS.white[3], h: 8, g: GLOSS.glass });
  }
  const neon = o.neon === true ? rnd.pick(['エクリプス', '光', toGlyphs('ALBA'), 'バーティゴ', 'オービタ', 'ラーメン']) : o.neon;
  if (neon) b.attach(makeNeonSign(rnd.int(1, 9999), { text: neon, font: 'display', icon: null, border: false, broken: rnd.chance(0.3) }), Math.round((pw + 8) / 2), 4, -4);
  return b.done();
}

/**
 * A section of roof parapet as its own Piece (for roofs that are not the top of a kit building).
 * Anchor: bottom-left.
 * @param {number} seed @param {{w?: number, kind?: 'wall'|'rail'|'balustrade'|'tiles', R?: string[], name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeParapet(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 160;
  const kind = o.kind || rnd.pick(['wall', 'rail', 'balustrade', 'tiles']);
  const R = o.R || rnd.pick([M.conc, M.concWarm, M.plaster, M.stone]);
  if (kind === 'rail') return makeRailing(w, 14, rnd.pick(['bars', 'cross', 'mesh']), rnd, { name: o.name || 'pretil-barandilla' });
  const b = new Slab(o.name || 'pretil-' + kind, w, 16, { casts: true });
  const s = b.s;
  if (kind === 'balustrade') {
    s.rect(0, 0, w, 3, { c: R[3], h: 6, g: GLOSS.stone }).hline(0, 2, w, R[1]);
    s.rect(0, 13, w, 3, { c: R[2], h: 5, g: GLOSS.stone }).hline(0, 13, w, R[4]);
    for (let x = 3; x < w - 2; x += 6) revolve(s, x + 1.5, 3, 12, (y) => (y < 5 || y > 10 ? 1 : 2), 2, 2, R, { g: GLOSS.stone });
    for (let x = 0; x < w; x += 54) s.rect(x, 0, 6, 16, { c: R[2], h: 6, g: GLOSS.stone }).vline(x, 0, 16, R[4]);
  } else if (kind === 'tiles') {
    const T = M.terracotta;
    s.rect(0, 8, w, 8, { c: R[2], h: 4, g: GLOSS.plaster });
    for (let x = 0; x < w; x += 6) { revolve(s, x + 3, 2, 8, 3, 3, 4, T, { g: GLOSS.brick }); s.rect(x + 1, 1, 4, 1, { c: T[3], h: 6 }); }
    s.hline(0, 9, w, R[0]);
  } else {
    s.rect(0, 3, w, 13, { c: R[2], h: 4, g: GLOSS.concrete });
    s.rect(0, 0, w, 4, { c: R[3], h: 6, g: GLOSS.concrete }).hline(0, 0, w, R[4]).hline(0, 3, w, R[1]);
    s.noise(0, 4, w, 12, [null, null, null, { sh: -0.5, atop: true }], { scale: 14, seed: rnd.int(1, 9999) });
    for (let i = 0; i < Math.round(w / 30); i++) s.stain(rnd.int(2, w - 3), 4, rnd.int(4, 11), { width: 2, seed: rnd.int(1, 9999), mat: { sh: -0.6, atop: true } });
  }
  edges(s);
  return b.done();
}

/**
 * A seeded line-up of roof clutter for a roof `w` px wide, as ONE piece: an invisible 1-texel-high base
 * with every item as a part. Anchor: bottom-left = left end of the roof line.
 * A building attaches it at its top-left corner with dz = ROOF_DZ; items get small extra dz so that they
 * overlap each other in a stable order.
 * @param {number} seed
 * @param {{w?: number, density?: number, billboard?: boolean|string, kinds?: string[], name?: string}} [o]
 *        density: 0..1 (default 0.7); billboard: true or a brand name to force one; kinds: allowed ROOF_ITEMS
 * @returns {Object} Piece
 */
export function makeRoofSet(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 300;
  const density = o.density === undefined ? 0.7 : o.density;
  const kinds = o.kinds || ROOF_ITEMS;
  const b = new Slab(o.name || 'azotea', w, 1);
  const big = kinds.filter((k) => BIG_ITEMS.includes(k));
  const small = kinds.filter((k) => !BIG_ITEMS.includes(k));
  const used = {};
  const take = (pool, r) => {
    for (let t = 0; t < 6 && pool.length; t++) {
      const k = r.pick(pool);
      const lim = k === 'mast' || k === 'stairhead' || k === 'shack' ? 1 : BIG_ITEMS.includes(k) ? 2 : 3;
      if ((used[k] || 0) < lim) { used[k] = (used[k] || 0) + 1; return k; }
    }
    return null;
  };
  // back row: the big things and the billboard
  const rb = rnd.fork('back');
  const wantBoard = o.billboard === undefined ? (w > 240 && rb.chance(0.45)) : !!o.billboard;
  let boardAt = wantBoard ? rb.int(0, 2) : -1;
  let x = rb.int(4, 26);
  let z = 0;
  for (let i = 0; i < 40 && x < w - 30; i++) {
    let piece = null;
    if (i === boardAt) {
      const bw = Math.min(150, w - x - 14);
      if (bw >= 100) piece = makeBillboard(rb.int(1, 99999), { brand: typeof o.billboard === 'string' ? o.billboard : undefined, w: bw, h: Math.round(bw * 0.56), neon: rb.chance(0.3) });
      else boardAt++;
    } else if (rb.chance(0.3 + 0.65 * density)) {
      const k = take(big, rb);
      if (k) piece = makeRoofItem(k, rb.int(1, 99999));
    }
    if (!piece) { x += rb.int(16, 44); continue; }
    if (x + piece.w > w - 2) { x += 14; continue; }
    z = (z + 3) % 9;
    b.attach(piece, x + piece.ax, 1, 4 + z);
    x += piece.w + rb.int(4, Math.round(36 - 26 * density));
  }
  // front row: the small things, closer together, in front of the feet of the back row
  const rf = rnd.fork('front');
  x = rf.int(2, 22);
  for (let i = 0; i < 60 && x < w - 20; i++) {
    if (!rf.chance(0.3 + 0.65 * density)) { x += rf.int(12, 36); continue; }
    const k = take(small, rf);
    if (!k) { x += 22; continue; }
    const piece = makeRoofItem(k, rf.int(1, 99999));
    if (x + piece.w > w - 2) { x += 10; continue; }
    z = (z + 2) % 6;
    b.attach(piece, x + piece.ax, 1, -6 + z);
    x += piece.w + rf.int(3, Math.round(44 - 32 * density));
  }
  return b.done();
}
