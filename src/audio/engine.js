// AZAHAR audio - the engine: one instance per BaseAudioContext (live or offline). It owns the master chain,
// the buses, the reverb of the three spaces, the shared noise sources, the look-ahead scheduler, the voice pool
// and the bookkeeping of sounding voices, and it hosts the sound modules (ambience, music, emitters, one-shots,
// foley).
//
//   ambience, emitters -> dry -> bed duck, low shelf --\
//   sfx                -> dry --------------+-> world -> slow-motion LP -> deafen LP -\
//   every bus          -> wet -> space sends -> street / room / hall convolvers -> world     \
//   music              -> dry -> music duck ------------------------------------------------+-> mix -> fade-in
//   ui                 -> dry ------------------------------------------------------------/   -> volume -> mute
//                                         -> 22 Hz high-pass -> compressor -> make-up undo -> ceiling -> destination
//
// TIME: every method takes its time from engine.now(): ctx.currentTime on a live context, a virtual clock
// (engine.vnow, advanced by the offline driver) on an OfflineAudioContext. Nothing reads ctx.currentTime directly.
//
// SPACE: the listener is the camera. place3(x, y, z) pans by where the thing is on screen (world x times the
// parallax of its depth), and gains, dulls and wets it by its distance, the depth counting more behind the player's
// plane than in front of it (what is behind is far and dull, what is in front of the lens near and sharp). Inside a
// room (state.inside) whatever is not in that room comes through the walls; a venue's sound (state.venues) comes out
// of its door.

import { createRng } from './rng.js';
import { gain, biquadNode, chain, toBuffer, Smooth, compressorMakeup, ceilingCurve, LOOKAHEAD } from './graph.js';
import { padWave, voiceWave, neonWave, humWave, rotorWave, motorWave } from './waves.js';
import { clamp, xerp, smoothstep } from './dsp.js';
import { Ambience } from './ambience.js';
import { Music } from './music.js';
import { Emitters } from './emitters.js';
import { Sfx } from './sfx.js';
import { Foley } from './foley.js';

/** Trim applied to the sum of all buses before the master section. */
const MASTER_TRIM = 1.0;
/** Level of each space's reverb return. */
const REVERB_RETURN = { street: 0.85, room: 0.75, hall: 0.8 };
/** Pre-delay of each space, seconds. */
const PREDELAY = { street: 0.03, room: 0.007, hall: 0.016 };
/** Safety compressor: it only acts on the loudest moments (several blasts at once). */
const COMP = { threshold: -14, knee: 8, ratio: 5, attack: 0.003, release: 0.32 };
/** Final ceiling: linear below 0.6, never above 0.87 (-1.2 dBFS). */
const CEILING = { knee: 0.6, max: 0.87 };
/** Names of the buses. */
export const BUS_NAMES = ['ambience', 'emitters', 'sfx', 'music', 'ui'];
/** The spaces of the reverb. */
export const SPACES = ['street', 'room', 'hall'];
/** Distances (world px): the reference distance of the camera to the player's plane, and how far behind still counts. */
const REF = 360;
/** The voice pool: at most this many one-shots at once, and per family. */
const POOL_MAX = 44;
const POOL_FAMILY = { ui: 6, step: 4, foley: 6, gun: 8, impact: 10, debris: 12, break: 10, blast: 6, power: 8, weapon: 6, misc: 8 };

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

