// COLOSO: portacontenedores de 3 km. Cientos de miles de contenedores entre porticos, gruas, castillo a popa.
import { Kit, turret, mix, MIXES, LUZ, V, X, Y, Z, NX, NY, NZ, M, I, BIG, MED, SMALL } from './kit.js';

// 0 rojo minio 1 gris acero 2 casco azul noche 3 rojo aviso 4 ocre tuberia 5 verde tuberia 6 amarillo seguridad 7 blanco castillo 8 negro 9 acento
export const PAL_COLOSO = [[0.260, 0.062, 0.040], [0.230, 0.238, 0.245], [0.050, 0.085, 0.130], [0.460, 0.040, 0.022], [0.330, 0.200, 0.070], [0.080, 0.170, 0.115], [0.560, 0.330, 0.035], [0.560, 0.540, 0.490], [0.020, 0.021, 0.024], [0.080, 0.180, 0.260]];
const SEC = [[-15.0, 0.30, 0.45, 0.30, 0.10, 0.95, 0.55, -0.60, -1.60, -2.30], [-13.6, 1.35, 1.60, 0.90, 0.35, 0.66, 0.34, -0.80, -1.90, -2.60], [-11.5, 2.35, 2.62, 1.90, 0.90, 0.26, 0.02, -0.95, -2.05, -2.75], [-8.5, 2.85, 3.06, 2.60, 1.60, 0.0, -0.22, -1.00, -2.10, -2.82], [8.0, 2.85, 3.06, 2.60, 1.60, 0.0, -0.22, -1.00, -2.10, -2.82], [11.0, 2.75, 2.96, 2.45, 1.45, 0.0, -0.22, -1.00, -2.05, -2.66], [12.4, 2.45, 2.70, 2.15, 1.20, -0.08, -0.30, -0.95, -1.80, -2.30]];
const sec = (S, z) => { let i = 0; while (i < S.length - 2 && z > S[i + 1][0]) i++; const t = (z - S[i][0]) / (S[i + 1][0] - S[i][0]); return S[i].map((v, k) => v + (S[i + 1][k] - v) * t); };
export const ring10 = (S, z) => { const [, d, w, b, k, y0, y1, y2, y3, y4] = sec(S, z); return [V(d, y0, z), V(-d, y0, z), V(-w, y1, z), V(-w, y2, z), V(-b, y3, z), V(-k, y4, z), V(k, y4, z), V(b, y3, z), V(w, y2, z), V(w, y1, z)]; };
// cuadro de una cara del casco entre z0 y z1 y entre t0 y t1
export const face = (S, f, z0, z1, t0, t1) => { const a = ring10(S, z0), b = ring10(S, z1), g = (f + 1) % 10; return [mix(a[f], a[g], t0), mix(a[f], a[g], t1), mix(b[f], b[g], t1), mix(b[f], b[g], t0)]; };

