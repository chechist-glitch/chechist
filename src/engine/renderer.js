// AZAHAR engine - renderer: an explicit sequence of passes over named render targets.
//
//   prepare        sort drawables + sprites, build the instance lists (CPU), upload them
//   gbuffer        layers, grounds and walls far -> near into targets.gbuffer (RT0..RT3, see shaders/gbuffer.js)
//   casterMask     caster sprites into targets.casterMask (RGBA8, mipmapped, frame enlarged MASK_SCALE x)
//   lighting       ambient + emissive + sky, then one additive scissored quad per light -> targets.sceneHDR
//   resolve        renderer.output (default: sceneHDR) -> canvas (exposure, tonemap, sRGB) or a debug view
//
// ADDING A PASS (stage E2): write  function passFoo(r) { ... }  using r.gl, r.glx, r.frame, r.targets and the
// helpers r.setFrameUniforms / r.setSkyUniforms / r.setShadowUniforms / r.bindGBuffer, create its targets with
// r.addTarget(name, specs, scale) so they follow resizes, and insert it with r.addPass(name, fn, 'resolve')
// (= before the pass called 'resolve'). Point r.output at the texture the resolve pass should show.
// Sprite instance lists for other passes (forward sprites, foreground layers) are built with SpriteList, mode 2,
// or by filtering layers yourself: see prepare().

import { CAM_D, VIEW_H, Z_SKY, FG_Z, CASTER_Z } from '../constants.js';
import { FULLSCREEN_VS } from './glx.js';
import { SPRITE_VS, SPRITE_FS, PLANE_VS, PLANE_FS } from './shaders/gbuffer.js';
import { BASE_FS, LIGHT_FS, RESOLVE_FS } from './shaders/lighting.js';

/** Floats per sprite instance (5 x vec4, see SPRITE_VS). */
export const INSTANCE_FLOATS = 20;
/** The caster mask covers the frame enlarged by this factor around its centre. */
export const MASK_SCALE = 1.5;
/** Debug views of stage E1, in the order the dev entry cycles through them. */
export const DEBUG_VIEWS = ['final', 'albedo', 'normal', 'depth', 'emissive', 'gloss', 'lit', 'flags', 'mask', 'light', 'coverage', 'hdr'];
const DEBUG_MODE = { final: 0, albedo: 1, normal: 2, depth: 3, emissive: 4, gloss: 5, lit: 6, flags: 7, mask: 8, light: 0, coverage: 9, hdr: 10 };

/**
 * A reusable list of sprite instances + draw items (batches of consecutive sprites sharing a layer and a texture,
 * and ground / wall planes in between), in draw order. Zero allocations once warmed up.
 */
export class SpriteList {
  /** @param {WebGL2RenderingContext} gl */
  constructor(gl) {
    this.gl = gl;
    this.data = new Float32Array(INSTANCE_FLOATS * 512);
    /** number of sprite instances */
    this.count = 0;
    /** number of draw items; item i = { kind[i]: 0 sprites | 1 ground | 2 wall, ref[i]: Layer | plane, tex[i], start[i], n[i] } */
    this.items = 0;
    this.kind = []; this.ref = []; this.tex = []; this.start = []; this.n = [];
    this.capacity = 0;
    this.initGL();
  }

  /** (Re)create the GL objects (also after a context restore). */
  initGL() {
    const gl = this.gl;
    this.vao = gl.createVertexArray();
    this.vbo = gl.createBuffer();
    this.capacity = 0;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    for (let k = 0; k < 5; k++) { gl.enableVertexAttribArray(k); gl.vertexAttribDivisor(k, 1); }
    gl.bindVertexArray(null);
  }

  /** Start a new frame. */
  begin() { this.count = 0; this.items = 0; }

  _item(kind, ref, tex, start, n) {
    const i = this.items++;
    this.kind[i] = kind; this.ref[i] = ref; this.tex[i] = tex; this.start[i] = start; this.n[i] = n;
  }

  /** Append a ground (kind 1) or wall (kind 2) as a draw item. */
  addPlane(plane) { this._item(plane._kind, plane, plane.tex, 0, 0); }

