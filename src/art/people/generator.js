// AZAHAR art - PEOPLE. An original generator of pedestrians in fine pixel art, real proportions (legs ~ half the
// height, head ~ 1/7), drawn from a 2D skeleton per pose. HEIGHTS: four classes drawn NATIVELY (the skeleton is
// rasterised at that size, never a scaled sprite): adults of 53, 57 and 61 texels and children of 42 (a bigger
// head for their size); they fit the doors of the street (68 px) like people of 1.60 .. 1.85 m.
//
// LONCHAS: a person is NOT one picture. Every pose of every outfit is rasterised once with a material per texel
// (skin, lower garment, upper garment, outer garment); each material then becomes its own frame holding only the
// texels of it that are VISIBLE. In the scene a person is a little stack of flat sprites (skin, legs, shirt, coat,
// hair, accessories), each with its own tint and its own small depth offset: the colours vary per person for free
// and the layers are real separate planes (no relief, no faked volume).
//
//   makePeopleAtlas(opts) -> atlas
//     atlas.sd                 SpriteData of the whole sheet (albedo grey values to be tinted, flat normals,
//                              emissive only on the accessories)
//     atlas.frame(outfit, material, pose, f, size)   frame index or -1 (no visible texel of that material)
//     atlas.anchor(outfit, pose, f, size)            { head:[x,y], eye, handN, handF, hip, back } texels from the feet
//     atlas.hair(style, view, size)  atlas.acc(name, size)  frame indices (anchored on the head centre / hand / eye ...)
//     atlas.lod(variant, pose, f)                    far silhouettes (half resolution of the middle size, colour-baked)
//     atlas.SIZES  [{ h, kid, outfits }]             size = index in SIZES (default 1, the middle adult)
//     atlas.POSES, atlas.OUTFITS, atlas.HAIR, atlas.ACCS
//
// Deterministic. Grey values: cloth ~200, shoes ~70; the scene multiplies them by the person's tint (sRGB).

import { createSpriteData } from '../spritedata.js';

// ------------------------------------------------------------------------------------------------ constants
export const MAT = { NONE: 0, SKIN: 1, LOWER: 2, UPPER: 3, OUTER: 4 };
const MATS = [MAT.SKIN, MAT.LOWER, MAT.UPPER, MAT.OUTER];
export const MAT_NAMES = ['', 'skin', 'lower', 'upper', 'outer'];

const FW = 48, FH = 90, OX = 24, OY = 2;     // working canvas of one pose; feet anchor at (OX, OY), y up

/** The height classes (texels from the soles to the top of the head). The skeleton below is laid out for 74 and
 *  rasterised at h / 74 (SC); children get a bigger head for their size (HK). */
export const SIZES = [
  { h: 53, kid: false }, { h: 57, kid: false }, { h: 61, kid: false },
  { h: 42, kid: true, head: 1.25, outfits: [0, 1, 6, 7, 8] },
];
let SC = 1, HK = 1;     // raster scale of the skeleton and head scale, set per size class while drawing

/** Poses: name -> { n frames, view 'side' | 'front' }. */
export const POSES = {
  walk: { n: 8, view: 'side' }, umb: { n: 8, view: 'side' }, umbIdle: { n: 2, view: 'side' },
  idle: { n: 2, view: 'side' }, talk: { n: 4, view: 'side' }, phone: { n: 2, view: 'side' },
  smoke: { n: 4, view: 'side' }, eat: { n: 2, view: 'side' }, sit: { n: 2, view: 'side' },
  cook: { n: 4, view: 'front' }, serve: { n: 2, view: 'front' }, idleF: { n: 2, view: 'front' },
};

/** Outfits: build (slim / broad), upper (tee / long / hoodie), outer (none / jacket / coat), lower (pants / skirt). */
export const OUTFITS = [
  { build: 0, upper: 'tee', outer: null, lower: 'pants' },
  { build: 1, upper: 'tee', outer: null, lower: 'pants' },
  { build: 0, upper: 'long', outer: 'jacket', lower: 'pants' },
  { build: 1, upper: 'long', outer: 'jacket', lower: 'pants' },
  { build: 0, upper: 'long', outer: 'coat', lower: 'pants' },
  { build: 1, upper: 'long', outer: 'coat', lower: 'pants' },
  { build: 0, upper: 'hoodie', outer: null, lower: 'pants' },
  { build: 1, upper: 'hoodie', outer: null, lower: 'pants' },
  { build: 0, upper: 'tee', outer: null, lower: 'skirt' },
  { build: 0, upper: 'long', outer: 'coat', lower: 'skirt' },
  { build: 0, upper: 'long', outer: 'jacket', lower: 'skirt' },
  { build: 1, upper: 'long', outer: 'coat', lower: 'skirt' },
];
export const HAIR = ['short', 'long', 'bun', 'crest', 'bob', 'cap', 'beanie', 'shaved'];
export const ACCS = ['umbPlain', 'umbCyan', 'umbMagenta', 'umbAmber', 'visorCyan', 'visorRed', 'implant', 'phone',
  'ember', 'bowl', 'bag', 'backpack', 'pack'];

const BUILDS = [
  { chest: 9, hipD: 8, shW: 8, hipW: 5.5, limb: 1.0 },      // slim
  { chest: 11.5, hipD: 10, shW: 9.5, hipW: 6.8, limb: 1.25 }, // broad
];

