// La carrera: tramos de conducir y saltos en los que se trabaja la cabina.
import * as THREE from 'three';
import { roadX, roadY } from './world/track.js';
import { shared } from './world/hullmat.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), cl = THREE.MathUtils.clamp, lp = THREE.MathUtils.lerp, sm = THREE.MathUtils.smoothstep;
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));
export const BRIDGE = V(0, 2.42, 3.9);

const LINES = {
  salida: ['88 «Kraken»: Motores calientes. Aparta, 47, que mancho.', '13 «Yunque»: Hoy te rayo la pintura, chaval.', '05 «Paquita»: Buena carrera a todos. A todos menos al 47.'],
  salto: ['Canal 19: ¡Salto en curso! Que nadie saque el brazo por la ventanilla.', 'Canal 19: A la velocidad de la luz no hay arcén, señores.'],
  tocado: ['88 «Kraken»: ¡Eh, que esto es alquilado!', '13 «Yunque»: ¿Eso es todo lo que tienes?', '05 «Paquita»: ¡Mi madre, qué cañonazo!'],
  hundido: ['¡Me voy al arcén! ¡Me voy al arcén!', '¡Mayday! ¡Que alguien llame a la grúa!'],
  agujero: ['Canal 19: Agujero negro a la vista. Pegaos al disco y cargad, pero no os paséis.'],
  parada: ['13 «Yunque»: ¿Me lo ha devuelto? ¡Me lo ha devuelto!', '88 «Kraken»: Eso no vale.'],
  meta: ['Canal 19: ¡Recta final! ¡Pie a tabla!'],
};

export const ZONES = [
  { key: 'planet', name: 'Los anillos', len: 34, rocks: 0.95, kind: 0, c1: [0.62, 0.86, 1.0], c2: [0.16, 0.42, 1.0], cg: 1.15, sun: [1.0, 0.96, 0.90], sunI: 10, pen: 0.012, pl: { a: [0.20, 0.34, 0.48], b: [0.58, 0.66, 0.70], c: [0.80, 0.70, 0.56], atm: [0.30, 0.58, 1.0], dir: [-0.3746, 0.075, -0.927], sc: 9 }, expo: 0.92, gates: true },
  { key: 'hole', name: 'El agujero negro', len: 46, rocks: 0.42, kind: 1, c1: [1.0, 0.80, 0.50], c2: [1.0, 0.36, 0.08], cg: 1.9, sun: [1.0, 0.80, 0.56], sunI: 26, pen: 0.045, expo: 0.62 },
  { key: 'planet', name: 'La recta final', len: 30, rocks: 0.6, kind: 0, c1: [1.0, 0.62, 0.34], c2: [1.0, 0.16, 0.05], cg: 1.3, sun: [1.0, 0.56, 0.30], sunI: 13, pen: 0.018, pl: { a: [0.44, 0.16, 0.09], b: [0.72, 0.42, 0.26], c: [0.28, 0.09, 0.07], atm: [1.0, 0.42, 0.20], dir: [-0.33, 0.16, -0.93], sc: 11 }, expo: 0.95, last: true, gates: true },
];

export class Game {
  constructor(o) {
    Object.assign(this, o); // e, own, rivals, cab, fx, cur, gates, rocks, snd, ui, sun
    this.k = {}; this.mouse = { x: 0, y: 0, down: false }; this.head = { yaw: 0, pitch: -0.07 }; this.phase = 'titulo'; this.auto = false;
    this.world = o.e.space; this.q = new THREE.Quaternion(); this.qh = new THREE.Quaternion(); this.eu = new THREE.Euler(0, 0, 0, 'YXZ'); this.ray = V(); this.eye = V(); this.sunDir = V(0, 0, -1); this.sunCol = new THREE.Color(); this.time = 0; this.scale = 1; this.slow = 0; this.shake = 0; this.flash = 0; this.fov = 55; this.blur = 0;
    this.reset();
  }
  reset() {
    Object.assign(this, { s: 0, v: 0, x: roadX(0), y: roadY(0), vx: 0, vy: 0, yaw: 0, pitch: 0, roll: 0, ix: 0, iy: 0, energy: 0.35, shield: 1, hull: 1, sector: 0, pt: 0, raceT: 0, lever: 0, look: 0, up: 0, upCd: 0, parry: 0, coolF: 0, glitch: 0, gx: 0, gz: 0, boost: 0, stat: { par: 0, rec: 0, hits: 0, kills: 0 }, combo: 0, ready: false, said: {}, talk: 0, blackT: 0, alarm: [0, 0], red: 0, nextGate: 2.5, gateN: 0, turretYaw: 0, turretPitch: 0, crack: 0, warp: 0, fall: [] });
    this.gun = { '-1': { st: 'lista', t: 0, z: [0.60, 0.78], pf: 0 }, 1: { st: 'lista', t: 0, z: [0.60, 0.78], pf: 0 } };
    const L = [[-8.2, 0.5, -13, 1.1], [8.4, -0.5, -21, 2.0], [-3.2, 3.0, -72, 4.2]];
    this.rivals.forEach((r, i) => { Object.assign(r, { lx: L[i][0], ly: L[i][1], z: L[i][2], tz: L[i][2], lead: L[i][3], hp: 1, sh: 1, dead: 0, out: false, vol: null, next: 3 + i * 1.7, wob: i * 2.1, weak: -2, roll: 0, x: 0, y: 0, dx: 0 }); r.ship.group.visible = true; });
    this.fx.scrap.forEach((g) => g.L.forEach((c) => (c.on = false))); this.setZone(0);
  }
  setZone(i, tunnel = false) {
    const e = this.e, Z = ZONES[i]; this.sector = i; this.zt = 0; this.gates.clear(); this.rocks.clear();
    if (tunnel) { e.zone = 'tunnel'; this.rocks.density = 0; this.cur.m.visible = false; return; }
    e.zone = Z.key; this.rocks.density = Z.rocks; this.rocks.mat.userData.u.uKind.value = Z.kind; this.cur.m.visible = true;
    const u = this.cur.m.material.uniforms; u.uC1.value.setRGB(...Z.c1); u.uC2.value.setRGB(...Z.c2); u.uGain.value = Z.cg;
    if (Z.pl) { const p = e.sky.planet.uniforms; p.uPlA.value.setRGB(...Z.pl.a); p.uPlB.value.setRGB(...Z.pl.b); p.uPlC.value.setRGB(...Z.pl.c); p.uAtm.value.setRGB(...Z.pl.atm); p.uSun.value.set(...Z.pl.dir).normalize(); p.uSunCol.value.setRGB(...Z.sun).multiplyScalar(Z.pl.sc); }
    this.bh = { r: 0, a: 1.45 }; this.orbit(0);
  }
  // recorrido alrededor del agujero: entra de frente, se pega al disco y sale
  orbit(dt) {
    const t = this.zt, b = this.bh, TM = 27; const r = t < TM ? 7.4 + 27 * Math.pow((TM - t) / TM, 2) : 7.4 + 13 * Math.pow((t - TM) / 22, 2); b.a += dt * 0.20 * Math.pow(9 / Math.max(r, 5), 1.9); const h = 0.62 + 2.9 * Math.pow(cl((TM - t) / TM, 0, 1), 1.4) + 1.0 * Math.pow(cl((t - TM) / 22, 0, 1), 1.3) + this.pitch * 1.4; b.r = r; b.h = Math.max(0.34, h); b.p = V(Math.cos(b.a) * r, b.h, Math.sin(b.a) * r);
  }
  setSky(dt) {
    const e = this.e, Z = ZONES[this.sector]; if (e.zone === 'tunnel') { e.skyQ.identity(); e.skyCam.set(0, 0, 0); return; }
    this.zt += dt * (0.35 + 0.65 * cl(this.v / 34, 0, 1.3)); let pos, fw, roll;
    if (Z.key === 'hole') { const p0 = this.bh.p.clone(); const sv = [this.zt, this.bh.a]; this.orbit(dt * (0.35 + 0.65 * cl(this.v / 34, 0, 1.3))); pos = this.bh.p; const a = this.bh.a, z = this.zt; this.zt += 0.4; this.orbit(0.4); fw = this.bh.p.clone().sub(pos); this.zt = z; this.bh.a = a; this.orbit(0); void sv; void p0; fw.y *= 0.4; fw.normalize(); roll = -0.10 - 0.26 * sm(this.zt, 6, 20) + 0.14 * sm(this.zt, 30, 44); }
    else { const t = this.zt, a = (Z.last ? -0.30 : -0.42) + 0.20 * Math.sin(t * 0.085); fw = V(Math.sin(a), -0.004, -Math.cos(a)).normalize(); pos = V(1.7, 0.030, 1.25).addScaledVector(V(-0.43, 0, -0.9), 0.0065 * t); pos.y = 0.030 - 0.0002 * t; roll = 0.10 + 0.16 * Math.cos(t * 0.085); if (Z.last) { pos.y = 0.055; roll = -0.12 - 0.12 * Math.cos(t * 0.1); } }
    const z = fw.clone().negate(), x = V(0, 1, 0).cross(z).normalize(), y = z.clone().cross(x); const m = new THREE.Matrix4().makeBasis(x, y, z); this.q.setFromRotationMatrix(m).multiply(this.qh.setFromAxisAngle(V(0, 0, 1), roll)); e.skyQ.copy(this.q).invert(); e.skyCam.copy(pos);
  }
  say(k, force) { const L = LINES[k]; if (!L || (this.talk > 0 && !force)) return; const i = (this.said[k] = ((this.said[k] ?? Math.floor(Math.random() * L.length)) + 1) % L.length); this.ui.radio(L[i]); this.talk = 3.6; this.snd.radio(); }

