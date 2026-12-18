// AZAHAR - city kit, FLOOR ROOMS: a room behind every storey of every building of the street (plinths and tower
// shafts), seen when the facade is blown open (src/destruct). Built like the walk-in rooms of interiors.js (flat
// cards at real depths in front of a floor plane that recedes), but CHEAP, because a street has hundreds of them:
//   - three cards (back, middle, front) and one floor plane per room; no dynamic light: the cards glow with their
//     own emission (placeFloorRoom adds one small light, without shadow, only when asked);
//   - the cards of a kind at a given size are cached and SHARED by every storey that uses them (three variants per
//     kind and size; the rooms are cut on a 16 px grid so that sizes repeat), so the rooms of a tower share textures and batch together (src/destruct copies a texture
//     before cutting into it, so sharing is safe);
//   - nothing is built at load time: floorSlots() only describes the storeys, placeFloorRoom() builds one on demand.
// ZONES: every storey of a stretch is split its own way into rooms of different sizes - small rooms (44 .. 70 px),
// rooms (80 .. 140), large rooms (150 .. 250), now and then one open floor - each of its own kind, and some are
// HALLS two or three storeys high with a mezzanine (a deck on posts, its railing and a stair up from the hall
// floor; on it a room of another kind). Between two rooms a partition painted on the cards (a doorway through it),
// at the ends of the stretch the party wall (brick strips of its own, 'estructura-medianera-'). IN DEPTH, each at its
// own z: the room, the corridor of the storey, the room behind (baked on one card: one room, two, or an entreplanta
// of two half storeys) and last the load-bearing back wall ('estructura-muro-carga', and the core in front of it in
// the core room: 'estructura-nucleo-'), so a hole shows rooms behind rooms and never the far rows. The core (stairs /
// lift) goes up every storey.
// Inside a room a wide kind is split into units (flats, hotel rooms ...) by partition walls painted on its cards.
// Every card is named 'sala-<kind>-...': src/destruct/materials.js reads 'sala' as part of the building.
//
// API (world px; y up, floor of the storey = y0; z of the facade face = zFacade; zRel = px behind it)
//   FLOOR_KINDS
//   floorSlots(o) -> [{ id, building, floor, storeys, x0, x1, y0, y1, zFacade, depth, kind, size, seed, mezz }]   the rooms of a facade
//   makeFloorRoom(kind, slot, seed) -> { layers: [{piece, x, y, zRel}], lights, planes, spots, walk, info }
//   placeFloorRoom(engine, slot, o) -> { room, sprites, pieces, grounds, lights, structure, remove() }
// The structure inside the walls of the storey (columns, beams, slab edge, rebar, pipes, ducts, cables) comes with
// the room: structure.js, placeFloorStructure.

import { mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { M, LIGHT, GLOWS, Rng, Slab, dim, placePiece, hashStr } from './core.js';
import { ROOM_KIT } from './interiors.js';
import { pillarsOf, placeFloorStructure, makeWallLeaf, makeStairCore, makeLiftShaft } from './structure.js';
import { parallax } from '../../constants.js';

const { Card, lit, sil, person, tubeLamp, bulb, poster, tiles, wisps, monitor, capsule, pack, cityScreen, tileTex, loose } = ROOM_KIT;

/** The kinds of floor room. */
export const FLOOR_KINDS = ['vivienda', 'abarrotada', 'oficina', 'almacen', 'hotel', 'capsulas', 'taller', 'servidores', 'gimnasio',
  'karaoke', 'cocina', 'escalera', 'consulta', 'patio'];

// per kind: wall colour, floor tile, floor tint, unit width (px; 0 = one room across the storey), light colour
const LOOK = {
  vivienda: [mix(PAL.plaster[2], PAL.winWarm[1], 0.35), 'slabs', [0.55, 0.42, 0.34], 120, 'warm'],
  abarrotada: [mix(PAL.plaster[1], PAL.winAmber[1], 0.3), 'concrete', [0.5, 0.4, 0.32], 100, 'amber'],
  oficina: [mix(PAL.whitewash[2], PAL.winCool[1], 0.3), 'plate', [0.45, 0.5, 0.56], 0, 'cool'],
  almacen: [mix(PAL.concrete[1], PAL.winAmber[0], 0.2), 'concrete', [0.42, 0.42, 0.42], 0, 'amber'],
  hotel: [mix(PAL.plaster[2], PAL.burgundy[1], 0.35), 'slabs', [0.5, 0.3, 0.32], 110, 'warm'],
  capsulas: [mix(PAL.tileWhite[1], PAL.leaf[0], 0.3), 'slabs', [0.5, 0.56, 0.48], 0, 'fluor'],
  taller: [mix(PAL.concrete[1], PAL.verdigris[0], 0.3), 'concrete', [0.4, 0.44, 0.42], 140, 'fluor'],
  servidores: [mix(PAL.coat[1], PAL.neonBlue[0], 0.3), 'plate', [0.3, 0.34, 0.45], 0, 'cyan'],
  gimnasio: [mix(PAL.whitewash[1], PAL.neonRed[0], 0.2), 'plate', [0.36, 0.34, 0.36], 0, 'white'],
  karaoke: [mix(PAL.coat[1], PAL.neonViolet[0], 0.45), 'concrete', [0.4, 0.22, 0.42], 90, 'magenta'],
  cocina: [mix(PAL.tileWhite[2], PAL.winWarm[1], 0.25), 'slabs', [0.55, 0.52, 0.46], 0, 'warm'],
  escalera: [mix(PAL.concrete[2], PAL.winGreen[0], 0.25), 'concrete', [0.44, 0.48, 0.44], 0, 'fluor'],
  consulta: [mix(PAL.tileWhite[1], PAL.verdigris[0], 0.35), 'slabs', [0.5, 0.58, 0.56], 120, 'cool'],
  patio: [mix(PAL.plaster[1], PAL.coat[1], 0.35), 'concrete', [0.4, 0.4, 0.42], 0, 'warm'],
};

const IR = PAL.iron;
const glowOf = (k) => GLOWS[LOOK[k][4]] || GLOWS.warm;
const pick = (rnd, a) => a[rnd.int(0, a.length - 1)];

/** a box of stock: carton, a label */
function box(c, x, y, w, h, rnd, k = 0.12) {
  const m = lit(pick(rnd, [mix(PAL.albero[2], PAL.coat[1], 0.3), PAL.albero[1], PAL.paper[2], PAL.terracotta[1]]), k, 2);
  loose(c, 'papel', 'caja', x, y, w, h, (t, ox, oy) => {
    t.r(ox, oy, w, h, m);
    if (w > 5 && h > 4) t.r(ox + 1, oy + h - 3, Math.min(4, w - 2), 2, lit(PAL.paper[3], k * 1.5, 3));
  }, 1);
}
/** a desk with a monitor and a chair, the screen lit */
function desk(c, x, rnd, G, sat = true) {
  c.r(x, 0, 2, 22, lit(M.metal[1], 0.1, 2)).r(x + 24, 0, 2, 22, lit(M.metal[1], 0.1, 2)).r(x - 1, 22, 28, 2, lit(M.wood[2], 0.16, 3, GLOSS.wood));
  const sc = dim(rnd.chance(0.8) ? PAL.winCool[2] : PAL.neonGreen[1], 0.9);
  loose(c, 'pantalla', 'monitor', x + 7, 24, 12, 9, (t, ox, oy) => t.r(ox, oy, 12, 9, lit(PAL.coat[1], 0.08, 4)).r(ox + 1, oy + 1, 10, 7, { c: PAL.winCool[1], e: sc, h: 5, g: GLOSS.glass }));
  if (sat) person(c, x + 13, 0, 54, sil(G[1], 0.18, 3), { seated: true, rim: { e: dim(PAL.winCool[2], 0.5), atop: true } });
}

// ---------------------------------------------------------------------------------------------------------
// Unit painters: paint one unit (x in a .. b) on the three cards C = { bk, md, fr }; H = height of the storey
// ---------------------------------------------------------------------------------------------------------

const PAINT = {
  vivienda(C, a, b, H, rnd, G) {
    const w = b - a, ww = Math.min(30, Math.round(w * 0.32)), wx = a + Math.round((w - ww) * rnd.range(0.2, 0.5));
    C.bk.r(wx - 2, 28, ww + 4, 34, lit(IR[2], 0.06, 1));
    cityScreen(C.bk, wx, 30, ww, 30, rnd, 1);
    C.bk.hl(wx - 3, 27, ww + 6, lit(PAL.paper[2], 0.12, 2));
    if (w > 70) poster(C.bk, b - 18, 40, 10, 14, rnd, G[1], 0.2);
    if (rnd.chance(0.5)) {
      const bx = a + 4;
      C.md.r(bx, 0, 40, 11, lit(PAL.clothWhite[1], 0.12, 2)).r(bx + 4, 11, 36, 4, lit(pick(rnd, [PAL.denim[2], PAL.terracotta[2], PAL.leaf[2]]), 0.15, 3));
      C.md.r(bx, 0, 4, 24, lit(M.wood[1], 0.12, 3)).r(bx + 6, 13, 9, 4, lit(PAL.paper[3], 0.2, 4));
    } else {
      const sx = a + 4, col = pick(rnd, [PAL.burgundy[1], PAL.denim[1], PAL.olive[1]]);
      C.md.r(sx, 0, 36, 10, lit(col, 0.12, 2)).r(sx, 10, 36, 9, lit(col, 0.1, 2)).r(sx - 2, 0, 4, 14, lit(col, 0.14, 3)).r(sx + 34, 0, 4, 14, lit(col, 0.14, 3));
      if (rnd.chance(0.6)) person(C.md, sx + 16, 4, 50, sil(G[1], 0.16, 3), { seated: true, rim: { e: dim(PAL.winCool[2], 0.5), atop: true } });
    }
    const tx = b - 24;
    C.md.r(tx, 0, 18, 14, lit(M.wood[1], 0.1, 2));
    loose(C.md, 'pantalla', 'tele', tx + 1, 14, 16, 11, (t, ox, oy) => t.r(ox, oy, 16, 11, lit(PAL.coat[0], 0.05, 3)).r(ox + 1, oy + 1, 14, 9, { c: PAL.winCool[1], e: PAL.winCool[2], h: 4, g: GLOSS.glass }));
    C.fr.r(a + Math.round(w * 0.55), 0, 2, 16, lit(M.wood[1], 0.1, 2)).r(a + Math.round(w * 0.55) + 10, 0, 2, 16, lit(M.wood[1], 0.1, 2)).r(a + Math.round(w * 0.55) - 1, 14, 14, 3, lit(M.wood[2], 0.12, 3));
    if (rnd.chance(0.6)) loose(C.fr, 'ceramica', 'maceta', a + 1, 0, 15, 27, (t, ox, oy) => { const px = ox + 3; t.r(px, oy, 8, 8, lit(PAL.terracotta[1], 0.12, 3)); for (let k = 0; k < 10; k++) t.ln(px + 4, oy + 8, px + 4 + rnd.int(-7, 7), oy + 8 + rnd.int(6, 18), lit(PAL.leaf[rnd.int(1, 3)], 0.12, 4)); });
    bulb(C.md, a + Math.round(w * 0.5), H - 16, G);
    return [{ x: (a + b) / 2, d: 0.5, pose: 'sentado' }];
  },

  abarrotada(C, a, b, H, rnd, G) {
    const w = b - a;
    for (const y of [40, 56]) { C.bk.r(a + 2, y - 2, w - 4, 2, lit(M.wood[1], 0.15, 2, GLOSS.wood)); for (let x = a + 3; x < b - 7; x += rnd.int(6, 10)) box(C.bk, x, y, rnd.int(4, 8), rnd.int(5, 10), rnd); }
    C.bk.hl(a + 2, 66, w - 4, lit(IR[1], 0.05, 2));
    for (let x = a + 5; x < b - 6; x += rnd.int(7, 11)) C.bk.r(x, 54, rnd.int(4, 6), rnd.int(8, 12), lit(pick(rnd, [PAL.denim[2], PAL.neonRed[0], PAL.clothWhite[2], PAL.olive[2]]), 0.12, 3));
    const bx = a + 3;                         // bunk bed
    for (const y of [4, 30]) C.md.r(bx, y, 36, 6, lit(PAL.clothWhite[1], 0.12, 3)).r(bx, y + 6, 36, 3, lit(pick(rnd, [PAL.denim[2], PAL.burgundy[2], PAL.leaf[2]]), 0.14, 4));
    C.md.r(bx, 0, 2, 48, lit(M.metal[2], 0.12, 4)).r(bx + 34, 0, 2, 48, lit(M.metal[2], 0.12, 4));
    if (rnd.chance(0.6)) person(C.md, bx + 18, 13, 44, sil(G[1], 0.16, 3), { seated: true });
    for (let x = bx + 42; x < b - 8; x += rnd.int(9, 14)) { let y = 0; for (let k = rnd.int(1, 4); k > 0; k--) { const h = rnd.int(6, 10); box(C.md, x, y, rnd.int(7, 10), h, rnd, 0.14); y += h; } }
    for (let x = a + 2; x < b - 6; x += rnd.int(10, 18)) if (rnd.chance(0.6)) box(C.fr, x, 0, rnd.int(6, 10), rnd.int(5, 9), rnd, 0.1);
    C.fr.r(b - 12, 0, 1, 18, lit(M.metal[1], 0.1, 3)).r(b - 15, 18, 7, 7, lit(PAL.paper[2], 0.12, 3));   // a fan
    bulb(C.bk, a + Math.round(w * 0.6), H - 14, G);
    return [{ x: bx + 18, d: 0.5, pose: 'sentado' }];
  },

  oficina(C, a, b, H, rnd, G) {
    const w = b - a;
    for (let x = a + 6; x < b - 30; x += rnd.int(36, 50)) { C.bk.r(x, 24, 24, 30, lit(PAL.winCool[0], 0.2, 1)); for (let y = 26; y < 52; y += 3) C.bk.hl(x + 1, y, 22, lit(PAL.paper[3], 0.16, 2)); }
    if (w > 80) C.bk.r(b - 34, 34, 26, 16, lit(PAL.clothWhite[3], 0.2, 1)).ln(b - 30, 40, b - 14, 46, lit(PAL.neonBlue[1], 0.3, 2));
    for (let x = a + 4; x < b - 14; x += rnd.int(60, 90)) C.bk.r(x, 0, 12, 26, lit(M.metalPale[1], 0.1, 2)).hl(x, 9, 12, lit(IR[1], 0.06, 3)).hl(x, 18, 12, lit(IR[1], 0.06, 3));
    const spots = [];
    for (let x = a + 8; x + 28 < b; x += 40) { desk(C.md, x, rnd, G, rnd.chance(0.55)); spots.push({ x: x + 13, d: 0.55, pose: 'oficina' }); }
    for (let x = a + 2; x + 30 < b; x += 40) C.fr.r(x, 0, 30, 22, lit(mix(PAL.denim[1], PAL.coat[1], 0.4), 0.1, 2)).hl(x, 21, 30, lit(M.metalPale[2], 0.16, 3));
    if (rnd.chance(0.5)) { const px = b - 10; C.fr.r(px, 0, 7, 8, lit(PAL.paper[2], 0.12, 3)); for (let k = 0; k < 8; k++) C.fr.ln(px + 3, 8, px + 3 + rnd.int(-5, 5), 8 + rnd.int(8, 16), lit(PAL.leaf[2], 0.12, 4)); }
    tubeLamp(C.bk, a + Math.round(w * 0.2), Math.round(w * 0.25), PAL.neonWhite);
    tubeLamp(C.md, a + Math.round(w * 0.6), Math.round(w * 0.25), PAL.neonWhite);
    return spots;
  },

  almacen(C, a, b, H, rnd, G) {
    for (let x = a + 3; x < b - 30; x += rnd.int(34, 44)) {
      C.bk.r(x, 0, 2, H - 6, lit(M.metal[2], 0.12, 2)).r(x + 28, 0, 2, H - 6, lit(M.metal[2], 0.12, 2));
      for (let y = 2; y < H - 14; y += 18) { C.bk.r(x, y, 30, 2, lit(PAL.neonAmber[0], 0.12, 2)); for (let xx = x + 2; xx < x + 26; xx += rnd.int(7, 10)) if (rnd.chance(0.8)) box(C.bk, xx, y + 2, rnd.int(6, 9), rnd.int(6, 13), rnd); }
    }
    for (let x = a + 10; x < b - 24; x += rnd.int(40, 60)) {
      C.md.r(x, 0, 22, 3, lit(M.wood[1], 0.12, 2)).r(x, 3, 22, 1, lit(M.wood[0], 0.08, 2));
      let y = 4; for (let k = rnd.int(2, 4); k > 0; k--) { const h = rnd.int(8, 11); box(C.md, x + rnd.int(0, 2), y, 20, h, rnd, 0.14); y += h; }
      if (rnd.chance(0.3)) C.md.r(x - 4, y, 30, 3, lit(PAL.clothWhite[2], 0.1, 3));
    }
    if (rnd.chance(0.6)) { const hx = b - 26; C.fr.vl(hx, 0, 30, lit(PAL.neonRed[1], 0.15, 3)).vl(hx + 8, 0, 30, lit(PAL.neonRed[1], 0.15, 3)).r(hx, 0, 12, 2, lit(M.metal[2], 0.12, 3)).p(hx + 1, 0, lit(PAL.rubber[1], 0.05, 4)); }
    for (let x = a + 4; x < b - 10; x += rnd.int(20, 34)) if (rnd.chance(0.5)) box(C.fr, x, 0, rnd.int(8, 12), rnd.int(6, 10), rnd, 0.1);
    bulb(C.md, a + Math.round((b - a) * 0.5), H - 12, G);
    return [{ x: (a + b) / 2, d: 0.4, pose: 'cargando' }];
  },

  hotel(C, a, b, H, rnd, G) {
    const w = b - a, cx = a + Math.round(w * 0.42);
    C.bk.r(cx - 24, 0, 48, 34, lit(mix(PAL.burgundy[1], PAL.wood[1], 0.4), 0.14, 1));     // headboard panel
    for (let x = cx - 22; x < cx + 22; x += 6) C.bk.vl(x, 2, 30, lit(PAL.burgundy[0], 0.08, 2));
    for (const x of [cx - 30, cx + 28]) C.bk.r(x, 30, 4, 6, { c: PAL.paper[3], e: G[2], h: 2 }).r(x - 1, 36, 6, 2, lit(PAL.paper[2], 0.3, 2));
    const wx = b - Math.min(26, Math.round(w * 0.24)) - 4;
    cityScreen(C.bk, wx, 26, Math.min(26, Math.round(w * 0.24)), 32, rnd, 1);
    C.bk.r(wx - 4, 24, 4, 36, lit(PAL.burgundy[2], 0.18, 2)).r(b - 6, 24, 4, 36, lit(PAL.burgundy[2], 0.18, 2));
    C.md.r(cx - 22, 0, 44, 12, lit(PAL.clothWhite[2], 0.16, 2)).r(cx - 22, 12, 44, 3, lit(PAL.clothWhite[3], 0.2, 3)).r(cx - 18, 15, 12, 4, lit(PAL.clothWhite[3], 0.22, 4)).r(cx + 4, 15, 12, 4, lit(PAL.clothWhite[3], 0.22, 4));
    C.md.r(cx - 22, 0, 44, 6, lit(mix(PAL.burgundy[2], PAL.brass[2], 0.3), 0.14, 3));
    for (const x of [cx - 32, cx + 24]) C.md.r(x, 0, 8, 14, lit(M.wood[1], 0.12, 2));
    if (rnd.chance(0.5)) person(C.md, cx + 6, 6, 60, sil(G[1], 0.16, 4), { seated: true, rim: { e: dim(G[2], 0.5), atop: true } });
    if (rnd.chance(0.6)) C.fr.r(a + 6, 0, 14, 18, lit(pick(rnd, [PAL.neonRed[0], PAL.denim[1], PAL.coat[2]]), 0.12, 3)).r(a + 11, 18, 4, 3, lit(M.metal[2], 0.12, 3));
    C.fr.r(b - 18, 0, 2, 14, lit(M.wood[1], 0.1, 2)).r(b - 18, 14, 12, 2, lit(M.wood[2], 0.12, 3));
    return [{ x: cx, d: 0.55, pose: 'tumbado' }];
  },

  capsulas(C, a, b, H, rnd, G) {
    const pw = 20, ph = 15, n = Math.max(1, Math.floor((b - a - 10) / (pw + 2))), x0 = a + Math.round((b - a - n * (pw + 2)) / 2);
    for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) capsule(C.bk, x0 + i * (pw + 2), 6 + r * (ph + 3), pw, ph, rnd.chance(0.65));
    for (let i = 0; i < n; i += 3) { const lx = x0 + i * (pw + 2) - 2; C.bk.vl(lx, 0, 44, lit(M.metalPale[2], 0.2, 3)); }
    for (let x = a + 6; x < b - 20; x += rnd.int(40, 70)) { C.md.r(x, 0, 18, 40, lit(mix(PAL.tileWhite[1], PAL.leaf[1], 0.3), 0.12, 2)); for (let y = 3; y < 38; y += 9) C.md.hl(x + 1, y, 16, lit(PAL.coat[2], 0.08, 3)); }
    if (rnd.chance(0.5)) person(C.md, a + Math.round((b - a) * 0.6), 0, 66, sil(G[1], 0.18, 3), { shirt: lit(PAL.clothWhite[2], 0.1, 2) });
    for (let x = a + 4; x < b - 8; x += rnd.int(8, 14)) C.fr.r(x, 0, 6, 2, lit(pick(rnd, [PAL.neonRed[1], PAL.denim[2], PAL.paper[2]]), 0.12, 3));
    tubeLamp(C.bk, a + Math.round((b - a) * 0.3), Math.round((b - a) * 0.3), PAL.winGreen);
    return [{ x: a + (b - a) * 0.6, d: 0.55, pose: 'de pie' }];
  },

  taller(C, a, b, H, rnd, G) {
    const w = b - a, pw = Math.min(60, w - 20);
    C.bk.r(a + 6, 28, pw, 34, lit(mix(PAL.albero[1], PAL.coat[1], 0.4), 0.12, 1));
    for (let x = a + 9; x < a + 6 + pw - 3; x += rnd.int(5, 8)) { const tw = rnd.int(1, 3), th = rnd.int(6, 10), tm = lit(pick(rnd, [M.metalPale[3], PAL.neonRed[1], PAL.plasticYellow[2]]), 0.2, 2); loose(C.bk, 'metal', 'herramienta', x, rnd.int(36, 52), tw, th, (t, ox, oy) => t.r(ox, oy, tw, th, tm), 1); }
    for (const y of [56, 66]) if (b - a > 80) { C.bk.r(b - 36, y - 2, 30, 2, lit(M.metal[2], 0.15, 2)); for (let x = b - 35; x < b - 8; x += 5) C.bk.r(x, y, 4, rnd.int(3, 6), lit(pick(rnd, [PAL.neonGreen[0], M.metal[2], PAL.paper[2]]), 0.2, 3)); }
    const bx = a + 8, bw = Math.min(70, w - 16);
    C.md.r(bx, 0, 3, 26, lit(M.metal[1], 0.1, 2)).r(bx + bw - 3, 0, 3, 26, lit(M.metal[1], 0.1, 2)).r(bx - 2, 26, bw + 4, 3, lit(M.wood[2], 0.18, 3, GLOSS.wood));
    person(C.md, bx + Math.round(bw * 0.4), 0, 64, sil(PAL.winGreen[2], 0.2, 2), { rim: { e: dim(PAL.neonGreen[2], 0.5), atop: true } });
    C.md.r(bx - 2, 26, bw + 4, 3, lit(M.wood[2], 0.18, 3, GLOSS.wood));
    for (let x = bx + 4; x < bx + bw - 10; x += rnd.int(10, 16)) C.md.r(x, 29, rnd.int(5, 9), rnd.int(3, 6), lit(pick(rnd, [PAL.neonGreen[0], M.metal[2], PAL.coat[2]]), 0.25, 4));
    monitor(C.md, bx + bw - 18, 29, 14, PAL.neonGreen, rnd);
    bulb(C.md, bx + Math.round(bw * 0.5), H - 22, G);
    for (let x = a + 4; x < b - 12; x += rnd.int(18, 30)) if (rnd.chance(0.5)) box(C.fr, x, 0, rnd.int(8, 12), rnd.int(6, 10), rnd, 0.1);
    if (rnd.chance(0.5)) C.fr.r(b - 12, 0, 7, 16, lit(PAL.neonRed[0], 0.14, 3)).r(b - 10, 16, 3, 3, lit(M.metal[2], 0.14, 3));
    return [{ x: bx + bw * 0.4, d: 0.55, pose: 'trabajando en el banco' }];
  },

  servidores(C, a, b, H, rnd, G) {
    const rack = (c, x, h, k) => {
      c.r(x, 0, 18, h, lit(PAL.coat[0], 0.06, 2)).vl(x, 0, h, lit(M.metal[1], 0.1, 3)).vl(x + 17, 0, h, lit(M.metal[1], 0.1, 3));
      for (let y = 3; y < h - 3; y += 3) { c.hl(x + 2, y, 14, lit(PAL.coat[1], 0.06, 3)); for (let i = 0; i < 3; i++) if (rnd.chance(0.55)) c.p(x + 3 + rnd.int(0, 12), y + 1, { c: PAL.paper[4], e: dim(pick(rnd, [PAL.neonCyan[2], PAL.neonGreen[2], PAL.neonBlue[2], PAL.neonAmber[1]]), k), h: 4 }); }
    };
    for (let x = a + 2; x < b - 18; x += 20) rack(C.bk, x, H - 8, 0.8);
    for (let x = a + 10; x < b - 30; x += rnd.int(46, 60)) { rack(C.md, x, H - 12, 1); rack(C.md, x + 19, H - 12, 1); }
    C.bk.r(a, H - 6, b - a, 3, lit(M.metal[2], 0.12, 3));
    for (let k = 0; k < Math.round((b - a) / 30); k++) { const x = rnd.int(a, b - 1); C.md.ln(x, H - 6, x + rnd.int(-10, 10), H - 14, lit(PAL.neonBlue[0], 0.1, 4)); }
    for (let x = a + 4; x < b - 6; x += rnd.int(14, 24)) C.fr.hl(x, 1, rnd.int(8, 16), lit(PAL.neonBlue[1], 0.12, 3));
    return [{ x: (a + b) / 2, d: 0.45, pose: 'de pie' }];
  },

  gimnasio(C, a, b, H, rnd, G) {
    const w = b - a;
    C.bk.r(a + 4, 8, w - 8, 52, lit(mix(PAL.glass[2], PAL.neonWhite[1], 0.4), 0.2, 1, GLOSS.glass));            // mirrors
    for (let x = a + 4 + 40; x < b - 8; x += 40) C.bk.vl(x, 8, 52, lit(M.metal[2], 0.15, 2));
    for (let x = a + 8; x < b - 30; x += rnd.int(40, 56)) {             // treadmills
      C.md.r(x, 0, 26, 4, lit(PAL.coat[1], 0.08, 2)).ln(x + 24, 4, x + 28, 26, lit(M.metal[2], 0.15, 3)).r(x + 22, 26, 10, 6, lit(PAL.coat[2], 0.1, 3)).r(x + 24, 28, 6, 3, { c: PAL.neonRed[0], e: PAL.neonRed[2], h: 4 });
      if (rnd.chance(0.5)) person(C.md, x + 12, 4, 66, sil(G[1], 0.18, 3), { shirt: lit(PAL.neonRed[0], 0.12, 2) });
    }
    if (w > 90) { const rx = b - 28; C.md.r(rx, 0, 2, 30, lit(M.metal[2], 0.15, 2)).r(rx + 20, 0, 2, 30, lit(M.metal[2], 0.15, 2)); for (let y = 6; y < 30; y += 8) C.md.hl(rx, y, 22, lit(M.metal[3], 0.2, 3)).r(rx + 2, y + 1, 4, 4, lit(PAL.coat[0], 0.06, 4)).r(rx + 16, y + 1, 4, 4, lit(PAL.coat[0], 0.06, 4)); }
    const bx = a + Math.round(w * 0.35);
    C.fr.vl(bx, 40, H - 40, lit(M.metal[1], 0.1, 2)).r(bx - 4, 16, 9, 24, lit(PAL.neonRed[0], 0.14, 3));      // punching bag
    C.fr.r(a + 4, 0, Math.min(50, w - 8), 2, lit(mix(PAL.denim[1], PAL.coat[1], 0.3), 0.1, 2));
    tubeLamp(C.bk, a + Math.round(w * 0.25), Math.round(w * 0.5), PAL.neonWhite);
    return [{ x: a + 20, d: 0.55, pose: 'corriendo' }];
  },

  karaoke(C, a, b, H, rnd, G) {
    const w = b - a, sw = Math.min(40, w - 20), sx = a + Math.round((w - sw) / 2);
    C.bk.r(sx - 2, 30, sw + 4, 26, lit(PAL.coat[0], 0.04, 1)).r(sx, 32, sw, 22, { c: PAL.neonViolet[0], e: dim(PAL.neonMagenta[1], 0.7), h: 2, g: GLOSS.glass });
    C.bk.hl(sx + 3, 36, sw - 6, { e: PAL.neonWhite[3], atop: true }).hl(sx + 6, 40, sw - 12, { e: dim(PAL.neonAmber[2], 0.9), atop: true });
    for (let k = 0; k < Math.round(w / 6); k++) C.bk.p(a + rnd.int(2, w - 2), rnd.int(10, H - 6), { e: dim(pick(rnd, [PAL.neonMagenta[2], PAL.neonCyan[2], PAL.neonAmber[2]]), 0.6), atop: true });
    const col = pick(rnd, [PAL.burgundy[1], PAL.neonViolet[0], PAL.denim[1]]);
    C.md.r(a + 4, 0, w - 8, 10, lit(col, 0.12, 2)).r(a + 4, 10, w - 8, 12, lit(col, 0.1, 2));
    C.md.r(a + Math.round(w * 0.3), 0, Math.round(w * 0.4), 14, lit(M.wood[0], 0.1, 3)).r(a + Math.round(w * 0.3), 14, Math.round(w * 0.4), 2, lit(PAL.glass[2], 0.3, 4, GLOSS.glass));
    for (let x = a + Math.round(w * 0.32); x < a + Math.round(w * 0.68); x += rnd.int(4, 7)) C.md.r(x, 16, 2, rnd.int(3, 5), lit(pick(rnd, [PAL.winAmber[2], PAL.neonMagenta[1], PAL.paper[3]]), 0.4, 5, GLOSS.glass));
    for (let k = rnd.int(1, 3); k > 0; k--) person(C.md, a + rnd.int(10, Math.max(11, w - 10)), 4, rnd.int(52, 58), sil(PAL.neonMagenta[1], 0.2, 3), { seated: true, rim: { e: dim(PAL.neonMagenta[1], 0.6), atop: true } });
    C.fr.r(a + 6, 0, 2, 26, lit(M.metal[1], 0.1, 3)).r(a + 4, 26, 6, 3, lit(PAL.coat[1], 0.1, 3));
    return [{ x: (a + b) / 2, d: 0.55, pose: 'cantando' }];
  },

  cocina(C, a, b, H, rnd, G) {
    const w = b - a;
    tiles(C.bk, a, 0, w, 46, lit(mix(PAL.tileWhite[2], PAL.winWarm[1], 0.25), 0.16, 0, GLOSS.tile), lit(PAL.coat[1], 0.06), 5, rnd);
    for (let x = a + 10; x < b - 40; x += rnd.int(50, 80)) { C.bk.r(x, 54, 40, 14, lit(M.metalPale[2], 0.16, 2, GLOSS.metal)).r(x + 4, 50, 32, 4, lit(M.metalPale[1], 0.12, 2)); }
    for (const y of [56, 66]) for (let x = b - 30; x < b - 6; x += 6) C.bk.r(x, y, 5, 4, lit(M.metalPale[3], 0.2, 2, GLOSS.metal));
    C.md.r(a + 4, 0, w - 8, 30, lit(M.metalPale[1], 0.14, 2, GLOSS.metal)).r(a + 2, 30, w - 4, 3, lit(M.metalPale[3], 0.22, 3, GLOSS.metal));
    const spots = [];
    for (let x = a + 12; x < b - 20; x += rnd.int(24, 36)) {
      loose(C.md, 'metal', 'olla', x - 1, 33, 14, 10, (t, ox, oy) => t.r(ox + 1, oy, 12, 9, lit(M.metal[2], 0.15, 4, GLOSS.metal)).hl(ox, oy + 9, 14, lit(M.metal[3], 0.2, 4)));
      wisps(C.md, x + 6, 44, 20, rnd, PAL.winWarm[2]);
    }
    for (let k = rnd.int(1, 2); k > 0; k--) { const px = a + rnd.int(16, Math.max(17, w - 16)); person(C.md, px, 0, 66, sil(G[1], 0.18, 1), { shirt: lit(PAL.clothWhite[2], 0.12, 1) }); spots.push({ x: px, d: 0.55, pose: 'cocinero' }); }
    C.md.r(a + 4, 0, w - 8, 30, lit(M.metalPale[1], 0.14, 2, GLOSS.metal)).r(a + 2, 30, w - 4, 3, lit(M.metalPale[3], 0.22, 3, GLOSS.metal));
    for (let x = a + 10; x < b - 8; x += 22) C.md.vl(x, 2, 26, lit(M.metal[2], 0.12, 3));
    if (rnd.chance(0.6)) { const tx = b - 26; C.fr.r(tx, 0, 1, 24, lit(M.metal[2], 0.12, 3)).r(tx + 17, 0, 1, 24, lit(M.metal[2], 0.12, 3)); for (const y of [4, 14, 24]) C.fr.hl(tx, y, 18, lit(M.metalPale[3], 0.18, 3)); }
    return spots;
  },

  escalera(C, a, b, H, rnd, G) {
    const w = b - a;
    for (let x = a + 8; x < b - 22; x += rnd.int(50, 80)) {
      C.bk.r(x, 0, 18, 56, lit(M.metal[1], 0.1, 1)).r(x + 2, 0, 14, 54, lit(pick(rnd, [PAL.denim[1], PAL.burgundy[1], PAL.olive[1]]), 0.1, 2)).r(x + 12, 26, 2, 3, lit(M.brass[3], 0.25, 3));
      C.bk.r(x + 4, 58, 10, 5, lit(PAL.paper[3], 0.25, 2)).text(String(rnd.int(1, 40)) + rnd.pick(['A', 'B', 'C']), x + 9, 62, { c: PAL.coat[0], e: 0, h: 3 });
    }
    const sx = a + Math.round(w * 0.5), n = 10;           // a flight going up to the right
    for (let k = 0; k < n; k++) C.md.r(sx + k * 4, 0, w * 0.5 - k * 4 > 0 ? Math.round(w * 0.5 - k * 4) : 1, Math.round((k + 1) * (H - 10) / n), lit(mix(PAL.concrete[1], PAL.coat[1], 0.3), 0.1 + 0.01 * k, 2));
    C.md.ln(sx, 18, sx + n * 4, H - 2, lit(M.metalPale[2], 0.2, 4));
    C.fr.r(a + 6, 0, 6, 14, lit(PAL.neonRed[0], 0.16, 3)).r(a + 7, 14, 3, 3, lit(M.metal[2], 0.15, 3));
    C.fr.r(a + 18, 0, 8, 10, lit(M.metal[1], 0.1, 3));
    C.bk.r(a + 4, H - 14, 22, 8, { c: PAL.leaf[0], e: dim(PAL.neonGreen[1], 0.5), h: 2 });
    tubeLamp(C.bk, a + Math.round(w * 0.3), Math.round(w * 0.3), PAL.winGreen);
    return [{ x: sx + 10, d: 0.55, pose: 'subiendo' }];
  },

  // a light well (three or four storeys high): the outside walls of the block round a narrow shaft, small windows
  // storey after storey, a drain pipe, washing across, a bin and boxes at the bottom
  patio(C, a, b, H, rnd, G) {
    const w = b - a;
    C.bk.r(a, 0, w, H, lit(mix(PAL.plaster[1], PAL.coat[1], 0.35), 0.1, 0));
    for (let y = 30; y < H - 20; y += 81) for (let x = a + 5; x < b - 13; x += rnd.int(18, 26)) {
      const gl = rnd.chance(0.45) ? rnd.pick([PAL.winWarm, PAL.winCool, PAL.winAmber]) : null;
      C.bk.r(x - 1, y - 1, 12, 16, lit(IR[2], 0.06, 1)).r(x, y, 10, 14, gl ? { c: gl[2], e: dim(gl[3], 0.6), h: 1 } : lit(PAL.coat[0], 0.04, 1));
    }
    C.md.r(a + rnd.int(3, Math.max(3, w - 6)), 0, 2, H - 4, lit(M.metal[2], 0.12, 3));
    for (let y = 60; y < H - 30; y += 81) {
      C.md.hl(a + 2, y, w - 4, lit(PAL.paper[1], 0.08, 3));
      for (let x = a + 4; x < b - 8; x += rnd.int(6, 10)) if (rnd.chance(0.6)) C.md.r(x, y - rnd.int(5, 9), rnd.int(3, 5), rnd.int(5, 8), lit(rnd.pick([PAL.clothWhite, PAL.denim, PAL.burgundy, PAL.olive])[2], 0.1, 3));
    }
    C.fr.r(a + 3, 0, 10, 12, lit(M.metal[1], 0.1, 3)).r(a + 3, 12, 10, 2, lit(M.metal[2], 0.14, 4));
    if (w > 40) box(C.fr, b - 16, 0, 10, 8, rnd);
    return [{ x: (a + b) / 2, d: 0.5, pose: 'de pie' }];
  },

  consulta(C, a, b, H, rnd, G) {
    const w = b - a, white = mix(PAL.clothWhite[2], PAL.verdigris[1], 0.25);
    tiles(C.bk, a, 0, w, 28, lit(mix(PAL.tileWhite[1], PAL.verdigris[1], 0.3), 0.12, 0, GLOSS.tile), lit(PAL.coat[1], 0.06), 6, rnd);
    C.bk.r(b - Math.round(w * 0.3), 0, Math.round(w * 0.26), H - 14, lit(mix(PAL.paper[2], PAL.verdigris[1], 0.3), 0.12, 1, GLOSS.cloth));
    for (let x = b - Math.round(w * 0.3) + 2; x < b - Math.round(w * 0.04); x += 3) C.bk.vl(x, 2, H - 18, lit(PAL.paper[1], 0.08, 1));
    C.bk.r(a + 6, 40, 24, 2, lit(white, 0.18, 2));
    for (let x = a + 8; x < a + 28; x += 4) C.bk.r(x, 42, 3, rnd.int(4, 7), lit(mix(PAL.glass[2], PAL.albero[1], 0.4), 0.22, 3, GLOSS.glass));
    const ex = a + Math.round(w * 0.35);
    C.md.r(ex, 0, 3, 14, lit(M.metal[2], 0.12, 2)).r(ex + 33, 0, 3, 14, lit(M.metal[2], 0.12, 2)).r(ex, 14, 36, 5, lit(white, 0.16, 3, GLOSS.plastic)).r(ex + 28, 19, 8, 6, lit(white, 0.18, 4));
    C.md.hl(ex, 18, 36, lit(PAL.paper[3], 0.25, 4));
    monitor(C.md, ex + 42, 30, 12, PAL.neonGreen, rnd);
    C.md.r(ex + 42, 0, 12, 30, lit(white, 0.12, 2, GLOSS.plastic));
    if (rnd.chance(0.6)) person(C.md, ex - 10, 0, 68, sil(PAL.winCool[2], 0.2, 2), { shirt: lit(PAL.clothWhite[3], 0.14, 2) });
    C.fr.r(a + 4, 0, 24, 20, lit(white, 0.1, 2)).r(a + 3, 20, 26, 2, lit(white, 0.16, 3)).r(a + 8, 22, 8, 5, lit(PAL.coat[1], 0.08, 4));
    tubeLamp(C.bk, a + Math.round(w * 0.3), Math.round(w * 0.4), PAL.neonWhite);
    return [{ x: ex + 18, d: 0.55, y: 19, pose: 'tumbado' }, { x: ex - 10, d: 0.55, pose: 'de pie' }];
  },
};

