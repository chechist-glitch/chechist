// AZAHAR - world helper: place kit Pieces through per-layer ATLASES, so that the slabs of many pieces share a few
// textures and draw in a handful of batches.
//
// WHY. The engine batches consecutive sprites of a layer that share a texture (one draw call per batch). The
// slabs of a kit building are all different textures, so a street of tower blocks costs one draw call per slab.
// But the kit's dz conventions are shared by every building (all balconies at one depth, all signs at another,
// all room cards at a third ...), and a layer draws its sprites sorted by dz: if every slab of a layer lives in the
// same texture (an atlas, one frame per slab), all the slabs of one depth batch together, whatever building they
// belong to. Nothing is merged or flattened: every slab stays its own sprite with its own dz, gap and slices.
//
//   const P = createPlacer();
//   const h = P.place(layer, piece, x, y, { ...placePiece options });   // lights / fx now, sprites deferred
//   P.add(layer, spriteData, { x, y, dz, ... });                          // one plain sprite through the atlas
//   P.commit();             // packs every layer's atlas, adds the sprites in the recorded order
//   for (const k of P.commitSteps()) ...   // the same, a step at a time (k: share done; a loading screen draws between)
//   h.sprites               // the live sprites, filled by commit()
//
// Atlases are per layer (sheet 2048 wide, up to 4096 tall, more sheets if needed). Frames larger than
// MAX_FRAME texels go to their own texture. Flat sources (no relief) are copied with height 0.

import { createSpriteData, RELIEF_SCALE } from '../art/spritedata.js';
import { flattenPiece, gapDepth, GAP_SCALE, hashStr } from '../art/city/core.js';
import { parallax } from '../constants.js';

const SHEET_W = 2048, SHEET_H = 4096, PAD = 2, MAX_FRAME = 1400;

/** Source rectangle of a SpriteData (its frame 0, or the whole image). */
function srcRect(sd) {
  const f = sd.frames && sd.frames[0];
  return f ? { x: f.x, y: f.y, w: f.w, h: f.h, ax: f.ax || 0, ay: f.ay || 0 } : { x: 0, y: 0, w: sd.w, h: sd.h, ax: 0, ay: 0 };
}

/**
 * The source rectangle trimmed to its opaque texels (kit cards and service slabs are mostly empty).
 * Returns null when nothing is opaque; tx / tb = texels cut off at the left / at the bottom (anchor shift).
 */
