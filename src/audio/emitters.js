// AZAHAR audio - positional emitters: things in the street that make a continuous sound (neon signs, the bar,
// the street guitarist, the churros stall, a vending machine, the drone, the fountain, the alley, an air
// conditioner). Each emitter is attenuated, dulled and panned by its distance to the listener; its voice (the
// nodes that make the sound) only exists while the listener is inside its radius.

import { gain, biquadNode, panner, chain, Smooth } from './graph.js';
import { clamp, xerp } from './dsp.js';

/** Fundamental of everything mains-powered: 49 Hz, so the 98 Hz hum is a G, in tune with the music. */
const MAINS = 49;

/**
 * Per type: level = linear gain of the whole voice at distance 0; wet = reverb send; lpNear / lpFar = cutoff of
 * the distance low-pass at distance 0 / at the edge of the radius.
 */
const TYPES = {
  neon: { level: 0.12, wet: 0.04, lpNear: 7000, lpFar: 900 },
  bar: { level: 0.5, wet: 0.08, lpNear: 6000, lpFar: 600 },
  guitar: { level: 1.0, wet: 0.3, lpNear: 9000, lpFar: 1300 },
  stall: { level: 0.3, wet: 0.05, lpNear: 7500, lpFar: 1200 },
  vending: { level: 0.2, wet: 0.03, lpNear: 5000, lpFar: 500 },
  drone: { level: 0.2, wet: 0.12, lpNear: 7000, lpFar: 1000 },
  fountain: { level: 0.42, wet: 0.1, lpNear: 8000, lpFar: 1000 },
  alley: { level: 0.5, wet: 0.45, lpNear: 6000, lpFar: 700 },
  ac: { level: 0.24, wet: 0.04, lpNear: 6000, lpFar: 700 },
};

/** Names of the emitter types. */
export const EMITTER_TYPES = Object.keys(TYPES);

/**
 * What a voice builder returns.
 * @typedef {Object} VoiceParts
 * @property {AudioScheduledSourceNode[]} sources   own sources (already started)
 * @property {AudioNode[]} nodes                    own nodes to disconnect at the end
 * @property {AudioNode[][]} taps                   connections from shared nodes: [[from, to], ...]
 * @property {{dead: boolean}[]} procs              scheduler processes to kill at the end
 * @property {(now: number, em: Object) => void} [update]  optional per-tick hook
 * @property {() => void} [close]                   optional hook called when the voice is retired
 */

