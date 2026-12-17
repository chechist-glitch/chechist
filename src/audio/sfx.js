// AZAHAR audio - one-shot sound effects, all synthesised on the spot from oscillators and noise excerpts:
// wet footsteps, thunder, a distant elevated train, an electric scooter passing with Doppler, speech blips,
// UI ticks, a flashlight switch, a cat and a door. Every trigger draws fresh random numbers, so no two
// footsteps (or meows) are the same.

import { gain, biquadNode, panner, chain, envPerc, envAHR } from './graph.js';
import { clamp, lerp } from './dsp.js';

/** Output levels (linear) per one-shot family. */
const LEVEL = {
  step: 0.4, thunder: 1.0, train: 0.42, scooter: 0.36, talk: 0.22, ui: 0.12, flashlight: 0.2, meow: 0.22, door: 0.42,
};

/** Names accepted by trigger(). */
export const ONE_SHOTS = ['step', 'thunder', 'train', 'scooter', 'talk', 'ui', 'flashlight', 'meow', 'door'];

/** Collects the sources and nodes of one sound so the engine can free them together when it has ended. */
class Group {
  constructor(engine) {
    this.e = engine;
    this.sources = [];
    this.nodes = [];
    this.taps = [];
    this.t0 = Infinity;
    this.t1 = 0;
  }

  /** Registers nodes; returns the first. */
  n(...nodes) {
    for (const x of nodes) this.nodes.push(x);
    return nodes[0];
  }

  /** Starts and stops a source (offset / dur only for buffer sources). */
  s(src, tStart, tStop, offset, dur) {
    if (offset !== undefined) src.start(tStart, offset, dur); else src.start(tStart);
    src.stop(tStop);
    this.sources.push(src);
    if (tStart < this.t0) this.t0 = tStart;
    if (tStop > this.t1) this.t1 = tStop;
    return src;
  }

  /** Connects a shared, always-running node into this group (disconnected again at the end). */
  tap(from, to) {
    from.connect(to);
    this.taps.push([from, to]);
  }

  done() {
    this.e.track(this.sources, this.nodes, this.t0, this.t1, this.taps);
  }
}

