// AZAHAR art - the DRESSING of the shop rooms: everything that fills a room of the interiors kit to the brim, drawn
// as flat cards (one texel = one world px, a person is 74 px) to be stacked at many depths by src/life/dress.js.
//
//   makeDressSheet(seed) -> { sd, f, size }   one atlas; f[name] = a frame index, or an array of frames (animation /
//                                             variants). Anchors: standing things bottom-centre, hanging things
//                                             top-centre (ay = h), wall things bottom-centre.
//
// Shelves crammed with bottles, goods, cans, jars, parts, manga or medicine; a drinks fridge and a vending machine
// lit from inside; stacked boxes and crates; posters and stickers in Japanese and in the invented glyphs; neon signs;
// cables with bulbs; red paper lanterns; plants; a ceiling fan (4 frames) and a wall fan; a CRT and a flat screen
// with moving pictures; a fish tank with fish and bubbles; strip curtains and a noren; counter clutter (taps, a till,
// glasses, bottles, ramen bowls, condiments, a menu stand, an ashtray); a stock pot on a burner (flame frames);
// rubbish; a pile of baskets, a magazine rack; a claw machine with its claw and chaser lights; a pachinko machine;
// a wall clock with hands; ducts. All original, deterministic (seeded), lit by the scene (emissive where it glows).

import { createSpriteData } from '../spritedata.js';
import { FONT_TINY, FONT_SMALL, FONT_BOLD, layoutText, measureText, toGlyphs } from '../font.js';

// ------------------------------------------------------------------------------------------------- helpers
function rng(seed) {
  let a = seed | 0;
  const r = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = (a0, a1) => a0 + Math.floor(r() * (a1 - a0 + 1));
  r.pick = (arr) => arr[Math.floor(r() * arr.length) % arr.length];
  r.chance = (p) => r() < p;
  return r;
}
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** A canvas with y UP (y = 0 is the bottom row): albedo, emissive, gloss. */
function canvas(w, h) {
  const alb = new Uint8ClampedArray(w * h * 4), emi = new Uint8ClampedArray(w * h * 4), gl = new Uint8Array(w * h);
  const c = {
    w, h, alb, emi, gl,
    px(x, y, col, e, g = 40) {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= w || y >= h || !col) return;
      const j = (h - 1 - y) * w + x, i = j * 4;
      alb[i] = col[0]; alb[i + 1] = col[1]; alb[i + 2] = col[2]; alb[i + 3] = 255;
      if (e) { emi[i] = e[0]; emi[i + 1] = e[1]; emi[i + 2] = e[2]; } else { emi[i] = emi[i + 1] = emi[i + 2] = 0; }
      gl[j] = g;
    },
    erase(x, y) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= w || y >= h) return; const i = ((h - 1 - y) * w + x) * 4; alb[i] = alb[i + 1] = alb[i + 2] = alb[i + 3] = 0; emi[i] = emi[i + 1] = emi[i + 2] = 0; },
    has(x, y) { return x >= 0 && y >= 0 && x < w && y < h && alb[((h - 1 - y) * w + x) * 4 + 3] > 0; },
    rect(x0, y0, x1, y1, col, e, g) { for (let y = Math.ceil(y0); y < y1; y++) for (let x = Math.ceil(x0); x < x1; x++) c.px(x, y, col, e, g); },
    frame(x0, y0, x1, y1, col, e, g) { for (let x = x0; x < x1; x++) { c.px(x, y0, col, e, g); c.px(x, y1 - 1, col, e, g); } for (let y = y0; y < y1; y++) { c.px(x0, y, col, e, g); c.px(x1 - 1, y, col, e, g); } },
    disc(cx, cy, r, col, e, g) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) c.px(x, y, col, e, g); },
    ellipse(cx, cy, rx, ry, col, e, g) { for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) c.px(x, y, col, e, g); },
    line(x0, y0, x1, y1, col, e, g) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) c.px(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, col, e, g); },
    /** text whose capitals start at row `top` (y up: the text goes DOWN from there); centred on x when centre */
    text(str, x, top, col, e, font = FONT_SMALL, o = {}) {
      if (o.centre) x -= Math.round(measureText(str, font).w / 2);
      layoutText(str, font, 0, 0, { vertical: !!o.vertical, align: o.vertical ? 'center' : 'left' }, (gq, gx, gy) => {
        for (let yy = 0; yy < gq.rows.length; yy++) for (let xx = 0; xx < gq.w; xx++) if ((gq.rows[yy] >> xx) & 1) c.px(x + gx + xx, top - (gy + gq.y0 + yy), col, e, 70);
      });
    },
  };
  return c;
}

const DARK = [24, 24, 28], METAL = [70, 74, 84], METAL_L = [138, 144, 154], CHROME = [196, 202, 210], WHITE = [226, 226, 220];
const WOOD = [92, 60, 38], WOOD_L = [132, 92, 58], CARD = [158, 116, 70], CARD_D = [118, 84, 50], TAPE = [204, 176, 120];
const VIVID = [[220, 60, 60], [240, 170, 40], [60, 170, 90], [60, 110, 210], [230, 90, 160], [250, 220, 70], [90, 200, 210], [150, 90, 200],
  [240, 240, 236], [255, 130, 40], [40, 150, 120], [200, 40, 90]];
const GLASS = [[150, 90, 30], [60, 120, 60], [190, 200, 190], [120, 40, 40], [60, 80, 120], [200, 150, 60]];
const NEON = { pink: [255, 60, 170], cyan: [60, 230, 255], amber: [255, 170, 40], green: [70, 255, 130], red: [255, 50, 50], violet: [170, 90, 255], white: [235, 240, 255] };

// ------------------------------------------------------------------------------------------------- items
function bottle(c, x, y, h, col, r, glow = 0) {
  const neck = Math.max(3, Math.round(h * 0.32));
  const e = glow ? mul(col, glow) : null;
  c.rect(x, y, x + 3, y + h - neck, col, e, 210);
  c.rect(x + 1, y + h - neck, x + 2, y + h, mul(col, 0.8), e, 210);
  c.px(x + 1, y + h, DARK);
  const lab = r.pick(VIVID);
  c.rect(x, y + 2, x + 3, y + 4, lab, null, 60);
  c.px(x, y + h - neck - 1, mix(col, [255, 255, 255], 0.6), null, 255);         // a highlight on the shoulder
}
function box(c, x, y, w, h, col, r) {
  c.rect(x, y, x + w, y + h, col, null, 50);
  for (let xx = x; xx < x + w; xx++) c.px(xx, y + h - 1, mix(col, [255, 255, 255], 0.25));
  for (let yy = y; yy < y + h; yy++) c.px(x + w - 1, yy, mul(col, 0.7));
  if (w >= 4 && h >= 5) { c.rect(x + 1, y + 1, x + w - 1, y + 3, WHITE); c.px(x + 1 + r.int(0, w - 3), y + 2, r.pick(VIVID)); }
}

