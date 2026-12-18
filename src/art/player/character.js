// AZAHAR art - THE PLAYER: an original cyberpunk courier. Long dark-teal coat with an orange lining that shows when
// the tail flies, red scarf, a cyan visor that glows in the dark (the face reads at 74 px even in a black alley),
// compact backpack with an antenna and a magenta status LED, a short carbine. Seen from the side, facing right.
//
// VOLUME = LONCHAS ONLY, LAMINATED LIKE THE CITY KIT. The character is EIGHT parts stacked in depth with air between
// them, and every part is itself a stack of flat cards: one integer level per element, round things as stacks of
// shrinking flat shapes a tone lighter towards the front (raster.js stackCapsule / stackDisc / stackPoly), the
// hand-drawn lit / shaded edge of every level in colour only (raster.js edges), the silhouette darker but at its own
// level (no embossed rim). No inflated relief, no painted volume shading. Far to near:
//     backArm  backLeg  pack  body (hips, shirt, neck, head)  frontLeg  coat (+ collar, scarf, strap)  gun  frontArm
// The engine lights every layer (src/engine: lit G-buffer), so the street's neons and lamps fall on the coat.
//
// makePlayerSheet() draws every pose of every clip (poses.js) into cels, crops them and packs them into ONE sheet
// (one texture = the whole character batches into a single draw call per layer run).

import { Cel, mat, shade } from './raster.js';
import { poseOf, CLIPS, BONES, SCALE } from './poses.js';
import { createSpriteData, setRelief, RELIEF_SCALE } from '../spritedata.js';
import { levelNormals } from '../city/core.js';

/** Draw order and depth (world px; - = nearer the camera) of the layers. */
export const PARTS = ['backArm', 'backLeg', 'pack', 'body', 'frontLeg', 'coat', 'gun', 'frontArm'];
export const PART_DZ = Object.fromEntries(Object.entries({ backArm: 8, backLeg: 5, pack: 3.5, body: 0, frontLeg: -4, coat: -5.5, gun: -7, frontArm: -8.5 }).map(([k, v]) => [k, v * SCALE]));
/** parts that have a second version for the aiming pose */
export const AIM_PARTS = ['backArm', 'gun', 'frontArm'];
/** world px from the aiming shoulder to the muzzle of the aiming pose (facing right; the same in every frame) */
export const SH_TO_MUZZLE = [30.1 * SCALE, -0.9 * SCALE];

const PAL = {
  coat: mat('#4a6270', { g: 92, lv: 2 }), coatDk: mat('#33444f', { g: 70 }), coatHi: mat('#7a98a6', { g: 110 }),
  lining: mat('#c25a2c', { g: 30, lv: 1 }), collar: mat('#3e525e', { g: 80, lv: 5 }),
  shirt: mat('#5e2b3d', { g: 30, lv: 1 }), pants: mat('#3a3c5a', { g: 48, lv: 1 }), pad: mat('#565a7a', { g: 120, lv: 4 }),
  boot: mat('#2a2a34', { g: 170, lv: 1 }), sole: mat('#4c4c56', { g: 50, lv: 1 }),
  skin: mat('#c68d69', { g: 40, lv: 2 }), skinDk: mat('#9c6a50', { g: 30, lv: 2 }),
  hair: mat('#231b27', { g: 120, lv: 4 }), hairHi: mat('#3e3146', { g: 140, lv: 5 }),
  visor: mat('#a8f6ff', { g: 240, lv: 6, e: '#3fe6ff', ol: false }),
  scarf: mat('#c23a2d', { g: 30, lv: 6 }), scarfDk: mat('#8d2a22', { g: 26, lv: 5 }),
  glove: mat('#2c2c35', { g: 100, lv: 2 }),
  gun: mat('#3c4049', { g: 180, lv: 1 }), gunDk: mat('#25272e', { g: 150, lv: 1 }), gunHi: mat('#5a606c', { g: 200, lv: 3 }),
  sight: mat('#ff8090', { g: 220, lv: 4, e: '#ff3352', ol: false }),
  pack: mat('#566048', { g: 50, lv: 1 }), packDk: mat('#3e4634', { g: 40, lv: 3 }),
  led: mat('#ff9ff0', { g: 220, lv: 4, e: '#ff4fd8', ol: false }), wire: mat('#1a1a1e', { g: 60, lv: 2 }),
  tip: mat('#ffe08a', { g: 120, lv: 3, e: '#ffb43c', ol: false }),
};
const BACK = 0.74;   // the far arm and leg are a little darker, so the two sides of the body read apart

