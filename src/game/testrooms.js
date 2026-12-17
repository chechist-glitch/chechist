// AZAHAR game - TEST SHOPS, until the street gives real `shops` (ref/interiores/CONTRATO.md) and the kit gives
// makeRoom (src/art/city/interiors.js). Both halves follow the contract exactly, so the game code (rooms.js) does
// not know they are stand-ins:
//   makeTestFrontage(engine, X0)  a small two-shop building at one end of the street: returns the slots
//                                 ({ id, kind, x0, x1, openH, doorX, doorW, roomX0, roomX1, roomH, maxDepth }) and
//                                 its sprites marked { cutaway: id } (the wall in front of each room)
//   makeTestRoom(kind, slot, seed) a room as makeRoom returns it: { layers: [{ piece, x, y, zRel }], lights, walk,
//                                 levels, stairs, door, fx, info } - 'bar' (one storey) and 'salon' (two, with a
//                                 mezzanine and stairs)
// Plain flat layers only (lonchas with 1-3 levels), drawn in world px.

import { Cel, mat, shade } from '../art/player/raster.js';
import { createSpriteData, setRelief, RELIEF_SCALE } from '../art/spritedata.js';
import { levelNormals } from '../art/city/core.js';
import { layoutText, FONT_BOLD } from '../art/font.js';
import { makeVendingMachine, makeStoolSet, makePottedPlant } from '../art/city/props.js';

const FACADE_Z = 38.4;

/** Cel (or part of it, by a mask) -> relief SpriteData anchored bottom-left at the cel origin. */
export function celSprite(cel, keep) {
  const b = cel.bbox();
  if (!b) return null;
  const sd = createSpriteData(b.w, b.h), lv = new Float32Array(b.w * b.h);
  let any = false;
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    const si = (b.y + y) * cel.w + b.x + x;
    if (!cel.c[si * 4 + 3]) continue;
    if (keep && !keep(b.x + x + 0.5 - cel.ox, cel.oy - (b.y + y) - 0.5)) continue;
    const di = y * b.w + x;
    for (let k = 0; k < 3; k++) { sd.albedo[di * 4 + k] = cel.c[si * 4 + k]; sd.emissive[di * 4 + k] = cel.e[si * 3 + k]; }
    sd.albedo[di * 4 + 3] = 255; sd.normal[di * 4 + 2] = cel.g[si]; lv[di] = cel.lv[si];
    any = true;
  }
  if (!any) return null;
  levelNormals(sd, lv, { cliff: 1 });
  setRelief(sd, lv, RELIEF_SCALE);
  sd.frames = [{ x: 0, y: 0, w: b.w, h: b.h, ax: cel.ox - b.x, ay: b.y + b.h - cel.oy }];
  return sd;
}

function text(cel, str, x, y, m, font = FONT_BOLD) {
  layoutText(str, font, x, y, { align: 'center' }, (g, gx, gy) => {
    g.rows.forEach((row, r) => { for (let k = 0; k < g.w + 2; k++) if (row >> k & 1) cel.dot(gx + k, gy - (r + g.y0), m); });
  });
}

const hashN = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

/**
 * The test building: two shop fronts. Sprites are added to a layer at the facade depth.
 * @returns {{shops: Object[], sprites: Object[], layer: Object, x1: number}}
 */