export class Emitters {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine) {
    this.e = engine;
    this.rng = engine.rng.fork('emitters');
    this.count = 0;
  }

  /**
   * Creates / updates / retires the voices of all emitters in state.emitters (about 30 times per second).
   * @param {number} now
   */
  update(now) {
    const e = this.e;
    const list = e.state.emitters;
    for (let i = list.length - 1; i >= 0; i--) {
      const em = list[i];
      const def = TYPES[em.type];
      if (!def) continue;
      // (emitters of the game carry y and z: placed in depth, panned by their X on the screen)
      let pl;
      if (em.z !== undefined) {
        const q = e.place3(em.x, em.y || 0, em.z, em.radius, 30);
        pl = { gain: q.gain, pan: q.pan, u: Math.min(1, q.d / Math.max(1, em.radius)) };
      } else pl = e.place(em.x, em.radius);
      const wanted = !em._removed && em.enabled !== false && em.gain > 0 && pl.u < 1;
      let v = em._voice;
      if (v && v.engine !== e) v = em._voice = null; // voice of another engine (cannot happen in practice)
      if (wanted && !v) v = em._voice = this.open(em, def, pl, now);
      if (v) {
        const level = wanted ? pl.gain * clamp(em.gain, 0, 4) * def.level : 0;
        v.sGain.set(level, now);
        v.sLP.set(xerp(def.lpNear, def.lpFar, Math.pow(pl.u, 1.5)), now);
        v.sPan.set(pl.pan, now);
        if (v.parts.update) v.parts.update(now, em);
        if (wanted) v.idleSince = now;
        else if (now - v.idleSince > 0.7) {
          this.close(v, now);
          em._voice = null;
        }
      }
      if (em._removed && !em._voice) list.splice(i, 1);
    }
  }

  /** Builds the voice of an emitter: sound sources -> input -> distance low-pass -> distance gain -> pan -> bus. */
  open(em, def, pl, now) {
    const e = this.e;
    const ctx = e.ctx;
    const input = gain(ctx, 1);
    const lp = biquadNode(ctx, 'lowpass', xerp(def.lpNear, def.lpFar, Math.pow(pl.u, 1.5)), -3);
    const g = gain(ctx, 0);
    const pan = panner(ctx, pl.pan);
    const wet = gain(ctx, def.wet);
    chain(input, lp, g, pan, e.buses.emitters.dry);
    chain(g, wet, e.buses.emitters.wet);
    const id = this.count++;
    const rng = this.rng.fork(em.type + id);
    const parts = BUILDERS[em.type](e, em, input, rng, now + 0.01, id);
    if (parts.sources.length) e.noteSources(parts.sources.length, now + 0.01, Infinity);
    return {
      engine: e, input, lp, g, pan, wet, parts,
      t0: now + 0.01,
      idleSince: now,
      sGain: new Smooth(g.gain, 0, 0.12),
      sLP: new Smooth(lp.frequency, lp.frequency.value, 0.15, 15),
      sPan: new Smooth(pan.pan, pl.pan, 0.1, 0.004),
    };
  }

  /** Retires a voice whose distance gain has already faded to zero. */
  close(v, now) {
    const e = this.e;
    const parts = v.parts;
    for (const p of parts.procs) p.dead = true;
    if (parts.close) parts.close();
    const tStop = now + 0.1;
    const all = [v.input, v.lp, v.g, v.pan, v.wet].concat(parts.nodes);
    const cleanup = () => {
      for (const n of all) {
        try { n.disconnect(); } catch (err) { /* gone */ }
      }
      for (const [from, to] of parts.taps) {
        try { from.disconnect(to); } catch (err) { /* gone */ }
      }
    };
    if (parts.sources.length) {
      e.endSources(parts.sources.length, v.t0, tStop);
      let left = parts.sources.length;
      for (const s of parts.sources) {
        s.onended = () => {
          try { s.disconnect(); } catch (err) { /* gone */ }
          if (--left === 0) cleanup();
        };
        s.stop(tStop);
      }
    } else {
      // nothing of its own to wait for: cut the (silent) wiring a moment later. Live only, see Engine.later().
      e.later(tStop, cleanup);
    }
  }
}

/** A looping buffer source started at a random phase. */
function loopSource(e, name, rng, t, rate) {
  const s = e.ctx.createBufferSource();
  s.buffer = e.buf(name);
  s.loop = true;
  if (rate) s.playbackRate.value = rate;
  s.start(t, rng() * s.buffer.duration);
  return s;
}

/** An oscillator with one of the engine's custom waves. */
function waveOsc(e, wave, freq, t, detune) {
  const o = e.ctx.createOscillator();
  o.setPeriodicWave(e.wave(wave));
  o.frequency.value = freq;
  if (detune) o.detune.value = detune;
  o.start(t);
  return o;
}

/** Plays one grain (short buffer) into dest at time t. */
function grain(e, buffer, dest, t, rate, level) {
  const ctx = e.ctx;
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.playbackRate.value = rate;
  const g = gain(ctx, level);
  chain(s, g, dest);
  s.start(t);
  const end = t + buffer.duration / rate + 0.02;
  s.stop(end);
  e.track([s], [g], t, end);
}

