// AZAHAR engine - UPSCALING: the picture is drawn at an INTERNAL resolution (engine.display.height x the quality
// scale, see index.js resize) and the last pass of atmos.js, the cine lens, brings it to the native pixels of the
// canvas. That pass already resamples the graded picture (to turn and bend it), so the upscale costs no extra pass:
// only its filter changes.
//
//   engine.display.upscaler
//     'fsr'      AMD FidelityFX Super Resolution 1 (MIT): RCAS (robust contrast-adaptive sharpening) on the graded
//                picture at internal resolution, then EASU (edge-adaptive Lanczos, 12 taps) as the lens pass's
//                filter. The vignette, the aberration and the grain come after, at native resolution, and are never
//                sharpened. Edges stay hard: EASU stretches its kernel along them and clamps to the 4 nearest texels
//                (no halo), which suits the sharp-bilinear texels of the G-buffer (see shaders/gbuffer.js).
//     'bicubic'  the lens pass's own Catmull-Rom (softer); RCAS still runs when display.sharpness > 0
//   engine.display.sharpness   0..1 (0 = no RCAS; 1 = FSR's strongest)
// Both act only while the internal picture is smaller than the canvas (more than 4 %); at native size the lens
// pass is exactly what it was.
//
// WHY NOT TEMPORAL (TAAU / FSR 2-3 / XeSS / DLSS): DLSS, XeSS and FSR 3-4 do not exist in WebGL; a temporal
// upscaler needs jittered frames and motion vectors, and here every layer moves with its own parallax, the slices of
// a stack slide over each other, rain and sparks are drawn after the lens and the grain changes every frame: the
// history would ghost on exactly the pixel edges the art lives on. WebGL2 also lacks textureGather.

import { FULLSCREEN_VS } from './glx.js';
import { LENS_FS } from './shaders/atmos.js';

/** EASU of FSR 1 (FsrEasuF), sampling the lens pass's u_src at a source uv; u_li.zw = source size in px. */
const EASU_GLSL = `
vec3 easuTexel(ivec2 p, ivec2 hi) { return texelFetch(u_src, clamp(p, ivec2(0), hi), 0).rgb; }
float easuLuma(vec3 c) { return c.b * 0.5 + (c.r * 0.5 + c.g); }
void easuSet(inout vec2 dir, inout float len, float w, float lA, float lB, float lC, float lD, float lE) {
  float lenX = abs(lD - lB) / max(max(abs(lD - lC), abs(lC - lB)), 1e-5);
  dir.x += (lD - lB) * w;
  lenX = clamp(lenX, 0.0, 1.0);
  len += lenX * lenX * w;
  float lenY = abs(lE - lA) / max(max(abs(lE - lC), abs(lC - lA)), 1e-5);
  dir.y += (lE - lA) * w;
  lenY = clamp(lenY, 0.0, 1.0);
  len += lenY * lenY * w;
}
void easuTap(inout vec3 aC, inout float aW, vec2 off, vec2 dir, vec2 len2, float lob, float clp, vec3 c) {
  vec2 v = vec2(off.x * dir.x + off.y * dir.y, off.y * dir.x - off.x * dir.y) * len2;
  float d2 = min(dot(v, v), clp);
  float wB = 0.4 * d2 - 1.0, wA = lob * d2 - 1.0;
  wB *= wB; wA *= wA;
  float w = (1.5625 * wB - 0.5625) * wA;
  aC += c * w; aW += w;
}
vec3 easu(vec2 uv) {
  vec2 pp = uv * u_li.zw - 0.5;
  vec2 fp = floor(pp);
  pp -= fp;
  ivec2 o = ivec2(fp), hi = ivec2(u_li.zw) - 1;
  //    b c
  //  e f g h
  //  i j k l
  //    n m
  vec3 b = easuTexel(o + ivec2(0, -1), hi), c = easuTexel(o + ivec2(1, -1), hi);
  vec3 e = easuTexel(o + ivec2(-1, 0), hi), f = easuTexel(o, hi), g = easuTexel(o + ivec2(1, 0), hi), h = easuTexel(o + ivec2(2, 0), hi);
  vec3 i = easuTexel(o + ivec2(-1, 1), hi), j = easuTexel(o + ivec2(0, 1), hi), k = easuTexel(o + ivec2(1, 1), hi), l = easuTexel(o + ivec2(2, 1), hi);
  vec3 n = easuTexel(o + ivec2(0, 2), hi), m = easuTexel(o + ivec2(1, 2), hi);
  float bL = easuLuma(b), cL = easuLuma(c), eL = easuLuma(e), fL = easuLuma(f), gL = easuLuma(g), hL = easuLuma(h);
  float iL = easuLuma(i), jL = easuLuma(j), kL = easuLuma(k), lL = easuLuma(l), nL = easuLuma(n), mL = easuLuma(m);
  // direction and length of the edge, from the four '+' crosses round f, g, j, k (bilinear weights)
  vec2 dir = vec2(0.0);
  float len = 0.0;
  easuSet(dir, len, (1.0 - pp.x) * (1.0 - pp.y), bL, eL, fL, gL, jL);
  easuSet(dir, len, pp.x * (1.0 - pp.y), cL, fL, gL, hL, kL);
  easuSet(dir, len, (1.0 - pp.x) * pp.y, fL, iL, jL, kL, nL);
  easuSet(dir, len, pp.x * pp.y, gL, jL, kL, lL, mL);
  float dirR = dot(dir, dir);
  bool zro = dirR < 1.0 / 32768.0;
  dirR = zro ? 1.0 : inversesqrt(dirR);
  dir.x = zro ? 1.0 : dir.x;
  dir *= dirR;
  len *= 0.5; len *= len;
  // the kernel: stretched along the edge, squeezed across it; its window from sqrt(2) to a little over 2
  float stretch = dot(dir, dir) / max(abs(dir.x), abs(dir.y));
  vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
  float lob = 0.5 + ((1.0 / 4.0 - 0.04) - 0.5) * len;
  float clp = 1.0 / lob;
  vec3 aC = vec3(0.0);
  float aW = 0.0;
  easuTap(aC, aW, vec2(0.0, -1.0) - pp, dir, len2, lob, clp, b);
  easuTap(aC, aW, vec2(1.0, -1.0) - pp, dir, len2, lob, clp, c);
  easuTap(aC, aW, vec2(-1.0, 1.0) - pp, dir, len2, lob, clp, i);
  easuTap(aC, aW, vec2(0.0, 1.0) - pp, dir, len2, lob, clp, j);
  easuTap(aC, aW, vec2(0.0, 0.0) - pp, dir, len2, lob, clp, f);
  easuTap(aC, aW, vec2(-1.0, 0.0) - pp, dir, len2, lob, clp, e);
  easuTap(aC, aW, vec2(1.0, 1.0) - pp, dir, len2, lob, clp, k);
  easuTap(aC, aW, vec2(2.0, 1.0) - pp, dir, len2, lob, clp, l);
  easuTap(aC, aW, vec2(2.0, 0.0) - pp, dir, len2, lob, clp, h);
  easuTap(aC, aW, vec2(1.0, 0.0) - pp, dir, len2, lob, clp, g);
  easuTap(aC, aW, vec2(1.0, 2.0) - pp, dir, len2, lob, clp, m);
  easuTap(aC, aW, vec2(0.0, 2.0) - pp, dir, len2, lob, clp, n);
  // no ringing: clamped to the 4 nearest texels
  return clamp(aC / aW, min(min(f, g), min(j, k)), max(max(f, g), max(j, k)));
}
`;

