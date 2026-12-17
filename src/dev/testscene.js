// AZAHAR dev - engine test scene. Placeholder art written straight into SpriteData buffers; it exists to exercise
// every feature of the engine core (layers, parallax, grounds, walls, lights, shadows, rim, specular, flicker,
// animation), not to look like the final game.

import { createSpriteData } from '../art/spritedata.js';
import { CAM_D } from '../constants.js';

// ------------------------------------------------------------------------------------------ tiny painter

const hash = (x, y, s = 0) => {
  let h = (Math.imul(x | 0, 0x9E3779B1) ^ Math.imul(y | 0, 0x85EBCA77) ^ Math.imul(s | 0, 0xC2B2AE3D)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297A2D39) >>> 0; h ^= h >>> 15;
  return (h >>> 8) / 16777216;
};
const P = (z) => CAM_D / (CAM_D + z);

/** A SpriteData under construction + a height field (texels, top-left origin) that bake() turns into normals. */
function canvas(w, h) { return { sd: createSpriteData(w, h), w, h, H: new Float32Array(w * h) }; }
function put(c, x, y, col, hgt = 0, gloss = 0) {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const i = (y * c.w + x) * 4, a = c.sd.albedo;
  a[i] = col[0]; a[i + 1] = col[1]; a[i + 2] = col[2]; a[i + 3] = 255;
  c.sd.normal[i + 2] = gloss;
  c.H[y * c.w + x] = hgt;
}
function rect(c, x, y, w, h, col, hgt = 0, gloss = 0, jitter = 0, seed = 0) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    const j = jitter ? (hash(xx, yy, seed) - 0.5) * jitter : 0;
    put(c, xx, yy, [col[0] + j, col[1] + j, col[2] + j], hgt, gloss);
  }
}
function glow(c, x, y, col) {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const i = (y * c.w + x) * 4, e = c.sd.emissive;
  e[i] = col[0]; e[i + 1] = col[1]; e[i + 2] = col[2];
}
function glowRect(c, x, y, w, h, col) { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) glow(c, xx, yy, col); }
/** Add a rounded dome to the height field from the distance to the silhouette (rounded bevel of radius R). */
function dome(c, R, k = 1) {
  const { w, h } = c, a = c.sd.albedo;
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && a[(y * w + x) * 4 + 3] > 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!solid(x, y)) continue;
    let d2 = R * R;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const q = dx * dx + dy * dy;
      if (q < d2 && !solid(x + dx, y + dy)) d2 = q;
    }
    const t = Math.min(1, Math.max(0, (Math.sqrt(d2) - 0.5) / R));
    c.H[y * w + x] += k * R * Math.sqrt(1 - (1 - t) * (1 - t));
  }
}
/** Height field -> normal map. Transparent neighbours count as height `outside`. */
function bake(c, strength = 1, outside = 0) {
  const { w, h } = c, a = c.sd.albedo, n = c.sd.normal;
  const H = (x, y, self) => (x < 0 || y < 0 || x >= w || y >= h || a[(y * w + x) * 4 + 3] === 0) ? Math.min(self, outside) : c.H[y * w + x];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (a[i + 3] === 0) continue;
    const s = c.H[y * w + x];
    let nx = -(H(x + 1, y, s) - H(x - 1, y, s)) * 0.5 * strength;
    let ny = -(H(x, y - 1, s) - H(x, y + 1, s)) * 0.5 * strength;
    const l = Math.sqrt(nx * nx + ny * ny + 1);
    nx /= l; ny /= l;
    n[i] = nx * 127 + 128; n[i + 1] = ny * 127 + 128;
  }
  return c.sd;
}

// ------------------------------------------------------------------------------------------------- art

