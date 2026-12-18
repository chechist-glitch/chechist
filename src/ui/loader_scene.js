// AZAHAR ui - what the LOADING SCREEN draws (src/ui/loader.js runs it): our own street, built with the engine and the
// city kit while the real one loads. Dark at first: a neon sign that reads CARGANDO flickers on; the camera comes
// slowly towards it and the street corner gets put together round it as the load goes on (each piece drops into place
// and lights up): the wet street and the rain, the house behind with its shop, a lamp post, a noodle stall and its
// steam, festoons, more signs, a vending machine, a tree with bulbs, a blurred lamp in front; the glow, haze and grade
// rise with it, from a bare sketch to the full night. The mouse moves the camera a little (the layers part: parallax),
// a click gives the neon a jolt. Over it, the letters: the name, the percentage, the step in Japanese with its short
// translation, a neon thread along the bottom. At the end the sign switches to LISTO, the camera rushes in, a
// BLACKOUT (the neon stutters and dies), then a pair of neon shutters open from the middle onto the game.
//
// runLoaderScene(self): self is the worker's global scope (the page's own bundle runs again in a worker, see
// loader.js), or a stand-in on the page. Messages in: init { city, hud (canvases), w, h, dpr, steps, debug, reveal },
// resize, progress { p, step }, ptr { kind, pts }, finish, reveal, stop. Out: ready, dbg, error, dark, revealed.

import { createEngine } from '../engine/index.js';
import { placePiece } from '../art/city/core.js';
import { makeNeonSign, makeBladeSign, makeOpenNeon, makeAdPanel } from '../art/city/signs.js';
import { makeLampPost, makeFoodStall, makeVendingMachine, makeCrates, makeBin, makeStreetTree, makeStoolSet, makeMenuBoard } from '../art/city/props.js';
import { makeBuilding } from '../art/city/buildings.js';
import { makeShop } from '../art/city/shops.js';
import { makeACUnit, makeCableSpan } from '../art/city/attachments.js';
import { makeGroundTile } from '../art/city/ground.js';
import { LAYER_Z, P } from '../world/layout.js';
import { stripGround } from '../world/storefront.js';

const HEAVY = '"Arial Black","Segoe UI Black","Helvetica Neue",Arial,sans-serif';
const JPB = '"Yu Gothic UI","Yu Gothic","Meiryo","Hiragino Kaku Gothic ProN","Noto Sans JP","MS Gothic",sans-serif';
const UI = '"Segoe UI","Helvetica Neue",Arial,sans-serif';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const backOut = (k) => { const c = 1.6; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };

/**
 * The street corner, in the order it gets put together: at = the share of the load where it comes, then where (world
 * X, Y on a layer) and how. Every maker runs once, at the start (while it is still dark).
 */
