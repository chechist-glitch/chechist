// AZAHAR - city kit, the ground: seamless tiles (wet asphalt with worn paint, paving slabs, setts, concrete,
// tactile paving, chequer plate), the two ready-made strips of the street (road and sidewalk, with their
// kerb, gutter, lane paint, covers and gratings in place), the vertical kerb face, and manhole covers /
// gratings as separate pieces.
//
// HOW THE ENGINE USES THEM (scene.addGround): the texture repeats, locked to the world: texel column
// = world X * tex.w / tileW, texel row = -world Z * tex.h / tileD (row 0 lies on the FAR side, rows grow towards
// the camera). So with tileD = tex.h, row r shows at world z = -r (mod tileD). The strips rely on that phase:
//   makeRoad      128 rows, tileD 128, for z -128 .. -16: row 16 = the kerb line, rows 0 .. 15 are never seen
//   makeSidewalk   64 rows, tileD 64,  for z  -16 .. 38.4: rows 26 .. 63 = z 38 .. 1, rows 0 .. 15 = z 0 .. -16
// A separate cover shows exactly once when its rectangle starts at a multiple of its size (x0 = i * tileW,
// z1 = j * tileD); all covers are opaque rectangles that bring their own surround.
// Seen by the game camera the ground is squashed to about 40 - 60 % in depth, so joints that run along X are
// two texels thick and circles become ellipses on their own.
//
// HEIGHTS: integer levels as everywhere in the kit, but only 0 .. 4 (GLV): pit / slot 0, joint or dip 1, the
// surface 2, raised things 3. A ground plane is never sliced; the levels only give the normals, and the gloss
// channel does the real work: polished wheel tracks, tar, sunk slabs and dips are the wettest.
// Every ground Piece has `ground: true`, anchor = far-left corner, `info.tileW / tileD` and, for the strips,
// the world rectangle they were made for (info.z0, z1, y). Lights and fx of a ground Piece: dx = texel
// column, dy = height above the plane, dz = world z for the strips (info.anchorZ = 0) and the distance from
// the far edge of the piece for the covers (info.anchorZ = null: add the z of that edge).

import { PAL } from '../palette.js';
import { FONT_TINY, toGlyphs } from '../font.js';
import { mix } from '../pix.js';
import { M, Rng, Slab, dim, LIGHT, GLOWS, textSize } from './core.js';

const A = PAL.asphalt;
const IR = PAL.iron;

/** Levels used on the ground. */
export const GLV = Object.freeze({ pit: 0, joint: 1, dip: 1, face: 2, raised: 3 });

/** Wet night asphalt, dark -> light. */
const AS = [dim(A[0], 0.62), dim(A[0], 0.8), A[0], mix(A[0], A[1], 0.55), A[1], mix(A[1], A[2], 0.6)];
const wet = (c) => dim(c, 0.8);
const PAVE = { conc: M.concDark.map(wet), warm: M.concWarm.map(wet), stone: M.stone.map(wet) };
const KERB = M.stone.map((c) => dim(c, 0.86));
const YW = M.paintYellow.map((c) => dim(c, 0.78));
const WH = M.paintWhite.map((c) => dim(c, 0.82));
const PIT = dim(IR[0], 0.4);

