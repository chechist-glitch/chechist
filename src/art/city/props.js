// AZAHAR - city kit, street furniture and night-market props: lamp posts, traffic light, bollards, bins,
// crates and pallets, bench, bus shelter, vending machines, phone / charging kiosks, hydrant, debris, rubbish,
// planters, the street tree - and the market: food stalls under plastic sheeting, folding tables, menu boards,
// stools, gas bottles.
//
// Every prop stands on the ground: anchor = bottom-centre (the pavement line). The FRONT of a prop is one slab
// with levels 0 .. 12; a prop that is deeper than that gets `backing`: flat copies of its silhouette every
// DEPTH_STEP world px behind the front (positive dz), so that the flat-layer stack reads as a solid box when
// the camera moves. Things that hang in front (stools before a stall, the bulbs of a tarp) are child slabs with
// negative dz. Lights: tag 'street' (lamp posts), 'indicator', 'sign', 'shop', 'festoon'.

import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, FONT_SMALL, toGlyphs } from '../font.js';
import { M, LV, LIGHT, GLOWS, Rng, Slab, edges, glow, dim, led, ball, revolve, revolveH, plate, pillow, ledMatrix } from './core.js';
import { poster, sticker, graffiti, rustRun } from './fixtures.js';
import { gasBottle, crateStack, plasticStool, rubbishBag, makeTarp } from './attachments.js';

const IR = PAL.iron;

/** Depth in world px that one slab of 12 levels stands for: the spacing of backing slabs. */
export const DEPTH_STEP = 12;

/**
 * Give an unfinished slab its depth: n flat copies of its silhouette behind it (dz +DEPTH_STEP each),
 * all texels on the top level, one tone darker, no emission. Call it after the art is finished.
 */
export function backing(b, n, shade = -0.7) {
  for (let k = 1; k <= n; k++) {
    const c = new Slab(b.name + '-fondo', b.w, b.h, { ax: b.ax, ay: b.ay });
    c.s.blit(b.s, 0, 0);
    c.s.rect(0, 0, b.w, b.h, { h: LV.max, e: 0, sh: shade, atop: true });
    b.attach(c.done(), b.ax, b.h - b.ay, DEPTH_STEP * k);
  }
  return b;
}

/**
 * Paint a slab as if it faced RIGHT with fn(slab); with `flip` the finished art is mirrored (lights and fx
 * too). Returns the unfinished Slab; use the returned X(x) to place anything (text!) after the flip.
 */
export function facing(name, w, h, flip, o, fn) {
  const t = new Slab(name, w, h, o);
  fn(t);
  if (!flip) return { b: t, X: (x) => x };
  const b = new Slab(name, w, h, { ...o, ax: w - 1 - t.ax });
  b.s.blit(t.s, 0, 0, { flipX: true });
  for (const l of t.lights) {
    const c = { ...l, dx: -l.dx };
    if (l.x2 !== undefined) c.x2 = -l.x2;
    if (l.dir) c.dir = [-l.dir[0], l.dir[1], l.dir[2] || 0];
    b.lights.push(c);
  }
  for (const f of t.fx) b.fx.push({ ...f, dx: -f.dx });
  for (const p of t.parts) b.parts.push({ ...p, dx: -p.dx });
  return { b, X: (x) => w - 1 - x };
}

const pickFlip = (o, rnd) => (o.side ? o.side === 'left' : rnd.chance(0.5));

// ---------------------------------------------------------------------------------------------------------
// Light, signals
// ---------------------------------------------------------------------------------------------------------

/** Lamp post designs. */
export const LAMP_STYLES = ['cobra', 'twin'];

/**
 * A lamp post. 'cobra': a galvanised column with an outreach arm and a flat head over the road, banner,
 * cabinet, dome camera. 'twin': an older cast column with two lanterns, a street-name plate and a horn.
 * Anchor: the foot of the column. Lights (tag 'street'): cobra = one volumetric spot pointing down, twin = two points.
 * @param {number} seed
 * @param {{style?: 'cobra'|'twin', side?: 'left'|'right', color?: string, h?: number, banner?: boolean, name?: string}} [o]
 *        side: where the arm of a cobra points; color: key of LIGHT (default sodium / cool / warm by seed)
 * @returns {Object} Piece
 */
export function makeLampPost(seed, o = {}) {
  const rnd = new Rng(seed);
  const style = o.style || rnd.pick(LAMP_STYLES);
  if (style === 'cobra') {
    const key = o.color || rnd.pick(['sodium', 'sodium', 'cool']);
    const G = GLOWS[key];
    const R = rnd.pick([M.metal, M.metalPale, M.metal]);
    const h = o.h || rnd.int(156, 176);
    const w = 62;
    const banner = o.banner === undefined ? rnd.chance(0.6) : o.banner;
    const C = rnd.pick([M.canvasRed, M.canvasBlue, M.canvasOchre, M.canvasGreen]);
    const { b, X } = facing(o.name || 'farola-cobra', w, h, pickFlip(o, rnd), { ax: 9, casts: true }, (t) => {
      const s = t.s;
      revolve(s, 9.5, 18, h - 35, 2.5, 3, 0, R, { g: GLOSS.metal });
      revolve(s, 9.5, h - 34, h - 1, 4.5, 4, 0, R, { g: GLOSS.metal });
      s.hline(5, h - 34, 10, { c: R[4], atop: true }).hline(5, h - 1, 10, { c: R[0], atop: true });
      s.frame(7, h - 27, 6, 14, { c: R[0], atop: true }).px(11, h - 20, { c: R[4], atop: true });
      // outreach arm and head
      s.polyline([9, 18, 9, 11, 13, 6, 20, 4, 46, 4], { c: R[2], h: 2, g: GLOSS.metal }, 3);
      s.polyline([9, 11, 13, 5, 20, 3, 46, 3], { c: R[4], atop: true });
      s.roundRect(38, 2, 22, 6, 2, { c: R[1], h: 4, g: GLOSS.metal }).hline(40, 2, 18, R[3]);
      s.rect(47, 0, 3, 2, { c: IR[2], h: 4, g: GLOSS.iron });
      s.rect(42, 8, 15, 2, { c: PAL.paper[3], e: G[3], h: 3, g: GLOSS.glass });
      ball(s, 26.5, 9, 3, 2, 2, M.paintBlack, { g: GLOSS.glass });
      // cabinet and conduit
      plate(s, 5, h - 80, 9, 12, M.metalPale, 5, { g: GLOSS.metal });
      for (let y = h - 77; y < h - 71; y += 2) s.hline(7, y, 5, M.metalPale[1]);
      s.vline(13, h - 68, 34, { c: IR[1], h: 4, g: 0.3 });
      if (banner) {
        s.rect(11, 44, 18, 2, { c: IR[2], h: 2, g: GLOSS.iron }).rect(11, 94, 18, 2, { c: IR[2], h: 2, g: GLOSS.iron });
        s.rect(14, 46, 14, 48, { c: C[2], h: 1, g: GLOSS.cloth }).vline(14, 46, 48, C[3]).vline(27, 46, 48, C[1]);
        s.rect(14, 46, 14, 5, { c: C[3], atop: true }).rect(14, 88, 14, 6, { c: C[1], atop: true });
      }
      poster(s, 6, h - 60, 8, 11, rnd.fork('p'), 5);
      sticker(s, 7, h - 44, rnd.fork('s1'));
      sticker(s, 8, h - 14, rnd.fork('s2'));
      t.light(49.5, 10, { type: 'spot', dir: [0, -1, 0], angle: 0.8, color: LIGHT[key], intensity: 1.3, radius: 210, volumetric: 0.5, dz: -6, tag: 'street' });
    });
    if (banner) b.s.text(rnd.pick([toGlyphs('FERIA'), toGlyphs('MERCADO'), toGlyphs('ZONA'), toGlyphs('METRO'), toGlyphs('NOCHE')]), X(21) - 2, 53, { font: FONT_TINY, mat: { c: M.canvasCream[4], atop: true }, vertical: true, spacing: 1 });
    led(b.s, X(26), 12, 'red', 3);
    return b.done();
  }
  // 'twin'
  const key = o.color || rnd.pick(['warm', 'sodium', 'warm']);
  const G = GLOWS[key];
  const R = rnd.pick([M.paintGreen, M.paintBlack, M.iron]);
  const h = o.h || rnd.int(144, 158);
  const w = 72;
  const b = new Slab(o.name || 'farola-doble', w, h, { ax: 'center', casts: true });
  const s = b.s;
  const cx = 36;
  revolve(s, cx + 0.5, 30, h - 35, 2.5, 3, 0, R, { g: GLOSS.iron });
  revolve(s, cx + 0.5, h - 34, h - 21, 4, 4, 0, R, { g: GLOSS.iron });
  revolve(s, cx + 0.5, h - 20, h - 1, 5.5, 4, 0, R, { g: GLOSS.iron });
  for (const y of [h - 34, h - 21, h - 20, h - 3]) s.hline(cx - 6, y, 13, { c: R[4], atop: true });
  for (let x = cx - 4; x <= cx + 4; x += 2) s.vline(x, h - 18, 14, { sh: -0.6, atop: true });
  revolve(s, cx + 0.5, 20, 29, (y) => (y < 23 ? 1.5 : 3.5), 3, 0, R, { g: GLOSS.iron });
  s.rect(cx, 14, 2, 6, { c: R[3], h: 2, g: GLOSS.iron }).rect(cx - 1, 12, 4, 2, { c: R[4], h: 3 });
  for (const d of [-1, 1]) {
    const lx = cx + d * 27 + (d > 0 ? 1 : 0);
    s.bezier(cx + d * 3, 30, cx + d * 14, 34, cx + d * 20, 22, { c: R[2], h: 2, g: GLOSS.iron }, 2);
    s.bezier(cx + d * 3, 24, cx + d * 16, 12, lx, 18, { c: R[2], h: 2, g: GLOSS.iron }, 2);
    s.bezier(cx + d * 20, 22, cx + d * 26, 24, lx, 19, { c: R[1], h: 2, g: GLOSS.iron });
    // the lantern: cap, lit glass, cage, drop finial
    s.rect(lx - 1, 19, 2, 3, { c: R[3], h: 3 });
    s.poly([lx - 6, 26, lx - 3, 22, lx + 3, 22, lx + 6, 26], { c: R[1], h: 5, g: GLOSS.iron }).hline(lx - 3, 22, 7, R[3]);
    s.poly([lx - 5, 27, lx + 5, 27, lx + 3, 38, lx - 3, 38], { c: PAL.paper[3], e: G[2], h: 4, g: GLOSS.glass });
    s.rect(lx - 2, 29, 5, 6, { c: PAL.paper[4], e: G[3], h: 4, g: GLOSS.glass });
    s.vline(lx - 5, 27, 2, { c: R[2], h: 5, e: 0 }).vline(lx + 5, 27, 2, { c: R[2], h: 5, e: 0 }).vline(lx, 27, 11, { c: R[1], h: 5, e: 0 });
    s.rect(lx - 3, 38, 7, 2, { c: R[2], h: 5, g: GLOSS.iron }).px(lx, 40, { c: R[3], h: 4 });
    b.light(lx + 0.5, 32, { color: LIGHT[key], intensity: 1.0, radius: 120, volumetric: 0.2, dz: -6, tag: 'street' });
  }
  // street-name plate, loudspeaker, wiring
  const name = rnd.pick(['アザハル', 'ミナト 7', 'ヨミセ', toGlyphs('NORIA'), 'ツキミ 2']);
  const nw = s.measure(name, FONT_TINY).w + 6;
  const left = rnd.chance(0.5);
  const nx = Math.max(1, Math.min(w - nw - 1, cx - (nw >> 1) + (left ? -7 : 8)));
  s.rect(cx - 2, 56, 6, 2, { c: IR[2], h: 4, g: GLOSS.iron }).rect(cx - 2, 67, 6, 2, { c: IR[2], h: 4, g: GLOSS.iron });
  plate(s, nx, 58, nw, 9, M.tileBlue, 5, { g: GLOSS.paint });
  s.text(name, nx + 3, 60, { font: FONT_TINY, mat: M.paintWhite[4] });
  const hx = left ? cx + 4 : cx - 4;
  const hd = left ? 1 : -1;
  s.poly([hx, 76, hx + hd * 9, 71, hx + hd * 9, 84, hx, 80], { c: M.metalPale[2], h: 4, g: GLOSS.metal }).vline(hx + hd * 9, 71, 14, M.metalPale[4]);
  s.rect(cx - 1, 76, 4, 5, { c: IR[2], h: 4, g: GLOSS.iron });
  plate(s, cx - 3, h - 62, 8, 10, M.metalPale, 5, { g: GLOSS.metal });
  led(s, cx + 2, h - 59, rnd.pick(['green', 'amber']), 5);
  poster(s, cx - 4, h - 48, 9, 11, rnd.fork('p'), 5);
  sticker(s, cx - 2, h - 30, rnd.fork('s'));
  return b.done();
}

