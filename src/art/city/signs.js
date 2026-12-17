// AZAHAR - city kit, signs: neon tube lettering on backing boxes, open tube icons, vertical blade signs,
// lightboxes, LED tickers, bulb arrows, large advertising panels for invented products, the pharmacy cross,
// hanging boards and small indicator signs. Every generator returns a Piece WITH ITS LIGHTS (tag 'sign').
//
// LEVELS of a sign: face of the box 2, rim / frame 3, tubes, bulbs and raised letters 4 (a sign is a thin
// stack; hang it in front of a facade with dz = DZ_FLUSH or DZ_CLEAR, blade signs further out). All signage is
// invented and in Spanish.

import { mix } from '../pix.js';
import { PAL, GLOSS, NEON } from '../palette.js';
import { FONT_TINY, FONT_SMALL, FONT_BOLD, FONT_TALL, FONT_DISPLAY } from '../font.js';
import { M, LIGHT, GLOWS, Rng, Slab, glow, dim, led, plate, edges, neonText, tube, spill, textSize, ledMatrix, neonRamp } from './core.js';

const FONTS = { tiny: FONT_TINY, small: FONT_SMALL, bold: FONT_BOLD, tall: FONT_TALL, display: FONT_DISPLAY };
const NEON_COLORS = ['magenta', 'cyan', 'amber', 'green', 'red', 'violet', 'white', 'blue'];

/** Invented names (Spanish) the generators pick from when no text is given. */
export const SIGN_TEXTS = {
  neon: ['BAR NEBLINA', 'BAR EL GALLO', 'LA GOTERA', 'RECREATIVOS', 'KARAOKE', 'BILLARES', 'TATUAJES', 'HOTEL ALBA', 'FIDEOS', 'CALDOS', 'ECLIPSE', 'EL FARO', 'SAUNA', 'EMPEÑOS'],
  blade: ['HOTEL', 'BAR', 'FIDEOS', 'EMPEÑOS', 'KARAOKE', 'SAUNA', 'BILLAR', 'PENSIÓN', 'TATUAJES', 'FARMACIA', 'CALDOS', 'BAZAR',
    'CLUB', 'BINGO', 'CINE', 'MASAJES', 'HOSTAL', 'ORO', 'CIBER', 'TABACOS', 'LICORES', 'BAILE', 'VIDEO', 'CAMBIO'],
  box: ['ULTRAMARINOS', 'TABACOS', 'LOCUTORIO', 'LAVANDERÍA', 'REPARACIONES', 'FERRETERÍA', 'BAZAR LUNA', 'FRUTAS', 'PELUQUERÍA', 'COPISTERÍA', 'ZAPATERO', 'CERRAJERO'],
  ticker: ['OFERTA HOY  CALDO + PAN 3,50', 'ABIERTO 24H   NO CERRAMOS NUNCA', 'COMPRO ORO   PAGO AL MOMENTO', 'LLUVIA ÁCIDA: NIVEL 3', 'PRÓXIMO TREN 4 MIN', 'CAMBIO DE PANTALLAS EN 1 HORA'],
  arrow: ['ENTRADA', '24H', 'PARKING', 'BAR', 'HOTEL', 'AQUÍ'],
  hanging: ['PENSIÓN', 'TABACOS', 'RELOJERO', 'LIBROS', 'SASTRE', 'HOSTAL', 'BODEGA'],
  stack: ['DENTISTA', 'GESTORÍA', 'ÓPTICA', 'ACADEMIA', 'MASAJES', 'ABOGADOS', 'COPIAS', 'CLÍNICA', 'TAROT', 'DISCOS', 'RELOJES',
    'MÓVILES', 'UÑAS', 'SASTRE', 'KARAOKE', 'PENSIÓN', 'CIBER', 'IMPLANTES', 'NOTARÍA', 'BILLAR', 'TATUAJES', 'CAMBIO', 'SAUNA', 'VIDEO'],
  unit: ['UÑAS', 'TAROT', 'CIBER', 'BAR', 'SASTRE', 'COPIAS', 'DISCOS', 'ORO', 'FOTOS', 'LLAVES', 'CAMBIO', 'RAMEN', 'CHIPS', 'PILAS', 'TELAS', 'PAN', 'JUEGOS', 'RADIO'],
};

// ---------------------------------------------------------------------------------------------------------
// Tube icons
// ---------------------------------------------------------------------------------------------------------

const star = () => {
  const p = [1];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i & 1 ? 0.21 : 0.52;
    p.push(0.5 + Math.cos(a) * r, 0.53 + Math.sin(a) * r);
  }
  return p;
};
const moon = () => {
  const p = [1];
  for (let i = 0; i <= 8; i++) { const a = (50 + i * 32.5) * Math.PI / 180; p.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5); }
  for (let i = 0; i <= 5; i++) { const a = (290 - i * 40) * Math.PI / 180; p.push(0.76 + Math.cos(a) * 0.4, 0.5 + Math.sin(a) * 0.4); }
  return p;
};

/** Tube drawings on a unit box: ar = width / height, st = strokes [closed, x0, y0, x1, y1, ...]. */
const ICONS = {
  copa: { ar: 0.9, st: [[1, 0, 0, 1, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5, 1], [0, 0.2, 1, 0.8, 1], [0, 0.6, 0.22, 0.92, -0.12]] },
  jarra: { ar: 0.95, st: [[1, 0, 0.22, 0.7, 0.22, 0.7, 1, 0, 1], [0, 0.7, 0.36, 1, 0.36, 1, 0.8, 0.7, 0.8], [0, 0, 0.22, 0.12, 0.03, 0.3, 0.13, 0.45, 0, 0.6, 0.13, 0.7, 0.22]] },
  cuenco: { ar: 1.25, st: [[1, 0, 0.5, 1, 0.5, 0.8, 0.92, 0.2, 0.92], [0, 0.35, 1, 0.65, 1], [0, 0.32, 0.38, 0.26, 0.26, 0.36, 0.14, 0.3, 0.02], [0, 0.62, 0.38, 0.56, 0.26, 0.66, 0.14, 0.6, 0.02]] },
  estrella: { ar: 1, st: [star()] },
  luna: { ar: 0.85, st: [moon()] },
  rayo: { ar: 0.72, st: [[1, 0.62, 0, 0.05, 0.56, 0.45, 0.56, 0.3, 1, 0.95, 0.38, 0.55, 0.38]] },
  gota: { ar: 0.75, st: [[1, 0.5, 0, 0.82, 0.5, 0.9, 0.72, 0.74, 0.93, 0.5, 1, 0.26, 0.93, 0.1, 0.72, 0.18, 0.5]] },
  flecha: { ar: 1.4, st: [[1, 0, 0.33, 0.6, 0.33, 0.6, 0.05, 1, 0.5, 0.6, 0.95, 0.6, 0.67, 0, 0.67]] },
  cruz: { ar: 1, st: [[1, 0.33, 0, 0.67, 0, 0.67, 0.33, 1, 0.33, 1, 0.67, 0.67, 0.67, 0.67, 1, 0.33, 1, 0.33, 0.67, 0, 0.67, 0, 0.33, 0.33, 0.33]] },
  gema: { ar: 1.1, st: [[1, 0.22, 0, 0.78, 0, 1, 0.34, 0.5, 1, 0, 0.34], [0, 0, 0.34, 1, 0.34], [0, 0.22, 0, 0.38, 0.34, 0.5, 1], [0, 0.78, 0, 0.62, 0.34, 0.5, 1]] },
  llave: { ar: 1.8, st: [[1, 0, 0.3, 0.12, 0.08, 0.3, 0.08, 0.42, 0.3, 0.42, 0.6, 0.3, 0.84, 0.12, 0.84, 0, 0.6], [0, 0.42, 0.46, 1, 0.46], [0, 0.8, 0.46, 0.8, 0.8], [0, 0.93, 0.46, 0.93, 0.72]] },
  ojo: { ar: 1.7, st: [[1, 0, 0.5, 0.25, 0.16, 0.5, 0.05, 0.75, 0.16, 1, 0.5, 0.75, 0.84, 0.5, 0.95, 0.25, 0.84], [1, 0.38, 0.5, 0.44, 0.3, 0.56, 0.3, 0.62, 0.5, 0.56, 0.7, 0.44, 0.7]] },
  camisa: { ar: 1.1, st: [[1, 0.3, 0, 0.42, 0.12, 0.58, 0.12, 0.7, 0, 1, 0.22, 0.86, 0.44, 0.74, 0.36, 0.74, 1, 0.26, 1, 0.26, 0.36, 0.14, 0.44, 0, 0.22]] },
  cama: { ar: 1.5, st: [[0, 0, 0.1, 0, 1], [0, 0, 0.62, 1, 0.62, 1, 1], [0, 0.08, 0.62, 0.08, 0.42, 0.32, 0.42, 0.32, 0.62], [0, 0.4, 0.62, 0.4, 0.46, 0.92, 0.46, 1, 0.62]] },
  taza: { ar: 1.1, st: [[1, 0.05, 0.45, 0.75, 0.45, 0.68, 0.95, 0.12, 0.95], [0, 0.75, 0.55, 0.98, 0.55, 0.98, 0.8, 0.7, 0.8], [0, 0.3, 0.34, 0.24, 0.22, 0.34, 0.1, 0.28, 0], [0, 0.52, 0.34, 0.46, 0.22, 0.56, 0.1, 0.5, 0]] },
  nota: { ar: 0.8, st: [[0, 0.35, 0.85, 0.35, 0.05, 1, 0], [0, 1, 0, 1, 0.75], [1, 0.05, 0.8, 0.2, 0.7, 0.35, 0.8, 0.2, 0.95], [1, 0.7, 0.72, 0.85, 0.62, 1, 0.72, 0.85, 0.87]] },
};