const PLAN = [
  // the house over the noodle bar, its own ground storey taken out (the bar is there)
  { at: 0.1, layer: 'facade', X: -125, Y: 0, make: () => stripGround(makeBuilding(502, { style: 'tenement', w: 250, floors: 4, roof: false, billboard: false })), o: { dz: 2 } },
  { at: 0.17, layer: 'kerb', X: -175, Y: 0, make: () => makeLampPost(3, { style: 'cobra', side: 'right' }), o: { caster: 0, lights: (l) => l.tag === 'street', lightGain: 1.4, radiusGain: 1.3 } },
  { at: 0.24, layer: 'play', X: 168, Y: 0, make: () => makeFoodStall(11, { kind: 'noodles' }), o: { caster: 0, lightGain: 1.5, radiusGain: 1.6 }, steam: true },
  { at: 0.3, layer: 'overhang', X: -118, Y: 136, make: () => makeBladeSign(7) },
  { at: 0.36, layer: 'props', X: -150, Y: 0, make: () => makeVendingMachine(4, { kind: 'drinks' }) },
  { at: 0.42, layer: 'overhang', X: -270, Y: 162, make: () => makeCableSpan(60, { w: 540, n: 2, drop: 24, festoon: 'warm' }), o: { lightGain: 1.1, radiusGain: 1.8 } },
  { at: 0.48, layer: 'facade', X: 125, Y: 0, make: () => makeBuilding(418, { style: 'tile', w: 230, floors: 5, roof: false, billboard: false }) },
  { at: 0.53, layer: 'overhang', X: 150, Y: 196, make: () => makeOpenNeon(3) },
  { at: 0.58, layer: 'props', X: 112, Y: 0, make: () => makeCrates(2), o: { lights: false } },
  { at: 0.62, layer: 'play', X: 236, Y: 0, make: () => makeStoolSet(3, { n: 3, table: true }), o: { lights: false } },
  { at: 0.66, layer: 'facade', X: -355, Y: 0, make: () => makeBuilding(553, { style: 'plaster', w: 230, floors: 6, roof: false, billboard: false }) },
  { at: 0.7, layer: 'overhang', X: 96, Y: 152, make: () => makeACUnit(911, { size: 'small' }), o: { lights: false } },
  { at: 0.73, layer: 'props', X: -78, Y: 0, make: () => makeMenuBoard(4, { kind: 'totem' }) },
  { at: 0.76, layer: 'kerb', X: 290, Y: 0, make: () => makeStreetTree(56, { kind: 'orange', layers: 10, bulbs: true }), o: { caster: 0, lightGain: 1, radiusGain: 1.4 } },
  { at: 0.8, layer: 'facade', X: 150, Y: 240, make: () => makeAdPanel(3, { brand: 'iris', w: 120, h: 70 }), o: { lights: false } },
  { at: 0.84, layer: 'kerb', X: -250, Y: 0, make: () => makeBin(52, { kind: 'wheelie' }), o: { lights: false } },
  { at: 0.88, layer: 'fg1', X: 70, Y: 0, make: () => makeLampPost(61, { style: 'cobra', side: 'left' }), o: { caster: 0, lights: (l) => l.tag === 'street', lightGain: 1.1, radiusGain: 1.3 } },
];

