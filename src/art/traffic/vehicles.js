// AZAHAR art - TRAFFIC: original vehicles that pass along the street, side views facing RIGHT (mirror for the
// other direction), anchored bottom-centre on the road. Fine pixel art at the street's scale (74 px = 1.75 m).
//
//   makeTrafficSheet(seed) -> { sd, kinds: { [kind]: { body, wheel, flash?, w, h, wheels: [[dx, dy, r]],
//                                head: [dx, dy] | null, tail: [dx, dy], beacons?: [[dx, dy, color]], flyer? } } }
//
//   kinds: 'boxy' (an 80s saloon), 'classic' (a 50s car with fenders and chrome), 'wedge' (a low cyber coupe with a
//   neon strip), 'truck' (a box truck), 'ambulance' (a van with a light bar: two flash frames), 'moto' (a rider on a
//   motorbike), 'flyer' (a flying car: underglow and thrusters, no wheels), 'hauler' (a big flying freighter).
// Bodies are flat (one colour per panel, tinted per instance through the albedo grey of the paint), glass is dark
// with a streak, lamps are emissive. Wheels are their own frames so that the scene can turn them.

import { createSpriteData } from '../spritedata.js';
import { FONT_TINY, layoutText, measureText } from '../font.js';
import { lifeText, lifeFont } from '../../life/texts.js';

/** k: raster scale of the layout (a vehicle drawn natively smaller than its layout, e.g. the motorbike) */
function canvas(w0, h0, k = 1) {
  const w = k === 1 ? w0 : Math.ceil(w0 * k) + 1, h = k === 1 ? h0 : Math.ceil(h0 * k) + 1;
  const alb = new Uint8ClampedArray(w * h * 4), emi = new Uint8ClampedArray(w * h * 4), gl = new Uint8Array(w * h);
  const c = {
    w, h, alb, emi, gl,
    // y = height above the road (0 = bottom row)
    px(x, y, col, e, g = 60) {
      x = Math.round(x * k); y = Math.round(y * k);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const i = ((h - 1 - y) * w + x) * 4;
      alb[i] = col[0]; alb[i + 1] = col[1]; alb[i + 2] = col[2]; alb[i + 3] = 255;
      if (e) { emi[i] = e[0]; emi[i + 1] = e[1]; emi[i + 2] = e[2]; } else { emi[i] = emi[i + 1] = emi[i + 2] = 0; }
      gl[(h - 1 - y) * w + x] = g;
    },
    rect(x0, y0, x1, y1, col, e, g) { for (let y = Math.ceil(y0); y < y1; y++) for (let x = Math.ceil(x0); x < x1; x++) c.px(x, y, col, e, g); },
    poly(pts, col, e, g) {
      let y0 = Infinity, y1 = -Infinity;
      for (let i = 1; i < pts.length; i += 2) { y0 = Math.min(y0, pts[i]); y1 = Math.max(y1, pts[i]); }
      const n = pts.length / 2;
      for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
        const sy = y + 0.5, xs = [];
        for (let i = 0; i < n; i++) {
          const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[((i + 1) % n) * 2], by = pts[((i + 1) % n) * 2 + 1];
          if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) xs.push(ax + (sy - ay) / (by - ay) * (bx - ax));
        }
        xs.sort((a, b) => a - b);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) c.px(x, y, col, e, g);
      }
    },
    disc(cx, cy, r, col, e, g) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) c.px(x, y, col, e, g); },
    hline(x0, x1, y, col, e, g) { for (let x = Math.round(x0); x <= x1; x++) c.px(x, y, col, e, g); },
    /** text with its cap line at height y (left at x; centred on x when centre) */
    text(str, x, y, col, e, font = FONT_TINY, centre = false) {
      if (centre) x -= Math.round(measureText(str, font).w / 2);
      layoutText(str, font, 0, 0, {}, (gq, gx, gy) => {
        for (let yy = 0; yy < gq.rows.length; yy++) for (let xx = 0; xx < gq.w; xx++) if ((gq.rows[yy] >> xx) & 1) c.px(x + gx + xx, y - (gy + gq.y0 + yy), col, e, 80);
      });
    },
  };
  return c;
}

