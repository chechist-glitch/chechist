// AZAHAR engine - SpriteList: turns the live sprites of the layers into instance data + draw batches, once per frame.
// This is the CPU hot path for scenes with thousands of sprites (debris): one pass per layer, no allocations once the
// buffers are warm. It is also where PIXEL VOLUMES are made: a sprite whose texture carries heights is expanded
// into its stack of flat slices ("lonchas") - one instance per slice level, far to near, each trimmed to the
// bounding box of the texels it contains (see shaders/gbuffer.js for what a slice draws).

import { CAM_D } from '../constants.js';
import { LEVEL_ROUND } from './shaders/gbuffer.js';

/** Floats per sprite instance (7 x vec4, see SPRITE_VS in shaders/gbuffer.js). */
export const INSTANCE_FLOATS = 28;
/** The instances live in a float texture (RGBA32F), INST_ROW instances (x 7 texels) per row; the vertex shader reads
 *  its own with texelFetch from the batch's first instance (a constant attribute) + gl_InstanceID. A batch then costs
 *  one attribute value and one draw, not 7 vertex attribute pointers (on ANGLE / D3D11 each re-points the vertex
 *  buffers of the draw). The texture of a list is bound to texture unit INST_UNIT by upload() / bindInstances(). */
export const INST_ROW = 256, INST_UNIT = 7;

/**
 * LOD of pixel volumes, in target pixels: a stack is drawn as ONE flat instance (every texel a face) when its whole
 * depth cannot shift its nearest slice against its farthest one by this much anywhere in the frame. The test uses
 * the layer, the sprite's own scale / relief and the frame size only - never the camera position - so nothing pops
 * while the camera pans. (By construction one texel of height shifts by the same number of target px on every
 * layer and at every zoom: about frame half-diagonal / CAM_D px. So this collapses low-resolution targets - the
 * half-res foreground buffer, low render scales - small sprite.scale / sprite.relief, and nothing else.)
 */
export const SLICE_MIN_SHIFT = 0.5;

/** Draw-item kinds of a SpriteList. Sprite batches (flat or sliced) are always KIND_FLAT. */
export const KIND_FLAT = 0, KIND_GROUND = 1, KIND_WALL = 2;

const spriteBefore = (a, b) => a.dz > b.dz || (a.dz === b.dz && (a.order < b.order || (a.order === b.order && a._seq < b._seq)));
const spriteCmp = (a, b) => (b.dz - a.dz) || (a.order - b.order) || (a._seq - b._seq);
const NO_VOLUMES = { enabled: false, step: 1, maxSlices: 1, bump: 1, explode: 1 };

/**
 * Bring a layer's sprite array up to date before drawing: drop removed sprites and make sure it is sorted by
 * (dz far to near, order, insertion). Costs one cheap comparison per sprite when nothing changed; a real sort only
 * runs when some sprite's dz / order moved it out of place (insertion sort for small or nearly sorted arrays).
 * @param {import('./scene.js').Layer} layer
 */
export function tidyLayer(layer) {
  if (layer._dead) layer.compact();
  const a = layer.sprites, n = a.length;
  let i = 1;
  while (i < n && !spriteBefore(a[i], a[i - 1])) i++;
  if (i >= n) return;
  if (n > 64) {
    let bad = 0;
    for (let k = i; k < n && bad < 9; k++) if (spriteBefore(a[k], a[k - 1])) bad++;
    if (bad >= 9) { a.sort(spriteCmp); return; }
  }
  for (; i < n; i++) {
    const v = a[i];
    let j = i - 1;
    while (j >= 0 && spriteBefore(v, a[j])) { a[j + 1] = a[j]; j--; }
    a[j + 1] = v;
  }
}

// ------------------------------------------------------------------------- slice tables of a texture frame