function trimRect(sd) {
  const r = srcRect(sd);
  let x0 = r.w, x1 = -1, y0 = r.h, y1 = -1;
  for (let y = 0; y < r.h; y++) {
    let i = ((r.y + y) * sd.w + r.x) * 4 + 3;
    for (let x = 0; x < r.w; x++, i += 4) {
      if (!sd.albedo[i]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  }
  if (x1 < 0) return null;
  return { x: r.x + x0, y: r.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1, ax: r.ax - x0, ay: r.ay - (r.h - 1 - y1), tx: x0, tb: r.h - 1 - y1 };
}

/** Shelf-pack rectangles (sorted tallest first) into sheets. */
function pack(items) {
  const order = items.slice().sort((a, b) => b.r.h - a.r.h || b.r.w - a.r.w);
  const sheets = [];
  let cur = null;
  for (const it of order) {
    const w = it.r.w + PAD * 2, h = it.r.h + PAD * 2;
    for (;;) {
      if (!cur) { cur = { w: 0, h: 0, shelfY: 0, shelfH: 0, x: 0, items: [] }; sheets.push(cur); }
      if (cur.x + w > SHEET_W) { cur.shelfY += cur.shelfH; cur.shelfH = 0; cur.x = 0; }
      if (cur.shelfY + h > SHEET_H) { cur = null; continue; }
      it.px = cur.x + PAD; it.py = cur.shelfY + PAD; it.sheet = cur;
      cur.x += w; cur.shelfH = Math.max(cur.shelfH, h);
      cur.w = Math.max(cur.w, cur.x); cur.h = Math.max(cur.h, cur.shelfY + cur.shelfH);
      cur.items.push(it);
      break;
    }
  }
  return sheets;
}

/** Build the SpriteData of a packed sheet. */
function buildSheet(sh) {
  const W = Math.max(4, sh.w), H = Math.max(4, sh.h);
  const sd = createSpriteData(W, H);
  let max = 0;
  sd.frames = [];
  for (let i = 0; i < W * H; i++) sd.normal[i * 4 + 3] = 0;
  for (const it of sh.items) {
    const s = it.sd, r = it.r, relief = !!s.relief;
    if (relief && s.relief.max > max) max = s.relief.max;
    for (let y = 0; y < r.h; y++) {
      let si = ((r.y + y) * s.w + r.x) * 4, di = ((it.py + y) * W + it.px) * 4;
      for (let x = 0; x < r.w; x++, si += 4, di += 4) {
        if (!s.albedo[si + 3]) continue;
        sd.albedo[di] = s.albedo[si]; sd.albedo[di + 1] = s.albedo[si + 1]; sd.albedo[di + 2] = s.albedo[si + 2]; sd.albedo[di + 3] = s.albedo[si + 3];
        sd.normal[di] = s.normal[si]; sd.normal[di + 1] = s.normal[si + 1]; sd.normal[di + 2] = s.normal[si + 2];
        sd.normal[di + 3] = relief ? Math.round(s.normal[si + 3] * (s.relief.scale / RELIEF_SCALE)) : 0;
        sd.emissive[di] = s.emissive[si]; sd.emissive[di + 1] = s.emissive[si + 1]; sd.emissive[di + 2] = s.emissive[si + 2];
      }
    }
    it.frame = sd.frames.length;
    sd.frames.push({ x: it.px, y: it.py, w: r.w, h: r.h, ax: 0, ay: 0 });
  }
  sd.relief = { scale: RELIEF_SCALE, max };
  return sd;
}

/**
 * @returns {{place: Function, add: Function, commit: Function}}
 */
export function createPlacer() {
  const reqs = [];                 // { layer, sd, fields, handle, tag }
  let committed = false;

  /** One plain sprite through the atlas of its layer. fields = layer.add options. Returns a handle {sprite}. */
  function add(layer, sd, fields = {}, handle = null) {
    if (committed) throw new Error('placer: already committed');
    const h = handle || { sprites: [] };
    reqs.push({ layer, sd, fields, handle: h });
    return h;
  }

  /**
   * placePiece (src/art/city/core.js) with deferred sprites. Extra option: o.each(node, fields) may return extra
   * sprite fields or false (skip the slab). Returns { sprites (after commit), nodes, lights, fx }.
   */
  function place(layer, piece, x, y, o = {}) {
    const scene = layer.scene;
    const p = parallax(layer.z);
    const k = o.scale === undefined ? 1 : o.scale;
    const sx = o.flipX ? -k : k;
    const dz0 = o.dz || 0;
    const out = { sprites: [], nodes: [], lights: [], fx: [], lightNodes: [] };
    const wantLights = o.lights !== false;
    const gk = o.gap === undefined ? 1 : o.gap;
    const u = k / p;
    const at = (n, d) => n.ref + gapDepth(n.piece, d || 0, u, gk);
    let seq = 0;
    for (const n of flattenPiece(piece, u, gk)) {
      const g = n.piece.gap > 0 ? n.piece.gap * gk * GAP_SCALE.value : 0;
      const fields = {
        gap: g, ...o.sprite, x: x + n.x * sx, y: y + n.y * k, ax: n.ax, ay: n.ay, dz: dz0 + n.dz, flipX: !!o.flipX, scale: k,
        caster: n.piece === piece && o.caster !== undefined ? o.caster : -1, tint: o.tint, emissive: o.emissive,
      };
      let extra = null;
      if (o.each) { extra = o.each(n, fields); if (extra === false) continue; }
      add(layer, n.sprite, extra ? { ...fields, ...extra } : fields, out);
      reqs[reqs.length - 1].kit = { kitPiece: n.piece.name, kitGroup: out, kitBonds: n.piece.bonds || null };   // read by src/destruct (materials, joints)
      out.nodes.push(n);
      for (const f of n.piece.fx || []) out.fx.push({ kind: f.kind, x: (x + (n.x + f.dx) * sx) / p, y: (y + (n.y + f.dy) * k) / p, z: layer.z + dz0 + at(n, f.dz), node: n });
      const own = n.piece.lights || [];
      if (!wantLights || !own.length) continue;
      const same = own[0].flicker && own.every((l) => l.flicker === own[0].flicker);
      let shared = null;
      for (const l of own) {
        seq++;
        if (typeof o.lights === 'function' && !o.lights(l, n)) continue;
        const spec = {
          type: l.type || 'point', x: (x + (n.x + l.dx) * sx) / p, y: (y + (n.y + l.dy) * k) / p, z: layer.z + dz0 + at(n, l.dz),
          color: l.color, intensity: (l.intensity === undefined ? 1 : l.intensity) * (o.lightGain === undefined ? 1 : o.lightGain),
          radius: (l.radius || 80) * (o.radiusGain === undefined ? 1 : o.radiusGain), volumetric: l.volumetric || 0,
          castShadow: o.castShadow === undefined ? l.tag === 'street' || l.tag === 'shop' : o.castShadow,
        };
        if (l.size !== undefined) spec.size = l.size;
        if (spec.type === 'spot') {
          const d = l.dir || [0, -1, 0];
          spec.dirX = o.flipX ? -d[0] : d[0]; spec.dirY = d[1]; spec.dirZ = d[2] || 0;
          if (l.angle !== undefined) spec.angle = l.angle;
        }
        if (spec.type === 'tube' && l.x2 !== undefined) { spec.x2 = (x + (n.x + l.x2) * sx) / p; spec.y2 = (y + (n.y + l.y2) * k) / p; spec.z2 = spec.z; }
        if (l.flicker && o.flicker !== false) {
          if (!same || !shared) {
            const driver = scene.flicker({ type: l.flicker, seed: hashStr(piece.name + ':' + seq + ':' + x) % 9973 + 1 });
            if (same) { shared = driver; reqs[reqs.length - 1].fields.driver = driver; }
            spec.driver = driver;
          } else spec.driver = shared;
        }
        const light = scene.addLight(spec);
        light.tag = l.tag;
        out.lights.push(light);
        out.lightNodes.push(n);
      }
    }
    return out;
  }

  /** Pack the atlases and add every recorded sprite, in the recorded order. */
  function commit() {
    const it = commitSteps();
    while (!it.next().done);
  }

  /** commit one step at a time (a loading screen draws between them): yields the share done so far, 0..1. */
  function* commitSteps() {
    if (committed) return;
    committed = true;
    const byLayer = new Map();
    const trims = new Map();
    for (const r of reqs) {
      if (!byLayer.has(r.layer)) byLayer.set(r.layer, new Map());
      const m = byLayer.get(r.layer);
      if (!trims.has(r.sd)) trims.set(r.sd, trimRect(r.sd));
      const rc = trims.get(r.sd);
      if (!rc) { r.empty = true; continue; }
      if (rc.w > MAX_FRAME || rc.h > MAX_FRAME) { r.own = true; continue; }
      if (!m.has(r.sd)) m.set(r.sd, { sd: r.sd, r: rc });
      r.item = m.get(r.sd);
    }
    const sheets = [];
    for (const [, m] of byLayer) sheets.push(...pack([...m.values()]));
    // the cost goes with the texels: building a sheet ~1, making its textures on the GPU ~2 (measured on a desktop)
    let total = 0, done = 0;
    for (const sh of sheets) total += 3 * sh.w * sh.h;
    for (const sd of new Set(reqs.filter((r) => r.own).map((r) => r.sd))) total += 2 * sd.w * sd.h;
    for (const sh of sheets) {
      yield Math.min(1, done / total);
      const sd = buildSheet(sh);
      for (const it of sh.items) it.sheetSD = sd;
      done += sh.w * sh.h;
    }
    // the first sprite of every sheet (or own texture) makes its textures on the GPU: one step each
    const made = new Set();
    for (const r of reqs) {
      if (r.empty) continue;
      const tex = r.own || !r.item ? r.sd : r.item.sheetSD;
      if (!made.has(tex)) { made.add(tex); yield Math.min(1, done / total); done += 2 * tex.w * tex.h; }
      let s;
      if (r.own || !r.item) s = r.layer.add(r.sd, r.fields);
      else {
        const f = { ...r.fields, frame: r.item.frame };
        const t = r.item.r;
        // anchors are measured on the untrimmed frame: shift them by what the trim cut off
        f.ax = (f.ax === undefined ? t.ax + t.tx : f.ax) - t.tx;
        f.ay = (f.ay === undefined ? t.ay + t.tb : f.ay) - t.tb;
        s = r.layer.add(r.item.sheetSD, f);
        // texel (fx, fy) of the frame is texel (fx + kitTrim.x, fy + kitTrim.y) of the slab (bond.js coordinates)
        s.kitTrim = { x: t.tx, y: t.y - srcRect(r.sd).y };
      }
      r.handle.sprites.push(s);
      if (r.fields.tags) Object.assign(s, r.fields.tags);
      if (r.kit) Object.assign(s, r.kit);
    }
  }

  return { place, add, commit, commitSteps };
}
