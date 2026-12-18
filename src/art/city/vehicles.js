// AZAHAR - city kit, vehicles parked along the kerb: a small car (hatchback / saloon, also as a taxi), a panel
// van with an invented livery, a scooter (also as a delivery scooter with a lit top box) and a bicycle.
//
// Side views. Every vehicle is painted facing RIGHT and mirrored for `side: 'left'` (lettering is painted after
// the flip, so it always reads). Anchor = bottom-centre, on the road. The near flank is one slab with levels
// 0 .. 12; the body of a car / van continues behind it as `backing` slabs (props.js), so the flat-layer stack
// reads as a solid volume in parallax: car = 5 backing slabs (about 72 world px wide), van = 6, scooter = 1.
// Lamps are lights with tag 'vehicle': `lights: 'on'` = dipped headlamp (volumetric spot) + tail lamp,
// 'parked' = tail and side lamps only, 'off' = none. People scale: 74 px = 1.75 m, so 1 m = 42 px.

import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, FONT_SMALL, FONT_BOLD } from '../font.js';
import { lifeText } from '../../life/texts.js';
import { M, LIGHT, GLOWS, Rng, Slab, glow, dim, led, plate, revolveH } from './core.js';
import { graffiti, sticker, rustRun } from './fixtures.js';
import { backing, facing } from './props.js';

const IR = PAL.iron;
const TY = PAL.rubber;

const flipOf = (o, rnd) => (o.side ? o.side === 'left' : rnd.chance(0.5));
const lampsOf = (o, rnd) => o.lights || rnd.pick(['off', 'off', 'parked', 'parked', 'on']);

/** Lamp lens material: colour 'Red' | 'Amber', lit or not. */
const lens = (c, on, level) => (on
  ? { c: PAL['neon' + c][1], e: PAL['neon' + c][2], h: level, g: GLOSS.glass }
  : { c: PAL['neon' + c + 'Off'][1], h: level, g: GLOSS.glass });
const clear = (on, key, level) => (on
  ? { c: PAL.paper[4], e: GLOWS[key][3], h: level, g: GLOSS.glass }
  : { c: M.metalPale[3], h: level, g: GLOSS.glass });

/** A road wheel: tyre, rim, spokes, hub. R: ramp of the rim. */
function wheel(s, cx, cy, r, level, R, spokes = 5, rnd = null) {
  s.circle(cx, cy, r, { c: TY[1], h: level, g: 0.3 });
  s.circle(cx, cy, r, { c: TY[0], atop: true }, true);
  s.arc(cx, cy, r - 1, r - 1, 195, 290, { c: TY[2], atop: true });
  const rr = r - Math.max(3, Math.round(r * 0.34));
  s.circle(cx, cy, rr, { c: R[2], h: level + 1, g: GLOSS.metal });
  s.circle(cx, cy, rr, { c: R[0], atop: true }, true);
  const a0 = rnd ? rnd.range(0, Math.PI) : 0.3;
  for (let k = 0; k < spokes; k++) {
    const a = a0 + (k / spokes) * Math.PI * 2;
    s.line(cx, cy, Math.round(cx + Math.cos(a) * (rr - 1)), Math.round(cy + Math.sin(a) * (rr - 1)), { c: R[0], atop: true });
  }
  s.arc(cx, cy, rr - 1, rr - 1, 200, 280, { c: R[4], atop: true });
  s.circle(cx, cy, Math.max(1, Math.round(r * 0.18)), { c: R[3], h: level + 2, g: GLOSS.metal });
  s.px(cx, cy, { c: R[1], atop: true });
}

/** The dark wheel housing cut into a painted body (only where the body already is). */
function arch(s, cx, cy, r, yMax, level) {
  const m = { c: IR[0], h: level, g: 0.1 };
  s.fill(cx - r - 1, cy - r - 1, 2 * r + 3, yMax - (cy - r - 1) + 1, (x, y) => ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r && s.opaque(x, y) ? m : null));
}

/** Glass with its black rubber trim, two streaks of reflection. pts: flat polygon. */
function glazing(s, pts, level) {
  s.poly(pts, { c: PAL.glass[0], h: level, g: GLOSS.glass });
  let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
  for (let i = 0; i < pts.length; i += 2) { x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]); y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]); }
  const hgt = y1 - y0;
  for (const fx of [0.3, 0.42]) {
    const xa = Math.round(x0 + (x1 - x0) * fx);
    for (let k = 1; k < hgt; k++) {
      const x = xa + Math.round((hgt - k) * 0.6);
      const y = y0 + k;
      if (s.heightAt(x, y) === level && s.opaque(x, y)) s.px(x, y, { c: PAL.glass[fx < 0.4 ? 2 : 1], atop: true });
    }
  }
  s.poly(pts, { c: IR[0], h: level + 1, g: 0.2 }, true);
}

// ---------------------------------------------------------------------------------------------------------
// Car
// ---------------------------------------------------------------------------------------------------------

