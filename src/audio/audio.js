// AZAHAR audio - public API. Everything you hear is synthesised here with the Web Audio API: no audio files.
//
//   import { createAudio } from './audio/audio.js';
//   const audio = createAudio({ seed: 7 });            // cheap, touches nothing
//   button.onclick = () => audio.start();              // must run inside a user gesture (click / key / touch)
//   // every frame:
//   audio.setListener(player.x); audio.setRain(0.8); audio.setShelter(underAwning ? 1 : 0);
//   audio.update(dt, time);
//   // things in the street:
//   const sign = audio.addEmitter({ type: 'neon', x: 420, radius: 220, gain: 1 });   sign.x = 430; sign.remove();
//   // events:
//   audio.trigger('step', { wet: 1, run: false });  audio.trigger('thunder', { distance: 0.4 });
//
// Signal flow: sounds -> four buses (ambience, emitters, sfx, music), each with a dry path and a send to one
// shared reverb -> master volume -> gentle compressor -> ceiling at -1.2 dBFS -> output.
// The same graph can be rendered without sound card through renderOffline() (used by src/dev/audio_entry.js).
//
// Units: positions are world pixels (art pixels, the same X as the player), times are seconds, levels 0..1.

import { buildAssets } from './assets.js';
import { Engine, BUS_NAMES } from './engine.js';
import { EMITTER_TYPES } from './emitters.js';
import { ONE_SHOTS } from './sfx.js';
import { DEFAULT_BPM } from './music.js';
import { FOLEY } from './foley.js';

export { EMITTER_TYPES, ONE_SHOTS, BUS_NAMES, FOLEY };

/** Audible radius (world px) used when addEmitter() gets none, per type. */
export const DEFAULT_RADIUS = {
  neon: 230, bar: 430, guitar: 560, stall: 330, vending: 200, drone: 420, fountain: 400, alley: 320, ac: 240,
  fan: 260, car: 1100, hover: 1300, flyer: 2600, fire: 900, venue: 700, rainSurface: 420, gutter: 420, crowd: 700,
  alarm: 1600, saw: 1200, magnet: 900, winch: 700, gadget: 500,
};

/** Names accepted by setBusVolume(): the four buses plus the sub-layers of the ambience and of the music. */
export const TRIM_NAMES = ['ambience', 'emitters', 'sfx', 'music', 'ui', 'rain', 'city', 'wind', 'pad', 'sub', 'keys', 'bed'];

/** Fields of an emitter a script may set (setEmitter) - the live game assigns them directly. */
const EMITTER_FIELDS = ['x', 'y', 'z', 'gain', 'enabled', 'radius', 'muffle', 'intensity', 'vx', 'speed', 'stopped', 'room', 'kind', 'model', 'surface', 'electric'];

/** Methods a renderOffline() script may call. */
const SCRIPTABLE = ['setListener', 'setMuted', 'setVolume', 'setRain', 'setShelter', 'setMusic', 'setBusVolume', 'trigger', 'setSpace',
  'setTimeScale', 'setWind', 'setStorm', 'setVenue'];

