// AZAHAR dev - engine test page: the engine + a scene in a letterboxed canvas. Used as the entry of the engine test
// scene (testscene.js) and, through startDev(), by the volume lab (vol_entry.js).
//
// URL parameters
//   x, y, zoom, shift   camera (world px, world px, magnification, lens shift in reference px)
//   pitch, roll, fish   cine lens (degrees up, degrees of dutch angle, fisheye amount 0.1 .. 0.3), see engine/lens.js
//   cine=<name>         play the camera move info.shots[name] of the scene (engine/cinecam.js), looping; with t=
//                       the frozen frame of that move at time t
//   t=<seconds>         FIXED time: the scene callbacks run from 0 to t in 1/30 s steps without drawing, then the
//                       frame at t is drawn and redrawn for ever (deterministic screenshots)
//   debug=<view>        one of DEBUG_VIEWS (final, albedo, normal, depth, emissive, gloss, lit, flags, mask, light,
//                       coverage, hdr, lonchas)
//   q=low|medium|high   quality preset          scale=<n>  render scale override
//   vol=0|1             0 = pixel volumes off: every sprite is one flat instance (engine.volumes.enabled)
//   explode=<factor>    engine.volumes.explode: the exploded drawing - every dz and the height of every level are
//                       multiplied, so the flat layers of the volumes are pulled apart and can be SEEN (try 3 or 4)
//   bump=<factor>       engine.volumes.bump: how much of the authored normal maps tilts the faces (default 0.25)
//   step=<texels>       engine.volumes.step        slices=<n>  engine.volumes.maxSlices
//   contact=0|1         screen-space contact shadows off / on (engine.quality.contactShadows)
//   markers=1           DOM crosses at engine.project() of the scene's named anchors (checks project against the picture)
//   bench=<n>           after the first frame, time n synchronous frames and log the average
//   stats=1             log the volume statistics of the frame (engine.measureVolumes: slices, overdraw)
//   only=<i>            enable only light number i of the scene (inspect one light's shadows in debug=light)
//   hud=1               small stats line
// Keys: arrows move the camera, + / - zoom, D cycles the debug views, V toggles the volumes, E / Shift+E explode
// more / less.
// Exposes window.__azahar = { engine, info, frame(x, t) } and sets window.__ready = true after the first complete
// frame. __azahar.frame(x, t) moves the camera to x, advances the scene callbacks to time t (1/30 s steps) and draws
// synchronously: one page load can then be captured many times (camera pans).

import { createEngine, DEBUG_VIEWS, clampAspect } from '../engine/index.js';
import { createRig, rigMargins } from '../engine/cinecam.js';
import { buildTestScene } from './testscene.js';

let started = false;

/**
 * Start the dev page with a scene builder.
 * @param {(engine: Object) => Object} buildScene  returns the scene's info object: { anchors?: {name: [X, Y, Z]} }
 */
