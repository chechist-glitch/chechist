// AZAHAR - the showcase street: a night market at the bottom of a CYBERPUNK CANYON. An original stretch of street
// (about 2000 world px) built only from the city kit (src/art/city/*) on the engine, staged in depth bands:
//
//   z 5000            the far wall: fused megablocks with thousands of lit windows, giant adverts, beacons;
//                     two narrow notches show the smog glow of the sky (unlit, baked, hazed bluest)
//   z 2200 / 900      third and fourth rows of towers and megablocks (unlit, baked strips, hazier and bluer
//                     with distance), blinking warning beacons
//   z 600 .. 720      SKY LANE 2 (kept empty for flying traffic between the towers)
//   z 340             SECOND ROW: kit buildings with tower shafts on top, each baked into one pixel-volume card
//   z 150             inside the alley: laundry lines, a shaft of light, steam
//   z 38.4            THE FRONT ROW: six kit buildings (+ two closers) as tower plinths, with a 12 .. 26 storey
//                     shaft on each (src/art/city/towers.js); enclosed skybridges across the gaps, holograms.
//                     Their ground storeys are rebuilt as twelve SHOP SLOTS for the interiors (storefront.js,
//                     contract ref/interiores/CONTRATO.md), each with its walk-in room behind the glass (makeRoom)
//   z 52 / 30 / 22 / 6  overhead cables and festoons; high cables between the towers (z 22, y 560 .. 960)
//   z -20 .. -40      SKY LANE 1 above the pavement (y 330 .. 470), kept empty
//   z 16 / 0          against the facades / the market plane (gameplay): props, a few stalls clear of the shops
//   z -16 / -44       kerb and the far gutter: lamp posts, trees, bins, news boxes; the gutter is streetfloor.js
//   z -72             the road lane: kept EMPTY for traffic (life & ambience session)
//   z -144 .. -272    the near pavement, blurred: lamp posts, machines, people, plants, cables (streetfloor.js)
//
// Every lit layer is placed through an atlas (atlas.js): all its slabs share one or two textures, so the street
// costs a few draw calls per layer whatever the number of slabs; the budget goes to lights and planes.
//
// buildMarket(engine) fills engine.scene and returns { camera, bounds, shots, anchors, shops, cutaways, doors,
// lanes } for the dev page and the game. Deterministic: fixed seeds, no Math.random / Date.

import { LAYER_Z, P } from './layout.js';
import { bakePiece } from './bake.js';
import { createPlacer } from './atlas.js';
import { placeStreetFloor } from './streetfloor.js';
import { stripGround, planGround, buildGroundStorey, slotRecord } from './storefront.js';
import { makeRoom, placeRoom } from '../art/city/interiors.js';
import { floorSlots, placeFloorRoom } from '../art/city/floors.js';
import { linkSupports, makeFoundation } from '../art/city/structure.js';
import { makeNewsBox, makeVendingBox, makeBikeRack, makeCardboard, makeLitter } from './clutter.js';
import { makeBuilding, GROUND_H, FLOOR_H } from '../art/city/buildings.js';
import { flattenPiece, pieceFx, LIGHT, M, Rng } from '../art/city/core.js';
import { makeShaft, makeSkybridge, makeGlowDot } from '../art/city/towers.js';
import { makeMegablock, makeGiantAd } from '../art/city/skyline.js';
import { makeFarStrip, makeFarTower } from '../art/city/farcity.js';
import { createSpriteData } from '../art/spritedata.js';
import { makeAdPanel, makeBladeSign, SIGN_TEXTS } from '../art/city/signs.js';
import { makeCableSpan, makeLaundryLine, makeGallery, makeMetalStair, makeBalcony, makeACUnit, makeFireEscape, makeRailing, makeBay, makeHighDoor, makeSignPole } from '../art/city/attachments.js';
import { makeDeckEdge, makeFountain, makeMotorwaySpan, makePier } from '../art/city/plaza.js';
import { makeRoofSet, ROOF_DZ } from '../art/city/roofs.js';
import {
  makeLampPost, makeBin, makeRubbishPile, makeCrates, makePallet, makeBench,
  makeVendingMachine, makePottedPlant, makeStreetTree, makeFoodStall, makeStoolSet, makeMarketTable,
  makeMenuBoard, makeGasBottles,
} from '../art/city/props.js';
import { makeStreetGround, makeGroundTile } from '../art/city/ground.js';

// ---------------------------------------------------------------------------------------------------------
// Street plan
// ---------------------------------------------------------------------------------------------------------

/**
 * The front row, left to right from u = FRONT_U0 (facade px, z 38.4). seed / style: the approved kit
 * buildings of S1 (src/dev/city_sheets.js). slots: the shop slots of the rebuilt ground storey (contract kind,
 * size of SLOT_SIZES, kit shop module, door side, sign text). tower: the shaft (x0 .. x1 on the plinth, storeys,
 * set-back dz in world px).
 */
// rooms behind the upper storeys (floors.js, built on demand): first = the kinds of the plinth's first storeys
// in order, base = the rest of the plinth, tower = the shaft
const FLOOR_KINDS_OF = {
  b0: { first: ['almacen'], base: ['vivienda', 'abarrotada'], tower: ['vivienda', 'abarrotada', 'vivienda', 'oficina', 'escalera'] },
  b1: { first: ['capsulas'], base: ['hotel', 'capsulas'], tower: ['hotel', 'hotel', 'capsulas', 'escalera'] },
  b2: { first: ['taller'], base: ['taller', 'almacen'], tower: ['taller', 'servidores', 'almacen', 'oficina'] },
  b3: { first: ['consulta', 'cocina'], base: ['consulta', 'vivienda'], tower: ['consulta', 'consulta', 'vivienda', 'oficina'] },
  b4: { first: ['karaoke'], base: ['karaoke', 'almacen'], tower: ['karaoke', 'vivienda', 'abarrotada', 'karaoke'] },
  b5: { first: ['gimnasio'], base: ['oficina', 'gimnasio'], tower: ['oficina', 'servidores', 'gimnasio', 'oficina'] },
  b6: { first: ['almacen'], base: ['karaoke', 'vivienda'], tower: ['vivienda', 'abarrotada', 'gimnasio', 'vivienda'] },
  closer: { first: [], base: ['vivienda', 'abarrotada'], tower: ['vivienda', 'abarrotada', 'escalera'] },
};

export const FRONT = [
  {
    id: 'b0', seed: 401, style: 'tenement', w: 446, floors: 4, pier: 'concDark',
    slots: [{ kind: 'super', size: 'ancho', type: 'grocer', door: 'right', text: 'スーパー 24H' }, { kind: 'kiosco', size: 'kiosco', type: 'food', door: 'left', text: 'スマホ' }],
    tower: { x0: 28, x1: 330, floors: 18, dz: 12, styles: ['loggia', 'ribbon'] },
  },
  {
    id: 'b1', seed: 519, style: 'tile', w: 336, floors: 5, pier: 'tileBlack',
    slots: [{ kind: 'capsulas', size: 'doble', type: 'hotel', door: 'centre', text: 'カプセル' }, { kind: 'farmacia', size: 'pequeno', type: 'pharmacy', door: 'right' }],
    tower: { x0: 30, x1: 318, floors: 26, dz: 10, styles: ['tile', 'curtain', 'panel'] },
  },
  {
    id: 'b2', seed: 536, style: 'workshop', w: 281, floors: 3, pier: 'metal',
    slots: [{ kind: 'taller', size: 'mediano', type: 'repair', door: 'left' }],
    tower: { x0: 16, x1: 236, floors: 14, dz: 16, styles: ['panel', 'loggia'] },
  },
  {
    id: 'b3', seed: 587, style: 'galeria', w: 362, floors: 5, pier: 'stone', alley: 42,
    slots: [{ kind: 'fideos', size: 'mediano', type: 'noodle', door: 'right' }, { kind: 'clinica', size: 'pequeno', type: 'pharmacy', door: 'left', text: '医院' }],
    tower: { x0: 44, x1: 352, floors: 22, dz: 12, styles: ['ribbon', 'tile', 'curtain'] },
  },
  {
    id: 'b4', seed: 452, style: 'plaster', w: 320, floors: 3, pier: 'concDark',
    slots: [{ kind: 'bar', size: 'mediano', type: 'bar', door: 'left' }, { kind: 'club', size: 'pequeno', w: 92, type: 'hotel', door: 'centre', text: 'クラブ月' }],
    tower: { x0: 50, x1: 286, floors: 16, dz: 14, styles: ['curtain', 'panel'] },
  },
  {
    id: 'b5', seed: 570, style: 'glass', w: 300, floors: 5, pier: 'metal',
    slots: [{ kind: 'salon', size: 'doble', w: 132, type: 'arcade', door: 'centre', text: 'スロット' }, { kind: 'lavanderia', size: 'pequeno', type: 'laundromat', door: 'right' }],
    tower: { x0: 22, x1: 280, floors: 22, dz: 10, styles: ['panel', 'loggia', 'ribbon'] },
  },
  {
    id: 'b6', seed: 888, style: 'tenement', w: 440, floors: 4, pier: 'stone',
    slots: [{ kind: 'recreativos', size: 'ancho', type: 'arcade', door: 'centre', text: 'ゲームセンター' }],
    tower: { x0: 70, x1: 400, floors: 16, dz: 12, styles: ['tile', 'panel'] },
  },
];
const FRONT_U0 = -250;
const LEFT_CLOSER = { seed: 777, style: 'plaster', w: 300, floors: 4, tower: { x0: 20, x1: 270, floors: 14, dz: 12, styles: ['panel', 'curtain'] } };

/**
 * The second row across the cross street (u = layer px at z 340): kit buildings, each with its own shape, baked.
 * shape: tower (a shaft on the plinth, default) | stepped (three set-back segments) | slim (a narrow tall shaft) |
 * low (an old block of a few storeys and no shaft: the far city shows over it); styles: the shaft's segments;
 * roof: 'billboard' (a roof billboard on the shaft); bridge: a skybridge to the next tower on the right.
 */
const BACK = [
  { seed: 611, style: 'tile', u: -1060, floors: 12, roof: 'billboard', bridge: true },
  { seed: 620, style: 'workshop', u: -700, floors: 0, shape: 'low' },
  { seed: 553, style: 'plaster', u: -380, floors: 13, shape: 'stepped', styles: ['loggia', 'panel', 'tile'] },
  { seed: 502, style: 'tenement', u: -40, floors: 9, bridge: true },
  { seed: 469, style: 'glass', u: 330, floors: 11, shape: 'slim', styles: ['curtain', 'ribbon'] },
  { seed: 418, style: 'tile', u: 690, floors: 10, roof: 'billboard' },
  { seed: 486, style: 'galeria', u: 1040, floors: 12, shape: 'stepped', styles: ['panel', 'loggia', 'curtain'], bridge: true },
  { seed: 435, style: 'workshop', u: 1410, floors: 11, styles: ['ribbon', 'tile'] },
  { seed: 644, style: 'plaster', u: 1780, floors: 0, shape: 'low' },
];
const Z_ROW2 = 340;

