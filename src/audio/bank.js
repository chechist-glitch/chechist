// AZAHAR audio - THE SAMPLE BANK: every one-shot of the game (weapons, powers, explosions, the breaking of each
// material, footsteps on each surface, the body's moves, the interface) and the drum kit of the score, synthesised
// in plain JS at load time (synth.js) in small steps. Each sound has a few variations; fx.js plays them back with a
// little random pitch, so nothing repeats exactly. All mono except the explosions (stereo pairs).
//
//   const bank = await buildBank(48000, seed, pause);   // { sampleRate, sounds: { name: Float32Array[] | [L, R][] } }
//
// Sound design notes (everything original): a sound is built in layers - a TRANSIENT (the first 5-20 ms, what the
// ear localises), a BODY (pitch / resonance of the thing), a TAIL (texture: debris, air, ringing). The reverb, the
// canyon's slap-back, the distance filters and the pitch randomisation are added live (engine.js, fx.js).

import { createRng } from './rng.js';
import { createSynth } from './synth.js';

const CACHE = new Map();

/**
 * @param {number} sampleRate
 * @param {number} seed
 * @param {() => Promise<void>} [pause]
 * @returns {Promise<{sampleRate: number, sounds: Object<string, Array>, buildMs: number}>}
 */
export function buildBank(sampleRate, seed, pause) {
  const key = sampleRate + ':' + seed;
  if (!CACHE.has(key)) CACHE.set(key, compute(sampleRate, seed >>> 0, pause || (() => Promise.resolve())));
  return CACHE.get(key);
}

async function compute(sr, seed, pause) {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const root = createRng(seed ^ 0x5a17);
  const sounds = {};
  let spent = 0, t = now();
  const step = async () => { spent += now() - t; await pause(); t = now(); };
  for (const group of GROUPS) {
    for (const [name, count, make] of group) {
      const rng = root.fork(name), S = createSynth(sr, rng);
      const list = [];
      for (let i = 0; i < count; i++) list.push(make(S, i, rng));
      sounds[name] = list;
    }
    await step();
  }
  spent += now() - t;
  return { sampleRate: sr, sounds, buildMs: spent };
}

// ------------------------------------------------------------------------------------------------ building blocks

/** a thud: a sine dropping in pitch, with a click on top */
function thud(S, dur, f0, f1, tau, click = 0.3, clickF = 3000) {
  const o = S.sweep(dur, f0, f1, tau * 1.5);
  S.env(o, 0.001, tau);
  if (click > 0) S.mix(o, S.hp(S.env(S.noise(0.02), 0.0003, 0.003), clickF), 0, click);
  return o;
}
/** filtered noise burst */
function burst(S, dur, attack, tau, lo, hi) {
  const o = S.noise(dur);
  if (hi) S.lp(o, hi);
  if (lo) S.hp(o, lo);
  return S.env(o, attack, tau);
}
/** a metal object: inharmonic partials (ratios of a thin plate / bar) */
function metal(S, dur, f, tau, bright = 1, ratios = [1, 2.76, 5.4, 8.93, 13.34, 1.58, 3.9]) {
  const parts = ratios.map((r, i) => [f * r, (i === 0 ? 0.6 : 0.5 / (1 + i * 0.6)) * (i > 3 ? bright : 1), tau / (1 + i * 0.35)]);
  return S.modes(dur, parts, 0.03);
}
/** wood knock: two or three low damped modes */
function wood(S, dur, f, tau) {
  return S.modes(dur, [[f, 0.7, tau], [f * 2.3, 0.35, tau * 0.6], [f * 4.1, 0.2, tau * 0.35]], 0.05);
}
/** glass: bright partials and a scatter of tiny tinkles */
function tinkles(S, dur, count, spread, lo = 2500, hi = 9000, level = 0.35) {
  const o = S.zeros(dur);
  S.scatter(o, count, spread, () => {
    const f = S.rng.range(lo, hi);
    return S.gain(S.modes(0.25, [[f, 1, 0.03 + 0.05 * S.rng()], [f * 1.53, 0.5, 0.02], [f * 2.31, 0.3, 0.015]], 0.02), level * (0.3 + S.rng()));
  }, 0, 1.6);
  return o;
}
/** a rattle of small hard pieces landing: grains of band-passed noise clicks */
function rattle(S, dur, count, spread, f0, f1, level = 0.5, bunch = 1.8) {
  const o = S.zeros(dur);
  S.scatter(o, count, spread, () => {
    const f = S.rng.range(f0, f1), g = S.env(S.noise(0.05), 0.0004, 0.004 + 0.01 * S.rng());
    S.bp(g, f, 1.4);
    return S.gain(g, level * (0.25 + S.rng()));
  }, 0.02, bunch);
  return o;
}
/** an air whoosh: noise through a band-pass sweeping up then down */
function whoosh(S, dur, fLo, fHi, peakAt = 0.5, q = 1.2) {
  const o = S.noise(dur);
  const tp = dur * peakAt;
  S.svf(o, (t) => fLo * Math.pow(fHi / fLo, t < tp ? t / tp : Math.max(0, (dur - t) / (dur - tp))), q, 'bp');
  return S.shape(o, [[0, 0], [dur * peakAt, 1], [dur, 0]]);
}
/** electric crackle: sparse impulses through a resonance, plus mains buzz */
function zap(S, dur, rate, f = 2400, buzz = 0.2) {
  const o = S.dust(dur, rate, 1);
  S.bp(o, f, 0.8);
  S.gain(o, 3);
  if (buzz > 0) {
    const b = S.sweep(dur, 98, 98, dur, 'saw');
    S.lp(b, 1800);
    S.mix(o, S.gain(b, buzz), 0, 1);
  }
  return o;
}
const stereo = (S, make) => [make(), make()];

// ------------------------------------------------------------------------------------------------ the sounds
// [name, variations, make(S, i, rng)]

