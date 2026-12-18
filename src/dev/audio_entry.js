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
import { wavBase64 } from '../audio/wav.js';
import { renderLog } from '../audio/film.js';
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
    case 'action': {
      seconds = num('seconds', 22);
      title = 'ACTION: shots and hits by material, a grenade, rubble settling, breaks, a storey down, a blast at the camera';
      audio.setRain(num('rain', 0.6));
      audio.setMusic(0);
      for (let i = 0; i < 7; i++) at(1 + i * 0.11, 'trigger', 'shot', { x: 0, y: 34, z: 0 });
      const mats = ['cristal', 'metal', 'ladrillo', 'madera', 'chapa', 'hormigon', 'plastico'];
      for (let i = 0; i < 7; i++) at(1.05 + i * 0.11, 'trigger', 'impact', { x: 160 + 30 * i, y: 40, z: 38, mat: mats[i], energy: 30 });
      for (let i = 0; i < 20; i++) at(1.1 + i * 0.04, 'trigger', 'flyby', { pan: (i % 2 ? 1 : -1) * 0.5, near: 0.6 });
      at(3, 'trigger', 'explode', { x: 260, y: 20, z: 30, energy: 100, radius: 60 });
      for (let i = 0; i < 260; i++) at(3.4 + (i / 260) * 2.6 * Math.sqrt(i / 260), 'trigger', 'land', { x: 220 + (i * 37) % 120, y: 0, z: 30, mat: ['ladrillo', 'cristal', 'metal', 'hormigon'][i % 4], impact: 80 + (i * 53) % 300, size: i % 23 === 0 ? 300 : 12 });
      at(6.5, 'trigger', 'break', { x: 120, y: 60, z: 38, mat: 'cristal', count: 9 });
      at(7.0, 'trigger', 'break', { x: -80, y: 60, z: 38, mat: 'metal', count: 8 });
      at(7.4, 'trigger', 'break', { x: 40, y: 30, z: 38, mat: 'madera', count: 3 });
      at(7.8, 'trigger', 'break', { x: 200, y: 120, z: 40, mat: 'neon', count: 2 });
      at(8.2, 'trigger', 'pop', { x: 260, y: 140, z: 40 });
      at(9, 'trigger', 'collapse', { x: -300, y: 200, z: 60, width: 260 });
      for (let k = 0; k < 12; k++) at(13 + k * 0.33, 'trigger', 'step', { x: 0, y: 0, z: 0, surface: ['concrete', 'metal', 'wood', 'tile'][k >> 2 & 3], run: k > 6, wet: 0.7 });
      at(17, 'trigger', 'explode', { x: 70, y: 20, z: 0, energy: 170, radius: 90 });
      mark(1, 'shots'); mark(3, 'grenade'); mark(6.5, 'breaks'); mark(9, 'collapse'); mark(13, 'steps'); mark(17, 'blast at the lens');
      break;
    }
    case 'mayhem': {
      seconds = num('seconds', 12);
      title = 'MAYHEM: eight blasts in two seconds round the camera, a storey down, 900 landings, 40 breaks, carbine fire';
      audio.setRain(1);
      audio.setMusic(0.8);
      for (let i = 0; i < 8; i++) at(1 + i * 0.25, 'trigger', 'explode', { x: -300 + 85 * i, y: 20, z: (i % 3) * 20, energy: 90 + 20 * (i % 4), radius: 70 });
      at(2.2, 'trigger', 'collapse', { x: 100, y: 200, z: 60, width: 300 });
      for (let i = 0; i < 900; i++) at(1.3 + (i / 900) * 6, 'trigger', 'land', { x: -300 + (i * 61) % 600, y: 0, z: 20, mat: ['ladrillo', 'cristal', 'metal', 'hormigon', 'madera'][i % 5], impact: 60 + (i * 53) % 400, size: i % 17 === 0 ? 400 : 20 });
      for (let i = 0; i < 40; i++) at(1 + i * 0.1, 'trigger', 'break', { x: -200 + 10 * i, y: 60, z: 38, mat: ['cristal', 'ladrillo', 'metal', 'madera'][i % 4], count: 1 + (i % 9) });
      for (let i = 0; i < 40; i++) at(5 + i * 0.1, 'trigger', 'shot', { x: 0, y: 34, z: 0 });
      mark(1, 'blasts'); mark(2.2, 'collapse'); mark(5, 'carbine');
      break;
    }
    case 'foley': {
      seconds = num('seconds', 16);
      title = 'FOLEY: jump, land, slide, grab, climb, mantle, coat, gadgets, a car crash, fire, the weapon menu, the options menu';
      audio.setRain(0.4);
      audio.setMusic(0);
      const P = { x: 0, y: 0, z: 0 };
      at(0.5, 'trigger', 'jump', { ...P, kind: 'jump' }); at(1.1, 'trigger', 'land2', { ...P, k: 0.8, wet: 0.7 });
      at(1.6, 'trigger', 'jump', { ...P, kind: 'double' }); at(2.3, 'trigger', 'land2', { ...P, k: 1, roll: true, surface: 'metal' });
      at(2.9, 'trigger', 'slide', { ...P, wet: 0.8 }); at(3.8, 'trigger', 'grab', { ...P, kind: 'ladder' });
      for (let i = 0; i < 5; i++) at(4.1 + i * 0.32, 'trigger', 'climb', { ...P, kind: 'ladder' });
      at(5.9, 'trigger', 'mantle', P);
      for (let i = 0; i < 6; i++) at(6.4 + i * 0.15, 'trigger', 'rustle', { ...P, k: 0.2 });
      at(7.4, 'trigger', 'gadget', { ...P, kind: 'charge' }); at(7.9, 'trigger', 'gadget', P);
      at(8.3, 'trigger', 'crash', { x: 150, y: 10, z: -72 });
      at(8.5, 'addEmitter', { id: 'al', type: 'alarm', x: 150, y: 10, z: -72 });
      at(9.0, 'trigger', 'ignite', { x: -120, y: 10, z: 20 });
      at(9.0, 'addEmitter', { id: 'fi', type: 'fire', x: -120, y: 10, z: 20, intensity: 1 });
      at(10.5, 'removeEmitter', 'al');
      at(11, 'trigger', 'ui2', { kind: 'wheelOpen' }); at(11, 'trigger', 'wheel', { on: true }); at(11, 'setTimeScale', 0.1);
      for (let i = 0; i < 4; i++) at(11.4 + i * 0.25, 'trigger', 'ui2', { kind: 'wheelHover' });
      at(12.6, 'trigger', 'ui2', { kind: 'wheelPick' }); at(12.6, 'trigger', 'ui2', { kind: 'wheelClose' });
      at(12.6, 'trigger', 'wheel', { on: false }); at(12.6, 'setTimeScale', 1);
      at(13.4, 'trigger', 'ui2', { kind: 'menuOpen' });
      for (let i = 0; i < 5; i++) at(13.7 + i * 0.12, 'trigger', 'ui2', { kind: 'menuTick' });
      at(14.6, 'trigger', 'ui2', { kind: 'menuClose' }); at(15, 'removeEmitter', 'fi');
      ['arpon', 'iman', 'mazo', 'onda', 'sierra'].forEach((w, i) => at(3 + 0.2 * i, 'trigger', 'weapon', { id: w, phase: 'fire', ...P }));
      mark(0.5, 'body'); mark(3.8, 'climb'); mark(8.3, 'crash'); mark(9, 'fire'); mark(11, 'wheel'); mark(13.4, 'menu');
      break;
    }
    case 'powers': {
      const ids = ['poder-1', 'poder-2', 'poder-3', 'poder-4', 'poder-5', 'poder-6', 'poder-telequinesis', 'poder-tornado', 'poder-congelar',
        'poder-pulso', 'poder-tormenta-local', 'poder-granizo', 'poder-huracan'];
      seconds = num('seconds', ids.length * 4 + 3);
      title = 'POWERS: the thirteen, one every 4 s (target 220 px to the right)';
      audio.setRain(0.3);
      audio.setMusic(0);
      ids.forEach((id, i) => { at(1 + i * 4, 'trigger', 'power', { id, x: 220, y: 40, z: 10, px: 0, py: 34, pz: 0, dir: 1, dur: 1.35 }); mark(1 + i * 4, id.replace('poder-', '')); });
      break;
    }
    case 'street3d': {
      seconds = num('seconds', 30);
      title = 'STREET 3D: cars and hover cars passing (Doppler), flyers, venues through walls, rain on metal and glass, a room at 18 s';
      audio.setRain(0.7);
      audio.setMusic(0);
      audio.setWind(0.3);
      audio.setListener(0, 30, 0, 0.62);
      at(0, 'addEmitter', { id: 'club', type: 'venue', kind: 'club', x: 260, y: 20, z: 60, room: 'shop9' });
      at(0, 'setVenue', 'shop9', { door: 250, open: 0 });
      at(0, 'addEmitter', { id: 'bar', type: 'venue', kind: 'bar', x: -300, y: 20, z: 60, room: 'shop8' });
      at(0, 'setVenue', 'shop8', { door: -300, open: 0 });
      at(0, 'addEmitter', { type: 'neon', x: 60, y: 120, z: 30 });
      at(0, 'addEmitter', { type: 'ac', x: -120, y: 160, z: 36 });
      at(0, 'addEmitter', { type: 'rainSurface', surface: 'metal', x: 90, y: 90, z: 20 });
      at(0, 'addEmitter', { type: 'rainSurface', surface: 'glass', x: -60, y: 40, z: 38 });
      at(0, 'addEmitter', { type: 'gutter', x: 180, y: 0, z: 34 });
      at(0, 'addEmitter', { type: 'fire', x: -200, y: 0, z: 20, intensity: 0.8 });
      at(0, 'addEmitter', { id: 'car', type: 'car', model: 'sedan', x: -1100, y: -6, z: -72, vx: 155, speed: 155 });
      at(0, 'addEmitter', { id: 'hov', type: 'hover', x: 1300, y: 40, z: -86, vx: -230, speed: 230 });
      at(0, 'addEmitter', { id: 'fly', type: 'flyer', x: -1600, y: 300, z: -21, vx: 160 });
      for (let k = 0; k * 0.05 < seconds; k++) {
        const t = k * 0.05;
        at(t, 'setEmitter', 'car', { x: -1100 + 155 * t * 1.6 });
        at(t, 'setEmitter', 'hov', { x: 1300 - 230 * t * 1.4 });
        at(t, 'setEmitter', 'fly', { x: -1600 + 160 * t * 2 });
        const lx = t < 14 ? -300 + 40 * t : 260;
        at(t, 'setListener', lx, 30, 0, 0.62);
      }
      at(18, 'setSpace', 'room', 'shop9');
      at(18, 'setListener', 260, 30, 70, 0.62);
      at(24, 'setSpace', 'street', null);
      at(24, 'setListener', 260, 30, 0, 0.62);
      mark(0, 'street'); mark(14, 'club door'); mark(18, 'inside the club'); mark(24, 'out');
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
  // the render as a 16-bit WAV (base64) for tools/sound.cjs (wav=1)
  if (params.get('wav') === '1') window.__wav = wavBase64(res.left, res.right, sr);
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

/** only=remix: a film's log (tools/sound.cjs remix sets window.__remix = { log, from, to }) rendered with the mix as it is now. */
async function remix() {
  while (!window.__remix) await new Promise((r) => setTimeout(r, 50));
  const { log, from, to } = window.__remix;
  const r = await renderLog(log, from, to, { seed: 7 });
  say('REMIX ' + r.report);
  window.__wav = r.wav;
}

(only === 'live' ? live() : only === 'remix' ? remix() : offline()).then(
  () => { window.__ready = true; },
  (err) => {
    console.error('AUDIO ENTRY FAILED: ' + (err && err.stack ? err.stack : err));
    say('FAILED: ' + (err && err.stack ? err.stack : err));
    window.__ready = true;
  },
);