/** A shelving unit crammed full. kind: bottles | goods | cans | jars | parts | manga | meds */
function shelf(w, h, seed, kind, o = {}) {
  const r = rng(seed), c = canvas(w, h);
  const step = o.step || (kind === 'bottles' ? 17 : kind === 'manga' ? 13 : 14);
  if (o.back) c.rect(1, 0, w - 1, h - 2, o.back, null, o.backGloss || 30);
  for (let y = 0; y < h; y++) { c.px(0, y, METAL); c.px(1, y, METAL_L); c.px(w - 2, y, METAL); c.px(w - 1, y, mul(METAL, 0.7)); }
  const led = o.led ? NEON[o.led] : null;
  for (let sy = 2; sy + step <= h; sy += step) {
    c.rect(0, sy - 2, w, sy, METAL_L, null, 90); for (let x = 0; x < w; x++) c.px(x, sy - 2, mul(METAL, 0.6));
    if (led) for (let x = 2; x < w - 2; x++) c.px(x, sy - 3, mix(led, [255, 255, 255], 0.3), x % 2 ? led : mul(led, 0.6));
    for (let x = 3; x < w - 4; x += 9 + r.int(0, 3)) c.px(x, sy - 1, [250, 230, 90]);       // price tags
    let x = 2;
    while (x < w - 4) {
      const room = step - 3;
      if (kind === 'bottles') { const bh = r.int(Math.round(room * 0.6), room); bottle(c, x, sy, bh, r.pick(GLASS), r, o.glow || 0); x += 4 + (r.chance(0.2) ? 1 : 0); }
      else if (kind === 'goods') { const bw = r.int(4, 8), bh = r.int(Math.round(room * 0.45), room); if (x + bw > w - 2) break; box(c, x, sy, bw, bh, r.pick(VIVID), r); x += bw + (r.chance(0.3) ? 1 : 0); }
      else if (kind === 'cans') { const col = r.pick(VIVID); for (let k = 0; k < 2 && x < w - 5; k++, x += 4) { c.rect(x, sy, x + 3, sy + 5, col, null, 160); c.px(x + 1, sy + 4, CHROME, null, 220); c.rect(x, sy + 1, x + 3, sy + 2, WHITE); } x += 1; }
      else if (kind === 'jars') { const col = r.pick(VIVID); c.rect(x, sy, x + 5, sy + 6, mix(col, [40, 30, 20], 0.4), null, 200); c.rect(x, sy + 6, x + 5, sy + 8, r.pick([[200, 40, 40], [230, 200, 60], [40, 40, 40]])); c.px(x + 1, sy + 4, [230, 230, 230], null, 255); x += 6; }
      else if (kind === 'parts') { const col = r.pick([[200, 60, 40], [60, 90, 180], [230, 190, 40], [60, 60, 66]]); c.rect(x, sy, x + 8, sy + 5, col, null, 60); for (let k = 0; k < 4; k++) c.px(x + 1 + r.int(0, 5), sy + 4 + (k & 1), r.pick([METAL_L, CHROME, [200, 150, 60]])); c.rect(x + 2, sy + 1, x + 6, sy + 2, WHITE); x += 9; }
      else if (kind === 'manga') { const bh = r.int(room - 4, room); const col = r.pick(VIVID); c.rect(x, sy, x + 2, sy + bh, col, null, 30); c.px(x, sy + bh - 2, DARK); c.px(x + 1, sy + 2, WHITE); x += 2; if (r.chance(0.08)) x += 3; }
      else if (kind === 'meds') { const bw = r.int(5, 7), bh = r.int(4, 7); if (x + bw > w - 2) break; c.rect(x, sy, x + bw, sy + bh, WHITE, null, 40); c.rect(x, sy + bh - 2, x + bw, sy + bh - 1, r.pick(VIVID)); x += bw + 1; }
      else break;
    }
  }
  c.rect(0, h - 2, w, h, METAL);
  return c;
}

/** A drinks fridge lit from inside (two glass doors). */
function fridge(w, h, seed, tint = [70, 110, 130]) {
  const r = rng(seed), c = canvas(w, h);
  c.rect(0, 0, w, h, METAL_L, null, 120);
  c.rect(0, 0, w, 5, DARK); for (let x = 1; x < w - 1; x += 2) c.px(x, 2, METAL);
  c.rect(1, h - 9, w - 1, h - 1, [30, 34, 40]);
  c.text(toGlyphs('COLD'), w >> 1, h - 2, NEON.cyan, NEON.cyan, FONT_SMALL, { centre: true });
  const half = (w - 3) >> 1;
  for (let d = 0; d < 2; d++) {
    const x0 = 1 + d * (half + 1), x1 = x0 + half;
    c.rect(x0, 6, x1, h - 10, tint, mul(tint, 0.55), 230);
    for (let sy = 8; sy < h - 14; sy += 11) {
      c.rect(x0 + 1, sy - 1, x1 - 1, sy, [200, 220, 230], [90, 110, 120], 200);
      for (let x = x0 + 2; x < x1 - 2; x += 3) { const col = r.pick(VIVID); c.rect(x, sy, x + 2, sy + r.int(6, 9), col, mul(col, 0.35), 180); }
    }
    c.frame(x0, 6, x1, h - 10, [60, 64, 72], null, 120);
    c.rect(d ? x0 + 1 : x1 - 2, 22, d ? x0 + 2 : x1 - 1, 40, CHROME, null, 240);
    c.line(x0 + 2, h - 14, x0 + 6, h - 22, [230, 240, 245], [40, 50, 55], 255);    // a streak on the glass
  }
  return c;
}

/** A vending machine with its lit front. */
function vending(w, h, seed, body = [200, 40, 50]) {
  const r = rng(seed), c = canvas(w, h);
  c.rect(0, 0, w, h, body, null, 110);
  c.rect(2, h - 30, w - 10, h - 3, [210, 225, 230], [110, 120, 125], 230);
  for (let row = 0; row < 3; row++) for (let x = 4; x < w - 13; x += 4) {
    const col = r.pick(VIVID), y = h - 10 - row * 8;
    c.rect(x, y, x + 3, y + 6, col, mul(col, 0.3), 160);
    c.px(x + 1, y - 2, row === 1 ? NEON.red : NEON.green, row === 1 ? NEON.red : NEON.green);
  }
  c.rect(w - 9, h - 30, w - 3, h - 10, [30, 30, 36]); c.rect(w - 8, h - 14, w - 4, h - 12, NEON.green, NEON.green);
  for (let y = h - 26; y < h - 16; y += 2) c.px(w - 6, y, [180, 180, 60], [120, 120, 30]);
  c.rect(3, 4, w - 3, 12, [20, 20, 24]); c.rect(4, 5, w - 4, 7, [60, 60, 66]);
  c.text('ドリンク', (w - 7) >> 1, 20, WHITE, [160, 160, 160], FONT_SMALL, { centre: true });
  return c;
}

