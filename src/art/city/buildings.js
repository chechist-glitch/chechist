// AZAHAR - city kit, buildings: the facades of the street. Six engineered styles, all worn, all overloaded
// with services and signs:
//   tenement  raw concrete frame with coloured infill panels, exposed conduits and cable trays, AC rows
//   tile      glazed-tile corner block: a projecting corner tower with ribbon windows, a glass-block stair
//   workshop  corrugated-metal shed over blockwork: roller shutters (some half open on a lit garage), sawtooth roof
//   plaster   old plastered walk-up with wrought-iron balconies, buried under retrofits
//   glass     glass-and-steel infill: a curtain wall with lit offices behind it, plant screen on the roof
//   galeria   stacked units behind open walkways - a vertical market with its stair behind steel mesh
//
// GEOMETRY (surface px, top-left origin): the ground storey is the bottom 92 rows, every upper storey 74 rows,
// above them `top` rows of parapet / cornice / roof profile. The ground storey is a row of narrow shop modules
// (shops.js), one entrance, and piers between them.
// DEPTH: the wall face is level 4 (LV.wall); recesses go down to 0, frames, sills, pipes and trays up to 12.
// Everything deeper is a child slab: balconies, cages, annexes, AC units, signs, ducts, scaffolds (negative dz,
// in front), room cards behind lit windows and shopfronts (positive dz, behind the wall), roof clutter (ROOF_DZ).

import { valueNoise2, hash2, mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, FONT_TALL, toGlyphs } from '../font.js';
import { M, LV, LIGHT, GLOWS, DZ_FLUSH, DZ_CLEAR, dzOf, Rng, Slab, edges, glow, dim, led, revolve } from './core.js';
import { recordBond } from './bond.js';
import { grime, streaks, rustRun, crack, brickPatch, poster, posters, graffiti, sticker, drainpipe, conduit, cable, junctionBox,
  vent, fanVent, meterBox, intercom, cctv, numberPlate, wallLamp } from './fixtures.js';
import { paintWindow, paintDoor, paintShutter, isLit } from './windows.js';
import { buildShop, SHOP_TYPES } from './shops.js';
import { makeBladeSign, makeNeonSign, makeAdPanel, makeHangingSign, makeLedTicker, makeLightbox, makeSignStack, SIGN_TEXTS } from './signs.js';
import { makeBalcony, makeACUnit, makeFireEscape, makeLadder, makeDish, makeLaundryLine, makePlanter, makeBracketLamp, makeDuctRun,
  makeCanopy, makeRailing, makeCage, makeMezzanine, makeScaffold, makePipeRun, potPlant, gasBottle, chair, crateStack, plasticStool, rubbishBag,
  garment } from './attachments.js';
import { makeRoofSet, ROOF_DZ } from './roofs.js';

/** Storey heights in px. */
export const GROUND_H = 92;
export const FLOOR_H = 74;
const GROUND = GROUND_H;
const FLOOR = FLOOR_H;
const IR = PAL.iron;

/** The building styles. */
export const BUILDING_STYLES = ['tenement', 'tile', 'workshop', 'plaster', 'glass', 'galeria'];

// ---------------------------------------------------------------------------------------------------------
// Wall textures - colour only, they never touch the levels. Each records its bond (bond.js): the joint map that
// src/destruct breaks along.
// ---------------------------------------------------------------------------------------------------------

/** Cast concrete: formwork panels in slightly different tones, pour joints, tie holes. */
function texConcrete(s, x, y, w, h, R, rnd) {
  const pw = rnd.pick([44, 52, 60]);
  const ph = 37;
  const ox = rnd.int(0, pw - 1);
  recordBond(s, { kind: 'panel', x, y, w, h, bw: pw, bh: ph, ox, joint: 'start' });
  for (let py = y; py < y + h; py += ph) {
    const hh = Math.min(ph, y + h - py);
    for (let px = x - ox; px < x + w; px += pw) {
      const a = Math.max(x, px);
      const e = Math.min(x + w, px + pw);
      if (e <= a) continue;
      const t = rnd.pick([0, 0, 0, 0.22, -0.22, -0.35, 0.15]);
      if (t) s.rect(a, py, e - a, hh, { sh: t, atop: true });
      if (px > x) s.vline(px, py, hh, { sh: -0.45, atop: true });
      for (const [tx, ty] of [[9, 9], [pw - 10, 9], [9, 27], [pw - 10, 27]]) {
        const qx = px + tx;
        const qy = py + ty;
        if (qx > x && qx < x + w - 1 && qy < y + h - 1) s.px(qx, qy, { sh: -1.3, atop: true }).px(qx, qy + 1, { sh: 0.5, atop: true });
      }
    }
    if (py > y) s.hline(x, py, w, { sh: -0.45, atop: true });
  }
}

/** Glazed tiles on a square grid: joints, a few off-tone tiles, now and then one missing. */
function texTile(s, x, y, w, h, R, rnd, size = 6) {
  const seed = rnd.int(1, 99999);
  const joint = mix(R[2], R[1], 0.7);
  recordBond(s, { kind: 'azulejo', x, y, w, h, bw: size, bh: size });
  s.clipped(x, y, w, h, () => {
    s.bricks(x, y, w, h, size, size, (cx, cy, cw, ch, col, row, r) => {
      if (r > 0.94) s.rect(cx, cy, cw, ch, { c: R[3], atop: true });
      else if (r < 0.08) s.rect(cx, cy, cw, ch, { c: mix(R[2], R[1], 0.5), atop: true });
      else if (r > 0.5 && r < 0.508) s.rect(cx, cy, cw, ch, { c: M.conc[1], g: GLOSS.concrete, atop: true });
    }, { offset: 0, seed });
    for (let xx = x + size - 1; xx < x + w; xx += size) s.vline(xx, y, h, { c: joint, atop: true });
    for (let yy = y + size - 1; yy < y + h; yy += size) s.hline(x, yy, w, { c: joint, atop: true });
  });
}

/** Corrugated sheet: ribs every 4 px, sheet laps with screws, a few replaced sheets. */
function texCorrugated(s, x, y, w, h, R, rnd) {
  const lt = { c: mix(R[2], R[3], 0.55), atop: true };
  const dk = { c: mix(R[2], R[1], 0.55), atop: true };
  for (let xx = x; xx < x + w; xx++) {
    const k = (xx - x) & 3;
    if (k === 0) s.vline(xx, y, h, lt); else if (k === 2) s.vline(xx, y, h, dk);
  }
  const lap = rnd.int(18, 40);
  recordBond(s, { kind: 'chapa', x, y, w, h, bw: 24, bh: 46, oy: 46 - lap, mortar: 2, joint: 'start' });
  for (let yy = y + lap; yy < y + h - 4; yy += 46) {
    s.hline(x, yy, w, { c: R[0], atop: true }).hline(x, yy + 1, w, { c: R[3], atop: true });
    for (let xx = x + 2; xx < x + w; xx += 8) s.px(xx, yy + 3, { c: R[4], atop: true });
  }
  const n = Math.round((w * h) / 16000);
  for (let i = 0; i < n; i++) {
    const px = x + 4 * rnd.int(0, Math.max(0, Math.floor((w - 24) / 4)));
    s.rect(px, y + rnd.int(0, Math.max(0, h - 46)), 24, 46, { c: rnd.pick([M.rustDark[2], M.metalPale[2], M.paintCream[1]]), a: 0.45, atop: true });
  }
}

/** Running-bond brick, low contrast. */
function texBrick(s, x, y, w, h, R, rnd) {
  const seed = rnd.int(1, 99999);
  recordBond(s, { kind: 'ladrillo', x, y, w, h, bw: 8, bh: 4, offset: 4 });
  s.rect(x, y, w, h, { c: R[1], atop: true });
  s.bricks(x, y, w, h, 8, 4, (cx, cy, cw, ch, col, row, r) => {
    s.rect(cx, cy, Math.max(1, cw - 1), Math.max(1, ch - 1), { c: r > 0.86 ? R[3] : r < 0.16 ? mix(R[2], R[1], 0.55) : R[2], atop: true });
  }, { seed });
}

/** Old paint on render: broad lighter and darker fields with ragged borders. */
function texPlaster(s, x, y, w, h, R, rnd) {
  recordBond(s, { kind: 'enfoscado', x, y, w, h, bw: 0, bh: 0 });
  const n = Math.round((w * h) / 8000);
  s.clipped(x, y, w, h, () => {
    for (let i = 0; i < n; i++) {
      s.blotch(x + rnd.int(0, w), y + rnd.int(0, h), rnd.int(16, 40), rnd.int(10, 26), { sh: rnd.pick([-0.3, 0.3, -0.45, 0.25]), atop: true }, { seed: rnd.int(1, 9999), rough: 0.8 });
    }
  });
}

/** Blocks (ashlar stone, concrete blockwork): tone per block, dark joints below and to the right. */
function texBlock(s, x, y, w, h, R, rnd, bw = 14, bh = 7) {
  const seed = rnd.int(1, 99999);
  recordBond(s, { kind: 'bloque', x, y, w, h, bw, bh, offset: Math.round(bw * 0.5) });
  s.bricks(x, y, w, h, bw, bh, (cx, cy, cw, ch, col, row, r) => {
    if (r > 0.82) s.rect(cx, cy, cw, ch, { sh: 0.3, atop: true }); else if (r < 0.18) s.rect(cx, cy, cw, ch, { sh: -0.3, atop: true });
    s.hline(cx, cy + ch - 1, cw, { sh: -0.7, atop: true }).vline(cx + cw - 1, cy, ch - 1, { sh: -0.7, atop: true });
  }, { seed });
}

// ---------------------------------------------------------------------------------------------------------
// Small things painted straight onto the wall
// ---------------------------------------------------------------------------------------------------------

/** A cable tray under a row of windows: brackets, the tray lip on LV.sill, cables lying in it, loops spilling out. */
function cableTray(s, x, y, w, rnd) {
  const T = M.metalPale;
  for (let bx = x + 4; bx < x + w - 3; bx += 24) s.rect(bx, y + 3, 2, 3, { c: IR[2], h: LV.pilaster, g: GLOSS.iron });
  s.hline(x + 2, y, w - 5, { c: PAL.rubber[0], h: LV.sill, g: 0.3 });
  s.hline(x + 1, y + 1, w - 2, { c: PAL.rubber[1], h: LV.sill, g: 0.3 });
  s.rect(x, y + 2, w, 2, { c: T[1], h: LV.sill, g: GLOSS.metal }).hline(x, y + 2, w, T[3]);
  for (let lx = x + rnd.int(8, 28); lx < x + w - 16; lx += rnd.int(28, 64)) s.sag(lx, y + 4, lx + rnd.int(8, 14), y + 4, rnd.int(4, 8), { c: PAL.rubber[rnd.int(0, 1)], h: LV.sill, g: 0.3 });
  for (let lx = x + rnd.int(20, 50); lx < x + w - 8; lx += rnd.int(50, 90)) s.rect(lx, y - 2, 5, 4, { c: T[2], h: LV.sill + 1, g: GLOSS.metal }).hline(lx, y - 2, 5, T[4]);
}

/** A small split-AC box painted on the wall (14 x 9, LV.sill) with its condensate pipe. */
function miniAC(s, x, y, rnd) {
  const A = rnd.pick([M.paintWhite, M.paintCream, M.metalPale]);
  s.rect(x, y, 14, 9, { c: A[2], h: LV.sill, g: GLOSS.paint }).hline(x, y, 14, A[4]).hline(x, y + 8, 14, A[0]);
  s.circle(x + 5, y + 4, 3, { c: IR[0], h: LV.pilaster, g: 0.2 });
  s.hline(x + 3, y + 4, 5, { c: A[1], h: LV.sill }).vline(x + 5, y + 2, 5, { c: A[1], h: LV.sill });
  for (let yy = y + 2; yy < y + 7; yy += 2) s.hline(x + 10, yy, 3, A[1]);
  s.vline(x + 13, y + 9, rnd.int(4, 10), { c: A[1], h: LV.band });
  if (rnd.chance(0.5)) led(s, x + 12, y + 7, 'green');
}

/** A little backlit sign painted on the wall: face on LV.band inside a frame on LV.frame, dark print. */
function miniSign(s, x, y, w, text, gname, off) {
  const C = GLOWS[gname] || GLOWS.white;
  const face = C[C.length - 2];
  s.rect(x, y, w, 11, { c: M.metal[1], h: LV.frame, g: GLOSS.metal, e: 0 });
  s.rect(x + 1, y + 1, w - 2, 9, off ? { c: mix(face, IR[0], 0.72), h: LV.band, g: GLOSS.glass, e: 0 } : { c: mix(face, IR[0], 0.55), e: dim(face, 0.5), h: LV.band, g: GLOSS.glass });
  s.clipped(x + 1, y + 1, w - 2, 9, () => s.text(text, x + (w >> 1), y + 3, { font: FONT_TINY, mat: off ? { c: IR[1], e: 0 } : { c: IR[0], e: dim(C[0], 0.3) }, align: 'center' }));
}

/** A narrow flat door (leaf on LV.leaf) with a small light over it and, sometimes, a security gate. */
function miniDoor(s, x, y, w, h, T, gname, rnd) {
  s.rect(x, y, w, h, { c: IR[0], h: LV.glass, g: 0.1, e: 0 });
  s.rect(x + 1, y + 1, w - 2, h - 1, { c: T[2], h: LV.leaf, g: GLOSS.paint, e: 0 });
  s.frame(x + 3, y + 18, w - 6, h - 24, T[1]).hline(x + 4, y + h - 7, w - 8, T[3]);
  const W = gname ? GLOWS[gname] : null;
  s.rect(x + 4, y + 4, w - 8, 10, W ? glow(W[1], 0.6, LV.glass) : { c: PAL.glass[0], h: LV.glass, g: GLOSS.glass, e: 0 });
  s.rect(x + w - 5, y + Math.round(h * 0.55), 2, 4, { c: M.brass[3], h: LV.sash, g: GLOSS.metal });
  s.noise(x + 1, y + h - 12, w - 2, 12, [null, null, { sh: -0.6, atop: true }], { scale: 5, seed: rnd.int(1, 9999) });
  if (rnd.chance(0.35)) {
    for (let xx = x + 2; xx < x + w - 1; xx += 3) s.vline(xx, y + 1, h - 1, { c: IR[2], h: LV.grille, g: GLOSS.iron, e: 0 });
    s.hline(x + 1, y + Math.round(h / 2), w - 2, { c: IR[3], h: LV.grille, e: 0 });
  }
  s.rect(x - 1, y + h - 2, w + 2, 2, { c: M.stone[2], h: LV.band, g: GLOSS.stone, e: 0 });
}

