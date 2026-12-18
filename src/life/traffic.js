// AZAHAR life - TRAFFIC: everything that can pass along a street like this one.
//
//   road        three lanes (info.lanes.road: z -72 to the right, a near lane 32 px in front of it to the left, and a
//               hover lane between them): the FLEET of src/art/traffic/fleet.js - a kei box, saloons old and worn, a
//               taxi, an estate with a wood panel, electric coupes with neon, vans and a box truck with their
//               liveries, motorbikes, hover cars. Each vehicle is a stack of flat parts (lonchas) in ONE layer per lane,
//               every part a destructible piece. Turning wheels, headlamps as real volumetric spots, tail lamps and
//               underglow as real lights (all through the life light budget), exhaust.
//   air         flying cars and freighters in the street's sky lanes (info.lanes.sky), from the older traffic sheet.
//
//   installTraffic(engine, info, opts) -> { set(on), stats(), vehicles, layers }
//   opts.bus (game.bus): a hit ('impact' / 'explode') on a road vehicle STOPS it for good (v.stop()) and the bus says
//   'vehicle-stopped' { vehicle }: from then on its parts are still targets for the destruction session.
// Each road vehicle: { name, model, layer, parts: [{ name: 'vehiculo-<material>-<part>', material, part, sprites, dz }],
//   lights, group: { lights }, X, stopped, stop(), bounds() -> { X0, X1, Y0, Y1, zNear, zFar } }; every part sprite
//   carries kitPiece (its name) and kitGroup (the vehicle's group), as the city kit's pieces do.
// Positions are pure functions of the scene time (looping out of frame) until a vehicle stops.

import { makeTrafficSheet } from '../art/traffic/vehicles.js';
import { makeFleet } from '../art/traffic/fleet.js';
import { P as parallax } from '../world/layout.js';

const PAINTS = [[0.75, 0.16, 0.16], [0.16, 0.3, 0.55], [0.85, 0.78, 0.55], [0.2, 0.45, 0.42], [0.35, 0.35, 0.4], [0.9, 0.9, 0.92],
  [0.55, 0.2, 0.55], [0.95, 0.6, 0.15], [0.12, 0.12, 0.14], [0.4, 0.55, 0.3]];
const LOOP = [-1100, 2800];
const ROAD_Y = -6;
/** the lanes of src/world/market.js, for a street that does not give its own */
const LANES = { road: { z: -72, y: -6 }, sky: [{ z0: -40, z1: -20, y0: 330, y1: 470 }, { z0: 600, z1: 720, y0: 560, y1: 1000 }] };
const FREE = { add: (l) => l, want: (l, on) => { l.enabled = on; } };

/**
 * The road fleet: lane R (z -72, to the right), L (32 px nearer, to the left), H (hover, between them).
 * speed world px/s, phase world px along the loop; the paints are sRGB.
 */
