// AZAHAR audio - DEV ONLY measurement helpers (not imported by the game): FFT, level statistics, band energies,
// pitch / onset / click detection and a canvas report (stereo waveform, RMS envelope, log-frequency spectrogram).
// Used by src/dev/audio_entry.js to LOOK at what the procedural audio engine renders offline.

/**
 * In-place radix-2 FFT.
 * @param {Float64Array|Float32Array} re  real part, length = power of two
 * @param {Float64Array|Float32Array} im  imaginary part, same length
 */
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const table = twiddles(len);
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const cr = table[2 * k];
        const ci = table[2 * k + 1];
        const a = i + k;
        const b = a + half;
        const vr = re[b] * cr - im[b] * ci;
        const vi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - vr; im[b] = im[a] - vi;
        re[a] += vr; im[a] += vi;
      }
    }
  }
}

const TWIDDLE_CACHE = new Map();
function twiddles(len) {
  let t = TWIDDLE_CACHE.get(len);
  if (!t) {
    t = new Float64Array(len);
    for (let k = 0; k < len / 2; k++) {
      t[2 * k] = Math.cos(-2 * Math.PI * k / len);
      t[2 * k + 1] = Math.sin(-2 * Math.PI * k / len);
    }
    TWIDDLE_CACHE.set(len, t);
  }
  return t;
}

const WINDOW_CACHE = new Map();
/** @param {number} n @returns {Float64Array} Hann window of n points */
export function hann(n) {
  let w = WINDOW_CACHE.get(n);
  if (!w) {
    w = new Float64Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n);
    WINDOW_CACHE.set(n, w);
  }
  return w;
}

/**
 * Power spectrum of one Hann-windowed frame, scaled so that a full-scale sine reads 1.0 (0 dBFS) at its peak bin.
 * @param {Float32Array} x      signal
 * @param {number} start        first sample of the frame (samples outside x count as zero)
 * @param {number} n            FFT size (power of two)
 * @param {Float64Array} out    receives n/2 power values
 * @param {{re: Float64Array, im: Float64Array}} [scratch]
 */
export function framePower(x, start, n, out, scratch) {
  const re = scratch ? scratch.re : new Float64Array(n);
  const im = scratch ? scratch.im : new Float64Array(n);
  const w = hann(n);
  for (let i = 0; i < n; i++) {
    const j = start + i;
    re[i] = j >= 0 && j < x.length ? x[j] * w[i] : 0;
    im[i] = 0;
  }
  fft(re, im);
  const k = 4 / n; // 2 / (n * coherent gain 0.5)
  for (let i = 0; i < n / 2; i++) out[i] = (re[i] * re[i] + im[i] * im[i]) * k * k;
}

const dB = (p) => 10 * Math.log10(Math.max(p, 1e-30));
const dBa = (a) => 20 * Math.log10(Math.max(a, 1e-15));

/** Frequency band edges (Hz) used for the band-energy report. */
export const BANDS = [0, 60, 150, 400, 1000, 2500, 6000, 12000, 24000];

/**
 * @typedef {Object} AudioStats
 * @property {number} seconds
 * @property {number} peak            largest absolute sample of both channels
 * @property {number} peakDb          dBFS
 * @property {number} rmsDb           long-term RMS of both channels, dBFS
 * @property {number} crestDb         peak / RMS
 * @property {number} dcLeft          mean of the left channel
 * @property {number} dcRight
 * @property {number} over098         number of samples with |x| > 0.98
 * @property {number[]} rmsBlocksDb   RMS of consecutive 0.5 s blocks, dBFS
 * @property {number} correlation     L/R correlation coefficient (1 = mono, 0 = fully decorrelated)
 * @property {number} centroidHz      spectral centroid of the long-term spectrum
 * @property {{lo: number, hi: number, db: number, share: number}[]} bands   RMS level (dBFS) and energy share per band
 * @property {number} below6kShare    share of the energy below 6 kHz
 * @property {Float64Array} spectrum  long-term average power spectrum (Welch, 8192-point frames)
 */

