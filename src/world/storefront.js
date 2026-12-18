// AZAHAR - world helper: the GROUND STOREY of a street tower, rebuilt as shop SLOTS for the interiors
// (contract: ref/interiores/CONTRATO.md).
//
// A kit building (makeBuilding) paints its own narrow shop units (72 .. 160 px). The contract wants rooms of set
// sizes (kiosk, small, medium, wide, double height), so the street:
//   1. strips the kit's ground storey off a building (stripGround: the bottom 92 rows of the wall slab, plus the
//      first-floor rows over a double-height slot, and the lights / fx / child slabs that lived there);
//   2. paints a new ground storey of exactly sized kit shop modules (buildShop) between piers and a tower lobby
//      (buildGroundStorey). The modules lose their painted interior cards ('tienda-fondo', 'tienda-medio'): the
//      glazing stays a real hole, and behind it there is a room box;
//   3. cuts that storey into separate slabs that carry the contract tags: per slot the wall around the opening
//      (`cutaway: id`) and the opening itself - glazing, door, riser (`door: id`), plus the untagged rest
//      (piers, lobby) that also carries the signs and awnings of the modules;
//   4. puts a placeholder room behind every slot (addPlaceholderRoom): a back wall card at zRel = depth, a real
//      floor plane and two side-wall planes in true perspective, and one light that spills out onto the pavement.
//
// Units: module / slab coordinates are texels of the facade layer (layer px); the slot records are in world px.

import { mix } from '../art/pix.js';
import { PAL, GLOSS } from '../art/palette.js';
import { FONT_TINY } from '../art/font.js';
import { M, LV, GLOWS, LIGHT, Rng, Slab, edges, glow, dim } from '../art/city/core.js';
import { buildShop } from '../art/city/shops.js';
import { paintDoor } from '../art/city/windows.js';
import { BUILDING_GAP, GROUND_H } from '../art/city/buildings.js';
import { makeGroundTile } from '../art/city/ground.js';
import { createSpriteData } from '../art/spritedata.js';

const FASCIA = 24, PIER = 7;          // as in shops.js (sign zone over the opening, wall at both ends of a module)
const DOUBLE_H = 166;

/**
 * Slot sizes of the contract. w / h: module texels (the opening is w - 14 wide); depth: zRel of the back wall
 * of the placeholder room (= maxDepth).
 */
export const SLOT_SIZES = Object.freeze({
  kiosco: { w: 72, h: GROUND_H, depth: 130 },
  pequeno: { w: 132, h: GROUND_H, depth: 175 },
  mediano: { w: 206, h: GROUND_H, depth: 215 },
  ancho: { w: 352, h: GROUND_H, depth: 250 },
  doble: { w: 150, h: DOUBLE_H, depth: 235 },
});

/** The colour of the light of a room, by contract kind. */
export const ROOM_LIGHT = Object.freeze({
  bar: 'amber', fideos: 'warm', taller: 'fluor', recreativos: 'magenta', lavanderia: 'cool', farmacia: 'green',
  kiosco: 'warm', clinica: 'cool', capsulas: 'violet', salon: 'magenta', club: 'red', super: 'fluor',
});

// ---------------------------------------------------------------------------------------------------------
// 1. strip the kit's ground storey
// ---------------------------------------------------------------------------------------------------------

/** Pixel rectangle of a SpriteData's frame 0 (or the whole image). */
function rectOf(sd) {
  const f = sd.frames && sd.frames[0];
  return f ? { x: f.x, y: f.y, w: f.w, h: f.h } : { x: 0, y: 0, w: sd.w, h: sd.h };
}

/** Clear texels (all channels) of a SpriteData inside a rectangle given in frame texels, top-left origin. */
function clearRect(sd, x, y, w, h) {
  const r = rectOf(sd);
  const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(r.w, x + w), y1 = Math.min(r.h, y + h);
  for (let yy = y0; yy < y1; yy++) {
    let i = ((r.y + yy) * sd.w + r.x + x0) * 4;
    for (let xx = x0; xx < x1; xx++, i += 4) {
      sd.albedo[i] = sd.albedo[i + 1] = sd.albedo[i + 2] = sd.albedo[i + 3] = 0;
      sd.normal[i + 3] = 0;
      sd.emissive[i] = sd.emissive[i + 1] = sd.emissive[i + 2] = 0;
    }
  }
}

