// AZAHAR art - FLEET: the vehicles of the street built in LONCHAS. Side views at the people's scale (57 px = 1.75 m,
// M px a metre), each vehicle a stack of flat parts with air between them (true depth through sprite.dz):
//
//   far      the far side seen through the windows: its window seals, pillars and roof lining (it slides against the
//            near side as the camera moves: the car has a width)
//   inside   seats, dashboard with its lit gauges, steering wheel, the driver (and a passenger)
//   chassis  the frame rails, the exhaust or the battery slab, the fuel tank: what shows under the body
//   engine   the engine block, radiator, hoses (or the motors and the orange cables of an electric one): hidden by the
//            body until the body is broken
//   body     the shell: wings, roof, pillars, bumpers, its own cards (taxi roof lamp, wing, livery box, cab)
//   doors    each door on its own (panel gap, handle, window frame), the window glass on its own (see-through)
//   lamps    head and tail lamps, each its own little part        wheels   near and far, turning
// Every part is one PIECE for the destruction session: 'vehiculo-<material>-<part>' (materials of
// src/destruct/materials.js: chapa, metal, cristal, plastico, tela, neon). Volume only through the stack: every
// part is flat, painted in flat panels (no shading of relief).
//
//   makeFleet(list) -> { sd, vehicles: [{ id, model, dir, w, h, lift, parts: [{ part, material, name, frame, dz,
//                         blend, alpha, wheel: [dx, dy, r] | null, far }], head: [[dx, dy]], tail: [[dx, dy]],
//                         under: [dx, dy] | null, thrust: [[dx, dy]] }] }
//   list: [{ id, model, dir: 1 | -1, seed, paint: [r, g, b] sRGB, paint2?, ... }]   models: MODELS
// Each vehicle is baked facing its own direction (its words read the right way). Anchors: bottom centre of the
// vehicle for every part (wheels: their hub), so all the parts of a vehicle sit at the same (x, y). Deterministic.

import { createSpriteData } from '../spritedata.js';
import { layoutText, measureText } from '../font.js';
import { lifeText, lifeFont } from '../../life/texts.js';
import { GLOSS } from '../palette.js';

/** px per metre at the street's scale */
export const M = 32.5;

// GLOSS (normal.B) on the scale agreed with the optics session, which traces reflections from it: glass and screens
// 0.93 - 1 (a sharp mirror), car paint and chrome 0.80 - 0.90, plastic 0.60 - 0.72 (soft), matte <= 0.30 (none)
const PACT = { paint: 0.84, metal: 0.88, glass: 0.95, plastic: 0.62 };
const G = (k) => Math.round((PACT[k] === undefined ? GLOSS[k] : PACT[k]) * 255);
const clamp8 = (v) => Math.max(0, Math.min(255, Math.round(v)));
const mul = (c, k) => [clamp8(c[0] * k), clamp8(c[1] * k), clamp8(c[2] * k)];
const mix = (a, b, t) => [clamp8(a[0] + (b[0] - a[0]) * t), clamp8(a[1] + (b[1] - a[1]) * t), clamp8(a[2] + (b[2] - a[2]) * t)];
const hash = (x, y, s) => {
  let h = (Math.imul(x | 0, 0x9E3779B1) ^ Math.imul(y | 0, 0x85EBCA77) ^ Math.imul(s | 0, 0xC2B2AE3D)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297A2D39) >>> 0; h ^= h >>> 15;
  return (h >>> 8) / 16777216;
};
function inPoly(pts, x, y) {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}

// materials of the paint shop (sRGB)
const RUB = [20, 20, 24], RUB_L = [40, 40, 46], CHROME = [196, 202, 212], CHROME_D = [120, 126, 136], DARK = [30, 30, 36];
const PLAST = [34, 34, 40], SEAL = [14, 14, 18], TRIM = [30, 28, 32], LINING = [58, 56, 58], IRON = [44, 44, 50];
const HEAD = [255, 246, 222], HEAD_E = [255, 236, 200], BLADE = [210, 236, 255], BLADE_E = [180, 224, 255];
const TAIL = [230, 30, 34], TAIL_E = [255, 34, 30], AMBER = [255, 150, 30];

/** a canvas that draws facing right; mirror flips it for vehicles going left (words are drawn the right way) */
export function canvas(w, h, mirror = false) {
  const alb = new Uint8ClampedArray(w * h * 4), emi = new Uint8ClampedArray(w * h * 4), gl = new Uint8Array(w * h);
  const c = {
    w, h, alb, emi, gl, mirror,
    /** x, y facing right; y = height above the road (0 = bottom row) */
    px(x, y, col, e, g = 100) {
      x = Math.round(x); y = Math.round(y);
      if (c.mirror) x = w - 1 - x;
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const j = (h - 1 - y) * w + x, i = j * 4;
      alb[i] = col[0]; alb[i + 1] = col[1]; alb[i + 2] = col[2]; alb[i + 3] = 255;
      if (e) { emi[i] = e[0]; emi[i + 1] = e[1]; emi[i + 2] = e[2]; } else { emi[i] = emi[i + 1] = emi[i + 2] = 0; }
      gl[j] = g;
    },
    has(x, y) {
      x = Math.round(x); y = Math.round(y);
      if (c.mirror) x = w - 1 - x;
      return x >= 0 && y >= 0 && x < w && y < h && alb[((h - 1 - y) * w + x) * 4 + 3] > 0;
    },
    rect(x0, y0, x1, y1, col, e, g) { for (let y = Math.ceil(y0); y < y1; y++) for (let x = Math.ceil(x0); x < x1; x++) c.px(x, y, col, e, g); },
    poly(pts, col, e, g) {
      let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity;
      for (const [x, y] of pts) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
      for (let y = Math.floor(y0); y <= y1; y++) for (let x = Math.floor(x0); x <= x1; x++) if (inPoly(pts, x + 0.5, y + 0.5)) c.px(x, y, col, e, g);
    },
    disc(cx, cy, r, col, e, g) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) c.px(x, y, col, e, g); },
    ring(cx, cy, r0, r1, col, e, g) { for (let y = Math.floor(cy - r1); y <= cy + r1; y++) for (let x = Math.floor(cx - r1); x <= cx + r1; x++) { const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2; if (d <= r1 * r1 && d >= r0 * r0) c.px(x, y, col, e, g); } },
    line(x0, y0, x1, y1, col, e, g) {
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
      for (let k = 0; k <= n; k++) c.px(x0 + (x1 - x0) * k / n, y0 + (y1 - y0) * k / n, col, e, g);
    },
    /** text centred on cx, its cap line at y (always reads left to right) */
    text(str, cx, y, col, e, font, g = 110) {
      const tw = measureText(str, font).w;
      const m = c.mirror;
      const x = Math.round((m ? w - 1 - cx : cx) - tw / 2);
      c.mirror = false;
      layoutText(str, font, 0, 0, {}, (gq, gx, gy) => {
        for (let yy = 0; yy < gq.rows.length; yy++) for (let xx = 0; xx < gq.w; xx++) if ((gq.rows[yy] >> xx) & 1) c.px(x + gx + xx, y - (gy + gq.y0 + yy), col, e, g);
      });
      c.mirror = m;
      return tw;
    },
  };
  return c;
}