/**
 * Where a sound is, as heard from the camera.
 * @typedef {Object} Place
 * @property {number} gain   0..~1.4 (inverse distance, a little more in front of the lens, 0 at the radius)
 * @property {number} pan    -0.95..0.95 (by screen position)
 * @property {number} lp     cutoff of its low-pass, Hz (air absorption, walls)
 * @property {number} wet    reverb send 0..1 (more for far things and things heard through walls)
 * @property {number} u      0..1 distance / radius (1 = out of reach)
 * @property {number} dist   effective distance, world px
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
    /** Half-width (world px) of the stereo stage at the player's plane (a thing this far to the side pans ~64 %). */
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
    /** looping sources whose rate follows the slow motion: { param, base } */
    this.rated = new Set();
    /** the smoothed time rate of the sound (1 = normal, down to ~0.45 in the weapon menu's slow motion) */
    this.timeRate = 1;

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

    // ---- the world: what slows down, ducks and goes deaf (everything but the music and the interface)
    this.world = gain(m, 1);
    this.slowLP = biquadNode(m, 'lowpass', 20000, -3);
    this.deafLP = biquadNode(m, 'lowpass', 20000, -3);
    chain(this.world, this.slowLP, this.deafLP, this.mix);
    this.sSlowLP = new Smooth(this.slowLP.frequency, 20000, 0.12, 20);
    this.bedDuck = gain(m, 1);
    // the bed stays light in the lows (as in a film mix): the low end belongs to the blasts, the falls, the engines
    this.bedShelf = biquadNode(m, 'lowshelf', 170, undefined, -6);
    chain(this.bedDuck, this.bedShelf, this.world);
    this.musicDuck = gain(m, 1);
    this.musicDuck.connect(this.mix);
    this._duckUntil = -1;
    this._duckDepth = 0;
    this._deafUntil = -1;

    // ---- reverb: one convolver per space, fed through its own send (only the spaces in use are connected)
    this.reverbIn = gain(m, 1);
    this.spaces = {};
    const irs = assets.bank.irs;
    for (const name of SPACES) {
      const send = gain(m, 0);
      const pre = m.createDelay(0.1);
      pre.delayTime.value = PREDELAY[name];
      const conv = m.createConvolver();
      conv.normalize = false;
      conv.buffer = toBuffer(m, irs[name]);
      const ret = gain(m, REVERB_RETURN[name]);
      chain(send, pre, conv, ret, this.world);
      const k = (state.space || 'street') === name ? 1 : 0;
      this.spaces[name] = { send, pre, conv, ret, sSend: new Smooth(send.gain, k, 0.25), on: false, idleSince: 0, tail: irs[name][0].length / m.sampleRate };
      if (k > 0) this._spaceOn(name, true);
    }

    // ---- buses
    /** @type {Object<string, Bus>} */
    this.buses = {};
    for (const name of BUS_NAMES) {
      const dry = gain(m, 1);
      const wet = gain(m, 1);
      dry.connect(name === 'ambience' || name === 'emitters' ? this.bedDuck : name === 'music' ? this.musicDuck : name === 'ui' ? this.mix : this.world);
      wet.connect(this.reverbIn);
      const v = busLevel(state, name);
      this.buses[name] = { dry, wet, sDry: new Smooth(dry.gain, v, 0.12), sWet: new Smooth(wet.gain, name === 'ui' ? 0 : v, 0.12) };
    }

    // ---- shared noise (always running; modules tap them through their own filters)
    this.pink = m.createBufferSource();
    this.pink.buffer = this.buf('pink');
    this.pink.loop = true;
    this.brown = m.createBufferSource();
    this.brown.buffer = this.buf('brown');
    this.brown.loop = true;

    // ---- the voice pool of the one-shots
    this.pool = new VoicePool(this);

    // ---- modules
    this.ambience = new Ambience(this);
    this.music = new Music(this, { bpm: opts.bpm });
    this.emitters = new Emitters(this);
    this.sfx = new Sfx(this);
    this.foley = new Foley(this);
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
      // slow motion: the world dulls, its loops slow down, its reverb grows
      const slow = clamp((1 - (s.timeScale === undefined ? 1 : s.timeScale)) / 0.9, 0, 1);
      const rate = 1 - 0.45 * slow;
      if (Math.abs(rate - this.timeRate) > 0.003) {
        this.timeRate = rate;
        for (const r of this.rated) r.param.setTargetAtTime(r.base * rate, now, 0.12);
      }
      this.sSlowLP.set(xerp(20000, 1500, slow), now);
      for (const name of BUS_NAMES) {
        const v = busLevel(s, name);
        this.buses[name].sDry.set(v, now);
        this.buses[name].sWet.set(name === 'ui' ? 0 : v * (1 + 1.4 * slow), now);
      }
      this.spaceTick(now);
      this.ambience.update(now);
      this.emitters.update(now);
      this.music.update(now);
      this.foley.update(now);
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

  // ---------------------------------------------------------------------------------------------- spaces, mix

  /** Cross-fades the reverb towards state.space; idle convolvers are disconnected (live) once their tail is over. */
  spaceTick(now) {
    const want = SPACES.indexOf(this.state.space) >= 0 ? this.state.space : 'street';
    for (const name of SPACES) {
      const sp = this.spaces[name];
      const k = name === want ? 1 : 0;
      if (k > 0 && !sp.on) this._spaceOn(name, true);
      sp.sSend.set(k, now, 0.35);
      if (k > 0) sp.idleSince = now;
      else if (sp.on && !this.offline && now - sp.idleSince > sp.tail + 1.5) this._spaceOn(name, false);
    }
  }

  _spaceOn(name, on) {
    const sp = this.spaces[name];
    if (sp.on === on) return;
    sp.on = on;
    try { if (on) this.reverbIn.connect(sp.send); else this.reverbIn.disconnect(sp.send); } catch (e) { /* already */ }
  }

  /**
   * Ducks the bed (ambience, emitters) and a little of the music for a moment: the world sinks under a blast.
   * @param {number} depth  0..1 (0.6 = the bed drops to 40 %)
   * @param {number} [hold] seconds at the bottom
   * @param {number} [release] seconds to come back (time constant x 3)
   * @param {number} [t] when
   */
  duck(depth, hold = 0.25, release = 1.6, t = this.now()) {
    depth = clamp(depth, 0, 0.9);
    if (t < this._duckUntil && depth <= this._duckDepth) {
      // a weaker duck inside a stronger one: only stretch the hold
      if (t + hold <= this._duckUntil) return;
      depth = this._duckDepth;
    }
    this._duckDepth = depth;
    this._duckUntil = t + 0.03 + hold;
    for (const [node, k] of [[this.bedDuck, 1], [this.musicDuck, 0.45]]) {
      const g = node.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(1 - depth * k, t, 0.012);
      g.setTargetAtTime(1, this._duckUntil, release / 3);
    }
  }

  /**
   * A blast right next to the camera: the world goes muffled for a moment and comes back slowly, with a thin
   * ring in the ears (the ring is on the sfx bus, past the muffling).
   * @param {number} k  0..1
   * @param {number} [t]
   */
  deafen(k, t = this.now()) {
    k = clamp(k, 0, 1);
    if (k < 0.05) return;
    const f = this.deafLP.frequency;
    f.cancelScheduledValues(t);
    f.setTargetAtTime(xerp(9000, 900, k), t, 0.01);
    f.setTargetAtTime(20000, t + 0.12 + 0.25 * k, 0.3 + 0.6 * k);
    if (k > 0.45 && t > this._deafUntil) {
      this._deafUntil = t + 2;
      const ctx = this.ctx, g = gain(ctx, 0), dur = 1.4 + 2.2 * k;
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
      o1.frequency.value = 3150 + 200 * this.rng(); o2.frequency.value = o1.frequency.value * 1.007;
      chain([o1, o2], g, this.mix);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.012 * k, t + 0.25);
      g.gain.setTargetAtTime(0, t + 0.3, dur / 4);
      for (const o of [o1, o2]) { o.start(t); o.stop(t + dur + 0.4); }
      this.track([o1, o2], [g], t, t + dur + 0.4);
    }
  }

  /** Registers a looping source's playbackRate so it follows the slow motion; returns its entry. */
  rate(param, base = 1) {
    const r = { param, base };
    param.value = base * this.timeRate;
    this.rated.add(r);
    return r;
  }

  // ---------------------------------------------------------------------------------------------- scheduling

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
   * @param {() => void} [onDone]   called once everything is disconnected
   */
  track(sources, nodes, tStart, tStop, taps, onDone) {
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
      if (onDone) onDone();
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

  // ---------------------------------------------------------------------------------------------- buffers

  /**
   * AudioBuffer of a named raw asset (created on first use).
   * @param {'white'|'pink'|'brown'|'rainDense'|'rainSparse'|'fabric'|'fountain'|'sizzle'|'babble'|'tv'|'rattle'|'clack'|'fire'|'wind'|'tyre'} name
   * @returns {AudioBuffer}
   */
  buf(name) {
    let b = this._buffers.get(name);
    if (!b) {
      const a = this.assets;
      const rate = name === 'babble' || name === 'tv' ? a.halfRate : a.sampleRate;
      b = toBuffer(this.ctx, a[name] || a.bank.loops[name], rate);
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
   * AudioBuffers of a family of the bank (bank.js FAMILIES / HALF).
   * @param {string} name @returns {AudioBuffer[]}
   */
  bank(name) {
    const key = 'bank:' + name;
    let list = this._buffers.get(key);
    if (!list) {
      const B = this.assets.bank, rate = B.half[name] ? this.assets.halfRate : this.assets.sampleRate;
      list = (B.families[name] || []).map((d) => toBuffer(this.ctx, d, rate));
      this._buffers.set(key, list);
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

  // ---------------------------------------------------------------------------------------------- placement

  /**
   * Stereo placement of something at world x on the listener's plane (the old, flat call).
   * @param {number} x        world px
   * @param {number} radius   audible radius, px
   * @returns {{gain: number, pan: number, u: number}}
   */
  place(x, radius) {
    const dx = x - this.state.listenerX;
    const u = Math.min(1, Math.abs(dx) / Math.max(1, radius));
    const k = 1 - u * u;
    return { gain: k * k, pan: 0.9 * dx / Math.sqrt(dx * dx + this.panWidth * this.panWidth), u };
  }

  /**
   * Where a sound at (x, y, z) is, heard from the camera (see the header). Allocation-free: fills `out`.
   * @param {number} x  world px
   * @param {number} [y]  world px (default: the listener's height)
   * @param {number} [z]  depth of its plane (default: the listener's plane)
   * @param {number} [radius]  beyond this effective distance it is silent (default 1600)
   * @param {string|null} [room]  the id of the room it is in (null / undefined: the street)
   * @param {Place} [out]
   * @returns {Place}
   */
  place3(x, y, z, radius = 1600, room = null, out = {}) {
    const s = this.state;
    const lz = s.listenerZ || 0;
    const zz = z === undefined ? lz : z;
    const p = 384 / (384 + Math.max(-300, zz));
    const zoom = s.zoom || 1;
    // the distance in the world (scaled by depth: a far layer's px are bigger), the height counting less; the pan
    // by where it is on screen (the zoom spreads or gathers the stage). A wide shot does not push the sound away:
    // the ears stay with the scene, as a film's do
    const dxw = (x - s.listenerX) * p;
    const dys = ((y === undefined ? s.listenerY : y) - s.listenerY) * p * 0.6;
    const dxs = dxw * zoom;
    const dz = zz - lz;
    const behind = dz > 0 ? dz : 0;
    const front = dz < 0 ? -dz : 0;
    const dist = Math.sqrt(dxw * dxw + dys * dys + behind * behind * 1.4);
    const u = Math.min(1, dist / Math.max(1, radius));
    const fade = u >= 1 ? 0 : 1 - u * u * u;
    // inverse distance from the reference (the camera to the plane), a little more for things in front of the lens
    let g = (REF / (REF + dist)) * 1.3 * fade * (1 + 0.5 * smoothstep(0, 220, front));
    let lp = xerp(19000, 1300, smoothstep(0, 2400, dist * 0.7 + behind * 1.2));
    let wet = 0.1 + 0.55 * smoothstep(150, 1800, dist);
    // walls: inside a room, the street (and other rooms) come through them; outside, a room comes out of its door
    const inside = s.inside || null;
    if (inside !== room) {
      let occ = 1;
      const v = !inside && room && s.venues ? s.venues[room] : null;
      if (v) {
        // the nearer the listener is to its door, the more of it comes out; a broken front lets it all out
        const door = clamp(1 - Math.abs(s.listenerX - v.door) / 260, 0, 1);
        occ = clamp(1 - 0.55 * door * door - (v.open || 0), 0, 1);
      }
      if (inside && !room) occ = 0.85;
      g *= 1 - 0.86 * occ;
      lp = Math.min(lp, xerp(18000, 400, occ));
      wet = Math.min(1, wet + 0.2 * occ);
    }
    const sx = dxs / this.panWidth;
    out.gain = g;
    out.pan = clamp(0.92 * sx / Math.sqrt(1 + sx * sx * 0.55), -0.95, 0.95);
    out.lp = lp;
    out.wet = wet;
    out.u = u;
    out.dist = dist;
    return out;
  }
}

/**
 * The pool of one-shot voices: a cap per family and a global cap. A new voice that does not fit steals the
 * quietest, oldest voice of lower or equal priority (faded out in 15 ms), or is refused.
 */
class VoicePool {
  /** @param {Engine} engine */
  constructor(engine) {
    this.e = engine;
    /** @type {{family: string, prio: number, end: number, out: GainNode, sources: AudioScheduledSourceNode[], level: number, t0: number}[]} */
    this.voices = [];
    this.refused = 0;
    this.stolen = 0;
  }

  /** Drops the voices that have ended. */
  _sweep(now) {
    const v = this.voices;
    let j = 0;
    for (let i = 0; i < v.length; i++) if (v[i].end > now) v[j++] = v[i];
    v.length = j;
  }

  /**
   * Asks for room for a voice. Returns false if it must not play.
   * @param {string} family @param {number} prio @param {number} level  its peak gain (quieter voices go first)
   * @param {number} t @returns {boolean}
   */
  admit(family, prio, level, t) {
    const now = this.e.now();
    this._sweep(now);
    const cap = POOL_FAMILY[family] || 8;
    let mine = 0;
    for (const v of this.voices) if (v.family === family) mine++;
    if (mine < cap && this.voices.length < POOL_MAX) return true;
    // the weakest candidate: same family if that family is full, else anyone
    let worst = null, ws = Infinity;
    for (const v of this.voices) {
      if (mine >= cap && v.family !== family) continue;
      if (v.prio > prio) continue;
      const age = now - v.t0;
      const score = v.prio * 10 + v.level * 4 - age;
      if (score < ws) { ws = score; worst = v; }
    }
    if (!worst || worst.level > level * 1.5 + 0.05) { this.refused++; return false; }
    this.steal(worst, Math.max(now, t - 0.005));
    return true;
  }

  /** Registers a voice that has been admitted. */
  add(family, prio, level, t0, end, out, sources) {
    this.voices.push({ family, prio, level, t0, end, out, sources });
  }

  steal(v, t) {
    this.stolen++;
    try {
      v.out.gain.cancelScheduledValues(t);
      v.out.gain.setTargetAtTime(0, t, 0.005);
      for (const s of v.sources) s.stop(t + 0.04);
    } catch (e) { /* already stopped */ }
    v.end = t;
    this._sweep(this.e.now());
  }

  /** How many voices of a family sound now. */
  count(family) {
    const now = this.e.now();
    let n = 0;
    for (const v of this.voices) if (v.end > now && (!family || v.family === family)) n++;
    return n;
  }
}

/** Perceptual volume curve: 0..1 slider -> linear gain. @param {number} v @returns {number} */
function volumeCurve(v) {
  const x = Math.max(0, Math.min(1, v));
  return x * x;
}

/** @param {import('./audio.js').AudioState} s @param {string} name @returns {number} */
function busLevel(s, name) {
  const trim = s.bus[name] === undefined ? 1 : s.bus[name];
  return name === 'music' ? trim * Math.pow(Math.max(0, Math.min(1, s.music)), 1.5) : trim;
}
