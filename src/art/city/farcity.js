// AZAHAR - city kit, the FAR CITY in depth: strips of towers for the baked, UNLIT far rows (z 560 .. 5000), with
// as many building shapes as a cyberpunk skyline has and facades where no two stretches are alike.
//
// Same rules as skyline.js: painted in final night colours on the PAL.night* ramps, everything lit is EMISSION,
// every texel on level 0 (one flat slice per sprite), baked by market.js into the atlas of its row and hazed there.
// Same three depth classes: 0 'far' (storeys of 3-4 px, a window is a dot), 1 'mid' (6-8 px), 2 'near' (15-19 px).
//
//   SHAPES   slab, setback (wedding cake), cantilever (a wider top on struts), podium + slab, twin with skybridges,
//            stack (boxes grown onto a core), hive (capsules), skeleton (bare frame and its crane), old walk-up,
//            megastructure (inner streets, arches), round tower, slanted top, screen tower, needle; crowns of water
//            tanks, antenna masts, dishes, roof billboards, lit bands, helipads, shacks with laundry
//   FACADES  every volume is cut into ZONES of storeys, each with its own cladding and window type (punched, wide,
//            pairs, slots, ribbon, balconies, loggias, curtain wall, small, round) and every window has its own
//            STATE: dark, reflecting the neon, shutter down or half down, venetian blind, coloured curtains, a room
//            with a person, two people, a TV, a lamp or plants, an office, a neon room, broken, boarded up, behind
//            bars; AC boxes, pots, laundry lines, cages; whole dark floors, fully lit office floors, plant floors
//   DEPTH    the back row of a strip one tone hazier with dimmer light; less detail the farther the class
//
// Pieces: makeFarStrip (a strip of city for one far row) and makeFarTower (one landmark). fx: 'beacon' (aircraft
// warning lights, as skyline.js) and 'flicker' { x, y, w, h, rgb } = a lit window the scene may blink by laying a
// small emissive card on it with a shared flicker driver (no light, no extra draw call).

import { PAL } from '../palette.js';
import { hash2, valueNoise2, mix } from '../pix.js';
import { FONT_TINY, FONT_SMALL, FONT_BOLD, toGlyphs } from '../font.js';
import { Rng, Slab, dim, textSize } from './core.js';
import { createSpriteData } from '../spritedata.js';
import { washGlow } from './fixtures.js';

const CLS = [
  { key: 'far', R: PAL.nightFar, FH: [3, 4], col: [3, 4], u: 1 },
  { key: 'mid', R: PAL.nightMid, FH: [6, 8], col: [5, 7], u: 2 },
  { key: 'near', R: PAL.nightNear, FH: [15, 19], col: [12, 17], u: 4 },
];
const DEPTHS = ['far', 'mid', 'near'];
const depthOf = (d) => (typeof d === 'string' ? Math.max(0, DEPTHS.indexOf(d)) : Math.max(0, Math.min(2, d === undefined ? 1 : Math.round(d))));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Tone i of the class ramp, `shift` tones hazier. */
const tones = (D, shift) => { const R = CLS[D].R; return (i) => ({ c: R[clamp(i + shift, 0, 4)], e: 0 }); };

// light of a window: PAL ramps [dark, mid, bright, hot]
const WL = {
  warm: PAL.winWarm, amber: PAL.winAmber, cool: PAL.winCool, green: PAL.winGreen, magenta: PAL.winMagenta,
  white: PAL.neonWhite, cyan: PAL.neonCyan, violet: PAL.neonViolet, red: PAL.neonRed,
};
const NEONS = ['neonMagenta', 'neonCyan', 'neonAmber', 'neonViolet', 'neonBlue', 'neonRed', 'neonGreen'];
// curtains and cloth (backlit when the room is on)
const CLOTH = ['#a8323c', '#2f8c86', '#c44d8a', '#c79a3a', '#6a4cb0', '#3d6fb8', '#d0683a', '#5e8c3a'];
const cloth = (n) => CLOTH[((Math.round(n) % CLOTH.length) + CLOTH.length) % CLOTH.length];
const WOOD = ['#2a1d18', '#3a281e', '#4a3525'];

/**
 * Moods of a building: light colours of its rooms, the weights of the lit states and of the dark states, the share
 * of dark floors and of fully lit floors.
 */
const MOODS = {
  homes: { col: ['warm', 'warm', 'warm', 'amber', 'amber', 'cool', 'green', 'magenta'], lit: { room: 30, curtain: 16, blind: 9, half: 9, tv: 8, neon: 3 }, dark: { dark: 38, reflect: 14, shut: 18, grille: 6, broken: 2, boarded: 2 }, darkF: 0.06, allF: 0 },
  poor: { col: ['warm', 'amber', 'amber', 'green', 'cool', 'warm'], lit: { room: 26, curtain: 10, half: 12, tv: 10, blind: 4, neon: 3 }, dark: { dark: 26, shut: 20, grille: 16, broken: 10, boarded: 12, reflect: 4 }, darkF: 0.1, allF: 0 },
  offices: { col: ['white', 'white', 'cool', 'cool', 'green'], lit: { office: 60, blind: 16, neon: 3 }, dark: { dark: 40, reflect: 30, blind: 4 }, darkF: 0.16, allF: 0.22 },
  hotel: { col: ['warm', 'amber', 'warm', 'magenta', 'violet'], lit: { curtain: 34, room: 14, blind: 12, tv: 12, half: 6, neon: 6 }, dark: { dark: 30, reflect: 22, shut: 6 }, darkF: 0.04, allF: 0.05 },
  neon: { col: ['magenta', 'cyan', 'violet', 'magenta', 'warm', 'red'], lit: { neon: 30, room: 14, curtain: 12, tv: 10, blind: 4, half: 6 }, dark: { dark: 28, reflect: 26, shut: 8, grille: 6 }, darkF: 0.06, allF: 0.04 },
};
const MOOD_KEYS = ['homes', 'homes', 'poor', 'offices', 'hotel', 'neon', 'homes', 'poor', 'offices'];

/** Pick a key of a weight table with u in 0..1. */
function weighted(tab, u) {
  let tot = 0;
  for (const k in tab) tot += tab[k];
  let a = u * tot;
  for (const k in tab) { a -= tab[k]; if (a < 0) return k; }
  return Object.keys(tab)[0];
}

/** An aircraft warning light at (x, y); recorded in `out` as a 'beacon'. */
function beacon(s, x, y, D, out, N = PAL.neonRed) {
  if (D === 0) s.px(x, y, { c: N[1], e: N[2] });
  else if (D === 1) s.rect(x, y, 2, 2, { c: N[1], e: N[2] });
  else s.rect(x - 1, y, 3, 3, { c: N[1], e: N[2] }).px(x, y + 1, { c: N[2], e: N[3] });
  out.push({ x: x + (D === 1 ? 1 : 0.5), y: y + (D === 0 ? 0.5 : 1.5), kind: 'beacon' });
}

// ---------------------------------------------------------------------------------------------------------
// One window, by state
// ---------------------------------------------------------------------------------------------------------

/**
 * A near-class window (D 2) with its top-left at (x, y), ww x wh, in state `st`. W: its light ramp; T: tones;
 * h: a hash 0..1 of this window (its details); N: the neon ramp of the street that the glass reflects.
 */
