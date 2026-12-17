// AZAHAR audio - the generative music bed and the street guitarist's part.
//
// One conductor composes the piece slot by slot (a slot = 2 bars of 4/4) from a fixed form: an 8-bar intro and
// then an endless loop of five 8-bar sections (theme, answer, lift, home, breakdown) over three related
// progressions in A minor / E Phrygian (the Andalusian descent Am - G - F - E with 9ths, 6ths and a b9).
// Instruments: a warm detuned pad, a sub on the roots, glassy FM keys through a dotted-eighth ping-pong echo,
// and a nylon-string guitar (pre-rendered plucked strings). The keys play short motifs that are repeated and
// sequenced through the chords; the guitar accompanies with sparse arpeggios, answers the keys in the second
// bar, and closes each section with a Phrygian run. The same guitar notes feed both the quiet "bed" guitar of
// the music bus and every 'guitar' emitter, so the street guitarist is always in time and in key.

import { gain, biquadNode, panner, chain, Smooth } from './graph.js';
import { midiToFreq, clamp } from './dsp.js';

export const DEFAULT_BPM = 70;
/** Pad cross-fade between chords, seconds (equal power). */
const XF = 2.4;
/** Mix levels (linear). */
const PAD_AMP = 0.085;
const PAD_OUT = 1.0;
const SUB_LEVEL = 0.2;
const KEYS_PEAK = 0.26;
const GTR_AMP = 0.62;
const GTR_BED = 0.42;

/**
 * @typedef {Object} ChordDef
 * @property {string} name
 * @property {number} sub              MIDI note of the sub bass
 * @property {number[]} pad            pad voicing (MIDI), voice-led by hand
 * @property {number[]} gtr            guitar shape, low to high (MIDI)
 * @property {Object<number, number>} w  pitch class -> melodic weight (1 = chord tone, lower = colour / passing)
 * @property {number[]} stable         pitch classes a phrase may end on
 * @property {number[]} tail           pitch classes preferred by the closing figure of the keys, in order
 * @property {number[]} scale          pitch classes of the scale used for runs
 */

const A_MINOR = [9, 11, 0, 2, 4, 5, 7];
const E_PHRYGIAN = [4, 5, 7, 9, 11, 0, 2];
const E_PHRYGIAN_DOMINANT = [4, 5, 8, 9, 11, 0, 2];

/** @type {Object<string, ChordDef>} */
export const CHORDS = {
  Am9a: { name: 'Am(add9)', sub: 33, pad: [57, 59, 60, 64], gtr: [45, 52, 57, 60, 64], w: { 9: 1, 0: 0.9, 4: 1, 11: 0.7, 7: 0.5, 2: 0.25 }, stable: [9, 4, 0], tail: [4, 9, 0], scale: A_MINOR },
  Am9: { name: 'Am9', sub: 33, pad: [55, 59, 60, 64], gtr: [45, 52, 55, 60, 64], w: { 9: 1, 0: 0.9, 4: 1, 11: 0.75, 7: 0.7, 2: 0.25 }, stable: [9, 4, 0], tail: [4, 9, 0], scale: A_MINOR },
  G69: { name: 'G6/9', sub: 31, pad: [55, 57, 59, 62], gtr: [43, 50, 55, 59, 64], w: { 7: 0.8, 11: 0.9, 2: 1, 4: 0.8, 9: 0.7, 0: 0.2 }, stable: [7, 11, 2], tail: [2, 11, 7], scale: A_MINOR },
  Fmaj9: { name: 'Fmaj9', sub: 29, pad: [55, 57, 60, 64], gtr: [41, 48, 53, 57, 60, 64], w: { 5: 0.5, 9: 1, 0: 0.9, 4: 1, 7: 0.8, 11: 0.3, 2: 0.2 }, stable: [9, 0, 4], tail: [9, 4, 0], scale: A_MINOR },
  Fmaj7s11: { name: 'Fmaj7(#11)', sub: 29, pad: [57, 59, 60, 64], gtr: [41, 48, 53, 57, 59, 64], w: { 5: 0.4, 9: 1, 0: 0.8, 4: 1, 11: 0.7, 7: 0.6 }, stable: [9, 4, 0], tail: [9, 4, 11], scale: A_MINOR },
  Esusb9: { name: 'Esus4(b9)', sub: 28, pad: [57, 59, 62, 65], gtr: [40, 47, 52, 57, 59, 64], w: { 4: 1, 9: 0.8, 11: 0.9, 2: 0.6, 5: 0.7, 0: 0.3 }, stable: [4, 11, 9], tail: [5, 4, 9], scale: E_PHRYGIAN },
  E7: { name: 'E7', sub: 28, pad: [56, 59, 62, 64], gtr: [40, 47, 52, 56, 59, 64], w: { 4: 1, 8: 0.9, 11: 1, 2: 0.6, 5: 0.45, 0: 0.2 }, stable: [4, 8, 11], tail: [11, 8, 4], scale: E_PHRYGIAN_DOMINANT },
  E7b9: { name: 'E7(b9)', sub: 28, pad: [56, 59, 62, 65], gtr: [40, 47, 52, 56, 59, 65], w: { 4: 1, 8: 0.9, 11: 1, 2: 0.6, 5: 0.7, 0: 0.2 }, stable: [4, 8, 11], tail: [8, 5, 4], scale: E_PHRYGIAN_DOMINANT },
  Dm9: { name: 'Dm9', sub: 38, pad: [53, 57, 60, 64], gtr: [50, 57, 60, 65], w: { 2: 0.8, 5: 1, 9: 1, 0: 0.8, 4: 0.8, 7: 0.35 }, stable: [2, 5, 9], tail: [9, 5, 2], scale: A_MINOR },
  C69: { name: 'C6/9', sub: 36, pad: [55, 57, 60, 64], gtr: [48, 52, 55, 60, 64], w: { 0: 0.8, 4: 1, 7: 1, 9: 0.8, 2: 0.7, 11: 0.3 }, stable: [0, 4, 7], tail: [4, 7, 0], scale: A_MINOR },
  Bm7b5: { name: 'Bm7(b5)', sub: 35, pad: [53, 57, 59, 62], gtr: [47, 53, 57, 62], w: { 11: 0.8, 2: 1, 5: 0.9, 9: 1, 4: 0.5 }, stable: [2, 9, 11], tail: [2, 9, 5], scale: A_MINOR },
  EsusLow: { name: 'Esus4(b9)', sub: 28, pad: [53, 57, 59, 64], gtr: [40, 47, 52, 57, 59, 64], w: { 4: 1, 9: 0.8, 11: 0.9, 2: 0.6, 5: 0.7, 0: 0.3 }, stable: [4, 11, 9], tail: [5, 4, 9], scale: E_PHRYGIAN },
  ELow: { name: 'E', sub: 28, pad: [52, 56, 59, 64], gtr: [40, 47, 52, 56, 59, 64], w: { 4: 1, 8: 0.9, 11: 1, 2: 0.3, 5: 0.4 }, stable: [4, 8, 11], tail: [11, 8, 4], scale: E_PHRYGIAN_DOMINANT },
};

