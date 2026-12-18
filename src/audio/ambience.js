// AZAHAR audio - the ambience bed: rain (near patter, far wash, drumming on an awning, drips) and the distant
// city (low rumble, an "air" band with the odd far-away car). Nothing here is static: every layer drifts.

import { gain, biquadNode, panner, chain, Smooth } from './graph.js';
import { clamp, smoothstep, xerp } from './dsp.js';

/** Output level of the whole rain bed and of the city bed (linear). */
const RAIN_GAIN = 0.55;
const CITY_GAIN = 0.34;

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

    // ---- wind between the towers (state.wind), duller indoors
    this.windGain = gain(ctx, 0);
    this.windLP = biquadNode(ctx, 'lowpass', 9000, -3);
    chain(this.windGain, this.windLP, bus.dry);
    this.sWind = new Smooth(this.windGain.gain, 0, 0.6);
    this.sWindLP = new Smooth(this.windLP.frequency, 9000, 0.4, 20);
    this.wind = null;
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

    // the wind: one stereo loop that follows the slow motion
    const ws = e.ctx.createBufferSource();
    ws.buffer = e.buf('wind');
    ws.loop = true;
    ws.connect(this.windGain);
    e.rate(ws.playbackRate, 1);
    ws.start(t, rng() * ws.buffer.duration);
    this.wind = ws;
    e.noteSources(1, t, Infinity);

    // a siren far away, now and then: a wail or a two-tone, crossing somewhere behind the towers
    const sirenRng = rng.fork('sirens');
    e.addProcess(t + sirenRng.range(12, 30), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      this.siren(tt, sirenRng);
      return tt + sirenRng.range(35, 90);
    });
    // thunder far away when it rains hard (the storm's own thunder comes with its lightning)
    const thRng = rng.fork('thunder');
    e.addProcess(t + thRng.range(15, 40), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      if (e.state.rain > 0.45 && !e.state.storm) e.sfx.thunder({ distance: thRng.range(0.65, 1), gain: 0.7 }, tt);
      return tt + thRng.range(25, 75);
    });
    // the elevated train beyond the towers
    const trRng = rng.fork('train');
    e.addProcess(t + trRng.range(40, 80), (tt, now) => {
      if (tt < now) tt = now + 0.02;
      e.sfx.train({ dir: trRng.chance(0.5) ? 1 : -1, gain: 0.55 }, tt);
      return tt + trRng.range(80, 170);
    });
  }

  /** A siren far off: a wail or a hi-lo, behind the buildings (dull, wet), drifting across the stage. */
  siren(t, rng) {
    const e = this.e, ctx = e.ctx;
    const dur = rng.range(8, 14), wail = rng.chance(0.55);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    const bp = biquadNode(ctx, 'bandpass', 1100, 0.9);
    const lp = biquadNode(ctx, 'lowpass', rng.range(1300, 2200), -3);
    const g = gain(ctx, 0);
    const p = panner(ctx, 0);
    const w = gain(ctx, 0.6);
    chain(o, bp, lp, g, p, e.buses.ambience.dry);
    chain(g, w, e.buses.ambience.wet);
    const f = o.frequency, drift = rng.range(0.96, 1.03);
    f.setValueAtTime(700, t);
    for (let s = 0; s < dur; ) {
      const k = 1 + (drift - 1) * (s / dur);
      if (wail) { f.linearRampToValueAtTime(1350 * k, t + s + 1.6); f.linearRampToValueAtTime(680 * k, t + s + 3.4); s += 3.4; }
      else { f.setValueAtTime(960 * k, t + s); f.setValueAtTime(770 * k, t + s + 0.62); s += 1.24; }
    }
    const peak = rng.range(0.03, 0.06);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.4);
    g.gain.linearRampToValueAtTime(peak * 0.7, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const side = rng.chance(0.5) ? 1 : -1;
    p.pan.setValueAtTime(-0.7 * side, t);
    p.pan.linearRampToValueAtTime(0.7 * side, t + dur);
    o.start(t);
    o.stop(t + dur + 0.05);
    e.track([o], [bp, lp, g, p, w], t, t + dur + 0.05);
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
    src._rate = this.e.rate(src.playbackRate, 1);
    src.start(t, this.rng() * src.buffer.duration);
    return src;
  }

  /** Stops looping sources at t (scheduled) and disconnects each one when it has ended. */
  unloop(sources, t, t0) {
    for (const s of sources) {
      if (s._rate) this.e.rated.delete(s._rate);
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
    // indoors the rain is a dull roar through the walls and the window
    const inside = e.state.space && e.state.space !== 'street';
    this.sOpenLP.set(inside ? 650 : xerp(11000, 1700, s), now);
    this.sOpenGain.set(inside ? 0.4 : 1 - 0.55 * s, now);
    this.sCityOut.set(CITY_GAIN * e.trim('city') * (inside ? 0.55 : 1), now);
    // the wind: a floor of it always (the canyon breathes), more with state.wind and the rain; indoors only a whisper
    const w = clamp(e.state.wind === undefined ? 0.1 : e.state.wind, 0, 1);
    this.sWind.set((0.1 + 0.9 * smoothstep(0, 0.6, w) + 0.15 * r) * 0.32 * e.trim('wind') * (inside ? 0.25 : 1), now);
    this.sWindLP.set(inside ? 700 : 9000, now);
  }
}