// ---------------------------------------------------------------------------------------------------------
// geometry
// ---------------------------------------------------------------------------------------------------------

const dirOf = (a) => [Math.sin(a), -Math.cos(a)];          // arm angle: 0 = hanging down, pi/2 = forward
const add = (p, d, k = 1) => [p[0] + d[0] * k, p[1] + d[1] * k];

/** two-bone IK: root -> target with lengths a, b; pick = (k1, k2) => chosen joint */
function ik(root, target, a, b, pick) {
  let dx = target[0] - root[0], dy = target[1] - root[1];
  let d = Math.hypot(dx, dy);
  const dmax = a + b - 0.05;
  if (d > dmax) { dx *= dmax / d; dy *= dmax / d; d = dmax; }
  const a0 = Math.atan2(dy, dx), off = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))));
  const k1 = [root[0] + a * Math.cos(a0 + off), root[1] + a * Math.sin(a0 + off)];
  const k2 = [root[0] + a * Math.cos(a0 - off), root[1] + a * Math.sin(a0 - off)];
  return { joint: pick(k1, k2), end: [root[0] + dx, root[1] + dy] };
}

/**
 * The solved skeleton of a pose: aim = arms up holding the gun, turned aimAng radians about the shoulder (up +);
 * P.hands = IK to hand targets, elbows back.
 */
export function skeleton(P, aim, aimAng = 0) {
  const hip = P.hip, L = P.lean, c = Math.cos(L), s = Math.sin(L);
  const T = (u, v) => [hip[0] + u * c + v * s, hip[1] - u * s + v * c];   // torso frame -> feet space
  const legs = {};
  for (const side of ['front', 'back']) {
    const f = P.feet[side], ankle = [f[0], f[1] + BONES.ankle];
    const r = ik([hip[0] + (side === 'front' ? 0.8 : -0.8), hip[1] - 1], ankle, BONES.thigh, BONES.shin, (k1, k2) => (k1[0] > k2[0] ? k1 : k2));
    legs[side] = { hip: [hip[0] + (side === 'front' ? 0.8 : -0.8), hip[1] - 1], knee: r.joint, ankle: r.end, tilt: P.tilt[side] };
  }
  const sh = { front: T(1.6, 21), back: T(-1.2, 21.5) };
  const arms = {};
  let gun;
  if (aim) {
    const ca = Math.cos(aimAng), sa = Math.sin(aimAng), rot = (v) => [v[0] * ca - v[1] * sa, v[0] * sa + v[1] * ca];
    const wrist = add(sh.front, rot([15.5, -3.2]));
    const fr = ik(sh.front, wrist, BONES.upper, BONES.fore, (k1, k2) => (k1[1] < k2[1] ? k1 : k2));
    const grip = add(fr.end, rot([7, 1.6]));
    const br = ik(sh.back, grip, BONES.upper, BONES.fore, (k1, k2) => (k1[1] < k2[1] ? k1 : k2));
    arms.front = { sh: sh.front, el: fr.joint, wr: fr.end };
    arms.back = { sh: sh.back, el: br.joint, wr: br.end };
    gun = { at: fr.end, ang: aimAng };
  } else {
    for (const side of ['front', 'back']) {
      const Hd = P.hands && P.hands[side];
      if (Hd) {
        const r = ik(sh[side], Hd, BONES.upper, BONES.fore, (k1, k2) => (k1[0] < k2[0] ? k1 : k2));
        arms[side] = { sh: sh[side], el: r.joint, wr: r.end };
        continue;
      }
      const A = P.arms[side];
      const el = add(sh[side], dirOf(A.sh), BONES.upper), wr = add(el, dirOf(A.sh + A.el), BONES.fore);
      arms[side] = { sh: sh[side], el, wr };
    }
    const fa = arms.front, phi = Math.atan2(fa.wr[1] - fa.el[1], fa.wr[0] - fa.el[0]);
    // hands busy (climbing, flipping): the carbine hangs across the back, muzzle up behind the shoulder
    gun = P.sling ? { at: T(-6.5, 5.5), ang: Math.PI / 2 - L + 0.55 } : { at: fa.wr, ang: Math.max(-1.1, Math.min(1.2, phi + 1.0)) };
  }
  const neck = T(1.2, 24.5);
  const hl = L * 0.45 + P.head, hc = Math.cos(hl), hs = Math.sin(hl);
  const head = [neck[0] + 0.6 * hc + 5.2 * hs, neck[1] - 0.6 * hs + 5.2 * hc];
  return { hip, T, legs, arms, gun, neck, head, headAng: hl, lean: L };
}