  start() { this.reset(); this.phase = 'parrilla'; this.pt = 0; this.cd = 4; this.ui.title(false); this.ui.big('', ''); this.say('salida', true); }
  get place() { return 1 + this.rivals.filter((r) => r.lead > 0 && !r.out).length; }

  // ----- acciones
  press(a) {
    const P = this.phase;
    if (a === 'claxon') { this.snd.horn(); this.shake = Math.max(this.shake, 0.12); return; }
    if (a === 'palanca') { if (P === 'tramo' && this.ready && !ZONES[this.sector].last) this.charge(); else if (P === 'tramo' && ZONES[this.sector].last && this.energy >= 0.34 && this.boost <= 0) { this.energy -= 0.34; this.boost = 2.6; this.lever = 1; this.snd.lever(); this.snd.whoosh(0, 2); this.ui.pop('¡A FONDO!', 'naranja'); } else if (P === 'salto') this.press('escudo'); else if (P === 'tramo') { this.lever = 0.35; this.snd.click(700); this.ui.pop('Falta energía', 'hueso'); } return; }
    if (a === 'escudo') { if (this.upCd > 0 || (P !== 'salto' && P !== 'tramo')) return; this.up = 0.34; this.upCd = 0.62; this.snd.tone(320, 760, 0.18, 0.20, { type: 'triangle' }); this.own.shield.material.uniforms.uUp.value = 0.9; return; }
    if (a === 'izq' || a === 'der') { if (P === 'salto') { const s = a === 'izq' ? -1 : 1; this.look = this.look === s ? 0 : s; this.snd.click(900); } return; }
    if (a === 'frente') { if (P === 'salto') this.look = 0; return; }
    if (a === 'fuego') { if (P === 'salto') this.broadside(); else if (P === 'tramo') this.trigger = true; }
  }
  charge() { this.phase = 'carga'; this.pt = 0; this.snd.lever(); this.snd.charge(1.5); this.ui.hint(''); this.ui.pop('¡AGÁRRATE!', 'naranja'); this.lever = 1; }

