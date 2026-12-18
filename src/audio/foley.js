// AZAHAR audio - FOLEY and ACTION: the one-shots of the game. Everything is built from the bank (bank.js) and a few
// live voices (swept noise, tones, loops with an envelope), placed in 3D by engine.place3, admitted by the voice
// pool, and drawn fresh at every play (variant, rate, level, filter, timing): no two shots, steps or blasts alike.
//
//   foley.trigger('shot', { x, y, z })                        the carbine: crack, gas, action, the street's slaps
//   foley.trigger('impact', { x, y, z, mat, surface, energy }) a bullet on a material (ricochets on hard ones)
//   foley.trigger('flyby', { pan, near })                     a bullet passing the lens
//   foley.trigger('explode', { x, y, z, energy, radius })     crack, body, sub, the street's tail, rubble raining
//   foley.trigger('break', { x, y, z, mat, count })           something giving way, by material
//   foley.trigger('land', { x, y, z, mat, impact, size })     a loose piece hitting the ground (floods are merged)
//   foley.trigger('collapse', { x, y, z, width })             a storey coming down
//   foley.trigger('ignite' | 'pop' | 'crash', { x, y, z })    fire catching, a light dying, a car stopped by a hit
//   foley.trigger('step', { x, y, z, surface, run, wet, debris })  and 'jump', 'land2', 'slide', 'grab', 'mantle',
//                 'climb', 'rustle', 'gadget' (the player: surfaces, the plastic coat, the electric gadgets)
//   foley.trigger('weapon', { id, phase, x, y, z, k })        the physical weapons (arpon, iman, mazo, onda, sierra)
//   foley.trigger('power', { id, x, y, z, px, py, pz })        the 13 powers, each with its own sound
//   foley.trigger('ui2', { kind })                            the weapon menu, the options menu, the loading screen
//   foley.trigger('wheel', { on })                            the weapon menu's drone (open / close)
//
// Materials are the destruction's names (src/destruct/materials.js): ladrillo, hormigon, yeso, azulejo, cristal,
// metal, chapa, madera, plastico, tela, neon, pantalla, cable, asfalto, planta, ceramica, hielo.

import { gain, biquadNode, panner, chain } from './graph.js';
import { clamp, xerp } from './dsp.js';

/** Names accepted by trigger(). */
export const FOLEY = ['shot', 'impact', 'flyby', 'explode', 'break', 'land', 'collapse', 'ignite', 'pop', 'crash', 'step', 'jump',
  'land2', 'slide', 'grab', 'mantle', 'climb', 'rustle', 'gadget', 'weapon', 'power', 'ui2', 'wheel'];

/** What a material sounds like, in families of the bank. */
const CLASS = {
  ladrillo: 'stone', hormigon: 'stone', yeso: 'stone', azulejo: 'stone', asfalto: 'stone', planta: 'soft',
  cristal: 'glass', neon: 'glass', pantalla: 'glass', ceramica: 'glass', hielo: 'glass',
  metal: 'metal', chapa: 'metal', cable: 'metal', madera: 'wood', plastico: 'plastic', tela: 'soft',
};
/** The grains and the heavy hits of each class (rubble settling). */
const RUBBLE = {
  stone: { grain: 'grit', heavy: 'brickHit', rate: [0.8, 1.3] },
  glass: { grain: 'tink', heavy: 'glassShard', rate: [0.85, 1.2] },
  metal: { grain: 'metalTick', heavy: 'sheetHit', rate: [0.7, 1.3] },
  wood: { grain: 'woodKnock', heavy: 'woodKnock', rate: [0.9, 1.5] },
  plastic: { grain: 'plasticTock', heavy: 'plasticTock', rate: [0.8, 1.3] },
  soft: { grain: 'grit', heavy: 'thud', rate: [0.6, 0.9] },
};
/** Overall level of the action against the bed (the ambience, the emitters, the music). */
const FX_GAIN = 1.25;
/** Speed of sound in world px per second (343 m/s, 42 px per metre). */
const SOUND = 343 * 42;
/** A rnd range [lo, hi] or a number. */
const R = (rng, v) => (Array.isArray(v) ? rng.range(v[0], v[1]) : v);