export class Sfx {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine) {
    this.e = engine;
    this.rng = engine.rng.fork('sfx');
    this.foot = 0;
    this.lastTalk = -1;
  }

  /**
   * Plays a one-shot.
   * @param {string} name   one of ONE_SHOTS
   * @param {Object} [opts] see createAudio().trigger for the options of each sound
   * @returns {boolean} false if the name is unknown
   */
  trigger(name, opts) {
    if (ONE_SHOTS.indexOf(name) < 0) return false;
    this[name](opts || {}, this.e.now() + 0.012);
    return true;
  }

  /**
   * Output stage of a one-shot: level, optional placement at world x (opts.x / opts.radius), pan, reverb send.
   * @returns {GainNode} the node to connect the sound into
   */
  out(group, level, opts, wet, pan0) {
    const e = this.e;
    const ctx = e.ctx;
    let g = level * (typeof opts.gain === 'number' ? clamp(opts.gain, 0, 4) : 1);
    let pan = pan0 || 0;
    if (typeof opts.x === 'number') {
      const pl = e.place(opts.x, opts.radius || 900);
      g *= pl.gain;
      pan = clamp(pan + pl.pan, -1, 1);
    } else if (typeof opts.pan === 'number') pan = clamp(opts.pan, -1, 1);
    const o = gain(ctx, g);
    const p = panner(ctx, pan);
    chain(o, p, e.buses.sfx.dry);
    group.n(o, p);
    if (wet > 0) {
      const w = gain(ctx, wet);
      chain(o, w, e.buses.sfx.wet);
      group.n(w);
    }
    return o;
  }

  /** A filtered burst of white noise with a percussive envelope. Returns its end time. */
  noise(group, dest, t, o) {
    const e = this.e;
    const ctx = e.ctx;
    const src = ctx.createBufferSource();
    src.buffer = e.buf('white');
    src.playbackRate.value = o.rate || 1;
    const f = biquadNode(ctx, o.type || 'bandpass', o.f, o.q);
    const g = gain(ctx, 0);
    const dur = Math.min(1.6, o.attack + o.tau * 7.5 + 0.02);
    envPerc(g.gain, t, o.peak, o.attack, o.tau);
    chain(src, f, g, dest);
    group.n(f, g);
    group.s(src, t, t + dur, this.rng() * (src.buffer.duration - dur - 0.05), dur);
    return t + dur;
  }

  /** A sine / custom-wave tone gliding from f0 to f1 with a percussive envelope. Returns its end time. */
  tone(group, dest, t, o) {
    const e = this.e;
    const ctx = e.ctx;
    const osc = ctx.createOscillator();
    if (o.wave) osc.setPeriodicWave(e.wave(o.wave)); else osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.glide);
    const g = gain(ctx, 0);
    const end = envPerc(g.gain, t, o.peak, o.attack, o.tau) + 0.02;
    chain(osc, g, dest);
    group.n(g);
    group.s(osc, t, end);
    return end;
  }

  /** One short grain from a list of buffers. */
  grain(group, dest, list, t, rate, level, pan) {
    const ctx = this.e.ctx;
    const s = ctx.createBufferSource();
    s.buffer = list[this.rng.int(list.length)];
    s.playbackRate.value = rate;
    const g = gain(ctx, level);
    const p = panner(ctx, pan || 0);
    chain(s, g, p, dest);
    group.n(g, p);
    group.s(s, t, t + s.buffer.duration / rate + 0.02);
  }

  // -------------------------------------------------------------------------------------------------

  /** Footstep on wet pavement. opts: { wet 0..1 = 1, run = false, x, pan, gain } */
  step(o, t) {
    const rng = this.rng;
    const wet = o.wet === undefined ? 1 : clamp(o.wet, 0, 1);
    const run = !!o.run;
    this.foot ^= 1;
    const G = new Group(this.e);
    const dest = this.out(G, LEVEL.step * (run ? 1.25 : 1) * rng.range(0.78, 1.1), o, 0.06, (this.foot ? 0.07 : -0.07) + rng.range(-0.03, 0.03));
    // heel: a low thud that drops in pitch
    const f0 = (this.foot ? 122 : 108) * rng.range(0.9, 1.12) * (run ? 1.12 : 1);
    this.tone(G, dest, t, { f0, f1: f0 * 0.5, glide: 0.07, peak: 0.55, attack: 0.004, tau: 0.02 * rng.range(0.8, 1.3) });
    // sole: a short dry tap (stronger on dry ground)
    this.noise(G, dest, t, { f: rng.range(650, 1300), q: 1.2, peak: 0.7 * (1 - 0.45 * wet), attack: 0.002, tau: 0.008 * rng.range(0.8, 1.5), rate: rng.range(0.8, 1.2) });
    if (wet > 0.02) {
      // the splat of the water film, then the softer squish when the toe rolls off
      const t1 = t + rng.range(0.005, 0.012);
      this.noise(G, dest, t1, { f: rng.range(1700, 3300), q: 0.7, peak: 0.95 * wet * rng.range(0.7, 1.2), attack: 0.005, tau: rng.range(0.03, 0.058) * (run ? 0.8 : 1), rate: rng.range(0.85, 1.15) });
      const t2 = t + (run ? 0.06 : 0.1) * rng.range(0.85, 1.2);
      this.noise(G, dest, t2, { f: rng.range(900, 1600), q: 1, peak: 0.42 * wet * rng.range(0.6, 1.2), attack: 0.018, tau: rng.range(0.022, 0.04), rate: rng.range(0.7, 1) });
      // a few droplets thrown up
      const drops = wet > 0.5 ? rng.int(run ? 4 : 3) : 0;
      const drips = this.e.bufs('drips');
      for (let i = 0; i < drops; i++) {
        this.grain(G, dest, drips, t + rng.range(0.07, 0.24), rng.range(1.8, 3.2), rng.range(0.03, 0.09), rng.range(-0.5, 0.5));
      }
    }
    G.done();
  }

  /**
   * Thunder. opts: { distance 0..1 = 0.5 (0 = overhead crack, 1 = far rumble), delay (s between the trigger =
   * the flash and the sound; default 0.15 + 2.2 * distance), pan, gain }
   */
  thunder(o, t0) {
    const e = this.e;
    const ctx = e.ctx;
    const rng = this.rng;
    const d = o.distance === undefined ? 0.5 : clamp(o.distance, 0, 1);
    const t = t0 + (typeof o.delay === 'number' ? Math.max(0, o.delay) : 0.15 + 2.2 * d);
    const dur = 4.5 + 3 * d;
    const G = new Group(e);
    const dest = this.out(G, LEVEL.thunder * lerp(1, 0.3, Math.pow(d, 0.8)), o, 0.4, typeof o.pan === 'number' ? o.pan : rng.range(-0.35, 0.35));
    const src = ctx.createBufferSource();
    src.buffer = e.buf('brown');
    src.loop = true;
    const lp = biquadNode(ctx, 'lowpass', 400, -3);
    lp.frequency.setValueAtTime(lerp(2400, 420, d), t);
    lp.frequency.exponentialRampToValueAtTime(lerp(240, 130, d), t + 1.5 + d);
    const subLP = biquadNode(ctx, 'lowpass', 75, -3);
    const subGain = gain(ctx, 1.6);
    const env = gain(ctx, 0);
    chain(src, lp, env, dest);
    chain(src, subLP, subGain, env);
    // envelope: crack (near) or swell (far), then a rolling decay with a few random bumps
    const N = 220;
    const curve = new Float32Array(N);
    const attack = lerp(0.03, 0.6, d);
    const tau = lerp(1.1, 2.4, d);
    const bumps = [];
    for (let i = 3 + rng.int(4); i > 0; i--) bumps.push([rng.range(0.3, dur * 0.72), rng.range(0.12, 0.45), rng.range(0.25, 0.8)]);
    let max = 0;
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1) * dur;
      let roll = 0.5;
      for (const b of bumps) roll += b[2] * Math.exp(-Math.pow((x - b[0]) / b[1], 2));
      let v = (x < attack ? x / attack : Math.exp(-(x - attack) / tau)) * roll;
      const tail = (dur - x) / (dur * 0.2);
      if (tail < 1) v *= tail * tail;
      curve[i] = v;
      if (v > max) max = v;
    }
    for (let i = 0; i < N; i++) curve[i] /= max;
    curve[0] = 0;
    curve[N - 1] = 0;
    env.gain.setValueCurveAtTime(curve, t, dur);
    G.n(lp, subLP, subGain, env);
    G.s(src, t, t + dur + 0.05, rng() * src.buffer.duration);
    G.done();
  }

  /** A distant elevated train passing, about 8.5 s. opts: { dir: -1 | 1 = 1 (1 = left to right), gain } */
  train(o, t) {
    const e = this.e;
    const ctx = e.ctx;
    const rng = this.rng;
    const dir = o.dir === -1 ? -1 : 1;
    const dur = 8.5;
    const G = new Group(e);
    const dest = this.out(G, LEVEL.train, { gain: o.gain }, 0.3, 0);
    const pan = panner(ctx, -0.65 * dir);
    pan.pan.setValueAtTime(-0.65 * dir, t);
    pan.pan.linearRampToValueAtTime(0.65 * dir, t + dur);
    pan.connect(dest);
    const N = 96;
    const wide = new Float32Array(N);
    const narrow = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const s = Math.sin(Math.PI * i / (N - 1));
      wide[i] = Math.pow(s, 2.2);
      narrow[i] = Math.pow(s, 5);
    }
    wide[N - 1] = narrow[N - 1] = 0;
    const gWide = gain(ctx, 0);
    const gNarrow = gain(ctx, 0);
    gWide.gain.setValueCurveAtTime(wide, t, dur);
    gNarrow.gain.setValueCurveAtTime(narrow, t, dur);
    chain([gWide, gNarrow], pan);
    // rolling rumble
    const rumbleBP = biquadNode(ctx, 'bandpass', 95, 0.6);
    const rumble = gain(ctx, 2.2);
    G.tap(e.brown, rumbleBP);
    chain(rumbleBP, rumble, gWide);
    // wheels over the rail joints
    const clack = ctx.createBufferSource();
    clack.buffer = e.buf('clack');
    clack.loop = true;
    clack.playbackRate.value = rng.range(0.98, 1.1);
    const clackLP = biquadNode(ctx, 'lowpass', 430, -3);
    const clackGain = gain(ctx, 1.1);
    chain(clack, clackLP, clackGain, gNarrow);
    // traction motors: a soft whine that drops as it passes
    const whine = ctx.createOscillator();
    whine.setPeriodicWave(e.wave('motor'));
    const fw = rng.range(140, 152);
    whine.frequency.setValueAtTime(fw * 1.03, t);
    whine.frequency.linearRampToValueAtTime(fw * 0.97, t + dur);
    const whineLP = biquadNode(ctx, 'lowpass', 800, -3);
    const whineGain = gain(ctx, 0.1);
    chain(whine, whineLP, whineGain, gWide);
    // air and rail hiss
    const hissBP = biquadNode(ctx, 'bandpass', 1800, 0.5);
    const hiss = gain(ctx, 0.2);
    G.tap(e.pink, hissBP);
    chain(hissBP, hiss, gNarrow);
    G.n(pan, gWide, gNarrow, rumbleBP, rumble, clackLP, clackGain, whineLP, whineGain, hissBP, hiss);
    G.s(clack, t, t + dur + 0.05, rng() * clack.buffer.duration);
    G.s(whine, t, t + dur + 0.05);
    G.done();
  }

  /** An electric scooter passing on the wet road with Doppler, about 4.2 s. opts: { dir: -1 | 1 = 1, gain } */
  scooter(o, t) {
    const e = this.e;
    const ctx = e.ctx;
    const rng = this.rng;
    const dir = o.dir === -1 ? -1 : 1;
    const dur = 4.2;
    const G = new Group(e);
    const dest = this.out(G, LEVEL.scooter, { gain: o.gain }, 0.12, 0);
    const N = 128;
    const amp = new Float32Array(N);
    const freq = new Float32Array(N);
    const pans = new Float32Array(N);
    const cut = new Float32Array(N);
    const f0 = rng.range(250, 320);
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1);
      const s = (x - 0.5) * dur; // seconds from the moment it passes
      const a = 1 / (1 + Math.pow(s / 0.42, 2)) * Math.pow(Math.sin(Math.PI * x), 0.5);
      amp[i] = a;
      freq[i] = f0 * (1 - 0.065 * Math.tanh(s / 0.3));
      pans[i] = dir * 0.9 * Math.tanh(s / 0.5);
      cut[i] = 800 + 5200 * Math.pow(a, 0.8);
    }
    amp[0] = amp[N - 1] = 0;
    const pan = panner(ctx, pans[0]);
    pan.pan.setValueCurveAtTime(pans, t, dur);
    const env = gain(ctx, 0);
    env.gain.setValueCurveAtTime(amp, t, dur);
    const lp = biquadNode(ctx, 'lowpass', cut[0], -3);
    lp.frequency.setValueCurveAtTime(cut, t, dur);
    chain(lp, env, pan, dest);
    // motor whine
    const whine = ctx.createOscillator();
    whine.setPeriodicWave(e.wave('motor'));
    whine.frequency.setValueCurveAtTime(freq, t, dur);
    const whineGain = gain(ctx, 0.3);
    chain(whine, whineGain, lp);
    // tyres on the wet road
    const tyreBP = biquadNode(ctx, 'bandpass', 1900, 0.5);
    const tyreHP = biquadNode(ctx, 'highpass', 500, -3);
    const tyre = gain(ctx, 2.6);
    G.tap(e.pink, tyreBP);
    chain(tyreBP, tyreHP, tyre, lp);
    G.n(pan, env, lp, whineGain, tyreBP, tyreHP, tyre);
    G.s(whine, t, t + dur + 0.05);
    G.done();
  }

  /**
   * A soft speech blip, one per dialogue character (calls closer than 45 ms are dropped).
   * opts: { pitch = 1 (voice pitch factor: about 0.7 deep .. 1.5 high), x, pan, gain }
   */
  talk(o, t) {
    if (t - this.lastTalk < 0.045) return;
    this.lastTalk = t;
    const e = this.e;
    const ctx = e.ctx;
    const rng = this.rng;
    const pitch = typeof o.pitch === 'number' ? clamp(o.pitch, 0.4, 2.5) : 1;
    const f = 205 * pitch * rng.range(0.94, 1.07);
    const G = new Group(e);
    const dest = this.out(G, LEVEL.talk, o, 0.03, 0);
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(e.wave('voice'));
    osc.frequency.setValueAtTime(f * rng.range(0.97, 1.05), t);
    osc.frequency.linearRampToValueAtTime(f * rng.range(0.92, 1.04), t + 0.06);
    const vowel = rng.pick([520, 680, 840, 1020, 1220]) * (0.85 + 0.15 * pitch);
    const f1 = biquadNode(ctx, 'bandpass', vowel, 3.5);
    const f2 = biquadNode(ctx, 'bandpass', vowel * 2.3, 5);
    const g2 = gain(ctx, 0.45);
    const env = gain(ctx, 0);
    const end = envAHR(env.gain, t, 1.6, 0.008, 0.02, 0.035);
    chain(osc, f1, env, dest);
    chain(osc, f2, g2, env);
    G.n(f1, f2, g2, env);
    G.s(osc, t, end + 0.01);
    G.done();
  }

  /** Interface tick. opts: { kind: 'tick' | 'confirm' | 'back' = 'tick', pitch = 1, gain } */
  ui(o, t) {
    const G = new Group(this.e);
    const dest = this.out(G, LEVEL.ui, o, 0.05, 0);
    const p = typeof o.pitch === 'number' ? o.pitch : 1;
    const pip = (tt, f, peak) => {
      this.tone(G, dest, tt, { f0: f * p, f1: f * p * 0.985, glide: 0.05, peak, attack: 0.003, tau: 0.03 });
      this.tone(G, dest, tt, { f0: f * p * 2, peak: peak * 0.22, attack: 0.002, tau: 0.014 });
    };
    if (o.kind === 'confirm') {
      pip(t, 880, 0.9);
      pip(t + 0.085, 1318.5, 1);
    } else if (o.kind === 'back') {
      pip(t, 880, 0.9);
      pip(t + 0.085, 659.3, 0.9);
    } else pip(t, 987.8 * this.rng.range(0.99, 1.01), 1);
    G.done();
  }

  /** Flashlight switch: click-clack. opts: { on = true, gain } */
  flashlight(o, t) {
    const rng = this.rng;
    const G = new Group(this.e);
    const dest = this.out(G, LEVEL.flashlight, o, 0.04, 0.05);
    const on = o.on !== false;
    const click = (tt, f, peak) => {
      this.noise(G, dest, tt, { f, q: 2.2, peak, attack: 0.001, tau: 0.004, rate: rng.range(0.9, 1.1) });
      this.tone(G, dest, tt, { f0: f * 0.16, f1: f * 0.12, glide: 0.02, peak: peak * 0.5, attack: 0.001, tau: 0.009 });
    };
    click(t, rng.range(2500, 2900) * (on ? 1 : 0.85), 1.4);
    click(t + rng.range(0.04, 0.055), rng.range(3100, 3600) * (on ? 1 : 0.8), 1);
    G.done();
  }

  /** A cat. opts: { pitch = 1, x, pan, gain } */
  meow(o, t) {
    const e = this.e;
    const ctx = e.ctx;
    const rng = this.rng;
    const dur = rng.range(0.55, 0.8);
    const base = rng.range(560, 680) * (typeof o.pitch === 'number' ? o.pitch : 1);
    const G = new Group(e);
    const dest = this.out(G, LEVEL.meow, o, 0.22, 0);
    const N = 64;
    const fc = new Float32Array(N);
    const a1 = new Float32Array(N);
    const a2 = new Float32Array(N);
    const amp = new Float32Array(N);
    const peakAt = rng.range(0.25, 0.38);
    for (let i = 0; i < N; i++) {
      const x = i / (N - 1);
      // "mi-a-ow": the pitch rises quickly, then falls below where it started
      const arch = x < peakAt ? Math.sin(0.5 * Math.PI * x / peakAt) : Math.cos(0.5 * Math.PI * (x - peakAt) / (1 - peakAt));
      const vib = x > 0.45 ? 0.012 * Math.sin(2 * Math.PI * 6.5 * x * dur) : 0;
      fc[i] = base * (0.8 + 0.42 * arch - 0.16 * x) * (1 + vib);
      a1[i] = 780 + 620 * Math.sin(Math.PI * Math.pow(x, 0.8));   // mouth opens and closes
      a2[i] = 1750 + 1100 * Math.sin(Math.PI * Math.pow(x, 0.6));
      amp[i] = Math.pow(Math.sin(Math.PI * Math.pow(x, 0.75)), 0.8);
    }
    amp[0] = amp[N - 1] = 0;
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(e.wave('voice'));
    osc.frequency.setValueCurveAtTime(fc, t, dur);
    const f1 = biquadNode(ctx, 'bandpass', a1[0], 4);
    f1.frequency.setValueCurveAtTime(a1, t, dur);
    const f2 = biquadNode(ctx, 'bandpass', a2[0], 6);
    f2.frequency.setValueCurveAtTime(a2, t, dur);
    const g2 = gain(ctx, 0.5);
    const hp = biquadNode(ctx, 'highpass', 380, -3);
    const env = gain(ctx, 0);
    env.gain.setValueCurveAtTime(amp, t, dur);
    chain(osc, f1, hp, env, dest);
    chain(osc, f2, g2, hp);
    G.n(f1, f2, g2, hp, env);
    G.s(osc, t, t + dur + 0.03);
    G.done();
  }

  /** A door: latch, a short creak, the thud of the leaf. opts: { creak = true, x, pan, gain } */
  door(o, t) {
    const e = this.e;
    const ctx = e.ctx;
    const rng = this.rng;
    const G = new Group(e);
    const dest = this.out(G, LEVEL.door, o, 0.14, 0);
    const latch = (tt, k) => {
      this.noise(G, dest, tt, { f: rng.range(2300, 2900), q: 2.5, peak: 0.5 * k, attack: 0.001, tau: 0.005, rate: 1 });
      this.tone(G, dest, tt, { f0: rng.range(820, 980), peak: 0.16 * k, attack: 0.001, tau: 0.012 });
    };
    latch(t, 1);
    latch(t + 0.035, 0.7);
    let tThud = t + 0.2;
    if (o.creak !== false) {
      // hinge: a stick-slip squeak (a saw tone chopped by a random envelope)
      const dur = rng.range(0.24, 0.34);
      const t1 = t + 0.07;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      const f = rng.range(170, 220);
      osc.frequency.setValueAtTime(f, t1);
      osc.frequency.linearRampToValueAtTime(f * rng.range(1.15, 1.4), t1 + dur);
      const bp = biquadNode(ctx, 'bandpass', rng.range(950, 1300), 4);
      const env = gain(ctx, 0);
      const N = 40;
      const curve = new Float32Array(N);
      for (let i = 1; i < N - 1; i++) curve[i] = Math.sin(Math.PI * i / (N - 1)) * (0.25 + 0.75 * rng());
      env.gain.setValueCurveAtTime(curve, t1, dur);
      const g = gain(ctx, 0.2);
      chain(osc, bp, env, g, dest);
      G.n(bp, env, g);
      G.s(osc, t1, t1 + dur + 0.02);
      tThud = t1 + dur + 0.03;
    }
    // the leaf meets the frame
    const f0 = rng.range(88, 104);
    this.tone(G, dest, tThud, { f0, f1: f0 * 0.6, glide: 0.09, peak: 1, attack: 0.004, tau: 0.05 });
    this.noise(G, dest, tThud, { type: 'lowpass', f: 420, q: -3, peak: 1.2, attack: 0.003, tau: 0.028, rate: 0.8 });
    latch(tThud + 0.018, 0.8);
    G.done();
  }
}
