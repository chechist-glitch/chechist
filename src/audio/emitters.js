// AZAHAR audio - positional emitters: things that make a continuous sound - neon signs, air conditioners, fans,
// vending machines, the venues (a club thumping, a bar, the arcades, the noodle bar, the laundry...), the guitarist,
// the cars and the hover cars on the road and the flyers in the sky (with Doppler), fires, rain drumming on metal
// and glass, gutters, a crowd, a car alarm, and the tools of the player (the saw's disc, the magnet, the harpoon's
// winch, the traveller's gadgets).
// Each emitter is placed in 3D by engine.place3 (x, y, z, the room it is in): attenuated, dulled, wetted and panned
// from the camera, muffled through walls; its voice (the nodes that make the sound) only exists while it is within
// its radius, and only the MAX_VOICES loudest have one (the rest wait, silent and free).

import { gain, biquadNode, panner, chain, Smooth } from './graph.js';
import { clamp, xerp } from './dsp.js';

/** Fundamental of everything mains-powered: 49 Hz, so the 98 Hz hum is a G, in tune with the music. */
const MAINS = 49;
/** At most this many emitters sound at once (the loudest), and at most this many of their grains. */
const MAX_VOICES = 16;
const GRAIN_MAX = 24;
/** Doppler: the speed of sound used for the pitch shift, world px/s (exaggerated: the street's speeds are small). */
const DOPPLER_C = 3800;
/** Depth (world px) of the lens in front of a passing vehicle, for its radial speed. */
const DOPPLER_D = 260;

/**
 * Per type: level = linear gain of the whole voice at distance 0; wet = least reverb send; doppler = follows em.vx.
 */
