// AZAHAR audio - THE SCORE: the game's own music, adaptive, in layers. Dark synth-wave over the rain, made live with
// Web Audio oscillators (pads, bass, arpeggio, lead) and the drum kit of the sample bank (bank.js). Original: D minor,
// 96 BPM, with the Andalusian cadence (D minor - C - B flat - A) driving the fight - the azahar in the canyon.
//
// FOUR STATES, chosen at every bar line (the changes fall on the bar), from state.combat / state.tension / inside:
//   explore   slow, rainy: a warm detuned pad, a sub, a sparse arpeggio through a ping-pong delay, the theme on a soft
//             lead every other phrase; a distant heartbeat kick and brushed hats (8 bars: Dm9 Bbmaj9 Gm9 A7sus-A7)
//   tension   a pedal on D, a pulsing eighth-note bass, ticking hats, struck iron (Dm  Eb/D  Dm  Bbm/D)
//   combat    industrial: driving sixteenth bass (saturated), syncopated distorted kick, crushed snare, toms, iron,
//             the pad pumping with the kick, a bright arpeggio (Dm C Bb A, a bar each)
//   inside    in a shop the score steps back (a low-pass and down): the shop's own radio takes over (shops.js)
// Going into the fight from calm: the remaining beats of the bar get a tom fill. Big blasts: hit(k) plays a sub drop
// with a struck girder at once (engine ducks the music under the blast through state.duck).
//
// Interface used by engine.js / audio.js (the same as music.js): start(t), update(now), pump(now, horizon), and
// t0, spb, bpm, curSection, curChord.

import { gain, biquadNode, chain } from './graph.js';
import { midiToFreq } from './dsp.js';

export const SCORE_BPM = 96;

/** chords: [name, bass midi, pad voicing (4 midi), arp pool] */
const C = (name, bass, pad, arp) => ({ name, bass, pad, arp: arp || pad.map((m) => m + 12) });
const PROG = {
  explore: [
    [C('Dm9', 38, [53, 57, 60, 64], [62, 65, 69, 72, 76]), 2],
    [C('Bbmaj9', 34, [53, 57, 60, 62], [58, 62, 65, 69, 72]), 2],
    [C('Gm9', 31, [53, 57, 58, 62], [55, 58, 62, 65, 69]), 2],
    [C('A7sus4', 33, [52, 55, 57, 62], [57, 62, 64, 67, 69]), 1],
    [C('A7', 33, [52, 55, 57, 61], [57, 61, 64, 67, 69]), 1],
  ],
  tension: [
    [C('Dm', 38, [50, 53, 57, 62], [62, 65, 69, 74]), 1],
    [C('Eb/D', 38, [51, 55, 58, 63], [63, 67, 70, 75]), 1],
    [C('Dm', 38, [50, 53, 57, 62], [62, 65, 69, 74]), 1],
    [C('Bbm/D', 38, [49, 53, 58, 61], [61, 65, 70, 73]), 1],
  ],
  combat: [
    [C('Dm', 38, [50, 53, 57, 62], [62, 65, 69, 74, 77]), 1],
    [C('C', 36, [48, 52, 55, 60], [60, 64, 67, 72, 76]), 1],
    [C('Bb', 34, [50, 53, 58, 62], [58, 62, 65, 70, 74]), 1],
    [C('A', 33, [49, 52, 57, 61], [57, 61, 64, 69, 73]), 1],
  ],
};
/** the theme (explore, every other phrase): [beat in the 32-beat phrase, length in beats, midi] */
const THEME = [
  [0, 1.5, 69], [1.5, 0.5, 72], [2, 1, 69], [3, 1, 67], [4, 3, 65], [7, 1, 64],
  [8, 1.5, 62], [9.5, 0.5, 65], [10, 2, 69], [12, 1, 67], [13, 1, 65], [14, 2, 64],
  [16, 1.5, 70], [17.5, 0.5, 69], [18, 1, 67], [19, 1, 65], [20, 3, 69],
  [24, 2, 76], [26, 1, 74], [27, 1, 73], [28, 4, 69],
];
/** layer levels per state: pad, sub, bass (pulse), arp, lead, drums */
const MIX = {
  explore: { pad: 0.95, sub: 0.42, bass: 0, arp: 0.6, lead: 0.7, drums: 0.35 },
  tension: { pad: 0.7, sub: 0.32, bass: 0.5, arp: 0.55, lead: 0, drums: 0.7 },
  combat: { pad: 0.6, sub: 0.18, bass: 0.42, arp: 0.65, lead: 0, drums: 0.85 },
};