// ---------------------------------------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------------------------------------

function bayGrid(W, edge, target) {
  const inner = W - 2 * edge;
  const n = Math.max(3, Math.round(inner / target));
  const bw = inner / n;
  const x = (i) => Math.round(edge + bw * i);
  return { n, bw, edge, x, w: (i) => x(i + 1) - x(i), cx: (i) => Math.round(edge + bw * (i + 0.5)) };
}

/** Which cells are lit: the top `frac` of a clustered noise, so that lit windows come in groups. */
function litSet(nb, nUp, seed, frac) {
  const cells = [];
  for (let f = 1; f <= nUp; f++) {
    for (let i = 0; i < nb; i++) cells.push({ k: f * 100 + i, n: 0.55 * valueNoise2(i * 0.75 + 3.1, f * 0.9 + 7.7, seed) + 0.45 * hash2(i, f, seed + 5) });
  }
  cells.sort((a, b) => b.n - a.n || a.k - b.k);
  const set = new Set();
  const n = Math.round(cells.length * frac);
  for (let i = 0; i < n; i++) set.add(cells[i].k);
  return (i, f) => set.has(f * 100 + i);
}

const LIT_HOME = ['warm', 'warm', 'warm', 'sheer', 'sheer', 'silhouette', 'cold', 'tv', 'tv', 'blind', 'shade', 'magenta', 'litshutter', 'amber', 'amber'];
const LIT_WORK = ['cold', 'cold', 'cold', 'blind', 'warm', 'tv', 'magenta', 'shade', 'amber'];
const DARK_HOME = ['dark', 'dark', 'dark', 'dark', 'curtain', 'curtain', 'halfshutter', 'halfshutter', 'shutter', 'shutter', 'plant', 'cat'];

function pickState(lit, rnd, o = {}) {
  if (lit) return rnd.pick(o.work ? LIT_WORK : LIT_HOME);
  if (rnd.chance(o.derelict === undefined ? 0.06 : o.derelict)) return rnd.pick(['broken', 'boarded']);
  return rnd.pick(DARK_HOME);
}

// ---------------------------------------------------------------------------------------------------------
// Ground storey: narrow shop units, one entrance, piers
// ---------------------------------------------------------------------------------------------------------

function planGround(ctx) {
  const { W, rnd, o, def } = ctx;
  const pier = def.pier;
  const r = rnd.fork('plan');
  const want = Array.isArray(o.shops) ? o.shops.slice() : null;
  const portalW = 64;
  const avail = W - 2 * pier - portalW;
  let ns = want ? want.length : Math.max(1, Math.round(avail / (92 + pier)));
  let sw = Math.floor(avail / ns) - pier;
  while (sw > 160) { ns++; sw = Math.floor(avail / ns) - pier; }
  while (sw < 72 && ns > 1) { ns--; sw = Math.floor(avail / ns) - pier; }
  const pw = W - 2 * pier - ns * (sw + pier);
  const pi = r.int(0, ns);
  const pool = r.shuffle(def.shops);
  const segs = [];
  let x = pier;
  for (let i = 0; i <= ns; i++) {
    if (i === pi) { segs.push({ kind: 'portal', x, w: pw }); x += pw + pier; }
    if (i < ns) { segs.push({ kind: 'shop', x, w: sw, type: want ? want[i] : pool[i % pool.length] }); x += sw + pier; }
  }
  return segs;
}

function groundStorey(ctx) {
  const { b, W, rnd, def } = ctx;
  const segs = ctx.segs = def.plan ? def.plan(ctx) : planGround(ctx);
  for (const g of segs) {
    if (g.kind === 'shop') {
      const mod = buildShop(g.type, g.w, GROUND, rnd.fork('shop' + g.x), { wall: ctx.G, trim: def.trims ? rnd.fork('trim' + g.x).pick(def.trims) : undefined });
      b.embed(mod, g.x, ctx.gy);
    } else if (g.kind === 'portal') def.portal(ctx, g.x, g.w);
    else def.paintBay(ctx, g);
  }
  ctx.piers = [];
  let x = 0;
  for (const g of segs) { ctx.piers.push({ x, w: g.x - x }); x = g.x + g.w; }
  ctx.piers.push({ x, w: W - x });
  for (const p of ctx.piers) if (p.w > 0) def.pierPaint(ctx, p.x, p.w);
  // what the shops hang in front of the wall (signs, awnings, canopies) is taken: later signs keep clear of it
  for (const p of b.parts) if (p.dz < 0) claim(ctx, 'sign', rectOf(p.piece, p.dx, ctx.H - p.dy));
}

/** A pier between two shop units: shaft, cap, base block, splash dirt, paper. */
function pier(ctx, x, w, R, o = {}) {
  const { s, H, rnd } = ctx;
  const y = ctx.gy;
  const lv = o.level || LV.frame;
  const r = rnd.fork('pier' + x);
  const g = o.g === undefined ? GLOSS.concrete : o.g;
  s.rect(x, y, w, GROUND, { c: R[2], h: lv, g });
  if (o.tex) o.tex(s, x, y, w, GROUND, r);
  s.rect(x, y, w, 3, { c: R[3], h: lv + 1, g });
  const B = o.base || R;
  s.rect(x, H - 10, w, 10, { c: B[1], h: lv + 1, g: GLOSS.stone }).hline(x, H - 10, w, B[3]);
  s.noise(x, H - 30, w, 20, [null, null, null, { sh: -0.5, atop: true }, { sh: -0.9, atop: true }], { scale: 8, seed: r.int(1, 9999) });
  if (o.clean) return;
  if (w >= 14) posters(s, x + 1, y + 22, w - 2, 36, r);
  else {
    if (r.chance(0.4)) poster(s, x + 1, y + r.int(24, 44), w - 2, 13, r);
    for (let k = 0; k < 2; k++) if (r.chance(0.7)) sticker(s, x + r.int(1, Math.max(1, w - 5)), y + r.int(14, 62), r);
  }
}

/** A street door in its bay: frame, lamp, number plate, intercom, stickers. Returns the door rectangle. */
function portalDoor(ctx, x, w, p) {
  const { b, s, H } = ctx;
  const r = ctx.rnd.fork('portal');
  const dw = p.dw || 36;
  const dh = p.dh || 68;
  const t = p.t || 3;
  const dx = x + Math.round((w - dw) / 2);
  const dy = H - dh;
  const cx = dx + (dw >> 1);
  paintDoor(b, dx, dy, dw, dh, { kind: p.kind, rnd: r, R: p.R, frame: { R: p.S, t }, glow: p.glow });
  if (p.lamp === 'tube') wallLamp(b, cx, dy - t - 5, 'tube', p.lampColor || 'fluor', { len: dw - 6, intensity: 0.9, radius: 70 });
  else if (p.lamp) wallLamp(b, cx, dy - 19, 'bulkhead', p.lampColor || 'fluor', { intensity: 0.9, radius: 66 });
  if (p.number !== false) {
    const num = String(r.int(1, 99));
    const nw = s.measure(num, FONT_TINY).w + 4;
    numberPlate(s, cx - (nw >> 1), p.lamp === 'tube' ? dy - t - 19 : dy - t - 10, num, p.plate || M.tileBlue);
  }
  const side = dx + dw + t + 1;
  if (side + 8 <= x + w) intercom(s, side, H - 52, r);
  if (dx - t - 9 >= x) {
    // letter box
    const lx = dx - t - 9;
    s.rect(lx, H - 50, 8, 6, { c: M.metalPale[1], h: LV.band, g: GLOSS.metal }).hline(lx, H - 50, 8, M.metalPale[3]).hline(lx + 2, H - 48, 4, IR[0]);
  }
  for (let i = 0; i < 3; i++) if (r.chance(0.6)) sticker(s, r.chance(0.5) ? dx - t - r.int(4, 8) : dx + dw + t + r.int(0, 4), H - r.int(18, 40), r);
  return { dx, dy, dw, dh, cx };
}

/** The old house door: panelled wood in a stone arch with a lit fanlight and gilded numerals. */
function portalWood(ctx, x, w) {
  const { b, s, H } = ctx;
  const r = ctx.rnd.fork('portal');
  const S = ctx.S;
  const dw = 38;
  const dh = 66;
  const dx = x + Math.round((w - dw) / 2);
  const dy = H - dh;
  const cx = dx + dw / 2;
  paintDoor(b, dx, dy, dw, dh, { kind: 'wood', rnd: r, frame: { R: S, t: 3 } });
  const cy = dy - 3;
  const rr = dw / 2;
  const glassM = glow(GLOWS.warm[1], 0.55, LV.glass);
  const ringM = { c: S[3], h: LV.frame, g: GLOSS.stone, e: 0 };
  const rad = (a) => (a * Math.PI) / 180;
  s.fill(dx - 3, cy - rr - 3, dw + 6, rr + 3, (px, py) => {
    const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
    return d <= rr ? glassM : d <= rr + 3 ? ringM : null;
  });
  const bar = { c: M.paintBlack[2], h: LV.sash, g: GLOSS.iron, e: 0 };
  for (const a of [30, 60, 90, 120, 150]) s.line(Math.round(cx), cy - 1, Math.round(cx + Math.cos(rad(a)) * (rr - 1)), Math.round(cy - Math.sin(rad(a)) * (rr - 1)), bar);
  s.fill(dx, cy - 8, dw, 8, (px, py) => (Math.hypot(px + 0.5 - cx, py + 0.5 - cy) <= 6 ? bar : null));
  for (const a of [20, 45, 70, 110, 135, 160]) {
    s.line(Math.round(cx + Math.cos(rad(a)) * (rr + 1)), Math.round(cy - Math.sin(rad(a)) * (rr + 1)), Math.round(cx + Math.cos(rad(a)) * (rr + 3)), Math.round(cy - Math.sin(rad(a)) * (rr + 3)), { c: S[1], atop: true });
  }
  s.poly([cx - 3, cy - rr - 5, cx + 3, cy - rr - 5, cx + 2, cy - rr + 1, cx - 2, cy - rr + 1].map(Math.round), { c: S[4], h: LV.pilaster, g: GLOSS.stone, e: 0 });
  s.text(String(r.int(1, 99)), Math.round(cx), cy - 15, { font: FONT_TINY, mat: { c: M.brass[4], h: LV.leaf, e: 0 }, align: 'center' });
  b.light(cx, cy - 8, { color: LIGHT.warm, intensity: 0.5, radius: 54, dz: -8, tag: 'window' });
  const side = dx + dw + 4;
  if (side + 8 <= x + w) intercom(s, side, H - 52, r);
}

// ---------------------------------------------------------------------------------------------------------
// Upper storeys
// ---------------------------------------------------------------------------------------------------------

/**
 * Paint the windows of every upper cell of a housing facade. cfg: { derelict, pre(f, y), back(cell, y, rnd),
 * win(cell, rnd) -> { kind, w, h, y, french, sill, surround, work } | null, floor(f, y) }.
 */
function homeCells(ctx, cfg) {
  const { b, g, nUp, rnd } = ctx;
  // the columns are not all alike: now and then a wider window, or a narrow tall one (a stair, a bathroom)
  const cr = rnd.fork('cols'), colScale = Array.from({ length: g.n }, () => cr.pick([1, 1, 1, 1, 1.35, 0.6]));
  for (let f = 1; f <= nUp; f++) {
    const y = ctx.yF(f);
    ctx.cells[f] = [];
    if (cfg.pre) cfg.pre(f, y);
    for (let i = 0; i < g.n; i++) {
      const r = rnd.fork(`c${f}.${i}`);
      const cell = ctx.cells[f][i] = { f, i, bx: g.x(i), bw: g.w(i), cx: g.cx(i), sp: ctx.spec.get(f * 100 + i) };
      if (cfg.back) cfg.back(cell, y, r);
      if (cell.sp) continue;
      let w = cfg.win(cell, r);
      if (!w) continue;
      const sc = colScale[i];
      if (sc !== 1 && !w.french && w.kind !== 'arch') w = { ...w, w: Math.max(8, Math.min(cell.bw - 6, Math.round(w.w * sc))), h: sc < 1 ? w.h + 4 : w.h, y: sc < 1 ? w.y - 2 : w.y };
      const state = pickState(ctx.isLit(i, f), r, { derelict: cfg.derelict, work: w.work });
      const wx = cell.cx - (w.w >> 1);
      paintWindow(b, wx, y + w.y, w.w, w.h, { kind: w.kind, state, rnd: r, deep: r.chance(ctx.deep), shutter: ctx.PR, sash: ctx.SR, sill: w.sill, surround: w.surround });
      Object.assign(cell, { x: wx, y: y + w.y, w: w.w, h: w.h, french: !!w.french, lit: isLit(state), state });
    }
    if (cfg.floor) cfg.floor(f, y);
  }
}

/** Cells that are covered by an advert or replaced by a bolted-on annex (decided before the windows are painted). */
function planSpecials(ctx) {
  const { g, nUp, rnd, def } = ctx;
  const sp = ctx.spec = new Map();
  const r = rnd.fork('specials');
  if (def.special) def.special(ctx);
  if (def.ad && nUp >= 2 && g.n >= 5 && r.chance(def.ad)) {
    for (let t = 0; t < 8; t++) {
      const f = r.int(2, nUp);
      const i = r.int(0, g.n - 3);
      if (sp.has(f * 100 + i) || sp.has(f * 100 + i + 1) || sp.has(f * 100 + i + 2)) continue;
      sp.set(f * 100 + i, 'ad').set(f * 100 + i + 1, 'covered').set(f * 100 + i + 2, 'covered');
      break;
    }
  }
  const nm = def.mezz ? r.int(def.mezz[0], def.mezz[1]) : 0;
  for (let k = 0; k < nm; k++) {
    const key = r.int(1, nUp) * 100 + r.int(0, g.n - 1);
    if (!sp.has(key)) sp.set(key, 'mezz');
  }
}

