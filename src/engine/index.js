// AZAHAR engine - public API. HD deferred renderer for layered pixel art with PIXEL VOLUMES (raw WebGL2).
//
//   const engine = createEngine(canvas);
//   engine.resize(cssW, cssH, devicePixelRatio);
//   const layer = engine.scene.addLayer({ name: 'play', z: 0 });
//   const hero = layer.add(spriteData, { x: 100, y: 0, caster: 0 });
//   const sign = layer.add(signSpriteData, { x: 140, y: 60, dz: -12 });       // a part 12 world px in front
//   engine.scene.addLight({ type: 'spot', x: 80, y: 120, z: -14, color: [1, 0.8, 0.5], radius: 260 });
//   function frame(ms) { engine.render(ms / 1000, dt); requestAnimationFrame(frame); }
//
// Coordinates and camera: see src/constants.js and src/engine/camera.js. Source map of the engine:
//   glx.js         WebGL2 toolbox (program cache with readable errors, render targets, fullscreen pass)
//   scene.js       Scene / Layer / sprites / grounds / walls / lights / flicker drivers (pure data)
//   spritelist.js  per-frame instance lists: culling, sorting, slicing of pixel volumes, batching
//   renderer.js    the pass sequence (prepare, gbuffer, casterMask, lighting, resolve) and how to add passes
//   atmos.js       the atmosphere stage hooked into that sequence (glow, shafts, fog, reflections, DoF, bloom, grade)
//   shaders/*      GLSL, one module per stage, shared chunks in shaders/common.js
//
// PIXEL VOLUMES ("lonchas") in one paragraph. A volume is a STACK OF FLAT PIXEL-ART LAYERS parallel to the screen;
// nothing is ray cast or embossed. A SpriteData with heights (sd.relief, see setRelief in src/art/spritedata.js)
// gives every opaque texel a face level f = round(height / engine.volumes.step); the sprite is drawn as slices
// k = 0 .. N-1, slice k holding the texels with f >= k, at world depth
//     layer.z + sprite.dz  -  k * step * sprite.scale * sprite.relief / p(layer.z)
// (one texel of height is as deep as one texel is wide, on any layer). A texel shows its own colour on the slice
// of its own level (FACE) and a darker, matte side colour (x volumes.sideTint) on the slices below it (CORE), which
// only peek out where the slices in front slide off. Each slice is an ordinary flat instance: true perspective, its own
// depth in the G-buffer, lit there, and nearer slices throw screen-space contact shadows on farther ones. Parts
// that stand off by more than a dozen texels (balconies, signs on brackets, foliage clumps) are separate sprites
// with their own dz; sprite.gap pulls the flat layers of ONE stack apart (cut-paper cards with air between them,
// each keeping its own thickness), like the global exploded drawing but without touching dz. Sprites of a layer draw sorted by dz (far first), then order, then insertion; the slices of
// one sprite draw far to near in one piece - so a part must sit at or in front of the surface it overlaps.
//
// DESTRUCTION (API for later stages; nothing here is O(scene) per call):
//   carve a hole     edit tex.data in place: albedo alpha = 0 removes texels from every slice at once, lowering
//                    normal.A makes a crater (the texel leaves the upper slices), colours scorch freely. Then
//                    engine.updateTexture(tex, tex.data, { x, y, w, h }): only that rectangle (plus a 2-texel rim of
//                    the relief map) is re-uploaded and the slice boxes of the touched frames are rebuilt lazily.
//                    Give every destructible instance its OWN SpriteData (createSpriteData + copy): instances
//                    that share a SpriteData share its pixels.
//   spawn debris     layer.add(pieceSpriteData, { x, y, dz, rot, caster: -1 }) per piece - O(1); pieces are small
//                    stacks of 1-3 slices; pieces of one sheet (frames) batch into one draw call per layer while
//                    they are consecutive in the layer's order (same dz / order => insertion order). Move them by
//                    mutating the live sprite fields; layer.remove(sprite) is O(1).
//   cost             see engine.stats.lonchas (instances per frame) and engine.measureVolumes() (overdraw).

import { CAM_D, ASPECT_MIN, ASPECT_MAX } from '../constants.js';
import { validateSpriteData, RELIEF_SCALE } from '../art/spritedata.js';
import { createGLX } from './glx.js';
import { createCamera, worldToFrame, frameToWorld, viewHeight } from './camera.js';
import { Scene } from './scene.js';
import { createRenderer, DEBUG_VIEWS } from './renderer.js';
import { solveLens, lensForward, lensInverse } from './lens.js';
import { installAtmosphere } from './atmos.js';
import { installUpscale } from './upscale.js';

export { DEBUG_VIEWS };

/**
 * @typedef {Object} SpriteTex  a SpriteData uploaded to the GPU (3 RGBA8 textures, + a relief map when it has heights).
 * @property {number} w  @property {number} h   size in texels
 * @property {import('../art/spritedata.js').SpriteFrame[]|undefined} frames  as given in the SpriteData
 * @property {Object|undefined} meta            as given in the SpriteData
 * @property {import('../art/spritedata.js').SpriteData} data  the source (kept for context restores and edits)
 * @property {WebGLTexture} albedo    sRGB colour premultiplied by alpha, alpha
 * @property {WebGLTexture} normal    (normal x, y, gloss) premultiplied by the albedo alpha, alpha
 * @property {WebGLTexture} emissive  emissive premultiplied by the albedo alpha, alpha
 * @property {boolean} glow           false when no texel is emissive (the shaders then skip the emissive map)
 * @property {{scale:number, max:number}|null} relief  non-null when the SpriteData has heights: texels of height per
 *           unit of normal.A, tallest column in texels
 * @property {WebGLTexture|null} reliefMap  per-texel slice data, RGBA8, NEAREST (layout: header of shaders/gbuffer.js)
 * @property {() => void} ensureMips  generate mipmaps once (ground / wall tiles)
 * @property {() => void} update      re-upload everything after the SpriteData buffers were modified
 */