/**
 * Level and spectrum statistics of a stereo render.
 * @param {Float32Array} left @param {Float32Array} right @param {number} sampleRate
 * @param {{from?: number, to?: number}} [range]  seconds; statistics are computed over [from, to)
 * @returns {AudioStats}
 */
export function computeStats(left, right, sampleRate, range) {
  const i0 = Math.max(0, Math.floor(((range && range.from) || 0) * sampleRate));
  const i1 = Math.min(left.length, range && range.to ? Math.floor(range.to * sampleRate) : left.length);
  const n = Math.max(1, i1 - i0);
  let peak = 0, sl = 0, sr = 0, sll = 0, srr = 0, slr = 0, over = 0;
  for (let i = i0; i < i1; i++) {
    const l = left[i], r = right[i];
    const al = l < 0 ? -l : l, ar = r < 0 ? -r : r;
    if (al > peak) peak = al;
    if (ar > peak) peak = ar;
    if (al > 0.98) over++;
    if (ar > 0.98) over++;
    sl += l; sr += r; sll += l * l; srr += r * r; slr += l * r;
  }
  const rms = Math.sqrt((sll + srr) / (2 * n));
  const block = Math.floor(sampleRate * 0.5);
  const rmsBlocksDb = [];
  for (let b = i0; b + block <= i1; b += block) {
    let s = 0;
    for (let i = b; i < b + block; i++) s += left[i] * left[i] + right[i] * right[i];
    rmsBlocksDb.push(+dBa(Math.sqrt(s / (2 * block))).toFixed(1));
  }
  // Welch spectrum
  const N = 8192;
  const spec = new Float64Array(N / 2);
  const tmp = new Float64Array(N / 2);
  const scratch = { re: new Float64Array(N), im: new Float64Array(N) };
  let frames = 0;
  const hop = Math.max(N / 2, Math.floor((n - N) / 400));
  for (let s = i0; s + N <= i1; s += hop) {
    framePower(left, s, N, tmp, scratch);
    for (let i = 0; i < N / 2; i++) spec[i] += tmp[i];
    framePower(right, s, N, tmp, scratch);
    for (let i = 0; i < N / 2; i++) spec[i] += tmp[i];
    frames += 2;
  }
  if (frames) for (let i = 0; i < N / 2; i++) spec[i] /= frames;
  // framePower reads 1.0 for a full-scale sine (mean square 0.5) concentrated in ~1.5 bins (Hann ENBW)
  const toMeanSquare = 0.5 / 1.5;
  let total = 0, cen = 0;
  for (let i = 1; i < N / 2; i++) { total += spec[i]; cen += spec[i] * i * sampleRate / N; }
  const bands = [];
  let below6k = 0;
  for (let b = 0; b + 1 < BANDS.length; b++) {
    const lo = BANDS[b], hi = Math.min(BANDS[b + 1], sampleRate / 2);
    let e = 0;
    for (let i = Math.max(1, Math.ceil(lo * N / sampleRate)); i < Math.min(N / 2, Math.ceil(hi * N / sampleRate)); i++) e += spec[i];
    if (hi <= 6000) below6k += e;
    bands.push({ lo, hi, db: +dB(e * toMeanSquare).toFixed(1), share: total > 0 ? e / total : 0 });
  }
  return {
    seconds: n / sampleRate,
    peak,
    peakDb: dBa(peak),
    rmsDb: dBa(rms),
    crestDb: dBa(peak) - dBa(rms),
    dcLeft: sl / n,
    dcRight: sr / n,
    over098: over,
    rmsBlocksDb,
    correlation: sll > 0 && srr > 0 ? slr / Math.sqrt(sll * srr) : 1,
    centroidHz: total > 0 ? cen / total : 0,
    bands,
    below6kShare: total > 0 ? below6k / total : 1,
    spectrum: spec,
  };
}

/**
 * One-line + table text summary of the statistics (for console.log).
 * @param {AudioStats} s @param {string} [label] @returns {string}
 */