/** Names of the tube icons. */
export const ICON_NAMES = Object.keys(ICONS);

/** Width in px of an icon drawn `size` px tall. */
export const iconWidth = (name, size) => Math.max(3, Math.round(ICONS[name].ar * size));

/**
 * Draw an icon as neon tubes. @param {Surface} s @param {string} name  one of ICON_NAMES
 * @param {number} x @param {number} y  top-left @param {number} size  height in px
 * @param {string} color  neon name @param {number} [level]  default 4
 * @returns {number} width in px
 */
export function neonIcon(s, name, x, y, size, color, level = 4) {
  const ic = ICONS[name];
  const w = iconWidth(name, size);
  for (const st of ic.st) {
    const pts = [];
    for (let i = 1; i < st.length; i += 2) pts.push(Math.round(x + st[i] * (w - 1)), Math.round(y + st[i + 1] * (size - 1)));
    tube(s, pts, color, level, !!st[0]);
  }
  return w;
}

// ---------------------------------------------------------------------------------------------------------
// Shared bits
// ---------------------------------------------------------------------------------------------------------

/** Dark backing box: face on level 2, rim on level 3, corner screws, a little weathering (colour only). */
function signBox(s, x, y, w, h, rnd, R = M.paintBlack) {
  s.rect(x, y, w, h, { c: R[1], h: 2, g: GLOSS.paint, e: 0 });
  s.noise(x + 1, y + 1, w - 2, h - 2, [null, null, null, { sh: -0.5, atop: true }], { scale: 14, seed: rnd.int(1, 9999) });
  if (w > 30) for (let i = 0; i < 2; i++) s.stain(x + rnd.int(4, w - 4), y + 1, rnd.int(4, Math.max(4, h - 4)), { width: 2, seed: rnd.int(1, 9999), mat: { sh: -0.5, atop: true } });
  s.frame(x, y, w, h, { c: R[3], h: 3, g: GLOSS.metal, e: 0 });
  for (const [px, py] of [[x + 2, y + 2], [x + w - 3, y + 2], [x + 2, y + h - 3], [x + w - 3, y + h - 3]]) s.px(px, py, R[4]);
}

/** Multiply the emission of a rectangle by k (dead tubes, dirt on a backlit face). */
function dimE(s, x, y, w, h, k) {
  const [x0, y0, x1, y1] = s._region(x, y, w, h);
  for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const q = (yy * s.w + xx) * 3; s.emissive[q] *= k; s.emissive[q + 1] *= k; s.emissive[q + 2] *= k; }
}

/** Mat of a backlit face: albedo = the unlit print, emission = colour * k. */
const lit = (c, k = 0.6, h = 2) => ({ c: mix(c, PAL.iron[0], 0.55), e: dim(c, k), h, g: GLOSS.glass });

const pickColor = (rnd, not) => rnd.pick(NEON_COLORS.filter((c) => c !== not && c !== 'white'));

// ---------------------------------------------------------------------------------------------------------
// Neon
// ---------------------------------------------------------------------------------------------------------

/**
 * Neon tube lettering on a backing box, optional icon, tube border and smaller second line.
 * Anchor: bottom-centre. Light: one 'tube' light along the lettering (flicker 'neon', or 'buzz' when broken).
 * @param {number} seed
 * @param {{text?: string, sub?: string, color?: string, color2?: string, font?: 'tall'|'display'|'bold',
 *          icon?: string|null, border?: boolean, broken?: boolean, dead?: number[], name?: string}} [o]
 *        color / color2: neon names (letters / border, icon and second line); icon: one of ICON_NAMES or null;
 *        broken: one or two letters are dead and the light buzzes; dead: explicit dead character indices
 * @returns {Object} Piece
 */
export function makeNeonSign(seed, o = {}) {
  const rnd = new Rng(seed);
  const text = o.text || rnd.pick(SIGN_TEXTS.neon);
  const color = o.color || pickColor(rnd);
  const color2 = o.color2 || pickColor(rnd, color);
  const font = FONTS[o.font || (text.length <= 7 && rnd.chance(0.5) ? 'display' : 'tall')];
  const icon = o.icon === undefined ? (rnd.chance(0.55) ? rnd.pick(ICON_NAMES) : null) : o.icon;
  const border = o.border === undefined ? rnd.chance(0.6) : o.border;
  const broken = o.broken === undefined ? rnd.chance(0.25) : o.broken;
  const ts = textSize(text, font);
  const ss = o.sub ? textSize(o.sub, FONT_SMALL) : null;
  const isz = font.cap + 4;
  const iw = icon ? iconWidth(icon, isz) : 0;
  const pad = border ? 7 : 5;
  const inner = Math.max(ts.w + (icon ? iw + 6 : 0), ss ? ss.w : 0);
  const w = inner + pad * 2;
  const h = pad * 2 + font.cap + font.ascent + (ss ? 12 : 0);
  const b = new Slab(o.name || 'neon', w, h, { ax: 'center' });
  const s = b.s;
  signBox(s, 0, 0, w, h, rnd);
  // the transformer box and the cable that feeds the tubes
  s.rect(w - 12, h - 5, 8, 3, { c: M.metal[1], h: 3, g: GLOSS.metal }).hline(w - 12, h - 5, 8, M.metal[3]);
  edges(s);
  const x0 = pad + Math.floor((inner - (ts.w + (icon ? iw + 6 : 0))) / 2);
  const ty = pad + font.ascent - 1;
  const dead = o.dead || (broken ? [rnd.int(0, text.length - 1)] : []);
  if (icon) neonIcon(s, icon, x0, ty - 2, isz, color2, 4);
  const box = neonText(s, text, x0 + (icon ? iw + 6 : 0), ty, { font, color, level: 4, dead });
  if (ss) neonText(s, o.sub, Math.round(w / 2), ty + font.cap + 5, { font: FONT_SMALL, color: color2, level: 4, align: 'center' });
  if (border) {
    const r = 3;
    tube(s, [3 + r, 3, w - 4 - r, 3, w - 4, 3 + r, w - 4, h - 4 - r, w - 4 - r, h - 4, 3 + r, h - 4, 3, h - 4 - r, 3, 3 + r], color2, 4, true);
  }
  // stand-offs: one pale dot under the first and last tube
  s.px(box.x - 1, box.y + font.cap, M.metalPale[3]).px(box.x + box.w, box.y + font.cap, M.metalPale[3]);
  spill(s, { k: 0.22 });
  b.light(box.x, box.y + font.cap / 2, {
    type: 'tube', x2: box.x + box.w, y2: box.y + font.cap / 2, color: LIGHT[color], intensity: 1.15, radius: 70 + Math.round(w * 0.35),
    dz: -10, flicker: broken ? 'buzz' : 'neon', tag: 'sign',
  });
  return b.done();
}

