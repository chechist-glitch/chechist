// AZAHAR ui - the OPTIONS MENU: Esc opens and closes it over the running game; every change applies at once (the
// street keeps moving behind it, so the change shows live while a control moves). The game hears no key, click or
// wheel while it is open. Tabs: Pantalla, Imagen, Cámara, Clima, Sonido; each has its own "back to the defaults". Saved
// in the browser (localStorage) and applied again at the next load.
//
//   const options = createOptions(engine, game, { display });   // applies the saved settings now (before the GPU
//                                                                 // warm-up); display: src/engine/display.js
//   options.listen();                               // Esc opens / closes it (call once the loading screen is gone)
//   options.values                                   // { key: value } live; options.set(key, v); options.open()
//
// What each control drives (the defaults are the street's own values when the menu is created):
//   PANTALLA format, internal resolution, upscaler, sharpness: display.set (src/engine/display.js, Rendimiento);
//            full screen (display.toggleFullscreen); quality (engine.setQuality) and automatic quality
//            (engine.autoQuality: it lowers the internal resolution to keep the frame rate)
//            look         engine.setLook (Óptica's looks, src/engine/looks.js) and Noir (a clean look without colour)
//            bloom, glints, grain, chroma (aberration), saturation, contrast, vignette    engine.post
//   CÁMARA   the director's own settings (DIRECTOR_OPTIONS of src/game/director.js, read and written live through
//            director.get / set): mode (Fija, Operador, A mano corriendo), distance (zoom; its field of view in
//            degrees beside it), fisheye, height, pitch, vertical framing, orbit, orbit into the run, follow speed,
//            sight lead, handheld, camera hits, shake, slow motion; and the dutch angle at rest (DIRECTOR_TUNING)
//            blur         post.dof (strength), bokehSize, bokeh amount (bokehThreshold), nearBokeh (in front),
//                         tilt (the fall-off towards the top), bokehShape
//   CLIMA    weather preset, rain, wind, fog (0 .. max); the hour 21:00 .. 06:00 (sky, ambient, haze colours)
//   SONIDO   volume, mute, and the volume of each group: ambience (the street's bed and its emitters), effects, music,
//            interface - the synthesised sound of the game (src/audio; o.audio from src/audio/game.js, else one made here
//            and started at the first click or key) and the whistle of the bullets (game.weapon.volume, when the
//            weapon plays it itself)

import { createAudio } from '../audio/audio.js';
import * as DIRECTOR from '../game/director.js';
import { FORMATS, HEIGHTS, UPSCALERS } from '../engine/display.js';

const KEY = 'azahar.options.v1';
const FOG_MAX = 0.009;

/** finish presets when the engine has no looks of its own (and Noir) */
const OWN_LOOKS = {
  natural: null,
  noir: { saturation: 0.12, contrast: 1.3, shadowTint: [0, 0, 0], highTint: [0, 0, 0], lift: [0.002, 0.002, 0.002], grain: 0.06 },
};
/** weather presets: rain, wind, fog (0..1 of the slider), lightning */
const WEATHER = {
  clear: { rain: 0, wind: 0.05, fog: 0.15, storm: false },
  drizzle: { rain: 0.14, wind: 0.06, fog: 0.3, storm: false },
  rain: { rain: 0.32, wind: 0.1, fog: 0.33, storm: false },
  storm: { rain: 0.9, wind: 0.4, fog: 0.42, storm: true },
  fog: { rain: 0.04, wind: 0.02, fog: 0.85, storm: false },
};
/** the hour: colours of the sky, the ambient light and the haze as multipliers of the street's night */
const HOURS = [
  { h: 21, sky: [2.2, 1.6, 1.4], hor: [3.2, 1.6, 1.0], glow: [1.6, 1.2, 0.9], amb: [2.0, 1.6, 1.3], fog: [1.6, 1.1, 1.0] },
  { h: 24, sky: [1, 1, 1], hor: [1, 1, 1], glow: [1, 1, 1], amb: [1, 1, 1], fog: [1, 1, 1] },
  { h: 27, sky: [0.5, 0.5, 0.6], hor: [0.45, 0.45, 0.55], glow: [0.5, 0.5, 0.6], amb: [0.55, 0.55, 0.65], fog: [0.6, 0.6, 0.7] },
  { h: 30, sky: [2.4, 2.8, 3.2], hor: [2.6, 2.4, 2.8], glow: [1.2, 1.3, 1.6], amb: [2.4, 2.6, 3.0], fog: [2.0, 2.2, 2.6] },
];
/** the director's settings in the camera tab, by section; short labels (the full name is the row's tooltip) */
const CAM_GROUPS = [['モード', 'Modo', ['preset', 'mode']], ['構図', 'Encuadre', ['zoom', 'fisheye', 'y', 'pitch', 'shiftY', 'orbitBase']],
  ['追従', 'Seguimiento', ['followFreq', 'sightLead', 'orbit', 'handheld']], ['効果', 'Efectos', ['hitScale', 'shakePx', 'slowMo']]];
