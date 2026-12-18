// AZAHAR destruction - TARGET: one destructible sprite (a slab of the city kit on its layer).
//
// DATA (built lazily, on the first hit or by prepare() in idle time). For the frame of the sprite (fw x fh texels):
//   mat[t]     material id of texel t (materials.js: gloss + piece name), 0 = transparent
//   cellOf[t]  the CELL the texel belongs to: the unit of fracture. Cells come from the material's pattern (bricks in
//              courses, Voronoi chunks for concrete, small shards for glass, splinters for wood, strips for cloth ...),
//              cut along material borders, so a brick wall breaks into bricks and its window into shards.
//   cells      per cell: material, texel count, centroid, box, anchored, alive, cavity, and its texels (CSR list)
//   edges      the BOND GRAPH: one edge per pair of touching cells, with the bond's remaining strength
//              (min of both materials' strength x bond). Blasts wear bonds down; broken bonds split the graph.
// SUPPORT. Cells that touch the sprite's anchored borders (bottom for things that stand, sides for facades
//   between neighbours, top for cloth that hangs, both ends for cables) are anchors. After damage, a BFS from the
//   anchors over live cells and unbroken bonds finds everything still held; the rest are loose components
//   that fall (index.js turns them into debris).
// HOLES. Removed texels are cleared in the sprite's OWN copy of its frame (copied on the first edit: instances of
//   the kit may share pixels, the slabs of a street share atlas sheets) and uploaded with engine.updateTexture once
//   per frame, as a few dirty rectangles.
//   Walls hollow out in two stages: a cell knocked off leaves a CAVITY (the broken core of the wall at level 0, deep
//   behind the wall face) and only a second / stronger hit goes THROUGH, showing the layers behind (the room
//   behind the shop window, the back street).
//
// Geometry (no rotation for targets): texel (tx, ty) of the frame (top-left origin) is the world point
//   X = (sprite.x + (tx + 0.5 - ax) * k * sx) / p,  Y = (sprite.y + (fh - ty - 0.5 - ay) * k) / p,
//   Z = layer.z + sprite.dz - level * (1 + gap) * k / p          (p = parallax(layer.z), k = sprite.scale)

import { parallax } from '../constants.js';
import { MATERIAL_LIST, MATERIALS, classifyLUT, pieceRule } from './materials.js';
import { createSpriteData } from '../art/spritedata.js';

const BRICK = MATERIALS.ladrillo;
/** brick tones of the masonry behind the skins (one per building) and the mortar */
const BRICK_TONES = [[150, 70, 50], [136, 80, 58], [118, 58, 44], [158, 94, 68], [128, 72, 62]], MORTAR = [116, 108, 96];

const ANCHORS = {
  building: { bottom: true, sides: true },
  sign: { top: true, sides: true },
  screen: { top: true, sides: true, bottom: true },
  cloth: { top: true },
  cable: { sides: true },
  explosive: { bottom: true },
  vehicle: { bottom: true },
  prop: { bottom: true },
  fixture: { top: true, sides: true, bottom: true },
};
/** loose components of a BUILDING bigger than this (cells) are held anyway (a facade does not fall over in one piece);
 *  anything else (a lamp post, a sign, an awning) falls whole however big */
const HOLD_CELLS = 260;
/** tile size (texels) of the grid of cells that blasts look up */
const GRID = 16;
/** dirty rectangles kept apart per target before they merge */
const DIRTY_RECTS = 4;
/**
 * WALLS IN LAYERS. The wall materials of a building (plaster, concrete, brick, tiles) are a SKIN over MASONRY: the skin
 * (the painted pixels) flakes off in plates, which shows bricks a level deeper with their mortar joints sunk another
 * level; the bricks then go one by one, which leaves the hollow (the existing cavity) and at last a hole through. The
 * cells of a wall are those bricks (BRICK_W x BRICK_H texels with the mortar, courses offset by half a brick); a
 * plate of skin is a group of bricks around a jittered seed (cFlake), so each layer breaks with its own shape.
 */
const BRICK_W = 10, BRICK_H = 4;
const brickKey = (x, y) => { const row = (y / BRICK_H) | 0; return row * 4096 + (((x + ((row & 1) ? BRICK_W >> 1 : 0)) / BRICK_W) | 0) + 2048; };
const WALL = new Set(['yeso', 'hormigon', 'ladrillo', 'azulejo']);

const hash2 = (x, y, s) => {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297a2d39) >>> 0; h ^= h >>> 15;
  return (h >>> 8) / 16777216;
};

/**
 * The pattern of a material over a frame of fw x fh texels: a function (x, y) -> key (under 2^22); texels with the
 * same key (and material) form one cell. Bricks in courses, splinters and strips with a random offset per column, a
 * grid, or Voronoi chunks from a jittered grid of seeds (glass shards stretched along a random direction per seed).
 * The seeds and offsets are computed once per frame, not per texel.
 */
function makeKeyer(m, seed, fw, fh) {
  const [cw, ch] = m.cell;
  switch (m.pattern) {
    case 'brick':
      return (x, y) => { const row = (y / ch) | 0; return row * 4096 + (((x + ((row & 1) ? cw >> 1 : 0)) / cw) | 0) + 2048; };
    case 'splinter':
    case 'strips': {
      const k = m.pattern === 'splinter' ? 7 : 3, cols = Math.ceil(fw / cw) + 1, off = new Int32Array(cols);
      for (let c = 0; c < cols; c++) off[c] = Math.floor(hash2(c, k, seed) * ch);
      return (x, y) => { const col = (x / cw) | 0; return (((y + off[col]) / ch) | 0) * 4096 + col + 2048; };
    }
    case 'grid':
      return (x, y) => ((y / ch) | 0) * 4096 + ((x / cw) | 0) + 2048;
    case 'voronoi':
    default: {
      // seeds of the grid cells -1 .. n in both directions (table index = cell + 1)
      const S = cw, gw = Math.ceil(fw / S) + 3, gh = Math.ceil(fh / S) + 3, n = gw * gh;
      const PX = new Float32Array(n), PY = new Float32Array(n), C = new Float32Array(n), SN = new Float32Array(n);
      const stretch = m.fracture === 'shatter' || m.fracture === 'pop';
      for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
        const cx = i - 1, cy = j - 1, q = j * gw + i;
        PX[q] = (cx + 0.15 + 0.7 * hash2(cx, cy, seed)) * S; PY[q] = (cy + 0.15 + 0.7 * hash2(cx, cy, seed + 1)) * S;
        if (stretch) { const a = hash2(cx, cy, seed + 2) * Math.PI; C[q] = Math.cos(a); SN[q] = Math.sin(a); }
      }
      return (x, y) => {
        const gx = (x / S) | 0, gy = (y / S) | 0;
        let best = 1e9, bk = 0;
        for (let j = 0; j <= 2; j++) for (let i = 0; i <= 2; i++) {
          const q = (gy + j) * gw + gx + i;
          let dx = x + 0.5 - PX[q], dy = y + 0.5 - PY[q];
          if (stretch) { const u = dx * C[q] + dy * SN[q], v = -dx * SN[q] + dy * C[q]; dx = u * 0.55; dy = v * 1.4; }
          const d = dx * dx + dy * dy;
          if (d < best) { best = d; bk = q; }
        }
        return bk;
      };
    }
  }
}

