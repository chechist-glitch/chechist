// AZAHAR life - TRAFFIC: everything that can pass along a street like this one.
//
//   road        two lanes (z -104 to the right, z -38 to the left): 80s saloons, 50s classics, cyber coupes, box
//               trucks, an ambulance with its light bar and sirens of light, motorbikes, and the kit's taxi, van and
//               delivery scooter. Turning wheels, headlamps as real volumetric spots, tail lamps as real lights
//               (both mirror in the wet ground), exhaust plumes.
//   air         flying cars and freighters crossing between the towers at three depths (z 250 lit; 700 and 1500
//               pre-lit, hazed by the fog), with their lamps and underglow.
//
//   installTraffic(engine, info, opts) -> { set(on), stats(), vehicles }
// Positions are pure functions of the scene time (looping out of frame). Lights of vehicles far outside the
// frame are switched off, so only what can be seen costs light passes.

import { makeTrafficSheet } from '../art/traffic/vehicles.js';
import { makeCar, makeVan, makeScooter } from '../art/city/vehicles.js';
import { placePiece } from '../art/city/core.js';
import { P as parallax } from '../world/layout.js';

const PAINTS = [[0.75, 0.16, 0.16], [0.16, 0.3, 0.55], [0.85, 0.78, 0.55], [0.2, 0.45, 0.42], [0.35, 0.35, 0.4], [0.9, 0.9, 0.92],
  [0.55, 0.2, 0.55], [0.95, 0.6, 0.15], [0.12, 0.12, 0.14], [0.4, 0.55, 0.3]];
const LOOP = [-1100, 2800];
const ROAD_Y = -6;

