// AZAHAR destruction - DEBRIS ATLAS: one 1024 x 1024 SpriteData with heights that holds the pixels of every loose
// piece, so all debris of a depth bucket is ONE draw call (pieces of one sheet batch while consecutive in a layer).
//   rows    0 .. 511: 2048 small cells of 16 x 16 (single cells: a brick, a shard, a splinter)
//   rows 512 .. 1023:  512 big cells of 32 x 32 (small clumps of cells that fell together)
// Every cell is a frame of the sheet (anchor = its centre). A piece copies its texels from the source sprite
// (colour, normals, gloss, a dimmed emission) and gets a small height of its own (its material's `thick`), so it is
// a stack of 1 - 4 flat slices: a real little volume, drawn by the engine like any other sprite.
// Uploads: written cells are collected per strip of cells and sent once per frame (engine.updateTexture), as one
// rectangle per touched strip.

import { createSpriteData } from '../art/spritedata.js';

const W = 1024, H = 1024, S = 16, B = 32;
const SMALL_COLS = W / S, SMALL_ROWS = 512 / S, BIG_COLS = W / B, BIG_ROWS = 512 / B;
export const SMALL_CELLS = SMALL_COLS * SMALL_ROWS, BIG_CELLS = BIG_COLS * BIG_ROWS;

/**
 * @param {Object} engine
 * @returns {{tex: Object, sd: Object, alloc: (w: number, h: number) => number, free: (cell: number) => void,
 *   rect: (cell: number) => {x: number, y: number, s: number}, touch: (cell: number) => void, flush: () => void,
 *   freeCount: () => number}}
 */
export function createAtlas(engine) {
  const sd = createSpriteData(W, H);
  for (let i = 3; i < sd.normal.length; i += 4) sd.normal[i] = 0;
  const frames = [];
  for (let r = 0; r < SMALL_ROWS; r++) for (let c = 0; c < SMALL_COLS; c++) frames.push({ x: c * S, y: r * S, w: S, h: S, ax: S / 2, ay: S / 2 });
  for (let r = 0; r < BIG_ROWS; r++) for (let c = 0; c < BIG_COLS; c++) frames.push({ x: c * B, y: 512 + r * B, w: B, h: B, ax: B / 2, ay: B / 2 });
  sd.frames = frames;
  sd.relief = { scale: 0.25, max: 0 };
  sd.name = 'escombros';
  const tex = engine.createTexture(sd);
  // free stacks, low indices on top (consecutive pieces -> consecutive cells -> small upload rectangles)
  const smallFree = [], bigFree = [];
  for (let i = SMALL_CELLS - 1; i >= 4; i--) smallFree.push(i);       // cells 0..3 reserved (grenade, smoke voxels)
  for (let i = BIG_CELLS - 1; i >= 2; i--) bigFree.push(SMALL_CELLS + i);   // 2 big cells reserved (smoke)
  // dirty column ranges per strip (32 small strips + 16 big strips)
  const strips = new Int16Array((SMALL_ROWS + BIG_ROWS) * 2).fill(-1);
  const dirtyList = [];

  const rect = (cell) => {
    const f = frames[cell];
    return { x: f.x, y: f.y, s: f.w };
  };
  function touch(cell) {
    const big = cell >= SMALL_CELLS;
    const strip = big ? SMALL_ROWS + Math.floor((cell - SMALL_CELLS) / BIG_COLS) : Math.floor(cell / SMALL_COLS);
    const col = big ? (cell - SMALL_CELLS) % BIG_COLS : cell % SMALL_COLS;
    const x0 = col * (big ? B : S), x1 = x0 + (big ? B : S);
    const o = strip * 2;
    if (strips[o] < 0) { strips[o] = x0; strips[o + 1] = x1; dirtyList.push(strip); return; }
    if (x0 < strips[o]) strips[o] = x0;
    if (x1 > strips[o + 1]) strips[o + 1] = x1;
  }
  function clear(cell) {
    const f = frames[cell], A = sd.albedo, N = sd.normal, E = sd.emissive;
    for (let y = f.y; y < f.y + f.h; y++) {
      let i = (y * W + f.x) * 4;
      for (let x = 0; x < f.w; x++, i += 4) {
        A[i] = 0; A[i + 1] = 0; A[i + 2] = 0; A[i + 3] = 0;
        N[i] = 128; N[i + 1] = 128; N[i + 2] = 0; N[i + 3] = 0;
        E[i] = 0; E[i + 1] = 0; E[i + 2] = 0;
      }
    }
    touch(cell);
  }
  return {
    tex, sd,
    /** A free cell that fits w x h texels (+1 texel of margin), or -1. */
    alloc(w, h) {
      if (w <= S - 2 && h <= S - 2 && smallFree.length) return smallFree.pop();
      if (w <= B - 2 && h <= B - 2 && bigFree.length) return bigFree.pop();
      return -1;
    },
    free(cell) {
      if (cell <= 3 || cell === SMALL_CELLS || cell === SMALL_CELLS + 1) return;
      clear(cell);
      (cell >= SMALL_CELLS ? bigFree : smallFree).push(cell);
    },
    rect,
    touch,
    freeCount: () => smallFree.length + bigFree.length,
    flush() {
      let n = 0;
      for (const strip of dirtyList) {
        const o = strip * 2;
        const big = strip >= SMALL_ROWS;
        const y = big ? 512 + (strip - SMALL_ROWS) * B : strip * S, h = big ? B : S;
        engine.updateTexture(tex, sd, { x: strips[o], y, w: strips[o + 1] - strips[o], h });
        strips[o] = -1; strips[o + 1] = -1;
        n++;
      }
      dirtyList.length = 0;
      return n;
    },
  };
}
