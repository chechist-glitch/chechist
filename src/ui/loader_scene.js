// AZAHAR ui - what the LOADING SCREEN draws (src/ui/loader.js runs it): the corner of the street where the game
// begins (src/ui/intro.js), built with the street's own code while the real one loads - the house over the noodle
// bar (shop5, market.js FRONT b3) with its ground storey and the room behind the glass, the lamp, the stall, the bins
// and boxes, the floor of the street (streetfloor.js) - at the same places, through the same atlas placer. Dark at
// first: the bar's window sign reads CARGANDO / ヨミコミ and flickers on; the camera comes slowly towards the bar and
// the corner gets put together round it as the load goes on: piece after piece arrives (falling from above or sliding
// in from a side, slab after slab) and its neon and bulbs come on with a stutter. Every text is a small sign of the
// street: AZAHAR in neon, the percentage on an LED board, the step in katakana on a lightbox, its translation
// scrolling on a long LED band. The lights live: signs stutter now and then, cars pass and sweep the wet street with
// their headlights; rain, haze and glow rise to the street's own. The mouse moves the camera a little (parallax), a
// click gives the neon a jolt.
// At the end the signs say what the game says when it starts (LISTO, 100 %, "press any button"), the camera settles
// on INTRO.camera - the game's first shot - and the page fades this screen away over the game, already there.
//
// runLoaderScene(self): self is the worker's global scope (the page's own bundle runs again in a worker, see
// loader.js), or a stand-in on the page. Messages in: init { city, hud (canvases), w, h, rect, dpr, steps, debug },
// resize, progress { p, step }, ptr { kind, pts }, finish, stop. Out: ready, dbg, error, handover.

