// AZAHAR audio - the ambience bed: rain (near patter, far wash, drumming on an awning, drips) and the distant
// city (low rumble, an "air" band with the odd far-away car). Nothing here is static: every layer drifts.

import { gain, biquadNode, panner, chain, Smooth } from './graph.js';
import { clamp, smoothstep, xerp } from './dsp.js';

/** Output level of the whole rain bed and of the city bed (linear). */
const RAIN_GAIN = 0.36;
const CITY_GAIN = 0.42;

export class Ambience {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine) {
    const ctx = engine.ctx;
    this.e = engine;
    this.rng = engine.rng.fork('ambience');
    const bus = engine.buses.ambience;

    // ---- rain: open-air layers share one "shelter" low-pass
    this.rainOut = gain(ctx, RAIN_GAIN);
    this.rainOut.connect(bus.dry);
    this.openLP = biquadNode(ctx, 'lowpass', 11000, -3);
    this.openGain = gain(ctx, 1);
    chain(this.openLP, this.openGain, this.rainOut);
    this.sparseGain = gain(ctx, 0);
    this.sparseMove = gain(ctx, 1);
    chain(this.sparseGain, this.sparseMove, this.openLP);
    this.denseGain = gain(ctx, 0);
    this.denseMove = gain(ctx, 1);
    chain(this.denseGain, this.denseMove, this.openLP);
    // far wash: the shared pink noise through a wide, wandering band-pass
    this.washBP = biquadNode(ctx, 'bandpass', 1500, 0.4);
    this.washGain = gain(ctx, 0);
    this.washMove = gain(ctx, 1);
    chain(engine.pink, this.washBP, this.washGain, this.washMove, this.openLP);
    // drumming on the awning
    this.fabricGain = gain(ctx, 0);
    this.fabricMove = gain(ctx, 1);
    chain(this.fabricGain, this.fabricMove, biquadNode(ctx, 'highpass', 110, -3), this.rainOut);
    // drips
    this.dripBus = gain(ctx, 1);
    this.dripBus.connect(this.rainOut);
    this.dripWet = gain(ctx, 0.14);
    chain(this.dripBus, this.dripWet, bus.wet);

    this.sSparse = new Smooth(this.sparseGain.gain, 0, 0.35);
    this.sDense = new Smooth(this.denseGain.gain, 0, 0.35);
    this.sWash = new Smooth(this.washGain.gain, 0, 0.35);
    this.sFabric = new Smooth(this.fabricGain.gain, 0, 0.25);
    this.sOpenLP = new Smooth(this.openLP.frequency, 11000, 0.22, 20);
    this.sOpenGain = new Smooth(this.openGain.gain, 1, 0.22);
    this.sRainOut = new Smooth(this.rainOut.gain, RAIN_GAIN * engine.trim('rain'), 0.1);
    /** looping sources of the open-air patter / of the awning, created on demand */
    this.open = null;
    this.fabric = null;
    this.dryTime = 0;
    this.unshelteredTime = 0;