// --------------------------------------------------------------------------------------------- the models
// Car-like models as data (x from the tail 0 to the nose L, y above the road): the body outline(s), the window
// polygons, the door cuts, wheels, lamps, seats. Points were laid out by hand on a 1 m = 32.5 px grid.
const CARS = {
  // a tall city box (kei class): two-tone, square lamps
  kei: { L: 112, H: 56, r: 9, wx: [20, 92], clear: 7, belt: 31,
    bodies: [{ part: 'carroceria', pts: [[2, 7], [0, 10], [0, 44], [3, 51], [8, 54], [74, 54], [80, 51], [95, 34], [106, 31], [110, 29], [111, 24], [111, 10], [108, 7]] }],
    glass: [[[4, 33], [5, 46], [8, 50], [21, 50], [21, 33]], [[25, 33], [25, 51], [53, 51], [53, 33]], [[57, 33], [57, 51], [73, 51], [78, 48], [91, 33]]],
    doors: [[23, 55], [55, 82]], bumpers: [[0, 5, 7, 15], [107, 112, 7, 15]],
    head: [104, 22, 111, 28], tail: [0, 22, 3, 36], seats: [38, 68], driver: 68, dash: [80, 93, 30, 34],
    engine: 'front', wheel: 'steel', mirror: [84, 36], hood: 96 },
  // a saloon of the nineties
  sedan: { L: 150, H: 49, r: 10, wx: [28, 121], clear: 7, belt: 32,
    bodies: [{ part: 'carroceria', pts: [[2, 8], [0, 11], [0, 27], [2, 31], [34, 32], [48, 45], [56, 47], [92, 47], [100, 44], [112, 33], [140, 30], [147, 27], [149, 22], [149, 11], [146, 8]] }],
    glass: [[[41, 33], [50, 43], [57, 45], [73, 45], [73, 33]], [[76, 33], [76, 45], [92, 45], [99, 42], [108, 33]]],
    doors: [[43, 75], [75, 109]], bumpers: [[0, 4, 8, 16], [145, 150, 8, 16]],
    head: [142, 21, 149, 26], tail: [0, 20, 3, 28], seats: [58, 90], driver: 90, dash: [100, 113, 31, 35],
    engine: 'front', wheel: 'alloy', mirror: [104, 35], hood: 110, trunk: 40 },
  // an estate of the seventies: chrome, whitewalls, a wood panel
  wagon: { L: 156, H: 48, r: 10, wx: [30, 124], clear: 8, belt: 31,
    bodies: [{ part: 'carroceria', pts: [[2, 9], [0, 12], [0, 38], [3, 44], [10, 46], [100, 46], [108, 44], [118, 32], [146, 29], [153, 26], [155, 21], [155, 12], [152, 9]] }],
    glass: [[[5, 32], [6, 40], [11, 43], [42, 43], [42, 32]], [[45, 32], [45, 43], [76, 43], [76, 32]], [[79, 32], [79, 43], [103, 43], [106, 41], [114, 32]]],
    doors: [[44, 78], [78, 112]], bumpers: [[0, 5, 8, 16], [150, 156, 8, 16]],
    head: [150, 19, 155, 25], tail: [0, 22, 3, 34], seats: [60, 94], driver: 94, dash: [104, 117, 30, 34],
    engine: 'front', wheel: 'white', mirror: [110, 34], chrome: true, wood: [14, 25], hood: 113 },
  // a low electric coupe: one long scissor door, a canopy, neon and light blades
  coupe: { L: 148, H: 42, r: 10, wx: [28, 120], clear: 5, belt: 28,
    bodies: [{ part: 'carroceria', pts: [[2, 6], [0, 9], [0, 24], [3, 29], [30, 31], [56, 40], [64, 41], [86, 41], [102, 35], [118, 27], [142, 22], [147, 18], [147, 9], [144, 6]] }],
    glass: [[[42, 30], [57, 38], [64, 39], [85, 39], [100, 33], [110, 28], [42, 28]]],
    doors: [[50, 108]], bumpers: [[0, 4, 6, 12], [143, 148, 6, 12]],
    head: [134, 15, 147, 18], tail: [0, 17, 5, 27], seats: [74, 95], driver: 95, dash: [100, 113, 27, 31],
    engine: 'ev', wheel: 'neon', mirror: [104, 31], neon: true, wing: true, hood: 110, trunk: 46 },
  // a delivery van: a box with its livery, a sliding door
  van: { L: 154, H: 65, r: 10, wx: [26, 124], clear: 8, belt: 38,
    bodies: [{ part: 'carroceria', pts: [[2, 9], [0, 12], [0, 58], [3, 63], [110, 63], [118, 60], [136, 40], [150, 36], [153, 32], [153, 12], [150, 9]] }],
    glass: [[[112, 40], [112, 59], [116, 59], [121, 54], [132, 40]]],
    doors: [[70, 106], [108, 138]], bumpers: [[0, 5, 9, 17], [148, 154, 9, 17]],
    head: [145, 25, 153, 31], tail: [0, 28, 3, 46], seats: [126], driver: 126, dash: [130, 141, 37, 41],
    engine: 'front', wheel: 'steel', mirror: [134, 44], livery: 'van', cargo: true, hood: 140 },
  // a cab-over box truck
  truck: { L: 238, H: 98, r: 13, wx: [38, 66, 200], clear: 10, belt: 52,
    bodies: [{ part: 'caja', pts: [[0, 14], [0, 96], [176, 96], [176, 14]] },
      { part: 'cabina', pts: [[181, 12], [181, 84], [186, 87], [224, 87], [230, 84], [236, 64], [237, 40], [237, 12]] }],
    glass: [[[190, 54], [190, 79], [216, 79], [216, 54]], [[221, 56], [221, 80], [226, 80], [232, 62], [232, 56]]],
    doors: [[186, 219, 1]], bumpers: [[231, 238, 10, 20]],
    head: [231, 25, 237, 32], tail: [0, 18, 3, 28], seats: [206], driver: 206, dash: [217, 231, 51, 55],
    engine: 'under', wheel: 'steel', mirror: [236, 70], livery: 'truck' },
};
CARS.taxi = { ...CARS.sedan, taxi: true, wheel: 'steel' };

export const MODELS = [...Object.keys(CARS), 'moto', 'hover'];

