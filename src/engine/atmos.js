// AZAHAR engine - atmosphere and optics: everything between the lit scene and the canvas.
//
//   installAtmosphere(engine)      called once by createEngine, after the renderer exists
//
// One pass ('atmosphere', inserted in place of the plain resolve) runs this chain on HDR targets:
//
//   glow      very wide blur of the lit scene (pyramid)            -> the haze glows with the light around it
//   shafts    ray-marched in-scattering of lights with volumetric > 0, shadowed by the caster planes (half res)
//   fog       scene x transmittance + haze colour + glow + shafts  -> hdrA  (alpha = world depth)
//   reflect   wet-ground reflections, exact per art layer           -> hdrB  (alpha = OPTICAL depth)
//   forward   'add' / 'alpha' sprites, particles, rain              -> into hdrB
//   lens      depth of field with bokeh (half-res gather)           \
//   fg        foreground layers (z < FG_Z): lit apart, disc-blurred  > -> hdrA
//   bloom     soft-threshold pyramid                                /
//   final     bloom, exposure, filmic curve, grade                                              > graded
//   lens      cine lens (pitch, roll, fisheye: lens.js), chromatic aberration, vignette, grain    > canvas
//
// Look parameters live in engine.post (see POST_DEFAULTS), fog in scene.fog, rain in scene.rain; all are plain
// numbers that can be changed at any time. Extra debug views: nopost, haze, shafts, glow, reflect, coc, bloom, fg.

import { CAM_D, FG_Z } from '../constants.js';
import { FULLSCREEN_VS } from './glx.js';
import { SpriteList, DEBUG_VIEWS, lookReach, lookFalloff } from './renderer.js';
import { SPRITE_VS } from './shaders/gbuffer.js';
import {
  VOL_FS, VOL_BLUR_FS, PYR_DOWN_FS, PYR_UP_FS, FOG_FS, REFLECT_FS, FORWARD_FS, PARTICLE_VS, PARTICLE_FS, RAIN_VS, RAIN_FS, PLUME_VS, PLUME_FS, SPLASH_VS, SPLASH_FS,
  DOF_DOWN_FS, DOF_GATHER_FS, FG_PACK_FS, FG_BLUR_FS, DOF_COMPOSITE_FS, FINAL_FS, LENS_FS, SHOW_FS,
} from './shaders/atmos.js';

/** Lottes' filmic curve x^a / (x^(a d) b + c) through (0.18, mid) and (white, 1): [a, d, b, c] for FINAL_FS. */
function filmicCurve(a, d, white, mid) {
  const mi = 0.18, ha = white ** a, had = white ** (a * d), ma = mi ** a, mad = mi ** (a * d);
  const b = (-ma + ha * mid) / ((had - mad) * mid), c = (had * ma - ha * mad * mid) / ((had - mad) * mid);
  return [a, d, b, c];
}

/** Defaults merged into engine.post (existing keys win). Lengths are in REFERENCE px (the 320 px tall frame). */
export const POST_DEFAULTS = {
  /** master switch: false = the plain resolve of stage E1 */
  enabled: true,
  /** bloom: strength, radiance where it starts (soft knee), gain of each coarser level (> 1 = wider halos). Look 3:
   *  a higher threshold and coarse levels that fade (< 1): the glow stays around what is bright, no veil over all */
  bloom: 0.5, bloomThreshold: 1.1, bloomKnee: 0.35, bloomSpread: 0.78,
  /** LIGHT (look 3): the radius of the point and tube lights x lightReach (neon, windows, signs, fills), of the spots
   *  x spotReach (lamps and headlamps: their cone makes the pool; in the lighting, the shafts and the lights of the
   *  haze and the smoke), the
   *  inverse-square core h = max(size, falloff x lightFalloff x radius) (smaller = a hot pool and a fast, physical
   *  fall), its intensity x lightGain (the pools keep their heart); ambient x the scene's hemisphere ambient (base pass
   *  and haze). 1, 1, 1, 1 = the light as before. */
  lightReach: 0.72, spotReach: 1, lightFalloff: 0.5, lightGain: 1.5, ambient: 0.65,
  /** tonemap: 0 = the ACES fit as before; 1 = filmic on the brightest channel (keeps the hue of neon and light, a
   *  real toe for the blacks and a long shoulder for the highlights): toe contrast, shoulder, white point (scene
   *  radiance that maps to white), mid grey out, how much of a plain per-channel curve is mixed in at the top */
  tonemap: 1, toneContrast: 1.32, toneShoulder: 0.96, toneWhite: 9, toneMid: 0.2, toneDesat: 0.3,
  /** how much the haze glows with the light of the scene (0 = plain fog colour only) */
  scatter: 1.0,
  /** volumetric light: global strength, and how much drifting smoke texture the shafts show (0..1) */
  shafts: 0.6, shaftMax: 0.3, shaftNoise: 0.5,
  /** wet ground: reflection strength, roughness blur, how far ripples bend the image */
  reflections: 1.0, reflectionBlur: 1.0, ripple: 3,
  /** lens: 0 = everything sharp. World depths focusNear..focusFar are perfectly sharp. dofNear / dofFar = blur
   *  growth in front of / behind that zone, dofMaxNear / dofMaxFar = largest blur radius, bokeh = highlight boost */
  dof: 1, focusNear: -34, focusFar: 64, dofNear: 14, dofFar: 5.5, dofMaxNear: 11, dofMaxFar: 4.2, bokeh: 0.5,
  /** finishing: vignette 0..1, grain amplitude, chromatic aberration at the corners, saturation, contrast */
  vignette: 0.4, grain: 0.03, chroma: 0.45, saturation: 1.06, contrast: 1.05,
  /** split toning (added in display space) and the colour of the lifted blacks */
  shadowTint: [-0.010, 0.003, 0.016], highTint: [0.018, 0.006, -0.018], lift: [0.002, 0.003, 0.006],
  /** rain: drops at intensity 1, fall speed (world px / s), exposure time of a streak (s), brightness */
  rainDrops: 5200, rainSpeed: 560, rainStreak: 0.034, rainBrightness: 0.5,
  /** smoke / steam plumes (scene.addPlume): opacity, how much the light of the scene around them colours them,
   *  how much the volumetric shafts light them, gain of the key lights on them */
  plumes: 1, plumeGlow: 0.9, plumeShafts: 1.2, plumeLight: 1.0,
  /** plume look 2 (0 = the first look): diffuse (big soft billows, wider and softer, long soft dying), extra
   *  opacity, puffing (the sources puff and the plumes breathe with the gusts) */
  plumeDiffuse: 0, plumeOpacity: 0, plumePuff: 0,
  /** rain extras, all 0 = off (as before): splashes on the ground at intensity 1, their period (s), crown size
   *  (world px) and brightness; rain curtains inside the light shafts (0..1) */
  splashes: 0, splashPeriod: 0.5, splashSize: 3.2, splashBrightness: 3.0, rainCurtains: 0,
  /** look 2 (all 0 = the look as before): specular model with fresnel and wet darkening (0..1), contact shadow
   *  between layers (0..1) and its radius (ref px), emissive bleed into the haze, drifting fog banks, grading LUT
   *  mix (0..1, engine.setLut(fn) changes it), film-like grain distribution (0 / 1) */
  specModel: 0, layerAO: 0, layerAORadius: 3, bleed: 0, fogNoise: 0, lut: 0, filmGrain: 0,
  /** bokeh 2 (0 = as before): rim + extra highlight gain of the discs of the lens blur; highlight gain of the
   *  discs of the blurred foreground layers */
  bokehRim: 0, fgBokeh: 0,
};

