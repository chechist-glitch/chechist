// Arranque, controles y bucle.
import * as THREE from 'three';
import { Engine } from './engine.js';
import { NAVES } from './naves.js';
import { GiantShip } from './ships/ship.js';
import { TX } from './ships/material.js';
import { LZ } from './gfx/luz.js';
import { makePanels } from './world/panels.js';
import { FX, makeShield } from './world/fx.js';
import { Flow, Wake } from './world/flow.js';
import { Rocks } from './world/rocks.js';
import { Decor } from './world/decor.js';
import { Cabin, grainTexture } from './cabin/cabin.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { Menu } from './menu.js';
import { Game } from './game.js';

const $ = (i) => document.getElementById(i), Q = new URLSearchParams(location.search), foto = Q.has('foto'), J = document.body.classList;
const wait = () => new Promise((r) => (foto ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));
const step = async (p, t) => { $('carga').querySelector('i').style.setProperty('--p', p + '%'); $('paso').textContent = t; await wait(); };
const touch = matchMedia('(pointer:coarse)').matches && !matchMedia('(any-pointer:fine)').matches && !foto, cl = (a, b, c) => Math.max(b, Math.min(c, a));

async function boot() {
  const T0 = performance.now(), crono = (t) => { if (Q.has('crono')) console.log('crono', t, Math.round(performance.now() - T0)); };
  await step(4, 'Llenando los depósitos'); await Promise.all([500, 700, 900].map((w) => document.fonts.load(`${w} 40px "Saira Condensed"`).catch(() => 0)));
  const e = new Engine($('c'), { keep: foto }); crono('motor'); await step(14, 'Forjando chapa');
  const pa = makePanels(1024, 3), pb = makePanels(1024, 19, { denso: true }); TX.uPA.value = pa.a; TX.uPB.value = pa.b; TX.uMA.value = pb.a; TX.uMB.value = pb.b; crono('chapa');
  const sun = (e.sun = new THREE.DirectionalLight(0xffffff, 1)); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -25, right: 25, top: 25, bottom: -25, near: 1, far: 170 }); e.space.add(sun, sun.target);
  const ships = []; for (const n of NAVES) {
    await step(20 + ships.length * 12, `Botando ${n.name}`); const ship = new GiantShip(e.renderer, n.build, { dirs: +(Q.get('d') || (touch ? 32 : 96)), res: foto || touch ? 1024 : 2048, bakeLod: 1 }), I = ship.info; e.space.add(ship.group); e.pre.addTree(ship.group);
    const shield = makeShield(I.half + 1.5, 6.3, 17.6); shield.position.y = 0.6; ship.group.add(shield); const h = shield.hit; shield.hit = (p, k) => h(p.clone().setY(p.y - 0.6), k);
    const em = [...I.bow.map((b, i) => ({ p: [b.x, b.y, b.z], r: 0.05, out: 0.9 + 0.3 * (i % 3), len: 44, k: 1 })), ...ship.kit.engines.slice().sort((a, b) => b.r - a.r).slice(0, 6).map((q) => ({ p: [q.p[0], q.p[1], q.p[2] + 1.5], r: q.r * 0.7, out: 0.1, len: 60, k: 1.5 }))]; const wake = new Wake(em); wake.m.material.uniforms.uC.value.set(I.plume); e.fx.add(wake.m); ship.free(); ships.push({ spec: n, ship, shield, wake }); crono(n.name);
  }
  await step(70, 'Encendiendo la cabina'); let gi = null; try { const j = await (await fetch('./lib/luz-cabina.json')).json(), b = Uint8Array.from(atob(j.datos), (c) => c.charCodeAt(0)); gi = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); } catch (x) { console.warn('sin luz horneada', x); }
  const cab = new Cabin(e, gi, { grain: grainTexture(e.tex.noise) }); e.cab = cab; crono('cabina');
  await step(76, 'Rellenando el espacio'); const fx = new FX(e), flow = new Flow(touch ? 120000 : 420000), rocks = new Rocks(touch || Q.has('rapido')), decor = new Decor(e); e.fx.add(flow.m); e.space.add(rocks.group); for (const s of rocks.sets) { e.pre.add(s.a); e.pre.add(s.b); } decor.makeWreck(ships[1].ship); e.lines = [flow.m, ...ships.map((s) => s.wake.m)]; crono('espacio');
  const snd = new Sound(), ui = new UI(), opt = {}, g = new Game({ e, ships, cab, fx, flow, rocks, decor, snd, ui, sun, opt }); Object.assign(window, { G: g, THREE, E: e, LZ });

  // ----- tamaño y ajustes
  const au = { k: 1, techo: 1, n: 0, t: 0, frio: 90, bien: 0 }, maxT = e.renderer.capabilities.maxTextureSize;
  const size = () => { const w = innerWidth, h = innerHeight, d = foto ? 1 : Math.min(devicePixelRatio || 1, 2), lim = Math.sqrt((touch ? 1.2e6 : 8.4e6) / (w * h * d * d)); e.resize(w, h, Math.min(1, lim) * d); ui.size(w, h, foto ? 1 : d); };
  const aplica = (v, k) => {
    Object.assign(e.cal, { taa: v.taa, ao: v.ao, niebla: v.niebla, mb: v.mb, dof: v.dof, brillo: v.brillo, grano: v.grano, nitidez: v.nitidez, detalle: v.detalle, particulas: v.particulas, fov: v.fov, aberr: v.aberr, cielo: v.cielo }); Object.assign(opt, { dif: v.dif, sens: v.sens, invY: v.invY, temblor: v.temblor, fogonazo: v.fogonazo });
    const sm = Math.min(v.sombra, maxT); if (sun.shadow.mapSize.x !== sm) { sun.shadow.mapSize.set(sm, sm); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } } flow.setCount(v.particulas); for (const s of ships) s.wake.setCount(v.particulas); if (k === 'esc' || k === 'cal') Object.assign(au, { k: 1, techo: 1, frio: 60, bien: 0, n: 0, t: 0 }); e.cal.escala = v.esc > 0 ? v.esc : au.k; snd.volumen(v.vol, v.mus); $('fps').textContent = ''; size();
  };
  const menu = new Menu({ gpu: e.gpu, aplica }); if (foto) { Object.assign(menu.val, { cal: 'ultra', esc: 1, taa: 1, ao: 1, niebla: 1, mb: 0.5, dof: 1, cielo: 1, sombra: 4096, detalle: 1.3, particulas: 1, temblor: 1 }); }
  // ----- calentar: se pintan todos los efectos una vez en pequeño para que luego no haya tirones
  e.resize(256, 144, 1); e.cal.escala = 1; await step(82, 'Calentando la gráfica, que la primera vez tarda un poco'); if (!foto) { for (const [i, z] of ['planet', 'tunnel', 'hole'].entries()) { g.update(0.016); e.zone = z; e.warp.visible = true; e.fuera = false; cab.show(true); fx.fires[0].q.visible = fx.fires[1].q.visible = true; fx.beams[0].q.visible = true; for (const s of ships) { s.shield.visible = true; s.wake.m.visible = true; s.ship.group.visible = true; } decor.wreck.g.visible = true; e.render(); await step(86 + i * 6, 'Calentando la gráfica, que la primera vez tarda un poco'); } for (const f of fx.fires) f.q.visible = false; fx.beams[0].q.visible = false; decor.wreck.g.visible = false; } crono('calentar');
  aplica(menu.val); addEventListener('resize', size); cab.screens.update({}, true); g.hangar();

  // ----- pausa, opciones y modo foto
  let pausa = false, lock = null; const c = $('c'), corre = () => !['hangar', 'fin'].includes(g.phase);
  const agarra = () => { if (touch || lock === false || !c.requestPointerLock) return; try { const r = c.requestPointerLock({ unadjustedMovement: true }); if (r && r.catch) r.catch((x) => { if (x && x.name === 'NotSupportedError') { const q = c.requestPointerLock(); q && q.catch && q.catch(() => (lock = false)); } else if (x && x.name === 'SecurityError') lock = false; }); } catch { lock = false; } }, suelta = () => { if (document.pointerLockElement) document.exitPointerLock(); };
  const full = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen({ navigationUI: 'hide' })).catch(() => { g.phase === 'hangar' ? ($('full').textContent = 'Aquí no deja') : ui.hint('Aquí no me deja poner pantalla completa'); }); };
  const cierra = () => { menu.cierra(); if (pausa) { pausa = false; J.add('jugando'); agarra(); } }, sale = () => { menu.cierra(); pausa = false; g.foto = null; J.remove('limpio'); suelta(); g.hangar(); };
  const abre = (d) => { g.k = {}; g.press('suelta'); g.press('bajaescudo'); if (corre()) { pausa = true; suelta(); J.remove('jugando'); menu.botones([['Seguir', cierra], ['Pantalla completa', full, 1], ['Modo foto', () => fotoOn(true), 1], ['Repetir carrera', () => { menu.cierra(); go(); }, 1], ['Volver al hangar', sale, 1]]); } else menu.botones([['Listo', cierra], ['Pantalla completa', full, 1]]); menu.abre(d); };
  const fotoOn = (on) => { menu.cierra(); if (on) { pausa = true; suelta(); g.foto = { a: 2.5, b: 0.18, d: 27, f: 45, o: new THREE.Vector3() }; J.add('limpio'); J.remove('jugando'); } else { g.foto = null; J.remove('limpio'); abre(); } };
  const go = () => { pausa = false; g.foto = null; J.remove('limpio'); snd.start(); $('res').classList.remove('on'); g.stick.x = g.stick.y = 0; g.start(); agarra(); }; g.cambia = (i) => { if (g.phase !== 'hangar') return; snd.start(); g.elige(i); const pt = g.pt; g.hangar(); g.pt = pt; g.flash = 0.35; snd.whoosh(0, 1.4); };
  $('ir').onclick = go; $('otra').onclick = go; $('cambia').onclick = () => g.hangar(); $('ops').onclick = () => abre(); $('mandos').onclick = () => abre('mandos'); $('full').onclick = full; document.addEventListener('fullscreenchange', () => { $('full').textContent = document.fullscreenElement ? 'Salir de pantalla completa' : 'Pantalla completa'; });
  document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement === c) lock = true; else if (lock && corre() && !pausa && !document.hidden) abre(); });

  // ----- controles
  const K = { KeyA: 'izq', KeyD: 'der', ArrowLeft: 'fizq', ArrowRight: 'fder', ArrowUp: 'farr', ArrowDown: 'faba', KeyW: 'turbo', KeyS: 'freno' }, U = { Space: 'espacio', KeyE: 'palanca', ShiftLeft: 'quiebro', ShiftRight: 'quiebro', Digit1: 'arma1', Digit2: 'arma2', Digit3: 'arma3', Numpad1: 'arma1', Numpad2: 'arma2', Numpad3: 'arma3', KeyC: 'camara', KeyH: 'claxon', KeyQ: 'arma-' };
  addEventListener('keydown', (v) => {
    const F = document.activeElement?.tagName, enMenu = menu.on || g.foto; if (v.code === 'Escape' || v.code === 'KeyP') { if (g.foto) fotoOn(false); else if (menu.on) cierra(); else if (!v.repeat) abre(); v.preventDefault(); return; } if (v.code === 'KeyF' && corre() && !v.ctrlKey) { fotoOn(!g.foto); return; } if (enMenu) return;
    if (g.phase === 'hangar') { if (v.repeat) return; if (v.code === 'ArrowLeft' || v.code === 'KeyA') g.cambia(g.idx - 1); else if (v.code === 'ArrowRight' || v.code === 'KeyD') g.cambia(g.idx + 1); else if ((v.code === 'Enter' || v.code === 'Space') && F !== 'BUTTON') go(); else return; v.preventDefault(); return; } if (g.phase === 'fin') { if ((v.code === 'Enter' || v.code === 'Space') && F !== 'BUTTON') go(); return; }
    const k = K[v.code], u = U[v.code]; if (k || u) v.preventDefault(); if (v.repeat) return; snd.start(); if (k) { g.k[k] = true; if (k === 'izq' || k === 'der') g.press(k); if (k === 'turbo') g.press('frente'); } if (u) g.press(u);
  });
  addEventListener('keyup', (v) => { const k = K[v.code]; if (k) g.k[k] = false; if (v.code === 'Space') g.press('bajaescudo'); }); addEventListener('blur', () => { g.k = {}; g.press('suelta'); g.press('bajaescudo'); });
  const st = g.stick, abs = (v) => { st.x = (v.clientX / innerWidth) * 2 - 1; st.y = 1 - (v.clientY / innerHeight) * 2; }; let dedo = null, gira = null;
  addEventListener('pointermove', (v) => {
    if (gira) { const dx = v.clientX - gira.x, dy = v.clientY - gira.y; gira.x = v.clientX; gira.y = v.clientY; if (g.foto) { if (gira.b === 2) { const o = g.foto; o.o.y = cl(o.o.y + dy * 0.03, -14, 14); o.o.z = cl(o.o.z + dx * 0.05, -26, 26); } else { g.foto.a -= dx * 0.005; g.foto.b = cl(g.foto.b + dy * 0.004, -1.3, 1.3); } } else { g.giro.x += dx * 0.005; g.giro.y = cl(g.giro.y + dy * 0.004, -0.7, 0.9); } return; }
    if (pausa || !corre()) return; if (dedo && v.pointerId === dedo.id) { st.x = cl((v.clientX - dedo.x) / 90, -1, 1); st.y = cl((dedo.y - v.clientY) / 90, -1, 1); return; } if (v.pointerType !== 'mouse') return; if (document.pointerLockElement === c) { const m = 0.0021 * opt.sens, a = innerWidth / innerHeight; st.x = cl(st.x + (v.movementX * m) / Math.max(1, a * 0.62), -1, 1); st.y = cl(st.y - v.movementY * m, -1, 1); } else abs(v);
  });
  addEventListener('pointerdown', (v) => {
    const t = v.target; if (t.closest && t.closest('button,form,input,a')) return; if (g.foto || g.phase === 'hangar') { gira = { x: v.clientX, y: v.clientY, b: v.button }; return; } if (pausa || !corre()) return; snd.start(); if (v.pointerType === 'mouse') { if (document.pointerLockElement !== c) { abs(v); if (lock !== false) agarra(); } g.press(v.button === 2 ? 'escudo' : v.button === 1 ? 'quiebro' : 'fuego'); } else if (v.clientX < innerWidth * 0.45 && g.phase !== 'salto') dedo = { id: v.pointerId, x: v.clientX, y: v.clientY }; else { abs(v); g.press('fuego'); }
  });
  const up = (v) => { gira = null; if (dedo && v.pointerId === dedo.id) { dedo = null; st.x = st.y = 0; return; } if (v.pointerType === 'mouse' && v.button === 2) g.press('bajaescudo'); else g.press('suelta'); }; addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('contextmenu', (v) => v.preventDefault());
  addEventListener('wheel', (v) => { if (g.foto) g.foto.d = cl(g.foto.d * (1 + v.deltaY * 0.0011), 6, 90); else if (corre() && !pausa && Math.abs(v.deltaY) > 4 && performance.now() - (g.ru || 0) > 130) { g.ru = performance.now(); g.press(v.deltaY > 0 ? 'arma+' : 'arma-'); } }, { passive: true });
  for (const b of $('tactil').querySelectorAll('button')) { b.addEventListener('pointerdown', (v) => { v.preventDefault(); g.press(b.dataset.a); }); b.addEventListener('pointerup', () => g.press('bajaescudo')); } if (touch) J.add('tactil');
  c.addEventListener('webglcontextlost', (v) => { v.preventDefault(); ui.big('La gráfica no ha podido', 'Recarga la página y baja la calidad en Opciones'); clearTimeout(ui.tm.grande); pausa = true; });

  // ----- bucle
  const gn = (e.gpu.match(/(NVIDIA|AMD|Intel|Apple|Radeon)[^,()]*?(?= Direct3D|\/| \(0x|,|\)|$)/i) || [e.gpu])[0]; let last = performance.now(), fpsT = 0, fpsN = 0, fps = 0, cuadro = 0;
  const loop = (t) => {
    requestAnimationFrame(loop); const ms = t - last; last = t; if (document.hidden) return; const dt = cl(ms / 1000, 0.001, 0.05);
    if (pausa) { e.pre.P.uInstV.value.set(0, 0, 0); g.view(0, dt, g.phase, g.zona); g.ui.frame(g); } else g.update(dt); e.render(); cuadro++;
    fpsT += ms; fpsN++; if (fpsT > 500) { fps = (1000 * fpsN) / fpsT; fpsT = fpsN = 0; const m = menu.val; if (m.fps) $('fps').textContent = `${Math.round(fps)} fps, ${e.w} × ${e.h}`; if (menu.on) $('equipog').textContent = `${gn}. ${Math.round(fps)} fps pintando a ${e.w} × ${e.h} y sacando ${e.W} × ${e.H}.`; }
    // resolucion interna automatica: baja si no llega y vuelve a subir en cuanto puede
    if (menu.val.esc === 0 && ms < 260 && !document.hidden) { au.t += ms; if (++au.n >= 40) { const a = au.t / au.n; au.n = au.t = 0; if (--au.frio > 86) return; const sube = au.k < au.techo && a < 17.6; let k = au.k; if (a > 20.5 && au.frio < 86) { k = Math.max(0.5, au.k * cl(Math.sqrt(16.4 / a), 0.72, 0.94)); if (au.subio) au.techo = au.k * 0.97; au.bien = 0; au.subio = false; } else if (sube && ++au.bien >= 5) { k = Math.min(au.techo, au.k * 1.09); au.bien = 0; au.subio = true; } if (Math.abs(k - au.k) > 0.012) { au.k = k; e.cal.escala = k; size(); au.frio = 86; } } }
  };
  document.addEventListener('visibilitychange', () => { last = performance.now(); if (document.hidden && corre() && !pausa && !foto) abre(); });
  $('carga').style.opacity = 0; setTimeout(() => $('carga').remove(), 700); if (touch) ui.hint('Esto está hecho para PC con buena gráfica; en el móvil irá justito'); crono('listo');
  if (foto) { // modo foto: se avanza a mano y se pinta lo que se pida
    const N = +(Q.get('fr') || 4); if (Q.has('escala')) { e.cal.escala = +Q.get('escala'); size(); } window.shot = (fn) => { new Function('G', 'E', 'THREE', 'M', fn)(g, e, THREE, menu); if (!e.fuera) cab.screens.update(g.st || {}, true); const a = performance.now(); if (N > 1) e.reset = 1; const mov = Q.has('mov'); for (let i = 0; i < N; i++) { if (mov && i) { g.mudo = true; g.update(1 / 60); g.mudo = false; } e.render(); } const gl = e.renderer.getContext(), px = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return performance.now() - a; }; window.listo = true; return;
  }
  requestAnimationFrame(loop);
}
boot().catch((x) => { console.error(x); $('paso').textContent = 'No ha podido arrancar: ' + (x.message || x); });
