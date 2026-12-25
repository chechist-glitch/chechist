// Pantallas de la cabina, dibujadas a mano en lienzos.
import * as THREE from 'three';
const F = (w, px) => `${w} ${px}px "Saira Condensed", "Arial Narrow", sans-serif`;
const C = { hueso: '#ffe9cf', naranja: '#ff7a1f', cian: '#63d4ff', rojo: '#ff3a1e', tenue: 'rgba(255,233,207,0.34)', fondo: '#070605', verde: '#7dffb0' };

export class Screens {
  constructor() {
    this.cv = {}; this.tex = {}; this.t = 0; this.turn = 0;
    for (const [k, w, h] of [['main', 1056, 480], ['radar', 656, 480], ['casco', 656, 480], ['tiroI', 1056, 480], ['tiroD', 1056, 480]]) {
      const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = C.fondo; g.fillRect(0, 0, w, h);
      const t = new THREE.CanvasTexture(c); t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; this.cv[k] = [c, g, w, h]; this.tex[k] = t;
    }
  }
  dial(kind) {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#0a0908'; g.fillRect(0, 0, 256, 256); g.translate(128, 128);
    const nm = ['TEMP', 'POTENCIA', 'PRESIÓN', 'GRAVEDAD'][kind];
    for (let i = 0; i <= 40; i++) { const a = -2.2 + (i / 40) * 4.4, big = i % 5 === 0; g.save(); g.rotate(a); g.fillStyle = i > 32 ? C.rojo : C.hueso; g.fillRect(big ? -2.5 : -1, -114, big ? 5 : 2, big ? 22 : 12); g.restore(); if (big) { g.fillStyle = C.hueso; g.font = F(500, 24); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i / 5), Math.sin(a) * 78, -Math.cos(a) * 78); } }
    g.fillStyle = C.naranja; g.font = F(700, 22); g.textAlign = 'center'; g.fillText(nm, 0, 62); g.beginPath(); g.arc(0, 0, 13, 0, 7); g.fillStyle = '#1b1815'; g.fill();
    const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
  }
  text(g, s, x, y, w, px, col, al = 'left') { g.font = F(w, px); g.fillStyle = col; g.textAlign = al; g.textBaseline = 'alphabetic'; g.fillText(s, x, y); }
  bar(g, x, y, w, h, v, col, n = 24) { const s = w / n; for (let i = 0; i < n; i++) { g.fillStyle = i / n < v ? col : 'rgba(255,233,207,0.10)'; g.fillRect(x + i * s, y, s - 4, h); } }
  // se redibuja por turnos para no parar la carrera
  update(s, all = false) {
    const order = ['main', 'radar', 'casco', s.side < 0 ? 'tiroI' : 'tiroD'];
    for (const k of all ? ['main', 'radar', 'casco', 'tiroI', 'tiroD'] : ['main', order[1 + (this.turn++ % 3)]]) { const [, g, w, h] = this.cv[k]; g.fillStyle = C.fondo; g.fillRect(0, 0, w, h); this[k](g, w, h, s); this.tex[k].needsUpdate = true; }
  }
  main(g, w, h, s) {
    const sp = s.speed ?? 3.4;
    this.text(g, sp >= 100 ? 'LUZ' : sp.toFixed(2).replace('.', ','), 40, 196, 900, 190, C.hueso); this.text(g, sp >= 100 ? '×' + (sp / 100).toFixed(1).replace('.', ',') : 'km/s', sp >= 100 ? 350 : 392, 196, 500, 56, C.tenue);
    this.text(g, `${s.pos ?? 2}º`, w - 40, 196, 900, 190, C.naranja, 'right'); this.text(g, `de ${s.total ?? 4}`, w - 44, 246, 500, 44, C.tenue, 'right');
    // energia del salto
    const e = s.energy ?? 0.6, rd = s.ready; this.text(g, rd ? '¡TIRA DE LA PALANCA!' : 'ENERGÍA DEL SALTO', 40, 306, 700, 46, rd ? (Math.sin((s.time || 0) * 9) > 0 ? C.naranja : C.hueso) : C.hueso); this.text(g, `${Math.round(e * 100)} %`, w - 40, 306, 700, 46, C.naranja, 'right');
    this.bar(g, 40, 326, w - 80, 44, e, C.naranja, 40);
    // recorrido
    const y = 428, x0 = 40, x1 = w - 40, pr = s.progress ?? 0.3; g.fillStyle = 'rgba(255,233,207,0.22)'; g.fillRect(x0, y - 3, x1 - x0, 6);
    for (const m of s.marks ?? [0.33, 0.66]) { g.fillStyle = C.cian; g.fillRect(x0 + (x1 - x0) * m - 3, y - 16, 6, 32); }
    for (const q of s.rivals ?? [{ p: 0.33, c: '#19a0b4' }, { p: 0.27, c: '#f2ae00' }]) { g.fillStyle = q.c; g.beginPath(); g.arc(x0 + (x1 - x0) * Math.min(1, Math.max(0, q.p)), y, 11, 0, 7); g.fill(); }
    g.fillStyle = C.hueso; g.beginPath(); const px = x0 + (x1 - x0) * pr; g.moveTo(px + 18, y); g.lineTo(px - 12, y - 17); g.lineTo(px - 12, y + 17); g.fill();
  }
  radar(g, w, h, s) {
    const cx = w / 2, cy = h / 2 + 26, R = 186; g.strokeStyle = 'rgba(99,212,255,0.32)'; g.lineWidth = 2; for (const k of [1, 0.66, 0.33]) { g.beginPath(); g.ellipse(cx, cy, R * 1.42 * k, R * k, 0, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.moveTo(cx - R * 1.42, cy); g.lineTo(cx + R * 1.42, cy); g.stroke();
    const a = (s.time || 0) * 2.4, gr = g.createConicGradient(a, cx, cy); gr.addColorStop(0, 'rgba(99,212,255,0)'); gr.addColorStop(0.86, 'rgba(99,212,255,0)'); gr.addColorStop(1, 'rgba(99,212,255,0.30)'); g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, R * 1.42, R, 0, 0, 7); g.fill();
    for (const r of s.blips ?? [{ x: -0.35, z: -0.25, c: '#19c4dc', n: '88' }, { x: 0.4, z: 0.15, c: '#f2ae00', n: '13' }]) { const x = cx + r.x * R * 1.42, y = cy + r.z * R; g.save(); g.translate(x, y); g.fillStyle = r.c; g.fillRect(-9, -30, 18, 60); g.restore(); this.text(g, r.n, x + 18, y + 12, 900, 40, r.c); }
    g.fillStyle = C.hueso; g.beginPath(); g.moveTo(cx, cy - 34); g.lineTo(cx - 14, cy + 28); g.lineTo(cx + 14, cy + 28); g.fill(); this.text(g, 'RADAR', 24, 48, 700, 40, C.cian);
  }
  casco(g, w, h, s) {
    this.text(g, 'CASCO', 24, 48, 700, 40, C.cian); this.text(g, `${Math.round((s.hull ?? 0.86) * 100)} %`, w - 24, 48, 900, 48, (s.hull ?? 1) < 0.35 ? C.rojo : C.hueso, 'right');
    g.save(); g.translate(w / 2, h / 2 + 30); const z = s.zones ?? [1, 0.7, 0.9, 0.45, 1, 0.8]; const B = [[-40, -170, 80, 100], [-66, -64, 62, 104], [4, -64, 62, 104], [-66, 46, 62, 90], [4, 46, 62, 90], [-54, 142, 108, 34]];
    B.forEach(([x, y, a, b], i) => { const v = z[i] ?? 1; g.fillStyle = v > 0.66 ? 'rgba(99,212,255,0.55)' : v > 0.33 ? 'rgba(255,122,31,0.75)' : Math.sin((s.time || 0) * 12) > 0 ? C.rojo : 'rgba(255,58,30,0.35)'; g.fillRect(x, y, a, b); }); g.restore();
    const sh = s.shield ?? 0.8; g.strokeStyle = C.cian; g.lineWidth = 9; g.globalAlpha = 0.20; g.beginPath(); g.ellipse(w / 2, h / 2 + 30, 150, 198, 0, 0, 7); g.stroke(); g.globalAlpha = 1; g.beginPath(); g.ellipse(w / 2, h / 2 + 30, 150, 198, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * sh); g.stroke();
    this.text(g, 'ESCUDO', 24, h - 60, 500, 34, C.tenue); this.text(g, `${Math.round(sh * 100)}`, 24, h - 18, 900, 48, C.cian);
  }
  tiro(g, w, h, s, k) {
    const q = (s.guns ?? {})[k] ?? { reload: 0.5, zone: [0.62, 0.78], ammo: 4, state: 'lista' };
    this.text(g, k === 'I' ? 'BABOR' : 'ESTRIBOR', 40, 70, 900, 64, C.hueso); this.text(g, q.target ?? '', w - 40, 70, 900, 64, C.naranja, 'right');
    // recarga: aguja que corre y zona buena
    const x = 40, y = 190, W = w - 80, H = 120; g.fillStyle = 'rgba(255,233,207,0.10)'; g.fillRect(x, y, W, H); g.fillStyle = 'rgba(125,255,176,0.75)'; g.fillRect(x + W * q.zone[0], y, W * (q.zone[1] - q.zone[0]), H);
    if (q.state === 'recarga') { g.fillStyle = C.hueso; g.fillRect(x + W * q.reload - 7, y - 16, 14, H + 32); this.text(g, 'RECARGA: dale en el verde', x, y - 34, 700, 50, C.verde); }
    else this.text(g, q.state === 'vacia' ? 'SIN MUNICIÓN' : 'LISTA PARA TIRAR', x, y - 34, 700, 50, q.state === 'vacia' ? C.rojo : C.naranja);
    this.text(g, 'CASCO RIVAL', 40, 372, 500, 38, C.tenue); this.bar(g, 40, 392, w - 80, 44, q.hp ?? 0.7, C.rojo, 32);
  }
  tiroI(g, w, h, s) { this.tiro(g, w, h, s, 'I'); }
  tiroD(g, w, h, s) { this.tiro(g, w, h, s, 'D'); }
}
