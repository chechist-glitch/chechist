// AZAHAR audio - the BANK: pre-rendered one-shot variants for the action and the foley (plain JS, seeded, no
// samples). Each family is a handful of variants built from small physical recipes - modal rings for glass, metal,
// wood and plastic, stick-slip for bent steel, granular grit for stone, shaped noise and saturated low sweeps for
// the blasts and the shots - so the engine only plays buffers at run time (one source, a filter, a gain, a pan),
// and every play draws a fresh variant, rate, filter and level: nothing ever repeats the same.
// Also here: the long loops of the game (fire, wind between the towers, wet tyres) and the three spaces of the
// reverb (the street canyon, a small room, a corridor / hall).
//
//   const bank = await buildBank(sampleRate, rng, step);   // { families: { name: Float32Array[] }, rates, loops, irs }
//
// Low, long things (the blasts' sub and tail, the shot's street tail) are rendered at half rate.

import { TAU, filter, normalizePeak, fadeEdges, crossfadeLoop, addPing, addChirp, pinkNoise, brownNoise, wander } from './dsp.js';

/** Families and how many variants of each. */
export const FAMILIES = {
  glassShard: 10, glassBreak: 3, ceramic: 4, brickHit: 6, crumble: 3, metalClang: 4, metalBend: 3, metalTick: 8,
  sheetHit: 4, woodKnock: 4, woodCrack: 3, plasticTock: 4, plasticCrack: 3, clothTear: 3, iceBreak: 3,
  grit: 14, tink: 12, boomCrack: 3, boomBody: 3, gunCrack: 4, shell: 4, ricochet: 4, zap: 6, thunk: 4,
  stepConcrete: 8, stepMetal: 6, stepWood: 6, stepTile: 6, splash: 6, crunch: 5, rustle: 10, whoosh: 5, thud: 4,
  scrape: 3, grab: 6, servo: 4, pop: 4, bleep: 8,
};
/** Families rendered at half rate. */
export const HALF = { boomSub: 2, boomTail: 2, gunTail: 2 };

// ------------------------------------------------------------------------------------------------ primitives

const len = (sr, s) => Math.max(1, Math.ceil(sr * s));

/** Adds white noise with an exponential decay (attack: linear rise) at time t. */
function burst(out, sr, t, amp, attack, tau, rng, maxDur) {
  const i0 = Math.floor(t * sr), na = Math.max(1, Math.floor(attack * sr));
  const n = Math.min(out.length - i0, Math.floor((maxDur || attack + tau * 7) * sr));
  const k = Math.exp(-1 / (tau * sr));
  let e = amp;
  for (let i = 0; i < n; i++) {
    const a = i < na ? amp * i / na : (e *= k);
    out[i0 + i] += a * (rng() * 2 - 1);
  }
}

/** Damped sine modes [f, tau, amp] at time t (random phase-free pings). */
function modes(out, sr, t, list) {
  const pos = Math.floor(t * sr);
  for (const [f, tau, a] of list) if (f < sr * 0.45) addPing(out, pos, a, f, tau, sr, false);
}

/** A short click: a very damped ping (a band-passed tick of noise, centred on f). */
function tick(out, sr, t, amp, f, rng) {
  addPing(out, Math.floor(t * sr), amp * (rng() < 0.5 ? -1 : 1), f, 0.0006 + 0.0012 * rng(), sr, false);
}

/** One-pole low-pass in place with a cutoff that moves from f0 to f1 (exponentially) over the buffer. */
function sweepLP(data, sr, f0, f1, poles = 2) {
  const n = data.length;
  for (let p = 0; p < poles; p++) {
    let y = 0;
    for (let i = 0; i < n; i++) {
      const fc = f0 * Math.pow(f1 / f0, i / n);
      const a = 1 - Math.exp(-TAU * fc / sr);
      y += a * (data[i] - y);
      data[i] = y;
    }
  }
}

/** Soft saturation in place. */
function drive(data, k) {
  const norm = 1 / Math.tanh(k);
  for (let i = 0; i < data.length; i++) data[i] = Math.tanh(data[i] * k) * norm;
}

/** Multiplies by an envelope function of time (seconds). */
function shape(data, sr, fn) {
  for (let i = 0; i < data.length; i++) data[i] *= fn(i / sr);
}

/** Peak to 0.9 and a short fade at the end (never cut abruptly). */
function finish(data, sr, peak = 0.9) {
  normalizePeak(data, peak);
  fadeEdges(data, 0, Math.min(data.length >> 2, Math.floor(sr * 0.03)));
  return data;
}

/** Poisson times in [0, dur) with a rate function (per second). */
function events(rng, dur, rate, step = 0.002) {
  const out = [];
  for (let t = 0; t < dur; t += step) if (rng() < rate(t) * step) out.push(t + rng() * step);
  return out;
}

// ------------------------------------------------------------------------------------------------ materials

/** One sliver of glass: a few very high, very short modes and a click. */
function glassShard(sr, rng, amp = 1, out = null, t = 0) {
  const o = out || new Float32Array(len(sr, 0.45));
  const m = [];
  const n = 5 + rng.int(6);
  for (let k = 0; k < n; k++) {
    const f = rng.logRange(2300, 11500);
    m.push([f, 0.012 + 0.11 * rng() * Math.pow(2600 / f, 0.8), amp * rng.range(0.2, 1) / n * 2.2]);
  }
  modes(o, sr, t, m);
  tick(o, sr, t, amp * 0.6, rng.logRange(4000, 9000), rng);
  return out ? o : finish(o, sr);
}

/** A pane giving way: the crack, the shards bursting out, then the second spray as they land. */
function glassBreak(sr, rng) {
  const dur = 1.5, o = new Float32Array(len(sr, dur));
  burst(o, sr, 0, 1.2, 0.0005, 0.006, rng);
  modes(o, sr, 0, [[rng.range(90, 150), 0.03, 0.6], [rng.range(1800, 2600), 0.04, 0.35]]);
  const land = rng.range(0.32, 0.55);
  for (const t of events(rng, dur, (t) => 260 * Math.exp(-t / 0.12) + 130 * Math.exp(-Math.pow((t - land) / 0.12, 2)) + 12)) {
    glassShard(sr, rng, (t < 0.05 ? 0.9 : 0.55) * Math.exp(-t * 1.1) * rng.range(0.25, 1), o, t);
  }
  const hiss = new Float32Array(o.length);
  burst(hiss, sr, 0, 0.25, 0.002, 0.18, rng);
  filter(hiss, 'highpass', 4200, 0.707, sr);
  for (let i = 0; i < o.length; i++) o[i] += hiss[i];
  return finish(o, sr);
}

