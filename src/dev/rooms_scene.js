// AZAHAR dev - ROOMS SCENE: the twelve walk-in rooms of the street <-> interiors contract (makeRoom in
// src/art/city/interiors.js, ref/interiores/CONTRATO.md) behind one long facade with an opening per room, every size
// of the contract: kiosk, small, medium, wide, double height. The facade is a plain concrete wall slab made here with
// the frame of every opening (its thickness shows in the cine views) and a rolled-up shutter box.
// URL: kinds=bar,fideos,... (default: all twelve); the log prints the world X of every room.

import { makeRoom, placeRoom, ROOM_KINDS } from '../art/city/interiors.js';
import { placePiece, Slab, M, edges } from '../art/city/core.js';
import { makeStreetGround } from '../art/city/ground.js';
import { makeProp } from '../art/city/props.js';
import { PAL, GLOSS } from '../art/palette.js';
import { LAYER_Z, P } from '../world/layout.js';

const ORDER = ['kiosco', 'taller', 'bar', 'recreativos', 'capsulas', 'farmacia', 'clinica', 'fideos', 'lavanderia', 'super', 'salon', 'club'];

/** A stretch of facade in WORLD px (texel = 1 world px) with the openings of its rooms cut out and framed. */
function facadeWall(w, h, holes, seed) {
  const b = new Slab('fachada-locales', w, h);
  const s = b.s;
  const R = M.concDark;
  s.rect(0, 0, w, h, { c: R[2], h: 4, g: GLOSS.concrete });
  s.noise(0, 0, w, h, [null, null, { sh: -0.4, atop: true }, { sh: 0.3, atop: true }, { sh: -0.8, atop: true }], { scale: 14, seed });
  for (let y = h - 92; y > 0; y -= 74) s.rect(0, y - 4, w, 4, { c: R[3], h: 7, g: GLOSS.concrete }).hline(0, y - 4, w, R[4]);
  for (const o of holes) {
    const x0 = o.x0, x1 = o.x1, top = h - o.openH;
    s.rect(x0 - 5, top - 14, x1 - x0 + 10, 14, { c: M.metal[1], h: 6, g: GLOSS.metal });              // shutter box
    for (let y = top - 12; y < top - 2; y += 3) s.hline(x0 - 3, y, x1 - x0 + 6, M.metal[2]);
    s.rect(x0 - 5, top, 5, o.openH, { c: M.metal[2], h: 8, g: GLOSS.metal }).rect(x1, top, 5, o.openH, { c: M.metal[2], h: 8, g: GLOSS.metal });   // jambs
    s.vline(x0 - 1, top, o.openH, M.metal[0]).vline(x1, top, o.openH, M.metal[0]);
    s.rect(x0, top, x1 - x0, o.openH, { erase: true });
    s.rect(x0 - 6, h - 3, x1 - x0 + 12, 3, { c: M.stone[2], h: 6, g: GLOSS.stone });               // threshold
  }
  edges(s);
  const p = b.done();
  p.gap = 1.2; p.gapAnchor = 4;
  return p;
}

export function buildRoomsScene(engine) {
  const scene = engine.scene;
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const kinds = params.get('kinds') ? params.get('kinds').split(',') : ORDER;
  scene.ambient.sky = [0.045, 0.055, 0.105];
  scene.ambient.ground = [0.018, 0.016, 0.026];
  engine.post.exposure = 0.92;
  const facade = scene.addLayer({ name: 'facade', z: LAYER_Z.facade });
  const kerb = scene.addLayer({ name: 'kerb', z: LAYER_Z.kerb });
  const pF = P(LAYER_Z.facade);
  const PIER = 34;
  let X = 0;
  const slots = [];
  for (const kind of kinds) {
    const k = ROOM_KINDS[kind];
    const roomX0 = X + PIER, roomX1 = roomX0 + k.w;
    const x0 = roomX0 + 4, x1 = roomX1 - 4;
    const openH = k.h > 120 ? 150 : 80;
    const doorW = Math.min(36, x1 - x0 - 8);
    slots.push({ id: kind, kind, x0, x1, openH, doorX: Math.round((x0 + x1 - doorW) / 2), doorW, roomX0, roomX1, roomH: k.h, maxDepth: 260 });
    X = roomX1;
  }
  const W = X + PIER, Hf = 92 + 74 * 2;
  const wall = facadeWall(W, Hf, slots.map((s) => ({ x0: s.x0, x1: s.x1, openH: s.openH })), 9);
  placePiece(facade, wall, 0, 0, { scale: pF });
  const info = { x: {} };
  slots.forEach((slot, i) => {
    const room = makeRoom(slot.kind, slot, 100 + i);
    placeRoom(scene, facade, room);
    info.x[slot.kind] = Math.round((slot.roomX0 + slot.roomX1) / 2);
    if (i === 0) console.log('[rooms] contract sample ' + JSON.stringify({ walk: room.walk, door: room.door, info: room.info, spots: room.spots, levels: room.levels, stairs: room.stairs, lights: room.lights.length }));
  });
  console.log('[rooms] centres ' + JSON.stringify(info.x));
  const ground = makeStreetGround(5, { w: 2048 });
  scene.addGround({ x0: -600, x1: W + 600, z0: -16, z1: LAYER_Z.facade, tex: ground.sidewalk.sprite, tileW: 2048, tileD: 64, gloss: 0.9, puddles: 0.55, seed: 2 });
  scene.addGround({ x0: -600, x1: W + 600, z0: -640, z1: -16, y: -6, tex: ground.road.sprite, tileW: 2048, tileD: 128, gloss: 0.95, puddles: 0.6, seed: 6 });
  scene.addGround({ x0: -90000, x1: 90000, z0: 400, z1: 9000, tex: ground.road.sprite, tileW: 2048, tileD: 128, lit: false, reflective: false, tint: [0.05, 0.05, 0.08] });
  const pK = P(LAYER_Z.kerb);
  for (let x = -2048; x < W + 2048; x += 2048) placePiece(kerb, ground.kerb, x * pK, -6 * pK, { lights: false });
  for (let x = 150; x < W; x += 420) placePiece(kerb, makeProp('lampCobra', 40 + x, { side: 'right', color: 'sodium' }), x * pK, 0, { caster: 0 });
  scene.addLight({ x: W / 2, y: 600, z: -400, color: [0.36, 0.46, 0.9], intensity: 0.4, radius: 9000, size: 30, castShadow: false });
  scene.fog.density = 0.0014;
  return info;
}
