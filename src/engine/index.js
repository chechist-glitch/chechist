// AZAHAR engine - public API. HD deferred renderer for layered pixel art (raw WebGL2).
//
//   const engine = createEngine(canvas);
//   engine.resize(cssW, cssH, devicePixelRatio);
//   const layer = engine.scene.addLayer({ name: 'play', z: 0 });
//   const hero = layer.add(spriteData, { x: 100, y: 0, caster: 0 });
//   engine.scene.addLight({ type: 'spot', x: 80, y: 120, z: -14, color: [1, 0.8, 0.5], radius: 260 });
//   function frame(ms) { engine.render(ms / 1000, dt); requestAnimationFrame(frame); }
//
// Coordinates and camera: see src/constants.js and src/engine/camera.js. Source map of the engine:
//   glx.js       WebGL2 toolbox (program cache with readable errors, render targets, fullscreen pass)
//   scene.js     Scene / Layer / sprites / grounds / walls / lights / flicker drivers (pure data)
//   renderer.js  the pass sequence (prepare, gbuffer, casterMask, lighting, resolve) and how to add passes
//   shaders/*    GLSL, one module per stage, shared chunks in shaders/common.js

import { CAM_D, ASPECT_MIN, ASPECT_MAX } from '../constants.js';
import { validateSpriteData } from '../art/spritedata.js';
import { createGLX } from './glx.js';
import { createCamera, worldToFrame, frameToWorld, viewHeight } from './camera.js';
import { Scene } from './scene.js';
import { createRenderer, DEBUG_VIEWS } from './renderer.js';

export { DEBUG_VIEWS };

/**
 * @typedef {Object} SpriteTex  a SpriteData uploaded to the GPU (3 RGBA8 textures).
 * @property {number} w  @property {number} h   size in texels
 * @property {import('../art/spritedata.js').SpriteFrame[]|undefined} frames  as given in the SpriteData
 * @property {Object|undefined} meta            as given in the SpriteData
 * @property {import('../art/spritedata.js').SpriteData} data  the source (kept for context restores)
 * @property {WebGLTexture} albedo    sRGB colour premultiplied by alpha, alpha
 * @property {WebGLTexture} normal    (normal x, y, gloss) premultiplied by the albedo alpha, alpha
 * @property {WebGLTexture} emissive  emissive premultiplied by the albedo alpha, alpha
 * @property {() => void} ensureMips  generate mipmaps once (ground / wall tiles)
 * @property {() => void} update      re-upload after the SpriteData buffers were modified
 */

/** Quality presets. scale = render resolution relative to css px x dpr. */
const QUALITY = {
  low: { name: 'low', scale: 0.6, maskWidth: 1024, shadows: true, ssrSteps: 10, volSteps: 8, volShadows: false, bloomLevels: 4, dof: false },
  medium: { name: 'medium', scale: 0.8, maskWidth: 1280, shadows: true, ssrSteps: 16, volSteps: 12, volShadows: true, bloomLevels: 5, dof: true },
  high: { name: 'high', scale: 1.0, maskWidth: 1536, shadows: true, ssrSteps: 24, volSteps: 16, volShadows: true, bloomLevels: 6, dof: true },
};