/**
 * The default grading of the LUT (display-space sRGB in, out): teal shadows, warm highlights, greens pulled to
 * teal, a little vibrance for the neon hues, desaturated deep shadows, a gentle S-curve.
 */
export function defaultGrade(r, g, b) {
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // rgb -> hsv
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 1e-6) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  let s = mx > 0 ? d / mx : 0, v = mx;
  // greens / yellow-greens towards teal
  if (h > 70 && h < 160) h += 22 * Math.sin((h - 70) / 90 * Math.PI);
  // vibrance for the mid saturations (neons keep their punch, greys stay grey)
  s = Math.min(1, s * (1 + 0.4 * (1 - s) * Math.min(1, s * 3)) + 0.04 * s);
  // deep shadows lose colour
  s *= 0.9 + 0.1 * Math.min(1, l / 0.25);
  // hsv -> rgb
  const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
  let rr, gg, bb;
  if (h < 60) [rr, gg, bb] = [c, x, 0]; else if (h < 120) [rr, gg, bb] = [x, c, 0]; else if (h < 180) [rr, gg, bb] = [0, c, x];
  else if (h < 240) [rr, gg, bb] = [0, x, c]; else if (h < 300) [rr, gg, bb] = [x, 0, c]; else [rr, gg, bb] = [c, 0, x];
  rr += m; gg += m; bb += m;
  // split toning and an S-curve on the luminance
  const sh = (1 - l) * (1 - l), hi = l * l;
  rr += -0.012 * sh + 0.04 * hi; gg += 0.006 * sh + 0.014 * hi; bb += 0.026 * sh - 0.03 * hi;
  const l2 = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
  const curve = l2 + 0.12 * (l2 - 0.5) * (1 - Math.abs(2 * l2 - 1));
  const k = l2 > 1e-4 ? curve / l2 : 1;
  return [rr * k, gg * k, bb * k];
}


/** Defaults of scene.addPlume(). Every field of the returned plume is live. */
export const PLUME_DEFAULTS = {
  x: 0, y: 0, z: 0, enabled: true,
  /** height of the column and its width at the source (world px), width at the top as a factor of the base */
  h: 120, w: 14, spread: 3.2,
  /** horizontal drift of the top per px of height (wind, + = to the right) */
  wind: 0.12,
  /** rise speed of the gas (world px / s), optical density, albedo (linear) */
  rise: 18, density: 0.6, color: [0.8, 0.84, 0.9],
  /** 'steam' (white, scatters forward) or 'smoke' (grey, absorbs) */
  kind: 'steam',
  /** extra depth sheets: the plume is drawn `sheets` times, spread over `depth` world px of z (volume by layers) */
  sheets: 1, depth: 8,
  /** false = unlit (colour shown as is); opacity multiplier; soft 0..1 = less detail and softer edges (smoke right
   *  in front of the lens, out of focus) */
  lit: true, alpha: 1, seed: 0, soft: 0,
};
const MAX_PLUMES = 128;

/** Defaults merged into scene.fog. */
const FOG_DEFAULTS = { density: 0.0009, heightFalloff: 0.004, start: 0, max: 0.97, color: null, tint: [1, 1, 1] };

const VIEWS = ['nopost', 'haze', 'shafts', 'glow', 'reflect', 'coc', 'bloom', 'fg'];
const SHAFT_GAIN = 3.5;
const MAX_PARTICLES = 4096;
const PF = 20;   // floats per simulated particle

/** Small deterministic PRNG (mulberry32). */
function makeRandom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * CPU particle system: scene.addEmitter() / scene.spawn() feed it, scene.update() advances it.
 * Deterministic for a given sequence of update(time, dt) calls.
 */