/** China and tiles: like glass but lower, duller and grittier. */
function ceramic(sr, rng) {
  const o = new Float32Array(len(sr, 0.7));
  burst(o, sr, 0, 0.8, 0.0005, 0.01, rng);
  for (const t of events(rng, 0.5, (t) => 220 * Math.exp(-t / 0.07) + 8)) {
    const m = [];
    for (let k = 0; k < 4; k++) { const f = rng.logRange(1400, 6500); m.push([f, 0.008 + 0.04 * rng(), rng.range(0.1, 0.4) * Math.exp(-t * 3)]); }
    modes(o, sr, t, m);
  }
  filter(o, 'highpass', 500, 0.707, sr);
  return finish(o, sr);
}

/** Brick / stone knocked out: a dull thud, a gritty burst and grit after it. */
function brickHit(sr, rng) {
  const o = new Float32Array(len(sr, 0.5));
  modes(o, sr, 0, [[rng.range(70, 120), 0.04, 0.9], [rng.range(160, 260), 0.025, 0.5], [rng.range(420, 700), 0.012, 0.25]]);
  const g = new Float32Array(o.length);
  burst(g, sr, 0, 0.9, 0.0008, 0.022, rng);
  filter(g, 'lowpass', rng.range(2200, 3600), 0.707, sr);
  for (let i = 0; i < o.length; i++) o[i] += g[i];
  for (const t of events(rng, 0.3, (t) => 160 * Math.exp(-t / 0.08))) tick(o, sr, t, rng.range(0.05, 0.25), rng.logRange(1400, 5200), rng);
  return finish(o, sr);
}

/** A stretch of wall or slab crumbling: grit pouring, chunks knocking, a low rumble under it. */
function crumble(sr, rng) {
  const dur = 1.8, o = new Float32Array(len(sr, dur));
  for (const t of events(rng, dur, (t) => 900 * Math.exp(-t / 0.5) + 40)) tick(o, sr, t, rng.range(0.03, 0.18) * Math.exp(-t), rng.logRange(900, 5000), rng);
  for (let k = 0; k < 6; k++) {
    const t = rng.range(0, 1.1);
    modes(o, sr, t, [[rng.range(60, 140), 0.04, 0.5 * Math.exp(-t)], [rng.range(200, 380), 0.02, 0.25 * Math.exp(-t)]]);
  }
  const r = brownNoise(o.length, rng, sr);
  filter(r, 'lowpass', 160, 0.707, sr);
  shape(r, sr, (t) => Math.min(1, t / 0.03) * Math.exp(-t / 0.55) * 3);
  for (let i = 0; i < o.length; i++) o[i] += r[i];
  return finish(o, sr);
}

/** Struck steel: an inharmonic plate, long low modes, a bright strike. */
function metalClang(sr, rng) {
  const o = new Float32Array(len(sr, 2.4));
  const f0 = rng.logRange(150, 520);
  const ratios = [1, 1.59, 2.14, 2.3, 2.65, 2.92, 3.5, 4.06, 4.6, 5.41, 6.2, 7.3];
  const m = [];
  for (const r of ratios) {
    const f = f0 * r * rng.range(0.97, 1.03);
    const tau = rng.range(0.25, 0.9) * Math.pow(300 / f, 0.5);
    m.push([f, tau, rng.range(0.15, 0.6) / Math.sqrt(r)]);
    if (rng() < 0.4) m.push([f * 1.004, tau, 0.1]);   // a beating pair
  }
  modes(o, sr, 0, m);
  burst(o, sr, 0, 0.6, 0.0004, 0.004, rng);
  return finish(o, sr);
}

/** Steel bending: stick-slip pulses through a few resonances, a groan that swells and fades. */
function metalBend(sr, rng) {
  const dur = 1.7, o = new Float32Array(len(sr, dur));
  const res = [rng.range(260, 420), rng.range(700, 1100), rng.range(1500, 2400)];
  const env = (t) => Math.sin(Math.PI * Math.min(1, t / dur)) * (0.6 + 0.4 * Math.sin(t * rng.range(3, 7)));
  // the plate's modes drift as it bends (a groan, not a tone)
  const bend = rng.range(-0.25, 0.2), wob = rng.range(1.5, 4);
  let t = 0;
  while (t < dur) {
    const rate = 25 + 90 * Math.abs(Math.sin(t * 2.3 + rng() * 0.3));
    const a = env(t) * rng.range(0.5, 1);
    const k = 1 + bend * (t / dur) + 0.06 * Math.sin(t * wob * TAU);
    modes(o, sr, t, res.map((f) => [f * k * rng.range(0.94, 1.06), 0.008, a * 0.4]));
    t += 1 / rate * rng.range(0.7, 1.3);
  }
  const g = new Float32Array(o.length);
  let ph = 0;
  for (let i = 0; i < g.length; i++) {
    const tt = i / sr;
    ph += TAU * (55 + 25 * Math.sin(tt * 3.1) + 10 * Math.sin(tt * 11)) / sr;
    g[i] = (Math.sin(ph) + 0.4 * Math.sin(2 * ph) + 0.2 * Math.sin(3.1 * ph)) * env(tt) * 0.35;
  }
  for (let i = 0; i < o.length; i++) o[i] += g[i];
  return finish(o, sr);
}

/** A small piece of metal hitting something: a few bright modes. */
function metalTick(sr, rng) {
  const o = new Float32Array(len(sr, 0.35));
  const m = [];
  for (let k = 0; k < 4; k++) { const f = rng.logRange(1500, 8000); m.push([f, rng.range(0.02, 0.16) * Math.pow(2000 / f, 0.5), rng.range(0.3, 1)]); }
  modes(o, sr, 0, m);
  tick(o, sr, 0, 0.5, rng.logRange(3000, 7000), rng);
  return finish(o, sr);
}

