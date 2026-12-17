// AZAHAR dev - BUILDINGS SCENE: the 12 approved buildings of the city kit (two seeds per style, the same ones as the
// sheet sheetBuildingsNight of city_sheets.js) in one row on the 'facade' layer, with the street in front of them
// (wet sidewalk and road, kerb, lamp posts), a skyline behind and the atmosphere. It is the bench to judge the
// buildings AS VOLUMES OF FLAT LAYERS in the engine: front view, the low cine camera and debug=lonchas.
//
// Everything stands where src/world/layout.js puts it: facades at z = 38.4 (world X = 1.1 u), lamp posts on the kerb
// layer (z = -16), sidewalk z -16 .. 38.4, road 6 px lower. The buildings are placed with placePiece, exactly as the
// content modules place them, so what is seen here is what the street gets.

import { makeBuilding, BUILDING_STYLES } from '../art/city/buildings.js';
import { placePiece } from '../art/city/core.js';
import { makeStreetGround } from '../art/city/ground.js';
import { makeLampPost } from '../art/city/props.js';
import { makeSkyline } from '../art/city/skyline.js';
import { LAYER_Z, P } from '../world/layout.js';

/** The 12 buildings: [style, seed] in the order of the sheet. */
export const SCENE_BUILDINGS = BUILDING_STYLES.flatMap((style, i) => [1, 2].map((k) => [style, 300 + i * 17 + k * 101]));

/**
 * Build the scene. Returns the dev-page info: anchors (one per building, the centre of its first floor) and
 * info.x[name] = world X of the middle of each building, for the camera of the shots.
 * @param {Object} engine
 */
export function buildBuildingsScene(engine) {
  const scene = engine.scene;
  scene.ambient.sky = [0.07, 0.085, 0.15];
  scene.ambient.ground = [0.035, 0.032, 0.045];
  engine.camera.x = 400;

  const far = scene.addLayer({ name: 'far2', z: LAYER_Z.far2, lit: false });
  const mid = scene.addLayer({ name: 'mid3', z: LAYER_Z.mid3, lit: false });
  const facade = scene.addLayer({ name: 'facade', z: LAYER_Z.facade });
  const kerb = scene.addLayer({ name: 'kerb', z: LAYER_Z.kerb });

  // ---- skyline (pre-lit, tiles), two depths
  const pF = P(LAYER_Z.far2), pM = P(LAYER_Z.mid3);
  const sky = makeSkyline(11, { depth: 'far', w: 1024 });
  for (let u = -1024; u < 9000 * pF; u += sky.w) placePiece(far, sky, u, 0, { lights: false });
  const blocks = makeSkyline(23, { depth: 'mid', w: 1024 });
  for (let u = -1024; u < 9000 * pM; u += blocks.w) placePiece(mid, blocks, u, 0, { lights: false });

  // ---- the row of buildings
  const info = { x: {}, anchors: {}, names: [] };
  let u = 0;
  for (const [style, seed] of SCENE_BUILDINGS) {
    const b = makeBuilding(seed, { style });
    const name = `${style}-${seed}`;
    placePiece(facade, b, u, 0, { caster: -1 });
    info.x[name] = (u + b.w / 2) * 1.1;
    info.anchors[name] = [(u + b.w / 2) * 1.1, 130, LAYER_Z.facade];
    info.names.push(name);
    u += b.w;
  }
  const X1 = u * 1.1;
  info.width = X1;

  // ---- the street: sidewalk + road + kerb face, 2048-texel strips repeated along the row
  const ground = makeStreetGround(5, { w: 2048 });
  scene.addGround({ x0: -600, x1: X1 + 600, z0: -16, z1: 38.4, tex: ground.sidewalk.sprite, tileW: 2048, tileD: 64, gloss: 0.9, puddles: 0.55, seed: 2 });
  scene.addGround({ x0: -600, x1: X1 + 600, z0: -640, z1: -16, y: -6, tex: ground.road.sprite, tileW: 2048, tileD: 128, gloss: 0.95, puddles: 0.6, seed: 6 });
  const pK = P(LAYER_Z.kerb);
  for (let X = -2048; X < X1 + 2048; X += 2048) placePiece(kerb, ground.kerb, X * pK, -6 * pK, { lights: false });
  // dark floor of the city behind the street (under the skyline layers)
  scene.addGround({ x0: -90000, x1: 90000, z0: 38.4, z1: 9000, tex: ground.road.sprite, tileW: 2048, tileD: 128, lit: false, reflective: false, tint: [0.12, 0.12, 0.17] });

  // ---- lamp posts every ~430 world px, alternating designs
  let k = 0;
  for (let X = 240; X < X1; X += 430, k++) {
    placePiece(kerb, makeLampPost(40 + k, { style: k % 3 === 2 ? 'twin' : 'cobra', side: 'right' }), X * pK, 0, { caster: 0 });
  }
  // a cool fill from high up the street (moonlight on the wet stone)
  scene.addLight({ x: 0, y: 260, z: -260, color: [0.42, 0.55, 1.0], intensity: 0.5, radius: 9000, size: 30, castShadow: false });

  scene.fog.density = 0.0011;
  return info;
}
