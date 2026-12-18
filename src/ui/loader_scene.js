// AZAHAR ui - what the LOADING SCREEN draws (src/ui/loader.js runs it): our own street, built with the engine and the
// city kit while the real one loads. Dark at first: a noodle bar whose neon sign reads CARGANDO / ヨミコミ flickers
// on; the camera comes slowly towards it and the street corner gets put together round it as the load goes on: piece
// after piece arrives (falling from above or sliding in from a side, slab after slab) and its neon and bulbs come on
// with a stutter. Every text is a small sign of the street: AZAHAR in neon on the house, the percentage on an LED
// board, the step in katakana on a lightbox and its translation scrolling on a long LED band. The lights live: signs
// stutter now and then, cars pass on the road and sweep the wet street and the facades with their headlights; rain,
// haze and glow rise with the load. The mouse moves the camera a little (the layers part: parallax), a click gives
// the neon a jolt. A thin neon thread along the bottom is the only thing on top. At the end the sign switches to
// LISTO, the camera rushes in, a BLACKOUT (the neon stutters and dies), then a pair of neon shutters open from the
// middle onto the game.
//
// runLoaderScene(self): self is the worker's global scope (the page's own bundle runs again in a worker, see
// loader.js), or a stand-in on the page. Messages in: init { city, hud (canvases), w, h, dpr, steps, debug, reveal },
// resize, progress { p, step }, ptr { kind, pts }, finish, reveal, stop. Out: ready, dbg, error, dark, revealed.

import { createEngine } from '../engine/index.js';
import { placePiece } from '../art/city/core.js';
import { makeNeonSign, makeBladeSign, makeOpenNeon, makeAdPanel, makeLedTicker, makeLightbox, makeSmallSign } from '../art/city/signs.js';
import { makeLampPost, makeFoodStall, makeVendingMachine, makeCrates, makeBin, makeStreetTree, makeStoolSet, makeMenuBoard, makeBollard,
  makePottedPlant } from '../art/city/props.js';
import { makeBicycle } from '../art/city/vehicles.js';
import { makeNewsBox } from '../world/clutter.js';
import { makeBuilding } from '../art/city/buildings.js';
import { makeShop } from '../art/city/shops.js';
import { makeACUnit, makeCableSpan } from '../art/city/attachments.js';
import { makeGroundTile } from '../art/city/ground.js';
import { LAYER_Z, P } from '../world/layout.js';
import { stripGround } from '../world/storefront.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const backOut = (k) => { const c = 1.6; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };

/**
 * The street corner, in the order it gets put together: at = the share of the load where it comes, then where (world
 * X, Y on a layer), how (placePiece options) and from where (top: falls; left / right: slides in). Every maker runs
 * once, at the start (while it is still dark).
 */
