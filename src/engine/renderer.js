// AZAHAR engine - renderer: an explicit sequence of passes over named render targets.
//
//   prepare        tidy + sort layers, build the instance lists (CPU, spritelist.js), upload them
//   gbuffer        layers, grounds and walls far -> near into targets.gbuffer (RT0..RT3, see shaders/gbuffer.js).
//                  Pixel volumes arrive here already expanded into their flat slices: every instance is a flat quad.
//   casterMask     caster sprites into targets.casterMask (RGBA8, mipmapped, frame enlarged MASK_SCALE x)
//   lighting       ambient + emissive + sky, then one additive scissored quad per light (caster-plane shadows +
//                  screen-space contact shadows) -> targets.sceneHDR
//   resolve        renderer.output (default: sceneHDR) -> canvas (exposure, tonemap, sRGB) or a debug view
//
// ADDING A PASS (stage E2): write  function passFoo(r) { ... }  using r.gl, r.glx, r.frame, r.targets and the
// helpers r.setFrameUniforms / r.setSkyUniforms / r.setShadowUniforms / r.bindGBuffer, create its targets with
// r.addTarget(name, specs, scale) so they follow resizes, and insert it with r.addPass(name, fn, 'resolve')
// (= before the pass called 'resolve'). Point r.output at the texture the resolve pass should show.
// The 'gbuffer' and 'lighting' pass functions read r.targets.gbuffer / r.targets.sceneHDR, r.lists.gbuffer and
// r.frame (w, h, pxPerRef) when they RUN, so another stage may swap those and call them again (foreground buffer).
// Sprite instance lists for other passes: make a SpriteList, fill it in a pass with
//   list.begin(); list.addLayer(layer, r.frame, 1, mode); list.upload();
// and draw it with r.drawList(list, false, ndcX, ndcY, pxPerRef), or batch by batch with a program of your own
// built on SPRITE_VS (uniforms u_layer / u_proj as documented there) and list.drawBatch(i).
// FOREGROUND LAYERS (z < FG_Z): until a foreground stage takes them over they are drawn sharp into the G-buffer
// like any other layer; a stage that draws them itself must set r.foregroundInGBuffer = false.

import { CAM_D, VIEW_H, Z_SKY, FG_Z, CASTER_Z } from '../constants.js';
import { FULLSCREEN_VS } from './glx.js';
import { solveLens } from './lens.js';
import { SpriteList, tidyLayer, INSTANCE_FLOATS, KIND_FLAT, KIND_GROUND } from './spritelist.js';
import { SPRITE_VS, SPRITE_FS, PLANE_VS, PLANE_FS } from './shaders/gbuffer.js';
import { BASE_FS, LIGHT_FS, RESOLVE_FS } from './shaders/lighting.js';

export { SpriteList, INSTANCE_FLOATS };
/** The caster mask covers the frame enlarged by this factor around its centre. */
export const MASK_SCALE = 1.5;
/** Debug views, in the order the dev entries cycle through them. */
export const DEBUG_VIEWS = ['final', 'albedo', 'normal', 'depth', 'emissive', 'gloss', 'lit', 'flags', 'mask', 'light', 'coverage', 'hdr', 'lonchas'];
const DEBUG_MODE = { final: 0, albedo: 1, normal: 2, depth: 3, emissive: 4, gloss: 5, lit: 6, flags: 7, mask: 8, light: 0, coverage: 9, hdr: 10, lonchas: 11 };

const drawsBefore = (a, b) => {
  const za = a._kind === 0 ? a.z : a.z1, zb = b._kind === 0 ? b.z : b.z1;
  if (za !== zb) return za > zb;
  const pa = a._kind !== 0, pb = b._kind !== 0;
  if (pa !== pb) return pa;            // planes before layers of equal depth
  return a._id < b._id;
};
/** the look of the light (atmos.js POST_DEFAULTS: lightReach / spotReach / lightFalloff / lightGain); a light with
 *  lookFree (the player's fill, the flash of a shot) keeps its own reach, falloff and intensity */
export const lookReach = (L, post) => (L.lookFree ? 1 : (L.type === 'spot' ? post.spotReach : post.lightReach) || 1);
export const lookFalloff = (L, post) => (L.lookFree ? 1 : post.lightFalloff || 1);
/** THE DUCK (post.duck 0..0.95, default 0 = off): while a blast flashes, everything else of the scene dims - the
 *  ambient, every light that is not lookFree (street lamps, neons, windows), the emissive maps (signs, screens, the
 *  unlit city far away) and the sky - so the blast's own lookFree lights carry the frame. Its emissive sprites must
 *  divide their gain by glowDuck() to stay as bright (src/destruct/booms/kit.js does). */