const WEAPONS = [
  // the carbine: a supersonic crack, the body of the blast, the action, a short air tail (the street adds the echo)
  ['gun', 4, (S, i) => {
    const o = S.zeros(0.55);
    const crack = burst(S, 0.03, 0.0002, 0.0035, 1800, null);
    S.mix(o, S.sat(S.gain(crack, 2.4), 2.5), 0, 0.9);
    const body = thud(S, 0.25, 210 + 25 * i, 48, 0.045, 0);
    S.mix(o, S.sat(S.gain(body, 1.8), 2), 0.001, 0.95);
    const blast = burst(S, 0.4, 0.0008, 0.05, 120, 5200);
    S.mix(o, blast, 0.001, 0.7);
    const snap = S.bp(burst(S, 0.12, 0.0004, 0.016, null, null), 2600, 0.8);
    S.mix(o, S.sat(S.gain(snap, 3), 2), 0.0005, 0.8);
    const mech = metal(S, 0.12, 1900 + 140 * i, 0.012, 0.6);
    S.mix(o, mech, 0.03, 0.18);
    S.dc(o);
    return S.fade(S.norm(o, 0.95), 0.08);
  }],
  // a spent case bouncing on the asphalt
  ['casing', 4, (S, i, rng) => {
    const o = S.zeros(0.5);
    let at = 0.02, g = 0.5;
    for (let k = 0; k < 3 + i % 2; k++) {
      S.mix(o, metal(S, 0.12, 4100 + rng() * 900, 0.018, 1, [1, 1.71, 2.73, 3.96]), at, g);
      at += 0.07 + 0.08 * rng() * (1 - k * 0.2); g *= 0.55;
    }
    return S.fade(S.norm(o, 0.6), 0.05);
  }],
  // a bullet passing close: band-passed noise with a fast Doppler drop
  ['whiz', 3, (S, i) => {
    const o = S.noise(0.4);
    S.svf(o, (t) => 3600 * Math.pow(0.35, Math.min(1, t / 0.18)), 6, 'bp');
    const w = S.sweep(0.4, 2400 + 300 * i, 900, 0.2);
    S.mix(o, S.gain(w, 0.25), 0, 1);
    return S.fade(S.norm(S.shape(o, [[0, 0], [0.12, 1], [0.4, 0]]), 0.7), 0.05);
  }],
  // a ricochet
  ['ric', 3, (S, i) => {
    const o = S.zeros(0.6);
    S.mix(o, S.env(S.sweep(0.6, 3200 + 600 * i, 900, 0.45), 0.002, 0.16), 0, 0.5);
    S.mix(o, burst(S, 0.08, 0.0003, 0.01, 2500, null), 0, 0.6);
    return S.fade(S.norm(o, 0.7), 0.1);
  }],
  // the harpoon: a pneumatic thump and the cable hissing out
  ['harpoon', 2, (S, i) => {
    const o = S.zeros(0.9);
    S.mix(o, thud(S, 0.3, 140, 60, 0.05, 0.6, 1500), 0, 1);
    S.mix(o, burst(S, 0.25, 0.001, 0.05, 600, 4000), 0, 0.5);
    const cable = S.noise(0.8);
    S.svf(cable, (t) => 3000 - 2000 * t, 3, 'bp');
    S.mix(o, S.shape(cable, [[0, 0], [0.05, 0.6], [0.8, 0]]), 0.04, 0.5);
    S.mix(o, metal(S, 0.3, 820 + 60 * i, 0.06, 0.5), 0.0, 0.15);
    return S.fade(S.norm(o, 0.9), 0.1);
  }],
  // a heavy metal point biting into something
  ['clank', 3, (S, i) => {
    const o = S.zeros(0.7);
    S.mix(o, metal(S, 0.7, 420 + 90 * i, 0.14, 0.8), 0, 0.6);
    S.mix(o, thud(S, 0.2, 160, 70, 0.04, 0.8, 2000), 0, 0.8);
    return S.fade(S.norm(o, 0.9), 0.1);
  }],
  // the magnet's field: a throbbing low hum (loop) and its throw
  ['magnet', 1, (S) => {
    const d = 2, o = S.zeros(d), f = 55;   // whole cycles of 55 Hz and of the 4 Hz throb in 2 s: seamless loop
    for (const [h, a] of [[1, 0.6], [2, 0.35], [3, 0.2], [5, 0.12], [7, 0.06]]) S.mix(o, S.sweep(d, f * h, f * h, d), 0, a);
    const throb = S.sweep(d, 4, 4, d);
    for (let k = 0; k < o.length; k++) o[k] *= 0.75 + 0.25 * throb[k];
    const fizz = S.noise(d);
    S.bp(fizz, 2400, 2);
    S.mix(o, S.gain(fizz, 0.06), 0, 1);
    return S.norm(o, 0.7);
  }],
  ['throw', 2, (S, i) => {
    const o = whoosh(S, 0.6, 200, 2600 + 400 * i, 0.3, 1.4);
    S.mix(o, S.env(S.sweep(0.6, 110, 50, 0.4), 0.005, 0.12), 0, 0.5);
    return S.fade(S.norm(o, 0.8), 0.05);
  }],
  // the hammer: the charge (a rising whine) and the blow
  ['charge', 1, (S) => {
    const o = S.sweep(1.6, 120, 900, 1.5, 'saw');
    S.lp(o, 2400);
    S.mix(o, S.gain(S.sweep(1.6, 240, 1800, 1.5), 0.4), 0, 1);
    return S.fade(S.norm(S.shape(o, [[0, 0], [0.2, 0.5], [1.5, 1], [1.6, 0.9]]), 0.5), 0.05);
  }],
  ['slam', 2, (S, i) => {
    const o = S.zeros(1.6);
    S.mix(o, S.sat(S.gain(thud(S, 1.2, 90, 32, 0.22, 1, 1200), 2), 2.5), 0, 1);
    S.mix(o, burst(S, 1.2, 0.001, 0.18, 60, 2000), 0, 0.8);
    S.mix(o, rattle(S, 1.6, 60, 1.2, 600, 3500, 0.35), 0.05, 1);
    S.mix(o, metal(S, 1, 180 + 30 * i, 0.3, 0.4), 0, 0.2);
    return S.fade(S.norm(o, 0.95), 0.2);
  }],
  // the wave: a deep sweep that pushes the air
  ['wave', 1, (S) => {
    const o = S.zeros(1.6);
    S.mix(o, S.env(S.sweep(1.6, 70, 28, 1.2), 0.02, 0.4), 0, 1);
    const air = S.noise(1.6);
    S.svf(air, (t) => 4000 * Math.exp(-t * 2.5) + 150, 1.5, 'lp');
    S.mix(o, S.shape(air, [[0, 0], [0.04, 1], [1.6, 0]]), 0, 0.8);
    S.mix(o, S.env(S.sweep(1.6, 900, 120, 0.6), 0.003, 0.15), 0, 0.15);
    return S.fade(S.norm(o, 0.95), 0.2);
  }],
  // the saw disc spinning (loop) and biting
  ['saw', 1, (S) => {
    const d = 1, o = S.zeros(d);
    for (const [h, a] of [[1, 0.5], [2, 0.3], [3, 0.25], [4, 0.15], [6, 0.1], [9, 0.07]]) S.mix(o, S.sweep(d, 180 * h, 180 * h, d), 0, a);
    const n = S.noise(d);
    S.bp(n, 3500, 1.5);
    S.mix(o, S.gain(n, 0.18), 0, 1);
    const am = S.sweep(d, 30, 30, d);
    for (let k = 0; k < o.length; k++) o[k] *= 0.8 + 0.2 * am[k];
    return S.norm(o, 0.6);
  }],
  ['grind', 2, (S, i) => {
    const o = S.zeros(0.9);
    const n = S.noise(0.9);
    S.bp(n, 2600 + 500 * i, 1.2);
    S.mix(o, S.shape(n, [[0, 0], [0.02, 1], [0.6, 0.6], [0.9, 0]]), 0, 0.9);
    S.mix(o, S.env(S.sweep(0.9, 1400, 700, 0.8, 'saw'), 0.01, 0.3), 0, 0.25);
    S.mix(o, rattle(S, 0.9, 30, 0.7, 2500, 7000, 0.3, 1), 0, 1);
    return S.fade(S.norm(o, 0.85), 0.1);
  }],
  // a grenade: the throw, the bounces
  ['bounce', 3, (S, i, rng) => {
    const o = S.zeros(0.35);
    S.mix(o, metal(S, 0.3, 1300 + rng() * 500, 0.035, 0.7, [1, 2.1, 3.3, 4.9]), 0, 0.6);
    S.mix(o, thud(S, 0.15, 220, 110, 0.02, 0.4, 2500), 0, 0.6);
    return S.fade(S.norm(o, 0.75), 0.05);
  }],
];

