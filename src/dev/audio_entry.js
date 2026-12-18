// AZAHAR - audio analysis page (development only; not part of the game bundle).
//
// Nobody can hear a headless browser, so this page renders the audio OFFLINE (no gesture needed), measures it and
// draws it: stereo waveform, RMS envelope, log-frequency spectrogram, band energies. All numbers also go to the
// console, which tools/shot.cjs echoes to stdout:
//
//   node tools/shot.cjs --entry src/dev/audio_entry.js --out /tmp/x.png --size 1500x950 --query "only=full&seconds=60"
//
// Query parameters:
//   only     what to render (default full):
//              rain | ambience | music | pad | keys | guitar | emitters | walk | steps | oneshots | full | stress
//              live  = no offline render: starts a real AudioContext and exercises the live API for `seconds`
//   seconds  length of the render (each scenario has its own default)
//   seed     seed of the audio (default 1)
//   from,to  only analyse / draw this time window of the render (seconds)
//   fft      fixed FFT size for the spectrogram (default: multi-resolution)
//   sr       sample rate (default 48000)
//   type     emitters: render only this emitter type
//   rain, music, vol   override the rain / music / master volume levels of the scenario (0..1)
//   dbmin, dbmax       colour range of the spectrogram (dBFS)
//
// Console lines: STATS / BANDS / RMS (levels), SOURCES (simultaneous source nodes), CLICKS, and for the musical
// scenarios LOGCHECK (every scheduled note against the chord sounding at that time), PITCH (measured frequency
// of every note against its nominal pitch), DETECT (blind pitch detection at detected onsets) and TEMPO (detected
// onsets against the sixteenth-note grid).

import { createAudio, EMITTER_TYPES } from '../audio/audio.js';
import { CHORDS } from '../audio/music.js';
import { computeStats, formatStats, drawReport, estimateF0, detectOnsets, detectClicks } from '../audio/analysis.js';

const params = new URLSearchParams(location.search);
const num = (name, fallback) => {
  const v = parseFloat(params.get(name));
  return Number.isFinite(v) ? v : fallback;
};
const only = params.get('only') || 'full';
const seed = num('seed', 1);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (m) => NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

/**
 * A scenario: initial settings + timed script + time markers for the report.
 * @returns {{title: string, seconds: number, script: Array, marks: Array, musical?: boolean}}
 */
