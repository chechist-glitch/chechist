// AZAHAR engine - the LENS: depth of field of a real (thin) lens on the engine camera, rendered BY LAYERS.
//
//   const lens = installLens(engine)   called once by installAtmosphere; engine.lens is its read-only report
//
// LENS MODEL. The engine camera is a pinhole at z = -CAM_D looking at the gameplay plane (p(z) = CAM_D / (CAM_D + z)).
// Put a thin lens there: focal length f, f-number N (aperture diameter f / N), focused at distance s = CAM_D + focusZ.
// A point at depth z (distance d = CAM_D + z) is drawn as a disc whose radius, in reference px of the frame, is
//
//      c(z) = a * CAM_D * (1/s - 1/d)        a = aperture radius in world px
//
// exact for a thin lens (signed: + behind the focus plane, - in front). Nothing is sharp except the plane at s;
// what reads as "in focus" is just where c is below a pixel, so the sharp depth grows and shrinks with N, f and s
// like a real lens, and the far blur levels off by itself (c -> a CAM_D / s at infinity).
// The world scale is real (a 74 px person = 1.75 m, unit = 0.0236 m per px) and the aperture diameter is f / N, so
// the focal length is what sets how much blur a framing can have. At 9 m from the street a cine camera (a 45 mm
// on super 35) blurs almost nothing; the default is a 350 mm prime at f/1.4 - for the frame of the game that is a
// large format camera, the one that gives film-like bokeh on a whole-street shot. It is a PRIME: the camera zoom
// (punches, close framings) crops the picture and does not change the lens. focalLength = 0 makes it a zoom lens
// instead: f follows the zoom on a format of `sensor` mm (f = sensor CAM_D / frame height), and zooming in at the
// same f-number then makes the focus shallower, as on a real zoom lens.
//
// RENDERING BY LAYERS (the scene is made of flat layers at known depths):
//   1 split   the lit picture (half res) is cut into SLABS by circle of confusion: zone F (what is sharp or nearly:
//             |c| <= R0, kept at full resolution), far slabs and near slabs at growing radii. Every pixel is shared
//             by the two slabs around its c (tent), and very bright texels give their excess to the bokeh sprites.
//   2 blur    every slab is blurred with ITS OWN aperture kernel (round or bladed, cat's eye at the frame edges);
//             what nearer slabs hide is unknown and is filled from the slab's own neighbourhood (pull from the mips),
//             so a blurred layer spreads over its neighbours with no black or halo edges.
//   3 bokeh   the bright excess is scattered as exact discs: shape, cat's eye, spherical aberration (bright rim
//             behind the focus, bright core in front), axial chromatic aberration (purple fringe in front of the
//             focus, green behind), energy conserved (HDR, before the tone curve).
//   4 compose far slabs -> zone F (full res, crisp) -> near slabs -> rain (it blurs itself) -> foreground layers
//             (rendered apart, with their own slabs), all premultiplied, back to front.
//
// engine.post fields (LENS_DEFAULTS; all live): focusZ, fStop, focalLength, sensor, unit, focusPull, breathing,
// bokehShape, blades, bladeAngle, bladeRound, catEye, sphere, fringe, bokehThreshold, dofMax, and dof (0 = everything sharp,
// otherwise a multiplier of the aperture). Old zone fields (focusNear / focusFar) still focus the lens when focusZ
// is null; dofNear / dofFar / dofMax* / bokeh / bokehRim / fgBokeh are not used any more.

import { CAM_D, FG_Z, VIEW_H } from '../constants.js';
import { FULLSCREEN_VS } from './glx.js';
import { SPLIT_FS, SPLIT_FG_FS, BLUR_FS, BOKEH_VS, BOKEH_FS, COMPOSITE_FS, OVER_FS, FG_SHARP_FS, COPY_FS } from './shaders/dof.js';

