// Malla de una nave gigante. Vertices compartidos, indices repartidos por tramos de eslora y por tamaño de pieza:
// cada tramo se dibuja con todo, sin lo pequeño o solo con lo grande segun la distancia.
import * as THREE from 'three';

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1), NX = V(-1, 0, 0), NY = V(0, -1, 0), NZ = V(0, 0, -1);
// materiales
export const M = { CHAPA: 0, MECA: 1, METAL: 2, CONT: 3, TANQUE: 4, CALOR: 5, REJA: 6, MENA: 7, OSCURO: 8 };
// tamaños: lo pequeño solo se pinta de cerca
export const BIG = 0, MED = 1, SMALL = 2;

export const I = (mat, paint = 0, tone = 0.5, edge = 0, light = 0) =>
  ((((mat << 4) | paint) & 255) | ((Math.max(0, Math.min(1, tone)) * 255) << 8) | ((edge * 255) << 16) | ((Math.max(0, Math.min(1, light)) * 255) << 24)) >>> 0;
const edgeOf = (i) => (i | 0x00ff0000) >>> 0;

class Idx {
  constructor() { this.a = new Uint32Array(4096); this.n = 0; }
  push3(a, b, c) { if (this.n + 3 > this.a.length) { const t = new Uint32Array(this.a.length * 2); t.set(this.a); this.a = t; } this.a[this.n++] = a; this.a[this.n++] = b; this.a[this.n++] = c; }
}

export class Mesh3 {
  constructor(z0, z1, chunks, cap = 400000) {
    this.z0 = z0; this.dz = (z1 - z0) / chunks; this.nc = chunks; this.cap = cap; this.k = 0; this.c = MED; this.m = null;
    this.p = new Float32Array(cap * 3); this.nr = new Int8Array(cap * 4); this.f = new Uint32Array(cap);
    this.ix = Array.from({ length: chunks }, () => [new Idx(), new Idx(), new Idx()]);
  }
  grow() { this.cap = Math.ceil(this.cap * 1.7); const p = new Float32Array(this.cap * 3), n = new Int8Array(this.cap * 4), f = new Uint32Array(this.cap); p.set(this.p); n.set(this.nr); f.set(this.f); this.p = p; this.nr = n; this.f = f; }
  v(x, y, z, nx, ny, nz, i) {
    if (this.k >= this.cap) this.grow();
    const k = this.k++;
    if (this.m) { const e = this.m, X0 = x, Y0 = y, Z0 = z, a = nx, b = ny, c = nz; x = e[0] * X0 + e[4] * Y0 + e[8] * Z0 + e[12]; y = e[1] * X0 + e[5] * Y0 + e[9] * Z0 + e[13]; z = e[2] * X0 + e[6] * Y0 + e[10] * Z0 + e[14]; nx = e[0] * a + e[4] * b + e[8] * c; ny = e[1] * a + e[5] * b + e[9] * c; nz = e[2] * a + e[6] * b + e[10] * c; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; }
    this.p[k * 3] = x; this.p[k * 3 + 1] = y; this.p[k * 3 + 2] = z;
    this.nr[k * 4] = nx * 127; this.nr[k * 4 + 1] = ny * 127; this.nr[k * 4 + 2] = nz * 127; this.f[k] = i;
    return k;
  }
  list(k) { let c = ((this.p[k * 3 + 2] - this.z0) / this.dz) | 0; c = c < 0 ? 0 : c >= this.nc ? this.nc - 1 : c; return this.ix[c][this.c]; }
  with(mat4, fn) { const old = this.m; if (old) { const a = new THREE.Matrix4().fromArray(old).multiply(mat4); this.m = a.elements; } else this.m = mat4.elements; fn(); this.m = old; }
  size(c, fn) { const o = this.c; this.c = c; fn(); this.c = o; }

