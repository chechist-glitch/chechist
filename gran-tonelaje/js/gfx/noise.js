// Texturas de ruido repetibles, calculadas al arrancar. Todo el juego tira de ellas.
import * as THREE from 'three';

export function rng(seed) {
  let s = seed >>> 0;
  const f = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.int = (a, b) => Math.floor(a + (b - a + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.sign = () => (f() < 0.5 ? -1 : 1);
  f.gauss = () => {
    let u = 0, v = 0;
    while (u === 0) u = f();
    while (v === 0) v = f();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.2831853 * v);
  };
  return f;
}

function permTable(seed) {
  const r = rng(seed);
  const p = new Uint8Array(512);
  const a = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  for (let i = 0; i < 512; i++) p[i] = a[i & 255];
  return p;
}

const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const GX = [1, -1, 1, -1, 1, -1, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1, -1];

export function perlin2(p, x, y, per, perY = per) {
  let xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  xi = ((xi % per) + per) % per;
  yi = ((yi % perY) + perY) % perY;
  const x1 = (xi + 1) % per, y1 = (yi + 1) % perY;
  const u = fade(xf), v = fade(yf);
  const h00 = p[p[xi] + yi] & 7, h10 = p[p[x1] + yi] & 7;
  const h01 = p[p[xi] + y1] & 7, h11 = p[p[x1] + y1] & 7;
  const a = GX[h00] * xf + GY[h00] * yf;
  const b = GX[h10] * (xf - 1) + GY[h10] * yf;
  const c = GX[h01] * xf + GY[h01] * (yf - 1);
  const d = GX[h11] * (xf - 1) + GY[h11] * (yf - 1);
  const ab = a + (b - a) * u, cd = c + (d - c) * u;
  return ab + (cd - ab) * v;
}

export function fbm2(p, x, y, per, oct, gain = 0.5) {
  let s = 0, a = 1, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * perlin2(p, x, y, per);
    n += a;
    a *= gain;
    x *= 2; y *= 2; per *= 2;
  }
  return s / n;
}