const POWERS = [
  ['stomp', 1, (S) => {
    const o = S.zeros(2.5);
    S.mix(o, S.sat(S.gain(thud(S, 2, 70, 22, 0.35, 1, 900), 2.2), 2.2), 0, 1);
    const ring = S.brown(2.5);
    S.lp(ring, 220);
    S.mix(o, S.shape(ring, [[0, 0], [0.05, 1], [2.5, 0]]), 0, 0.9);
    S.mix(o, rattle(S, 2.5, 120, 2, 300, 4000, 0.3, 1.4), 0.08, 1);
    return S.fade(S.norm(o, 0.95), 0.3);
  }],
  // a rock coming down from the sky: a descending roaring whistle (the impact is the explosion)
  ['fall', 1, (S) => {
    const d = 2.2, o = S.noise(d);
    S.svf(o, (t) => 3800 * Math.pow(0.15, t / d) + 200, 3, 'bp');
    S.mix(o, S.gain(S.sweep(d, 1700, 260, d), 0.2), 0, 1);
    const rum = S.brown(d);
    S.lp(rum, 160);
    S.mix(o, rum, 0, 0.6);
    return S.fade(S.norm(S.shape(o, [[0, 0], [d * 0.85, 1], [d, 0.9]]), 0.8), 0.02);
  }],
  // the cutting beam (loop): a buzzing, sizzling saw-tooth through a moving resonance
  ['beam', 1, (S) => {
    const d = 1.5, o = S.sweep(d, 110, 110, d, 'saw');
    S.mix(o, S.sweep(d, 165.5, 165.5, d, 'saw'), 0, 0.6);
    S.svf(o, (t) => 1600 + 900 * Math.sin(t * 2 * Math.PI * 4), 4, 'bp');
    S.mix(o, S.gain(zap(S, d, 260, 4200, 0), 0.25), 0, 1);
    const hiss = S.noise(d);
    S.hp(hiss, 5000);
    S.mix(o, S.gain(hiss, 0.12), 0, 1);
    return S.norm(o, 0.7);
  }],
  // electric arcs (the storm, sparks)
  ['zap', 4, (S, i) => {
    const d = 0.35 + 0.1 * i, o = zap(S, d, 1800, 2200 + 600 * i, 0.3);
    S.mix(o, S.gain(burst(S, d, 0.0005, 0.03, 3000, null), 0.8), 0, 1);
    return S.fade(S.norm(S.shape(o, [[0, 0], [0.003, 1], [d, 0]]), 0.8), 0.03);
  }],
  // a close lightning strike: the tearing crack and the boom
  ['strike', 2, (S, i) => {
    const o = S.zeros(2.5);
    const crack = S.noise(0.5);
    S.hp(crack, 900);
    S.mix(o, S.sat(S.gain(S.shape(crack, [[0, 0], [0.004, 1], [0.05, 0.6], [0.5, 0]]), 3), 3), 0, 0.7);
    S.mix(o, S.gain(zap(S, 0.4, 3000, 3000, 0.4), 0.6), 0, 1);
    const boom = S.brown(2.5);
    S.lp(boom, 180 + 40 * i);
    S.mix(o, S.shape(boom, [[0, 0], [0.05, 1], [0.6, 0.6], [2.5, 0]]), 0.02, 1.1);
    return S.fade(S.norm(o, 0.95), 0.3);
  }],
  // the implosion: the world sucked in (a reversed swell) - the burst after is an explosion
  ['suck', 1, (S) => {
    const d = 1.4, o = S.noise(d);
    S.svf(o, (t) => 200 * Math.pow(30, t / d), 2, 'bp');
    S.mix(o, S.sweep(d, 40, 160, d), 0, 0.5);
    return S.fade(S.norm(S.shape(o, [[0, 0], [d * 0.92, 1], [d, 0]]), 0.85), 0.01);
  }],
  ['dash', 2, (S, i) => {
    const o = whoosh(S, 0.7, 150, 3200 + 500 * i, 0.25, 1.6);
    S.mix(o, S.env(S.sweep(0.7, 90, 40, 0.5), 0.004, 0.12), 0, 0.5);
    return S.fade(S.norm(o, 0.85), 0.05);
  }],
  // telekinesis (loop): an uneasy, wavering psychic hum
  ['tele', 1, (S) => {
    const d = 2, o = S.zeros(d);
    for (const [f, a] of [[110, 0.4], [164.81, 0.3], [233.08, 0.2], [440.5, 0.08]]) S.mix(o, S.fmod(d, (t) => f * (1 + 0.01 * Math.sin(2 * Math.PI * 3 * t))), 0, a);
    const n = S.noise(d);
    S.svf(n, (t) => 1200 + 500 * Math.sin(2 * Math.PI * 1.5 * t), 6, 'bp');
    S.mix(o, S.gain(n, 0.2), 0, 1);
    return S.norm(o, 0.6);
  }],
  // wind of the tornado / hurricane (4 s, stereo)
  ['gale', 1, (S, i) => {
    const d = 4, mk = () => {
      const o = S.noise(d);
      S.svf(o, (t) => 500 + 400 * Math.sin(t * (2.1 + i)) + 300 * Math.sin(t * 5.3 + i), 1.4, 'bp');
      const rum = S.brown(d);
      S.lp(rum, 140);
      S.mix(o, rum, 0, 0.7);
      const whistle = S.fmod(d, (t) => 700 + 250 * Math.sin(t * 1.7 + i * 2));
      S.mix(o, S.gain(whistle, 0.05), 0, 1);
      return S.fade(S.norm(S.shape(o, [[0, 0], [0.6, 1], [3.2, 1], [4, 0]]), 0.8), 0.05);
    };
    return [mk(), mk()];
  }],
  // frost spreading: crackles and a glassy shimmer
  ['freeze', 1, (S) => {
    const o = S.zeros(1.8);
    S.mix(o, rattle(S, 1.8, 140, 1.4, 3000, 9000, 0.35, 0.8), 0, 1);
    S.mix(o, tinkles(S, 1.8, 30, 1.2, 3000, 8000, 0.3), 0.1, 1);
    const sh = S.noise(1.8);
    S.svf(sh, (t) => 6000 + 2000 * t, 8, 'bp');
    S.mix(o, S.shape(sh, [[0, 0], [0.3, 0.3], [1.8, 0]]), 0, 0.4);
    return S.fade(S.norm(o, 0.8), 0.2);
  }],
  // the electromagnetic pulse: a thump, everything powering down (falling whine) and fizz
  ['emp', 1, (S) => {
    const o = S.zeros(2.4);
    S.mix(o, thud(S, 0.6, 80, 30, 0.12, 0.6, 800), 0, 0.9);
    S.mix(o, S.env(S.sweep(2.4, 2200, 60, 1.6, 'saw'), 0.01, 0.6), 0, 0.25);
    S.mix(o, S.gain(zap(S, 1.8, 700, 2600, 0.35), 0.4), 0.05, 1);
    S.lp(o, 7000);
    return S.fade(S.norm(o, 0.9), 0.3);
  }],
  // hail on everything (3 s): a dense rattle of ice balls
  ['hail', 1, (S) => {
    const d = 3, o = rattle(S, d, 900, d, 1200, 6000, 0.35, 1);
    const n = S.noise(d);
    S.bp(n, 2500, 0.6);
    S.mix(o, S.gain(n, 0.12), 0, 1);
    return S.fade(S.norm(S.shape(o, [[0, 0], [0.3, 1], [2.5, 1], [3, 0]]), 0.8), 0.1);
  }],
];

