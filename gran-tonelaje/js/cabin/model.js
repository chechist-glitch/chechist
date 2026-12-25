// La cabina, pieza a pieza. Metros; el ojo del piloto esta en el origen mirando a -Z.
import * as THREE from 'three';
import { Cab, V, M, roundProfile } from './geo.js';
import { Builder } from '../world/build.js';
import { rng } from '../gfx/noise.js';

const X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
export const SILL = [[-1.24, 0.75], [-1.22, -0.55], [-0.80, -1.14], [0.80, -1.14], [1.22, -0.55], [1.24, 0.75]];
export const ySill = (i) => (i === 0 || i === 5 ? -0.40 : -0.32), yHead = 0.43, FLARE = 1.075;
export const LED = { listo: 0, alarmaI: 1, alarmaD: 2, techo: 3, boton: 4, fuegoI: 5, fuegoD: 6, casco: 7, radio: 8, tapa: 9, bala: 10 /* 10..21 */, ruido: 22 /* 22..31 parpadeos */, fijo: 40, puerta: 41 };

// Consola: perfil comun para el frente y los costados
const DASH = roundProfile([[-0.340, -1.12], [-0.320, -0.945, 0.03], [-0.324, -0.880, 0.010], [-0.350, -0.876, 0.008], [-0.357, -0.905, 0.004], [-0.522, -0.735, 0.006], [-0.548, -0.655, 0.02], [-0.600, -0.645, 0.02], [-0.78, -0.75], [-0.78, -1.12]], 0.01, 5);
export const PANEL = { c: V(0, -0.4395, -0.820), v: V(0, 0.697, -0.717).normalize() };
PANEL.n = V().crossVectors(X, PANEL.v).normalize(); // hacia el piloto y arriba