/** Defaults merged into engine.post (existing keys win). */
export const LENS_DEFAULTS = {
  /** world z of the focus plane; null = the middle (in dioptres) of the old zone focusNear..focusFar, else 0 */
  focusZ: null,
  /** f-number: 1.4 very shallow .. 16 nearly all sharp */
  fStop: 1.4,
  /** focal length in mm of a prime lens; 0 = a zoom lens: from the format and the camera zoom */
  focalLength: 200,
  /** format of the zoom lens (focalLength 0): sensor / plate height in mm (203 = 8x10; 24 = full frame) */
  sensor: 203,
  /** world scale, metres per world px (a 74 px person is 1.75 m) */
  unit: 0.0236,
  /** seconds of a focus pull to a new focusZ (critically damped, in dioptres); 0 = immediate */
  focusPull: 0,
  /** focus breathing: 0 = none, 1 = the thin lens (the picture grows a little when focusing closer than z 200) */
  breathing: 1,
  /** shape of the aperture, so of the bokeh: 'square' (it goes with the pixel art), 'round' or 'blades' (`blades`
   *  of them, 5..9, rounded by bladeRound 0..1); extra rotation in degrees */
  bokehShape: 'round', blades: 6, bladeRound: 0.35, bladeAngle: 0,
  /** cat's eye towards the frame edges (optical vignetting) 0..1 */
  catEye: 0.6,
  /** the analogue lens: irregular edge of the iris, onion rings of the discs, dust on the iris (0..1 each) and the
   *  size of the light discs against the blur around them (1 = the thin lens; a little more reads as lens character) */
  irisEdge: 0.85, onion: 0.6, dust: 0.6, bokehSize: 1.3,
  /** scratches on the front element 0..1, and the seed of the lens (another seed, another lens: its dust, its
   *  scratches, the wobble of its iris) */
  scratches: 0.5, lensSeed: 0,
  /** how much the wet reflections take the depth of what they mirror (1, the physics) or of the ground (0): the
   *  ground stays readable */
  reflectionDof: 0,
  /** in front of the focus: blur scale and the cap it eases towards (fraction of the frame height): the blur grows
   *  progressively towards the lens instead of shooting up (1 and 0 = the thin lens) */
  nearDof: 0.4, nearMax: 0.02,
  /** rim light of the foreground layers: the light of the street behind wraps their edges (0 = off) */
  rimLight: 0.9,
  /** lights in front of the focus open into BIG discs: scale of their thin-lens radius and their own cap (fraction of
   *  the frame height); the lights behind need this radiance (and to stand out more) to open (a calm background) */
  nearBokeh: 4, nearBokehMax: 0.075, farBokehThreshold: 1.6,
  /** field curvature / light tilt-shift: extra blur towards the top of the frame (largest radius, fraction of the
   *  frame height), from tiltStart to tiltEnd (output half heights above the centre) */
  tilt: 0.01, tiltStart: 0.15, tiltEnd: 1.0,
  /** spherical aberration of the discs 0..1 (bright rim behind the focus, bright core in front) */
  sphere: 0.35,
  /** axial chromatic aberration of the discs 0..1 (purple fringe in front of the focus, green behind) */
  fringe: 0.6,
  /** linear radiance above which a blurred texel opens into a scattered disc */
  bokehThreshold: 0.4,
  /** largest blur radius, as a fraction of the frame height */
  dofMax: 0.05,
};

/** Quality of the lens per engine.quality.name (engine.quality.lens overrides): slabs per side, rings of taps. */
export const LENS_QUALITY = {
  low: { far: 1, near: 1, fg: 1, rings: 2, bokeh: false },
  medium: { far: 2, near: 1, fg: 2, rings: 2, bokeh: true },
  high: { far: 2, near: 3, fg: 3, rings: 3, bokeh: true },
};

const R0 = 2;            // px: zone F (full resolution) up to this radius
const R1 = 4;            // px: radius of the first half-res slab
const RATIO = 1.85;      // radius ratio between neighbour slabs
const BREATH_Z = 200;    // focus depth of the unbreathed picture

/** Radii (ascending, px) of up to n slabs covering lo..hi. */
function ladder(lo, hi, n) {
  if (n <= 0 || !(hi > R0 + 0.25)) return [];
  if (hi <= lo * 1.2 || n === 1) return [hi];
  const k = Math.min(n, Math.ceil(Math.log(hi / lo) / Math.log(RATIO)) + 1);
  const out = [];
  for (let i = 0; i < k; i++) out.push(lo * Math.pow(hi / lo, i / (k - 1)));
  return out;
}

/**
 * @param {Object} engine  needs engine.renderer (and the atmosphere's targets hdrA / hdrB / fgHDR / gbufferFg)
 */
