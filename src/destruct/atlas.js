// AZAHAR destruction - DEBRIS ATLAS: one 1024 x 1024 SpriteData with heights that holds the pixels of every loose
// piece, so all debris of a depth bucket is ONE draw call (pieces of one sheet batch while consecutive in a layer).
//   rows    0 .. 511: 2048 small cells of 16 x 16 (single cells: a brick, a shard, a splinter)
//   rows 512 .. 1023:  512 big cells of 32 x 32 (small clumps of cells that fell together)
// Every cell is a frame of the sheet (anchor = its centre). A piece copies its texels from the source sprite
// (colour, normals, gloss, a dimmed emission) and gets a small height of its own (its material's `thick`), so it is
// a stack of 1 - 4 flat slices: a real little volume, drawn by the engine like any other sprite.
// Uploads: written cells are collected and sent once per frame (engine.updateTexture), one rectangle per run of
// neighbouring cells; a freed cell is only cleared (in memory) when it is handed out again.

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
  for (let i = SMALL_CELLS - 1; i >= 8; i--) smallFree.push(i);       // cells 0..7 reserved (grenade, smoke and flame voxels)
  for (let i = BIG_CELLS - 1; i >= 2; i--) bigFree.push(SMALL_CELLS + i);   // 2 big cells reserved (smoke)
  // dirty cells, sent at flush as runs of neighbouring cells of one strip (32 small strips + 16 big strips)
  const touched = new Uint8Array(SMALL_CELLS + BIG_CELLS);
  const dirtyList = [];
  // freed cells keep their old pixels until they are handed out again (cleared then, in the same upload)
  const stale = new Uint8Array(SMALL_CELLS + BIG_CELLS);

  const rect = (cell) => {
    const f = frames[cell];
    return { x: f.x, y: f.y, s: f.w };
  };
  function touch(cell) {
    if (touched[cell]) return;
    touched[cell] = 1;
    dirtyList.push(cell);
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
    stale[cell] = 0;
    touch(cell);
  }
  const take = (cell) => { if (stale[cell]) clear(cell); return cell; };
  return {
    tex, sd,
    /** A free (blank) cell that fits w x h texels (+1 texel of margin), or -1. */
    alloc(w, h) {
      if (w <= S - 2 && h <= S - 2 && smallFree.length) return take(smallFree.pop());
      if (w <= B - 2 && h <= B - 2 && bigFree.length) return take(bigFree.pop());
      return -1;
    },
    free(cell) {
      if (cell <= 7 || cell === SMALL_CELLS || cell === SMALL_CELLS + 1) return;
      stale[cell] = 1;
      (cell >= SMALL_CELLS ? bigFree : smallFree).push(cell);
    },
    rect,
    touch,
    freeCount: () => smallFree.length + bigFree.length,
    /** Send the touched cells: one rectangle per run of touched cells of a strip (gaps of one cell are bridged). */
    flush() {
      if (!dirtyList.length) return 0;
      dirtyList.sort((a, b) => a - b);
      let n = 0;
      for (let i = 0; i < dirtyList.length;) {
        const c0 = dirtyList[i], big = c0 >= SMALL_CELLS, cols = big ? BIG_COLS : SMALL_COLS, base = big ? SMALL_CELLS : 0;
        const row = Math.floor((c0 - base) / cols);
        let c1 = c0;
        i++;
        while (i < dirtyList.length && dirtyList[i] - c1 <= 2 && Math.floor((dirtyList[i] - base) / cols) === row && (dirtyList[i] >= SMALL_CELLS) === big) c1 = dirtyList[i++];
        const s = big ? B : S, y = big ? 512 + row * B : row * S;
        engine.updateTexture(tex, sd, { x: ((c0 - base) % cols) * s, y, w: (c1 - c0 + 1) * s, h: s });
        n++;
      }
      for (const c of dirtyList) touched[c] = 0;
      dirtyList.length = 0;
      return n;
    },
  };
}