export function makeTestFrontage(engine, X0, padL = 360) {
  const W = 540 + padL, H = 314;
  const shops = [
    { id: 'test-bar', kind: 'bar', x0: X0 + 22, x1: X0 + 232, openH: 80, doorX: X0 + 170, doorW: 36, roomX0: X0 + 10, roomX1: X0 + 246, roomH: 92, maxDepth: 160, building: 'test' },
    { id: 'test-salon', kind: 'salon', x0: X0 + 262, x1: X0 + 516, openH: 150, doorX: X0 + 290, doorW: 36, roomX0: X0 + 250, roomX1: X0 + 528, roomH: 166, maxDepth: 230, building: 'test' },
  ];
  const cel = new Cel(W, H, padL, H);
  const wall = mat('#717782', { g: 30, lv: 2 }), band = mat('#3d4148', { g: 30, lv: 3 }), dark = mat('#2a2d33', { g: 40, lv: 2 });
  const win = mat('#1b1f2a', { g: 220, lv: 1 }), warm = mat('#ffd49a', { g: 200, lv: 1, e: '#c8803c', ol: false });
  cel.poly([[-padL, 0], [540, 0], [540, H], [-padL, H]], wall);
  // weathering: a few darker blotches and vertical streaks
  for (let x = -padL; x < 540; x++) for (let y = 0; y < H; y++) if (hashN(x >> 2, y >> 3) > 0.93) cel.dot(x, y, shade(wall, 0.9));
  for (const y of [92, 166, 240]) cel.poly([[-padL, y - 3], [540, y - 3], [540, y + 2], [-padL, y + 2]], band);
  cel.poly([[-padL, 0], [-6, 0], [-6, 10], [-padL, 10]], dark);
  // upper windows (some lit)
  for (let f = 0; f < 4; f++) for (let k = -6; k < 9; k++) {
    const wx = 20 + k * 58, wy = (k < 0 ? 30 : 104) + f * 74;
    if (wy + 40 > H) continue;
    if (wy < 166 && wx > 250) continue;               // the double-height salon has no first floor windows
    const lit = hashN(f, k + 7) > 0.6;
    cel.poly([[wx - 1, wy - 1], [wx + 25, wy - 1], [wx + 25, wy + 39], [wx - 1, wy + 39]], dark);
    cel.poly([[wx, wy], [wx + 24, wy], [wx + 24, wy + 38], [wx, wy + 38]], lit ? warm : win);
    cel.line(wx + 12, wy, wx + 12, wy + 38, dark);
  }
  // the shop openings (transparent), rolled-up shutter boxes, pillars
  for (const s of shops) {
    const a = s.x0 - X0, b = s.x1 - X0;
    cel.poly([[a - 2, s.openH], [b + 2, s.openH], [b + 2, s.openH + 9], [a - 2, s.openH + 9]], dark);
    cel.line(a - 2, s.openH + 4, b + 2, s.openH + 4, shade(dark, 1.4));
  }
  // signs on the fascia above each shop
  text(cel, 'BAR LUCERO', shops[0].x0 - X0 + 105, 112, mat('#ffcf7a', { lv: 4, g: 200, e: '#ffa83a', ol: false }));
  text(cel, 'SALON ALTO', shops[1].x0 - X0 + 127, 186, mat('#ff9af0', { lv: 4, g: 200, e: '#ff3fd0', ol: false }));
  cel.outline(0.6);
  // cut the openings out
  for (const s of shops) {
    const a = s.x0 - X0, b = s.x1 - X0;
    for (let y = 0; y < s.openH; y++) for (let x = Math.floor(a); x < b; x++) { const i = cel.idx(x + 0.5, y + 0.5); if (i >= 0) cel.c[i * 4 + 3] = 0; }
  }
  const inFront = (s) => (x, y) => x + X0 >= s.roomX0 && x + X0 < s.roomX1 && y < s.roomH;
  const layer = engine.scene.addLayer({ name: 'testFrontage', z: FACADE_Z, lit: true });
  const p = 384 / (384 + FACADE_Z);
  const sprites = [];
  const main = celSprite(cel, (x, y) => !shops.some((s) => inFront(s)(x, y)));
  sprites.push(layer.add(main, { x: X0 * p, y: 0, scale: p, caster: 3 }));
  for (const s of shops) {
    const sd = celSprite(cel, inFront(s));
    const spr = layer.add(sd, { x: X0 * p, y: 0, scale: p, dz: -0.5 });
    spr.cutaway = s.id;
    sprites.push(spr);
  }
  // a street light washing the front
  engine.scene.addLight({ type: 'spot', x: X0 + 250, y: 150, z: -10, dirX: 0, dirY: -1, dirZ: 0.35, angle: 0.9, color: [0.55, 0.75, 1.0], intensity: 1.2, radius: 260, size: 6 });
  return { shops, sprites, layer, x1: X0 + 540 };
}

