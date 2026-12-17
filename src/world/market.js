// AZAHAR - the showcase street: a night market. An ORIGINAL stretch of cyberpunk market street (about 1850 world
// px), assembled only from the city kit (src/art/city/*) on the engine, staged in depth bands like a raked theatre:
//
//   z 4000 / 1400 / 900 / 600   far city: megablocks, skyline strips and towers with warning lights (unlit, hazed)
//   z 340                       SECOND ROW: six of the twelve approved kit buildings across a cross street,
//                               seen above the low buildings and through the alley; big ad panels on it
//   z 150                       inside the alley: laundry lines, a shaft of light, steam
//   z 38.4                      THE FACADE ROW: the other six approved buildings shoulder to shoulder, one alley
//   z 52 / 30 / 6               overhead: cable bundles, festoon bulbs and lanterns crossing at three depths
//   z 16                        against the facades: vending machines, kiosks, crates, bins, plants, menu boards
//   z 0                         the market: food stalls and tables in a loose row (gameplay plane)
//   z -16 / -44 / -72           kerb (lamp posts, trees), near kerb (bollards, scooters, rubbish), parked vehicles
//   z -144 / -240               foreground occluders, blurred: railing, cables, a pillar, foliage
//
// buildMarket(engine) fills engine.scene and returns { camera, bounds, shots, anchors } for the dev page.
// Deterministic: fixed seeds, no Math.random / Date.

import { LAYER_Z, P } from './layout.js';
import { bakePiece } from './bake.js';
import { makeBuilding } from '../art/city/buildings.js';
import { placePiece, flattenPiece, pieceFx, LIGHT } from '../art/city/core.js';
import { makeSkyline, makeTower, makeMegablock, makeGiantAd, makeCrane } from '../art/city/skyline.js';
import { makeAdPanel } from '../art/city/signs.js';
import { makeCableSpan, makeLaundryLine } from '../art/city/attachments.js';
import {
  makeLampPost, makeBollard, makeBin, makeHydrant, makeRubbishPile, makeDebris, makeCrates, makePallet, makeBusShelter,
  makeVendingMachine, makeKiosk, makePottedPlant, makeStreetTree, makeFoodStall, makeStoolSet, makeMarketTable,
  makeMenuBoard, makeGasBottles,
} from '../art/city/props.js';
import { makeCar, makeVan, makeScooter, makeBicycle } from '../art/city/vehicles.js';
import { makeFgRailing, makeFgCables, makeFgPillar, makeFgFoliage } from '../art/city/foreground.js';
import { makeStreetGround, makeGroundTile } from '../art/city/ground.js';
import { createSpriteData } from '../art/spritedata.js';

// ---------------------------------------------------------------------------------------------------------
// Street plan
// ---------------------------------------------------------------------------------------------------------

/** The twelve approved kit buildings (seeds of src/dev/city_sheets.js: 300 + style index * 17 + n * 101). */
const FRONT = [   // the facade row, left to right, from u = FRONT_U0 (facade px, z 38.4)
  { seed: 401, style: 'tenement' },
  { seed: 519, style: 'tile', back: 12 },       // set back 12 world px: room for its scaffold to stand forward
  { seed: 536, style: 'workshop' },             // low: the second row shows over it
  { seed: 587, style: 'galeria', alley: 42 },   // the alley (42 facade px = 46 world px) opens on its left
  { seed: 452, style: 'plaster' },              // low
  { seed: 570, style: 'glass' },
];
const FRONT_U0 = -200;
const BACK = [    // the second row across the cross street (u = layer px at z 340)
  { seed: 553, style: 'plaster', u: -330 },
  { seed: 502, style: 'tenement', u: -26 },
  { seed: 469, style: 'glass', u: 366 },
  { seed: 418, style: 'tile', u: 700 },
  { seed: 486, style: 'galeria', u: 1060 },
  { seed: 435, style: 'workshop', u: 1432 },
];
const Z_ROW2 = 340;

/** Camera range of the static views (world X of the frame centre). */
const BOUNDS = { x0: 300, x1: 1300 };

// how much a light of each tag counts when a piece's lights are thinned out (budget)
const TAG_WEIGHT = { street: 4, shop: 3, sign: 1.2, festoon: 1, lamp: 0.8, vehicle: 0.6, window: 0.3, indicator: 0.2, warning: 0.2, fg: 0 };