export class Score {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine, opts = {}) {
    const e = this.e = engine, ctx = e.ctx;
    this.rng = e.rng.fork('score');
    this.bpm = opts.bpm > 60 ? opts.bpm : SCORE_BPM;
    this.spb = 60 / this.bpm;
    this.t0 = 0;
    this.curSection = 'explore';
    this.curChord = 'Dm9';
    this.section = 'explore';
    this.started = false;
    this.step = 0;          // sixteenth index from t0
    this.barInProg = 0;     // bar index inside the current progression
    this.phrase = 0;
    this.pending = null;
    this.calmBars = 0;
    this.chord = PROG.explore[0][0];

    // ---- the score's own mix: layers -> master (inside low-pass) -> music bus (dry + hall)
    const bus = e.buses.music;
    this.out = gain(ctx, 0.42);
    this.lp = biquadNode(ctx, 'lowpass', 18000, 0.5);
    this.dry = gain(ctx, 1);
    this.wet = gain(ctx, 0.32);
    chain(this.out, this.lp, this.dry, bus.dry);
    chain(this.lp, this.wet, bus.wet);
    // ping-pong delay (dotted eighth) for the arpeggio and the lead
    this.delayIn = gain(ctx, 1);
    const dl = ctx.createDelay(2), dr = ctx.createDelay(2), dlp = biquadNode(ctx, 'lowpass', 3200, 0.5), fb = gain(ctx, 0.42);
    dl.delayTime.value = this.spb * 0.75; dr.delayTime.value = this.spb * 0.75;
    const merger = ctx.createChannelMerger(2), dOut = gain(ctx, 0.5);
    chain(this.delayIn, dl, dlp, dr, fb, dl);
    dl.connect(merger, 0, 0); dr.connect(merger, 0, 1);
    chain(merger, dOut, this.out);

    // layers
    const layer = (lv) => { const g = gain(ctx, lv); g.connect(this.out); return g; };
    this.L = { pad: layer(0), sub: layer(0), bass: layer(0), arp: layer(0), lead: layer(0), drums: layer(0) };