function makeSkyline(w, h, seed, body, lit, minH, maxW) {
  const c = canvas(w, h);
  let x = 0, k = 0;
  while (x < w) {
    const bw = 10 + Math.floor(hash(k, 1, seed) * maxW);
    const bh = Math.floor(h * (minH + (1 - minH) * hash(k, 2, seed)));
    const j = (hash(k, 3, seed) - 0.5) * 8;
    const col = [body[0] + j, body[1] + j, body[2] + j * 1.5];
    rect(c, x, h - bh, Math.min(bw, w - x), bh, col);
    if (hash(k, 4, seed) < 0.3) rect(c, x + (bw >> 1), h - bh - 6, 1, 6, col);        // antenna
    for (let wy = h - bh + 3; wy < h - 2; wy += 4) for (let wx = x + 2; wx < Math.min(x + bw, w) - 2; wx += 3) {
      if (hash(wx, wy, seed) < lit) {
        const warm = hash(wx, wy, seed + 1) < 0.7;
        const wc = warm ? [255, 196, 120] : [150, 210, 255];
        put(c, wx, wy, [wc[0] * 0.6, wc[1] * 0.6, wc[2] * 0.6]);
        glow(c, wx, wy, [wc[0] * 0.55, wc[1] * 0.55, wc[2] * 0.55]);
      }
    }
    if (hash(k, 5, seed) < 0.15) glow(c, x + (bw >> 1), h - bh - 6, [255, 40, 40]);     // beacon
    x += bw + (hash(k, 6, seed) < 0.25 ? 3 : 0);
    k++;
  }
  return c.sd;
}

function makeFacade(w, h, seed, kind) {
  const c = canvas(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const yb = h - 1 - y;
    if (kind === 'brick') {
      const course = Math.floor(yb / 6), off = (course & 1) * 7;
      const mortar = yb % 6 === 0 || (x + off) % 14 === 0;
      const v = (hash(Math.floor((x + off) / 14), course, seed) - 0.5) * 44 + (hash(x, y, seed) - 0.5) * 10;
      if (mortar) put(c, x, y, [96, 88, 84], 0, 20);
      else put(c, x, y, [150 + v, 72 + v * 0.6, 58 + v * 0.5], 1.5 + hash(x, y, seed + 3) * 0.3, 40);
    } else {
      const stain = (hash(x >> 4, y >> 3, seed) - 0.5) * 16 + (hash(x, y, seed) - 0.5) * 8;
      const groove = yb % 37 === 36;
      put(c, x, y, groove ? [150, 128, 92] : [198 + stain, 172 + stain, 122 + stain], groove ? 0 : 1 + hash(x, y, seed + 3) * 0.35, 25);
    }
  }
  // socle
  if (kind === 'brick') {
    for (let x = 0; x < w; x++) for (let y = h - 22; y < h; y++) {
      const bx = (x + ((y - (h - 22)) >= 11 ? 11 : 0)) % 22, by = (y - (h - 22)) % 11;
      const edge = bx === 0 || by === 0;
      put(c, x, y, edge ? [70, 70, 76] : [116, 114, 120], edge ? 0 : 2.4, 60);
    }
  } else {
    for (let x = 0; x < w; x++) for (let y = h - 26; y < h; y++) {       // glossy azulejo tiles
      const tx = x % 8, ty = (y - (h - 26)) % 8;
      const edge = tx === 0 || ty === 0;
      const motif = (tx === 4 || ty === 4) && !(tx === 4 && ty === 4);
      put(c, x, y, edge ? [90, 96, 110] : (motif ? [40, 80, 170] : [222, 226, 232]), edge ? 0 : 1.6, edge ? 60 : 225);
    }
  }
  rect(c, 0, 0, w, 7, kind === 'brick' ? [120, 110, 104] : [214, 196, 160], 4.5, 50, 8, seed);   // cornice
  rect(c, 0, 7, w, 2, [70, 62, 58], 2.5, 30);
  // windows
  const floors = Math.floor((h - 30) / 74);
  for (let f = 0; f <= floors; f++) for (let wx = 30; wx + 30 < w; wx += 68) {
    const top = h - 74 - f * 74;
    if (top < 14) continue;
    const isDoor = f === 0 && hash(wx, 9, seed) < 0.3;
    const wh = isDoor ? 62 : 40, wy = isDoor ? h - 62 : top;
    rect(c, wx - 2, wy - 2, 30, wh + (isDoor ? 2 : 4), [60, 44, 36], 4, 70);                 // frame
    const on = !isDoor && hash(wx, f, seed + 7) < 0.4;
    for (let y = wy; y < wy + wh; y++) for (let x = wx; x < wx + 26; x++) {
      const bar = x === wx + 13 || (!isDoor && y === wy + 20);
      if (bar) { put(c, x, y, [60, 44, 36], 3, 70); continue; }
      put(c, x, y, isDoor ? [52, 70, 60] : [18, 26, 40], -1, isDoor ? 90 : 235);
      if (on) glow(c, x, y, (y - wy) % 3 === 0 ? [120, 84, 40] : [165, 118, 60]);
    }
    if (!isDoor) rect(c, wx - 4, wy + wh + 2, 34, 3, [150, 140, 130], 5, 60);                // sill
  }
  return bake(c, 1.0);
}