const hsh = (x, y, s) => {
  let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

/** Smooth noise on a wrapping nx x ny lattice: f(u, v) with u, v = fractions of the period. */
function lattice(seed, nx, ny) {
  nx = Math.max(1, Math.round(nx));
  ny = Math.max(1, Math.round(ny));
  const r = new Rng(seed);
  const v = new Float32Array(nx * ny);
  for (let i = 0; i < v.length; i++) v[i] = r.next();
  const at = (i, j) => v[(((j % ny) + ny) % ny) * nx + (((i % nx) + nx) % nx)];
  return (u, w) => {
    const x = u * nx;
    const y = w * ny;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    let fx = x - x0;
    let fy = y - y0;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx;
    return a + (b - a) * fy;
  };
}

/** Paint the same thing in the tile and in its two neighbours, so that strokes crossing the edge wrap. */
const wrapX = (w, fn) => { fn(-w); fn(0); fn(w); };
const sizeOf = (v, def, step, max) => Math.max(step, Math.min(max, Math.round((v || def) / step) * step));

function doneGround(b, info) {
  const p = b.done({ wrap: true, maxLevel: 4 });
  p.ground = true;
  p.info = { tileW: b.w, tileD: b.h, anchorZ: 0, ...info };
  return p;
}

// ---------------------------------------------------------------------------------------------------------
// Asphalt
// ---------------------------------------------------------------------------------------------------------

/**
 * Wet asphalt: two close tones in large shapes (old surface / newer passes), aggregate that shows in drifts
 * and is absent in the polished wheel tracks (rows `tracks`, glossier and darker).
 */
function paintAsphalt(s, X, Y, W, H, seed, o = {}) {
  const big = lattice(seed * 7 + 1, W / 44, H / 30);
  const drift = lattice(seed * 7 + 2, W / 18, H / 14);
  const tracks = o.tracks || [];
  s.fill(X, Y, W, H, (x, y) => {
    const u = (x - X) / W;
    const v = (y - Y) / H;
    const old = big(u, v) > 0.57;
    const r = hsh(x - X, y - Y, seed);
    let t = old ? 3 : 2;
    let g = old ? 0.5 : 0.6;
    let track = false;
    for (const ty of tracks) if (Math.abs(y - Y - ty) <= 5 + (hsh((x - X) >> 3, ty, seed) < 0.5 ? 1 : 0)) track = true;
    if (track) { t -= 1; g = 0.8; if (r < 0.01) t += 1; } else if (drift(u, v) > 0.52) { if (r < 0.075) t += 1; else if (r > 0.955) t -= 1; } else if (r < 0.012) t += 1;
    return { c: AS[t], h: GLV.face, g };
  });
}

/** Ragged-edged blob (the same shape wherever it is painted). */
function blob(s, cx, cy, rx, ry, m, seed) {
  const n = lattice(seed, 7, 1);
  s.fill(cx - rx - 2, cy - ry - 2, 2 * rx + 5, 2 * ry + 5, (x, y) => {
    const dx = (x - cx) / rx;
    const dy = (y - cy) / ry;
    const k = 0.7 + 0.42 * n(Math.atan2(dy, dx) / (2 * Math.PI) + 0.5, 0);
    return dx * dx + dy * dy <= k * k ? m : null;
  });
}

/** Road paint worn by tyres: holes down to the asphalt, more at the edges; `inside` limits the shape. */
function roadPaint(s, x, y, w, h, R, seed, wear = 0.3, inside = null) {
  const n = lattice(seed + 77, Math.max(2, w / 7), Math.max(2, h / 3));
  s.fill(x, y, w, h, (px, py) => {
    if (inside && !inside(px, py)) return null;
    const e = Math.min(px - x, x + w - 1 - px, py - y, y + h - 1 - py);
    const k = n((px - x) / w, (py - y) / h) * 0.65 + hsh(px - x, py - y, seed) * 0.35;
    if (k < wear * (e < 1 ? 1.5 : 1)) return null;
    return { c: k < wear + 0.16 ? R[1] : R[2], g: 0.72 };
  });
}

/** Repairs, tar-sealed cracks, shallow dips that hold water: rows y0 .. y1 of a tile w wide. */
function roadWear(s, w, y0, y1, rnd, k = 1) {
  for (let i = 0, n = Math.round((w / 230) * k); i < n; i++) {
    const r = rnd.fork('patch' + i);
    const pw = r.int(26, 80);
    const ph = Math.min(y1 - y0 - 4, r.int(12, 26));
    const px = r.int(0, w - 1);
    const py = r.int(y0, y1 - ph);
    const sd = r.int(1, 9999);
    wrapX(w, (dx) => {
      s.rect(px + dx - 1, py - 1, pw + 2, ph + 2, { c: AS[0], g: 0.88 });
      s.fill(px + dx, py, pw, ph, (x, y) => ({ c: hsh(x - px - dx, y - py, sd) < 0.05 ? AS[2] : AS[1], h: GLV.raised, g: 0.52 }));
    });
  }
  for (let i = 0, n = Math.round((w / 100) * k); i < n; i++) {
    const r = rnd.fork('tar' + i);
    const x0 = r.int(0, w - 1);
    const ya = r.int(y0 + 6, y1 - 6);
    const len = r.int(18, 72);
    const yb = Math.max(y0 + 2, Math.min(y1 - 2, ya + r.int(-14, 14)));
    const bend = r.int(-9, 9);
    const th = r.chance(0.3) ? 2 : 1;
    wrapX(w, (dx) => s.bezier(x0 + dx, ya, x0 + dx + (len >> 1) + bend, ((ya + yb) >> 1) - bend, x0 + dx + len, yb, { c: AS[0], g: 0.9 }, th));
  }
  for (let i = 0, n = Math.round((w / 190) * k); i < n; i++) {
    const r = rnd.fork('dip' + i);
    const cx = r.int(0, w - 1);
    const ry = r.int(4, 7);
    const cy = r.int(y0 + ry + 3, y1 - ry - 3);
    const rx = r.int(12, 26);
    const sd = r.int(1, 9999);
    wrapX(w, (dx) => blob(s, cx + dx, cy, rx, ry, { c: AS[1], h: GLV.dip, g: 0.97 }, sd));
  }
}

// ---------------------------------------------------------------------------------------------------------
// Paving
// ---------------------------------------------------------------------------------------------------------

/**
 * Courses of slabs: cw x ch texels each, 1 px joints across and `jy` px joints along X, optional running
 * bond. Every slab has its own tone and gloss; some are sunk (they hold water), cracked, chipped, stained.
 */
function slabs(s, X, Y, W, H, seed, o = {}) {
  const cw = o.cw || 32;
  const ch = o.ch || 32;
  const jy = o.jy || 2;
  const R = o.R;
  const wear = o.wear === undefined ? 0.1 : o.wear;
  const cols = Math.max(1, Math.round(W / cw));
  const rows = Math.max(1, Math.round(H / ch));
  const base = new Rng(seed);
  s.rect(X, Y, W, H, { c: R[0], h: GLV.joint, g: 0.3 });
  s.clipped(X, Y, W, H, () => {
    for (let j = 0; j < rows; j++) {
      const off = o.bond && (j & 1) ? cw >> 1 : 0;
      for (let i = -1; i <= cols; i++) {
        const r = base.fork((((i % cols) + cols) % cols) + ':' + j);
        const x = X + i * cw + off;
        const y = Y + j * ch;
        const fw = cw - 1;
        const fh = ch - jy;
        const k = r.next();
        const t = k < 0.3 ? 1 : k < 0.82 ? 2 : 3;
        const sunk = r.chance(0.07);
        s.rect(x, y, fw, fh, { c: R[t], h: sunk ? GLV.dip : GLV.face, g: sunk ? 0.95 : 0.52 + 0.08 * t + r.range(0, 0.1) });
        if (!sunk) {
          s.hline(x, y, fw, mix(R[t], R[t + 1], 0.6)).vline(x, y, fh, mix(R[t], R[t + 1], 0.35));
          s.hline(x, y + fh - 1, fw, mix(R[t], R[t - 1], 0.6)).vline(x + fw - 1, y, fh, mix(R[t], R[t - 1], 0.35));
        }
        if (r.chance(0.14)) {
          const sd = r.int(1, 9999);
          const cx = x + r.int(4, fw - 4);
          const cy = y + r.int(2, fh - 2);
          const rx = r.int(3, Math.max(4, fw >> 2));
          const ry = r.int(2, Math.max(3, fh >> 2));
          s.clipped(x + 1, y + 1, fw - 2, fh - 2, () => blob(s, cx, cy, rx, ry, mix(R[t], R[t - 1], 0.7), sd));
        }
        if (r.chance(wear)) {
          // a crack from one side to another
          const xa = x + r.int(2, fw - 3);
          const xb = x + r.int(2, fw - 3);
          const ym = y + r.int(2, fh - 3);
          s.polyline([xa, y, (xa + xb) >> 1, ym, xb + r.int(-2, 2), ym + 1, xb, y + fh - 1], { c: R[0], h: GLV.joint, g: 0.3 });
        }
        if (r.chance(wear)) {
          const c = r.int(3, Math.max(3, Math.min(6, fh >> 1)));
          if (r.chance(0.5)) s.tri(x + fw - 1 - c, y, x + fw - 1, y, x + fw - 1, y + c, { c: R[0], h: GLV.joint, g: 0.3 });
          else s.tri(x, y + fh - 1 - c, x, y + fh - 1, x + c, y + fh - 1, { c: R[0], h: GLV.joint, g: 0.3 });
        }
        if (r.chance(0.12)) s.px(x + r.int(2, fw - 3), y + r.int(1, fh - 2), R[4]);
        if (r.chance(0.1)) s.rect(x + r.int(0, fw - 6), y + fh, r.int(3, 6), jy, dim(PAL.moss[0], 0.8));
      }
    }
  });
}

/** Small granite setts in running bond. */
function setts(s, X, Y, W, H, seed, R) {
  const c = 8;
  const cols = W / c;
  const C = [R[1], mix(R[1], R[2], 0.5), R[2], mix(R[2], R[3], 0.45), R[3]];
  s.rect(X, Y, W, H, { c: R[0], h: GLV.joint, g: 0.3 });
  s.clipped(X, Y, W, H, () => {
    for (let j = 0; j < H / c; j++) {
      for (let i = -1; i <= cols; i++) {
        const k = hsh((((i % cols) + cols) % cols), j, seed);
        const t = k < 0.3 ? 1 : k < 0.8 ? 2 : 3;
        const x = X + i * c + (j & 1 ? c >> 1 : 0);
        const y = Y + j * c;
        s.rect(x, y, c - 1, c - 1, { c: C[t], h: GLV.face, g: 0.5 + 0.3 * k });
        s.hline(x, y, c - 2, mix(C[t], C[t + 1], 0.5)).hline(x + 1, y + c - 2, c - 2, mix(C[t], C[t - 1], 0.5));
        if (k > 0.94) s.rect(x, y, c - 1, c - 1, { c: R[1], h: GLV.dip, g: 0.95 });
      }
    }
  });
}

/** Tactile paving in 16 px tiles: 'dots' (warning) or 'bars' (guide, along X). */
function tactile(s, X, Y, W, H, seed, mode) {
  s.rect(X, Y, W, H, { c: YW[0], h: GLV.joint, g: 0.35 });
  for (let j = 0; j < H / 16; j++) {
    for (let i = 0; i < W / 16; i++) {
      const k = hsh(i, j, seed);
      const t = k < 0.3 ? 1 : 2;
      const x = X + i * 16;
      const y = Y + j * 16;
      s.rect(x, y, 15, 15, { c: YW[t], h: GLV.face, g: 0.5 });
      const up = { c: YW[t + 1], h: GLV.raised, g: 0.62 };
      for (const a of [1, 6, 11]) {
        if (mode === 'bars') s.rect(x + 1, y + a, 13, 3, up).hline(x + 1, y + a + 2, 13, YW[t]);
        else for (const c of [1, 6, 11]) s.rect(x + c, y + a, 3, 3, up).px(x + c + 2, y + a + 2, YW[t]);
      }
    }
  }
}

/** The narrow tactile band of the sidewalk strip (H = 10): bars, and dots where `dotsAt(x)` says so. */
function tactileBand(s, X, Y, W, H, seed, R, dotsAt) {
  s.rect(X, Y, W, H, { c: YW[0], h: GLV.joint, g: 0.35 });
  for (let i = 0; i < W / 16; i++) {
    const k = hsh(i, 7, seed);
    const x = X + i * 16;
    if (k > 0.93) { s.rect(x, Y + 1, 15, H - 2, { c: R[2], h: GLV.face, g: 0.6 }); continue; }
    const t = k < 0.3 ? 1 : 2;
    s.rect(x, Y + 1, 15, H - 2, { c: YW[t], h: GLV.face, g: 0.5 });
    const up = { c: YW[t + 1], h: GLV.raised, g: 0.62 };
    for (const yy of [Y + 2, Y + 6]) {
      if (dotsAt && dotsAt(x + 8)) for (let xx = x + 1; xx < x + 14; xx += 4) s.rect(xx, yy, 2, 2, up);
      else s.rect(x + 1, yy, 13, 2, up);
    }
  }
}

/** Kerb stones seen from above: 64 px blocks; the outer arris (row Y + 5) catches the light. */
function kerbStones(s, X, Y, W, H, seed) {
  const K = KERB;
  for (let i = 0; i < W / 64; i++) {
    const k = hsh(i, 11, seed);
    const x = X + i * 64;
    s.rect(x, Y, 63, H, { c: K[k < 0.5 ? 1 : 2], h: GLV.raised, g: 0.6 + 0.12 * k });
    s.vline(x + 63, Y, H, { c: K[0], h: GLV.joint, g: 0.3 });
    s.hline(x, Y, 63, K[0]).hline(x, Y + 5, 63, K[3]);
  }
  s.fill(X, Y + 1, W, H - 1, (x, y) => (hsh(x, y, seed + 21) < 0.035 && s.heightAt(x, y) === GLV.raised && y !== Y + 5 ? K[3] : null));
}

/** Steel chequer plate. */
function chequer(s, X, Y, W, H, seed) {
  s.rect(X, Y, W, H, { c: IR[1], h: GLV.face, g: 0.8 });
  const up = { c: IR[2], h: GLV.raised, g: 0.86 };
  s.fill(X, Y, W, H, (x, y) => {
    const u = (x - X) & 7;
    const v = (y - Y) & 7;
    return (u >= 1 && u <= 3 && u + v === 4) || (u >= 5 && u === v) ? up : null;
  });
  for (let x = X; x < X + W; x += 64) s.vline(x, Y, H, { c: IR[0], h: GLV.joint, g: 0.3 });
  for (let y = Y; y < Y + H; y += 64) {
    s.hline(X, y, W, { c: IR[0], h: GLV.joint, g: 0.3 }).hline(X, y + 1, W, { c: IR[0], h: GLV.joint, g: 0.3 });
    for (let x = X; x < X + W; x += 64) for (const [a, c] of [[4, 5], [59, 5], [4, 60], [59, 60]]) s.rect(x + a, y + c, 2, 2, { c: IR[3], h: GLV.raised, g: 0.9 });
  }
  s.fill(X, Y, W, H, (x, y) => (hsh(x >> 1, y >> 1, seed) < 0.012 ? { c: M.rustDark[1], atop: true } : null));
}

// ---------------------------------------------------------------------------------------------------------
// Covers and gratings (painters)
// ---------------------------------------------------------------------------------------------------------

const COVER_WORDS = [toGlyphs('AGUA'), toGlyphs('GAS'), toGlyphs('LUZ'), toGlyphs('NET'), toGlyphs('TEL')];

/** Round cast-iron cover centred on (cx, cy), radius r (10 .. 16). */
function roundCover(s, cx, cy, r, rnd, o = {}) {
  const style = o.style || rnd.pick(['radial', 'waffle', 'rings']);
  const word = o.word === undefined ? rnd.pick(COVER_WORDS) : o.word;
  const body = { c: IR[1], h: GLV.face, g: 0.8 };
  const up = { c: IR[2], h: GLV.raised, g: 0.86 };
  const rp = r - 3;
  s.circle(cx, cy, r + 1, { c: AS[0], h: GLV.face, g: 0.75 });
  s.circle(cx, cy, r, { c: IR[2], h: GLV.raised, g: 0.84 });
  s.circle(cx, cy, r - 2, { c: PIT, h: GLV.joint, g: 0.2 });
  s.circle(cx, cy, rp, body);
  if (style === 'radial') {
    s.circle(cx, cy, Math.round(rp * 0.66), up, true);
    for (let a = 0; a < 8; a++) {
      const ca = Math.cos((a * Math.PI) / 4 + 0.39);
      const sa = Math.sin((a * Math.PI) / 4 + 0.39);
      s.line(cx + ca * rp * 0.3, cy + sa * rp * 0.3, cx + ca * (rp - 1), cy + sa * (rp - 1), up);
    }
    s.circle(cx, cy, Math.max(2, Math.round(rp * 0.28)), up);
  } else if (style === 'waffle') {
    for (let dy = -rp; dy <= rp; dy += 3) for (let dx = -rp + ((dy / 3) & 1 ? 1 : 0); dx <= rp; dx += 3) if (dx * dx + dy * dy <= (rp - 1) * (rp - 1)) s.px(cx + dx, cy + dy, up);
  } else {
    for (let q = rp - 1; q > 1; q -= 3) s.circle(cx, cy, q, up, true);
  }
  if (word && rp >= 9) {
    const tw = textSize(word, FONT_TINY).w;
    s.rect(cx - (tw >> 1) - 2, cy - 4, tw + 4, 9, body);
    s.text(word, cx - (tw >> 1), cy - 2, { font: FONT_TINY, mat: { c: IR[3], h: GLV.raised, g: 0.86 } });
  }
  s.rect(cx - rp + 1, cy, 2, 1, { c: PIT, h: GLV.pit, g: 0.05 }).rect(cx + rp - 2, cy, 2, 1, { c: PIT, h: GLV.pit, g: 0.05 });
  s.arc(cx, cy, r, r, 195, 285, { c: IR[3], atop: true });
  const a0 = rnd.int(0, 300);
  s.arc(cx, cy, r, r, a0, a0 + rnd.int(25, 60), { c: M.rustDark[1], atop: true });
}

/** Rectangular chequer-plate cover in an angle frame, split into leaves. */
function plateCover(s, x, y, w, h, rnd, o = {}) {
  const leaves = o.leaves || (w >= 40 ? 3 : w >= 24 ? 2 : 1);
  const word = o.word === undefined ? rnd.pick(COVER_WORDS) : o.word;
  s.rect(x - 1, y - 1, w + 2, h + 2, { c: AS[0], h: GLV.face, g: 0.75 });
  s.rect(x, y, w, h, { c: IR[2], h: GLV.raised, g: 0.84 });
  const lw = (w - 2 - (leaves - 1)) / leaves;
  for (let i = 0; i < leaves; i++) {
    const lx = Math.round(x + 1 + i * (lw + 1));
    const ww = Math.round(x + 1 + i * (lw + 1) + lw) - lx;
    s.rect(lx, y + 1, ww, h - 2, { c: IR[1], h: GLV.face, g: 0.8 });
    for (let yy = y + 2, j = 0; yy < y + h - 2; yy += 2, j++) for (let xx = lx + 1 + (j & 1 ? 2 : 0); xx < lx + ww - 1; xx += 4) s.px(xx, yy, { c: IR[2], h: GLV.raised, g: 0.86 });
    s.rect(lx + (ww >> 1) - 1, y + h - 3, 3, 1, { c: PIT, h: GLV.pit, g: 0.05 });
    if (i === 0 && word && ww >= textSize(word, FONT_TINY).w + 2 && h >= 12) {
      const tw = textSize(word, FONT_TINY).w;
      s.rect(lx + 1, y + 2, tw + 2, 7, { c: IR[1], h: GLV.face, g: 0.8 });
      s.text(word, lx + 2, y + 3, { font: FONT_TINY, mat: { c: IR[3], h: GLV.raised, g: 0.86 } });
    }
  }
  s.hline(x, y, w, { c: IR[3], atop: true });
  if (rnd.chance(0.6)) s.rect(x + rnd.int(0, w - 5), y + h - 1, rnd.int(3, 5), 1, { c: M.rustDark[1], atop: true });
}

/** Storm gully: bars over a dark pit, leaves caught on it. */
function gully(s, x, y, w, h, rnd) {
  s.rect(x, y, w, h, { c: IR[2], h: GLV.raised, g: 0.84 });
  s.rect(x + 1, y + 1, w - 2, h - 2, { c: PIT, h: GLV.pit, g: 0.04 });
  const bar = { c: IR[2], h: GLV.raised, g: 0.84 };
  for (let xx = x + 3; xx < x + w - 2; xx += 3) s.vline(xx, y + 1, h - 2, bar);
  s.hline(x + 1, y + (h >> 1), w - 2, bar).hline(x, y, w, { c: IR[3], atop: true });
  for (let i = rnd.int(1, 3); i > 0; i--) s.rect(x + rnd.int(2, w - 5), y + rnd.int(1, h - 2), rnd.int(2, 3), 1, dim(rnd.pick([PAL.moss[1], PAL.albero[1], PAL.albero[0]]), 0.85));
}

/** Ventilation grating of the underground: panels of fine bars, a faint glow from below between them. */
function ventGrate(s, x, y, w, h, rnd, key) {
  const G = GLOWS[key] || GLOWS.warm;
  const frame = { c: IR[2], h: GLV.raised, g: 0.84 };
  s.rect(x - 1, y - 1, w + 2, h + 2, { c: AS[0], h: GLV.face, g: 0.75 });
  s.rect(x, y, w, h, frame);
  const n = Math.max(1, Math.round(w / 24));
  for (let i = 0; i < n; i++) {
    const px = x + 1 + Math.round((i * (w - 1)) / n);
    const pw = x + Math.round(((i + 1) * (w - 1)) / n) - px;
    const lit = !rnd.chance(0.2);
    for (let xx = px; xx < px + pw; xx++) {
      if ((xx - px) & 1) s.vline(xx, y + 1, h - 2, { c: IR[1], h: GLV.raised, g: 0.8 });
      else s.vline(xx, y + 1, h - 2, lit ? { c: dim(G[0], 0.5), e: dim(G[0], 0.8), h: GLV.pit, g: 0.05 } : { c: PIT, h: GLV.pit, g: 0.05 });
    }
    s.hline(px, y + (h >> 1), pw, frame);
  }
  s.hline(x, y, w, { c: IR[3], atop: true });
}

// ---------------------------------------------------------------------------------------------------------
// Seamless tiles
// ---------------------------------------------------------------------------------------------------------

/** Kinds of makeGroundTile. */
export const GROUND_TILES = ['asphalt', 'slabs', 'setts', 'concrete', 'tactile', 'plate'];

/**
 * A seamless ground tile (repeats in both directions).
 *   'asphalt'   wet asphalt with repairs, tar lines, dips and (lane: true) one worn dash of lane paint
 *   'slabs'     32 px paving slabs in running bond          'setts'    8 px granite setts
 *   'concrete'  64 px poured panels, cracked                'tactile'  yellow tactile paving (mode 'dots' | 'bars')
 *   'plate'     steel chequer plate (decks, ramps, the viaduct)
 * @param {string} kind
 * @param {number} seed
 * @param {{w?: number, d?: number, lane?: boolean, R?: 'conc'|'warm'|'stone', mode?: 'dots'|'bars', name?: string}} [o]
 *        w, d: multiples of 64, default 128 x 128
 * @returns {Object} ground Piece
 */
export function makeGroundTile(kind, seed, o = {}) {
  const rnd = new Rng(seed);
  const w = sizeOf(o.w, 128, 64, 1024);
  const d = sizeOf(o.d, 128, 64, 1024);
  const b = new Slab(o.name || 'suelo-' + kind, w, d, { ay: d });
  const s = b.s;
  const R = PAVE[o.R] || PAVE[rnd.pick(['conc', 'warm', 'stone'])];
  if (kind === 'asphalt') {
    paintAsphalt(s, 0, 0, w, d, seed, { tracks: [Math.round(d * 0.27)] });
    roadWear(s, w, 6, d - 6, rnd);
    if (o.lane !== false) for (let x = 0; x < w; x += 128) roadPaint(s, x + 36, (d >> 1) + 14, 56, 4, WH, seed + x, 0.32);
  } else if (kind === 'slabs') slabs(s, 0, 0, w, d, seed, { cw: 32, ch: 32, jy: 2, bond: true, R });
  else if (kind === 'setts') setts(s, 0, 0, w, d, seed, R);
  else if (kind === 'concrete') slabs(s, 0, 0, w, d, seed, { cw: 64, ch: 64, jy: 2, R, wear: 0.3 });
  else if (kind === 'tactile') tactile(s, 0, 0, w, d, seed, o.mode || 'dots');
  else chequer(s, 0, 0, w, d, seed);
  return doneGround(b, { kind });
}

// ---------------------------------------------------------------------------------------------------------
// The street strips
// ---------------------------------------------------------------------------------------------------------

/**
 * The road of the street, ready for GROUND.road (z -128 .. -16, y = -6, tileD = 128). Rows (= -z):
 *   16 .. 20  gutter (the wettest line, litter, storm gullies)      25 .. 28  edge line along the kerb
 *   58, 96    polished wheel tracks        66  joint between two passes of the paver
 *   82 .. 85  dashed lane line (the last thing the default camera sees is row 97)
 * plus repairs, tar lines, dips, oil where vehicles stand (row 72), manhole covers (fx 'steam' on some) and,
 * on request, a zebra crossing with its stop line and a lane arrow. Tiles in X with period w.
 * @param {number} seed
 * @param {{w?: number, edge?: 'yellow'|'white'|false, lane?: boolean, crossing?: boolean|number, arrow?: boolean,
 *          covers?: number, gullies?: number[], steam?: boolean, name?: string}} [o]
 *        w: multiple of 128 up to 2048 (default 512); crossing: true = in the middle, or its centre x;
 *        gullies: x positions of the storm gullies (default: seeded, see info.gullies)
 * @returns {Object} ground Piece; info: { tileW, tileD, y, z0, z1, rows, crossing, gullies, covers: [{ x, z }] }
 */
export function makeRoad(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = sizeOf(o.w, 512, 128, 2048);
  const d = 128;
  const b = new Slab(o.name || 'calzada', w, d, { ay: d });
  const s = b.s;
  const cross = o.crossing === true ? w >> 1 : typeof o.crossing === 'number' ? Math.round(o.crossing) : null;
  const nearCross = (x, m) => cross !== null && Math.abs(x - cross) < m;
  paintAsphalt(s, 0, 0, w, d, seed, { tracks: [58, 96] });
  s.fill(0, 66, w, 1, (x) => (hsh(x >> 3, 3, seed) < 0.85 ? { c: AS[1], g: 0.82 } : null));
  roadWear(s, w, 30, d - 4, rnd);
  // oil where engines idle
  for (let i = 0, n = Math.round(w / 210); i < n; i++) {
    const r = rnd.fork('oil' + i);
    const cx = r.int(12, w - 12);
    const cy = r.int(66, 78);
    blob(s, cx, cy, r.int(6, 10), r.int(3, 4), { c: AS[0], g: 0.94 }, r.int(1, 9999));
    s.arc(cx, cy, 5, 2, 200, 330, mix(AS[2], PAL.neonViolet[1], 0.3)).arc(cx, cy, 3, 1, 20, 150, mix(AS[2], PAL.neonCyan[1], 0.25));
  }
  // gutter
  s.fill(0, 16, w, 5, (x, y) => {
    if (y <= 18) return { c: AS[0], h: GLV.dip, g: 0.96 };
    return hsh(x >> 2, y, seed + 9) < (y === 19 ? 0.7 : 0.3) ? { c: AS[1], g: 0.9 } : null;
  });
  for (let i = 0, n = Math.round(w / 36); i < n; i++) {
    const r = rnd.fork('litter' + i);
    s.rect(r.int(2, w - 4), r.int(16, 19), r.int(1, 3), 1, dim(r.pick([PAL.moss[1], PAL.albero[1], PAL.paper[2], PAL.albero[0]]), 0.8));
  }
  // paint
  const edge = o.edge === undefined ? 'yellow' : o.edge;
  for (let x = 0; x < w; x += 64) {
    if (edge && !nearCross(x + 32, 112)) roadPaint(s, x, 25, 64, 4, edge === 'white' ? WH : YW, seed + x, 0.3);
  }
  if (o.lane !== false) for (let x = 0; x < w; x += 128) if (!nearCross(x + 64, 132)) roadPaint(s, x + 36, 82, 56, 4, WH, seed + 3 * x + 1, 0.3);
  if (cross !== null) {
    for (let y = 23; y < d; y += 24) roadPaint(s, cross - 76, y, 152, Math.min(13, d - y), WH, seed + y, 0.2);
    roadPaint(s, cross - 104, 22, 7, d - 22, WH, seed + 5, 0.22);
  }
  if (o.arrow !== false && w >= 384) {
    let ax = rnd.int(40, w - 130);
    if (nearCross(ax + 42, 150)) ax = (cross + (w >> 1) - 42 + w) % w;
    ax = Math.max(8, Math.min(w - 92, ax));
    roadPaint(s, ax, 43, 85, 17, WH, seed + 11, 0.3, (px, py) => (px < ax + 54 ? Math.abs(py - 51) <= 2 : Math.abs(py - 51) <= (ax + 84 - px) * 0.27));
  }
  // storm gullies in the gutter, manhole covers in the lane
  const ng = Math.max(1, Math.round(w / 380));
  const gullies = o.gullies || Array.from({ length: ng }, (_, i) => Math.max(2, Math.min(w - 32, Math.round(((i + rnd.range(0.25, 0.75)) / ng) * w))));
  for (const gx of gullies) gully(s, gx, 16, 30, 9, rnd.fork('g' + gx));
  const covers = [];
  for (let i = 0, n = o.covers === undefined ? Math.max(1, Math.round(w / 420)) : o.covers; i < n; i++) {
    const r = rnd.fork('cover' + i);
    let x = Math.round(((i + r.range(0.2, 0.8)) / n) * w);
    if (nearCross(x, 96)) x = (x + 200) % w;
    x = Math.max(20, Math.min(w - 20, x));
    const cy = r.int(38, 58);
    if (r.chance(0.3)) plateCover(s, x - 14, cy - 9, 28, 19, r, { leaves: 2 });
    else roundCover(s, x, cy, r.int(12, 13), r);
    covers.push({ x, z: -cy });
    if (o.steam !== false && r.chance(0.6)) b.fx.push({ kind: 'steam', dx: x, dy: 0, dz: -cy });
  }
  return doneGround(b, { kind: 'road', y: -6, z0: -128, z1: -16, rows: { kerb: 16, edgeLine: 25, wheels: 72, laneLine: 82 }, crossing: cross, gullies, covers });
}

/** World z of a row of the sidewalk strip (tileD = 64). */
export const sidewalkZ = (row) => (row <= 16 ? -row : 64 - row);

/**
 * The sidewalk of the street, ready for GROUND.sidewalk (z -16 .. 38.4, y = 0, tileD = 64). From the wall to
 * the kerb:   rows 26 .. 27  damp channel at the foot of the wall (z 38 .. 37)
 *             rows 28 .. 63  two courses of 32 x 18 slabs in running bond (z 36 .. 1)
 *             rows  0 ..  9  tactile guide band (bars; dots at a crossing) or a border course (z 0 .. -9)
 *             rows 10 .. 15  granite kerb stones, 64 px long, same joints as makeKerbFace (z -10 .. -16)
 * plus telecom covers in the far course and, sometimes, a ventilation grating of the underground in the near
 * one, with a glow from below (light tag 'street', fx 'steam'). Rows 16 .. 25 are never seen. Tiles in X.
 * @param {number} seed
 * @param {{w?: number, R?: 'conc'|'warm'|'stone', tactile?: boolean, crossing?: boolean|number, covers?: number,
 *          vent?: boolean, glow?: string, name?: string}} [o]  w: multiple of 128 up to 2048 (default 512)
 * @returns {Object} ground Piece; info: { tileW, tileD, y, z0, z1, crossing, covers: [{ x, z }], vent }
 */
export function makeSidewalk(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = sizeOf(o.w, 512, 128, 2048);
  const d = 64;
  const b = new Slab(o.name || 'acera', w, d, { ay: d });
  const s = b.s;
  const R = PAVE[o.R] || PAVE[rnd.pick(['conc', 'warm', 'stone'])];
  const cross = o.crossing === true ? w >> 1 : typeof o.crossing === 'number' ? Math.round(o.crossing) : null;
  s.rect(0, 21, w, 7, { c: R[0], h: GLV.joint, g: 0.92 });
  slabs(s, 0, 28, w, 36, seed, { cw: 32, ch: 18, jy: 2, bond: true, R });
  if (o.tactile !== false) tactileBand(s, 0, 0, w, 10, seed, R, cross === null ? null : (x) => Math.abs(x - cross) < 84);
  else slabs(s, 0, 0, w, 10, seed + 1, { cw: 16, ch: 10, jy: 1, R, wear: 0.04 });
  kerbStones(s, 0, 10, w, 11, seed);
  const covers = [];
  for (let i = 0, n = o.covers === undefined ? Math.max(1, Math.round(w / 300)) : o.covers; i < n; i++) {
    const r = rnd.fork('cover' + i);
    const x = Math.max(4, Math.min(w - 36, Math.round(((i + r.range(0.15, 0.6)) / n) * w)));
    plateCover(s, x, 30, 30, 13, r, { leaves: r.chance(0.5) ? 2 : 3 });
    covers.push({ x: x + 15, z: sidewalkZ(36) });
  }
  let vent = null;
  if (w >= 256 && (o.vent === undefined ? rnd.chance(0.65) : o.vent)) {
    const key = o.glow || rnd.pick(['warm', 'sodium', 'fluor']);
    const vx = Math.max(8, Math.min(w - 80, Math.round(w * rnd.range(0.2, 0.9)) - 36));
    ventGrate(s, vx, 48, 72, 13, rnd.fork('vent'), key);
    vent = { x: vx + 36, z: sidewalkZ(54), glow: key };
    b.lights.push({ type: 'point', dx: vx + 36, dy: 4, dz: vent.z, color: LIGHT[key] || LIGHT.warm, intensity: 0.45, radius: 70, flicker: null, tag: 'street' });
    b.fx.push({ kind: 'steam', dx: vx + 36, dy: 0, dz: vent.z });
  }
  return doneGround(b, { kind: 'sidewalk', y: 0, z0: -16, z1: 38.4, crossing: cross, covers, vent });
}

/**
 * The vertical face of the kerb: the 6 px step between the road (y = -6) and the sidewalk (y = 0). An ordinary
 * sprite for the layer 'kerb' (z = -16): anchor bottom-left, put its bottom on y = -6. Seven rows: the lip of
 * the stone and six rows of face, joints every 64 px (in step with makeSidewalk when both start on a multiple
 * of 64), stretches of worn yellow paint, dark inlets where the road has its gullies.
 * @param {number} seed
 * @param {{w?: number, paint?: 'worn'|'yellow'|'none', drains?: number[], crossing?: number|null, name?: string}} [o]
 *        w: multiple of 64 up to 2048 (default 512); drains: x of each 30 px inlet (pass info.gullies of the road)
 * @returns {Object} Piece; info: { layer: 'kerb', y: -6 }
 */
export function makeKerbFace(seed, o = {}) {
  const w = sizeOf(o.w, 512, 64, 2048);
  const h = 7;
  const b = new Slab(o.name || 'bordillo', w, h);
  const s = b.s;
  const K = KERB;
  const mode = o.paint || 'worn';
  const zone = lattice(seed + 3, Math.max(2, w / 90), 1);
  for (let i = 0; i < w / 64; i++) {
    const k = hsh(i, 11, seed);
    s.rect(i * 64, 0, 63, 1, { c: K[3], h: 2, g: 0.7 });
    s.rect(i * 64, 1, 63, h - 1, { c: k < 0.5 ? mix(K[0], K[1], 0.5) : K[1], h: 1, g: 0.6 });
    s.vline(i * 64 + 63, 0, h, { c: K[0], h: 0, g: 0.3 });
  }
  s.fill(0, 1, w, h - 2, (x, y) => {
    if (s.heightAt(x, y) !== 1 || mode === 'none') return null;
    if (o.crossing !== undefined && o.crossing !== null && Math.abs(x - o.crossing) < 84) return null;
    if (mode === 'worn' && zone(x / w, 0) < 0.5) return null;
    const r = hsh(x, y, seed + 5);
    return r < 0.22 ? null : { c: YW[r < 0.5 ? 1 : 2], g: 0.66 };
  });
  s.fill(0, h - 1, w, 1, (x) => (s.heightAt(x, h - 1) === 1 ? { c: K[0], g: 0.92 } : null));
  for (const x of o.drains || []) {
    s.rect(x, 2, 30, h - 2, { c: PIT, h: 0, g: 0.04 }).hline(x, 1, 30, K[3]);
    s.vline(x + 10, 2, h - 2, { c: K[1], h: 1, g: 0.6 }).vline(x + 20, 2, h - 2, { c: K[1], h: 1, g: 0.6 });
  }
  const p = b.done({ maxLevel: 4 });
  p.info = { layer: 'kerb', y: -6 };
  return p;
}

/**
 * Road + sidewalk + kerb face of one stretch of street, made to fit one another (same width, crossing in the
 * same place, kerb inlets over the gullies of the road).
 * @param {number} seed
 * @param {{w?: number, crossing?: boolean|number, R?: string, edge?: string|false, tactile?: boolean}} [o]
 * @returns {{road: Object, sidewalk: Object, kerb: Object}}
 */
export function makeStreetGround(seed, o = {}) {
  const w = sizeOf(o.w, 512, 128, 2048);
  const cross = o.crossing === true ? w >> 1 : typeof o.crossing === 'number' ? Math.round(o.crossing) : null;
  const road = makeRoad(seed, { w, crossing: cross === null ? false : cross, edge: o.edge });
  const sidewalk = makeSidewalk(seed + 1, { w, crossing: cross === null ? false : cross, R: o.R, tactile: o.tactile });
  const kerb = makeKerbFace(seed + 2, { w, drains: road.info.gullies, crossing: cross });
  return { road, sidewalk, kerb };
}

// ---------------------------------------------------------------------------------------------------------
// Separate covers
// ---------------------------------------------------------------------------------------------------------

/** Kinds of makeCover with their size in texels (w x depth). */
export const COVER_SIZES = { round: [32, 32], square: [32, 32], telecom: [48, 24], gully: [32, 16], channel: [128, 8], vent: [96, 32], treepit: [48, 16] };
export const COVER_KINDS = Object.keys(COVER_SIZES);

/**
 * A manhole cover or grating as its own small ground Piece (an opaque rectangle with its surround):
 *   'round'    cast-iron cover, three patterns, a word (AGUA, GAS, LUZ, RED, TEL)     'square'  two-leaf plate cover
 *   'telecom'  three-leaf plate cover          'gully'   storm grating for the gutter
 *   'channel'  linear drain, tiles in X        'vent'    grating of the underground, glow from below (light, fx 'steam')
 *   'treepit'  cast grating around a tree (the trunk stands in its round hole)
 * @param {string} kind
 * @param {number} seed
 * @param {{surround?: 'asphalt'|'paving', R?: string, glow?: string, name?: string}} [o]
 * @returns {Object} ground Piece (info.anchorZ = null: lights / fx are relative to its far edge)
 */
export function makeCover(kind, seed, o = {}) {
  const rnd = new Rng(seed);
  const [w, d] = COVER_SIZES[kind] || COVER_SIZES.round;
  const b = new Slab(o.name || 'tapa-' + kind, w, d, { ay: d });
  const s = b.s;
  const R = PAVE[o.R] || PAVE.conc;
  const sur = o.surround || (kind === 'round' || kind === 'gully' || kind === 'channel' ? 'asphalt' : 'paving');
  if (sur === 'asphalt') paintAsphalt(s, 0, 0, w, d, seed, {});
  else { s.rect(0, 0, w, d, { c: R[0], h: GLV.joint, g: 0.3 }); s.rect(1, 1, w - 2, d - 2, { c: R[2], h: GLV.face, g: 0.6 }); s.hline(1, 1, w - 2, R[3]).hline(1, d - 2, w - 2, R[1]); }
  if (kind === 'round') roundCover(s, 16, 16, 13, rnd);
  else if (kind === 'square') plateCover(s, 4, 5, 24, 22, rnd, { leaves: 2 });
  else if (kind === 'telecom') plateCover(s, 3, 4, 42, 16, rnd, { leaves: 3 });
  else if (kind === 'gully') gully(s, 1, 2, 30, 12, rnd);
  else if (kind === 'channel') {
    s.rect(0, 1, w, 6, { c: PIT, h: GLV.pit, g: 0.04 });
    s.hline(0, 0, w, { c: IR[3], h: GLV.raised, g: 0.84 }).hline(0, 7, w, { c: IR[1], h: GLV.raised, g: 0.84 });
    for (let x = 1; x < w; x += 4) s.rect(x, 1, 2, 6, { c: IR[2], h: GLV.raised, g: 0.84 });
    for (let x = 0; x < w; x += 32) s.rect(x, 0, 1, 8, { c: IR[0], h: GLV.joint, g: 0.3 });
  } else if (kind === 'vent') {
    const key = o.glow || rnd.pick(['warm', 'sodium', 'fluor']);
    ventGrate(s, 3, 3, 90, 26, rnd, key);
    b.lights.push({ type: 'point', dx: 48, dy: 4, dz: -16, color: LIGHT[key] || LIGHT.warm, intensity: 0.5, radius: 80, flicker: null, tag: 'street' });
    b.fx.push({ kind: 'steam', dx: 48, dy: 0, dz: -16 });
  } else {
    s.rect(2, 1, 44, 14, { c: IR[2], h: GLV.raised, g: 0.84 });
    s.rect(3, 2, 42, 12, { c: dim(PAL.woodDark[0], 0.7), h: GLV.pit, g: 0.1 });
    for (let x = 5; x < 45; x += 3) s.vline(x, 2, 12, { c: IR[2], h: GLV.raised, g: 0.84 });
    s.rect(3, 7, 42, 2, { c: IR[2], h: GLV.raised, g: 0.84 });
    s.oval(17, 2, 14, 12, { c: IR[2], h: GLV.raised, g: 0.84 }).oval(19, 4, 10, 8, { c: dim(PAL.woodDark[0], 0.7), h: GLV.pit, g: 0.1 });
    s.hline(2, 1, 44, { c: IR[3], atop: true });
  }
  const p = doneGround(b, { kind });
  p.info.anchorZ = null;
  return p;
}
