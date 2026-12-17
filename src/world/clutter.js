// AZAHAR - world helper: small static street clutter the kit does not have - newspaper boxes, a capsule-toy
// vending box, a bike rack, flattened cardboard, litter strips and wet stains on the pavement - and bakeStrip(),
// which bakes a run of props into ONE card for a near layer (one slab, a few levels: cheap in draw calls and
// slices). Same conventions as the kit's props (src/art/city/props.js): anchor bottom-centre, levels 0 .. 12,
// lights tagged 'indicator' / 'sign'. Invented Spanish text only.

import { PAL, GLOSS } from '../art/palette.js';
import { FONT_TINY } from '../art/font.js';
import { M, LV, GLOWS, Rng, Slab, edges, glow, dim, led } from '../art/city/core.js';
import { rubbishBag } from '../art/city/attachments.js';
import { sticker } from '../art/city/fixtures.js';

const IR = PAL.iron;

/** A coin-operated newspaper box on four short legs. @param {number} seed @param {{text?: string}} [o] */
export function makeNewsBox(seed, o = {}) {
  const rnd = new Rng(seed);
  const C = rnd.pick([M.paintRed, M.paintBlue, M.paintYellow, M.paintGreen, M.paintTeal]);
  const w = 24, h = 40;
  const b = new Slab('caja-prensa', w, h, { ax: 'center' });
  const s = b.s;
  s.rect(2, h - 4, 2, 4, { c: IR[1], h: LV.wall }).rect(w - 4, h - 4, 2, 4, { c: IR[1], h: LV.wall });
  s.rect(0, 4, w, h - 8, { c: C[2], h: LV.wall, g: GLOSS.paint });
  s.rect(0, 0, w, 5, { c: C[3], h: LV.band, g: GLOSS.paint }).hline(0, 4, w, C[1]);
  s.rect(3, 9, w - 6, 13, { c: PAL.glass[1], h: LV.glass, g: GLOSS.glass });
  // the paper behind the window: a headline and a photo block
  s.rect(4, 10, w - 8, 11, { c: PAL.paper[3], h: LV.glass }).hline(5, 11, w - 10, IR[1]).hline(5, 13, w - 12, IR[2]).rect(5, 15, 7, 5, PAL.paper[1]);
  s.text(o.text || rnd.pick(['GRATIS', 'DIARIO', 'NOTICIAS']), w >> 1, 25, { font: FONT_TINY, align: 'center', mat: { c: PAL.paper[4], h: LV.band } });
  s.rect(w - 7, h - 15, 4, 6, { c: M.metalPale[2], h: LV.band, g: GLOSS.metal }).px(w - 6, h - 14, IR[0]);
  s.noise(0, 4, w, h - 8, [null, null, null, { sh: -0.6, atop: true }, { sh: -1, atop: true }], { scale: 6, seed: rnd.int(1, 999) });
  if (rnd.chance(0.7)) sticker(s, rnd.int(2, w - 8), rnd.int(26, h - 12), rnd);
  edges(s);
  return b.done();
}

/** A capsule-toy / phone-charger vending box on a post, lit from inside. @param {number} seed */
export function makeVendingBox(seed, o = {}) {
  const rnd = new Rng(seed);
  const G = GLOWS[o.color || rnd.pick(['magenta', 'cyan', 'amber', 'green'])];
  const C = rnd.pick([M.paintBlack, M.paintBlue, M.paintRed, M.metal]);
  const w = 26, h = 58;
  const b = new Slab('caja-expendedora', w, h, { ax: 'center' });
  const s = b.s;
  s.rect(10, h - 22, 6, 22, { c: IR[1], h: LV.wall, g: GLOSS.iron });
  s.rect(0, 0, w, 36, { c: C[2], h: LV.wall, g: GLOSS.plastic });
  s.rect(3, 3, w - 6, 18, glow(G[1], 0.8, LV.glass));
  for (let k = 0; k < 6; k++) s.circle(6 + (k % 3) * 7, 8 + Math.floor(k / 3) * 7, 2, glow(rnd.pick([G[2], PAL.neonWhite[1], GLOWS.warm[2]]), 0.9, LV.glass));
  s.text(o.text || rnd.pick(['1 €', 'SUERTE', 'CARGA']), w >> 1, 24, { font: FONT_TINY, align: 'center', mat: { c: PAL.paper[4], e: dim(G[2], 0.7), h: LV.band } });
  s.rect(w - 8, 30, 5, 3, { c: IR[0], h: LV.band });
  led(s, 4, 31, rnd.pick(['green', 'red']));
  edges(s);
  b.light(w >> 1, 12, { color: [G === GLOWS.magenta ? 1 : 0.4, 0.6, 1], intensity: 0.5, radius: 34, dz: -4, tag: 'indicator' });
  return b.done();
}