/**
 * A positional sound source in the street. The fields below are live: assign to them at any time (every frame
 * is fine), the engine smooths all changes.
 * @typedef {Object} Emitter
 * @property {string} type       one of EMITTER_TYPES: 'neon' | 'bar' | 'guitar' | 'stall' | 'vending' | 'drone' |
 *                               'fountain' | 'alley' | 'ac'
 * @property {number} x          world X in px
 * @property {number} radius     distance (px) at which it becomes inaudible; the falloff inside is smooth
 * @property {number} gain       level, 1 = designed level (0..4)
 * @property {boolean} enabled   false = fades out (and frees its voice) until re-enabled
 * @property {number} [muffle]   'bar' only: 1 = heard through the closed door (default), 0 = door open
 * @property {number} [y]        world Y in px (default: the listener's height)
 * @property {number} [z]        depth of its plane (default: the listener's plane)
 * @property {string|null} [room]  id of the room it is in (heard through the walls from outside it)
 * @property {number} [intensity]  fire, crowd, saw, magnet, winch, gadget: how much (0..1)
 * @property {number} [vx]       world px/s along x (cars, hover cars, flyers: Doppler)
 * @property {number} [speed]    cars: speed, px/s (engine pitch)
 * @property {boolean} [stopped] cars: stopped for good (the tyres fall silent)
 * @property {string} [kind]     venue: 'club' | 'bar' | 'arcade' | 'pachinko' | 'noodle' | 'shop' | 'laundry' | 'garage' | 'hotel'
 * @property {string} [model]    car: 'sedan' | 'truck' | 'kei' | 'coupe' | 'taxi' | 'moto' | 'wagon' | 'van'
 * @property {string} [surface]  rainSurface: 'metal' | 'glass' | 'tarp'
 * @property {() => void} remove removes the emitter for good (it fades out first)
 */

/**
 * @typedef {Object} EmitterOptions
 * @property {string} type
 * @property {number} [x=0]
 * @property {number} [radius]        default: DEFAULT_RADIUS[type]
 * @property {number} [gain=1]
 * @property {boolean} [enabled=true]
 * @property {number} [muffle]        'bar' only
 * @property {string} [id]            only used by renderOffline() scripts, to address the emitter later
 */

/**
 * The game-facing state shared with the engine (the engine only reads it).
 * @typedef {Object} AudioState
 * @property {number} rain        0 dry .. 1 heavy rain
 * @property {number} shelter     0 open sky .. 1 under an awning
 * @property {number} music       0..1 level of the music bed
 * @property {boolean} muted
 * @property {number} volume      0..1 master volume (perceptual: the gain is volume squared)
 * @property {number} listenerX   world X of the listener (the camera), px
 * @property {number} listenerY   world Y of the listener (the player's height), px
 * @property {number} listenerZ   depth of the player's plane
 * @property {number} zoom        the camera's zoom (wider = things spread less across the stereo stage)
 * @property {string} space       'street' | 'room' | 'hall': which reverb
 * @property {string|null} inside id of the room the listener is in, or null (the street)
 * @property {Object<string, {door: number, open: number}>} venues  rooms seen from the street: door x, 0..1 open front
 * @property {number} timeScale   1 = normal, 0.1 = the weapon menu's slow motion
 * @property {number} wind        0..1
 * @property {boolean} storm      a storm (its own thunder comes with the lightning: no random far thunder)
 * @property {Emitter[]} emitters
 * @property {Object<string, number>} bus  trims by name (see TRIM_NAMES); missing = 1
 */

/**
 * One timed call of an offline script.
 * @typedef {Object} ScriptEntry
 * @property {number} t      time in seconds from the start of the render
 * @property {Array} call    ['methodName', ...args] with methodName one of: setListener, setMuted, setVolume,
 *                           setRain, setShelter, setMusic, setBusVolume, trigger, addEmitter (options may carry an
 *                           `id`), setEmitter (id, {x, gain, enabled, radius, muffle}), removeEmitter (id)
 */

/**
 * @typedef {Object} OfflineResult
 * @property {Float32Array} left
 * @property {Float32Array} right
 * @property {number} sampleRate
 * @property {import('./engine.js').DebugLog} [log]   only with opts.debug: every scheduled note, chord and source
 * @property {number} assetsMs   time spent computing the raw assets (0 if they were cached)
 */

/**
 * @typedef {Object} MusicInfo
 * @property {number} bpm
 * @property {number} beat      beats since the piece began (fractional; negative just before the first bar)
 * @property {number} bar       bar number, from 0 (4 beats per bar)
 * @property {string} section   'intro' | 'theme' | 'answer' | 'lift' | 'home' | 'break'
 * @property {string} chord     name of the chord sounding now, e.g. 'Fmaj9'
 */