// ------------------------------------------------------------------------------------------------ raster
function makeCanvas() {
  return { mat: new Uint8Array(FW * FH), val: new Uint8Array(FW * FH) };
}
// x in canvas texels, y = height above the feet line (the canvas keeps the feet at row OY)
function put(c, x, y, m, v) {
  x = Math.round(x); y = Math.round(y) + OY;
  if (x < 0 || y < 0 || x >= FW || y >= FH) return;
  c.mat[y * FW + x] = m; c.val[y * FW + x] = v;
}
/** Tapered capsule from A (radius ra) to B (radius rb). */
function capsule(c, ax, ay, bx, by, ra, rb, m, v) {
  ax *= SC; ay *= SC; bx *= SC; by *= SC; ra = Math.max(0.72, ra * SC); rb = Math.max(0.72, rb * SC);
  const x0 = Math.floor(Math.min(ax - ra, bx - rb)), x1 = Math.ceil(Math.max(ax + ra, bx + rb));
  const y0 = Math.floor(Math.min(ay - ra, by - rb)), y1 = Math.ceil(Math.max(ay + ra, by + rb));
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-6;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x + 0.5, py = y + 0.5;   // texel centre, skeleton coordinates
    let t = ((px - ax) * dx + (py - ay) * dy) / L2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const qx = ax + dx * t - px, qy = ay + dy * t - py, r = ra + (rb - ra) * t;
    if (qx * qx + qy * qy <= r * r) put(c, x + OX, y, m, v);
  }
}
function ellipse(c, cx, cy, rx, ry, m, v) {
  cx *= SC; cy *= SC; rx = Math.max(0.6, rx * SC); ry = Math.max(0.6, ry * SC);
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) for (let x = Math.floor(cx - rx + OX); x <= Math.ceil(cx + rx + OX); x++) {
    const qx = (x + 0.5 - OX - cx) / rx, qy = (y + 0.5 - cy) / ry;
    if (qx * qx + qy * qy <= 1) put(c, x, y, m, v);
  }
}
/** Filled polygon (even-odd, texel centres). pts = [x, y, x, y, ...] in skeleton coordinates. */
function poly(c, pts, m, v) {
  pts = pts.map((q) => q * SC);
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 1; i < pts.length; i += 2) { y0 = Math.min(y0, pts[i]); y1 = Math.max(y1, pts[i]); }
  const n = pts.length / 2;
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    const sy = y + 0.5, xs = [];
    for (let i = 0; i < n; i++) {
      const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[((i + 1) % n) * 2], by = pts[((i + 1) % n) * 2 + 1];
      if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) xs.push(ax + (sy - ay) / (by - ay) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k] - 0.5 + OX); x <= Math.floor(xs[k + 1] - 0.5 + OX); x++) put(c, x, y, m, v);
    }
  }
}
const pt = (c, x, y, m, v) => put(c, x * SC + OX, y * SC, m, v);

// ------------------------------------------------------------------------------------------------ skeleton
const LEN = { foot: 3, shin: 17, thigh: 19, torso: 21, neck: 3, upper: 13.5, fore: 11.5 };
const HIP_Y = LEN.foot + LEN.shin + LEN.thigh;   // 39

/** Joint angles of every frame of a pose. Angles in radians from straight down, + = forward (towards +x). */
function poseParams(name, f, n) {
  const ph = f / n * Math.PI * 2;
  const P = { view: POSES[name].view, lean: 0.04, breath: 0, tilt: 0, sit: false,
    legN: [0.05, 0.1], legF: [-0.05, 0.1], armN: [0.05, 0.2], armF: [-0.05, 0.2], handsF: null };
  const walkLegs = () => {
    const s = Math.sin(ph), sb = Math.sin(ph + Math.PI);
    P.legN = [0.42 * s, 0.08 + 0.75 * Math.max(0, Math.cos(ph + 0.35)) ** 1.6];
    P.legF = [0.42 * sb, 0.08 + 0.75 * Math.max(0, Math.cos(ph + Math.PI + 0.35)) ** 1.6];
    P.lean = 0.07;
  };
  switch (name) {
    case 'walk':
      walkLegs();
      P.armN = [-0.38 * Math.sin(ph), 0.25 + 0.2 * Math.max(0, -Math.sin(ph))];
      P.armF = [0.38 * Math.sin(ph), 0.25 + 0.2 * Math.max(0, Math.sin(ph))];
      break;
    case 'umb':
      walkLegs();
      P.armN = [0.55, 1.75];
      P.armF = [0.3 * Math.sin(ph), 0.25];
      break;
    case 'umbIdle':
      P.armN = [0.55, 1.75]; P.breath = f;
      break;
    case 'idle':
      P.legN = [0.07, 0.06]; P.legF = [-0.09, 0.04]; P.armN = [0.06, 0.18 + 0.04 * f]; P.armF = [-0.04, 0.15]; P.breath = f;
      P.lean = 0.02;
      break;
    case 'talk':
      P.legN = [0.06, 0.06]; P.legF = [-0.1, 0.05];
      P.armN = [0.55 + 0.25 * Math.sin(ph), 1.1 + 0.45 * Math.sin(ph * 2 + 1)];
      P.armF = [-0.04, 0.2]; P.tilt = -0.06 + 0.05 * Math.sin(ph); P.breath = f & 1;
      break;
    case 'phone':
      P.legN = [0.05, 0.06]; P.legF = [-0.08, 0.05];
      P.armN = [0.22, 2.05]; P.armF = [0.1, 1.1 + 0.1 * f]; P.tilt = 0.32; P.lean = 0.06;
      break;
    case 'smoke': {
      const cyc = [[0.08, 0.35], [0.28, 1.4], [0.32, 2.45], [0.22, 1.2]][f];
      P.legN = [0.06, 0.05]; P.legF = [-0.1, 0.05]; P.armN = cyc; P.armF = [-0.05, 0.2];
      P.tilt = f === 2 ? -0.1 : 0; P.lean = 0.0;
      break;
    }
    case 'eat':
      P.legN = [0.06, 0.05]; P.legF = [-0.08, 0.05];
      P.armF = [0.45, 1.5]; P.armN = f ? [0.32, 2.35] : [0.4, 1.55]; P.tilt = f ? 0.05 : 0.2; P.lean = 0.08;
      break;
    case 'sit':
      P.sit = true; P.legN = [1.45, 1.4]; P.legF = [1.35, 1.3]; P.armN = [0.75, 0.75]; P.armF = [0.6, 0.8];
      P.lean = 0.05 + 0.02 * f; P.breath = f;
      break;
    case 'cook':
      P.handsF = [[-5 + 3 * Math.sin(ph), 39 + Math.abs(Math.sin(ph)) * 3], [5 + 2 * Math.sin(ph + 1.3), 40 + 2 * Math.cos(ph)]];
      P.tilt = 0.18; P.breath = f & 1;
      break;
    case 'serve':
      P.handsF = f ? [[-6, 39], [7, 46]] : [[-6, 39], [6, 40]];
      P.breath = f;
      break;
    case 'idleF':
      P.handsF = null; P.breath = f;
      break;
    default: break;
  }
  return P;
}