// ---------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------

/** A tiny glowing dot (aircraft-warning lamp of a far tower). */
function makeDot(rgb, r = 1) {
  const n = 2 * r + 1, sd = createSpriteData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if ((x - r) * (x - r) + (y - r) * (y - r) > r * r + 0.5) continue;
    const i = (y * n + x) * 4;
    sd.albedo[i] = rgb[0]; sd.albedo[i + 1] = rgb[1]; sd.albedo[i + 2] = rgb[2]; sd.albedo[i + 3] = 255;
    sd.emissive[i] = rgb[0]; sd.emissive[i + 1] = rgb[1]; sd.emissive[i + 2] = rgb[2];
  }
  sd.frames = [{ x: 0, y: 0, w: n, h: n, ax: r + 0.5, ay: r + 0.5 }];
  return sd;
}

/**
 * The `n` strongest declared lights of a piece tree (tag weight x intensity x radius), as a placePiece filter.
 * @param {Object} piece @param {number} n @param {(l: Object) => boolean} [ok]  extra condition
 */
function strongest(piece, n, ok = () => true) {
  const all = [];
  for (const node of flattenPiece(piece)) for (const l of node.piece.lights || []) if (ok(l)) all.push(l);
  const score = (l) => (TAG_WEIGHT[l.tag] === undefined ? 0.5 : TAG_WEIGHT[l.tag]) * (l.intensity || 1) * (l.radius || 80);
  const keep = new Set(all.sort((a, b) => score(b) - score(a)).slice(0, n));
  return (l) => keep.has(l);
}

// ---------------------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------------------

/**
 * Build the night market into an engine.
 * @param {Object} engine  from createEngine
 * @returns {{camera: {x:number, y:number, zoom:number}, bounds: {x0:number, x1:number}, shots: Object, anchors: Object}}
 */