/** Sheet metal (a car door, a shutter, a vending machine): a boomy, wobbly, rattling hit. */
function sheetHit(sr, rng) {
  const o = new Float32Array(len(sr, 1.2));
  const f0 = rng.range(70, 130);
  const m = [];
  for (let k = 1; k <= 9; k++) m.push([f0 * (k + rng.range(-0.25, 0.35)) * (1 + 0.08 * k), rng.range(0.08, 0.3) / Math.sqrt(k), rng.range(0.2, 0.7)]);
  modes(o, sr, 0, m);
  burst(o, sr, 0, 0.8, 0.0006, 0.012, rng);
  for (const t of events(rng, 0.4, (t) => 80 * Math.exp(-t / 0.1))) tick(o, sr, t, 0.2, rng.logRange(900, 3500), rng);
  return finish(o, sr);
}

/** Wood knocked: hollow, quickly damped modes. */
function woodKnock(sr, rng) {
  const o = new Float32Array(len(sr, 0.35));
  const f0 = rng.range(140, 320);
  modes(o, sr, 0, [[f0, 0.04, 0.8], [f0 * 2.6, 0.022, 0.5], [f0 * 4.1, 0.014, 0.35], [f0 * 6.3, 0.008, 0.2]]);
  burst(o, sr, 0, 0.5, 0.0005, 0.005, rng);
  filter(o, 'lowpass', 5000, 0.707, sr);
  return finish(o, sr);
}

/** Wood giving way: fibres snapping in a run, a knock, a creak. */
function woodCrack(sr, rng) {
  const dur = 0.9, o = new Float32Array(len(sr, dur));
  modes(o, sr, 0, [[rng.range(120, 220), 0.05, 0.7], [rng.range(400, 700), 0.02, 0.4]]);
  const peak = rng.range(0.05, 0.2);
  for (const t of events(rng, dur, (t) => 900 * Math.exp(-Math.pow((t - peak) / 0.12, 2)) + 40 * Math.exp(-t / 0.4), 0.001)) {
    tick(o, sr, t, rng.range(0.1, 0.5) * Math.exp(-t * 2), rng.logRange(700, 4200), rng);
  }
  return finish(o, sr);
}

/** Plastic knocked: a hollow tock. */
function plasticTock(sr, rng) {
  const o = new Float32Array(len(sr, 0.25));
  const f0 = rng.range(380, 900);
  modes(o, sr, 0, [[f0, 0.025, 0.8], [f0 * 1.7, 0.015, 0.5], [f0 * 3.2, 0.008, 0.3]]);
  burst(o, sr, 0, 0.4, 0.0004, 0.003, rng);
  return finish(o, sr);
}

/** Plastic cracking: a snap and a few crackles. */
function plasticCrack(sr, rng) {
  const o = new Float32Array(len(sr, 0.5));
  burst(o, sr, 0, 1, 0.0003, 0.003, rng);
  modes(o, sr, 0, [[rng.range(500, 900), 0.02, 0.5], [rng.range(1600, 2600), 0.01, 0.35]]);
  for (const t of events(rng, 0.35, (t) => 200 * Math.exp(-t / 0.06))) tick(o, sr, t, rng.range(0.1, 0.4), rng.logRange(1200, 5000), rng);
  return finish(o, sr);
}

/** Cloth / an awning tearing: a rough, buzzing rip. */
function clothTear(sr, rng) {
  const dur = 0.8, o = new Float32Array(len(sr, dur));
  for (const t of events(rng, dur, (t) => 1400 * Math.sin(Math.PI * t / dur), 0.0008)) tick(o, sr, t, rng.range(0.1, 0.35), rng.logRange(600, 3000), rng);
  filter(o, 'bandpass', 1500, 0.6, sr);
  return finish(o, sr);
}

/** Ice bursting: glassy, but with a dull crunch and a squeak. */
function iceBreak(sr, rng) {
  const o = new Float32Array(len(sr, 0.9));
  modes(o, sr, 0, [[rng.range(200, 300), 0.03, 0.6]]);
  burst(o, sr, 0, 0.7, 0.0006, 0.02, rng);
  for (const t of events(rng, 0.6, (t) => 300 * Math.exp(-t / 0.1))) glassShard(sr, rng, 0.4 * Math.exp(-t * 3), o, t);
  return finish(o, sr);
}

/** One grain of grit (stone, dust, rubble): a click with a little body. */
function grit(sr, rng) {
  const o = new Float32Array(len(sr, 0.08));
  const n = 1 + rng.int(4);
  for (let k = 0; k < n; k++) tick(o, sr, rng() * 0.02, rng.range(0.3, 1), rng.logRange(700, 4500), rng);
  if (rng() < 0.5) modes(o, sr, 0, [[rng.range(180, 500), 0.01, 0.5]]);
  return finish(o, sr);
}

/** One small bright tink (glass bits, metal bits). */
function tink(sr, rng) {
  const o = new Float32Array(len(sr, 0.18));
  const m = [];
  for (let k = 0; k < 3; k++) { const f = rng.logRange(2500, 9500); m.push([f, rng.range(0.01, 0.06), rng.range(0.3, 1)]); }
  modes(o, sr, 0, m);
  return finish(o, sr);
}

// ------------------------------------------------------------------------------------------------ blasts, shots

/** The front of a blast: a pressure pulse and a torn, saturated crack. */
function boomCrack(sr, rng) {
  const o = new Float32Array(len(sr, 0.35));
  const pulse = Math.floor(sr * rng.range(0.0025, 0.004));
  for (let i = 0; i < pulse * 2; i++) o[i] += i < pulse ? Math.sin(Math.PI * i / pulse) : -0.6 * Math.sin(Math.PI * (i - pulse) / pulse);
  burst(o, sr, 0, 1.3, 0.0003, 0.03, rng);
  filter(o, 'highpass', 250, 0.707, sr);
  drive(o, 2.5);
  return finish(o, sr, 0.95);
}

