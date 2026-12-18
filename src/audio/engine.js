// AZAHAR audio - the engine: one instance per BaseAudioContext (live or offline). It owns the master chain,
// the buses, the shared reverb and noise sources, the look-ahead scheduler and the bookkeeping of sounding
// voices, and it hosts the four sound modules (ambience, music, emitters, one-shots).
//
//   everything -> bus.dry -----------------------------> mix -> fade-in -> volume -> mute
//              -> bus.wet -> pre-delay -> convolver ---> mix          -> 22 Hz high-pass -> compressor
//                                                                     -> make-up undo -> ceiling -> destination
//
// TIME: every method takes its time from engine.now(): ctx.currentTime on a live context, a virtual clock
// (engine.vnow, advanced by the offline driver) on an OfflineAudioContext. Nothing reads ctx.currentTime directly.

import { createRng } from './rng.js';
import { gain, biquadNode, panner, chain, toBuffer, Smooth, compressorMakeup, ceilingCurve, LOOKAHEAD } from './graph.js';
import { padWave, voiceWave, neonWave, humWave, rotorWave, motorWave } from './waves.js';
import { Ambience } from './ambience.js';
import { Music } from './music.js';
import { Emitters } from './emitters.js';
import { Sfx } from './sfx.js';
import { Fx } from './fx.js';
import { Canyon } from './canyon.js';
import { Shops } from './shops.js';

/** Trim applied to the sum of all buses before the master section. */
const MASTER_TRIM = 2.4;
/** Level of the reverb return. */
const REVERB_RETURN = 0.9;
/** Safety compressor settings (gentle: it only acts on the loudest moments). */
const COMP = { threshold: -15, knee: 9, ratio: 6, attack: 0.004, release: 0.25 };
/** Final ceiling: linear below 0.6, never above 0.87 (-1.2 dBFS). */
const CEILING = { knee: 0.6, max: 0.87 };
/** Names of the buses. */
export const BUS_NAMES = ['ambience', 'emitters', 'sfx', 'music'];

/**
 * @typedef {Object} Bus
 * @property {GainNode} dry   input of the direct path
 * @property {GainNode} wet   input of the reverb send
 * @property {Smooth} sDry
 * @property {Smooth} sWet
 */

/**
 * @typedef {Object} DebugLog
 * @property {number[][]} sources   [startTime, stopTime, count] of every source node that was scheduled
 * @property {{t: number, kind: string, midi: number, vel: number}[]} notes   every realised note
 * @property {{t: number, name: string, beats: number, section: string}[]} chords
 * @property {number} bpm
 * @property {number} t0            time of beat 0
 */

