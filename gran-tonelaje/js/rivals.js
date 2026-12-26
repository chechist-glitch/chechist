// Cerebro de los rivales: donde se ponen, cuando atacan, como cruzan por encima en el salto y como se hunden.
import * as THREE from 'three';
import { roadX, roadY } from './world/road.js';
import { ataque } from './weapons.js';
import { TIPO } from './world/fx.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), cl = THREE.MathUtils.clamp, sm = THREE.MathUtils.smoothstep, R = (a, b) => a + (b - a) * Math.random(), pick = (a) => a[(Math.random() * a.length) | 0];
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

export class Rivals {
  constructor(g) { this.g = g; this.eu = new THREE.Euler(0, 0, 0, 'YXZ'); this.hueco = 0; }
  get L() { return this.g.rivals; }
  reset() {
    const G = [[-13.5, 0.6, -3], [13.5, -0.4, 6], [0.5, 9.5, 24]];
    this.L.forEach((r, i) => { r.ship.entera(); r.ship.limpia(); r.ship.group.visible = true; Object.assign(r, { x: G[i][0] + roadX(0), y: G[i][1] + roadY(0), z: -G[i][2], d: G[i][2], td: G[i][2], lx: G[i][0], ly: G[i][1], vx: 0, vy: 0, dx: 0, dy: 0, roll: 0, rk: 0, hp: 1, sh: 1, dead: 0, out: false, side: 0, at: null, next: 4 + i * 2.2, mode: 'parrilla', mt: 6 + i * 2, wob: i * 2.1, weak: -2 + i * 2, vis: true, bump: 0, ram: 0, cruce: 0, pega: 0, tur: V(), quem: 0, snipe: 3 + i }); });
    this.hueco = 5; this.cruceT = 0;
  }
  // reparte papeles: uno o dos pegados a ti, el resto a lo suyo
  dirige(r, i) {
    const g = this.g, near = this.L.filter((q) => q !== r && !q.out && !q.dead && q.mode === 'lado'), used = near.map((q) => q.ls); const k = Math.random(), last = g.sector === 2; r.mt = R(6, 10);
    if (near.length < (last ? 2 : 1) || (k < 0.35 && near.length < 2)) { r.mode = 'lado'; r.ls = used.includes(-1) ? 1 : used.includes(1) ? -1 : Math.sign(r.x - g.x) || pick([-1, 1]); r.td = R(-7, 6); r.gap = R(10.6, 13.0); r.ly = R(-1.2, 1.6); }
    else if (k < 0.74) { r.mode = 'delante'; r.td = R(30, 62); r.lx = pick([-1, 1]) * R(4, 9); r.ly = R(-2, 5); }
    else { r.mode = 'detras'; r.td = R(-38, -24); r.lx = pick([-1, 1]) * R(6, 11); r.ly = R(2, 7); }
    void i;
  }
  update(dt, P, Z) {
    const g = this.g, tun = P === 'salto', t = g.time; g.alarm[0] = g.alarm[1] = 0; g.warnV = null; this.hueco = Math.max(0, this.hueco - dt);
    this.L.forEach((r, i) => {
      const S = r.ship; r.vis = !r.out && (!tun || !!r.side); S.group.visible = r.vis; r.wake.m.visible = r.vis && !r.dead && P !== 'hangar'; if (r.out) return; const w = t * 0.5 + r.wob, ox = r.x, oy = r.y; r.dx = damp(r.dx, 0, 1.1, dt); r.dy = damp(r.dy, 0, 1.1, dt); r.rk = damp(r.rk, 0, 1.6, dt); r.pega = Math.max(0, r.pega - dt); if (!r.dead) r.sh = Math.min(1, r.sh + dt * (r.pega > 0 ? 0 : 0.035));
      if (r.dead) this.muere(r, dt, tun);
      else if (tun) { if (!r.side) return; this.enSalto(r, dt, w); }
      else {
        if (P === 'tramo') {
          r.mt -= dt; if (r.mt <= 0) this.dirige(r, i); const vb = 52 * (0.985 + 0.02 * i) * g.vz0, el = cl((r.td - r.d) * 0.55, -13, 15); const rel = vb + el * (0.35 + 0.65 * g.dif.vel) - g.v - (1 - r.hp) * 4; r.d += cl(rel, -34, 26) * dt; r.d = cl(r.d, -95, 330);
        } else if (P === 'parrilla' || P === 'hangar') r.d = r.td; else if (P === 'carga') r.d -= dt * 26 * g.pt;
        r.z = damp(r.z, -r.d + 1.2 * Math.sin(w), P === 'parrilla' ? 20 : 3, dt); const cerca = r.mode === 'lado' ? 1 - sm(Math.abs(r.z), 24, 60) : 0; const rx = roadX(g.s - r.z), ry = roadY(g.s - r.z); let tx = rx + r.lx + Math.sin(w * 1.3) * 1.2, ty = ry + r.ly + Math.sin(w * 0.9) * 0.7; if (cerca > 0) { tx += (g.x + r.ls * r.gap - tx) * cerca; ty += (g.y + r.ly + 0.5 * Math.sin(w) - ty) * cerca; }
        // embestida: se te echa encima
        if (r.ram > 0) { r.ram -= dt; tx = g.x + r.ls * 5.5; ty = g.y + 0.3; } tx += r.dx; ty += r.dy; const k = r.ram > 0 ? 6 : P === 'tramo' ? 2.3 : 3; r.x = damp(r.x, tx, k, dt); r.y = damp(r.y, ty, k * 0.9, dt); if (P === 'tramo') { this.separa(r, dt); this.choca(r, dt); this.decide(r, dt, false); }
      }
      if (dt > 0) { r.vx = damp(r.vx, (r.x - ox) / dt, 6, dt); r.vy = damp(r.vy, (r.y - oy) / dt, 6, dt); } r.roll = damp(r.roll, cl(-r.vx * 0.022, -0.42, 0.42) + r.rk, 2.6, dt); S.thrust = r.dead ? Math.max(0, 0.8 - r.dead) : P === 'parrilla' ? 0.3 + 0.2 * Math.sin(t * 31 + i) : tun ? 1.15 : 0.85 + 0.15 * Math.sin(w * 3);
      S.group.position.set(r.x, r.y, r.z); this.eu.set(cl(r.vy * 0.010, -0.16, 0.16), -cl(r.vx * 0.014, -0.24, 0.24), r.roll); S.group.quaternion.setFromEuler(this.eu);
      if (r.at) { const a = r.at; if (a.up(dt) === false) { r.at = null; r.next = R(2.2, 4.0) / g.dif.fuego; } else if (a.st === 0) { const k = a.side < 0 ? 0 : 1; g.alarm[k] = 1; if (!g.warnV || a.t < g.warnV.t) g.warnV = a; } }
      // los tocados echan humo
      if (r.hp < 0.6 && !r.dead) { r.quem -= dt; if (r.quem <= 0) { r.quem = 0.05 + 0.12 * r.hp; const p = V(r.x + R(-2.4, 2.4), r.y + R(0, 2.4), r.z + R(-6, 10)); g.fx.smoke(p, 1, 0.7 * (1.2 - r.hp), { v: V(0, 0.4, 4), life: 2.0, hot: 0.8 }); if (Math.random() < 0.3) g.fx.sparks(p, 5, 5, { life: 0.6 }); } }
    });
    if (tun) this.cruza(dt); this.apunta(dt); g.libre = tun && !this.L.some((r) => r.side && !r.out && !r.dead);
  }
  enSalto(r, dt, w) {
    const g = this.g, e = g.eyeL.z; let tx = g.x0 + r.side * (r.gap + 0.8 * Math.sin(w * 1.25)), ty = g.y0 + g.eyeL.y - 1.5 + 0.7 * Math.sin(w), tz = e * 0.75 - 1.5 + 2.6 * Math.sin(w * 0.7) + r.side;
    if (r.ram > 0) { r.ram -= dt; tx = g.x + r.side * 6.0; ty = g.y + 2.2; }
    if (r.cruce > 0) { r.cruce -= dt / 3.0; const k = 1 - Math.max(0, r.cruce), u = sm(k, 0, 1), a = Math.PI * u; tx = g.x0 - r.side * r.gap * Math.cos(a) * -1 * (r.cs === r.side ? -1 : 1); tx = g.x0 + r.cs * r.gap * Math.cos(a); ty = g.y0 + (g.eyeL.y - 1.5) * Math.abs(Math.cos(a)) + r.cv * Math.sin(a) * 13.0; r.x = damp(r.x, tx, 9, dt); r.y = damp(r.y, ty, 9, dt); r.z = damp(r.z, tz - 2, 1, dt); r.rk = r.cs * r.cv * Math.sin(a) * 0.35; if (r.cruce <= 0) { r.cruce = 0; r.side = -r.cs; r.next = R(0.8, 1.6); } return; }
    if (g.pt < 0.05) { r.x = tx; r.y = ty; r.z = tz; } r.x = damp(r.x, tx + r.dx, r.ram > 0 ? 7 : 2.0, dt); r.y = damp(r.y, ty + r.dy, 1.8, dt); r.z = damp(r.z, tz, 0.9, dt); this.choca(r, dt); this.decide(r, dt, true);
  }
  // cambio de lado: pasa por encima (o por debajo) de tu cabina
  cruza(dt) { const g = this.g; this.cruceT -= dt; if (this.cruceT > 0 || g.pt > g.warpLen - 6) return; const c = this.L.filter((r) => r.side && !r.out && !r.dead && !r.cruce); if (!c.length || c.some((r) => r.at || r.ram > 0)) return; this.cruceT = R(9, 12); c.forEach((r, i) => { r.cruce = 1; r.cs = r.side; r.cv = i ? -1 : 1; }); g.snd.whoosh(0, 2.4); g.later(0.7, () => { g.snd.boom(0.35); g.shake = Math.max(g.shake, 0.8); g.gol = 1; }); if (c.length > 1) g.later(3.1, () => { const [a, b] = c; if (a.side === b.side) b.side = -a.side; }); g.ui.hint('¡Te cruzan por encima!'); }
  decide(r, dt, tun) {
    const g = this.g; if (r.at || r.cruce > 0 || r.ram > 0) return; r.next -= dt * g.dif.fuego; const act = this.L.filter((q) => q.at).length, lim = tun || g.sector === 2 || g.dif.fuego > 1.2 ? 2 : 1; r.snipe -= dt;
    if (r.next <= 0 && this.hueco <= 0 && act < lim && !(tun && g.pt > g.warpLen - 4) && (tun || Math.abs(r.z) < 66)) {
      const lado = tun || (r.mode === 'lado' && Math.abs(r.z) < 15); let T; const f = r.spec.firma, k = Math.random(); if (lado) T = k < 0.36 ? 'bateria' : k < 0.78 ? f : k < 0.9 ? 'embiste' : r.spec.id === 'muela' ? 'corte' : r.spec.id === 'barbara' ? 'soplete' : 'enjambre'; else T = f === 'pedrada' && r.z > 4 ? 'enjambre' : k < 0.7 ? f : 'enjambre'; this.lanza(r, T); this.hueco = tun ? 1.1 : 1.9;
    } else if (r.snipe <= 0 && !tun) { r.snipe = R(2.4, 5); this.entreEllos(r); }
  }
  lanza(r, T) { const g = this.g; if (T === 'embiste') { const sd = Math.sign(r.x - g.x) || 1; r.ls = sd; r.at = { r, tipo: T, t: 1.0, T: 1.0, st: 0, side: sd, up(dt) { this.t -= dt; if (r.dead || r.out) return false; g.fx.sparks(V(r.x - sd * 3, r.y, r.z + R(-8, 8)), 2, 4, { c: [2, 6, 12], life: 0.4 }); if (this.t <= 0) { r.ram = 0.75; g.snd.whoosh(sd * 0.7, 2); return false; } return true; } }; g.snd.alarm(sd * 0.7); return; } r.at = ataque(g, r, T); }
  // se tiran entre ellos: da ambiente y desgasta
  entreEllos(r) { const g = this.g, o = this.L.filter((q) => q !== r && !q.out && !q.dead && Math.abs(q.z - r.z) < 60); if (!o.length) return; const q = pick(o), sd = Math.sign(q.x - r.x) || 1, n = 3 + ((Math.random() * 4) | 0); for (let i = 0; i < n; i++) g.later(i * 0.10, () => { if (r.out || q.out) return; const a = V(r.x + sd * 3.4, r.y + 0.4, r.z - 7 + i * 2.2), b = V(q.x - sd * 3.0, q.y + R(-1, 2), q.z + R(-8, 8)); g.fx.shoot(a, b, { speed: 70, c: [13, 4.4, 1.2], w: 0.03, k: 0.9, hit: (p) => { if (Math.random() < 0.6) g.fx.explode(p, R(0.6, 1.2), { sparks: 24, chunks: 4, dir: V(-sd, 0.3, 0) }); else q.shield.hit(p.clone().sub(q.ship.group.position), 0.9); q.hp = Math.max(0.35, q.hp - 0.006); } }); g.snd.enemy(cl((r.x - g.x) / 20, -0.8, 0.8)); }); }
  separa(r, dt) { for (const q of this.L) { if (q === r || q.out) continue; const dz = Math.abs(q.z - r.z); if (dz > 32) continue; const dx = r.x - q.x, dy = r.y - q.y; if (Math.abs(dx) < 9.5 && Math.abs(dy) < 7) { r.dx += Math.sign(dx || 1) * dt * 16; r.dy += Math.sign(dy || 1) * dt * 8; } } }
  // choque casco con casco: gana quien trae mas velocidad lateral
  choca(r, dt) {
    const g = this.g, dx = r.x - g.x, dy = r.y - g.y, sd = Math.sign(dx) || 1, W = g.own.ship.info.half + r.ship.info.half + 0.35; if (Math.abs(r.z) > 27 || Math.abs(dx) > W || Math.abs(dy) > 5.4) return;
    const rel = (g.vx - r.vx) * sd, z = cl(r.z * 0.5 + g.eyeL.z * 0.5, -10, 9), pen = W - Math.abs(dx); g.x -= sd * pen * 0.5; r.x += sd * pen * 0.5; g.vx = Math.min(g.vx * sd, -2) * sd; r.dx += sd * (1.5 + Math.max(0, rel) * 0.12); g.arrastra = 0.12;
    if (Math.random() < dt * 40) g.fx.sparks(V(g.x + sd * (g.own.ship.info.half + 0.1), g.y + R(-1, 2.2), z + R(-5, 3)), 14, 11, { dir: V(0, 0.2, 1.2), life: 0.9, w: 0.022 });
    if (g.time < r.bump) return; r.bump = g.time + 0.8; const mine = g.emb > 0 || g.vx0 * sd > 8, p = V(g.x + sd * (g.own.ship.info.half + 0.2), g.y + dy * 0.3 + 0.6, z), k = cl(Math.abs(rel) / 14, 0.35, 1.7);
    g.fx.sparks(p, 260 * k | 0, 15, { dir: V(0, 0.3, 0.9), life: 1.3, w: 0.028 }); g.fx.chunks(p, 14 * k | 0, 5, 0.24, { j: V(0.2, 1, 4) }); g.fx.smoke(p, 9, 0.8, { sp: 2.4, hot: 1.6 }); g.fx.light(p, [16, 9, 4], 4, 0.4); g.shake = Math.max(g.shake, 0.8 + 0.7 * k); g.snd.boom(0.9 * k, sd * 0.4); g.snd.creak && g.snd.creak(0.8); g.gx -= sd * 5 * k; r.rk = sd * -0.22 * k; r.ship.hit(r.ship.group.worldToLocal(p.clone()), 1.1);
    if (mine) { const m = g.own.spec.man.choque || 1; g.emb = 0; r.dx += sd * 7 * m; g.hurtAt(r, V(r.x - sd * 3.0, p.y, p.z), 0.115 * k * m, { R: 1.4, pierce: true, choque: true }); if (r.at) { r.at = null; r.next = 2.6; g.fx.beam(1, V(), V(), false); g.ui.pop('¡CORTADO!', 'cian', true); g.stat.cor++; } else g.ui.pop('¡BARRIGAZO!', 'naranja', true); g.stat.bar++; r.d -= 5; g.damage(0.02, sd, p, true); }
    else if (g.up > 0) { g.parada(r, p, 1); r.dx += sd * 6; } else { g.damage(0.075 * k, sd, p); r.ram = 0; }
  }
  // cañones de cada rival siguiendo a su presa
  apunta(dt) { const g = this.g; for (const r of this.L) { if (!r.vis || r.dead) continue; r.tur.set(g.x, g.y + 1, g.eyeL.z - 5); g.torretas(r.ship, r.tur, dt, r.at ? 6 : 2.2); } }
  hunde(r) {
    if (r.dead) return; const g = this.g; r.dead = 0.001; r.at = null; r.cruce = 0; r.ram = 0; g.fx.beam(1, V(), V(), false); g.stat.kills++; g.say('hundido', true); g.ui.pop(`¡${r.spec.name} AL CARAJO!`, 'naranja', true); const sd = Math.sign(r.x - g.x) || 1, big = r.spec.id === 'barbara'; g.slow = Math.max(g.slow, 0.12);
    for (let i = 0; i < 13; i++) g.later(i * 0.15 + Math.random() * 0.08, () => { const p = V(r.x - sd * R(1.4, 3.2), r.y + R(-1.6, 2.8), r.z - 11 + Math.random() * 22); g.fx.explode(p, R(1.0, 2.2), { dir: V(-sd, 0.4, 0), chunks: 12, v: V(0, 0, r.dead * 6) }); r.ship.hit(r.ship.group.worldToLocal(p.clone()), 1.6); g.snd.boom(0.7, sd * 0.5); g.shake = Math.max(g.shake, 0.6); });
    if (r.spec.id === 'coloso') for (let i = 0; i < 9; i++) g.later(0.5 + i * 0.2, () => g.fx.chunks(V(r.x, r.y + 2, r.z - 8 + i * 2), 44, 6, 1, { box: true, j: V(1.6, 0.8, 2.4), dir: V(-sd * 0.3, 0.6, 0.4) }));
    if (big) for (let i = 0; i < 3; i++) g.later(0.7 + i * 0.45, () => { const p = V(r.x, r.y + 0.8, r.z - 9 + i * 6.4); g.fx.explode(p, 4.2, { sparks: 160, chunks: 10, life: 2.8, hot: 1.3 }); g.snd.boom(1.2, sd * 0.4); g.shake = Math.max(g.shake, 1.1); });
    g.later(2.05, () => { r.ship.partir(1.6); const c = V(r.x, r.y, r.z + 7); g.fx.explode(c, 6.0, { tipo: TIPO.REACTOR, sparks: 420, chunks: 60, life: 3.6, hot: 1.25 }); g.fx.ring(c, V(0.2, 1, 0.1), 34, [16, 12, 9], 1.5); g.fx.ring(c, V(1, 0.15, 0.2), 24, [6, 9, 16], 1.2); for (let i = 0; i < 14; i++) g.fx.arc(c, c.clone().add(V(R(-9, 9), R(-6, 6), R(-9, 9))), [4, 8, 16], 12, 0.9); g.snd.boom(1.8, sd * 0.3); g.snd.reactor && g.snd.reactor(sd * 0.3); g.shake = 1.8; g.flash = Math.max(g.flash, 0.8); g.slow = Math.max(g.slow, 0.35); g.gol = 1.6; });
  }
  muere(r, dt, tun) { const g = this.g; r.dead += dt; const k = Math.max(0, r.dead - 1.9); r.z += dt * (r.dead < 1.9 ? 1.0 : 3 + 20 * k); r.d = -r.z; r.rk += dt * 0.10 * (r.side || Math.sign(r.x - g.x) || 1); r.y -= dt * (0.4 + 1.5 * k); r.x += dt * (0.5 + 2.4 * k) * (Math.sign(r.x - g.x) || 1); if (r.dead > 2 && Math.random() < dt * 26) { const p = V(r.x + R(-3, 3), r.y + R(-2, 3), r.z + R(-12, 12)); if (Math.random() < 0.3) g.fx.explode(p, R(0.7, 1.7), { chunks: 5 }); else g.fx.smoke(p, 2, 1.6, { v: V(0, 0, 6), life: 2.6, hot: 1 }); } void tun; if (r.dead > 7.5) { r.out = true; r.ship.group.visible = false; } }
}
