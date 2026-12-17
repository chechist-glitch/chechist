// AZAHAR - city kit, foreground occluders for the layers fg1 (z = -144) and fg2 (z = -240): things between the
// camera and the street, out of focus and dark - a railing, cable bundles with hanging lamps, a pillar with
// pasted posters, foliage, the edge of a canopy, a parked motorbike.
//
// SCALE: every plane has the same pixel density on screen, so foreground art is drawn BIGGER than the street:
// fg1 = 1.6 x, fg2 = 2.667 x (the parallax factor of the layer). Pass `layer: 'fg1' | 'fg2'` (default 'fg1').
// What the frame shows of those layers (layout.js): fg1 rows 36 .. 356 above its ground line, fg2 rows
// 213 .. 533 - so on fg2 only tall or hanging things are seen.
// The art is bold and simple on purpose (the engine blurs these layers): near-black masses in two or three
// tones, a thin lit rim on the top-left, very few details, levels 0 .. 4, tiny emissive accents.
// Lights carry the tag 'fg' so that the scene can leave them out of its budget.

import { PAL, GLOSS } from '../palette.js';
import { FONT_SMALL, FONT_BOLD, FONT_DISPLAY } from '../font.js';
import { M, LIGHT, GLOWS, Rng, Slab, textSize, dim } from './core.js';
import { facing } from './props.js';

const IR = PAL.iron;

/** Parallax factor (= drawing scale) of the foreground layers. */
export const FG_SCALE = { fg1: 1.6, fg2: 2.667 };

const kOf = (o) => (typeof o.scale === 'number' ? o.scale : FG_SCALE[o.layer] || FG_SCALE.fg1);
const Q = (k) => (v) => Math.max(1, Math.round(v * k));

// dark ramps of the foreground: body [0] .. rim light [3]
const DK = [IR[0], IR[0], IR[1], IR[2]];
const dk = (i, h, g = 0.3) => ({ c: DK[i], h, g });

// ---------------------------------------------------------------------------------------------------------
// Railing
// ---------------------------------------------------------------------------------------------------------

/**
 * A section of street railing seen from behind, tileable in X. Anchor bottom-left (stands on the ground line;
 * on fg1 only its upper part is in the frame).
 * @param {number} seed
 * @param {{w?: number, style?: 'bars'|'pipes'|'mesh', layer?: 'fg1'|'fg2', scale?: number, name?: string}} [o]
 *        w: rounded to whole bays (default about 480)
 * @returns {Object} Piece
 */