function scenario(name, audio) {
  const script = [];
  const marks = [];
  const at = (t, ...call) => script.push({ t, call });
  const mark = (t, label, color) => marks.push({ t, label, color });
  const quietWorld = () => {
    audio.setRain(0);
    audio.setMusic(0);
    audio.setBusVolume('city', 0);
  };
  let seconds = 40;
  let title = name;
  let musical = false;

  switch (name) {
    case 'rain': {
      seconds = num('seconds', 44);
      const D = seconds;
      title = 'rain only: light -> medium -> heavy -> under the awning -> open again -> light -> dry';
      audio.setMusic(0);
      audio.setBusVolume('city', 0);
      audio.setRain(0.15);
      const steps = [[0.14, 'setRain', 0.5, 'rain .5'], [0.28, 'setRain', 1, 'rain 1'], [0.48, 'setShelter', 1, 'shelter 1'],
        [0.68, 'setShelter', 0, 'shelter 0'], [0.8, 'setRain', 0.3, 'rain .3'], [0.9, 'setRain', 0, 'dry']];
      mark(0, 'rain .15');
      for (const [u, fn, v, label] of steps) {
        at(u * D, fn, v);
        mark(u * D, label);
      }
      break;
    }
    case 'ambience':
      seconds = num('seconds', 44);
      title = 'ambience bus: steady rain 0.7 + distant city (rumble, far cars), no music, no emitters';
      audio.setMusic(0);
      audio.setRain(num('rain', 0.7));
      break;
    case 'music':
    case 'pad':
    case 'keys':
      seconds = num('seconds', 96);
      title = name === 'music' ? 'music bed alone (pad, sub, keys + echo, bed guitar)'
        : name === 'pad' ? 'music: pad + sub only' : 'music: keys only (with echo and reverb)';
      quietWorld();
      audio.setMusic(num('music', 1));
      if (name === 'pad') {
        audio.setBusVolume('keys', 0);
        audio.setBusVolume('bed', 0);
      } else if (name === 'keys') {
        audio.setBusVolume('pad', 0);
        audio.setBusVolume('sub', 0);
        audio.setBusVolume('bed', 0);
      }
      musical = true;
      break;
    case 'guitar':
      seconds = num('seconds', 96);
      title = "the street guitarist alone: a 'guitar' emitter next to the listener, music bed off";
      quietWorld();
      audio.addEmitter({ type: 'guitar', x: 30, radius: 500, gain: 1 });
      musical = true;
      break;
    case 'emitters': {
      const types = params.get('type') ? [params.get('type')] : EMITTER_TYPES;
      const slot = types.length > 1 ? 6 : num('seconds', 12);
      seconds = types.length > 1 ? num('seconds', slot * types.length) : slot;
      title = 'emitters one by one at the listener position: ' + types.join(', ');
      quietWorld();
      types.forEach((type, i) => {
        const t = i * seconds / types.length;
        at(t, 'addEmitter', { id: type, type, x: 0, radius: 300, gain: 1 });
        at(t + seconds / types.length - 1.2, 'removeEmitter', type);
        mark(t, type);
      });
      break;
    }
    case 'walk': {
      seconds = num('seconds', 30);
      title = 'walk-by: listener moves from x=-700 to x=+700 past a bar (x=0, r=430) and a neon sign (x=250, r=230)';
      quietWorld();
      audio.addEmitter({ type: 'bar', x: 0 });
      audio.addEmitter({ type: 'neon', x: 250 });
      for (let t = 0; t < seconds; t += 1 / 20) at(t, 'setListener', -700 + 1400 * t / seconds);
      mark(seconds * 0.5, 'bar');
      mark(seconds * (950 / 1400), 'neon');
      break;
    }
    case 'steps': {
      seconds = num('seconds', 12);
      title = 'footsteps: walking in puddles (wet 1) -> walking dry (wet 0) -> running wet';
      quietWorld();
      const third = seconds / 3;
      for (let t = 0.3; t < third; t += 0.5) at(t, 'trigger', 'step', { wet: 1 });
      for (let t = third + 0.3; t < 2 * third; t += 0.5) at(t, 'trigger', 'step', { wet: 0 });
      for (let t = 2 * third + 0.3; t < seconds - 0.3; t += 0.29) at(t, 'trigger', 'step', { wet: 1, run: true });
      mark(0.3, 'walk wet');
      mark(third + 0.3, 'walk dry');
      mark(2 * third + 0.3, 'run wet');
      break;
    }
    case 'oneshots': {
      seconds = num('seconds', 42);
      title = 'one-shots';
      quietWorld();
      const list = [
        [2.2, 'ui', {}], [2.7, 'ui', { kind: 'confirm' }], [3.3, 'ui', { kind: 'back' }],
        [4.0, 'flashlight', { on: true }], [4.5, 'flashlight', { on: false }],
        [6.3, 'meow', {}], [7.6, 'meow', { pitch: 1.2 }], [8.8, 'door', {}],
        [10.5, 'thunder', { distance: 0.05 }], [17, 'thunder', { distance: 0.9 }],
        [24, 'scooter', { dir: 1 }], [29, 'scooter', { dir: -1 }], [33, 'train', {}],
      ];
      for (const [t, n, o] of list) {
        at(t, 'trigger', n, o);
        mark(t, n + (o.distance !== undefined ? ' ' + o.distance : o.kind ? ' ' + o.kind : ''));
      }
      for (let i = 0; i < 14; i++) at(5.0 + i * 0.07, 'trigger', 'talk', { pitch: 1 });
      for (let i = 0; i < 6; i++) at(5.0 + (15 + i) * 0.07, 'trigger', 'talk', { pitch: 0.72 });
      mark(5.0, 'talk');
      break;
    }
    case 'stress': {
      seconds = num('seconds', 24);
      title = 'STRESS: heavy rain, music 1, every emitter at the listener, thunder overhead + train + scooter + running';
      audio.setRain(1);
      audio.setMusic(1);
      for (const type of EMITTER_TYPES) audio.addEmitter({ type, x: 10, radius: 400, gain: 1 });
      at(6, 'trigger', 'thunder', { distance: 0, delay: 0 });
      at(6.2, 'trigger', 'train', {});
      at(8, 'trigger', 'scooter', { dir: 1 });
      at(14, 'trigger', 'thunder', { distance: 0, delay: 0 });
      at(14, 'trigger', 'door', {});
      at(14.2, 'trigger', 'meow', {});
      for (let t = 4; t < seconds - 1; t += 0.29) at(t, 'trigger', 'step', { wet: 1, run: true });
      for (let i = 0; i < 20; i++) at(15 + i * 0.07, 'trigger', 'talk', {});
      mark(6, 'thunder+train');
      mark(8, 'scooter');
      mark(14, 'thunder+door+meow');
      break;
    }
    default: { // full
      seconds = num('seconds', 70);
      title = 'FULL SCENE: rain 0.8, music 0.8, ten emitters along the street, listener walking, steps and one-shots';
      audio.setRain(num('rain', 0.8));
      audio.setMusic(num('music', 0.8));
      audio.setListener(-520);
      const street = [['alley', -700], ['guitar', -380], ['ac', -120], ['neon', -40], ['vending', 90], ['neon', 300],
        ['bar', 420], ['stall', 660], ['drone', 760], ['fountain', 980]];
      for (const [type, x] of street) audio.addEmitter({ type, x });
      // walk right at 60 px/s (a person is 74 px tall) with pauses; a step every half second while moving
      let x = -520;
      const walking = (t) => (t > 2 && t < 14) || (t > 20 && t < 34) || (t > 46 && t < 58);
      for (let k = 0; k * 0.05 < seconds; k++) {
        const t = k * 0.05;
        if (walking(t)) x += 60 * 0.05;
        at(t, 'setListener', x);
        if (walking(t) && k % 10 === 0) at(t, 'trigger', 'step', { wet: 0.9 });
      }
      at(15, 'trigger', 'thunder', { distance: 0.25 });
      at(18, 'setShelter', 1);
      at(26, 'setShelter', 0);
      at(36, 'trigger', 'scooter', { dir: -1 });
      at(38, 'trigger', 'meow', { x: x - 200 });
      at(41, 'trigger', 'train', {});
      for (let i = 0; i < 16; i++) at(43 + i * 0.07, 'trigger', 'talk', { pitch: 1.1 });
      at(60, 'trigger', 'thunder', { distance: 0.7 });
      at(62, 'trigger', 'door', {});
      mark(15, 'thunder');
      mark(18, 'shelter');
      mark(26, 'open');
      mark(36, 'scooter');
      mark(41, 'train');
      mark(60, 'thunder far');
      musical = true;
    }
  }
  if (params.has('vol')) audio.setVolume(num('vol', 1));
  return { title, seconds, script, marks, musical };
}

/** Largest and mean number of simultaneously scheduled source nodes, from the engine's debug log. */
function sourceStats(sources, seconds) {
  const step = 0.05;
  const n = Math.ceil(seconds / step);
  const count = new Float64Array(n + 1);
  for (const [a, b, c] of sources) {
    const i0 = Math.max(0, Math.floor(a / step));
    const i1 = Math.min(n, Math.ceil(Math.min(b, seconds) / step));
    for (let i = i0; i < i1; i++) count[i] += c;
  }
  let max = 0, sum = 0, tMax = 0;
  for (let i = 0; i < n; i++) {
    sum += count[i];
    if (count[i] > max) { max = count[i]; tMax = i * step; }
  }
  return { max, tMax, mean: sum / n, total: sources.reduce((s, e) => s + e[2], 0) };
}