/** The body of a blast: a roar whose top closes from bright to dark, rolling. */
function boomBody(sr, rng) {
  const dur = 2.4, o = new Float32Array(len(sr, dur));
  burst(o, sr, 0, 1, 0.004, 0.5, rng, dur);
  const wob = wander(o.length, sr, rng.range(9, 18), 0.45, 1.15, rng);
  for (let i = 0; i < o.length; i++) o[i] *= wob[i];
  sweepLP(o, sr, rng.range(5000, 7500), rng.range(180, 320), 2);
  shape(o, sr, (t) => 1 + 2.5 * Math.exp(-t / 0.05));
  drive(o, 1.8);
  return finish(o, sr);
}

/** The sub of a blast (half rate): a falling sine and a low push of air. */
function boomSub(sr, rng) {
  const dur = 3.2, o = new Float32Array(len(sr, dur));
  let ph = 0;
  const f0 = rng.range(58, 75), f1 = rng.range(24, 32);
  for (let i = 0; i < o.length; i++) {
    const t = i / sr;
    ph += TAU * (f1 + (f0 - f1) * Math.exp(-t / 0.35)) / sr;
    o[i] = Math.sin(ph) * Math.min(1, t / 0.008) * Math.exp(-t / 0.75);
  }
  const b = brownNoise(o.length, rng, sr);
  filter(b, 'lowpass', 90, 0.707, sr);
  shape(b, sr, (t) => Math.min(1, t / 0.01) * Math.exp(-t / 0.6) * 2.5);
  for (let i = 0; i < o.length; i++) o[i] += b[i];
  drive(o, 1.4);
  return finish(o, sr);
}

/** The tail of a blast (half rate, stereo): the street throws it back - slaps off the facades, then a rolling rumble. */
function boomTail(sr, rng) {
  const dur = 6.5, n = len(sr, dur), L = new Float32Array(n), R = new Float32Array(n);
  for (const ch of [L, R]) {
    const r = brownNoise(n, rng, sr);
    filter(r, 'lowpass', rng.range(260, 420), 0.707, sr);
    const sw = wander(n, sr, rng.range(1.2, 2.4), 0.25, 1.2, rng);
    for (let i = 0; i < n; i++) { const t = i / sr; ch[i] = r[i] * sw[i] * Math.min(1, t / 0.12) * Math.exp(-t / 1.6) * 3; }
    // the slaps: short bursts at the distances of the facades, duller each time
    let t = rng.range(0.07, 0.14), a = 0.9;
    for (let k = 0; k < 7; k++) {
      const s = new Float32Array(len(sr, 0.4));
      burst(s, sr, 0, a, 0.003, 0.05, rng);
      filter(s, 'lowpass', 2400 / (1 + k * 0.6), 0.707, sr);
      const p = Math.floor(t * sr);
      for (let i = 0; i < s.length && p + i < n; i++) ch[p + i] += s[i];
      t += rng.range(0.09, 0.32); a *= rng.range(0.55, 0.75);
    }
  }
  const pk = Math.max(normalizePeakOf(L), normalizePeakOf(R)) || 1;
  for (let i = 0; i < n; i++) { L[i] *= 0.9 / pk; R[i] *= 0.9 / pk; }
  fadeEdges(L, 0, Math.floor(sr * 0.5)); fadeEdges(R, 0, Math.floor(sr * 0.5));
  return [L, R];
}
const normalizePeakOf = (d) => { let p = 0; for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i])); return p; };

/** The carbine: muzzle crack, a thump of gas, the action cycling. */
function gunCrack(sr, rng) {
  const o = new Float32Array(len(sr, 0.4));
  const pulse = Math.floor(sr * 0.0012);
  for (let i = 0; i < pulse * 2; i++) o[i] += (i < pulse ? 1 : -0.7) * Math.sin(Math.PI * (i % pulse) / pulse);
  const c = new Float32Array(o.length);
  burst(c, sr, 0, 1.4, 0.0002, rng.range(0.008, 0.014), rng);
  filter(c, 'highpass', rng.range(1200, 2200), 0.707, sr);
  const b = new Float32Array(o.length);
  burst(b, sr, 0, 1, 0.0005, rng.range(0.03, 0.05), rng);
  filter(b, 'lowpass', rng.range(1300, 2200), 0.707, sr);
  for (let i = 0; i < o.length; i++) o[i] += c[i] + b[i];
  let ph = 0;
  for (let i = 0; i < o.length; i++) { const t = i / sr; ph += TAU * (70 + 60 * Math.exp(-t / 0.015)) / sr; o[i] += 0.45 * Math.sin(ph) * Math.exp(-t / 0.028); }
  drive(o, 2.2);
  const act = rng.range(0.045, 0.07);
  modes(o, sr, act, [[rng.range(2400, 3400), 0.012, 0.18], [rng.range(4800, 6500), 0.008, 0.12], [rng.range(900, 1300), 0.02, 0.1]]);
  return finish(o, sr, 0.95);
}

/** The shot's tail in the street (half rate, stereo): slap echoes off both facades and a diffuse fall. */
function gunTail(sr, rng) {
  const dur = 2.4, n = len(sr, dur), L = new Float32Array(n), R = new Float32Array(n);
  for (const [ch, side] of [[L, 0], [R, 1]]) {
    let t = rng.range(0.04, 0.09) + side * rng.range(0.01, 0.04), a = 0.85;
    for (let k = 0; k < 9; k++) {
      const s = new Float32Array(len(sr, 0.2));
      burst(s, sr, 0, a, 0.0008, 0.018 + k * 0.006, rng);
      filter(s, 'lowpass', 3200 / (1 + k * 0.5), 0.707, sr);
      filter(s, 'highpass', 180, 0.707, sr);
      const p = Math.floor(t * sr);
      for (let i = 0; i < s.length && p + i < n; i++) ch[p + i] += s[i];
      t += rng.range(0.06, 0.2); a *= rng.range(0.5, 0.72);
    }
    const d = pinkNoise(n, rng);
    filter(d, 'lowpass', 1400, 0.707, sr);
    filter(d, 'highpass', 150, 0.707, sr);
    for (let i = 0; i < n; i++) { const tt = i / sr; ch[i] += d[i] * Math.min(1, tt / 0.05) * Math.exp(-tt / 0.45) * 0.35; }
  }
  const pk = Math.max(normalizePeakOf(L), normalizePeakOf(R)) || 1;
  for (let i = 0; i < n; i++) { L[i] *= 0.9 / pk; R[i] *= 0.9 / pk; }
  fadeEdges(L, 0, Math.floor(sr * 0.3)); fadeEdges(R, 0, Math.floor(sr * 0.3));
  return [L, R];
}