const TYPES = {
  neon: { level: 0.04, wet: 0.04 },
  bar: { level: 0.5, wet: 0.08 },
  guitar: { level: 1.0, wet: 0.3 },
  stall: { level: 0.3, wet: 0.05 },
  vending: { level: 0.2, wet: 0.03 },
  drone: { level: 0.2, wet: 0.12 },
  fountain: { level: 0.42, wet: 0.1 },
  alley: { level: 0.5, wet: 0.45 },
  ac: { level: 0.11, wet: 0.04 },
  fan: { level: 0.14, wet: 0.05 },
  car: { level: 0.25, wet: 0.12, doppler: true },
  hover: { level: 0.3, wet: 0.15, doppler: true },
  flyer: { level: 0.2, wet: 0.3, doppler: true },
  fire: { level: 0.55, wet: 0.12 },
  venue: { level: 0.22, wet: 0.1 },
  rainSurface: { level: 1.0, wet: 0.08 },
  gutter: { level: 0.35, wet: 0.12 },
  crowd: { level: 0.6, wet: 0.15 },
  alarm: { level: 0.4, wet: 0.25 },
  saw: { level: 0.45, wet: 0.12 },
  magnet: { level: 0.4, wet: 0.1 },
  winch: { level: 0.3, wet: 0.06 },
  gadget: { level: 0.06, wet: 0.02 },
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

/** Loop sources made while a voice is being built (they follow the slow motion; the voice drops them at its end). */
let collect = null;

export class Emitters {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine) {
    this.e = engine;
    this.rng = engine.rng.fork('emitters');
    this.count = 0;
    this.sounding = 0;
    this._cand = [];
  }

  /**
   * Places every emitter, gives a voice to the loudest ones within reach, updates and retires voices (about 30
   * times per second).
   * @param {number} now
   */
  update(now) {
    const e = this.e;
    const list = e.state.emitters;
    const cand = this._cand;
    cand.length = 0;
    for (let i = 0; i < list.length; i++) {
      const em = list[i];
      const def = TYPES[em.type];
      if (!def) continue;
      const pl = e.place3(em.x, em.y, em.z, em.radius, em.room, em._pl || (em._pl = {}));
      em._level = !em._removed && em.enabled !== false && em.gain > 0 && pl.u < 1 ? pl.gain * clamp(em.gain, 0, 4) * def.level : 0;
      em._want = em._level > 0.0015;
      if (em._want) cand.push(em);
      // Doppler: the radial speed from the lens (a vehicle passing in front of it)
      if (def.doppler) {
        const dx = em.x - e.state.listenerX, vx = em.vx || 0;
        const vr = vx * dx / Math.sqrt(dx * dx + DOPPLER_D * DOPPLER_D);
        em._dop = clamp(DOPPLER_C / (DOPPLER_C + vr), 0.8, 1.25);
      }
    }
    // only the loudest MAX_VOICES (a voice that sounds already keeps its place a little longer)
    if (cand.length > MAX_VOICES) {
      for (const em of cand) em._rank = em._level * (em._voice ? 1.4 : 1);
      cand.sort((a, b) => b._rank - a._rank);
      for (let i = MAX_VOICES; i < cand.length; i++) cand[i]._want = false;
    }
    let sounding = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const em = list[i];
      const def = TYPES[em.type];
      if (!def) continue;
      const pl = em._pl;
      const wanted = em._want;
      let v = em._voice;
      if (v && v.engine !== e) v = em._voice = null; // voice of another engine (cannot happen in practice)
      if (wanted && !v) v = em._voice = this.open(em, def, pl, now);
      if (v) {
        sounding++;
        v.sGain.set(wanted ? em._level : 0, now);
        v.sLP.set(pl.lp, now);
        v.sPan.set(pl.pan, now);
        v.sWet.set(Math.max(def.wet, pl.wet * 0.6), now);
        if (v.parts.update) v.parts.update(now, em);
        if (wanted) v.idleSince = now;
        else if (now - v.idleSince > 0.7) {
          this.close(v, now);
          em._voice = null;
        }
      }
      if (em._removed && !em._voice) list.splice(i, 1);
    }
    this.sounding = sounding;
  }

  /** Builds the voice of an emitter: sound sources -> input -> distance low-pass -> distance gain -> pan -> bus. */
  open(em, def, pl, now) {
    const e = this.e;
    const ctx = e.ctx;
    const input = gain(ctx, 1);
    const lp = biquadNode(ctx, 'lowpass', pl.lp, -3);
    const g = gain(ctx, 0);
    const pan = panner(ctx, pl.pan);
    const wet = gain(ctx, def.wet);
    chain(input, lp, g, pan, e.buses.emitters.dry);
    chain(g, wet, e.buses.emitters.wet);
    const id = this.count++;
    const rng = this.rng.fork(em.type + id);
    collect = [];
    const parts = BUILDERS[em.type](e, em, input, rng, now + 0.01, id);
    const rated = collect;
    collect = null;
    if (parts.sources.length) e.noteSources(parts.sources.length, now + 0.01, Infinity);
    return {
      engine: e, input, lp, g, pan, wet, parts, rated,
      t0: now + 0.01,
      idleSince: now,
      sGain: new Smooth(g.gain, 0, 0.12),
      sLP: new Smooth(lp.frequency, lp.frequency.value, 0.15, 15),
      sPan: new Smooth(pan.pan, pl.pan, 0.1, 0.004),
      sWet: new Smooth(wet.gain, def.wet, 0.2, 0.004),
    };
  }

  /** Retires a voice whose distance gain has already faded to zero. */
  close(v, now) {
    const e = this.e;
    const parts = v.parts;
    for (const r of v.rated) e.rated.delete(r);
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

/** A looping buffer source started at a random phase (it follows the slow motion unless `free`). */
function loopSource(e, name, rng, t, rate, free) {
  const s = e.ctx.createBufferSource();
  s.buffer = e.buf(name);
  s.loop = true;
  if (!free && collect) collect.push(e.rate(s.playbackRate, rate || 1));
  else if (rate) s.playbackRate.value = rate;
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
  // the emitters' own grains (crackles, drips, clinks, bleeps, balls...) are capped too: at most GRAIN_MAX sound at
  // once (by their scheduled times, so a live and an offline render agree); the rest are skipped
  const ends = e._grainEnds || (e._grainEnds = []);
  let live = 0;
  for (let i = ends.length - 1; i >= 0; i--) { if (ends[i] <= e.now()) ends.splice(i, 1); else if (ends[i] > t) live++; }
  if (live >= GRAIN_MAX) return;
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
  ends.push(end);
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

  // a ventilation fan: blade hum and the air it pushes
  fan(e, em, out, rng, t) {
    const ctx = e.ctx;
    const o = waveOsc(e, 'rotor', rng.range(38, 62), t);
    const lp = biquadNode(ctx, 'lowpass', 700, -3);
    const g = gain(ctx, 0.6);
    chain(o, lp, g, out);
    const airLP = biquadNode(ctx, 'lowpass', 900, -3);
    const air = gain(ctx, 0.6);
    chain(e.pink, airLP, air, out);
    const proc = e.mover(g.gain, t, 0.6, 0.4, 0.75, 0.5, 2, rng.fork('m'));
    return { sources: [o], nodes: [lp, g, airLP, air], taps: [[e.pink, airLP]], procs: [proc] };
  },

  // a car on the wet road: the engine (or an electric whine), the tyres hissing; pitch follows speed and Doppler
  car(e, em, out, rng, t) {
    const ctx = e.ctx, model = em.model || 'sedan';
    const electric = !!em.electric, moto = model === 'moto', heavy = model === 'truck' || model === 'van';
    const base = heavy ? 31 : moto ? 64 : model === 'kei' ? 52 : 44;
    const o1 = waveOsc(e, 'motor', base, t, rng.range(-10, 10));
    const o2 = waveOsc(e, 'motor', base * 1.502, t, rng.range(-10, 10));
    const lpE = biquadNode(ctx, 'lowpass', moto ? 1900 : heavy ? 650 : 900, 0);
    const eng = gain(ctx, electric ? 0 : moto ? 0.34 : heavy ? 0.36 : 0.25);
    chain([o1, o2], lpE, eng, out);
    const sources = [o1, o2], nodes = [lpE, eng];
    let wh = null;
    if (electric) {
      wh = ctx.createOscillator();
      wh.frequency.value = rng.range(640, 880);
      const wg = gain(ctx, 0.05);
      chain(wh, wg, out);
      wh.start(t);
      sources.push(wh); nodes.push(wg);
    }
    const tyre = loopSource(e, 'tyre', rng, t, 1, true);
    const tbp = biquadNode(ctx, 'bandpass', 2400, 0.5);
    const tg = gain(ctx, 0.4);
    chain(tyre, tbp, tg, out);
    sources.push(tyre); nodes.push(tbp, tg);
    const sT = new Smooth(tg.gain, 0.4, 0.4);
    const r1 = new Smooth(o1.frequency, base, 0.06, 0.05), r2 = new Smooth(o2.frequency, base * 1.502, 0.06, 0.05);
    const rT = new Smooth(tyre.playbackRate, 1, 0.06, 0.002), rW = wh ? new Smooth(wh.frequency, wh.frequency.value, 0.06, 0.1) : null;
    const w0 = wh ? wh.frequency.value : 0;
    return {
      sources, nodes, taps: [], procs: [],
      update(now, emitter) {
        const d = (emitter._dop || 1) * e.timeRate, sp = clamp((emitter.speed || 150) / 150, 0.2, 2);
        r1.set(base * d * (0.75 + 0.3 * sp), now); r2.set(base * 1.502 * d * (0.75 + 0.3 * sp), now);
        rT.set(d * (0.6 + 0.4 * sp), now);
        if (rW) rW.set(w0 * d * (0.8 + 0.2 * sp), now);
        sT.set((0.25 + 0.75 * clamp(e.state.rain, 0, 1)) * (emitter.stopped ? 0 : 1), now);
      },
    };
  },

  // a hover car: a turbine whine over a low hum and the air it throws down
  hover(e, em, out, rng, t) {
    const ctx = e.ctx;
    const f = rng.range(760, 940);
    const a = ctx.createOscillator(), b = ctx.createOscillator();
    a.type = 'sawtooth'; b.type = 'triangle';
    a.frequency.value = f; b.frequency.value = f * 1.007;
    const lp = biquadNode(ctx, 'lowpass', 2600, 0);
    const wg = gain(ctx, 0.05);
    chain([a, b], lp, wg, out);
    const hum = ctx.createOscillator();
    hum.frequency.value = rng.range(92, 118);
    const hg = gain(ctx, 0.16);
    chain(hum, hg, out);
    const airBP = biquadNode(ctx, 'bandpass', 1300, 0.6);
    const air = gain(ctx, 0.4);
    chain(e.pink, airBP, air, out);
    for (const o of [a, b, hum]) o.start(t);
    const sa = new Smooth(a.frequency, f, 0.06, 0.2), sb = new Smooth(b.frequency, f * 1.007, 0.06, 0.2), sh = new Smooth(hum.frequency, hum.frequency.value, 0.06, 0.05);
    const h0 = hum.frequency.value;
    return {
      sources: [a, b, hum], nodes: [lp, wg, hg, airBP, air], taps: [[e.pink, airBP]], procs: [],
      update(now, emitter) {
        const d = (emitter._dop || 1) * e.timeRate;
        sa.set(f * d, now); sb.set(f * 1.007 * d, now); sh.set(h0 * d, now);
      },
    };
  },

  // a flyer up in the sky lanes: a jet's rumble and air, a thin turbine
  flyer(e, em, out, rng, t) {
    const ctx = e.ctx;
    const rLP = biquadNode(ctx, 'lowpass', 280, -3);
    const rum = gain(ctx, 0.3);
    chain(e.brown, rLP, rum, out);
    const airBP = biquadNode(ctx, 'bandpass', rng.range(700, 1100), 0.5);
    const air = gain(ctx, 0.4);
    chain(e.pink, airBP, air, out);
    const f = rng.range(1000, 1400);
    const w = ctx.createOscillator();
    w.type = 'triangle';
    w.frequency.value = f;
    const wg = gain(ctx, 0.03);
    chain(w, wg, out);
    w.start(t);
    const sw = new Smooth(w.frequency, f, 0.08, 0.3), sbp = new Smooth(airBP.frequency, airBP.frequency.value, 0.08, 2);
    const b0 = airBP.frequency.value;
    return {
      sources: [w], nodes: [rLP, rum, airBP, air, wg], taps: [[e.brown, rLP], [e.pink, airBP]], procs: [],
      update(now, emitter) {
        const d = (emitter._dop || 1) * e.timeRate;
        sw.set(f * d, now); sbp.set(b0 * d, now);
      },
    };
  },

  // a fire: its roar and its crackles, as big as em.intensity (0..1)
  fire(e, em, out, rng, t) {
    const ctx = e.ctx;
    const s = loopSource(e, 'fire', rng, t, rng.range(0.85, 1.1));
    const g = gain(ctx, 0);
    chain(s, g, out);
    const sG = new Smooth(g.gain, 0, 0.3);
    const crackles = e.bufs('crackles');
    const cg = gain(ctx, 1);
    cg.connect(out);
    const proc = e.addProcess(t + rng.range(0.05, 0.4), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const k = clamp(em.intensity === undefined ? 1 : em.intensity, 0, 1.5);
      if (k > 0.02) grain(e, crackles[rng.int(crackles.length)], cg, tt, rng.range(0.7, 1.4), (0.15 + 0.5 * rng() * rng()) * k);
      return tt + 0.05 + rng.exp(0.35 / Math.max(0.2, k));
    });
    return {
      sources: [s], nodes: [g, cg], taps: [], procs: [proc],
      update(now, emitter) { sG.set(0.9 * clamp(emitter.intensity === undefined ? 1 : emitter.intensity, 0, 1.5), now); },
    };
  },

  // a venue: what goes on inside, as heard through its walls and its door (em.kind)
  venue(e, em, out, rng, t) {
    const V = VENUES[em.kind] || VENUES.shop;
    return V(e, em, out, rng, t);
  },

  // rain drumming on a surface near the camera (em.surface: 'metal' | 'glass' | 'tarp'), as hard as the rain
  rainSurface(e, em, out, rng, t) {
    const ctx = e.ctx, surf = em.surface || 'metal';
    const lvl = gain(ctx, 0);
    lvl.connect(out);
    const sL = new Smooth(lvl.gain, 0, 0.5);
    const sources = [], nodes = [lvl], procs = [];
    if (surf === 'tarp') {
      const s = loopSource(e, 'fabric', rng, t, rng.range(0.9, 1.1));
      chain(s, lvl);
      sources.push(s);
    } else {
      // one pre-rendered loop of drops on that surface (bank.js rainOn): one source, whatever the rain
      const s = loopSource(e, surf === 'glass' ? 'rainGlass' : 'rainTin', rng, t, rng.range(0.9, 1.15));
      const sg = gain(ctx, surf === 'glass' ? 0.3 : 0.38);
      chain(s, sg, lvl);
      sources.push(s); nodes.push(sg);
      if (surf === 'glass') {
        const tr = loopSource(e, 'fountain', rng, t, rng.range(1.2, 1.5));
        const tbp = biquadNode(ctx, 'bandpass', 3000, 0.7);
        const tg = gain(ctx, 0.25);
        chain(tr, tbp, tg, lvl);
        sources.push(tr); nodes.push(tbp, tg);
      }
    }
    return {
      sources, nodes, taps: [], procs,
      update(now) { sL.set(Math.pow(clamp(e.state.rain, 0, 1), 0.7) * (1 - 0.8 * clamp(e.state.shelter, 0, 1) * (surf === 'tarp' ? 0 : 1)), now); },
    };
  },

  // a downpipe spilling onto the pavement, as hard as the rain
  gutter(e, em, out, rng, t) {
    const ctx = e.ctx;
    const s = loopSource(e, 'fountain', rng, t, rng.range(0.75, 0.95));
    const bp = biquadNode(ctx, 'bandpass', rng.range(900, 1600), 0.6);
    const lvl = gain(ctx, 0);
    chain(s, bp, lvl, out);
    const sL = new Smooth(lvl.gain, 0, 0.6);
    const sp = e.bank('splash');
    const proc = e.addProcess(t + rng.range(0.1, 0.6), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const r = clamp(e.state.rain, 0, 1);
      if (r > 0.1) grain(e, sp[rng.int(sp.length)], lvl, tt, rng.range(0.7, 1.1) * e.timeRate, 0.25 * rng());
      return tt + 0.1 + rng.exp(0.5);
    });
    return {
      sources: [s], nodes: [bp, lvl], taps: [], procs: [proc],
      update(now) { sL.set(smooth01(e.state.rain * 1.6), now); },
    };
  },

  // people talking (no words: a murmur), em.intensity = how many
  crowd(e, em, out, rng, t) {
    const ctx = e.ctx;
    const a = loopSource(e, 'babble', rng, t, rng.range(0.96, 1.04));
    const b = loopSource(e, 'babble', rng, t, rng.range(0.88, 0.94));
    const lp = biquadNode(ctx, 'lowpass', 2600, -3);
    const g = gain(ctx, 0);
    chain([a, b], lp, g, out);
    const sG = new Smooth(g.gain, 0, 0.6);
    return {
      sources: [a, b], nodes: [lp, g], taps: [], procs: [],
      update(now, emitter) { sG.set(0.6 * clamp(emitter.intensity === undefined ? 1 : emitter.intensity, 0, 2), now); },
    };
  },

  // a car alarm: whoop, yelp and beep through a small horn, round and round
  alarm(e, em, out, rng, t) {
    const ctx = e.ctx;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = 900;
    const bp = biquadNode(ctx, 'bandpass', 1700, 1.2);
    const g = gain(ctx, 0);
    chain(o, bp, g, out);
    o.start(t);
    let seg = rng.int(3);
    const proc = e.addProcess(t, (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const f = o.frequency, a = g.gain;
      let dur = 0;
      if (seg === 0) {                       // whoop: up, up, up
        for (let k = 0; k < 6; k++) { const s = tt + k * 0.4; f.setValueAtTime(650, s); f.linearRampToValueAtTime(1550, s + 0.36); a.setValueAtTime(0.5, s); a.setValueAtTime(0.5, s + 0.36); a.linearRampToValueAtTime(0.1, s + 0.4); }
        dur = 2.4;
      } else if (seg === 1) {                // yelp: two tones
        for (let k = 0; k < 20; k++) { const s = tt + k * 0.12; f.setValueAtTime(k % 2 ? 950 : 1350, s); a.setValueAtTime(0.5, s); }
        dur = 2.4;
      } else {                               // beep
        for (let k = 0; k < 8; k++) { const s = tt + k * 0.26; f.setValueAtTime(1500, s); a.setValueAtTime(0.5, s); a.setValueAtTime(0, s + 0.13); }
        dur = 2.1;
      }
      a.setValueAtTime(0, tt + dur - 0.001);
      seg = (seg + 1) % 3;
      return tt + dur;
    });
    return { sources: [o], nodes: [bp, g], taps: [], procs: [proc] };
  },

  // the saw's disc: a motor screaming, lower and grinding while it cuts (em.intensity = load 0..1)
  saw(e, em, out, rng, t) {
    const ctx = e.ctx;
    const f0 = rng.range(170, 200);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f0;
    const lp = biquadNode(ctx, 'lowpass', 3500, 2);
    const og = gain(ctx, 0.35);
    chain(o, lp, og, out);
    const scBP = biquadNode(ctx, 'bandpass', 2600, 5);
    const sc = gain(ctx, 0.6);
    chain(e.pink, scBP, sc, out);
    const grHP = biquadNode(ctx, 'highpass', 2800, -3);
    const gr = gain(ctx, 0);
    chain(e.pink, grHP, gr, out);
    o.start(t);
    const sF = new Smooth(o.frequency, f0, 0.05, 0.5), sB = new Smooth(scBP.frequency, 2600, 0.05, 5), sG = new Smooth(gr.gain, 0, 0.04);
    return {
      sources: [o], nodes: [lp, og, scBP, sc, grHP, gr], taps: [[e.pink, scBP], [e.pink, grHP]], procs: [],
      update(now, emitter) {
        const k = clamp(emitter.intensity || 0, 0, 1), d = e.timeRate;
        sF.set(f0 * (1 - 0.18 * k) * d, now); sB.set(2600 * (1 - 0.2 * k) * d, now); sG.set(0.9 * k, now);
      },
    };
  },

  // the magnet: a mains hum that grows and the rattle of what it holds (em.intensity 0..1)
  magnet(e, em, out, rng, t) {
    const ctx = e.ctx;
    const o = waveOsc(e, 'hum', MAINS, t, rng.range(-4, 4));
    const hg = gain(ctx, 0.5);
    chain(o, hg, out);
    const r = loopSource(e, 'rattle', rng, t, 1.35);
    const rg = gain(ctx, 0);
    chain(r, rg, out);
    const swBP = biquadNode(ctx, 'bandpass', 320, 2);
    const sw = gain(ctx, 0);
    chain(e.pink, swBP, sw, out);
    const p1 = e.mover(swBP.frequency, t, 320, 200, 700, 0.3, 0.9, rng.fork('f'));
    const sH = new Smooth(hg.gain, 0.5, 0.2), sR = new Smooth(rg.gain, 0, 0.15), sS = new Smooth(sw.gain, 0, 0.2);
    return {
      sources: [o, r], nodes: [hg, rg, swBP, sw], taps: [[e.pink, swBP]], procs: [p1],
      update(now, emitter) {
        const k = clamp(emitter.intensity || 0, 0, 1);
        sH.set(0.4 + 0.6 * k, now); sR.set(0.7 * k, now); sS.set(0.9 * k, now);
      },
    };
  },

  // the harpoon's winch: a geared motor and its ratchet (em.intensity = how hard it pulls)
  winch(e, em, out, rng, t) {
    const ctx = e.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 68;
    const lp = biquadNode(ctx, 'lowpass', 600, 0);
    const og = gain(ctx, 0);
    chain(o, lp, og, out);
    o.start(t);
    const ticks = e.bank('metalTick');
    const proc = e.addProcess(t + 0.05, (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const k = clamp(em.intensity || 0, 0, 1);
      if (k > 0.05) grain(e, ticks[rng.int(ticks.length)], out, tt, rng.range(2.2, 2.8), 0.12 * k);
      return tt + 0.035 + 0.08 * (1 - k);
    });
    const sG = new Smooth(og.gain, 0, 0.08), sF = new Smooth(o.frequency, 68, 0.1, 0.3);
    return {
      sources: [o], nodes: [lp, og], taps: [], procs: [proc],
      update(now, emitter) { const k = clamp(emitter.intensity || 0, 0, 1); sG.set(0.5 * k, now); sF.set((55 + 35 * k) * e.timeRate, now); },
    };
  },

  // the traveller's gadgets: a faint mains buzz and a thin whine, a spark now and then (em.intensity: busy-ness)
  gadget(e, em, out, rng, t) {
    const ctx = e.ctx;
    const o = waveOsc(e, 'neon1', MAINS * 2, t, rng.range(-5, 5));
    const hp = biquadNode(ctx, 'highpass', 140, -3);
    const og = gain(ctx, 0.5);
    chain(o, hp, og, out);
    const w = ctx.createOscillator();
    w.frequency.value = rng.range(3600, 4200);
    const wg = gain(ctx, 0.04);
    chain(w, wg, out);
    w.start(t);
    const zaps = e.bank('zap');
    const proc = e.addProcess(t + rng.range(1, 4), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const k = clamp(em.intensity || 0, 0, 1);
      grain(e, zaps[rng.int(zaps.length)], out, tt, rng.range(1.6, 2.4), 0.25 + 0.5 * k);
      return tt + 0.4 + rng.exp(4 / (0.3 + 2 * k));
    });
    const sW = new Smooth(wg.gain, 0.04, 0.3);
    return {
      sources: [o, w], nodes: [hp, og, wg], taps: [], procs: [proc],
      update(now, emitter) { sW.set(0.03 + 0.08 * clamp(emitter.intensity || 0, 0, 1), now); },
    };
  },
};