export const LIST = [
  // (one speed per lane: the vehicles of a lane keep their distances and never drive through each other)
  { id: 'r-sedan', lane: 'R', model: 'sedan', phase: 0, paint: [56, 84, 140], oddDoor: 0, oddPaint: [150, 150, 146], grime: 0.3, exhaust: true },
  { id: 'r-truck', lane: 'R', model: 'truck', phase: 560, paint: [226, 228, 232], accent: [40, 150, 140], exhaust: true },
  { id: 'r-kei', lane: 'R', model: 'kei', phase: 1160, paint: [236, 200, 70], paint2: [240, 240, 232], twoY: 40 },
  { id: 'r-coupe', lane: 'R', model: 'coupe', phase: 1700, paint: [26, 26, 32], neon: [255, 50, 190], underglow: [255, 40, 180], gloss: 224 },
  { id: 'r-taxi', lane: 'R', model: 'taxi', phase: 2280, paint: [236, 196, 40], paint2: [24, 24, 28], passenger: true },
  { id: 'r-moto', lane: 'R', model: 'moto', phase: 2800, paint: [200, 40, 40] },
  { id: 'r-wagon', lane: 'R', model: 'wagon', phase: 3260, paint: [226, 214, 182], rust: 0.03, grime: 0.4, exhaust: true },
  { id: 'l-van', lane: 'L', model: 'van', phase: 200, paint: [232, 232, 236], accent: [40, 140, 200], seed: 1, exhaust: true },
  { id: 'l-kei', lane: 'L', model: 'kei', phase: 850, paint: [120, 200, 170], paint2: [236, 236, 230], twoY: 40, ev: true, accentLine: [80, 240, 220] },
  { id: 'l-sedan', lane: 'L', model: 'sedan', phase: 1500, paint: [170, 172, 178], passenger: true, grime: 0.2 },
  { id: 'l-moto', lane: 'L', model: 'moto', phase: 2100, paint: [40, 90, 200], coat: [60, 30, 40] },
  { id: 'l-coupe', lane: 'L', model: 'coupe', phase: 2650, paint: [228, 230, 236], neon: [60, 230, 255], underglow: [60, 200, 255], gloss: 220 },
  { id: 'l-taxi', lane: 'L', model: 'taxi', phase: 3300, paint: [40, 110, 70], paint2: [236, 230, 210] },
  { id: 'h-hover1', lane: 'H', dir: 1, model: 'hover', speed: 230, phase: 900, paint: [120, 60, 170], neon: [80, 240, 255] },
  { id: 'h-hover2', lane: 'G', dir: -1, model: 'hover', speed: 200, phase: 2600, paint: [214, 216, 224], neon: [255, 120, 40], underglow: [255, 140, 60] },
].map((v, i) => ({ ...v, dir: v.dir || (v.lane === 'L' ? -1 : 1), speed: v.speed || (v.lane === 'L' ? 140 : 155), seed: v.seed === undefined ? i + 3 : v.seed }));