export function formatStats(s, label) {
  const f = (x, d = 1) => (x >= 0 ? '+' : '') + x.toFixed(d);
  const lines = [];
  lines.push(`STATS ${label || ''} dur=${s.seconds.toFixed(1)}s peak=${f(s.peakDb)}dBFS rms=${f(s.rmsDb)}dBFS crest=${s.crestDb.toFixed(1)}dB ` +
    `dc=${s.dcLeft.toExponential(1)}/${s.dcRight.toExponential(1)} over0.98=${s.over098} corrLR=${s.correlation.toFixed(2)} ` +
    `centroid=${Math.round(s.centroidHz)}Hz below6k=${(s.below6kShare * 100).toFixed(1)}%`);
  lines.push('BANDS ' + s.bands.map((b) => `${b.lo}-${b.hi}Hz:${f(b.db)}dB(${(b.share * 100).toFixed(1)}%)`).join('  '));
  lines.push('RMS/0.5s ' + s.rmsBlocksDb.map((v) => v.toFixed(0)).join(' '));
  return lines.join('\n');
}

/**
 * Fundamental frequency of a (mostly) periodic excerpt, by the normalised square difference function
 * (McLeod) with parabolic interpolation.
 * @param {Float32Array} x
 * @param {number} sampleRate
 * @param {number} t0        excerpt start, seconds
 * @param {number} dur       excerpt length, seconds
 * @param {number} fMin      lowest candidate, Hz
 * @param {number} fMax      highest candidate, Hz
 * @returns {{freq: number, clarity: number}} freq = 0 when nothing periodic was found
 */