/** A lit office seen through the curtain wall, as a card behind it. Margins: 8 px sides, 4 top, 6 bottom. */
function officeCard(w, h, kind, rnd) {
  const c = new Slab('oficina', w, h);
  const s = c.s;
  const G = GLOWS[kind === 'lounge' ? rnd.pick(['warm', 'amber']) : kind === 'club' ? rnd.pick(['magenta', 'violet']) : rnd.pick(['fluor', 'cool', 'white', 'fluor'])];
  const k = 0.48;
  const fy = h - 6;
  s.rect(0, 0, w, h, glow(G[1], k, 0));
  s.rect(0, 0, w, 8, glow(G[2], k, 0));
  s.rect(0, fy - 8, w, 14, glow(G[0], k * 1.3, 0));
  s.rect(0, 0, 6, h, glow(G[0], k * 1.5, 0)).rect(w - 6, 0, 6, h, glow(G[0], k * 1.5, 0));
  const dk = { c: PAL.coat[0], e: dim(G[0], 0.26), h: 1, g: 0.1 };
  const bust = (px, yb) => s.roundRect(px - 5, yb - 8, 11, 9, 3, dk).oval(px - 2, yb - 14, 5, 6, dk);
  if (kind === 'club') {
    const cols = [PAL.neonCyan[2], PAL.neonAmber[2], PAL.neonGreen[2], PAL.neonMagenta[3], PAL.neonViolet[2]];
    for (let x = 9; x < w - 8; x += 4) s.px(x, 6 + Math.round(2 * Math.sin(x * 0.4)), { c: PAL.neonWhiteOff[1], e: cols[(x >> 2) % cols.length], h: 0 });
    s.rect(10, fy - 16, w - 20, 3, dk);
    for (let x = 14 + rnd.int(0, 6); x < w - 14; x += rnd.int(9, 16)) bust(x, fy - 15);
    for (let x = 12; x < w - 12; x += rnd.int(5, 8)) s.rect(x, 14, 2, rnd.int(3, 6), { c: PAL.coat[1], e: dim(rnd.pick(cols), 0.6), h: 0 });
    return c.done();
  }
  for (let x = 12; x < w - 16; x += 22) s.rect(x, 4, 12, 2, { c: PAL.paper[3], e: G[3], h: 0, g: GLOSS.glass });
  if (kind === 'lounge') {
    const sx = rnd.int(10, Math.max(10, w - 44));
    s.roundRect(sx, fy - 15, 30, 11, 3, dk).rect(sx - 2, fy - 20, 4, 16, dk).rect(sx + 28, fy - 20, 4, 16, dk);
    s.rect(sx + 6, fy - 36, 14, 10, glow(G[0], 0.9, 0)).frame(sx + 6, fy - 36, 14, 10, dk);
    const lx = sx > w / 2 ? 14 : w - 16;
    s.vline(lx, fy - 30, 26, dk).poly([lx - 4, fy - 30, lx + 4, fy - 30, lx + 2, fy - 37, lx - 2, fy - 37], { c: PAL.paper[3], e: G[3], h: 1, g: GLOSS.glass });
    if (rnd.chance(0.6)) bust(sx + rnd.int(8, 22), fy - 14);
    return c.done();
  }
  for (let x = 10 + rnd.int(0, 6); x < w - 24; x += rnd.int(22, 30)) {
    s.rect(x, fy - 14, 17, 2, dk).rect(x + 1, fy - 12, 1, 8, dk).rect(x + 15, fy - 12, 1, 8, dk);
    s.rect(x + 3, fy - 22, 8, 6, { c: PAL.neonWhiteOff[1], e: rnd.pick([PAL.winCool[3], PAL.neonCyan[1], PAL.neonWhite[1], PAL.winGreen[3]]), h: 1, g: GLOSS.glass }).rect(x + 6, fy - 16, 2, 2, dk);
    if (rnd.chance(0.5)) bust(x + 12, fy - 13);
  }
  const bx = rnd.int(10, Math.max(10, w - 28));
  s.rect(bx, 13, 16, 10, glow(PAL.neonWhite[0], 0.55, 0)).frame(bx, 13, 16, 10, dk);
  if (rnd.chance(0.5)) { const px = bx > w / 2 ? 10 : w - 14; s.rect(px, fy - 12, 5, 8, dk).blotch(px + 2, fy - 18, 5, 6, { c: PAL.leaf[0], e: dim(G[0], 0.3), h: 1 }, { seed: rnd.int(1, 999), rough: 0.7 }); }
  return c.done();
}

/** The inside of a workshop seen under a half-open shutter: floor, shelving, a car on stands, tyres, a drum. */
function garageCard(w, h, rnd) {
  const c = new Slab('taller-fondo', w, h);
  const s = c.s;
  const G = GLOWS.fluor;
  const fy = h - 6;
  s.rect(0, 0, w, h, glow(G[1], 0.42, 0));
  s.rect(0, fy - 12, w, 18, glow(G[0], 0.7, 0)).hline(0, fy - 12, w, glow(G[0], 0.4, 0));
  s.rect(0, 0, 6, h, glow(G[0], 0.3, 0)).rect(w - 6, 0, 6, h, glow(G[0], 0.3, 0));
  const dk = { c: PAL.coat[0], e: dim(G[0], 0.22), h: 1, g: 0.1 };
  for (let x = 14; x < w - 20; x += 34) s.rect(x, 10, 16, 2, { c: PAL.paper[3], e: G[3], h: 0, g: GLOSS.glass });
  const left = rnd.chance(0.5);
  const sx = left ? 9 : w - 37;
  for (let yy = 16; yy < fy - 18; yy += 9) {
    s.hline(sx, yy + 7, 28, dk);
    for (let x = sx + 1; x < sx + 25; x += rnd.int(4, 7)) { const k = rnd.int(3, 6); s.rect(x, yy + 7 - k, rnd.int(2, 4), k, { c: PAL.coat[1], e: dim(rnd.pick([G[1], PAL.winAmber[1], PAL.neonRed[0], PAL.winCool[1]]), 0.6), h: 1 }); }
  }
  s.vline(sx, 14, fy - 26, dk).vline(sx + 27, 14, fy - 26, dk);
  const cx = left ? w - 54 : 10;
  s.roundRect(cx, fy - 30, 44, 16, 4, dk).rect(cx + 6, fy - 38, 28, 9, dk);
  s.rect(cx + 9, fy - 36, 10, 6, glow(G[2], 0.5, 1)).rect(cx + 21, fy - 36, 10, 6, glow(G[2], 0.5, 1));
  s.circle(cx + 9, fy - 12, 6, dk).circle(cx + 9, fy - 12, 2, { c: M.metalPale[1], e: dim(G[1], 0.5), h: 1 });
  s.rect(cx + 32, fy - 14, 3, 8, dk).rect(cx + 30, fy - 6, 7, 2, dk);
  s.rect(cx + (left ? 0 : 42), fy - 26, 2, 3, { c: PAL.neonRedOff[1], e: PAL.neonRed[1], h: 1, g: GLOSS.glass });
  const tx = left ? sx + 32 : sx - 16;
  for (let k = 0; k < 3; k++) s.roundRect(tx, fy - 6 - k * 6, 13, 6, 2, dk).hline(tx + 3, fy - 4 - k * 6, 7, { e: dim(G[0], 0.5), atop: true });
  const dx = left ? tx + 17 : tx - 12;
  s.rect(dx, fy - 20, 9, 20, { c: M.paintBlue[1], e: dim(G[0], 0.34), h: 1 }).hline(dx, fy - 14, 9, dk).hline(dx, fy - 7, 9, dk);
  return c.done();
}

// ---------------------------------------------------------------------------------------------------------
// Services, additions, signs, roof - shared by every style, driven by the style table
// ---------------------------------------------------------------------------------------------------------

function services(ctx) {
  const { b, s, W, H, g, nUp, rnd, def } = ctx;
  const r = rnd.fork('serv');
  const top = (ctx.roofY || 0) + 4;
  if (def.pipes !== false) {
    drainpipe(s, 1, top, H - 2, ctx.pipeR || M.metal, r);
    if (r.chance(0.7)) drainpipe(s, W - 6, top, H - 2, ctx.pipeR || M.metal, r);
  }
  // cable trays under the windows, across runs of plain bays
  for (let f = 1; f <= nUp; f++) {
    const row = ctx.cells[f];
    if (!row || !r.chance(def.tray || 0)) continue;
    const ok = (k) => row[k] && !row[k].french && row[k].sp !== 'tower' && row[k].sp !== 'stair';
    let i = 0;
    while (i < g.n) {
      if (!ok(i)) { i++; continue; }
      let k = i;
      while (k + 1 < g.n && ok(k + 1)) k++;
      if (k > i) cableTray(s, g.x(i) + 3, ctx.yF(f) + 62, g.x(k + 1) - g.x(i) - 6, r);
      i = k + 1;
    }
  }
  // junction boxes at the bay lines with cables sagging from one to the next and conduits dropping from them
  const wires = def.wires === undefined ? 0.4 : def.wires;
  for (let f = 1; f <= nUp && wires > 0; f++) {
    let px = -1;
    let py = 0;
    for (let j = 1; j < g.n; j++) {
      if (!r.chance(wires)) continue;
      const x = g.x(j) - 3;
      const y = ctx.yF(f) + r.int(4, 8);
      junctionBox(s, x, y, M.metalPale);
      if (px >= 0) cable(s, px + 6, py + 4, x, y + 4, r.int(4, 9), PAL.rubber[r.int(0, 1)], LV.pilaster);
      if (r.chance(0.5)) conduit(s, [x + 2, y + 8, x + 2, ctx.yF(f) + 58], M.metal, { level: LV.pilaster });
      px = x;
      py = y;
    }
  }
  if (def.cctv !== false && r.chance(0.7)) { const left = r.chance(0.5); cctv(s, left ? 11 : W - 14, ctx.gy - 14, left ? 1 : -1); }
}

// Everything bolted to the facade CLAIMS its rectangle (in surface px), so that signs never cover each other
// and nothing lands on a balcony or a fire escape. Classes: 'sign', 'bulk' (balconies, cages, annexes, fire
// stairs), 'scaf', 'duct', 'ac', 'dish'.
const rectOf = (p, x, y) => ({ x: x - p.ax, y: y - (p.h - p.ay), w: p.w, h: p.h });
const hits = (a, c, m) => a.x < c.x + c.w + m && c.x < a.x + a.w + m && a.y < c.y + c.h + m && c.y < a.y + a.h + m;
const isFree = (ctx, rc, avoid, m = 1) => !ctx.claims.some((c) => avoid.includes(c.k) && hits(rc, c, m));
const claim = (ctx, k, rc) => { ctx.claims.push({ k, x: rc.x, y: rc.y, w: rc.w, h: rc.h }); };
const SOLID = ['sign', 'bulk', 'scaf', 'duct', 'ac', 'dish'];

/** Attach `piece` with its anchor at (x, y) when its rectangle is clear of the claim classes in `avoid`. */
function place(ctx, piece, x, y, dz, k, avoid, m) {
  const rc = rectOf(piece, x, y);
  if (rc.x < -6 || rc.x + rc.w > ctx.W + 6 || rc.y < (ctx.roofY || 0) + 2) return false;
  if (avoid && !isFree(ctx, rc, avoid, m)) return false;
  ctx.b.attach(piece, x, y, dz);
  claim(ctx, k, rc);
  return true;
}

/** A text of `pool` that this building has not used yet. */
function freshText(ctx, pool, r) {
  const left = pool.filter((t) => !ctx.usedText.has(t));
  const t = r.pick(left.length ? left : pool);
  ctx.usedText.add(t);
  return t;
}

