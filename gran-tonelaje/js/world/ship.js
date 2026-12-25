// Destructores de carreras: 2 km de chapa con morro de parrilla, faros, cubierta de cañones, escapes y aleron radiador.
// 1 unidad = 100 m. La proa mira a -Z.
import * as THREE from 'three';
import { Builder, V } from './build.js';
import { hullMaterial, glowMaterial, shared } from './hullmat.js';
import { rng } from '../gfx/noise.js';

const HULL = 0, MECH = 0.5, METAL = 1;
const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;

const SHAPES = {
  // z, semiancho cubierta, semiancho maximo, semiancho quilla, y cubierta, y hombro, y pantoque, y quilla
  ariete: [
    [-12.0, 1.10, 1.42, 0.95, 0.40, 0.06, -0.40, -0.82], [-11.2, 1.28, 1.70, 1.10, 0.62, 0.20, -0.45, -1.00],
    [-8.0, 1.52, 2.10, 1.35, 0.80, 0.30, -0.48, -1.16], [-2.0, 1.72, 2.42, 1.55, 0.95, 0.38, -0.52, -1.30],
    [3.0, 1.80, 2.55, 1.65, 1.02, 0.42, -0.52, -1.36], [7.4, 1.72, 2.45, 1.58, 0.98, 0.40, -0.50, -1.30], [8.7, 1.42, 2.02, 1.30, 0.80, 0.30, -0.40, -1.04],
  ],
  hacha: [
    [-13.0, 0.42, 0.62, 0.34, 0.62, 0.10, -0.70, -1.55], [-12.2, 0.55, 0.88, 0.50, 0.86, 0.22, -0.80, -1.80],
    [-8.5, 1.00, 1.45, 0.85, 1.00, 0.34, -0.66, -1.62], [-4.0, 1.20, 1.90, 1.10, 1.06, 0.40, -0.55, -1.40],
    [2.0, 1.45, 2.35, 1.40, 1.10, 0.42, -0.55, -1.36], [7.2, 1.55, 2.50, 1.45, 1.05, 0.40, -0.52, -1.30], [8.7, 1.25, 2.05, 1.20, 0.84, 0.30, -0.42, -1.05],
  ],
  yunque: [
    [-10.6, 1.65, 2.05, 1.35, 0.72, 0.26, -0.52, -1.10], [-10.0, 1.90, 2.35, 1.55, 0.98, 0.42, -0.58, -1.32],
    [-6.5, 1.95, 2.55, 1.60, 1.08, 0.46, -0.60, -1.42], [-5.6, 1.45, 1.95, 1.25, 0.92, 0.36, -0.50, -1.22],
    [1.0, 1.55, 2.15, 1.35, 1.00, 0.40, -0.52, -1.30], [2.2, 1.95, 2.75, 1.75, 1.16, 0.48, -0.60, -1.50], [7.6, 1.90, 2.70, 1.70, 1.12, 0.46, -0.58, -1.46], [8.7, 1.55, 2.20, 1.40, 0.90, 0.34, -0.45, -1.16],
  ],
};

