// AZAHAR - city kit, the ELEVATED PLAZA and the URBAN MOTORWAY over the street: the front edge of a raised deck,
// a fountain with a sculpture, the girder of an elevated road with its barrier and lamps, and its concrete piers.
// Flat slabs with integer levels (lonchas), parts at their own depths.
//
// API (texels; anchors noted per piece)
//   makeDeckEdge(seed, { w, h })      front beam of a raised deck: concrete, drip edge, a lit strip under it, stains
//   makeFountain(seed, { w })         a basin with water and an abstract sculpture lit from below
//   makeMotorwaySpan(seed, { w })     one span of the elevated road seen from the side: girder, jersey barrier, lamps
//   makePier(seed, { w, h })          a concrete pier with its cap, from the street to the girder

import { mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { FONT_TALL } from '../font.js';
import { M, LIGHT, GLOWS, Rng, Slab, edges, dim } from './core.js';

const CO = PAL.concrete;
const conc = (k, h) => ({ c: CO[k], h, g: GLOSS.concrete, e: 0 });

/** Front beam of a raised deck, w x h: concrete face, drip edge, a strip of light under it, rain stains. Anchor: top-left. */
export function makeDeckEdge(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 400), h = Math.round(o.h || 18);
  const b = new Slab('plaza-borde', w, h + 3, { ay: h + 3 });
  const s = b.s;
  s.rect(0, 0, w, h, conc(2, 6)).hline(0, 0, w, conc(4, 7)).rect(0, h - 3, w, 3, conc(1, 7));
  s.noise(0, 0, w, h, [{ sh: -0.4, atop: true }, null, null, { sh: 0.25, atop: true }], { scale: 10, seed: rnd.int(1, 9999) });
  for (let x = rnd.int(4, 30); x < w - 4; x += rnd.int(16, 48)) s.stain(x, 2, rnd.int(5, h - 2), { width: rnd.int(1, 3), seed: rnd.int(1, 9999) });
  for (let x = 0; x < w; x += 64) s.vline(x, 0, h, conc(1, 6));                                   // precast joints
  s.rect(4, h, w - 8, 2, { c: PAL.paper[4], e: dim(PAL.neonCyan[2], 0.8), h: 5, g: GLOSS.glass });  // lit strip under the edge
  edges(s);
  b.light(w / 2, h + 1, { type: 'tube', x2: w - 8, y2: h + 1, color: LIGHT.cyan, intensity: 0.6, radius: 120, dz: -4, tag: 'lamp' });
  return b.done();
}

/** A fountain, w wide: stepped basin, water with sparkles, an abstract sculpture lit from the basin. Anchor: bottom-centre. */
export function makeFountain(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 90), h = 86;
  const b = new Slab('plaza-fuente', w, h, { ax: 'center', casts: true });
  const s = b.s, cx = Math.round(w / 2);
  s.rect(0, h - 10, w, 10, conc(3, 6)).hline(0, h - 10, w, conc(4, 7)).rect(4, h - 14, w - 8, 4, conc(2, 5));
  s.rect(6, h - 12, w - 12, 3, { c: PAL.glass[2], e: dim(PAL.neonCyan[1], 0.5), h: 4, g: GLOSS.glass });     // the water
  for (let k = 0; k < 12; k++) s.px(rnd.int(7, w - 8), h - rnd.int(10, 12), { c: PAL.paper[4], e: PAL.neonCyan[3], h: 5 });
  // the sculpture: a split ring on a stem, two plates leaning
  s.rect(cx - 2, h - 46, 4, 34, { c: M.metalPale[2], h: 7, g: GLOSS.metal, e: 0 });
  for (let a = 0; a < 360; a += 4) {
    if (a > 60 && a < 100) continue;
    const r = 18, x = Math.round(cx + Math.cos((a * Math.PI) / 180) * r), y = Math.round(h - 62 + Math.sin((a * Math.PI) / 180) * r);
    s.rect(x - 1, y - 1, 3, 3, { c: mix(M.brass[3], PAL.neonCyan[1], 0.3), h: 8, g: GLOSS.metal, e: 0 });
  }
  s.line(cx - 20, h - 14, cx - 8, h - 40, { c: M.metalPale[3], h: 6, g: GLOSS.metal, e: 0 }, 2).line(cx + 20, h - 14, cx + 9, h - 36, { c: M.metalPale[3], h: 6, g: GLOSS.metal, e: 0 }, 2);
  edges(s);
  b.light(cx, h - 16, { color: LIGHT.cyan, intensity: 0.8, radius: 90, dz: -6, tag: 'lamp' });
  b.fxAt(cx, h - 12, 'steam', -4);
  return b.done();
}

