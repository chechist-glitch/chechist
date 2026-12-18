// AZAHAR life - the LOOK 2 of the engine (atmos.js POST_DEFAULTS, lighting.js), as one switch for before / after:
//   specular with fresnel + darker wet colour, contact shadow between layers, emissives bleeding into the haze,
//   drifting fog banks, a 3D grading LUT, film-like grain, a little less chromatic aberration.
// set(false) puts back exactly the values the scene had.

export const LOOK2 = {
  specModel: 1, layerAO: 0.7, layerAORadius: 3, bleed: 0.9, fogNoise: 0.6, lut: 1, filmGrain: 1,
  grain: 0.026, chroma: 0.32,
  // more bokeh: wider far discs, bright clean discs with a rim on the neons, foreground discs
  bokeh: 1.6, bokehRim: 0.45, fgBokeh: 1.2, dofFar: 7.5, dofMaxFar: 6.5, dofMaxNear: 14,
};

export function installShade(engine, info, opts = {}) {
  const post = engine.post;
  const before = {};
  for (const k in LOOK2) before[k] = post[k];
  const set = (on) => { for (const k in LOOK2) post[k] = on ? LOOK2[k] : before[k]; };
  set(true);
  return { set, stats: () => ({ ...LOOK2 }) };
}