// ------------------------------------------------------------------------------------------- the wheels
function drawWheel(c, cx, cy, r, style) {
  c.disc(cx, cy, r, RUB, null, 20);
  c.ring(cx, cy, r - 1.6, r - 0.6, RUB_L, null, 24);                          // the sidewall
  const rr = r * 0.66;
  if (style === 'white') {
    c.ring(cx, cy, r * 0.6, r * 0.82, [226, 224, 216], null, 60);
    c.disc(cx, cy, r * 0.56, CHROME, null, G('metal'));
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; c.line(cx + Math.cos(a) * r * 0.2, cy + Math.sin(a) * r * 0.2, cx + Math.cos(a) * r * 0.5, cy + Math.sin(a) * r * 0.5, CHROME_D, null, G('metal')); }
  } else if (style === 'alloy' || style === 'neon') {
    c.disc(cx, cy, rr, style === 'neon' ? [16, 18, 22] : [40, 40, 46], null, 80);
    c.disc(cx, cy, rr * 0.8, [58, 58, 62], null, 60);                       // the brake disc behind the spokes
    c.rect(cx - rr * 0.75, cy + rr * 0.2, cx - rr * 0.35, cy + rr * 0.6, style === 'neon' ? [255, 60, 180] : [190, 30, 30], null, 120);   // calliper
    const sp = style === 'neon' ? [70, 76, 86] : CHROME;
    for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2 + 0.3; c.line(cx + Math.cos(a) * 1.2, cy + Math.sin(a) * 1.2, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, sp, null, G('metal')); }
    c.ring(cx, cy, rr - 0.9, rr + 0.2, style === 'neon' ? [90, 240, 255] : CHROME, style === 'neon' ? [60, 220, 255] : null, G('metal'));
  } else {                                                                  // steel with a hub cap
    c.disc(cx, cy, rr, [72, 74, 80], null, G('iron'));
    for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; c.disc(cx + Math.cos(a) * rr * 0.62, cy + Math.sin(a) * rr * 0.62, 0.9, [36, 36, 40], null, 40); }
    c.disc(cx, cy, rr * 0.38, [140, 144, 152], null, G('metal'));
  }
  c.disc(cx, cy, Math.max(1, r * 0.12), [30, 30, 34], null, 60);
}