function additions(ctx) {
  const { b, g, nUp, rnd, def, R, W } = ctx;
  const r = rnd.fork('add');
  const cells = [];
  for (let f = 1; f <= nUp; f++) for (const c of ctx.cells[f] || []) if (c) cells.push(c);
  const free = (c) => c && c.x !== undefined && !c.sp && !c.taken;
  const seedOf = () => r.int(1, 999999);
  const fdz = def.frontDz || DZ_FLUSH;
  // a scaffold over one end of the facade (it goes over everything, signs keep clear of it)
  if (ctx.o.scaffold || (ctx.o.scaffold === undefined && def.scaffold && r.chance(def.scaffold))) {
    const nb = Math.min(g.n, r.int(2, 3));
    const i0 = r.chance(0.5) ? 0 : g.n - nb;
    const x0 = Math.max(0, g.x(i0) - 4);
    const x1 = Math.min(W, g.x(i0 + nb) + 4);
    const sc = makeScaffold(seedOf(), { w: x1 - x0, lifts: Math.min(nUp, 3), liftH: FLOOR, firstH: GROUND });
    b.attach(sc, x0, ctx.H, fdz - 8);
    claim(ctx, 'scaf', rectOf(sc, x0, ctx.H));
  }
  // balconies on the French windows (one long balcony on the floor the style asks for)
  const balcony = (x, y, w, clutter) => {
    const p = makeBalcony(seedOf(), { w, style: ctx.balStyle, R: ctx.balR || R, iron: ctx.balIron, wall: R, clutter });
    b.attach(p, x, y, DZ_FLUSH);
    claim(ctx, 'bulk', { x, y: y - 34, w, h: 46 });
  };
  if (ctx.longBalcony && ctx.cells[ctx.longBalcony]) {
    const row = ctx.cells[ctx.longBalcony].filter((c) => c.french);
    if (row.length) {
      for (const c of row) c.taken = true;
      balcony(row[0].cx - 22, row[0].y + row[0].h, row[row.length - 1].cx - row[0].cx + 44, 0.5);
    }
  }
  for (const c of cells) {
    if (!c.french || c.sp || c.taken) continue;
    c.taken = true;
    const w = Math.min(c.bw - 2, c.w + 20);
    balcony(c.cx - (w >> 1), c.y + c.h, w, 0.65);
  }
  // annexes and the advert decided by planSpecials
  for (const c of cells) {
    if (c.sp === 'mezz') {
      const w = Math.min(c.bw + 6, 64);
      const p = makeMezzanine(seedOf(), { w });
      b.attach(p, c.cx - (w >> 1), ctx.yF(c.f) + 60, DZ_FLUSH);
      claim(ctx, 'bulk', rectOf(p, c.cx - (w >> 1), ctx.yF(c.f) + 60));
    } else if (c.sp === 'ad') {
      const w = g.x(c.i + 3) - c.bx - 8;
      const p = makeAdPanel(seedOf(), { w, h: 64 });
      b.attach(p, c.bx + 4 + (w >> 1), ctx.yF(c.f) + 67, DZ_FLUSH - 3);
      claim(ctx, 'sign', rectOf(p, c.bx + 4 + (w >> 1), ctx.yF(c.f) + 67));
    }
  }
  // fire escape over two bays
  if (def.fire && nUp >= 2 && r.chance(def.fire)) {
    for (let t = 0; t < 6; t++) {
      const i = r.int(0, g.n - 2);
      let ok = true;
      for (let f = 1; f <= nUp; f++) for (const k of [i, i + 1]) if (!free(ctx.cells[f][k])) ok = false;
      if (!ok) continue;
      for (let f = 1; f <= nUp; f++) for (const k of [i, i + 1]) ctx.cells[f][k].taken = true;
      const c = ctx.cells[1][i];
      b.attach(makeFireEscape(seedOf(), { floors: nUp, floorH: FLOOR, w: g.x(i + 2) - g.x(i) - 8 }), g.x(i) + 4, c.y + c.h + 4, DZ_FLUSH);
      claim(ctx, 'bulk', { x: g.x(i) + 2, y: ctx.yF(nUp) + 20, w: g.x(i + 2) - g.x(i) - 4, h: ctx.gy - ctx.yF(nUp) + 10 });
      break;
    }
  }
  // the kitchen duct of a food place climbs the facade at the nearest clear bay line
  const cook = def.duct && ctx.segs.find((sg) => sg.kind === 'shop' && ['food', 'noodle', 'bar'].includes(sg.type));
  if (cook) {
    const top = (ctx.roofY || 0) - 6;
    const lines = [];
    for (let j = 1; j < g.n; j++) lines.push(j);
    lines.sort((a, c) => Math.abs(g.x(a) - cook.x - cook.w / 2) - Math.abs(g.x(c) - cook.x - cook.w / 2));
    for (const j of lines) {
      const rc = { x: g.x(j) - 9, y: top, w: 18, h: ctx.gy - top };
      if (!isFree(ctx, rc, ['bulk', 'sign'], 0)) continue;
      b.attach(makeDuctRun(seedOf(), { h: ctx.gy - (ctx.roofY || 0) + 8 }), g.x(j), ctx.gy - 1, fdz);
      claim(ctx, 'duct', rc);
      break;
    }
  }
  // washing lines between neighbours
  let nl = def.laundry ? r.int(def.laundry[0], def.laundry[1]) : 0;
  for (let t = 0; t < 12 && nl > 0; t++) {
    const row = ctx.cells[r.int(1, nUp)];
    const i = r.int(0, g.n - 2);
    if (!row || !free(row[i]) || !free(row[i + 1])) continue;
    const rc = { x: row[i].cx, y: row[i].y + row[i].h + 4, w: row[i + 1].cx - row[i].cx, h: 24 };
    if (!isFree(ctx, rc, ['bulk', 'sign', 'duct'], 0)) continue;
    row[i].taken = row[i + 1].taken = true;
    nl--;
    b.attach(makeLaundryLine(seedOf(), { w: rc.w, drop: 4 }), rc.x, rc.y, DZ_CLEAR);
  }
  // cages, window boxes, AC units
  for (const c of cells) {
    if (!free(c)) continue;
    const q = r.next();
    const pc = def.cage || 0;
    const pp = def.planter || 0;
    if (q < pc) {
      const w = c.w + 12;
      const p = makeCage(seedOf(), { w, h: c.h + 4 });
      if (place(ctx, p, c.cx - (w >> 1), c.y + c.h + 3, DZ_FLUSH, 'bulk', ['bulk', 'sign', 'duct'], 0)) c.taken = true;
    } else if (q < pc + pp) {
      c.taken = true;
      b.attach(makePlanter(seedOf(), { kind: 'box', w: c.w - 2 }), c.x + 1, c.y + c.h, DZ_FLUSH - 5);
    } else if (q < pc + pp + (def.ac || 0)) {
      const p = makeACUnit(seedOf(), { size: 'small' });
      const yb = Math.min(c.y + c.h + 26, ctx.yF(c.f) + (c.f === 1 ? 72 : 80));
      if (place(ctx, p, c.cx + r.pick([-3, 0, 3]), yb, DZ_FLUSH, 'ac', ['bulk', 'sign', 'duct', 'ac'], 0)) c.taken = true;
    }
  }
}

/**
 * Services that stick out: pipe runs along the top of the facade and across a storey (sometimes running past the
 * corner onto the neighbour), and extra lamps on wall arms over the piers of the ground floor.
 */
function overhead(ctx) {
  const { W, nUp, rnd, def } = ctx;
  const r = rnd.fork('overhead');
  const seedOf = () => r.int(1, 999999);
  const want = def.pipesTop === undefined ? 0.75 : def.pipesTop;
  if (r.chance(want)) {
    const over = r.chance(0.5) ? r.int(8, 30) : 0;
    const left = r.chance(0.5);
    const w = W - r.int(10, 40) + over;
    const x = left ? -over : r.int(4, Math.max(4, W - w));
    const y = (ctx.roofY || 0) + r.int(6, 14);
    place(ctx, makePipeRun(seedOf(), { w }), x, y, DZ_FLUSH - 1, 'duct', ['scaf', 'sign'], 0);
  }
  for (let f = 1; f <= nUp; f++) {
    if (!r.chance(def.pipesMid === undefined ? 0.3 : def.pipesMid)) continue;
    const w = r.int(Math.round(W * 0.3), Math.round(W * 0.8));
    const x = r.chance(0.3) ? -r.int(6, 20) : r.int(0, W - w);
    if (place(ctx, makePipeRun(seedOf(), { w, n: r.int(1, 2) }), x, ctx.yF(f) + 1, DZ_FLUSH - 1, 'duct', ['scaf', 'sign', 'bulk', 'ac'], 0)) break;
  }
  // lamps on wall arms over the piers
  for (const pr of ctx.piers || []) {
    if (pr.w < 3 || !r.chance(def.armLamps === undefined ? 0.3 : def.armLamps)) continue;
    const side = pr.x + pr.w / 2 < W / 2 ? 'left' : 'right';
    const lamp = makeBracketLamp(seedOf(), { side, color: r.pick(['sodium', 'sodium', 'warm', 'cool']), arm: r.int(18, 30) });
    place(ctx, lamp, Math.round(pr.x + pr.w / 2), ctx.gy - r.int(2, 10), DZ_FLUSH, 'sign', SOLID, 1);
  }
}

const SHOP_BLADE = { bar: 'バー', noodle: 'ラーメン', pawn: '質屋', pharmacy: '薬局', arcade: 'ビリヤード', food: '食堂' };
const SHOP_WORDS = { hotel: ['ホテル', '宿', 'カプセル'], arcade: ['ゲーム'], laundromat: ['ランドリー'], locutorio: ['テレフォン'] };

function signage(ctx) {
  const { g, nUp, rnd, def, W } = ctx;
  const r = rnd.fork('signs');
  const dz = def.frontDz || DZ_FLUSH;
  const seedOf = () => r.int(1, 999999);
  const wanted = [];
  for (const sg of ctx.segs) {
    if (sg.kind !== 'shop') continue;
    for (const t of SHOP_WORDS[sg.type] || []) ctx.usedText.add(t);
    if (SHOP_BLADE[sg.type] && !ctx.usedText.has(SHOP_BLADE[sg.type])) { wanted.push(SHOP_BLADE[sg.type]); ctx.usedText.add(SHOP_BLADE[sg.type]); }
  }
  // the news ticker over the shops
  if (def.ticker && r.chance(def.ticker)) {
    const w = Math.min(168, 2 * Math.round(W * 0.26));
    const tk = makeLedTicker(seedOf(), { w });
    let done = false;
    for (const y of [ctx.gy - 1, ctx.yF(1) - 1, ctx.yF(2) - 1]) {
      for (let t = 0; t < 3 && !done; t++) done = place(ctx, tk, r.int((w >> 1) + 6, W - (w >> 1) - 6), y, dz - 2, 'sign', SOLID);
    }
  }
  // the directory of the businesses upstairs: a stack of lightboxes at one end of the facade
  if (def.stack && r.chance(def.stack)) {
    const texts = [];
    for (let k = r.int(3, 5); k > 0; k--) texts.push(freshText(ctx, SIGN_TEXTS.stack, r));
    const sides = r.chance(0.5) ? ['left', 'right'] : ['right', 'left'];
    let done = false;
    for (const y of [ctx.gy - 6, ctx.yF(1) - 6, ctx.yF(2) - 6]) {
      for (const side of sides) {
        if (!done && y > 0) done = place(ctx, makeSignStack(seedOf(), { side, texts }), side === 'left' ? 2 : W - 3, y, dz - 3, 'sign', SOLID, 2);
      }
    }
  }
  // vertical blade signs at the bay lines
  let nb = def.blades ? r.int(def.blades[0], def.blades[1]) : 0;
  for (let n = 0; n < nb; n++) {
    const text = wanted.length ? wanted.shift() : freshText(ctx, SIGN_TEXTS.blade, r);
    for (let t = 0; t < 10; t++) {
      const f = r.int(1, Math.max(1, nUp - 1));
      const j = def.bladeEdges ? (r.chance(0.5) ? 0 : g.n) : r.int(0, g.n);
      const side = j === 0 ? 'left' : j === g.n ? 'right' : r.chance(0.5) ? 'left' : 'right';
      const hang = !!def.hanging && r.chance(def.hanging);
      const p = hang ? makeHangingSign(seedOf(), { side, text: freshText(ctx, SIGN_TEXTS.hanging, r) }) : makeBladeSign(seedOf(), { side, text, style: def.bladeStyle });
      if (place(ctx, p, g.x(j) + (side === 'left' ? 1 : -1), ctx.yF(f) + (hang ? 14 : 64), dz - 4, 'sign', SOLID, 2)) break;
    }
  }
  // lightboxes of the upstairs businesses over their windows
  let nx = def.boxes ? r.int(def.boxes[0], def.boxes[1]) : 0;
  for (let t = 0; t < 30 && nx > 0; t++) {
    const row = ctx.cells[r.int(1, nUp)];
    const c = row && row[r.int(0, g.n - 1)];
    if (!c || c.x === undefined || c.sp || c.boxed || c.french) continue;
    const box = makeLightbox(seedOf(), { text: freshText(ctx, SIGN_TEXTS.stack, r), font: 'small', h: 15, icon: null, sub: null });
    if (box.w > c.bw + 8 || !place(ctx, box, c.cx, c.y - 3, dz - 2, 'sign', SOLID, 2)) continue;
    c.boxed = true;
    nx--;
  }
  // satellite dishes wherever a bay line is still clear
  let nd = def.dish ? r.int(def.dish[0], def.dish[1]) : 0;
  for (let t = 0; t < 30 && nd > 0; t++) {
    const j = r.int(0, g.n);
    const p = makeDish(seedOf(), { dir: j === 0 ? 1 : j === g.n ? -1 : undefined });
    if (place(ctx, p, Math.max(9, Math.min(W - 9, g.x(j))), ctx.yF(r.int(1, nUp)) + r.int(30, 52), dz, 'dish', SOLID, 1)) nd--;
  }
}

function roofTop(ctx) {
  const { b, W, rnd, def } = ctx;
  const r = rnd.fork('roof');
  const x0 = ctx.roofX0 === undefined ? 6 : ctx.roofX0;
  const x1 = ctx.roofX1 === undefined ? W - 6 : ctx.roofX1;
  if (x1 - x0 < 60) return;
  const bb = ctx.o.billboard === undefined ? r.chance(def.billboard || 0) : ctx.o.billboard;
  b.attach(makeRoofSet(r.int(1, 999999), { w: x1 - x0, density: def.roofDensity, kinds: def.roofKinds, billboard: bb }), x0, (ctx.roofY || 0) + 8, ROOF_DZ);
  if (def.roofNeon && r.chance(def.roofNeon) && !bb) {
    const sign = makeNeonSign(r.int(1, 999999), { text: r.pick(['エクリプス', '光', 'ラーメン', 'サウナ', 'カラオケ', 'ホテル星', toGlyphs('NOVA')]), font: 'display', icon: null });
    if (sign.w < x1 - x0 - 10) b.attach(sign, r.int(x0 + (sign.w >> 1) + 4, x1 - (sign.w >> 1) - 4), (ctx.roofY || 0) + 2, ROOF_DZ - 6);
  }
}

// ---------------------------------------------------------------------------------------------------------
// The styles
// ---------------------------------------------------------------------------------------------------------

const towerSpan = (ctx) => (ctx.towerLeft ? [0, ctx.g.x(2)] : [ctx.g.x(ctx.g.n - 2), ctx.W]);

