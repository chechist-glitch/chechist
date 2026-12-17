// AZAHAR dev - BUILDINGS SCENE: the 12 approved buildings of the city kit (two seeds per style, the same ones as the
// sheet sheetBuildingsNight of city_sheets.js) along one street, plus a corporate block, with everything a real
// street has around them: some facades a little set back or brought forward (with the return wall of the step and
// the floor of the forecourt), dead-end alleys with an end wall and light shafts coming out sideways, the wet
// sidewalk and road, the kerb, lamp posts and a crowd of things on the pavement, a skyline behind and the
// atmosphere. It is the bench to judge the buildings AS VOLUMES OF FLAT LAYERS in the engine: front view, the low
// cine camera and debug=lonchas.
//
// Everything stands where src/world/layout.js puts it: facades at z = 38.4 (world X = 1.1 u), end walls of the
// alleys on the back layer (z = 96), props at z = 16, lamp posts on the kerb layer (z = -16), sidewalk z -16 .. 38.4,
// road 6 px lower. The buildings are placed with placePiece, exactly as the content modules place them.
// URL: gap=0 draws every building with the packed volumes of the first kit (makeBuilding o.gap = 0), to compare.

import { makeBuilding, BUILDING_STYLES } from '../art/city/buildings.js';
import { placePiece, Rng, LIGHT } from '../art/city/core.js';
import { makeStreetGround, makeGroundTile } from '../art/city/ground.js';
import { makeProp } from '../art/city/props.js';
import { makeCanopy, makeCableSpan, makeLaundryLine } from '../art/city/attachments.js';
import { makeNeonSign, makeBladeSign } from '../art/city/signs.js';
import { makeSkyline, makeTower } from '../art/city/skyline.js';
import { LAYER_Z, P } from '../world/layout.js';

const Z_F = LAYER_Z.facade, Z_B = LAYER_Z.back;

/** The 12 buildings: [style, seed] in the order of the sheet. */
export const SCENE_BUILDINGS = BUILDING_STYLES.flatMap((style, i) => [1, 2].map((k) => [style, 300 + i * 17 + k * 101]));

/**
 * The street, left to right. b = index into SCENE_BUILDINGS; floors (ground floor included); dz = set back (+) or
 * brought forward (-) from the building line, world px; alley = a gap of that many facade px; corp = the corporate block.
 */
const STREET = [
  { b: 0, floors: 5, dz: 0 }, { b: 6, floors: 4, dz: 10 }, { b: 1, floors: 4, dz: 0 },
  { alley: 84 },
  { b: 7, floors: 3, dz: 16 }, { b: 2, floors: 2, dz: 4 }, { b: 3, floors: 5, dz: -4 },
  { corp: true, dz: -8 },
  { b: 4, floors: 4, dz: -4 }, { b: 9, floors: 4, dz: 6 },
  { alley: 96 },
  { b: 10, floors: 5, dz: 0 }, { b: 5, floors: 3, dz: 12 }, { b: 8, floors: 6, dz: 0 },
  { alley: 72 },
  { b: 11, floors: 4, dz: 2 },
];

const PROP_MIX = ['bin', 'bin', 'bollard', 'bollard', 'bollard', 'plant', 'plant', 'crates', 'crates', 'rubbish', 'bench', 'vending', 'hydrant',
  'menu', 'stools', 'table', 'gasBottles', 'pallet', 'kiosk', 'debris'];

/**
 * Build the scene. Returns the dev-page info: anchors (one per building), x[name] = world X of the middle of each
 * building, for the camera of the shots.
 * @param {Object} engine
 */