  // andanada de costado con recarga a tiempo
  broadside() {
    const s = this.look; if (!s) { this.ui.pop('Gírate a un lado: A o D', 'hueso'); return; } const g = this.gun[s];
    if (g.st === 'recarga') { if (g.t >= g.z[0] && g.t <= g.z[1]) { g.st = 'lista'; g.pf = Math.min(3, g.pf + 1); this.stat.rec++; this.snd.good(); this.ui.pop(g.pf > 1 ? `¡CLAVADA ×${g.pf}!` : '¡CLAVADA!', 'verde'); } else { g.st = 'atasco'; g.t = 0; g.pf = 0; this.snd.bad(); this.ui.pop('Se ha atascado', 'rojo'); } return; }
    if (g.st !== 'lista') { this.snd.click(400); return; }
    const r = this.rivals.find((q) => q.side === s && !q.out && !q.dead); const pf = g.pf; this.cab.kick[s < 0 ? 'fireL' : 'fireR'] = 1; g.st = 'espera'; g.t = 0; const a0 = 0.46 + Math.random() * 0.22; g.z = [a0, a0 + 0.17 - Math.min(0.05, pf * 0.018)];
    const guns = this.own.ship.data.guns.filter((q) => q.s === s).slice(1, 9), n = 4 + pf * 2, aim = this.aimZ ?? 0;
    for (let i = 0; i < n; i++) this.later(i * 0.055, () => {
      const q = guns[i % guns.length], a = V(...q.p).add(this.own.ship.group.position); const b = r ? V(r.x - s * 2.35, r.y - 0.1 + (Math.random() - 0.5) * 1.0, r.z + aim + (Math.random() - 0.5) * 1.5) : V(a.x + s * 90, a.y + (Math.random() - 0.5) * 6, a.z - 14 - Math.random() * 10);
      this.fx.shoot(a, b, { speed: 58, c: pf ? [4, 11, 17] : [3, 7.5, 13], w: 0.030 + 0.006 * pf, k: 1.1, hit: r ? (p) => this.hurt(r, p, i, aim, (1 + pf * 0.28) * (3.6 / n)) : null }); this.shake = Math.max(this.shake, 0.32 + 0.08 * pf); this.snd.cannon(s * 0.5, 0.8); this.gx += -s * 0.9;
    });
  }
  hurt(r, p, i, aim, m) {
    if (r.dead || r.out) return; const crit = Math.abs(aim - r.weak) < 1.5; let d = 0.031 * m * (crit ? 2.1 : 1); this.stat.hits++;
    if (r.sh > 0.02 && !crit) { r.sh = Math.max(0, r.sh - d * 2.2); r.shield.hit(p.clone().sub(r.ship.group.position), 0.8); this.fx.sparks(p, 16, 6, { c: [2, 7, 13], w: 0.012, life: 0.5 }); this.fx.light(p, [2, 6, 11], 2.2, 0.25); this.snd.hit(this.look * 0.4, true); }
    else { r.hp -= d; const R = crit ? 1.25 : 0.72; this.fx.explode(p, R * (0.8 + Math.random() * 0.5), { dir: V(-Math.sign(r.x - this.x), 0.3, 0.2), sparks: crit ? 30 : 16, chunks: crit ? 6 : 3 }); this.snd.boom(crit ? 0.8 : 0.45, this.look * 0.5); r.roll += (Math.random() - 0.5) * 0.05; r.dx += Math.sign(r.x - this.x) * 0.4; }
    if (crit && i === 0) { this.ui.pop('¡PUNTO DÉBIL!', 'naranja'); r.weak = -5.5 + Math.random() * 10; }
    if (r.hp <= 0) this.sink(r); else if (Math.random() < 0.12) this.say('tocado');
  }
  sink(r) {
    r.dead = 0.001; r.vol = null; this.stat.kills++; r.lead = Math.min(r.lead, 0) - 6; this.say('hundido', true); this.ui.pop(`¡FUERA EL ${r.n}!`, 'naranja', true); const sd = Math.sign(r.x - this.x) || 1;
    for (let i = 0; i < 11; i++) this.later(i * 0.15 + Math.random() * 0.08, () => { this.fx.explode(V(r.x - sd * (1.2 + Math.random()), r.y + (Math.random() - 0.3) * 1.4, r.z - 8 + Math.random() * 15), 0.9 + Math.random() * 1.5, { dir: V(-sd, 0.4, 0), chunks: 12 }); this.snd.boom(0.7, sd * 0.5); this.shake = Math.max(this.shake, 0.6); });
    this.later(1.75, () => { this.fx.explode(V(r.x, r.y, r.z + 3), 4.2, { sparks: 220, chunks: 42, life: 3.2 }); this.snd.boom(1.4, sd * 0.4); this.shake = 1.5; this.flash = Math.max(this.flash, 0.5); });
  }
  later(t, f) { this.fall.push({ t: this.time + t, f }); }
  damage(d, side, p) {
    const pn = side * 0.6; if (this.shield > 0.01) { this.shield = Math.max(0, this.shield - d); this.own.shield.hit(p, 1.2); this.snd.hit(pn, true); this.shake = Math.max(this.shake, 0.55); } else { this.hull = Math.max(0, this.hull - d * 0.75); this.snd.hit(pn, false); this.shake = Math.max(this.shake, 1.1); this.glitch = 1; this.crack = Math.min(1, this.crack + 0.22); const q = p.clone().add(this.own.ship.group.position); this.fx.explode(q, 0.9, { dir: V(side, 0.6, 0) }); }
    this.gx += side * 2.2; this.red = Math.max(this.red, 0.35); if (this.hull <= 0) { this.hull = 0.35; this.shield = 0.4; this.v *= 0.35; for (const r of this.rivals) r.lead += 1.6; this.ui.pop('MOTORES TOCADOS', 'rojo', true); this.snd.boom(1.2); }
  }