// ---------------------------------------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------------------------------------

const D_FR = 0.22, D_MD = 0.55;
// what the walls of a storey are made of (card names 'sala-<material>-...')
const FLOOR_WALL = { cocina: 'ceramica', consulta: 'ceramica', almacen: 'hormigon', taller: 'hormigon', servidores: 'hormigon', escalera: 'hormigon' };
// the room-side finish of the wall by kind (the rest: plaster)
const FINISH = { vivienda: 'papel', abarrotada: 'papel', hotel: 'papel', karaoke: 'papel', capsulas: 'papel' };           // depths of the front and middle cards, share of the room's depth
const cache = new Map();

/** Paint with the cards' origin raised by oy and their ceiling at ceil (room units, relative to oy). */
function atLevel(C, oy, ceil, fn) {
  const cs = [C.bk, C.md, C.fr], keep = cs.map((c) => [c.oy, c.ceil]);
  for (const c of cs) { c.oy = oy; c.ceil = ceil; }
  try { return fn(); } finally { cs.forEach((c, i) => { [c.oy, c.ceil] = keep[i]; }); }
}

/** The deck of a mezzanine m = { a, b, y } (card units) in a hall w x h: slab, posts, railing, the stair up. */
function mezzDeck(C, m, w) {
  const { a, b, y } = m, left = a <= 0, xe = left ? b : a, dir = left ? 1 : -1;
  const iron = lit(IR[2], 0.12, 4), rail = lit(M.metalPale[2], 0.2, 4);
  C.fr.r(a, y - 6, b - a, 6, lit(mix(PAL.concrete[1], PAL.coat[1], 0.3), 0.1, 3)).hl(a, y - 1, b - a, { sh: 0.6, atop: true }).hl(a, y - 6, b - a, { sh: -0.7, atop: true });
  C.md.r(a, y - 4, b - a, 4, lit(mix(PAL.concrete[1], PAL.coat[1], 0.45), 0.08, 2));
  C.bk.r(a, y - 3, b - a, 3, lit(mix(PAL.concrete[0], PAL.coat[0], 0.4), 0.06, 1)).hl(a, y - 4, b - a, { sh: -0.8, atop: true });
  const px = left ? xe - 3 : xe;
  C.fr.r(px, 0, 3, y - 6, iron); C.md.r(px, 0, 3, y - 4, iron);
  for (let x = a + 2; x < b - 1; x += 9) C.fr.r(x, y, 1, 15, iron);
  C.fr.r(a, y + 14, b - a, 2, rail).r(a, y + 7, b - a, 1, iron);
  // the stair: from the hall floor, rising to the open edge of the deck
  const room = left ? w - b : a, L = Math.max(18, Math.min(Math.round(y * 0.9), room - 6)), n = Math.max(5, Math.round(y / 7)), sw = Math.max(3, Math.round(L / n) + 1);
  for (let k = 0; k < n; k++) { const x = xe + dir * Math.round(L * (1 - (k + 1) / n)); C.md.r(left ? x : x - sw, Math.round(((k + 1) * y) / n) - 2, sw, 2, lit(M.metal[2], 0.12 + 0.01 * k, 3)); }
  C.md.ln(xe + dir * L, 0, xe, y, lit(M.metalPale[2], 0.2, 4)).ln(xe + dir * L, 14, xe, y + 14, lit(M.metalPale[3], 0.22, 4));
  return { x0: Math.min(xe, xe + dir * L), x1: Math.max(xe, xe + dir * L) };
}