export function buildShip(o) {
  const r = rng(o.seed), B = new Builder(200000), L = new Builder(60000);
  const S = SHAPES[o.shape || 'ariete'];
  const out = { lamps: [], guns: [], engines: [], stacks: [], bow: [], turrets: [], z0: S[0][0], z1: S[S.length - 1][0] };
  const sec = (z) => {
    let i = 0;
    while (i < S.length - 2 && z > S[i + 1][0]) i++;
    const t = (z - S[i][0]) / (S[i + 1][0] - S[i][0]);
    return S[i].map((v, k) => lerp(v, S[i + 1][k], t));
  };
  const ring = (z) => {
    const [, a, w, b, y0, y1, y2, y3] = sec(z);
    return [V(a, y0, z), V(-a, y0, z), V(-w, y1, z), V(-w, y2, z), V(-b, y3, z), V(b, y3, z), V(w, y2, z), V(w, y1, z)];
  };
  const at = (f, z, t) => { const q = ring(z); return q[f].lerp(q[(f + 1) % 8], t); };
  const normalOf = (q) => V().subVectors(q[1], q[0]).cross(V().subVectors(q[3], q[0])).normalize();
  const lamp = (p, c, s, b = -1) => out.lamps.push({ p: [p.x, p.y, p.z], c, s, b });

  // cuerpo base, oscuro: es lo que asoma por las juntas
  B.loft(S.map((s) => ring(s[0])), [0.45, 0, 0, MECH]);

  // chatarra util: cajas, conductos, cupulas
  const greeble = (q, n, count, k = 1, mech = 0.6) => {
    const U = V().subVectors(q[3], q[0]), lz = U.length(); U.normalize();
    const W = V().subVectors(q[1], q[0]), lt = W.length(); W.normalize();
    const vv = V().crossVectors(n, U).normalize();
    for (let i = 0; i < count; i++) {
      const s = r.range(0.06, 0.94), t = r.range(0.06, 0.94);
      const p = V().copy(q[0]).addScaledVector(U, s * lz).addScaledVector(W, t * lt);
      const e = Math.min(s, 1 - s) * lz, g = Math.min(t, 1 - t) * lt;
      const ty = r();
      const info = [r.range(0.25, 0.85), 0, 0, r() < mech ? MECH : HULL];
      if (ty < 0.16) { // conducto largo
        const a = Math.min(e, r.range(0.10, 0.5) * k), rad = r.range(0.006, 0.016) * k;
        const m = V().copy(p).addScaledVector(n, rad * 1.3);
        B.cyl(V().copy(m).addScaledVector(U, -a), V().copy(m).addScaledVector(U, a), rad, rad, 6, [r.range(0.3, 0.9), 0, 0, r() < 0.4 ? METAL : MECH]);
      } else if (ty < 0.22) {
        const rad = Math.min(e, g, r.range(0.02, 0.06) * k), h = r.range(0.015, 0.06) * k;
        B.cyl(p, V().copy(p).addScaledVector(n, h), rad, rad * r.range(0.6, 1), 10, info);
      } else {
        const a = Math.min(e, r.range(0.010, 0.085) * k), b = Math.min(g, r.range(0.010, 0.060) * k), h = r.range(0.008, 0.055) * k * (r() < 0.08 ? 2.4 : 1);
        B.obox(V().copy(p).addScaledVector(n, h * 0.5), U, vv.clone().negate(), n, a, b, h * 0.5, info, true);
        if (r() < 0.16) B.obox(V().copy(p).addScaledVector(n, h + 0.008 * k), U, vv.clone().negate(), n, a * 0.6, b * 0.5, 0.008 * k, info, true);
      }
    }
  };

  // recubre un paño con planchas de blindaje partidas al azar
  const cover = (f, z0, z1, t0, t1, op, d = 0) => {
    const zm = (z0 + z1) / 2, lt = at(f, zm, t0).distanceTo(at(f, zm, t1)), lz = z1 - z0;
    if (d < 8 && (lz > op.max * (1.0 + r() * 1.1) || lt > op.max * (0.6 + r() * 0.6))) {
      if (lz * 0.7 > lt) { const k = lerp(z0, z1, r.pick([0.5, 0.4, 0.6, 0.34, 0.66])); cover(f, z0, k, t0, t1, op, d + 1); cover(f, k, z1, t0, t1, op, d + 1); }
      else { const k = lerp(t0, t1, r.pick([0.5, 0.5, 0.38, 0.62])); cover(f, z0, z1, t0, k, op, d + 1); cover(f, z0, z1, k, t1, op, d + 1); }
      return;
    }
    const g = op.gap ?? 0.013, gt = g / lt;
    const q = [at(f, z0 + g, t0 + gt), at(f, z0 + g, t1 - gt), at(f, z1 - g, t1 - gt), at(f, z1 - g, t0 + gt)];
    const n = normalOf(q);
    if (r() < (op.skip ?? 0.07)) { greeble(q, n, 10 + (lz * lt * 60 | 0), 0.9, 0.85); return; }
    const h = op.h * r.pick([0.55, 1, 1, 1, 1.35, 1.8]);
    B.slab(q, n, h, Math.min(0.016, h * 0.5), [r.range(0.30, 0.72), op.paint ?? 1, 0, HULL], [0.3, 0.4, 0, HULL]);
    const top = q.map((v) => V().copy(v).addScaledVector(n, h));
    // segunda capa: tapas, parches y registros sobre la plancha
    const sub = r() < 0.72 ? r.int(1, 4) : 0;
    for (let k = 0; k < sub; k++) {
      const a = r.range(0.06, 0.62), b = r.range(0.06, 0.62), w = Math.min(0.94 - a, r.range(0.10, 0.45)), c = Math.min(0.94 - b, r.range(0.10, 0.45));
      const P2 = (s, t) => V().copy(top[0]).lerp(top[3], s).lerp(V().copy(top[1]).lerp(top[2], s), t);
      B.slab([P2(a, b), P2(a, b + c), P2(a + w, b + c), P2(a + w, b)], n, h * r.pick([0.18, 0.3, 0.5]), 0.004, [r.range(0.25, 0.8), op.paint ? r.pick([1, 1, 0]) : 0, 0, r() < 0.12 ? MECH : HULL]);
    }
    if (r() < (op.greeb ?? 0.35)) greeble(top, n, 3 + (lz * lt * (op.dens ?? 14) * 2.6 | 0), op.gk ?? 0.8, 0.45);
    else greeble(top, n, r.int(1, 5), 0.5, 0.4);
  };

  // hileras de ventanillas de verdad
  const windows = (p, dir, up, n, len, rows, prob = 0.5, step = 0.034, k = 1, gain = 1) => {
    const cols = Math.floor(len / step);
    let run = 0, on = false;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (run-- <= 0) { run = r.int(1, 9); on = r() < prob; }
      if (!on || r() < 0.12) continue;
      const c = V().copy(p).addScaledVector(dir, (i + 0.5) * step).addScaledVector(up, j * step * 0.95).addScaledVector(n, 0.0035);
      const a = 0.0088 * k, b = 0.0058 * k;
      const e = (i1, j1) => V().copy(c).addScaledVector(dir, a * i1).addScaledVector(up, b * j1);
      const w = r() < 0.72 ? [1, 0.70, 0.36] : r() < 0.5 ? [0.78, 0.90, 1] : [1, 0.86, 0.66];
      L.quad(e(-1, -1), e(1, -1), e(1, 1), e(-1, 1), [...w, r.range(0.14, 0.34) * gain]);
    }
  };
  const strip = (a, b, w, n, col, I) => { // tira de luz
    const d = V().subVectors(b, a).normalize(), s = V().crossVectors(n, d).multiplyScalar(w * 0.5), o1 = V().copy(n).multiplyScalar(0.004);
    L.quad(V().copy(a).sub(s).add(o1), V().copy(b).sub(s).add(o1), V().copy(b).add(s).add(o1), V().copy(a).add(s).add(o1), [...col, I]);
  };

  const zb = S[0][0], ze = S[S.length - 1][0];
  const P = { max: 0.66, h: 0.044, paint: 1, greeb: 0.40, skip: 0.075 };
  // cubierta: dos calles de planchas y una zanja central con las tripas
  cover(0, zb + 0.35, ze - 0.1, 0.012, 0.415, { ...P, max: 0.56, dens: 20, greeb: 0.52 });
  cover(0, zb + 0.35, ze - 0.1, 0.585, 0.988, { ...P, max: 0.56, dens: 20, greeb: 0.52 });
  for (let z = zb + 0.6; z < ze - 0.5; z += 0.42) {
    const a = at(0, z, 0.42), b = at(0, z, 0.58), w = a.x - b.x;
    if (r() < 0.8) B.box(0, a.y + 0.03, z, w * 0.98, 0.08, 0.05, [0.5, 0, 0, HULL], true);
    greeble([at(0, z, 0.43), at(0, z, 0.57), at(0, z + 0.4, 0.57), at(0, z + 0.4, 0.43)], Y, 7, 0.9, 0.8);
  }
  for (const k of [0.45, 0.475, 0.525, 0.55]) {
    const pts = []; for (let z = zb + 0.7; z <= ze - 0.4; z += 0.9) { const p = at(0, z, k); p.y += 0.055; pts.push(p); }
    B.tube(pts, r.range(0.018, 0.034), 7, [r.range(0.4, 0.9), 0, 0, METAL]);
  }
  // hombros, costados y panza
  for (const [f, flip] of [[1, 0], [7, 1]]) cover(f, zb + 0.15, ze, 0.02, 0.98, { ...P, max: 0.74, greeb: 0.24, skip: 0.06, dens: 10 });
  for (const f of [2, 6]) {
    const T = (a, b) => (f === 2 ? [a, b] : [1 - b, 1 - a]);
    const gz0 = zb + 4.2, gz1 = Math.min(5.2, ze - 2.6);
    cover(f, zb + 0.1, gz0, 0.02, 0.98, { ...P, max: 0.70, h: 0.06, greeb: 0.18, skip: 0.04 });
    cover(f, gz1, ze - 0.05, 0.02, 0.98, { ...P, max: 0.62, h: 0.06, greeb: 0.45 });
    cover(f, gz0, gz1, ...T(0.0, 0.30), { ...P, max: 0.62, h: 0.17, greeb: 0.10, skip: 0 });
    cover(f, gz0, gz1, ...T(0.76, 1.0), { ...P, max: 0.62, h: 0.17, greeb: 0.10, skip: 0 });
    // cubierta de cañones
    const sx = f === 2 ? -1 : 1, N = V(sx, 0, 0), count = 10;
    for (let i = 0; i < count; i++) {
      const z = lerp(gz0 + 0.45, gz1 - 0.45, i / (count - 1)), a = at(f, z, 0.53);
      B.cyl(V(a.x - sx * 0.02, a.y, a.z), V(a.x + sx * 0.10, a.y, a.z), 0.155, 0.125, 14, [0.4, 0, 0, MECH]);
      const tip = V(a.x + sx * 0.60, a.y + 0.005, a.z - 0.05);
      for (const dy of [-0.045, 0.045]) {
        B.cyl(V(a.x + sx * 0.08, a.y + dy, a.z), V(a.x + sx * 0.38, a.y + dy, a.z - 0.025), 0.036, 0.030, 10, [0.7, 0, 0, METAL]);
        B.cyl(V(a.x + sx * 0.36, a.y + dy, a.z - 0.025), V(tip.x, a.y + dy, tip.z), 0.022, 0.020, 10, [0.6, 0, 0, METAL], false, false);
        B.cyl(V(tip.x - sx * 0.05, a.y + dy, tip.z), V(tip.x, a.y + dy, tip.z), 0.030, 0.030, 10, [0.35, 0, 0, MECH]);
      }
      out.guns.push({ p: [tip.x, tip.y, tip.z], s: sx });
      const zr = z + (gz1 - gz0) / count / 2, m = at(f, zr, 0.53);
      B.box(m.x + sx * 0.07, m.y, zr, 0.15, 0.40, 0.055, [0.45, 0, 0, HULL], true);
      const y0 = at(f, z, f === 2 ? 0.30 : 0.70).y;
      strip(V(a.x + sx * 0.006, y0 - 0.03, z - 0.20), V(a.x + sx * 0.006, y0 - 0.03, z + 0.20), 0.016, N, [1, 0.46, 0.13], 0.30);
      lamp(V(a.x + sx * 0.03, y0 - 0.03, z), [1, 0.42, 0.10], 0.05); if (f === 2) { if (i === 0) out.trench = [z, 0, y0 - 0.03, count]; else if (i === 1) out.trench[1] = z - out.trench[0]; out.trench[2] += i ? (y0 - 0.03 - out.trench[2]) / (i + 1) : 0; }
    }
    // hangar iluminado, para dar escala
    const hz = o.hangar ?? -1.2, hf = f === 2 ? 3 : 5;
    const h0 = at(hf, hz, 0.42), h1 = at(hf, hz, 0.58), hn = normalOf([at(hf, hz, 0.3), at(hf, hz, 0.6), at(hf, hz + 1, 0.6), at(hf, hz + 1, 0.3)]);
    const hc = h0.clone().lerp(h1, 0.5), up = V().subVectors(f === 2 ? h0 : h1, f === 2 ? h1 : h0).normalize();
    B.obox(hc.clone().addScaledVector(hn, 0.04), Z, V().crossVectors(hn, Z), hn, 0.62, 0.20, 0.07, [0.5, 0.6, 0, HULL], true);
    L.quad(...[[-0.5, -0.11], [0.5, -0.11], [0.5, 0.11], [-0.5, 0.11]].map(([a, b]) => hc.clone().addScaledVector(Z, a).addScaledVector(up, b).addScaledVector(hn, 0.115)), [0.80, 0.90, 1.0, 0.20]);
    for (let i = -4; i <= 4; i++) B.obox(hc.clone().addScaledVector(Z, i * 0.115).addScaledVector(hn, 0.118), Z, V().crossVectors(hn, Z), hn, 0.006, 0.11, 0.004, [0.2, 0, 0, MECH], true);
    lamp(hc.clone().addScaledVector(hn, 0.16), [0.8, 0.9, 1], 0.16);
    // ventanas en el borde alto y en el hombro
    const wf = f === 2 ? 1 : 7;
    for (const [k, rows, pr] of [[0.88, 3, 0.60], [0.70, 1, 0.45], [0.52, 2, 0.40], [0.34, 1, 0.35], [0.16, 2, 0.40]]) {
      for (let z = zb + 1.4; z < ze - 1.2; z += 0.9) {
        if (r() < 0.24) continue;
        const kk = f === 2 ? k : 1 - k, a = at(wf, z, kk), nn = normalOf([at(wf, z, 0.2), at(wf, z, 0.8), at(wf, z + 1, 0.8), at(wf, z + 1, 0.2)]);
        const up2 = V().crossVectors(nn, Z).multiplyScalar(-sx).normalize();
        windows(a.addScaledVector(nn, P.h * 1.95), Z, up2, nn, 0.75, rows, pr, 0.026, 0.8);
      }
    }
    // luces de borde, como una pista
    for (let z = zb + 0.6; z < ze; z += 0.5) { const e = at(0, z, f === 2 ? 0.99 : 0.01); e.y += 0.075; lamp(e, [1, 0.62, 0.26], 0.026, 0.0); B.box(e.x, e.y - 0.02, e.z, 0.03, 0.03, 0.05, [0.2, 0, 0, MECH], true); }
  }
  for (const f of [3, 5]) cover(f, zb + 0.2, ze, 0.02, 0.98, { ...P, max: 0.72, paint: 0.25, greeb: 0.5 });
  cover(4, zb + 0.4, ze, 0.02, 0.98, { ...P, max: 0.85, paint: 0, greeb: 0.6, dens: 12 });

  // ---- morro de camion: parrilla, defensa y faros
  {
    const [, wt, w, wb, y0, y1, y2, y3] = S[0];
    const hh = y0 - y3, my = (y0 + y3) / 2;
    const nr = Math.round(wt * 2 / 0.13);
    for (let i = 0; i <= nr; i++) {
      const x = lerp(-wt * 0.86, wt * 0.86, i / nr);
      B.box(x, my + hh * 0.10, zb - 0.07, 0.045, hh * 0.62, 0.18, [0.75, 0, 0, METAL], false);
    }
    B.box(0, y0 - 0.06, zb - 0.04, wt * 2.04, 0.14, 0.34, [0.6, 1, 0, HULL]);
    B.box(0, my + hh * 0.10, zb - 0.02, wt * 1.86, 0.05, 0.20, [0.6, 0, 0, HULL]);
    // defensa
    const by = y3 + hh * 0.13;
    for (const [bx, bw, a] of [[0, wb * 1.5, 0], [-1, 0.62, 0.42], [1, 0.62, -0.42]]) {
      const u = V(Math.cos(a), 0, -Math.sin(a) * 1).normalize(), vv = V(-u.z, 0, u.x).negate();
      const cx = bx * (wb * 0.75 + 0.27), cz = zb - 0.24 + Math.abs(bx) * 0.13;
      B.obox(V(cx, by, cz), u, V().crossVectors(Y, u), Y, bw / 2, 0.16, hh * 0.15, [0.6, 1, 0, HULL]);
    }
    // faros
    for (const sx of [-1, 1]) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const c = V(sx * (wt * 0.98 + i * 0.20 * Math.min(1, w)), lerp(y1, y2, 0.28) + 0.10 - j * 0.24, zb - 0.02 + i * 0.05);
      B.cyl(V(c.x, c.y, c.z + 0.1), V(c.x, c.y, c.z - 0.10), 0.115, 0.105, 18, [0.6, 0, 0, METAL], false, false);
      const k0 = L.k; L.cyl(V(c.x, c.y, c.z), V(c.x, c.y, c.z - 0.07), 0.088, 0.088, 18, [1, 0.95, 0.86, 0.98], false, true);
      lamp(V(c.x, c.y, c.z - 0.12), [1, 0.93, 0.80], 0.62);
    }
    // filos que dejan estela
    out.bow.push([wt, y0, zb], [-wt, y0, zb], [w, y1, zb + 0.1], [-w, y1, zb + 0.1], [w, y2, zb + 0.1], [-w, y2, zb + 0.1], [wb + 0.3, by, zb - 0.2], [-wb - 0.3, by, zb - 0.2]);
  }

  // ---- mastiles y sensores
  const mast = (x, y, z, h) => {
    B.cyl(V(x, y, z), V(x, y + h, z), 0.016, 0.006, 6, [0.5, 0, 0, MECH], false, true);
    for (let i = 1; i < 4; i++) B.box(x, y + h * i * 0.22, z, 0.10 / i + 0.03, 0.008, 0.008, [0.5, 0, 0, MECH]);
    lamp(V(x, y + h + 0.01, z), [1, 0.08, 0.03], 0.055, r() * 2 + 0.1);
  };
  mast(0.9, sec(-9)[4], -9, 0.5); mast(-0.7, sec(-6.2)[4], -6.2, 0.42);

  // ---- torretas grandes sobre la crujia (malla aparte: apuntan y retroceden)
  for (const z of o.turrets ?? [-8.2, -5.2]) {
    const y = sec(z)[4];
    B.cyl(V(0, y, z), V(0, y + 0.12, z), 0.52, 0.48, 28, [0.5, 0, 0, HULL], false, true);
    out.turrets.push([0, y + 0.12, z]);
  }

  // ---- depositos y refrigeracion a media nave
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) {
    const z = -2.7 + i * 0.86, y = sec(z)[4] + 0.17, x = sx * 0.34;
    B.cyl(V(x, y, z - 0.36), V(x, y, z + 0.36), 0.135, 0.135, 16, [0.55, 0.0, 0, i % 2 ? HULL : METAL], true, true);
    B.box(x, y - 0.1, z - 0.2, 0.30, 0.12, 0.05, [0.4, 0, 0, MECH], true); B.box(x, y - 0.1, z + 0.2, 0.30, 0.12, 0.05, [0.4, 0, 0, MECH], true);
  }

  // ---- torre de mando con visera, barra de luces y escapes
  const ty = sec(4.4)[4];
  if (!o.own) {
    const st = (w, h, d, y, z, paint) => B.box(0, y + h / 2, z, w, h, d, [0.55, paint, 0, HULL], true);
    st(2.05, 0.42, 3.1, ty, 4.5, 1); st(1.55, 0.42, 2.3, ty + 0.42, 4.5, 1); st(1.90, 0.10, 2.5, ty + 0.84, 4.45, 1); st(1.36, 0.36, 1.7, ty + 0.94, 4.55, 1); st(1.62, 0.12, 1.95, ty + 1.30, 4.48, 1);
    for (const [w, y, d, z] of [[2.05, ty + 0.10, 3.1, 4.5], [1.55, ty + 0.52, 2.3, 4.5]]) {
      for (const sx of [-1, 1]) windows(V(sx * w / 2, y, z - d / 2 + 0.1), Z, Y, V(sx, 0, 0), d - 0.2, 6, 0.5, 0.04);
      windows(V(-w / 2 + 0.1, y, z - d / 2), X, Y, V(0, 0, -1), w - 0.2, 6, 0.55, 0.04);
      windows(V(-w / 2 + 0.1, y, z + d / 2), X, Y, V(0, 0, 1), w - 0.2, 6, 0.45, 0.04);
    }
    // visera iluminada
    const vy = ty + 0.98, vz = 4.55 - 0.85;
    L.quad(V(0.62, vy, vz - 0.006), V(-0.62, vy, vz - 0.006), V(-0.62, vy + 0.24, vz - 0.006), V(0.62, vy + 0.24, vz - 0.006), [1, 0.76, 0.46, 0.13]);
    for (const sx of [-1, 1]) { for (let i = 0; i < 9; i++) { const z0 = 3.77 + i * 0.128; if (r() < 0.16) continue; const g = r.range(0.07, 0.15); L.quad(V(sx * 0.686, vy + 0.03, z0), V(sx * 0.686, vy + 0.03, z0 + 0.10), V(sx * 0.686, vy + 0.21, z0 + 0.10), V(sx * 0.686, vy + 0.21, z0), [1, 0.76, 0.46, g]); } windows(V(sx * 0.683, ty + 1.00, 4.98), Z, Y, V(sx, 0, 0), 0.36, 5, 0.5, 0.034); }
    for (let i = -4; i <= 4; i++) B.box(i * 0.15, vy + 0.12, vz - 0.01, 0.022, 0.26, 0.03, [0.3, 0, 0, MECH]);
    for (let i = -3; i <= 3; i++) { lamp(V(i * 0.2, ty + 1.47, 3.62), [1, 0.55, 0.12], 0.10); B.box(i * 0.2, ty + 1.45, 3.62, 0.09, 0.05, 0.06, [0.3, 0, 0, MECH]); }
    greeble([V(0.7, ty + 1.42, 3.7), V(-0.7, ty + 1.42, 3.7), V(-0.7, ty + 1.42, 5.3), V(0.7, ty + 1.42, 5.3)], Y, 40, 1.1, 0.7);
    greeble([V(1.0, ty + 0.42, 3.05), V(-1.0, ty + 0.42, 3.05), V(-1.0, ty + 0.42, 3.4), V(1.0, ty + 0.42, 3.4)], Y, 24, 0.9, 0.7);
    mast(0.4, ty + 1.42, 5.0, 0.9); mast(-0.5, ty + 1.42, 4.7, 0.6);
  }
  for (const sx of [-1, 1]) {
    const x = sx * 1.28, z = 6.15, a = V(x, ty - 0.05, z), b = V(x * 1.03, ty + 1.75, z + 0.35);
    B.cyl(a, b, 0.115, 0.115, 18, [0.85, 0, 0, METAL], false, false); B.cyl(b, V(b.x, b.y + 0.005, b.z), 0.115, 0.08, 18, [0.1, 0, 0, MECH], false, true);
    for (const k of [0.2, 0.5, 0.8]) { const m = a.clone().lerp(b, k); B.cyl(V(m.x, m.y - 0.03, m.z), V(m.x, m.y + 0.03, m.z), 0.135, 0.135, 18, [0.4, 0, 0, MECH], true, true); }
    out.stacks.push([b.x, b.y, b.z]);
  }

  // ---- aleron radiador en la popa
  {
    const y = 2.55, z = 8.3, w = 2.9;
    for (const sx of [-1, 1]) {
      B.obox(V(sx * 1.35, 1.65, z), V(0, 0.10, 1).normalize(), V(1, 0, 0), V(0, 1, -0.10).normalize(), 0.52, 0.045, 0.95, [0.5, 1, 0, HULL]);
      B.box(sx * w, y + 0.02, z, 0.07, 0.62, 1.5, [0.6, 1, 0, HULL]);
    }
    B.obox(V(0, y, z), X, V(0, 0.12, -1).normalize(), V(0, 1, 0.12).normalize(), w, 0.60, 0.045, [0.6, 1, 0, HULL]);
    for (let i = 0; i < 34; i++) { const x = lerp(-w + 0.12, w - 0.12, i / 33); B.obox(V(x, y - 0.07, z), V(0, 0.12, -1).normalize(), X, V(0, -1, -0.12).normalize(), 0.55, 0.018, 0.03, [0.5, 0, 0.9, MECH], true); }
    for (const sx of [-1, 1]) lamp(V(sx * w, y + 0.35, z + 0.75), sx < 0 ? [1, 0.06, 0.04] : [0.08, 1, 0.25], 0.10, 0.5);
  }

  // ---- motores
  const eng = o.engines ?? [[0, 0.05, 0.62], [1.18, 0.12, 0.46], [-1.18, 0.12, 0.46], [0.68, -0.72, 0.30], [-0.68, -0.72, 0.30]];
  B.box(0, -0.1, ze + 0.12, 3.5, 1.55, 0.3, [0.4, 0, 0, MECH]);
  greeble([V(-1.7, -0.8, ze + 0.27), V(1.7, -0.8, ze + 0.27), V(1.7, 0.6, ze + 0.27), V(-1.7, 0.6, ze + 0.27)], Z, 90, 1.5, 0.8);
  for (const [x, y, rad] of eng) {
    const z = ze + 0.2;
    B.cyl(V(x, y, z), V(x, y, z + rad * 0.9), rad * 0.72, rad * 0.80, 30, [0.5, 0, 0, HULL], false, false);
    B.cyl(V(x, y, z + rad * 0.55), V(x, y, z + rad * 1.75), rad * 0.88, rad * 1.02, 36, [0.62, 0, 0, METAL], false, false);
    // interior: cono hacia dentro
    B.cyl(V(x, y, z + rad * 1.75), V(x, y, z + rad * 0.35), rad * 1.0, rad * 0.55, 36, [0.25, 0, 0.85, MECH], false, true);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      B.obox(V(x + c * rad * 1.02, y + s * rad * 1.02, z + rad * 1.18), Z, V(-s, c, 0).negate(), V(c, s, 0), rad * 0.52, rad * 0.055, 0.03, [0.4, 0, 0, MECH]);
    }
    out.engines.push([x, y, z + rad * 1.55, rad]);
  }
  out.hull = B.geometry(); out.glow = L.geometry(); out.tris = (B.i.length + L.i.length) / 3;
  return out;
}

