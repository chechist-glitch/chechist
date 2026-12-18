// AZAHAR art - player: a tiny raster for one CEL (one flat layer of one pose): colour, gloss, emission and an
// integer height LEVEL per texel. Coordinates are px with the origin at the character's feet (centre of the
// collision box bottom), +x = forward (the character faces right), +y = up. Shapes are filled by coverage of the
// texel centre - hard pixel edges, no anti-aliasing - and later outlined (selective outline: a darker shade of
// the texel's own colour on the silhouette).
// A cel can be SPUN (spin(a, px, py)): every shape drawn afterwards is turned by a about (px, py) as it is
// rasterised - each texel asks where its centre came from - so a turned pose (a flip, a roll) keeps hard texel edges
// and whole height levels instead of a resampled sprite.

/** Material: { c: [r, g, b] 0..255, g: gloss 0..255, e: [r, g, b] emission or null, lv: height level } */
export const mat = (hex, o = {}) => {
  const n = parseInt(hex.slice(1), 16);
  return { c: [n >> 16 & 255, n >> 8 & 255, n & 255], g: o.g || 0, e: o.e ? mat(o.e).c : null, lv: o.lv === undefined ? 2 : o.lv, ol: o.ol };
};
export const shade = (m, k, o = {}) => ({ ...m, c: m.c.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))), ...o });