/** A spent case bouncing on the ground: three tinks closer and closer. */
function shell(sr, rng) {
  const o = new Float32Array(len(sr, 0.6));
  let t = 0, a = 1, gap = rng.range(0.1, 0.16);
  const f = rng.range(3800, 6200);
  for (let k = 0; k < 4; k++) {
    modes(o, sr, t, [[f * rng.range(0.98, 1.02), 0.05, a], [f * 2.32, 0.025, a * 0.5], [f * 0.61, 0.03, a * 0.3]]);
    t += gap; gap *= rng.range(0.55, 0.7); a *= rng.range(0.4, 0.6);
  }
  return finish(o, sr);
}

/** A ricochet: the whine of a deformed bullet flying off. */
function ricochet(sr, rng) {
  const dur = rng.range(0.35, 0.6), o = new Float32Array(len(sr, dur));
  burst(o, sr, 0, 0.6, 0.0004, 0.005, rng);
  const f0 = rng.range(2600, 4200), f1 = f0 * rng.range(0.35, 0.55), vib = rng.range(28, 55);
  let ph = 0;
  for (let i = 0; i < o.length; i++) {
    const t = i / sr, k = t / dur;
    ph += TAU * (f0 * Math.pow(f1 / f0, k) * (1 + 0.025 * Math.sin(TAU * vib * t))) / sr;
    o[i] += 0.6 * Math.sin(ph) * Math.min(1, t / 0.01) * Math.pow(1 - k, 1.6);
  }
  return finish(o, sr);
}

/** An electric spark: a hard crack and a sputter of mains buzz. */
function zap(sr, rng) {
  const dur = rng.range(0.12, 0.4), o = new Float32Array(len(sr, dur));
  burst(o, sr, 0, 1.2, 0.0002, 0.002, rng);
  const f = rng.pick([50, 60, 100, 120]) * rng.range(0.98, 1.02);
  let ph = 0, gate = 1;
  for (let i = 0; i < o.length; i++) {
    const t = i / sr;
    if (i % 64 === 0) gate = rng() < 0.75 ? rng.range(0.4, 1) : 0;
    ph += f / sr;
    const sq = (ph % 1) < 0.5 ? 1 : -1;
    o[i] += sq * 0.35 * gate * Math.exp(-t / (dur * 0.4)) + (rng() * 2 - 1) * 0.25 * gate * Math.exp(-t / (dur * 0.3));
  }
  filter(o, 'highpass', 180, 0.707, sr);
  filter(o, 'lowpass', 9000, 0.707, sr);
  return finish(o, sr);
}

/** A heavy, dull thunk (a harpoon biting, a hammer head, a car body). */
function thunk(sr, rng) {
  const o = new Float32Array(len(sr, 0.5));
  modes(o, sr, 0, [[rng.range(55, 85), 0.09, 1], [rng.range(140, 220), 0.04, 0.5], [rng.range(500, 900), 0.015, 0.3]]);
  burst(o, sr, 0, 0.6, 0.0005, 0.01, rng);
  filter(o, 'lowpass', 4000, 0.707, sr);
  drive(o, 1.5);
  return finish(o, sr);
}

// ------------------------------------------------------------------------------------------------ foley

/** A footstep, heel then toe, on a surface. */
function step(sr, rng, kind) {
  const o = new Float32Array(len(sr, 0.32));
  const toe = rng.range(0.035, 0.07);
  for (const [t, a] of [[0, 1], [toe, rng.range(0.35, 0.6)]]) {
    if (kind === 'metal') {
      const f0 = rng.range(240, 420);
      modes(o, sr, t, [[f0, 0.07, a * 0.5], [f0 * 2.7, 0.05, a * 0.35], [f0 * 4.9, 0.03, a * 0.25], [rng.range(60, 90), 0.03, a * 0.5]]);
      for (let k = 0; k < 3; k++) tick(o, sr, t + rng.range(0.01, 0.06), a * 0.15, rng.logRange(2000, 6000), rng);
    } else if (kind === 'wood') {
      const f0 = rng.range(110, 190);
      modes(o, sr, t, [[f0, 0.035, a * 0.7], [f0 * 2.4, 0.02, a * 0.35], [f0 * 5, 0.01, a * 0.15]]);
    } else if (kind === 'tile') {
      modes(o, sr, t, [[rng.range(70, 110), 0.02, a * 0.6], [rng.range(1800, 2800), 0.006, a * 0.4]]);
      tick(o, sr, t, a * 0.6, rng.logRange(3000, 6000), rng);
    } else {
      modes(o, sr, t, [[rng.range(65, 100), 0.022, a * 0.7]]);
    }
    const g = new Float32Array(o.length);
    burst(g, sr, t, a * (kind === 'tile' ? 0.35 : 0.55), 0.002, kind === 'concrete' ? 0.016 : 0.01, rng);
    filter(g, 'lowpass', kind === 'concrete' ? 2400 : 3500, 0.707, sr);
    for (let i = 0; i < o.length; i++) o[i] += g[i];
  }
  if (kind === 'concrete') for (const t of events(rng, 0.12, () => 120)) tick(o, sr, t, 0.06, rng.logRange(2000, 6000), rng);   // grit
  return finish(o, sr);
}

/** Water: a slap into a puddle, droplets and bubbles. */
function splash(sr, rng) {
  const o = new Float32Array(len(sr, 0.5));
  const g = new Float32Array(o.length);
  burst(g, sr, 0, 0.8, 0.004, 0.04, rng);
  filter(g, 'highpass', 700, 0.707, sr);
  filter(g, 'lowpass', 7000, 0.707, sr);
  for (let i = 0; i < o.length; i++) o[i] += g[i];
  const nb = 3 + rng.int(6);
  for (let k = 0; k < nb; k++) {
    const t = rng.range(0.005, 0.18), f0 = rng.logRange(500, 1500);
    addChirp(o, Math.floor(t * sr), rng.range(0.1, 0.35), f0, f0 * rng.range(1.4, 2.4), rng.range(0.01, 0.03), rng.range(0.008, 0.02), 0.001, sr, false);
  }
  for (const t of events(rng, 0.4, (t) => 90 * Math.exp(-t / 0.1))) tick(o, sr, t, 0.08, rng.logRange(2500, 7000), rng);
  return finish(o, sr);
}