// greys of the paint: tinted per instance (sRGB multiply)
const PAINT = [200, 200, 200], PAINT_D = [150, 150, 150], PAINT_L = [228, 228, 228];
const GLASS = [26, 32, 44], GLASS_S = [70, 86, 104], CHROME = [190, 196, 205], RUB = [22, 22, 26], DARK = [36, 36, 42];
const HEAD = [255, 244, 210], TAIL = [255, 40, 40], AMBER = [255, 160, 40];

function wheelFrame(r, kind) {
  const n = Math.ceil(r) * 2 + 1, c = canvas(n, n), m = (n - 1) / 2 + 0.5;
  c.disc(m, m, r, RUB, null, 30);
  const rim = kind === 'white' ? [230, 230, 228] : CHROME;
  if (kind === 'white') c.disc(m, m, r * 0.78, rim, null, 60);
  c.disc(m, m, r * 0.62, kind === 'neon' ? [30, 40, 50] : [110, 114, 122], null, 120);
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2;
    for (let t = 0.15; t < 0.6; t += 0.08) c.px(m - 0.5 + Math.cos(a) * r * t, m - 0.5 + Math.sin(a) * r * t, kind === 'neon' ? [80, 240, 255] : CHROME, kind === 'neon' ? [60, 230, 255] : null, 150);
  }
  if (kind === 'neon') for (let k = 0; k < 40; k++) { const a = k / 40 * Math.PI * 2; c.px(m - 0.5 + Math.cos(a) * r * 0.66, m - 0.5 + Math.sin(a) * r * 0.66, [80, 240, 255], [50, 200, 255]); }
  c.disc(m, m, r * 0.16, [60, 60, 66], null, 150);
  return { c, ax: n / 2, ay: n / 2 };
}

