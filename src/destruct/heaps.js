// AZAHAR destruction - HEAPS: settled debris is BAKED into static heaps. A piece that has been asleep on the ground
// for a moment is copied, texel by texel with its heights (it stays a stack of lonchas), into a heap: one texture of
// a strip of street at one depth, drawn as one sprite on the debris layer of that depth. The body and its sprite are
// gone, so a street full of rubble costs a few heap sprites instead of hundreds of pieces; the pile height under it
// stays, so later pieces still land on top.
//
//   sys.heaps = createHeaps(sys);   sys.heaps.bake(ms) each update (index.js)
//
// A heap: HEAP_W x HEAP_H texels (1 texel = 1 world px at its layer), covering x .. x + HEAP_W and the depth band
// z .. z + HEAP_DZ, bottom at y = Y0. Pieces lie on the ground at quarter turns (physics.js), so they are copied
// rotated by that quarter turn.

import { createSpriteData } from '../art/spritedata.js';
import { parallax } from '../constants.js';

const HEAP_W = 256, HEAP_H = 64, HEAP_DZ = 12, Y0 = -10, AGE = 1.5;

export function createHeaps(sys) {
  const engine = sys.engine, phys = sys.phys, atlas = sys.atlas;
  const heaps = new Map();     // key -> { sd, tex, sprite, x0, z, layer, p, dirty: {x0, y0, x1, y1} | null }

  function heapFor(X, Z, layer) {
    const hx = Math.floor(X / HEAP_W), hz = Math.floor(Z / HEAP_DZ), key = layer.name + ':' + hx + ':' + hz;
    let h = heaps.get(key);
    if (!h) {
      const sd = createSpriteData(HEAP_W, HEAP_H);
      for (let k = 3; k < sd.normal.length; k += 4) sd.normal[k] = 0;
      sd.frames = [{ x: 0, y: 0, w: HEAP_W, h: HEAP_H, ax: 0, ay: 0 }];
      sd.relief = { scale: 0.25, max: 0 };
      sd.name = 'escombro-monton';
      const tex = engine.createTexture(sd), p = parallax(layer.z), z = (hz + 0.5) * HEAP_DZ;
      const sprite = layer.add(tex, { x: hx * HEAP_W * p, y: Y0 * p, dz: z - layer.z, scale: p, caster: -1 });
      h = { sd, tex, sprite, x0: hx * HEAP_W, layer, p, dirty: null };
      heaps.set(key, h);
    }
    return h;
  }

  /** Copy body i (an atlas piece asleep on the ground) into its heap; false if it does not fit one. */
  function bakeOne(i) {
    const b = phys.body(i);
    if (!b || b.cell < 0) return false;
    const L = sys.phys.layerOf(i);
    if (!L) return false;
    const h = heapFor(b.x, b.z, L);
    const r = atlas.rect(b.cell), A = atlas.sd.albedo, N = atlas.sd.normal, E = atlas.sd.emissive, AW = atlas.sd.w;
    const D = h.sd, tw = b.texelWorld || 1;
    const q = ((Math.round(b.a / (Math.PI / 2)) % 4) + 4) % 4, c = Math.cos(q * Math.PI / 2), s = Math.sin(q * Math.PI / 2);
    const half = r.s / 2;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let v = 0; v < r.s; v++) for (let u = 0; u < r.s; u++) {
      const si = ((r.y + v) * AW + r.x + u) * 4;
      if (!A[si + 3]) continue;
      // texel offset from the piece centre (world px, +y up), turned by the piece's quarter turn
      const ox = (u + 0.5 - half) * tw, oy = (half - v - 0.5) * tw;
      const wx = b.x + ox * c - oy * s, wy = b.y + ox * s + oy * c;
      const hx = Math.floor(wx - h.x0), hy = HEAP_H - 1 - Math.floor(wy - Y0);
      if (hx < 0 || hx >= HEAP_W || hy < 0 || hy >= HEAP_H) continue;
      const di = (hy * HEAP_W + hx) * 4;
      // the higher stack wins where pieces overlap
      if (D.albedo[di + 3] && D.normal[di + 3] >= N[si + 3]) continue;
      D.albedo[di] = A[si]; D.albedo[di + 1] = A[si + 1]; D.albedo[di + 2] = A[si + 2]; D.albedo[di + 3] = 255;
      D.normal[di] = N[si]; D.normal[di + 1] = N[si + 1]; D.normal[di + 2] = N[si + 2]; D.normal[di + 3] = N[si + 3];
      D.emissive[di] = E[si] * 0.5; D.emissive[di + 1] = E[si + 1] * 0.5; D.emissive[di + 2] = E[si + 2] * 0.5;
      if (hx < x0) x0 = hx; if (hx > x1) x1 = hx; if (hy < y0) y0 = hy; if (hy > y1) y1 = hy;
    }
    if (x1 >= 0) {
      const d = h.dirty;
      if (!d) h.dirty = { x0, y0, x1, y1 };
      else { d.x0 = Math.min(d.x0, x0); d.y0 = Math.min(d.y0, y0); d.x1 = Math.max(d.x1, x1); d.y1 = Math.max(d.y1, y1); }
    }
    phys.remove(i, true);
    return true;
  }

  return {
    /** Bake the pieces asleep for a while, within ms milliseconds; returns how many. Uploads once per heap. */
    bake(ms) {
      const t0 = performance.now();
      let n = 0;
      for (const i of phys.sleepers(AGE, 64)) {
        if (bakeOne(i)) n++;
        if (performance.now() - t0 > ms) break;
      }
      for (const h of heaps.values()) {
        const d = h.dirty;
        if (!d) continue;
        h.dirty = null;
        engine.updateTexture(h.tex, h.sd, { x: d.x0, y: d.y0, w: d.x1 - d.x0 + 1, h: d.y1 - d.y0 + 1 });
      }
      return n;
    },
    get count() { return heaps.size; },
  };
}
