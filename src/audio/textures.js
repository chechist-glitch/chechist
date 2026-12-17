// AZAHAR audio - pre-computed textures (plain JS, seeded): rain patter, patter on an awning, drips, fountain,
// frying sizzle, crowd murmur, a faint television, glass clinks, neon crackles, an air-conditioner rattle,
// rail clacks and the reverb impulse response. Loops are built circularly (events wrap around), so they repeat
// without a seam. Everything returns raw Float32Arrays; the engine wraps them in AudioBuffers.

import {
  TAU, clamp, whiteNoise, pinkNoise, biquadCoeffs, filter, settle, normalizePeak, fadeEdges,
  crossfadeLoop, addPing, addChirp, panGains, wander,
} from './dsp.js';

/**
 * Rain drops hitting the pavement and puddles around the listener, as a seamless stereo loop.
 * 'dense' = heavy rain (thousands of tiny ticks per second, a soft roar); 'sparse' = light rain (single drops
 * and plops you can tell apart).
 * @param {number} sr       sample rate
 * @param {number} seconds  loop length
 * @param {import('./rng.js').Rng} rng
 * @param {'dense'|'sparse'} kind
 * @returns {Float32Array[]} [left, right]
 */
export function makeRainPatter(sr, seconds, rng, kind) {
  const n = Math.floor(sr * seconds);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const dense = kind === 'dense';
  const drops = Math.floor(seconds * (dense ? 2600 : 150));
  const plopShare = dense ? 0.025 : 0.12;
  // the rain comes in slow sheets, independently on each side
  const sheetL = wander(n, sr, 0.7, dense ? 0.5 : 0.35, 1, rng);
  const sheetR = wander(n, sr, 0.7, dense ? 0.5 : 0.35, 1, rng);
  for (let d = 0; d < drops; d++) {
    const pos = Math.floor(rng() * n);
    // drops fall all around: bias the pan towards the sides so the bed is wide (low L/R correlation)
    const pg = panGains((rng() < 0.5 ? -1 : 1) * Math.pow(rng(), 0.6));
    const gl = pg[0] * sheetL[pos];
    const gr = pg[1] * sheetR[pos];
    if (rng() < plopShare) {
      // a plop into standing water: a short rising bubble
      const f0 = rng.logRange(dense ? 420 : 520, dense ? 1300 : 1700);
      const amp = Math.pow(10, -(dense ? 1.3 : 1.0) * rng()) * (dense ? 0.3 : 0.4) * Math.pow(800 / f0, 0.4);
      const tau = rng.range(0.003, 0.009);
      const f1 = f0 * rng.range(1.15, 1.5);
      addChirp(L, pos, amp * gl, f0, f1, tau * 2.5, tau, 0.0012, sr, true);
      addChirp(R, pos, amp * gr, f0, f1, tau * 2.5, tau, 0.0012, sr, true);
    } else {
      // a tick on a hard wet surface. Energy of a tick ~ amp^2 * tau and tau ~ 1 / f, so amp grows with
      // sqrt(f) to spread the energy evenly per octave; then the bed is shaped: full between 1 and 3 kHz,
      // rolling off below and (gently) above.
      const f = rng.logRange(600, 9000);
      const tau = clamp(rng.range(0.7, 2) / f, 0.00012, 0.0025);
      const shape = Math.min(1, f / 1000) * Math.min(1, Math.pow(3000 / f, 0.75));
      const amp = Math.pow(10, -(dense ? 1.7 : 1.3) * rng()) * Math.sqrt(f / 2000) * shape;
      addPing(L, pos, amp * gl, f, tau, sr, true);
      addPing(R, pos, amp * gr, f, tau, sr, true);
    }
  }
  for (const ch of [L, R]) {
    filter(ch, 'highpass', 220, 0.707, sr, { circular: true });
    filter(ch, 'lowpass', 8500, 0.707, sr, { circular: true });
  }
  // single drops must not jump out of the mix: low ceilings (crest factor about 13 dB dense, 17 dB sparse)
  settle([L, R], dense ? 0.1 : 0.05, dense ? 0.45 : 0.3);
  return [L, R];
}

/**
 * Rain drumming on a taut awning above the listener: soft low thuds with a faint tick, seamless stereo loop.
 * @param {number} sr @param {number} seconds @param {import('./rng.js').Rng} rng
 * @returns {Float32Array[]} [left, right]
 */