// ------------------------------------------------------------------------------------------------ the kinds
function boxy() {
  const L = 176, c = canvas(L, 58);
  c.poly([2, 7, 2, 25, 10, 28, 46, 30, 60, 48, 120, 48, 138, 30, 170, 28, 175, 22, 175, 7], PAINT, null, 90);
  c.rect(2, 7, 175, 14, PAINT_D, null, 70);                                  // the lower panel
  c.poly([64, 31, 74, 45, 96, 45, 96, 31], GLASS, null, 220);                // rear side window
  c.poly([100, 31, 100, 45, 118, 45, 132, 31], GLASS, null, 220);           // front side window
  for (let k = 0; k < 6; k++) c.px(104 + k, 33 + k * 2, GLASS_S, null, 230);
  c.rect(97, 31, 100, 46, DARK, null, 80);                                   // B pillar
  c.hline(4, 172, 22, PAINT_L, null, 120);                                   // swage line
  c.rect(0, 6, 4, 13, CHROME, null, 200); c.rect(173, 6, 176, 13, CHROME, null, 200);
  c.rect(170, 17, 176, 22, HEAD, HEAD, 240);
  c.rect(0, 17, 4, 24, TAIL, TAIL, 200);
  c.rect(95, 25, 101, 26, DARK);                                              // door handle line
  return { c, wheels: [[38, 11, 11], [140, 11, 11]], wheel: 'chrome', head: [174, 19], tail: [1, 20] };
}
function classic() {
  const L = 186, c = canvas(L, 62);
  c.poly([4, 9, 4, 26, 16, 31, 52, 32, 66, 50, 74, 54, 118, 54, 128, 46, 136, 33, 172, 30, 182, 24, 184, 12, 180, 9], PAINT, null, 110);
  // fenders: bumps over the wheels
  for (const x of [42, 146]) for (let a = 0; a <= Math.PI; a += 0.02) { const r = 17; for (let t = 13; t < r; t++) c.px(x + Math.cos(a) * t, 11 + Math.sin(a) * t, PAINT, null, 110); }
  c.poly([70, 34, 77, 50, 98, 50, 98, 34], GLASS, null, 220);
  c.poly([102, 34, 102, 50, 118, 50, 130, 34], GLASS, null, 220);
  c.rect(99, 34, 102, 51, PAINT_D);
  c.hline(18, 178, 25, CHROME, null, 230); c.hline(18, 178, 24, CHROME, null, 230);   // chrome strip
  c.rect(0, 8, 6, 14, CHROME, null, 240); c.rect(180, 8, 186, 14, CHROME, null, 240);
  c.disc(181, 20, 3, HEAD, HEAD, 240);
  c.rect(3, 22, 7, 29, TAIL, TAIL);
  c.poly([118, 54, 128, 46, 125, 46, 116, 53], CHROME, null, 230);            // windscreen frame
  return { c, wheels: [[42, 11, 11], [146, 11, 11]], wheel: 'white', head: [181, 20], tail: [4, 25] };
}
function wedge() {
  const L = 196, c = canvas(L, 46);
  c.poly([3, 8, 3, 22, 30, 30, 84, 40, 130, 40, 192, 20, 195, 13, 195, 8], PAINT, null, 140);
  c.rect(3, 6, 195, 12, DARK, null, 90);                                     // skirt
  c.poly([86, 31, 92, 38, 128, 38, 150, 30], GLASS, null, 230);
  for (let k = 0; k < 10; k++) c.px(112 + k * 2, 32 + (k % 3), [60, 200, 255], [40, 140, 200], 240);   // HUD in the glass
  for (let x = 8; x < 188; x++) c.px(x, 15, [255, 60, 200], [255, 40, 190], 200);                      // neon strip
  c.rect(186, 15, 195, 18, [200, 240, 255], [200, 240, 255], 250);           // light blade
  c.rect(3, 17, 9, 22, TAIL, TAIL);
  for (let x = 3; x < 30; x += 3) c.px(x, 26, TAIL, [200, 20, 30]);
  return { c, wheels: [[40, 10, 10], [158, 10, 10]], wheel: 'neon', head: [192, 16], tail: [5, 19] };
}
function truck() {
  const L = 312, c = canvas(L, 124);
  c.rect(0, 14, 236, 122, PAINT, null, 70);                                  // the box
  c.rect(0, 14, 236, 18, PAINT_D);
  for (let x = 0; x < 236; x += 24) c.rect(x, 18, x + 1, 122, PAINT_D, null, 60);
  c.rect(2, 120, 234, 122, PAINT_L);
  // the livery: a coloured band with a round logo (a fish over waves) and the lettering, big enough to read on the road
  const [l1, l2] = lifeText('truck');
  c.rect(0, 40, 236, 104, [40, 150, 140], null, 90);
  c.rect(0, 100, 236, 104, [250, 190, 60], null, 100); c.rect(0, 40, 236, 43, [250, 190, 60], null, 100);
  c.disc(34, 72, 22, [245, 245, 240], null, 100); c.disc(34, 72, 18, [40, 150, 140], null, 100);
  c.poly([20, 74, 30, 82, 44, 78, 50, 84, 50, 66, 44, 70, 30, 64], [250, 190, 60], null, 110);
  for (let x = 18; x < 51; x++) c.px(x, 60 + Math.round(Math.sin(x * 0.6) * 1.5), [245, 245, 240]);
  c.text(l1, 146, 90, [245, 245, 240], null, lifeFont('big'), true);
  c.text(l2, 146, 66, [250, 190, 60], null, lifeFont('bold'), true);
  c.poly([240, 12, 240, 92, 276, 92, 300, 60, 310, 56, 310, 12], [190, 190, 196], null, 110);  // the cab (own colour)
  c.poly([262, 60, 262, 86, 276, 86, 294, 60], GLASS, null, 220);
  c.rect(238, 12, 241, 100, DARK);
  c.rect(304, 30, 311, 38, HEAD, HEAD, 240);
  c.rect(0, 22, 4, 32, TAIL, TAIL); c.rect(0, 100, 3, 104, AMBER, AMBER);
  for (let x = 6; x < 230; x += 40) c.px(x, 16, AMBER, AMBER);              // side markers
  c.rect(0, 8, 312, 13, DARK, null, 60);                                     // chassis
  return { c, wheels: [[40, 15, 15], [78, 15, 15], [272, 15, 15]], wheel: 'steel', head: [309, 34], tail: [1, 27], ownCab: true };
}
function ambulance() {
  const L = 236, c = canvas(L, 112);
  c.poly([2, 10, 2, 100, 176, 100, 186, 92, 212, 58, 232, 50, 234, 10], [235, 235, 238], null, 120);
  c.rect(2, 36, 232, 44, [230, 60, 40], null, 120);                          // stripe
  for (let x = 2; x < 232; x += 12) c.rect(x, 46, x + 6, 50, [255, 200, 40], null, 120);   // chequer band
  c.text(lifeText('ambulance'), 92, 74, [200, 40, 40], null, lifeFont('bold'), true);
  c.poly([190, 62, 190, 88, 186, 92, 194, 92, 212, 62], GLASS, null, 230);
  c.rect(150, 56, 176, 88, GLASS, null, 230);
  c.rect(226, 24, 233, 32, HEAD, HEAD, 240);
  c.rect(2, 20, 6, 30, TAIL, TAIL);
  c.rect(0, 8, 236, 12, DARK);
  c.rect(60, 100, 176, 104, DARK);                                           // light bar base
  // flash frames are drawn separately
  return { c, wheels: [[44, 13, 13], [190, 13, 13]], wheel: 'steel', head: [231, 28], tail: [3, 25],
    beacons: [[80, 105, [255, 40, 40]], [150, 105, [60, 120, 255]], [228, 96, [255, 40, 40]]] };
}
function moto() {
  // the rider and the bike at the size of the people of the street (57 px = 1.75 m): the layout below is for 74
  const k = 0.74, L = 96, c = canvas(L, 84, k);
  c.poly([18, 16, 30, 32, 66, 34, 78, 26, 84, 16, 60, 14, 40, 22], PAINT, null, 150);     // tank + fairing
  c.poly([62, 34, 74, 46, 80, 44, 72, 32], PAINT_D, null, 140);              // fairing nose
  c.rect(20, 30, 48, 34, DARK);                                              // seat
  c.poly([20, 12, 24, 12, 44, 24, 40, 26], CHROME, null, 220);               // swingarm
  c.poly([74, 12, 78, 12, 72, 40, 68, 40], CHROME, null, 220);               // fork
  // the rider: coat, helmet with a lit visor
  c.poly([30, 34, 44, 34, 58, 56, 52, 64, 36, 62, 30, 46], [44, 44, 52], null, 60);
  c.poly([44, 34, 58, 30, 64, 32, 54, 38], [40, 40, 48]);                    // leg
  c.poly([52, 58, 70, 46, 72, 48, 56, 62], [48, 48, 56]);                    // arm
  c.disc(52, 70, 7, [30, 30, 36], null, 200);
  c.rect(54, 69, 60, 72, [80, 240, 255], [60, 220, 255], 240);               // visor
  c.rect(78, 38, 82, 42, HEAD, HEAD, 240);
  c.rect(14, 24, 18, 27, TAIL, TAIL);
  const r = Math.round(11 * k);
  return { c, wheels: [[24 * k, r, r], [76 * k, r, r]], wheel: 'chrome', head: [81 * k, 40 * k], tail: [15 * k, 25 * k] };
}
function flyer() {
  const L = 160, c = canvas(L, 40);
  c.poly([2, 14, 10, 24, 50, 32, 104, 32, 150, 22, 158, 16, 150, 10, 20, 8], PAINT, null, 160);
  for (let x = 52; x < 104; x++) c.px(x, 31, PAINT_L, null, 200);              // sheen along the roof
  c.poly([56, 24, 64, 31, 102, 31, 124, 23], GLASS, null, 230);
  // the cabin is lit from inside (warm), with the driver's head against it: it reads against the dark towers
  c.poly([60, 24, 66, 30, 100, 30, 118, 24], [110, 80, 60], [150, 95, 55], 200);
  c.rect(84, 24, 89, 28, [26, 22, 28]); c.disc(86.5, 28.5, 2.2, [26, 22, 28]);
  for (let x = 14; x < 148; x++) c.px(x, 15, [70, 235, 255], [60, 220, 255], 220);          // neon strip on the flank
  for (let x = 14; x < 150; x++) c.px(x, 8, [120, 80, 255], [110, 60, 255], 200);           // underglow line
  for (let x = 20; x < 140; x++) c.px(x, 7, [70, 40, 160], [70, 30, 200]);
  c.rect(0, 11, 7, 21, [255, 150, 60], [255, 130, 40], 200);                 // thruster
  c.rect(0, 13, 3, 19, [255, 230, 180], [255, 220, 160], 220);
  c.rect(152, 15, 158, 19, HEAD, HEAD, 240);
  c.px(40, 30, [255, 40, 40], [255, 40, 40]); c.px(118, 30, [40, 255, 90], [40, 255, 90]);
  return { c, wheels: [], head: [156, 17], tail: [2, 16], flyer: true };
}
function hauler() {
  const L = 280, c = canvas(L, 70);
  c.poly([0, 12, 0, 58, 30, 66, 240, 66, 272, 46, 278, 30, 268, 12], [120, 124, 132], null, 90);
  c.rect(20, 16, 230, 54, [80, 84, 92], null, 70);
  for (let x = 24; x < 228; x += 22) c.rect(x, 18, x + 18, 52, [100, 104, 112]);
  c.poly([236, 40, 244, 58, 262, 52, 270, 40], GLASS, null, 230);
  for (let x = 6; x < 270; x += 8) c.px(x, 12, [255, 170, 40], [255, 150, 30]);
  for (let x = 28; x < 226; x += 22) c.rect(x, 56, x + 10, 60, [255, 215, 150], [255, 190, 110]);    // lit portholes of the crew deck
  for (let x = 2; x < 268; x++) c.px(x, 62, [255, 60, 200], [255, 40, 190], 200);           // a magenta band under the roof
  c.rect(0, 22, 8, 40, [255, 120, 40], [255, 100, 30]);
  c.text(lifeText('hauler'), 120, 44, [200, 200, 210], [120, 120, 130], lifeFont('bold'), true);
  return { c, wheels: [], head: [276, 32], tail: [2, 30], flyer: true, beacons: [[140, 67, [255, 40, 40]]] };
}

