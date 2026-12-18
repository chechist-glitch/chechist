// AZAHAR dev tool - contact sheets of the CITY KIT (src/art/city) for tools/sprites.cjs.
//
//   node tools/sprites.cjs --module src/dev/city_sheets.js --export sheetShops --channels albedo --scale 2 --out <png>
//
// Every export returns { name: SpriteData } where each SpriteData is a pre-rendered CARD of one piece (so always
// look at them with `--channels albedo`). A card holds up to five panels, left to right:
//   flat     the whole piece tree composed far -> near, raw albedo with the emission painted over it
//   night    the same under a dim night ambient, lit by the piece's OWN lights (2D approximation) + emission
//   levels   one flat colour per integer LEVEL (see LEVEL_COLORS); lights are drawn as crosses / lines
//   oblique  software version of the engine's flat-layer stack ("lonchas"), seen from the right and above:
//            slice k of every slab is shifted by its depth, side ("core") texels are tinted like the engine
//   gloss    the gloss channel in grey
// The module also logs one line of statistics per piece and checks the SpriteData contract (integer levels
// 0 .. 12, transparent texels at level 0 with RGB 0, no emission on transparent texels).

import { createSpriteData } from '../art/spritedata.js';
import { PAL, GLOSS } from '../art/palette.js';
import { Slab, Rng, M, LV, edges, flattenPiece, pieceLights, pieceFx, placePiece } from '../art/city/core.js';
import { makeInterior, INTERIOR_KINDS } from '../art/city/interiors.js';
import { grime } from '../art/city/fixtures.js';
import { paintWindow, paintDoor, paintShutter, paintPorthole, WINDOW_STATES, WINDOW_KINDS } from '../art/city/windows.js';
import { makeNeonSign, makeOpenNeon, makeBladeSign, makeLightbox, makeLedTicker, makeArrowSign, makePharmacyCross, makeAdPanel,
  makeHangingSign, makeSmallSign, makeSignStack, AD_BRANDS, SMALL_SIGNS } from '../art/city/signs.js';
import { makeBalcony, makeACUnit, makeAwning, makeCanopy, makeFireEscape, makeLadder, makeDish, makeLaundryLine, makePlanter,
  makeCableSpan, makeBracketLamp, makeDuctRun, makeCage, makeMezzanine, makeTarp, makeScaffold, RAILING_STYLES } from '../art/city/attachments.js';
import { makeShop, SHOP_TYPES } from '../art/city/shops.js';
import { makeRoofItem, makeBillboard, makeParapet, makeRoofSet, ROOF_ITEMS } from '../art/city/roofs.js';
import { makeBuilding, BUILDING_STYLES } from '../art/city/buildings.js';
import { makeLampPost, makeTrafficLight, makeBollard, makeBin, makeRubbishPile, makeDebris, makeCrates, makePallet, makeBench,
  makeBusShelter, makeVendingMachine, makeKiosk, makeHydrant, makePottedPlant, makeStreetTree, makeFoodStall, makeStoolSet,
  makeMarketTable, makeMenuBoard, makeGasBottles, LAMP_STYLES, BOLLARD_KINDS, BIN_KINDS, PALLET_LOADS, VENDING_KINDS,
  KIOSK_KINDS, PLANT_KINDS, TREE_KINDS, STALL_KINDS } from '../art/city/props.js';
import { makeCar, makeVan, makeScooter, makeBicycle, VAN_LIVERIES, BIKE_LOADS } from '../art/city/vehicles.js';
import { makeSkyline, makeTower, makeMegablock, makeGiantAd, makeChimneys, makeCrane, makeViaduct, makeTrain, DEPTHS,
  TOWER_KINDS } from '../art/city/skyline.js';
import { makeFgRailing, makeFgCables, makeFgPillar, makeFgFoliage, makeFgCanopy, makeFgMotorbike } from '../art/city/foreground.js';
import { makeGroundTile, makeStreetGround, makeCover, GROUND_TILES, COVER_KINDS } from '../art/city/ground.js';

// ---------------------------------------------------------------------------------------------------------
// Software views
// ---------------------------------------------------------------------------------------------------------

/** Colour of each integer level in the "levels" panel (0 = back of the recesses .. 12 = the highest step). */
export const LEVEL_COLORS = ['#1c2030', '#3a3f96', '#2f72c8', '#2aa9bb', '#2fb46c', '#93c43c', '#dccb3c', '#ea9c30',
  '#e2622f', '#d43c5c', '#c246b2', '#9160e4', '#f4f4f4'];
const LEVEL_RGB = LEVEL_COLORS.map((c) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)]);

const BG = [11, 12, 20];
const SIDE_TINT = [0.6, 0.58, 0.66];
const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) LIN[i] = Math.pow(i / 255, 2.2);
const enc = (v) => Math.round(255 * Math.pow(v <= 0 ? 0 : v >= 1 ? 1 : v, 1 / 2.2));

/** Piece tree -> flat list of nodes in draw order (far -> near). X, Y: anchor in root space (+y up). */
function nodesOf(piece) {
  return flattenPiece(piece).map((n) => ({ piece: n.piece, sd: n.sprite, X: n.x, Y: n.y, x: n.x - n.ax, y: -n.y - (n.piece.h - n.ay), dz: n.dz }));
}

function boundsOf(nodes) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const n of nodes) {
    x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + n.sd.w); y1 = Math.max(y1, n.y + n.sd.h);
  }
  return { x0, y0, x1, y1 };
}

const levelAt = (sd, i) => (sd.relief ? Math.round(sd.normal[i * 4 + 3] * sd.relief.scale) : 0);

/** All lights of a tree in root space. */
function lightsOf(nodes) {
  const out = [];
  for (const n of nodes) {
    for (const l of n.piece.lights || []) {
      out.push({ ...l, x: n.X + l.dx, y: n.Y + l.dy, x2: l.x2 === undefined ? undefined : n.X + l.x2, y2: l.y2 === undefined ? undefined : n.Y + l.y2 });
    }
  }
  return out;
}

