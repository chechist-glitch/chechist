// AZAHAR - city kit, FLOOR ROOMS: a room behind every storey of every building of the street (plinths and tower
// shafts), seen when the facade is blown open (src/destruct). Built like the walk-in rooms of interiors.js (flat
// cards at real depths in front of a floor plane that recedes), but CHEAP, because a street has hundreds of them:
//   - three cards (back, middle, front) and one floor plane per room; no dynamic light: the cards glow with their
//     own emission (placeFloorRoom adds one small light, without shadow, only when asked);
//   - the cards of a kind at a given size are cached and SHARED by every storey that uses them (three variants per
//     kind and size), so the rooms of a tower share textures and batch together (src/destruct copies a texture
//     before cutting into it, so sharing is safe);
//   - nothing is built at load time: floorSlots() only describes the storeys, placeFloorRoom() builds one on demand.
// A wide storey is split into units (flats, hotel rooms ...) by partition walls painted on all three cards.
// Every card is named 'sala-<kind>-...': src/destruct/materials.js reads 'sala' as part of the building.
//
// API (world px; y up, floor of the storey = y0; z of the facade face = zFacade; zRel = px behind it)
//   FLOOR_KINDS
//   floorSlots(o) -> [{ id, building, floor, x0, x1, y0, y1, zFacade, depth, kind, seed }]   the storeys of a facade
//   makeFloorRoom(kind, slot, seed) -> { layers: [{piece, x, y, zRel}], lights, planes, spots, walk, info }
//   placeFloorRoom(engine, slot, o) -> { room, sprites, pieces, grounds, lights, structure, remove() }
// The structure inside the walls of the storey (columns, beams, slab edge, rebar, pipes, ducts, cables) comes with
// the room: structure.js, placeFloorStructure.

import { mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { M, LIGHT, GLOWS, Rng, dim, placePiece, hashStr } from './core.js';
import { ROOM_KIT } from './interiors.js';
import { pillarsOf, placeFloorStructure } from './structure.js';
import { parallax } from '../../constants.js';

const { Card, lit, sil, person, tubeLamp, bulb, poster, tiles, wisps, monitor, capsule, pack, cityScreen, tileTex, loose } = ROOM_KIT;

/** The kinds of floor room. */
export const FLOOR_KINDS = ['vivienda', 'abarrotada', 'oficina', 'almacen', 'hotel', 'capsulas', 'taller', 'servidores', 'gimnasio',
  'karaoke', 'cocina', 'escalera', 'consulta'];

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

/** The three cards of a kind for a storey w x h (cached: variant = seed % 3). */
function cardsFor(kind, w, h, variant) {
  const key = kind + ':' + w + ':' + h + ':' + variant;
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
    const n = unitW ? Math.max(1, Math.round(w / unitW)) : 1;
    const cuts = [0];
    for (let i = 1; i < n; i++) cuts.push(Math.round((w * i) / n) + rnd.int(-6, 6));
    cuts.push(w);
    const spots = [];
    for (let i = 0; i < n; i++) {
      const a = cuts[i] + (i ? 3 : 0), b = cuts[i + 1] - (i < n - 1 ? 3 : 0);
      for (const s of PAINT[kind](C, a, b, h, rnd.fork('u' + i), G) || []) spots.push(s);
    }
    const part = lit(mix(wallC, PAL.coat[0], 0.35), 0.1, 2);
    for (let i = 1; i < n; i++) {
      const x = cuts[i];
      C.bk.r(x - 2, 0, 4, h, lit(mix(wallC, PAL.coat[0], 0.5), 0.08, 1));
      C.md.r(x - 3, 0, 6, h, part).vl(x + 2, 0, h, { sh: -0.8, atop: true });
      C.fr.r(x - 3, 0, 7, h, part).vl(x - 3, 0, h, { sh: 0.6, atop: true });
      C.md.r(x - 3, 0, 6, 62, { erase: true }); C.fr.r(x - 3, 0, 7, 62, { erase: true });     // a doorway in every partition
    }
    // a beam under the ceiling at the front: the cut slab of the storey above
    C.fr.r(0, h - 4, w, 4, lit(mix(wallC, PAL.coat[0], 0.55), 0.06, 3)).hl(0, h - 4, w, { sh: -0.6, atop: true });
    // the cards by material: the back is the wall ('pared'), the others what stands in the room
    const mat = FLOOR_WALL[kind] || 'yeso';
    C.bk.b.name = 'sala-' + mat + '-pared-' + kind; C.md.b.name = 'sala-' + mat + '-' + kind + '-medio'; C.fr.b.name = 'sala-' + mat + '-' + kind + '-frente';
    return { pieces: [C.bk.done(), C.md.done(), C.fr.done()], spots, cards: [C.bk, C.md, C.fr] };
  });
  const { pieces, spots, cards } = painted.result;
  const out = { pieces, spots, loose: painted.loose.map((q) => ({ piece: q.piece, x: q.x, y: q.y, ci: cards.indexOf(q.card), dd: q.dd })) };
  cache.set(key, out);
  return out;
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
  const X0 = Math.round(slot.x0), W = Math.max(30, Math.round(slot.x1) - X0);
  const Y0 = slot.y0, H = Math.max(50, Math.round(slot.y1 - slot.y0));
  const D = Math.max(80, Math.min(260, Math.round(slot.depth || 150)));
  const { pieces, spots, loose: things } = cardsFor(kind, W, H, ((seed % 3) + 3) % 3);
  const zs = [D, Math.round(D * D_MD), Math.max(52, Math.round(D * D_FR))];   // the front card behind the wall leaves (structure.js WALL_DZ)
  const [, ft, ftint, , lname] = LOOK[kind];
  const zF = slot.zFacade === undefined ? 38.4 : slot.zFacade;
  return {
    layers: [...pieces.map((piece, i) => ({ piece, x: X0, y: Y0, zRel: zs[i] })),
      ...things.map((q) => ({ piece: q.piece, x: X0 + q.x, y: Y0 + q.y, zRel: Math.max(1, zs[q.ci] - 2 * q.dd), loose: q.piece.loose }))],
    lights: [{ type: 'point', x: X0 + W / 2, y: Y0 + H - 12, zRel: Math.round(D * 0.4), color: LIGHT[lname] || LIGHT.warm, intensity: 0.7,
      radius: Math.max(80, W * 0.6), castShadow: false, tag: 'lamp' }],
    planes: { grounds: [{ x0: X0, x1: X0 + W, z0: zF + 2, z1: zF + D, y: Y0, tex: tileTex(ft, 3), tileW: 32, tileD: 32, gloss: 0.5, puddles: 0, seed: 9, tint: ftint.map((v) => v * 0.85), lit: false, reflective: false }], walls: [] },
    spots: spots.map((s) => ({ x: Math.round(X0 + s.x), y: Y0 + (s.y || 0), zRel: Math.round(D * (s.d || D_MD)), pose: s.pose })),
    walk: { zRel: Math.round(D * 0.42), x0: X0 + 4, x1: X0 + W - 4, floorY: Y0 },
    info: { kind, width: W, height: H, depth: D },
  };
}

