// AZAHAR audio - THE SHOPS' RADIOS: a short original loop per style, rendered in plain JS at load time (synth.js) at
// half rate - each one is heard through a small speaker anyway (shops.js filters it live). Seamless loops of 4 bars.
//
//   jazz      the bar: a smoky electric piano on a ii-V-I-VI in C, a walking bass, brushes and the ride
//   citypop   the noodle bar and the kiosk: a bright square-wave tune over a drum machine
//   chip      the arcades: square and triangle chiptune, fast arpeggios
//   techno    the club: four on the floor, an off-beat bass, a dark stab
//   muzak     the 24 h supermarket, the laundry: soft keys and a vibraphone, no drums to speak of
//   rock      the workshop: a distorted riff on the Andalusian cadence, a drum kit
//   ambient   the capsule hotel, the clinic, the pharmacy: a slow pad and chimes
//
//   const radios = buildRadios(halfRate, rng)   // { style: { data: Float32Array, rate } }

import { createSynth } from './synth.js';
import { midiToFreq } from './dsp.js';

/** the styles and their tempo */
export const RADIO_STYLES = { jazz: 84, citypop: 108, chip: 140, techno: 124, muzak: 92, rock: 116, ambient: 60 };

/**
 * @param {number} sr  sample rate of the loops (about 24 kHz)
 * @param {import('./rng.js').Rng} rng
 */
export function buildRadios(sr, rng) {
  const out = {};
  for (const style of Object.keys(RADIO_STYLES)) out[style] = { data: render(style, sr, rng.fork(style)), rate: sr };
  return out;
}