/** Hann-windowed power of x at one frequency over [t0, t0 + dur). */
function tonePower(x, sr, t0, dur, freq) {
  const i0 = Math.max(0, Math.floor(t0 * sr));
  const n = Math.min(Math.floor(dur * sr), x.length - i0);
  if (n < 32) return 0;
  const w = 2 * Math.PI * freq / sr;
  const cw = 2 * Math.cos(w);
  // Goertzel on the Hann-windowed excerpt
  let s1 = 0, s2 = 0;
  const k = 2 * Math.PI / (n - 1);
  for (let i = 0; i < n; i++) {
    const v = x[i0 + i] * (0.5 - 0.5 * Math.cos(k * i));
    const s0 = v + cw * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const p = s1 * s1 + s2 * s2 - cw * s1 * s2;
  return 16 * p / (n * n); // = amplitude^2 of a sine at that frequency
}

/** Chord definition sounding at time t, from the chord log. */
function chordAt(chords, t) {
  let cur = null;
  for (const c of chords) {
    if (c.t <= t) cur = c; else break;
  }
  if (!cur) return null;
  for (const key in CHORDS) if (CHORDS[key].name === cur.name) return { def: CHORDS[key], entry: cur };
  return null;
}

/** Pitch classes a melodic note may use over a chord: its weighted tones, its scale and its guitar shape. */
function allowedPcs(def) {
  const set = new Set(def.scale);
  for (const pc in def.w) set.add(+pc);
  for (const m of def.gtr) set.add(m % 12);
  for (const m of def.pad) set.add(m % 12);
  return set;
}

/** LOGCHECK: every scheduled key / guitar note must belong to the chord (or its scale) sounding at its time. */
function logCheck(log) {
  const lines = [];
  for (const kind of ['key', 'gtr', 'pad', 'sub']) {
    const notes = log.notes.filter((n) => n.kind === kind);
    if (!notes.length) continue;
    let bad = 0, chordTones = 0;
    const offenders = [];
    const pcs = new Set();
    for (const n of notes) {
      const c = chordAt(log.chords, n.t + 0.04);
      if (!c) continue;
      const pc = n.midi % 12;
      pcs.add(NOTE_NAMES[pc]);
      if (!allowedPcs(c.def).has(pc)) {
        bad++;
        if (offenders.length < 6) offenders.push(`${noteName(n.midi)}@${n.t.toFixed(2)}s over ${c.def.name}`);
      }
      if ((c.def.w[pc] || 0) >= 0.6 || c.def.pad.some((m) => m % 12 === pc) || c.def.sub % 12 === pc) chordTones++;
    }
    const lo = Math.min(...notes.map((n) => n.midi)), hi = Math.max(...notes.map((n) => n.midi));
    lines.push(`LOGCHECK ${kind}: ${notes.length} notes, range ${noteName(lo)}..${noteName(hi)}, pitch classes {${[...pcs].sort().join(' ')}}, ` +
      `out of chord/scale: ${bad}, chord tones: ${(100 * chordTones / notes.length).toFixed(0)}%` + (offenders.length ? ' OFFENDERS: ' + offenders.join('; ') : ''));
  }
  const names = [];
  let last = '';
  for (const c of log.chords) {
    if (c.section !== last) { names.push('[' + c.section + ' @' + c.t.toFixed(1) + 's]'); last = c.section; }
    names.push(c.name);
  }
  lines.push('CHORDS ' + names.join(' '));
  return lines;
}

/**
 * PITCH: for every logged key / guitar note inside the window, measures the frequency of the partial nearest to
 * its nominal fundamental (fine search +-45 cents) and reports the deviation.
 */
function pitchCheck(mono, sr, log, t0, t1) {
  const lines = [];
  for (const kind of ['key', 'gtr']) {
    const notes = log.notes.filter((n) => n.kind === kind && n.t >= t0 + 0.2 && n.t < t1 - 0.3);
    if (!notes.length) continue;
    const devs = [];
    let weak = 0;
    const worst = [];
    for (const n of notes) {
      const f = midiToFreq(n.midi);
      const dur = Math.min(0.22, Math.max(0.1, 14 / f));
      let best = -1, bestC = 0;
      for (let c = -45; c <= 45; c += 3) {
        const p = tonePower(mono, sr, n.t - t0 + 0.015, dur, f * Math.pow(2, c / 1200));
        if (p > best) { best = p; bestC = c; }
      }
      const before = tonePower(mono, sr, n.t - t0 - dur - 0.01, dur, f * Math.pow(2, bestC / 1200));
      // only notes that clearly start here count (not swamped by something already sounding at that pitch)
      if (best < 1e-8 || best < before * 2) { weak++; continue; }
      devs.push(bestC);
      if (Math.abs(bestC) > 12) worst.push(`${noteName(n.midi)}@${n.t.toFixed(2)}s ${bestC > 0 ? '+' : ''}${bestC}c`);
    }
    devs.sort((a, b) => a - b);
    const abs = devs.map(Math.abs).sort((a, b) => a - b);
    const mean = devs.reduce((s, v) => s + v, 0) / Math.max(1, devs.length);
    lines.push(`PITCH ${kind}: ${notes.length} notes scheduled, ${devs.length} measured (${weak} masked), deviation from equal temperament: ` +
      `mean ${mean.toFixed(1)} c, median |dev| ${abs.length ? abs[abs.length >> 1] : 0} c, max |dev| ${abs.length ? abs[abs.length - 1] : 0} c (3 c grid)` +
      (worst.length ? ' WORST: ' + worst.slice(0, 6).join('; ') : ''));
  }
  return lines;
}

/**
 * DETECT + TEMPO: blind analysis of the audio. Onsets by spectral flux; at each onset the fundamental by NSDF;
 * the detected pitch class must be allowed over the chord sounding there; onsets must sit on the sixteenth grid.
 */
function blindCheck(mono, sr, log, t0, t1) {
  const lines = [];
  const onsets = detectOnsets(mono, sr, { sensitivity: 2.5, minGap: 0.09, fLo: 150, fHi: 6000 }).map((t) => t + t0);
  const spb = 60 / log.bpm;
  const grid = spb / 4;
  // ---- tempo
  const pts = [];
  for (const t of onsets) {
    if (t < log.t0 + 0.1) continue;
    const n = Math.round((t - log.t0) / grid);
    pts.push([n, t, t - (log.t0 + n * grid)]);
  }
  if (pts.length >= 8) {
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [n, t] of pts) { sx += n; sy += t; sxx += n * n; sxy += n * t; }
    const N = pts.length;
    const slope = (N * sxy - sx * sy) / (N * sxx - sx * sx);
    const dev = pts.map((p) => Math.abs(p[2]) * 1000).sort((a, b) => a - b);
    const mean = pts.reduce((s, p) => s + p[2], 0) / N * 1000;
    const within = dev.filter((d) => d <= 25).length;
    // drift: mean deviation in the first and the last third
    const third = Math.floor(N / 3);
    const m1 = pts.slice(0, third).reduce((s, p) => s + p[2], 0) / third * 1000;
    const m3 = pts.slice(N - third).reduce((s, p) => s + p[2], 0) / third * 1000;
    lines.push(`TEMPO nominal ${log.bpm} bpm, fitted ${(60 / (slope * 4)).toFixed(3)} bpm from ${N} detected onsets; deviation from the 1/16 grid: ` +
      `mean ${mean.toFixed(1)} ms, median |dev| ${dev[N >> 1].toFixed(1)} ms, p90 ${dev[Math.floor(N * 0.9)].toFixed(1)} ms, within 25 ms: ${(100 * within / N).toFixed(0)}%, ` +
      `drift first third ${m1.toFixed(1)} ms -> last third ${m3.toFixed(1)} ms`);
  } else lines.push(`TEMPO too few onsets (${pts.length})`);
  // ---- blind pitch
  let clear = 0, inScale = 0, matched = 0;
  const cents = [];
  const offenders = [];
  const notes = log.notes.filter((n) => n.kind === 'key' || n.kind === 'gtr');
  for (const t of onsets) {
    if (t > t1 - 0.25) continue;
    const r = estimateF0(mono, sr, t - t0 + 0.02, 0.11, 75, 1900);
    if (!r.freq || r.clarity < 0.75) continue;
    clear++;
    const m = 69 + 12 * Math.log2(r.freq / 440);
    const mi = Math.round(m);
    cents.push(Math.abs(m - mi) * 100);
    const c = chordAt(log.chords, t);
    const ok = c ? allowedPcs(c.def).has(((mi % 12) + 12) % 12) : true;
    if (ok) inScale++;
    else if (offenders.length < 6) offenders.push(`${noteName(mi)}@${t.toFixed(2)}s over ${c.def.name}`);
    // does a scheduled note of that pitch class start here?
    if (notes.some((n) => Math.abs(n.t - t) < 0.06 && (n.midi - mi) % 12 === 0)) matched++;
  }
  cents.sort((a, b) => a - b);
  lines.push(`DETECT ${onsets.length} onsets, ${clear} with a clear pitch (NSDF clarity > 0.75): in chord/scale ${inScale} (${clear ? (100 * inScale / clear).toFixed(0) : 0}%), ` +
    `same pitch class as a note scheduled there ${matched} (${clear ? (100 * matched / clear).toFixed(0) : 0}%), median distance to the nearest semitone ` +
    `${cents.length ? cents[cents.length >> 1].toFixed(1) : '-'} c` + (offenders.length ? ' OUTSIDE: ' + offenders.join('; ') : ''));
  return lines;
}

