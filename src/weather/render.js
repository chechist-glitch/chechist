// AZAHAR weather - the GL side: draws the weather inside the atmosphere chain through engine.atmos.hooks.
//
//   forward hook (into hdrB, before the lens blur):  rain curtains + ground fog in depth sheets (1 draw),
//                                                    water running down the shop windows (1 draw)
//   lens hook (into hdrA, after the lens blur):      big out-of-focus drops right in front of the lens (1 draw)
//
// Everything reads `look` (filled every frame by src/weather/index.js from the director). Draw calls are counted
// in glx.drawCalls like the rest and in look.draws.

import { FULLSCREEN_VS } from '../engine/glx.js';
import { SHEETS_FS, DROPS_VS, DROPS_FS, GLASS_VS, GLASS_FS } from '../engine/shaders/weather.js';

/**
 * @param {Object} engine  createEngine() result (needs engine.atmos, from atmos.js)
 * @param {Object} look    live parameters (see index.js)
 */
export function installWeatherRender(engine, look) {
  const api = engine.atmos;
  if (!api) throw new Error('weather: the engine has no atmosphere stage (engine.atmos)');
  const { gl, glx, r } = api;
  let P = null, vao = null;
  const glassData = new Float32Array(64);

  function programs() {
    if (P) return P;
    P = {};
    P.sheets = glx.program('wxSheets', FULLSCREEN_VS, SHEETS_FS);
    P.sheets.use().samplers({ u_g3: 3, u_glow: 5 });
    P.drops = glx.program('wxDrops', DROPS_VS, DROPS_FS);
    P.drops.use().samplers({ u_glow: 5 });
    P.glass = glx.program('wxGlass', GLASS_VS, GLASS_FS);
    P.glass.use().samplers({ u_g3: 3, u_glow: 5 });
    vao = gl.createVertexArray();
    return P;
  }
  const restore0 = r.restore;
  r.restore = () => { restore0(); P = null; vao = null; };

  const fogLit = (p) => p.f3('u_fogLit', look.fogLit[0], look.fogLit[1], look.fogLit[2]);

  function forward(a) {
    look.cpuDraw = 0;
    if (!look.enabled) return;
    const c0 = performance.now();
    programs();
    const T = a.T;
    let draws = 0;
    glx.bindTex(3, T.gbuffer.tex[3]);
    glx.bindTex(5, a.glowTex());
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);

    // ---- sheets: rain curtains and ground fog at many depths
    if (look.sheets && (look.rain > 0.005 || look.fogDens > 1e-6 || look.veil > 1e-6)) {
      const p = P.sheets.use();
      r.setFrameUniforms(p);
      a.setDof(p);
      p.f4('u_wr', look.rain, look.slant, look.fallSpeed, look.streakBright);
      p.f4('u_wf', look.fogDens, look.fogHeight, look.fogDrift, look.veil);
      p.f4('u_wl', look.glowGain * a.glowNorm(), look.flash, look.nSheets, look.zFar);
      p.f4('u_wn', look.zNear, look.streakDensity, look.cold, 0);
      fogLit(p);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      glx.drawFullscreen();
      glx.drawCalls++; draws++;
    }

    // ---- water on the shop windows
    const n = Math.min(16, look.glass.length);
    if (n && look.wet > 0.05) {
      for (let i = 0; i < n; i++) {
        const g = look.glass[i];
        glassData[i * 4] = g.x0; glassData[i * 4 + 1] = g.x1; glassData[i * 4 + 2] = g.top; glassData[i * 4 + 3] = g.z;
      }
      const p = P.glass.use();
      r.setFrameUniforms(p);
      p.fv('u_glass', 4, glassData);
      p.f4('u_gw', look.wet, look.rain, look.glassBright, a.glowNorm());
      fogLit(p);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      glx.drawCalls++; draws++;
    }
    look.draws = draws;
    look.cpuDraw += performance.now() - c0;
  }

  function lens(a) {
    if (!look.enabled || !(look.drops > 0)) return;
    const c0 = performance.now();
    programs();
    glx.bindTarget(a.T.hdrA);
    glx.bindTex(5, a.glowTex());
    const p = P.drops.use();
    r.setFrameUniforms(p);
    a.setDof(p);
    p.f4('u_drop', look.fallSpeed * 1.1, look.slant, look.dropBright, a.glowNorm());
    p.f4('u_dropBox', -330, -150, 0, 0);
    fogLit(p);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, look.drops);
    glx.drawCalls++;
    look.draws++;
    look.cpuDraw += performance.now() - c0;
  }

  api.hooks.forward.push(forward);
  api.hooks.lens.push(lens);
  return { remove() { api.hooks.forward.splice(api.hooks.forward.indexOf(forward), 1); api.hooks.lens.splice(api.hooks.lens.indexOf(lens), 1); } };
}