export function makeFabricPatter(sr, seconds, rng) {
  const n = Math.floor(sr * seconds);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const drops = Math.floor(seconds * 380);
  for (let d = 0; d < drops; d++) {
    const pos = Math.floor(rng() * n);
    const [gl, gr] = panGains(rng.range(-0.85, 0.85));
    const f = rng.logRange(130, 560);
    const tau = rng.range(0.004, 0.013);
    const amp = Math.pow(10, -1.5 * rng()) * Math.pow(250 / f, 0.3);
    addPing(L, pos, amp * gl, f, tau, sr, true);
    addPing(R, pos, amp * gr, f, tau, sr, true);
    const ft = rng.logRange(1300, 3200);
    const tt = rng.range(0.0004, 0.0009);
    addPing(L, pos, amp * 0.22 * gl, ft, tt, sr, true);
    addPing(R, pos, amp * 0.22 * gr, ft, tt, sr, true);
  }
  for (const ch of [L, R]) {
    filter(ch, 'highpass', 90, 0.707, sr, { circular: true });
    filter(ch, 'lowpass', 3200, 0.707, sr, { circular: true });
  }
  settle([L, R], 0.1, 0.9);
  return [L, R];
}

/**
 * Single water drips ("bloop"): an impact tick followed by a bubble whose pitch rises while it decays.
 * @param {number} sr @param {import('./rng.js').Rng} rng @param {number} count  number of variants
 * @returns {Float32Array[]} mono one-shots, peak 0.9
 */
export function makeDrips(sr, rng, count) {
  const list = [];
  for (let v = 0; v < count; v++) {
    const n = Math.floor(sr * 0.32);
    const out = new Float32Array(n);
    const f0 = rng.logRange(560, 1150);
    const tau = rng.range(0.026, 0.046);
    addPing(out, 0, 0.15, rng.range(2500, 4200), 0.0005, sr, false);
    addChirp(out, Math.floor(sr * 0.004), 1, f0, f0 * rng.range(1.45, 2.0), 0.06, tau, 0.003, sr, false);
    if (rng.chance(0.6)) {
      const f2 = f0 * rng.range(1.5, 2.1);
      addChirp(out, Math.floor(sr * rng.range(0.055, 0.1)), rng.range(0.25, 0.5), f2, f2 * 1.4, 0.04, tau * 0.6, 0.002, sr, false);
    }
    filter(out, 'highpass', 250, 0.707, sr);
    normalizePeak(out, 0.9);
    fadeEdges(out, 0, Math.floor(n * 0.2));
    list.push(out);
  }
  return list;
}

/**
 * A small fountain: hundreds of little bubbles per second over a soft splash hiss. Seamless mono loop.
 * @param {number} sr @param {number} seconds @param {import('./rng.js').Rng} rng
 * @returns {Float32Array}
 */
export function makeFountain(sr, seconds, rng) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  const flow = wander(n, sr, 2.2, 0.55, 1, rng);
  const bubbles = Math.floor(seconds * 240);
  for (let b = 0; b < bubbles; b++) {
    const pos = Math.floor(rng() * n);
    const f0 = rng.logRange(550, 3800);
    const tau = clamp(0.004 * Math.pow(1500 / f0, 0.7) * rng.range(0.6, 1.5), 0.0015, 0.014);
    const amp = Math.pow(10, -1.6 * rng()) * Math.pow(1200 / f0, 0.5) * flow[pos];
    addChirp(out, pos, amp, f0, f0 * rng.range(1.1, 1.6), tau * 2, tau, 0.001, sr, true);
  }
  const gurgles = Math.floor(seconds * 10);
  for (let b = 0; b < gurgles; b++) {
    const pos = Math.floor(rng() * n);
    const f0 = rng.logRange(220, 520);
    addChirp(out, pos, rng.range(0.25, 0.55), f0, f0 * rng.range(1.15, 1.4), 0.05, rng.range(0.018, 0.035), 0.004, sr, true);
  }
  // splash hiss, made loopable on its own before it joins the (already circular) bubble bed
  const extra = Math.floor(sr * 0.2);
  const hissRaw = pinkNoise(n + extra, rng);
  filter(hissRaw, 'bandpass', 2200, 0.5, sr);
  const hiss = crossfadeLoop(hissRaw, extra);
  for (let i = 0; i < n; i++) out[i] += hiss[i] * 0.5 * flow[i];
  filter(out, 'highpass', 180, 0.707, sr, { circular: true });
  filter(out, 'lowpass', 7000, 0.707, sr, { circular: true });
  settle([out], 0.1, 0.9);
  return out;
}

