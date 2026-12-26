// Textura de chapa: planchas, juntas, rejillas, tornilleria y mugre. Se repite sin costuras.
import * as THREE from 'three';
import { rng, perlin2 } from '../gfx/noise.js';

export function makePanels(size = 1024, seed = 3, o = {}) {
  const N = size, r = rng(seed);
  const H = new Float32Array(N * N), A = new Float32Array(N * N), R = new Float32Array(N * N), G = new Float32Array(N * N), W = new Uint8Array(N * N);
  const rect = (x, y, w, h, f) => {
    x |= 0; y |= 0; w |= 0; h |= 0;
    for (let j = 0; j < h; j++) {
      const o = ((y + j + N) % N) * N;
      for (let i = 0; i < w; i++) f(o + ((x + i + N) % N), i, j, w, h);
    }
  };
  const leaves = [];
  const split = (x, y, w, h, d) => {
    const big = Math.max(w, h), small = Math.min(w, h);
    if (d <= 0 || big < (o.denso ? 20 : 34) || (big < (o.denso ? 90 : 150) && r() < (o.denso ? 0.30 : 0.24) && small > (o.denso ? 10 : 20))) { leaves.push([x, y, w, h]); return; }
    const t = r.pick([0.5, 0.5, 0.33, 0.66, 0.25, 0.75, 0.42]);
    if (w > h * (0.7 + r() * 0.7)) { const a = Math.round(w * t); split(x, y, a, h, d - 1); split(x + a, y, w - a, h, d - 1); }
    else { const a = Math.round(h * t); split(x, y, w, a, d - 1); split(x, y + a, w, h - a, d - 1); }
  };
  split(0, 0, N, N, 9);
  for (const [x, y, w, h] of leaves) {
    const lv = o.denso ? r.pick([-1.4, -0.6, 0, 0.6, 1.2, 1.9, 2.6]) : r.pick([0, 0, 0, 0.25, 0.5, -0.3, 0.9]), al = r.range(-1, 1) * (r() < 0.2 ? 1 : 0.45), ro = r.range(-1, 1);
    rect(x, y, w, h, (k, i, j) => {
      const e = Math.min(i, j, w - 1 - i, h - 1 - j);
      H[k] = lv + (e === 0 ? -1.6 : e === 1 ? -0.7 : e === 2 ? 0.10 : 0);
      A[k] = al; R[k] = ro; G[k] = e < 2 ? 1 : e < 6 ? 0.35 * (1 - e / 6) : 0;
    });
    // detalles dentro de la plancha
    const q = r();
    if (w > 26 && h > 26) {
      if (q < 0.20) { // rejilla
        const v = r() < 0.5, m = 6 + (r() * 6 | 0), gw = w - m * 2, gh = h - m * 2, p = r.pick([4, 5, 6]);
        rect(x + m, y + m, gw, gh, (k, i, j) => { const s = (v ? i : j) % p; H[k] = lv + (s < p / 2 ? -1.5 : 0.2); G[k] = s < p / 2 ? 0.9 : 0.1; A[k] -= 0.25; });
      } else if (q < 0.42) { // tapa resaltada
        const m = 5 + (r() * 8 | 0);
        rect(x + m, y + m, w - m * 2, h - m * 2, (k, i, j, a, b) => { const e = Math.min(i, j, a - 1 - i, b - 1 - j); H[k] = lv + (e < 1 ? 0.2 : 0.75); G[k] = e < 1 ? 0.5 : 0; });
        const c = r() * 0.5;
        if (r() < 0.5) rect(x + w * 0.5 - 6, y + m + 4, 12, 4, (k) => { H[k] = lv + 0.2; A[k] = c + 0.6; });
      } else if (q < 0.55) { // nervios
        const v = r() < 0.5, p = r.pick([14, 18, 24]);
        rect(x + 4, y + 4, w - 8, h - 8, (k, i, j) => { const s = (v ? i : j) % p; if (s < 3) { H[k] = lv + 0.9; } else if (s === 3) G[k] = 0.4; });
      }
      // tornillos en las esquinas
      if (r() < 0.55) for (const [a, b] of [[5, 5], [w - 7, 5], [5, h - 7], [w - 7, h - 7]]) rect(x + a, y + b, 2, 2, (k) => { H[k] += 0.7; });
      if (r() < 0.18 && w > 60) { // fila de ventanillas
        const n = Math.floor((w - 16) / 7), yy = y + (h * r.range(0.3, 0.7) | 0);
        for (let i = 0; i < n; i++) { const on = r() < 0.6 ? 90 + r() * 165 : 0; rect(x + 8 + i * 7, yy, 4, 3, (k) => { W[k] = on; H[k] = lv - 0.6; G[k] = 0.3; }); }
      }
    }
  }
  // tuberias largas
  for (let n = 0; n < (o.denso ? 60 : 16); n++) {
    const v = r() < (o.denso ? 0.5 : 0.35), p = r() * N | 0, s = r() * N | 0, l = N * r.range(0.2, 0.8) | 0, w = r.pick([3, 4, 5, 7]);
    rect(v ? p : s, v ? s : p, v ? w : l, v ? l : w, (k, i, j) => { const t = ((v ? i : j) + 0.5) / w * 2 - 1; H[k] = 1.2 + 1.6 * Math.sqrt(Math.max(0, 1 - t * t)); A[k] = -0.35; G[k] = 0; });
  }
  const P = new Uint8Array(512);
  for (let i = 0; i < 256; i++) P[i] = i;
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; [P[i], P[j]] = [P[j], P[i]]; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  const a = new Uint8Array(N * N * 4), b = new Uint8Array(N * N * 4);
  const C = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = y * N + x;
    const dx = H[y * N + ((x + 1) % N)] - H[y * N + ((x - 1 + N) % N)];
    const dy = H[((y + 1) % N) * N + x] - H[((y - 1 + N) % N) * N + x];
    const u = x / N, v = y / N;
    const g1 = perlin2(P, u * 8, v * 8, 8) * 0.6 + perlin2(P, u * 24, v * 24, 24) * 0.3 + perlin2(P, u * 80, v * 80, 80) * 0.22;
    const st = perlin2(P, u * 60, v * 5, 60, 5) * 0.6;
    a[k * 4] = C(127.5 - dx * 46); a[k * 4 + 1] = C(127.5 - dy * 46);
    a[k * 4 + 2] = C(127.5 + A[k] * 60 + g1 * 42); a[k * 4 + 3] = C(127.5 + R[k] * 46 + g1 * 90);
    b[k * 4] = C(255 - G[k] * 190); b[k * 4 + 1] = W[k]; b[k * 4 + 2] = C(127.5 + (g1 + st) * 130); b[k * 4 + 3] = C(127.5 + H[k] * 40);
  }
  const mk = (d) => {
    const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true; t.anisotropy = 16; t.needsUpdate = true;
    return t;
  };
  return { a: mk(a), b: mk(b) };
}
