// AZAHAR audio - seeded random numbers. Every random decision of the audio engine (noise buffers, textures,
// the generative score, humanisation, ambient events) comes from one of these generators, so a given seed
// always produces the same sound.

/**
 * A seeded random generator: call it for a float in [0, 1); it also carries a few helpers.
 *
 * @typedef {(() => number) & RngHelpers} Rng
 *
 * @typedef {Object} RngHelpers
 * @property {(a: number, b: number) => number} range   uniform float in [a, b)
 * @property {(n: number) => number} int                uniform integer in [0, n)
 * @property {<T>(list: T[]) => T} pick                 uniform element of a non-empty array
 * @property {(p: number) => boolean} chance            true with probability p
 * @property {() => number} gauss                       normal distribution, mean 0, standard deviation 1
 * @property {(mean: number) => number} exp             exponential distribution (waiting times) with this mean
 * @property {(weights: number[]) => number} weighted   index drawn with probability proportional to weights[i]
 * @property {(a: number, b: number) => number} logRange log-uniform float in [a, b) (a, b > 0)
 * @property {(label: string | number) => Rng} fork     independent child generator derived from seed + label
 * @property {number} seed                              the 32 bit seed this generator was created with
 */

/**
 * Mixes a 32 bit seed with a label (string or number) into a new 32 bit seed. Pure.
 * @param {number} seed
 * @param {string | number} label
 * @returns {number} unsigned 32 bit integer
 */
export function hashSeed(seed, label) {
  let h = (seed >>> 0) ^ 0x811c9dc5;
  const s = String(label);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Creates a seeded generator (mulberry32 core: fast, 32 bits of state, good enough for audio dither and choices).
 * @param {number} seed  any number; it is truncated to an unsigned 32 bit integer
 * @returns {Rng}
 */
export function createRng(seed) {
  const seed32 = seed >>> 0;
  let s = seed32;
  const rng = /** @type {Rng} */ (() => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
  rng.seed = seed32;
  rng.range = (a, b) => a + (b - a) * rng();
  rng.int = (n) => Math.floor(rng() * n);
  rng.pick = (list) => list[Math.floor(rng() * list.length)];
  rng.chance = (p) => rng() < p;
  rng.gauss = () => {
    let u = 0;
    while (u === 0) u = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
  };
  rng.exp = (mean) => -Math.log(1 - rng()) * mean;
  rng.weighted = (weights) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) sum += weights[i];
    let r = rng() * sum;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  };
  rng.logRange = (a, b) => a * Math.pow(b / a, rng());
  rng.fork = (label) => createRng(hashSeed(seed32, label));
  return rng;
}