/**
 * The three cards of a kind for a room w x h (cached: variant = seed % 3). plan: a hall, { key, mezz: [{ a, b, y,
 * kind }] } in card units (a mezzanine at height y over a .. b, a room of its kind on it).
 */
function cardsFor(kind, w, h, variant, plan = null, wallL = false) {
  const key = kind + ':' + w + ':' + h + ':' + variant + (plan ? ':' + plan.key : '') + (wallL ? ':t' : '');
  if (cache.has(key)) return cache.get(key);
  const [wallC, , , unitW] = LOOK[kind];
  const rnd = new Rng(hashStr(key));
  const G = glowOf(kind);
  const painted = ROOM_KIT.inRoom(h, () => {
    const C = { bk: new Card('sala-' + kind + '-fondo', w, 100, { ceil: h - 2 }), md: new Card('sala-' + kind + '-medio', w, 55, { ceil: h - 2 }), fr: new Card('sala-' + kind + '-frente', w, 22, { ceil: h - 2 }) };
    // back wall, ceiling band and skirting
    C.bk.s.rect(0, 0, C.bk.b.w, C.bk.b.h, lit(wallC, 0.12, 0, 0.25));
    C.bk.s.noise(0, 0, C.bk.b.w, C.bk.b.h, [null, null, { sh: -0.35, atop: true }, { sh: 0.25, atop: true }], { scale: 12, seed: rnd.int(1, 9999) });
    C.bk.r(0, h - 3, w, 3, lit(mix(wallC, PAL.coat[0], 0.6), 0.06)).r(0, 0, w, 3, lit(mix(wallC, PAL.coat[0], 0.5), 0.08, 1));
    // the units of the storey and the partitions between them (drawn on all three cards: walls running in depth)
    const n = plan ? 1 : unitW ? Math.max(1, Math.round(w / unitW)) : 1;
    const cuts = [0];
    for (let i = 1; i < n; i++) cuts.push(Math.round((w * i) / n) + rnd.int(-6, 6));
    cuts.push(w);
    const spots = [], stairs = [];
    const paint = (k, a, b, hh, r, oy = 0) => { for (const s of PAINT[k](C, a, b, hh, r, glowOf(k)) || []) spots.push({ ...s, y: (s.y || 0) + oy }); };
    if (!plan) {
      for (let i = 0; i < n; i++) {
        const a = cuts[i] + (i ? 3 : 0), b = cuts[i + 1] - (i < n - 1 ? 3 : 0);
        paint(kind, a, b, h, rnd.fork('u' + i));
      }
    } else {
      // a hall: under the first mezzanine the hall's kind up to its deck, beside it up to the next deck (or the roof);
      // then every deck and, on it, a room of its own kind up to the roof
      const [m0, m1] = plan.mezz, ra = m0.a > 0 ? 0 : m0.b, rb = m0.a > 0 ? m0.a : w;
      atLevel(C, 0, m0.y - 8, () => paint(kind, m0.a + 3, m0.b - 3, m0.y - 6, rnd.fork('h0')));
      if (rb - ra > 24) { const hh = m1 ? m1.y : h; atLevel(C, 0, hh - (m1 ? 8 : 2), () => paint(kind, ra + 3, rb - 3, hh - (m1 ? 6 : 0), rnd.fork('h1'))); }
      plan.mezz.forEach((m, j) => {
        stairs.push({ ...mezzDeck(C, m, w), y: m.y });
        atLevel(C, m.y, h - 2 - m.y, () => paint(m.kind, m.a + 3, m.b - 3, h - m.y, rnd.fork('m' + j), m.y));
      });
    }
    const part = lit(mix(wallC, PAL.coat[0], 0.35), 0.1, 2);
    for (let i = 1; i < n; i++) {
      const x = cuts[i];
      C.bk.r(x - 2, 0, 4, h, lit(mix(wallC, PAL.coat[0], 0.5), 0.08, 1));
      C.md.r(x - 3, 0, 6, h, part).vl(x + 2, 0, h, { sh: -0.8, atop: true });
      C.fr.r(x - 3, 0, 7, h, part).vl(x - 3, 0, h, { sh: 0.6, atop: true });
      C.md.r(x - 3, 0, 6, 62, { erase: true }); C.fr.r(x - 3, 0, 7, 62, { erase: true });     // a doorway in every partition
    }
    // the partition with the room on the left (floor.ends[0] 'tabique'), on all three cards, a doorway through it
    if (wallL) {
      C.bk.r(0, 0, 3, h, lit(mix(wallC, PAL.coat[0], 0.5), 0.08, 1));
      C.md.r(0, 0, 5, h, part).vl(4, 0, h, { sh: -0.8, atop: true });
      C.fr.r(0, 0, 6, h, part).vl(0, 0, h, { sh: 0.6, atop: true });
      C.md.r(0, 0, 5, 62, { erase: true }); C.fr.r(0, 0, 6, 62, { erase: true });
    }
    // a beam under the ceiling at the front: the cut slab of the storey above
    C.fr.r(0, h - 4, w, 4, lit(mix(wallC, PAL.coat[0], 0.55), 0.06, 3)).hl(0, h - 4, w, { sh: -0.6, atop: true });
    // the cards by material: the back is the wall ('pared'), the others what stands in the room
    const mat = FLOOR_WALL[kind] || 'yeso';
    C.bk.b.name = 'sala-' + mat + '-pared-' + kind; C.md.b.name = 'sala-' + mat + '-' + kind + '-medio'; C.fr.b.name = 'sala-' + mat + '-' + kind + '-frente';
    return { pieces: [C.bk.done(), C.md.done(), C.fr.done()], spots, stairs, cards: [C.bk, C.md, C.fr] };
  });
  const { pieces, spots, stairs, cards } = painted.result;
  const out = { pieces, spots, stairs, loose: painted.loose.map((q) => ({ piece: q.piece, x: q.x, y: q.y, ci: cards.indexOf(q.card), dd: q.dd })) };
  cache.set(key, out);
  return out;
}

