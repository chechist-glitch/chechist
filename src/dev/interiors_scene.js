// AZAHAR dev - INTERIORS SCENE: shopfronts with their multiplane interiors (src/art/city/interiors.js) in two
// buildings of the kit, on the facade layer with the wet street in front. The bench to judge the interiors in the
// engine: front view, the low cine camera and debug=lonchas.
// URL: kinds=bar,noodle,... picks the shop types (left to right, two per building); gap=0 packs the volumes.

import { makeBuilding } from '../art/city/buildings.js';
import { placePiece, LIGHT } from '../art/city/core.js';
import { makeStreetGround } from '../art/city/ground.js';
import { makeProp } from '../art/city/props.js';
import { LAYER_Z, P } from '../world/layout.js';

export function buildInteriorsScene(engine) {
  const scene = engine.scene;
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const kinds = (params.get('kinds') || 'bar,noodle,noodle,bar').split(',');
  const gap = params.has('gap') ? Number(params.get('gap')) : 1;
  scene.ambient.sky = [0.045, 0.055, 0.105];
  scene.ambient.ground = [0.018, 0.016, 0.026];
  engine.post.exposure = 0.92;
  engine.camera.x = 300;
  const facade = scene.addLayer({ name: 'facade', z: LAYER_Z.facade });
  const kerb = scene.addLayer({ name: 'kerb', z: LAYER_Z.kerb });
  const styles = ['plaster', 'tenement', 'tile', 'workshop'];
  let u = 0;
  const info = { x: [] };
  for (let i = 0; i < kinds.length; i += 2) {
    const shops = kinds.slice(i, i + 2);
    const b = makeBuilding(700 + i, { style: styles[(i >> 1) % styles.length], w: 300, floors: 2, shops, roof: false, billboard: false, scaffold: false, gap });
    placePiece(facade, b, u, 0, { caster: -1 });
    info.x.push(Math.round((u + b.w / 2) * 1.1));
    u += b.w;
  }
  const X1 = u * 1.1;
  console.log('[interiors] centres ' + JSON.stringify(info.x));
  const ground = makeStreetGround(5, { w: 2048 });
  scene.addGround({ x0: -600, x1: X1 + 600, z0: -16, z1: LAYER_Z.facade, tex: ground.sidewalk.sprite, tileW: 2048, tileD: 64, gloss: 0.9, puddles: 0.55, seed: 2 });
  scene.addGround({ x0: -600, x1: X1 + 600, z0: -640, z1: -16, y: -6, tex: ground.road.sprite, tileW: 2048, tileD: 128, gloss: 0.95, puddles: 0.6, seed: 6 });
  scene.addGround({ x0: -90000, x1: 90000, z0: LAYER_Z.facade, z1: 9000, tex: ground.road.sprite, tileW: 2048, tileD: 128, lit: false, reflective: false, tint: [0.06, 0.06, 0.09] });
  const pK = P(LAYER_Z.kerb);
  placePiece(kerb, ground.kerb, -200 * pK, -6 * pK, { lights: false });
  for (let X = 150; X < X1; X += 330) placePiece(kerb, makeProp('lampCobra', 40 + X, { side: 'right', color: 'sodium' }), X * pK, 0, { caster: 0 });
  scene.addLight({ x: X1 / 2, y: 600, z: -400, color: [0.36, 0.46, 0.9], intensity: 0.55, radius: 9000, size: 30, castShadow: false });
  scene.fog.density = 0.0014;
  return info;
}