/** Progressions: [chord, beats]; every one fills 8 bars (32 beats): three 2-bar chords and a 1 + 1 bar cadence. */
const PROGS = {
  A: [['Am9a', 8], ['G69', 8], ['Fmaj9', 8], ['Esusb9', 4], ['E7', 4]],
  A2: [['Am9', 8], ['G69', 8], ['Fmaj7s11', 8], ['Esusb9', 4], ['E7b9', 4]],
  B: [['Dm9', 8], ['G69', 8], ['C69', 8], ['Fmaj7s11', 4], ['E7b9', 4]],
  C: [['Dm9', 8], ['C69', 8], ['Bm7b5', 8], ['EsusLow', 4], ['ELow', 4]],
};

/**
 * @typedef {Object} SectionDef
 * @property {string} name
 * @property {'A'|'A2'|'B'|'C'} prog
 * @property {number} pad        pad level
 * @property {number[]} cutoff   range of the pad low-pass, Hz
 * @property {number[]} sub      per slot: 1 = sub bass plays
 * @property {string} keys       keys style
 * @property {string} gtr        guitar style
 * @property {number} bed        level of the guitar inside the music bed, 0..1
 * @property {boolean} [thin]    thinner pad voicing
 */

/** @type {SectionDef} */
const INTRO = { name: 'intro', prog: 'A', pad: 0.85, cutoff: [520, 900], sub: [0, 0, 1, 1], keys: 'pickup', gtr: 'sparse', bed: 0 };
/** @type {SectionDef[]} */
const LOOP = [
  { name: 'theme', prog: 'A', pad: 1, cutoff: [700, 1250], sub: [1, 1, 1, 1], keys: 'theme', gtr: 'sparse', bed: 0.2 },
  { name: 'answer', prog: 'A2', pad: 1, cutoff: [750, 1350], sub: [1, 1, 1, 1], keys: 'theme2', gtr: 'answer', bed: 0.7 },
  { name: 'lift', prog: 'B', pad: 1.05, cutoff: [850, 1500], sub: [1, 1, 1, 1], keys: 'lift', gtr: 'arps', bed: 0.5 },
  { name: 'home', prog: 'A', pad: 1, cutoff: [750, 1350], sub: [1, 1, 1, 1], keys: 'home', gtr: 'answer', bed: 0.8 },
  { name: 'break', prog: 'C', pad: 0.72, cutoff: [480, 800], sub: [0, 0, 0, 1], keys: 'sparse', gtr: 'solo', bed: 1, thin: true },
];

/** Onsets (beats inside a 2-bar slot) of the keys motifs. With the dotted-eighth echo they interlock. */
const RHYTHMS = {
  theme: [[0, 1.5, 3], [0, 0.75, 3], [0.5, 2, 3.5], [0, 1.5, 3, 4.5], [0, 0.75, 1.5, 3], [0, 1.5, 2.25, 4]],
  lift: [[0, 0.75, 1.5, 3, 4.5], [0, 1.5, 3, 3.75, 4.5], [0.5, 1, 2.5, 4], [0, 1, 2, 3.5]],
};
/** Melodic shapes as steps on the ladder of chord tones, by number of notes. */
const CONTOURS = {
  3: [[0, 1, 2], [0, 2, 1], [0, -1, 1], [2, 1, 0], [0, 1, -1], [1, 0, 2]],
  4: [[0, 1, 2, 1], [0, 2, 1, 3], [2, 1, 0, 1], [0, -1, 1, 2], [0, 1, 3, 2], [3, 2, 1, 0]],
  5: [[0, 1, 2, 3, 2], [0, 2, 1, 3, 2], [2, 1, 0, 1, 2], [0, 1, 2, 1, 3], [4, 3, 2, 1, 2]],
};

