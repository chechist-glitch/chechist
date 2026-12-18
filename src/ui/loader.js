// AZAHAR ui - the LOADING SCREEN: a flight down a street canyon of the night city in 3D, no textures (boxes, light
// and colour), seen with PARALLAX through the mouse, that grows from a bare sketch to the finished night as the load
// goes from 0 to 100 %:
//     0 %  wire outlines on a grid            40 %  windows lighting up one by one
//    10 %  plain grey volumes                 55 %  neon: bands, roof lines, blade signs of glyphs, bloom
//    25 %  colour, sky, haze                  70 %  rain, the wet street mirroring it all
//                                             85 %  traffic in the sky, rooftop clutter, the final grade
// Over it, strong neon typography: the name, the percentage, the step in Japanese with its short translation, the
// stage of the drawing. A click gives the neon a jolt. At the end the camera rushes forward, a BLACKOUT (the neon
// stutters and dies), then the street's lights come on behind a pair of neon shutters that open from the middle; the
// screen is gone after that.
//
// It draws in a WORKER on OffscreenCanvases when the browser can (WebGL2 for the city, 2D for the letters): it keeps
// moving while the load blocks the page, and costs the load nothing; without one, on the page between the steps of
// the load. Mouse and keys go to the screen only while it is up (the game under it hears none).
//
//   const L = createLoader();           // on top of everything at once
//   await L.ready;                      // its first frame is on screen
//   L.progress(p, step);                // p 0..1 of the whole load; step a key of STEPS (or [japanese, translation])
//   await L.breathe();                  // between two steps of the load: lets the page take the mouse (and the
//                                       // screen draw, without a worker); returns at once when the last was < 40 ms ago
//   await L.finish({ dark, lights });   // the transition: dark() is called in the blackout (start the game there),
//                                       // lights (the game's canvas) comes on with a flicker as the shutters open;
//                                       // the promise resolves once the screen is removed
//   L.remove();                         // drop it at once (an error during the load)

/** The steps of the load: [japanese, short translation]. */
export const STEPS = {
  boot: ['起動', 'arrancando'],
  engine: ['描画エンジン', 'el motor de dibujo'],
  far: ['遠景の街', 'la ciudad lejana'],
  back: ['二列目の塔', 'la segunda fila de torres'],
  front: ['表通りの建物', 'los edificios de la calle'],
  rooms: ['店の奥', 'el fondo de las tiendas'],
  tower: ['摩天楼', 'los rascacielos'],
  bridges: ['路地と電線', 'el callejón y los cables'],
  plaza: ['空中広場', 'la plaza elevada'],
  roofs: ['屋上', 'las azoteas'],
  stalls: ['屋台', 'los puestos del mercado'],
  kerb: ['歩道', 'la acera'],
  atlas: ['テクスチャ焼成', 'horneando las texturas'],
  steam: ['湯気', 'el vapor'],
  game: ['主人公', 'el personaje'],
  destruct: ['破壊の準備', 'todo se podrá romper'],
  powers: ['異能と武器', 'poderes y armas'],
  dress: ['店の暮らし', 'la vida de los locales'],
  warm: ['GPU 予熱', 'calentando la GPU'],
  done: ['完了', '¡listo!'],
};

const REVEAL_S = 1.1;          // the shutters open in this time (the street's lights come on with them)

/**
 * @param {{parent?: HTMLElement, worker?: boolean, steps?: Object, debug?: boolean}} [o]  worker: false draws on the page;
 *        debug: window.__loader = { shown, mode, onWorker, fps, slow } (scripted captures; slow = frames > 25 ms of
 *        the last 120)
 */