export function startDev(buildScene) {
  if (started) return;
  started = true;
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
  const info = buildScene(engine) || {};

  const cam = engine.camera;
  const vol = engine.volumes;
  if (num('x') !== undefined) cam.x = num('x');
  if (num('y') !== undefined) cam.y = num('y');
  if (num('zoom') !== undefined) cam.zoom = num('zoom');
  if (num('shift') !== undefined) cam.shiftY = num('shift');
  // cine lens (lens.js): pitch / roll in degrees, fish = fisheye amount (0.1 subtle .. 0.3 strong)
  if (num('pitch') !== undefined) cam.pitch = num('pitch') * Math.PI / 180;
  if (num('roll') !== undefined) cam.roll = num('roll') * Math.PI / 180;
  if (num('fish') !== undefined) cam.fisheye = Math.max(0, num('fish'));
  if (params.get('debug')) engine.debugView = params.get('debug');
  if (params.get('q')) engine.setQuality(params.get('q'));
  if (params.get('vol') === '0') vol.enabled = false;
  if (num('explode') !== undefined) vol.explode = Math.max(0, num('explode'));
  if (num('bump') !== undefined) vol.bump = Math.max(0, num('bump'));
  if (num('step') !== undefined && num('step') > 0) vol.step = num('step');
  if (num('slices') !== undefined) vol.maxSlices = Math.max(1, num('slices') | 0);
  if (params.has('contact')) engine.quality.contactShadows = params.get('contact') !== '0';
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
    if (e.key === 'v' || e.key === 'V') vol.enabled = !vol.enabled;
    if (e.key === 'e') vol.explode = Math.min(8, vol.explode + 0.5);
    if (e.key === 'E') vol.explode = Math.max(0, vol.explode - 0.5);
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

  // deterministic simulation clock for fixed-time shots and captures
  let simT = 0, simStarted = false;
  function simulateTo(t) {
    const dt = 1 / 30;
    if (!simStarted) { simStarted = true; if (t <= 0) engine.update(0, 0); }
    while (simT + dt <= t + 1e-9) { simT += dt; engine.update(simT, dt); }
    if (t - simT > 1e-9) { engine.update(t, t - simT); simT = t; }
  }
  let fixedT = num('t');
  if (fixedT !== undefined) simulateTo(fixedT);

  // camera moves of the scene (info.shots: { name: { keys, shake, seed } }), see engine/cinecam.js
  const rigs = {};
  const rigOf = (name) => {
    if (!rigs[name]) {
      const s = info.shots && info.shots[name];
      if (!s) throw new Error('no shot "' + name + '" in this scene (info.shots)');
      rigs[name] = createRig(s.keys, { shake: s.shake, seed: s.seed, from: { ...cam, pitch: 0, roll: 0 } });
      const m = rigMargins(engine, rigs[name]);
      engine.reserveLens(m.x, m.y);
    }
    return rigs[name];
  };
  const cineName = params.get('cine');
  const cineRig = cineName ? rigOf(cineName) : null;
  if (cineRig && fixedT !== undefined) cineRig.apply(cam, fixedT);

  function bench(n) {
    const gl = engine.gl;
    const px = new Uint8Array(4);
    const t0 = performance.now();
    let cpu = 0;
    for (let i = 0; i < n; i++) {
      engine.draw(fixedT === undefined ? i / 60 : fixedT);
      cpu += engine.stats.frameMs;
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);     // forces the GPU process to finish the frame
    }
    const ms = (performance.now() - t0) / n;
    console.log(`[bench] ${engine.stats.width}x${engine.stats.height}: ${ms.toFixed(1)} ms/frame over ${n} frames, cpu ${(cpu / n).toFixed(2)} ms, volumes ${vol.enabled ? 'on' : 'off'}, lonchas ${engine.stats.lonchas}`);
  }

  window.__azahar = {
    engine, info,
    /** Move the camera to x, advance the scene to time t (never backwards) and draw that frame now. */
    frame(x, t) {
      cam.x = x;
      if (t !== undefined) { fixedT = Math.max(t, simT); simulateTo(fixedT); }
      engine.draw(fixedT === undefined ? 0 : fixedT);
      return engine.stats;
    },
    /** Put the camera where the scene's move `name` is at time t (seconds), advance the scene to t, draw. */
    shot(name, t) {
      rigOf(name).apply(cam, t);
      fixedT = Math.max(t, simT); simulateTo(fixedT);
      engine.draw(fixedT);
      return engine.stats;
    },
    /** Duration of the scene's move `name`, seconds. */
    shotLength(name) { return rigOf(name).duration; },
  };

  let frames = 0;
  let last = performance.now();
  const start = last;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    input(dt);
    if (cineRig && fixedT === undefined) cineRig.apply(cam, ((now - start) / 1000) % Math.max(cineRig.duration, 1e-3));
    if (fixedT !== undefined) engine.draw(fixedT);
    else engine.render((now - start) / 1000, dt);
    placeMarkers();
    frames++;
    if (frames === 1) {
      const err = engine.gl.getError();
      const s = engine.stats;
      console.log(`[engine] ${s.width}x${s.height} drawCalls=${s.drawCalls} sprites=${s.sprites} stacks=${s.stacks} lonchas=${s.lonchas} casters=${s.casters} lights=${s.lights} cpuMs=${s.frameMs.toFixed(2)} glError=${err}`);
      if (params.get('stats') === '1') {
        const m = engine.measureVolumes(fixedT || 0);
        console.log(`[volumes] sprites=${m.sprites} stacks=${m.stacks} lonchas=${m.lonchas} drawCalls=${m.drawCalls} overdraw avg=${m.overdraw.toFixed(2)} max=${m.maxOverdraw} sliceFragments=${(m.sliceFragments / m.pixels).toFixed(2)}/px coreFragments=${(m.coreFragments / m.pixels).toFixed(2)}/px`);
      }
      if (num('bench')) bench(num('bench'));
    }
    if (frames === 2) window.__ready = true;
    if (hud.parentNode && frames % 10 === 0) {
      const s = engine.stats;
      hud.textContent = `${s.width}x${s.height}  cpu ${s.frameMs.toFixed(1)} ms  draws ${s.drawCalls}  sprites ${s.sprites}  lonchas ${s.lonchas}  lights ${s.lights}  explode ${vol.explode}  view ${engine.debugView}`;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// When this module is the bundle entry nobody calls startDev() synchronously: run the engine test scene.
queueMicrotask(() => startDev(buildTestScene));