// R: fbm suave  G: filamentos  B: manchas finas  A: grano
export function makeNoise2D(size = 512) {
  const P = [permTable(11), permTable(23), permTable(37), permTable(51)];
  const d = new Uint8Array(size * size * 4);
  let k = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const a = fbm2(P[0], u * 4, v * 4, 4, 6, 0.52);
      let r = 0, amp = 1, nn = 0, f = 6;
      for (let o = 0; o < 4; o++) {
        const q = 1 - Math.abs(perlin2(P[1], u * f, v * f, f)) * 2.1;
        r += amp * q * q;
        nn += amp;
        amp *= 0.55;
        f *= 2;
      }
      const b = fbm2(P[2], u * 16, v * 16, 16, 4, 0.6);
      const c = fbm2(P[3], u * 64, v * 64, 64, 2, 0.7);
      d[k++] = Math.max(0, Math.min(255, (a * 1.15 + 0.5) * 255));
      d[k++] = Math.max(0, Math.min(255, (r / nn) * 255));
      d[k++] = Math.max(0, Math.min(255, (b * 1.2 + 0.5) * 255));
      d[k++] = Math.max(0, Math.min(255, (c * 1.1 + 0.5) * 255));
    }
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// Ruido 3D repetible para bolas de fuego, polvo y gas. R: coliflor  G: fbm  B: celdas finas  A: hebras
export function makeNoise3D(size = 64) {
  const N = size;
  const r = rng(77);
  const cells = (freq) => {
    const pts = new Float32Array(freq * freq * freq * 3);
    for (let i = 0; i < pts.length; i++) pts[i] = r();
    return (x, y, z) => {
      const fx = x * freq, fy = y * freq, fz = z * freq;
      const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
      let best = 9;
      for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const cx = (ix + i + freq) % freq, cy = (iy + j + freq) % freq, cz = (iz + k + freq) % freq;
        const o = (cx + freq * (cy + freq * cz)) * 3;
        const dx = ix + i + pts[o] - fx, dy = iy + j + pts[o + 1] - fy, dz = iz + k + pts[o + 2] - fz;
        const dd = dx * dx + dy * dy + dz * dz;
        if (dd < best) best = dd;
      }
      return Math.min(1, Math.sqrt(best));
    };
  };
  const w4 = cells(4), w8 = cells(8), w14 = cells(14);
  const P = permTable(91);
  const p3 = (x, y, z, per) => {
    let xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const xf = x - xi, yf = y - yi, zf = z - zi;
    xi %= per; yi %= per; zi %= per;
    const x1 = (xi + 1) % per, y1 = (yi + 1) % per, z1 = (zi + 1) % per;
    const u = fade(xf), v = fade(yf), w = fade(zf);
    const g = (X, Y, Z, a, b, c) => {
      const h = P[(P[(P[X] + Y) & 255] + Z) & 255] & 15;
      const uu = h < 8 ? a : b, vv = h < 4 ? b : h === 12 || h === 14 ? a : c;
      return ((h & 1) === 0 ? uu : -uu) + ((h & 2) === 0 ? vv : -vv);
    };
    const l = (a, b, t) => a + (b - a) * t;
    return l(
      l(l(g(xi, yi, zi, xf, yf, zf), g(x1, yi, zi, xf - 1, yf, zf), u), l(g(xi, y1, zi, xf, yf - 1, zf), g(x1, y1, zi, xf - 1, yf - 1, zf), u), v),
      l(l(g(xi, yi, z1, xf, yf, zf - 1), g(x1, yi, z1, xf - 1, yf, zf - 1), u), l(g(xi, y1, z1, xf, yf - 1, zf - 1), g(x1, y1, z1, xf - 1, yf - 1, zf - 1), u), v), w);
  };
  const d = new Uint8Array(N * N * N * 4);
  let k = 0;
  const C = (v) => Math.max(0, Math.min(255, v * 255));
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, w = z / N;
    const a = 1 - w4(u, v, w), b = 1 - w8(u, v, w), c = 1 - w14(u, v, w);
    const f = p3(u * 4, v * 4, w * 4, 4) * 0.55 + p3(u * 8, v * 8, w * 8, 8) * 0.28 + p3(u * 16, v * 16, w * 16, 16) * 0.17;
    const rd = 1 - Math.abs(p3(u * 6, v * 6, w * 6, 6)) * 1.9;
    d[k++] = C(a * 0.6 + b * 0.28 + c * 0.12);
    d[k++] = C(f * 0.9 + 0.5);
    d[k++] = C(c);
    d[k++] = C(rd * rd);
  }
  const t = new THREE.Data3DTexture(d, N, N, N);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

// Ruido azul aproximado (vacio y relleno barato) para tramar pasos de marcha sin que se vea el patron.
export function makeBlueNoise(size = 64) {
  const N = size * size, r = rng(5);
  const e = new Float32Array(N), rank = new Uint8Array(N), used = new Uint8Array(N);
  const R = 5, K = [];
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) K.push([x, y, Math.exp(-(x * x + y * y) / (2 * 1.7 * 1.7))]);
  for (let i = 0; i < N; i++) e[i] = r() * 0.02;
  for (let n = 0; n < N; n++) {
    let b = -1, be = 1e9;
    for (let i = 0; i < N; i++) if (!used[i] && e[i] < be) { be = e[i]; b = i; }
    used[b] = 1;
    rank[b] = Math.floor((n / N) * 256);
    const bx = b % size, by = (b / size) | 0;
    for (const [x, y, w] of K) e[((by + y + size) % size) * size + ((bx + x + size) % size)] += w;
  }
  const d = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const x = i % size, y = (i / size) | 0;
    d[i * 4] = rank[i];
    d[i * 4 + 1] = rank[((y + 23) % size) * size + ((x + 41) % size)];
    d[i * 4 + 2] = rank[((y + 47) % size) * size + ((x + 13) % size)];
    d[i * 4 + 3] = rank[((y + 9) % size) * size + ((x + 57) % size)];
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}