export class Engine {
  /**
   * @param {BaseAudioContext} ctx
   * @param {import('./assets.js').RawAssets} assets
   * @param {import('./audio.js').AudioState} state   shared, mutable game-facing state (the engine only reads it)
   * @param {{seed: number, offline?: boolean, debug?: boolean, panWidth?: number, bpm?: number}} opts
   */
  constructor(ctx, assets, state, opts) {
    this.ctx = ctx;
    this.assets = assets;
    this.state = state;
    this.offline = !!opts.offline;
    this.seed = opts.seed >>> 0;
    this.rng = createRng(this.seed);
    /** Half-width (world px) of the stereo stage: an emitter this far to the side is panned about 64 %. */
    this.panWidth = opts.panWidth || 180;
    this.vnow = 0;
    this.started = false;
    this.liveSources = 0;
    /** @type {DebugLog | null} */
    this.log = opts.debug ? { sources: [], notes: [], chords: [], bpm: 0, t0: 0 } : null;
    this._buffers = new Map();
    this._waves = new Map();
    this._processes = [];
    this._deferred = [];
    this._lastParams = -1;

    // ---- master section
    const m = ctx;
    this.mix = gain(m, MASTER_TRIM);
    this.fadeGain = gain(m, 0);
    this.volGain = gain(m, 1);
    this.muteGain = gain(m, 1);
    this.sVol = new Smooth(this.volGain.gain, volumeCurve(state.volume), 0.06);
    this.sMute = new Smooth(this.muteGain.gain, state.muted ? 0 : 1, 0.03);
    const hp = biquadNode(m, 'highpass', 22, -3);
    this.comp = m.createDynamicsCompressor();
    this.comp.threshold.value = COMP.threshold;
    this.comp.knee.value = COMP.knee;
    this.comp.ratio.value = COMP.ratio;
    this.comp.attack.value = COMP.attack;
    this.comp.release.value = COMP.release;
    const post = gain(m, 1 / compressorMakeup(COMP.threshold, COMP.knee, COMP.ratio));
    const shaper = m.createWaveShaper();
    shaper.curve = ceilingCurve(CEILING.knee, CEILING.max);
    chain(this.mix, this.fadeGain, this.volGain, this.muteGain, hp, this.comp, post, shaper, m.destination);

    // ---- the WORLD (everything but the music) goes through the slow-motion filter: the radial menu's slow time
    //      darkens and lowers the world, never the score
    this.worldIn = gain(m, 1);
    this.slowLP = biquadNode(m, 'lowpass', 20000, 0.5);
    this.sSlowLP = new Smooth(this.slowLP.frequency, 20000, 0.12, 5);
    chain(this.worldIn, this.slowLP, this.mix);
    // the STREET (ambience, emitters, the sounds of the street): muffled behind the walls when the player is inside
    this.streetIn = gain(m, 1);
    this.streetLP = biquadNode(m, 'lowpass', 20000, 0.6);
    this.streetGain = gain(m, 1);
    this.sStreetLP = new Smooth(this.streetLP.frequency, 20000, 0.25, 5);
    this.sStreetGain = new Smooth(this.streetGain.gain, 1, 0.25);
    chain(this.streetIn, this.streetLP, this.streetGain, this.worldIn);
    // the canyon's reverb (the street's) ...
    this.reverbIn = gain(m, 1);
    const pre = m.createDelay(0.1);
    pre.delayTime.value = 0.024;
    this.convolver = m.createConvolver();
    this.convolver.normalize = false;
    this.convolver.buffer = toBuffer(m, assets.ir);
    this.reverbOut = gain(m, REVERB_RETURN);
    this.sReverb = new Smooth(this.reverbOut.gain, REVERB_RETURN, 0.4);
    chain(this.reverbIn, pre, this.convolver, this.reverbOut, this.streetIn);
    // ... and its slap-back: two echoes off the towers across the street, darker each time round
    this.echoIn = gain(m, 1);
    for (const [d, pan, fbk] of [[0.19, -0.6, 0.28], [0.31, 0.6, 0.22]]) {
      const dl = m.createDelay(1), lp = biquadNode(m, 'lowpass', 2600, 0.6), fb = gain(m, fbk), out = gain(m, 0.5), pn = panner(m, pan);
      dl.delayTime.value = d;
      chain(this.echoIn, dl, lp, out, pn, this.streetIn);
      chain(lp, fb, dl);
    }
    // the ROOM the player is in: its own reverb, by its size (setRoom)
    this.roomIn = gain(m, 1);
    this.roomIn.connect(this.worldIn);
    this.roomVerbIn = gain(m, 1);
    this.roomVerb = m.createConvolver();
    this.roomVerb.normalize = false;
    this.roomVerb.buffer = toBuffer(m, assets.irRoom ? assets.irRoom[1] : assets.ir);
    this.roomSize = 1;
    chain(this.roomVerbIn, this.roomVerb, gain(m, 0.8), this.roomIn);
    // the MUSIC, ducked by big blasts; its reverb is the canyon's (one convolver less: a third of the audio's CPU)
    this.musicIn = gain(m, 1);
    this.duck = gain(m, 1);
    this.sDuck = new Smooth(this.duck.gain, 1, 0.08);
    chain(this.musicIn, this.duck, this.mix);
    this.hallIn = this.reverbIn;
    /** playback rate of the world right now (1, lower in slow motion); new one-shots read it */
    this.rate = 1;
    /** looping sources whose rate follows the world's: [AudioParam, base] */
    this._rated = [];

    // ---- buses (dry, wet): the four of the options menu, plus the room's (ambience and sfx heard inside a room)
    /** @type {Object<string, Bus>} */
    this.buses = {};
    const ROUTE = {
      ambience: [this.streetIn, this.reverbIn], emitters: [this.streetIn, this.reverbIn], sfx: [this.streetIn, this.reverbIn],
      music: [this.musicIn, this.hallIn], roomAmb: [this.roomIn, this.roomVerbIn], roomSfx: [this.roomIn, this.roomVerbIn],
    };
    for (const name of Object.keys(ROUTE)) {
      const dry = gain(m, 1);
      const wet = gain(m, 1);
      dry.connect(ROUTE[name][0]);
      wet.connect(ROUTE[name][1]);
      const v = busLevel(state, name);
      this.buses[name] = { dry, wet, sDry: new Smooth(dry.gain, v, 0.12), sWet: new Smooth(wet.gain, v, 0.12) };
    }

    // ---- shared noise (always running; modules tap them through their own filters)
    this.pink = m.createBufferSource();
    this.pink.buffer = this.buf('pink');
    this.pink.loop = true;
    this.brown = m.createBufferSource();
    this.brown.buffer = this.buf('brown');
    this.brown.loop = true;

    // ---- modules
    this.ambience = new Ambience(this);
    // the game's score (score.js) or the first, quieter street's piece (music.js; the street guitarist plays in it)
    this.music = opts.Score ? new opts.Score(this, opts) : new Music(this, { bpm: opts.bpm });
    /** modules added by the host (canyon, shops, fx of the game): each has update(now) and maybe start(t) */
    this.extra = [];
    // the game's sounds (opts.game): the sample bank's player, the canyon, the shops
    if (assets.bank) this.extra.push(this.fxPlayer = new Fx(this));
    if (opts.game) {
      this.extra.push(this.canyon = new Canyon(this));
      this.extra.push(this.shops = new Shops(this));
    }
    this.emitters = new Emitters(this);
    this.sfx = new Sfx(this);
  }