// explosions: stereo pairs [L, R]
const BLASTS = [
  // close: a hard, distorted crack, a chest-hitting low body and the air rushing, then the tail
  ['boom', 2, (S, i) => {
    const d = 3.2;
    const crack = S.sat(S.gain(burst(S, 0.2, 0.0002, 0.012, 400, null), 3), 3);
    const body = S.sat(S.gain(thud(S, 1.6, 95 + 15 * i, 26, 0.32, 0, 0), 2.2), 2);
    return stereo(S, () => {
      const o = S.zeros(d);
      S.mix(o, crack, 0, 0.8);
      S.mix(o, body, 0, 1);
      const rush = S.noise(d);
      S.svf(rush, (t) => 5000 * Math.exp(-t * 3) + 120, 0.8, 'lp');
      S.mix(o, S.shape(rush, [[0, 0], [0.006, 1], [0.4, 0.5], [d, 0]]), 0, 0.9);
      const rum = S.brown(d);
      S.lp(rum, 110);
      S.mix(o, S.shape(rum, [[0, 0], [0.08, 1], [d, 0]]), 0.01, 0.9);
      S.dc(o);
      return S.fade(S.norm(o, 0.97), 0.4);
    });
  }],
  // far: the high end gone, a soft onset, a long rolling rumble (the canyon's echo comes from the engine)
  ['boomFar', 2, (S, i) => stereo(S, () => {
    const d = 4, o = S.zeros(d);
    const b = S.brown(d);
    S.lp(b, 260 + 60 * i);
    S.mix(o, S.shape(b, [[0, 0], [0.03, 1], [0.5, 0.5], [d, 0]]), 0, 1);
    S.mix(o, thud(S, 1.5, 60, 24, 0.35, 0, 0), 0, 0.9);
    const roll = S.noise(d);
    S.lp(roll, 700);
    S.mix(o, S.shape(roll, [[0, 0], [0.2, 0.25], [1.5, 0.15], [d, 0]]), 0.1, 1);
    S.dc(o);
    return S.fade(S.norm(o, 0.9), 0.5);
  })],
  // what comes down after a blast: chunks, gravel, a pane or two
  ['debris', 4, (S, i) => {
    const d = 2.6, o = S.zeros(d);
    S.mix(o, rattle(S, d, 70 + 20 * i, 2.2, 250, 2200, 0.6, 1.3), 0, 1);
    S.scatter(o, 6 + i, 1.8, () => S.gain(thud(S, 0.2, 180 + S.rng() * 120, 60, 0.03, 0.4, 1200), 0.6 * S.rng() + 0.2), 0.05, 1.2);
    if (i % 2) S.mix(o, tinkles(S, d, 18, 1.6, 2500, 7000, 0.25), 0.15, 1);
    return S.fade(S.norm(o, 0.8), 0.2);
  }],
  // fire (loop, 3 s): crackles, pops and the roar
  ['fire', 1, (S) => {
    const d = 3, o = S.zeros(d);
    const roar = S.brown(d);
    S.lp(roar, 400);
    S.mix(o, roar, 0, 0.5);
    const hiss = S.noise(d);
    S.bp(hiss, 1500, 0.5);
    S.mix(o, S.gain(hiss, 0.05), 0, 1);
    S.mix(o, rattle(S, d, 120, d, 1500, 6000, 0.35, 1), 0, 1);
    S.scatter(o, 10, d, () => S.gain(burst(S, 0.05, 0.0003, 0.006, 600, 4000), 0.6 + S.rng()), 0, 1);
    return S.norm(o, 0.7);
  }],
  // the gas of a burst neon tube, a bottle: a hiss that dies
  ['hiss', 2, (S, i) => {
    const d = 1.5, o = S.noise(d);
    S.hp(o, 2500 + 800 * i);
    S.bp(o, 6000, 0.6);
    return S.fade(S.norm(S.shape(o, [[0, 0], [0.01, 1], [0.4, 0.5], [d, 0]]), 0.6), 0.1);
  }],
];