/**
 * A traffic light: column, three-lens head with visors, a pedestrian head and the push-button box.
 * Anchor: the foot of the column. Lights (tag 'indicator'): the lit lens and the pedestrian lamp.
 * @param {number} seed @param {{state?: 'red'|'amber'|'green', side?: 'left'|'right', name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeTrafficLight(seed, o = {}) {
  const rnd = new Rng(seed);
  const state = o.state || rnd.pick(['red', 'red', 'green', 'amber']);
  const h = 126;
  const R = rnd.pick([M.paintBlack, M.metal, M.paintGreen]);
  const { b } = facing(o.name || 'semaforo', 36, h, pickFlip(o, rnd), { ax: 9, casts: true }, (t) => {
    const s = t.s;
    revolve(s, 9.5, 38, h - 13, 2, 2, 0, R, { g: GLOSS.metal });
    revolve(s, 9.5, h - 12, h - 1, 3.5, 3, 0, R, { g: GLOSS.metal });
    s.hline(6, h - 12, 8, { c: R[4], atop: true });
    for (let y = h - 34; y < h - 14; y += 8) s.rect(8, y, 4, 4, { c: y & 8 ? M.paintYellow[2] : IR[1], atop: true });
    // main head
    const B = M.paintBlack;
    s.roundRect(2, 0, 16, 39, 2, { c: B[1], h: 4, g: GLOSS.paint }).roundRect(2, 0, 16, 39, 2, { c: M.paintWhite[2], atop: true }, true);
    ['red', 'amber', 'green'].forEach((k, i) => {
      const cy = 7 + i * 12;
      const on = PAL['neon' + k[0].toUpperCase() + k.slice(1)];
      const off = PAL['neon' + k[0].toUpperCase() + k.slice(1) + 'Off'];
      if (k === state) {
        s.circle(10, cy, 4, { c: on[1], e: on[2], h: 5, g: GLOSS.glass }).circle(10, cy, 2, { c: on[2], e: on[3], h: 6, g: GLOSS.glass });
        t.light(10.5, cy + 0.5, { color: LIGHT[k], intensity: 0.9, radius: 52, dz: -8, tag: 'indicator' });
      } else s.circle(10, cy, 4, { c: off[0], h: 5, g: GLOSS.glass }).px(8, cy - 2, { c: off[2], atop: true });
      s.arc(10, cy, 5, 5, 180, 360, { c: B[0], h: 7, g: GLOSS.paint });
      s.hline(5, cy - 5, 11, { c: B[3], h: 7 });
    });
    // pedestrian head on a bracket
    const walk = state === 'red';
    s.rect(11, 52, 6, 2, { c: R[2], h: 2 }).rect(11, 66, 6, 2, { c: R[2], h: 2 });
    s.rect(16, 46, 12, 26, { c: B[1], h: 4, g: GLOSS.paint }).hline(16, 46, 12, B[3]).hline(16, 59, 12, B[0]);
    const man = (y, k, lit) => {
      const on = PAL[k === 'red' ? 'neonRed' : 'neonGreen'];
      const off = PAL[k === 'red' ? 'neonRedOff' : 'neonGreenOff'];
      const m = lit ? { c: on[1], e: on[3], h: 5, g: GLOSS.glass } : { c: off[1], h: 5, g: GLOSS.glass };
      s.rect(21, y, 2, 2, m).rect(20, y + 3, 4, 4, m);
      if (k === 'red') s.rect(20, y + 7, 1, 3, m).rect(23, y + 7, 1, 3, m);
      else s.px(19, y + 4, m).px(24, y + 5, m).px(19, y + 9, m).px(20, y + 8, m).px(23, y + 8, m).px(24, y + 9, m);
    };
    man(48, 'red', !walk);
    man(61, 'green', walk);
    t.light(22, walk ? 66 : 53, { color: walk ? LIGHT.green : LIGHT.red, intensity: 0.6, radius: 36, dz: -8, tag: 'indicator' });
    // push button
    plate(s, 6, h - 58, 8, 11, M.paintYellow, 5, { tone: 1 });
    s.circle(10, h - 54, 2, { c: IR[1], h: 6, g: GLOSS.metal });
    led(s, 10, h - 50, walk ? 'green' : 'red', 6);
    sticker(s, 7, h - 44, rnd.fork('s'));
  });
  return b.done();
}

/** Bollard kinds. */
export const BOLLARD_KINDS = ['steel', 'concrete', 'flex'];

/**
 * One bollard. Anchor bottom-centre.
 * @param {number} seed @param {{kind?: 'steel'|'concrete'|'flex', name?: string}} [o] @returns {Object} Piece
 */