export function estimateF0(x, sampleRate, t0, dur, fMin, fMax) {
  const start = Math.max(0, Math.floor(t0 * sampleRate));
  const tauMax = Math.min(Math.floor(sampleRate / fMin), Math.floor(dur * sampleRate / 2));
  const tauMin = Math.max(2, Math.floor(sampleRate / fMax));
  const len = Math.min(Math.floor(dur * sampleRate), x.length - start) - tauMax;
  if (len < 64) return { freq: 0, clarity: 0 };
  const nsdf = new Float64Array(tauMax + 2);
  for (let tau = tauMin - 1; tau <= tauMax + 1; tau++) {
    let acf = 0, m = 0;
    for (let i = start; i < start + len; i++) {
      const a = x[i], b = x[i + tau];
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[tau] = m > 0 ? 2 * acf / m : 0;
  }
  let best = 0;
  const peaks = [];
  for (let tau = tauMin; tau <= tauMax; tau++) {
    if (nsdf[tau] > 0 && nsdf[tau] >= nsdf[tau - 1] && nsdf[tau] > nsdf[tau + 1]) {
      peaks.push(tau);
      if (nsdf[tau] > best) best = nsdf[tau];
    }
  }
  if (!peaks.length || best < 0.3) return { freq: 0, clarity: best };
  let pick = peaks[0];
  for (const tau of peaks) {
    if (nsdf[tau] >= best * 0.92) { pick = tau; break; }
  }
  const a = nsdf[pick - 1], b = nsdf[pick], c = nsdf[pick + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? 0.5 * (a - c) / denom : 0;
  return { freq: sampleRate / (pick + shift), clarity: b };
}

/**
 * Note onsets by positive spectral flux (1024-point frames, hop 128), with an adaptive threshold.
 * @param {Float32Array} x @param {number} sampleRate
 * @param {{sensitivity?: number, minGap?: number, fLo?: number, fHi?: number}} [o]
 *        sensitivity = threshold over the local median (default 3); minGap = seconds between onsets (0.07)
 * @returns {number[]} onset times in seconds
 */
export function detectOnsets(x, sampleRate, o = {}) {
  const N = 1024, hop = 128;
  const frames = Math.max(0, Math.floor((x.length - N) / hop));
  const flux = new Float64Array(frames);
  const prev = new Float64Array(N / 2);
  const cur = new Float64Array(N / 2);
  const scratch = { re: new Float64Array(N), im: new Float64Array(N) };
  const k0 = Math.max(1, Math.floor((o.fLo || 60) * N / sampleRate));
  const k1 = Math.min(N / 2, Math.ceil((o.fHi || 8000) * N / sampleRate));
  for (let f = 0; f < frames; f++) {
    framePower(x, f * hop, N, cur, scratch);
    let s = 0;
    for (let k = k0; k < k1; k++) {
      const m = Math.sqrt(cur[k]);
      const d = m - prev[k];
      if (d > 0) s += d;
      prev[k] = m;
    }
    flux[f] = s;
  }
  const onsets = [];
  const W = 40;
  const sens = o.sensitivity || 3;
  const minGap = Math.round((o.minGap || 0.07) * sampleRate / hop);
  let last = -1e9;
  let floor = 0;
  for (let f = 0; f < frames; f++) floor = Math.max(floor, flux[f]);
  floor *= 0.02;
  for (let f = 2; f < frames - 2; f++) {
    if (flux[f] < flux[f - 1] || flux[f] < flux[f + 1]) continue;
    const a = Math.max(0, f - W), b = Math.min(frames, f + W);
    const win = Array.from(flux.subarray(a, b)).sort((p, q) => p - q);
    const med = win[win.length >> 1];
    if (flux[f] > med * sens + floor && f - last >= minGap) {
      // the flux peaks when the attack is in the middle of the Hann window
      onsets.push((f * hop + N / 2) / sampleRate);
      last = f;
    }
  }
  return onsets;
}

/**
 * Looks for clicks: very short broadband spikes that stand far above their surroundings. Works on the second
 * difference of the signal (strong high-pass) in 2.7 ms frames.
 * @param {Float32Array} x @param {number} sampleRate
 * @param {{ratioDb?: number, floorDb?: number}} [o]  spike must exceed the local median by ratioDb (default 24)
 * @returns {{t: number, db: number, overDb: number}[]} strongest first
 */
export function detectClicks(x, sampleRate, o = {}) {
  const F = 128;
  const frames = Math.floor((x.length - 2) / F);
  const e = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * F + 2; i < f * F + F + 2; i++) {
      const d = x[i] - 2 * x[i - 1] + x[i - 2];
      s += d * d;
    }
    e[f] = s / F;
  }
  const ratio = Math.pow(10, (o.ratioDb || 24) / 10);
  const floor = Math.pow(10, (o.floorDb || -96) / 10);
  const out = [];
  const W = 60;
  for (let f = 0; f < frames; f++) {
    if (e[f] < floor) continue;
    const a = Math.max(0, f - W), b = Math.min(frames, f + W);
    const win = Array.from(e.subarray(a, b)).sort((p, q) => p - q);
    const med = Math.max(win[win.length >> 1], floor * 0.01);
    if (e[f] > med * ratio && (f === 0 || e[f] >= e[f - 1]) && (f === frames - 1 || e[f] > e[f + 1])) {
      out.push({ t: +(f * F / sampleRate).toFixed(4), db: +dB(e[f]).toFixed(1), overDb: +dB(e[f] / med).toFixed(1) });
    }
  }
  out.sort((p, q) => q.overDb - p.overDb);
  return out;
}

const COLOR_STOPS = [
  [0, 0, 0, 6], [0.2, 38, 12, 84], [0.4, 122, 28, 109], [0.6, 205, 62, 78], [0.78, 246, 130, 32], [0.92, 250, 210, 70], [1, 252, 255, 220],
];
let LUT = null;
function colorLut() {
  if (LUT) return LUT;
  LUT = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < COLOR_STOPS.length - 2 && t > COLOR_STOPS[k + 1][0]) k++;
    const a = COLOR_STOPS[k], b = COLOR_STOPS[k + 1];
    const u = Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])));
    for (let c = 0; c < 3; c++) LUT[i * 3 + c] = Math.round(a[1 + c] + (b[1 + c] - a[1 + c]) * u);
  }
  return LUT;
}