/** Cardboard boxes stacked (2..4), taped and labelled. */
function boxes(seed) {
  const r = rng(seed), n = r.int(2, 4), w = 34, h = 44, c = canvas(w, h);
  let y = 0, x = r.int(0, 3);
  for (let i = 0; i < n && y < h - 8; i++) {
    const bw = r.int(16, Math.min(30, w - x)), bh = Math.min(h - y, r.int(9, 15));
    const col = r.chance(0.8) ? CARD : [180, 180, 170];
    c.rect(x, y, x + bw, y + bh, col, null, 30);
    for (let xx = x; xx < x + bw; xx++) c.px(xx, y + bh - 1, mix(col, [255, 240, 200], 0.2));
    for (let yy = y; yy < y + bh; yy++) c.px(x + bw - 1, yy, CARD_D);
    c.rect(x + (bw >> 1) - 1, y, x + (bw >> 1) + 1, y + bh, TAPE, null, 120);
    if (r.chance(0.6)) { c.rect(x + 2, y + 2, x + 8, y + 6, WHITE); c.px(x + 3, y + 4, DARK); c.px(x + 5, y + 4, DARK); c.px(x + 6, y + 3, [200, 40, 40]); }
    if (r.chance(0.4)) { c.px(x + bw - 4, y + bh - 3, DARK); c.px(x + bw - 5, y + bh - 4, DARK); c.px(x + bw - 3, y + bh - 4, DARK); c.px(x + bw - 4, y + bh - 5, DARK); }
    y += bh; x = Math.max(0, Math.min(w - 16, x + r.int(-4, 5)));
  }
  return c;
}

/** A plastic crate with empty bottles sticking out. */
function crate(seed) {
  const r = rng(seed), c = canvas(24, 20), col = r.pick([[200, 50, 40], [40, 90, 170], [230, 190, 40], [50, 130, 70]]);
  for (let k = 0; k < 6; k++) bottle(c, 2 + k * 3.5, 6, 13, r.pick(GLASS), r);
  c.rect(0, 0, 24, 11, col, null, 90);
  for (let x = 2; x < 22; x += 4) c.rect(x, 3, x + 2, 9, mul(col, 0.6));
  c.rect(0, 10, 24, 11, mix(col, [255, 255, 255], 0.3));
  return c;
}

/** A poster: motif + Japanese text (or glyphs), tape at the corners, sometimes a torn corner. */
function poster(w, h, seed, o) {
  const r = rng(seed), c = canvas(w, h);
  const bg = o.bg, fg = o.fg, e = o.lit ? mul(bg, 0.25) : null;
  c.rect(0, 0, w, h, bg, e, 20);
  c.frame(0, 0, w, h, mul(bg, 0.7));
  const cx = w >> 1, cy = Math.round(h * 0.62), R = Math.min(w, h) * 0.3;
  const m = o.motif;
  if (m === 'sun') { c.disc(cx, cy, R, fg); for (let y = 2; y < h * 0.42; y += 3) c.rect(2, y, w - 2, y + 1, mix(bg, fg, 0.4)); }
  else if (m === 'face') { c.ellipse(cx, cy, R * 0.7, R, fg); c.rect(cx - R * 0.7, cy + 1, cx + R * 0.8, cy + 3, NEON.cyan, o.lit ? NEON.cyan : null); c.rect(cx - 2, cy - R - 3, cx + 2, cy - R + 1, fg); }
  else if (m === 'cat') { c.disc(cx, cy, R, fg); c.line(cx - R, cy + 1, cx - R + 1, cy + R + 3, fg); c.line(cx - R + 1, cy + R + 3, cx - 2, cy + R - 1, fg); c.line(cx + R, cy + 1, cx + R - 1, cy + R + 3, fg); c.line(cx + R - 1, cy + R + 3, cx + 2, cy + R - 1, fg); c.px(cx - 3, cy + 1, bg); c.px(cx + 3, cy + 1, bg); }
  else if (m === 'bowl') { c.ellipse(cx, cy - 2, R, R * 0.55, fg); c.rect(cx - R, cy - 2, cx + R + 1, cy, bg); for (let k = -1; k <= 1; k++) for (let y = 0; y < 6; y++) c.px(cx + k * 4 + Math.round(Math.sin(y * 1.3 + k)), cy + 2 + y, fg); }
  else if (m === 'robot') { c.rect(cx - R * 0.8, cy - R * 0.7, cx + R * 0.8, cy + R * 0.7, fg); c.rect(cx - R * 0.5, cy, cx - R * 0.1, cy + 2, NEON.red, o.lit ? NEON.red : null); c.rect(cx + R * 0.1, cy, cx + R * 0.5, cy + 2, NEON.red, o.lit ? NEON.red : null); c.line(cx, cy + R * 0.7, cx, cy + R + 2, fg); }
  else if (m === 'wave') { for (let x = 1; x < w - 1; x++) for (let k = 0; k < 3; k++) c.px(x, Math.round(cy - 4 + k * 4 + Math.sin(x * 0.5 + k) * 2), mix(fg, bg, k * 0.3)); }
  else if (m === 'bolt') { c.line(cx + 3, cy + R, cx - 2, cy, fg); c.line(cx - 2, cy, cx + 2, cy, fg); c.line(cx + 2, cy, cx - 3, cy - R, fg); }
  if (o.text) {
    const font = o.big ? FONT_BOLD : FONT_SMALL;
    if (o.vertical) c.text(o.text, w - 6, h - 3, fg, o.lit ? mul(fg, 0.4) : null, font, { vertical: true });
    else c.text(o.text, cx, Math.round(h * 0.3), fg, o.lit ? mul(fg, 0.4) : null, font, { centre: true });
  }
  if (o.sub) c.text(o.sub, cx, 6, mix(fg, bg, 0.3), null, FONT_SMALL, { centre: true });
  c.px(0, h - 1, TAPE); c.px(1, h - 1, TAPE); c.px(w - 1, h - 1, TAPE); c.px(w - 2, h - 1, TAPE);
  if (r.chance(0.4)) for (let k = 0; k < 4; k++) for (let j = 0; j <= k; j++) c.erase(w - 1 - j, k);
  return c;
}

/** A cluster of stickers. */
function stickers(seed, w = 22, h = 18) {
  const r = rng(seed), c = canvas(w, h);
  for (let k = 0; k < 9; k++) {
    const sw = r.int(3, 7), sh = r.int(3, 5), x = r.int(0, w - sw), y = r.int(0, h - sh), col = r.pick(VIVID);
    c.rect(x, y, x + sw, y + sh, col, null, 120);
    c.px(x + 1, y + 1, r.chance(0.5) ? WHITE : DARK);
  }
  return c;
}