function window2(s, x, y, ww, wh, st, W, T, h, N, out) {
  const R0 = T(0).c;
  const sil = { c: R0, e: dim(W[0], 0.3) };                       // a silhouette against the light
  const lit = (k) => ({ c: W[0], e: W[clamp(k, 0, 3)] });
  const hk = (n) => hash2(Math.floor(h * 1e6), n, 77);            // more hashes of this window
  const room = () => {
    s.rect(x, y, ww, wh, lit(1));
    // the lamp's pool of light high on one side, the floor in shadow
    const lx = hk(1) < 0.5 ? x : x + (ww >> 1);
    s.rect(lx, y, Math.max(2, (ww + 1) >> 1), Math.max(2, Math.round(wh * 0.55)), lit(2));
    s.hline(x, y + wh - 1, ww, lit(0));
  };
  switch (st) {
    case 'reflect': {
      s.rect(x, y, ww, wh, T(0));
      // the neon of the street sliding down the glass
      for (let j = 0; j < wh; j++) {
        const k = 1 - j / wh;
        s.hline(x, y + j, ww, { c: mix(R0, N[0], 0.5 * k), e: dim(N[1], 0.34 * k * k) });
      }
      if (hk(36) < 0.3) s.line(x + Math.round(ww * 0.7), y, x + Math.round(ww * 0.2), y + wh - 1, { c: mix(R0, N[1], 0.4), e: dim(N[2], 0.3) });
      break;
    }
    case 'shut': case 'grille': case 'broken': case 'boarded': case 'dark': {
      const g = hk(34);
      s.rect(x, y, ww, wh, { c: mix(R0, '#26345e', 0.3 + 0.3 * g), e: 0 });
      if (wh > 3) s.rect(x, y, ww, Math.max(1, Math.round(wh * (0.2 + 0.3 * hk(35)))), { c: mix(R0, '#3c4c7c', 0.45), e: 0 });
      if (st === 'shut') {
        const m = hk(2) < 0.5 ? T(2) : T(1);
        s.rect(x, y, ww, wh, m);
        for (let yy = y + 1; yy < y + wh; yy += 2) s.hline(x, yy, ww, T(hk(2) < 0.5 ? 1 : 0));
        if (hk(3) < 0.25) s.rect(x + 1, y + wh - 3, Math.max(2, ww - 3), 2, { c: mix(T(1).c, PAL[NEONS[(hk(4) * NEONS.length) | 0]][0], 0.5), e: 0 });   // a tag
      } else if (st === 'grille') {
        if (hk(5) < 0.4) { s.rect(x, y, ww, wh, lit(0)); s.rect(x, y, ww, wh >> 1, lit(1)); }
        for (let xx = x + 1; xx < x + ww; xx += 2) s.vline(xx, y, wh, T(3));
        s.hline(x, y + (wh >> 1), ww, T(3));
      } else if (st === 'broken') {
        const cx = x + 1 + Math.floor(hk(6) * (ww - 2)), cy = y + 1 + Math.floor(hk(7) * (wh - 2));
        s.line(cx, cy, x, y + Math.floor(hk(8) * wh), T(3)).line(cx, cy, x + ww - 1, y + Math.floor(hk(9) * wh), T(3)).line(cx, cy, x + Math.floor(hk(10) * ww), y + wh - 1, T(3));
        s.rect(cx - 1, cy - 1, 3, 2, { c: '#05040a', e: 0 });
      } else if (st === 'boarded') {
        for (let yy = y; yy < y + wh; yy += 3) s.rect(x, yy, ww, 2, { c: WOOD[(hk(yy) * 3) | 0], e: 0 });
        s.line(x, y + wh - 1, x + ww - 1, y, { c: WOOD[2], e: 0 });
      } else if (hk(11) < 0.3) s.rect(x, y, Math.max(2, ww >> 2), wh, T(1));        // a curtain left drawn in the dark
      break;
    }
    case 'office': {
      s.rect(x, y, ww, wh, lit(1));
      s.hline(x, y, ww, lit(3));
      if (wh > 6) s.hline(x, y + 2, ww, lit(2));
      s.rect(x, y + wh - 3, ww, 2, sil);
      for (let xx = x + 1; xx < x + ww - 2; xx += 4) if (hk(xx) < 0.6) s.rect(xx, y + wh - 5, 2, 2, { c: PAL.winCool[1], e: PAL.winCool[3] });
      break;
    }
    case 'neon': {
      const C = PAL[NEONS[(hk(12) * NEONS.length) | 0]];
      s.rect(x, y, ww, wh, { c: dim(C[0], 0.6), e: dim(C[1], 0.55) });
      const yy = y + 1 + Math.floor(hk(13) * Math.max(1, wh - 4));
      if (hk(14) < 0.5) s.hline(x + 1, yy, ww - 2, { c: C[2], e: C[3] }).vline(x + 1, yy, Math.min(3, wh - (yy - y) - 1), { c: C[2], e: C[3] });
      else s.rect(x + (ww >> 1) - 1, yy, 3, 3, { c: C[2], e: C[3] }).px(x + (ww >> 1), yy + 1, { c: C[1], e: C[2] });
      if (hk(15) < 0.5) s.rect(x + 1 + Math.floor(hk(16) * Math.max(1, ww - 4)), y + wh - 5, 3, 5, sil);
      break;
    }
    case 'tv': {
      const C = PAL.winCool;
      s.rect(x, y, ww, wh, { c: dim(C[0], 0.5), e: dim(C[1], 0.5) });
      const tx = x + 1 + Math.floor(hk(17) * Math.max(1, ww - 5));
      s.rect(tx, y + wh - 6, Math.min(4, ww - 2), 3, { c: C[2], e: C[3] });
      if (ww > 6) s.rect(x + ww - 3 - (tx > x + (ww >> 1) ? ww - 5 : 0), y + wh - 5, 2, 5, sil).rect(x + ww - 3 - (tx > x + (ww >> 1) ? ww - 5 : 0), y + wh - 7, 2, 2, sil);
      break;
    }
    default: {
      room();
      // what is in the room
      const q = hk(18);
      if (q < 0.34 && ww > 5) {                                          // a person (sometimes two)
        const px = x + 1 + Math.floor(hk(19) * (ww - 4));
        const tall = Math.min(wh - 2, 6 + Math.floor(hk(20) * 3));
        s.rect(px, y + wh - tall, 3, tall, sil).rect(px, y + wh - tall - 2, 2, 2, sil);
        if (hk(21) < 0.35 && ww > 9) { const qx = px + (px - x > ww / 2 ? -4 : 4); s.rect(qx, y + wh - tall + 1, 3, tall - 1, sil).rect(qx + 1, y + wh - tall - 1, 2, 2, sil); }
      } else if (q < 0.5) {                                              // a hanging lamp
        const lx = x + 1 + Math.floor(hk(22) * Math.max(1, ww - 3));
        s.vline(lx + 1, y, 2, sil).rect(lx, y + 2, 3, 1, { c: W[2], e: W[3] });
      } else if (q < 0.62) {                                             // plants against the glass
        for (let k = 0; k < 6; k++) s.px(x + Math.floor(hk(30 + k) * ww), y + wh - 1 - Math.floor(hk(40 + k) * Math.min(5, wh)), { c: '#0c1a12', e: 0 });
      } else if (q < 0.74 && wh > 6) {                                   // shelves
        for (let yy = y + 2; yy < y + wh - 2; yy += 3) s.hline(x, yy, Math.max(2, ww >> 1), sil);
      } else if (q < 0.82) {                                             // a poster or a picture
        s.rect(x + 1 + Math.floor(hk(23) * Math.max(1, ww - 4)), y + 2, 3, 3, { c: CLOTH[(hk(24) * CLOTH.length) | 0], e: dim(W[1], 0.4) });
      }
      if (st === 'curtain') {
        const C = CLOTH[(hk(25) * CLOTH.length) | 0];
        const cm = { c: C, e: dim(mix(C, W[2], 0.35), 0.62) };
        const closed = hk(26) < 0.25;
        const cw = closed ? ww : Math.max(2, Math.round(ww * (0.2 + 0.25 * hk(27))));
        if (closed) s.rect(x, y, ww, wh, cm).vline(x + (ww >> 1), y, wh, { c: dim(C, 0.7), e: dim(mix(C, W[1], 0.3), 0.4) });
        else { s.rect(x, y, cw, wh, cm); if (hk(28) < 0.6) s.rect(x + ww - cw, y, cw, wh, cm); }
        for (let yy = y + 1; yy < y + wh; yy += 3) s.px(x + cw - 1, yy, { c: dim(C, 0.7), e: dim(C, 0.4) });
      } else if (st === 'blind') {
        const down = hk(29) < 0.5 ? wh : Math.round(wh * (0.4 + 0.4 * hk(31)));
        for (let yy = y; yy < y + down; yy += 2) s.hline(x, yy, ww, lit(0));
      } else if (st === 'half') {
        const down = Math.max(2, Math.round(wh * (0.3 + 0.5 * hk(32))));
        s.rect(x, y, ww, down, T(2));
        for (let yy = y + 1; yy < y + down; yy += 2) s.hline(x, yy, ww, T(1));
        s.hline(x, y + down - 1, ww, T(3));
      }
      // now and then a room that blinks (a TV, a failing tube)
      if (out && hk(33) < 0.045) out.push({ x, y, w: ww, h: wh, kind: 'flicker', rgb: W[2] });
    }
  }
}