/** Light arriving at root-space point (X, Y) from one light (2D approximation of the engine's model). */
function lightGain(l, X, Y) {
  let px = l.x;
  let py = l.y;
  if (l.type === 'tube' && l.x2 !== undefined) {
    const vx = l.x2 - l.x;
    const vy = l.y2 - l.y;
    const t = Math.max(0, Math.min(1, ((X - l.x) * vx + (Y - l.y) * vy) / (vx * vx + vy * vy || 1)));
    px = l.x + vx * t;
    py = l.y + vy * t;
  }
  const dx = X - px;
  const dy = Y - py;
  const d = Math.sqrt(dx * dx + dy * dy + 49);
  let a = 1 - d / (l.radius || 80);
  if (a <= 0) return 0;
  a *= a;
  if (l.type === 'spot' && l.dir) {
    const dl = Math.hypot(l.dir[0], l.dir[1]) || 1;
    const c = (dx * l.dir[0] + dy * l.dir[1]) / (dl * Math.hypot(dx, dy) + 1e-3);
    const edge = Math.cos(l.angle || 0.6);
    a *= Math.max(0, Math.min(1, (c - edge) / (1 - edge) * 3));
  }
  return a * (l.intensity === undefined ? 1 : l.intensity);
}

function put(img, x, y, r, g, b) {
  if (x < 0 || y < 0 || x >= img.w || y >= img.h) return;
  const p = (y * img.w + x) * 4;
  img.d[p] = r; img.d[p + 1] = g; img.d[p + 2] = b; img.d[p + 3] = 255;
}

/** flat / night / gloss panels: nodes composed far -> near at offset (ox, oy). */
function drawFront(img, nodes, ox, oy, mode) {
  const lights = mode === 'night' ? lightsOf(nodes) : [];
  for (const n of nodes) {
    const sd = n.sd;
    for (let y = 0; y < sd.h; y++) {
      for (let x = 0; x < sd.w; x++) {
        const p = (y * sd.w + x) * 4;
        if (!sd.albedo[p + 3]) continue;
        const er = sd.emissive[p]; const eg = sd.emissive[p + 1]; const eb = sd.emissive[p + 2];
        if (mode === 'gloss') { const v = sd.normal[p + 2]; put(img, ox + n.x + x, oy + n.y + y, v, v, v); continue; }
        if (mode === 'prelit') {
          // what an UNLIT layer shows: the albedo as painted + the emission (no fog)
          let r = LIN[sd.albedo[p]] + LIN[er] * 3.5;
          let g = LIN[sd.albedo[p + 1]] + LIN[eg] * 3.5;
          let b = LIN[sd.albedo[p + 2]] + LIN[eb] * 3.5;
          r /= 1 + r * 0.6; g /= 1 + g * 0.6; b /= 1 + b * 0.6;
          put(img, ox + n.x + x, oy + n.y + y, enc(r * 1.6), enc(g * 1.6), enc(b * 1.6));
          continue;
        }
        if (mode === 'flat') {
          put(img, ox + n.x + x, oy + n.y + y, Math.max(sd.albedo[p], er), Math.max(sd.albedo[p + 1], eg), Math.max(sd.albedo[p + 2], eb));
          continue;
        }
        const nx = sd.normal[p] / 127.5 - 1;
        const ny = sd.normal[p + 1] / 127.5 - 1;
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        const key = Math.max(0, -0.55 * nx + 0.6 * ny + 0.58 * nz) * 0.3;
        let lr = 0.1 + 0.9 * key; let lg = 0.12 + 0.85 * key; let lb = 0.2 + 0.8 * key;
        const X = n.x + x + 0.5;
        const Y = -(n.y + y + 0.5);
        for (const l of lights) {
          const g = lightGain(l, X, Y);
          if (g > 0) { lr += l.color[0] * g; lg += l.color[1] * g; lb += l.color[2] * g; }
        }
        let r = LIN[sd.albedo[p]] * lr + LIN[er] * 3.5;
        let g = LIN[sd.albedo[p + 1]] * lg + LIN[eg] * 3.5;
        let b = LIN[sd.albedo[p + 2]] * lb + LIN[eb] * 3.5;
        r /= 1 + r * 0.6; g /= 1 + g * 0.6; b /= 1 + b * 0.6;
        put(img, ox + n.x + x, oy + n.y + y, enc(r), enc(g), enc(b));
      }
    }
  }
}

function drawLevels(img, nodes, ox, oy) {
  for (const n of nodes) {
    const sd = n.sd;
    for (let y = 0; y < sd.h; y++) {
      for (let x = 0; x < sd.w; x++) {
        const i = y * sd.w + x;
        if (!sd.albedo[i * 4 + 3]) continue;
        const c = LEVEL_RGB[Math.min(12, levelAt(sd, i))];
        put(img, ox + n.x + x, oy + n.y + y, c[0], c[1], c[2]);
      }
    }
  }
  for (const l of lightsOf(nodes)) {
    const c = [enc(l.color[0]), enc(l.color[1]), enc(l.color[2])];
    const px = Math.round(ox + l.x);
    const py = Math.round(oy - l.y);
    if (l.type === 'tube' && l.x2 !== undefined) {
      const n = Math.max(1, Math.round(Math.hypot(l.x2 - l.x, l.y2 - l.y)));
      for (let k = 0; k <= n; k++) put(img, Math.round(ox + l.x + ((l.x2 - l.x) * k) / n), Math.round(oy - l.y - ((l.y2 - l.y) * k) / n), c[0], c[1], c[2]);
    }
    if (l.type === 'spot' && l.dir) for (let k = 3; k < 12; k++) put(img, Math.round(px + l.dir[0] * k), Math.round(py - l.dir[1] * k), c[0], c[1], c[2]);
    for (let k = -3; k <= 3; k++) { put(img, px + k, py, 255, 255, 255); put(img, px, py + k, 255, 255, 255); }
    put(img, px, py, c[0], c[1], c[2]); put(img, px - 1, py, c[0], c[1], c[2]); put(img, px + 1, py, c[0], c[1], c[2]);
    put(img, px, py - 1, c[0], c[1], c[2]); put(img, px, py + 1, c[0], c[1], c[2]);
  }
}

const SHX = -0.55;
const SHY = 0.3;