    // ---- the pad: 4 voices x 2 detuned saws, one moving low-pass; it glides from chord to chord
    this.padLP = biquadNode(ctx, 'lowpass', 1100, 0.9);
    this.padPump = gain(ctx, 1);
    chain(this.padLP, this.padPump, this.L.pad);
    const padHP = biquadNode(ctx, 'highpass', 110, 0.6);
    padHP.connect(this.padLP);
    this.padOsc = [];
    for (let v = 0; v < 4; v++) {
      for (const det of [-7, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = det + (this.rng() - 0.5) * 3;
        const g = gain(ctx, 0.055);
        chain(o, g, padHP);
        this.padOsc.push({ o, v });
      }
    }
    // ---- the sub: a sine and a soft triangle an octave up, always on; notes are envelopes on its gain
    this.subOsc = ctx.createOscillator();
    this.subOsc.type = 'sine';
    this.subTri = ctx.createOscillator();
    this.subTri.type = 'triangle';
    this.subEnv = gain(ctx, 0);
    const triG = gain(ctx, 0.18), subLP = biquadNode(ctx, 'lowpass', 400, 0.7);
    chain(this.subOsc, this.subEnv);
    chain(this.subTri, triG, subLP, this.subEnv);
    this.subEnv.connect(this.L.sub);
    // ---- the pulse bass: two saws, a low-pass with an envelope per note, saturation
    this.bassOsc = [ctx.createOscillator(), ctx.createOscillator()];
    this.bassOsc[0].type = 'sawtooth'; this.bassOsc[1].type = 'square';
    this.bassOsc[1].detune.value = -1200;
    this.bassLP = biquadNode(ctx, 'lowpass', 300, 4);
    this.bassEnv = gain(ctx, 0);
    const sh = ctx.createWaveShaper();
    sh.curve = satCurve(2.2);
    const bassMix = gain(ctx, 0.5), bassMix2 = gain(ctx, 0.25);
    chain(this.bassOsc[0], bassMix, this.bassLP);
    chain(this.bassOsc[1], bassMix2, this.bassLP);
    chain(this.bassLP, this.bassEnv, sh, gain(ctx, 0.55), this.L.bass);
    // ---- the arpeggio's tone colour (shared filter)
    this.arpLP = biquadNode(ctx, 'lowpass', 2400, 1.5);
    this.arpOut = gain(ctx, 1);
    chain(this.arpLP, this.arpOut, this.L.arp);
    chain(this.arpOut, gain(ctx, 0.6), this.delayIn);
    // ---- the lead: vibrato LFO shared by all notes
    this.vib = ctx.createOscillator();
    this.vib.frequency.value = 5.2;
    this.vibDepth = gain(ctx, 9);   // cents
    this.vib.connect(this.vibDepth);
    this.leadOut = gain(ctx, 1);
    const leadLP = biquadNode(ctx, 'lowpass', 3000, 0.7);
    chain(this.leadOut, leadLP, this.L.lead);
    chain(leadLP, gain(ctx, 0.5), this.delayIn);
    // ---- drums
    this.drumBus = gain(ctx, 1);
    this.drumBus.connect(this.L.drums);
    this.always = [...this.padOsc.map((p) => p.o), this.subOsc, this.subTri, ...this.bassOsc, this.vib];
  }

  start(t) {
    if (this.started) return;
    this.started = true;
    this.t0 = t;
    for (const o of this.always) o.start(t);
    this.e.noteSources(this.always.length, t, Infinity);
    this.setChord(PROG.explore[0][0], t, 0.01);
    // the pad's slow filter drift
    this.e.mover(this.padLP.frequency, t, 1100, 700, 1700, 3, 7, this.rng.fork('padlp'));
    this.next = t;
    this.setLevels('explore', t + 0.05, 2.5);
  }

  /** the state the game asks for now (see the header) */
  want() {
    const s = this.e.state, c = s.combat || 0, ten = s.tension || 0;
    if (c > 0.5) return 'combat';
    if (c > 0.12 || ten > 0.4) return 'tension';
    return 'explore';
  }

  update(now) {
    const s = this.e.state, inside = s.inside || 0;
    // inside a shop: the score steps back behind the shop's radio
    this.lp.frequency.setTargetAtTime(18000 * Math.pow(650 / 18000, inside * 0.9), now, 0.3);
    this.out.gain.setTargetAtTime(0.42 * (1 - 0.55 * inside) * (1 - 0.25 * (this.section === 'combat' ? 1 : 0)), now, 0.3);
  }

  setLevels(section, t, tau = 0.6) {
    const m = MIX[section];
    for (const k in m) this.L[k].gain.setTargetAtTime(m[k] * (k === 'lead' ? (this.phrase % 2 ? 0 : 1) : 1), t, tau);
  }