/** RCAS of FSR 1 (FsrRcasF, without its noise test: the grain is added later): u_sharp = exp2(-stops). */
const RCAS_FS = `
uniform sampler2D u_src;
uniform float u_sharp;
out vec4 o_color;
vec3 px(ivec2 p, ivec2 hi) { return clamp(texelFetch(u_src, clamp(p, ivec2(0), hi), 0).rgb, 0.0, 1.0); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), hi = textureSize(u_src, 0) - 1;
  //    b
  //  d e f
  //    h
  vec3 b = px(p + ivec2(0, 1), hi), d = px(p + ivec2(-1, 0), hi), e = px(p, hi), f = px(p + ivec2(1, 0), hi), h = px(p + ivec2(0, -1), hi);
  vec3 mn4 = min(min(b, d), min(f, h)), mx4 = max(max(b, d), max(f, h));
  vec3 hitMin = min(mn4, e) / max(4.0 * mx4, 1e-5);
  vec3 hitMax = (1.0 - max(mx4, e)) / min(4.0 * mn4 - 4.0, -1e-5);
  vec3 lobe3 = max(-hitMin, hitMax);
  float lobe = max(-(0.25 - 1.0 / 16.0), min(max(lobe3.r, max(lobe3.g, lobe3.b)), 0.0)) * u_sharp;
  o_color = vec4((lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0), 1.0);
}`;

const CATMULL = 'vec3 col = catmullRom(uv);';

/**
 * Install the upscaler on an engine (after the atmosphere: atmos.js calls r.upscale in its lens pass).
 * @param {Object} engine
 */
export function installUpscale(engine) {
  const r = engine.renderer, glx = engine.glx, gl = engine.gl, F = r.frame;
  r.addTarget('sharp', [{ format: 'rgba8', filter: 'linear' }]);
  const easuSrc = LENS_FS.includes(CATMULL) && LENS_FS.includes('void main()')
    ? LENS_FS.replace(CATMULL, 'vec3 col = easu(uv);').replace('void main()', EASU_GLSL + '\nvoid main()')
    : null;
  if (!easuSrc) console.warn('[upscale] the lens shader changed: EASU is off, the lens keeps its Catmull-Rom');
  let P = null;
  const programs = () => {
    if (P) return P;
    P = { rcas: glx.program('upRcas', FULLSCREEN_VS, RCAS_FS), easu: easuSrc ? glx.program('atmLensEasu', FULLSCREEN_VS, easuSrc) : null };
    P.rcas.use().samplers({ u_src: 0 });
    if (P.easu) P.easu.use().samplers({ u_src: 0 });
    return P;
  };
  const restore0 = r.restore;
  r.restore = () => { restore0(); P = null; };

  r.upscale = {
    /** canvas px per internal px (1 = native; > 1 = upscaled) */
    get ratio() { return gl.drawingBufferHeight / Math.max(F.outH, 1); },
    /** true while the picture is upscaled by more than 4 % */
    get active() { return this.ratio > 1.04; },
    /**
     * RCAS of the graded picture into targets.sharp (when upscaling and display.sharpness > 0), else the source.
     * @param {Object} src  a target (atmos.js: targets.graded)
     * @returns {Object} the target the lens pass should read
     */
    sharpen(src) {
      const D = engine.display, s = Math.min(1, Math.max(0, +D.sharpness || 0));
      if (!this.active || s <= 0) return src;
      const p = programs().rcas.use();
      glx.bindTarget(r.targets.sharp);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      glx.bindTex(0, src.tex[0]);
      p.f1('u_sharp', Math.pow(2, -2 * (1 - s)));
      glx.drawFullscreen();
      return r.targets.sharp;
    },
    /** the lens program with EASU as its filter (upscaler 'fsr' while upscaling), or null = the lens's own */
    lensProgram() {
      return this.active && engine.display.upscaler !== 'bicubic' ? programs().easu : null;
    },
  };
}