/** Per-step peak levels for the footsteps scenario. */
function stepPeaks(left, right, sr, script) {
  const out = [];
  for (const e of script) {
    if (e.call[0] !== 'trigger' || e.call[1] !== 'step') continue;
    const i0 = Math.floor(e.t * sr), i1 = Math.min(left.length, i0 + Math.floor(0.28 * sr));
    let pk = 0;
    for (let i = i0; i < i1; i++) pk = Math.max(pk, Math.abs(left[i]), Math.abs(right[i]));
    out.push((20 * Math.log10(pk + 1e-9)).toFixed(1));
  }
  return 'STEP PEAKS dBFS ' + out.join(' ');
}

function makeCanvas() {
  const app = document.getElementById('app');
  const c = document.createElement('canvas');
  c.width = Math.max(900, window.innerWidth);
  c.height = Math.max(600, window.innerHeight);
  app.appendChild(c);
  return c;
}

function say(lines) {
  const text = Array.isArray(lines) ? lines.join('\n') : lines;
  console.log(text);
  let pre = document.getElementById('log');
  if (!pre) {
    pre = document.createElement('pre');
    pre.id = 'log';
    pre.style.cssText = 'margin:8px 12px;white-space:pre-wrap';
    document.getElementById('app').appendChild(pre);
  }
  pre.textContent += text + '\n';
}

