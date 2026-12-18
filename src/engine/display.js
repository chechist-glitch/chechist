// AZAHAR engine - the DISPLAY of a page (host side): a FIXED FORMAT letterboxed in the window (16:9 by default), drawn
// at a fixed internal resolution and upscaled to the screen's own pixels (engine.display, upscale.js), so the picture
// is the same whatever the size of the window; F11 (or the small button top right, or display.toggleFullscreen())
// switches full screen. Format 'libre': the frame follows the window (clamped to ASPECT_MIN .. ASPECT_MAX).
//
//   const display = attachDisplay(engine, canvas, { format: '16:9', height: 900, upscaler: 'fsr', sharpness: 0.5 });
//   display.set({ format: 'libre', height: 720 })     // any subset of the values; applies at once
//   display.values                                     // { format, height, upscaler, sharpness } (live)
//   display.toggleFullscreen()   display.fullscreen   // (getter: true while in full screen)
//   FORMATS, HEIGHTS, UPSCALERS                         // the choices, for a menu: [value, label]
//
// In full screen Esc stays with the page (Keyboard Lock, Chromium browsers: it opens the options menu); holding Esc
// leaves full screen, as the browser says.

import { ASPECT_MIN, ASPECT_MAX } from '../constants.js';

/** formats: [value, label, aspect (0 = the window's)] */
export const FORMATS = [['16:9', '16:9', 16 / 9], ['2.39:1', 'Cine 2,39:1', ASPECT_MAX], ['16:10', '16:10', 16 / 10], ['libre', 'Libre', 0]];
/** internal resolutions: [height, label] (0 = native: the screen's own pixels, no upscaling) */
export const HEIGHTS = [[540, '540p'], [720, '720p'], [900, '900p'], [1080, '1080p'], [1440, '1440p'], [0, 'Nativa']];
/** upscalers: [value, label] (upscale.js) */
export const UPSCALERS = [['fsr', 'FSR 1 (nítido)'], ['bicubic', 'Bicúbico (suave)']];

const DEFAULTS = { format: '16:9', height: 900, upscaler: 'fsr', sharpness: 0.5 };
const clampAspect = (a) => Math.min(ASPECT_MAX, Math.max(ASPECT_MIN, a));

/**
 * @param {Object} engine
 * @param {HTMLCanvasElement} canvas  absolutely positioned (left / top are set here)
 * @param {{format?: string, height?: number, upscaler?: string, sharpness?: number, button?: boolean}} [o]
 *   button: a small full-screen button in the top right corner, shown while the mouse moves (default true)
 */
export function attachDisplay(engine, canvas, o = {}) {
  const values = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) if (o[k] !== undefined && o[k] !== null) values[k] = o[k];
  let btn = null, hideT = 0;

  function layout() {
    const ww = window.innerWidth, wh = window.innerHeight;
    const f = FORMATS.find((x) => x[0] === values.format);
    const aspect = f && f[2] > 0 ? f[2] : clampAspect(ww / wh);
    let w = ww, h = Math.round(ww / aspect);
    if (h > wh) { h = wh; w = Math.round(wh * aspect); }
    canvas.style.left = Math.floor((ww - w) / 2) + 'px';
    canvas.style.top = Math.floor((wh - h) / 2) + 'px';
    const D = engine.display;
    D.height = Math.max(0, +values.height || 0); D.upscaler = values.upscaler; D.sharpness = +values.sharpness;
    engine.resize(w, h, window.devicePixelRatio || 1);
  }

  const isFull = () => !!document.fullscreenElement;
  async function toggleFullscreen() {
    const kb = navigator.keyboard;
    if (isFull()) {
      if (kb && kb.unlock) kb.unlock();
      await document.exitFullscreen().catch(() => {});
      return;
    }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    if (isFull() && kb && kb.lock) kb.lock(['Escape']).catch(() => {});
  }

  window.addEventListener('resize', layout);
  document.addEventListener('fullscreenchange', () => { layout(); if (btn) btn.textContent = isFull() ? '⤡' : '⤢'; });
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F11' || e.repeat) return;
    e.preventDefault(); e.stopPropagation();
    toggleFullscreen();
  }, true);
  if (o.button !== false) {
    btn = document.createElement('button');
    btn.textContent = '⤢';
    btn.title = 'Pantalla completa (F11)';
    btn.style.cssText = 'position:fixed;right:10px;top:8px;z-index:800;width:30px;height:26px;padding:0;font:16px monospace;color:#ffe6fb;'
      + 'background:rgba(6,3,14,0.6);border:1px solid rgba(255,43,214,0.6);cursor:pointer;opacity:0;transition:opacity 0.4s;';
    for (const t of ['mousedown', 'mouseup', 'pointerdown', 'pointerup']) btn.addEventListener(t, (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggleFullscreen(); });
    document.body.appendChild(btn);
    window.addEventListener('mousemove', () => {
      btn.style.opacity = '1';
      clearTimeout(hideT);
      hideT = setTimeout(() => { btn.style.opacity = '0'; }, 1800);
    });
  }
  layout();

  return {
    values,
    /** @param {{format?: string, height?: number, upscaler?: string, sharpness?: number}} v */
    set(v = {}) {
      for (const k of Object.keys(DEFAULTS)) if (v[k] !== undefined && v[k] !== null) values[k] = v[k];
      layout();
    },
    toggleFullscreen,
    get fullscreen() { return isFull(); },
    layout,
  };
}
