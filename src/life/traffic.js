// AZAHAR life - TRAFFIC: everything that can pass along a street like this one.
//
//   road        the two lanes of the street's road (info.lanes.road: z -72 to the right, and a near lane 32 px in
//               front of it to the left): 80s saloons, 50s classics, cyber coupes, box trucks, an ambulance with its
//               light bar and sirens of light, motorbikes, and the kit's taxi, van and delivery scooter. Turning wheels,
//               headlamps as real volumetric spots, tail lamps as real lights (both mirror in the wet ground), exhaust.
//   air         flying cars and freighters in the street's sky lanes (info.lanes.sky): just above the pavement, in
//               front of the facades (lit, big, a little out of focus); between the towers (pre-lit); and far away
//               between the far rows (pre-lit, hazed by the fog). Lamps and underglow.
//
//   installTraffic(engine, info, opts) -> { set(on), stats(), vehicles }
// Positions are pure functions of the scene time (looping out of frame). Every light goes through the life light
// budget (opts.budget, budget.js): only the ones that matter in the frame are on.

import { makeTrafficSheet } from '../art/traffic/vehicles.js';
import { makeCar, makeVan, makeScooter } from '../art/city/vehicles.js';
import { placePiece } from '../art/city/core.js';
import { P as parallax } from '../world/layout.js';

const PAINTS = [[0.75, 0.16, 0.16], [0.16, 0.3, 0.55], [0.85, 0.78, 0.55], [0.2, 0.45, 0.42], [0.35, 0.35, 0.4], [0.9, 0.9, 0.92],
  [0.55, 0.2, 0.55], [0.95, 0.6, 0.15], [0.12, 0.12, 0.14], [0.4, 0.55, 0.3]];
const LOOP = [-1100, 2800];
const ROAD_Y = -6;
/** the lanes of src/world/market.js, for a street that does not give its own */
const LANES = { road: { z: -72, y: -6 }, sky: [{ z0: -40, z1: -20, y0: 330, y1: 470 }, { z0: 600, z1: 720, y0: 560, y1: 1000 }] };
const FREE = { add: (l) => l, want: (l, on) => { l.enabled = on; } };

