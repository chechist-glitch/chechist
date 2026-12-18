// AZAHAR audio - builds every raw sound asset of the game in plain JS (no AudioContext needed): noise loops,
// rain / water / crowd textures, one-shot grains, the plucked-string set of the guitar and the reverb impulse
// response. The work is cut into small steps with a pause between them, so it never freezes a frame.

import { createRng } from './rng.js';
import { whiteNoise, pinkNoise, brownNoise, crossfadeLoop, filter, midiToFreq } from './dsp.js';
import { pluckNylon } from './strings.js';
import { buildBank } from './bank.js';
import { buildRadios } from './radio.js';
import {
  makeRainPatter, makeFabricPatter, makeDrips, makeFountain, makeSizzle, makeVoices, makeClinks, makeCrackles,
  makeRattle, makeClack, makeImpulseResponse,
} from './textures.js';

/** Lowest and highest MIDI note of the guitar (E2 .. F5). */
export const GUITAR_LOW = 40;
export const GUITAR_HIGH = 77;

/** Pitch classes the guitar can ever play: A natural minor plus G# (E Phrygian dominant). */
export const GUITAR_PITCH_CLASSES = [9, 11, 0, 2, 4, 5, 7, 8];

/**
 * @typedef {Object} RawAssets
 * @property {number} sampleRate       rate of everything except the *Half assets
 * @property {number} halfRate         rate of the band-limited assets (guitar, voices): about sampleRate / 2
 * @property {Float32Array} white      2 s of white noise (one-shots read random excerpts)
 * @property {Float32Array[]} pink     seamless stereo loop of pink noise
 * @property {Float32Array[]} brown    seamless stereo loop of brown noise
 * @property {Float32Array[]} rainDense   seamless stereo loop: heavy rain patter
 * @property {Float32Array[]} rainSparse  seamless stereo loop: light rain, single drops
 * @property {Float32Array[]} fabric      seamless stereo loop: rain on an awning
 * @property {Float32Array[]} drips       mono one-shots
 * @property {Float32Array} fountain      seamless mono loop
 * @property {Float32Array} sizzle        seamless mono loop
 * @property {Float32Array} babble        seamless mono loop at halfRate: crowd murmur
 * @property {Float32Array} tv            seamless mono loop at halfRate: one lively voice
 * @property {Float32Array[]} clinks      mono one-shots
 * @property {Float32Array[]} crackles    mono one-shots
 * @property {Float32Array} rattle        seamless mono loop
 * @property {Float32Array} clack         seamless mono loop
 * @property {Float32Array[]} ir          stereo reverb impulse response (the street canyon)
 * @property {Float32Array[][]} irRoom    the rooms: small, medium, large
 * @property {Map<number, Float32Array>} plucks  MIDI note -> plucked nylon string at halfRate
 * @property {Object<string, Array>} [bank]  the game's sample bank (bank.js): name -> variations
 * @property {number} buildMs          time spent computing, milliseconds
 */

const CACHE = new Map();

/**
 * Stereo noise loop helper: `make(n)` must return n samples of stationary noise.
 * @param {(n: number) => Float32Array} make @param {number} sr @param {number} seconds
 * @returns {Float32Array[]}
 */
function stereoLoop(make, sr, seconds) {
  const overlap = Math.floor(sr * 0.25);
  const n = Math.floor(sr * seconds) + overlap;
  return [crossfadeLoop(make(n), overlap), crossfadeLoop(make(n), overlap)];
}

/**
 * Computes (or returns from the cache) all raw assets for a sample rate and seed.
 * @param {number} sampleRate
 * @param {number} seed
 * @param {() => Promise<void>} [pause]  awaited between steps (e.g. a setTimeout 0) to keep the page responsive
 * @returns {Promise<RawAssets>}
 */
