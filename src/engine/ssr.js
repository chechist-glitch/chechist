// AZAHAR engine - TRACED REFLECTIONS of the glossy surfaces (glass of shop windows, metal, car paint, tiles, plastic
// signs, dark screens), on top of the exact reflections of the wet ground (atmos.js REFLECT_FS).
//
//   const ssr = installReflections(engine)   called by installAtmosphere; ssr.run() after the ground reflections
//
//   1 trace     half resolution: rays marched in world space against the depth of the stacked layers; roughness
//               (1 - gloss) widens the cone (a coarser level of the lit scene); rays that leave the picture fade to
//               a blurred image of the surroundings
//   2 temporal  the trace blended with last frame's, reprojected to where each surface was (the jitter of the ray
//               start averages out, the reflections do not crawl)
//   3 composite full resolution, added over the lit scene (hdrB), kept to the glossy texels
//
// Material: the gloss of the G-buffer (RT2.b) sets roughness and reflectance (shaders/ssr.js MATERIAL_GLSL).
// engine.post: reflectionsTraced (strength, 0 = off). Quality per engine.quality.name (SSR_QUALITY): off in low.

import { FULLSCREEN_VS } from './glx.js';
import { SSR_TRACE_FS, SSR_TEMPORAL_FS, SSR_COMPOSITE_FS } from './shaders/ssr.js';

/** Steps of the rays and weight of the history per quality preset (engine.quality.ssr overrides). ALWAYS on: low only
 *  traces shorter rays (autoQuality may step down to low, the reflections stay). */
export const SSR_QUALITY = {
  low: { steps: 5, history: 0.75 },
  medium: { steps: 8, history: 0.7 },
  high: { steps: 14, history: 0.8 },
};

/** @param {Object} engine  needs engine.renderer and the atmosphere's hdrA (mipmapped) / hdrB */
export function installReflections(engine) {
  const r = engine.renderer, gl = engine.gl, glx = engine.glx, F = r.frame, T = r.targets, post = engine.post;
  if (post.reflectionsTraced === undefined) post.reflectionsTraced = 1.3;   // the darker street makes them count
  const H = { format: 'rgba16f', filter: 'linear' };
  r.addTarget('ssrTrace', [{ format: 'rgba16f', filter: 'nearest' }], 0.5);
  r.addTarget('ssrAccA', [H], 0.5);
  r.addTarget('ssrAccB', [H], 0.5);

  let P = null;
  const restore0 = r.restore;
  r.restore = () => { restore0(); P = null; };
  function programs() {
    if (P) return P;
    const fs = (name, src, samplers) => { const g = glx.program(name, FULLSCREEN_VS, src); g.use().samplers(samplers); return g; };
    P = {
      trace: fs('ssrTrace', SSR_TRACE_FS, { u_scene: 0, u_g2: 2, u_g3: 3 }),
      temporal: fs('ssrTemporal', SSR_TEMPORAL_FS, { u_cur: 0, u_hist: 1 }),
      comp: fs('ssrComp', SSR_COMPOSITE_FS, { u_refl: 0, u_g2: 2, u_g3: 3 }),
    };
    return P;
  }

  // last frame's camera, for the reprojection; a cut (or a resize) drops the history
  const prev = { x: 0, y: 0, shift: 0, hw: 1, hh: 1, w: 0, h: 0, ok: false };
  let flip = false, frameNo = 0;

  function run() {
    const Q = { ...(SSR_QUALITY[engine.quality.name] || SSR_QUALITY.high), ...(engine.quality.ssr || {}) };
    const k = +post.reflectionsTraced || 0;
    if (!(k > 0) || !(Q.steps > 0)) { prev.ok = false; return; }
    programs();
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const tr = T.ssrTrace, src = flip ? T.ssrAccA : T.ssrAccB, dst = flip ? T.ssrAccB : T.ssrAccA;
    flip = !flip;
    frameNo = (frameNo + 1) % 64;

    // 1 trace
    let p = P.trace.use();
    glx.bindTarget(tr);
    r.setFrameUniforms(p, tr.w, tr.h);
    p.f4('u_ssr', Q.steps, k, Math.min(6, Math.floor(Math.log2(Math.max(2, Math.min(F.w, F.h)))) - 3), 6);
    p.f4('u_full', F.w, F.h, frameNo, 0);
    glx.bindTex(0, T.hdrA.tex[0]);
    glx.bindTex(2, T.gbuffer.tex[2]);
    glx.bindTex(3, T.gbuffer.tex[3]);
    glx.drawFullscreen();

    // 2 temporal
    const jump = Math.abs(F.camX - prev.x) > 60 || Math.abs(F.camY - prev.y) > 60 || prev.w !== F.w || prev.h !== F.h;
    p = P.temporal.use();
    glx.bindTarget(dst);
    r.setFrameUniforms(p, dst.w, dst.h);
    p.f4('u_prev', prev.x, prev.y, prev.shift, 0);
    p.f4('u_prevView', prev.hw, prev.hh, 0, 0);
    p.f4('u_acc', prev.ok && !jump ? Q.history : 0, 0, 0, 0);
    glx.bindTex(0, tr.tex[0]);
    glx.bindTex(1, src.tex[0]);
    glx.drawFullscreen();
    Object.assign(prev, { x: F.camX, y: F.camY, shift: F.shiftY, hw: F.halfW, hh: F.halfH, w: F.w, h: F.h, ok: true });

    // 3 composite over the lit scene (alpha untouched: it is the optical depth the lens reads)
    p = P.comp.use();
    glx.bindTarget(T.hdrB);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    glx.bindTex(0, dst.tex[0]);
    glx.bindTex(2, T.gbuffer.tex[2]);
    glx.bindTex(3, T.gbuffer.tex[3]);
    glx.drawFullscreen();
    gl.disable(gl.BLEND);
  }

  return { run };
}