export class Cel {
  /** @param {number} w @param {number} h @param {number} ox @param {number} oy  texel of the origin (feet)
   *  @param {number} [k=1]  texels per unit of the shapes: the shapes are rasterised straight at that size */
  constructor(w, h, ox, oy, k = 1) {
    this.w = w; this.h = h; this.ox = ox; this.oy = oy; this.k = k;
    this.c = new Uint8ClampedArray(w * h * 4);     // rgba
    this.e = new Uint8ClampedArray(w * h * 3);
    this.g = new Uint8Array(w * h);
    this.lv = new Uint8Array(w * h);
    this.noOl = new Uint8Array(w * h);             // texels that keep their colour on the silhouette
    this.rot = null;
    /** box of the painted texels: x0, y0, x1, y1 (inclusive; x1 < x0 = nothing painted) */
    this.bb = [w, h, -1, -1];
  }
  /** clear what was painted (only the painted box: cheap to redraw a cel every frame) */
  clear() {
    const [x0, y0, x1, y1] = this.bb;
    if (x1 >= x0) for (let y = y0; y <= y1; y++) {
      const a = y * this.w + x0, b = y * this.w + x1 + 1;
      this.c.fill(0, a * 4, b * 4); this.e.fill(0, a * 3, b * 3); this.g.fill(0, a, b); this.lv.fill(0, a, b); this.noOl.fill(0, a, b);
    }
    this.bb = [this.w, this.h, -1, -1];
    this.rot = null;
    return this;
  }
  /** turn everything drawn from now on by a radians (counterclockwise, y up) about (px, py); 0 = none */
  spin(a, px = 0, py = 0) { this.rot = a ? { c: Math.cos(a), s: Math.sin(a), px, py } : null; return this; }
  /** shape space -> cel space (spin, then scale) */
  _fwd(x, y) {
    const r = this.rot, k = this.k;
    if (!r) return [x * k, y * k];
    const dx = x - r.px, dy = y - r.py;
    return [(r.px + dx * r.c - dy * r.s) * k, (r.py + dx * r.s + dy * r.c) * k];
  }
  /** cel space -> shape space */
  _inv(x, y) {
    const r = this.rot, k = this.k;
    x /= k; y /= k;
    if (!r) return [x, y];
    const dx = x - r.px, dy = y - r.py;
    return [r.px + dx * r.c + dy * r.s, r.py - dx * r.s + dy * r.c];
  }
  get _xf() { return this.rot || this.k !== 1; }
  /** texel index of a point (x, y up), or -1 */
  idx(x, y) {
    if (this._xf) [x, y] = this._fwd(x, y);
    const tx = Math.floor(this.ox + x), ty = Math.floor(this.oy - y);
    return tx < 0 || ty < 0 || tx >= this.w || ty >= this.h ? -1 : ty * this.w + tx;
  }
  /** paint texel i with material m */
  put(i, m) {
    if (i < 0) return;
    const x = i % this.w, y = (i - x) / this.w, bb = this.bb;
    if (x < bb[0]) bb[0] = x; if (x > bb[2]) bb[2] = x; if (y < bb[1]) bb[1] = y; if (y > bb[3]) bb[3] = y;
    const o = i * 4;
    this.c[o] = m.c[0]; this.c[o + 1] = m.c[1]; this.c[o + 2] = m.c[2]; this.c[o + 3] = 255;
    const e = m.e || [0, 0, 0];
    this.e[i * 3] = e[0]; this.e[i * 3 + 1] = e[1]; this.e[i * 3 + 2] = e[2];
    this.g[i] = m.g; this.lv[i] = m.lv; this.noOl[i] = m.ol === false ? 1 : 0;
  }
  /** a texel by point */
  dot(x, y, m) { this.put(this.idx(x, y), m); }
  /** run fn(i, cx, cy) for every texel whose centre (in origin space) lies in the box */
  _box(x0, y0, x1, y1, fn) {
    if (this._xf) {
      const c = [this._fwd(x0, y0), this._fwd(x1, y0), this._fwd(x0, y1), this._fwd(x1, y1)];
      const X0 = Math.min(...c.map((p) => p[0])), X1 = Math.max(...c.map((p) => p[0]));
      const Y0 = Math.min(...c.map((p) => p[1])), Y1 = Math.max(...c.map((p) => p[1]));
      const tx0 = Math.max(0, Math.floor(this.ox + X0)), tx1 = Math.min(this.w - 1, Math.ceil(this.ox + X1));
      const ty0 = Math.max(0, Math.floor(this.oy - Y1)), ty1 = Math.min(this.h - 1, Math.ceil(this.oy - Y0));
      const k = this.k, r = this.rot;
      for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        let x = (tx + 0.5 - this.ox) / k, y = (this.oy - ty - 0.5) / k;           // (the inverse of _fwd, inline)
        if (r) { const dx = x - r.px, dy = y - r.py; x = r.px + dx * r.c + dy * r.s; y = r.py - dx * r.s + dy * r.c; }
        fn(ty * this.w + tx, x, y);
      }
      return;
    }
    const tx0 = Math.max(0, Math.floor(this.ox + x0)), tx1 = Math.min(this.w - 1, Math.ceil(this.ox + x1));
    const ty0 = Math.max(0, Math.floor(this.oy - y1)), ty1 = Math.min(this.h - 1, Math.ceil(this.oy - y0));
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) fn(ty * this.w + tx, tx + 0.5 - this.ox, this.oy - ty - 0.5);
  }
  disc(cx, cy, r, m) {
    this._box(cx - r, cy - r, cx + r, cy + r, (i, x, y) => { if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) this.put(i, m); });
  }
  /** a LAMINATED limb (the kit's way: a stack of shrinking flat shapes, one level each, lighter towards the front):
   *  n capsules a -> b, level m.lv .. m.lv + n - 1, each narrower and a tone lighter than the one behind it */
  stackCapsule(ax, ay, bx, by, ra, rb, m, n = 2, light = 0.13) {
    for (let k = 0; k < n; k++) {
      const f = 1 - k / n * 0.62;
      this.capsule(ax, ay, bx, by, ra * f, rb * f, shade(m, 1 + light * k, { lv: m.lv + k }));
    }
  }
  /** a laminated disc: n shrinking discs, a level and a tone up each */
  stackDisc(cx, cy, r, m, n = 2, light = 0.13, ox = 0, oy = 0) {
    for (let k = 0; k < n; k++) {
      const f = 1 - k / n * 0.6;
      this.disc(cx + ox * k, cy + oy * k, r * f, shade(m, 1 + light * k, { lv: m.lv + k }));
    }
  }
  /** a laminated polygon: n copies shrunk towards their middle by inset px each, a level and a tone up each */
  stackPoly(pts, m, n = 2, inset = 1.6, light = 0.12) {
    let cx = 0, cy = 0;
    for (const [x, y] of pts) { cx += x; cy += y; }
    cx /= pts.length; cy /= pts.length;
    for (let k = 0; k < n; k++) {
      const q = k === 0 ? pts : pts.map(([x, y]) => { const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1; const t = Math.max(0, d - inset * k) / d; return [cx + dx * t, cy + dy * t]; });
      this.poly(q, shade(m, 1 + light * k, { lv: m.lv + k }));
    }
  }
  /** a limb: segment a -> b with radius ra at a and rb at b (rounded ends) */
  capsule(ax, ay, bx, by, ra, rb, m, test) {
    const r = Math.max(ra, rb), dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-9;
    this._box(Math.min(ax, bx) - r, Math.min(ay, by) - r, Math.max(ax, bx) + r, Math.max(ay, by) + r, (i, x, y) => {
      let t = ((x - ax) * dx + (y - ay) * dy) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + dx * t - x, py = ay + dy * t - y, rr = ra + (rb - ra) * t;
      if (px * px + py * py <= rr * rr && (!test || test(x, y, t))) this.put(i, m);
    });
  }
  /** filled polygon [[x, y], ...] (even-odd) */
  poly(pts, m, test) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    this._box(x0, y0, x1, y1, (i, x, y) => {
      let inside = false;
      for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
        const [xa, ya] = pts[a], [xb, yb] = pts[b];
        if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) inside = !inside;
      }
      if (inside && (!test || test(x, y))) this.put(i, m);
    });
  }
  /** a 1-texel line (Bresenham on the texel grid) */
  line(ax, ay, bx, by, m) {
    if (this._xf) { [ax, ay] = this._fwd(ax, ay); [bx, by] = this._fwd(bx, by); }
    let x = Math.floor(this.ox + ax), y = Math.floor(this.oy - ay);
    const x1 = Math.floor(this.ox + bx), y1 = Math.floor(this.oy - by);
    const dx = Math.abs(x1 - x), dy = -Math.abs(y1 - y), sx = x < x1 ? 1 : -1, sy = y < y1 ? 1 : -1;
    let err = dx + dy;
    for (let n = 0; n < 400; n++) {
      if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.put(y * this.w + x, m);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x += sx; }
      if (e2 <= dx) { err += dx; y += sy; }
    }
  }
  /** recolour already painted texels inside a test (details on top of a shape: seams, highlights) */
  recolor(test, m, keepLevel = true) {
    const [bx0, by0, bx1, by1] = this.bb;
    for (let ty = by0; ty <= by1; ty++) for (let tx = bx0; tx <= bx1; tx++) {
      const i = ty * this.w + tx;
      if (!this.c[i * 4 + 3]) continue;
      let x = (tx + 0.5 - this.ox) / this.k, y = (this.oy - ty - 0.5) / this.k;
      const r = this.rot;
      if (r) { const dx = x - r.px, dy = y - r.py; x = r.px + dx * r.c + dy * r.s; y = r.py - dx * r.s + dy * r.c; }
      if (!test(x, y)) continue;
      const lv = this.lv[i];
      this.put(i, m);
      if (keepLevel && m.lv === undefined) this.lv[i] = lv;
    }
  }
  /** Hand-drawn edges by LEVEL (the kit's edges()): a texel whose neighbour above / left is lower (or empty) is a
   *  lit edge of its level, one whose neighbour below / right is lower a shaded one - colour only, levels untouched. */
  edges(top = 1.2, left = 1.1, bottom = 0.8, right = 0.9) {
    const { w, c, lv } = this, [bx0, by0, bx1, by1] = this.bb, mul = [];
    const lower = (i, j) => !c[j * 4 + 3] || lv[j] < lv[i];
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
      const i = y * w + x;
      if (!c[i * 4 + 3] || this.noOl[i]) continue;
      let k = 1;
      if (y === 0 || lower(i, i - w)) k *= top; else if (lower(i, i + w)) k *= bottom;
      if (x === 0 || lower(i, i - 1)) k *= left; else if (lower(i, i + 1)) k *= right;
      if (k !== 1) mul.push(i, k);
    }
    for (let q = 0; q < mul.length; q += 2) {
      const i = mul[q], k = mul[q + 1];
      c[i * 4] = Math.min(255, c[i * 4] * k); c[i * 4 + 1] = Math.min(255, c[i * 4 + 1] * k); c[i * 4 + 2] = Math.min(255, c[i * 4 + 2] * k);
    }
  }
  /** Selective outline: silhouette texels (4-neighbour of empty) get a darker shade of their colour (drop: and one
   *  level less - the old embossed look; the laminated character keeps its levels). */
  outline(k = 0.5, drop = false) {
    const { w, h, c } = this, edge = [], [bx0, by0, bx1, by1] = this.bb;
    for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
      const i = y * w + x;
      if (!c[i * 4 + 3] || this.noOl[i]) continue;
      const empty = (xx, yy) => xx < 0 || yy < 0 || xx >= w || yy >= h || !c[(yy * w + xx) * 4 + 3];
      if (empty(x - 1, y) || empty(x + 1, y) || empty(x, y - 1) || empty(x, y + 1)) edge.push(i);
    }
    for (const i of edge) {
      c[i * 4] *= k; c[i * 4 + 1] *= k; c[i * 4 + 2] *= k;
      if (drop) this.lv[i] = Math.max(1, this.lv[i] - 1);
    }
  }
  /** bounding box of the painted texels, or null */
  bbox() {
    const bb = this.bb;
    if (bb[2] >= bb[0]) return { x: bb[0], y: bb[1], w: bb[2] - bb[0] + 1, h: bb[3] - bb[1] + 1 };
    let x0 = this.w, y0 = this.h, x1 = -1, y1 = -1;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      if (!this.c[(y * this.w + x) * 4 + 3]) continue;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
}