export function buildBuildingsScene(engine) {
  const scene = engine.scene;
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const gapK = params.has('gap') ? Number(params.get('gap')) : 1;
  const rnd = new Rng(77);
  // a dark night: low ambient, the light comes from the signs, the windows and the lamps
  scene.ambient.sky = [0.045, 0.055, 0.105];
  scene.ambient.ground = [0.018, 0.016, 0.026];
  engine.post.exposure = 0.92;
  engine.camera.x = 400;

  const far = scene.addLayer({ name: 'far2', z: LAYER_Z.far2, lit: false });
  const mid = scene.addLayer({ name: 'mid3', z: LAYER_Z.mid3, lit: false });
  const near = scene.addLayer({ name: 'mid1', z: LAYER_Z.mid1, lit: false });
  const back = scene.addLayer({ name: 'back', z: Z_B });
  const facade = scene.addLayer({ name: 'facade', z: Z_F });
  const props = scene.addLayer({ name: 'props', z: LAYER_Z.props });
  const kerb = scene.addLayer({ name: 'kerb', z: LAYER_Z.kerb });

  // ---- skyline (pre-lit, tiles), two depths, darkened
  const pF = P(LAYER_Z.far2), pM = P(LAYER_Z.mid3), pN = P(LAYER_Z.mid1);
  const sky = makeSkyline(11, { depth: 'far', w: 1024 });
  for (let u = -1024; u < 9000 * pF; u += sky.w) placePiece(far, sky, u, 0, { lights: false, tint: [0.6, 0.62, 0.75] });
  const blocks = makeSkyline(23, { depth: 'mid', w: 1024 });
  for (let u = -1024; u < 9000 * pM; u += blocks.w) placePiece(mid, blocks, u, 0, { lights: false, tint: [0.65, 0.66, 0.78] });

  const concrete = makeGroundTile('concrete', 3).sprite;
  const setts = makeGroundTile('setts', 4).sprite;
  const info = { x: {}, anchors: {}, names: [] };
  const alleys = [];
  const usedText = new Set();
  let u = 0, prev = null;
  for (const e of STREET) {
    if (e.alley) {
      // dead-end alley: floor, the two side walls, an end wall on the back layer, a lamp and a light shaft coming out
      const x0 = u * 1.1, x1 = (u + e.alley) * 1.1;
      scene.addGround({ x0, x1, z0: Z_F, z1: Z_B, tex: setts, tileW: 32, tileD: 32, gloss: 0.85, puddles: 0.7, seed: 9 + u });
      scene.addWall({ x: x0, z0: Z_F, z1: Z_B, y0: 0, y1: 460, tex: concrete, tileW: 64, tileH: 64, facing: 1, gloss: 0.4, tint: [0.45, 0.45, 0.55] });
      scene.addWall({ x: x1, z0: Z_F, z1: Z_B, y0: 0, y1: 460, tex: concrete, tileW: 64, tileH: 64, facing: -1, gloss: 0.4, tint: [0.45, 0.45, 0.55] });
      const endWall = makeBuilding(9000 + u, { style: rnd.pick(['tenement', 'plaster']), shops: ['closed'], w: Math.round(e.alley * 1.1 * P(Z_B)) + 80, floors: 5, lit: 0.12, roof: false, billboard: false, gap: gapK });
      placePiece(back, endWall, (x0 + x1) / 2 * P(Z_B) - endWall.w / 2, 0, { tint: [0.32, 0.32, 0.42], lightGain: 0.5 });
      // cables and a hanging lamp across the mouth of the alley, laundry further in
      const span = makeCableSpan(500 + u, { w: e.alley + 16, drop: 18, lamp: true, festoon: alleys.length === 1 ? 'mixed' : false });
      placePiece(facade, span, u - 8, rnd.int(150, 200), { dz: -14 });
      placePiece(back, makeLaundryLine(600 + u, { w: Math.round(e.alley * 1.1 * P(Z_B)) + 10, drop: 6 }), x0 * P(Z_B) - 5, 150, { dz: -24 });
      const cx = (x0 + x1) / 2;
      const side = alleys.length % 2 ? 1 : -1;
      // a work light high on the side wall, aimed across the alley and out into the street: the shaft shows in the haze
      scene.addLight({ type: 'spot', x: cx - side * (x1 - x0) * 0.42, y: 150, z: Z_B - 20, dirX: side * 0.55, dirY: -0.5, dirZ: -0.65, angle: 0.5,
        color: alleys.length % 2 ? LIGHT.cool : LIGHT.sodium, intensity: 2.2, radius: 340, size: 4, volumetric: 1.4, castShadow: true });
      scene.addLight({ x: cx, y: 40, z: Z_B - 10, color: LIGHT.magenta, intensity: 0.6, radius: 90, size: 6 });
      alleys.push([x0, x1]);
      u += e.alley;
      prev = null;
      continue;
    }
    let b, name;
    if (e.corp) {
      b = makeBuilding(4242, { style: 'glass', w: 460, floors: 6, lit: 0.6, billboard: false, gap: gapK, usedText, name: 'corporacion' });
      name = 'corporacion';
    } else {
      const [style, seed] = SCENE_BUILDINGS[e.b];
      b = makeBuilding(seed, { style, floors: e.floors, gap: gapK, usedText });
      name = `${style}-${seed}`;
    }
    const dz = e.dz || 0;
    placePiece(facade, b, u, 0, { caster: -1, dz });
    const X0 = u * 1.1, X1 = (u + b.w) * 1.1;
    // a facade set back: the floor of its forecourt; at every step, the return wall of the building that stands forward
    if (dz > 0) scene.addGround({ x0: X0, x1: X1, z0: Z_F, z1: Z_F + dz, tex: concrete, tileW: 64, tileD: 64, gloss: 0.8, puddles: 0.6, seed: 3 + u });
    if (prev && prev.dz !== dz) {
      const fwd = Math.min(prev.dz, dz), aft = Math.max(prev.dz, dz);
      const h = (dz < prev.dz ? prev.h : b.h) * 1.1;
      scene.addWall({ x: X0, z0: Z_F + fwd, z1: Z_F + aft, y0: 0, y1: h, tex: concrete, tileW: 64, tileH: 64, facing: dz > prev.dz ? -1 : 1, gloss: 0.35, tint: [0.5, 0.5, 0.6] });
    }
    if (e.corp) corporate(scene, facade, near, b, u, dz, pN);
    info.x[name] = (u + b.w / 2) * 1.1;
    info.anchors[name] = [(u + b.w / 2) * 1.1, 130, Z_F + dz];
    info.names.push(name);
    prev = { dz, h: b.h };
    u += b.w;
  }
  const X1 = u * 1.1;
  info.width = X1;
  console.log('[buildings] width ' + Math.round(X1) + ' x ' + JSON.stringify(Object.fromEntries(Object.entries(info.x).map(([k, v]) => [k, Math.round(v)]))));
  const inAlley = (X, m = 10) => alleys.some(([a, c]) => X > a - m && X < c + m);

  // ---- the street: sidewalk + road + kerb face, 2048-texel strips repeated along the row
  const ground = makeStreetGround(5, { w: 2048 });
  scene.addGround({ x0: -600, x1: X1 + 600, z0: -16, z1: Z_F, tex: ground.sidewalk.sprite, tileW: 2048, tileD: 64, gloss: 0.9, puddles: 0.55, seed: 2 });
  scene.addGround({ x0: -600, x1: X1 + 600, z0: -640, z1: -16, y: -6, tex: ground.road.sprite, tileW: 2048, tileD: 128, gloss: 0.95, puddles: 0.6, seed: 6 });
  const pK = P(LAYER_Z.kerb), pP = P(LAYER_Z.props);
  for (let X = -2048; X < X1 + 2048; X += 2048) placePiece(kerb, ground.kerb, X * pK, -6 * pK, { lights: false });
  scene.addGround({ x0: -90000, x1: 90000, z0: Z_B, z1: 9000, tex: ground.road.sprite, tileW: 2048, tileD: 128, lit: false, reflective: false, tint: [0.06, 0.06, 0.09] });

  // ---- lamp posts every ~300 world px, mixed designs and colours
  let k = 0;
  for (let X = 200; X < X1; X += rnd.int(260, 340), k++) {
    const twin = rnd.chance(0.35);
    placePiece(kerb, makeProp(twin ? 'lampTwin' : 'lampCobra', 40 + k, { side: 'right', color: rnd.pick(['sodium', 'sodium', 'cool', 'warm']) }), X * pK, 0, { caster: 0 });
  }
  // ---- the pavement: bins, bollards, plants, crates, benches, machines ... in clusters, never in an alley mouth
  for (let X = 60; X < X1 - 40;) {
    if (inAlley(X, 30)) { X += 40; continue; }
    const n = rnd.int(1, 3);
    for (let i = 0; i < n; i++) {
      const kind = rnd.pick(PROP_MIX);
      let p;
      try { p = makeProp(kind, rnd.int(1, 99999), {}); } catch (err) { continue; }
      const onKerb = kind === 'bollard' || kind === 'hydrant';
      placePiece(onKerb ? kerb : props, p, (X + i * 22) * (onKerb ? pK : pP), 0, { caster: onKerb ? -1 : 0 });
    }
    X += rnd.int(70, 150);
  }
  // a cool fill from high up the street (moonlight on the wet stone)
  scene.addLight({ x: X1 / 2, y: 600, z: -400, color: [0.36, 0.46, 0.9], intensity: 0.55, radius: 9000, size: 30, castShadow: false });
  scene.fog.density = 0.0014;
  return info;
}