export function installTraffic(engine, info, opts = {}) {
  const scene = engine.scene;
  const sheet = makeTrafficSheet();
  const tex = scene._resolveTex(sheet.sd);
  const layers = {};
  const band = (name, z, lit = true) => (layers[name] = layers[name] || scene.addLayer({ name, z, lit }));
  const vehicles = [];
  const lights = [], plumes = [];
  let enabled = true;

  /** A vehicle of the traffic sheet. o: kind, lane layer, dir, speed, phase, tint, y (flyers), lights */
  function addSheetVehicle(o) {
    const K = sheet.kinds[o.kind], L = o.layer, p = parallax(L.z), dir = o.dir;
    const v = { o, K, L, p, dir, speed: o.speed, phase: o.phase, y: o.y === undefined ? ROAD_Y : o.y, sprites: [], wheels: [], lights: [], X: 0 };
    const tint = o.tint || [1, 1, 1];
    v.body = L.add(tex, { frame: K.body, scale: p, tint, flipX: dir < 0, dz: o.dz || 0 });
    for (const [dx, dy, f] of K.wheels) v.wheels.push({ s: L.add(tex, { frame: f, scale: p, dz: (o.dz || 0) - 0.4 }), dx, dy, r: dy });
    if (K.flash) v.flash = L.add(tex, { frame: K.flash[0], scale: p, flipX: dir < 0, dz: (o.dz || 0) - 0.5, emissive: 1.4 });
    if (o.lights !== false && L.lit) {
      if (K.head) {
        const hl = scene.addLight({ type: 'spot', x: 0, y: 0, z: L.z - 3, dirX: dir, dirY: -0.12, dirZ: -0.05, angle: 0.34, softness: 0.6,
          color: K.flyer ? [0.7, 0.8, 1.0] : [1.0, 0.92, 0.75], intensity: 2.4, radius: 330, size: 3, volumetric: K.flyer ? 0.3 : 0.6, castShadow: false });
        v.lights.push({ l: hl, at: K.head, ahead: 6 });
      }
      const tl = scene.addLight({ x: 0, y: 0, z: L.z - 2, color: [1.0, 0.1, 0.08], intensity: 0.9, radius: 80, size: 4, castShadow: false });
      v.lights.push({ l: tl, at: K.tail, ahead: -4 });
      for (const [bx, by, col] of K.beacons) {
        if (!K.flash) continue;
        const bl = scene.addLight({ x: 0, y: 0, z: L.z - 4, color: col.map((c) => c / 255), intensity: 1.6, radius: 210, size: 6, castShadow: false });
        v.lights.push({ l: bl, at: [bx, by], beacon: true });
      }
      if (K.flyer) {
        const ug = scene.addLight({ x: 0, y: 0, z: L.z - 2, color: [0.45, 0.3, 1.0], intensity: 1.2, radius: 120, size: 20, castShadow: false });
        v.lights.push({ l: ug, at: [0, 4] });
      }
      for (const q of v.lights) lights.push(q.l);
    }
    if (o.exhaust) { v.plume = scene.addPlume({ x: 0, y: v.y + 6, z: L.z + 3, h: 44, w: 5, spread: 4.5, wind: -dir * 1.4, rise: 9, density: 0.4, kind: 'smoke', color: [0.62, 0.62, 0.66], sheets: 1 }); plumes.push(v.plume); }
    vehicles.push(v);
    return v;
  }

  /** A vehicle of the city kit (placePiece), moved as a group. */
  function addKitVehicle(piece, layer, dir, speed, phase, exhaust) {
    const p = parallax(layer.z);
    const r = placePiece(layer, piece, 0, ROAD_Y * p + 2 * p, { caster: -1, lights: (l) => l.tag === 'vehicle' || l.type === 'spot', lightGain: 1.4 });
    const v = { kit: r, L: layer, p, dir, speed, phase, sx: r.sprites.map((s) => s.x), lx: r.lights.map((l) => l.x), lights: [], X: 0 };
    for (const l of r.lights) { if (l.type === 'spot') l.volumetric = 0.6; lights.push(l); }
    if (exhaust) { v.plume = scene.addPlume({ x: 0, y: 6, z: layer.z + 4, h: 46, w: 5, spread: 4.5, wind: -dir * 1.4, rise: 9, density: 0.4, kind: 'smoke', color: [0.62, 0.62, 0.66], sheets: 1 }); plumes.push(v.plume); }
    vehicles.push(v);
    return v;
  }

  // ------------------------------------------------------------------------------------------- the lanes
  // (vehicles with lettering - truck, ambulance, freighter - only drive to the right: a mirrored sprite would mirror
  //  the words)
  const laneR = band('trf_laneR', -104), laneL = band('trf_laneL', -38);
  const R = [
    ['boxy', 150, 0, 0, true], ['truck', 105, 900, 4, true], ['wedge', 190, 1700, 6, false], ['moto', 230, 2300, 1, false],
    ['classic', 135, 3000, 2, true], ['ambulance', 210, 2650, 5, false],
  ];
  R.forEach(([kind, speed, phase, paint, ex]) => addSheetVehicle({ kind, layer: laneR, dir: 1, speed, phase, tint: kind === 'truck' ? [0.95, 0.95, 0.98] : PAINTS[paint], exhaust: ex }));
  const Lq = [
    ['classic', 150, 300, 9, true], ['wedge', 175, 1300, 7, false], ['boxy', 140, 2000, 3, true], ['moto', 200, 2700, 8, false],
  ];
  Lq.forEach(([kind, speed, phase, paint, ex]) => addSheetVehicle({ kind, layer: laneL, dir: -1, speed, phase, tint: kind === 'ambulance' ? [1, 1, 1] : PAINTS[paint], exhaust: ex }));
  addKitVehicle(makeCar(71, { body: 'saloon', roof: 'taxi', side: 'right', lights: 'on' }), laneR, 1, 160, 3500, true);
  addKitVehicle(makeVan(72, { livery: 2, side: 'left', lights: 'on' }), laneL, -1, 120, 3400, true);
  addKitVehicle(makeScooter(73, { delivery: true, side: 'right', lights: 'on' }), laneR, 1, 220, 1400, false);

  // ------------------------------------------------------------------------------------------- the air
  const air1 = band('trf_air1', 250), air2 = band('trf_air2', 700, false), air3 = band('trf_air3', 1500, false);
  [[air1, 'flyer', 1, 120, 0, 330, 1], [air1, 'flyer', -1, 150, 1800, 410, 6], [air1, 'hauler', 1, 70, 900, 470, 4],
    [air2, 'flyer', -1, 160, 400, 520, 7], [air2, 'flyer', 1, 140, 2200, 620, 2], [air2, 'hauler', 1, 80, 3000, 700, 4],
    [air3, 'flyer', 1, 220, 600, 820, 0], [air3, 'flyer', -1, 260, 1600, 900, 5], [air3, 'flyer', 1, 200, 2900, 1000, 1],
    [air3, 'hauler', 1, 120, 2100, 1080, 4]]
    .forEach(([layer, kind, dir, speed, phase, y, paint]) => {
      const lit = layer.lit;
      addSheetVehicle({ kind, layer, dir, speed, phase, y, tint: lit ? PAINTS[paint] : PAINTS[paint].map((c) => c * 0.35), lights: lit, loop: 1.6 });
    });

  // ------------------------------------------------------------------------------------------- motion
  let cpuMs = 0;
  scene.onUpdate((t) => {
    t = Math.max(0, t);
    if (!enabled) return;
    const c0 = performance.now();
    const camX = engine.camera.x;
    for (const v of vehicles) {
      const far = v.L.z > 400;
      const span = (LOOP[1] - LOOP[0]) * (far ? 1.8 : 1), x0 = LOOP[0] * (far ? 1.6 : 1);
      const d = (v.speed * t + v.phase) % span;
      const X = v.dir > 0 ? x0 + d : x0 + span - d;
      v.X = X;
      const p = v.p, near = Math.abs(X - camX) < 1000 + v.L.z * 0.6;
      if (v.kit) {
        v.kit.sprites.forEach((s, i) => { s.x = v.sx[i] + X * p; });
        v.kit.lights.forEach((l, i) => { l.x = v.lx[i] + X; l.enabled = near; });
      } else {
        const bob = v.K.flyer ? Math.sin(t * 1.3 + v.phase) * 1.5 : Math.sin(t * 21 + v.phase) * 0.15;
        const y = v.y + bob;
        v.body.x = X * p; v.body.y = y * p;
        for (const w of v.wheels) { w.s.x = (X + w.dx * v.dir) * p; w.s.y = (y + w.dy) * p; w.s.rot = -X / Math.max(w.r, 1); }
        if (v.flash) {
          const f = Math.floor(t * 4 + v.phase) & 1;
          v.flash.frame = v.K.flash[f]; v.flash.x = X * p; v.flash.y = y * p;
        }
        for (const q of v.lights) {
          q.l.x = X + q.at[0] * v.dir + (q.ahead || 0) * v.dir; q.l.y = y + q.at[1]; q.l.enabled = near;
          if (q.beacon) { const f = Math.floor(t * 4 + v.phase) & 1; q.l.intensity = ((q.l.color[0] > 0.5 ? 0 : 1) === f) ? 1.8 : 0.05; }
        }
      }
      if (v.plume) { v.plume.x = X - v.dir * ((v.K ? v.K.w / 2 : 80) + 4); v.plume.enabled = near; }
    }
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  });

  function set(on) {
    enabled = on;
    for (const k in layers) layers[k].visible = on;
    for (const l of lights) l.enabled = on;
    for (const p of plumes) p.enabled = on;
  }
  return { set, vehicles, layers, stats: () => ({ vehicles: vehicles.length, lights: lights.length, atlas: `${sheet.sd.w}x${sheet.sd.h}`, cpuMs: +cpuMs.toFixed(3) }) };
}
