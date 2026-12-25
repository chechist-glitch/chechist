// Arranque, controles y bucle.
import * as THREE from 'three';
import { Engine } from './engine.js';
import { Ship, PLUME } from './world/ship.js';
import { makePanels } from './world/panels.js';
import { shared } from './world/hullmat.js';
import { FX, makeShield } from './world/fx.js';
import { Current, Rocks, Gates } from './world/track.js';
import { Cabin, grainTexture } from './cabin/cabin.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { Game } from './game.js';

const $ = (i) => document.getElementById(i), Q = new URLSearchParams(location.search), foto = Q.has('foto');
const wait = () => new Promise((r) => (foto ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));
const step = async (p, t) => { $('carga').querySelector('i').style.setProperty('--p', p + '%'); $('paso').textContent = t; await wait(); };
const touch = matchMedia('(pointer:coarse)').matches && !foto;

const FLEET = [
  { n: '47', name: 'Tú', css: '#ffe9cf', seed: 47, own: true, shape: 'ariete', c1: 0xe9e4da, c2: 0xd8380a, c3: 0x101215, livery: { style: 0, n: '47' }, plume: PLUME.azul, trail: 0xffb070 },
  { n: '88', name: 'Kraken', css: '#19c4dc', seed: 88, shape: 'hacha', c1: 0x0b4a57, c2: 0xe9e2d2, c3: 0x15181b, livery: { style: 1, n: '88', numFill: '#0f0', numEdge: '#00f' }, plume: PLUME.ambar, trail: 0x8fe8ff },
  { n: '13', name: 'Yunque', css: '#f2ae00', seed: 13, shape: 'yunque', c1: 0x1a1b1e, c2: 0xf2ae00, c3: 0xe8e4da, livery: { style: 2, n: '13', numFill: '#0f0', numEdge: '#00f' }, plume: PLUME.blanco, trail: 0xffd060 },
  { n: '05', name: 'Paquita', css: '#ff5a48', seed: 5, shape: 'ariete', c1: 0xa3120f, c2: 0xf0ece2, c3: 0x141414, livery: { style: 0, n: '05', numFill: '#0f0', numEdge: '#00f' }, plume: PLUME.rosa, trail: 0xff9080, hangar: 1.2 },
];