let SEQ = 1;

export class Target {
  /**
   * @param {Object} sys   the destruction system (index.js)
   * @param {Object} sprite  live engine sprite
   * @param {Object} [o]  { name, kind, material, anchors: {bottom, sides, top}, hp, explosive: {radius, energy, delay},
   *                      lights: [engine lights that belong to it], pieceName }
   */
  constructor(sys, sprite, o = {}) {
    this.sys = sys;
    this.sprite = sprite;
    this.layer = sprite.layer;
    this.id = SEQ++;
    this.name = o.name || o.pieceName || (sprite.tex && sprite.tex.data && sprite.tex.data.name) || 'pieza';
    this.rule = pieceRule(o.pieceName || this.name);
    this.kind = o.kind || this.rule.kind || 'prop';
    this.anchors = o.anchors || ANCHORS[this.kind] || ANCHORS.prop;
    this.forced = o.material ? MATERIALS[o.material].id : 0;
    this.lights = o.lights || [];
    this.hp = o.hp !== undefined ? o.hp : (this.kind === 'explosive' ? 45 : this.kind === 'vehicle' ? 220 : Infinity);
    this.explosive = o.explosive || (this.kind === 'explosive' ? { radius: 70, energy: 130, delay: 0.35 } : this.kind === 'vehicle' ? { radius: 115, energy: 170, delay: 2.6 } : null);
    this.group = o.group || null;     // targets of one Piece share a group (a neon sign and its backing go dark together)
    this.inPlace = !!o.inPlace;       // its frame is used by no other sprite and its sheet belongs to the scene: no copy
    this.popped = false;
    this.armed = false;
    this.ready = false;
    this.dirty = null;
    this._geom();
  }

  // ------------------------------------------------------------------------------------------------ geometry
  _geom() {
    const s = this.sprite, tex = s.tex;
    const frs = tex._frames;
    const fr = frs[Math.max(0, Math.min(frs.length - 1, Math.floor(s.frame) || 0))];
    this.fr = fr;
    this.fw = fr.w; this.fh = fr.h;
    this.p = parallax(this.layer.z);
    this.k = s.scale || 1;
    this.sx = s.flipX ? -1 : 1;
    this.ax = s.ax !== undefined ? s.ax : fr.ax;
    this.ay = s.ay !== undefined ? s.ay : fr.ay;
    this.zBase = this.layer.z + s.dz;
    const rel = tex.relief;
    this.levelScale = rel ? rel.scale : 0;
    this.perLevel = (1 + (s.gap || 0)) * this.k * (s.relief === undefined ? 1 : s.relief) / this.p;
    const maxLv = rel ? rel.max : 0;
    this.zFront = this.zBase - maxLv * this.perLevel;
    // world box
    const x0 = (s.x + (0 - this.ax) * this.k * this.sx) / this.p, x1 = (s.x + (this.fw - this.ax) * this.k * this.sx) / this.p;
    this.X0 = Math.min(x0, x1); this.X1 = Math.max(x0, x1);
    this.Y0 = (s.y - this.ay * this.k) / this.p; this.Y1 = (s.y + (this.fh - this.ay) * this.k) / this.p;
    this.texelWorld = this.k / this.p;
  }

  /** World X, Y of the centre of texel (tx, ty) into out. */
  texelXY(tx, ty, out) {
    const s = this.sprite;
    out.x = (s.x + (tx + 0.5 - this.ax) * this.k * this.sx) / this.p;
    out.y = (s.y + (this.fh - ty - 0.5 - this.ay) * this.k) / this.p;
    return out;
  }

  /** World X, Y -> frame texel coordinates (floats) into out. */
  worldToTexel(X, Y, out) {
    const s = this.sprite;
    out.x = (X * this.p - s.x) / (this.k * this.sx) + this.ax;
    out.y = this.fh - ((Y * this.p - s.y) / this.k + this.ay);
    return out;
  }

  /** Depth (world Z) of a texel of height code A (normal.A). */
  zOfCode(A) { return this.zBase - A * this.levelScale * this.perLevel; }

  /** Index into the SpriteData buffers (x 4) of frame texel (tx, ty). */
  sheetIndex(tx, ty) { return ((this.fr.y + ty) * this.sd.w + this.fr.x + tx) * 4; }

  /** Opaque texel at world (X, Y)? Returns its height code + 1, or 0. */
  solidAt(X, Y) {
    const t = this.worldToTexel(X, Y, this._tmp || (this._tmp = { x: 0, y: 0 }));
    const tx = Math.floor(t.x), ty = Math.floor(t.y);
    if (tx < 0 || ty < 0 || tx >= this.fw || ty >= this.fh) return 0;
    const sd = this.sprite.tex.data, i = ((this.fr.y + ty) * sd.w + this.fr.x + tx) * 4;
    return sd.albedo[i + 3] ? sd.normal[i + 3] + 1 : 0;
  }