/** A room for a slot, as the contract's makeRoom. */
export function makeTestRoom(kind, slot, seed = 1) {
  const two = slot.roomH > 120;
  const depth = Math.min(slot.maxDepth, two ? 210 : 150);
  const w = slot.roomX1 - slot.roomX0, X = slot.roomX0;
  const walkZ = Math.round(depth * 0.42);
  const layers = [], lights = [];
  // back wall (taller than the room: it also hides the gap under the ceiling seen from the street)
  const bh = slot.roomH + 70;
  const bw = new Cel(w, bh, 0, bh);
  const tone = two ? mat('#5a4a72', { g: 30, lv: 1 }) : mat('#8a5a40', { g: 30, lv: 1 });
  bw.poly([[0, 0], [w, 0], [w, bh], [0, bh]], tone);
  bw.poly([[0, slot.roomH], [w, slot.roomH], [w, bh], [0, bh]], shade(tone, 0.35));
  bw.poly([[0, 0], [w, 0], [w, 30], [0, 30]], shade(tone, 0.75, { lv: 2 }));          // wainscot
  for (let x = 6; x < w; x += 12) bw.line(x, 1, x, 29, shade(tone, 0.62));
  // shelves with glowing bottles / screens
  const shelfC = mat('#2b2220', { g: 50, lv: 3 });
  for (let k = 0; k < (two ? 2 : 1); k++) {
    const sy = 46 + k * 74, sx0 = 20, sx1 = w - 20;
    for (const yy of [sy, sy + 16]) bw.poly([[sx0, yy], [sx1, yy], [sx1, yy + 2], [sx0, yy + 2]], shelfC);
    for (let x = sx0 + 3; x < sx1 - 3; x += 5) {
      const h = 6 + Math.floor(hashN(x, k + seed) * 6), hue = hashN(k, x) ;
      const em = hue < 0.33 ? '#ffb347' : hue < 0.66 ? '#47e0ff' : '#ff5fa8';
      for (const yy of [sy + 2, sy + 18]) if (hashN(x, yy) > 0.25) bw.poly([[x, yy], [x + 3, yy], [x + 3, yy + h], [x, yy + h]], mat(em, { g: 200, lv: 2, e: shadeHex(em, 0.35) }));
    }
  }
  text(bw, two ? 'JUEGO' : 'ABIERTO', w / 2, two ? 140 : 80, mat(two ? '#9af7ff' : '#ff9ad0', { lv: 3, g: 200, e: two ? '#3fe6ff' : '#ff3f9a', ol: false }));
  bw.outline(0.7);
  layers.push({ piece: celSprite(bw), x: X, y: 0, zRel: depth });
  // counter behind the walk plane
  const cw = Math.min(140, w - 60), ch = 34;
  const cc = new Cel(cw, ch + 4, 0, ch + 4);
  const wood = mat('#6b3f27', { g: 60, lv: 3 });
  cc.poly([[0, 0], [cw, 0], [cw, ch], [0, ch]], wood);
  cc.poly([[-2, ch], [cw + 2, ch], [cw + 2, ch + 4], [-2, ch + 4]], mat('#c9b9a0', { g: 160, lv: 4 }));
  for (let x = 8; x < cw; x += 16) cc.poly([[x, 4], [x + 10, 4], [x + 10, ch - 5], [x, ch - 5]], shade(wood, 0.8, { lv: 2 }));
  cc.outline(0.6);
  layers.push({ piece: celSprite(cc), x: X + (two ? w - cw - 24 : 36), y: 0, zRel: Math.round(depth * 0.7) });
  // kit furniture
  layers.push({ piece: makeVendingMachine(seed + 3), x: X + (two ? 30 : w - 34), y: 0, zRel: Math.round(depth * 0.86) });
  layers.push({ piece: makeStoolSet(seed + 5), x: X + (two ? w - 100 : 100), y: 0, zRel: Math.round(depth * 0.6) });
  layers.push({ piece: makePottedPlant(seed + 7), x: X + w - 20, y: 0, zRel: Math.round(depth * 0.18) });
  const levels = [], stairs = [];
  if (two) {
    // mezzanine: a slab seen edge-on with a railing, and the stairs up to it (just behind the walk plane)
    const mz0 = 120, mz = new Cel(w, 30, 0, 8);
    const steel = mat('#2e3138', { g: 140, lv: 3 });
    mz.poly([[mz0, -6], [w, -6], [w, 0], [mz0, 0]], mat('#4b4f58', { g: 60, lv: 3 }));
    mz.poly([[mz0, 18], [w, 18], [w, 20], [mz0, 20]], steel);
    for (let x = mz0 + 4; x < w; x += 8) mz.line(x, 0, x, 18, steel);
    mz.outline(0.6);
    layers.push({ piece: celSprite(mz), x: X, y: slot.roomH * 0 + 92, zRel: walkZ + 6 });
    const st = new Cel(110, 100, 0, 100);
    const stepC = mat('#55402f', { g: 50, lv: 2 });
    for (let k = 0; k < 12; k++) { const sx = 8 + k * 8.3, sy = k * 7.7; st.poly([[sx, sy], [sx + 9, sy], [sx + 9, sy + 7.7], [sx, sy + 7.7]], k % 2 ? stepC : shade(stepC, 0.85)); }
    st.line(0, 0, 110, 100, steel);
    st.outline(0.6);
    layers.push({ piece: celSprite(st), x: X + mz0 - 110 + 8, y: 0, zRel: walkZ + 6 });
    levels.push({ floorY: 92, x0: X + mz0, x1: X + w - 6 });
    stairs.push({ x0: X + mz0 - 102, x1: X + mz0 + 2, fromY: 0, toY: 92 });
  }
  // lights: pendants and a neon wash at the back
  const warm = [1, 0.72, 0.45], neon = two ? [0.35, 0.8, 1] : [1, 0.35, 0.7];
  lights.push({ x: X + w * 0.3, y: slot.roomH - 14, zRel: walkZ, color: warm, intensity: 2.8, radius: 170, castShadow: true });
  lights.push({ x: X + w * 0.72, y: slot.roomH - 14, zRel: walkZ + 20, color: warm, intensity: 2.2, radius: 160, castShadow: false });
  lights.push({ x: X + w / 2, y: two ? 140 : 80, zRel: depth - 12, color: neon, intensity: 2.4, radius: 190, castShadow: false });
  if (two) lights.push({ x: X + w * 0.75, y: 150, zRel: walkZ + 10, color: [0.9, 0.5, 1], intensity: 2.0, radius: 130, castShadow: true });
  return {
    layers, lights,
    walk: { zRel: walkZ, x0: X + 6, x1: X + w - 6, floorY: 0 },
    levels, stairs,
    door: { x: slot.doorX, w: slot.doorW },
    fx: [],
    pois: [{ x: X + w / 2, zRel: depth - 4, weight: 1.5 }],
    info: { kind, width: w, depth, storeys: two ? 2 : 1 },
  };
}

function shadeHex(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16 & 255, n >> 8 & 255, n & 255].map((v) => Math.round(v * k));
  return '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
}
