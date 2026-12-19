// AZAHAR ui - the LOADING SCREEN, on the page side: it covers the page at once, takes the mouse and the keys while it
// is up, hands the progress of the load to what draws it, and plays the way out. What it draws is in
// loader_scene.js: the corner of the street where the game begins (src/ui/intro.js), put together while it loads; it
// ends on the game's first shot and fades away over the game, already started under it - no cut.
//
// It draws in a WORKER when the browser can: the page's own bundle runs again in it (the inline script's text, so it
// works from file:// too) and runLoaderScene draws there, with the engine and the city kit, on two OffscreenCanvases
// (the scene and the letters): it keeps moving while the load blocks the page, and costs the load nothing. Without
// one (or if it does not draw within 1.5 s) the same scene draws on the page, between the steps of the load.
//
//   const L = createLoader();           // on top of everything at once
//   await L.ready;                      // its first frame is on screen
//   L.progress(p, step);                // p 0..1 of the whole load; step a key of STEPS (or [japanese, translation])
//   await L.breathe();                  // between two steps of the load: lets the page take the mouse (and the
//                                       // screen draw, without a worker); returns at once when the last was < 40 ms ago
//   await L.finish({ start });          // the way out: the screen settles on the game's first shot, start() is
//                                       // called (the game starts under it, on that shot), then the screen fades away;
//                                       // the promise resolves once it is removed
//   L.remove();                         // drop it at once (an error during the load)
//
// In the worker the entry must not start the game: `if (IN_LOADER_WORKER) runLoaderScene(self); else main();`

import { runLoaderScene } from './loader_scene.js';
import { FORMATS } from '../engine/display.js';
import { clampAspect } from '../engine/index.js';

export { runLoaderScene };

/** true when this bundle runs as the loading screen's worker */
export const IN_LOADER_WORKER = typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function';
// the bundle's own source (the inline script running now), for the worker
const BUNDLE = typeof document !== 'undefined' && document.currentScript ? document.currentScript.textContent : '';

/** The steps of the load: [japanese, short translation, katakana for the street's signs (their pixel font has few kanji and no voiced marks: ガ ジ パ...)]. */
export const STEPS = {
  boot: ['起動', 'arrancando', 'キドウ'],
  engine: ['描画エンジン', 'el motor de dibujo', 'モーター'],
  far: ['遠景の街', 'la ciudad lejana', 'シティ'],
  back: ['二列目の塔', 'la segunda fila de torres', 'タワー'],
  front: ['表通りの建物', 'los edificios de la calle', 'マチナミ'],
  rooms: ['店の奥', 'el fondo de las tiendas', 'ミセ'],
  tower: ['摩天楼', 'los rascacielos', 'タワー'],
  bridges: ['路地と電線', 'el callejón y los cables', 'ワイヤー'],
  plaza: ['空中広場', 'la plaza elevada', 'スクエア'],
  roofs: ['屋上', 'las azoteas', 'ルーフ'],
  stalls: ['屋台', 'los puestos del mercado', 'ヤタイ'],
  kerb: ['歩道', 'la acera', 'ストリート'],
  atlas: ['テクスチャ焼成', 'horneando las texturas', 'テクスチャ'],
  steam: ['湯気', 'el vapor', 'スチーム'],
  game: ['主人公', 'el personaje', 'ヒーロー'],
  destruct: ['破壊の準備', 'todo se podrá romper', 'ハカイ'],
  powers: ['異能と武器', 'poderes y armas', 'チカラ'],
  dress: ['店の暮らし', 'la vida de los locales', 'ライフ'],
  warm: ['GPU 予熱', 'calentando la GPU', 'GPU ヨネツ'],
  done: ['完了', '¡listo!', 'カンリョウ'],
};

const FADE_S = 1.2;            // the screen fades away over the game in this time
const OPTIONS_KEY = 'azahar.options.v1';

/**
 * Where the game's canvas will be (src/engine/display.js: the saved format, 16:9 by default, letterboxed in the
 * window): the scene of the screen draws in the same box, so its last frame is the game's first.
 */