// --------------------------------------------------------------------------------------------- a car
function buildCar(spec, look, mk) {
  const { L, r, wx, clear, belt } = spec, W = L + 4, H = spec.H + 4, X = (x) => x + 2;   // a margin of 2
  const bodyCv = {}, doorsCv = [];
  for (const b of spec.bodies) bodyCv[b.part] = bodyCv[b.part] || mk(b.part, 'chapa', W, H);
  spec.doors.forEach((d, i) => { doorsCv[i] = mk('puerta', 'chapa', W, H); });
  const glass = mk('ventanilla', 'cristal', W, H), far = mk('interior-lejano', 'plastico', W, H), inside = mk('asiento', 'tela', W, H);
  const dash = mk('salpicadero', 'plastico', W, H), chassis = mk('chasis', 'metal', W, H), engine = mk(spec.engine === 'ev' ? 'bateria' : 'motor', 'metal', W, H);
  const head = mk('faro', 'cristal', W, H), tail = mk('piloto', 'plastico', W, H), driver = mk('conductor', 'tela', W, H);
  const bumper = mk('parachoques', spec.chrome ? 'metal' : 'plastico', W, H);
  const capo = spec.hood ? mk('capo', 'chapa', W, H) : null, trunk = spec.trunk ? mk('maletero', 'chapa', W, H) : null;

  const paintOf = (x, y, region) => {
    let col = look.paint;
    if (look.paint2 && y >= (look.twoY || belt)) col = look.paint2;
    if (region >= 10 && look.oddDoor === region - 10) col = look.oddPaint;
    if (spec.taxi) col = y >= belt - 7 ? look.paint2 || [24, 24, 28] : look.paint;
    if (spec.wood && y >= spec.wood[0] && y <= spec.wood[1] && x > wx[0] + r + 3 && x < wx[wx.length - 1] - r - 3) {
      const grain = hash(Math.floor(x / 9), y, 7) < 0.3 ? 0.82 : (hash(x, y, 8) < 0.1 ? 0.9 : 1);
      return [mul([128, 80, 44], grain), G('wood')];
    }
    let k = 1;
    if (y < clear + 4) return [mul(PLAST, 1 + hash(x, y, 3) * 0.1), G('plastic')];           // the rocker cladding
    if (y === belt - 4) k = 1.22;                                                              // the swage line
    else if (y === belt - 5) k = 0.86;
    if (look.grime && y < clear + 12 && hash(x, y, 11) < look.grime * (1 - (y - clear) / 12)) k *= 0.78;
    if (look.rust && hash(Math.floor(x / 3), Math.floor(y / 2), 13) < look.rust * (y < clear + 10 ? 3 : 0.6)) return [mix([120, 60, 30], [80, 40, 22], hash(x, y, 14)), G('rust')];
    return [mul(col, k), look.gloss || G('paint')];
  };

  // ---- the shell, the doors, the glass: one pass over the outline
  const region = new Int8Array(W * H).fill(-1);       // -1 nothing, 0.. a body, 10 + i a door, 20 glass, 30 an arch
  const R = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : region[y * W + x]);
  /** the part a texel of the shell belongs to (null outside it) */
  const partAt = (x, y) => {
    const g = R(x, y);
    if (g < 0 || g >= 20) return null;
    if (g >= 10) return doorsCv[g - 10];
    if (capo && x - 2 >= spec.hood && y >= belt - 8) return capo;
    if (trunk && x - 2 <= spec.trunk && y >= belt - 8) return trunk;
    return bodyCv[spec.bodies[g].part];
  };
  const arch = (x, y) => wx.some((w) => (x + 0.5 - X(w)) ** 2 + (y + 0.5 - r) ** 2 <= (r + 2.2) ** 2 && y < r + 8);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const cx = x - 2 + 0.5, cy = y + 0.5;
    const bi = spec.bodies.findIndex((b) => inPoly(b.pts, cx, cy));
    if (bi < 0) continue;
    if (arch(x, y)) { region[y * W + x] = 30; continue; }
    if (spec.glass.some((g) => inPoly(g, cx, cy))) { region[y * W + x] = 20; continue; }
    const di = spec.doors.findIndex((d) => cx > d[0] + 0.5 && cx < d[1] - 0.5 && (d[2] === undefined || d[2] === bi) && y > clear);
    region[y * W + x] = di >= 0 ? 10 + di : bi;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = region[y * W + x];
    if (g < 0 || g === 30) continue;
    const xx = x - 2;
    if (g === 20) {
      // the glass: dark, with a soft reflection band across it (the street's light on it); see-through (alpha)
      const band = Math.abs(((xx * 0.55 + y) % 26) - 13) < 2.2 ? 1 : 0;
      glass.px(x, y, band ? [52, 64, 82] : [22, 28, 40], null, G('glass'));
      continue;
    }
    const nb = [R(x - 1, y), R(x + 1, y), R(x, y - 1), R(x, y + 1)];
    let [col, gl] = paintOf(xx, y, g);
    if (nb.some((n) => n < 0 || n === 30)) col = mul(col, 0.55);                  // the outline of the shell
    else if (nb.some((n) => n === 20)) { col = SEAL; gl = 30; }                    // the window seals
    else if (g >= 10 && nb.some((n) => n !== g)) col = mul(col, 0.45);              // the panel gap round a door
    partAt(x, y).px(x, y, col, null, gl);
  }
  const body = bodyCv[spec.bodies[spec.bodies.length - 1].part];   // the cab of a truck, the shell of a car

  // ---- bumpers, trims, lamps
  for (const [x0, x1, y0, y1] of spec.bumpers) bumper.rect(X(x0), y0, X(x1), y1, spec.chrome ? CHROME : PLAST, null, spec.chrome ? G('metal') : G('plastic'));
  if (spec.chrome) for (let x = X(4); x < X(L - 4); x++) if (R(x, belt - 1) >= 0 && R(x, belt - 1) < 20) partAt(x, belt - 1).px(x, belt - 1, CHROME, null, G('metal'));
  const [hx0, hy0, hx1, hy1] = spec.head;
  if (spec.neon) { head.rect(X(hx0), hy0, X(hx1), hy1, BLADE, BLADE_E, G('glass')); head.rect(X(hx0) - 1, hy0 - 1, X(hx1), hy0, DARK, null, 60); }
  else {
    head.rect(X(hx0), hy0, X(hx1), hy1, CHROME_D, null, G('metal'));
    head.rect(X(hx0) + 1, hy0 + 1, X(hx1), hy1 - 1, HEAD, HEAD_E, G('glass'));
    head.rect(X(hx0) - 2, hy0 - 3, X(hx0) + 1, hy0 - 1, AMBER, [200, 110, 20], G('glass'));      // the indicator
  }
  const [tx0, ty0, tx1, ty1] = spec.tail;
  tail.rect(X(tx0), ty0, X(tx1), ty1, TAIL, TAIL_E, G('plastic'));
  tail.rect(X(tx0), ty0, X(tx1), ty0 + 2, [255, 255, 255], [200, 200, 200], G('plastic'));    // the reversing lamp
  if (spec.neon) for (let x = X(4); x < X(L - 6); x++) { const g = R(x, 14); if (g >= 0 && g < 20) partAt(x, 14).px(x, 14, look.neon, look.neon, 200); }
  if (spec.wing) { body.poly([[X(1), 30], [X(1), 34], [X(18), 35], [X(20), 33], [X(6), 31]], DARK, null, G('plastic')); body.rect(X(8), 30, X(10), 34, DARK, null, 60); }
  if (spec.wood) for (const y of [spec.wood[0] - 1, spec.wood[1] + 1]) for (let x = X(wx[0] + r + 3); x < X(wx[wx.length - 1] - r - 3); x++) { const g = R(x, y); if (g >= 0 && g < 20) partAt(x, y).px(x, y, CHROME, null, G('metal')); }
  // the mirror, the handles, the fuel flap, the aerial
  if (spec.mirror) { const [mx, my] = spec.mirror; doorsCv[doorsCv.length - 1].poly([[X(mx - 3), my], [X(mx - 3), my + 4], [X(mx + 2), my + 5], [X(mx + 3), my + 1]], look.paint, null, G('paint')); doorsCv[doorsCv.length - 1].rect(X(mx - 3), my, X(mx - 2), my + 4, DARK); }
  spec.doors.forEach((d, i) => doorsCv[i].rect(X(d[1] - 7), belt - 7, X(d[1] - 3), belt - 6, spec.chrome ? CHROME : DARK, null, G('metal')));
  body.rect(X(wx[0] + r + 4), belt - 9, X(wx[0] + r + 8), belt - 6, mul(look.paint, 0.7), null, G('paint'));
  if (!spec.taxi && spec.bodies.length === 1) body.line(X(spec.glass[0][0][0] + 2), spec.H - 2, X(spec.glass[0][0][0] - 2), spec.H + 1, DARK, null, 60);

  // the number plate on the tail (lit, a little glow on the cyber ones), the amber side markers
  if (spec.bodies.length === 1) {
    const py = spec.tail[1] - 6, pc = spec.neon ? [170, 240, 255] : [226, 224, 200];
    body.rect(X(0), py, X(2), py + 5, pc, spec.neon ? [60, 120, 140] : [40, 40, 30], G('plastic'));
    body.rect(X(L - 9), clear + 9, X(L - 6), clear + 11, AMBER, [180, 100, 20], G('glass'));
    body.rect(X(3), clear + 9, X(6), clear + 11, [200, 40, 30], [150, 20, 20], G('glass'));
  }
  if (look.accentLine) for (let x = X(6); x < X(L - 6); x++) { const g = R(x, belt - 4); if (g >= 0 && g < 20) partAt(x, belt - 4).px(x, belt - 4, look.accentLine, mul(look.accentLine, 0.8), 200); }

  // ---- the liveries
  if (spec.taxi) {
    for (let x = X(8); x < X(L - 8); x++) {
      const g = R(x, belt - 5), g2 = R(x, belt - 6);
      const on = ((x >> 1) & 1) === 0;
      if (g >= 0 && g < 20) partAt(x, belt - 5).px(x, belt - 5, on ? [235, 235, 230] : [24, 24, 28], null, G('paint'));
      if (g2 >= 0 && g2 < 20) partAt(x, belt - 6).px(x, belt - 6, on ? [24, 24, 28] : [235, 235, 230], null, G('paint'));
    }
    doorsCv[1].text('タクシー', X((spec.doors[1][0] + spec.doors[1][1]) / 2), belt - 10, [24, 24, 28], null, lifeFont('small'));
    // the roof lamp: its own little part
    const andon = mk('lampara', 'plastico', W, H), ax = X(76);
    andon.rect(ax - 10, spec.H - 1, ax + 10, spec.H + 1, DARK, null, 60);
    andon.poly([[ax - 9, spec.H + 1], [ax - 8, spec.H + 3], [ax + 8, spec.H + 3], [ax + 9, spec.H + 1]], [255, 210, 80], [255, 190, 60], G('plastic'));
    andon.rect(ax - 6, spec.H + 1, ax + 6, spec.H + 2, [255, 245, 200], [255, 235, 180], G('plastic'));
  }
  if (spec.livery === 'van') {
    const names = lifeText('vanNames'), name = names[look.seed % names.length];
    const x0 = 8, x1 = spec.doors[0][0] - 2, cx = (x0 + x1) / 2;
    body.rect(X(x0), 22, X(x1), 25, look.accent, null, G('paint'));
    body.rect(X(x0), 52, X(x1), 54, look.accent, null, G('paint'));
    const words = String(name).split(' ');
    const font = lifeFont('small');
    let y = words.length > 1 ? 47 : 42;
    for (const wd of words) { body.text(wd, X(cx), y, mul(look.accent, 0.6), null, font); y -= 10; }
    doorsCv[0].disc(X((spec.doors[0][0] + spec.doors[0][1]) / 2), 40, 9, look.accent, null, G('paint'));
    doorsCv[0].disc(X((spec.doors[0][0] + spec.doors[0][1]) / 2), 40, 6, look.paint, null, G('paint'));
    doorsCv[0].text('夜', X((spec.doors[0][0] + spec.doors[0][1]) / 2), 44, mul(look.accent, 0.6), null, lifeFont('small'));
    doorsCv[0].rect(X(spec.doors[0][0] + 3), 30, X(spec.doors[0][1] - 3), 31, mul(look.paint, 0.8));      // the sliding door's rail
  }
  if (spec.livery === 'truck') {
    const box = bodyCv.caja, [l1, l2] = lifeText('truck');
    box.rect(X(0), 30, X(176), 78, look.accent, null, G('paint'));
    box.rect(X(0), 76, X(176), 79, [250, 190, 60], null, G('paint')); box.rect(X(0), 29, X(176), 32, [250, 190, 60], null, G('paint'));
    box.disc(X(30), 54, 18, [245, 245, 240], null, G('paint')); box.disc(X(30), 54, 14, look.accent, null, G('paint'));
    box.text('竜', X(30), 59, [250, 190, 60], null, lifeFont('bold'));
    box.text(l1, X(108), 66, [245, 245, 240], null, lifeFont('bold'));
    box.text(l2, X(108), 48, [250, 190, 60], null, lifeFont('small'));
    for (let x = 0; x < 176; x += 22) box.rect(X(x), 14, X(x + 1), 96, mul(look.paint, 0.78), null, G('paint'));   // the ribs of the box
    box.rect(X(0), 94, X(176), 96, mul(look.paint, 1.1), null, G('paint'));
    for (let x = 6; x < 172; x += 40) box.px(X(x), 18, AMBER, AMBER, 200);                     // the side markers
  }

  // ---- the far side seen through the glass: seals, pillars, roof lining (dark), the far windows open
  const top = Math.max(...spec.bodies.map((b) => Math.max(...b.pts.map((p) => p[1]))));
  for (let y = belt - 3; y < H; y++) for (let x = 0; x < W; x++) {
    const g = R(x, y);
    if (g < 0 || g === 30 || (spec.bodies.length > 1 && g === 0)) continue;
    const edge = g !== 20 || [R(x - 2, y), R(x + 2, y), R(x, y - 2), R(x, y + 2)].some((n) => n !== 20);
    if (!edge) continue;
    far.px(x, y, y > top - 5 ? LINING : TRIM, null, 40);
  }

  // ---- the cabin: seats, dashboard, steering wheel, the driver (lit by the gauges), a passenger
  const fabric = look.seats || [44, 40, 50];
  spec.seats.forEach((sx, i) => {
    inside.poly([[X(sx - 7), belt - 7], [X(sx - 5), belt + 11], [X(sx - 1), belt + 12], [X(sx + 1), belt - 5]], fabric, null, G('cloth'));
    inside.rect(X(sx - 6), belt + 12, X(sx - 1), belt + 16, mul(fabric, 0.85), null, G('cloth'));       // the headrest
    inside.rect(X(sx - 6), belt - 9, X(sx + 9), belt - 5, mul(fabric, 0.8), null, G('cloth'));         // the cushion
    for (let y = belt - 4; y < belt + 10; y += 4) inside.px(X(sx - 3 - (y - belt) * 0.1), y, mul(fabric, 1.3), null, G('cloth'));   // the stitching
    if (i < spec.seats.length - 1 && look.passenger) {
      driver.disc(X(sx + 1), belt + 14, 3.6, [40, 34, 30], null, G('skin'));
      driver.rect(X(sx - 3), belt + 2, X(sx + 4), belt + 10, mul(look.coat || [60, 50, 70], 0.9), null, G('cloth'));
    }
  });
  const [dx0, dx1, dy0, dy1] = spec.dash;
  dash.rect(X(dx0), dy0, X(dx1), dy1, [26, 26, 30], null, G('plastic'));
  dash.poly([[X(dx1 - 1), dy1], [X(dx1 + 2), dy1 - 2], [X(dx1 + 2), dy0], [X(dx1 - 1), dy0]], [20, 20, 24], null, G('plastic'));
  const gauge = spec.neon ? [90, 230, 255] : [255, 170, 60];
  for (let k = 0; k < 4; k++) dash.px(X(dx0 + 2 + k * 2), dy1 - 1, gauge, gauge, 200);
  dash.px(X(dx0 + 3), dy1 - 2, [255, 60, 60], [255, 50, 50], 200);
  if (spec.taxi) { dash.rect(X(spec.driver + 6), belt + 3, X(spec.driver + 13), belt + 7, [40, 20, 20], null, G('plastic')); dash.rect(X(spec.driver + 7), belt + 4, X(spec.driver + 12), belt + 6, [255, 60, 50], [255, 40, 30], G('glass')); }   // the lit vacancy plate on the dash
  const d = spec.driver;
  dash.line(X(d + 10), belt + 1, X(d + 13), belt + 8, [22, 22, 26], null, G('plastic'));          // the steering wheel, side on
  dash.line(X(d + 11), belt + 1, X(d + 14), belt + 8, [40, 40, 46], null, G('plastic'));
  const coat = look.coat || [50, 46, 62], skin = look.skin || [150, 104, 80];
  driver.rect(X(d - 4), belt + 1, X(d + 5), belt + 10, coat, null, G('cloth'));                 // shoulders
  driver.line(X(d + 4), belt + 7, X(d + 11), belt + 4, coat, null, G('cloth'));                 // the arm to the wheel
  driver.disc(X(d + 1), belt + 14, 3.8, skin, null, G('skin'));
  driver.rect(X(d - 2), belt + 15, X(d + 3), belt + 19, look.hair || [24, 20, 20], null, G('cloth'));
  driver.px(X(d + 4), belt + 14, mix(skin, gauge, 0.5), mul(gauge, 0.35), G('skin'));          // the gauges light the face
  driver.px(X(d + 4), belt + 13, mix(skin, gauge, 0.4), mul(gauge, 0.25), G('skin'));
  if (spec.cargo) for (let x = 12; x < spec.doors[0][1] - 4; x += 15) {                          // parcels in the back of the van
    const h = 10 + Math.floor(hash(x, 1, look.seed) * 14);
    inside.rect(X(x), clear + 2, X(x + 13), clear + 2 + h, [150, 110, 70], null, G('matte'));
    inside.rect(X(x), clear + 2 + h - 3, X(x + 13), clear + 2 + h - 2, [190, 160, 110], null, G('matte'));
  }

  // ---- the chassis: rails, cross members, exhaust or battery, fuel tank, springs
  const xa = wx[0] - r, xb = wx[wx.length - 1] + r;
  chassis.rect(X(xa), clear - 3, X(xb), clear + 1, IRON, null, G('iron'));
  for (let x = xa + 6; x < xb; x += 14) chassis.rect(X(x), clear - 4, X(x + 2), clear + 1, mul(IRON, 1.2), null, G('iron'));
  if (spec.engine === 'ev' || look.ev) {
    chassis.rect(X(wx[0] + r + 2), clear - 4, X(wx[wx.length - 1] - r - 2), clear + 1, [42, 48, 62], null, G('metal'));
    for (let x = wx[0] + r + 6; x < wx[wx.length - 1] - r - 4; x += 8) chassis.px(X(x), clear - 2, [80, 230, 255], [60, 210, 255], 200);
  } else {
    chassis.rect(X(1), clear - 3, X(wx[0]), clear - 1, [80, 80, 86], null, G('metal'));
    chassis.rect(X(0), clear - 3, X(3), clear - 1, CHROME, null, G('metal'));
    chassis.rect(X(wx[0] + r + 3), clear - 4, X(wx[0] + r + 21), clear + 1, [70, 72, 78], null, G('metal'));
  }
  for (const w of wx) for (let y = r - 2; y < clear + 8; y += 2) chassis.line(X(w - 3), y, X(w + 3), y + 1, [96, 92, 70], null, G('metal'));
  if (look.underglow) for (let x = xa + 4; x < xb - 4; x++) chassis.px(X(x), clear - 4, look.underglow, look.underglow, 200);

  // ---- the engine (hidden by the body until it breaks)
  const ef = spec.engine;
  if (ef === 'front') {
    const e0 = Math.min(spec.dash[0] + 8, wx[wx.length - 1] - 2), e1 = L - 6;
    engine.rect(X(e0), clear + 3, X(e1), belt - 3, [62, 64, 70], null, G('iron'));
    engine.rect(X(e0 + 2), belt - 7, X(e1 - 6), belt - 3, [96, 98, 106], null, G('metal'));    // the cylinder head
    for (let x = e0 + 3; x < e1 - 6; x += 4) engine.rect(X(x), belt - 7, X(x + 1), belt - 3, [130, 134, 142], null, G('metal'));
    engine.rect(X(e1 - 1), clear + 4, X(e1 + 3), belt - 4, [44, 48, 54], null, G('metal'));   // the radiator
    for (let y = clear + 5; y < belt - 4; y += 2) engine.rect(X(e1 - 1), y, X(e1 + 3), y + 1, [70, 76, 84], null, G('metal'));
    engine.disc(X(e1 - 4), clear + 8, 3, [36, 36, 40], null, G('plastic'));
    engine.line(X(e0 + 2), belt - 2, X(e1 - 2), clear + 6, [200, 90, 40], null, G('plastic'));     // a hose
    engine.rect(X(e0 + 1), clear + 3, X(e0 + 7), clear + 9, [30, 30, 34], null, G('plastic'));    // the battery
    engine.px(X(e0 + 2), clear + 9, [220, 40, 40]); engine.px(X(e0 + 5), clear + 9, [40, 40, 44]);
  } else if (ef === 'ev') {
    for (const w of wx) engine.disc(X(w), r + 1, r * 0.75, [90, 94, 102], null, G('metal'));
    const e0 = wx[wx.length - 1] - r - 18, e1 = wx[wx.length - 1] - r - 2;
    engine.rect(X(e0), clear + 2, X(e1), clear + 12, [60, 64, 72], null, G('metal'));
    engine.line(X(e0), clear + 8, X(wx[0] + r), clear + 3, [255, 120, 20], null, G('plastic'));  // the orange cables of high voltage
    engine.line(X(e0), clear + 9, X(wx[0] + r), clear + 4, [255, 120, 20], null, G('plastic'));
    engine.text('充', X(e0 + 8), clear + 11, [255, 200, 60], [200, 150, 40], lifeFont('small'));
  } else if (ef === 'under') {
    const e0 = 186, e1 = 226;
    engine.rect(X(e0), clear + 4, X(e1), clear + 34, [58, 60, 66], null, G('iron'));
    for (let x = e0 + 3; x < e1 - 3; x += 5) engine.rect(X(x), clear + 28, X(x + 2), clear + 34, [110, 114, 120], null, G('metal'));
    engine.rect(X(e1 - 2), clear + 6, X(e1 + 6), clear + 30, [44, 48, 54], null, G('metal'));
    chassis.rect(X(100), clear - 2, X(140), clear + 10, [150, 154, 160], null, G('metal'));   // the fuel tank
    for (let x = 102; x < 140; x += 6) chassis.rect(X(x), clear - 2, X(x + 1), clear + 10, [110, 114, 120], null, G('metal'));
    for (const x0 of [12, 82, 144]) for (const y of [clear + 1, clear + 5]) chassis.rect(X(x0), y, X(x0 + 20), y + 1.5, [150, 150, 156], null, G('metal'));   // side guards
  }

  // ---- the wheels: frames of their own
  const wheels = [];
  const wf = mk(null, null, Math.ceil(r) * 2 + 1, Math.ceil(r) * 2 + 1, true);
  drawWheel(wf.c, wf.c.w / 2, wf.c.h / 2, r, spec.wheel);
  for (const w of wx) wheels.push({ dx: look.dir > 0 ? X(w) - W / 2 : W / 2 - X(w), dy: r, r, frame: wf });
  return { W, H, wheels, lamps: { head: [(hx0 + hx1) / 2 + 2, (hy0 + hy1) / 2], tail: [(tx0 + tx1) / 2 + 2, (ty0 + ty1) / 2] } };
}