/**
 * @typedef {Object} AzaharAudio
 * @property {() => Promise<boolean>} start
 *   Call from a user gesture. Creates (or resumes) the AudioContext, computes the sound assets (about a second,
 *   in small slices), builds the graph and fades in over 2 s. Resolves true when sound is running, false if Web
 *   Audio is unavailable (the object then stays a silent no-op). Safe to call again: later calls only make sure
 *   the context is running and return the same promise.
 * @property {boolean} started           true once the graph exists and sound is running (read-only)
 * @property {boolean} muted             current mute flag (read-only; use setMuted)
 * @property {AudioContext | null} context   the live context, null before start() (read-only)
 * @property {AudioState} state          the live state object (read-only view for debugging / HUDs)
 * @property {(sampleRate?: number) => Promise<void>} prepare
 *   Optional: computes the sound assets ahead of the first gesture (e.g. behind the title screen), so start()
 *   becomes instant. Does not touch any AudioContext. start() then asks for a context at the same sample rate.
 * @property {(dt?: number, time?: number) => void} update
 *   Call once per frame: smooths parameters and schedules upcoming events (music notes, drips, crackles...)
 *   about 0.3 s ahead of the audio clock. Cheap. (If the game stops calling it, an internal timer keeps the
 *   music alive.)
 * @property {(x: number) => void} setListener    world X of the player, px
 * @property {(flag: boolean) => void} setMuted   click-free mute; the context is suspended while muted
 * @property {(v: number) => void} setVolume      master volume 0..1
 * @property {(v: number) => void} setRain        0 = dry night, 1 = heavy rain (near patter + far wash + drips)
 * @property {(v: number) => void} setShelter     1 = under an awning: muffled rain, patter on fabric, more drips
 * @property {(v: number) => void} setMusic       level of the music bed, 0 = ambience only
 * @property {(name: string, v: number) => void} setBusVolume
 *   Trim (0..2, default 1) of a bus or layer: 'ambience' | 'emitters' | 'sfx' | 'music' | 'rain' | 'city' |
 *   'pad' | 'sub' | 'keys' | 'bed'. For an options menu ("music" / "effects" sliders) and for debugging.
 * @property {(options: EmitterOptions) => Emitter} addEmitter
 *   Adds a positional emitter. May be called before start(). Its voice only exists (and costs CPU) while the
 *   listener is inside its radius. A 'guitar' emitter plays the street guitarist's part of the music, in time
 *   and in key with the bed, whatever the music level.
 * @property {(name: string, opts?: Object) => boolean} trigger
 *   Plays a one-shot (ignored, returning false, before start() or while muted / suspended):
 *     'step'       { wet = 1 (0 dry .. 1 puddle), run = false }   one footstep; call it on each foot contact
 *     'thunder'    { distance = 0.5 (0 overhead .. 1 far), delay } trigger it WITH the lightning flash: the
 *                                         sound follows after 0.15 + 2.2 * distance seconds (or `delay`)
 *     'train'      { dir = 1 }           distant elevated train, about 8.5 s
 *     'scooter'    { dir = 1 | -1 }      electric scooter passing with Doppler, about 4.2 s (1 = left to right)
 *     'talk'       { pitch = 1 }         one speech blip per dialogue character (0.7 deep .. 1.5 high)
 *     'ui'         { kind = 'tick' | 'confirm' | 'back' }
 *     'flashlight' { on = true }
 *     'meow'       { pitch = 1 }
 *     'door'       { creak = true }
 *   Every sound also takes `gain` (0..4) and either `x` (world px: panned and attenuated like an emitter, with
 *   optional `radius`, default 900) or `pan` (-1..1).
 * @property {() => MusicInfo | null} musicInfo
 *   Where the music is right now (for lights that breathe with the bar, debug HUDs...). null before start().
 * @property {() => {running: boolean, contextState: string, sources: number, time: number, sampleRate: number, assetsMs: number}} stats
 *   Diagnostics: `sources` is the number of source nodes currently scheduled or sounding.
 * @property {(seconds: number, script?: ScriptEntry[], opts?: {sampleRate?: number, debug?: boolean}) => Promise<OfflineResult>} renderOffline
 *   Renders the SAME graph on an OfflineAudioContext, starting from the current settings and emitters of this
 *   object, applying the timed script. Deterministic for a given seed. Needs no gesture.
 * @property {() => void} dispose   stops everything, closes the context (if it was created here), removes listeners
 */