/** Largest canvas backing size the engine will allocate (px). */
const MAX_W = 2560, MAX_H = 1600;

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
  let cssW = canvas.clientWidth || 640, cssH = canvas.clientHeight || 360, dpr = 1;
  let lost = false;
  const tmp = { x: 0, y: 0 };

  function upload(tex) {
    const sd = tex.data;
    const n = sd.w * sd.h * 4;
    if (scratch.length < n) scratch = new Uint8Array(n);
    const A = sd.albedo;
    const view = scratch.subarray(0, n);
    const send = (target, src, keepRGB) => {
      for (let i = 0; i < n; i += 4) {
        const a = A[i + 3];
        if (a === 255) { view[i] = src[i]; view[i + 1] = src[i + 1]; view[i + 2] = src[i + 2]; }
        else if (a === 0) { view[i] = 0; view[i + 1] = 0; view[i + 2] = 0; }
        else { const k = a / 255; view[i] = src[i] * k + 0.5; view[i + 1] = src[i + 1] * k + 0.5; view[i + 2] = src[i + 2] * k + 0.5; }
        view[i + 3] = a;
      }
      gl.bindTexture(gl.TEXTURE_2D, target);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, sd.w, sd.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, view);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (tex._mips) gl.generateMipmap(gl.TEXTURE_2D);
    };
    gl.activeTexture(gl.TEXTURE0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    send(tex.albedo, sd.albedo);
    send(tex.normal, sd.normal);
    send(tex.emissive, sd.emissive);
  }

  function createGLTextures(tex) {
    tex.albedo = gl.createTexture();
    tex.normal = gl.createTexture();
    tex.emissive = gl.createTexture();
    upload(tex);
  }

  /**
   * Upload a SpriteData (3 maps) and return its GPU handle. Cached: the same SpriteData object always returns the
   * same SpriteTex. NOTE: all three maps are premultiplied by the albedo alpha on upload (a no-op for hard-edged
   * art with alpha 0 / 255), i.e. intermediate alpha is read as STRAIGHT alpha, like canvas ImageData.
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
    const frames = (src.frames && src.frames.length ? src.frames : [{ x: 0, y: 0, w: src.w, h: src.h }])
      .map((f) => ({ x: f.x, y: f.y, w: f.w, h: f.h, ax: f.ax || 0, ay: f.ay || 0 }));
    tex = {
      _isSpriteTex: true, _mips: false, _frames: frames,
      w: src.w, h: src.h, frames: src.frames, meta: src.meta, data: src,
      albedo: null, normal: null, emissive: null,
      ensureMips() {
        if (tex._mips) return;
        tex._mips = true;
        for (const t of [tex.albedo, tex.normal, tex.emissive]) { gl.bindTexture(gl.TEXTURE_2D, t); gl.generateMipmap(gl.TEXTURE_2D); }
      },
      update() { upload(tex); },
    };
    createGLTextures(tex);
    textures.add(tex);
    texOf.set(src, tex);
    return tex;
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
    /** refreshed every frame. frameMs = CPU time of the last engine.render / draw call (not GPU time). */
    stats: { drawCalls: 0, sprites: 0, casters: 0, lights: 0, frameMs: 0, width: 0, height: 0 },
    /** live quality settings (a copy of the preset): { name, scale, maskWidth, shadows, ssrSteps, volSteps, volShadows, bloomLevels, dof } */
    quality: { ...QUALITY.high },
    /** when true the engine may lower / raise quality.scale to hold the frame rate (stage E2; stored only for now) */
    autoQuality: false,
    /** look parameters, plain tweakable numbers. exposure: linear gain before the tonemap; rim / specular: global
     *  multipliers of the lights' rim and specular terms. Stage E2 adds bloom, grain, vignette, grade ... */
    post: { exposure: 1.0, rim: 1.0, specular: 1.0 },
    createTexture,
    /** the renderer (passes, targets, shared uniform helpers) - see renderer.js */
    renderer: null,

    /**
     * Size the canvas backing store and every render target. Also sets canvas.style.width / height to the CSS size.
     * backing size = css size x dpr x quality.scale, clamped to 2560 x 1600. camera.aspect = cssWidth / cssHeight
     * (the host is responsible for keeping it inside ASPECT_MIN..ASPECT_MAX by letterboxing the canvas).
     * @param {number} cssWidth  CSS px
     * @param {number} cssHeight CSS px
     * @param {number} [devicePixelRatio=1]
     */
    resize(cssWidth, cssHeight, devicePixelRatio = 1) {
      cssW = Math.max(1, cssWidth); cssH = Math.max(1, cssHeight); dpr = Math.max(0.1, devicePixelRatio || 1);
      let w = cssW * dpr * engine.quality.scale, h = cssH * dpr * engine.quality.scale;
      const k = Math.min(1, MAX_W / w, MAX_H / h);
      w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k));
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      canvas.style.width = cssW + 'px';
      canvas.style.height = cssH + 'px';
      engine.camera.aspect = cssW / cssH;
      engine.stats.width = w; engine.stats.height = h;
      if (!lost) engine.renderer.resize(w, h);
    },

    /**
     * Run the scene (flicker drivers, onUpdate callbacks) without drawing.
     * @param {number} timeSeconds @param {number} dtSeconds
     */
    update(timeSeconds, dtSeconds) { engine.scene.update(timeSeconds, dtSeconds); },

    /**
     * Draw one frame for the given time without running the scene callbacks. All procedural animation in the
     * shaders is a pure function of this time.
     * @param {number} timeSeconds
     */
    draw(timeSeconds) {
      if (lost) return;
      const t0 = performance.now();
      engine.renderer.draw(timeSeconds);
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
      const p = worldToFrame(cam, X, Y, Z, tmp);
      const vh = viewHeight(cam), vw = vh * cam.aspect;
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
      const fx = (cssX / cssW * 2 - 1) * (vw / 2), fy = (1 - cssY / cssH * 2) * (vh / 2);
      const o = frameToWorld(cam, fx, fy, Z, { x: 0, y: 0 });
      return o;
    },

    /**
     * Apply a quality preset (replaces engine.quality with a copy of it) and resize the targets.
     * @param {'low'|'medium'|'high'} name
     */
    setQuality(name) {
      const q = QUALITY[name] || QUALITY.high;
      engine.quality = { ...q };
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
  };

  if (opts.quality && QUALITY[opts.quality]) engine.quality = { ...QUALITY[opts.quality] };
  engine.renderer = createRenderer(engine);

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => {
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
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