// --------------------------------------------------------------------------------------------- a motorbike
function buildMoto(look, mk) {
  const L = 70, W = L + 4, H = 64, X = (x) => x + 2, r = 10, wx = [13, 57];
  const frame = mk('chasis', 'metal', W, H), motor = mk('motor', 'metal', W, H), shell = mk('carroceria', 'chapa', W, H);
  const seat = mk('asiento', 'tela', W, H), rider = mk('conductor', 'tela', W, H), head = mk('faro', 'cristal', W, H), tail = mk('piloto', 'plastico', W, H);
  frame.line(X(13), r, X(30), 22, CHROME_D, null, G('metal')); frame.line(X(13), r + 1, X(30), 23, CHROME_D, null, G('metal'));   // swingarm
  frame.line(X(57), r, X(50), 36, CHROME, null, G('metal')); frame.line(X(56), r, X(49), 36, CHROME, null, G('metal'));         // fork
  frame.line(X(30), 22, X(50), 34, IRON, null, G('iron')); frame.line(X(30), 23, X(50), 35, IRON, null, G('iron'));
  frame.line(X(22), 16, X(14), 22, [96, 92, 70], null, G('metal'));                                                             // the shock
  motor.rect(X(26), 12, X(42), 25, [70, 72, 78], null, G('iron'));
  for (let x = 28; x < 41; x += 3) motor.rect(X(x), 18, X(x + 1), 25, [120, 124, 132], null, G('metal'));
  motor.line(X(30), 12, X(8), 15, [90, 90, 96], null, G('metal')); motor.line(X(30), 13, X(8), 16, [70, 70, 76], null, G('metal'));
  motor.rect(X(4), 14, X(10), 18, CHROME, null, G('metal'));
  shell.poly([[X(30), 26], [X(34), 34], [X(48), 36], [X(54), 32], [X(50), 26]], look.paint, null, G('paint'));              // the tank
  shell.poly([[X(48), 26], [X(52), 38], [X(58), 42], [X(62), 34], [X(58), 26]], mul(look.paint, 0.8), null, G('paint'));    // the fairing
  shell.poly([[X(10), 26], [X(12), 30], [X(26), 30], [X(28), 26]], look.paint, null, G('paint'));                           // the tail
  shell.rect(X(31), 31, X(47), 32, mul(look.paint, 1.3), null, G('paint'));
  seat.rect(X(16), 29, X(34), 33, [28, 26, 30], null, G('cloth'));
  head.rect(X(59), 34, X(63), 38, HEAD, HEAD_E, G('glass'));
  tail.rect(X(9), 27, X(12), 30, TAIL, TAIL_E, G('plastic'));
  // the rider: leaning into the handlebars, a reflective stripe on the jacket, a lit visor
  const coat = look.coat || [40, 40, 50];
  rider.poly([[X(20), 32], [X(30), 33], [X(44), 50], [X(38), 56], [X(26), 54], [X(20), 42]], coat, null, G('cloth'));
  rider.line(X(24), 44, X(38), 52, [210, 220, 200], [60, 60, 50], G('plastic'));
  rider.poly([[X(28), 33], [X(40), 30], [X(44), 22], [X(40), 21], [X(36), 28], [X(26), 30]], mul(coat, 0.8), null, G('cloth'));   // the leg
  rider.poly([[X(40), 50], [X(52), 40], [X(54), 42], [X(42), 53]], mul(coat, 0.9), null, G('cloth'));                            // the arm
  rider.disc(X(41), 58, 5.5, look.helmet || [24, 24, 30], null, G('paint'));
  rider.rect(X(42), 56, X(47), 59, [80, 240, 255], [60, 220, 255], G('glass'));
  const wf = mk(null, null, 2 * r + 1, 2 * r + 1, true);
  drawWheel(wf.c, wf.c.w / 2, wf.c.h / 2, r, 'alloy');
  const wheels = wx.map((w) => ({ dx: look.dir > 0 ? X(w) - W / 2 : W / 2 - X(w), dy: r, r, frame: wf }));
  return { W, H, wheels, lamps: { head: [63, 36], tail: [12, 28] } };
}