export const lightDuck = (L, post) => (L.lookFree || !post.duck ? 1 : 1 - Math.min(0.95, Math.max(0, post.duck)));
export const glowDuck = (post) => (post.duck ? 1 - Math.min(0.95, Math.max(0, post.duck)) : 1);

function sortDrawables(arr) {          // insertion sort: one comparison per element when already sorted
  for (let i = 1; i < arr.length; i++) {
    const v = arr[i];
    let j = i - 1;
    while (j >= 0 && drawsBefore(v, arr[j])) { arr[j + 1] = arr[j]; j--; }
    arr[j + 1] = v;
  }
}

/**
 * Create the renderer of an engine.
 * @param {Object} engine  the object being built by createEngine (uses engine.gl, .glx, .camera, .scene, .quality,
 *                         .volumes, .post, .stats, .debugView)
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
    /** size of the full-resolution targets, px: the canvas backing size plus the lens margins (see r.lens) */
    w: 1, h: 1,
    /** canvas backing size, px (what reaches the screen) */
    outW: 1, outH: 1,
    /** lens margins of the targets, px on each side */
    padX: 0, padY: 0,
    /** the solved cine lens of this frame (lens.js solveLens: pitch / roll / fisheye of engine.camera) */
    lens: null,
    /** full-resolution target px per reference px */
    pxPerRef: 1,
    /** 1 when the 'light' debug view is on (grey albedo, no emissive) */
    lightOnly: 0,
    /** G-buffer shader variant of this frame: 0 normal, 1 the 'lonchas' debug view, 2 overdraw count */
    variant: 0,
    /** engine.volumes (slice settings read by SpriteList.addLayer) */
    volumes: null,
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
    /** true: layers with z < FG_Z go into the G-buffer like the others (until a foreground stage takes them) */
    foregroundInGBuffer: true,
    /** true while engine.measureVolumes draws its counting frame */
    counting: false,
    tileSampler: null,
    _scaled: [],
    /**
     * Margins of the internal view for the cine lens (lens.js), as fractions of the output half width / height:
     * the targets are (1 + marginX) x (1 + marginY) the canvas size and show that much more of the world, so the
     * last pass can turn and bend the picture without running out of image. They grow by themselves (once, then
     * they stay) when the camera's pitch / roll / fisheye need more, up to maxMargin; beyond that the lens zooms in
     * a little (fit). Preallocate with engine.reserveLens(mx, my) to avoid a resize in the middle of a shot.
     */
    lens: { marginX: 0, marginY: 0, maxMargin: 0.45, grow: true },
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

  function initGLObjects() {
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
  initGLObjects();

  /**
   * Resize every target to the canvas backing size (w x h px).
   * @param {number} w @param {number} h
   */
  r.resize = (w, h) => {
    F.outW = w; F.outH = h;
    const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    F.padX = Math.max(0, Math.min(Math.round(w * r.lens.marginX / 2), Math.floor((maxTex - w) / 2)));
    F.padY = Math.max(0, Math.min(Math.round(h * r.lens.marginY / 2), Math.floor((maxTex - h) / 2)));
    w += 2 * F.padX; h += 2 * F.padY;
    F.w = w; F.h = h;
    for (const e of r._scaled) e.t.resize(Math.max(1, Math.round(w * e.scale)), Math.max(1, Math.round(h * e.scale)));
    const mw = Math.max(64, engine.quality.maskWidth | 0);
    r.targets.casterMask.resize(mw, Math.max(16, Math.round(mw * h / w)));
  };

  /**
   * Lens margins (fractions of the output half width / height) that a camera's pitch / roll / fisheye need.
   * @param {Object} cam  a camera like engine.camera
   * @returns {{x:number, y:number}}
   */
  const needL = {};
  r.lensNeed = (cam) => {
    const h0 = VIEW_H / Math.max(cam.zoom, 1e-4) / 2, w0 = h0 * F.outW / Math.max(F.outH, 1);
    const safe = 2.5 * 2 * h0 / Math.max(F.outH, 1);
    const L = solveLens(cam, w0, h0, Infinity, Infinity, needL);
    return L.on ? { x: Math.max(0, (L.needW + safe) / w0 - 1), y: Math.max(0, (L.needH + safe) / h0 - 1) } : { x: 0, y: 0 };
  };

  /** Recreate GL objects after a context restore (textures are re-uploaded by the engine). */
  r.restore = () => {
    glx.restore();
    initGLObjects();
    r.lists.gbuffer.initGL();
    r.lists.casters.initGL();
    for (const k in programs) delete programs[k];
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

  // compiled on first use (the debug / count variants cost nothing until their view is opened)
  const programs = {};
  const SPRITE_SAMPLERS = { u_albedo: 0, u_normal: 1, u_emissive: 2, u_relief: 3, u_inst: 7 };   // u_inst: spritelist.js INST_UNIT
  const G_SAMPLERS = { u_g0: 0, u_g1: 1, u_g2: 2, u_g3: 3, u_mask: 4, u_scene: 5 };
  const VARIANT = [null, 'DEBUG_LONCHAS', 'COUNT'];
  function prog(key) {
    let p = programs[key];
    if (p) return p;
    if (key === 'base') p = glx.program('lightBase', FULLSCREEN_VS, BASE_FS);
    else if (key === 'light') p = glx.program('light', FULLSCREEN_VS, LIGHT_FS);
    else if (key === 'resolve') p = glx.program('resolve', FULLSCREEN_VS, RESOLVE_FS);
    else {
      // 'sprite' | 'vol' | 'mask' | 'plane' + variant digit
      const v = VARIANT[+key[key.length - 1]], kind = key.slice(0, -1);
      const defs = [];
      if (kind === 'vol') defs.push('VOL');
      if (kind === 'mask') defs.push('MASK');
      if (v) defs.push(v);
      p = kind === 'plane' ? glx.program('plane', PLANE_VS, PLANE_FS, defs) : glx.program('sprite', SPRITE_VS, SPRITE_FS, defs);
    }
    programs[key] = p;
    p.use().samplers(key === 'base' || key === 'light' || key === 'resolve' ? G_SAMPLERS : SPRITE_SAMPLERS);
    return p;
  }

  // --------------------------------------------------------------------------------------------- prepare

  function prepare(time) {
    const cam = engine.camera;
    const scene = engine.scene;
    const q = engine.quality;
    F.time = time;
    F.camX = cam.x; F.camY = cam.y;
    F.zoom = Math.max(cam.zoom, 1e-4);
    // the cine lens: the internal view is the unrotated camera, centred where the turned camera looks, plus margins
    const h0 = VIEW_H / F.zoom / 2, w0 = h0 * F.outW / F.outH;
    const safe = 2.5 * 2 * h0 / F.outH;                      // keep 2.5 px clear of the border (bicubic taps)
    let L = solveLens(cam, w0, h0, w0 * F.w / F.outW - safe, h0 * F.h / F.outH - safe, F.lens || {});
    const lm = r.lens;
    if (L.on && lm.grow) {
      const nx = Math.min(lm.maxMargin, Math.ceil(((L.needW + safe) / w0 - 1) * 20 + 0.5) / 20);
      const ny = Math.min(lm.maxMargin, Math.ceil(((L.needH + safe) / h0 - 1) * 20 + 0.5) / 20);
      if (nx > lm.marginX + 1e-6 || ny > lm.marginY + 1e-6) {
        lm.marginX = Math.max(lm.marginX, nx); lm.marginY = Math.max(lm.marginY, ny);
        r.resize(F.outW, F.outH);
        L = solveLens(cam, w0, h0, w0 * F.w / F.outW - safe, h0 * F.h / F.outH - safe, L);
      }
    }
    F.lens = L;
    F.shiftY = L.shiftIn;
    F.halfH = h0 * F.h / F.outH;
    F.halfW = w0 * F.w / F.outW;
    F.pxPerRef = F.h / (2 * F.halfH);
    F.lightOnly = engine.debugView === 'light' ? 1 : 0;
    F.variant = r.counting ? 2 : (engine.debugView === 'lonchas' ? 1 : 0);
    F.volumes = engine.volumes;

    const drawables = scene._drawables;
    sortDrawables(drawables);
    const gb = r.lists.gbuffer, cs = r.lists.casters;
    gb.begin(); cs.begin();
    const shadows = q.shadows !== false;
    const maskPx = r.targets.casterMask.h / (2 * F.halfH * MASK_SCALE);
    for (let i = 0; i < drawables.length; i++) {
      const d = drawables[i];
      if (!d.visible) continue;
      if (d._kind === 0) {
        tidyLayer(d);
        if (d.z >= FG_Z || r.foregroundInGBuffer) gb.addLayer(d, F, 1, 0, F.pxPerRef);
        if (shadows) cs.addLayer(d, F, MASK_SCALE, 1, maskPx);
      } else {
        if (d._kind === 2 && (cam.x - d.x) * d.facing <= 0) continue;   // wall seen from behind
        gb.addPlane(d);
      }
    }
    gb.upload();
    cs.upload();
    const st = engine.stats;
    st.sprites = gb.sprites; st.lonchas = gb.count; st.stacks = gb.stacks; st.casters = cs.count;
  }

  // ------------------------------------------------------------------------------- sprite / plane drawing

  /**
   * Draw the items of a SpriteList into the bound target (G-buffer layout, or the caster mask).
   * @param {SpriteList} list
   * @param {boolean} mask      true = caster-mask variant (coverage only)
   * @param {number} ndcX       ndc per reference px, x
   * @param {number} ndcY       ndc per reference px, y
   * @param {number} pxPerRef   target px per reference px
   */
  // the textures and samplers of units 0..3 as drawList left them (a batch binds only what changed: most of the GL
  // calls of a frame are these binds); unknown at the start of every drawList (other passes bind freely)
  const boundTex = [null, null, null, null], boundSamp = [null, null, null, null];
  let activeUnit = -1;
  const bindU = (unit, tex, samp) => {
    if (boundTex[unit] === tex && boundSamp[unit] === samp) return;
    if (activeUnit !== unit) { gl.activeTexture(gl.TEXTURE0 + unit); activeUnit = unit; }
    if (boundTex[unit] !== tex) { gl.bindTexture(gl.TEXTURE_2D, tex); boundTex[unit] = tex; }
    if (boundSamp[unit] !== samp) { gl.bindSampler(unit, samp); boundSamp[unit] = samp; }
  };
  const forgetBinds = () => { for (let u = 0; u < 4; u++) { boundTex[u] = undefined; boundSamp[u] = undefined; } activeUnit = -1; };

  r.drawList = (list, mask, ndcX, ndcY, pxPerRef) => {
    const scene = engine.scene;
    const variant = mask ? 0 : F.variant;
    const vols = engine.volumes;
    let cur = null, curLayer = null, planeReady = false;
    list.bindInstances();
    forgetBinds();
    for (let i = 0; i < list.items; i++) {
      const kind = list.kind[i];
      const tex = list.tex[i];
      if (kind === KIND_FLAT) {
        const vol = list.vol[i] && !mask;
        const p = prog((mask ? 'mask' : (vol ? 'vol' : 'sprite')) + variant);
        if (cur !== p) {
          cur = p; p.use();
          p.f4('u_proj', ndcX, ndcY, pxPerRef, F.shiftY);
          const t = vols.sideTint;
          p.f4('u_side', t[0], t[1], t[2], vols.sideGlow);
          p.f1('u_cut', mask ? 0 : engine.post.cut || 0);      // the cut edge of flat cards (atmos.js POST_DEFAULTS)
          curLayer = null;
        }
        const layer = list.ref[i];
        if (layer !== curLayer) {
          curLayer = layer;
          const pl = CAM_D / (CAM_D + layer.z);
          p.f4('u_layer', F.camX * pl, F.camY * pl, layer.z, layer.lit ? 1 : 0);
        }
        bindU(0, tex.albedo, null);
        if (!mask) { bindU(1, tex.normal, null); bindU(2, tex.emissive, null); }
        if (vol) bindU(3, tex.reliefMap, null);
        list.drawBatch(i);
        glx.drawCalls++;
      } else {
        const g = list.ref[i];
        const p = prog('plane' + variant);
        if (cur !== p) {
          cur = p; p.use();
          if (!planeReady) { r.setFrameUniforms(p); planeReady = true; }
        }
        if (!tex._mips) { tex.ensureMips(); forgetBinds(); }         // (it binds the maps to make their mipmaps)
        const sx = tex.w / g.tileW;
        if (kind === KIND_GROUND) {
          p.f3('u_origin', g.x0, g.y, g.z0);
          p.f3('u_axisS', g.x1 - g.x0, 0, 0);
          p.f3('u_axisT', 0, 0, g.z1 - g.z0);
          p.f3('u_tU', sx, 0, 0);
          p.f3('u_tV', 0, 0, -tex.h / g.tileD);
          p.f3('u_T', 1, 0, 0); p.f3('u_B', 0, 0, 1); p.f3('u_N', 0, 1, 0);
          p.f4('u_surf', g.gloss, g.reflective ? g.puddles : 0, g.seed, 0.5);
          p.f4('u_kind', g.lit ? 1 : 0, g.reflective ? 1 : 0.5, scene.rain.intensity, 0);
          p.f2('u_ripple', g.reflective ? (scene.rain.ripples || 0) : 0, scene.rain.rippleCell || 7);   // 0 = off (default)
        } else {
          p.f3('u_origin', g.x, g.y0, g.z0);
          p.f3('u_axisS', 0, 0, g.z1 - g.z0);
          p.f3('u_axisT', 0, g.y1 - g.y0, 0);
          p.f3('u_tU', 0, 0, sx);
          p.f3('u_tV', 0, -tex.h / g.tileH, 0);
          p.f3('u_T', 0, 0, 1); p.f3('u_B', 0, 1, 0); p.f3('u_N', g.facing, 0, 0);
          p.f4('u_surf', g.gloss, 0, 0, 1);
          p.f4('u_kind', g.lit ? 1 : 0, 0.5, 0, 0);
          p.f2('u_ripple', 0, 7);
        }
        p.v3('u_tint', g.tint);
        bindU(0, tex.albedo, r.tileSampler);
        bindU(1, tex.normal, r.tileSampler);
        bindU(2, tex.emissive, r.tileSampler);
        gl.bindVertexArray(r.planeVao);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        glx.drawCalls++;
      }
    }
  };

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
    if (F.variant === 2) gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    r.drawList(r.lists.gbuffer, false, 1 / F.halfW, 1 / F.halfH, F.pxPerRef);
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
      r.drawList(r.lists.casters, true, 1 / (F.halfW * MASK_SCALE), 1 / (F.halfH * MASK_SCALE), m.h / (2 * F.halfH * MASK_SCALE));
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
      let cx = L.x, cy = L.y, cz = L.z, R = L.radius * lookReach(L, engine.post);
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
    // the light budget of the quality preset (quality.maxLights, 0 = none): over it the frame keeps its most important
    // lights - intensity x brightest channel x the pixels they light; lookFree ones (the player's, a shot's) always stay
    const max = engine.quality.maxLights | 0;
    if (max > 0 && n > max) {
      const sc = lightScore;
      for (let i = 0; i < n; i++) {
        const L = vis[i], c = L.color, k = L.driver ? L.intensity * L.driver.value : L.intensity;
        sc[i] = L.lookFree ? Infinity : k * Math.max(c[0], c[1], c[2]) * rects[i * 4 + 2] * rects[i * 4 + 3];
      }
      const cut = sc.slice(0, n).sort((a, b) => b - a)[max - 1];
      let m = 0;
      for (let i = 0; i < n && m < max; i++) {
        if (sc[i] < cut) continue;
        vis[m] = vis[i];
        for (let j = 0; j < 4; j++) rects[m * 4 + j] = rects[i * 4 + j];
        m++;
      }
      n = m;
    }
    vis.length = n;
    engine.stats.lights = n;
  }
  const lightScore = [];

  /** Step 6: ambient + emissive + sky, then every visible light, into sceneHDR. */
  function passLighting() {
    const scene = engine.scene;
    const post = engine.post;
    const q = engine.quality;
    glx.bindTarget(r.targets.sceneHDR);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    r.bindGBuffer();

    // 6a. base
    const b = prog('base').use();
    r.setFrameUniforms(b);
    r.setSkyUniforms(b);
    // (engine.post.ambient: the look 3 of the light in atmos.js, POST_DEFAULTS)
    const ak = (engine.post.ambient === undefined ? 1 : engine.post.ambient) * glowDuck(engine.post), as = scene.ambient.sky, ag = scene.ambient.ground;
    b.f3('u_ambSky', as[0] * ak, as[1] * ak, as[2] * ak);
    b.f3('u_ambGround', ag[0] * ak, ag[1] * ak, ag[2] * ak);
    b.f1('u_lightOnly', F.lightOnly);
    b.f1('u_glow', glowDuck(engine.post));   // the duck: emissive and sky
    glx.drawFullscreen();

    // 6b. lights
    cullLights();
    const vis = r.visibleLights;
    if (!vis.length) return;
    const lp = prog('light').use();
    r.setFrameUniforms(lp);
    r.setShadowUniforms(lp, 4);
    const shadows = q.shadows !== false;
    const cSteps = shadows && q.contactShadows !== false ? Math.min(32, Math.max(0, q.contactSteps | 0)) : 0;
    lp.f4('u_contact', cSteps, q.contactLength || 24, q.contactThickness || 12, q.contactStrength === undefined ? 0.8 : q.contactStrength);
    lp.f1('u_trace', q.name === 'high' && (post.tracedShadows === undefined || post.tracedShadows > 0) ? 1 : 0);   // ssr.js / lighting.js
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.enable(gl.SCISSOR_TEST);
    const rects = r.lightRects;
    for (let i = 0; i < vis.length; i++) {
      const L = vis[i];
      const k = (L.driver ? L.intensity * L.driver.value : L.intensity) * (L.lookFree ? 1 : post.lightGain || 1) * lightDuck(L, post);
      const type = L.type === 'spot' ? 1 : (L.type === 'tube' ? 2 : 0);
      const reach = lookReach(L, post);
      lp.f4('u_lpos', L.x, L.y, L.z, L.radius * reach);
      lp.f4('u_lpos2', L.x2, L.y2, L.z2, type);
      lp.f4('u_lcolor', L.color[0] * k, L.color[1] * k, L.color[2] * k, Math.max(L.size, 0.01));
      const dl = Math.sqrt(L.dirX * L.dirX + L.dirY * L.dirY + L.dirZ * L.dirZ) || 1;
      lp.f4('u_ldir', L.dirX / dl, L.dirY / dl, L.dirZ / dl, Math.max(L.size, L.falloff * lookFalloff(L, post) * L.radius * reach, 1));
      const outer = Math.cos(Math.min(L.angle, 3.1));
      const inner = Math.cos(Math.min(L.angle, 3.1) * (1 - Math.min(Math.max(L.softness, 0.02), 1)));
      lp.f4('u_lcone', outer, Math.max(inner, outer + 1e-4), L.castShadow && shadows ? 1 : 0, L.rim * post.rim);
      lp.f4('u_lmisc', L.specular * post.specular, F.lightOnly, post.specModel || 0, post.glints || 0);   // specModel, glints: atmos.js POST_DEFAULTS
      gl.scissor(rects[i * 4], rects[i * 4 + 1], rects[i * 4 + 2], rects[i * 4 + 3]);
      glx.drawFullscreen();
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }

  /** Simple resolve of renderer.output to the canvas, or a debug view. Stage E2: replace with the post chain. */
  function passResolve() {
    glx.bindTarget(null);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const p = prog('resolve').use();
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

  let statBuf = null;
  /**
   * Overdraw statistics of a frame that was just drawn with r.counting = true (reads the G-buffer back: slow, for
   * tools and tests only - use engine.measureVolumes()).
   * @returns {{pixels:number, fragments:number, overdraw:number, maxOverdraw:number, sliceFragments:number,
   *            coreFragments:number}}
   *   pixels = pixels of the frame; fragments = G-buffer fragments that were shaded and blended (grounds, walls,
   *   flat sprites, slices; fragments discarded by a slice's early-out are not counted: they cost one texture read);
   *   overdraw = fragments / pixels; maxOverdraw = most fragments on one pixel (saturates at 255);
   *   sliceFragments = the part of `fragments` that belongs to slices of stacks; coreFragments = how many of those
   *   showed mostly CORE texels
   */
  r.readVolumeStats = () => {
    const g = r.targets.gbuffer;
    const n = g.w * g.h * 4;
    if (!statBuf || statBuf.length < n) statBuf = new Uint8Array(n);
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, g.w, g.h, gl.RGBA, gl.UNSIGNED_BYTE, statBuf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    let all = 0, max = 0, slices = 0, cores = 0;
    for (let i = 0; i < n; i += 4) {
      const s = statBuf[i];
      all += s; slices += statBuf[i + 1]; cores += statBuf[i + 2];
      if (s > max) max = s;
    }
    const px = g.w * g.h;
    return { pixels: px, fragments: all, overdraw: all / px, maxOverdraw: max, sliceFragments: slices, coreFragments: cores };
  };

  return r;
}