/**
 * Remove the kit's ground storey from a building Piece (in place): the bottom GROUND_H rows of the wall slab,
 * the first-floor rows over the given double-height ranges, and the lights, fx and child slabs that lived there.
 * Child slabs that only reach down into the storey (pipes, fire escapes, blade signs higher up) stay.
 * @param {Object} b  makeBuilding piece (anchor bottom-left)
 * @param {{x0: number, x1: number}[]} [doubles]  texel ranges that get a double-height slot
 * @returns {Object} b
 */
export function stripGround(b, doubles = []) {
  const H = b.h;
  clearRect(b.sprite, 0, H - GROUND_H, b.w, GROUND_H);
  for (const d of doubles) clearRect(b.sprite, d.x0, H - DOUBLE_H, d.x1 - d.x0, DOUBLE_H - GROUND_H);
  const inDouble = (x0, x1) => doubles.some((d) => x0 < d.x1 && d.x0 < x1);
  const low = (dx, dy) => dy < GROUND_H + 4 || (dy < DOUBLE_H + 4 && inDouble(dx - 2, dx + 2));
  if (b.lights) b.lights = b.lights.filter((l) => !low(l.dx, l.dy));
  if (b.fx) b.fx = b.fx.filter((f) => !low(f.dx, f.dy));
  if (b.parts) {
    b.parts = b.parts.filter((p) => {
      const q = p.piece;
      const x0 = p.dx - (q.ax || 0), y0 = p.dy - (q.ay || 0);
      const top = y0 + q.h;
      if (top <= GROUND_H + 12) return false;
      if (inDouble(x0, x0 + q.w) && y0 < DOUBLE_H && top <= DOUBLE_H + 30) return false;
      return true;
    });
  }
  return b;
}

// ---------------------------------------------------------------------------------------------------------
// 2. the new ground storey
// ---------------------------------------------------------------------------------------------------------

/** Where the door of a shop module goes (mirror of plan() in shops.js). */
function doorOf(type, w, side) {
  const dw = type === 'hotel' ? 40 : 34;
  const ow = w - 2 * PIER;
  const s = w < 84 && side === 'centre' ? 'left' : side;
  if (s === 'right') return { x: PIER + ow - dw, w: dw };
  if (s === 'centre') return { x: PIER + Math.round((ow - dw) / 2), w: dw };
  return { x: PIER, w: dw };
}

/**
 * Take the lit sheer curtains (level 'leaf', emissive) out of the windows of a module, so the glass shows the
 * room behind it (the hotel module draws them over most of its glazing).
 */
function clearCurtains(m, door) {
  const s = m.s;
  for (let y = FASCIA + 1; y < m.h; y++) {
    for (let x = PIER; x < m.w - PIER; x++) {
      if (x >= door.x && x < door.x + door.w) continue;
      const i = y * s.w + x;
      if (!s.albedo[i * 4 + 3] || s.height[i] !== LV.leaf) continue;
      if (!(s.emissive[i * 3] | s.emissive[i * 3 + 1] | s.emissive[i * 3 + 2])) continue;
      s.albedo[i * 4 + 3] = 0; s.emissive[i * 3] = s.emissive[i * 3 + 1] = s.emissive[i * 3 + 2] = 0; s.height[i] = 0;
    }
  }
}

/** Plain podium wall between the modules: cladding, a top band, a stone skirting, posters and grime. */
function pier(s, x, y, w, h, R, rnd) {
  s.rect(x, y, w, h, { c: R[2], h: LV.frame, g: GLOSS.concrete });
  s.noise(x, y, w, h, [R[1], R[2], R[2], R[3]], { sx: 3, sy: 14, seed: rnd.int(1, 9999) });
  s.rect(x, y, w, 3, { c: R[3], h: LV.frame + 1, g: GLOSS.concrete });
  s.rect(x, y + h - 10, w, 10, { c: M.stone[1], h: LV.frame + 1, g: GLOSS.stone }).hline(x, y + h - 10, w, M.stone[3]);
  s.noise(x, y + h - 32, w, 22, [null, null, null, { sh: -0.5, atop: true }, { sh: -0.9, atop: true }], { scale: 8, seed: rnd.int(1, 9999) });
  if (w >= 14) {
    // a few torn posters, one over the other
    for (let k = 0, n = Math.floor(w / 14); k < n; k++) {
      if (!rnd.chance(0.55)) continue;
      const pw = Math.min(w - 4, rnd.int(9, 14)), ph = rnd.int(12, 20);
      const px = x + 2 + rnd.int(0, Math.max(0, w - pw - 4)), py = y + rnd.int(18, 40);
      const C = rnd.pick([PAL.paper, M.paintYellow, M.paintRed, M.paintCream, M.paintTeal]);
      s.rect(px, py, pw, ph, { c: C[2], h: LV.frame + 1, g: 0.2 });
      s.hline(px + 1, py + 2, pw - 2, C[0]).hline(px + 1, py + 5, pw - 3, C[1]);
      if (rnd.chance(0.5)) s.rect(px + 1, py + ph - 4, pw - 2, 3, C[3]);
    }
  }
}