function makeBrickTile() {       // 28 x 24: 2 bricks x 4 courses, tiles seamlessly
  const c = canvas(28, 24);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 28; x++) {
    const course = Math.floor(y / 6), off = (course & 1) * 7;
    const mortar = y % 6 === 5 || (x + off) % 14 === 0;
    const v = (hash(Math.floor(((x + off) % 28) / 14), course, 41) - 0.5) * 40 + (hash(x, y, 42) - 0.5) * 10;
    if (mortar) put(c, x, y, [84, 78, 76], 0, 30); else put(c, x, y, [128 + v, 66 + v * 0.6, 54 + v * 0.5], 1.5, 60);
  }
  // wrap-around normals
  const sd = c.sd, H = (x, y) => c.H[((y + 24) % 24) * 28 + ((x + 28) % 28)];
  for (let y = 0; y < 24; y++) for (let x = 0; x < 28; x++) {
    let nx = -(H(x + 1, y) - H(x - 1, y)) * 0.5, ny = -(H(x, y - 1) - H(x, y + 1)) * 0.5;
    const l = Math.sqrt(nx * nx + ny * ny + 1), i = (y * 28 + x) * 4;
    sd.normal[i] = nx / l * 127 + 128; sd.normal[i + 1] = ny / l * 127 + 128;
  }
  return sd;
}

function makeGroundTile(kind) {
  const s = kind === 'asphalt' ? 64 : (kind === 'floor' ? 8 : 32);
  const c = canvas(s, s);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    if (kind === 'paving') {
      const g = x % 16 === 0 || y % 16 === 0;
      const v = (hash(x >> 4, y >> 4, 5) - 0.5) * 22 + (hash(x, y, 6) - 0.5) * 9;
      put(c, x, y, g ? [58, 58, 66] : [128 + v, 124 + v, 126 + v], g ? 0 : 1.2, g ? 200 : 120 + hash(x >> 4, y >> 4, 8) * 70);
    } else if (kind === 'asphalt') {
      const v = (hash(x, y, 11) - 0.5) * 20 + (hash(x >> 2, y >> 2, 12) - 0.5) * 12;
      const line = y >= 30 && y < 33 && x < 40;
      put(c, x, y, line ? [200, 196, 170] : [62 + v, 64 + v, 72 + v], hash(x, y, 13) * 1.2, line ? 110 : 150 + hash(x >> 1, y >> 1, 14) * 60);
    } else if (kind === 'cobble') {
      const ox = (y >> 3) & 1 ? 4 : 0, g = (x + ox) % 8 === 0 || y % 8 === 0;
      const v = (hash((x + ox) >> 3, y >> 3, 15) - 0.5) * 30;
      put(c, x, y, g ? [40, 40, 46] : [104 + v, 100 + v, 98 + v], g ? 0 : 2, g ? 220 : 110);
    } else if (kind === 'dirt') {
      const v = (hash(x, y, 17) - 0.5) * 16 + (hash(x >> 3, y >> 3, 18) - 0.5) * 14;
      put(c, x, y, [96 + v, 90 + v, 84 + v], hash(x, y, 19), 90);
    } else {
      const v = (hash(x, y, 21) - 0.5) * 3;
      put(c, x, y, [9 + v, 11 + v, 20 + v]);
    }
  }
  const sd = c.sd, H = (x, y) => c.H[((y + s) % s) * s + ((x + s) % s)];
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    let nx = -(H(x + 1, y) - H(x - 1, y)) * 0.5, ny = -(H(x, y - 1) - H(x, y + 1)) * 0.5;
    const l = Math.sqrt(nx * nx + ny * ny + 1), i = (y * s + x) * 4;
    sd.normal[i] = nx / l * 127 + 128; sd.normal[i + 1] = ny / l * 127 + 128;
  }
  return sd;
}