const dirv = (a) => [Math.sin(a), -Math.cos(a)];

/** Joints of a side-view pose. Returns null-safe joint table (skeleton coordinates, x relative to OX). */
function sideJoints(P, B) {
  const J = {};
  const hipY = P.sit ? 25 : HIP_Y;
  const legs = {};
  for (const k of ['N', 'F']) {
    const [a, bend] = P['leg' + k];
    const d1 = dirv(a), d2 = dirv(a - bend);
    const knee = [d1[0] * LEN.thigh, hipY + d1[1] * LEN.thigh];
    const ank = [knee[0] + d2[0] * LEN.shin, knee[1] + d2[1] * LEN.shin];
    legs[k] = { knee, ank, a2: a - bend };
  }
  // ground contact: the lower ankle stands on the floor (a sitting person keeps the stool height)
  let bob = 0;
  if (!P.sit) bob = LEN.foot - Math.min(legs.N.ank[1], legs.F.ank[1]);
  else bob = LEN.foot - Math.min(legs.N.ank[1], legs.F.ank[1]);
  J.hip = [0, hipY + bob];
  for (const k of ['N', 'F']) {
    const L = legs[k];
    J['knee' + k] = [L.knee[0], L.knee[1] + bob];
    J['ank' + k] = [L.ank[0], L.ank[1] + bob];
    J['a2' + k] = L.a2;
  }
  const tl = P.lean;
  const sh = [J.hip[0] + Math.sin(tl) * LEN.torso, J.hip[1] + Math.cos(tl) * LEN.torso + (P.breath ? 0.6 : 0)];
  J.sh = sh;
  J.neck = [sh[0] + Math.sin(tl) * 2.5 + 0.6, sh[1] + 2.5];
  J.head = [J.neck[0] + 0.8 * HK + Math.sin(P.tilt) * 4 * HK, J.neck[1] + 5.5 * HK - Math.abs(Math.sin(P.tilt)) * 1.2];
  for (const k of ['N', 'F']) {
    const [a, bend] = P['arm' + k];
    const s0 = [sh[0] + (k === 'N' ? 0.5 : -0.5), sh[1] - 1.5];
    const d1 = dirv(a + tl), d2 = dirv(a + tl + bend);
    const el = [s0[0] + d1[0] * LEN.upper, s0[1] + d1[1] * LEN.upper];
    const wr = [el[0] + d2[0] * LEN.fore, el[1] + d2[1] * LEN.fore];
    J['s' + k] = s0; J['el' + k] = el; J['wr' + k] = wr;
    J['hand' + k] = [wr[0] + d2[0] * 1.8, wr[1] + d2[1] * 1.8];
  }
  return J;
}