/** @param {Object} self  the worker's global scope, or a stand-in with onmessage / postMessage / requestAnimationFrame */
export function runLoaderScene(self) {
  const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
  const mk = (w, h) => {
    w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  };
  const clock = () => performance.now() / 1000;

  let engine = null, scene = null, layers = {}, hc = null, hx = null, cssW = 1, cssH = 1, dpr = 1, HS = 1, steps = {};
  let target = 0, shown = 0, step = 'boot', stepT = -9, nextStep = null;
  let mode = 'load', modeT = 0, sentDark = false, sentReveal = false, started = false, last = 0, debug = false, dbgT = 0, reveal = 1.1;
  let pulse = 0, glitch = 0, glitchT = 2.5, rush = 0, t0 = 0, stage = 0;
  let sign = null, done = null, shop = null, ground = null;
  const ptr = { x: 0, y: 0, sx: 0, sy: 0, in: false };
  const dts = [], sparks = [], anim = [], built = new Array(PLAN.length).fill(null), placed = new Array(PLAN.length).fill(false);
  const cache = new Map();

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
    // the wet street (lit only by what stands on it)
    const slabs = makeGroundTile('slabs', 12, { w: 128, d: 128 });
    ground = scene.addGround({ x0: -900, x1: 900, z0: -300, z1: 60, y: 0, tex: slabs.sprite, tileW: 96, tileD: 96, gloss: 0.9, puddles: 0.6, seed: 5, tint: [0.5, 0.5, 0.58] });
    Object.assign(engine.camera, { x: 0, y: 66, zoom: 1.25, shiftY: 0, pitch: 3 * Math.PI / 180, roll: 0, fisheye: 0.08 });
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
      const drop = 140 * P(layers[it.layer].z);
      for (const s of r.sprites) { s.baseY = s.y; s.y += drop; s.alpha = 0; }
      for (const l of r.lights) { l.base = l.intensity; l.intensity = 0; }
      if (it.steam) for (const f of r.fx) if (f.kind === 'steam' || f.kind === 'smoke') {
        scene.addEmitter({ x: f.x, y: f.y, z: f.z, rate: 9, life: [2.4, 4.2], vel: [2, 12], spread: 0.35, drag: 0.35, size: [5, 20],
          color: [0.85, 0.88, 0.92], alpha: [0.5, 0], blend: 'alpha', shape: 'soft', lit: true, turbulence: 5, area: [8, 2], max: 160 });
      }
      anim.push({ t0: t, r, drop });
    });
    for (let i = anim.length - 1; i >= 0; i--) {
      const a = anim[i], k = clamp((t - a.t0) / 0.75, 0, 1), e = backOut(k);
      for (const s of a.r.sprites) { s.y = s.baseY + (1 - e) * a.drop; s.alpha = Math.min(1, k * 2.5); }
      // tubes and bulbs come on: a few stutters, then steady
      const on = k < 0.55 ? 0 : k < 1 ? (Math.sin(k * 60 + a.t0) > -0.2 ? 1 : 0.15) : 1;
      for (const l of a.r.lights) l.intensity = l.base * on;
      if (k >= 1) anim.splice(i, 1);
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
    const room = ss(0.03, 0.12, q) * (mode === 'blackout' ? 0 : 1);
    for (const l of shop.lights) l.intensity = l.base * room * (0.94 + 0.06 * Math.sin(t * 13 + l.base));
    // the night thickens as the corner fills: rain, haze, glow, grade
    scene.rain.intensity = 0.26 * ss(0.06, 0.3, q);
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
    const cam = engine.camera, z = 1.25 + 1.0 * ss(0, 1, q) + 0.03 * Math.sin(t * 0.6) + rush * 2;
    cam.zoom = z;
    cam.x = ptr.sx * 60 / z + Math.sin(t * 0.21) * 4;
    cam.y = 66 - ptr.sy * 26 / z + Math.sin(t * 0.33) * 1.5;
    cam.pitch = (1 - ptr.sy * 2) * Math.PI / 180;
    cam.roll = (Math.sin(t * 0.17) * 0.6 - ptr.sx * 0.8) * Math.PI / 180;
    engine.render(t, dt);
  }
  const blackout = () => { const seq = [0.85, 0.1, 0.7, 0, 0.4, 0, 0.15, 0]; return modeT > 0.55 ? 0 : seq[Math.min(seq.length - 1, (modeT / 0.07) | 0)]; };

  // ---------------------------------------------------------------------------------------------------------
  // The letters: drawn once per text with their neon glow, then only placed every frame
  // ---------------------------------------------------------------------------------------------------------
  function neonText(key, str, font, fill, glow, blur, spacing = 0) {
    const k = key + '|' + str + '|' + font + fill + glow;
    let c = cache.get(k);
    if (c) return c;
    const m = mk(8, 8).getContext('2d');
    m.font = font;
    if (spacing && 'letterSpacing' in m) m.letterSpacing = spacing + 'px';
    const w = Math.ceil(m.measureText(str).width), px = parseFloat(/(\d+(\.\d+)?)px/.exec(font)[1]), pad = Math.ceil(blur * 2 + 4);
    c = mk((w + pad * 2) * HS, (px * 1.35 + pad * 2) * HS);
    const x = c.getContext('2d');
    x.scale(HS, HS);
    x.font = font;
    if (spacing && 'letterSpacing' in x) x.letterSpacing = spacing + 'px';
    x.textBaseline = 'top';
    if (glow) { x.shadowColor = glow; x.shadowBlur = blur * HS; x.fillStyle = glow; x.fillText(str, pad, pad); x.fillText(str, pad, pad); }
    x.shadowBlur = 0; x.fillStyle = fill; x.fillText(str, pad, pad);
    c.cw = w; c.pad = pad;
    if (cache.size > 300) cache.clear();
    cache.set(k, c);
    return c;
  }
  const show = (c, x, y, a = 1) => { hx.globalAlpha = a; hx.drawImage(c, x - c.pad, y - c.pad, c.width / HS, c.height / HS); };

  function drawHud(t) {
    hx.setTransform(HS, 0, 0, HS, 0, 0);
    hx.clearRect(0, 0, cssW, cssH);
    if (mode === 'dark' || mode === 'reveal') return drawReveal();
    if (!engine) { hx.fillStyle = '#000'; hx.fillRect(0, 0, cssW, cssH); }
    const m = Math.max(18, Math.round(cssW * 0.03)), q = shown;
    const jx = glitch > 0 ? Math.round((Math.random() - 0.5) * 10) : 0;
    // the name, top left: heavy, magenta neon, a cyan echo when it glitches
    const ts = Math.round(clamp(cssH * 0.1, 30, 110));
    const title = neonText('t', 'AZAHAR', `900 ${ts}px ${HEAVY}`, '#ffe6fb', '#ff2bd6', ts * 0.22, ts * 0.04);
    if (glitch > 0) { hx.globalCompositeOperation = 'lighter'; show(neonText('tc', 'AZAHAR', `900 ${ts}px ${HEAVY}`, '#22e8ff', null, 0, ts * 0.04), m + jx + 4, m, 0.6); hx.globalCompositeOperation = 'source-over'; }
    show(title, m - jx, m, Math.sin(t * 7.3) * Math.sin(t * 1.9 + 1) > 0.7 ? 0.55 : 1);
    show(neonText('s', 'アザハル・夜市', `bold ${Math.round(ts * 0.26)}px ${JPB}`, '#c8fbff', '#22e8ff', 8, ts * 0.06), m + 4, m + ts * 1.12);
    // the percentage, bottom left, a soft shade behind it; the step beside it in Japanese and its translation
    const pct = mode === 'load' ? Math.min(99, Math.floor(q * 100 + 1e-6)) : Math.round(q * 100);
    const ps = Math.round(clamp(cssH * 0.2, 54, 220));
    const shd = hx.createRadialGradient(m + ps, cssH, 0, m + ps, cssH, Math.max(cssW * 0.42, ps * 3));
    shd.addColorStop(0, 'rgba(0,0,0,0.6)'); shd.addColorStop(1, 'rgba(0,0,0,0)');
    hx.globalAlpha = 1; hx.fillStyle = shd; hx.fillRect(0, cssH * 0.3, cssW * 0.75, cssH * 0.7);
    const pc = neonText('p', String(pct), `900 ${ps}px ${HEAVY}`, '#ffffff', mode === 'load' ? '#ff2bd6' : '#3dff9a', ps * 0.12);
    const py = cssH - m - ps * 1.16 - 10;
    show(pc, m - jx * 0.5, py);
    const pp = neonText('pp', '%', `900 ${Math.round(ps * 0.34)}px ${HEAVY}`, '#22e8ff', '#22e8ff', 10);
    show(pp, m + pc.cw + 6, py + ps * 0.16);
    const lbl = mode === 'load' ? (steps[step] || [String(step), '']) : steps.done || ['完了', '¡listo!'];
    const ls = Math.round(clamp(cssH * 0.045, 15, 40)), lx = m + pc.cw + pp.cw + 26, fresh = clamp((t - stepT) / 0.3, 0, 1);
    show(neonText('lj', lbl[0], `bold ${ls}px ${JPB}`, '#e8feff', '#22e8ff', 10), lx + (1 - fresh) * 24, py + ps * 0.5, fresh);
    show(neonText('le', lbl[1], `600 ${Math.round(ls * 0.58)}px ${UI}`, '#ff9ae6', null, 0, ls * 0.06), lx + (1 - fresh) * 40, py + ps * 0.5 + ls * 1.3, fresh * 0.9);
    // the thread of the load along the bottom, its bright head throwing sparks
    const by = cssH - 12, bw = cssW - m * 2, fill = bw * q;
    hx.globalAlpha = 1;
    hx.fillStyle = 'rgba(255,255,255,0.12)'; hx.fillRect(m, by, bw, 2);
    const gr = hx.createLinearGradient(m, 0, m + bw, 0);
    gr.addColorStop(0, '#ff2bd6'); gr.addColorStop(0.55, '#a05bff'); gr.addColorStop(1, '#22e8ff');
    hx.fillStyle = gr; hx.fillRect(m, by - 1, fill, 4);
    hx.globalCompositeOperation = 'lighter';
    hx.globalAlpha = 0.35; hx.fillRect(m, by - 4, fill, 10);
    hx.globalAlpha = 0.9; hx.fillStyle = '#ffffff'; hx.fillRect(m + fill - 3, by - 3, 4, 8);
    const hg = hx.createRadialGradient(m + fill, by + 1, 0, m + fill, by + 1, 22);
    hg.addColorStop(0, 'rgba(255,220,255,0.9)'); hg.addColorStop(1, 'rgba(255,60,200,0)');
    hx.globalAlpha = 0.8 + 0.2 * Math.sin(t * 30); hx.fillStyle = hg; hx.fillRect(m + fill - 22, by - 21, 44, 44);
    if (mode === 'load' && q > 0.003 && Math.random() < 0.7) sparks.push({ x: m + fill, y: by, vx: (Math.random() - 0.3) * 160, vy: -Math.random() * 150 - 30, l: 0, max: 0.3 + Math.random() * 0.5 });
    for (const s of sparks) { hx.globalAlpha = 1 - s.l / s.max; hx.fillStyle = s.l < 0.12 ? '#ffffff' : '#ffb0f0'; hx.fillRect(s.x, s.y, 2, 2); }
    hx.globalCompositeOperation = 'source-over'; hx.globalAlpha = 1;
    // the end: a white flash, then the blackout
    if (mode === 'complete') { const k = clamp(1 - modeT / 0.3, 0, 1); if (k > 0) { hx.fillStyle = `rgba(255,240,255,${0.4 * k})`; hx.fillRect(0, 0, cssW, cssH); } }
    if (mode === 'blackout') { hx.fillStyle = `rgba(0,0,0,${1 - blackout()})`; hx.fillRect(0, 0, cssW, cssH); }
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
      if ((glitchT -= dt) <= 0) { glitch = 0.08 + Math.random() * 0.1; glitchT = 2 + Math.random() * 4; }
      glitch = Math.max(0, glitch - dt);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.l += dt; s.vy += 420 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.l > s.max) sparks.splice(i, 1);
      }
      // the letters come first; the engine and the sign on the next frame
      // (and every piece of the corner made at once, while it is still dark: nothing stalls once the camera moves)
      if (stage === 1) {
        buildScene(cityCanvas); engine.resize(cssW, cssH, Math.min(dpr, 1.5));
        PLAN.forEach((it, i) => { if (!built[i]) built[i] = it.make(); });
        stage = 2; t0 = clock();
      }
      else if (stage === 0 && started) stage = 1;
      if (stage === 2) {
        if (mode === 'load' || mode === 'complete' || mode === 'blackout') {
          assemble(t);
          drawScene(t, dt);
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
          max: Math.round(Math.max(...dts) * 1000), last: Math.round(dts[dts.length - 1] * 1000), pieces: placed.filter(Boolean).length });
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
    cache.clear();
    if (engine) engine.resize(cssW, cssH, Math.min(dpr, 1.5));
  }
  function onPtr(m) {
    const [x, y] = m.pts[m.pts.length - 1];
    if (m.kind === 'leave') { ptr.in = false; return; }
    ptr.x = clamp(x / cssW * 2 - 1, -1, 1); ptr.y = clamp(y / cssH * 2 - 1, -1, 1); ptr.in = true;
    if (m.kind === 'down' && mode === 'load') { pulse = 1; glitch = 0.12; }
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