/** Exploded flat-layer stack: slice k of a node at depth D = -dz + k is shifted by (D * SHX, D * SHY). */
function drawOblique(img, nodes, ox, oy) {
  for (const n of nodes) {
    const sd = n.sd;
    const max = sd.relief ? Math.round(sd.relief.max) : 0;
    for (let k = 0; k <= max; k++) {
      const D = -n.dz + k;
      const sx = Math.round(D * SHX);
      const sy = Math.round(D * SHY);
      for (let y = 0; y < sd.h; y++) {
        for (let x = 0; x < sd.w; x++) {
          const i = y * sd.w + x;
          const p = i * 4;
          if (!sd.albedo[p + 3]) continue;
          const f = levelAt(sd, i);
          if (f < k) continue;
          const face = f === k;
          const t = face ? [1, 1, 1] : SIDE_TINT;
          const eg = face ? 3.5 : 2.1;
          let r = LIN[sd.albedo[p]] * 0.5 * t[0] + LIN[sd.emissive[p]] * eg;
          let g = LIN[sd.albedo[p + 1]] * 0.52 * t[1] + LIN[sd.emissive[p + 1]] * eg;
          let b = LIN[sd.albedo[p + 2]] * 0.6 * t[2] + LIN[sd.emissive[p + 2]] * eg;
          r /= 1 + r * 0.6; g /= 1 + g * 0.6; b /= 1 + b * 0.6;
          put(img, ox + n.x + x + sx, oy + n.y + y + sy, enc(r), enc(g), enc(b));
        }
      }
    }
  }
}

/**
 * Render the card of one piece.
 * @param {Object} piece  a Piece of the kit
 * @param {string[]} [views]  any of 'flat', 'night', 'levels', 'oblique', 'gloss'
 * @returns {import('../art/spritedata.js').SpriteData}
 */
export function card(piece, views = ['flat', 'night', 'levels', 'oblique']) {
  const nodes = nodesOf(piece);
  const b = boundsOf(nodes);
  const W = b.x1 - b.x0;
  const H = b.y1 - b.y0;
  let dNear = 0;
  let dFar = 0;
  for (const n of nodes) {
    dNear = Math.max(dNear, -n.dz + (n.sd.relief ? n.sd.relief.max : 0));
    dFar = Math.max(dFar, n.dz);
  }
  const padL = Math.ceil(dNear * -SHX) + 1;
  const padR = Math.ceil(dFar * -SHX) + 1;
  const padT = Math.ceil(dFar * SHY) + 1;
  const padB = Math.ceil(dNear * SHY) + 1;
  const GAP = 3;
  let total = 0;
  for (const v of views) total += (v === 'oblique' ? W + padL + padR : W) + GAP;
  const hasOb = views.includes('oblique');
  const sd = createSpriteData(total - GAP, H + (hasOb ? padT + padB : 0));
  const img = { w: sd.w, h: sd.h, d: sd.albedo };
  for (let i = 0; i < sd.w * sd.h; i++) { img.d[i * 4] = BG[0]; img.d[i * 4 + 1] = BG[1]; img.d[i * 4 + 2] = BG[2]; img.d[i * 4 + 3] = 255; }
  let x = 0;
  const top = hasOb ? padT : 0;
  for (const v of views) {
    if (v === 'oblique') { drawOblique(img, nodes, x + padL - b.x0, top - b.y0); x += W + padL + padR + GAP; continue; }
    if (v === 'backlit') {
      // dark foreground art over a lit, hazy street: judge the silhouette
      for (let yy = 0; yy < sd.h; yy++) for (let xx = 0; xx < W; xx++) put(img, x + xx, yy, 74 - (yy * 22) / sd.h, 60, 104 - (yy * 30) / sd.h);
      drawFront(img, nodes, x - b.x0, top - b.y0, 'flat');
    } else if (v === 'levels') drawLevels(img, nodes, x - b.x0, top - b.y0); else drawFront(img, nodes, x - b.x0, top - b.y0, v);
    x += W + GAP;
    for (let y = 0; y < sd.h; y++) for (let g = 1; g <= GAP; g++) put(img, x - g, y, 30, 32, 48);
  }
  return sd;
}

/** Contract checks + one line of statistics per piece (console). */
export function inspect(name, piece) {
  const nodes = nodesOf(piece);
  let slices = 0;
  let texels = 0;
  let top = 0;
  let nLights = 0;
  const bad = [];
  for (const n of nodes) {
    const sd = n.sd;
    const max = sd.relief ? sd.relief.max : 0;
    slices += Math.round(max) + 1;
    top = Math.max(top, max);
    nLights += (n.piece.lights || []).length;
    if (sd.w > 2048 || sd.h > 2048) bad.push(`${n.piece.name}: larger than 2048`);
    let e1 = 0; let e2 = 0; let e3 = 0; let e4 = 0;
    for (let i = 0; i < sd.w * sd.h; i++) {
      const p = i * 4;
      const a = sd.albedo[p + 3];
      const hv = sd.relief ? sd.normal[p + 3] * sd.relief.scale : 0;
      if (a) texels++;
      if (a !== 0 && a !== 255) e4++;
      if (!a && (sd.albedo[p] || sd.albedo[p + 1] || sd.albedo[p + 2] || sd.emissive[p] || sd.emissive[p + 1] || sd.emissive[p + 2])) e1++;
      if (!a && hv !== 0) e2++;
      if (Math.abs(hv - Math.round(hv)) > 1e-6 || hv > 12) e3++;
    }
    if (e1) bad.push(`${n.piece.name}: ${e1} transparent texels with colour / emission`);
    if (e2) bad.push(`${n.piece.name}: ${e2} transparent texels with height`);
    if (e3) bad.push(`${n.piece.name}: ${e3} texels with a non-integer or too high level`);
    if (e4) bad.push(`${n.piece.name}: ${e4} texels with partial alpha`);
  }
  const bb = boundsOf(nodes);
  console.log(`piece ${name}: ${piece.w}x${piece.h} (tree ${bb.x1 - bb.x0}x${bb.y1 - bb.y0}) slabs=${nodes.length} slices=${slices} maxLevel=${top} lights=${nLights} texels=${texels}`);
  for (const m of bad) console.log(`CHECK FAILED ${name} / ${m}`);
  return bad.length === 0;
}