const smooth01 = (x) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

/** One note of a synth into dest: a tone with a percussive envelope (and an optional pitch drop). */
function note(e, dest, t, o) {
  const ctx = e.ctx;
  const osc = ctx.createOscillator();
  osc.type = o.type || 'sine';
  osc.frequency.setValueAtTime(o.f0, t);
  if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + (o.glide || 0.06));
  const g = gain(ctx, 0);
  let head = osc;
  const nodes = [g];
  if (o.lp) { const f = biquadNode(ctx, 'lowpass', o.lp, o.q === undefined ? 0 : o.q); osc.connect(f); head = f; nodes.push(f); }
  chain(head, g, dest);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(o.peak, t + (o.attack || 0.003));
  g.gain.setTargetAtTime(0, t + (o.attack || 0.003), o.tau);
  const end = t + (o.attack || 0.003) + o.tau * 6;
  osc.start(t);
  osc.stop(end);
  e.track([osc], nodes, t, end);
}

/** A burst of noise into dest (hats, claps). */
function hiss(e, dest, t, o) {
  const ctx = e.ctx;
  const s = ctx.createBufferSource();
  s.buffer = e.buf('white');
  const f = biquadNode(ctx, o.type || 'highpass', o.f, o.q === undefined ? -3 : o.q);
  const g = gain(ctx, 0);
  chain(s, f, g, dest);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(o.peak, t + 0.002);
  g.gain.setTargetAtTime(0, t + 0.002, o.tau);
  const end = t + 0.002 + o.tau * 6;
  s.start(t, (t * 7.31) % 1.5);
  s.stop(end);
  e.track([s], [f, g], t, end);
}