const STYLES = {
  // ------------------------------------------------------------------------------------------- TENEMENT
  tenement: {
    w: [300, 410], up: [3, 4], bay: 46, edge: 6, pier: 10,
    shops: SHOP_TYPES,
    ac: 0.5, cage: 0.1, dish: [2, 5], laundry: [1, 2], blades: [1, 3], boxes: [1, 3], stack: 0.7, mezz: [0, 2], ad: 0.45, tray: 0.6,
    duct: true, fire: 0.3, scaffold: 0.12, roofDensity: 0.8, billboard: 0.4,
    setup(ctx) {
      const r = ctx.rnd.fork('pal');
      ctx.R = r.pick([M.conc, M.concWarm, M.concDark]);
      ctx.I = r.pick([M.plasterOchre, M.plasterBlue, M.plasterGreen, M.plasterRose, M.brickDark, M.plaster]);
      ctx.G = ctx.R;
      ctx.top = 14;
      ctx.kind = r.pick(['sash', 'plain', 'grid', 'steel']);
      ctx.PR = r.pick([M.paintGreen, M.paintCream, M.metalPale, M.paintBlue]);
      ctx.SR = r.pick([M.frame, M.metalPale, M.paintWhite]);
      ctx.balStyle = r.pick(['solid', 'bars', 'mesh', 'cross']);
      ctx.finStep = r.pick([1, 2, 2]);
      ctx.french = new Set();
      for (let k = r.int(1, 2); k > 0; k--) ctx.french.add(r.int(0, ctx.g.n - 1));
    },
    wall(ctx) {
      const { s, W, H, R, rnd } = ctx;
      s.rect(0, 0, W, H, { c: R[2], h: LV.wall, g: GLOSS.concrete });
      texConcrete(s, 0, 0, W, H, R, rnd.fork('tex'));
      grime(s, 0, 0, W, H, rnd.fork('grime').int(1, 99999), 1);
    },
    portal(ctx, x, w) {
      const r = ctx.rnd.fork('pd');
      portalDoor(ctx, x, w, { kind: r.pick(['steel', 'steel', 'service']), S: ctx.R, t: 3, glow: r.chance(0.6) ? 'fluor' : null, lamp: 'bulkhead', lampColor: r.pick(['fluor', 'sodium', 'cool']) });
      if (r.chance(0.6)) graffiti(ctx.s, x + 2, ctx.H - r.int(34, 44), 12, 9, r);
    },
    pierPaint(ctx, x, w) { pier(ctx, x, w, ctx.R, { base: M.concDark }); },
    upper(ctx) {
      const { s, W, g, R, I, rnd } = ctx;
      const brick = I === M.brickDark;
      homeCells(ctx, {
        derelict: 0.07,
        back(c, y, r) {
          s.rect(c.bx + 3, y + 3, c.bw - 6, 64, { c: I[2], h: LV.wall - 1, g: GLOSS.plaster });
          if (brick) texBrick(s, c.bx + 3, y + 3, c.bw - 6, 64, I, r);
          else { const t = r.pick([0, 0, 0, 0.3, -0.3]); if (t) s.rect(c.bx + 3, y + 3, c.bw - 6, 64, { sh: t, atop: true }); }
          s.noise(c.bx + 3, y + 44, c.bw - 6, 23, [null, null, null, { sh: -0.4, atop: true }], { scale: 12, seed: r.int(1, 9999) });
        },
        win(c) {
          if (ctx.french.has(c.i)) return { kind: 'french', w: 28, h: 58, y: 10, french: true };
          return { kind: ctx.kind, w: Math.min(34, c.bw - 14), h: 42, y: 12, sill: { R, over: 1, t: 2 } };
        },
        floor(f, y) {
          s.rect(0, y + 69, W, 5, { c: R[3], h: LV.band, g: GLOSS.concrete });
          streaks(s, 0, y + 74, W, 9, rnd.fork('st' + f).int(1, 99999), { density: 0.045 });
        },
      });
      for (let j = 0; j <= g.n; j++) if (j % ctx.finStep === 0 || j === g.n) s.rect(g.x(j) - 2, ctx.top, 4, ctx.gy - ctx.top, { c: R[2], h: LV.frame, g: GLOSS.concrete });
    },
    crown(ctx) {
      const { s, W, R, rnd } = ctx;
      const r = rnd.fork('crown');
      s.rect(0, 0, W, 4, { c: R[3], h: LV.frame, g: GLOSS.concrete }).hline(0, 3, W, R[1]);
      for (let x = r.int(20, 50); x < W - 10; x += r.int(46, 80)) {
        s.rect(x, 8, 3, 2, { c: IR[0], h: LV.wall - 1, g: 0.1 });
        s.stain(x + 1, 10, r.int(7, 10), { width: 3, seed: r.int(1, 9999), mat: { sh: -0.8, atop: true } });
      }
      streaks(s, 0, 4, W, 8, r.int(1, 99999), { density: 0.05 });
    },
  },

  // ------------------------------------------------------------------------------------------- TILE
  tile: {
    w: [300, 400], up: [3, 4], bay: 50, edge: 8, pier: 10,
    shops: ['pharmacy', 'hotel', 'arcade', 'bar', 'food', 'locutorio', 'grocer', 'noodle', 'pawn', 'laundromat'],
    ac: 0.4, cage: 0.08, dish: [1, 3], laundry: [0, 1], blades: [2, 3], boxes: [1, 3], stack: 0.6, mezz: [0, 1], ad: 0.35, tray: 0.45,
    duct: true, scaffold: 0.1, roofDensity: 0.7, billboard: 0.5, roofNeon: 0.7,
    setup(ctx) {
      const r = ctx.rnd.fork('pal');
      ctx.R = r.pick([M.tileTeal, M.tileOx, M.tileBlue, M.tileMustard]);
      ctx.A = r.pick([M.tileCream, M.tileBlack]);
      ctx.S = M.stone;
      ctx.G = M.tileBlack;
      ctx.TW = 20;
      ctx.top = 14 + ctx.TW;
      ctx.roofY = ctx.TW;
      ctx.towerLeft = r.chance(0.5);
      ctx.kind = r.pick(['sash', 'grid', 'steel']);
      ctx.PR = r.pick([M.paintGreen, M.paintCream, M.metalPale]);
      ctx.SR = r.pick([M.frame, M.paintWhite, M.metalPale]);
      const n = ctx.g.n;
      ctx.tb = ctx.towerLeft ? [0, 1] : [n - 2, n - 1];
      ctx.stairBay = ctx.towerLeft ? 2 : n - 3;
      if (ctx.towerLeft) ctx.roofX0 = ctx.g.x(2) + 4; else ctx.roofX1 = ctx.g.x(n - 2) - 4;
    },
    special(ctx) {
      for (let f = 1; f <= ctx.nUp; f++) {
        ctx.spec.set(f * 100 + ctx.tb[0], 'tower').set(f * 100 + ctx.tb[1], 'tower');
        if (ctx.g.n >= 5) ctx.spec.set(f * 100 + ctx.stairBay, 'stair');
      }
    },
    wall(ctx) {
      const { s, W, H, R, G, rnd, TW } = ctx;
      const [tx0, tx1] = towerSpan(ctx);
      s.rect(0, TW, W, ctx.gy - TW, { c: R[2], h: LV.wall, g: GLOSS.tile });
      s.rect(tx0, 0, tx1 - tx0, ctx.gy, { c: R[2], h: LV.frame, g: GLOSS.tile });
      texTile(s, 0, 0, W, ctx.gy, R, rnd.fork('tex'));
      // the rounded corner: flat bands of tone towards the outer edge, one glossy streak
      const xe = ctx.towerLeft ? 0 : W;
      const d = ctx.towerLeft ? 1 : -1;
      const band = (a, wd, sh) => s.rect(d > 0 ? xe + a : xe - a - wd, 0, wd, ctx.gy, { sh, atop: true });
      band(0, 3, -1.2); band(3, 4, -0.7); band(7, 5, -0.35); band(22, 6, 0.3);
      s.rect(0, ctx.gy, W, GROUND, { c: G[2], h: LV.wall, g: GLOSS.tile });
      texTile(s, 0, ctx.gy, W, GROUND, G, rnd.fork('tex2'));
      grime(s, 0, 0, W, H, rnd.fork('grime').int(1, 99999), 0.8);
    },
    portal(ctx, x, w) {
      const r = ctx.rnd.fork('pd');
      const p = portalDoor(ctx, x, w, { kind: 'glass', S: ctx.A, t: 2, R: M.metalPale, glow: r.pick(['warm', 'fluor']), lamp: null, number: false });
      const cw = Math.min(w - 2, 72);
      ctx.b.attach(makeCanopy(r.int(1, 99999), { w: cw, color: 'warm', text: toGlyphs('PORTAL ') + r.int(1, 40) }), p.cx - (cw >> 1), p.dy - 22, DZ_FLUSH);
    },
    pierPaint(ctx, x, w) { pier(ctx, x, w, ctx.G, { g: GLOSS.tile, base: M.stone, tex: (s, px, py, pw, ph, r) => texTile(s, px, py, pw, ph, ctx.G, r) }); },
    upper(ctx) {
      const { b, s, W, g, R, A, S, rnd, nUp } = ctx;
      const [tx0, tx1] = towerSpan(ctx);
      const mx0 = ctx.towerLeft ? tx1 : 0;
      const mw = W - (tx1 - tx0);
      homeCells(ctx, {
        derelict: 0.04,
        pre(f, y) { s.hline(mx0, y + 11, mw, { c: A[2], atop: true }).hline(mx0, y + 60, mw, { c: A[2], atop: true }); },
        win: () => ({ kind: ctx.kind, w: 28, h: 42, y: 14, sill: { R: S }, surround: { R: A, t: 2 } }),
        floor(f, y) {
          s.rect(mx0, y + 68, mw, 6, { c: A[2], h: LV.band, g: GLOSS.tile });
          for (let x = mx0 + 5; x < mx0 + mw; x += 6) s.vline(x, y + 68, 6, A[1]);
          streaks(s, mx0, y + 74, mw, 8, rnd.fork('st' + f).int(1, 99999), { density: 0.035 });
        },
      });
      // the corner tower: one ribbon window per floor, a tile motif under it, its own bands
      for (let f = 1; f <= nUp; f++) {
        const y = ctx.yF(f);
        const r = rnd.fork('tw' + f);
        const x = tx0 + 9;
        const w = tx1 - tx0 - 18;
        paintWindow(b, x, y + 14, w, 38, { kind: 'ribbon', state: pickState(ctx.isLit(ctx.tb[0], f), r, { derelict: 0 }), rnd: r, deep: r.chance(ctx.deep), sash: ctx.SR, shutter: ctx.PR, surround: { R: A, t: 2 }, sill: { R: S, over: 2 } });
        for (let dx = x + 6; dx < x + w - 5; dx += 12) s.poly([dx, y + 62, dx + 3, y + 59, dx + 6, y + 62, dx + 3, y + 65], { c: A[2], atop: true });
        s.rect(tx0, y + 68, tx1 - tx0, 6, { c: A[2], h: LV.pilaster, g: GLOSS.tile });
        for (let xx = tx0 + 5; xx < tx1; xx += 6) s.vline(xx, y + 68, 6, A[1]);
      }
      // the stair: a strip of glass blocks glowing from inside
      if (g.n >= 5) {
        const GB = GLOWS.fluor;
        const gx = g.cx(ctx.stairBay) - 9;
        const y0 = ctx.roofY + 22;
        const gh = Math.floor((ctx.gy - 12 - y0) / 6) * 6;
        s.rect(gx - 2, y0 - 2, 22, gh + 4, { c: A[2], h: LV.frame, g: GLOSS.tile });
        s.rect(gx, y0, 18, gh, glow(GB[0], 0.75, LV.wall - 1));
        for (let yy = y0; yy < y0 + gh; yy += 6) {
          for (let xx = gx; xx < gx + 18; xx += 6) {
            const q = hash2(xx, yy, ctx.seed);
            if (q > 0.84) s.rect(xx, yy, 5, 5, { e: dim(GB[1], 0.9), atop: true }); else if (q < 0.14) s.rect(xx, yy, 5, 5, { e: dim(GB[0], 0.3), atop: true });
          }
        }
        for (let f = 1; f <= nUp; f++) s.rect(gx, ctx.yF(f) + 22, 18, 12, { e: dim(GB[1], 0.85), atop: true });
        for (let xx = gx + 5; xx < gx + 18; xx += 6) s.vline(xx, y0, gh, { c: A[1], e: 0 });
        for (let yy = y0 + 5; yy < y0 + gh; yy += 6) s.hline(gx, yy, 18, { c: A[1], e: 0 });
        b.light(gx + 9, y0 + 20, { type: 'tube', x2: gx + 9, y2: y0 + gh - 20, color: LIGHT.fluor, intensity: 0.4, radius: 50, dz: -8, tag: 'window' });
      }
    },
    crown(ctx) {
      const { s, W, A, rnd, TW } = ctx;
      const [tx0, tx1] = towerSpan(ctx);
      const mx0 = ctx.towerLeft ? tx1 : 0;
      const mw = W - (tx1 - tx0);
      s.rect(mx0, TW, mw, 4, { c: A[2], h: LV.frame, g: GLOSS.tile }).hline(mx0, TW + 3, mw, A[0]);
      s.rect(mx0, TW + 9, mw, 2, { c: A[2], atop: true });
      s.rect(tx0, 0, tx1 - tx0, 4, { c: A[2], h: LV.sill, g: GLOSS.tile }).hline(tx0, 3, tx1 - tx0, A[0]);
      s.rect(tx0, 9, tx1 - tx0, 2, { c: A[2], atop: true }).rect(tx0, 13, tx1 - tx0, 2, { c: A[2], atop: true });
      streaks(s, mx0, TW + 4, mw, 8, rnd.fork('cs').int(1, 99999), { density: 0.05 });
    },
  },

  // ------------------------------------------------------------------------------------------- WORKSHOP
  workshop: {
    w: [260, 350], up: [2, 3], bay: 58, edge: 5, pier: 9,
    shops: ['repair'],
    dish: [0, 1], blades: [0, 1], boxes: [0, 1], stack: 0.25, mezz: [1, 2], tray: 0.8, wires: 0.5, pipes: true,
    roofDensity: 0.5, roofKinds: ['ducts', 'chiller', 'vents', 'chimney', 'tankSteel', 'antenna'], billboard: 0.25,
    setup(ctx) {
      const r = ctx.rnd.fork('pal');
      ctx.R = r.pick([M.metal, M.paintTeal, M.paintGreen, M.paintBlue, M.rustDark, M.metalPale]);
      ctx.G = M.conc;
      ctx.top = 26;
      ctx.roofY = 14;
      ctx.PR = M.metal;
      ctx.SR = r.pick([M.frame, M.rustDark, M.paintBlack]);
    },
    plan(ctx) {
      const { W, rnd } = ctx;
      const pierW = 9;
      const r = rnd.fork('plan');
      const k = Math.max(3, Math.round((W - pierW) / 92));
      const doorW = 50;
      const kinds = ['door', 'shop'];
      while (kinds.length < k) kinds.push('shutter');
      const order = r.shuffle(kinds);
      const bw = Math.floor((W - pierW - doorW - k * pierW) / (k - 1));
      const segs = [];
      let x = pierW;
      let anyOpen = false;
      order.forEach((kind, n) => {
        const w = n === order.length - 1 ? W - pierW - x : kind === 'door' ? doorW : bw;
        if (kind === 'shop') segs.push({ kind, x, w, type: 'repair' });
        else {
          const open = kind === 'shutter' && (!anyOpen || r.chance(0.4)) ? r.range(0.42, 0.62) : 0;
          if (open) anyOpen = true;
          segs.push({ kind, x, w, open });
        }
        x += w + pierW;
      });
      return segs;
    },
    wall(ctx) {
      const { s, W, H, R, G, rnd } = ctx;
      s.rect(0, ctx.top, W, ctx.gy - ctx.top, { c: R[2], h: LV.wall, g: GLOSS.metal });
      texCorrugated(s, 0, ctx.top, W, ctx.gy - ctx.top, R, rnd.fork('tex'));
      s.rect(0, ctx.gy, W, GROUND, { c: G[2], h: LV.wall, g: GLOSS.concrete });
      texBlock(s, 0, ctx.gy, W, GROUND, G, rnd.fork('tex2'));
      grime(s, 0, 0, W, H, rnd.fork('grime').int(1, 99999), 1.1);
      for (let i = 0; i < Math.round(W / 50); i++) rustRun(s, rnd.int(8, W - 8), rnd.int(ctx.top + 10, ctx.gy - 40), rnd.int(10, 30), rnd.int(1, 9999), 2);
    },
    paintBay(ctx, g) {
      const { b, s, H, rnd } = ctx;
      const r = rnd.fork('bay' + g.x);
      if (g.kind === 'door') {
        portalDoor(ctx, g.x, g.w, { kind: r.pick(['service', 'steel']), S: M.metal, t: 2, glow: null, lamp: 'bulkhead', lampColor: 'sodium', plate: M.paintYellow });
        return;
      }
      const sw = g.w - 6;
      const sh = 76;
      const sx = g.x + 3;
      const sy = H - sh;
      const cx = g.x + (g.w >> 1);
      s.rect(g.x - 2, sy - 8, g.w + 4, 7, { c: IR[2], h: LV.pilaster, g: GLOSS.iron }).hline(g.x - 2, sy - 8, g.w + 4, IR[4]);
      for (let x = g.x + 2; x < g.x + g.w; x += 9) s.px(x, sy - 3, IR[4]);
      s.text(toGlyphs('VADO ') + r.int(1, 9), cx, sy - 7, { font: FONT_TINY, mat: M.paintYellow[3], align: 'center' });
      if (g.open) {
        const cover = Math.max(4, Math.round((sh - 6) * (1 - g.open)));
        const hy = sy + 6 + cover;
        s.rect(sx + 2, hy, sw - 4, H - hy, { erase: true });
        b.attach(garageCard(sw + 12, H - hy + 14, r.fork('card')), sx - 6, H + 6, 10);
        b.light(sx + 8, hy + 6, { type: 'tube', x2: sx + sw - 8, y2: hy + 6, color: LIGHT.fluor, intensity: 0.8, radius: 96, dz: -10, tag: 'shop' });
      }
      paintShutter(b, sx, sy, sw, sh, { rnd: r, R: r.pick([M.metal, M.metalPale, ctx.R, M.paintBlue, M.paintGreen]), open: g.open, keep: !!g.open, posters: !g.open && r.chance(0.5), leak: !g.open && r.chance(0.3) ? 'fluor' : null });
      if (!g.open && r.chance(0.6)) graffiti(s, sx + 6, sy + r.int(24, 40), Math.min(sw - 12, r.int(30, 50)), r.int(10, 16), r);
      for (const jx of [sx - 3, sx + sw]) {
        for (let yy = H - 42; yy < H - 2; yy += 8) s.rect(jx, yy, 3, 4, { c: M.paintYellow[2], atop: true }).rect(jx, yy + 4, 3, 4, { c: IR[1], atop: true });
      }
      if (g.open || r.chance(0.5)) wallLamp(b, cx, ctx.gy + 4, 'bulkhead', 'sodium', { intensity: 0.9, radius: 70 });
    },
    pierPaint(ctx, x, w) {
      pier(ctx, x, w, M.conc, { base: M.concDark, tex: (s, px, py, pw, ph, r) => texBlock(s, px, py, pw, ph, M.conc, r) });
      for (let k = 0; k < w + 8; k += 6) ctx.s.line(x + k, ctx.H - 22, x + k - 8, ctx.H - 12, { c: k % 12 ? IR[1] : M.paintYellow[2], atop: true }, 3);
    },
    upper(ctx) {
      const { s, W, g, R, rnd, nUp } = ctx;
      const name = rnd.fork('name').pick(['竜', '月光', '光', '星', '東', '花']);
      homeCells(ctx, {
        derelict: 0.1,
        pre(f, y) {
          if (f === nUp) s.text(name + ' 修理工場', W >> 1, y + 5, { font: FONT_TALL, mat: { c: M.paintCream[3], a: 0.55, atop: true }, align: 'center', tracking: 2 });
        },
        win: (c, r) => (r.chance(0.2) ? null : { kind: 'steel', w: c.bw - 18, h: 34, y: 22, work: true, sill: { R: M.metal, over: 1, t: 2 } }),
        floor(f, y) { s.hline(0, y + 72, W, { sh: -0.9, atop: true }).hline(0, y + 73, W, { sh: 0.5, atop: true }); },
      });
      // blank bays: louvres or an extractor
      for (let f = 1; f <= nUp; f++) {
        for (const c of ctx.cells[f]) {
          if (c.x !== undefined || c.sp) continue;
          const r = rnd.fork(`v${f}.${c.i}`);
          const y = ctx.yF(f);
          if (r.chance(0.5)) vent(s, c.cx - 11, y + 26, 22, 16, M.metal); else fanVent(s, c.cx, y + 36, 8, M.metal);
          rustRun(s, c.cx + r.int(-6, 6), y + 44, r.int(8, 20), r.int(1, 9999), 2);
        }
      }
      // steel columns at the bay lines
      for (let j = 0; j <= g.n; j++) {
        const x = Math.max(0, Math.min(W - 4, g.x(j) - 2));
        s.rect(x, ctx.top, 4, ctx.gy - ctx.top, { c: IR[2], h: LV.frame, g: GLOSS.iron }).vline(x, ctx.top, ctx.gy - ctx.top, IR[3]);
        for (let y = ctx.top + 12; y < ctx.gy - 6; y += 37) s.px(x + 1, y, IR[4]).px(x + 2, y + 2, IR[4]);
      }
    },
    crown(ctx) {
      const { s, W, R, rnd } = ctx;
      const top = ctx.top;
      const r = rnd.fork('crown');
      const nt = Math.max(3, Math.round(W / 66));
      const tw = W / nt;
      for (let k = 0; k < nt; k++) {
        const x0 = Math.round(k * tw);
        const x1 = Math.round((k + 1) * tw);
        s.poly([x0, top, x0, 2, x0 + 6, 2, x1 - 1, top - 9, x1 - 1, top], { c: R[2], h: LV.wall, g: GLOSS.metal });
        texCorrugated(s, x0, 0, x1 - x0, top, R, r);
        s.line(x0 + 6, 2, x1 - 1, top - 9, { c: M.metalPale[3], h: LV.band, g: GLOSS.metal }, 2);
        s.rect(x0, 2, 2, top - 2, { c: M.metalPale[2], h: LV.band, g: GLOSS.metal });
        s.rect(x0 + 2, 6, 3, top - 12, r.chance(0.5) ? glow(GLOWS.fluor[1], 0.7, LV.wall - 1) : { c: PAL.glass[0], h: LV.wall - 1, g: GLOSS.glass });
        fanVent(s, x0 + Math.round((x1 - x0) * 0.34), top - 10, 5, M.metal);
      }
      s.rect(0, top - 3, W, 4, { c: IR[2], h: LV.sill, g: GLOSS.iron }).hline(0, top - 3, W, IR[4]);
      streaks(s, 0, top + 1, W, 10, r.int(1, 99999), { density: 0.05 });
    },
    after(ctx) {
      const { b, g, W, rnd, nUp } = ctx;
      const r = rnd.fork('after');
      b.attach(makeLadder(r.int(1, 99999), { h: ctx.gy - ctx.top + 4 }), r.chance(0.5) ? 14 : W - 15, ctx.gy - 2, DZ_FLUSH);
      for (let k = r.int(1, 2); k > 0; k--) {
        const c = ctx.cells[r.int(1, nUp)][r.int(0, g.n - 1)];
        if (c.x === undefined || c.sp || c.taken) continue;
        if (place(ctx, makeACUnit(r.int(1, 99999), { size: 'large' }), c.cx, ctx.yF(c.f) + 72, DZ_FLUSH, 'ac', ['bulk', 'ac'], 0)) c.taken = true;
      }
      for (const p of ctx.piers) {
        if (p.w < 6 || p.x === 0 || p.x + p.w >= W || !r.chance(0.5)) continue;
        b.attach(makeBracketLamp(r.int(1, 99999), { style: 'shade', side: 'left', color: 'sodium', arm: 18 }), p.x + (p.w >> 1), ctx.gy - 4, DZ_FLUSH);
      }
    },
  },

  // ------------------------------------------------------------------------------------------- PLASTER
  plaster: {
    w: [250, 340], up: [2, 3], bay: 50, edge: 9, pier: 10,
    shops: ['bar', 'grocer', 'food', 'pawn', 'hotel', 'closed', 'pharmacy', 'noodle', 'locutorio'],
    trims: [M.wood, M.paintGreen, M.paintRed, M.paintBlack, M.paintBlue],
    ac: 0.35, planter: 0.15, cage: 0.06, dish: [1, 3], laundry: [0, 2], blades: [1, 3], hanging: 0.3, boxes: [1, 2], stack: 0.6, mezz: [0, 1], tray: 0.4,
    duct: true, scaffold: 0.15, roofDensity: 0.6, billboard: 0.3,
    roofKinds: ['chimney', 'chimney', 'antenna', 'antenna', 'dishes', 'skylight', 'tank', 'vents', 'stairhead'],
    setup(ctx) {
      const r = ctx.rnd.fork('pal');
      ctx.R = r.pick([M.plaster, M.plasterOchre, M.plasterRose, M.plasterGreen, M.plasterBlue]);
      ctx.S = M.stone;
      ctx.G = M.stone;
      ctx.top = 20;
      ctx.balStyle = r.pick(['iron', 'iron', 'bars']);
      ctx.balR = M.stone;
      ctx.balIron = r.pick([IR, M.paintBlack, M.paintGreen]);
      ctx.PR = r.pick([M.paintGreen, M.paintGreen, M.woodPale, M.paintBlue]);
      ctx.SR = r.pick([M.paintWhite, M.woodPale, M.frame]);
      ctx.topKind = r.pick(['arch', 'sash', 'grid']);
      ctx.frenchFloors = ctx.nUp >= 3 ? [1, 2] : [1];
      if (r.chance(0.6)) ctx.longBalcony = 1;
    },
    wall(ctx) {
      const { s, W, H, R, G, rnd } = ctx;
      const r = rnd.fork('wall');
      s.rect(0, 0, W, ctx.gy, { c: R[2], h: LV.wall, g: GLOSS.plaster });
      texPlaster(s, 0, 0, W, ctx.gy, R, r);
      grime(s, 0, 0, W, ctx.gy, r.int(1, 99999), 1.2);
      for (let k = r.int(1, 3); k > 0; k--) brickPatch(s, r.int(20, W - 20), r.int(ctx.top + 20, ctx.gy - 20), r.int(7, 13), r.int(5, 9), r.int(1, 9999), R);
      for (let k = r.int(1, 3); k > 0; k--) crack(s, r.int(10, W - 10), r.int(ctx.top, ctx.gy - 60), r.int(24, 50), r.int(1, 9999), R);
      s.rect(0, ctx.gy, W, GROUND, { c: G[2], h: LV.wall, g: GLOSS.stone });
      texBlock(s, 0, ctx.gy, W, GROUND, G, r, 18, 9);
      grime(s, 0, ctx.gy, W, GROUND, r.int(1, 99999), 1);
      void H;
    },
    portal(ctx, x, w) { portalWood(ctx, x, w); },
    pierPaint(ctx, x, w) { pier(ctx, x, w, M.stone, { g: GLOSS.stone, tex: (s, px, py, pw, ph, r) => texBlock(s, px, py, pw, ph, M.stone, r, 18, 9) }); },
    upper(ctx) {
      const { s, W, S, rnd } = ctx;
      homeCells(ctx, {
        derelict: 0.05,
        win(c) {
          if (ctx.frenchFloors.includes(c.f)) return { kind: 'french', w: 26, h: 56, y: 12, french: true, surround: { R: S, t: 2, key: c.f === 1 } };
          return { kind: ctx.topKind, w: 24, h: 40, y: 16, sill: { R: S }, surround: { R: S, t: 2 } };
        },
        floor(f, y) {
          s.rect(0, y + 70, W, 3, { c: S[3], h: LV.band, g: GLOSS.stone }).hline(0, y + 72, W, S[1]);
          streaks(s, 0, y + 73, W, 9, rnd.fork('st' + f).int(1, 99999), { density: 0.04 });
        },
      });
      for (let y = ctx.top, k = 0; y < ctx.gy - 9; y += 10, k++) {
        const wq = k & 1 ? 9 : 6;
        s.rect(0, y, wq, 9, { c: S[2], h: LV.band, g: GLOSS.stone }).rect(W - wq, y, wq, 9, { c: S[2], h: LV.band, g: GLOSS.stone });
      }
    },
    crown(ctx) {
      const { s, W, S, rnd } = ctx;
      const T = M.terracotta;
      s.rect(0, 14, W, 6, { c: S[2], h: LV.band, g: GLOSS.stone });
      s.rect(0, 10, W, 4, { c: S[1], h: LV.band, g: GLOSS.stone });
      for (let x = 2; x < W - 2; x += 6) s.rect(x, 10, 3, 4, { c: S[3], h: LV.frame, g: GLOSS.stone });
      s.rect(0, 7, W, 3, { c: S[3], h: LV.sill, g: GLOSS.stone });
      s.rect(0, 5, W, 2, { c: S[3], h: LV.cornice, g: GLOSS.stone }).hline(0, 6, W, S[1]);
      for (let x = 0; x < W; x += 6) revolve(s, x + 3, 0, 4, 3, 2, LV.cornice, T, { g: GLOSS.brick });
      streaks(s, 0, 20, W, 10, rnd.fork('cs').int(1, 99999), { density: 0.05 });
    },
    after(ctx) {
      const { b, W, rnd } = ctx;
      const r = rnd.fork('after');
      const inner = ctx.piers.filter((p) => p.w >= 6 && p.x > 0 && p.x + p.w < W);
      if (inner.length) {
        const p = r.pick(inner);
        b.attach(makeBracketLamp(r.int(1, 99999), { style: 'lantern', side: 'left', color: 'sodium' }), p.x + (p.w >> 1), ctx.gy - 8, DZ_FLUSH);
      }
    },
  },

  // ------------------------------------------------------------------------------------------- GLASS
  glass: {
    w: [250, 320], up: [4, 4], bay: 24, edge: 7, pier: 9,
    shops: ['arcade', 'pharmacy', 'locutorio', 'hotel', 'food', 'laundromat', 'noodle'],
    trims: [M.metal, M.paintBlack, M.metalPale, M.frame],
    blades: [1, 1], bladeStyle: 'box', bladeEdges: true, ticker: 0.85, stack: 0.3, tray: 0, wires: 0, pipes: false, cctv: true,
    roofDensity: 0.6, roofKinds: ['chiller', 'ducts', 'mast', 'dishes', 'vents', 'antenna', 'solar'], billboard: 0.45, roofNeon: 0.5,
    setup(ctx) {
      const r = ctx.rnd.fork('pal');
      ctx.F = M.frame;
      ctx.SP = r.pick([M.tileBlack, M.paintTeal, M.metal, M.paintBlue]);
      ctx.G = M.concDark;
      ctx.top = 16;
      const n = ctx.g.n;
      ctx.core = r.chance(0.5) ? [0, 1] : [n - 2, n - 1];
    },
    wall(ctx) {
      const { s, W, H, SP, G, rnd } = ctx;
      s.rect(0, ctx.top, W, ctx.gy - ctx.top, { c: SP[2], h: 3, g: GLOSS.tile });
      s.rect(0, ctx.top, ctx.def.edge - 1, ctx.gy - ctx.top, { c: M.concDark[2], h: LV.frame, g: GLOSS.concrete });
      s.rect(W - ctx.def.edge + 1, ctx.top, ctx.def.edge - 1, ctx.gy - ctx.top, { c: M.concDark[2], h: LV.frame, g: GLOSS.concrete });
      s.rect(0, ctx.gy, W, GROUND, { c: G[2], h: LV.wall, g: GLOSS.stone });
      texBlock(s, 0, ctx.gy, W, GROUND, G, rnd.fork('tex'), 30, 23);
      void H;
    },
    portal(ctx, x, w) {
      const r = ctx.rnd.fork('pd');
      const p = portalDoor(ctx, x, w, { kind: 'glass', S: M.frame, t: 2, R: M.metalPale, glow: 'fluor', lamp: null, number: false });
      const cw = Math.min(w - 2, 72);
      ctx.b.attach(makeCanopy(r.int(1, 99999), { w: cw, R: M.metal, color: 'white', text: toGlyphs('TORRE ' + r.pick(['ORBITA', 'NIEBLA', 'IRIS', 'ALBA'])) }), p.cx - (cw >> 1), p.dy - 22, DZ_FLUSH);
    },
    pierPaint(ctx, x, w) {
      pier(ctx, x, w, M.concDark, { g: GLOSS.stone, base: M.metal, clean: true });
      if (w >= 6) led(ctx.s, x + (w >> 1), ctx.gy + 30, ctx.rnd.fork('led' + x).pick(['red', 'green', 'cyan', 'amber']));
    },
    upper(ctx) {
      const { b, s, g, nUp, rnd, F, SP } = ctx;
      const GL = PAL.glass;
      const vy = 9;
      const vh = 46;
      const core = ctx.core;
      const inCore = (i) => i >= core[0] && i <= core[1];
      const x0 = g.x(0);
      const x1 = g.x(g.n);
      for (let f = 1; f <= nUp; f++) {
        const y = ctx.yF(f);
        const r = rnd.fork('fl' + f);
        s.hline(x0, y + vy + vh + 6, x1 - x0, { c: SP[3], atop: true }).hline(x0, y + vy + vh + 14, x1 - x0, { c: SP[1], atop: true });
        let i = 0;
        while (i < g.n) {
          if (inCore(i)) { i++; continue; }
          const px = g.x(i) + 1;
          const pw = g.w(i) - 2;
          if (ctx.isLit(i, f)) {
            let k = i;
            while (k + 1 < g.n && k - i < 4 && ctx.isLit(k + 1, f) && !inCore(k + 1)) k++;
            const ex = g.x(k + 1) - 1;
            s.rect(px, y + vy, ex - px, vh, { erase: true });
            b.attach(officeCard(ex - px + 16, vh + 10, r.pick(['office', 'office', 'office', 'lounge', 'club']), r.fork('o' + i)), px - 8, y + vy + vh + 6, 8);
            i = k + 1;
            continue;
          }
          s.rect(px, y + vy, pw, vh, { c: GL[0], h: 2, g: GLOSS.glass, e: 0 });
          s.rect(px, y + vy, pw, 8 + Math.round(24 * valueNoise2((px + f * 53) / 38, f * 1.7, ctx.seed)), { c: GL[1], atop: true });
          if (hash2(i, f, ctx.seed) > 0.8) s.rect(px, y + vy, pw, Math.round(vh * 0.3 + 12 * hash2(f, i, 7)), { c: M.paintCream[1], h: 2, g: GLOSS.paint, e: 0 });
          if (hash2(i, f, ctx.seed + 3) > 0.86) s.vline(px + 3, y + vy + 30, 7, { c: r.pick([PAL.neonMagentaOff[1], PAL.neonCyanOff[1], PAL.neonAmberOff[1]]), atop: true });
          if (hash2(i, f, ctx.seed + 9) > 0.9) led(s, px + pw - 2, y + vy + vh + 3, r.pick(['red', 'green', 'amber']));
          i++;
        }
        s.rect(x0, y + vy - 1, x1 - x0, 1, { c: F[1], h: 4, g: GLOSS.metal, e: 0 });
        s.rect(x0, y + vy + vh, x1 - x0, 1, { c: F[3], h: 4, g: GLOSS.metal, e: 0 });
      }
      // the service core: metal panels, a slot of glass blocks, louvres
      const cx0 = g.x(core[0]);
      const cw = g.x(core[1] + 1) - cx0;
      s.rect(cx0, ctx.top, cw, ctx.gy - ctx.top, { c: M.metal[2], h: LV.wall, g: GLOSS.metal });
      for (let y = ctx.top + 18; y < ctx.gy; y += 37) s.hline(cx0, y, cw, M.metal[1]);
      const gx = cx0 + Math.round(cw / 2) - 4;
      const GB = GLOWS.cool;
      s.rect(gx, ctx.top + 8, 8, ctx.gy - ctx.top - 16, glow(GB[0], 0.8, 2));
      for (let y = ctx.top + 8; y < ctx.gy - 8; y += 4) s.hline(gx, y, 8, { c: F[1], e: 0 });
      s.vline(gx + 4, ctx.top + 8, ctx.gy - ctx.top - 16, { c: F[1], e: 0 });
      for (let f = 1; f <= nUp; f++) {
        s.rect(gx, ctx.yF(f) + 24, 8, 12, { e: dim(GB[1], 0.9), atop: true });
        vent(s, cx0 + 4, ctx.yF(f) + 54, 12, 9, M.metal);
      }
      for (let i = 0; i <= g.n; i++) s.rect(g.x(i) - 1, ctx.top, 2, ctx.gy - ctx.top, { c: F[2], h: 5, g: GLOSS.metal, e: 0 });
    },
    crown(ctx) {
      const { s, W, F } = ctx;
      const top = ctx.top;
      s.rect(0, 0, W, top, { c: M.metal[1], h: 3, g: GLOSS.metal });
      for (let y = 3; y < top - 3; y += 2) s.hline(3, y, W - 6, M.metal[2]);
      s.frame(0, 0, W, top, { c: F[2], h: 5, g: GLOSS.metal }, 2);
      for (let x = 40; x < W - 20; x += 48) s.rect(x, 2, 2, top - 2, { c: F[2], h: 5, g: GLOSS.metal });
      s.rect(0, top - 3, W, 3, { c: F[3], h: LV.frame, g: GLOSS.metal });
    },
    after(ctx) {
      const { b, g, rnd, nUp } = ctx;
      const r = rnd.fork('after');
      if (nUp >= 3 && r.chance(0.6)) {
        // a big advert hung on the curtain wall
        const i = ctx.core[0] === 0 ? r.int(3, Math.max(3, g.n - 5)) : r.int(1, Math.max(1, g.n - 7));
        const w = g.x(Math.min(g.n, i + 4)) - g.x(i) - 2;
        place(ctx, makeAdPanel(r.int(1, 99999), { w, h: 84 }), g.x(i) + 1 + (w >> 1), ctx.yF(nUp - 1) + 60, DZ_FLUSH - 2, 'sign', null);
      }
    },
  },

  // ------------------------------------------------------------------------------------------- GALERIA
  galeria: {
    w: [300, 400], up: [3, 4], bay: 44, edge: 4, pier: 9,
    shops: SHOP_TYPES,
    blades: [2, 3], stack: 0.8, ticker: 0.4, dish: [2, 4], duct: true, tray: 0, wires: 0, pipes: true, frontDz: -16,
    roofDensity: 0.85, billboard: 0.6,
    setup(ctx) {
      const r = ctx.rnd.fork('pal');
      ctx.R = r.pick([M.conc, M.concDark, M.concWarm]);
      ctx.B = r.pick([M.plaster, M.tileCream, M.plasterGreen, M.plasterBlue, M.concWarm]);
      ctx.G = ctx.R;
      ctx.top = 12;
      ctx.PR = r.pick([M.paintGreen, M.metalPale, M.paintCream]);
      ctx.stairBay = r.chance(0.5) ? 0 : ctx.g.n - 1;
      ctx.lampG = r.pick(['fluor', 'sodium', 'cool']);
      ctx.railStyle = r.pick(['bars', 'mesh', 'cross', 'solid']);
      ctx.railR = r.pick([IR, M.rustDark, M.paintGreen, M.frame]);
    },
    wall(ctx) {
      const { s, W, H, R, B, g, rnd } = ctx;
      const r = rnd.fork('wall');
      s.rect(0, 0, W, ctx.gy, { c: B[2], h: LV.wall, g: GLOSS.plaster });
      if (B === M.tileCream) texTile(s, 0, 0, W, ctx.gy, B, r); else texPlaster(s, 0, 0, W, ctx.gy, B, r);
      // every tenant painted his own front
      for (let f = 1; f <= ctx.nUp; f++) {
        for (let i = 0; i < g.n; i++) {
          if (r.chance(0.45)) s.rect(g.x(i), ctx.yF(f) + 6, g.w(i), 62, { c: r.pick([M.plasterOchre[2], M.plasterRose[2], M.plasterBlue[2], M.plasterGreen[2], M.concDark[2], M.tileTeal[2]]), a: 0.45, atop: true });
        }
      }
      grime(s, 0, 0, W, ctx.gy, r.int(1, 99999), 1.1);
      s.rect(0, ctx.gy, W, GROUND, { c: R[2], h: LV.wall, g: GLOSS.concrete });
      texConcrete(s, 0, ctx.gy, W, GROUND, R, r);
      void H;
    },
    portal(ctx, x, w) {
      const r = ctx.rnd.fork('pd');
      portalDoor(ctx, x, w, { kind: 'steel', S: ctx.R, t: 3, glow: 'fluor', lamp: 'tube', lampColor: 'fluor' });
      if (r.chance(0.7)) graffiti(ctx.s, x + 2, ctx.H - r.int(34, 44), 12, 9, r);
    },
    pierPaint(ctx, x, w) { pier(ctx, x, w, ctx.R, { base: M.concDark }); },
    upper(ctx) {
      const { b, s, W, g, nUp, R, rnd } = ctx;
      const sb = ctx.stairBay;
      for (let f = 1; f <= nUp; f++) {
        const y = ctx.yF(f);
        const r = rnd.fork('g' + f);
        ctx.cells[f] = [];
        s.rect(0, y, W, 6, { sh: -1.2, atop: true }).rect(0, y + 6, W, 5, { sh: -0.5, atop: true });
        for (let i = 0; i < g.n; i++) {
          ctx.cells[f][i] = { f, i, bx: g.x(i), bw: g.w(i), cx: g.cx(i), sp: 'unit' };
          if (i !== sb) galleryUnit(ctx, f, i, y, r.fork('u' + i));
        }
        for (let j = 1; j < g.n; j += 2) s.rect(g.x(j) - 5, y + 1, 10, 2, { c: PAL.paper[3], e: GLOWS[ctx.lampG][3], h: LV.band, g: GLOSS.glass });
        b.light(24, y + 5, { type: 'tube', x2: W - 24, y2: y + 5, color: LIGHT[ctx.lampG], intensity: 0.55, radius: 74, dz: -8, tag: 'lamp' });
        s.rect(0, y + 68, W, 6, { c: R[3], h: LV.max, g: GLOSS.concrete }).hline(0, y + 73, W, R[1]);
        s.noise(0, y + 69, W, 5, [null, null, null, { sh: -0.5, atop: true }], { scale: 10, seed: r.int(1, 9999) });
      }
      // the stair well behind its mesh
      const x0 = g.x(sb) + 2;
      const w = g.w(sb) - 4;
      s.rect(x0, ctx.top, w, ctx.gy - ctx.top, { c: R[0], h: 2, g: GLOSS.concrete, e: 0 });
      for (let f = 1; f <= nUp; f++) {
        const y = ctx.yF(f);
        const a = y + 68;
        const m = y + 31;
        s.rect(x0, y + 14, w, 30, { e: dim(GLOWS.fluor[0], 0.3), atop: true });
        s.line(x0 + w - 3, m, x0 + 2, a - 74, { c: R[1], h: 4, g: GLOSS.concrete }, 3).line(x0 + w - 3, m - 12, x0 + 2, a - 86, { c: IR[2], h: 5 });
        s.line(x0 + 2, a, x0 + w - 3, m, { c: R[2], h: 6, g: GLOSS.concrete }, 3).line(x0 + 2, a - 12, x0 + w - 3, m - 12, { c: IR[3], h: 7 });
        s.rect(x0 + w - 8, y + 18, 5, 2, { c: PAL.paper[3], e: GLOWS.fluor[2], h: 3, g: GLOSS.glass });
        s.rect(x0, y + 68, w, 6, { c: R[3], h: LV.max, g: GLOSS.concrete });
      }
      const mesh = new Slab('galeria-malla', w, ctx.gy - ctx.top - 2);
      const mm = { c: IR[2], h: 0, g: GLOSS.iron };
      mesh.s.fill(0, 0, mesh.w, mesh.h, (px, py) => ((px + py) & 1 ? mm : null));
      for (let yy = 0; yy < mesh.h; yy += 37) mesh.s.rect(0, yy, mesh.w, 2, { c: IR[3], h: 1, g: GLOSS.iron });
      mesh.s.frame(0, 0, mesh.w, mesh.h, { c: IR[3], h: 1, g: GLOSS.iron }, 2);
      b.attach(mesh.done(), x0, ctx.gy - 2, dzOf(12) - 1);
      // structure at the front of the walkways
      for (let j = 0; j <= g.n; j += 2) s.rect(Math.max(0, Math.min(W - 4, g.x(j) - 2)), ctx.top, 4, ctx.gy - ctx.top, { c: R[2], h: LV.max, g: GLOSS.concrete });
    },
    crown(ctx) {
      const { s, W, R, rnd } = ctx;
      s.rect(0, 2, W, 4, { c: R[2], h: LV.cornice, g: GLOSS.concrete }).hline(0, 2, W, R[4]);
      s.rect(0, 6, W, 6, { c: R[3], h: LV.max, g: GLOSS.concrete }).hline(0, 11, W, R[1]);
      streaks(s, 0, 6, W, 6, rnd.fork('cs').int(1, 99999), { density: 0.05 });
    },
    after(ctx) {
      const { b, W, g, nUp, rnd } = ctx;
      const sb = ctx.stairBay;
      const x0 = sb === 0 ? g.x(1) : 2;
      const x1 = sb === 0 ? W - 2 : g.x(sb);
      for (let f = 1; f <= nUp; f++) {
        const y = ctx.yF(f) + 68;
        const r = rnd.fork('walk' + f);
        b.attach(makeRailing(x1 - x0, 30, ctx.railStyle, r.fork('rail'), { R: ctx.railR, wall: ctx.R, name: 'galeria-barandilla' }), x0, y, dzOf(12) - 2);
        const c = new Slab('galeria-trastos', x1 - x0 - 12, 40);
        let x = r.int(4, 16);
        while (x < c.w - 18) {
          const what = r.pick(['plant', 'plant', 'crates', 'bottle', 'chair', 'stool', 'stool', 'bags', 'gap', 'gap', 'gap']);
          if (what === 'plant') { potPlant(c.s, x + 4, c.h, r); x += r.int(10, 14); }
          else if (what === 'crates') { crateStack(c.s, x, c.h, r.int(1, 3), r); x += 15; }
          else if (what === 'bottle') { gasBottle(c.s, x + 4, c.h); x += 12; }
          else if (what === 'chair') { chair(c.s, x + 7, c.h, r); x += 17; }
          else if (what === 'stool') { plasticStool(c.s, x + 6, c.h, r); x += 15; }
          else if (what === 'bags') { rubbishBag(c.s, x + 6, c.h, r); if (r.chance(0.5)) rubbishBag(c.s, x + 15, c.h, r); x += 24; }
          else x += r.int(12, 34);
        }
        edges(c.s, { top: 0.6, left: 0.4, bottom: -0.6, right: -0.4 });
        b.attach(c.done(), x0 + 6, y, dzOf(8));
        // washing and banners over the railing
        const h = new Slab('galeria-colgado', x1 - x0, 40);
        let hx = r.int(6, 40);
        while (hx < h.w - 44) {
          if (r.chance(0.3)) {
            const text = r.pick(['テナント', 'セール', toGlyphs('LIQUIDACION'), 'カシテンポ', 'オープン 24H']);
            const tw = h.s.measure(text, FONT_TINY).w + 8;
            const C = r.pick([M.canvasCream, M.paintYellow, M.canvasRed, M.cloth]);
            h.s.rect(hx, 2, tw, 12, { c: C[2], h: 1, g: GLOSS.cloth }).hline(hx, 2, tw, C[3]).hline(hx, 13, tw, C[1]);
            h.s.text(text, hx + 4, 5, { font: FONT_TINY, mat: C === M.canvasRed ? M.canvasCream[4] : IR[0] });
            hx += tw + r.int(20, 60);
          } else if (r.chance(0.5)) hx += garment(h.s, hx, 2, r.pick(['towel', 'sheet', 'pants', 'towel', 'shirt']), r) + r.int(12, 50);
          else hx += r.int(20, 60);
        }
        b.attach(h.done(), x0, y - 29 + 40, dzOf(12) - 4);
      }
    },
  },
};

