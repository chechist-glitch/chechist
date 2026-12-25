// Constructor de mallas a mano: planchas, cajas, tubos y perfiles. aInfo = tono, pintura, luz, tipo.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
export { V };

export class Builder {
  constructor(cap = 60000) {
    this.p = new Float32Array(cap * 3); this.n = new Float32Array(cap * 3); this.c = new Float32Array(cap * 4);
    this.i = []; this.k = 0; this.cap = cap;
  }
  grow() {
    this.cap *= 2;
    for (const [a, s] of [['p', 3], ['n', 3], ['c', 4]]) { const t = new Float32Array(this.cap * s); t.set(this[a]); this[a] = t; }
  }
  vert(x, y, z, nx, ny, nz, c) {
    if (this.k >= this.cap) this.grow();
    const k = this.k++;
    if (this.m) { // transformacion en curso (rotacion y traslado)
      const e = this.m.elements, X = x, Y = y, Q = z, a = nx, b = ny, d = nz;
      x = e[0] * X + e[4] * Y + e[8] * Q + e[12]; y = e[1] * X + e[5] * Y + e[9] * Q + e[13]; z = e[2] * X + e[6] * Y + e[10] * Q + e[14];
      nx = e[0] * a + e[4] * b + e[8] * d; ny = e[1] * a + e[5] * b + e[9] * d; nz = e[2] * a + e[6] * b + e[10] * d;
    }
    this.p[k * 3] = x; this.p[k * 3 + 1] = y; this.p[k * 3 + 2] = z;
    this.n[k * 3] = nx; this.n[k * 3 + 1] = ny; this.n[k * 3 + 2] = nz;
    this.c[k * 4] = c[0]; this.c[k * 4 + 1] = c[1]; this.c[k * 4 + 2] = c[2]; this.c[k * 4 + 3] = c[3];
    return k;
  }
  // cara plana a,b,c,d en sentido antihorario
  quad(a, b, c, d, info) {
    const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, vx = d.x - a.x, vy = d.y - a.y, vz = d.z - a.z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    let l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) {
      const wx = c.x - a.x, wy = c.y - a.y, wz = c.z - a.z;
      nx = uy * wz - uz * wy; ny = uz * wx - ux * wz; nz = ux * wy - uy * wx; l = Math.hypot(nx, ny, nz) || 1;
    }
    nx /= l; ny /= l; nz /= l;
    const k = this.vert(a.x, a.y, a.z, nx, ny, nz, info);
    this.vert(b.x, b.y, b.z, nx, ny, nz, info); this.vert(c.x, c.y, c.z, nx, ny, nz, info); this.vert(d.x, d.y, d.z, nx, ny, nz, info);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  // prisma: base q (4 puntos) empujada h por la normal con bordes achaflanados ch
  slab(q, nrm, h, ch, info, sideInfo = info) {
    const [a, b, c, d] = q;
    const m = V().add(a).add(b).add(c).add(d).multiplyScalar(0.25);
    const up = V().copy(nrm).multiplyScalar(h);
    const top = q.map((v) => { const e = V().subVectors(m, v); const l = e.length() || 1; return V().copy(v).addScaledVector(e, Math.min(0.45, (ch * 1.42) / l)).add(up); });
    const lo = ch > 0 ? q.map((v) => V().copy(v).addScaledVector(nrm, Math.max(0, h - ch))) : null;
    this.quad(top[0], top[1], top[2], top[3], info);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      if (lo) { this.quad(q[i], q[j], lo[j], lo[i], sideInfo); this.quad(lo[i], lo[j], top[j], top[i], info); }
      else this.quad(q[i], q[j], top[j], top[i], sideInfo);
    }
  }
  // caja orientada: centro c, ejes u,v,w unitarios, medias a,b,d. faces: mascara de caras a omitir ('w-' = base)
  obox(c, u, v, w, a, b, d, info, noBase = false) {
    const P = (i, j, k) => V(c.x + u.x * a * i + v.x * b * j + w.x * d * k, c.y + u.y * a * i + v.y * b * j + w.y * d * k, c.z + u.z * a * i + v.z * b * j + w.z * d * k);
    const A = P(-1, -1, 1), B = P(1, -1, 1), C = P(1, 1, 1), D = P(-1, 1, 1), E = P(-1, -1, -1), F = P(1, -1, -1), G = P(1, 1, -1), H = P(-1, 1, -1);
    this.quad(A, B, C, D, info);
    if (!noBase) this.quad(F, E, H, G, info);
    this.quad(E, F, B, A, info); this.quad(G, H, D, C, info); this.quad(F, G, C, B, info); this.quad(H, E, A, D, info);
  }
  box(x, y, z, sx, sy, sz, info, noBase = false) {
    this.obox(V(x, y, z), V(1, 0, 0), V(0, 0, -1), V(0, 1, 0), sx / 2, sz / 2, sy / 2, info, noBase);
  }
  // cilindro o cono de a hasta b
  cyl(a, b, ra, rb, seg, info, capA = false, capB = true, smooth = true) {
    const w = V().subVectors(b, a), l = w.length(); w.divideScalar(l);
    const u = Math.abs(w.y) < 0.9 ? V(0, 1, 0).cross(w).normalize() : V(1, 0, 0).cross(w).normalize();
    const v = V().crossVectors(w, u);
    const sl = (ra - rb) / l, nl = 1 / Math.hypot(1, sl);
    const k0 = this.k;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      const nx = (u.x * c + v.x * s + w.x * sl) * nl, ny = (u.y * c + v.y * s + w.y * sl) * nl, nz = (u.z * c + v.z * s + w.z * sl) * nl;
      this.vert(a.x + (u.x * c + v.x * s) * ra, a.y + (u.y * c + v.y * s) * ra, a.z + (u.z * c + v.z * s) * ra, nx, ny, nz, info);
      this.vert(b.x + (u.x * c + v.x * s) * rb, b.y + (u.y * c + v.y * s) * rb, b.z + (u.z * c + v.z * s) * rb, nx, ny, nz, info);
    }
    for (let i = 0; i < seg; i++) { const k = k0 + i * 2; this.i.push(k, k + 2, k + 1, k + 2, k + 3, k + 1); }
    for (const [on, q, r, sg] of [[capA, a, ra, -1], [capB, b, rb, 1]]) {
      if (!on || r <= 0) continue;
      const kc = this.vert(q.x, q.y, q.z, w.x * sg, w.y * sg, w.z * sg, info);
      for (let i = 0; i <= seg; i++) { const t = (i / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); this.vert(q.x + (u.x * c + v.x * s) * r, q.y + (u.y * c + v.y * s) * r, q.z + (u.z * c + v.z * s) * r, w.x * sg, w.y * sg, w.z * sg, info); }
      for (let i = 0; i < seg; i++) sg > 0 ? this.i.push(kc, kc + 1 + i, kc + 2 + i) : this.i.push(kc, kc + 2 + i, kc + 1 + i);
    }
  }
  tube(pts, r, seg, info) { for (let i = 0; i < pts.length - 1; i++) this.cyl(pts[i], pts[i + 1], r, r, seg, info, false, false); }
  // perfil: lista de secciones, cada una con el mismo numero de puntos en sentido antihorario visto desde +z
  loft(secs, info, caps = true) {
    for (let s = 0; s < secs.length - 1; s++) {
      const A = secs[s], B = secs[s + 1], n = A.length;
      for (let i = 0; i < n; i++) { const j = (i + 1) % n; this.quad(A[i], A[j], B[j], B[i], info); }
    }
    if (caps) for (const [S, dir] of [[secs[0], 1], [secs[secs.length - 1], -1]]) {
      const n = S.length; let nx = 0, ny = 0, nz = dir > 0 ? -1 : 1;
      const m = S.reduce((q, v) => q.add(v), V()).multiplyScalar(1 / n);
      const kc = this.vert(m.x, m.y, m.z, nx, ny, nz, info);
      for (let i = 0; i <= n; i++) { const v = S[i % n]; this.vert(v.x, v.y, v.z, nx, ny, nz, info); }
      for (let i = 0; i < n; i++) dir > 0 ? this.i.push(kc, kc + 2 + i, kc + 1 + i) : this.i.push(kc, kc + 1 + i, kc + 2 + i);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p.slice(0, this.k * 3), 3));
    const n = new Int8Array(this.k * 4);
    for (let i = 0; i < this.k; i++) { n[i * 4] = this.n[i * 3] * 127; n[i * 4 + 1] = this.n[i * 3 + 1] * 127; n[i * 4 + 2] = this.n[i * 3 + 2] * 127; }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 4, true));
    const c = new Uint8Array(this.k * 4);
    for (let i = 0; i < c.length; i++) c[i] = Math.max(0, Math.min(255, this.c[i] * 255));
    g.setAttribute('aInfo', new THREE.BufferAttribute(c, 4, true));
    g.setIndex(this.k > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.i), 1) : new THREE.BufferAttribute(new Uint16Array(this.i), 1));
    g.computeBoundingSphere();
    return g;
  }
}