// Torreta doble suelta
export function buildTurret() {
  const B = new Builder(6000), r = rng(8), i = (t, p, k) => [t, p, 0, k];
  const half = [[0.44, 0.0], [0.50, 0.10], [0.36, 0.30], [-0.36, 0.30], [-0.50, 0.10], [-0.44, 0.0]];
  B.loft([[-0.62, 0.70, 0.72], [-0.30, 1, 1], [0.42, 1, 1], [0.60, 0.86, 0.8]].map(([z, a, b]) => half.map(([x, y]) => V(x * a, y * b, z))), i(0.55, 0.7, HULL));
  B.box(0, 0.33, 0.12, 0.42, 0.07, 0.42, i(0.4, 0, MECH), true);
  for (const s of [-1, 1]) {
    B.box(s * 0.52, 0.17, 0.05, 0.06, 0.14, 0.5, i(0.45, 0, HULL)); B.cyl(V(s * 0.2, 0.15, -0.45), V(s * 0.2, 0.15, -0.92), 0.095, 0.075, 14, i(0.4, 0, MECH));
    B.cyl(V(s * 0.2, 0.15, -0.9), V(s * 0.2, 0.15, -2.05), 0.052, 0.040, 14, i(0.7, 0, METAL), false, false);
    B.cyl(V(s * 0.2, 0.15, -1.92), V(s * 0.2, 0.15, -2.14), 0.064, 0.064, 14, i(0.35, 0, MECH), true, true);
  }
  for (let k = 0; k < 22; k++) B.box(r.range(-0.3, 0.3), 0.31 + r() * 0.02, r.range(-0.2, 0.45), r.range(0.02, 0.1), 0.05, r.range(0.02, 0.12), i(r.range(0.3, 0.8), 0, r() < 0.5 ? MECH : HULL), true);
  return B.geometry();
}