export function installLens(engine) {
  const r = engine.renderer, gl = engine.gl, glx = engine.glx, F = r.frame, T = r.targets, post = engine.post;
  for (const k in LENS_DEFAULTS) if (post[k] === undefined) post[k] = LENS_DEFAULTS[k];

  const HM = { format: 'rgba16f', filter: 'linear', mips: true };
  const H = { format: 'rgba16f', filter: 'linear' };
  // at most 4 attachments per target (WebGL2 guarantees 4 draw buffers). Main picture: slabs 0..3 | slabs 4, 5 and
  // the known fractions (slabs 0..3, 4..5) | its bokeh excess. Foreground layers: slabs 0..3 | known, bokeh excess
  r.addTarget('lensA', [HM, HM, HM, HM], 0.5);
  r.addTarget('lensB', [HM, HM, HM, HM], 0.5);
  r.addTarget('lensH', [HM], 0.5);
  r.addTarget('lensG', [HM, HM, HM, HM], 0.5);
  r.addTarget('lensGK', [HM, HM], 0.5);
  r.addTarget('lensFar', [H], 0.5);
  r.addTarget('lensNear', [H], 0.5);
  r.addTarget('lensFg', [H], 0.5);

  let P = null, vao = null, fnFbo = null;
  // far + near accumulators together: the bokeh of both groups in one draw
  function fnTarget() {
    if (!fnFbo) {
      fnFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fnFbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.lensFar.tex[0], 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, T.lensNear.tex[0], 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    return { fbo: fnFbo, w: T.lensFar.w, h: T.lensFar.h };
  }
  function programs() {
    if (P) return P;
    const fs = (name, src, samplers, defs) => { const g = glx.program(name, FULLSCREEN_VS, src, defs); g.use().samplers(samplers); return g; };
    P = {
      split: fs('lensSplit', SPLIT_FS, { u_src: 0, u_mean: 1, u_g3: 2 }),
      splitB: fs('lensSplitB', SPLIT_FS, { u_src: 0, u_mean: 1, u_g3: 2 }, ['SPLIT_B']),
      splitH: fs('lensSplitH', SPLIT_FS, { u_src: 0, u_mean: 1, u_g3: 2 }, ['SPLIT_H']),
      splitFg: fs('lensSplitFg', SPLIT_FG_FS, { u_color: 0, u_g0: 1, u_g3: 2, u_back: 3 }),
      splitFgK: fs('lensSplitFgK', SPLIT_FG_FS, { u_color: 0, u_g0: 1, u_g3: 2, u_back: 3 }, ['SPLIT_K']),
      blur: fs('lensBlur', BLUR_FS, { u_slab: 0, u_known: 1, u_knownSkip: 2 }),
      comp: fs('lensComp', COMPOSITE_FS, { u_src: 0, u_far: 1, u_near: 2, u_slabF: 3, u_knownF: 4, u_g3: 5 }),
      over: fs('lensOver', OVER_FS, { u_src: 0 }),
      fgSharp: fs('lensFgSharp', FG_SHARP_FS, { u_color: 0, u_g0: 1 }),
      copy: fs('lensCopy', COPY_FS, { u_src: 0 }),
      bokeh: glx.program('lensBokeh', BOKEH_VS, BOKEH_FS),
    };
    P.bokeh.use().samplers({ u_hiTex: 0 });
    return P;
  }
  const restore0 = r.restore;
  r.restore = () => { restore0(); P = null; fnFbo = null; vao = gl.createVertexArray(); };
  vao = gl.createVertexArray();

  // ------------------------------------------------------------------------------------------- the lens model
  const lens = {
    /** focal length (mm), f-number, aperture diameter (mm), format (mm) of this frame */
    focalLength: 0, fStop: 0, aperture: 0, sensor: 0,
    /** where the lens is focused now (after the pull): world z and distance from the camera (world px) */
    focusZ: 0, focusDistance: CAM_D,
    /** nearest / farthest world z whose blur stays under one screen px (Infinity = to the end of the world) */
    sharpNear: 0, sharpFar: 0,
    /** picture scale of the focus breathing (1 = none) */
    breath: 1,
    /** slabs of this frame: far, near, foreground */
    slabs: [0, 0, 0],
    /** true when the lens blurs this frame */
    on: false,
    /** signed blur radius in full-res px of world depth z (this frame) */
    cocPx: (z) => 0,
    /** signed blur radius in reference px of world depth z (this frame) */
    cocRef: (z) => 0,
  };
  engine.lens = lens;

  let K = 0, invS = 1 / CAM_D, maxRef = 0, cMax = 0, pxr = 1;
  let inv = null, vel = 0, lastT = 0;
  let nearK = 1, nearCap = 0, tiltPx = 0;
  lens.cocRef = (z) => {
    let c = K * (invS - 1 / Math.max(CAM_D + z, 1));
    if (c < 0 && nearCap > 0) c = -nearCap * Math.tanh(-c * nearK / nearCap);
    return Math.max(-maxRef, Math.min(maxRef, c));
  };
  lens.cocPx = (z) => lens.cocRef(z) * pxr;

  /** Focus target of engine.post (world z). */
  let zoneApi = false;
  function focusTarget() {
    const z = post.focusZ;
    zoneApi = false;
    if (z !== null && z !== undefined && isFinite(z)) return z;
    if (isFinite(post.focusNear) && isFinite(post.focusFar)) {
      zoneApi = true;
      const i = 0.5 * (1 / Math.max(CAM_D + post.focusNear, 1) + 1 / Math.max(CAM_D + post.focusFar, 1));
      return 1 / i - CAM_D;
    }
    return 0;
  }

  /** The lens of this frame (call once per frame before anything uses cocRef). */
  function update() {
    const h0 = VIEW_H / Math.max(F.zoom, 1e-4) / 2;          // half height of the output frame, reference px
    const iT = 1 / Math.max(CAM_D + focusTarget(), 8);
    const dt = F.time - lastT;
    lastT = F.time;
    const pull = +post.focusPull || 0;
    if (inv === null || !(pull > 0) || !(dt > 0) || dt > 0.5) { inv = iT; vel = 0; }
    else {
      // critically damped spring in dioptres (a focus puller's S-curve); ~90 % of the way in `pull` seconds
      const w = 3.9 / pull;
      const ex = Math.exp(-w * dt), d = inv - iT;
      const nd = (d + (vel + w * d) * dt) * ex;
      vel = (vel - (vel + w * d) * w * dt) * ex;
      inv = iT + nd;
    }
    const s = 1 / inv;
    const unitMm = Math.max(+post.unit || 0.0236, 1e-4) * 1000;
    const fmm = post.focalLength > 0 ? +post.focalLength : Math.max(+post.sensor || 100, 1) * CAM_D / (2 * h0);
    const N = Math.max(+post.fStop || 2.8, 0.5);
    lens.on = post.dof > 0 && engine.quality.dof !== false && post.enabled !== false;
    let a = lens.on ? 0.5 * (fmm / N) / unitMm * post.dof : 0;      // aperture radius, world px
    pxr = F.pxPerRef;
    if (zoneApi && a > 0) {
      // the old zone API promised a sharp zone: stop down until both ends of focusNear..focusFar stay under 1 px
      const dz = Math.max(Math.abs(inv - 1 / Math.max(CAM_D + post.focusNear, 1)), Math.abs(inv - 1 / Math.max(CAM_D + post.focusFar, 1)));
      if (dz > 0) a = Math.min(a, 1 / (CAM_D * dz * pxr));
    }
    K = a * CAM_D; invS = inv;
    cMax = Math.max(1, (+post.dofMax || 0.09) * 2 * h0 * pxr);
    maxRef = cMax / pxr;
    nearK = Math.max(0, post.nearDof === undefined ? 1 : +post.nearDof);
    tiltPx = lens.on ? Math.max(0, +post.tilt || 0) * 2 * h0 * pxr : 0;
    nearCap = Math.max(0, +post.nearMax || 0) * 2 * h0;
    const fpx = fmm / unitMm;
    // breathing: image distance of the thin lens against focus at the back of the street (z = BREATH_Z); the
    // picture only ever grows (focusing closer), so it never needs more than the margins the camera reserved
    const sr = CAM_D + BREATH_Z;
    const b = (s / Math.max(s - fpx, 1)) / (sr / Math.max(sr - fpx, 1));
    lens.breath = Math.max(1, 1 + (b - 1) * (+post.breathing || 0));
    lens.focalLength = fmm; lens.fStop = a > 0 ? 0.5 * fmm / (a * unitMm) : N; lens.aperture = fmm / lens.fStop; lens.sensor = post.focalLength > 0 ? fmm * 2 * h0 / CAM_D : +post.sensor;
    lens.focusDistance = s; lens.focusZ = s - CAM_D;
    // depth of field: where |c| < 1 screen px
    const e = K > 0 ? 1 / (K * pxr) : Infinity;
    lens.sharpNear = 1 / (invS + e) - CAM_D;
    lens.sharpFar = invS - e > 0 ? 1 / (invS - e) - CAM_D : Infinity;
  }

  /** Uniforms of COC_GLSL (cocRef) for any program. */
  function setCoc(p) {
    p.f4('u_dof', K, invS, nearK, nearCap);
    p.f2('u_dofMax', maxRef, maxRef);
  }

  // ------------------------------------------------------------------------------------------------- ladders
  const main = { nf: 0, nn: 0, F: 0, n: 0, radF: [0, 0, 0, 0], radN: [0, 0, 0, 0], r0: R0 };
  const fg = { nf: 0, nn: 0, F: 0, n: 0, radF: [0, 0, 0, 0], radN: [0, 0, 0, 0], r0: R0 };
  const fgC = [];
  const fill4 = (dst, src) => { for (let i = 0; i < 4; i++) dst[i] = i < src.length ? src[i] : 0; };

  /** Nearest depth of the main picture: its nearest layer, and the ground seen at the bottom of the frame. */
  function nearestMainZ(dr) {
    let z = Infinity;
    for (let i = 0; i < dr.length; i++) {
      const d = dr[i];
      if (!d.visible) continue;
      if (d._kind === 0) { if (d.z >= FG_Z && d.z < z) z = d.z; }
      else if (d._kind === 2) z = Math.min(z, d.z0);           // walls; grounds: see below
    }
    const fy = -F.halfH + F.shiftY;
    if (F.camY > 0 && fy < 0) z = Math.min(z, CAM_D * (F.camY / -fy) - CAM_D);    // the ground y = 0 at the frame bottom
    return Math.max(z, -CAM_D + 8);
  }

  function ladders(Q) {
    const dr = engine.scene._drawables;
    const cFar = Math.min(cMax, K * invS * pxr + tiltPx);
    const zn = nearestMainZ(dr);
    const cNear = zn < lens.focusZ ? Math.min(cMax, -lens.cocPx(zn) + tiltPx) : 0;
    // ONE set of near radii for the main picture (the ground, the pieces in front of the focus) and the foreground
    // layers, so that the same depth gets the same blur whatever it is: the blur of each foreground layer (they are
    // few and flat, at known depths; within 15 % they share one) and the near range of the main picture
    fgC.length = 0;
    for (let i = 0; i < dr.length; i++) {
      const d = dr[i];
      if (d._kind === 0 && d.visible && d.z < FG_Z) fgC.push(Math.max(Math.abs(lens.cocPx(d.z)), 1));
    }
    fgC.sort((x, y) => x - y);
    const nmax = Math.min(Q.near, 4);
    let near = [];
    const keys = fgC.concat(cNear > R0 + 0.25 ? [Math.max(cNear, R1)] : []).filter((c) => c > R0 + 0.25).sort((x, y) => x - y);
    for (const c of keys) if (!near.length || c > near[near.length - 1] * 1.15) near.push(c); else near[near.length - 1] = Math.max(near[near.length - 1], c);
    if (near.length && near[0] > R1 * 1.6 && near.length < nmax) near.unshift(R1);       // the start of the near ramp
    if (near.length > nmax) near = ladder(Math.max(Math.min(R1, keys[0]), R0 + 0.5), keys[keys.length - 1], nmax);
    const rf = ladder(R1, cFar, Math.min(Q.far, 3));
    const rn = near.filter((c, i) => c <= cNear * 1.15 || (i > 0 && near[i - 1] < cNear)).slice(0, 5 - rf.length);
    main.nf = rf.length; main.nn = rn.length; main.F = rf.length; main.n = rf.length + 1 + rn.length; main.r0 = R0;
    fill4(main.radF, rf); fill4(main.radN, rn);
    fg.n = 0;
    if (fgC.length) {
      // the foreground uses the same radii, from the one below its nearest-to-focus layer
      let lo = 0;
      while (lo < near.length - 1 && near[lo + 1] <= fgC[0]) lo++;
      let rg = near.slice(lo, lo + Math.min(Q.fg, 4));
      if (!rg.length) rg = [fgC[fgC.length - 1]];
      fg.n = rg.length; fg.F = 0; fg.nf = 0; fg.nn = rg.length - 1; fg.r0 = rg[0];
      fill4(fg.radF, []); fill4(fg.radN, rg.slice(1));
    }
    lens.slabs[0] = main.nf; lens.slabs[1] = main.nn; lens.slabs[2] = fg.n;
  }

  function setLadder(p, L) {
    p.f4('u_lad', L.F, L.n, L.r0, pxr);
    p.f4('u_tilt', tiltPx, +post.tiltStart || 0.15, Math.max((+post.tiltStart || 0.15) + 0.05, +post.tiltEnd || 1), VIEW_H / Math.max(F.zoom, 1e-4) / 2);
    p.f4('u_bkn', Math.max(0, +post.nearBokeh || 0), Math.max(1, (+post.nearBokehMax || 0.07) * cMax / Math.max(+post.dofMax || 0.05, 1e-3)), 0, 0);
    p.f4('u_hiF', +post.farBokehThreshold || 1.6, 2.4, 1.3, 0);
    p.f4('u_radF', L.radF[0], L.radF[1], L.radF[2], L.radF[3]);
    p.f4('u_radN', L.radN[0], L.radN[1], L.radN[2], L.radN[3]);
    p.f2('u_ladN', L.nf, L.nn);
  }
  /** blur radius (px) of slab k of a ladder */
  const radiusOf = (L, k) => (k < L.F ? L.radF[L.F - 1 - k] : k === L.F ? L.r0 : L.radN[k - L.F - 1]);

  const refDof = () => Math.min(1, Math.max(0, post.reflectionDof === undefined ? 0.3 : +post.reflectionDof));
  function setAperture(p) {
    const shape = post.bokehShape || 'square';
    const n = shape === 'round' ? 0 : shape === 'square' ? 4 : Math.max(5, Math.min(12, post.blades | 0 || 6));
    const rot = (shape === 'square' ? 45 : 0) + (+post.bladeAngle || 0);
    const round = shape === 'square' ? 0.03 : Math.min(1, Math.max(0, +post.bladeRound || 0));
    p.f4('u_ap', n, rot * Math.PI / 180, round, Math.min(1, Math.max(0, +post.catEye || 0)));
    const c01 = (v) => Math.min(1, Math.max(0, +v || 0));
    p.f4('u_ap2', c01(post.irisEdge), c01(post.onion), c01(post.dust), Math.max(0.5, +post.bokehSize || 1));
    p.f4('u_ap3', c01(post.scratches), (+post.lensSeed || 0) % 64, 0, 0);
  }
  /** u_frame of a half-res target: the frame position p (cat's eye) is measured in the OUTPUT frame */
  function setFrame(p, t) {
    const h0 = VIEW_H / Math.max(F.zoom, 1e-4) / 2, w0 = h0 * F.outW / Math.max(F.outH, 1);
    const len = Math.hypot(w0, h0);
    p.f4('u_frame', 2 / t.w, 2 / t.h, F.halfW / len, F.halfH / len);
  }

  const bufs4 = [0, 0, 0, 0], bufsA = [true, true, true, true], bufsB = [true, true, true, true];
  const ONEHOT = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  function mips(tex) { gl.bindTexture(gl.TEXTURE_2D, tex); gl.generateMipmap(gl.TEXTURE_2D); }
  function clear(t) { glx.bindTarget(t); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }

  /** Blur slab k of a ladder (content tex, known tex + channel) over the accumulator `acc`. */
  function blurSlab(L, k, slabTex, knownTex, ch, acc, Q, skip) {
    const p = P.blur.use();
    const R = Math.max(radiusOf(L, k) * 0.5, 0.5);                 // half-res px
    const maxL = Math.floor(Math.log2(Math.max(1, Math.min(acc.w, acc.h))));
    const lb = Math.max(0, Math.ceil(Math.log2(R / (Q.rings * 1.5))));
    const lf = Math.min(maxL, Math.max(1, Math.round(Math.log2(R))));
    p.f4('u_blur', R, lb, lf, maxL);
    p.f4('u_rings', Q.rings, skip ? skip.mode : 0, 0, 0);
    const kc = ONEHOT[ch];
    p.f4('u_kc', kc[0], kc[1], kc[2], kc[3]);
    if (skip && skip.mode === 1) { const s = ONEHOT[skip.ch]; p.f4('u_skip', s[0], s[1], s[2], s[3]); glx.bindTex(2, skip.tex); }
    else glx.bindTex(2, knownTex);
    setAperture(p);
    setFrame(p, acc);
    glx.bindTex(0, slabTex);
    glx.bindTex(1, knownTex);
    glx.drawFullscreen();
  }

  /** Bokeh discs of a bokeh-excess texture (mipmapped) into acc (group 0: far / near split into acc's 2 outputs). */
  function sprites(hiTex, group, acc) {
    const p = P.bokeh.use();
    gl.bindFramebuffer(gl.FRAMEBUFFER, acc.fbo);
    gl.viewport(0, 0, acc.w, acc.h);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
    p.f4('u_bk', group, Math.min(1, Math.max(0, +post.sphere || 0)), Math.min(1, Math.max(0, +post.fringe || 0)), 0);
    setAperture(p);
    setFrame(p, acc);
    glx.bindTex(0, hiTex);
    gl.bindVertexArray(vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, ((acc.w + 3) >> 2) * ((acc.h + 3) >> 2));
    gl.bindVertexArray(null);
    glx.drawCalls++;
  }

  // dev: GPU time of the lens sections (engine.lens.profile = true -> engine.lens.times, ms, a few frames late)
  let tq = null, prof = null;
  const pending = [];
  function mark(name) {
    if (!lens.profile) return;
    if (tq === null) tq = gl.getExtension('EXT_disjoint_timer_query_webgl2') || false;
    if (!tq) return;
    if (prof) gl.endQuery(tq.TIME_ELAPSED_EXT);
    if (name === null) { if (prof) pending.push(prof); prof = null; return; }
    if (!prof) prof = [];
    const q = gl.createQuery();
    gl.beginQuery(tq.TIME_ELAPSED_EXT, q);
    prof.push(name, q);
  }
  function collect() {
    while (tq && pending.length) {
      const s = pending[0];
      if (!gl.getQueryParameter(s[s.length - 1], gl.QUERY_RESULT_AVAILABLE)) break;
      pending.shift();
      const t = {};
      for (let i = 0; i < s.length; i += 2) { t[s[i]] = (t[s[i]] || 0) + gl.getQueryParameter(s[i + 1], gl.QUERY_RESULT) / 1e6; gl.deleteQuery(s[i + 1]); }
      lens.times = t;
    }
  }

  function overBlend() {
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /**
   * The lens stage: from hdrB (lit scene + reflections + forward, optical depth in alpha) and the foreground layers
   * (fgHDR / gbufferFg, lit apart) to hdrA.
   * @param {boolean} hasFg   the foreground layers were rendered this frame
   * @param {(t:Object) => void} drawRain   draws the rain over the given target (it blurs itself)
   */
  function run(hasFg, drawRain) {
    programs();
    collect();
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const Q = { ...(LENS_QUALITY[engine.quality.name] || LENS_QUALITY.high), ...(engine.quality.lens || {}) };
    const blur = lens.on && K > 0;
    if (!blur) {
      let p = P.copy.use();
      glx.bindTarget(T.hdrA);
      glx.bindTex(0, T.hdrB.tex[0]);
      glx.drawFullscreen();
      drawRain(T.hdrA);
      if (hasFg) {
        p = P.fgSharp.use();
        glx.bindTarget(T.hdrA);
        overBlend();
        glx.bindTex(0, T.fgHDR.tex[0]);
        glx.bindTex(1, T.gbufferFg.tex[0]);
        glx.drawFullscreen();
        gl.disable(gl.BLEND);
      }
      return;
    }
    ladders(Q);
    const A = T.lensA, B = T.lensB;
    const slab = (k) => (k < 4 ? A.tex[k] : B.tex[k - 4]);
    const known = (k) => B.tex[2 + (k >> 2)];
    let p;

    // 1 split the main picture: slabs 0..3, then slabs 4..5 + known fractions, then the bokeh excess (attachments of
    // unused slabs switched off)
    mark('split');
    const hiArgs = [Q.bokeh ? +post.bokehThreshold || 0.4 : 1e9, R0, R1, Math.min(4, Math.max(1, Math.round(Math.log2(R1 * 2))))];
    const splitPass = (prog, t, on) => {
      const p = prog.use();
      glx.bindTarget(t);
      if (on) { for (let i = 0; i < on.length; i++) bufs4[i] = on[i] ? gl.COLOR_ATTACHMENT0 + i : gl.NONE; gl.drawBuffers(bufs4); }
      r.setFrameUniforms(p, t.w, t.h);
      setCoc(p); setLadder(p, main);
      p.f4('u_hi', hiArgs[0], hiArgs[1], hiArgs[2], hiArgs[3]);
      glx.bindTex(0, T.hdrB.tex[0]);
      glx.bindTex(1, T.hdrA.tex[0]);
      glx.bindTex(2, T.gbuffer.tex[3]);
      p.f1('u_refDof', refDof());
      glx.drawFullscreen();
    };
    bufsA[0] = main.n > 0; bufsA[1] = main.n > 1; bufsA[2] = main.n > 2; bufsA[3] = main.n > 3;
    bufsB[0] = main.n > 4; bufsB[1] = main.n > 5; bufsB[2] = true; bufsB[3] = main.n > 4;
    splitPass(P.split, A, bufsA);
    splitPass(P.splitB, B, bufsB);
    if (Q.bokeh) splitPass(P.splitH, T.lensH, null);
    mark('mips');
    glx.bindTarget(T.lensFar);
    for (let k = 0; k < main.n; k++) mips(slab(k));
    mips(B.tex[2]);
    if (main.n > 4) mips(B.tex[3]);
    if (Q.bokeh) mips(T.lensH.tex[0]);

    // 2 + 3 far slabs (farthest first) and their bokeh, near slabs and theirs
    mark('far');
    clear(T.lensFar);
    clear(T.lensNear);
    if (main.nf > 0) {
      glx.bindTarget(T.lensFar);
      overBlend();
      const skip = { mode: 1, tex: known(main.F - 1), ch: (main.F - 1) & 3 };
      for (let k = 0; k < main.F; k++) blurSlab(main, k, slab(k), known(k), k & 3, T.lensFar, Q, skip);
    }
    mark('near');
    if (main.nn > 0) {
      glx.bindTarget(T.lensNear);
      overBlend();
      for (let k = main.F + 1; k < main.n; k++) blurSlab(main, k, slab(k), known(k), k & 3, T.lensNear, Q, { mode: 2 });
    }
    mark('bokeh');
    if (Q.bokeh) sprites(T.lensH.tex[0], 0, fnTarget());
    gl.disable(gl.BLEND);

    // 4 compose: far -> zone F (full res) -> near
    mark('comp');
    p = P.comp.use();
    glx.bindTarget(T.hdrA);
    r.setFrameUniforms(p);
    setCoc(p); setLadder(p, main);
    const kc = ONEHOT[main.F & 3];
    p.f4('u_kc', kc[0], kc[1], kc[2], kc[3]);
    p.f4('u_cmp', 1, Math.floor(Math.log2(Math.max(1, Math.min(A.w, A.h)))), 0, 0);
    glx.bindTex(0, T.hdrB.tex[0]);
    glx.bindTex(1, T.lensFar.tex[0]);
    glx.bindTex(2, T.lensNear.tex[0]);
    glx.bindTex(3, slab(main.F));
    glx.bindTex(4, known(main.F));
    glx.bindTex(5, T.gbuffer.tex[3]);
    p.f1('u_refDof', refDof());
    glx.drawFullscreen();
    mark('rain');
    drawRain(T.hdrA);
    mark('fg');

    // the foreground layers: their own slabs, over everything
    if (hasFg && fg.n > 0) {
      const G = T.lensG, GK = T.lensGK;
      for (const [prog, t] of [[P.splitFg, G], [P.splitFgK, GK]]) {
        p = prog.use();
        glx.bindTarget(t);
        r.setFrameUniforms(p, t.w, t.h);
        setCoc(p); setLadder(p, fg);
        p.f4('u_hi', Q.bokeh ? +post.bokehThreshold || 0.4 : 1e9, R0, R1, 0);
        glx.bindTex(0, T.fgHDR.tex[0]);
        glx.bindTex(1, T.gbufferFg.tex[0]);
        glx.bindTex(2, T.gbufferFg.tex[3]);
        glx.bindTex(3, T.hdrA.tex[0]);           // its mips still hold the street before the lens (stageFog)
        p.f4('u_rim', Math.max(0, +post.rimLight || 0), 2.5, 3.5, 0);
        glx.drawFullscreen();
      }
      clear(T.lensFg);
      for (let k = 0; k < fg.n; k++) mips(G.tex[k]);
      mips(GK.tex[0]);
      if (Q.bokeh) mips(GK.tex[1]);
      glx.bindTarget(T.lensFg);
      overBlend();
      for (let k = 0; k < fg.n; k++) blurSlab(fg, k, G.tex[k], GK.tex[0], k, T.lensFg, Q, { mode: 2 });
      mark('fgBokeh');
      if (Q.bokeh) sprites(GK.tex[1], 2, T.lensFg);
      mark('fgOver');
      p = P.over.use();
      glx.bindTarget(T.hdrA);
      overBlend();
      glx.bindTex(0, T.lensFg.tex[0]);
      glx.drawFullscreen();
      gl.disable(gl.BLEND);
    }
    mark(null);
  }

  /** u_pbk of the particles: bokeh of the additive ones in front of the focus (the same as the lights of the layers) */
  function setPointBokeh(p) {
    const capRef = lens.on ? (+post.nearBokehMax || 0.075) * VIEW_H / Math.max(F.zoom, 1e-4) : 0;
    p.f2('u_pbk', lens.on ? Math.max(0, +post.nearBokeh || 0) : 0, capRef);
  }

  return { lens, update, setCoc, setPointBokeh, run, LENS_DEFAULTS };
}