  /**
   * The space of the game: muffling of the street inside a room, slow motion, the reveal (the mix opens up), the
   * ducking of the music. Reads state.inside, state.slow, state.reveal, state.duck (0..1).
   */
  updateSpace(now) {
    const s = this.state, inside = s.inside || 0, slow = s.slow || 0, reveal = s.reveal || 0, duck = s.duck || 0;
    this.sStreetLP.set(20000 * Math.pow(420 / 20000, inside), now);
    this.sStreetGain.set(1 - 0.5 * inside, now);
    this.sSlowLP.set(20000 * Math.pow(700 / 20000, slow), now);
    this.sReverb.set(REVERB_RETURN * (1 + 0.8 * reveal) * (1 - 0.3 * inside), now);
    this.sDuck.set((1 - 0.7 * duck) * (1 + 0.25 * reveal), now, duck > 0.3 ? 0.03 : 0.6);
    const rate = 1 - 0.42 * slow;
    if (Math.abs(rate - this.rate) > 0.002) {
      this.rate = rate;
      for (const [p, base] of this._rated) p.setTargetAtTime(base * rate, now, 0.1);
    }
  }

  /** Adds a module (update(now), optional start(t)); started at once if the engine already runs. */
  addExtra(mod) {
    this.extra.push(mod);
    if (this.started && mod.start) mod.start(this.now() + 0.05);
    return mod;
  }

  /** A looping source's playback rate follows the world's (slow motion). Returns the param. */
  rated(param, base = 1) {
    this._rated.push([param, base]);
    param.value = base * this.rate;
    return param;
  }
  /** Forget a rated param (its voice is gone). */
  unrate(param) { this._rated = this._rated.filter((r) => r[0] !== param); }