// ---- pintura
function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c) { const t = new THREE.CanvasTexture(c); t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.colorSpace = THREE.NoColorSpace; return t; }
const R = '#f00', G = '#0f0', K = '#00f';

export function livery(o) {
  // costado: proa a la izquierda
  const [a, g] = cv(2048, 512);
  const poly = (c, x, pts) => { c.fillStyle = x; c.beginPath(); pts.forEach(([p, q], i) => (i ? c.lineTo(p, q) : c.moveTo(p, q))); c.fill(); };
  g.fillStyle = R; g.fillRect(0, 0, 2048, 512);
  if (o.style === 0) {
    poly(g, G, [[0, 0], [250, 0], [90, 512], [0, 512]]); poly(g, G, [[300, 0], [370, 0], [210, 512], [140, 512]]);
    poly(g, G, [[1290, 0], [1700, 0], [1540, 512], [1130, 512]]); poly(g, K, [[1730, 0], [1790, 0], [1630, 512], [1570, 512]]);
    g.fillStyle = G; g.fillRect(820, 330, 400, 34); g.fillStyle = K; g.fillRect(820, 372, 380, 12);
  } else if (o.style === 1) {
    g.fillStyle = K; g.fillRect(0, 300, 2048, 40); g.fillStyle = G; g.fillRect(0, 340, 2048, 172);
    poly(g, K, [[0, 0], [130, 0], [260, 256], [130, 512], [0, 512]]); poly(g, G, [[170, 0], [230, 0], [360, 256], [230, 512], [170, 512], [300, 256]]);
    poly(g, K, [[1500, 0], [1560, 0], [1690, 300], [1630, 300]]); poly(g, K, [[1600, 0], [1660, 0], [1790, 300], [1730, 300]]);
  } else {
    for (let i = -2; i < 9; i++) poly(g, G, [[i * 92, 0], [i * 92 + 46, 0], [i * 92 + 46 - 200, 512], [i * 92 - 200, 512]].map(([x, y]) => [Math.min(x, 470 - y * 0.35), y]));
    g.fillStyle = K; g.fillRect(860, 60, 900, 26); poly(g, G, [[1150, 100], [2048, 100], [2048, 230], [1230, 230]]);
  }
  // franja de peligro en popa
  for (let i = 0; i < 12; i++) poly(g, i % 2 ? K : G, [[1900 + i * 14, 0], [1914 + i * 14, 0], [1894 + i * 14, 512], [1880 + i * 14, 512]]);
  // cubierta: proa arriba
  const [b, t] = cv(1024, 2048);
  t.fillStyle = R; t.fillRect(0, 0, 1024, 2048);
  if (o.style === 0) { t.fillStyle = G; t.fillRect(60, 0, 150, 2048); t.fillRect(814, 0, 150, 2048); t.fillStyle = K; t.fillRect(232, 0, 22, 2048); t.fillRect(770, 0, 22, 2048); poly(t, G, [[0, 0], [1024, 0], [1024, 120], [512, 330], [0, 120]]); }
  else if (o.style === 1) { t.fillStyle = G; t.fillRect(0, 0, 340, 2048); t.fillStyle = K; t.fillRect(340, 0, 40, 2048); poly(t, K, [[0, 0], [1024, 0], [1024, 90], [0, 260]]); }
  else for (let i = 0; i < 6; i++) poly(t, G, [[0, i * 120], [1024, i * 120 - 260], [1024, i * 120 - 200], [0, i * 120 + 60]]);
  for (let i = 0; i < 40; i++) { t.fillStyle = i % 2 ? K : G; t.fillRect(i * 26, 2010, 26, 38); }
  const F = (px, w = 900) => `${w} ${px}px "Arial Black", "Helvetica Neue", Impact, Arial, sans-serif`;
  t.textAlign = 'center'; t.textBaseline = 'middle';
  for (const [y, s, x] of [[560, 330, 250], [560, 330, 774]]) { t.fillStyle = K; t.font = F(s); t.save(); t.translate(x, y); t.scale(0.86, 1.25); t.fillText(o.n, 0, 0); t.restore(); }
  // dorsal
  const [c, n] = cv(1024, 416);
  n.textAlign = 'center'; n.textBaseline = 'middle';
  const ink = o.ink ?? '#ffffff';
  // el dorsal se guarda en canales de pintura: rojo=c1 verde=c2 azul=c3
  n.lineJoin = 'round'; n.font = `italic ${F(400)}`;
  n.lineWidth = 46; n.strokeStyle = o.numEdge ?? K; n.strokeText(o.n, 512, 214); n.fillStyle = o.numFill ?? R; n.fillText(o.n, 512, 214);
  return { side: tex(a), top: tex(b), num: tex(c) };
}