  // ----- un paso de simulacion
  update(dt0) {
    dt0 = Math.min(dt0, 0.05); this.slow = Math.max(0, this.slow - dt0); const dt = dt0 * (this.slow > 0 ? 0.22 : 1); this.time += dt; this.pt += dt; this.e.time = this.time; shared.uTime.value = this.time;
    for (let i = this.fall.length - 1; i >= 0; i--) if (this.time >= this.fall[i].t) { const f = this.fall[i].f; this.fall.splice(i, 1); f(); }
    const P = this.phase, Z = ZONES[this.sector], ui = this.ui; this.talk = Math.max(0, this.talk - dt); if (this.auto) this.pilot(dt);
    // entrada
    const kx = (this.k.der ? 1 : 0) - (this.k.izq ? 1 : 0), ky = (this.k.sube ? 1 : 0) - (this.k.baja ? 1 : 0); const drive = P === 'tramo' || P === 'parrilla'; this.ix = damp(this.ix, drive ? cl(kx + (this.tx || 0), -1, 1) : 0, 7, dt); this.iy = damp(this.iy, drive ? cl(ky + (this.ty || 0), -1, 1) : 0, 7, dt);
    let vt = 34;
    if (P === 'titulo') vt = 26; else if (P === 'parrilla') { vt = 0; const c = Math.ceil(this.cd - this.pt); if (c !== this.lc) { this.lc = c; if (c > 0 && c <= 3) { ui.big(String(c), Z.name); this.snd.beep(false); } } vt = this.pt > 1 ? 1.5 : 0; if (this.pt >= this.cd) { this.phase = 'tramo'; this.pt = 0; ui.big('¡YA!', ''); this.snd.beep(true); this.snd.whoosh(0, 2); this.shake = 0.7; this.lc = null; ui.hint('Sigue la corriente de luz: carga el salto'); } }
    if (P === 'tramo') vt = 34 * (Z.key === 'hole' ? 1 + 0.75 * sm(this.zt, 8, 24) : 1) * (this.boost > 0 ? 1.75 : 1) * (0.78 + 0.22 * this.onRoad || 1);
    if (P === 'carga') vt = 34 + 90 * Math.pow(this.pt / 1.5, 3); if (P === 'salto') vt = 900; if (P === 'meta') vt = 20;
    this.v = P === 'salto' ? 900 : damp(this.v, vt, P === 'parrilla' ? 1 : 0.9, dt); this.boost = Math.max(0, this.boost - dt); this.s += (P === 'salto' ? 0 : this.v) * dt; this.e.travel += this.v * dt;
    this.fly(dt, P); this.setSky(dt); this.phaseStep(dt, P, Z); this.field(dt, P, Z); this.foes(dt, P, Z); this.lights(dt, P, Z); this.view(dt, dt0, P, Z); this.panel(dt0, P, Z);
  }
  fly(dt, P) {
    const v = Math.min(this.v, 70), k = P === 'tramo' ? 1 : 0.15; const gx0 = this.vx, gy0 = this.vy;
    this.yaw = damp(this.yaw, this.ix * 0.27, 1.25, dt); this.pitch = damp(this.pitch, this.iy * 0.15, 1.35, dt); // pesa: tarda en meter el morro
    this.vx = damp(this.vx, Math.sin(this.yaw) * v * 1.05 * k, 1.05, dt); this.vy = damp(this.vy, Math.sin(this.pitch) * v * 0.95 * k, 1.2, dt); this.x += this.vx * dt; this.y += this.vy * dt; this.roll = damp(this.roll, -this.ix * 0.20 - this.vx * 0.012, 1.5, dt);
    if (P === 'tramo' || P === 'titulo' || P === 'parrilla' || P === 'meta') { const cx = roadX(this.s), cy = roadY(this.s), dx = this.x - cx, dy = this.y - cy; const d = Math.hypot(dx, dy * 1.25); this.onRoad = 1 - sm(d, 2.6, 4.6); const lim = P === 'tramo' ? 12 : 0.5; if (d > lim) { const p = (d - lim) * (P === 'tramo' ? 0.9 : 2.5); this.vx -= (dx / d) * p * dt * 6; this.vy -= (dy / d) * p * dt * 6; } }
    this.gx = damp(this.gx + (this.vx - gx0) * 0.55, 0, 5, dt); this.gy = this.vy - gy0;
    if (P === 'salto') { this.ax = 0.10 * Math.sin(this.time * 1.3); }
    const g = this.own.ship.group; g.position.set(this.x, this.y, 0); this.eu.set(this.pitch, -this.yaw, this.roll); g.quaternion.setFromEuler(this.eu); this.e.shipQ.copy(g.quaternion);
  }
  phaseStep(dt, P, Z) {
    const ui = this.ui, e = this.e; this.upCd = Math.max(0, this.upCd - dt); this.up = Math.max(0, this.up - dt); this.parry = Math.max(0, this.parry - dt * 2.4); this.coolF = Math.max(0, this.coolF - dt); this.own.shield.material.uniforms.uUp.value = damp(this.own.shield.material.uniforms.uUp.value, 0, 5, dt); if (P !== 'titulo' && P !== 'fin' && P !== 'meta') this.raceT += dt;
    for (const s of [-1, 1]) { const g = this.gun[s]; if (g.st === 'espera') { g.t += dt; if (g.t > 0.42) { g.st = 'recarga'; g.t = 0; } } else if (g.st === 'recarga') { g.t += dt / 1.25; if (g.t >= 1) { g.st = 'lista'; g.pf = 0; this.snd.click(1200); } } else if (g.st === 'atasco') { g.t += dt; if (g.t > 1.5) { g.st = 'lista'; this.snd.click(1200); } } }
    if (P === 'titulo') { this.zt = 9 + ((this.pt * 0.9) % 30); }
    if (P === 'tramo') {
      if (this.boost <= 0) this.lever = damp(this.lever, 0, 5, dt); const near = Z.key === 'hole' ? 0.5 + 1.9 * sm(this.zt, 9, 24) : 1; const was = this.ready; this.energy = cl(this.energy + dt * this.onRoad * near * (Z.last ? 0.075 : Z.key === 'hole' ? 0.034 : 0.026) + dt * (this.pt > Z.len ? 0.035 : 0.005), 0, 1); this.ready = this.energy >= 0.999 && !Z.last; if (this.ready && !was) { ui.hint('ESPACIO: tira de la palanca'); this.snd.good(); } this.shield = cl(this.shield + dt * 0.022, 0, 1);
      if (Z.key === 'hole' && this.zt > 1.2 && !this.said.bh) { this.said.bh = 1; this.say('agujero', true); }
      if (Z.last) { if (this.pt > Z.len - 7 && !this.fin) { this.fin = this.gates.spawn(this.s, -(this.v * 6.2), 1); this.say('meta', true); } if (this.fin && this.fin.z > -2) { this.fin = null; this.finish(); } }
      if (this.pt > Z.len + 8 && !Z.last) for (const r of this.rivals) if (!r.out) r.lead += dt * 0.22;
      if (this.trigger || this.mouse.down) { this.trigger = false; this.forward(); }
    }
    if (P === 'carga') { const k = this.pt / 1.5; this.shake = Math.max(this.shake, 0.25 + 0.8 * k * k); if (this.pt >= 1.5) this.enterWarp(); }
    if (P === 'salto') { this.warp = damp(this.warp, 1, 4, dt); this.lever = damp(this.lever, 0.0, 1.2, dt); if (this.pt > this.warpLen - 2.2 && !this.warn) { this.warn = true; ui.hint('Salimos del salto: ¡al frente!'); this.look = 0; this.snd.charge(2.0); } if (this.pt >= this.warpLen) this.exitWarp(); }
    if (P === 'meta' && this.pt > 4.2) { this.phase = 'fin'; ui.results(this); }
  }
  enterWarp() {
    this.phase = 'salto'; this.pt = 0; this.warpLen = 25; this.warn = false; this.energy = 0; this.ready = false; this.flash = 5; this.shake = 1.8; this.snd.jump(); this.warp = 0.3; this.setZone(this.sector, true); this.next = this.sector + 1; this.vx = this.vy = 0; this.look = 0; const A = this.rivals.filter((r) => !r.out && !r.dead).sort((a, b) => Math.abs(a.lead) - Math.abs(b.lead)).slice(0, 2); this.rivals.forEach((r) => { r.side = 0; }); A.forEach((r, i) => { r.side = i ? 1 : -1; r.next = 2.6 + i * 2.2; r.vol = null; r.z = i ? 9 : -9; r.weak = -4 + Math.random() * 7; r.sh = Math.max(r.sh, 0.35); });
    this.ui.big('VELOCIDAD DE LA LUZ', ''); this.ui.hint('A y D: girarte · clic: andanada · ESPACIO: escudo justo antes del golpe'); this.later(1.6, () => this.say('salto', true));
  }
  exitWarp() { this.phase = 'tramo'; this.pt = 0; this.flash = 6; this.shake = 1.4; this.snd.exit(); this.warp = 0; this.setZone(this.next); this.energy = Math.min(0.5, this.energy); this.v = 90; this.x = roadX(this.s); this.y = roadY(this.s); this.look = 0; this.blackT = 1.8; this.nextGate = 3; this.gateN = 0; this.fin = null; this.rivals.forEach((r) => { if (r.dead) { r.dead = 0; r.hp = 0.5; r.out = true; r.ship.group.visible = false; } r.vol = null; r.z = r.lead > 0 ? -16 - r.lead * 8 : 3; }); this.ui.big(ZONES[this.sector].name.toUpperCase(), ''); this.ui.hint(ZONES[this.sector].last ? 'ESPACIO: turbo si tienes energía' : 'Pégate al disco: cuanto más cerca, más carga'); }
  finish() { this.phase = 'meta'; this.pt = 0; this.pl = this.place; this.flash = 2.2; this.snd.horn(); this.ui.big(this.pl === 1 ? '¡GANAS!' : `${this.pl}º`, 'Meta'); for (let i = 0; i < 16; i++) this.later(i * 0.16, () => { this.fx.explode(V(this.x + (Math.random() - 0.5) * 26, this.y + 2 + Math.random() * 7, -24 - Math.random() * 22), 1.4 + Math.random() * 1.6, { hot: 1.3, chunks: 0, sparks: 110 }); this.snd.boom(0.4); }); }