function createParticles(scene) {
  const d = new Float32Array(MAX_PARTICLES * PF);
  const order = new Uint16Array(MAX_PARTICLES);
  const rnd = makeRandom(0x5EED);
  let count = 0;

  // layout: 0 x 1 y 2 z 3 vx 4 vy 5 age 6 life 7 size0 8 size1 9 r 10 g 11 b 12 a0 13 a1 14 gravity 15 drag
  //         16 turbulence 17 shape 18 lit + 2 * additive 19 seed
  function spawn(p) {
    if (count >= MAX_PARTICLES) return;
    const o = count++ * PF;
    const size = p.size || [1, 1], alpha = p.alpha || [1, 0], color = p.color || [1, 1, 1];
    d[o] = p.x || 0; d[o + 1] = p.y || 0; d[o + 2] = p.z || 0;
    d[o + 3] = p.vx || 0; d[o + 4] = p.vy || 0;
    d[o + 5] = 0; d[o + 6] = Math.max(p.life || 1, 0.01);
    d[o + 7] = size[0]; d[o + 8] = size[1] === undefined ? size[0] : size[1];
    d[o + 9] = color[0]; d[o + 10] = color[1]; d[o + 11] = color[2];
    d[o + 12] = alpha[0]; d[o + 13] = alpha[1] === undefined ? 0 : alpha[1];
    d[o + 14] = p.gravity || 0; d[o + 15] = p.drag || 0; d[o + 16] = p.turbulence || 0;
    d[o + 17] = p.shape === 'soft' ? 1 : 0;
    d[o + 18] = (p.lit ? 1 : 0) + (p.blend === 'alpha' ? 0 : 2);
    d[o + 19] = rnd();
  }

  const tmp = { x: 0, y: 0, z: 0, vx: 0, vy: 0, life: 1, size: null, color: null, alpha: null, gravity: 0, drag: 0,
    turbulence: 0, shape: 'pixel', lit: false, blend: 'add' };
  function emit(e, n) {
    for (let i = 0; i < n; i++) {
      const ang = Math.atan2(e.vel[1], e.vel[0]) + (rnd() - 0.5) * 2 * e.spread;
      const sp = Math.hypot(e.vel[0], e.vel[1]) * (0.7 + 0.6 * rnd());
      const area = e.area;
      tmp.x = e.x + (area ? (rnd() - 0.5) * area[0] : 0);
      tmp.y = e.y + (area ? (rnd() - 0.5) * area[1] : 0);
      tmp.z = e.z + (e.depth ? (rnd() - 0.5) * e.depth : 0);
      tmp.vx = Math.cos(ang) * sp; tmp.vy = Math.sin(ang) * sp;
      tmp.life = e.life[0] + (e.life[1] - e.life[0]) * rnd();
      tmp.size = e.size; tmp.color = e.color; tmp.alpha = e.alpha;
      tmp.gravity = e.gravity; tmp.drag = e.drag; tmp.turbulence = e.turbulence;
      tmp.shape = e.shape; tmp.lit = e.lit; tmp.blend = e.blend;
      spawn(tmp);
    }
  }

  function update(time, dt) {
    const em = scene.emitters;
    for (let i = 0; i < em.length; i++) {
      const e = em[i];
      if (e._acc === undefined) e._acc = 0;
      let n = e._burst | 0;
      e._burst = 0;
      if (e.enabled && e.rate > 0) { e._acc += e.rate * dt; const k = Math.floor(e._acc); e._acc -= k; n += k; }
      if (n > 0) emit(e, Math.min(n, 512));
    }
    for (let i = 0; i < count;) {
      const o = i * PF;
      d[o + 5] += dt;
      if (d[o + 5] >= d[o + 6]) {
        count--;
        if (i !== count) d.copyWithin(o, count * PF, count * PF + PF);
        continue;
      }
      const tb = d[o + 16];
      if (tb !== 0) {
        const ph = d[o + 19] * 6.2831853;
        d[o + 3] += tb * Math.sin(d[o + 1] * 0.031 + time * 0.9 + ph) * dt;
        d[o + 4] += tb * 0.5 * Math.cos(d[o] * 0.027 + time * 0.7 + ph) * dt;
      }
      d[o + 4] -= d[o + 14] * dt;
      if (d[o + 15] !== 0) { const k = Math.exp(-d[o + 15] * dt); d[o + 3] *= k; d[o + 4] *= k; }
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt;
      i++;
    }
  }

  /** Write the instance data (far to near) into `out` (12 floats each); returns the number of instances. */
  function fill(out) {
    for (let i = 0; i < count; i++) order[i] = i;
    // insertion sort, far first (the order barely changes between frames); when a burst of new particles makes it
    // costly (a blast: hundreds at once), a full sort instead
    let moves = 0;
    const limit = count * 12;
    for (let i = 1; i < count && moves < limit; i++) {
      const v = order[i], z = d[v * PF + 2];
      let j = i - 1;
      while (j >= 0 && d[order[j] * PF + 2] < z) { order[j + 1] = order[j]; j--; moves++; }
      order[j + 1] = v;
    }
    if (moves >= limit) order.subarray(0, count).sort((a, b) => d[b * PF + 2] - d[a * PF + 2]);
    for (let i = 0; i < count; i++) {
      const o = order[i] * PF, q = i * 12;
      const t = d[o + 5] / d[o + 6];
      const soft = d[o + 17] > 0.5;
      let a = d[o + 12] + (d[o + 13] - d[o + 12]) * t;
      if (soft) a *= Math.min(1, t * 8);        // puffs fade in instead of popping
      const flags = d[o + 18];
      out[q] = d[o]; out[q + 1] = d[o + 1]; out[q + 2] = d[o + 2]; out[q + 3] = d[o + 7] + (d[o + 8] - d[o + 7]) * t;
      out[q + 4] = d[o + 9]; out[q + 5] = d[o + 10]; out[q + 6] = d[o + 11]; out[q + 7] = a;
      out[q + 8] = d[o + 17]; out[q + 9] = flags & 1; out[q + 10] = flags >= 2 ? 1 : 0; out[q + 11] = d[o + 19];
    }
    return count;
  }

  return { spawn, update, fill, get count() { return count; }, clear() { count = 0; } };
}

/**
 * Add the atmosphere stage to an engine.
 * @param {Object} engine  the object returned by createEngine (needs engine.renderer)
 */
