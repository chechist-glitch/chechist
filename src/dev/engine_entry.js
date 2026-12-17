// AZAHAR dev - engine test page: the engine + the test scene in a letterboxed canvas.
//
// URL parameters
//   x, y, zoom, shift   camera (world px, world px, magnification, lens shift in reference px)
//   t=<seconds>         FIXED time: the scene callbacks run from 0 to t in 1/30 s steps without drawing, then the
//                       frame at t is drawn and redrawn for ever (deterministic screenshots)
//   debug=<view>        one of DEBUG_VIEWS (final, albedo, normal, depth, emissive, gloss, lit, flags, mask, light, ...)
//   q=low|medium|high   quality preset          scale=<n>  render scale override
//   markers=1           DOM crosses at engine.project() of the scene's named anchors (checks project against the picture)
//   bench=<n>           after the first frame, time n synchronous frames and log the average
//   only=<i>            enable only light number i of the scene (inspect one light's shadows in debug=light)
//   hud=1               small stats line
// Keys: arrows move the camera, + / - zoom, D cycles the debug views.
// Exposes window.__azahar = { engine, scene info } and sets window.__ready = true after the first complete frame.

import { createEngine, DEBUG_VIEWS, clampAspect } from '../engine/index.js';
import { buildTestScene } from './testscene.js';

const params = new URLSearchParams(location.search);
const num = (k) => (params.has(k) && params.get(k) !== '' && isFinite(Number(params.get(k))) ? Number(params.get(k)) : undefined);

const app = document.getElementById('app') || document.body;
document.body.style.background = '#000';
document.body.style.overflow = 'hidden';
app.style.cssText = 'position:fixed;inset:0;background:#000;';
const canvas = document.createElement('canvas');
canvas.style.cssText = 'position:absolute;display:block;';
app.appendChild(canvas);
const overlay = document.createElement('div');
overlay.style.cssText = 'position:absolute;pointer-events:none;overflow:hidden;';
app.appendChild(overlay);
const hud = document.createElement('div');
hud.style.cssText = 'position:absolute;left:6px;top:4px;color:#9fb;font:11px monospace;text-shadow:0 0 2px #000;pointer-events:none;';
if (params.get('hud') === '1') app.appendChild(hud);

let engine;
try {
  engine = createEngine(canvas);
} catch (e) {
  app.textContent = e.userMessage || String(e);
  app.style.color = '#fff';
  throw e;
}
const info = buildTestScene(engine);
window.__azahar = { engine, info };

const cam = engine.camera;
if (num('x') !== undefined) cam.x = num('x');
if (num('y') !== undefined) cam.y = num('y');
if (num('zoom') !== undefined) cam.zoom = num('zoom');
if (num('shift') !== undefined) cam.shiftY = num('shift');
if (params.get('debug')) engine.debugView = params.get('debug');
if (params.get('q')) engine.setQuality(params.get('q'));
if (num('only') !== undefined) engine.scene.lights.forEach((l, i) => { l.enabled = i === num('only'); });

function layout() {
  const ww = window.innerWidth, wh = window.innerHeight;
  const aspect = clampAspect(ww / wh);
  let w = ww, h = Math.round(ww / aspect);
  if (h > wh) { h = wh; w = Math.round(wh * aspect); }
  const left = Math.floor((ww - w) / 2), top = Math.floor((wh - h) / 2);
  canvas.style.left = overlay.style.left = left + 'px';
  canvas.style.top = overlay.style.top = top + 'px';
  overlay.style.width = w + 'px';
  overlay.style.height = h + 'px';
  engine.resize(w, h, window.devicePixelRatio || 1);
}
if (num('scale') !== undefined) engine.quality.scale = num('scale');
layout();
window.addEventListener('resize', layout);

const markers = [];
if (params.get('markers') === '1') {
  for (const name in info.anchors) {
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;width:9px;height:9px;margin:-4px 0 0 -4px;'
      + 'background:linear-gradient(#0f0,#0f0) center/1px 100% no-repeat,linear-gradient(#0f0,#0f0) center/100% 1px no-repeat;';
    overlay.appendChild(el);
    markers.push({ el, p: info.anchors[name] });
  }
}
function placeMarkers() {
  for (const m of markers) {
    const s = engine.project(m.p[0], m.p[1], m.p[2]);
    m.el.style.left = s.x + 'px';
    m.el.style.top = s.y + 'px';
  }
}

const keys = new Set();
window.addEventListener('keydown', (e) => {
  keys.add(e.key);
  if (e.key === 'd' || e.key === 'D') {
    const i = DEBUG_VIEWS.indexOf(engine.debugView);
    engine.debugView = DEBUG_VIEWS[(i + 1) % DEBUG_VIEWS.length];
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key));
function input(dt) {
  const v = 160 * dt / cam.zoom;
  if (keys.has('ArrowLeft')) cam.x -= v;
  if (keys.has('ArrowRight')) cam.x += v;
  if (keys.has('ArrowUp')) cam.y += v;
  if (keys.has('ArrowDown')) cam.y -= v;
  if (keys.has('+') || keys.has('=')) cam.zoom *= 1 + dt;
  if (keys.has('-')) cam.zoom /= 1 + dt;
}

const fixedT = num('t');
if (fixedT !== undefined) {
  const dt = 1 / 30;
  let t = 0;
  while (t + dt <= fixedT + 1e-9) { t += dt; engine.update(t, dt); }
  if (fixedT - t > 1e-9) engine.update(fixedT, fixedT - t);
  if (fixedT <= 0) engine.update(0, 0);
}

function bench(n) {
  const gl = engine.gl;
  const px = new Uint8Array(4);
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    engine.draw(fixedT === undefined ? i / 60 : fixedT);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);     // forces the GPU process to finish the frame
  }
  const ms = (performance.now() - t0) / n;
  console.log(`[bench] ${engine.stats.width}x${engine.stats.height}: ${ms.toFixed(1)} ms/frame over ${n} frames, cpu ${engine.stats.frameMs.toFixed(2)} ms`);
}

let frames = 0;
let last = performance.now();
const start = last;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  input(dt);
  if (fixedT !== undefined) engine.draw(fixedT);
  else engine.render((now - start) / 1000, dt);
  placeMarkers();
  frames++;
  if (frames === 1) {
    const err = engine.gl.getError();
    const s = engine.stats;
    console.log(`[engine] ${s.width}x${s.height} drawCalls=${s.drawCalls} sprites=${s.sprites} casters=${s.casters} lights=${s.lights} cpuMs=${s.frameMs.toFixed(2)} glError=${err}`);
    if (num('bench')) bench(num('bench'));
  }
  if (frames === 2) window.__ready = true;
  if (hud.parentNode && frames % 10 === 0) {
    const s = engine.stats;
    hud.textContent = `${s.width}x${s.height}  ${(1000 / Math.max(1, now - last + dt * 1000)).toFixed(0)} fps  cpu ${s.frameMs.toFixed(1)} ms  draws ${s.drawCalls}  sprites ${s.sprites}  lights ${s.lights}  view ${engine.debugView}`;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