// what each material sounds like when hit (impact) and when it breaks (break): see fx.js MATERIAL_SOUND
const MATERIALS = [
  ['hitConcrete', 4, (S, i) => {
    const o = S.zeros(0.6);
    S.mix(o, thud(S, 0.25, 180 + 20 * i, 80, 0.025, 0.9, 1800), 0, 0.9);
    S.mix(o, burst(S, 0.15, 0.0003, 0.02, 600, 6000), 0, 0.6);
    S.mix(o, rattle(S, 0.6, 14, 0.4, 900, 4000, 0.35), 0.02, 1);
    return S.fade(S.norm(o, 0.9), 0.08);
  }],
  ['hitBrick', 3, (S, i) => {
    const o = S.zeros(0.6);
    S.mix(o, thud(S, 0.2, 240 + 30 * i, 120, 0.02, 0.8, 2500), 0, 0.9);
    S.mix(o, wood(S, 0.2, 520 + 50 * i, 0.02), 0, 0.3);
    S.mix(o, rattle(S, 0.6, 12, 0.4, 1200, 4500, 0.35), 0.02, 1);
    return S.fade(S.norm(o, 0.9), 0.08);
  }],
  ['hitWood', 3, (S, i) => {
    const o = S.zeros(0.5);
    S.mix(o, wood(S, 0.4, 190 + 40 * i, 0.05), 0, 0.9);
    S.mix(o, burst(S, 0.08, 0.0003, 0.008, 1500, 7000), 0, 0.5);
    return S.fade(S.norm(o, 0.9), 0.06);
  }],
  ['hitMetal', 4, (S, i) => {
    const o = S.zeros(1.0);
    S.mix(o, metal(S, 1, 380 + 170 * i, 0.18, 1), 0, 0.7);
    S.mix(o, burst(S, 0.05, 0.0002, 0.004, 2500, null), 0, 0.6);
    return S.fade(S.norm(o, 0.85), 0.15);
  }],
  ['hitSheet', 3, (S, i) => {
    // thin sheet: a tinny, buzzy bang
    const o = S.zeros(0.7);
    S.mix(o, metal(S, 0.7, 210 + 60 * i, 0.08, 1.2, [1, 1.47, 2.09, 2.56, 3.39, 4.17, 5.3]), 0, 0.8);
    S.mix(o, burst(S, 0.3, 0.0003, 0.04, 800, 6000), 0, 0.4);
    return S.fade(S.norm(o, 0.85), 0.1);
  }],
  ['hitGlass', 3, (S, i) => {
    const o = S.zeros(0.6);
    S.mix(o, S.modes(0.4, [[2400 + 300 * i, 0.6, 0.04], [5200, 0.3, 0.02], [7700, 0.2, 0.015]], 0.05), 0, 0.7);
    S.mix(o, burst(S, 0.03, 0.0002, 0.003, 3000, null), 0, 0.7);
    return S.fade(S.norm(o, 0.75), 0.08);
  }],
  ['hitSoft', 3, (S, i) => {
    // cloth, plastic, plants: dull
    const o = thud(S, 0.25, 150 + 30 * i, 70, 0.03, 0.2, 1200);
    S.mix(o, burst(S, 0.12, 0.001, 0.02, 300, 2500), 0, 0.5);
    return S.fade(S.norm(o, 0.75), 0.05);
  }],
  ['hitGround', 3, (S, i) => {
    // a bullet into wet asphalt: a slap and a little splash
    const o = S.zeros(0.5);
    S.mix(o, thud(S, 0.15, 260 + 40 * i, 100, 0.012, 0.9, 2000), 0, 0.8);
    const sp = S.noise(0.4);
    S.bp(sp, 3500, 0.8);
    S.mix(o, S.env(sp, 0.002, 0.05), 0.004, 0.5);
    S.mix(o, rattle(S, 0.5, 8, 0.3, 1500, 5000, 0.3), 0.02, 1);
    return S.fade(S.norm(o, 0.8), 0.06);
  }],
  // ---- breaking
  ['crumble', 4, (S, i) => {
    const d = 1.6, o = S.zeros(d);
    S.mix(o, thud(S, 0.5, 120 + 20 * i, 45, 0.09, 0.7, 1200), 0, 0.8);
    S.mix(o, rattle(S, d, 70 + 15 * i, 1.3, 300, 2500, 0.55, 1.5), 0, 1);
    const dust = S.noise(d);
    S.lp(dust, 1500);
    S.mix(o, S.shape(dust, [[0, 0], [0.02, 0.4], [d, 0]]), 0, 0.35);
    return S.fade(S.norm(o, 0.9), 0.15);
  }],
  ['splinter', 3, (S, i) => {
    const o = S.zeros(1);
    const crack = S.noise(0.3);
    S.svf(crack, (t) => 1400 + 3000 * t, 3, 'bp');
    S.mix(o, S.shape(crack, [[0, 0], [0.002, 1], [0.06, 0.7], [0.3, 0]]), 0, 0.8);
    S.scatter(o, 8 + i * 2, 0.8, () => S.gain(wood(S, 0.2, 250 + S.rng() * 500, 0.03), 0.4 + 0.4 * S.rng()), 0.02, 1.3);
    S.mix(o, wood(S, 0.5, 150 + 20 * i, 0.08), 0, 0.6);
    return S.fade(S.norm(o, 0.9), 0.1);
  }],
  ['shatter', 4, (S, i) => {
    const d = 1.8, o = S.zeros(d);
    S.mix(o, S.sat(S.gain(burst(S, 0.08, 0.0002, 0.012, 1800, null), 2), 2), 0, 0.8);
    S.mix(o, S.modes(0.6, [[1800 + 200 * i, 0.5, 0.05], [3300, 0.4, 0.04], [5100, 0.3, 0.03], [7300, 0.25, 0.02]], 0.05), 0, 0.5);
    S.mix(o, tinkles(S, d, 60 + 15 * i, 1.4, 2200, 9500, 0.4), 0.01, 1);
    return S.fade(S.norm(o, 0.85), 0.2);
  }],
  ['clatter', 3, (S, i) => {
    // metal pieces falling and bouncing
    const d = 1.6, o = S.zeros(d);
    S.mix(o, metal(S, 0.9, 300 + 80 * i, 0.15, 0.9), 0, 0.6);
    S.scatter(o, 7 + 2 * i, 1.2, () => S.gain(metal(S, 0.3, 600 + S.rng() * 1600, 0.05, 0.8, [1, 2.4, 3.9, 5.6]), 0.3 + 0.4 * S.rng()), 0.05, 1.4);
    return S.fade(S.norm(o, 0.85), 0.15);
  }],
  // a neon tube bursting: a sharp pop, the glass, the gas and the dying buzz
  ['pop', 3, (S, i) => {
    const d = 1.6, o = S.zeros(d);
    S.mix(o, S.sat(S.gain(thud(S, 0.12, 900, 200, 0.012, 1, 3000), 2), 2), 0, 0.8);
    S.mix(o, tinkles(S, d, 25, 0.8, 3000, 9000, 0.35), 0.01, 1);
    const gas = S.noise(d);
    S.hp(gas, 3500);
    S.mix(o, S.shape(gas, [[0, 0], [0.01, 0.6], [0.5, 0.25], [d, 0]]), 0, 0.5);
    S.mix(o, S.gain(zap(S, 0.5, 900, 2600, 0.5), 0.4), 0.02, 1);
    return S.fade(S.norm(o, 0.85), 0.15);
  }],
  ['rip', 3, (S, i) => {
    // cloth / an awning tearing: a buzzing noise with a stuttering grain
    const d = 0.7 + 0.15 * i, o = S.noise(d);
    S.bp(o, 1800 + 300 * i, 0.7);
    const stut = S.dust(d, 300, 1);
    S.lp(stut, 50);
    for (let k = 0; k < o.length; k++) o[k] *= 0.4 + 6 * Math.abs(stut[k]);
    return S.fade(S.norm(S.shape(o, [[0, 0], [0.02, 1], [d * 0.8, 0.8], [d, 0]]), 0.7), 0.05);
  }],
  ['snap', 3, (S, i) => {
    // a cable parting: a whip crack, a twang, sparks
    const o = S.zeros(1);
    S.mix(o, burst(S, 0.03, 0.0002, 0.004, 2000, null), 0, 0.8);
    S.mix(o, S.env(S.sweep(1, 220 + 60 * i, 130, 0.5, 'saw'), 0.001, 0.12), 0, 0.3);
    S.mix(o, S.gain(zap(S, 0.6, 1400, 3200, 0.3), 0.5), 0.01, 1);
    return S.fade(S.norm(o, 0.8), 0.1);
  }],
  ['sparks', 3, (S, i) => {
    const d = 0.8, o = zap(S, d, 1200 + 400 * i, 3500, 0.15);
    return S.fade(S.norm(S.shape(o, [[0, 0], [0.005, 1], [d, 0]]), 0.6), 0.05);
  }],
  ['ice', 3, (S, i) => {
    const o = S.zeros(1);
    S.mix(o, burst(S, 0.05, 0.0002, 0.006, 2500, null), 0, 0.6);
    S.mix(o, tinkles(S, 1, 40, 0.8, 3500, 10000, 0.4), 0, 1);
    return S.fade(S.norm(o, 0.75), 0.1);
  }],
  ['crunch', 3, (S, i) => {
    // a body (a car) being crushed: metal bending and glass
    const d = 1.4, o = S.zeros(d);
    const bend = S.noise(d);
    S.svf(bend, (t) => 300 + 200 * Math.sin(t * 9 + i), 5, 'bp');
    S.mix(o, S.shape(bend, [[0, 0], [0.02, 1], [d, 0]]), 0, 0.6);
    S.mix(o, metal(S, d, 140 + 30 * i, 0.3, 0.8), 0, 0.5);
    S.mix(o, tinkles(S, d, 20, 1, 2500, 8000, 0.3), 0.1, 1);
    return S.fade(S.norm(o, 0.9), 0.15);
  }],
];