export function installAtmosphere(engine) {
  const r = engine.renderer, gl = engine.gl, glx = engine.glx, F = r.frame, T = r.targets;
  const scene = engine.scene, post = engine.post;
  for (const k in POST_DEFAULTS) {
    if (post[k] === undefined) post[k] = Array.isArray(POST_DEFAULTS[k]) ? POST_DEFAULTS[k].slice() : POST_DEFAULTS[k];
  }
  for (const k in FOG_DEFAULTS) if (scene.fog[k] === undefined) scene.fog[k] = FOG_DEFAULTS[k];
  for (const v of VIEWS) if (!DEBUG_VIEWS.includes(v)) DEBUG_VIEWS.push(v);
  r.foregroundInGBuffer = false;
  /** extra forward passes (src/destruct/smoke.js): fn(ctx) after the particles and plumes, into the lit HDR target */
  r.forwardHooks = r.forwardHooks || [];
  const hookCtx = { gl, glx, F: r.frame, r, setFog: (p) => setFog(p), setPLights: (p) => setPLights(p), setDof: (p) => setDof(p) };          // foreground layers (z < FG_Z) are lit apart and disc-blurred, see stageForeground

  // ------------------------------------------------------------------------------------------------ particles
  const particles = createParticles(scene);
  scene.spawn = (p) => particles.spawn(p);
  scene.onUpdate((time, dt) => particles.update(time, dt));
  engine.particles = particles;

  // --------------------------------------------------------------------------------------------------- plumes
  scene.plumes = scene.plumes || [];
  let plumeSeed = 1;
  /** Add a smoke / steam plume (see PLUME_DEFAULTS). @returns {Object} the live plume */
  scene.addPlume = (o = {}) => {
    const pl = Object.assign({}, PLUME_DEFAULTS, o);
    pl.color = (o.color || PLUME_DEFAULTS.color).slice();
    if (!o.seed) pl.seed = (plumeSeed++ * 0.6180339887) % 1;
    scene.plumes.push(pl);
    return pl;
  };
  scene.removePlume = (pl) => { const i = scene.plumes.indexOf(pl); if (i >= 0) scene.plumes.splice(i, 1); };

  // -------------------------------------------------------------------------------------------------- targets
  const HDR = [{ format: 'rgba16f', filter: 'linear' }];
  r.addTarget('hdrA', [{ format: 'rgba16f', filter: 'linear', mips: true }]);
  r.addTarget('hdrB', HDR);
  r.addTarget('graded', HDR);                // display-space picture before the cine lens
  r.addTarget('vol', HDR, 0.5);
  r.addTarget('vol2', [{ format: 'rgba16f', filter: 'nearest' }], 0.5);
  r.addTarget('dofIn', HDR, 0.5);
  r.addTarget('dofOut', HDR, 0.5);
  r.addTarget('gbufferFg', [
    { format: 'rgba8', filter: 'nearest' }, { format: 'rgba16f', filter: 'nearest' },
    { format: 'rgba8', filter: 'nearest' }, { format: 'rgba16f', filter: 'nearest' },
  ], 0.5);
  r.addTarget('fgHDR', HDR, 0.5);
  r.addTarget('fgPack', [{ format: 'rgba16f', filter: 'nearest' }, { format: 'r16f', filter: 'nearest' }], 0.5);
  r.addTarget('fgBlur', HDR, 0.25);
  r.addTarget('fgBlur2', HDR, 0.25);
  const pyramid = (name, n) => {
    const a = [];
    for (let i = 0; i < n; i++) a.push(r.addTarget(name + i, HDR, 0.5 / (1 << i)));
    return a;
  };
  const glowPyr = pyramid('glow', 6);
  const bloomPyr = pyramid('bloom', 7);

  // ---------------------------------------------------------------------------------------------- grading LUT
  let lutTex = null, lutFn = defaultGrade;
  function buildLut() {
    const N = 32, data = new Uint8Array(N * N * N * 4);
    for (let b = 0; b < N; b++) for (let g = 0; g < N; g++) for (let rr = 0; rr < N; rr++) {
      const c = lutFn(rr / (N - 1), g / (N - 1), b / (N - 1));
      const i = (g * N * N + b * N + rr) * 4;
      for (let q = 0; q < 3; q++) data[i + q] = Math.max(0, Math.min(255, Math.round(c[q] * 255)));
      data[i + 3] = 255;
    }
    if (!lutTex) lutTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, lutTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N * N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  /** Replace the grading function of the LUT: fn(r, g, b) -> [r, g, b], display space 0..1 (rebuilt once). */
  engine.setLut = (fn) => { lutFn = fn || defaultGrade; if (lutTex) buildLut(); };

  // ------------------------------------------------------------------------------------------------- programs
  let P = null;
  function programs() {
    if (P) return P;
    const p = {};
    const fs = (name, src, samplers) => { const g = glx.program(name, FULLSCREEN_VS, src); g.use().samplers(samplers); return g; };
    p.vol = fs('atmVol', VOL_FS, { u_g3: 3, u_mask: 4 });
    p.volBlur = fs('atmVolBlur', VOL_BLUR_FS, { u_src: 0, u_g3: 3 });
    p.down = fs('atmDown', PYR_DOWN_FS, { u_src: 0 });
    p.up = fs('atmUp', PYR_UP_FS, { u_src: 0 });
    p.fog = fs('atmFog', FOG_FS, { u_scene: 0, u_g3: 3, u_vol: 4, u_glow: 5 });
    p.reflect = fs('atmReflect', REFLECT_FS, { u_scene: 0, u_g2: 2, u_g3: 3 });
    p.dofDown = fs('atmDofDown', DOF_DOWN_FS, { u_src: 0 });
    p.dofGather = fs('atmDofGather', DOF_GATHER_FS, { u_src: 0 });
    p.fgPack = fs('atmFgPack', FG_PACK_FS, { u_color: 0, u_g0: 1, u_g3: 2 });
    p.fgBlur = fs('atmFgBlur', FG_BLUR_FS, { u_color: 0, u_coc: 1 });
    p.dofComp = fs('atmDofComp', DOF_COMPOSITE_FS, { u_sharp: 0, u_blur: 1, u_fg: 2 });
    p.final = fs('atmFinal', FINAL_FS, { u_scene: 0, u_bloom: 1, u_lut: 2 });
    p.lensOut = fs('atmLens', LENS_FS, { u_src: 0 });
    p.show = fs('atmShow', SHOW_FS, { u_src: 0 });
    p.forward = glx.program('atmForward', SPRITE_VS, FORWARD_FS);
    p.forward.use().samplers({ u_albedo: 0, u_emissive: 2, u_g3: 3 });
    p.particle = glx.program('atmParticle', PARTICLE_VS, PARTICLE_FS);
    p.particle.use().samplers({ u_g3: 3 });
    p.rain = glx.program('atmRain', RAIN_VS, RAIN_FS);
    p.rain.use().samplers({ u_g3: 3 });
    p.splash = glx.program('atmSplash', SPLASH_VS, SPLASH_FS);
    p.splash.use().samplers({ u_g3: 3 });   // read in the vertex shader too
    p.plume = glx.program('atmPlume', PLUME_VS, PLUME_FS);
    p.plume.use().samplers({ u_g3: 3, u_glow: 5, u_vol: 4 });
    P = p;
    return p;
  }

  // ------------------------------------------------------------------------------------- particle / rain buffers
  let instData = new Float32Array(MAX_PARTICLES * 12);
  let partVao = null, partVbo = null, emptyVao = null, plumeVao = null, plumeVbo = null;
  const plumeData = new Float32Array(MAX_PLUMES * 16);
  function initBuffers() {
    plumeVao = gl.createVertexArray();
    plumeVbo = gl.createBuffer();
    gl.bindVertexArray(plumeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, plumeVbo);
    gl.bufferData(gl.ARRAY_BUFFER, plumeData.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 4; k++) {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 64, k * 16);
      gl.vertexAttribDivisor(k, 1);
    }
    partVao = gl.createVertexArray();
    partVbo = gl.createBuffer();
    emptyVao = gl.createVertexArray();
    gl.bindVertexArray(partVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, partVbo);
    gl.bufferData(gl.ARRAY_BUFFER, instData.byteLength, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 3; k++) {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, 4, gl.FLOAT, false, 48, k * 16);
      gl.vertexAttribDivisor(k, 1);
    }
    gl.bindVertexArray(null);
  }
  initBuffers();
  const fgList = new SpriteList(gl);
  const fwList = new SpriteList(gl);

  const restore0 = r.restore;
  r.restore = () => { restore0(); P = null; lutTex = null; initBuffers(); fgList.initGL(); fwList.initGL(); };

  // -------------------------------------------------------------------------------------------- shared uniforms
  const fogColor = [0, 0, 0];
  function setFog(p) {
    const fog = scene.fog, sky = scene.sky, tint = fog.tint || [1, 1, 1];
    for (let i = 0; i < 3; i++) fogColor[i] = (fog.color ? fog.color[i] : sky.horizon[i] * 0.55 + sky.glow[i] * 0.2) * tint[i];
    p.f4('u_fog', fog.density, fog.heightFalloff, fog.start, fog.max);
    p.f3('u_fogColor', fogColor[0], fogColor[1], fogColor[2]);
  }
  function setDof(p) {
    const on = post.dof > 0 && engine.quality.dof !== false;
    p.f4('u_dof', post.focusNear, post.focusFar, on ? post.dofNear * post.dof : 0, on ? post.dofFar * post.dof : 0);
    p.f2('u_dofMax', post.dofMaxNear, post.dofMaxFar);
  }
  function setLight(p, L, shadows) {
    const k = L.driver ? L.intensity * L.driver.value : L.intensity;
    const type = L.type === 'spot' ? 1 : (L.type === 'tube' ? 2 : 0);
    p.f4('u_lpos', L.x, L.y, L.z, L.radius * lookReach(L, post));
    p.f4('u_lpos2', L.x2, L.y2, L.z2, type);
    p.f4('u_lcolor', L.color[0] * k, L.color[1] * k, L.color[2] * k, Math.max(L.size, 0.01));
    const dl = Math.sqrt(L.dirX * L.dirX + L.dirY * L.dirY + L.dirZ * L.dirZ) || 1;
    p.f4('u_ldir', L.dirX / dl, L.dirY / dl, L.dirZ / dl, Math.max(L.size, L.falloff * lookFalloff(L, post) * L.radius * lookReach(L, post), 1));
    const outer = Math.cos(Math.min(L.angle, 3.1));
    const inner = Math.cos(Math.min(L.angle, 3.1) * (1 - Math.min(Math.max(L.softness, 0.02), 1)));
    p.f4('u_lcone', outer, Math.max(inner, outer + 1e-4), L.castShadow && shadows ? 1 : 0, 0);
  }

  // the strongest lights of the frame, for particles and rain
  const plPos = new Float32Array(32), plCol = new Float32Array(32), plDir = new Float32Array(32), plCone = new Float32Array(32);
  const plPick = [];
  let plN = 0;
  const ambient = [0, 0, 0];
  function pickLights() {
    const vis = r.visibleLights;
    plPick.length = 0;
    for (let i = 0; i < vis.length; i++) plPick.push(vis[i]);
    const score = (L) => (L.driver ? L.intensity * L.driver.value : L.intensity) * L.radius * (L.color[0] + L.color[1] + L.color[2]);
    plPick.sort((a, b) => score(b) - score(a));
    plN = Math.min(8, plPick.length);
    for (let i = 0; i < plN; i++) {
      const L = plPick[i], k = L.driver ? L.intensity * L.driver.value : L.intensity, o = i * 4;
      let x = L.x, y = L.y, z = L.z, rad = L.radius * lookReach(L, post);
      if (L.type === 'tube') {
        x = (L.x + L.x2) * 0.5; y = (L.y + L.y2) * 0.5; z = (L.z + L.z2) * 0.5;
        rad += 0.5 * Math.hypot(L.x2 - L.x, L.y2 - L.y, L.z2 - L.z);
      }
      plPos[o] = x; plPos[o + 1] = y; plPos[o + 2] = z; plPos[o + 3] = rad;
      plCol[o] = L.color[0] * k; plCol[o + 1] = L.color[1] * k; plCol[o + 2] = L.color[2] * k;
      plCol[o + 3] = Math.max(L.size, L.falloff * lookFalloff(L, post) * L.radius * lookReach(L, post), 1);
      const dl = Math.hypot(L.dirX, L.dirY, L.dirZ) || 1;
      plDir[o] = L.dirX / dl; plDir[o + 1] = L.dirY / dl; plDir[o + 2] = L.dirZ / dl; plDir[o + 3] = L.type === 'spot' ? 1 : 0;
      const outer = Math.cos(Math.min(L.angle, 3.1));
      plCone[o] = outer; plCone[o + 1] = Math.max(Math.cos(Math.min(L.angle, 3.1) * (1 - Math.min(Math.max(L.softness, 0.02), 1))), outer + 1e-4);
    }
    const a = scene.ambient;
    for (let i = 0; i < 3; i++) ambient[i] = (a.sky[i] + a.ground[i]) * 0.5 * (post.ambient === undefined ? 1 : post.ambient);
  }
  function setPLights(p) {
    p.fv('u_plPos', 4, plPos); p.fv('u_plCol', 4, plCol); p.fv('u_plDir', 4, plDir); p.fv('u_plCone', 4, plCone);
    p.i1('u_plN', plN);
    p.f3('u_ambient', ambient[0], ambient[1], ambient[2]);
  }

  // ---------------------------------------------------------------------------------------------------- stages

  /** Blur pyramid of `tex` into `levels` (level 0 = widest sum). Returns the factor that normalises level 0. */
  function buildPyramid(levels, n, tex, w, h, pre, spread) {
    gl.disable(gl.BLEND);
    let p = P.down.use();
    for (let i = 0; i < n; i++) {
      glx.bindTarget(levels[i]);
      glx.bindTex(0, tex);
      p.f2('u_texel', 1 / w, 1 / h);
      if (i === 0 && pre) p.f4('u_pre', pre[0], pre[1], pre[2], 1); else p.f4('u_pre', 0, 0, 0, 0);
      glx.drawFullscreen();
      tex = levels[i].tex[0]; w = levels[i].w; h = levels[i].h;
    }
    p = P.up.use();
    p.f1('u_gain', spread);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = n - 2; i >= 0; i--) {
      glx.bindTarget(levels[i]);
      glx.bindTex(0, levels[i + 1].tex[0]);
      p.f2('u_texel', 1 / levels[i + 1].w, 1 / levels[i + 1].h);
      glx.drawFullscreen();
    }
    gl.disable(gl.BLEND);
    let norm = 0, g = 1;
    for (let k = 0; k < n; k++) { norm += g; g *= spread; }
    return 1 / norm;
  }

  function stageShafts() {
    const t = T.vol;
    glx.bindTarget(t);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const steps = engine.quality.volSteps | 0;
    if (!(post.shafts > 0) || steps < 1 || !(scene.fog.density > 0)) { blurShafts(); return; }
    const vis = r.visibleLights, rects = r.lightRects;
    const p = P.vol.use();
    r.setFrameUniforms(p, t.w, t.h);
    r.setShadowUniforms(p, 4);
    setFog(p);
    glx.bindTex(3, T.gbuffer.tex[3]);
    const shadows = engine.quality.shadows !== false && engine.quality.volShadows !== false;
    const sx = t.w / F.w, sy = t.h / F.h;
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.enable(gl.SCISSOR_TEST);
    for (let i = 0; i < vis.length; i++) {
      const L = vis[i];
      if (!(L.volumetric > 0)) continue;
      setLight(p, L, shadows);
      p.f4('u_vol', steps, L.volumetric * post.shafts * SHAFT_GAIN, post.shaftNoise, 0);
      p.f4('u_rainCur', (post.rainCurtains || 0) * Math.min(1, (scene.rain.intensity || 0) * 2), scene.rain.wind || 0, post.rainSpeed, 0);
      gl.scissor(Math.floor(rects[i * 4] * sx), Math.floor(rects[i * 4 + 1] * sy),
        Math.ceil(rects[i * 4 + 2] * sx) + 1, Math.ceil(rects[i * 4 + 3] * sy) + 1);
      glx.drawFullscreen();
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    blurShafts();
  }
  function blurShafts() {
    const p = P.volBlur.use();
    glx.bindTarget(T.vol2);
    glx.bindTex(0, T.vol.tex[0]);
    glx.bindTex(3, T.gbuffer.tex[3]);
    p.f2('u_texel', 1 / T.vol.w, 1 / T.vol.h);
    glx.drawFullscreen();
  }

  function stageFog(glowNorm) {
    glx.bindTarget(T.hdrA);
    gl.disable(gl.BLEND);
    const p = P.fog.use();
    r.setFrameUniforms(p);
    setFog(p);
    glx.bindTex(0, T.sceneHDR.tex[0]);
    glx.bindTex(3, T.gbuffer.tex[3]);
    glx.bindTex(4, T.vol2.tex[0]);
    glx.bindTex(5, glowPyr[0].tex[0]);
    p.f4('u_mix', post.scatter * glowNorm, 1, post.shaftMax, 0);
    p.f4('u_look', post.layerAO || 0, post.bleed || 0, post.fogNoise || 0, post.layerAORadius || 3);
    glx.drawFullscreen();
    T.hdrA.generateMips();
  }

  const layerZ = new Float32Array(32);
  const zTmp = [];
  function stageReflect() {
    // depths the reflected rays can hit: every art layer, then slices of the walls
    const list = r.lists.gbuffer;
    zTmp.length = 0;
    for (let i = 0; i < list.items; i++) if (list.kind[i] === 0) zTmp.push(list.ref[i].z);
    for (let i = 0; i < list.items && zTmp.length < 64; i++) {
      if (list.kind[i] !== 2) continue;
      const w = list.ref[i];
      for (let j = 1; j <= 6; j++) zTmp.push(w.z0 + (w.z1 - w.z0) * j / 6);
    }
    zTmp.sort((a, b) => a - b);
    let n = 0;
    for (let i = 0; i < zTmp.length && n < 32; i++) if (n === 0 || zTmp[i] - layerZ[n - 1] > 0.4) layerZ[n++] = zTmp[i];

    glx.bindTarget(T.hdrB);
    gl.disable(gl.BLEND);
    const p = P.reflect.use();
    r.setFrameUniforms(p);
    r.setSkyUniforms(p);
    setFog(p);
    glx.bindTex(0, T.hdrA.tex[0]);
    glx.bindTex(2, T.gbuffer.tex[2]);
    glx.bindTex(3, T.gbuffer.tex[3]);
    p.fv('u_layerZ', 1, layerZ);
    p.i1('u_layerN', n);
    const maxLod = Math.max(0, Math.floor(Math.log2(Math.max(F.w, F.h))) - 3);
    p.f4('u_refl', post.reflections, post.reflectionBlur, post.ripple, Math.min(maxLod, 5));
    glx.drawFullscreen();
  }

  function stageForward(time) {
    glx.bindTarget(T.hdrB);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);     // alpha keeps the optical depth
    glx.bindTex(3, T.gbuffer.tex[3]);

    // 'add' / 'alpha' sprites, far to near
    fwList.begin();
    const dr = scene._drawables;
    for (let i = 0; i < dr.length; i++) {
      const d = dr[i];
      if (d._kind === 0 && d.visible && d.z >= FG_Z) fwList.addLayer(d, F, 1, 2);
    }
    if (fwList.count) {
      fwList.upload();
      const p = P.forward.use();
      r.setFrameUniforms(p);
      setFog(p);
      p.f4('u_proj', 1 / F.halfW, 1 / F.halfH, F.pxPerRef, F.shiftY);
      for (let i = 0; i < fwList.items; i++) {
        const layer = fwList.ref[i], tex = fwList.tex[i];
        const pz = CAM_D / (CAM_D + layer.z);
        p.f4('u_layer', F.camX * pz, F.camY * pz, layer.z, 0);
        glx.bindTex(0, tex.albedo);
        glx.bindTex(2, tex.emissive);
        fwList.drawBatch(i);
        glx.drawCalls++;
      }
    }

    // particles
    const n = particles.fill(instData);
    if (n) {
      const p = P.particle.use();
      r.setFrameUniforms(p);
      setFog(p);
      setPLights(p);
      gl.bindVertexArray(partVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, partVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instData, 0, n * 12);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      glx.drawCalls++;
    }

    drawPlumes();

    // forward passes of other systems (src/destruct/smoke.js), with the state of this stage
    if (r.forwardHooks.length) {
      Object.assign(hookCtx, { glowTex: glowPyr[0].tex[0], glowNorm: glowNormFrame, shaftsTex: T.vol2.tex[0], depthTex: T.gbuffer.tex[3], target: T.hdrB });
      for (const fn of r.forwardHooks) fn(hookCtx);
      glx.bindTarget(T.hdrB);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    }

    // rain
    const rain = scene.rain;
    const drops = Math.min(20000, Math.round((rain.intensity || 0) * post.rainDrops));
    if (drops > 0) {
      const p = P.rain.use();
      r.setFrameUniforms(p);
      setFog(p);
      setDof(p);
      setPLights(p);
      p.f4('u_rain', post.rainSpeed, rain.wind || 0, post.rainStreak, post.rainBrightness);
      p.f4('u_rainBox', -300, 560, -10, 0);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.bindVertexArray(emptyVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, drops);
      glx.drawCalls++;
    }
    // splashes on the ground
    const nSplash = Math.min(8000, Math.round((rain.intensity || 0) * (post.splashes || 0)));
    if (nSplash > 0) {
      const p = P.splash.use();
      r.setFrameUniforms(p);
      setFog(p);
      setPLights(p);
      p.f4('u_splash', post.splashPeriod, post.splashSize, post.splashBrightness, 420);
      p.f4('u_splashBox', -330, 1.08, 0, 0);
      gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.bindVertexArray(emptyVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nSplash);
      glx.drawCalls++;
    }
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }

  // plumes: far to near, culled against the frame, one instanced draw
  const plOrder = [];
  let glowNormFrame = 1;
  function drawPlumes() {
    const list = scene.plumes;
    if (!list.length || !(post.plumes > 0)) return;
    plOrder.length = 0;
    for (const pl of list) {
      if (!pl.enabled || !(pl.alpha > 0)) continue;
      const n = Math.max(1, Math.min(4, pl.sheets | 0));
      for (let k = 0; k < n; k++) {
        const z = pl.z + (n > 1 ? (k / (n - 1) - 0.5) * pl.depth : 0);
        const w = (CAM_D + z) / CAM_D;
        if (w < 0.1) continue;
        const half = (0.5 * pl.w * Math.max(pl.spread, 1) + Math.abs(pl.wind) * pl.h * 1.5 + 8) / w;
        const sx = (pl.x - F.camX) / w, sy0 = (pl.y - F.camY) / w - F.shiftY, sy1 = sy0 + pl.h / w;
        if (sx - half > F.halfW + 8 || sx + half < -F.halfW - 8 || sy0 > F.halfH + 8 || sy1 < -F.halfH - 8) continue;
        plOrder.push(pl, z, k);
        if (plOrder.length >= MAX_PLUMES * 3) break;
      }
      if (plOrder.length >= MAX_PLUMES * 3) break;
    }
    const m = plOrder.length / 3;
    if (!m) return;
    const idx = [];
    for (let i = 0; i < m; i++) idx.push(i);
    idx.sort((a, b) => plOrder[b * 3 + 1] - plOrder[a * 3 + 1]);
    for (let j = 0; j < m; j++) {
      const i = idx[j], pl = plOrder[i * 3], z = plOrder[i * 3 + 1], k = plOrder[i * 3 + 2], o = j * 16;
      plumeData[o] = pl.x; plumeData[o + 1] = pl.y; plumeData[o + 2] = z; plumeData[o + 3] = pl.h;
      plumeData[o + 4] = pl.w; plumeData[o + 5] = pl.spread; plumeData[o + 6] = pl.wind; plumeData[o + 7] = pl.density / Math.sqrt(Math.max(1, pl.sheets | 0));
      plumeData[o + 8] = pl.color[0]; plumeData[o + 9] = pl.color[1]; plumeData[o + 10] = pl.color[2]; plumeData[o + 11] = (pl.seed + k * 0.381966) % 1;
      plumeData[o + 12] = pl.rise; plumeData[o + 13] = (pl.kind === 'smoke' ? 1 : 0) + 2 * Math.round(Math.max(0, Math.min(1, pl.soft || 0)) * 8); plumeData[o + 14] = pl.lit ? 1 : 0; plumeData[o + 15] = pl.alpha;
    }
    const p = P.plume.use();
    r.setFrameUniforms(p);
    setFog(p);
    setPLights(p);
    p.f4('u_plume', post.plumes, post.plumeGlow, post.plumeShafts, post.plumeLight);
    p.f1('u_glowNorm', glowNormFrame);
    p.f4('u_plumeLook', post.plumeDiffuse || 0, post.plumeOpacity || 0, post.plumePuff || 0, 0);
    glx.bindTex(4, T.vol2.tex[0]);
    glx.bindTex(5, glowPyr[0].tex[0]);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.bindVertexArray(plumeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, plumeVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, plumeData, 0, m * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, m);
    glx.drawCalls++;
    engine.stats.plumes = m;
  }

  const BLACK_SKY = { top: [0, 0, 0], horizon: [0, 0, 0], glow: [0, 0, 0], stars: 0 };
  const passG = r.passes.find((p) => p.name === 'gbuffer').run;
  const passL = r.passes.find((p) => p.name === 'lighting').run;

  /** Foreground layers: their own small G-buffer, the normal lighting passes, then a disc blur. */
  function stageForeground() {
    fgList.begin();
    const dr = scene._drawables;
    for (let i = 0; i < dr.length; i++) {
      const d = dr[i];
      if (d._kind === 0 && d.visible && d.z < FG_Z) fgList.addLayer(d, F, 1, 0, T.gbufferFg.h / (2 * F.halfH));
    }
    if (!fgList.count) return null;
    fgList.upload();

    const L = r.lists, st = engine.stats;
    const keep = { g: T.gbuffer, h: T.sceneHDR, l: L.gbuffer, sky: scene.sky, w: F.w, hh: F.h, ppr: F.pxPerRef, sprites: st.sprites, lights: st.lights };
    T.gbuffer = T.gbufferFg; T.sceneHDR = T.fgHDR; L.gbuffer = fgList; scene.sky = BLACK_SKY;
    F.w = T.gbufferFg.w; F.h = T.gbufferFg.h; F.pxPerRef = F.h / (2 * F.halfH);
    try {
      passG(r);
      passL(r);
    } finally {
      T.gbuffer = keep.g; T.sceneHDR = keep.h; L.gbuffer = keep.l; scene.sky = keep.sky;
      F.w = keep.w; F.h = keep.hh; F.pxPerRef = keep.ppr;
      st.sprites = keep.sprites + fgList.count; st.lights = keep.lights;
    }

    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    let p = P.fgPack.use();
    glx.bindTarget(T.fgPack);
    r.setFrameUniforms(p, T.fgPack.w, T.fgPack.h);
    setDof(p);
    p.f1('u_pxq', F.pxPerRef * 0.25);
    glx.bindTex(0, T.fgHDR.tex[0]);
    glx.bindTex(1, T.gbufferFg.tex[0]);
    glx.bindTex(2, T.gbufferFg.tex[3]);
    glx.drawFullscreen();
    if (!(post.dof > 0) || engine.quality.dof === false) return T.fgPack.tex[0];

    p = P.fgBlur.use();
    glx.bindTarget(T.fgBlur);
    glx.bindTex(0, T.fgPack.tex[0]);
    glx.bindTex(1, T.fgPack.tex[1]);
    p.f4('u_g', Math.max(post.dofMaxNear * F.pxPerRef * 0.25, 1), engine.quality.fgTaps || 72, post.fgBokeh || 0, 0);
    glx.drawFullscreen();

    p = P.up.use();                       // a small tent pass hides the sampling pattern
    glx.bindTarget(T.fgBlur2);
    glx.bindTex(0, T.fgBlur.tex[0]);
    p.f2('u_texel', 1 / T.fgBlur.w, 1 / T.fgBlur.h);
    p.f1('u_gain', 1);
    glx.drawFullscreen();
    return T.fgBlur2.tex[0];
  }

  function stageLens(fgTex) {
    const dofOn = post.dof > 0 && engine.quality.dof !== false;
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    let p;
    if (dofOn) {
      p = P.dofDown.use();
      glx.bindTarget(T.dofIn);
      r.setFrameUniforms(p, T.dofIn.w, T.dofIn.h);
      setDof(p);
      p.f1('u_pxh', F.pxPerRef * 0.5);
      glx.bindTex(0, T.hdrB.tex[0]);
      glx.drawFullscreen();

      p = P.dofGather.use();
      glx.bindTarget(T.dofOut);
      glx.bindTex(0, T.dofIn.tex[0]);
      p.f2('u_texel', 1 / T.dofIn.w, 1 / T.dofIn.h);
      // largest blur the main scene can show: the far limit, or the near blur at the first foreground depth
      const nearAtFg = Math.min(post.dofMaxNear, Math.max(post.focusNear - FG_Z, 0) / Math.max(CAM_D + FG_Z, 1) * post.dofNear * post.dof);
      const maxR = Math.max(Math.max(post.dofMaxFar, nearAtFg) * F.pxPerRef * 0.5, 1.5);
      const taps = engine.quality.dofTaps || 56;
      p.f4('u_g', maxR, Math.max(maxR * maxR / (2 * taps), 0.3), post.bokeh, post.bokehRim || 0);
      glx.drawFullscreen();
      if (post.bokehRim > 0) {
        // bokeh 2: a tent pass hides the sampling grain of the brighter discs (into dofIn, free by now)
        p = P.up.use();
        glx.bindTarget(T.dofIn);
        glx.bindTex(0, T.dofOut.tex[0]);
        p.f2('u_texel', 1 / T.dofOut.w, 1 / T.dofOut.h);
        p.f1('u_gain', 1);
        glx.drawFullscreen();
      }
    }
    const blurTex = dofOn && post.bokehRim > 0 ? T.dofIn.tex[0] : T.dofOut.tex[0];
    p = P.dofComp.use();
    glx.bindTarget(T.hdrA);
    r.setFrameUniforms(p);
    setDof(p);
    glx.bindTex(0, T.hdrB.tex[0]);
    glx.bindTex(1, blurTex);
    glx.bindTex(2, fgTex || blurTex);
    p.f4('u_k', F.pxPerRef, fgTex ? 1 : 0, dofOn ? 1 : 0, 0);
    glx.drawFullscreen();
  }

  function show(tex, gain, coc) {
    glx.bindTarget(null);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    const p = P.show.use();
    r.setFrameUniforms(p);
    setDof(p);
    glx.bindTex(0, tex);
    p.f4('u_show', gain, coc ? 1 : 0, 0, 0);
    glx.drawFullscreen();
  }

  function atmosphere() {
    programs();
    const view = engine.debugView;
    const ex = post.exposure;
    pickLights();

    const glowNorm = buildPyramid(glowPyr, glowPyr.length, T.sceneHDR.tex[0], F.w, F.h, null, 1.7);
    glowNormFrame = glowNorm;
    if (view === 'glow') return show(glowPyr[0].tex[0], ex * glowNorm, false);
    stageShafts();
    if (view === 'shafts') return show(T.vol2.tex[0], ex, false);
    stageFog(glowNorm);
    if (view === 'haze') return show(T.hdrA.tex[0], ex, false);
    stageReflect();
    if (view === 'reflect') return show(T.hdrB.tex[0], ex, false);
    stageForward(F.time);
    if (view === 'coc') return show(T.hdrB.tex[0], ex, true);
    const fgTex = stageForeground();
    if (view === 'fg') return show(fgTex || T.vol.tex[0], ex, false);
    stageLens(fgTex);

    const levels = Math.min(bloomPyr.length, Math.max(2, engine.quality.bloomLevels | 0 || 6));
    const bloomNorm = post.bloom > 0
      ? buildPyramid(bloomPyr, levels, T.hdrA.tex[0], F.w, F.h, [post.bloomThreshold, Math.max(post.bloomKnee, 1e-3), 48], post.bloomSpread)
      : 0;
    if (view === 'bloom') return show(bloomPyr[0].tex[0], ex * bloomNorm, false);

    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    let p = P.final.use();
    glx.bindTarget(T.graded);
    r.setFrameUniforms(p);
    glx.bindTex(0, T.hdrA.tex[0]);
    glx.bindTex(1, bloomPyr[0].tex[0]);
    p.f4('u_tone', ex, post.bloom * bloomNorm, post.tonemap || 0, post.toneDesat || 0);
    p.f4('u_curve', ...filmicCurve(post.toneContrast || 1.32, post.toneShoulder || 0.96, post.toneWhite || 9, post.toneMid || 0.2));
    p.f4('u_lens', 0, post.saturation, post.contrast, 0);
    p.v3('u_shadowTint', post.shadowTint);
    p.v3('u_highTint', post.highTint);
    p.v3('u_lift', post.lift);
    if (post.lut > 0 && !lutTex) buildLut();
    if (lutTex) glx.bindTex(2, lutTex);
    p.f1('u_lutMix', lutTex ? Math.min(1, post.lut || 0) : 0);
    glx.drawFullscreen();

    // the cine lens (lens.js): screen pixel -> graded internal picture, then aberration, vignette, grain
    const L = F.lens, w0 = F.halfW * F.outW / F.w, h0 = F.halfH * F.outH / F.h;
    p = P.lensOut.use();
    glx.bindTarget(null);
    glx.bindTex(0, T.graded.tex[0]);
    p.f4('u_lq', w0, h0, L ? L.fit : 1, L ? L.k2 : 0);
    p.f4('u_lr', L ? L.cr : 1, L ? L.sr : 0, L ? L.cp : 1, L ? L.sp : 0);
    p.f4('u_ly', L && L.cy !== undefined ? L.cy : 1, L && L.sy !== undefined ? L.sy : 0, 0, 0);
    p.f4('u_ls', L ? L.shiftOut : F.shiftY, F.shiftY, CAM_D, L && L.on ? 1 : 0);
    p.f4('u_li', 1 / (2 * F.halfW), 1 / (2 * F.halfH), F.w, F.h);
    p.f4('u_fin', post.vignette, post.grain, post.chroma * F.pxPerRef, (F.time * 7.31) % 1);
    p.f1('u_lens2', post.filmGrain || 0);
    glx.drawFullscreen();
    return undefined;
  }

  // the plain resolve of stage E1 stays for its own debug views and for post.enabled = false
  const resolve = r.passes.find((p) => p.name === 'resolve');
  const plainResolve = resolve.run;
  const E1_VIEWS = new Set(DEBUG_VIEWS.filter((v) => !VIEWS.includes(v) && v !== 'final'));
  resolve.run = (rr) => {
    const view = engine.debugView;
    if (!post.enabled || view === 'nopost' || E1_VIEWS.has(view)) plainResolve(rr);
    else atmosphere();
  };
}
