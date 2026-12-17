// AZAHAR audio - pure signal-processing helpers working on plain Float32Arrays (no Web Audio here).
// They are used to pre-compute every buffer of the game at load time: noise, textures, plucked strings,
// the reverb impulse response. All randomness comes from a seeded Rng (see rng.js).

export const TAU = Math.PI * 2;

/** @param {number} x @param {number} a @param {number} b @returns {number} x limited to [a, b] */
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

/** @param {number} a @param {number} b @param {number} t @returns {number} linear interpolation */
export const lerp = (a, b, t) => a + (b - a) * t;

/** Exponential interpolation between two positive values (for frequencies). */
export const xerp = (a, b, t) => a * Math.pow(b / a, t);

/** Hermite smoothstep of x between the edges a and b. */
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** @param {number} db @returns {number} linear amplitude */
export const dbToGain = (db) => Math.pow(10, db / 20);

/** @param {number} g linear amplitude @returns {number} decibels (floored at -240 dB) */
export const gainToDb = (g) => 20 * Math.log10(Math.max(g, 1e-12));

/** @param {number} m MIDI note number (69 = A4 = 440 Hz) @returns {number} frequency in Hz */
export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

/**
 * White noise, uniform in [-1, 1).
 * @param {number} n  samples
 * @param {import('./rng.js').Rng} rng
 * @returns {Float32Array}
 */
export function whiteNoise(n, rng) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = rng() * 2 - 1;
  return out;
}

/**
 * Pink (1/f) noise, roughly within [-1, 1] (Paul Kellet's filter bank).
 * @param {number} n
 * @param {import('./rng.js').Rng} rng
 * @returns {Float32Array}
 */
export function pinkNoise(n, rng) {
  const out = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  // warm the filter bank up so the first samples are already stationary
  for (let i = -4096; i < n; i++) {
    const w = rng() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856;
    b4 = 0.55 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.016898;
    const p = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
    b6 = w * 0.115926;
    if (i >= 0) out[i] = p * 0.11;
  }
  return out;
}

/**
 * Brown (1/f^2) noise without DC: a leaky integrator followed by a 20 Hz high-pass, peak-normalised to 1.
 * @param {number} n
 * @param {import('./rng.js').Rng} rng
 * @param {number} sampleRate
 * @returns {Float32Array}
 */
export function brownNoise(n, rng, sampleRate) {
  const out = new Float32Array(n);
  const leak = Math.exp(-TAU * 12 / sampleRate);
  let y = 0;
  for (let i = -8192; i < n; i++) {
    y = y * leak + (rng() * 2 - 1) * 0.05;
    if (i >= 0) out[i] = y;
  }
  biquad(out, biquadCoeffs('highpass', 20, 0.707, 0, sampleRate));
  normalizePeak(out, 1);
  return out;
}

/**
 * Normalised biquad coefficients [b0, b1, b2, a1, a2] (RBJ cookbook). Q is always LINEAR here
 * (unlike BiquadFilterNode, whose low/high-pass Q is in dB).
 * @param {'lowpass'|'highpass'|'bandpass'|'notch'|'peaking'|'lowshelf'|'highshelf'} type
 *        'bandpass' has 0 dB gain at the centre frequency
 * @param {number} freq    Hz
 * @param {number} q       linear Q (0.707 = Butterworth for low/high-pass); the shelf slope for shelves
 * @param {number} gainDb  only for peaking and shelves
 * @param {number} sampleRate
 * @returns {number[]}
 */
export function biquadCoeffs(type, freq, q, gainDb, sampleRate) {
  const w0 = TAU * clamp(freq, 1, sampleRate * 0.49) / sampleRate;
  const cs = Math.cos(w0);
  const sn = Math.sin(w0);
  const alpha = sn / (2 * q);
  const A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'lowpass':
      b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha;
      break;
    case 'highpass':
      b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha;
      break;
    case 'bandpass':
      b0 = alpha; b1 = 0; b2 = -alpha; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha;
      break;
    case 'notch':
      b0 = 1; b1 = -2 * cs; b2 = 1; a0 = 1 + alpha; a1 = -2 * cs; a2 = 1 - alpha;
      break;
    case 'peaking':
      b0 = 1 + alpha * A; b1 = -2 * cs; b2 = 1 - alpha * A; a0 = 1 + alpha / A; a1 = -2 * cs; a2 = 1 - alpha / A;
      break;
    case 'lowshelf': {
      const sq = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cs + sq); b1 = 2 * A * (A - 1 - (A + 1) * cs); b2 = A * (A + 1 - (A - 1) * cs - sq);
      a0 = A + 1 + (A - 1) * cs + sq; a1 = -2 * (A - 1 + (A + 1) * cs); a2 = A + 1 + (A - 1) * cs - sq;
      break;
    }
    case 'highshelf': {
      const sq = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cs + sq); b1 = -2 * A * (A - 1 + (A + 1) * cs); b2 = A * (A + 1 + (A - 1) * cs - sq);
      a0 = A + 1 - (A - 1) * cs + sq; a1 = 2 * (A - 1 - (A + 1) * cs); a2 = A + 1 - (A - 1) * cs - sq;
      break;
    }
    default:
      throw new Error('biquadCoeffs: unknown type ' + type);
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