// the player's body: footsteps by surface, the moves of the movement set (player.js), the coat (plastic over cloth)
function step(S, i, o) {
  const d = 0.35, x = S.zeros(d);
  // heel then toe
  const heel = thud(S, 0.12, o.f + 10 * (i % 3), o.f * 0.6, o.tau, o.click, o.clickF);
  S.mix(x, heel, 0, 0.9);
  S.mix(x, S.gain(heel, 0.5), 0.03 + 0.01 * (i % 2), o.toe || 0.4);
  if (o.grit) S.mix(x, rattle(S, d, 5, 0.12, 1500, 5000, o.grit), 0.005, 1);
  if (o.splash) {
    const sp = S.noise(d);
    S.bp(sp, 2000 + 500 * (i % 3), 0.7);
    S.mix(x, S.env(sp, 0.004, o.splash), 0.005, o.splashG || 0.6);
  }
  if (o.ring) S.mix(x, metal(S, d, o.ring + 40 * i, 0.06, 0.8, [1, 2.1, 3.7, 5.2]), 0, o.ringG || 0.3);
  if (o.wood) S.mix(x, wood(S, d, o.wood + 15 * i, 0.05), 0, 0.5);
  // the coat
  const coat = S.noise(d);
  S.bp(coat, 3200, 0.8);
  S.mix(x, S.env(coat, 0.02, 0.04), 0.01, 0.06);
  return S.fade(S.norm(x, 0.8), 0.05);
}
const BODY = [
  ['stepWet', 5, (S, i) => step(S, i, { f: 130, tau: 0.012, click: 0.25, clickF: 2500, splash: 0.025, splashG: 0.35, grit: 0.12 })],
  ['stepPuddle', 4, (S, i) => step(S, i, { f: 110, tau: 0.01, click: 0.1, clickF: 2000, splash: 0.07, splashG: 1.2, toe: 0.2 })],
  ['stepMetal', 5, (S, i) => step(S, i, { f: 160, tau: 0.015, click: 0.5, clickF: 3000, ring: 520, ringG: 0.45 })],
  ['stepTile', 5, (S, i) => step(S, i, { f: 170, tau: 0.008, click: 0.7, clickF: 3800, toe: 0.5 })],
  ['stepWood', 5, (S, i) => step(S, i, { f: 120, tau: 0.02, click: 0.3, clickF: 2200, wood: 210 })],
  ['stepIn', 5, (S, i) => step(S, i, { f: 140, tau: 0.012, click: 0.35, clickF: 2600, grit: 0.08 })],
  ['jump', 3, (S, i) => {
    const o = whoosh(S, 0.35, 300, 2400 + 300 * i, 0.3, 1);
    const coat = S.noise(0.35);
    S.bp(coat, 2800, 0.6);
    S.mix(o, S.shape(coat, [[0, 0], [0.03, 0.5], [0.3, 0]]), 0, 0.6);
    S.mix(o, thud(S, 0.1, 120, 70, 0.015, 0.2, 2000), 0, 0.5);
    return S.fade(S.norm(o, 0.6), 0.05);
  }],
  ['land', 3, (S, i) => {
    const o = S.zeros(0.6);
    S.mix(o, thud(S, 0.3, 110 + 10 * i, 45, 0.05, 0.4, 1800), 0, 1);
    S.mix(o, rattle(S, 0.5, 10, 0.3, 1500, 5000, 0.3), 0.01, 1);
    const coat = S.noise(0.5);
    S.bp(coat, 3000, 0.7);
    S.mix(o, S.env(coat, 0.01, 0.07), 0.01, 0.25);
    S.mix(o, metal(S, 0.3, 1400 + 200 * i, 0.03, 0.6), 0.02, 0.08);   // the gear on the back
    return S.fade(S.norm(o, 0.85), 0.06);
  }],
  ['roll', 2, (S, i) => {
    const d = 0.7, o = S.noise(d);
    S.bp(o, 900 + 200 * i, 0.6);
    S.shape(o, [[0, 0], [0.05, 1], [0.35, 0.7], [d, 0]]);
    S.mix(o, thud(S, 0.2, 100, 50, 0.04, 0.2, 1500), 0, 0.6);
    return S.fade(S.norm(o, 0.7), 0.05);
  }],
  ['slide', 2, (S, i) => {
    // the coat and the boots scraping along wet ground
    const d = 0.9, o = S.noise(d);
    S.svf(o, (t) => 2200 - 1200 * t, 0.9, 'bp');
    const grit = rattle(S, d, 40, d, 1500, 6000, 0.25, 1);
    S.mix(o, grit, 0, 1);
    const water = S.noise(d);
    S.hp(water, 3000);
    S.mix(o, S.gain(water, 0.15), 0, 1);
    return S.fade(S.norm(S.shape(o, [[0, 0], [0.04, 1], [0.6, 0.8], [d, 0]]), 0.7), 0.05);
  }],
  ['skid', 3, (S, i) => {
    // boots braking: a rubbery squeak on the wet and a scrape
    const d = 0.35, o = S.zeros(d);
    const sq = S.fmod(d, (t) => (1300 + 180 * i) * (1 + 0.06 * Math.sin(2 * Math.PI * 38 * t)));
    S.mix(o, S.shape(sq, [[0, 0], [0.02, 0.5], [0.2, 0.3], [d, 0]]), 0, 0.5);
    const sc = S.noise(d);
    S.bp(sc, 2500, 0.8);
    S.mix(o, S.shape(sc, [[0, 0], [0.01, 1], [d, 0]]), 0, 0.5);
    return S.fade(S.norm(o, 0.6), 0.04);
  }],
  ['wallkick', 2, (S, i) => {
    const o = S.zeros(0.5);
    S.mix(o, thud(S, 0.2, 170, 90, 0.025, 0.7, 2500), 0, 1);
    S.mix(o, whoosh(S, 0.4, 400, 2800, 0.35), 0.03, 0.5);
    return S.fade(S.norm(o, 0.75), 0.05);
  }],
  ['grab', 3, (S, i) => {
    // a gloved hand catching an edge (concrete / metal)
    const o = S.zeros(0.4);
    S.mix(o, thud(S, 0.15, 260, 150, 0.015, 0.6, 3000), 0, 0.8);
    S.mix(o, metal(S, 0.3, 900 + 300 * i, 0.04, 0.6), 0, 0.15 + 0.1 * i);
    const coat = S.noise(0.3);
    S.bp(coat, 3200, 0.8);
    S.mix(o, S.env(coat, 0.01, 0.05), 0.01, 0.2);
    return S.fade(S.norm(o, 0.7), 0.04);
  }],
  ['climb', 4, (S, i) => {
    // a rung of a ladder / a pipe: a hollow metal tap
    const o = S.zeros(0.35);
    S.mix(o, metal(S, 0.35, 620 + 110 * i, 0.05, 0.7, [1, 2.7, 4.1, 6.2]), 0, 0.5);
    S.mix(o, thud(S, 0.1, 200, 120, 0.01, 0.4, 2500), 0, 0.6);
    return S.fade(S.norm(o, 0.6), 0.04);
  }],
  ['mantle', 2, (S, i) => {
    const d = 0.6, o = S.noise(d);
    S.bp(o, 1600 + 300 * i, 0.7);
    S.shape(o, [[0, 0], [0.05, 0.8], [0.4, 0.5], [d, 0]]);
    S.mix(o, thud(S, 0.2, 140, 70, 0.03, 0.3, 2000), 0.25, 0.7);
    return S.fade(S.norm(o, 0.6), 0.05);
  }],
  ['flip', 2, (S, i) => S.fade(S.norm(whoosh(S, 0.5, 250, 3500 + 500 * i, 0.5, 1.3), 0.6), 0.05)],
];