/**
 * Open neon: an icon (and optionally a word under it) bent from tubes on a thin wire frame, no backing box.
 * Hang it inside a shop window or on a wall. Anchor: bottom-centre. Light: point.
 * @param {number} seed
 * @param {{icon?: string, text?: string|null, color?: string, color2?: string, size?: number, name?: string}} [o]
 *        size: icon height in px (default 22)
 * @returns {Object} Piece
 */
export function makeOpenNeon(seed, o = {}) {
  const rnd = new Rng(seed);
  const icon = o.icon || rnd.pick(ICON_NAMES);
  const color = o.color || pickColor(rnd);
  const color2 = o.color2 || pickColor(rnd, color);
  const size = o.size || 22;
  const text = o.text === undefined ? null : o.text;
  const iw = iconWidth(icon, size);
  const ts = text ? textSize(text, FONT_SMALL) : { w: 0, h: 0 };
  const w = Math.max(iw, ts.w) + 6;
  const h = size + (text ? 13 : 0) + 6;
  const b = new Slab(o.name || 'neon-icono', w, h, { ax: 'center' });
  const s = b.s;
  const wire = { c: PAL.iron[1], h: 1, g: GLOSS.iron };
  s.frame(0, 0, w, h, wire);
  s.vline(Math.round(w / 3), 0, h, wire).vline(Math.round((w * 2) / 3), 0, h, wire).hline(0, Math.round(h / 2), w, wire);
  neonIcon(s, icon, Math.round((w - iw) / 2), 3, size, color, 2);
  if (text) neonText(s, text, Math.round(w / 2), size + 7, { font: FONT_SMALL, color: color2, level: 2, align: 'center' });
  b.light(w / 2, 3 + size / 2, { color: LIGHT[color], intensity: 0.9, radius: 60, dz: -6, flicker: 'neon', tag: 'sign' });
  return b.done();
}

/**
 * Vertical blade sign: a tall box with stacked letters, held off the wall by two arms on one side.
 * Anchor: the wall end of the LOWER arm. Light: vertical 'tube'.
 * @param {number} seed
 * @param {{text?: string, color?: string, color2?: string, side?: 'left'|'right', style?: 'neon'|'box',
 *          font?: 'tall'|'bold', icon?: string|null, name?: string}} [o]
 *        side: where the wall mount is; style 'neon' = tubes on a dark box, 'box' = backlit face with dark letters
 * @returns {Object} Piece
 */
export function makeBladeSign(seed, o = {}) {
  const rnd = new Rng(seed);
  const text = o.text || rnd.pick(SIGN_TEXTS.blade);
  const color = o.color || pickColor(rnd);
  const color2 = o.color2 || pickColor(rnd, color);
  const style = o.style || (rnd.chance(0.65) ? 'neon' : 'box');
  const font = FONTS[o.font || (text.length > 7 ? 'bold' : 'tall')];
  const side = o.side || (rnd.chance(0.5) ? 'left' : 'right');
  const icon = o.icon === undefined ? (rnd.chance(0.5) ? rnd.pick(['estrella', 'luna', 'gota', 'rayo', 'cruz', 'copa', 'gema']) : null) : o.icon;
  const ts = textSize(text, font, { vertical: true, spacing: 3 });
  const bw = ts.w + 12;
  const ih = icon ? 16 : 0;
  const bh = ts.h + 14 + ih;
  const arm = 7;
  const b = new Slab(o.name || 'banderola', bw + arm, bh, { ax: side === 'left' ? 0 : bw + arm - 1, ay: 8 });
  const s = b.s;
  const bx = side === 'left' ? arm : 0;
  const ax = side === 'left' ? 0 : bw;
  for (const ay of [8, bh - 10]) {
    s.rect(ax, ay, arm, 2, { c: PAL.iron[2], h: 1, g: GLOSS.iron }).hline(ax, ay, arm, PAL.iron[4]);
    s.rect(side === 'left' ? 0 : bw + arm - 2, ay - 2, 2, 6, { c: PAL.iron[3], h: 1, g: GLOSS.iron });
  }
  if (style === 'neon') {
    signBox(s, bx, 0, bw, bh, rnd);
    edges(s);
    if (icon) neonIcon(s, icon, bx + Math.round((bw - iconWidth(icon, 12)) / 2), 5, 12, color2, 4);
    neonText(s, text, bx + Math.round(bw / 2), 7 + ih, { font, color, level: 4, align: 'center', vertical: true, spacing: 3, dead: rnd.chance(0.2) ? [rnd.int(0, text.length - 1)] : [] });
    tube(s, [bx + 3, 3, bx + bw - 4, 3, bx + bw - 4, bh - 4, bx + 3, bh - 4], color2, 4, true);
    spill(s, { k: 0.22 });
  } else {
    const G = neonRamp(color);
    s.rect(bx, 0, bw, bh, { c: M.metal[1], h: 2, g: GLOSS.metal, e: 0 });
    s.rect(bx + 2, 2, bw - 4, bh - 4, lit(G[2], 0.5));
    s.rect(bx + 2, 2, bw - 4, Math.round(bh * 0.3), lit(G[2], 0.6));
    s.frame(bx, 0, bw, bh, { c: M.metal[3], h: 3, g: GLOSS.metal, e: 0 });
    edges(s);
    const ink = { c: PAL.iron[0], e: dim(G[0], 0.4), h: 2 };
    if (icon) {
      const iw = iconWidth(icon, 12);
      for (const st of ICONS[icon].st) {
        const pts = [];
        for (let i = 1; i < st.length; i += 2) pts.push(Math.round(bx + (bw - iw) / 2 + st[i] * (iw - 1)), Math.round(5 + st[i + 1] * 11));
        s.polyline(pts, ink, 1, !!st[0]);
      }
    }
    s.text(text, bx + Math.round(bw / 2), 7 + ih, { font, mat: ink, align: 'center', vertical: true, spacing: 3 });
    dimE(s, bx + 2, bh - 8, bw - 4, 6, 0.7);
  }
  b.light(bx + bw / 2, 8, { type: 'tube', x2: bx + bw / 2, y2: bh - 8, color: LIGHT[color], intensity: 1.1, radius: 90, dz: -8, flicker: style === 'neon' ? 'neon' : null, tag: 'sign' });
  return b.done();
}

