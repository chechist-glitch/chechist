// Opciones: calidad de imagen, juego y sonido. Se guardan en el navegador si deja.
import { DIF } from './game.js';
const $ = (i) => document.getElementById(i), KEY = 'gt-opciones-2';
const BASE = { cal: 'alta', esc: 0, taa: 1, ao: 1, niebla: 1, mb: 0.5, dof: 1, brillo: 1, grano: 1, nitidez: 0.6, cielo: 0.75, sombra: 4096, detalle: 1, particulas: 0.75, fov: 58, aberr: 1, dif: 'normal', sens: 1, invY: false, temblor: 1, fogonazo: 1, fps: false, vol: 0.8, mus: 0.8 };
export const CALIDAD = {
  baja: { n: 'Baja', v: { ao: 0, niebla: 0, mb: 0.35, dof: 0, cielo: 0.5, sombra: 2048, detalle: 0.65, particulas: 0.3 } },
  media: { n: 'Media', v: { ao: 1, niebla: 1, mb: 0.5, dof: 0.8, cielo: 0.6, sombra: 2048, detalle: 0.85, particulas: 0.5 } },
  alta: { n: 'Alta', v: { ao: 1, niebla: 1, mb: 0.5, dof: 1, cielo: 0.75, sombra: 4096, detalle: 1, particulas: 0.75 } },
  ultra: { n: 'Ultra', v: { ao: 1, niebla: 1, mb: 0.5, dof: 1, cielo: 1, sombra: 4096, detalle: 1.5, particulas: 1 } },
  cine: { n: 'Cine', v: { ao: 1, niebla: 1, mb: 0.6, dof: 1.2, cielo: 1, sombra: 8192, detalle: 2.4, particulas: 1 } },
};
const pc = (v) => Math.round(v * 100) + ' %', num = (v) => String(Math.round(v));
const FILAS = [
  ['h', 'Imagen'],
  ['seg', 'cal', 'Calidad', Object.entries(CALIDAD).map(([k, v]) => [k, v.n])],
  ['seg', 'esc', 'Resolución', [[0, 'Auto'], [0.67, '67 %'], [0.8, '80 %'], [1, '100 %'], [1.25, '125 %'], [1.5, '150 %']]],
  ['seg', 'taa', 'Antialias temporal', [[0, 'No'], [1, 'Sí']]], ['ran', 'nitidez', 'Nitidez', 0, 1, 0.05, pc], ['seg', 'niebla', 'Luz volumétrica', [[0, 'No'], [1, 'Sí']]], ['seg', 'ao', 'Oclusión ambiental', [[0, 'No'], [1, 'Sí']]],
  ['ran', 'mb', 'Motion blur', 0, 1, 0.05, pc], ['ran', 'dof', 'Desenfoque de campo', 0, 2, 0.1, pc], ['ran', 'brillo', 'Resplandor', 0, 2, 0.1, pc], ['seg', 'sombra', 'Sombras', [[1024, 'Baja'], [2048, 'Media'], [4096, 'Alta'], [8192, 'Máx.']]],
  ['ran', 'detalle', 'Detalle de naves', 0.5, 3, 0.1, pc], ['ran', 'particulas', 'Partículas', 0.1, 1, 0.05, pc], ['seg', 'cielo', 'Cielo', [[0.5, 'Medio'], [0.75, 'Alto'], [1, 'Máximo']]], ['ran', 'grano', 'Grano de película', 0, 2, 0.1, pc], ['ran', 'aberr', 'Aberración de lente', 0, 2, 0.1, pc], ['ran', 'fov', 'Campo de visión', 45, 85, 1, (v) => num(v) + '°'], ['seg', 'fps', 'Ver fotogramas', [[false, 'No'], [true, 'Sí']]],
  ['h', 'Juego'],
  ['seg', 'dif', 'Dificultad', Object.entries(DIF).map(([k, v]) => [k, v.n])], ['ran', 'sens', 'Sensibilidad', 0.3, 2.5, 0.1, pc], ['seg', 'invY', 'Invertir arriba y abajo', [[false, 'No'], [true, 'Sí']]], ['ran', 'temblor', 'Temblor de cámara', 0, 1.5, 0.1, pc], ['ran', 'fogonazo', 'Destellos', 0, 1, 0.1, pc],
  ['h', 'Sonido'], ['ran', 'vol', 'Volumen', 0, 1, 0.05, pc], ['ran', 'mus', 'Música', 0, 1, 0.05, pc],
  ['h', 'Mandos', 'mandos'],
];
const TECLAS = [['Ratón', 'guiar el morro y apuntar'], ['Clic', 'disparar (mantén en las armas de carga)'], ['1, 2, 3 o rueda', 'cambiar de arma'], ['A y D', 'empuje lateral; en el salto, mirar a los lados'], ['W y S', 'turbo y freno'], ['Shift', 'quiebro para esquivar; contra otro, barrigazo'], ['Espacio', 'palanca del salto; si no toca, escudo'], ['Clic derecho', 'escudo: justo a tiempo devuelve el golpe, mantenido aguanta'], ['C', 'ver la nave por fuera'], ['F', 'modo foto'], ['H', 'bocina'], ['Esc o P', 'pausa y opciones']];