/** Quality presets. scale = render resolution relative to css px x dpr. maxSlices is copied to engine.volumes.
 *  maxLights = the light budget of a frame (renderer.js cullLights; 0 = every light). */
const QUALITY = {
  low: { name: 'low', scale: 0.6, maxLights: 40, maskWidth: 1024, shadows: true, maxSlices: 12, contactShadows: false, contactSteps: 6, contactLength: 20, contactThickness: 12, ssrSteps: 10, volSteps: 8, volShadows: false, bloomLevels: 4, dof: false },
  medium: { name: 'medium', scale: 0.8, maxLights: 64, maskWidth: 1280, shadows: true, maxSlices: 24, contactShadows: true, contactSteps: 8, contactLength: 22, contactThickness: 12, ssrSteps: 16, volSteps: 12, volShadows: true, bloomLevels: 5, dof: true },
  high: { name: 'high', scale: 1.0, maxLights: 0, maskWidth: 1536, shadows: true, maxSlices: 40, contactShadows: true, contactSteps: 12, contactLength: 24, contactThickness: 12, ssrSteps: 24, volSteps: 16, volShadows: true, bloomLevels: 6, dof: true },
};

/** Largest INTERNAL picture the engine will draw (px, before the lens margins), and largest canvas backing size. */
const MAX_W = 2560, MAX_H = 1600;
const MAX_CW = 3840, MAX_CH = 2400;

/** autoQuality: the internal resolution steps (x quality.scale), from the top */
const AUTO_STEPS = [1, 0.9, 0.8, 0.7, 0.6, 0.5];
const LOWER = { high: 'medium', medium: 'low' };

function userError(message, userMessage) {
  const e = new Error(message);
  e.userMessage = userMessage;
  return e;
}

/**
 * Create the engine on a canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {Object} [opts]
 * @param {'low'|'medium'|'high'} [opts.quality='high']
 * @returns {Object} engine - see the properties documented below
 * @throws {Error} with a friendly Spanish .userMessage when WebGL2 or EXT_color_buffer_float is missing
 */
