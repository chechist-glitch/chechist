// AZAHAR art - player: the VOLUME. The character as a small 3D model of rounded pieces hung on the live skeleton
// (character.js skeleton, puppet.js springs), CUT INTO THIN SLICES in depth - sprite stacking, the way the city is
// built of lonchas: every slice is one flat card at its own depth, holding the cross-section of every piece at that
// depth, so a limb is round towards the front AND the back, a pad bulges, the coat is a shell around the body, and
// the stack shows its volume when the camera orbits, tilts and zooms. Pure maths and pixels; puppet.js turns the
// slices into sprites.
//
// THE DESIGN (original): a TIME TRAVELLER under a long see-through PLASTIC raincoat (dithered: the clothes show
// through it; glossy: it catches every neon and twinkles), a brown waistcoat and cream shirt, a short top hat with a
// brass band, amber goggles that glow, a travel device on the chest (a glowing dial in a brass ring), a bracelet on
// the wrist, a gauge on the hip, and on the back a brass rig: a copper coil, two glass tubes of green light and a
// tall antenna. ELECTRICITY: arcs between the antenna and the coil (and to the wrist when it fires), sparks, cables
// that glow with pulses running along them. The silhouette to remember: the hat, the antenna and the long coat.
//
// Units: DESIGN px (the 74 px figure of poses.js; drawn at SCALE), feet origin, x forward (facing right), y up,
// z = depth, + towards the camera. A piece: { t: 'cap' | 'ball' | 'poly', ..., zc: depth of its middle, rz: its half
// depth (for 'cap' and 'ball', the depth radius at the axis: round = the 2D radius), m: material }.

import { mat } from './raster.js';

/** depth of the volume (design px) and its slices: NZ slices of DZ from Z0 (back) towards the camera */
export const VOLUME = { NZ: 22, Z0: -11, DZ: 1 };

/** materials: index = id (0 = empty); dither: 1 = see-through (every other texel), 2 = a smear (one in three) */
export const MATS = [null,
  { ...mat('#a9c9df', { g: 255 }), dither: 1 },          // 1 the plastic raincoat
  mat('#5a3b2a', { g: 60 }),                              // 2 waistcoat
  mat('#e9dfc8', { g: 40 }),                              // 3 shirt
  mat('#2a2733', { g: 40 }),                              // 4 trousers
  mat('#1b1a1f', { g: 170 }),                             // 5 boots
  mat('#c8963c', { g: 210 }),                             // 6 brass
  mat('#b8632e', { g: 190 }),                             // 7 copper
  mat('#7dff9a', { g: 230, e: '#39ff7a', ol: false }),    // 8 glass tubes (green light)
  mat('#9fe8ff', { g: 240, e: '#3cc8ff', ol: false }),    // 9 the travel device's core
  mat('#f2e6c2', { g: 120 }),                             // 10 dial faces
  mat('#c68d69', { g: 40 }),                              // 11 skin
  mat('#1d1c22', { g: 150 }),                             // 12 the hat
  mat('#ffd27a', { g: 240, e: '#ffb43c', ol: false }),    // 13 goggle lenses (amber glow)
  mat('#2b2420', { g: 110 }),                             // 14 leather gloves
  mat('#3c4049', { g: 180 }),                             // 15 gun
  mat('#25272e', { g: 150 }),                             // 16 gun, dark
  mat('#5a606c', { g: 200 }),                             // 17 gun, rail
  mat('#ff8090', { g: 220, e: '#ff3352', ol: false }),    // 18 sight
  mat('#eef8ff', { g: 255, e: '#a8dcff', ol: false }),    // 19 electric arc
  mat('#7fe8ff', { g: 220, e: '#36d6ff', ol: false }),    // 20 cable, glowing
  mat('#e8fbff', { g: 255, e: '#bff2ff', ol: false }),    // 21 a pulse running along a cable
  mat('#18181c', { g: 60 }),                              // 22 dark wire, straps
  mat('#3a2820', { g: 60 }),                              // 23 hair
  { ...mat('#bfe4ff', { g: 200, e: '#4a7aa0', ol: false }), dither: 2 },   // 24 smear (a fast move's trail)
];

const add = (p, d, k = 1) => [p[0] + d[0] * k, p[1] + d[1] * k];

