// AZAHAR - world helper: bake a kit Piece tree into ONE sprite (an impostor for far rows of the street).
//
// A kit building is 20-48 slabs (one draw call each). Seen from the second row of the street (z ~ 340) the
// depth offsets between its slabs (a balcony 12 px in front of a wall 700 px away) move it by a pixel at most,
// so the whole tree can be drawn as a single stack: every slab is copied into one SpriteData, far to near,
// and its integer levels are raised by its own dz (dz / DZ_PER_LEVEL levels, the kit's scale on the facade
// plane), so the baked card is still a pixel volume of flat layers - balconies, signs and AC units keep their
// stand-off as higher levels. One draw call, about one slice per level. Lights and fx are not baked: use
// pieceLights / pieceFx of the original piece.

import { createSpriteData } from '../art/spritedata.js';
import { flattenPiece, DZ_PER_LEVEL } from '../art/city/core.js';

const RELIEF_SCALE = 0.25;       // texels of height per unit of normal.A (the kit's slabs use the same)

/**
 * @param {Object} piece  kit Piece (root + parts)
 * @param {{levels?: boolean, maxLevel?: number}} [o]  levels: false = a flat card (default true);
 *        maxLevel: clamp of the baked levels (default 40)
 * @returns {{sprite: Object, w: number, h: number, ax: number, ay: number}}  ax / ay: the root anchor in the card
 */
export function bakePiece(piece, o = {}) {
  const levels = o.levels !== false, maxLevel = o.maxLevel === undefined ? 40 : o.maxLevel;
  const nodes = flattenPiece(piece);           // far to near
  const rect = (n) => {
    const s = n.sprite, f = s.frames && s.frames[0];
    const fw = f ? f.w : s.w, fh = f ? f.h : s.h;
    return { fx: f ? f.x : 0, fy: f ? f.y : 0, fw, fh, x0: n.x - n.ax, y0: n.y - n.ay };   // x0 / y0: bottom-left, +y up
  };
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const n of nodes) {
    const r = rect(n);
    minX = Math.min(minX, r.x0); maxX = Math.max(maxX, r.x0 + r.fw);
    minY = Math.min(minY, r.y0); maxY = Math.max(maxY, r.y0 + r.fh);
  }
  minX = Math.floor(minX); minY = Math.floor(minY); maxX = Math.ceil(maxX); maxY = Math.ceil(maxY);
  const W = maxX - minX, H = maxY - minY;
  const sd = createSpriteData(W, H);
  const lv = new Float32Array(W * H);
  for (const n of nodes) {
    const s = n.sprite, r = rect(n);
    const hasRelief = !!s.relief;
    const lift = Math.round(-n.dz / DZ_PER_LEVEL);
    const left = Math.round(r.x0 - minX), top = Math.round(maxY - (r.y0 + r.fh));
    for (let y = 0; y < r.fh; y++) {
      const dy = top + y;
      if (dy < 0 || dy >= H) continue;
      for (let x = 0; x < r.fw; x++) {
        const dx = left + x;
        if (dx < 0 || dx >= W) continue;
        const si = ((r.fy + y) * s.w + r.fx + x) * 4;
        if (s.albedo[si + 3] === 0) continue;
        const di = (dy * W + dx) * 4;
        for (let c = 0; c < 4; c++) sd.albedo[di + c] = s.albedo[si + c];
        sd.normal[di] = s.normal[si]; sd.normal[di + 1] = s.normal[si + 1]; sd.normal[di + 2] = s.normal[si + 2];
        sd.emissive[di] = s.emissive[si]; sd.emissive[di + 1] = s.emissive[si + 1]; sd.emissive[di + 2] = s.emissive[si + 2];
        const own = hasRelief ? s.normal[si + 3] * s.relief.scale : 0;
        lv[dy * W + dx] = Math.max(0, Math.min(maxLevel, Math.round(own + lift)));
      }
    }
  }
  if (levels) {
    let max = 0;
    for (let i = 0; i < W * H; i++) {
      const a = sd.albedo[i * 4 + 3] ? Math.min(255, Math.round(lv[i] / RELIEF_SCALE)) : 0;
      sd.normal[i * 4 + 3] = a;
      if (a * RELIEF_SCALE > max) max = a * RELIEF_SCALE;
    }
    sd.relief = { scale: RELIEF_SCALE, max };
  }
  const ax = -minX, ay = -minY;
  sd.frames = [{ x: 0, y: 0, w: W, h: H, ax, ay }];
  return { sprite: sd, w: W, h: H, ax, ay };
}
