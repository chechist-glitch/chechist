// AZAHAR ui - the LOADING SCREEN: a night skyline in pixel art under the rain, kanji and glyphs drifting about, the
// progress as a NEON TUBE that fills (sparks at its tip, flicker, glitches) with the step in Japanese and its short
// translation, and things to do with the mouse while the street builds:
//   the rain parts round the cursor and splashes on it, the glyphs scatter when it passes and burst away on a click
//   (they bounce off the edges and the street), a neon trail follows it, and a little game: neon bubbles with a kanji
//   fall from the top, a click bursts them (a counter, chains of quick bursts).
// At the end: the tube flashes full, a BLACKOUT (the neon stutters and dies), then the street's lights come on behind
// a pair of neon shutters that open from the middle; the screen is gone after that.
//
// It draws on a low resolution canvas scaled up (the pixels of the game), in a WORKER on an OffscreenCanvas when the
// browser can (it keeps moving while the load blocks the page, and costs the load nothing); without one, on the page
// between the steps of the load. Mouse and keys go to the screen only while it is up (the game under it hears none).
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
 *        debug: window.__loader = { bubbles: [[x, y, r] css px], score, shown, mode } (scripted captures)
 */
export function createLoader(o = {}) {
  const doc = document, parent = o.parent || doc.body;
  const el = doc.createElement('div');
  el.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:1000;cursor:none;touch-action:none;user-select:none;-webkit-user-select:none;';
  parent.appendChild(el);
  let canvas = null, worker = null, fake = null, url = null, end = null, dark = false, gone = false, ptrX = -1, ptrY = -1;
  let lastYield = performance.now(), best = 0, readyFn, doneFn;
  const ready = new Promise((r) => { readyFn = r; });
  const done = new Promise((r) => { doneFn = r; });
  setTimeout(() => readyFn(), 600);

  const newCanvas = () => {
    if (canvas) canvas.remove();
    canvas = doc.createElement('canvas');
    canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;image-rendering:crisp-edges;image-rendering:pixelated;';
    el.appendChild(canvas);
    return canvas;
  };
  const size = () => { const w = window.innerWidth || 1280, h = window.innerHeight || 536; return { w, h, s: Math.max(2, Math.round(h / 310)) }; };
  const post = (m, transfer) => {
    if (worker) worker.postMessage(m, transfer || []);
    else if (fake && fake.onmessage) fake.onmessage({ data: m });
  };
  const hear = (m) => {
    if (m.type === 'ready') readyFn();
    else if (m.type === 'dbg') window.__loader = m;
    else if (m.type === 'error') { console.error('[loader] ' + m.msg); if (m.early && worker) onPage(); else remove(); }
    else if (m.type === 'dark') {
      goDark();
      if (end && end.lights) lightsOn(end.lights);
      post({ type: 'reveal' });
    } else if (m.type === 'revealed') remove();
  };
  // the screen on the page (no worker, or the worker failed before its first frame)
  const onPage = () => {
    if (worker) { worker.terminate(); worker = null; }
    const c = newCanvas();
    fake = { onmessage: null, postMessage: (m) => hear(m), requestAnimationFrame: (f) => window.requestAnimationFrame(f) };
    loaderProgram(fake);
    post({ type: 'init', canvas: c, ...size(), steps: o.steps || STEPS, debug: !!o.debug, reveal: REVEAL_S });
  };
  const useWorker = o.worker !== false && typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.transferControlToOffscreen === 'function';
  if (useWorker) {
    try {
      url = URL.createObjectURL(new Blob(['(' + loaderProgram.toString() + ')(self);'], { type: 'text/javascript' }));
      worker = new Worker(url);
      worker.onmessage = (e) => hear(e.data);
      worker.onerror = (e) => { console.error('[loader] worker: ' + (e.message || e)); e.preventDefault(); if (!fake) onPage(); };
      const off = newCanvas().transferControlToOffscreen();
      post({ type: 'init', canvas: off, ...size(), steps: o.steps || STEPS, debug: !!o.debug, reveal: REVEAL_S }, [off]);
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
    if (e.type === 'pointermove') {
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      ptrX = e.clientX; ptrY = e.clientY;
      post({ type: 'ptr', kind: 'move', pts: (list.length ? list : [e]).map(pt) });
    } else if (e.type === 'pointerdown') { ptrX = e.clientX; ptrY = e.clientY; post({ type: 'ptr', kind: 'down', pts: [pt(e)] }); }
    else if (e.type === 'pointerup') post({ type: 'ptr', kind: 'up', pts: [pt(e)] });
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
    if (fake) fake.onmessage = null;
    worker = null;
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
 * The screen itself: draws on the canvas it is given (an OffscreenCanvas in a worker, or a canvas on the page) and
 * talks through self.onmessage / self.postMessage. SELF-CONTAINED: its source runs in a worker as it is, so it uses
 * nothing from outside this function.
 */
function loaderProgram(self) {
  const JP = '"MS Gothic","Yu Gothic","Meiryo","Hiragino Kaku Gothic ProN","Noto Sans CJK JP","Noto Sans JP",monospace';
  const MONO = '"MS Gothic","Consolas","Lucida Console","DejaVu Sans Mono","Courier New",monospace';
  const TITLE = '"Arial Black","Impact","Helvetica Neue",Arial,sans-serif';
  const NEON = ['#ff2bd6', '#22e8ff', '#ffb020', '#7dff8a', '#a46bff', '#ff4f6d'];
  const WIN = ['#ffb347', '#ffd27a', '#4ef2ff', '#ff5fb0', '#9ec8ff', '#c0ff9a'];
  const GLYPHS = '雨夜光電街市酒麺夢鬼龍華花橙ネオンアザハル壱弐参零¥※◇△▽⌘⌬⍟⟁⧗⨳∴∵≡門灯道雷竜魂猫'.split('');
  const BUBBLE_KANJI = '酒麺茶福夢愛龍猫星光'.split('');
  const UMBRELLA = 16;          // radius of the dome over the cursor that the rain slides off (px at 268 px high)
  const raf = self.requestAnimationFrame ? (f) => self.requestAnimationFrame(f) : (f) => setTimeout(() => f(performance.now()), 16);
  const mk = (w, h) => {
    w = Math.max(1, Math.ceil(w)); h = Math.max(1, Math.ceil(h));
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const fs = (k) => Math.max(10, Math.round(k * H / 268));     // a font size for this height (12 at 268 px)
  const rgba = (h, a) => { const c = hex(h); return `rgba(${c[0]},${c[1]},${c[2]},${a})`; };
  const clock = () => performance.now() / 1000;

  let cv = null, g = null, W = 320, H = 134, S = 2, cssW = 1, cssH = 1, GY = 115, steps = {};
  let bg = null, layers = [], scan = null, gas = null, gasGlow = null, started = false, last = 0;
  let target = 0, shown = 0, step = 'boot', stepT = -9, nextStep = null;
  let mode = 'load', modeT = 0, sentDark = false, sentReveal = false, debug = false, dbgT = 0, reveal = 1.1;
  let score = 0, combo = 0, lastPop = -9, bump = 0, nextBubble = 0.5, popped = 0, glitchT = 3, glitchOn = 0;
  const ptr = { x: -99, y: -99, vx: 0, vy: 0, in: false, t: 0, down: false };
  const trail = [], drops = [], glyphs = [], bubbles = [], parts = [], rings = [], ripples = [], floats = [];
  const blinks = [], twinkles = [], signs = [];
  const cache = new Map();

  // ---- pixel text: every character drawn once with a system font, its alpha cut to on / off (crisp pixels) and a
  //      blurred copy for the glow; strings are drawn character by character (so they can glitch)
  // MS Gothic (and its kin) has pixel-true strokes up to ~16 px when drawn regular and cut at half alpha; bold only big
  const fontOf = (px, face) => (face === 'title' ? `900 ${px}px ${TITLE}` : `${px >= 18 ? 'bold ' : ''}${px}px ${face === 'jp' ? JP : MONO}`);
  let meas = null;
  function blurred(src, r) {
    const c = mk(src.width, src.height), x = c.getContext('2d');
    if ('filter' in x) { x.filter = `blur(${r}px)`; x.drawImage(src, 0, 0); x.drawImage(src, 0, 0); x.filter = 'none'; }
    else { x.globalAlpha = 0.16; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) x.drawImage(src, dx, dy); }
    return c;
  }
  function chr(ch, px, face, col) {
    const key = ch + '\u0001' + px + face + col;
    let s = cache.get(key);
    if (s) return s;
    if (!meas) meas = mk(8, 8).getContext('2d');
    const font = fontOf(px, face);
    meas.font = font;
    const w = Math.max(1, Math.ceil(meas.measureText(ch).width)), h = Math.ceil(px * 1.3), pad = 4;
    const c = mk(w + pad * 2, h + pad * 2), x = c.getContext('2d');
    x.font = font; x.textBaseline = 'top'; x.fillStyle = '#fff';
    x.fillText(ch, pad, pad + Math.round(px * 0.1));
    const id = x.getImageData(0, 0, c.width, c.height), d = id.data, [r, gg, b] = hex(col);
    const cut = face === 'title' ? 92 : 128;
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] > cut ? 255 : 0; d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = a; }
    x.putImageData(id, 0, 0);
    s = { c, gl: blurred(c, 2), w, h, pad };
    if (cache.size > 900) cache.clear();
    cache.set(key, s);
    return s;
  }
  function measure(str, px, face) { let w = 0; for (const ch of str) w += chr(ch, px, face, '#ffffff').w; return w; }
  /** draws a string at x, y (top left); o: { glow, alpha, jitter, scramble (0..1 of the chars still scrambled), dim } */
  function text(str, x, y, px, face, col, o = {}) {
    const glow = o.glow === undefined ? 0.6 : o.glow, alpha = o.alpha === undefined ? 1 : o.alpha;
    let cx = Math.round(x);
    const chars = [...str];
    chars.forEach((ch, i) => {
      if (o.scramble && ch !== ' ' && i / chars.length >= 1 - o.scramble) ch = pick(face === 'jp' ? GLYPHS : '01#%$&@<>/\\=+*'.split(''));
      const s = chr(ch, px, face, col);
      const jx = o.jitter && Math.random() < o.jitter ? (Math.random() < 0.5 ? -1 : 1) : 0;
      if (glow > 0) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = glow * alpha; g.drawImage(s.gl, cx - s.pad + jx, Math.round(y) - s.pad); }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = alpha;
      g.drawImage(s.c, cx - s.pad + jx, Math.round(y) - s.pad);
      cx += s.w;
    });
    g.globalAlpha = 1;
    return cx - x;
  }
  // a pixel ring (bubbles): every pixel of the circle, a faint fill, a highlight, and its glow
  function ring(r, col) {
    const key = 'ring' + r + col;
    let s = cache.get(key);
    if (s) return s;
    const n = r * 2 + 9, c = mk(n, n), x = c.getContext('2d'), o = n / 2;
    x.fillStyle = rgba(col, 0.13);
    x.beginPath(); x.arc(o, o, r, 0, Math.PI * 2); x.fill();
    x.fillStyle = col;
    for (let a = 0; a < Math.PI * 2; a += 0.5 / r) x.fillRect(Math.round(o + Math.cos(a) * r - 0.5), Math.round(o + Math.sin(a) * r - 0.5), 1, 1);
    x.fillStyle = '#ffffff';
    x.fillRect(Math.round(o - r * 0.5), Math.round(o - r * 0.62), 2, 1); x.fillRect(Math.round(o - r * 0.66), Math.round(o - r * 0.45), 1, 1);
    s = { c, gl: blurred(c, 2), n };
    cache.set(key, s);
    return s;
  }

  // ---- the backdrop: sky, smog glow, three rows of towers (lit windows, antennas, vertical signs), the wet street
  function build() {
    GY = Math.round(H * 0.87);
    bg = mk(W, H);
    const x = bg.getContext('2d');
    const sky = x.createLinearGradient(0, 0, 0, GY);
    sky.addColorStop(0, '#030208'); sky.addColorStop(0.5, '#0b0720'); sky.addColorStop(0.85, '#2a0d36'); sky.addColorStop(1, '#3a1240');
    x.fillStyle = sky; x.fillRect(0, 0, W, GY);
    const glow = x.createRadialGradient(W * 0.5, GY, 2, W * 0.5, GY, W * 0.55);
    glow.addColorStop(0, 'rgba(255,70,170,0.35)'); glow.addColorStop(0.5, 'rgba(120,40,160,0.12)'); glow.addColorStop(1, 'rgba(40,10,80,0)');
    x.fillStyle = glow; x.fillRect(0, 0, W, GY);
    for (let i = 0; i < W * H / 900; i++) { x.fillStyle = `rgba(200,190,255,${rnd(0.05, 0.25)})`; x.fillRect((Math.random() * W) | 0, (Math.random() * GY * 0.45) | 0, 1, 1); }
    // the street: wet asphalt, a kerb line, the glow of the city smeared in it
    const st = x.createLinearGradient(0, GY, 0, H);
    st.addColorStop(0, '#1a0c22'); st.addColorStop(0.25, '#0a0712'); st.addColorStop(1, '#040308');
    x.fillStyle = st; x.fillRect(0, GY, W, H - GY);
    x.fillStyle = 'rgba(255,90,200,0.35)'; x.fillRect(0, GY, W, 1);
    blinks.length = 0; twinkles.length = 0; signs.length = 0;
    layers = [0, 1, 2].map((k) => skyline(k));
    // reflections: the rows of towers flipped into the puddles, faint
    x.save(); x.globalAlpha = 0.16; x.translate(0, GY * 2 + 1); x.scale(1, -1);
    for (const L of layers) x.drawImage(L.c, -L.m, 0);
    x.restore();
    for (let i = 0; i < W / 6; i++) {
      x.fillStyle = rgba(pick(WIN), rnd(0.05, 0.18));
      x.fillRect((Math.random() * W) | 0, GY + 2 + ((Math.random() * (H - GY - 3)) | 0), (rnd(2, 10)) | 0, 1);
    }
    // scanlines and the vignette, one overlay
    scan = mk(W, H);
    const s = scan.getContext('2d');
    s.fillStyle = 'rgba(0,0,0,0.13)';
    for (let y = 0; y < H; y += 2) s.fillRect(0, y, W, 1);
    const vg = s.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    s.fillStyle = vg; s.fillRect(0, 0, W, H);
    // the gas of the tube
    const bw = barW();
    gas = mk(bw, 7);
    const gx = gas.getContext('2d'), gr = gx.createLinearGradient(0, 0, bw, 0);
    gr.addColorStop(0, '#ff2bd6'); gr.addColorStop(0.5, '#a05bff'); gr.addColorStop(1, '#22e8ff');
    gx.fillStyle = gr; gx.fillRect(0, 0, bw, 7);
    gx.fillStyle = 'rgba(255,255,255,0.35)'; gx.fillRect(0, 2, bw, 3);
    gx.fillStyle = 'rgba(255,255,255,0.85)'; gx.fillRect(0, 3, bw, 1);
    gx.fillStyle = 'rgba(0,0,0,0.25)'; gx.fillRect(0, 0, bw, 1); gx.fillRect(0, 6, bw, 1);
    const pad = mk(bw + 12, 19), px = pad.getContext('2d');
    px.drawImage(gas, 6, 6);
    gasGlow = blurred(pad, 3);
  }
  function skyline(k) {
    const m = 8 + k * 10, c = mk(W + m * 2, GY + 1), x = c.getContext('2d');
    const col = ['#150f2c', '#0d0a1e', '#070511'][k], win = [0.16, 0.2, 0.24][k];
    const unit = H / 134;
    let px = 0;
    while (px < c.width) {
      const w = Math.round(rnd([5, 8, 12][k], [12, 20, 30][k]) * unit);
      const edge = Math.abs((px - m) / W - 0.5) * 2;
      const h = Math.round(GY * rnd([0.35, 0.22, 0.12][k], [0.6, 0.5, 0.42][k]) * (k === 2 ? 0.75 + edge * 0.9 : 1));
      const top = GY - h;
      x.fillStyle = col; x.fillRect(px, top, w, h + 1);
      if (k > 0 && Math.random() < 0.5) { x.fillRect(px + 2, top - 3, w - 4, 3); }
      // lit windows: dots on a grid, rows of a colour
      const sx = k === 2 ? 3 : 2, sy = k === 2 ? 4 : 3;
      for (let yy = top + 3; yy < GY - 2; yy += sy) {
        const rowCol = pick(WIN), on = Math.random() < 0.85 ? win : win * 3;
        for (let xx = px + 1; xx < px + w - 1; xx += sx) {
          if (Math.random() > on) continue;
          x.fillStyle = rgba(Math.random() < 0.7 ? rowCol : pick(WIN), [0.35, 0.55, 0.8][k] * rnd(0.5, 1));
          x.fillRect(xx, yy, k === 2 ? 2 : 1, 1);
          if (Math.random() < 0.02) twinkles.push({ k, x: xx, y: yy, w: k === 2 ? 2 : 1, ph: rnd(0, 9), sp: rnd(0.3, 1.4) });
        }
      }
      if (Math.random() < 0.35) {
        const ah = Math.round(rnd(4, 12) * unit), ax = px + ((w / 2) | 0);
        x.fillStyle = col; x.fillRect(ax, top - ah, 1, ah);
        blinks.push({ k, x: ax, y: top - ah - 1, ph: rnd(0, 6), sp: rnd(0.8, 1.6) });
      }
      if (k === 2 && w > 14 && Math.random() < 0.45 && signs.length < 6) {
        const n = Math.random() < 0.5 ? 2 : 3, word = [...'酒場薬局麺屋夜市占電気茶房'].sort(() => Math.random() - 0.5).slice(0, n).join('');
        signs.push({ x: px + w - 2, y: top + Math.round(h * rnd(0.15, 0.4)), word, col: pick(NEON), ph: rnd(0, 9), bad: Math.random() < 0.4 ? ((Math.random() * n) | 0) : -1 });
      }
      px += w + Math.round(rnd(0, [3, 4, 6][k]));
    }
    return { c, m, k };
  }

  // ---- layout of the bar and its texts (low resolution px)
  const barW = () => Math.round(clamp(W * 0.56, Math.min(200, W - 40), 420));
  const barX = () => Math.round((W - barW()) / 2);
  const barY = () => Math.round(H * 0.73);

  // ---- the things that move
  function spawnDrop(d, top) {
    d.z = rnd(0.35, 1);
    d.x = rnd(-20, W + 30);
    d.y = top ? rnd(-H * 0.3, -2) : rnd(-H * 0.3, GY);
    d.vy = rnd(170, 250) * d.z * (H / 200);
    d.len = Math.round(2 + d.z * 5);
    return d;
  }
  function populate() {
    drops.length = 0;
    const n = Math.round(W * H / 260);
    for (let i = 0; i < n; i++) drops.push(spawnDrop({}, false));
    glyphs.length = 0;
    const ng = Math.round(clamp(W * H / 4200, 22, 46));
    for (let i = 0; i < ng; i++) {
      const big = Math.random() < 0.35, px = fs(big ? rnd(16, 26) : rnd(11, 14));
      const bvx = rnd(-6, 6), bvy = rnd(-4, 3);
      glyphs.push({ ch: pick(GLYPHS), px, col: pick(NEON), x: rnd(0, W - px), y: rnd(H * 0.12, GY - px * 1.4), vx: bvx, vy: bvy, bvx, bvy,
        hot: 0, sq: 0, glitch: 0, dim: big ? 1 : 0.55, ph: rnd(0, 9) });
    }
  }
  const burst = (x, y, n, col, sp, o = {}) => {
    for (let i = 0; i < n && parts.length < 700; i++) {
      const a = o.dir === undefined ? rnd(0, Math.PI * 2) : o.dir + rnd(-o.spread, o.spread), v = rnd(sp * 0.4, sp);
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (o.up || 0), life: 0, max: rnd(o.life ? o.life * 0.6 : 0.3, o.life || 0.8),
        col: o.cols ? pick(o.cols) : col, g: o.g === undefined ? 160 : o.g, size: o.size || 1 });
    }
  };
  function bubblePos(b, t) {
    const dt = t - b.t0;
    return { x: b.x0 + Math.sin(b.ph + dt * b.w) * b.sway, y: b.y0 + b.vy * dt };
  }
  function addBubble(t) {
    const gold = Math.random() < 0.1, r = Math.round(rnd(9, 13) * (H / 268));
    bubbles.push({ x0: rnd(r + 10, W - r - 10), y0: -r - 2, t0: t, vy: rnd(13, 24) * (H / 268), sway: rnd(3, 12), w: rnd(0.8, 1.8), ph: rnd(0, 6),
      r, ch: gold ? '金' : pick(BUBBLE_KANJI), col: gold ? '#ffd24a' : pick(['#ff2bd6', '#22e8ff', '#7dff8a', '#a46bff', '#ff8a3d']), gold });
  }

  // ---- input (css px + absolute ms from the page; turned into this canvas' px and this clock)
  function onPtr(m) {
    const t0 = performance.timeOrigin || 0;
    const P = m.pts.map(([x, y, at]) => ({ x: x * W / cssW, y: y * H / cssH, t: (at - t0) / 1000 }));
    const q = P[P.length - 1], now = clock();
    if (m.kind === 'leave') { ptr.in = false; return; }
    if (m.kind === 'move') {
      for (const p of P) trail.push({ x: p.x, y: p.y, t: now - Math.max(0, Math.min(0.25, now - p.t)) });
      const dt = Math.max(0.008, q.t - ptr.t);
      if (ptr.in && dt < 0.25) { ptr.vx = ptr.vx * 0.5 + 0.5 * (q.x - ptr.x) / dt; ptr.vy = ptr.vy * 0.5 + 0.5 * (q.y - ptr.y) / dt; }
      ptr.x = q.x; ptr.y = q.y; ptr.t = q.t; ptr.in = true;
      return;
    }
    if (m.kind === 'up') { ptr.down = false; return; }
    // a click: burst a bubble (where it was when the click happened), blast the glyphs, a shock ring
    ptr.down = true; ptr.in = true; ptr.x = q.x; ptr.y = q.y;
    if (mode !== 'load') return;
    let hit = null, hd = 1e9;
    for (const b of bubbles) {
      const p = bubblePos(b, Math.min(now, q.t)), d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < b.r + 4 && d < hd) { hd = d; hit = b; }
    }
    if (hit) pop(hit, now);
    else rings.push({ x: q.x, y: q.y, t: 0, max: 0.35, r: 18, col: '#22e8ff' });
    for (const s of glyphs) {
      const cx = s.x + s.px / 2, cy = s.y + s.px / 2, d = Math.hypot(cx - q.x, cy - q.y), R = 70 * (H / 268);
      if (d > R) continue;
      const k = 1 - d / R, nx = (cx - q.x) / (d || 1), ny = (cy - q.y) / (d || 1);
      s.vx += nx * 260 * k; s.vy += ny * 260 * k - 90 * k; s.hot = 1; s.glitch = 0.35;
    }
    burst(q.x, q.y, 10, '#9fdcff', 70, { g: 120, life: 0.45 });
  }
  function pop(b, now) {
    const p = bubblePos(b, now);
    bubbles.splice(bubbles.indexOf(b), 1);
    combo = now - lastPop < 1.4 ? combo + 1 : 1;
    lastPop = now;
    const pts = (b.gold ? 5 : 1) * Math.min(combo, 4);
    score += pts; popped++; bump = 1;
    burst(p.x, p.y, b.gold ? 44 : 28, b.col, 130, { cols: [b.col, '#ffffff', b.col], g: 90, life: 0.9, size: 2 });
    burst(p.x, p.y, 14, '#ffffff', 60, { g: 40, life: 0.5 });
    rings.push({ x: p.x, y: p.y, t: 0, max: 0.45, r: b.r * 3, col: b.col }, { x: p.x, y: p.y, t: 0, max: 0.22, r: b.r * 1.6, col: '#ffffff', fill: true });
    floats.push({ x: p.x, y: p.y - b.r, t: 0, str: '+' + pts, col: b.gold ? '#ffd24a' : '#ffffff', ch: b.ch, chCol: b.col });
    if (combo >= 2) floats.push({ x: p.x, y: p.y - b.r - 12, t: -0.05, str: '連鎖×' + combo, col: '#ffb020', jp: true });
  }

  // ---- the frame
  function update(dt, t) {
    const R = UMBRELLA * (H / 268), barK = barW();
    // progress: eased toward the target, creeping a little while a long step runs
    // a step's name stays at least a moment (the steps of a building follow each other fast), scrambling in
    if (nextStep && nextStep !== step && t - stepT > 1.2) { step = nextStep; stepT = t; }
    const creep = mode === 'load' && target < 1 ? Math.min(0.012, (t - stepT) * 0.0025) : 0;
    shown += (Math.min(1, target + creep) - shown) * (1 - Math.exp(-dt * 5));
    if (mode !== 'load') shown += (1 - shown) * (1 - Math.exp(-dt * 12));
    // the rain: parts round the cursor (its umbrella), splashes on it and on the street
    const live = ptr.in && mode === 'load';
    for (const d of drops) {
      d.y += d.vy * dt; d.x -= d.vy * 0.18 * dt;
      if (live) {
        const dx = d.x - ptr.x, dy = d.y + d.len - ptr.y, ax = Math.abs(dx);
        if (ax < R * 2 && dy > -R * 3 && dy < R * 0.3) {
          const yd = ptr.y - Math.sqrt(Math.max(0, R * R - dx * dx));
          if (ax < R && d.y + d.len >= yd && d.y < ptr.y) {
            if (Math.random() < 0.7) burst(d.x, yd, 2, '#d8f0ff', 55 * d.z, { dir: dx < 0 ? -2.2 : -0.9, spread: 0.5, g: 220, life: 0.4 });
            spawnDrop(d, true); continue;
          }
          if (dy < 0) d.x += Math.sign(dx || 1) * (R * 2 - ax) * 4 * dt;
        }
      }
      if (d.y > GY - 1 + (1 - d.z) * 4) {
        if (Math.random() < 0.3 * d.z) {
          burst(d.x, GY + (1 - d.z) * 4, 2, '#9fc8ff', 30, { dir: -Math.PI / 2, spread: 1.1, g: 200, life: 0.3 });
          if (ripples.length < 80) ripples.push({ x: d.x, y: GY + 2 + Math.random() * (H - GY - 4), t: 0 });
        }
        spawnDrop(d, true);
      } else if (d.x < -30) d.x += W + 50;
    }
    // the glyphs: drift, pushed by the cursor, bounce off the edges and the street, settle back to their drift
    const sp = Math.hypot(ptr.vx, ptr.vy);
    for (const s of glyphs) {
      if (live && sp > 15) {
        const cx = s.x + s.px / 2, cy = s.y + s.px / 2, d = Math.hypot(cx - ptr.x, cy - ptr.y), r = s.px + 10;
        if (d < r) {
          const k = (1 - d / r) * (40 + sp * 0.35);
          s.vx += ((cx - ptr.x) / (d || 1)) * k + ptr.vx * 0.12; s.vy += ((cy - ptr.y) / (d || 1)) * k + ptr.vy * 0.12; s.hot = 1;
        }
      }
      const e = 1 - Math.exp(-dt * (0.5 + (1 - s.hot) * 0.9));
      s.vx += (s.bvx - s.vx) * e; s.vy += (s.bvy - s.vy) * e;
      s.vy += 160 * s.hot * s.hot * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      const right = W - s.px, floor = GY - s.px * 1.2;
      if (s.x < 0) { s.x = 0; s.vx = Math.abs(s.vx) * 0.8; s.sq = 0.15; }
      if (s.x > right) { s.x = right; s.vx = -Math.abs(s.vx) * 0.8; s.sq = 0.15; }
      if (s.y < 2) { s.y = 2; s.vy = Math.abs(s.vy) * 0.8; s.sq = 0.15; }
      if (s.y > floor) {
        if (s.vy > 40) { s.sq = 0.18; burst(s.x + s.px / 2, GY, 3, s.col, 40, { dir: -Math.PI / 2, spread: 1, g: 200, life: 0.3 }); }
        s.y = floor; s.vy = -Math.abs(s.vy) * 0.62;
      }
      s.hot = Math.max(0, s.hot - dt * 0.6); s.sq = Math.max(0, s.sq - dt); s.glitch = Math.max(0, s.glitch - dt);
    }
    // the bubbles of the little game
    if (mode === 'load' && (nextBubble -= dt) <= 0) { if (bubbles.length < 8) addBubble(t); nextBubble = rnd(0.7, 1.5); }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i], p = bubblePos(b, t);
      if (p.y + b.r > GY) { burst(p.x, GY - 1, 8, b.col, 50, { dir: -Math.PI / 2, spread: 1.2, g: 200, life: 0.5 }); bubbles.splice(i, 1); }
    }
    // sparks off the tip of the tube
    if (mode === 'load' && shown > 0.004) {
      const tx = barX() + 2 + shown * (barK - 4), ty = barY() + 4;
      for (let n = Math.random() < dt * 60 ? (Math.random() < 0.15 ? 6 : 1) : 0; n > 0; n--) {
        burst(tx, ty, 1, '#ffffff', 110, { dir: -Math.PI / 2 + rnd(-0.3, 1.0), spread: 0.6, cols: ['#ffffff', '#ffe08a', '#ff9a3d', '#ff2bd6'], g: 260, life: 0.8, size: Math.random() < 0.3 ? 2 : 1 });
      }
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i];
      q.life += dt;
      if (q.life > q.max) { parts.splice(i, 1); continue; }
      q.vy += q.g * dt; q.x += q.vx * dt; q.y += q.vy * dt;
      if (q.y > H) parts.splice(i, 1);
    }
    for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].t += dt) > rings[i].max) rings.splice(i, 1);
    for (let i = ripples.length - 1; i >= 0; i--) if ((ripples[i].t += dt) > 0.5) ripples.splice(i, 1);
    for (let i = floats.length - 1; i >= 0; i--) if ((floats[i].t += dt) > 1.1) floats.splice(i, 1);
    while (trail.length && trail[0].t < t - 0.32) trail.shift();
    ptr.vx *= Math.exp(-dt * 6); ptr.vy *= Math.exp(-dt * 6);
    bump = Math.max(0, bump - dt * 3);
    if ((glitchT -= dt) <= 0) { glitchOn = rnd(0.06, 0.16); glitchT = rnd(2.5, 6); }
    glitchOn = Math.max(0, glitchOn - dt);
  }

  function draw(t) {
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    if (mode === 'dark' || (mode === 'reveal')) return drawReveal(t);
    g.drawImage(bg, 0, 0);
    // the rows of towers, a little parallax with the mouse
    const mx = ptr.in ? ptr.x / W - 0.5 : Math.sin(t * 0.07) * 0.3, my = ptr.in ? ptr.y / H - 0.5 : 0;
    for (const L of layers) {
      const ox = Math.round(-L.m - mx * L.m * 1.4), oy = Math.round(-my * (L.k + 1));
      g.drawImage(L.c, ox, oy);
      for (const b of blinks) if (b.k === L.k && Math.sin(t * b.sp * 3 + b.ph) > 0.6) { g.fillStyle = '#ff3b30'; g.fillRect(b.x + ox, b.y + oy, 1, 1); }
      for (const w of twinkles) if (w.k === L.k && Math.sin(t * w.sp + w.ph) > 0.3) { g.fillStyle = 'rgba(4,3,10,0.9)'; g.fillRect(w.x + ox, w.y + oy, w.w, 1); }
      if (L.k === 2) for (const s of signs) {
        const fl = s.bad >= 0 && Math.sin(t * 9 + s.ph) * Math.sin(t * 2.3 + s.ph) > 0.4;
        const px = fs(11);
        g.fillStyle = '#05040a'; g.fillRect(s.x + ox - 1, s.y + oy - 2, px + 3, s.word.length * (px + 1) + 3);
        [...s.word].forEach((ch, i) => { if (!(fl && i === s.bad)) text(ch, s.x + ox, s.y + oy + i * (px + 1), px, 'jp', s.col, { glow: 0.9 }); });
      }
    }
    // ripples in the puddles
    g.fillStyle = 'rgba(160,200,255,0.35)';
    for (const r of ripples) { const w = Math.round(1 + r.t * 14); g.globalAlpha = 1 - r.t * 2; g.fillRect(Math.round(r.x - w), Math.round(r.y), w * 2, 1); }
    g.globalAlpha = 1;
    drawTitle(t);
    // glyphs
    for (const s of glyphs) {
      const sq = s.sq > 0 ? Math.sin(s.sq / 0.18 * Math.PI) * 0.35 : 0;
      const sp = chr(s.ch, s.px, 'jp', s.col), a = s.dim * (0.55 + 0.45 * Math.max(s.hot, 0.5 + 0.5 * Math.sin(t * 1.3 + s.ph)));
      const x = Math.round(s.x) - sp.pad, y = Math.round(s.y) - sp.pad;
      g.save();
      if (sq) { g.translate(x + sp.c.width / 2, y + sp.c.height); g.scale(1 + sq, 1 - sq); g.translate(-(x + sp.c.width / 2), -(y + sp.c.height)); }
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * (0.45 + s.hot * 0.6);
      g.drawImage(sp.gl, x, y);
      if (s.glitch > 0) { g.globalAlpha = 0.8; g.drawImage(chr(s.ch, s.px, 'jp', '#ff2020').c, x - 2, y); g.drawImage(chr(s.ch, s.px, 'jp', '#20a0ff').c, x + 2, y); }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = a;
      g.drawImage(sp.c, x, y);
      g.restore();
    }
    // bubbles
    for (const b of bubbles) {
      const p = bubblePos(b, t), rs = ring(b.r, b.col), k = chr(b.ch, Math.max(12, Math.round(b.r * 1.3)), 'jp', b.gold ? '#ffd24a' : '#ffffff');
      const x = Math.round(p.x - rs.n / 2), y = Math.round(p.y - rs.n / 2);
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.75 + 0.25 * Math.sin(t * 6 + b.ph);
      g.drawImage(rs.gl, x, y);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.drawImage(rs.c, x, y);
      g.drawImage(k.c, Math.round(p.x - k.w / 2) - k.pad, Math.round(p.y - k.h / 2) - k.pad + 1);
    }
    // rain, three depths
    for (let band = 0; band < 3; band++) {
      g.fillStyle = ['rgba(120,140,200,0.28)', 'rgba(150,175,230,0.42)', 'rgba(190,215,255,0.6)'][band];
      for (const d of drops) {
        if ((d.z < 0.57 ? 0 : d.z < 0.8 ? 1 : 2) !== band) continue;
        const x = Math.round(d.x), y = Math.round(d.y), h2 = d.len >> 1;
        g.fillRect(x, y, 1, h2); g.fillRect(x - 1, y + h2, 1, d.len - h2);
      }
    }
    // particles, shock rings, floating scores
    for (const q of parts) { g.globalAlpha = 1 - q.life / q.max; g.fillStyle = q.col; g.fillRect(Math.round(q.x), Math.round(q.y), q.size, q.size); }
    g.globalAlpha = 1;
    for (const r of rings) {
      const k = r.t / r.max, rad = 2 + k * r.r;
      g.strokeStyle = rgba(r.col, 1 - k); g.lineWidth = 1;
      g.beginPath(); g.arc(Math.round(r.x) + 0.5, Math.round(r.y) + 0.5, rad, 0, Math.PI * 2); g.stroke();
      if (r.fill) { g.fillStyle = rgba(r.col, 0.5 * (1 - k)); g.fill(); }
    }
    for (const f of floats) {
      if (f.t < 0) continue;
      const a = 1 - Math.max(0, f.t - 0.6) / 0.5, y = f.y - f.t * 22;
      if (f.jp) text(f.str, f.x - 16, y, fs(12), 'jp', f.col, { alpha: a });
      else { text(f.str, f.x - 6, y, fs(14), 'mono', f.col, { alpha: a }); if (f.ch) text(f.ch, f.x + 10, y - f.t * 10 - 8, fs(16), 'jp', f.chCol, { alpha: a * 0.8 }); }
    }
    drawBar(t);
    drawScore(t);
    drawTrail(t);
    g.drawImage(scan, 0, 0);
    // a glitch now and then: bands of the frame shifted, one tinted
    if (glitchOn > 0) {
      for (let i = 0; i < 4; i++) {
        const y = (Math.random() * H) | 0, h = (rnd(1, 7)) | 0, dx = (rnd(-5, 5)) | 0;
        g.drawImage(cv, 0, y, W, h, dx, y, W, h);
      }
      g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(255,0,90,0.08)';
      g.fillRect(0, (Math.random() * H) | 0, W, (rnd(2, 10)) | 0);
      g.globalCompositeOperation = 'source-over';
    }
    // the end: the tube flashes, then the blackout
    if (mode === 'complete') {
      const k = clamp(1 - modeT / 0.25, 0, 1);
      if (k > 0) { g.fillStyle = `rgba(255,240,255,${0.35 * k})`; g.fillRect(0, 0, W, H); }
    } else if (mode === 'blackout') {
      const seq = [0.15, 0.9, 0.3, 1, 0.6, 1, 0.85, 1];
      const a = modeT > 0.55 ? 1 : seq[Math.min(seq.length - 1, (modeT / 0.07) | 0)];
      g.fillStyle = `rgba(0,0,0,${a})`; g.fillRect(0, 0, W, H);
    }
  }

  function drawTitle(t) {
    const px = Math.min(Math.round(H * 0.105), Math.floor(W / 7)), word = 'AZAHAR', w = measure(word, px, 'title'), x0 = Math.round((W - w) / 2), y0 = Math.round(H * 0.07);
    let x = x0;
    [...word].forEach((ch, i) => {
      // one letter of the sign is failing
      const off = i === 3 && Math.sin(t * 7.3) * Math.sin(t * 1.7 + 1) > 0.55;
      const sp = chr(ch, px, 'title', off ? '#3a1030' : '#ff3fd0');
      if (!off) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.85 + 0.15 * Math.sin(t * 40 + i); g.drawImage(sp.gl, x - sp.pad, y0 - sp.pad); g.drawImage(sp.gl, x - sp.pad, y0 - sp.pad); }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      g.drawImage(chr(ch, px, 'title', off ? '#1a0718' : '#22e8ff').c, x - sp.pad + 1, y0 - sp.pad + 1);
      g.drawImage(sp.c, x - sp.pad, y0 - sp.pad);
      x += sp.w;
    });
    const sub = 'アザハル・夜市', spx = fs(14), sw = measure(sub, spx, 'jp');
    text(sub, Math.round((W - sw) / 2), y0 + px * 1.15, spx, 'jp', '#22e8ff', { glow: 0.7, jitter: glitchOn > 0 ? 0.3 : 0 });
  }

  function drawBar(t) {
    const bx = barX(), by = barY(), bw = barW(), bh = 9, fill = Math.round(shown * (bw - 4));
    const flick = mode === 'load' ? (Math.random() < 0.025 ? 0.35 : 0.86 + 0.14 * Math.sin(t * 23) * Math.sin(t * 3.1)) : 1;
    // the plate under it all (the glyphs pass behind it), thin neon edges
    const big = fs(22), small = fs(16), tiny = fs(12), py0 = by - big - 12, py1 = by + bh + tiny + 9;
    g.fillStyle = 'rgba(4,2,12,0.74)'; g.fillRect(bx - 16, py0, bw + 32, py1 - py0);
    g.fillStyle = 'rgba(255,43,214,0.45)'; g.fillRect(bx - 16, py0, bw + 32, 1);
    g.fillStyle = 'rgba(34,232,255,0.35)'; g.fillRect(bx - 16, py1 - 1, bw + 32, 1);
    g.fillStyle = 'rgba(255,43,214,0.8)'; g.fillRect(bx - 16, py0, 6, 1); g.fillRect(bx + bw + 10, py0, 6, 1);
    // the glass tube, its electrodes and leads
    g.fillStyle = 'rgba(8,6,20,0.85)'; g.fillRect(bx, by, bw, bh);
    g.fillStyle = 'rgba(170,190,230,0.45)';
    g.fillRect(bx + 1, by - 1, bw - 2, 1); g.fillRect(bx + 1, by + bh, bw - 2, 1); g.fillRect(bx - 1, by + 1, 1, bh - 2); g.fillRect(bx + bw, by + 1, 1, bh - 2);
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(bx + 2, by + 1, bw - 4, 1);
    for (const ex of [bx - 6, bx + bw + 1]) {
      g.fillStyle = '#5b6070'; g.fillRect(ex, by - 1, 5, bh + 2);
      g.fillStyle = '#9aa0b4'; g.fillRect(ex + 1, by, 1, bh); g.fillRect(ex + 3, by, 1, bh);
      g.fillStyle = '#2a2d38'; g.fillRect(ex + (ex < bx ? -4 : 5), by + 3, 4, 1);
    }
    // the gas, its glow, the bright knots running along it, the tip
    if (fill > 0) {
      g.globalAlpha = flick;
      g.drawImage(gas, 0, 0, fill, 7, bx + 2, by + 1, fill, 7);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.75 * flick + (mode === 'complete' ? 0.6 : 0);
      g.drawImage(gasGlow, 0, 0, fill + 6, gasGlow.height, bx - 4, by - 5, fill + 6, gasGlow.height);
      g.globalAlpha = 0.35 * flick;
      g.drawImage(gasGlow, 0, 0, fill + 6, gasGlow.height, bx - 4, by - 5, fill + 6, gasGlow.height);
      g.globalAlpha = 0.9 * flick;
      g.fillStyle = '#ffffff';
      for (let i = 0; i < 5; i++) {
        const u = ((t * (0.18 + i * 0.05) + i * 0.27) % 1) * fill;
        g.fillRect(Math.round(bx + 2 + u), by + 4, 3, 1);
      }
      const tx = bx + 2 + fill;
      g.globalAlpha = 0.7 + 0.3 * Math.sin(t * 30);
      g.fillStyle = '#ffffff'; g.fillRect(tx - 1, by + 1, 2, 7);
      g.fillStyle = 'rgba(255,220,255,0.5)'; g.fillRect(tx - 3, by, 6, 9); g.fillRect(tx - 1, by - 2, 2, 13);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    }
    // the tube glitches now and then: a slice of it jumps sideways, split in colours
    if (glitchOn > 0 && Math.random() < 0.7) {
      const sy = by - 1 + ((Math.random() * (bh + 2)) | 0), dx = (rnd(-4, 4)) | 0;
      g.drawImage(cv, bx - 6, sy, bw + 12, 2, bx - 6 + dx, sy, bw + 12, 2);
    }
    // the percentage, the step (Japanese, with a scramble when it changes) and its translation
    const pct = mode === 'load' ? Math.min(99, Math.floor(shown * 100 + 1e-6)) : Math.round(shown * 100);
    const pctStr = (pct < 10 ? '0' : '') + pct + '%';
    text(pctStr, bx, by - big - 6, big, 'mono', mode === 'load' ? '#ffffff' : '#7dff8a', { glow: 0.8, jitter: glitchOn > 0 ? 0.4 : 0 });
    const lbl = mode === 'load' ? (steps[step] || [step, '']) : steps.done || ['完了', '¡listo!'];
    const sc = clamp(1 - (t - stepT) / 0.35, 0, 1);
    const jw = measure(lbl[0], small, 'jp');
    text(lbl[0], bx + bw - jw, by - small - 5, small, 'jp', '#22e8ff', { glow: 0.8, scramble: sc, jitter: glitchOn > 0 ? 0.5 : 0 });
    const tw = measure(lbl[1], tiny, 'mono');
    text(lbl[1], bx + bw - tw, by + bh + 5, tiny, 'mono', '#ff9ae6', { glow: 0.45, alpha: 0.9, scramble: sc });
    // the dots of a loading line on the left, under the tube
    const dots = '・'.repeat(1 + ((t * 3) | 0) % 3);
    text('読込中' + dots, bx, by + bh + 5, tiny, 'jp', '#8a7cff', { glow: 0.4, alpha: mode === 'load' ? 0.85 : 0 });
  }

  function drawScore(t) {
    const px = fs(20), lpx = fs(12), x1 = W - 8;
    const str = String(score).padStart(3, '0'), w = measure(str, px, 'mono');
    const sb = 1 + bump * 0.3;
    text('撃破', x1 - measure('撃破', lpx, 'jp'), 6, lpx, 'jp', '#22e8ff', { glow: 0.6 });
    g.save();
    g.translate(x1 - w / 2, 8 + lpx + px / 2); g.scale(sb, sb); g.translate(-(x1 - w / 2), -(8 + lpx + px / 2));
    text(str, x1 - w, 8 + lpx, px, 'mono', bump > 0.5 ? '#ffffff' : '#ffb020', { glow: 0.7 + bump });
    g.restore();
    const hint = popped ? 'burbujas reventadas' : '¡revienta las burbujas!', hp = fs(12);
    text(hint, x1 - measure(hint, hp, 'mono'), 12 + lpx + px, hp, 'mono', '#ff9ae6', { glow: 0.3, alpha: popped ? 0.6 : 0.6 + 0.4 * Math.sin(t * 4) });
    if (!popped) text('泡を割れ', 8, 6, lpx, 'jp', '#7dff8a', { glow: 0.5, alpha: 0.7 + 0.3 * Math.sin(t * 4 + 1) });
  }

  function drawTrail(t) {
    if (trail.length > 1) {
      g.globalCompositeOperation = 'lighter';
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1], b = trail[i], age = (t - b.t) / 0.32;
        if (age >= 1) continue;
        const n = Math.max(1, Math.ceil(Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y))));
        const col = i % 6 < 3 ? '255,60,220' : '40,230,255';
        g.fillStyle = `rgba(${col},${0.22 * (1 - age)})`;
        for (let k = 0; k < n; k += 2) { const u = k / n; g.fillRect(Math.round(a.x + (b.x - a.x) * u) - 1, Math.round(a.y + (b.y - a.y) * u) - 1, 3, 3); }
        g.fillStyle = `rgba(${col},${0.95 * (1 - age)})`;
        for (let k = 0; k < n; k++) { const u = k / n; g.fillRect(Math.round(a.x + (b.x - a.x) * u), Math.round(a.y + (b.y - a.y) * u), 1, 1); }
      }
      g.globalCompositeOperation = 'source-over';
    }
    if (!ptr.in || mode !== 'load') return;
    // the cursor: a neon sight, and the dome the rain slides off
    const x = Math.round(ptr.x), y = Math.round(ptr.y), k = ptr.down ? 2 : 3 + Math.round(Math.sin(t * 6));
    const R = UMBRELLA * (H / 268);
    g.strokeStyle = 'rgba(120,220,255,0.3)'; g.lineWidth = 1;
    g.beginPath(); g.arc(x + 0.5, y + 0.5, R, Math.PI * 1.05, Math.PI * 1.95); g.stroke();
    g.fillStyle = '#22e8ff';
    g.fillRect(x - k - 3, y, 3, 1); g.fillRect(x + k + 1, y, 3, 1); g.fillRect(x, y - k - 3, 1, 3); g.fillRect(x, y + k + 1, 1, 3);
    g.fillStyle = '#ff2bd6'; g.fillRect(x, y, 1, 1);
  }

  function drawReveal(t) {
    g.clearRect(0, 0, W, H);
    if (mode === 'dark') { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); return; }
    const k = modeT;
    if (k < 0.18) {
      // a thin line of light across the middle, growing from the centre
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      const w = Math.round(W * (k / 0.18)), y = Math.round(H / 2);
      g.fillStyle = '#ffffff'; g.fillRect(Math.round((W - w) / 2), y, w, 1);
      g.fillStyle = 'rgba(34,232,255,0.5)'; g.fillRect(Math.round((W - w) / 2), y - 1, w, 3);
      return;
    }
    // the shutters open from the middle, neon on their edges, the street behind
    const u = clamp((k - 0.18) / (reveal - 0.18), 0, 1), e = 1 - Math.pow(1 - u, 3), half = Math.round((H / 2) * (1 - e));
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, half); g.fillRect(0, H - half, W, half);
    for (const [y, col] of [[half, '34,232,255'], [H - half - 1, '255,43,214']]) {
      g.fillStyle = `rgba(${col},${0.35 * (1 - u)})`; g.fillRect(0, y - 2, W, 5);
      g.fillStyle = `rgba(${col},${1 - u * 0.6})`; g.fillRect(0, y, W, 1);
      if (Math.random() < 0.8 * (1 - u)) burst(rnd(0, W), y, 2, `rgb(${col})`, 60, { g: 200, life: 0.4 });
    }
    for (const q of parts) { g.globalAlpha = 1 - q.life / q.max; g.fillStyle = q.col; g.fillRect(Math.round(q.x), Math.round(q.y), 1, 1); }
    g.globalAlpha = 1;
  }

  function frame() {
    if (mode === 'gone') return;
    const t = clock(), dt = Math.min(0.05, Math.max(0.001, t - last));
    last = t;
    try {
      if (mode !== 'load') modeT += dt;
      if (mode === 'complete' && modeT > 0.7) { mode = 'blackout'; modeT = 0; }
      if (mode === 'blackout' && modeT > 0.62) { mode = 'dark'; modeT = 0; }
      if (mode === 'dark' && !sentDark) { sentDark = true; self.postMessage({ type: 'dark' }); }
      if (mode === 'reveal' && modeT > reveal) { mode = 'gone'; self.postMessage({ type: 'revealed' }); return; }
      update(dt, t);
      draw(t);
      if (debug && t - dbgT > 0.1) {
        dbgT = t;
        const k = cssW / W;
        self.postMessage({ type: 'dbg', score, shown, mode, bubbles: bubbles.map((b) => { const p = bubblePos(b, t); return [p.x * k, p.y * k, b.r * k]; }) });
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
    cssW = m.w; cssH = m.h; S = m.s;
    W = Math.ceil(cssW / S); H = Math.ceil(cssH / S);
    cv.width = W; cv.height = H;
    g = cv.getContext('2d');
    g.imageSmoothingEnabled = false;
    build();
    populate();
  }

  self.onmessage = (e) => {
    const m = e.data;
    try {
      if (m.type === 'init') { cv = m.canvas; steps = m.steps || {}; debug = !!m.debug; reveal = m.reveal || reveal; resize(m); last = clock(); stepT = last; raf(frame); }
      else if (m.type === 'resize' && cv) resize(m);
      else if (m.type === 'progress') {
        target = Math.max(target, m.p);
        if (m.step) nextStep = m.step;
      } else if (m.type === 'ptr') onPtr(m);
      else if (m.type === 'finish' && mode === 'load') {
        target = 1; mode = 'complete'; modeT = 0;
        for (const s of glyphs) { s.vy -= rnd(60, 160); s.vx += rnd(-60, 60); s.hot = 1; }
        const bx = barX(), bw = barW();
        for (let i = 0; i < 40; i++) burst(bx + rnd(0, bw), barY() + 3, 1, '#ffffff', 140, { cols: ['#ffffff', '#ff2bd6', '#22e8ff', '#ffe08a'], up: 40, g: 200, life: 1 });
      } else if (m.type === 'reveal' && mode === 'dark' && !sentReveal) { sentReveal = true; mode = 'reveal'; modeT = 0; parts.length = 0; }
    } catch (err) {
      self.postMessage({ type: 'error', msg: String(err && err.stack || err), early: !started });
    }
  };
}