  // cañones de proa hacia donde apunta el raton
  forward() {
    if (this.coolF > 0) return; this.coolF = 0.26; const T = this.own.ship.turrets, i = (this.ti = ((this.ti || 0) + 1) % T.length), t = T[i]; let best = null, ba = 0.055; const d = V();
    for (const c of this.rocks.all) { if (!c.on || c.far || c.p.z > -12 || c.p.z < -230) continue; d.copy(c.p).sub(this.eye); const L = d.length(); const a = Math.acos(cl(d.dot(this.ray) / L, -1, 1)) - c.s / L; if (a < ba) { ba = a; best = c; } }
    let rv = null; if (!best) for (const r of this.rivals) { if (r.out || r.dead || r.z > -6) continue; d.set(r.x, r.y, r.z).sub(this.eye); const L = d.length(), a = Math.acos(cl(d.dot(this.ray) / L, -1, 1)) - 2.6 / L; if (a < 0.03) rv = r; }
    const m = V(0, 0, 0), tp = best ? best.p.clone() : rv ? V(rv.x + (Math.random() - 0.5) * 2, rv.y + (Math.random() - 0.5), rv.z + 5) : this.eye.clone().addScaledVector(this.ray, 170); t.g.getWorldPosition(m); m.y += 0.15; const L = m.distanceTo(tp), sp = 150, tt = L / (sp + (best ? this.v : 0)); if (best) tp.z += this.v * tt; const dir = tp.clone().sub(m).normalize(); m.addScaledVector(dir, 2.1); t.kick = 1; this.shake = Math.max(this.shake, 0.22); this.snd.cannon((i ? 1 : -1) * 0.12, 0.62);
    for (const s of [-0.2, 0.2]) { const a = m.clone(); a.x += s; const b = tp.clone(); b.x += s * 0.4; this.fx.shoot(a, b, { speed: L / tt, c: [4, 9, 15], w: 0.026, k: 0.9, hit: s < 0 ? null : (p) => { if (best && best.on) { this.fx.explode(best.p, 0.55 + best.s * 0.8, { sparks: 40, chunks: 0, hot: 0.9 }); this.fx.sparks(best.p, 34, 9, { c: [4, 7, 10], w: 0.014 }); this.rocks.shatter(best, V(0, 0, 0.4), 5); this.snd.boom(0.35); this.energy = Math.min(1, this.energy + 0.006); } else if (rv && !rv.out) { rv.hp -= 0.012; rv.lead -= 0.05; this.fx.explode(p, 0.5, { sparks: 20, chunks: 4 }); } } }); }
  }

  field(dt, P, Z) { // rocas, aros y corriente
    const v = P === 'salto' ? 0 : this.v; this.rocks.update(dt, v, this.s, this.x, this.y); this.gates.update(dt, v); const u = this.cur.m.material.uniforms; u.uS.value = this.s; u.uOn.value = damp(u.uOn.value, P === 'tramo' ? this.onRoad : 0, 5, dt); this.fx.drift = P === 'salto' ? 150 : 24 + this.v * 1.1; if (P !== 'tramo') return;
    this.nextGate -= dt; if (Z.gates && this.nextGate <= 0 && this.pt < Z.len - (Z.last ? 9 : 0)) { this.nextGate = 4.4; this.gates.spawn(this.s, -(this.v * 5.4), 0); }
    for (const q of this.gates.list) if (q.on && !q.done && q.z > -3) { q.done = true; const d = Math.hypot(q.x - this.x, q.y - this.y); if (d < 5.6 * q.g.scale.x) { q.lit = 1; this.energy = Math.min(1, this.energy + 0.09); this.gateN++; this.snd.whoosh(0, 1.6); this.gflash = 1; this.ui.pop('+ energía', 'cian'); this.shake = Math.max(this.shake, 0.25); } else this.snd.whoosh(Math.sign(q.x - this.x) * 0.7, 0.8); }
    for (const c of this.rocks.all) { if (!c.on || c.hit || c.p.z < -13.5 || c.p.z > 9.5) continue; const dx = c.p.x - this.x, dy = c.p.y - this.y; if (Math.abs(dx) < 2.3 + c.s * 0.8 && Math.abs(dy) < 1.2 + c.s * 0.8) { c.hit = true; const p = V(cl(dx, -2.4, 2.4), cl(dy, -1.2, 1.2), c.p.z); this.damage(0.10 + 0.10 * c.s, Math.sign(dx) || 1, p); this.v *= 0.80; this.fx.explode(c.p, 0.6 + c.s * 0.7, { sparks: 60, chunks: 9, dir: V(Math.sign(dx), 0.4, 0.4) }); this.rocks.shatter(c, V(Math.sign(dx), 0.3, 0.2), 6); this.vx -= Math.sign(dx) * 1.6; } else if (!c.near && c.p.z > 1 && Math.hypot(dx, dy) < 9) { c.near = true; this.snd.whoosh(cl(dx / 6, -0.9, 0.9), 0.5 + c.s * 0.4); } }
  }