/** A strip of wall running in depth (a partition, the party wall), w 8 x h, its bond; named nm. Cached. */
function strip(kind, nm, h, v) {
  const key = 'strip:' + nm + ':' + h + ':' + v;
  if (cache.has(key)) return cache.get(key);
  const src = makeWallLeaf(kind, 8, h, v), piece = Object.assign(Object.create(Object.getPrototypeOf(src)), src, { name: nm });
  cache.set(key, piece);
  return piece;
}

/** The corridor behind a storey's back wall: a dim wall with doors and a lamp ('sala-<mat>-pasillo-<kind>'). Cached. */
function corridor(mat, kind, w, h, v, doors) {
  const key = 'pasillo:' + mat + ':' + kind + ':' + w + ':' + h + ':' + v + ':' + doors;
  if (cache.has(key)) return cache.get(key);
  const rnd = new Rng(hashStr(key)), wallC = LOOK[kind][0];
  const piece = ROOM_KIT.inRoom(h, () => {
    const c = new Card('sala-' + mat + '-pasillo-' + kind, w, 26, { ceil: h - 2 });
    c.s.rect(0, 0, c.b.w, c.b.h, lit(mix(wallC, PAL.coat[0], 0.55), 0.05, 0, 0.2));
    c.s.noise(0, 0, c.b.w, c.b.h, [null, null, { sh: -0.3, atop: true }, { sh: 0.2, atop: true }], { scale: 10, seed: rnd.int(1, 9999) });
    c.r(0, 0, w, 3, lit(mix(wallC, PAL.coat[0], 0.7), 0.04, 1));
    if (doors) for (let x = rnd.int(8, 30); x < w - 24; x += rnd.int(46, 80)) {
      c.r(x, 0, 18, 54, lit(mix(M.wood[1], PAL.coat[0], 0.4), 0.06, 2)).r(x + 2, 0, 14, 52, lit(mix(M.wood[0], PAL.coat[0], 0.5), 0.05, 1)).p(x + 13, 26, lit(M.brass[3], 0.2, 3));
      c.r(x + 4, 56, 10, 4, lit(PAL.paper[2], 0.14, 2));
    }
    c.r(Math.round(w * 0.5) - 6, h - 6, 12, 2, { c: PAL.paper[4], e: dim(glowOf(kind)[2], 0.5), h: 2 });
    return c.done();
  }).result;
  cache.set(key, piece);
  return piece;
}