/**
 * Scan one frame of a texture with heights: bounding box of the opaque texels of every height code (normal.A).
 * Result: fr._codes = Int16Array, 4 per code (x0, y0, x1, y1 inclusive, frame texels, top-left origin; x1 < x0 =
 * no texel has that code), fr.cmax = tallest code present. Runs once per frame and again after the heights of the
 * frame were edited (engine.updateTexture clears fr._scanned).
 */
function scanFrame(tex, fr) {
  const sd = tex.data, W = sd.w, A = sd.albedo, N = sd.normal;
  const cb = fr._codes || (fr._codes = new Int16Array(1024));
  for (let i = 0; i < 1024; i += 4) { cb[i] = 32767; cb[i + 1] = 32767; cb[i + 2] = -1; cb[i + 3] = -1; }
  let cmax = 0;
  for (let y = 0; y < fr.h; y++) {
    let i = ((fr.y + y) * W + fr.x) * 4 + 3;
    for (let x = 0; x < fr.w; x++, i += 4) {
      if (A[i] === 0) continue;
      const c = N[i], o = c * 4;
      if (x < cb[o]) cb[o] = x;
      if (x > cb[o + 2]) cb[o + 2] = x;
      if (y < cb[o + 1]) cb[o + 1] = y;
      cb[o + 3] = y;
      if (c > cmax) cmax = c;
    }
  }
  fr.cmax = cmax;
  fr._scanned = true;
  fr._levels.length = 0;
}

/**
 * The slice table of a frame for one slice spacing (cached on the frame, at most 4 spacings at a time).
 * @param {Object} tex  SpriteTex with tex.relief
 * @param {Object} fr   one of tex._frames (scanned)
 * @param {number} step slice spacing in texels of height
 * @returns {{step:number, n:number, lv:number, box:Float32Array, up:Uint16Array}} n = number of slices; lv = levels
 *   per unit of the relief map's R channel; box = 4 floats per slice level: x0, y0, x1, y1 of the texels with face
 *   level >= k grown by one texel, in frame texels with the origin at the frame's BOTTOM-left, +y up (the a_box
 *   attribute); up[k] = the lowest level >= k that some texel has as its FACE (slice k is the side of that layer)
 */
function levelsOf(tex, fr, step) {
  const L = fr._levels;
  for (let i = 0; i < L.length; i++) if (L[i].step === step) return L[i];
  const scale = tex.relief.scale, cb = fr._codes;
  const n = Math.floor(fr.cmax * scale / step + LEVEL_ROUND) + 1;
  const box = new Float32Array(n * 4), up = new Uint16Array(n);
  let x0 = 32767, y0 = 32767, x1 = -1, y1 = -1, c = fr.cmax;
  for (let k = n - 1; k >= 0; k--) {
    let face = k === n - 1;
    while (c >= 0 && Math.floor(c * scale / step + LEVEL_ROUND) >= k) {
      const o = c * 4;
      if (cb[o + 2] >= cb[o]) {
        face = true;
        if (cb[o] < x0) x0 = cb[o];
        if (cb[o + 1] < y0) y0 = cb[o + 1];
        if (cb[o + 2] > x1) x1 = cb[o + 2];
        if (cb[o + 3] > y1) y1 = cb[o + 3];
      }
      c--;
    }
    up[k] = face ? k : up[k + 1];
    const o = k * 4;
    if (x1 < x0) { box[o] = 0; box[o + 1] = 0; box[o + 2] = -1; box[o + 3] = -1; continue; }
    box[o] = Math.max(0, x0 - 1);
    box[o + 1] = Math.max(0, fr.h - y1 - 2);
    box[o + 2] = Math.min(fr.w, x1 + 2);
    box[o + 3] = Math.min(fr.h, fr.h - y0 + 1);
  }
  const e = { step, n, lv: 255 * scale / step, box, up };
  if (L.length >= 4) L.shift();
  L.push(e);
  return e;
}

/**
 * A reusable list of sprite instances + draw items (batches of consecutive instances that share a layer and the GL
 * textures - one texture, or one texture page of index.js - and ground / wall planes in between), in draw order.
 */
