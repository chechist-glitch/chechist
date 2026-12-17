// AZAHAR dev - DESTRUCTION TEST PAGE: a short piece of street with two buildings of the city kit (a brick tenement
// and a tiled one, both with their shopfronts and the rooms behind the glass), a neon sign, a cable span, a food
// stall, butane bottles and a parked car - every one of them destructible (src/destruct/*).
//   mouse left     throw a grenade at the point (it flies from the left of the frame, bounces, explodes)
//   mouse right / shift + left   shoot: chips the wall, shatters glass, pops neon, sparks on metal
//   G              a grenade at the middle of the frame          B   a big blast at the mouse
// Same URL parameters as engine_entry.js (x, y, zoom, t, debug, q, stats ...) plus:
//   demo=grenade    a grenade thrown at the brick wall at t = 0.2 (it explodes at ~1.8 s): frames t=1.4 (before,
//                   in flight), t=1.9 (during), t=7 (after)
//   demo=materials  hits on every material in turn (glass, neon, wood, cloth, metal, tiles, the car, the gas)
//   demo=chain      a grenade next to the butane bottles and the car: chain reaction
//   dstats=1        log the destruction stats (bodies, ms) once per simulated second
// window.__azahar.destruct is the system; window.__azahar.info.spots the named world points of the scene.

import { startDev } from './engine_entry.js';
import { createDestruct, placeDestructible, MATERIALS } from '../destruct/index.js';
import { makeBuilding } from '../art/city/buildings.js';
import { placePiece, LIGHT } from '../art/city/core.js';
import { makeStreetGround, makeGroundTile } from '../art/city/ground.js';
import { makeProp, makeFoodStall, makeGasBottles } from '../art/city/props.js';
import { makeNeonSign } from '../art/city/signs.js';
import { makeCableSpan, makeAwning } from '../art/city/attachments.js';
import { makeCar } from '../art/city/vehicles.js';
import { makeSkyline } from '../art/city/skyline.js';
import { LAYER_Z, P } from '../world/layout.js';

const Z_F = LAYER_Z.facade;