  setChord(ch, t, glide = 0.08) {
    this.chord = ch;
    this.curChord = ch.name;
    for (const { o, v } of this.padOsc) o.frequency.setTargetAtTime(midiToFreq(ch.pad[v]), t, glide);
    this.subOsc.frequency.setTargetAtTime(midiToFreq(ch.bass), t, 0.03);
    this.subTri.frequency.setTargetAtTime(midiToFreq(ch.bass + 12), t, 0.03);
    this.bassOsc[0].frequency.setTargetAtTime(midiToFreq(ch.bass + 12), t, 0.01);
    this.bassOsc[1].frequency.setTargetAtTime(midiToFreq(ch.bass + 12), t, 0.01);
    if (this.e.log) this.e.log.chords.push({ t, name: ch.name, beats: 4, section: this.section });
  }

  /** a big blast: a sub drop and a struck girder, at once (k 0..1) */
  hit(k = 1) {
    if (!this.started || !this.e.canSchedule()) return;
    const now = this.e.now() + 0.01;
    this.drum('impact', now, 0.9 * k, 0, this.L.drums.gain.value < 0.2 ? this.out : this.drumBus);
  }

  pump(now, horizon) {
    if (!this.started) return;
    const s16 = this.spb / 4;
    let guard = 0;
    while (this.next < horizon && guard++ < 64) {
      let t = this.next;
      if (t < now - 0.05) {
        // fell behind (a stalled tab): skip ahead to the next sixteenth after now
        const k = Math.ceil((now - this.t0) / s16);
        this.step = k;
        this.next = this.t0 + k * s16;
        continue;
      }
      this.tickStep(this.step, Math.max(t, now));
      this.step++;
      this.next = this.t0 + this.step * s16;
    }
  }