/** A row of steel hoops (bike rack), with optional locked bicycle frames as dark silhouettes. */
export function makeBikeRack(seed, o = {}) {
  const rnd = new Rng(seed);
  const n = o.n || rnd.int(3, 5);
  const w = n * 18 + 6, h = 30;
  const b = new Slab('aparcabicis', w, h, { ax: 'center' });
  const s = b.s;
  const bar = { c: M.metalPale[2], h: LV.band, g: GLOSS.metal };
  for (let k = 0; k < n; k++) {
    const x = 4 + k * 18;
    s.vline(x, 8, h - 8, bar).vline(x + 12, 8, h - 8, bar).arc(x + 6, 9, 6, 6, 180, 360, bar);
    s.px(x, h - 1, IR[0]).px(x + 12, h - 1, IR[0]);
  }
  // a locked bike: two wheels and a frame, in front (higher level)
  if (o.bikes !== false) {
    for (let k = 0; k < Math.min(2, n - 1); k++) {
      if (!rnd.chance(0.7)) continue;
      const x = 8 + rnd.int(0, n - 2) * 18;
      const fr = { c: rnd.pick([M.paintRed, M.paintBlue, M.paintBlack, M.paintGreen])[2], h: LV.max - 2, g: GLOSS.paint };
      const tyre = { c: IR[0], h: LV.max - 3, g: 0.3 };
      s.circle(x, h - 8, 7, tyre, true).circle(x + 26, h - 8, 7, tyre, true);
      s.line(x, h - 8, x + 10, h - 20, fr).line(x + 10, h - 20, x + 24, h - 20, fr).line(x + 24, h - 20, x + 26, h - 8, fr).line(x + 10, h - 20, x + 13, h - 8, fr).line(x + 13, h - 8, x, h - 8, fr);
      s.hline(x + 8, h - 23, 6, { c: IR[0], h: LV.max - 2 }).line(x + 24, h - 20, x + 22, h - 26, fr);
    }
  }
  edges(s);
  return b.done();
}

/** Flattened cardboard boxes leaning against something, and a pile of crushed boxes. */
export function makeCardboard(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || rnd.int(40, 64), h = rnd.int(26, 40);
  const b = new Slab('carton', w, h, { ax: 'center' });
  const s = b.s;
  const K = [PAL.paper[0], mixK(0.3), mixK(0.5), mixK(0.7), mixK(0.85)];
  let x = 0;
  while (x < w - 8) {
    const cw = rnd.int(12, 24), ch = rnd.int(Math.round(h * 0.5), h);
    const lean = rnd.int(-3, 3);
    s.poly([x, h, x + cw, h, x + cw + lean, h - ch, x + lean, h - ch], { c: K[rnd.int(1, 3)], h: rnd.int(LV.wall, LV.band), g: 0.15 });
    s.line(x + lean, h - ch, x + cw + lean, h - ch, { c: K[4], h: LV.band });
    if (rnd.chance(0.5)) s.hline(x + 2, h - Math.round(ch * 0.5), cw - 4, { c: K[0], atop: true });
    x += cw - rnd.int(2, 6);
  }
  s.noise(0, 0, w, h, [null, null, { sh: -0.5, atop: true }, { sh: -1, atop: true }], { scale: 5, seed: rnd.int(1, 999) });
  edges(s);
  return b.done();
}
const mixK = (k) => ['#3a2a1a', '#5a4027', '#7a5a35', '#946f44', '#b08a58'][Math.min(4, Math.round(k * 4))];

/**
 * A long low strip of litter and grime for the foot of a wall or the kerb: cans, cups, paper, butts, bottle
 * glass, leaves, a dark wet stain band at the bottom. h is small (8 .. 12), so seen from a standing camera it
 * reads as lying on the ground. @param {number} seed @param {{w?: number, wet?: boolean}} [o]
 */