export function installTraffic(engine, info, opts = {}) {
  const scene = engine.scene;
  const budget = opts.budget || FREE;
  const lanes = (info && info.lanes) || LANES;
  const layers = {};
  const band = (name, z, lit = true) => (layers[name] = layers[name] || scene.addLayer({ name, z, lit }));
  const vehicles = [], fliers = [];
  const lights = [], plumes = [];
  let enabled = true;
  const light = (o, prio) => { const l = budget.add(scene.addLight(o), prio); lights.push(l); return l; };

  // ------------------------------------------------------------------------------------------- the road fleet
  const fleet = makeFleet(LIST);
  const ftex = scene._resolveTex(fleet.sd);
  const zR = lanes.road.z;
  const laneZ = { R: zR, L: zR - 32, H: zR - 14, G: zR - 20 };
  const laneL = { R: band('trf_laneR', laneZ.R), L: band('trf_laneL', laneZ.L), H: band('trf_hover', laneZ.H), G: band('trf_hover2', laneZ.G) };
  LIST.forEach((o, i) => {
    const F = fleet.vehicles[i], L = laneL[o.lane], p = parallax(L.z), dir = o.dir;
    const v = { name: `vehiculo-${o.model}-${i}`, model: o.model, o, F, layer: L, p, dir, speed: o.speed, phase: o.phase,
      y: ROAD_Y + F.lift, parts: [], sprites: [], wheels: [], lamps: [], lights: [], X: 0, stopped: false, plume: null };
    v.group = { lights: v.lights, vehicle: v };
    const byName = new Map();
    F.parts.forEach((pt, k) => {
      const s = L.add(ftex, { frame: pt.frame, scale: p, dz: pt.dz - i * 0.02, blend: pt.blend, alpha: pt.alpha,
        tint: pt.far ? [0.45, 0.45, 0.5] : [1, 1, 1], emissive: 1 });
      s.kitPiece = pt.name; s.kitGroup = v.group;
      v.sprites.push(s);
      if (pt.wheel) v.wheels.push({ s, dx: pt.wheel[0], dy: pt.wheel[1], r: pt.wheel[2] });
      // one piece per part (the wheels, doors ... each their own)
      const key = pt.wheel ? pt.name + k : pt.part === 'puerta' ? pt.name + k : pt.name;
      let piece = byName.get(key);
      if (!piece) { piece = { name: pt.name, material: pt.material, part: pt.part, sprites: [], dz: pt.dz }; byName.set(key, piece); v.parts.push(piece); }
      piece.sprites.push(s);
    });
    // lamps: headlamps are spots down the road, tail lamps red points, the underglow and the thrusters wash the road
    if (F.head[0]) {
      const fl = o.model === 'hover' || o.model === 'coupe';
      v.lamps.push({ l: light({ type: 'spot', x: 0, y: 0, z: L.z - 18, dirX: dir, dirY: -0.14, dirZ: -0.05, angle: 0.36, softness: 0.6,
        color: fl ? [0.72, 0.84, 1.0] : [1.0, 0.9, 0.72], intensity: 2.4, radius: 330, size: 3, volumetric: 0.6, castShadow: false }, 1.2), at: F.head[0], ahead: 6, head: true });
    }
    v.lamps.push({ l: light({ x: 0, y: 0, z: L.z - 18, color: [1.0, 0.1, 0.08], intensity: 0.9, radius: 80, size: 4, castShadow: false }, 0.6), at: F.tail[0], ahead: -4 });
    if (F.underglow) {
      const c = F.underglow.map((u) => u / 255);
      v.lamps.push({ l: light({ x: 0, y: 0, z: L.z, color: c, intensity: 1.5, radius: 120, size: 30, castShadow: false }, 1.0), at: [0, 1] });
    }
    for (const t of F.thrust) v.lamps.push({ l: light({ x: 0, y: 0, z: L.z, color: [0.4, 0.7, 1.0], intensity: 1.2, radius: 70, size: 10, castShadow: false }, 0.7), at: t });
    for (const q of v.lamps) v.lights.push(q.l);
    if (o.exhaust && F.exhaust) { v.plume = scene.addPlume({ x: 0, y: ROAD_Y + 4, z: L.z + 3, h: 40, w: 5, spread: 4.5, wind: -dir * 1.4, rise: 9, density: 0.35, kind: 'smoke', color: [0.62, 0.62, 0.66], sheets: 1 }); plumes.push(v.plume); }
    v.stop = () => {
      if (v.stopped) return;
      v.stopped = true;
      for (const q of v.lamps) if (q.head) q.l.intensity = 0.8;                                  // dipped: parked
      if (v.plume) v.plume.enabled = false;
    };
    v.bounds = () => ({ X0: v.X - F.w / 2, X1: v.X + F.w / 2, Y0: v.y, Y1: v.y + F.h, zNear: L.z - 18, zFar: L.z + 14 });
    vehicles.push(v);
  });

  // ------------------------------------------------------------------------------------------- the air
  const sheet = makeTrafficSheet();
  const tex = scene._resolveTex(sheet.sd);
  /** A flyer of the traffic sheet. o: kind, layer, dir, speed, phase, tint, y, lights, dz */
  function addFlyer(o) {
    const K = sheet.kinds[o.kind], L = o.layer, p = parallax(L.z), dir = o.dir;
    const v = { o, K, L, p, dir, speed: o.speed, phase: o.phase, y: o.y, lights: [], X: 0 };
    v.body = L.add(tex, { frame: K.body, scale: p, tint: o.tint, flipX: dir < 0, dz: o.dz || 0, emissive: L.lit ? 1.8 : 1 });
    if (K.flash) v.flash = L.add(tex, { frame: K.flash[0], scale: p, flipX: dir < 0, dz: (o.dz || 0) - 0.5, emissive: 1.4 });
    if (o.lights !== false && L.lit) {
      v.lights.push({ l: light({ type: 'spot', x: 0, y: 0, z: L.z - 3, dirX: dir, dirY: -0.12, dirZ: -0.05, angle: 0.34, softness: 0.6, color: [0.7, 0.8, 1.0], intensity: 2.4, radius: 330, size: 3, volumetric: 0.3, castShadow: false }, 1.5), at: K.head, ahead: 6 });
      v.lights.push({ l: light({ x: 0, y: 0, z: L.z - 2, color: [1.0, 0.1, 0.08], intensity: 0.9, radius: 80, size: 4, castShadow: false }, 0.6), at: K.tail, ahead: -4 });
      if (K.flash) for (const [bx, by, col] of K.beacons) v.lights.push({ l: light({ x: 0, y: 0, z: L.z - 4, color: col.map((c) => c / 255), intensity: 1.6, radius: 210, size: 6, castShadow: false }, 1.6), at: [bx, by], beacon: true });
      v.lights.push({ l: light({ x: 0, y: 0, z: L.z - 2, color: [0.45, 0.3, 1.0], intensity: 1.6, radius: 170, size: 20, castShadow: false }, 1.3), at: [0, 4] });
    }
    fliers.push(v);
  }
  const [s1, s2] = lanes.sky;
  // (the near lane at its far edge: just inside the zone the lens keeps sharp, focusNear -22 of the market)
  const air1 = band('trf_air1', s1.z1 - 1), air2 = band('trf_air2', (s2.z0 + s2.z1) / 2, false), air3 = band('trf_air3', 1500, false);
  const y1 = (k) => s1.y0 + (s1.y1 - s1.y0) * k, y2 = (k) => s2.y0 + (s2.y1 - s2.y0) * k;
  [[air1, 'flyer', 1, 120, 0, 268, 1], [air1, 'flyer', -1, 150, 1800, 300, 6], [air1, 'hauler', 1, 70, 900, y1(0.85), 4],
    [air1, 'flyer', 1, 165, 2600, y1(0.2), 3], [air1, 'flyer', -1, 135, 3400, 285, 9],
    [air2, 'flyer', -1, 160, 400, y2(0.05), 7], [air2, 'flyer', 1, 140, 2200, y2(0.3), 2], [air2, 'hauler', 1, 80, 3000, y2(0.55), 4],
    [air2, 'flyer', -1, 190, 1200, y2(0.8), 0], [air2, 'flyer', 1, 210, 3600, y2(0.95), 6], [air2, 'flyer', -1, 175, 5200, y2(0.45), 1],
    [air3, 'flyer', 1, 220, 600, 820, 0], [air3, 'flyer', -1, 260, 1600, 900, 5], [air3, 'flyer', 1, 200, 2900, 1000, 1],
    [air3, 'hauler', 1, 120, 2100, 1080, 4]]
    .forEach(([layer, kind, dir, speed, phase, y, paint], i) => {
      const lit = layer.lit;
      addFlyer({ kind, layer, dir, speed, phase, y, dz: -i, tint: lit ? PAINTS[paint] : PAINTS[paint].map((c) => c * 0.35), lights: lit });
    });

  // ------------------------------------------------------------------------------------------- hits stop a vehicle
  const bus = opts.bus;
  const hits = (v, x, y, z, rad) => {
    const b = v.bounds();
    const dx = Math.max(b.X0 - x, 0, x - b.X1), dy = Math.max(b.Y0 - y, 0, y - b.Y1), dz = Math.max(b.zNear - z, 0, z - b.zFar);
    return Math.hypot(dx, dy, dz * 0.5) <= rad;
  };
  const hit = (e, rad) => {
    if (!enabled || !e) return;
    for (const v of vehicles) if (!v.stopped && hits(v, e.x, e.y, e.z === undefined ? v.layer.z : e.z, rad)) { v.stop(); if (bus) bus.emit('vehicle-stopped', { vehicle: v }); }
  };
  if (bus) {
    bus.on('impact', (e) => hit(e, 8));
    bus.on('explode', (e) => hit(e, (e && e.radius) || 60));
  }

  // ------------------------------------------------------------------------------------------- motion
  let cpuMs = 0;
  const loopX = (speed, phase, dir, span, x0, t) => { const d = (speed * t + phase) % span; return dir > 0 ? x0 + d : x0 + span - d; };
  scene.onUpdate((t) => {
    t = Math.max(0, t);
    if (!enabled) return;
    const c0 = performance.now();
    const camX = engine.camera.x;
    for (const v of vehicles) {
      if (!v.stopped) v.X = loopX(v.speed, v.phase, v.dir, LOOP[1] - LOOP[0], LOOP[0], t);
      const X = v.X, p = v.p;
      const bob = v.model === 'hover' ? (v.stopped ? 0 : Math.sin(t * 1.4 + v.phase) * 1.4) : (v.stopped ? 0 : Math.sin(t * 19 + v.phase) * 0.12);
      const y = v.y + bob;
      for (const s of v.sprites) { s.x = X * p; s.y = y * p; }
      for (const w of v.wheels) { w.s.x = (X + w.dx) * p; w.s.y = (y + w.dy) * p; w.s.rot = -X / Math.max(w.r, 1); }
      for (const q of v.lamps) { q.l.x = X + q.at[0] + (q.ahead || 0) * v.dir; q.l.y = y + q.at[1]; }
      if (v.plume) { v.plume.x = X - v.dir * (v.F.w / 2 + 4); v.plume.enabled = !v.stopped && Math.abs(X - camX) < 1100; }
    }
    for (const v of fliers) {
      const far = v.L.z > 400;
      const X = loopX(v.speed, v.phase, v.dir, (LOOP[1] - LOOP[0]) * (far ? 1.8 : 1), LOOP[0] * (far ? 1.6 : 1), t);
      const y = v.y + Math.sin(t * 1.3 + v.phase) * 1.5, p = v.p;
      v.body.x = X * p; v.body.y = y * p;
      if (v.flash) { v.flash.frame = v.K.flash[Math.floor(t * 4 + v.phase) & 1]; v.flash.x = X * p; v.flash.y = y * p; }
      for (const q of v.lights) {
        q.l.x = X + q.at[0] * v.dir + (q.ahead || 0) * v.dir; q.l.y = y + q.at[1];
        if (q.beacon) { const f = Math.floor(t * 4 + v.phase) & 1; q.l.intensity = ((q.l.color[0] > 0.5 ? 0 : 1) === f) ? 1.8 : 0.05; }
      }
    }
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  });

  function set(on) {
    enabled = on;
    for (const k in layers) layers[k].visible = on;
    for (const l of lights) budget.want(l, on);
    for (const p of plumes) p.enabled = on;
  }
  /** The nearest moving vehicle under a point of the canvas (css px): it stops (and the bus says so). */
  function hitAt(cssX, cssY) {
    if (!enabled) return null;
    for (const v of vehicles.slice().sort((a, b) => a.layer.z - b.layer.z)) {
      if (v.stopped) continue;
      const P = engine.unproject(cssX, cssY, v.layer.z), b = v.bounds();
      if (P.x < b.X0 || P.x > b.X1 || P.y < b.Y0 || P.y > b.Y1) continue;
      v.stop();
      if (bus) bus.emit('vehicle-stopped', { vehicle: v });
      return v;
    }
    return null;
  }
  return { set, vehicles, fliers, layers, hitAt, stats: () => ({ vehicles: vehicles.length, fliers: fliers.length, lights: lights.length,
    parts: vehicles.reduce((a, v) => a + v.sprites.length, 0), atlas: `${fleet.sd.w}x${fleet.sd.h}`, stopped: vehicles.filter((v) => v.stopped).length, cpuMs: +cpuMs.toFixed(3) }) };
}