// --------------------------------------------------------------------------------------------- a hover car
function buildHover(look, mk) {
  const L = 146, W = L + 4, H = 46, X = (x) => x + 2;
  const shellPts = [[2, 8], [0, 14], [4, 22], [28, 26], [52, 38], [64, 40], [96, 40], [116, 32], [138, 24], [145, 18], [144, 12], [132, 8], [20, 6]];
  const glassPts = [[50, 28], [60, 36], [66, 37], [95, 37], [110, 31], [118, 27], [50, 27]];
  const shell = mk('carroceria', 'chapa', W, H), door = mk('puerta', 'chapa', W, H), glass = mk('ventanilla', 'cristal', W, H);
  const far = mk('interior-lejano', 'plastico', W, H), inside = mk('asiento', 'tela', W, H), driver = mk('conductor', 'tela', W, H);
  const under = mk('chasis', 'metal', W, H), thr = mk('motor', 'metal', W, H), head = mk('faro', 'cristal', W, H), tail = mk('piloto', 'plastico', W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const cx = x - 2 + 0.5, cy = y + 0.5;
    if (!inPoly(shellPts, cx, cy)) continue;
    const inG = inPoly(glassPts, cx, cy);
    const edge = !inPoly(shellPts, cx - 1, cy) || !inPoly(shellPts, cx + 1, cy) || !inPoly(shellPts, cx, cy - 1) || !inPoly(shellPts, cx, cy + 1);
    if (inG) {
      glass.px(x, y, Math.abs(((cx * 0.5 + y) % 24) - 12) < 2 ? [60, 70, 96] : [22, 26, 44], null, G('glass'));
      if (!inPoly(glassPts, cx - 2, cy) || !inPoly(glassPts, cx + 2, cy) || !inPoly(glassPts, cx, cy - 2) || !inPoly(glassPts, cx, cy + 2)) far.px(x, y, TRIM, null, 40);
      continue;
    }
    const nearG = inPoly(glassPts, cx - 1, cy) || inPoly(glassPts, cx + 1, cy) || inPoly(glassPts, cx, cy - 1) || inPoly(glassPts, cx, cy + 1);
    const inDoor = cx > 54 && cx < 112 && cy > 12;
    let col = cy < 12 ? mul(look.paint, 0.55) : look.paint;
    if (cy > 19 && cy < 21) col = mul(look.paint, 1.25);
    if (edge) col = mul(col, 0.55); else if (nearG) col = SEAL; else if (inDoor && (cx < 55.5 || cx > 110.5 || cy < 13)) col = mul(col, 0.45);
    (inDoor ? door : shell).px(x, y, col, null, G('paint'));
    if (y >= 24 && !nearG) far.px(x, y, TRIM, null, 40);
  }
  for (let x = X(6); x < X(140); x++) if (shell.has(x, 15) || door.has(x, 15)) (door.has(x, 15) ? door : shell).px(x, 15, look.neon, look.neon, 200);
  head.rect(X(134), 16, X(145), 19, BLADE, BLADE_E, G('glass'));
  tail.rect(X(0), 13, X(6), 20, TAIL, TAIL_E, G('plastic'));
  // the underbody plate and two thruster pods (they glow down onto the road)
  under.rect(X(16), 3, X(132), 8, [34, 36, 44], null, G('metal'));
  for (const tx of [30, 112]) {
    thr.rect(X(tx - 12), 0, X(tx + 12), 7, [60, 64, 74], null, G('metal'));
    thr.rect(X(tx - 9), 0, X(tx + 9), 2, [120, 200, 255], [90, 180, 255], 220);
    for (let x = tx - 10; x < tx + 10; x += 3) thr.rect(X(x), 3, X(x + 1), 7, [90, 96, 108], null, G('metal'));
  }
  for (let x = 20; x < 128; x++) under.px(X(x), 2, look.underglow || [130, 70, 255], look.underglow || [110, 50, 255], 200);
  inside.poly([[X(76), 22], [X(78), 36], [X(82), 37], [X(84), 23]], [36, 34, 44], null, G('cloth'));
  inside.rect(X(84), 26, X(104), 30, [20, 22, 26], null, G('plastic'));
  for (let k = 0; k < 5; k++) inside.px(X(88 + k * 3), 29, [90, 230, 255], [70, 220, 255], 200);
  const coat = look.coat || [44, 40, 58], skin = look.skin || [130, 96, 80];
  driver.rect(X(80), 28, X(89), 35, coat, null, G('cloth'));
  driver.disc(X(86), 38, 3.5, skin, null, G('skin'));
  driver.rect(X(83), 38, X(88), 42, look.hair || [200, 60, 160], null, G('cloth'));
  driver.px(X(89), 38, mix(skin, [90, 230, 255], 0.5), [30, 80, 90], G('skin'));
  return { W, H, wheels: [], lamps: { head: [145, 17], tail: [2, 16] }, thrust: [[32, 0], [114, 0]] };
}

