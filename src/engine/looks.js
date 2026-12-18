// AZAHAR engine - LOOKS: the image filters over everything, as presets to choose from (the options menu lists them).
//
//   engine.setLook('cine')      applies a preset: it writes plain engine.post fields (and the grading LUT), so any
//                               field can still be tuned by hand afterwards
//   engine.looks                the presets: { name: { label, ...post fields, grade } }
//
// A look is: fine grain (film-like: strongest in the mid tones), HALATION (the warm halo film gives strong lights:
// they cross the emulsion, bounce off the base and come back - atmos.js FINAL_FS), a grading LUT, a soft vignette,
// lateral chromatic aberration and the bloom strength. Everything else stays as the scene set it.

import { defaultGrade } from './atmos.js';

/** Film stock: lifted, slightly warm blacks, soft contrast, highlights that roll to cream, greens towards olive. */
export function filmGrade(r, g, b) {
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const k = (v) => 0.03 + 0.94 * v + 0.1 * v * (1 - v) * (v - 0.5);
  let rr = k(r), gg = k(g), bb = k(b);
  rr += 0.025 * (1 - l) * (1 - l) + 0.03 * l * l; gg += 0.012 * (1 - l) * (1 - l) + 0.018 * l * l; bb += 0.0 - 0.025 * l * l;
  const m = (rr + gg + bb) / 3;
  return [m + (rr - m) * 0.9, m + (gg - m) * 0.9, m + (bb - m) * 0.9];
}

/** Neon night: deep cyan shadows, magenta-leaning highlights, saturated mid tones. */
export function neonGrade(r, g, b) {
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const sh = (1 - l) * (1 - l), hi = l * l;
  let rr = r - 0.03 * sh + 0.035 * hi, gg = g + 0.012 * sh - 0.015 * hi, bb = b + 0.05 * sh + 0.02 * hi;
  const m = (rr + gg + bb) / 3, s = 1.12;
  rr = m + (rr - m) * s; gg = m + (gg - m) * s; bb = m + (bb - m) * s;
  const c = (v) => v + 0.1 * (v - 0.5) * (1 - Math.abs(2 * v - 1));
  return [c(rr), c(gg), c(bb)];
}

/** The presets. halationTint is linear RGB; halationThreshold is scene radiance (before the exposure). */
export const LOOKS = {
  limpio: {
    label: 'Limpio', grade: defaultGrade, lut: 0, grain: 0.012, filmGrain: 1, vignette: 0.22, chroma: 0.25,
    halation: 0, halationThreshold: 2.5, halationTint: [1.0, 0.35, 0.15], halationLevel: 2.5,
  },
  cine: {
    label: 'Cine', grade: defaultGrade, lut: 0.6, grain: 0.022, filmGrain: 1, vignette: 0.34, chroma: 0.4,
    halation: 0.32, halationThreshold: 1.8, halationTint: [1.0, 0.3, 0.12], halationLevel: 2.5,
  },
  pelicula: {
    label: 'Película', grade: filmGrade, lut: 0.85, grain: 0.034, filmGrain: 1, vignette: 0.42, chroma: 0.5,
    halation: 0.55, halationThreshold: 1.4, halationTint: [1.0, 0.28, 0.1], halationLevel: 3.0,
  },
  neon: {
    label: 'Neón', grade: neonGrade, lut: 0.75, grain: 0.02, filmGrain: 1, vignette: 0.38, chroma: 0.45,
    halation: 0.4, halationThreshold: 1.6, halationTint: [1.0, 0.25, 0.45], halationLevel: 2.5,
  },
};

/** The default look of the engine. */
export const DEFAULT_LOOK = 'cine';

/** Add engine.looks / engine.setLook (needs engine.setLut, atmos.js) and apply the default look. */
export function installLooks(engine) {
  engine.looks = LOOKS;
  engine.look = null;
  /** Apply a preset by name; returns false for an unknown name. */
  engine.setLook = (name) => {
    const L = LOOKS[name];
    if (!L) return false;
    for (const k in L) {
      if (k === 'label' || k === 'grade') continue;
      engine.post[k] = Array.isArray(L[k]) ? L[k].slice() : L[k];
    }
    engine.setLut(L.grade);
    engine.look = name;
    return true;
  };
  engine.setLook(DEFAULT_LOOK);
}