  foes(dt, P, Z) {
    const tun = P === 'salto'; this.alarm[0] = this.alarm[1] = 0; let warnT = null;
    for (const r of this.rivals) {
      r.ship.group.visible = !r.out && (!tun || !!r.side); r.roll = damp(r.roll, 0, 1.2, dt); r.dx = damp(r.dx, 0, 0.8, dt); if (r.out) continue; const w = this.time * 0.5 + r.wob;
      if (r.dead) { r.dead += dt; r.z += dt * (r.dead > 1.5 ? 26 * (r.dead - 1.5) + 3 : 1.2); r.roll += dt * 0.22 * (r.side || 1); r.ship.thrust = Math.max(0.05, 1 - r.dead); r.y -= dt * 0.7 * r.dead; r.x += dt * 0.9 * (r.side || 1); if (r.dead > 6) { r.out = true; r.ship.group.visible = false; } }
      else if (tun && !r.side) continue;
      else if (tun) { const tx = this.x + r.side * (7.4 + 0.7 * Math.sin(w * 1.3)) + r.dx, ty = this.y + 2.0 + 0.55 * Math.sin(w); r.x = this.pt < 0.05 ? tx : damp(r.x, tx, 1.5, dt); r.y = this.pt < 0.05 ? ty : damp(r.y, ty, 1.4, dt); r.z = damp(r.z, 1.6 * Math.sin(w * 0.8) + r.side, 0.9, dt); r.ship.thrust = 1; this.volley(r, dt); if (r.vol && r.vol.st === 0) { this.alarm[r.side < 0 ? 0 : 1] = 1; if (warnT === null || r.vol.t < warnT.t) warnT = r.vol; } }
      else {
        if (P === 'tramo') { const slow = 1.05 * (1 - this.onRoad) + (34 - Math.min(34, this.v)) * 0.05 - (this.boost > 0 ? 0.62 : 0) - 0.10 - (1 - r.hp) * 0.25; r.lead += dt * (slow * 0.55 + 0.05 * Math.sin(w)); }
        const z = r.lead > 0 ? -8 - Math.min(9, r.lead) * 7.5 : Math.min(30, 1.5 - r.lead * 4.5); r.z = damp(r.z, z + 1.5 * Math.sin(w), 0.55, dt); const tx = roadX(this.s - r.z) + r.lx + Math.sin(w * 1.4) * 0.9 + r.dx, ty = roadY(this.s - r.z) + r.ly + Math.sin(w * 0.9) * 0.5; const ox = r.x; r.x = P === 'parrilla' || P === 'titulo' ? tx : damp(r.x, tx, 1.6, dt); r.y = P === 'parrilla' || P === 'titulo' ? ty : damp(r.y, ty, 1.6, dt); r.vx = dt > 0 ? (r.x - ox) / dt : 0; r.roll = damp(r.roll, cl(-(r.vx || 0) * 0.02, -0.25, 0.25), 2, dt); r.ship.thrust = P === 'parrilla' ? 0.25 + 0.3 * Math.random() : 1;
        const dx = r.x - this.x, dy = r.y - this.y; if (Math.abs(r.z) < 17 && Math.abs(dx) < 5.0 && Math.abs(dy) < 2.6 && P === 'tramo') { const sd = Math.sign(dx) || 1; this.vx -= sd * dt * 24; r.dx += sd * dt * 9; if (!(r.bump > this.time)) { r.bump = this.time + 0.7; const p = V(this.x + sd * 2.4, this.y + dy * 0.4, cl(r.z, -9, 5)); this.fx.sparks(p, 190, 13, { dir: V(0, 0.2, 0.9), life: 1.2, w: 0.024 }); this.fx.chunks(p, 12, 4, 0.16); this.fx.light(p, [10, 6, 3], 3, 0.4); this.shake = 1.2; this.snd.boom(0.7, sd * 0.4); this.gx -= sd * 4; this.shield = Math.max(0, this.shield - 0.05); r.hp -= 0.03; r.lead -= 0.15; } }
        if (P === 'tramo') { r.next -= dt; if (r.next <= 0) { r.next = 2.6 + Math.random() * 3.2; this.snipe(r); } }
      }
      r.ship.group.position.set(r.x, r.y, r.z); this.eu.set(0, tun ? 0 : -cl((r.vx || 0) * 0.012, -0.15, 0.15), r.roll); r.ship.group.quaternion.setFromEuler(this.eu);
    }
    this.warnV = warnT; if (tun && !this.rivals.some((r) => r.side && !r.out && !r.dead) && !this.free) { this.free = true; this.ui.hint('Vía libre: disfruta de las vistas'); } if (!tun) this.free = false;
  }
  // en los tramos se tiran entre ellos y a nosotros
  snipe(r) {
    const o = this.rivals.filter((q) => q !== r && !q.out && Math.abs(q.z - r.z) < 40); const me = Math.random() < 0.5 || !o.length, t = me ? null : o[(Math.random() * o.length) | 0]; const tx = me ? this.x : t.x, sd = Math.sign(tx - r.x) || 1, n = 3 + ((Math.random() * 3) | 0); const pan = cl((r.x - this.x) / 10, -0.8, 0.8);
    for (let i = 0; i < n; i++) this.later(i * 0.09, () => { if (r.out) return; const g = r.ship.data.guns.filter((q) => q.s === sd), q = g[(i * 2 + 1) % g.length]; const a = V(...q.p).add(r.ship.group.position); const lz = me ? -9 + Math.random() * 13 : t.z - 6 + Math.random() * 10; const b = me ? V(this.x - sd * 2.7, this.y + (Math.random() - 0.4) * 1.6, lz) : V(t.x - sd * 2.4, t.y + Math.random() - 0.4, lz); this.fx.shoot(a, b, { speed: 52, c: [14, 4.2, 1.0], w: 0.026, k: 0.8, hit: (p) => { if (me) { if (this.phase === 'tramo') this.damage(0.028, -sd, p.clone().sub(this.own.ship.group.position)); } else { t.shield.hit(p.clone().sub(t.ship.group.position), 0.7); if (Math.random() < 0.6) { this.fx.explode(p, 0.55 + Math.random() * 0.7, { sparks: 26, chunks: 5 }); t.hp = Math.max(0.2, t.hp - 0.012); } this.snd.enemy(pan); } } }); this.snd.enemy(pan); });
  }
  // andanada enemiga con aviso: se puede devolver
  volley(r, dt) {
    if (!r.vol) { if (this.pt > this.warpLen - 3.2) return; r.next -= dt; if (r.next <= 0) { r.vol = { st: 0, t: 1.25, r }; this.snd.alarm(r.side * 0.8); } return; }
    const q = r.vol; q.t -= dt; const sd = -r.side; if (q.st === 0) { if (Math.random() < dt * 26) { const g = r.ship.data.guns.filter((a) => a.s === sd), k = g[(Math.random() * g.length) | 0]; this.fx.sparks(V(...k.p).add(r.ship.group.position), 3, 2.2, { c: [9, 2.2, 0.6], w: 0.02, life: 0.35 }); }
      if (q.t <= 0.30 && !q.shot) { q.shot = true; const g = r.ship.data.guns.filter((a) => a.s === sd); for (let i = 0; i < 6; i++) { const k = g[1 + i], a = V(...k.p).add(r.ship.group.position), b = V(this.x + r.side * 3.5, this.y + 1.2 + Math.random() * 1.6, k.p[2] + 3 + (Math.random() - 0.5) * 2); this.fx.shoot(a, b, { speed: a.distanceTo(b) / 0.30, c: [16, 4.4, 1.0], w: 0.034, k: 1.1 }); } this.snd.cannon(r.side * 0.8, 0.7); }
      if (q.t <= 0) {
        r.vol = null; r.next = 1.5 + Math.random() * 2.2 + (this.rivals.filter((a) => a.side && !a.dead && !a.out).length > 1 ? 1.2 : 0); const hp = (i) => V(r.side * 3.5, 1.1 + Math.random() * 1.5, -1.5 + i * 1.9);
        if (this.up > 0) { this.stat.par++; this.combo++; this.parry = 1; this.slow = 0.16; this.flash = Math.max(this.flash, 0.7); this.shake = Math.max(this.shake, 0.8); this.snd.parry(r.side * 0.6); this.ui.pop(this.combo > 1 ? `¡DEVUELTA ×${this.combo}!` : '¡DEVUELTA!', 'cian', true); this.shield = Math.min(1, this.shield + 0.18); this.energy = Math.min(0.5, this.energy + 0.09); this.upCd = 0; for (let i = 0; i < 5; i++) { const p = hp(i); this.own.shield.hit(p, 1.8); const a = p.clone().add(this.own.ship.group.position), b = V(r.x - r.side * 2.2, r.y + (Math.random() - 0.4), r.z - 5 + i * 2.2); this.later(0.02 * i, () => this.fx.shoot(a, b, { speed: 80, c: [5, 12, 18], w: 0.036, k: 0.6, hit: (pp) => { r.hp -= 0.036; this.fx.explode(pp, 1.0 + Math.random() * 0.5, { dir: V(-r.side, 0.3, 0) }); this.snd.boom(0.6, r.side * 0.5); if (r.hp <= 0 && !r.dead) this.sink(r); } })); } if (Math.random() < 0.4) this.say('parada'); }
        else { this.combo = 0; for (let i = 0; i < 4; i++) this.later(i * 0.05, () => this.damage(0.07, r.side, hp(i))); }
      } }
  }

