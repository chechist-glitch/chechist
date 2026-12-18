// AZAHAR art - player: the VOLUME. The character as a small 3D model of rounded pieces hung on the live skeleton
// (character.js skeleton, puppet.js springs), CUT INTO THIN SLICES in depth - sprite stacking, the way the city is
// built of lonchas: every slice is one flat card at its own depth, holding the cross-section of every piece at that
// depth, so a limb is round towards the front AND the back, a pad bulges, the coat is a shell around the body, and
// the stack shows its volume when the camera orbits, tilts and zooms. Pure maths and pixels; puppet.js turns the
// slices into sprites.
//
// THE DESIGN (original): a courier in a long IVORY coat (it takes the colour of every neon on the street, and nothing
// on the street is that pale), orange accents (scarf, lining, soles, the courier pod on the back), a dark helmet with
// an orange CREST and the cyan visor, armour on the shoulders and knees, a belt with pouches and a glowing charm, and
// on the pod the white AZAHAR blossom that glows - the piece to remember.
//
// Units: DESIGN px (the 74 px figure of poses.js; drawn at SCALE), feet origin, x forward (facing right), y up,
// z = depth, + towards the camera. A piece: { t: 'cap' | 'ball' | 'poly', ..., zc: depth of its middle, rz: its half
// depth (for 'cap' and 'ball', the depth radius at the axis: round = the 2D radius), m: material }.

import { mat } from './raster.js';

/** depth of the volume (design px) and its slices: NZ slices of DZ from Z0 (back) towards the camera */
export const VOLUME = { NZ: 22, Z0: -11, DZ: 1 };

/** materials: index = id (0 = empty) */
export const MATS = [null,
  mat('#d9d2c2', { g: 80 }),                              // 1 coat: ivory
  mat('#ff6a1f', { g: 60 }),                              // 2 lining, cuffs: orange
  mat('#2c2e3a', { g: 40 }),                              // 3 trousers
  mat('#1c1d24', { g: 170 }),                             // 4 boots
  mat('#e8551a', { g: 50 }),                              // 5 soles
  mat('#3a3f52', { g: 150 }),                             // 6 armour plates (shoulders, knees)
  mat('#22232b', { g: 110 }),                             // 7 gloves
  mat('#c68d69', { g: 40 }),                              // 8 skin
  mat('#262832', { g: 170 }),                             // 9 helmet
  mat('#a8f6ff', { g: 240, e: '#3fe6ff', ol: false }),    // 10 visor
  mat('#e2531c', { g: 30 }),                              // 11 scarf
  mat('#3b2f28', { g: 90 }),                              // 12 belt
  mat('#54433a', { g: 70 }),                              // 13 pouches
  mat('#f07020', { g: 120 }),                             // 14 the courier pod
  mat('#2a2c36', { g: 120 }),                             // 15 straps, frame
  mat('#fff6e0', { g: 160, e: '#ffd9a0', ol: false }),    // 16 the azahar blossom (glows)
  mat('#ff9ff0', { g: 220, e: '#ff4fd8', ol: false }),    // 17 LED
  mat('#18181c', { g: 60 }),                              // 18 wire
  mat('#ffe08a', { g: 120, e: '#ffb43c', ol: false }),    // 19 antenna tip
  mat('#3c4049', { g: 180 }),                             // 20 gun
  mat('#25272e', { g: 150 }),                             // 21 gun, dark
  mat('#5a606c', { g: 200 }),                             // 22 gun, rail
  mat('#ff8090', { g: 220, e: '#ff3352', ol: false }),    // 23 sight
  mat('#7fe8ff', { g: 200, e: '#36d6ff', ol: false }),    // 24 the charm
  mat('#5e2b3d', { g: 30 }),                              // 25 shirt
  mat('#ff7a26', { g: 90 }),                              // 26 crest
];

const add = (p, d, k = 1) => [p[0] + d[0] * k, p[1] + d[1] * k];

/**
 * The pieces of a pose. K: the skeleton (character.js skeleton), A: the skeleton of the arms and the gun (the aiming
 * one, or K), P: the drawn pose (coat, scarf, hair, antenna, charm). @returns {Object[]} pieces, far to near order
 * inside a slice (a later piece paints over an earlier one where both are)
 */