/** One unit of a gallery floor: a little shop, a shuttered lock-up or a flat. */
function galleryUnit(ctx, f, i, y, r) {
  const { b, s, g } = ctx;
  const bx = g.x(i);
  const bw = g.w(i);
  const x = bx + 3;
  const w = bw - 6;
  const lit = ctx.isLit(i, f);
  const kind = lit ? r.pick(['shop', 'shop', 'shop', 'home', 'home']) : r.pick(['shut', 'shut', 'home', 'home', 'shop']);
  const T = r.pick([M.paintGreen, M.paintBlue, M.paintRed, M.metal, M.paintTeal, M.paintCream, M.rustDark]);
  const sign = () => miniSign(s, bx + 8, y + 3, bw - 16, r.pick(SIGN_TEXTS.unit), r.pick(['white', 'warm', 'cyan', 'green', 'amber', 'magenta', 'red']), !lit);
  if (kind === 'shut') {
    paintShutter(b, x, y + 15, w, 53, { rnd: r, R: r.pick([M.metal, M.metalPale, T]), posters: r.chance(0.5), leak: r.chance(0.2) ? 'warm' : null });
    if (r.chance(0.6)) graffiti(s, x + 4, y + r.int(30, 44), w - 10, r.int(9, 13), r);
    if (r.chance(0.6)) sign();
    return;
  }
  if (kind === 'shop') {
    const G = GLOWS[r.pick(['warm', 'fluor', 'amber', 'magenta', 'cool'])];
    const uy = y + 15;
    const uh = 53;
    s.rect(x, uy, w, uh, { c: T[1], h: LV.sash, g: GLOSS.paint, e: 0 });
    const gx = x + 2;
    const gw = w - 4;
    const gy = uy + 2;
    const gh = uh - 4;
    if (lit) {
      s.rect(gx, gy, gw, gh, glow(G[1], 0.5, 0)).rect(gx, gy, gw, 6, glow(G[2], 0.5, 0)).rect(gx, gy + gh - 10, gw, 10, glow(G[0], 0.6, 0));
      const dk = { c: PAL.coat[0], e: dim(G[0], 0.25), h: 1, g: 0.1 };
      for (let yy = gy + 12; yy < gy + gh - 22; yy += 9) {
        s.hline(gx + 2, yy + 6, gw - 4, dk);
        for (let xx = gx + 3; xx < gx + gw - 4; xx += r.int(3, 5)) { const k = r.int(2, 5); s.rect(xx, yy + 6 - k, 2, k, { c: PAL.coat[1], e: dim(r.pick([G[2], PAL.winCool[2], PAL.neonRed[1], PAL.winGreen[2], PAL.winAmber[2], PAL.winMagenta[2]]), 0.7), h: 1 }); }
      }
      s.rect(gx + 2, gy + gh - 16, Math.round(gw * 0.55), 7, dk);
      if (r.chance(0.7)) { const px = gx + 6 + r.int(0, 8); s.oval(px, gy + gh - 28, 5, 6, dk).roundRect(px - 2, gy + gh - 22, 9, 7, 3, dk); }
      s.vline(gx + gw - 8, gy, 5, dk).rect(gx + gw - 9, gy + 5, 3, 3, { c: PAL.paper[3], e: G[3], h: 1, g: GLOSS.glass });
      s.text(r.pick(['24H', toGlyphs('ABIERTO'), toGlyphs('OFERTA'), toGlyphs('PASE')]), gx + 3, gy + gh - 8, { font: FONT_TINY, mat: { c: M.canvasCream[4], h: 1, e: 0 } });
    } else {
      s.rect(gx, gy, gw, gh, { c: PAL.glass[0], h: 0, g: GLOSS.glass, e: 0 }).rect(gx, gy, gw, 12, PAL.glass[1]);
      s.line(gx + gw - 6, gy + 4, gx + gw - 14, gy + 12, PAL.glass[2]);
    }
    const dxx = r.chance(0.5) ? gx + gw - 15 : gx + 13;
    s.rect(dxx, gy, 2, gh, { c: T[2], h: LV.sash, g: GLOSS.paint, e: 0 }).rect(gx, gy + 10, gw, 1, { c: T[2], h: LV.sash, g: GLOSS.paint, e: 0 });
    s.rect(dxx + (dxx > gx + 14 ? 3 : -3), gy + Math.round(gh * 0.5), 1, 6, { c: M.brass[3], h: LV.grille, g: GLOSS.metal, e: 0 });
    sign();
    return;
  }
  const dx = r.chance(0.5) ? x : x + w - 18;
  miniDoor(s, dx, y + 10, 18, 58, T, lit && r.chance(0.5) ? r.pick(['warm', 'fluor']) : null, r);
  const wx = dx === x ? x + 22 : x;
  paintWindow(b, wx, y + 20, w - 22, 30, { kind: r.pick(['plain', 'sash', 'steel']), state: pickState(lit, r, {}), rnd: r, shutter: ctx.PR, sill: { R: ctx.R, over: 1, t: 2 } });
  if (r.chance(0.5)) miniAC(s, wx + 1, y + 7, r);
  else if (r.chance(0.4)) meterBox(s, wx + 1, y + 54 - 40, r);
}