const KINDS = { boxy, classic, wedge, truck, ambulance, moto, flyer, hauler };

/** Build every kind into one sheet. */
export function makeTrafficSheet() {
  const items = [];
  const add = (c, ax, ay) => { items.push({ c, ax, ay }); return items.length - 1; };
  const kinds = {};
  const wheels = {};
  for (const name in KINDS) {
    const k = KINDS[name]();
    const body = add(k.c, k.c.w / 2, 0);
    let flash = null;
    if (k.beacons) {
      flash = [0, 1].map((f) => {
        const fc = canvas(k.c.w, k.c.h);
        k.beacons.forEach(([x, y, col], i) => {
          const on = (i + f) % 2 === 0;
          fc.rect(x - 4, y - 2, x + 4, y + 2, on ? col : col.map((v) => v * 0.3), on ? col : null, 240);
        });
        return add(fc, k.c.w / 2, 0);
      });
    }
    for (const w of k.wheels) {
      const key = w[2] + ':' + k.wheel;
      if (wheels[key] === undefined) { const wf = wheelFrame(w[2], k.wheel); wheels[key] = add(wf.c, wf.ax, wf.ay); }
    }
    kinds[name] = {
      body, flash, w: k.c.w, h: k.c.h, flyer: !!k.flyer, ownCab: !!k.ownCab,
      wheels: k.wheels.map(([x, y, r]) => [x - k.c.w / 2, y, wheels[r + ':' + k.wheel]]),
      head: k.head ? [k.head[0] - k.c.w / 2, k.head[1]] : null, tail: [k.tail[0] - k.c.w / 2, k.tail[1]],
      beacons: (k.beacons || []).map(([x, y, col]) => [x - k.c.w / 2, y, col]),
    };
  }
  // shelf pack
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
      sd.normal[di + 2] = c.gl[yy * c.w + xx];
    }
    return { x: px, y: py, w: c.w, h: c.h, ax: it.ax, ay: it.ay };
  });
  return { sd, kinds };
}