// ---------------------------------------------------------------------------------------------------------
// drawing of the parts
// ---------------------------------------------------------------------------------------------------------

function drawLeg(cel, leg, back) {
  const k = back ? BACK : 1;
  const pants = shade(PAL.pants, k), pad = shade(PAL.pad, k), boot = shade(PAL.boot, k), sole = shade(PAL.sole, k);
  cel.stackCapsule(leg.hip[0], leg.hip[1], leg.knee[0], leg.knee[1], 4.2, 3.3, pants, 3);
  cel.stackCapsule(leg.knee[0], leg.knee[1], leg.ankle[0], leg.ankle[1], 3.2, 2.5, pants, 2);
  // knee pad: a small plate on the front of the knee
  const kd = [leg.knee[0] - leg.hip[0], leg.knee[1] - leg.hip[1]], kl = Math.hypot(kd[0], kd[1]) || 1;
  const nx = kd[1] / kl, ny = -kd[0] / kl;                   // perpendicular, towards the front when the leg points down
  const pc = [leg.knee[0] + nx * 1.6, leg.knee[1] + ny * 1.6];
  cel.stackDisc(pc[0], pc[1], 2.2, pad, 2);
  // boot: heel, sole and toe around the ankle, tilted with the foot
  const t = leg.tilt, c = Math.cos(-t), s = Math.sin(-t);
  const R = (u, v) => [leg.ankle[0] + u * c - v * s, leg.ankle[1] + u * s + v * c];
  cel.stackPoly([R(-3.2, -2.6), R(6.6, -2.6), R(6.8, -0.6), R(4.5, 0.9), R(2.6, 2.8), R(-2.6, 3), R(-3.4, 0)], boot, 3, 1.3);
  cel.poly([R(-3.4, -2.6), R(6.8, -2.6), R(6.8, -1.6), R(-3.4, -1.6)], sole);
}

function drawArm(cel, arm, back) {
  const k = back ? BACK : 1;
  const sleeve = shade(PAL.coat, k, { lv: 1 }), cuff = shade(PAL.coatDk, k, { lv: 3 }), glove = shade(PAL.glove, k);
  cel.stackCapsule(arm.sh[0], arm.sh[1], arm.el[0], arm.el[1], 3.1, 2.7, sleeve, 2);
  cel.stackCapsule(arm.el[0], arm.el[1], arm.wr[0], arm.wr[1], 2.7, 2.3, sleeve, 2);
  const d = [arm.wr[0] - arm.el[0], arm.wr[1] - arm.el[1]], l = Math.hypot(d[0], d[1]) || 1;
  const cf = add(arm.wr, d, -1.6 / l);
  cel.capsule(cf[0], cf[1], arm.wr[0], arm.wr[1], 2.5, 2.5, cuff);
  const hand = add(arm.wr, d, 1.6 / l);
  cel.stackDisc(hand[0], hand[1], 2.3, glove, 2);
}