// ---------------------------------------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------------------------------------

/**
 * How far the flat layers of a building are pulled apart (piece.gap, see "The exploded drawing of a slab" in
 * core.js). facade: the wall slab, anchored at the wall face - window and door recesses sink behind it, frames,
 * pilasters, sills and cornices come forward; part: every slab hung on it (balconies, AC units, signs, canopies,
 * stairs, ducts) and their own parts; air: world px of standoff between a slab and the parts in front of it;
 * back: stretch of what sits behind the glass (rooms, the roof set).
 */
export const BUILDING_GAP = Object.freeze({ facade: 2.2, part: 1.4, air: 3.5, back: 1.6 });

/** Give the wall slab and every part under it its exploded drawing (parts that already carry a gap keep it). */
function explodeTree(root, k) {
  if (!(k > 0)) return;
  const G = BUILDING_GAP;
  root.gap = G.facade * k;
  root.gapAnchor = LV.wall;
  root.gapAir = G.air * k;
  root.gapBack = G.back;
  const walk = (p) => {
    for (const c of p.parts || []) {
      const q = c.piece;
      if (q.gap === undefined) { q.gap = G.part * k; q.gapAir = G.air * k * 0.6; }
      walk(q);
    }
  };
  walk(root);
}

/**
 * One building facade of the street: the wall slab (facade plane) with everything bolted to it as child slabs.
 * Anchor: bottom-left (the pavement line at the left end of the facade).
 * @param {number} seed
 * @param {Object} [o]
 * @param {string} [o.style]    one of BUILDING_STYLES (default: seeded)
 * @param {number} [o.w]        width px, 230 .. 460 (default by style, 250 .. 410)
 * @param {number} [o.floors]   storeys INCLUDING the ground floor, 2 .. 6 (default by style: 3 .. 5)
 * @param {string[]} [o.shops]  shop types of the ground floor, left to right (default: seeded from the style's pool)
 * @param {number} [o.lit]      share of lit windows / units, 0 .. 1 (default 0.42)
 * @param {number} [o.deep]     share of lit rooms that become a hole in the wall + a room card behind it (default 0.5)
 * @param {boolean} [o.roof]    false = no roof clutter
 * @param {boolean|string} [o.billboard]  force (true or a brand of AD_BRANDS) or forbid (false) a roof billboard
 * @param {boolean} [o.scaffold]  force / forbid a scaffold over one end of the facade
 * @param {string} [o.name]
 * @param {Set<string>} [o.usedText]  texts already on the street: blade signs and sign stacks avoid them and add
 *        their own (share one Set between the buildings of a street so that no two say the same)
 * @param {number} [o.gap]      factor on BUILDING_GAP (default 1; 0 = the packed volumes of the first kit)
 * @returns {Object} Piece, plus `info`: { style, floors, w, h, shops: string[], roofY: rows from the top of the
 *          sprite to the roof line }
 */
