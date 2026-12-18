// AZAHAR - city kit, the far city: PRE-LIT pieces for the UNLIT layers (z >= 176: mid1 .. far3).
//
// The engine shows the albedo of an unlit layer exactly as painted (no lights, no ambient), adds the emission
// (x EMISSIVE_SCALE, so it blooms) and then fog by depth. So everything here is painted in its final night
// colours with the PAL.night* ramps, every lit window / advert / beacon is EMISSION (PAL.win* / PAL.neon*), and
// every texel stays on level 0: one flat slice per sprite, however large it is.
//
// Three depth classes (`depth`: 0 | 1 | 2 or 'far' | 'mid' | 'near'):
//   0 'far'   far3 / far2   megastructures on the horizon: storeys of 3-4 px, a lit window is one dot
//   1 'mid'   far1 / mid3   the skyline: storeys of 6-8 px, windows of 3 x 4, luminous adverts
//   2 'near'  mid2 / mid1   the blocks right behind the street: storeys of 16-20 px, windows with blinds,
//                           curtains, people; roof tanks, antennas, big adverts
// Nearer classes are darker and more contrasted, far ones flatter and hazier (aerial perspective).
//
// Pieces: makeSkyline (a whole strip of city, tileable, the usual way to fill a layer), makeTower,
// makeMegablock, makeGiantAd, makeChimneys, makeCrane, makeViaduct + makeTrain (the train is its own piece so
// that the scene can move it). Aircraft warning lights are emission texels AND entries of `fx` with
// kind 'beacon' (so the scene can blink them); chimney mouths are `fx` 'smoke'.

import { PAL } from '../palette.js';
import { valueNoise2 } from '../pix.js';
import { FONT_TINY, FONT_SMALL, FONT_BOLD, FONT_DISPLAY, toGlyphs } from '../font.js';
import { Rng, Slab, dim, textSize } from './core.js';
import { washGlow } from './fixtures.js';

/** Names of the depth classes, by index. */
export const DEPTHS = ['far', 'mid', 'near'];

const WARM = PAL.winWarm;
const AMB = PAL.winAmber;
const COOL = PAL.winCool;
const GRN = PAL.winGreen;
const MAG = PAL.winMagenta;
const WHT = PAL.neonWhite;

// R: night ramp; pitch / col: storey and bay size; tw / th: usual tower size; e: emission tones of a lit window
// (indices into the PAL.win* ramps, picked at random); u: the detail unit of the class in px.
const CLS = [
  { key: 'far', R: PAL.nightFar, pitch: [3, 4], col: [3, 4], tw: [18, 56], th: [60, 190], e: [0, 0, 0, 1], u: 1 },
  { key: 'mid', R: PAL.nightMid, pitch: [6, 8], col: [5, 7], tw: [36, 96], th: [110, 280], e: [1, 1, 1, 2, 0], u: 2 },
  { key: 'near', R: PAL.nightNear, pitch: [16, 20], col: [13, 17], tw: [90, 200], th: [170, 380], e: [1, 1, 2, 2, 1], u: 4 },
];

const MOODS = {
  homes: [WARM, WARM, WARM, AMB, COOL, WARM, GRN],
  offices: [WHT, WHT, COOL, GRN, WHT],
  mixed: [WARM, AMB, COOL, WHT, MAG, WARM],
  neon: [MAG, PAL.neonCyan, WARM, MAG, PAL.neonViolet, AMB],
};
// the street's neon, washing the faces of the towers
const WASH = ['neonCyan', 'neonMagenta', 'neonAmber', 'neonCyan'];

const depthOf = (d) => (typeof d === 'string' ? Math.max(0, DEPTHS.indexOf(d)) : Math.max(0, Math.min(2, d === undefined ? 1 : Math.round(d))));

/** Tone function of a class: T(i) = material of ramp tone i (+ haze shift), emission cleared. */
const tones = (D, shift) => {
  const R = CLS[D].R;
  return (i) => ({ c: R[Math.max(0, Math.min(4, i + shift))], e: 0 });
};

/** An aircraft warning light at (x, y); recorded in `out` as a 'beacon'. */
function beacon(s, x, y, D, out, N = PAL.neonRed) {
  if (D === 0) s.px(x, y, { c: N[1], e: N[2] });
  else if (D === 1) s.rect(x, y, 2, 2, { c: N[1], e: N[2] });
  else s.rect(x - 1, y, 3, 3, { c: N[1], e: N[2] }).px(x, y + 1, { c: N[2], e: N[3] });
  out.push({ x: x + (D === 1 ? 1 : 0.5), y: y + (D === 0 ? 0.5 : 1.5), kind: 'beacon' });
}

// ---------------------------------------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------------------------------------

/** One window of a bay px x py with its top-left at (x, y). on: lit; W: its PAL.win* ramp. */
function windowAt(s, x, y, px, py, on, W, r, T, D) {
  const C = CLS[D];
  if (D === 0) {
    if (on) s.rect(x, y, Math.max(1, px - 2), 1, { c: W[0], e: W[r.pick(C.e)] });
    return;
  }
  if (D === 1) {
    const ww = px - 2;
    const wh = py - 3;
    if (!on) { s.rect(x, y, ww, wh, T(0)); return; }
    const k = r.pick(C.e);
    s.rect(x, y, ww, wh, { c: W[0], e: W[Math.max(0, k - 1)] }).hline(x, y, ww, { c: W[0], e: W[k] });
    if (r.chance(0.3)) s.hline(x, y + wh - 1, ww, { c: W[0], e: W[0] });
    else if (r.chance(0.2)) s.vline(x + r.int(0, ww - 1), y, wh, { c: W[0], e: W[0] });
    return;
  }
  const ww = px - 5;
  const wh = py - 6;
  const dark = { c: C.R[0], e: 0 };
  s.rect(x - 1, y - 1, ww + 2, wh + 2, T(0));
  s.hline(x - 1, y + wh + 1, ww + 2, T(3));
  if (!on) {
    s.rect(x, y, ww, wh, dark);
    const q = r.int(0, 5);
    if (q === 0) for (let yy = y; yy < y + wh; yy += 2) s.hline(x, yy, ww, T(1));
    else if (q === 1) s.rect(x, y, ww >> 1, wh, T(1));
    else if (q === 2) s.rect(x, y, ww, Math.round(wh * 0.45), T(1));
    else s.px(x + 1, y + 1, T(3)).px(x + 2, y + 1, T(2)).px(x + 1, y + 2, T(2));
    s.vline(x + (ww >> 1), y, wh, T(1));
    return;
  }
  const k = r.pick(C.e);
  // not one flat colour: dimmer ground, the lamp's light on one side of the top
  s.rect(x, y, ww, wh, { c: W[0], e: W[Math.max(0, k - 1)] });
  s.rect(x + (r.chance(0.5) ? 0 : ww >> 1), y, Math.max(2, ww >> 1), Math.max(2, Math.round(wh * 0.6)), { c: W[0], e: W[k] });
  const soft = { c: W[0], e: W[Math.max(0, k - 1)] };
  const q = r.int(0, 8);
  if (q === 0) for (let yy = y + 1; yy < y + wh; yy += 2) s.hline(x, yy, ww, soft);
  else if (q === 1) { const cw = Math.max(2, ww >> 2); s.rect(x, y, cw, wh, soft).rect(x + ww - cw, y, cw, wh, soft); }
  else if (q === 2) { const px0 = x + r.int(1, ww - 4); s.rect(px0, y + wh - 5, 4, 5, dark).rect(px0 + 1, y + wh - 8, 2, 3, dark); }
  else if (q === 3) s.rect(x + 1, y + wh - 3, 3, 3, dark).px(x + 2, y + wh - 4, dark).px(x + 4, y + wh - 2, dark);
  else if (q === 4) s.rect(x + ww - 4, y + 2, 2, 2, { c: W[1], e: W[3] }).vline(x + ww - 3, y + 4, wh - 4, soft);
  else if (q === 5) s.rect(x, y + (wh >> 1), ww, wh - (wh >> 1), { c: COOL[0], e: COOL[1] });
  else if (q === 6) s.rect(x, y, ww, Math.round(wh * 0.35), soft);
  s.vline(x + (ww >> 1), y, wh, dark);
  if (r.chance(0.3)) s.hline(x, y + Math.round(wh * 0.4), ww, dark);
}

/**
 * One rectangular volume with its window grid: front face, a narrow lit left face, a dark right edge.
 * o: { mood, lit (fraction of lit windows), lw (width of the left face), bare (no windows) }
 */