function drawGun(cel, g) {
  const c = Math.cos(g.ang), s = Math.sin(g.ang);
  const R = (u, v) => [g.at[0] + u * c - v * s, g.at[1] + u * s + v * c];
  const box = (u0, v0, u1, v1, m) => cel.poly([R(u0, v0), R(u1, v0), R(u1, v1), R(u0, v1)], m);
  box(-8.5, 1.2, -3.5, 3.4, PAL.gunDk);              // stock
  box(-4, 0.4, 9.5, 4.2, PAL.gun);                   // receiver
  box(-2.5, 1.2, 8, 3.6, shade(PAL.gun, 1.15, { lv: 2 }));
  box(9.5, 1.5, 14, 3.1, PAL.gunDk);                 // barrel
  box(12.5, 1.2, 14.2, 3.4, PAL.gun);                // muzzle brake
  cel.poly([R(-1.2, 0.6), R(1.6, 0.6), R(0.8, -4.2), R(-1.6, -4)], PAL.gunDk);   // grip
  cel.poly([R(3.4, 0.6), R(6, 0.6), R(6.6, -4.6), R(4.2, -4.8)], PAL.gunDk);     // magazine
  box(-3.5, 3.6, 8.5, 4.2, PAL.gunHi);               // top rail highlight
  box(5.2, 4.2, 7.4, 5.6, PAL.sight);                // glowing sight
}
/** muzzle point of a gun pose */
export const muzzleOf = (g) => [g.at[0] + 14.6 * Math.cos(g.ang) - 2.3 * Math.sin(g.ang), g.at[1] + 14.6 * Math.sin(g.ang) + 2.3 * Math.cos(g.ang)];

function drawBody(cel, K, P = {}) {
  const { T, hip } = K;
  // hips / seat
  cel.stackCapsule(hip[0] - 1.2, hip[1] - 1, hip[0] + 1.4, hip[1] + 1.5, 5.6, 5.6, PAL.pants, 2);
  // torso (the shirt shows in the opening of the coat)
  cel.stackPoly([T(-5.6, -1), T(5.2, -1), T(5.8, 8), T(6.4, 16), T(5, 22.8), T(-4.6, 23.2), T(-6.4, 16), T(-6, 6)], PAL.shirt, 2, 2);
  // neck and head
  const n = K.neck, h = K.head, a = K.headAng, c = Math.cos(a), s = Math.sin(a);
  cel.capsule(n[0] - 0.4, n[1] - 1.5, n[0] + 0.3, n[1] + 1.8, 2.3, 2.3, PAL.skinDk);
  const H = (u, v) => [h[0] + u * c + v * s, h[1] - u * s + v * c];
  cel.stackDisc(h[0], h[1], 5.3, PAL.skin, 3, 0.1, 0.5 * c, -0.5 * s);
  cel.poly([H(-1.5, -4.6), H(3.2, -4.6), H(4.9, -2.6), H(5.3, 0.4), H(3, 0.4)], shade(PAL.skin, 1.12, { lv: 3 }));   // jaw and chin
  cel.dot(...H(5.6, 0.8), PAL.skin);                                                             // nose
  // hair: over the top and the back of the skull, a swept tuft behind and two spikes on top
  cel.recolor((x, y) => { const u = (x - h[0]) * c - (y - h[1]) * s, v = (x - h[0]) * s + (y - h[1]) * c; return (u * u + v * v <= 30) && (v > 1.4 + 0.25 * u || u < -1.8); }, PAL.hair);
  const hx = (P.hair && P.hair[0]) || 0, hy = (P.hair && P.hair[1]) || 0;     // the swept tuft swings (puppet.js)
  cel.poly([H(-3.5, 4.2), H(-9 + hx, 6.2 + hy), H(-7.6 + hx * 0.6, 3.6 + hy * 0.6), H(-9.2 + hx, 2.2 + hy), H(-5, 1)], PAL.hair);
  cel.poly([H(-2.4, 4.6), H(-0.2, 7.6), H(1.4, 5)], PAL.hairHi);
  cel.poly([H(0.8, 5.2), H(3.6, 7), H(4.3, 3.8)], PAL.hairHi);
  cel.dot(...H(-0.8, 0.2), PAL.skinDk); cel.dot(...H(-0.8, -0.8), PAL.skinDk);                   // ear
  // visor: a glowing band across the eyes, from the ear to just past the face
  cel.poly([H(-0.2, 0.2), H(6.4, 0.6), H(6.4, 2.6), H(-0.2, 2.4)], PAL.visor);
}