/** Draw one side-view figure into the canvas. */
function drawSide(c, P, O) {
  const B = BUILDS[O.build], J = sideJoints(P, B), w = B.limb;
  const SK = MAT.SKIN, LO = MAT.LOWER, UP = MAT.UPPER, OU = MAT.OUTER;
  const back = 0.8;   // the far limbs are a little darker (they are further from the light of the street)
  const cloth = 205, dark = Math.round(cloth * back);
  const leg = (k, v) => {
    const kn = J['knee' + k], an = J['ank' + k];
    capsule(c, J.hip[0], J.hip[1], kn[0], kn[1], 3.3 * w, 2.6 * w, LO, v);
    const tights = O.lower === 'skirt';
    capsule(c, kn[0], kn[1], an[0], an[1], 2.5 * w, 1.7 * w, LO, tights ? Math.round(v * 0.42) : v);
    // shoe: heel under the ankle, toe forward along the ground
    const toe = [an[0] + 5.2, Math.max(an[1] - 2.2, 0.6)];
    capsule(c, an[0] - 0.6, an[1] - 1.2, toe[0], toe[1], 1.6, 1.3, LO, Math.round(70 * (v / cloth)));
  };
  const arm = (k, v, vs) => {
    const s = J['s' + k], el = J['el' + k], wr = J['wr' + k], h = J['hand' + k];
    const sleeveFull = O.upper !== 'tee' || O.outer;
    const matA = O.outer ? OU : UP;
    const r0 = (O.outer ? 2.7 : 2.4) * w, r1 = (O.outer ? 2.3 : 2.0) * w;
    if (sleeveFull) {
      capsule(c, s[0], s[1], el[0], el[1], r0, r1, matA, v);
      capsule(c, el[0], el[1], wr[0], wr[1], r1, (O.outer ? 1.9 : 1.6) * w, matA, v);
    } else {
      capsule(c, el[0], el[1], wr[0], wr[1], 1.7 * w, 1.4 * w, SK, vs);
      capsule(c, s[0], s[1], el[0], el[1], 2.0 * w, 1.8 * w, SK, vs);
      const mid = [s[0] + (el[0] - s[0]) * 0.45, s[1] + (el[1] - s[1]) * 0.45];
      capsule(c, s[0], s[1], mid[0], mid[1], 2.6 * w, 2.4 * w, UP, v);
    }
    ellipse(c, h[0], h[1], 1.6, 1.8, SK, vs);
  };
  // far leg, far arm
  leg('F', dark);
  arm('F', dark, Math.round(235 * back));
  // torso
  const hp = J.hip, sh = J.sh, ch = B.chest, hd = B.hipD;
  const torso = (m, v, grow, hemY) => {
    const g = grow;
    poly(c, [
      hp[0] - hd / 2 - g, hemY, hp[0] + hd / 2 + g, hemY,
      sh[0] + ch / 2 + g * 0.8, sh[1] - 6, sh[0] + ch / 2 - 0.5 + g, sh[1] - 1,
      sh[0] + 1, sh[1] + 1.2 + g * 0.5, sh[0] - ch / 2 + 1, sh[1] + 0.4 + g * 0.5, sh[0] - ch / 2 - g * 0.5, sh[1] - 4,
    ], m, v);
  };
  leg('N', cloth);
  if (O.lower === 'skirt') {
    const kn = [(J.kneeN[0] + J.kneeF[0]) / 2, (J.kneeN[1] + J.kneeF[1]) / 2];
    const sw = P.sit ? 0 : 1.5;
    poly(c, [hp[0] - hd / 2 - 0.5, hp[1] + 2, hp[0] + hd / 2 + 0.5, hp[1] + 2, kn[0] + 5 + sw, kn[1] + 3, kn[0] - 5 - sw, kn[1] + 3], LO, cloth);
  }
  torso(UP, cloth, 0, hp[1] - 2);
  // belt line / hem of the shirt
  if (!O.outer) for (let x = -hd / 2; x <= hd / 2; x++) pt(c, hp[0] + x, hp[1] + 0.5, UP, 168);
  if (O.outer) {
    const coat = O.outer === 'coat';
    const hem = coat ? (P.sit ? hp[1] - 4 : Math.max(J.kneeN[1], J.kneeF[1]) + 1) : hp[1] - 3;
    torso(OU, cloth, 1.2, hp[1] - 2);
    if (coat) {
      // the skirt of the coat hangs between the legs and swings with them
      const kx = (J.kneeN[0] + J.kneeF[0]) / 2;
      if (P.sit) {
        poly(c, [hp[0] - hd / 2 - 1.2, hp[1] + 1, hp[0] + hd / 2 + 1.5, hp[1] + 1, hp[0] + hd / 2 + 9, hp[1] - 3, hp[0] - hd / 2 - 1.5, hp[1] - 6], OU, cloth);
      } else {
        poly(c, [hp[0] - hd / 2 - 1.4, hp[1] + 1, hp[0] + hd / 2 + 1.6, hp[1] + 1, kx + hd / 2 + 3.5, hem, kx - hd / 2 - 3.2, hem], OU, cloth);
      }
      for (let y = Math.round(hem) + 1; y < sh[1] - 6; y += 1) if (y % 6 === 0) pt(c, sh[0] + ch / 2 - 1 + (hp[0] - sh[0]) * (sh[1] - y) / (sh[1] - hp[1]), y, OU, 165);
    }
    // collar
    capsule(c, sh[0] - 2, sh[1] - 0.5, sh[0] + 2.5, sh[1] + 0.8, 1.6, 1.6, OU, 182);
  }
  // neck + head (profile, facing +x)
  const hc = J.head;
  capsule(c, sh[0], sh[1] - 1, J.neck[0], J.neck[1], 1.9, 1.8, SK, 214);
  const hq = (x, y) => [hc[0] + x * HK, hc[1] + y * HK];
  ellipse(c, hc[0], hc[1], 4.4 * HK, 5.4 * HK, SK, 235);
  pt(c, ...hq(4.6, -0.3), SK, 228);                           // nose
  pt(c, ...hq(4.2, 0.2), SK, 228);
  pt(c, ...hq(3.4, -4.3), SK, 214);                           // chin shadow line
  pt(c, ...hq(2.4, 0.9), SK, 40);                             // eye
  pt(c, ...hq(3.0, -2.4), SK, 172);                           // mouth
  pt(c, ...hq(-0.8, 0.2), SK, 200);                           // ear
  if (O.upper === 'hoodie') {
    // hood up: around the back and the top of the head, the face stays open
    poly(c, [[-5.6, -5.5], [-5.4, 3], [-2.5, 6.4], [2.4, 6.2], [4.6, 3.2], [1.6, 2.4], [0.6, -3.5], [-1, -6.5]].flatMap(([x, y]) => hq(x, y)), UP, 190);
  }
  arm('N', cloth, 235);
  return J;
}