export function gpuPreset(gpu) { const g = gpu || ''; if (/swiftshader|llvmpipe|basic render/i.test(g)) return 'baja'; if (/RTX\s?(20|30|40|50)|RX\s?(6[6-9]|7[6-9]|9)\d\d|M[1-9]\s?(Pro|Max|Ultra)|Arc.*[AB][57]/i.test(g)) return 'ultra'; if (/Intel.*(HD|UHD|Iris)|Radeon(\(TM\))?\s?(Graphics|Vega)|Mali|Adreno|PowerVR/i.test(g)) return 'media'; return 'alta'; }

export class Menu {
  constructor(o) { this.o = o; this.val = { ...BASE }; let s = null; try { s = JSON.parse(localStorage.getItem(KEY)); } catch { s = null; } if (s && typeof s === 'object') { for (const k in BASE) if (typeof s[k] === typeof BASE[k]) this.val[k] = s[k]; } else { const q = gpuPreset(o.gpu); Object.assign(this.val, CALIDAD[q].v, { cal: q }); } this.on = false; this.el = {}; this.pinta(); }
  guarda() { try { localStorage.setItem(KEY, JSON.stringify(this.val)); } catch { /* sin permiso: no pasa nada */ } }
  pon(k, v) { this.val[k] = v; if (k === 'cal') Object.assign(this.val, CALIDAD[v].v); else if (k in CALIDAD.alta.v) this.val.cal = Object.keys(CALIDAD).find((q) => Object.entries(CALIDAD[q].v).every(([a, b]) => this.val[a] === b)) || 'propia'; this.guarda(); this.refresca(); this.o.aplica(this.val, k); }
  pinta() {
    const B = $('mcuerpo'); B.replaceChildren(); for (const f of FILAS) {
      if (f[0] === 'h') { const h = document.createElement('h3'); h.textContent = f[1]; if (f[2]) h.id = 'm-' + f[2]; B.append(h); if (f[2] === 'mandos') { const d = document.createElement('dl'); d.className = 'ctl'; for (const [a, b] of TECLAS) { const x = document.createElement('dt'), y = document.createElement('dd'); x.textContent = a; y.textContent = b; d.append(x, y); } B.append(d); } continue; }
      const [t, k, n] = f, r = document.createElement('div'); r.className = 'op'; const l = document.createElement('label'); l.textContent = n; r.append(l);
      if (t === 'seg') { const s = document.createElement('div'); s.className = 'seg ancho'; for (const [v, a] of f[3]) { const b = document.createElement('button'); b.type = 'button'; b.textContent = a; b.onclick = () => this.pon(k, v); b._v = v; s.append(b); } r.append(s); this.el[k] = () => [...s.children].forEach((b) => b.setAttribute('aria-pressed', b._v === this.val[k])); }
      else { const i = document.createElement('input'), o = document.createElement('output'); i.type = 'range'; [i.min, i.max, i.step] = [f[3], f[4], f[5]]; i.id = 'o-' + k; l.htmlFor = i.id; i.oninput = () => this.pon(k, +i.value); r.append(i, o); this.el[k] = () => { i.value = this.val[k]; o.textContent = f[6](this.val[k]); }; } B.append(r);
    } this.refresca();
  }
  refresca() { for (const k in this.el) this.el[k](); }
  botones(L) { const m = $('mbot'); m.replaceChildren(); for (const [t, f, sec] of L) { const b = document.createElement('button'); b.type = 'button'; b.textContent = t; if (sec) b.className = 'sec'; b.onclick = f; m.append(b); } }
  abre(donde) { this.on = true; $('menu').classList.add('on'); document.body.classList.add('menu'); const f = $('menu').firstElementChild; f.scrollTop = donde ? $('m-' + donde).offsetTop - 16 : 0; } cierra() { this.on = false; $('menu').classList.remove('on'); document.body.classList.remove('menu'); }
}