export function makeBollard(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(BOLLARD_KINDS);
  if (kind === 'concrete') {
    const b = new Slab(o.name || 'bolardo-hormigon', 17, 21, { ax: 'center', casts: true });
    revolve(b.s, 8.5, 0, 20, (y) => (y < 3 ? 4 + y : y > 17 ? 8 : 7), 4, 0, M.conc, { g: GLOSS.concrete });
    b.s.noise(0, 8, 17, 13, [null, null, null, { sh: -0.6, atop: true }], { scale: 6, seed: rnd.int(1, 9999) });
    if (rnd.chance(0.5)) sticker(b.s, 5, 8, rnd);
    return b.done();
  }
  if (kind === 'flex') {
    const b = new Slab(o.name || 'baliza', 11, 34, { ax: 'center' });
    const O = M.paintOrange;
    revolve(b.s, 5.5, 0, 28, 2.5, 3, 0, O, { g: GLOSS.plastic });
    for (const y of [5, 13]) b.s.rect(3, y, 5, 4, { c: M.paintWhite[3], atop: true });
    revolve(b.s, 5.5, 29, 33, 5, 3, 0, PAL.rubber, { g: 0.3 });
    return b.done();
  }
  const b = new Slab(o.name || 'bolardo', 9, 30, { ax: 'center', casts: true });
  const R = rnd.pick([M.metal, M.paintBlack, M.paintGreen]);
  revolve(b.s, 4.5, 3, 29, 3.5, 3, 0, R, { g: GLOSS.metal });
  ball(b.s, 4.5, 3, 3.5, 3, 0, R, { g: GLOSS.metal });
  b.s.rect(1, 9, 7, 2, { c: M.paintWhite[3], atop: true }).rect(1, 12, 7, 1, { c: M.paintRed[3], atop: true }).hline(1, 29, 7, { c: R[0], atop: true });
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Rubbish
// ---------------------------------------------------------------------------------------------------------

/** Bin kinds. */
export const BIN_KINDS = ['litter', 'wheelie', 'dumpster'];

/**
 * A bin: a post-mounted litter bin, a wheelie bin or a big street container with one lid open.
 * Anchor bottom-centre.
 * @param {number} seed @param {{kind?: 'litter'|'wheelie'|'dumpster', name?: string}} [o] @returns {Object} Piece
 */
export function makeBin(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(BIN_KINDS);
  if (kind === 'litter') {
    const b = new Slab(o.name || 'papelera', 24, 46, { ax: 'center', casts: true });
    const s = b.s;
    const R = rnd.pick([M.paintGreen, M.metal, M.paintBlue]);
    revolve(s, 4.5, 8, 45, 1.5, 2, 0, M.metal, { g: GLOSS.metal });
    s.rect(5, 14, 4, 2, { c: IR[2], h: 2 }).rect(5, 30, 4, 2, { c: IR[2], h: 2 });
    revolve(s, 14.5, 12, 37, (y) => 9 - (y - 12) * 0.08, 4, 0, R, { g: GLOSS.paint });
    for (let y = 16; y < 36; y += 3) for (let x = 7 + ((y / 3) & 1); x < 23; x += 2) s.px(x, y, { sh: -1.2, atop: true });
    s.hline(5, 12, 19, { c: R[4], atop: true }).hline(6, 13, 17, { c: PAL.rubber[0], atop: true }).hline(7, 37, 15, { c: R[0], atop: true });
    // what sticks out
    s.rect(9, 7, 5, 5, { c: M.paper[3], h: 3, g: GLOSS.matte }).hline(9, 7, 5, M.paper[4]).rect(15, 5, 3, 7, { c: M.paintTeal[2], h: 4, g: GLOSS.glass }).px(16, 4, { c: M.paintWhite[3], h: 4 });
    s.rect(19, 9, 3, 3, { c: M.canvasRed[2], h: 3 });
    if (rnd.chance(0.6)) sticker(s, 10, 22, rnd);
    return b.done();
  }
  if (kind === 'wheelie') {
    const b = new Slab(o.name || 'cubo', 28, 42, { ax: 'center', casts: true });
    const s = b.s;
    const R = rnd.pick([M.paintGreen, M.paintBlue, M.metal, M.paintYellow, M.paintBlack]);
    for (const x of [6, 21]) s.circle(x, 38, 3, { c: PAL.rubber[1], h: 6, g: 0.3 }).px(x, 38, { c: M.metalPale[2], h: 6 });
    s.poly([3, 9, 24, 9, 22, 37, 5, 37], { c: R[2], h: 8, g: GLOSS.plastic });
    for (const x of [8, 13, 18]) s.vline(x, 12, 24, { sh: -0.5, atop: true });
    s.hline(4, 14, 20, { sh: 0.6, atop: true }).hline(5, 37, 17, { c: R[0], atop: true });
    const open = rnd.chance(0.4);
    if (open) {
      rubbishBag(s, 13, 10, rnd.fork('bag'), 6);
      s.poly([2, 8, 4, 0, 7, 0, 5, 8], { c: R[3], h: 10, g: GLOSS.plastic });
    } else s.roundRect(1, 4, 26, 6, 2, { c: R[3], h: 10, g: GLOSS.plastic }).hline(3, 4, 22, R[4]).hline(2, 9, 24, R[1]);
    s.rect(22, 6, 5, 2, { c: R[1], h: 9 });
    s.rect(9, 18, 10, 8, { c: M.paintWhite[2], atop: true });
    s.text(rnd.pick(['R', 'P', 'V', '7']), 12, 19, { font: FONT_TINY, mat: { c: R[0], atop: true } });
    s.noise(3, 26, 22, 11, [null, null, null, { sh: -0.6, atop: true }], { scale: 6, seed: rnd.int(1, 9999) });
    edges(s);
    backing(b, 1);
    return b.done();
  }
  // 'dumpster'
  const b = new Slab(o.name || 'contenedor', 80, 52, { ax: 'center', casts: true });
  const s = b.s;
  const R = rnd.pick([M.paintGreen, M.paintBlue, M.rustDark, M.metal, M.paintYellow]);
  for (const x of [14, 65]) s.circle(x, 48, 3, { c: PAL.rubber[1], h: 6, g: 0.3 }).rect(x - 1, 42, 3, 4, { c: IR[2], h: 6 });
  s.poly([4, 17, 75, 17, 71, 45, 8, 45], { c: R[2], h: 8, g: GLOSS.paint });
  for (let x = 13; x < 70; x += 9) s.vline(x, 20, 24, { sh: -0.6, atop: true }).vline(x + 1, 20, 24, { sh: 0.4, atop: true });
  s.rect(3, 15, 74, 3, { c: R[3], h: 10, g: GLOSS.paint }).hline(3, 15, 74, R[4]).hline(8, 45, 64, { c: R[0], atop: true });
  for (const x of [8, 66]) s.rect(x, 26, 6, 4, { c: IR[0], h: 6 }).hline(x, 26, 6, R[1]);
  // lids: left closed, right open with the bags showing
  const L = rnd.pick([M.paintBlack, M.metal, R]);
  s.roundRect(4, 9, 35, 7, 2, { c: L[2], h: 11, g: GLOSS.plastic }).hline(6, 9, 31, L[4]).hline(5, 15, 33, L[0]);
  for (let x = 9; x < 38; x += 6) s.vline(x, 10, 5, { sh: -0.4, atop: true });
  rubbishBag(s, 49, 17, rnd.fork('b1'), 7);
  rubbishBag(s, 61, 16, rnd.fork('b2'), 8);
  s.rect(54, 6, 6, 5, { c: M.woodPale[2], h: 9, g: GLOSS.matte }).hline(54, 6, 6, M.woodPale[3]);
  s.poly([72, 16, 76, 16, 79, 1, 76, 0], { c: L[3], h: 11, g: GLOSS.plastic }).line(76, 0, 73, 15, { c: L[4], atop: true });
  s.text('ゴミ', 40, 20, { font: FONT_TINY, mat: { c: M.paintWhite[3], a: 0.8, atop: true }, align: 'center' });
  graffiti(s, 18, 30, 30, 11, rnd.fork('g'));
  if (rnd.chance(0.6)) poster(s, 54, 27, 11, 14, rnd.fork('p'), 9);
  s.noise(4, 30, 72, 15, [null, null, null, { sh: -0.5, atop: true }, { sh: -0.9, atop: true }], { scale: 9, seed: rnd.int(1, 9999) });
  rustRun(s, rnd.int(12, 66), 19, rnd.int(8, 16), rnd.int(1, 9999), 2);
  edges(s);
  backing(b, 2);
  return b.done();
}

/** A cardboard box (taped), bottom-left at (x, yb). */
function cardboard(s, x, yb, w, h, rnd, level) {
  const C = rnd.pick([M.woodPale, M.canvasOchre, M.woodPale]);
  plate(s, x, yb - h, w, h, C, level, { g: GLOSS.matte });
  s.rect(x + (w >> 1) - 1, yb - h, 2, Math.min(h, 4), { c: M.canvasCream[3], atop: true }).hline(x + 1, yb - h + Math.min(h - 1, 4), w - 2, { c: C[1], atop: true });
  if (w > 9 && h > 7) s.rect(x + 2, yb - 5, 4, 3, { c: M.paper[3], atop: true });
}

/**
 * Rubbish left by the kerb: knotted bags in two rows, flattened boxes, a crate.
 * Anchor bottom-centre.
 * @param {number} seed @param {{w?: number, name?: string}} [o]  w: 30 .. 80 (default 52) @returns {Object} Piece
 */
export function makeRubbishPile(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || rnd.int(44, 64);
  const b = new Slab(o.name || 'basura', w, 30, { ax: 'center' });
  const s = b.s;
  for (let x = 9; x < w - 8; x += rnd.int(10, 13)) rubbishBag(s, x, 30 - rnd.int(4, 9), rnd.fork('a' + x), 0);
  s.rect(0, 0, w, 30, { sh: -0.7, atop: true });
  if (rnd.chance(0.7)) cardboard(s, rnd.int(2, w - 20), 30, rnd.int(12, 18), rnd.int(8, 13), rnd, 4);
  for (let x = 7; x < w - 6; x += rnd.int(11, 15)) rubbishBag(s, x, 30, rnd.fork('b' + x), 5);
  if (rnd.chance(0.5)) crateStack(s, w - 14, 30, 1, rnd, 6);
  s.rect(rnd.int(2, w - 9), 27, 7, 3, { c: M.paper[2], h: 9, g: GLOSS.matte });
  return b.done();
}

/**
 * Litter along a kerb or a puddle edge: cans, papers, leaves, butts, a bottle. A flat strip, levels 1 .. 2.
 * Anchor bottom-left.
 * @param {number} seed @param {{w?: number, name?: string}} [o]  w default 64 @returns {Object} Piece
 */
export function makeDebris(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 64;
  const b = new Slab(o.name || 'restos', w, 7);
  const s = b.s;
  for (let x = rnd.int(1, 6); x < w - 8; x += rnd.int(5, 12)) {
    const q = rnd.int(0, 6);
    const y = rnd.int(2, 5);
    if (q === 0) { const C = rnd.pick([M.paintRed, M.paintBlue, M.paintGreen]); s.rect(x, y, 5, 3, { c: C[2], h: 2, g: GLOSS.metal }).hline(x, y, 5, C[4]).vline(x + 4, y, 3, M.metalPale[3]); }
    else if (q === 1) s.rect(x, y + 1, 6, 2, { c: M.paper[3], h: 1, g: GLOSS.matte }).px(x + 5, y, { c: M.paper[4], h: 1 }).hline(x + 1, y + 2, 3, M.paper[1]);
    else if (q === 2) s.rect(x, y + 1, 7, 2, { c: M.paintGreen[1], h: 2, g: GLOSS.glass }).hline(x + 1, y + 1, 4, M.paintGreen[4]).px(x + 7, y + 1, { c: M.paintGreen[2], h: 2 });
    else if (q === 3) s.px(x, y + 2, { c: M.paintWhite[3], h: 1 }).px(x + 1, y + 2, { c: M.paintOrange[2], h: 1 }).px(x + 4, y + 1, { c: M.paintWhite[3], h: 1 }).px(x + 5, y + 1, { c: M.paintOrange[2], h: 1 });
    else if (q === 4) s.oval(x, y, 6, 4, { c: M.paintWhite[2], h: 1, g: GLOSS.plastic }).px(x + 2, y, { c: M.paintWhite[4], h: 1 });
    else s.px(x, y + 2, { c: PAL.moss[2], h: 1 }).px(x + 1, y + 1, { c: PAL.moss[1], h: 1 }).px(x + 3, y + 2, { c: M.canvasOchre[2], h: 1 }).px(x + 4, y + 2, { c: PAL.moss[3], h: 1 });
  }
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Goods
// ---------------------------------------------------------------------------------------------------------

/**
 * A heap of goods on the pavement: stacked plastic crates, taped boxes, a sack. Two rows deep.
 * Anchor bottom-centre.
 * @param {number} seed @param {{w?: number, name?: string}} [o]  w: 30 .. 70 (default 46) @returns {Object} Piece
 */
export function makeCrates(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || rnd.int(40, 56);
  const b = new Slab(o.name || 'cajas', w, 44, { ax: 'center', casts: true });
  const s = b.s;
  for (let x = 2; x < w - 13; x += 13) { if (rnd.chance(0.7)) crateStack(s, x, 44, rnd.int(2, 4), rnd, 0); else cardboard(s, x, 44, 12, rnd.int(14, 26), rnd, 2); }
  s.rect(0, 0, w, 44, { sh: -0.8, atop: true });
  let x = rnd.int(0, 3);
  while (x < w - 12) {
    const q = rnd.int(0, 3);
    if (q === 0) { crateStack(s, x, 44, rnd.int(1, 2), rnd, 6); x += 13; }
    else if (q === 1) { const bw = Math.min(w - x, rnd.int(12, 18)); cardboard(s, x, 44, bw, rnd.int(9, 15), rnd, 8); x += bw + 1; }
    else if (q === 2) { ball(s, x + 7.5, 38, 7, 3, 6, M.canvasCream, { ry: 6, g: GLOSS.cloth }); s.hline(x + 3, 37, 9, { c: M.canvasRed[2], atop: true }); x += 16; }
    else x += rnd.int(4, 9);
  }
  return b.done();
}

/** Pallet loads. */
export const PALLET_LOADS = ['boxes', 'sacks', 'drums', 'empty'];

/**
 * A pallet with its load: shrink-wrapped boxes, sacks, steel drums - or a stack of empty pallets.
 * Anchor bottom-centre.
 * @param {number} seed @param {{load?: 'boxes'|'sacks'|'drums'|'empty', name?: string}} [o] @returns {Object} Piece
 */
export function makePallet(seed, o = {}) {
  const rnd = new Rng(seed);
  const load = o.load || rnd.pick(PALLET_LOADS);
  const w = 52;
  const n = load === 'empty' ? rnd.int(2, 5) : 1;
  const top = load === 'empty' ? 0 : load === 'drums' ? 30 : rnd.int(26, 36);
  const h = n * 7 + top;
  const b = new Slab(o.name || 'pale-' + load, w, h, { ax: 'center', casts: true });
  const s = b.s;
  const W = M.woodPale;
  for (let k = 0; k < n; k++) {
    const y = h - 7 * (k + 1);
    const ox = k ? rnd.int(-1, 1) : 0;
    s.rect(1 + ox, y, w - 2, 2, { c: W[2], h: 8, g: GLOSS.wood }).hline(1 + ox, y, w - 2, W[4]);
    s.rect(1 + ox, y + 5, w - 2, 2, { c: W[1], h: 8, g: GLOSS.wood });
    for (const x of [1, (w >> 1) - 3, w - 7]) s.rect(x + ox, y + 2, 6, 3, { c: W[1], h: 7, g: GLOSS.wood });
    s.rect(8 + ox, y + 2, (w >> 1) - 12, 3, { c: IR[0], h: 1 }).rect((w >> 1) + 4 + ox, y + 2, (w >> 1) - 12, 3, { c: IR[0], h: 1 });
  }
  const yb = h - 7;
  if (load === 'boxes') {
    for (let y = yb; y > yb - top + 4; y -= 12) for (let x = 3; x < w - 12; x += 16) cardboard(s, x, y, 15, 12, rnd, 9);
    // stretch film: pale veil with diagonal highlights
    s.rect(2, yb - top + 2, w - 4, top - 2, { c: M.paintWhite[3], a: 0.22, atop: true });
    for (let k = 0; k < 5; k++) s.line(4 + k * 9, yb - 2, 12 + k * 9, yb - top + 4, { c: M.paintWhite[4], a: 0.35, atop: true });
  } else if (load === 'sacks') {
    for (let row = 0, y = yb - 5; y > yb - top + 2; y -= 8, row++) {
      for (let x = 3 + (row & 1) * 6; x < w - 14; x += 15) {
        revolveH(s, x, x + 13, y, 4.5, 3, 7, M.canvasCream, { g: GLOSS.cloth });
        s.rect(x + 4, y - 2, 6, 3, { c: rnd.pick([M.canvasRed[2], M.canvasBlue[2], M.canvasGreen[2]]), atop: true });
      }
    }
  } else if (load === 'drums') {
    for (let x = 10; x < w - 6; x += 17) {
      const D = rnd.pick([M.paintBlue, M.rustDark, M.paintRed, M.metal]);
      revolve(s, x + 0.5, yb - 27, yb - 1, 7.5, 4, 5, D, { g: GLOSS.paint });
      for (const y of [yb - 27, yb - 18, yb - 9, yb - 1]) s.hline(x - 7, y, 15, { c: D[4], atop: true });
      s.rect(x - 3, yb - 15, 6, 5, { c: M.paintYellow[2], atop: true }).px(x, yb - 13, { c: IR[0], atop: true });
      rustRun(s, x + rnd.int(-4, 4), yb - 8, rnd.int(3, 6), rnd.int(1, 9999), 1);
    }
  }
  backing(b, 2);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Seats and shelters
// ---------------------------------------------------------------------------------------------------------

/**
 * A street bench seen from the front: iron ends, wooden slats, something left on it. Anchor bottom-centre.
 * @param {number} seed @param {{name?: string}} [o] @returns {Object} Piece
 */
export function makeBench(seed, o = {}) {
  const rnd = new Rng(seed);
  const b = new Slab(o.name || 'banco', 62, 36, { ax: 'center', casts: true });
  const s = b.s;
  const W = rnd.pick([M.wood, M.woodPale, M.paintGreen]);
  for (const x of [5, 54]) {
    s.rect(x, 2, 3, 20, { c: IR[2], h: 2, g: GLOSS.iron });
    s.rect(x - 1, 20, 5, 3, { c: IR[3], h: 10, g: GLOSS.iron }).rect(x, 23, 3, 13, { c: IR[2], h: 10, g: GLOSS.iron }).hline(x - 1, 35, 5, { c: IR[1], h: 10 });
    s.bezier(x + 1, 22, x - 4, 12, x + 1, 9, { c: IR[3], h: 11, g: GLOSS.iron }, 2);
  }
  for (const y of [3, 8, 13]) s.rect(3, y, 56, 4, { c: W[2], h: 2, g: GLOSS.wood }).hline(3, y, 56, W[3]).hline(3, y + 3, 56, W[1]);
  [18, 20, 22].forEach((y, k) => s.rect(4, y, 54, 2, { c: W[k === 0 ? 3 : 2], h: 4 + k * 3, g: GLOSS.wood }).hline(4, y + 1, 54, W[1]));
  for (let k = 0; k < 2; k++) s.vline(rnd.int(8, 52), 3, 14, { sh: -0.5, atop: true });
  if (rnd.chance(0.7)) s.rect(rnd.int(10, 36), 16, 12, 3, { c: M.paper[3], h: 6, g: GLOSS.matte }).hline(rnd.int(12, 30), 17, 6, M.paper[1]);
  if (rnd.chance(0.5)) { const x = rnd.int(36, 48); s.rect(x, 13, 3, 6, { c: M.paintTeal[2], h: 7, g: GLOSS.glass }).px(x + 1, 12, { c: M.paintWhite[3], h: 7 }); }
  graffiti(s, rnd.int(8, 30), 4, 16, 8, rnd.fork('g'));
  return b.done();
}

const SHELTER_ADS = [
  { name: toGlyphs('NIEBLA'), tag: toGlyphs('AGUA'), key: 'cyan', bg: 'neonBlue' },
  { name: toGlyphs('VERTIGO'), tag: toGlyphs('ENERGIA'), key: 'magenta', bg: 'neonMagenta' },
  { name: toGlyphs('CALDO'), tag: '24H', key: 'amber', bg: 'neonRed' },
  { name: toGlyphs('ORBITA'), tag: toGlyphs('VIAJES'), key: 'violet', bg: 'neonViolet' },
  { name: toGlyphs('IRIS'), tag: toGlyphs('OPTICA'), key: 'white', bg: 'neonCyan' },
];

/**
 * A bus-stop shelter: glazed back wall, a lit advert panel, a perch seat, a roof with depth and the LED
 * arrivals display under its front edge, the stop flag on its own post. Anchor bottom-centre.
 * Lights: the advert (tag 'sign'), the ceiling tube (tag 'lamp'), the display (tag 'indicator').
 * @param {number} seed @param {{side?: 'left'|'right', line?: string, name?: string}} [o]  side: where the advert is
 * @returns {Object} Piece
 */
export function makeBusShelter(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = 126;
  const h = 100;
  const ad = rnd.pick(SHELTER_ADS);
  const line = o.line || String(rnd.int(2, 48));
  const F = rnd.pick([M.metal, M.paintBlack, M.paintGreen]);
  const flip = pickFlip(o, rnd);
  const { b, X } = facing(o.name || 'marquesina', w, h, flip, { ax: 62, casts: true }, (t) => {
    const s = t.s;
    // back wall: posts, rails, glass as a sparse veil
    // (glass = nothing at all but its reflections: diagonal bands of a 50 % dither, a bright leading edge)
    const veil = { c: PAL.glass[1], h: 0, g: GLOSS.glass };
    const sheen = { c: PAL.glass[3], h: 0, g: GLOSS.glass };
    s.fill(42, 26, 68, 58, (x, y) => {
      const d = (x + (y >> 1) * 1 + 7) % 37;
      if (d === 0 || d === 14) return (y & 1) === 0 ? sheen : null;
      if (d < 8 || (d > 14 && d < 18)) return ((x + y) & 1) === 0 && (y & 1) === 0 ? veil : null;
      return null;
    });
    for (const x of [3, 40, 75, 110]) s.rect(x, 20, 3, h - 20, { c: F[2], h: 2, g: GLOSS.metal }).vline(x, 20, h - 20, F[3]);
    for (const y of [24, 84]) s.rect(3, y, 110, 2, { c: F[2], h: 2, g: GLOSS.metal }).hline(3, y, 110, F[4]);
    const gx = rnd.int(78, 84);
    s.polyline([gx, 68, gx + 4, 59, gx + 7, 68, gx + 11, 60, gx + 15, 68, gx + 20, 61], { c: PAL.glass[2], h: 0, g: GLOSS.glass });
    s.hline(gx + 2, 70, 15, { c: PAL.glass[2], h: 0, g: GLOSS.glass });
    sticker(s, 60, 40, rnd.fork('s1'));
    sticker(s, 97, 34, rnd.fork('s2'));
    // the advert: a lit poster in a frame
    const A = PAL[ad.bg];
    s.rect(6, 26, 34, 58, { c: F[1], h: 3, g: GLOSS.metal });
    s.rect(8, 28, 30, 54, glow(A[0], 0.7, 2));
    s.rect(8, 60, 30, 22, glow(A[1], 0.5, 2));
    // a bottle
    s.roundRect(18, 36, 10, 22, 3, glow(PAL.neonWhite[1], 0.75, 2)).rect(21, 31, 4, 6, glow(PAL.neonWhite[1], 0.75, 2)).rect(21, 30, 4, 2, glow(A[3], 0.9, 2));
    s.rect(18, 44, 10, 7, glow(A[3], 0.9, 2));
    t.light(23, 40, { type: 'tube', x2: 23, y2: 74, color: LIGHT[ad.key] || LIGHT.white, intensity: 0.9, radius: 84, dz: -6, tag: 'sign' });
    // seat
    s.rect(46, 62, 62, 3, { c: F[3], h: 8, g: GLOSS.metal }).hline(46, 62, 62, F[4]).hline(46, 64, 62, F[1]);
    for (const x of [52, 78, 101]) s.rect(x, 65, 2, 19, { c: F[1], h: 6, g: GLOSS.metal });
    s.rect(46, 52, 62, 2, { c: F[2], h: 4, g: GLOSS.metal });
    // ceiling tube
    s.rect(48, 21, 40, 2, { c: PAL.paper[3], e: GLOWS.cool[3], h: 4, g: GLOSS.glass });
    t.light(50, 23, { type: 'tube', x2: 86, y2: 23, color: LIGHT.cool, intensity: 0.8, radius: 90, dz: -14, tag: 'lamp' });
    // stop flag
    s.rect(118, 14, 2, h - 14, { c: F[2], h: 2, g: GLOSS.metal });
    plate(s, 110, 0, 16, 15, M.tileBlue, 4, { g: GLOSS.paint });
  });
  const s = b.s;
  s.text('バス', X(118), 2, { font: FONT_TINY, mat: M.paintWhite[4], align: 'center' });
  s.text(line, X(118), 8, { font: FONT_TINY, mat: M.paintYellow[3], align: 'center' });
  const nw = s.measure(ad.name, FONT_TINY).w;
  s.text(ad.name, X(23) - (nw >> 1), 64, { font: FONT_TINY, mat: { c: PAL.neonWhite[0], e: PAL.neonWhite[2] } });
  s.text(ad.tag, X(23), 72, { font: FONT_TINY, mat: { c: PAL.neonWhite[0], e: dim(PAL.neonWhite[2], 0.7) }, align: 'center' });
  // the roof: a thin slab three steps deep, its front edge carries the arrivals display
  const roof = new Slab('marquesina-techo', w - 4, 9);
  roof.s.roundRect(0, 0, w - 4, 6, 2, { c: F[2], h: LV.max, g: GLOSS.metal }).hline(2, 0, w - 8, F[4]).hline(1, 5, w - 6, F[0]);
  roof.s.rect(6, 6, w - 16, 3, { c: F[1], h: 10, g: GLOSS.metal });
  const rp = roof.done();
  const rx = flip ? 4 : 0;
  b.attach(rp, rx, 24, 6);
  b.attach(rp, rx, 24, -6);
  const front = new Slab('marquesina-frente', w - 4, 20);
  front.s.roundRect(0, 0, w - 4, 6, 2, { c: F[2], h: LV.max, g: GLOSS.metal }).hline(2, 0, w - 8, F[4]).hline(1, 5, w - 6, F[0]);
  const dx = flip ? 10 : w - 4 - 66;
  front.s.rect(dx, 6, 56, 13, { c: IR[0], h: 9, g: GLOSS.glass }).frame(dx, 6, 56, 13, { c: F[1], h: 10, g: GLOSS.metal });
  ledMatrix(front.s, dx + 3, 9, 25, 4, '', { color: 'amber' });
  front.s.text(`L${line} ${rnd.int(1, 14)} MIN`, dx + 28, 10, { font: FONT_TINY, mat: { c: PAL.neonAmberOff[1], e: PAL.neonAmber[2], h: 9 }, align: 'center' });
  front.light(dx + 28, 13, { color: LIGHT.amber, intensity: 0.5, radius: 40, dz: -4, tag: 'indicator' });
  b.attach(front.done(), rx, 35, -18);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Machines
// ---------------------------------------------------------------------------------------------------------

/** Vending machine kinds. */
export const VENDING_KINDS = ['drinks', 'snacks'];

/**
 * A vending machine. 'drinks': lit marquee, a window of cans, coin panel, delivery flap. 'snacks': a glass
 * front full of packets on spirals, keypad with a little screen. Anchor bottom-centre. Light: tag 'shop'.
 * @param {number} seed @param {{kind?: 'drinks'|'snacks', name?: string}} [o] @returns {Object} Piece
 */
export function makeVendingMachine(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(VENDING_KINDS);
  const cans = [PAL.neonRed[1], PAL.neonCyan[1], PAL.neonAmber[1], PAL.neonGreen[1], PAL.neonMagenta[1], PAL.neonWhite[1], PAL.neonBlue[2], PAL.neonViolet[2]];
  if (kind === 'drinks') {
    const b = new Slab(o.name || 'maquina-bebidas', 38, 72, { ax: 'center', casts: true });
    const s = b.s;
    const R = rnd.pick([M.paintBlue, M.paintRed, M.paintTeal, M.metal]);
    const key = rnd.pick(['cyan', 'white', 'magenta', 'amber']);
    const N = GLOWS[key];
    s.rect(1, 1, 36, 68, { c: R[1], h: 8, g: GLOSS.paint });
    s.rect(3, 69, 5, 3, { c: IR[1], h: 6 }).rect(30, 69, 5, 3, { c: IR[1], h: 6 });
    // marquee
    s.rect(3, 3, 32, 10, glow(N[1], 0.8, 9));
    s.text(rnd.pick([toGlyphs('FRIO'), toGlyphs('SED'), 'ミスト', toGlyphs('BEBE'), '24H']), 19, 6, { font: FONT_TINY, mat: { c: IR[0], e: dim(N[0], 0.25) }, align: 'center' });
    // the window: shelves of cans
    s.rect(3, 15, 23, 34, { c: IR[1], h: 9, g: GLOSS.metal });
    s.rect(4, 16, 21, 32, glow(GLOWS.cool[0], 0.5, 3));
    for (let row = 0; row < 4; row++) {
      const y = 18 + row * 8;
      s.hline(4, y + 6, 21, { c: IR[2], h: 4, e: 0 });
      for (let x = 5; x < 24; x += 4) { const c = rnd.pick(cans); s.rect(x, y, 3, 6, { c: mixDark(c), e: dim(c, 0.55), h: 4, g: GLOSS.metal }).hline(x, y, 3, { c: M.metalPale[3], e: 0, h: 4 }); }
    }
    // coin panel
    plate(s, 28, 15, 7, 34, M.metal, 9, { tone: 1, g: GLOSS.metal });
    s.rect(29, 17, 5, 4, { c: PAL.neonGreenOff[1], e: PAL.neonGreen[1], h: 9, g: GLOSS.glass });
    for (let y = 24; y < 33; y += 3) for (let x = 29; x < 34; x += 2) s.px(x, y, { c: M.metalPale[3], h: 10 });
    s.rect(30, 35, 3, 1, { c: IR[0], h: 8 }).rect(29, 39, 5, 2, { c: IR[0], h: 8 });
    led(s, 31, 44, rnd.pick(['red', 'green']), 9);
    // delivery flap, vent
    s.rect(4, 52, 22, 9, { c: IR[0], h: 4, g: 0.2 }).rect(5, 53, 20, 4, { c: R[0], h: 6, g: GLOSS.plastic }).hline(5, 53, 20, R[2]);
    for (let y = 63; y < 68; y += 2) s.hline(4, y, 30, { c: R[0], atop: true });
    if (rnd.chance(0.7)) graffiti(s, 27, 52, 9, 9, rnd.fork('g'));
    sticker(s, rnd.int(28, 31), rnd.int(50, 60), rnd.fork('s'));
    edges(s);
    b.light(14.5, 30, { color: LIGHT[key], intensity: 0.8, radius: 74, dz: -16, tag: 'shop' });
    backing(b, 2);
    return b.done();
  }
  const b = new Slab(o.name || 'maquina-comida', 42, 72, { ax: 'center', casts: true });
  const s = b.s;
  const R = rnd.pick([M.metalPale, M.paintCream, M.metal]);
  s.rect(1, 1, 40, 68, { c: R[1], h: 8, g: GLOSS.paint });
  s.rect(3, 69, 5, 3, { c: IR[1], h: 6 }).rect(34, 69, 5, 3, { c: IR[1], h: 6 });
  s.rect(3, 3, 36, 8, glow(GLOWS.amber[1], 0.8, 9));
  s.text(rnd.pick(['ホット', toGlyphs('FIDEOS'), toGlyphs('PICA ALGO'), 'スープ']), 21, 5, { font: FONT_TINY, mat: { c: IR[0], e: dim(GLOWS.amber[0], 0.25) }, align: 'center' });
  s.rect(3, 13, 27, 42, { c: IR[1], h: 9, g: GLOSS.metal });
  s.rect(4, 14, 25, 40, glow(GLOWS.warm[0], 0.5, 3));
  for (let row = 0; row < 5; row++) {
    const y = 16 + row * 8;
    s.hline(4, y + 6, 25, { c: IR[2], h: 4, e: 0 });
    for (let x = 5; x < 27; x += 5) {
      if (rnd.chance(0.12)) continue;
      const c = rnd.pick(cans);
      s.rect(x, y, 4, 6, { c: mixDark(c), e: dim(c, 0.5), h: 4, g: GLOSS.plastic }).hline(x, y + 2, 4, { c: M.paintWhite[2], e: dim(PAL.neonWhite[1], 0.4), h: 4 });
      s.px(x + 4, y + 5, { c: M.metalPale[3], h: 4, e: 0 });
    }
  }
  plate(s, 32, 13, 7, 30, M.metal, 9, { tone: 1, g: GLOSS.metal });
  s.rect(33, 15, 5, 5, { c: PAL.neonCyanOff[1], e: PAL.neonCyan[1], h: 9, g: GLOSS.glass });
  for (let y = 23; y < 33; y += 2) for (let x = 33; x < 38; x += 2) s.px(x, y, { c: M.metalPale[3], h: 10 });
  s.rect(33, 36, 5, 2, { c: IR[0], h: 8 });
  led(s, 35, 40, 'green', 9);
  s.rect(4, 57, 26, 9, { c: IR[0], h: 4, g: 0.2 }).rect(5, 58, 24, 4, { c: R[0], h: 6, g: GLOSS.plastic }).hline(5, 58, 24, R[3]);
  s.text(toGlyphs('EMPUJE'), 17, 59, { font: FONT_TINY, mat: { c: R[3], atop: true }, align: 'center' });
  poster(s, 32, 46, 8, 11, rnd.fork('p'), 9);
  edges(s);
  b.light(16.5, 32, { color: LIGHT.warm, intensity: 0.8, radius: 74, dz: -16, tag: 'shop' });
  b.fxAt(17, 56, 'steam', -14);
  backing(b, 2);
  return b.done();
}

/** A colour for something seen with its light off: the hue, darkened. */
function mixDark(c) {
  const v = parseInt(c.slice(1), 16);
  const f = (n) => Math.round(((v >> n) & 255) * 0.45 + 18).toString(16).padStart(2, '0');
  return '#' + f(16) + f(8) + f(0);
}

/** Kiosk kinds. */
export const KIOSK_KINDS = ['phone', 'charge'];

/**
 * A street kiosk. 'phone': a hooded public telephone on a post. 'charge': a charging totem with a screen and
 * dangling cables. Anchor bottom-centre. Light: its screen / sign (tag 'sign').
 * @param {number} seed @param {{kind?: 'phone'|'charge', name?: string}} [o] @returns {Object} Piece
 */
export function makeKiosk(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(KIOSK_KINDS);
  if (kind === 'phone') {
    const b = new Slab(o.name || 'cabina', 32, 78, { ax: 'center', casts: true });
    const s = b.s;
    const R = rnd.pick([M.paintBlue, M.paintOrange, M.paintGreen, M.metal]);
    s.rect(12, 44, 8, 34, { c: M.metal[1], h: 5, g: GLOSS.metal }).vline(12, 44, 34, M.metal[3]);
    s.rect(8, 74, 16, 4, { c: M.metal[2], h: 6, g: GLOSS.metal }).hline(8, 74, 16, M.metal[4]);
    s.roundRect(1, 8, 30, 38, 4, { c: R[1], h: 10, g: GLOSS.plastic });
    s.rect(4, 12, 24, 31, { c: IR[0], h: 2, g: 0.2 });
    // sign
    s.rect(4, 2, 24, 7, glow(GLOWS.cyan[1], 0.8, 9));
    s.text(rnd.pick(['テル', toGlyphs('FONO'), 'デンワ']), 16, 3, { font: FONT_TINY, mat: { c: IR[0], e: dim(GLOWS.cyan[0], 0.25) }, align: 'center' });
    // the set
    plate(s, 9, 14, 17, 25, M.metal, 4, { tone: 1, g: GLOSS.metal });
    s.rect(12, 16, 11, 5, { c: PAL.neonGreenOff[1], e: PAL.neonGreen[1], h: 4, g: GLOSS.glass });
    for (let y = 24; y < 33; y += 3) for (let x = 13; x < 22; x += 3) s.rect(x, y, 2, 2, { c: M.metalPale[3], h: 5 });
    s.rect(13, 35, 8, 2, { c: IR[0], h: 3 });
    s.roundRect(5, 14, 4, 16, 2, { c: PAL.rubber[1], h: 6, g: GLOSS.plastic }).vline(5, 16, 12, PAL.rubber[2]);
    s.bezier(7, 30, 4, 40, 11, 39, { c: IR[2], h: 5 });
    for (let k = 0; k < 3; k++) s.rect(22 + rnd.int(0, 3), 16 + k * 8 + rnd.int(0, 2), 4, 5, { c: rnd.pick([M.paper[3], M.canvasRed[2], M.paintYellow[2], M.canvasBlue[2]]), h: 4, g: GLOSS.matte });
    graffiti(s, 3, 34, 12, 9, rnd.fork('g'));
    sticker(s, 14, 52, rnd.fork('s1'));
    sticker(s, 13, 62, rnd.fork('s2'));
    edges(s);
    b.light(16, 6, { color: LIGHT.cyan, intensity: 0.6, radius: 50, dz: -14, tag: 'sign' });
    backing(b, 1);
    return b.done();
  }
  const b = new Slab(o.name || 'cargador', 26, 68, { ax: 'center', casts: true });
  const s = b.s;
  const R = rnd.pick([M.paintBlack, M.metal, M.paintTeal]);
  s.roundRect(4, 2, 18, 62, 3, { c: R[1], h: 8, g: GLOSS.paint });
  s.rect(2, 63, 22, 5, { c: M.metal[1], h: 9, g: GLOSS.metal }).hline(2, 63, 22, M.metal[3]);
  // bolt icon and screen
  const A = PAL.neonAmber;
  s.poly([14, 5, 10, 12, 13, 12, 11, 18, 16, 10, 13, 10, 15, 5], { c: A[1], e: A[2], h: 9, g: GLOSS.glass });
  s.rect(7, 21, 12, 16, { c: IR[0], h: 6, g: GLOSS.glass });
  s.rect(8, 22, 10, 14, glow(GLOWS.cyan[1], 0.75, 6));
  s.rect(10, 25, 6, 9, { c: IR[0], e: 0, h: 6 }).rect(12, 24, 2, 1, { c: IR[0], e: 0, h: 6 });
  for (let k = 0; k < rnd.int(1, 3); k++) s.rect(11, 32 - k * 3, 4, 2, { c: PAL.neonGreenOff[1], e: PAL.neonGreen[2], h: 6 });
  // ports and cables
  for (let k = 0; k < 3; k++) {
    const x = 7 + k * 5;
    s.rect(x, 41, 3, 3, { c: IR[0], h: 6 });
    led(s, x + 1, 39, k === 1 ? 'amber' : 'green', 9);
    if (rnd.chance(0.7)) { const len = rnd.int(8, 18); s.vline(x + 1, 44, len, { c: PAL.rubber[1], h: 9, g: 0.3 }); s.rect(x, 44 + len, 3, 3, { c: M.metalPale[2], h: 10, g: GLOSS.metal }); }
  }
  s.text(rnd.pick([toGlyphs('USB'), toGlyphs('PILA'), '5V']), 13, 56, { font: FONT_TINY, mat: { c: R[3], atop: true }, align: 'center' });
  sticker(s, rnd.int(6, 14), rnd.int(46, 52), rnd.fork('s'));
  edges(s);
  b.light(13, 28, { color: LIGHT.cyan, intensity: 0.6, radius: 48, dz: -12, tag: 'sign' });
  backing(b, 1);
  return b.done();
}

/**
 * A fire hydrant. Anchor bottom-centre.
 * @param {number} seed @param {{name?: string}} [o] @returns {Object} Piece
 */
export function makeHydrant(seed, o = {}) {
  const rnd = new Rng(seed);
  const b = new Slab(o.name || 'hidrante', 17, 26, { ax: 'center', casts: true });
  const s = b.s;
  const R = rnd.pick([M.paintRed, M.paintYellow, M.paintRed]);
  s.rect(3, 23, 11, 3, { c: R[1], h: 4, g: GLOSS.paint }).hline(3, 23, 11, R[3]);
  revolve(s, 8.5, 8, 22, 3.5, 3, 1, R, { g: GLOSS.paint });
  ball(s, 8.5, 7, 4.5, 3, 1, R, { ry: 4, g: GLOSS.paint });
  s.rect(7, 0, 3, 3, { c: R[3], h: 4, g: GLOSS.paint });
  s.hline(4, 10, 9, { c: R[4], atop: true }).hline(4, 11, 9, { c: R[0], atop: true });
  s.rect(1, 12, 3, 5, { c: R[1], h: 2, g: GLOSS.paint }).rect(13, 12, 3, 5, { c: R[1], h: 2, g: GLOSS.paint }).vline(1, 12, 5, R[3]);
  s.circle(8, 15, 2, { c: R[3], h: 6, g: GLOSS.paint }).px(8, 15, { c: M.metalPale[2], h: 7 });
  for (let k = 0; k < 4; k++) s.px(11 + (k & 1), 18 + k, { c: M.metalPale[2], h: 5 });
  rustRun(s, rnd.int(6, 10), 17, 5, rnd.int(1, 9999), 1);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Green
// ---------------------------------------------------------------------------------------------------------

/** One clump of leaves: a blob, a lighter cap towards the light, loose leaf texels, levels 1 .. 3 by pillow. */
function clump(s, cx, cy, rx, ry, L, t, rnd) {
  s.blotch(cx, cy, rx, ry, { c: L[t], h: 1, g: GLOSS.leaf }, { seed: rnd.int(1, 99999), rough: 0.9 });
  s.blotch(Math.round(cx - rx * 0.25), Math.round(cy - ry * 0.3), Math.max(2, Math.round(rx * 0.62)), Math.max(2, Math.round(ry * 0.55)), { c: L[Math.min(L.length - 1, t + 1)], atop: true }, { seed: rnd.int(1, 99999), rough: 0.9 });
}

/** Planter kinds. */
export const PLANT_KINDS = ['tub', 'palm', 'box'];

/**
 * A plant in a street planter: a concrete tub with a shrub, a potted palm, or a long box with a clipped hedge.
 * Anchor bottom-centre.
 * @param {number} seed @param {{kind?: 'tub'|'palm'|'box', name?: string}} [o] @returns {Object} Piece
 */
export function makePottedPlant(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(PLANT_KINDS);
  const L = rnd.chance(0.5) ? M.leaf : PAL.moss;
  if (kind === 'palm') {
    const b = new Slab(o.name || 'palmera-maceta', 46, 86, { ax: 'center' });
    const s = b.s;
    revolve(s, 23, 30, 71, 1.5, 2, 0, M.bark, { g: GLOSS.wood });
    for (let y = 32; y < 70; y += 4) s.hline(21, y, 4, { sh: -0.8, atop: true });
    for (let i = 0; i < 9; i++) {
      const a = (-170 + i * 20 + rnd.int(-6, 6)) * Math.PI / 180;
      const len = rnd.int(16, 23);
      const ex = 23 + Math.cos(a) * len;
      const ey = 30 + Math.sin(a) * len * 0.8 + 6;
      const t = 1 + (i % 3);
      s.bezier(23, 30, 23 + Math.cos(a) * len * 0.6, 30 + Math.sin(a) * len - 4, ex, ey, { c: L[t], h: 1 + (i & 1), g: GLOSS.leaf }, 2);
      for (let k = 0.35; k < 1; k += 0.22) {
        const px = 23 + (ex - 23) * k;
        const py = 30 + (ey - 30) * k - 4 * Math.sin(k * Math.PI);
        s.line(Math.round(px), Math.round(py), Math.round(px + (Math.cos(a) > 0 ? -2 : 2)), Math.round(py + 4), { c: L[Math.max(0, t - 1)], h: 1, g: GLOSS.leaf });
      }
    }
    const P = rnd.pick([M.terracotta, M.conc, M.paintBlack]);
    revolve(s, 23, 72, 85, (y) => 9 - (y - 72) * 0.2, 4, 0, P, { g: GLOSS.brick });
    s.hline(13, 72, 20, { c: P[4], atop: true }).hline(14, 73, 18, { c: M.bark[0], atop: true });
    return b.done();
  }
  if (kind === 'box') {
    const w = rnd.int(52, 70);
    const b = new Slab(o.name || 'jardinera-calle', w, 40, { ax: 'center', casts: true });
    const s = b.s;
    const t = new Slab('t', w, 26);
    for (let x = 8; x < w - 6; x += rnd.int(9, 13)) clump(t.s, x, rnd.int(11, 15), rnd.int(7, 10), rnd.int(8, 11), L, rnd.chance(0.15) ? 0 : 1, rnd);
    pillow(t.s, { n: 3, width: 4 });
    t.s.speckle(0, 0, w, 26, { c: L[3], atop: true }, { density: 0.07, seed: rnd.int(1, 9999) });
    if (rnd.chance(0.6)) t.s.blotch(rnd.int(10, w - 10), 14, 6, 5, { c: M.canvasOchre[1], atop: true }, { seed: rnd.int(1, 9999), rough: 0.9 });
    s.blit(t.s, 0, 0, { dh: 4 });
    const P = rnd.pick([M.conc, M.wood, M.concDark]);
    plate(s, 0, 24, w, 16, P, 9, { g: GLOSS.concrete });
    s.hline(0, 26, w, { c: P[1], atop: true });
    for (let x = 14; x < w - 6; x += 16) s.vline(x, 27, 13, { sh: -0.5, atop: true });
    s.noise(0, 30, w, 10, [null, null, null, { sh: -0.6, atop: true }], { scale: 8, seed: rnd.int(1, 9999) });
    if (rnd.chance(0.6)) graffiti(s, rnd.int(4, w - 26), 28, 20, 9, rnd.fork('g'));
    backing(b, 1);
    return b.done();
  }
  const b = new Slab(o.name || 'macetero', 34, 48, { ax: 'center', casts: true });
  const s = b.s;
  const t = new Slab('t', 34, 34);
  for (let k = 0; k < 5; k++) clump(t.s, rnd.int(9, 25), rnd.int(8, 24), rnd.int(6, 9), rnd.int(6, 9), L, 1, rnd);
  pillow(t.s, { n: 3, width: 4 });
  t.s.speckle(0, 0, 34, 34, { c: L[3], atop: true }, { density: 0.08, seed: rnd.int(1, 9999) });
  s.blit(t.s, 0, 0, { dh: 3 });
  revolve(s, 17, 31, 47, (y) => 12 - (y - 31) * 0.18, 5, 3, M.conc, { g: GLOSS.concrete });
  s.hline(5, 31, 24, { c: M.conc[4], atop: true }).hline(6, 32, 22, { c: M.bark[0], atop: true });
  s.noise(5, 36, 24, 12, [null, null, null, { sh: -0.6, atop: true }], { scale: 6, seed: rnd.int(1, 9999) });
  s.px(12, 32, { c: M.paintWhite[3], h: 9 }).px(20, 32, { c: M.paintOrange[2], h: 9 });
  return b.done();
}

/** Street tree kinds. */
export const TREE_KINDS = ['plane', 'orange'];

/**
 * A street tree: the trunk in its guard and grate (root slab) and the canopy as a stack of foliage slabs
 * spread in depth (parts, dz from +far to -near, the far ones darker), so that the crown has real volume in
 * parallax. 'orange' carries fruit - the one Mediterranean accent of the street. `bulbs` winds a string of
 * warm lights around the trunk (light tag 'festoon').
 * Anchor: the foot of the trunk.
 * @param {number} seed
 * @param {{kind?: 'plane'|'orange', h?: number, layers?: number, spread?: number, bulbs?: boolean, name?: string}} [o]
 *        h: total height (default 190 .. 220, orange 150 .. 170); layers: foliage slabs, 6 .. 10 (default 8);
 *        spread: depth of the crown in world px (default 40)
 * @returns {Object} Piece
 */
export function makeStreetTree(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(TREE_KINDS);
  const orange = kind === 'orange';
  const H = o.h || (orange ? rnd.int(150, 170) : rnd.int(190, 220));
  const layers = Math.max(6, Math.min(10, o.layers || 8));
  const spread = o.spread || 40;
  const crownH = Math.round(H * (orange ? 0.5 : 0.56));
  const crownW = Math.round(crownH * (orange ? 1.05 : 1.0));
  const th = H - crownH + 26;
  const w = 64;
  const cx = 32;
  const b = new Slab(o.name || 'arbol-' + kind, w, th, { ax: cx, casts: true });
  const s = b.s;
  const B = M.bark;
  // forks into the crown, then the trunk
  s.line(cx, 30, cx - 14, 4, { c: B[1], h: 1, g: GLOSS.wood }, 3).line(cx, 34, cx + 15, 6, { c: B[1], h: 1, g: GLOSS.wood }, 3).line(cx, 26, cx + 3, 0, { c: B[2], h: 2, g: GLOSS.wood }, 3);
  revolve(s, cx + 0.5, 24, th - 1, (y) => 2.5 + ((y - 24) / (th - 24)) * (orange ? 1.5 : 2.5), 3, 0, B, { g: GLOSS.wood });
  for (let k = 0; k < 9; k++) s.vline(cx - 2 + rnd.int(0, 5), rnd.int(28, th - 12), rnd.int(4, 10), { sh: rnd.pick([-0.7, 0.5]), atop: true });
  if (!orange) for (let k = 0; k < 5; k++) s.blotch(cx + rnd.int(-2, 3), rnd.int(34, th - 16), 2, 3, { c: M.canvasCream[1], atop: true }, { seed: rnd.int(1, 9999), rough: 0.8 });
  // grate and guard
  s.rect(cx - 17, th - 3, 35, 3, { c: IR[1], h: 2, g: GLOSS.iron }).hline(cx - 17, th - 3, 35, IR[3]);
  for (let x = cx - 15; x < cx + 17; x += 3) s.px(x, th - 2, IR[0]);
  for (const dx of [-8, -3, 4, 9]) s.rect(cx + dx, th - 40, 1, 38, { c: IR[2], h: Math.abs(dx) < 5 ? 7 : 5, g: GLOSS.iron });
  for (const y of [th - 40, th - 22]) s.rect(cx - 8, y, 18, 2, { c: IR[3], h: 7, g: GLOSS.iron }).hline(cx - 8, y, 18, IR[4]);
  if (o.bulbs === undefined ? rnd.chance(0.4) : o.bulbs) {
    const key = rnd.pick(['warm', 'amber', 'cyan', 'magenta']);
    const N = GLOWS[key];
    for (let y = 30, k = 0; y < th - 44; y += 5, k++) s.px(cx - 2 + ((k * 2) % 6), y, { c: PAL.paper[3], e: N[3], h: 4, g: GLOSS.glass }).px(cx - 1 + ((k * 2) % 6), y + 1, { c: IR[1], h: 3 });
    b.light(cx + 0.5, (30 + th - 44) / 2, { type: 'tube', x2: cx + 0.5, y2: th - 46, color: LIGHT[key], intensity: 0.6, radius: 60, dz: -6, tag: 'festoon' });
  }
  // the crown
  const L = orange ? M.leaf : rnd.pick([M.leaf, PAL.moss, M.leafLight]);
  for (let k = 0; k < layers; k++) {
    const q = layers === 1 ? 0.5 : k / (layers - 1);            // 0 = far .. 1 = near
    const lw = Math.round(crownW * (0.62 + 0.3 * Math.sin(q * Math.PI)));
    const lh = Math.round(crownH * (0.6 + 0.3 * Math.sin(q * Math.PI)));
    const f = new Slab('arbol-copa', lw, lh, { ax: 'center' });
    const r = rnd.fork('copa' + k);
    const tone = q < 0.34 ? 0 : q < 0.75 ? 1 : 2;
    const n = Math.round((lw * lh) / 520);
    for (let i = 0; i < n; i++) {
      const a = r.range(0, Math.PI * 2);
      const d = Math.sqrt(r.next());
      const rx = r.int(8, 13);
      const ry = r.int(7, 11);
      clump(f.s, Math.round(lw / 2 + Math.cos(a) * d * (lw / 2 - rx - 1)), Math.round(lh / 2 + Math.sin(a) * d * (lh / 2 - ry - 1)), rx, ry, L, tone, r);
    }
    for (let i = 0; i < 3 + (k & 1); i++) f.s.blotch(r.int(8, lw - 8), r.int(8, lh - 8), r.int(3, 5), r.int(2, 4), { erase: true }, { seed: r.int(1, 99999), rough: 0.9 });
    pillow(f.s, { n: 2, width: 3 });
    f.s.speckle(0, 0, lw, lh, { c: L[Math.min(L.length - 1, tone + 2)], atop: true }, { density: 0.05, seed: r.int(1, 9999) });
    f.s.speckle(0, 0, lw, lh, { c: L[Math.max(0, tone - 1)], atop: true }, { density: 0.06, seed: r.int(1, 9999) });
    if (orange && q > 0.3) f.s.scatter(4, 4, lw - 8, lh - 8, Math.round(lw / 7), r.int(1, 9999), (x, y) => { if (f.s.opaque(x, y) && f.s.opaque(x + 1, y + 1)) f.s.rect(x, y, 2, 2, { c: M.paintOrange[3], atop: true }).px(x, y, { c: M.paintOrange[4], atop: true }); });
    const ox = Math.round((r.next() - 0.5) * crownW * 0.3);
    const oy = Math.round((r.next() - 0.5) * crownH * 0.2);
    b.attach(f.done(), cx + ox, 20 + oy - Math.round((crownH - lh) / 2), Math.round(spread / 2 - q * spread));
  }
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// The night market
// ---------------------------------------------------------------------------------------------------------

/** A bare bulb hanging from (x, y): flex, cap, glowing glass. */
function bulb(s, x, y, len, G, level) {
  s.vline(x, y, len, { c: IR[1], h: level, g: 0.3 });
  s.rect(x - 1, y + len, 3, 2, { c: M.brass[2], h: level, g: GLOSS.metal });
  s.rect(x - 1, y + len + 2, 3, 3, { c: PAL.paper[4], e: G[3], h: level, g: GLOSS.glass }).px(x, y + len + 5, { c: PAL.paper[3], e: G[2], h: level, g: GLOSS.glass });
}

/** A steel pot with a lid, bottom-centre at (cx, yb). */
function pot(s, cx, yb, hw, hh, base) {
  const P = M.metalPale;
  revolve(s, cx + 0.5, yb - hh, yb - 1, hw, 3, base, P, { g: GLOSS.metal });
  s.hline(cx - hw + 1, yb - hh - 1, 2 * hw - 1, { c: P[3], h: base + 2, g: GLOSS.metal }).rect(cx - 1, yb - hh - 3, 3, 2, { c: IR[1], h: base + 2 });
  s.rect(cx - hw - 2, yb - hh + 2, 2, 2, { c: IR[2], h: base + 1 }).rect(cx + hw + 1, yb - hh + 2, 2, 2, { c: IR[2], h: base + 1 });
  s.hline(cx - hw + 1, yb - 1, 2 * hw - 1, { c: IR[0], atop: true });
}

/** Stall kinds. */
export const STALL_KINDS = ['noodles', 'grill', 'fruit'];

const STALL_NAMES = { noodles: ['ラーメン', '中華', 'ラーメン 竜', '肉丼'], grill: ['焼鳥', 'ヤキトリ', 'ヤキニク', '肉'], fruit: ['フルーツ', 'ヤオヤ', 'フルーツ 花', 'ミカン'] };
const STALL_MENU = { noodles: ['bowl', 'bowl', 'cup'], grill: ['skewer', 'bread', 'cup'], fruit: ['fruit', 'cup', 'fruit'] };

/** A dish pictogram for the lit picture menus, centred on cx, rows y .. y + 4. */
function dishIcon(s, cx, y, kind, mat, accent) {
  if (kind === 'bowl') {
    s.poly([cx - 4, y + 1, cx + 4, y + 1, cx + 2, y + 4, cx - 2, y + 4], mat).hline(cx - 3, y + 1, 7, accent);
    s.px(cx - 1, y - 1, mat).px(cx + 1, y - 1, mat);
  } else if (kind === 'skewer') {
    s.hline(cx - 5, y + 2, 11, mat);
    for (const d of [-3, 0, 3]) s.rect(cx + d - 1, y + 1, 2, 3, accent);
  } else if (kind === 'cup') {
    s.rect(cx - 2, y, 4, 5, mat).px(cx + 2, y + 1, mat).px(cx + 3, y + 2, mat).px(cx + 2, y + 3, mat).hline(cx - 2, y + 1, 4, accent);
  } else if (kind === 'bread') {
    s.roundRect(cx - 4, y + 1, 9, 4, 1, mat);
    for (const d of [-2, 0, 2]) s.px(cx + d, y + 2, accent);
  } else {
    s.circle(cx - 2, y + 2, 2, mat).circle(cx + 2, y + 2, 2, accent).px(cx - 2, y - 1, accent);
  }
}

/**
 * A market stall under plastic sheeting: the back with its lit menu board and the vendor, the counter cart
 * (pots that steam, a griddle, or tiers of fruit crates), the tarp roof, bare bulbs on the front posts, and
 * stools on the pavement. Anchor bottom-centre.
 * Depth: back 0, counter -14, tarp -8, front posts and bulbs -24, stools -34.
 * Lights: the bulbs (tag 'festoon'), the menu board (tag 'sign'). fx: 'steam' over the pots / 'smoke' over the grill.
 * @param {number} seed @param {{kind?: 'noodles'|'grill'|'fruit', w?: number, stools?: boolean, name?: string}} [o]
 *        w: 96 .. 140 (default 112)
 * @returns {Object} Piece
 */
export function makeFoodStall(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(STALL_KINDS);
  const w = Math.max(96, Math.min(140, o.w || 112));
  const h = 112;
  const key = rnd.pick(['warm', 'warm', 'amber', 'fluor']);
  const G = GLOWS[key];
  const b = new Slab(o.name || 'puesto-' + kind, w, h, { ax: 'center', casts: true });
  const s = b.s;
  const P = M.metal;
  for (const x of [6, w - 8]) s.rect(x, 14, 2, h - 14, { c: P[2], h: 1, g: GLOSS.metal });
  s.rect(6, 30, w - 12, 2, { c: P[2], h: 1, g: GLOSS.metal }).rect(6, 52, w - 12, 1, { c: P[1], h: 1, g: GLOSS.metal });
  // the menu board under the sheeting: three pictures and their prices
  const bw = w - 28;
  s.rect(14, 34, bw, 17, { c: IR[1], h: 2, g: GLOSS.metal });
  s.rect(15, 35, bw - 2, 15, glow(G[1], 0.6, 1));
  const cell = Math.floor((bw - 4) / 3);
  STALL_MENU[kind].forEach((dish, i) => {
    const x = 17 + i * cell;
    const c = kind === 'fruit' ? [PAL.neonAmber[2], PAL.neonGreen[1], PAL.neonRed[1]][i] : [PAL.neonAmber[1], PAL.neonRed[1], PAL.neonGreen[1]][i];
    const c2 = [PAL.neonRed[1], PAL.neonAmber[2], PAL.neonGreen[1], PAL.neonAmber[1]][(i + (kind === 'grill' ? 0 : 1)) % 4];
    const mx = x + ((cell - 3) >> 1);
    s.rect(x, 36, cell - 3, 8, { c: mixDark(c), e: dim(c, 0.45), h: 1, g: GLOSS.glass });
    dishIcon(s, mx, 38, dish, { c: PAL.paper[3], e: dim(PAL.neonWhite[1], 0.8), h: 1, g: GLOSS.glass }, { c: mixDark(c2), e: dim(c2, 0.95), h: 1, g: GLOSS.glass });
    s.text(`${rnd.int(1, 6)}€`, mx + 1, 45, { font: FONT_TINY, mat: { c: IR[0], e: dim(G[0], 0.2) }, align: 'center' });
  });
  b.light(18, 43, { type: 'tube', x2: w - 18, y2: 43, color: LIGHT[key], intensity: 0.6, radius: 60, dz: -4, tag: 'sign' });
  // the vendor behind the counter, things hanging from the rail beside him
  const vx = rnd.int(Math.round(w * 0.3), Math.round(w * 0.7));
  for (let x = 16; x < w - 14; x += rnd.int(7, 12)) {
    if (Math.abs(x - vx) < 13) continue;
    const len = rnd.int(3, 7);
    s.vline(x, 53, len, { c: IR[2], h: 1 });
    if (kind === 'fruit') s.arc(x, 53 + len + 3, 3, 4, 20, 160, { c: M.paintYellow[3], h: 2, g: GLOSS.paint }, 2);
    else s.oval(x - 1, 53 + len, 4, 5, { c: rnd.pick([M.metalPale[2], M.rustDark[2], M.paintRed[1]]), h: 2, g: GLOSS.metal });
  }
  const V = rnd.pick([M.cloth, M.canvasBlue, M.paintWhite, M.canvasGreen]);
  s.roundRect(vx - 9, 63, 19, 22, 5, { c: V[1], h: 1, g: GLOSS.cloth }).oval(vx - 4, 52, 9, 12, { c: PAL.skin ? PAL.skin[1] : M.wood[2], h: 1, g: GLOSS.skin });
  s.rect(vx - 4, 51, 9, 4, { c: PAL.hair[1], h: 1, g: GLOSS.matte }).rect(vx - 5, 67, 11, 18, { c: M.canvasCream[2], h: 1, g: GLOSS.cloth }).vline(vx - 5, 67, 18, M.canvasCream[1]);
  // counter cart
  const cw = w - 14;
  const c = new Slab('puesto-mostrador', cw, 48, { ax: 'center' });
  const cs = c.s;
  const C = rnd.pick([M.metalPale, M.paintTeal, M.paintRed, M.paintBlue, M.paintCream]);
  for (const x of [8, cw - 9]) cs.circle(x, 43, 4, { c: PAL.rubber[1], h: 6, g: 0.3 }).circle(x, 43, 1, { c: M.metalPale[3], h: 6 });
  cs.rect(1, 14, cw - 2, 26, { c: C[1], h: 8, g: GLOSS.paint });
  cs.rect(0, 11, cw, 4, { c: M.metalPale[2], h: 11, g: GLOSS.metal }).hline(0, 11, cw, M.metalPale[4]).hline(0, 14, cw, M.metalPale[0]);
  for (let x = 12; x < cw - 4; x += 22) cs.vline(x, 16, 23, { sh: -0.5, atop: true });
  cs.rect(1, 37, cw - 2, 3, { c: C[0], atop: true });
  const name = rnd.pick(STALL_NAMES[kind]);
  cs.text(name, cw >> 1, 21, { font: FONT_SMALL, mat: { c: C === M.paintCream || C === M.metalPale ? M.paintRed[2] : M.canvasCream[4], atop: true }, align: 'center' });
  cs.noise(1, 26, cw - 2, 14, [null, null, null, { sh: -0.5, atop: true }, { sh: -0.9, atop: true }], { scale: 8, seed: rnd.int(1, 9999) });
  if (kind === 'noodles') {
    pot(cs, 14, 11, 8, 9, 8);
    pot(cs, 34, 11, 6, 7, 8);
    c.fxAt(14, 0, 'steam', 0).fxAt(34, 2, 'steam', 0);
    // bowls, bottles, a glass case of toppings
    for (let x = 46; x < cw - 34; x += 9) cs.poly([x, 7, x + 7, 7, x + 5, 10, x + 2, 10], { c: M.paintWhite[2], h: 10, g: GLOSS.tile }).hline(x, 7, 8, M.paintBlue[2]);
    cs.rect(cw - 32, 1, 26, 10, { c: M.metalPale[1], h: 9, g: GLOSS.metal });
    cs.rect(cw - 31, 2, 24, 8, glow(G[1], 0.6, 8));
    for (let x = cw - 30; x < cw - 9; x += 5) cs.rect(x, 6, 4, 4, { c: mixDark(PAL.neonAmber[1]), e: dim(rnd.pick([PAL.neonAmber[1], PAL.neonGreen[1], PAL.neonRed[1]]), 0.5), h: 8 });
  } else if (kind === 'grill') {
    cs.rect(6, 5, 44, 6, { c: IR[1], h: 9, g: GLOSS.iron }).hline(6, 5, 44, IR[3]);
    for (let x = 9; x < 48; x += 3) cs.px(x, 6, { c: PAL.neonRedOff[1], e: PAL.neonRed[x % 2 ? 1 : 2], h: 9 });
    for (let x = 10; x < 46; x += 6) cs.rect(x, 2, 4, 2, { c: M.rustDark[2], h: 10, g: GLOSS.matte }).hline(x - 2, 4, 8, { c: M.woodPale[3], h: 10 });
    c.fxAt(28, 0, 'smoke', 0);
    pot(cs, cw - 44, 11, 6, 7, 8);
    for (let x = cw - 32; x < cw - 8; x += 6) cs.rect(x, 3, 3, 8, { c: rnd.pick([M.paintGreen[1], M.rustDark[2], M.paintTeal[2]]), h: 9, g: GLOSS.glass }).px(x + 1, 2, { c: M.metalPale[3], h: 9 });
    c.light(28, 6, { color: LIGHT.red, intensity: 0.5, radius: 40, dz: -14, tag: 'festoon', flicker: 'buzz' });
  } else {
    // tiers of slanted crates full of fruit
    const fruit = [M.paintOrange, M.paintYellow, M.paintRed, M.paintGreen, M.paintOrange];
    for (let tier = 0; tier < 2; tier++) {
      const yy = tier ? 3 : 0;
      const lv = tier ? 11 : 9;
      for (let x = 2 + tier * 7; x < cw - 16; x += 16) {
        const F = rnd.pick(fruit);
        cs.rect(x, yy + 3, 15, tier ? 8 : 5, { c: M.woodPale[tier ? 2 : 1], h: lv, g: GLOSS.wood }).hline(x, yy + 3, 15, M.woodPale[3]);
        for (let fx = x + 1; fx < x + 14; fx += 3) cs.rect(fx, yy + (fx % 2), 3, 3, { c: F[2], h: lv + 1, g: GLOSS.paint }).px(fx, yy + (fx % 2), { c: F[4], h: lv + 1 });
        if (tier && rnd.chance(0.7)) { cs.rect(x + 4, yy + 5, 7, 6, { c: M.paper[3], h: 12, g: GLOSS.matte }); cs.text(String(rnd.int(1, 4)), x + 6, yy + 6, { font: FONT_TINY, mat: { c: M.paintRed[2], atop: true } }); }
      }
    }
  }
  edges(cs);
  b.attach(c.done(), w >> 1, h, -14);
  // gas bottle, crates beside the cart (root slab, in the back)
  if (kind !== 'fruit') gasBottle(s, rnd.chance(0.5) ? 14 : w - 16, h, 2);
  else crateStack(s, rnd.chance(0.5) ? 9 : w - 22, h, rnd.int(1, 3), rnd, 2);
  // the sheeting
  b.attach(makeTarp(rnd.int(1, 99999), { w: w + 6, drop: rnd.int(16, 20) }), -3, 4, -8);
  // front posts with the bulbs
  const f = new Slab('puesto-frente', w, h - 4);
  for (const x of [3, w - 5]) f.s.rect(x, 6, 2, h - 10, { c: P[2], h: 1, g: GLOSS.metal }).vline(x, 6, h - 10, P[4]).rect(x - 1, h - 7, 4, 3, { c: P[1], h: 2, g: GLOSS.metal });
  f.s.sag(4, 26, w - 5, 26, 5, { c: IR[1], h: 1, g: 0.3 });
  const nb = Math.round(w / 34);
  for (let i = 0; i < nb; i++) {
    const x = Math.round(((i + 0.5) / nb) * (w - 16)) + 8;
    const t = (x - 4) / (w - 9);
    bulb(f.s, x, 26 + Math.round(5 * 4 * t * (1 - t)), rnd.int(2, 5), G, 1);
    f.light(x + 0.5, 36, { color: LIGHT[key], intensity: 0.85, radius: 76, dz: -4, tag: 'festoon', flicker: i === 1 && rnd.chance(0.4) ? 'buzz' : null });
  }
  // a hand-painted price card on the post
  f.s.rect(6, 50, 15, 10, { c: M.paper[3], h: 2, g: GLOSS.matte }).hline(6, 50, 15, M.paper[4]);
  f.s.text(rnd.pick([toGlyphs('HOY'), '2X1', toGlyphs('RICO')]), 13, 53, { font: FONT_TINY, mat: { c: M.paintRed[2], atop: true }, align: 'center' });
  b.attach(f.done(), 0, h, -24);
  if (o.stools === undefined ? kind !== 'fruit' : o.stools) b.attach(makeStoolSet(rnd.int(1, 99999), { n: rnd.int(2, 3), table: false }), (w >> 1) + rnd.int(-16, 16), h, -34);
  return b.done();
}

/**
 * Plastic stools on the pavement, with or without a low folding table set with bowls and bottles.
 * Anchor bottom-centre.
 * @param {number} seed @param {{n?: number, table?: boolean, name?: string}} [o]  n: stools, 1 .. 5 (default 3)
 * @returns {Object} Piece
 */
export function makeStoolSet(seed, o = {}) {
  const rnd = new Rng(seed);
  const n = Math.max(1, Math.min(5, o.n || 3));
  const table = o.table === undefined ? rnd.chance(0.6) : o.table;
  const w = n * 17 + (table ? 30 : 4);
  const b = new Slab(o.name || 'taburetes', w, 26, { ax: 'center' });
  const s = b.s;
  let x = 8;
  const tAt = table ? rnd.int(1, Math.max(1, n - 1)) : -1;
  for (let i = 0; i < n; i++) {
    if (i === tAt) {
      // low folding table
      s.line(x + 2, 12, x + 20, 25, { c: M.metal[2], h: 3, g: GLOSS.metal }).line(x + 20, 12, x + 2, 25, { c: M.metal[1], h: 2, g: GLOSS.metal });
      s.rect(x - 1, 10, 26, 3, { c: M.paintWhite[2], h: 6, g: GLOSS.plastic }).hline(x - 1, 10, 26, M.paintWhite[4]).hline(x - 1, 12, 26, M.paintWhite[0]);
      s.poly([x + 2, 6, x + 9, 6, x + 7, 9, x + 4, 9], { c: M.paintWhite[3], h: 7, g: GLOSS.tile }).hline(x + 2, 6, 8, M.paintBlue[2]);
      s.rect(x + 13, 3, 3, 7, { c: M.paintGreen[1], h: 7, g: GLOSS.glass }).px(x + 14, 2, { c: M.metalPale[3], h: 7 });
      s.rect(x + 18, 6, 3, 4, { c: M.paintRed[2], h: 7, g: GLOSS.metal }).hline(x + 18, 6, 3, M.metalPale[3]);
      x += 28;
    }
    plasticStool(s, x, 26 - (i & 1 ? 0 : rnd.int(0, 1)), rnd, i & 1 ? 3 : 0);
    x += 17;
  }
  return b.done();
}

/**
 * A folding market table with goods (gadgets with tiny lit screens, folded clothes, or bowls and jars), a
 * plastic cloth, a clamp lamp and a hand-written price card. Anchor bottom-centre. Light: the lamp (tag 'festoon').
 * @param {number} seed @param {{goods?: 'gadgets'|'clothes'|'jars', name?: string}} [o] @returns {Object} Piece
 */
export function makeMarketTable(seed, o = {}) {
  const rnd = new Rng(seed);
  const goods = o.goods || rnd.pick(['gadgets', 'clothes', 'jars']);
  const w = 78;
  const b = new Slab(o.name || 'mesa-' + goods, w, 62, { ax: 'center', casts: true });
  const s = b.s;
  const ty = 30;
  // legs, box under the table
  s.line(8, ty + 3, 26, 61, { c: M.metal[1], h: 2, g: GLOSS.metal }).line(26, ty + 3, 8, 61, { c: M.metal[2], h: 3, g: GLOSS.metal });
  s.line(w - 26, ty + 3, w - 8, 61, { c: M.metal[1], h: 2, g: GLOSS.metal }).line(w - 8, ty + 3, w - 26, 61, { c: M.metal[2], h: 3, g: GLOSS.metal });
  cardboard(s, 30, 62, 18, 13, rnd, 2);
  // cloth
  const C = rnd.pick([M.canvasBlue, M.canvasRed, M.canvasGreen, M.canvasOchre]);
  s.rect(2, ty, w - 4, 4, { c: C[3], h: 10, g: GLOSS.plastic }).hline(2, ty, w - 4, C[4]);
  s.rect(3, ty + 4, w - 6, 9, { c: C[2], h: 10, g: GLOSS.plastic });
  for (let x = 3; x < w - 3; x += 6) s.rect(x, ty + 4, 3, 9, { c: C[1], atop: true });
  for (let x = 6; x < w - 6; x += rnd.int(9, 14)) s.vline(x, ty + 11, 2, { erase: true });
  // goods
  let x = 8;
  while (x < w - 38) {
    if (goods === 'gadgets') {
      const q = rnd.int(0, 3);
      if (q === 0) { const c = rnd.pick([PAL.neonCyan[1], PAL.neonWhite[1], PAL.neonGreen[1], PAL.neonMagenta[1]]); s.rect(x, ty - 7, 5, 7, { c: IR[1], h: 11, g: GLOSS.plastic }).rect(x + 1, ty - 6, 3, 4, { c: mixDark(c), e: dim(c, 0.8), h: 11, g: GLOSS.glass }); x += 7; }
      else if (q === 1) { plate(s, x, ty - 8, 11, 8, M.metal, 11, { tone: 1 }); for (let k = 0; k < 6; k++) s.px(x + 2 + (k % 3) * 2, ty - 6 + (k > 2 ? 2 : 0), { c: IR[0], h: 11 }); s.vline(x + 9, ty - 12, 4, { c: M.metalPale[3], h: 11 }); x += 13; }
      else if (q === 2) { s.oval(x, ty - 4, 8, 4, { c: PAL.rubber[1], h: 11, g: 0.3 }, true).px(x + 8, ty - 1, { c: M.metalPale[3], h: 11 }); x += 10; }
      else { s.rect(x, ty - 6, 6, 6, { c: M.paper[3], h: 11, g: GLOSS.matte }).rect(x + 1, ty - 5, 2, 4, { c: M.paintYellow[2], h: 11 }).rect(x + 3, ty - 5, 2, 4, { c: M.paintRed[2], h: 11 }); x += 8; }
    } else if (goods === 'clothes') {
      const n = rnd.int(2, 5);
      for (let k = 0; k < n; k++) { const G2 = rnd.pick([M.cloth, M.canvasBlue, M.canvasRed, M.canvasCream, M.paintBlack, M.canvasGreen]); s.rect(x, ty - 3 - k * 3, 13, 3, { c: G2[2], h: 11, g: GLOSS.cloth }).hline(x, ty - 3 - k * 3, 13, G2[3]).px(x + 12, ty - 2 - k * 3, { c: G2[1], h: 11 }); }
      x += 15;
    } else {
      const q = rnd.int(0, 2);
      if (q === 0) { revolve(s, x + 3.5, ty - 9, ty - 1, 3.5, 2, 10, rnd.pick([M.paintOrange, M.paintGreen, M.rustDark, M.paintYellow]), { g: GLOSS.glass }); s.rect(x + 1, ty - 11, 6, 2, { c: M.metalPale[2], h: 12, g: GLOSS.metal }); x += 9; }
      else if (q === 1) { s.poly([x, ty - 4, x + 9, ty - 4, x + 7, ty - 1, x + 2, ty - 1], { c: M.paintWhite[2], h: 11, g: GLOSS.tile }).hline(x, ty - 4, 10, M.paintBlue[2]).hline(x + 2, ty - 5, 6, { c: rnd.pick([M.paintOrange[3], M.paintGreen[2], M.paintRed[2]]), h: 11 }); x += 12; }
      else { s.rect(x, ty - 12, 3, 12, { c: M.paintGreen[1], h: 11, g: GLOSS.glass }).px(x + 1, ty - 13, { c: M.metalPale[3], h: 11 }).rect(x, ty - 7, 3, 3, { c: M.paper[3], h: 11 }); x += 5; }
    }
  }
  // price card
  s.rect(w - 29, ty - 17, 23, 15, { c: M.paper[3], h: 12, g: GLOSS.matte }).hline(w - 29, ty - 17, 23, M.paper[4]).rect(w - 19, ty - 2, 3, 2, { c: M.paper[1], h: 11 });
  s.text(rnd.pick([toGlyphs('TODO'), toGlyphs('HOY'), toGlyphs('TODO'), '3X']), w - 17, ty - 15, { font: FONT_TINY, mat: { c: IR[0], atop: true }, align: 'center' });
  s.text(rnd.pick(['¥500', '¥200', '¥1000', '¥100']), w - 17, ty - 8, { font: FONT_TINY, mat: { c: M.paintRed[2], atop: true }, align: 'center' });
  // clamp lamp
  const key = rnd.pick(['warm', 'cool', 'warm']);
  s.rect(4, ty - 3, 3, 4, { c: IR[2], h: 11, g: GLOSS.iron });
  s.polyline([5, ty - 3, 5, 10, 9, 4, 15, 3], { c: IR[2], h: 4, g: GLOSS.iron });
  s.poly([13, 2, 19, 0, 22, 6, 16, 8], { c: M.metal[2], h: 5, g: GLOSS.metal });
  s.rect(17, 7, 4, 2, { c: PAL.paper[4], e: GLOWS[key][3], h: 5, g: GLOSS.glass });
  b.light(19.5, 9, { type: 'spot', dir: [0.35, -1, 0], angle: 0.9, color: LIGHT[key], intensity: 1.0, radius: 80, dz: -12, tag: 'festoon' });
  return b.done();
}

/**
 * A pavement menu board: an A-frame chalkboard, or a lit totem of dish pictures with prices.
 * Anchor bottom-centre. Light (totem only): tag 'sign'.
 * @param {number} seed @param {{kind?: 'aframe'|'totem', name?: string}} [o] @returns {Object} Piece
 */
export function makeMenuBoard(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(['aframe', 'totem']);
  if (kind === 'aframe') {
    const b = new Slab(o.name || 'pizarra', 24, 38, { ax: 'center' });
    const s = b.s;
    const W = M.wood;
    s.line(4, 2, 1, 37, { c: W[1], h: 2, g: GLOSS.wood }, 2).line(19, 2, 22, 37, { c: W[1], h: 2, g: GLOSS.wood }, 2);
    s.rect(3, 1, 18, 28, { c: W[2], h: 5, g: GLOSS.wood }).hline(3, 1, 18, W[4]).hline(3, 28, 18, W[0]);
    s.rect(5, 3, 14, 24, { c: rnd.pick([M.paintBlack[1], M.paintGreen[0]]), h: 4, g: GLOSS.matte });
    s.text(toGlyphs('MENU'), 12, 5, { font: FONT_TINY, mat: M.canvasCream[4], align: 'center' });
    for (let y = 13; y < 25; y += 3) { s.hline(6, y, rnd.int(5, 8), M.canvasCream[2]); s.hline(16, y, 2, rnd.pick([M.paintYellow[3], M.canvasRed[3]])); }
    s.px(7, 25, M.canvasRed[3]).px(9, 25, M.paintYellow[3]);
    return b.done();
  }
  const b = new Slab(o.name || 'menu-luminoso', 26, 58, { ax: 'center', casts: true });
  const s = b.s;
  const key = rnd.pick(['warm', 'white', 'amber']);
  const G = GLOWS[key];
  s.rect(2, 1, 22, 50, { c: M.metal[1], h: 8, g: GLOSS.metal });
  s.rect(3, 2, 20, 48, glow(G[1], 0.6, 7));
  s.text(toGlyphs('MENU'), 13, 4, { font: FONT_TINY, mat: { c: IR[0], e: dim(G[0], 0.2) }, align: 'center' });
  for (let k = 0; k < 3; k++) {
    const y = 11 + k * 13;
    const c = rnd.pick([PAL.neonAmber[1], PAL.neonRed[1], PAL.neonGreen[1], PAL.neonAmber[2]]);
    s.rect(5, y, 16, 8, { c: mixDark(c), e: dim(c, 0.6), h: 7, g: GLOSS.glass });
    s.oval(8, y + 2, 10, 5, { c: PAL.paper[3], e: dim(PAL.neonWhite[1], 0.7), h: 7, g: GLOSS.glass }).hline(10, y + 3, 6, { c: mixDark(c), e: dim(c, 0.9), h: 7 });
    s.hline(5, y + 10, 9, { c: IR[0], e: dim(G[0], 0.2), h: 7 }).hline(17, y + 10, 4, { c: M.paintRed[1], e: dim(PAL.neonRed[1], 0.5), h: 7 });
  }
  s.rect(10, 51, 6, 4, { c: M.metal[1], h: 6, g: GLOSS.metal }).rect(3, 55, 20, 3, { c: M.metal[2], h: 9, g: GLOSS.metal }).hline(3, 55, 20, M.metal[4]);
  edges(s);
  b.light(13, 26, { type: 'tube', x2: 13, y2: 44, color: LIGHT[key], intensity: 0.7, radius: 56, dz: -12, tag: 'sign' });
  return b.done();
}

/**
 * Butane bottles standing together, chained, one with its regulator and hose. Anchor bottom-centre.
 * @param {number} seed @param {{n?: number, name?: string}} [o]  n: 1 .. 5 (default 2 .. 4) @returns {Object} Piece
 */
export function makeGasBottles(seed, o = {}) {
  const rnd = new Rng(seed);
  const n = Math.max(1, Math.min(5, o.n || rnd.int(2, 4)));
  const w = n * 10 + 6;
  const b = new Slab(o.name || 'bombonas', w, 22, { ax: 'center', casts: true });
  const s = b.s;
  for (let i = 0; i < n; i++) gasBottle(s, 7 + i * 10, 22, i & 1 ? 3 : 0);
  if (n > 1) for (let x = 3; x < w - 3; x += 2) s.px(x, 13 + ((x >> 1) & 1), { c: M.metalPale[2], h: 7, g: GLOSS.metal });
  s.bezier(8, 4, 2, 6, 1, 21, { c: PAL.rubber[1], h: 5, g: 0.3 });
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// One entry point
// ---------------------------------------------------------------------------------------------------------

const PROPS = {
  lampCobra: (seed, o) => makeLampPost(seed, { ...o, style: 'cobra' }),
  lampTwin: (seed, o) => makeLampPost(seed, { ...o, style: 'twin' }),
  trafficLight: makeTrafficLight,
  bollard: makeBollard,
  bin: makeBin,
  rubbish: makeRubbishPile,
  debris: makeDebris,
  crates: makeCrates,
  pallet: makePallet,
  bench: makeBench,
  busShelter: makeBusShelter,
  vending: makeVendingMachine,
  kiosk: makeKiosk,
  hydrant: makeHydrant,
  plant: makePottedPlant,
  tree: makeStreetTree,
  stall: makeFoodStall,
  stools: makeStoolSet,
  table: makeMarketTable,
  menu: makeMenuBoard,
  gas: makeGasBottles,
};

/** Names accepted by makeProp. */
export const PROP_KINDS = Object.keys(PROPS);

/**
 * Any prop by name (see PROP_KINDS); `o` goes to the generator.
 * @param {string} kind @param {number} seed @param {Object} [o] @returns {Object} Piece
 */
export function makeProp(kind, seed, o = {}) {
  const fn = PROPS[kind];
  if (!fn) throw new Error(`city: unknown prop "${kind}"`);
  return fn(seed, o);
}