export function skin(k, S, zs, spec) { // forra el casco: spec[cara] = opciones de chapado
  for (let i = 0; i < zs.length - 1; i++) for (const f in spec) { const o = spec[f]; if (!o) continue; const [a, b] = o.tr || [0, 1]; k.plating(face(S, +f, zs[i], zs[i + 1], a, b), o); }
}
export function sponson(k, x, y, z, s, sz) { // plataforma lateral con torreta doble
  const H = k.H, q = sz, X0 = x, X1 = x + s * 0.60 * q; k.block((X0 + X1) / 2, y - 0.17 * q, z, 0.60 * q, 0.34 * q, 1.12 * q, { paint: 1, alt: [1, 2, 6], max: 0.34 * q, faces: s > 0 ? 'XyYzZ' : 'xyYzZ', gd: 0.3 }); H.c = MED;
  for (const g of [-0.42, 0, 0.42]) { const d = V(s * 0.72, 0.69, 0).normalize(); H.obox(V(x + s * 0.22 * q, y - 0.56 * q, z + g * q), d, Z, V().crossVectors(d, Z), 0.36 * q, 0.035 * q, 0.045 * q, I(M.CHAPA, 1, 0.45), 0.008); } k.bundle([V(x + s * 0.05, y - 0.42 * q, z - 0.5 * q), V(x + s * 0.50 * q, y - 0.42 * q, z - 0.5 * q), V(x + s * 0.50 * q, y - 0.42 * q, z + 0.5 * q), V(x + s * 0.05, y - 0.42 * q, z + 0.5 * q)], Y, 3, 0.045 * q, 0.016 * q);
  k.rail(V(X1, y, z - 0.52 * q), V(X1, y, z + 0.52 * q), Y); H.c = BIG; H.lathe(V(x + s * 0.28 * q, y - 0.01, z), Y, [[0.27 * q, 0], [0.27 * q, 0.035], [0.25 * q, 0.045]], 36, I(M.METAL, 0, 0.4)); H.c = MED;
  k.turrets.push({ p: V(x + s * 0.28 * q, y + 0.03, z), s: 0.46 * q, n: 2, yaw: s > 0 ? -Math.PI / 2 : Math.PI / 2, side: s, L: 1.9 }); k.lamp(V(x + s * 0.12, y + 0.12, z + 0.45 * q), LUZ.AMBAR, 0.03, { R: 1.0, k: 1.6 }); k.beacon(V(X1, y - 0.30 * q, z + 0.56 * q), LUZ.ROJA, 0.03, 0.6); for (const g of [-1, 1]) k.text(g > 0 ? 'T-' + ((z * 10) | 0) : 'PELIGRO', V(X1 + s * 0.006, y - 0.17 * q, z + g * 0.3 * q), s > 0 ? NZ : Z, Y, 0.07, { n: V(s, 0, 0), ink: g > 0 ? 0 : 1 });
}
export function dock(k, x, y, z, s, w, h) { // muelle iluminado en el costado
  const H = k.H, F = { c: V(x, y, z), u: s > 0 ? NZ : Z, v: Y, n: s > 0 ? X : NX }; for (const [dy, hh] of [[h / 2 + 0.07, 0.14], [-h / 2 - 0.07, 0.14]]) k.block(x + s * 0.13, y + dy, z, 0.28, hh, w + 0.30, { paint: 6, alt: [1, 6], max: 0.26, t: 0.018, faces: s > 0 ? 'XyYzZ' : 'xyYzZ' }); for (const g of [-1, 1]) k.block(x + s * 0.13, y, z + g * (w / 2 + 0.075), 0.28, h, 0.15, { paint: 1, max: 0.2, t: 0.018, faces: s > 0 ? 'XzZ' : 'xzZ' }); H.c = MED; k.gq(F, 0, 0, 0.012, w * 0.99, h * 0.98, LUZ.FRIA, 0.17);
  for (let i = 0; i < 7; i++) k.bx(F, -w / 2 + ((i + 0.5) / 7) * w, 0, 0.012, 0.022, h, 0.09, I(M.MECA, 0, 0.5)); for (const q of [-1, 1]) k.gq(F, 0, q * h * 0.44, 0.10, w * 0.96, 0.018, LUZ.BLANCA, 0.62); for (let i = 0; i < 9; i++) k.piece({ ...F, c: k.at(F, k.r.range(-0.42, 0.42) * w, -h * 0.40, 0.02) }, 0.05, 0.10, k.r.int(0, 11));
  k.lamp(k.at(F, 0, 0, 0.30), LUZ.FRIA, 0.20, { n: F.n, R: 1.7, k: 2.0 }); for (const q of [-1, 1]) k.beacon(k.at(F, (q * (w + 0.22)) / 2, h / 2 + 0.14, 0.27), q < 0 ? LUZ.ROJA : LUZ.VERDE, 0.04, 0.7); H.c = MED; k.catwalk(k.at(F, -w / 2 - 0.4, -h / 2 - 0.15, 0.05), k.at(F, w / 2 + 0.4, -h / 2 - 0.15, 0.05), Y, 0.09, s > 0 ? 1 : 2);
}

