// AZAHAR audio - FX: the player of the game's one-shots and loops (the sample bank of bank.js). Every sound is placed
// in the street (engine.place3: distance, depth, X on the screen), goes to the street or to the room the player is
// in, gets a little random pitch, and the world's rate (slow motion). A VOICE LIMIT keeps the CPU flat: at most
// MAX_VOICES at once and a cap per sound; when full, the quietest / oldest of the lowest priority is faded out and
// its slot reused. The same sound twice within a few milliseconds is merged.
//
//   const fx = new Fx(engine);   engine.addExtra(fx);
//   fx.play('gun', { x, y, z, gain: 1, pitch: 0.04, prio: 2 });
//   const l = fx.loop('saw', { x, y, z, gain: 0.8 });  l.set({ x, gain });  l.stop(0.3);

import { gain, biquadNode, panner, chain, toBuffer } from './graph.js';

/** voices at once, in all */
export const MAX_VOICES = 36;
/** at most this many voices of one sound (others merge or steal) */
const CAP = {
  gun: 4, casing: 3, whiz: 2, ric: 2, stepWet: 2, stepPuddle: 2, stepMetal: 2, stepTile: 2, stepWood: 2, stepIn: 2,
  debris: 3, boom: 2, boomFar: 2, crumble: 4, shatter: 4, clatter: 3, pop: 3, zap: 3, bounce: 2,
};
/** speed of sound in world px per second (1 m = 42 px) */
const SOUND_SPEED = 343 * 42;