/** Car bodies. */
export const CAR_BODIES = ['hatch', 'saloon'];

/**
 * A small city car seen from the side, 156 x 62 (3.7 m long, 1.45 m tall). Anchor bottom-centre.
 * Lights (tag 'vehicle'): tail lamp (red point), headlamp (volumetric spot along the road) when 'on', side
 * lamp when 'parked'; the taxi sign (tag 'sign').
 * @param {number} seed
 * @param {{body?: 'hatch'|'saloon', roof?: 'none'|'taxi'|'rack', side?: 'left'|'right',
 *          lights?: 'off'|'parked'|'on', depth?: number, name?: string}} [o]
 *        side: the way it faces; depth: backing slabs (default 5)
 * @returns {Object} Piece
 */
export function makeCar(seed, o = {}) {
  const rnd = new Rng(seed);
  const body = o.body || rnd.pick(CAR_BODIES);
  const roof = o.roof || rnd.pick(['none', 'none', 'none', 'taxi', 'rack']);
  const lamps = lampsOf(o, rnd);
  const lit = lamps !== 'off';
  const R = roof === 'taxi' ? rnd.pick([M.paintWhite, M.paintYellow, M.paintBlack]) : rnd.pick([M.paintRed, M.paintBlue, M.paintTeal, M.paintBlack, M.paintWhite, M.paintCream, M.metal, M.paintGreen]);
  const W = rnd.pick([M.metal, M.metalPale, M.paintBlack]);
  const w = 156;
  const h = 62;
  const hatch = body === 'hatch';
  const { b, X } = facing(o.name || (roof === 'taxi' ? 'taxi' : 'coche-' + body), w, h, flipOf(o, rnd), { ax: 78, casts: true }, (t) => {
    const s = t.s;
    s.rect(14, 50, 128, 3, { c: IR[0], h: 5, g: 0.1 });
    s.rect(4, 51, 6, 2, { c: M.metal[1], h: 6, g: GLOSS.metal });
    const rear = hatch ? [6, 50, 4, 40, 6, 30, 20, 11, 28, 9] : [6, 50, 3, 42, 4, 31, 24, 29, 40, 11, 47, 9];
    s.poly([...rear, 100, 9, 108, 11, 124, 29, 146, 32, 152, 37, 153, 46, 150, 50], { c: R[2], h: 8, g: 0.7 });
    // tones of the flank: lit shoulder, crease, dark sill
    s.fill(0, 44, w, 7, (x, y) => (s.opaque(x, y) && s.heightAt(x, y) === 8 ? { c: R[1], atop: true } : null));
    s.hline(7, 30, 117, { c: R[3], atop: true }).hline(5, 37, 147, { c: R[3], atop: true }).hline(5, 38, 147, { c: R[1], atop: true });
    s.line(hatch ? 28 : 47, 9, 100, 9, { c: R[4], atop: true }).line(124, 29, 146, 32, { c: R[4], atop: true });
    if (!hatch) s.hline(5, 29, 19, { c: R[4], atop: true });
    // glass
    if (hatch) glazing(s, [25, 27, 31, 13, 44, 13, 44, 27], 6); else glazing(s, [43, 27, 51, 13, 72, 13, 72, 27], 6);
    if (hatch) glazing(s, [48, 13, 72, 13, 72, 27, 48, 27], 6);
    glazing(s, [76, 13, 100, 13, 112, 27, 76, 27], 6);
    for (const x of [58, 86]) s.roundRect(x, 15, 6, 9, 2, { c: IR[1], atop: true });
    s.arc(101, 25, 4, 5, 170, 300, { c: IR[2], atop: true });
    if (lit) s.px(104, 25, { c: PAL.neonCyanOff[1], e: PAL.neonCyan[1], h: 6 }).px(102, 26, { c: PAL.neonAmberOff[1], e: PAL.neonAmber[1], h: 6 });
    // seams, handles, filler cap, mirror
    for (const x of hatch ? [46, 74] : [74]) s.vline(x, 12, 37, { sh: -0.7, atop: true });
    s.line(113, 28, 114, 48, { sh: -0.7, atop: true }).line(124, 30, 125, 36, { sh: -0.5, atop: true });
    for (const x of hatch ? [50, 78] : [78, 52]) s.rect(x, 32, 6, 2, { c: M.metalPale[3], h: 9, g: GLOSS.metal }).hline(x, 33, 6, M.metalPale[1]);
    s.circle(18, 35, 2, { sh: -0.6, atop: true }, true);
    s.rect(113, 24, 5, 4, { c: R[1], h: 12, g: 0.7 }).hline(113, 24, 5, R[3]);
    // bumpers and lamps
    s.roundRect(2, 42, 8, 7, 2, { c: IR[1], h: 9, g: GLOSS.plastic }).hline(3, 42, 6, IR[3]);
    s.roundRect(146, 42, 9, 7, 2, { c: IR[1], h: 9, g: GLOSS.plastic }).hline(147, 42, 7, IR[3]);
    s.rect(hatch ? 5 : 3, 31, 3, 8, lens('Red', lit, 9)).rect(hatch ? 5 : 3, 39, 3, 2, lens('Amber', false, 9));
    s.poly([146, 33, 152, 37, 152, 40, 146, 39], clear(lamps === 'on', 'white', 9));
    s.rect(143, 40, 3, 2, lens('Amber', lamps === 'parked', 9));
    // wheels
    for (const x of [32, 124]) { arch(s, x, 49, 14, 50, 5); wheel(s, x, 49, 12, 8, W, 5, rnd); }
    // roof load
    if (roof === 'rack') {
      for (const x of [44, 64, 84]) s.rect(x, 6, 2, 3, { c: IR[2], h: 7, g: GLOSS.iron });
      s.rect(40, 5, 52, 1, { c: IR[3], h: 7, g: GLOSS.iron });
      plate(s, 46, 0, 26, 5, M.woodPale, 7, { g: GLOSS.matte });
      revolveH(s, 60, 96, 3, 1.5, 2, 6, M.metalPale, { g: GLOSS.metal });
    }
    if (roof === 'taxi') s.rect(60, 3, 22, 6, { c: IR[1], h: 8, g: GLOSS.plastic }).rect(61, 4, 20, 4, glow(GLOWS.amber[1], lit ? 0.85 : 0.1, 8));
    // dirt of the road, a dent, a sticker
    s.noise(5, 40, 148, 10, [null, null, null, { sh: -0.45, atop: true }, { sh: -0.8, atop: true }], { scale: 9, seed: rnd.int(1, 9999) });
    if (rnd.chance(0.5)) rustRun(s, rnd.pick([20, 44, 110, 138]), 40, rnd.int(3, 6), rnd.int(1, 9999), 1);
    if (rnd.chance(0.4)) sticker(s, hatch ? 34 : 54, 20, rnd.fork('s'));
    // lights
    if (lit) t.light(4, 35, { color: LIGHT.red, intensity: lamps === 'on' ? 0.8 : 0.5, radius: lamps === 'on' ? 50 : 36, dz: -6, tag: 'vehicle' });
    if (lamps === 'on') t.light(153, 37, { type: 'spot', dir: [1, -0.14, 0], angle: 0.5, color: LIGHT.white, intensity: 1.2, radius: 170, volumetric: 0.35, dz: -6, tag: 'vehicle' });
    if (lamps === 'parked') t.light(146, 41, { color: LIGHT.amber, intensity: 0.4, radius: 30, dz: -6, tag: 'vehicle' });
    if (roof === 'taxi' && lit) t.light(71, 5, { color: LIGHT.amber, intensity: 0.6, radius: 44, dz: -8, tag: 'sign' });
  });
  if (roof === 'taxi') {
    b.s.text(lifeText('taxi'), X(71), 4, { font: FONT_TINY, mat: lit ? { c: IR[0], e: dim(GLOWS.amber[0], 0.25), h: 8 } : { c: IR[0], e: 0, h: 8 }, align: 'center' });
    led(b.s, X(107), 22, lit ? 'green' : 'red', 7);
  }
  backing(b, o.depth === undefined ? 5 : o.depth);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Van
// ---------------------------------------------------------------------------------------------------------

/** Van liveries (invented firms); the last one is a plain van that collects graffiti. The words are in
 *  src/life/texts.js (Spanish / Japanese and glyphs): ice, a removals firm, fish, night bread, a locksmith. */
const VAN_NAMES = lifeText('vanNames'), VAN_SUBS = lifeText('vanSubs');
export const VAN_LIVERIES = [
  { name: VAN_NAMES[0], sub: VAN_SUBS[0], body: 'paintWhite', band: 'paintBlue', icon: 'flake' },
  { name: VAN_NAMES[1], sub: VAN_SUBS[1], body: 'paintCream', band: 'paintRed', icon: 'moon' },
  { name: VAN_NAMES[2], sub: VAN_SUBS[2], body: 'metalPale', band: 'paintTeal', icon: 'fish' },
  { name: VAN_NAMES[3], sub: VAN_SUBS[3], body: 'paintYellow', band: 'paintBlack', icon: 'loaf' },
  { name: VAN_NAMES[4], sub: VAN_SUBS[4], body: 'paintBlack', band: 'paintYellow', icon: 'key' },
  { name: null, body: 'metal', band: 'paintBlack', icon: null },
];

/** The round emblem of a livery, centred on (cx, cy), radius 7. */
function emblem(s, cx, cy, kind, B, F) {
  const bg = { c: B[2], atop: true };
  const fg = { c: F[3], atop: true };
  s.circle(cx, cy, 7, bg).circle(cx, cy, 7, { c: B[0], atop: true }, true);
  if (kind === 'flake') {
    s.hline(cx - 4, cy, 9, fg).vline(cx, cy - 4, 9, fg).line(cx - 3, cy - 3, cx + 3, cy + 3, fg).line(cx - 3, cy + 3, cx + 3, cy - 3, fg);
  } else if (kind === 'moon') {
    s.circle(cx, cy, 4, fg).circle(cx + 2, cy - 1, 3, bg);
  } else if (kind === 'fish') {
    s.oval(cx - 4, cy - 2, 7, 5, fg).tri(cx + 2, cy, cx + 5, cy - 3, cx + 5, cy + 3, fg).px(cx - 2, cy - 1, bg);
  } else if (kind === 'loaf') {
    s.roundRect(cx - 4, cy - 2, 9, 5, 2, fg);
    for (const d of [-2, 0, 2]) s.px(cx + d, cy - 1, bg);
  } else {
    s.circle(cx - 2, cy, 2, fg).px(cx - 2, cy, bg).hline(cx, cy, 5, fg).px(cx + 3, cy + 1, fg).px(cx + 4, cy + 1, fg);
  }
}

/**
 * A panel van seen from the side, 204 x 92 (4.8 m long, 2.1 m tall): cargo box with a sliding door, cab,
 * big mirror, optional roof rack with a ladder, an invented livery or a plain flank with graffiti.
 * Anchor bottom-centre. Lights (tag 'vehicle') as for the car.
 * @param {number} seed
 * @param {{livery?: number, rack?: boolean, side?: 'left'|'right', lights?: 'off'|'parked'|'on', depth?: number, name?: string}} [o]
 *        livery: index into VAN_LIVERIES; depth: backing slabs (default 6)
 * @returns {Object} Piece
 */
export function makeVan(seed, o = {}) {
  const rnd = new Rng(seed);
  const def = VAN_LIVERIES[o.livery === undefined ? rnd.int(0, VAN_LIVERIES.length - 1) : o.livery % VAN_LIVERIES.length];
  const rack = o.rack === undefined ? rnd.chance(0.45) : o.rack;
  const lamps = lampsOf(o, rnd);
  const lit = lamps !== 'off';
  const R = M[def.body];
  const B = M[def.band];
  const w = 204;
  const h = 92;
  const { b, X } = facing(o.name || 'furgoneta', w, h, flipOf(o, rnd), { ax: 102, casts: true }, (t) => {
    const s = t.s;
    s.rect(16, 72, 172, 3, { c: IR[0], h: 5, g: 0.1 });
    s.rect(5, 73, 8, 2, { c: M.metal[1], h: 6, g: GLOSS.metal });
    s.poly([4, 72, 4, 12, 8, 8, 150, 8, 158, 10, 178, 36, 196, 41, 200, 48, 200, 68, 197, 72], { c: R[2], h: 8, g: 0.6 });
    s.fill(0, 62, w, 11, (x, y) => (s.opaque(x, y) && s.heightAt(x, y) === 8 ? { c: R[1], atop: true } : null));
    s.hline(8, 8, 143, { c: R[4], atop: true }).line(178, 36, 196, 41, { c: R[4], atop: true }).vline(4, 12, 60, { c: R[1], atop: true });
    // pressed ribs of the cargo box
    for (const y of [26, 56]) s.hline(8, y, 138, { sh: -0.5, atop: true }).hline(8, y + 1, 138, { sh: 0.5, atop: true });
    // livery band
    if (def.name) s.rect(5, 44, 143, 9, { c: B[2], atop: true }).hline(5, 44, 143, { c: B[3], atop: true }).hline(5, 52, 143, { c: B[1], atop: true });
    else if (rnd.chance(0.8)) graffiti(s, rnd.int(14, 50), rnd.int(18, 30), rnd.int(50, 80), 28, rnd.fork('g'));
    // doors: rear, sliding, cab
    for (const x of [10, 98, 146, 150]) s.vline(x, 10, 61, { sh: -0.7, atop: true });
    s.hline(54, 40, 44, { c: IR[1], h: 9, g: GLOSS.iron }).rect(92, 38, 5, 5, { c: IR[2], h: 9, g: GLOSS.iron });
    for (const y of [18, 58]) s.rect(4, y, 4, 5, { c: IR[2], h: 9, g: GLOSS.iron });
    s.rect(102, 58, 6, 2, { c: IR[1], h: 9, g: GLOSS.iron }).rect(154, 42, 6, 2, { c: IR[1], h: 9, g: GLOSS.iron });
    s.line(182, 38, 183, 70, { sh: -0.7, atop: true });
    // cab glass, windscreen pillar
    glazing(s, [152, 15, 157, 15, 173, 36, 152, 36], 6);
    s.roundRect(156, 22, 6, 10, 2, { c: IR[1], atop: true });
    s.line(158, 10, 178, 36, { c: IR[0], h: 9, g: 0.2 }, 2);
    if (lit) s.px(168, 34, { c: PAL.neonCyanOff[1], e: PAL.neonCyan[1], h: 6 });
    // mirror on its arm
    s.rect(172, 33, 6, 2, { c: IR[1], h: 10, g: GLOSS.iron });
    s.roundRect(175, 27, 5, 11, 1, { c: IR[1], h: 12, g: GLOSS.plastic }).vline(175, 28, 9, IR[3]);
    // bumpers, lamps, filler cap, side marker
    s.roundRect(2, 63, 8, 8, 2, { c: IR[1], h: 9, g: GLOSS.plastic }).hline(3, 63, 6, IR[3]);
    s.roundRect(193, 61, 10, 10, 2, { c: IR[1], h: 9, g: GLOSS.plastic }).hline(194, 61, 8, IR[3]);
    s.rect(4, 34, 3, 9, lens('Red', lit, 9)).rect(4, 43, 3, 3, lens('Amber', false, 9));
    s.poly([193, 44, 199, 48, 199, 53, 193, 52], clear(lamps === 'on', 'warm', 9));
    s.rect(190, 53, 3, 2, lens('Amber', lamps === 'parked', 9));
    s.circle(24, 58, 2, { sh: -0.6, atop: true }, true);
    s.rect(120, 58, 3, 2, lens('Amber', lit, 9));
    // wheels
    const W = rnd.pick([M.metal, M.paintBlack, M.metalPale]);
    for (const x of [42, 162]) { arch(s, x, 78, 16, 72, 5); wheel(s, x, 78, 13, 8, W, 6, rnd); }
    // roof rack: rails, a ladder, a tube
    if (rack) {
      for (let x = 22; x < 140; x += 28) s.rect(x, 4, 2, 4, { c: IR[2], h: 7, g: GLOSS.iron });
      s.rect(18, 3, 126, 1, { c: IR[3], h: 7, g: GLOSS.iron });
      s.rect(30, 0, 86, 1, { c: M.metalPale[3], h: 7, g: GLOSS.metal }).rect(30, 2, 86, 1, { c: M.metalPale[1], h: 7, g: GLOSS.metal });
      for (let x = 34; x < 114; x += 8) s.px(x, 1, { c: M.metalPale[2], h: 7 });
      revolveH(s, 96, 140, 1.5, 1.5, 2, 6, rnd.pick([M.copper, M.metal, M.paintOrange]), { g: GLOSS.metal });
    }
    // road dirt, rust at the arches, something pasted on the back doors
    s.noise(4, 54, 196, 18, [null, null, null, { sh: -0.45, atop: true }, { sh: -0.8, atop: true }], { scale: 11, seed: rnd.int(1, 9999) });
    rustRun(s, rnd.pick([26, 58, 146, 178]), 62, rnd.int(4, 8), rnd.int(1, 9999), 2);
    if (rnd.chance(0.5)) rustRun(s, rnd.int(20, 130), 9, rnd.int(5, 12), rnd.int(1, 9999), 1);
    if (rnd.chance(0.6)) sticker(s, 12, rnd.int(14, 22), rnd.fork('s'));
    // lights
    if (lit) t.light(4, 38, { color: LIGHT.red, intensity: lamps === 'on' ? 0.8 : 0.5, radius: lamps === 'on' ? 54 : 38, dz: -6, tag: 'vehicle' });
    if (lamps === 'on') t.light(200, 49, { type: 'spot', dir: [1, -0.16, 0], angle: 0.5, color: LIGHT.warm, intensity: 1.2, radius: 180, volumetric: 0.35, dz: -6, tag: 'vehicle' });
    if (lamps === 'parked') t.light(191, 54, { color: LIGHT.amber, intensity: 0.4, radius: 30, dz: -6, tag: 'vehicle' });
  });
  if (def.name) {
    const s = b.s;
    const F = def.body === 'paintBlack' ? M.paintYellow : B;
    const font = s.measure(def.name, FONT_BOLD).w <= 104 ? FONT_BOLD : FONT_SMALL;
    const cx = X(88);
    s.text(def.name, cx, font === FONT_BOLD ? 29 : 30, { font, mat: { c: F[def.body === 'paintBlack' ? 3 : 1], atop: true }, align: 'center' });
    emblem(s, X(23), 34, def.icon, B, def.band === 'paintBlack' ? M.paintYellow : M.paintWhite);
    s.text(def.sub, cx, 46, { font: FONT_TINY, mat: { c: (def.band === 'paintYellow' ? M.paintBlack : M.paintWhite)[def.band === 'paintYellow' ? 1 : 4], atop: true }, align: 'center' });
    s.text(`T ${rnd.int(600, 699)} ${rnd.int(10, 99)} ${rnd.int(10, 99)}`, cx, 15, { font: FONT_TINY, mat: { c: F[def.body === 'paintBlack' ? 2 : 1], atop: true }, align: 'center' });
  }
  backing(b, o.depth === undefined ? 6 : o.depth);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Scooter
// ---------------------------------------------------------------------------------------------------------

const BOX_WORDS = lifeText('boxWords');      // (src/life/texts.js)

/**
 * A step-through scooter on its stand, 80 x 54. `delivery` bolts a courier box with a lit strip on the rack.
 * Anchor bottom-centre. Lights (tag 'vehicle'): tail lamp, headlamp when 'on'; the box strip (tag 'sign').
 * @param {number} seed
 * @param {{delivery?: boolean, side?: 'left'|'right', lights?: 'off'|'parked'|'on', name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeScooter(seed, o = {}) {
  const rnd = new Rng(seed);
  const delivery = o.delivery === undefined ? rnd.chance(0.5) : o.delivery;
  const lamps = lampsOf(o, rnd);
  const lit = lamps !== 'off';
  const R = rnd.pick([M.paintRed, M.paintTeal, M.paintCream, M.paintBlack, M.paintBlue, M.paintYellow, M.paintGreen]);
  const BX = rnd.pick([M.paintRed, M.paintGreen, M.paintOrange, M.paintBlue, M.paintYellow]);
  const key = rnd.pick(['green', 'amber', 'cyan', 'magenta', 'white']);
  const word = rnd.pick(BOX_WORDS);
  const w = 80;
  const h = 54;
  const { b, X } = facing(o.name || (delivery ? 'moto-reparto' : 'moto'), w, h, flipOf(o, rnd), { ax: 40, casts: true }, (t) => {
    const s = t.s;
    // wheels (centre plane), engine, stand
    wheel(s, 14, 45, 8, 3, M.metal, 3, rnd);
    wheel(s, 66, 45, 8, 3, M.metal, 3, rnd);
    s.rect(20, 37, 20, 8, { c: IR[1], h: 6, g: GLOSS.iron }).hline(20, 37, 20, IR[3]).rect(24, 40, 8, 3, { c: IR[2], h: 7, g: GLOSS.iron });
    s.line(21, 36, 15, 44, { c: M.metalPale[2], h: 7, g: GLOSS.metal }).line(38, 44, 34, 53, { c: IR[3], h: 6, g: GLOSS.iron }).hline(32, 53, 5, { c: IR[3], h: 6 });
    // fork and front mudguard
    s.line(61, 18, 66, 45, { c: M.metalPale[1], h: 5, g: GLOSS.metal }, 2);
    s.arc(66, 45, 10, 10, 200, 345, { c: R[2], h: 8, g: 0.7 }, 2);
    s.arc(66, 45, 10, 10, 215, 300, { c: R[4], atop: true });
    // floor, rear cowl, seat
    s.rect(38, 38, 17, 3, { c: R[1], h: 9, g: 0.7 }).hline(38, 38, 17, R[3]).rect(40, 41, 13, 2, { c: IR[0], h: 6 });
    s.poly([5, 32, 9, 25, 37, 25, 43, 37, 32, 40, 9, 38], { c: R[2], h: 9, g: 0.7 });
    s.line(9, 25, 37, 25, { c: R[4], atop: true }).line(9, 38, 32, 40, { c: R[1], atop: true }).line(8, 31, 38, 31, { c: R[3], atop: true });
    for (let x = 14; x < 30; x += 3) s.vline(x, 33, 3, { sh: -0.7, atop: true });
    s.roundRect(11, 20, 32, 6, 3, { c: TY[1], h: 10, g: GLOSS.plastic }).hline(13, 20, 28, TY[2]).vline(27, 21, 5, { c: TY[0], atop: true });
    // leg shield, headset, handlebar, mirror
    s.poly([52, 40, 57, 14, 62, 14, 65, 40], { c: R[2], h: 9, g: 0.7 });
    s.line(52, 40, 57, 14, { c: R[1], atop: true }).line(60, 15, 63, 39, { c: R[3], atop: true });
    s.roundRect(54, 9, 11, 6, 2, { c: R[3], h: 10, g: 0.7 }).hline(55, 9, 9, R[4]);
    s.rect(50, 8, 5, 2, { c: TY[1], h: 11, g: 0.3 }).px(49, 8, { c: M.metalPale[3], h: 11 });
    s.line(56, 9, 53, 3, { c: IR[3], h: 11, g: GLOSS.iron }).roundRect(50, 0, 7, 5, 1, { c: IR[1], h: 12, g: GLOSS.plastic }).rect(51, 1, 5, 3, { c: PAL.glass[2], h: 12, g: GLOSS.glass });
    s.circle(62, 19, 3, clear(lamps === 'on', 'warm', 10)).circle(62, 19, 3, { c: IR[1], atop: true }, true);
    s.rect(60, 28, 3, 2, lens('Amber', lamps === 'parked', 10));
    // tail lamp, plate, exhaust
    s.rect(3, 27, 3, 4, lens('Red', lit, 10));
    s.rect(1, 33, 7, 5, { c: M.paintWhite[3], h: 9, g: GLOSS.paint }).hline(2, 35, 5, { c: IR[0], atop: true });
    revolveH(s, 5, 26, 43.5, 2.5, 2, 9, M.metalPale, { g: GLOSS.metal });
    s.rect(4, 42, 2, 4, { c: IR[0], h: 10 });
    if (!delivery && rnd.chance(0.5)) {
      // a helmet left on the seat
      const HC = rnd.pick([M.paintWhite, M.paintRed, M.paintBlack, M.paintYellow]);
      s.roundRect(14, 12, 11, 9, 4, { c: HC[2], h: 11, g: 0.7 }).hline(16, 12, 6, HC[4]).rect(20, 16, 5, 3, { c: PAL.glass[0], h: 11, g: GLOSS.glass });
    }
    if (delivery) {
      s.rect(6, 21, 20, 2, { c: IR[2], h: 9, g: GLOSS.iron });
      s.rect(1, 2, 26, 19, { c: BX[2], h: 11, g: GLOSS.plastic }).hline(1, 2, 26, BX[4]).hline(1, 20, 26, BX[0]).vline(1, 3, 17, BX[3]).vline(26, 3, 17, BX[1]);
      s.rect(1, 5, 26, 2, { c: BX[1], atop: true });
      s.rect(3, 15, 22, 3, lit ? { c: PAL.paper[3], e: GLOWS[key][2], h: 11, g: GLOSS.glass } : { c: M.metalPale[2], h: 11, g: GLOSS.glass });
      if (lit) t.light(14, 17, { type: 'tube', x2: 24, y2: 17, color: LIGHT[key], intensity: 0.5, radius: 38, dz: -14, tag: 'sign' });
    }
    if (rnd.chance(0.6)) sticker(s, 55, 22, rnd.fork('s'));
    if (lit) t.light(3, 29, { color: LIGHT.red, intensity: 0.5, radius: 30, dz: -10, tag: 'vehicle' });
    if (lamps === 'on') t.light(65, 19, { type: 'spot', dir: [1, -0.2, 0], angle: 0.55, color: LIGHT.warm, intensity: 1.0, radius: 120, volumetric: 0.3, dz: -10, tag: 'vehicle' });
  });
  if (delivery) b.s.text(word, X(14), 8, { font: FONT_TINY, mat: { c: M.paintWhite[4], atop: true }, align: 'center' });
  backing(b, 1, -0.9);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Bicycle
// ---------------------------------------------------------------------------------------------------------

/** Bicycle loads. */
export const BIKE_LOADS = ['none', 'basket', 'box'];

/** A spoked wheel in the centre plane. */
function spoked(s, cx, cy, r, rnd) {
  const tyre = { c: TY[1], h: 3, g: 0.3 };
  s.circle(cx, cy, r, tyre, true).circle(cx, cy, r - 1, { c: TY[2], h: 3, g: 0.3 }, true);
  s.circle(cx, cy, r - 2, { c: M.metalPale[1], h: 3, g: GLOSS.metal }, true);
  const a0 = rnd.range(0, 1);
  for (let k = 0; k < 9; k++) {
    const a = a0 + (k / 9) * Math.PI * 2;
    s.line(cx, cy, Math.round(cx + Math.cos(a) * (r - 3)), Math.round(cy + Math.sin(a) * (r - 3)), { c: k & 1 ? M.metal[1] : M.metal[2], h: 2, g: GLOSS.metal });
  }
  s.circle(cx, cy, 1, { c: M.metalPale[3], h: 4, g: GLOSS.metal });
}

/**
 * A bicycle leaning on its stand, 78 x 48: diamond frame, spoked wheels, mudguards, a cable lock - with an
 * optional front basket or a courier box on the rear rack. Anchor bottom-centre.
 * Light (only with `lamp`): the front lamp (tag 'vehicle').
 * @param {number} seed
 * @param {{load?: 'none'|'basket'|'box', side?: 'left'|'right', lamp?: boolean, name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeBicycle(seed, o = {}) {
  const rnd = new Rng(seed);
  const load = o.load || rnd.pick(BIKE_LOADS);
  const lamp = o.lamp === undefined ? rnd.chance(0.3) : o.lamp;
  const R = rnd.pick([M.paintRed, M.paintTeal, M.paintBlue, M.paintGreen, M.paintYellow, M.paintWhite, M.paintOrange]);
  const BX = rnd.pick([M.paintGreen, M.paintOrange, M.paintBlue, M.paintRed]);
  const w = 78;
  const h = 48;
  const { b } = facing(o.name || (load === 'box' ? 'bici-reparto' : 'bici'), w, h, flipOf(o, rnd), { ax: 39 }, (t) => {
    const s = t.s;
    const fr = (x0, y0, x1, y1, k = 2, thick = 2) => s.line(x0, y0, x1, y1, { c: R[k], h: 5, g: 0.6 }, thick);
    // far pedal, wheels, mudguards
    s.line(36, 34, 32, 28, { c: IR[2], h: 1 }).rect(29, 27, 5, 2, { c: IR[1], h: 1 });
    spoked(s, 14, 34, 13, rnd);
    spoked(s, 63, 34, 13, rnd);
    s.arc(14, 34, 15, 15, 185, 300, { c: R[1], h: 4, g: 0.6 }).arc(63, 34, 15, 15, 230, 330, { c: R[1], h: 4, g: 0.6 });
    // chain
    s.line(36, 37, 14, 36, { c: IR[1], h: 4 }).line(36, 31, 14, 33, { c: IR[1], h: 4 });
    // frame
    fr(36, 34, 14, 34, 1, 1);
    fr(30, 16, 14, 34, 1, 1);
    fr(36, 34, 30, 13);
    fr(36, 34, 54, 17);
    fr(30, 15, 54, 14, 3);
    s.line(55, 10, 57, 19, { c: R[2], h: 6, g: 0.6 }, 2);
    s.line(57, 19, 63, 34, { c: M.metalPale[2], h: 5, g: GLOSS.metal }, 2);
    // saddle, bars, crank
    s.rect(30, 10, 2, 4, { c: M.metalPale[2], h: 5, g: GLOSS.metal }).roundRect(24, 8, 12, 3, 1, { c: TY[1], h: 6, g: 0.3 }).hline(25, 8, 9, TY[2]);
    s.line(55, 10, 58, 6, { c: M.metalPale[2], h: 6, g: GLOSS.metal }).rect(57, 5, 6, 2, { c: M.metalPale[3], h: 6, g: GLOSS.metal }).rect(61, 5, 4, 2, { c: TY[1], h: 7, g: 0.3 });
    s.circle(36, 34, 4, { c: M.metalPale[2], h: 6, g: GLOSS.metal }, true).circle(36, 34, 1, { c: M.metalPale[3], h: 6 });
    s.line(36, 34, 40, 41, { c: M.metalPale[3], h: 7, g: GLOSS.metal }).rect(38, 41, 6, 2, { c: IR[1], h: 7 });
    s.line(30, 36, 27, 47, { c: IR[3], h: 4, g: GLOSS.iron });
    // lock, reflector, lamp
    const LC = rnd.pick([PAL.neonGreen[1], PAL.neonAmber[1], PAL.neonMagenta[1], PAL.neonCyan[1]]);
    s.bezier(24, 22, 16, 30, 26, 32, { c: LC, h: 5, g: GLOSS.plastic }).bezier(24, 22, 30, 28, 26, 32, { c: LC, h: 5, g: GLOSS.plastic });
    s.rect(7, 20, 2, 3, lens('Red', false, 5));
    s.rect(57, 20, 3, 3, clear(lamp, 'white', 6));
    if (lamp) t.light(60, 21, { type: 'spot', dir: [1, -0.25, 0], angle: 0.5, color: LIGHT.white, intensity: 0.7, radius: 80, volumetric: 0.2, dz: -6, tag: 'vehicle' });
    if (load === 'basket') {
      const K = rnd.pick([M.metal, M.woodPale, M.paintBlack]);
      s.fill(59, 9, 15, 10, (x, y) => (((x + y) & 1) === 0 ? { c: K[1], h: 7, g: GLOSS.metal } : null));
      s.frame(58, 8, 17, 12, { c: K[3], h: 8, g: GLOSS.metal }).hline(58, 8, 17, K[4]);
      if (rnd.chance(0.7)) s.rect(61, 4, 5, 6, { c: M.paper[3], h: 6, g: GLOSS.matte }).rect(67, 2, 3, 8, { c: M.paintGreen[1], h: 6, g: GLOSS.glass });
    } else if (load === 'box') {
      s.rect(4, 19, 22, 2, { c: IR[2], h: 6, g: GLOSS.iron }).line(8, 21, 14, 33, { c: IR[2], h: 4 });
      s.rect(2, 1, 24, 18, { c: BX[2], h: 9, g: GLOSS.plastic }).hline(2, 1, 24, BX[4]).hline(2, 18, 24, BX[0]).vline(2, 2, 16, BX[3]).vline(25, 2, 16, BX[1]);
      s.rect(2, 5, 24, 2, { c: BX[1], atop: true }).rect(10, 9, 8, 6, { c: M.paintWhite[3], atop: true }).rect(12, 11, 4, 2, { c: BX[1], atop: true });
    } else {
      s.rect(5, 19, 20, 1, { c: IR[3], h: 5, g: GLOSS.iron }).line(8, 20, 14, 33, { c: IR[2], h: 4 });
    }
  });
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// One entry point
// ---------------------------------------------------------------------------------------------------------

const VEHICLES = { car: makeCar, van: makeVan, scooter: makeScooter, bicycle: makeBicycle };

/** Names accepted by makeVehicle. */
export const VEHICLE_KINDS = Object.keys(VEHICLES);

/**
 * Any vehicle by name (see VEHICLE_KINDS); `o` goes to the generator.
 * @param {string} kind @param {number} seed @param {Object} [o] @returns {Object} Piece
 */
export function makeVehicle(kind, seed, o = {}) {
  const fn = VEHICLES[kind];
  if (!fn) throw new Error(`city: unknown vehicle "${kind}"`);
  return fn(seed, o);
}