function niceStep(span, target) {
  const raw = span / target;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

/**
 * Draws the full report on a canvas: title + key numbers, stereo waveform, RMS envelope (0.5 s blocks and a
 * fast 50 ms envelope, with the -18 / -22 dBFS target band), log-frequency spectrogram (30 Hz .. Nyquist) with
 * time and frequency axes, and a side panel with the band energies and the long-term spectrum.
 *
 * @param {HTMLCanvasElement} canvas  its width / height attributes define the layout
 * @param {Float32Array} left
 * @param {Float32Array} right
 * @param {number} sampleRate
 * @param {{title?: string, stats?: AudioStats, fftSize?: number, dbMin?: number, dbMax?: number,
 *          marks?: {t: number, label?: string, color?: string}[], t0?: number}} [o]
 *        marks = vertical time markers; t0 = time (s) of the first sample, for the axis labels
 */
export function drawReport(canvas, left, right, sampleRate, o = {}) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const stats = o.stats || computeStats(left, right, sampleRate);
  const total = left.length;
  const seconds = total / sampleRate;
  const tBase = o.t0 || 0;
  ctx.fillStyle = '#0b0b12';
  ctx.fillRect(0, 0, W, H);
  ctx.font = '12px monospace';
  ctx.textBaseline = 'top';

  const ML = 58, PANEL = 250, MR = 10;
  const PW = W - ML - PANEL - MR;       // plot width
  const yWave = 40, hWave = 62;         // per channel
  const yRms = yWave + hWave * 2 + 22, hRms = 80;
  const ySpec = yRms + hRms + 24;
  const hSpec = H - ySpec - 26;
  const xOf = (t) => ML + (t / seconds) * PW;

  // ---- title
  ctx.fillStyle = '#e8eaf6';
  ctx.font = 'bold 13px monospace';
  ctx.fillText(o.title || 'audio', ML, 6);
  ctx.font = '12px monospace';
  ctx.fillStyle = stats.peakDb > -1 ? '#ff6b6b' : '#9be39b';
  ctx.fillText(`peak ${stats.peakDb.toFixed(1)} dBFS`, ML, 22);
  ctx.fillStyle = '#cfd3e6';
  ctx.fillText(`rms ${stats.rmsDb.toFixed(1)} dBFS   crest ${stats.crestDb.toFixed(1)} dB   dc ${stats.dcLeft.toExponential(1)} / ${stats.dcRight.toExponential(1)}` +
    `   >0.98: ${stats.over098}   corr ${stats.correlation.toFixed(2)}   <6k ${(stats.below6kShare * 100).toFixed(1)}%   ${seconds.toFixed(1)} s @ ${sampleRate} Hz`, ML + 130, 22);

  // ---- time grid helper
  const tStep = niceStep(seconds, PW / 90);
  const drawTimeGrid = (y, h, labels) => {
    ctx.strokeStyle = 'rgba(255,255,255,0.10)';
    ctx.fillStyle = '#8f95b2';
    ctx.lineWidth = 1;
    const first = Math.ceil(tBase / tStep) * tStep;
    for (let t = first; t <= tBase + seconds + 1e-9; t += tStep) {
      const x = Math.round(xOf(t - tBase)) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + h); ctx.stroke();
      if (labels) ctx.fillText((Math.round(t * 100) / 100) + 's', x - 8, y + h + 4);
    }
  };

  // ---- waveforms
  const chans = [left, right];
  for (let c = 0; c < 2; c++) {
    const y0 = yWave + c * hWave;
    ctx.fillStyle = '#12131f';
    ctx.fillRect(ML, y0, PW, hWave - 2);
    drawTimeGrid(y0, hWave - 2, false);
    const mid = y0 + (hWave - 2) / 2;
    const half = (hWave - 2) / 2;
    ctx.strokeStyle = 'rgba(255,120,120,0.5)';
    for (const lv of [0.89, -0.89]) { // -1 dBFS
      ctx.beginPath(); ctx.moveTo(ML, mid - lv * half + 0.5); ctx.lineTo(ML + PW, mid - lv * half + 0.5); ctx.stroke();
    }
    ctx.fillStyle = c === 0 ? '#6fd3ff' : '#ffb86b';
    const x = chans[c];
    for (let px = 0; px < PW; px++) {
      const a = Math.floor(px / PW * total), b = Math.max(a + 1, Math.floor((px + 1) / PW * total));
      let mn = 1e9, mx = -1e9;
      for (let i = a; i < b; i++) { const v = x[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
      const ya = mid - Math.min(1, mx) * half, yb = mid - Math.max(-1, mn) * half;
      ctx.fillRect(ML + px, ya, 1, Math.max(1, yb - ya));
    }
    ctx.fillStyle = '#8f95b2';
    ctx.fillText(c === 0 ? 'L' : 'R', ML - 16, y0 + half - 6);
  }

  // ---- RMS envelope
  {
    const dbTop = 0, dbBot = -66;
    const yOf = (db) => yRms + (dbTop - Math.max(dbBot, Math.min(dbTop, db))) / (dbTop - dbBot) * hRms;
    ctx.fillStyle = '#12131f';
    ctx.fillRect(ML, yRms, PW, hRms);
    ctx.fillStyle = 'rgba(120,220,140,0.16)';
    ctx.fillRect(ML, yOf(-18), PW, yOf(-22) - yOf(-18));
    drawTimeGrid(yRms, hRms, false);
    ctx.fillStyle = '#8f95b2';
    for (const db of [0, -12, -24, -36, -48, -60]) {
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.moveTo(ML, yOf(db) + 0.5); ctx.lineTo(ML + PW, yOf(db) + 0.5); ctx.stroke();
      ctx.fillText(String(db), ML - 28, yOf(db) - 6);
    }
    // fast envelope (per pixel column, at least 20 ms)
    ctx.strokeStyle = 'rgba(111,211,255,0.55)';
    ctx.beginPath();
    for (let px = 0; px < PW; px++) {
      const a = Math.floor(px / PW * total);
      const b = Math.min(total, Math.max(a + Math.floor(sampleRate * 0.02), Math.floor((px + 1) / PW * total)));
      let s = 0;
      for (let i = a; i < b; i++) s += left[i] * left[i] + right[i] * right[i];
      const y = yOf(dBa(Math.sqrt(s / (2 * Math.max(1, b - a)))));
      if (px === 0) ctx.moveTo(ML + px, y); else ctx.lineTo(ML + px, y);
    }
    ctx.stroke();
    // 0.5 s blocks
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    stats.rmsBlocksDb.forEach((db, i) => {
      const xa = xOf(i * 0.5), xb = xOf((i + 1) * 0.5), y = yOf(db);
      if (i === 0) ctx.moveTo(xa, y); else ctx.lineTo(xa, y);
      ctx.lineTo(xb, y);
    });
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.fillStyle = '#8f95b2';
    ctx.fillText('RMS dBFS (yellow 0.5 s, blue fast; green band = -22..-18)', ML + 6, yRms + 3);
  }

  // ---- spectrogram (multi-resolution: long windows for the bass, short windows for the treble)
  {
    const tiers = o.fftSize
      ? [{ n: o.fftSize, upTo: Infinity }]
      : [{ n: 8192, upTo: 450 }, { n: seconds > 6 ? 4096 : 2048, upTo: 2800 }, { n: 1024, upTo: Infinity }];
    const dbMin = o.dbMin === undefined ? -105 : o.dbMin;
    const dbMax = o.dbMax === undefined ? -18 : o.dbMax;
    const fLo = 30, fHi = sampleRate / 2;
    const img = ctx.createImageData(PW, hSpec);
    const lut = colorLut();
    const colHop = total / PW;
    for (const tier of tiers) {
      tier.pow = new Float64Array(tier.n / 2);
      tier.acc = new Float64Array(tier.n / 2);
      tier.scratch = { re: new Float64Array(tier.n), im: new Float64Array(tier.n) };
      tier.sub = Math.max(1, Math.ceil(colHop / (tier.n / 2)));
    }
    // row -> tier + bin range
    const rowT = new Int32Array(hSpec), rowA = new Int32Array(hSpec), rowB = new Int32Array(hSpec);
    for (let y = 0; y < hSpec; y++) {
      const f1 = fLo * Math.pow(fHi / fLo, (hSpec - y) / hSpec);
      const f0 = fLo * Math.pow(fHi / fLo, (hSpec - y - 1) / hSpec);
      let ti = 0;
      while (ti < tiers.length - 1 && f0 >= tiers[ti].upTo) ti++;
      const N = tiers[ti].n;
      let a = Math.round(f0 * N / sampleRate), b = Math.round(f1 * N / sampleRate);
      a = Math.max(1, Math.min(N / 2 - 1, a));
      b = Math.max(a + 1, Math.min(N / 2, b));
      rowT[y] = ti; rowA[y] = a; rowB[y] = b;
    }
    for (let px = 0; px < PW; px++) {
      for (const tier of tiers) {
        const N = tier.n;
        tier.acc.fill(0);
        // mean power over the frames of this column and both channels, scaled to the bin width of a
        // 2048-point FFT: broadband noise then reads the same in every tier (a steady tone reads up to 6 dB
        // hotter in the long-window tier and 3 dB lower in the short-window tier)
        const k = (N / 2048) / (tier.sub * 2);
        for (let s = 0; s < tier.sub; s++) {
          const centre = Math.floor((px + (s + 0.5) / tier.sub) * colHop);
          for (const x of chans) {
            framePower(x, centre - N / 2, N, tier.pow, tier.scratch);
            for (let i = 0; i < N / 2; i++) tier.acc[i] += tier.pow[i] * k;
          }
        }
      }
      for (let y = 0; y < hSpec; y++) {
        const acc = tiers[rowT[y]].acc;
        let m = 0;
        for (let i = rowA[y]; i < rowB[y]; i++) if (acc[i] > m) m = acc[i];
        const t = (dB(m) - dbMin) / (dbMax - dbMin);
        const ci = Math.max(0, Math.min(255, Math.round(t * 255))) * 3;
        const p = (y * PW + px) * 4;
        img.data[p] = lut[ci]; img.data[p + 1] = lut[ci + 1]; img.data[p + 2] = lut[ci + 2]; img.data[p + 3] = 255;
      }
    }
    ctx.putImageData(img, ML, ySpec);
    const N = tiers.map((t) => t.n).join('/');
    const yOfF = (f) => ySpec + hSpec - Math.log(f / fLo) / Math.log(fHi / fLo) * hSpec;
    ctx.fillStyle = '#8f95b2';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) {
      if (f >= fHi) continue;
      const y = Math.round(yOfF(f)) + 0.5;
      ctx.strokeStyle = 'rgba(255,255,255,0.13)';
      ctx.beginPath(); ctx.moveTo(ML, y); ctx.lineTo(ML + PW, y); ctx.stroke();
      ctx.fillText(f >= 1000 ? (f / 1000) + 'k' : String(f), ML - 34, y - 6);
    }
    // 6 kHz reference
    ctx.strokeStyle = 'rgba(120,220,140,0.55)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(ML, yOfF(6000) + 0.5); ctx.lineTo(ML + PW, yOfF(6000) + 0.5); ctx.stroke();
    ctx.setLineDash([]);
    drawTimeGrid(ySpec, hSpec, true);
    ctx.fillStyle = '#8f95b2';
    ctx.fillText(`Hz (log)  FFT ${N}  ${dbMin}..${dbMax} dB per 23 Hz`, ML + 6, ySpec + 3);
    // colour scale
    for (let i = 0; i < 120; i++) {
      const ci = Math.round(i / 119 * 255) * 3;
      ctx.fillStyle = `rgb(${lut[ci]},${lut[ci + 1]},${lut[ci + 2]})`;
      ctx.fillRect(ML + PW - 130 + i, ySpec + 4, 1, 8);
    }
  }

  // ---- markers
  if (o.marks) {
    for (const m of o.marks) {
      if (m.t < tBase || m.t > tBase + seconds) continue;
      const x = Math.round(xOf(m.t - tBase)) + 0.5;
      ctx.strokeStyle = m.color || 'rgba(140,255,170,0.7)';
      ctx.beginPath(); ctx.moveTo(x, yWave); ctx.lineTo(x, ySpec + hSpec); ctx.stroke();
      if (m.label) {
        ctx.save();
        ctx.fillStyle = m.color || 'rgba(140,255,170,0.95)';
        ctx.translate(x + 3, ySpec + 18);
        ctx.fillText(m.label, 0, 0);
        ctx.restore();
      }
    }
  }

  // ---- side panel: band energies + long-term spectrum
  {
    const x0 = W - PANEL - MR + 16;
    const pw = PANEL - 22;
    let y = 40;
    ctx.fillStyle = '#e8eaf6';
    ctx.fillText('band RMS (dBFS) / energy share', x0, y);
    y += 18;
    for (const b of stats.bands) {
      const label = `${b.lo >= 1000 ? b.lo / 1000 + 'k' : b.lo}-${b.hi >= 1000 ? b.hi / 1000 + 'k' : b.hi}`;
      ctx.fillStyle = '#8f95b2';
      ctx.fillText(label, x0, y);
      const w = Math.max(0, Math.min(1, (b.db + 90) / 80)) * (pw - 118);
      ctx.fillStyle = b.lo >= 6000 ? '#ff9f6b' : '#6fd3ff';
      ctx.fillRect(x0 + 62, y + 1, w, 10);
      ctx.fillStyle = '#cfd3e6';
      ctx.fillText(`${b.db.toFixed(0)} ${(b.share * 100).toFixed(0)}%`, x0 + pw - 52, y);
      y += 16;
    }
    y += 12;
    // long-term spectrum plot (third-octave smoothed)
    const ph = 190;
    ctx.fillStyle = '#12131f';
    ctx.fillRect(x0, y, pw, ph);
    ctx.fillStyle = '#8f95b2';
    ctx.fillText('long-term spectrum (1/3 oct)', x0 + 4, y + 3);
    const spec = stats.spectrum;
    const N2 = spec.length;
    const fLo = 30, fHi = sampleRate / 2;
    const xOfF = (f) => x0 + Math.log(f / fLo) / Math.log(fHi / fLo) * pw;
    const dTop = -20, dBot = -100;
    const yOfD = (d) => y + (dTop - Math.max(dBot, Math.min(dTop, d))) / (dTop - dBot) * ph;
    for (const f of [100, 1000, 10000]) {
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath(); ctx.moveTo(xOfF(f) + 0.5, y); ctx.lineTo(xOfF(f) + 0.5, y + ph); ctx.stroke();
      ctx.fillText(f >= 1000 ? f / 1000 + 'k' : String(f), xOfF(f) - 8, y + ph + 3);
    }
    for (const d of [-40, -60, -80]) {
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.moveTo(x0, yOfD(d) + 0.5); ctx.lineTo(x0 + pw, yOfD(d) + 0.5); ctx.stroke();
      ctx.fillText(String(d), x0 + pw - 22, yOfD(d) - 12);
    }
    ctx.strokeStyle = 'rgba(120,220,140,0.55)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(xOfF(6000) + 0.5, y); ctx.lineTo(xOfF(6000) + 0.5, y + ph); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#ffe08a';
    ctx.beginPath();
    let started = false;
    for (let px = 0; px < pw; px++) {
      const fc = fLo * Math.pow(fHi / fLo, px / pw);
      const a = Math.max(1, Math.floor(fc / 1.122 * 2 * N2 / sampleRate));
      const b = Math.min(N2, Math.max(a + 1, Math.ceil(fc * 1.122 * 2 * N2 / sampleRate)));
      let e = 0;
      for (let i = a; i < b; i++) e += spec[i];
      const yy = yOfD(dB(e * 0.5 / 1.5)); // band power as mean square
      if (!started) { ctx.moveTo(x0 + px, yy); started = true; } else ctx.lineTo(x0 + px, yy);
    }
    ctx.stroke();
    y += ph + 26;
    ctx.fillStyle = '#cfd3e6';
    ctx.fillText(`centroid ${Math.round(stats.centroidHz)} Hz`, x0, y);
  }
}