  /**
   * The room the player is in: its reverb by size, 0 small (a kiosk, a pharmacy), 1 medium, 2 large (the arcade,
   * the supermarket, two storeys). Swapping the impulse response is silent while the room bus is quiet (the caller
   * does it as the player goes in).
   */
  setRoom(size) {
    const i = Math.max(0, Math.min(2, size | 0));
    if (i === this.roomSize || !this.assets.irRoom) return;
    this.roomSize = i;
    try { this.roomVerb.buffer = toBuffer(this.ctx, this.assets.irRoom[i]); } catch (e) { /* some browsers refuse a second buffer */ }
  }

  /**
   * Where a sound at (x, y, z) sits for the listener (state.listenerX/Y/Z, state.camX, state.viewHalfW): gain by
   * distance (1 within `near` px, falling to 0 at `radius`), pan by its X on the screen, a low-pass cutoff and more
   * reverb the deeper it is (far layers), a reverb send by distance.
   * @returns {{gain: number, pan: number, lp: number, wet: number, d: number}}
   */
  place3(x, y = 0, z = 0, radius = 1400, near = 120) {
    const s = this.state;
    const dx = x - s.listenerX, dy = (y - (s.listenerY || 0)) * 0.7, dz = (z - (s.listenerZ || 0)) * 1.2;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const u = Math.max(0, Math.min(1, (d - near) / Math.max(1, radius - near)));
    const g = Math.pow(1 - u, 2) / (1 + 2.5 * u);
    const half = s.viewHalfW || 700, cx = s.camX === undefined ? s.listenerX : s.camX;
    const pan = Math.max(-0.92, Math.min(0.92, (x - cx) / half * 0.85));
    const deep = Math.max(0, Math.min(1, (z - (s.listenerZ || 0)) / 900));
    const lp = 18000 * Math.pow(0.12, Math.max(u * 0.8, deep));
    return { gain: g, pan, lp, wet: 0.12 + 0.5 * Math.max(u, deep), d };
  }

  /** @returns {number} the engine clock, seconds */
  now() {
    return this.offline ? this.vnow : this.ctx.currentTime;
  }

  /**
   * @returns {boolean} true if scheduling a sound now makes sense: always offline; live only while the context
   * runs (events scheduled on a suspended context would pile up and all play at once when it resumes)
   */
  canSchedule() {
    return this.offline || this.ctx.state === 'running';
  }

  /**
   * Trim of a bus or layer set with audio.setBusVolume().
   * @param {string} name @returns {number} linear gain, 1 if never set
   */
  trim(name) {
    const v = this.state.bus[name];
    return v === undefined ? 1 : v;
  }

  /**
   * Starts the shared sources, the modules and the 2 s fade-in. Call once.
   * @param {number} t  engine time of the start
   */
  start(t) {
    if (this.started) return;
    this.started = true;
    this.pink.start(t);
    this.brown.start(t);
    this.noteSources(2, t, Infinity);
    this.fadeGain.gain.setValueAtTime(0, t);
    this.fadeGain.gain.linearRampToValueAtTime(1, t + 2);
    this.ambience.start(t);
    this.music.start(t + 0.35);
    for (const x of this.extra) if (x.start) x.start(t);
    this.tick();
  }

  /**
   * Per-frame work: parameter smoothing (about 30 times per second) and look-ahead scheduling.
   */
  tick() {
    if (!this.started) return;
    const now = this.now();
    if (this._lastParams < 0 || now - this._lastParams >= 0.03) {
      this._lastParams = now;
      const s = this.state;
      this.sVol.set(volumeCurve(s.volume), now);
      this.sMute.set(s.muted ? 0 : 1, now);
      for (const name in this.buses) {
        const v = busLevel(s, name);
        this.buses[name].sDry.set(v, now);
        this.buses[name].sWet.set(v, now);
      }
      this.updateSpace(now);
      this.ambience.update(now);
      this.emitters.update(now);
      this.music.update(now);
      for (const x of this.extra) x.update(now);
    }
    // deferred graph surgery (live only: it cannot be time-stamped offline)
    if (this._deferred.length) {
      const keep = [];
      for (const d of this._deferred) {
        if (d.t <= now) d.fn(); else keep.push(d);
      }
      this._deferred = keep;
    }
    // look-ahead scheduling
    const horizon = now + LOOKAHEAD;
    let dead = false;
    for (const p of this._processes) {
      let guard = 0;
      while (!p.dead && p.next < horizon && guard++ < 200) {
        const t = p.next;
        const nx = p.fire(t, now);
        p.next = nx > t ? nx : t + 0.05;
      }
      if (p.dead) dead = true;
    }
    if (dead) this._processes = this._processes.filter((p) => !p.dead);
    this.music.pump(now, horizon);
  }