/** A mid-class window (D 1), a few px: the same states, said in two or three pixels. */
function window1(s, x, y, ww, wh, st, W, T, h, N) {
  const hk = (n) => hash2(Math.floor(h * 1e6), n, 91);
  const lit = (k) => ({ c: W[0], e: W[clamp(k, 0, 3)] });
  switch (st) {
    case 'dark': case 'grille': case 'broken': s.rect(x, y, ww, wh, T(0)); if (st === 'grille') s.vline(x + (ww >> 1), y, wh, T(2)); break;
    case 'reflect': s.rect(x, y, ww, wh, T(0)).hline(x, y, ww, { c: mix(T(0).c, N[0], 0.5), e: dim(N[1], 0.3) }); break;
    case 'shut': s.rect(x, y, ww, wh, T(2)); if (wh > 2) s.hline(x, y + 1, ww, T(1)); break;
    case 'boarded': s.rect(x, y, ww, wh, { c: WOOD[1], e: 0 }); break;
    case 'office': s.rect(x, y, ww, wh, lit(2)).hline(x, y, ww, lit(3)); break;
    case 'neon': { const C = PAL[NEONS[(hk(1) * NEONS.length) | 0]]; s.rect(x, y, ww, wh, { c: C[0], e: C[1] }); if (hk(2) < 0.5) s.px(x + Math.floor(hk(3) * ww), y, { c: C[2], e: C[3] }); break; }
    case 'tv': s.rect(x, y, ww, wh, { c: dim(PAL.winCool[0], 0.6), e: dim(PAL.winCool[1], 0.6) }).px(x + Math.floor(hk(4) * ww), y + wh - 1, { c: PAL.winCool[2], e: PAL.winCool[3] }); break;
    default: {
      s.rect(x, y, ww, wh, lit(1)).hline(x, y, ww, lit(2));
      if (st === 'curtain') { const C = CLOTH[(hk(5) * CLOTH.length) | 0]; s.vline(hk(6) < 0.5 ? x : x + ww - 1, y, wh, { c: C, e: dim(C, 0.5) }); }
      else if (st === 'blind') { for (let yy = y + 1; yy < y + wh; yy += 2) s.hline(x, yy, ww, lit(0)); }
      else if (st === 'half') s.hline(x, y, ww, T(2)).hline(x, y + 1, ww, T(1));
      else if (hk(7) < 0.4 && wh > 2) s.px(x + Math.floor(hk(8) * ww), y + wh - 1, { c: T(0).c, e: dim(W[0], 0.3) });   // somebody
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// Facades
// ---------------------------------------------------------------------------------------------------------

const WTYPES = [
  ['dots', 'dots', 'lines', 'sparse'],
  ['punch', 'punch', 'wide', 'pair', 'slot', 'ribbon', 'curtain', 'sparse'],
  ['punch', 'punch', 'wide', 'pair', 'slot', 'ribbon', 'balcony', 'loggia', 'curtain', 'small'],
];

/**
 * The face of one volume x .. x + w, rows yt .. yt + hh: cladding, a lit left face and a dark right edge, then the
 * storeys cut into zones (own cladding tone, window type, rhythm), each window in its own state.
 * o: { mood, lit (share of lit windows), lw (left face width), bare, round, hive, eK (emission gain) }
 * Last, the neon of the street on it (as skyline.js): a coloured light down one edge, the city's glow at its foot.
 */
function facade(s, x, yt, w, hh, T, r, D, out, o = {}) {
  if (w < 2 || hh < 2) return;
  faceBody(s, x, yt, w, hh, T, r, D, out, o);
  if (D === 0 || w < 6) return;
  const lr = r.fork('wash'), eK = o.eK === undefined ? 1 : o.eK;
  if (lr.chance(0.5)) {
    const N = PAL[lr.pick(['neonCyan', 'neonMagenta', 'neonAmber', 'neonCyan'])], right = lr.chance(0.6), bw = Math.max(2, Math.round(w * 0.24));
    washGlow(s, right ? x + w - bw : x, yt, bw, hh, N[2], (D === 2 ? 0.2 : 0.26) * eK, right ? 'right' : 'left');
  }
  const N = PAL[lr.pick(['neonAmber', 'neonAmber', 'neonMagenta'])];
  washGlow(s, x, yt + hh - Math.round(hh * 0.3), w, Math.round(hh * 0.3), N[2], 0.15 * eK, 'down');
}

function faceBody(s, x, yt, w, hh, T, r, D, out, o) {
  const C = CLS[D], u = C.u;
  const lw = o.lw === undefined ? Math.max(1, Math.round(w * (D === 0 ? 0.1 : 0.13))) : o.lw;
  const body = T(1);
  s.rect(x, yt, w, hh, body);
  // weathering at the scale of a few storeys (never per-pixel salt)
  if (w > 6 && D > 0) s.noise(x + lw, yt, w - lw - 1, hh, [T(0), null, null, null, T(2)], { scale: D === 2 ? 16 : 8, seed: r.int(1, 9999), contrast: 1.2, dither: 0.5 });
  if (lw) s.rect(x, yt, lw, hh, T(2));
  s.vline(x + w - 1, yt, hh, T(0));
  s.hline(x, yt, w, T(3));
  if (o.round) {
    // a round tower: light on the left, shadow on the right
    for (let xx = x; xx < x + w; xx++) { const t = (xx - x) / Math.max(1, w - 1); if (t > 0.7) s.vline(xx, yt, hh, T(0)); else if (t < 0.18) s.vline(xx, yt, hh, T(2)); }
  }
  if (o.bare) return;
  const moodKey = o.mood || r.pick(MOOD_KEYS);
  const mood = MOODS[moodKey];
  const N = PAL[o.neon || r.pick(NEONS)];
  const FH = r.int(C.FH[0], C.FH[1]);
  const top = D === 2 ? 6 : D === 1 ? 3 : 2;
  const floors = Math.floor((hh - top - (D === 2 ? 3 : 1)) / FH);
  if (floors < 1) return;
  const litP = o.lit === undefined ? r.range(0.36, 0.6) : o.lit;
  const eK = o.eK === undefined ? 1 : o.eK;
  const seed = r.int(1, 99999);
  const fx0 = x + lw + (D === 2 ? 3 : 1), fx1 = x + w - (D === 2 ? 3 : 1);
  let f = 0, zone = 0, flick = 0;
  while (f < floors) {
    const zr = r.fork('z' + zone++);
    const n = Math.min(floors - f, D === 0 ? zr.int(4, 30) : D === 1 ? zr.int(3, 14) : zr.int(2, 8));
    let type = o.hive ? 'round' : zr.pick(WTYPES[D]);
    if (moodKey === 'offices' && D > 0 && zr.chance(0.55)) type = zr.pick(['ribbon', 'curtain', 'wide']);
    const zm = zr.chance(0.25) ? MOODS[zr.pick(MOOD_KEYS)] : mood;          // a zone let to someone else
    const px = zr.int(C.col[0], C.col[1]) * (type === 'wide' ? 2 : 1);
    const cols = Math.max(1, Math.floor((fx1 - fx0 + 2) / px));
    const ox = fx0 + Math.floor((fx1 - fx0 - cols * px) / 2);
    // cladding of the zone: a band of another tone, or a darker / lighter renovation
    const tz = zr.next();
    if (D > 0 && tz < 0.35) s.rect(x + lw, yt + top + (floors - f - n) * FH - 1, w - lw - 1, n * FH + 1, tz < 0.18 ? T(0) : T(2));
    const zcol = zr.pick(zm.col);
    for (let j = 0; j < n; j++, f++) {
      const wy = yt + top + (floors - 1 - f) * FH;            // top row of storey f (0 = lowest)
      const fh = hash2(f, 7, seed);
      const mode = fh < zm.darkF ? 'dark' : fh < zm.darkF + zm.allF ? 'all' : (D > 0 && hash2(f, 13, seed) < 0.035 ? 'mech' : 'normal');
      if (mode === 'mech') {
        // a plant floor: louvres, no windows
        for (let yy = wy + 1; yy < wy + FH - 1; yy += 2) s.hline(fx0, yy, fx1 - fx0, T(2));
        continue;
      }
      // the slab line of the storey
      if (D === 2) s.hline(x + lw, wy + FH - 2, w - lw - 1, T(2));
      const fcol = hash2(f, 3, seed) < 0.35 ? zr.pick(zm.col) : zcol;
      if (type === 'ribbon' || type === 'curtain' || type === 'lines') {
        const gh = type === 'curtain' ? FH - (D === 2 ? 3 : 1) : Math.max(1, Math.round(FH * (D === 2 ? 0.55 : 0.5)));
        const gy = wy + (type === 'curtain' ? 0 : D === 2 ? 3 : 1);
        s.rect(ox, gy, cols * px - 1, gh, T(0));
        for (let i = 0; i < cols;) {
          const on = mode === 'all' || (mode !== 'dark' && 0.55 * valueNoise2(i * 0.3 + 0.5, f * 0.4, seed) + 0.45 * hash2(i, f, seed) < litP);
          let k = i;
          while (k + 1 < cols && k - i < 6 && hash2(k, f, seed + 1) < 0.72) k++;
          const W = WL[mode === 'all' ? fcol : zr.pick(zm.col)];
          const sx = ox + i * px, sw = (k - i + 1) * px - 1;
          if (on) {
            if (D === 2) { const n0 = out.length; window2(s, sx, gy, sw, gh, hash2(i, f, seed + 2) < 0.5 ? 'office' : 'blind', W, T, hash2(i, f, seed + 3), N, flick < 6 ? out : null); if (out.length > n0) flick++; }
            else s.rect(sx, gy, sw, gh, { c: W[0], e: dim(W[2], eK) }).hline(sx, gy, sw, { c: W[0], e: dim(W[3], eK) });
          } else if (D > 0 && hash2(i, f, seed + 4) < 0.3) s.hline(sx, gy, sw, { c: mix(T(0).c, N[0], 0.5), e: dim(N[1], 0.25) });
          if (D > 0) for (let m = i + 1; m <= k; m++) s.vline(ox + m * px - 1, gy, gh, T(type === 'curtain' ? 2 : 1));
          i = k + 1;
        }
        continue;
      }
      for (let i = 0; i < cols; i++) {
        const hi = hash2(i, f, seed + 5);
        if (type === 'sparse' && hi < 0.5) continue;
        const on = mode === 'all' || (mode !== 'dark' && 0.55 * valueNoise2(i * 0.35 + 0.7, f * 0.3 + 1.1, seed) + 0.45 * hash2(i, f, seed + 6) < litP);
        const W = WL[mode === 'all' ? fcol : (hash2(i, f, seed + 7) < 0.6 ? fcol : zr.pick(zm.col))];
        const st = on ? (mode === 'all' && D > 0 ? (zm === MOODS.offices ? 'office' : 'room') : weighted(zm.lit, hash2(i, f, seed + 8))) : weighted(zm.dark, hash2(i, f, seed + 9));
        const bx = ox + i * px;
        if (D === 0) {
          if (on) s.rect(bx, wy, type === 'dots' ? Math.max(1, px - 2) : px - 1, 1, { c: W[0], e: dim(W[hi < 0.8 ? 1 : 2], eK) });
          continue;
        }
        if (D === 1) {
          let ww = px - 2, wh = FH - 3, wx = bx;
          if (type === 'slot') { ww = 1; wx = bx + (px >> 1) - 1; wh = FH - 2; }
          if (type === 'pair') { window1(s, bx, wy, Math.max(1, (px - 3) >> 1), wh, st, W, T, hi, N); wx = bx + ((px - 3) >> 1) + 1; ww = Math.max(1, (px - 3) >> 1); }
          if (type === 'wide') ww = px - 3;
          window1(s, wx, wy, ww, wh, st, W, T, hi, N);
          continue;
        }
        // near: the bay's own geometry
        let ww = px - 6, wh = FH - 7, wx = bx + 1, wy2 = wy + 2;
        if (type === 'slot') { ww = 3; wx = bx + (px >> 1) - 2; wh = FH - 5; wy2 = wy + 1; }
        else if (type === 'wide') { ww = px - 7; wh = FH - 9; wy2 = wy + 3; }
        else if (type === 'small') { if (i % 2) { ww = 4; wh = 4; wx = bx + (px >> 1) - 2; wy2 = wy + 3; } }
        else if (type === 'round') { const rr = Math.max(1, Math.round(Math.min(px, FH) * 0.26)); s.rect(bx, wy, px - 1, FH - 1, T(hi < 0.3 ? 1 : 2)).hline(bx, wy, px - 1, T(3)).vline(bx + px - 2, wy, FH - 1, T(0)); s.circle(bx + (px >> 1), wy + (FH >> 1), rr, on ? { c: W[0], e: dim(W[2], eK) } : T(0)); if (on && hi < 0.5) s.px(bx + (px >> 1), wy + (FH >> 1), { c: T(0).c, e: dim(W[0], 0.3) }); continue; }
        else if (type === 'balcony' || type === 'loggia') { ww = px - 9; }
        if (type === 'loggia') s.rect(bx, wy, px - 1, FH - 2, T(0));      // the recess
        // the frame and the sill
        s.rect(wx - 1, wy2 - 1, ww + 2, wh + 2, T(0)).hline(wx - 1, wy2 - 1, ww + 2, T(2)).hline(wx - 1, wy2 + wh + 1, ww + 2, T(3));
        const n0 = out.length;
        window2(s, wx, wy2, ww, wh, st, W, T, hi, N, flick < 6 ? out : null);
        if (out.length > n0) flick++;
        if (type === 'pair' && ww > 6) s.vline(wx + (ww >> 1), wy2, wh, T(0));
        if (type === 'balcony' || type === 'loggia') {
          // a door beside the window, the rail across, now and then laundry or pots on it
          const dx = wx + ww + 1, dh = FH - 4;
          s.rect(dx, wy + 2, 3, dh - 1, on && hi < 0.5 ? { c: W[0], e: dim(W[1], 0.8) } : T(0));
          const ry = wy + FH - 6;
          s.hline(bx, ry, px - 1, T(3)).hline(bx, wy + FH - 3, px - 1, T(3));
          for (let xx = bx + 1; xx < bx + px - 1; xx += 2) s.vline(xx, ry, 3, T(2));
          const q = hash2(i, f, seed + 10);
          if (q < 0.25) { s.sag(bx + 1, wy + 2, bx + px - 3, wy + 2, 1, T(2)); for (let xx = bx + 2; xx < bx + px - 4; xx += 3) s.rect(xx, wy + 3, 2, 2 + ((xx * 7) % 3), { c: dim(cloth(xx * 5 + f), 0.55), e: 0 }); }
          else if (q < 0.45) for (let k = 0; k < 3; k++) s.rect(bx + 1 + k * 3, ry - 2, 2, 2, { c: '#10261a', e: 0 });
          continue;
        }
        // the clutter of the facade: AC boxes, pots, cages, laundry
        const q = hash2(i, f, seed + 11);
        if (q < 0.16) { const ax = q < 0.08 ? wx + ww - 4 : wx - 1; s.rect(ax, wy2 + wh + 1, 5, 4, T(2)).px(ax + 1, wy2 + wh + 2, T(0)).hline(ax, wy2 + wh + 1, 5, T(3)); if (q < 0.05) s.vline(ax + 4, wy2 + wh + 5, 3, T(1)); }
        else if (q < 0.22) for (let k = 0; k < 3; k++) s.px(wx + k * 2, wy2 + wh, { c: '#13301c', e: 0 }).px(wx + k * 2, wy2 + wh - 1, { c: '#1b4426', e: 0 });
        else if (q < 0.27 && moodKey === 'poor') { s.frame(wx - 2, wy2 - 1, ww + 4, wh + 3, T(2), 1); for (let xx = wx; xx < wx + ww; xx += 2) s.vline(xx, wy2 - 1, wh + 3, T(2)); }
        else if (q < 0.3) { s.sag(wx - 1, wy2 + wh + 1, wx + ww, wy2 + wh + 1, 1, T(2)); for (let xx = wx; xx < wx + ww - 1; xx += 3) s.rect(xx, wy2 + wh + 2, 2, 3, { c: dim(cloth(xx + f), 0.5), e: 0 }); }
      }
    }
  }
  // a vertical accent: a strip of stair light, a lift shaft
  if (D > 0 && r.chance(0.3) && w > 10 * u) {
    const G = WL[r.pick(['green', 'cool', 'white'])];
    const vx = x + lw + r.int(1, Math.max(1, w - lw - 4));
    for (let yy = yt + top; yy < yt + hh - FH; yy += FH) if (hash2(vx, yy, seed) < 0.75) s.rect(vx, yy + 1, D === 2 ? 2 : 1, FH - 3, { c: G[0], e: dim(G[1], eK) });
  }
}

// ---------------------------------------------------------------------------------------------------------
// Signs, crowns, cranes
// ---------------------------------------------------------------------------------------------------------

const WORDS = ['ミスト', 'オービタ', 'アイリス', 'ラーメン', 'ネオン', 'ホテル', 'カラオケ', 'サウナ', 'ゲーム', 'スシ', 'バー', '薬', '電気', '宿', '湯', '金',
  'カジノ', 'ビル', '24H', toGlyphs('ALBA'), toGlyphs('LUNA'), toGlyphs('ECO'), toGlyphs('NORTE'), toGlyphs('ZENIT'), toGlyphs('SUR')];

/** A luminous panel w x h at (x, y): a field of light with a word and a frame (far: just a block of colour). */
function panel(s, x, y, w, h, r, D, eK = 1) {
  const N = PAL[r.pick(NEONS)];
  let N2 = PAL[r.pick(NEONS)];
  if (N2 === N) N2 = PAL.neonWhite;
  if (D === 0 || w < 6 || h < 5) { s.rect(x, y, w, h, { c: N[0], e: dim(N[1], eK) }); if (h > 2) s.hline(x, y + (h >> 1), w, { c: N2[0], e: dim(N2[1], eK) }); return; }
  s.rect(x, y, w, h, { c: dim(N[0], 0.6), e: dim(N[0], 0.8 * eK) });
  if (D === 2) for (let yy = y + 1; yy < y + h; yy += 2) s.hline(x, yy, w, { c: dim(N[0], 0.5), e: dim(N[0], 0.6 * eK) });
  const vertical = h > w * 1.4;
  const fonts = D === 2 ? [FONT_BOLD, FONT_SMALL, FONT_TINY] : [FONT_TINY];
  for (const font of fonts) {
    const word = r.shuffle(WORDS).find((t) => { const z = textSize(t, font, { vertical, spacing: 1 }); return z.w <= w - 3 && z.h <= h - 3; });
    if (!word) continue;
    const z = textSize(word, font, { vertical, spacing: 1 });
    const mat = { c: N2[1], e: dim(N2[2], eK) };
    if (vertical) s.text(word, x + ((w - z.w) >> 1), y + ((h - z.h) >> 1), { font, mat, vertical: true, spacing: 1 });
    else s.text(word, x + (w >> 1), y + ((h - z.h) >> 1), { font, mat, align: 'center' });
    break;
  }
  s.frame(x, y, w, h, { c: dim(N[1], 0.5), e: dim(N[1], 0.55 * eK) }, 1);
}

/** Roof clutter on a flat roof x .. x + w whose top line is row yt: tanks, masts, dishes, a billboard, shacks. */
function crown(s, x, yt, w, T, r, D, out, eK = 1) {
  const u = CLS[D].u;
  if (w < 3) return;
  if (D > 0) s.hline(x, yt - 1, w, T(2));
  const top = yt - (D > 0 ? 1 : 0);
  const q = r.next();
  // a lit band round the top (a hotel, a bank)
  if (D > 0 && q < 0.18) { const N = PAL[r.pick(NEONS)]; s.hline(x, yt + u, w, { c: N[1], e: dim(N[2], eK) }); }
  for (let k = r.int(0, D === 2 ? 3 : 2); k > 0; k--) {
    const kind = r.pick(D === 0 ? ['box', 'mast'] : ['box', 'tank', 'tank', 'mast', 'dish', 'shack', 'box']);
    const cx = x + r.int(1, Math.max(1, w - 6 * u));
    if (kind === 'box') { const bw = Math.max(2, Math.round(w * r.range(0.12, 0.35))), bh = r.int(1, 3) * u; s.rect(cx, top - bh, bw, bh, T(1)).hline(cx, top - bh, bw, T(3)); }
    else if (kind === 'tank') {
      // a water tank on legs: a barrel with its cone of a roof
      const tw = 4 * u + (D === 2 ? 2 : 0), th = 4 * u, ly = top - 2 * u;
      s.vline(cx + 1, ly, 2 * u, T(0)).vline(cx + tw - 2, ly, 2 * u, T(0)).line(cx + 1, ly, cx + tw - 2, top - 1, T(0));
      s.rect(cx, ly - th, tw, th, T(1)).vline(cx, ly - th, th, T(2)).vline(cx + tw - 1, ly - th, th, T(0));
      if (D === 2) { s.hline(cx, ly - th + 4, tw, T(0)).hline(cx, ly - 4, tw, T(0)); }
      s.poly([cx - 1, ly - th, cx + (tw >> 1), ly - th - 2 * u + 1, cx + tw, ly - th], T(1));
    } else if (kind === 'mast') {
      const ah = r.int(4, 12) * u;
      s.vline(cx, top - ah, ah, T(2));
      for (let j = 1; j < 4 && j * 2 * u < ah; j++) if (r.chance(0.6)) s.hline(cx - u, top - ah + j * 2 * u, 2 * u + 1, T(2));
      if (r.chance(0.75)) beacon(s, cx, top - ah - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
    } else if (kind === 'dish') { s.vline(cx + u, top - 2 * u, 2 * u, T(0)); s.ellipse(cx + u, top - 3 * u, u + 1, u, T(2)); s.px(cx + u + 1, top - 3 * u, T(3)); }
    else if (kind === 'shack') {
      const sw = 6 * u, sh = 3 * u;
      s.rect(cx, top - sh, sw, sh, T(1)).hline(cx - 1, top - sh, sw + 2, T(3));
      s.rect(cx + u, top - sh + u, u + 1, u, { c: PAL.winWarm[0], e: dim(PAL.winWarm[2], eK) });
      if (D === 2) { s.sag(cx + sw, top - sh + 2, cx + sw + 14, top - sh + 2, 2, T(2)); for (let xx = cx + sw + 2; xx < cx + sw + 13; xx += 3) s.rect(xx, top - sh + 4, 2, 3, { c: dim(cloth(xx + cx), 0.5), e: 0 }); }
    }
  }
  // a roof billboard on its frame (mid, near)
  if (D > 0 && q > 0.72 && w > 12 * u) {
    const bw = Math.min(w - 2, r.int(10 * u, 22 * u)), bh = r.int(5 * u, 9 * u);
    const bx = x + ((w - bw) >> 1), by = top - bh - 3 * u;
    for (let xx = bx + 2; xx < bx + bw - 1; xx += 4 * u) s.vline(xx, by + bh, 3 * u, T(2));
    s.hline(bx, by + bh + u, bw, T(2));
    panel(s, bx, by, bw, bh, r.fork('bb'), D, eK);
  } else if (D > 0 && q > 0.6 && w > 10 * u) {
    // a helipad: the deck, its edge lights
    const hw = Math.min(w - 2, 12 * u), hx = x + ((w - hw) >> 1);
    s.rect(hx, top - u, hw, u, T(2));
    for (let xx = hx; xx < hx + hw; xx += 2 * u) s.px(xx, top - u - 1, { c: PAL.winGreen[1], e: dim(PAL.winGreen[2], eK) });
  }
}

/** A tower crane standing on (x, yb): mast, jib (to the left when `left`), counter-jib, cab, hook, lights. */
function crane(s, x, yb, h, jib, r, D, T, out, left) {
  const u = CLS[D].u, dir = left ? -1 : 1;
  const mw = D === 0 ? 0 : D === 1 ? 2 : 5;
  const top = yb - h;
  s.vline(x, top, h, T(2));
  if (mw) { s.vline(x + mw, top, h, T(1)); for (let y = top; y < yb - mw; y += mw + 1) s.line(x, y, x + mw, y + mw, T(1)); }
  const x0 = x + (mw >> 1), jy = top + 3 * u, cj = Math.round(jib * 0.34), tip = x0 + dir * jib, tail = x0 - dir * cj;
  s.hline(Math.min(tail, tip), jy, Math.abs(tip - tail) + 1, T(2));
  if (D > 0) {
    s.hline(Math.min(x0, tip), jy - u, jib + 1, T(1));
    for (let k = 0; k < jib; k += 2 * u) s.line(x0 + dir * k, jy, x0 + dir * (k + u), jy - u, T(1));
    s.rect(left ? tail - u : tail - 2 * u, jy + 1, 3 * u, 2 * u, T(0));
    s.rect(left ? x0 - mw - 2 * u : x0 + mw, jy + 1, 2 * u, 2 * u, T(1)).px(left ? x0 - mw - u : x0 + mw + u, jy + 2, { c: PAL.winWarm[0], e: PAL.winWarm[1] });
  }
  s.vline(x0, top - 2 * u, 2 * u + 1, T(2)).line(x0, top - 2 * u, x0 + dir * Math.round(jib * 0.6), jy - (D > 0 ? u : 0), T(1));
  const hx = x0 + dir * Math.round(jib * r.range(0.3, 0.85));
  s.vline(hx, jy + 1, Math.round(h * r.range(0.1, 0.4)), T(1));
  beacon(s, x0, top - 2 * u - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
  if (D > 0) beacon(s, tip, jy - (D === 1 ? 3 : 5), D, out);
}

// ---------------------------------------------------------------------------------------------------------
// Buildings
// ---------------------------------------------------------------------------------------------------------

/** Building shapes. */
export const FAR_KINDS = ['slab', 'setback', 'cantilever', 'podium', 'twin', 'stack', 'hive', 'skeleton', 'oldlow', 'mega', 'round', 'slant', 'screen', 'needle'];

/** Widths of each kind, in detail units (x u) and its height range (share of the row's tallest). */
const KIND_W = {
  slab: [18, 40], setback: [26, 48], cantilever: [22, 40], podium: [40, 70], twin: [30, 52], stack: [24, 44], hive: [18, 30],
  skeleton: [18, 34], oldlow: [16, 34], mega: [70, 120], round: [16, 28], slant: [20, 36], screen: [22, 36], needle: [8, 14],
};
const KIND_H = {
  slab: [0.55, 1], setback: [0.7, 1], cantilever: [0.6, 0.95], podium: [0.6, 1], twin: [0.65, 1], stack: [0.5, 0.9], hive: [0.55, 0.9],
  skeleton: [0.45, 0.8], oldlow: [0.14, 0.3], mega: [0.5, 0.75], round: [0.6, 1], slant: [0.6, 1], screen: [0.55, 0.9], needle: [0.8, 1],
};

/**
 * Paint one building of `kind` with its foot on x .. x + w, row yb, h tall. Returns its volumes' tops [{x, w, top}]
 * (for skybridges). o: { shift (tones hazier), eK (emission gain), mood }
 */
function building(s, x, yb, w, h, kind, r, D, out, o = {}) {
  const u = CLS[D].u;
  const T = tones(D, o.shift || 0);
  const eK = o.eK === undefined ? 1 : o.eK;
  const mood = o.mood || r.pick(MOOD_KEYS);
  const F = (k, xx, yy, ww, hh, oo = {}) => facade(s, xx, yy, ww, hh, T, r.fork('f' + k), D, out, { mood, eK, ...oo });
  const tops = [];
  const vol = (k, xx, ww, hh, oo) => { F(k, xx, yb - hh, ww, hh, oo); tops.push({ x: xx, w: ww, top: yb - hh }); };
  switch (kind) {
    case 'setback': {
      // a wedding cake: three or four tiers, each set back on one side or both, terraces with their clutter
      let cx = x, cw = w, cur = yb;
      const n = r.int(3, 4), fr = n === 3 ? [0.45, 0.33, 0.22] : [0.36, 0.28, 0.2, 0.16];
      for (let k = 0; k < n; k++) {
        const hh = Math.round(h * fr[k]);
        F(k, cx, cur - hh, cw, hh, { mood: k === 0 && r.chance(0.5) ? 'offices' : mood });
        cur -= hh;
        if (k === n - 1) { crown(s, cx, cur, cw, T, r.fork('c'), D, out, eK); tops.push({ x: cx, w: cw, top: cur }); break; }
        const nw = Math.max(4 * u, Math.round(cw * r.range(0.6, 0.82)));
        const side = r.pick([0, 0.5, 1]);
        // the terrace: parapet, pots or a pergola of lights
        s.hline(cx, cur - 1, cw, T(3));
        if (D === 2 && r.chance(0.5)) for (let xx = cx + 2; xx < cx + cw - 2; xx += 4) s.px(xx, cur - 2, { c: PAL.winAmber[1], e: dim(PAL.winAmber[2], eK) });
        cx += Math.round((cw - nw) * side); cw = nw;
      }
      break;
    }
    case 'cantilever': {
      // a narrow stem and a wider body on top, out over one side or both, on struts; a lit soffit
      const stemW = Math.round(w * r.range(0.45, 0.62)), side = r.pick([0, 0.5, 1]);
      const sx = x + Math.round((w - stemW) * side), stemH = Math.round(h * r.range(0.45, 0.62));
      vol(0, sx, stemW, stemH, {});
      const topH = h - stemH, ty = yb - h;
      F(1, x, ty, w, topH - u, { mood: r.chance(0.5) ? 'offices' : mood });
      s.rect(x, ty + topH - u, w, u + 1, T(0));
      for (let xx = x + u; xx < x + w - u; xx += 3 * u) s.px(xx, ty + topH, { c: PAL.winCool[1], e: dim(PAL.winCool[2], eK) });
      // struts from the stem to the edges of the body
      if (sx > x + 2 * u) s.line(sx, yb - stemH + 8 * u, x + u, ty + topH, T(2));
      if (sx + stemW < x + w - 2 * u) s.line(sx + stemW - 1, yb - stemH + 8 * u, x + w - u, ty + topH, T(2));
      crown(s, x, ty, w, T, r.fork('c'), D, out, eK);
      tops.push({ x, w, top: ty });
      break;
    }
    case 'podium': {
      // a wide low podium (a mall: a band of adverts, lit entrances) and a slim slab rising from it, maybe two
      const ph = Math.round(h * r.range(0.16, 0.26));
      F(0, x, yb - ph, w, ph, { mood: 'neon', lit: 0.6 });
      if (D > 0) { const aw = Math.round(w * r.range(0.3, 0.55)), ah = Math.max(3, Math.round(ph * 0.4)); panel(s, x + r.int(u, Math.max(u, w - aw - u)), yb - ph + u, aw, ah, r.fork('pa'), D, eK); }
      const n = r.chance(0.4) ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const tw = Math.round(w * r.range(0.3, 0.42)), tx = n === 1 ? x + r.int(u, w - tw - u) : k === 0 ? x + u : x + w - tw - u;
        const th = Math.round((h - ph) * (k ? r.range(0.6, 0.85) : 1));
        F(1 + k, tx, yb - ph - th, tw, th, {});
        crown(s, tx, yb - ph - th, tw, T, r.fork('c' + k), D, out, eK);
        tops.push({ x: tx, w: tw, top: yb - ph - th });
      }
      break;
    }
    case 'twin': {
      const gap = Math.max(2 * u, Math.round(w * 0.14)), w1 = Math.round((w - gap) * r.range(0.42, 0.58)), w2 = w - gap - w1;
      const h1 = r.chance(0.5) ? h : Math.round(h * r.range(0.7, 0.9)), h2 = h1 === h ? Math.round(h * r.range(0.7, 0.92)) : h;
      vol(0, x, w1, h1, {}); vol(1, x + w1 + gap, w2, h2, {});
      crown(s, x, yb - h1, w1, T, r.fork('c0'), D, out, eK); crown(s, x + w1 + gap, yb - h2, w2, T, r.fork('c1'), D, out, eK);
      for (let k = r.int(1, 3); k > 0; k--) {
        const by = yb - Math.round(Math.min(h1, h2) * r.range(0.25, 0.85)), bh = 2 * u + (D === 2 ? 2 : 0);
        const G = WL[r.pick(['cool', 'warm', 'cyan', 'white'])];
        s.rect(x + w1 - 1, by, gap + 2, bh, T(2)).hline(x + w1 - 1, by, gap + 2, T(3));
        s.hline(x + w1, by + (bh >> 1), gap, { c: G[0], e: dim(G[2], eK) });
      }
      break;
    }
    case 'stack': {
      // a core with boxes grown onto it at every height, out over both sides: the accreted city
      const cw = Math.round(w * r.range(0.5, 0.66)), cx = x + Math.round((w - cw) / 2);
      vol(0, cx, cw, h, { mood: 'poor' });
      for (let k = r.int(4, 8); k > 0; k--) {
        const bw = Math.round(w * r.range(0.18, 0.4)), bh = r.int(3, 9) * CLS[D].FH[1];
        const left = r.chance(0.5), bx = left ? x + r.int(0, Math.max(0, cx - x - (bw >> 2))) : x + w - bw - r.int(0, Math.max(0, x + w - cx - cw - (bw >> 2)));
        const by = yb - r.int(Math.round(h * 0.12), Math.max(Math.round(h * 0.12) + 1, h - bh));
        const sh = r.chance(0.5) ? 1 : 0;
        facade(s, bx, by, bw, bh, tones(D, (o.shift || 0) + (sh ? -1 : 0)), r.fork('b' + k), D, out, { mood: r.pick(['poor', 'homes', 'neon']), eK });
        s.hline(bx, by + bh, bw, T(0));
        if (D > 0 && r.chance(0.5)) s.line(bx + (left ? 1 : bw - 2), by + bh, left ? cx : cx + cw - 1, by + bh + 3 * u, T(2));   // a strut
      }
      crown(s, cx, yb - h, cw, T, r.fork('c'), D, out, eK);
      break;
    }
    case 'hive': {
      vol(0, x, w, h, { hive: true, mood: r.pick(['homes', 'neon', 'hotel']), lit: 0.45 });
      crown(s, x, yb - h, w, T, r.fork('c'), D, out, eK);
      break;
    }
    case 'skeleton': {
      // finished below, a bare frame above: slabs, columns, netting, work lights, the crane on top
      const done = Math.round(h * r.range(0.35, 0.6));
      vol(0, x, w, done, { lit: 0.08 });
      const FHk = CLS[D].FH[1], top = yb - h;
      for (let xx = x; xx < x + w - 1; xx += Math.max(3, CLS[D].col[1] * 2)) s.vline(xx, top, h - done, T(1));
      s.vline(x + w - 1, top, h - done, T(0));
      for (let y = yb - done - FHk; y >= top; y -= FHk) { s.hline(x, y, w, T(2)); if (D > 0) s.hline(x, y + 1, w, T(0)); }
      s.rect(x + Math.round(w * 0.4), top, Math.max(2, Math.round(w * 0.2)), h - done, T(1));   // the concrete core
      if (D > 0) {
        const nx = x + r.int(0, w >> 1), nw = r.int(w >> 2, w >> 1), ny = top + r.int(0, 2) * FHk, nh = Math.min(h - done - 2, r.int(2, 5) * FHk);
        s.rect(nx, ny, nw, nh, T(1)).frame(nx, ny, nw, nh, T(2), 1);
        for (let xx = nx + 2 * u; xx < nx + nw; xx += 2 * u) s.vline(xx, ny + 1, nh - 1, T(0));
      }
      for (let k = r.int(2, 6); k > 0; k--) s.rect(x + r.int(1, Math.max(1, w - 2 - u)), top + r.int(1, Math.max(1, Math.floor((h - done) / FHk) - 1)) * FHk - u, Math.max(1, u >> 1) + 1, 1, { c: PAL.neonWhite[1], e: PAL.neonWhite[2] });
      crane(s, x + Math.round(w * r.range(0.3, 0.7)), top, r.int(10, 16) * u, Math.round(Math.max(w * 0.9, 14 * u) * r.range(0.9, 1.3)), r.fork('k'), D, T, out, r.chance(0.5));
      break;
    }
    case 'oldlow': {
      // an old walk-up: warmer, small windows behind bars, a pitched or flat roof with a tank and shacks
      vol(0, x, w, h, { mood: r.pick(['poor', 'homes']), lw: u });
      if (r.chance(0.35)) { s.poly([x - 1, yb - h, x + (w >> 1), yb - h - Math.round(w * 0.22), x + w, yb - h], T(1)); s.line(x - 1, yb - h, x + (w >> 1), yb - h - Math.round(w * 0.22), T(3)); }
      else crown(s, x, yb - h, w, T, r.fork('c'), D, out, eK);
      // a vertical sign down the corner
      if (D > 0 && r.chance(0.6)) panel(s, r.chance(0.5) ? x - u : x + w - 3 * u, yb - h + 2 * u, 4 * u, Math.min(h - 4 * u, r.int(12, 22) * u), r.fork('vs'), D, eK);
      break;
    }
    case 'mega': {
      // a megastructure: fused masses, inner streets (lit slots across), cores, arches at its foot, one huge advert
      const n = r.int(2, 4);
      let cx = x;
      const vols = [];
      for (let k = 0; k < n; k++) { const vw = k === n - 1 ? x + w - cx : Math.round((w / n) * r.range(0.8, 1.2)); vols.push({ x: cx, w: vw, h: Math.round(h * r.range(0.7, 1)) }); cx += vw; }
      vols.forEach((v, k) => vol(k, v.x, v.w, v.h, { mood: k % 2 ? 'homes' : 'poor', lw: k ? u : undefined }));
      for (let k = r.int(2, 4); k > 0; k--) {
        const sy = yb - Math.round(h * r.range(0.2, 0.7)), sh = 2 * u + 1;
        const G = WL[r.pick(['amber', 'cool', 'magenta', 'green'])];
        s.rect(x, sy, w, sh, { c: CLS[D].R[0], e: 0 });
        for (let xx = x + u; xx < x + w - u; xx += 2 * u) if (hash2(xx, sy, 5) < 0.6) s.rect(xx, sy + sh - u, u, Math.max(1, u >> 1), { c: G[0], e: dim(G[2], eK) });
      }
      if (D > 0) for (let ax = x + 4 * u; ax < x + w - 12 * u; ax += r.int(14, 22) * u) { const aw = 6 * u, ah = 7 * u; s.rect(ax, yb - ah, aw, ah, { c: CLS[D].R[0], e: 0 }); s.ellipse(ax + (aw >> 1), yb - ah, aw >> 1, 2 * u, { c: CLS[D].R[0], e: 0 }); s.hline(ax, yb - 2, aw, { c: PAL.winAmber[0], e: dim(PAL.winAmber[1], eK) }); }
      vols.forEach((v, k) => crown(s, v.x, yb - v.h, v.w, T, r.fork('c' + k), D, out, eK));
      const big = vols.reduce((a, v) => (v.w > a.w ? v : a), vols[0]);
      const aw = Math.min(big.w - 2 * u, r.int(14 * u, 26 * u)), ah = Math.min(Math.round(big.h * 0.4), r.int(9 * u, 16 * u));
      if (aw > 6 * u) panel(s, big.x + ((big.w - aw) >> 1), yb - big.h + 3 * u, aw, ah, r.fork('ad'), D, eK);
      break;
    }
    case 'round': {
      vol(0, x, w, h, { round: true, mood: r.pick(['offices', 'hotel', 'homes']) });
      // the ring of the crown and a spire
      s.rect(x - u, yb - h - u, w + 2 * u, u + 1, T(2));
      const G = WL[r.pick(['cyan', 'white', 'magenta'])];
      s.hline(x, yb - h + u, w, { c: G[0], e: dim(G[2], eK) });
      const sh = r.int(6, 14) * u;
      s.vline(x + (w >> 1), yb - h - u - sh, sh, T(2));
      beacon(s, x + (w >> 1), yb - h - u - sh - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
      break;
    }
    case 'slant': {
      // a sloping top with a line of light along it
      const drop = Math.round(Math.min(w * 0.8, h * 0.25)), left = r.chance(0.5);
      vol(0, x, w, h, {});
      s.poly(left ? [x - 1, yb - h - 1, x + w + 1, yb - h + drop, x + w + 1, yb - h - 1] : [x - 1, yb - h + drop, x - 1, yb - h - 1, x + w + 1, yb - h - 1], { erase: true });
      const N = PAL[r.pick(NEONS)];
      s.line(left ? x : x, left ? yb - h : yb - h + drop, left ? x + w - 1 : x + w - 1, left ? yb - h + drop : yb - h, { c: N[1], e: dim(N[2], eK) });
      break;
    }
    case 'screen': {
      // a tower carrying a giant screen on its face
      vol(0, x, w, h, {});
      crown(s, x, yb - h, w, T, r.fork('c'), D, out, eK);
      const sw = Math.round(w * r.range(0.5, 0.8)), sh = Math.round(h * r.range(0.25, 0.45));
      const sx = x + r.int(u, Math.max(u, w - sw - u)), sy = yb - h + r.int(2 * u, Math.max(2 * u, Math.round(h * 0.4)));
      s.rect(sx - 1, sy - 1, sw + 2, sh + 2, T(0));
      panel(s, sx, sy, sw, sh, r.fork('sc'), D, eK);
      break;
    }
    case 'needle': {
      const cx = x + (w >> 1), sw = Math.max(2, Math.round(w * 0.3));
      const podY = yb - Math.round(h * r.range(0.62, 0.78)), podH = Math.max(3, Math.round(w * 0.5));
      s.rect(cx - (sw >> 1), podY, sw, yb - podY, T(1)).vline(cx - (sw >> 1), podY, yb - podY, T(2));
      s.rect(x, podY - podH, w, podH, T(1)).hline(x, podY - podH, w, T(3)).hline(x, podY - 1, w, T(0));
      for (let xx = x + 1; xx < x + w - 1; xx += D === 0 ? 2 : 3) s.rect(xx, podY - podH + (podH >> 1), D === 0 ? 1 : 2, Math.max(1, u >> 1), { c: PAL.winCool[0], e: dim(PAL.winCool[2], eK) });
      const mh = podY - podH - (yb - h);
      s.vline(cx, yb - h, mh, T(2));
      beacon(s, cx, yb - h - (D === 0 ? 1 : D === 1 ? 2 : 3), D, out);
      if (mh > 8 * u) beacon(s, cx + 1, yb - h + (mh >> 1), D, out);
      break;
    }
    default: {
      vol(0, x, w, h, {});
      crown(s, x, yb - h, w, T, r.fork('c'), D, out, eK);
      // a vertical sign hung on a corner
      if (D > 0 && r.chance(0.4)) panel(s, r.chance(0.5) ? x + u : x + w - 5 * u, yb - h + r.int(4, 12) * u, 4 * u, Math.min(h >> 1, r.int(14, 26) * u), r.fork('vs'), D, eK);
    }
  }
  return tops;
}

/**
 * Slab -> Piece; the recorded beacons and flickers become fx (those outside the sprite are dropped). The sprite is
 * exported flat and pre-lit, without the normals and levels of Slab.done(): the far rows are unlit and baked flat,
 * and skipping them halves the time these large slabs take to make.
 */
function piece(b, out, info) {
  for (const f of out) {
    if (!(f.x >= 0 && f.x < b.w && f.y >= 0 && f.y < b.h)) continue;
    if (f.kind === 'flicker') {
      // anchored at the window's bottom-left texel, so that the scene lays its card exactly on it
      b.fxAt(f.x, f.y + f.h, 'flicker', 0);
      Object.assign(b.fx[b.fx.length - 1], { w: f.w, h: f.h, rgb: f.rgb });
    } else b.fxAt(f.x, f.y, f.kind, 0);
  }
  const S = b.s, n = b.w * b.h, sd = createSpriteData(b.w, b.h);
  sd.albedo.set(S.albedo);
  for (let i = 0, j = 0, k = 0; i < n; i++, j += 4, k += 3) {
    if (!S.albedo[j + 3]) continue;
    sd.emissive[j] = S.emissive[k]; sd.emissive[j + 1] = S.emissive[k + 1]; sd.emissive[j + 2] = S.emissive[k + 2];
  }
  const p = { name: b.name, sprite: sd, w: b.w, h: b.h, ax: b.ax, ay: b.ay, casts: false, info };
  if (b.fx.length) p.fx = b.fx;
  return p;
}

/**
 * One building of the far city (a landmark). Anchor bottom-centre.
 * @param {number} seed
 * @param {{depth?: number|string, kind?: string, w?: number, h?: number, shift?: number, mood?: string, name?: string}} [o]
 * @returns {Object} Piece (flat, pre-lit; fx: 'beacon', 'flicker')
 */
export function makeFarTower(seed, o = {}) {
  const r = new Rng(seed);
  const D = depthOf(o.depth), C = CLS[D], u = C.u;
  const kind = o.kind || r.pick(FAR_KINDS);
  const w = o.w || r.int(KIND_W[kind][0], KIND_W[kind][1]) * u;
  const h = o.h || Math.round(r.range(KIND_H[kind][0], KIND_H[kind][1]) * [190, 280, 380][D]);
  const mx = kind === 'skeleton' ? Math.round(w * 0.8) : 3 * u, head = kind === 'skeleton' ? 24 * u : 20 * u;
  const b = new Slab(o.name || `ciudad-${C.key}-${kind}`, w + 2 * mx, h + head, { ax: 'center' });
  const out = [];
  building(b.s, mx, b.h, w, h, kind, r.fork('b'), D, out, { shift: o.shift || 0, mood: o.mood });
  return piece(b, out, { depth: C.key, kind });
}

/**
 * A strip of far city for one row: a hazier back row of tall buildings, a darker front row of every shape (no two
 * neighbours alike, skybridges between some), a band of old low blocks at the foot. Anchor bottom-left.
 * @param {number} seed
 * @param {{depth?: number|string, w?: number, h?: number, density?: number, kinds?: string[], name?: string}} [o]
 *        w: 128 .. 2048 (default 1024); h: the tallest (default by class 190 / 280 / 380); density 0 .. 1
 *        (default 0.85); kinds: the shapes allowed (default FAR_KINDS)
 * @returns {Object} Piece (flat, pre-lit; fx: 'beacon', 'flicker'; info: { depth, kinds })
 */
export function makeFarStrip(seed, o = {}) {
  const r = new Rng(seed);
  const D = depthOf(o.depth), C = CLS[D], u = C.u;
  const w = clamp(Math.round(o.w || 1024), 128, 2048);
  const hMax = o.h || [190, 280, 380][D];
  const head = 26 * u, H = hMax + head;
  const density = o.density === undefined ? 0.85 : clamp(o.density, 0, 1);
  const allowed = o.kinds || FAR_KINDS;
  const b = new Slab(o.name || 'ciudad-' + C.key, w, H);
  const s = b.s, out = [];
  const used = [];
  // a deck of shapes, reshuffled when it runs out, never the same twice running
  let deck = [];
  let last = null;
  const nextKind = (rr, row) => {
    for (let k = 0; k < 20; k++) {
      if (!deck.length) deck = rr.shuffle(allowed.filter((q) => q !== 'oldlow' || row === 0));
      const q = deck.pop();
      if (q !== last && (row === 0 || q !== 'needle' || rr.chance(0.5))) { last = q; return q; }
    }
    return 'slab';
  };
  for (const row of [1, 0]) {
    let x = r.int(-C.col[1] * 2, 0), i = 0, prev = null;
    while (x < w) {
      const rr = r.fork(`r${row}n${i++}`);
      const kind = nextKind(rr, row);
      const bw = Math.round(rr.int(KIND_W[kind][0], KIND_W[kind][1]) * u * (row ? 0.9 : 1));
      const hk = (row ? 1 : 0.8) * hMax;
      const bh = Math.round(hk * rr.range(KIND_H[kind][0], KIND_H[kind][1]) * (row ? rr.range(0.85, 1) : rr.range(0.7, 1)));
      const tops = building(s, x, H, bw, bh, kind, rr, D, out, { shift: row, eK: row ? 0.78 : 1 });
      used.push(kind);
      // a skybridge to the neighbour when both are tall enough and close
      if (prev && x - (prev.x + prev.w) < 18 * u && x - (prev.x + prev.w) >= 0 && D > 0 && rr.chance(0.45)) {
        const lo = Math.max(...tops.map((t) => t.top), prev.top);
        const by = Math.round(lo + (H - lo) * rr.range(0.15, 0.55)), bh2 = 2 * u + (D === 2 ? 3 : 0);
        const T = tones(D, row);
        const x0 = prev.x + prev.w - 1, len = x - x0 + 1;
        if (len > 1) {
          const G = WL[rr.pick(['cool', 'warm', 'cyan', 'white', 'magenta'])];
          s.rect(x0, by, len, bh2, T(2)).hline(x0, by, len, T(3)).hline(x0, by + bh2 - 1, len, T(0));
          for (let xx = x0 + 1; xx < x0 + len - 1; xx += D === 2 ? 4 : 2) s.rect(xx, by + 1 + (D === 2 ? 1 : 0), D === 2 ? 2 : 1, Math.max(1, bh2 - (D === 2 ? 4 : 2)), { c: G[0], e: dim(G[2], row ? 0.78 : 1) });
        }
      }
      const right = tops.reduce((a, t) => (t.x + t.w > a.x + a.w ? t : a), tops[0] || { x, w: bw, top: H - bh });
      prev = { x: right.x, w: right.w, top: right.top };
      const loose = row ? 1.05 - density : 1.5 - density;
      x += bw + rr.int(row ? 0 : 2 * u, Math.max(1, Math.round(28 * u * loose)));
    }
  }
  // the old low blocks in front: they hide the feet of the towers and close the horizon
  let x = r.int(-10 * u, 0), i = 0;
  while (x < w) {
    const rr = r.fork('low' + i++);
    const lw = rr.int(10 * u, 28 * u), lh = rr.int(2, 6) * C.FH[1] + 2 * u;
    building(s, x, H, lw, lh, 'oldlow', rr, D, out, { shift: 0 });
    // the glow of the shops at its foot
    if (D > 0) { const G = WL[rr.pick(['amber', 'warm', 'magenta', 'cyan'])]; s.hline(x + 1, H - 1, lw - 2, { c: G[0], e: G[1] }); }
    x += lw + (rr.chance(0.25) ? rr.int(1, 4) * u : 0);
  }
  return piece(b, out, { depth: C.key, kinds: used });
}