function shaft(s, x, yt, w, hh, T, rnd, D, o = {}) {
  if (w < 2 || hh < 2) return;
  const C = CLS[D];
  const u = C.u;
  const lw = o.lw === undefined ? Math.max(1, Math.round(w * (D === 0 ? 0.12 : 0.15))) : o.lw;
  s.rect(x, yt, w, hh, T(1));
  // weathering: patches of another tone, at the scale of a few storeys (never per-pixel salt)
  if (w > 4) s.noise(x + lw, yt, w - lw - 1, hh, [T(0), null, null, null, T(2)], { scale: D === 2 ? 14 : D === 1 ? 7 : 4, seed: rnd.int(1, 9999), contrast: 1.25, dither: 0.5 });
  if (lw) s.rect(x, yt, lw, hh, T(2));
  s.vline(x + w - 1, yt, hh, T(0));
  s.hline(x, yt, w, T(3));
  // the neon of the street on it: a coloured light down one edge, the glow of the city at its foot
  if (D > 0 && w > 6) {
    const lr = rnd.fork('wash');
    if (lr.chance(0.5)) {
      const N = PAL[lr.pick(WASH)], right = lr.chance(0.6), bw = Math.max(2, Math.round(w * 0.24));
      washGlow(s, right ? x + w - bw : x, yt, bw, hh, N[2], D === 2 ? 0.2 : 0.26, right ? 'right' : 'left');
    }
    const N = PAL[lr.pick(['neonAmber', 'neonAmber', 'neonMagenta'])];
    washGlow(s, x, yt + hh - Math.round(hh * 0.3), w, Math.round(hh * 0.3), N[2], 0.15, 'down');
  }
  if (o.bare) return;
  const mood = o.mood || rnd.pick(['homes', 'homes', 'homes', 'offices', 'mixed']);
  // how the windows of this volume go: a grid, continuous ribbons, narrow slots, pairs, a mix of widths
  const ws = D === 0 ? 'grid' : rnd.pick(['grid', 'grid', 'ribbon', 'slot', 'pairs', 'mixed']);
  const seedL = rnd.int(1, 9999);
  const set = MOODS[mood];
  const py = rnd.int(C.pitch[0], C.pitch[1]);
  const px = rnd.int(C.col[0], C.col[1]);
  const fx0 = x + lw + (D === 2 ? 3 : 1);
  const fw = x + w - (D === 2 ? 3 : 1) - fx0;
  const cols = Math.floor((fw + (D === 2 ? 5 : D === 1 ? 2 : 1)) / px);
  const top = D === 2 ? 7 : D === 1 ? 3 : 2;
  const rows = Math.floor((hh - top - (D === 2 ? 4 : 1)) / py);
  if (cols < 1 || rows < 1) return;
  const ox = fx0 + Math.floor((fw - (cols * px - (D === 2 ? 5 : D === 1 ? 2 : 1))) / 2);
  const litP = o.lit === undefined ? rnd.range(0.14, 0.4) : o.lit;
  const stair = cols > 2 && rnd.chance(0.5) ? rnd.int(0, cols - 1) : -1;
  const band = rnd.int(7, 14);
  for (let j = 0; j < rows; j++) {
    const wy = yt + top + j * py;
    const fr = rnd.fork('f' + j);
    // a service floor now and then: a dark band without windows
    if (D < 2 && j % band === band - 1) { s.hline(x + lw, wy + (py >> 1), w - lw - 1, T(0)); continue; }
    let mode = 0;
    if (mood === 'offices') { const q = fr.next(); mode = q < 0.16 ? 1 : q < 0.5 ? 2 : 0; }
    const WF = fr.pick(set);
    // lit windows come in clusters (a family, an office floor, a night shift), not one by one
    const lit = (i) => (0.55 * valueNoise2(i * 0.35 + 0.7, j * 0.3 + 1.1, seedL) + 0.45 * fr.next()) < litP + 0.08;
    if (ws === 'ribbon') {
      // one band of glass per storey, lit in runs
      const gw = cols * px - (D === 2 ? 5 : 2), gh = py - (D === 2 ? 6 : 3);
      s.rect(ox, wy, gw, gh, T(0));
      for (let i = 0; i < cols;) {
        if (!(mode === 1 ? fr.next() < 0.9 : mode === 2 ? false : lit(i))) { i++; continue; }
        let k = i;
        while (k + 1 < cols && k - i < 6 && fr.next() < 0.75) k++;
        const W = mood === 'offices' ? WF : fr.pick(set), e = W[fr.pick(C.e)];
        s.rect(ox + i * px, wy, (k - i + 1) * px - 1, gh, { c: W[0], e });
        if (D > 0) for (let m = i + 1; m <= k; m++) s.vline(ox + m * px - 1, wy, gh, T(0));
        i = k + 1;
      }
      continue;
    }
    for (let i = 0; i < cols; i++) {
      if (ws === 'pairs' && i % 3 === 2) continue;
      if (ws === 'mixed' && fr.next() < 0.18) continue;
      let on = mode === 1 ? fr.next() < 0.92 : mode === 2 ? fr.next() < 0.03 : lit(i);
      let W = mood === 'offices' ? WF : fr.pick(set);
      if (i === stair) { on = fr.next() < 0.75; W = GRN; }
      if (ws === 'slot') {
        // a narrow tall slot in the middle of the bay
        const sw = D === 2 ? 3 : 1, sx = ox + i * px + ((px - sw) >> 1) - 1;
        s.rect(sx, wy, sw, py - (D === 2 ? 4 : 2), on ? { c: W[0], e: W[fr.pick(C.e)] } : T(0));
        continue;
      }
      windowAt(s, ox + i * px, wy, px, py, on, W, fr, T, D);
    }
    // near: balcony slab with a rail on some storeys, an AC box under a window
    if (D === 2) {
      if (fr.chance(0.22)) { const i0 = fr.int(0, cols - 1); const n = Math.min(cols - i0, fr.int(1, 3)); const bx = ox + i0 * px - 2; const bw = n * px - 1; s.hline(bx, wy + py - 6 + 2, bw, T(3)).hline(bx, wy + py - 6 - 3, bw, T(2)); for (let xx = bx; xx < bx + bw; xx += 2) s.vline(xx, wy + py - 8, 4, T(2)); }
      if (fr.chance(0.3)) { const ax = ox + fr.int(0, cols - 1) * px + 1; s.rect(ax, wy + py - 4, 6, 4, T(2)).rect(ax + 1, wy + py - 3, 3, 2, T(0)); }
    }
  }
  // far and mid: a vertical accent of light (a lift shaft, a strip sign) on some towers
  if (D < 2 && rnd.chance(0.25) && w > 8 * u) {
    const N = PAL[rnd.pick(['neonCyan', 'neonMagenta', 'neonAmber', 'neonBlue', 'neonWhite'])];
    const vx = x + lw + rnd.int(1, Math.max(1, w - lw - 3));
    const v0 = yt + rnd.int(2, Math.max(3, hh >> 2));
    s.vline(vx, v0, Math.max(4, Math.round(hh * rnd.range(0.2, 0.6))), { c: N[0], e: N[D === 0 ? 0 : 1] });
  }
  void u;
}

// ---------------------------------------------------------------------------------------------------------
// Roofs, adverts
// ---------------------------------------------------------------------------------------------------------