/** Stepping on rubble or broken glass: a crunch of tiny grains. */
function crunch(sr, rng) {
  const o = new Float32Array(len(sr, 0.25));
  const glassy = rng() < 0.5;
  for (const t of events(rng, 0.12, (t) => 1500 * Math.exp(-t / 0.04), 0.0005)) {
    if (glassy && rng() < 0.4) addPing(o, Math.floor(t * sr), rng.range(0.1, 0.4), rng.logRange(3000, 9000), rng.range(0.004, 0.02), sr, false);
    else tick(o, sr, t, rng.range(0.1, 0.5), rng.logRange(800, 5000), rng);
  }
  return finish(o, sr);
}

/** The plastic raincoat: a crinkle of hard little clicks (heavy-tailed sizes), a swell and a fall. */
function rustle(sr, rng) {
  const dur = rng.range(0.14, 0.5), o = new Float32Array(len(sr, dur + 0.02));
  const rate = rng.range(600, 2200);
  for (let i = 0; i < o.length; i++) {
    const t = i / sr;
    if (rng() < rate / sr) {
      const env = Math.sin(Math.PI * Math.min(1, t / dur));
      const size = Math.pow(rng(), 3.2);
      o[i] += (rng() < 0.5 ? -1 : 1) * size * env;
    }
  }
  filter(o, 'highpass', 1400, 0.707, sr);
  filter(o, 'peaking', rng.range(2800, 5000), 1.2, sr, { gainDb: 6 });
  filter(o, 'lowpass', 11000, 0.707, sr);
  return finish(o, sr);
}

/** A body moving air: a band of noise sweeping up and down. */
function whoosh(sr, rng) {
  const dur = rng.range(0.22, 0.5), o = new Float32Array(len(sr, dur));
  burst(o, sr, 0, 1, 0, 10, rng, dur);
  const f0 = rng.range(250, 450), f1 = rng.range(900, 1800);
  // a resonant band moving with the swing
  let y1 = 0, y2 = 0;
  for (let i = 0; i < o.length; i++) {
    const k = i / o.length, bell = Math.sin(Math.PI * k);
    const fc = f0 + (f1 - f0) * bell, w = TAU * fc / sr, r = 0.985;
    const y = o[i] * (1 - r) + 2 * r * Math.cos(w) * y1 - r * r * y2;
    y2 = y1; y1 = y;
    o[i] = y * bell * bell;
  }
  return finish(o, sr);
}

/** A body landing: a deep thump with a scuff. */
function thud(sr, rng) {
  const o = new Float32Array(len(sr, 0.4));
  modes(o, sr, 0, [[rng.range(45, 70), 0.07, 1], [rng.range(110, 170), 0.03, 0.4]]);
  const g = new Float32Array(o.length);
  burst(g, sr, 0, 0.6, 0.003, 0.03, rng);
  filter(g, 'lowpass', 900, 0.707, sr);
  for (let i = 0; i < o.length; i++) o[i] += g[i];
  return finish(o, sr);
}

/** A slide / a scrape along the ground: rough noise with stick-slip ticks. */
function scrape(sr, rng) {
  const dur = rng.range(0.5, 0.9), o = new Float32Array(len(sr, dur));
  burst(o, sr, 0, 0.5, 0.02, 10, rng, dur);
  filter(o, 'bandpass', rng.range(900, 1600), 0.8, sr);
  for (const t of events(rng, dur, () => 250)) tick(o, sr, t, rng.range(0.05, 0.2), rng.logRange(1000, 4000), rng);
  shape(o, sr, (t) => Math.min(1, t / 0.03) * Math.pow(1 - t / dur, 1.3));
  return finish(o, sr);
}

/** A hand closing on something: a slap and a squeeze of the glove. */
function grab(sr, rng) {
  const o = new Float32Array(len(sr, 0.25));
  burst(o, sr, 0, 1, 0.001, 0.012, rng);
  filter(o, 'bandpass', rng.range(700, 1400), 0.9, sr);
  modes(o, sr, 0, [[rng.range(160, 280), 0.02, 0.5]]);
  return finish(o, sr);
}

/** A small electric servo / gadget motor: a whirr that rises. */
function servo(sr, rng) {
  const dur = rng.range(0.15, 0.35), o = new Float32Array(len(sr, dur));
  let ph = 0;
  const f0 = rng.range(300, 500), f1 = f0 * rng.range(1.6, 2.6);
  for (let i = 0; i < o.length; i++) {
    const k = i / o.length;
    ph += (f0 + (f1 - f0) * k) / sr;
    const x = (ph % 1) * 2 - 1;
    o[i] = (x + 0.3 * Math.sin(TAU * ph * 3)) * Math.sin(Math.PI * k);
  }
  filter(o, 'bandpass', 1200, 0.7, sr);
  return finish(o, sr);
}

/** A light / a tube dying: a thin pop with a tinkle. */
function pop(sr, rng) {
  const o = new Float32Array(len(sr, 0.5));
  burst(o, sr, 0, 1, 0.0003, 0.006, rng);
  filter(o, 'highpass', 900, 0.707, sr);
  for (const t of events(rng, 0.3, (t) => 120 * Math.exp(-t / 0.08))) addPing(o, Math.floor(t * sr), rng.range(0.1, 0.3), rng.logRange(3000, 8000), 0.01, sr, false);
  return finish(o, sr);
}