export class Fx {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine) {
    this.e = engine;
    this.rng = engine.rng.fork('fx');
    this.cache = new Map();
    /** @type {{src: AudioBufferSourceNode, g: GainNode, end: number, prio: number, name: string, t0: number, level: number}[]} */
    this.voices = [];
    this.loops = new Set();
    this.recent = new Map();
    this.stats = { played: 0, merged: 0, stolen: 0, dropped: 0 };
  }

  /** has the bank a sound of this name */
  has(name) { return !!(this.e.assets.bank && this.e.assets.bank[name]); }

  /** AudioBuffer of variation i of a sound (made on first use) */
  buffer(name, i) {
    const list = this.e.assets.bank && this.e.assets.bank[name];
    if (!list) return null;
    const k = ((i % list.length) + list.length) % list.length, key = name + k;
    let b = this.cache.get(key);
    if (!b) {
      const raw = list[k];
      b = toBuffer(this.e.ctx, Array.isArray(raw) ? raw : [raw], this.e.assets.sampleRate);
      this.cache.set(key, b);
    }
    return b;
  }

  /**
   * Plays a sound of the bank.
   * @param {string} name
   * @param {Object} [o]
   * @param {number} [o.x]  world px; with it the sound is placed (o.y, o.z too) - without it, it is centred (o.pan)
   * @param {number} [o.gain=1]
   * @param {number} [o.rate=1]      playback rate (pitch)
   * @param {number} [o.pitch=0.05]  random pitch spread (fraction)
   * @param {number} [o.variant]     which variation (default: random, never the same twice running)
   * @param {number} [o.radius=1400] @param {number} [o.near=120]   distance fall-off (px)
   * @param {boolean} [o.room]       heard inside the room the player is in (its reverb; the street is muffled)
   * @param {number} [o.wet]         reverb send (default: by distance)
   * @param {number} [o.echo=0]      send to the canyon's slap-back (gun shots, blasts)
   * @param {number} [o.prio=1]      0 texture .. 3 must be heard
   * @param {number} [o.delay=0]     seconds; with o.travel, plus the time the sound takes to arrive
   * @param {boolean} [o.travel]
   * @param {number} [o.lp]          extra low-pass cutoff (Hz)
   * @param {number} [o.offset=0]    start this far into the sound (s)
   * @param {number} [o.dur]         play only this long (s), with a short fade
   * @returns {boolean}
   */
  play(name, o = {}) {
    const e = this.e, ctx = e.ctx;
    if (!e.started || !e.canSchedule() || e.state.muted) return false;
    const list = e.assets.bank && e.assets.bank[name];
    if (!list) return false;
    const now = e.now();
    let g = o.gain === undefined ? 1 : o.gain, pan = o.pan || 0, lp = o.lp || 20000, wet = o.wet, delay = o.delay || 0;
    if (o.x !== undefined) {
      const p = e.place3(o.x, o.y || 0, o.z || 0, o.radius || 1400, o.near || 120);
      g *= p.gain;
      pan = p.pan;
      lp = Math.min(lp, p.lp);
      if (wet === undefined) wet = p.wet;
      if (o.travel) delay += p.d / SOUND_SPEED;
    }
    if (wet === undefined) wet = 0.15;
    if (g < 0.003) { this.stats.dropped++; return false; }
    // the same sound again within 20 ms: louder, not twice
    const last = this.recent.get(name);
    if (last && now - last.t < 0.02 && last.v.end > now) {
      last.v.g.gain.setTargetAtTime(Math.min(last.v.level * 1.4, last.v.level + g * 0.4), now, 0.005);
      this.stats.merged++;
      return true;
    }
    const prio = o.prio === undefined ? 1 : o.prio;
    // the voice limit: per sound, then in all
    const cap = CAP[name] || 6;
    const same = this.voices.filter((v) => v.name === name && v.end > now);
    if (same.length >= cap) this.steal(same, now);
    this.prune(now);
    if (this.voices.length >= MAX_VOICES) {
      const cands = this.voices.filter((v) => v.prio <= prio);
      if (!cands.length) { this.stats.dropped++; return false; }
      this.steal(cands, now);
    }
    // variation: random, not the last one played
    let vi = o.variant;
    if (vi === undefined) {
      vi = this.rng.int(list.length);
      if (list.length > 1 && last && last.vi === vi) vi = (vi + 1) % list.length;
    }
    const buf = this.buffer(name, vi);
    const t = now + 0.006 + delay;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const rate = (o.rate || 1) * e.rate * (1 + (o.pitch === undefined ? 0.05 : o.pitch) * (this.rng() * 2 - 1));
    src.playbackRate.value = Math.max(0.2, rate);
    const room = !!o.room;
    const bus = room ? e.buses.roomSfx : e.buses.sfx;
    const vg = gain(ctx, g);
    const pn = panner(ctx, pan);
    const nodes = [vg, pn];
    let head = src;
    if (lp < 17000) { const f = biquadNode(ctx, 'lowpass', lp, 0.6); chain(src, f); nodes.push(f); head = f; }
    chain(head, vg, pn, bus.dry);
    if (wet > 0) { const w = gain(ctx, wet); chain(pn, w, bus.wet); nodes.push(w); }
    if (o.echo && !room) { const w = gain(ctx, o.echo); chain(pn, w, e.echoIn); nodes.push(w); }
    const off = o.offset || 0;
    const len = Math.max(0.01, Math.min(buf.duration - off, o.dur || buf.duration) / src.playbackRate.value);
    if (o.dur) { vg.gain.setValueAtTime(g, t + Math.max(0, len - 0.04)); vg.gain.linearRampToValueAtTime(0, t + len); }
    src.start(t, off);
    src.stop(t + len + 0.01);
    e.track([src], nodes, t, t + len);
    const v = { src, g: vg, end: t + len, prio, name, t0: t, level: g };
    this.voices.push(v);
    this.recent.set(name, { t: now, v, vi });
    this.stats.played++;
    return true;
  }

  /** fade out the weakest (lowest priority, then quietest, then oldest) of a list of voices */
  steal(list, now) {
    let best = null;
    for (const v of list) {
      if (v.end <= now) continue;
      if (!best || v.prio < best.prio || (v.prio === best.prio && (v.level < best.level * 0.7 || (v.level < best.level * 1.4 && v.t0 < best.t0)))) best = v;
    }
    if (!best) return;
    try {
      best.g.gain.cancelScheduledValues(now);
      best.g.gain.setTargetAtTime(0, now, 0.012);
      best.src.stop(now + 0.08);
    } catch (err) { /* already stopped */ }
    best.end = now;
    this.stats.stolen++;
  }

  prune(now) {
    if (this.voices.length && this.voices.some((v) => v.end <= now)) this.voices = this.voices.filter((v) => v.end > now);
  }

  /** voices sounding now */
  get count() { this.prune(this.e.now()); return this.voices.length; }

  /**
   * A looping sound (the saw's spin, the magnet's hum, a fire, a beam): placed like play(), follows set().
   * @returns {{set: (o: Object) => void, stop: (fade?: number) => void, alive: boolean}}
   */
  loop(name, o = {}) {
    const e = this.e, ctx = e.ctx;
    const dead = { set() {}, stop() {}, alive: false };
    if (!e.started || !e.canSchedule()) return dead;
    const buf = this.buffer(name, o.variant || 0);
    if (!buf) return dead;
    const now = e.now();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const base = o.rate || 1;
    e.rated(src.playbackRate, base);
    const lpf = biquadNode(ctx, 'lowpass', 18000, 0.6);
    const vg = gain(ctx, 0), pn = panner(ctx, 0), w = gain(ctx, 0.15);
    const bus = o.room ? e.buses.roomSfx : e.buses.sfx;
    chain(src, lpf, vg, pn, bus.dry);
    chain(pn, w, bus.wet);
    src.start(now + 0.01, this.rng() * buf.duration);
    e.noteSources(1, now, Infinity);
    const L = {
      alive: true, o: { ...o },
      set(p) { Object.assign(L.o, p); },
      stop(fade = 0.25) {
        if (!L.alive) return;
        L.alive = false;
        const t = e.now();
        vg.gain.cancelScheduledValues(t);
        vg.gain.setTargetAtTime(0, t, fade / 4);
        try { src.stop(t + fade + 0.05); } catch (err) { /* gone */ }
        src.onended = () => { e.unrate(src.playbackRate); e.endSources(1, now, e.now()); for (const n of [src, lpf, vg, pn, w]) { try { n.disconnect(); } catch (err) { /* gone */ } } };
        e.later(t + fade + 0.2, () => {});
      },
      tick(t) {
        const q = L.o;
        let g = q.gain === undefined ? 1 : q.gain, pan = q.pan || 0, lp = q.lp || 18000;
        if (q.x !== undefined) {
          const p = e.place3(q.x, q.y || 0, q.z || 0, q.radius || 1200, q.near || 120);
          g *= p.gain; pan = p.pan; lp = Math.min(lp, p.lp);
        }
        vg.gain.setTargetAtTime(g, t, 0.06);
        pn.pan.setTargetAtTime(pan, t, 0.06);
        lpf.frequency.setTargetAtTime(lp, t, 0.08);
        if (q.rate && q.rate !== L.rateSet) { L.rateSet = q.rate; e.unrate(src.playbackRate); e.rated(src.playbackRate, q.rate); }
      },
    };
    L.tick(now);
    this.loops.add(L);
    return L;
  }

  update(now) {
    for (const L of this.loops) { if (!L.alive) this.loops.delete(L); else L.tick(now); }
    this.prune(now);
    if (this.recent.size > 64) this.recent.clear();
  }
}