export function createLoader(o = {}) {
  const doc = document, parent = o.parent || doc.body;
  const el = doc.createElement('div');
  el.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:1000;background:#000;cursor:crosshair;touch-action:none;user-select:none;-webkit-user-select:none;';
  parent.appendChild(el);
  let canvases = [], worker = null, fake = null, url = null, end = null, dark = false, gone = false, ptrX = -1, ptrY = -1;
  let lastYield = performance.now(), best = 0, readyFn, doneFn, drawn = false;
  const ready = new Promise((r) => { readyFn = r; });
  const done = new Promise((r) => { doneFn = r; });
  setTimeout(() => readyFn(), 600);

  // two canvases: the city (WebGL2) and the letters over it (2D)
  const newCanvases = () => {
    for (const c of canvases) c.remove();
    canvases = [0, 1].map(() => {
      const c = doc.createElement('canvas');
      c.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;';
      el.appendChild(c);
      return c;
    });
    return canvases;
  };
  const size = () => ({ w: window.innerWidth || 1280, h: window.innerHeight || 536, dpr: window.devicePixelRatio || 1 });
  const post = (m, transfer) => {
    if (worker) worker.postMessage(m, transfer || []);
    else if (fake && fake.onmessage) fake.onmessage({ data: m });
  };
  const hear = (m) => {
    if (m.type === 'ready') { drawn = true; readyFn(); if (o.debug) window.__loaderFirst = performance.now(); }
    else if (m.type === 'dbg') window.__loader = { ...m, onWorker: !!worker };
    else if (m.type === 'error') { console.error('[loader] ' + m.msg); if (m.early && worker) onPage(); else remove(); }
    else if (m.type === 'dark') {
      goDark();
      if (end && end.lights) lightsOn(end.lights);
      post({ type: 'reveal' });
    } else if (m.type === 'revealed') remove();
  };
  const init = (city, hud) => ({ type: 'init', city, hud, ...size(), steps: o.steps || STEPS, debug: !!o.debug, reveal: REVEAL_S });
  // the screen on the page (no worker, or the worker failed before its first frame)
  const onPage = () => {
    if (worker) { worker.terminate(); worker = null; }
    const [a, b] = newCanvases();
    fake = { onmessage: null, postMessage: (m) => hear(m), requestAnimationFrame: (f) => window.requestAnimationFrame(f) };
    loaderProgram(fake);
    post(init(a, b));
  };
  const useWorker = o.worker !== false && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function';
  if (useWorker) {
    try {
      url = URL.createObjectURL(new Blob(['(' + loaderProgram.toString() + ')(self);'], { type: 'text/javascript' }));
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
  const onResize = () => post({ type: 'resize', ...size() });
  window.addEventListener('resize', onResize);

  // the blackout: what was waiting for the end of the load starts (once, whatever happens to the screen)
  function goDark() {
    if (dark || !end) return;
    dark = true;
    if (end.dark) { try { end.dark(); } catch (e) { console.error(e); } }
  }

  function remove() {
    goDark();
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
      if (gone) { goDark(); return done; }
      post({ type: 'finish' });
      setTimeout(remove, 6000);       // whatever happens, the street shows
      return done;
    },
    remove,
  };
}

/** The street's lights come on behind the shutters: the element's brightness from dark to full, flickering like tubes. */
function lightsOn(el, s = REVEAL_S) {
  const keys = [[0, 0], [0.16, 0], [0.2, 0.6], [0.25, 0.08], [0.33, 0.75], [0.39, 0.25], [0.52, 0.95], [0.6, 0.7], [0.75, 1], [1, 1]];
  const t0 = performance.now();
  const step = () => {
    const u = (performance.now() - t0) / 1000 / s;
    if (u >= 1) { el.style.filter = ''; return; }
    let v = 1;
    for (let i = 1; i < keys.length; i++) {
      if (u > keys[i][0]) continue;
      const [a, va] = keys[i - 1], [b, vb] = keys[i];
      v = va + (vb - va) * (u - a) / (b - a);
      break;
    }
    el.style.filter = `brightness(${v.toFixed(3)})`;
    window.requestAnimationFrame(step);
  };
  el.style.filter = 'brightness(0)';
  window.requestAnimationFrame(step);
}

/**
 * The screen itself: draws on the two canvases it is given (OffscreenCanvases in a worker, or canvases on the page)
 * and talks through self.onmessage / self.postMessage. SELF-CONTAINED: its source runs in a worker as it is, so it
 * uses nothing from outside this function.
 */
function loaderProgram(self) {
  const LOOP = 260;              // m of street, wrapping round (the camera flies on for ever)
  const HALF = 9;                // half the width of the street, m (facade to facade)
  const FOV = 0.9;              // vertical field of view, rad
  // the stages of the drawing: from where in the load, japanese, translation
  const STAGES = [[0, '線画', 'líneas'], [0.1, '立体', 'volúmenes'], [0.22, '色彩', 'color'], [0.36, '灯り', 'luces'],
    [0.52, 'ネオン', 'neón'], [0.7, '雨', 'lluvia'], [0.85, '仕上げ', 'acabado']];
  const HEAVY = '"Arial Black","Segoe UI Black","Helvetica Neue",Arial,sans-serif';
  const JPB = '"Yu Gothic UI","Yu Gothic","Meiryo","Hiragino Kaku Gothic ProN","Noto Sans JP","MS Gothic",sans-serif';
  const UI = '"Segoe UI","Helvetica Neue",Arial,sans-serif';
  const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
  const mk = (w, h) => {
    w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ss = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const clock = () => performance.now() / 1000;
  let seed = 7;
  const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };

  let glc = null, gl = null, hc = null, hx = null, cssW = 1, cssH = 1, dpr = 1, GW = 1, GH = 1, HS = 1, steps = {};
  let P = null, buf = null, fbo = null, nInst = 0;
  let target = 0, shown = 0, step = 'boot', stepT = -9, nextStep = null;
  let mode = 'load', modeT = 0, sentDark = false, sentReveal = false, started = false, last = 0, debug = false, dbgT = 0, reveal = 1.1;
  let camZ = 0, speed = 4, pulse = 0, glitch = 0, glitchT = 2.5, expo = 1, glState = 0, glT0 = 0, parallel = null;
  const ptr = { x: 0, y: 0, sx: 0, sy: 0, in: false };
  const dts = [], sparks = [];
  const cache = new Map();

  // ---------------------------------------------------------------------------------------------------------
  // The city: boxes on both sides of the street and rows behind, blade signs, rooftop clutter. Each box rises from
  // the street when the load passes its mark (th).
  // ---------------------------------------------------------------------------------------------------------
  function city() {
    const I = [];
    // x0, z0, size x, size z | height, seed, mark, base y | kind, mark of the box it stands on
    const box = (x0, z0, sx, sz, h, th, kind, by = 0, pth = -1) => I.push(x0, z0, sx, sz, h, rnd(), th, by, kind, pth, 0, 0);
    for (const side of [-1, 1]) {
      for (let z = 0; z < LOOP;) {
        const w = rnd(6, 13), d = rnd(8, 14), tall = rnd() < 0.16, h = tall ? rnd(34, 64) : rnd(8, 22);
        const th = rnd() < 0.4 ? -0.1 : rnd(0, 0.2);
        box(side > 0 ? HALF : -HALF - d, z, d, w, h, th, 0);
        // a blade sign out over the street, glyphs down it
        if (rnd() < 0.55) {
          const sh = rnd(4, Math.min(12, h - 3.5)), sy = rnd(3.5, Math.max(3.7, h - sh - 1));
          box(side > 0 ? HALF - 1.8 : -HALF, z + rnd(1, w - 1), 1.8, 0.3, sh, rnd(0.52, 0.66), 3, sy);
        }
        // rooftop clutter: an antenna, a water tank, an AC cage
        for (let k = rnd() < 0.7 ? Math.floor(rnd(1, 4)) : 0; k > 0; k--) {
          const ant = rnd() < 0.4, s = ant ? 0.3 : rnd(1.5, 3.5);
          const x0 = side > 0 ? HALF + rnd(1, d - s - 1) : -HALF - d + rnd(1, d - s - 1);
          box(x0, z + rnd(0.5, w - s - 0.5), s, s, ant ? rnd(4, 9) : rnd(1, 2.5), rnd(0.8, 0.92), 4, h, th);
        }
        z += w + rnd(0, 1.6);
      }
      for (let z = 0; z < LOOP;) {
        const w = rnd(9, 18), d = rnd(10, 20), x = rnd(28, 44);
        box(side > 0 ? x : -x - d, z, d, w, rnd(35, 120), rnd(0.06, 0.3), 1);
        z += w + rnd(2, 8);
      }
      for (let z = 0; z < LOOP;) {
        const w = rnd(18, 40), d = rnd(18, 40), x = rnd(62, 160);
        box(side > 0 ? x : -x - d, z, d, w, rnd(90, 230), rnd(0.14, 0.4), 2);
        z += w + rnd(4, 20);
      }
    }
    return new Float32Array(I);
  }

  const HASH = `
float h1(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float hs(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
vec3 neon(float s) { s = fract(s * 7.13); return s < 0.3 ? vec3(1.0, 0.17, 0.84) : s < 0.55 ? vec3(0.13, 0.91, 1.0) : s < 0.75 ? vec3(1.0, 0.6, 0.12) : s < 0.88 ? vec3(0.62, 0.34, 1.0) : vec3(0.35, 1.0, 0.55); }
`;
  // the stages, as weights 0..1 from the quality q (the shown progress)
  const STAGE = `
float stWire(float q) { return 1.0 - smoothstep(0.1, 0.24, q); }
float stSolid(float q) { return smoothstep(0.05, 0.2, q); }
float stColor(float q) { return smoothstep(0.2, 0.36, q); }
float stWin(float q) { return smoothstep(0.34, 0.58, q); }
float stNeon(float q) { return smoothstep(0.52, 0.7, q); }
float stWet(float q) { return smoothstep(0.68, 0.85, q); }
float stFin(float q) { return smoothstep(0.84, 1.0, q); }
`;
  const VS_BOX = `#version 300 es
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN;
layout(location=2) in vec4 aI; layout(location=3) in vec4 aJ; layout(location=4) in vec4 aK;
uniform mat4 uVP; uniform float uCamZ, uLoop, uMirror, uQ;
out vec3 vW, vN, vL, vS; flat out float vSeed, vKind;
void main() {
  float grow = smoothstep(aJ.z, aJ.z + 0.07, uQ);
  float lift = aK.y < 0.0 ? 1.0 : smoothstep(aK.y, aK.y + 0.07, uQ);
  vec3 S = vec3(aI.z, aJ.x * max(grow, 0.0002), aI.w);
  float rel = mod(aI.y - uCamZ - 14.0, uLoop) - uLoop + 14.0;
  vec3 w = vec3(aI.x, aJ.w * lift, uCamZ + rel) + aP * S;
  vL = aP * S; vS = S; vN = aN; vSeed = aJ.y; vKind = aK.x;
  w.y *= uMirror;
  vW = w;
  gl_Position = uVP * vec4(w, 1.0);
}`;
  const FS_BOX = `#version 300 es
precision highp float;
in vec3 vW, vN, vL, vS; flat in float vSeed, vKind;
uniform float uQ, uT, uMirror, uPulse, uExpo, uLoop;
uniform vec3 uCam, uFog, uHor;
out vec4 o;
${HASH}${STAGE}
void main() {
  vec3 an = abs(vN);
  vec2 f, fs;
  if (an.x > 0.5) { f = vL.zy; fs = vS.zy; } else if (an.z > 0.5) { f = vL.xy; fs = vS.xy; } else { f = vL.xz; fs = vS.xz; }
  float q = uQ, s = vSeed, wire = stWire(q), solid = stSolid(q), colr = stColor(q), win = stWin(q), neonK = stNeon(q);
  bool isRoof = an.y > 0.5, isSign = vKind > 2.5 && vKind < 3.5, isClutter = vKind > 3.5;
  // the volumes: grey under a key light at first, then two strong night tones (magenta from one side, cyan from
  // the other) and the street's glow from below
  float key = 0.32 + 0.68 * max(dot(vN, normalize(vec3(-0.55, 0.75, 0.38))), 0.0);
  vec3 grey = vec3(0.46) * key;
  vec3 tone = vN.x > 0.5 ? vec3(0.34, 0.07, 0.3) : vN.x < -0.5 ? vec3(0.06, 0.16, 0.3) : vN.z > 0.5 ? vec3(0.16, 0.08, 0.26) : vec3(0.05, 0.04, 0.1);
  if (isRoof) tone = vec3(0.035, 0.03, 0.07);
  vec3 col = tone * mix(0.55, 1.0, h1(vec2(s, 3.1)));
  if (vKind > 0.5 && vKind < 2.5) col *= 0.75;
  if (!isRoof) col += vec3(0.45, 0.1, 0.35) * exp(-max(vW.y, 0.0) * 0.1) * 0.5;
  col = mix(grey, col, colr) * solid;
  vec3 em = vec3(0.0);
  if (vKind < 2.5 && !isRoof) {
    // windows on a grid, lighting up one by one as the load goes on
    vec2 cell = vKind < 0.5 ? vec2(1.7, 2.7) : vec2(2.2, 3.0);
    vec2 c = floor(f / cell), g = fract(f / cell);
    float inside = step(0.18, g.x) * step(g.x, 0.82) * step(0.26, g.y) * step(g.y, 0.76) * step(4.2, f.y) * step(0.9, fs.y - f.y);
    float r = h1(c + s * 13.7);
    float on = step(r, 0.42 * win);
    vec3 wc = h1(c.yx + s) > 0.55 ? vec3(1.0, 0.7, 0.4) : (h1(c + s * 2.0) > 0.5 ? vec3(0.45, 0.82, 1.0) : vec3(1.0, 0.45, 0.82));
    float fl = 0.82 + 0.18 * sin(uT * (0.7 + r * 3.0) + r * 60.0);
    em += inside * on * wc * fl * (vKind < 0.5 ? 0.85 : 0.6);
    col = mix(col, vec3(0.015, 0.02, 0.04) + col * 0.5, inside * (1.0 - on) * colr);
    // the shop fronts at street level: a lit glass band, its colour from the building
    if (vKind < 0.5) {
      float shop = step(0.4, f.y) * step(f.y, 3.3) * step(0.5, f.x) * step(f.x, fs.x - 0.5);
      vec3 sc = mix(vec3(1.0, 0.72, 0.45), neon(s + 0.61), 0.45);
      em += shop * sc * win * (0.55 + 0.1 * sin(uT * 2.0 + s * 30.0));
      em += neon(s + 0.61) * neonK * (1.0 - smoothstep(0.05, 0.15, abs(f.y - 3.55))) * step(0.5, f.x) * step(f.x, fs.x - 0.5) * 1.3;
    }
    // neon: a band across some facades, the roof line of many
    float bandY = fs.y * (0.2 + 0.55 * h1(vec2(s, 9.0)));
    em += neon(s) * step(0.5, h1(vec2(s, 7.0))) * neonK * (1.0 - smoothstep(0.1, 0.25, abs(f.y - bandY))) * 1.4;
    em += neon(s + 0.37) * step(0.3, h1(vec2(s, 5.0))) * neonK * (1.0 - smoothstep(0.08, 0.2, fs.y - f.y)) * 1.6;
  }
  if (isSign) {
    // a blade sign: a dark board, a neon frame, blocky glyphs stacked down it; some stutter
    float fr = min(min(f.x, fs.x - f.x), min(f.y, fs.y - f.y));
    vec3 nc = neon(s * 3.1);
    float stut = step(0.82, h1(vec2(s, 11.0))) * step(0.6, fract(sin(floor(uT * 9.0) * (s + 1.0) * 91.0) * 437.5));
    vec2 gp = (f - vec2(0.2, 0.25)) / vec2(fs.x - 0.4, fs.x - 0.4);       // glyph cells, square, down the board
    vec2 gc = floor(gp), gg = fract(gp);
    vec2 sub = floor(gg * 5.0);
    float on = step(0.5, h1(gc * 7.1 + sub * 1.7 + s * 31.0)) * step(0.06, gg.x) * step(gg.x, 0.94) * step(0.1, gg.y) * step(gg.y, 0.9);
    on *= step(0.0, gp.y) * step(gp.y, floor((fs.y - 0.5) / (fs.x - 0.4))) * step(0.0, gp.x) * step(gp.x, 1.0);
    col = mix(col, vec3(0.02, 0.015, 0.035), colr);
    em += nc * (on * 1.5 + (1.0 - smoothstep(0.04, 0.12, fr)) * 1.2) * neonK * (1.0 - stut * 0.85);
  }
  if (isClutter) {
    col *= 0.7;
    // a red beacon on the top of an antenna, blinking
    em += vec3(1.0, 0.12, 0.08) * step(fs.y - 0.35, f.y) * step(vS.x, 0.5) * step(0.3, sin(uT * 3.0 + s * 20.0)) * 2.0;
  }
  // the first look: every box drawn as its outline
  vec2 dE = min(f, fs - f);
  float e = min(dE.x, dE.y), lw = fwidth(e) * 1.3;
  float edge = 1.0 - smoothstep(0.0, lw, e);
  em += edge * vec3(0.3, 0.8, 1.0) * wire * 1.1;
  col += edge * vec3(0.1, 0.08, 0.16) * solid * (1.0 - neonK);
  vec3 c = col + em * (1.0 + 0.8 * uPulse);
  // haze down the canyon; the far end (where the boxes wrap round) melts into the horizon
  float d = length(vW - uCam);
  c = mix(c, uFog, (1.0 - exp(-d * 0.011)) * colr);
  c = mix(c, uHor, smoothstep(uLoop * 0.62, uLoop * 0.9, d));
  if (uMirror < 0.0) c *= 0.55;
  o = vec4(c * uExpo, 1.0);
}`;
  const VS_FULL = `#version 300 es
out vec2 vUV;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
  const FS_SKY = `#version 300 es
precision highp float;
in vec2 vUV; uniform vec2 uRes; uniform float uQ, uT, uHorY, uYaw, uExpo; uniform vec3 uHor;
out vec4 o;
${HASH}${STAGE}
void main() {
  float colr = stColor(uQ), y = vUV.y - uHorY;
  vec3 c = mix(uHor, vec3(0.07, 0.03, 0.13), smoothstep(0.0, 0.28, y));
  c = mix(c, vec3(0.01, 0.01, 0.03), smoothstep(0.28, 0.8, y)) * colr;
  // a hazy glow over the end of the street, stars through the smog at the finish
  c += vec3(0.55, 0.12, 0.42) * exp(-pow((vUV.x - 0.5) * 1.8, 2.0) - max(y, 0.0) * 6.0) * colr * 0.7;
  vec2 st = floor(vUV * uRes / 3.0);
  c += vec3(0.7, 0.7, 1.0) * step(0.9985, h1(st)) * smoothstep(0.3, 0.6, y) * stFin(uQ) * (0.6 + 0.4 * sin(uT * 2.0 + h1(st) * 50.0));
  // the city beyond: two rows of silhouettes on the horizon, a few lit windows
  float x = vUV.x * uRes.x / uRes.y + uYaw * 1.2;
  float sk = smoothstep(0.3, 0.45, uQ);
  for (int k = 0; k < 2; k++) {
    float fk = float(k), b = floor(x * (14.0 + fk * 10.0) + fk * 3.0);
    float axis = exp(-pow((vUV.x - 0.5) * 3.0, 2.0));
    float top = (0.05 + (0.14 + 0.3 * axis) * hs(b + fk * 17.0) * (0.5 + 0.5 * hs(b * 1.7 + 3.0))) * (1.0 - fk * 0.35);
    if (y < top) {
      vec3 sc = mix(uHor * 0.75 + vec3(0.03, 0.01, 0.05), uHor * 0.45 + vec3(0.02, 0.01, 0.04), fk);
      vec2 wg = floor(vec2(x * 220.0, y * 160.0));
      vec3 wl = mix(vec3(1.0, 0.6, 0.35), vec3(0.4, 0.8, 1.0), hs(wg.x)) * step(0.93, h1(wg + fk)) * stWin(uQ) * 0.6;
      float rim = (1.0 - smoothstep(0.0, 0.004, top - y)) * stNeon(uQ);
      c = mix(c, sc + wl + neon(hs(b * 3.3)) * rim * 0.8, sk);
    }
  }
  o = vec4(c * uExpo, 1.0);
}`;
  const VS_GROUND = `#version 300 es
layout(location=0) in vec2 aG;
uniform mat4 uVP; uniform float uCamZ;
out vec3 vW;
void main() { vW = vec3(aG.x, 0.0, uCamZ + aG.y); gl_Position = uVP * vec4(vW, 1.0); }`;
  const FS_GROUND = `#version 300 es
precision highp float;
in vec3 vW; uniform float uQ, uT, uLoop, uExpo, uPulse; uniform vec3 uCam, uFog, uHor;
out vec4 o;
${HASH}${STAGE}
void main() {
  vec2 p = vW.xz;
  float q = uQ, solid = stSolid(q), colr = stColor(q), wet = stWet(q), lamps = stWin(q);
  vec2 g = abs(fract(p / 4.0 - 0.5) - 0.5) / fwidth(p / 4.0);
  float grid = 1.0 - min(min(g.x, g.y), 1.0);
  float ax = abs(p.x);
  vec3 c = mix(vec3(0.2), mix(vec3(0.03, 0.028, 0.045), vec3(0.07, 0.06, 0.1), step(5.4, ax)), colr) * solid;
  c += vec3(0.55, 0.5, 0.7) * (1.0 - smoothstep(0.0, 0.1, abs(ax - 5.4))) * solid * 0.25;
  c += vec3(0.95, 0.78, 0.45) * step(ax, 0.1) * step(fract(p.y / 6.0), 0.5) * solid * 0.45;
  // pools of light from the shops along the sidewalks
  float pool = exp(-pow(ax - 6.3, 2.0) * 0.12) * (0.55 + 0.45 * sin(p.y * 0.37 + 1.7 * sin(p.y * 0.11)));
  c += mix(vec3(1.0, 0.3, 0.8), vec3(0.2, 0.8, 1.0), step(0.0, p.x)) * pool * lamps * 0.3 * (1.0 + 0.6 * uPulse);
  c += vec3(0.25, 0.75, 1.0) * grid * stWire(q) * 0.9;
  float d = length(vW - uCam);
  c = mix(c, uFog, (1.0 - exp(-d * 0.011)) * colr);
  c = mix(c, uHor, smoothstep(uLoop * 0.62, uLoop * 0.9, d));
  o = vec4(c * uExpo, mix(1.0, 0.3, wet));
}`;
  // rain and traffic: instanced lines, all their motion in the shader
  const VS_LINES = `#version 300 es
layout(location=0) in float aE;
uniform mat4 uVP; uniform vec3 uCam; uniform float uT, uKind, uLoop;
out float vA; out vec3 vC;
float hs(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float id = float(gl_InstanceID);
  vec3 r = vec3(hs(id * 1.13), hs(id * 2.31 + 0.7), hs(id * 3.77 + 1.3));
  vec3 p;
  if (uKind < 0.5) {
    float H = 24.0;
    p = vec3(uCam.x + (r.x - 0.5) * 30.0, mod(r.y * H - uT * (15.0 + r.z * 7.0), H), uCam.z - 1.0 - r.z * 42.0);
    p += vec3(-0.1, 0.85, 0.0) * aE;
    vA = 0.35 * (1.0 - r.z * 0.6); vC = vec3(0.7, 0.8, 1.0);
  } else {
    float dir = r.x < 0.5 ? 1.0 : -1.0, lane = (r.y - 0.5) * 30.0;
    float z = uCam.z - mod(r.z * uLoop + uT * (14.0 + r.x * 12.0) * dir, uLoop * 0.8);
    p = vec3(lane, 22.0 + hs(id * 5.1) * 40.0, z + aE * 4.0 * dir);
    vA = 1.0; vC = dir > 0.0 ? vec3(1.0, 0.25, 0.2) : vec3(0.9, 0.95, 1.0);
  }
  gl_Position = uVP * vec4(p, 1.0);
}`;
  const FS_LINES = `#version 300 es
precision highp float;
in float vA; in vec3 vC; uniform float uK, uExpo; out vec4 o;
void main() { o = vec4(vC * vA * uK * uExpo, 1.0); }`;
  // bloom: bright parts, blurred at a quarter size, added back; the grade and a vignette
  const FS_BRIGHT = `#version 300 es
precision highp float;
in vec2 vUV; uniform sampler2D uTex; out vec4 o;
void main() { vec3 c = texture(uTex, vUV).rgb; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(0.42, 0.9, l), 1.0); }`;
  const FS_BLUR = `#version 300 es
precision highp float;
in vec2 vUV; uniform sampler2D uTex; uniform vec2 uDir; out vec4 o;
void main() {
  vec3 c = texture(uTex, vUV).rgb * 0.227;
  c += (texture(uTex, vUV + uDir * 1.38).rgb + texture(uTex, vUV - uDir * 1.38).rgb) * 0.316;
  c += (texture(uTex, vUV + uDir * 3.23).rgb + texture(uTex, vUV - uDir * 3.23).rgb) * 0.07;
  o = vec4(c, 1.0);
}`;
  const FS_COMP = `#version 300 es
precision highp float;
in vec2 vUV; uniform sampler2D uTex, uBloom; uniform float uB, uQ, uAb; out vec4 o;
void main() {
  vec2 d = (vUV - 0.5) * uAb;
  vec3 c = vec3(texture(uTex, vUV + d).r, texture(uTex, vUV).g, texture(uTex, vUV - d).b);
  c += texture(uBloom, vUV).rgb * uB;
  c = c / (1.0 + c * 0.18);
  float v = smoothstep(1.25, 0.35, length(vUV - 0.5) * 1.6);
  o = vec4(c * mix(1.0, v, smoothstep(0.2, 0.5, uQ)), 1.0);
}`;

  function initGL() {
    gl = glc.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, depth: true, powerPreference: 'default' });
    if (!gl) throw new Error('no WebGL2 for the loading screen');
    // the shaders compile in parallel where the browser can (KHR_parallel_shader_compile): the letters keep moving
    parallel = gl.getExtension('KHR_parallel_shader_compile');
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = (vs, fs) => {
      const p = gl.createProgram(), a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p);
      return { p, u: {}, sh: [a, b] };
    };
    P = { box: prog(VS_BOX, FS_BOX), sky: prog(VS_FULL, FS_SKY), ground: prog(VS_GROUND, FS_GROUND), lines: prog(VS_LINES, FS_LINES),
      bright: prog(VS_FULL, FS_BRIGHT), blur: prog(VS_FULL, FS_BLUR), comp: prog(VS_FULL, FS_COMP) };
  }
  /** true once every program has compiled (then their uniforms are looked up, the buffers made) */
  function finishGL() {
    if (parallel && !Object.values(P).every((q) => gl.getProgramParameter(q.p, parallel.COMPLETION_STATUS_KHR))) return false;
    for (const q of Object.values(P)) {
      if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) throw new Error(q.sh.map((s) => gl.getShaderInfoLog(s)).join(' | ') + gl.getProgramInfoLog(q.p));
      for (let i = 0, n = gl.getProgramParameter(q.p, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(q.p, i); q.u[a.name] = gl.getUniformLocation(q.p, a.name); }
    }
    // the unit box (0..1), its normals; the city's instances
    const F = [[[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
      [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
      [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]]];
    const cube = [];
    for (const [n, c] of F) for (const i of [0, 1, 2, 0, 2, 3]) cube.push(...c[i], ...n);
    const inst = city();
    nInst = inst.length / 12;
    buf = { box: gl.createVertexArray(), ground: gl.createVertexArray(), lines: gl.createVertexArray(), empty: gl.createVertexArray() };
    gl.bindVertexArray(buf.box);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(cube), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib); gl.bufferData(gl.ARRAY_BUFFER, inst, gl.STATIC_DRAW);
    for (let k = 0; k < 3; k++) { gl.enableVertexAttribArray(2 + k); gl.vertexAttribPointer(2 + k, 4, gl.FLOAT, false, 48, k * 16); gl.vertexAttribDivisor(2 + k, 1); }
    gl.bindVertexArray(buf.ground);
    const gb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, gb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-400, -LOOP, 400, -LOOP, 400, 20, -400, -LOOP, 400, 20, -400, 20]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    gl.bindVertexArray(buf.lines);
    const lb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, lb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 1, gl.FLOAT, false, 4, 0);
    gl.bindVertexArray(null);
    resizeGL();
    return true;
  }
  function target2(w, h, depth) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let rb = null;
    if (depth) { rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, rb, w, h };
  }
  function resizeGL() {
    let rs = Math.min(dpr, 1.25);
    if (cssW * cssH * rs * rs > 2.0e6) rs = Math.sqrt(2.0e6 / (cssW * cssH));
    GW = Math.max(16, Math.round(cssW * rs)); GH = Math.max(16, Math.round(cssH * rs));
    glc.width = GW; glc.height = GH;
    if (fbo) for (const t of Object.values(fbo)) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); if (t.rb) gl.deleteRenderbuffer(t.rb); }
    const bw = Math.max(8, GW >> 2), bh = Math.max(8, GH >> 2);
    fbo = { scene: target2(GW, GH, true), a: target2(bw, bh, false), b: target2(bw, bh, false) };
  }
  const set = (pr, name, v) => {
    const l = pr.u[name];
    if (l === undefined || l === null) return;
    if (typeof v === 'number') gl.uniform1f(l, v);
    else if (v.length === 16) gl.uniformMatrix4fv(l, false, v);
    else if (v.length === 3) gl.uniform3fv(l, v);
    else gl.uniform2fv(l, v);
  };

  // ---- the camera: on down the street, the mouse shifts it (parallax) and turns it a little
  function camera(t) {
    const sx = ptr.sx, sy = ptr.sy;
    const eye = [sx * 3.2 + Math.sin(t * 0.21) * 0.5, 4.4 + sy * 1.4 + Math.sin(t * 1.4) * 0.05, camZ];
    const yaw = -sx * 0.08 + Math.sin(t * 0.13) * 0.03, pitch = 0.24 - sy * 0.1, roll = Math.sin(t * 0.17) * 0.02 - sx * 0.025;
    const fv = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    const up = [Math.sin(roll), Math.cos(roll), 0];
    const z = [-fv[0], -fv[1], -fv[2]];
    const x = norm(cross(up, z)), y = cross(z, x);
    const V = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
    const fov = FOV * (1 - pulse * 0.05) + (mode === 'complete' ? modeT * 0.35 : 0);
    const tf = 1 / Math.tan(fov / 2), asp = GW / GH, n = 0.3, fr = 700;
    const Pm = [tf / asp, 0, 0, 0, 0, tf, 0, 0, 0, 0, (fr + n) / (n - fr), -1, 0, 0, 2 * fr * n / (n - fr), 0];
    return { eye, VP: mul(Pm, V), yaw, horY: 0.5 - 0.5 * Math.tan(pitch) * tf };
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  }

  function drawCity(t) {
    const q = shown, cam = camera(t), mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const colr = ss(0.2, 0.36, q), wet = ss(0.68, 0.85, q), neonK = ss(0.52, 0.7, q), fin = ss(0.84, 1, q);
    const hor = mix3([0, 0, 0], [0.32, 0.07, 0.28], colr), fog = mix3([0, 0, 0], [0.13, 0.05, 0.19], colr);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.scene.fb);
    gl.viewport(0, 0, GW, GH);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    // sky
    gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
    gl.useProgram(P.sky.p); gl.bindVertexArray(buf.empty);
    for (const [k, v] of [['uRes', [GW, GH]], ['uQ', q], ['uT', t], ['uHorY', cam.horY], ['uYaw', cam.yaw], ['uExpo', expo], ['uHor', hor]]) set(P.sky, k, v);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    const boxes = (mirror) => {
      gl.useProgram(P.box.p); gl.bindVertexArray(buf.box);
      for (const [k, v] of [['uVP', cam.VP], ['uCamZ', camZ], ['uLoop', LOOP], ['uMirror', mirror], ['uQ', q], ['uT', t], ['uPulse', pulse],
        ['uExpo', expo], ['uCam', cam.eye], ['uFog', fog], ['uHor', hor]]) set(P.box, k, v);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, nInst);
    };
    // the wet street: the city mirrored under it, the street drawn see-through over it
    if (wet > 0.001) boxes(-1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(P.ground.p); gl.bindVertexArray(buf.ground);
    for (const [k, v] of [['uVP', cam.VP], ['uCamZ', camZ], ['uQ', q], ['uT', t], ['uLoop', LOOP], ['uExpo', expo], ['uPulse', pulse],
      ['uCam', cam.eye], ['uFog', fog], ['uHor', hor]]) set(P.ground, k, v);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disable(gl.BLEND);
    boxes(1);
    // rain, then the traffic up in the sky lanes
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
    gl.useProgram(P.lines.p); gl.bindVertexArray(buf.lines);
    for (const [k, v] of [['uVP', cam.VP], ['uCam', cam.eye], ['uT', t], ['uLoop', LOOP], ['uExpo', expo]]) set(P.lines, k, v);
    const rain = ss(0.7, 0.82, q);
    if (rain > 0.001) { set(P.lines, 'uKind', 0); set(P.lines, 'uK', rain); gl.drawArraysInstanced(gl.LINES, 0, 2, 1600); }
    if (fin > 0.001) { set(P.lines, 'uKind', 1); set(P.lines, 'uK', fin); gl.drawArraysInstanced(gl.LINES, 0, 2, 40); }
    gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
    // bloom, grade, out
    const bloom = Math.min(1.6, neonK * 0.9 + fin * 0.5 + pulse * 0.6 + (mode === 'complete' ? 0.8 : 0));
    gl.bindVertexArray(buf.empty);
    if (bloom > 0.001) {
      gl.viewport(0, 0, fbo.a.w, fbo.a.h);
      const pass = (pr, from, to, dir) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb); gl.useProgram(pr.p);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from.tex); gl.uniform1i(pr.u.uTex, 0);
        if (dir) set(pr, 'uDir', dir);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      pass(P.bright, fbo.scene, fbo.a);
      for (let i = 0; i < 2; i++) { pass(P.blur, fbo.a, fbo.b, [(1 + i) / fbo.a.w, 0]); pass(P.blur, fbo.b, fbo.a, [0, (1 + i) / fbo.a.h]); }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, GW, GH);
    gl.useProgram(P.comp.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fbo.scene.tex); gl.uniform1i(P.comp.u.uTex, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, fbo.a.tex); gl.uniform1i(P.comp.u.uBloom, 1);
    set(P.comp, 'uB', bloom > 0.001 ? bloom : 0); set(P.comp, 'uQ', q); set(P.comp, 'uAb', 0.004 * fin + 0.006 * pulse);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  // ---------------------------------------------------------------------------------------------------------
  // The letters: drawn once per text with their neon glow, then only placed every frame
  // ---------------------------------------------------------------------------------------------------------
  function neonText(key, str, font, fill, glow, blur, spacing = 0) {
    const k = key + '|' + str + '|' + font + fill + glow;
    let c = cache.get(k);
    if (c) return c;
    const m = mk(8, 8).getContext('2d');
    m.font = font;
    if (spacing && 'letterSpacing' in m) m.letterSpacing = spacing + 'px';
    const w = Math.ceil(m.measureText(str).width), px = parseFloat(/(\d+(\.\d+)?)px/.exec(font)[1]), pad = Math.ceil(blur * 2 + 4);
    c = mk((w + pad * 2) * HS, (px * 1.35 + pad * 2) * HS);
    const x = c.getContext('2d');
    x.scale(HS, HS);
    x.font = font;
    if (spacing && 'letterSpacing' in x) x.letterSpacing = spacing + 'px';
    x.textBaseline = 'top';
    if (glow) { x.shadowColor = glow; x.shadowBlur = blur * HS; x.fillStyle = glow; x.fillText(str, pad, pad); x.fillText(str, pad, pad); }
    x.shadowBlur = 0; x.fillStyle = fill; x.fillText(str, pad, pad);
    c.cw = w; c.ch = px * 1.35; c.pad = pad;
    if (cache.size > 300) cache.clear();
    cache.set(k, c);
    return c;
  }
  const put = (c, x, y, a = 1) => { hx.globalAlpha = a; hx.drawImage(c, x - c.pad, y - c.pad, c.width / HS, c.height / HS); };

  function drawHud(t) {
    hx.setTransform(HS, 0, 0, HS, 0, 0);
    hx.clearRect(0, 0, cssW, cssH);
    if (mode === 'dark' || mode === 'reveal') return drawReveal(t);
    const m = Math.max(18, Math.round(cssW * 0.03)), q = shown;
    const jx = glitch > 0 ? Math.round((Math.random() - 0.5) * 10) : 0;
    // the name: heavy, magenta neon with a cyan echo when it glitches; a letter of it may stutter
    const ts = Math.round(clamp(cssH * 0.13, 34, 130));
    const title = neonText('t', 'AZAHAR', `900 ${ts}px ${HEAVY}`, '#ffe6fb', '#ff2bd6', ts * 0.22, ts * 0.04);
    const stut = Math.sin(t * 7.3) * Math.sin(t * 1.9 + 1) > 0.7 ? 0.55 : 1;
    if (glitch > 0) { hx.globalCompositeOperation = 'lighter'; put(neonText('tc', 'AZAHAR', `900 ${ts}px ${HEAVY}`, '#22e8ff', null, 0, ts * 0.04), m + jx + 4, m, 0.6); hx.globalCompositeOperation = 'source-over'; }
    put(title, m - jx, m, stut);
    const sub = neonText('s', 'アザハル・夜市', `bold ${Math.round(ts * 0.26)}px ${JPB}`, '#c8fbff', '#22e8ff', 8, ts * 0.06);
    put(sub, m + 4, m + ts * 1.12);
    const sub2 = neonText('s2', 'MERCADO NOCTURNO', `600 ${Math.round(ts * 0.13)}px ${UI}`, '#ff9ae6', null, 0, ts * 0.06);
    put(sub2, m + 5, m + ts * 1.5, 0.85);
    // the stage of the drawing, top right: its name and seven marks
    const si = STAGES.reduce((k, s, i) => (q >= s[0] ? i : k), 0), st = STAGES[si], sp = Math.round(clamp(cssH * 0.034, 12, 26));
    const sj = neonText('sj', '画質 ' + st[1], `bold ${sp}px ${JPB}`, '#ffffff', '#22e8ff', 8);
    const se = neonText('se', st[2].toUpperCase(), `600 ${Math.round(sp * 0.7)}px ${UI}`, '#ff9ae6', null, 0, sp * 0.12);
    put(sj, cssW - m - sj.cw, m);
    put(se, cssW - m - se.cw, m + sp * 1.45, 0.9);
    for (let i = 0; i < STAGES.length; i++) {
      const w = Math.round(sp * 0.9), x = cssW - m - (STAGES.length - i) * (w + 4) + 4, on = i <= si;
      hx.globalAlpha = 1;
      hx.fillStyle = on ? (i === si ? '#22e8ff' : '#ff2bd6') : 'rgba(255,255,255,0.18)';
      hx.fillRect(x, m + sp * 2.55, w, 3);
    }
    // the percentage, huge, bottom left; the step beside it in Japanese and its translation
    const pct = mode === 'load' ? Math.min(99, Math.floor(q * 100 + 1e-6)) : Math.round(q * 100);
    const ps = Math.round(clamp(cssH * 0.25, 64, 260));
    // a soft shade behind the letters at the bottom left, so they read over the brightest street
    const shd = hx.createRadialGradient(m + ps, cssH, 0, m + ps, cssH, Math.max(cssW * 0.42, ps * 3));
    shd.addColorStop(0, 'rgba(0,0,0,0.62)'); shd.addColorStop(1, 'rgba(0,0,0,0)');
    hx.globalAlpha = 1; hx.fillStyle = shd; hx.fillRect(0, cssH * 0.3, cssW * 0.75, cssH * 0.7);
    const pc = neonText('p', String(pct), `900 ${ps}px ${HEAVY}`, '#ffffff', mode === 'load' ? '#ff2bd6' : '#3dff9a', ps * 0.12);
    const py = cssH - m - ps * 1.16 - 10;
    put(pc, m - jx * 0.5, py);
    const pp = neonText('pp', '%', `900 ${Math.round(ps * 0.34)}px ${HEAVY}`, '#22e8ff', '#22e8ff', 10);
    put(pp, m + pc.cw + 6, py + ps * 0.16);
    const lbl = mode === 'load' ? (steps[step] || [String(step), '']) : steps.done || ['完了', '¡listo!'];
    const ls = Math.round(clamp(cssH * 0.05, 16, 44)), lx = m + pc.cw + pp.cw + 26, fresh = clamp((t - stepT) / 0.3, 0, 1);
    const lj = neonText('lj', lbl[0], `bold ${ls}px ${JPB}`, '#e8feff', '#22e8ff', 10);
    put(lj, lx + (1 - fresh) * 24, py + ps * 0.5, fresh);
    const le = neonText('le', lbl[1], `600 ${Math.round(ls * 0.55)}px ${UI}`, '#ff9ae6', null, 0, ls * 0.06);
    put(le, lx + (1 - fresh) * 40, py + ps * 0.5 + ls * 1.3, fresh * 0.9);
    // the line of the load along the bottom: a neon thread, its bright head throwing sparks
    const by = cssH - 12, bw = cssW - m * 2, fill = bw * q;
    hx.globalAlpha = 1;
    hx.fillStyle = 'rgba(255,255,255,0.12)'; hx.fillRect(m, by, bw, 2);
    const gr = hx.createLinearGradient(m, 0, m + bw, 0);
    gr.addColorStop(0, '#ff2bd6'); gr.addColorStop(0.55, '#a05bff'); gr.addColorStop(1, '#22e8ff');
    hx.fillStyle = gr; hx.fillRect(m, by - 1, fill, 4);
    hx.globalCompositeOperation = 'lighter';
    hx.globalAlpha = 0.35; hx.fillRect(m, by - 4, fill, 10);
    hx.globalAlpha = 0.9; hx.fillStyle = '#ffffff'; hx.fillRect(m + fill - 3, by - 3, 4, 8);
    const hg = hx.createRadialGradient(m + fill, by + 1, 0, m + fill, by + 1, 22);
    hg.addColorStop(0, 'rgba(255,220,255,0.9)'); hg.addColorStop(1, 'rgba(255,60,200,0)');
    hx.globalAlpha = 0.8 + 0.2 * Math.sin(t * 30); hx.fillStyle = hg; hx.fillRect(m + fill - 22, by - 21, 44, 44);
    if (mode === 'load' && q > 0.003 && Math.random() < 0.7) sparks.push({ x: m + fill, y: by, vx: (Math.random() - 0.3) * 160, vy: -Math.random() * 150 - 30, l: 0, max: 0.3 + Math.random() * 0.5 });
    for (const s of sparks) { hx.globalAlpha = 1 - s.l / s.max; hx.fillStyle = s.l < 0.12 ? '#ffffff' : '#ffb0f0'; hx.fillRect(s.x, s.y, 2, 2); }
    hx.globalCompositeOperation = 'source-over'; hx.globalAlpha = 1;
    // the end: a white flash, then the blackout
    if (mode === 'complete') { const k = clamp(1 - modeT / 0.3, 0, 1); if (k > 0) { hx.fillStyle = `rgba(255,240,255,${0.45 * k})`; hx.fillRect(0, 0, cssW, cssH); } }
    if (mode === 'blackout') {
      const seq = [0.15, 0.9, 0.3, 1, 0.6, 1, 0.85, 1];
      const a = modeT > 0.55 ? 1 : seq[Math.min(seq.length - 1, (modeT / 0.07) | 0)];
      hx.fillStyle = `rgba(0,0,0,${a})`; hx.fillRect(0, 0, cssW, cssH);
    }
  }

  function drawReveal() {
    if (mode === 'dark') { hx.fillStyle = '#000'; hx.fillRect(0, 0, cssW, cssH); return; }
    const k = modeT;
    if (k < 0.18) {
      // a thin line of light across the middle, growing from the centre
      hx.fillStyle = '#000'; hx.fillRect(0, 0, cssW, cssH);
      const w = cssW * (k / 0.18), y = Math.round(cssH / 2);
      hx.fillStyle = 'rgba(34,232,255,0.5)'; hx.fillRect((cssW - w) / 2, y - 2, w, 5);
      hx.fillStyle = '#ffffff'; hx.fillRect((cssW - w) / 2, y, w, 1.5);
      return;
    }
    // the shutters open from the middle, neon on their edges, the street behind
    const u = clamp((k - 0.18) / (reveal - 0.18), 0, 1), e = 1 - Math.pow(1 - u, 3), half = (cssH / 2) * (1 - e);
    hx.fillStyle = '#000';
    hx.fillRect(0, 0, cssW, half); hx.fillRect(0, cssH - half, cssW, half);
    for (const [y, col] of [[half, '34,232,255'], [cssH - half - 2, '255,43,214']]) {
      hx.fillStyle = `rgba(${col},${0.35 * (1 - u)})`; hx.fillRect(0, y - 5, cssW, 12);
      hx.fillStyle = `rgba(${col},${1 - u * 0.6})`; hx.fillRect(0, y, cssW, 2);
    }
  }

  function frame() {
    if (mode === 'gone') return;
    const t = clock(), dt = Math.min(0.05, Math.max(0.001, t - last));
    if (dts.length > 120) dts.shift();
    dts.push(t - last);
    last = t;
    try {
      if (mode !== 'load') modeT += dt;
      if (mode === 'complete' && modeT > 0.7) { mode = 'blackout'; modeT = 0; }
      if (mode === 'blackout' && modeT > 0.62) { mode = 'dark'; modeT = 0; }
      if (mode === 'dark' && !sentDark) { sentDark = true; self.postMessage({ type: 'dark' }); }
      if (mode === 'reveal' && modeT > reveal) { mode = 'gone'; self.postMessage({ type: 'revealed' }); return; }
      // the progress, eased (and creeping a little while a long step runs); the step's name stays a moment
      if (nextStep && nextStep !== step && t - stepT > 1.2) { step = nextStep; stepT = t; }
      const creep = mode === 'load' && target < 1 ? Math.min(0.012, (t - stepT) * 0.0025) : 0;
      shown += (Math.min(1, mode === 'load' ? target + creep : 1) - shown) * (1 - Math.exp(-dt * (mode === 'load' ? 3 : 10)));
      ptr.sx += ((ptr.in ? ptr.x : Math.sin(t * 0.23) * 0.35) - ptr.sx) * (1 - Math.exp(-dt * 3));
      ptr.sy += ((ptr.in ? ptr.y : Math.sin(t * 0.17) * 0.2) - ptr.sy) * (1 - Math.exp(-dt * 3));
      speed += ((mode === 'complete' ? 60 : 4) - speed) * (1 - Math.exp(-dt * 3));
      camZ -= speed * dt;
      pulse *= Math.exp(-dt * 3);
      if ((glitchT -= dt) <= 0) { glitch = 0.08 + Math.random() * 0.1; glitchT = 2 + Math.random() * 4; }
      glitch = Math.max(0, glitch - dt);
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.l += dt; s.vy += 420 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.l > s.max) sparks.splice(i, 1);
      }
      if (mode === 'blackout') { const seq = [0.85, 0.1, 0.7, 0, 0.4, 0, 0.15, 0]; expo = modeT > 0.55 ? 0 : seq[Math.min(seq.length - 1, (modeT / 0.07) | 0)]; }
      // the letters come first; the city's GL (context, shaders) comes up on the next frame and fades in
      if (glState === 2 && finishGL()) { glState = 3; glT0 = clock(); }
      if (glState === 1) { initGL(); glState = 2; }
      else if (glState === 0 && started) glState = 1;
      if (glState === 3) {
        if (mode === 'load') expo = Math.min(1, (t - glT0) / 0.5);
        if (mode === 'load' || mode === 'complete' || mode === 'blackout') drawCity(t);
        else if (!sentReveal || mode === 'dark') { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      }
      drawHud(t);
      if (debug && t - dbgT > 0.1) {
        dbgT = t;
        const slow = dts.filter((d) => d > 0.025).length, mean = dts.reduce((a, b) => a + b, 0) / dts.length;
        self.postMessage({ type: 'dbg', shown, target, step: nextStep || step, mode, fps: Math.round(1 / mean), slow, max: Math.round(Math.max(...dts) * 1000), last: Math.round(dts[dts.length - 1] * 1000) });
      }
      if (!started) { started = true; self.postMessage({ type: 'ready' }); }
    } catch (e) {
      // before its first frame the page draws it instead; after, the screen goes (never a frozen screen)
      self.postMessage({ type: 'error', msg: String(e && e.stack || e), early: !started });
      mode = 'gone';
      return;
    }
    raf(frame);
  }

  function resize(m) {
    cssW = m.w; cssH = m.h; dpr = m.dpr || 1;
    HS = Math.min(dpr, 2);
    hc.width = Math.round(cssW * HS); hc.height = Math.round(cssH * HS);
    cache.clear();
    if (glState === 3) resizeGL();
  }

  function onPtr(m) {
    const [x, y] = m.pts[m.pts.length - 1];
    if (m.kind === 'leave') { ptr.in = false; return; }
    ptr.x = clamp(x / cssW * 2 - 1, -1, 1); ptr.y = clamp(y / cssH * 2 - 1, -1, 1); ptr.in = true;
    if (m.kind === 'down' && mode === 'load') { pulse = 1; glitch = 0.12; }
  }

  self.onmessage = (e) => {
    const m = e.data;
    try {
      if (m.type === 'init') {
        glc = m.city; hc = m.hud; hx = hc.getContext('2d'); steps = m.steps || {}; debug = !!m.debug; reveal = m.reveal || reveal;
        resize(m); last = clock(); stepT = last; raf(frame);
      } else if (m.type === 'resize' && hx) resize(m);
      else if (m.type === 'progress') { target = Math.max(target, m.p); if (m.step) nextStep = m.step; }
      else if (m.type === 'ptr') onPtr(m);
      else if (m.type === 'stop') mode = 'gone';
      else if (m.type === 'finish' && mode === 'load') { target = 1; mode = 'complete'; modeT = 0; pulse = 1; }
      else if (m.type === 'reveal' && mode === 'dark' && !sentReveal) { sentReveal = true; mode = 'reveal'; modeT = 0; }
    } catch (err) {
      self.postMessage({ type: 'error', msg: String(err && err.stack || err), early: !started });
      mode = 'gone';
    }
  };
}