function drawCoat(cel, K, P) {
  const { T, hip } = K, cf = P.coat;
  const hemY = (dy) => Math.max(1.5, hip[1] - 17.5 + dy);
  const hemFront = [hip[0] + 4.6 + 0.5 * cf.sway, hemY(cf.lift * 0.35)];
  const hemMid = [hip[0] - 2.2 - cf.flare * 5 + 0.3 * cf.sway, hemY(cf.lift * 0.75 - 1)];
  const hemBack = [hip[0] - 8.2 - cf.flare * 11, hemY(cf.lift + cf.flare * 2.5)];
  const outline = [T(3.8, 24.6), T(6.9, 17), T(6.3, 6), T(5.6, 0), hemFront, hemMid, hemBack, T(-6.8, 5), T(-7.2, 12),
    T(-7.1, 20.5), T(-4.6, 25.4), T(1.8, 26.4)];
  cel.stackPoly(outline, PAL.coat, 2, 1.8);
  // lining: shows inside the tail when it flies
  if (cf.flare > 0.28) {
    const li = [hemBack, hemMid, [hip[0] - 5 - cf.flare * 6, hemY(cf.lift + 3 + cf.flare * 3)]];
    cel.poly(li, PAL.lining);
  }
  // belt, back seam, front edge highlight, strap of the pack
  const lc = Math.cos(K.lean), ls = Math.sin(K.lean), hx0 = hip[0], hy0 = hip[1];
  cel.recolor((x, y) => { const dx = x - hx0, dy = y - hy0, u = dx * lc - dy * ls, v = dx * ls + dy * lc; return v > 6.2 && v < 7.8 && u > -7.5; }, PAL.coatDk);   // belt
  const bs = T(-3.4, 5);
  cel.line(bs[0], bs[1], hemMid[0] - 0.5, hemMid[1] + 2, PAL.coatDk);
  cel.line(...T(6.1, 15), ...T(5.4, 1), PAL.coatHi);
  cel.line(...T(5.2, 20.5), ...T(-1.5, 8.5), PAL.wire);
  // raised collar and the scarf (its tail flies with the coat)
  cel.stackPoly([T(4.2, 24), T(2.6, 27.6), T(-3.8, 27.2), T(-5.4, 23.6), T(0, 22.8)], PAL.collar, 2, 1.2);
  cel.capsule(...T(-3.4, 24.6), ...T(3.8, 24.2), 1.9, 1.9, PAL.scarf);
  const sf = P.scarf === undefined ? cf.flare : P.scarf;
  const tail = T(-9.5 - sf * 6, 20 + sf * 4 - (1 - sf) * 6);
  cel.poly([T(-3.6, 25.6), T(-4.6, 22.6), [tail[0] + 1, tail[1] - 1.5], [tail[0] - 0.8, tail[1] + 0.6]], PAL.scarfDk);
}
/** feet space -> torso frame */
function untorso(K, x, y) {
  const L = K.lean, c = Math.cos(L), s = Math.sin(L), dx = x - K.hip[0], dy = y - K.hip[1];
  return [dx * c - dy * s, dx * s + dy * c];
}