/** A neon sign on a dark board (one colour). */
function neonSign(text, col, font = FONT_BOLD, vertical = false) {
  const m = measureText(text, font);
  const w = vertical ? font.cap + 10 : m.w + 8, h = vertical ? text.length * (font.cap + 3) + 6 : font.cap + 8;
  const c = canvas(w, h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) c.px(x, y, [18, 16, 22], null, 120);
  c.px(2, h - 3, METAL_L); c.px(w - 3, h - 3, METAL_L);
  if (vertical) c.text(text, w >> 1, h - 4, mix(col, [255, 255, 255], 0.4), col, font, { vertical: true });
  else c.text(text, 4, h - 4, mix(col, [255, 255, 255], 0.4), col, font);
  return c;
}

/** Cables slung across the ceiling, with drops and a bare bulb (anchor top-left). */
function cables(w, seed) {
  const r = rng(seed), h = 30, c = canvas(w, h);
  for (let k = 0; k < 3; k++) {
    const sag = r.int(4, 14), y0 = h - 1 - k;
    for (let x = 0; x < w; x++) { const t = x / (w - 1); c.px(x, Math.round(y0 - sag * 4 * t * (1 - t)), k === 1 ? [40, 30, 30] : [20, 20, 24]); }
  }
  for (let k = 0; k < 2; k++) {
    const x = r.int(6, w - 7), len = r.int(8, 22);
    for (let y = h - 1; y > h - 1 - len; y--) c.px(x, y, [22, 22, 26]);
    if (k === 0) { c.disc(x + 0.5, h - 1 - len - 1, 1.6, [255, 220, 150], [255, 200, 120], 200); }
    else c.rect(x - 1, h - 1 - len - 2, x + 2, h - 1 - len, METAL);
  }
  return c;
}

/** A red paper lantern with two kana (anchor top-centre). */
function lantern(seed, text = 'ラー', col = [205, 40, 30]) {
  const c = canvas(13, 24);
  for (let y = 19; y < 24; y++) c.px(6, y, DARK);
  c.ellipse(6.5, 10, 6, 9, col, mul(col, 0.55), 40);
  c.rect(1, 18, 12, 20, DARK); c.rect(1, 0, 12, 2, DARK);
  for (let y = 3; y < 18; y += 3) for (let x = 1; x < 12; x++) if (c.has(x, y)) c.px(x, y, mul(col, 0.8), mul(col, 0.42), 40);
  c.text(text, 6, 16, DARK, null, FONT_SMALL, { vertical: true });
  return c;
}

/** Plants: a pot with big leaves, a hanging pot with vines (anchor top), a tall one. */
function plant(seed, kind = 'pot') {
  const r = rng(seed), hang = kind === 'hang', tall = kind === 'tall';
  const w = tall ? 30 : 26, h = tall ? 56 : hang ? 40 : 30, c = canvas(w, h);
  const GREENS = [[40, 110, 50], [60, 140, 60], [30, 90, 50], [90, 160, 70]];
  const potY = hang ? h - 9 : 0;
  const potCol = r.pick([[170, 90, 60], [200, 200, 196], [60, 60, 70], [40, 110, 120]]);
  if (hang) { for (let y = h - 1; y >= h - 4; y--) c.px(w >> 1, y, DARK); }
  c.rect((w >> 1) - 5, potY, (w >> 1) + 5, potY + 7, potCol, null, 60); c.rect((w >> 1) - 6, potY + 6, (w >> 1) + 6, potY + 8, mix(potCol, [255, 255, 255], 0.2));
  const n = tall ? 14 : 11;
  for (let k = 0; k < n; k++) {
    const g = r.pick(GREENS);
    if (hang) {
      let x = (w >> 1) + r.int(-6, 6), y = potY;
      const len = r.int(8, 30);
      for (let i = 0; i < len; i++) { c.px(x, y, g); if (i % 3 === 0) c.px(x + (i % 6 ? 1 : -1), y, mix(g, [200, 255, 150], 0.3)); y--; x += Math.round(Math.sin(i * 0.4 + k) * 0.6); }
    } else {
      const a = -Math.PI / 2 + (r() - 0.5) * 2.4, len = tall ? r.int(14, 34) : r.int(8, 18);
      let x = w / 2, y = potY + 7;
      for (let i = 0; i < len; i++) { x += Math.cos(a + i * 0.04) * 0.9 * (a < -Math.PI / 2 ? 1 : 1); y -= Math.sin(a) * 0.9; c.px(x, y, mul(g, 0.8)); }
      c.ellipse(x, y, 2.5 + r() * 2, 1.5 + r(), g); c.px(x - 1, y + 1, mix(g, [220, 255, 160], 0.35));
    }
  }
  return c;
}

/** Ceiling fan seen from the front, slightly from below: 4 frames of the blades turning (anchor top-centre). */
function ceilingFan(k) {
  const w = 40, h = 14, c = canvas(w, h), cx = 19.5, cy = 3;
  for (let y = cy + 2; y < h; y++) c.px(19, y, METAL); c.px(20, h - 1, METAL);
  for (let b = 0; b < 4; b++) {
    const a = (k / 4) * (Math.PI / 2) + b * Math.PI / 2, ex = cx + Math.cos(a) * 18, ey = cy + Math.sin(a) * 2.2;
    c.line(cx, cy, ex, ey, [80, 60, 44]); c.line(cx, cy + 1, ex, ey + 1, [58, 42, 30]);
  }
  c.rect(17, 1, 23, 6, METAL_L, null, 150); c.rect(18, 0, 22, 1, [255, 220, 160], [200, 160, 100]);
  return c;
}