/** What goes on inside each kind of venue. */
const VENUES = {
  // a club: four on the floor, a rolling bass, hats and a clap; through the walls only the thump and the bass get out
  club(e, em, out, rng, t) {
    const bpm = 122, spb = 60 / bpm, eighth = spb / 2;
    const riff = [0, 0, 12, 0, 3, 0, 10, 7];
    const root = 41.2 * rng.pick([1, 1.122, 0.891]);
    let step = 0;
    const t0 = Math.ceil(t / eighth) * eighth;
    const proc = e.addProcess(t0, (tt, now) => {
      if (tt < now) { tt = now + 0.02; }
      const k = step % 8;
      if (k % 2 === 0) note(e, out, tt, { f0: 150, f1: 45, glide: 0.07, peak: 0.42, tau: 0.09 });
      if (k % 4 === 2) hiss(e, out, tt, { type: 'bandpass', f: 1300, q: 1.2, peak: 0.12, tau: 0.04 });
      if (k % 2 === 1) hiss(e, out, tt, { f: 7000, peak: 0.06, tau: 0.02 });
      if (k % 2 === 1 || rng() < 0.2) note(e, out, tt, { type: 'sawtooth', f0: root * Math.pow(2, riff[(step >> 0) % 8] / 12), peak: 0.17, tau: 0.08, lp: 380, q: 6 });
      step++;
      return tt + eighth;
    });
    // a stab of a minor chord every bar, on the off-beat, through a resonant filter that opens and closes
    const stabs = e.addProcess(t0 + eighth, (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const ch = [[0, 3, 7, 10], [-2, 2, 5, 9], [-4, 0, 3, 7], [-5, -1, 2, 5]][Math.floor(step / 16) % 4];
      for (const n of ch) note(e, out, tt, { type: 'sawtooth', f0: root * 8 * Math.pow(2, n / 12), peak: 0.035, tau: 0.12, lp: 1200 + 1800 * rng(), q: 4 });
      return tt + spb * 4;
    });
    const crowd = loopSource(e, 'babble', rng, t, 1.05);
    const cg = gain(e.ctx, 0.25);
    chain(crowd, cg, out);
    return { sources: [crowd], nodes: [cg], taps: [], procs: [proc, stabs] };
  },

  // a bar: the murmur, a television, glasses - and the guitar of the music leaking out
  bar(e, em, out, rng, t) {
    const parts = BUILDERS.bar(e, em, out, rng, t);
    const music = e.music;
    const gg = gain(e.ctx, 0.5);
    music.guitarOut.connect(gg);
    gg.connect(out);
    music.guitarUsers++;
    parts.nodes.push(gg);
    parts.taps.push([music.guitarOut, gg]);
    const close0 = parts.close;
    parts.close = () => { music.guitarUsers--; if (close0) close0(); };
    return parts;
  },

  // an arcade: little melodies and bleeps from every cabinet, a coin, the crowd
  arcade(e, em, out, rng, t) {
    const bl = e.bank('bleep');
    const scale = [1, 1.122, 1.26, 1.498, 1.682, 2];
    const eighth = 60 / 140 / 2;
    let step = 0, motif = [0, 2, 4, 2, 5, 4, 2, 1].map(() => rng.int(scale.length));
    const proc = e.addProcess(t + 0.05, (tt, now) => {
      if (tt < now) tt = now + 0.02;
      if (step % 32 === 0) motif = motif.map(() => rng.int(scale.length));
      if (rng() < 0.7) grain(e, bl[rng.int(bl.length)], out, tt, scale[motif[step % 8]] * 0.5, 0.18);
      if (rng() < 0.15) grain(e, bl[rng.int(bl.length)], out, tt + eighth / 2, scale[rng.int(scale.length)], 0.1);
      step++;
      return tt + eighth;
    });
    const crowd = loopSource(e, 'babble', rng, t, 1.0);
    const cg = gain(e.ctx, 0.3);
    chain(crowd, cg, out);
    return { sources: [crowd], nodes: [cg], taps: [], procs: [proc] };
  },

  // a pachinko / slot hall: a hail of steel balls, bells, electronic fanfares
  pachinko(e, em, out, rng, t) {
    const parts = VENUES.arcade(e, em, out, rng, t);
    const tk = e.bank('tink');
    parts.procs.push(e.addProcess(t + 0.02, (tt, now) => {
      if (tt < now) tt = now + 0.02;
      grain(e, tk[rng.int(tk.length)], out, tt, rng.range(0.5, 0.9), 0.06 + 0.1 * rng());
      return tt + 0.01 + rng.exp(0.03);
    }));
    return parts;
  },

  // the noodle bar: frying, voices, bowls, a television
  noodle(e, em, out, rng, t) {
    const parts = BUILDERS.stall(e, em, out, rng, t);
    const bar = BUILDERS.bar(e, em, out, rng, t);
    return { sources: parts.sources.concat(bar.sources), nodes: parts.nodes.concat(bar.nodes), taps: parts.taps.concat(bar.taps), procs: parts.procs.concat(bar.procs), update: bar.update };
  },

  // a shop, a pharmacy, a clinic: fridges, a tube light, a scanner's beep
  shop(e, em, out, rng, t) {
    const parts = BUILDERS.vending(e, em, out, rng, t);
    const n = BUILDERS.neon(e, em, out, rng, t, rng.int(3));
    const bl = e.bank('bleep');
    const proc = e.addProcess(t + rng.range(1, 5), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      grain(e, bl[0], out, tt, 1.6, 0.12);
      return tt + rng.range(3, 11);
    });
    return { sources: parts.sources.concat(n.sources), nodes: parts.nodes.concat(n.nodes), taps: parts.taps.concat(n.taps), procs: parts.procs.concat(n.procs, [proc]) };
  },

  // the laundry: drums turning, a spin cycle's whine, a zip on the glass
  laundry(e, em, out, rng, t) {
    const ctx = e.ctx;
    const lp = biquadNode(ctx, 'lowpass', 140, -3);
    const g = gain(ctx, 0.5);
    chain(e.brown, lp, g, out);
    const p1 = e.mover(g.gain, t, 0.5, 0.2, 0.6, 0.35, 0.9, rng.fork('d'));
    const w = ctx.createOscillator();
    w.frequency.value = rng.range(190, 260);
    const wg = gain(ctx, 0.05);
    chain(w, wg, out);
    w.start(t);
    const p2 = e.mover(w.detune, t, 0, -60, 60, 2, 6, rng.fork('w'));
    const ticks = e.bank('metalTick');
    const p3 = e.addProcess(t + 0.5, (tt, now) => {
      if (tt < now) tt = now + 0.02;
      grain(e, ticks[rng.int(ticks.length)], out, tt, rng.range(0.4, 0.6), 0.12);
      return tt + rng.range(0.6, 1.6);
    });
    return { sources: [w], nodes: [lp, g, wg], taps: [[e.brown, lp]], procs: [p1, p2, p3] };
  },

  // the garage: a radio, a ratchet, a compressor
  garage(e, em, out, rng, t) {
    const ctx = e.ctx;
    const tv = loopSource(e, 'tv', rng, t);
    const bp = biquadNode(ctx, 'bandpass', 1400, 0.6);
    const tg = gain(ctx, 0.35);
    chain(tv, bp, tg, out);
    const o = waveOsc(e, 'hum', MAINS, t, -40);
    const hg = gain(ctx, 0.4);
    chain(o, hg, out);
    const ticks = e.bank('metalTick');
    const proc = e.addProcess(t + rng.range(0.5, 3), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const n = 4 + rng.int(6);
      for (let k = 0; k < n; k++) grain(e, ticks[rng.int(ticks.length)], out, tt + k * 0.045, 2.4, 0.1);
      return tt + rng.range(2, 6);
    });
    return { sources: [tv, o], nodes: [bp, tg, hg], taps: [], procs: [proc] };
  },

  // the capsule hotel: ventilation, a hum
  hotel(e, em, out, rng, t) {
    const ctx = e.ctx;
    const lp = biquadNode(ctx, 'lowpass', 380, -3);
    const g = gain(ctx, 0.8);
    chain(e.pink, lp, g, out);
    const o = waveOsc(e, 'hum', MAINS, t);
    const hg = gain(ctx, 0.3);
    chain(o, hg, out);
    return { sources: [o], nodes: [lp, g, hg], taps: [[e.pink, lp]], procs: [] };
  },
};