import { createEngine } from '../engine/index.js';
import { flattenPiece, M } from '../art/city/core.js';
import { makeLampPost, makeFoodStall, makeBin, makeGasBottles, makeMenuBoard, makeBollard, makeDebris, makeRubbishPile } from '../art/city/props.js';
import { makeCableSpan, makeGallery, makeMetalStair, makeLaundryLine } from '../art/city/attachments.js';
import { createSpriteData } from '../art/spritedata.js';
import { makeBuilding } from '../art/city/buildings.js';
import { makeRoom } from '../art/city/interiors.js';
import { makeStreetGround, makeGroundTile } from '../art/city/ground.js';
import { makeFgPillar } from '../art/city/foreground.js';
import { makeNewsBox, makeLitter } from '../world/clutter.js';
import { LAYER_Z, P } from '../world/layout.js';
import { createPlacer } from '../world/atlas.js';
import { stripGround, planGround, buildGroundStorey, slotRecord } from '../world/storefront.js';
import { placeStreetFloor } from '../world/streetfloor.js';
import { FRONT } from '../world/market.js';
import { INTRO, PROMPT, ledText, makeIntroSign, putIntroSign, putIntroStools } from './intro.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const backOut = (k) => { const c = 1.6; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
const DEG = Math.PI / 180;
/** the corner: what of the street is kept (world x) */
const NEAR_X0 = INTRO.camera.x - 360, NEAR_X1 = INTRO.camera.x + 360;
/** how much a light of each tag counts when a piece's lights are thinned out (market.js) */
const TAG_WEIGHT = { street: 4, shop: 3, sign: 1.2, festoon: 1, lamp: 0.8, vehicle: 0.6, window: 0.3, indicator: 0.2, warning: 0.2, fg: 0 };
function strongest(piece, n, ok = () => true) {
  const all = [];
  for (const node of flattenPiece(piece)) for (const l of node.piece.lights || []) if (ok(l)) all.push(l);
  const score = (l) => (TAG_WEIGHT[l.tag] === undefined ? 0.5 : TAG_WEIGHT[l.tag]) * (l.intensity || 1) * (l.radius || 80);
  const keep = new Set(all.sort((a, b) => score(b) - score(a)).slice(0, n));
  return (l) => keep.has(l);
}
const FACADE_FRONT = 4 - LAYER_Z.facade;
const gapFor = (b, dz0 = 0) => {
  let k = 1;
  while (k > 0 && Math.min(...flattenPiece(b, undefined, k).map((n) => n.dz)) + dz0 < FACADE_FRONT) k = Math.max(0, +(k - 0.05).toFixed(2));
  return k;
};
const FLAT = { lights: false };
/** the street's night (market.js), what the corner rises to */
const NIGHT = {
  amb: [0.026, 0.040, 0.070], ground: [0.030, 0.026, 0.040], top: [0.010, 0.010, 0.030], horizon: [0.10, 0.06, 0.11], glow: [0.30, 0.10, 0.20],
  fog: { density: 0.0009, heightFalloff: 0.0012, color: [0.040, 0.066, 0.100] }, rain: 0.32, wind: 0.10,
};
/** the lens and grade: from the dark start to the look the game has while the player sits (INTRO.look) */
const LOOK0 = { exposure: 0.78, bloom: 0.24, vignette: 0.78 };
const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** @param {Object} self  the worker's global scope, or a stand-in with onmessage / postMessage / requestAnimationFrame */
export function runLoaderScene(self) {
  const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
  const clock = () => performance.now() / 1000;

  let engine = null, scene = null, layers = {}, hc = null, hx = null, cssW = 1, cssH = 1, rect = null, dpr = 1, HS = 1, steps = {};
  let target = 0, shown = 0, step = 'boot', stepT = -9, nextStep = null;
  let mode = 'load', modeT = 0, sentHand = false, started = false, last = 0, debug = false, dbgT = 0;
  let pulse = 0, t0 = 0, stage = 0, boot = null, scenes = 0, sceneT = 0, settle = 0, flickT = 3, carT = 5;
  let cityCanvas = null, ground = [], plan = [];
  const ptr = { x: 0, y: 0, sx: 0, sy: 0, in: false };
  const info = { title: null, pct: null, kana: null, band: null, brand: null, text: {}, scroll: 0, scrollT: 0 };
  const dts = [], sparks = [], anim = [], live = [], cars = [];
  const layerOf = (name) => layers[name] || layers.facade;

  // ---------------------------------------------------------------------------------------------------------
  // The corner, built as the street builds it
  // ---------------------------------------------------------------------------------------------------------
  function buildScene(canvas) {
    if (!canvas.style) canvas.style = {};                 // an OffscreenCanvas: engine.resize sets its CSS size
    engine = createEngine(canvas);
    scene = engine.scene;
    const L = (name, z) => (layers[name] = scene.addLayer({ name, z, lit: true }));
    L('facade', LAYER_Z.facade); L('props', LAYER_Z.props); L('play', LAYER_Z.play); L('kerb', LAYER_Z.kerb);
    L('near', -44); L('fg1', LAYER_Z.fg1); L('fg2', LAYER_Z.fg2); L('wiresNear', 6);
    // dark at first: only the bar's window sign
    scene.ambient.sky = [0.002, 0.003, 0.006];
    scene.ambient.ground = [0.002, 0.002, 0.004];
    Object.assign(scene.sky, { top: [0.002, 0.002, 0.006], horizon: [0.004, 0.003, 0.008], glow: [0, 0, 0], stars: 0 });
    Object.assign(scene.fog, { density: 0, heightFalloff: NIGHT.fog.heightFalloff, color: NIGHT.fog.color.slice() });
    Object.assign(scene.rain, { intensity: 0, wind: NIGHT.wind });
    // the lens and grade the game has while the player sits (INTRO.look: the 'carga' camera preset)
    Object.assign(engine.post, INTRO.look, LOOK0);

    const A = createPlacer(), items = [];
    const pX = (name) => P(layerOf(name).z);
    // one arrival: every placement made inside add() belongs to it
    let cur = null;
    const arrival = (at, from, fn) => { cur = { at, from, handles: [], lights: [], fx: [] }; fn(); items.push(cur); cur = null; };
    const place = (layer, piece, x, y, o = {}) => {
      const h = A.place(typeof layer === 'string' ? layerOf(layer) : layer, piece, x, y, o);
      if (cur) { cur.handles.push(h); cur.lights.push(...h.lights); cur.fx.push(...h.fx); }
      return h;
    };
    const put = (name, piece, X, Y = 0, o = {}) => place(name, piece, X * pX(name), Y * pX(name), o);

    // ---- the house over the noodle bar and its left neighbour, with their ground storeys, as market.js builds FRONT
    //      b3 and b2 (b3's opening of shop5 at INTRO.shopX0; b2 one alley and its own width to the left)
    const pF = pX('facade'), recs = [];
    const fi = Math.max(0, FRONT.findIndex((f) => f.id === INTRO.front));
    const house = (fIdx) => {
      const d = FRONT[fIdx], before = FRONT.slice(0, fIdx).reduce((n, f) => n + f.slots.length, 0);
      const b = makeBuilding(d.seed, { style: d.style, w: d.w, floors: d.floors, roof: false, billboard: false, usedText: new Set() });
      const W = b.w, slots = d.slots.map((s2, k) => ({ ...s2, id: 'shop' + (before + k) }));
      const segs = planGround(W, slots);
      stripGround(b, segs.filter((g) => g.t === 'slot' && g.h > 92).map((g) => ({ x0: g.x, x1: g.x + g.w })));
      const gs = buildGroundStorey(d.seed + 1, W, segs, { R: M[d.pier], number: 3 + (before + slots.length) * 7 });
      return { d, b, W, gs };
    };
    const H3 = house(fi), q0 = H3.gs.slots.find((q) => q.id === INTRO.shop) || H3.gs.slots[0];
    H3.u = INTRO.shopX0 * pF - q0.open.x;
    const H2 = fi > 0 ? house(fi - 1) : null;
    if (H2) H2.u = H3.u - (H3.d.alley || 0) - H2.W;
    for (const [H, at] of [[H3, 0.02], [H2, 0.3]]) {
      if (!H) continue;
      const { d, b, gs, u } = H;
      recs.push(...gs.slots.map((q) => ({ q, d, rec: slotRecord(q, u, pF, d.id) })));
      arrival(at, 'top', () => {
        const gk = Math.min(gapFor(gs.pieces[0].piece), 1);
        const keepG = strongest(gs.pieces[0].piece, 1, (l) => l.tag === 'sign' || l.tag === 'lamp');
        for (const pc of gs.pieces) place('facade', pc.piece, u + pc.dx, pc.dy, { gap: gk, lights: pc.tags ? false : keepG, radiusGain: 1.4 });
      });
      arrival(at + 0.03, 'top', () => {
        const keep = strongest(b, 2, (l) => l.tag !== 'window' && l.tag !== 'indicator' && l.tag !== 'warning');
        place('facade', b, u, 0, { lights: keep, radiusGain: 1.5, gap: gapFor(b) });
      });
    }
    // the alley between them (market.js): wet setts, its two flank walls, laundry, a far glow; and a dark back where
    // the street has its second row of houses
    if (H2) {
      const ax0 = (H2.u + H2.W) / pF, ax1 = H3.u / pF, mid = (ax0 + ax1) / 2;
      const setts = makeGroundTile('setts', 6, { w: 64, d: 64 }), conc = makeGroundTile('concrete', 8, { w: 64, d: 64 });
      scene.addGround({ x0: ax0, x1: ax1, z0: LAYER_Z.facade, z1: 330, tex: setts.sprite, tileW: 64, tileD: 64, gloss: 0.9, puddles: 0.7, seed: 9 });
      scene.addWall({ x: ax0, z0: LAYER_Z.facade, z1: 280, y0: 0, y1: H2.b.h / pF, tex: conc.sprite, tileW: 64, tileH: 64, facing: 1, tint: [0.42, 0.42, 0.5] });
      scene.addWall({ x: ax1, z0: LAYER_Z.facade, z1: 280, y0: 0, y1: H3.b.h / pF, tex: conc.sprite, tileW: 64, tileH: 64, facing: -1, tint: [0.42, 0.42, 0.5] });
      const alleyL = layers.alley = scene.addLayer({ name: 'alley', z: 150, lit: true }), pA = P(150), wA = Math.round((ax1 - ax0) * pA);
      arrival(0.34, 'top', () => {
        place(alleyL, makeLaundryLine(3, { w: wA, drop: 6 }), ax0 * pA, 165 * pA, { lights: false });
        place(alleyL, makeLaundryLine(7, { w: wA, drop: 4, fill: 0.5 }), ax0 * pA, 245 * pA, { lights: false, dz: 60 });
      });
      scene.addLight({ x: mid, y: 40, z: 300, color: [1.0, 0.25, 0.75], intensity: 1.2, radius: 200, size: 10 });
      const back = layers.back = scene.addLayer({ name: 'back2', z: 330, lit: true }), pB = P(330), sd = createSpriteData(16, 16);
      for (let k = 0; k < 256; k++) { sd.albedo.set([16, 14, 22, 255], k * 4); sd.normal.set([128, 128, 255, 0], k * 4); }
      back.add(sd, { x: (ax0 - 60) * pB, y: 0, ax: 0, ay: 0, scale: Math.max(1, (ax1 - ax0 + 120) * pB / 16), caster: -1 });
    }
    // b3's gallery on posts at its first floor, its metal stair and the grill stall up there (market.js, i = 1)
    arrival(0.22, 'top', () => {
      const pP = pX('props'), GY = 104, f0 = H3.u / pF, f1 = (H3.u + H3.W) / pF, X0 = f0 + (f1 - f0) * 0.12, X1 = f0 + (f1 - f0) * 0.92;
      const gal = makeGallery(311, { w: (X1 - X0) * pP, h: GY * pP });
      put('props', gal, X0, 0, { lights: strongest(gal, 1), dz: -6 });
      put('props', makeMetalStair(321, { h: GY * pP, w: 70, side: 'left' }), X1, 0, { lights: false, dz: -6 });
      const st = makeFoodStall(331, { kind: 'grill', w: 96 });
      put('props', st, X0 + (X1 - X0) * 0.6, GY, { lights: strongest(st, 1), dz: -10 });
    });
    // the festoon strung low over the pavement (market.js wiresNear, i = 2)
    arrival(0.45, 'left', () => put('wiresNear', makeCableSpan(82, { w: 260, n: 2, drop: 26, festoon: 'warm' }), 880, 220, { lightGain: 1.6, radiusGain: 2.2 }));
    // ---- the street round it (market.js, the same seeds and places)
    arrival(0.1, 'top', () => { const r = put('kerb', makeLampPost(4, { style: 'cobra', side: 'right', banner: true }), 1000, 0, { caster: 0, lights: (l) => l.tag === 'street', lightGain: 2.2, radiusGain: 1.5 }); for (const l of r.lights) l.volumetric = 0.55; });
    arrival(0.14, 'right', () => putIntroStools(layerOf, place));
    arrival(0.19, 'left', () => {
      const piece = makeFoodStall(12, { kind: 'grill', w: 104 });
      let bulb = null;
      for (const n of flattenPiece(piece)) for (const l of n.piece.lights || []) if (l.tag === 'festoon' && (!bulb || Math.abs(n.x + l.dx) < Math.abs(bulb.x))) bulb = { l, x: n.x + l.dx };
      put('play', piece, 860, 0, { caster: 0, lights: (l) => bulb && l === bulb.l, lightGain: 2.2, radiusGain: 2.2 });
    });
    arrival(0.24, 'top', () => put('props', makeMenuBoard(4, { kind: 'totem' }), 1172, 0, FLAT));
    arrival(0.28, 'left', () => { put('props', makeBin(52, { kind: 'dumpster' }), 870, 0, FLAT); put('props', makeGasBottles(2, { n: 3 }), 927, 0, FLAT); });
    arrival(0.32, 'top', () => { put('props', makeLitter(203, { w: 420, bags: 1 }), 910, 0, FLAT); put('kerb', makeLitter(303, { w: 380 }), 960, -1, FLAT); });
    arrival(0.37, 'right', () => { put('kerb', makeNewsBox(11, { text: 'ザッシ' }), 1080, 0, FLAT); put('kerb', makeBin(55, { kind: 'litter' }), 1124, 0, FLAT); });
    arrival(0.42, 'top', () => { put('near', makeBollard(3, { kind: 'steel' }), 950, 0, FLAT); put('near', makeBollard(4, { kind: 'steel' }), 985, 0, FLAT); });
    arrival(0.47, 'right', () => { put('near', makeDebris(2, { w: 96 }), 1180, 0, FLAT); put('near', makeBin(73, { kind: 'wheelie' }), 1080, 0, FLAT); put('near', makeRubbishPile(83, { w: 44 }), 1114, 0, FLAT); });
    arrival(0.52, 'left', () => put('fg1', makeNewsBox(16), 1100, 0, { lights: false, scale: P(LAYER_Z.fg1) }));
    arrival(0.56, 'top', () => put('fg2', makeFgPillar(2, { kind: 'steel', layer: 'fg2', w: 30 }), 1190, 0, FLAT));
    // ---- the floor of the street (streetfloor.js): only what stands near the corner; it arrives near to far
    {
      const keepNear = (layer, x) => { const X = x / P(layer.z); return X > NEAR_X0 && X < NEAR_X1; };
      const sub = { place: (layer, piece, x, y, o) => (keepNear(layer, x) ? place(layer, piece, x, y, o) : { sprites: [], lights: [], fx: [], nodes: [] }) };
      const fl = { near: layers.near, fg1: layers.fg1, fg2: layers.fg2 };
      arrival(0.6, 'top', () => placeStreetFloor(scene, sub, fl));
      for (const L2 of scene.layers) if (!Object.values(layers).includes(L2)) layers[L2.name] = L2;
    }
    // ---- the rooms behind the glass, as the game builds them (src/game/rooms.js): cards on their own depths
    arrival(0.07, 'top', () => {
      for (const { q, d, rec } of recs) {
        const room = makeRoom(rec.kind, rec, d.seed + q.x), byZ = new Map();
        const layerAt = (zRel) => { const z = LAYER_Z.facade + zRel; if (!byZ.has(z)) byZ.set(z, scene.addLayer({ name: `room:${rec.id}:${zRel}`, z, lit: true })); return byZ.get(z); };
        for (const R of room.layers) {
          if (!R.piece) continue;
          const Lr = layerAt(R.zRel), p = P(Lr.z);
          if (R.piece.albedo) cur.handles.push({ sprites: [Lr.add(R.piece, { x: R.x * p, y: R.y * p, scale: p })], lights: [] });
          else place(Lr, R.piece, R.x * p, R.y * p, { scale: p, lights: false });
        }
        for (const l of room.lights) {
          const spec = { ...l, z: LAYER_Z.facade + (l.zRel || 0), size: l.size || 4 };
          delete spec.zRel;
          if (l.dir) { spec.dirX = l.dir[0]; spec.dirY = l.dir[1]; spec.dirZ = l.dir[2]; delete spec.dir; }
          cur.lights.push(scene.addLight(spec));
        }
      }
    });
    // ---- the ground: road, sidewalk, near pavement, kerb face (market.js)
    const st = makeStreetGround(5, { w: 512, crossing: false }), GX0 = NEAR_X0 - 400, GX1 = NEAR_X1 + 400;
    for (const g of [st.road, st.sidewalk]) {
      ground.push(scene.addGround({ x0: GX0, x1: GX1, z0: g.info.z0, z1: g.info.z1, y: g.info.y, tex: g.sprite, tileW: g.info.tileW, tileD: g.info.tileD, gloss: 1.0, puddles: g === st.road ? 0.85 : 0.6, seed: 3, tint: g === st.road ? [1.15, 1.12, 1.2] : [1, 1, 1] }));
    }
    const slabs = makeGroundTile('slabs', 12, { w: 128, d: 128 });
    ground.push(scene.addGround({ x0: GX0, x1: GX1, z0: -360, z1: st.road.info.z0, y: 0, tex: slabs.sprite, tileW: 96, tileD: 96, gloss: 0.8, puddles: 0.5, seed: 5, tint: [0.5, 0.5, 0.58] }));
    const pK = pX('kerb');
    for (let X = Math.floor(GX0 / 512) * 512; X < GX1; X += 512) A.place(layers.kerb, st.kerb, X * pK, -6 * pK, { scale: pK, lights: false });
    // light bounced off the wet asphalt (market.js), and the cars that pass
    scene.addLight({ x: 1250, y: 30, z: -70, color: [1.0, 0.72, 0.45], intensity: 1.0, radius: 360, size: 40, castShadow: false });
    for (let k = 0; k < 2; k++) {
      const head = scene.addLight({ x: -9000, y: 12, z: -64 + k * 18, color: [1, 0.9, 0.75], intensity: 0, radius: 300, size: 18, castShadow: false });
      const tail = scene.addLight({ x: -9000, y: 10, z: -64 + k * 18, color: [1, 0.08, 0.05], intensity: 0, radius: 120, size: 10, castShadow: false });
      cars.push({ head, tail, t0: -99, dir: 1, dur: 2.6 });
    }
    // ---- everything into the atlases, then hidden until its time; the kit's window interior goes (rooms.js)
    A.commit();
    const F = layers.facade;
    for (const { rec } of recs) for (const s of F.sprites) {
      if (s._dead || s.cutaway || s.door || s.room || s.dz <= 12) continue;
      if (Math.abs(s.x / pF - rec.x0) > 3 || Math.abs(s.y / pF) > 2) continue;
      F.remove(s);
    }
    plan = items.map((it) => ({ ...it, sprites: it.handles.flatMap((h) => h.sprites || []).filter((s) => !s._dead), placed: false }));
    for (const it of plan) {
      for (const s of it.sprites) { s.baseX = s.x; s.baseY = s.y; s.baseE = s.emissive === undefined ? 1 : s.emissive; s.alpha = 0; s.emissive = 0; s.visible = false; }
      for (const l of it.lights) { l.base = l.intensity; l.intensity = 0; }
    }
    // the signs that carry the load
    infoSigns(0);
    Object.assign(engine.camera, INTRO.camera, { zoom: 1.0 });
  }

  /** an in-scene text sign, put up again when its text changes (the old one taken down) */
  function swap(key, piece) {
    const old = info[key];
    if (old) for (const s of old.sprites) s.layer.remove(s);
    const r = info[key] = putIntroSign(layerOf, key, piece);
    for (const s of r.sprites) { s.baseE = s.emissive === undefined ? 1 : s.emissive; s.emissive = old ? s.baseE : 0; }
  }
  function infoSigns(t) {
    const end = mode !== 'load';
    const pct = end ? 100 : Math.min(99, Math.floor(shown * 100 + 1e-6));
    const lbl = end ? ['', PROMPT.es, PROMPT.kana] : (steps[step] || [String(step), '', '']);
    const set = (key, text, make) => { if (info.text[key] !== text) { info.text[key] = text; swap(key, make(text)); } };
    if (end) set('title', 'LISTO', () => makeIntroSign('title', 'LISTO', { sub: 'カンリョウ', color: 'cyan', color2: 'magenta' }));
    else set('title', 'CARGANDO', () => makeIntroSign('title', 'CARGANDO', { sub: 'ヨミコミ' }));
    set('pct', pct + '%', (s) => makeIntroSign('pct', s));
    set('kana', lbl[2] || lbl[0], (s) => makeIntroSign('kana', s));
    set('brand', 'AZAHAR', () => makeIntroSign('brand'));
    // the translation (the call to play, at the end) scrolls along its LED band, 12 times a second
    const band = ledText(lbl[1]) + '   ·   ';
    if (info.text.bandText !== band) { info.text.bandText = band; info.scroll = 0; }
    if (t - info.scrollT > 1 / 12 || !info.band) {
      info.scrollT = t;
      info.scroll = (info.scroll + 2) % (band.length * 6);
      set('band', band + info.scroll, () => makeIntroSign('band', band + band, { scroll: info.scroll }));
    }
  }

  // what is due arrives: slab after slab, from above or from its side; its neon and bulbs come on with a stutter
  function assemble(t) {
    for (const it of plan) {
      if (it.placed || shown < it.at) continue;
      it.placed = true;
      const pz = it.sprites.length ? P(it.sprites[0].layer.z) : 1;
      it.dx = it.from === 'left' ? -260 * pz : it.from === 'right' ? 260 * pz : 0;
      it.dy = it.from === 'top' ? 190 * pz : 40 * pz;
      it.sprites.forEach((s, k) => { s.delay = Math.min(0.9, k * (it.sprites.length > 30 ? 0.02 : 0.08)); s.visible = true; });
      if (it.fx) for (const f of it.fx) if (f.kind === 'steam' || f.kind === 'smoke') {
        scene.addEmitter({ x: f.x, y: f.y, z: f.z, rate: 9, life: [2.4, 4.2], vel: [2, 12], spread: 0.35, drag: 0.35, size: [5, 20],
          color: [0.85, 0.88, 0.92], alpha: [0.5, 0], blend: 'alpha', shape: 'soft', lit: true, turbulence: 5, area: [8, 2], max: 160 });
      }
      anim.push({ t0: t, it });
      live.push(it);
    }
    for (let i = anim.length - 1; i >= 0; i--) {
      const a = anim[i], it = a.it;
      let all = 1;
      for (const s of it.sprites) {
        const k = clamp((t - a.t0 - s.delay) / 1.15, 0, 1), e = backOut(k);
        s.x = s.baseX + (1 - e) * it.dx; s.y = s.baseY + (1 - e) * it.dy; s.alpha = Math.min(1, k * 2.2);
        const g = clamp((t - a.t0 - s.delay - 1.0) / 0.7, 0, 1);
        s.emissive = s.baseE * (g <= 0 ? 0 : g < 1 ? (Math.sin(g * 47 + s.delay * 9) > -0.1 ? 1 : 0.1) : 1);
        all = Math.min(all, g);
      }
      const lastD = it.sprites.length ? it.sprites[it.sprites.length - 1].delay : 0, g = clamp((t - a.t0 - lastD - 1.0) / 0.7, 0, 1);
      for (const l of it.lights) l.intensity = l.base * (g <= 0 ? 0 : g < 1 ? (Math.sin(g * 41 + a.t0) > -0.1 ? 1 : 0.12) : 1);
      if (all >= 1 && g >= 1) { anim.splice(i, 1); it.settled = true; }
    }
  }
  // at the end everything stands where the street has it, lit (nothing still on its way)
  function settleAll() {
    for (const it of plan) {
      for (const s of it.sprites) { s.visible = true; s.x = s.baseX; s.y = s.baseY; s.alpha = 1; s.emissive = s.baseE; }
      for (const l of it.lights) l.intensity = l.base;
      it.placed = it.settled = true;
    }
    anim.length = 0;
  }

  function drawScene(t, dt) {
    const q = shown, end = mode !== 'load';
    // the bar's window sign comes on in the first seconds: buzzing, then steady (and jolted by a click)
    const age = t - t0, buzz = age < 1.6 ? (Math.sin(age * 37) * Math.sin(age * 11.3) > 0.1 ? 1 : 0.08) * ss(0.2, 0.8, age) : 1;
    const flick = (Math.random() < 0.02 && !end ? 0.55 : 1) * buzz * (1 + pulse * 0.8);
    for (const key of ['title', 'pct', 'kana', 'band', 'brand']) if (info[key]) for (const s of info[key].sprites) s.emissive = s.baseE * flick;
    // now and then a sign of the corner stutters (a tired tube)
    if (!end && (flickT -= dt) <= 0) {
      const ready = live.filter((r) => r.settled && r.sprites.length && r.lights.length);
      if (ready.length) ready[(Math.random() * ready.length) | 0].stutter = t;
      flickT = 1.5 + Math.random() * 3;
    }
    for (const r of live) {
      if (!r.settled || r.stutter === undefined) continue;
      const u = (t - r.stutter) / 0.45, k = u >= 1 ? 1 : (Math.sin(u * 70) > 0.2 ? 1 : 0.15);
      for (const s of r.sprites) s.emissive = s.baseE * k;
      for (const l of r.lights) l.intensity = l.base * k;
      if (u >= 1) r.stutter = undefined;
    }
    // a car goes by: its headlights sweep the wet street and the fronts
    if (q > 0.2 && !end && (carT -= dt) <= 0) {
      const c = cars.find((c2) => t - c2.t0 > c2.dur);
      if (c) { c.t0 = t; c.dir = Math.random() < 0.5 ? 1 : -1; c.dur = 2.2 + Math.random() * 1.4; }
      carT = 3 + Math.random() * 4;
    }
    for (const c of cars) {
      const u = (t - c.t0) / c.dur, on = u >= 0 && u <= 1 ? Math.min(1, 6 * Math.min(u, 1 - u)) * ss(0.2, 0.5, q) : 0;
      const x = INTRO.camera.x + c.dir * (-900 + 1800 * clamp(u, 0, 1));
      c.head.x = x + c.dir * 30; c.tail.x = x - c.dir * 30;
      c.head.intensity = 2.6 * on; c.tail.intensity = 1.2 * on;
    }
    infoSigns(t);
    // the night rises to the street's own as the corner fills; at the end it is the street's
    const n = end ? 1 : ss(0.15, 0.95, q);
    scene.ambient.sky = mix3([0.002, 0.003, 0.006], NIGHT.amb, n);
    scene.ambient.ground = mix3([0.002, 0.002, 0.004], NIGHT.ground, n);
    Object.assign(scene.sky, { top: mix3([0.002, 0.002, 0.006], NIGHT.top, n), horizon: mix3([0.004, 0.003, 0.008], NIGHT.horizon, n), glow: mix3([0, 0, 0], NIGHT.glow, n) });
    scene.fog.density = NIGHT.fog.density * ss(0.3, 0.9, end ? 1 : q);
    scene.rain.intensity = NIGHT.rain * ss(0.06, 0.3, end ? 1 : q);
    for (const g of ground) { g.puddles = (g.basePuddles ?? (g.basePuddles = g.puddles)) * (0.5 + 0.5 * ss(0.1, 0.6, end ? 1 : q)); }
    const P2 = engine.post;
    const Lk = INTRO.look;
    P2.bloom = LOOK0.bloom + (Lk.bloom - LOOK0.bloom) * n + pulse * 0.4 * (end ? 0 : 1);
    P2.exposure = LOOK0.exposure + (Lk.exposure - LOOK0.exposure) * n;
    P2.vignette = LOOK0.vignette + (Lk.vignette - LOOK0.vignette) * n;
    // the camera: comes slowly towards the bar, the mouse moves it a little (the layers part); at the end it settles
    // exactly on the game's first shot
    const C = INTRO.camera, cam = engine.camera, free = 1 - settle;
    const z = 1.0 + (C.zoom - 1.0) * (end ? 1 : ss(0, 1, q));
    Object.assign(cam, C);
    cam.zoom = z + 0.03 * Math.sin(t * 0.6) * free;
    cam.x = C.x + (ptr.sx * 60 / z + Math.sin(t * 0.21) * 4) * free;
    cam.y = C.y + (-ptr.sy * 26 / z + Math.sin(t * 0.33) * 1.5) * free;
    cam.pitch = C.pitch + (-ptr.sy * 2 * DEG) * free;
    cam.roll = C.roll + (Math.sin(t * 0.17) * 0.6 - ptr.sx * 0.8) * DEG * free;
    engine.render(t, dt);
  }

  // ---------------------------------------------------------------------------------------------------------
  // On top: only the thread of the load (the texts are signs of the street), and a stand-in of the bar's sign while
  // the scene's first frame compiles
  // ---------------------------------------------------------------------------------------------------------
  function drawHud(t) {
    hx.setTransform(HS, 0, 0, HS, 0, 0);
    hx.clearRect(0, 0, cssW, cssH);
    const R = rect || { x: 0, y: 0, w: cssW, h: cssH };
    const first = scenes < 3 ? 1 : clamp(1 - (t - sceneT) / 0.6, 0, 1);
    if (!engine || scenes < 3) { hx.fillStyle = '#000'; hx.fillRect(R.x, R.y, R.w, R.h); }
    if (first > 0) standIn(first, R);
    const m = Math.max(18, Math.round(cssW * 0.03)), q = shown;
    const by = cssH - 8, bw = cssW - m * 2, fill = bw * q, fade = mode === 'load' ? 1 : clamp(1 - modeT / 0.5, 0, 1);
    hx.globalAlpha = fade;
    hx.fillStyle = 'rgba(255,255,255,0.12)'; hx.fillRect(m, by, bw, 2);
    const gr = hx.createLinearGradient(m, 0, m + bw, 0);
    gr.addColorStop(0, '#ff2bd6'); gr.addColorStop(0.55, '#a05bff'); gr.addColorStop(1, '#22e8ff');
    hx.globalAlpha = 0.8 * fade; hx.fillStyle = gr; hx.fillRect(m, by, fill, 2);
    hx.globalCompositeOperation = 'lighter';
    hx.globalAlpha = 0.2 * fade; hx.fillRect(m, by - 2, fill, 6);
    const hg = hx.createRadialGradient(m + fill, by + 1, 0, m + fill, by + 1, 12);
    hg.addColorStop(0, 'rgba(255,220,255,0.8)'); hg.addColorStop(1, 'rgba(255,60,200,0)');
    hx.globalAlpha = (0.7 + 0.2 * Math.sin(t * 30)) * fade; hx.fillStyle = hg; hx.fillRect(m + fill - 12, by - 11, 24, 24);
    if (mode === 'load' && q > 0.003 && Math.random() < 0.35) sparks.push({ x: m + fill, y: by, vx: (Math.random() - 0.3) * 160, vy: -Math.random() * 150 - 30, l: 0, max: 0.3 + Math.random() * 0.5 });
    for (const s of sparks) { hx.globalAlpha = (1 - s.l / s.max) * fade; hx.fillStyle = s.l < 0.12 ? '#ffffff' : '#ffb0f0'; hx.fillRect(s.x, s.y, 2, 2); }
    hx.globalCompositeOperation = 'source-over'; hx.globalAlpha = 1;
  }
  function standIn(a, R) {
    // where the bar's window sign is in the first shot (zoom 1: a world px is ~ the frame's height / 290)
    const k = R.h / 290, sx = R.x + R.w / 2 + (1001 - INTRO.camera.x) * k, sy = R.y + R.h / 2 - (64 - INTRO.camera.y) * k;
    const w = Math.round(61 * k), h = Math.round(40 * k), x = Math.round(sx - w / 2), y = Math.round(sy - h / 2);
    hx.globalAlpha = a;
    hx.fillStyle = '#07040c'; hx.fillRect(x, y, w, h);
    hx.shadowBlur = 10; hx.shadowColor = '#22e8ff'; hx.strokeStyle = '#7ff4ff'; hx.lineWidth = 2; hx.strokeRect(x + 2, y + 2, w - 4, h - 4);
    hx.shadowColor = '#ff2bd6'; hx.fillStyle = '#ffd6f6'; hx.textAlign = 'center'; hx.textBaseline = 'middle';
    hx.font = `bold ${Math.max(8, Math.round(w * 0.15))}px "Arial Narrow","Segoe UI",Arial,sans-serif`; hx.fillText('CARGANDO', x + w / 2, y + h * 0.4);
    hx.shadowColor = '#22e8ff'; hx.fillStyle = '#c8fbff';
    hx.font = `bold ${Math.max(8, Math.round(w * 0.13))}px "Yu Gothic UI","Meiryo","MS Gothic",sans-serif`; hx.fillText('ヨミコミ', x + w / 2, y + h * 0.72);
    hx.shadowBlur = 0; hx.textAlign = 'left'; hx.textBaseline = 'alphabetic'; hx.globalAlpha = 1;
  }

  function frame() {
    if (mode === 'gone') return;
    const t = clock(), dt = Math.min(0.05, Math.max(0.001, t - last));
    if (dts.length > 120) dts.shift();
    dts.push(t - last);
    last = t;
    try {
      if (mode !== 'load') modeT += dt;
      // the end: the signs say what the game says when it starts, the camera settles on its first shot, and the
      // page takes over (it fades this screen away over the game)
      settle += ((mode === 'load' ? 0 : 1) - settle) * (1 - Math.exp(-dt * 6));
      if (mode !== 'load' && modeT > 0.7 && !sentHand) { settle = 1; sentHand = true; self.postMessage({ type: 'handover' }); }
      if (nextStep && nextStep !== step && t - stepT > 1.2) { step = nextStep; stepT = t; }
      const creep = mode === 'load' && target < 1 ? Math.min(0.012, (t - stepT) * 0.0025) : 0;
      shown += (Math.min(1, mode === 'load' ? target + creep : 1) - shown) * (1 - Math.exp(-dt * (mode === 'load' ? 3 : 10)));
      ptr.sx += ((ptr.in ? ptr.x : Math.sin(t * 0.23) * 0.3) - ptr.sx) * (1 - Math.exp(-dt * 3));
      ptr.sy += ((ptr.in ? ptr.y : Math.sin(t * 0.17) * 0.2) - ptr.sy) * (1 - Math.exp(-dt * 3));
      pulse *= Math.exp(-dt * 3);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.l += dt; s.vy += 420 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.l > s.max) sparks.splice(i, 1);
      }
      // the stand-in first; the engine and the whole corner (made at once, while it is still dark) on the next frame
      if (stage === 1) {
        const b0 = performance.now();
        buildScene(cityCanvas); resizeCity();
        boot = { build: Math.round(performance.now() - b0) };
        stage = 2; t0 = clock();
      } else if (stage === 0 && started) stage = 1;
      if (stage === 2) {
        if (mode === 'load') assemble(t);
        drawScene(t, dt);
        if (++scenes === 3) sceneT = clock();
      }
      drawHud(t);
      if (debug && t - dbgT > 0.1) {
        dbgT = t;
        const slow = dts.filter((d) => d > 0.025).length, mean = dts.reduce((a, b) => a + b, 0) / dts.length;
        self.postMessage({ type: 'dbg', shown, target, step: nextStep || step, mode, fps: Math.round(1 / mean), slow,
          max: Math.round(Math.max(...dts) * 1000), last: Math.round(dts[dts.length - 1] * 1000), pieces: plan.filter((it) => it.placed).length, boot,
          camera: engine ? { ...engine.camera } : null });
      }
      if (!started) { started = true; self.postMessage({ type: 'ready' }); }
    } catch (e) {
      // before its first frame the page draws it instead; after, the screen goes (never a frozen screen)
      self.postMessage({ type: 'error', msg: String(e && e.stack || e), early: !started });
      mode = 'gone';
      return;
    }
    raf(frame);
  }

  function resizeCity() { if (engine) engine.resize((rect || { w: cssW }).w, (rect || { h: cssH }).h, Math.min(dpr, 1.5)); }
  function resize(m) {
    cssW = m.w; cssH = m.h; dpr = m.dpr || 1; rect = m.rect || null;
    HS = Math.min(dpr, 2);
    hc.width = Math.round(cssW * HS); hc.height = Math.round(cssH * HS);
    resizeCity();
  }
  function onPtr(m) {
    const [x, y] = m.pts[m.pts.length - 1];
    if (m.kind === 'leave') { ptr.in = false; return; }
    ptr.x = clamp(x / cssW * 2 - 1, -1, 1); ptr.y = clamp(y / cssH * 2 - 1, -1, 1); ptr.in = true;
    if (m.kind === 'down' && mode === 'load') pulse = 1;
  }

  self.onmessage = (e) => {
    const m = e.data;
    try {
      if (m.type === 'init') {
        cityCanvas = m.city; hc = m.hud; hx = hc.getContext('2d'); steps = m.steps || {}; debug = !!m.debug;
        resize(m); last = clock(); stepT = last; raf(frame);
      } else if (m.type === 'resize' && hx) resize(m);
      else if (m.type === 'progress') { target = Math.max(target, m.p); if (m.step) nextStep = m.step; }
      else if (m.type === 'ptr') onPtr(m);
      else if (m.type === 'stop') mode = 'gone';
      else if (m.type === 'finish' && mode === 'load') { target = 1; mode = 'complete'; modeT = 0; if (engine) settleAll(); }
    } catch (err) {
      self.postMessage({ type: 'error', msg: String(err && err.stack || err), early: !started });
      mode = 'gone';
    }
  };
}
