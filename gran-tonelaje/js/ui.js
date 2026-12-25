// Rotulos por encima de la imagen. Lo importante va en las pantallas de la cabina; esto son avisos.
import * as THREE from 'three';
const $ = (i) => document.getElementById(i);
export class UI {
  constructor() { this.v = new THREE.Vector3(); this.tm = {}; }
  show(el, ms) { el.classList.add('ver'); clearTimeout(this.tm[el.id]); if (ms) this.tm[el.id] = setTimeout(() => el.classList.remove('ver'), ms); }
  big(a, b) { const g = $('grande'); if (!a) { g.classList.remove('ver'); return; } g.firstElementChild.textContent = a; g.lastElementChild.textContent = b || ''; this.show(g, a.length < 3 ? 850 : 2100); }
  pause(on) { const g = $('grande'); g.firstElementChild.textContent = 'Pausa'; g.lastElementChild.textContent = 'P para seguir'; clearTimeout(this.tm.grande); g.classList.toggle('ver', on); }
  hint(t) { const p = $('pista'); if (!t) { p.classList.remove('ver'); return; } p.textContent = t; this.show(p, 5200); }
  radio(t) { const p = $('radio'); p.textContent = t; this.show(p, 3900); }
  pop(t, c = 'hueso', gordo) { const d = document.createElement('div'); d.textContent = t; d.className = c + (gordo ? ' gordo' : ''); const a = $('avisos'); while (a.children.length > 2) a.firstChild.remove(); a.append(d); setTimeout(() => d.remove(), 1150); }
  title(on) { $('tit').classList.toggle('on', on); $('res').classList.remove('on'); document.body.classList.toggle('jugando', !on); }
  results(g) {
    document.body.classList.remove('jugando'); $('res').classList.add('on'); $('puesto').textContent = g.pl === 1 ? '¡Ganas tú!' : `${g.pl}º puesto`; const t = g.raceT, f = `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`; const d = $('datos'); d.replaceChildren();
    for (const [a, b] of [['Tiempo', f], ['Cañonazos devueltos', g.stat.par], ['Recargas clavadas', g.stat.rec], ['Rivales al arcén', g.stat.kills]]) { const x = document.createElement('dt'), y = document.createElement('dd'); x.textContent = b; y.textContent = a; d.append(x, y); }
  }
  put(el, p, cam, w, h) { this.v.copy(p).project(cam); const ok = this.v.z < 1 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1; if (ok) el.style.transform = `translate(${((this.v.x * 0.5 + 0.5) * w - el.clientWidth / 2).toFixed(1)}px,${((0.5 - this.v.y * 0.5) * h - el.clientHeight / 2).toFixed(1)}px)`; return ok; }
  frame(g) {
    const w = innerWidth, h = innerHeight, P = g.phase, tun = P === 'salto', m = $('mira'), d = $('debil'); const aim = P === 'tramo' || (tun && g.look); m.style.opacity = aim ? 0.85 : 0; if (aim) m.style.transform = `translate(${((g.mouse.x * 0.5 + 0.5) * w - 60).toFixed(1)}px,${((0.5 - g.mouse.y * 0.5) * h - 60).toFixed(1)}px)`;
    const gu = tun && g.look ? g.gun[g.look] : null, rl = gu && (gu.st === 'recarga' || gu.st === 'atasco'); $('rec').style.opacity = rl ? 1 : 0; if (rl) { const z = gu.z; $('zona').setAttribute('stroke-dasharray', `${(z[1] - z[0]).toFixed(3)} 1`); $('zona').setAttribute('stroke-dashoffset', (-z[0]).toFixed(3)); $('zona').setAttribute('stroke', gu.st === 'atasco' ? '#ff3a1e' : '#7dffb0'); $('aguja').setAttribute('transform', `rotate(${(gu.st === 'recarga' ? gu.t * 360 : 0).toFixed(1)})`); }
    let vis = 0; if (tun && g.look) { const r = g.rivals.find((q) => q.side === g.look && !q.out && !q.dead); if (r) { this.p = (this.p || new THREE.Vector3()).set(r.x - g.look * 2.3, r.y - 0.1, r.z + r.weak); vis = this.put(d, this.p, g.e.cam, w, h) ? 0.95 : 0; } } d.style.opacity = vis;
    const q = g.warnV, k = q ? Math.max(0, 1 - q.t / 1.25) : 0; for (const [id, s] of [['gI', -1], ['gD', 1]]) { const on = q && q.r.side === s; const e = $(id); e.style.opacity = on ? (q.t < 0.32 ? 0.95 : 0.15 + 0.4 * k * (0.6 + 0.4 * Math.sin(g.time * 24))) : 0; }
  }
}