/**
 * Filters data in place with one biquad section (transposed direct form II).
 * @param {Float32Array} data
 * @param {number[]} c       coefficients from biquadCoeffs
 * @param {boolean} [circular]  true = warm the filter up on the END of the buffer first, so that a looping
 *                              buffer stays seamless after filtering
 * @returns {Float32Array} data
 */
export function biquad(data, c, circular) {
  const b0 = c[0], b1 = c[1], b2 = c[2], a1 = c[3], a2 = c[4];
  let z1 = 0, z2 = 0;
  const n = data.length;
  if (circular) {
    for (let i = Math.max(0, n - 8192); i < n; i++) {
      const x = data[i];
      const y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
    }
  }
  for (let i = 0; i < n; i++) {
    const x = data[i];
    const y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2;
    z2 = b2 * x - a2 * y;
    data[i] = y;
  }
  return data;
}

/**
 * Convenience: biquad(data, biquadCoeffs(...)).
 * @param {Float32Array} data
 * @param {'lowpass'|'highpass'|'bandpass'|'notch'|'peaking'|'lowshelf'|'highshelf'} type
 * @param {number} freq
 * @param {number} q
 * @param {number} sampleRate
 * @param {{gainDb?: number, circular?: boolean}} [o]
 * @returns {Float32Array} data
 */
export function filter(data, type, freq, q, sampleRate, o) {
  return biquad(data, biquadCoeffs(type, freq, q, (o && o.gainDb) || 0, sampleRate), !!(o && o.circular));
}

/** @param {Float32Array} data @returns {number} largest absolute sample */
export function peakOf(data) {
  let p = 0;
  for (let i = 0; i < data.length; i++) {
    const a = data[i] < 0 ? -data[i] : data[i];
    if (a > p) p = a;
  }
  return p;
}

/** @param {Float32Array} data @returns {number} root mean square */
export function rmsOf(data) {
  let s = 0;
  for (let i = 0; i < data.length; i++) s += data[i] * data[i];
  return Math.sqrt(s / Math.max(1, data.length));
}

/**
 * Scales data in place so that its largest absolute sample equals peak.
 * @param {Float32Array} data @param {number} peak @returns {Float32Array} data
 */
export function normalizePeak(data, peak) {
  const p = peakOf(data);
  if (p > 0) scale(data, peak / p);
  return data;
}

/**
 * Scales several channels by ONE common factor so that their joint RMS equals rms; if that would push the
 * peak above maxPeak the factor is reduced instead.
 * @param {Float32Array[]} channels @param {number} rms @param {number} [maxPeak]
 * @returns {Float32Array[]} channels
 */
export function normalizeRms(channels, rms, maxPeak = 0.98) {
  let s = 0;
  let n = 0;
  let p = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i];
    n += ch.length;
    p = Math.max(p, peakOf(ch));
  }
  const r = Math.sqrt(s / Math.max(1, n));
  if (r <= 0) return channels;
  let k = rms / r;
  if (p * k > maxPeak) k = maxPeak / p;
  for (const ch of channels) scale(ch, k);
  return channels;
}

/**
 * Normalises several channels to a joint RMS (one common factor) and then soft-limits the rare peaks that
 * stick out (tanh above 60 % of the ceiling), so the result has an exact level AND a bounded peak.
 * Use it for noisy textures whose loudest random event would otherwise decide the level.
 * @param {Float32Array[]} channels @param {number} rms @param {number} [ceiling]  largest |sample| allowed
 * @returns {Float32Array[]} channels
 */
export function settle(channels, rms, ceiling = 0.9) {
  let s = 0;
  let n = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) s += ch[i] * ch[i];
    n += ch.length;
  }
  const r = Math.sqrt(s / Math.max(1, n));
  if (r <= 0) return channels;
  const k = rms / r;
  const knee = ceiling * 0.6;
  const span = ceiling - knee;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i] * k;
      const a = x < 0 ? -x : x;
      ch[i] = a <= knee ? x : (x < 0 ? -1 : 1) * (knee + span * Math.tanh((a - knee) / span));
    }
  }
  return channels;
}

/** Multiplies data in place by k. @param {Float32Array} data @param {number} k @returns {Float32Array} data */
export function scale(data, k) {
  for (let i = 0; i < data.length; i++) data[i] *= k;
  return data;
}

/** Subtracts the mean in place. @param {Float32Array} data @returns {Float32Array} data */
export function removeDC(data) {
  let m = 0;
  for (let i = 0; i < data.length; i++) m += data[i];
  m /= Math.max(1, data.length);
  for (let i = 0; i < data.length; i++) data[i] -= m;
  return data;
}

/**
 * Raised-cosine fades at both ends, in place (lengths in samples).
 * @param {Float32Array} data @param {number} fadeIn @param {number} fadeOut @returns {Float32Array} data
 */
export function fadeEdges(data, fadeIn, fadeOut) {
  const n = data.length;
  fadeIn = Math.min(fadeIn | 0, n);
  fadeOut = Math.min(fadeOut | 0, n);
  for (let i = 0; i < fadeIn; i++) data[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fadeIn);
  for (let i = 0; i < fadeOut; i++) data[n - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fadeOut);
  return data;
}