export function piecesOf(K, A, P) {
  const out = [], T = K.T, hip = K.hip, cf = P.coat || { flare: 0.1, lift: 0, sway: 0 };
  const cap = (a, b, ra, rb, zc, m, kz = 1) => out.push({ t: 'cap', a, b, ra, rb, zc, kz, m });
  const ball = (c, r, zc, m, kz = 1) => out.push({ t: 'ball', c, r, zc, kz, m });
  const poly = (pts, zc, rz, m) => out.push({ t: 'poly', pts, zc, rz, m });
  // ---- the far arm (behind everything)
  arm(A.arms.back, -7.6);
  // ---- the far leg
  leg(K.legs.back, -3.8);
  // ---- the courier pod on the back: a rounded orange pod in its frame, the blossom on its near face
  const pod = [T(-6.4, 7.5), T(-12.4, 8.4), T(-13.8, 15.5), T(-12.6, 22.4), T(-6.4, 23)];
  poly(pod, 0, 6.6, 14);
  cap(T(-6.6, 8.6), T(-12.6, 9.2), 1, 1, 0, 15, 6.8);              // the frame: bands round the pod
  cap(T(-6.6, 21.8), T(-12.2, 21.8), 1, 1, 0, 15, 6.8);
  const bc = T(-10, 15.2);
  for (let k = 0; k < 5; k++) { const a = k * 1.2566 + 0.3; ball([bc[0] + Math.cos(a) * 2.1, bc[1] + Math.sin(a) * 2.1], 1.5, 6.6, 16, 0.6); }
  ball(bc, 1, 7, 19, 0.6);                                         // the blossom's heart
  cap(T(-12.8, 11), T(-12.8, 13), 0.7, 0.7, 6.3, 17, 0.5);         // LED
  const ab = K.antenna || 0, a0 = T(-11, 22.6), a1 = T(-12.4 - ab * 4, 31.5 - Math.abs(ab) * 1.2);
  cap(a0, a1, 0.55, 0.45, -2.5, 18);
  ball(a1, 0.9, -2.5, 19);
  // ---- hips and torso (mostly inside the coat)
  cap([hip[0] - 1.2, hip[1] - 1], [hip[0] + 1.4, hip[1] + 1.5], 5.8, 5.8, 0, 3, 1.15);
  cap(T(0, 2), T(0.4, 20), 6.2, 6.8, 0, 25, 1.1);
  // ---- the coat: a shell round the body that flares towards the hem
  const hemY = (dy) => Math.max(1.5, hip[1] - 17.5 + dy);
  const hemFront = [hip[0] + 4.6 + 0.5 * cf.sway, hemY(cf.lift * 0.35)];
  const hemMid = [hip[0] - 2.2 - cf.flare * 5 + 0.3 * cf.sway, hemY(cf.lift * 0.75 - 1)];
  const hemBack = [hip[0] - 8.2 - cf.flare * 11, hemY(cf.lift + cf.flare * 2.5)];
  const coat = [T(3.8, 24.6), T(6.9, 17), T(6.3, 6), T(5.6, 0), hemFront, hemMid, hemBack, T(-6.8, 5), T(-7.2, 12),
    T(-7.1, 20.5), T(-4.6, 25.4), T(1.8, 26.4)];
  poly(coat, 0, (x, y) => 8.2 + Math.max(0, Math.min(1.6, (hip[1] - y) * 0.09)), 1);
  if (cf.flare > 0.25) poly([hemBack, hemMid, [hip[0] - 5 - cf.flare * 6, hemY(cf.lift + 3 + cf.flare * 3)]], 0, 9.6, 2);   // the lining
  // the belt over the coat, pouches on both hips, a charm hanging from it
  poly([T(-7.4, 6), T(6.6, 6), T(6.6, 8), T(-7.4, 8)], 0, 9.4, 12);
  poly([T(1.2, 2.8), T(5.2, 2.8), T(5.4, 6.6), T(1.2, 6.6)], 8.6, 1.6, 13);
  poly([T(-6, 3), T(-2.4, 3), T(-2.4, 6.6), T(-6, 6.6)], -8.6, 1.6, 13);
  const ch0 = T(3.6, 6), sway = (P.charm || 0) + cf.sway * 0.4, ch1 = [ch0[0] + Math.sin(sway) * 4, ch0[1] - Math.cos(sway) * 4];
  cap(ch0, ch1, 0.4, 0.4, 9.6, 18, 0.6);
  ball(ch1, 1.2, 9.6, 24, 0.7);
  // a cable from the pod to the belt
  cap(T(-6.6, 10), T(4.6, 7.2), 0.5, 0.5, 6.8, 18, 0.7);
  // ---- collar, scarf (a wrap round the neck and a tail that flies)
  poly([T(4.2, 24), T(2.6, 27.8), T(-3.8, 27.4), T(-5.6, 23.6), T(0, 22.6)], 0, 7.4, 1);
  cap(T(-3.6, 24.8), T(4, 24.4), 2.1, 2.1, 0, 11, 3.4);
  const sf = P.scarf === undefined ? cf.flare : P.scarf, tail = T(-9.5 - sf * 6, 20 + sf * 4 - (1 - sf) * 6);
  poly([T(-3.6, 25.8), T(-4.8, 22.4), [tail[0] + 1, tail[1] - 1.5], [tail[0] - 0.8, tail[1] + 0.6]], -2, 1.8, 11);
  // ---- head: neck, a round head, the helmet over the top and the back with its crest, the visor across the eyes
  const n = K.neck, h = K.head, ha = K.headAng, hc = Math.cos(ha), hs = Math.sin(ha);
  const H = (u, v) => [h[0] + u * hc + v * hs, h[1] - u * hs + v * hc];
  cap([n[0] - 0.4, n[1] - 1.5], [n[0] + 0.3, n[1] + 1.8], 2.4, 2.4, 0, 8);
  ball(h, 5.3, 0, 8, 0.95);
  poly([H(-1.5, -4.6), H(3.2, -4.6), H(4.9, -2.6), H(5.4, 0.4), H(3, 0.4)], 0, 4.2, 8);       // jaw and chin
  const hx = (P.hair && P.hair[0]) || 0, hy = (P.hair && P.hair[1]) || 0;
  poly([H(-6, -1.4), H(-6.4, 3), H(-4.2, 6.4), H(0, 7.4), H(4.4, 5.8), H(6.4, 2.6), H(5.6, 1.4), H(-0.6, 1.6), H(-2.4, -3.2), H(-5.2, -3.6)], 0,
    (x, y) => 5.9, 9);
  poly([H(-4.6, 6.6), H(0.4, 8.6 + hy * 0.3), H(4.2, 6.6), H(0.6, 7)], 0, 1.3, 26);                          // the crest
  poly([H(-7.8 + hx, 2.4 + hy), H(-5.6, 5.2), H(-5.8, 1.2)], 0, 1.6, 26);                                     // its tail fin swings
  poly([H(-0.2, 0.4), H(6.6, 0.8), H(6.6, 2.8), H(-0.2, 2.6)], 0, 5.4, 10);                                    // visor
  // ---- the near leg, the near arm and the gun (in front of the body)
  leg(K.legs.front, 3.8);
  gun(A.gun, 7.6);
  arm(A.arms.front, 7.6);
  return out;

  function leg(L, zc) {
    cap(L.hip, L.knee, 4.3, 3.4, zc, 3);
    cap(L.knee, L.ankle, 3.3, 2.6, zc, 3);
    const kd = [L.knee[0] - L.hip[0], L.knee[1] - L.hip[1]], kl = Math.hypot(kd[0], kd[1]) || 1;
    ball([L.knee[0] + kd[1] / kl * 1.7, L.knee[1] - kd[0] / kl * 1.7], 2.5, zc, 6, 1.1);        // knee armour
    const t = L.tilt, c = Math.cos(-t), s = Math.sin(-t);
    const R = (u, v) => [L.ankle[0] + u * c - v * s, L.ankle[1] + u * s + v * c];
    cap(R(-1.6, -0.2), R(4.4, -0.8), 3, 2.5, zc, 4, 1.05);                                         // the boot
    cap(R(-2.6, -2.2), R(6.2, -2.2), 1, 1, zc, 5, 2.7);                                            // its sole
  }
  function arm(a, zc) {
    cap(a.sh, a.el, 3.1, 2.7, zc, 1);
    cap(a.el, a.wr, 2.7, 2.3, zc, 1);
    const d = [a.wr[0] - a.el[0], a.wr[1] - a.el[1]], l = Math.hypot(d[0], d[1]) || 1;
    cap(add(a.wr, d, -2 / l), add(a.wr, d, -0.4 / l), 2.6, 2.6, zc, 2);                            // cuff
    ball(add(a.wr, d, 1.6 / l), 2.5, zc, 7);                                                       // glove
    ball([a.sh[0] - 0.2, a.sh[1] + 1.2], 3.9, zc * 0.96, 6, 1.05);                                 // shoulder armour
  }
  function gun(g, zc) {
    const c = Math.cos(g.ang), s = Math.sin(g.ang);
    const R = (u, v) => [g.at[0] + u * c - v * s, g.at[1] + u * s + v * c];
    const box = (u0, v0, u1, v1, m, rz = 1.7) => poly([R(u0, v0), R(u1, v0), R(u1, v1), R(u0, v1)], zc, rz, m);
    box(-8.5, 1.2, -3.5, 3.4, 21, 1.4);
    box(-4, 0.4, 9.5, 4.2, 20);
    box(9.5, 1.5, 14, 3.1, 21, 1.1);
    box(12.5, 1.2, 14.2, 3.4, 20, 1.3);
    poly([R(-1.2, 0.6), R(1.6, 0.6), R(0.8, -4.2), R(-1.6, -4)], zc, 1.2, 21);
    poly([R(3.4, 0.6), R(6, 0.6), R(6.6, -4.6), R(4.2, -4.8)], zc, 1.3, 21);
    box(-3.5, 3.6, 8.5, 4.4, 22, 1.2);
    box(5.2, 4.4, 7.4, 5.8, 23, 0.9);
  }
}