function makeCharacter(coat) {     // 30 x 74, feet on the bottom row; anchor = bottom centre
  const c = canvas(30, 74);
  const skin = [226, 174, 142], hair = [44, 30, 30], legs = [52, 62, 96], shoe = [30, 30, 36];
  for (let y = 0; y < 16; y++) {                                   // head
    const t = (y - 7.5) / 8, hw = Math.sqrt(Math.max(0, 1 - t * t)) * 6.4;
    for (let x = Math.round(15 - hw); x < Math.round(15 + hw); x++) put(c, x, y, y < 6 || (x < 11 && y < 10) ? hair : skin, 0, y < 6 ? 60 : 40);
  }
  rect(c, 13, 15, 4, 3, skin, 0, 40);                              // neck
  for (let y = 18; y < 48; y++) {                                  // coat
    const hw = y < 22 ? 7 + (y - 18) * 1.1 : 11 - (y - 22) * 0.06;
    for (let x = Math.round(15 - hw); x < Math.round(15 + hw); x++) {
      const v = (hash(x, y, 31) - 0.5) * 10 - (x === 15 ? 30 : 0);
      put(c, x, y, [coat[0] + v, coat[1] + v, coat[2] + v], 0, 95);
    }
  }
  for (let y = 21; y < 44; y++) for (const ax of [2, 25]) for (let x = ax; x < ax + 3; x++) put(c, x, y, [coat[0] - 18, coat[1] - 18, coat[2] - 18], 0, 95);
  rect(c, 2, 44, 3, 3, skin, 0, 40); rect(c, 25, 44, 3, 3, skin, 0, 40);   // hands
  rect(c, 8, 48, 6, 22, legs, 0, 30); rect(c, 16, 48, 6, 22, legs, 0, 30);
  rect(c, 6, 70, 8, 4, shoe, 0, 190); rect(c, 16, 70, 8, 4, shoe, 0, 190);
  dome(c, 5, 1.1);
  const sd = bake(c, 1.0);
  sd.frames = [{ x: 0, y: 0, w: 30, h: 74, ax: 15, ay: 0 }];
  return sd;
}

function makeCrate() {             // 26 x 24 wooden crate
  const c = canvas(26, 24);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 26; x++) {
    const frame = x < 3 || x > 22 || y < 3 || y > 20;
    const plank = !frame && (x - 3) % 5 === 0;
    const v = (hash(x, y >> 2, 51) - 0.5) * 18;
    put(c, x, y, plank ? [70, 48, 30] : [150 + v, 108 + v, 62 + v], frame ? 3 : (plank ? 0 : 1.5), 35);
  }
  const sd = bake(c, 1.0, -2);
  sd.frames = [{ x: 0, y: 0, w: 26, h: 24, ax: 13, ay: 0 }];
  return sd;
}

function makeBin() {               // 18 x 30 glossy metal bin (cylinder normals -> clear specular highlight)
  const c = canvas(18, 30);
  for (let y = 0; y < 30; y++) for (let x = 0; x < 18; x++) {
    if (y < 3 && (x < 1 || x > 16)) continue;
    const u = (x - 8.5) / 9, hgt = Math.sqrt(Math.max(0, 1 - u * u)) * 8;
    const band = y === 8 || y === 22 || y < 4;
    put(c, x, y, band ? [70, 84, 92] : [96, 116, 124], hgt + (band ? 0.8 : 0), 185);
  }
  const sd = bake(c, 1.0, 0);
  sd.frames = [{ x: 0, y: 0, w: 18, h: 30, ax: 9, ay: 0 }];
  return sd;
}