export function buildAssets(sampleRate, seed, pause, opts) {
  const key = sampleRate + ':' + (seed >>> 0) + (opts && opts.bank === false ? ':nobank' : '');
  let promise = CACHE.get(key);
  if (!promise) {
    promise = compute(sampleRate, seed >>> 0, pause || (() => Promise.resolve()), opts);
    if (CACHE.size >= 3) CACHE.delete(CACHE.keys().next().value);
    CACHE.set(key, promise);
    promise.catch(() => CACHE.delete(key));
  }
  return promise;
}

async function compute(sr, seed, pause, opts) {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let spent = 0;
  let t = now();
  const step = async () => {
    spent += now() - t;
    await pause();
    t = now();
  };
  const root = createRng(seed);
  const half = sr / 2 >= 22050 ? sr / 2 : sr;
  /** @type {any} */
  const a = { sampleRate: sr, halfRate: half };

  a.white = whiteNoise(Math.floor(sr * 2), root.fork('white'));
  const pinkRng = root.fork('pink');
  a.pink = stereoLoop((n) => pinkNoise(n, pinkRng), sr, 5.3);
  const brownRng = root.fork('brown');
  a.brown = stereoLoop((n) => brownNoise(n, brownRng, sr), sr, 6.1);
  a.ir = makeImpulseResponse(sr, 2.9, root.fork('ir'));
  await step();
  // the rooms of the shops (small / medium / large)
  a.irRoom = [0.42, 0.85, 1.5].map((s, i) => makeImpulseResponse(sr, s, root.fork('irRoom' + i)));
  await step();

  a.rainDense = makeRainPatter(sr, 6.3, root.fork('rainDense'), 'dense');
  await step();
  a.rainSparse = makeRainPatter(sr, 8.9, root.fork('rainSparse'), 'sparse');
  a.fabric = makeFabricPatter(sr, 5.7, root.fork('fabric'));
  a.drips = makeDrips(sr, root.fork('drips'), 6);
  await step();

  a.fountain = makeFountain(sr, 6.7, root.fork('fountain'));
  a.sizzle = makeSizzle(sr, 4.9, root.fork('sizzle'));
  await step();
  a.babble = makeVoices(half, 11.3, root.fork('babble'), {
    voices: 12, sylMin: 0.11, sylMax: 0.24, pauseMin: 0.35, pauseMax: 2.4, phraseMin: 3, phraseMax: 12, pitchVar: 0.12, female: 0.45,
  });
  a.tv = makeVoices(half, 7.3, root.fork('tv'), {
    voices: 1, sylMin: 0.08, sylMax: 0.17, pauseMin: 0.15, pauseMax: 0.7, phraseMin: 6, phraseMax: 16, pitchVar: 0.3, female: 0.5,
  });
  // a small loudspeaker: no lows, no highs
  filter(a.tv, 'highpass', 420, 0.707, half, { circular: true });
  filter(a.tv, 'lowpass', 2600, 0.707, half, { circular: true });
  a.clinks = makeClinks(sr, root.fork('clinks'), 5);
  a.crackles = makeCrackles(sr, root.fork('crackles'), 5);
  a.rattle = makeRattle(sr, 3.1, root.fork('rattle'));
  a.clack = makeClack(sr, root.fork('clack'));
  await step();

  a.plucks = new Map();
  const pluckRng = root.fork('plucks');
  let batch = 0;
  for (let m = GUITAR_LOW; m <= GUITAR_HIGH; m++) {
    if (GUITAR_PITCH_CLASSES.indexOf(m % 12) < 0) continue;
    a.plucks.set(m, pluckNylon({ sampleRate: half, freq: midiToFreq(m), rng: pluckRng }));
    if (++batch % 6 === 0) await step();
  }
  // the game's one-shots and the score's drums (bank.js), in its own steps
  if (!opts || opts.bank !== false) {
    spent += now() - t;
    const bank = await buildBank(sr, seed, pause);
    a.bank = bank.sounds;
    spent += bank.buildMs;
    t = now();
    a.radios = buildRadios(half, root.fork('radios'));
    await step();
  }
  spent += now() - t;
  a.buildMs = spent;
  return /** @type {RawAssets} */ (a);
}