// the kinds of the room behind the corridor, and of the half storeys of an entreplanta there
const BACK_KINDS = ['vivienda', 'almacen', 'oficina', 'capsulas', 'cocina', 'servidores', 'abarrotada', 'hotel', 'vivienda', 'almacen'];
const LOW_KINDS = ['capsulas', 'almacen', 'servidores', 'oficina'];

/**
 * The room behind the corridor, BAKED on one card (its wall, its things, what would be loose: all painted on it):
 * one room, two side by side ('h') or two half storeys one over the other ('v', an entreplanta). Cached by size.
 * @returns {{piece: Object, kinds: string[], split: string}}
 */
function backRoom(mat, w, h, v) {
  const key = 'trasera:' + mat + ':' + w + ':' + h + ':' + v;
  if (cache.has(key)) return cache.get(key);
  const rnd = new Rng(hashStr(key)), r = rnd.next();
  const split = w >= 120 && r < 0.45 ? 'h' : h >= 70 && r < 0.75 ? 'v' : '';
  const kinds = split === 'v' ? [pick(rnd, LOW_KINDS), pick(rnd, LOW_KINDS)] : [pick(rnd, BACK_KINDS), pick(rnd, BACK_KINDS)];
  const piece = ROOM_KIT.inRoom(h, () => {
    const c = new Card('sala-' + mat + '-trasera-' + kinds[0], w, 60, { ceil: h - 2 }), C = { bk: c, md: c, fr: c };
    const wallC = LOOK[kinds[0]][0];
    c.s.rect(0, 0, c.b.w, c.b.h, lit(mix(wallC, PAL.coat[0], 0.3), 0.1, 0, 0.25));
    c.s.noise(0, 0, c.b.w, c.b.h, [null, null, { sh: -0.35, atop: true }, { sh: 0.2, atop: true }], { scale: 12, seed: rnd.int(1, 9999) });
    const slab = lit(mix(PAL.concrete[1], PAL.coat[1], 0.4), 0.06, 2), part = lit(mix(wallC, PAL.coat[0], 0.5), 0.06, 1);
    if (split === 'v') {
      const hm = Math.round(h / 2);
      atLevel(C, 0, hm - 6, () => PAINT[kinds[0]](C, 3, w - 3, hm - 4, rnd.fork('a'), glowOf(kinds[0])));
      c.r(0, hm - 4, w, 4, slab).hl(0, hm - 4, w, { sh: -0.7, atop: true });
      atLevel(C, hm, h - 2 - hm, () => PAINT[kinds[1]](C, 3, w - 3, h - hm, rnd.fork('b'), glowOf(kinds[1])));
    } else if (split === 'h') {
      const xm = Math.round(w * rnd.range(0.4, 0.6));
      PAINT[kinds[0]](C, 3, xm - 4, h, rnd.fork('a'), glowOf(kinds[0]));
      PAINT[kinds[1]](C, xm + 4, w - 3, h, rnd.fork('b'), glowOf(kinds[1]));
      c.r(xm - 3, 0, 6, h, part).r(xm - 2, 0, 4, 60, lit(PAL.coat[0], 0.03, 1));          // the partition, its doorway
    } else PAINT[kinds[0]](C, 3, w - 3, h, rnd, glowOf(kinds[0]));
    c.r(0, h - 4, w, 4, slab).r(0, 0, w, 3, part);
    return c.done();
  }, { loose: false }).result;
  const out = { piece, kinds, split };
  cache.set(key, out);
  return out;
}

/**
 * The LAST layer of a storey: its load-bearing back wall, thick cast concrete with formwork joints and tie holes, a
 * little wider and taller than the room so that neighbouring rooms close up ('estructura-muro-carga': src/destruct
 * keeps the 'estructura-' pieces standing). Anchor bottom-left. Cached.
 */
function bearingWall(w, h) {
  const key = 'carga:' + w + ':' + h;
  if (cache.has(key)) return cache.get(key);
  const W = w + 8, H = h + 6, b = new Slab('estructura-muro-carga', W, H), s = b.s, CO = PAL.concrete;
  s.rect(0, 0, W, H, { c: mix(CO[1], PAL.coat[0], 0.35), h: 4, g: GLOSS.concrete, e: 0 });
  s.noise(0, 0, W, H, [{ sh: -0.3, atop: true }, null, null, { sh: 0.2, atop: true }], { scale: 10, seed: w * 3 + h });
  for (let y = 12; y < H; y += 24) s.hline(0, y, W, { sh: -0.6, atop: true });
  for (let x = 20; x < W; x += 48) s.vline(x, 0, H, { sh: -0.5, atop: true });
  for (let y = 6; y < H; y += 12) for (let x = 10; x < W; x += 24) s.px(x, y, { c: CO[0], h: 3, e: 0 });
  const p = b.done();
  cache.set(key, p);
  return p;
}