/** Roof clutter on a flat roof whose top line is row yt. */
function crown(s, x, yt, w, T, rnd, D, out) {
  const u = CLS[D].u;
  if (w < 3) return;
  if (D > 0) s.hline(x, yt - 1, w, T(2));
  const top = yt - (D > 0 ? 1 : 0);
  const n = rnd.int(0, 2);
  for (let k = 0; k < n; k++) {
    const bw = Math.max(2, Math.round(w * rnd.range(0.15, 0.4)));
    const bh = rnd.int(1, 3) * u;
    const bx = x + rnd.int(0, Math.max(0, w - bw));
    s.rect(bx, top - bh, bw, bh, T(1)).hline(bx, top - bh, bw, T(3)).vline(bx, top - bh, bh, T(2));
    if (D === 2 && bh >= 8 && rnd.chance(0.6)) s.rect(bx + 3, top - 6, 3, 6, T(0)).px(bx + 4, top - 8, { c: AMB[1], e: AMB[2] });
  }
  if (D === 2) {
    if (w > 40 && rnd.chance(0.65)) {
      const tx = x + rnd.int(4, w - 24);
      s.vline(tx + 2, top - 7, 7, T(0)).vline(tx + 11, top - 7, 7, T(0)).line(tx + 2, top - 7, tx + 11, top - 1, T(0));
      s.rect(tx, top - 21, 14, 14, T(1)).vline(tx, top - 21, 14, T(2)).vline(tx + 1, top - 21, 14, T(2)).vline(tx + 13, top - 21, 14, T(0));
      s.poly([tx - 1, top - 21, tx + 7, top - 26, tx + 15, top - 21], T(1)).line(tx - 1, top - 21, tx + 7, top - 26, T(3));
      s.hline(tx, top - 16, 14, T(0)).hline(tx, top - 11, 14, T(0));
    }
    for (let k = rnd.int(0, 3), ax = x + rnd.int(3, Math.max(4, w - 40)); k > 0 && ax < x + w - 9; k--, ax += 9) s.rect(ax, top - 5, 7, 5, T(2)).rect(ax + 1, top - 4, 3, 3, T(0)).hline(ax, top - 5, 7, T(3));
    for (let k = rnd.int(0, 2); k > 0; k--) { const dx = x + rnd.int(4, Math.max(5, w - 6)); s.vline(dx, top - 4, 4, T(0)).circle(dx - 1, top - 7, 3, T(2)).circle(dx, top - 7, 2, T(1)); }
  }
  let best = null;
  for (let k = rnd.int(D === 0 ? 0 : 1, 3); k > 0; k--) {
    const ax = x + rnd.int(1, Math.max(1, w - 2));
    const ah = rnd.int(3, 9) * u;
    s.vline(ax, top - ah, ah, T(2));
    if (D > 0) for (let j = 1; j < 4 && j * u * 2 < ah; j++) if (rnd.chance(0.6)) s.hline(ax - u, top - ah + j * u * 2, 2 * u + 1, T(2));
    if (!best || ah > best.ah) best = { ax, ah };
  }
  if (best && rnd.chance(0.7)) beacon(s, best.ax, top - best.ah - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
}

const AD_WORDS = ['ミスト', 'オービタ', 'バーティゴ', 'アイリス', 'ラーメン', toGlyphs('ALBA'), toGlyphs('LUNA'), 'ネオン', toGlyphs('NORTE'), toGlyphs('ZENIT'), toGlyphs('ECO'), 'ゴールド', toGlyphs('SUR'), 'ホテル', 'カラオケ', toGlyphs('BANCO')];
const AD_HUES = ['neonMagenta', 'neonCyan', 'neonAmber', 'neonGreen', 'neonRed', 'neonViolet', 'neonBlue'];

/** A luminous advert panel of w x h at (x, y): a dim field of light with a word or a motif in bright light. */
function advert(s, x, y, w, h, rnd, D) {
  const y0 = y;
  const h0 = h;
  const N = PAL[rnd.pick(AD_HUES)];
  let N2 = PAL[rnd.pick(AD_HUES)];
  if (N2 === N) N2 = PAL.neonWhite;
  if (D === 0) {
    s.rect(x, y, w, h, { c: N[0], e: N[0] });
    if (h > 3) s.hline(x, y + rnd.int(1, h - 2), w, { c: N2[0], e: N2[1] });
    if (w > 3 && h > 5) s.rect(x + 1, y + 1, w - 2, 2, { c: N[0], e: N[1] });
    return;
  }
  const field = { c: dim(N[0], 0.55), e: dim(N[0], 0.75) };
  const ink = { c: N[1], e: N[2] };
  const ink2 = { c: N2[1], e: N2[2] };
  const u = CLS[D].u;
  s.rect(x, y, w, h, field);
  // near: the rows of the LED wall, and a darker footer with a line of small print on wide panels
  if (D === 2) for (let yy = y + 1; yy < y + h; yy += 2) s.hline(x, yy, w, { c: dim(N[0], 0.5), e: dim(N[0], 0.6) });
  const cx = x + (w >> 1);
  const vertical = h > w * 1.3;
  if (D === 2 && !vertical && h >= 44 && w >= 60) {
    const sub = rnd.pick(['24H', toGlyphs('SIEMPRE'), 'ナウ', 'ニュー', toGlyphs('DESDE HOY'), '40F']);
    s.rect(x, y + h - 11, w, 11, { c: dim(N[0], 0.3), e: dim(N[0], 0.3) });
    s.text(sub, cx, y + h - 8, { font: FONT_TINY, mat: ink2, align: 'center' });
    h -= 11;
  }
  const fonts = D === 2 ? [FONT_DISPLAY, FONT_BOLD, FONT_SMALL, FONT_TINY] : [FONT_TINY];
  // a word that fits, in the largest font that takes it
  let word = null;
  let font = null;
  let ts = null;
  const words = rnd.shuffle(AD_WORDS);
  for (const f of fonts) {
    for (const cand of words) {
      const t = textSize(cand, f, { vertical, spacing: 1 });
      if (t.w <= w - 4 && t.h <= h - 6) { word = cand; font = f; ts = t; break; }
    }
    if (word) break;
  }
  const style = rnd.int(0, 4);
  const free = word ? (vertical ? h - ts.h - 6 : h - ts.h - 6) : h - 4;
  let ty = y + 3;
  if (style >= 2 && free >= 5 * u) {
    // a motif above the word
    const mh = Math.min(free, Math.max(5 * u, Math.round(h * 0.5)));
    const my = y + 2;
    if (style === 2) {
      // a low sun cut by the lines of the horizon
      const r = Math.max(2, Math.min((w >> 1) - 2, (mh >> 1) - 1));
      const cy = my + r + 1;
      s.circle(cx, cy, r, ink2);
      for (let k = 1, yy = cy + 1; yy <= cy + r; k++, yy += k + Math.max(1, u >> 1)) s.rect(cx - r - 1, yy, 2 * r + 3, Math.max(1, Math.min(k, u >> 1)), field);
    } else if (style === 3) {
      for (let bx = x + 2, k = 0; bx < x + w - 2 - (u >> 1); bx += u + 1, k++) { const bh = rnd.int(2, mh - 1); s.rect(bx, my + mh - bh, u, bh, k % 3 ? ink : ink2); }
    } else {
      const cw = Math.min(w - 4, mh * 2);
      for (let yy = my + 1; yy + (cw >> 1) < my + mh; yy += 2 * u) { s.line(cx - (cw >> 1), yy, cx, yy + (cw >> 1), ink2); s.line(cx, yy + (cw >> 1), cx + (cw >> 1), yy, ink2); }
    }
    ty = my + mh + 2;
  } else if (word) ty = y + Math.max(3, (h - ts.h) >> 1);
  if (word) {
    if (vertical) s.text(word, cx - (ts.w >> 1), Math.min(ty, y + h - ts.h - 2), { font, mat: ink, vertical: true, spacing: 1 });
    else {
      s.text(word, cx, Math.min(ty, y + h - ts.h - 2), { font, mat: ink, align: 'center' });
      if (y + h - (ty + ts.h) > 3 * u) s.hline(x + 3, ty + ts.h + u, w - 6, ink2);
    }
  }
  s.frame(x, y0, w, h0, { c: dim(N[1], 0.5), e: dim(N[1], 0.55) }, 1);
}

// ---------------------------------------------------------------------------------------------------------
// Cranes, chimneys
// ---------------------------------------------------------------------------------------------------------

/** A tower crane standing on (x, yb): lattice mast, jib (to the left when `left`), counter-jib, cab, hook. */
function crane(s, x, yb, h, jib, rnd, D, shift, out, left) {
  const T = tones(D, shift);
  const u = CLS[D].u;
  const dir = left ? -1 : 1;
  const mw = D === 0 ? 0 : D === 1 ? 3 : 6;
  const top = yb - h;
  s.vline(x, top, h, T(2));
  if (mw) {
    s.vline(x + mw, top, h, T(1));
    for (let y = top; y < yb - mw; y += mw + 1) { s.hline(x, y, mw + 1, T(2)); s.line(x, y, x + mw, y + mw, T(1)); if (D === 2) s.line(x + mw, y + 1, x, y + mw, T(1)); }
  }
  const x0 = x + (mw >> 1);
  const a = D === 0 ? 3 : 4 * u;
  const jy = top + a;
  const cj = Math.round(jib * 0.34);
  const tip = x0 + dir * jib;
  const tail = x0 - dir * cj;
  s.hline(Math.min(tail, tip), jy, Math.abs(tip - tail) + 1, T(2));
  if (D > 0) {
    const ch = u + 1;
    s.hline(Math.min(x0, tip), jy - ch, jib + 1, T(1));
    for (let k = 0; k < jib; k += ch * 2) { s.line(x0 + dir * k, jy, x0 + dir * (k + ch), jy - ch, T(1)); s.line(x0 + dir * (k + ch), jy - ch, x0 + dir * (k + 2 * ch), jy, T(1)); }
    // cab under the jib with its lit window, counterweights
    s.rect(left ? x0 - mw - 2 * u : x0 + mw, jy + 1, 2 * u + 1, 2 * u, T(1)).px(left ? x0 - mw - 2 * u : x0 + mw + 2 * u, jy + 2, { c: WARM[0], e: WARM[1] });
    s.rect(left ? tail - u : tail - 2 * u, jy + 1, 3 * u, 2 * u, T(0));
  } else s.rect(Math.min(tail, tail + dir), jy, 2, 2, T(0));
  // apex and ties
  s.vline(x0, top - a, a + 1, T(2));
  s.line(x0, top - a, x0 + dir * Math.round(jib * 0.62), jy - (D > 0 ? u + 1 : 0), T(1));
  s.line(x0, top - a, tail, jy, T(1));
  // trolley and hook
  const hx = x0 + dir * Math.round(jib * rnd.range(0.3, 0.85));
  const hl = Math.round(h * rnd.range(0.12, 0.45));
  s.vline(hx, jy + 1, hl, T(1)).rect(hx - (u >> 1), jy + hl, Math.max(1, u), Math.max(1, u), T(0));
  beacon(s, x0, top - a - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
  if (D > 0) { beacon(s, tip, jy - (D === 1 ? 3 : 5), D, out); if (rnd.chance(0.5)) s.px(hx, jy + 1, { c: WHT[1], e: WHT[2] }); }
}

/** A tapering stack standing on (cx, yb): painted warning bands, platforms, beacons, a smoking mouth. */
function chimney(s, cx, yb, h, bw, rnd, D, shift, out) {
  const T = tones(D, shift);
  const C = CLS[D];
  const u = C.u;
  const tw = Math.max(1, Math.round(bw * 0.55));
  const bandH = Math.max(2, 3 * u);
  const red = { c: PAL.neonRedOff[0], e: 0 };
  let xt0 = cx;
  let xt1 = cx;
  for (let y = 0; y < h; y++) {
    const t = y / Math.max(1, h - 1);
    const hw = (bw + (tw - bw) * t) / 2;
    const x0 = Math.round(cx - hw);
    const x1 = Math.round(cx + hw);
    const yy = yb - 1 - y;
    const fromTop = h - 1 - y;
    const banded = fromTop < bandH * 5 && (Math.floor(fromTop / bandH) & 1) === 0 && D > 0;
    s.hline(x0, yy, x1 - x0 + 1, banded ? red : T(1));
    s.px(x0, yy, T(banded ? 3 : 2));
    if (x1 - x0 > 4) s.px(x0 + 1, yy, banded ? red : T(2));
    if (x1 > x0) s.px(x1, yy, T(0));
    xt0 = x0; xt1 = x1;
  }
  const top = yb - h;
  s.hline(xt0 - (D > 0 ? 1 : 0), top, xt1 - xt0 + 1 + (D > 0 ? 2 : 0), T(3));
  for (const f of D === 0 ? [] : [0.5, 0.78]) {
    const yy = yb - Math.round(h * f);
    const hw = Math.round((bw + (tw - bw) * f) / 2) + u;
    s.hline(cx - hw, yy, 2 * hw + 1, T(2));
    if (D === 2) for (let xx = cx - hw; xx <= cx + hw; xx += 2) s.px(xx, yy - 1, T(2));
    beacon(s, cx - hw - (D === 1 ? 2 : 3), yy - (D === 1 ? 2 : 3), D, out);
  }
  beacon(s, xt0 - (D === 0 ? 1 : D === 1 ? 2 : 3), top - (D === 0 ? 0 : 1), D, out);
  if (D > 0) beacon(s, xt1 + (D === 1 ? 1 : 2), top - 1, D, out);
  out.push({ x: cx + 0.5, y: top - 1, kind: 'smoke' });
}

// ---------------------------------------------------------------------------------------------------------
// Towers
// ---------------------------------------------------------------------------------------------------------

/** Tower silhouettes. */
export const TOWER_KINDS = ['slab', 'stepped', 'twin', 'needle', 'frame'];

const kindFor = (rnd, D) => rnd.pick(D === 0 ? ['slab', 'stepped', 'stepped', 'twin', 'needle', 'slab'] : D === 1 ? ['slab', 'stepped', 'twin', 'slab', 'needle', 'frame', 'stepped'] : ['slab', 'slab', 'stepped', 'twin', 'slab', 'stepped', 'twin', 'frame']);

/** Hang 0 .. 2 adverts on a face x .. x + w, rows yt .. yt + hh. */
function hangAds(s, x, yt, w, hh, rnd, D) {
  const u = CLS[D].u;
  if (D === 0) {
    for (let k = rnd.int(1, 2); k > 0; k--) { const aw = rnd.int(2, Math.max(2, Math.min(8, w - 3))); const ah = rnd.int(3, 10); advert(s, x + rnd.int(1, Math.max(1, w - aw - 1)), yt + rnd.int(2, Math.max(3, Math.round(hh * 0.5))), aw, ah, rnd.fork('a' + k), D); }
    return;
  }
  const n = rnd.int(1, 2);
  for (let k = 0; k < n; k++) {
    const r = rnd.fork('a' + k);
    const tall = r.chance(0.6);
    const aw = tall ? r.int(5 * u, 8 * u) : Math.min(w - 2 * u, r.int(12 * u, 22 * u));
    const ah = tall ? Math.min(hh - 6 * u, r.int(20 * u, 34 * u)) : r.int(8 * u, 13 * u);
    if (aw < 4 * u || ah < 6 * u || aw > w - 2) continue;
    const ax = tall ? (r.chance(0.5) ? x + u : x + w - aw - u) : x + ((w - aw) >> 1);
    const ay = yt + r.int(2 * u, Math.max(2 * u + 1, Math.round((hh - ah) * (k ? 0.75 : 0.35))));
    advert(s, ax, ay, aw, ah, r, D);
  }
}

/** Paint one tower with its foot on x .. x + w, row yb. */
function tower(s, x, yb, w, h, rnd, D, shift, out, o = {}) {
  const C = CLS[D];
  const u = C.u;
  const T = tones(D, shift);
  const kind = o.kind || kindFor(rnd, D);
  const mood = rnd.pick(['homes', 'homes', 'offices', 'mixed']);
  const ads = o.advert === undefined ? rnd.chance(D === 0 ? 0.3 : 0.55) : o.advert;
  if (kind === 'needle') {
    const cx = x + (w >> 1);
    const sw = Math.max(2, Math.round(w * 0.16));
    const podY = yb - Math.round(h * rnd.range(0.6, 0.76));
    const podH = Math.max(3, Math.round(w * 0.28));
    s.rect(cx - (sw >> 1), podY, sw, yb - podY, T(1)).vline(cx - (sw >> 1), podY, yb - podY, T(2)).vline(cx - (sw >> 1) + sw - 1, podY, yb - podY, T(0));
    s.poly([cx - sw - u, yb, cx - (sw >> 1), yb - 6 * u, cx + (sw >> 1), yb - 6 * u, cx + sw + u, yb], T(1));
    if (D > 0) for (let yy = podY + 4 * u; yy < yb - 8 * u; yy += 6 * u) if (rnd.chance(0.5)) s.px(cx, yy, { c: COOL[0], e: COOL[1] });
    // the pod: taper, main deck with a ring of windows, upper deck
    s.rect(x + Math.round(w * 0.25), podY - u, Math.round(w * 0.5), u, T(0));
    s.rect(x, podY - u - podH, w, podH, T(1)).rect(x, podY - u - podH, Math.max(1, Math.round(w * 0.2)), podH, T(2)).hline(x, podY - u - podH, w, T(3)).hline(x, podY - u - 1, w, T(0));
    const ringY = podY - u - podH + Math.max(1, (podH >> 1) - (u >> 1));
    for (let xx = x + 1; xx < x + w - 1; xx += D === 0 ? 2 : 3) s.rect(xx, ringY, D === 0 ? 1 : 2, Math.max(1, u >> 1), { c: COOL[0], e: COOL[D === 0 ? 1 : 2] });
    const uw = Math.round(w * 0.6);
    s.rect(cx - (uw >> 1), podY - u - podH - 2 * u, uw, 2 * u, T(1)).hline(cx - (uw >> 1), podY - u - podH - 2 * u, uw, T(3));
    const m0 = podY - u - podH - 2 * u;
    const mh = m0 - (yb - h);
    s.vline(cx, yb - h, mh, T(2));
    if (D > 0) for (let yy = m0 - 3 * u; yy > yb - h + u; yy -= 3 * u) s.hline(cx - u, yy, 2 * u + 1, T(2));
    beacon(s, cx, yb - h - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
    if (mh > 8 * u) beacon(s, cx + 1, yb - h + (mh >> 1), D, out);
    return;
  }
  if (kind === 'twin') {
    const gap = Math.max(2, Math.round(w * 0.14));
    const w1 = Math.round((w - gap) * rnd.range(0.44, 0.56));
    const w2 = w - gap - w1;
    const hLow = Math.round(h * rnd.range(0.72, 0.93));
    const flip = rnd.chance(0.5);
    const hA = flip ? hLow : h;
    const hB = flip ? h : hLow;
    shaft(s, x, yb - hA, w1, hA, T, rnd.fork('a'), D, { mood });
    shaft(s, x + w1 + gap, yb - hB, w2, hB, T, rnd.fork('b'), D, { mood });
    const pod = Math.round(h * rnd.range(0.08, 0.16));
    s.rect(x, yb - pod, w, pod, T(1)).hline(x, yb - pod, w, T(3));
    for (const f of [rnd.range(0.35, 0.5), rnd.range(0.6, 0.72)]) {
      const by = yb - Math.round(hLow * f);
      s.rect(x + w1 - 1, by, gap + 2, 2 * u, T(2)).hline(x + w1 - 1, by, gap + 2, T(3)).hline(x + w1, by + u, gap, { c: COOL[0], e: COOL[1] });
    }
    crown(s, x, yb - hA, w1, T, rnd.fork('ca'), D, out);
    crown(s, x + w1 + gap, yb - hB, w2, T, rnd.fork('cb'), D, out);
    if (ads) hangAds(s, flip ? x + w1 + gap : x, yb - h, flip ? w2 : w1, Math.round(h * 0.7), rnd.fork('ad'), D);
    return;
  }
  if (kind === 'stepped') {
    const steps = rnd.int(2, 3);
    const frac = steps === 2 ? [0.7, 0.3] : [0.58, 0.26, 0.16];
    let cw = w;
    let cx = x;
    let cur = yb;
    for (let k = 0; k < steps; k++) {
      const hh = Math.round(h * frac[k]);
      shaft(s, cx, cur - hh, cw, hh, T, rnd.fork('s' + k), D, { mood });
      if (k === 0 && ads) hangAds(s, cx, cur - hh, cw, hh, rnd.fork('ad'), D);
      cur -= hh;
      if (k === steps - 1) break;
      const nw = Math.max(3, Math.round(cw * rnd.range(0.55, 0.8)));
      // terrace: parapet line and something on it
      s.hline(cx, cur - (D > 0 ? 1 : 0), cw, T(2));
      cx += Math.round((cw - nw) * rnd.pick([0, 0.5, 0.5, 1]));
      cw = nw;
    }
    const sx = cx + (cw >> 1);
    const sh = rnd.int(4, 14) * u;
    crown(s, cx, cur, cw, T, rnd.fork('c'), D, out);
    s.vline(sx, cur - sh, sh, T(2));
    if (D > 0) s.vline(sx + 1, cur - (sh >> 1), sh >> 1, T(1));
    beacon(s, sx, cur - sh - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
    return;
  }
  if (kind === 'frame') {
    const done = Math.round(h * rnd.range(0.45, 0.65));
    shaft(s, x, yb - done, w, done, T, rnd.fork('s'), D, { mood, lit: 0.07 });
    const py = C.pitch[1];
    const pxs = C.col[1] * 2;
    const top = yb - h;
    for (let cx2 = x; cx2 < x + w - 1; cx2 += pxs) s.vline(cx2, top, h - done, T(1));
    s.vline(x + w - 1, top, h - done, T(0));
    for (let y = yb - done - py; y >= top; y -= py) { s.hline(x, y, w, T(2)); if (D > 0) s.hline(x, y + 1, w, T(0)); }
    // safety netting over part of the frame, work lights
    if (D > 0) {
      const ny = top + rnd.int(0, 2) * py;
      const nh = Math.min(h - done - 2, rnd.int(2, 4) * py);
      const nx = x + rnd.int(0, w >> 1);
      const nw = rnd.int(w >> 2, w >> 1);
      s.rect(nx, ny, nw, nh, T(1)).hline(nx, ny, nw, T(2)).vline(nx, ny, nh, T(2));
      for (let xx = nx + 3 * u; xx < nx + nw; xx += 3 * u) s.vline(xx, ny + 1, nh - 1, T(0));
    }
    for (let k = rnd.int(2, 5); k > 0; k--) { const lx = x + rnd.int(1, w - 2 - u); const ly = top + rnd.int(1, Math.max(1, Math.floor((h - done) / py) - 1)) * py - (D === 0 ? 1 : u); if (D === 0) s.px(lx, ly, { c: WHT[0], e: WHT[1] }); else s.rect(lx, ly, u, u >> 1 || 1, { c: WHT[1], e: WHT[2] }); }
    const jib = Math.round(Math.max(w * 0.9, 14 * u) * rnd.range(0.9, 1.3));
    crane(s, x + Math.round(w * rnd.range(0.3, 0.7)), top, rnd.int(10, 16) * u, jib, rnd.fork('k'), D, shift, out, rnd.chance(0.5));
    return;
  }
  shaft(s, x, yb - h, w, h, T, rnd.fork('s'), D, { mood });
  crown(s, x, yb - h, w, T, rnd.fork('c'), D, out);
  if (ads) hangAds(s, x, yb - h, w, h, rnd.fork('ad'), D);
  // a lit roof sign on its frame (mid, near)
  if (D > 0 && rnd.chance(0.3)) {
    const N = PAL[rnd.pick(AD_HUES)];
    const font = D === 2 ? FONT_BOLD : FONT_TINY;
    const word = rnd.pick(AD_WORDS.filter((t) => textSize(t, font).w <= w - 4));
    if (word) {
      const ts = textSize(word, font);
      const tx = x + ((w - ts.w) >> 1);
      const ty = yb - h - ts.h - 3 * u;
      for (let xx = tx; xx <= tx + ts.w; xx += 4 * u) s.vline(xx, ty + ts.h, 3 * u, T(2));
      s.hline(tx - 1, ty + ts.h + 1, ts.w + 2, T(2));
      s.text(word, tx, ty, { font, mat: { c: N[1], e: N[2] } });
    }
  }
}

/** A megablock: fused volumes of housing with lift cores, open sky decks and walkways. Foot on x .. x + w, row yb. */
function megablock(s, x, yb, w, h, rnd, D, shift, out) {
  const C = CLS[D];
  const u = C.u;
  const T = tones(D, shift);
  const n = Math.max(2, Math.round(w / (C.tw[1] * 0.6)));
  const vols = [];
  let cx = x;
  for (let k = 0; k < n && cx < x + w; k++) {
    const vw = k === n - 1 ? x + w - cx : Math.min(x + w - cx, Math.round((w / n) * rnd.range(0.8, 1.2)));
    vols.push({ x: cx, w: vw, h: Math.round(h * rnd.range(0.62, 1)) });
    cx += vw;
  }
  vols.forEach((v, k) => shaft(s, v.x, yb - v.h, v.w, v.h, T, rnd.fork('v' + k), D, { mood: 'homes', lit: rnd.range(0.2, 0.4), lw: k === 0 ? undefined : u }));
  // open sky decks: a dark slot through the block with a line of cold light at its back
  for (let k = rnd.int(1, 3); k > 0; k--) {
    const v = rnd.pick(vols);
    const dh = Math.max(2, 2 * u);
    const dy = yb - Math.round(v.h * rnd.range(0.3, 0.85));
    const dw = Math.round(v.w * rnd.range(0.4, 0.9));
    const dx = v.x + rnd.int(1, Math.max(1, v.w - dw - 1));
    s.rect(dx, dy, dw, dh, { c: C.R[0], e: 0 });
    s.hline(dx + 1, dy + dh - 1, dw - 2, { c: COOL[0], e: COOL[D === 0 ? 0 : 1] });
    if (D > 0) for (let xx = dx + 2 * u; xx < dx + dw - u; xx += 5 * u) s.vline(xx, dy, dh, T(1));
  }
  // lift cores that rise above the roofs, with a strip of stair light
  for (let k = 0; k < vols.length; k++) {
    if (!rnd.chance(0.7)) continue;
    const v = vols[k];
    const cw = Math.max(2, Math.min(v.w - 2, 3 * u));
    const ccx = v.x + rnd.int(1, Math.max(1, v.w - cw - 1));
    const ch = v.h + rnd.int(2, 6) * u;
    s.rect(ccx, yb - ch, cw, ch, T(2)).vline(ccx + cw - 1, yb - ch, ch, T(1)).hline(ccx, yb - ch, cw, T(3));
    for (let yy = yb - ch + 2 * u; yy < yb - u; yy += C.pitch[0]) if (rnd.chance(0.7)) s.rect(ccx + (cw >> 1), yy, 1, Math.max(1, u >> 1), { c: GRN[0], e: GRN[D === 0 ? 0 : 1] });
    if (rnd.chance(0.6)) beacon(s, ccx + (cw >> 1), yb - ch - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
  }
  vols.forEach((v, k) => crown(s, v.x, yb - v.h, v.w, T, rnd.fork('c' + k), D, out));
  // one large advert, walkway lines
  const big = vols.reduce((a, v) => (v.w * v.h > a.w * a.h ? v : a), vols[0]);
  if (D === 0) hangAds(s, big.x, yb - big.h, big.w, big.h, rnd.fork('ad'), D);
  else {
    const aw = Math.min(big.w - 2 * u, rnd.int(14 * u, 24 * u));
    const ah = Math.min(Math.round(big.h * 0.5), rnd.int(10 * u, 18 * u));
    if (aw >= 8 * u && ah >= 6 * u) advert(s, big.x + ((big.w - aw) >> 1), yb - big.h + rnd.int(2 * u, 6 * u), aw, ah, rnd.fork('ad'), D);
  }
}

/** A giant luminous advert on its own structure: columns, catwalks, a screen of w x sh. Foot on x .. x + w, row yb. */
function giantAd(s, x, yb, w, h, rnd, D, shift, out) {
  const T = tones(D, shift);
  const u = CLS[D].u;
  const sh = Math.round(h * rnd.range(0.42, 0.6));
  const top = yb - h;
  const legs = D === 0 ? [x + (w >> 2), x + w - (w >> 2) - 1] : [x + Math.round(w * 0.2), x + (w >> 1), x + Math.round(w * 0.8)];
  for (const lx of legs) { s.vline(lx, top + sh, h - sh, T(2)); if (D > 0) s.vline(lx + u, top + sh, h - sh, T(1)); }
  if (D > 0) for (let yy = top + sh + 3 * u; yy < yb - 2 * u; yy += 6 * u) { s.hline(legs[0], yy, legs[legs.length - 1] - legs[0] + u, T(1)); for (let k = 0; k < legs.length - 1; k++) s.line(legs[k], yy, legs[k + 1], Math.min(yb - 1, yy + 6 * u), T(1)); }
  s.rect(x - (D > 0 ? 1 : 0), top + sh, w + (D > 0 ? 2 : 0), Math.max(1, u), T(2));
  if (D === 2) for (let xx = x; xx < x + w; xx += 3) s.vline(xx, top + sh - 4, 4, T(2));
  s.rect(x, top, w, sh, T(0));
  advert(s, x + (D > 0 ? 1 : 0), top + (D > 0 ? 1 : 0), w - (D > 0 ? 2 : 0), sh - (D > 0 ? 2 : 0), rnd.fork('ad'), D);
  if (D > 0) for (let xx = x + 2 * u; xx < x + w - u; xx += 5 * u) s.vline(xx, top - 2 * u, 2 * u, T(2)).px(xx, top - 2 * u - 1, { c: WHT[0], e: WHT[1] });
  beacon(s, x + w - 1, top - (D === 0 ? 1 : 2 * u + 2), D, out);
}

// ---------------------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------------------

/** Slab -> Piece, the recorded beacons / smoke mouths become fx (those outside the sprite are dropped). */
function piece(b, out, info) {
  for (const f of out) if (f.x >= 0 && f.x < b.w && f.y >= 0 && f.y < b.h) b.fxAt(f.x, f.y, f.kind, 0);
  const p = b.done();
  p.info = info;
  return p;
}

/**
 * One tower. Anchor bottom-centre.
 * @param {number} seed
 * @param {{depth?: number|string, kind?: 'slab'|'stepped'|'twin'|'needle'|'frame', w?: number, h?: number,
 *          advert?: boolean, shift?: number, name?: string}} [o]
 *        w / h: size of the body (the sprite adds room for masts and cranes); shift: 1 = one tone hazier
 * @returns {Object} Piece (flat, pre-lit; fx: 'beacon')
 */
export function makeTower(seed, o = {}) {
  const rnd = new Rng(seed);
  const D = depthOf(o.depth);
  const C = CLS[D];
  const kind = o.kind || kindFor(rnd, D);
  const w = o.w || (kind === 'needle' ? rnd.int(C.tw[0] >> 1, C.tw[0]) : rnd.int(C.tw[0], C.tw[1]));
  const h = o.h || rnd.int(C.th[0], C.th[1]);
  const mx = kind === 'frame' ? Math.round(Math.max(w * 0.9, 14 * C.u) * 1.35) : 2 * C.u;
  const head = kind === 'frame' ? 22 * C.u : 16 * C.u;
  const b = new Slab(o.name || `torre-${C.key}-${kind}`, w + 2 * mx, h + head, { ax: 'center' });
  const out = [];
  tower(b.s, mx, b.h, w, h, rnd.fork('t'), D, o.shift || 0, out, { kind, advert: o.advert });
  return piece(b, out, { depth: C.key, kind });
}

/**
 * A megablock: a wall of fused housing volumes. Anchor bottom-centre.
 * @param {number} seed @param {{depth?: number|string, w?: number, h?: number, shift?: number, name?: string}} [o]
 * @returns {Object} Piece (flat, pre-lit; fx: 'beacon')
 */
export function makeMegablock(seed, o = {}) {
  const rnd = new Rng(seed);
  const D = depthOf(o.depth);
  const C = CLS[D];
  const w = o.w || rnd.int(C.tw[1] * 2, C.tw[1] * 3);
  const h = o.h || rnd.int(Math.round(C.th[0] * 0.9), Math.round(C.th[1] * 0.7));
  const b = new Slab(o.name || `megabloque-${C.key}`, w, h + 16 * C.u, { ax: 'center' });
  const out = [];
  megablock(b.s, 0, b.h, w, h, rnd.fork('m'), D, o.shift || 0, out);
  return piece(b, out, { depth: C.key });
}

/**
 * A giant luminous advert on its own steel structure. Anchor bottom-centre.
 * @param {number} seed @param {{depth?: number|string, w?: number, h?: number, shift?: number, name?: string}} [o]
 * @returns {Object} Piece (flat, pre-lit; fx: 'beacon')
 */
export function makeGiantAd(seed, o = {}) {
  const rnd = new Rng(seed);
  const D = depthOf(o.depth);
  const C = CLS[D];
  const w = o.w || rnd.int(18 * C.u, 34 * C.u);
  const h = o.h || rnd.int(Math.round(C.th[0] * 0.7), Math.round(C.th[0] * 1.3));
  const b = new Slab(o.name || `anuncio-gigante-${C.key}`, w + 4, h + 3 * C.u + 4, { ax: 'center' });
  const out = [];
  giantAd(b.s, 2, b.h, w, h, rnd.fork('g'), D, o.shift || 0, out);
  return piece(b, out, { depth: C.key });
}

/**
 * A group of industrial chimneys with warning bands and lights. Anchor bottom-centre.
 * @param {number} seed @param {{depth?: number|string, n?: number, h?: number, shift?: number, name?: string}} [o]
 * @returns {Object} Piece (flat, pre-lit; fx: 'beacon', 'smoke')
 */
export function makeChimneys(seed, o = {}) {
  const rnd = new Rng(seed);
  const D = depthOf(o.depth);
  const C = CLS[D];
  const n = Math.max(1, Math.min(4, o.n || rnd.int(1, 3)));
  const h = o.h || rnd.int(Math.round(C.th[0] * 0.8), Math.round(C.th[1] * 0.75));
  const bw = Math.max(3, Math.round(h * 0.085));
  const pitch = bw + rnd.int(2, 6) * C.u;
  const w = n * pitch + 6 * C.u;
  const b = new Slab(o.name || `chimeneas-${C.key}`, w, h + 4 * C.u, { ax: 'center' });
  const out = [];
  const T = tones(D, o.shift || 0);
  for (let k = 0; k < n; k++) chimney(b.s, 3 * C.u + (pitch >> 1) + k * pitch, b.h, Math.round(h * (k === 0 ? 1 : rnd.range(0.7, 1))), bw, rnd.fork('c' + k), D, o.shift || 0, out);
  // the plant at their feet
  const ph = rnd.int(3, 6) * C.u;
  shaft(b.s, 0, b.h - ph, w, ph, T, rnd.fork('p'), D, { mood: 'offices', lit: 0.2, lw: C.u });
  return piece(b, out, { depth: C.key });
}

/**
 * A tower crane. Anchor: the foot of the mast.
 * @param {number} seed
 * @param {{depth?: number|string, h?: number, jib?: number, side?: 'left'|'right', shift?: number, name?: string}} [o]
 *        side: where the jib points
 * @returns {Object} Piece (flat, pre-lit; fx: 'beacon')
 */
export function makeCrane(seed, o = {}) {
  const rnd = new Rng(seed);
  const D = depthOf(o.depth);
  const C = CLS[D];
  const h = o.h || rnd.int(Math.round(C.th[0] * 0.8), Math.round(C.th[1] * 0.8));
  const jib = o.jib || Math.round(h * rnd.range(0.45, 0.7));
  const left = o.side ? o.side === 'left' : rnd.chance(0.5);
  const cj = Math.round(jib * 0.34) + 3 * C.u;
  const w = jib + cj + 4 * C.u;
  const x = (left ? jib : cj) + 2 * C.u;
  const b = new Slab(o.name || `grua-${C.key}`, w, h + 6 * C.u + 4, { ax: x });
  const out = [];
  crane(b.s, x, b.h, h, jib, rnd.fork('k'), D, o.shift || 0, out, left);
  return piece(b, out, { depth: C.key });
}

/**
 * A strip of city for one unlit layer: a hazier back row of towers, megablocks, chimneys, cranes and giant
 * adverts, a darker front row, and a band of low roofs in front. With `wrap` (default) the strip tiles
 * horizontally. Anchor bottom-left; the bottom row is the layer's ground line (v = 0).
 * @param {number} seed
 * @param {{depth?: number|string, w?: number, h?: number, density?: number, wrap?: boolean, megablocks?: boolean,
 *          chimneys?: boolean, cranes?: boolean, adverts?: boolean, lowrise?: boolean, name?: string}} [o]
 *        w: 128 .. 2048 (default 1024); h: height of the tallest towers (default by class: 190 / 280 / 380);
 *        density 0 .. 1 (default 0.75)
 * @returns {Object} Piece (flat, pre-lit; fx: 'beacon', 'smoke'; info: { depth, wrap })
 */
export function makeSkyline(seed, o = {}) {
  const rnd = new Rng(seed);
  const D = depthOf(o.depth);
  const C = CLS[D];
  const u = C.u;
  const w = Math.max(128, Math.min(2048, Math.round(o.w || 1024)));
  const hMax = o.h || C.th[1];
  const head = 18 * u;
  const H = hMax + head;
  const density = o.density === undefined ? 0.75 : Math.max(0, Math.min(1, o.density));
  const wrap = o.wrap !== false;
  const b = new Slab(o.name || 'horizonte-' + C.key, w, H);
  const s = b.s;
  const out = [];
  const on = (k) => o[k] !== false;
  for (const row of [1, 0]) {
    let x = rnd.int(-C.tw[0], 0);
    let i = 0;
    while (x < w) {
      const label = `r${row}n${i++}`;
      const r = rnd.fork(label + 'p');
      const q = r.next();
      const hk = (row ? 1 : 0.72) * hMax;
      let tw;
      let paint;
      if (q < (D === 0 ? 0.2 : 0.11) && on('megablocks')) {
        tw = r.int(Math.round(C.tw[1] * 1.6), Math.round(C.tw[1] * 2.8));
        const th = Math.round(hk * r.range(0.35, 0.62));
        paint = (px) => megablock(s, px, H, tw, th, rnd.fork(label), D, row, out);
      } else if (q < 0.27 && D < 2 && on('chimneys') && r.chance(0.35)) {
        const n = r.int(1, 3);
        const th = Math.round(hk * r.range(0.4, 0.75));
        const bw = Math.max(3, Math.round(th * 0.085));
        const pitch = bw + r.int(2, 5) * u;
        tw = n * pitch;
        paint = (px) => { for (let k = 0; k < n; k++) chimney(s, px + (pitch >> 1) + k * pitch, H, Math.round(th * (k ? 0.82 : 1)), bw, rnd.fork(label + k), D, row, out); };
      } else if (q < 0.33 && on('cranes') && r.chance(0.5)) {
        const th = Math.round(hk * r.range(0.45, 0.8));
        const jib = Math.round(th * r.range(0.4, 0.6));
        const left = r.chance(0.5);
        tw = Math.round(jib * 0.5);
        paint = (px) => crane(s, px + (tw >> 1), H, th, jib, rnd.fork(label), D, row, out, left);
      } else if (q < 0.4 && D > 0 && on('adverts') && r.chance(0.6)) {
        tw = r.int(16 * u, 30 * u);
        const th = Math.round(hk * r.range(0.35, 0.6));
        paint = (px) => giantAd(s, px, H, tw, th, rnd.fork(label), D, row, out);
      } else {
        const kind = kindFor(r, D);
        tw = kind === 'needle' ? r.int(C.tw[0] >> 1, C.tw[0]) : r.int(C.tw[0], C.tw[1]);
        const th = Math.round(hk * r.range(kind === 'needle' ? 0.7 : 0.38, 1));
        paint = (px) => tower(s, px, H, tw, th, rnd.fork(label), D, row, out, { kind, advert: on('adverts') ? undefined : false });
      }
      paint(x);
      if (wrap && x + tw + 40 * u > w) paint(x - w);
      if (wrap && x - 40 * u < 0) paint(x + w);
      const loose = row ? 1.15 - density : 1.6 - density;
      x += tw + r.int(row ? 0 : Math.round(C.tw[0] * 0.2), Math.max(1, Math.round(C.tw[1] * loose * 0.8)));
    }
  }
  // the low roofs in front: they hide the feet of the towers and close the horizon
  if (on('lowrise')) {
    const T = tones(D, 0);
    let x = rnd.int(-10 * u, 0);
    let i = 0;
    while (x < w) {
      const label = 'low' + i++;
      const r = rnd.fork(label + 'p');
      const lw = r.int(8 * u, 26 * u);
      const lh = r.int(2, 6) * C.pitch[1] + 2 * u;
      const paint = (px) => { const rr = rnd.fork(label); shaft(s, px, H - lh, lw, lh, T, rr, D, { mood: 'homes', lit: rr.range(0.06, 0.2), lw: u }); crown(s, px, H - lh, lw, T, rr.fork('c'), D, out); };
      paint(x);
      if (wrap && x + lw + 12 * u > w) paint(x - w);
      if (wrap && x - 12 * u < 0) paint(x + w);
      x += lw + (r.chance(0.2) ? r.int(1, 4) * u : 0);
    }
  }
  return piece(b, out, { depth: C.key, wrap });
}

// ---------------------------------------------------------------------------------------------------------
// The elevated railway
// ---------------------------------------------------------------------------------------------------------

/**
 * A stretch of elevated railway: hammerhead piers, box girder, noise barrier, catenary masts and wires, signal
 * lights, lamps under the deck. Tiles horizontally (the width is rounded to whole spans). Anchor bottom-left.
 * info.railY = height of the rail above the bottom row: put a makeTrain piece there, drawn BEFORE (behind)
 * the viaduct so that the barrier and the masts pass in front of it.
 * @param {number} seed
 * @param {{depth?: number|string, w?: number, h?: number, name?: string}} [o]
 *        depth: 'mid' or 'near' (default); w default 512; h: height of the rail (default 120 near / 70 mid)
 * @returns {Object} Piece (flat, pre-lit; info: { depth, span, railY, wrap: true })
 */
export function makeViaduct(seed, o = {}) {
  const rnd = new Rng(seed);
  const D = Math.max(1, depthOf(o.depth === undefined ? 2 : o.depth));
  const C = CLS[D];
  const u = C.u;
  const near = D === 2;
  const span = near ? 128 : 64;
  const n = Math.max(1, Math.round((o.w || 512) / span));
  const w = n * span;
  const deckH = o.h || (near ? 120 : 70);
  const mastH = near ? 30 : 16;
  const H = deckH + mastH + 3;
  const b = new Slab(o.name || `viaducto-${C.key}`, w, H);
  const s = b.s;
  const T = tones(D, 0);
  const ry = H - deckH;
  const gd = near ? 11 : 6;
  const pw = near ? 14 : 7;
  const SOD = AMB;
  for (let k = 0; k < n; k++) {
    const cx = k * span + (span >> 1);
    const r = rnd.fork('p' + k);
    s.poly([cx - Math.round(pw * 1.7), ry + gd, cx + Math.round(pw * 1.7), ry + gd, cx + (pw >> 1), ry + gd + pw, cx - (pw >> 1), ry + gd + pw], T(1));
    s.line(cx - Math.round(pw * 1.7), ry + gd, cx - (pw >> 1), ry + gd + pw, T(2));
    s.rect(cx - (pw >> 1), ry + gd + pw - 1, pw, H - ry - gd - pw + 1, T(1));
    s.vline(cx - (pw >> 1), ry + gd + pw, H - ry - gd - pw, T(2)).vline(cx + (pw >> 1) - 1 + (pw & 1), ry + gd + pw, H - ry - gd - pw, T(0));
    if (near) {
      s.vline(cx - (pw >> 1) + 1, ry + gd + pw, H - ry - gd - pw, T(2));
      // a drain pipe, stains, something pasted at street level, the lamp under the cap
      s.vline(cx + 3, ry + gd + 2, H - ry - gd - 2, T(0));
      for (let j = r.int(1, 3); j > 0; j--) s.vline(cx - 4 + r.int(0, 6), ry + gd + pw + r.int(0, 20), r.int(6, 22), T(0));
      if (r.chance(0.7)) { const py = H - r.int(16, 34); s.rect(cx - 5, py, 7, 9, T(3)).hline(cx - 4, py + 2, 5, T(1)).hline(cx - 4, py + 5, 4, T(1)); }
    }
    s.rect(cx - u, ry + gd + pw + 1, 2 * u, Math.max(1, u >> 1), { c: SOD[1], e: SOD[2] });
    if (near) s.rect(cx - 5, ry + gd + pw + 3, 10, 12, T(2)).rect(cx - 3, ry + gd + pw + 3, 6, 6, T(3));
  }
  // girder: soffit shadow, pipes, joints over the piers
  s.rect(0, ry, w, gd, T(1)).hline(0, ry, w, T(3)).hline(0, ry + gd - 1, w, T(0));
  if (near) { s.hline(0, ry + 3, w, T(2)); s.hline(0, ry + gd - 4, w, T(0)); for (let x = 0; x < w; x += 16) s.px(x, ry + gd - 3, T(2)); }
  for (let k = 0; k < n; k++) s.vline(k * span + (span >> 1), ry + 1, gd - 2, T(0));
  // noise barrier
  const ph = near ? 6 : 3;
  s.rect(0, ry - ph, w, ph, T(2)).hline(0, ry - ph, w, T(3));
  for (let x = 0; x < w; x += near ? 16 : 8) s.vline(x, ry - ph + 1, ph - 1, T(1));
  if (near) for (let x = 3; x < w; x += 16) s.rect(x, ry - ph + 2, 10, 2, T(1));
  // catenary: masts with arms, contact wire, sagging messenger wire
  const half = span >> 1;
  const wy = ry - ph - mastH + (near ? 9 : 5);
  for (let x = half >> 1; x < w; x += half) {
    s.vline(x, ry - ph - mastH, mastH, T(2));
    if (near) s.vline(x + 1, ry - ph - mastH + 4, mastH - 4, T(1));
    s.hline(x, ry - ph - mastH + (near ? 3 : 1), near ? 14 : 7, T(2));
    s.line(x, ry - ph - mastH + (near ? 9 : 5), x + (near ? 12 : 6), ry - ph - mastH + (near ? 3 : 1), T(1));
    s.rect(x + (near ? 12 : 6), ry - ph - mastH + (near ? 4 : 2), near ? 2 : 1, near ? 4 : 2, T(0));
  }
  s.hline(0, wy + (near ? 3 : 2), w, T(1));
  for (let x = (half >> 1) - half; x < w; x += half) s.sag(x + (near ? 13 : 6), wy, x + half + (near ? 13 : 6), wy, near ? 3 : 2, T(1));
  // signals: one mast carries a red and a green lamp
  const sx = (half >> 1) + rnd.int(0, n * 2 - 1) * half;
  s.rect(sx - (near ? 3 : 2), ry - ph - (near ? 16 : 9), near ? 3 : 2, near ? 9 : 5, T(0));
  s.rect(sx - (near ? 3 : 2), ry - ph - (near ? 15 : 8), near ? 3 : 2, near ? 3 : 1, { c: PAL.neonRed[1], e: PAL.neonRed[2] });
  s.rect(sx - (near ? 3 : 2), ry - ph - (near ? 11 : 6), near ? 3 : 2, near ? 3 : 1, { c: PAL.neonGreenOff[0], e: 0 });
  // a lightbox hung on the barrier
  if (rnd.chance(0.8)) {
    const aw = near ? rnd.int(48, 76) : rnd.int(22, 34);
    const ah = near ? 15 : 7;
    const k = rnd.int(0, n - 1);
    advert(s, k * span + ((span - aw) >> 1) + (rnd.chance(0.5) ? span >> 1 : 0) - (span >> 2), ry + 1 - (near ? 2 : 1), aw, ah, rnd.fork('ad'), D);
  }
  const p = b.done();
  p.info = { depth: C.key, span, railY: deckH, wrap: true };
  return p;
}

const DESTINOS = [toGlyphs('NORTE'), toGlyphs('FERIA'), 'L3', toGlyphs('SUR'), toGlyphs('RIO'), 'L7 A'];

/**
 * A commuter train with lit windows, seen from the side, for a makeViaduct of the same depth. Painted running
 * to the right; `side: 'left'` mirrors it. Anchor bottom-left = on the rail.
 * @param {number} seed
 * @param {{depth?: number|string, cars?: number, side?: 'left'|'right', name?: string}} [o]  cars 1 .. 8 (default 4)
 * @returns {Object} Piece (flat, pre-lit)
 */
export function makeTrain(seed, o = {}) {
  const rnd = new Rng(seed);
  const D = Math.max(1, depthOf(o.depth === undefined ? 2 : o.depth));
  const C = CLS[D];
  const near = D === 2;
  const cars = Math.max(1, Math.min(8, o.cars || 4));
  const cw = near ? 108 : 54;
  const ch = near ? 24 : 12;
  const gap = near ? 3 : 2;
  const uh = near ? 5 : 3;
  const roof = near ? 9 : 5;
  const w = cars * cw + (cars - 1) * gap;
  const H = ch + uh + roof;
  const left = o.side === 'left';
  const t = new Slab('t', w, H);
  const s = t.s;
  const R = C.R;
  const body = { c: R[3], e: 0 };
  const hi = { c: R[4], e: 0 };
  const lo = { c: R[2], e: 0 };
  const dk = { c: R[0], e: 0 };
  const N = PAL[rnd.pick(['neonAmber', 'neonCyan', 'neonRed', 'neonGreen', 'neonMagenta'])];
  const stripe = { c: dim(N[1], 0.55), e: 0 };
  const WL = rnd.pick([WHT, WHT, GRN, WARM]);
  const y0 = roof;
  for (let k = 0; k < cars; k++) {
    const x = k * (cw + gap);
    const r = rnd.fork('c' + k);
    const front = k === cars - 1;
    const back = k === 0;
    s.rect(x, y0, cw, ch, body);
    if (front) { const nose = near ? 12 : 6; s.poly([x + cw - nose, y0, x + cw, y0 + (ch >> 1), x + cw, y0], { erase: true }); s.line(x + cw - nose, y0, x + cw - 1, y0 + (ch >> 1), hi); }
    if (back) { const nose = near ? 6 : 3; s.poly([x, y0, x + nose, y0, x, y0 + (ch >> 1)], { erase: true }); }
    s.hline(x + (back ? (near ? 6 : 3) : 0), y0, cw - (front ? (near ? 12 : 6) : 0) - (back ? (near ? 6 : 3) : 0), hi);
    s.rect(x, y0 + ch - (near ? 5 : 2), cw, near ? 5 : 2, lo).hline(x, y0 + ch - (near ? 6 : 3), cw, stripe);
    if (near) s.hline(x, y0 + ch - 7, cw, stripe);
    // windows and doors
    const wy = y0 + (near ? 5 : 3);
    const wh = near ? 9 : 4;
    const ww = near ? 9 : 4;
    const pitch = near ? 12 : 6;
    const doors = [Math.round(cw * 0.22), Math.round(cw * 0.72)];
    for (let xx = x + (near ? 7 : 4); xx < x + cw - (front ? (near ? 22 : 11) : near ? 7 : 4) - ww; xx += pitch) {
      const isDoor = doors.some((d) => Math.abs(xx - x - d) < pitch / 2);
      if (isDoor) {
        s.rect(xx - 1, wy - (near ? 2 : 1), ww + 2, ch - (near ? 6 : 3), lo).vline(xx + (ww >> 1), wy - (near ? 2 : 1), ch - (near ? 6 : 3), dk);
        s.rect(xx, wy, (ww >> 1) - (near ? 1 : 0), wh - (near ? 2 : 1), { c: WL[0], e: WL[1] }).rect(xx + (ww >> 1) + 1, wy, (ww >> 1) - (near ? 1 : 0), wh - (near ? 2 : 1), { c: WL[0], e: WL[1] });
        continue;
      }
      s.rect(xx, wy, ww, wh, { c: WL[0], e: WL[r.chance(0.8) ? 2 : 1] });
      if (near) {
        if (r.chance(0.55)) { const hx = xx + r.int(1, ww - 4); s.rect(hx, wy + wh - 4, 4, 4, dk).rect(hx + 1, wy + wh - 6, 2, 2, dk); }
        if (r.chance(0.25)) s.vline(xx + r.int(1, ww - 2), wy, 3, dk);
        s.hline(xx, wy, ww, { c: WL[0], e: WL[3] });
      } else if (r.chance(0.4)) s.px(xx + r.int(0, ww - 1), wy + wh - 1, dk);
    }
    // cab
    if (front) {
      const cx0 = x + cw - (near ? 21 : 10);
      s.poly([cx0, wy, cx0 + (near ? 9 : 4), wy, cx0 + (near ? 15 : 7), wy + wh, cx0, wy + wh], { c: COOL[0], e: COOL[0] });
      s.rect(x + cw - (near ? 3 : 2), y0 + ch - (near ? 10 : 5), near ? 3 : 2, near ? 3 : 2, { c: WHT[2], e: WHT[3] });
      if (near) s.rect(cx0 - 30, wy - 1, 27, 8, lo).rect(cx0 - 29, wy, 25, 7, dk);
    }
    if (back) s.rect(x, y0 + ch - (near ? 10 : 5), near ? 2 : 1, near ? 3 : 2, { c: PAL.neonRed[1], e: PAL.neonRed[2] });
    // roof gear, underframe
    for (let j = r.int(1, 3), rx = x + r.int(8, 20) * (near ? 2 : 1) / 2; j > 0 && rx < x + cw - (near ? 30 : 15); j--, rx += r.int(near ? 20 : 10, near ? 36 : 18)) s.rect(Math.round(rx), y0 - (near ? 3 : 2), near ? 14 : 7, near ? 3 : 2, lo).hline(Math.round(rx), y0 - (near ? 3 : 2), near ? 14 : 7, body);
    if (k % 2 === 1 || cars === 1) { const px0 = x + (cw >> 1); s.line(px0 - (near ? 8 : 4), y0 - 1, px0, y0 - roof + 1, lo).line(px0, y0 - roof + 1, px0 + (near ? 8 : 4), y0 - 1, lo).hline(px0 - (near ? 5 : 3), y0 - roof, near ? 11 : 6, body); }
    s.rect(x + 2, y0 + ch, cw - 4, uh - 1, dk);
    for (const bx of [x + Math.round(cw * 0.16), x + Math.round(cw * 0.8)]) { s.rect(bx - (near ? 9 : 5), y0 + ch, near ? 18 : 10, uh, dk); for (const d of [-1, 1]) s.rect(bx + d * (near ? 5 : 3) - (near ? 2 : 1), y0 + ch + uh - (near ? 4 : 2), near ? 4 : 2, near ? 4 : 2, lo); }
    if (!front) s.rect(x + cw, y0 + (near ? 4 : 2), gap, ch - (near ? 6 : 3), dk);
  }
  const b = new Slab(o.name || `tren-${C.key}`, w, H);
  b.s.blit(s, 0, 0, left ? { flipX: true } : {});
  if (near) {
    // the destination blind reads the right way round whatever the direction
    const mid = w - 21 - 30 + 13;
    const word = rnd.pick(DESTINOS.filter((d) => textSize(d, FONT_TINY).w <= 23));
    b.s.text(word, left ? w - 1 - mid : mid, roof + 6, { font: FONT_TINY, mat: { c: AMB[1], e: AMB[2] }, align: 'center' });
  }
  const p = b.done();
  p.info = { depth: C.key, cars, facing: left ? 'left' : 'right' };
  return p;
}