/** Front view (workers behind a counter, people at a window). */
function drawFront(c, P, O) {
  const B = BUILDS[O.build], w = B.limb;
  const SK = MAT.SKIN, LO = MAT.LOWER, UP = MAT.UPPER, OU = MAT.OUTER;
  const cloth = 205;
  const hipY = HIP_Y, shY = hipY + LEN.torso + (P.breath ? 0.6 : 0);
  const J = { hip: [0, hipY], sh: [0, shY] };
  for (const s of [-1, 1]) {
    capsule(c, s * 3.4, hipY, s * 3.6, LEN.foot + LEN.shin, 3.4 * w, 2.7 * w, LO, cloth - (s > 0 ? 12 : 0));
    capsule(c, s * 3.6, LEN.foot + LEN.shin, s * 3.6, LEN.foot + 1, 2.5 * w, 1.8 * w, LO, O.lower === 'skirt' ? 86 : cloth - (s > 0 ? 12 : 0));
    capsule(c, s * 3.6, 2.4, s * 4.2, 1.2, 2, 1.8, LO, 70);
  }
  if (O.lower === 'skirt') poly(c, [-B.hipW - 1, hipY + 2, B.hipW + 1, hipY + 2, B.hipW + 4, 21, -B.hipW - 4, 21], LO, cloth);
  const torso = (m, v, g, hem) => poly(c, [-B.hipW - g, hem, B.hipW + g, hem, B.shW + g, shY - 2, B.shW - 2 + g, shY + 0.8,
    -B.shW + 2 - g, shY + 0.8, -B.shW - g, shY - 2], m, v);
  torso(UP, cloth, 0, hipY - 2);
  if (O.outer) {
    const hem = O.outer === 'coat' ? 22 : hipY - 3;
    torso(OU, cloth, 1, hem);
    for (let y = Math.round(hem) + 1; y < shY - 1; y++) pt(c, 0, y, OU, 160);    // the open front
    for (let y = Math.round(hem) + 1; y < shY - 1; y++) pt(c, 1, y, UP, 190);
  }
  // arms: hands either hang at the sides or reach forward to the counter (foreshortened forearm)
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    const s0 = [s * (B.shW - 1.5), shY - 1.8];
    const sleeve = O.outer ? OU : UP, full = O.upper !== 'tee' || O.outer;
    let el, hd;
    if (!P.handsF) { el = [s * (B.shW + 0.8), shY - 14]; hd = [s * (B.shW + 1.3), shY - 25]; }
    else { el = [s * (B.shW + 0.5), shY - 13]; hd = P.handsF[i]; }
    const vv = cloth - (s > 0 ? 10 : 0);
    if (full) { capsule(c, s0[0], s0[1], el[0], el[1], 2.5 * w, 2.1 * w, sleeve, vv); capsule(c, el[0], el[1], hd[0], hd[1] + 1.5, 2.1 * w, 1.7 * w, sleeve, vv - 8); }
    else {
      capsule(c, s0[0], s0[1], el[0], el[1], 2.0 * w, 1.8 * w, SK, 228);
      capsule(c, el[0], el[1], hd[0], hd[1] + 1.5, 1.8 * w, 1.5 * w, SK, 222);
      capsule(c, s0[0], s0[1], s0[0] + (el[0] - s0[0]) * 0.45, s0[1] + (el[1] - s0[1]) * 0.45, 2.6 * w, 2.4 * w, UP, vv);
    }
    ellipse(c, hd[0], hd[1], 1.7, 1.8, SK, 235);
    J[i ? 'handN' : 'handF'] = hd;
  }
  const hc = [0, shY + 3 + 5.6 * HK - Math.sin(P.tilt) * 1.5];
  capsule(c, 0, shY, 0, shY + 3, 2.1, 2.0, SK, 212);
  ellipse(c, hc[0], hc[1], 4.4 * HK, 5.4 * HK, SK, 235);
  const eyeY = (P.tilt > 0.1 ? -0.2 : 0.5) * HK, eyeV = P.tilt > 0.1 ? 70 : 40;
  pt(c, -1.8 * HK, hc[1] + eyeY, SK, eyeV); pt(c, 1.8 * HK, hc[1] + eyeY, SK, eyeV);
  pt(c, 0, hc[1] - 1.4 * HK, SK, 214);
  pt(c, 0, hc[1] - 3 * HK, SK, 172);
  if (O.upper === 'hoodie') {
    poly(c, [[-5.8, -5], [-5.6, 3.5], [-3, 6.6], [3, 6.6], [5.6, 3.5], [5.8, -5], [4.3, -4.8], [4.2, 3.6], [0, 5.0], [-4.2, 3.6], [-4.3, -4.8]]
      .flatMap(([x, y]) => [x * HK, hc[1] + y * HK]), UP, 190);
  }
  J.head = hc; J.neck = [0, shY + 2];
  return J;
}

