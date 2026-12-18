// AZAHAR life - smoke and steam of the street: plumes (engine scene.addPlume, atmos.js) instead of the plain
// particle puffs. Cooking steam from the noodle stalls, grill smoke, the alley vent, manholes and kerb grates,
// vents and chimneys the kit marks on the facades, and a few sparks over the grills (particles, additive).
//
//   installSmoke(engine, info, opts, systems) -> { plumes, set(on), stats() }
//
// WIND: every plume leans with one shared wind, read every frame from the weather (weather.js: engine.weather /
// scene.weather.wind of the Clima session; else scene.wind, else scene.rain.wind), plus slow gusts. DISTURBANCE: the camera (the player), the traffic and the walkers push the plumes they pass: the column
// is dragged along in their direction and slowly settles back (an impulse that decays).
//
// The market (src/world/market.js) adds one soft particle emitter per 'steam' / 'smoke' fx point; they are taken
// over here (disabled, their plume added at the same spot). Deterministic: no Math.random.

import { LAYER_Z } from '../world/layout.js';
import { readWeather } from './weather.js';

const STEAM = { kind: 'steam', color: [0.82, 0.86, 0.92], rise: 17, density: 0.55, spread: 3.4, sheets: 2, depth: 10 };
const SMOKE = { kind: 'smoke', color: [0.58, 0.57, 0.58], rise: 21, density: 0.5, spread: 3.8, sheets: 2, depth: 10 };

/**
 * @param {Object} engine
 * @param {Object} info   returned by buildMarket (anchors, bounds)
 * @param {Object} [opts] { wind: number }
 */
export function installSmoke(engine, info, opts = {}, systems = {}) {
  const scene = engine.scene;
  const wind = opts.wind === undefined ? (scene.rain.wind || 0.1) : opts.wind;
  const plumes = [];
  const taken = [];
  // the look the owner asked for: denser, more diffuse, fading out long and soft, alive
  // (look 3 on top: rolling billows, swirl, dark cores with bright edges, denser)
  const LOOK = { plumeDiffuse: 0.55, plumeOpacity: 1.5, plumePuff: 0.8, plumeShafts: 0.3, plumeGlow: 0.5, plumeBillow: 0.85, plumeSwirl: 0.8, plumeContrast: 0.3 };
  const FIRST = { plumeDiffuse: 0, plumeOpacity: 0, plumePuff: 0, plumeShafts: engine.post.plumeShafts, plumeGlow: engine.post.plumeGlow, plumeBillow: 0, plumeSwirl: 0, plumeContrast: 0 };
  Object.assign(engine.post, LOOK);
  // o.lean = how much this plume follows the shared wind (light steam a lot, a hot chimney less); the plume's own
  // wind (o.wind, relative to the shared one) is its own slant
  const add = (o) => {
    const p = scene.addPlume({ ...o, h: (o.h || 120) * 1.35, spread: (o.spread || 3.2) * 1.7, wind: 0 });
    p._own = (o.wind === undefined ? 0 : o.wind - wind) * 1.3; p._lean = o.lean === undefined ? 1.3 : o.lean; p._imp = 0; p._w = 0;
    plumes.push(p);
    return p;
  };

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
    if (e.y > 70) {
      // vents and chimneys up the facades: a thin wisp each, so that many of them do not veil the whole street
      add({ ...(smoke ? SMOKE : STEAM), x: e.x, y: e.y, z: e.z, w: 9, h: 120, rise: 18, density: 0.4, sheets: 1, alpha: 0.5 });
      k++;
      continue;
    }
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

  // street furniture: manholes between the two lanes of the road (the steam of a 90s film: it pours out thick, rolls
  // and lies down with the wind, the traffic drives through it, and a creeping sheet of it crawls over the wet
  // asphalt), a kerb grate, the alley vent base
  const zRoad = ((info && info.lanes && info.lanes.road.z) || -72) - 16, zSide = -24;
  const yRoad = (info && info.lanes && info.lanes.road.y !== undefined) ? info.lanes.road.y : -6;
  [[355, zRoad, 1.0], [1010, zRoad + 4, 0.8], [1540, zRoad - 4, 0.9], [640, zRoad - 2, 0.85]].forEach(([x, z, s]) => {
    add({ ...STEAM, x, y: yRoad, z, w: 22 * s, h: 120 * s, rise: 15, density: 0.55, spread: 2.6, sheets: 2, depth: 14, lean: 1.8, color: [0.9, 0.93, 0.98], alpha: 0.75 });
    add({ ...STEAM, x, y: yRoad - 1, z: z - 3, w: 50 * s, h: 26 * s, rise: 5, density: 0.4, spread: 3.0, sheets: 1, lean: 4.5, color: [0.85, 0.9, 0.96], alpha: 0.6 });
  });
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

  // ---- wind and disturbance, every frame
  let lastCam = engine.camera.x, lastT = null, enabled = true;
  const movers = [];
  scene.onUpdate((t, dt) => {
    if (!enabled) return;
    dt = Math.max(dt || 1 / 30, 1e-3);
    const base = readWeather(engine).wind;      // the wind of the weather (Clima), defaults while there is none
    const gust = 0.12 * Math.sin(t * 0.23) + 0.07 * Math.sin(t * 0.71 + 1.3) + 0.04 * Math.sin(t * 1.9);
    const W = base + gust * (0.4 + Math.abs(base) * 3);
    // what moves near the plumes: the camera (the player), the vehicles, the walkers of the near bands
    movers.length = 0;
    const cam = engine.camera.x, cv = lastT === null ? 0 : (cam - lastCam) / dt;
    lastCam = cam; lastT = t;
    if (Math.abs(cv) > 5) movers.push(cam, -60, cv);
    const tr = systems.traffic;
    if (tr && tr.vehicles) for (const v of tr.vehicles) {
      const L = v.layer || v.L, X = v.X;
      if (!L || !(L.z < 100) || !isFinite(X)) continue;
      movers.push(X, L.z, (v.dir || 1) * (v.speed || 0));
    }
    const pp = systems.people;
    if (pp && pp.people) for (const q of pp.people) if (q.mode === 'walk' && !q.lod && q.layer && q.layer.z < 20 && !(q.pause > 0)) movers.push(q.X, q.layer.z, q.dir * q.speed * 0.6);
    const decay = Math.exp(-dt * 0.9);
    for (const p of plumes) {
      p._imp *= decay;
      for (let i = 0; i < movers.length; i += 3) {
        const dx = p.x - movers[i], dz = Math.abs(p.z - movers[i + 1]);
        if (dz > 90 || Math.abs(dx) > 140) continue;
        const k = (1 - Math.abs(dx) / 140) * (1 - dz / 90);
        p._imp += movers[i + 2] * 0.0035 * k * dt * 30 * (1 - Math.min(1, Math.abs(p._imp) / 2.5));
      }
      const target = p._own + W * p._lean + p._imp;
      p._w += (target - p._w) * Math.min(1, dt * 2.5);           // the column follows with some lag
      p.wind = p._w;
    }
  });

  function set(on) {
    enabled = on;
    Object.assign(engine.post, on ? LOOK : FIRST);
    for (const p of plumes) p.enabled = on;
    for (const e of taken) e.enabled = !on;
  }
  return { plumes, set, stats: () => ({ plumes: plumes.length, wind: +(plumes[0] ? plumes[0].wind : 0).toFixed(3) }) };
}