async function offline() {
  const audio = createAudio({ seed });
  const sc = scenario(only, audio);
  const sr = num('sr', 48000);
  const tStart = performance.now();
  const res = await audio.renderOffline(sc.seconds, sc.script, { sampleRate: sr, debug: true });
  const ms = performance.now() - tStart;
  const from = Math.max(0, num('from', 0));
  const to = Math.min(sc.seconds, num('to', sc.seconds));
  const i0 = Math.floor(from * sr), i1 = Math.min(res.left.length, Math.floor(to * sr));
  const L = res.left.subarray(i0, i1), R = res.right.subarray(i0, i1);
  const stats = computeStats(L, R, sr);
  const canvas = makeCanvas();
  drawReport(canvas, L, R, sr, {
    title: `${only} (seed ${seed}) - ${sc.title}`, stats, t0: from,
    fftSize: params.has('fft') ? num('fft', 2048) : undefined,
    dbMin: params.has('dbmin') ? num('dbmin', -90) : undefined,
    dbMax: params.has('dbmax') ? num('dbmax', -20) : undefined,
    marks: sc.marks.filter((m) => m.t >= from && m.t <= to),
  });
  say(`RENDER only=${only} seed=${seed} seconds=${sc.seconds} window=${from}..${to}s sr=${sr} script=${sc.script.length} calls, ` +
    `rendered in ${ms.toFixed(0)} ms (assets ${res.assetsMs.toFixed(0)} ms)`);
  say(formatStats(stats, only));
  // whole-render safety numbers, whatever the window
  let pk = 0, nan = 0;
  for (let i = 0; i < res.left.length; i++) {
    const a = Math.abs(res.left[i]), b = Math.abs(res.right[i]);
    if (!(a <= 4) || !(b <= 4)) nan++;
    if (a > pk) pk = a;
    if (b > pk) pk = b;
  }
  say(`SAFETY whole render: peak ${(20 * Math.log10(pk + 1e-12)).toFixed(2)} dBFS, non-finite or absurd samples: ${nan}`);
  const log = res.log;
  const src = sourceStats(log.sources, sc.seconds);
  say(`SOURCES simultaneous source nodes: max ${src.max} (at ${src.tMax.toFixed(1)} s), mean ${src.mean.toFixed(1)}; ${src.total} sources scheduled in total`);
  const mono = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) mono[i] = 0.5 * (L[i] + R[i]);
  const clicks = detectClicks(mono, sr, { ratioDb: 30 });
  say(`CLICKS (spikes > 30 dB over the local median of the 2nd difference): ${clicks.length}` +
    (clicks.length ? ' strongest: ' + clicks.slice(0, 6).map((c) => `${(c.t + from).toFixed(3)}s +${c.overDb}dB`).join(', ') : ''));
  if (only === 'steps') say(stepPeaks(res.left, res.right, sr, sc.script));
  if (sc.musical && log.notes.length) {
    say(logCheck(log));
    say(pitchCheck(mono, sr, log, from, to));
    if (only === 'keys' || only === 'guitar') say(blindCheck(mono, sr, log, from, to));
  }
}

/** Exercises the live API on a real AudioContext (headless Chromium allows it without a gesture). */
async function live() {
  const seconds = num('seconds', 12);
  const audio = createAudio({ seed });
  audio.addEmitter({ type: 'neon', x: 60 });
  const bar = audio.addEmitter({ type: 'bar', x: 200 });
  const guitar = audio.addEmitter({ type: 'guitar', x: -150 });
  audio.addEmitter({ type: 'fountain', x: 900 });
  const t0 = performance.now();
  const ok = await audio.start();
  say(`LIVE start() resolved ${ok} after ${(performance.now() - t0).toFixed(0)} ms; ${JSON.stringify(audio.stats())}`);
  const again = await audio.start();
  say(`LIVE second start() resolved ${again}`);
  const samples = [];
  let frames = 0;
  let x = 0;
  const begin = performance.now();
  let last = begin;
  let nextStep = 0.5;
  const fired = {};
  const once = (key, t, fn) => { if (!fired[key] && t) { fired[key] = true; fn(); } };
  await new Promise((resolve) => {
    const loop = () => {
      const nowMs = performance.now();
      const t = (nowMs - begin) / 1000;
      const dt = (nowMs - last) / 1000;
      last = nowMs;
      frames++;
      x = 300 * Math.sin(t * 0.5);
      audio.setListener(x);
      audio.setRain(0.5 + 0.5 * Math.sin(t * 0.7));
      audio.setShelter(t > 4 && t < 6 ? 1 : 0);
      audio.update(dt, t);
      if (t > nextStep) { audio.trigger('step', { wet: 1 }); nextStep += 0.45; }
      once('thunder', t > 1.5, () => audio.trigger('thunder', { distance: 0.2 }));
      once('scooter', t > 2.5, () => audio.trigger('scooter', { dir: 1 }));
      once('meow', t > 3, () => audio.trigger('meow'));
      once('door', t > 3.5, () => audio.trigger('door', { x: 100 }));
      once('talk', t > 4, () => { for (let i = 0; i < 5; i++) audio.trigger('talk'); });
      once('rm', t > 5, () => bar.remove());
      once('off', t > 6, () => { guitar.enabled = false; });
      once('on', t > 7.5, () => { guitar.enabled = true; });
      once('mute', t > 8.5, () => audio.setMuted(true));
      once('unmute', t > 10, () => audio.setMuted(false));
      if (frames % 30 === 0) samples.push(`${t.toFixed(1)}s:${audio.stats().sources}src/${audio.stats().contextState}`);
      if (t < seconds) requestAnimationFrame(loop); else resolve();
    };
    requestAnimationFrame(loop);
  });
  say(`LIVE ran ${frames} frames in ${seconds} s; sources over time: ${samples.join(' ')}`);
  say(`LIVE music: ${JSON.stringify(audio.musicInfo())}`);
  say(`LIVE final: ${JSON.stringify(audio.stats())} emitters=${audio.state.emitters.length}`);
  audio.dispose();
  say(`LIVE disposed: ${JSON.stringify(audio.stats())}`);
}

// ================================================================================================ THE GAME'S SOUND
// only=game:<scene>  (calle | locales | combate | musica): the game's engine (createAudio({ game: true }): the score, the
// canyon, the shops, the sample bank) rendered offline along a scripted minute of play. The scripts stand in for the
// game: the same events and the same danger meter as src/audio/bridge.js. window.__wav = base64 WAV of the render.
// Extra parameters: seconds, music, rain, busmute=sfx,ambience,... (trims to 0), trace=1 (nodes made, by maker).
// All four scenes to WAV + MP3 + report in out/sonido/:  node src/dev/audio_mix.cjs [scene ...]