/** [[name, Piece], ...] -> { name: card } */
function cards(list, views) {
  const out = {};
  for (const [name, piece] of list) {
    inspect(name, piece);
    out[name] = card(piece, views);
  }
  return out;
}

const V4 = ['flat', 'night', 'levels', 'oblique'];
const V3 = ['night', 'levels', 'oblique'];

// ---------------------------------------------------------------------------------------------------------
// Families
// ---------------------------------------------------------------------------------------------------------

function familyWindows() {
  const out = [];
  for (const seed of [1, 2]) {
    const rnd = new Rng(seed * 77);
    const R = seed === 1 ? M.conc : M.plasterOchre;
    const b = new Slab('ventanas-' + seed, 300, 196);
    const s = b.s;
    s.rect(0, 0, b.w, b.h, { c: R[2], h: LV.wall, g: GLOSS.plaster });
    grime(s, 0, 0, b.w, b.h, seed);
    let i = 0;
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 6; col++) {
        const state = WINDOW_STATES[i % WINDOW_STATES.length];
        const kind = WINDOW_KINDS[(i + seed * 3) % WINDOW_KINDS.length];
        i++;
        paintWindow(b, 12 + col * 48, 12 + row * 62, 30, 42, {
          kind, state, rnd: rnd.fork(i), deep: seed === 2, lights: true,
          sill: { R: M.stone }, surround: col % 2 ? { R: M.stone, key: row === 0 } : null,
        });
      }
    }
    edges(s);
    out.push([b.name, b.done()]);
  }
  const d = new Slab('puertas', 330, 110);
  d.s.rect(0, 0, d.w, d.h, { c: M.concWarm[2], h: LV.wall, g: GLOSS.concrete });
  grime(d.s, 0, 0, d.w, d.h, 5);
  const rnd = new Rng(9);
  ['steel', 'wood', 'glass', 'service'].forEach((kind, k) => {
    paintDoor(d, 10 + k * 50, d.h - 70, 36, 70, { kind, rnd: rnd.fork(kind), frame: k & 1 ? { R: M.stone } : null, glow: k === 2 ? 'warm' : k === 0 ? 'fluor' : null });
  });
  paintShutter(d, 210, d.h - 80, 52, 80, { rnd: rnd.fork('s1'), posters: true, leak: 'warm' });
  paintShutter(d, 270, d.h - 80, 52, 80, { rnd: rnd.fork('s2'), open: 0.55, R: M.paintGreen });
  paintPorthole(d, 200, 16, 6, { glow: 'warm' });
  paintPorthole(d, 20, 16, 7, {});
  edges(d.s);
  out.push([d.name, d.done()]);
  return out;
}

function familySigns() {
  const out = [];
  const add = (p, tag) => out.push([`${p.name}${tag === undefined ? '' : '-' + tag}`, p]);
  add(makeNeonSign(11, { text: 'BAR NEBLINA', color: 'magenta', color2: 'cyan', icon: 'copa', border: true, broken: false }), 1);
  add(makeNeonSign(12, { text: 'FIDEOS', sub: 'CALDO CASERO', color: 'amber', color2: 'red', font: 'display', icon: 'cuenco', border: false }), 2);
  add(makeNeonSign(13, { text: 'HOTEL ALBA', color: 'cyan', color2: 'violet', icon: 'luna', broken: true }), 3);
  for (const seed of [14, 15, 16]) add(makeNeonSign(seed), seed);
  for (const seed of [1, 2, 3]) add(makeOpenNeon(seed, seed === 2 ? { icon: 'jarra', text: 'CAÑAS' } : {}), seed);
  for (const seed of [1, 2, 3, 4, 5]) add(makeBladeSign(seed, seed === 5 ? { text: 'RECREATIVOS', style: 'neon' } : {}), seed);
  for (const seed of [1, 2, 3, 4]) add(makeLightbox(seed, seed === 4 ? { text: 'FARMACIA', sub: 'GUARDIA 24 HORAS', glow: 'green', icon: 'cruz', inverse: false } : {}), seed);
  for (const seed of [1, 2]) add(makeLedTicker(seed), seed);
  for (const seed of [1, 2, 3]) add(makeArrowSign(seed, { dir: ['left', 'right', 'down'][seed - 1] }), seed);
  add(makePharmacyCross(1));
  AD_BRANDS.forEach((brand, i) => add(makeAdPanel(40 + i, { brand, tired: i === 4 })));
  for (const seed of [1, 2]) add(makeHangingSign(seed), seed);
  SMALL_SIGNS.forEach((kind, i) => add(makeSmallSign(60 + i, { kind })));
  return out;
}

function familyAttachments() {
  const out = [];
  const add = (p, tag) => out.push([`${p.name}${tag === undefined ? '' : '-' + tag}`, p]);
  RAILING_STYLES.forEach((style, i) => add(makeBalcony(20 + i, { style, w: 58 + i * 8, cloth: i % 2 === 0, planters: i % 3 === 1 }), style));
  for (const seed of [1, 2, 3]) add(makeACUnit(seed, { size: seed === 3 ? 'large' : 'small' }), seed);
  add(makeAwning(1, { w: 84, text: 'ULTRAMARINOS', valance: 'scallop' }), 1);
  add(makeAwning(2, { w: 60, R2: null, valance: 'zigzag' }), 2);
  add(makeAwning(3, { w: 70, valance: 'straight' }), 3);
  add(makeCanopy(1, { w: 66, text: 'HOTEL ALBA' }), 1);
  add(makeCanopy(2, { w: 48, color: 'fluor' }), 2);
  add(makeFireEscape(1, { floors: 3 }), 1);
  add(makeFireEscape(2, { floors: 2, w: 64 }), 2);
  add(makeLadder(1, { h: 70 }));
  for (const seed of [1, 2, 3]) add(makeDish(seed), seed);
  for (const seed of [1, 2]) add(makeLaundryLine(seed, { w: seed === 1 ? 110 : 80 }), seed);
  ['box', 'pots', 'basket'].forEach((kind, i) => add(makePlanter(5 + i, { kind }), kind));
  add(makeCableSpan(1, { w: 170, festoon: 'mixed', lamp: false, shoes: true }), 1);
  add(makeCableSpan(2, { w: 150, festoon: false, lamp: true }), 2);
  add(makeCableSpan(3, { w: 130, festoon: 'warm', lamp: false, shoes: false }), 3);
  ['lantern', 'globe', 'shade'].forEach((style, i) => add(makeBracketLamp(i + 1, { style, side: i === 1 ? 'right' : 'left' }), style));
  add(makeDuctRun(1, { h: 120 }));
  return out;
}

