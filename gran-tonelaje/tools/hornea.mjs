// Hornea la luz de la cabina: desde cada punto, cuanto cielo ve por cada ventana, con rebotes. Salida: lib/luz-cabina.json (gzip en base64)
import { register } from 'module';
import fs from 'fs';
import zlib from 'zlib';
register(new URL('./three-loader.mjs', import.meta.url).href);
const { buildCabin, yHead } = await import('../js/cabin/model.js');
const { FACETS, GRID } = await import('../js/cabin/light.js');
const M = buildCabin(), geo = M.shell, P = geo.attributes.position.array, I = geo.index.array, F = geo.attributes.aInfo.array, nT = I.length / 3;
const ALB = [0.05, 0.25, 0.017, 0.45, 0.30, 0.45, 0.04, 0.021, 0.2, 0.55, 0.008, 0.5, 0.6, 0.1];
// triangulos
const T = new Float32Array(nT * 9), ce = new Float32Array(nT * 3), alb = new Float32Array(nT);
for (let t = 0; t < nT; t++) { const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3; for (let k = 0; k < 3; k++) { T[t * 9 + k] = P[a + k]; T[t * 9 + 3 + k] = P[b + k] - P[a + k]; T[t * 9 + 6 + k] = P[c + k] - P[a + k]; ce[t * 3 + k] = (P[a + k] + P[b + k] + P[c + k]) / 3; } alb[t] = ALB[F[(a / 3) * 4]] ?? 0.1; }
const id = Uint32Array.from({ length: nT }, (_, i) => i), nodes = [];
const build = (s, e) => {
  const n = { b: [1e9, 1e9, 1e9, -1e9, -1e9, -1e9], s, e, l: -1, r: -1 }; const k = nodes.push(n) - 1;
  for (let i = s; i < e; i++) { const t = id[i] * 9; for (let a = 0; a < 3; a++) { const p = T[t + a], q = p + T[t + 3 + a], r = p + T[t + 6 + a]; n.b[a] = Math.min(n.b[a], p, q, r); n.b[a + 3] = Math.max(n.b[a + 3], p, q, r); } }
  if (e - s > 4) { const d = [0, 1, 2].map((a) => n.b[a + 3] - n.b[a]), ax = d.indexOf(Math.max(...d)); const sub = id.subarray(s, e).slice().sort((x, y) => ce[x * 3 + ax] - ce[y * 3 + ax]); id.set(sub, s); const m = (s + e) >> 1; n.l = build(s, m); n.r = build(m, e); }
  return k;
};
build(0, nT);
const nb = new Float32Array(nodes.length * 6), nl = new Int32Array(nodes.length * 4); nodes.forEach((n, i) => { nb.set(n.b, i * 6); nl.set([n.l, n.r, n.s, n.e], i * 4); });
const st = new Int32Array(64);
function cast(ox, oy, oz, dx, dy, dz) { // devuelve [t, tri, dorso]
  const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz; let best = 1e9, tri = -1, back = false, sp = 0; st[sp++] = 0;
  while (sp) {
    const n = st[--sp], q = n * 6; let a = (nb[q] - ox) * ix, b = (nb[q + 3] - ox) * ix, lo = Math.min(a, b), hi = Math.max(a, b); a = (nb[q + 1] - oy) * iy; b = (nb[q + 4] - oy) * iy; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); a = (nb[q + 2] - oz) * iz; b = (nb[q + 5] - oz) * iz; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b));
    if (hi < Math.max(lo, 0) || lo > best) continue;
    const l = nl[n * 4]; if (l >= 0) { st[sp++] = l; st[sp++] = nl[n * 4 + 1]; continue; }
    for (let i = nl[n * 4 + 2]; i < nl[n * 4 + 3]; i++) {
      const t = id[i] * 9, e1x = T[t + 3], e1y = T[t + 4], e1z = T[t + 5], e2x = T[t + 6], e2y = T[t + 7], e2z = T[t + 8];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) continue;
      const inv = 1 / det, tx = ox - T[t], ty = oy - T[t + 1], tz = oz - T[t + 2], u = (tx * px + ty * py + tz * pz) * inv; if (u < 0 || u > 1) continue;
      const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
      const d = (e2x * qx + e2y * qy + e2z * qz) * inv; if (d > 1e-5 && d < best) { best = d; tri = id[i]; back = det < 0; }
    }
  }
  return [best, tri, back];
}
const portal = (ox, oy, oz, dx, dy, dz) => { let tb = 1e9, k = -1; FACETS.forEach((f, i) => { const q = dx * f.nx + dz * f.nz; if (q > 1e-4) { const t = (f.d - ox * f.nx - oz * f.nz) / q; if (t > 0 && t < tb) { tb = t; k = i; } } }); if (k < 0) return -1; const y = oy + dy * tb; if (y < FACETS[k].ys - 0.03 || y > yHead + 0.03) return -1; const x = ox + dx * tb; return k === 2 ? (x < 0 ? 0 : 1) : k === 1 ? 2 : k === 3 ? 3 : k === 0 ? 4 : 5; };
const scr = Object.values(M.screens), lamps = [[-0.62, 0.489, -0.62], [0.62, 0.489, -0.62]];
const [nx, ny, nz] = GRID.n, N = nx * ny * nz, R = +(process.argv[2] || 96), C = 8;
const dirs = Array.from({ length: R }, (_, i) => { const y = 1 - (2 * i + 1) / R, r = Math.sqrt(1 - y * y), a = i * 2.399963; return [r * Math.cos(a) + 1e-6, y + 1e-6, r * Math.sin(a) + 1e-6]; });
const D = new Float32Array(N * C), bad = new Uint8Array(N), hits = new Float32Array(N * R * 4).fill(-1);
const pos = (i, j, k) => [GRID.min[0] + ((i + 0.5) / nx) * (GRID.max[0] - GRID.min[0]), GRID.min[1] + ((j + 0.5) / ny) * (GRID.max[1] - GRID.min[1]), GRID.min[2] + ((k + 0.5) / nz) * (GRID.max[2] - GRID.min[2])];
const t0 = Date.now(); let o = 0;
for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) {
  const [x, y, z] = pos(i, j, k); let nb2 = 0; let ins = FACETS.every((f) => x * f.nx + z * f.nz < f.d + 0.02); if (!ins) { bad[o] = 1; continue; }
  dirs.forEach(([a, b, c], q) => {
    const [t, tri, back] = cast(x, y, z, a, b, c); if (back && t < 0.25) nb2++;
    // pantallas como fuente
    for (const s of scr) { const dn = a * s.n.x + b * s.n.y + c * s.n.z; if (dn < -1e-3) { const ts = ((s.c.x - x) * s.n.x + (s.c.y - y) * s.n.y + (s.c.z - z) * s.n.z) / dn; if (ts > 0 && ts < t + 0.02) { const hx = x + a * ts - s.c.x, hy = y + b * ts - s.c.y, hz = z + c * ts - s.c.z; if (Math.abs(hx * s.u.x + hy * s.u.y + hz * s.u.z) < s.w / 2 && Math.abs(hx * s.v.x + hy * s.v.y + hz * s.v.z) < s.h / 2) D[o * C + 6] += 1 / R; } } }
    if (b > 0.02) { const tl = (0.4895 - y) / b; for (const l of lamps) if (tl > 0 && tl < t + 0.03 && Math.abs(x + a * tl - l[0]) < 0.10 && Math.abs(z + c * tl - l[2]) < 0.05) D[o * C + 7] += 3 / R; }
    if (tri < 0 || t > 6) { const p = portal(x, y, z, a, b, c); if (p >= 0) D[o * C + p] += 1 / R; }
    else { const p = portal(x, y, z, a, b, c); void p; const h = (o * R + q) * 4; hits[h] = x + a * (t - 0.05); hits[h + 1] = y + b * (t - 0.05); hits[h + 2] = z + c * (t - 0.05); hits[h + 3] = alb[tri]; }
  });
  if (nb2 > R * 0.12) bad[o] = 1;
}
console.log('primera pasada', ((Date.now() - t0) / 1000).toFixed(1), 's');
const fill = (A) => { for (let it = 0; it < 4; it++) { const nb3 = bad.slice(); let o = 0; for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) { if (!bad[o]) continue; let w = 0; const s = new Float32Array(C); for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const I2 = i + a, J = j + b, K = k + c; if (I2 < 0 || J < 0 || K < 0 || I2 >= nx || J >= ny || K >= nz) continue; const q = (K * ny + J) * nx + I2; if (bad[q]) continue; for (let e = 0; e < C; e++) s[e] += A[q * C + e]; w++; } if (w) { for (let e = 0; e < C; e++) A[o * C + e] = s[e] / w; nb3[o] = 0; } } bad.set(nb3); } };
const badKeep = bad.slice(); fill(D);
// rebotes
const samp = (A, x, y, z, out) => { const f = (v, a, n) => Math.min(n - 1.001, Math.max(0, ((v - GRID.min[a]) / (GRID.max[a] - GRID.min[a])) * n - 0.5)); const X = f(x, 0, nx), Y = f(y, 1, ny), Z = f(z, 2, nz), i = X | 0, j = Y | 0, k = Z | 0, a = X - i, b = Y - j, c = Z - k; out.fill(0); for (let q = 0; q < 8; q++) { const di = q & 1, dj = (q >> 1) & 1, dk = q >> 2, w = (di ? a : 1 - a) * (dj ? b : 1 - b) * (dk ? c : 1 - c), p = (((k + dk) * ny + j + dj) * nx + i + di) * C; for (let e = 0; e < C; e++) out[e] += A[p + e] * w; } };
let prev = D, total = D.slice(); const tmp = new Float32Array(C);
for (let b = 0; b < 2; b++) { const B = new Float32Array(N * C); for (let o = 0; o < N; o++) { if (badKeep[o]) continue; for (let q = 0; q < R; q++) { const h = (o * R + q) * 4; if (hits[h + 3] < 0) continue; samp(prev, hits[h], hits[h + 1], hits[h + 2], tmp); const al = hits[h + 3] * 1.9; for (let e = 0; e < C; e++) B[o * C + e] += (tmp[e] * al) / R; } } bad.set(badKeep); fill(B); for (let i = 0; i < total.length; i++) total[i] += B[i]; prev = B; }
const out = new Uint8Array(N * 8); const mx = new Float32Array(C); for (let o = 0; o < N; o++) for (let e = 0; e < C; e++) { const v = total[o * C + e] * (e < 6 ? 2.0 : 3.0); mx[e] = Math.max(mx[e], v); out[e < 4 ? o * 4 + e : N * 4 + o * 4 + e - 4] = Math.min(255, Math.round(v * 255)); }
fs.writeFileSync(new URL('../lib/luz-cabina.json', import.meta.url), JSON.stringify({ formato: 'gzip+base64', bytes: out.length, datos: zlib.gzipSync(out, { level: 9 }).toString('base64') })); console.log('maximos', Array.from(mx, (v) => v.toFixed(2)).join(' '), 'total', ((Date.now() - t0) / 1000).toFixed(1), 's', out.length, 'bytes');