/** The lobby of the tower: a lit glass door in a steel frame, a canopy band, the street number, an intercom. */
function lobby(b, x, y, w, h, R, rnd, number) {
  const s = b.s;
  pier(s, x, y, w, h, R, rnd);
  const dw = Math.min(w - 8, 44), dh = Math.min(h - 18, 70);
  const dx = x + Math.round((w - dw) / 2), dy = y + h - dh;
  s.rect(dx - 3, dy - 3, dw + 6, dh + 3, { c: M.metal[1], h: LV.frame + 2, g: GLOSS.metal });
  paintDoor(b, dx, dy, dw, dh, { kind: 'glass', rnd: rnd.fork('lobby'), R: M.metalPale, glow: 'fluor', step: false });
  // canopy band with the lit number
  const cy = dy - 12;
  s.rect(dx - 6, cy, dw + 12, 8, { c: M.paintBlack[2], h: LV.max - 1, g: GLOSS.paint }).hline(dx - 6, cy + 7, dw + 12, M.paintBlack[0]);
  const txt = String(number);
  const tw = s.measure(txt, FONT_TINY).w;
  s.text(txt, dx + (dw >> 1) - (tw >> 1), cy + 2, { font: FONT_TINY, mat: { c: PAL.neonWhite[1], e: PAL.neonWhite[2], h: LV.max - 1 } });
  b.light(dx + (dw >> 1), cy + 10, { color: LIGHT.fluor, intensity: 0.8, radius: 70, dz: -6, tag: 'lamp' });
  if (dx + dw + 12 <= x + w) s.rect(dx + dw + 5, dy + 24, 5, 9, { c: M.metalPale[2], h: LV.max - 2, g: GLOSS.metal }).px(dx + dw + 7, dy + 26, PAL.neonGreen[2]);
}

/**
 * Plan the ground storey: items left to right with piers between them; what is left at the right end becomes
 * the tower lobby (>= 40 texels) or a pier.
 * @param {number} W  building width (texels)
 * @param {{id: string, kind: string, size: string, type: string, door?: string, w?: number}[]} slots
 * @param {{edge?: number, gap?: number, lobbyAt?: 'left'|'right'|'none'}} [o]
 * @returns {Object[]} segments { t: 'slot'|'pier'|'lobby', x, w, ... }
 */
export function planGround(W, slots, o = {}) {
  const edge = o.edge === undefined ? 8 : o.edge, gap = o.gap === undefined ? 6 : o.gap;
  const mods = slots.map((sl) => ({ t: 'slot', ...sl, w: sl.w || SLOT_SIZES[sl.size].w, h: SLOT_SIZES[sl.size].h }));
  const used = mods.reduce((a, m) => a + m.w, 0) + gap * Math.max(0, mods.length - 1);
  const rest = W - used - 2 * edge;
  const segs = [];
  let x = edge;
  const lob = rest >= 40 && o.lobbyAt !== 'none';
  if (lob && o.lobbyAt === 'left') { segs.push({ t: 'lobby', x, w: rest }); x += rest + gap; }
  mods.forEach((m, i) => { segs.push({ ...m, x }); x += m.w + (i < mods.length - 1 ? gap : 0); });
  if (lob && o.lobbyAt !== 'left') segs.push({ t: 'lobby', x: x + gap, w: W - edge - x - gap });
  return segs;
}