  // ------------------------------------------------------------------------------------------------ preparation
  /**
   * Copy on write: before the first edit, the sprite gets its OWN texture holding only its frame (the pixels of
   * the kit may be shared by other instances, and the slabs of a street share atlas sheets of up to 2048 x 4096) -
   * unless it was registered inPlace (the only user of its frame in a sheet built for the scene: edited there).
   * The sprite object is kept (rooms and cutaways hold it): only its tex / frame change. Frame-relative data
   * (material map, cells, bonds) stays valid.
   */
  own() {
    if (this.owned) return;
    this.owned = true;
    if (this.inPlace) return;     // the only user of its frame in a sheet of the scene: edited where it is
    const s = this.sprite, src = this.sd, fr = this.fr, fw = this.fw, fh = this.fh;
    const sd = createSpriteData(fw, fh);
    for (let y = 0; y < fh; y++) {
      const a = ((fr.y + y) * src.w + fr.x) * 4, b = (y * fw) * 4, n = fw * 4;
      sd.albedo.set(src.albedo.subarray(a, a + n), b); sd.normal.set(src.normal.subarray(a, a + n), b); sd.emissive.set(src.emissive.subarray(a, a + n), b);
    }
    sd.frames = [{ x: 0, y: 0, w: fw, h: fh, ax: fr.ax, ay: fr.ay }];
    if (src.relief) sd.relief = { ...src.relief };
    sd.name = this.name;
    const tex = this.sys.engine.createTexture(sd);
    s.tex = tex; s.frame = 0;
    this.tex = tex; this.sd = sd;
    this._geom();
    this.sys._owned.add(tex);
  }

  /** Build the material map, the cells and the bonds now (reads the shared pixels: nothing is copied until an edit). */
  prepare() {
    if (this.ready) return;
    const g = this._gen || (this._gen = this._build());
    while (!g.next().done);
  }

  /** Build for at most ms milliseconds (idle time: a big wall takes ~30 ms in all); true once it is ready. */
  prepareSome(ms) {
    if (this.ready) return true;
    const g = this._gen || (this._gen = this._build()), t0 = performance.now();
    do { if (g.next().done) return true; } while (performance.now() - t0 < ms);
    return false;
  }

  /** The build, as steps of 16 rows (prepare / prepareSome run it). */
  *_build() {
    this.tex = this.sprite.tex;
    this.sd = this.tex.data;
    this.owned = this.sys._owned.has(this.tex);
    this._geom();
    const { fw, fh } = this, n = fw * fh;
    const A = this.sd.albedo, N = this.sd.normal, E = this.sd.emissive;
    const mat = this.mat = new Uint8Array(n);
    const cellOf = this.cellOf = new Int32Array(n).fill(-1);
    const keyMap = new Map(), keyers = [], lut = classifyLUT(this.rule, this.forced), wallKind = this.kind === 'building';
    const seed = this.id * 31 + 7;
    let nc = 0, lastKey = -1, lastC = -1;
    const cMatL = [];
    for (let ty = 0; ty < fh; ty++) {
      let i = this.sheetIndex(0, ty);
      for (let tx = 0; tx < fw; tx++, i += 4) {
        if (A[i + 3] === 0) continue;
        const t = ty * fw + tx;
        const glow = E[i] > 70 || E[i + 1] > 70 || E[i + 2] > 70 ? 2 : 0, brick = A[i] > 45 && A[i + 1] < A[i] * 0.66 ? 1 : 0;
        const m = lut[(N[i + 2] << 2) | glow | brick];
        mat[t] = m;
        const kf = keyers[m] || (keyers[m] = wallKind && WALL.has(MATERIAL_LIST[m].name) ? brickKey : makeKeyer(MATERIAL_LIST[m], seed, fw, fh));
        const key = m * 4194304 + kf(tx, ty);
        // (runs of texels of one cell along a row skip the map)
        let c = key === lastKey ? lastC : keyMap.get(key);
        if (c === undefined) { c = nc++; keyMap.set(key, c); cMatL.push(m); }
        lastKey = key; lastC = c;
        cellOf[t] = c;
      }
      lastKey = -1;
      if ((ty & 15) === 15) yield;
    }
    this.nc = nc;
    const cMat = this.cMat = Uint8Array.from(cMatL);
    const cN = this.cN = new Int32Array(nc);
    const cSx = new Float32Array(nc), cSy = new Float32Array(nc);
    const cBox = this.cBox = new Int16Array(nc * 4);
    for (let c = 0; c < nc; c++) { cBox[c * 4] = 32767; cBox[c * 4 + 1] = 32767; cBox[c * 4 + 2] = -1; cBox[c * 4 + 3] = -1; }
    const anchor = this.cAnchor = new Uint8Array(nc);
    const an = this.anchors;
    for (let ty = 0; ty < fh; ty++) for (let tx = 0; tx < fw; tx++) {
      const c = cellOf[ty * fw + tx];
      if (c < 0) continue;
      cN[c]++; cSx[c] += tx + 0.5; cSy[c] += ty + 0.5;
      const o = c * 4;
      if (tx < cBox[o]) cBox[o] = tx; if (ty < cBox[o + 1]) cBox[o + 1] = ty;
      if (tx > cBox[o + 2]) cBox[o + 2] = tx; if (ty > cBox[o + 3]) cBox[o + 3] = ty;
      if ((an.bottom && ty === fh - 1) || (an.top && ty === 0) || (an.sides && (tx === 0 || tx === fw - 1))) anchor[c] = 1;
      if (tx === fw - 1 && (ty & 31) === 31) yield;
    }
    yield;
    this.cCx = new Float32Array(nc); this.cCy = new Float32Array(nc);
    for (let c = 0; c < nc; c++) { this.cCx[c] = cSx[c] / cN[c]; this.cCy[c] = cSy[c] / cN[c]; }
    // texel lists (CSR)
    const start = this.cStart = new Int32Array(nc + 1);
    for (let c = 0; c < nc; c++) start[c + 1] = start[c] + cN[c];
    const fill = new Int32Array(nc);
    const list = this.cTexels = new Int32Array(start[nc]);
    for (let t = 0; t < n; t++) { const c = cellOf[t]; if (c >= 0) list[start[c] + fill[c]++] = t; }
    this.cAlive = new Uint8Array(nc).fill(1);
    this.cQueued = new Uint8Array(nc);      // waiting to be spawned as a piece: holds nothing any more
    this.cCavity = new Uint8Array(nc);
    this.cDmg = new Float32Array(nc);
    this.cStamp = new Int32Array(nc);
    // bonds: touching cells (4-neighbourhood), counted
    const eMap = new Map();
    const link = (a, b) => {
      if (a === b || a < 0 || b < 0) return;
      const key = a < b ? a * nc + b : b * nc + a;
      eMap.set(key, (eMap.get(key) || 0) + 1);
    };
    for (let ty = 0; ty < fh; ty++) {
      for (let tx = 0; tx < fw; tx++) {
        const t = ty * fw + tx, c = cellOf[t];
        if (c < 0) continue;
        if (tx + 1 < fw && cellOf[t + 1] !== c) link(c, cellOf[t + 1]);
        if (ty + 1 < fh && cellOf[t + fw] !== c) link(c, cellOf[t + fw]);
      }
      if ((ty & 15) === 15) yield;
    }
    yield;
    const ne = this.ne = eMap.size;
    const eA = this.eA = new Int32Array(ne), eB = this.eB = new Int32Array(ne), eHp = this.eHp = new Float32Array(ne);
    this.eStamp = new Int32Array(ne);
    const deg = new Int32Array(nc + 1);
    let e = 0;
    for (const [key, cnt] of eMap) {
      const a = Math.floor(key / nc), b = key - a * nc;
      eA[e] = a; eB[e] = b;
      const ma = MATERIAL_LIST[cMat[a]], mb = MATERIAL_LIST[cMat[b]];
      // a joint is as strong as the weaker side; long joints hold a little better
      // a joint is as strong as the weaker side, long joints hold a little better, and no two joints are alike (some
      // bricks drop at once, some hang on by a corner)
      eHp[e] = Math.min(ma.strength * ma.bond, mb.strength * mb.bond) * (0.75 + 0.25 * Math.min(2, Math.sqrt(cnt / 3))) * (0.4 + 1.2 * hash2(a, b, seed));
      deg[a + 1]++; deg[b + 1]++;
      e++;
    }
    yield;
    for (let c = 0; c < nc; c++) deg[c + 1] += deg[c];
    this.adjStart = deg;
    const adjE = this.adjE = new Int32Array(ne * 2);
    const f2 = new Int32Array(nc);
    for (let k = 0; k < ne; k++) { adjE[deg[eA[k]] + f2[eA[k]]++] = k; adjE[deg[eB[k]] + f2[eB[k]]++] = k; }
    this._queue = new Int32Array(nc);
    this._seen = new Int32Array(nc);
    this._seenStamp = 0;
    this._seeds = [];                       // cells next to the damage since the last support check
    // spatial grid of the cells (by centroid, GRID x GRID texel tiles): a blast only looks at the tiles it reaches
    const gw = this.gw = Math.ceil(fw / GRID), gh = this.gh = Math.ceil(fh / GRID);
    const gStart = this.gStart = new Int32Array(gw * gh + 1);
    const tileOf = new Int32Array(nc);
    for (let c = 0; c < nc; c++) { const g = Math.min(gh - 1, (this.cCy[c] / GRID) | 0) * gw + Math.min(gw - 1, (this.cCx[c] / GRID) | 0); tileOf[c] = g; gStart[g + 1]++; }
    for (let g = 0; g < gw * gh; g++) gStart[g + 1] += gStart[g];
    const gFill = new Int32Array(gw * gh);
    const gCells = this.gCells = new Int32Array(nc);
    for (let c = 0; c < nc; c++) gCells[gStart[tileOf[c]] + gFill[tileOf[c]]++] = c;
    // the layers of the walls: which cells are wall (skin over masonry), their layer (0 skin, 1 bricks), their plate
    this.cWall = new Uint8Array(nc); this.cLayer = new Uint8Array(nc); this.cFlake = new Int32Array(nc);
    if (wallKind) for (let c = 0; c < nc; c++) {
      if (!WALL.has(MATERIAL_LIST[cMat[c]].name)) continue;
      this.cWall[c] = 1;
      const fx = Math.floor(this.cCx[c] / 15), fy = Math.floor(this.cCy[c] / 11), j = hash2(fx, fy, seed + 9);
      this.cFlake[c] = (fy + (j < 0.3 ? 1 : 0)) * 4096 + fx + (j > 0.7 ? 1 : 0);
    }
    this.materialCount = new Int32Array(MATERIAL_LIST.length);
    for (let c = 0; c < nc; c++) this.materialCount[cMat[c]] += cN[c];
    this.ready = true;
    this._gen = null;
  }