const LAMP = { caster: 0, lights: (l) => l.tag === 'street', lightGain: 1.4, radiusGain: 1.3 };
const FLAT = { lights: false };
const PLAN = [
  // the house over the noodle bar, its own ground storey taken out (the bar is there)
  { at: 0.04, layer: 'facade', X: -125, Y: 0, make: () => stripGround(makeBuilding(502, { style: 'tenement', w: 250, floors: 4, roof: false, billboard: false })), o: { dz: 2 } },
  { at: 0.08, layer: 'kerb', X: -175, Y: 0, make: () => makeLampPost(3, { style: 'cobra', side: 'right' }), o: LAMP },
  { at: 0.11, layer: 'kerb', X: -96, Y: 0, make: () => makeBollard(2, { kind: 'steel' }), o: FLAT },
  { at: 0.14, layer: 'play', X: 168, Y: 0, make: () => makeFoodStall(11, { kind: 'noodles' }), o: { caster: 0, lightGain: 1.5, radiusGain: 1.6 }, steam: true, from: 'right' },
  { at: 0.18, layer: 'overhang', X: 96, Y: 152, make: () => makeACUnit(911, { size: 'small' }), o: FLAT, from: 'right' },
  { at: 0.21, layer: 'overhang', X: -150, Y: 136, make: () => makeBladeSign(7), from: 'left' },
  { at: 0.25, layer: 'props', X: -150, Y: 0, make: () => makeVendingMachine(4, { kind: 'drinks' }) },
  { at: 0.29, layer: 'overhang', X: -270, Y: 170, make: () => makeCableSpan(60, { w: 540, n: 2, drop: 24, festoon: 'warm' }), o: { lightGain: 1.1, radiusGain: 1.8 }, from: 'left' },
  { at: 0.33, layer: 'facade', X: 125, Y: 0, make: () => makeBuilding(418, { style: 'tile', w: 230, floors: 5, roof: false, billboard: false }) },
  { at: 0.37, layer: 'overhang', X: 150, Y: 196, make: () => makeOpenNeon(3), from: 'right' },
  { at: 0.4, layer: 'props', X: 112, Y: 0, make: () => makeCrates(2), o: FLAT },
  { at: 0.43, layer: 'play', X: 236, Y: 0, make: () => makeStoolSet(3, { n: 3, table: true }), o: FLAT, from: 'right' },
  { at: 0.46, layer: 'facade', X: -355, Y: 0, make: () => makeBuilding(553, { style: 'plaster', w: 230, floors: 6, roof: false, billboard: false }) },
  { at: 0.5, layer: 'props', X: -78, Y: 0, make: () => makeMenuBoard(4, { kind: 'totem' }) },
  { at: 0.53, layer: 'props', X: -112, Y: 0, make: () => makePottedPlant(41, { kind: 'palm' }), o: FLAT },
  { at: 0.56, layer: 'kerb', X: 290, Y: 0, make: () => makeStreetTree(56, { kind: 'orange', layers: 10, bulbs: true }), o: { caster: 0, lightGain: 1, radiusGain: 1.4 } },
  { at: 0.6, layer: 'facade', X: 150, Y: 240, make: () => makeAdPanel(3, { brand: 'iris', w: 120, h: 70 }), o: FLAT },
  { at: 0.63, layer: 'kerb', X: -250, Y: 0, make: () => makeBin(52, { kind: 'wheelie' }), o: FLAT, from: 'left' },
  { at: 0.66, layer: 'overhang', X: -210, Y: 226, make: () => makeCableSpan(61, { w: 430, n: 2, drop: 18, festoon: 'mixed' }), o: { lightGain: 1, radiusGain: 1.6 }, from: 'right' },
  { at: 0.7, layer: 'overhang', X: 62, Y: 58, make: () => makeSmallSign(5, { kind: 'abierto', color: 'green' }) },
  { at: 0.74, layer: 'kerb', X: 118, Y: 0, make: () => makeBicycle(5, { load: 'basket', side: 'left' }), o: FLAT, from: 'left' },
  { at: 0.78, layer: 'kerb', X: -40, Y: 0, make: () => makeNewsBox(8), o: FLAT },
  { at: 0.82, layer: 'overhang', X: -232, Y: 116, make: () => makeLightbox(41, { text: 'ラーメン', glow: 'warm', icon: null, tired: false }), from: 'left' },
  { at: 0.87, layer: 'fg1', X: 70, Y: 0, make: () => makeLampPost(61, { style: 'cobra', side: 'left' }), o: { ...LAMP, lightGain: 1.1 } },
];
/** in-scene texts: where the signs that carry the load hang (layer, world X, Y) */
const INFO = { pct: ['overhang', 80, 110], kana: ['overhang', -80, 112], es: ['facade', 0, 146], brand: ['overhang', -150, 150] };
/** plain capitals for the LED boards (no accents, no inverted marks) */
const ledText = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[¡¿!?]/g, '').toUpperCase();

