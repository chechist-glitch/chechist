// AZAHAR - city kit, the STRUCTURE hidden inside the walls: what sticks out when a facade is blown open, and what
// is left when a building comes down. All flat slabs with integer levels (lonchas) and air between them:
//   estructura-pilar-*     rusty steel columns, I profile seen web-on (flanges at the sides), rivets, base plates
//   estructura-viga-*      I beams under every ceiling, rivets, splice plates
//   estructura-forjado-*   the concrete edge of the floor slab, broken, with rebar sticking out
//   estructura-ferralla-*  loose bent rebar (marked loose) and the mesh of the slab (-malla)
//   estructura-tubo-*      water (-agua) and gas (-gas) pipes with couplings and hangers
//   estructura-conducto-*  galvanised ventilation ducts with seams and a grille
//   estructura-cable-*     cable trays with their cables (-bandeja), drooping loose bundles, junction boxes (-caja)
//   estructura-escalera-*, estructura-ascensor-*   a piece of the stair core or the lift shaft, now and then
//   cimiento-*             the foundation band of a building, at ground level: it stays when everything falls
//   muro-*                 the LEAVES of the wall of every storey, each at its depth with air between them: the
//                          inner leaf behind the skin (muro-bloque / -ladrillo / -panel) and the room-side finish
//                          (muro-yeso / -papel). The skin itself is the facade of the street, placed at load.
// Every wall area carries its bond (bond.js): the joint map src/destruct breaks along, brick by brick.
// Every storey's structure is built lazily with its room (floors.js placeFloorRoom), in the thickness of the wall:
// between the facade face and the front card of the room. The pieces of a stretch of facade are cached by size and
// shared by its storeys (src/destruct copies a texture before cutting into it).
//
// API (world px; y up)
//   pillarsOf(slot) -> [{ id, x }]                the columns of a storey (also stored in the floor records)
//   linkSupports(floors)                          sets floor.supports: ids of the columns (or the foundation) under it
//   makeFloorStructure(slot) -> { parts: [{ piece, x, y, dz, kind, id?, loose? }] }   dz: px behind slot.zFacade
//   placeFloorStructure(engine, slot, o) -> { sprites, pieces, parts, remove() }   with the two leaves of the wall
//   makeWallLeaf(kind, w, h, variant) -> Piece   one storey of one leaf (also the skins, for test pages)
//   WALL_DZ                                      the depth of every layer behind the facade face
//   makeFoundation(id, w) -> Piece                anchor: bottom-left, 12 rows below the ground line

import { mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { M, Rng, Slab, edges, placePiece, hashStr } from './core.js';
import { recordBond } from './bond.js';
import { parallax } from '../../constants.js';

const RU = PAL.rust, ST = PAL.steel, CO = PAL.concrete;
const steel = (k, h) => ({ c: mix(ST[k], RU[k], 0.45), h, g: GLOSS.metal, e: 0 });
const rust = (k, h) => ({ c: RU[k], h, g: GLOSS.metal * 0.4, e: 0 });
const conc = (k, h) => ({ c: CO[k], h, g: GLOSS.concrete, e: 0 });
const cache = new Map();
const cached = (key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

/** rust streaks and pits on a steel area */
function weather(s, x, y, w, h, rnd) {
  s.noise(x, y, w, h, [null, null, { c: RU[2], atop: true }, { sh: -0.4, atop: true }], { scale: 5, seed: rnd.int(1, 9999) });
  for (let k = Math.round(w * h / 300); k > 0; k--) s.stain(x + rnd.int(0, w - 1), y + rnd.int(0, Math.max(0, h - 4)), rnd.int(3, Math.max(4, h >> 1)), { width: 1, seed: rnd.int(1, 9999), mat: { c: RU[1], atop: true } });
}

// ---------------------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------------------

/** A column, w x h: flanges at both sides (level 7), the web between them (level 4), rivets, plates. Anchor bottom-centre. */
export function makePillar(h, variant = 0) {
  return cached('pilar:' + h + ':' + variant, () => {
    const rnd = new Rng(hashStr('pilar' + h + variant)), w = 12;
    const b = new Slab('estructura-pilar-' + h, w, h, { ax: 'center' });
    const s = b.s;
    s.rect(2, 0, w - 4, h, steel(1, 4)).rect(0, 0, 2, h, steel(2, 7)).rect(w - 2, 0, 2, h, steel(2, 7));
    s.rect(0, h - 3, w, 3, steel(2, 8)).rect(0, 0, w, 3, steel(2, 8));                    // base and cap plates
    for (let y = 7; y < h - 6; y += 9) for (const x of [4, w - 5]) s.px(x, y, steel(3, 6));
    weather(s, 0, 0, w, h, rnd);
    edges(s);
    return b.done();
  });
}

/** A beam, w long: top and bottom flanges (level 7), the web (level 4), rivets, a splice plate. Anchor bottom-left. */
export function makeBeam(w, variant = 0) {
  return cached('viga:' + w + ':' + variant, () => {
    const rnd = new Rng(hashStr('viga' + w + variant)), h = 9;
    const b = new Slab('estructura-viga-' + w, w, h);
    const s = b.s;
    s.rect(0, 2, w, h - 4, steel(1, 4)).rect(0, 0, w, 2, steel(2, 7)).rect(0, h - 2, w, 2, steel(2, 7));
    for (let x = 4; x < w - 3; x += 8) s.px(x, 4, steel(3, 6)).px(x + 2, 4, steel(3, 6));
    for (let x = rnd.int(30, 70); x < w - 20; x += rnd.int(80, 130)) s.rect(x, 2, 10, h - 4, steel(2, 6)).px(x + 2, 3, steel(4, 7)).px(x + 7, 3, steel(4, 7)).px(x + 2, h - 4, steel(4, 7)).px(x + 7, h - 4, steel(4, 7));
    weather(s, 0, 0, w, h, rnd);
    edges(s);
    return b.done();
  });
}

/** The broken edge of a floor slab: concrete band, chipped top, rebar ends sticking up and out. Anchor bottom-left. */
export function makeSlabEdge(w, variant = 0) {
  return cached('forjado:' + w + ':' + variant, () => {
    const rnd = new Rng(hashStr('forjado' + w + variant)), band = 8, h = band + 6;
    const b = new Slab('estructura-forjado-' + w, w, h);
    const s = b.s;
    s.rect(0, h - band, w, band, conc(1, 5));
    s.noise(0, h - band, w, band, [{ sh: -0.5, atop: true }, null, null, { sh: 0.3, atop: true }], { scale: 4, seed: rnd.int(1, 9999) });
    for (let x = 0; x < w;) { const cw = rnd.int(3, 9), d = rnd.int(0, 2); if (d) s.rect(x, h - band, cw, d, { erase: true }); x += cw; }   // chipped top
    for (let x = rnd.int(2, 8); x < w - 2; x += rnd.int(5, 12)) {                                        // rebar ends
      const len = rnd.int(2, 6), lean = rnd.pick([-1, 0, 0, 1]);
      s.line(x, h - band, x + lean * Math.min(2, len), h - band - len, rust(1, 7));
    }
    s.hline(0, h - 3, w, conc(0, 5));
    edges(s);
    return b.done();
  });
}

/** The mesh of the slab where the concrete broke off: a grid of thin bars (level 3), torn ends. Anchor bottom-left. */
export function makeMesh(w, variant = 0) {
  return cached('malla:' + w + ':' + variant, () => {
    const rnd = new Rng(hashStr('malla' + w + variant)), h = 10;
    const b = new Slab('estructura-ferralla-malla-' + w, w, h);
    const s = b.s;
    for (let x = 1; x < w; x += 5) if (rnd.chance(0.85)) s.vline(x, rnd.int(0, 3), h - rnd.int(0, 3), rust(0, 3));
    for (let y = 1; y < h; y += 4) for (let x = 0; x < w;) { const run = rnd.int(10, 40); if (rnd.chance(0.8)) s.hline(x, y, Math.min(run, w - x), rust(1, 3)); x += run + rnd.int(0, 6); }
    return b.done();
  });
}

/** Loose rebar: a few bent bars, 30 x 24 (level 7). Anchor bottom-left. Marked loose: it sticks out once free. */
export function makeLooseRebar(variant = 0) {
  return cached('ferralla:' + variant, () => {
    const rnd = new Rng(hashStr('ferralla' + variant)), w = 30, h = 24;
    const b = new Slab('estructura-ferralla-' + variant, w, h);
    const s = b.s;
    for (let k = rnd.int(3, 5); k > 0; k--) {
      const x0 = rnd.int(2, w - 3), y0 = h - 1, xm = x0 + rnd.int(-8, 8), ym = rnd.int(6, 16), x1 = xm + rnd.int(-6, 6), y1 = rnd.int(0, 5);
      s.line(x0, y0, xm, ym, rust(rnd.int(0, 1), 7)).line(xm, ym, Math.max(0, Math.min(w - 1, x1)), y1, rust(rnd.int(0, 1), 7));
    }
    return b.done();
  });
}

/** A pipe run, w long: 'agua' (grey-green) or 'gas' (yellow), couplings, hangers up to the slab. Anchor bottom-left. */
export function makePipe(w, kind = 'agua', variant = 0) {
  return cached('tubo:' + kind + ':' + w + ':' + variant, () => {
    const rnd = new Rng(hashStr('tubo' + kind + w + variant)), h = 10;
    const C = kind === 'gas' ? PAL.plasticYellow : PAL.verdigris;
    const b = new Slab('estructura-tubo-' + kind + '-' + w, w, h);
    const s = b.s;
    s.rect(0, h - 4, w, 4, { c: mix(C[1], ST[1], 0.4), h: 6, g: GLOSS.metal, e: 0 }).hline(0, h - 4, w, { c: mix(C[3], ST[3], 0.3), h: 6, g: GLOSS.metal, e: 0 });
    for (let x = rnd.int(6, 20); x < w - 4; x += rnd.int(28, 44)) {
      s.rect(x, h - 5, 3, 6, { c: mix(C[2], ST[2], 0.4), h: 7, g: GLOSS.metal, e: 0 });
      if (rnd.chance(0.6)) s.vline(x + 1, 0, h - 5, steel(1, 5));
    }
    if (kind === 'gas') for (let x = rnd.int(10, 30); x < w - 10; x += rnd.int(60, 90)) s.rect(x, h - 3, 6, 1, rust(0, 7));
    return b.done();
  });
}

/** A ventilation duct, w x 12: galvanised panels, seams, a grille. Anchor bottom-left. */
export function makeDuct(w, variant = 0) {
  return cached('conducto:' + w + ':' + variant, () => {
    const rnd = new Rng(hashStr('conducto' + w + variant)), h = 12;
    const b = new Slab('estructura-conducto-' + w, w, h);
    const s = b.s;
    s.rect(0, 0, w, h, { c: ST[2], h: 5, g: GLOSS.metal, e: 0 }).hline(0, 0, w, { c: ST[3], h: 6, g: GLOSS.metal, e: 0 });
    for (let x = rnd.int(10, 24); x < w - 2; x += 24) s.vline(x, 0, h, { c: ST[1], h: 6, g: GLOSS.metal, e: 0 });
    const gx = rnd.int(4, Math.max(5, w - 16));
    for (let y = 3; y < h - 2; y += 2) s.hline(gx, y, 10, { c: PAL.iron[1], h: 4, e: 0 });
    s.noise(0, 0, w, h, [null, null, null, { sh: -0.3, atop: true }], { scale: 7, seed: rnd.int(1, 9999) });
    return b.done();
  });
}

/** A cable tray, w long, full of cables in colours (levels 5..7). Anchor bottom-left. */
export function makeCableTray(w, variant = 0) {
  return cached('bandeja:' + w + ':' + variant, () => {
    const rnd = new Rng(hashStr('bandeja' + w + variant)), h = 7;
    const b = new Slab('estructura-cable-bandeja-' + w, w, h);
    const s = b.s;
    for (let y = 1; y < 4; y++) s.hline(0, y, w, { c: pick(rnd, [PAL.neonRed[0], PAL.denim[1], PAL.coat[2], PAL.plasticYellow[0], PAL.rubber[2]]), h: 5 + (y & 1), e: 0 });
    s.rect(0, 4, w, 3, steel(2, 6));
    for (let x = 2; x < w; x += 4) s.px(x, 5, { c: PAL.iron[0], h: 5, e: 0 });
    return b.done();
  });
}

/** A loose bundle of cables drooping from the tray, w wide, up to 26 deep (levels 5..8). Anchor bottom-left. */
export function makeCableBundle(w, variant = 0) {
  return cached('cable:' + w + ':' + variant, () => {
    const rnd = new Rng(hashStr('cable' + w + variant)), h = 26;
    const b = new Slab('estructura-cable-' + w, w, h);
    const s = b.s;
    for (let k = rnd.int(3, 6); k > 0; k--) {
      const sag = rnd.int(6, h - 2), col = pick(rnd, [PAL.neonRed[0], PAL.denim[1], PAL.rubber[1], PAL.plasticYellow[0], PAL.leaf[1]]), lv = rnd.int(5, 8);
      let px = 0, py = 0;
      for (let x = 0; x < w; x++) {
        const t = x / (w - 1), y = Math.round(sag * 4 * t * (1 - t));
        if (x) s.line(px, py, x, y, { c: col, h: lv, e: 0 });
        px = x; py = y;
      }
    }
    if (rnd.chance(0.6)) { const x = rnd.int(4, w - 4); s.line(x, 0, x + rnd.int(-3, 3), h - 1, { c: PAL.rubber[1], h: 8, e: 0 }); }   // a cut end hanging
    return b.done();
  });
}

/** A junction box, 10 x 9, with conduits and a label. Anchor bottom-left. */
export function makeJunctionBox(variant = 0) {
  return cached('caja:' + variant, () => {
    const rnd = new Rng(hashStr('caja' + variant));
    const b = new Slab('estructura-cable-caja-' + variant, 10, 12);
    const s = b.s;
    s.rect(0, 3, 10, 9, { c: mix(ST[1], PAL.paper[1], 0.3), h: 7, g: GLOSS.metal, e: 0 }).rect(2, 5, 6, 2, { c: rnd.pick([PAL.plasticYellow[2], PAL.paper[3]]), h: 8, e: 0 });
    s.vline(2, 0, 3, steel(1, 6)).vline(7, 0, 3, steel(1, 6));
    return b.done();
  });
}

/** A piece of the stair core: one flight across a storey, w x h. Anchor bottom-left. */
export function makeStairCore(w, h) {
  return cached('escalera:' + w + ':' + h, () => {
    const b = new Slab('estructura-escalera-' + h, w, h);
    const s = b.s, n = 9;
    s.rect(0, 0, w, h, conc(0, 2));
    for (let k = 0; k < n; k++) { const x = Math.round((k * (w - 6)) / n), y = h - Math.round(((k + 1) * (h - 4)) / n); s.rect(x, y, Math.round((w - 6) / n) + 1, h - y, conc(2, 4)).hline(x, y, Math.round((w - 6) / n) + 1, conc(3, 5)); }
    s.line(0, h - 22, w - 6, 2, steel(2, 7)).line(0, h - 20, w - 6, 4, steel(1, 6));
    edges(s);
    return b.done();
  });
}

/** A piece of the lift shaft: dark well, guide rails, cables, the counterweight now and then. Anchor bottom-left. */
export function makeLiftShaft(w, h, variant = 0) {
  return cached('ascensor:' + w + ':' + h + ':' + variant, () => {
    const rnd = new Rng(hashStr('ascensor' + w + h + variant));
    const b = new Slab('estructura-ascensor-' + h, w, h);
    const s = b.s;
    s.rect(0, 0, w, h, conc(0, 1)).rect(0, 0, 3, h, conc(1, 5)).rect(w - 3, 0, 3, h, conc(1, 5));
    s.vline(5, 0, h, steel(2, 6)).vline(w - 6, 0, h, steel(2, 6));
    for (const x of [Math.round(w / 2) - 2, Math.round(w / 2) + 1]) s.vline(x, 0, h, steel(3, 4));
    if (variant % 2) s.rect(Math.round(w / 2) - 4, rnd.int(10, h - 30), 8, 20, steel(1, 5));
    return b.done();
  });
}

/** The foundation band of a building, w long: a concrete footing with rebar stubs. Anchor: the ground line, 12 rows from the bottom. */
export function makeFoundation(id, w) {
  return cached('cimiento:' + id + ':' + w, () => {
    const rnd = new Rng(hashStr('cimiento' + id)), h = 16;
    const b = new Slab('cimiento-' + id, w, h, { ay: 12 });
    const s = b.s;
    s.rect(0, 2, w, h - 2, conc(1, 6)).hline(0, 2, w, conc(3, 7));
    s.noise(0, 2, w, h - 2, [{ sh: -0.5, atop: true }, null, null, { sh: 0.3, atop: true }], { scale: 6, seed: rnd.int(1, 9999) });
    for (let x = rnd.int(3, 10); x < w - 3; x += rnd.int(14, 30)) s.vline(x, 0, 2, rust(1, 7));
    edges(s);
    return b.done();
  });
}

const pick = (rnd, a) => a[rnd.int(0, a.length - 1)];

/**
 * A LEAF of the wall, one storey w x h, with its bond (bond.js). Inner leaves behind the skin: 'bloque' (concrete
 * block), 'ladrillo' (brick), 'panel' (drywall boards); room side: 'yeso' (plaster), 'papel' (wallpaper strips);
 * skins, for test pages: 'azulejo', 'chapa', 'vidrio'. Units on level 4, joints one level back (air between
 * courses). Named 'muro-<kind>-<w>'. Anchor bottom-left.
 */
export function makeWallLeaf(kind, w, h, variant = 0) {
  return cached('muro:' + kind + ':' + w + ':' + h + ':' + variant, () => {
    const rnd = new Rng(hashStr('muro' + kind + w + h + variant));
    const b = new Slab('muro-' + kind + '-' + w, w, h);
    const s = b.s;
    const unit = (C, g) => (cx, cy, cw, ch, col, row, r) => s.rect(cx, cy, Math.max(1, cw - 1), Math.max(1, ch - 1), { c: C[r > 0.82 ? 3 : r < 0.18 ? 1 : 2], h: 4, g, e: 0 });
    const masonry = (bk, C, Mo, bw, bh, offset, g) => {
      s.rect(0, 0, w, h, { c: Mo, h: 3, g, e: 0 });
      s.bricks(0, 0, w, h, bw, bh, unit(C, g), { seed: rnd.int(1, 9999), offset: bw ? offset / bw : 0 });
      recordBond(s, { kind: bk, x: 0, y: 0, w, h, bw, bh, offset });
    };
    if (kind === 'bloque') masonry('bloque', CO, mix(CO[0], CO[1], 0.4), 16, 8, 8, GLOSS.concrete);
    else if (kind === 'ladrillo') masonry('ladrillo', PAL.brick, mix(PAL.brick[0], CO[1], 0.6), 8, 4, 4, GLOSS.concrete);
    else if (kind === 'azulejo') masonry('azulejo', PAL.tileWhite, mix(PAL.tileWhite[0], CO[0], 0.5), 6, 6, 0, GLOSS.tile);
    else if (kind === 'panel' || kind === 'chapa' || kind === 'vidrio') {
      const [bw, C, lv] = kind === 'panel' ? [48, PAL.paper, 4] : kind === 'chapa' ? [24, PAL.steel, 5] : [8, PAL.glass, 2];
      s.rect(0, 0, w, h, { c: C[2], h: lv, g: kind === 'vidrio' ? GLOSS.glass : GLOSS.metal, e: 0 });
      for (let x = bw - 1; x < w; x += bw) s.vline(x, 0, h, { c: C[0], h: lv - 1, e: 0 });
      if (kind === 'chapa') for (let x = 1; x < w; x += 4) s.vline(x, 0, h, { c: C[3], h: lv, e: 0 });
      if (kind === 'panel') for (let x = 3; x < w; x += bw) for (let y = 6; y < h; y += 16) s.px(x, y, { c: C[0], h: lv, e: 0 }).px(x + bw - 8, y, { c: C[0], h: lv, e: 0 });
      recordBond(s, { kind, x: 0, y: 0, w, h, bw, bh: h });
    } else if (kind === 'papel') {
      const P = rnd.pick([PAL.plaster, PAL.burgundy, PAL.olive, PAL.denim]), bw = 24;
      s.rect(0, 0, w, h, { c: mix(P[2], PAL.paper[3], 0.4), h: 4, g: GLOSS.cloth, e: 0 });
      const motif = rnd.int(0, 2);
      for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
        const on = motif === 0 ? (x % 6) < 2 : motif === 1 ? ((x + y) % 8 === 0 || (x - y + 64) % 8 === 0) : ((x % 8) === 3 && (y % 8) === 3);
        if (on) s.px(x, y, { c: mix(P[1], PAL.paper[2], 0.3), h: 4, g: GLOSS.cloth, e: 0 });
      }
      for (let x = bw - 1; x < w; x += bw) s.vline(x, 0, h, { c: mix(P[1], PAL.coat[1], 0.3), h: 4, e: 0 });
      s.rect(0, h - 4, w, 4, { c: M.wood[1], h: 5, g: GLOSS.wood, e: 0 });                    // skirting
      recordBond(s, { kind: 'papel', x: 0, y: 0, w, h, bw, bh: h });
    } else {
      s.rect(0, 0, w, h, { c: mix(PAL.paper[3], CO[2], 0.4), h: 4, g: GLOSS.concrete, e: 0 });
      s.noise(0, 0, w, h, [{ sh: -0.25, atop: true }, null, null, { sh: 0.2, atop: true }], { scale: 9, seed: rnd.int(1, 9999) });
      s.rect(0, h - 4, w, 4, { c: mix(PAL.paper[2], CO[1], 0.5), h: 5, e: 0 });
      recordBond(s, { kind: 'enfoscado', x: 0, y: 0, w, h, bw: 0, bh: 0 });
    }
    s.noise(0, 0, w, h, [{ sh: -0.3, atop: true }, null, null, null], { scale: 11, seed: rnd.int(1, 9999) });
    edges(s);
    return b.done();
  });
}

// ---------------------------------------------------------------------------------------------------------
// The structure of a storey
// ---------------------------------------------------------------------------------------------------------

/** The columns of a storey (world px): both ends and every ~110 px between. */
export function pillarsOf(slot) {
  const w = slot.x1 - slot.x0, n = Math.max(2, Math.round(w / 110) + 1);
  return Array.from({ length: n }, (_, i) => ({ id: `${slot.id}-pilar-${i}`, x: +(slot.x0 + 6 + (i * (w - 12)) / (n - 1)).toFixed(1) }));
}

/**
 * Set floor.supports on every record: the ids of the columns of the storey below (same building, under its
 * span), or the building's foundation ('cimiento-<building>') for the lowest storeys.
 * @param {Object[]} floors  floor records with pillars
 */
export function linkSupports(floors) {
  const by = new Map();
  for (const f of floors) { const k = f.building + ':' + (f.floor + (f.storeys || 1) - 1); if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
  for (const f of floors) {
    const below = by.get(f.building + ':' + (f.floor - 1)) || [];
    const cols = below.flatMap((b) => b.pillars || []);
    let sup = cols.filter((c) => c.x >= f.x0 - 4 && c.x <= f.x1 + 4);
    if (!sup.length && cols.length) sup = cols.slice().sort((a, b) => Math.abs(a.x - (f.x0 + f.x1) / 2) - Math.abs(b.x - (f.x0 + f.x1) / 2)).slice(0, 2);
    f.supports = sup.length ? sup.map((c) => c.id) : ['cimiento-' + f.building];
  }
  return floors;
}

// depth (px behind the facade face) of every layer, front to back. In front of the inner leaf: the window cards
// of the facades (towers 8 and 20, plinths 10); behind the room-side finish: the room (front card at 52 and deeper).
const DZ = { bloque: 24, ferralla: 26, cable: 27, forjado: 28, caja: 29, pilar: 30, viga: 32, malla: 33, bandeja: 36, tubo: 38, conducto: 41, nucleo: 44, yeso: 47 };
/** Depth of every layer of a storey's wall behind the facade face (world px). */
export const WALL_DZ = Object.freeze({ ...DZ });

/**
 * The structure of one storey, as parts to place (see the header). Same slot as makeFloorRoom.
 * @param {Object} slot  { id, x0, x1, y0, y1, seed, pillars?, core?, wall? } world px; core: 'escalera' | 'ascensor' |
 *        null; wall: { inner, finish } the kinds of the two leaves (default 'bloque', 'yeso')
 * @param {{walls?: boolean}} [o]  walls: false = without the two leaves
 * @returns {{parts: Array<{piece: Object, x: number, y: number, dz: number, kind: string, id?: string, loose?: boolean}>}}
 */
export function makeFloorStructure(slot, o = {}) {
  const rnd = new Rng(slot.seed || hashStr(slot.id));
  const X0 = slot.x0, W = Math.max(30, Math.round(slot.x1 - slot.x0)), Y0 = slot.y0, H = Math.max(50, Math.round(slot.y1 - slot.y0));
  const v = (slot.seed || 1) % 2;
  const parts = [];
  const add = (piece, x, y, kind, o = {}) => parts.push({ piece, x, y, dz: DZ[o.dz || kind], kind, ...o.extra });
  // the leaves of the wall: inner leaf behind the skin, finish on the room side
  if (o.walls !== false) {
    const wl = slot.wall || {};
    add(makeWallLeaf(wl.inner || 'bloque', W, H, v), X0, Y0, 'muro', { dz: 'bloque', extra: { id: slot.id + '-muro-' + (wl.inner || 'bloque') } });
    add(makeWallLeaf(wl.finish || 'yeso', W, H, v), X0, Y0, 'muro', { dz: 'yeso', extra: { id: slot.id + '-muro-' + (wl.finish || 'yeso') } });
  }
  // the slab under the storey, its mesh, the beam under the ceiling
  add(makeSlabEdge(W, v), X0, Y0 - 8, 'forjado');
  add(makeMesh(W, v), X0, Y0 - 3, 'ferralla', { dz: 'malla' });
  add(makeBeam(W, v), X0, Y0 + H - 9, 'viga');
  // the columns between them
  const ph = H - 12;
  for (const c of slot.pillars || pillarsOf({ ...slot, x1: X0 + W })) add(makePillar(ph, v), c.x, Y0 + 3, 'pilar', { extra: { id: c.id } });
  // services under the ceiling: pipes, a duct, the cable tray and its loose bundle, junction boxes (a narrow room, one
  // of several in a storey (floors.js zones), has fewer of the optional ones: about as many per storey as before)
  const wk = Math.min(1, W / 240);
  const pw = Math.round(W * rnd.range(0.55, 0.9)), px = X0 + rnd.int(0, W - pw);
  add(makePipe(pw, 'agua', v), px, Y0 + H - 22, 'tubo');
  if (rnd.chance(0.6 * wk)) { const gw = Math.round(W * rnd.range(0.35, 0.7)); add(makePipe(gw, 'gas', v), X0 + rnd.int(0, W - gw), Y0 + H - 28, 'tubo'); }
  if (rnd.chance(0.5 * wk)) { const dw = Math.round(W * rnd.range(0.3, 0.6)); add(makeDuct(dw, v), X0 + rnd.int(0, W - dw), Y0 + H - 25, 'conducto'); }
  const tw = Math.round(W * rnd.range(0.5, 0.85)), tx = X0 + rnd.int(0, W - tw);
  add(makeCableTray(tw, v), tx, Y0 + H - 15, 'cable', { dz: 'bandeja' });
  const bw = Math.min(60, Math.round(tw * 0.5));
  add(makeCableBundle(bw, v), tx + rnd.int(0, tw - bw), Y0 + H - 15 - 26, 'cable', { extra: { loose: true } });
  const cols = parts.filter((p) => p.kind === 'pilar');
  for (const c of cols) if (rnd.chance(0.35 * wk)) add(makeJunctionBox(rnd.int(0, 2)), c.x - 5, Y0 + rnd.int(20, 40), 'cable', { dz: 'caja' });
  // loose rebar at the slab edge
  for (let k = W < 120 ? 1 : rnd.int(1, 3); k > 0; k--) add(makeLooseRebar(rnd.int(0, 3)), X0 + rnd.int(0, Math.max(0, W - 30)), Y0 - 2, 'ferralla', { extra: { loose: true } });
  // a piece of the stair core or of the lift shaft, the same on every storey of the stretch
  if (slot.core) {
    const cw = slot.core === 'ascensor' ? 26 : 44, cx = slot.coreX ? Math.round(slot.coreX[0]) : X0 + Math.round(W * 0.68);
    add(slot.core === 'ascensor' ? makeLiftShaft(cw, H, v) : makeStairCore(cw, H), cx, Y0, slot.core === 'ascensor' ? 'ascensor' : 'escalera', { dz: 'nucleo' });
  }
  return { parts };
}

/**
 * Build the structure of one storey in the scene (lazily, the first time its facade opens).
 * @param {Object} engine  the engine (or its scene) @param {Object} slot  a floor record (floors.js)
 * @param {{layer?: Object, walls?: boolean}} [o]  layer: default the scene layer 'facade'; walls: false = without the leaves
 * @returns {{sprites: Object[], pieces: Object[], parts: Object[], remove: Function}}  parts: [{ kind, id, loose,
 *          sprites }]; every sprite carries structure = { floor: slot.id, kind, id, loose }
 */
export function placeFloorStructure(engine, slot, o = {}) {
  const scene = engine.scene || engine;
  const layer = o.layer || scene.layers.find((l) => l.name === 'facade');
  const p = parallax(layer.z), zF = slot.zFacade === undefined ? layer.z : slot.zFacade;
  const { parts } = makeFloorStructure(slot, o);
  const sprites = [], out = [];
  for (const q of parts) {
    const r = placePiece(layer, q.piece, q.x * p, q.y * p, { dz: zF - layer.z + q.dz, scale: p, lights: false });
    for (const s of r.sprites) { s.structure = { floor: slot.id, kind: q.kind, id: q.id, loose: !!q.loose }; if (q.piece.bonds) { s.kitBonds = q.piece.bonds; s.kitTrim = { x: 0, y: 0 }; } }
    sprites.push(...r.sprites);
    out.push({ kind: q.kind, id: q.id, loose: !!q.loose, sprites: r.sprites });
  }
  return {
    sprites, pieces: parts.map((q) => q.piece), parts: out,
    remove() { for (const s of sprites) if (s.layer) s.layer.remove(s); sprites.length = 0; },
  };
}