  /** one sixteenth: bar logic on the first, then the parts */
  tickStep(step, t) {
    const sb = step % 16, beat = sb / 4;
    if (sb === 0) this.bar(t);
    else if (sb === 8 && this.pending === null) {
      // half-way through a bar of calm going to the fight: commit now, fill the rest of the bar with toms
      const w = this.want();
      if (w === 'combat' && this.section !== 'combat') { this.pending = 'combat'; this.fill = true; }
    }
    const sec = this.section, ch = this.chord, rng = this.rng, spb = this.spb;
    // ---- drums
    if (this.fill && sb >= 8) {
      if (sb % 2 === 0 || sb >= 12) this.drum('tom', t, 0.55 + 0.03 * sb, sb < 12 ? 0 : 1);
      if (sb === 15) this.drum('riser', t - 1.2 * spb, 0.25, 0);
    } else if (sec === 'explore') {
      if (sb === 0 || (sb === 10 && this.barInProg % 2)) this.drum('kick', t, 0.45, 0);
      if (sb % 4 === 2) this.drum('hat', t, 0.12 + 0.05 * rng(), 0, null, 0.85 + 0.1 * rng());
      if (sb === 12 && this.barInProg % 2) this.drum('snare', t, 0.18, 0);
    } else if (sec === 'tension') {
      if (sb % 4 === 0) this.drum('kick', t, 0.55, 0);
      this.drum('hat', t, (sb % 4 === 2 ? 0.2 : 0.09) * (0.8 + 0.4 * rng()), 1);
      if (sb === 6 || (sb === 14 && rng() < 0.5)) this.drum('iron', t, 0.22, rng.int(3), null, 0.95 + 0.1 * rng());
      if (sb === 12) this.drum('clap', t, 0.25, 0);
    } else {
      const K = [0, 3, 6, 8, 10, 11, 14];
      if (K.indexOf(sb) >= 0 && (sb !== 11 || this.barInProg % 2)) { this.drum('kick', t, sb === 0 || sb === 8 ? 0.7 : 0.5, 1); this.pump2(t); }
      if (sb === 4 || sb === 12) { this.drum('snare', t, 0.7, 1); this.drum('clap', t, 0.3, 0); }
      this.drum('hat', t, (sb % 2 ? 0.1 : 0.2) * (0.8 + 0.4 * rng()), sb % 8 === 6 ? 2 : 1);
      if (sb === 2 || sb === 13) this.drum('iron', t, 0.28, rng.int(3), null, 0.9 + 0.2 * rng());
      if (this.barInProg === 3 && sb >= 12) this.drum('tom', t, 0.45, sb % 2);
    }
    // ---- sub (explore: long notes; tension: on the beat)
    if (sec === 'explore' && (sb === 0 || sb === 8)) this.subNote(t, spb * 2 * 0.95, 0.7);
    if (sec === 'tension' && sb % 4 === 0) this.subNote(t, spb * 0.9, 0.6);
    if (sec === 'combat' && (sb === 0 || sb === 8)) this.subNote(t, spb * 1.8, 0.5);
    // ---- pulse bass
    if (sec === 'tension' && sb % 2 === 0) this.bassNote(t, s16(spb) * 1.6, sb % 8 === 0 ? 1 : 0.7, 0, 500);
    if (sec === 'combat') {
      const oct = sb === 6 || sb === 14 ? 12 : 0;
      this.bassNote(t, s16(spb) * 0.85, sb % 4 === 0 ? 1 : 0.75, oct, sb % 4 === 0 ? 1400 : 900);
    }
    // ---- arpeggio
    const pool = ch.arp;
    if (sec === 'explore' && sb % 2 === 0) {
      const pat = [0, 2, 1, 3, 2, 4, 1, 2];
      if (rng() < 0.85) this.arpNote(t, pool[pat[(sb / 2) % 8] % pool.length], spb * 0.45, 0.22, 'triangle');
    } else if (sec === 'tension') {
      const pat = [0, 1, 2, 1, 3, 2, 1, 2, 0, 1, 2, 3, 2, 1, 2, 1];
      this.arpNote(t, pool[pat[sb] % pool.length] - (sb % 4 === 0 ? 12 : 0), spb * 0.2, 0.16, 'square');
    } else if (sec === 'combat') {
      const pat = [0, 2, 4, 2, 1, 3, 4, 3, 0, 2, 4, 2, 1, 3, 2, 4];
      this.arpNote(t, pool[pat[sb] % pool.length], spb * 0.2, 0.17, 'sawtooth');
    }
    // ---- the theme
    if (sec === 'explore' && this.phrase % 2 === 0) {
      const pb = this.barInProg * 4 + beat;
      for (const [b, len, m] of THEME) if (Math.abs(b - pb) < 1e-6) this.leadNote(t, m, len * spb * 0.97);
    }
    void beat;
  }

  /** the bar line: decide the state, move along the progression */
  bar(t) {
    const w = this.pending || this.want();
    this.pending = null;
    this.fill = false;
    // leaving the fight takes a little calm first (two bars of wanting less)
    let next = w;
    if (this.section === 'combat' && w !== 'combat') { this.calmBars++; if (this.calmBars < 2) next = 'combat'; }
    else this.calmBars = 0;
    if (next !== this.section) {
      this.section = next;
      this.curSection = next;
      this.barInProg = 0;
      this.setLevels(next, t, next === 'combat' ? 0.05 : 0.9);
      // the arpeggio's colour per state
      this.arpLP.frequency.setTargetAtTime(next === 'combat' ? 4200 : next === 'tension' ? 2600 : 1900, t, 0.3);
      if (next === 'combat') this.drum('iron', t, 0.5, 0);
    } else {
      const P = PROG[this.section];
      const total = P.reduce((a, p) => a + p[1], 0);
      this.barInProg = (this.barInProg + 1) % total;
      if (this.barInProg === 0) { this.phrase++; this.setLevels(this.section, t, 1.5); }
    }
    // the chord of this bar
    const P = PROG[this.section];
    let acc = 0, ch = P[0][0];
    for (const [c, bars] of P) { if (this.barInProg < acc + bars) { ch = c; break; } acc += bars; }
    if (ch !== this.chord) this.setChord(ch, t, this.section === 'combat' ? 0.015 : 0.09);
    if (this.e.log) this.e.log.chords.push({ t, name: ch.name, beats: 4, section: this.section });
  }