const CAM_LABELS = { preset: 'Cámara predefinida', mode: 'Cámara', zoom: 'Distancia', fisheye: 'Ojo de pez', y: 'Altura', pitch: 'Inclinación', shiftY: 'Encuadre vertical',
  orbitBase: 'Órbita', orbit: 'Órbita al correr', followFreq: 'Rapidez del seguimiento', sightLead: 'Sigue a la mira', handheld: 'Cámara al hombro',
  hitScale: 'Golpes de cámara', shakePx: 'Temblor', slowMo: 'Cámara lenta' };

/**
 * @param {Object} engine  createEngine(...)
 * @param {Object} game    createGame(...) (director, player, rooms, cameraHit)
 * @param {{storage?: boolean, display?: Object}} [o]  storage: false neither reads nor saves the settings;
 *        display: attachDisplay(...) (src/engine/display.js); without it there is no Pantalla tab
 */
export function createOptions(engine, game, o = {}) {
  const post = engine.post, scene = engine.scene, dir = game.director || null, tune = dir && dir.tune;
  const looks = engine.looks && engine.setLook ? engine.looks : null, display = o.display || null;
  const camOpts = dir && dir.get && dir.set ? (DIRECTOR.DIRECTOR_OPTIONS || []).filter((q) => q.key !== 'fov') : [];
  const T0 = { dutch: tune ? tune.dutch : 1.8 };
  const base = {
    post: { ...post, shadowTint: (post.shadowTint || [0, 0, 0]).slice(), highTint: (post.highTint || [0, 0, 0]).slice(), lift: (post.lift || [0, 0, 0]).slice() },
    sky: { top: scene.sky.top.slice(), horizon: scene.sky.horizon.slice(), glow: scene.sky.glow.slice() },
    amb: { sky: scene.ambient.sky.slice(), ground: scene.ambient.ground.slice() }, fog: scene.fog.color.slice(),
  };
  const fogV = Math.sqrt(Math.max(0, scene.fog.density || 0) / FOG_MAX);
  const DEFAULTS = {
    quality: (engine.quality && engine.quality.name) || 'high', look: looks ? (engine.look || 'cine') : 'natural',
    bloom: post.bloom ?? 0.5, glints: post.glints ?? 1, grain: post.grain ?? 0.03, chroma: post.chroma ?? 0.45,
    saturation: post.saturation ?? 1, contrast: post.contrast ?? 1, vignette: post.vignette ?? 0.4,
    camDutch: T0.dutch ?? 1.8,
    blur: post.dof ?? 1, bokehSize: post.bokehSize ?? 1.3, bokeh: 1 - ((post.bokehThreshold ?? 0.6) - 0.15) / 0.8,
    nearBokeh: post.nearBokeh ?? 4, tilt: post.tilt ?? 0.01, shape: post.bokehShape || 'square',
    weather: 'rain', rain: scene.rain.intensity ?? 0.32, wind: scene.rain.wind ?? 0.1, fog: fogV, hour: 24,
    volume: 0.7, music: 0.6, mute: false, sndAmbience: 1, sndSfx: 1, sndUi: 1,
  };
  for (const q of camOpts) DEFAULTS['cam:' + q.key] = dir.get(q.key);
  if (display) {
    const d = display.values;
    Object.assign(DEFAULTS, { dispFormat: d.format, dispHeight: d.height, dispUpscaler: d.upscaler, dispSharpness: d.sharpness });
  }
  // the game turns automatic quality on when it starts (play_entry, after this): on by default, the saved choice is put
  // back in listen()
  if ('autoQuality' in engine) DEFAULTS.autoQuality = true;
  DEFAULTS.traced = true;                        // ray tracing: always on (ssr.js, renderer.js), shown as such
  const values = { ...DEFAULTS };
  if (o.storage !== false) {
    try { Object.assign(values, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* no storage here */ }
  }
  // the sound: the game's (o.audio: src/audio/game.js drives its listener, rain and space), else our own
  const ownAudio = !o.audio;
  let storm = values.weather === 'storm', bolt = 0, boltT = 6, thunderT = -1, audio = o.audio || null, root = null, isOpen = false, raf = 0, last = 0;
  let tab = o.display ? 'pantalla' : 'imagen', listening = false;

  // ---- applying a value
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const mul3 = (a, m) => [a[0] * m[0], a[1] * m[1], a[2] * m[2]];
  function hourColors(hh) {
    let i = 0;
    while (i < HOURS.length - 2 && hh > HOURS[i + 1].h) i++;
    const A = HOURS[i], B = HOURS[i + 1], k = Math.max(0, Math.min(1, (hh - A.h) / (B.h - A.h)));
    const m = (f) => lerp3(A[f], B[f], k);
    return { top: mul3(base.sky.top, m('sky')), horizon: mul3(base.sky.horizon, m('hor')), glow: mul3(base.sky.glow, m('glow')),
      sky: mul3(base.amb.sky, m('amb')), ground: mul3(base.amb.ground, m('amb')), fog: mul3(base.fog, m('fog')) };
  }
  function applyHour(hh) {
    const c = hourColors(hh);
    scene.sky.top = c.top; scene.sky.horizon = c.horizon; scene.sky.glow = c.glow;
    scene.ambient.sky = c.sky; scene.ambient.ground = c.ground; scene.fog.color = c.fog;
  }
  function applyLook(name) {
    // Óptica's looks set grain, vignette, aberration, LUT, halation; Noir is the clean one without colour
    if (looks) engine.setLook(looks[name] ? name : 'limpio');
    const L = OWN_LOOKS[name] || null;
    for (const k of ['shadowTint', 'highTint', 'lift']) post[k] = (L && L[k] ? L[k] : base.post[k]).slice();
    values.saturation = L ? L.saturation : base.post.saturation ?? 1;
    values.contrast = L ? L.contrast : base.post.contrast ?? 1;
    values.grain = L ? L.grain : post.grain ?? 0.03;
    values.vignette = post.vignette ?? values.vignette; values.chroma = post.chroma ?? values.chroma;
    for (const k of ['saturation', 'contrast', 'grain']) apply(k, values[k], true);
  }
  function apply(key, v, quiet) {
    values[key] = v;
    // the director's settings, live (the lens ones re-reserve their margins by themselves)
    if (key.startsWith('cam:')) { dir.set(key.slice(4), v); if (!quiet) { save(); refresh(); } return; }
    switch (key) {
      case 'quality': if (engine.setQuality && (!engine.quality || engine.quality.name !== v)) engine.setQuality(v); break;
      case 'autoQuality': if (listening) engine.autoQuality = !!v; break;
      case 'traced': values.traced = true; post.reflectionsTraced = post.reflectionsTraced || 1.3; post.tracedShadows = 1; break;
      case 'dispFormat': if (display) display.set({ format: v }); break;
      case 'dispHeight': if (display) display.set({ height: v }); break;
      case 'dispUpscaler': if (display) display.set({ upscaler: v }); break;
      case 'dispSharpness': if (display) display.set({ sharpness: v }); break;
      case 'look': applyLook(v); break;
      case 'bloom': post.bloom = v; break;
      case 'glints': post.glints = v; break;
      case 'grain': post.grain = v; break;
      case 'chroma': post.chroma = v; break;
      case 'saturation': post.saturation = v; break;
      case 'contrast': post.contrast = v; break;
      case 'vignette': post.vignette = v; break;
      case 'camDutch': if (tune) tune.dutch = v; break;
      case 'blur': post.dof = v; break;
      case 'bokehSize': post.bokehSize = v; break;
      case 'bokeh': post.bokehThreshold = 0.95 - 0.8 * v; break;
      case 'nearBokeh': post.nearBokeh = v; break;
      case 'tilt': post.tilt = v; break;
      case 'shape': post.bokehShape = v; break;
      case 'weather': {
        const W = WEATHER[v];
        if (W) { storm = W.storm; for (const k of ['rain', 'wind', 'fog']) apply(k, W[k], true); }
        break;
      }
      case 'rain': scene.rain.intensity = v; break;
      case 'wind': scene.rain.wind = v; break;
      case 'fog': scene.fog.density = FOG_MAX * v * v; break;
      case 'hour': applyHour(v); break;
      case 'volume': if (audio) audio.setVolume(v); flyby(); break;
      case 'music': if (audio) audio.setMusic(v); break;
      case 'mute': if (audio) audio.setMuted(v); flyby(); break;
      case 'sndAmbience': if (audio) { audio.setBusVolume('ambience', v); audio.setBusVolume('emitters', v); } break;
      case 'sndSfx': if (audio) audio.setBusVolume('sfx', v); flyby(); break;
      case 'sndUi': if (audio) audio.setBusVolume('ui', v); break;
      default: break;
    }
    if (!quiet) { save(); refresh(); }
  }
  // the bullets' whistle has its own Web Audio (weapon.js): it follows the volume and the mute
  function flyby() { if (game.weapon && 'volume' in game.weapon) game.weapon.volume = (values.volume ?? 0.7) * (values.sndSfx ?? 1) * (values.mute ? 0 : 1); }
  function save() {
    if (o.storage === false) return;
    try { localStorage.setItem(KEY, JSON.stringify(values)); } catch (e) { /* no storage here */ }
  }
  // the saved settings, now: the presets first (look, camera mode), then every value saved wins over them
  const saved = { ...values };
  if (looks && !looks[saved.look] && saved.look !== 'noir') saved.look = DEFAULTS.look;
  apply('look', saved.look, true);
  if ('cam:mode' in DEFAULTS) apply('cam:mode', saved['cam:mode'], true);
  for (const k of Object.keys(saved)) if (k in DEFAULTS && k !== 'look' && k !== 'weather' && k !== 'cam:mode') apply(k, saved[k], true);
  values.weather = saved.weather;
  flyby();
  storm = saved.weather === 'storm';

  // ---- every frame: the storm's lightning, the sound of the street
  function tick(ms) {
    raf = requestAnimationFrame(tick);
    const t = ms / 1000, dt = Math.min(0.1, last ? t - last : 0.016);
    last = t;
    if (storm && (boltT -= dt) <= 0) { bolt = 1; boltT = 4 + Math.random() * 9; thunderT = 0.4 + Math.random() * 1.2; }
    if (bolt > 0) {
      // two quick flashes over the sky, then the dark again (the thunder follows)
      const k = bolt > 0.75 || (bolt > 0.35 && bolt < 0.5) ? 7 : 1, c = hourColors(values.hour);
      scene.ambient.sky = mul3(c.sky, [k, k, k * 1.1]); scene.sky.glow = mul3(c.glow, [k * 0.6, k * 0.6, k * 0.7]);
      bolt = Math.max(0, bolt - dt * 2.2);
      if (bolt === 0) applyHour(values.hour);
    }
    if (thunderT > 0 && (thunderT -= dt) <= 0 && audio && audio.started) audio.trigger('thunder', { distance: 0.3 + Math.random() * 0.5 });
    if (audio && audio.started && ownAudio) {
      const p = game.player;
      audio.setListener(p ? p.x : 0);
      audio.setRain(Math.min(1, (scene.rain.intensity || 0) / 0.6));
      audio.setShelter(game.rooms && game.rooms.phase && game.rooms.phase !== 'street' ? 1 : 0);
      audio.update();
    }
  }

  // ---- the panel: tabs of sections of rows [key, label, 'range', min, max, step, format?] | [key, label, 'seg', options]
  const deg = (v) => (+v).toFixed(1) + '°';
  const LOOK_ROW = looks
    ? [...Object.keys(looks).map((k) => [k, looks[k].label || k]), ['noir', 'Noir']]
    : [['natural', 'Natural'], ['noir', 'Noir']];
  const TABS = [
    ['pantalla', '表示', 'Pantalla', [
      ['表示', 'Pantalla', display ? [
        ['dispFormat', 'Formato', 'seg', FORMATS.map((f) => [f[0], f[1]])],
        ['dispHeight', 'Resolución interna', 'seg', HEIGHTS.map((f) => [f[0], f[1]])],
        ['dispUpscaler', 'Escalado', 'seg', UPSCALERS.map((f) => [f[0], f[1]])],
        ['dispSharpness', 'Nitidez', 'range', 0, 1, 0.01],
        ['fullscreen', 'Pantalla completa', 'act', [['Entrar / salir', () => display.toggleFullscreen()]], null, null, null, 'también F11'],
      ] : []],
      ['画質', 'Calidad', [
        ['quality', 'Calidad', 'seg', [['low', 'Baja'], ['medium', 'Media'], ['high', 'Alta']]],
        ...('autoQuality' in DEFAULTS ? [['autoQuality', 'Calidad automática', 'seg', [[true, 'Sí'], [false, 'No']], null, null, null,
          'baja la resolución interna cuando hace falta para no perder fotogramas']] : []),
        ['traced', 'Trazado de rayos', 'seg', [[true, 'Encendido']], null, null, null,
          'reflejos y sombras trazados: siempre encendidos, en todas las calidades'],
      ]],
    ].filter((sec) => sec[2].length)],
    ['imagen', '画面', 'Imagen', [
      ['画質', 'Imagen', [
        ['look', 'Estilo', 'seg', LOOK_ROW],
        ['bloom', 'Resplandor', 'range', 0, 1.6, 0.01],
        ['glints', 'Destellos', 'range', 0, 2, 0.01],
        ['grain', 'Grano', 'range', 0, 0.15, 0.001],
        ['chroma', 'Aberración', 'range', 0, 1.5, 0.01],
        ['saturation', 'Saturación', 'range', 0, 1.8, 0.01],
        ['contrast', 'Contraste', 'range', 0.7, 1.5, 0.01],
        ['vignette', 'Viñeta', 'range', 0, 1, 0.01],
      ]],
    ]],
    ['camara', 'カメラ', 'Cámara', [
      ...camGroups(['Modo', 'Encuadre', 'Seguimiento']),
      ['ボケ', 'Desenfoque', [
        ['blur', 'Fuerza', 'range', 0, 2, 0.01],
        ['bokehSize', 'Tamaño del bokeh', 'range', 0.5, 3, 0.01],
        ['bokeh', 'Cantidad de bokeh', 'range', 0, 1, 0.01],
        ['nearBokeh', 'Bokeh delante', 'range', 0, 12, 0.05],
        ['tilt', 'Caída hacia arriba', 'range', 0, 0.06, 0.0005, (v) => (+v * 100).toFixed(1)],
        ['shape', 'Forma', 'seg', [['square', 'Cuadrado'], ['round', 'Redondo'], ['blades', 'Hojas']]],
      ]],
      ...camGroups(['Efectos']),
    ]],
    ['clima', '天気', 'Clima', [
      ['天気', 'Tiempo', [
        ['weather', 'Tiempo', 'seg', [['clear', 'Despejado'], ['drizzle', 'Llovizna'], ['rain', 'Lluvia'], ['storm', 'Tormenta'], ['fog', 'Niebla']]],
        ['rain', 'Lluvia', 'range', 0, 1, 0.01],
        ['wind', 'Viento', 'range', 0, 0.6, 0.01],
        ['fog', 'Niebla', 'range', 0, 1, 0.01],
      ]],
      ['時刻', 'Hora', [
        ['hour', 'Hora', 'range', 21, 30, 0.05, (v) => { const h = Math.floor(v) % 24, m = Math.round((v % 1) * 60) % 60; return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'); }],
      ]],
    ]],
    ['sonido', '音', 'Sonido', [
      ['音', 'Sonido', [
        ['volume', 'Volumen', 'range', 0, 1, 0.01],
        ['mute', 'Silencio', 'seg', [[false, 'No'], [true, 'Sí']]],
      ]],
      ['群', 'Grupos', [
        ['sndAmbience', 'Ambiente', 'range', 0, 1.5, 0.01, null, 'la calle: lluvia, ciudad, viento, tráfico, neones, locales'],
        ['sndSfx', 'Efectos', 'range', 0, 1.5, 0.01, null, 'disparos, golpes, roturas, explosiones, pasos, poderes'],
        ['music', 'Música', 'range', 0, 1, 0.01],
        ['sndUi', 'Interfaz', 'range', 0, 1.5, 0.01, null, 'menú de armas, opciones, carga'],
      ]],
    ]],
  ];
  // the director's sections (with the dutch angle among the framing); a row of its list (its full name as the
  // tooltip, its value in its own unit)
  function camGroups(names) {
    return CAM_GROUPS.filter((g) => names.includes(g[1])).map(([jp, es, keys]) => [jp, es, keys.map((k) => camOpts.find((q) => q.key === k))
      .filter(Boolean).map(camRow).concat(es === 'Encuadre' ? [['camDutch', 'Ángulo holandés', 'range', 0, 6, 0.05, deg]] : [])]).filter((g) => g[2].length);
  }
  function camRow(q) {
    const key = 'cam:' + q.key, label = CAM_LABELS[q.key] || q.name;
    if (q.type === 'select') return [key, label, 'seg', q.values, null, null, null, q.name];
    const fmt = q.key === 'zoom' ? (v) => Math.round(dir.get('fov')) + '° ×' + (+v).toFixed(2)
      : q.key === 'pitch' || q.key === 'orbitBase' || q.key === 'orbit' ? deg
      : q.key === 'y' || q.key === 'shiftY' || q.key === 'shakePx' ? (v) => Math.round(v * 10) / 10 + ' px' : null;
    return [key, label, 'range', q.min, q.max, q.step, fmt, q.name];
  }
  const keysOf = (id) => TABS.find((t) => t[0] === id)[3].flatMap((s) => s[2].map((r) => r[0]));
  const WEATHER_KEYS = ['rain', 'wind', 'fog'];
  const controls = {};
  let tabEls = {};
  function build() {
    root = document.createElement('div');
    root.className = 'azahar-options';
    root.innerHTML = `<style>
.azahar-options{position:fixed;inset:0;z-index:900;display:none;align-items:center;justify-content:flex-end;background:linear-gradient(90deg,rgba(2,1,6,0.04) 30%,rgba(2,1,6,0.7));font:13px/1.3 "MS Gothic","Consolas",monospace;color:#d8e6ff;cursor:default;user-select:none}
.azahar-options.on{display:flex}
.azahar-options .p{width:min(460px,94vw);max-height:92vh;display:flex;flex-direction:column;margin-right:2vw;background:rgba(6,3,14,0.86);border:1px solid #ff2bd6;box-shadow:0 0 14px rgba(255,43,214,0.45),inset 0 0 22px rgba(34,232,255,0.08);padding:12px 16px 10px}
.azahar-options .body{overflow:auto;flex:1;padding-right:4px;scrollbar-width:thin;scrollbar-color:#ff2bd6 transparent}
.azahar-options h1{margin:0 0 2px;font:bold 22px "MS Gothic",monospace;letter-spacing:3px;color:#ffe6fb;text-shadow:0 0 6px #ff2bd6,0 0 14px #ff2bd6}
.azahar-options .sub{color:#7ff4ff;letter-spacing:2px;font-size:11px;margin-bottom:8px;text-shadow:0 0 6px #22e8ff}
.azahar-options .tabs{display:flex;gap:4px;margin-bottom:4px;border-bottom:1px solid rgba(255,43,214,0.5)}
.azahar-options .tabs button{border:1px solid rgba(255,43,214,0.4);border-bottom:none;padding:4px 9px 3px;background:rgba(20,10,36,0.9)}
.azahar-options .tabs button.on{background:#ff2bd6;color:#07040c;border-color:#ff2bd6;box-shadow:0 0 8px #ff2bd6}
.azahar-options .tabs button i{font-style:normal;opacity:0.75;margin-right:4px}
.azahar-options h2{margin:10px 0 5px;font:bold 13px "MS Gothic",monospace;color:#22e8ff;letter-spacing:2px;border-bottom:1px solid rgba(34,232,255,0.35);padding-bottom:3px;text-shadow:0 0 6px rgba(34,232,255,0.7)}
.azahar-options h2 b{color:#ff9ae6;font-weight:normal;margin-left:8px;letter-spacing:1px}
.azahar-options .r{display:grid;grid-template-columns:136px 1fr 66px;align-items:center;gap:8px;margin:5px 0}
.azahar-options .r.s{grid-template-columns:136px 1fr}
.azahar-options .l{color:#cfd8ef}
.azahar-options .v{color:#ffb020;text-align:right;font-size:12px;text-shadow:0 0 4px rgba(255,176,32,0.6)}
.azahar-options input[type=range]{-webkit-appearance:none;appearance:none;width:100%;height:16px;background:transparent;margin:0}
.azahar-options input[type=range]::-webkit-slider-runnable-track{height:4px;background:linear-gradient(90deg,#ff2bd6,#a05bff,#22e8ff);box-shadow:0 0 6px rgba(255,43,214,0.6)}
.azahar-options input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:10px;height:16px;margin-top:-6px;background:#fff;box-shadow:0 0 8px #fff,0 0 12px #ff2bd6;border:none}
.azahar-options input[type=range]::-moz-range-track{height:4px;background:linear-gradient(90deg,#ff2bd6,#a05bff,#22e8ff)}
.azahar-options input[type=range]::-moz-range-thumb{width:10px;height:16px;background:#fff;border:none;border-radius:0;box-shadow:0 0 8px #ff2bd6}
.azahar-options .g{display:flex;flex-wrap:wrap;gap:4px}
.azahar-options button{font:12px "MS Gothic",monospace;color:#cfd8ef;background:rgba(20,10,36,0.9);border:1px solid rgba(160,91,255,0.6);padding:3px 7px;cursor:pointer}
.azahar-options button:hover{border-color:#22e8ff;color:#fff}
.azahar-options .g button.on{color:#07040c;background:#22e8ff;border-color:#22e8ff;box-shadow:0 0 8px #22e8ff}
.azahar-options .f{display:flex;justify-content:space-between;align-items:center;margin-top:10px;color:#8a7cff;font-size:11px}
.azahar-options .f button{border-color:#ff2bd6}
</style><div class="p" tabindex="-1"><h1>設定 OPCIONES</h1><div class="sub">セッテイ · se aplica al momento</div><div class="tabs"></div><div class="body"></div></div>`;
    const panel = root.querySelector('.p'), tabsEl = root.querySelector('.tabs'), body = root.querySelector('.body');
    for (const [id, jp, es, sections] of TABS) {
      const tb = document.createElement('button');
      tb.innerHTML = `<i>${jp}</i>${es}`;
      tb.addEventListener('click', () => show(id));
      tabsEl.appendChild(tb);
      const page = document.createElement('div');
      for (const [sjp, ses, rows] of sections) {
        const h = document.createElement('h2');
        h.innerHTML = `${sjp}<b>${ses}</b>`;
        page.appendChild(h);
        for (const [key, label, kind, a, b, step, fmt, tip] of rows) page.appendChild(row(key, label, kind, a, b, step, fmt, tip));
      }
      body.appendChild(page);
      tabEls[id] = { tb, page };
    }
    const f = document.createElement('div');
    f.className = 'f';
    f.innerHTML = '<span>Esc · volver al juego</span>';
    const reset = document.createElement('button');
    reset.textContent = 'Valores por defecto';
    reset.title = 'los de esta pestaña';
    reset.addEventListener('click', () => resetTab(tab));
    f.appendChild(reset);
    panel.appendChild(f);
    // nothing of what happens on the menu reaches the game under it
    for (const t of ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu', 'pointerdown', 'pointerup', 'mousemove', 'keydown', 'keyup']) {
      root.addEventListener(t, (e) => { e.stopPropagation(); if (t === 'contextmenu') e.preventDefault(); });
    }
    root.addEventListener('mousedown', (e) => { if (e.target === root) close(); });
    document.body.appendChild(root);
    show(tab);
  }
  // the menu's own little sounds (the interface group of the sound)
  let uiT = 0;
  const beep = (kind) => { if (audio && audio.trigger) audio.trigger('ui2', { kind }); };
  const uiTick = () => { const n = performance.now(); if (n - uiT > 60) { uiT = n; beep('menuTick'); } };
  function row(key, label, kind, a, b, step, fmt, tip) {
    const r = document.createElement('div');
    r.className = 'r' + (kind === 'seg' ? ' s' : '');
    r.innerHTML = `<span class="l">${label}</span>`;
    if (tip) r.title = tip;
    if (kind === 'range') {
      const inp = document.createElement('input');
      Object.assign(inp, { type: 'range', min: a, max: b, step });
      const out = document.createElement('span');
      out.className = 'v';
      inp.addEventListener('input', () => {
        apply(key, +inp.value);
        uiTick();
        if (WEATHER_KEYS.includes(key)) unset('weather', WEATHER[values.weather], WEATHER_KEYS);
      });
      r.appendChild(inp); r.appendChild(out);
      controls[key] = { set(v) { inp.value = v; out.textContent = fmt ? fmt(v) : (+v).toFixed(2); } };
    } else if (kind === 'act') {
      const g = document.createElement('div');
      g.className = 'g';
      for (const [txt, fn] of a) {
        const bt = document.createElement('button');
        bt.textContent = txt;
        bt.addEventListener('click', () => { beep('menuTick'); fn(); });
        g.appendChild(bt);
      }
      r.className = 'r s';
      r.appendChild(g);
    } else {
      const g = document.createElement('div');
      g.className = 'g';
      const btns = a.map(([val, txt]) => {
        const bt = document.createElement('button');
        bt.textContent = txt;
        bt.addEventListener('click', () => { beep('menuTick'); apply(key, val); });
        g.appendChild(bt);
        return [val, bt];
      });
      r.appendChild(g);
      controls[key] = { set(v) { for (const [val, bt] of btns) bt.classList.toggle('on', val === v); } };
    }
    return r;
  }
  function show(id) {
    if (tab !== id) beep('menuTick');
    tab = id;
    for (const [k, e] of Object.entries(tabEls)) { e.tb.classList.toggle('on', k === id); e.page.style.display = k === id ? '' : 'none'; }
    refresh();
  }
  // a slider of a preset moved by hand: the preset no longer holds
  function unset(presetKey, P, keys) {
    if (!P || !values[presetKey]) return;
    if (keys.some((k) => P[k] !== undefined && Math.abs(P[k] - values[k]) > 0.005)) {
      values[presetKey] = null;
      if (presetKey === 'weather') storm = false;
      save(); refresh();
    }
  }
  function resetTab(id) {
    const keys = keysOf(id);
    if (keys.includes('look')) apply('look', DEFAULTS.look, true);
    if (keys.includes('cam:mode')) apply('cam:mode', DEFAULTS['cam:mode'], true);
    for (const k of keys) if (k in DEFAULTS && k !== 'look' && k !== 'weather' && k !== 'cam:mode') apply(k, DEFAULTS[k], true);
    if (keys.includes('weather')) { values.weather = DEFAULTS.weather; storm = false; }
    save(); refresh();
  }
  function refresh() { if (root) for (const k of Object.keys(controls)) controls[k].set(values[k]); }

  // ---- open, close; the keys and the mouse of the game while it is open
  function open() {
    if (!root) build();
    if (isOpen) return;
    isOpen = true;
    beep('menuOpen');
    refresh();
    root.classList.add('on');
    window.dispatchEvent(new Event('blur'));        // the game lets go of what was held (fire, run...)
    root.querySelector('.p').focus();
  }
  function close() {
    if (!isOpen) return;
    isOpen = false;
    beep('menuClose');
    root.classList.remove('on');
  }
  function guard(e) {
    if (e.type === 'keydown' && e.code === 'Escape' && !e.repeat) { e.preventDefault(); e.stopPropagation(); if (isOpen) close(); else open(); return; }
    if (isOpen && !(root && root.contains(e.target))) e.stopPropagation();
  }
  // the sound starts with the first click or key (browsers allow it only then)
  function wake() {
    if (!audio) {
      audio = createAudio({ seed: 7 });
      audio.setVolume(values.volume); audio.setMusic(values.music); audio.setMuted(values.mute);
    }
    audio.start();
    window.removeEventListener('pointerdown', wake, true);
    window.removeEventListener('keydown', wake, true);
  }
  function listen() {
    if (listening) return;
    listening = true;
    // (the game has just turned it on, unless the page says auto=0: then it stays off)
    if ('autoQuality' in DEFAULTS) engine.autoQuality = !!engine.autoQuality && !!values.autoQuality;
    for (const t of ['keydown', 'keyup', 'mousedown', 'mouseup', 'wheel', 'contextmenu', 'mousemove', 'pointerdown', 'pointerup']) window.addEventListener(t, guard, true);
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('keydown', wake, true);
    if (!raf) raf = requestAnimationFrame(tick);
    // a quiet hint, a few seconds
    const hint = document.createElement('div');
    hint.textContent = 'Esc · opciones';
    hint.style.cssText = 'position:fixed;right:10px;bottom:10px;z-index:8;font:12px "MS Gothic",monospace;letter-spacing:1px;color:#ffe6fb;'
      + 'text-shadow:0 0 6px #ff2bd6;background:rgba(6,3,14,0.6);border:1px solid rgba(255,43,214,0.6);padding:3px 8px;pointer-events:none;transition:opacity 1.2s;';
    document.body.appendChild(hint);
    setTimeout(() => { hint.style.opacity = '0'; }, 6000);
    setTimeout(() => hint.remove(), 7500);
  }

  return {
    values, open, close, listen,
    get isOpen() { return isOpen; },
    get audio() { return audio; },
    set(key, v) { apply(key, v); },
    tab(id) { if (!root) build(); show(id); },
    reset(id) { resetTab(id); },
    toggle() { if (isOpen) close(); else open(); },
  };
}