/** @param {Object} self  the worker's global scope, or a stand-in with onmessage / postMessage / requestAnimationFrame */
export function runLoaderScene(self) {
  const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
  const clock = () => performance.now() / 1000;

  let engine = null, scene = null, layers = {}, hc = null, hx = null, cssW = 1, cssH = 1, dpr = 1, HS = 1, steps = {};
  let target = 0, shown = 0, step = 'boot', stepT = -9, nextStep = null;
  let mode = 'load', modeT = 0, sentDark = false, sentReveal = false, started = false, last = 0, debug = false, dbgT = 0, reveal = 1.1;
  let pulse = 0, rush = 0, t0 = 0, stage = 0, boot = null, scenes = 0, sceneT = 0;
  let sign = null, done = null, shop = null, ground = null, flickT = 3, carT = 5;
  const info = { pct: null, kana: null, es: null, brand: null, text: {}, scroll: 0, scrollT: 0 }, live = [], cars = [];
  const ptr = { x: 0, y: 0, sx: 0, sy: 0, in: false };
  const dts = [], sparks = [], anim = [], built = new Array(PLAN.length).fill(null), placed = new Array(PLAN.length).fill(false);

  // ---------------------------------------------------------------------------------------------------------
  // The scene
  // ---------------------------------------------------------------------------------------------------------
  function buildScene(canvas) {
    if (!canvas.style) canvas.style = {};                 // an OffscreenCanvas: engine.resize sets its CSS size
    engine = createEngine(canvas);
    scene = engine.scene;
    for (const name of ['back', 'facade', 'overhang', 'props', 'play', 'kerb', 'fg1']) layers[name] = scene.addLayer({ name, z: LAYER_Z[name], lit: true });
    // the night of the street (market.js), darker: the sign alone in the dark at first
    scene.ambient.sky = [0.002, 0.003, 0.006];
    scene.ambient.ground = [0.002, 0.002, 0.004];
    Object.assign(scene.sky, { top: [0.002, 0.002, 0.006], horizon: [0.004, 0.003, 0.008], glow: [0, 0, 0], stars: 0 });
    Object.assign(scene.fog, { density: 0, heightFalloff: 0.0012, color: [0.02, 0.025, 0.045] });
    Object.assign(scene.rain, { intensity: 0, wind: 0.1 });
    Object.assign(engine.post, { exposure: 0.85, bloom: 0.3, focusNear: -30, focusFar: 90, dofFar: 5, vignette: 0.7 });
    // the hero: CARGANDO in neon, hanging in front of the house; LISTO waits behind it for the end
    // a noodle bar: its window and the lit room behind the glass; its sign over the door is the one that loads
    shop = put('facade', makeShop(7, { type: 'noodle', w: 250, h: 92, sign: false, awning: false }), -125, 0, { dz: -1, lightGain: 1.3, radiusGain: 1.4 });
    for (const l of shop.lights) { l.base = l.intensity; l.intensity = 0; }
    const so = { color: 'magenta', color2: 'cyan', border: true, broken: false, icon: null, font: 'tall' };
    sign = put('overhang', makeNeonSign(5, { ...so, text: 'CARGANDO', sub: 'ヨミコミ' }), 0, 100, { lightGain: 1.8, radiusGain: 1.5, castShadow: false });
    done = put('overhang', makeNeonSign(6, { ...so, text: 'LISTO', sub: 'カンリョウ', color: 'cyan', color2: 'magenta' }), 0, 100, { lightGain: 2, radiusGain: 1.5, castShadow: false });
    for (const s of done.sprites) s.visible = false;
    for (const l of done.lights) { l.base = l.intensity; l.intensity = 0; }
    for (const l of sign.lights) { l.base = l.intensity; l.intensity = 0; }
    for (const s of sign.sprites) { s.baseE = s.emissive; s.emissive = 0; }
    // the signs that carry the load (from the start, they come on with the bar's sign)
    swap('brand', makeNeonSign(9, { text: 'AZAHAR', font: 'bold', color: 'cyan', color2: 'magenta', border: false, icon: null, broken: false }));
    // the cars that pass on the road: a pair of headlights and a pair of tail lights each
    for (let k = 0; k < 2; k++) {
      const head = scene.addLight({ x: -2000, y: 12, z: -64 + k * 18, color: [1, 0.9, 0.75], intensity: 0, radius: 300, size: 18, castShadow: false });
      const tail = scene.addLight({ x: -2000, y: 10, z: -64 + k * 18, color: [1, 0.08, 0.05], intensity: 0, radius: 120, size: 10, castShadow: false });
      cars.push({ head, tail, t0: -99, dir: 1, dur: 2.6 });
    }
    // the wet street (lit only by what stands on it)
    const slabs = makeGroundTile('slabs', 12, { w: 128, d: 128 });
    ground = scene.addGround({ x0: -900, x1: 900, z0: -300, z1: 60, y: 0, tex: slabs.sprite, tileW: 96, tileD: 96, gloss: 0.9, puddles: 0.6, seed: 5, tint: [0.5, 0.5, 0.58] });
    Object.assign(engine.camera, { x: 0, y: 66, zoom: 1.25, shiftY: 0, pitch: 3 * Math.PI / 180, roll: 0, fisheye: 0.08 });
  }
  /** an in-scene text sign, put up again when its text changes (the old one taken down) */
  function swap(key, piece) {
    const old = info[key], [layer, X, Y] = INFO[key];
    if (old) for (const s of old.sprites) s.layer.remove(s);
    const r = info[key] = put(layer, piece, X, Y, { lights: false, dz: layer === 'facade' ? -4 : -2 });
    for (const s of r.sprites) { s.baseE = s.emissive === undefined ? 1 : s.emissive; s.emissive = old ? s.baseE : 0; }
  }
  function infoSigns(t) {
    const pct = mode === 'load' ? Math.min(99, Math.floor(shown * 100 + 1e-6)) : 100;
    const lbl = mode === 'load' ? (steps[step] || [String(step), '', '']) : (steps.done || ['完了', 'listo', 'カンリョウ']);
    const set = (key, text, make) => { if (info.text[key] !== text) { info.text[key] = text; swap(key, make(text)); } };
    set('pct', pct + '%', (s2) => makeLedTicker(11, { text: s2, color: 'amber', w: 64 }));
    set('kana', lbl[2] || lbl[0], (s2) => makeLightbox(21, { text: s2, glow: 'cyan', icon: null, tired: false, off: false }));
    // the translation scrolls along its LED band, 12 times a second
    const band = ledText(lbl[1]) + '   ·   ';
    if (info.text.band !== band) { info.text.band = band; info.scroll = 0; }
    if (t - info.scrollT > 1 / 12) {
      info.scrollT = t;
      info.scroll = (info.scroll + 2) % (band.length * 6);
      set('es', band + band + '|' + info.scroll, () => makeLedTicker(31, { text: band + band, color: 'cyan', w: 150, scroll: info.scroll }));
    }
  }
  /** a piece at world X, Y of a layer (as market.js places them) */
  function put(name, piece, X, Y, o = {}) {
    const L = layers[name], p = P(L.z);
    return placePiece(L, piece, X * p, Y * p, { scale: o.scale, ...o });
  }
  // what is due drops into place, its lights come on with a stutter
  function assemble(t) {
    PLAN.forEach((it, i) => {
      if (placed[i] || !built[i] || shown < it.at) return;
      placed[i] = true;
      const r = put(it.layer, built[i], it.X, it.Y, it.o || {});
      const pz = P(layers[it.layer].z), from = it.from || 'top';
      // slab after slab: each one a little after the one before, from above or from its side
      r.sprites.forEach((s2, k) => {
        s2.baseX = s2.x; s2.baseY = s2.y; s2.baseE = s2.emissive === undefined ? 1 : s2.emissive;
        s2.delay = Math.min(0.9, k * 0.08); s2.alpha = 0; s2.emissive = 0;
      });
      for (const l of r.lights) { l.base = l.intensity; l.intensity = 0; }
      r.dx = from === 'left' ? -260 * pz : from === 'right' ? 260 * pz : 0;
      r.dy = from === 'top' ? 190 * pz : 40 * pz;
      live.push(r);
      if (it.steam) for (const f of r.fx) if (f.kind === 'steam' || f.kind === 'smoke') {
        scene.addEmitter({ x: f.x, y: f.y, z: f.z, rate: 9, life: [2.4, 4.2], vel: [2, 12], spread: 0.35, drag: 0.35, size: [5, 20],
          color: [0.85, 0.88, 0.92], alpha: [0.5, 0], blend: 'alpha', shape: 'soft', lit: true, turbulence: 5, area: [8, 2], max: 160 });
      }
      anim.push({ t0: t, r });
    });
    for (let i = anim.length - 1; i >= 0; i--) {
      const a = anim[i], r = a.r;
      let all = 1;
      for (const s2 of r.sprites) {
        const k = clamp((t - a.t0 - s2.delay) / 1.15, 0, 1), e = backOut(k);
        s2.x = s2.baseX + (1 - e) * r.dx; s2.y = s2.baseY + (1 - e) * r.dy; s2.alpha = Math.min(1, k * 2.2);
        // its neon comes on once it has landed: a few stutters, then steady
        const g = clamp((t - a.t0 - s2.delay - 1.0) / 0.7, 0, 1);
        s2.emissive = s2.baseE * (g <= 0 ? 0 : g < 1 ? (Math.sin(g * 47 + s2.delay * 9) > -0.1 ? 1 : 0.1) : 1);
        all = Math.min(all, g);
      }
      const last = r.sprites.length ? r.sprites[r.sprites.length - 1].delay : 0, g = clamp((t - a.t0 - last - 1.0) / 0.7, 0, 1);
      for (const l of r.lights) l.intensity = l.base * (g <= 0 ? 0 : g < 1 ? (Math.sin(g * 41 + a.t0) > -0.1 ? 1 : 0.12) : 1);
      if (all >= 1 && g >= 1) { anim.splice(i, 1); r.settled = true; }
    }
  }
  function drawScene(t, dt) {
    const q = shown;
    // the sign comes on in the first seconds: buzzing, then steady (and jolted by a click)
    const age = t - t0, buzz = age < 1.6 ? (Math.sin(age * 37) * Math.sin(age * 11.3) > 0.1 ? 1 : 0.08) * ss(0.2, 0.8, age) : 1;
    const dead = mode === 'blackout' ? 0 : 1;
    const flick = (Math.random() < 0.02 ? 0.55 : 1) * buzz * dead * (1 + pulse * 0.8);
    const lit = done.sprites[0].visible ? done : sign;
    for (const s of lit.sprites) { if (s.baseE === undefined) s.baseE = s.emissive || 1; s.emissive = s.baseE * flick; }
    for (const l of lit.lights) l.intensity = l.base * flick;
    for (const key of ['pct', 'kana', 'es', 'brand']) if (info[key]) for (const s2 of info[key].sprites) s2.emissive = s2.baseE * flick;
    // now and then a sign of the corner stutters (a tired tube)
    if ((flickT -= dt) <= 0) {
      const ready = live.filter((r) => r.settled && r.sprites.length);
      if (ready.length) ready[(Math.random() * ready.length) | 0].stutter = t;
      flickT = 1.5 + Math.random() * 3;
    }
    for (const r of live) {
      if (!r.settled || r.stutter === undefined) continue;
      const u = (t - r.stutter) / 0.45, k = u >= 1 ? 1 : (Math.sin(u * 70) > 0.2 ? 1 : 0.15);
      for (const s2 of r.sprites) s2.emissive = s2.baseE * k;
      for (const l of r.lights) l.intensity = l.base * k;
      if (u >= 1) r.stutter = undefined;
    }
    // a car goes by: its headlights sweep the wet street and the fronts
    if (q > 0.2 && (carT -= dt) <= 0) {
      const c = cars.find((c2) => t - c2.t0 > c2.dur);
      if (c) { c.t0 = t; c.dir = Math.random() < 0.5 ? 1 : -1; c.dur = 2.2 + Math.random() * 1.4; }
      carT = 3 + Math.random() * 4;
    }
    for (const c of cars) {
      const u = (t - c.t0) / c.dur, on = u >= 0 && u <= 1 ? Math.min(1, 6 * Math.min(u, 1 - u)) * ss(0.2, 0.5, q) * dead : 0;
      const x = c.dir * (-900 + 1800 * clamp(u, 0, 1));
      c.head.x = x + c.dir * 30; c.tail.x = x - c.dir * 30;
      c.head.intensity = 2.6 * on; c.tail.intensity = 1.2 * on;
    }
    infoSigns(t);
    const room = ss(0.03, 0.12, q) * (mode === 'blackout' ? 0 : 1);
    for (const l of shop.lights) l.intensity = l.base * room * (0.94 + 0.06 * Math.sin(t * 13 + l.base));
    // the night thickens as the corner fills: rain, haze, glow, grade
    scene.rain.intensity = 0.26 * ss(0.06, 0.3, q);
    // the street gets wetter: more of it mirrors the lights
    ground.puddles = 0.35 + 0.45 * ss(0.1, 0.6, q); ground.gloss = 0.7 + 0.3 * ss(0.1, 0.6, q);
    scene.fog.density = 0.0009 * ss(0.45, 0.9, q);
    const n = 0.45 * ss(0.25, 0.95, q);    // the city's own night comes up behind (under half of market.js)
    scene.ambient.sky = [0.002 + 0.024 * n, 0.003 + 0.037 * n, 0.006 + 0.064 * n];
    scene.ambient.ground = [0.002 + 0.028 * n, 0.002 + 0.024 * n, 0.004 + 0.036 * n];
    // (the sky stays dark: here it is not hidden behind towers as in the street)
    Object.assign(scene.sky, { top: [0.002, 0.002, 0.006 + 0.008 * n], horizon: [0.004 + 0.014 * n, 0.003 + 0.008 * n, 0.008 + 0.02 * n],
      glow: [0.04 * n, 0.012 * n, 0.03 * n] });
    const P2 = engine.post;
    P2.bloom = 0.28 + 0.22 * ss(0.3, 1, q) + pulse * 0.4 + rush * 0.6;
    P2.exposure = (0.74 + 0.08 * q) * (mode === 'blackout' ? blackout() : 1);
    P2.vignette = 0.72 - 0.1 * q;
    // the camera: comes slowly towards the sign, the mouse moves it (the layers part), rushes in at the end
    const cam = engine.camera, z = 1.25 + 0.75 * ss(0, 1, q) + 0.03 * Math.sin(t * 0.6) + rush * 2;
    cam.zoom = z;
    cam.x = ptr.sx * 60 / z + Math.sin(t * 0.21) * 4;
    cam.y = 66 + 12 * ss(0, 1, q) - ptr.sy * 26 / z + Math.sin(t * 0.33) * 1.5;
    cam.pitch = (1 - ptr.sy * 2) * Math.PI / 180;
    cam.roll = (Math.sin(t * 0.17) * 0.6 - ptr.sx * 0.8) * Math.PI / 180;
    engine.render(t, dt);
  }
  const blackout = () => { const seq = [0.85, 0.1, 0.7, 0, 0.4, 0, 0.15, 0]; return modeT > 0.55 ? 0 : seq[Math.min(seq.length - 1, (modeT / 0.07) | 0)]; };

  // ---------------------------------------------------------------------------------------------------------
  // On top: only the thread of the load (the texts are signs of the street), the flash, the blackout, the shutters
  // ---------------------------------------------------------------------------------------------------------
  function drawHud(t) {
    hx.setTransform(HS, 0, 0, HS, 0, 0);
    hx.clearRect(0, 0, cssW, cssH);
    if (mode === 'dark' || mode === 'reveal') return drawReveal();
    // until the scene has drawn (its first frame compiles the engine's shaders: seconds on a first visit) a stand-in
    // of the bar's sign glows where the real one will come on
    const first = scenes < 3 ? 1 : clamp(1 - (t - sceneT) / 0.6, 0, 1);
    if (!engine || scenes < 3) { hx.fillStyle = '#000'; hx.fillRect(0, 0, cssW, cssH); }
    if (first > 0) standIn(first);
    const m = Math.max(18, Math.round(cssW * 0.03)), q = shown;
    // the thread of the load along the bottom, its bright head throwing sparks
    const by = cssH - 8, bw = cssW - m * 2, fill = bw * q;
    hx.globalAlpha = 1;
    hx.fillStyle = 'rgba(255,255,255,0.12)'; hx.fillRect(m, by, bw, 2);
    const gr = hx.createLinearGradient(m, 0, m + bw, 0);
    gr.addColorStop(0, '#ff2bd6'); gr.addColorStop(0.55, '#a05bff'); gr.addColorStop(1, '#22e8ff');
    hx.globalAlpha = 0.8; hx.fillStyle = gr; hx.fillRect(m, by, fill, 2);
    hx.globalCompositeOperation = 'lighter';
    hx.globalAlpha = 0.2; hx.fillRect(m, by - 2, fill, 6);
    const hg = hx.createRadialGradient(m + fill, by + 1, 0, m + fill, by + 1, 12);
    hg.addColorStop(0, 'rgba(255,220,255,0.8)'); hg.addColorStop(1, 'rgba(255,60,200,0)');
    hx.globalAlpha = 0.7 + 0.2 * Math.sin(t * 30); hx.fillStyle = hg; hx.fillRect(m + fill - 12, by - 11, 24, 24);
    if (mode === 'load' && q > 0.003 && Math.random() < 0.35) sparks.push({ x: m + fill, y: by, vx: (Math.random() - 0.3) * 160, vy: -Math.random() * 150 - 30, l: 0, max: 0.3 + Math.random() * 0.5 });
    for (const s of sparks) { hx.globalAlpha = 1 - s.l / s.max; hx.fillStyle = s.l < 0.12 ? '#ffffff' : '#ffb0f0'; hx.fillRect(s.x, s.y, 2, 2); }
    hx.globalCompositeOperation = 'source-over'; hx.globalAlpha = 1;
    // the end: a white flash, then the blackout
    if (mode === 'complete') { const k = clamp(1 - modeT / 0.3, 0, 1); if (k > 0) { hx.fillStyle = `rgba(255,240,255,${0.4 * k})`; hx.fillRect(0, 0, cssW, cssH); } }
    if (mode === 'blackout') { hx.fillStyle = `rgba(0,0,0,${1 - blackout()})`; hx.fillRect(0, 0, cssW, cssH); }
  }

  function standIn(a) {
    const w = Math.round(clamp(cssH * 0.2, 60, 220)), h = Math.round(w * 0.68), x = Math.round(cssW / 2 - w / 2), y = Math.round(cssH * 0.305 - h / 2);
    hx.globalAlpha = a;
    hx.fillStyle = '#07040c'; hx.fillRect(x, y, w, h);
    hx.shadowBlur = 10; hx.shadowColor = '#22e8ff'; hx.strokeStyle = '#7ff4ff'; hx.lineWidth = 2; hx.strokeRect(x + 2, y + 2, w - 4, h - 4);
    hx.shadowColor = '#ff2bd6'; hx.fillStyle = '#ffd6f6'; hx.textAlign = 'center'; hx.textBaseline = 'middle';
    hx.font = `bold ${Math.round(w * 0.15)}px "Arial Narrow","Segoe UI",Arial,sans-serif`; hx.fillText('CARGANDO', x + w / 2, y + h * 0.4);
    hx.shadowColor = '#22e8ff'; hx.fillStyle = '#c8fbff';
    hx.font = `bold ${Math.round(w * 0.13)}px "Yu Gothic UI","Meiryo","MS Gothic",sans-serif`; hx.fillText('ヨミコミ', x + w / 2, y + h * 0.72);
    hx.shadowBlur = 0; hx.textAlign = 'left'; hx.textBaseline = 'alphabetic'; hx.globalAlpha = 1;
  }

  function drawReveal() {
    if (mode === 'dark') { hx.fillStyle = '#000'; hx.fillRect(0, 0, cssW, cssH); return; }
    const k = modeT;
    if (k < 0.18) {
      // a thin line of light across the middle, growing from the centre
      hx.fillStyle = '#000'; hx.fillRect(0, 0, cssW, cssH);
      const w = cssW * (k / 0.18), y = Math.round(cssH / 2);
      hx.fillStyle = 'rgba(34,232,255,0.5)'; hx.fillRect((cssW - w) / 2, y - 2, w, 5);
      hx.fillStyle = '#ffffff'; hx.fillRect((cssW - w) / 2, y, w, 1.5);
      return;
    }
    // the shutters open from the middle, neon on their edges, the game behind
    const u = clamp((k - 0.18) / (reveal - 0.18), 0, 1), e = 1 - Math.pow(1 - u, 3), half = (cssH / 2) * (1 - e);
    hx.fillStyle = '#000';
    hx.fillRect(0, 0, cssW, half); hx.fillRect(0, cssH - half, cssW, half);
    for (const [y, col] of [[half, '34,232,255'], [cssH - half - 2, '255,43,214']]) {
      hx.fillStyle = `rgba(${col},${0.35 * (1 - u)})`; hx.fillRect(0, y - 5, cssW, 12);
      hx.fillStyle = `rgba(${col},${1 - u * 0.6})`; hx.fillRect(0, y, cssW, 2);
    }
  }

  function frame() {
    if (mode === 'gone') return;
    const t = clock(), dt = Math.min(0.05, Math.max(0.001, t - last));
    if (dts.length > 120) dts.shift();
    dts.push(t - last);
    last = t;
    try {
      if (mode !== 'load') modeT += dt;
      if (mode === 'complete' && modeT > 0.75) { mode = 'blackout'; modeT = 0; }
      if (mode === 'blackout' && modeT > 0.62) { mode = 'dark'; modeT = 0; }
      if (mode === 'dark' && !sentDark) { sentDark = true; self.postMessage({ type: 'dark' }); }
      if (mode === 'reveal' && modeT > reveal) { mode = 'gone'; self.postMessage({ type: 'revealed' }); return; }
      // the progress, eased (creeping a little while a long step runs); a step's name stays a moment
      if (nextStep && nextStep !== step && t - stepT > 1.2) { step = nextStep; stepT = t; }
      const creep = mode === 'load' && target < 1 ? Math.min(0.012, (t - stepT) * 0.0025) : 0;
      shown += (Math.min(1, mode === 'load' ? target + creep : 1) - shown) * (1 - Math.exp(-dt * (mode === 'load' ? 3 : 10)));
      ptr.sx += ((ptr.in ? ptr.x : Math.sin(t * 0.23) * 0.3) - ptr.sx) * (1 - Math.exp(-dt * 3));
      ptr.sy += ((ptr.in ? ptr.y : Math.sin(t * 0.17) * 0.2) - ptr.sy) * (1 - Math.exp(-dt * 3));
      rush += ((mode === 'complete' ? 1 : 0) - rush) * (1 - Math.exp(-dt * 4));
      pulse *= Math.exp(-dt * 3);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.l += dt; s.vy += 420 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.l > s.max) sparks.splice(i, 1);
      }
      // the letters come first; the engine and the sign on the next frame
      // (and every piece of the corner made at once, while it is still dark: nothing stalls once the camera moves)
      if (stage === 1) {
        const b0 = performance.now();
        buildScene(cityCanvas); engine.resize(cssW, cssH, Math.min(dpr, 1.5));
        const b1 = performance.now();
        PLAN.forEach((it, i) => { if (!built[i]) built[i] = it.make(); });
        boot = { engine: Math.round(b1 - b0), pieces: Math.round(performance.now() - b1) };
        stage = 2; t0 = clock();
      }
      else if (stage === 0 && started) stage = 1;
      if (stage === 2) {
        if (mode === 'load' || mode === 'complete' || mode === 'blackout') {
          assemble(t);
          drawScene(t, dt);
          if (++scenes === 3) sceneT = clock();
        } else if (!sentReveal || mode === 'dark') {
          const gl = engine.gl;
          gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }
      drawHud(t);
      if (debug && t - dbgT > 0.1) {
        dbgT = t;
        const slow = dts.filter((d) => d > 0.025).length, mean = dts.reduce((a, b) => a + b, 0) / dts.length;
        self.postMessage({ type: 'dbg', shown, target, step: nextStep || step, mode, fps: Math.round(1 / mean), slow,
          max: Math.round(Math.max(...dts) * 1000), last: Math.round(dts[dts.length - 1] * 1000), pieces: placed.filter(Boolean).length, boot });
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

  let cityCanvas = null;
  function resize(m) {
    cssW = m.w; cssH = m.h; dpr = m.dpr || 1;
    HS = Math.min(dpr, 2);
    hc.width = Math.round(cssW * HS); hc.height = Math.round(cssH * HS);
    if (engine) engine.resize(cssW, cssH, Math.min(dpr, 1.5));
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
        cityCanvas = m.city; hc = m.hud; hx = hc.getContext('2d'); steps = m.steps || {}; debug = !!m.debug; reveal = m.reveal || reveal;
        resize(m); last = clock(); stepT = last; raf(frame);
      } else if (m.type === 'resize' && hx) resize(m);
      else if (m.type === 'progress') { target = Math.max(target, m.p); if (m.step) nextStep = m.step; }
      else if (m.type === 'ptr') onPtr(m);
      else if (m.type === 'stop') mode = 'gone';
      else if (m.type === 'finish' && mode === 'load') {
        target = 1; mode = 'complete'; modeT = 0; pulse = 1;
        // the sign switches: CARGANDO off, LISTO on
        if (sign && done) {
          for (const s of sign.sprites) s.visible = false;
          for (const l of sign.lights) l.intensity = 0;
          for (const s of done.sprites) s.visible = true;
        }
      } else if (m.type === 'reveal' && mode === 'dark' && !sentReveal) { sentReveal = true; mode = 'reveal'; modeT = 0; }
    } catch (err) {
      self.postMessage({ type: 'error', msg: String(err && err.stack || err), early: !started });
      mode = 'gone';
    }
  };
}