  drum(name, t, level, variant = 0, dest = null, rate = 1) {
    const e = this.e, ctx = e.ctx, fx = e.fxPlayer;
    if (!fx) return;
    const buf = fx.buffer(name, variant);
    if (!buf) return;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.playbackRate.value = rate;
    const g = gain(ctx, level);
    chain(s, g, dest || this.drumBus);
    s.start(t);
    s.stop(t + buf.duration / rate + 0.01);
    e.track([s], [g], t, t + buf.duration / rate);
  }

  /** the pad and sub duck with each kick of the fight (side-chain feel) */
  pump2(t) {
    const p = this.padPump.gain;
    p.setValueAtTime(1, t);
    p.linearRampToValueAtTime(0.45, t + 0.012);
    p.setTargetAtTime(1, t + 0.03, 0.09);
  }

  subNote(t, dur, v) {
    const g = this.subEnv.gain;
    g.setTargetAtTime(v, t, 0.012);
    g.setTargetAtTime(0, t + dur * 0.85, 0.06);
  }

  bassNote(t, dur, v, oct, cut) {
    const f0 = midiToFreq(this.chord.bass + 12 + oct);
    for (const o of this.bassOsc) o.frequency.setValueAtTime(f0, t);
    const g = this.bassEnv.gain, f = this.bassLP.frequency;
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(v, t + 0.004);
    g.setTargetAtTime(0, t + dur, 0.015);
    f.setValueAtTime(cut, t);
    f.setTargetAtTime(160, t + 0.005, dur * 0.5);
  }

  arpNote(t, midi, dur, v, type) {
    const ctx = this.e.ctx, o = ctx.createOscillator(), g = gain(ctx, 0);
    o.type = type;
    o.frequency.value = midiToFreq(midi);
    o.detune.value = (this.rng() - 0.5) * 6;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + 0.004);
    g.gain.setTargetAtTime(0, t + 0.01, dur * 0.45);
    chain(o, g, this.arpLP);
    const end = t + dur * 2.6;
    o.start(t); o.stop(end);
    this.e.track([o], [g], t, end);
    if (this.e.log) this.e.log.notes.push({ t, kind: 'arp', midi, vel: v });
  }

  leadNote(t, midi, dur) {
    const ctx = this.e.ctx, f = midiToFreq(midi);
    const a = ctx.createOscillator(), b = ctx.createOscillator(), g = gain(ctx, 0), gb = gain(ctx, 0.25);
    a.type = 'triangle'; b.type = 'sine';
    a.frequency.value = f; b.frequency.value = f * 2;
    // the vibrato comes in late on long notes
    const vd = gain(ctx, 0);
    this.vibDepth.connect(vd);
    vd.connect(a.detune); vd.connect(b.detune);
    vd.gain.setValueAtTime(0, t);
    vd.gain.linearRampToValueAtTime(dur > 0.8 ? 1 : 0.3, t + Math.min(dur, 0.9));
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.26, t + 0.03);
    g.gain.setTargetAtTime(0.18, t + 0.05, 0.3);
    g.gain.setTargetAtTime(0, t + dur, 0.12);
    chain(a, g, this.leadOut);
    chain(b, gb, g);
    const end = t + dur + 0.8;
    a.start(t); b.start(t); a.stop(end); b.stop(end);
    this.e.track([a, b], [g, gb, vd], t, end, [[this.vibDepth, vd]]);
    if (this.e.log) this.e.log.notes.push({ t, kind: 'lead', midi, vel: 0.26 });
  }
}

const s16 = (spb) => spb / 4;

/** a soft-clipping curve for the bass */
function satCurve(drive) {
  const n = 1024, c = new Float32Array(n), k = 1 / Math.tanh(drive);
  for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = Math.tanh(x * drive) * k; }
  return c;
}