/**
 * The pieces of a pose. K: the skeleton (character.js skeleton), A: the skeleton of the arms and the gun (the aiming
 * one, or K), P: the drawn pose (coat, hair, antenna; hem: the plastic hem's verlet chains { front, mid, back } as
 * points, top to bottom; cables: the cables' verlet chains; arcs: electric arcs as polylines; pulse: 0..1 along the
 * cables; needle: the gauge's needle). @returns {Object[]} pieces, far to near order inside a slice
 */
export function piecesOf(K, A, P) {
  const out = [], T = K.T, hip = K.hip, cf = P.coat || { flare: 0.1, lift: 0, sway: 0 };
  const cap = (a, b, ra, rb, zc, m, kz = 1) => out.push({ t: 'cap', a, b, ra, rb, zc, kz, m });
  const ball = (c, r, zc, m, kz = 1) => out.push({ t: 'ball', c, r, zc, kz, m });
  const poly = (pts, zc, rz, m) => out.push({ t: 'poly', pts, zc, rz, m });
  const chain = (pts, r, zc, m, pulse) => {
    for (let k = 0; k + 1 < pts.length; k++) {
      const hot = pulse !== undefined && Math.floor(pulse * (pts.length - 1)) === k;
      cap(pts[k], pts[k + 1], r, r, zc, hot ? 21 : m, 0.8);
    }
  };
  // ---- the far arm, in its plastic sleeve
  arm(A.arms.back, -7.6);
  // ---- the far leg
  leg(K.legs.back, -3.8);
  // ---- the rig on the back: a brass frame, a copper coil, two tubes of green light, the antenna
  cap(T(-6.6, 7.5), T(-6.6, 23), 1.3, 1.3, 0, 6, 5.6);                         // the frame's spine
  cap(T(-7, 8.4), T(-11.6, 8.8), 1.1, 1.1, 0, 6, 6);
  cap(T(-7, 22.4), T(-11.6, 22.4), 1.1, 1.1, 0, 6, 6);
  for (let k = 0; k < 6; k++) cap(T(-12.6, 10 + k * 2), T(-9, 10 + k * 2), 1, 1, 0, k % 2 ? 22 : 7, 4.8);   // coil
  cap(T(-10.2, 10), T(-10.2, 21.6), 1.5, 1.5, 3.4, 8, 1);                      // glass tubes, either side of the coil
  cap(T(-10.2, 10), T(-10.2, 21.6), 1.5, 1.5, -3.4, 8, 1);
  const ab = K.antenna || 0, a0 = T(-9.6, 23), a1 = T(-10.6 - ab * 5, 38.5 - Math.abs(ab) * 1.5);
  cap(a0, a1, 0.7, 0.5, 0, 6);
  ball(a1, 1.3, 0, 6);                                                         // its brass ball: where the arcs jump
  // ---- body under the coat: hips, shirt, waistcoat with its brass buttons
  cap([hip[0] - 1.2, hip[1] - 1], [hip[0] + 1.4, hip[1] + 1.5], 5.8, 5.8, 0, 4, 1.15);
  cap(T(0, 2), T(0.4, 20), 6.2, 6.8, 0, 3, 1.1);
  poly([T(-5.8, 3), T(5.6, 3), T(6.2, 12), T(5.4, 20.5), T(-5.4, 20.5), T(-6.4, 12)], 0, 7.3, 2);
  for (let k = 0; k < 3; k++) ball(T(5.6, 6 + k * 4), 0.8, 7.2, 6, 0.6);
  // the travel device on the chest: a glowing dial in a brass ring
  ball(T(3.6, 15.5), 3.2, 6.6, 6, 0.45);
  ball(T(3.8, 15.5), 2.2, 7.2, 9, 0.45);
  // the belt and the gauge on the hip (its needle moves)
  poly([T(-6.6, 5.6), T(6.4, 5.6), T(6.4, 7.4), T(-6.6, 7.4)], 0, 7.6, 22);
  ball(T(2.6, 3.4), 2.4, 8, 6, 0.8);
  ball(T(2.6, 3.4), 1.6, 8.6, 10, 0.6);
  const nd = P.needle || 0, nc = T(2.6, 3.4);
  cap(nc, [nc[0] + Math.sin(nd) * 1.4, nc[1] + Math.cos(nd) * 1.4], 0.35, 0.3, 9, 22, 0.5);
  // ---- head: neck, head, hair at the back, the goggles, the hat with its brass band
  const n = K.neck, h = K.head, ha = K.headAng, hc = Math.cos(ha), hs = Math.sin(ha);
  const H = (u, v) => [h[0] + u * hc + v * hs, h[1] - u * hs + v * hc];
  cap([n[0] - 0.4, n[1] - 1.5], [n[0] + 0.3, n[1] + 1.8], 2.4, 2.4, 0, 11);
  ball(h, 5.3, 0, 11, 0.95);
  poly([H(-1.5, -4.6), H(3.2, -4.6), H(4.9, -2.6), H(5.4, 0.4), H(3, 0.4)], 0, 4.2, 11);   // jaw and chin
  const hx = (P.hair && P.hair[0]) || 0, hy = (P.hair && P.hair[1]) || 0;
  poly([H(-5.6, 3), H(-7.6 + hx, 0.4 + hy), H(-5.4, -2.6), H(-3, 1)], 0, 4.6, 23);           // hair at the nape, it swings
  cap(H(-5.2, 1.6), H(5.6, 1.6), 1, 1, 0, 22, 5.6);                                          // the goggles' strap
  ball(H(4.6, 1.6), 1.7, 3, 6, 0.8); ball(H(4.6, 1.6), 1.15, 3.4, 13, 0.6);                  // goggles: near lens
  ball(H(4.6, 1.6), 1.7, -2.4, 6, 0.8); ball(H(4.6, 1.6), 1.15, -2.8, 13, 0.6);              // far lens
  poly([H(-6.4, 4.2), H(6.6, 4.2), H(6.6, 5.3), H(-6.4, 5.3)], 0, 6.6, 12);                  // brim
  poly([H(-4.4, 5), H(4.4, 5), H(4, 11.4), H(-4, 11.4)], 0, 4.8, 12);                        // crown
  poly([H(-4.3, 5.8), H(4.3, 5.8), H(4.25, 7), H(-4.25, 7)], 0, 4.95, 6);                    // brass band
  // ---- the plastic raincoat over everything: a shell round the body, its hem hanging on verlet chains
  const hemY = (dy) => Math.max(1.5, hip[1] - 17.5 + dy);
  const hm = P.hem;
  const front = hm ? hm.front : [T(5.6, 0), [hip[0] + 4.6 + 0.5 * cf.sway, hemY(cf.lift * 0.35)]];
  const mid = hm ? hm.mid : [[hip[0] - 2.2 - cf.flare * 5, hemY(cf.lift * 0.75 - 1)]];
  const back = hm ? hm.back : [T(-6.8, 5), [hip[0] - 8.2 - cf.flare * 11, hemY(cf.lift + cf.flare * 2.5)]];
  const coat = [T(3.8, 24.8), T(7.4, 17), T(7, 6), ...front, mid[mid.length - 1], ...back.slice().reverse(), T(-7.4, 12),
    T(-7.6, 20.5), T(-4.8, 25.6), T(1.8, 26.8)];
  poly(coat, 0, (x, y) => 8.6 + Math.max(0, Math.min(1.4, (hip[1] - y) * 0.08)), 1);
  poly([T(4.4, 24), T(2.8, 29), T(-4.2, 28.6), T(-6, 23.8), T(0, 22.8)], 0, 7.8, 1);          // the high collar
  // ---- cables (verlet chains): glowing, a pulse running along them
  for (const c of P.cables || []) chain(c.pts, 0.55, c.zc, 20, P.pulse);
  // ---- the near leg, the gun, the near arm with the bracelet
  leg(K.legs.front, 3.8);
  gun(A.gun, 7.6);
  arm(A.arms.front, 7.6, true);
  // ---- a bowl of noodles in the far hand and chopsticks in the near one (seated at the noodle bar)
  if (P.bowl) {
    const bw = A.arms.back.wr, fw = A.arms.front.wr;
    poly([[bw[0] - 3.6, bw[1] + 1.6], [bw[0] + 3.6, bw[1] + 1.6], [bw[0] + 2.6, bw[1] - 1.2], [bw[0] - 2.6, bw[1] - 1.2]], 0, 3.2, 10);
    poly([[bw[0] - 3, bw[1] + 1.8], [bw[0] + 3, bw[1] + 1.8], [bw[0] + 3, bw[1] + 2.4], [bw[0] - 3, bw[1] + 2.4]], 0, 2.6, 3);   // the noodles
    cap(fw, [fw[0] + 4.5, fw[1] - 4.5], 0.35, 0.3, 7.2, 6, 0.6);
    cap([fw[0] + 0.6, fw[1] + 0.4], [fw[0] + 5, fw[1] - 3.8], 0.35, 0.3, 7.8, 6, 0.6);
  }
  // ---- electricity: arcs (jagged polylines) and their sparks
  for (const a of P.arcs || []) {
    for (let k = 0; k + 1 < a.pts.length; k++) cap(a.pts[k], a.pts[k + 1], 0.42, 0.42, a.zc, 19, 0.6);
    for (const s of a.sparks || []) ball(s, 0.55, a.zc, 19, 0.6);
  }
  return out;

  function leg(L, zc) {
    cap(L.hip, L.knee, 4.3, 3.4, zc, 4);
    cap(L.knee, L.ankle, 3.3, 2.6, zc, 4);
    const t = L.tilt, c = Math.cos(-t), s = Math.sin(-t);
    const R = (u, v) => [L.ankle[0] + u * c - v * s, L.ankle[1] + u * s + v * c];
    cap(R(-1.6, -0.2), R(4.4, -0.8), 3, 2.5, zc, 5, 1.05);                    // the boot
    cap(R(-0.6, 1.4), R(1.6, 1.4), 2.9, 2.9, zc, 6, 1.1);                     // brass buckle round the ankle
  }
  function arm(a, zc, near) {
    cap(a.sh, a.el, 3.1, 2.7, zc, 2);
    cap(a.el, a.wr, 2.7, 2.3, zc, 3);
    const d = [a.wr[0] - a.el[0], a.wr[1] - a.el[1]], l = Math.hypot(d[0], d[1]) || 1;
    ball(add(a.wr, d, 1.6 / l), 2.5, zc, 14);                                 // glove
    if (near) {                                                               // the bracelet: brass and a glowing core
      cap(add(a.wr, d, -2.2 / l), add(a.wr, d, -0.6 / l), 2.9, 2.9, zc, 6, 1.1);
      ball(add(a.wr, d, -1.4 / l), 1.3, zc + 3, 9, 0.5);
    }
    cap(a.sh, a.el, 4, 3.6, zc, 1, 1.05);                                     // the plastic sleeve over it
    cap(a.el, add(a.wr, d, -1 / l), 3.6, 3.2, zc, 1, 1.05);
  }
  function gun(g, zc) {
    const c = Math.cos(g.ang), s = Math.sin(g.ang);
    const R = (u, v) => [g.at[0] + u * c - v * s, g.at[1] + u * s + v * c];
    const box = (u0, v0, u1, v1, m, rz = 1.7) => poly([R(u0, v0), R(u1, v0), R(u1, v1), R(u0, v1)], zc, rz, m);
    box(-8.5, 1.2, -3.5, 3.4, 16, 1.4);
    box(-4, 0.4, 9.5, 4.2, 15);
    box(9.5, 1.5, 14, 3.1, 16, 1.1);
    box(12.5, 1.2, 14.2, 3.4, 6, 1.3);                                        // a brass muzzle ring
    poly([R(-1.2, 0.6), R(1.6, 0.6), R(0.8, -4.2), R(-1.6, -4)], zc, 1.2, 16);
    poly([R(3.4, 0.6), R(6, 0.6), R(6.6, -4.6), R(4.2, -4.8)], zc, 1.3, 7);   // a copper cell for a magazine
    box(-3.5, 3.6, 8.5, 4.4, 17, 1.2);
    box(5.2, 4.4, 7.4, 5.8, 18, 0.9);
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
export function sliceInto(pieces, grid, put, spin, squash) {
  const { NZ, Z0, DZ } = VOLUME, { ox, oy, w, h, s } = grid;
  const c = spin && spin.a ? Math.cos(spin.a) : 1, sn = spin && spin.a ? Math.sin(spin.a) : 0;
  // squash and stretch: y scaled by sy about the feet (or about the pivot of a flip), x by 1 / sqrt(sy) (the volume keeps)
  const sy = squash || 1, sx = 1 / Math.sqrt(sy), py0 = spin && spin.a ? spin.py : 0;
  const turn = spin && spin.a ? (p) => { const dx = p[0] - spin.px, dy = p[1] - spin.py; return [spin.px + dx * c - dy * sn, spin.py + dx * sn + dy * c]; } : (p) => p;
  const rot = sy === 1 ? turn : (p) => { const q = turn(p); return [q[0] * sx, py0 + (q[1] - py0) * sy]; };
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
