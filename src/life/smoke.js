// AZAHAR life - smoke and steam of the street: plumes (engine scene.addPlume, atmos.js) instead of the plain
// particle puffs. Cooking steam from the noodle stalls, grill smoke, the alley vent, manholes and kerb grates,
// vents and chimneys the kit marks on the facades, and a few sparks over the grills (particles, additive).
//
//   installSmoke(engine, info, opts) -> { plumes, set(on), stats() }
//
// The market (src/world/market.js) adds one soft particle emitter per 'steam' / 'smoke' fx point; they are taken
// over here (disabled, their plume added at the same spot). Deterministic: no Math.random.

import { LAYER_Z } from '../world/layout.js';

const STEAM = { kind: 'steam', color: [0.82, 0.86, 0.92], rise: 17, density: 0.55, spread: 3.4, sheets: 2, depth: 10 };
const SMOKE = { kind: 'smoke', color: [0.58, 0.57, 0.58], rise: 21, density: 0.5, spread: 3.8, sheets: 2, depth: 10 };

/**
 * @param {Object} engine
 * @param {Object} info   returned by buildMarket (anchors, bounds)
 * @param {Object} [opts] { wind: number }
 */
export function installSmoke(engine, info, opts = {}) {
  const scene = engine.scene;
  const wind = opts.wind === undefined ? (scene.rain.wind || 0.1) : opts.wind;
  const plumes = [];
  const taken = [];
  // the look the owner asked for: denser, more diffuse, fading out long and soft, alive
  const LOOK = { plumeDiffuse: 0.6, plumeOpacity: 1.2, plumePuff: 0.7, plumeShafts: 0.3, plumeGlow: 0.45 };
  const FIRST = { plumeDiffuse: 0, plumeOpacity: 0, plumePuff: 0, plumeShafts: engine.post.plumeShafts, plumeGlow: engine.post.plumeGlow };
  Object.assign(engine.post, LOOK);
  const add = (o) => { const p = scene.addPlume({ wind, ...o, h: (o.h || 120) * 1.35, spread: (o.spread || 3.2) * 1.7, wind: (o.wind === undefined ? wind : o.wind) * 1.3 }); plumes.push(p); return p; };

  // the market's soft puff emitters -> plumes
  let k = 0;
  for (const e of scene.emitters) {
    if (e.shape !== 'soft' || !e.enabled) continue;
    const smoke = e.color[0] < 0.7;
    const big = e.size[1] >= 28;
    e.enabled = false;
    taken.push(e);
    // cooking is the show of the market: tall, thick, rolling plumes over the stalls (a second, wider and slower
    // plume around the first gives them body)
    add({ ...(smoke ? SMOKE : STEAM), x: e.x, y: e.y, z: e.z,
      w: big ? 20 : (smoke ? 18 : 15), h: big ? 260 : (smoke ? 250 : 210), rise: (smoke ? 22 : 16) + (k % 3) * 2,
      density: big ? 0.6 : (smoke ? 0.8 : 0.85), sheets: 2 });
    if (!big) add({ ...(smoke ? SMOKE : STEAM), x: e.x + (k % 2 ? 6 : -6), y: e.y + 10, z: e.z + 4, w: smoke ? 30 : 26, h: smoke ? 320 : 260,
      rise: smoke ? 15 : 11, density: smoke ? 0.45 : 0.5, spread: 4.6, sheets: 1 });
    // sparks and embers over a grill
    if (smoke) {
      scene.addEmitter({ x: e.x, y: e.y + 2, z: e.z - 1, rate: 7, life: [0.5, 1.3], vel: [0, 34], spread: 0.6, gravity: -6, drag: 0.8,
        size: [1, 1], color: [1.0, 0.45, 0.12], alpha: [1.6, 0], blend: 'add', shape: 'pixel', turbulence: 30, area: [12, 2] });
    }
    k++;
  }
  if (taken.length && engine.particles) engine.particles.clear();

  // street furniture: manholes between the two lanes of the road (the traffic drives through their steam), a kerb
  // grate, the alley vent base
  const zRoad = ((info && info.lanes && info.lanes.road.z) || -72) - 16, zSide = -24;
  [[355, zRoad, 1.0], [1010, zRoad + 4, 0.8], [1540, zRoad - 4, 0.9]].forEach(([x, z, s]) =>
    add({ ...STEAM, x, y: 0, z, w: 22 * s, h: 150 * s, rise: 12, density: 0.55, spread: 2.6, sheets: 3, depth: 14 }));
  add({ ...STEAM, x: 790, y: 0, z: zSide, w: 12, h: 90, rise: 10, density: 0.35, spread: 3 });
  // the shops that cook (info.shops of the street) breathe steam out of their door and up the facade from their
  // extractor: the noodle bar a lot, the bar and the food kiosk a little
  const FAC = LAYER_Z.facade;
  for (const sh of (info && info.shops) || []) {
    const k = sh.kind === 'fideos' ? 1 : sh.kind === 'bar' || sh.kind === 'kiosco' ? 0.55 : 0;
    if (!k) continue;
    const door = sh.doorX + (sh.doorW || 36) / 2, top = Math.min(sh.openH || 80, 88);
    add({ ...STEAM, x: door, y: top * 0.55, z: FAC - 12, w: 16 * k, h: 190 * k, rise: 13, density: 0.6 * k + 0.1, spread: 3.6, wind: wind + 0.05, sheets: 2 });
    add({ ...STEAM, x: sh.x1 - 12, y: top + 10, z: FAC - 4, w: 10 * k, h: 260 * k, rise: 24, density: 0.5, spread: 4.0, wind: wind + 0.3, sheets: 1 });
  }
  if (info && info.anchors && info.anchors.alley) {
    const [ax] = info.anchors.alley;
    add({ ...STEAM, x: ax - 10, y: 0, z: 210, w: 30, h: 320, rise: 14, density: 0.6, spread: 2.4, sheets: 3, depth: 30 });
  }

  function set(on) {
    Object.assign(engine.post, on ? LOOK : FIRST);
    for (const p of plumes) p.enabled = on;
    for (const e of taken) e.enabled = !on;
  }
  return { plumes, set, stats: () => ({ plumes: plumes.length }) };
}