/**
 * Something frying in hot oil: a crackling hiss made of hundreds of tiny pops per second plus the odd spit.
 * Seamless mono loop.
 * @param {number} sr @param {number} seconds @param {import('./rng.js').Rng} rng
 * @returns {Float32Array}
 */
export function makeSizzle(sr, seconds, rng) {
  const extra = Math.floor(sr * 0.25);
  const n = Math.floor(sr * seconds) + extra;
  const out = new Float32Array(n);
  const heat = wander(n, sr, 1.3, 0.6, 1, rng);
  const pops = Math.floor(n / sr * 600);
  for (let p = 0; p < pops; p++) {
    const pos = Math.floor(rng() * n);
    const f = rng.logRange(2200, 8000);
    addPing(out, pos, Math.pow(10, -1.8 * rng()) * heat[pos], f, clamp(rng.range(0.5, 2.5) / f, 0.00012, 0.0007), sr, false);
  }
  const spits = Math.floor(n / sr * 4);
  for (let p = 0; p < spits; p++) {
    const pos = Math.floor(rng() * n);
    addPing(out, pos, rng.range(0.45, 0.9), rng.logRange(800, 2400), rng.range(0.0015, 0.004), sr, false);
  }
  const hiss = whiteNoise(n, rng);
  filter(hiss, 'bandpass', 4800, 0.7, sr);
  const crackle = wander(n, sr, 70, 0, 1, rng);
  for (let i = 0; i < n; i++) {
    const c = crackle[i];
    out[i] += hiss[i] * c * c * c * 1.1 * heat[i];
  }
  filter(out, 'highpass', 900, 0.707, sr);
  filter(out, 'lowpass', 7500, 0.707, sr);
  const loop = crossfadeLoop(out, extra);
  settle([loop], 0.08, 0.9);
  return loop;
}

/** [F1, F2] of a few vowels, Hz. */
const VOWELS = [[700, 1200], [450, 1850], [310, 2200], [520, 920], [360, 820], [600, 1500]];

/**
 * @typedef {Object} VoicesOptions
 * @property {number} voices       number of simultaneous talkers
 * @property {number} sylMin       syllable length range, s
 * @property {number} sylMax
 * @property {number} pauseMin     pause between phrases, s
 * @property {number} pauseMax
 * @property {number} phraseMin    syllables per phrase
 * @property {number} phraseMax
 * @property {number} pitchVar     intonation range (0.05 = flat murmur, 0.3 = lively announcer)
 * @property {number} female       share of high voices, 0..1
 */

/**
 * Unintelligible speech: each talker is a glottal pulse train through two moving vowel formants, speaking in
 * phrases of random syllables. Many voices = crowd murmur; one lively voice = a television. Seamless mono loop.
 * @param {number} sr @param {number} seconds @param {import('./rng.js').Rng} rng @param {VoicesOptions} o
 * @returns {Float32Array}
 */
export function makeVoices(sr, seconds, rng, o) {
  const extra = Math.floor(sr * 1.2);
  const n = Math.floor(sr * seconds) + extra;
  const out = new Float32Array(n);
  const ramp = Math.floor(sr * 0.028);
  for (let v = 0; v < o.voices; v++) {
    const female = rng() < o.female;
    const base = female ? rng.range(165, 235) : rng.range(92, 140);
    const fScale = female ? 1.16 : 1;
    const voiceGain = rng.range(0.5, 1);
    let t = Math.floor(rng.range(0, o.pauseMax) * sr);
    let phase = rng();
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0; // filter states (transposed direct form II) of the two formants
    while (t < n) {
      const syllables = o.phraseMin + rng.int(o.phraseMax - o.phraseMin + 1);
      let pitch = base * rng.range(1, 1 + o.pitchVar);
      for (let s = 0; s < syllables && t < n; s++) {
        const dur = Math.floor(rng.range(o.sylMin, o.sylMax) * sr);
        const vowel = VOWELS[rng.int(VOWELS.length)];
        const c1 = biquadCoeffs('bandpass', vowel[0] * fScale * rng.range(0.9, 1.1), 4.5, 0, sr);
        const c2 = biquadCoeffs('bandpass', vowel[1] * fScale * rng.range(0.9, 1.1), 7, 0, sr);
        const amp = rng.range(0.45, 1) * voiceGain;
        const p0 = pitch;
        pitch = clamp(pitch * rng.range(1 - o.pitchVar * 0.5, 1 + o.pitchVar * 0.35), base * 0.8, base * (1.3 + o.pitchVar));
        const p1 = pitch;
        const voiced = Math.floor(dur * rng.range(0.68, 0.92));
        const end = Math.min(n, t + dur);
        for (let i = t; i < end; i++) {
          const k = i - t;
          let env = 0;
          if (k < voiced) {
            env = 1;
            if (k < ramp) env = 0.5 - 0.5 * Math.cos(Math.PI * k / ramp);
            if (voiced - k < ramp) env *= 0.5 - 0.5 * Math.cos(Math.PI * (voiced - k) / ramp);
          }
          phase += (p0 + (p1 - p0) * k / dur) / sr;
          if (phase >= 1) phase -= 1;
          // glottal pulse: open for 42 % of the period (minus its mean)
          const x = (phase < 0.42 ? 0.5 - 0.5 * Math.cos(TAU * phase / 0.42) : 0) - 0.21;
          const y1 = c1[0] * x + a1;
          a1 = c1[1] * x - c1[3] * y1 + a2;
          a2 = c1[2] * x - c1[4] * y1;
          const y2 = c2[0] * x + b1;
          b1 = c2[1] * x - c2[3] * y2 + b2;
          b2 = c2[2] * x - c2[4] * y2;
          out[i] += (y1 + 0.7 * y2) * env * amp;
        }
        t += dur;
      }
      t += Math.floor(rng.range(o.pauseMin, o.pauseMax) * sr);
    }
  }
  const loop = crossfadeLoop(out, extra);
  filter(loop, 'highpass', 110, 0.707, sr, { circular: true });
  settle([loop], 0.1, 0.9);
  return loop;
}