/**
 * Build the room of one storey in the scene, on demand.
 * @param {Object} engine  the engine (or its scene)
 * @param {Object} slot  a record of floorSlots() (x0, x1, y0, y1, zFacade, depth, kind, seed)
 * @param {{layer?: Object, light?: boolean, structure?: boolean, walls?: boolean}} [o]  walls: false = the structure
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
  for (const L of room.layers) sprites.push(...placePiece(layer, L.piece, L.x * p, L.y * p, { dz: zF - layer.z + L.zRel, scale: p, lights: false }).sprites);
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
  // every stretch has its vertical core (stairs or a lift), the same on every storey: the storeys are connected
  const core = ['escalera', 'ascensor'][hashStr(o.id) % 2];
  for (let k = 0; k < o.floors; k++) {
    const floor = (o.firstFloor || 1) + k;
    const kind = typeof o.kinds === 'function' ? o.kinds(floor, rnd) : pick(rnd, o.kinds);
    const y0 = +(o.y + k * o.floorH).toFixed(1), y1 = +(y0 + o.floorH).toFixed(1);
    // the stretch minus what is something else at this floor
    let spans = [[o.x0, o.x1]];
    for (const [a, b] of (o.skip && o.skip(floor)) || []) spans = spans.flatMap(([s, e]) => (b <= s || a >= e ? [[s, e]] : [[s, a], [b, e]]).filter(([u, v]) => v - u >= 40));
    spans.forEach(([x0, x1], i) => {
      const rec = {
        id: `${o.id}-p${floor}${spans.length > 1 ? String.fromCharCode(97 + i) : ''}`, building: o.building, floor,
        x0: +x0.toFixed(1), x1: +x1.toFixed(1), y0, y1, zFacade: o.zFacade, depth: o.depth || 150, kind, seed: rnd.int(1, 999999),
        core: spans.length > 1 ? null : core,
        coreX: spans.length > 1 ? null : [+(x0 + (x1 - x0) * 0.68).toFixed(1), +(x0 + (x1 - x0) * 0.68 + (core === 'ascensor' ? 26 : 44)).toFixed(1)],
        wall: { skin: (o.wall && o.wall.skin) || null, inner: (o.wall && o.wall.inner) || 'bloque', finish: FINISH[kind] || 'yeso' },
      };
      rec.pillars = pillarsOf(rec);
      out.push(rec);
    });
  }
  return out;
}
