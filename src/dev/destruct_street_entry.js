// AZAHAR dev - DESTRUCTION ON THE REAL STREET: the night market (src/world/market.js) with every slab within reach
// destructible (src/destruct/street.js): shopfronts and their glass, stalls, lamp posts, props, signs, scooters ...
// plus two cars parked at the edge of the road (added by this page only).
// Same page, keys and URL parameters as engine_entry.js (x, y, zoom, t, cine, ...) plus:
//   mouse left     throw a grenade at the point (from the left of the frame)
//   mouse right / shift + left   shoot (chips, shatters glass, pops neon, sparks on metal)
//   G              a grenade into the shop nearest the middle of the frame       B   a big blast at the mouse
//   demo=shop      a grenade thrown at the window of the shop nearest x at t = 0.3 (it goes off on the glass at ~1.2 s)
//   demo=lamp      a grenade at the foot of the lamp post nearest x (it topples)
//   demo=car       a grenade under the parked car nearest x (cars at x 1240 and 1880: it burns, then blows up)
//   ge, gr         energy and radius of the grenades (default 100 and 64 world px)
//   dstats=1       log the destruction stats once per simulated second
//   prep=1         build the cells of every registered slab at load (and log what it cost)
// window.__azahar.destruct is the system; window.__azahar.info.street the registration ({ targets, kinds }).

import { startDev } from './engine_entry.js';
import { buildMarket } from '../world/market.js';
import { createDestruct, placeDestructible } from '../destruct/index.js';
import { makeSceneDestructible } from '../destruct/street.js';
import { LAYER_Z, P } from '../world/layout.js';
import { makeCar } from '../art/city/vehicles.js';

const G = 412;