export function makeFgRailing(seed, o = {}) {
  const rnd = new Rng(seed);
  const k = kOf(o);
  const q = Q(k);
  const style = o.style || rnd.pick(['bars', 'pipes', 'mesh']);
  const bay = q(46);
  const n = Math.max(1, Math.round((o.w || 480) / bay));
  const w = n * bay;
  const h = q(46);
  const b = new Slab(o.name || 'fg-barandilla-' + style, w, h);
  const s = b.s;
  const rail = q(3);
  const post = q(3);
  if (style === 'bars') {
    const step = Math.max(4, Math.round(bay / 6));
    for (let x = step >> 1; x < w; x += step) s.rect(x, rail, Math.max(2, q(1.2)), h - rail, dk(1, 1)).vline(x, rail, h - rail, DK[2]);
    s.rect(0, h - q(8), w, q(2), dk(2, 2)).hline(0, h - q(8), w, DK[3]);
  } else if (style === 'pipes') {
    for (const f of [0.38, 0.7]) s.rect(0, Math.round(h * f), w, q(2), dk(1, 1)).hline(0, Math.round(h * f), w, DK[2]);
  } else {
    const m = dk(1, 1);
    const st = Math.max(3, q(3));
    s.fill(0, rail, w, h - rail, (x, y) => (((x + y) % st === 0 || (x - y + 4096) % st === 0) ? m : null));
    s.rect(0, h - q(4), w, q(2), dk(2, 2));
  }
  for (let i = 0; i < n; i++) {
    const x = i * bay + ((bay - post) >> 1);
    s.rect(x, 0, post, h, dk(2, 3)).vline(x, 0, h, DK[3]).vline(x + post - 1, 0, h, DK[0]);
    s.rect(x - 1, 0, post + 2, q(2), dk(2, 4));
  }
  s.rect(0, 0, w, rail, dk(2, 4, 0.5)).hline(0, 0, w, DK[3]).hline(0, rail - 1, w, DK[0]);
  // what people leave on a railing: padlocks, a knotted bag, a sticker
  for (let j = rnd.int(1, 3); j > 0; j--) {
    const x = rnd.int(q(6), w - q(10));
    const y = style === 'pipes' ? Math.round(h * 0.38) + q(2) : rail;
    const C = rnd.pick([M.brass, M.metal, M.paintRed]);
    s.rect(x, y + q(2), q(4), q(4), { c: C[1], h: 4, g: GLOSS.metal }).hline(x, y + q(2), q(4), C[3]);
    s.rect(x + q(1), y, 1, q(2), dk(3, 4)).rect(x + q(3) - 1, y, 1, q(2), dk(3, 4));
  }
  if (rnd.chance(0.6)) { const x = rnd.int(q(10), w - q(16)); s.poly([x, rail, x + q(7), rail, x + q(9), rail + q(12), x + q(3), rail + q(15), x - q(2), rail + q(9)], { c: M.paintWhite[0], h: 4, g: GLOSS.plastic }); s.line(x + q(1), rail + q(2), x + q(3), rail + q(13), { c: M.paintWhite[1], atop: true }); }
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Cables
// ---------------------------------------------------------------------------------------------------------

/**
 * A bundle of overhead cables sagging across the frame, with shaded lamps (or bare bulbs) hanging from it,
 * cable ties, a junction box. Anchor top-left: hang it from the top of the layer.
 * Lights (tag 'fg'): one per lamp.
 * @param {number} seed
 * @param {{w?: number, lamps?: number, bare?: boolean, color?: string, layer?: 'fg1'|'fg2', scale?: number, name?: string}} [o]
 *        w default 640; lamps: 0 .. 4 (default 1 .. 3); color: key of LIGHT
 * @returns {Object} Piece
 */
export function makeFgCables(seed, o = {}) {
  const rnd = new Rng(seed);
  const k = kOf(o);
  const q = Q(k);
  const w = Math.round(o.w || 640);
  const drop = q(rnd.int(22, 34));
  const cord = q(26);
  const h = drop + cord + q(18);
  const b = new Slab(o.name || 'fg-cables', w, h, { ay: h });
  const s = b.s;
  const n = rnd.int(3, 5);
  const key = o.color || rnd.pick(['warm', 'sodium', 'amber', 'warm']);
  const G = GLOWS[key];
  const yOf = (x, y0, d) => y0 + d * 4 * (x / w) * (1 - x / w);
  let low = { y0: 0, d: 0 };
  for (let i = 0; i < n; i++) {
    const y0 = rnd.int(0, q(8));
    const d = Math.round(drop * rnd.range(0.45, 1));
    const th = i === 0 ? q(1.6) : rnd.pick([1, q(1), q(1.3)]);
    s.sag(-4, y0, w + 4, y0, d, dk(i === 0 ? 2 : 1, i === 0 ? 2 : 1), Math.max(1, th));
    if (y0 + d > low.y0 + low.d) low = { y0, d };
  }
  // ties around the bundle, a junction box with its tail
  for (let x = q(20); x < w - q(10); x += q(rnd.int(40, 70))) s.rect(x, Math.round(yOf(x, low.y0, low.d)) - q(3), q(1.5), q(5), dk(3, 3));
  const jx = Math.round(w * rnd.range(0.2, 0.8));
  const jy = Math.round(yOf(jx, low.y0, low.d));
  s.rect(jx - q(4), jy + 1, q(8), q(6), dk(2, 3)).hline(jx - q(4), jy + 1, q(8), DK[3]);
  s.bezier(jx, jy + q(7), jx - q(6), jy + q(16), jx + q(5), jy + q(14), dk(1, 2));
  // lamps
  const lamps = Math.max(0, Math.min(4, o.lamps === undefined ? rnd.int(1, 3) : o.lamps));
  const bare = o.bare === undefined ? rnd.chance(0.4) : o.bare;
  for (let i = 0; i < lamps; i++) {
    const x = Math.round(((i + 0.5 + rnd.range(-0.25, 0.25)) / lamps) * w);
    const y = Math.round(yOf(x, low.y0, low.d)) + 1;
    const len = q(rnd.int(8, 24));
    s.rect(x, y, Math.max(1, q(0.8)), len, dk(1, 2));
    const by = y + len;
    if (bare) {
      s.rect(x - q(1), by, q(3), q(2), { c: M.brass[1], h: 3, g: GLOSS.metal });
      s.roundRect(x - q(2), by + q(2), q(5), q(6), q(2), { c: PAL.paper[4], e: G[3], h: 3, g: GLOSS.glass });
    } else {
      s.rect(x - q(1), by, q(3), q(2), dk(2, 3));
      s.poly([x - q(1), by + q(2), x + q(2), by + q(2), x + q(7), by + q(8), x - q(6), by + q(8)], dk(2, 4, 0.5));
      s.line(x - q(1), by + q(2), x - q(6), by + q(8), { c: DK[3], atop: true });
      s.rect(x - q(3), by + q(8), q(7), q(2), { c: PAL.paper[4], e: G[3], h: 3, g: GLOSS.glass });
    }
    b.light(x + 0.5, by + q(9), { type: bare ? 'point' : 'spot', dir: [0, -1, 0], angle: 1.0, color: LIGHT[key], intensity: 1.0, radius: Math.round(130 * k), dz: -4, tag: 'fg', flicker: i === 1 && rnd.chance(0.5) ? 'buzz' : null });
  }
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Pillar
// ---------------------------------------------------------------------------------------------------------

const POSTER_HEADS = ['SE BUSCA', 'FERIA', 'HUELGA', 'VOTA', 'SE ALQUILA', 'CLASES', 'FIESTA', 'CINE', 'GATO PERDIDO', 'COMPRO ORO', 'BAILE', 'NO PASAR'];

/** A big pasted poster: muted paper, a headline, a picture block, lines of print, tear-off tabs. */
function bigPoster(s, x, y, w, h, rnd, level) {
  const P = rnd.pick([M.paper, M.canvasCream, M.canvasRed, M.canvasBlue, M.canvasOchre, M.canvasGreen]);
  const paper = { c: P[1], h: level, g: GLOSS.matte };
  const ink = { c: P === M.paper || P === M.canvasCream || P === M.canvasOchre ? IR[0] : P[4], atop: true };
  s.rect(x, y, w, h, paper).hline(x, y, w, { c: P[2], atop: true }).vline(x + w - 1, y, h, { c: P[0], atop: true });
  // headline in the largest font that fits
  let head = null;
  let font = null;
  for (const f of [FONT_DISPLAY, FONT_BOLD, FONT_SMALL]) {
    const fit = rnd.shuffle(POSTER_HEADS).find((t) => textSize(t, f).w <= w - 6);
    if (fit) { head = fit; font = f; break; }
  }
  let ty = y + 4;
  if (head) { s.text(head, x + (w >> 1), ty, { font, mat: ink, align: 'center' }); ty += font.cap + 4; }
  const ph = Math.max(6, Math.round((h - (ty - y)) * 0.45));
  const A = rnd.pick([M.paintRed, M.paintBlue, M.paintYellow, M.paintTeal, M.paintBlack]);
  s.rect(x + 4, ty, w - 8, ph, { c: A[1], atop: true });
  if (rnd.chance(0.5)) s.circle(x + (w >> 1), ty + (ph >> 1), Math.max(2, (ph >> 1) - 2), { c: A[3], atop: true });
  else s.poly([x + 5, ty + ph - 1, x + (w >> 1), ty + 2, x + w - 6, ty + ph - 1], { c: A[3], atop: true });
  for (let yy = ty + ph + 4; yy < y + h - 10; yy += 4) s.hline(x + 4, yy, rnd.int(w >> 1, w - 8), ink);
  if (rnd.chance(0.5)) for (let xx = x + 3; xx < x + w - 5; xx += 6) { s.vline(xx, y + h - 8, 8, ink); if (rnd.chance(0.3)) s.rect(xx + 1, y + h - 7, 5, 7, { erase: true }); }
  // a torn corner
  if (rnd.chance(0.6)) { const c = rnd.int(4, 10); s.poly([x + w - c, y, x + w, y, x + w, y + c], { erase: true }); }
}

/**
 * A pillar between the camera and the street (a concrete column or a riveted steel stanchion) with posters
 * pasted over one another, a conduit, hazard paint at its foot. Anchor bottom-centre.
 * @param {number} seed
 * @param {{kind?: 'concrete'|'steel', w?: number, h?: number, posters?: number, layer?: 'fg1'|'fg2', scale?: number, name?: string}} [o]
 *        w / h in layer px (default: 0.8 m x 5 m at the layer's scale)
 * @returns {Object} Piece
 */
export function makeFgPillar(seed, o = {}) {
  const rnd = new Rng(seed);
  const k = kOf(o);
  const q = Q(k);
  const kind = o.kind || rnd.pick(['concrete', 'steel']);
  const w = Math.round(o.w || q(kind === 'steel' ? 28 : 36));
  const h = Math.round(o.h || q(210));
  const b = new Slab(o.name || 'fg-pilar-' + kind, w + 8, h, { ax: 'center' });
  const s = b.s;
  const x0 = 4;
  const R = kind === 'steel' ? [IR[0], IR[1], IR[2], IR[3]] : [M.concDark[0], M.concDark[1], M.concDark[2], M.concDark[3]];
  s.rect(x0, 0, w, h, { c: R[1], h: 3, g: kind === 'steel' ? GLOSS.iron : GLOSS.concrete });
  const lw = Math.max(2, Math.round(w * 0.16));
  s.rect(x0, 0, lw, h, { c: R[2], atop: true }).vline(x0, 0, h, { c: R[3], atop: true }).rect(x0 + w - lw, 0, lw, h, { c: R[0], atop: true });
  if (kind === 'steel') {
    // flanges and rivets, splice plates
    s.rect(x0 - 3, 0, 4, h, { c: R[2], h: 4, g: GLOSS.iron }).vline(x0 - 3, 0, h, R[3]).rect(x0 + w - 1, 0, 4, h, { c: R[0], h: 4, g: GLOSS.iron });
    for (let y = q(6); y < h; y += q(9)) s.rect(x0 + lw + 1, y, 2, 2, { c: R[3], atop: true }).rect(x0 + w - lw - 4, y, 2, 2, { c: R[2], atop: true });
    for (let y = q(60); y < h - q(30); y += q(rnd.int(70, 90))) s.rect(x0 + 2, y, w - 4, q(10), { c: R[2], h: 4, g: GLOSS.iron }).hline(x0 + 2, y, w - 4, R[3]).hline(x0 + 2, y + q(10) - 1, w - 4, R[0]);
  } else {
    // formwork joints, a chipped edge, weeping stains
    for (let y = q(34); y < h; y += q(48)) s.hline(x0, y, w, { c: R[0], atop: true }).hline(x0, y + 1, w, { c: R[2], atop: true });
    for (let j = rnd.int(2, 4); j > 0; j--) s.stain(x0 + rnd.int(3, w - 4), rnd.int(0, h >> 1), rnd.int(q(20), q(60)), { width: rnd.int(2, 4), mat: { c: R[0], a: 0.6, atop: true }, seed: rnd.int(1, 9999) });
  }
  // posters, pasted from head height down; the newest on top
  const n = o.posters === undefined ? rnd.int(2, 4) : o.posters;
  let py = h - q(rnd.int(84, 100));
  for (let i = 0; i < n && py < h - q(26); i++) {
    const pw = Math.min(w - 4, q(rnd.int(18, 26)));
    const ph = q(rnd.int(22, 32));
    bigPoster(s, x0 + rnd.int(1, Math.max(1, w - pw - 1)), py, pw, ph, rnd.fork('p' + i), 4);
    py += Math.round(ph * rnd.range(0.55, 0.9));
  }
  // conduit on the dark side, hazard bands at the foot
  s.rect(x0 + w - lw - 3, 0, 2, h - q(20), { c: R[0], h: 4, g: 0.3 });
  const Y = M.paintYellow;
  for (let y = h - q(20), j = 0; y < h; y += q(5), j++) if (j % 2 === 0) s.fill(x0, y, w, q(5), (xx, yy) => (s.heightAt(xx, yy) === 3 ? { c: Y[0], atop: true } : null));
  s.rect(x0 - 2, h - q(3), w + 4, q(3), { c: R[0], h: 4, g: 0.3 }).hline(x0 - 2, h - q(3), w + 4, R[2]);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Foliage
// ---------------------------------------------------------------------------------------------------------

/** One large leaf from (x, y) along angle `ang`. */
function leaf(s, x, y, len, ang, wid, m, rib) {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const N = 6;
  const pts = [];
  const hw = (t) => Math.sin(Math.pow(t, 0.8) * Math.PI) * wid;
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push(Math.round(x + ca * len * t - sa * hw(t)), Math.round(y + sa * len * t + ca * hw(t))); }
  for (let i = N - 1; i > 0; i--) { const t = i / N; pts.push(Math.round(x + ca * len * t + sa * hw(t)), Math.round(y + sa * len * t - ca * hw(t))); }
  s.poly(pts, m);
  if (rib) s.line(Math.round(x), Math.round(y), Math.round(x + ca * len * 0.9), Math.round(y + sa * len * 0.9), rib);
}

/**
 * Foliage in front of the lens: leafy branches that hang into the frame from above ('top'), or the crown of
 * a shrub rising from below ('bottom'). Two or three slabs in depth. Anchor: top-left ('top') / bottom-left.
 * @param {number} seed
 * @param {{from?: 'top'|'bottom', w?: number, h?: number, layer?: 'fg1'|'fg2', scale?: number, name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeFgFoliage(seed, o = {}) {
  const rnd = new Rng(seed);
  const k = kOf(o);
  const q = Q(k);
  const from = o.from || rnd.pick(['top', 'bottom']);
  const w = Math.round(o.w || q(150));
  const h = Math.round(o.h || q(90));
  const top = from === 'top';
  const L = rnd.pick([PAL.moss, M.leaf]);
  const mk = (name, tone, nb, r) => {
    const f = new Slab(name, w, h, top ? { ay: h } : {});
    const s = f.s;
    const body = { c: dim(L[tone], 0.55), h: 1, g: GLOSS.leaf };
    const rib = { c: dim(L[Math.min(L.length - 1, tone + 1)], 0.6), atop: true };
    for (let j = 0; j < nb; j++) {
      // a branch from the edge into the frame, leaves on both sides
      const x0 = r.int(q(6), w - q(6));
      const y0 = top ? -2 : h + 2;
      const x1 = x0 + r.int(-q(40), q(40));
      const y1 = top ? r.int(h >> 1, h - q(8)) : r.int(q(8), h >> 1);
      const cx = (x0 + x1) / 2 + r.int(-q(16), q(16));
      const cy = (y0 + y1) / 2;
      s.bezier(x0, y0, Math.round(cx), Math.round(cy), x1, y1, { c: M.bark[0], h: 1, g: 0.2 }, Math.max(1, q(1.2)));
      const m = r.int(9, 14);
      for (let i = 1; i <= m; i++) {
        const t = i / m;
        const bx = (1 - t) * (1 - t) * x0 + 2 * t * (1 - t) * cx + t * t * x1;
        const by = (1 - t) * (1 - t) * y0 + 2 * t * (1 - t) * cy + t * t * y1;
        const dir = Math.atan2(y1 - y0, x1 - x0) + (i & 1 ? 1 : -1) * r.range(0.5, 1.1) + (top ? 0.25 : -0.25) * (i & 1 ? 1 : -1);
        leaf(s, bx, by, q(r.int(11, 17)), dir, q(r.range(2.6, 3.6)), body, r.chance(0.7) ? rib : null);
      }
      leaf(s, x1, y1, q(r.int(12, 18)), Math.atan2(y1 - y0, x1 - x0), q(3.2), body, rib);
    }
    return f;
  };
  const b = mk(o.name || 'fg-follaje-' + from, 1, rnd.int(2, 3), rnd.fork('a'));
  const back = mk('fg-follaje-fondo', 0, rnd.int(3, 4), rnd.fork('b')).done();
  b.attach(back, 0, top ? 0 : h, 10);
  const front = mk('fg-follaje-frente', 0, rnd.int(1, 2), rnd.fork('c')).done();
  b.attach(front, rnd.int(-q(10), q(10)), top ? 0 : h, -12);
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Canopy edge
// ---------------------------------------------------------------------------------------------------------

/**
 * The front edge of a market canopy across the top of the frame: striped canvas with a scalloped valance, its
 * tube, and bare bulbs on a flex under it. Tiles in X. Anchor top-left. fx: 'drip' at the valance.
 * Lights (tag 'fg'): one per three bulbs.
 * @param {number} seed
 * @param {{w?: number, bulbs?: boolean, color?: string, layer?: 'fg1'|'fg2', scale?: number, name?: string}} [o]
 *        w: rounded to whole scallops (default about 512)
 * @returns {Object} Piece
 */
export function makeFgCanopy(seed, o = {}) {
  const rnd = new Rng(seed);
  const k = kOf(o);
  const q = Q(k);
  const sc = q(16);
  const n = Math.max(2, Math.round((o.w || 512) / (2 * sc))) * 2;
  const w = n * sc;
  const band = q(16);
  const val = q(9);
  const bulbs = o.bulbs !== false;
  const h = band + val + (bulbs ? q(20) : 2);
  const b = new Slab(o.name || 'fg-toldo', w, h, { ay: h });
  const s = b.s;
  const C = rnd.pick([M.canvasRed, M.canvasGreen, M.canvasBlue, M.canvasOchre]);
  const key = o.color || rnd.pick(['warm', 'amber', 'warm']);
  const G = GLOWS[key];
  // canvas: two dark tones in stripes, the frame tube along its lip
  for (let i = 0; i < n; i++) {
    s.rect(i * sc, 0, sc, band, { c: i & 1 ? C[0] : IR[0], h: 2, g: GLOSS.cloth });
    s.poly([i * sc, band, i * sc + sc, band, i * sc + sc - q(2), band + val - q(2), i * sc + (sc >> 1), band + val, i * sc + q(2), band + val - q(2)], { c: i & 1 ? C[0] : IR[0], h: 1, g: GLOSS.cloth });
    s.vline(i * sc, 0, band, { c: i & 1 ? C[1] : IR[1], atop: true });
  }
  s.rect(0, band - q(3), w, q(3), dk(2, 4, 0.5)).hline(0, band - q(3), w, DK[3]).hline(0, band - 1, w, DK[0]);
  for (let x = sc; x < w; x += sc * 4) s.rect(x - q(1), band - q(4), q(3), q(5), dk(3, 4, 0.5));
  for (let j = rnd.int(1, 3); j > 0; j--) b.fxAt(rnd.int(4, w - 4), band + val, 'drip', 0);
  if (bulbs) {
    const pitch = sc * 2;
    for (let x0 = 0; x0 < w; x0 += pitch) s.sag(x0, band + val - q(3), x0 + pitch, band + val - q(3), q(4), dk(1, 2));
    let i = 0;
    for (let x = pitch >> 1; x < w; x += pitch, i++) {
      const y = band + val + q(1);
      s.rect(x, y - q(1), Math.max(1, q(0.8)), q(4), dk(1, 2));
      s.rect(x - q(1), y + q(3), q(3), q(2), { c: M.brass[1], h: 3, g: GLOSS.metal });
      const dead = rnd.chance(0.12);
      s.roundRect(x - q(2), y + q(5), q(5), q(6), q(2), dead ? { c: IR[2], h: 3, g: GLOSS.glass } : { c: PAL.paper[4], e: G[3], h: 3, g: GLOSS.glass });
      if (!dead && i % 3 === 1) b.light(x + 0.5, y + q(8), { color: LIGHT[key], intensity: 0.9, radius: Math.round(110 * k), dz: -4, tag: 'fg' });
    }
  }
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Motorbike
// ---------------------------------------------------------------------------------------------------------

/**
 * A parked motorbike as a dark shape in front of the lens: wheels, engine, tank, seat, bars and mirrors with a
 * thin rim of light, one red tail lamp. Painted facing right; `side: 'left'` mirrors it. Anchor bottom-centre.
 * (On fg1 the frame shows it from the engine up.)
 * @param {number} seed
 * @param {{side?: 'left'|'right', lamp?: boolean, layer?: 'fg1'|'fg2', scale?: number, name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeFgMotorbike(seed, o = {}) {
  const rnd = new Rng(seed);
  const k = kOf(o);
  const q = (v) => Math.round(v * k);
  const w = q(100);
  const h = q(62);
  const lamp = o.lamp === undefined ? rnd.chance(0.6) : o.lamp;
  const flip = o.side ? o.side === 'left' : rnd.chance(0.5);
  const body = dk(1, 2, 0.5);
  const hi = { c: DK[3], atop: true };
  const { b } = facing(o.name || 'fg-moto', w, h, flip, { ax: w >> 1 }, (t) => {
    const s = t.s;
    const P = (...a) => a.map(q);
    // wheels: tyre, a hint of rim
    for (const cx of [17, 83]) {
      s.circle(q(cx), q(47), q(14), dk(0, 1));
      s.circle(q(cx), q(47), q(9), dk(2, 1), true);
      s.arc(q(cx), q(47), q(14), q(14), 200, 300, hi);
      s.circle(q(cx), q(47), q(3), dk(2, 2));
    }
    // fork, frame, engine, exhaust
    s.line(q(66), q(14), q(83), q(47), dk(2, 2, 0.6), Math.max(2, q(2.4)));
    s.poly(P(30, 30, 62, 28, 66, 44, 52, 52, 34, 52, 28, 44), body);
    s.poly(P(36, 34, 56, 33, 58, 46, 40, 48), dk(2, 3, 0.6));
    for (let y = 36; y < 46; y += 3) s.hline(q(38), q(y), q(18), { c: DK[0], atop: true });
    s.poly(P(8, 44, 44, 50, 44, 55, 6, 50), dk(2, 3, 0.7));
    s.line(q(8), q(44), q(44), q(50), hi);
    s.line(q(17), q(47), q(34), q(46), dk(1, 2), Math.max(2, q(2)));
    // tank, seat, tail
    s.poly(P(40, 18, 60, 16, 68, 22, 64, 30, 40, 31), dk(1, 4, 0.7));
    s.line(q(40), q(18), q(60), q(16), hi).line(q(60), q(16), q(68), q(22), hi);
    s.poly(P(12, 22, 40, 21, 41, 30, 22, 30, 12, 27), dk(0, 4, 0.3));
    s.line(q(12), q(22), q(40), q(21), { c: DK[2], atop: true });
    s.poly(P(4, 20, 14, 21, 14, 27, 6, 25), dk(1, 3, 0.6));
    s.rect(q(3), q(21), Math.max(2, q(2)), Math.max(2, q(3)), lamp ? { c: PAL.neonRed[1], e: PAL.neonRed[2], h: 4, g: GLOSS.glass } : { c: PAL.neonRedOff[0], h: 4, g: GLOSS.glass });
    if (lamp) t.light(q(3), q(22), { color: LIGHT.red, intensity: 0.6, radius: Math.round(40 * k), dz: -4, tag: 'fg' });
    // headlamp, clocks, bars, mirrors
    s.circle(q(72), q(18), q(5), dk(1, 3, 0.6)).arc(q(72), q(18), q(5), q(5), 200, 320, hi);
    s.rect(q(62), q(9), q(8), q(4), dk(1, 4));
    s.line(q(58), q(8), q(72), q(7), dk(2, 4, 0.6), Math.max(2, q(1.8)));
    s.rect(q(54), q(6), q(6), Math.max(2, q(2.5)), dk(0, 4));
    s.line(q(60), q(7), q(56), q(1), dk(2, 4)).roundRect(q(51), 0, q(8), q(4), q(1), dk(1, 4, 0.8));
    s.hline(q(52), 0, q(6), hi);
    s.line(q(46), q(52), q(40), q(61), dk(2, 2));
  });
  return b.done();
}