/**
 * Glasses touching: a few inharmonic partials with a quick decay, sometimes struck twice.
 * @param {number} sr @param {import('./rng.js').Rng} rng @param {number} count
 * @returns {Float32Array[]} mono one-shots, peak 0.9
 */
export function makeClinks(sr, rng, count) {
  const list = [];
  for (let v = 0; v < count; v++) {
    const n = Math.floor(sr * 0.55);
    const out = new Float32Array(n);
    const f1 = rng.range(1900, 3100);
    const ratios = [1, rng.range(1.58, 1.72), rng.range(2.4, 2.75), rng.range(3.6, 4.1)];
    const amps = [1, 0.6, 0.35, 0.14];
    const taus = [0.085, 0.055, 0.036, 0.022];
    const stretch = rng.range(0.8, 1.4);
    const strike = (pos, a) => {
      for (let k = 0; k < 4; k++) {
        if (f1 * ratios[k] < sr * 0.45) addPing(out, pos, a * amps[k], f1 * ratios[k], taus[k] * stretch, sr, false);
      }
    };
    strike(0, 1);
    if (rng.chance(0.5)) strike(Math.floor(sr * rng.range(0.06, 0.12)), rng.range(0.3, 0.6));
    filter(out, 'highpass', 900, 0.707, sr);
    normalizePeak(out, 0.9);
    fadeEdges(out, 0, Math.floor(n * 0.2));
    list.push(out);
  }
  return list;
}

/**
 * Tiny electrical crackles for the neon signs: 2-6 sparks within a few milliseconds.
 * @param {number} sr @param {import('./rng.js').Rng} rng @param {number} count
 * @returns {Float32Array[]} mono one-shots, peak 0.9
 */
export function makeCrackles(sr, rng, count) {
  const list = [];
  for (let v = 0; v < count; v++) {
    const n = Math.floor(sr * 0.07);
    const out = new Float32Array(n);
    const sparks = 2 + rng.int(5);
    let t = 0;
    for (let s = 0; s < sparks; s++) {
      addPing(out, Math.floor(t * sr), (rng.chance(0.5) ? 1 : -1) * rng.range(0.3, 1), rng.logRange(2500, 6200), rng.range(0.00012, 0.0004), sr, false);
      t += rng.range(0.001, 0.008);
    }
    filter(out, 'lowpass', 7000, 0.707, sr);
    filter(out, 'highpass', 1200, 0.707, sr);
    normalizePeak(out, 0.9);
    fadeEdges(out, 0, Math.floor(n * 0.3));
    list.push(out);
  }
  return list;
}

/**
 * A loose air-conditioner grille: a train of small metallic ticks (about 19 per second, irregular) that comes
 * and goes. Seamless mono loop.
 * @param {number} sr @param {number} seconds @param {import('./rng.js').Rng} rng
 * @returns {Float32Array}
 */