export class SpriteList {
  /** @param {WebGL2RenderingContext} gl */
  constructor(gl) {
    this.gl = gl;
    this.data = new Float32Array(INSTANCE_FLOATS * 1024);
    /** number of instances (flat sprites + slices) */
    this.count = 0;
    /** number of sprites they come from */
    this.sprites = 0;
    /** sprites drawn as stacks of slices, and the number of slices of all stacks together */
    this.stacks = 0;
    this.slices = 0;
    /** number of draw items; item i = { kind[i]: KIND_*, ref[i]: Layer | plane, tex[i], start[i], n[i],
     *  vol[i]: true when the batch contains slices (needs the VOL shader variant + the relief map) } */
    this.items = 0;
    this.kind = []; this.ref = []; this.tex = []; this.start = []; this.n = []; this.vol = [];
    this.rows = 0;
    this.initGL();
  }

  /** (Re)create the GL objects (also after a context restore). */
  initGL() {
    const gl = this.gl;
    this.vao = gl.createVertexArray();                    // no arrays: everything comes from the texture
    this.itex = gl.createTexture();
    this.rows = 0;
  }

  /** Start a new frame. */
  begin() { this.count = 0; this.items = 0; this.sprites = 0; this.stacks = 0; this.slices = 0; }

  _item(kind, ref, tex, start, n, vol) {
    const i = this.items++;
    this.kind[i] = kind; this.ref[i] = ref; this.tex[i] = tex; this.start[i] = start; this.n[i] = n; this.vol[i] = vol;
  }

  /** Append a ground (KIND_GROUND) or wall (KIND_WALL) as a draw item. */
  addPlane(plane) { this._item(plane._kind, plane, plane.tex, 0, 0, false); }

