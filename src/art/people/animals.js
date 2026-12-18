// AZAHAR art - ANIMALS of the street, side views facing RIGHT, anchored at the feet (bottom-centre), at the
// street's scale (people of 53 .. 61 px, 1.75 m ~ 57 px): a cat (~28 cm tall), a dog (~55 cm), a pigeon, a rat.
// Each species is drawn NATIVELY at its size (SIZE: the drawings below are laid out larger and rasterised at that
// scale, never a scaled sprite). Original pixel art, grey values tinted per animal (fur / feathers), eyes that
// catch the light (emissive glint).
//
//   makeAnimalSheet() -> { sd, anims: { cat: { walk: [f...], sit: [f...] }, dog: { walk, sit }, pigeon: { walk, peck,
//                          fly }, rat: { run } } }

import { createSpriteData } from '../spritedata.js';

/** raster scale of each species (the layouts below are drawn at 1, for people of 74 px) */
const SIZE = { cat: 0.62, dog: 0.68, pigeon: 0.62, rat: 0.65 };

function canvas(w0, h0, k = 1) {
  const w = Math.ceil(w0 * k) + 1, h = Math.ceil(h0 * k) + 1;
  const alb = new Uint8ClampedArray(w * h * 4), emi = new Uint8ClampedArray(w * h * 4);
  const c = {
    w, h, alb, emi,
    /** one texel at layout coordinates (scaled by k) */
    px(x, y, v, e) { c.raw(x * k, y * k, v, e); },
    raw(x, y, v, e) {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = ((h - 1 - y) * w + x) * 4;
      const col = Array.isArray(v) ? v : [v, v, v];
      alb[i] = col[0]; alb[i + 1] = col[1]; alb[i + 2] = col[2]; alb[i + 3] = 255;
      if (e) { emi[i] = e[0]; emi[i + 1] = e[1]; emi[i + 2] = e[2]; }
    },
    ell(cx, cy, rx, ry, v) {
      cx *= k; cy *= k; rx = Math.max(0.55, rx * k); ry = Math.max(0.55, ry * k);
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) c.raw(x, y, v);
    },
    line(x0, y0, x1, y1, r, v) {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2) + 1;
      for (let i = 0; i <= n; i++) { const t = i / n; c.ell(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, r, v); }
    },
  };
  return c;
}
const EYE = [255, 220, 120];

function cat(f, mode) {
  const c = canvas(34, 22, SIZE.cat);
  const ph = f / 4 * Math.PI * 2;
  if (mode === 'sit') {
    c.ell(13, 7, 6, 6.5, 190); c.ell(16, 4, 5, 3.5, 190);
    c.ell(19, 14, 4, 3.6, 200); c.px(17, 18, 200); c.px(21, 18, 200); c.px(16, 17, 200); c.px(22, 17, 200);
    c.px(21, 14, EYE, EYE);
    c.line(8, 2, 2 + Math.sin(f) * 1, 5 + (f & 1), 0.9, 170);
    c.line(17, 0.5, 19, 4, 1, 180); c.line(13, 0.5, 13, 4, 1, 175);
    return c;
  }
  c.ell(14, 8, 8, 3.6, 190);                                         // body
  c.ell(24, 10, 3.8, 3.4, 200);                                      // head
  c.px(23, 14, 200); c.px(26, 14, 200); c.px(22, 13.5, 200); c.px(27, 13, 200);    // ears
  c.px(26, 10, EYE, EYE);
  const legs = [[8, 0], [10, Math.PI], [18, Math.PI * 0.5], [20, Math.PI * 1.5]];
  for (const [x, o] of legs) c.line(x, 6, x + Math.sin(ph + o) * 2.2, 0.6, 0.85, o === 0 || o === Math.PI * 0.5 ? 150 : 175);
  c.line(6.5, 9, 2, 13 + Math.sin(ph) * 1.5, 0.9, 175);              // tail up
  c.line(2, 13 + Math.sin(ph) * 1.5, 1, 15, 0.8, 175);
  return c;
}
function dog(f, mode) {
  const c = canvas(48, 34, SIZE.dog);
  const ph = f / 4 * Math.PI * 2;
  if (mode === 'sit') {
    c.ell(18, 10, 8, 9, 190); c.ell(22, 4, 9, 3.5, 185);
    c.ell(27, 21, 5.5, 5, 200); c.ell(32, 19, 3.6, 2.4, 205); c.px(35, 19.5, 40);
    c.line(25, 25, 23, 21, 1.4, 150);
    c.px(29, 22, EYE, EYE);
    c.line(10, 3, 5, 2 + (f & 1), 1.2, 180);
    return c;
  }
  c.ell(20, 15, 12, 5.4, 190);
  c.ell(35, 20, 5, 4.4, 200); c.ell(40, 18.5, 3.6, 2.4, 205); c.px(43, 19, 40);
  c.line(33, 24, 31, 19, 1.5, 150);                                  // ear
  c.px(37, 21, EYE, EYE);
  const legs = [[11, 0], [13, Math.PI], [27, Math.PI * 0.5], [29, Math.PI * 1.5]];
  for (const [x, o] of legs) c.line(x, 11, x + Math.sin(ph + o) * 3.2, 0.8, 1.4, o === 0 || o === Math.PI * 0.5 ? 150 : 178);
  c.line(8.5, 17, 3, 22 + Math.sin(ph * 2) * 1.5, 1.2, 180);          // wagging tail
  return c;
}
function pigeon(f, mode) {
  const c = canvas(22, 18, SIZE.pigeon);
  if (mode === 'fly') {
    c.ell(11, 9, 6, 2.6, 170); c.ell(17, 10, 2.4, 2.2, 150);
    const up = f & 1;
    c.line(9, 10, up ? 6 : 7, up ? 17 : 3, 1.3, 190); c.line(12, 10, up ? 13 : 14, up ? 16 : 4, 1.2, 205);
    c.line(5, 9, 1, 9, 1, 160);
    return c;
  }
  const peck = mode === 'peck' && (f & 1);
  c.ell(10, 6, 5.5, 3.4, 170);                                       // body
  c.ell(7, 6.5, 4, 2.4, 150);                                        // wing
  c.line(4.5, 6, 1, 5, 1, 140);                                      // tail
  const hx = peck ? 16 : 15, hy = peck ? 3 : 10;
  c.line(13, 8, hx - 0.5, hy, 1.3, [150, 160, 170]);                  // neck (a little iridescent)
  c.ell(hx, hy, 1.8, 1.7, [130, 136, 150]);
  c.px(hx + 2, hy - 0.4, [200, 150, 120]);
  c.px(hx + 0.6, hy + 0.4, EYE, [200, 120, 60]);
  const s = mode === 'walk' ? (f & 1) : 0;
  c.line(9, 3, 9 + s, 0.5, 0.5, [190, 90, 80]); c.line(11, 3, 11 - s, 0.5, 0.5, [190, 90, 80]);
  return c;
}
function rat(f) {
  const c = canvas(26, 10, SIZE.rat);
  const s = f & 1;
  c.ell(11, 3.6, 6.5, 3, 150); c.ell(17.5, 3.2, 3, 2.2, 160); c.px(20.5, 3, 200);
  c.px(16.5, 5.2, 130); c.px(18.5, 4, EYE, [180, 120, 60]);
  c.line(4.5, 3, 0.5, 1.5 + s, 0.45, [200, 150, 150]);
  c.line(8 + s * 2, 1.5, 7 + s * 2, 0, 0.5, 120); c.line(14 - s * 2, 1.5, 15 - s * 2, 0, 0.5, 120);
  return c;
}