export class Foley {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine) {
    this.e = engine;
    this.rng = engine.rng.fork('foley');
    this.P = {};
    this.lastBreak = {};
    this.rub = {};
    for (const k of Object.keys(RUBBLE)) this.rub[k] = { n: 0, e: 0, x: 0, y: 0, z: 0, heavyT: -1 };
    this.drone = null;
    this.lastDeaf = -99;
  }

  /**
   * @param {string} name one of FOLEY @param {Object} [o] @returns {boolean} false if the name is unknown
   */
  trigger(name, o) {
    if (FOLEY.indexOf(name) < 0) return false;
    this['_' + name](o || {}, this.e.now() + 0.012);
    return true;
  }

  // ---------------------------------------------------------------------------------------------- the core

  /**
   * Plays one variant of a bank family. o: t, delay, i (variant), rate, gain, lp, hp, pan, x / y / z / room / radius
   * (placed in 3D), wet, bus ('sfx'), pool (family of the voice pool), prio, offset, slow (false: not pitched down in
   * slow motion). Returns the end time, or 0 if it did not play.
   */
  play(fam, o = {}, t0) {
    const e = this.e, ctx = e.ctx, rng = this.rng;
    const list = e.bank(fam);
    if (!list.length) return 0;
    let t = (o.t || t0 || e.now() + 0.012) + (o.delay ? R(rng, o.delay) : 0);
    let level = (o.gain === undefined ? 1 : R(rng, o.gain)) * (o.bus === 'ui' ? 1 : FX_GAIN);
    let pan = o.pan || 0, lp = o.lp || 0, wet = o.wet === undefined ? 0.12 : o.wet;
    if (o.x !== undefined) {
      const P = e.place3(o.x, o.y, o.z, o.radius || 1600, o.room, this.P);
      level *= P.gain;
      pan = clamp(pan + P.pan, -1, 1);
      lp = lp ? Math.min(lp, P.lp) : P.lp;
      wet = Math.max(wet, P.wet);
      if (o.travel) t += Math.min(0.3, P.dist / SOUND);
    }
    if (level < 0.003) return 0;
    const pool = o.pool || 'misc', prio = o.prio || 1;
    if (!e.pool.admit(pool, prio, level, t)) return 0;
    const buf = list[o.i === undefined ? rng.int(list.length) : o.i % list.length];
    const rate = R(rng, o.rate || 1) * (o.slow === false ? 1 : e.timeRate);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = gain(ctx, level);
    const p = panner(ctx, pan);
    const nodes = [g, p];
    let head = src;
    if (lp && lp < 17000) { const f = biquadNode(ctx, 'lowpass', lp, -3); head.connect(f); head = f; nodes.push(f); }
    if (o.hp) { const f = biquadNode(ctx, 'highpass', R(rng, o.hp), -3); head.connect(f); head = f; nodes.push(f); }
    const bus = e.buses[o.bus || 'sfx'];
    chain(head, g, p, bus.dry);
    if (wet > 0.01 && o.bus !== 'ui') { const w = gain(ctx, wet); g.connect(w); w.connect(bus.wet); nodes.push(w); }
    const off = o.offset ? Math.min(buf.duration * 0.5, R(rng, o.offset)) : 0;
    const end = t + (buf.duration - off) / rate + 0.02;
    src.start(t, off);
    src.stop(end);
    e.track([src], nodes, t, end);
    e.pool.add(pool, prio, level, t, end, g, [src]);
    return end;
  }

  /**
   * The output stage of a live voice (placed like play()). Returns null if it must not play, else
   * { input, t, nodes, sources, finish(end) }.
   */
  voice(o, t0) {
    const e = this.e, ctx = e.ctx, rng = this.rng;
    const t = (o.t || t0 || e.now() + 0.012) + (o.delay ? R(rng, o.delay) : 0);
    let level = (o.gain === undefined ? 1 : R(rng, o.gain)) * (o.bus === 'ui' ? 1 : FX_GAIN), pan = o.pan || 0, lp = o.lp || 0, wet = o.wet === undefined ? 0.15 : o.wet;
    if (o.x !== undefined) {
      const P = e.place3(o.x, o.y, o.z, o.radius || 1800, o.room, this.P);
      level *= P.gain; pan = clamp(pan + P.pan, -1, 1); lp = lp ? Math.min(lp, P.lp) : P.lp; wet = Math.max(wet, P.wet);
    }
    if (level < 0.003) return null;
    const pool = o.pool || 'power', prio = o.prio || 2;
    if (!e.pool.admit(pool, prio, level, t)) return null;
    const input = gain(ctx, 1), g = gain(ctx, level), p = panner(ctx, pan);
    const nodes = [input, g, p];
    let head = input;
    if (lp && lp < 17000) { const f = biquadNode(ctx, 'lowpass', lp, -3); head.connect(f); head = f; nodes.push(f); }
    const bus = e.buses[o.bus || 'sfx'];
    chain(head, g, p, bus.dry);
    if (wet > 0.01 && o.bus !== 'ui') { const w = gain(ctx, wet); g.connect(w); w.connect(bus.wet); nodes.push(w); }
    if (o.panTo !== undefined) { p.pan.setValueAtTime(pan, t); p.pan.linearRampToValueAtTime(clamp(o.panTo, -1, 1), t + (o.panTime || 1)); }
    const sources = [];
    return {
      input, t, nodes, sources, rate: e.timeRate,
      finish: (end) => {
        for (const s of sources) s.stop(end);
        e.track(sources, nodes, t, end);
        e.pool.add(pool, prio, level, t, end, g, sources);
      },
    };
  }

  /**
   * Swept noise into a voice: o: f0, f1 (swept over attack + dur, or o.sweep), q, type, attack, dur (the hold after
   * the attack), release, peak, exp (exponential swell), src ('white' | 'pink' | 'brown'), at (offset).
   */
  noise(v, o) {
    const e = this.e, ctx = e.ctx, t = v.t + (o.at || 0), attack = o.attack === undefined ? 0.01 : o.attack;
    const s = ctx.createBufferSource();
    s.buffer = e.buf(o.src || 'white');
    s.loop = true;
    s.playbackRate.value = (o.nrate || 1) * v.rate;
    const f = biquadNode(ctx, o.type || 'bandpass', o.f0, o.q === undefined ? 1 : o.q);
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1 && o.f1 !== o.f0) f.frequency.exponentialRampToValueAtTime(o.f1, t + (o.sweep || attack + o.dur));
    const g = gain(ctx, 0);
    const end = this.env(g.gain, t, o.peak === undefined ? 1 : o.peak, attack, o.dur, o.release === undefined ? 0.1 : o.release, o.exp);
    chain(s, f, g, v.input);
    v.nodes.push(f, g);
    s.start(t, this.rng() * 1.5);
    v.sources.push(s);
    return end;
  }

  /** A tone into a voice: o: type | wave, f0, f1, attack, dur (hold), release, peak, exp, lp, vib (Hz), vibDepth (cents), at. */
  tone(v, o) {
    const e = this.e, ctx = e.ctx, t = v.t + (o.at || 0), attack = o.attack === undefined ? 0.01 : o.attack;
    const osc = ctx.createOscillator();
    if (o.wave) osc.setPeriodicWave(e.wave(o.wave)); else osc.type = o.type || 'sine';
    const k = v.rate;
    osc.frequency.setValueAtTime(o.f0 * k, t);
    if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(o.f1 * k, t + (o.sweep || attack + o.dur));
    const g = gain(ctx, 0);
    const end = this.env(g.gain, t, o.peak === undefined ? 1 : o.peak, attack, o.dur, o.release === undefined ? 0.1 : o.release, o.exp);
    let head = osc;
    if (o.lp) { const f = biquadNode(this.e.ctx, 'lowpass', o.lp, o.lq === undefined ? -3 : o.lq); osc.connect(f); head = f; v.nodes.push(f); }
    chain(head, g, v.input);
    v.nodes.push(g);
    if (o.vib) {
      const l = ctx.createOscillator(), lg = gain(ctx, o.vibDepth || 20);
      l.frequency.value = o.vib;
      chain(l, lg, osc.detune);
      l.start(t);
      v.sources.push(l);
      v.nodes.push(lg);
    }
    osc.start(t);
    v.sources.push(osc);
    return end;
  }

  /** A loop buffer (fire, wind, tyre, rainDense ...) into a voice with an envelope. o: name, rate, dur, peak, attack, release, lp, hp. */
  loop(v, o) {
    const e = this.e, ctx = e.ctx, t = v.t + (o.at || 0);
    const s = ctx.createBufferSource();
    s.buffer = e.buf(o.name);
    s.loop = true;
    s.playbackRate.value = (o.rate || 1) * v.rate;
    const g = gain(ctx, 0);
    const end = this.env(g.gain, t, o.peak === undefined ? 1 : o.peak, o.attack === undefined ? 0.2 : o.attack, o.dur, o.release === undefined ? 0.6 : o.release, o.exp);
    let head = s;
    for (const [type, f] of [['lowpass', o.lp], ['highpass', o.hp]]) if (f) { const n = biquadNode(ctx, type, f, -3); head.connect(n); head = n; v.nodes.push(n); }
    chain(head, g, v.input);
    v.nodes.push(g);
    s.start(t, this.rng() * s.buffer.duration * 0.9);
    v.sources.push(s);
    return end;
  }

  /** Attack / hold / release (exponential swell with exp). Returns the end. */
  env(p, t, peak, attack, hold, release, exp) {
    if (exp) { p.setValueAtTime(0.0001, t); p.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack); }
    else { p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + attack); }
    p.setValueAtTime(peak, t + attack + hold);
    p.linearRampToValueAtTime(0, t + attack + hold + release);
    return t + attack + hold + release + 0.02;
  }

  /** Grains of a family scattered over time and space: o: fam, n, dur, x, y, z, spread, gain, rate, lp, hp, pool, wet. */
  scatter(o, t) {
    const rng = this.rng;
    const n = Math.round(R(rng, o.n));
    for (let i = 0; i < n; i++) {
      const dt = o.curve === 'fall' ? Math.min(o.dur, rng.exp(o.dur * 0.35) + o.dur * 0.08) : rng() * o.dur;
      this.play(o.fam, {
        t: t + dt, x: o.x === undefined ? undefined : o.x + (rng() - 0.5) * 2 * (o.spread || 0), y: o.y, z: o.z, room: o.room,
        pan: o.x === undefined ? (rng() - 0.5) * 1.4 : 0, gain: R(rng, o.gain) * (o.decay ? Math.exp(-dt / o.decay) : 1),
        rate: o.rate, lp: o.lp, hp: o.hp, pool: o.pool || 'debris', prio: o.prio || 0, wet: o.wet, bus: o.bus,
      });
    }
  }

  // ---------------------------------------------------------------------------------------------- weapons, hits

  _shot(o, t) {
    const rng = this.rng, at = { x: o.x, y: o.y, z: o.z, room: o.room };
    const inRoom = this.e.state.space && this.e.state.space !== 'street';
    this.play('gunCrack', { ...at, t, gain: [0.75, 0.9], rate: [0.94, 1.07], pool: 'gun', prio: 3, wet: 0.2 });
    this.play('gunTail', { ...at, t, delay: 0.004, gain: inRoom ? 0.18 : [0.42, 0.55], rate: [0.94, 1.06], lp: inRoom ? 2400 : 0, pool: 'gun', prio: 2, wet: 0.35 });
    if (rng() < 0.55) this.play('shell', { ...at, t, delay: [0.32, 0.5], gain: [0.1, 0.18], rate: [0.9, 1.15], pool: 'foley', prio: 0 });
    this.e.duck(0.12, 0.04, 0.35, t);
  }

  _flyby(o, t) {
    const near = clamp(o.near === undefined ? 1 : o.near, 0, 1), pan = clamp(o.pan || 0, -1, 1);
    this.play('whoosh', { t, pan, gain: 0.5 * near, rate: [2.3, 2.9], hp: 900, pool: 'gun', prio: 2, wet: 0.05 });
    this.play('boomCrack', { t, pan, gain: 0.13 * near, rate: [2, 2.4], hp: 2500, pool: 'gun', prio: 2, wet: 0.05 });
  }

  _impact(o, t) {
    const rng = this.rng, cls = CLASS[o.mat] || (o.surface === 'floor' ? 'stone' : 'stone');
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 1300, pool: 'impact', prio: 1, t };
    const k = clamp((o.energy || 30) / 30, 0.5, 2);
    if (cls === 'glass') {
      this.play(o.mat === 'ceramica' ? 'ceramic' : o.mat === 'hielo' ? 'iceBreak' : 'glassShard', { ...at, gain: [0.5, 0.75], rate: [0.85, 1.2] });
      if (o.mat === 'pantalla' || o.mat === 'neon') this.play('zap', { ...at, gain: 0.35, rate: [0.9, 1.4] });
    } else if (cls === 'metal') {
      this.play(o.mat === 'chapa' ? 'sheetHit' : 'metalTick', { ...at, gain: [0.4, 0.6], rate: o.mat === 'chapa' ? [1.3, 1.8] : [0.8, 1.2] });
      if (rng() < 0.3) this.play('ricochet', { ...at, delay: 0.01, gain: [0.18, 0.3], rate: [0.85, 1.15] });
    } else if (cls === 'wood') {
      this.play('woodKnock', { ...at, gain: [0.45, 0.65], rate: [1, 1.5] });
      this.play('woodCrack', { ...at, gain: 0.15, rate: [1.4, 1.9] });
    } else if (cls === 'plastic') {
      this.play('plasticTock', { ...at, gain: [0.4, 0.6], rate: [0.9, 1.3] });
    } else if (cls === 'soft') {
      this.play(o.mat === 'tela' ? 'clothTear' : 'thud', { ...at, gain: 0.25, rate: [1.6, 2.2] });
    } else {
      this.play('brickHit', { ...at, gain: [0.45, 0.6], rate: [1.15, 1.55] });
      this.scatter({ fam: 'grit', n: [2, 5], dur: 0.25, x: o.x, y: o.y, z: o.z, room: o.room, spread: 8, gain: [0.08, 0.18], rate: [0.9, 1.4], pool: 'debris' }, t + 0.02);
      if (rng() < 0.14) this.play('ricochet', { ...at, delay: 0.01, gain: [0.15, 0.26], rate: [0.85, 1.2] });
      if (o.surface === 'floor' && (this.e.state.rain || 0) > 0.1) this.play('splash', { ...at, gain: 0.25, rate: [1.2, 1.6] });
    }
    void k;
  }

  _explode(o, t) {
    const e = this.e, rng = this.rng;
    const k = clamp((o.energy || 100) / 130, 0.25, 1.6);
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 3200, travel: true, pool: 'blast', prio: 4, t };
    const big = 1.1 - 0.25 * Math.min(1, k);
    const P = e.place3(o.x, o.y, o.z, 3200, o.room, {});
    this.play('boomCrack', { ...at, gain: 0.9 * Math.min(1.2, k), rate: [0.85 * big, 1.05 * big], wet: 0.3 });
    this.play('boomBody', { ...at, gain: 0.9 * Math.min(1.25, k), rate: [0.82 * big, 1.02 * big], wet: 0.35 });
    this.play('boomSub', { ...at, gain: 1.0 * Math.min(1.3, k), rate: [0.85, 1.0], pan: 0, wet: 0.1 });
    const inRoom = e.state.space && e.state.space !== 'street';
    this.play('boomTail', { ...at, delay: [0.03, 0.08], gain: (inRoom ? 0.3 : 0.6) * Math.min(1.3, k), rate: [0.9, 1.05], wet: 0.45, prio: 3 });
    // what the blast throws: rubble raining back, glass from the windows around
    this.scatter({ fam: 'grit', n: 10 + 18 * k, dur: 2.2, curve: 'fall', x: o.x, y: 0, z: o.z, room: o.room, spread: (o.radius || 60) * 1.4, gain: [0.08, 0.25], rate: [0.7, 1.3], prio: 0 }, t + 0.25);
    if (rng() < 0.75) this.scatter({ fam: 'tink', n: 6 + 10 * k, dur: 1.6, curve: 'fall', x: o.x, y: 0, z: o.z, room: o.room, spread: (o.radius || 60) * 1.8, gain: [0.05, 0.16], rate: [0.8, 1.3], prio: 0 }, t + 0.18);
    if (rng() < 0.55) this.play('glassBreak', { ...at, delay: [0.08, 0.3], gain: 0.25 * k, rate: [0.85, 1.15], prio: 1, pool: 'break', travel: false });
    // the world sinks under it; right next to the camera, the ears ring
    const near = clamp(P.gain / 1.1, 0, 1);
    e.duck(clamp(0.25 + 0.5 * near * Math.min(1, k), 0, 0.8), 0.2 + 0.4 * near, 1.2 + 1.6 * near * k, t);
    // (sparingly: only a big one right at the camera, and not again for a while)
    if (P.dist < 320 && k > 0.75 && t - this.lastDeaf > 6) { this.lastDeaf = t; e.deafen(clamp((1 - P.dist / 320) * k, 0, 1), t); }
  }

  _break(o, t) {
    const rng = this.rng, mat = o.mat || 'ladrillo', cls = CLASS[mat] || 'stone';
    // at most one break voice per material every 70 ms; the counts in between are added up
    const L = this.lastBreak[mat] || (this.lastBreak[mat] = { t: -1, n: 0 });
    L.n += o.count || 1;
    if (t - L.t < 0.07) return;
    const n = L.n;
    L.t = t; L.n = 0;
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 1800, pool: 'break', prio: 2, t, wet: 0.2 };
    const big = n >= 6;
    if (mat === 'cristal') this.play(big ? 'glassBreak' : 'glassShard', { ...at, gain: big ? [0.55, 0.8] : [0.45, 0.65], rate: [0.85, 1.2] });
    else if (mat === 'neon' || mat === 'pantalla') {
      this.play('pop', { ...at, gain: 0.5, rate: [0.8, 1.2] });
      this.play('zap', { ...at, delay: 0.02, gain: 0.45, rate: [0.8, 1.3] });
      this.play('glassShard', { ...at, delay: 0.03, gain: 0.35 });
    } else if (mat === 'ceramica') this.play('ceramic', { ...at, gain: [0.5, 0.7], rate: [0.9, 1.2] });
    else if (mat === 'hielo') this.play('iceBreak', { ...at, gain: [0.5, 0.7], rate: [0.8, 1.2] });
    else if (cls === 'metal') {
      if (mat === 'cable') { this.play('zap', { ...at, gain: 0.4 }); this.play('metalTick', { ...at, gain: 0.3, rate: [0.5, 0.8] }); }
      else if (big && rng() < 0.6) this.play('metalBend', { ...at, gain: [0.4, 0.6], rate: [0.7, 1.15] });
      else this.play(mat === 'chapa' ? 'sheetHit' : 'metalClang', { ...at, gain: [0.35, 0.55], rate: [0.75, 1.2] });
    } else if (cls === 'wood') this.play('woodCrack', { ...at, gain: [0.45, 0.7], rate: [0.8, 1.2] });
    else if (cls === 'plastic') this.play('plasticCrack', { ...at, gain: [0.4, 0.6], rate: [0.85, 1.2] });
    else if (mat === 'tela') this.play('clothTear', { ...at, gain: [0.35, 0.5], rate: [0.8, 1.2] });
    else {
      this.play(big ? 'crumble' : 'brickHit', { ...at, gain: big ? [0.5, 0.7] : [0.4, 0.6], rate: big ? [0.75, 1.05] : [0.8, 1.2] });
      if (big) this.play('brickHit', { ...at, gain: 0.4, rate: [0.6, 0.8] });
    }
  }

  /** A loose piece landing: merged per class into the next update, the heavy ones heard on their own. */
  _land(o, t) {
    const cls = CLASS[o.mat] || 'stone', b = this.rub[cls], imp = o.impact || 100;
    b.n++; b.e += imp; b.x += o.x; b.y += o.y || 0; b.z += o.z || 0; b.room = o.room;
    if ((o.size || 0) > 60 && imp > 150 && t - b.heavyT > 0.06) {
      b.heavyT = t;
      const k = clamp(imp / 400, 0.3, 1.2), heavy = Math.min(1, (o.size || 60) / 400);
      this.play(RUBBLE[cls].heavy, { x: o.x, y: o.y, z: o.z, room: o.room, t, gain: 0.5 * k, rate: [0.5 + 0.3 * (1 - heavy), 0.8 + 0.3 * (1 - heavy)], pool: 'debris', prio: 2 });
      if (heavy > 0.3) this.play('thud', { x: o.x, y: o.y, z: o.z, room: o.room, t, gain: 0.45 * k, rate: [0.6, 0.85], pool: 'debris', prio: 2 });
    }
  }

  _collapse(o, t) {
    const e = this.e, at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 3200, pool: 'blast', prio: 4, t, travel: true };
    this.play('metalBend', { ...at, gain: 0.7, rate: [0.55, 0.7], wet: 0.35 });
    this.play('crumble', { ...at, delay: 0.25, gain: 0.8, rate: [0.65, 0.8], wet: 0.3 });
    this.play('crumble', { ...at, delay: 0.7, gain: 0.7, rate: [0.55, 0.7], wet: 0.35 });
    this.play('boomSub', { ...at, delay: 0.55, gain: 0.85, rate: [0.65, 0.75], pan: 0 });
    this.play('boomTail', { ...at, delay: 0.6, gain: 0.55, rate: [0.8, 0.9], wet: 0.5 });
    this.scatter({ fam: 'grit', n: 40, dur: 3, curve: 'fall', x: o.x, y: 0, z: o.z, room: o.room, spread: (o.width || 200) * 0.6, gain: [0.1, 0.3], rate: [0.6, 1.1] }, t + 0.5);
    e.duck(0.5, 0.8, 2.5, t + 0.5);
  }

  _ignite(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 1400, pool: 'misc', prio: 1, t };
    this.play('whoosh', { ...at, gain: 0.45, rate: [0.45, 0.6], lp: 1400 });
    this.play('boomBody', { ...at, gain: 0.12, rate: [1.5, 1.9], hp: 300 });
  }

  _pop(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 1500, pool: 'break', prio: 2, t };
    this.play('pop', { ...at, gain: 0.55, rate: [0.8, 1.2] });
    this.play('zap', { ...at, delay: 0.01, gain: 0.4, rate: [0.7, 1.1] });
    this.scatter({ fam: 'tink', n: [3, 6], dur: 0.6, curve: 'fall', x: o.x, y: 0, z: o.z, spread: 20, gain: [0.05, 0.12], rate: [0.9, 1.3], room: o.room }, t + 0.25);
  }

  /** A car stopped by a hit: tyres scrubbing, the body knocked, glass. */
  _crash(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, radius: 2000, pool: 'break', prio: 3, t };
    this.play('scrape', { ...at, gain: 0.5, rate: [1.6, 2.1], hp: 700 });
    this.play('sheetHit', { ...at, delay: 0.05, gain: 0.6, rate: [0.7, 0.9] });
    this.play('glassShard', { ...at, delay: 0.08, gain: 0.35 });
    this.play('thunk', { ...at, delay: 0.04, gain: 0.5, rate: [0.7, 0.9] });
  }

  // ---------------------------------------------------------------------------------------------- the player

  _step(o, t) {
    const rng = this.rng, surf = o.surface || 'concrete';
    const fam = surf === 'metal' ? 'stepMetal' : surf === 'wood' ? 'stepWood' : surf === 'tile' ? 'stepTile' : 'stepConcrete';
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 900, pool: 'step', prio: 1, t, wet: 0.08 };
    const run = !!o.run;
    this.play(fam, { ...at, gain: run ? [0.36, 0.48] : [0.24, 0.34], rate: [0.9, 1.1] });
    if ((o.wet || 0) > 0.05) this.play('splash', { ...at, gain: (run ? 0.3 : 0.18) * Math.min(1, o.wet), rate: [0.9, 1.3] });
    if (o.debris) this.play('crunch', { ...at, gain: run ? 0.3 : 0.2, rate: [0.85, 1.2] });
    if (run && rng() < 0.7) this.play('rustle', { ...at, gain: [0.08, 0.14], rate: [0.9, 1.25], pool: 'foley', prio: 0 });
  }

  _jump(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 900, pool: 'foley', prio: 1, t, wet: 0.06 };
    this.play('whoosh', { ...at, gain: o.kind === 'double' ? 0.3 : 0.18, rate: o.kind === 'double' ? [0.75, 0.9] : [1.05, 1.3] });
    this.play('rustle', { ...at, gain: [0.14, 0.22], rate: [0.9, 1.2] });
    if (o.kind === 'wall') { this.play('grab', { ...at, gain: 0.3, rate: [0.8, 1] }); this.play('thud', { ...at, gain: 0.2, rate: [1.3, 1.6] }); }
    if (o.kind === 'double') this.play('servo', { ...at, gain: 0.08, rate: [1.1, 1.4] });
    else this.play(o.surface === 'metal' ? 'stepMetal' : 'stepConcrete', { ...at, gain: 0.18, rate: [1.1, 1.3], pool: 'step' });
  }

  _land2(o, t) {
    const k = clamp(o.k === undefined ? 0.5 : o.k, 0, 1);
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 1000, pool: 'foley', prio: 2, t, wet: 0.1 };
    this.play('thud', { ...at, gain: 0.25 + 0.4 * k, rate: [0.85, 1.05] });
    const fam = o.surface === 'metal' ? 'stepMetal' : o.surface === 'wood' ? 'stepWood' : o.surface === 'tile' ? 'stepTile' : 'stepConcrete';
    this.play(fam, { ...at, gain: 0.3 + 0.25 * k, rate: [0.8, 0.95], pool: 'step' });
    if ((o.wet || 0) > 0.05) this.play('splash', { ...at, gain: (0.25 + 0.3 * k) * Math.min(1, o.wet), rate: [0.75, 1] });
    this.play('rustle', { ...at, gain: 0.15 + 0.15 * k, rate: [0.85, 1.1] });
    if (o.roll) { this.play('scrape', { ...at, delay: 0.06, gain: 0.25, rate: [1, 1.3] }); this.play('rustle', { ...at, delay: 0.2, gain: 0.18 }); }
    if (o.debris) this.play('crunch', { ...at, gain: 0.35 });
  }

  _slide(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 1000, pool: 'foley', prio: 1, t };
    this.play('scrape', { ...at, gain: 0.35, rate: [0.9, 1.15] });
    if ((o.wet || 0) > 0.05) this.scatter({ fam: 'splash', n: 3, dur: 0.4, x: o.x, y: o.y, z: o.z, gain: [0.1, 0.18], rate: [1.1, 1.5], pool: 'step' }, t);
    this.play('rustle', { ...at, gain: 0.2 });
  }

  _grab(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 900, pool: 'foley', prio: 1, t, wet: 0.06 };
    this.play('grab', { ...at, gain: [0.25, 0.35], rate: [0.85, 1.15] });
    const metal = /ladder|pipe|fireEscape|metal|scaffold|andamio/.test(o.kind || '');
    if (metal) this.play('stepMetal', { ...at, gain: 0.2, rate: [1.2, 1.5] });
    this.play('rustle', { ...at, gain: [0.1, 0.16] });
  }

  _mantle(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 900, pool: 'foley', prio: 1, t, wet: 0.06 };
    this.play('scrape', { ...at, gain: 0.2, rate: [1.3, 1.7] });
    this.play('rustle', { ...at, gain: 0.2, delay: 0.05 });
    this.play('thud', { ...at, delay: 0.18, gain: 0.15, rate: [1.3, 1.5] });
  }

  _climb(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 900, pool: 'foley', prio: 0, t, wet: 0.06 };
    const metal = /ladder|pipe|fireEscape|metal/.test(o.kind || '');
    this.play(metal ? 'stepMetal' : 'grab', { ...at, gain: metal ? [0.12, 0.2] : [0.12, 0.18], rate: [1.1, 1.4] });
    if (this.rng() < 0.5) this.play('rustle', { ...at, gain: [0.06, 0.1] });
  }

  _rustle(o, t) {
    this.play('rustle', { x: o.x, y: o.y, z: o.z, room: o.room, radius: 800, t, gain: clamp(o.k || 0.1, 0, 0.3), rate: [0.85, 1.25], pool: 'foley', prio: 0, wet: 0.04 });
  }

  /** The traveller's electric gadgets: a spark, a charge whirr, a discharge. */
  _gadget(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 900, pool: 'foley', prio: 1, t, wet: 0.08 };
    if (o.kind === 'charge') { this.play('servo', { ...at, gain: 0.14, rate: [0.8, 1.1] }); this.play('zap', { ...at, delay: 0.12, gain: 0.08, rate: [1.6, 2.2], hp: 1500 }); }
    else this.play('zap', { ...at, gain: [0.05, 0.11], rate: [1.5, 2.3], hp: 1200 });
  }

  // ---------------------------------------------------------------------------------------------- the arsenal

  _weapon(o, t) {
    const at = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 1400, pool: 'weapon', prio: 3, t, wet: 0.12 };
    const id = o.id, ph = o.phase || 'fire';
    if (id === 'arpon') {
      if (ph === 'fire') { this.play('thunk', { ...at, gain: 0.5, rate: [1.3, 1.6] }); this.play('whoosh', { ...at, gain: 0.35, rate: [1.7, 2.1] }); this.play('servo', { ...at, gain: 0.2, rate: [0.6, 0.75] }); }
      else if (ph === 'bite') { this.play('thunk', { ...at, gain: 0.55, rate: [0.9, 1.1] }); this.play('metalTick', { ...at, gain: 0.3, rate: [0.6, 0.8] }); }
      else this.play('grab', { ...at, gain: 0.3, rate: [0.6, 0.8] });
    } else if (id === 'iman') {
      if (ph === 'release') {
        this.play('whoosh', { ...at, gain: 0.55, rate: [0.6, 0.75] });
        this.play('boomBody', { ...at, gain: 0.25, rate: [1.5, 1.8], hp: 200 });
        const v = this.voice({ ...at, gain: 0.25 });
        if (v) v.finish(this.tone(v, { type: 'sawtooth', f0: 420, f1: 40, dur: 0.55, attack: 0.005, release: 0.1, peak: 0.35, lp: 1400 }));
      } else {
        const v = this.voice({ ...at, gain: 0.22 });
        if (v) v.finish(this.tone(v, { type: 'sawtooth', f0: 50, f1: 300, dur: 0.4, attack: 0.02, release: 0.1, peak: 0.4, lp: 1200 }));
      }
    } else if (id === 'mazo') {
      if (ph === 'release') {
        const k = clamp(o.k === undefined ? 0.5 : o.k, 0, 1);
        this.play('whoosh', { ...at, gain: 0.45, rate: [0.55, 0.7] });
        this.play('thunk', { ...at, delay: 0.09, gain: 0.7 + 0.3 * k, rate: [0.6, 0.8] });
        this.play('boomSub', { ...at, delay: 0.09, gain: 0.35 + 0.4 * k, rate: [1, 1.2], pan: 0 });
        this.play('brickHit', { ...at, delay: 0.1, gain: 0.5, rate: [0.6, 0.8] });
        this.e.duck(0.2 + 0.25 * k, 0.1, 0.8, t + 0.09);
      } else {
        const v = this.voice({ ...at, gain: 0.18, prio: 1 });
        if (v) v.finish(this.tone(v, { type: 'sawtooth', f0: 90, f1: 380, dur: 1.2, attack: 0.05, release: 0.15, peak: 0.3, lp: 900, vib: 9, vibDepth: 25 }));
      }
    } else if (id === 'onda') {
      this.play('boomBody', { ...at, gain: 0.55, rate: [1.45, 1.7], hp: 180, wet: 0.25 });
      this.play('whoosh', { ...at, gain: 0.7, rate: [0.4, 0.5] });
      this.play('boomSub', { ...at, gain: 0.45, rate: [1.2, 1.4], pan: 0 });
      const v = this.voice({ ...at, gain: 0.45 });
      if (v) v.finish(this.noise(v, { f0: 300, f1: 2400, q: 0.8, dur: 0.35, attack: 0.01, release: 0.4, peak: 0.6 }));
      this.e.duck(0.25, 0.1, 0.9, t);
    } else if (id === 'sierra') {
      if (ph === 'bounce') { this.play('metalTick', { ...at, gain: 0.45, rate: [0.5, 0.75] }); this.play('scrape', { ...at, gain: 0.3, rate: [2, 2.6] }); }
      else { this.play('servo', { ...at, gain: 0.35, rate: [0.5, 0.6] }); this.play('whoosh', { ...at, gain: 0.4, rate: [1.2, 1.5] }); }
    }
  }

  /** The 13 powers: their first moment (the rest is in the bus's explosions, breaks and the glue's emitters). */
  _power(o, t) {
    const e = this.e, rng = this.rng;
    const T = { x: o.x, y: o.y, z: o.z, room: o.room, radius: 2600, pool: 'power', prio: 4, t };
    const P = { x: o.px === undefined ? o.x : o.px, y: o.py, z: o.pz === undefined ? o.z : o.pz, room: o.room, radius: 1400, pool: 'power', prio: 4, t };
    // the gadgets light up for every power
    this.play('zap', { ...P, gain: 0.12, rate: [1.6, 2.2], hp: 1500, prio: 2 });
    this.play('servo', { ...P, gain: 0.12, rate: [0.9, 1.2], prio: 2 });
    const id = String(o.id || '').replace('poder-', '');
    const v = (at, g, extra) => this.voice({ ...at, gain: g, ...extra });
    let w;
    switch (id) {
      case '1': {                                                         // PISOTÓN: the ground hit
        this.play('thud', { ...P, gain: 0.9, rate: [0.5, 0.6] });
        this.play('boomSub', { ...P, gain: 0.8, rate: [0.9, 1.05], pan: 0 });
        this.play('crumble', { ...P, delay: 0.05, gain: 0.55, rate: [0.75, 0.9] });
        this.play('boomBody', { ...P, gain: 0.3, rate: [1.3, 1.5], lp: 1500 });
        e.duck(0.35, 0.15, 1.2, t);
        break;
      }
      case '2': {                                                         // METEORITO: the rock falling out of the sky
        const dur = o.dur || 1;
        if ((w = v(T, 1.3, { prio: 4, radius: 3200 }))) {
          const end = Math.max(this.noise(w, { f0: 2600, f1: 380, q: 1.6, dur: 0.04, attack: dur * 0.92, release: 0.08, peak: 0.9, exp: true }),
            this.noise(w, { src: 'brown', type: 'lowpass', f0: 120, f1: 320, q: -3, dur: 0.04, attack: dur * 0.92, release: 0.1, peak: 2.2, exp: true }),
            this.tone(w, { type: 'sawtooth', f0: 900, f1: 240, dur: 0.04, attack: dur * 0.92, release: 0.05, peak: 0.06, exp: true, lp: 2000 }));
          w.finish(end);
        }
        break;
      }
      case '3': {                                                         // RAYO: a cutting beam
        if ((w = v(P, 0.55))) {
          const dur = 1.35;
          w.finish(Math.max(this.tone(w, { type: 'sawtooth', f0: 110, f1: 104, dur, attack: 0.03, release: 0.25, peak: 0.3, lp: 3000, vib: 31, vibDepth: 60 }),
            this.tone(w, { type: 'square', f0: 220.5, f1: 208, dur, attack: 0.03, release: 0.25, peak: 0.12, lp: 5000 }),
            this.noise(w, { f0: 3500, f1: 2200, q: 1.2, dur, attack: 0.02, release: 0.25, peak: 0.5 })));
        }
        this.scatter({ fam: 'zap', n: 6, dur: 1.3, x: o.x, y: o.y, z: o.z, spread: 120, gain: [0.15, 0.3], rate: [0.8, 1.4], pool: 'power' }, t);
        break;
      }
      case '4': {                                                         // TORMENTA: lightning from neon to neon
        this.scatter({ fam: 'zap', n: 7, dur: 0.9, x: o.x, y: o.y, z: o.z, spread: 160, gain: [0.35, 0.6], rate: [0.6, 1.1], pool: 'power', prio: 3 }, t);
        e.sfx.thunder({ distance: 0.02, gain: 0.9 }, t + 0.05);
        this.play('boomCrack', { ...T, gain: 0.5, rate: [1.3, 1.6], hp: 400 });
        break;
      }
      case '5': {                                                         // IMPLOSIÓN: everything sucked into a point
        if ((w = v(T, 0.7))) {
          const dur = o.dur || 1.3;
          w.finish(Math.max(this.noise(w, { f0: 6000, f1: 300, q: 1.1, dur: 0.02, attack: dur, release: 0.04, peak: 0.8, exp: true }),
            this.tone(w, { type: 'sine', f0: 180, f1: 38, dur: 0.02, attack: dur, release: 0.05, peak: 0.6, exp: true }),
            this.loop(w, { name: 'wind', rate: 1.8, dur: 0.02, attack: dur * 0.9, release: 0.1, peak: 0.6, exp: true })));
        }
        break;
      }
      case '6': {                                                         // EMBESTIDA: the charge
        this.play('whoosh', { ...P, gain: 0.7, rate: [0.5, 0.6] });
        this.play('boomBody', { ...P, gain: 0.25, rate: [1.6, 1.9], hp: 300 });
        this.play('thud', { ...T, delay: 0.3, gain: 0.6, rate: [0.6, 0.75] });
        break;
      }
      case 'telequinesis': {                                              // a hum that grips
        if ((w = v(T, 0.4))) {
          w.finish(Math.max(this.tone(w, { type: 'sine', f0: 165, f1: 220, dur: 1.2, attack: 0.15, release: 0.4, peak: 0.5, vib: 5.5, vibDepth: 30 }),
            this.tone(w, { type: 'sine', f0: 247, f1: 330, dur: 1.2, attack: 0.25, release: 0.4, peak: 0.3, vib: 4.1, vibDepth: 40 }),
            this.noise(w, { f0: 700, f1: 1600, q: 6, dur: 1.2, attack: 0.3, release: 0.4, peak: 0.6 })));
        }
        break;
      }
      case 'tornado': {                                                   // a vortex that walks to the sight
        if ((w = v(T, 0.85, { pan: -0.4 * (o.dir || 1), panTo: 0.4 * (o.dir || 1), panTime: 5 }))) {
          const dur = 5.5;
          w.finish(Math.max(this.loop(w, { name: 'wind', rate: 1.35, dur: dur - 0.8, attack: 0.6, release: 0.8, peak: 1.1 }),
            this.noise(w, { f0: 280, f1: 700, q: 2.5, dur: dur - 0.8, attack: 0.6, release: 0.8, peak: 0.7 }),
            this.noise(w, { src: 'brown', type: 'lowpass', f0: 140, f1: 140, q: -3, dur: dur - 0.8, attack: 0.6, release: 0.8, peak: 2 })));
        }
        this.scatter({ fam: 'grit', n: 30, dur: 5, x: o.x, y: o.y, z: o.z, spread: 90, gain: [0.08, 0.2], rate: [0.7, 1.3], pool: 'power' }, t + 0.3);
        break;
      }
      case 'congelar': {                                                  // frost spreading
        this.scatter({ fam: 'crunch', n: 10, dur: 1.4, x: o.x, y: o.y, z: o.z, spread: 80, gain: [0.15, 0.3], rate: [1.3, 1.9], pool: 'power' }, t);
        this.play('metalBend', { ...T, gain: 0.35, rate: [1.8, 2.3] });
        this.play('iceBreak', { ...T, delay: 0.15, gain: 0.3, rate: [1.1, 1.4] });
        if ((w = v(T, 0.3))) w.finish(this.noise(w, { f0: 6000, f1: 9000, q: 2, dur: 1.2, attack: 0.05, release: 0.6, peak: 0.5 }));
        break;
      }
      case 'pulso': {                                                     // EMP: charge, thoom, everything dies
        if ((w = v(P, 0.5))) {
          w.finish(Math.max(this.tone(w, { type: 'sine', f0: 180, f1: 2400, dur: 0.04, attack: 0.5, release: 0.02, peak: 0.4, exp: true }),
            this.tone(w, { at: 0.57, type: 'sawtooth', f0: 420, f1: 30, dur: 1.4, attack: 0.005, release: 0.3, peak: 0.25, lp: 1200 })));
        }
        this.play('boomSub', { ...T, delay: 0.56, gain: 0.8, pan: 0, rate: [1.1, 1.3] });
        this.play('boomBody', { ...T, delay: 0.56, gain: 0.4, rate: [1.6, 2], hp: 600 });
        this.scatter({ fam: 'zap', n: 10, dur: 1.2, x: o.x, y: o.y, z: o.z, spread: 260, gain: [0.15, 0.35], rate: [0.7, 1.3], pool: 'power' }, t + 0.6);
        e.duck(0.45, 0.4, 1.5, t + 0.56);
        break;
      }
      case 'tormenta-local': {                                            // TEMPORAL: a black cloud bursting
        if ((w = v(T, 0.75))) {
          w.finish(Math.max(this.loop(w, { name: 'rainDense', rate: 1, dur: 5.2, attack: 0.8, release: 1, peak: 1.4 }),
            this.loop(w, { name: 'wind', rate: 0.9, dur: 5.2, attack: 1, release: 1, peak: 0.5 })));
        }
        for (let i = 0; i < 3; i++) e.sfx.thunder({ distance: rng.range(0, 0.15), delay: rng.range(0.6, 5.5), gain: 0.8 }, t);
        break;
      }
      case 'granizo': {                                                   // hail hammering the facades
        this.scatter({ fam: 'tink', n: 90, dur: 3.1, x: o.x, y: o.y, z: o.z, spread: 160, gain: [0.08, 0.22], rate: [0.6, 1.2], pool: 'power', prio: 1 }, t + 0.3);
        this.scatter({ fam: 'metalTick', n: 40, dur: 3.1, x: o.x, y: o.y, z: o.z, spread: 160, gain: [0.08, 0.2], rate: [0.7, 1.4], pool: 'power', prio: 1 }, t + 0.3);
        if ((w = v(T, 0.45))) w.finish(this.loop(w, { name: 'rainDense', rate: 1.6, dur: 2.6, attack: 0.3, release: 0.6, peak: 0.9, hp: 1200 }));
        break;
      }
      case 'huracan': {                                                   // a gale down the street
        if ((w = v(P, 1, { pan: -0.7 * (o.dir || 1), panTo: 0.8 * (o.dir || 1), panTime: 4.2 }))) {
          w.finish(Math.max(this.loop(w, { name: 'wind', rate: 1.15, dur: 3.2, attack: 0.7, release: 0.9, peak: 1.4 }),
            this.loop(w, { name: 'wind', rate: 0.6, dur: 3.2, attack: 0.9, release: 0.9, peak: 1.2, lp: 500 })));
        }
        this.scatter({ fam: 'grit', n: 26, dur: 4, x: o.x, y: o.y, z: o.z, spread: 300, gain: [0.08, 0.2], rate: [0.7, 1.2], pool: 'power' }, t + 0.5);
        this.scatter({ fam: 'metalTick', n: 10, dur: 4, x: o.x, y: o.y, z: o.z, spread: 300, gain: [0.06, 0.15], rate: [0.5, 0.9], pool: 'power' }, t + 0.5);
        break;
      }
      default: break;
    }
  }

  // ---------------------------------------------------------------------------------------------- interface

  _ui2(o, t) {
    const ui = { t, bus: 'ui', pool: 'ui', prio: 2, slow: false, wet: 0 };
    const kind = o.kind;
    if (kind === 'wheelOpen') {
      this.play('whoosh', { ...ui, gain: 0.35, rate: [0.45, 0.55] });
      const v = this.voice({ ...ui, gain: 0.3 });
      if (v) { v.rate = 1; v.finish(this.tone(v, { type: 'sine', f0: 240, f1: 52, dur: 0.6, attack: 0.01, release: 0.25, peak: 0.6 })); }
    } else if (kind === 'wheelClose') {
      this.play('whoosh', { ...ui, gain: 0.25, rate: [1.1, 1.3] });
      const v = this.voice({ ...ui, gain: 0.2 });
      if (v) { v.rate = 1; v.finish(this.tone(v, { type: 'sine', f0: 60, f1: 260, dur: 0.3, attack: 0.01, release: 0.1, peak: 0.5 })); }
    } else if (kind === 'wheelHover') {
      this.play('grab', { ...ui, gain: 0.12, rate: [2.4, 2.8] });
      this.play('tink', { ...ui, gain: 0.05, rate: [1.3, 1.7] });
    } else if (kind === 'wheelPick') {
      this.play('metalTick', { ...ui, gain: 0.2, rate: [0.75, 0.85] });
      this.play('whoosh', { ...ui, gain: 0.2, rate: [1.6, 1.9] });
      this.play('bleep', { ...ui, gain: 0.12, rate: [0.5, 0.5] });
    } else if (kind === 'menuOpen' || kind === 'menuClose') {
      this.play('whoosh', { ...ui, gain: 0.14, rate: kind === 'menuOpen' ? [1.3, 1.5] : [1.6, 1.8] });
      this.play('bleep', { ...ui, gain: 0.08, rate: kind === 'menuOpen' ? 0.5 : 0.4 });
    } else if (kind === 'menuTick') {
      this.play('grab', { ...ui, gain: 0.07, rate: [2.8, 3.2] });
    } else if (kind === 'loaderTick') {
      this.play('metalTick', { ...ui, gain: 0.06, rate: [0.6, 1] });
    } else if (kind === 'loaderDone') {
      this.play('zap', { ...ui, gain: 0.15, rate: [0.8, 1] });
      this.play('servo', { ...ui, gain: 0.12, rate: [0.5, 0.6] });
    }
  }

  /** The weapon menu's drone: a low, slow pulse under the slowed street while it is open. */
  _wheel(o, t) {
    const e = this.e, ctx = e.ctx;
    if (o.on && !this.drone) {
      const g = gain(ctx, 0), lp = biquadNode(ctx, 'lowpass', 900, -3);
      const o1 = ctx.createOscillator(), o2 = ctx.createOscillator(), o3 = ctx.createOscillator();
      o1.frequency.value = 55; o2.frequency.value = 82.6; o3.type = 'triangle'; o3.frequency.value = 110.3;
      const g3 = gain(ctx, 0.25);
      chain([o1, o2], lp, g, e.buses.ui.dry);
      chain(o3, g3, lp);
      const lfo = ctx.createOscillator(), lg = gain(ctx, 0.12);
      lfo.frequency.value = 0.9;
      chain(lfo, lg, g.gain);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.25);
      for (const s of [o1, o2, o3, lfo]) s.start(t);
      this.drone = { g, srcs: [o1, o2, o3, lfo], nodes: [g, lp, g3, lg], t0: t };
      e.noteSources(4, t, Infinity);
    } else if (!o.on && this.drone) {
      const d = this.drone;
      this.drone = null;
      d.g.gain.cancelScheduledValues(t);
      d.g.gain.setTargetAtTime(0, t, 0.08);
      const end = t + 0.6;
      for (const s of d.srcs) s.stop(end);
      e.endSources(4, d.t0, end);
      d.srcs[0].onended = () => { for (const n of [...d.srcs, ...d.nodes]) { try { n.disconnect(); } catch (err) { /* gone */ } } };
    }
  }

  // ---------------------------------------------------------------------------------------------- per tick

  /** The rubble that landed since the last tick, a few grains per class (about 30 times per second). */
  update(now) {
    const rng = this.rng;
    for (const cls of Object.keys(this.rub)) {
      const b = this.rub[cls];
      if (!b.n) continue;
      const n = b.n, imp = b.e / n, x = b.x / n, y = b.y / n, z = b.z / n, room = b.room;
      b.n = 0; b.e = 0; b.x = 0; b.y = 0; b.z = 0;
      const grains = Math.min(5, 1 + Math.floor(Math.log2(n + 1)));
      const R0 = RUBBLE[cls];
      for (let i = 0; i < grains; i++) {
        this.play(R0.grain, {
          t: now + 0.012 + rng() * 0.03, x: x + (rng() - 0.5) * 30, y, z, room, radius: 1500,
          gain: clamp(imp / 300, 0.08, 0.5) * rng.range(0.4, 1) * Math.min(1.5, 0.6 + n * 0.08), rate: R0.rate, pool: 'debris', prio: 0,
        });
      }
    }
  }
}
