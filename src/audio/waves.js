// AZAHAR audio - harmonic recipes for the custom oscillator waveforms (PeriodicWave tables).
// A recipe is { real, imag }: Fourier cosine / sine coefficients, index = harmonic number (index 0 is unused).
// The engine turns them into PeriodicWaves with ctx.createPeriodicWave(real, imag) (peak-normalised by the browser).

/**
 * @typedef {Object} WaveRecipe
 * @property {Float32Array} real  cosine terms
 * @property {Float32Array} imag  sine terms
 */

/**
 * Builds a recipe from an amplitude function. Phases are 0 (pure sine terms) unless a phase function is given.
 * @param {number} harmonics                        highest harmonic
 * @param {(n: number) => number} amp               amplitude of harmonic n (1-based)
 * @param {(n: number) => number} [phase]           phase of harmonic n, radians
 * @returns {WaveRecipe}
 */
export function recipe(harmonics, amp, phase) {
  const real = new Float32Array(harmonics + 1);
  const imag = new Float32Array(harmonics + 1);
  for (let n = 1; n <= harmonics; n++) {
    const a = amp(n);
    const p = phase ? phase(n) : 0;
    real[n] = a * Math.sin(p);
    imag[n] = a * Math.cos(p);
  }
  return { real, imag };
}

/**
 * Warm pad: a softened sawtooth (harmonics fall as n^-1.25, even ones slightly weaker for a hollow touch).
 * @returns {WaveRecipe}
 */
export function padWave() {
  return recipe(32, (n) => Math.pow(n, -1.25) * (n % 2 === 0 ? 0.82 : 1));
}

/**
 * Voice-like buzz for speech blips and the cat: a glottal-ish spectrum falling as n^-1.1.
 * @returns {WaveRecipe}
 */
export function voiceWave() {
  return recipe(40, (n) => Math.pow(n, -1.1));
}

/**
 * Neon transformer: fundamental = HALF the hum frequency (the engine plays it at 49 Hz, so the strong
 * second harmonic is the 98 Hz hum = G2, in tune with the music), even harmonics dominate, plus a formant of
 * high harmonics with random phases that makes the "zzz".
 * @param {import('./rng.js').Rng} rng
 * @param {number} buzzCentre  harmonic number at the centre of the buzz formant (36..56 = 1.8..2.7 kHz)
 * @returns {WaveRecipe}
 */
export function neonWave(rng, buzzCentre) {
  const low = { 1: 0.22, 2: 1, 3: 0.1, 4: 0.5, 5: 0.05, 6: 0.3, 7: 0.03, 8: 0.18, 10: 0.11, 12: 0.07, 14: 0.045, 16: 0.03 };
  const phases = [];
  const amps = [];
  for (let n = 0; n <= 96; n++) {
    phases.push(rng() * Math.PI * 2);
    amps.push(0.5 + 0.5 * rng());
  }
  return recipe(96, (n) => {
    let a = low[n] || 0;
    if (n >= 18) {
      const d = (n - buzzCentre) / 15;
      a += 0.055 * Math.exp(-d * d) * (n % 2 === 0 ? 1 : 0.45) * amps[n];
    }
    return a;
  }, (n) => (n >= 18 ? phases[n] : 0));
}

/**
 * Electric motor / compressor hum (vending machine, air conditioner): played at 49 Hz, strongest at 98 Hz,
 * a handful of low harmonics and a quickly fading tail.
 * @returns {WaveRecipe}
 */
export function humWave() {
  const low = { 1: 0.5, 2: 1, 3: 0.28, 4: 0.4, 5: 0.08, 6: 0.24, 7: 0.05, 8: 0.12 };
  return recipe(24, (n) => low[n] || 0.6 / (n * n));
}

/**
 * Small drone rotor: blade-pass tone with a soft harmonic series.
 * @returns {WaveRecipe}
 */
export function rotorWave() {
  return recipe(24, (n) => Math.pow(n, -1.35) * (n % 2 === 0 ? 1 : 0.62));
}

/**
 * Electric scooter / train motor whine: a few strong harmonics of the commutation frequency.
 * @returns {WaveRecipe}
 */
export function motorWave() {
  const h = { 1: 0.5, 2: 1, 3: 0.3, 4: 0.55, 5: 0.1, 6: 0.3, 8: 0.22, 10: 0.1, 12: 0.12, 16: 0.06 };
  return recipe(16, (n) => h[n] || 0);
}