function paper(k) {
  const c = canvas(9, 7);
  for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) if (!((x + y * 3 + k) % 11 === 0)) c.px(x, y, (x + y) % 4 ? 215 : 180);
  for (let x = 1; x < 7; x += 2) c.px(x, 3, 120);
  return c;
}
function bag() {
  const c = canvas(10, 9);
  c.ell(5, 4, 4.2, 3.6, 225); c.px(3, 8, 210); c.px(7, 8, 210); c.px(5, 2, 190);
  return c;
}

export function makeAnimalSheet() {
  const items = [];
  const add = (c) => { items.push(c); return items.length - 1; };
  const anims = {
    cat: { walk: [0, 1, 2, 3].map((f) => add(cat(f, 'walk'))), sit: [0, 1].map((f) => add(cat(f, 'sit'))) },
    dog: { walk: [0, 1, 2, 3].map((f) => add(dog(f, 'walk'))), sit: [0, 1].map((f) => add(dog(f, 'sit'))) },
    pigeon: { walk: [0, 1].map((f) => add(pigeon(f, 'walk'))), peck: [0, 1].map((f) => add(pigeon(f, 'peck'))), fly: [0, 1].map((f) => add(pigeon(f, 'fly'))) },
    rat: { run: [0, 1].map((f) => add(rat(f))) },
    litter: [paper(0), paper(1), bag()].map(add),
  };
  const W = 256;
  let x = 0, y = 0, sh = 0;
  const pos = [];
  items.forEach((c, i) => { if (x + c.w + 1 > W) { x = 0; y += sh + 1; sh = 0; } pos[i] = [x, y]; x += c.w + 1; sh = Math.max(sh, c.h); });
  const sd = createSpriteData(W, y + sh + 1);
  sd.frames = items.map((c, i) => {
    const [px, py] = pos[i];
    let minX = c.w, maxX = 0;
    for (let yy = 0; yy < c.h; yy++) for (let xx = 0; xx < c.w; xx++) {
      const si = (yy * c.w + xx) * 4;
      if (!c.alb[si + 3]) continue;
      minX = Math.min(minX, xx); maxX = Math.max(maxX, xx);
      const di = ((py + yy) * W + px + xx) * 4;
      for (let q = 0; q < 4; q++) sd.albedo[di + q] = c.alb[si + q];
      for (let q = 0; q < 3; q++) sd.emissive[di + q] = c.emi[si + q];
      sd.normal[di + 2] = 40;
    }
    return { x: px, y: py, w: c.w, h: c.h, ax: c.w / 2, ay: 0 };
  });
  return { sd, anims };
}