// the interface: soft synthetic clicks and tape-like whooshes, in the key of the score (D minor)
const UI = [
  ['uiTick', 3, (S, i) => {
    const f = [1174.66, 1396.91, 1567.98][i];
    const o = S.env(S.sweep(0.12, f, f, 0.12, 'tri'), 0.001, 0.018);
    S.mix(o, burst(S, 0.02, 0.0002, 0.002, 4000, null), 0, 0.3);
    return S.fade(S.norm(o, 0.45), 0.02);
  }],
  ['uiOpen', 1, (S) => {
    // the world slowing: a falling tape whoosh with a low note
    const d = 0.8, o = S.noise(d);
    S.svf(o, (t) => 3000 * Math.pow(0.1, t / d) + 150, 2, 'bp');
    S.shape(o, [[0, 0], [0.05, 1], [d, 0]]);
    S.mix(o, S.env(S.sweep(d, 293.66, 146.83, 0.6, 'tri'), 0.01, 0.25), 0, 0.5);
    return S.fade(S.norm(o, 0.6), 0.05);
  }],
  ['uiClose', 1, (S) => {
    const d = 0.5, o = S.noise(d);
    S.svf(o, (t) => 300 * Math.pow(10, t / d), 2, 'bp');
    S.shape(o, [[0, 0], [d * 0.8, 1], [d, 0]]);
    S.mix(o, S.env(S.sweep(d, 146.83, 293.66, 0.35, 'tri'), 0.01, 0.15), 0.1, 0.4);
    return S.fade(S.norm(o, 0.5), 0.03);
  }],
  ['uiPick', 2, (S, i) => {
    const o = S.zeros(0.5);
    for (const [k, f] of [[0, 587.33], [1, 880], [2, 1174.66 * (i ? 1.0 : 1.122)]]) S.mix(o, S.env(S.sweep(0.4, f, f, 0.4, 'tri'), 0.002, 0.08), k * 0.045, 0.4);
    return S.fade(S.norm(o, 0.5), 0.05);
  }],
  ['uiPanel', 2, (S, i) => {
    // the options menu: a soft synth blip up (open) / down (close)
    const o = S.zeros(0.35), fs = i ? [880, 587.33] : [587.33, 880];
    fs.forEach((f, k) => S.mix(o, S.env(S.sweep(0.3, f, f, 0.3, 'sine'), 0.003, 0.06), k * 0.06, 0.5));
    return S.fade(S.norm(o, 0.45), 0.03);
  }],
];