/**
 * A sign frame: a steel mast bracketed off the wall with a stack of small lightboxes - the directory of the
 * businesses upstairs. Anchor: the wall end of the LOWEST bracket (on `side`). The boxes are child slabs
 * (dz -2, their own lights removed); the piece registers ONE combined 'tube' light (tag 'sign').
 * @param {number} seed
 * @param {{n?: number, side?: 'left'|'right', texts?: string[], name?: string}} [o]  n: boxes (default 3..5);
 *        side: where the wall mount is; texts: one per box (default: SIGN_TEXTS.stack)
 * @returns {Object} Piece
 */
export function makeSignStack(seed, o = {}) {
  const rnd = new Rng(seed);
  const texts = o.texts || rnd.shuffle(SIGN_TEXTS.stack).slice(0, o.n || rnd.int(3, 5));
  const n = texts.length;
  const side = o.side || (rnd.chance(0.5) ? 'left' : 'right');
  let w = 0;
  for (const t of texts) w = Math.max(w, textSize(t, FONT_SMALL).w + 14);
  const bh = 15;
  const pitch = bh + 2;
  const arm = 6;
  const H = n * pitch + 8;
  const b = new Slab(o.name || 'directorio', w + arm, H, { ax: side === 'left' ? 0 : w + arm - 1, ay: 5 });
  const s = b.s;
  const bx = side === 'left' ? arm : 0;
  const I = PAL.iron;
  for (const x of [bx + 5, bx + w - 7]) s.rect(x, 0, 2, H, { c: I[2], h: 1, g: GLOSS.iron }).vline(x, 0, H, I[4]);
  for (const y of [4, H - 7]) {
    s.rect(side === 'left' ? 0 : w - 6, y, arm + 6, 2, { c: I[2], h: 1, g: GLOSS.iron });
    s.rect(side === 'left' ? 0 : w + arm - 2, y - 2, 2, 6, { c: I[3], h: 1, g: GLOSS.iron });
  }
  let main = 'white';
  for (let i = 0; i < n; i++) {
    const g = rnd.pick(['white', 'warm', 'cyan', 'green', 'amber', 'magenta', 'red', 'blue']);
    const off = rnd.chance(0.12);
    if (i === 0 || (main === 'white' && !off)) main = g;
    const box = makeLightbox(rnd.int(1, 99999), { text: texts[i], w, h: bh, font: 'small', icon: null, sub: null, glow: g, inverse: rnd.chance(0.45), tired: false, off, name: 'directorio-rotulo' });
    delete box.lights;
    b.attach(box, bx + Math.round(w / 2), 4 + (i + 1) * pitch - 2, -2);
  }
  b.light(bx + w / 2, 6, { type: 'tube', x2: bx + w / 2, y2: H - 6, color: LIGHT[main] || LIGHT.white, intensity: 0.9, radius: 84, dz: -8, tag: 'sign' });
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Lightboxes, tickers, bulbs
// ---------------------------------------------------------------------------------------------------------

/**
 * Backlit fascia box: translucent face with printed lettering. Anchor: bottom-centre. Light: 'tube' under it.
 * @param {number} seed
 * @param {{text?: string, sub?: string|null, w?: number, h?: number, glow?: string, inverse?: boolean,
 *          icon?: string|null, tired?: boolean, off?: boolean, font?: 'bold'|'tall'|'small', name?: string}} [o]
 *        glow: GLOWS / neon name of the face; inverse: dark face with glowing letters; tired: one section of
 *        the box is dead (and the light buzzes); off: the whole box is dead (no emission, no light)
 * @returns {Object} Piece
 */
export function makeLightbox(seed, o = {}) {
  const rnd = new Rng(seed);
  const text = o.text || rnd.pick(SIGN_TEXTS.box);
  const font = FONTS[o.font || 'bold'];
  const ts = textSize(text, font);
  const icon = o.icon === undefined ? (rnd.chance(0.4) ? rnd.pick(ICON_NAMES) : null) : o.icon;
  const iw = icon ? iconWidth(icon, 11) + 5 : 0;
  const w = Math.max(o.w || 0, ts.w + iw + 14);
  const h = o.h || (o.sub ? 30 : 19);
  const gname = o.glow || rnd.pick(['white', 'warm', 'cyan', 'green', 'amber', 'magenta']);
  const C = (GLOWS[gname] || GLOWS.white);
  const face = C[C.length - 2];
  const inverse = o.inverse === undefined ? rnd.chance(0.35) : o.inverse;
  const tired = o.tired === undefined ? rnd.chance(0.2) : o.tired;
  const b = new Slab(o.name || 'rotulo', w, h, { ax: 'center' });
  const s = b.s;
  s.rect(0, 0, w, h, { c: M.metal[1], h: 2, g: GLOSS.metal, e: 0 });
  if (inverse) s.rect(2, 2, w - 4, h - 4, { c: mix(face, PAL.iron[0], 0.82), e: dim(face, 0.12), h: 2, g: GLOSS.glass });
  else {
    s.rect(2, 2, w - 4, h - 4, lit(face, 0.42));
    // the fluorescent tubes behind the face: two calmer, brighter bands
    for (const t of [0.27, 0.73]) s.rect(Math.round(w * t) - Math.round(w * 0.16), 2, Math.round(w * 0.32), h - 4, lit(face, 0.5));
  }
  s.frame(0, 0, w, h, { c: M.metal[3], h: 3, g: GLOSS.metal, e: 0 });
  for (let x = Math.round(w / 3); x < w - 6; x += Math.round(w / 3)) s.vline(x, 1, h - 2, { c: M.metal[2], h: 3, e: 0, g: GLOSS.metal });
  edges(s);
  const ink = inverse ? { c: mix(face, PAL.paper[3], 0.4), e: face, h: 2, g: GLOSS.glass } : { c: PAL.iron[0], e: dim(C[0], 0.35), h: 2 };
  const x0 = Math.round((w - ts.w - iw) / 2);
  const ty = o.sub ? 6 : Math.round((h - font.cap) / 2);
  if (icon) {
    const sz = 11;
    const wi = iconWidth(icon, sz);
    for (const st of ICONS[icon].st) {
      const pts = [];
      for (let i = 1; i < st.length; i += 2) pts.push(Math.round(x0 + st[i] * (wi - 1)), Math.round(ty - 1 + st[i + 1] * (sz - 1)));
      s.polyline(pts, ink, 1, !!st[0]);
    }
  }
  s.text(text, x0 + iw, ty, { font, mat: ink });
  if (o.sub) s.text(o.sub, Math.round(w / 2), ty + font.cap + 4, { font: FONT_TINY, mat: ink, align: 'center' });
  // dirt that collects along the bottom of the diffuser
  dimE(s, 2, h - 5, w - 4, 3, 0.72);
  if (tired) { const tx = Math.round(w / 3) * rnd.int(0, 2); dimE(s, Math.max(2, tx + 1), 2, Math.round(w / 3) - 1, h - 4, 0.18); }
  if (o.off) {
    // switched off for good: only the grey print remains
    dimE(s, 0, 0, w, h, 0);
    s.noise(2, 2, w - 4, h - 4, [null, null, { sh: -0.6, atop: true }, { sh: -1.2, atop: true }], { scale: 9, seed: rnd.int(1, 9999) });
    return b.done();
  }
  b.light(8, h + 1, { type: 'tube', x2: w - 8, y2: h + 1, color: LIGHT[gname] || LIGHT.white, intensity: inverse ? 0.5 : 0.85, radius: 64 + Math.round(w * 0.2), dz: -8, flicker: tired ? 'buzz' : null, tag: 'sign' });
  return b.done();
}

/**
 * LED dot-matrix ticker in a black housing. Anchor: bottom-centre. Light: weak 'tube'.
 * @param {number} seed
 * @param {{text?: string, color?: string, w?: number, scroll?: number, name?: string}} [o]  w: housing width px
 *        (default 96); color: neon name (default red / amber / green); scroll: LED columns scrolled
 * @returns {Object} Piece
 */
export function makeLedTicker(seed, o = {}) {
  const rnd = new Rng(seed);
  const text = o.text || rnd.pick(SIGN_TEXTS.ticker);
  const color = o.color || rnd.pick(['red', 'amber', 'green', 'cyan']);
  const w = o.w || 96;
  const rows = 9;
  const cols = Math.floor((w - 6) / 2);
  const h = rows * 2 + 5;
  const b = new Slab(o.name || 'letrero-led', w, h, { ax: 'center' });
  const s = b.s;
  s.rect(0, 0, w, h, { c: PAL.iron[1], h: 2, g: GLOSS.plastic, e: 0 });
  s.rect(2, 2, w - 4, h - 4, { c: PAL.iron[0], h: 2, g: GLOSS.glass, e: 0 });
  s.frame(0, 0, w, h, { c: PAL.iron[3], h: 3, g: GLOSS.plastic, e: 0 });
  edges(s);
  ledMatrix(s, 3, 3, cols, rows, text, { font: FONT_SMALL, color, scroll: o.scroll === undefined ? rnd.int(0, 30) : o.scroll, row: 1 });
  led(s, w - 2, h - 2, 'green');
  b.light(6, h / 2, { type: 'tube', x2: w - 6, y2: h / 2, color: LIGHT[color], intensity: 0.55, radius: 54, dz: -8, tag: 'sign' });
  return b.done();
}

/**
 * Arrow sign ringed with chaser bulbs, a word in neon inside. Anchor: bottom-centre. Light: point (buzz).
 * @param {number} seed
 * @param {{text?: string, dir?: 'left'|'right'|'down', color?: string, bulbs?: string, name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeArrowSign(seed, o = {}) {
  const rnd = new Rng(seed);
  const text = o.text || rnd.pick(SIGN_TEXTS.arrow);
  const dir = o.dir || rnd.pick(['left', 'right', 'down']);
  const color = o.color || pickColor(rnd);
  const bulbs = o.bulbs || 'amber';
  const ts = textSize(text, FONT_BOLD);
  const bodyW = ts.w + 14;
  const bodyH = 21;
  const tip = 15;
  const horizontal = dir !== 'down';
  const w = horizontal ? bodyW + tip : Math.max(bodyW, 40);
  const h = horizontal ? bodyH + 10 : bodyH + tip + 2;
  const b = new Slab(o.name || 'flecha', w, h, { ax: 'center' });
  const s = b.s;
  let pts;
  let tx;
  let ty;
  if (dir === 'right') { pts = [0, 5, bodyW, 5, bodyW, 0, w - 1, h / 2, bodyW, h - 1, bodyW, h - 6, 0, h - 6]; tx = 7; ty = 11; }
  else if (dir === 'left') { pts = [w - 1, 5, tip, 5, tip, 0, 0, h / 2, tip, h - 1, tip, h - 6, w - 1, h - 6]; tx = tip + 7; ty = 11; }
  else { const c = w / 2; pts = [0, 0, w - 1, 0, w - 1, bodyH, c + 13, bodyH, c, h - 1, c - 13, bodyH, 0, bodyH]; tx = Math.round((w - ts.w) / 2); ty = 6; }
  pts = pts.map(Math.round);
  const R = rnd.pick([M.paintRed, M.paintBlue, M.paintBlack, M.paintTeal]);
  s.poly(pts, { c: R[1], h: 2, g: GLOSS.paint, e: 0 });
  s.poly(pts, { c: R[3], h: 3, g: GLOSS.metal, e: 0 }, true);
  edges(s);
  neonText(s, text, tx, ty, { font: FONT_BOLD, color, level: 4 });
  // chaser bulbs along the outline: every other one is lit
  const on = neonRamp(bulbs);
  let k = 0;
  for (let i = 0; i < pts.length; i += 2) {
    const x0 = pts[i]; const y0 = pts[i + 1];
    const x1 = pts[(i + 2) % pts.length]; const y1 = pts[(i + 3) % pts.length];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(len / 5));
    for (let j = 0; j < n; j++, k++) {
      const px = Math.round(x0 + ((x1 - x0) * j) / n);
      const py = Math.round(y0 + ((y1 - y0) * j) / n);
      s.px(px, py, k & 1 ? { c: PAL.paper[3], e: on[2], h: 4, g: GLOSS.glass } : { c: PAL.paper[1], e: dim(on[0], 0.8), h: 4, g: GLOSS.glass });
    }
  }
  spill(s, { k: 0.18 });
  b.light(w / 2, h / 2, { color: LIGHT[bulbs], intensity: 0.9, radius: 70, dz: -8, flicker: 'buzz', tag: 'sign' });
  return b.done();
}

/**
 * The green cross of a pharmacy: an LED cross on a side arm. Anchor: wall end of the arm. Light: point.
 * @param {number} seed @param {{side?: 'left'|'right', size?: number, color?: string, name?: string}} [o]
 *        size: arm width of the cross in px (default 9: the cross is 3 x size)
 * @returns {Object} Piece
 */
export function makePharmacyCross(seed, o = {}) {
  const rnd = new Rng(seed);
  const a = o.size || 9;
  const color = o.color || 'green';
  const side = o.side || (rnd.chance(0.5) ? 'left' : 'right');
  const cw = a * 3;
  const arm = 8;
  const b = new Slab(o.name || 'cruz-farmacia', cw + arm, cw, { ax: side === 'left' ? 0 : cw + arm - 1, ay: Math.floor(cw / 2) });
  const s = b.s;
  const ox = side === 'left' ? arm : 0;
  const axx = side === 'left' ? 0 : cw;
  s.rect(axx, a + 2, arm, 2, { c: PAL.iron[2], h: 1, g: GLOSS.iron }).rect(axx, cw - a - 4, arm, 2, { c: PAL.iron[2], h: 1, g: GLOSS.iron });
  const body = { c: PAL.iron[1], h: 2, g: GLOSS.plastic, e: 0 };
  s.rect(ox + a, 0, a, cw, body).rect(ox, a, cw, a, body);
  edges(s);
  const on = neonRamp(color);
  // concentric LED outlines of the cross, alternately bright and dim
  for (let k = 1; k * 2 < a; k++) {
    const m = k & 1 ? { c: mix(on[1], PAL.iron[0], 0.4), e: on[2], h: 3, g: GLOSS.glass } : { c: mix(on[0], PAL.iron[0], 0.5), e: dim(on[0], 0.7), h: 3, g: GLOSS.glass };
    const p = [a + k, k, 2 * a - 1 - k, k, 2 * a - 1 - k, a + k, cw - 1 - k, a + k, cw - 1 - k, 2 * a - 1 - k, 2 * a - 1 - k, 2 * a - 1 - k, 2 * a - 1 - k, cw - 1 - k, a + k, cw - 1 - k, a + k, 2 * a - 1 - k, k, 2 * a - 1 - k, k, a + k, a + k, a + k];
    s.polyline(p.map((v, i) => (i & 1 ? v : v + ox)), m, 1, true);
  }
  b.light(ox + cw / 2, cw / 2, { color: LIGHT[color], intensity: 1, radius: 84, dz: -8, flicker: 'buzz', tag: 'sign' });
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Advertising panels (invented products)
// ---------------------------------------------------------------------------------------------------------

/** The invented brands of the big panels. */
export const AD_BRANDS = ['niebla', 'vertigo', 'orbita', 'caldo', 'credito', 'iris'];

const AD_PAINTERS = {
  // NIEBLA - bottled cloud water
  niebla(s, x, y, w, h, rnd) {
    const B = PAL.neonBlue; const C = PAL.neonCyan;
    s.rect(x, y, w, h, lit(B[0], 0.75));
    s.rect(x, y + Math.round(h * 0.62), w, Math.round(h * 0.38), lit(B[1], 0.4));
    for (const [cx, cy, r] of [[0.2, 0.3, 0.16], [0.32, 0.24, 0.2], [0.45, 0.31, 0.14], [0.86, 0.2, 0.1], [0.76, 0.24, 0.07]]) s.circle(x + cx * w, y + cy * h, r * h, lit(PAL.neonWhite[1], 0.42));
    s.rect(x + Math.round(w * 0.1), y + Math.round(h * 0.3), Math.round(w * 0.42), 5, lit(PAL.neonWhite[1], 0.42));
    const dx = x + Math.round(w * 0.74); const dy = y + Math.round(h * 0.34); const ds = Math.round(h * 0.5);
    const dp = ICONS.gota.st[0].slice(1).map((v, i) => Math.round(i & 1 ? dy + v * ds : dx + v * ds * 0.75));
    s.poly(dp, lit(C[2], 0.85)).poly(dp, lit(C[3], 0.95), true);
    s.line(dx + ds * 0.24, dy + ds * 0.62, dx + ds * 0.34, dy + ds * 0.82, lit(C[3], 1));
    s.text('NIEBLA', x + 7, y + Math.round(h * 0.52), { font: FONT_DISPLAY, mat: lit(PAL.neonWhite[3], 0.95), shadow: lit(B[0], 0.3) });
    s.text('AGUA DE NUBE', x + 8, y + Math.round(h * 0.52) + 19, { font: FONT_SMALL, mat: lit(C[2], 0.9) });
    return 'cyan';
  },
  // VÉRTIGO - energy drink
  vertigo(s, x, y, w, h, rnd) {
    const A = PAL.neonAmber; const Mg = PAL.neonMagenta;
    s.rect(x, y, w, h, lit(Mg[0], 0.9));
    s.poly([x + w * 0.42, y, x + w, y, x + w, y + h, x + w * 0.2, y + h], lit(Mg[1], 0.7));
    for (let i = 0; i < 5; i++) s.line(x + w * (0.5 + i * 0.11), y, x + w * (0.28 + i * 0.11), y + h, lit(Mg[0], 0.9));
    const cx = x + Math.round(w * 0.8); const cy = y + Math.round(h * 0.16); const ch = Math.round(h * 0.7); const cw = Math.round(ch * 0.42);
    s.roundRect(cx - cw / 2, cy, cw, ch, 3, lit(PAL.neonWhiteOff[0], 0.5)).rect(cx - cw / 2 + 1, cy + 5, cw - 2, ch - 10, lit(A[1], 0.75));
    s.vline(Math.round(cx - cw / 2 + 2), cy + 3, ch - 6, lit(PAL.neonWhite[2], 0.8));
    const bs = Math.round(ch * 0.46);
    const bp = ICONS.rayo.st[0].slice(1).map((v, i) => Math.round(i & 1 ? cy + ch * 0.27 + v * bs : cx - bs * 0.36 + v * bs * 0.72));
    s.poly(bp, lit(Mg[0], 0.5));
    s.text('VÉRTIGO', x + 6, y + Math.round(h * 0.3), { font: FONT_DISPLAY, mat: lit(A[2], 1), shadow: lit('#3a0a2a', 0.3) });
    s.text('ENERGÍA LÍQUIDA', x + 7, y + Math.round(h * 0.3) + 20, { font: FONT_SMALL, mat: lit(PAL.neonWhite[2], 0.9) });
    return 'magenta';
  },
  // ÓRBITA - trips to the moon
  orbita(s, x, y, w, h, rnd) {
    const V = PAL.neonViolet;
    s.rect(x, y, w, h, lit('#241552', 0.8));
    s.scatter(x + 2, y + 2, w - 4, h - 4, Math.round((w * h) / 240), rnd.int(1, 9999), (px, py, r) => s.px(px, py, lit(PAL.neonWhite[r() < 0.3 ? 3 : 1], 0.9)));
    const cx = x + Math.round(w * 0.78); const cy = y + Math.round(h * 0.42); const r = Math.round(h * 0.27);
    s.arc(cx, cy, r * 1.9, r * 0.5, 180, 360, lit(PAL.neonAmber[2], 0.9));
    s.circle(cx, cy, r, lit(V[1], 0.75)).circle(cx - 2, cy - 2, r - 3, lit(V[2], 0.8));
    s.clipped(cx - r, cy - r, 2 * r + 1, 2 * r + 1, () => { for (const t of [-0.35, 0.1, 0.5]) s.hline(cx - r, Math.round(cy + t * r), 2 * r, lit(V[1], 0.6)); });
    s.arc(cx, cy, r * 1.9, r * 0.5, 0, 180, lit(PAL.neonAmber[2], 0.9));
    s.line(x + w * 0.42, y + h * 0.2, x + w * 0.56, y + h * 0.1, lit(PAL.neonWhite[3], 1)).px(Math.round(x + w * 0.57), Math.round(y + h * 0.09), lit(PAL.neonRed[2], 1));
    s.text('ÓRBITA', x + 6, y + Math.round(h * 0.4), { font: FONT_DISPLAY, mat: lit(PAL.neonWhite[3], 0.95), shadow: lit(V[0], 0.5) });
    s.text('LA LUNA EN 9 HORAS', x + 7, y + Math.round(h * 0.4) + 20, { font: FONT_SMALL, mat: lit(PAL.neonAmber[2], 0.9) });
    return 'violet';
  },
  // CALDO BRAVO - instant broth
  caldo(s, x, y, w, h, rnd) {
    const R = PAL.neonRed; const A = PAL.neonAmber;
    s.rect(x, y, w, h, lit(R[0], 0.95));
    const sx = x + Math.round(w * 0.78); const sy = y + Math.round(h * 0.56);
    for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6; s.tri(sx, sy, sx + Math.cos(a) * w, sy + Math.sin(a) * w, sx + Math.cos(a + 0.26) * w, sy + Math.sin(a + 0.26) * w, lit(R[1], 0.5)); }
    const bw = Math.round(h * 0.62);
    s.poly([sx - bw / 2, sy, sx + bw / 2, sy, sx + bw * 0.36, sy + bw * 0.36, sx - bw * 0.36, sy + bw * 0.36].map(Math.round), lit(PAL.neonWhite[2], 0.85));
    s.rect(Math.round(sx - bw / 2), sy, bw, 2, lit(A[2], 0.95)).rect(Math.round(sx - bw * 0.2), Math.round(sy + bw * 0.36), Math.round(bw * 0.4), 2, lit(PAL.neonWhite[1], 0.7));
    for (const t of [-0.22, 0, 0.22]) s.polyline([sx + t * bw, sy - 3, sx + t * bw - 2, sy - 8, sx + t * bw + 2, sy - 13, sx + t * bw, sy - 18].map(Math.round), lit(PAL.neonWhite[3], 0.9));
    s.text('CALDO', x + 6, y + Math.round(h * 0.14), { font: FONT_DISPLAY, mat: lit(A[3], 1), shadow: lit('#3a0808', 0.4) });
    s.text('BRAVO', x + 6, y + Math.round(h * 0.14) + 18, { font: FONT_DISPLAY, mat: lit(A[2], 1), shadow: lit('#3a0808', 0.4) });
    s.text('CALIENTE 24H', x + 7, y + h - 12, { font: FONT_SMALL, mat: lit(PAL.neonWhite[2], 0.9) });
    return 'red';
  },
  // CRÉDITO YA - loans, no questions
  credito(s, x, y, w, h, rnd) {
    const Gn = PAL.neonGreen; const A = PAL.neonAmber;
    s.rect(x, y, w, h, lit(Gn[0], 0.85));
    for (let yy = y + 4; yy < y + h; yy += 6) s.hline(x, yy, w, lit(Gn[0], 0.6));
    const cx = x + Math.round(w * 0.8);
    for (let i = 0; i < 5; i++) {
      const cy = y + h - 12 - i * 7;
      s.ellipse(cx + (i & 1 ? 2 : -1), cy, 13, 4, lit(A[1], 0.8)).ellipse(cx + (i & 1 ? 2 : -1), cy - 2, 13, 4, lit(A[2], 0.95));
    }
    // a percent sign drawn by hand: two rings and a slash
    const pm = lit(PAL.neonWhite[3], 1);
    s.circle(cx - 5, y + 8, 3, pm, true).circle(cx + 5, y + 18, 3, pm, true).line(cx + 5, y + 5, cx - 5, y + 21, pm, 2);
    s.text('CRÉDITO', x + 6, y + Math.round(h * 0.18), { font: FONT_DISPLAY, mat: lit(A[2], 1), shadow: lit('#06301a', 0.4) });
    s.text('YA', x + 6, y + Math.round(h * 0.18) + 18, { font: FONT_DISPLAY, mat: lit(PAL.neonWhite[3], 1), shadow: lit('#06301a', 0.4) });
    s.text('SIN PREGUNTAS', x + 7, y + h - 12, { font: FONT_SMALL, mat: lit(Gn[2], 0.9) });
    return 'green';
  },
  // ÓPTICA IRIS - an optician
  iris(s, x, y, w, h, rnd) {
    const Wh = PAL.neonWhite; const B = PAL.neonBlue;
    s.rect(x, y, w, h, lit(Wh[1], 0.5));
    s.rect(x, y, w, Math.round(h * 0.5), lit(Wh[1], 0.58));
    const ex = x + Math.round(w * 0.5); const ey = y + Math.round(h * 0.36); const ew = Math.round(w * 0.3); const eh = Math.round(h * 0.25);
    const ink = { c: PAL.iron[0], e: dim(B[0], 0.5), h: 2 };
    const pts = [];
    for (let i = 0; i <= 12; i++) pts.push(Math.round(ex - ew + (2 * ew * i) / 12), Math.round(ey - Math.sin((i * Math.PI) / 12) * eh));
    for (let i = 12; i >= 0; i--) pts.push(Math.round(ex - ew + (2 * ew * i) / 12), Math.round(ey + Math.sin((i * Math.PI) / 12) * eh));
    s.poly(pts, lit(Wh[3], 0.85)).poly(pts, ink, true);
    s.circle(ex, ey, eh - 1, lit(B[1], 0.9)).circle(ex, ey, Math.round(eh * 0.45), ink).px(ex - 2, ey - 2, lit(Wh[3], 1));
    for (let i = 0; i < 7; i++) { const lx = ex - ew + 4 + (i * (2 * ew - 8)) / 6; s.line(lx, ey - Math.sin(((i + 0.6) * Math.PI) / 7.2) * eh - 1, lx + (i - 3), ey - Math.sin(((i + 0.6) * Math.PI) / 7.2) * eh - 5, ink); }
    s.text('ÓPTICA IRIS', x + Math.round(w / 2), y + h - 28, { font: FONT_TALL, mat: ink, align: 'center' });
    s.text('VER MÁS', x + Math.round(w / 2), y + h - 12, { font: FONT_SMALL, mat: { c: PAL.iron[1], e: dim(B[1], 0.7), h: 2 }, align: 'center' });
    return 'white';
  },
};

/**
 * A large backlit advertising panel for an invented product, in a steel frame with a lamp rail on top.
 * Anchor: bottom-centre. Light: wide 'tube' in the dominant colour of the advert.
 * @param {number} seed
 * @param {{brand?: string, w?: number, h?: number, tired?: boolean, name?: string}} [o]  brand: one of AD_BRANDS;
 *        w / h: size of the whole panel (default 136 x 80); tired: one vertical section is dark
 * @returns {Object} Piece
 */
export function makeAdPanel(seed, o = {}) {
  const rnd = new Rng(seed);
  const brand = o.brand || rnd.pick(AD_BRANDS);
  const w = o.w || 136;
  const h = o.h || 80;
  const b = new Slab(o.name || 'anuncio-' + brand, w, h, { ax: 'center' });
  const s = b.s;
  const F = M.metal;
  s.rect(0, 0, w, h, { c: F[1], h: 2, g: GLOSS.metal, e: 0 });
  let color = 'white';
  s.clipped(3, 3, w - 6, h - 6, () => { color = AD_PAINTERS[brand](s, 3, 3, w - 6, h - 6, rnd.fork('art')); });
  // the sheets of the print and the dirt of the street
  const sec = Math.round((w - 6) / 3);
  for (let i = 1; i < 3; i++) dimE(s, 3 + sec * i, 3, 1, h - 6, 0.6);
  dimE(s, 3, h - 8, w - 6, 5, 0.75);
  if (o.tired === undefined ? rnd.chance(0.2) : o.tired) dimE(s, 3 + sec * rnd.int(0, 2) + 1, 3, sec - 1, h - 6, 0.22);
  s.frame(0, 0, w, h, { c: F[3], h: 3, g: GLOSS.metal, e: 0 }, 2).frame(2, 2, w - 4, h - 4, { c: F[0], h: 2, e: 0 });
  for (let x = 6; x < w - 4; x += 12) s.px(x, 0, F[4]).px(x, h - 1, F[1]);
  edges(s);
  b.light(w * 0.15, h * 0.55, { type: 'tube', x2: w * 0.85, y2: h * 0.55, color: LIGHT[color], intensity: 1.2, radius: 120 + Math.round(w * 0.3), dz: -10, tag: 'sign' });
  return b.done();
}

// ---------------------------------------------------------------------------------------------------------
// Small ones
// ---------------------------------------------------------------------------------------------------------

/**
 * A painted board hanging from a wrought-iron bracket, with a small picture lamp. Anchor: the wall end of
 * the bracket (top corner on `side`). Light: warm spot on the board.
 * @param {number} seed @param {{text?: string, side?: 'left'|'right', lamp?: boolean, name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeHangingSign(seed, o = {}) {
  const rnd = new Rng(seed);
  const text = o.text || rnd.pick(SIGN_TEXTS.hanging);
  const side = o.side || (rnd.chance(0.5) ? 'left' : 'right');
  const ts = textSize(text, FONT_SMALL);
  const bw = ts.w + 10;
  const bh = 19;
  const w = bw + 12;
  const h = bh + 22;
  const b = new Slab(o.name || 'cartel-colgante', w, h, { ax: side === 'left' ? 0 : w - 1, ay: h - 4 });
  const s = b.s;
  const I = { c: PAL.iron[2], h: 1, g: GLOSS.iron };
  s.rect(0, 3, w, 2, I).hline(0, 3, w, PAL.iron[4]);
  // scroll under the arm, at the wall end
  const wx = side === 'left' ? 1 : w - 2;
  const d = side === 'left' ? 1 : -1;
  s.rect(side === 'left' ? 0 : w - 2, 0, 2, 16, { c: PAL.iron[3], h: 1, g: GLOSS.iron });
  s.spiral(wx + d * 7, 10, 5, 1, side === 'left' ? 180 : 0, side === 'left' ? 620 : -440, I);
  s.line(wx, 15, wx + d * 12, 5, I);
  const bx = side === 'left' ? 10 : 2;
  const by = 13;
  for (const cx of [bx + 4, bx + bw - 5]) for (let y = 5; y < by; y += 2) s.px(cx, y, PAL.iron[3]);
  const R = rnd.pick([M.wood, M.paintGreen, M.paintBlue, M.paintRed, M.paintBlack]);
  s.rect(bx, by, bw, bh, { c: R[2], h: 2, g: GLOSS.paint });
  s.frame(bx, by, bw, bh, { c: R[1], h: 3, g: GLOSS.paint }).frame(bx + 2, by + 2, bw - 4, bh - 4, M.brass[2]);
  edges(s);
  s.text(text, bx + 5, by + 6, { font: FONT_SMALL, mat: M.brass[4], shadow: R[0] });
  s.noise(bx, by, bw, bh, [null, null, null, { sh: -0.6, atop: true }], { scale: 8, seed: rnd.int(1, 999) });
  if (o.lamp !== false) {
    const lx = bx + Math.round(bw / 2);
    s.rect(lx - 4, 5, 9, 2, { c: PAL.iron[1], h: 3, g: GLOSS.iron }).hline(lx - 3, 7, 7, { c: PAL.paper[3], e: GLOWS.warm[3], h: 3, g: GLOSS.glass });
    b.light(lx + 0.5, 8, { type: 'spot', dir: [0, -1, 0.3], angle: 0.9, color: LIGHT.warm, intensity: 0.9, radius: 46, dz: -8, tag: 'sign' });
  }
  return b.done();
}

/** Kinds of makeSmallSign. */
export const SMALL_SIGNS = ['abierto', 'cerrado', 'salida', 'alarma', 'numero', 'timbre', 'wifi', 'cambio'];

/**
 * Small indicator signs and status lights. Anchor: bottom-centre.
 *   'abierto'  little neon ABIERTO for a shop window      'cerrado'  the same, unlit, tubes visible
 *   'salida'   green emergency-exit box with an arrow     'alarma'   alarm bell box with a strobe LED
 *   'numero'   backlit house number                       'timbre'   lit doorbell plate
 *   'wifi'     blue sticker-sign "ZONA RED"               'cambio'   amber LED "CAMBIO" (money exchange)
 * @param {number} seed @param {{kind?: string, text?: string, color?: string, name?: string}} [o]
 * @returns {Object} Piece
 */
export function makeSmallSign(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(SMALL_SIGNS);
  if (kind === 'abierto' || kind === 'cerrado') {
    const color = o.color || rnd.pick(['red', 'green', 'cyan', 'magenta']);
    const text = o.text || 'ABIERTO';
    const ts = textSize(text, FONT_SMALL);
    const b = new Slab(o.name || kind, ts.w + 10, 17, { ax: 'center' });
    signBox(b.s, 0, 0, b.w, b.h, rnd);
    edges(b.s);
    neonText(b.s, text, 5, 5, { font: FONT_SMALL, color, level: 4, dead: kind === 'cerrado' ? text.split('').map((c, i) => i) : [] });
    tube(b.s, [2, 2, b.w - 3, 2, b.w - 3, b.h - 3, 2, b.h - 3], kind === 'cerrado' ? 'white' : color === 'red' ? 'blue' : 'red', 4, true);
    if (kind === 'cerrado') dimE(b.s, 0, 0, b.w, b.h, 0);
    else { spill(b.s, { k: 0.2 }); b.light(b.w / 2, b.h / 2, { color: LIGHT[color], intensity: 0.7, radius: 44, dz: -6, flicker: 'neon', tag: 'sign' }); }
    return b.done();
  }
  if (kind === 'salida') {
    const b = new Slab(o.name || 'salida', 31, 12, { ax: 'center' });
    const G = PAL.neonGreen;
    b.s.rect(0, 0, 31, 12, { c: M.metal[1], h: 2, g: GLOSS.plastic });
    b.s.rect(1, 1, 29, 10, lit(G[1], 0.7));
    edges(b.s);
    b.s.text('SALIDA', 2, 3, { font: FONT_TINY, mat: lit(PAL.neonWhite[3], 0.95) });
    b.s.poly([24, 6, 27, 3, 27, 5, 29, 5, 29, 7, 27, 7, 27, 9], lit(PAL.neonWhite[3], 0.95));
    b.light(15, 6, { color: LIGHT.green, intensity: 0.45, radius: 36, dz: -6, tag: 'sign' });
    return b.done();
  }
  if (kind === 'alarma') {
    const b = new Slab(o.name || 'alarma', 13, 16, { ax: 'center' });
    const R = rnd.pick([M.paintYellow, M.paintWhite, M.paintRed]);
    b.s.roundRect(0, 0, 13, 16, 2, { c: R[2], h: 3, g: GLOSS.plastic });
    b.s.rect(2, 2, 9, 5, { c: R[1], h: 3 });
    for (let x = 3; x < 10; x += 2) b.s.vline(x, 3, 3, R[0]);
    edges(b.s);
    b.s.text('AL', 3, 9, { font: FONT_TINY, mat: R[0] });
    led(b.s, 6, 1, 'red', 4);
    b.light(6.5, 1.5, { color: LIGHT.red, intensity: 0.35, radius: 26, dz: -8, flicker: 'buzz', tag: 'indicator' });
    return b.done();
  }
  if (kind === 'numero') {
    const text = o.text || String(rnd.int(1, 199));
    const ts = textSize(text, FONT_SMALL);
    const b = new Slab(o.name || 'numero', ts.w + 8, 13, { ax: 'center' });
    b.s.rect(0, 0, b.w, 13, { c: M.metal[1], h: 2, g: GLOSS.metal });
    b.s.rect(1, 1, b.w - 2, 11, lit(GLOWS.warm[2], 0.6));
    edges(b.s);
    b.s.text(text, 4, 3, { font: FONT_SMALL, mat: { c: PAL.iron[0], e: dim(GLOWS.warm[0], 0.4), h: 2 } });
    b.light(b.w / 2, 6, { color: LIGHT.warm, intensity: 0.4, radius: 30, dz: -6, tag: 'indicator' });
    return b.done();
  }
  if (kind === 'timbre') {
    const b = new Slab(o.name || 'timbre', 7, 11, { ax: 'center' });
    plate(b.s, 0, 0, 7, 11, M.brass, 2, { g: GLOSS.metal });
    b.s.rect(2, 2, 3, 3, { c: PAL.paper[3], e: GLOWS.warm[3], h: 3, g: GLOSS.glass });
    b.s.hline(2, 7, 3, M.brass[0]).hline(2, 9, 3, M.brass[0]);
    b.light(3.5, 3.5, { color: LIGHT.warm, intensity: 0.25, radius: 18, dz: -6, tag: 'indicator' });
    return b.done();
  }
  if (kind === 'wifi') {
    const b = new Slab(o.name || 'zona-red', 35, 13, { ax: 'center' });
    b.s.rect(0, 0, 35, 13, { c: M.paintBlue[2], h: 2, g: GLOSS.paint });
    b.s.frame(0, 0, 35, 13, M.paintBlue[4]);
    b.s.text('ZONA RED', 3, 4, { font: FONT_TINY, mat: PAL.tileWhite[3] });
    return b.done();
  }
  // 'cambio'
  const b = new Slab(o.name || 'cambio', 64, 19, { ax: 'center' });
  b.s.rect(0, 0, 64, 19, { c: PAL.iron[1], h: 2, g: GLOSS.plastic });
  b.s.frame(0, 0, 64, 19, { c: PAL.iron[3], h: 3, g: GLOSS.plastic });
  edges(b.s);
  ledMatrix(b.s, 3, 3, 29, 7, o.text || 'CAMBIO', { font: FONT_TINY, color: 'amber', row: 1 });
  b.light(32, 9, { color: LIGHT.amber, intensity: 0.4, radius: 34, dz: -6, tag: 'sign' });
  return b.done();
}