// ------------------------------------------------------------------------------------------------ hair & accessories
/** Draw a hair style around a head centred at (0, 0) of a canvas (offset by HC). Grey values, tinted later. */
function drawHair(c, style, view, cx, cy) {
  const H = 3, v = 200, vd = 165;   // material id is irrelevant here (one sprite)
  const side = view === 'side';
  const e = (x, y, rx, ry, vv = v) => ellipse(c, cx + x * HK, cy + y * HK, rx * HK, ry * HK, H, vv);
  const p = (pts, vv = v) => poly(c, pts.map((q, i) => q * HK + (i & 1 ? cy : cx)), H, vv);
  switch (style) {
    case 'short':
      if (side) { p([-4.9, -0.5, -4.6, 3.6, -2, 5.9, 2.5, 5.8, 4.7, 3.2, 4.2, 2.2, 1, 3.2, -0.6, 2.2, -2.4, 1.2, -3, -1.8]); }
      else p([-4.9, 0.5, -4.6, 4, -2, 5.9, 2, 5.9, 4.6, 4, 4.9, 0.5, 3.8, 3, 0, 3.6, -3.8, 3]);
      break;
    case 'long':
      if (side) p([-5.2, -9, -5.4, 3.6, -2.4, 6.1, 2.6, 5.9, 4.8, 3.2, 4.3, 2, 1, 3.3, -1.4, 2, -2.4, -2, -2.6, -9]);
      else p([-5.6, -9, -5.4, 4, -2, 6.1, 2, 6.1, 5.4, 4, 5.6, -9, 4.2, -9, 4.0, 3, 0, 4.0, -4.0, 3, -4.2, -9]);
      break;
    case 'bun':
      if (side) { p([-4.9, -0.5, -4.6, 3.6, -2, 5.9, 2.5, 5.8, 4.7, 3.2, 4.2, 2.2, 0, 3.4, -3, 0.5]); e(-4.4, 5.2, 2.2, 2.2, vd); }
      else { p([-4.9, 0.5, -4.6, 4, -2, 5.9, 2, 5.9, 4.6, 4, 4.9, 0.5, 3.8, 3.2, 0, 3.8, -3.8, 3.2]); e(0, 7.4, 2.3, 2.0, vd); }
      break;
    case 'crest':   // shaved sides, a tall crest
      if (side) p([-4.5, 2.5, -3.4, 6.5, 0, 8.4, 3.6, 6.4, 4.2, 4.2, 0, 5.3]);
      else p([-1.6, 4.0, -1.8, 8.2, 0, 9.2, 1.8, 8.2, 1.6, 4.0]);
      break;
    case 'bob':
      if (side) p([-5.1, -4.5, -5.3, 3.6, -2.2, 6.1, 2.6, 5.9, 4.9, 3.3, 4.9, 1.2, 1.4, 3.3, -1.2, 1.5, -2.0, -4.5]);
      else p([-5.5, -4.5, -5.4, 4, -2, 6.1, 2, 6.1, 5.4, 4, 5.5, -4.5, 4.2, -4.5, 4.2, 2.6, 0, 3.7, -4.2, 2.6, -4.2, -4.5]);
      break;
    case 'cap':
      if (side) { p([-4.8, 1.8, -4.4, 4.8, -1.5, 6.4, 2.5, 6.0, 4.6, 3.4, 4.6, 2.2]); p([3.5, 2.0, 8.6, 1.6, 8.4, 3.0, 3.8, 3.6], vd); }
      else { p([-4.9, 2.2, -4.6, 4.8, -2, 6.4, 2, 6.4, 4.6, 4.8, 4.9, 2.2]); p([-4.8, 1.2, 4.8, 1.2, 4.2, 2.6, -4.2, 2.6], vd); }
      break;
    case 'beanie':
      if (side) { p([-5.0, 0.6, -4.8, 5.0, -2, 7.2, 2.2, 7.0, 4.6, 4.6, 4.7, 1.8]); for (let x = -4; x <= 4; x++) pt(c, cx + x * HK, cy + 1.4 * HK, H, vd); }
      else { p([-5.0, 1, -4.8, 5, -2, 7.4, 2, 7.4, 4.8, 5, 5.0, 1]); for (let x = -4; x <= 4; x++) pt(c, cx + x * HK, cy + 1.6 * HK, H, vd); }
      break;
    case 'shaved':
    default:
      if (side) p([-4.6, 0.5, -4.2, 4.2, -1.8, 5.6, 2.3, 5.4, 4.3, 3.3, 0.5, 3.7]);
      else p([-4.6, 1, -4.4, 4.5, -2, 5.6, 2, 5.6, 4.4, 4.5, 4.6, 1, 0, 4.4]);
      break;
  }
}