export function makeBuilding(seed, o = {}) {
  const rnd = new Rng(seed);
  const style = o.style || rnd.pick(BUILDING_STYLES);
  const def = STYLES[style];
  if (!def) throw new Error(`city: unknown building style "${style}"`);
  const nUp = o.floors ? Math.max(1, Math.min(5, Math.round(o.floors) - 1)) : rnd.int(def.up[0], def.up[1]);
  const W = Math.max(230, Math.min(460, Math.round(o.w || rnd.int(def.w[0], def.w[1]))));
  const ctx = {
    seed: rnd.seed, rnd, style, o, def, W, nUp, cells: [], claims: [], usedText: o.usedText instanceof Set ? o.usedText : new Set(),
    lit: o.lit === undefined ? 0.42 : o.lit, deep: o.deep === undefined ? 0.5 : o.deep,
  };
  ctx.g = bayGrid(W, def.edge, def.bay);
  def.setup(ctx);
  const H = ctx.H = GROUND + nUp * FLOOR + ctx.top;
  const b = ctx.b = new Slab(o.name || 'edificio-' + style, W, H);
  ctx.s = b.s;
  ctx.gy = H - GROUND;
  ctx.yF = (f) => H - GROUND - f * FLOOR;
  ctx.isLit = litSet(ctx.g.n, nUp, rnd.seed, ctx.lit);
  planSpecials(ctx);
  def.wall(ctx);
  groundStorey(ctx);
  def.upper(ctx);
  def.crown(ctx);
  services(ctx);
  edges(b.s);
  if (def.after) def.after(ctx);
  additions(ctx);
  signage(ctx);
  overhead(ctx);
  if (o.roof !== false) roofTop(ctx);
  const p = b.done();
  explodeTree(p, o.gap === undefined ? 1 : o.gap);
  p.info = { style, floors: nUp + 1, w: W, h: H, shops: ctx.segs.filter((g) => g.kind === 'shop').map((g) => g.type), roofY: ctx.roofY || 0 };
  return p;
}