  /**
   * Append the visible sprites of a layer (already sorted) as batches.
   * @param {import('./scene.js').Layer} layer
   * @param {Object} F          renderer.frame
   * @param {number} cullScale  1 = cull against the frame, MASK_SCALE = against the caster mask area
   * @param {number} mode       0 = G-buffer sprites (blend 'opaque'), 1 = shadow casters (caster 0..3),
   *                            2 = forward sprites (blend 'add' / 'alpha')
   */
  addLayer(layer, F, cullScale, mode) {
    const sprites = layer.sprites;
    const n = sprites.length;
    if (!n) return;
    const p = CAM_D / (CAM_D + layer.z);
    const cx = F.camX * p, cy = F.camY * p + F.shiftY;
    const hw = F.halfW * cullScale + 2, hh = F.halfH * cullScale + 2;
    const minX = cx - hw, maxX = cx + hw, minY = cy - hh, maxY = cy + hh;
    let curTex = null, start = this.count;
    for (let i = 0; i < n; i++) {
      const s = sprites[i];
      if (!s.visible || s.alpha <= 0) continue;
      if (mode === 0) { if (s.blend !== 'opaque') continue; }
      else if (mode === 1) { if (!(s.caster >= 0 && s.caster <= 3)) continue; }
      else if (s.blend === 'opaque') continue;
      const tex = s.tex;
      const frames = tex._frames;
      let fi = s.frame | 0;
      if (fi < 0) fi = 0; else if (fi >= frames.length) fi = frames.length - 1;
      const fr = frames[fi];
      const ax = s.ax === undefined ? fr.ax : s.ax;
      const ay = s.ay === undefined ? fr.ay : s.ay;
      const sc = s.scale;
      const rot = s.rot;
      if (rot === 0) {
        const l = s.flipX ? s.x - (fr.w - ax) * sc : s.x - ax * sc;
        if (l > maxX || l + fr.w * sc < minX) continue;
        const b = s.y - ay * sc;
        if (b > maxY || b + fr.h * sc < minY) continue;
      } else {
        const rx = Math.max(ax, fr.w - ax), ry = Math.max(ay, fr.h - ay);
        const rad = Math.sqrt(rx * rx + ry * ry) * sc;
        if (s.x - rad > maxX || s.x + rad < minX || s.y - rad > maxY || s.y + rad < minY) continue;
      }
      if (tex !== curTex) {
        if (curTex && this.count > start) this._item(0, layer, curTex, start, this.count - start);
        curTex = tex; start = this.count;
      }
      if ((this.count + 1) * INSTANCE_FLOATS > this.data.length) {
        const bigger = new Float32Array(this.data.length * 2);
        bigger.set(this.data);
        this.data = bigger;
      }
      const d = this.data;
      const o = this.count * INSTANCE_FLOATS;
      d[o] = s.x; d[o + 1] = s.y; d[o + 2] = ax; d[o + 3] = ay;
      d[o + 4] = fr.x; d[o + 5] = fr.y; d[o + 6] = fr.w; d[o + 7] = fr.h;
      if (rot === 0) { d[o + 8] = 1; d[o + 9] = 0; } else { d[o + 8] = Math.cos(rot); d[o + 9] = Math.sin(rot); }
      d[o + 10] = s.flipX ? -sc : sc; d[o + 11] = sc;
      const tint = s.tint;
      d[o + 12] = tint[0]; d[o + 13] = tint[1]; d[o + 14] = tint[2]; d[o + 15] = s.alpha;
      d[o + 16] = s.driver ? s.emissive * s.driver.value : s.emissive;
      d[o + 17] = s.caster; d[o + 18] = s.holo; d[o + 19] = 0;
      this.count++;
    }
    if (curTex && this.count > start) this._item(0, layer, curTex, start, this.count - start);
  }

  /** Send the instance data to the GPU (once per frame, after the list is complete). */
  upload() {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    if (this.capacity < this.data.length) {
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      this.capacity = this.data.length;
    }
    if (this.count) gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * INSTANCE_FLOATS);
  }

  /** Draw the sprite batch of item i with the current program (4-vertex strip, instanced). */
  drawBatch(i) {
    const gl = this.gl;
    const base = this.start[i] * INSTANCE_FLOATS * 4;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    for (let k = 0; k < 5; k++) gl.vertexAttribPointer(k, 4, gl.FLOAT, false, INSTANCE_FLOATS * 4, base + k * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n[i]);
  }
}

