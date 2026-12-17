// AZAHAR audio - a plucked nylon string, computed in plain JS (no samples): extended Karplus-Strong string loop
// (tuned with an all-pass fractional delay, damped with a one-pole low-pass designed from the decay times we
// want) driven by a soft pluck pulse, followed by a few guitar-body resonances. The engine pre-renders one
// buffer per pitch at load time and plays them with AudioBufferSourceNodes.

import { TAU, clamp, biquadCoeffs, biquad, normalizePeak, fadeEdges } from './dsp.js';

/**
 * @typedef {Object} PluckOptions
 * @property {number} sampleRate   rate of the returned buffer (may be lower than the context rate)
 * @property {number} freq         fundamental, Hz
 * @property {import('./rng.js').Rng} rng
 * @property {number} [seconds]    buffer length (default: about 0.8 x the 60 dB decay time, 1 .. 3.6 s)
 * @property {number} [t60]        60 dB decay time of the fundamental, s (default: longer for low notes)
 * @property {number} [t60High]    60 dB decay time at 3 kHz, s (default 0.38 wound strings / 0.28 trebles)
 * @property {number} [pick]       plucking point as a fraction of the string length (default about 0.18)
 * @property {number} [noise]      amount of finger noise in the excitation, 0..1 (default 0.12)
 */

/** Guitar body: [centre Hz, Q, gain]. The air and top-plate modes give the warm "thump" of the attack. */
const BODY_MODES = [
  [103, 16, 0.85],
  [207, 13, 0.7],
  [271, 9, 0.22],
  [392, 11, 0.3],
  [548, 9, 0.2],
  [760, 7, 0.1],
];

/**
 * Renders one plucked nylon-string note.
 * @param {PluckOptions} o
 * @returns {Float32Array} mono buffer, peak 0.9, ending in a fade (never truncated abruptly)
 */
export function pluckNylon(o) {
  const sr = o.sampleRate;
  const f0 = o.freq;
  const rng = o.rng;
  const t60 = o.t60 || clamp(4.2 * Math.pow(110 / f0, 0.45), 1.3, 5);
  const t60High = o.t60High || (f0 < 180 ? 0.38 : 0.28);
  const seconds = o.seconds || clamp(t60 * 0.8, 1.0, 3.6);
  const n = Math.floor(seconds * sr);
  const out = new Float32Array(n);

  // ---- loop filter: H(z) = g (1 - a) / (1 - a z^-1). Per-period gains wanted at f0 and at fRef:
  const fRef = Math.min(3000, sr * 0.4);
  const gFund = Math.pow(10, -3 / (f0 * t60));
  const gRef = Math.pow(10, -3 / (f0 * t60High));
  const mag = (a, f) => (1 - a) / Math.sqrt(1 + a * a - 2 * a * Math.cos(TAU * f / sr));
  const wanted = Math.min(1, gRef / gFund);
  let lo = 0, hi = 0.995;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (mag(mid, fRef) / mag(mid, f0) > wanted) lo = mid; else hi = mid;
  }
  const a = (lo + hi) / 2;
  const g = Math.min(0.99999, gFund / mag(a, f0));

  // ---- tuning: delay line + all-pass fraction + phase delay of the loop filter = one period
  const w0 = TAU * f0 / sr;
  const lpDelay = Math.atan2(a * Math.sin(w0), 1 - a * Math.cos(w0)) / w0;
  const total = sr / f0 - lpDelay;
  const L = Math.max(2, Math.floor(total - 0.1));
  const frac = total - L; // 0.1 .. 1.1
  const C = (1 - frac) / (1 + frac);

  // ---- excitation: a soft pulse (the released string) + a little finger noise, low-passed,
  //      then combed by the plucking position (which also removes its DC).
  const pick = o.pick || 0.16 + 0.05 * rng();
  const pickDelay = Math.max(1, Math.round(pick * sr / f0));
  const noiseAmt = o.noise === undefined ? 0.12 : o.noise;
  const excLen = L + pickDelay + Math.ceil(sr * 0.004);
  const raw = new Float32Array(excLen);
  raw[0] = 1;
  const noiseLen = Math.min(excLen, Math.ceil(L * 0.8));
  for (let i = 0; i < noiseLen; i++) raw[i] += (rng() * 2 - 1) * noiseAmt * (1 - i / noiseLen);
  const k1 = 1 - Math.exp(-TAU * clamp(3 * f0, 400, 2000) / sr);
  const k2 = 1 - Math.exp(-TAU * Math.min(4500, sr * 0.4) / sr);
  let s1 = 0, s2 = 0;
  for (let i = 0; i < excLen; i++) {
    s1 += k1 * (raw[i] - s1);
    s2 += k2 * (s1 - s2);
    raw[i] = s2;
  }
  const exc = new Float32Array(excLen);
  for (let i = 0; i < excLen; i++) exc[i] = raw[i] - (i >= pickDelay ? raw[i - pickDelay] : 0);

  // ---- the string loop
  const dl = new Float32Array(L);
  let idx = 0, apX = 0, apY = 0, lp = 0;
  const oneMinusA = 1 - a;
  for (let i = 0; i < n; i++) {
    const x = dl[idx];
    const ap = C * x + apX - C * apY;
    apX = x;
    apY = ap;
    lp = oneMinusA * ap + a * lp;
    const v = (i < excLen ? exc[i] : 0) + g * lp;
    dl[idx] = v;
    if (++idx >= L) idx = 0;
    out[i] = v;
  }

  // ---- body: string + parallel resonances, then a mellow top end
  const body = new Float32Array(n);
  const tmp = new Float32Array(n);
  for (const [f, q, gain] of BODY_MODES) {
    if (f > sr * 0.45) continue;
    tmp.set(out);
    biquad(tmp, biquadCoeffs('bandpass', f, q, 0, sr));
    for (let i = 0; i < n; i++) body[i] += tmp[i] * gain;
  }
  for (let i = 0; i < n; i++) out[i] = out[i] * 0.8 + body[i];
  biquad(out, biquadCoeffs('highpass', 55, 0.707, 0, sr));
  const kTop = 1 - Math.exp(-TAU * Math.min(5200, sr * 0.42) / sr);
  let st = 0;
  for (let i = 0; i < n; i++) {
    st += kTop * (out[i] - st);
    out[i] = st;
  }
  normalizePeak(out, 0.9);
  fadeEdges(out, 0, Math.floor(n * 0.14));
  return out;
}