  /** World position of a cell's centroid (face depth) into out. */
  cellWorld(c, out) {
    this.texelXY(this.cCx[c] - 0.5, this.cCy[c] - 0.5, out);
    const t = this.cTexels[this.cStart[c]];
    const i = this.sheetIndex(t % this.fw, (t / this.fw) | 0);
    out.z = this.zOfCode(this.sd.normal[i + 3]);
    return out;
  }

  /**
   * Mark the frame rectangle (tx0, ty0) .. (tx1, ty1) inclusive as dirty. Up to DIRTY_RECTS rectangles are kept
   * apart (damage in two places of a wall uploads two small patches, not the box around both): a rectangle that
   * overlaps (or nearly touches) one already there grows it; past the limit the two that cost least together merge.
   */
  touch(tx0, ty0, tx1, ty1) {
    let D = this.dirty;
    if (!D) { D = this.dirty = []; this.sys._dirty.add(this); }
    for (const d of D) {
      if (tx0 <= d.x1 + 4 && tx1 >= d.x0 - 4 && ty0 <= d.y1 + 4 && ty1 >= d.y0 - 4) {
        if (tx0 < d.x0) d.x0 = tx0; if (ty0 < d.y0) d.y0 = ty0; if (tx1 > d.x1) d.x1 = tx1; if (ty1 > d.y1) d.y1 = ty1;
        return;
      }
    }
    D.push({ x0: tx0, y0: ty0, x1: tx1, y1: ty1 });
    if (D.length <= DIRTY_RECTS) return;
    // merge the pair whose union adds the least area
    const area = (a) => (a.x1 - a.x0 + 1) * (a.y1 - a.y0 + 1);
    let bi = 0, bj = 1, best = Infinity;
    for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) {
      const a = D[i], b = D[j];
      const u = (Math.max(a.x1, b.x1) - Math.min(a.x0, b.x0) + 1) * (Math.max(a.y1, b.y1) - Math.min(a.y0, b.y0) + 1) - area(a) - area(b);
      if (u < best) { best = u; bi = i; bj = j; }
    }
    const a = D[bi], b = D[bj];
    a.x0 = Math.min(a.x0, b.x0); a.y0 = Math.min(a.y0, b.y0); a.x1 = Math.max(a.x1, b.x1); a.y1 = Math.max(a.y1, b.y1);
    D.splice(bj, 1);
  }

  /** Texels waiting to be uploaded. */
  get dirtyArea() {
    let n = 0;
    if (this.dirty) for (const d of this.dirty) n += (d.x1 - d.x0 + 1) * (d.y1 - d.y0 + 1);
    return n;
  }

  /** Upload the dirty rectangles (called once per frame by the system, within its upload budget). */
  flush() {
    const D = this.dirty;
    if (!D) return;
    this.dirty = null;
    for (const d of D) {
      this.sys.engine.updateTexture(this.tex, this.sd, { x: this.fr.x + d.x0, y: this.fr.y + d.y0, w: d.x1 - d.x0 + 1, h: d.y1 - d.y0 + 1 });
      this.sys.stats.uploads++;
    }
  }

  // ------------------------------------------------------------------------------------------------ editing
  /**
   * Take a cell out of the sprite. cavity = leave the broken core of the wall at level 0 (a hollow, not a hole).
   */
  removeCell(c, cavity) {
    if (!this.cAlive[c]) return;
    this.own();
    const A = this.sd.albedo, N = this.sd.normal, E = this.sd.emissive;
    const m = MATERIAL_LIST[this.cMat[c]];
    const fw = this.fw;
    const keep = cavity && !this.cCavity[c] && m.core && (m.fracture === 'crumble' || m.fracture === 'splinter');
    for (let k = this.cStart[c]; k < this.cStart[c + 1]; k++) {
      const t = this.cTexels[k], tx = t % fw, ty = (t / fw) | 0;
      const i = this.sheetIndex(tx, ty);
      if (keep) {
        // broken core: the material's inside, rough (two tones), flat at the back of the slab
        const r = hash2(tx, ty, 99) < 0.35 ? 0.62 : hash2(tx >> 1, ty >> 1, 5) < 0.5 ? 0.8 : 0.95;
        A[i] = m.core[0] * r; A[i + 1] = m.core[1] * r; A[i + 2] = m.core[2] * r;
        N[i] = 128; N[i + 1] = 128; N[i + 2] = 10; N[i + 3] = 0;
        E[i] = 0; E[i + 1] = 0; E[i + 2] = 0;
      } else {
        A[i] = 0; A[i + 1] = 0; A[i + 2] = 0; A[i + 3] = 0;
        N[i + 3] = 0; E[i] = 0; E[i + 1] = 0; E[i + 2] = 0;
        this.mat[t] = 0;
      }
    }
    const b = c * 4;
    this.touch(this.cBox[b], this.cBox[b + 1], this.cBox[b + 2], this.cBox[b + 3]);
    // its neighbours may have lost their hold
    for (let k = this.adjStart[c]; k < this.adjStart[c + 1]; k++) { const e = this.adjE[k]; this._seeds.push(this.eA[e] === c ? this.eB[e] : this.eA[e]); }
    if (keep) {
      // the hollow stays: anchored to the back of the wall, no longer bonded to anything, cheap to knock through
      this.cCavity[c] = 1;
      this.cAnchor[c] = 1;
      for (let k = this.adjStart[c]; k < this.adjStart[c + 1]; k++) this.eHp[this.adjE[k]] = 0;
    } else {
      this.cAlive[c] = 0;
      this.materialCount[this.cMat[c]] -= this.cN[c];
    }
    this._needSupport = true;
  }

  /**
   * Paint the bricks behind the skin into wall cell c: brick faces a level deeper than the skin was, mortar joints a
   * level deeper still, a tone per brick; the cell is brick from now on (layer 1).
   */
  paintMasonry(c) {
    if (!this.cWall[c] || this.cLayer[c] !== 0 || this.cCavity[c]) return;
    this.own();
    this.cLayer[c] = 1;
    const A = this.sd.albedo, N = this.sd.normal, E = this.sd.emissive, fw = this.fw;
    const lv = Math.max(1, Math.round(1 / (this.levelScale || 0.25)));
    const tone = BRICK_TONES[this.id % BRICK_TONES.length];
    for (let k = this.cStart[c]; k < this.cStart[c + 1]; k++) {
      const t = this.cTexels[k], tx = t % fw, ty = (t / fw) | 0, i = this.sheetIndex(tx, ty);
      if (!A[i + 3]) continue;
      const row = (ty / BRICK_H) | 0, bx = tx + ((row & 1) ? BRICK_W >> 1 : 0);
      const mortar = ty % BRICK_H === BRICK_H - 1 || bx % BRICK_W === BRICK_W - 1;
      const code = N[i + 3];
      if (mortar) {
        const j = 0.85 + 0.2 * hash2(tx, ty, 3);
        A[i] = MORTAR[0] * j; A[i + 1] = MORTAR[1] * j; A[i + 2] = MORTAR[2] * j;
        N[i + 3] = Math.max(0, code - 2 * lv);
      } else {
        // a tone per brick, a little grain, the top-left edge of the brick catching the light
        const b = hash2((bx / BRICK_W) | 0, row, this.id), g = 0.92 + 0.12 * hash2(tx, ty, 7);
        const edge = ty % BRICK_H === 0 || bx % BRICK_W === 0 ? 1.12 : 1;
        const k2 = (0.78 + 0.4 * b) * g * edge;
        A[i] = Math.min(255, tone[0] * k2); A[i + 1] = Math.min(255, tone[1] * k2); A[i + 2] = Math.min(255, tone[2] * k2);
        N[i + 3] = Math.max(lv, code - lv);
      }
      N[i] = 128; N[i + 1] = 128; N[i + 2] = 26;
      E[i] = 0; E[i + 1] = 0; E[i + 2] = 0;
    }
    this.materialCount[this.cMat[c]] -= this.cN[c];
    this.cMat[c] = BRICK.id;
    this.materialCount[BRICK.id] += this.cN[c];
    const b = c * 4;
    this.touch(this.cBox[b], this.cBox[b + 1], this.cBox[b + 2], this.cBox[b + 3]);
  }

  /** Raise a brick that came loose out of the wall by a level and shade it (it sticks out, ready to drop). */
  dislodge(c) {
    if (!this.cAlive[c] || (this.cDisl && this.cDisl[c])) return;
    this.own();
    (this.cDisl || (this.cDisl = new Uint8Array(this.nc)))[c] = 1;
    const A = this.sd.albedo, N = this.sd.normal, fw = this.fw, lv = Math.max(1, Math.round(1 / (this.levelScale || 0.25)));
    for (let k = this.cStart[c]; k < this.cStart[c + 1]; k++) {
      const t = this.cTexels[k], i = this.sheetIndex(t % fw, (t / fw) | 0);
      if (!A[i + 3]) continue;
      N[i + 3] = Math.min(255, N[i + 3] + lv);
      A[i] *= 0.9; A[i + 1] *= 0.88; A[i + 2] *= 0.88;
    }
    const b = c * 4;
    this.touch(this.cBox[b], this.cBox[b + 1], this.cBox[b + 2], this.cBox[b + 3]);
  }

  /** Sink the texels of a cell by `levels` and darken them (dents in metal, craters in masonry). */
  dentCell(c, levels, shade) {
    this.own();
    const A = this.sd.albedo, N = this.sd.normal, fw = this.fw, sc = this.levelScale;
    const dA = sc > 0 ? Math.round(levels / sc) : 0;
    for (let k = this.cStart[c]; k < this.cStart[c + 1]; k++) {
      const t = this.cTexels[k], tx = t % fw, ty = (t / fw) | 0;
      const i = this.sheetIndex(tx, ty);
      if (!A[i + 3]) continue;
      const j = 0.85 + 0.3 * hash2(tx, ty, c);
      A[i] *= shade * j; A[i + 1] *= shade * j; A[i + 2] *= shade * j;
      if (dA) N[i + 3] = Math.max(0, N[i + 3] - dA);
      N[i + 2] = N[i + 2] * 0.8;
    }
    const b = c * 4;
    this.touch(this.cBox[b], this.cBox[b + 1], this.cBox[b + 2], this.cBox[b + 3]);
  }

  /**
   * Crack a screen at frame texel (cx, cy): a few jagged dark lines running out from the point (its picture dies
   * along them) and the whole picture dimmed to dim (0..1).
   */
  crack(cx, cy, rnd, dim) {
    this.own();
    const A = this.sd.albedo, E = this.sd.emissive, fw = this.fw, fh = this.fh, len = Math.max(fw, fh) * 0.8;
    for (let k = 0, n = 4 + Math.floor(rnd() * 3); k < n; k++) {
      let a = (k / n) * Math.PI * 2 + rnd(), x = cx, y = cy;
      for (let st = 0; st < len; st++) {
        a += (rnd() - 0.5) * 0.8; x += Math.cos(a); y += Math.sin(a);
        const tx = Math.round(x), ty = Math.round(y);
        if (tx < 0 || ty < 0 || tx >= fw || ty >= fh) break;
        const i = this.sheetIndex(tx, ty);
        if (!A[i + 3]) break;
        A[i] = A[i] * 0.2 + 12; A[i + 1] = A[i + 1] * 0.2 + 12; A[i + 2] = A[i + 2] * 0.2 + 14;
        E[i] = 0; E[i + 1] = 0; E[i + 2] = 0;
      }
    }
    if (dim < 1) for (let ty = 0; ty < fh; ty++) {
      let i = this.sheetIndex(0, ty);
      for (let tx = 0; tx < fw; tx++, i += 4) { E[i] *= dim; E[i + 1] *= dim; E[i + 2] *= dim; }
    }
    this.touch(0, 0, fw - 1, fh - 1);
  }

  /**
   * Frost over what lies within r texels of (cx, cy): its cells turn to ice (material ice, their bonds a fraction of
   * what they were: a knock bursts them) and its pixels to frost - pale blue, glossy, their glow dying, white specks.
   */
  frost(cx, cy, r, iceId, rnd) {
    this.own();
    const A = this.sd.albedo, N = this.sd.normal, E = this.sd.emissive, fw = this.fw, fh = this.fh, r2 = r * r;
    for (let c = 0; c < this.nc; c++) {
      if (!this.cAlive[c] || this.cMat[c] === iceId) continue;
      const dx = this.cCx[c] - cx, dy = this.cCy[c] - cy;
      if (dx * dx + dy * dy > r2) continue;
      this.cMat[c] = iceId;
      for (let k = this.adjStart[c]; k < this.adjStart[c + 1]; k++) this.eHp[this.adjE[k]] *= 0.15;
    }
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(fw - 1, Math.ceil(cx + r)), y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(fh - 1, Math.ceil(cy + r));
    if (x0 > x1 || y0 > y1) return;
    for (let by = y0 & ~1; by <= y1; by += 2) for (let bx = x0 & ~1; bx <= x1; bx += 2) {
      const dx = bx + 1 - cx, dy = by + 1 - cy, d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      const q = 1 - Math.sqrt(d2) / r, f = Math.min(1, 0.45 + 0.7 * q) * (0.75 + 0.25 * rnd()), speck = rnd() < 0.06;
      for (let ty = Math.max(by, y0); ty <= Math.min(by + 1, y1); ty++) {
        let i = this.sheetIndex(Math.max(bx, x0), ty);
        for (let tx = Math.max(bx, x0); tx <= Math.min(bx + 1, x1); tx++, i += 4) {
          if (!A[i + 3]) continue;
          const l = (A[i] + A[i + 1] + A[i + 2]) / 3;
          A[i] += (l * 0.6 + 120 - A[i]) * f; A[i + 1] += (l * 0.7 + 140 - A[i + 1]) * f; A[i + 2] += (l * 0.8 + 165 - A[i + 2]) * f;
          if (speck) { A[i] = 235; A[i + 1] = 245; A[i + 2] = 255; }
          N[i + 2] = Math.max(N[i + 2], 215);
          E[i] *= 1 - 0.7 * f; E[i + 1] *= 1 - 0.7 * f; E[i + 2] *= 1 - 0.6 * f;
          if (this.mat) this.mat[ty * fw + tx] = iceId;
        }
      }
    }
    this.touch(x0, y0, x1, y1);
  }

  /** Darken the texels around (cx, cy) (scorch of a blast): f = strength 0..1 at the centre, r in texels. */
  scorch(cx, cy, r, f) {
    this.own();
    const A = this.sd.albedo, E = this.sd.emissive, fw = this.fw, fh = this.fh;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(fw - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(fh - 1, Math.ceil(cy + r));
    if (x0 > x1 || y0 > y1) return;
    const r2 = r * r;
    // one darkening per 2 x 2 block of texels (the grain of the soot)
    for (let by = y0 & ~1; by <= y1; by += 2) {
      for (let bx = x0 & ~1; bx <= x1; bx += 2) {
        const dx = bx + 1 - cx, dy = by + 1 - cy, d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const q = 1 - Math.sqrt(d2) / r;
        const noise = (Math.imul((bx >> 1) * 73856093 ^ (by >> 1) * 19349663, 0x27d4eb2d) >>> 24) / 255;
        const k = 1 - f * q * (0.55 + 0.45 * noise), kg = k * 0.96, kb = k * 0.92, glow = q > 0.5;
        for (let ty = Math.max(by, y0); ty <= Math.min(by + 1, y1); ty++) {
          let i = this.sheetIndex(Math.max(bx, x0), ty);
          for (let tx = Math.max(bx, x0); tx <= Math.min(bx + 1, x1); tx++, i += 4) {
            if (!A[i + 3]) continue;
            A[i] *= k; A[i + 1] *= kg; A[i + 2] *= kb;
            if (glow) { E[i] *= k; E[i + 1] *= k; E[i + 2] *= k; }
          }
        }
      }
    }
    this.touch(x0, y0, x1, y1);
  }

  // ------------------------------------------------------------------------------------------------ damage
  /**
   * A blast centred on frame texel (cx, cy) with radius r (texels) and energy at the centre. Fills `out`:
   *   out.loose[]   cells torn off: [cell, ratio] pairs (ratio = damage / strength, for their speed)
   *   out.dust[]    cells pulverised (removed, dust only)
   *   out.dent[]    cells dented (metal) - sparks
   *   out.peak      the highest damage dealt to any cell (for chain reactions)
   * Bonds near the blast are worn down; support is re-checked by the caller (support()).
   * @param {number} cx @param {number} cy @param {number} r @param {number} energy
   * @param {{loose: number[], dust: number[], dent: number[], peak: number}} out
   * @param {{through?: number, rnd: () => number, pierce?: boolean}} o  through = damage ratio above which walls
   *        are knocked through (default 2.2); pierce = small hits (bullets): no scorch, cavities first
   */
  blast(cx, cy, r, energy, out, o) {
    this.prepare();
    const k0 = this.sys.trace && performance.now();
    const stamp = ++this.sys._stamp;
    const { cCx, cCy, cMat, cAlive, cDmg, cStamp, cBox } = this;
    const rnd = o.rnd;
    const through = o.through || 2.2;
    const hit = this._hit || (this._hit = []);
    hit.length = 0;
    const r2 = (r + 6) * (r + 6);
    // only the grid tiles the blast reaches
    const { gw, gh, gStart, gCells } = this;
    const gx0 = Math.max(0, Math.floor((cx - r - 6) / GRID)), gx1 = Math.min(gw - 1, Math.floor((cx + r + 6) / GRID));
    const gy0 = Math.max(0, Math.floor((cy - r - 6) / GRID)), gy1 = Math.min(gh - 1, Math.floor((cy + r + 6) / GRID));
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) for (let q = gStart[gy * gw + gx], qe = gStart[gy * gw + gx + 1]; q < qe; q++) {
      const c = gCells[q];
      if (!cAlive[c]) continue;
      const dx = cCx[c] - cx, dy = cCy[c] - cy;
      if (dx * dx + dy * dy > r2) continue;
      // distance from the blast centre to the cell's box (a big cell touched at its edge still takes the hit)
      const b = c * 4;
      const qx = Math.max(cBox[b] - cx, 0, cx - cBox[b + 2] - 1), qy = Math.max(cBox[b + 1] - cy, 0, cy - cBox[b + 3] - 1);
      const d = Math.sqrt(qx * qx + qy * qy);
      if (d >= r) continue;
      const f = 1 - d / r;
      const dmg = energy * f * Math.sqrt(f) * (0.75 + 0.5 * rnd());
      cDmg[c] = dmg; cStamp[c] = stamp;
      hit.push(c);
      if (dmg > out.peak) out.peak = dmg;
    }
    // bonds of the cells that were hit
    for (let h = 0; h < hit.length; h++) {
      const c = hit[h];
      for (let k = this.adjStart[c]; k < this.adjStart[c + 1]; k++) {
        const e = this.adjE[k];
        if (this.eStamp[e] === stamp || this.eHp[e] <= 0) continue;
        this.eStamp[e] = stamp;
        const a = this.eA[e], b = this.eB[e];
        const da = cStamp[a] === stamp ? cDmg[a] : 0, db = cStamp[b] === stamp ? cDmg[b] : 0;
        this.eHp[e] -= (da + db) * 0.5;
        if (this.eHp[e] <= 0) { this._needSupport = true; this._seeds.push(a, b); }
      }
    }
    const T = this.sys.trace, k1 = T && performance.now();
    for (let h = 0; h < hit.length; h++) {
      const c = hit[h];
      let dmg = cDmg[c];
      if (this.cWall[c] && this.cLayer[c] === 0 && !this.cCavity[c]) {
        // the skin: it flakes off if hit hard enough, and what is left of the blast goes on into the bricks
        const skin = MATERIAL_LIST[cMat[c]].strength;
        if (dmg < skin) { if (dmg > skin * 0.35 && !o.pierce) this.dentCell(c, 1, 1 - 0.3 * dmg / skin); continue; }
        (out.flake || (out.flake = [])).push(c);
        dmg -= skin * 1.1;
        if (dmg < BRICK.strength) continue;
        cDmg[c] = dmg;
      }
      const m = this.cWall[c] && !this.cCavity[c] ? BRICK : MATERIAL_LIST[cMat[c]];
      const ratio = dmg / m.strength;
      if (m.fracture === 'bend') {
        if (ratio < 1) { if (ratio > 0.25) { this.dentCell(c, ratio > 0.6 ? 2 : 1, 1 - 0.35 * ratio); out.dent.push(c); } continue; }
        if (ratio > through * 1.5) { this.removeCell(c, false); out.dust.push(c); } else out.loose.push(c, ratio);
        continue;
      }
      if (ratio < 1) {
        if (ratio > 0.35 && !o.pierce && (m.fracture === 'crumble' || m.fracture === 'splinter') && !this.cCavity[c]) this.dentCell(c, 1, 1 - 0.3 * ratio);
        continue;
      }
      if (this.cCavity[c]) {
        // knocking through the hollow of a wall
        if (ratio > 1.2) { this.removeCell(c, false); out.dust.push(c); }
        continue;
      }
      if (ratio > through * (o.pierce ? 3 : 1)) { this.removeCell(c, false); out.dust.push(c); continue; }
      out.loose.push(c, ratio);
    }
    const k2 = T && performance.now();
    if (!o.pierce && energy > 25) this.scorch(cx, cy, r * 1.1, Math.min(0.75, energy / 220));
    if (T) T.push(['cells+bonds', +(k1 - k0).toFixed(2), 'decide', +(k2 - k1).toFixed(2), 'scorch', +(performance.now() - k2).toFixed(2), 'hit', hit.length]);
    return out;
  }

  /**
   * Every live cell connected to cell c through bonds of the same material (a whole pane of glass), at most max.
   * @returns {number[]}
   */
  region(c, max, radius = 1e9) {
    this.prepare();
    const x0 = this.cCx[c], y0 = this.cCy[c], r2 = radius * radius;
    const m = this.cMat[c], seen = this._seen, q = this._queue;
    const s = ++this._seenStamp;
    let head = 0, tail = 0;
    q[tail++] = c; seen[c] = s;
    const out = [];
    while (head < tail && out.length < max) {
      const a = q[head++];
      out.push(a);
      for (let k = this.adjStart[a]; k < this.adjStart[a + 1]; k++) {
        const e = this.adjE[k];
        const b = this.eA[e] === a ? this.eB[e] : this.eA[e];
        if (seen[b] === s || !this.cAlive[b] || this.cMat[b] !== m || this.cCavity[b]) continue;
        seen[b] = s;
        const dx = this.cCx[b] - x0, dy = this.cCy[b] - y0;
        if (dx * dx + dy * dy > r2) continue;
        q[tail++] = b;
      }
    }
    return out;
  }

  /**
   * Re-check support around the damage: from every cell next to what broke since the last check (the seeds), a
   * BFS over live cells and unbroken bonds that stops as soon as it reaches an anchored cell or, in a building, more
   * than HOLD_CELLS cells (held either way: a huge loose part of a wall is held anyway). Only a search that runs
   * out of cells first has found a loose component. Same answer as a BFS from every anchor, at the cost of the damage.
   * Returns the loose components (arrays of cells), smallest first.
   * @param {number[]} [exclude]  cells about to be removed (they hold nothing)
   * @returns {number[][]}
   */
  support(exclude) {
    if (!this.ready || !this._needSupport) return [];
    this._needSupport = false;
    const seeds = this._seeds;
    this._seeds = [];
    if (!seeds.length) return [];
    const seen = this._seen, q = this._queue, alive = this.cAlive, queued = this.cQueued, anchor = this.cAnchor;
    // stamps: blk = holds nothing (excluded, or already in a loose component), hold = known to be held,
    // cur = visited by the current search (every visited cell is settled to blk or hold when the search ends)
    const blk = (this._seenStamp += 3) - 2, hold = blk + 1, cur = blk + 2;
    if (exclude) for (let i = 0; i < exclude.length; i++) seen[exclude[i]] = blk;
    const { adjStart, adjE, eA, eB, eHp } = this;
    const comps = [], holdMax = this.holdOverride || (this.kind === 'building' ? HOLD_CELLS : this.nc);
    for (const c0 of seeds) {
      if (!alive[c0] || queued[c0] || seen[c0] === blk || seen[c0] === hold) continue;
      seen[c0] = cur; q[0] = c0;
      let head = 0, tail = 1, held = !!anchor[c0];
      while (head < tail && !held) {
        const a = q[head++];
        for (let k = adjStart[a]; k < adjStart[a + 1]; k++) {
          const e = adjE[k];
          if (eHp[e] <= 0) continue;
          const b = eA[e] === a ? eB[e] : eA[e];
          const sb = seen[b];
          if (sb === cur || sb === blk || !alive[b] || queued[b]) continue;
          if (sb === hold) { held = true; break; }
          seen[b] = cur; q[tail++] = b;
          if (anchor[b] || tail > holdMax) { held = true; break; }
        }
      }
      // settle what this search saw: held (later searches that touch it stop there) or a loose component
      const mark = held ? hold : blk;
      for (let i = 0; i < tail; i++) seen[q[i]] = mark;
      if (!held) comps.push(Array.from(q.subarray(0, tail)));
    }
    comps.sort((a, b) => a.length - b.length);
    return comps;
  }

  /** Cut along the frame segment (x0, y0) - (x1, y1) (texels) of half width w: cells on it are removed. */
  cutCells(x0, y0, x1, y1, w, out) {
    this.prepare();
    const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
    // only the grid tiles along the segment (a cell's centroid is at most ~GRID / 2 from its tile)
    const { gw, gh, gStart, gCells } = this, reach = w + GRID;
    const L = Math.sqrt(L2), steps = Math.max(1, Math.ceil(L / (GRID / 2)));
    const tiles = new Set();
    for (let s = 0; s <= steps; s++) {
      const sx = x0 + dx * s / steps, sy = y0 + dy * s / steps;
      const ga = Math.max(0, Math.floor((sx - reach) / GRID)), gb = Math.min(gw - 1, Math.floor((sx + reach) / GRID));
      const ha = Math.max(0, Math.floor((sy - reach) / GRID)), hb = Math.min(gh - 1, Math.floor((sy + reach) / GRID));
      for (let gy = ha; gy <= hb; gy++) for (let gx = ga; gx <= gb; gx++) tiles.add(gy * gw + gx);
    }
    for (const g of tiles) for (let q = gStart[g], qe = gStart[g + 1]; q < qe; q++) {
      const c = gCells[q];
      if (!this.cAlive[c]) continue;
      const px = this.cCx[c] - x0, py = this.cCy[c] - y0;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / L2));
      const ex = px - t * dx, ey = py - t * dy;
      const b = c * 4;
      const half = Math.max(this.cBox[b + 2] - this.cBox[b], this.cBox[b + 3] - this.cBox[b + 1]) * 0.5;
      if (ex * ex + ey * ey > (w + half) * (w + half)) continue;
      this.removeCell(c, false);
      out.dust.push(c);
      for (let k = this.adjStart[c]; k < this.adjStart[c + 1]; k++) this.eHp[this.adjE[k]] = 0;
    }
    this._needSupport = true;
    return out;
  }
}
