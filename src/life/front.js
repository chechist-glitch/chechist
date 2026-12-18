// AZAHAR life - the FRONT of the street: the near pavement (the one on the camera's side of the road) full of things
// in many depths between the road and the lens, so that the bottom of the frame slides in parallax like the
// buildings do:
//
//   front_kerb   z -134  the near kerb: white guard rails in runs, bollards, poles of no-parking signs, utility
//                        poles with their transformer and cables, a lamp, a roadworks corner (cones, a barrier with a
//                        blinking lamp)
//   front_mid    z -162  parked bicycles and scooters, a vending machine glowing, a news box, potted plants, crates,
//                        rubbish bags, a menu board, gas bottles, a bench with somebody sitting on it
//   front_robot  z -178  a delivery robot trundling along the pavement (it moves)
//   front_near   z -215  bigger and sparser: a shrub, a parked motorbike seen from behind, cones
//   front_drone  z -236  a courier drone crossing the street low, blinking, with a down-light on the pavement
//   front_lens   z -268  right in front of the lens: branches from above, a railing, a pillar
// (src/life/street.js adds the passers-by at -150 / -195, the animals at -170, the junk at -190, the steam.)
// One sheet of its own art for every layer (Japanese street furniture drawn here) plus one atlas per layer for the
// city kit's pieces (flattened: their slabs keep their depths, without pixel volume). Lights through the budget.
//
//   installFront(engine, info, opts) -> { set(on), stats(), layers }

import { canvas, packSheet } from '../art/traffic/fleet.js';
import { GLOSS } from '../art/palette.js';
import { lifeFont } from './texts.js';
import { createPlacer } from '../world/atlas.js';
import { makeBollard, makeLampPost, makeTrafficLight, makeVendingMachine, makePottedPlant, makeBench, makeRubbishPile, makeCrates, makeGasBottles, makeMenuBoard } from '../art/city/props.js';
import { makeNewsBox, makeBikeRack, makeCardboard } from '../world/clutter.js';
import { makeScooter, makeBicycle } from '../art/city/vehicles.js';
import { makeFgFoliage, makeFgRailing, makeFgMotorbike, makeFgCables } from '../art/city/foreground.js';
import { P as parallax } from '../world/layout.js';

const G = (k) => Math.round(GLOSS[k] * 255);
const KIT = 0.8;        // the city kit is drawn at 74 px a person, the people of the street are about 57