  /**
   * Registers a recurring scheduled task. `fire(t, now)` is called when its time t comes within the look-ahead
   * window; it schedules audio AT t and returns the time of its next call. If the caller fell behind
   * (t < now), fire must cope (usually: move its events to now). Set `.dead = true` on the returned object to stop it.
   * @param {number} first  time of the first call
   * @param {(t: number, now: number) => number} fire
   * @returns {{next: number, fire: Function, dead: boolean}}
   */
  addProcess(first, fire) {
    const p = { next: first, fire, dead: false };
    this._processes.push(p);
    return p;
  }

  /**
   * A slow random walk on a parameter: consecutive linear ramps to random values. Returns the process.
   * @param {AudioParam} param
   * @param {number} t0          start time
   * @param {number} v0          value at t0
   * @param {number} lo          range of the random targets
   * @param {number} hi
   * @param {number} segLo       range of the segment lengths, seconds
   * @param {number} segHi
   * @param {import('./rng.js').Rng} rng
   */
  mover(param, t0, v0, lo, hi, segLo, segHi, rng) {
    let v = v0;
    param.setValueAtTime(v0, t0);
    return this.addProcess(t0, (t, now) => {
      if (t < now) {
        // fell behind: restart the walk from the value the last ramp reached
        t = now + 0.02;
        param.setValueAtTime(v, t);
      }
      const seg = rng.range(segLo, segHi);
      v = rng.range(lo, hi);
      param.linearRampToValueAtTime(v, t + seg);
      return t + seg;
    });
  }

  /**
   * Runs fn at (or just after) engine time t. LIVE ONLY: on an offline context the call is dropped, because
   * connecting / disconnecting nodes cannot be time-stamped there (silent leftovers are harmless offline).
   * @param {number} t @param {() => void} fn
   */
  later(t, fn) {
    if (!this.offline) this._deferred.push({ t, fn });
  }

  /**
   * Bookkeeping + automatic clean-up of a group of nodes that ends by itself: when the last of `sources` has
   * ended, the sources, every node in `nodes` and every tap [from, to] are disconnected.
   * The sources must already be started and stopped (scheduled) by the caller.
   * @param {AudioScheduledSourceNode[]} sources
   * @param {AudioNode[]} nodes
   * @param {number} tStart
   * @param {number} tStop
   * @param {AudioNode[][]} [taps]  connections from shared nodes into this group: [[from, to], ...]
   */
  track(sources, nodes, tStart, tStop, taps) {
    let left = sources.length;
    this.noteSources(left, tStart, tStop);
    const done = (ev) => {
      this.liveSources--;
      try { ev.target.disconnect(); } catch (e) { /* already gone */ }
      if (--left > 0) return;
      for (const n of nodes) {
        try { n.disconnect(); } catch (e) { /* already gone */ }
      }
      if (taps) {
        for (const [from, to] of taps) {
          try { from.disconnect(to); } catch (e) { /* already gone */ }
        }
      }
    };
    for (const s of sources) s.onended = done;
  }

  /** Counts sources for the statistics. @param {number} count @param {number} tStart @param {number} tStop */
  noteSources(count, tStart, tStop) {
    this.liveSources += count;
    if (this.log) this.log.sources.push([tStart, tStop, count]);
  }

  /** Closes an open-ended entry made with noteSources(count, tStart, Infinity). */
  endSources(count, tStart, tStop) {
    this.liveSources -= count;
    if (this.log) {
      for (const s of this.log.sources) {
        if (s[0] === tStart && s[1] === Infinity && s[2] === count) { s[1] = tStop; break; }
      }
    }
  }