/**
 * The corporate block: a curtain-wall slab brought forward, a grand entrance canopy with its name, vertical neon
 * blades on both corners, a sign on top, a tower that carries the building up out of the frame (pre-lit, right
 * behind it) and the uplights of the entrance.
 */
function corporate(scene, facade, near, b, u, dz, pN) {
  const cx = u + b.w / 2;
  const tower = makeTower(808, { depth: 'near', kind: 'slab', w: Math.round(b.w * 0.7 * 1.1 * pN), h: 360 });
  placePiece(near, tower, cx * 1.1 * pN, b.h * 1.1 * pN - 30, { lights: false, tint: [0.7, 0.72, 0.85] });
  const can = makeCanopy(4243, { w: 150, color: 'white', text: 'GRUPO ÁGATA', R: ['#1b1d26', '#262a36', '#343a4a', '#48506a', '#6a7594'] });
  placePiece(facade, can, cx - 75, 92 - 4, { dz: dz - 10 });
  for (const [side, x] of [['left', u + 3], ['right', u + b.w - 3]]) {
    placePiece(facade, makeBladeSign(4250 + x, { text: 'ÁGATA', side }), x, 250, { dz: dz - 16 });
  }
  placePiece(facade, makeNeonSign(4260, { text: 'GRUPO ÁGATA', font: 'display', color: 'cyan', color2: 'white', icon: null }), cx, 124, { dz: dz - 18 });
  placePiece(facade, makeNeonSign(4261, { text: 'ÁGATA SISTEMAS', color: 'cyan' }), cx, b.h - 8, { dz: dz - 12 });
  // two uplights at the foot of the entrance
  for (const s of [-1, 1]) {
    scene.addLight({ type: 'spot', x: (cx + s * 70) * 1.1, y: 4, z: Z_F + dz - 14, dirX: -s * 0.05, dirY: 1, dirZ: 0.3, angle: 0.32,
      color: LIGHT.white, intensity: 2.0, radius: 300, size: 3, volumetric: 1.1, castShadow: false });
  }
}