function buildDestructScene(engine) {
  const scene = engine.scene;
  const params = new URLSearchParams(location.search);
  scene.ambient.sky = [0.04, 0.05, 0.095];
  scene.ambient.ground = [0.018, 0.016, 0.026];
  Object.assign(scene.fog, { density: 0.0011 });
  engine.post.exposure = 1.0;
  engine.camera.x = 330;

  const destruct = createDestruct(engine, { seed: 7 });
  const L = (name, z, lit = true) => scene.addLayer({ name, z, lit });
  const far = L('far2', LAYER_Z.far2, false);
  const back = L('back', LAYER_Z.back);
  const facade = L('facade', Z_F);
  const props = L('props', LAYER_Z.props);
  const play = L('play', LAYER_Z.play);
  const kerb = L('kerb', LAYER_Z.kerb);
  const road = L('road', LAYER_Z.road);
  const put = (layer, piece, X, Y = 0, o = {}) => placeDestructible(destruct, layer, piece, X * P(layer.z), Y * P(layer.z), o);

  const sky = makeSkyline(11, { depth: 'far', w: 1024 });
  for (let u = -1024; u < 2000 * P(LAYER_Z.far2); u += sky.w) placePiece(far, sky, u, 0, { lights: false, tint: [0.6, 0.62, 0.75] });

  // ---- the back street seen through the holes: a dark building on the back layer
  const behind = makeBuilding(9100, { style: 'plaster', shops: ['closed', 'closed', 'closed', 'closed', 'closed', 'closed', 'closed', 'closed'], w: 760, floors: 4, lit: 0.25, roof: false, billboard: false });
  placePiece(back, behind, -120 * P(LAYER_Z.back), 0, { tint: [0.34, 0.34, 0.44], lightGain: 0.5 });

  // ---- two facades side by side (brick tenement, tiled block)
  const A = makeBuilding(401, { style: 'tenement', floors: 3, w: 300 });
  const Bd = makeBuilding(418, { style: 'tile', floors: 3, w: 280 });
  const uA = 0, uB = A.w;
  const pa = put(facade, A, uA * 1.1, 0, { caster: -1 });
  const pb = put(facade, Bd, uB * 1.1, 0, { caster: -1 });
  const XA = (uA + A.w / 2) * 1.1, XB = (uB + Bd.w / 2) * 1.1;
  // a neon sign on the brick wall, a striped awning over the tiled shop, a cable span between the two
  put(facade, makeNeonSign(77, { text: 'BAR AZAHAR', color: 'magenta', color2: 'cyan' }), XA + 40, 160, { dz: -14 });
  put(facade, makeAwning(31, { w: 96 }), XB - 20, 88, { dz: -12 });
  put(facade, makeCableSpan(52, { w: 260, drop: 22, n: 2 }), XA, 220, { dz: -16, lights: false });

  // ---- street: sidewalk, road, kerb
  const ground = makeStreetGround(5, { w: 2048 });
  scene.addGround({ x0: -800, x1: 1600, z0: -16, z1: Z_F, tex: ground.sidewalk.sprite, tileW: 2048, tileD: 64, gloss: 0.9, puddles: 0.55, seed: 2 });
  scene.addGround({ x0: -800, x1: 1600, z0: -400, z1: -16, y: -6, tex: ground.road.sprite, tileW: 2048, tileD: 128, gloss: 0.95, puddles: 0.6, seed: 6 });
  const setts = makeGroundTile('setts', 4).sprite;
  scene.addGround({ x0: -800, x1: 1600, z0: Z_F, z1: LAYER_Z.back, tex: setts, tileW: 32, tileD: 32, gloss: 0.85, puddles: 0.5, seed: 9, tint: [0.5, 0.5, 0.6] });
  const pK = P(LAYER_Z.kerb);
  for (let X = -2048; X < 3000; X += 2048) placePiece(kerb, ground.kerb, X * pK, -6 * pK, { lights: false });

  // ---- props, a food stall, gas bottles, a car, lamp posts
  put(kerb, makeProp('lampCobra', 41, { side: 'right', color: 'sodium' }), 120, 0, { caster: 0 });
  put(kerb, makeProp('lampTwin', 42, { color: 'cool' }), 640, 0, { caster: 0 });
  const stall = put(play, makeFoodStall(12, { kind: 'grill' }), XA - 40, 0, { caster: 0, lightGain: 2, radiusGain: 2 });
  const gas = put(props, makeGasBottles(2, { n: 3 }), XB + 90, 0, { lights: false });
  put(props, makeProp('crates', 5), XB + 140, 0, { lights: false });
  put(props, makeProp('plant', 8), XA + 120, 0, { lights: false });
  const car = put(road, makeCar(3, { body: 'saloon', side: 'right', lights: 'parked' }), XB + 40, -6, { caster: 1, lights: (l) => l.type === 'point' });
  scene.addLight({ x: 300, y: 600, z: -400, color: [0.36, 0.46, 0.9], intensity: 0.5, radius: 9000, size: 30, castShadow: false });
  scene.addLight({ x: XB - 60, y: 70, z: 8, color: LIGHT.warm || [1, 0.7, 0.4], intensity: 0.9, radius: 200, size: 6 });

  destruct.prepareAll();

  const spots = {
    brick: [XA - 70, 46, Z_F - 4.4], brickHigh: [XA - 30, 150, Z_F - 4.4], tile: [XB + 60, 130, Z_F - 4.4],
    neon: [XA + 40, 172, Z_F - 18], stall: [XA - 40, 40, -10], gas: [XB + 90, 10, LAYER_Z.props - 6], car: [XB + 40, 24, LAYER_Z.road - 8],
    awning: [XB - 20, 82, Z_F - 16], glassA: null, glassB: null,
  };
  // the shop windows: the glass texels nearest the ground floor of each facade (found from the material maps)
  for (const [key, placed, X0] of [['glassA', pa, uA * 1.1], ['glassB', pb, uB * 1.1]]) {
    const t = placed.targets[placed.targets.length - 1] && placed.targets.find((q) => q.kind === 'building' && q.fw > 200);
    if (!t) continue;
    let best = null;
    for (let ty = t.fh - 80; ty < t.fh - 10; ty += 2) for (let tx = 20; tx < t.fw - 20; tx += 2) {
      if (t.mat[ty * t.fw + tx] === MATERIALS.cristal.id && (!best || Math.abs(tx - t.fw / 2) < Math.abs(best[0] - t.fw / 2))) best = [tx, ty];
    }
    if (best) { const w = t.texelXY(best[0], best[1], { x: 0, y: 0 }); spots[key] = [w.x, w.y, t.zBase - 1]; }
    void X0;
  }

  console.log('[destruct] spots ' + JSON.stringify(Object.fromEntries(Object.entries(spots).map(([k, v]) => [k, v && v.map(Math.round)]))));

  // ---- demos (deterministic, driven by the scene clock so that t= shots replay them)
  const demo = params.get('demo');
  const throwAt = (to, from = [to[0] - 220, 70, -40], T = 0.9, contact = false) => {
    const G = 412;
    destruct.throwGrenade({ x: from[0], y: from[1], z: from[2], vx: (to[0] - from[0]) / T, vy: (to[1] - from[1]) / T + 0.5 * G * T, vz: (to[2] - from[2]) / T, fuse: 1.6, contact });
  };
  const script = [];
  const at = (t, fn) => script.push({ t, fn });
  if (demo === 'grenade') at(0.2, () => throwAt([spots.brick[0], 60, Z_F], undefined, 0.9, true));
  if (demo === 'materials') {
    let t = 0.2;
    const shot = (s, e = 30) => at(t += 0.25, () => destruct.impact({ x: s[0], y: s[1], z: s[2], dir: [0, 0, 1], energy: e }));
    if (spots.glassA) shot(spots.glassA);
    if (spots.glassB) shot(spots.glassB);
    shot(spots.neon, 40);
    at(t += 0.3, () => destruct.explode({ x: spots.stall[0] + 10, y: 30, z: -12, radius: 40, energy: 70 }));
    at(t += 0.3, () => destruct.explode({ x: spots.awning[0], y: spots.awning[1], z: spots.awning[2], radius: 30, energy: 50, quiet: true }));
    for (let i = 0; i < 4; i++) shot([spots.tile[0] + i * 9 - 14, spots.tile[1] + (i % 2) * 6, spots.tile[2]], 60);
    at(t += 0.3, () => destruct.explode({ x: spots.brickHigh[0], y: spots.brickHigh[1], z: spots.brickHigh[2] - 4, radius: 46, energy: 90 }));
  }
  if (demo === 'chain') at(0.2, () => throwAt([spots.gas[0] - 20, 4, LAYER_Z.props - 20], undefined, 0.8));
  const dstats = params.get('dstats') === '1';
  let lastLog = 0;
  scene.onUpdate((time) => {
    while (script.length && script[0].t <= time) script.shift().fn();
    if (dstats && time - lastLog >= 1) {
      lastLog = time;
      const s = destruct.stats;
      console.log(`[destruct] t=${time.toFixed(1)} bodies=${s.bodies} awake=${s.awake} pending=${s.pending} spawned=${s.spawned} uploads=${s.uploads} cpu=${s.cpuMs.toFixed(2)}ms peak=${s.peakMs.toFixed(2)}ms explodeMs=${(s.lastExplodeMs || 0).toFixed(2)} fires=${s.fires} particles=${engine.particles ? engine.particles.count : '?'}`);
    }
  });
  script.sort((a, b) => a.t - b.t);

  // ---- mouse: grenades and shots
  const canvas = engine.canvas;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    const r = canvas.getBoundingClientRect();
    const cx = e.clientX - r.left, cy = e.clientY - r.top;
    const hit = destruct.pick(cx, cy);
    const w = hit || { ...engine.unproject(cx, cy, 0), z: 0 };
    if (e.button === 2 || e.shiftKey) {
      if (hit) destruct.impact({ x: hit.x, y: hit.y, z: hit.z, dir: [0, 0, 1], energy: 32 });
    } else {
      const cam = engine.camera;
      throwAt([w.x, w.y, w.z - 6], [cam.x - 260, 80, -40], Math.min(1.1, Math.max(0.55, Math.abs(w.x - cam.x + 260) / 420)));
    }
  });
  let mouse = null;
  canvas.addEventListener('mousemove', (e) => { const r = canvas.getBoundingClientRect(); mouse = [e.clientX - r.left, e.clientY - r.top]; });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'g' || e.key === 'G') throwAt([engine.camera.x, 50, Z_F - 6]);
    if ((e.key === 'b' || e.key === 'B') && mouse) {
      const hit = destruct.pick(mouse[0], mouse[1]);
      if (hit) destruct.explode({ x: hit.x, y: hit.y, z: hit.z - 6, radius: 90, energy: 160 });
    }
  });
  // camera shake from the destruction events (the gameplay session owns the real camera; this is a test stand-in)
  let shake = 0;
  destruct.on('shake', (e) => { shake = Math.max(shake, e.strength); });
  const cam = engine.camera;
  let base = null;
  scene.onUpdate((time, dt) => {
    if (params.has('t')) return;           // fixed shots stay still
    if (shake > 0.01) {
      if (!base) base = { x: cam.x, y: cam.y };
      cam.x = base.x + (Math.random() - 0.5) * shake * 10; cam.y = base.y + (Math.random() - 0.5) * shake * 8;
      shake *= Math.exp(-dt * 5);
    } else if (base) { cam.x = base.x; cam.y = base.y; base = null; }
  });

  return { destruct, spots, anchors: {}, stall, gas, car };
}

startDev((engine) => {
  const info = buildDestructScene(engine);
  setTimeout(() => { if (window.__azahar) window.__azahar.destruct = info.destruct; }, 0);
  return info;
});