export function buildMarket(engine) {
  const scene = engine.scene;
  const L = (name, z, lit = true) => scene.addLayer({ name, z, lit });
  /** placePiece at WORLD X (and world height Y) of the layer */
  const put = (layer, piece, X, Y = 0, o = {}) => placePiece(layer, piece, X * P(layer.z), Y * P(layer.z), o);
  const fx = [];

  // ---- night: dark cool ambient, teal haze, light rain
  scene.ambient.sky = [0.026, 0.044, 0.074];
  scene.ambient.ground = [0.014, 0.016, 0.024];
  Object.assign(scene.sky, { top: [0.004, 0.008, 0.022], horizon: [0.038, 0.052, 0.088], glow: [0.12, 0.05, 0.10], stars: 0.25 });
  Object.assign(scene.fog, { density: 0.0008, heightFalloff: 0.0036, color: [0.036, 0.072, 0.100] });
  Object.assign(scene.rain, { intensity: 0.32, wind: 0.10 });
  Object.assign(engine.post, { exposure: 1.05, bloom: 0.55, focusNear: -22, focusFar: 72, vignette: 0.45 });

  // ---- layers, far to near
  const far4 = L('far4', 4000, false), sky1400 = L('sky1400', 1400, false), sky900 = L('sky900', 900, false), sky600 = L('sky600', 600, false);
  const row2 = L('row2', Z_ROW2);
  const alleyL = L('alley', 150);
  const wiresFar = L('wiresFar', 52);
  const facade = L('facade', LAYER_Z.facade);
  const wiresMid = L('wiresMid', 30);
  const props = L('props', LAYER_Z.props);
  const wiresNear = L('wiresNear', 6);
  const play = L('play', LAYER_Z.play);
  const kerb = L('kerb', LAYER_Z.kerb);
  const near = L('near', -44);
  const road = L('road', LAYER_Z.road);
  const fg1 = L('fg1', LAYER_Z.fg1);
  const fg2 = L('fg2', LAYER_Z.fg2);

  // ---- far city (pre-lit strips; the fog hazes them by depth), blinking warning lamps on the towers
  const beacon = makeDot([255, 60, 50], 1);
  const flat = { lights: false };
  // every far piece is baked into one flat card (one draw call); the beacons of a layer share one texture and
  // three blink drivers, so they batch too
  const farPiece = (layer, piece, u, seed) => {
    const card = bakePiece(piece, { levels: false });
    layer.add(card.sprite, { x: u, y: 0, ax: card.ax, ay: card.ay });
    const drivers = [0, 1, 2].map((k) => scene.flicker({ type: 'blink', speed: 0.31 + 0.09 * k, depth: 0.95, seed: seed + k }));
    pieceFx(piece).filter((f, i) => f.kind === 'beacon' && i % 3 === 0).forEach((f, i) => {
      layer.add(beacon, { x: u + f.dx, y: f.dy, emissive: 1.2, driver: drivers[i % 3], order: 1 });
    });
  };
  farPiece(far4, makeMegablock(3, { depth: 'far', w: 520, h: 300 }), -80, 11);
  farPiece(far4, makeGiantAd(5, { depth: 'far' }), 330, 12);
  farPiece(sky1400, makeSkyline(11, { depth: 'far', w: 1536, h: 330, density: 0.8 }), -470, 21);
  farPiece(sky1400, makeTower(23, { depth: 'far', kind: 'needle', h: 420 }), 470, 22);
  farPiece(sky900, makeSkyline(51, { depth: 'mid', w: 1536, h: 430, density: 0.7 }), -480, 31);
  farPiece(sky600, makeSkyline(18, { depth: 'near', w: 1664, h: 500, density: 0.6 }), -520, 41);
  farPiece(sky600, makeCrane(10, { depth: 'near', side: 'left' }), 760, 42);
  // dark "city floor" under the far layers
  const asphalt = makeGroundTile('asphalt', 4, { w: 128, d: 128 });
  scene.addGround({ x0: -90000, x1: 90000, z0: Z_ROW2 - 10, z1: 14000, tex: asphalt.sprite, tileW: 128, tileD: 128, lit: false, reflective: false, tint: [0.10, 0.11, 0.15] });

  // ---- second row: six approved buildings, each baked into ONE pixel-volume stack (bake.js), with a few of
  //      its own sign lights
  const pR = P(Z_ROW2);
  for (const d of BACK) {
    const b = makeBuilding(d.seed, { style: d.style });
    const card = bakePiece(b);
    row2.add(card.sprite, { x: d.u, y: 0, ax: card.ax, ay: card.ay, tint: [0.80, 0.84, 0.96], emissive: 1.0, step: 2 });
    const keep = strongest(b, 1, (l) => l.tag === 'sign');
    for (const n of flattenPiece(b)) {
      for (const l of n.piece.lights || []) {
        if (!keep(l)) continue;
        scene.addLight({ x: (d.u + n.x + l.dx) / pR, y: (n.y + l.dy) / pR, z: Z_ROW2 - 20, color: l.color, intensity: 1.2, radius: 260, size: 12, castShadow: false });
      }
    }
  }
  // big ad panels on the cross street, each washing its wall with its colour
  const adPanel = (seed, brand, u, v, col, w = 136, h = 80, pulse = null) => {
    const r = placePiece(row2, makeAdPanel(seed, { brand, w, h }), u, v, { lights: false, sprite: { step: 2 }, emissive: 1.1 });
    const l = scene.addLight({ x: u / pR, y: (v + h / 2) / pR, z: Z_ROW2 - 30, color: col, intensity: 1.5, radius: 200, size: 20, castShadow: false });
    if (pulse) { l.driver = pulse; for (const s of r.sprites) s.driver = pulse; }
  };
  // the cyan panel breathes slowly (one of the two pulsing lights of the street)
  adPanel(3, 'iris', 300, 335, LIGHT.cyan, 136, 80, scene.flicker({ type: 'pulse', speed: 0.22, depth: 0.4, seed: 3 }));
  adPanel(4, 'caldo', 1010, 300, LIGHT.amber, 120, 72);

  // ---- the facade row
  const pF = P(LAYER_Z.facade);
  let u = FRONT_U0;
  const front = [];
  // the kit's exploded drawing (piece.gap) brings balconies, scaffolds and signs well forward of the wall (up to
  // -67 world px): lower the gap of a building just enough that none of its slabs comes in front of the stalls
  const FACADE_FRONT = 4 - LAYER_Z.facade;
  const gapFor = (b, dz0 = 0) => {
    let k = 1;
    while (k > 0 && Math.min(...flattenPiece(b, undefined, k).map((n) => n.dz)) + dz0 < FACADE_FRONT) k = Math.max(0, +(k - 0.05).toFixed(2));
    return k;
  };
  for (const d of FRONT) {
    if (d.alley) u += d.alley;
    const b = makeBuilding(d.seed, { style: d.style });
    const keep = strongest(b, 4, (l) => l.tag !== 'window' && l.tag !== 'indicator' && l.tag !== 'warning');
    const dz = d.back || 0, gap = gapFor(b, dz);
    const r = placePiece(facade, b, u, 0, { lights: keep, radiusGain: 1.5, dz, gap });
    // pair every placed light with the sprite of its own slab (placePiece walks flattenPiece, with the same gap
    // factor, in the same order)
    const pairs = [];
    let j = 0;
    flattenPiece(b, undefined, gap).forEach((n, i) => {
      for (const l of n.piece.lights || []) if (keep(l)) pairs.push({ spec: l, light: r.lights[j++], sprite: r.sprites[i], small: n.piece !== b && n.piece.w * n.piece.h < 12000 });
    });
    front.push({ ...d, u0: u, u1: u + b.info.w, x0: u / pF, x1: (u + b.info.w) / pF, h: b.info.h, roofY: b.info.roofY, pairs, gap });
    fx.push(...r.fx.filter((f) => f.kind !== 'drip'));
    u += b.info.w;
  }
  // two plain closers beyond the ends, so that the wide cine frames never run out of street
  for (const [seed, style, side] of [[777, 'plaster', -1], [888, 'tenement', 1]]) {
    const b = makeBuilding(seed, { style, floors: 4, billboard: false });
    placePiece(facade, b, side < 0 ? FRONT_U0 - b.info.w : u, 0, { lights: strongest(b, 2, (l) => l.tag === 'shop' || l.tag === 'sign'), radiusGain: 1.4, gap: gapFor(b) });
  }
  // a set-back facade shows the return walls of its two neighbours, which stand forward of it
  const retWall = makeGroundTile('concrete', 11, { w: 64, d: 64 });
  front.forEach((f, i) => {
    if (!f.back) return;
    for (const [x, nb, facing] of [[f.x0, front[i - 1], 1], [f.x1, front[i + 1], -1]]) {
      if (!nb || nb.back) continue;
      scene.addWall({ x, z0: LAYER_Z.facade, z1: LAYER_Z.facade + f.back, y0: 0, y1: (nb.roofY || nb.h) / pF, tex: retWall.sprite, tileW: 64, tileH: 64, facing, gloss: 0.35, tint: [0.4, 0.4, 0.5] });
    }
  });
  // dying neons and a humming tube: a sign slab and its light share one slow driver
  [[0, 'neon', 0.45, 0.9], [2, 'neon', 0.35, 0.85], [3, 'buzz', 0.6, 0.35], [4, 'neon', 0.4, 0.9]].forEach(([bi, type, speed, depth], k) => {
    const pr = front[bi].pairs.find((q) => q.spec.tag === 'sign' && q.small);
    if (!pr) return;
    const drv = scene.flicker({ type, speed, depth, seed: 40 + k });
    pr.sprite.driver = drv;
    pr.light.driver = drv;
  });
  const alley = { x0: front[2].x1, x1: front[3].x0 };
  const alleyMid = (alley.x0 + alley.x1) / 2;

  // ---- the alley: wet setts, the two flank walls, laundry, a thin shaft of light from above, steam, a far glow
  const setts = makeGroundTile('setts', 6, { w: 64, d: 64 });
  const conc = makeGroundTile('concrete', 8, { w: 64, d: 64 });
  scene.addGround({ x0: alley.x0, x1: alley.x1, z0: LAYER_Z.facade, z1: Z_ROW2 - 10, tex: setts.sprite, tileW: 64, tileD: 64, gloss: 0.9, puddles: 0.7, seed: 9 });
  scene.addWall({ x: alley.x0, z0: LAYER_Z.facade, z1: 280, y0: 0, y1: front[2].h / pF, tex: conc.sprite, tileW: 64, tileH: 64, facing: 1, tint: [0.42, 0.42, 0.5] });
  scene.addWall({ x: alley.x1, z0: LAYER_Z.facade, z1: 280, y0: 0, y1: front[3].h / pF, tex: conc.sprite, tileW: 64, tileH: 64, facing: -1, tint: [0.42, 0.42, 0.5] });
  const pA = P(alleyL.z), wA = Math.round((alley.x1 - alley.x0) * pA);
  placePiece(alleyL, makeLaundryLine(3, { w: wA, drop: 6 }), alley.x0 * pA, 165 * pA, flat);
  placePiece(alleyL, makeLaundryLine(7, { w: wA, drop: 4, fill: 0.5 }), alley.x0 * pA, 245 * pA, { ...flat, dz: 60 });
  // a slanted beam from a high window on the left flank down across the alley, kept faint (volumetric 0.04) so
  // it does not add to the blurred second-row signs and wet-sett reflections that already light the gap
  scene.addLight({ type: 'spot', x: alley.x0 + 2, y: 260, z: 90, dirX: 0.35, dirY: -1, dirZ: -0.2, angle: 0.12, softness: 0.6, color: [0.62, 0.86, 1.0], intensity: 1.6, radius: 330, size: 4, volumetric: 0.04, castShadow: false });
  scene.addLight({ x: alleyMid, y: 40, z: 300, color: LIGHT.magenta, intensity: 1.2, radius: 200, size: 10, driver: scene.flicker({ type: 'pulse', speed: 0.17, depth: 0.5, seed: 8 }) });
  scene.addLight({ x: alleyMid - 8, y: 120, z: 110, color: LIGHT.sodium, intensity: 0.9, radius: 120, size: 4 });
  fx.push({ kind: 'steam', x: alleyMid + 6, y: 4, z: 130, big: true });

  // ---- overhead: cable bundles and festoons at three depths
  const span = (layer, seed, X, Y, w, o) => put(layer, makeCableSpan(seed, { w, ...o }), X, Y, { lights: o.festoon || o.lamp ? undefined : false, lightGain: 1.6, radiusGain: 2.2 });
  [[-120, 300, 200], [100, 330, 180], [300, 290, 220], [560, 320, 200], [780, 300, 190], [1000, 335, 210], [1240, 305, 200], [1460, 325, 220]]
    .forEach(([X, Y, w], i) => span(wiresFar, 40 + i, X, Y, w, { n: 3 + (i % 2), drop: 16 + (i % 3) * 5 }));
  [[-60, 250, 230, 'warm'], [300, 240, 260, false], [620, 255, 230, 'mixed'], [980, 245, 250, false], [1300, 252, 240, 'amber']]
    .forEach(([X, Y, w, f], i) => span(wiresMid, 60 + i, X, Y, w, { n: 2, drop: 22, festoon: f || undefined, shoes: i === 3 }));
  [[60, 215, 260, 'mixed'], [520, 205, 250, false], [880, 220, 260, 'warm'], [1260, 210, 250, false]]
    .forEach(([X, Y, w, f], i) => span(wiresNear, 80 + i, X, Y, w, { n: 2, drop: 26, festoon: f || undefined, lamp: !f && i === 1 }));

  // ---- against the facades (props layer, z 16)
  const prop = (piece, X, o = {}) => { const r = put(props, piece, X, 0, { lights: strongest(piece, 1), ...o }); fx.push(...r.fx); return r; };
  prop(makeVendingMachine(4, { kind: 'drinks' }), -40);
  prop(makeVendingMachine(67, { kind: 'snacks' }), -2);
  prop(makeCrates(2), 175, flat);
  prop(makeKiosk(5, { kind: 'phone' }), 372, flat);   // its screen glows on its own; a 50 px light is not worth 2 draws
  prop(makePottedPlant(41, { kind: 'palm' }), 470, flat);
  prop(makeBin(52, { kind: 'dumpster' }), 735, flat);
  prop(makeGasBottles(2, { n: 3 }), 905, flat);
  prop(makeMenuBoard(4, { kind: 'totem' }), 980, flat);
  prop(makeCrates(3, { w: 70 }), 1095, flat);
  prop(makeVendingMachine(60, { kind: 'drinks' }), 1225);
  prop(makePallet(9, { load: 'boxes' }), 1335, flat);
  const shelter = makeBusShelter(2, { side: 'left' });
  prop(shelter, 1600, { lights: strongest(shelter, 2) });

  // ---- the market (gameplay plane, z 0): stalls and tables with gaps to walk through
  // one warm bulb light per stall (the middle bulb of the front posts, made to carry the other two)
  const stall = (piece, X) => {
    let bulb = null;
    for (const n of flattenPiece(piece)) for (const l of n.piece.lights || []) {
      if (l.tag === 'festoon' && (!bulb || Math.abs(n.x + l.dx) < Math.abs(bulb.x))) bulb = { l, x: n.x + l.dx };
    }
    const r = put(play, piece, X, 0, { caster: 0, lights: (l) => bulb && l === bulb.l, lightGain: 2.2, radiusGain: 2.2 });
    fx.push(...r.fx.filter((f) => f.kind !== 'drip'));
    return r;
  };
  stall(makeFoodStall(11, { kind: 'noodles' }), 110);
  put(play, makeMarketTable(20, { goods: 'gadgets' }), 255, 0, flat);
  stall(makeFoodStall(12, { kind: 'grill' }), 430);
  put(play, makeStoolSet(3, { n: 4, table: true }), 548, 0, flat);
  stall(makeFoodStall(89, { kind: 'fruit', w: 116 }), 690);
  put(play, makeMarketTable(21, { goods: 'clothes' }), 905, 0, { lightGain: 1.4, radiusGain: 1.6 });
  stall(makeFoodStall(80, { kind: 'noodles', w: 102 }), 1050);
  put(play, makeStoolSet(1), 1150, 0, flat);
  stall(makeFoodStall(98, { kind: 'grill', w: 122 }), 1290);
  put(play, makeMarketTable(22, { goods: 'jars' }), 1440, 0, flat);
  stall(makeFoodStall(13, { kind: 'fruit' }), 1560);

  // ---- kerb (z -16): lamp posts (spots with visible cones), trees, the kerb face
  const lamp = (seed, X, o) => {
    const r = put(kerb, makeLampPost(seed, { style: 'cobra', ...o }), X, 0, { caster: 0, lights: (l) => l.tag === 'street', lightGain: 2.2, radiusGain: 1.5 });
    for (const l of r.lights) l.volumetric = 0.85;
  };
  lamp(3, 20, { side: 'right' });
  lamp(36, 560, { side: 'left', banner: true });
  lamp(4, 1000, { side: 'right', banner: true });
  lamp(41, 1500, { side: 'left' });
  const orange = makeStreetTree(56, { kind: 'orange', layers: 10, bulbs: true });
  put(kerb, orange, 300, 0, { caster: 0, lights: strongest(orange, 1), lightGain: 1.4, radiusGain: 1.6 });
  put(kerb, makeStreetTree(6, { kind: 'plane', layers: 8 }), 1370, 0, { caster: 0, lights: false });

  // ---- near kerb (z -44): bollards, hydrant, rubbish, scooters, a bicycle
  [470, 505, 950, 985].forEach((X, i) => put(near, makeBollard(1 + i, { kind: 'steel' }), X, 0, flat));
  put(near, makeHydrant(1), 760, 0, flat);
  put(near, makeRubbishPile(3, { w: 70 }), 840, 0, flat);
  put(near, makeDebris(2, { w: 96 }), 1180, 0, flat);
  put(near, makeScooter(2, { delivery: true, side: 'right', lights: 'parked' }), 190, 0, { caster: 0, lights: false });
  put(near, makeBicycle(5, { load: 'basket', side: 'left' }), 1215, 0, flat);
  put(near, makeScooter(4, { side: 'left', lights: 'off' }), 1650, 0, flat);

  // ---- road (z -72): parked vehicles at the two ends of the view
  put(road, makeCar(3, { body: 'saloon', roof: 'taxi', side: 'right', lights: 'parked' }), -120, -6, { caster: 1, lights: (l) => l.tag === 'sign' || l.type === 'point' });
  put(road, makeVan(13, { livery: 1, side: 'left', lights: 'parked' }), 1800, -6, { caster: 1, lights: (l) => l.type === 'point' });

  // ---- foreground (blurred, dark, sparse)
  put(fg1, makeFgRailing(1, { style: 'bars', w: 368, layer: 'fg1' }), -330, 0, flat);
  put(fg1, makeFgCables(2, { w: 520, bare: true, lamps: 3, layer: 'fg1' }), 600, 360 / P(LAYER_Z.fg1), flat);
  put(fg2, makeFgPillar(2, { kind: 'steel', layer: 'fg2' }), 1150, 0, flat);
  put(fg1, makeFgFoliage(1, { from: 'top', layer: 'fg1' }), 1700, 356 / P(LAYER_Z.fg1), flat);

  // ---- ground: road, sidewalk, kerb face, a strip of asphalt up to the lens
  const st = makeStreetGround(5, { w: 512, crossing: false });
  const GX0 = -1024, GX1 = 2560;
  for (const g of [st.road, st.sidewalk]) {
    scene.addGround({ x0: GX0, x1: GX1, z0: g.info.z0, z1: g.info.z1, y: g.info.y, tex: g.sprite, tileW: g.info.tileW, tileD: g.info.tileD, gloss: 0.95, puddles: g === st.road ? 0.75 : 0.55, seed: 3 });
  }
  scene.addGround({ x0: GX0, x1: GX1, z0: -360, z1: st.road.info.z0, y: st.road.info.y, tex: asphalt.sprite, tileW: 128, tileD: 128, gloss: 0.9, puddles: 0.6, seed: 5 });
  const pK = P(LAYER_Z.kerb);
  for (let X = GX0; X < GX1; X += 512) placePiece(kerb, st.kerb, X * pK, -6 * pK, { scale: pK, lights: false });

  // ---- steam and smoke from the stalls and the alley vent
  for (const f of fx) {
    if (f.kind !== 'steam' && f.kind !== 'smoke') continue;
    const smoke = f.kind === 'smoke';
    scene.addEmitter({
      x: f.x, y: f.y, z: f.z, rate: f.big ? 10 : 9, life: [2.4, 4.2], vel: [2, smoke ? 16 : 12], spread: 0.35, drag: 0.35,
      size: [5, f.big ? 30 : (smoke ? 24 : 20)], color: smoke ? [0.6, 0.57, 0.55] : [0.85, 0.88, 0.92], alpha: [smoke ? 0.34 : 0.5, 0],
      blend: 'alpha', shape: 'soft', lit: true, turbulence: 5, area: [8, 2], max: 160,
    });
  }
  // pre-roll the particles so a still at t = 1 already shows the plumes
  if (engine.particles) for (let i = 0; i < 120; i++) engine.particles.update(-4 + i / 30, 1 / 30);

  // default (static) view: a little under head height, tilted up a touch so the roofs of the low buildings and
  // the second row behind them come into the top of the frame
  const camera = { x: 800, y: 120, zoom: 0.9 };
  Object.assign(engine.camera, camera, { shiftY: -22, pitch: 6 * Math.PI / 180, roll: 0, fisheye: 0.1 });

  return {
    camera, bounds: BOUNDS,
    shots: {
      opening: {
        shake: 0.6, seed: 5,
        keys: [
          { t: 0, x: 280, y: 30, shiftY: 26, zoom: 0.86, pitch: 13, roll: -5, fisheye: 0.22 },
          { t: 5, x: 470, y: 33, shiftY: 22, zoom: 0.86, pitch: 12, roll: -3.5, fisheye: 0.21 },
          { t: 10, x: 700, y: 40, shiftY: 12, zoom: 0.88, pitch: 10.5, roll: -1.5, fisheye: 0.19 },
          { t: 14, x: 840, y: 58, shiftY: -4, zoom: 0.9, pitch: 7.5, roll: 0.5, fisheye: 0.16 },
        ],
      },
      market: {
        shake: 0.5, seed: 9,
        keys: [
          { t: 0, x: 1500, y: 40, shiftY: 10, zoom: 0.9, pitch: 11, roll: 4, fisheye: 0.18 },
          { t: 7, x: 1200, y: 90, shiftY: -14, zoom: 0.9, pitch: 6.5, roll: 0.5, fisheye: 0.15 },
          { t: 14, x: 880, y: 140, shiftY: -36, zoom: 0.92, pitch: 3, roll: -3, fisheye: 0.12 },
        ],
      },
      walk: {
        shake: 0.45, seed: 3,
        keys: [
          { t: 0, x: 300, y: 140, shiftY: -40, zoom: 0.94, pitch: 3.5, roll: 0.8, fisheye: 0.1 },
          { t: 6, x: 800, y: 150, shiftY: -44, zoom: 0.94, pitch: 3, roll: -0.6, fisheye: 0.1 },
          { t: 12, x: 1300, y: 136, shiftY: -38, zoom: 0.94, pitch: 4, roll: 0.6, fisheye: 0.1 },
        ],
      },
    },
    anchors: { alley: [alleyMid, 0, 60] },
  };
}