/** Lanes kept empty for the moving things of the life & ambience session (world px). */
const LANES = {
  road: { z: -72, y: -6, x0: -1024, x1: 2560 },
  sky: [{ z0: -40, z1: -20, y0: 330, y1: 470 }, { z0: 600, z1: 720, y0: 560, y1: 1000 }],
};

/** Camera range of the static views (world X of the frame centre). */
const BOUNDS = { x0: 300, x1: 1300 };

// how much a light of each tag counts when a piece's lights are thinned out (budget)
const TAG_WEIGHT = { street: 4, shop: 3, sign: 1.2, festoon: 1, lamp: 0.8, vehicle: 0.6, window: 0.3, indicator: 0.2, warning: 0.2, fg: 0 };

// ---------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------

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

/**
 * Mix a baked far card towards the haze of its row: albedo and emission blend to `rgb` by k (more at the
 * bottom, kb) and the emission is scaled by e. In place. @param {Object} sd @param {number[]} rgb 0..255
 */
function haze(sd, rgb, k, kb, e) {
  // aerial perspective without flattening the row into one blue: two thirds of the old haze, the emission (windows,
  // neon) kept nearly whole, and low down the smog lit from below by the city (warm magenta) instead of the sky's blue
  const H = sd.h, SMOG = [96, 62, 82];
  for (let y = 0; y < H; y++) {
    const v = y / Math.max(1, H - 1), t = (k + (kb - k) * v) * 0.66, g = v * v * v * 0.18;
    let i = y * sd.w * 4;
    for (let x = 0; x < sd.w; x++, i += 4) {
      if (!sd.albedo[i + 3]) continue;
      for (let c = 0; c < 3; c++) {
        const a = sd.albedo[i + c] * (1 - t) + rgb[c] * t;
        sd.albedo[i + c] = Math.round(a * (1 - g) + SMOG[c] * g);
        sd.emissive[i + c] = Math.min(255, Math.round(sd.emissive[i + c] * e * (1 - t * 0.2)));
      }
    }
  }
  return sd;
}

// ---------------------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------------------

/**
 * Build the night market canyon into an engine.
 * @param {Object} engine  from createEngine
 * @returns {Object} { camera, bounds, shots, anchors, shops, cutaways, doors, lanes, rooms, floors, placeFloorRoom }
 *          floors: one record per room of every storey and stretch of facade of every front building (floors.js
 *          floorSlots: rooms of mixed sizes, halls two or three storeys high with mezzanines);
 *          placeFloorRoom(engine, floor, o): builds the room behind that storey and the structure inside its walls,
 *          on demand -> { sprites, pieces, structure, remove() }; foundations: the cimiento-<building> band of every
 *          front building (always there); climb: [{ kind: 'ladder'|'ledge'|'pipe'|'fireEscape'|'wall', x0, x1, y0, y1, z }]
 *          what can be grabbed or climbed; platforms: [{ x0, x1, y, z, kind }] what can be stood on (world px)
 *          entrances: [{ x, y, z, kind, room, floor, x0, x1, to?, toRoom? }] the ways in at height (kind 'pasarela',
 *          'terraza', 'balcon', 'ventana', 'escalera'; y: the floor of the way in; room: the floor record behind, as
 *          placeFloorRoom takes it) and, with to (the other room's id), the ways between rooms ('puerta', 'escalera',
 *          'ascensor')
 * o.onProgress(p, step): called between the steps of the build, p 0..1 (a loading screen; marketSteps lets it draw
 * between them)
 */
export function buildMarket(engine, o = {}) {
  const it = marketSteps(engine);
  for (let r = it.next(); ; r = it.next()) {
    if (r.done) return r.value;
    if (o.onProgress) o.onProgress(r.value[0], r.value[1]);
  }
}

/** Where each step of the build starts, as a share of its time (measured on a desktop): the progress of marketSteps. */
const STEP_AT = [['far', 0], ['back', 0.157], ['front', 0.318], ['closer', 0.69], ['bridges', 0.709], ['plaza', 0.714], ['roofs', 0.721],
  ['stalls', 0.727], ['kerb', 0.733], ['atlas', 0.744], ['steam', 0.999], ['end', 1]];