/**
 * One span of the elevated motorway seen from the side, w long: the concrete girder (deep, with its bearings), a
 * jersey barrier standing on it, lamp posts every ~200 px leaning over the road, a green exit sign now and then.
 * Anchor: bottom-left = bottom of the girder. Lights: none (the lamps glow; the street has enough lights).
 */
export function makeMotorwaySpan(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 512), gh = 26, bh = 10, lh = 46, h = gh + bh + lh;
  const b = new Slab('autovia-tramo', w, h);
  const s = b.s, g0 = h - gh;
  s.rect(0, g0, w, gh, conc(1, 6)).hline(0, g0, w, conc(3, 7)).rect(0, h - 4, w, 4, conc(0, 7));
  s.noise(0, g0, w, gh, [{ sh: -0.4, atop: true }, null, null, { sh: 0.25, atop: true }], { scale: 12, seed: rnd.int(1, 9999) });
  for (let x = rnd.int(10, 60); x < w - 6; x += rnd.int(20, 70)) s.stain(x, g0 + 2, rnd.int(8, gh - 4), { width: rnd.int(1, 3), seed: rnd.int(1, 9999) });
  s.rect(0, g0 - bh, w, bh, conc(3, 8)).hline(0, g0 - bh, w, conc(4, 9)).hline(0, g0 - 4, w, conc(2, 8));   // the barrier
  for (let x = 0; x < w; x += 40) s.vline(x, g0 - bh, bh, conc(2, 8));
  for (let x = 60 + rnd.int(0, 40); x < w - 20; x += 200) {                                               // lamp posts
    s.rect(x, g0 - bh - lh + 4, 3, lh - 4, { c: M.metal[2], h: 9, g: GLOSS.metal, e: 0 }).rect(x - 10, g0 - bh - lh + 2, 12, 3, { c: M.metal[2], h: 9, g: GLOSS.metal, e: 0 });
    s.rect(x - 11, g0 - bh - lh + 5, 6, 2, { c: PAL.paper[4], e: GLOWS.sodium ? GLOWS.sodium[3] : PAL.winAmber[3], h: 9 });
  }
  if (o.sign !== false && rnd.chance(0.6)) {                                                           // an exit sign
    const sx = rnd.int(20, Math.max(21, w - 90));
    s.rect(sx, g0 - bh - 34, 70, 22, { c: PAL.leaf[1], h: 10, g: GLOSS.paint, e: 0 }).frame(sx, g0 - bh - 34, 70, 22, { c: PAL.paper[3], h: 10, e: 0 });
    s.text('出口 3', sx + 35, g0 - bh - 28, { font: FONT_TALL, mat: { c: PAL.paper[4], h: 11, e: dim(PAL.paper[3], 0.2) }, align: 'center' });
    s.vline(sx + 6, g0 - bh - 12, 12, { c: M.metal[2], h: 9 }).vline(sx + 63, g0 - bh - 12, 12, { c: M.metal[2], h: 9 });
  }
  edges(s);
  return b.done();
}

/** A concrete pier w x h with its cap (wider). Anchor: bottom-centre. */
export function makePier(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 34), h = Math.round(o.h || 500);
  const b = new Slab('autovia-pilar', w + 16, h, { ax: 'center', casts: true });
  const s = b.s;
  s.rect(8, 12, w, h - 12, conc(1, 6)).vline(8, 12, h - 12, conc(3, 7)).vline(w + 7, 12, h - 12, conc(0, 7));
  s.rect(0, 0, w + 16, 12, conc(2, 8)).hline(0, 0, w + 16, conc(4, 9));
  s.noise(8, 12, w, h - 12, [{ sh: -0.4, atop: true }, null, null, { sh: 0.25, atop: true }], { scale: 14, seed: rnd.int(1, 9999) });
  for (let k = 0; k < 6; k++) s.stain(8 + rnd.int(2, w - 2), 12, rnd.int(40, h / 2), { width: rnd.int(1, 3), seed: rnd.int(1, 9999) });
  for (let y = h - rnd.int(20, 60); y > 40; y -= rnd.int(80, 160)) s.rect(10, y, w - 4, rnd.int(10, 26), { c: rnd.pick([PAL.paper[2], PAL.neonRed[0], PAL.plasticYellow[1]]), h: 7, e: 0 });   // posters
  edges(s);
  return b.done();
}