// ------------------------------------------------------------------------------------------------ the atlas
function makeRng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bounding box of the texels of canvas c that pass test(i). */
function bbox(c, test) {
  let x0 = FW, y0 = FH, x1 = -1, y1 = -1;
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    if (!test(y * FW + x)) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

// LOD palettes for the far silhouettes: [skin, lower, upper, outer, hair] sRGB
const LOD_PAL = [
  [[200, 150, 120], [40, 44, 60], [150, 40, 50], [30, 30, 38], [30, 24, 22]],
  [[140, 95, 70], [60, 60, 70], [210, 200, 180], [80, 120, 130], [20, 18, 18]],
  [[230, 190, 160], [30, 30, 40], [50, 70, 110], [180, 160, 60], [150, 110, 70]],
  [[110, 75, 55], [70, 50, 40], [40, 40, 44], [40, 40, 48], [15, 15, 15]],
  [[210, 165, 135], [90, 30, 40], [220, 220, 230], [140, 30, 120], [200, 200, 200]],
  [[170, 120, 90], [40, 50, 50], [30, 110, 110], [25, 25, 30], [60, 40, 30]],
  [[235, 200, 175], [120, 110, 100], [80, 80, 90], [200, 80, 30], [100, 60, 40]],
  [[150, 105, 80], [35, 35, 45], [180, 170, 40], [30, 30, 40], [25, 20, 20]],
];

/**
 * Build the atlas of people.
 * @param {{width?: number, lodPoses?: string[]}} [opts]
 */
export function makePeopleAtlas(opts = {}) {
  const AW = opts.width || 2048;
  const items = [];      // { w, h, data: {alb, emi} as arrays of w*h*4, ax, ay, key }
  const index = new Map();
  const anchors = new Map();

  const addItem = (key, w, h, alb, emi, ax, ay) => { index.set(key, items.length); items.push({ w, h, alb, emi, ax, ay }); };
  // copy a region of canvas texels into an item (grey value -> albedo, flip to row 0 = top)
  const cut = (key, c, test, val, emiFn) => {
    const b = bbox(c, test);
    if (!b) return;
    const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
    const alb = new Uint8ClampedArray(w * h * 4), emi = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const si = (b.y0 + y) * FW + b.x0 + x;
      if (!test(si)) continue;
      const di = ((h - 1 - y) * w + x) * 4;
      const v = val(si);
      alb[di] = v[0]; alb[di + 1] = v[1]; alb[di + 2] = v[2]; alb[di + 3] = 255;
      if (emiFn) { const e = emiFn(si); if (e) { emi[di] = e[0]; emi[di + 1] = e[1]; emi[di + 2] = e[2]; } }
    }
    // anchor: the feet origin of the working canvas, in texels from the frame's left / bottom
    addItem(key, w, h, alb, emi, OX - b.x0, OY - b.y0);
  };
  const grey = (c) => (i) => [c.val[i], c.val[i], c.val[i]];

  // ---- figures, for every size class (rasterised at its scale: native pixel art)
  const sizeOf = (sz) => { SC = SIZES[sz].h / 74; HK = SIZES[sz].head || 1; };
  SIZES.forEach((S, sz) => OUTFITS.forEach((O, oi) => {
    if (S.outfits && !S.outfits.includes(oi)) return;
    sizeOf(sz);
    for (const pose in POSES) {
      const { n, view } = POSES[pose];
      for (let f = 0; f < n; f++) {
        const c = makeCanvas();
        const P = poseParams(pose, f, n);
        const J = view === 'side' ? drawSide(c, P, O) : drawFront(c, P, O);
        for (const m of MATS) cut(`${sz}|${oi}|${m}|${pose}|${f}`, c, (i) => c.mat[i] === m, grey(c));
        // anchors in texels from the feet (the skeleton's units times the size's scale)
        const a = (q) => (q ? [q[0] * SC, q[1] * SC] : [0, 50 * SC]);
        anchors.set(`${sz}|${oi}|${pose}|${f}`, {
          head: a(J.head), handN: a(J.handN), handF: a(J.handF), hip: a(J.hip), back: a(J.sh), tilt: P.tilt, view,
          eye: J.head ? a([J.head[0] + (view === 'side' ? 2.6 : 0) * HK, J.head[1] + 0.9 * HK]) : [0, 68 * SC],
        });
        // far silhouette (LOD): the middle size only, a few poses, every palette, half resolution
        if (sz === 1 && oi < 8 && (pose === 'walk' || pose === 'idle' || pose === 'umb')) {
          const pal = LOD_PAL[oi % LOD_PAL.length];
          lodCut(`lod|${oi}|${pose}|${f}`, c, pal);
        }
      }
    }
  }));

  function lodCut(key, c, pal) {
    // 2x2 box down-sample of the composited colour figure (majority coverage)
    const w2 = FW / 2, h2 = FH / 2;
    const col = new Float32Array(w2 * h2 * 3), cov = new Uint8Array(w2 * h2);
    for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
      const i = y * FW + x, m = c.mat[i];
      if (!m) continue;
      const j = (y >> 1) * w2 + (x >> 1), base = pal[m - 1], k = c.val[i] / 205;
      for (let q = 0; q < 3; q++) col[j * 3 + q] += Math.min(255, base[q] * k);
      cov[j]++;
    }
    const cc = { mat: new Uint8Array(w2 * h2), val: null, col };
    let x0 = w2, y0 = h2, x1 = -1, y1 = -1;
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
      const j = y * w2 + x;
      if (cov[j] < 2) continue;
      cc.mat[j] = 1;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 < 0) return;
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    const alb = new Uint8ClampedArray(w * h * 4), emi = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = (y0 + y) * w2 + x0 + x;
      if (!cc.mat[j]) continue;
      const di = ((h - 1 - y) * w + x) * 4;
      for (let q = 0; q < 3; q++) alb[di + q] = col[j * 3 + q] / cov[j];
      alb[di + 3] = 255;
    }
    addItem(key, w, h, alb, emi, OX / 2 - x0, OY / 2 - y0);
  }

  // ---- hair, per size (head centre at the canvas point (OX, 50))
  SIZES.forEach((S, sz) => {
    sizeOf(sz);
    for (const style of HAIR) for (const view of ['side', 'front']) {
      const c = makeCanvas();
      drawHair(c, style, view, 0, 50 / SC);
      cut(`hair|${sz}|${style}|${view}`, c, (i) => c.mat[i] !== 0, grey(c));
      const it = items[index.get(`hair|${sz}|${style}|${view}`)];
      if (it) it.ay += 50;   // anchor on the head centre
    }
  });

  // ---- accessories (anchors: umbrella = hand on the handle, visor = eye, phone / ember / bowl = hand, bag = hip,
  //      backpack = shoulder)
  const accCanvas = (draw, ax, ay, key, emiCol) => {
    const c = makeCanvas();
    draw(c);
    cut(key, c, (i) => c.mat[i] !== 0, (i) => (c.mat[i] === 2 ? emiCol || [255, 255, 255] : [c.val[i], c.val[i], c.val[i]]),
      (i) => (c.mat[i] === 2 ? emiCol : null));
    const it = items[index.get(key)];
    if (it) { it.ax -= ax * SC; it.ay += ay * SC; }
  };
  const umb = (key, led) => accCanvas((c) => {
    const cy = 37, r = 21;
    // canopy: a flat dome made of 8 panels, ribs as darker lines; LED tips on the rim
    for (let x = -r; x <= r; x++) {
      const top = cy + 4 + Math.round(8.5 * Math.sqrt(Math.max(0, 1 - (x / r) ** 2)));
      const bot = cy + 2 + Math.round(1.6 * Math.cos(x / r * Math.PI * 4)) * 0;
      for (let y = bot; y <= top; y++) {
        const rib = Math.abs(((x + r) % 7) - 3.5) < 0.6;
        pt(c, x, y, 1, rib ? 120 : (y === top ? 170 : 150));
      }
      const scallop = (((x + r) % 7) === 0);
      pt(c, x, bot - (scallop ? 0 : 1), led && !scallop ? 2 : 1, 110);
    }
    pt(c, 0, cy + 14, 1, 120); pt(c, 0, cy + 15, 1, 120);
    for (let y = 0; y < cy + 3 - 22; y++) pt(c, 0, 22 + y, 1, 90);    // shaft, from the hand (y 22) up
    pt(c, 1, 21, 1, 80); pt(c, 1, 20, 1, 80); pt(c, 0, 20, 1, 80);
  }, 0, 22, key, led);
  // the things that go with the size of the body (umbrellas, bags) are drawn per size; the small ones (visor,
  // implant, phone, ember, bowl) once, at their real size
  SIZES.forEach((S, sz) => {
    sizeOf(sz);
    umb(`acc|${sz}|umbPlain`, null);
    umb(`acc|${sz}|umbCyan`, [60, 230, 255]);
    umb(`acc|${sz}|umbMagenta`, [255, 60, 200]);
    umb(`acc|${sz}|umbAmber`, [255, 170, 40]);
    bags(sz);
  });
  SC = 1; HK = 1;
  const visor = (key, col) => accCanvas((c) => {
    for (let x = -1; x <= 3; x++) pt(c, x, 50, x >= 0 ? 2 : 1, 60);
    pt(c, -2, 50, 1, 60); pt(c, -3, 50.6, 1, 60);
  }, 0, 50, key, col);
  visor('acc|visorCyan', [80, 240, 255]);
  visor('acc|visorRed', [255, 40, 60]);
  accCanvas((c) => { pt(c, 0, 50, 2, 0); pt(c, 0, 49, 2, 0); pt(c, 1, 48, 1, 80); }, 0, 50, 'acc|implant', [120, 255, 160]);
  accCanvas((c) => { for (let y = 0; y < 3; y++) { pt(c, 0, 50 + y, 2, 0); pt(c, 1, 50 + y, 1, 50); } }, 0, 51, 'acc|phone', [150, 210, 255]);
  accCanvas((c) => { pt(c, 0, 50, 1, 230); pt(c, 1, 50, 1, 230); pt(c, 2, 50, 2, 0); }, 0, 50, 'acc|ember', [255, 120, 40]);
  accCanvas((c) => { for (let x = -3; x <= 3; x++) for (let y = 0; y < 3; y++) if (Math.abs(x) <= 3 - (y === 0 ? 1 : 0)) pt(c, x, 50 + y, 1, y === 2 ? 220 : 180); }, 0, 51, 'acc|bowl');
  function bags(sz) {
    accCanvas((c) => {
      for (let x = -3; x <= 3; x++) for (let y = 0; y < 6; y++) pt(c, x, 44 + y, 1, y === 5 ? 120 : 140);
      for (let k = 0; k < 14; k++) pt(c, -2 + k * 0.45, 50 + k * 1.2, 1, 90);
    }, 0, 50, `acc|${sz}|bag`);
    accCanvas((c) => {
      for (let x = -6; x <= -1; x++) for (let y = 0; y < 13; y++) if (!(x === -6 && (y === 0 || y === 12))) pt(c, x, 40 + y, 1, x === -1 ? 120 : 150);
      for (let y = 2; y < 11; y++) pt(c, -6, 40 + y, (y % 3 === 0) ? 2 : 1, 110);   // a strip of LEDs on the back
    }, 0, 52, `acc|${sz}|backpack`, [255, 60, 180]);
    accCanvas((c) => {
      for (let x = -5; x <= -1; x++) for (let y = 0; y < 10; y++) pt(c, x, 42 + y, 1, 130);
    }, 0, 52, `acc|${sz}|pack`);
  }

  // ---- pack the items into one sheet (shelves, tallest first)
  const order = items.map((_, i) => i).sort((a, b) => items[b].h - items[a].h || items[b].w - items[a].w);
  let x = 0, y = 0, shelfH = 0;
  const pos = new Array(items.length);
  for (const i of order) {
    const it = items[i];
    if (x + it.w + 1 > AW) { x = 0; y += shelfH + 1; shelfH = 0; }
    pos[i] = [x, y];
    x += it.w + 1; shelfH = Math.max(shelfH, it.h);
  }
  const AH = y + shelfH + 1;
  const sd = createSpriteData(AW, AH);
  sd.frames = items.map((it, i) => {
    const [px, py] = pos[i];
    for (let yy = 0; yy < it.h; yy++) for (let xx = 0; xx < it.w; xx++) {
      const si = (yy * it.w + xx) * 4, di = ((py + yy) * AW + px + xx) * 4;
      if (!it.alb[si + 3]) continue;
      sd.albedo[di] = it.alb[si]; sd.albedo[di + 1] = it.alb[si + 1]; sd.albedo[di + 2] = it.alb[si + 2]; sd.albedo[di + 3] = 255;
      sd.emissive[di] = it.emi[si]; sd.emissive[di + 1] = it.emi[si + 1]; sd.emissive[di + 2] = it.emi[si + 2];
      sd.normal[di + 2] = 30;     // cloth and skin: a faint sheen in the wet night, not a mirror
    }
    return { x: px, y: py, w: it.w, h: it.h, ax: it.ax, ay: it.ay };
  });

  const get = (k) => { const i = index.get(k); return i === undefined ? -1 : i; };
  // frames cut at a counter: the same texels, only the rows above `cut` texels over the feet (people standing
  // behind a counter, a sill, a parapet: the engine paints far to near, so the counter cannot hide them)
  const cutCache = new Map();
  const cutFrame = (fi, cut) => {
    if (fi < 0) return -1;
    const key = fi * 1000 + cut;
    if (cutCache.has(key)) return cutCache.get(key);
    const f = sd.frames[fi];
    const h2 = Math.min(f.h, Math.floor(f.h - f.ay - cut));
    let out = -1;
    if (h2 > 0) { out = sd.frames.length; sd.frames.push({ x: f.x, y: f.y, w: f.w, h: h2, ax: f.ax, ay: f.ay - (f.h - h2) }); }
    cutCache.set(key, out);
    return out;
  };
  const BODY = new Set(['umbPlain', 'umbCyan', 'umbMagenta', 'umbAmber', 'bag', 'backpack', 'pack']);
  return {
    sd, POSES, OUTFITS, HAIR, ACCS, MAT, SIZES,
    frame: (outfit, mat, pose, f, size = 1) => get(`${size}|${outfit}|${mat}|${pose}|${f}`),
    /** a frame cut at `cut` texels above the feet; must be called BEFORE the texture is created */
    cutFrame,
    anchor: (outfit, pose, f, size = 1) => anchors.get(`${size}|${outfit}|${pose}|${f}`),
    hair: (style, view, size = 1) => get(`hair|${size}|${style}|${view}`),
    acc: (name, size = 1) => get(BODY.has(name) ? `acc|${size}|${name}` : `acc|${name}`),
    lod: (variant, pose, f) => get(`lod|${variant}|${pose}|${f}`),
    LOD_VARIANTS: 8,
    size: [AW, AH],
  };
}