/** Explode a ground-storey tree like the kit's buildings (BUILDING_GAP), so it keeps the same paper depth. */
function explode(root, k) {
  const G = BUILDING_GAP;
  root.gap = G.facade * k; root.gapAnchor = LV.wall; root.gapAir = G.air * k; root.gapBack = G.back;
  const walk = (p) => { for (const c of p.parts || []) { if (c.piece.gap === undefined) { c.piece.gap = G.part * k; c.piece.gapAir = G.air * k * 0.6; } walk(c.piece); } };
  walk(root);
}

/** Copy a rectangle of a finished SpriteData into a new one (relief kept). mask(x, y) false = leave empty. */
function crop(sd, x, y, w, h, mask) {
  const r = rectOf(sd);
  const out = createSpriteData(w, h);
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const sx = x + xx, sy = y + yy;
      if (sx < 0 || sy < 0 || sx >= r.w || sy >= r.h || (mask && !mask(sx, sy))) continue;
      const si = ((r.y + sy) * sd.w + r.x + sx) * 4, di = (yy * w + xx) * 4;
      if (!sd.albedo[si + 3]) continue;
      for (let c = 0; c < 4; c++) { out.albedo[di + c] = sd.albedo[si + c]; out.normal[di + c] = sd.normal[si + c]; }
      out.emissive[di] = sd.emissive[si]; out.emissive[di + 1] = sd.emissive[si + 1]; out.emissive[di + 2] = sd.emissive[si + 2];
    }
  }
  for (let i = 0; i < w * h; i++) if (!out.albedo[i * 4 + 3]) out.normal[i * 4 + 3] = 0;
  if (sd.relief) out.relief = { ...sd.relief };
  out.frames = [{ x: 0, y: 0, w, h, ax: 0, ay: 0 }];
  return out;
}

/**
 * Paint the new ground storey of a building and cut it into tagged slabs.
 * @param {number} seed
 * @param {number} W  building width (texels)
 * @param {Object[]} segs  from planGround
 * @param {{R?: Object, gap?: number, number?: number, name?: string}} [o]  R: podium material (an M ramp)
 * @returns {{pieces: {piece: Object, dx: number, dy: number, tags: Object|null}[], slots: Object[], h: number}}
 *          pieces: slabs to place at (building x + dx, y + dy) with the same gap; slots: per slot { ...seg,
 *          open: {x, w, h}, door: {x, w} } in texels relative to the building's left end
 */
export function buildGroundStorey(seed, W, segs, o = {}) {
  const rnd = new Rng(seed);
  const R = o.R || rnd.pick([M.concDark, M.stone, M.tileBlack, M.metal]);
  const GH = Math.max(GROUND_H, ...segs.filter((g) => g.t === 'slot').map((g) => g.h));
  const b = new Slab(o.name || 'planta-baja', W, GH);
  const s = b.s;
  const y0 = GH - GROUND_H;
  // the podium band under everything, and its cornice
  pier(s, 0, y0, W, GROUND_H, R, rnd.fork('band'));
  const slots = [];
  for (const g of segs) {
    if (g.t === 'lobby') { lobby(b, g.x, y0, g.w, GROUND_H, R, rnd.fork('lobby' + g.x), o.number || rnd.int(2, 98)); continue; }
    if (g.t !== 'slot') continue;
    const m = buildShop(g.type, g.w, g.h, rnd.fork('shop' + g.x), { wall: R, door: g.door || 'left', trim: g.trim, text: g.text, interior: false });
    m.parts = m.parts.filter((p) => p.piece.name !== 'tienda-fondo' && p.piece.name !== 'tienda-medio');
    m.lights = [];
    const door = doorOf(g.type, g.w, g.door || 'left');
    if (g.type === 'hotel' || g.clear) clearCurtains(m, door);
    b.embed(m, g.x, GH - g.h);
    slots.push({ ...g, top: GH - g.h, open: { x: g.x + PIER, w: g.w - 2 * PIER, h: g.h - FASCIA }, door: { x: g.x + door.x, w: door.w } });
  }
  // the cornice line over the storey (where the building's first floor starts), except over the doubles
  for (let x = 0; x < W; x++) {
    if (slots.some((q) => q.h > GROUND_H && x >= q.x && x < q.x + q.w)) continue;
    s.px(x, y0, { c: R[3], h: LV.cornice, g: GLOSS.concrete }).px(x, y0 + 1, { c: R[1], h: LV.cornice, g: GLOSS.concrete });
  }
  edges(s);
  const full = b.done();
  const k = o.gap === undefined ? 1 : o.gap;
  // cut: per slot the opening (door tag) and the module wall around it (cutaway tag); the rest keeps the parts
  const pieces = [];
  const inMod = (q, x, y) => x >= q.x && x < q.x + q.w && y >= q.top;
  const inOpen = (q, x, y) => x >= q.open.x - 2 && x < q.open.x + q.open.w + 2 && y >= q.top + FASCIA - 1;
  const restSD = crop(full.sprite, 0, 0, W, GH, (x, y) => !slots.some((q) => inMod(q, x, y)));
  const rest = { ...full, sprite: restSD };
  explode(rest, k);
  pieces.push({ piece: rest, dx: 0, dy: 0, tags: null });
  for (const q of slots) {
    const cut = crop(full.sprite, q.x, q.top, q.w, q.h, (x, y) => !inOpen(q, x, y));
    const ox = q.open.x - 2, oy = q.top + FASCIA - 1, ow = q.open.w + 4, oh = GH - oy;
    const opening = crop(full.sprite, ox, oy, ow, oh);
    const pc = { name: 'corte-' + q.id, sprite: cut, w: q.w, h: q.h, ax: 0, ay: 0 };
    const pd = { name: 'puerta-' + q.id, sprite: opening, w: ow, h: oh, ax: 0, ay: 0 };
    explode(pc, k); explode(pd, k);
    pieces.push({ piece: pc, dx: q.x, dy: 0, tags: { cutaway: q.id } });
    pieces.push({ piece: pd, dx: ox, dy: 0, tags: { door: q.id } });
  }
  return { pieces, slots, h: GH };
}