export function buildColoso(seed = 88) {
  const k = new Kit(seed, -15.4, 15.2, 12), H = k.H, r = k.r, S = SEC;
  // casco base
  H.c = BIG; H.loft(S.map((s) => ring10(S, s[0])), I(M.MECA, 0, 0.32));
  const zs = [-14.6, -13.2, -11.6, -10, -8.4, -6.8, -5.2, -3.6, -2, -0.4, 1.2, 2.8, 4.4, 6, 7.6, 9.2, 10.8, 12.3];
  const alto = { paint: 2, alt: [2, 1, 9], max: 0.72, t: 0.05, mix: MIXES.casco, gd: 0.18, gn: 22 }, bajo = { paint: 0, alt: [0, 0, 1], max: 0.85, t: 0.045, mix: MIXES.liso, gd: 0.12 };
  skin(k, S, zs, { 1: { ...alto, max: 0.5 }, 9: { ...alto, max: 0.5 }, 2: alto, 8: alto, 3: { ...bajo, max: 0.75 }, 7: { ...bajo, max: 0.75 }, 4: bajo, 6: bajo, 5: { ...bajo, mix: MIXES.tripas, max: 0.9 } });
  // cuadernas exteriores: el ritmo del casco
  for (let z = -10.8; z < 11.4; z += 0.8) { const q = ring10(S, z); for (const [a, b, w] of [[2, 3, 0.10], [3, 4, 0.09], [9, 8, 0.10], [8, 7, 0.09]]) { const A = q[a], B = q[b], d = V().subVectors(B, A), l = d.length(); d.normalize(); const n = V().crossVectors(d, Z).multiplyScalar(A.x < 0 ? 1 : -1).normalize(); if (n.x * A.x < 0) n.negate(); H.c = BIG; H.obox(mix(A, B, 0.5).addScaledVector(n, 0.055), d, V().crossVectors(n, d), n, l / 2 + 0.03, w / 2, 0.075, I(M.CHAPA, a === 2 || a === 9 ? 2 : 0, 0.55), 0.018); } H.c = MED; }
  // cinturon tecnico a media altura: tuberias, pasarela y luces
  for (const s of [-1, 1]) {
    const x = s * 3.06; k.piperack(V(x + s * 0.13, -0.62, -9.6), V(x + s * 0.13, -0.62, 9.8), V(s, 0, 0), 0.42, 6, 0.032); k.catwalk(V(x + s * 0.24, -0.30, -9.6), V(x + s * 0.24, -0.30, 9.8), Y, 0.10, s > 0 ? 1 : 2);
    for (let z = -9.2; z < 9.6; z += 1.6) k.flood(V(x + s * 0.20, -0.18, z), V(s * 0.45, -1, 0.1), z % 3.2 < 1.6 ? LUZ.CALIDA : LUZ.BLANCA, 1.7, 0.42, 0.8);
    for (const z of [-7.2, 0.8, 7.0]) dock(k, x + s * 0.02, -1.62 + 0.12, z, s, 1.25, 0.42);
    for (const z of [-8.8, -4.8, -0.8, 3.2, 8.6]) sponson(k, s * 3.04, -0.06, z, s, 1.15);
    k.text('COLOSO', V(s * 3.16, -0.62, -10.55 + (s > 0 ? 0 : 0)), s > 0 ? NZ : Z, Y, 0.62, { w: 900, off: 0.04, n: V(s, 0, 0) });
  }
  // cubierta
  k.plating([V(-2.85, 0, 8.0), V(2.85, 0, 8.0), V(2.85, 0, -8.5), V(-2.85, 0, -8.5)], { paint: 1, max: 1.0, t: 0.02, mix: MIXES.cubierta, gd: 0.1 });
  for (let i = 0; i < 3; i++) { const z0 = -14.6 + i * 2.05; k.plating(face(S, 0, z0, Math.min(-8.5, z0 + 2.05), 0.02, 0.98), { paint: 1, alt: [1, 2, 6], max: 0.55, t: 0.04, mix: MIXES.cubierta, gd: 0.45, gn: 40 }); }
  // pilas de contenedores
  const CX = 0.05, CY = 0.0545, CZ = 0.25, bays = 8, z0 = -10.75 + 0.25; H.c = BIG;
  for (let b = 0; b < bays; b++) {
    const zb = z0 + b * 2.0, base = r.int(20, 36); let prev = base;
    for (let row = 0; row < 3; row++) { const nz = [3, 2, 2][row], zz = zb + [0, 3, 5][row] * CZ; for (let c = -52; c < 52; c += r.pick([2, 2, 4, 4, 6])) { const w = Math.min(r.pick([2, 4, 4, 6]), 52 - c); let n = Math.round(prev * 0.45 + base * 0.55 + r.range(-7, 7)); prev = n; if (r() < 0.05) n = r.int(2, 9); if (zb < -9.6) n = Math.min(n, 22 + (c + 52) % 5); n = Math.max(1, Math.min(42, n)); const x0 = c * CX, x1 = (c + w) * CX, y1 = n * CY; H.quad(V(x0, y1, zz + nz * CZ), V(x1, y1, zz + nz * CZ), V(x1, y1, zz), V(x0, y1, zz), I(M.CONT, 0, 0.5)); H.quad(V(x1, 0, zz + nz * CZ), V(x1, 0, zz), V(x1, y1, zz), V(x1, y1, zz + nz * CZ), I(M.CONT, 0, 0.5)); H.quad(V(x0, 0, zz), V(x0, 0, zz + nz * CZ), V(x0, y1, zz + nz * CZ), V(x0, y1, zz), I(M.CONT, 0, 0.5)); H.quad(V(x0, 0, zz + nz * CZ), V(x1, 0, zz + nz * CZ), V(x1, y1, zz + nz * CZ), V(x0, y1, zz + nz * CZ), I(M.CONT, 0, 0.5)); H.quad(V(x1, 0, zz), V(x0, 0, zz), V(x0, y1, zz), V(x1, y1, zz), I(M.CONT, 0, 0.5)); c += w - r.pick([2, 2, 4, 4, 6]) > 0 ? 0 : 0; } }
  }
  // porticos de trinca entre pilas
  for (let b = 0; b <= bays; b++) {
    const z = z0 + b * 2.0 - 0.125, h = 2.35; H.c = BIG;
    for (const s of [-1, 1]) { k.block(s * 2.76, h / 2, z, 0.22, h, 0.22, { paint: 1, alt: [1, 6], max: 0.32, asp: 0.5, t: 0.018, faces: 'xXzZ', gd: 0.35, gn: 50 }); H.c = BIG; k.ladder(V(s * 2.86, 0.05, z), V(s * 2.86, h, z), V(s, 0, 0), 0.03); }
    for (let x = -2.1; x <= 2.11; x += 0.70) H.box(x, h / 2, z, 0.075, h, 0.11, I(M.CHAPA, 1, 0.45), 0.01); H.c = MED;
    k.truss(V(-2.8, h + 0.08, z), V(2.8, h + 0.08, z), Y, 0.17, 0.20, 0.24, 0.020, I(M.CHAPA, 6, 0.50)); for (const y of [0.78, 1.56, h + 0.20]) k.catwalk(V(-2.7, y, z), V(2.7, y, z), Y, 0.15, 3);
    for (let i = 0; i < 6; i++) { const x = -2.3 + i * 0.92; k.flood(V(x, h + 0.16, z - 0.11), V(0, -0.8, -0.62), i % 3 === 1 ? LUZ.FRIA : LUZ.CALIDA, 2.0, 0.40, 0.75); if (i % 2) k.flood(V(x, h + 0.16, z + 0.11), V(0, -0.8, 0.62), LUZ.CALIDA, 1.8, 0.40, 0.6); }
    for (const s of [-1, 1]) k.beacon(V(s * 2.80, h + 0.30, z), LUZ.ROJA, 0.045, 0.4);
  }
  // gruas portico
  for (const z of [-7.45, -1.45, 4.55]) {
    const y = 3.35, i = I(M.CHAPA, 6, 0.6); H.c = BIG; for (const s of [-1, 1]) { for (const q of [-0.42, 0.42]) { H.box(s * 2.98, y / 2 + 0.08, z + q, 0.15, y, 0.15, i, 0.02); k.ladder(V(s * 3.07, 0.2, z + q), V(s * 3.07, y, z + q), V(s, 0, 0)); } k.block(s * 2.98, 0.15, z, 0.30, 0.22, 1.30, { paint: 1, alt: [1, 6], max: 0.3, t: 0.02, faces: 'xXYzZ' }); H.c = BIG; H.box(s * 2.98, y * 0.55, z, 0.10, 0.12, 0.80, i, 0.02); H.obox(V(s * 2.98, y * 0.76, z), V(0, 0.62, 0.78).normalize(), X, V(0, 0.62, 0.78).normalize().cross(X), 0.68, 0.035, 0.035, i); for (let w = 0; w < 6; w++) H.cyl(V(s * 2.90, 0.07, z - 0.5 + w * 0.2), V(s * 3.06, 0.07, z - 0.5 + w * 0.2), 0.06, 0.06, 12, I(M.METAL, 0, 0.4), true, true); }
    H.c = MED; for (const q of [-0.30, 0.30]) k.truss(V(-3.9, y + 0.16, z + q), V(3.9, y + 0.16, z + q), Y, 0.20, 0.34, 0.34, 0.026, i); k.catwalk(V(-3.9, y + 0.36, z), V(3.9, y + 0.36, z), Y, 0.22, 3);
    const tx = r.range(-1.8, 1.8); H.c = BIG; k.block(tx, y + 0.02, z, 0.74, 0.24, 0.88, { paint: 1, alt: [1, 6], max: 0.3, t: 0.02, gd: 0.5 }); H.c = BIG; H.box(tx + 0.44, y - 0.20, z + 0.12, 0.22, 0.24, 0.24, I(M.CHAPA, 7, 0.6), 0.02); k.wins({ c: V(tx + 0.44, y - 0.18, z - 0.002), u: NX, v: Y, n: NZ }, 0.18, 0.12, 0.06, 0.12, 1, { sx: 0.8, sy: 0.7 }); const hy = 2.62; for (const a of [-0.2, 0.2]) for (const b of [-0.3, 0.3]) H.cyl(V(tx + a, hy, z + b), V(tx + a * 0.8, y, z + b * 0.8), 0.006, 0.006, 5, I(M.METAL, 0, 0.4)); H.box(tx, hy - 0.02, z, 0.45, 0.05, 0.80, i, 0.01); H.box(tx, hy - 0.215, z, 0.40, 0.327, 0.75, I(M.CONT, 0, 0.5));
    for (const x of [-3.0, -1.0, 1.0, 3.0]) k.flood(V(x, y - 0.02, z), V(0.12 * Math.sign(x), -1, 0.05), LUZ.BLANCA, 2.8, 0.36, 1.25); for (const s of [-1, 1]) for (const q of [-0.3, 0.3]) k.beacon(V(s * 3.94, y + 0.36, z + q), LUZ.ROJA, 0.05, 0.9);
  }
  // castillo
  {
    const w = 5.3, d = 1.35, zc = 7.15, lv = 11, lh = 0.40; H.c = BIG;
    for (let i = 0; i < lv; i++) { const y = i * lh, ww = w - (i > 7 ? 0.5 : 0), dd = d - (i > 7 ? 0.2 : 0); H.box(0, y + lh / 2, zc, ww, lh, dd, I(M.CHAPA, 7, 0.55)); H.box(0, y + lh, zc, ww + 0.20, 0.035, dd + 0.22, I(M.CHAPA, 1, 0.5), 0.006); for (const [c, u, n, l] of [[V(0, y + lh * 0.52, zc - dd / 2), NX, NZ, ww], [V(0, y + lh * 0.52, zc + dd / 2), X, Z, ww], [V(ww / 2, y + lh * 0.52, zc), NZ, X, dd], [V(-ww / 2, y + lh * 0.52, zc), Z, NX, dd]]) { const F = { c, u, v: Y, n, w: l, h: lh }; k.wins(F, l - 0.12, lh * 0.70, 0.052, 0.078, 0.55, { sx: 0.55, sy: 0.50 }); H.c = SMALL; k.rail(k.at(F, -l / 2, -lh * 0.02 + lh * 0.02 + lh * 0.0 - lh * 0.48 + 0.02, 0.10), k.at(F, l / 2, -lh * 0.48 + 0.02, 0.10), Y, 0.04, 0.09); H.c = BIG; } }
    for (const x of [-2.3, -1.15, 0, 1.15, 2.3]) { H.box(x, 2.0, zc - d / 2 - 0.06, 0.12, 4.0, 0.10, I(M.CHAPA, 1, 0.5), 0.02); H.box(x, 2.0, zc + d / 2 + 0.06, 0.12, 4.0, 0.10, I(M.CHAPA, 1, 0.5), 0.02); }
    const yb = lv * lh; H.box(0, yb + 0.20, zc - 0.10, 6.9, 0.42, 0.95, I(M.CHAPA, 7, 0.65), 0.04); H.box(0, yb + 0.44, zc - 0.10, 7.05, 0.05, 1.08, I(M.CHAPA, 1, 0.5), 0.01); k.wins({ c: V(0, yb + 0.24, zc - 0.577), u: NX, v: Y, n: NZ }, 6.7, 0.17, 0.10, 0.17, 1.6, { sx: 0.80, sy: 0.80, k: 1.1 }); k.wins({ c: V(0, yb + 0.24, zc + 0.377), u: X, v: Y, n: Z }, 6.7, 0.17, 0.10, 0.17, 0.6, { sx: 0.80, sy: 0.80 }); for (const s of [-1, 1]) { k.wins({ c: V(s * 3.452, yb + 0.24, zc - 0.1), u: s > 0 ? NZ : Z, v: Y, n: V(s, 0, 0) }, 0.8, 0.17, 0.10, 0.17, 1.6, { sx: 0.8, sy: 0.8 }); for (const q of [2.75, 3.15]) H.obox(V(s * q, yb - 0.22, zc - 0.1), V(s * 0.6, 0.8, 0).normalize(), Z, V().crossVectors(V(s * 0.6, 0.8, 0).normalize(), Z), 0.32, 0.05, 0.04, I(M.CHAPA, 1, 0.5)); }
    k.greebles({ c: V(0, yb + 0.465, zc), u: X, v: NZ, n: Y, w: 6.4, h: 0.8 }, 60, 1.4, 0.16); k.antennas({ c: V(0, yb + 0.465, zc + 0.1), u: X, v: NZ, n: Y, w: 5.6, h: 0.5 }, 16, 1.3); k.dish(k.F(V(-1.9, yb + 0.46, zc), Y, NZ), 0.42, 0.7); k.dish(k.F(V(2.2, yb + 0.46, zc + 0.1), Y, X), 0.32, 0.5); k.truss(V(0, yb + 0.46, zc), V(0, yb + 2.0, zc), Z, 0.22, 0.22, 0.22, 0.016, I(M.CHAPA, 1, 0.5)); k.beacon(V(0, yb + 2.06, zc), LUZ.ROJA, 0.09, 0.3);
    k.text('COLOSO', V(0, 3.05, zc - d / 2 - 0.125), NX, Y, 0.40, { w: 900, n: NZ }); for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const y = 1.1 + i * 0.0, z = zc - 0.4 + i * 0.4; k.vessel(V(s * 2.86, y + 0.55, z - 0.15), V(s * 2.86, y + 0.55, z + 0.15), 0.085, 14, 3, 1); H.box(s * 2.80, y + 0.42, z, 0.18, 0.02, 0.30, I(M.CHAPA, 1, 0.5)); }
  }
  // chimeneas, depositos y radiadores
  for (const s of [-1, 1]) { const x = s * 1.25; H.c = BIG; H.prism([[-0.42, -0.65], [0.42, -0.65], [0.55, -0.2], [0.55, 0.4], [0.35, 0.65], [-0.35, 0.65], [-0.55, 0.4], [-0.55, -0.2]], V(x, 0, 9.25), X, NZ, Y, 3.0, I(M.CHAPA, 9, 0.5), 0.06); H.c = MED; for (const y of [0.9, 1.7, 2.5]) H.prism([[-0.46, -0.69], [0.46, -0.69], [0.59, -0.22], [0.59, 0.42], [0.38, 0.69], [-0.38, 0.69], [-0.59, 0.42], [-0.59, -0.22]], V(x, y, 9.25), X, NZ, Y, 0.07, I(M.CHAPA, 1, 0.55), 0.01); for (let i = 0; i < 4; i++) { const p = V(x + (i % 2 ? 0.2 : -0.2), 3.0, 9.05 + (i > 1 ? 0.4 : 0)); H.lathe(p, Y, [[0.15, 0], [0.15, 0.38], [0.12, 0.38], [0.11, 0.05], [0, 0.05]].map(([a, b], q) => [a, b, q > 2 ? I(M.CALOR, 0, 0.5, 0, 0.8) : I(M.METAL, 0, 0.4)]), 18, I(M.METAL, 0, 0.4)); k.vents.push(p.clone().add(V(0, 0.4, 0))); } for (let i = 0; i < 3; i++) k.vessel(V(s * 2.35, 0.28 + i * 0.5, 8.5), V(s * 2.35, 0.28 + i * 0.5, 10.4), 0.23, 20, [7, 1, 4][i], 5); k.radiator({ c: V(s * 3.0, 1.35, 10.2), u: s > 0 ? NZ : Z, v: Y, n: V(s, 0, 0) }, 2.4, 2.3, 34, 0.52); H.box(s * 2.9, 1.35, 10.2, 0.14, 2.4, 2.5, I(M.CHAPA, 1, 0.45), 0.03); }
  k.plating([V(-2.7, 0.0, 11.6), V(2.7, 0.0, 11.6), V(2.7, 0.0, 8.0), V(-2.7, 0.0, 8.0)], { paint: 1, alt: [1, 4, 5], max: 0.6, t: 0.05, mix: MIXES.tripas, gd: 0.8, gn: 60 }); k.greebles({ c: V(0, 0.05, 10.6), u: X, v: NZ, n: Y, w: 3.6, h: 1.8 }, 160, 2.2, 0.5);
  // bloque de motores
  H.c = BIG; H.box(0, -1.20, 12.35, 6.5, 3.3, 1.5, I(M.MECA, 0, 0.35), 0.10); for (const [c, u, n, w, h] of [[V(0, 0.45, 12.35), X, Y, 6.3, 1.35], [V(3.25, -1.2, 12.35), NZ, X, 1.35, 3.1], [V(-3.25, -1.2, 12.35), Z, NX, 1.35, 3.1]]) { const F = { c, u, v: V().crossVectors(n, u), n }; k.plating([k.at(F, -w / 2, -h / 2), k.at(F, w / 2, -h / 2), k.at(F, w / 2, h / 2), k.at(F, -w / 2, h / 2)], { paint: 1, alt: [1, 2, 6], max: 0.55, t: 0.07, mix: MIXES.casco, gd: 0.4 }); }
  k.greebles({ c: V(0, -1.2, 13.11), u: X, v: Y, n: Z, w: 6.2, h: 3.0 }, 420, 1.7, 0.30);
  for (const x of [-2.05, 0, 2.05]) k.nozzle(V(x, -1.45, 13.35), 0.93, 1.55, 1); for (const x of [-2.75, -1.02, 1.02, 2.75]) k.nozzle(V(x, 0.02, 13.25), 0.36, 0.7, 6);
  // proa: torreta principal, anclas, sensores
  k.turrets.push({ p: V(0, 0.46, -12.4), s: 0.95, n: 3, yaw: 0, main: true, L: 1.7 }); H.lathe(V(0, 0.1, -12.4), Y, [[0.80, 0], [0.80, 0.30], [0.74, 0.36], [0, 0.36]], 40, I(M.CHAPA, 1, 0.5));
  for (const s of [-1, 1]) { k.silo(k.F(V(s * 1.45, 0.24, -11.0), Y, X), 4, 5, 0.17, s); k.flood(V(s * 1.0, 0.95, -13.9), V(s * 0.1, -0.05, -1), LUZ.BLANCA, 7.0, 0.17, 2.2); k.rail(V(s * 1.30, 0.70, -13.6), V(s * 2.30, 0.30, -11.5), Y); H.c = BIG; H.box(s * 1.72, -0.55, -13.35, 0.30, 0.5, 0.4, I(M.METAL, 0, 0.35), 0.05); H.torus(V(s * 1.78, -0.95, -13.4), X, 0.16, 0.05, 20, 8, I(M.METAL, 0, 0.35)); H.c = MED; }
  k.truss(V(0, 0.95, -14.6), V(0, 2.4, -14.4), Z, 0.16, 0.16, 0.18, 0.014, I(M.CHAPA, 1, 0.5)); k.beacon(V(0, 2.46, -14.4), LUZ.ROJA, 0.08, 0.5);
  for (let b = 1; b < bays; b += 3) for (const s of [-1, 1]) k.silo(k.F(V(s * 1.4, 2.62, z0 + b * 2.0 - 0.125), Y, X), 6, 2, 0.15, s);
  for (const s of [-1, 1]) for (let z = -13.0; z < 12; z += 0.62) { const d = ring10(S, z)[s > 0 ? 0 : 1]; k.lamp(V(d.x - s * 0.02, d.y + 0.05, z), LUZ.AMBAR, 0.022, { b: 0, R: 0.35, k: 0.6 }); }
  k.info = { name: 'COLOSO', pal: PAL_COLOSO, bridge: V(0, 4.72, 6.35), engZ: 13.2, bow: [V(1.6, 0.35, -13.7), V(-1.6, 0.35, -13.7), V(0.5, -0.6, -15), V(-0.5, -0.6, -15), V(2.6, 0.0, -11.5), V(-2.6, 0.0, -11.5)], ext: V(3.4, 3.1, 15), plume: 0x5aa2ff, half: 3.3 };
  return k;
}
void turret; void NY; void SMALL;
