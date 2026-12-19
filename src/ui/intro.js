// AZAHAR ui - the START of the game: the loading screen's corner is a real place of the street, the noodle bar
// (shop5, market.js), and the game begins there in the very shot the loading screen ends on: our character sits on
// a stool at the bar's little outdoor table, a sign of the street says "press any button" (in Japanese and Spanish,
// like every text of the loading screen), a press gets the character up and the game goes on, no cut.
//
// Shared by the loading screen (loader_scene.js builds a replica of this corner in its worker and ends on
// INTRO.camera) and by the game (createIntro: the same stools and signs in the real street, the call to play).
//
//   const intro = createIntro(engine, game);    // after the street and the game exist (before the GPU warm-up)
//   intro.begin();                               // the game has started: seated, waiting (game.startSeated if the
//                                                // game has it), the signs call to play; any key, button or click
//   game.bus 'intro:press' (from the game, or from here when the game has no startSeated) -> the signs go out
//
// The seat, the shot and the events are agreed with Jugabilidad (startSeated, the camera preset) and Movimiento
// (the seated pose, getting up).

import { placePiece } from '../art/city/core.js';
import { makeStoolSet } from '../art/city/props.js';
import { makeNeonSign, makeLedTicker, makeLightbox } from '../art/city/signs.js';
import { P } from '../world/layout.js';
import * as DIRECTOR from '../game/director.js';

const DEG = Math.PI / 180;

/** the place, the seat and the shot (world px; the camera as engine.camera holds it) */
export const INTRO = {
  shop: 'shop5', front: 'b3', shopX0: 957,      // the noodle bar's opening starts at this x (market.js slotRecord)
  stools: { X: 1000, seed: 3, o: { n: 3, table: true } },
  seat: { x: 985, y: 15, z: 0, facing: 1 },     // the stool left of the little table (the bowl at x 1015, y 23)
  camera: { x: 1040, y: 84, zoom: 1.55, shiftY: 0, pitch: 1 * DEG, roll: 0, yaw: 0, fisheye: 0.08 },
  // the look of the 'carga' camera preset while the player sits (engine.post): the loading screen ends on it. One
  // source: the director's PRESET_CARGA_LOOK (Jugabilidad); the same values here until that export is merged in
  look: DIRECTOR.PRESET_CARGA_LOOK || { exposure: 0.85, bloom: 0.3, vignette: 0.7, focusNear: -30, focusFar: 90, dofFar: 5, focusZ: null, fStop: 1.4 },
};
/** the signs of the corner that carry the load, then the call to play: [layer, world X, Y, dz] */
export const INTRO_SIGNS = {
  title: ['facade', 1001, 44, -3], pct: ['facade', 1080, 50, -3], kana: ['facade', 930, 112, -8],
  band: ['facade', 1062, 150, -8], brand: ['facade', 930, 150, -8],
};
/** the call to play */
export const PROMPT = { kana: 'ボタンヲ オセ', es: 'pulsa cualquier botón' };

/** plain capitals for the LED boards (their font has no accents nor inverted marks) */
export const ledText = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[¡¿!?]/g, '').toUpperCase();

/** the piece of one sign of the corner (text: its text; o.sub, o.scroll) */
export function makeIntroSign(key, text, o = {}) {
  if (key === 'title') return makeNeonSign(5, { text, sub: o.sub, font: 'tall', color: o.color || 'magenta', color2: o.color2 || 'cyan', border: true, broken: false, icon: null });
  if (key === 'pct') return makeLedTicker(11, { text, color: 'amber', w: 64 });
  if (key === 'kana') return makeLightbox(21, { text, glow: 'cyan', icon: null, tired: false, off: false });
  if (key === 'band') return makeLedTicker(31, { text, color: 'cyan', w: 150, scroll: o.scroll || 0 });
  return makeNeonSign(9, { text: 'AZAHAR', font: 'bold', color: 'cyan', color2: 'magenta', border: false, icon: null, broken: false });
}
/** put a sign of the corner on its layer (layerOf(name) -> the layer) */
export function putIntroSign(layerOf, key, piece) {
  const [name, X, Y, dz] = INTRO_SIGNS[key], L = layerOf(name), p = P(L.z);
  return placePiece(L, piece, X * p, Y * p, { lights: false, dz });
}
/** the stools and the little table of the bar, on the play plane (place: placePiece, or an atlas placer's place) */
export function putIntroStools(layerOf, place = placePiece) {
  const L = layerOf('play'), p = P(L.z), S = INTRO.stools;
  return place(L, makeStoolSet(S.seed, S.o), S.X * p, 0, { lights: false, caster: 0 });
}

/**
 * The start in the game: the stools and the signs in the real street, the call to play, the signs out at the press.
 * @param {Object} engine @param {Object} game  createGame(...) (bus, director, startSeated if it has one)
 * @param {{info?: Object}} [o]  info: buildMarket's (to check the corner is still where the loading screen has it)
 */