// ---------------------------------------------------------------------------------------------------------
// 3. the slot record (world px) and the placeholder room
// ---------------------------------------------------------------------------------------------------------

/**
 * The contract record of a slot.
 * @param {Object} q  a slot of buildGroundStorey @param {number} u0  facade px of the building's left end
 * @param {number} pF  parallax of the facade layer @param {string} building
 */
export function slotRecord(q, u0, pF, building) {
  const X = (t) => +((u0 + t) / pF).toFixed(1);
  const S = SLOT_SIZES[q.size];
  return {
    id: q.id, kind: q.kind, size: q.size,
    x0: X(q.open.x), x1: X(q.open.x + q.open.w), openH: +(q.open.h / pF).toFixed(1),
    doorX: X(q.door.x), doorW: +(q.door.w / pF).toFixed(1),
    roomX0: X(q.open.x), roomX1: X(q.open.x + q.open.w),
    roomH: q.h > GROUND_H ? 166 : 92, ceilY: +(q.h / pF).toFixed(1),
    maxDepth: S.depth, building,
  };
}

const tileCache = new Map();
function tile(kind, seed) {
  const key = kind + seed;
  if (!tileCache.has(key)) tileCache.set(key, makeGroundTile(kind, seed, { w: 64, d: 64 }));
  return tileCache.get(key);
}