// ------------------------------------------------------------------------------------------------ the art
function guardRail() {                          // 2 m of white W-beam rail on two posts, amber reflectors
  const c = canvas(66, 28);
  for (const x of [3, 59]) { c.rect(x, 0, x + 4, 25, [86, 88, 94], null, G('iron')); c.rect(x, 24, x + 4, 25, [120, 122, 128], null, G('iron')); }
  c.rect(0, 13, 66, 22, [214, 216, 218], null, G('paint'));
  c.rect(0, 17, 66, 18, [170, 172, 176], null, G('paint'));
  c.rect(0, 21, 66, 22, [236, 238, 240], null, G('paint'));
  c.rect(0, 13, 66, 14, [140, 142, 146], null, G('paint'));
  for (const x of [4, 60]) c.rect(x, 18, x + 2, 20, [255, 170, 40], [200, 120, 20], G('glass'));
  for (let x = 0; x < 66; x++) if ((x * 7) % 11 < 2) c.px(x, 13 + (x % 3), [120, 100, 80], null, G('rust'));   // grime and rust runs
  return { c, ax: 0, ay: 0 };
}
function noParking() {                         // a pole with the round no-parking sign and its time plate
  const c = canvas(22, 78);
  c.rect(10, 0, 12, 70, [150, 152, 158], null, G('metal'));
  for (let y = 4; y < 30; y += 8) c.rect(10, y, 12, y + 4, [230, 230, 230], null, G('paint'));
  c.disc(11, 66, 10, [200, 30, 36], null, G('paint'));
  c.disc(11, 66, 7.4, [30, 70, 170], null, G('paint'));
  c.line(5, 71, 17, 61, [200, 30, 36], null, G('paint')); c.line(5, 72, 17, 62, [200, 30, 36], null, G('paint'));
  c.rect(3, 46, 19, 55, [236, 236, 232], null, G('paint'));
  c.text('8-20', 11, 54, [30, 60, 150], null, lifeFont('small'));
  return { c, ax: 11, ay: 0 };
}
function cone() {
  const c = canvas(16, 24);
  c.rect(0, 0, 16, 3, [30, 30, 34], null, G('plastic'));
  c.poly([[3, 3], [6, 23], [10, 23], [13, 3]], [255, 110, 20], null, G('plastic'));
  c.poly([[4, 8], [5, 12], [11, 12], [12, 8]], [236, 236, 236], [40, 40, 40], G('glass'));
  c.poly([[5, 15], [6, 18], [10, 18], [11, 15]], [236, 236, 236], [40, 40, 40], G('glass'));
  return { c, ax: 8, ay: 0 };
}
function barrier(on) {                         // a roadworks barrier board on two legs, its lamp blinking
  const c = canvas(44, 36);
  for (const x of [3, 38]) c.rect(x, 0, x + 3, 26, [70, 72, 78], null, G('iron'));
  c.rect(0, 14, 44, 26, [30, 30, 30], null, G('paint'));
  for (let x = -12; x < 44; x += 8) c.poly([[x, 14], [x + 4, 14], [x + 16, 26], [x + 12, 26]], [250, 200, 30], null, G('paint'));
  c.rect(0, 14, 44, 15, [20, 20, 20]); c.rect(0, 25, 44, 26, [20, 20, 20]);
  c.rect(19, 26, 25, 29, [40, 40, 44], null, G('plastic'));
  c.disc(22, 31.5, 3, on ? [255, 70, 40] : [110, 40, 30], on ? [255, 60, 30] : null, G('glass'));
  return { c, ax: 22, ay: 0 };
}
function utilityPole(seed) {                   // a concrete pole: hazard sleeve, posters, cross arms, insulators,
  const W = 90, H = 300, c = canvas(W, H);    // a transformer barrel, cables sagging off both sides
  const cx = 45;
  for (let y = 0; y < 270; y++) { const w = 5 - y / 140; c.rect(cx - w, y, cx + w, y + 1, [150, 148, 142], null, G('concrete')); c.px(cx - w, y, [118, 116, 112], null, G('concrete')); }
  for (let y = 0; y < 40; y += 6) for (let x = -5; x <= 5; x++) c.px(cx + x, y + ((x + 5) >> 1) % 6, (((y / 6) | 0) & 1) ? [250, 200, 30] : [24, 24, 24], null, G('paint'));
  c.rect(cx - 5, 52, cx + 5, 72, [236, 230, 210], null, G('matte')); c.rect(cx - 4, 64, cx + 4, 70, [200, 40, 40], null, G('matte'));    // posters
  c.rect(cx - 5, 76, cx + 5, 86, [90, 200, 180], null, G('matte'));
  for (let y = 100; y < 250; y += 5) c.px(cx - 6, y, [60, 60, 66], null, G('iron'));                                                   // step bolts
  for (const [y, w] of [[262, 40], [240, 30]]) { c.rect(cx - w, y, cx + w, y + 3, [110, 112, 118], null, G('iron')); for (const x of [-w + 2, -w / 2, w / 2, w - 3]) { c.rect(cx + x, y + 3, cx + x + 2, y + 8, [230, 230, 236], null, G('tile')); } }
  c.rect(cx + 7, 200, cx + 21, 226, [128, 132, 138], null, G('metal')); c.rect(cx + 7, 224, cx + 21, 227, [96, 98, 104], null, G('metal'));
  for (let y = 203; y < 222; y += 4) c.rect(cx + 7, y, cx + 21, y + 1, [104, 108, 114], null, G('metal'));
  c.rect(cx + 5, 212, cx + 7, 214, [60, 60, 66], null, G('iron'));
  // the cables off to both sides (they carry on in the frame as the bundle of the next pole)
  for (const [y0, sag] of [[268, 22], [266, 30], [244, 26], [242, 18]]) {
    for (let x = 0; x < W; x++) { const u = (x - cx) / (W / 2), y = y0 - sag * (1 - u * u) * 0.4 - Math.abs(u) * 4; c.px(x, y, [22, 22, 26], null, G('plastic')); }
  }
  c.line(cx + 14, 226, cx + 20, 262, [22, 22, 26], null, G('plastic'));
  return { c, ax: cx, ay: 0 };
}
function robot(f) {                            // a delivery robot: a box on six wheels, a flag, LED eyes
  const c = canvas(30, 44);
  c.rect(2, 5, 28, 22, [226, 228, 232], null, G('plastic'));
  c.rect(2, 13, 28, 15, [60, 200, 160], null, G('plastic'));
  c.rect(4, 22, 26, 24, [170, 172, 178], null, G('plastic'));
  c.rect(20, 16, 27, 20, [20, 22, 28], null, G('glass'));
  c.px(22, 18, [90, 240, 255], [70, 230, 255]); c.px(25, 18, [90, 240, 255], [70, 230, 255]);
  for (const x of [6, 15, 24]) { c.disc(x, 3.5, 3.4, [24, 24, 28], null, G('plastic')); c.px(x + (f ? 1 : -1), 3.5, [90, 90, 96]); }
  c.rect(4, 24, 5, 42, [60, 60, 66], null, G('metal'));
  c.poly([[5, 42], [5, 35], [12, 38.5]], [255, 120, 30], [120, 50, 10], G('plastic'));
  return { c, ax: 15, ay: 0 };
}
function drone(f) {
  const c = canvas(34, 12);
  c.rect(11, 3, 23, 8, [40, 42, 50], null, G('metal'));
  c.rect(1, 7, 33, 8, [60, 62, 70], null, G('metal'));
  for (const x of [1, 27]) c.rect(x, 8, x + 6, 9, [150, 150, 160], null, G('metal'));
  c.rect(14, 1, 20, 3, [26, 26, 30], null, G('plastic'));
  c.px(2, 6, f ? [255, 40, 40] : [90, 20, 20], f ? [255, 30, 30] : null); c.px(31, 6, f ? [40, 255, 90] : [20, 80, 30], f ? [30, 255, 80] : null);
  c.rect(15, 2, 19, 3, [255, 240, 210], [255, 230, 190]);
  return { c, ax: 17, ay: 0 };
}