  /**
   * Append the visible sprites of a layer (already tidy: see tidyLayer) as batches.
   * @param {import('./scene.js').Layer} layer
   * @param {Object} F           renderer.frame (camera, frame size, F.volumes = engine.volumes)
   * @param {number} cullScale   1 = cull against the frame, MASK_SCALE = against the caster mask area
   * @param {number} mode        0 = G-buffer sprites (blend 'opaque'): pixel volumes become stacks of slices;
   *                             1 = shadow casters (caster 0..3): one flat instance per sprite (slice 0);
   *                             2 = forward sprites (blend 'add' / 'alpha'): one flat instance per sprite
   * @param {number} [pxPerRef=F.pxPerRef]  target pixels per reference px of the target the list is drawn to
   */
  addLayer(layer, F, cullScale, mode, pxPerRef = F.pxPerRef) {
    const sprites = layer.sprites;
    const n = sprites.length;
    const wl = CAM_D + layer.z;
    if (!n || wl < 8) return;
    const p = CAM_D / wl;
    const V = F.volumes || NO_VOLUMES;
    const explode = V.explode >= 0 ? V.explode : 1;
    const slicing = mode === 0 && V.enabled !== false && V.maxSlices >= 2;
    const vstep = V.step > 0 ? V.step : 1;
    const maxSlices = V.maxSlices | 0;
    const bump0 = V.bump >= 0 ? V.bump : 0.25;
    const cx = F.camX * p, cy = F.camY * p, shiftY = F.shiftY;
    const hw = F.halfW * cullScale + 2, hh = F.halfH * cullScale + 2;
    // farthest frame corner from the camera axis, in target px (drives the LOD of the stacks)
    const maxOff = Math.sqrt(F.halfW * F.halfW + (F.halfH + Math.abs(shiftY)) * (F.halfH + Math.abs(shiftY))) * pxPerRef;
    // a batch = consecutive sprites whose textures are the same GL textures (one texture, or one texture page of
    // index.js: then the frames carry the page offset tex.ox / tex.oy)
    let curTex = null, curGL = null, curVol = false, start = this.count;
    for (let i = 0; i < n; i++) {
      const s = sprites[i];
      if (!s.visible || s.alpha <= 0) continue;
      if (mode === 0) { if (s.blend !== 'opaque') continue; }
      else if (mode === 1) { if (!(s.caster >= 0 && s.caster <= 3)) continue; }
      else if (s.blend === 'opaque') continue;
      const tex = s.tex;
      if (tex._pack) tex._pack();                             // first time drawn: a small texture moves into a page
      const frames = tex._frames;
      let fi = s.frame | 0;
      if (fi < 0) fi = 0; else if (fi >= frames.length) fi = frames.length - 1;
      const fr = frames[fi];
      const ax = s.ax === undefined ? fr.ax : s.ax;
      const ay = s.ay === undefined ? fr.ay : s.ay;
      const sc = s.scale;
      if (!(sc > 1e-4)) continue;
      const dz = s.dz * explode;
      const ws = wl + dz;
      if (ws < 8) continue;                                   // (almost) behind the camera

      // pixel volume: how many slices, how far apart. ex = the exploded drawing of this sprite: the global
      // engine.volumes.explode times its own (1 + sprite.gap) - the latter leaves dz alone
      let nS = 1, table = null, spacing = 0, level = -1;
      const ex = s.gap > 0 ? explode * (1 + s.gap) : explode;
      if (tex.relief) {
        level = 0;
        if (slicing && s.relief > 0) {
          if (!fr._scanned) scanFrame(tex, fr);
          if (fr.cmax > 0) {
            const hmax = fr.cmax * tex.relief.scale;
            let st = s.step > 0 ? s.step : vstep;
            if (Math.floor(hmax / st + LEVEL_ROUND) + 1 > maxSlices) st = hmax / (maxSlices - 1);
            table = levelsOf(tex, fr, st);
            nS = table.n;
            spacing = st * sc * s.relief * ex / p;            // world px of depth between two slices
            let H = (nS - 1) * spacing;
            if (ws - H < 16) { nS = Math.max(1, Math.floor((ws - 16) / spacing) + 1); H = (nS - 1) * spacing; }
            if (nS < 2 || maxOff * H / (ws - H) < SLICE_MIN_SHIFT) { nS = 1; table = null; spacing = 0; }
          }
        }
      }

      // cull: bounds in layer px relative to the camera axis; nearer slices are magnified about that axis
      const k0 = wl / ws, k1 = nS > 1 ? wl / (ws - (nS - 1) * spacing) : k0;
      const rot = s.rot;
      let L, R, B, T;
      if (rot === 0) {
        L = (s.flipX ? s.x - (fr.w - ax) * sc : s.x - ax * sc) - cx; R = L + fr.w * sc;
        B = s.y - ay * sc - cy; T = B + fr.h * sc;
      } else {
        const rx = Math.max(ax, fr.w - ax), ry = Math.max(ay, fr.h - ay);
        const rad = Math.sqrt(rx * rx + ry * ry) * sc;
        L = s.x - cx - rad; R = s.x - cx + rad; B = s.y - cy - rad; T = s.y - cy + rad;
      }
      if ((L * k0 > hw && L * k1 > hw) || (R * k0 < -hw && R * k1 < -hw)
        || (B * k0 - shiftY > hh && B * k1 - shiftY > hh) || (T * k0 - shiftY < -hh && T * k1 - shiftY < -hh)) continue;

      if (tex.albedo !== curGL) {
        if (curTex && this.count > start) this._item(KIND_FLAT, layer, curTex, start, this.count - start, curVol);
        curTex = tex; curGL = tex.albedo; curVol = false; start = this.count;
      }
      if ((this.count + nS) * INSTANCE_FLOATS > this.data.length) {
        let len = this.data.length * 2;
        while ((this.count + nS) * INSTANCE_FLOATS > len) len *= 2;
        const bigger = new Float32Array(len);
        bigger.set(this.data);
        this.data = bigger;
      }
      const d = this.data;
      const o = this.count * INSTANCE_FLOATS;
      d[o] = s.x; d[o + 1] = s.y; d[o + 2] = ax; d[o + 3] = ay;
      d[o + 4] = fr.x + (tex.ox | 0); d[o + 5] = fr.y + (tex.oy | 0); d[o + 6] = fr.w; d[o + 7] = fr.h;
      if (rot === 0) { d[o + 8] = 1; d[o + 9] = 0; } else { d[o + 8] = Math.cos(rot); d[o + 9] = Math.sin(rot); }
      d[o + 10] = s.flipX ? -sc : sc; d[o + 11] = 0;
      const tint = s.tint;
      d[o + 12] = tint[0]; d[o + 13] = tint[1]; d[o + 14] = tint[2]; d[o + 15] = s.alpha;
      const gain = s.driver ? s.emissive * s.driver.value : s.emissive;
      d[o + 16] = tex.glow === false ? 0 : gain;
      d[o + 17] = s.caster; d[o + 18] = s.holo; d[o + 19] = s.blend === 'add' ? 1 : 0;
      d[o + 20] = dz; d[o + 21] = level; d[o + 22] = 0; d[o + 23] = s.bump === undefined ? bump0 : bump0 * s.bump;
      d[o + 24] = 0; d[o + 25] = 0; d[o + 26] = fr.w; d[o + 27] = fr.h;
      this.sprites++;
      if (nS === 1) { this.count++; continue; }

      // the stack: slice 0 (the full silhouette, farthest) first. ex > 1 pulls the LEVELS apart: a face goes
      // to ex x its height and the slices under it (the side of that flat layer) stay packed behind it, so
      // every layer keeps its own thickness and gaps open up between the layers (an exploded drawing)
      const box = table.box, lv = table.lv, up = table.up;
      const slabs = ex > 1 && nS === table.n;
      const unit = slabs ? spacing / ex : spacing, gap = slabs ? ex - 1 : 0;
      let w = o, made = 0;
      for (let k = 0; k < nS; k++) {
        const b = k * 4;
        if (box[b + 2] < box[b]) continue;
        if (w !== o) d.copyWithin(w, o, o + 20);
        const depth = (k + gap * up[k]) * unit;
        d[w + 11] = k < nS - 1 ? (k + 1 + gap * up[k + 1]) * unit - depth : 0;
        d[w + 20] = dz - depth; d[w + 21] = k; d[w + 22] = lv; d[w + 23] = d[o + 23];
        d[w + 24] = box[b]; d[w + 25] = box[b + 1]; d[w + 26] = box[b + 2]; d[w + 27] = box[b + 3];
        w += INSTANCE_FLOATS;
        made++;
      }
      this.count += made;
      this.stacks++;
      this.slices += made;
      curVol = true;
    }
    if (curTex && this.count > start) this._item(KIND_FLAT, layer, curTex, start, this.count - start, curVol);
  }

  /** Send the instance data to the GPU (once per frame, after the list is complete); leaves it bound to INST_UNIT. */
  upload() {
    const gl = this.gl, rows = Math.ceil(this.count / INST_ROW);
    this.bindInstances();
    const cap = this.data.length / (INST_ROW * INSTANCE_FLOATS);     // (the data grows in whole rows)
    if (this.rows < cap) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, INST_ROW * 7, cap, 0, gl.RGBA, gl.FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.rows = cap;
    }
    if (rows) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, INST_ROW * 7, rows, gl.RGBA, gl.FLOAT, this.data, 0);
  }

  /** Bind the instance texture to INST_UNIT (programs on SPRITE_VS read it as u_inst = INST_UNIT). */
  bindInstances() {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + INST_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.itex);
    gl.bindSampler(INST_UNIT, null);
  }

  /** Draw the sprite batch of item i with the current program (4-vertex strip, instanced; the list's instance
   *  texture bound to INST_UNIT). */
  drawBatch(i) {
    const gl = this.gl;
    gl.bindVertexArray(this.vao);
    gl.vertexAttrib1f(1, this.start[i]);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n[i]);
  }
}