function makeNeon() {              // 52 x 26 "BAR" sign: dark plate + emissive tubes
  const c = canvas(52, 26);
  rect(c, 0, 0, 52, 26, [34, 34, 42], 1.5, 80, 6, 61);
  rect(c, 1, 1, 50, 24, [24, 24, 30], 0.5, 60);
  const font = { B: '11110100011000111110100011000111110', A: '01110100011000111111100011000110001', R: '11110100011000111110101001001010001' };
  const pink = [255, 70, 160];
  'BAR'.split('').forEach((ch, k) => {
    for (let j = 0; j < 7; j++) for (let i = 0; i < 5; i++) {
      if (font[ch][j * 5 + i] !== '1') continue;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const x = 7 + k * 13 + i * 2 + dx, y = 4 + j * 2 + dy;
        put(c, x, y, [255, 170, 210], 2.5, 150); glow(c, x, y, pink);
      }
    }
  });
  for (let x = 6; x < 46; x++) { put(c, x, 21, [170, 240, 255], 2.5, 150); glow(c, x, 21, [60, 220, 255]); }
  return bake(c, 1.0, 0);
}

function makeLedSign() {           // 4 frames of 44 x 12: chasing amber dots
  const c = canvas(44, 48);
  const frames = [];
  for (let f = 0; f < 4; f++) {
    const y0 = f * 12;
    rect(c, 0, y0, 44, 12, [28, 30, 34], 1.5, 120);
    rect(c, 1, y0 + 1, 42, 10, [14, 15, 18], 0.5, 160);
    for (let i = 0; i < 10; i++) {
      const on = (i + 4 - f) % 4 < 2;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 2; dx++) {
        const x = 3 + i * 4 + dx, y = y0 + 4 + dy;
        put(c, x, y, on ? [255, 200, 110] : [60, 44, 24], 1, 160);
        if (on) glow(c, x, y, [255, 150, 40]);
      }
    }
    frames.push({ x: 0, y: y0, w: 44, h: 12 });
  }
  const sd = bake(c, 1.0, 0);
  sd.frames = frames;
  return sd;
}

function makeAwning() {            // 84 x 18 striped awning (slanted: top edge protrudes less than the bottom)
  const c = canvas(84, 18);
  for (let y = 0; y < 18; y++) for (let x = 0; x < 84; x++) {
    if (y > 14 && ((x >> 2) & 1) && y > 15) continue;                 // scalloped valance
    const stripe = (x >> 3) & 1;
    put(c, x, y, stripe ? [196, 60, 54] : [226, 216, 196], y * 0.9, 30);
  }
  return bake(c, 1.0, 0);
}

function makeLampPost() {          // 11 x 104: iron post + lantern
  const c = canvas(11, 104);
  for (let y = 12; y < 104; y++) for (let x = 4; x < 7; x++) put(c, x, y, [44, 48, 54], x === 5 ? 3 : 1.5, 150);
  rect(c, 2, 98, 7, 6, [40, 44, 50], 2, 120);
  for (let y = 0; y < 12; y++) for (let x = 0; x < 11; x++) {
    const cap = y < 3, body = y >= 3 && y < 11 && x > 0 && x < 10;
    if (cap) { if (x >= 3 - y && x <= 7 + y) put(c, x, y, [40, 44, 50], 2, 140); }
    else if (body) { put(c, x, y, [255, 226, 170], 2, 200); glow(c, x, y, x === 1 || x === 9 || x === 5 ? [120, 80, 40] : [255, 196, 110]); }
    else if (y === 11) put(c, x, y, [40, 44, 50], 2, 140);
  }
  const sd = bake(c, 1.0, 0);
  sd.frames = [{ x: 0, y: 0, w: 11, h: 104, ax: 5.5, ay: 0 }];
  return sd;
}

function makeLantern() {           // 7 x 9 hanging lantern
  const c = canvas(7, 9);
  for (let y = 0; y < 9; y++) for (let x = 0; x < 7; x++) {
    if ((y === 0 || y === 8) && (x < 2 || x > 4)) continue;
    const frame = y < 2 || y > 6 || x === 0 || x === 6;
    put(c, x, y, frame ? [40, 40, 46] : [255, 236, 200], 1.5, 160);
    if (!frame) glow(c, x, y, [255, 214, 150]);
  }
  const sd = bake(c, 1.0, 0);
  sd.frames = [{ x: 0, y: 0, w: 7, h: 9, ax: 3.5, ay: 8 }];
  return sd;
}