const hashf = (n) => { let h = Math.imul(n | 0, 0x9E3779B1) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; return (h >>> 8) / 16777216; };

export function installFront(engine, info, opts = {}) {
  const scene = engine.scene;
  const budget = opts.budget || { add: (l) => l, want: (l, on) => { l.enabled = on; } };
  const layers = {}, lights = [], updates = [];
  let enabled = true;
  const band = (name, z) => (layers[name] = layers[name] || scene.addLayer({ name, z, lit: true }));
  const items = [], F = {};
  const frame = (name, it) => { items.push(it); F[name] = items.length - 1; };
  frame('rail', guardRail()); frame('sign', noParking()); frame('cone', cone()); frame('barOn', barrier(true)); frame('barOff', barrier(false));
  frame('pole', utilityPole(1)); frame('robot0', robot(0)); frame('robot1', robot(1)); frame('drone0', drone(0)); frame('drone1', drone(1));
  const tex = scene._resolveTex(packSheet(items, 'calle-delante', 512));
  const put = (L, name, X, o = {}) => {
    const p = parallax(L.z);
    return L.add(tex, { frame: F[name], x: X * p, y: (o.y || 0) * p, scale: p * (o.k || 1), dz: o.dz || 0, flipX: !!o.flip, emissive: o.emissive || 1, tint: o.tint });
  };
  const A = createPlacer();
  const flat = () => ({ relief: 0 });
  const placeKit = (L, piece, X, o = {}) => {
    const p = parallax(L.z);
    const r = A.place(L, piece, X * p, (o.y || 0) * p, { scale: p * KIT * (o.k || 1), flipX: !!o.flip, lights: o.lights === true, each: flat, dz: o.dz || 0, lightGain: 1.2 });
    if (o.lights === true) for (const l of r.lights) { budget.add(l, o.prio || 0.9); lights.push(l); }
    return r;
  };

  // ---- the near kerb
  const kerb = band('front_kerb', -134);
  for (const [x0, n] of [[-260, 5], [400, 3], [1460, 4], [2230, 5]]) for (let i = 0; i < n; i++) put(kerb, 'rail', x0 + i * 66, { dz: -i * 0.05 });
  [[-300, 0], [-40, 1], [612, 2], [1440, 3], [1730, 4], [2200, 5], [2560, 6]].forEach(([X, s]) => placeKit(kerb, makeBollard(300 + s), X));
  for (const X of [250, 1260, 2080]) put(kerb, 'sign', X, { dz: -0.3 });
  for (const X of [720, 1900]) put(kerb, 'pole', X, { dz: 0.5 });
  // traffic lights at the crossing of the road (the zebra of the asphalt at 600 .. 740) and further on
  for (const [X, s, flip] of [[586, 421, false], [1640, 422, true]]) placeKit(kerb, makeTrafficLight(s, { state: s % 2 ? 'red' : 'green' }), X, { lights: true, prio: 0.9, flip, k: 1.1 });
  // lamps of the near kerb between the market's own (380, 1420): the near pavement gets its pools of light
  for (const [X, s] of [[930, 411], [2060, 412]]) placeKit(kerb, makeLampPost(s, { style: 'cobra' }), X, { lights: true, prio: 1.1 });
  // a roadworks corner: cones round an open trench, a barrier with its lamp
  for (const [X, dz] of [[950, -0.2], [978, -0.4], [1086, -0.2], [1112, -0.4]]) put(kerb, 'cone', X, { dz });
  const bar = put(kerb, 'barOn', 1032, { dz: -0.6 });
  const barL = budget.add(scene.addLight({ x: 1032, y: 32, z: kerb.z - 2, color: [1.0, 0.28, 0.12], intensity: 1.4, radius: 70, size: 4, castShadow: false }), 0.8);
  lights.push(barL);
  updates.push((t) => { const on = (Math.floor(t * 1.6) & 1) === 0; bar.frame = on ? F.barOn : F.barOff; budget.want(barL, enabled && on); });

  // ---- the middle of the near pavement
  const mid = band('front_mid', -162);
  [[120, (s) => makeBicycle(s), 1], [1610, (s) => makeBicycle(s), 2], [860, (s) => makeScooter(s, { side: 'left', lights: 'parked' }), 3], [2320, (s) => makeScooter(s, { delivery: true, side: 'right', lights: 'parked' }), 4]]
    .forEach(([X, mkP, s]) => placeKit(mid, mkP(520 + s), X, { flip: s % 2 === 0 }));
  placeKit(mid, makeVendingMachine(531), 520, { lights: true, prio: 1.0 });
  placeKit(mid, makeNewsBox(532), 1180);
  placeKit(mid, makeBikeRack(533), 1540);
  for (const [X, s] of [[330, 1], [1990, 2], [2620, 3]]) placeKit(mid, makePottedPlant(540 + s), X);
  placeKit(mid, makeCrates(551, { w: 44 }), 1330);
  for (const [X, s] of [[760, 1], [2150, 2], [-120, 3]]) placeKit(mid, makeRubbishPile(560 + s, { w: 54 }), X);
  placeKit(mid, makeCardboard(571, { w: 48 }), 2440);
  placeKit(mid, makeGasBottles(572), 2480);
  placeKit(mid, makeMenuBoard(573), 1056);
  placeKit(mid, makeBench(574), 1730);
  const ppl = opts.people;
  if (ppl) {
    ppl.addPerson({ layer: mid, X: 1716, mode: 'sit', dir: 1, Y: 4, dz0: -2 });
    ppl.addPerson({ layer: mid, X: 532, mode: 'phone', dir: -1, dz0: -3 });
    ppl.addPerson({ layer: mid, X: 2296, mode: 'smoke', dir: 1, dz0: -3 });
  }

  // ---- the street's glow on the near pavement: soft lights over the road (the shopfronts and the neon across it,
  //      bounced; shortened by the look like every light), BEHIND the things of the near pavement: their faces stay dark, their cut edges light up (the
  //      claroscuro of shaders/gbuffer.js), and a little of it reaches the slabs
  for (let X = -200, k = 0; X < 2800; X += 460, k++) {
    const l = budget.add(scene.addLight({ x: X, y: 70, z: -86, color: [[1.0, 0.55, 0.85], [0.55, 0.8, 1.0], [1.0, 0.75, 0.45]][k % 3], intensity: 0.55,
      radius: 300, size: 80, castShadow: false }), 0.8);
    lights.push(l);
  }

  // ---- the delivery robot
  const rob = band('front_robot', -178);
  const rb = put(rob, 'robot0', 0);
  updates.push((t) => {
    const span = 2200, d = (t * 26) % (span * 2), X = 200 + (d < span ? d : span * 2 - d), p = parallax(rob.z);
    rb.x = X * p; rb.flipX = d >= span; rb.frame = (Math.floor(t * 6) & 1) ? F.robot1 : F.robot0;
  });

  // ---- bigger and sparser, nearer
  const near = band('front_near', -215);
  placeKit(near, makeRubbishPile(601, { w: 60 }), 300);
  placeKit(near, makeFgMotorbike(602, { layer: 'fg1' }), 1880, { k: 0.7 / KIT });
  for (const [X, dz] of [[1150, 0], [1176, -0.2]]) put(near, 'cone', X, { dz });
  placeKit(near, makeCrates(603, { w: 50 }), 2410);
  // cables with their lamps sagging across the top of the frame (the game's camera looks up: at this depth the frame
  // reaches about y 250; they hang from a little below it)
  for (const [X, s, n] of [[180, 611, 2], [1260, 612, 3], [2150, 613, 2]]) placeKit(near, makeFgCables(s, { w: 380, lamps: n, bare: s % 2 === 0, layer: 'fg1' }), X, { y: 214, k: 0.9 / KIT, lights: true, prio: 0.7 });

  // ---- the courier drone, low across the street, its light on the pavement
  const dr = band('front_drone', -236);
  const ds = put(dr, 'drone0', 0, { emissive: 1.4 });
  const dl = budget.add(scene.addLight({ type: 'spot', x: 0, y: 0, z: dr.z, dirX: 0, dirY: -1, dirZ: 0.1, angle: 0.45, softness: 0.7, color: [0.8, 0.9, 1.0], intensity: 1.6, radius: 200, size: 3, castShadow: false }), 1.0);
  lights.push(dl);
  updates.push((t) => {
    const per = 34, c = (t % per) / per, X = -500 + c * 3400, Y = 132 + Math.sin(t * 0.9) * 10, p = parallax(dr.z);
    ds.x = X * p; ds.y = Y * p; ds.frame = (Math.floor(t * 2.5) & 1) ? F.drone1 : F.drone0;
    dl.x = X; dl.y = Y - 2;
  });

  // ---- right in front of the lens
  const lens = band('front_lens', -268);
  placeKit(lens, makeFgFoliage(701, { from: 'top', w: 160, h: 70, layer: 'fg2' }), 1500, { y: 182, k: 1 / KIT });
  placeKit(lens, makeFgRailing(702, { w: 220, style: 'pipes', layer: 'fg2' }), 2240, { k: 0.6 / KIT });
  placeKit(lens, makeCrates(703, { w: 40 }), 640);

  A.commit();
  let cpuMs = 0;
  scene.onUpdate((t) => {
    t = Math.max(0, t);
    if (!enabled) return;
    const c0 = performance.now();
    for (const u of updates) u(t);
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  });
  function set(on) {
    enabled = on;
    for (const k in layers) layers[k].visible = on;
    for (const l of lights) budget.want(l, on);
  }
  return { set, layers, stats: () => ({ layers: Object.keys(layers).length, sprites: Object.values(layers).reduce((a, L) => a + L.sprites.length, 0), lights: lights.length, cpuMs: +cpuMs.toFixed(3) }) };
}