function drawPack(cel, K) {
  // (K.antenna: how far the antenna bends back, -1 .. 1)
  const T = K.T;
  cel.stackPoly([T(-6.6, 8), T(-12, 8.6), T(-13.2, 19.6), T(-11.4, 23), T(-6.6, 22.6)], PAL.pack, 2, 1.5);
  cel.poly([T(-13.2, 19.4), T(-11.4, 23), T(-6.6, 22.6), T(-6.6, 19.2)], PAL.packDk);
  cel.line(...T(-12.4, 12.5), ...T(-7, 12.5), PAL.packDk);
  cel.disc(...T(-10.6, 15.5), 1.0, PAL.led);
  const ab = K.antenna || 0, a0 = T(-10.6, 23), a1 = T(-12.6 - ab * 4, 31.5 - Math.abs(ab) * 1.2);
  cel.line(a0[0], a0[1], a1[0], a1[1], PAL.wire);
  cel.dot(a1[0], a1[1], PAL.tip);
}

/** Draw one part (PARTS) of a solved skeleton into a cel; aimK = the aiming skeleton for the arms and the gun. */
export function drawPart(cel, part, K, P, aimK) {
  const A = aimK || K;
  if (part === 'backArm') drawArm(cel, A.arms.back, true);
  else if (part === 'backLeg') drawLeg(cel, K.legs.back, true);
  else if (part === 'pack') drawPack(cel, K);
  else if (part === 'body') drawBody(cel, K, P);
  else if (part === 'frontLeg') drawLeg(cel, K.legs.front, false);
  else if (part === 'coat') drawCoat(cel, K, P);
  else if (part === 'gun') drawGun(cel, A.gun);
  else if (part === 'frontArm') drawArm(cel, A.arms.front, false);
}

/**
 * All the cels of one pose: { part: Cel } (+ the aiming versions as part + 'Aim', unless aim === false), and the
 * muzzle points. A pose with P.spin is drawn turned about P.pivot.
 */
export function drawPose(P, aim = true) {
  const K = skeleton(P, false), KA = skeleton(P, true);
  const mk = () => new Cel(80, 82, 40, 74, SCALE).spin(P.spin || 0, ...(P.pivot || [0, 0]));
  const cels = {};
  const c = (name, fn) => { if (!aim && name.endsWith('Aim')) return; const cel = mk(); fn(cel); cel.rot = null; cel.edges(); cel.outline(0.55); cels[name] = cel; };
  // feet space of the drawing (design px, spun) -> world px
  const turn = (p) => { let [x, y] = p; if (P.spin) { const [px, py] = P.pivot || [0, 0], a = P.spin, dx = x - px, dy = y - py; x = px + dx * Math.cos(a) - dy * Math.sin(a); y = py + dx * Math.sin(a) + dy * Math.cos(a); } return [x * SCALE, y * SCALE]; };
  c('backArm', (cel) => drawArm(cel, K.arms.back, true));
  c('backArmAim', (cel) => drawArm(cel, KA.arms.back, true));
  c('backLeg', (cel) => drawLeg(cel, K.legs.back, true));
  c('pack', (cel) => drawPack(cel, K));
  c('body', (cel) => drawBody(cel, K, P));
  c('frontLeg', (cel) => drawLeg(cel, K.legs.front, false));
  c('coat', (cel) => drawCoat(cel, K, P));
  c('gun', (cel) => drawGun(cel, K.gun));
  c('gunAim', (cel) => drawGun(cel, KA.gun));
  c('frontArm', (cel) => drawArm(cel, K.arms.front, false));
  c('frontArmAim', (cel) => drawArm(cel, KA.arms.front, false));
  return { cels, muzzle: turn(muzzleOf(K.gun)), muzzleAim: aim ? turn(muzzleOf(KA.gun)) : turn(muzzleOf(K.gun)), head: turn(K.head), shoulderAim: turn(KA.arms.front.sh) };
}