/** A CRT television casing; the picture is a separate sprite (screenFrames). */
function crt() {
  const c = canvas(30, 24);
  c.rect(0, 0, 30, 24, [50, 50, 56], null, 80); c.rect(1, 1, 29, 23, [64, 64, 72]);
  c.rect(3, 3, 24, 21, [14, 16, 18], null, 200);
  for (let y = 5; y < 19; y += 3) c.px(26, y, [30, 30, 36]); c.disc(26.5, 20, 1, METAL_L); c.disc(26.5, 4, 0.8, NEON.red, NEON.red);
  return c;
}
/** Pictures for a 19 x 16 screen: static, colour bars, a face talking, a baseball game, a cartoon cat, the news. */
function screenFrames(w = 19, h = 16) {
  const out = [];
  const add = (fn) => { const c = canvas(w, h); fn(c); out.push(c); };
  const scan = (c) => { for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x++) if (c.has(x, y)) { const i = ((h - 1 - y) * w + x) * 4; c.emi[i] *= 0.75; c.emi[i + 1] *= 0.75; c.emi[i + 2] *= 0.75; } };
  const fill = (c, col) => c.rect(0, 0, w, h, col, mul(col, 0.5), 220);
  for (let k = 0; k < 2; k++) add((c) => { const r = rng(91 + k); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = 40 + r() * 200; c.px(x, y, [v, v, v], [v * 0.5, v * 0.5, v * 0.5], 220); } });
  add((c) => { const B = [[230, 230, 230], [230, 220, 40], [40, 220, 220], [40, 220, 40], [220, 40, 220], [220, 40, 40], [40, 40, 220]]; for (let x = 0; x < w; x++) for (let y = 4; y < h; y++) { const col = B[Math.floor(x / w * 7)]; c.px(x, y, col, mul(col, 0.5), 220); } c.rect(0, 0, w, 4, [20, 20, 30], [10, 10, 16]); scan(c); });
  for (let k = 0; k < 2; k++) add((c) => { fill(c, [40, 70, 140]); c.ellipse(9.5, 7, 4, 5, [220, 170, 130], [110, 85, 65]); c.rect(4, 0, 15, 3, [60, 60, 70], [30, 30, 35]); c.rect(7, 9, 12, 11, [30, 20, 20], [15, 10, 10]); c.rect(8, 4, 11, 4 + (k ? 2 : 1), [120, 40, 40], [60, 20, 20]); c.rect(0, 0, w, 2, [230, 200, 40], [115, 100, 20]); scan(c); });
  for (let k = 0; k < 2; k++) add((c) => { fill(c, [40, 130, 60]); for (let y = 0; y < 7; y++) c.px(9 - y + 1, y + 1, [200, 160, 110], [100, 80, 55]); for (let y = 0; y < 7; y++) c.px(10 + y, y + 1, [200, 160, 110], [100, 80, 55]); c.px(3 + k * 6, 6 + k, WHITE, WHITE); c.rect(0, h - 3, w, h, [20, 20, 30], [10, 10, 16]); c.px(2, h - 2, NEON.amber, NEON.amber); c.px(4, h - 2, NEON.amber, NEON.amber); scan(c); });
  for (let k = 0; k < 2; k++) add((c) => { fill(c, [240, 160, 200]); c.disc(9.5 + k, 7, 4.5, [250, 250, 245], [125, 125, 120]); c.px(8 + k, 8, DARK); c.px(11 + k, 8, DARK); c.line(6 + k, 10, 7 + k, 13, [250, 250, 245]); c.line(13 + k, 10, 12 + k, 13, [250, 250, 245]); c.rect(8 + k, 5, 11 + k, 6, [230, 80, 100], [115, 40, 50]); scan(c); });
  add((c) => { fill(c, [30, 40, 70]); c.rect(0, 0, w, 4, [200, 30, 40], [100, 15, 20]); c.text('ニュース', 1, 3, WHITE, WHITE, FONT_SMALL); c.rect(2, 7, 9, 13, [160, 170, 190], [80, 85, 95]); c.rect(11, 11, 17, 12, [200, 200, 210], [100, 100, 105]); c.rect(11, 8, 15, 9, [200, 200, 210], [100, 100, 105]); scan(c); });
  return out;
}

/** A fish tank on its cabinet (the fish and the bubbles are separate sprites). */
function fishTank(seed, w = 44, h = 44) {
  const r = rng(seed), c = canvas(w, h);
  c.rect(0, 0, w, 16, WOOD, null, 60); c.rect(1, 1, w - 1, 15, WOOD_L); c.rect(w / 2 - 1, 2, w / 2 + 1, 14, WOOD); c.px(w / 2 - 3, 8, CHROME); c.px(w / 2 + 2, 8, CHROME);
  const t0 = 16, t1 = h - 3;
  c.rect(0, t0, w, t1, [30, 90, 120], [14, 52, 72], 240);
  for (let y = t0; y < t1; y++) { c.px(0, y, [170, 200, 210], null, 255); c.px(w - 1, y, [170, 200, 210], null, 255); }
  for (let x = 0; x < w; x++) { c.px(x, t0 + r.int(0, 1), [180, 130, 70], [40, 30, 15]); c.px(x, t0 + 2, r.pick([[160, 110, 60], [120, 90, 60], [200, 160, 90]])); }
  for (let k = 0; k < 6; k++) { let x = r.int(3, w - 4); const hh = r.int(8, 20); for (let y = t0 + 2; y < t0 + 2 + hh; y++) { c.px(x, y, [40, 150, 70], [10, 50, 25]); if (y % 3 === 0) x += r.chance(0.5) ? 1 : -1; } }
  c.rect(w - 14, t0 + 2, w - 6, t0 + 8, [110, 110, 120], [20, 25, 35]); c.rect(w - 12, t0 + 8, w - 8, t0 + 11, [110, 110, 120], [20, 25, 35]);
  c.rect(0, t1, w, h, [20, 20, 24]); for (let x = 2; x < w - 2; x++) c.px(x, t1, [180, 230, 255], [120, 160, 190]);
  c.line(3, t1 - 3, 9, t0 + 6, [210, 240, 255], [40, 60, 70], 255);
  return c;
}
function fish(col, k) { const c = canvas(6, 3); c.rect(1, 0, 5, 3, col, mul(col, 0.35), 200); c.px(5, 1, col, mul(col, 0.35)); c.px(4, 2, DARK); c.px(0, k ? 0 : 2, col, mul(col, 0.35)); c.px(0, 1, col, mul(col, 0.35)); return c; }

/** Strip curtains: a noren (cloth panels with kana, 3 frames of sway) or clear PVC strips (anchor top-centre). */
function noren(text, k, col = [40, 48, 110]) {
  const w = 40, h = 30, c = canvas(w, h);
  c.rect(0, h - 2, w, h, WOOD_L);
  const n = 3, pw = Math.floor(w / n);
  for (let i = 0; i < n; i++) {
    const sway = Math.round(Math.sin(k * 2.1 + i * 1.7) * 1.2), x0 = i * pw + 1, x1 = (i + 1) * pw - 1;
    for (let y = 2; y < h - 2; y++) { const dx = Math.round(sway * (1 - y / h)); for (let x = x0; x < x1; x++) c.px(x + dx, y, col, null, 20); }
  }
  c.text(text, w >> 1, h - 7, WHITE, null, FONT_SMALL, { centre: true });
  return c;
}
function pvcStrips(k) {
  const w = 40, h = 66, c = canvas(w, h);
  c.rect(0, h - 3, w, h, METAL);
  for (let x = 1; x < w; x += 6) for (let y = 0; y < h - 3; y++) { const dx = Math.round(Math.sin(k * 1.9 + x) * (1 - y / h) * 1.5); for (let j = 0; j < 4; j++) c.px(x + j + dx, y, j === 0 ? [200, 220, 230] : [150, 180, 190], null, 250); }
  return c;
}