function makeCar() {               // 96 x 46 small van seen from the side (road layer, caster 1)
  const c = canvas(96, 46);
  for (let y = 0; y < 38; y++) for (let x = 0; x < 96; x++) {
    const roof = y < 16;
    const x0 = roof ? 14 + Math.max(0, 6 - y) : 2, x1 = roof ? 80 - Math.max(0, 5 - y) : 94;
    if (x < x0 || x >= x1 || (y < 2 && roof && (x < x0 + 2 || x >= x1 - 2))) continue;
    const win = roof && y > 3 && y < 14 && x > 19 && x < 76 && x % 19 !== 0;
    put(c, x, y, win ? [16, 22, 34] : [58, 96, 128], 0, win ? 240 : 170);
  }
  for (const wx of [20, 72]) for (let y = 30; y < 46; y++) for (let x = wx - 8; x < wx + 8; x++) {
    const d = Math.hypot(x - wx + 0.5, y - 37.5);
    if (d < 8) put(c, x, y, d < 3.5 ? [120, 124, 130] : [20, 20, 24], 0, d < 3.5 ? 200 : 40);
  }
  rect(c, 2, 20, 3, 5, [255, 80, 60], 0, 200); glowRect(c, 2, 20, 3, 5, [255, 40, 30]);
  rect(c, 91, 21, 3, 4, [255, 250, 220], 0, 200); glowRect(c, 91, 21, 3, 4, [255, 240, 200]);
  dome(c, 4, 1.0);
  return bake(c, 1.0, 0);
}

function makeKerb() {              // 64 x 9 kerb stone face
  const c = canvas(64, 9);
  for (let y = 0; y < 9; y++) for (let x = 0; x < 64; x++) {
    const joint = x % 32 === 0;
    const v = (hash(x, y, 71) - 0.5) * 10;
    put(c, x, y, joint ? [60, 60, 66] : [136 + v - (y > 1 ? 30 : 0), 134 + v - (y > 1 ? 30 : 0), 136 + v - (y > 1 ? 30 : 0)], joint ? 0 : (y < 2 ? 3 - y : 1), 130);
  }
  return bake(c, 1.0, 1);
}

function makeLowWall() {           // 128 x 34 plaster wall with a cap (back layer of the empty lot)
  const c = canvas(128, 34);
  rect(c, 0, 4, 128, 30, [176, 160, 132], 1, 25, 14, 81);
  rect(c, 0, 0, 128, 4, [130, 96, 80], 3.5, 40, 10, 82);
  return bake(c, 1.0, 0);
}

function makeBackWall() {          // 88 x 200 alley end wall with a barred window and a pipe
  const c = canvas(88, 200);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 88; x++) {
    const yb = 199 - y, course = Math.floor(yb / 6), off = (course & 1) * 7;
    const mortar = yb % 6 === 0 || (x + off) % 14 === 0;
    const v = (hash(Math.floor((x + off) / 14), course, 91) - 0.5) * 36;
    if (mortar) put(c, x, y, [80, 76, 74], 0, 20); else put(c, x, y, [120 + v, 78 + v * 0.6, 66 + v * 0.5], 1.5, 45);
  }
  rect(c, 30, 96, 28, 34, [50, 40, 34], 4, 60);
  for (let y = 98; y < 128; y++) for (let x = 32; x < 56; x++) {
    const bar = (x - 32) % 6 === 5;
    put(c, x, y, bar ? [40, 40, 44] : [20, 26, 34], bar ? 2 : -1, bar ? 120 : 230);
    if (!bar) glow(c, x, y, [70, 110, 80]);
  }
  for (let y = 0; y < 200; y++) for (let x = 72; x < 77; x++) put(c, x, y, [70, 90, 84], 2 + (x === 74 ? 2.5 : x === 73 || x === 75 ? 1.8 : 0), 150);
  return bake(c, 1.0);
}

function makePole() {              // 14 x 240 foreground pole (drawn by stage E2's foreground pass)
  const c = canvas(14, 240);
  rect(c, 0, 0, 14, 240, [26, 28, 34], 0, 120);
  dome(c, 6, 1);
  return bake(c, 1.0, 0);
}

// ------------------------------------------------------------------------------------------------ scene