/** fake road vehicles on the loop of life/traffic.js (positions are pure functions of time, as there) */
function fakeCars(t) {
  const L = [-1100, 2800], span = L[1] - L[0];
  const lanes = [
    { model: 'sedan', z: -72, dir: 1, speed: 155, phase: 1500 },
    { model: 'truck', z: -72, dir: 1, speed: 155, phase: 300 },
    { model: 'coupe', z: -72, dir: 1, speed: 155, phase: 3300, o: { neon: true } },
    { model: 'kei', z: -40, dir: -1, speed: 140, phase: 2600 },
    { model: 'van', z: -40, dir: -1, speed: 140, phase: 900 },
    { model: 'hover', z: -56, dir: 1, speed: 230, phase: 200 },
  ];
  return lanes.map((v) => {
    const d = (v.speed * t + v.phase) % span;
    return { ...v, name: v.model + v.phase, layer: { z: v.z }, X: v.dir > 0 ? L[0] + d : L[0] + span - d };
  });
}
/** fake humming things of the street (destruction targets) */
const FAKE_TARGETS = [
  { kind: 'sign', name: 'rotulo-bar', X0: 1330, X1: 1420, Y0: 110, Y1: 140, zBase: 36, zFront: 30 },
  { kind: 'sign', name: 'neon-fideos', X0: 1100, X1: 1180, Y0: 100, Y1: 130, zBase: 36, zFront: 30 },
  { kind: 'sign', name: 'neon-club', X0: 1540, X1: 1600, Y0: 120, Y1: 170, zBase: 36, zFront: 30 },
  { kind: 'sign', name: 'luminoso', X0: 640, X1: 700, Y0: 140, Y1: 220, zBase: 30, zFront: 24 },
  { kind: 'screen', name: 'pantalla-anuncio', X0: 820, X1: 980, Y0: 200, Y1: 300, zBase: 60, zFront: 56 },
  { kind: 'prop', name: 'aire-acondicionado', X0: 760, X1: 790, Y0: 160, Y1: 180, zBase: 34, zFront: 30 },
  { kind: 'prop', name: 'aire-acondicionado', X0: 1250, X1: 1280, Y0: 180, Y1: 200, zBase: 34, zFront: 30 },
  { kind: 'prop', name: 'expendedora', X0: 880, X1: 910, Y0: 0, Y1: 60, zBase: 20, zFront: 10 },
];
const FAKE_SHOPS = [
  { id: 'shop4', kind: 'fideos', x0: 1060, x1: 1270, doorX: 1180, doorW: 40, size: 'mediano' },
  { id: 'shop6', kind: 'bar', x0: 1300, x1: 1510, doorX: 1320, doorW: 40, size: 'mediano' },
  { id: 'shop7', kind: 'club', x0: 1520, x1: 1612, doorX: 1550, doorW: 30, size: 'pequeno' },
  { id: 'shop8', kind: 'recreativos', x0: 1700, x1: 2080, doorX: 1880, doorW: 50, size: 'ancho' },
];