/** Counter clutter (anchor bottom-centre). */
function taps() { const c = canvas(22, 20); c.rect(0, 0, 22, 4, CHROME, null, 240); for (let k = 0; k < 3; k++) { const x = 3 + k * 7; c.rect(x, 4, x + 2, 11, CHROME, null, 240); c.rect(x - 1, 9, x + 3, 11, CHROME, null, 240); c.rect(x, 11, x + 2, 19, [[200, 40, 40], [40, 40, 40], [230, 170, 40]][k]); c.rect(x - 1, 17, x + 3, 20, [[200, 40, 40], [40, 40, 40], [230, 170, 40]][k]); } return c; }
function till() { const c = canvas(22, 15); c.rect(0, 0, 22, 7, [50, 50, 56], null, 80); for (let x = 2; x < 20; x += 3) c.px(x, 4, METAL_L); c.rect(2, 7, 20, 8, [70, 70, 78]); c.rect(3, 8, 19, 15, [36, 36, 40]); c.rect(4, 9, 18, 14, [20, 60, 30], [30, 150, 70]); c.text('980', 5, 13, [120, 255, 160], [60, 255, 120], FONT_TINY); return c; }
function glasses(seed) { const r = rng(seed), c = canvas(22, 12); c.rect(0, 0, 22, 2, METAL_L, null, 200); for (let k = 0; k < 4; k++) { const x = 1 + k * 5, hh = r.int(5, 9), beer = r.chance(0.5); c.rect(x, 2, x + 4, 2 + hh, beer ? [220, 150, 40] : [190, 210, 220], null, 250); if (beer) c.rect(x, 1 + hh, x + 4, 2 + hh, WHITE); c.px(x, 2 + hh - 2, WHITE, null, 255); } return c; }
function bottleGroup(seed) { const r = rng(seed), c = canvas(20, 16); for (let k = 0; k < 5; k++) bottle(c, 1 + k * 3.6, 0, r.int(9, 15), r.pick(GLASS), r); return c; }
function bowl(seed) { const r = rng(seed), c = canvas(14, 8), col = r.pick([[200, 40, 40], [30, 30, 34], [230, 230, 220]]); c.ellipse(7, 3, 6.5, 3.5, col, null, 160); c.rect(0, 4, 14, 8, [0, 0, 0]); for (let x = 0; x < 14; x++) for (let y = 4; y < 8; y++) c.erase(x, y); c.rect(1, 3, 13, 4, [240, 210, 140]); c.px(4, 4, [240, 120, 60]); c.px(9, 4, [60, 140, 60]); c.rect(3, 4, 10, 5, [250, 220, 150]); c.line(9, 4, 13, 7, WOOD_L); c.line(10, 4, 13, 6, WOOD_L); return c; }
function condiments(seed) { const r = rng(seed), c = canvas(16, 12); c.rect(0, 0, 4, 9, [40, 20, 10], null, 200); c.rect(1, 9, 3, 11, [200, 40, 30]); c.rect(5, 0, 9, 6, [200, 60, 30], null, 160); c.rect(5, 6, 9, 7, [230, 200, 60]); c.rect(10, 0, 15, 7, [120, 120, 130], null, 100); for (let k = 0; k < 5; k++) c.line(11 + (k % 4), 7, 11 + (k % 4) + r.int(-1, 1), 11, WOOD_L); return c; }
function menuStand() { const c = canvas(14, 16); c.line(1, 0, 4, 15, WOOD); c.line(12, 0, 9, 15, WOOD); c.rect(3, 4, 11, 15, [30, 34, 30], null, 40); c.text('¥', 7, 14, [250, 220, 90], null, FONT_SMALL, { centre: true }); for (let y = 5; y < 8; y += 2) c.rect(4, y, 10, y + 1, [200, 200, 180]); return c; }
function ashtray() { const c = canvas(8, 5); c.ellipse(4, 1.5, 4, 1.5, [120, 120, 130], null, 200); c.line(4, 2, 7, 4, WHITE); c.px(7, 4, NEON.amber, NEON.amber); return c; }
function stockPot(k) { const c = canvas(22, 24); c.rect(1, 0, 21, 4, [30, 30, 34]); for (let x = 3; x < 19; x += 2) { const f = (x * 7 + k * 5) % 4; c.px(x, 4, [80, 120, 255], [60, 100, 255]); if (f) c.px(x, 5, [255, 140, 40], [255, 120, 30]); if (f > 1) c.px(x, 6, [255, 200, 80], [255, 180, 60]); } c.rect(3, 7, 19, 22, [170, 176, 184], null, 220); c.rect(3, 21, 19, 22, CHROME, null, 250); c.rect(1, 17, 3, 19, METAL); c.rect(19, 17, 21, 19, METAL); c.px(5, 15, WHITE, null, 255); return c; }
function trash(seed) { const r = rng(seed), c = canvas(30, 16); for (let k = 0; k < 3; k++) { const x = 3 + k * 8 + r.int(-1, 2), col = r.pick([[24, 24, 28], [30, 40, 70], [60, 60, 64]]), rr = r.int(5, 7); c.ellipse(x + 3, rr - 1, rr * 0.8, rr - 1, col, null, 200); c.px(x + 3, rr * 2 - 2, col); c.px(x + 2, rr * 2 - 1, col); c.px(x + 2, rr - 1, mix(col, [255, 255, 255], 0.3), null, 255); } for (let k = 0; k < 5; k++) { const x = r.int(0, 28); c.rect(x, 0, x + 2, 2, r.pick([WHITE, [200, 60, 50], [230, 200, 80], CHROME])); } return c; }
function baskets() { const c = canvas(18, 14); for (let k = 0; k < 4; k++) { const y = k * 3; c.rect(0, y, 18, y + 3, [200, 40, 40], null, 120); for (let x = 1; x < 17; x += 2) c.px(x, y + 1, [140, 20, 20]); } c.rect(1, 12, 3, 14, DARK); c.rect(15, 12, 17, 14, DARK); return c; }
function magRack(seed) { const r = rng(seed), c = canvas(26, 40); c.rect(0, 0, 2, 40, METAL); c.rect(24, 0, 26, 40, METAL); for (let row = 0; row < 3; row++) { const y = 4 + row * 12; c.rect(0, y - 1, 26, y, METAL_L); for (let k = 0; k < 3; k++) { const x = 3 + k * 7, col = r.pick(VIVID); c.rect(x, y, x + 6, y + 10, col, null, 120); c.rect(x + 1, y + 7, x + 5, y + 9, WHITE); c.ellipse(x + 3, y + 4, 2, 2, mix(col, [255, 220, 200], 0.5)); } } return c; }
function wallClock() { const c = canvas(13, 13); c.disc(6.5, 6.5, 6.4, [40, 40, 44]); c.disc(6.5, 6.5, 5.4, [230, 228, 214]); for (let k = 0; k < 12; k++) c.px(6.5 + Math.cos(k * Math.PI / 6) * 4.5, 6.5 + Math.sin(k * Math.PI / 6) * 4.5, DARK); return c; }
function hand(len) { const c = canvas(1, len * 2 + 1); for (let y = len; y < len * 2 + 1; y++) c.px(0, y, y > len * 2 - 1 ? [200, 30, 30] : DARK); return c; }
function duct(w) { const c = canvas(w, 12); c.rect(0, 2, w, 10, [104, 108, 116], null, 120); c.rect(0, 8, w, 9, [140, 146, 154]); for (let x = 6; x < w; x += 24) { c.rect(x, 2, x + 2, 10, [70, 72, 80]); c.rect(x, 10, x + 2, 12, DARK); } return c; }