/**
 * Turns a stationary texture into a seamless loop: the last `overlap` samples are cross-faded (equal power)
 * into the first ones and cut off. Returns a NEW array of length data.length - overlap.
 * @param {Float32Array} data @param {number} overlap  samples @returns {Float32Array}
 */
export function crossfadeLoop(data, overlap) {
  overlap = Math.min(overlap | 0, data.length >> 1);
  const n = data.length - overlap;
  const out = data.slice(0, n);
  for (let i = 0; i < overlap; i++) {
    const t = (i + 0.5) / overlap;
    const a = Math.sin(t * Math.PI * 0.5);
    const b = Math.cos(t * Math.PI * 0.5);
    out[i] = data[i] * a + data[n + i] * b;
  }
  return out;
}

/**
 * Adds a decaying sinusoid  amp * exp(-t / tau) * sin(2 pi freq t)  to out, starting at sample pos
 * (two-pole resonator recurrence: 2 multiplications per sample). It starts at zero, so it never clicks.
 * @param {Float32Array} out
 * @param {number} pos      first sample
 * @param {number} amp
 * @param {number} freq     Hz
 * @param {number} tau      decay time constant, seconds
 * @param {number} sampleRate
 * @param {boolean} [wrap]  true = write circularly (for loops); false = stop at the end of out
 */
export function addPing(out, pos, amp, freq, tau, sampleRate, wrap) {
  const n = out.length;
  const w = TAU * freq / sampleRate;
  const r = Math.exp(-1 / (tau * sampleRate));
  const c = 2 * r * Math.cos(w);
  const r2 = r * r;
  const len = Math.min(n, Math.ceil(tau * sampleRate * 7.5));
  let ya = 0;
  let yb = amp * r * Math.sin(w);
  let i = pos | 0;
  for (let k = 1; k < len; k++) {
    i++;
    if (i >= n) {
      if (!wrap) return;
      i -= n;
    }
    out[i] += yb;
    const yc = c * yb - r2 * ya;
    ya = yb;
    yb = yc;
  }
}

/**
 * Adds a "water bubble": a sinusoid whose frequency glides exponentially from f0 to f1 while it decays,
 * with a short raised-cosine attack.
 * @param {Float32Array} out
 * @param {number} pos
 * @param {number} amp
 * @param {number} f0       start frequency, Hz
 * @param {number} f1       frequency reached after `glide` seconds
 * @param {number} glide    seconds
 * @param {number} tau      decay time constant, seconds
 * @param {number} attack   seconds
 * @param {number} sampleRate
 * @param {boolean} [wrap]
 */
export function addChirp(out, pos, amp, f0, f1, glide, tau, attack, sampleRate, wrap) {
  const n = out.length;
  const len = Math.min(n, Math.ceil((attack + tau * 7.5) * sampleRate));
  const att = Math.max(1, attack * sampleRate);
  const growth = Math.pow(f1 / f0, 1 / (glide * sampleRate));
  const fMax = Math.max(f0, f1);
  const fMin = Math.min(f0, f1);
  const decay = Math.exp(-1 / (tau * sampleRate));
  let f = f0;
  let phase = 0;
  let env = 1;
  let i = pos | 0;
  for (let k = 0; k < len; k++) {
    const a = k < att ? 0.5 - 0.5 * Math.cos(Math.PI * k / att) : 1;
    out[i] += amp * a * env * Math.sin(phase);
    phase += TAU * f / sampleRate;
    f *= growth;
    if (f > fMax) f = fMax;
    else if (f < fMin) f = fMin;
    if (k >= att) env *= decay;
    i++;
    if (i >= n) {
      if (!wrap) return;
      i -= n;
    }
  }
}

/**
 * Constant-power pan gains.
 * @param {number} pan  -1 (left) .. 1 (right)
 * @returns {[number, number]} [left, right]
 */
export function panGains(pan) {
  const a = (clamp(pan, -1, 1) + 1) * Math.PI * 0.25;
  return [Math.cos(a), Math.sin(a)];
}

/**
 * A slowly wandering control curve: smooth random values in [lo, hi] changing about `rate` times per second
 * (cosine-interpolated random points). The curve is periodic over its length, so it can modulate loops.
 * @param {number} n            samples
 * @param {number} sampleRate
 * @param {number} rate         control points per second
 * @param {number} lo
 * @param {number} hi
 * @param {import('./rng.js').Rng} rng
 * @returns {Float32Array}
 */
export function wander(n, sampleRate, rate, lo, hi, rng) {
  const points = Math.max(2, Math.round(n / sampleRate * rate));
  const vals = new Float32Array(points);
  for (let i = 0; i < points; i++) vals[i] = lo + (hi - lo) * rng();
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i / n * points;
    const k = Math.floor(x);
    const t = 0.5 - 0.5 * Math.cos(Math.PI * (x - k));
    out[i] = vals[k % points] * (1 - t) + vals[(k + 1) % points] * t;
  }
  return out;
}