/**
 * Build the engine test scene.
 * @param {Object} engine  from createEngine
 * @returns {{anchors: Object<string, number[]>}} named WORLD points [X, Y, Z] that match drawn features
 *          (used by the dev entry to check engine.project)
 */
export function buildTestScene(engine) {
  const scene = engine.scene;
  engine.camera.x = 300;

  // ---- unlit distance: 6 planes from z = 4800 down to 176
  const far = [
    { name: 'far3', z: 4800, h: 96, body: [22, 26, 48], lit: 0.05, minH: 0.25, maxW: 46 },
    { name: 'far2', z: 2240, h: 88, body: [18, 22, 42], lit: 0.07, minH: 0.3, maxW: 34 },
    { name: 'far1', z: 1120, h: 110, body: [15, 18, 36], lit: 0.09, minH: 0.35, maxW: 30 },
    { name: 'mid3', z: 576, h: 132, body: [12, 14, 30], lit: 0.1, minH: 0.4, maxW: 34 },
    { name: 'mid2', z: 320, h: 150, body: [10, 11, 24], lit: 0.1, minH: 0.45, maxW: 40 },
    { name: 'mid1', z: 176, h: 186, body: [8, 9, 19], lit: 0.08, minH: 0.55, maxW: 52 },
  ];
  far.forEach((f, i) => {
    const layer = scene.addLayer({ name: f.name, z: f.z, lit: false });
    const sd = makeSkyline(384, f.h, 100 + i, f.body, f.lit, f.minH, f.maxW);
    for (let k = -2; k < 5; k++) layer.add(sd, { x: k * 384, y: 0, flipX: (k & 1) === 1, ax: (k & 1) === 1 ? 384 : 0 });
  });

  // ---- lit street layers
  const back = scene.addLayer({ name: 'back', z: 96 });
  const facade = scene.addLayer({ name: 'facade', z: 38.4 });
  const overhang = scene.addLayer({ name: 'overhang', z: 25.6 });
  const props = scene.addLayer({ name: 'props', z: 16 });
  const play = scene.addLayer({ name: 'play', z: 0 });
  const hang = scene.addLayer({ name: 'hang', z: -8 });
  const kerb = scene.addLayer({ name: 'kerb', z: -16 });
  const road = scene.addLayer({ name: 'road', z: -72 });
  const fg1 = scene.addLayer({ name: 'fg1', z: -144 });

  // facades (facade px; world X = 1.1 u): A = u 40..400, alley gap u 400..496, B = u 496..1136
  facade.add(makeFacade(360, 178, 7, 'brick'), { x: 40, y: 0 });
  facade.add(makeFacade(640, 252, 9, 'plaster'), { x: 496, y: 0 });
  const neonDriver = scene.flicker({ type: 'neon', seed: 3 });
  facade.add(makeNeon(), { x: 192, y: 112, order: 1, driver: neonDriver });
  const led = facade.add(makeLedSign(), { x: 600, y: 96, order: 1 });
  overhang.add(makeAwning(), { x: 560, y: 70, caster: 2 });

  // alley end wall + low wall of the empty lot (back px; world X = 1.25 u)
  back.add(makeBackWall(), { x: 351, y: 0 });
  const lowWall = makeLowWall();
  for (let k = 0; k < 5; k++) back.add(lowWall, { x: 36 - (k + 1) * 128, y: 0 });

  // props and people
  props.add(makeBin(), { x: 150 * P(16), y: 0 });
  const hero = play.add(makeCharacter([206, 164, 52]), { x: 232, y: 0, caster: 0 });
  play.add(makeCrate(), { x: 318, y: 0, caster: 0 });
  const walker = play.add(makeCharacter([70, 130, 150]), { x: 672, y: 0, caster: 0, flipX: true });
  const kerbSd = makeKerb();
  for (let k = -12; k < 26; k++) kerb.add(kerbSd, { x: k * 64, y: -6 * P(-16) - 1 });
  kerb.add(makeLampPost(), { x: 210 * P(-16), y: 0 });
  road.add(makeCar(), { x: 40 * P(-72), y: -6 * P(-72), caster: 1 });
  fg1.add(makePole(), { x: 430 * P(-144), y: 0 });
  const lantern = hang.add(makeLantern(), { x: 0, y: 0 });

  // ---- grounds and walls
  const brick = makeBrickTile();
  scene.addGround({ x0: -30000, x1: 30000, z0: 96, z1: 4800, tex: makeGroundTile('floor'), tileW: 8, tileD: 8, lit: false, reflective: false });
  scene.addGround({ x0: -2000, x1: 44, z0: 38.4, z1: 96, tex: makeGroundTile('dirt'), tileW: 32, tileD: 32, gloss: 0.8, puddles: 0.6, seed: 4 });
  scene.addGround({ x0: 440, x1: 545.6, z0: 38.4, z1: 96, tex: makeGroundTile('cobble'), tileW: 32, tileD: 32, gloss: 0.8, puddles: 0.45, seed: 9 });
  scene.addWall({ x: 440, z0: 38.4, z1: 96, y0: 0, y1: 250, tex: brick, facing: 1, gloss: 1 });
  scene.addWall({ x: 545.6, z0: 38.4, z1: 96, y0: 0, y1: 250, tex: brick, facing: -1, gloss: 1 });
  scene.addGround({ x0: -2000, x1: 3000, z0: -16, z1: 38.4, tex: makeGroundTile('paving'), tileW: 32, tileD: 32, gloss: 0.9, puddles: 0.5, seed: 2 });
  scene.addGround({ x0: -2000, x1: 3000, z0: -128, z1: -16, y: -6, tex: makeGroundTile('asphalt'), tileW: 64, tileD: 64, gloss: 0.9, puddles: 0.55, seed: 6 });

  // ---- lights
  // warm street lamp in front of the wall: the hero's shadow falls on the pavement and climbs the facade
  scene.addLight({ type: 'spot', x: 210, y: 92, z: -14, dirX: 0.15, dirY: -0.8, dirZ: 0.55, angle: 1.2, softness: 0.6,
    color: [1.0, 0.7, 0.4], intensity: 2.4, radius: 280, size: 4, volumetric: 1 });
  // neon tube just in front of the wall, flickering together with the sign sprite
  scene.addLight({ type: 'tube', x: 200 * 1.1, y: 125 * 1.1, z: 33, x2: 240 * 1.1, y2: 125 * 1.1, z2: 33,
    color: [1.0, 0.16, 0.5], intensity: 1.8, radius: 120, size: 5, driver: neonDriver, volumetric: 0.5 });
  // cyan light BEHIND the gameplay plane: rim light on the hero, his shadow thrown towards the camera
  scene.addLight({ x: 286, y: 44, z: 24, color: [0.15, 0.75, 1.0], intensity: 1.6, radius: 130, size: 5 });
  // small green light inside the alley
  scene.addLight({ x: 500, y: 96, z: 78, color: [0.35, 1.0, 0.55], intensity: 1.5, radius: 140, size: 6 });
  // swinging lantern: dynamic shadows of the second character
  const swing = scene.addLight({ x: 640, y: 70, z: -8, color: [1.0, 0.86, 0.62], intensity: 1.7, radius: 180, size: 3, volumetric: 0.6 });

  scene.onUpdate((t) => {
    led.frame = Math.floor(t * 6) % 4;
    const a = 0.75 * Math.sin(t * 1.7);
    swing.x = 640 + 46 * Math.sin(a);
    swing.y = 112 - 46 * Math.cos(a);
    lantern.x = swing.x * P(-8);
    lantern.y = (swing.y + 4) * P(-8);
    lantern.rot = a;
    walker.y = Math.abs(Math.sin(t * 3)) * 1.5;
  });

  return {
    hero,
    anchors: {
      heroFeet: [232, 0, 0], heroHead: [232, 74, 0],
      lamp: [210, 92, -14],
      neonLeft: [192 * 1.1, 112 * 1.1, 38.4], neonTopRight: [244 * 1.1, 138 * 1.1, 38.4],
      alleyBackLeft: [351 * 1.25, 0, 96], alleyBackTopRight: [439 * 1.25, 250, 96],
      facadeATop: [400 * 1.1, 178 * 1.1, 38.4],
      kerbEdge: [300, 0, -16], roadNear: [300, -6, -128],
    },
  };
}