/** @type {Object<string, (e: import('./engine.js').Engine, em: Object, out: GainNode, rng: import('./rng.js').Rng, t: number, id: number) => VoiceParts>} */
const BUILDERS = {
  // electrical hum + buzz, with tiny crackles and the odd flicker
  neon(e, em, out, rng, t, id) {
    const ctx = e.ctx;
    const o = waveOsc(e, 'neon' + (id % 3), MAINS, t, rng.range(-3, 3));
    const hp = biquadNode(ctx, 'highpass', 75, -3);
    const flick = gain(ctx, 1);
    chain(o, hp, flick, out);
    const crackles = e.bufs('crackles');
    const proc = e.addProcess(t + rng.range(0.3, 2.5), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      grain(e, crackles[rng.int(crackles.length)], out, tt, rng.range(0.8, 1.3), 0.5 * rng() * rng() + 0.06);
      if (rng.chance(0.35)) {
        flick.gain.setValueAtTime(1, tt);
        flick.gain.linearRampToValueAtTime(0.5, tt + 0.012);
        flick.gain.linearRampToValueAtTime(1, tt + 0.08);
      }
      return tt + 0.15 + rng.exp(1.7);
    });
    return { sources: [o], nodes: [hp, flick], taps: [], procs: [proc] };
  },

  // muffled crowd murmur, a faint television, glasses now and then
  bar(e, em, out, rng, t) {
    const ctx = e.ctx;
    const babble = loopSource(e, 'babble', rng, t);
    const muffle = biquadNode(ctx, 'lowpass', 850, -3);
    const sMuffle = new Smooth(muffle.frequency, 850, 0.2, 10);
    chain(babble, muffle, out);
    const tv = loopSource(e, 'tv', rng, t);
    const tvGain = gain(ctx, 0.16);
    chain(tv, tvGain, muffle);
    const clinkGain = gain(ctx, 1);
    const clinkLP = biquadNode(ctx, 'lowpass', 4200, -3);
    chain(clinkGain, clinkLP, out);
    const clinks = e.bufs('clinks');
    const proc = e.addProcess(t + rng.range(0.5, 3), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      grain(e, clinks[rng.int(clinks.length)], clinkGain, tt, rng.range(0.85, 1.2), rng.range(0.03, 0.1));
      return tt + 0.4 + rng.exp(2.6);
    });
    return {
      sources: [babble, tv], nodes: [muffle, tvGain, clinkGain, clinkLP], taps: [], procs: [proc],
      // em.muffle: 1 = door closed (default), 0 = door open
      update(now, emitter) {
        const m = emitter.muffle === undefined ? 1 : clamp(emitter.muffle, 0, 1);
        sMuffle.set(xerp(4500, 850, m), now);
      },
    };
  },

  // the notes come from the music module; the voice is only the wiring
  guitar(e, em, out) {
    const music = e.music;
    music.guitarOut.connect(out);
    music.guitarUsers++;
    return {
      sources: [], nodes: [], taps: [[music.guitarOut, out]], procs: [],
      close() { music.guitarUsers--; },
    };
  },

  // frying: crackling sizzle over the low roar of a gas burner
  stall(e, em, out, rng, t) {
    const ctx = e.ctx;
    const sizzle = loopSource(e, 'sizzle', rng, t);
    const lp = biquadNode(ctx, 'lowpass', 6500, -3);
    const move = gain(ctx, 1);
    chain(sizzle, lp, move, out);
    const proc = e.mover(move.gain, t, 0.9, 0.65, 1.1, 0.8, 2.5, rng.fork('m'));
    const bp = biquadNode(ctx, 'bandpass', 430, 0.6);
    const burner = gain(ctx, 0.55);
    chain(e.pink, bp, burner, out);
    return { sources: [sizzle], nodes: [lp, move, bp, burner], taps: [[e.pink, bp]], procs: [proc] };
  },

  // compressor hum of a vending machine, with a little motor rumble and fan
  vending(e, em, out, rng, t) {
    const ctx = e.ctx;
    const o = waveOsc(e, 'hum', MAINS, t, rng.range(-2, 2));
    const move = gain(ctx, 1);
    chain(o, move, out);
    const proc = e.mover(move.gain, t, 0.9, 0.7, 1, 2, 6, rng.fork('m'));
    const rumbleBP = biquadNode(ctx, 'bandpass', 118, 1.2);
    const rumble = gain(ctx, 0.9);
    chain(e.brown, rumbleBP, rumble, out);
    const fanBP = biquadNode(ctx, 'bandpass', 650, 0.5);
    const fan = gain(ctx, 0.22);
    chain(e.pink, fanBP, fan, out);
    return { sources: [o], nodes: [move, rumbleBP, rumble, fanBP, fan], taps: [[e.brown, rumbleBP], [e.pink, fanBP]], procs: [proc] };
  },

  // soft rotor whir with wobble: two rotor tones that beat, and the air they move
  drone(e, em, out, rng, t) {
    const ctx = e.ctx;
    const o1 = waveOsc(e, 'rotor', 172, t);
    const o2 = waveOsc(e, 'rotor', 183, t);
    const lp = biquadNode(ctx, 'lowpass', 2300, -3);
    const move = gain(ctx, 0.5);
    chain([o1, o2], lp, move, out);
    const p1 = e.mover(o1.detune, t, 0, -45, 45, 0.35, 1.1, rng.fork('d1'));
    const p2 = e.mover(o2.detune, t, 0, -45, 45, 0.35, 1.1, rng.fork('d2'));
    const p3 = e.mover(move.gain, t, 0.5, 0.38, 0.55, 0.4, 1.4, rng.fork('m'));
    const airBP = biquadNode(ctx, 'bandpass', 2300, 0.7);
    const air = gain(ctx, 0.5);
    chain(e.pink, airBP, air, out);
    return { sources: [o1, o2], nodes: [lp, move, airBP, air], taps: [[e.pink, airBP]], procs: [p1, p2, p3] };
  },

  // trickling water
  fountain(e, em, out, rng, t) {
    const ctx = e.ctx;
    const s = loopSource(e, 'fountain', rng, t);
    const hp = biquadNode(ctx, 'highpass', 260, -3);
    const move = gain(ctx, 1);
    chain(s, hp, move, out);
    const proc = e.mover(move.gain, t, 0.95, 0.75, 1.1, 1, 3, rng.fork('m'));
    return { sources: [s], nodes: [hp, move], taps: [], procs: [proc] };
  },

  // low wind funnelled between walls, drips echoing
  alley(e, em, out, rng, t) {
    const ctx = e.ctx;
    const windBP = biquadNode(ctx, 'bandpass', 300, 2.5);
    const wind = gain(ctx, 0.5);
    chain(e.pink, windBP, wind, out);
    const p1 = e.mover(windBP.frequency, t, 300, 190, 430, 1.5, 4.5, rng.fork('f'));
    const p2 = e.mover(wind.gain, t, 0.5, 0.2, 1.1, 1.5, 5, rng.fork('g'));
    const lowLP = biquadNode(ctx, 'lowpass', 120, -3);
    const low = gain(ctx, 0.9);
    chain(e.brown, lowLP, low, out);
    const drips = e.bufs('drips');
    const p3 = e.addProcess(t + rng.range(0.2, 1.5), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      grain(e, drips[rng.int(drips.length)], out, tt, rng.range(0.55, 1.05), rng.range(0.1, 0.45));
      return tt + 0.25 + rng.exp(1.3);
    });
    return { sources: [], nodes: [windBP, wind, lowLP, low], taps: [[e.pink, windBP], [e.brown, lowLP]], procs: [p1, p2, p3] };
  },

  // air conditioner: motor hum, air flow and a grille that rattles on and off
  ac(e, em, out, rng, t) {
    const ctx = e.ctx;
    const o = waveOsc(e, 'hum', MAINS, t, -28 + rng.range(-3, 3));
    const hum = gain(ctx, 0.7);
    chain(o, hum, out);
    const flowLP = biquadNode(ctx, 'lowpass', 1100, -3);
    const flow = gain(ctx, 0.75);
    chain(e.pink, flowLP, flow, out);
    const rattle = loopSource(e, 'rattle', rng, t, rng.range(0.94, 1.06));
    const rattleBP = biquadNode(ctx, 'bandpass', 1650, 0.8);
    const rattleGain = gain(ctx, 0.3);
    chain(rattle, rattleBP, rattleGain, out);
    const proc = e.mover(rattleGain.gain, t, 0.3, 0.05, 0.65, 1.5, 5, rng.fork('r'));
    return { sources: [o, rattle], nodes: [hum, flowLP, flow, rattleBP, rattleGain], taps: [[e.pink, flowLP]], procs: [proc] };
  },
};