export function installTraffic(engine, info, opts = {}) {
  const scene = engine.scene;
  const budget = opts.budget || FREE;
  const lanes = (info && info.lanes) || LANES;
  const sheet = makeTrafficSheet();
  const tex = scene._resolveTex(sheet.sd);
  const layers = {};
  const band = (name, z, lit = true) => (layers[name] = layers[name] || scene.addLayer({ name, z, lit }));
  const vehicles = [];
  const lights = [], plumes = [];
  let enabled = true;
  const light = (o, prio) => { const l = budget.add(scene.addLight(o), prio); lights.push(l); return l; };

  /** A vehicle of the traffic sheet. o: kind, lane layer, dir, speed, phase, tint, y (flyers), lights, dz */
  function addSheetVehicle(o) {
    const K = sheet.kinds[o.kind], L = o.layer, p = parallax(L.z), dir = o.dir;
    const v = { o, K, L, p, dir, speed: o.speed, phase: o.phase, y: o.y === undefined ? ROAD_Y : o.y, sprites: [], wheels: [], lights: [], X: 0 };
    const tint = o.tint || [1, 1, 1], dz = o.dz || 0;
    v.body = L.add(tex, { frame: K.body, scale: p, tint, flipX: dir < 0, dz, emissive: K.flyer && L.lit ? 1.8 : 1 });
    for (const [dx, dy, f] of K.wheels) v.wheels.push({ s: L.add(tex, { frame: f, scale: p, dz: dz - 0.4 }), dx, dy, r: dy });
    if (K.flash) v.flash = L.add(tex, { frame: K.flash[0], scale: p, flipX: dir < 0, dz: dz - 0.5, emissive: 1.4 });
    if (o.lights !== false && L.lit) {
      if (K.head) {
        const hl = light({ type: 'spot', x: 0, y: 0, z: L.z - 3, dirX: dir, dirY: -0.12, dirZ: -0.05, angle: 0.34, softness: 0.6,
          color: K.flyer ? [0.7, 0.8, 1.0] : [1.0, 0.92, 0.75], intensity: 2.4, radius: 330, size: 3, volumetric: K.flyer ? 0.3 : 0.6, castShadow: false }, K.flyer ? 1.5 : 1.2);
        v.lights.push({ l: hl, at: K.head, ahead: 6 });
      }
      v.lights.push({ l: light({ x: 0, y: 0, z: L.z - 2, color: [1.0, 0.1, 0.08], intensity: 0.9, radius: 80, size: 4, castShadow: false }, 0.6), at: K.tail, ahead: -4 });
      if (K.flash) for (const [bx, by, col] of K.beacons) {
        const bl = light({ x: 0, y: 0, z: L.z - 4, color: col.map((c) => c / 255), intensity: 1.6, radius: 210, size: 6, castShadow: false }, 1.6);
        v.lights.push({ l: bl, at: [bx, by], beacon: true });
      }
      // the underglow washes the facades and the cables under a flying car as it goes by
      if (K.flyer) v.lights.push({ l: light({ x: 0, y: 0, z: L.z - 2, color: [0.45, 0.3, 1.0], intensity: 1.6, radius: 170, size: 20, castShadow: false }, 1.3), at: [0, 4] });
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
    for (const l of r.lights) { if (l.type === 'spot') l.volumetric = 0.6; budget.add(l, l.type === 'spot' ? 1.2 : 0.6); lights.push(l); }
    if (exhaust) { v.plume = scene.addPlume({ x: 0, y: 6, z: layer.z + 4, h: 46, w: 5, spread: 4.5, wind: -dir * 1.4, rise: 9, density: 0.4, kind: 'smoke', color: [0.62, 0.62, 0.66], sheets: 1 }); plumes.push(v.plume); }
    vehicles.push(v);
    return v;
  }

  // ------------------------------------------------------------------------------------------- the road
  // The street's lane (z -72) runs to the right: the lettered vehicles (truck, ambulance) only drive that way, as a
  // mirrored sprite would mirror their words, and the big ones are a little less out of focus there. The near
  // lane (32 px in front, still on the road, clear of the parked bins and scooters of the near kerb at z -44) runs
  // to the left.
  const zR = lanes.road.z, laneR = band('trf_laneR', zR), laneL = band('trf_laneL', zR - 32);
  // (the truck and the ambulance are big: they come by half as often as the cars)
  [
    ['boxy', 150, 0, 0, true], ['truck', 135, 3900, 4, true], ['wedge', 190, 1700, 6, false], ['moto', 230, 2300, 1, false],
    ['classic', 135, 3000, 2, true], ['ambulance', 210, 5200, 5, false],
  ].forEach(([kind, speed, phase, paint, ex], i) => addSheetVehicle({ kind, layer: laneR, dir: 1, speed, phase, dz: -i * 1.5, every: kind === 'truck' || kind === 'ambulance' ? 2 : 1,
    tint: kind === 'truck' ? [0.95, 0.95, 0.98] : PAINTS[paint], exhaust: ex }));
  [
    ['classic', 150, 300, 9, true], ['wedge', 175, 1300, 7, false], ['boxy', 140, 2000, 3, true], ['moto', 200, 2700, 8, false],
  ].forEach(([kind, speed, phase, paint, ex], i) => addSheetVehicle({ kind, layer: laneL, dir: -1, speed, phase, dz: -i * 1.5, tint: PAINTS[paint], exhaust: ex }));
  addKitVehicle(makeCar(71, { body: 'saloon', roof: 'taxi', side: 'right', lights: 'on' }), laneR, 1, 160, 3500, true);
  addKitVehicle(makeVan(72, { livery: 2, side: 'left', lights: 'on' }), laneL, -1, 120, 3400, true);
  addKitVehicle(makeScooter(73, { delivery: true, side: 'right', lights: 'on' }), laneR, 1, 220, 1400, false);

  // ------------------------------------------------------------------------------------------- the air
  const [s1, s2] = lanes.sky;
  // (the near lane at its far edge: just inside the zone the lens keeps sharp, focusNear -22 of the market)
  const air1 = band('trf_air1', s1.z1 - 1), air2 = band('trf_air2', (s2.z0 + s2.z1) / 2, false), air3 = band('trf_air3', 1500, false);
  const y1 = (k) => s1.y0 + (s1.y1 - s1.y0) * k, y2 = (k) => s2.y0 + (s2.y1 - s2.y0) * k;
  // (three of the near ones fly a little under the lane, in front of the cables: the shots of the street look up
  //  to about y 330 only)
  [[air1, 'flyer', 1, 120, 0, 268, 1], [air1, 'flyer', -1, 150, 1800, 300, 6], [air1, 'hauler', 1, 70, 900, y1(0.85), 4],
    [air1, 'flyer', 1, 165, 2600, y1(0.2), 3], [air1, 'flyer', -1, 135, 3400, 285, 9],
    [air2, 'flyer', -1, 160, 400, y2(0.05), 7], [air2, 'flyer', 1, 140, 2200, y2(0.3), 2], [air2, 'hauler', 1, 80, 3000, y2(0.55), 4],
    [air2, 'flyer', -1, 190, 1200, y2(0.8), 0], [air2, 'flyer', 1, 210, 3600, y2(0.95), 6], [air2, 'flyer', -1, 175, 5200, y2(0.45), 1],
    [air3, 'flyer', 1, 220, 600, 820, 0], [air3, 'flyer', -1, 260, 1600, 900, 5], [air3, 'flyer', 1, 200, 2900, 1000, 1],
    [air3, 'hauler', 1, 120, 2100, 1080, 4]]
    .forEach(([layer, kind, dir, speed, phase, y, paint], i) => {
      const lit = layer.lit;
      addSheetVehicle({ kind, layer, dir, speed, phase, y, dz: -i, tint: lit ? PAINTS[paint] : PAINTS[paint].map((c) => c * 0.35), lights: lit });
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
      const span = (LOOP[1] - LOOP[0]) * (far ? 1.8 : 1) * ((v.o && v.o.every) || 1), x0 = LOOP[0] * (far ? 1.6 : 1);
      const d = (v.speed * t + v.phase) % span;
      const X = v.dir > 0 ? x0 + d : x0 + span - d;
      v.X = X;
      const p = v.p, near = Math.abs(X - camX) < 1000 + v.L.z * 0.6;
      if (v.kit) {
        v.kit.sprites.forEach((s, i) => { s.x = v.sx[i] + X * p; });
        v.kit.lights.forEach((l, i) => { l.x = v.lx[i] + X; });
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
          q.l.x = X + q.at[0] * v.dir + (q.ahead || 0) * v.dir; q.l.y = y + q.at[1];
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
    for (const l of lights) budget.want(l, on);
    for (const p of plumes) p.enabled = on;
  }
  return { set, vehicles, layers, stats: () => ({ vehicles: vehicles.length, lights: lights.length, atlas: `${sheet.sd.w}x${sheet.sd.h}`, cpuMs: +cpuMs.toFixed(3) }) };
}