// ---- llamas de los motores
export function makePlumes(engines, color, len = 7) {
  const P = [], N = [], T = [], I = [];
  let k = 0;
  const SEG = 28, ST = 14;
  engines.forEach(([x, y, z, r], e) => {
    for (let s = 0; s <= ST; s++) {
      const t = s / ST, tt = Math.pow(t, 1.5), R = r * (0.86 + 0.34 * Math.sin(Math.min(1, t * 5) * 1.57) - 0.95 * Math.pow(t, 1.4));
      for (let i = 0; i <= SEG; i++) { const a = (i / SEG) * 6.2831853, c = Math.cos(a), q = Math.sin(a); P.push(x + c * R, y + q * R, z); N.push(c, q, 0.12); T.push(tt, r, e * 1.7 + 0.3, i / SEG); }
    }
    for (let s = 0; s < ST; s++) for (let i = 0; i < SEG; i++) { const a = k + s * (SEG + 1) + i; I.push(a, a + 1, a + SEG + 1, a + 1, a + SEG + 2, a + SEG + 1); }
    k += (ST + 1) * (SEG + 1);
    // disco incandescente del fondo
    const kc = k; P.push(x, y, z - r * 0.8); N.push(0, 0, 1); T.push(-1, r, e, 0); k++;
    for (let i = 0; i <= SEG; i++) { const a = (i / SEG) * 6.2831853; P.push(x + Math.cos(a) * r * 0.66, y + Math.sin(a) * r * 0.66, z - r * 0.8); N.push(0, 0, 1); T.push(-1, r, e, 1); k++; }
    for (let i = 0; i < SEG; i++) I.push(kc, kc + 1 + i, kc + 2 + i);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(T, 4)); g.setIndex(I);
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { uThrust: { value: 1 }, uLen: { value: len }, uCol: { value: new THREE.Color(color) }, uTime: shared.uTime, uNoise: shared.uNoise, uGain: { value: 1 } },
    vertexShader: `precision highp float; in vec3 position, normal; in vec4 aT; uniform mat4 modelViewMatrix, projectionMatrix; uniform mat3 normalMatrix; uniform float uThrust, uLen;
      out vec4 vT; out vec3 vN, vV; void main(){ vec3 p = position; p.z += max(aT.x,0.0)*uLen*uThrust*(0.55+aT.y); vec4 mv = modelViewMatrix*vec4(p,1.0); vN = normalMatrix*normal; vV = -mv.xyz; vT = aT; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `precision highp float; in vec4 vT; in vec3 vN, vV; out vec4 o; uniform vec3 uCol; uniform float uTime, uThrust, uGain; uniform sampler2D uNoise;
      void main(){
        if(vT.x<0.0){ float d = 1.0-vT.w; float n = texture(uNoise, vec2(vT.z, uTime*0.9+vT.w*0.3)).r; o = vec4((mix(uCol,vec3(1.0),0.55+0.45*d)*(9.0+26.0*d*d)*(0.75+0.5*n))*uGain*(0.35+0.65*uThrust),0.0); return; }
        float f = abs(dot(normalize(vN),normalize(vV))); float t = vT.x;
        float n = texture(uNoise, vec2(vT.w*3.0+vT.z, t*1.6-uTime*2.6)).g*0.65+texture(uNoise, vec2(vT.w*7.0, t*3.7-uTime*4.4+vT.z)).r*0.35;
        float dia = 0.72+0.42*cos(sqrt(t)*46.0)*exp(-t*5.0);
        float body = pow(f,2.6)*(exp(-t*7.0)+0.10*exp(-t*2.2))*(1.0-smoothstep(0.7,1.0,t))*dia*(0.35+1.2*n);
        vec3 c = mix(vec3(1.0,0.97,0.92), uCol, smoothstep(0.0,0.10,t+(1.0-f)*0.20));
        o = vec4(c*body*17.0*uGain*uThrust, 0.0);
      }`,
  });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = 60;
  return q;
}

// ---- estelas que salen de los filos de proa y se van hacia popa
export function makeTrails(pts, color) {
  const P = [], A = [], I = []; let k = 0; const ST = 48, r = rng(3);
  pts.forEach((p, e) => {
    for (let j = 0; j < 3; j++) {
      const sd = r(), ox = p[0] * (1 + j * 0.018), oy = p[1] + (j - 1) * 0.02 * Math.sign(p[1] || 1);
      for (let s = 0; s <= ST; s++) for (const q of [-1, 1]) { P.push(ox, oy, p[2]); A.push(s / ST, q, sd, j); k++; }
      const b = k - (ST + 1) * 2; for (let s = 0; s < ST; s++) { const a = b + s * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aT', new THREE.Float32BufferAttribute(A, 4)); g.setIndex(I);
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { uLen: { value: 26 }, uGain: { value: 1 }, uCol: { value: new THREE.Color(color) }, uTime: shared.uTime, uNoise: shared.uNoise, uW: { value: 0.03 } },
    vertexShader: `precision highp float; in vec3 position; in vec4 aT; uniform mat4 modelViewMatrix, projectionMatrix; uniform float uLen, uTime, uW; uniform sampler2D uNoise; out vec4 vT;
      vec3 path(float t){ float n = textureLod(uNoise, vec2(t*0.35-uTime*0.55, aT.z),2.0).r-0.5; float n2 = textureLod(uNoise, vec2(t*0.35-uTime*0.55, aT.z+0.5),2.0).r-0.5; float d = t*uLen;
        return position + vec3(sign(position.x)*(0.02+0.07*pow(t,0.7)*(2.0+aT.w)) + n*t*0.8, (position.y>0.0?1.0:-1.0)*0.10*pow(t,0.8) + n2*t*0.6, d*(1.0-0.12*aT.w)); }
      void main(){ vec3 a = (modelViewMatrix*vec4(path(aT.x),1.0)).xyz, b = (modelViewMatrix*vec4(path(aT.x+0.01),1.0)).xyz; vec3 t = normalize(b-a); vec3 s = normalize(cross(t, normalize(a)));
        float w = uW*(0.18+2.4*pow(aT.x,0.8)); w = max(w, -a.z*0.0011); a += s*aT.y*w; vT = aT; gl_Position = projectionMatrix*vec4(a,1.0); }`,
    fragmentShader: `precision highp float; in vec4 vT; out vec4 o; uniform vec3 uCol; uniform float uGain, uTime; uniform sampler2D uNoise;
      void main(){ float x = 1.0-vT.y*vT.y; float t = vT.x; float n = texture(uNoise, vec2(t*2.2-uTime*3.2, vT.z+vT.y*0.03)).g;
        float a = x*x*pow(1.0-t,1.7)*smoothstep(0.0,0.012,t)*(0.25+1.5*n*n); vec3 c = mix(vec3(1.0,0.96,0.9), uCol, smoothstep(0.0,0.35,t));
        o = vec4(c*a*uGain*(1.0+7.0*exp(-t*26.0)),0.0); }`,
  });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = 61;
  return q;
}

// ---- luces puntuales como destellos redondos
export function makeLamps(list) {
  const g = new THREE.InstancedBufferGeometry(), n = list.length;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  const a = new Float32Array(n * 4), c = new Float32Array(n * 4);
  list.forEach((l, i) => { a.set([...l.p, l.s], i * 4); c.set([...l.c, l.b], i * 4); });
  g.setAttribute('iP', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(c, 4)); g.instanceCount = n;
  const m = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { uTime: shared.uTime, uGain: { value: 1 }, uRun: { value: 0 } },
    vertexShader: `precision highp float; in vec3 position; in vec4 iP, iC; uniform mat4 modelViewMatrix, projectionMatrix; uniform float uTime, uRun; out vec2 vP; out vec3 vC;
      void main(){ vec4 mv = modelViewMatrix*vec4(iP.xyz,1.0); float d = -mv.z; float s = max(iP.w, d*0.0016); float k = (iP.w*iP.w)/(s*s);
        float b = 1.0; if(iC.w>0.05) b = pow(max(0.0,sin(uTime*(2.4+iC.w)+iC.w*9.0)),10.0)*2.2; else if(iC.w==0.0) b = 0.55 + uRun*5.0*pow(fract(iP.z*0.045+uTime*1.7),9.0);
        vC = iC.rgb*b*k; vP = position.xy; mv.xy += position.xy*s; mv.z += min(iP.w*0.6, 0.12); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `precision highp float; in vec2 vP; in vec3 vC; out vec4 o; uniform float uGain; void main(){ float r = length(vP); if(r>1.0) discard; float f = 1.0-r; o = vec4(vC*uGain*(f*f*0.55 + exp(-r*r*70.0)*16.0),0.0); }`,
  });
  const q = new THREE.Mesh(g, m); q.frustumCulled = false; q.renderOrder = 62;
  return q;
}