/** A claw machine (cabinet, prizes, chaser frames) and its claw (separate sprite). */
function clawMachine(seed, k, body = [240, 120, 180]) {
  const r = rng(seed), w = 40, h = 76, c = canvas(w, h);
  c.rect(0, 0, w, 30, body, null, 140); c.rect(2, 3, w - 2, 27, mul(body, 0.8));
  c.rect(4, 14, 14, 22, [30, 30, 34]); c.disc(9, 18, 2.2, [230, 50, 50]); c.rect(18, 14, 34, 18, [20, 20, 24]); c.rect(19, 15, 33, 17, [30, 160, 90], [20, 120, 60]);
  c.rect(0, 30, w, 64, [60, 80, 100], [12, 18, 26], 250);
  for (let y = 30; y < 64; y++) { c.px(0, y, CHROME, null, 255); c.px(w - 1, y, CHROME, null, 255); }
  const PL = [[250, 200, 60], [120, 200, 250], [250, 130, 160], [140, 230, 140], [250, 250, 250], [200, 140, 250]];
  for (let i = 0; i < 16; i++) { const x = r.int(3, w - 5), y = 31 + r.int(0, 7), col = r.pick(PL); c.ellipse(x, y + 2, 3, 2.5, col, mul(col, 0.15), 40); c.px(x - 1, y + 3, DARK); c.px(x + 1, y + 3, DARK); }
  c.rect(0, 64, w, h, body, null, 140); c.text('クレーン', w >> 1, h - 3, WHITE, WHITE, FONT_SMALL, { centre: true });
  for (let x = 1; x < w - 1; x += 2) { const on = ((x >> 1) + k) % 4 < 2; c.px(x, 64, on ? NEON.amber : [80, 60, 30], on ? NEON.amber : null); c.px(x, h - 1, on ? NEON.cyan : [30, 70, 80], on ? NEON.cyan : null); }
  return c;
}
function claw() { const c = canvas(9, 30); for (let y = 8; y < 30; y++) c.px(4, y, METAL_L); c.rect(2, 6, 7, 9, CHROME, null, 240); c.line(2, 6, 0, 2, CHROME); c.line(0, 2, 2, 0, CHROME); c.line(6, 6, 8, 2, CHROME); c.line(8, 2, 6, 0, CHROME); return c; }

/** A pachinko machine (the playfield lights blink: 2 frames). */
function pachinko(seed, k) {
  const r = rng(seed), w = 30, h = 60, c = canvas(w, h);
  c.rect(0, 0, w, h, [40, 40, 48], null, 120); c.rect(0, 0, w, 10, [70, 70, 80]); c.rect(3, 2, w - 3, 8, CHROME, null, 240);
  for (let x = 5; x < w - 5; x += 3) c.px(x, 5, [200, 200, 210], [60, 60, 70], 255);
  c.rect(2, 12, w - 2, h - 3, [190, 70, 140], [70, 20, 50], 220);
  for (let i = 0; i < 40; i++) c.px(r.int(4, w - 5), r.int(14, h - 6), [230, 230, 240], [60, 60, 70], 255);
  c.rect(10, 30, 20, 42, [20, 30, 60], k ? [60, 220, 255] : [220, 60, 160]);
  c.text(k ? '7' : '3', 13, 40, WHITE, WHITE, FONT_SMALL);
  for (let y = 14; y < h - 4; y += 4) { const on = ((y >> 2) + k) & 1; c.px(2, y, on ? NEON.amber : [90, 70, 30], on ? NEON.amber : null); c.px(w - 3, y, on ? NEON.amber : [90, 70, 30], on ? NEON.amber : null); }
  return c;
}

// ------------------------------------------------------------------------------------------------- the sheet
const POSTERS = [
  { text: '新発売', motif: 'face', bg: [30, 40, 90], fg: [90, 220, 255], lit: true, vertical: true },
  { text: 'ラーメン', motif: 'bowl', bg: [230, 200, 60], fg: [180, 30, 30] },
  { text: 'ネコ', motif: 'cat', bg: [240, 160, 190], fg: [60, 40, 60] },
  { text: '電気', motif: 'bolt', bg: [20, 20, 24], fg: [250, 220, 60], lit: true },
  { text: 'ロボ', motif: 'robot', bg: [70, 90, 100], fg: [220, 230, 230] },
  { text: '夜', motif: 'sun', bg: [120, 40, 90], fg: [255, 140, 60], lit: true, big: true },
  { text: toGlyphs('NEO'), motif: 'wave', bg: [20, 60, 70], fg: [80, 255, 200], lit: true },
  { text: '特売', motif: 'sun', bg: [250, 240, 230], fg: [220, 30, 30], big: true },
  { text: toGlyphs('VUELA'), motif: 'face', bg: [60, 20, 80], fg: [255, 90, 200], lit: true, vertical: true },
  { text: '映画', motif: 'robot', bg: [200, 120, 40], fg: [30, 20, 20], big: true },
  { text: 'スシ', motif: 'wave', bg: [240, 240, 236], fg: [30, 60, 160] },
  { text: '医院', motif: 'sun', bg: [230, 240, 236], fg: [40, 150, 90], big: true },
];

/**
 * Build the dressing atlas.
 * @param {number} [seed]
 * @returns {{sd: Object, f: Object<string, number|number[]>, size: number[]}}
 */