/** a scripted minute of play: events on a timeline, the listener's path, the danger meter of bridge.js */
function gameScene(name) {
  const ev = [], marks = [];
  const at = (t, fn) => ev.push({ t, fn });
  const mark = (t, label) => marks.push({ t, label });
  let seconds = 30, title = name, path = (t) => 700, inside = () => [null, 0], music = 0.6, rain = 0.7;
  const kicks = [];          // [t, danger, duck]
  const shoot = (t, x, y, z, mat, hx) => {
    at(t, (a) => { a.play('gun', { x, y: y + 30, z, gain: 0.85, pitch: 0.04, prio: 3, echo: 0.45, wet: 0.35, near: 300 });
      a.play('casing', { x: x - 10, y, z, gain: 0.25, delay: 0.32 + 0.1 * Math.random(), prio: 0, near: 200 }); });
    at(t + 0.03, (a) => a.play(mat, { x: hx, y: y + 40, z: z + 10, gain: 0.45, prio: 1 }));
    kicks.push([t, 0.08, 0]);
  };
  const burst = (t0, n, x, mats, hx) => { for (let i = 0; i < n; i++) shoot(t0 + i * 0.11, x, 0, 0, mats[i % mats.length], hx + 8 * (i % 3)); };
  const boom = (t, x, y, z, E, lx) => {
    const d = Math.abs(x - lx), big = Math.min(1.3, E / 110), near = Math.max(0, 1 - d / 1600);
    const q = { x, y, z, radius: 4200, near: 310, travel: true, prio: 3 };
    at(t, (a) => {
      if (d < 1400) a.play('boom', { ...q, gain: 0.95 * big, rate: 1.06 - 0.18 * Math.min(1, E / 200), echo: 0.55, wet: 0.5 });
      a.play('boomFar', { ...q, gain: (d < 1400 ? 0.45 : 0.9) * big, rate: 0.95, echo: 0.8, wet: 0.8, radius: 9000 });
      if (E >= 60) a.play('debris', { ...q, gain: 0.55 * big, delay: 0.2, prio: 1 });
      if (E >= 120) a.play('debris', { ...q, gain: 0.4 * big, delay: 0.7, prio: 0, x: x + 40 });
      if (E >= 90 && d < 1500) a.hit(Math.min(1, big * (0.5 + 0.5 * near)));
    });
    kicks.push([t, 0.25 + 0.35 * big * near, Math.min(1, 0.4 + 0.6 * big) * (0.4 + 0.6 * near)]);
  };
  const brk = (t, name, x, y, z, g = 0.6) => at(t, (a) => a.play(name, { x, y, z, gain: g, prio: 1, pitch: 0.08 }));
  const steps = (t0, t1, every, surface, run) => { for (let t = t0; t < t1; t += every) at(t, (a, e) => a.play(typeof surface === 'function' ? surface(t) : surface, { x: e.state.listenerX, y: 0, z: e.state.listenerZ, gain: run ? 0.55 : 0.38, rate: run ? 1.04 : 1, pitch: 0.06, prio: 1, near: 200, room: !!e.state.insideShop && e.state.insideShop.k > 0.5 })); };
  const wet = (t) => (Math.sin(path(t) * 0.031) + Math.sin(path(t) * 0.0123 + 1.7) > 1.25 ? 'stepPuddle' : 'stepWet');

  if (name === 'calle') {
    title = 'la calle con lluvia y tráfico (caminando de x 560 a 900)';
    seconds = 32; rain = 0.75; music = 0.5;
    path = (t) => 560 + Math.min(340, Math.max(0, t - 2) * 13);
    steps(2.2, 28, 0.52, wet, false);
    at(6, (a, e) => e.canyon.flyover(e.now() + 0.05)); mark(6, 'coche volador');
    at(13, (a, e) => e.canyon.siren(e.now() + 0.05)); mark(13, 'sirena');
    at(19, (a, e) => e.canyon.announce(e.now() + 0.05)); mark(19, 'megafonía');
    at(24, (a, e) => e.canyon.flyover(e.now() + 0.05));
    at(26, (a) => a.trigger('thunder', { distance: 0.45 })); mark(26, 'trueno');
  } else if (name === 'locales') {
    title = 'entrar en el bar y en el club';
    seconds = 40; rain = 0.6; music = 0.5;
    path = (t) => (t < 4 ? 1220 + t * 25 : t < 5 ? 1320 : t < 15 ? 1320 + Math.sin((t - 5) * 0.4) * 30 : t < 16 ? 1320
      : t < 20 ? 1320 + (t - 16) * 57 : t < 33 ? 1548 + Math.sin((t - 20) * 0.5) * 12 : 1548 + (t - 33) * 30);
    inside = (t) => (t >= 5 && t < 15.6 ? ['shop6', Math.min(1, (t - 5) / 0.7, (15.6 - t) / 0.6)] : t >= 21 && t < 33.6 ? ['shop7', Math.min(1, (t - 21) / 0.8, (33.6 - t) / 0.6)] : [null, 0]);
    steps(0.2, 4, 0.5, wet); steps(5.6, 14.5, 0.7, 'stepWood'); steps(16.2, 20, 0.5, wet); steps(21.8, 32.5, 0.8, 'stepIn'); steps(34, 40, 0.5, wet);
    at(4.8, (a) => a.trigger('door', { x: 1320, gain: 0.5, creak: false })); mark(5, 'entra al bar');
    at(15.5, (a) => a.trigger('door', { x: 1320, gain: 0.4, creak: false })); mark(15.6, 'sale');
    mark(17, 'el club desde la calle');
    at(20.8, (a) => a.trigger('door', { x: 1550, gain: 0.5, creak: false })); mark(21, 'entra al club');
    mark(33.6, 'sale');
  } else if (name === 'combate') {
    title = 'tiroteo, granada, meteorito y destrucción';
    seconds = 36; rain = 0.5; music = 0.6;
    path = () => 700;
    burst(1.0, 6, 700, ['hitConcrete', 'hitBrick', 'hitConcrete'], 860); mark(1, 'ráfaga');
    burst(2.6, 5, 700, ['hitMetal', 'hitSheet'], 820);
    burst(3.9, 4, 700, ['hitGlass'], 900);
    brk(4.2, 'shatter', 900, 60, 20); brk(4.25, 'clatter', 905, 40, 20, 0.3);
    brk(5.0, 'pop', 670, 180, 26, 0.7); at(5.05, (a) => a.play('hiss', { x: 670, y: 180, z: 26, gain: 0.35 })); mark(5, 'neón');
    at(6.0, (a) => a.play('throw', { x: 700, y: 40, z: 0, gain: 0.35, rate: 1.2 })); mark(6, 'granada');
    at(6.6, (a) => a.play('bounce', { x: 860, y: 10, z: 20, gain: 0.55 })); at(6.95, (a) => a.play('bounce', { x: 880, y: 10, z: 22, gain: 0.45 }));
    boom(7.5, 890, 10, 20, 100, 700); brk(7.6, 'crumble', 900, 40, 30, 0.7); brk(7.7, 'shatter', 860, 90, 30, 0.6); brk(7.8, 'splinter', 930, 30, 25, 0.5); brk(8.0, 'clatter', 870, 20, 25, 0.5);
    burst(9.5, 8, 700, ['hitConcrete', 'hitWood'], 760);
    at(11.5, (a) => a.play('harpoon', { x: 700, y: 40, z: 0, gain: 1 })); at(11.8, (a) => a.play('clank', { x: 820, y: 90, z: 20, gain: 0.7 })); mark(11.5, 'arpón');
    at(13.0, (a) => a.play('fall', { x: 980, y: 300, z: 60, gain: 0.9, prio: 2, radius: 2600 })); mark(13, 'meteorito');
    boom(15.2, 980, 0, 60, 170, 700); brk(15.3, 'crumble', 980, 40, 60, 0.9); brk(15.4, 'shatter', 940, 120, 40, 0.8); brk(15.5, 'pop', 1000, 160, 36, 0.6); brk(15.6, 'snap', 960, 220, 40, 0.5); brk(15.9, 'rip', 1010, 80, 40, 0.5);
    at(15.2, (a) => a.setSpace({ reveal: 0.8 })); at(17.4, (a) => a.setSpace({ reveal: 0 })); mark(15.2, 'reveal');
    at(18.5, (a) => a.play('stomp', { x: 700, y: 0, z: 0, gain: 1, prio: 2 })); mark(18.5, 'pisotón');
    brk(18.8, 'shatter', 760, 70, 30, 0.6); brk(19, 'shatter', 640, 80, 30, 0.5);
    at(20.5, (a) => a.play('zap', { x: 780, y: 180, z: 30, gain: 0.8 })); at(20.75, (a) => a.play('zap', { x: 850, y: 160, z: 30, gain: 0.7 }));
    at(20.95, (a) => a.play('strike', { x: 820, y: 200, z: 30, gain: 0.9 })); brk(21.1, 'pop', 820, 200, 30, 0.7); mark(20.5, 'tormenta');
    at(23, (a, e) => { a.loopFire = a.loop('fire', { x: 880, y: 10, z: 20, gain: 0.9, radius: 900 }); }); mark(23, 'fuego');
    boom(24.5, 2600, 0, 200, 140, 700); mark(24.5, 'explosión lejana');
    burst(26, 6, 700, ['hitConcrete'], 840);
    at(31, (a) => { if (a.loopFire) a.loopFire.stop(2); });
  } else if (name === 'musica') {
    title = 'la música: explorar, tensión, combate y vuelta a la calma';
    seconds = 44; rain = 0.5; music = 0.85;
    path = () => 700;
    burst(13, 4, 700, ['hitConcrete'], 860); mark(13, 'tiros');
    burst(15, 6, 700, ['hitConcrete', 'hitMetal'], 860);
    boom(17.4, 900, 10, 20, 120, 700); mark(17.4, 'explosión');
    burst(19, 8, 700, ['hitConcrete'], 860); burst(21.5, 8, 700, ['hitBrick'], 860); boom(24, 980, 0, 60, 150, 700); burst(26, 6, 700, ['hitConcrete'], 840);
    mark(30, 'calma');
  }
  // the timeline of the bridge, every 1/30 s: listener, inside, danger meter -> combat / tension, duck
  const script = [];
  script.push({ t: 0, fn: (a, e) => {
    a.setRain(num('rain', rain)); a.setMusic(num('music', music)); a.setVolume(0.7);
    if (params.has('busmute')) for (const b of params.get('busmute').split(',')) a.setBusVolume(b, 0);
    a.setWorld({ vehicles: () => fakeCars(e.now()), targets: () => FAKE_TARGETS, addEmitter: (q) => a.addEmitter(q) });
    a.setShops(FAKE_SHOPS);
  } });
  for (const x of ev) script.push({ t: x.t, fn: x.fn });
  kicks.sort((p, q) => p[0] - q[0]);
  let danger = 0, duck = 0, ki = 0;
  for (let t = 0; t < seconds; t += 1 / 30) {
    while (ki < kicks.length && kicks[ki][0] <= t) { danger = Math.min(1.6, danger + kicks[ki][1]); duck = Math.max(duck, kicks[ki][2]); ki++; }
    danger = Math.max(0, danger - (1 / 30) * (danger > 0.8 ? 0.12 : 0.08));
    duck = Math.max(0, duck - (1 / 30) * 0.8);
    const [id, k] = inside(t), d = danger, du = duck, x = path(t), tt = t;
    script.push({ t: tt, fn: (a) => {
      a.setListener3(x, 0, id && k > 0.5 ? 40 : 0);
      a.setView(x + 60, 520);
      a.setInsideShop(id, k);
      a.setShelter(id ? k : 0);
      a.setSpace({ inside: id ? k : 0, combat: Math.min(1, d), tension: Math.min(1, d * 2.2), duck: du });
    } });
  }
  return { title, seconds, script, marks };
}