export function createEngine(canvas, opts = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: false, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance',
  });
  if (!gl) {
    throw userError('WebGL2 is not available',
      'Tu navegador o tu tarjeta gráfica no soportan WebGL2, que AZAHAR necesita para dibujar. Prueba con una versión reciente de Chrome, Firefox o Safari.');
  }
  if (!gl.getExtension('EXT_color_buffer_float')) {
    throw userError('EXT_color_buffer_float is not available',
      'Tu dispositivo no puede dibujar en texturas de alto rango (EXT_color_buffer_float), que AZAHAR necesita para su iluminación. Prueba con otro navegador o dispositivo.');
  }
  gl.getExtension('OES_texture_float_linear');
  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);

  const glx = createGLX(gl);
  /** @type {Set<SpriteTex>} */
  const textures = new Set();
  const texOf = new WeakMap();
  let scratch = new Uint8Array(4096);
  let mins = new Uint8Array(4096);
  let codes = new Int16Array(4096), solids = new Uint8Array(4096);   // buildRelief's window (grown on demand)
  let cssW = canvas.clientWidth || 640, cssH = canvas.clientHeight || 360, dpr = 1;
  let lost = false;
  const tmp = { x: 0, y: 0 };
  const lensTmp = {};
  // the lens of the current camera as the next frame will draw it (the fit zoom depends on the margins)
  function lensNow() {
    const cam = engine.camera, F = engine.renderer.frame;
    const h0 = viewHeight(cam) / 2, w0 = h0 * cam.aspect;
    const safe = 2.5 * 2 * h0 / Math.max(F.outH, 1);
    return solveLens(cam, w0, h0, w0 * F.w / Math.max(F.outW, 1) - safe, h0 * F.h / Math.max(F.outH, 1) - safe, lensTmp);
  }

  // ---- autoQuality (see engine.autoQuality): frame-to-frame times of the draws, the GPU time of each frame (a timer
  //      query round engine.draw, read a few frames later), and the step of the internal resolution
  const auto = { scale: 1, step: 0, ext: undefined, pool: [], busy: [], gpu: 0, dt: 0, last: 0, slowT: 0, fastT: 0, wait: 0 };
  function autoStep(d) {
    auto.slowT = 0; auto.fastT = 0; auto.dt = 0; auto.wait = 2000;
    let i = auto.step + d;
    if (i < 0) return;
    if (i >= AUTO_STEPS.length && auto.step < AUTO_STEPS.length - 1) i = AUTO_STEPS.length - 1;   // the last step first
    if (i >= AUTO_STEPS.length) {
      // below the last step: the next lighter preset, at about the same number of pixels
      const name = LOWER[engine.quality.name];
      if (!name) return;
      const eff = engine.quality.scale * auto.scale, q = QUALITY[name];
      engine.quality = { ...q };
      engine.volumes.maxSlices = q.maxSlices;
      let best = 0;
      AUTO_STEPS.forEach((s, j) => { if (Math.abs(s * q.scale - eff) < Math.abs(AUTO_STEPS[best] * q.scale - eff)) best = j; });
      auto.step = best;
    } else auto.step = i;
    auto.scale = AUTO_STEPS[auto.step];
    engine.stats.autoScale = auto.scale;
    engine.resize(cssW, cssH, dpr);
  }
  function autoTick(now) {
    const dt = now - auto.last;
    auto.last = now;
    if (!(dt > 0) || dt > 120) return;                        // the first frame, a stall, a hidden tab
    if (auto.wait > 0) { auto.wait -= dt; return; }            // after a change: the resize settles first
    auto.dt = auto.dt ? auto.dt + (dt - auto.dt) * 0.08 : dt;
    const budget = 1000 / Math.max(10, engine.autoTarget || 60), gpu = auto.ext ? auto.gpu : -1;
    // slow: frames come late (and the GPU is busy enough that fewer pixels can help), or the GPU eats the budget
    const late = auto.dt > budget * 1.12 && (gpu < 0 || gpu > budget * 0.6);
    const slow = late || gpu > budget * 0.92;
    const light = gpu > 0 && gpu < budget * 0.6 && auto.dt < budget * 1.06;
    auto.slowT = slow ? auto.slowT + dt : 0;
    auto.fastT = light ? auto.fastT + dt : 0;
    // far over the budget: sooner, and as many steps (up to 3) as the pixels to shed say (they go as the square of the
    // scale), so a slow machine finds its resolution in one or two changes - each change resizes the targets: a hitch
    const over = gpu > 0 ? gpu / (budget * 0.85) : auto.dt / budget;
    if (auto.slowT > (over > 1.3 ? 600 : 1500)) {
      const want = auto.scale / Math.sqrt(Math.max(over, 1));
      let n = 1;
      while (n < 3 && auto.step + n < AUTO_STEPS.length && AUTO_STEPS[auto.step + n] > want) n++;
      autoStep(n);
    } else if (auto.fastT > 5000 && auto.step > 0) autoStep(-1);
  }
  function autoBegin(now) {
    autoTick(now);
    if (auto.ext === undefined) auto.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') || null;
    const X = auto.ext;
    if (!X) return null;
    if (auto.busy.length && gl.getParameter(X.GPU_DISJOINT_EXT)) { auto.pool.push(...auto.busy); auto.busy.length = 0; }
    while (auto.busy.length && gl.getQueryParameter(auto.busy[0], gl.QUERY_RESULT_AVAILABLE)) {
      const done = auto.busy.shift();
      const ms = gl.getQueryParameter(done, gl.QUERY_RESULT) / 1e6;
      auto.gpu = auto.gpu ? auto.gpu + (ms - auto.gpu) * 0.1 : ms;
      engine.stats.gpuMs = auto.gpu;
      auto.pool.push(done);
    }
    if (auto.busy.length > 4) return null;                     // the GPU is far behind: skip this frame
    const qq = auto.pool.pop() || gl.createQuery();
    gl.beginQuery(X.TIME_ELAPSED_EXT, qq);
    auto.busy.push(qq);
    return qq;
  }

  function setParams(filter) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  // Send the rectangle (x, y, w, h) of `src` (a full-size RGBA buffer of the sprite) to a texture; `alpha` (the
  // albedo buffer) premultiplies it, or null sends the bytes as they are. full = (re)allocate the whole texture;
  // else it goes to (ox + x, oy + y) of the texture (ox, oy: where a texture page holds the sprite).
  function sendRect(target, src, alpha, W, x, y, w, h, full, filter, ox = 0, oy = 0) {
    const n = w * h * 4;
    if (scratch.length < n) scratch = new Uint8Array(n);
    const view = scratch.subarray(0, n);
    let o = 0;
    for (let yy = y; yy < y + h; yy++) {
      let i = (yy * W + x) * 4;
      for (let xx = 0; xx < w; xx++, i += 4, o += 4) {
        if (!alpha) { view[o] = src[i]; view[o + 1] = src[i + 1]; view[o + 2] = src[i + 2]; view[o + 3] = src[i + 3]; continue; }
        const a = alpha[i + 3];
        if (a === 255) { view[o] = src[i]; view[o + 1] = src[i + 1]; view[o + 2] = src[i + 2]; }
        else if (a === 0) { view[o] = 0; view[o + 1] = 0; view[o + 2] = 0; }
        else { const k = a / 255; view[o] = src[i] * k + 0.5; view[o + 1] = src[i + 1] * k + 0.5; view[o + 2] = src[i + 2] * k + 0.5; }
        view[o + 3] = a;
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, target);
    if (full) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, view); setParams(filter); }
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, ox + x, oy + y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, view);
  }

  // ---- TEXTURE PAGES. A layer draws one call per run of consecutive sprites that share a texture, and most small
  //      things come with a texture of their own (the things of a room, a stall's wares, a vehicle, the copies
  //      destruction makes): one call each, and on ANGLE / D3D11 a call that changes textures costs several
  //      microseconds of the GPU's time. So the first time a small texture is drawn as a sprite it moves into a
  //      shared PAGE (2048 x 2048, shelf packed, 2 texels of clear border; its own GL textures are freed): tex.ox /
  //      tex.oy say where, spritelist.js adds them to the frame rectangles it sends, and consecutive sprites of one
  //      page batch together whatever SpriteData they come from. tex.data, tex.frames, w / h stay the sprite's own.
  //      Planes (grounds, walls: mipmaps, REPEAT) never stay in a page: ensureMips takes a texture back out.
  const PAD = 2, PACK_MAX = 1024, PACK_AREA = 1 << 19;
  const PAGE = Math.min(2048, maxTex);
  let pages = [];
  function newPage() {
    const pg = { albedo: null, normal: null, emissive: null, relief: null, shelves: [], top: 0 };
    // (it may run in the middle of a pass: the active unit and its texture come back after)
    const unit = gl.getParameter(gl.ACTIVE_TEXTURE), keep = gl.getParameter(gl.TEXTURE_BINDING_2D);
    for (const k of ['albedo', 'normal', 'emissive', 'relief']) {
      pg[k] = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, pg[k]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, PAGE, PAGE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);   // all zero
      setParams(k === 'relief' ? gl.NEAREST : gl.LINEAR);
    }
    gl.activeTexture(unit);
    gl.bindTexture(gl.TEXTURE_2D, keep);
    pages.push(pg);
    return pg;
  }
  function pageSpot(w, h) {
    const W = w + 2 * PAD, H = h + 2 * PAD;
    for (let pass = 0; pass < 2; pass++) {
      const list = pass === 0 ? pages : [newPage()];
      for (const pg of list) {
        for (const sh of pg.shelves) {
          if (sh.h >= H && sh.h <= H * 1.5 + 8 && sh.x + W <= PAGE) { sh.x += W; return { pg, x: sh.x - W + PAD, y: sh.y + PAD }; }
        }
        if (pg.top + H <= PAGE) { pg.shelves.push({ y: pg.top, h: H, x: W }); pg.top += H; return { pg, x: PAD, y: pg.top - H + PAD }; }
      }
    }
    return null;
  }
  const packable = (tex) => tex.w <= PACK_MAX && tex.h <= PACK_MAX && tex.w * tex.h <= PACK_AREA;
  let readFb = null, drawFb = null;
  // move a texture into a page: its uploaded maps are copied on the GPU (no CPU work at the moment it first shows)
  function packTex(tex) {
    tex._pack = null;
    if (lost || tex._mips || tex._page) return;
    const spot = pageSpot(tex.w, tex.h);
    if (!spot) return;
    const pg = spot.pg, own = [tex.albedo, tex.normal, tex.emissive, tex.reliefMap], into = [pg.albedo, pg.normal, pg.emissive, pg.relief];
    if (!readFb) { readFb = gl.createFramebuffer(); drawFb = gl.createFramebuffer(); }
    // it may run in the middle of a pass (a forward list meets a new texture): the pass's state comes back after
    const keepDraw = gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), keepRead = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING);
    const keepScissor = gl.isEnabled(gl.SCISSOR_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, readFb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, drawFb);
    for (let i = 0; i < 4; i++) {
      if (!own[i]) continue;
      gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, own[i], 0);
      gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, into[i], 0);
      gl.blitFramebuffer(0, 0, tex.w, tex.h, spot.x, spot.y, spot.x + tex.w, spot.y + tex.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, keepDraw);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, keepRead);
    if (keepScissor) gl.enable(gl.SCISSOR_TEST);
    tex._page = pg; tex.ox = spot.x; tex.oy = spot.y;
    tex.albedo = pg.albedo; tex.normal = pg.normal; tex.emissive = pg.emissive; tex.reliefMap = pg.relief;
    for (const t of own) if (t) gl.deleteTexture(t);
  }

  // (Re)compute the relief map (layout: header of shaders/gbuffer.js) of the texels in [x0, x1) x [y0, y1) grown by
  // two texels (their neighbourhood minima depend on the edited ones), frame by frame, and mark the slice tables of
  // the touched frames stale. Returns the tallest height code found.
  function buildRelief(tex, x0, y0, x1, y1) {
    const sd = tex.data, W = sd.w, A = sd.albedo, Nm = sd.normal, out = tex._relief;
    let tallest = 0;
    for (const fr of tex._frames) {
      const fx0 = fr.x, fy0 = fr.y, fx1 = fr.x + fr.w, fy1 = fr.y + fr.h;
      const ax0 = Math.max(x0 - 2, fx0), ay0 = Math.max(y0 - 2, fy0), ax1 = Math.min(x1 + 2, fx1), ay1 = Math.min(y1 + 2, fy1);
      if (ax0 >= ax1 || ay0 >= ay1) continue;
      fr._scanned = false;
      // the window [ax0 - 2, ax1 + 2) x [ay0 - 2, ay1 + 2): height code of every texel (-1 outside the frame) and
      // its "solid" code (0 unless fully opaque; 0 outside the frame), read once into flat arrays
      const rw = ax1 - ax0, rh = ay1 - ay0 + 4, cw = rw + 4, o5 = rw * rh;
      if (codes.length < cw * rh) { codes = new Int16Array(cw * rh * 2); solids = new Uint8Array(cw * rh * 2); }
      for (let j = 0; j < rh; j++) {
        const y = ay0 - 2 + j, inY = y >= fy0 && y < fy1;
        let q = j * cw;
        for (let i = 0; i < cw; i++, q++) {
          const x = ax0 - 2 + i;
          if (!inY || x < fx0 || x >= fx1) { codes[q] = -1; solids[q] = 0; continue; }
          const k = (y * W + x) * 4, a = A[k + 3];
          codes[q] = a === 0 ? 0 : Nm[k + 3];
          solids[q] = a === 255 ? Nm[k + 3] : 0;
        }
      }
      // separable minima: rows ay0 - 2 .. ay1 + 1 first (3 and 5 wide), then columns
      if (mins.length < o5 * 2) mins = new Uint8Array(o5 * 2);
      for (let j = 0; j < rh; j++) {
        const y = ay0 - 2 + j;
        const inside = y >= fy0 && y < fy1;
        const r = j * cw + 2;
        for (let i = 0; i < rw; i++) {
          let m3 = 0, m5 = 0;
          if (inside) {
            const q = r + i;
            m3 = Math.min(solids[q - 1], solids[q], solids[q + 1]);
            m5 = m3 === 0 ? 0 : Math.min(m3, solids[q - 2], solids[q + 2]);
          }
          mins[j * rw + i] = m3; mins[o5 + j * rw + i] = m5;
        }
      }
      for (let y = ay0; y < ay1; y++) {
        const j = y - ay0 + 2;
        let o = (y * W + ax0) * 4;
        for (let x = ax0; x < ax1; x++, o += 4) {
          const i = j * rw + (x - ax0);
          const q = j * cw + (x - ax0) + 2;
          const t = codes[q];
          const b = (codes[q - 1] === t ? 1 : 0) | (codes[q + 1] === t ? 2 : 0) | (codes[q - cw] === t ? 4 : 0) | (codes[q + cw] === t ? 8 : 0)
            | (codes[q - cw - 1] === t ? 16 : 0) | (codes[q - cw + 1] === t ? 32 : 0) | (codes[q + cw - 1] === t ? 64 : 0) | (codes[q + cw + 1] === t ? 128 : 0);
          out[o] = t;
          out[o + 1] = Math.min(mins[i - rw], mins[i], mins[i + rw]);
          out[o + 2] = b;
          out[o + 3] = Math.min(mins[o5 + i - 2 * rw], mins[o5 + i - rw], mins[o5 + i], mins[o5 + i + rw], mins[o5 + i + 2 * rw]);
          if (t > tallest) tallest = t;
        }
      }
    }
    return tallest;
  }

  // Upload the rectangle of every map of a texture (full = allocate; else texSubImage2D).
  function upload(tex, x, y, w, h, full) {
    const sd = tex.data, pk = !!tex._page, ox = tex.ox, oy = tex.oy, own = full && !pk;   // pk: lives in a page
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    sendRect(tex.albedo, sd.albedo, sd.albedo, sd.w, x, y, w, h, own, gl.LINEAR, ox, oy);
    sendRect(tex.normal, sd.normal, sd.albedo, sd.w, x, y, w, h, own, gl.LINEAR, ox, oy);
    sendRect(tex.emissive, sd.emissive, sd.albedo, sd.w, x, y, w, h, own, gl.LINEAR, ox, oy);
    if (tex._mips) for (const t of [tex.albedo, tex.normal, tex.emissive]) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); }
    // does anything glow? (an exact answer on full uploads; partial ones can only switch it on)
    let glow = false;
    const E = sd.emissive, Al = sd.albedo;
    for (let yy = y; yy < y + h && !glow; yy++) {
      let i = (yy * sd.w + x) * 4;
      for (let xx = 0; xx < w; xx++, i += 4) if ((E[i] | E[i + 1] | E[i + 2]) !== 0 && Al[i + 3] !== 0) { glow = true; break; }
    }
    tex.glow = full ? glow : (tex.glow || glow);
    if (sd.relief) {
      let fresh = false;
      if (!tex._relief) {
        tex._relief = new Uint8Array(sd.w * sd.h * 4);
        tex.relief = { scale: sd.relief.scale > 0 ? sd.relief.scale : RELIEF_SCALE, max: 0 };
        fresh = true;
      }
      if (!tex.reliefMap) { tex.reliefMap = gl.createTexture(); fresh = true; }
      if (full || fresh) { x = 0; y = 0; w = sd.w; h = sd.h; }
      const top = buildRelief(tex, x, y, x + w, y + h) * tex.relief.scale;
      tex.relief.max = full || fresh ? top : Math.max(tex.relief.max, top);
      const rx = Math.max(0, x - 2), ry = Math.max(0, y - 2);
      const rw = Math.min(sd.w, x + w + 2) - rx, rh = Math.min(sd.h, y + h + 2) - ry;
      sendRect(tex.reliefMap, tex._relief, null, sd.w, rx, ry, rw, rh, (full || fresh) && !pk, gl.NEAREST, ox, oy);
    }
  }

  // own GL textures for a texture (at creation, after a context restore, out of a page); small ones move into a page
  // the first time they are drawn as sprites (spritelist.js calls tex._pack)
  function createGLTextures(tex) {
    tex._page = null; tex.ox = 0; tex.oy = 0;
    tex.albedo = gl.createTexture();
    tex.normal = gl.createTexture();
    tex.emissive = gl.createTexture();
    tex.reliefMap = null;
    upload(tex, 0, 0, tex.w, tex.h, true);
    tex._pack = !tex._mips && packable(tex) ? () => packTex(tex) : null;
  }

  /**
   * Upload a SpriteData (3 maps, plus the relief map when sd.relief is set) and return its GPU handle. Cached: the
   * same SpriteData object always returns the same SpriteTex. NOTE: all three maps are premultiplied by the albedo
   * alpha on upload (a no-op for hard-edged art with alpha 0 / 255), i.e. intermediate alpha is read as STRAIGHT
   * alpha, like canvas ImageData.
   * @param {import('../art/spritedata.js').SpriteData | SpriteTex | {toSprite: Function}} src
   * @returns {SpriteTex}
   */
  function createTexture(src) {
    if (src && src._isSpriteTex) return src;
    if (src && typeof src.toSprite === 'function') src = src.toSprite();
    let tex = src && texOf.get(src);
    if (tex) return tex;
    validateSpriteData(src, 'engine.createTexture');
    if (src.w > maxTex || src.h > maxTex) throw new Error(`engine.createTexture: ${src.w}x${src.h} exceeds the GPU limit of ${maxTex} px`);
    // per frame: cmax / _codes / _scanned / _levels are the slice tables kept by spritelist.js
    const frames = (src.frames && src.frames.length ? src.frames : [{ x: 0, y: 0, w: src.w, h: src.h }])
      .map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h, ax: f.ax || 0, ay: f.ay || 0, cmax: 0, _codes: null, _scanned: false, _levels: [] }));
    tex = {
      _isSpriteTex: true, _mips: false, _frames: frames, _relief: null, _page: null, _pack: null,
      w: src.w, h: src.h, frames: src.frames, meta: src.meta, data: src,
      albedo: null, normal: null, emissive: null, glow: false, relief: null, reliefMap: null,
      /** where its texels sit in the GL textures (a texture page, see packTex; 0, 0 = textures of its own) */
      ox: 0, oy: 0,
      ensureMips() {
        if (tex._mips) return;
        if (tex._page) createGLTextures(tex);            // a plane: out of its page (mipmaps, REPEAT)
        tex._pack = null;
        tex._mips = true;
        for (const t of [tex.albedo, tex.normal, tex.emissive]) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); }
      },
      update() { if (!lost) upload(tex, 0, 0, tex.w, tex.h, true); },
    };
    createGLTextures(tex);
    textures.add(tex);
    texOf.set(src, tex);
    return tex;
  }

  /**
   * Re-upload a dirty rectangle of a texture after its SpriteData was edited on the CPU (colours, alpha, heights):
   * the change shows on the next frame, in every slice of every sprite that uses the texture. Cost: the
   * rectangle's texels x 4 maps (texSubImage2D) plus one scan of the touched frames when they are next drawn
   * (their slice boxes) - this is the call a destruction system makes after carving (see the header of this file).
   * @param {SpriteTex} tex
   * @param {import('../art/spritedata.js').SpriteData} [spriteData=tex.data]  usually tex.data edited in place; another
   *        SpriteData of the same size replaces the source (sd.relief may be newly set, never removed)
   * @param {{x:number, y:number, w:number, h:number}} [rect]  texels, top-left origin; default = everything
   */
  function updateTexture(tex, spriteData, rect) {
    if (spriteData && spriteData !== tex.data) {
      validateSpriteData(spriteData, 'engine.updateTexture');
      if (spriteData.w !== tex.w || spriteData.h !== tex.h) throw new Error('engine.updateTexture: the SpriteData must keep the size of the texture');
      texOf.delete(tex.data);
      tex.data = spriteData;
      texOf.set(spriteData, tex);
    }
    if (lost) return;                                    // the restore handler uploads tex.data again
    if (!rect) { upload(tex, 0, 0, tex.w, tex.h, true); return; }
    const x = Math.max(0, Math.floor(rect.x)), y = Math.max(0, Math.floor(rect.y));
    const w = Math.min(tex.w, Math.ceil(rect.x + rect.w)) - x, h = Math.min(tex.h, Math.ceil(rect.y + rect.h)) - y;
    if (w > 0 && h > 0) upload(tex, x, y, w, h, false);
  }

  const engine = {
    /** @type {WebGL2RenderingContext} */ gl,
    /** @type {HTMLCanvasElement} */ canvas,
    /** the glx toolbox of this context (see glx.js) */
    glx,
    /** @type {import('./camera.js').Camera} live: { x, y, zoom, shiftY, aspect } (aspect is written by resize) */
    camera: createCamera(),
    /** @type {Scene} */
    scene: new Scene(createTexture),
    /** current debug view: one of DEBUG_VIEWS ('final' = normal output). Unknown names show 'final'. */
    debugView: 'final',
    /** refreshed every frame. sprites = sprites drawn into the G-buffer, lonchas = the instances they became
     *  (flat sprites count 1, stacks their slices), stacks = sprites drawn as stacks, frameMs = CPU time of the
     *  last engine.draw (not GPU time). width / height = the INTERNAL picture (before the lens margins), canvasW /
     *  canvasH = the canvas backing store it is upscaled to (upscale.js); gpuMs = GPU time of a frame and autoScale =
     *  the step of autoQuality (both only while autoQuality is on). */
    stats: { drawCalls: 0, sprites: 0, lonchas: 0, stacks: 0, casters: 0, lights: 0, frameMs: 0, width: 0, height: 0, canvasW: 0, canvasH: 0, gpuMs: 0, autoScale: 1 },
    /**
     * The INTERNAL RESOLUTION and its upscaler (live; call engine.resize - or engine.setDisplay - after a change):
     *   height     internal picture height in px at quality.scale 1 (its width follows the aspect of the canvas);
     *              0 = native: the canvas's own pixels (the default: dev pages draw as they always did)
     *   upscaler   'fsr' (FSR 1: EASU + RCAS) | 'bicubic' (Catmull-Rom), see upscale.js
     *   sharpness  0..1, RCAS while upscaling (0 = none)
     * The canvas backing store is always the native size of its CSS box (x dpr, up to 3840 x 2400), so a lower
     * internal resolution (a fixed height, a quality preset, autoQuality) is upscaled by the last pass, never by the
     * browser. The fixed FORMAT (16:9 letterbox, full screen) is the host's job: see display.js.
     */
    display: { height: 0, upscaler: 'fsr', sharpness: 0.5 },
    /** live quality settings (a copy of the preset): { name, scale, maskWidth, shadows, maxSlices (applied to
     *  engine.volumes by setQuality), contactShadows, contactSteps (ray steps per light and pixel), contactLength /
     *  contactThickness (layer px), contactStrength (0..1, default 0.8), ssrSteps, volSteps, volShadows,
     *  bloomLevels, dof } */
    quality: { ...QUALITY.high },
    /**
     * PIXEL VOLUMES, live:
     *   enabled    false = every sprite is one flat instance (dz still applies)
     *   step       slice spacing in texels of height (default 1); per sprite: sprite.step
     *   maxSlices  most slices of one sprite; taller stacks get a larger spacing (set by the quality preset)
     *   bump       factor on the authored normal.xy of EVERY sprite (default 0.25: almost flat faces, no embossed
     *              look; 0 = perfectly flat); per sprite: sprite.bump multiplies it
     *   sideTint   colour factor of CORE texels (the sides of a volume)      sideGlow  their emissive factor
     *              (sides are always matte: gloss 0, and they face sideways for the lights)
     *   explode   the exploded drawing (default 1 = off): multiplies every dz and the height of every FACE, so the
     *              flat layers are pulled apart and can be seen. Above 1 the slices under a face (the side of that
     *              layer) stay packed behind it: every layer keeps its own thickness and gaps open up between the
     *              layers. Below 1 it simply scales all depths (0 = everything flat on its layer plane).
     *              Per sprite: sprite.gap opens the same gaps for one sprite only and leaves its dz alone
     *              (factor explode x (1 + gap); see scene.js and piece.gap in src/art/city/core.js)
     */
    volumes: { enabled: true, step: 1, maxSlices: QUALITY.high.maxSlices, bump: 0.25, sideTint: [0.50, 0.48, 0.58], sideGlow: 0.5, explode: 1 },
    /**
     * true: the engine holds autoTarget fps on its own (needs engine.draw driven by requestAnimationFrame): it lowers
     * the internal resolution in steps (AUTO_STEPS x quality.scale; upscaled, the format never changes) when frames
     * come late or the GPU time of a frame (EXT_disjoint_timer_query_webgl2, where the browser has it) eats the
     * budget, for 1.5 s on end (far over it: 0.6 s, and up to 3 steps at once); below the last step it drops the
     * quality preset (high -> medium -> low, whose light budgets are smaller: quality.maxLights). It climbs back
     * a step after 5 s with the GPU under 60 % of the budget. At most one change every 2 s (a change resizes the
     * targets). Off by default (captures and tools draw by hand).
     */
    autoQuality: false,
    /** frames per second autoQuality holds */
    autoTarget: 60,
    /** look parameters, plain tweakable numbers. exposure: linear gain before the tonemap; rim / specular: global
     *  multipliers of the lights' rim and specular terms. Stage E2 adds bloom, grain, vignette, grade ... */
    post: { exposure: 1.0, rim: 1.0, specular: 1.0 },
    createTexture,
    updateTexture,
    /** the renderer (passes, targets, shared uniform helpers) - see renderer.js */
    renderer: null,

    /**
     * Size the canvas backing store and every render target. Also sets canvas.style.width / height to the CSS size.
     * canvas backing = css size x dpr (clamped to 3840 x 2400); internal picture = display.height (0: the canvas
     * height) x quality.scale x the autoQuality step, at the aspect of the CSS box, clamped to 2560 x 1600; the last
     * pass upscales it to the canvas (upscale.js). camera.aspect = cssWidth / cssHeight (the host keeps it inside
     * ASPECT_MIN..ASPECT_MAX by letterboxing the canvas: display.js).
     * @param {number} cssWidth  CSS px
     * @param {number} cssHeight CSS px
     * @param {number} [devicePixelRatio=1]
     */
    resize(cssWidth, cssHeight, devicePixelRatio = 1) {
      cssW = Math.max(1, cssWidth); cssH = Math.max(1, cssHeight); dpr = Math.max(0.1, devicePixelRatio || 1);
      let cw = cssW * dpr, ch = cssH * dpr;
      const kc = Math.min(1, MAX_CW / cw, MAX_CH / ch);
      cw = Math.max(16, Math.round(cw * kc)); ch = Math.max(16, Math.round(ch * kc));
      const D = engine.display;
      // (a fixed height above the canvas's own is the canvas's: no supersampling, and the steps below it still count)
      let h = (D.height > 0 ? Math.min(D.height, ch) : ch) * engine.quality.scale * auto.scale, w = h * cssW / cssH;
      const k = Math.min(1, MAX_W / w, MAX_H / h);
      w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k));
      if (canvas.width !== cw) canvas.width = cw;
      if (canvas.height !== ch) canvas.height = ch;
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
      engine.camera.aspect = cssW / cssH;
      const st = engine.stats;
      st.width = w; st.height = h; st.canvasW = cw; st.canvasH = ch;
      if (!lost) engine.renderer.resize(w, h);
    },

    /**
     * Change the internal resolution / upscaler (any subset of engine.display) and resize.
     * @param {{height?: number, upscaler?: 'fsr'|'bicubic', sharpness?: number}} o
     */
    setDisplay(o = {}) {
      const D = engine.display;
      if (o.height !== undefined && isFinite(+o.height)) D.height = Math.max(0, +o.height);
      if (o.upscaler) D.upscaler = o.upscaler;
      if (o.sharpness !== undefined && isFinite(+o.sharpness)) D.sharpness = Math.min(1, Math.max(0, +o.sharpness));
      engine.resize(cssW, cssH, dpr);
    },

    /**
     * Run the scene (flicker drivers, onUpdate callbacks) without drawing.
     * @param {number} timeSeconds @param {number} dtSeconds
     */
    update(timeSeconds, dtSeconds) { engine.scene.update(timeSeconds, dtSeconds); },

    /**
     * Draw one frame for the given time without running the scene callbacks. All procedural animation in the
     * shaders is a pure function of this time. Does nothing while the WebGL context is lost.
     * @param {number} timeSeconds
     */
    draw(timeSeconds) {
      if (lost) return;
      const t0 = performance.now();
      const q = engine.autoQuality ? autoBegin(t0) : null;
      engine.renderer.draw(timeSeconds);
      if (q) gl.endQuery(auto.ext.TIME_ELAPSED_EXT);
      engine.stats.frameMs = performance.now() - t0;
    },

    /**
     * update(time, dt) then draw(time).
     * @param {number} timeSeconds  absolute time @param {number} dtSeconds  time since the previous frame
     */
    render(timeSeconds, dtSeconds) {
      engine.scene.update(timeSeconds, dtSeconds);
      engine.draw(timeSeconds);
    },

    /**
     * World point -> CSS px inside the canvas (origin top-left, y down), for HUD anchoring.
     * @param {number} X @param {number} Y @param {number} Z  world
     * @returns {{x:number, y:number, visible:boolean}} a NEW object; visible = in front of the camera and inside the frame
     */
    project(X, Y, Z) {
      const cam = engine.camera;
      let p = worldToFrame(cam, X, Y, Z, tmp);
      const vh = viewHeight(cam), vw = vh * cam.aspect;
      const L = lensNow();
      if (L.on && p > 0 && !lensInverse(L, tmp.x, tmp.y + cam.shiftY, tmp)) p = 0;
      const nx = tmp.x / (vw / 2), ny = tmp.y / (vh / 2);
      return { x: (nx * 0.5 + 0.5) * cssW, y: (0.5 - ny * 0.5) * cssH, visible: p > 0 && Math.abs(nx) <= 1 && Math.abs(ny) <= 1 };
    },

    /**
     * CSS px inside the canvas -> world XY on the plane of depth Z (mouse aiming).
     * @param {number} cssX @param {number} cssY  CSS px from the canvas' top-left corner, y down
     * @param {number} [Z=0] world depth of the plane
     * @returns {{x:number, y:number}} a NEW object, world coordinates
     */
    unproject(cssX, cssY, Z = 0) {
      const cam = engine.camera;
      const vh = viewHeight(cam), vw = vh * cam.aspect;
      let fx = (cssX / cssW * 2 - 1) * (vw / 2), fy = (1 - cssY / cssH * 2) * (vh / 2);
      const L = lensNow();
      if (L.on && lensForward(L, fx, fy, tmp)) { fx = tmp.x; fy = tmp.y - cam.shiftY; }
      return frameToWorld(cam, fx, fy, Z, { x: 0, y: 0 });
    },

    /**
     * Apply a quality preset (replaces engine.quality with a copy of it, sets engine.volumes.maxSlices) and resize
     * the targets.
     * @param {'low'|'medium'|'high'} name
     */
    setQuality(name) {
      const q = QUALITY[name] || QUALITY.high;
      engine.quality = { ...q };
      engine.volumes.maxSlices = q.maxSlices;
      engine.resize(cssW, cssH, dpr);
    },

    /**
     * Change only the render resolution scale (0.25..1.5) and resize the targets.
     * @param {number} scale
     */
    setRenderScale(scale) {
      engine.quality.scale = Math.min(1.5, Math.max(0.25, +scale || 1));
      engine.resize(cssW, cssH, dpr);
    },

    /**
     * Measure the cost of the current scene and camera: draws one frame that counts the G-buffer fragments per
     * pixel and reads it back, then draws the normal frame again (slow: tools and tests only).
     * @param {number} [timeSeconds=0]
     * @returns {{sprites:number, stacks:number, lonchas:number, drawCalls:number, pixels:number, fragments:number,
     *            overdraw:number, maxOverdraw:number, sliceFragments:number, coreFragments:number}}
     *   sprites / stacks / lonchas / drawCalls as in engine.stats; the rest as renderer.readVolumeStats
     */
    measureVolumes(timeSeconds = 0) {
      if (lost) return null;
      const r = engine.renderer;
      r.counting = true;
      engine.draw(timeSeconds);
      const s = r.readVolumeStats();
      r.counting = false;
      engine.draw(timeSeconds);
      const st = engine.stats;
      s.sprites = st.sprites; s.stacks = st.stacks; s.lonchas = st.lonchas; s.drawCalls = st.drawCalls;
      return s;
    },

    /**
     * Reserve lens margins now (fractions of the half width / height, see renderer.lens) so that a shot with
     * pitch / roll / fisheye never resizes the targets in the middle. The margins only grow.
     * @param {number} marginX @param {number} marginY
     */
    reserveLens(marginX, marginY = marginX) {
      const lm = engine.renderer.lens;
      lm.marginX = Math.min(lm.maxMargin, Math.max(lm.marginX, marginX));
      lm.marginY = Math.min(lm.maxMargin, Math.max(lm.marginY, marginY));
      if (!lost) engine.renderer.resize(engine.renderer.frame.outW, engine.renderer.frame.outH);
    },

    /** true between webglcontextlost and webglcontextrestored (engine.draw is a no-op meanwhile). */
    isContextLost() { return lost; },
  };

  if (opts.quality && QUALITY[opts.quality]) {
    engine.quality = { ...QUALITY[opts.quality] };
    engine.volumes.maxSlices = engine.quality.maxSlices;
  }
  engine.renderer = createRenderer(engine);
  installAtmosphere(engine);                             // fog, light shafts, reflections, depth of field, bloom, grade
  installUpscale(engine);                                // the internal picture to the canvas: FSR 1 (EASU + RCAS)

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => {
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
    auto.ext = undefined; auto.pool.length = 0; auto.busy.length = 0; auto.gpu = 0;
    pages = []; readFb = null; drawFb = null;            // the textures go back into new pages as they are drawn
    engine.renderer.restore();
    for (const tex of textures) { const m = tex._mips; tex._mips = false; createGLTextures(tex); if (m) tex.ensureMips(); }
    lost = false;
    engine.resize(cssW, cssH, dpr);
  });

  engine.resize(cssW, cssH, 1);
  return engine;
}

/** Clamp a window aspect ratio to the frame limits (helper for hosts that letterbox the canvas). */
export const clampAspect = (a) => Math.min(ASPECT_MAX, Math.max(ASPECT_MIN, a));

/** Re-exported for convenience: distance from the camera to the gameplay plane. */
export { CAM_D };