function familyShops() {
  const out = [];
  SHOP_TYPES.forEach((type, i) => {
    out.push([`tienda-${type}-a`, makeShop(100 + i, { type, w: 112, wall: [M.conc, M.plasterOchre, M.concWarm, M.brickDark][i % 4] })]);
    out.push([`tienda-${type}-b`, makeShop(200 + i * 7, { type, w: [96, 128, 140][i % 3], wall: [M.plasterGreen, M.concDark, M.plasterRose][i % 3] })]);
  });
  return out;
}

/** The bolted-on additions of the commercial street: cages, annexes, plastic sheeting, scaffolds, sign stacks. */
function familyAdditions() {
  const out = [];
  const add = (p, tag) => out.push([`${p.name}${tag === undefined ? '' : '-' + tag}`, p]);
  for (const seed of [1, 2, 3]) add(makeCage(seed, seed === 2 ? { w: 56, h: 52, bulb: true } : {}), seed);
  for (const seed of [1, 2, 3]) add(makeMezzanine(seed, seed === 3 ? { w: 70, lit: true } : {}), seed);
  add(makeTarp(1, { w: 90 }), 1);
  add(makeTarp(2, { w: 64, drop: 16 }), 2);
  add(makeTarp(3, { w: 110, drop: 24 }), 3);
  add(makeScaffold(1, { w: 130, lifts: 2 }), 1);
  add(makeScaffold(2, { w: 96, lifts: 3, net: true }), 2);
  for (const seed of [1, 2, 3, 4]) add(makeSignStack(seed, seed === 4 ? { n: 6, side: 'right' } : {}), seed);
  return out;
}

function familyRoofs() {
  const out = [];
  const add = (p, tag) => out.push([`${p.name}${tag === undefined ? '' : '-' + tag}`, p]);
  ROOF_ITEMS.forEach((kind, i) => { add(makeRoofItem(kind, 10 + i), 'a'); add(makeRoofItem(kind, 50 + i * 3), 'b'); });
  add(makeBillboard(1, {}), 1);
  add(makeBillboard(2, { w: 120, h: 70, neon: true }), 2);
  ['wall', 'rail', 'balustrade', 'tiles'].forEach((kind, i) => add(makeParapet(i + 1, { kind, w: 150 }), kind));
  for (const seed of [1, 2, 3]) add(makeRoofSet(seed, { w: 300 + seed * 30, billboard: seed === 2 }), seed);
  return out;
}

function familyBuildings() {
  const out = [];
  BUILDING_STYLES.forEach((style, i) => {
    for (const seed of [1, 2]) {
      try {
        out.push([`edificio-${style}-${seed}`, makeBuilding(300 + i * 17 + seed * 101, { style })]);
      } catch (err) {
        console.log(`GEN FAILED edificio-${style}-${seed}: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`);
      }
    }
  });
  return out;
}

/** Collector that survives a failing generator: add(name, () => piece). */
function collector() {
  const out = [];
  const add = (tag, fn) => {
    try {
      const p = fn();
      out.push([tag === undefined || tag === '' ? p.name : `${p.name}-${tag}`, p]);
    } catch (err) {
      console.log(`GEN FAILED ${tag}: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`);
    }
  };
  return { out, add };
}

/** Street furniture: lamp posts, traffic lights, bollards, bins, hydrant, bench, shelter, machines, kiosks. */
function familyStreet() {
  const { out, add } = collector();
  LAMP_STYLES.forEach((style, i) => {
    add('a', () => makeLampPost(3 + i, { style, side: 'right' }));
    add('b', () => makeLampPost(31 + i * 5, { style, side: 'left', banner: true }));
  });
  ['red', 'green', 'amber'].forEach((state, i) => add(state, () => makeTrafficLight(7 + i, { state, side: i === 1 ? 'left' : 'right' })));
  BOLLARD_KINDS.forEach((kind, i) => { add('a', () => makeBollard(1 + i, { kind })); add('b', () => makeBollard(40 + i, { kind })); });
  BIN_KINDS.forEach((kind, i) => { add('a', () => makeBin(2 + i, { kind })); add('b', () => makeBin(50 + i * 3, { kind })); });
  for (const seed of [1, 2]) add(seed, () => makeHydrant(seed));
  for (const seed of [1, 2]) add(seed, () => makeBench(seed));
  add(1, () => makeBusShelter(1, { side: 'right' }));
  add(2, () => makeBusShelter(2, { side: 'left' }));
  VENDING_KINDS.forEach((kind, i) => { add('a', () => makeVendingMachine(4 + i, { kind })); add('b', () => makeVendingMachine(60 + i * 7, { kind })); });
  KIOSK_KINDS.forEach((kind, i) => { add('a', () => makeKiosk(5 + i, { kind })); add('b', () => makeKiosk(70 + i * 7, { kind })); });
  return out;
}

/** Night-market clutter: stalls, stools, tables, menu boards, gas bottles, crates, pallets, rubbish, debris. */
function familyMarket() {
  const { out, add } = collector();
  STALL_KINDS.forEach((kind, i) => { add('a', () => makeFoodStall(11 + i, { kind })); add('b', () => makeFoodStall(80 + i * 9, { kind, w: 96 + i * 20 })); });
  for (const seed of [1, 2, 3]) add(seed, () => makeStoolSet(seed, seed === 3 ? { n: 4, table: true } : {}));
  ['gadgets', 'clothes', 'jars'].forEach((goods, i) => add(goods, () => makeMarketTable(20 + i, { goods })));
  ['aframe', 'totem'].forEach((kind, i) => { add('a', () => makeMenuBoard(3 + i, { kind })); add('b', () => makeMenuBoard(33 + i, { kind })); });
  for (const seed of [1, 2]) add(seed, () => makeGasBottles(seed, { n: seed + 1 }));
  for (const seed of [1, 2, 3]) add(seed, () => makeCrates(seed, seed === 3 ? { w: 70 } : {}));
  PALLET_LOADS.forEach((load, i) => add(load, () => makePallet(9 + i, { load })));
  for (const seed of [1, 2, 3]) add(seed, () => makeRubbishPile(seed, seed === 3 ? { w: 70 } : {}));
  for (const seed of [1, 2]) add(seed, () => makeDebris(seed, seed === 2 ? { w: 96 } : {}));
  return out;
}

