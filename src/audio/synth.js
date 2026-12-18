// AZAHAR audio - SYNTH: small offline synthesis kit in plain JS (no AudioContext). The sample bank (bank.js) and the
// drum kit of the score are built with it at load time; the game then only plays the buffers back (cheap at run time).
//
//   const S = createSynth(48000, rng);
//   const x = S.noise(0.3);                         // a signal is a Float32Array
//   S.env(x, 0.001, 0.05);                          // attack / exponential decay (tau) in place
//   S.lp(x, 2000); S.hp(x, 200); S.bp(x, 900, 2);   // biquads in place
//   const y = S.sweep(0.5, 120, 40, 0.3);           // a sine gliding 120 -> 40 Hz in 0.3 s
//   S.mix(out, y, 0.01, 0.8);                       // add y into out at 10 ms, gain 0.8
//
// Everything is deterministic for a given rng.

import { filter, TAU } from './dsp.js';

/**
 * @param {number} sr  sample rate
 * @param {import('./rng.js').Rng} rng
 */
export function createSynth(sr, rng) {
  const N = (sec) => Math.max(1, Math.round(sec * sr));
  const S = {
    sr,
    rng,
    N,
    /** silence */
    zeros(sec) { return new Float32Array(N(sec)); },
    /** white noise */
    noise(sec, amp = 1) {
      const o = new Float32Array(N(sec));
      for (let i = 0; i < o.length; i++) o[i] = (rng() * 2 - 1) * amp;
      return o;
    },
    /** pink-ish noise (Paul Kellet's economy filter) */
    pink(sec, amp = 1) {
      const o = new Float32Array(N(sec));
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < o.length; i++) {
        const w = rng() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913;
        o[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2 * amp;
      }
      return o;
    },
    /** brown noise (leaky integrator) */
    brown(sec, amp = 1) {
      const o = new Float32Array(N(sec));
      let y = 0;
      for (let i = 0; i < o.length; i++) { y = y * 0.996 + (rng() * 2 - 1) * 0.06; o[i] = y * 3.2 * amp; }
      return o;
    },
    /** sparse crackle: random impulses of random sign, `rate` per second */
    dust(sec, rate, amp = 1) {
      const o = new Float32Array(N(sec)), p = rate / sr;
      for (let i = 0; i < o.length; i++) if (rng() < p) o[i] = (rng() * 2 - 1) * amp;
      return o;
    },
    /**
     * An oscillator with an exponential glide f0 -> f1 over `glide` s. type: sine | tri | saw | square.
     * (naive shapes, band-limited by a gentle soft edge: fine for effects; the score uses Web Audio oscillators)
     */
    sweep(sec, f0, f1 = f0, glide = sec, type = 'sine', phase0 = 0) {
      const o = new Float32Array(N(sec));
      let ph = phase0;
      const g = Math.max(1, N(glide));
      for (let i = 0; i < o.length; i++) {
        const k = Math.min(1, i / g);
        const f = f0 * Math.pow(f1 / f0, k);
        ph += f / sr;
        ph -= Math.floor(ph);
        if (type === 'sine') o[i] = Math.sin(TAU * ph);
        else if (type === 'tri') o[i] = 1 - 4 * Math.abs(ph - 0.5);
        else if (type === 'saw') o[i] = 2 * ph - 1;
        else o[i] = ph < 0.5 ? 1 : -1;
      }
      return o;
    },
    /** A sine whose frequency follows fn(t) (Hz), t in seconds. */
    fmod(sec, fn) {
      const o = new Float32Array(N(sec));
      let ph = 0;
      for (let i = 0; i < o.length; i++) { ph += fn(i / sr) / sr; o[i] = Math.sin(TAU * ph); }
      return o;
    },
    /**
     * Modal synthesis: a sum of decaying sines (partials [freq, amp, tau]); the sound of struck metal, glass, wood.
     * jitter detunes every partial a little (a different object each call).
     */
    modes(sec, partials, jitter = 0.02) {
      const o = new Float32Array(N(sec));
      for (const [f, a, tau] of partials) {
        const ff = f * (1 + (rng() * 2 - 1) * jitter);
        if (ff >= sr * 0.48) continue;
        const w = TAU * ff / sr, r = Math.exp(-1 / (tau * sr)), c = 2 * r * Math.cos(w), r2 = r * r;
        let y1 = 0, y2 = 0;
        const len = Math.min(o.length, Math.ceil(tau * sr * 8));
        // impulse response of a two-pole resonator, started with a sine phase (no click)
        y1 = a * Math.sin(w);
        o[0] += 0;
        for (let i = 1; i < len; i++) { o[i] += y1; const y = c * y1 - r2 * y2; y2 = y1; y1 = y; }
      }
      return o;
    },
    /** attack (linear, s) then exponential decay with time constant tau (s), in place; hold before the decay */
    env(x, attack, tau, hold = 0) {
      const a = N(attack), h = N(hold), k = Math.exp(-1 / (tau * sr));
      let g = 1;
      for (let i = 0; i < x.length; i++) {
        if (i < a) x[i] *= i / a;
        else if (i < a + h) { /* hold */ } else { g *= k; x[i] *= g; }
      }
      return x;
    },
    /** piecewise-linear envelope: points [[t, v], ...] (seconds), in place */
    shape(x, pts) {
      let j = 0;
      for (let i = 0; i < x.length; i++) {
        const t = i / sr;
        while (j < pts.length - 2 && t > pts[j + 1][0]) j++;
        const [t0, v0] = pts[j], [t1, v1] = pts[Math.min(j + 1, pts.length - 1)];
        const k = t1 > t0 ? Math.max(0, Math.min(1, (t - t0) / (t1 - t0))) : 1;
        x[i] *= t > pts[pts.length - 1][0] ? pts[pts.length - 1][1] : v0 + (v1 - v0) * k;
      }
      return x;
    },
    /** fade the last `sec` seconds out (and the first `fin` in), in place */
    fade(x, sec = 0.02, fin = 0) {
      const n = Math.min(x.length, N(sec)), m = Math.min(x.length, N(fin));
      for (let i = 0; i < n; i++) x[x.length - 1 - i] *= i / n;
      for (let i = 0; i < m; i++) x[i] *= i / m;
      return x;
    },
    lp(x, f, q = 0.707) { return filter(x, 'lowpass', f, q, sr); },
    hp(x, f, q = 0.707) { return filter(x, 'highpass', f, q, sr); },
    bp(x, f, q = 1) { return filter(x, 'bandpass', f, q, sr); },
    peak(x, f, q, db) { return filter(x, 'peaking', f, q, sr, { gainDb: db }); },
    /**
     * Time-varying state-variable filter (Chamberlin, 2x oversampled): fc(t) in Hz, mode lp | bp | hp, in place.
     * Whooshes, wah-like sweeps, wind.
     */
    svf(x, fc, q = 0.7, mode = 'lp') {
      let low = 0, band = 0;
      const damp = 1 / Math.max(0.5, q);
      for (let i = 0; i < x.length; i++) {
        const f = 2 * Math.sin(Math.PI * Math.min(sr * 0.2, Math.max(10, fc(i / sr))) / (2 * sr));
        let out = 0;
        for (let k = 0; k < 2; k++) {
          low += f * band;
          const high = x[i] - low - damp * band;
          band += f * high;
          out = mode === 'lp' ? low : mode === 'bp' ? band : high;
        }
        x[i] = out;
      }
      return x;
    },
    /** soft saturation, in place (drive > 1 = more) */
    sat(x, drive = 2) {
      const k = 1 / Math.tanh(drive);
      for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * drive) * k;
      return x;
    },
    /** bit and rate crush (lo-fi speakers, arcade), in place */
    crush(x, bits = 8, hold = 2) {
      const q = Math.pow(2, bits - 1);
      let v = 0;
      for (let i = 0; i < x.length; i++) { if (i % hold === 0) v = Math.round(x[i] * q) / q; x[i] = v; }
      return x;
    },
    /** multiply in place by another signal (ring modulation / amplitude modulation) */
    mul(x, y) { for (let i = 0; i < x.length && i < y.length; i++) x[i] *= y[i]; return x; },
    /** x * k in place */
    gain(x, k) { for (let i = 0; i < x.length; i++) x[i] *= k; return x; },
    /** add src into dst at `at` seconds with gain g (clipped to dst) */
    mix(dst, src, at = 0, g = 1) {
      const o = N(at);
      const n = Math.min(src.length, dst.length - o);
      for (let i = 0; i < n; i++) dst[o + i] += src[i] * g;
      return dst;
    },
    /** a short feedback comb / slap echo, in place (tube, alley, metal box) */
    comb(x, delay, fb, mixWet = 0.5) {
      const d = Math.max(1, N(delay)), buf = new Float32Array(d);
      let j = 0;
      for (let i = 0; i < x.length; i++) {
        const y = buf[j];
        buf[j] = x[i] + y * fb;
        x[i] = x[i] + y * mixWet;
        j = (j + 1) % d;
      }
      return x;
    },
    /** scale so that the peak is p */
    norm(x, p = 0.9) {
      let m = 0;
      for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > m) m = a; }
      if (m > 0) S.gain(x, p / m);
      return x;
    },
    /** remove the DC offset (one-pole high-pass at ~8 Hz), in place */
    dc(x) {
      const r = 1 - TAU * 8 / sr;
      let px = 0, py = 0;
      for (let i = 0; i < x.length; i++) { const y = x[i] - px + r * py; px = x[i]; py = y; x[i] = y; }
      return x;
    },
    /** `count` grains made by make(i) scattered over `spread` seconds (density falling as 1/(1+t*k)) into dst */
    scatter(dst, count, spread, make, at = 0, bunch = 2) {
      for (let i = 0; i < count; i++) {
        const u = rng();
        const t = at + spread * Math.pow(u, bunch);
        S.mix(dst, make(i, t), t, 1);
      }
      return dst;
    },
    /** stereo pair from a mono signal by two short decorrelating all-pass-ish delays */
    widen(x, ms = 9) {
      const d = N(ms / 1000), l = new Float32Array(x.length), r = new Float32Array(x.length);
      for (let i = 0; i < x.length; i++) {
        const a = x[i], b = i >= d ? x[i - d] : 0;
        l[i] = a * 0.8 + b * 0.25;
        r[i] = a * 0.8 - b * 0.25;
      }
      return [l, r];
    },
  };
  return S;
}