/** A soft electronic bleep for the arcades and the interface: a short sine with a glide. */
function bleep(sr, rng) {
  const dur = rng.range(0.05, 0.16), o = new Float32Array(len(sr, dur));
  const f0 = rng.pick([523, 587, 659, 784, 880, 988, 1047, 1175, 1319]), f1 = f0 * rng.pick([1, 1, 1.5, 2, 0.75]);
  let ph = 0;
  for (let i = 0; i < o.length; i++) {
    const k = i / o.length;
    ph += (f0 * Math.pow(f1 / f0, k)) / sr;
    const sq = (ph % 1) < 0.5 ? 1 : -1;
    o[i] = (0.6 * Math.sin(TAU * ph) + 0.25 * sq) * Math.min(1, i / (sr * 0.003)) * (1 - k);
  }
  filter(o, 'lowpass', 5000, 0.707, sr);
  return finish(o, sr, 0.7);
}

// ------------------------------------------------------------------------------------------------ loops

/** A fire: a low roar breathing, and crackles of every size (seamless mono loop). */
function fireLoop(sr, rng, seconds) {
  const n = len(sr, seconds), o = new Float32Array(n);
  const r = brownNoise(n, rng, sr);
  filter(r, 'lowpass', 420, 0.707, sr, { circular: true });
  const br = wander(n, sr, 2.2, 0.55, 1.3, rng);
  for (let i = 0; i < n; i++) o[i] = r[i] * br[i] * 2.2;
  const hiss = pinkNoise(n, rng);
  filter(hiss, 'highpass', 2600, 0.707, sr, { circular: true });
  for (let i = 0; i < n; i++) o[i] += hiss[i] * 0.05;
  for (const t of events(rng, seconds, () => 34, 0.003)) {
    const big = rng() < 0.12, pos = Math.floor(t * sr);
    const a = big ? rng.range(0.4, 0.9) : rng.range(0.05, 0.3) * Math.pow(rng(), 1.5);
    addPing(o, pos, a, rng.logRange(big ? 600 : 1500, big ? 2500 : 7000), rng.range(0.0006, 0.002), sr, true);
    if (big) for (let k = 0; k < 4; k++) addPing(o, (pos + Math.floor(rng.range(0.002, 0.03) * sr)) % n, a * 0.3, rng.logRange(2000, 6000), 0.001, sr, true);
  }
  normalizePeak(o, 0.85);
  return o;
}

/** Wind between the towers (stereo loop): a body that gusts and, at the gusts' peaks, a thin whistle. */
function windLoop(sr, rng, seconds) {
  const out = [];
  for (let c = 0; c < 2; c++) {
    const n = len(sr, seconds), base = pinkNoise(n, rng);
    const body = base.slice();
    filter(body, 'lowpass', 700, 0.707, sr, { circular: true });
    filter(body, 'highpass', 90, 0.707, sr, { circular: true });
    const whistle = base.slice();
    filter(whistle, 'bandpass', rng.range(900, 1500), 9, sr, { circular: true });
    const gust = wander(n, sr, 0.35, 0.15, 1.1, rng);
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) { const g = gust[i]; o[i] = body[i] * g * 1.4 + whistle[i] * Math.pow(g, 3) * 0.9; }
    out.push(o);
  }
  const pk = Math.max(normalizePeakOf(out[0]), normalizePeakOf(out[1])) || 1;
  for (const o of out) for (let i = 0; i < o.length; i++) o[i] *= 0.85 / pk;
  return out;
}

/** Wet tyres on asphalt (mono loop): a hiss with spray and a tread flutter. */
function tyreLoop(sr, rng, seconds) {
  const n = len(sr, seconds), o = pinkNoise(n, rng);
  filter(o, 'highpass', 550, 0.707, sr, { circular: true });
  filter(o, 'lowpass', 6500, 0.707, sr, { circular: true });
  for (let i = 0; i < n; i++) o[i] *= 1 + 0.25 * Math.sin(TAU * 31 * i / sr);
  for (const t of events(rng, seconds, () => 220)) addPing(o, Math.floor(t * sr), rng.range(0.05, 0.2), rng.logRange(1800, 6000), 0.0015, sr, true);
  normalizePeak(o, 0.8);
  return o;
}

/**
 * Rain drumming on a surface (mono loop): 'tin' = sheet metal (a canopy, a kiosk roof, a car): pings that ring a
 * little; 'glass' = a window: soft ticks and the water running down it.
 */
function rainOn(sr, rng, seconds, kind) {
  const n = len(sr, seconds), o = new Float32Array(n);
  const tin = kind === 'tin';
  const sheet = wander(n, sr, 0.8, 0.5, 1.1, rng);
  for (const t of events(rng, seconds, () => (tin ? 70 : 110), 0.002)) {
    const pos = Math.floor(t * sr), a = Math.pow(rng(), 2.2) * sheet[pos] * (tin ? 0.8 : 0.4);
    if (tin) {
      const f = rng.logRange(1800, 5200);
      addPing(o, pos, a, f, rng.range(0.012, 0.05), sr, true);
      if (rng() < 0.3) addPing(o, pos, a * 0.5, f * rng.range(1.9, 2.6), 0.015, sr, true);
      if (rng() < 0.15) addPing(o, pos, a * 0.6, rng.range(300, 600), 0.03, sr, true);
    } else {
      addPing(o, pos, a, rng.logRange(2500, 7000), rng.range(0.0008, 0.003), sr, true);
    }
  }
  if (!tin) {
    // the film of water running down the pane: a soft, wandering trickle
    const w = pinkNoise(n, rng);
    filter(w, 'bandpass', 2600, 0.8, sr, { circular: true });
    const g = wander(n, sr, 1.5, 0.2, 0.8, rng);
    for (let i = 0; i < n; i++) o[i] += w[i] * g[i] * 0.12;
  }
  filter(o, 'highpass', tin ? 250 : 900, 0.707, sr, { circular: true });
  normalizePeak(o, 0.8);
  return o;
}

// ------------------------------------------------------------------------------------------------ spaces

/**
 * A reverb impulse response for a kind of space (stereo).
 *  street    a canyon of towers: slap echoes between the facades (flutter at the width of the street) over a
 *            long, dark tail
 *  room      a small shop: dense early reflections, about 0.6 s
 *  hall      a corridor / a bigger room: a short flutter, about 1.4 s
 */