/** Guitar plans: per style, per slot of the section, [pattern, weight, pattern, weight ...]. */
const GTR_PLANS = {
  sparse: [['arpSlow', 0.7, 'bass', 0.3], ['rest', 0.4, 'arpSlow', 0.35, 'bass', 0.25], ['arpSlow', 0.6, 'arpUp', 0.4], ['cadence', 1]],
  answer: [['answer', 1], ['answer', 0.8, 'arpSlow', 0.2], ['arpUp', 0.6, 'answer', 0.4], ['cadenceRun', 1]],
  arps: [['arpUp', 1], ['arpUp', 0.7, 'strumArp', 0.3], ['arpUp', 0.75, 'arpSlow', 0.25], ['cadenceStrum', 1]],
  solo: [['melody', 1], ['melody', 0.7, 'rest', 0.3], ['arpSlow', 1], ['cadenceRun', 1]],
};

/** MIDI notes in [lo, hi] whose melodic weight on this chord is at least minW (ascending). */
function ladder(chord, lo, hi, minW) {
  const out = [];
  for (let m = lo; m <= hi; m++) if ((chord.w[m % 12] || 0) >= minW) out.push(m);
  return out;
}

/** MIDI notes in [lo, hi] that belong to the chord's scale (ascending). */
function scaleLadder(chord, lo, hi) {
  const out = [];
  for (let m = lo; m <= hi; m++) if (chord.scale.indexOf(m % 12) >= 0) out.push(m);
  return out;
}

/** Index of the element of an ascending list nearest to pitch. */
function nearestIndex(list, pitch) {
  let best = 0;
  for (let i = 1; i < list.length; i++) if (Math.abs(list[i] - pitch) < Math.abs(list[best] - pitch)) best = i;
  return best;
}

/** Nearest MIDI note to `near` inside [lo, hi] with one of the given pitch classes. */
function nearestWithPc(pcs, near, lo, hi) {
  let best = -1;
  for (let m = lo; m <= hi; m++) {
    if (pcs.indexOf(m % 12) < 0) continue;
    if (best < 0 || Math.abs(m - near) < Math.abs(best - near)) best = m;
  }
  return best < 0 ? clamp(Math.round(near), lo, hi) : best;
}