// ---------------------------------------------------------------------------------------------------------
// the sheet
// ---------------------------------------------------------------------------------------------------------

/**
 * Draw every pose and pack the cels into one relief SpriteData.
 * @returns {{sd: Object, frame: (part:string, clip:string, i:number, aim?:boolean) => number,
 *            muzzle: (clip:string, i:number, aim:boolean) => number[], clips: Object, parts: string[], dz: Object}}
 */
export function makePlayerSheet() {
  const list = [];         // { key, cel, box }
  const meta = {};
  for (const clip in CLIPS) {
    for (let i = 0; i < CLIPS[clip].n; i++) {
      const d = drawPose(poseOf(clip, i), CLIPS[clip].aim !== false);
      meta[clip + i] = { muzzle: d.muzzle, muzzleAim: d.muzzleAim, head: d.head, shoulder: d.shoulderAim };
      for (const name in d.cels) {
        const cel = d.cels[name], box = cel.bbox() || { x: 0, y: 0, w: 1, h: 1 };
        list.push({ key: `${name}:${clip}${i}`, cel, box });
      }
    }
  }
  // shelf packing, tallest first, 1 texel of air around each cel
  const W = 1024;
  const order = list.slice().sort((a, b) => b.box.h - a.box.h);
  let x = 0, y = 0, rowH = 0;
  for (const it of order) {
    if (x + it.box.w + 1 > W) { x = 0; y += rowH + 1; rowH = 0; }
    it.at = [x, y]; x += it.box.w + 1; rowH = Math.max(rowH, it.box.h);
  }
  const H = y + rowH;
  const sd = createSpriteData(W, H);
  const lv = new Float32Array(W * H);
  const frames = [], index = {};
  for (const it of list) {
    const { cel, box, at } = it;
    for (let yy = 0; yy < box.h; yy++) for (let xx = 0; xx < box.w; xx++) {
      const si = (box.y + yy) * cel.w + box.x + xx;
      if (!cel.c[si * 4 + 3]) continue;
      const di = (at[1] + yy) * W + at[0] + xx;
      for (let k = 0; k < 3; k++) { sd.albedo[di * 4 + k] = cel.c[si * 4 + k]; sd.emissive[di * 4 + k] = cel.e[si * 3 + k]; }
      sd.albedo[di * 4 + 3] = 255;
      sd.normal[di * 4 + 2] = cel.g[si];
      lv[di] = cel.lv[si];
    }
    index[it.key] = frames.length;
    frames.push({ x: at[0], y: at[1], w: box.w, h: box.h, ax: cel.ox - box.x, ay: box.y + box.h - cel.oy });
  }
  sd.frames = frames;
  levelNormals(sd, lv, { cliff: 1 });
  setRelief(sd, lv, RELIEF_SCALE);
  sd.meta = { kind: 'player' };
  return {
    sd, clips: CLIPS, parts: PARTS, dz: PART_DZ,
    /** world px per design px (the character stands 58 px), the shoulder -> muzzle vector of the aiming pose */
    scale: SCALE, shToMuzzle: SH_TO_MUZZLE,
    /** frame index of a part in frame i of a clip (aim: the aiming version where there is one) */
    frame(part, clip, i, aim) {
      const k = index[`${part}${aim && AIM_PARTS.includes(part) ? 'Aim' : ''}:${clip}${i}`];
      return k === undefined ? index[`${part}:${clip}${i}`] : k;
    },
    /** muzzle point (feet space, facing right) */
    muzzle(clip, i, aim) { const m = meta[clip + i]; return aim ? m.muzzleAim : m.muzzle; },
    head(clip, i) { return meta[clip + i].head; },
    /** the aiming shoulder (feet space, facing right, world px) */
    shoulder(clip, i) { return meta[clip + i].shoulder; },
  };
}