const PLUME = { azul: 0x5aa2ff, ambar: 0xff8a2a, blanco: 0xffd9a8, verde: 0x4dffc0, rosa: 0xff6a9a };

// Nave completa lista para la escena
export class Ship {
  constructor(o) {
    this.o = o;
    const d = (this.data = buildShip(o)), lv = livery(o.livery);
    this.group = new THREE.Group();
    const mat = (this.mat = hullMaterial({ ...lv, c1: o.c1, c2: o.c2, c3: o.c3 }));
    const u = mat.userData.u;
    const S = SHAPES[o.shape || 'ariete'];
    u.uExt.value.set(d.z0 - 0.4, d.z1 - d.z0 + 1.6, -1.5, 3.0);
    u.uTopR.value.x = 2.0; u.uNumR.value.set(d.z0 + 2.55, 1.72, 0.04, 0.70); u.uEngZ.value = d.z1; u.uTr.value.set(...d.trench);
    this.hull = new THREE.Mesh(d.hull, mat); this.hull.castShadow = this.hull.receiveShadow = true;
    this.glow = new THREE.Mesh(d.glow, glowMaterial()); this.glow.material.side = THREE.DoubleSide;
    this.plumes = makePlumes(d.engines, o.plume ?? PLUME.azul);
    this.trails = makeTrails(d.bow, o.trail ?? 0xffb070);
    this.lamps = makeLamps(d.lamps);
    this.group.add(this.hull, this.glow, this.plumes, this.trails, this.lamps);
    this.turrets = d.turrets.map((p) => {
      const g = new THREE.Group(); g.position.set(...p);
      const t = new THREE.Mesh(Ship.turretGeo || (Ship.turretGeo = buildTurret()), mat); t.castShadow = t.receiveShadow = true;
      g.add(t); this.group.add(g); return { g, kick: 0, mesh: t };
    });
    this.thrust = 1;
    this.flowCol = new THREE.Color(o.plume ?? PLUME.azul);
  }
  update(dt) {
    this.plumes.material.uniforms.uThrust.value = this.thrust * (0.96 + 0.08 * Math.random());
    this.mat.userData.u.uEngC.value.copy(this.flowCol).multiplyScalar(0.75 * this.thrust);
    this.mat.userData.u.uHeat.value = 0.4 + 0.7 * this.thrust;
    for (const t of this.turrets) { t.kick = Math.max(0, t.kick - dt * 2.4); t.mesh.position.z = 0.22 * t.kick * t.kick; }
  }
}
export { PLUME };