const clamp01 = (v) => (v > 0 ? (v < 1 ? +v : 1) : 0);

/** @returns {AudioState} */
function makeState() {
  return {
    rain: 0.7, shelter: 0, music: 0.8, muted: false, volume: 1, listenerX: 0, listenerY: 30, listenerZ: 0, zoom: 1,
    space: 'street', inside: null, venues: {}, timeScale: 1, wind: 0.1, storm: false, emitters: [], bus: {},
  };
}

/**
 * Creates an emitter object bound to a state.
 * @param {AudioState} state @param {EmitterOptions} o
 * @returns {Emitter}
 */
function makeEmitter(state, o) {
  const type = String(o && o.type);
  const known = EMITTER_TYPES.indexOf(type) >= 0;
  if (!known && typeof console !== 'undefined') console.warn('[audio] unknown emitter type: ' + type);
  /** @type {any} */
  const em = {
    type,
    x: +o.x || 0,
    radius: o.radius > 0 ? +o.radius : (DEFAULT_RADIUS[type] || 300),
    gain: o.gain === undefined ? 1 : +o.gain,
    enabled: o.enabled !== false,
    _removed: false,
    _voice: null,
    remove() {
      em._removed = true;
      // with a sounding voice the engine fades it out and then drops the emitter; otherwise drop it now
      if (!em._voice) {
        const i = state.emitters.indexOf(em);
        if (i >= 0) state.emitters.splice(i, 1);
      }
    },
  };
  if (o.muffle !== undefined) em.muffle = +o.muffle;
  for (const k of EMITTER_FIELDS) if (o[k] !== undefined && !(k in em)) em[k] = o[k];
  if (known) state.emitters.push(em);
  return em;
}

/**
 * The setters shared by the live object and by offline renders.
 * @param {AudioState} state
 * @param {() => (Engine | null)} engine
 */
function makeControls(state, engine) {
  return {
    setListener(x, y, z, zoom) {
      if (Number.isFinite(+x)) state.listenerX = +x;
      if (y !== undefined && Number.isFinite(+y)) state.listenerY = +y;
      if (z !== undefined && Number.isFinite(+z)) state.listenerZ = +z;
      if (zoom > 0) state.zoom = +zoom;
    },
    setSpace(name, inside) { state.space = name || 'street'; state.inside = inside === undefined ? null : inside; },
    setTimeScale(v) { state.timeScale = Math.max(0.05, Math.min(1, +v || 1)); },
    setWind(v) { state.wind = clamp01(v); },
    setStorm(flag) { state.storm = !!flag; },
    setVenue(id, o) { if (o === null) delete state.venues[id]; else state.venues[id] = { door: +o.door || 0, open: clamp01(o.open || 0) }; },
    setMuted(flag) { state.muted = !!flag; },
    setVolume(v) { state.volume = clamp01(v); },
    setRain(v) { state.rain = clamp01(v); },
    setShelter(v) { state.shelter = clamp01(v); },
    setMusic(v) { state.music = clamp01(v); },
    setBusVolume(name, v) {
      if (TRIM_NAMES.indexOf(name) >= 0) state.bus[name] = Math.max(0, Math.min(2, +v || 0));
    },
    addEmitter(o) { return makeEmitter(state, o); },
    trigger(name, opts) {
      const e = engine();
      if (!e || !e.started || state.muted || !e.canSchedule()) return false;
      if (FOLEY.indexOf(name) >= 0) return e.foley.trigger(name, opts);
      return e.sfx.trigger(name, opts);
    },
  };
}