export class Music {
  /**
   * @param {import('./engine.js').Engine} engine
   * @param {{bpm?: number}} [opts]
   */
  constructor(engine, opts = {}) {
    const ctx = engine.ctx;
    this.e = engine;
    this.rng = engine.rng.fork('music');
    this.voiceRng = engine.rng.fork('voices');
    this.bpm = opts.bpm || DEFAULT_BPM;
    /** seconds per beat */
    this.spb = 60 / this.bpm;
    this.t0 = 0;
    this.queue = [];
    this.nextSlot = 0;
    this._motifs = {};
    this.lastKey = 76;
    this.ringing = {};
    this.curPad = null;
    this.curSub = null;
    this.cutRange = INTRO.cutoff;
    this.bedTarget = 0;
    this.guitarUsers = 0;
    /** name of the section / chord sounding now (for audio.musicInfo()) */
    this.curSection = 'intro';
    this.curChord = '';
    const bus = engine.buses.music;

    // ---- pad: voices -> L / R panners -> high-pass -> wandering low-pass -> out
    this.padL = panner(ctx, -0.55);
    this.padR = panner(ctx, 0.55);
    const padHP = biquadNode(ctx, 'highpass', 105, -3);
    this.padFilter = biquadNode(ctx, 'lowpass', 700, -1.5);
    const padTop = biquadNode(ctx, 'lowpass', 3600, -3);
    this.padOut = gain(ctx, PAD_OUT);
    chain([this.padL, this.padR], padHP, this.padFilter, padTop, this.padOut, bus.dry);
    chain(this.padOut, gain(ctx, 0.5), bus.wet);
    this.sPadOut = new Smooth(this.padOut.gain, PAD_OUT * engine.trim('pad'), 0.1);

    // ---- sub
    this.subOut = gain(ctx, 1);
    this.subOut.connect(bus.dry);
    this.sSubOut = new Smooth(this.subOut.gain, engine.trim('sub'), 0.1);

    // ---- keys -> dry + reverb + dotted-eighth ping-pong echo
    this.keysOut = gain(ctx, 1);
    this.sKeysOut = new Smooth(this.keysOut.gain, engine.trim('keys'), 0.1);
    const keysLP = biquadNode(ctx, 'lowpass', 5200, -3);
    chain(this.keysOut, keysLP, bus.dry);
    chain(keysLP, gain(ctx, 0.4), bus.wet);
    this.echoIn = gain(ctx, 1);
    const dl = ctx.createDelay(2);
    const dr = ctx.createDelay(2);
    dl.delayTime.value = dr.delayTime.value = 0.75 * this.spb;
    const fA = biquadNode(ctx, 'lowpass', 2500, -3);
    const hA = biquadNode(ctx, 'highpass', 300, -3);
    const fB = biquadNode(ctx, 'lowpass', 2500, -3);
    const gAB = gain(ctx, 0.6);
    const gBA = gain(ctx, 0.6);
    const outL = panner(ctx, -0.55);
    const outR = panner(ctx, 0.55);
    const echoOut = gain(ctx, 0.6);
    chain(this.echoIn, dl, fA, hA, outL, echoOut);
    chain(hA, gAB, dr, fB, outR, echoOut);
    chain(fB, gBA, dl);
    echoOut.connect(bus.dry);
    chain(echoOut, gain(ctx, 0.45), bus.wet);
    chain(keysLP, gain(ctx, 0.5), this.echoIn);

    // ---- guitar: every note goes to guitarOut; the bed taps it, and so does each 'guitar' emitter
    this.guitarOut = gain(ctx, 1);
    this.bedGain = gain(ctx, 0);
    this.sBed = new Smooth(this.bedGain.gain, 0, 1.2);
    const bedPan = panner(ctx, 0.18);
    chain(this.guitarOut, this.bedGain, bedPan, bus.dry);
    chain(this.bedGain, gain(ctx, 0.75), bus.wet);
    chain(this.bedGain, gain(ctx, 0.22), this.echoIn);

    // equal-power cross-fade curves for the pad
    const N = 48;
    this.curveIn = new Float32Array(N);
    this.curveOut = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      this.curveIn[i] = Math.sin(0.5 * Math.PI * i / (N - 1));
      this.curveOut[i] = Math.cos(0.5 * Math.PI * i / (N - 1));
    }
    this.curveOut[N - 1] = 0;
    this._curves = new Map();
  }

  /**
   * Starts the piece: beat 0 is at t0.
   * @param {number} t0
   */
  start(t0) {
    const e = this.e;
    this.t0 = t0;
    if (e.log) {
      e.log.bpm = this.bpm;
      e.log.t0 = t0;
    }
    e.addProcess(t0, () => {
      const k = this.nextSlot++;
      for (const ev of this.compose(k)) this.queue.push(ev);
      this.queue.sort((a, b) => a.t - b.t);
      return this.slotTime(k + 1);
    });
    // the pad filter breathes inside the range of the current section
    const cutRng = this.rng.fork('cutoff');
    let cut = 700;
    this.padFilter.frequency.setValueAtTime(cut, t0);
    e.addProcess(t0, (t, now) => {
      if (t < now) {
        t = now + 0.02;
        this.padFilter.frequency.setValueAtTime(cut, t);
      }
      const seg = cutRng.range(3, 6.5);
      cut = cutRng.range(this.cutRange[0], this.cutRange[1]);
      this.padFilter.frequency.linearRampToValueAtTime(cut, t + seg);
      return t + seg;
    });
  }

  /** @param {number} k slot index @returns {number} start time of that slot */
  slotTime(k) {
    return this.t0 + k * 8 * this.spb;
  }

  /** @returns {boolean} true while the music bus is audible */
  audible() {
    const s = this.e.state;
    return s.music * (s.bus.music === undefined ? 1 : s.bus.music) > 0.002;
  }

  /** @returns {boolean} true while anyone listens to the guitar (bed or a 'guitar' emitter in range) */
  guitarAudible() {
    return this.guitarUsers > 0 || (this.audible() && this.bedTarget > 0.01);
  }

  /**
   * Follows the game state (about 30 times per second): bed-guitar level, and re-entry of the sustained
   * voices when the music comes back after having been silent.
   * @param {number} now
   */
  update(now) {
    const e = this.e;
    this.sBed.set(this.bedTarget * GTR_BED * e.trim('bed'), now);
    this.sPadOut.set(PAD_OUT * e.trim('pad'), now);
    this.sSubOut.set(e.trim('sub'), now);
    this.sKeysOut.set(e.trim('keys'), now);
    if (this.audible()) {
      if (this.curPad && this.curPad.pending) {
        this.curPad.pending = false;
        this.playPad(this.curPad, now);
      }
      if (this.curSub && this.curSub.pending) {
        this.curSub.pending = false;
        this.playSub(this.curSub, now);
      }
    }
  }

  /**
   * Turns the composed events that fall inside the look-ahead window into audio nodes.
   * @param {number} now @param {number} horizon
   */
  pump(now, horizon) {
    const q = this.queue;
    while (q.length && q[0].t < horizon) this.realize(q.shift(), now);
  }

  realize(ev, now) {
    const e = this.e;
    switch (ev.type) {
      case 'section':
        this.cutRange = ev.def.cutoff;
        this.bedTarget = ev.def.bed;
        break;
      case 'chord':
        this.curChord = ev.name;
        this.curSection = ev.section;
        if (e.log) e.log.chords.push({ t: ev.t, name: ev.name, beats: ev.beats, section: ev.section });
        break;
      case 'pad':
        this.curPad = ev;
        if (this.audible()) this.playPad(ev, now); else ev.pending = true;
        break;
      case 'sub':
        this.curSub = ev;
        if (this.audible()) this.playSub(ev, now); else ev.pending = true;
        break;
      case 'key':
        if (this.audible() && ev.t > now - 0.08) this.playKey(ev, Math.max(ev.t, now + 0.005));
        break;
      case 'gtr':
        if (this.guitarAudible() && ev.t > now - 0.08) this.playGtr(ev, Math.max(ev.t, now + 0.005));
        break;
      default:
    }
  }

  // ------------------------------------------------------------------------------------------ voices

  scaledCurve(base, level) {
    const key = (base === this.curveIn ? 'i' : 'o') + level;
    let c = this._curves.get(key);
    if (!c) {
      c = base.map((v) => v * level);
      this._curves.set(key, c);
    }
    return c;
  }

  /** One pad chord: two detuned oscillators per note (one left, one right), equal-power fades. */
  playPad(ev, now) {
    const e = this.e;
    const ctx = e.ctx;
    let t = ev.t;
    let dur = ev.dur;
    if (t < now) {
      dur -= now + 0.02 - t;
      t = now + 0.02;
    }
    if (dur < XF + 0.05) return;
    const gl = gain(ctx, 0);
    const gr = gain(ctx, 0);
    gl.connect(this.padL);
    gr.connect(this.padR);
    const sources = [];
    const nodes = [gl, gr];
    const end = t + dur + XF + 0.03;
    const wave = e.wave('pad');
    const rng = this.voiceRng;
    ev.notes.forEach((m, i) => {
      const f = midiToFreq(m);
      const det = 4 + 3.5 * rng();
      const amp = PAD_AMP * (1 - 0.07 * i);
      for (const side of [-1, 1]) {
        const o = ctx.createOscillator();
        o.setPeriodicWave(wave);
        o.frequency.value = f;
        o.detune.value = side * det + rng.range(-1, 1);
        const g = gain(ctx, amp);
        chain(o, g, side < 0 ? gl : gr);
        o.start(t);
        o.stop(end);
        sources.push(o);
        nodes.push(g);
      }
      if (e.log) e.log.notes.push({ t, kind: 'pad', midi: m, vel: ev.level });
    });
    const cin = this.scaledCurve(this.curveIn, ev.level);
    const cout = this.scaledCurve(this.curveOut, ev.level);
    for (const g of [gl, gr]) {
      g.gain.setValueCurveAtTime(cin, t, XF);
      g.gain.setValueCurveAtTime(cout, t + dur, XF);
    }
    e.track(sources, nodes, t, end);
  }

  /** One sub-bass note: a sine on the root plus a faint filtered triangle an octave up (for small speakers). */
  playSub(ev, now) {
    const e = this.e;
    const ctx = e.ctx;
    let t = ev.t;
    let dur = ev.dur;
    if (t < now) {
      dur -= now + 0.02 - t;
      t = now + 0.02;
    }
    if (dur < 0.6) return;
    const f = midiToFreq(ev.midi);
    const o = ctx.createOscillator();
    o.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = f * 2;
    const g2 = gain(ctx, 0.22);
    const lp = biquadNode(ctx, 'lowpass', 240, -3);
    const g = gain(ctx, 0);
    chain(o, g, this.subOut);
    chain(o2, g2, lp, g);
    g.gain.setTargetAtTime(ev.level * SUB_LEVEL, t, 0.22);
    g.gain.setTargetAtTime(0, t + dur - 0.25, 0.28);
    const end = t + dur + 1.9;
    o.start(t); o.stop(end);
    o2.start(t); o2.stop(end);
    e.track([o, o2], [g2, lp, g], t, end);
    if (e.log) e.log.notes.push({ t, kind: 'sub', midi: ev.midi, vel: ev.level });
  }

  /** One glassy key: a sine carrier phase-modulated by a sine two octaves above whose index dies away fast. */
  playKey(ev, t) {
    const e = this.e;
    const ctx = e.ctx;
    const f = midiToFreq(ev.midi);
    const car = ctx.createOscillator();
    car.frequency.value = f;
    car.detune.value = this.voiceRng.range(-2.5, 2.5);
    const mod = ctx.createOscillator();
    mod.frequency.value = f * 4;
    const dev = gain(ctx, 0);
    const index = clamp(1.15 * ev.vel * Math.sqrt(620 / f), 0.25, 1.4);
    dev.gain.setValueAtTime(index * f * 4, t);
    dev.gain.setTargetAtTime(0.1 * f * 4, t, 0.16);
    chain(mod, dev, car.frequency);
    const g = gain(ctx, 0);
    const tau = 1.25 * Math.pow(440 / f, 0.35);
    const peak = KEYS_PEAK * Math.pow(ev.vel, 1.3);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.006);
    g.gain.setTargetAtTime(0, t + 0.006, tau);
    // after 4.6 time constants (-40 dB) hurry the rest of the way to silence
    g.gain.setTargetAtTime(0, t + 0.006 + tau * 4.6, 0.06);
    const p = panner(ctx, ev.pan);
    chain(car, g, p, this.keysOut);
    const end = t + tau * 4.6 + 0.5;
    car.start(t); car.stop(end);
    mod.start(t); mod.stop(end);
    e.track([car, mod], [dev, g, p], t, end);
    if (e.log) e.log.notes.push({ t, kind: 'key', midi: ev.midi, vel: ev.vel });
  }

  /** One guitar note: a pre-rendered plucked string, darker when played softly, damped at ev.off. */
  playGtr(ev, t) {
    const e = this.e;
    const ctx = e.ctx;
    const { buffer, rate } = e.pluck(ev.midi);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate * (1 + this.voiceRng.range(-0.0007, 0.0007));
    const lp = biquadNode(ctx, 'lowpass', 650 + 4600 * Math.pow(ev.vel, 1.5), -3);
    const g = gain(ctx, GTR_AMP * Math.pow(ev.vel, 1.6));
    chain(src, lp, g, this.guitarOut);
    src.start(t);
    let end = t + buffer.duration / rate + 0.02;
    if (ev.off < end - 0.1) {
      g.gain.setTargetAtTime(0, Math.max(ev.off, t + 0.05), 0.045);
      end = Math.max(ev.off, t + 0.05) + 0.4;
    }
    src.stop(end);
    // a new note on the same string damps the one still ringing there
    const prev = this.ringing[ev.str];
    if (prev && prev.end > t) prev.g.gain.setTargetAtTime(0, Math.max(t - 0.004, prev.t + 0.03), 0.03);
    this.ringing[ev.str] = { g, t, end };
    e.track([src], [lp, g], t, end);
    if (e.log) e.log.notes.push({ t, kind: 'gtr', midi: ev.midi, vel: ev.vel });
  }

  // ------------------------------------------------------------------------------------- composition

  /**
   * Section played at a given section index: the intro once, then the loop.
   * @param {number} index
   * @returns {{def: SectionDef, cycle: number}}
   */
  sectionAt(index) {
    if (index <= 0) return { def: INTRO, cycle: 0 };
    return { def: LOOP[(index - 1) % LOOP.length], cycle: Math.floor((index - 1) / LOOP.length) };
  }

  /**
   * Chords of slot s (0..3) of a section.
   * @returns {{chord: ChordDef, key: string, beat: number, beats: number}[]}
   */
  slotChords(def, s) {
    const prog = PROGS[def.prog];
    const out = [];
    let beat = 0;
    for (const [key, beats] of prog) {
      if (beat >= s * 8 && beat < (s + 1) * 8) out.push({ chord: CHORDS[key], key, beat: beat - s * 8, beats });
      beat += beats;
    }
    return out;
  }

  /** Motifs of a cycle of the form. The theme is kept for two cycles, so it comes back before it changes. */
  motifsFor(cycle) {
    if (!this._motifs[cycle]) {
      const tr = this.rng.fork('theme' + (cycle >> 1));
      const lr = this.rng.fork('lift' + cycle);
      const make = (rng, kind) => {
        const rhythm = rng.pick(RHYTHMS[kind]);
        return {
          rhythm,
          contour: rng.pick(CONTOURS[rhythm.length]),
          start: (kind === 'lift' ? 71 : 72) + rng.int(6),
          vel: rhythm.map((b, i) => (i === 0 ? 1 : 0.8 + 0.12 * rng())),
        };
      };
      const theme = make(tr, 'theme');
      // variation: last note delayed by a dotted eighth, shape mirrored, a third higher
      const rhythm2 = theme.rhythm.slice();
      rhythm2[rhythm2.length - 1] += 0.75;
      const mirror = tr.chance(0.6);
      const theme2 = {
        rhythm: rhythm2,
        contour: mirror ? theme.contour.map((c) => 2 * theme.contour[0] - c) : theme.contour,
        start: theme.start + (mirror ? 5 : 3),
        vel: theme.vel,
      };
      this._motifs[cycle] = { theme, theme2, lift: make(lr, 'lift') };
    }
    return this._motifs[cycle];
  }

  /**
   * Composes slot k: returns its events (unsorted). The conductor calls it for k = 0, 1, 2... in order; the
   * result depends only on the seed and on that order (the keys remember their last note), never on what the
   * player does, so the piece is the same in every run with the same seed.
   * @param {number} k
   * @returns {Object[]}
   */
  compose(k) {
    const spb = this.spb;
    const tSlot = this.slotTime(k);
    const s = k % 4;
    const sec = this.sectionAt(Math.floor(k / 4));
    const def = sec.def;
    const chords = this.slotChords(def, s);
    const nextChord = this.slotChords(this.sectionAt(Math.floor((k + 1) / 4)).def, (k + 1) % 4)[0].chord;
    const rng = this.rng.fork('slot' + k);
    const ev = [{ type: 'section', t: tSlot - 0.001, def }];
    for (const c of chords) {
      const t = tSlot + c.beat * spb;
      ev.push({ type: 'chord', t, name: c.chord.name, beats: c.beats, section: def.name });
      ev.push({ type: 'pad', t, dur: c.beats * spb, notes: def.thin ? c.chord.pad.slice(1) : c.chord.pad, level: def.pad });
      if (def.sub[s]) ev.push({ type: 'sub', t, dur: c.beats * spb, midi: c.chord.sub, level: 1 });
    }
    this.composeKeys(ev, sec, s, chords, tSlot, rng.fork('keys'));
    this.composeGuitar(ev, sec, s, chords, nextChord, tSlot, rng.fork('gtr'));
    return ev;
  }

  composeKeys(ev, sec, s, chords, tSlot, rng) {
    const spb = this.spb;
    const motifs = this.motifsFor(sec.cycle);
    const c0 = chords[0].chord;
    let side = rng.chance(0.5) ? 1 : -1;
    const add = (beat, midi, vel) => {
      side = -side;
      ev.push({
        type: 'key', t: tSlot + beat * spb + rng.gauss() * 0.004, midi,
        vel: clamp(vel * (1 + rng.gauss() * 0.06), 0.25, 1), pan: side * rng.range(0.1, 0.4),
      });
      this.lastKey = midi;
    };
    const motif = (m, chord, vel, count) => {
      const lad = ladder(chord, 67, 91, 0.6);
      const i0 = nearestIndex(lad, m.start);
      const n = Math.min(count || m.rhythm.length, m.rhythm.length);
      for (let i = 0; i < n; i++) add(m.rhythm[i], lad[clamp(i0 + m.contour[i], 0, lad.length - 1)], vel * m.vel[i]);
    };
    // closing figure over the two cadence chords: e.g. F -> E (the Phrygian b9 falling to the root), then B / G#
    const tail = (vel, full) => {
      const a = chords[0].chord;
      const b = chords[chords.length - 1].chord;
      const n1 = nearestWithPc([a.tail[0]], this.lastKey + 1, 69, 86);
      add(0, n1, vel);
      let ref = n1;
      if (full) {
        ref = nearestWithPc([a.tail[1]], n1 - 1, 67, 86);
        add(1.5, ref, vel * 0.85);
      }
      const n3 = nearestWithPc([b.tail[0]], ref - 2, 64, 84);
      add(4, n3, vel * 0.9);
      if (full && rng.chance(0.45)) add(5.5, nearestWithPc([b.tail[2]], n3 + 3, 64, 86), vel * 0.7);
    };
    switch (sec.def.keys) {
      case 'pickup':
        if (s === 3) tail(0.55, false);
        break;
      case 'theme':
        if (s <= 1) motif(motifs.theme, c0, 0.8);
        else if (s === 2) add(0, nearestWithPc(c0.stable, motifs.theme.start + 2, 69, 84), 0.62);
        else tail(0.72, true);
        break;
      case 'theme2':
        if (s <= 1) motif(motifs.theme2, c0, 0.8);
        else if (s === 2) motif(motifs.theme2, c0, 0.7, 2);
        else tail(0.72, true);
        break;
      case 'lift':
        if (s <= 2) motif(motifs.lift, c0, 0.78 + 0.04 * s);
        else tail(0.78, true);
        break;
      case 'home':
        if (s <= 1) {
          motif(motifs.theme, c0, 0.85);
          // a faint octave sparkle on the first note of the theme
          const lad = ladder(c0, 67, 91, 0.6);
          const first = lad[clamp(nearestIndex(lad, motifs.theme.start) + motifs.theme.contour[0], 0, lad.length - 1)];
          if (first + 12 <= 93) ev.push({ type: 'key', t: tSlot + motifs.theme.rhythm[0] * spb + 0.012, midi: first + 12, vel: 0.3, pan: -side * 0.3 });
        } else if (s === 2) motif(motifs.theme, c0, 0.72, 3);
        else tail(0.75, true);
        break;
      case 'sparse':
        if (s === 0) add(0, nearestWithPc(c0.stable, 79, 72, 86), 0.6);
        else if (s === 2) add(2, nearestWithPc(c0.stable, this.lastKey - 2, 69, 84), 0.55);
        else if (s === 3) tail(0.6, false);
        break;
      default:
    }
  }

  composeGuitar(ev, sec, s, chords, nextChord, tSlot, rng) {
    const spb = this.spb;
    const plan = GTR_PLANS[sec.def.gtr][s];
    const names = [];
    const weights = [];
    for (let i = 0; i < plan.length; i += 2) {
      names.push(plan[i]);
      weights.push(plan[i + 1]);
    }
    const pattern = names[rng.weighted(weights)];
    /** @type {{b: number, dt?: number, midi: number, vel: number, str: (number|string)}[]} */
    const notes = [];
    const a = chords[0].chord;
    const b = chords[chords.length - 1].chord;
    const top = (c) => c.gtr.length - 1;

    const arpUp = (c, b0, beats, v) => {
      const sh = c.gtr;
      const tp = top(c);
      const idx = sh.length >= 5 ? [0, 1, 2, 3, tp, 3] : [0, 1, 2, tp, 2, 1];
      idx.forEach((i, k) => notes.push({ b: b0 + k * 0.5, midi: sh[i], vel: (k === 0 ? 0.78 : 0.5 + 0.03 * k) * v, str: i }));
      if (beats >= 8 && rng.chance(0.6)) {
        notes.push({ b: b0 + 4, midi: sh[1], vel: 0.5 * v, str: 1 });
        notes.push({ b: b0 + 4.5, midi: sh[2], vel: 0.5 * v, str: 2 });
        notes.push({ b: b0 + 5, midi: sh[Math.min(3, tp)], vel: 0.54 * v, str: Math.min(3, tp) });
        notes.push({ b: b0 + 6, midi: sh[tp], vel: 0.6 * v, str: tp });
      }
    };
    const arpSlow = (c, b0, beats, v) => {
      const sh = c.gtr;
      const tp = top(c);
      notes.push({ b: b0, midi: sh[0], vel: 0.72 * v, str: 0 });
      notes.push({ b: b0 + 1, midi: sh[2], vel: 0.5 * v, str: 2 });
      notes.push({ b: b0 + 2, midi: sh[Math.min(3, tp)], vel: 0.52 * v, str: Math.min(3, tp) });
      notes.push({ b: b0 + 3, midi: sh[tp], vel: 0.58 * v, str: tp });
      if (beats >= 8) {
        if (rng.chance(0.7)) notes.push({ b: b0 + 4.5, midi: sh[2], vel: 0.45 * v, str: 2 });
        if (rng.chance(0.6)) notes.push({ b: b0 + 6, midi: sh[tp], vel: 0.5 * v, str: tp });
      }
    };
    const bass = (c, b0, v) => notes.push({ b: b0, midi: c.gtr[0], vel: 0.72 * v, str: 0 });
    const strum = (c, b0, v, up) => {
      const sh = c.gtr;
      const order = up ? [top(c), top(c) - 1, top(c) - 2] : sh.map((m, i) => i);
      const gap = rng.range(0.016, 0.026);
      order.forEach((i, k) => notes.push({ b: b0, dt: k * gap, midi: sh[i], vel: (up ? 0.42 : 0.7) * v * (1 - 0.05 * k), str: i }));
    };
    // a short tune on the top strings: steps along the scale, starting and ending on chord tones
    const melody = (c, b0, n, v) => {
      const sl = scaleLadder(c, 57, 77);
      const starts = sl.filter((m) => (c.w[m % 12] || 0) >= 0.8 && m >= 62 && m <= 72);
      let i0 = sl.indexOf(rng.pick(starts.length ? starts : sl));
      const shapes = n <= 3 ? [[0, 1, 0], [0, -1, -2], [0, 2, 1], [0, -1, 0]]
        : n === 4 ? [[0, 1, 2, 1], [0, -1, -2, -1], [0, 2, 1, 0], [0, -1, 1, 0], [0, 1, -1, -2]]
          : [[0, 1, 2, 1, 0], [0, -1, -2, -1, -2], [2, 1, 0, 1, 2], [0, 1, 2, 3, 2]];
      const shape = rng.pick(shapes);
      i0 = clamp(i0, 2, sl.length - 4);
      shape.forEach((d, k) => {
        let m = sl[clamp(i0 + d, 0, sl.length - 1)];
        if (k === shape.length - 1) m = nearestWithPc(c.stable, m, 57, 77);
        notes.push({ b: b0 + k * 0.5, midi: m, vel: (0.56 + 0.05 * (k === 0 ? 1 : 0) + 0.06 * rng()) * v, str: 'm' });
      });
    };
    // six sixteenths coming down the scale of the chord they sound over, landing on a tone of the chord that
    // follows (the E of the cadence): the last step into the landing note is always the scale note just above it
    const run = (over, c, landBeat, v) => {
      const sl = scaleLadder(over, 52, 79);
      const lands = [];
      for (let m = 56; m <= 68; m++) if (c.stable.indexOf(m % 12) >= 0) lands.push(m);
      const land = rng.pick(lands);
      let li = 0;
      while (li + 1 < sl.length && sl[li + 1] <= land) li++;
      const shape = rng.pick([[6, 5, 4, 3, 2, 1], [4, 3, 2, 3, 2, 1], [2, 3, 4, 3, 2, 1], [5, 4, 3, 4, 2, 1], [3, 2, 1, 2, 3, 1]]);
      shape.forEach((d, k) => notes.push({ b: landBeat - (6 - k) * 0.25, midi: sl[clamp(li + d, 0, sl.length - 1)], vel: (0.5 + 0.035 * k) * v, str: 'm' }));
      notes.push({ b: landBeat, midi: land, vel: 0.74 * v, str: 'm' });
    };

    switch (pattern) {
      case 'arpUp': arpUp(a, 0, 8, 1); break;
      case 'arpSlow': arpSlow(a, 0, 8, 1); break;
      case 'bass':
        bass(a, 0, 1);
        if (rng.chance(0.5)) notes.push({ b: 3, midi: a.gtr[1], vel: 0.45, str: 1 });
        break;
      case 'strumArp':
        strum(a, 0, 1, false);
        notes.push({ b: 1.5, midi: a.gtr[top(a)], vel: 0.5, str: top(a) });
        notes.push({ b: 2, midi: a.gtr[top(a) - 1], vel: 0.46, str: top(a) - 1 });
        if (rng.chance(0.5)) strum(a, 4, 0.8, true);
        break;
      case 'answer':
        bass(a, 0, 1);
        if (rng.chance(0.5)) notes.push({ b: 1, midi: a.gtr[2], vel: 0.46, str: 2 });
        melody(a, 4 + (rng.chance(0.5) ? 0.5 : 0), 4 + rng.int(2), 1);
        break;
      case 'melody':
        bass(a, 0, 1);
        melody(a, 1, 3, 0.95);
        melody(a, 4.5, 4, 1);
        break;
      case 'cadence':
        bass(a, 0, 1);
        notes.push({ b: 1, midi: a.gtr[3], vel: 0.5, str: 3 });
        notes.push({ b: 2, midi: a.gtr[4], vel: 0.52, str: 4 });
        bass(b, 4, 0.95);
        notes.push({ b: 5, midi: b.gtr[3], vel: 0.52, str: 3 });
        notes.push({ b: 6, midi: b.gtr[top(b)], vel: 0.5, str: top(b) });
        break;
      case 'cadenceRun':
        bass(a, 0, 1);
        notes.push({ b: 1, midi: a.gtr[3], vel: 0.5, str: 3 });
        notes.push({ b: 1.5, midi: a.gtr[4], vel: 0.5, str: 4 });
        run(a, b, 4, 1);
        bass(b, 4, 0.9);
        if (rng.chance(0.5)) notes.push({ b: 6, midi: b.gtr[top(b)], vel: 0.45, str: top(b) });
        break;
      case 'cadenceStrum':
        strum(a, 0, 0.95, false);
        notes.push({ b: 1.5, midi: a.gtr[top(a)], vel: 0.48, str: top(a) });
        run(a, b, 4, 1);
        strum(b, 4, 0.9, false);
        break;
      default: // rest
    }

    // let ring, except: a note that does not fit the following chord is damped at the chord change
    for (const n of notes) {
      const span = chords.length > 1 && n.b >= chords[1].beat ? 1 : 0;
      const follow = span + 1 < chords.length ? chords[span + 1].chord : nextChord;
      const endBeat = chords[span].beat + chords[span].beats;
      const fits = (follow.w[n.midi % 12] || 0) >= 0.5;
      ev.push({
        type: 'gtr',
        t: tSlot + n.b * spb + (n.dt || 0) + rng.gauss() * 0.005,
        midi: n.midi,
        vel: clamp(n.vel * (1 + rng.gauss() * 0.07), 0.2, 1),
        str: n.str,
        off: fits ? Infinity : tSlot + endBeat * spb - 0.03,
      });
    }
  }
}