/** Plants in pots and street trees (crowns = stacks of foliage slabs). */
function familyGreen() {
  const { out, add } = collector();
  PLANT_KINDS.forEach((kind, i) => { add('a', () => makePottedPlant(1 + i, { kind })); add('b', () => makePottedPlant(41 + i * 3, { kind })); });
  TREE_KINDS.forEach((kind, i) => {
    add('a', () => makeStreetTree(5 + i, { kind }));
    add('b', () => makeStreetTree(55 + i * 3, { kind, layers: 10, bulbs: true }));
    add('c', () => makeStreetTree(95 + i * 3, { kind, layers: 6 }));
  });
  return out;
}

/** Vehicles parked along the kerb. */
function familyVehicles() {
  const { out, add } = collector();
  add('a', () => makeCar(1, { body: 'hatch', roof: 'none', side: 'right', lights: 'on' }));
  add('b', () => makeCar(2, { body: 'saloon', roof: 'none', side: 'left', lights: 'parked' }));
  add('c', () => makeCar(3, { body: 'saloon', roof: 'taxi', side: 'right', lights: 'parked' }));
  add('d', () => makeCar(4, { body: 'hatch', roof: 'rack', side: 'left', lights: 'off' }));
  VAN_LIVERIES.forEach((l, i) => add(i, () => makeVan(10 + i * 3, { livery: i, side: i & 1 ? 'left' : 'right', lights: ['on', 'off', 'parked'][i % 3] })));
  add('a', () => makeScooter(1, { delivery: false, side: 'right', lights: 'off' }));
  add('b', () => makeScooter(2, { delivery: true, side: 'right', lights: 'parked' }));
  add('c', () => makeScooter(3, { delivery: true, side: 'left', lights: 'on' }));
  add('d', () => makeScooter(4, { delivery: false, side: 'left', lights: 'parked' }));
  BIKE_LOADS.forEach((load, i) => { add(load + '-a', () => makeBicycle(5 + i, { load, side: 'right', lamp: i === 0 })); add(load + '-b', () => makeBicycle(25 + i * 3, { load, side: 'left' })); });
  return out;
}

/** Strips of far city, one per depth class and seed (pre-lit, flat: look at them with the 'prelit' panel). */
function familySkyline() {
  const { out, add } = collector();
  DEPTHS.forEach((depth, d) => {
    add(1, () => makeSkyline(11 + d, { depth, w: 704 }));
    add(2, () => makeSkyline(50 + d * 7, { depth, w: 704, density: 0.5 }));
  });
  return out;
}

/** The single far pieces: towers of every kind and class, megablocks, adverts, chimneys, cranes, railway. */
function familyFar() {
  const { out, add } = collector();
  DEPTHS.forEach((depth, d) => {
    TOWER_KINDS.forEach((kind, i) => add(i, () => makeTower(20 + d * 10 + i, { depth, kind })));
    add(1, () => makeMegablock(3 + d, { depth }));
    add(1, () => makeGiantAd(5 + d, { depth }));
    add(2, () => makeGiantAd(15 + d, { depth }));
    if (d < 2) add(1, () => makeChimneys(7 + d, { depth }));
    add(1, () => makeCrane(9 + d, { depth, side: d & 1 ? 'left' : 'right' }));
  });
  add(1, () => makeViaduct(1, { depth: 'near', w: 512 }));
  add(1, () => makeTrain(1, { depth: 'near', cars: 4 }));
  add(2, () => makeTrain(2, { depth: 'near', cars: 3, side: 'left' }));
  add(1, () => makeViaduct(2, { depth: 'mid', w: 512 }));
  add(1, () => makeTrain(3, { depth: 'mid', cars: 6 }));
  return out;
}

/** Foreground occluders (layers fg1 / fg2): dark, bold, meant to be seen blurred. */
function familyForeground() {
  const { out, add } = collector();
  ['bars', 'pipes', 'mesh'].forEach((style, i) => add(style, () => makeFgRailing(1 + i, { style, w: 368 })));
  add(1, () => makeFgCables(1, { w: 520 }));
  add(2, () => makeFgCables(2, { w: 520, bare: true, lamps: 3 }));
  add('a', () => makeFgPillar(1, { kind: 'concrete' }));
  add('b', () => makeFgPillar(2, { kind: 'steel' }));
  add('top', () => makeFgFoliage(1, { from: 'top' }));
  add('bottom', () => makeFgFoliage(2, { from: 'bottom' }));
  add(1, () => makeFgCanopy(1, { w: 512 }));
  add(2, () => makeFgCanopy(2, { w: 384, bulbs: false }));
  add('a', () => makeFgMotorbike(1, { side: 'right', lamp: true }));
  add('b', () => makeFgMotorbike(2, { side: 'left' }));
  add('fg2', () => makeFgPillar(3, { layer: 'fg2', kind: 'steel' }));
  add('fg2', () => makeFgCables(3, { layer: 'fg2', w: 700 }));
  return out;
}

/**
 * Card of a ground tile: the albedo (+ emission) repeated rx x ry times to show the seams, then one flat
 * colour per level, then the gloss in grey. stack: the three panels one under another (wide strips).
 */