/** buildMarket one step at a time: yields [p 0..1, step] between the steps and returns what buildMarket returns. */
export function* marketSteps(engine) {
  const at = (step, k = 0) => { const i = STEP_AT.findIndex((s) => s[0] === step); return STEP_AT[i][1] + (STEP_AT[i + 1][1] - STEP_AT[i][1]) * k; };
  const scene = engine.scene;
  const L = (name, z, lit = true) => scene.addLayer({ name, z, lit });
  const A = createPlacer();
  /** place a piece at WORLD X (and world height Y) of a layer, through the atlas */
  const put = (layer, piece, X, Y = 0, o = {}) => A.place(layer, piece, X * P(layer.z), Y * P(layer.z), o);
  const fx = [];
  const usedText = new Set();

  // ---- night in the canyon: dark cool ambient, a smog glow where the sky shows, haze that stays thick up high
  scene.ambient.sky = [0.026, 0.040, 0.070];
  scene.ambient.ground = [0.030, 0.026, 0.040];
  Object.assign(scene.sky, { top: [0.010, 0.010, 0.030], horizon: [0.10, 0.06, 0.11], glow: [0.30, 0.10, 0.20], stars: 0 });
  Object.assign(scene.fog, { density: 0.0009, heightFalloff: 0.0012, color: [0.040, 0.066, 0.100] });
  Object.assign(scene.rain, { intensity: 0.32, wind: 0.10 });
  // the zone in focus reaches to the back walls of the shops (z ~ 290); the rows behind blur faster
  Object.assign(engine.post, { exposure: 1.08, bloom: 0.6, focusNear: -22, focusFar: 190, dofFar: 7, vignette: 0.42 });

  // ---- layers, far to near
  const wall = L('wall5000', 5000, false), row4 = L('row2200', 2200, false), row3 = L('row900', 900, false);
  // in-between rows, so that a far camera sees plane after plane with its own parallax and haze
  const row35 = L('row3400', 3400, false), row14 = L('row1400', 1400, false), row56 = L('row560', 560, false);
  // a layer in front of the street for walkways and cables crossing the frame
  const spanL = L('span', -100);
  const row2 = L('row2', Z_ROW2);
  const alleyL = L('alley', 150);
  const wiresFar = L('wiresFar', 52);
  const facade = L('facade', LAYER_Z.facade);
  const wiresHigh = L('wiresHigh', 22);
  const wiresMid = L('wiresMid', 30);
  const props = L('props', LAYER_Z.props);
  const wiresNear = L('wiresNear', 6);
  const play = L('play', LAYER_Z.play);
  const kerb = L('kerb', LAYER_Z.kerb);
  const near = L('near', -44);
  const fg1 = L('fg1', LAYER_Z.fg1);
  const fg2 = L('fg2', LAYER_Z.fg2);
  const pF = P(LAYER_Z.facade), pR = P(Z_ROW2);

  // ---- far city: unlit rows, each baked into a few cards (one atlas per layer), hazed and blued by distance;
  //      the strips and landmarks of farcity.js (every shape of building, windows in every state); blinking
  //      beacons (bigger dots, three drivers per row, so they batch); a few windows that flicker (a TV, a failing
  //      tube, a light switched on and off): a small card laid on the window, three shared drivers per row
  const farRow = (layer, items, hz, seed) => {
    const dot = makeGlowDot([255, 70, 56], layer.z < 1500 ? 3 : 2);
    const drivers = [0, 1, 2].map((k) => scene.flicker({ type: 'blink', speed: 0.27 + 0.11 * k, depth: 0.92, seed: seed + k }));
    const winDrivers = [scene.flicker({ type: 'tv', speed: 0.6, depth: 0.75, seed: seed + 5 }), scene.flicker({ type: 'neon', speed: 1, depth: 1, seed: seed + 6 }),
      scene.flicker({ type: 'blink', speed: 0.045, depth: 0.85, seed: seed + 7 })];
    let nb = 0, nf = 0;
    for (const it of items) {
      const card = bakePiece(it.piece, { levels: false });
      haze(card.sprite, hz.rgb, hz.k, hz.kb, hz.e);
      A.add(layer, card.sprite, { x: it.u, y: it.v || 0, ax: card.ax, ay: card.ay });
      const fxs = pieceFx(it.piece);
      fxs.filter((f) => f.kind === 'beacon').forEach((f) => {
        if (nb++ % 2) return;
        A.add(layer, dot, { x: it.u + f.dx, y: (it.v || 0) + f.dy, emissive: hz.beacon, driver: drivers[nb % 3], order: 1 });
      });
      // the flickering windows: one in three, at most 14 a row; each card is a copy of its window's baked (hazed) texels
      const cs = card.sprite;
      fxs.filter((f) => f.kind === 'flicker').forEach((f, k) => {
        if ((k + seed) % 3 || nf >= 14) return;
        const x0 = Math.round(card.ax + f.dx), y0 = cs.h - Math.round(card.ay + f.dy) - f.h;
        if (x0 < 0 || y0 < 0 || x0 + f.w > cs.w || y0 + f.h > cs.h) return;
        const sd = createSpriteData(f.w, f.h);
        for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
          const si = ((y0 + y) * cs.w + x0 + x) * 4, di = (y * f.w + x) * 4;
          for (let c = 0; c < 4; c++) { sd.albedo[di + c] = cs.albedo[si + c]; sd.emissive[di + c] = cs.emissive[si + c]; sd.normal[di + c] = cs.normal[si + c]; }
        }
        sd.frames = [{ x: 0, y: 0, w: f.w, h: f.h, ax: 0, ay: 0 }];
        A.add(layer, sd, { x: it.u + f.dx, y: (it.v || 0) + f.dy, ax: 0, ay: 0, driver: winDrivers[nf++ % 3], order: 1 });
      });
    }
  };
  // tall towers rising far over the second row: from up high (climbing, the plaza) the far city still closes the sky
  const tall = (seed, depth, us, h0, h1) => us.map((u, k) => {
    const r = new Rng(seed + k);
    const w = depth === 'far' ? r.int(50, 120) : depth === 'mid' ? r.int(90, 190) : r.int(120, 220);
    return { piece: makeFarTower(seed + k, { depth, kind: r.pick(['slab', 'setback', 'cantilever', 'round', 'slant', 'screen', 'twin', 'stack', 'podium']), w, h: r.int(h0, h1) }), u };
  });
  // the far wall (z 5000): megablocks shoulder to shoulder, two narrow notches of sky, giant adverts on them
  yield [at('far'), 'far'];
  farRow(wall, [
    ...tall(1200, 'far', [-1250, -900, -550, -150, 250, 650, 1050, 1400], 900, 1180),
    { piece: makeFarStrip(30, { depth: 'far', w: 1020, h: 600, kinds: ['mega', 'setback', 'podium', 'slab', 'slant', 'needle', 'round'] }), u: -2396 },
    { piece: makeMegablock(31, { depth: 'far', w: 430, h: 640 }), u: -540 },
    { piece: makeMegablock(32, { depth: 'far', w: 380, h: 700 }), u: -120 },
    { piece: makeMegablock(33, { depth: 'far', w: 420, h: 660 }), u: 296 },
    { piece: makeMegablock(34, { depth: 'far', w: 400, h: 690 }), u: 712 },
    { piece: makeGiantAd(35, { depth: 'far', w: 64, h: 90 }), u: -300, v: 420 },
    { piece: makeGiantAd(36, { depth: 'far', w: 52, h: 120 }), u: 520, v: 380 },
    { piece: makeMegablock(37, { depth: 'far', w: 420, h: 650 }), u: -980 },
    { piece: makeFarTower(38, { depth: 'far', kind: 'mega', w: 440, h: 700 }), u: -1420 },
    { piece: makeMegablock(39, { depth: 'far', w: 400, h: 680 }), u: 1112 },
    { piece: makeFarTower(40, { depth: 'far', kind: 'mega', w: 420, h: 640 }), u: 1512 },
  ], { rgb: [40, 52, 82], k: 0.36, kb: 0.62, e: 0.85, beacon: 4.5 }, 11);
  // the row at z 3400: far skyline, a megablock
  farRow(row35, [
    ...tall(1300, 'far', [-1500, -1150, -800, -450, -100, 250, 600, 950, 1300, 1650], 950, 1250),
    { piece: makeFarStrip(141, { depth: 'far', w: 1020, h: 520 }), u: -1800 },
    { piece: makeFarStrip(142, { depth: 'far', w: 1020, h: 540 }), u: -780 },
    { piece: makeFarStrip(143, { depth: 'far', w: 1020, h: 500 }), u: 240 },
    { piece: makeFarStrip(144, { depth: 'far', w: 1020, h: 530 }), u: 1260 },
    { piece: makeMegablock(145, { depth: 'far', w: 340, h: 600 }), u: -300 },
    { piece: makeGiantAd(146, { depth: 'far', w: 60, h: 100 }), u: 900, v: 330 },
  ], { rgb: [43, 56, 87], k: 0.31, kb: 0.56, e: 0.88, beacon: 4.2 }, 41);
  // fourth row (z 2200): strips of mid towers, a megastructure, a needle and an advert
  yield [at('far', 0.3), 'far'];
  farRow(row4, [
    ...tall(1400, 'mid', [-1400, -1050, -700, -350, 0, 350, 700, 1050, 1400, 1750], 1000, 1320),
    { piece: makeFarStrip(41, { depth: 'mid', w: 1020, h: 600 }), u: -784 },
    { piece: makeFarStrip(42, { depth: 'mid', w: 1020, h: 620 }), u: 192 },
    { piece: makeFarTower(43, { depth: 'mid', kind: 'mega', w: 300, h: 560 }), u: -180 },
    { piece: makeFarTower(44, { depth: 'mid', kind: 'needle', h: 640 }), u: 640 },
    { piece: makeGiantAd(45, { depth: 'mid', w: 70, h: 110 }), u: 330, v: 300 },
    { piece: makeFarStrip(46, { depth: 'mid', w: 1020, h: 610 }), u: -1804 },
    { piece: makeFarStrip(47, { depth: 'mid', w: 1020, h: 590 }), u: 1212 },
  ], { rgb: [46, 60, 92], k: 0.26, kb: 0.5, e: 0.9, beacon: 4 }, 21);
  // the row at z 1400: mid towers, a round tower, a cantilever, adverts
  farRow(row14, [
    ...tall(1500, 'mid', [-1600, -1250, -900, -550, -200, 150, 500, 850, 1200, 1550, 1900], 1000, 1320),
    { piece: makeFarStrip(151, { depth: 'mid', w: 1020, h: 640, density: 0.8 }), u: -1820 },
    { piece: makeFarStrip(152, { depth: 'mid', w: 1020, h: 660, density: 0.8 }), u: -800 },
    { piece: makeFarStrip(153, { depth: 'mid', w: 1020, h: 620, density: 0.8 }), u: 220 },
    { piece: makeFarStrip(154, { depth: 'mid', w: 1020, h: 650, density: 0.8 }), u: 1240 },
    { piece: makeFarTower(155, { depth: 'mid', kind: 'round', w: 120, h: 700 }), u: -120 },
    { piece: makeFarTower(156, { depth: 'mid', kind: 'cantilever', w: 150, h: 720 }), u: 900 },
    { piece: makeGiantAd(157, { depth: 'mid', w: 90, h: 130 }), u: 420, v: 320 },
  ], { rgb: [50, 64, 95], k: 0.21, kb: 0.45, e: 0.95, beacon: 3.8 }, 51);
  // third row (z 900): near-class towers, tall and close together
  yield [at('far', 0.56), 'far'];
  farRow(row3, [
    ...tall(1600, 'near', [-1300, -900, -500, -100, 300, 700, 1100, 1500, 1900], 1050, 1290),
    { piece: makeFarStrip(51, { depth: 'near', w: 1020, h: 560, density: 0.85 }), u: -764 },
    { piece: makeFarStrip(52, { depth: 'near', w: 1020, h: 580, density: 0.85 }), u: 232 },
    { piece: makeFarTower(53, { depth: 'near', kind: 'setback', w: 170, h: 700 }), u: -420 },
    { piece: makeFarTower(54, { depth: 'near', kind: 'screen', w: 150, h: 720 }), u: 120 },
    { piece: makeFarTower(55, { depth: 'near', kind: 'twin', w: 180, h: 690 }), u: 620 },
    { piece: makeFarTower(56, { depth: 'near', kind: 'skeleton', w: 120, h: 660 }), u: 1060 },
    { piece: makeGiantAd(57, { depth: 'near', w: 120, h: 150 }), u: -110, v: 250 },
    { piece: makeFarStrip(58, { depth: 'near', w: 1020, h: 570, density: 0.85 }), u: -1784 },
    { piece: makeFarStrip(59, { depth: 'near', w: 1020, h: 560, density: 0.85 }), u: 1252 },
  ], { rgb: [52, 68, 98], k: 0.16, kb: 0.4, e: 1.0, beacon: 3.5 }, 31);
  // the row at z 560: near towers close behind the second row, tall enough to show over it
  farRow(row56, [
    ...tall(1700, 'near', [-1500, -1100, -700, -300, 100, 500, 900, 1300, 1700, 2100], 1050, 1290),
    { piece: makeFarStrip(161, { depth: 'near', w: 1020, h: 640, density: 0.8 }), u: -1800 },
    { piece: makeFarStrip(162, { depth: 'near', w: 1020, h: 660, density: 0.8 }), u: -780 },
    { piece: makeFarStrip(163, { depth: 'near', w: 1020, h: 650, density: 0.8 }), u: 240 },
    { piece: makeFarStrip(164, { depth: 'near', w: 1020, h: 640, density: 0.8 }), u: 1260 },
    { piece: makeFarTower(165, { depth: 'near', kind: 'stack', w: 170, h: 760 }), u: 560 },
    { piece: makeFarTower(166, { depth: 'near', kind: 'cantilever', w: 170, h: 740 }), u: -520 },
  ], { rgb: [56, 72, 102], k: 0.1, kb: 0.32, e: 1.0, beacon: 3.2 }, 61);
  // dark "city floor" under the far layers
  const asphalt = makeGroundTile('asphalt', 4, { w: 128, d: 128 });
  scene.addGround({ x0: -90000, x1: 90000, z0: Z_ROW2 - 10, z1: 14000, tex: asphalt.sprite, tileW: 128, tileD: 128, lit: false, reflective: false, tint: [0.10, 0.11, 0.15] });

  // warning beacons on the tops of the near towers: blinking dots, three drivers for all of them
  const blink = [0, 1, 2].map((k) => scene.flicker({ type: 'blink', speed: 0.33 + 0.08 * k, depth: 0.95, seed: 60 + k }));
  const beaconDot = makeGlowDot([255, 64, 48], 2);

  // ---- second row: kit buildings, each with its shape (BACK), baked into ONE pixel-volume card, a few sign lights
  const shafts = [];            // where each tower stands, for the skybridges
  for (const [i, d] of BACK.entries()) {
    yield [at('back', i / BACK.length), 'back'];
    const low = d.shape === 'low';
    const b = makeBuilding(d.seed, { style: d.style, roof: low, billboard: low && i % 2 === 0, floors: low ? 5 + (i % 2) : undefined, lit: 0.5, usedText });
    if (!low) {
      const k = d.shape === 'slim' ? 0.5 : 0.72 + 0.04 * (i % 3);
      const sh = makeShaft(d.seed + 5, { w: Math.round(b.w * k), floors: d.floors, segments: d.shape === 'stepped' ? 3 : undefined, styles: d.styles, lit: 0.66, signs: 1, ads: 0.7, usedText, gap: 0.6 });
      const inset = Math.round((b.w - sh.info.w) * (i % 2 ? 0.25 : 0.7));
      b.parts.push({ piece: sh, dx: inset, dy: b.h - 6, dz: 10 });
      // the clutter of its roof: tanks, masts, a shack, now and then a billboard
      const top = sh.info.segments[sh.info.segments.length - 1];
      const roof = makeRoofSet(d.seed + 9, { w: Math.max(80, top.x1 - top.x0 - 16), density: 0.85, billboard: d.roof === 'billboard' });
      b.parts.push({ piece: roof, dx: inset + top.x0 + 8, dy: b.h - 6 + top.y1 - 6, dz: 10 + top.dz + ROOF_DZ });
      shafts.push({ x0: d.u + inset, x1: d.u + inset + sh.info.w, top: b.h - 6 + sh.info.segments[0].y1, bridge: d.bridge });
    }
    b.parts.sort((p, q) => q.dz - p.dz);
    yield [at('back', (i + 0.9) / BACK.length), 'back'];
    const card = bakePiece(b, { maxLevel: 20 });
    A.add(row2, card.sprite, { x: d.u, y: 0, ax: card.ax, ay: card.ay, tint: [0.62, 0.70, 0.92], emissive: 0.92, step: 2 });
    pieceFx(b).filter((f) => f.kind === 'beacon').forEach((f, k) => A.add(row2, beaconDot, { x: d.u + f.dx, y: f.dy, dz: -4, emissive: 3.2, driver: blink[(i + k) % 3] }));
    if (i % 2 === 0) continue;
    const keep = strongest(b, 1, (l) => l.tag === 'sign');
    for (const n of flattenPiece(b)) for (const l of n.piece.lights || []) {
      if (!keep(l)) continue;
      scene.addLight({ x: (d.u + n.x + l.dx) / pR, y: (n.y + l.dy) / pR, z: Z_ROW2 - 20, color: l.color, intensity: 1.3, radius: 280, size: 12, castShadow: false });
    }
  }
  // enclosed skybridges between neighbouring towers of the row, baked like them
  shafts.sort((a, c) => a.x0 - c.x0);
  for (let k = 0; k + 1 < shafts.length; k++) {
    const a = shafts[k], c = shafts[k + 1], len = c.x0 - a.x1;
    if (!a.bridge || len < 30 || len > 420) continue;
    const card = bakePiece(makeSkybridge(700 + k, { w: len + 8, color: ['cyan', 'warm', 'magenta'][k % 3] }), { maxLevel: 8 });
    A.add(row2, card.sprite, { x: a.x1 - 4, y: Math.round(Math.min(a.top, c.top) * (0.55 + 0.1 * (k % 3))), ax: card.ax, ay: card.ay, dz: -2, tint: [0.62, 0.70, 0.92], emissive: 0.92, step: 2 });
  }
  // big ad panels on the cross street, each washing its wall with its colour
  const adPanel = (seed, brand, u, v, col, w = 136, h = 80, pulse = null) => {
    const r = A.place(row2, makeAdPanel(seed, { brand, w, h }), u, v, { lights: false, sprite: { step: 2 }, emissive: 1.1 });
    const l = scene.addLight({ x: u / pR, y: (v + h / 2) / pR, z: Z_ROW2 - 30, color: col, intensity: 1.6, radius: 220, size: 20, castShadow: false });
    if (pulse) { l.driver = pulse; r.pulse = pulse; }
    return r;
  };
  const cyanAd = adPanel(3, 'iris', 250, 360, LIGHT.cyan, 136, 80, scene.flicker({ type: 'pulse', speed: 0.22, depth: 0.4, seed: 3 }));
  adPanel(4, 'caldo', 1000, 330, LIGHT.amber, 120, 72);

  // ---- the front row: plinths (kit buildings without their ground storey), new shop storeys, tower shafts
  const FACADE_FRONT = 4 - LAYER_Z.facade;
  /** lower the exploded drawing of a piece until none of its slabs comes in front of the stalls (z 4) */
  const gapFor = (b, dz0 = 0) => {
    let k = 1;
    while (k > 0 && Math.min(...flattenPiece(b, undefined, k).map((n) => n.dz)) + dz0 < FACADE_FRONT) k = Math.max(0, +(k - 0.05).toFixed(2));
    return k;
  };
  const front = [], shops = [], rooms = [], cutaways = [], doors = [], floors = [], foundations = [];
  // for the climber (src/game): what can be grabbed or climbed, and what can be stood on up there (world px)
  const climb = [], platforms = [];
  // the ways in at height (doors off galleries, terraces, balconies, fire escapes, big windows) and the ways between
  // rooms (with to): [{ x, y, z, kind, room, floor, x0, x1, to?, toRoom? }]  room: the floor record behind; the
  // plinth roofs
  const entrances = [], terraces = [];
  // the storey room at (X, Y) (Y: the floor of a way in; a hall counts up to below its roof)
  const roomAt = (X, Y, test) => floors.find((f) => (!test || test(f)) && X >= f.x0 - 0.5 && X <= f.x1 + 0.5 && Y >= f.y0 - 14 && Y < f.y1 - 24) || null;
  const enter = (kind, X, Y, z, room, o = {}) => entrances.push({ x: +X.toFixed(1), y: +Y.toFixed(1), z: +z.toFixed(1), kind, room, floor: room ? room.id : null,
    x0: +(X - 13).toFixed(1), x1: +(X + 13).toFixed(1), ...o });
  // the foundation band of a front building: at ground level, hidden behind its ground storey, it stays when all falls
  const foundation = (id, u0, W) => {
    const h = A.place(facade, makeFoundation(id, W), u0, 0, { dz: 3, lights: false, each: () => ({ tags: { foundation: id } }) });
    foundations.push({ id: 'cimiento-' + id, building: id, x0: u0 / pF, x1: (u0 + W) / pF, sprites: h.sprites });
  };
  // the storeys of a front building, plinth and shaft (descriptions only: placeFloorRoom builds one on demand)
  // the leaves of the walls (structure.js): the facade's bond kind and the inner leaf, by plinth style / shaft style
  const WALL_OF = { tenement: ['panel', 'ladrillo'], tile: ['azulejo', 'bloque'], workshop: ['chapa', 'bloque'], galeria: ['azulejo', 'ladrillo'],
    plaster: ['enfoscado', 'ladrillo'], glass: ['vidrio', 'panel'], panel: ['panel', 'bloque'], loggia: ['panel', 'bloque'], ribbon: ['vidrio', 'panel'], curtain: ['vidrio', 'panel'] };
  const wallOf = (style) => { const [skin, inner] = WALL_OF[style] || ['panel', 'bloque']; return { skin, inner }; };
  const addFloors = (id, u0, W, nBase, tw, doubles, style) => {
    const K = FLOOR_KINDS_OF[id] || FLOOR_KINDS_OF.closer;
    floors.push(...floorSlots({ id: id + '-base', building: id, x0: u0 / pF, x1: (u0 + W) / pF, y: GROUND_H / pF, floorH: FLOOR_H / pF, floors: nBase,
      zFacade: LAYER_Z.facade, depth: 150, kinds: (f, r) => K.first[f - 1] || r.pick(K.base), skip: (f) => (f === 1 ? doubles : null), wall: wallOf(style) }));
    let next = nBase + 1;
    tw.segs.forEach((s, i) => {
      floors.push(...floorSlots({ id: id + '-t' + i, building: id, x0: s.x0 / pF, x1: s.x1 / pF, y: s.y0 / pF, floorH: (s.floorH || FLOOR_H) / pF, floors: s.floors,
        zFacade: LAYER_Z.facade + s.dz, depth: 140, firstFloor: next, kinds: K.tower, wall: wallOf(s.style) }));
      next += s.floors;
    });
  };
  let u = FRONT_U0, nShop = 0;
  const tower = (d, b, u0, k) => {
    const t = d.tower;
    const sh = makeShaft(d.seed + 3, { w: t.x1 - t.x0, floors: t.floors, styles: t.styles, usedText, gap: 1, lit: 0.6, ads: 0.9, signs: 3 });
    const y0 = b.h - 8;
    const keep = strongest(sh, k, (l) => l.tag === 'sign');
    const r = A.place(facade, sh, u0 + t.x0, y0, { dz: t.dz, lights: keep, lightGain: 1.5, radiusGain: 2.6, castShadow: false });
    r.fx.filter((f) => f.kind === 'beacon').forEach((f, k) => A.add(facade, beaconDot, { x: f.x * pF, y: f.y * pF, dz: f.z - LAYER_Z.facade - 2, emissive: 3, driver: blink[k % 3] }));
    // holograms: additive panels in front of their segment
    for (const h of sh.info.holo) {
      const sg = sh.info.segments[h.seg];
      A.add(facade, h.sd, { x: u0 + t.x0 + sg.x0 + h.x, y: y0 + sg.y1 - h.y, ax: h.sd.w / 2, ay: 0, dz: t.dz + sg.dz - 14, blend: 'add', holo: 1, emissive: 1.25, order: 2 });
    }
    const zT = LAYER_Z.facade + t.dz;
    for (const c of sh.info.climb) climb.push({ kind: c.kind, x0: (u0 + t.x0 + c.x0) / pF, x1: (u0 + t.x0 + c.x1) / pF, y0: (y0 + c.y0) / pF, y1: (y0 + c.y1) / pF, z: zT + c.dz });
    for (const c of sh.info.platforms) platforms.push({ kind: c.kind, x0: (u0 + t.x0 + c.x0) / pF, x1: (u0 + t.x0 + c.x1) / pF, y: (y0 + c.y) / pF, z: zT + c.dz });
    return { x0: u0 + t.x0, x1: u0 + t.x1, top: y0 + sh.info.h, segs: sh.info.segments.map((s) => ({ x0: u0 + t.x0 + s.x0, x1: u0 + t.x0 + s.x1, y0: y0 + s.y0, y1: y0 + s.y1, dz: t.dz + s.dz, floors: s.floors, floorH: sh.info.floorH, style: s.style })), dz: t.dz };
  };
  for (const d of FRONT) {
    const k = FRONT.indexOf(d) / FRONT.length, kw = 1 / FRONT.length;
    yield [at('front', k), 'front'];
    if (d.alley) u += d.alley;
    const b = makeBuilding(d.seed, { style: d.style, w: d.w, floors: d.floors, roof: false, billboard: false, usedText });
    const W = b.w;
    const slots = d.slots.map((s) => ({ ...s, id: 'shop' + nShop++ }));
    const segs = planGround(W, slots);
    stripGround(b, segs.filter((g) => g.t === 'slot' && g.h > 92).map((g) => ({ x0: g.x, x1: g.x + g.w })));
    const gap = gapFor(b);
    const keep = strongest(b, 2, (l) => l.tag !== 'window' && l.tag !== 'indicator' && l.tag !== 'warning');
    const rb = A.place(facade, b, u, 0, { lights: keep, radiusGain: 1.5, gap });
    fx.push(...rb.fx.filter((f) => f.kind !== 'drip'));
    yield [at('front', k + 0.2 * kw), 'front'];
    // the new ground storey, cut into tagged slabs
    const gs = buildGroundStorey(d.seed + 1, W, segs, { R: M[d.pier], number: 3 + nShop * 7 });
    const gk = Math.min(gapFor(gs.pieces[0].piece), 1);
    const keepG = strongest(gs.pieces[0].piece, 1, (l) => l.tag === 'sign' || l.tag === 'lamp');
    for (const pc of gs.pieces) {
      const r = A.place(facade, pc.piece, u + pc.dx, pc.dy, { gap: gk, lights: pc.tags ? false : keepG, radiusGain: 1.4, each: pc.tags ? () => ({ tags: pc.tags }) : undefined });
      if (pc.tags && pc.tags.cutaway) cutaways.push({ id: pc.tags.cutaway, sprites: r.sprites });
      if (pc.tags && pc.tags.door) doors.push({ id: pc.tags.door, sprites: r.sprites });
    }
    for (const q of gs.slots) {
      yield [at('front', k + 0.27 * kw), 'rooms'];
      const rec = slotRecord(q, u, pF, d.id);
      shops.push(rec);
      const room = makeRoom(rec.kind, rec, d.seed + q.x);
      rooms.push({ id: rec.id, room, ...placeRoom(scene, facade, room, { placer: A, tags: { room: rec.id }, maxLights: 3, shadows: 0 }) });
    }
    yield [at('front', k + 0.32 * kw), 'tower'];
    const tw = tower(d, b, u, d.id === 'b1' || d.id === 'b3' || d.id === 'b5' ? 1 : 0);
    front.push({ ...d, u0: u, u1: u + W, x0: u / pF, x1: (u + W) / pF, h: b.h, tower: tw });
    foundation(d.id, u, W);
    terraces.push({ id: d.id, u, W, top: b.h });
    addFloors(d.id, u, W, b.info.floors - 1, tw, segs.filter((g) => g.t === 'slot' && g.h > GROUND_H).map((g) => [(u + g.x) / pF, (u + g.x + g.w) / pF]), d.style);
    u += W;
  }
  // the closer on the left (beyond the frames of the static views): a plain plinth with its kit ground storey
  {
    const d = LEFT_CLOSER;
    yield [at('closer'), 'front'];
    const b = makeBuilding(d.seed, { style: d.style, w: d.w, floors: d.floors, roof: false, billboard: false, usedText });
    const u0 = FRONT_U0 - b.w;
    A.place(facade, b, u0, 0, { lights: strongest(b, 2, (l) => l.tag === 'shop' || l.tag === 'sign'), radiusGain: 1.4, gap: gapFor(b) });
    front.unshift({ ...d, u0, u1: FRONT_U0, x0: u0 / pF, x1: FRONT_U0 / pF, h: b.h, tower: tower(d, b, u0, 0) });
    foundation('closer', u0, b.w);
    addFloors('closer', u0, b.w, b.info.floors - 1, front[0].tower, [], d.style);
  }
  linkSupports(floors);
  // the vertical cores (stairs / lift) of every stretch, from its lowest storey to its top; the plinths' go down
  // to the street, so every building can be walked into and up (the shaft's stand on the plinth's top storey)
  const cores = [];
  for (const f of floors) {
    if (!f.coreX) continue;
    const id = f.id.replace(/-p[0-9]+[a-z]?$/, '');
    let c = cores.find((q) => q.id === id);
    if (!c) cores.push(c = { id, building: f.building, kind: f.core, x0: f.coreX[0], x1: f.coreX[1], y0: /-base$/.test(id) ? 0 : f.y0, y1: f.y1, z: f.zFacade + 32, floors: [] });
    c.y0 = Math.min(c.y0, /-base$/.test(id) ? 0 : f.y0); c.y1 = Math.max(c.y1, f.y1); c.floors.push(f.id);
  }
  // the ways between rooms (entrances with to): the doorway between two rooms of a storey, the core from each storey
  // to the next, and a door through the party wall between two plinths side by side (their second storey)
  {
    const link = (kind, X, Y, z, a, b) => enter(kind, X, Y, z, a, { to: b.id, toRoom: b });
    const byStretch = new Map();
    for (const f of floors) { const k = f.id.replace(/-p[0-9]+[a-z]?$/, ''); if (!byStretch.has(k)) byStretch.set(k, []); byStretch.get(k).push(f); }
    for (const list of byStretch.values()) for (const f of list) {
      if (!f.ends || f.ends[0] !== 'tabique') continue;
      const l = list.find((q) => Math.abs(q.x1 - f.x0) < 0.6 && q.y0 <= f.y0 + 0.5 && q.y1 > f.y0 + 1);
      if (l) link('puerta', f.x0, f.y0, f.zFacade + Math.round(f.depth * 0.42), l, f);
    }
    for (const c of cores) {
      const fl = c.floors.map((id) => floors.find((f) => f.id === id)).sort((a, b) => a.y0 - b.y0);
      for (let i = 1; i < fl.length; i++) link(c.kind, (c.x0 + c.x1) / 2, fl[i - 1].y0, c.z, fl[i - 1], fl[i]);
    }
    for (let i = 0; i + 1 < FRONT.length; i++) {
      const fa = front.find((q) => q.id === FRONT[i].id), fb = front.find((q) => q.id === FRONT[i + 1].id);
      if (Math.abs(fa.x1 - fb.x0) > 0.6) continue;                          // an alley between them
      const y = (GROUND_H + FLOOR_H) / pF + 1;
      const l = floors.find((f) => f.building === fa.id && /-base-/.test(f.id) && Math.abs(f.x1 - fa.x1) < 0.6 && f.y0 <= y && f.y1 > y);
      const r = floors.find((f) => f.building === fb.id && /-base-/.test(f.id) && Math.abs(f.x0 - fb.x0) < 0.6 && f.y0 <= y && f.y1 > y);
      if (!l || !r) continue;
      l.ends = [l.ends[0], 'medianera-puerta']; r.ends = ['medianera-puerta', r.ends[1]];
      link('puerta', fa.x1, Math.max(l.y0, r.y0), l.zFacade + Math.round(l.depth * 0.42), l, r);
    }
  }
  // the floor line of every upper storey is a ledge to grab (one storey = 74 px)
  for (const f of floors) climb.push({ kind: 'ledge', x0: f.x0, x1: f.x1, y0: f.y0 - 4, y1: f.y0, z: f.zFacade });
  // beyond both ends of the front row (out of the static views, in the far camera's): kit buildings with shafts,
  // each baked into one pixel-volume card on the facade layer (no lights, no rooms)
  {
    const uL = front[0].u0, uR = front[front.length - 1].u1;
    [[627, 'tenement', 420, 18, uR], [633, 'tile', 380, 24, uR + 420], [639, 'glass', 360, 20, uR + 800],
      [645, 'plaster', 400, 16, uL - 400], [651, 'workshop', 360, 22, uL - 760]].forEach(([seed, style, w, fl, u]) => {
      const b = makeBuilding(seed, { style, w, floors: 4, roof: false, billboard: false, usedText });
      const sh = makeShaft(seed + 5, { w: Math.round(b.w * 0.8), floors: fl, signs: 2, ads: 0.6, usedText, gap: 0.6 });
      b.parts.push({ piece: sh, dx: Math.round(b.w * 0.1), dy: b.h - 8, dz: 12 });
      b.parts.sort((p, q) => q.dz - p.dz);
      const card = bakePiece(b, { maxLevel: 20 });
      A.add(facade, card.sprite, { x: u, y: 0, ax: card.ax, ay: card.ay, emissive: 0.9, step: 2 });
    });
  }
  const F = (id) => front.find((f) => f.id === id);
  // the climbing routes up the plinths and shafts: [building, x from its left edge, first step y, top y]
  const ROUTES = [['b5', 60, 104, 1360], ['b1', 50, 178, 1500], ['b3', 210, 320, 1240]];
  // a door at height on the facade, centred on X, its floor at Y, and the way in it is
  const door = makeHighDoor(340);
  const doorAt = (kind, X, Y, dz = -2, room = roomAt(X, Y)) => {
    A.place(facade, door, (X - 17) * pF, Y * pF, { dz, lights: false });
    enter(kind, X, Y, facade.z + dz, room);
  };
  const alley = { x0: F('b2').x1, x1: F('b3').x0 };
  const alleyMid = (alley.x0 + alley.x1) / 2;

  yield [at('bridges'), 'bridges'];
  // ---- skybridges between neighbouring shafts (behind both faces), at several heights; none in the sky lanes
  const bridge = (a, b, y, seed, color) => {
    const x0 = a.tower.x1 - 10, x1 = b.tower.x0 + 10;
    if (x1 - x0 < 40) return;
    A.place(facade, makeSkybridge(seed, { w: x1 - x0, color }), x0, y, { dz: Math.max(a.tower.dz, b.tower.dz) + 14, lights: false, gap: 0.5 });
  };
  const fr = front.slice(1);    // without the left closer
  bridge(front[0], fr[0], 760, 71, 'cool');
  bridge(fr[0], fr[1], 690, 72, 'cyan');
  bridge(fr[0], fr[1], 1180, 73, 'warm');
  bridge(fr[1], fr[2], 980, 74, 'fluor');
  bridge(fr[2], fr[3], 860, 75, 'white');      // across the alley
  bridge(fr[3], fr[4], 640, 76, 'warm');
  bridge(fr[3], fr[4], 1320, 77, 'cool');
  bridge(fr[4], fr[5], 1060, 78, 'cyan');
  bridge(fr[5], fr[6], 760, 79, 'fluor');

  // ---- the alley: wet setts, the two flank walls, laundry, a thin shaft of light from above, steam, a far glow
  const setts = makeGroundTile('setts', 6, { w: 64, d: 64 });
  const conc = makeGroundTile('concrete', 8, { w: 64, d: 64 });
  scene.addGround({ x0: alley.x0, x1: alley.x1, z0: LAYER_Z.facade, z1: Z_ROW2 - 10, tex: setts.sprite, tileW: 64, tileD: 64, gloss: 0.9, puddles: 0.7, seed: 9 });
  scene.addWall({ x: alley.x0, z0: LAYER_Z.facade, z1: 280, y0: 0, y1: F('b2').h / pF, tex: conc.sprite, tileW: 64, tileH: 64, facing: 1, tint: [0.42, 0.42, 0.5] });
  scene.addWall({ x: alley.x1, z0: LAYER_Z.facade, z1: 280, y0: 0, y1: F('b3').h / pF, tex: conc.sprite, tileW: 64, tileH: 64, facing: -1, tint: [0.42, 0.42, 0.5] });
  const pA = P(alleyL.z), wA = Math.round((alley.x1 - alley.x0) * pA);
  A.place(alleyL, makeLaundryLine(3, { w: wA, drop: 6 }), alley.x0 * pA, 165 * pA, { lights: false });
  A.place(alleyL, makeLaundryLine(7, { w: wA, drop: 4, fill: 0.5 }), alley.x0 * pA, 245 * pA, { lights: false, dz: 60 });
  scene.addLight({ type: 'spot', x: alley.x0 + 2, y: 260, z: 90, dirX: 0.35, dirY: -1, dirZ: -0.2, angle: 0.12, softness: 0.6, color: [0.62, 0.86, 1.0], intensity: 1.6, radius: 330, size: 4, volumetric: 0.04, castShadow: false });
  scene.addLight({ x: alleyMid, y: 40, z: 300, color: LIGHT.magenta, intensity: 1.2, radius: 200, size: 10, driver: scene.flicker({ type: 'pulse', speed: 0.17, depth: 0.5, seed: 8 }) });
  fx.push({ kind: 'steam', x: alleyMid + 6, y: 4, z: 130, big: true });

  // ---- overhead: cable bundles and festoons at three depths, high cables between the towers (z 52, y > 560)
  const span = (layer, seed, X, Y, w, o) => put(layer, makeCableSpan(seed, { w, ...o }), X, Y, { lights: o.festoon || o.lamp ? undefined : false, lightGain: 1.6, radiusGain: 2.2 });
  [[-120, 300, 200], [100, 330, 180], [300, 290, 220], [560, 320, 200], [780, 300, 190], [1000, 335, 210], [1240, 305, 200], [1460, 325, 220], [1700, 310, 200]]
    .forEach(([X, Y, w], i) => span(wiresFar, 40 + i, X, Y, w, { n: 3 + (i % 2), drop: 16 + (i % 3) * 5 }));
  [[-200, 600, 260], [160, 700, 300], [560, 640, 280], [980, 760, 300], [1380, 620, 280], [1760, 690, 260], [-40, 880, 320], [700, 940, 340], [1320, 900, 300]]
    .forEach(([X, Y, w], i) => span(wiresHigh, 140 + i, X, Y, w, { n: 2 + (i % 3), drop: 22 + (i % 2) * 14 }));
  [[-60, 250, 230, 'warm'], [300, 240, 260, false], [620, 255, 230, 'mixed'], [980, 245, 250, false], [1300, 252, 240, 'amber']]
    .forEach(([X, Y, w, f], i) => span(wiresMid, 60 + i, X, Y, w, { n: 2, drop: 22, festoon: f || undefined, shoes: i === 3 }));
  [[60, 215, 260, 'mixed'], [520, 205, 250, false], [880, 220, 260, 'warm'], [1260, 210, 250, false]]
    .forEach(([X, Y, w, f], i) => span(wiresNear, 80 + i, X, Y, w, { n: 2, drop: 26, festoon: f || undefined, lamp: !f && i === 1 }));

  // ---- the second level over the street: galleries on posts at the first floor of three plinths, the metal stairs
  //      that climb to them, a stall up there with its light
  {
    const pP = P(props.z);
    // [building, from, to, stall at, stall kind, deck height, stairs on the left]
    const galY = {};
    [['b0', 0.06, 0.66, 0.34, 'noodles', 104, true], ['b3', 0.12, 0.92, 0.6, 'grill', 104, false], ['b5', 0.04, 0.9, null, null, 104, true],
      ['b1', 0.1, 0.8, null, null, 178, true], ['b4', 0.05, 0.95, 0.5, 'noodles', 178, false], ['b6', 0.1, 0.7, null, null, 252, true],
      ['b2', 0.15, 0.85, null, null, 252, false]].forEach(([id, a, z, sx, kind, GY, left], i) => {
      const f = F(id), X0 = f.x0 + (f.x1 - f.x0) * a, X1 = f.x0 + (f.x1 - f.x0) * z;
      galY[id] = GY;
      const gal = makeGallery(310 + i, { w: (X1 - X0) * pP, h: GY * pP });
      put(props, gal, X0, 0, { lights: i < 3 ? strongest(gal, 1) : false, dz: -6 });
      const stX = left ? X0 - 70 / pP : X1;
      put(props, makeMetalStair(320 + i, { h: GY * pP, w: 70, side: left ? 'right' : 'left' }), stX, 0, { lights: false, dz: -6 });
      platforms.push({ kind: 'pasarela', x0: X0, x1: X1, y: GY, z: props.z - 6 });
      climb.push({ kind: 'fireEscape', x0: stX, x1: stX + 70 / pP, y0: 0, y1: GY, z: props.z - 6 });
      climb.push({ kind: 'ledge', x0: X0, x1: X1, y0: GY - 4, y1: GY, z: props.z - 6 });
      if (kind) { const st = makeFoodStall(330 + i, { kind, w: 96 }); put(props, st, X0 + (X1 - X0) * sx, GY, { lights: strongest(st, 1), dz: -10 }); }
      for (const t of [0.22, 0.78]) doorAt('pasarela', X0 + (X1 - X0) * t, GY);
    });
    // the plinth roofs are terraces: a railing at the edge, a door into the shaft, a platform and its ledge
    const tRail = new Map();
    for (const t of terraces) {
      const fr = F(t.id), Y = t.top / pF;
      if (!tRail.has(t.W)) tRail.set(t.W, makeRailing(t.W, 20, 'bars', new Rng(t.W), { name: 'azotea-barandilla' }));
      A.place(facade, tRail.get(t.W), t.u, t.top, { dz: -4, lights: false });
      platforms.push({ kind: 'terraza', x0: t.u / pF, x1: (t.u + t.W) / pF, y: Y, z: facade.z + 4 });
      climb.push({ kind: 'ledge', x0: t.u / pF, x1: (t.u + t.W) / pF, y0: Y - 4, y1: Y, z: facade.z - 4 });
      if (fr && fr.tower) {
        const X = fr.tower.x0 / pF + 30;
        doorAt('terraza', X, (t.top - 8) / pF, fr.tower.dz - 2, roomAt(X, Y, (q) => q.building === t.id && /-t0-/.test(q.id)));
      }
    }
    // bay windows (miradores) standing out of the plinths above the galleries, their caps to stand on; none where
    // a climbing route goes up (ROUTES, below)
    FRONT.forEach((d, i) => {
      const f = F(d.id), lo = (galY[d.id] || 0) * pF + 32;
      const free = (X) => !ROUTES.some(([id, dx]) => { const R = F(id).x0 + dx; return X + 66 > R - 32 && X < R + 106; });
      let k = 2;
      while (GROUND_H + (k - 1) * FLOOR_H + 10 < lo) k++;
      [0.2, 0.66].forEach((t, j) => {
        const kk = GROUND_H + k * FLOOR_H + 66 < f.h - 12 ? k + j : k, by = GROUND_H + (kk - 1) * FLOOR_H + 10;
        const X = f.x0 + (f.x1 - f.x0) * t;
        if (by + 56 > f.h - 10 || !free(X)) return;
        A.place(facade, makeBay(350 + i * 3 + j, { w: 60, h: 56 }), X * pF, by, { dz: -16, lights: false });
        platforms.push({ kind: 'mirador', x0: X, x1: X + 60 / pF, y: (by + 56) / pF, z: facade.z - 16 });
        // its big window is a way in (jumping or climbing through), onto the sill
        const XW = X + 30 / pF, YW = by / pF + 8;
        enter('ventana', XW, YW, facade.z - 16, roomAt(XW, YW));
      });
    });
  }

  yield [at('plaza'), 'plaza'];
  // ---- the ELEVATED PLAZA (y 320) in front of b3 .. b5: a wet deck with puddles, its lit front edge and railing, a
  //      fountain, trees, benches, vending machines, a stall, lamp posts and festoons, giant screens behind; the
  //      stairs up from the street at its left end; the MOTORWAY crossing above everything (y 520) on its piers
  const PLAZA_Y = 320, MOTOR_Y = 520;
  const plaza = (() => {
    const X0 = F('b3').x0 + 10, X1 = F('b5').x1 - 10, pPl = P(play.z), pPr = P(props.z), pN = P(near.z);
    scene.addGround({ x0: X0, x1: X1, z0: -6, z1: LAYER_Z.facade - 1, y: PLAZA_Y, tex: makeGroundTile('slabs', 4, { w: 64, d: 64 }).sprite, tileW: 64, tileD: 32, gloss: 0.95, puddles: 0.75, seed: 11 });
    const edge = makeDeckEdge(5, { w: Math.round(512 * pPl), h: 18 });
    for (let x = X0, k = 0; x < X1; x += 512, k++) put(play, x + 512 <= X1 ? edge : makeDeckEdge(5, { w: Math.round((X1 - x) * pPl), h: 18 }), x, PLAZA_Y, { dz: -6, lights: k % 2 ? false : undefined });
    put(play, makeRailing(Math.round((X1 - X0 - 80) * pPl), 30, 'glass', new Rng(5), { name: 'plaza-barandilla' }), X0 + 80, PLAZA_Y, { dz: -5, lights: false });
    const on = (piece, X, o = {}) => put(props, piece, X, PLAZA_Y, { lights: strongest(piece, 1), ...o });
    on(makeFountain(3, { w: 96 }), (X0 + X1) / 2);
    for (const [X, s] of [[X0 + 170, 41], [X1 - 170, 43]]) on(makeStreetTree(s, { kind: 'plane', h: 140 }), X, { lights: false });
    for (const X of [X0 + 240, (X0 + X1) / 2 - 110, (X0 + X1) / 2 + 110, X1 - 260]) on(makeBench(21 + (X | 0) % 3), X, { lights: false });
    on(makeVendingMachine(31, { kind: 'drinks' }), X0 + 330);
    on(makeVendingMachine(32, { kind: 'snacks' }), X1 - 340);
    on(makeFoodStall(51, { kind: 'fruit', w: 96 }), X0 + 470);
    for (const X of [X0 + 110, (X0 + X1) / 2 + 200, X1 - 90]) on(makePottedPlant(61 + (X | 0) % 4), X, { lights: false });
    for (const X of [X0 + 60, X1 - 60]) on(makeLampPost(71, { style: 'twin', color: 'sodium' }), X);
    for (let x = X0 + 60, k = 0; x < X1 - 100; x += 330, k++) put(props, makeCableSpan(81 + k, { w: Math.round(Math.min(330, X1 - 60 - x) * pPr), n: 2, drop: 18, festoon: k % 2 ? 'warm' : 'mixed' }), x, PLAZA_Y + 150, { lights: k % 2 ? false : undefined });
    for (const [X, s, brand] of [[F('b3').x0 + 150, 91, 'vertigo'], [F('b5').x0 + 120, 92, 'orbita']]) A.place(facade, makeAdPanel(s, { brand, w: 150, h: 96 }), X * pF, (PLAZA_Y + 64) * pF, { dz: -14, lights: false });
    // the stairs from the street: three flights zig-zagging up at the left end
    const SX = X0 - 76, fh = PLAZA_Y / 3;
    for (let k = 0; k < 3; k++) put(props, makeMetalStair(400 + k, { h: Math.round(fh * pPr), w: 70, side: k % 2 ? 'left' : 'right' }), SX, fh * k, { lights: false, dz: -8 });
    platforms.push({ kind: 'plaza', x0: X0, x1: X1, y: PLAZA_Y, z: 0 });
    climb.push({ kind: 'fireEscape', x0: SX, x1: SX + 74, y0: 0, y1: PLAZA_Y, z: props.z - 8 });
    climb.push({ kind: 'ledge', x0: X0, x1: X1, y0: PLAZA_Y - 4, y1: PLAZA_Y, z: -6 });
    // the motorway: the deck, its girder in spans, the piers
    scene.addGround({ x0: -1600, x1: 3600, z0: -66, z1: -22, y: MOTOR_Y, tex: makeGroundTile('concrete', 9, { w: 64, d: 64 }).sprite, tileW: 128, tileD: 44, gloss: 0.9, puddles: 0.5, seed: 12 });
    const span = makeMotorwaySpan(7, { w: Math.round(512 * pN) }), span2 = makeMotorwaySpan(8, { w: Math.round(512 * pN), sign: true });
    for (let x = -1600, k = 0; x < 3600; x += 512, k++) put(near, k % 4 === 2 ? span2 : span, x, MOTOR_Y - 26, { dz: -22, lights: false });
    for (const X of [-520, alleyMid, 2700]) put(near, makePier(13, { w: 34, h: Math.round((MOTOR_Y - 26) * pN) }), X, 0, { dz: -4, lights: false, caster: 1 });
    return { x0: X0, x1: X1, y: PLAZA_Y, z0: -6, z1: LAYER_Z.facade - 1, stairs: { x0: SX, x1: SX + 74 },
      spots: [0.2, 0.35, 0.5, 0.65, 0.8].map((t) => ({ x: Math.round(X0 + (X1 - X0) * t), y: PLAZA_Y, z: 6 })) };
  })();

  yield [at('roofs'), 'roofs'];
  // ---- the climbing routes (ROUTES: up b5 from its gallery, b1 from its gallery, b3 from the plaza): a balcony,
  //      an AC unit on its brackets or a short fire escape every storey (74 px), alternating sides, every one a
  //      platform or a hold (climb)
  const bal = makeBalcony(910, { w: 56, clutter: 0.5 }), ac = makeACUnit(911, { size: 'small' }), fe = makeFireEscape(912, { floors: 1, floorH: 74, w: 60 });
  for (const [id, dx, Y0, Y1] of ROUTES) {
    const RX = F(id).x0 + dx, dzR = -18, zR = facade.z + dzR;
    for (let k = 1, y = Y0 + 74; y < Y1; k++, y += 74) {
      if (Math.abs(y - PLAZA_Y) < 30) continue;                                 // the plaza is this step
      const X = RX + (k % 2 ? 0 : 74), kind = k % 3;
      if (kind === 0) {
        A.place(facade, bal, (X - 28) * pF, y * pF, { dz: dzR, lights: false }); platforms.push({ kind: 'balcon', x0: X - 28, x1: X + 28, y, z: zR });
        doorAt('balcon', X, y);                                          // the balcony door
      } else if (kind === 1) { A.place(facade, ac, X * pF, (y - 16) * pF, { dz: dzR, lights: false }); platforms.push({ kind: 'aire', x0: X - 12, x1: X + 12, y, z: zR }); }
      else {
        A.place(facade, fe, (X - 30) * pF, (y - 74) * pF, { dz: dzR, lights: false }); climb.push({ kind: 'fireEscape', x0: X - 30, x1: X + 30, y0: y - 74, y1: y, z: zR }); platforms.push({ kind: 'escalera', x0: X - 30, x1: X + 30, y, z: zR });
        doorAt('escalera', X, y);                                        // the fire escape ends at a door
      }
      if (k % 4 === 0) put(wiresHigh, makeLaundryLine(930 + k, { w: Math.round(74 * P(wiresHigh.z)), drop: 6, fill: 0.6 }), RX, y + 30, { lights: false });
    }
  }

  // ---- balconies running along a storey of four plinths (balcones corridos), a door every 120 px into the rooms
  //      behind; none where a climbing route goes up
  [['b0', 3], ['b1', 4], ['b3', 4], ['b5', 4]].forEach(([id, s], i) => {
    const f = F(id), Y = (GROUND_H + (s - 1) * FLOOR_H) / pF;
    if (Y * pF > f.h - 40) return;
    let spans = [[f.x0 + 8, f.x1 - 8]];
    for (const [rid, dx] of ROUTES) if (rid === id) {
      const R = f.x0 + dx;
      spans = spans.flatMap(([a, b]) => (R + 110 <= a || R - 40 >= b ? [[a, b]] : [[a, R - 40], [R + 110, b]])).filter(([a, b]) => b - a >= 60);
    }
    spans.forEach(([a, b], j) => {
      A.place(facade, makeBalcony(940 + i * 3 + j, { w: Math.round((b - a) * pF), clutter: 0.4 }), a * pF, Y * pF, { dz: -12, lights: false });
      platforms.push({ kind: 'balcon', x0: a, x1: b, y: Y, z: facade.z - 12 });
      climb.push({ kind: 'ledge', x0: a, x1: b, y0: Y - 4, y1: Y, z: facade.z - 12 });
      for (let X = a + 40; X < b - 30; X += 120) doorAt('balcon', X, Y);
    });
  });
  // ---- the elevated plaza opens into b3, b4 and b5 at its level
  for (const X of [F('b3').x0 + 60, (F('b4').x0 + F('b4').x1) / 2, F('b5').x1 - 60]) doorAt('terraza', X, PLAZA_Y);
  // ---- the roof of every front tower is a terrace with a door into its top storey (an attic)
  for (const d of FRONT) {
    const tops = floors.filter((f) => f.building === d.id && /-t[0-9]+-/.test(f.id) && f.top);
    if (!tops.length) continue;
    const hi = Math.max(...tops.map((f) => f.y1)), row = tops.filter((f) => Math.abs(f.y1 - hi) < 0.5).sort((a, b) => a.x0 - b.x0);
    platforms.push({ kind: 'azotea', x0: row[0].x0, x1: row[row.length - 1].x1, y: hi, z: row[0].zFacade + 4 });
    doorAt('terraza', row[0].x0 + 30, hi, row[0].zFacade - facade.z - 2, row[0]);
  }

  // ---- signs that cross the street towards the camera: blade signs out on poles in front of the facade (layer kerb,
  //      z -16), the pole a row of short bars at the depths between; and from the near pavement (behind the camera)
  //      signs on poles reaching back over the street (layer span, z -100). The parallax shows the depth.
  {
    const words = SIGN_TEXTS.blade, rod = makeSignPole(960);
    const pole = (X, Y, zs) => { for (const [layer, dz] of zs) put(layer, rod, X, Y, { dz, lights: false }); };
    const FROM_FACADE = [[facade, -6], [facade, -16], [props, 2], [props, -8], [play, 4], [play, -6], [kerb, 6]];
    // (not on fg1: up there a kit piece costs some forty draws in the far view)
    const FROM_NEAR = [[spanL, -10], [spanL, -20], [spanL, -30], [spanL, -40]];
    const hang = (layer, X, Y, k, zs, lit) => {
      const sign = makeBladeSign(960 + k, { text: words[(k * 5 + 3) % words.length], style: k % 3 ? 'neon' : 'box', side: 'left' });
      put(layer, sign, X, Y, { lights: lit ? strongest(sign, 1) : false });
      pole(X, Y + Math.max(0, (sign.h || 60) - 16) / P(layer.z), zs);
    };
    [[-60, 200], [330, 236], [720, 192], [1130, 228], [1560, 204], [1990, 240], [2420, 210]].forEach(([X, Y], k) => hang(kerb, X, Y, k, FROM_FACADE, k === 2 || k === 5));
    [[140, 372], [900, 408], [1700, 390]].forEach(([X, Y], k) => hang(spanL, X, Y, 7 + k, FROM_NEAR, false));
  }

  // ---- crossing the frame in front of the street (layer 'span', z -100): two enclosed walkways high up and
  //      bundles of cables with festoons at three heights
  {
    const pS = P(spanL.z);
    put(spanL, makeSkybridge(171, { w: Math.round(760 * pS), color: 'cyan' }), -260, 760, { lights: false });
    put(spanL, makeSkybridge(172, { w: Math.round(820 * pS), color: 'warm' }), 1180, 1080, { lights: false });
    [[-400, 420, 700, 'mixed'], [420, 470, 640, false], [1080, 440, 720, 'warm'], [1820, 500, 620, false], [200, 620, 900, false]]
      .forEach(([X, Y, w, f], i) => put(spanL, makeCableSpan(180 + i, { w: Math.round(w * pS), n: 3, drop: 28, festoon: f || undefined }), X, Y, { lights: false }));
  }

  // ---- high up: a rooftop set on every front tower (antennas, water tanks, AC cages, beacons, now and then a
  //      billboard), laundry lines and cables strung between the shafts
  front.forEach((f, i) => {
    const t = f.tower, last = t.segs[t.segs.length - 1];
    const roof = makeRoofSet(500 + i, { w: Math.max(80, last.x1 - last.x0 - 16), density: 0.85, billboard: i % 3 === 1 });
    A.place(facade, roof, last.x0 + 8, t.top - 6, { dz: last.dz + ROOF_DZ, lights: strongest(roof, 1), castShadow: false });
  });
  front.slice(0, -1).forEach((f, i) => {
    const X0 = f.tower.x1 / pF, X1 = front[i + 1].tower.x0 / pF, pH = P(wiresHigh.z);
    if (X1 - X0 < 30) return;
    [470, 820, 1150].forEach((Y, k) => {
      if ((i + k) % 2) put(wiresHigh, makeLaundryLine(600 + i * 3 + k, { w: (X1 - X0 + 20) * pH, drop: 8, fill: 0.7 }), X0 - 10, Y, { lights: false });
      else put(wiresHigh, makeCableSpan(620 + i * 3 + k, { w: (X1 - X0 + 20) * pH, n: 3, drop: 18 }), X0 - 10, Y, { lights: false });
    });
  });

  yield [at('stalls'), 'stalls'];
  // ---- against the facades (props layer, z 16): in front of piers and lobbies, never across a shop opening
  const prop = (piece, X, o = {}) => { const r = put(props, piece, X, 0, { lights: strongest(piece, 1), ...o }); fx.push(...r.fx); return r; };
  const flat = { lights: false };
  prop(makeVendingMachine(4, { kind: 'drinks' }), -300);
  prop(makeCrates(2), 204, flat);
  prop(makeBin(52, { kind: 'dumpster' }), 870, flat);
  prop(makeGasBottles(2, { n: 3 }), 927, flat);
  prop(makeMenuBoard(4, { kind: 'totem' }), 1172, flat);
  prop(makeVendingMachine(60, { kind: 'snacks' }), 1330);
  prop(makePottedPlant(41, { kind: 'palm' }), 1676, flat);
  prop(makePallet(9, { load: 'boxes' }), 2000, flat);
  prop(makeBin(53, { kind: 'wheelie' }), 576, flat);
  prop(makeCardboard(5, { w: 50 }), 590, flat);
  prop(makeNewsBox(3, { text: 'フリー' }), 386, flat);
  // litter and wet grime along the foot of the walls
  for (let X = -500, k = 0; X < 2400; X += 470, k++) put(props, makeLitter(200 + k, { w: 420, bags: k % 2 }), X, 0, flat);

  // ---- the market (gameplay plane, z 0): stalls in front of piers / the alley mouth, low tables elsewhere
  const stall = (piece, X) => {
    let bulb = null;
    for (const n of flattenPiece(piece)) for (const l of n.piece.lights || []) {
      if (l.tag === 'festoon' && (!bulb || Math.abs(n.x + l.dx) < Math.abs(bulb.x))) bulb = { l, x: n.x + l.dx };
    }
    const r = put(play, piece, X, 0, { caster: 0, lights: (l) => bulb && l === bulb.l, lightGain: 2.2, radiusGain: 2.2 });
    fx.push(...r.fx.filter((f) => f.kind !== 'drip'));
    return r;
  };
  stall(makeFoodStall(11, { kind: 'noodles' }), -150);
  put(play, makeStoolSet(3, { n: 4, table: true }), 160, 0, flat);
  stall(makeFoodStall(12, { kind: 'grill', w: 104 }), 860);
  put(play, makeMarketTable(20, { goods: 'gadgets' }), 560, 0, flat);
  stall(makeFoodStall(89, { kind: 'fruit', w: 100 }), 1330);
  put(play, makeStoolSet(1), 1240, 0, flat);
  put(play, makeMarketTable(21, { goods: 'clothes' }), 1690, 0, { lightGain: 1.4, radiusGain: 1.6 });

  // ---- kerb (z -16): lamp posts (spots with visible cones), trees, bins, news and vending boxes, bikes, litter
  const lamp = (layer, seed, X, o, gain = 2.2) => {
    const r = put(layer, makeLampPost(seed, { style: 'cobra', ...o }), X, 0, { caster: 0, lights: (l) => l.tag === 'street', lightGain: gain, radiusGain: 1.5, scale: layer === fg1 ? P(fg1.z) * 0.9 : undefined });
    for (const l of r.lights) l.volumetric = 0.55;
  };
  lamp(kerb, 3, 20, { side: 'right' });
  lamp(kerb, 36, 560, { side: 'left', banner: true });
  lamp(kerb, 4, 1000, { side: 'right', banner: true });
  lamp(kerb, 41, 1500, { side: 'left' });
  lamp(kerb, 42, 1960, { side: 'right' });
  const orange = makeStreetTree(56, { kind: 'orange', layers: 10, bulbs: true });
  put(kerb, orange, 300, 0, { caster: 0, lights: strongest(orange, 1), lightGain: 1.4, radiusGain: 1.6 });
  put(kerb, makeStreetTree(6, { kind: 'plane', layers: 8 }), 1370, 0, { caster: 0, lights: false });
  put(kerb, makeBin(54, { kind: 'litter' }), 92, 0, flat);
  put(kerb, makeNewsBox(8), 128, 0, flat);
  put(kerb, makeVendingBox(9, { color: 'magenta' }), 420, 0, { lights: false });
  put(kerb, makeBikeRack(10, { n: 4 }), 700, 0, flat);
  put(kerb, makePottedPlant(43, { kind: 'box' }), 818, 0, flat);
  put(kerb, makeNewsBox(11, { text: 'ザッシ' }), 1080, 0, flat);
  put(kerb, makeBin(55, { kind: 'litter' }), 1124, 0, flat);
  put(kerb, makeVendingBox(12, { color: 'cyan', text: 'デンキ' }), 1590, 0, { lights: false });
  put(kerb, makeBikeRack(13, { n: 3 }), 1760, 0, flat);
  put(kerb, makeRubbishPile(5, { w: 60 }), 240, 0, flat);
  put(kerb, makeCardboard(14), 1230, 0, flat);
  put(kerb, makePottedPlant(44, { kind: 'tub' }), -40, 0, flat);
  for (let X = -600, k = 0; X < 2400; X += 520, k++) put(kerb, makeLitter(300 + k, { w: 380 }), X, -1, flat);

  yield [at('kerb'), 'kerb'];
  // ---- the far gutter (near layer, z -32 .. -56) and the near pavement up to the lens (fg layers): everything that
  //      stands on the floor of the street, src/world/streetfloor.js (its own art at the new scale, one sheet a layer)
  const streetFloor = placeStreetFloor(scene, A, { near, fg1, fg2 });

  // ---- the road (z -72) stays empty: it is the traffic lane. Light bounced off the wet asphalt so the bottom
  //      of the frame is not a black band: broad low fills under the stalls and shops
  for (const [X, col, k] of [[150, LIGHT.amber, 1.0], [700, LIGHT.magenta, 0.9], [1250, LIGHT.warm, 1.0], [1750, LIGHT.cyan, 0.85]]) {
    scene.addLight({ x: X, y: 30, z: -70, color: col, intensity: k, radius: 360, size: 40, castShadow: false });
  }

  // ---- ground: road, sidewalk, kerb face, the near pavement up to the lens
  const st = makeStreetGround(5, { w: 512, crossing: false });
  const GX0 = -3072, GX1 = 5120;
  for (const g of [st.road, st.sidewalk]) {
    scene.addGround({ x0: GX0, x1: GX1, z0: g.info.z0, z1: g.info.z1, y: g.info.y, tex: g.sprite, tileW: g.info.tileW, tileD: g.info.tileD, gloss: 1.0, puddles: g === st.road ? 0.85 : 0.6, seed: 3, tint: g === st.road ? [1.15, 1.12, 1.2] : [1, 1, 1] });
  }
  const slabs = makeGroundTile('slabs', 12, { w: 128, d: 128 });
  scene.addGround({ x0: GX0, x1: GX1, z0: -360, z1: st.road.info.z0, y: 0, tex: slabs.sprite, tileW: 96, tileD: 96, gloss: 0.8, puddles: 0.5, seed: 5, tint: [0.5, 0.5, 0.58] });
  const pK = P(LAYER_Z.kerb);
  for (let X = GX0; X < GX1; X += 512) A.place(kerb, st.kerb, X * pK, -6 * pK, { scale: pK, lights: false });

  // ---- pack the atlases and add every sprite
  for (const k of A.commitSteps()) yield [at('atlas', k), 'atlas'];
  if (cyanAd.pulse) for (const s of cyanAd.sprites) s.driver = cyanAd.pulse;

  yield [at('steam'), 'steam'];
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

  // default (static) view: a little under head height, tilted up so the towers start in the top of the frame
  const camera = { x: 800, y: 120, zoom: 0.9 };
  Object.assign(engine.camera, camera, { shiftY: -22, pitch: 6 * Math.PI / 180, roll: 0, fisheye: 0.1 });

  return {
    camera, bounds: BOUNDS,
    shots: {
      // low at the kerb, looking steeply up the canyon; rises and levels out onto the market
      opening: {
        shake: 0.6, seed: 5,
        keys: [
          { t: 0, x: 280, y: 22, shiftY: 44, zoom: 0.84, pitch: 18, roll: -5, fisheye: 0.22 },
          { t: 5, x: 450, y: 34, shiftY: 34, zoom: 0.85, pitch: 15.5, roll: -3.5, fisheye: 0.21 },
          { t: 10, x: 680, y: 64, shiftY: 12, zoom: 0.88, pitch: 11, roll: -1.5, fisheye: 0.18 },
          { t: 14, x: 840, y: 92, shiftY: -8, zoom: 0.9, pitch: 8, roll: 0.5, fisheye: 0.15 },
        ],
      },
      market: {
        shake: 0.5, seed: 9,
        keys: [
          { t: 0, x: 1640, y: 40, shiftY: 14, zoom: 0.9, pitch: 12, roll: 4, fisheye: 0.18 },
          { t: 7, x: 1240, y: 90, shiftY: -10, zoom: 0.9, pitch: 8, roll: 0.5, fisheye: 0.15 },
          { t: 14, x: 880, y: 140, shiftY: -30, zoom: 0.92, pitch: 5, roll: -3, fisheye: 0.12 },
        ],
      },
      walk: {
        shake: 0.45, seed: 3,
        keys: [
          { t: 0, x: 300, y: 140, shiftY: -34, zoom: 0.94, pitch: 5.5, roll: 0.8, fisheye: 0.1 },
          { t: 6, x: 800, y: 150, shiftY: -38, zoom: 0.94, pitch: 5, roll: -0.6, fisheye: 0.1 },
          { t: 12, x: 1300, y: 136, shiftY: -32, zoom: 0.94, pitch: 6, roll: 0.6, fisheye: 0.1 },
        ],
      },
      // the camera climbs the face of the towers from the street to about the tenth storey, looking up a little
      rise: {
        shake: 0.3, seed: 12,
        keys: [
          { t: 0, x: 1000, y: 110, shiftY: -30, zoom: 0.9, pitch: 4, roll: 0, fisheye: 0.12 },
          { t: 5, x: 1020, y: 300, shiftY: -22, zoom: 0.9, pitch: 6, roll: 0.6, fisheye: 0.12 },
          { t: 10, x: 1045, y: 560, shiftY: -12, zoom: 0.9, pitch: 7.5, roll: 0.4, fisheye: 0.12 },
          { t: 14, x: 1060, y: 820, shiftY: -6, zoom: 0.9, pitch: 9, roll: 0, fisheye: 0.12 },
        ],
      },
    },
    anchors: { alley: [alleyMid, 0, 60] },
    shops, rooms, plaza, streetFloor,
    lanes: { ...LANES, motorway: [{ z: -56, y: MOTOR_Y, x0: -1600, x1: 3600, dir: 1 }, { z: -32, y: MOTOR_Y, x0: -1600, x1: 3600, dir: -1 }] },
    climb, platforms, entrances, cores, floors, foundations, placeFloorRoom: (eng, fl, o = {}) => placeFloorRoom(eng, fl, { layer: facade, ...o }),
    cutaways: cutaways.map((c) => ({ id: c.id, sprites: c.sprites })),
    doors: doors.map((c) => ({ id: c.id, sprites: c.sprites })),
  };
}