async function boot() {
  await step(6, 'Llenando los depósitos'); await Promise.all([500, 700, 900].map((w) => document.fonts.load(`${w} 40px "Saira Condensed"`).catch(() => 0)));
  const e = new Engine($('c'), { keep: foto, skyScale: touch ? 0.5 : 1, samples: touch ? 2 : 4 });
  await step(20, 'Forjando chapa'); const pn = makePanels(1024); shared.uPA.value = pn.a; shared.uPB.value = pn.b; shared.uNoise.value = e.tex.noise;
  const sun = new THREE.DirectionalLight(0xffffff, 6); sun.castShadow = true; const ms = touch ? 1024 : 4096; sun.shadow.mapSize.set(ms, ms); Object.assign(sun.shadow.camera, { left: -17, right: 17, top: 17, bottom: -17, near: 1, far: 120 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.012; e.space.add(sun, sun.target); e.space.add(new THREE.HemisphereLight(0x8fb0ff, 0x30241a, 0.05));
  const ships = []; for (const f of FLEET) { await step(30 + ships.length * 9, `Montando el ${f.n}`); const ship = new Ship(f), shield = f.own ? makeShield(3.7, 2.7, 14.5) : makeShield(3.4, 2.9, 14.0); shield.material.uniforms.uCol.value.set(f.own ? 0x4fb8ff : 0xff8a4a); e.space.add(ship.group); if (f.own) e.space.add(shield); else ship.group.add(shield); shield.visible = false; ships.push({ ship, shield, ...f }); }
  await step(68, 'Encendiendo la cabina'); let gi = null; try { const j = await (await fetch('./lib/luz-cabina.json')).json(), b = Uint8Array.from(atob(j.datos), (c) => c.charCodeAt(0)); gi = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); } catch (x) { console.warn('sin luz horneada', x); }
  const cab = new Cabin(e, gi, { grain: grainTexture(e.tex.noise) }); e.cab = cab;
  const fx = new FX(e), cur = new Current(), rocks = new Rocks(e.tex.vol), gates = new Gates(); e.space.add(cur.m, rocks.group, gates.group);
  const snd = new Sound(), ui = new UI(); const g = new Game({ e, own: ships[0], rivals: ships.slice(1), cab, fx, cur, rocks, gates, snd, ui, sun });
  Object.assign(window, { G: g, THREE, E: e });

  // calidad: resolucion que se ajusta sola al equipo
  const qs = { modo: 'auto', k: +Q.get('k') || (touch ? 0.62 : 1), max: 1, n: 0, t: 0, frio: 0 };
  const size = () => { const w = innerWidth, h = innerHeight, d = Math.min(devicePixelRatio || 1, 2); const lim = Math.sqrt((touch ? 0.9e6 : 3.7e6) / (w * h * d * d)); const base = Math.min(1, lim) * d; e.resize(w, h, foto ? 1 : base * qs.k); };
  size(); addEventListener('resize', size); cab.screens.update({}, true);
  await step(80, 'Calentando la gráfica, que la primera vez tarda un poco'); g.update(0.016);
  for (const z of ['tunnel', 'planet', 'hole']) { e.zone = z; e.warp.visible = true; e.stars.visible = true; fx.fires.forEach((f) => (f.q.visible = true)); if (!foto) { e.render(); await step(z === 'tunnel' ? 88 : z === 'planet' ? 94 : 100, 'Calentando la gráfica, que la primera vez tarda un poco'); } }
  fx.fires.forEach((f) => (f.q.visible = f.on)); g.reset(); g.phase = 'titulo'; g.pt = 0; g.setZone(1); g.v = 30;

  let pausa = false;
  // ----- controles
  const K = { KeyA: 'izq', ArrowLeft: 'izq', KeyD: 'der', ArrowRight: 'der', KeyW: 'sube', ArrowUp: 'sube', KeyS: 'baja', ArrowDown: 'baja' };
  addEventListener('keydown', (v) => { if (v.repeat) { if (v.code === 'Space') v.preventDefault(); return; } snd.on && snd.start(); const k = K[v.code]; if (k) { g.k[k] = true; if (k === 'izq' || k === 'der') g.press(k); if (k === 'sube' && g.phase === 'salto') g.press('frente'); v.preventDefault(); } if (v.code === 'Space' || v.code === 'KeyE') { if ((g.phase === 'titulo' || g.phase === 'fin') && v.code === 'Space' && document.activeElement?.tagName !== 'BUTTON') go(); else g.press('palanca'); if (g.phase !== 'titulo' && g.phase !== 'fin') v.preventDefault(); } if (v.code === 'ShiftLeft' || v.code === 'ShiftRight') g.press('escudo'); if (v.code === 'KeyR' || v.code === 'KeyF') g.press('fuego'); if (v.code === 'KeyH') { snd.start(); g.press('claxon'); } if ((v.code === 'KeyP' || v.code === 'Escape') && g.phase !== 'titulo' && g.phase !== 'fin') { pausa = !pausa; ui.pause(pausa); } });
  addEventListener('keyup', (v) => { const k = K[v.code]; if (k) g.k[k] = false; }); addEventListener('blur', () => { g.k = {}; g.mouse.down = false; });
  const c = $('c'); let st = null; c.addEventListener('webglcontextlost', (v) => { v.preventDefault(); $('grande').firstElementChild.textContent = 'La gráfica no ha podido'; $('grande').lastElementChild.textContent = 'Recarga la página y baja la calidad arriba a la derecha'; $('grande').classList.add('ver'); }); const mv = (v) => { g.mouse.x = (v.clientX / innerWidth) * 2 - 1; g.mouse.y = 1 - (v.clientY / innerHeight) * 2; };
  c.addEventListener('pointermove', (v) => { if (v.pointerType === 'mouse') mv(v); else if (st && v.pointerId === st.id) { g.tx = Math.max(-1, Math.min(1, (v.clientX - st.x) / 60)); g.ty = Math.max(-1, Math.min(1, (st.y - v.clientY) / 60)); } });
  c.addEventListener('pointerdown', (v) => { if (v.pointerType === 'mouse') { mv(v); if (v.button === 2) { g.press('escudo'); return; } g.mouse.down = true; g.press('fuego'); } else if (v.clientX < innerWidth * 0.45 && g.phase !== 'salto') st = { id: v.pointerId, x: v.clientX, y: v.clientY }; else { mv(v); g.press('fuego'); } });
  const up = (v) => { g.mouse.down = false; if (st && v.pointerId === st.id) { st = null; g.tx = g.ty = 0; } }; addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('contextmenu', (v) => v.preventDefault());
  for (const b of $('tactil').querySelectorAll('button')) b.addEventListener('pointerdown', (v) => { v.preventDefault(); g.press(b.dataset.a); }); if (touch) document.body.classList.add('tactil');
  const go = () => { pausa = false; snd.start(); $('res').classList.remove('on'); g.start(); }; $('ir').onclick = go; $('otra').onclick = go;
  $('son').onclick = () => { snd.start(); snd.vol = snd.vol > 0 ? 0 : 0.8; if (snd.master) snd.master.gain.value = snd.vol; $('son').textContent = snd.vol ? 'Sonido' : 'Sin sonido'; };
  $('full').onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => ui.hint('Aquí no me deja poner pantalla completa')); };
  const M = [['auto', 'auto'], ['ultra', 'ultra'], ['alta', 'alta'], ['media', 'media']]; $('cal').onclick = () => { const i = (M.findIndex((a) => a[0] === qs.modo) + 1) % M.length; qs.modo = M[i][0]; $('cal').textContent = 'Calidad: ' + M[i][1]; qs.k = { auto: 1, ultra: 1, alta: 0.8, media: 0.6 }[qs.modo]; e.skyScale = { auto: 1, ultra: 1, alta: 0.75, media: 0.5 }[qs.modo]; e.W = 0; size(); };
  let last = performance.now(); document.addEventListener('visibilitychange', () => { last = performance.now(); });

  const loop = (t) => {
    requestAnimationFrame(loop); const ms = t - last; last = t; if (document.hidden) return; if (pausa && g.phase !== 'titulo') return; g.update(Math.max(0.001, Math.min(0.05, ms / 1000))); e.render();
    // si no llega, baja la resolucion; nunca los efectos
    if (qs.modo === 'auto' && ms < 400) { qs.t += ms; if (++qs.n >= 45) { const a = qs.t / qs.n; qs.n = qs.t = 0; qs.frio--; if (a > 23 && qs.k > 0.42 && qs.frio <= 0) { qs.k *= a > 40 ? 0.72 : 0.87; if (qs.k < 0.7) e.skyScale = 0.6; e.W = 0; size(); qs.frio = 1; } } }
  };
  $('carga').style.opacity = 0; setTimeout(() => $('carga').remove(), 700); ui.title(true); if (touch) ui.hint('Esto está hecho para PC con buena gráfica; en el móvil irá justito');
  if (foto) { // modo foto: se avanza a mano y se pinta un solo fotograma
    window.shot = (fn) => { new Function('G', 'E', 'THREE', fn)(g, e, THREE); e.cab.screens.update(g.st || {}, true); const a = performance.now(); e.render(); const gl = e.renderer.getContext(), px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - a; };
    window.listo = true; return;
  }
  requestAnimationFrame(loop);
}
boot().catch((x) => { console.error(x); $('paso').textContent = 'No ha podido arrancar: ' + (x.message || x); });