function tileCard(piece, o = {}) {
  const t = piece.sprite;
  const rx = o.rx || 1;
  const ry = o.ry || 1;
  const GAP = 3;
  const sd = o.stack ? createSpriteData(t.w * rx, t.h * (ry + 2) + 2 * GAP) : createSpriteData(t.w * (rx + 2) + 2 * GAP, t.h * ry);
  const img = { w: sd.w, h: sd.h, d: sd.albedo };
  for (let i = 0; i < sd.w * sd.h; i++) { img.d[i * 4] = BG[0]; img.d[i * 4 + 1] = BG[1]; img.d[i * 4 + 2] = BG[2]; img.d[i * 4 + 3] = 255; }
  const panel = (ox, oy, nx, ny, mode) => {
    for (let y = 0; y < t.h * ny; y++) {
      for (let x = 0; x < t.w * nx; x++) {
        const i = (y % t.h) * t.w + (x % t.w);
        const p = i * 4;
        if (!t.albedo[p + 3]) continue;
        if (mode === 'levels') { const c = LEVEL_RGB[Math.min(12, levelAt(t, i))]; put(img, ox + x, oy + y, c[0], c[1], c[2]); }
        else if (mode === 'gloss') put(img, ox + x, oy + y, t.normal[p + 2], t.normal[p + 2], t.normal[p + 2]);
        else put(img, ox + x, oy + y, Math.max(t.albedo[p], t.emissive[p]), Math.max(t.albedo[p + 1], t.emissive[p + 1]), Math.max(t.albedo[p + 2], t.emissive[p + 2]));
      }
    }
  };
  panel(0, 0, rx, ry, 'flat');
  if (o.stack) { panel(0, t.h * ry + GAP, rx, 1, 'levels'); panel(0, t.h * (ry + 1) + 2 * GAP, rx, 1, 'gloss'); }
  else { panel(t.w * rx + GAP, 0, 1, 1, 'levels'); panel(t.w * (rx + 1) + 2 * GAP, 0, 1, 1, 'gloss'); }
  return sd;
}

/** [[name, ground Piece, card options], ...] */
function familyGround() {
  const out = [];
  const add = (name, fn, o) => {
    try { out.push([name, fn(), o]); } catch (err) { console.log(`GEN FAILED ${name}: ${err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err}`); }
  };
  GROUND_TILES.forEach((kind, i) => {
    add(`suelo-${kind}-a`, () => makeGroundTile(kind, 1 + i), { rx: 2, ry: 2 });
    add(`suelo-${kind}-b`, () => makeGroundTile(kind, 40 + i * 3, kind === 'tactile' ? { mode: 'bars' } : {}), { rx: 2, ry: 2 });
  });
  COVER_KINDS.forEach((kind, i) => {
    add(`tapa-${kind}-a`, () => makeCover(kind, 3 + i), {});
    add(`tapa-${kind}-b`, () => makeCover(kind, 30 + i * 5), {});
  });
  for (const [seed, crossing] of [[5, 300], [9, false]]) {
    let st = null;
    add(`calle-${seed}-calzada`, () => { st = makeStreetGround(seed, { w: 512, crossing }); return st.road; }, { stack: true });
    if (st) { add(`calle-${seed}-acera`, () => st.sidewalk, { stack: true }); add(`calle-${seed}-bordillo`, () => st.kerb, { stack: true }); }
  }
  return out;
}

/** Ground tiles, strips and covers: [ albedo repeated | levels | gloss ]. */
export const sheetGround = () => {
  const out = {};
  for (const [name, piece, o] of familyGround()) { inspect(name, piece); out[name] = tileCard(piece, o); }
  return out;
};

/**
 * Self-test of the kit (console only; the sheet it returns is one small card):
 *  - determinism: every family is generated twice and compared byte by byte (sprites, lights, fx);
 *  - placePiece: one building is placed on a recording stand-in for an engine layer, and the number of sprites
 *    and lights, their order and one mirrored placement are checked against flattenPiece / pieceLights.
 */
export function sheetCheck() {
  const families = { windows: familyWindows, signs: familySigns, attachments: familyAttachments, additions: familyAdditions,
    shops: familyShops, roofs: familyRoofs, buildings: familyBuildings, street: familyStreet, market: familyMarket,
    green: familyGreen, vehicles: familyVehicles, skyline: familySkyline, far: familyFar, foreground: familyForeground,
    ground: familyGround };
  const same = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
  const strip = (k, v) => (k === 'sprite' || k === 'piece' ? undefined : v);
  let total = 0;
  let failed = 0;
  for (const [fam, fn] of Object.entries(families)) {
    const A = fn();
    const B = fn();
    let bad = A.length !== B.length ? 1 : 0;
    for (let i = 0; i < A.length && i < B.length; i++) {
      const na = flattenPiece(A[i][1]);
      const nb = flattenPiece(B[i][1]);
      let ok = na.length === nb.length && JSON.stringify(pieceLights(A[i][1]), strip) === JSON.stringify(pieceLights(B[i][1]), strip)
        && JSON.stringify(pieceFx(A[i][1])) === JSON.stringify(pieceFx(B[i][1]));
      for (let j = 0; ok && j < na.length; j++) {
        const s1 = na[j].sprite;
        const s2 = nb[j].sprite;
        ok = na[j].x === nb[j].x && na[j].y === nb[j].y && na[j].dz === nb[j].dz && same(s1.albedo, s2.albedo) && same(s1.normal, s2.normal) && same(s1.emissive, s2.emissive);
      }
      total++;
      if (!ok) { bad++; console.log(`DETERMINISM FAILED ${fam} / ${A[i][0]}`); }
    }
    failed += bad;
    console.log(`determinism ${fam}: ${A.length} pieces, ${bad ? bad + ' DIFFER' : 'identical twice'}`);
  }
  console.log(`determinism total: ${total} pieces, ${failed} failures`);
  // placePiece against a recording layer
  const rec = { sprites: [], lights: [], drivers: 0 };
  const scene = { addLight: (o) => { rec.lights.push(o); return o; }, flicker: (o) => { rec.drivers++; return { ...o, value: 1 }; } };
  const layer = { z: 38.4, scene, add: (sd, o) => { const s = { sd, ...o }; rec.sprites.push(s); return s; } };
  const b = makeBuilding(418, { style: 'tile' });
  const nodes = flattenPiece(b);
  const ls = pieceLights(b);
  const r1 = placePiece(layer, b, 1000, 0, { caster: 2 });
  const p = 384 / (384 + 38.4);
  let ok = r1.sprites.length === nodes.length && r1.lights.length === ls.length;
  for (let i = 1; i < r1.sprites.length; i++) if (r1.sprites[i].dz > r1.sprites[i - 1].dz) ok = false;
  const root = r1.sprites.find((s) => s.sd === b.sprite);
  ok = ok && root && root.x === 1000 && root.y === 0 && Math.abs(root.dz - nodes.find((n) => n.piece === b).dz) < 1e-9 && root.caster === 2 && r1.sprites.filter((s) => s.caster !== -1).length === 1;
  if (ls.length) ok = ok && Math.abs(r1.lights[0].x - (1000 + ls[0].dx) / p) < 1e-6 && Math.abs(r1.lights[0].y - ls[0].dy / p) < 1e-6 && Math.abs(r1.lights[0].z - (38.4 + ls[0].dz)) < 1e-6;
  const r2 = placePiece(layer, b, 1000, 0, { flipX: true, lights: (l) => l.tag === 'shop' || l.tag === 'street' });
  if (ls.length) ok = ok && r2.lights.length === ls.filter((l) => l.tag === 'shop' || l.tag === 'street').length;
  ok = ok && r2.sprites.every((s, i) => s.flipX && Math.abs((s.x - 1000) + (r1.sprites[i].x - 1000)) < 1e-9);
  console.log(`placePiece ${ok ? 'ok' : 'FAILED'}: ${b.name} -> ${r1.sprites.length} sprites, ${r1.lights.length} lights (${rec.drivers} flicker drivers), ${r1.fx.length} fx; mirrored with a light filter -> ${r2.lights.length} lights`);
  const tags = {};
  for (const l of ls) tags[l.tag || 'untagged'] = (tags[l.tag || 'untagged'] || 0) + 1;
  console.log(`placePiece light tags of ${b.name}: ${JSON.stringify(tags)}`);
  return { check: card(makeHydrant(1), ['flat']) };
}