  tri(a, b, c, i) {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz); if (l < 1e-14) return; nx /= l; ny /= l; nz /= l;
    const k = this.v(a.x, a.y, a.z, nx, ny, nz, i); this.v(b.x, b.y, b.z, nx, ny, nz, i); this.v(c.x, c.y, c.z, nx, ny, nz, i); this.list(k).push3(k, k + 1, k + 2);
  }
  quad(a, b, c, d, i) { // antihorario visto desde fuera
    const ux = c.x - a.x, uy = c.y - a.y, uz = c.z - a.z, vx = d.x - b.x, vy = d.y - b.y, vz = d.z - b.z; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz); if (l < 1e-14) return; nx /= l; ny /= l; nz /= l;
    const k = this.v(a.x, a.y, a.z, nx, ny, nz, i); this.v(b.x, b.y, b.z, nx, ny, nz, i); this.v(c.x, c.y, c.z, nx, ny, nz, i); this.v(d.x, d.y, d.z, nx, ny, nz, i); const L = this.list(k); L.push3(k, k + 1, k + 2); L.push3(k, k + 2, k + 3);
  }
  // caja orientada (ejes unitarios a derechas: u x v = w). ch = chaflan. base=false quita la cara -w
  obox(c, u, v, w, a, b, d, i, ch = 0, base = true) {
    if (ch <= 0) {
      const P = (s, t, q) => V(c.x + u.x * a * s + v.x * b * t + w.x * d * q, c.y + u.y * a * s + v.y * b * t + w.y * d * q, c.z + u.z * a * s + v.z * b * t + w.z * d * q);
      const A = P(-1, -1, 1), B = P(1, -1, 1), C = P(1, 1, 1), D = P(-1, 1, 1), E = P(-1, -1, -1), F = P(1, -1, -1), G = P(1, 1, -1), H = P(-1, 1, -1);
      this.quad(A, B, C, D, i); this.quad(E, F, B, A, i); this.quad(G, H, D, C, i); this.quad(F, G, C, B, i); this.quad(H, E, A, D, i); if (base) this.quad(F, E, H, G, i); return;
    }
    ch = Math.min(ch, a * 0.8, b * 0.8, d * 0.8); const e = edgeOf(i);
    const P = (s, t, q) => V(c.x + u.x * s + v.x * t + w.x * q, c.y + u.y * s + v.y * t + w.y * q, c.z + u.z * s + v.z * t + w.z * q);
    const A = a - ch, B = b - ch, D = d - ch;
    this.quad(P(-A, -B, d), P(A, -B, d), P(A, B, d), P(-A, B, d), i); if (base) this.quad(P(A, -B, -d), P(-A, -B, -d), P(-A, B, -d), P(A, B, -d), i);
    const D0 = base ? -D : -d;
    this.quad(P(-A, -b, D0), P(A, -b, D0), P(A, -b, D), P(-A, -b, D), i); this.quad(P(A, b, D0), P(-A, b, D0), P(-A, b, D), P(A, b, D), i); this.quad(P(a, -B, D0), P(a, B, D0), P(a, B, D), P(a, -B, D), i); this.quad(P(-a, B, D0), P(-a, -B, D0), P(-a, -B, D), P(-a, B, D), i);
    this.quad(P(-A, -b, D), P(A, -b, D), P(A, -B, d), P(-A, -B, d), e); this.quad(P(A, b, D), P(-A, b, D), P(-A, B, d), P(A, B, d), e); this.quad(P(a, -B, D), P(a, B, D), P(A, B, d), P(A, -B, d), e); this.quad(P(-a, B, D), P(-a, -B, D), P(-A, -B, d), P(-A, B, d), e);
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = P(s * A, t * b, D0), q = P(s * a, t * B, D0), p1 = P(s * A, t * b, D), q1 = P(s * a, t * B, D), r = P(s * A, t * B, d); if (s * t < 0) { this.quad(p, q, q1, p1, e); this.tri(p1, q1, r, e); } else { this.quad(q, p, p1, q1, e); this.tri(q1, p1, r, e); } }
    if (base) { for (const t of [-1, 1]) { if (t < 0) this.quad(P(-A, -B, -d), P(A, -B, -d), P(A, -b, -D), P(-A, -b, -D), e); else this.quad(P(A, B, -d), P(-A, B, -d), P(-A, b, -D), P(A, b, -D), e); } for (const s of [-1, 1]) { if (s > 0) this.quad(P(A, -B, -d), P(A, B, -d), P(a, B, -D), P(a, -B, -D), e); else this.quad(P(-A, B, -d), P(-A, -B, -d), P(-a, -B, -D), P(-a, B, -D), e); } }
  }
  box(x, y, z, sx, sy, sz, i, ch = 0, base = true) { this.obox(V(x, y, z), X, NZ, Y, sx / 2, sz / 2, sy / 2, i, ch, base); }
  // prisma: poligono convexo antihorario en (u,v), alto h por w, chaflan arriba
  prism(poly, c, u, v, w, h, i, ch = 0, side = i) {
    const n = poly.length, P = (x, y, q) => V(c.x + u.x * x + v.x * y + w.x * q, c.y + u.y * x + v.y * y + w.y * q, c.z + u.z * x + v.z * y + w.z * q); let top = poly;
    if (ch > 0) { let mx = 0, my = 0; for (const [x, y] of poly) { mx += x / n; my += y / n; } top = poly.map(([x, y]) => { const dx = mx - x, dy = my - y, l = Math.hypot(dx, dy) || 1, k = Math.min(0.4, (ch * 1.3) / l); return [x + dx * k, y + dy * k]; }); }
    const hh = ch > 0 ? h - ch : h, k0 = this.k; for (const [x, y] of top) { const p = P(x, y, h); this.v(p.x, p.y, p.z, w.x, w.y, w.z, i); } const L = this.list(k0); for (let j = 1; j < n - 1; j++) L.push3(k0, k0 + j, k0 + j + 1);
    const e = edgeOf(i); for (let j = 0; j < n; j++) { const a = poly[j], b = poly[(j + 1) % n]; this.quad(P(a[0], a[1], 0), P(b[0], b[1], 0), P(b[0], b[1], hh), P(a[0], a[1], hh), side); if (ch > 0) { const a1 = top[j], b1 = top[(j + 1) % n]; this.quad(P(a[0], a[1], hh), P(b[0], b[1], hh), P(b1[0], b1[1], h), P(a1[0], a1[1], h), e); } }
  }
  // cuerpo de revolucion: perfil [[radio, altura, info?], ...] alrededor de w desde c. Aristas duras entre tramos.
  lathe(c, w, prof, seg, i, a0 = 0, a1 = Math.PI * 2, smooth = false) {
    const u = Math.abs(w.y) < 0.95 ? V(0, 1, 0).cross(w).normalize() : V(1, 0, 0).cross(w).normalize(), v = V().crossVectors(w, u), cs = [], sn = [];
    for (let j = 0; j <= seg; j++) { const t = a0 + ((a1 - a0) * j) / seg; cs.push(Math.cos(t)); sn.push(Math.sin(t)); }
    const nrm = prof.map(() => [0, 0]); for (let s = 0; s < prof.length - 1; s++) { const dr = prof[s + 1][0] - prof[s][0], dh = prof[s + 1][1] - prof[s][1], l = Math.hypot(dr, dh) || 1; prof[s].n = [dh / l, -dr / l]; if (smooth) { for (const q of [s, s + 1]) { nrm[q][0] += dh / l; nrm[q][1] -= dr / l; } } }
    for (let s = 0; s < prof.length - 1; s++) {
      const [r0, h0, i0] = prof[s], [r1, h1] = prof[s + 1], inf = i0 ?? i; let n0 = prof[s].n, n1 = n0; if (smooth) { n0 = nrm[s]; n1 = nrm[s + 1]; } const l0 = Math.hypot(...n0) || 1, l1 = Math.hypot(...n1) || 1, k0 = this.k;
      for (let j = 0; j <= seg; j++) { const dx = u.x * cs[j] + v.x * sn[j], dy = u.y * cs[j] + v.y * sn[j], dz = u.z * cs[j] + v.z * sn[j]; this.v(c.x + dx * r0 + w.x * h0, c.y + dy * r0 + w.y * h0, c.z + dz * r0 + w.z * h0, (dx * n0[0] + w.x * n0[1]) / l0, (dy * n0[0] + w.y * n0[1]) / l0, (dz * n0[0] + w.z * n0[1]) / l0, inf); this.v(c.x + dx * r1 + w.x * h1, c.y + dy * r1 + w.y * h1, c.z + dz * r1 + w.z * h1, (dx * n1[0] + w.x * n1[1]) / l1, (dy * n1[0] + w.y * n1[1]) / l1, (dz * n1[0] + w.z * n1[1]) / l1, inf); }
      for (let j = 0; j < seg; j++) { const a = k0 + j * 2, L = this.list(a); if (r0 > 1e-6) L.push3(a, a + 2, a + 1); if (r1 > 1e-6) L.push3(a + 2, a + 3, a + 1); }
    }
  }
  cyl(a, b, r0, r1, seg, i, capA = false, capB = true) { const w = V().subVectors(b, a), l = w.length(); w.divideScalar(l); const p = []; if (capA) p.push([0, 0]); p.push([r0, 0]); p.push([r1, l]); if (capB) p.push([0, l]); this.lathe(a, w, p, seg, i); }
  sphere(c, r, seg, rings, i, w = Y, h0 = -1, h1 = 1) { const p = [], t0 = Math.asin(h0), t1 = Math.asin(h1); for (let k = 0; k <= rings; k++) { const t = t0 + ((t1 - t0) * k) / rings; p.push([Math.max(0, r * Math.cos(t)), r * Math.sin(t)]); } this.lathe(c, w, p, seg, i, 0, Math.PI * 2, true); }
  // aro de seccion rectangular
  hoop(c, w, ri, ro, h, seg, i, a0 = 0, a1 = Math.PI * 2, ch = 0) { const q = h / 2; this.lathe(c, w, ch > 0 ? [[ri, -q], [ro - ch, -q], [ro, -q + ch], [ro, q - ch], [ro - ch, q], [ri, q], [ri, -q]] : [[ri, -q], [ro, -q], [ro, q], [ri, q], [ri, -q]], seg, i, a0, a1); }
  torus(c, w, R, r, seg, sr, i, a0 = 0, a1 = Math.PI * 2) { const p = []; for (let k = 0; k <= sr; k++) { const t = -(k / sr) * Math.PI * 2 + Math.PI; p.push([R + r * Math.cos(-t), r * Math.sin(-t)]); } this.lathe(c, w, p, seg, i, a0, a1, true); }
  // tubo por una linea quebrada, con codos redondeados
  tube(pts, r, seg, i, bend = 0, caps = false) {
    let P = pts; if (bend > 0 && pts.length > 2) { P = [pts[0]]; for (let k = 1; k < pts.length - 1; k++) { const a = pts[k - 1], b = pts[k], c = pts[k + 1], u = V().subVectors(a, b), v = V().subVectors(c, b), lu = u.length(), lv = v.length(), q = Math.min(bend, lu * 0.48, lv * 0.48); u.divideScalar(lu); v.divideScalar(lv); const A = b.clone().addScaledVector(u, q), C = b.clone().addScaledVector(v, q); for (let s = 0; s <= 4; s++) { const t = s / 4; P.push(V().addScaledVector(A, (1 - t) * (1 - t)).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(C, t * t)); } } P.push(pts[pts.length - 1]); }
    let pu = null; const rings = [];
    for (let k = 0; k < P.length; k++) { const d = V(); if (k > 0) d.add(V().subVectors(P[k], P[k - 1]).normalize()); if (k < P.length - 1) d.add(V().subVectors(P[k + 1], P[k]).normalize()); d.normalize(); let u = pu ? pu.clone().addScaledVector(d, -pu.dot(d)) : Math.abs(d.y) < 0.9 ? V(0, 1, 0).cross(d) : V(1, 0, 0).cross(d); u.normalize(); pu = u; const v = V().crossVectors(d, u), k0 = this.k; for (let j = 0; j <= seg; j++) { const t = (j / seg) * 6.2831853, c = Math.cos(t), s = Math.sin(t), nx = u.x * c + v.x * s, ny = u.y * c + v.y * s, nz = u.z * c + v.z * s; this.v(P[k].x + nx * r, P[k].y + ny * r, P[k].z + nz * r, nx, ny, nz, i); } rings.push(k0); if (caps && (k === 0 || k === P.length - 1)) { const sg = k ? 1 : -1, kc = this.v(P[k].x, P[k].y, P[k].z, d.x * sg, d.y * sg, d.z * sg, i), L = this.list(kc); for (let j = 0; j < seg; j++) sg > 0 ? L.push3(kc, k0 + j, k0 + j + 1) : L.push3(kc, k0 + j + 1, k0 + j); } }
    for (let k = 0; k < rings.length - 1; k++) { const L = this.list(rings[k]); for (let j = 0; j < seg; j++) { const a = rings[k] + j, b = rings[k + 1] + j; L.push3(a, a + 1, b); L.push3(b, a + 1, b + 1); } }
  }
  // piel entre secciones transversales (mismo numero de puntos, antihorarias vistas desde +z)
  loft(S, i, caps = true) { for (let s = 0; s < S.length - 1; s++) for (let j = 0, n = S[s].length; j < n; j++) { const k = (j + 1) % n; this.quad(S[s][j], S[s][k], S[s + 1][k], S[s + 1][j], typeof i === 'function' ? i(j, s) : i); } if (caps) for (const [q, f] of [[S[0], -1], [S[S.length - 1], 1]]) { const m = q.reduce((a, b) => a.add(b), V()).multiplyScalar(1 / q.length); for (let j = 0; j < q.length; j++) { const a = q[j], b = q[(j + 1) % q.length], t = typeof i === 'function' ? i(-1, 0) : i; f > 0 ? this.tri(m, a, b, t) : this.tri(m, b, a, t); } } }

  geometries() {
    const at = (a, n, norm) => { const b = new THREE.BufferAttribute(a, n, norm); return b; }; const pos = at(this.p.slice(0, this.k * 3), 3), nr = at(this.nr.slice(0, this.k * 4), 4, true), inf = at(new Uint8Array(this.f.slice(0, this.k).buffer), 4, false); const out = [];
    this.ix.forEach((q, c) => { const n = q[0].n + q[1].n + q[2].n; if (!n) return; const a = new Uint32Array(n); a.set(q[0].a.subarray(0, q[0].n), 0); a.set(q[1].a.subarray(0, q[1].n), q[0].n); a.set(q[2].a.subarray(0, q[2].n), q[0].n + q[1].n); const g = new THREE.BufferGeometry(); g.setAttribute('position', pos); g.setAttribute('normal', nr); g.setAttribute('aInfo', inf); g.setIndex(new THREE.BufferAttribute(a, 1));
      const lo = V(1e9, 1e9, 1e9), hi = V(-1e9, -1e9, -1e9); for (let k = 0; k < n; k += 3) { const j = a[k] * 3, x = this.p[j], y = this.p[j + 1], z = this.p[j + 2]; if (x < lo.x) lo.x = x; if (y < lo.y) lo.y = y; if (z < lo.z) lo.z = z; if (x > hi.x) hi.x = x; if (y > hi.y) hi.y = y; if (z > hi.z) hi.z = z; } g.boundingBox = new THREE.Box3(lo, hi); g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere()); g.userData = { lod: [n, q[0].n + q[1].n, q[0].n], chunk: c }; out.push(g); });
    return { list: out, pos, nr, inf, verts: this.k };
  }
}