const drawsBefore = (a, b) => {
  const za = a._kind === 0 ? a.z : a.z1, zb = b._kind === 0 ? b.z : b.z1;
  if (za !== zb) return za > zb;
  const pa = a._kind !== 0, pb = b._kind !== 0;
  if (pa !== pb) return pa;            // planes before layers of equal depth
  return a._id < b._id;
};
function sortDrawables(arr) {
  for (let i = 1; i < arr.length; i++) {
    const v = arr[i];
    let j = i - 1;
    while (j >= 0 && drawsBefore(v, arr[j])) { arr[j + 1] = arr[j]; j--; }
    arr[j + 1] = v;
  }
}
function sortSprites(arr) {
  for (let i = 1; i < arr.length; i++) {
    const v = arr[i];
    let j = i - 1;
    while (j >= 0 && (arr[j].order > v.order || (arr[j].order === v.order && arr[j]._seq > v._seq))) { arr[j + 1] = arr[j]; j--; }
    arr[j + 1] = v;
  }
}

/**
 * Create the renderer of an engine.
 * @param {Object} engine  the object being built by createEngine (uses engine.gl, .glx, .camera, .scene, .quality,
 *                         .post, .stats, .debugView)
 */
export function createRenderer(engine) {
  const gl = engine.gl;
  const glx = engine.glx;

  /** Per-frame constants shared by all passes (refreshed by prepare()). */
  const F = {
    time: 0,
    camX: 0, camY: 0, shiftY: 0, zoom: 1,
    /** half size of the frame in reference px */
    halfW: 1, halfH: 1,
    /** size of the full-resolution targets (= canvas backing size), px */
    w: 1, h: 1,
    /** full-resolution target px per reference px */
    pxPerRef: 1,
    /** 1 when the 'light' debug view is on (grey albedo, no emissive) */
    lightOnly: 0,
  };

  const r = {
    engine, gl, glx,
    frame: F,
    /** named render targets: gbuffer (4 attachments), casterMask, sceneHDR (+ whatever addTarget registers) */
    targets: {},
    /** sprite instance lists: gbuffer (opaque sprites + planes in draw order), casters */
    lists: { gbuffer: new SpriteList(gl), casters: new SpriteList(gl) },
    /** ordered passes: { name, run(renderer) } */
    passes: [],
    /** the HDR texture the resolve pass shows (stage E2 points it at the end of its chain) */
    output: null,
    /** lights that passed culling this frame, with their scissor rectangles (x, y, w, h in full-res px) */
    visibleLights: [],
    lightRects: new Int32Array(4 * 64),
    tileSampler: null,
    _scaled: [],
  };

  // ---------------------------------------------------------------------------------------------- targets

  /**
   * Register a render target that follows the canvas size.
   * @param {string} name   key in renderer.targets
   * @param {import('./glx.js').AttachmentSpec[]} specs
   * @param {number} [scale=1]  size relative to the full resolution (0.5 = half resolution)
   */
  r.addTarget = (name, specs, scale = 1) => {
    const t = glx.createTarget(name, specs);
    r.targets[name] = t;
    r._scaled.push({ t, scale });
    if (F.w > 1) t.resize(Math.max(1, Math.round(F.w * scale)), Math.max(1, Math.round(F.h * scale)));
    return t;
  };

  r.addTarget('gbuffer', [
    { format: 'rgba8', filter: 'nearest' },
    { format: 'rgba16f', filter: 'nearest' },
    { format: 'rgba8', filter: 'nearest' },
    { format: 'rgba16f', filter: 'nearest' },
  ]);
  r.addTarget('sceneHDR', [{ format: 'rgba16f', filter: 'linear' }]);
  r.targets.casterMask = glx.createTarget('casterMask', [{ format: 'rgba8', filter: 'linear', mips: true }]);
  r.output = r.targets.sceneHDR;

  function initSamplers() {
    const s = gl.createSampler();
    gl.samplerParameteri(s, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.samplerParameteri(s, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.samplerParameteri(s, gl.TEXTURE_WRAP_T, gl.REPEAT);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.samplerParameterf(s, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) || 1));
    /** sampler for ground / wall tiles: REPEAT + trilinear (+ anisotropic) */
    r.tileSampler = s;
    r.planeVao = gl.createVertexArray();
  }
  initSamplers();

  /**
   * Resize every target to the canvas backing size (w x h px).
   * @param {number} w @param {number} h
   */
  r.resize = (w, h) => {
    F.w = w; F.h = h;
    for (const e of r._scaled) e.t.resize(Math.max(1, Math.round(w * e.scale)), Math.max(1, Math.round(h * e.scale)));
    const mw = Math.max(64, engine.quality.maskWidth | 0);
    r.targets.casterMask.resize(mw, Math.max(16, Math.round(mw * h / w)));
  };

  /** Recreate GL objects after a context restore (textures are re-uploaded by the engine). */
  r.restore = () => {
    glx.restore();
    initSamplers();
    r.lists.gbuffer.initGL();
    r.lists.casters.initGL();
    programs = null;
  };

  // ------------------------------------------------------------------------------------- shared uniforms

  /**
   * Set the FRAME_GLSL uniforms of a program in use.
   * @param {import('./glx.js').Program} p
   * @param {number} [w]  size of the target being drawn to (default: full resolution)
   * @param {number} [h]
   */
  r.setFrameUniforms = (p, w = F.w, h = F.h) => {
    p.f4('u_cam', F.camX, F.camY, F.shiftY, CAM_D);
    p.f4('u_view', F.halfW, F.halfH, 1 / F.halfW, 1 / F.halfH);
    p.f4('u_res', w, h, 1 / w, 1 / h);
    p.f1('u_time', F.time);
  };

  /** Set the SKY_GLSL uniforms of a program in use. */
  r.setSkyUniforms = (p) => {
    const sky = engine.scene.sky;
    p.v3('u_skyTop', sky.top);
    p.v3('u_skyHorizon', sky.horizon);
    p.v3('u_skyGlow', sky.glow);
    p.f1('u_skyStars', sky.stars);
  };

  /**
   * Set the SHADOW_GLSL uniforms of a program in use and bind the caster mask to a texture unit.
   * @param {import('./glx.js').Program} p
   * @param {number} unit
   */
  r.setShadowUniforms = (p, unit) => {
    const m = r.targets.casterMask;
    glx.bindTex(unit, m.tex[0]);
    p.i1('u_mask', unit);
    p.f4('u_casterZ', CASTER_Z[0], CASTER_Z[1], CASTER_Z[2], CASTER_Z[3]);
    p.f4('u_maskInfo', 0.5 / (F.halfW * MASK_SCALE), 0.5 / (F.halfH * MASK_SCALE),
      m.w / (2 * F.halfW * MASK_SCALE), Math.max(0, Math.floor(Math.log2(m.w)) - 3));
  };

  /** Bind G-buffer attachments RT0..RT3 to texture units 0..3 (programs use u_g0..u_g3 = units 0..3). */
  r.bindGBuffer = () => {
    const g = r.targets.gbuffer;
    for (let i = 0; i < 4; i++) glx.bindTex(i, g.tex[i]);
  };

  /**
   * Insert a pass.
   * @param {string} name
   * @param {(renderer: Object) => void} run
   * @param {string} [before]  name of the pass it must precede (default: append at the end)
   */
  r.addPass = (name, run, before) => {
    const i = before ? r.passes.findIndex((p) => p.name === before) : -1;
    if (i >= 0) r.passes.splice(i, 0, { name, run }); else r.passes.push({ name, run });
  };

  // ------------------------------------------------------------------------------------------- programs

  let programs = null;
  function getPrograms() {
    if (programs) return programs;
    const P = {};
    P.sprite = glx.program('sprite', SPRITE_VS, SPRITE_FS);
    P.sprite.use().samplers({ u_albedo: 0, u_normal: 1, u_emissive: 2 });
    P.mask = glx.program('sprite', SPRITE_VS, SPRITE_FS, ['MASK']);
    P.mask.use().samplers({ u_albedo: 0 });
    P.plane = glx.program('plane', PLANE_VS, PLANE_FS);
    P.plane.use().samplers({ u_albedo: 0, u_normal: 1, u_emissive: 2 });
    P.base = glx.program('lightBase', FULLSCREEN_VS, BASE_FS);
    P.base.use().samplers({ u_g0: 0, u_g1: 1, u_g2: 2, u_g3: 3 });
    P.light = glx.program('light', FULLSCREEN_VS, LIGHT_FS);
    P.light.use().samplers({ u_g0: 0, u_g2: 2, u_g3: 3, u_mask: 4 });
    P.resolve = glx.program('resolve', FULLSCREEN_VS, RESOLVE_FS);
    P.resolve.use().samplers({ u_g0: 0, u_g1: 1, u_g2: 2, u_g3: 3, u_mask: 4, u_scene: 5 });
    programs = P;
    return P;
  }

  // --------------------------------------------------------------------------------------------- prepare

  function prepare(time) {
    const cam = engine.camera;
    const scene = engine.scene;
    F.time = time;
    F.camX = cam.x; F.camY = cam.y; F.shiftY = cam.shiftY;
    F.zoom = Math.max(cam.zoom, 1e-4);
    F.halfH = VIEW_H / F.zoom / 2;
    F.halfW = F.halfH * F.w / F.h;
    F.pxPerRef = F.h / (2 * F.halfH);
    F.lightOnly = engine.debugView === 'light' ? 1 : 0;

    const drawables = scene._drawables;
    sortDrawables(drawables);
    const gb = r.lists.gbuffer, cs = r.lists.casters;
    gb.begin(); cs.begin();
    const shadows = engine.quality.shadows !== false;
    for (let i = 0; i < drawables.length; i++) {
      const d = drawables[i];
      if (!d.visible) continue;
      if (d._kind === 0) {
        sortSprites(d.sprites);
        if (d.z >= FG_Z) gb.addLayer(d, F, 1, 0);          // foreground layers: stage E2 (step 10)
        if (shadows) cs.addLayer(d, F, MASK_SCALE, 1);
      } else {
        if (d._kind === 2 && (cam.x - d.x) * d.facing <= 0) continue;   // wall seen from behind
        gb.addPlane(d);
      }
    }
    gb.upload();
    cs.upload();
    engine.stats.sprites = gb.count;
    engine.stats.casters = cs.count;
  }

  // ------------------------------------------------------------------------------- sprite / plane drawing

  /**
   * Draw the items of a SpriteList into the bound target.
   * @param {SpriteList} list
   * @param {boolean} mask      true = caster-mask variant (coverage only)
   * @param {number} ndcX       ndc per reference px, x
   * @param {number} ndcY       ndc per reference px, y
   * @param {number} pxPerRef   target px per reference px
   */
  function drawList(list, mask, ndcX, ndcY, pxPerRef) {
    const P = getPrograms();
    const scene = engine.scene;
    let cur = null, curLayer = null, planeReady = false;
    for (let i = 0; i < list.items; i++) {
      const kind = list.kind[i];
      const tex = list.tex[i];
      if (kind === 0) {
        const prog = mask ? P.mask : P.sprite;
        if (cur !== prog) {
          cur = prog; prog.use();
          prog.f4('u_proj', ndcX, ndcY, pxPerRef, 0);
          curLayer = null;
        }
        const layer = list.ref[i];
        if (layer !== curLayer) {
          curLayer = layer;
          const p = CAM_D / (CAM_D + layer.z);
          prog.f4('u_layer', F.camX * p, F.camY * p + F.shiftY, layer.z, layer.lit ? 1 : 0);
        }
        glx.bindTex(0, tex.albedo);
        if (!mask) { glx.bindTex(1, tex.normal); glx.bindTex(2, tex.emissive); }
        list.drawBatch(i);
        glx.drawCalls++;
      } else {
        const g = list.ref[i];
        const prog = P.plane;
        if (cur !== prog) {
          cur = prog; prog.use();
          if (!planeReady) { r.setFrameUniforms(prog); planeReady = true; }
        }
        tex.ensureMips();
        const sx = tex.w / g.tileW;
        if (kind === 1) {
          prog.f3('u_origin', g.x0, g.y, g.z0);
          prog.f3('u_axisS', g.x1 - g.x0, 0, 0);
          prog.f3('u_axisT', 0, 0, g.z1 - g.z0);
          prog.f3('u_tU', sx, 0, 0);
          prog.f3('u_tV', 0, 0, -tex.h / g.tileD);
          prog.f3('u_T', 1, 0, 0); prog.f3('u_B', 0, 0, 1); prog.f3('u_N', 0, 1, 0);
          prog.f4('u_surf', g.gloss, g.reflective ? g.puddles : 0, g.seed, 0.5);
          prog.f4('u_kind', g.lit ? 1 : 0, g.reflective ? 1 : 0.5, scene.rain.intensity, 0);
        } else {
          prog.f3('u_origin', g.x, g.y0, g.z0);
          prog.f3('u_axisS', 0, 0, g.z1 - g.z0);
          prog.f3('u_axisT', 0, g.y1 - g.y0, 0);
          prog.f3('u_tU', 0, 0, sx);
          prog.f3('u_tV', 0, -tex.h / g.tileH, 0);
          prog.f3('u_T', 0, 0, 1); prog.f3('u_B', 0, 1, 0); prog.f3('u_N', g.facing, 0, 0);
          prog.f4('u_surf', g.gloss, 0, 0, 1);
          prog.f4('u_kind', g.lit ? 1 : 0, 0.5, 0, 0);
        }
        prog.v3('u_tint', g.tint);
        glx.bindTex(0, tex.albedo, r.tileSampler);
        glx.bindTex(1, tex.normal, r.tileSampler);
        glx.bindTex(2, tex.emissive, r.tileSampler);
        gl.bindVertexArray(r.planeVao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        glx.drawCalls++;
      }
    }
  }

  // --------------------------------------------------------------------------------------------- passes

  const CLEAR0 = new Float32Array([0, 0, 0, 0]);
  const CLEAR2 = new Float32Array([128 / 255, 128 / 255, 0, 0]);
  const CLEAR3 = new Float32Array([Z_SKY, 0, 0, 0]);

  /** Steps 3 + 4: layers, grounds and walls, far to near, into the G-buffer. */
  function passGBuffer() {
    glx.bindTarget(r.targets.gbuffer);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearBufferfv(gl.COLOR, 0, CLEAR0);
    gl.clearBufferfv(gl.COLOR, 1, CLEAR0);
    gl.clearBufferfv(gl.COLOR, 2, CLEAR2);
    gl.clearBufferfv(gl.COLOR, 3, CLEAR3);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    drawList(r.lists.gbuffer, false, 1 / F.halfW, 1 / F.halfH, F.pxPerRef);
  }

  /** Step 5: coverage of the shadow casters, one channel per caster plane, then mipmaps. */
  function passCasterMask() {
    const m = r.targets.casterMask;
    glx.bindTarget(m);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (r.lists.casters.items) {
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.MAX);
      gl.blendFunc(gl.ONE, gl.ONE);
      drawList(r.lists.casters, true, 1 / (F.halfW * MASK_SCALE), 1 / (F.halfH * MASK_SCALE), m.h / (2 * F.halfH * MASK_SCALE));
      gl.blendEquation(gl.FUNC_ADD);
    }
    m.generateMips();
  }

  // 1D bounds of the perspective projection of a circle (centre offset c, depth w = CAM_D + z, radius R), in units
  // of "horizon-relative reference px". Returns false when everything is behind the camera.
  let bLo = 0, bHi = 0;
  function bounds1D(c, w, R) {
    if (w + R <= 1) return false;
    if (w - R <= 1) { bLo = -1e9; bHi = 1e9; return true; }
    const s = Math.sqrt(Math.max(c * c + w * w - R * R, 0));
    const den = w * w - R * R;
    bLo = CAM_D * (c * w - R * s) / den;
    bHi = CAM_D * (c * w + R * s) / den;
    return true;
  }

  function cullLights() {
    const lights = engine.scene.lights;
    const vis = r.visibleLights;
    let n = 0;
    if (r.lightRects.length < lights.length * 4) r.lightRects = new Int32Array(lights.length * 8);
    const rects = r.lightRects;
    for (let i = 0; i < lights.length; i++) {
      const L = lights[i];
      if (!L.enabled || !(L.radius > 0)) continue;
      const k = L.driver ? L.intensity * L.driver.value : L.intensity;
      if (!(k > 0)) continue;
      let cx = L.x, cy = L.y, cz = L.z, R = L.radius;
      if (L.type === 'tube') {
        const dx = L.x2 - L.x, dy = L.y2 - L.y, dz = L.z2 - L.z;
        cx += dx * 0.5; cy += dy * 0.5; cz += dz * 0.5;
        R += 0.5 * Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      const w = CAM_D + cz;
      if (!bounds1D(cx - F.camX, w, R)) continue;
      let x0 = Math.floor((bLo / F.halfW * 0.5 + 0.5) * F.w) - 1;
      let x1 = Math.ceil((bHi / F.halfW * 0.5 + 0.5) * F.w) + 1;
      bounds1D(cy - F.camY, w, R);
      let y0 = Math.floor(((bLo - F.shiftY) / F.halfH * 0.5 + 0.5) * F.h) - 1;
      let y1 = Math.ceil(((bHi - F.shiftY) / F.halfH * 0.5 + 0.5) * F.h) + 1;
      if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0; if (x1 > F.w) x1 = F.w; if (y1 > F.h) y1 = F.h;
      if (x1 <= x0 || y1 <= y0) continue;
      vis[n] = L;
      rects[n * 4] = x0; rects[n * 4 + 1] = y0; rects[n * 4 + 2] = x1 - x0; rects[n * 4 + 3] = y1 - y0;
      n++;
    }
    vis.length = n;
    engine.stats.lights = n;
  }

  /** Step 6: ambient + emissive + sky, then every visible light, into sceneHDR. */
  function passLighting() {
    const P = getPrograms();
    const scene = engine.scene;
    const post = engine.post;
    glx.bindTarget(r.targets.sceneHDR);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    r.bindGBuffer();

    // 6a. base
    const b = P.base.use();
    r.setFrameUniforms(b);
    r.setSkyUniforms(b);
    b.v3('u_ambSky', scene.ambient.sky);
    b.v3('u_ambGround', scene.ambient.ground);
    b.f1('u_lightOnly', F.lightOnly);
    glx.drawFullscreen();

    // 6b. lights
    cullLights();
    const vis = r.visibleLights;
    if (!vis.length) return;
    const lp = P.light.use();
    r.setFrameUniforms(lp);
    r.setShadowUniforms(lp, 4);
    const shadows = engine.quality.shadows !== false;
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.enable(gl.SCISSOR_TEST);
    const rects = r.lightRects;
    for (let i = 0; i < vis.length; i++) {
      const L = vis[i];
      const k = L.driver ? L.intensity * L.driver.value : L.intensity;
      const type = L.type === 'spot' ? 1 : (L.type === 'tube' ? 2 : 0);
      lp.f4('u_lpos', L.x, L.y, L.z, L.radius);
      lp.f4('u_lpos2', L.x2, L.y2, L.z2, type);
      lp.f4('u_lcolor', L.color[0] * k, L.color[1] * k, L.color[2] * k, Math.max(L.size, 0.01));
      const dl = Math.sqrt(L.dirX * L.dirX + L.dirY * L.dirY + L.dirZ * L.dirZ) || 1;
      lp.f4('u_ldir', L.dirX / dl, L.dirY / dl, L.dirZ / dl, Math.max(L.size, L.falloff * L.radius, 1));
      const outer = Math.cos(Math.min(L.angle, 3.1));
      const inner = Math.cos(Math.min(L.angle, 3.1) * (1 - Math.min(Math.max(L.softness, 0.02), 1)));
      lp.f4('u_lcone', outer, Math.max(inner, outer + 1e-4), L.castShadow && shadows ? 1 : 0, L.rim * post.rim);
      lp.f4('u_lmisc', L.specular * post.specular, F.lightOnly, 0, 0);
      gl.scissor(rects[i * 4], rects[i * 4 + 1], rects[i * 4 + 2], rects[i * 4 + 3]);
      glx.drawFullscreen();
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }

  /** Simple resolve of renderer.output to the canvas, or a debug view. Stage E2: replace with the post chain. */
  function passResolve() {
    const P = getPrograms();
    glx.bindTarget(null);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const p = P.resolve.use();
    r.setFrameUniforms(p);
    r.bindGBuffer();
    glx.bindTex(4, r.targets.casterMask.tex[0]);
    glx.bindTex(5, r.output.tex[0]);
    const mode = DEBUG_MODE[engine.debugView];
    p.i1('u_mode', mode === undefined ? 0 : mode);
    p.f1('u_exposure', engine.post.exposure);
    glx.drawFullscreen();
  }

  r.addPass('gbuffer', passGBuffer);
  r.addPass('casterMask', passCasterMask);
  r.addPass('lighting', passLighting);
  r.addPass('resolve', passResolve);

  /**
   * Draw one frame at the given time (seconds). Does not run scene callbacks.
   * @param {number} time
   */
  r.draw = (time) => {
    glx.drawCalls = 0;
    prepare(time);
    const passes = r.passes;
    for (let i = 0; i < passes.length; i++) passes[i].run(r);
    engine.stats.drawCalls = glx.drawCalls;
  };

  return r;
}