    // ---- city
    this.cityOut = gain(ctx, CITY_GAIN);
    this.cityOut.connect(bus.dry);
    // low rumble: pink noise between 45 and 150 Hz, summed to mono (bass that differs between the ears is tiring)
    this.rumbleLP = biquadNode(ctx, 'lowpass', 150, -3);
    this.rumbleHP = biquadNode(ctx, 'highpass', 45, -3);
    this.rumbleMove = gain(ctx, 1);
    this.rumbleMove.channelCount = 1;
    this.rumbleMove.channelCountMode = 'explicit';
    chain(engine.pink, this.rumbleLP, this.rumbleHP, this.rumbleMove, this.cityOut);
    this.airBP = biquadNode(ctx, 'bandpass', 420, 0.55);
    this.airGain = gain(ctx, 0.11);
    this.airPan = panner(ctx, 0);
    chain(engine.pink, this.airBP, biquadNode(ctx, 'lowpass', 2400, -3), this.airGain, this.airPan, this.cityOut);
    this.sCityOut = new Smooth(this.cityOut.gain, CITY_GAIN * engine.trim('city'), 0.1);
  }

  /** @param {number} t  start time */
  start(t) {
    const e = this.e;
    const rng = this.rng;
    e.mover(this.denseMove.gain, t, 1, 0.72, 1.12, 1.5, 4.5, rng.fork('m1'));
    e.mover(this.sparseMove.gain, t, 1, 0.6, 1.2, 1.2, 3.5, rng.fork('m2'));
    e.mover(this.washMove.gain, t, 0.9, 0.62, 1.25, 2.5, 7, rng.fork('m3'));
    e.mover(this.washBP.frequency, t, 1500, 1100, 2300, 3, 8, rng.fork('m4'));
    e.mover(this.fabricMove.gain, t, 1, 0.75, 1.15, 1.2, 3.5, rng.fork('m5'));
    e.mover(this.rumbleMove.gain, t, 1, 0.65, 1.2, 2, 6, rng.fork('m6'));

    // drips: a Poisson process whose rate follows rain and shelter
    const dripRng = rng.fork('drips');
    e.addProcess(t + 1, (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const s = e.state;
      const rate = s.rain < 0.03 ? 0 : (0.35 + 0.9 * s.rain) * (1 + 2.6 * s.shelter);
      if (rate <= 0) return tt + 0.5;
      this.drip(tt, dripRng, 0.35 + 0.65 * s.shelter);
      return tt + 0.06 + dripRng.exp(1 / rate);
    });

    // a far-away car now and then: the "air" band swells, its pitch rises and falls, it crosses the stage
    const carRng = rng.fork('cars');
    e.addProcess(t + carRng.range(4, 9), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      const up = carRng.range(2.2, 3.5);
      const down = carRng.range(3, 5.5);
      const dir = carRng.chance(0.5) ? 1 : -1;
      const peak = carRng.range(0.3, 0.55);
      const g = this.airGain.gain;
      g.setValueAtTime(0.11, tt);
      g.linearRampToValueAtTime(peak, tt + up);
      g.linearRampToValueAtTime(0.11, tt + up + down);
      const f = this.airBP.frequency;
      f.setValueAtTime(420, tt);
      f.linearRampToValueAtTime(carRng.range(560, 720), tt + up);
      f.linearRampToValueAtTime(420, tt + up + down);
      const p = this.airPan.pan;
      p.setValueAtTime(0, tt);
      p.linearRampToValueAtTime(-0.55 * dir, tt + up * 0.35);
      p.linearRampToValueAtTime(0.55 * dir, tt + up + down * 0.6);
      p.linearRampToValueAtTime(0, tt + up + down);
      return tt + up + down + carRng.range(7, 20);
    });
  }

  /**
   * One drip at time t.
   * @param {number} t @param {import('./rng.js').Rng} rng @param {number} loud 0..1
   */
  drip(t, rng, loud) {
    const e = this.e;
    const ctx = e.ctx;
    const list = e.bufs('drips');
    const src = ctx.createBufferSource();
    src.buffer = list[rng.int(list.length)];
    src.playbackRate.value = rng.range(0.72, 1.45);
    const g = gain(ctx, loud * (0.12 + 0.5 * rng() * rng()));
    const p = panner(ctx, rng.range(-0.8, 0.8));
    chain(src, g, p, this.dripBus);
    src.start(t);
    const end = t + src.buffer.duration / src.playbackRate.value + 0.02;
    src.stop(end);
    e.track([src], [g, p], t, end);
  }

  /** Starts a looping stereo buffer at a random phase. */
  loop(name, dest, t) {
    const src = this.e.ctx.createBufferSource();
    src.buffer = this.e.buf(name);
    src.loop = true;
    src.connect(dest);
    src.start(t, this.rng() * src.buffer.duration);
    return src;
  }

  /** Stops looping sources at t (scheduled) and disconnects each one when it has ended. */
  unloop(sources, t, t0) {
    for (const s of sources) {
      s.stop(t);
      s.onended = () => {
        try { s.disconnect(); } catch (err) { /* gone */ }
      };
    }
    this.e.endSources(sources.length, t0, t);
  }

  /**
   * Follows state.rain / state.shelter (called about 30 times per second).
   * @param {number} now
   */
  update(now) {
    const e = this.e;
    const r = clamp(e.state.rain, 0, 1);
    const s = clamp(e.state.shelter, 0, 1);
    const raining = r > 0.004;
    this.sRainOut.set(RAIN_GAIN * e.trim('rain'), now);
    this.sCityOut.set(CITY_GAIN * e.trim('city'), now);

    // open-air sources exist only while it rains (and a little longer, so the fade-out completes)
    if (raining) {
      this.dryTime = now;
      if (!this.open) {
        const t = now + 0.01;
        this.open = { t0: t, sources: [this.loop('rainDense', this.denseGain, t), this.loop('rainSparse', this.sparseGain, t)] };
        e.noteSources(2, t, Infinity);
      }
    } else if (this.open && now - this.dryTime > 2.5) {
      this.unloop(this.open.sources, now + 0.05, this.open.t0);
      this.open = null;
    }
    const sheltered = raining && s > 0.004;
    if (sheltered) {
      this.unshelteredTime = now;
      if (!this.fabric) {
        const t = now + 0.01;
        this.fabric = { t0: t, sources: [this.loop('fabric', this.fabricGain, t)] };
        e.noteSources(1, t, Infinity);
      }
    } else if (this.fabric && now - this.unshelteredTime > 2) {
      this.unloop(this.fabric.sources, now + 0.05, this.fabric.t0);
      this.fabric = null;
    }

    // levels: light rain = single drops; heavy rain = the dense bed and the wash take over
    this.sSparse.set(smoothstep(0.0, 0.3, r) * (1 - 0.5 * smoothstep(0.45, 1, r)) * 1.5, now);
    this.sDense.set(smoothstep(0.15, 0.95, r), now);
    this.sWash.set(smoothstep(0.02, 0.9, r) * 0.55, now);
    this.sFabric.set(s * smoothstep(0.0, 0.45, r) * 0.85, now);
    // under an awning the open rain loses its top end and half its level
    this.sOpenLP.set(xerp(11000, 1700, s), now);
    this.sOpenGain.set(1 - 0.55 * s, now);
  }
}