/** 16-bit stereo WAV, base64 */
function wavBase64(L, R, sr) {
  const n = L.length, buf = new ArrayBuffer(44 + n * 4), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 2, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    v.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
    v.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
  }
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function gameOffline() {
  const name = only.slice(5);
  const audio = createAudio({ seed: 7, game: true });
  const sc = gameScene(name);
  if (params.has('seconds')) sc.seconds = num('seconds', sc.seconds);
  const sr = num('sr', 48000);
  // ?trace=1: count the source nodes made, by the function that made them
  if (params.get('trace') === '1') {
    const count = window.__made = {};
    for (const k of ['createOscillator', 'createBufferSource', 'createConvolver', 'createBiquadFilter', 'createGain']) {
      const f = OfflineAudioContext.prototype[k] || BaseAudioContext.prototype[k];
      BaseAudioContext.prototype[k] = function (...a) { const st = (new Error().stack || '').split('\n')[2] || ''; const key = k + ' ' + st.trim().slice(3, 60); count[key] = (count[key] || 0) + 1; return f.apply(this, a); };
    }
  }
  // the assets first (their time is the load's, not the render's)
  const ta = performance.now();
  await audio.prepare(sr);
  const assetsMs = performance.now() - ta;
  const t0 = performance.now();
  const res = await audio.renderOffline(sc.seconds, sc.script, { sampleRate: sr, debug: true });
  const ms = performance.now() - t0;
  const L = res.left, R = res.right;
  const stats = computeStats(L, R, sr);
  drawReport(makeCanvas(), L, R, sr, { title: `${name} - ${sc.title}`, stats, t0: 0, marks: sc.marks });
  say(`GAME ${name}: ${sc.seconds} s rendered in ${ms.toFixed(0)} ms = ${(100 * ms / 1000 / sc.seconds).toFixed(1)} % of one core (offline, all modules), assets ${assetsMs.toFixed(0)} ms`);
  say(formatStats(stats, name));
  let pk = 0, nan = 0;
  for (let i = 0; i < L.length; i++) { const a = Math.abs(L[i]), b = Math.abs(R[i]); if (!(a <= 4) || !(b <= 4)) nan++; if (a > pk) pk = a; if (b > pk) pk = b; }
  say(`SAFETY peak ${(20 * Math.log10(pk + 1e-12)).toFixed(2)} dBFS, bad samples ${nan}`);
  const src = sourceStats(res.log.sources, sc.seconds);
  say(`SOURCES max ${src.max} at ${src.tMax.toFixed(1)} s, mean ${src.mean.toFixed(1)}, total ${src.total}`);
  const sections = {};
  for (const c of res.log.chords) sections[c.section] = (sections[c.section] || 0) + 1;
  say(`MUSIC bars by state: ${JSON.stringify(sections)}; first combat bar at ${(res.log.chords.find((c) => c.section === 'combat') || { t: -1 }).t.toFixed(2)} s`);
  if (window.__made) say('MADE ' + Object.entries(window.__made).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => v + ' ' + k).join('\n'));
  window.__wav = wavBase64(L, R, sr);
}

(only === 'live' ? live() : only.startsWith('game:') ? gameOffline() : offline()).then(
  () => { window.__ready = true; },
  (err) => {
    console.error('AUDIO ENTRY FAILED: ' + (err && err.stack ? err.stack : err));
    say('FAILED: ' + (err && err.stack ? err.stack : err));
    window.__ready = true;
  },
);