export function makeLitter(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || 256, h = 12;
  const b = new Slab('basura-suelta', w, h);
  const s = b.s;
  if (o.wet !== false) {
    for (let x = 0; x < w;) {
      const sw = rnd.int(20, 70);
      if (rnd.chance(0.6)) s.rect(x, h - 2, sw, 2, { c: PAL.coat[0], h: 0, g: GLOSS.glass, a: 0.8 });
      x += sw + rnd.int(6, 40);
    }
  }
  const bits = [
    (x) => s.rect(x, h - 5, 3, 5, { c: rnd.pick([M.paintRed[2], M.metalPale[3], M.paintGreen[2], M.paintBlue[2]]), h: LV.band, g: GLOSS.metal }).px(x + 1, h - 5, M.metalPale[4]),
    (x) => s.rect(x, h - 4, 5, 3, { c: PAL.paper[3], h: LV.wall, g: 0.1 }).px(x + 1, h - 3, PAL.paper[1]),
    (x) => s.rect(x, h - 6, 3, 6, { c: PAL.paper[4], h: LV.band, g: 0.2 }).hline(x, h - 6, 3, M.paintRed[2]),
    (x) => s.hline(x, h - 1, 2, { c: PAL.paper[4], h: LV.wall }),
    (x) => s.px(x, h - 2, { c: PAL.neonGreen[0], h: LV.glass, g: GLOSS.glass }).px(x + 2, h - 1, { c: PAL.neonGreen[1], h: LV.glass, g: GLOSS.glass }),
    (x) => s.rect(x, h - 2, 4, 2, { c: rnd.pick(['#4a3a1c', '#5c4a20', '#3b3018']), h: LV.wall, g: 0.1 }),
    (x) => { const C = rnd.pick([M.paintBlack, M.paintBlue]); s.oval(x, h - 7, 9, 7, { c: C[1], h: LV.band, g: GLOSS.plastic }).px(x + 3, h - 6, C[3]); },
  ];
  for (let x = rnd.int(0, 8); x < w - 10; x += rnd.int(4, 16)) rnd.pick(bits)(x);
  if (o.bags) for (let k = 0; k < o.bags; k++) rubbishBag(s, rnd.int(10, w - 20), h, rnd.fork('bag' + k), 0.6);
  edges(s);
  return b.done({ maxLevel: 6 });
}

/**
 * Bake a list of pieces standing on one ground line into one flat Piece (one slab): kids[] = { piece, x }
 * (x of each anchor from the strip's left end). Child slabs are flattened onto it far to near (their levels
 * are kept, the dz offsets are dropped). Lights are carried over. @returns {Object} Piece, anchor bottom-left
 */
export function bakeStrip(name, kids, o = {}) {
  let x0 = 1e9, x1 = -1e9, top = 0;
  const flat = [];
  const walk = (p, x, y, dz) => {
    flat.push({ p, x, y, dz });
    for (const c of p.parts || []) walk(c.piece, x + c.dx, y + c.dy, dz + c.dz);
  };
  for (const k of kids) walk(k.piece, k.x, k.y || 0, 0);
  for (const f of flat) {
    const fr = f.p.sprite.frames && f.p.sprite.frames[0];
    const w = fr ? fr.w : f.p.sprite.w, h = fr ? fr.h : f.p.sprite.h;
    x0 = Math.min(x0, f.x - f.p.ax); x1 = Math.max(x1, f.x - f.p.ax + w); top = Math.max(top, f.y - f.p.ay + h);
  }
  x0 = Math.floor(x0); x1 = Math.ceil(x1); top = Math.ceil(top);
  const W = x1 - x0, H = top;
  const b = new Slab(name, W, H);
  const out = b.done();
  const sd = out.sprite;
  // far to near: positive dz first
  flat.sort((a, b2) => b2.dz - a.dz);
  for (const f of flat) {
    const s = f.p.sprite, fr = s.frames && s.frames[0];
    const fw = fr ? fr.w : s.w, fh = fr ? fr.h : s.h, fx = fr ? fr.x : 0, fy = fr ? fr.y : 0;
    const left = Math.round(f.x - f.p.ax - x0), topRow = Math.round(H - (f.y - f.p.ay + fh));
    const scale = s.relief ? s.relief.scale / sd.relief.scale : 0;
    for (let y = 0; y < fh; y++) {
      const dy = topRow + y;
      if (dy < 0 || dy >= H) continue;
      for (let x = 0; x < fw; x++) {
        const dx = left + x;
        if (dx < 0 || dx >= W) continue;
        const si = ((fy + y) * s.w + fx + x) * 4;
        if (!s.albedo[si + 3]) continue;
        const di = (dy * W + dx) * 4;
        for (let c = 0; c < 4; c++) sd.albedo[di + c] = s.albedo[si + c];
        sd.normal[di] = s.normal[si]; sd.normal[di + 1] = s.normal[si + 1]; sd.normal[di + 2] = s.normal[si + 2];
        sd.normal[di + 3] = Math.min(255, Math.round(s.normal[si + 3] * scale));
        sd.emissive[di] = s.emissive[si]; sd.emissive[di + 1] = s.emissive[si + 1]; sd.emissive[di + 2] = s.emissive[si + 2];
      }
    }
    for (const l of f.p.lights || []) if (o.lights !== false) b.lights.push({ ...l, dx: l.dx + f.x, dy: l.dy + f.y });
  }
  let max = 0;
  for (let i = 0; i < W * H; i++) max = Math.max(max, sd.normal[i * 4 + 3] * sd.relief.scale);
  sd.relief.max = max;
  return { name, sprite: sd, w: W, h: H, ax: -x0, ay: 0, lights: b.lights.length ? b.lights : undefined };
}