function gameRect() {
  const ww = window.innerWidth || 1280, wh = window.innerHeight || 536;
  let format = '16:9';
  try { format = JSON.parse(localStorage.getItem(OPTIONS_KEY) || '{}').dispFormat || format; } catch (e) { /* no storage */ }
  const f = FORMATS.find((x) => x[0] === format);
  const aspect = f && f[2] > 0 ? f[2] : clampAspect(ww / wh);
  let w = ww, h = Math.round(ww / aspect);
  if (h > wh) { h = wh; w = Math.round(wh * aspect); }
  return { x: Math.floor((ww - w) / 2), y: Math.floor((wh - h) / 2), w, h };
}

/**
 * @param {{parent?: HTMLElement, worker?: boolean, steps?: Object, debug?: boolean}} [o]  worker: false draws on the page;
 *        debug: window.__loader = { shown, target, step, mode, onWorker, fps, slow, max, last, pieces } (scripted
 *        captures; slow = frames > 25 ms of the last 120, max / last in ms)
 */
export function createLoader(o = {}) {
  const doc = document, parent = o.parent || doc.body;
  const el = doc.createElement('div');
  el.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:1000;background:#000;cursor:crosshair;touch-action:none;user-select:none;-webkit-user-select:none;';
  parent.appendChild(el);
  let canvases = [], worker = null, fake = null, url = null, end = null, begun = false, gone = false, ptrX = -1, ptrY = -1;
  let lastYield = performance.now(), best = 0, readyFn, doneFn, drawn = false;
  const ready = new Promise((r) => { readyFn = r; });
  const done = new Promise((r) => { doneFn = r; });
  setTimeout(() => readyFn(), 600);

  // two canvases: the scene (the engine's WebGL2, in the game's box) and the letters over the window (2D)
  const placeCity = (c, R) => { c.style.left = R.x + 'px'; c.style.top = R.y + 'px'; c.style.width = R.w + 'px'; c.style.height = R.h + 'px'; };
  const newCanvases = () => {
    for (const c of canvases) c.remove();
    canvases = [0, 1].map(() => {
      const c = doc.createElement('canvas');
      c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;';
      el.appendChild(c);
      return c;
    });
    placeCity(canvases[0], gameRect());
    return canvases;
  };
  const size = () => ({ w: window.innerWidth || 1280, h: window.innerHeight || 536, dpr: window.devicePixelRatio || 1, rect: gameRect() });
  const post = (m, transfer) => {
    if (worker) worker.postMessage(m, transfer || []);
    else if (fake && fake.onmessage) fake.onmessage({ data: m });
  };
  const hear = (m) => {
    if (m.type === 'ready') { drawn = true; readyFn(); if (o.debug) window.__loaderFirst = performance.now(); }
    else if (m.type === 'dbg') window.__loader = { ...m, onWorker: !!worker };
    else if (m.type === 'error') { console.error('[loader] ' + m.msg); if (m.early && worker) onPage(); else remove(); }
    else if (m.type === 'handover') handover();
  };
  const init = (city, hud) => ({ type: 'init', city, hud, ...size(), steps: o.steps || STEPS, debug: !!o.debug });
  // the screen on the page (no worker, or the worker failed before its first frame)
  const onPage = () => {
    if (worker) { worker.terminate(); worker = null; }
    const [a, b] = newCanvases();
    fake = { onmessage: null, postMessage: (m) => hear(m), requestAnimationFrame: (f) => window.requestAnimationFrame(f) };
    runLoaderScene(fake);
    post(init(a, b));
  };
  const useWorker = o.worker !== false && BUNDLE && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function';
  if (useWorker) {
    try {
      url = URL.createObjectURL(new Blob([BUNDLE], { type: 'text/javascript' }));
      worker = new Worker(url);
      worker.onmessage = (e) => hear(e.data);
      worker.onerror = (e) => { console.error('[loader] worker: ' + (e.message || e)); e.preventDefault(); if (!fake) onPage(); };
      const [a, b] = newCanvases().map((c) => c.transferControlToOffscreen());
      post(init(a, b), [a, b]);
      // a worker that never draws (and never says why): the page draws instead
      setTimeout(() => { if (worker && !drawn && !gone) { console.warn('[loader] the worker does not draw, drawing on the page'); onPage(); } }, 1500);
    } catch (e) {
      console.warn('[loader] no worker, drawing on the page: ' + (e && e.message));
      onPage();
    }
  } else onPage();

  // ---- the mouse and the keys belong to the screen while it is up: forwarded to it, never to the page under it
  const base = performance.timeOrigin || 0;
  const pt = (e) => [e.clientX, e.clientY, base + e.timeStamp];
  const take = (e) => {
    e.stopPropagation();
    if (e.type === 'contextmenu' || e.type === 'pointerdown') e.preventDefault();
    if (e.type === 'pointermove') { ptrX = e.clientX; ptrY = e.clientY; post({ type: 'ptr', kind: 'move', pts: [pt(e)] }); }
    else if (e.type === 'pointerdown') { ptrX = e.clientX; ptrY = e.clientY; post({ type: 'ptr', kind: 'down', pts: [pt(e)] }); }
    else if (e.type === 'pointerout' && !e.relatedTarget) post({ type: 'ptr', kind: 'leave', pts: [pt(e)] });
  };
  const TYPES = ['pointermove', 'pointerdown', 'pointerup', 'pointerout', 'mousemove', 'mousedown', 'mouseup', 'click', 'dblclick',
    'contextmenu', 'wheel', 'keydown', 'keyup', 'touchstart', 'touchmove'];
  for (const t of TYPES) window.addEventListener(t, take, { capture: true, passive: false });
  const onResize = () => { const m = size(); if (canvases[0]) placeCity(canvases[0], m.rect); post({ type: 'resize', ...m }); };
  window.addEventListener('resize', onResize);

  // the game starts (once, whatever happens to the screen)
  function begin() {
    if (begun || !end) return;
    begun = true;
    if (end.start) { try { end.start(); } catch (e) { console.error(e); } }
  }
  // the screen is on the game's first shot: the game starts under it, draws a couple of frames, the screen fades away
  function handover() {
    begin();
    let n = 0;
    const wait = () => {
      if (++n < 3) { window.requestAnimationFrame(wait); return; }
      el.style.transition = `opacity ${FADE_S}s ease-in-out`;
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
      setTimeout(remove, FADE_S * 1000 + 80);
    };
    window.requestAnimationFrame(wait);
  }

  function remove() {
    begin();
    if (gone) return;
    gone = true;
    for (const t of TYPES) window.removeEventListener(t, take, { capture: true });
    window.removeEventListener('resize', onResize);
    if (worker) worker.terminate();
    if (url) URL.revokeObjectURL(url);
    if (fake) { post({ type: 'stop' }); fake.onmessage = null; }
    worker = null;
    el.style.background = 'none';
    el.remove();
    // the page under it learns where the mouse is (the game's sight starts under the cursor)
    if (ptrX >= 0) window.dispatchEvent(new MouseEvent('mousemove', { clientX: ptrX, clientY: ptrY }));
    doneFn();
  }

  return {
    el, ready, done,
    get onWorker() { return !!worker; },
    progress(p, step) {
      best = Math.max(best, Math.min(1, +p || 0));
      post({ type: 'progress', p: best, step: step || null });
    },
    breathe() {
      const t = performance.now();
      if (gone || t - lastYield < 40 || doc.hidden) return Promise.resolve();
      return new Promise((r) => {
        let fired = false;
        const go = () => { if (!fired) { fired = true; lastYield = performance.now(); r(); } };
        window.requestAnimationFrame(go);
        setTimeout(go, 50);
      });
    },
    finish(o2 = {}) {
      end = o2;
      if (gone) { begin(); return done; }
      post({ type: 'finish' });
      setTimeout(remove, 6000);       // whatever happens, the game shows
      return done;
    },
    remove,
  };
}