/** The stair core or lift shaft of the stretch at the back of its room ('estructura-nucleo-<core>'). Cached. */
function coreBack(core, w, h, v) {
  const key = 'nucleo:' + core + ':' + w + ':' + h + ':' + v;
  if (!cache.has(key)) {
    const src = core === 'ascensor' ? makeLiftShaft(w, h, v) : makeStairCore(w, h);
    cache.set(key, Object.assign(Object.create(Object.getPrototypeOf(src)), src, { name: 'estructura-nucleo-' + core }));
  }
  return cache.get(key);
}

/**
 * A room for one storey of a facade (see the header).
 * @param {string} kind  one of FLOOR_KINDS (unknown kinds: 'vivienda')
 * @param {{x0: number, x1: number, y0: number, y1: number, zFacade?: number, depth?: number}} slot  world px
 * @param {number} [seed]
 * @returns {Object} { layers: [{piece, x, y, zRel}], lights: [<= 1], planes: { grounds: [floor], walls: [] }, spots,
 *          walk, info: { kind, width, height, depth } } - x / y world px, zRel px behind the facade face
 */
export function makeFloorRoom(kind, slot, seed = 1) {
  if (!LOOK[kind]) kind = 'vivienda';
  const X0 = Math.round(slot.x0), W = Math.max(30, Math.round(slot.x1 - slot.x0));       // the width from the span: equal spans, equal cards
  const Y0 = slot.y0, H = Math.max(50, Math.round(slot.y1 - slot.y0));
  const D = Math.max(80, Math.min(260, Math.round(slot.depth || 150)));
  const mz = (slot.mezz || []).map((m) => ({ a: Math.round(m.x0) - X0, b: Math.round(m.x1) - X0, y: Math.round(m.y - Y0), kind: LOOK[m.kind] ? m.kind : 'oficina' }));
  const plan = mz.length ? { key: mz.map((m) => m.a + '-' + m.b + '-' + m.y + '-' + m.kind).join('|'), mezz: mz } : null;
  const [left, right] = slot.ends || [null, null];
  const { pieces, spots, stairs, loose: things } = cardsFor(kind, W, H, ((seed % 3) + 3) % 3, plan, left === 'tabique');
  const zs = [D, Math.round(D * D_MD), Math.max(52, Math.round(D * D_FR))];   // the front card behind the wall leaves (structure.js WALL_DZ)
  const [, ft, ftint, , lname] = LOOK[kind];
  const zF = slot.zFacade === undefined ? 38.4 : slot.zFacade;
  const mat = FLOOR_WALL[kind] || 'yeso', v = ((seed % 3) + 3) % 3;
  // the walls at the ends of the stretch: the party wall, solid brick, two strips running in depth (front and back) of
  // its own; a partition between two rooms is painted on the right room's cards (a doorway through it), no sprites
  // in depth, behind the room (each at its own z): the corridor of the storey (doors along it), the room behind it
  // (baked on one card: one room, two, or an entreplanta) and last the load-bearing back wall, thick ('estructura-');
  // a hall or a light well has the bearing wall right behind it. The core room has its core in front of that wall.
  const avail = Math.max(40, Math.min(120, Math.round(330 - zF - D)));
  const deep = !plan && kind !== 'patio';
  const zC = D + Math.max(18, Math.round(avail * 0.22)), zB = D + Math.round(avail * 0.75), zEnd = deep ? D + avail : D + Math.min(26, avail);
  const back = [];
  let behind = null;
  if (deep) {
    behind = backRoom(mat, W, H, v);
    back.push({ piece: corridor(mat, kind, W, H, v, true), x: X0, y: Y0, zRel: zC }, { piece: behind.piece, x: X0, y: Y0, zRel: zB });
  }
  back.push({ piece: bearingWall(W, H), x: X0 - 4, y: Y0 - 3, zRel: zEnd });
  if (slot.core && slot.coreX) back.push({ piece: coreBack(slot.core, slot.core === 'ascensor' ? 26 : 44, H, v), x: Math.round(slot.coreX[0]), y: Y0, zRel: zEnd - 4 });
  // the party wall at the ends of the stretch: solid brick ('estructura-medianera-'), strips running in depth from the
  // front to the room behind; a partition between two rooms is painted on the right room's cards (a doorway)
  const walls = [];
  for (const [end, x] of [[left, X0], [right, X0 + W]]) {
    if (end !== 'medianera' && end !== 'medianera-puerta') continue;
    const door = end === 'medianera-puerta';                           // a doorway into the next building: the front strip is a lintel
    for (const z of [zs[2] - 2, D - 3, ...(deep ? [zB - 4] : [])]) walls.push({ piece: strip('ladrillo', 'estructura-medianera-ladrillo', door && z === zs[2] - 2 ? H - 62 : H, v), x: x - 4, y: Y0 + (door && z === zs[2] - 2 ? 62 : 0), zRel: z });
  }
  const decks = mz.map((m) => ({ x0: X0 + m.a, x1: X0 + m.b, y: Y0 + m.y }));
  return {
    layers: [...pieces.map((piece, i) => ({ piece, x: X0, y: Y0, zRel: zs[i] })), ...walls, ...back,
      ...things.map((q) => ({ piece: q.piece, x: X0 + q.x, y: Y0 + q.y, zRel: Math.max(1, zs[q.ci] - 2 * q.dd), loose: q.piece.loose }))],
    lights: [{ type: 'point', x: X0 + W / 2, y: Y0 + H - 12, zRel: Math.round(D * 0.4), color: LIGHT[lname] || LIGHT.warm, intensity: 0.7,
      radius: Math.max(80, W * 0.6), castShadow: false, tag: 'lamp' }],
    planes: { grounds: [{ x0: X0, x1: X0 + W, z0: zF + 2, z1: zF + (deep ? zB : zEnd), y: Y0, tex: tileTex(ft, 3), tileW: 32, tileD: 32, gloss: 0.5, puddles: 0, seed: 9, tint: ftint.map((q) => q * 0.85), lit: false, reflective: false },
      ...decks.map((d, i) => ({ x0: d.x0, x1: d.x1, z0: zF + zs[2], z1: zF + D, y: d.y, tex: tileTex(LOOK[mz[i].kind][1], 3), tileW: 32, tileD: 32, gloss: 0.4, puddles: 0, seed: 10 + i, tint: LOOK[mz[i].kind][2].map((q) => q * 0.8), lit: false, reflective: false }))], walls: [] },
    spots: spots.map((s) => ({ x: Math.round(X0 + s.x), y: Y0 + (s.y || 0), zRel: Math.round(D * (s.d || D_MD)), pose: s.pose })),
    // walk: the hall floor; levels: the decks of the mezzanines; stairs: from the hall floor up to each deck
    // depths: the spaces one behind the other (the room, the corridor, the room behind)
    walk: { zRel: Math.round(D * 0.42), x0: X0 + 4, x1: X0 + W - 4, floorY: Y0,
      depths: [{ zRel: Math.round(D * 0.42), kind: 'sala' }, ...(deep ? [{ zRel: Math.round((D + zC) / 2), kind: 'pasillo' }, { zRel: Math.round((zC + zB) / 2), kind: 'trasera', rooms: behind.split === 'h' ? 2 : 1, split: behind.split }] : [])],
      levels: decks.map((d) => ({ x0: d.x0 + 2, x1: d.x1 - 2, y: d.y, zRel: Math.round(D * 0.42) })),
      stairs: stairs.map((s) => ({ x0: X0 + s.x0, x1: X0 + s.x1, y0: Y0, y1: Y0 + s.y, zRel: zs[1] })) },
    info: { kind, width: W, height: H, depth: D, storeys: slot.storeys || 1, size: slot.size || null, back: behind ? { kinds: behind.kinds, split: behind.split } : null, last: zEnd },
  };
}

/**
 * Build the room of one storey in the scene, on demand.
 * @param {Object} engine  the engine (or its scene)
 * @param {Object} slot  a record of floorSlots() (x0, x1, y0, y1, zFacade, depth, kind, seed)
 * @param {{layer?: Object, light?: boolean, structure?: boolean, walls?: boolean, filter?: function(Object): boolean}} [o]
 *        filter: which of room.layers to place (dev pages: peel layers off); walls: false = the structure
 *        without the two leaves of the wall;  layer: where the cards go (default the scene
 *        layer 'facade'); light: add the room's one small light (no shadow; default false: the cards glow by
 *        themselves); structure: false = without the structure inside the walls (structure.js)
 * @returns {{room: Object, sprites: Object[], pieces: Object[], grounds: Object[], lights: Object[], structure: Object|null,
 *          remove: Function}}  structure: placeFloorStructure() (sprites, pieces, parts); remove() takes both out
 */