startDev((engine) => {
  const params = new URLSearchParams(location.search);
  const info = buildMarket(engine);
  const scene = engine.scene;
  const destruct = createDestruct(engine, { seed: 11, maxBodies: 1200, maxLights: 6 });
  const street = makeSceneDestructible(destruct, engine, { xMin: -700, xMax: 2300 });
  // two cars parked at the edge of the road (this page only: the street itself keeps its road for the traffic)
  const parked = scene.addLayer({ name: 'aparcados', z: -60, lit: true });
  const pk = P(parked.z);
  const cars = [[1240, 3, 'saloon', 'right'], [1880, 8, 'hatch', 'left']].map(([X, seed, body, side]) =>
    placeDestructible(destruct, parked, makeCar(seed, { body, side, lights: 'parked' }), X * pk, -6 * pk, { caster: 1, lights: (l) => l.type === 'point' }));
  for (const c of cars) for (const t of c.targets) street.targets.push(t);
  const count = {};
  for (const k of Object.values(street.kinds)) count[k] = (count[k] || 0) + 1;
  console.log(`[street] ${street.targets.length} slabs on ${street.layers.join(', ')}; kinds ${JSON.stringify(count)}`);
  if (params.get('prep') === '1') {
    const t0 = performance.now();
    let worst = 0, wn = '';
    for (const t of street.targets) { const a = performance.now(); t.prepare(); const ms = performance.now() - a; if (ms > worst) { worst = ms; wn = t.name + ' ' + t.fw + 'x' + t.fh; } }
    console.log(`[street] prepared all in ${(performance.now() - t0).toFixed(0)} ms, worst ${worst.toFixed(1)} ms (${wn})`);
  }

  const gE = Number(params.get('ge')) || 100, gR = Number(params.get('gr')) || 64;
  const throwAt = (to, from, T = 0.9, contact = false) => {
    destruct.throwGrenade({ x: from[0], y: from[1], z: from[2], vx: (to[0] - from[0]) / T, vy: (to[1] - from[1]) / T + 0.5 * G * T, vz: (to[2] - from[2]) / T, fuse: 1.6, contact, energy: gE, radius: gR });
  };
  const shopNear = (x) => info.shops.reduce((b, s) => (!b || Math.abs((s.x0 + s.x1) / 2 - x) < Math.abs((b.x0 + b.x1) / 2 - x) ? s : b), null);
  // a grenade lobbed from the pavement against the shop window: it goes off where it hits the glass
  const intoShop = (s) => { const X = (s.x0 + s.x1) / 2; throwAt([X + 6, 24, LAYER_Z.facade], [X - 150, 40, -30], 0.9, true); };

  const demo = params.get('demo'), x = Number(params.get('x')) || engine.camera.x;
  const script = [];
  if (demo === 'shop') script.push({ t: 0.3, fn: () => intoShop(shopNear(x)) });
  if (demo === 'lamp') {
    const lamps = street.targets.filter((t) => /farola|lamp/.test(t.name) && t.fh > 100);
    const L = lamps.reduce((b, t) => (!b || Math.abs((t.X0 + t.X1) / 2 - x) < Math.abs((b.X0 + b.X1) / 2 - x) ? t : b), null);
    if (L) {
      // at the foot of the pole: the middle of the cells it stands on
      L.prepare();
      let sx = 0, n = 0;
      for (let c = 0; c < L.nc; c++) if (L.cAnchor[c]) { sx += L.cCx[c]; n++; }
      const foot = L.texelXY(n ? sx / n : L.fw / 2, L.fh - 1, { x: 0, y: 0 });
      script.push({ t: 0.3, fn: () => throwAt([foot.x, 0, L.zBase - 6], [foot.x - 140, 50, -40], 0.8, true) });
    }
  }
  if (demo === 'car') {
    const c = cars.reduce((b, q) => (!b || Math.abs(q.targets[0].X0 - x) < Math.abs(b.targets[0].X0 - x) ? q : b), null);
    const t = c.targets[0], X = (t.X0 + t.X1) / 2;
    script.push({ t: 0.3, fn: () => throwAt([X, 4, t.zFront - 4], [X - 160, 50, -100], 0.8, true) });
  }
  const dstats = params.get('dstats') === '1';
  let lastLog = 0;
  scene.onUpdate((time) => {
    while (script.length && script[0].t <= time) script.shift().fn();
    if (dstats && time - lastLog >= 1) {
      lastLog = time;
      const s = destruct.stats;
      console.log(`[street] t=${time.toFixed(1)} bodies=${s.bodies} awake=${s.awake} pending=${s.pending} cpu=${s.cpuMs.toFixed(2)}ms peak=${s.peakMs.toFixed(2)}ms unprepared=${s.unprepared} idle=${(s.idleMs || 0).toFixed(2)}ms`);
    }
  });

  const canvas = engine.canvas;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    const r = canvas.getBoundingClientRect(), cx = e.clientX - r.left, cy = e.clientY - r.top;
    const hit = destruct.pick(cx, cy);
    const w = hit || { ...engine.unproject(cx, cy, 0), z: 0 };
    if (e.button === 2 || e.shiftKey) { if (hit) destruct.impact({ x: hit.x, y: hit.y, z: hit.z, dir: [0, 0, 1], energy: 32 }); return; }
    const cam = engine.camera;
    throwAt([w.x, w.y, w.z - 6], [cam.x - 260, 80, -40], Math.min(1.1, Math.max(0.55, Math.abs(w.x - cam.x + 260) / 420)));
  });
  let mouse = null;
  canvas.addEventListener('mousemove', (e) => { const r = canvas.getBoundingClientRect(); mouse = [e.clientX - r.left, e.clientY - r.top]; });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'g' || e.key === 'G') intoShop(shopNear(engine.camera.x));
    if ((e.key === 'b' || e.key === 'B') && mouse) { const hit = destruct.pick(mouse[0], mouse[1]); if (hit) destruct.explode({ x: hit.x, y: hit.y, z: hit.z - 6, radius: 90, energy: 160 }); }
  });
  // camera shake (a stand-in: the game's director owns the real camera)
  let shake = 0, base = null;
  const cam = engine.camera;
  destruct.on('shake', (e) => { shake = Math.max(shake, Math.min(1, e.strength)); });
  scene.onUpdate((time, dt) => {
    if (params.has('t')) return;
    if (shake > 0.01) {
      if (!base) base = { x: cam.x, y: cam.y };
      cam.x = base.x + (Math.random() - 0.5) * shake * 8; cam.y = base.y + (Math.random() - 0.5) * shake * 6;
      shake *= Math.exp(-dt * 5);
    } else if (base) { cam.x = base.x; cam.y = base.y; base = null; }
  });
  setTimeout(() => { if (window.__azahar) window.__azahar.destruct = destruct; }, 0);
  return { ...info, destruct, street };
});