export function buildCabin() {
  const S = new Cab(150000), G = new Builder(9000), D = [], r = rng(1977);
  const parts = {}, screens = {}, gauges = [], tubes = [];
  const cur = { m: null };
  const at = (yaw, x = 0, y = 0, z = 0) => { const m = yaw === null ? null : new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z); S.m = G.m = cur.m = m; };
  const W = (v) => (cur.m ? v.clone().applyMatrix4(cur.m) : v.clone());
  const Wd = (v) => (cur.m ? v.clone().transformDirection(cur.m) : v.clone());
  const P = (a, b, h = 0) => V().copy(PANEL.c).addScaledVector(X, a).addScaledVector(PANEL.v, b).addScaledVector(PANEL.n, h);
  const led = (c, u, v, a, b, col, id) => { const e = (i, j) => V().copy(c).addScaledVector(u, a * i).addScaledVector(v, b * j); G.quad(e(-1, -1), e(1, -1), e(1, 1), e(-1, 1), [...col, id / 255]); };
  const label = (txt, c, u, v, h, o = {}) => D.push({ txt, c: W(c), u: Wd(u), v: Wd(v), h, ...o });
  const lit = (c, u, v, n, a, b, col, id, m = M.NEGRO) => { S.rbox(V().copy(c).addScaledVector(n, 0.004), [u, v, n], [a + 0.003, b + 0.003, 0.006], 0.002, m, 0.4); led(V().copy(c).addScaledVector(n, 0.0106), u, v, a, b, col, id); };
  const toggle = (c, u, v, n, on, m = M.ACERO) => {
    S.puck(c, n, 0.0085, 0.004, 0.001, M.ACERO, 0.5, 14);
    const d = V().copy(n).addScaledVector(v, on ? 0.45 : -0.45).normalize();
    S.cyl(V().copy(c).addScaledVector(n, 0.003), V().copy(c).addScaledVector(d, 0.022), 0.0024, 0.0036, 8, S.I(m), false, true);
  };
  const screw = (c, n, q = 0.004) => S.puck(c, n, q, 0.0016, 0.0006, M.ACERO, 0.35, 10);
  const knob = (c, n, q, m = M.NEGRO) => { S.puck(c, n, q * 1.35, 0.003, 0.001, M.ACERO, 0.4, 20); S.puck(c, n, q, 0.016, 0.002, m, 0.5, 20); };
  const screen = (name, a, b, w, h, tilt = 0) => {
    const u = V(Math.cos(tilt), 0, -Math.sin(tilt)), v = PANEL.v.clone(), n = V().crossVectors(u, v).normalize();
    const c = P(a, b, 0.004 + Math.abs(Math.sin(tilt)) * w * 0.5), t = 0.013;
    for (const s of [-1, 1]) {
      S.rbox(V().copy(c).addScaledVector(u, s * (w / 2 + t / 2)).addScaledVector(n, 0.006), [u, v, n], [t / 2, h / 2 + t, 0.013], 0.0045, M.GOMA, 0.55);
      S.rbox(V().copy(c).addScaledVector(v, s * (h / 2 + t / 2)).addScaledVector(n, 0.006), [u, v, n], [w / 2 + t, t / 2, 0.013], 0.0045, M.GOMA, 0.55);
      for (const q of [-1, 1]) screw(V().copy(c).addScaledVector(u, s * (w / 2 + t * 0.5)).addScaledVector(v, q * (h / 2 + t * 0.5)).addScaledVector(n, 0.019), n, 0.0032);
    }
    screens[name] = { c: W(V().copy(c).addScaledVector(n, 0.004)), u: Wd(u), v: Wd(v), n: Wd(n), w, h };
  };
  const gauge = (c, n, u, q, kind) => {
    S.torus(c, n, q, 0.0045, M.ACERO, 0.55, 36, 8); S.puck(V().copy(c).addScaledVector(n, -0.004), n, q, 0.004, 0.0005, M.NEGRO, 0.4, 28);
    gauges.push({ c: W(V().copy(c).addScaledVector(n, 0.0012)), n: Wd(n), u: Wd(u), r: q, kind });
  };

  // ---------- estructura
  const sp = (i, k = 1) => V(SILL[i][0] * k, ySill(i), SILL[i][1] * k), hp = (i) => V(SILL[i][0] * FLARE, yHead, SILL[i][1] * (i === 0 || i === 5 ? 1 : FLARE));
  for (let i = 0; i < 6; i++) {
    const a = sp(i), b = hp(i), out = V(SILL[i][0], 0, i === 0 || i === 5 ? 0 : SILL[i][1]).normalize();
    const w = i === 2 || i === 3 ? 0.070 : 0.095;
    a.y -= 0.06; b.y += 0.05;
    S.bar(a, b, w, 0.115, out, 0.012, M.GRIS, 0.42);
    // nervio interior de goma y tapeta
    const ia = a.clone().addScaledVector(out, -0.062), ib = b.clone().addScaledVector(out, -0.062);
    S.bar(ia, ib, w * 0.52, 0.018, out, 0.006, M.SALPIC, 0.5);
    for (const t of [0.16, 0.38, 0.62, 0.86]) { const p = ia.clone().lerp(ib, t).addScaledVector(out, -0.009); screw(p, out.clone().negate(), 0.0055); }
  }
  const seg = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]];
  for (const [i, j] of seg) {
    const a = sp(i), b = sp(j); a.y = b.y = (i === 0 || j === 5) ? -0.40 : -0.32;
    a.y -= 0.03; b.y -= 0.03;
    S.bar(a, b, 0.13, 0.055, Y, 0.010, M.GRIS, 0.42, 0.02);
    const c = hp(i), d = hp(j); c.y = d.y = yHead + 0.045;
    S.bar(c, d, 0.15, 0.09, Y, 0.012, M.GRIS, 0.40, 0.03);
    // junta de goma del cristal
    const ga = sp(i), gb = sp(j); ga.y = gb.y = a.y + 0.033; S.bar(ga, gb, 0.022, 0.016, Y, 0.005, M.GOMA, 0.5);
    const gc = hp(i), gd = hp(j); gc.y = gd.y = yHead - 0.004; S.bar(gc, gd, 0.022, 0.016, Y, 0.005, M.GOMA, 0.5);
  }
  // techo con costillas, acolchado y cabecero de mandos
  const ty = yHead + 0.105;
  S.quad(V(-1.5, ty, 1.0), V(1.5, ty, 1.0), V(1.5, ty, -1.35), V(-1.5, ty, -1.35), S.I(M.SALPIC, 0, 0.4));
  S.quad(V(-1.5, ty + 0.03, -1.35), V(1.5, ty + 0.03, -1.35), V(1.5, ty + 0.03, 1.0), V(-1.5, ty + 0.03, 1.0), S.I(M.SALPIC, 0, 0.4));
  for (let i = 0; i < 5; i++) { const z = -0.92 + i * 0.36; S.bx(0, ty - 0.018, z, 2.5, 0.036, 0.05, 0.008, M.GRIS, 0.4); for (const x of [-0.85, 0.85]) S.bx(x, ty - 0.012, z + 0.18, 0.62, 0.024, 0.27, 0.012, M.CUERO, 0.5); }
  {
    // cabecero central, inclinado hacia el piloto
    const n = V(0, -0.80, 0.60).normalize(), v = V(0, 0.60, 0.80).normalize(), c = V(0, yHead - 0.012, -0.93);
    S.rbox(c, [X, v, n], [0.40, 0.115, 0.030], 0.012, M.GRIS, 0.38);
    const q = (a, b, h = 0.030) => V().copy(c).addScaledVector(X, a).addScaledVector(v, b).addScaledVector(n, h);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 9; i++) { const a = -0.33 + i * 0.044; if (i === 4) continue; toggle(q(a, -0.045 + j * 0.055), X, v, n, r() < 0.6); led(q(a, -0.070 + j * 0.055, 0.0306), X, v, 0.0028, 0.0028, r() < 0.7 ? [0.2, 1, 0.45] : [1, 0.5, 0.1], r() < 0.3 ? LED.ruido + r.int(0, 9) : LED.fijo); }
    for (let i = 0; i < 4; i++) lit(q(0.13 + (i % 4) * 0.056, 0.012), X, v, n, 0.020, 0.012, [[1, 0.45, 0.08], [1, 0.45, 0.08], [0.25, 0.8, 1], [1, 0.12, 0.05]][i], i === 3 ? LED.casco : LED.fijo);
    knob(q(0.15, -0.052), n, 0.013); knob(q(0.21, -0.052), n, 0.013); knob(q(0.30, -0.050), n, 0.019, M.NARANJA);
    label('OXÍGENO', q(-0.29, 0.045, 0.0312), X, v, 0.010); label('LUCES', q(-0.10, 0.045, 0.0312), X, v, 0.010); label('NO TOCAR', q(0.30, -0.084, 0.0312), X, v, 0.012, { ink: '#ff7a2a' });
    // plafones calidos
    for (const x of [-0.62, 0.62]) { S.bx(x, yHead + 0.075, -0.62, 0.20, 0.030, 0.06, 0.008, M.GRIS, 0.4); led(V(x, yHead + 0.0595, -0.62), X, Z, 0.085, 0.018, [1, 0.62, 0.30], LED.techo); }
  }
  // paredes bajas y mamparo de atras
  for (const s of [-1, 1]) {
    S.bx(s * 1.29, -0.80, 0.12, 0.06, 0.80, 1.6, 0.01, M.PINTURA, 0.5);
    S.bx(s * 1.27, 0.05, 0.98, 0.06, 1.3, 0.42, 0.012, M.GRIS, 0.4);
    for (let i = 0; i < 4; i++) S.bx(s * 1.245, -0.68, -0.42 + i * 0.34, 0.03, 0.34, 0.29, 0.010, M.CUERO, 0.5);
  }
  S.bx(0, -0.1, 1.20, 2.9, 1.5, 0.05, 0.01, M.PINTURA, 0.45);
  S.quad(V(-1.4, -1.18, 1.2), V(1.4, -1.18, 1.2), V(1.4, -1.18, -1.2), V(-1.4, -1.18, -1.2), S.I(M.GOMA, 0, 0.4));

  // ---------- consolas: frente y costados
  const consoleBody = (hw) => { S.sweep(DASH, -hw, hw, M.SALPIC, 0.5); };
  at(null); consoleBody(0.505);
  // chapa del panel (mas clara) y sus bordes
  const plate = (hw, m = M.PINTURA) => S.rbox(P(0, 0.0, 0.0), [X, PANEL.v, PANEL.n], [hw, 0.1135, 0.004], 0.0025, m, 0.55);
  plate(0.498);
  screen('main', 0, 0.018, 0.330, 0.150);
  screen('radar', -0.302, 0.018, 0.205, 0.150, -0.10);
  screen('casco', 0.302, 0.018, 0.205, 0.150, 0.10);
  for (const s of [-1, 1]) {
    gauge(P(s * 0.459, 0.058, 0.006), PANEL.n, X, 0.030, s < 0 ? 0 : 1); gauge(P(s * 0.459, -0.014, 0.006), PANEL.n, X, 0.030, s < 0 ? 2 : 3);
  }
  for (let i = 0; i < 16; i++) {
    const a = -0.472 + i * 0.063 - (i > 7 ? 0.0 : 0);
    if (i % 4 === 3) { toggle(P(a, -0.090, 0.004), X, PANEL.v, PANEL.n, r() < 0.6); continue; }
    const col = r.pick([[1, 0.46, 0.10], [1, 0.46, 0.10], [0.95, 0.90, 0.80], [0.25, 0.75, 1], [0.2, 1, 0.5]]);
    lit(P(a, -0.090, 0.003), X, PANEL.v, PANEL.n, 0.017, 0.0085, col, r() < 0.25 ? LED.ruido + r.int(0, 9) : LED.fijo);
  }
  // salpicadero: rejillas de aire, proyector y sujecion
  for (const s of [-1, 1]) for (let i = 0; i < 9; i++) S.bx(s * 0.30 + (i - 4) * 0.020, -0.326, -1.03, 0.012, 0.012, 0.085, 0.004, M.GOMA, 0.3);
  S.bx(0, -0.322, -0.995, 0.17, 0.030, 0.11, 0.010, M.GOMA, 0.5); led(V(0, -0.3065, -1.0), X, V(0, 0, -1), 0.055, 0.018, [0.35, 0.75, 1], LED.fijo);

  // ---------- esquinas: escudos a la izquierda, palanca del salto a la derecha
  for (const s of [-1, 1]) {
    const yaw = -s * 0.66; at(yaw);
    // armazon entre consolas
    S.sweep(roundProfile([[-0.345, -1.16], [-0.330, -0.985, 0.03], [-0.350, -0.930, 0.02], [-0.430, -0.880, 0.02], [-0.60, -0.80, 0.03], [-0.85, -0.85], [-0.85, -1.16]], 0.01, 5), -0.235, 0.235, M.SALPIC, 0.5);
    S.bx(-s * -0.222, -0.40, -0.93, 0.026, 0.17, 0.26, 0.010, M.GRIS, 0.42); S.bx(-s * 0.222, -0.425, -0.965, 0.026, 0.15, 0.19, 0.010, M.GRIS, 0.42);
  }
  {
    at(0.66); // izquierda
    const c = V(0, -0.330, -0.945);
    S.bx(0, -0.402, -0.945, 0.330, 0.060, 0.150, 0.012, M.GRIS, 0.45); S.bx(0, -0.198, -0.965, 0.330, 0.026, 0.105, 0.010, M.GRIS, 0.45);
    for (const q of [-1, 1]) S.cyl(V(q * 0.148, -0.375, -0.965), V(q * 0.148, -0.205, -0.965), 0.0075, 0.0075, 12, S.I(M.ACERO));
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 0.088, a = V(x, -0.366, -0.955), b = V(x, -0.216, -0.955);
      S.puck(a, Y, 0.034, 0.014, 0.004, M.LATON, 0.5, 26); S.puck(b, V(0, -1, 0), 0.034, 0.014, 0.004, M.LATON, 0.5, 26);
      S.cyl(V(x, -0.352, -0.955), V(x, -0.230, -0.955), 0.0035, 0.0035, 8, S.I(M.ACERO, 0, 0.6), false, false);
      tubes.push({ a: W(V(x, -0.352, -0.955)), b: W(V(x, -0.230, -0.955)), r: 0.0255 });
    }
    label('ESCUDOS', V(0, -0.408, -0.8692), X, Y, 0.020, { ink: '#9fe3ff', w: 900 });
    for (const q of [-1, 1]) lit(V(q * 0.125, -0.408, -0.870), X, Y, Z, 0.018, 0.010, [0.25, 0.8, 1], LED.boton, M.NEGRO);
    // frontal con conductos
    for (let i = 0; i < 4; i++) S.hose([V(-0.13 + i * 0.035, -0.43, -0.87), V(-0.12 + i * 0.03, -0.50, -0.83), V(-0.10 + i * 0.03, -0.62, -0.80)], 0.008, i % 2 ? M.GOMA : M.LATON, 0.5);
  }
  {
    at(-0.66); // derecha: palanca
    S.bx(0.0, -0.385, -0.935, 0.300, 0.085, 0.205, 0.014, M.GRIS, 0.45);
    // franjas de peligro alrededor de la ranura
    for (let i = 0; i < 10; i++) S.rbox(V(-0.108 + i * 0.024, -0.3425, -0.838), [X, Y, Z], [0.012, 0.0022, 0.010], 0.0008, i % 2 ? M.NEGRO : M.AMARILLO, 0.6);
    for (let i = 0; i < 10; i++) S.rbox(V(-0.108 + i * 0.024, -0.3425, -1.026), [X, Y, Z], [0.012, 0.0022, 0.008], 0.0008, i % 2 ? M.NEGRO : M.AMARILLO, 0.6);
    for (const q of [-1, 1]) S.bx(q * 0.046, -0.334, -0.932, 0.022, 0.026, 0.165, 0.008, M.ACERO, 0.45);
    S.bx(0, -0.3422, -0.932, 0.066, 0.004, 0.16, 0.001, M.NEGRO, 0.3);
    lit(V(-0.108, -0.341, -0.932), X, V(0, 0, -1), Y, 0.020, 0.052, [1, 0.42, 0.06], LED.listo); lit(V(0.108, -0.341, -0.932), X, V(0, 0, -1), Y, 0.020, 0.052, [1, 0.42, 0.06], LED.listo);
    label('SALTO', V(0, -0.386, -0.8312), X, Y, 0.030, { ink: '#ff8a3a', w: 900 });
    parts.lever = { pivot: W(V(0, -0.352, -0.932)), yaw: -0.66 };
  }
  at(null);

  // ---------- puestos de tiro en los costados
  for (const s of [-1, 1]) {
    at(-s * Math.PI / 2, s * 0.05, -0.055, 0.08);
    consoleBody(0.56); plate(0.55, M.PINTURA);
    screen(s < 0 ? 'tiroI' : 'tiroD', 0, 0.018, 0.330, 0.150);
    const base = LED.bala + (s < 0 ? 0 : 6);
    for (let i = 0; i < 6; i++) { // recamara: seis proyectiles
      const a = -0.215 - 0.052 * (i % 6), c = P(a, 0.020, 0.004);
      S.rbox(c, [X, PANEL.v, PANEL.n], [0.021, 0.070, 0.006], 0.004, M.NEGRO, 0.4);
      led(P(a, 0.020, 0.0106), X, PANEL.v, 0.013, 0.058, [1, 0.50, 0.12], base + i);
    }
    label('RECÁMARA', P(-0.345, -0.066, 0.0045), X, PANEL.v, 0.013);
    // boton gordo de fuego
    const fb = P(0.315, 0.012, 0.003);
    S.puck(fb, PANEL.n, 0.066, 0.010, 0.003, M.AMARILLO, 0.55, 40); S.torus(V().copy(fb).addScaledVector(PANEL.n, 0.012), PANEL.n, 0.056, 0.006, M.ACERO, 0.5, 40, 10);
    parts[s < 0 ? 'fireL' : 'fireR'] = { c: W(V().copy(fb).addScaledVector(PANEL.n, 0.010)), n: Wd(PANEL.n) };
    label('FUEGO', P(0.315, -0.076, 0.0045), X, PANEL.v, 0.020, { ink: '#ff8a3a', w: 900 });
    for (let i = 0; i < 4; i++) toggle(P(0.43 + (i % 2) * 0.045, 0.05 - (i >> 1) * 0.055, 0.004), X, PANEL.v, PANEL.n, r() < 0.5);
    for (let i = 0; i < 8; i++) lit(P(-0.13 + i * 0.037, -0.090, 0.003), X, PANEL.v, PANEL.n, 0.012, 0.007, r.pick([[1, 0.46, 0.1], [0.25, 0.75, 1], [0.95, 0.9, 0.8]]), r() < 0.4 ? LED.ruido + r.int(0, 9) : LED.fijo);
    // asas para agarrarse
    for (const q of [-1, 1]) S.hose([V(q * 0.50, -0.545, -0.64), V(q * 0.50, -0.50, -0.60), V(q * 0.36, -0.495, -0.595), V(q * 0.22, -0.50, -0.60), V(q * 0.22, -0.545, -0.64)], 0.011, M.GOMA, 0.5, 10, 8);
    // estante entre esquina y costado
    at(-s * 1.10);
    S.sweep(roundProfile([[-0.375, -1.26], [-0.360, -1.0, 0.03], [-0.40, -0.965, 0.02], [-0.62, -0.92, 0.02], [-0.85, -0.95], [-0.85, -1.26]], 0.01, 4), -0.16, 0.16, M.SALPIC, 0.5);
    for (let i = 0; i < 5; i++) lit(V(-0.10 + i * 0.05, -0.363, -1.08), X, V(0, 0.06, -1).normalize(), V(0, 1, 0.06).normalize(), 0.017, 0.012, r.pick([[1, 0.46, 0.1], [0.2, 1, 0.5], [0.95, 0.9, 0.8]]), r() < 0.5 ? LED.ruido + r.int(0, 9) : LED.fijo);
    // luces de alarma giratorias en los montantes
    at(null);
    const i0 = s < 0 ? 1 : 4, pa = hp(i0), out = V(SILL[i0][0], 0, SILL[i0][1]).normalize(); const c = V(pa.x, yHead - 0.04, pa.z).addScaledVector(out, -0.10);
    S.puck(V(c.x, c.y + 0.02, c.z), V(0, -1, 0), 0.036, 0.014, 0.004, M.GOMA, 0.4, 24);
    const k = s < 0 ? LED.alarmaI : LED.alarmaD, sv = G.k; void sv;
    for (let q = 0; q < 14; q++) { const a = (q / 14) * 6.2832, b = ((q + 1) / 14) * 6.2832, R = 0.027; G.quad(V(c.x + Math.cos(b) * R, c.y - 0.028, c.z + Math.sin(b) * R), V(c.x + Math.cos(a) * R, c.y - 0.028, c.z + Math.sin(a) * R), V(c.x + Math.cos(a) * R, c.y + 0.006, c.z + Math.sin(a) * R), V(c.x + Math.cos(b) * R, c.y + 0.006, c.z + Math.sin(b) * R), [1, 0.10, 0.03, k / 255]); }
  }
  at(null);

  // ---------- radio de camionero, colgada del cabecero
  {
    const c = V(0.60, yHead - 0.065, -0.90), n = V(-0.25, -0.35, 0.90).normalize(), u = V().crossVectors(Y, n).normalize(), v = V().crossVectors(n, u);
    S.rbox(c, [u, v, n], [0.105, 0.036, 0.075], 0.008, M.PINTURA, 0.6);
    const q = (a, b, h = 0.075) => V().copy(c).addScaledVector(u, a).addScaledVector(v, b).addScaledVector(n, h);
    knob(q(-0.080, -0.006), n, 0.012); knob(q(0.082, -0.006), n, 0.012); led(q(0.0, 0.010, 0.0756), u, v, 0.036, 0.012, [1, 0.42, 0.08], LED.radio);
    for (let i = 0; i < 6; i++) S.rbox(q(-0.03 + i * 0.012, -0.018), [u, v, n], [0.004, 0.005, 0.003], 0.001, M.NEGRO, 0.6);
    label('CANAL 19', q(0, 0.010, 0.0762), u, v, 0.013, { ink: '#1a0a02', w: 700 });
    // microfono y cable rizado
    const m = V(0.735, 0.17, -0.915), mn = V(-0.55, 0, 0.83).normalize(), mu = V().crossVectors(Y, mn).normalize();
    S.rbox(m, [mu, Y, mn], [0.027, 0.042, 0.016], 0.009, M.GOMA, 0.6);
    for (let i = 0; i < 5; i++) S.rbox(V().copy(m).addScaledVector(Y, 0.022 - i * 0.008).addScaledVector(mn, 0.0165), [mu, Y, mn], [0.016, 0.0018, 0.001], 0.0005, M.NEGRO, 0.2);
    const pts = [], from = V(0.655, yHead - 0.095, -0.86), to = V(0.735, 0.125, -0.91);
    for (let i = 0; i <= 150; i++) { const t = i / 150, sag = Math.sin(t * Math.PI) * 0.12, a = t * 23 * 6.2832; pts.push(V(from.x + (to.x - from.x) * t + Math.cos(a) * 0.0095, from.y + (to.y - from.y) * t - sag + Math.sin(a) * 0.005, from.z + (to.z - from.z) * t + sag * 0.35 + Math.sin(a) * 0.0095)); }
    S.hose(pts, 0.0028, M.GOMA, 0.5, 6, 2);
  }
  // cables por los montantes, para que no quede limpio de catalogo
  for (const [i, o] of [[2, 0.045], [3, -0.045]]) { const a = sp(i), b = hp(i), n = V(-SILL[i][0], 0, -SILL[i][1]).normalize(); const pt = []; for (let k = 0; k <= 5; k++) { const p = a.clone().lerp(b, k / 5).addScaledVector(n, 0.082); p.x += o + Math.sin(k * 2.1) * 0.004; pt.push(p); } S.hose(pt, 0.0055, M.GOMA, 0.5, 8, 5); }

  // ---------- piezas moviles, cada una en su propio origen
  const wheel = new Cab(12000);
  wheel.torus(V(), Z, 0.190, 0.0165, M.CUERO, 0.6, 110, 16, 0, Math.PI * 2, 0.10);
  for (const a of [Math.PI / 2 + Math.PI, 0.32, Math.PI - 0.32]) { const d = V(Math.cos(a), Math.sin(a), 0); wheel.bar(d.clone().multiplyScalar(0.045).add(V(0, 0, -0.022)), d.clone().multiplyScalar(0.186), 0.030, 0.010, Z, 0.004, M.ACERO, 0.5); }
  wheel.puck(V(0, 0, -0.045), Z, 0.056, 0.040, 0.008, M.GOMA, 0.55, 40); wheel.puck(V(0, 0, -0.006), Z, 0.034, 0.006, 0.002, M.NARANJA, 0.6, 32);
  wheel.cyl(V(0, 0, -0.18), V(0, 0, -0.03), 0.030, 0.026, 20, wheel.I(M.GOMA, 0, 0.4));
  parts.wheel = { geo: wheel.geometry(), pivot: V(0, -0.527, -0.594), n: V(0, 0.80, 0.60).normalize() };

  const lev = new Cab(6000);
  lev.bar(V(0, 0, 0), V(0, 0.155, 0), 0.026, 0.018, Z, 0.005, M.ACERO, 0.5); lev.cyl(V(-0.036, 0, 0), V(0.036, 0, 0), 0.020, 0.020, 20, lev.I(M.ACERO, 0, 0.4), true, true);
  lev.bar(V(-0.062, 0.166, 0), V(0.062, 0.166, 0), 0.036, 0.036, Y, 0.0165, M.NARANJA, 0.6);
  for (const s of [-1, 1]) lev.bar(V(s * 0.058, 0.166, 0), V(s * 0.072, 0.166, 0), 0.044, 0.044, Y, 0.007, M.GOMA, 0.5);
  parts.lever.geo = lev.geometry();

  const cap = new Cab(2000); cap.puck(V(), Z, 0.050, 0.026, 0.008, M.ROJO, 0.6, 40); parts.cap = cap.geometry();

  // pino ambientador... con forma de nave, que cuelga y se balancea
  const orn = new Cab(3000);
  orn.cyl(V(0, 0, 0), V(0, -0.075, 0), 0.0008, 0.0008, 5, orn.I(M.CREMA));
  { const pts = [[0, 0], [0.012, -0.018], [0.010, -0.030], [0.026, -0.062], [0.020, -0.066], [0.030, -0.092], [0.008, -0.088], [0.006, -0.102], [-0.006, -0.102], [-0.008, -0.088], [-0.030, -0.092], [-0.020, -0.066], [-0.026, -0.062], [-0.010, -0.030], [-0.012, -0.018]].map(([x, y]) => new THREE.Vector2(x, y - 0.073));
    const f = THREE.ShapeUtils.triangulateShape(pts, []); for (const s of [1, -1]) for (const [a, b, c] of f) { const n = V(0, 0, s), q = (i) => V(pts[i].x, pts[i].y, s * 0.0012); orn.tri(q(a), q(b), q(c), n, n, n, n, orn.I(M.NARANJA, 0, 0.7)); } }
  parts.orn = { geo: orn.geometry(), pivot: V(0.255, yHead + 0.005, -1.00) };

  // el pato: copiloto de goma
  const pt = new Cab(6000);
  pt.sphere(V(0, 0.026, 0), 0.032, M.PATO, 0.6, 1.0, 0.80, 1.22); pt.sphere(V(0, 0.062, 0.018), 0.0215, M.PATO, 0.6); pt.sphere(V(0, 0.040, -0.036), 0.012, M.PATO, 0.6, 0.8, 0.8, 1.3);
  pt.sphere(V(0, 0.0585, 0.0405), 0.0085, M.NARANJA, 0.7, 1.15, 0.42, 1.15); for (const s of [-1, 1]) { pt.sphere(V(s * 0.0125, 0.069, 0.0335), 0.0036, M.NEGRO, 0.2); pt.sphere(V(s * 0.029, 0.030, -0.004), 0.015, M.PATO, 0.6, 0.45, 0.8, 1.35); }
  parts.duck = { geo: pt.geometry(), pivot: V(0.395, -0.322, -1.045), yaw: -0.35 };

  return { shell: S.geometry(), leds: G, decals: D, parts, screens, gauges, tubes };
}