export function placeFloorRoom(engine, slot, o = {}) {
  const scene = engine.scene || engine;
  const layer = o.layer || scene.layers.find((l) => l.name === 'facade');
  const room = makeFloorRoom(slot.kind, slot, slot.seed || 1);
  const p = parallax(layer.z), zF = slot.zFacade === undefined ? layer.z : slot.zFacade;
  const sprites = [];
  for (const L of o.filter ? room.layers.filter(o.filter) : room.layers) {
    const r = placePiece(layer, L.piece, L.x * p, L.y * p, { dz: zF - layer.z + L.zRel, scale: p, lights: false });
    for (const s of r.sprites) { s.kitPiece = L.piece.name; if (L.loose) s.kitLoose = L.loose; }
    if (L.piece.bonds) for (const s of r.sprites) { s.kitBonds = L.piece.bonds; s.kitTrim = { x: 0, y: 0 }; }
    sprites.push(...r.sprites);
  }
  for (const s of sprites) s.floorRoom = slot.id;
  const grounds = room.planes.grounds.map((g) => scene.addGround(g));
  const lights = o.light ? room.lights.map((l) => { const spec = { ...l, z: zF + l.zRel }; delete spec.zRel; return scene.addLight(spec); }) : [];
  const structure = o.structure === false ? null : placeFloorStructure(engine, slot, { layer, walls: o.walls });
  return {
    room, sprites, pieces: room.layers.map((l) => l.piece), grounds, lights, structure,
    remove() {
      if (structure) structure.remove();
      for (const s of sprites) if (s.layer) s.layer.remove(s);
      for (const g of grounds) {
        g.visible = false;
        for (const a of [scene.grounds, scene._drawables]) { const i = a ? a.indexOf(g) : -1; if (i >= 0) a.splice(i, 1); }
      }
      for (const l of lights) scene.removeLight(l);
      sprites.length = 0; grounds.length = 0; lights.length = 0;
    },
  };
}

/**
 * The storeys of one stretch of facade (a plinth, a segment of a tower shaft), as floor slots. Nothing is built.
 * @param {{id: string, building: string, x0: number, x1: number, y: number, floorH: number, floors: number,
 *          zFacade: number, firstFloor?: number, depth?: number, kinds: string[]|function(number, Rng): string,
 *          seed?: number, skip?: function(number): Array<[number, number]>|null, wall?: {skin, inner}}} o  wall: the
 *        bond kind of the facade (info) and of the inner leaf (structure.js)  world px: x0 .. x1 the stretch,
 *        y the bottom of its first storey, floorH the storey height; kinds: the kinds to draw from (or a function of
 *        the floor number); skip(floor): x ranges of that storey that are something else (a double-height shop)
 * @returns {Object[]} [{ id, building, floor, x0, x1, y0, y1, zFacade, depth, kind, seed, pillars, core, wall }]  wall:
 *          { skin, inner, finish }; pillars:
 *          the columns of the storey [{ id, x }]; core: 'escalera' | 'ascensor' | null (the same up the stretch).
 *          structure.js linkSupports(floors) adds supports (the columns under each storey).
 */
export function floorSlots(o) {
  const out = [];
  const rnd = new Rng(o.seed || hashStr(o.id));
  // every stretch has its vertical core (stairs or a lift), at the same x on every storey: the storeys are connected
  const core = ['escalera', 'ascensor'][hashStr(o.id) % 2];
  const cx0 = +(o.x0 + (o.x1 - o.x0) * 0.68).toFixed(1), coreX = [cx0, +(cx0 + (core === 'ascensor' ? 26 : 44)).toFixed(1)];
  const kindAt = (floor) => (typeof o.kinds === 'function' ? o.kinds(floor, rnd) : pick(rnd, o.kinds));
  const claimed = [];                                  // per storey: the x ranges a hall from below takes up
  const byWidth = new Map();                           // the kind of a room of each width in this stretch (repeated units)
  // the free spans of a storey: the stretch minus what is something else there (a double-height shop, a hall)
  const free = (k) => {
    let spans = [[o.x0, o.x1]];
    for (const [a, b] of [...((o.skip && o.skip((o.firstFloor || 1) + k)) || []), ...(claimed[k] || [])]) spans = spans.flatMap(([s, e]) => (b <= s || a >= e ? [[s, e]] : [[s, a], [b, e]]).filter(([u, v]) => v - u >= 40));
    return spans;
  };
  // can a hall over a .. b go up into storey k (whole, with no sliver beside it)?
  const fits = (k, a, b) => free(k).some(([s, e]) => a >= s - 0.5 && b <= e + 0.5 && (a - s < 0.5 || a - s >= 44) && (e - b < 0.5 || e - b >= 44));
  for (let k = 0; k < o.floors; k++) {
    const floor = (o.firstFloor || 1) + k;
    const base = kindAt(floor);
    const y0 = +(o.y + k * o.floorH).toFixed(1);
    const zones = free(k).flatMap(([s, e]) => zonesOf(s, e, rnd, coreX));
    zones.forEach(([x0, x1], i) => {
      const w = x1 - x0, hasCore = x0 <= coreX[0] + 0.5 && x1 >= coreX[1] - 0.5, clear = x1 <= coreX[0] - 2 || x0 >= coreX[1] + 2;
      // a light well (patio): a narrow room three or four storeys high; a hall: two (now and then three) storeys high
      // with mezzanines. Never where the core goes up
      let storeys = 1, patio = false;
      if (clear && w <= 72 && k + 2 < o.floors && rnd.chance(0.22) && fits(k + 1, x0, x1) && fits(k + 2, x0, x1)) {
        storeys = k + 3 < o.floors && rnd.chance(0.5) && fits(k + 3, x0, x1) ? 4 : 3;
        patio = true;
      } else if (clear && w >= 80 && k + 1 < o.floors && rnd.chance(w >= 120 ? 0.55 : 0.3) && fits(k + 1, x0, x1)) {
        storeys = w >= 150 && k + 2 < o.floors && rnd.chance(0.4) && fits(k + 2, x0, x1) ? 3 : 2;
      }
      for (let j = 1; j < storeys; j++) (claimed[k + j] = claimed[k + j] || []).push([x0, x1]);
      const wk = Math.round(w);
      let kind = patio ? 'patio' : storeys > 1 ? pick(rnd, HALL_KINDS) : byWidth.get(wk);
      if (!kind) byWidth.set(wk, kind = w < 72 && rnd.chance(0.6) ? pick(rnd, SMALL_KINDS) : i && rnd.chance(0.45) ? kindAt(floor + i) : base);
      const rec = {
        id: `${o.id}-p${floor}${zones.length > 1 ? String.fromCharCode(97 + i) : ''}`, building: o.building, floor, storeys,
        x0: +x0.toFixed(1), x1: +x1.toFixed(1), y0, y1: +(y0 + storeys * o.floorH).toFixed(1), zFacade: o.zFacade, depth: o.depth || 150, kind,
        // the seed picks one of two card variants per width (seed % 3): rooms of a size share their cards
        size: patio ? 'patio' : storeys > 1 ? 'nave' : w < 72 ? 'chica' : w < 145 ? 'media' : 'grande', seed: rnd.int(1, 333333) * 3 + ((wk + rnd.int(0, 1)) % 3),
        top: k + storeys >= o.floors,                  // its ceiling is the roof of the stretch (an attic: a door onto the roof)
        core: hasCore ? core : null, coreX: hasCore ? coreX : null,
        // the walls at its ends: a partition on the left between rooms, the party wall at the ends of the stretch
        ends: [x0 - o.x0 < 0.5 ? 'medianera' : 'tabique', o.x1 - x1 < 0.5 ? 'medianera' : null],
        wall: { skin: (o.wall && o.wall.skin) || null, inner: (o.wall && o.wall.inner) || 'bloque', finish: FINISH[kind] || 'yeso' },
      };
      // the mezzanines of a hall, one per storey above its floor, on alternate sides, each a room of another kind
      if (storeys > 1 && !patio) {
        rec.mezz = [];
        for (let j = 1; j < storeys; j++) {
          const mw = Math.round((w * rnd.range(0.42, storeys > 2 ? 0.48 : 0.62)) / 8) * 8, onLeft = (j + rec.seed) % 2 === 0;
          rec.mezz.push({ x0: +(onLeft ? x0 : x1 - mw).toFixed(1), x1: +(onLeft ? x0 + mw : x1).toFixed(1), y: +(y0 + j * o.floorH).toFixed(1), kind: pick(rnd, MEZZ_KINDS) });
        }
      }
      rec.pillars = pillarsOf(rec);
      out.push(rec);
    });
  }
  return out;
}

// the sizes of the rooms a storey is split into (world px, on the grid): small rooms, rooms, large rooms
const ZONE_W = { s: [48, 64], m: [96, 112, 128], l: [160, 192, 240] };
// the kinds of a hall (two or three storeys high), of a small room, of the room on a mezzanine
const HALL_KINDS = ['almacen', 'taller', 'gimnasio', 'oficina', 'karaoke', 'servidores'];
const SMALL_KINDS = ['escalera', 'capsulas', 'servidores', 'almacen', 'consulta', 'vivienda', 'cocina'];
const MEZZ_KINDS = ['oficina', 'vivienda', 'almacen', 'consulta', 'karaoke', 'abarrotada'];

/**
 * Split a free span s .. e of a storey into rooms of mixed sizes; never a cut through the core. The cuts fall on a
 * 16 px grid from s, so that rooms of a stretch share sizes and the cards of a size are shared (cardsFor's cache).
 */
const GRID = 16;
function zonesOf(s, e, rnd, core) {
  if (e - s < 110 || rnd.chance(0.12)) return [[s, e]];                  // narrow, or one open floor
  const out = [];
  for (let x = s; e - x > 0.5;) {
    if (e - x < 120) { out.push([x, e]); break; }
    const r = rnd.range(0, 1);
    let cut = s + Math.max(1, Math.round((x + pick(rnd, ZONE_W[r < 0.3 ? 's' : r < 0.75 ? 'm' : 'l']) - s) / GRID)) * GRID;
    if (cut > core[0] - 6 && cut < core[1] + 6) cut = s + Math.ceil((core[1] + 6 - s) / GRID) * GRID;
    if (e - cut < 44) cut = e;
    out.push([x, cut]);
    x = cut;
  }
  return out;
}