export function makeDressSheet(seed = 7) {
  const items = [];
  const f = {};
  const add = (name, c, ax, ay) => { items.push({ c, ax: ax === undefined ? c.w >> 1 : ax, ay: ay === undefined ? 0 : ay }); const i = items.length - 1; if (f[name] === undefined) f[name] = i; else if (Array.isArray(f[name])) f[name].push(i); else f[name] = [f[name], i]; return i; };
  const many = (name, list, top = false) => { f[name] = []; for (const c of list) { items.push({ c, ax: c.w >> 1, ay: top ? c.h : 0 }); f[name].push(items.length - 1); } };
  // shelves
  many('shelfBottles', [shelf(56, 70, seed + 1, 'bottles', { back: [30, 26, 30], backGloss: 200, led: 'amber', glow: 0.25 }), shelf(44, 70, seed + 2, 'bottles', { back: [30, 26, 30], backGloss: 200, led: 'pink', glow: 0.25 })]);
  many('shelfGoods', [shelf(60, 66, seed + 3, 'goods', { back: [44, 44, 50] }), shelf(48, 66, seed + 4, 'goods', { back: [44, 44, 50], led: 'white' }), shelf(60, 52, seed + 5, 'cans', { back: [44, 44, 50] })]);
  many('shelfJars', [shelf(40, 56, seed + 6, 'jars', { back: [60, 44, 34] })]);
  many('shelfParts', [shelf(44, 60, seed + 7, 'parts', { back: [40, 46, 44] })]);
  many('shelfManga', [shelf(50, 66, seed + 8, 'manga', { back: [40, 34, 30] })]);
  many('shelfMeds', [shelf(46, 62, seed + 9, 'meds', { back: [210, 220, 216] })]);
  many('fridge', [fridge(44, 80, seed + 10), fridge(40, 76, seed + 11, [90, 120, 110])]);
  many('vending', [vending(32, 72, seed + 12), vending(32, 72, seed + 13, [40, 90, 200])]);
  many('boxes', [boxes(seed + 14), boxes(seed + 15), boxes(seed + 16)]);
  many('crate', [crate(seed + 17), crate(seed + 18)]);
  many('poster', POSTERS.map((o, i) => {
    const font = o.big ? FONT_BOLD : FONT_SMALL, m = measureText(o.text, font);
    const w = o.vertical ? 20 : Math.max(o.big ? 22 : 18, m.w + 5), h = o.vertical ? Math.max(30, [...o.text].length * 13 + 8) : 28;
    return poster(w, h, seed + 20 + i, o);
  }));
  many('stickers', [stickers(seed + 40), stickers(seed + 41, 16, 22)]);
  many('cables', [cables(70, seed + 42), cables(56, seed + 43), cables(90, seed + 44)], true);
  many('lantern', [lantern(seed + 45, 'ラー'), lantern(seed + 46, 'メン'), lantern(seed + 47, 'サケ', [220, 120, 40])], true);
  many('plant', [plant(seed + 48, 'pot'), plant(seed + 49, 'pot'), plant(seed + 50, 'tall')]);
  many('plantHang', [plant(seed + 51, 'hang'), plant(seed + 52, 'hang')], true);
  many('fan', [0, 1, 2, 3].map(ceilingFan), true);
  add('crt', crt());
  many('screen', screenFrames());
  add('tank', fishTank(seed + 53));
  many('fishA', [fish([250, 140, 40], 0), fish([250, 140, 40], 1)]);
  many('fishB', [fish([90, 200, 255], 0), fish([90, 200, 255], 1)]);
  many('fishC', [fish([250, 230, 80], 0), fish([250, 230, 80], 1)]);
  { const b = canvas(1, 1); b.px(0, 0, [200, 240, 255], [120, 160, 180], 255); add('bubble', b); }
  many('noren', [0, 1, 2].map((k) => noren('ラーメン', k)), true);
  many('norenBar', [0, 1, 2].map((k) => noren('酒場', k, [110, 30, 30])), true);
  many('pvc', [0, 1, 2].map(pvcStrips), true);
  add('taps', taps()); add('till', till()); many('glasses', [glasses(seed + 54), glasses(seed + 55)]);
  many('bottles', [bottleGroup(seed + 56), bottleGroup(seed + 57)]); many('bowl', [bowl(seed + 58), bowl(seed + 59)]);
  add('condiments', condiments(seed + 60)); add('menu', menuStand()); add('ashtray', ashtray());
  many('pot', [0, 1, 2].map(stockPot));
  many('trash', [trash(seed + 61), trash(seed + 62), trash(seed + 63)]);
  add('baskets', baskets()); add('mags', magRack(seed + 64));
  add('clock', wallClock(), 6, 6); add('hourHand', hand(3), 0, 3); add('minHand', hand(5), 0, 5);
  many('duct', [duct(120), duct(80)], true);
  many('claw', [0, 1, 2, 3].map((k) => clawMachine(seed + 65, k)));
  many('claw2', [0, 1, 2, 3].map((k) => clawMachine(seed + 66, k, [90, 190, 240])));
  add('clawHead', claw(), 4, 30);
  many('pachinko', [0, 1].map((k) => pachinko(seed + 67, k)));
  many('neon', [neonSign('バー', NEON.pink), neonSign('ラーメン', NEON.amber), neonSign('24時間', NEON.cyan), neonSign('ゲーム', NEON.violet),
    neonSign(toGlyphs('OPEN'), NEON.green), neonSign('特売', NEON.red), neonSign('酒', NEON.pink, FONT_BOLD, true), neonSign('洗', NEON.cyan, FONT_BOLD, true)]);

  // pack (tallest first, shelf rows)
  const W = 1024;
  const order = items.map((_, i) => i).sort((a, b) => items[b].c.h - items[a].c.h);
  let x = 0, y = 0, sh = 0;
  const pos = [];
  for (const i of order) { const it = items[i].c; if (x + it.w + 1 > W) { x = 0; y += sh + 1; sh = 0; } pos[i] = [x, y]; x += it.w + 1; sh = Math.max(sh, it.h); }
  const sd = createSpriteData(W, y + sh + 1);
  sd.frames = items.map((it, i) => {
    const [px, py] = pos[i], c = it.c;
    for (let yy = 0; yy < c.h; yy++) for (let xx = 0; xx < c.w; xx++) {
      const si = (yy * c.w + xx) * 4, di = ((py + yy) * W + px + xx) * 4;
      if (!c.alb[si + 3]) continue;
      for (let q = 0; q < 4; q++) sd.albedo[di + q] = c.alb[si + q];
      for (let q = 0; q < 3; q++) sd.emissive[di + q] = c.emi[si + q];
      // gloss on the scale agreed with the optics session (traced reflections): glass and screens stay >= 0.93,
      // metal 0.84, plastic and ceramic 0.66, the matte rest as drawn
      const g0 = c.gl[yy * c.w + xx];
      sd.normal[di + 2] = g0 >= 235 ? g0 : g0 >= 195 ? 214 : g0 >= 135 ? 168 : g0;
    }
    return { x: px, y: py, w: c.w, h: c.h, ax: it.ax, ay: it.ay };
  });
  return { sd, f, size: [W, sd.h] };
}