export function createIntro(engine, game, o = {}) {
  const scene = engine.scene, layerOf = (name) => scene.layers.find((l) => l.name === name) || scene.layers.find((l) => l.name === 'facade');
  const shop = o.info && o.info.shops && o.info.shops.find((s) => s.id === INTRO.shop);
  if (shop && Math.abs(shop.x0 - INTRO.shopX0) > 1) console.warn(`[intro] ${INTRO.shop} starts at x ${shop.x0}, the loading screen has it at ${INTRO.shopX0}: update INTRO`);
  const stools = putIntroStools(layerOf);
  const signs = {}, text = {};
  let state = 'idle', t0 = 0, raf = 0, scroll = 0, scrollT = 0, owned = false, release = -1;
  const swap = (key, piece) => {
    const old = signs[key];
    if (old) for (const s of old.sprites) s.layer.remove(s);
    const r = signs[key] = putIntroSign(layerOf, key, piece);
    for (const s of r.sprites) s.baseE = s.emissive === undefined ? 1 : s.emissive;
    return r;
  };
  const set = (key, t, make) => { if (text[key] !== t) { text[key] = t; swap(key, make(t)); } };
  // the corner as the loading screen leaves it (its last words), from the start (their textures warm with the rest)
  set('title', 'LISTO', () => makeIntroSign('title', 'LISTO', { sub: 'カンリョウ', color: 'cyan', color2: 'magenta' }));
  set('pct', '100%', (s) => makeIntroSign('pct', s));
  set('kana', PROMPT.kana, (s) => makeIntroSign('kana', s));
  set('brand', 'AZAHAR', () => makeIntroSign('brand'));
  const band = ledText(PROMPT.es) + '   ·   ';
  set('band', band + 0, () => makeIntroSign('band', band + band, { scroll: 0 }));

  function frame(ms) {
    const t = ms / 1000;
    if (state === 'wait') {
      // the call to play scrolls along its band; the title breathes
      if (t - scrollT > 1 / 12) { scrollT = t; scroll = (scroll + 2) % (band.length * 6); set('band', band + scroll, () => makeIntroSign('band', band + band, { scroll })); }
      const k = 0.85 + 0.15 * Math.sin(t * 3);
      for (const s of signs.title.sprites) s.emissive = s.baseE * k;
    } else if (state === 'off') {
      // the signs stutter and go out, then they are taken down
      const u = (t - t0) / 0.6;
      const k = u >= 1 ? 0 : Math.sin(u * 60) > 0 ? 1 - u : 0.1;
      for (const r of Object.values(signs)) for (const s of r.sprites) s.emissive = s.baseE * k;
      if (u >= 1) {
        for (const r of Object.values(signs)) for (const s of r.sprites) s.layer.remove(s);
        state = 'done';
        return;
      }
    }
    raf = requestAnimationFrame(frame);
  }
  // any key, button or click (when the game has no startSeated of its own to listen for it)
  const press = (e) => {
    if (state !== 'wait' || (e && e.code === 'Escape')) return;
    if (game.bus) game.bus.emit('intro:press', {});
    else off();
  };
  let pad = 0;
  const poll = () => {
    if (state !== 'wait') return;
    const g = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    if (g.some((p) => p.buttons.some((b) => b.pressed))) { press(); return; }
    pad = requestAnimationFrame(poll);
  };
  function off() {
    if (state !== 'wait') return;
    state = 'off'; t0 = performance.now() / 1000;
    if (owned) {
      for (const t of ['keydown', 'pointerdown']) window.removeEventListener(t, press, true);
      release = t0;
    }
    if (game.bus && game.bus.off) game.bus.off('intro:press', off);
  }
  if (game.bus) game.bus.on('intro:press', off);

  return {
    stools, signs,
    get state() { return state; },
    /** the game has started: seated and waiting, the signs call to play */
    begin() {
      if (state !== 'idle') return;
      state = 'wait';
      if (typeof game.startSeated === 'function') game.startSeated({ seat: INTRO.seat, camera: 'carga', shot: INTRO.camera });
      else {
        // no seated start in this game yet: the loading screen's shot is held exactly (over what the director writes)
        // until the press, then it eases into the director's own in 1.2 s
        owned = true;
        const dir = game.director, write = dir && dir.write;
        if (write) {
          const C = INTRO.camera, cam = engine.camera, keys = Object.keys(C);
          dir.write = (...a) => {
            write(...a);
            let k = 0;
            if (release < 0) k = 1;
            else { const u = Math.min(1, (performance.now() / 1000 - release) / 1.2); k = 1 - u * u * (3 - 2 * u); if (u >= 1) { dir.write = write; return; } }
            for (const f of keys) cam[f] = cam[f] + (C[f] - cam[f]) * k;
          };
        }
        for (const t of ['keydown', 'pointerdown']) window.addEventListener(t, press, true);
        pad = requestAnimationFrame(poll);
      }
      raf = requestAnimationFrame(frame);
    },
    off,
    remove() { off(); cancelAnimationFrame(raf); cancelAnimationFrame(pad); },
  };
}