function render(style, sr, rng) {
  const S = createSynth(sr, rng);
  const bpm = RADIO_STYLES[style], spb = 60 / bpm, bars = style === 'ambient' ? 3 : 4, len = bars * 4 * spb;
  const o = S.zeros(len + 2);   // a tail to fold back over the start (seamless)
  const at = (beat) => beat * spb;
  // ---- instruments (mono signals, added at a time)
  const note = (m, dur, kind, v) => {
    const f = midiToFreq(m);
    let x;
    if (kind === 'epiano') {
      x = S.modes(dur + 0.6, [[f, 0.7, dur * 0.7 + 0.2], [f * 2, 0.15, 0.3], [f * 7.1, 0.05, 0.05]], 0.002);
    } else if (kind === 'vibes') {
      x = S.modes(dur + 1, [[f, 0.6, 1.2], [f * 4, 0.2, 0.25], [f * 10, 0.05, 0.05]], 0.001);
      const trem = S.sweep(dur + 1, 5.5, 5.5);
      for (let i = 0; i < x.length; i++) x[i] *= 0.8 + 0.2 * trem[i];
    } else if (kind === 'square' || kind === 'pulse') {
      x = S.sweep(dur, f, f, dur, 'square');
      S.env(x, 0.003, kind === 'pulse' ? dur * 0.35 : dur * 0.6);
      S.lp(x, kind === 'pulse' ? 3000 : 5000);
    } else if (kind === 'tri') {
      x = S.sweep(dur, f, f, dur, 'tri');
      S.env(x, 0.003, dur * 0.7);
    } else if (kind === 'bass') {
      x = S.sweep(dur, f, f, dur, 'tri');
      S.mix(x, S.sweep(dur, f, f, dur, 'sine'), 0, 0.8);
      S.env(x, 0.005, dur * 0.5);
    } else if (kind === 'saw') {
      x = S.sweep(dur, f, f, dur, 'saw');
      S.mix(x, S.sweep(dur, f * 1.006, f * 1.006, dur, 'saw'), 0, 1);
      S.lp(x, 1600);
      S.env(x, 0.004, dur * 0.4);
    } else if (kind === 'power') {
      x = S.sweep(dur, f, f, dur, 'saw');
      S.mix(x, S.sweep(dur, f * 1.4983, f * 1.4983, dur, 'saw'), 0, 0.8);
      S.mix(x, S.sweep(dur, f * 2, f * 2, dur, 'saw'), 0, 0.5);
      S.sat(S.gain(x, 2.5), 3);
      S.lp(x, 2400);
      S.env(x, 0.004, dur * 0.9);
    } else { // pad
      x = S.sweep(dur, f, f, dur, 'saw');
      S.mix(x, S.sweep(dur, f * 1.004, f * 1.004, dur, 'saw'), 0, 1);
      S.lp(x, 900);
      S.shape(x, [[0, 0], [dur * 0.4, 1], [dur, 0]]);
    }
    return S.gain(x, v);
  };
  const add = (beat, m, dur, kind, v) => S.mix(o, note(m, dur * spb, kind, v), at(beat), 1);
  const kick = (beat, v = 1) => { const k = S.env(S.sweep(0.3, 120, 45, 0.08), 0.001, 0.1); S.mix(o, k, at(beat), v); };
  const snare = (beat, v = 1) => { const n = S.env(S.hp(S.noise(0.25), 1500), 0.001, 0.06); S.mix(n, S.env(S.sweep(0.1, 220, 180, 0.05), 0.001, 0.03), 0, 0.5); S.mix(o, n, at(beat), v * 0.6); };
  const hat = (beat, v = 1, open = false) => { const n = S.env(S.hp(S.noise(open ? 0.3 : 0.06), 7000), 0.0005, open ? 0.08 : 0.015); S.mix(o, n, at(beat), v * 0.35); };
  const brush = (beat, v = 1) => { const n = S.shape(S.bp(S.noise(0.3), 3500, 0.6), [[0, 0], [0.08, 1], [0.3, 0]]); S.mix(o, n, at(beat), v * 0.15); };
  const ride = (beat, v = 1) => { const r = S.modes(0.5, [[3150 * (0.97 + 0.06 * rng()), 0.3, 0.16], [4870, 0.2, 0.1], [6900, 0.15, 0.07]], 0.04); S.mix(r, S.env(S.hp(S.noise(0.5), 5000), 0.001, 0.12), 0, 0.25); S.mix(o, S.gain(r, 0.22 * v), at(beat), 1); };
  const chord = (beat, ms, dur, kind, v) => { for (const m of ms) add(beat, m, dur, kind, v); };

  if (style === 'jazz') {
    const prog = [[[62, 65, 69, 72, 76], 38], [[59, 65, 69, 71, 76], 43], [[59, 64, 67, 71, 74], 36], [[61, 65, 67, 70, 73], 45]];  // Dm9 G13 Cmaj9 A7b13
    prog.forEach(([ch, root], b) => {
      chord(b * 4 + (b % 2 ? 0.66 : 0), ch, 1.6, 'epiano', 0.11);
      chord(b * 4 + 2.66, ch.slice(1), 1, 'epiano', 0.07);
      const walk = [root, root + 4, root + 7, root + (b === 3 ? 1 : 5)];
      walk.forEach((m, k) => add(b * 4 + k, m - 12 + 12, 0.95, 'bass', 0.35));
      for (let k = 0; k < 4; k++) { ride(b * 4 + k, 0.8); if (k % 2) ride(b * 4 + k + 0.66, 0.5); brush(b * 4 + k, k % 2 ? 1 : 0.6); }
    });
    // a little melody on the vibes
    [[0, 76, 1.5], [1.66, 74, 0.33], [2, 72, 2], [4.66, 71, 1], [6, 74, 1.5], [8, 76, 1], [9, 79, 1], [10, 76, 2], [12.66, 73, 1], [14, 69, 2]]
      .forEach(([b, m, d]) => add(b, m, d, 'vibes', 0.12));
  } else if (style === 'citypop') {
    const prog = [[65, [57, 60, 64, 69]], [64, [55, 59, 62, 67]], [62, [57, 60, 64, 65]], [67, [55, 59, 62, 65]]];   // Fmaj7 Em7 Dm7 G7
    prog.forEach(([root, ch], b) => {
      for (let k = 0; k < 8; k++) add(b * 4 + k * 0.5, (k % 2 ? root : root - 12) - 12, 0.45, 'bass', 0.4);
      chord(b * 4 + 0.5, ch, 0.4, 'pulse', 0.07); chord(b * 4 + 1.5, ch, 0.4, 'pulse', 0.06); chord(b * 4 + 2.75, ch, 0.9, 'pulse', 0.07);
      for (let k = 0; k < 4; k++) { kick(b * 4 + k, k % 2 ? 0.5 : 0.9); if (k % 2) snare(b * 4 + k, 0.9); hat(b * 4 + k + 0.5, 0.8); hat(b * 4 + k, 0.4); }
    });
    [[0, 81, 0.5], [0.5, 79, 0.5], [1, 77, 1], [2, 76, 0.5], [2.5, 77, 1.5], [4, 79, 0.5], [4.5, 76, 0.5], [5, 74, 1.5], [7, 72, 1],
      [8, 74, 0.5], [8.5, 76, 0.5], [9, 77, 1], [10, 81, 2], [12, 79, 0.5], [12.5, 77, 0.5], [13, 74, 1], [14, 79, 2]]
      .forEach(([b, m, d]) => add(b, m, d, 'square', 0.1));
  } else if (style === 'chip') {
    const roots = [57, 53, 55, 52];   // Am F G E
    roots.forEach((r, b) => {
      const tri = [r, r + 3 + (b === 3 ? 1 : 0), r + 7];
      for (let k = 0; k < 16; k++) add(b * 4 + k * 0.25, tri[k % 3] + 12, 0.22, 'pulse', 0.08);
      for (let k = 0; k < 8; k++) add(b * 4 + k * 0.5, r - 12, 0.4, 'tri', 0.3);
      for (let k = 0; k < 4; k++) { hat(b * 4 + k + 0.5, 0.7); if (k % 2) snare(b * 4 + k, 0.5); else kick(b * 4 + k, 0.6); }
    });
    [[0, 81, 1], [1, 84, 0.5], [1.5, 83, 0.5], [2, 81, 1], [3, 76, 1], [4, 77, 1.5], [5.5, 76, 0.5], [6, 74, 2], [8, 79, 1], [9, 83, 1], [10, 86, 2],
      [12, 83, 0.5], [12.5, 81, 0.5], [13, 80, 1], [14, 76, 2]].forEach(([b, m, d]) => add(b, m, d, 'square', 0.09));
  } else if (style === 'techno') {
    for (let b = 0; b < 4; b++) {
      for (let k = 0; k < 4; k++) {
        kick(b * 4 + k, 1);
        hat(b * 4 + k + 0.5, 1, k % 2 === 1);
        add(b * 4 + k + 0.5, 38 + (b === 3 && k === 3 ? 3 : 0), 0.4, 'saw', 0.35);
        if (k % 2) snare(b * 4 + k, 0.35);
      }
      if (b % 2) chord(b * 4 + 1.75, [62, 65, 69], 0.3, 'saw', 0.12);
      chord(b * 4 + 3.5, [62, 65, 70], 0.25, 'saw', 0.08);
    }
  } else if (style === 'muzak') {
    const prog = [[[60, 64, 67, 71], 48], [[57, 60, 64, 67], 45], [[53, 57, 60, 64], 41], [[55, 59, 62, 65], 43]];   // Cmaj7 Am7 Fmaj7 G7
    prog.forEach(([ch, root], b) => {
      chord(b * 4, ch, 3.8, 'epiano', 0.08);
      add(b * 4, root, 1.8, 'bass', 0.3); add(b * 4 + 2, root + 7, 1.8, 'bass', 0.25);
      for (let k = 0; k < 4; k++) brush(b * 4 + k, 0.5);
    });
    [[0, 76, 1], [1, 79, 1], [2, 77, 2], [4, 76, 1], [5, 72, 1], [6, 74, 2], [8, 72, 1], [9, 69, 1], [10, 72, 2], [12, 74, 1.5], [13.5, 71, 0.5], [14, 72, 2]]
      .forEach(([b, m, d]) => add(b, m, d, 'vibes', 0.1));
  } else if (style === 'rock') {
    const roots = [50, 48, 46, 45];   // D C Bb A
    roots.forEach((r, b) => {
      add(b * 4, r - 12, 1.4, 'power', 0.16);
      add(b * 4 + 1.5, r - 12, 0.4, 'power', 0.12);
      add(b * 4 + 2, r - 12, 0.9, 'power', 0.14);
      add(b * 4 + 3, r - 12 + 2, 0.45, 'power', 0.11);
      add(b * 4 + 3.5, r - 12, 0.45, 'power', 0.11);
      for (let k = 0; k < 8; k++) add(b * 4 + k * 0.5, r - 24, 0.45, 'bass', 0.3);
      for (let k = 0; k < 4; k++) { kick(b * 4 + k, k % 2 ? 0.4 : 1); if (k % 2) snare(b * 4 + k, 1.2); hat(b * 4 + k, 0.6); hat(b * 4 + k + 0.5, 0.5); }
    });
  } else { // ambient
    [[50, 57, 62, 65, 69], [46, 53, 58, 62, 65], [48, 55, 60, 64, 67]].forEach((ch, b) => chord(b * 4, ch, 4.6, 'pad', 0.05));
    for (let k = 0; k < 6; k++) add(k * 2 + rng() * 0.5, rng.pick([74, 76, 77, 81, 84]), 3, 'vibes', 0.06);
  }
  // fold the tail over the start: a seamless loop of exactly `len`
  const n = S.N(len), res = o.subarray(0, n).slice();
  for (let i = n; i < o.length; i++) res[i - n] += o[i];
  S.dc(res);
  return S.norm(res, 0.85);
}