  lights(dt, P, Z) {
    const e = this.e, c = this.sunCol, d = this.sunDir; let I = Z.sunI, pen = Z.pen;
    if (e.zone === 'tunnel') { const f = 1.35, k = Math.floor(this.time * f), p = (this.time * f) % 1, h = Math.sin(k * 127.1) * 43758.5, az = (h - Math.floor(h)) * 6.283; d.set(Math.cos(az) * 0.75, Math.abs(Math.sin(az)) * 0.7 + 0.12, -Math.cos(p * Math.PI) * 1.15).normalize(); const s = Math.pow(Math.sin(p * Math.PI), 1.4); I = 8.5 * s * this.warp; if (k % 3) c.setRGB(0.72, 0.88, 1.15); else c.setRGB(1.15, 0.80, 0.48); pen = 0.02; }
    else if (Z.key === 'hole') { const R = e.skyCam.length(); d.copy(e.skyCam).multiplyScalar(-1 / R); d.y += 0.10; d.normalize().applyQuaternion(e.skyQ); I = Z.sunI * Math.pow(10 / R, 1.35); c.setRGB(...Z.sun); }
    else { d.copy(e.sky.planet.uniforms.uSun.value).applyQuaternion(e.skyQ); c.setRGB(...Z.sun); }
    this.sun.position.copy(d).multiplyScalar(50).add(this.own.ship.group.position); this.sun.target.position.copy(this.own.ship.group.position); this.sun.target.position.z = -3; this.sun.position.z -= 3; this.sun.target.updateMatrixWorld(); this.sun.color.copy(c); this.sun.intensity = I; const cc = c.clone().multiplyScalar(I * (Z.key === 'hole' && e.zone !== 'tunnel' ? 1.0 : 0.85)); this.cab.setSun(d.clone().applyQuaternion(this.q.copy(e.shipQ).invert()), cc, pen); this.fx.sunDir = d; this.fx.sunCol = c.clone().multiplyScalar(I * 0.35); shared.uWarp.value = e.zone === 'tunnel' ? this.warp : 0; shared.uFlow.value = e.travel * 0.0016; this.cab.light.envK = e.zone === 'tunnel' ? 0.42 : 0.8; this.cab.u.uGiK.value = e.zone === 'tunnel' ? 1.9 : Z.key === 'hole' ? 2.6 : 2.2;
  }