// the drum kit of the score (score.js): dark synth-wave / industrial
const DRUMS = [
  ['kick', 2, (S, i) => {
    const o = S.sweep(0.6, i ? 140 : 110, i ? 44 : 41, 0.11);
    S.env(o, 0.0008, i ? 0.16 : 0.22);
    S.mix(o, S.hp(S.env(S.noise(0.01), 0.0002, 0.0015), 2500), 0, 0.35);
    if (i) S.sat(S.gain(o, 1.6), 2.2);
    return S.fade(S.norm(o, 0.95), 0.05);
  }],
  ['snare', 2, (S, i) => {
    const o = S.zeros(0.6);
    const body = S.sweep(0.3, 240, 180, 0.05);
    S.env(body, 0.0005, 0.04);
    S.mix(o, body, 0, 0.6);
    const n = S.noise(0.6);
    S.hp(n, 1200); S.peak(n, 4500, 1, 4);
    S.env(n, 0.0005, i ? 0.13 : 0.09);
    S.mix(o, n, 0, 0.8);
    if (i) S.sat(S.gain(o, 1.8), 2);   // industrial: crushed
    return S.fade(S.norm(o, 0.9), 0.05);
  }],
  ['clap', 1, (S) => {
    const o = S.zeros(0.5);
    for (const [k, g] of [[0, 0.7], [0.011, 0.8], [0.023, 0.9]]) S.mix(o, burst(S, 0.4, 0.0003, k === 0.023 ? 0.07 : 0.006, 900, 6000), k, g);
    S.bp(o, 1500, 0.9);
    return S.fade(S.norm(o, 0.8), 0.05);
  }],
  ['hat', 3, (S, i) => {
    const d = [0.08, 0.06, 0.45][i];
    const o = S.zeros(d);
    // six square waves of a metallic cluster, through a high band
    for (const f of [205.3, 304.4, 369.6, 522.7, 540, 800]) S.mix(o, S.sweep(d, f * 1.7, f * 1.7, d, 'square'), 0, 0.15);
    S.mix(o, S.noise(d), 0, 0.3);
    S.hp(o, 7000);
    S.env(o, 0.0004, [0.012, 0.008, 0.11][i]);
    return S.fade(S.norm(o, 0.6), 0.01);
  }],
  ['tom', 2, (S, i) => {
    const o = S.sweep(0.7, [150, 105][i], [95, 66][i], 0.2);
    S.env(o, 0.001, 0.18);
    S.mix(o, S.env(S.bp(S.noise(0.1), 900, 1), 0.0005, 0.01), 0, 0.2);
    return S.fade(S.norm(o, 0.9), 0.05);
  }],
  // industrial percussion: a struck girder, a pipe
  ['iron', 3, (S, i) => {
    const o = S.zeros(0.9);
    S.mix(o, metal(S, 0.9, [180, 260, 340][i], 0.2, 0.8), 0, 0.6);
    S.mix(o, burst(S, 0.05, 0.0002, 0.005, 1500, null), 0, 0.6);
    S.mix(o, thud(S, 0.2, 120, 60, 0.04, 0, 0), 0, 0.4);
    return S.fade(S.norm(o, 0.8), 0.1);
  }],
  // the musical hit of a big blast: a sub drop, a struck girder and a wash
  ['impact', 1, (S) => {
    const d = 3.5, o = S.zeros(d);
    S.mix(o, S.env(S.sweep(d, 73.42, 36.71, 1.2), 0.002, 0.9), 0, 1);
    S.mix(o, metal(S, d, 146.83, 0.9, 0.6), 0, 0.3);
    const wash = S.noise(d);
    S.svf(wash, (t) => 6000 * Math.exp(-t * 1.6) + 200, 0.8, 'lp');
    S.mix(o, S.shape(wash, [[0, 0], [0.005, 1], [d, 0]]), 0, 0.5);
    return S.fade(S.norm(o, 0.9), 0.4);
  }],
  // a reversed cymbal (lead-in to the combat layer)
  ['riser', 1, (S) => {
    const d = 2, o = S.noise(d);
    S.hp(o, 3000);
    S.svf(o, (t) => 2000 + 8000 * t / d, 1, 'lp');
    return S.fade(S.norm(S.shape(o, [[0, 0], [d * 0.97, 1], [d, 0]]), 0.6), 0.005);
  }],
];

const GROUPS = [WEAPONS, POWERS.slice(0, 6), POWERS.slice(6), BLASTS.slice(0, 2), BLASTS.slice(2), MATERIALS.slice(0, 8), MATERIALS.slice(8), BODY.slice(0, 6), BODY.slice(6), UI, DRUMS];