  /**
   * AudioBuffer of a named raw asset (created on first use).
   * @param {'white'|'pink'|'brown'|'rainDense'|'rainSparse'|'fabric'|'fountain'|'sizzle'|'babble'|'tv'|'rattle'|'clack'} name
   * @returns {AudioBuffer}
   */
  buf(name) {
    let b = this._buffers.get(name);
    if (!b) {
      const a = this.assets;
      const rate = name === 'babble' || name === 'tv' ? a.halfRate : a.sampleRate;
      b = toBuffer(this.ctx, a[name], rate);
      this._buffers.set(name, b);
    }
    return b;
  }

  /**
   * AudioBuffers of a list asset.
   * @param {'drips'|'clinks'|'crackles'} name
   * @returns {AudioBuffer[]}
   */
  bufs(name) {
    let list = this._buffers.get(name);
    if (!list) {
      list = this.assets[name].map((d) => toBuffer(this.ctx, d, this.assets.sampleRate));
      this._buffers.set(name, list);
    }
    return list;
  }

  /**
   * Plucked-string buffer of a MIDI note (the nearest available pitch if that exact note was not rendered;
   * `rate` then corrects the pitch).
   * @param {number} midi
   * @returns {{buffer: AudioBuffer, rate: number}}
   */
  pluck(midi) {
    const plucks = this.assets.plucks;
    let m = midi;
    if (!plucks.has(m)) {
      let best = null;
      for (const k of plucks.keys()) if (best === null || Math.abs(k - midi) < Math.abs(best - midi)) best = k;
      m = best;
    }
    const key = 'pluck' + m;
    let b = this._buffers.get(key);
    if (!b) {
      b = toBuffer(this.ctx, plucks.get(m), this.assets.halfRate);
      this._buffers.set(key, b);
    }
    return { buffer: b, rate: Math.pow(2, (midi - m) / 12) };
  }

  /**
   * A custom oscillator waveform (created on first use).
   * @param {'pad'|'voice'|'hum'|'rotor'|'motor'|'neon0'|'neon1'|'neon2'} name
   * @returns {PeriodicWave}
   */
  wave(name) {
    let w = this._waves.get(name);
    if (!w) {
      let r;
      if (name === 'pad') r = padWave();
      else if (name === 'voice') r = voiceWave();
      else if (name === 'hum') r = humWave();
      else if (name === 'rotor') r = rotorWave();
      else if (name === 'motor') r = motorWave();
      else r = neonWave(this.rng.fork(name), 36 + 8 * Number(name.slice(4)));
      w = this.ctx.createPeriodicWave(r.real, r.imag);
      this._waves.set(name, w);
    }
    return w;
  }

  /**
   * Stereo placement of something at world x relative to the listener.
   * @param {number} x        world px
   * @param {number} radius   audible radius, px
   * @returns {{gain: number, pan: number, u: number}} gain 0..1 (smooth falloff, 0 at the radius), pan -0.9..0.9,
   *          u = distance / radius clamped to 0..1
   */
  place(x, radius) {
    const dx = x - this.state.listenerX;
    const u = Math.min(1, Math.abs(dx) / Math.max(1, radius));
    const k = 1 - u * u;
    return { gain: k * k, pan: 0.9 * dx / Math.sqrt(dx * dx + this.panWidth * this.panWidth), u };
  }
}

/** Perceptual volume curve: 0..1 slider -> linear gain. @param {number} v @returns {number} */
function volumeCurve(v) {
  const x = Math.max(0, Math.min(1, v));
  return x * x;
}

/** @param {import('./audio.js').AudioState} s @param {string} name @returns {number} */
function busLevel(s, name) {
  const key = name === 'roomAmb' ? 'ambience' : name === 'roomSfx' ? 'sfx' : name;
  const trim = s.bus[key] === undefined ? 1 : s.bus[key];
  return name === 'music' ? trim * Math.pow(Math.max(0, Math.min(1, s.music)), 1.5) : trim;
}