  view(dt, dt0, P, Z) {
    const e = this.e, L = e.look, h = this.head, tun = P === 'salto'; this.shake = damp(this.shake, 0, 3.4, dt0); const t = this.time;
    // cabeza: mira a los lados en el salto y acompaña al agujero
    let ly = tun ? -this.look * 1.30 : 0, lp0 = tun && this.look ? -0.105 : -0.07; if (Z.key === 'hole' && !tun && P === 'tramo') ly -= 0.44 * sm(this.zt, 7, 19) * (1 - sm(this.zt, 29, 39)); if (P === 'titulo') ly += 0.16 * Math.sin(this.pt * 0.13); h.yaw = damp(h.yaw, ly - this.mouse.x * (tun && this.look ? 0.30 : 0.16) + this.ix * -0.05, 5.5, dt0); h.pitch = damp(h.pitch, lp0 + this.mouse.y * 0.10, 6, dt0);
    const sh = this.shake * this.shake * 0.020 + this.shake * 0.0035, n = (a, b) => Math.sin(t * a + b) * 0.6 + Math.sin(t * a * 2.3 + b * 3) * 0.4; const vib = 0.00035 + 0.0006 * cl(this.v / 60, 0, 1.6) + (P === 'carga' ? 0.002 * this.pt : 0); this.eu.set(h.pitch + n(47, 1) * (sh + vib) - this.iy * 0.012, h.yaw + n(41, 2) * (sh + vib), n(37, 3) * (sh * 1.3) - this.roll * 0.12); this.qh.setFromEuler(this.eu);
    e.cabCam.quaternion.copy(this.qh); e.cabCam.position.set(cl(-this.gx * 0.006, -0.05, 0.05) + n(23, 5) * sh * 0.5, n(29, 7) * sh * 0.6, cl(P === 'carga' ? 0.05 * this.pt : 0, 0, 0.09)); e.cam.quaternion.copy(e.shipQ).multiply(this.qh); this.eye.copy(BRIDGE).applyQuaternion(e.shipQ).add(this.own.ship.group.position); e.cam.position.copy(this.eye);
    let f = 55 + 5 * cl((this.v - 34) / 40, 0, 1); if (P === 'carga') f = 55 + 26 * Math.pow(this.pt / 1.5, 2.2); if (tun) f = lp(78, this.look ? 58 : 62, sm(this.pt, 0, 0.8)); this.fov = damp(this.fov, f, tun || P === 'carga' ? 12 : 3, dt0); e.setFov(this.fov);
    e.dust.position.set(this.x, this.y, 0); e.warp.position.set(this.x, this.y, 0); e.dust.visible = !tun; e.warp.visible = tun; e.stars.visible = !tun; const du = e.dust.material.uniforms; du.uLen.value = 0.25 + this.v * 0.030; du.uGain.value = 0.16 + 0.34 * cl(this.v / 60, 0, 1.4); du.uTravel.value = e.travel; const wu = e.warp.material.uniforms; wu.uLen.value = 62; wu.uGain.value = this.warp * 0.9; e.stars.material.uniforms.uStretch.value = P === 'carga' ? 2.6 * Math.pow(this.pt / 1.5, 3.2) : this.blackT > 1.4 ? (this.blackT - 1.4) * 1.5 : 0; e.warpAmt = this.warp;
    this.blackT = Math.max(0, this.blackT - dt); this.flash = damp(this.flash, 0, this.flash > 1 ? 5.5 : 7, dt0); L.flash = this.flash; L.flashCol = this.fc || (this.fc = new THREE.Color(1, 0.97, 0.92)); this.gflash = damp(this.gflash || 0, 0, 6, dt);
    let ex = Z.expo; if (Z.key === 'hole' && !tun) ex = lp(0.80, 0.40, sm(this.zt, 4, 22)) + 0.12 * sm(this.zt, 32, 46); if (tun) ex = this.look ? 0.92 : 0.74; ex *= 1 + 1.6 * Math.pow(cl(this.blackT / 1.8, 0, 1), 2); this.expo = damp(this.expo ?? ex, ex, this.blackT > 1.7 ? 60 : 4, dt0); L.expo = this.expo; L.bloom = tun ? 0.10 : 0.085; L.streak = tun ? 0.035 : 0.05; L.shaft = tun ? 1.1 : Z.key === 'hole' ? 0.85 + 0.45 * sm(this.zt, 9, 20) : 0.95; L.blur = (tun ? (this.look ? 0.0 : 0.10) : P === 'carga' ? 0.30 * Math.pow(this.pt / 1.5, 2) : this.boost > 0 ? 0.10 : 0.018 * cl(this.v / 60, 0, 1.5)); this.red = damp(this.red, 0, 5, dt0); L.red = this.red * 0.35; L.ca = 0.0016 + this.shake * 0.004;
    // rayo de punteria
    const ty = Math.tan((e.cam.fov * Math.PI) / 360), tx = ty * e.cam.aspect; this.ray.set(this.mouse.x * tx, this.mouse.y * ty, -1).normalize().applyQuaternion(e.cam.quaternion); if (tun && this.look) { const r = this.rivals.find((q) => q.side === this.look && !q.out); const X = (r ? r.x - this.look * 2.2 : this.x + this.look * 8) - this.eye.x; const k = X / (this.ray.x || 1e-3); this.aimZ = cl(this.eye.z + this.ray.z * k - (r ? r.z : 0), -9, 7); }
    // torretas hacia el punto de mira
    const loc = this.ray.clone().applyQuaternion(this.q.copy(e.shipQ).invert()); const ya = cl(Math.atan2(-loc.x, -loc.z), -1.1, 1.1), pa = cl(Math.asin(cl(loc.y, -1, 1)) + 0.03, -0.03, 0.5); this.turretYaw = damp(this.turretYaw, drive(P) ? ya : 0, 5, dt); for (const q of this.own.ship.turrets) q.g.rotation.y = this.turretYaw; void pa;
    const own = this.own.ship; own.lamps.material.uniforms.uRun.value = P === 'carga' ? 1 : tun ? 0.7 : this.ready ? 0.35 : 0; const tr = tun ? 3.2 : 0.35 + 1.1 * cl(this.v / 60, 0, 1.6) + (P === 'carga' ? 3 * this.pt : 0); for (const q of [own, ...this.rivals.map((r) => r.ship)]) { q.trails.material.uniforms.uGain.value = tr * (q === own ? 2.4 : 1.5); q.update(dt); } own.thrust = P === 'parrilla' ? 0.3 : 1; this.own.shield.tick(dt); this.rivals.forEach((r) => r.shield.tick(dt)); this.own.shield.position.copy(own.group.position); this.own.shield.quaternion.copy(own.group.quaternion);
    this.fx.update(dt, this.eye);
  }
  panel(dt, P, Z) {
    const tun = P === 'salto', T = 4, D = 1 / 3, pr = (this.sector + (tun ? 0.86 : cl(this.pt / Z.len, 0, 1) * 0.82)) * D; const g = (s) => { const q = this.gun[s], r = this.rivals.find((a) => a.side === s && !a.out); return { state: q.st === 'espera' ? 'recarga' : q.st, reload: q.st === 'recarga' ? q.t : 0, zone: q.z, hp: r ? Math.max(0, r.hp) : 0, target: r ? `${r.n} ${r.name}` : 'VÍA LIBRE' }; };
    const st = (this.st = { steer: this.ix, lever: this.lever, ready: this.ready || (P === 'tramo' && Z.last && this.energy >= 0.34), shield: this.shield, hull: this.hull, energy: this.energy, speed: tun ? 187 + 3 * Math.sin(this.time) : this.v / 10, pos: P === 'meta' || P === 'fin' ? this.pl : this.place, total: T, progress: pr, time: this.time, marks: [D * 0.9, D * 1.9], rivals: this.rivals.filter((r) => !r.out).map((r) => ({ p: pr + r.lead * 0.006, c: r.css })), blips: this.rivals.filter((r) => !r.out && Math.abs(r.z) < 60).map((r) => ({ x: cl((r.x - this.x) / 16, -1, 1), z: cl(r.z / 34, -1, 1), c: r.css, n: r.n })), guns: { I: g(-1), D: g(1) }, side: this.look, alarm: this.alarm, flash: this.fx.cabFlash, parry: this.parry, glitch: this.glitch, crack: this.crack, talk: this.talk > 0, gx: this.gx * 0.10, gz: cl((this.v - (this.pv ?? this.v)) * 0.05, -2, 2), ammo: [-1, 1].map((s) => { const q = this.gun[s]; return q.st === 'lista' ? 6 : q.st === 'recarga' ? Math.floor(q.t * 6) : 0; }), needles: [0.35 + 0.4 * (1 - this.shield), cl(this.v / 80, 0, 1), 0.5 + 0.2 * Math.abs(this.ix), Z.key === 'hole' && !tun ? cl(9 / this.bh.r, 0, 1) : 0.2], lamp: tun ? (this.look ? 1.5 : 0.8) : 1 });
    if (this.gflash > 0.02) { const k = this.gflash * 2.4, c = Z.c1; st.flash = this.fx.cabFlash.clone(); st.flash.r += c[0] * k; st.flash.g += c[1] * k; st.flash.b += c[2] * k; } if (this.flash > 0.05) { st.flash = (st.flash || this.fx.cabFlash).clone(); const k = this.flash * 2; st.flash.r += k; st.flash.g += k; st.flash.b += k * 1.05; } this.pv = this.v; this.glitch = damp(this.glitch, this.hull < 0.3 ? 0.12 : 0, 2.5, dt); this.cab.update(dt, st); this.sct = (this.sct || 0) + dt; if (this.sct > 0.06) { this.sct = 0; this.cab.screens.update(st); }
    this.snd.update(cl(this.v / 60, 0, 1), tun ? 1 : P === 'carga' ? this.pt / 1.5 : 0, Math.abs(this.ix), this.boost > 0 ? 2 : 1, P === 'tramo' ? 0.75 : tun ? 1 : P === 'parrilla' ? 0.35 : 0.12); this.ui.frame(this);
  }
  // piloto automatico: sirve para la portada y para hacer fotos
  pilot(dt) {
    const s2 = this.s + this.v * 1.5; const ex = roadX(s2) - (this.x + this.vx * 1.2), ey = roadY(s2) - (this.y + this.vy * 1.2); this.tx = cl(ex * 0.32, -1, 1); this.ty = cl(ey * 0.4, -1, 1); this.apt = (this.apt || 0) - dt; if (this.phase === 'tramo') { if (this.apt < 0) { this.apt = 0.3; this.press('fuego'); } if (this.ready) this.press('palanca'); } if (this.phase === 'salto') { if (this.warnV && this.warnV.t < 0.12) this.press('escudo'); if (!this.look || !this.rivals.some((r) => r.side === this.look && !r.dead && !r.out)) { const r = this.rivals.find((q) => q.side && !q.dead && !q.out); if (r) this.look = r.side; } const g = this.look && this.gun[this.look]; if (g && (g.st === 'lista' || (g.st === 'recarga' && g.t > g.z[0] + 0.05))) { if (this.apt < 0) { this.apt = 0.12; this.broadside(); } } }
  }
}
const drive = (P) => P === 'tramo' || P === 'parrilla';