/** a point inside a polygon (even-odd) */
function inside(pts, x, y) {
  let c = false;
  for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
    const [xa, ya] = pts[a], [xb, yb] = pts[b];
    if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) c = !c;
  }
  return c;
}

/**
 * Cut the pieces into the slices: for every texel of every piece's box, the depth span the piece fills there
 * (round pieces: rz x sqrt(1 - d^2 / r^2); polygons: rz, thinning to 60 % over their last 1.5 px), and the slices
 * inside that span take the piece's material.
 * @param {Object[]} pieces  piecesOf
 * @param {{ox:number, oy:number, w:number, h:number, s:number}} grid  texel of the feet, size, texels per design px
 * @param {(k:number, i:number, m:number) => void} put  paint texel i of slice k with material m
 * @param {{a:number, px:number, py:number}} [spin]  turn every piece by a about (px, py) first (a flip, a roll)
 */
export function sliceInto(pieces, grid, put, spin) {
  const { NZ, Z0, DZ } = VOLUME, { ox, oy, w, h, s } = grid;
  const c = spin && spin.a ? Math.cos(spin.a) : 1, sn = spin && spin.a ? Math.sin(spin.a) : 0;
  const rot = spin && spin.a ? (p) => { const dx = p[0] - spin.px, dy = p[1] - spin.py; return [spin.px + dx * c - dy * sn, spin.py + dx * sn + dy * c]; } : (p) => p;
  const span = (i, zc, hz, m) => {
    let k0 = Math.ceil((zc - hz - Z0) / DZ - 0.5), k1 = Math.floor((zc + hz - Z0) / DZ - 0.5);
    if (k0 < 0) k0 = 0; if (k1 > NZ - 1) k1 = NZ - 1;
    for (let k = k0; k <= k1; k++) put(k, i, m);
  };
  const box = (x0, y0, x1, y1, fn) => {
    const tx0 = Math.max(0, Math.floor(ox + x0 * s)), tx1 = Math.min(w - 1, Math.ceil(ox + x1 * s));
    const ty0 = Math.max(0, Math.floor(oy - y1 * s)), ty1 = Math.min(h - 1, Math.ceil(oy - y0 * s));
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) fn(ty * w + tx, (tx + 0.5 - ox) / s, (oy - ty - 0.5) / s);
  };
  for (const q of pieces) {
    if (q.t === 'cap') {
      const a = rot(q.a), b = rot(q.b), r = Math.max(q.ra, q.rb), dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1e-9;
      box(Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, (i, x, y) => {
        let t = ((x - a[0]) * dx + (y - a[1]) * dy) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = a[0] + dx * t - x, py = a[1] + dy * t - y, rr = q.ra + (q.rb - q.ra) * t, d2 = px * px + py * py;
        if (d2 > rr * rr) return;
        span(i, q.zc, rr * q.kz * Math.sqrt(1 - d2 / (rr * rr)), q.m);
      });
    } else if (q.t === 'ball') {
      const cc = rot(q.c), r = q.r;
      box(cc[0] - r, cc[1] - r, cc[0] + r, cc[1] + r, (i, x, y) => {
        const d2 = (x - cc[0]) ** 2 + (y - cc[1]) ** 2;
        if (d2 > r * r) return;
        span(i, q.zc, r * q.kz * Math.sqrt(1 - d2 / (r * r)), q.m);
      });
    } else {
      const pts = q.pts.map(rot);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      const fn = typeof q.rz === 'function' ? q.rz : null;
      box(x0, y0, x1, y1, (i, x, y) => {
        if (!inside(pts, x, y)) return;
        // round the polygon's edge in depth: the half depth thins near its outline (distance to the nearest edge)
        let e = Infinity;
        for (let a2 = 0, b2 = pts.length - 1; a2 < pts.length; b2 = a2++) {
          const [xa, ya] = pts[b2], [xb, yb] = pts[a2], ex = xb - xa, ey = yb - ya, l2 = ex * ex + ey * ey || 1e-9;
          let t = ((x - xa) * ex + (y - ya) * ey) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const d = Math.hypot(xa + ex * t - x, ya + ey * t - y);
          if (d < e) e = d;
        }
        const rz = fn ? fn(x, y) : q.rz, k = e < 1.5 ? 0.6 + 0.4 * Math.sqrt(e / 1.5) : 1;
        span(i, q.zc, rz * k, q.m);
      });
    }
  }
}