export function makeRattle(sr, seconds, rng) {
  const n = Math.floor(sr * seconds);
  const out = new Float32Array(n);
  const f1 = rng.range(740, 820), f2 = rng.range(1560, 1740), f3 = rng.range(2700, 3000);
  let t = 0;
  while (t < seconds) {
    const pos = Math.floor(t * sr);
    const swell = Math.pow(0.5 - 0.5 * Math.cos(TAU * (t / seconds) * 2), 1.5);
    if (!rng.chance(0.2)) {
      const a = (0.35 + 0.65 * rng()) * (0.25 + 0.75 * swell);
      addPing(out, pos, a, f1 * rng.range(0.98, 1.02), 0.009, sr, true);
      addPing(out, pos, a * 0.7, f2 * rng.range(0.98, 1.02), 0.006, sr, true);
      addPing(out, pos, a * 0.4, f3 * rng.range(0.98, 1.02), 0.003, sr, true);
    }
    t += (1 / 19) * rng.range(0.85, 1.15);
  }
  filter(out, 'highpass', 300, 0.707, sr, { circular: true });
  settle([out], 0.1, 0.9);
  return out;
}

/**
 * Wheels of a train over the rail joints: "da-dum ... da-dum". One seamless mono loop of two bogies.
 * @param {number} sr @param {import('./rng.js').Rng} rng
 * @returns {Float32Array}
 */
export function makeClack(sr, rng) {
  const period = 0.62;
  const n = Math.floor(sr * period * 2);
  const out = new Float32Array(n);
  for (let p = 0; p < 2; p++) {
    for (let h = 0; h < 2; h++) {
      const pos = Math.floor((p * period + h * 0.105 + rng.range(0, 0.004)) * sr);
      const a = (p === 0 ? 1 : 0.8) * (h === 0 ? 1 : 0.85);
      addPing(out, pos, a, rng.range(78, 88), 0.045, sr, true);
      addPing(out, pos, a * 0.5, rng.range(225, 255), 0.018, sr, true);
      addPing(out, pos, a * 0.22, rng.range(570, 650), 0.007, sr, true);
    }
  }
  filter(out, 'highpass', 40, 0.707, sr, { circular: true });
  normalizePeak(out, 0.9);
  return out;
}

/**
 * Impulse response of a long, dark, diffuse space (wet street between facades): a few early reflections and an
 * exponentially decaying noise tail whose highs die faster than its lows. Unit energy per channel, so a
 * ConvolverNode with normalize = false keeps the level of what it is fed.
 * @param {number} sr @param {number} seconds  length of the tail (60 dB decay of the low band)
 * @param {import('./rng.js').Rng} rng
 * @returns {Float32Array[]} [left, right]
 */
export function makeImpulseResponse(sr, seconds, rng) {
  const n = Math.floor(sr * seconds);
  const chans = [];
  const build = Math.floor(sr * 0.035);
  for (let c = 0; c < 2; c++) {
    // pink noise (equal energy per octave) keeps the tail warm instead of hissy
    const noise = pinkNoise(n, rng);
    const low = noise.slice();
    filter(low, 'lowpass', 500, 0.707, sr);
    const high = noise.slice();
    filter(high, 'highpass', 3000, 0.707, sr);
    const out = new Float32Array(n);
    const kLow = -3 / (seconds * 1.0), kMid = -3 / (seconds * 0.82), kHigh = -3 / (seconds * 0.4);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const mid = noise[i] - low[i] - high[i];
      let v = low[i] * 0.9 * Math.pow(10, kLow * t) + mid * Math.pow(10, kMid * t) + high[i] * 0.8 * Math.pow(10, kHigh * t);
      if (i < build) v *= (i / build) * (i / build);
      out[i] = v;
    }
    // early reflections (3-sample bumps so they are not needle-bright)
    for (let k = 0; k < 9; k++) {
      const t = rng.range(0.005, 0.09);
      const pos = Math.floor(t * sr);
      const a = (rng.chance(0.5) ? 1 : -1) * rng.range(0.5, 1) * (1 - t / 0.13) * 0.35;
      out[pos] += a * 0.5; out[pos + 1] += a; out[pos + 2] += a * 0.5;
    }
    filter(out, 'highpass', 140, 0.707, sr);
    filter(out, 'lowpass', 6500, 0.707, sr);
    fadeEdges(out, 0, Math.floor(n * 0.12));
    chans.push(out);
  }
  let e = 0;
  for (const ch of chans) for (let i = 0; i < n; i++) e += ch[i] * ch[i];
  const k = 1 / Math.sqrt(e / 2);
  for (const ch of chans) for (let i = 0; i < n; i++) ch[i] *= k;
  return chans;
}