// --------------------------------------------------------------------------------------------- the sheet
// depth of each part in WORLD px from the middle of the vehicle (negative = the near side). Halved width of a car:
// the near side at -16, the far side at +14, the cabin and the works between them.
const DZ = { capo: -15, maletero: -15, parachoques: -15.5, 'interior-lejano': 14, chasis: 3, motor: 1, bateria: 1, asiento: 5, salpicadero: 4, conductor: 7, caja: -15, cabina: -15,
  carroceria: -15, lampara: -14, puerta: -16, ventanilla: -17, faro: -16.5, piloto: -16.5, rueda: -18, 'rueda-lejana': 13 };

/** @param {Object[]} list  the vehicles to bake: { id, model, dir, seed, paint, paint2, ... } */
export function makeFleet(list) {
  const items = [];                                      // { c, ax, ay }
  const add = (c, ax, ay) => { items.push({ c, ax, ay }); return items.length - 1; };
  const vehicles = [];
  for (const look of list) {
    const parts = [];
    const cvs = [];
    const mk = (part, material, w, h, wheel = false) => {
      const c = canvas(w, h, !wheel && look.dir < 0);
      const e = { c, part, material };
      if (!wheel) cvs.push(e);
      return wheel ? e : c;
    };
    const m = look.model;
    const res = m === 'moto' ? buildMoto(look, mk) : m === 'hover' ? buildHover(look, mk) : buildCar(CARS[m], look, mk);
    // a driver on the far side of the car is right-hand drive going right; going left the driver is on the near side
    for (const e of cvs) {
      const fr = crop(e.c);
      if (!fr) continue;
      const frame = add(fr.c, e.c.w / 2 - fr.x0, -fr.y0);
      let dz = DZ[e.part] === undefined ? 0 : DZ[e.part];
      if (e.part === 'conductor' && m !== 'moto' && look.dir < 0) dz = -6;
      if (m === 'moto') dz = { chasis: 1, motor: 2, carroceria: -1, asiento: 0, conductor: -3, faro: -1.5, piloto: -1.5 }[e.part] || 0;
      parts.push({ part: e.part, material: e.material, name: `vehiculo-${e.material}-${e.part}`, frame, dz, blend: e.part === 'ventanilla' ? 'alpha' : 'opaque',
        alpha: e.part === 'ventanilla' ? 0.62 : 1, wheel: null, far: false });
    }
    if (res.wheels.length) {
      const wfr = add(res.wheels[0].frame.c, res.wheels[0].frame.c.w / 2, res.wheels[0].frame.c.h / 2);
      for (const w of res.wheels) {
        parts.push({ part: 'rueda', material: 'plastico', name: 'vehiculo-plastico-rueda', frame: wfr, dz: m === 'moto' ? -0.5 : DZ.rueda, blend: 'opaque', alpha: 1, wheel: [w.dx, w.dy, w.r], far: false });
        if (m !== 'moto') parts.push({ part: 'rueda', material: 'plastico', name: 'vehiculo-plastico-rueda', frame: wfr, dz: DZ['rueda-lejana'], blend: 'opaque', alpha: 1, wheel: [w.dx, w.dy, w.r], far: true });
      }
    }
    const fx = (x) => (look.dir > 0 ? x : res.W - x) - res.W / 2;
    vehicles.push({
      id: look.id, model: m, dir: look.dir, w: res.W, h: res.H, lift: m === 'hover' ? 16 : 0, parts,
      head: [[fx(res.lamps.head[0]), res.lamps.head[1]]], tail: [[fx(res.lamps.tail[0]), res.lamps.tail[1]]],
      under: look.underglow || m === 'hover' ? [0, 2] : null, thrust: (res.thrust || []).map(([x, y]) => [fx(x), y]),
      exhaust: m !== 'hover' && m !== 'coupe' && !look.ev ? [fx(3), CARS[m] ? CARS[m].clear - 2 : 12] : null,
      underglow: look.underglow || (m === 'hover' ? [130, 70, 255] : null),
    });
  }
  return { sd: packSheet(items, 'vehiculos'), vehicles };
}