/** Shop interiors (interiors.js): the whole set, then every card of it alone. */
function familyInteriors() {
  const out = [];
  for (const kind of INTERIOR_KINDS) {
    const p = makeInterior(kind, 11, { w: 120 });
    if (!p) continue;
    out.push([`interior-${kind}`, p]);
    for (const c of [{ piece: { ...p, parts: undefined } }, ...p.parts]) out.push([c.piece.name, { ...c.piece, parts: undefined }]);
  }
  return out;
}

// Per family: sheetX (all four panels), sheetXFlat, sheetXNight, sheetXLayers (levels + oblique).
const mk = (family, views) => () => cards(family(), views);

export const sheetForeground = mk(familyForeground, ['backlit', 'levels']);
export const sheetForegroundNight = mk(familyForeground, ['night']);

export const sheetSkyline = mk(familySkyline, ['prelit']);
export const sheetFar = mk(familyFar, ['prelit']);

export const sheetVehicles = mk(familyVehicles, V4);
export const sheetVehiclesFlat = mk(familyVehicles, ['flat']);
export const sheetVehiclesNight = mk(familyVehicles, ['night']);
export const sheetVehiclesLayers = mk(familyVehicles, ['levels', 'oblique']);

export const sheetStreet = mk(familyStreet, V4);
export const sheetStreetFlat = mk(familyStreet, ['flat']);
export const sheetStreetNight = mk(familyStreet, ['night']);
export const sheetStreetLayers = mk(familyStreet, ['levels', 'oblique']);

export const sheetMarket = mk(familyMarket, V4);
export const sheetMarketFlat = mk(familyMarket, ['flat']);
export const sheetMarketNight = mk(familyMarket, ['night']);
export const sheetMarketLayers = mk(familyMarket, ['levels', 'oblique']);

export const sheetGreen = mk(familyGreen, V4);
export const sheetGreenFlat = mk(familyGreen, ['flat']);
export const sheetGreenNight = mk(familyGreen, ['night']);
export const sheetGreenLayers = mk(familyGreen, ['levels', 'oblique']);

export const sheetBuildings = mk(familyBuildings, V4);
export const sheetBuildingsFlat = mk(familyBuildings, ['flat']);
export const sheetBuildingsNight = mk(familyBuildings, ['night']);
export const sheetBuildingsLayers = mk(familyBuildings, ['levels', 'oblique']);

export const sheetRoofs = mk(familyRoofs, V4);
export const sheetRoofsFlat = mk(familyRoofs, ['flat']);
export const sheetRoofsNight = mk(familyRoofs, ['night']);
export const sheetRoofsLayers = mk(familyRoofs, ['levels', 'oblique']);

export const sheetAdditions = mk(familyAdditions, V4);
export const sheetAdditionsFlat = mk(familyAdditions, ['flat']);
export const sheetAdditionsNight = mk(familyAdditions, ['night']);
export const sheetAdditionsLayers = mk(familyAdditions, ['levels', 'oblique']);

export const sheetShops = mk(familyShops, V4);
export const sheetShopsFlat = mk(familyShops, ['flat']);
export const sheetShopsNight = mk(familyShops, ['night']);
export const sheetShopsLayers = mk(familyShops, ['levels', 'oblique']);

export const sheetSigns = mk(familySigns, V4);
export const sheetSignsFlat = mk(familySigns, ['flat']);
export const sheetSignsNight = mk(familySigns, ['night']);
export const sheetSignsLayers = mk(familySigns, ['levels', 'oblique']);
export const sheetAttachments = mk(familyAttachments, V4);
export const sheetAttachmentsFlat = mk(familyAttachments, ['flat']);
export const sheetAttachmentsNight = mk(familyAttachments, ['night']);
export const sheetAttachmentsLayers = mk(familyAttachments, ['levels', 'oblique']);

export const sheetWindows = mk(familyWindows, V4);
export const sheetWindowsFlat = mk(familyWindows, ['flat']);
export const sheetWindowsNight = mk(familyWindows, ['night']);
export const sheetWindowsLayers = mk(familyWindows, ['levels', 'oblique']);

export const sheetInteriors = mk(familyInteriors, ['night']);
export const sheetInteriorsFlat = mk(familyInteriors, ['flat']);

/** Default export of the tool: a small overview. */
export const previewSprites = () => cards(familyWindows(), V3);