/** The back wall of a placeholder room: dark plaster with a lit band under the ceiling and a skirting. */
function backWall(w, h, ceil, gname, seed) {
  const rnd = new Rng(seed);
  const G = GLOWS[gname] || GLOWS.warm;
  const b = new Slab('sala-fondo', w, h);
  const s = b.s;
  const wallM = { c: mix(G[0], PAL.coat[0], 0.45), e: dim(G[0], 0.3), h: 0, g: 0.2 };
  s.rect(0, 0, w, h, wallM);
  s.noise(0, 0, w, h, [{ sh: -0.6, atop: true }, null, null, { sh: 0.4, atop: true }], { scale: 9, seed: rnd.int(1, 9999) });
  // the ceiling line and a lit strip under it, the wall darker towards the floor
  s.rect(0, 0, w, ceil, { c: PAL.coat[0], e: 0, h: 0 });
  s.gradient(0, ceil, w, Math.round(h * 0.42), [glow(G[2], 0.6, 0), glow(G[1], 0.36, 0), glow(G[0], 0.2, 0)], { dir: 'down', dither: 0.6 });
  for (let x = 8; x < w - 20; x += rnd.int(40, 70)) s.rect(x, ceil, rnd.int(14, 26), 2, glow(PAL.neonWhite[2], 0.95, 0));
  s.rect(0, h - 8, w, 8, { c: PAL.coat[0], e: dim(G[0], 0.1), h: 0 }).hline(0, h - 9, w, glow(G[1], 0.4, 0));
  // a lit doorway to a back room and shelving silhouettes, so the box reads as a room
  const dx = rnd.int(Math.round(w * 0.55), Math.max(Math.round(w * 0.55) + 1, w - 30));
  s.rect(dx, h - 70, 24, 62, glow(G[1], 0.5, 0)).frame(dx - 1, h - 71, 26, 63, { c: PAL.coat[0], e: 0, h: 0 });
  for (let x = 6; x < dx - 20; x += rnd.int(34, 56)) {
    const sw = rnd.int(18, 30);
    for (let y = h - 66; y < h - 14; y += 13) {
      s.hline(x, y, sw, { c: PAL.coat[0], e: 0, h: 0 });
      for (let k = x + 1; k < x + sw - 1; k += rnd.int(2, 4)) s.rect(k, y - rnd.int(3, 7), 2, 7, { c: rnd.pick([G[1], G[2], PAL.neonWhite[1], GLOWS.warm[1]]), e: dim(rnd.pick([G[1], G[2]]), 0.35), h: 0 });
    }
    s.vline(x, h - 70, 58, { c: PAL.coat[0], e: 0, h: 0 }).vline(x + sw - 1, h - 70, 58, { c: PAL.coat[0], e: 0, h: 0 });
  }
  return b.done();
}

/**
 * A placeholder room behind a slot: back wall card on the facade layer at zRel = depth, a floor and two side
 * walls as engine planes, one light. Everything is returned so the interiors kit can take it away.
 * @param {Object} scene @param {Object} placer  createPlacer() (back wall card goes through the facade atlas)
 * @param {Object} facade  the facade layer @param {Object} slot  slotRecord() @param {number} seed
 * @returns {{sprites: Object, planes: Object[], light: Object}}
 */
export function addPlaceholderRoom(scene, placer, facade, slot, seed) {
  const pF = 384 / (384 + facade.z);
  const zF = facade.z, depth = slot.maxDepth;
  const gname = ROOM_LIGHT[slot.kind] || 'warm';
  const col = LIGHT[gname] || LIGHT.warm;
  const w = Math.round((slot.roomX1 - slot.roomX0) * pF) + 6;
  const h = Math.round((slot.ceilY + 40) * pF);
  const card = backWall(w, h, Math.round(40 * pF), gname, seed);
  const sprites = placer.add(facade, card.sprite, { x: slot.roomX0 * pF - 3, y: 0, ax: 0, ay: 0, dz: depth, caster: -1, tags: { room: slot.id } });
  const floor = tile(seed % 2 ? 'slabs' : 'tactile', 20 + (seed % 5));
  const wall = tile('concrete', 31 + (seed % 3));
  const tint = (k, b = 0.08) => [col[0] * k + b, col[1] * k + b, col[2] * k + b];
  const planes = [
    scene.addGround({ x0: slot.roomX0, x1: slot.roomX1, z0: zF, z1: zF + depth, y: 0, tex: floor.sprite, tileW: 32, tileD: 32, gloss: 0.8, puddles: 0, seed, tint: tint(0.55, 0.12), reflective: true }),
    scene.addWall({ x: slot.roomX0, z0: zF, z1: zF + depth, y0: 0, y1: slot.ceilY + 6, tex: wall.sprite, tileW: 48, tileH: 48, facing: 1, gloss: 0.3, tint: tint(0.45) }),
    scene.addWall({ x: slot.roomX1, z0: zF, z1: zF + depth, y0: 0, y1: slot.ceilY + 6, tex: wall.sprite, tileW: 48, tileH: 48, facing: -1, gloss: 0.3, tint: tint(0.45) }),
  ];
  const wide = slot.roomX1 - slot.roomX0;
  const light = scene.addLight({
    x: (slot.roomX0 + slot.roomX1) / 2, y: Math.min(slot.ceilY - 12, 84), z: zF + depth * 0.45, color: col,
    intensity: 2.1, radius: Math.max(220, wide * 0.55 + depth * 0.9), size: 12, castShadow: false,
  });
  return { sprites, planes, light };
}