/** Shelf-pack canvases ({ c, ax, ay }) into one SpriteData with one frame each (gloss into normal.B). */
export function packSheet(items, name, W = 1024) {
  const order = items.map((_, i) => i).sort((a, b) => items[b].c.h - items[a].c.h);
  let x = 0, y = 0, sh = 0;
  const pos = [];
  for (const i of order) { const it = items[i].c; if (x + it.w + 1 > W) { x = 0; y += sh + 1; sh = 0; } pos[i] = [x, y]; x += it.w + 1; sh = Math.max(sh, it.h); }
  const sd = createSpriteData(W, y + sh + 1);
  sd.name = name;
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
  return sd;
}

/** the bounding box of what a canvas holds, as a canvas of its own (null if empty) */
export function crop(c) {
  let x0 = c.w, x1 = -1, y0 = c.h, y1 = -1;                 // y here counts from the bottom
  for (let r = 0; r < c.h; r++) for (let x = 0; x < c.w; x++) if (c.alb[(r * c.w + x) * 4 + 3]) {
    const y = c.h - 1 - r;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1, out = canvas(w, h, false);
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const sr = c.h - 1 - (y0 + yy), si = (sr * c.w + x0 + xx) * 4, dr = h - 1 - yy, di = (dr * w + xx) * 4;
    for (let q = 0; q < 4; q++) { out.alb[di + q] = c.alb[si + q]; out.emi[di + q] = c.emi[si + q]; }
    out.gl[dr * w + xx] = c.gl[sr * c.w + x0 + xx];
  }
  return { c: out, x0, y0 };
}