/**
 * Creates the audio object. Nothing happens (no AudioContext, no computation) until start().
 * @param {Object} [opts]
 * @param {number} [opts.seed=1]          seed of all randomness (music, textures, timing)
 * @param {AudioContext} [opts.context]   use this context instead of creating one (it is then never
 *                                        suspended / closed here)
 * @param {number} [opts.panWidth=180]    half-width of the stereo stage in world px: a source this far to the
 *                                        side of the listener is panned about 64 %
 * @param {number} [opts.bpm=70]          tempo of the music (66..74 suits the piece)
 * @returns {AzaharAudio}
 */
export function createAudio(opts = {}) {
  const seed = (Number.isFinite(+opts.seed) ? +opts.seed : 1) >>> 0;
  const panWidth = opts.panWidth > 0 ? +opts.panWidth : 180;
  const bpm = opts.bpm > 0 ? Math.max(40, Math.min(120, +opts.bpm)) : DEFAULT_BPM;
  const state = makeState();
  const hasDoc = typeof document !== 'undefined';
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  /** @type {AudioContext | null} */
  let ctx = null;
  let ownsContext = false;
  /** @type {Engine | null} */
  let engine = null;
  /** @type {Promise<boolean> | null} */
  let startPromise = null;
  let started = false;
  let disposed = false;
  let preparedRate = 0;
  let assetsMs = 0;
  let mutedSince = -1;
  let lastUpdate = 0;
  let timer = 0;

  const controls = makeControls(state, () => engine);
  const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
  const quiet = (p) => { if (p && typeof p.catch === 'function') p.catch(() => {}); };

  /** Should the context be producing sound right now? */
  function wantRunning() {
    if (disposed || !ctx) return false;
    if (hasDoc && document.hidden) return false;
    if (state.muted && mutedSince >= 0 && clock() - mutedSince > 700) return false;
    return true;
  }

  /** Suspends / resumes the context to match wantRunning(). A context supplied by the host is only ever resumed. */
  function syncContext() {
    if (!ctx || ctx.state === 'closed') return;
    const want = wantRunning();
    try {
      if (want && ctx.state !== 'running') quiet(ctx.resume());
      else if (!want && ownsContext && ctx.state === 'running') quiet(ctx.suspend());
    } catch (err) { /* nothing to do */ }
  }

  function tick() {
    lastUpdate = clock();
    if (!engine || !ctx) return;
    if (state.muted) {
      if (mutedSince < 0) mutedSince = lastUpdate;
    } else mutedSince = -1;
    syncContext();
    if (ctx.state === 'running') engine.tick();
  }

  const onVisibility = () => syncContext();
  // browsers may leave the context interrupted (phone call, tab discarded...): any gesture brings it back
  const onGesture = () => { if (ctx && ctx.state !== 'running' && wantRunning()) quiet(ctx.resume()); };

  function listen(on) {
    if (!hasDoc) return;
    const f = on ? 'addEventListener' : 'removeEventListener';
    document[f]('visibilitychange', onVisibility);
    for (const type of ['pointerdown', 'keydown', 'touchend']) document[f](type, onGesture, on ? { passive: true, capture: true } : { capture: true });
  }

  function start() {
    if (disposed) return Promise.resolve(false);
    if (startPromise) {
      // called again (e.g. on every click): just make sure sound is flowing
      if (ctx && ctx.state !== 'running' && wantRunning()) quiet(ctx.resume());
      return startPromise;
    }
    const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!opts.context && !AC) {
      startPromise = Promise.resolve(false);
      return startPromise;
    }
    try {
      // ---- everything in this block runs synchronously inside the user gesture (required by mobile Safari)
      if (opts.context) ctx = opts.context;
      else {
        ownsContext = true;
        if (preparedRate) {
          try { ctx = new AC({ sampleRate: preparedRate, latencyHint: 'interactive' }); } catch (err) { ctx = null; }
        }
        if (!ctx) {
          try { ctx = new AC({ latencyHint: 'interactive' }); } catch (err) { ctx = new AC(); }
        }
      }
      if (ctx.state !== 'running') quiet(ctx.resume());
      // one silent sample: unlocks audio output on iOS
      const unlock = ctx.createBufferSource();
      unlock.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      unlock.connect(ctx.destination);
      unlock.start(0);
      unlock.onended = () => unlock.disconnect();
    } catch (err) {
      if (typeof console !== 'undefined') console.warn('[audio] could not start Web Audio:', err);
      ctx = null;
      startPromise = Promise.resolve(false);
      return startPromise;
    }
    const context = ctx;
    startPromise = (async () => {
      const assets = await buildAssets(context.sampleRate, seed, pause);
      if (disposed) return false;
      assetsMs = assets.buildMs;
      engine = new Engine(context, assets, state, { seed, panWidth, bpm });
      engine.start(context.currentTime + 0.06);
      started = true;
      listen(true);
      lastUpdate = clock();
      // keeps the scheduler alive if the game loop stalls or forgets update()
      timer = setInterval(() => { if (clock() - lastUpdate > 180) tick(); }, 100);
      syncContext();
      return true;
    })().catch((err) => {
      if (typeof console !== 'undefined') console.warn('[audio] start failed:', err);
      return false;
    });
    return startPromise;
  }

  function prepare(sampleRate) {
    const rate = sampleRate > 0 ? +sampleRate : 48000;
    if (!ctx) preparedRate = rate;
    return buildAssets(rate, seed, pause).then(() => {});
  }

  function musicInfo() {
    if (!engine || !ctx) return null;
    const m = engine.music;
    const beat = (engine.now() - m.t0) / m.spb;
    return { bpm: m.bpm, beat, bar: Math.floor(beat / 4), section: m.curSection, chord: m.curChord };
  }

  function stats() {
    return {
      running: !!ctx && ctx.state === 'running',
      contextState: ctx ? ctx.state : 'none',
      sources: engine ? engine.liveSources : 0,
      voices: engine ? engine.pool.count() : 0,
      emitters: engine ? engine.emitters.sounding : 0,
      refused: engine ? engine.pool.refused : 0,
      time: ctx ? ctx.currentTime : 0,
      sampleRate: ctx ? ctx.sampleRate : 0,
      assetsMs,
    };
  }

  async function renderOffline(seconds, script, o = {}) {
    const OAC = typeof window !== 'undefined' ? (window.OfflineAudioContext || window.webkitOfflineAudioContext) : null;
    if (!OAC) throw new Error('OfflineAudioContext is not available');
    const sampleRate = o.sampleRate > 0 ? +o.sampleRate : 48000;
    const dur = Math.max(0.1, +seconds || 1);
    const octx = new OAC(2, Math.ceil(dur * sampleRate), sampleRate);
    const t0 = clock();
    const assets = await buildAssets(sampleRate, seed);
    const spent = clock() - t0 > 2 ? assets.buildMs : 0;

    // a private copy of the current settings and emitters
    /** @type {AudioState} */
    const st = Object.assign(makeState(), {
      rain: state.rain, shelter: state.shelter, music: state.music, muted: state.muted, volume: state.volume,
      listenerX: state.listenerX, listenerY: state.listenerY, listenerZ: state.listenerZ, zoom: state.zoom, space: state.space,
      inside: state.inside, venues: Object.assign({}, state.venues), timeScale: state.timeScale, wind: state.wind, storm: state.storm,
      emitters: [], bus: Object.assign({}, state.bus),
    });
    if (!o.fresh) for (const em of state.emitters) if (!em._removed) makeEmitter(st, em);
    /** @type {Engine | null} */
    let off = null;
    const api = makeControls(st, () => off);
    off = new Engine(octx, assets, st, { seed, offline: true, debug: !!o.debug, panWidth, bpm });

    const named = new Map();
    const apply = (call) => {
      if (!Array.isArray(call)) return;
      const name = call[0];
      const a = call[1];
      if (name === 'addEmitter') {
        const em = api.addEmitter(a || {});
        if (a && a.id !== undefined) named.set(a.id, em);
      } else if (name === 'setEmitter') {
        const em = named.get(a);
        const set = call[2] || {};
        if (em) for (const k of EMITTER_FIELDS) if (set[k] !== undefined) em[k] = set[k];
      } else if (name === 'removeEmitter') {
        const em = named.get(a);
        if (em) em.remove();
        named.delete(a);
      } else if (SCRIPTABLE.indexOf(name) >= 0) api[name](...call.slice(1));
      else if (typeof console !== 'undefined') console.warn('[audio] renderOffline: unknown call ' + name);
    };
    const entries = (script || []).map((e, i) => ({ t: Math.max(0, +e.t || 0), call: e.call, i }));
    entries.sort((p, q) => p.t - q.t || p.i - q.i);

    // virtual time: the engine is ticked 30 times per (virtual) second, exactly as update() does live, and
    // every node / automation event is scheduled before the rendering starts
    let i = 0;
    while (i < entries.length && entries[i].t <= 0) apply(entries[i++].call);
    off.start(0);
    const step = 1 / 30;
    for (let k = 1; k * step < dur; k++) {
      const t = k * step;
      while (i < entries.length && entries[i].t <= t) {
        off.vnow = entries[i].t;
        apply(entries[i++].call);
      }
      off.vnow = t;
      off.tick();
    }
    const rendered = await new Promise((resolve, reject) => {
      octx.oncomplete = (ev) => resolve(ev.renderedBuffer);
      const p = octx.startRendering();
      if (p && typeof p.then === 'function') p.then(resolve, reject);
    });
    /** @type {OfflineResult} */
    const result = {
      left: rendered.getChannelData(0),
      right: rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : rendered.getChannelData(0),
      sampleRate,
      assetsMs: spent,
    };
    if (off.log) result.log = off.log;
    return result;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    started = false;
    if (timer) clearInterval(timer);
    listen(false);
    if (ctx && ownsContext && ctx.state !== 'closed') {
      try { quiet(ctx.close()); } catch (err) { /* already closed */ }
    } else if (engine) {
      // a borrowed context: silence our part of the graph
      try { engine.mix.disconnect(); } catch (err) { /* gone */ }
    }
    engine = null;
  }

  return {
    start,
    prepare,
    get started() { return started; },
    get muted() { return state.muted; },
    get context() { return ctx; },
    get state() { return state; },
    update() { tick(); },
    setListener: controls.setListener,
    setMuted(flag) {
      controls.setMuted(flag);
      if (!state.muted) {
        mutedSince = -1;
        syncContext();
      }
    },
    setVolume: controls.setVolume,
    setRain: controls.setRain,
    setShelter: controls.setShelter,
    setMusic: controls.setMusic,
    setBusVolume: controls.setBusVolume,
    setSpace: controls.setSpace,
    setTimeScale: controls.setTimeScale,
    setWind: controls.setWind,
    setStorm: controls.setStorm,
    setVenue: controls.setVenue,
    /** Ducks the bed for a moment (0..1 depth). */
    duck(depth, hold, release) { if (engine && engine.started) engine.duck(depth, hold, release); },
    addEmitter: controls.addEmitter,
    trigger: controls.trigger,
    musicInfo,
    stats,
    renderOffline,
    dispose,
  };
}
