// Piezas con cantos redondeados para la cabina. aInfo = (material/255, canto, tono, oclusion propia)
import * as THREE from 'three';
import { Builder, V } from '../world/build.js';

export { V };
export const M = { PINTURA: 0, GRIS: 1, GOMA: 2, ACERO: 3, NARANJA: 4, AMARILLO: 5, CUERO: 6, SALPIC: 7, ROJO: 8, CREMA: 9, NEGRO: 10, LATON: 11, PATO: 12, TELA: 13 };
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);

export class Cab extends Builder {
  I(m, edge = 0, tone = 0.5, ao = 1) { return [m / 255, edge, tone, ao]; }
  tri(a, b, c, na, nb, nc, out, info) {
    const g = V().subVectors(b, a).cross(V().subVectors(c, a));
    const k = this.vert(a.x, a.y, a.z, na.x, na.y, na.z, info); this.vert(b.x, b.y, b.z, nb.x, nb.y, nb.z, info); this.vert(c.x, c.y, c.z, nc.x, nc.y, nc.z, info);
    g.dot(out) > 0 ? this.i.push(k, k + 1, k + 2) : this.i.push(k, k + 2, k + 1);
  }
  // caja con cantos redondeados; ejes unitarios e[0..2], medias h[0..2], radio r
  rbox(c, e, h, r, m, tone = 0.5) {
    r = Math.min(r, h[0] * 0.98, h[1] * 0.98, h[2] * 0.98);
    const pt = (a) => V().copy(c).addScaledVector(e[0], a[0]).addScaledVector(e[1], a[1]).addScaledVector(e[2], a[2]);
    const f = this.I(m, 0, tone), g = this.I(m, 1, tone);
    const N = (k, s) => V().copy(e[k]).multiplyScalar(s);
    const q4 = (P, n, out, info) => { this.tri(P[0], P[1], P[2], n[0], n[1], n[2], out, info); this.tri(P[0], P[2], P[3], n[0], n[2], n[3], out, info); };
    for (let k = 0; k < 3; k++) for (const s of [-1, 1]) {
      const i = (k + 1) % 3, j = (k + 2) % 3, n = N(k, s);
      const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const v = [0, 0, 0]; v[k] = s * h[k]; v[i] = a * (h[i] - r); v[j] = b * (h[j] - r); return pt(v); });
      q4(P, [n, n, n, n], n, f);
    }
    if (r <= 0) return;
    for (let j = 0; j < 3; j++) { // aristas paralelas al eje j
      const k = (j + 1) % 3, i = (j + 2) % 3;
      for (const s of [-1, 1]) for (const t of [-1, 1]) {
        const nk = N(k, s), ni = N(i, t), out = V().addVectors(nk, ni);
        const A = (z, first) => { const v = [0, 0, 0]; v[j] = z * (h[j] - r); if (first) { v[k] = s * h[k]; v[i] = t * (h[i] - r); } else { v[k] = s * (h[k] - r); v[i] = t * h[i]; } return pt(v); };
        q4([A(-1, true), A(1, true), A(1, false), A(-1, false)], [nk, nk, ni, ni], out, g);
      }
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (const d of [-1, 1]) {
      const s = [a, b, d], P = [], ns = [];
      for (let k = 0; k < 3; k++) { const v = [0, 0, 0]; for (let q = 0; q < 3; q++) v[q] = s[q] * (q === k ? h[q] : h[q] - r); P.push(pt(v)); ns.push(N(k, s[k])); }
      this.tri(P[0], P[1], P[2], ns[0], ns[1], ns[2], V().addVectors(ns[0], ns[1]).add(ns[2]), g);
    }
  }
  bx(x, y, z, sx, sy, sz, r, m, tone) { this.rbox(V(x, y, z), [X, Y, Z], [sx / 2, sy / 2, sz / 2], r, m, tone); }
  // barra rectangular de a hasta b; up orienta el alto
  bar(a, b, w, t, up, r, m, tone, ext = 0) {
    const d = V().subVectors(b, a), l = d.length(); d.divideScalar(l);
    const s = V().crossVectors(d, up).normalize(), u = V().crossVectors(s, d).normalize();
    this.rbox(V().addVectors(a, b).multiplyScalar(0.5), [d, u, s], [l / 2 + ext, t / 2, w / 2], r, m, tone);
  }
  torus(c, n, R, r, m, tone = 0.5, sR = 72, sr = 14, a0 = 0, a1 = Math.PI * 2, bump = 0) {
    const u = Math.abs(n.y) < 0.95 ? V().crossVectors(Y, n).normalize() : V(1, 0, 0), v = V().crossVectors(n, u);
    const k0 = this.k, info = this.I(m, 0, tone);
    for (let i = 0; i <= sR; i++) {
      const t = a0 + (a1 - a0) * (i / sR), d = V().addScaledVector(u, Math.cos(t)).addScaledVector(v, Math.sin(t));
      for (let j = 0; j <= sr; j++) {
        const q = (j / sr) * Math.PI * 2, nn = V().addScaledVector(d, Math.cos(q)).addScaledVector(n, Math.sin(q));
        const rr = r * (1 + bump * Math.max(0, -Math.cos(q)) * (0.5 + 0.5 * Math.cos(t * 44)));
        this.vert(c.x + d.x * R + nn.x * rr, c.y + d.y * R + nn.y * rr, c.z + d.z * R + nn.z * rr, nn.x, nn.y, nn.z, info);
      }
    }
    for (let i = 0; i < sR; i++) for (let j = 0; j < sr; j++) { const a = k0 + i * (sr + 1) + j, b = a + sr + 1; this.i.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  // tubo por una curva suave
  hose(pts, r, m, tone = 0.5, seg = 8, div = 8) {
    const cv = new THREE.CatmullRomCurve3(pts), n = (pts.length - 1) * div, fr = cv.computeFrenetFrames(n, false), k0 = this.k, info = this.I(m, 0, tone);
    for (let i = 0; i <= n; i++) {
      const p = cv.getPointAt(i / n);
      for (let j = 0; j <= seg; j++) { const a = (j / seg) * Math.PI * 2, d = V().addScaledVector(fr.normals[i], Math.cos(a)).addScaledVector(fr.binormals[i], Math.sin(a)); this.vert(p.x + d.x * r, p.y + d.y * r, p.z + d.z * r, d.x, d.y, d.z, info); }
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < seg; j++) { const a = k0 + i * (seg + 1) + j, b = a + seg + 1; this.i.push(a, a + 1, b, b, a + 1, b + 1); }
  }
  // disco/boton con canto redondeado: base en c, eje n
  puck(c, n, r, h, rb, m, tone = 0.5, seg = 28) {
    const u = Math.abs(n.y) < 0.95 ? V().crossVectors(Y, n).normalize() : V(1, 0, 0), v = V().crossVectors(n, u);
    const prof = [[r, 0, 1, 0, 0], [r, h - rb, 1, 0, 0], [r - rb * 0.3, h - rb * 0.3, 0.7, 0.7, 1], [r - rb, h, 0, 1, 0]];
    const k0 = this.k;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2, d = V().addScaledVector(u, Math.cos(t)).addScaledVector(v, Math.sin(t));
      for (const [R, H, a, b, e] of prof) { const nn = V().addScaledVector(d, a).addScaledVector(n, b).normalize(); this.vert(c.x + d.x * R + n.x * H, c.y + d.y * R + n.y * H, c.z + d.z * R + n.z * H, nn.x, nn.y, nn.z, this.I(m, e, tone)); }
    }
    const L = prof.length;
    for (let i = 0; i < seg; i++) for (let j = 0; j < L - 1; j++) { const a = k0 + i * L + j, b = a + L; this.i.push(a, b, a + 1, b, b + 1, a + 1); }
    const kc = this.vert(c.x + n.x * h, c.y + n.y * h, c.z + n.z * h, n.x, n.y, n.z, this.I(m, 0, tone));
    for (let i = 0; i < seg; i++) this.i.push(kc, k0 + i * L + L - 1, k0 + (i + 1) * L + L - 1);
  }
  sphere(c, r, m, tone = 0.5, sx = 1, sy = 1, sz = 1, a = 22, b = 14) {
    const k0 = this.k, info = this.I(m, 0, tone);
    for (let j = 0; j <= b; j++) for (let i = 0; i <= a; i++) {
      const p = (j / b) * Math.PI, t = (i / a) * Math.PI * 2, x = Math.sin(p) * Math.cos(t), y = Math.cos(p), z = Math.sin(p) * Math.sin(t), l = Math.hypot(x / sx, y / sy, z / sz);
      this.vert(c.x + x * r * sx, c.y + y * r * sy, c.z + z * r * sz, x / sx / l, y / sy / l, z / sz / l, info);
    }
    for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) { const q = k0 + j * (a + 1) + i; this.i.push(q, q + 1, q + a + 1, q + 1, q + a + 2, q + a + 1); }
  }
  // perfil (y,z) extruido a lo largo de x, con esquinas suavizadas
  sweep(prof, x0, x1, m, tone = 0.5, caps = true) {
    const n = prof.length, info = this.I(m, 0, tone);
    for (let i = 0; i < n; i++) {
      const [y0, z0] = prof[i], [y1, z1] = prof[(i + 1) % n];
      if (prof[i][2] === 'x') continue;
      this.quad(V(x0, y0, z0), V(x0, y1, z1), V(x1, y1, z1), V(x1, y0, z0), info);
    }
    if (caps) for (const [x, s] of [[x0, -1], [x1, 1]]) {
      const pts = prof.map(([y, z]) => new THREE.Vector2(z * s, y)); const f = THREE.ShapeUtils.triangulateShape(pts, []);
      const k = this.k; prof.forEach(([y, z]) => this.vert(x, y, z, s, 0, 0, info));
      for (const [a, b, c] of f) this.tri(V(x, prof[a][0], prof[a][1]), V(x, prof[b][0], prof[b][1]), V(x, prof[c][0], prof[c][1]), V(s, 0, 0), V(s, 0, 0), V(s, 0, 0), V(s, 0, 0), info);
    }
  }
}
export function roundProfile(pts, r, seg = 4) { // redondea las esquinas de un perfil [y,z]
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n], R = b[2] ?? r;
    const u = [a[0] - b[0], a[1] - b[1]], v = [c[0] - b[0], c[1] - b[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), k = Math.min(R, lu * 0.45, lv * 0.45);
    const p = [b[0] + (u[0] / lu) * k, b[1] + (u[1] / lu) * k], q = [b[0] + (v[0] / lv) * k, b[1] + (v[1] / lv) * k];
    for (let s = 0; s <= seg; s++) { const t = s / seg; out.push([(1 - t) * (1 - t) * p[0] + 2 * t * (1 - t) * b[0] + t * t * q[0], (1 - t) * (1 - t) * p[1] + 2 * t * (1 - t) * b[1] + t * t * q[1]]); }
  }
  return out;
}