function spaceIR(sr, rng, kind) {
  const P = {
    street: { sec: 3.2, t60: 2.6, lp: 5200, er: 14, erMax: 0.16, flutter: 0.062, flutterN: 14, flutterA: 0.32 },
    room: { sec: 0.9, t60: 0.6, lp: 7000, er: 22, erMax: 0.03, flutter: 0, flutterN: 0, flutterA: 0 },
    hall: { sec: 2.0, t60: 1.4, lp: 6000, er: 18, erMax: 0.06, flutter: 0.018, flutterN: 20, flutterA: 0.18 },
  }[kind];
  const n = len(sr, P.sec), chans = [];
  for (let c = 0; c < 2; c++) {
    const noise = pinkNoise(n, rng);
    const low = noise.slice();
    filter(low, 'lowpass', 400, 0.707, sr);
    const high = noise.slice();
    filter(high, 'highpass', 2500, 0.707, sr);
    const o = new Float32Array(n);
    const kL = -3 / P.t60, kM = -3 / (P.t60 * 0.8), kH = -3 / (P.t60 * 0.45);
    const build = Math.floor(sr * (kind === 'room' ? 0.006 : 0.02));
    for (let i = 0; i < n; i++) {
      const t = i / sr, mid = noise[i] - low[i] - high[i];
      let v = low[i] * Math.pow(10, kL * t) + mid * Math.pow(10, kM * t) + high[i] * 0.7 * Math.pow(10, kH * t);
      if (i < build) v *= (i / build) * (i / build);
      o[i] = v * (kind === 'street' ? 0.7 : 1);
    }
    for (let k = 0; k < P.er; k++) {
      const t = rng.range(0.003, P.erMax), p = Math.floor(t * sr), a = (rng() < 0.5 ? -1 : 1) * rng.range(0.4, 1) * (1 - 0.6 * t / P.erMax) * 0.5;
      o[p] += a * 0.5; o[p + 1] += a; o[p + 2] += a * 0.5;
    }
    // flutter between parallel walls: a train of reflections at the walls' spacing, each a little duller
    let t = P.flutter * rng.range(0.9, 1.1) + c * 0.004, a = P.flutterA;
    for (let k = 0; k < P.flutterN; k++) {
      const p = Math.floor(t * sr);
      if (p + 8 >= n) break;
      const w = 2 + Math.floor(k * 0.6);
      for (let j = -w; j <= w; j++) o[p + j] += a * (1 - Math.abs(j) / (w + 1)) * (rng() < 0.15 ? -1 : 1);
      t += P.flutter * rng.range(0.93, 1.07); a *= 0.8;
    }
    filter(o, 'highpass', 120, 0.707, sr);
    filter(o, 'lowpass', P.lp, 0.707, sr);
    fadeEdges(o, 0, Math.floor(n * 0.15));
    chans.push(o);
  }
  let e = 0;
  for (const ch of chans) for (let i = 0; i < n; i++) e += ch[i] * ch[i];
  const k = 1 / Math.sqrt(e / 2);
  for (const ch of chans) for (let i = 0; i < n; i++) ch[i] *= k;
  return chans;
}

// ------------------------------------------------------------------------------------------------ build

const MAKERS = {
  glassShard: (sr, r) => glassShard(sr, r), glassBreak, ceramic, brickHit, crumble, metalClang, metalBend, metalTick, sheetHit,
  woodKnock, woodCrack, plasticTock, plasticCrack, clothTear, iceBreak, grit, tink, boomCrack, boomBody, gunCrack, shell, ricochet,
  zap, thunk, stepConcrete: (sr, r) => step(sr, r, 'concrete'), stepMetal: (sr, r) => step(sr, r, 'metal'),
  stepWood: (sr, r) => step(sr, r, 'wood'), stepTile: (sr, r) => step(sr, r, 'tile'), splash, crunch, rustle, whoosh, thud,
  scrape, grab, servo, pop, bleep, boomSub, boomTail, gunTail,
};

/**
 * Renders every family, loop and space. Spends about half a second in total, in small steps.
 * @param {number} sr       sample rate
 * @param {import('./rng.js').Rng} rng
 * @param {() => Promise<void>} step   awaited between pieces of work
 * @returns {Promise<{families: Object<string, Array<Float32Array|Float32Array[]>>, half: Object<string, boolean>,
 *          loops: Object<string, Float32Array|Float32Array[]>, irs: Object<string, Float32Array[]>}>}
 */
export async function buildBank(sr, rng, step) {
  const half = sr / 2 >= 22050 ? sr / 2 : sr;
  const families = {}, halfOf = {};
  // a pause whenever about 10 ms of work has piled up (the page keeps drawing while this runs)
  const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let last = clock();
  const all = [...Object.entries(FAMILIES).map(([k, n]) => [k, n, sr]), ...Object.entries(HALF).map(([k, n]) => [k, n, half])];
  for (const [name, count, rate] of all) {
    const r = rng.fork(name);
    families[name] = [];
    halfOf[name] = rate !== sr;
    for (let i = 0; i < count; i++) {
      families[name].push(MAKERS[name](rate, r));
      if (clock() - last > 10) { await step(); last = clock(); }
    }
  }
  await step();
  const loops = {};
  const overlap = Math.floor(sr * 0.25);
  loops.fire = crossfadeLoop(fireLoop(sr, rng.fork('fire'), 5.3 + 0.25), overlap);
  await step();
  const w = windLoop(sr, rng.fork('wind'), 11.7 + 0.25);
  loops.wind = [crossfadeLoop(w[0], overlap), crossfadeLoop(w[1], overlap)];
  await step();
  loops.tyre = crossfadeLoop(tyreLoop(sr, rng.fork('tyre'), 2.9 + 0.25), overlap);
  await step();
  loops.rainTin = crossfadeLoop(rainOn(sr, rng.fork('rainTin'), 4.3 + 0.25, 'tin'), overlap);
  loops.rainGlass = crossfadeLoop(rainOn(sr, rng.fork('rainGlass'), 3.7 + 0.25, 'glass'), overlap);
  await step();
  const irs = {};
  for (const k of ['street', 'room', 'hall']) { irs[k] = spaceIR(sr, rng.fork('ir-' + k), k); await step(); }
  return { families, half: halfOf, loops, irs };
}
