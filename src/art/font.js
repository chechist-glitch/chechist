// AZAHAR - font.js: hand-designed bitmap fonts for signs (drawn into pixel-art Surfaces) and for the HUD
// (drawn into a Canvas2D context). No font files: every glyph below is a tiny ASCII drawing.
//
//   FONT_TINY   3x5  capitals + digits            (proportional: I is 1 px wide, M and W are 5)
//   FONT_SMALL  5x7  full printable ASCII, lowercase with real descenders, Spanish, HUD arrows
//   FONT_BOLD   7x9  heavy (2 px strokes) capitals + digits, for shop signs
//   FONT_TALL   5x11 narrow tall capitals + digits, for vertical and neon signs
//   FONT_DISPLAY 10x14 elegant heavy capitals + digits (3 px stems), for the big shop signs and the game title
//
// Every font has the Spanish extras: Á É Í Ó Ú Ü Ñ ¿ ¡ º ª € (FONT_SMALL also has á é í ó ú ü ñ) and ¥.
//
// JAPANESE AND GLYPHS (the signs of the game are in Japanese and in an invented script; art in font_jp.js):
//   - katakana, full set with voiced / half-voiced kana, small kana, ー and ・: FONT_SMALL, BOLD, TALL, DISPLAY;
//   - kanji (JP_KANJI, about 90 for the sign words): FONT_BOLD, TALL, DISPLAY; FONT_SMALL has only the simplest
//     ones (JP_KANJI_SMALL) and borrows the rest from FONT_TALL, 2 rows taller than its capitals;
//   - FONT_TINY has no Japanese (it borrows from FONT_SMALL, 1 row taller): use digits, ¥ or glyphs there;
//   - the invented script: every font, one glyph per Latin letter, written with toGlyphs('TEXT');
//   - vertical text draws ー as a vertical stroke.
// The 11 px set is the master (FONT_TALL); BOLD (1 row above and below its capitals) and DISPLAY (centred in its
// 14 px capitals) use it with 2 px stems.
// Fonts without lowercase draw lowercase input with their capitals; a missing accented glyph falls back to
// its base letter and anything unknown is drawn as '?', so any string is safe to draw.
//
// METRICS CONVENTION (the same for Surface.text() in pix.js and for drawText2D() here):
//   (x, y) is the TOP-LEFT corner of the CAPITAL-letter box of the first line. Capitals and digits cover the
//   rows y .. y + font.cap - 1; accents may rise up to font.ascent rows above y and descenders (g j p q y , ;)
//   may hang up to font.descent rows below the capitals. measureText() returns the box of the capitals only.
//
// HOW GLYPHS ARE STORED: `sheet(chars, top, art)` - `art` is a block of text with one line per pixel row and
// one token per character ('#' = ink, '.' = empty, tokens separated by spaces). The token width is the
// advance width of the glyph, `top` is the row of the first line relative to the cap line (negative = above).

/**
 * @typedef {Object} Glyph
 * @property {number} w     advance width in px (width of the glyph cell, without tracking)
 * @property {number} y0    row of rows[0] relative to the top of the capitals (negative = above the cap line)
 * @property {number[]} rows  one bit mask per pixel row: bit k set = ink at column k (bit 0 = LEFTMOST column)
 * @property {number[]} [runs]  lazily built [x, y, len, ...] horizontal ink runs (used by drawText2D)
 */

/**
 * @typedef {Object} Font
 * @property {string} name
 * @property {number} cap         height of the capitals in px
 * @property {number} xHeight     height of the lowercase x (equals cap for all-caps fonts)
 * @property {number} ascent      rows above the cap line that accents can occupy
 * @property {number} descent     rows below the baseline that descenders can occupy
 * @property {number} lineHeight  default distance between the cap lines of two consecutive text lines
 * @property {number} tracking    default gap between glyphs, px
 * @property {boolean} upperOnly  true when the font has no lowercase letters
 * @property {Object<string, Glyph>} glyphs  glyph table by character
 */

import { KANA11, KANA7, SMALL5, KANJI11, KANJI7, GLYPHS, YEN } from './font_jp.js';

/** Characters that are drawn with another glyph when the font lacks them. */
const ALIAS = {
  '\u2019': "'", '\u2018': "'", '\u201c': '"', '\u201d': '"', '\u00b4': "'", '\u2013': '-', '\u2014': '-',
  '\u2212': '-', '\u00a0': ' ', '\t': ' ', '\u00ab': '"', '\u00bb': '"', '\u2026': '.', '\u00b7': '.',
  '\u00d7': 'x', '\u00b0': '\u00ba', '\u3000': ' ', '\u3001': ',', '\u3002': '.', '\uff01': '!', '\uff1f': '?',
  '\u301c': '-', '\uff5e': '-', '\uff0d': '-', '\u2010': '-',
};

/**
 * Parse one block of glyph art.
 * @param {string} chars  the characters drawn in the block, in order
 * @param {number} top    row of the first art line relative to the cap line (0 = cap line, negative = above)
 * @param {string} art    one text line per pixel row, one '#'/'.' token per character
 * @returns {{chars: string[], top: number, lines: string[][]}}
 */
function sheet(chars, top, art) {
  const lines = art.split('\n').map((l) => l.trim()).filter((l) => l.length > 0).map((l) => l.split(/\s+/));
  return { chars: Array.from(chars), top, lines };
}

/**
 * Like sheet(), but the glyphs are written one BELOW the other, separated by blank lines (easier to draw for
 * big fonts). Glyphs shorter than the tallest one of the block are padded with empty rows at the bottom.
 * @param {string} chars  the characters drawn in the block, in order
 * @param {number} top    row of the first art line of every glyph relative to the cap line
 * @param {string} art    glyphs as rows of '#'/'.', separated by one or more blank lines
 * @returns {{chars: string[], top: number, lines: string[][]}}
 */
function stack(chars, top, art) {
  const blocks = art.trim().split(/\n\s*\n/).map((b) => b.split('\n').map((l) => l.trim()).filter((l) => l.length > 0));
  const list = Array.from(chars);
  if (blocks.length !== list.length) throw new Error(`font: stack "${chars}" has ${blocks.length} glyph blocks, expected ${list.length}`);
  const rows = Math.max(...blocks.map((b) => b.length));
  const lines = [];
  for (let r = 0; r < rows; r++) lines.push(blocks.map((b) => (r < b.length ? b[r] : '.'.repeat(b[0].length))));
  return { chars: list, top, lines };
}

/**
 * Build a Font from its metrics and glyph sheets. Throws a descriptive Error if a sheet is malformed.
 * @param {{name:string, cap:number, xHeight?:number, ascent:number, descent:number, lineHeight:number,
 *          tracking?:number, space:number, upperOnly?:boolean}} m
 * @param {Array<{chars:string[], top:number, lines:string[][]}>} sheets
 * @returns {Font}
 */
function makeFont(m, sheets) {
  const glyphs = parseGlyphs(m.name, sheets);
  glyphs[' '] = { w: m.space, y0: 0, rows: [0] };
  return {
    name: m.name,
    cap: m.cap,
    xHeight: m.xHeight || m.cap,
    ascent: m.ascent,
    descent: m.descent,
    lineHeight: m.lineHeight,
    tracking: m.tracking === undefined ? 1 : m.tracking,
    upperOnly: !!m.upperOnly,
    glyphs,
    _fallback: Object.create(null),
  };
}

/**
 * Parse glyph sheets into a glyph table. Throws a descriptive Error if a sheet is malformed.
 * @param {string} name  font name (for the messages)
 * @param {Array<{chars:string[], top:number, lines:string[][]}>} sheets
 * @returns {Object<string, Glyph>}
 */
function parseGlyphs(name, sheets) {
  const m = { name };
  /** @type {Object<string, Glyph>} */
  const glyphs = Object.create(null);
  for (const sh of sheets) {
    sh.lines.forEach((tokens, r) => {
      if (tokens.length !== sh.chars.length) {
        throw new Error(`font ${m.name}: sheet "${sh.chars.join('')}" row ${r} has ${tokens.length} glyph cells, expected ${sh.chars.length}`);
      }
    });
    sh.chars.forEach((ch, k) => {
      const w = sh.lines[0][k].length;
      const rows = [];
      sh.lines.forEach((tokens, r) => {
        const t = tokens[k];
        if (t.length !== w) throw new Error(`font ${m.name}: glyph "${ch}" row ${r} is ${t.length} px wide, expected ${w}`);
        let bits = 0;
        for (let i = 0; i < w; i++) {
          const c = t.charCodeAt(i);
          if (c === 35) bits |= 1 << i;           // '#'
          else if (c !== 46) throw new Error(`font ${m.name}: glyph "${ch}" has a bad character "${t[i]}"`);
        }
        rows.push(bits);
      });
      // trim empty rows at both ends (keeps the tables small and the loops short)
      let y0 = sh.top;
      while (rows.length > 1 && rows[0] === 0) { rows.shift(); y0++; }
      while (rows.length > 1 && rows[rows.length - 1] === 0) rows.pop();
      if (glyphs[ch]) throw new Error(`font ${m.name}: glyph "${ch}" is defined twice`);
      glyphs[ch] = { w, y0, rows };
    });
  }
  return glyphs;
}

/**
 * Glyph of a character in a font, with fallbacks (lowercase -> capital, accented -> base letter, unknown -> '?').
 * @param {Font} font
 * @param {string} ch  one character
 * @returns {Glyph}
 */
export function glyphOf(font, ch) {
  const g = font.glyphs[ch];
  if (g) return g;
  const fb = font._fallback[ch];
  if (fb) return fb;
  let found = null;
  if (font.borrow && ch.charCodeAt(0) >= 0x3000) {
    // Japanese / glyphs this font lacks: the glyph of a bigger font, centred on these capitals
    const b = glyphOf(font.borrow, ch);
    if (b !== font.borrow.glyphs['?'] && b !== font.borrow.glyphs[' ']) found = { w: b.w, y0: b.y0 + font.borrowDy, rows: b.rows };
  }
  const tryChar = (c) => { if (!found && c && font.glyphs[c]) found = font.glyphs[c]; };
  tryChar(ALIAS[ch]);
  const up = ch.toUpperCase();
  if (up.length === 1) tryChar(up);
  const base = ch.normalize('NFD').charAt(0);
  tryChar(base);
  tryChar(base.toUpperCase());
  tryChar('?');
  if (!found) found = font.glyphs[' '];
  font._fallback[ch] = found;
  return found;
}

/**
 * Size of a string in a font.
 * @param {string} str        text; '\n' starts a new line
 * @param {Font} [font]       default FONT_SMALL
 * @param {number} [tracking] gap between glyphs in px (default font.tracking)
 * @param {number} [lineHeight] distance between cap lines (default font.lineHeight)
 * @returns {{w: number, h: number, lines: number}}  w = widest line in px (no trailing gap),
 *          h = font.cap + (lines - 1) * lineHeight (box of the capitals; accents / descenders stick out)
 */
export function measureText(str, font = FONT_SMALL, tracking, lineHeight) {
  const tr = tracking === undefined ? font.tracking : tracking;
  const lh = lineHeight === undefined ? font.lineHeight : lineHeight;
  let w = 0;
  let lineW = 0;
  let n = 0;
  let lines = 1;
  for (const ch of String(str)) {
    if (ch === '\n') {
      if (lineW > w) w = lineW;
      lineW = 0; n = 0; lines++;
      continue;
    }
    lineW += glyphOf(font, ch).w + (n > 0 ? tr : 0);
    n++;
  }
  if (lineW > w) w = lineW;
  return { w, h: font.cap + (lines - 1) * lh, lines };
}

/** The character drawn for ch in VERTICAL text (the long vowel mark ー turns into a vertical stroke). */
export function vertChar(ch) {
  return ch === '\u30fc' ? '\ufe31' : ch;
}

/**
 * Walk the ink pixels of a string. Low-level helper shared by Surface.text() and drawText2D(); most code
 * should use those instead.
 * @param {string} str
 * @param {Font} font
 * @param {number} x  left (or centre / right, see align) of the text, px
 * @param {number} y  top of the capitals of the first line, px
 * @param {{align?: 'left'|'center'|'right', tracking?: number, lineHeight?: number, vertical?: boolean,
 *          spacing?: number}} o
 *        vertical = stack the letters top to bottom (each one centred on a column whose left / centre / right
 *        is x, by align); spacing = gap between stacked letters (default 2)
 * @param {(g: Glyph, gx: number, gy: number) => void} emit  called once per glyph with the position of its
 *        cell origin (gx = left column, gy = row of the cap line)
 */
export function layoutText(str, font, x, y, o, emit) {
  const tr = o.tracking === undefined ? font.tracking : o.tracking;
  const lh = o.lineHeight === undefined ? font.lineHeight : o.lineHeight;
  const align = o.align || 'left';
  const lines = String(str).split('\n');
  if (o.vertical) {
    const gap = o.spacing === undefined ? 2 : o.spacing;
    let colX = x;
    for (const line of lines) {
      const gl = Array.from(line).map((ch) => glyphOf(font, vertChar(ch)));
      let colW = 0;
      for (const g of gl) if (g.w > colW) colW = g.w;
      const left = align === 'center' ? colX - Math.floor(colW / 2) : align === 'right' ? colX - colW : colX;
      let gy = y;
      for (const g of gl) {
        if (g.y0 < 0) gy += -g.y0;                       // room for the accent of a stacked capital
        emit(g, left + Math.floor((colW - g.w) / 2), gy);
        gy += font.cap + gap;
      }
      colX += colW + gap + 1;
    }
    return;
  }
  let gy = y;
  for (const line of lines) {
    const gl = Array.from(line).map((ch) => glyphOf(font, ch));
    let w = 0;
    gl.forEach((g, i) => { w += g.w + (i > 0 ? tr : 0); });
    let gx = align === 'center' ? x - Math.floor(w / 2) : align === 'right' ? x - w : x;
    for (const g of gl) {
      emit(g, gx, gy);
      gx += g.w + tr;
    }
    gy += lh;
  }
}

/** Horizontal ink runs of a glyph as a flat [x, y, len, ...] list (y relative to the cap line). */
function glyphRuns(g) {
  if (g.runs) return g.runs;
  const runs = [];
  for (let r = 0; r < g.rows.length; r++) {
    const bits = g.rows[r];
    let i = 0;
    while (i < g.w) {
      if (bits & (1 << i)) {
        let j = i + 1;
        while (j < g.w && (bits & (1 << j))) j++;
        runs.push(i, g.y0 + r, j - i);
        i = j;
      } else i++;
    }
  }
  g.runs = runs;
  return runs;
}

/**
 * Draw text with one of the bitmap fonts into a Canvas2D context (used by the HUD). Pixels are drawn as
 * filled rectangles of `scale` x `scale` canvas px, so the result is crisp at any integer scale.
 * @param {CanvasRenderingContext2D} ctx
 * @param {string} str   text; '\n' starts a new line
 * @param {number} x     left / centre / right of the text (see align), canvas px
 * @param {number} y     top of the capitals of the first line, canvas px
 * @param {{font?: Font, color?: string, scale?: number, align?: 'left'|'center'|'right', tracking?: number,
 *          lineHeight?: number, shadow?: string|null, shadowX?: number, shadowY?: number}} [o]
 *        font: default FONT_SMALL; color: any CSS colour (default '#ffffff'); scale: canvas px per font px
 *        (default 1); tracking / lineHeight: in FONT px; shadow: CSS colour of a hard drop shadow drawn first,
 *        offset by (shadowX, shadowY) FONT px (default 1, 1).
 * @returns {number} width of the widest line in canvas px
 */
export function drawText2D(ctx, str, x, y, o = {}) {
  const font = o.font || FONT_SMALL;
  const scale = o.scale || 1;
  const m = measureText(str, font, o.tracking, o.lineHeight);
  const pass = (ox, oy, color) => {
    ctx.fillStyle = color;
    // lay out in font px around the origin, then scale: alignment stays on whole font pixels
    layoutText(str, font, 0, 0, o, (g, gx, gy) => {
      const runs = glyphRuns(g);
      for (let i = 0; i < runs.length; i += 3) {
        ctx.fillRect(x + (gx + runs[i] + ox) * scale, y + (gy + runs[i + 1] + oy) * scale, runs[i + 2] * scale, scale);
      }
    });
  };
  if (o.shadow) pass(o.shadowX === undefined ? 1 : o.shadowX, o.shadowY === undefined ? 1 : o.shadowY, o.shadow);
  pass(0, 0, o.color || '#ffffff');
  return m.w * scale;
}

// ---------------------------------------------------------------------------------------------------------
// FONT_TINY - 3x5 capitals and digits. Labels on small signs, plates, vending machines, HUD captions.
// ---------------------------------------------------------------------------------------------------------

/** 3x5 capitals + digits + basic punctuation + Spanish capitals. Lowercase input is drawn in capitals. @type {Font} */
export const FONT_TINY = makeFont(
  { name: 'tiny', cap: 5, ascent: 2, descent: 1, lineHeight: 7, tracking: 1, space: 2, upperOnly: true },
  [
    sheet('ABCDEFGHIJKL', 0, `
      .#. ##. .## ##. ### ### .## #.# # ..# #.# #..
      #.# #.# #.. #.# #.. #.. #.. #.# # ..# #.# #..
      ### ##. #.. #.# ##. ##. #.# ### # ..# ##. #..
      #.# #.# #.. #.# #.. #.. #.# #.# # #.# #.# #..
      #.# ##. .## ##. ### #.. .## #.# # .#. #.# ###
    `),
    sheet('MNOPQRSTUVWXYZ', 0, `
      #...# #..# .#. ##. .##. ##. .## ### #.# #.# #...# #.# #.# ###
      ##.## ##.# #.# #.# #..# #.# #.. .#. #.# #.# #...# #.# #.# ..#
      #.#.# #.## #.# ##. #..# ##. .#. .#. #.# #.# #.#.# .#. .#. .#.
      #...# #..# #.# #.. #.#. #.# ..# .#. #.# #.# #.#.# #.# .#. #..
      #...# #..# .#. #.. .#.# #.# ##. .#. ### .#. .#.#. #.# .#. ###
    `),
    sheet('0123456789', 0, `
      ### .#. ### ### #.# ### ### ### ### ###
      #.# ##. ..# ..# #.# #.. #.. ..# #.# #.#
      #.# .#. ### .## ### ### ### .#. ### ###
      #.# .#. #.. ..# ..# ..# #.# .#. #.# ..#
      ### ### ### ### ..# ### ### .#. ### ###
    `),
    sheet('.,:;!?-+/\'"()%&*=<>#_', 0, `
      . .. . .. # ### ... ... ..# # #.# .# #. #.# .#.. ... ... ..# #.. #.#.# ...
      . .. # .# # ..# ... .#. ..# # #.# #. .# ..# #.#. #.# ### .#. .#. ##### ...
      . .. . .. # .#. ### ### .#. . ... #. .# .#. .#.. .#. ... #.. ..# #.#.# ...
      . .. # .# . ... ... .#. #.. . ... #. .# #.. #.#. #.# ### .#. .#. ##### ...
      # .# . .# # .#. ... ... #.. . ... .# #. #.# .#.# ... ... ..# #.. #.#.# ...
      . #. . #. . ... ... ... ... . ... .. .. ... .... ... ... ... ... ..... ###
    `),
    sheet('\u00ba\u00aa\u20ac\u00bf\u00a1', 0, `
      .#. .## .### .#. #
      #.# #.# #... ... .
      .#. .## ###. .#. #
      ... ... #... #.. #
      ### ### .### ### #
    `),
    sheet('\u00c1\u00c9\u00cd\u00d3\u00da\u00dc\u00d1', -2, `
      ..# ..# .# ..# ..# #.# .##.
      ... ... .. ... ... ... ....
      .#. ### #. .#. #.# #.# #..#
      #.# #.. #. #.# #.# #.# ##.#
      ### ##. #. #.# #.# #.# #.##
      #.# #.. #. #.# #.# #.# #..#
      #.# ### #. .#. ### ### #..#
    `),
  ],
);

// ---------------------------------------------------------------------------------------------------------
// FONT_SMALL - 5x7, the workhorse: HUD text, dialogue, posters, small shop signs. Proportional.
// Capitals and digits: rows 0-6. Lowercase: x-height 5 (rows 2-6), ascenders from row 0, descenders rows 7-8.
// ---------------------------------------------------------------------------------------------------------

/** 5x7 proportional font: printable ASCII, Spanish letters and punctuation, HUD arrows. @type {Font} */
export const FONT_SMALL = makeFont(
  { name: 'small', cap: 7, xHeight: 5, ascent: 3, descent: 2, lineHeight: 11, tracking: 1, space: 3 },
  [
    sheet('ABCDEFGHIJKLM', 0, `
      .###. ####. .###. ####. ##### ##### .###. #...# ### ..### #...# #.... #...#
      #...# #...# #...# #...# #.... #.... #...# #...# .#. ...#. #..#. #.... ##.##
      #...# #...# #.... #...# #.... #.... #.... #...# .#. ...#. #.#.. #.... #.#.#
      ##### ####. #.... #...# ####. ####. #.### ##### .#. ...#. ##... #.... #.#.#
      #...# #...# #.... #...# #.... #.... #...# #...# .#. ...#. #.#.. #.... #...#
      #...# #...# #...# #...# #.... #.... #...# #...# .#. #..#. #..#. #.... #...#
      #...# ####. .###. ####. ##### #.... .###. #...# ### .##.. #...# ##### #...#
    `),
    sheet('NOPQRSTUVWXYZ', 0, `
      #...# .###. ####. .###. ####. .###. ##### #...# #...# #...# #...# #...# #####
      ##..# #...# #...# #...# #...# #...# ..#.. #...# #...# #...# #...# #...# ....#
      #.#.# #...# #...# #...# #...# #.... ..#.. #...# #...# #...# .#.#. .#.#. ...#.
      #..## #...# ####. #...# ####. .###. ..#.. #...# #...# #.#.# ..#.. ..#.. ..#..
      #...# #...# #.... #.#.# #.#.. ....# ..#.. #...# .#.#. #.#.# .#.#. ..#.. .#...
      #...# #...# #.... #..#. #..#. #...# ..#.. #...# .#.#. ##.## #...# ..#.. #....
      #...# .###. #.... .##.# #...# .###. ..#.. .###. ..#.. #...# #...# ..#.. #####
    `),
    sheet('0123456789', 0, `
      .###. ..#.. .###. .###. ...#. ##### ..##. ##### .###. .###.
      #...# .##.. #...# #...# ..##. #.... .#... ....# #...# #...#
      #..## ..#.. ....# ....# .#.#. ####. #.... ...#. #...# #...#
      #.#.# ..#.. ...#. ..##. #..#. ....# ####. ..#.. .###. .####
      ##..# ..#.. ..#.. ....# ##### ....# #...# ..#.. #...# ....#
      #...# ..#.. .#... #...# ...#. #...# #...# ..#.. #...# ...#.
      .###. .###. ##### .###. ...#. .###. .###. ..#.. .###. .##..
    `),
    sheet('abcdefghijklm', 0, `
      ..... #.... ..... ....# ..... ..## ..... #.... # ..# #... # .....
      ..... #.... ..... ....# ..... .#.. ..... #.... . ... #... # .....
      .###. ####. .###. .#### .###. ###. .#### ####. # ..# #..# # ##.#.
      ....# #...# #...# #...# #...# .#.. #...# #...# # ..# #.#. # #.#.#
      .#### #...# #.... #...# ##### .#.. #...# #...# # ..# ##.. # #.#.#
      #...# #...# #...# #...# #.... .#.. #...# #...# # ..# #.#. # #.#.#
      .#### ####. .###. .#### .###. .#.. .#### #...# # ..# #..# # #.#.#
      ..... ..... ..... ..... ..... .... ....# ..... . ..# .... . .....
      ..... ..... ..... ..... ..... .... .###. ..... . ##. .... . .....
    `),
    sheet('nopqrstuvwxyz', 0, `
      ..... ..... ..... ..... .... ..... .#.. ..... ..... ..... ..... ..... .....
      ..... ..... ..... ..... .... ..... .#.. ..... ..... ..... ..... ..... .....
      ####. .###. ####. .#### #.## .#### ###. #...# #...# #...# #...# #...# #####
      #...# #...# #...# #...# ##.. #.... .#.. #...# #...# #...# .#.#. #...# ...#.
      #...# #...# #...# #...# #... .###. .#.. #...# #...# #.#.# ..#.. #...# ..#..
      #...# #...# #...# #...# #... ....# .#.. #...# .#.#. #.#.# .#.#. #...# .#...
      #...# .###. ####. .#### #... ####. ..## .#### ..#.. .#.#. #...# .#### #####
      ..... ..... #.... ....# .... ..... .... ..... ..... ..... ..... ....# .....
      ..... ..... #.... ....# .... ..... .... ..... ..... ..... ..... .###. .....
    `),
    sheet('!"#$%&\'()*+,-./', 0, `
      # #.# .#.#. ..#.. ##..# .##.. # .# #. ..... ..... .. ... . ..#
      # #.# .#.#. .#### ##.#. #..#. # #. .# ..#.. ..#.. .. ... . ..#
      # ... ##### #.#.. ...#. #.#.. . #. .# #.#.# ..#.. .. ... . .#.
      # ... .#.#. .###. ..#.. .#... . #. .# .###. ##### .. ### . .#.
      # ... ##### ..#.# .#... #.#.# . #. .# #.#.# ..#.. .. ... . .#.
      . ... .#.#. ####. .#.## #..#. . #. .# ..#.. ..#.. .. ... . #..
      # ... .#.#. ..#.. #..## .##.# . .# #. ..... ..... .# ... # #..
      . ... ..... ..... ..... ..... . .. .. ..... ..... #. ... . ...
    `),
    sheet(':;<=>?@[\\]^_`{|}~', 0, `
      . .. ...# .... #... .###. .###. ## #.. ## .#. ..... #. ..# # #.. .....
      . .. ..#. .... .#.. #...# #...# #. #.. .# #.# ..... .# .#. # .#. .....
      . .. .#.. #### ..#. ....# #.### #. .#. .# ... ..... .. .#. # .#. .#...
      # .# #... .... ...# ...#. #.#.# #. .#. .# ... ..... .. #.. # ..# #.#.#
      . .. .#.. #### ..#. ..#.. #.### #. .#. .# ... ..... .. .#. # .#. ...#.
      . .. ..#. .... .#.. ..... #.... #. ..# .# ... ..... .. .#. # .#. .....
      # .# ...# .... #... ..#.. .#### ## ..# ## ... ..... .. ..# # #.. .....
      . #. .... .... .... ..... ..... .. ... .. ... ##### .. ... . ... .....
    `),
    sheet('\u00c1\u00c9\u00cd\u00d3\u00da\u00dc\u00d1', -3, `
      ...#. ...#. ..# ...#. ...#. ..... .##.#
      ..#.. ..#.. .#. ..#.. ..#.. .#.#. #..#.
      ..... ..... ... ..... ..... ..... .....
      .###. ##### ### .###. #...# #...# #...#
      #...# #.... .#. #...# #...# #...# ##..#
      #...# #.... .#. #...# #...# #...# #.#.#
      ##### ####. .#. #...# #...# #...# #..##
      #...# #.... .#. #...# #...# #...# #...#
      #...# #.... .#. #...# #...# #...# #...#
      #...# ##### ### .###. .###. .###. #...#
    `),
    sheet('\u00e1\u00e9\u00ed\u00f3\u00fa\u00fc\u00f1', -1, `
      ...#. ...#. .# ...#. ...#. ..... .##.#
      ..#.. ..#.. #. ..#.. ..#.. .#.#. #..#.
      ..... ..... .. ..... ..... ..... .....
      .###. .###. #. .###. #...# #...# ####.
      ....# #...# #. #...# #...# #...# #...#
      .#### ##### #. #...# #...# #...# #...#
      #...# #.... #. #...# #...# #...# #...#
      .#### .###. #. .###. .#### .#### #...#
    `),
    sheet('\u00bf\u00a1\u00ba\u00aa\u20ac\u00b0\u00b7\u00ab\u00bb\u2026\u00d7', 0, `
      ..... . .#. .## ..### .#. . ..... ..... ..... ...
      ..... . #.# #.# .#... #.# . ..... ..... ..... ...
      ..#.. # .#. .## ####. .#. . ..... ..... ..... ...
      ..... . ... ... .#... ... # .#..# #..#. ..... #.#
      ..#.. # ### ### ####. ... . #..#. .#..# ..... .#.
      .#... # ... ... .#... ... . .#..# #..#. ..... #.#
      #.... # ... ... ..### ... . ..... ..... #.#.# ...
      #...# # ... ... ..... ... . ..... ..... ..... ...
      .###. # ... ... ..... ... . ..... ..... ..... ...
    `),
    sheet('\u2190\u2192\u2191\u2193\u2013\u2014\u2022', 0, `
      ....... ....... ..#.. ..#.. .... ...... ..
      ..#.... ....#.. .###. ..#.. .... ...... ..
      .#..... .....#. #.#.# ..#.. .... ...... ##
      ####### ####### ..#.. ..#.. #### ###### ##
      .#..... .....#. ..#.. #.#.# .... ...... ..
      ..#.... ....#.. ..#.. .###. .... ...... ..
      ....... ....... ..#.. ..#.. .... ...... ..
    `),
  ],
);

// ---------------------------------------------------------------------------------------------------------
// FONT_BOLD - heavy 7x9 capitals with 2 px strokes: BAR LA GOTA, FARMACIA, CHURROS 24H ...
// ---------------------------------------------------------------------------------------------------------

/** 7x9 heavy capitals + digits + punctuation + Spanish capitals (2 px strokes). Lowercase is drawn in capitals. @type {Font} */
export const FONT_BOLD = makeFont(
  { name: 'bold', cap: 9, ascent: 3, descent: 1, lineHeight: 13, tracking: 1, space: 4, upperOnly: true },
  [
    sheet('ABCDEFGHI', 0, `
      ..###.. ######. .#####. ######. ###### ###### .#####. ##...## ##
      .#####. ##...## ##...## ##...## ##.... ##.... ##...## ##...## ##
      ##...## ##...## ##..... ##...## ##.... ##.... ##..... ##...## ##
      ##...## ##...## ##..... ##...## ##.... ##.... ##..... ##...## ##
      ##...## ######. ##..... ##...## #####. #####. ##.#### ####### ##
      ####### ##...## ##..... ##...## ##.... ##.... ##...## ##...## ##
      ##...## ##...## ##..... ##...## ##.... ##.... ##...## ##...## ##
      ##...## ##...## ##...## ##...## ##.... ##.... ##...## ##...## ##
      ##...## ######. .#####. ######. ###### ##.... .#####. ##...## ##
    `),
    sheet('JKLMNOPQR', 0, `
      ....## ##...## ##.... ##.....## ##...## .#####. ######. .#####. ######.
      ....## ##..##. ##.... ###...### ###..## ##...## ##...## ##...## ##...##
      ....## ##.##.. ##.... ####.#### ####.## ##...## ##...## ##...## ##...##
      ....## ####... ##.... ##.###.## ##.#### ##...## ##...## ##...## ##...##
      ....## ###.... ##.... ##..#..## ##..### ##...## ######. ##...## ######.
      ....## ####... ##.... ##.....## ##...## ##...## ##..... ##...## ##.##..
      ##..## ##.##.. ##.... ##.....## ##...## ##...## ##..... ##.#.## ##..##.
      ##..## ##..##. ##.... ##.....## ##...## ##...## ##..... ##..##. ##...##
      .####. ##...## ###### ##.....## ##...## .#####. ##..... .###.## ##...##
    `),
    sheet('STUVWXYZ', 0, `
      .#####. ###### ##...## ##...## ##.....## ##...## ##..## #######
      ##...## ..##.. ##...## ##...## ##.....## ##...## ##..## .....##
      ##..... ..##.. ##...## ##...## ##.....## .##.##. ##..## ....##.
      ###.... ..##.. ##...## ##...## ##..#..## ..###.. .####. ...##..
      .#####. ..##.. ##...## ##...## ##.###.## ..###.. ..##.. ..##...
      ....### ..##.. ##...## .##.##. ####.#### ..###.. ..##.. .##....
      .....## ..##.. ##...## .##.##. ###...### .##.##. ..##.. ##.....
      ##...## ..##.. ##...## ..###.. ##.....## ##...## ..##.. ##.....
      .#####. ..##.. .#####. ..###.. ##.....## ##...## ..##.. #######
    `),
    sheet('0123456789', 0, `
      .#####. ..##.. .#####. .#####. ....### ####### .#####. ####### .#####. .#####.
      ##...## .###.. ##...## ##...## ...#### ##..... ##...## .....## ##...## ##...##
      ##...## ####.. .....## .....## ..##.## ##..... ##..... .....## ##...## ##...##
      ##...## ..##.. .....## .....## .##..## ######. ##..... ....##. ##...## ##...##
      ##...## ..##.. ....##. ..####. ##...## .....## ######. ...##.. .#####. .######
      ##...## ..##.. ..###.. .....## ####### .....## ##...## ...##.. ##...## .....##
      ##...## ..##.. .##.... .....## .....## .....## ##...## ..##... ##...## .....##
      ##...## ..##.. ##..... ##...## .....## ##...## ##...## ..##... ##...## ##...##
      .#####. ###### ####### .#####. .....## .#####. .#####. ..##... .#####. .#####.
    `),
    sheet('.,:;!?-+/\'"()', 0, `
      .. .. .. .. ## .#####. ..... ...... ....## ## ##.## .## ##.
      .. .. .. .. ## ##...## ..... ...... ....## ## ##.## ##. .##
      .. .. .. .. ## .....## ..... ..##.. ...##. ## ##.## ##. .##
      .. .. ## ## ## ....##. ..... ..##.. ...##. .. ..... ##. .##
      .. .. ## ## ## ...##.. ##### ###### ..##.. .. ..... ##. .##
      .. .. .. .. ## ...##.. ##### ###### ..##.. .. ..... ##. .##
      .. .. .. .. .. ....... ..... ..##.. .##... .. ..... ##. .##
      ## ## ## ## ## ...##.. ..... ..##.. .##... .. ..... ##. .##
      ## ## ## ## ## ...##.. ..... ...... ##.... .. ..... .## ##.
      .. #. .. #. .. ....... ..... ...... ...... .. ..... ... ...
    `),
    sheet('&%\u20ac*=#', 0, `
      ..###... .##...## ...####. ...... ..... .##.##.
      .##.##.. #..#.##. ..##..## ..##.. ..... .##.##.
      .##.##.. #..#.##. .##..... #.##.# ##### #######
      ..###... .##.##.. #####... .####. ##### .##.##.
      .###..## ...##... .##..... #.##.# ..... .##.##.
      ##.##.#. ..##.##. #####... ..##.. ##### #######
      ##..###. .##.#..# .##..... ...... ##### .##.##.
      ##...##. .##.#..# ..##..## ...... ..... .##.##.
      .####.## ##...##. ...####. ...... ..... .......
    `),
    sheet('\u00ba\u00aa\u00bf\u00a1', 0, `
      .###. .#### ...##.. ##
      ##.## ##.## ...##.. ##
      ##.## ##.## ....... ..
      .###. .#### ...##.. ##
      ..... ..... ...##.. ##
      ##### ##### ..##... ##
      ..... ..... .##.... ##
      ..... ..... ##...## ##
      ..... ..... .#####. ##
    `),
    sheet('\u00c1\u00c9\u00cd\u00d3\u00da\u00dc\u00d1', -3, `
      ....##. ...##. .## ....##. ....##. .##.##. .###..#
      ...##.. ..##.. ##. ...##.. ...##.. .##.##. #..###.
      ....... ...... ... ....... ....... ....... .......
      ..###.. ###### ##. .#####. ##...## ##...## ##...##
      .#####. ##.... ##. ##...## ##...## ##...## ###..##
      ##...## ##.... ##. ##...## ##...## ##...## ####.##
      ##...## ##.... ##. ##...## ##...## ##...## ##.####
      ##...## #####. ##. ##...## ##...## ##...## ##..###
      ####### ##.... ##. ##...## ##...## ##...## ##...##
      ##...## ##.... ##. ##...## ##...## ##...## ##...##
      ##...## ##.... ##. ##...## ##...## ##...## ##...##
      ##...## ###### ##. .#####. .#####. .#####. ##...##
    `),
  ],
);

// ---------------------------------------------------------------------------------------------------------
// FONT_TALL - narrow, tall capitals (5x11, 1 px strokes): vertical signs, neon tubes, HOTEL / PENSION.
// ---------------------------------------------------------------------------------------------------------

/** 5x11 condensed capitals + digits + punctuation + Spanish capitals (1 px strokes). Lowercase is drawn in capitals. @type {Font} */
export const FONT_TALL = makeFont(
  { name: 'tall', cap: 11, ascent: 3, descent: 1, lineHeight: 15, tracking: 1, space: 3, upperOnly: true },
  [
    sheet('ABCDEFGHIJKLM', 0, `
      .###. ####. .###. ####. #### #### .###. #...# # ...# #...# #... #...#
      #...# #...# #...# #...# #... #... #...# #...# # ...# #...# #... ##.##
      #...# #...# #.... #...# #... #... #.... #...# # ...# #..#. #... ##.##
      #...# #...# #.... #...# #... #... #.... #...# # ...# #..#. #... #.#.#
      #...# #...# #.... #...# #... #... #.... #...# # ...# #.#.. #... #.#.#
      ##### ####. #.... #...# ###. ###. #.### ##### # ...# ##... #... #.#.#
      #...# #...# #.... #...# #... #... #...# #...# # ...# #.#.. #... #...#
      #...# #...# #.... #...# #... #... #...# #...# # ...# #..#. #... #...#
      #...# #...# #.... #...# #... #... #...# #...# # ...# #..#. #... #...#
      #...# #...# #...# #...# #... #... #...# #...# # #..# #...# #... #...#
      #...# ####. .###. ####. #### #... .###. #...# # .##. #...# #### #...#
    `),
    sheet('NOPQRSTUVWXYZ', 0, `
      #...# .###. ####. .###. ####. .###. ##### #...# #...# #...# #...# #...# #####
      ##..# #...# #...# #...# #...# #...# ..#.. #...# #...# #...# #...# #...# ....#
      ##..# #...# #...# #...# #...# #.... ..#.. #...# #...# #...# #...# #...# ....#
      #.#.# #...# #...# #...# #...# #.... ..#.. #...# #...# #...# .#.#. #...# ...#.
      #.#.# #...# #...# #...# #...# #.... ..#.. #...# #...# #...# .#.#. .#.#. ...#.
      #.#.# #...# ####. #...# ####. .###. ..#.. #...# #...# #.#.# ..#.. .#.#. ..#..
      #..## #...# #.... #...# #.#.. ....# ..#.. #...# #...# #.#.# .#.#. ..#.. .#...
      #..## #...# #.... #...# #.#.. ....# ..#.. #...# .#.#. #.#.# .#.#. ..#.. .#...
      #...# #...# #.... #.#.# #..#. ....# ..#.. #...# .#.#. ##.## #...# ..#.. #....
      #...# #...# #.... #..#. #..#. #...# ..#.. #...# ..#.. ##.## #...# ..#.. #....
      #...# .###. #.... .##.# #...# .###. ..#.. .###. ..#.. #...# #...# ..#.. #####
    `),
    sheet('0123456789', 0, `
      .###. ..#.. .###. .###. ...#. ##### .###. ##### .###. .###.
      #...# .##.. #...# #...# ..##. #.... #...# ....# #...# #...#
      #...# #.#.. ....# ....# ..##. #.... #.... ....# #...# #...#
      #...# ..#.. ....# ....# .#.#. #.... #.... ...#. #...# #...#
      #...# ..#.. ....# ....# .#.#. ####. #.... ...#. #...# #...#
      #...# ..#.. ...#. .###. #..#. ....# ####. ..#.. .###. .####
      #...# ..#.. ..#.. ....# #..#. ....# #...# ..#.. #...# ....#
      #...# ..#.. .#... ....# ##### ....# #...# ..#.. #...# ....#
      #...# ..#.. #.... ....# ...#. ....# #...# .#... #...# ....#
      #...# ..#.. #.... #...# ...#. #...# #...# .#... #...# #...#
      .###. ##### ##### .###. ...#. .###. .###. .#... .###. .###.
    `),
    sheet('.,:;!?-+/\'"()&\u20ac', 0, `
      . .. . .. # .###. ... ..... ...# # #.# .# #. .##.. ..###
      . .. . .. # #...# ... ..... ...# # #.# #. .# #..#. .#...
      . .. . .. # ....# ... ..... ...# # #.# #. .# #..#. #....
      . .. # .# # ....# ... ..#.. ..#. . ... #. .# #..#. #....
      . .. . .. # ...#. ... ..#.. ..#. . ... #. .# .##.. ###..
      . .. . .. # ..#.. ### ##### ..#. . ... #. .# #..#. #....
      . .. . .. # ..#.. ... ..#.. .#.. . ... #. .# #.#.# ###..
      . .. . .. # ..#.. ... ..#.. .#.. . ... #. .# #..#. #....
      . .. # .# . ..... ... ..... .#.. . ... #. .# #..#. #....
      . .. . .. . ..... ... ..... #... . ... #. .# #..#. .#...
      # .# . .# # ..#.. ... ..... #... . ... .# #. .##.# ..###
      . #. . #. . ..... ... ..... .... . ... .. .. ..... .....
    `),
    sheet('\u00ba\u00aa\u00bf\u00a1', 0, `
      .#. .## ..#.. #
      #.# #.# ..... .
      #.# #.# ..#.. #
      .#. .## ..#.. #
      ... ... ..#.. #
      ### ### .#... #
      ... ... #.... #
      ... ... #.... #
      ... ... #.... #
      ... ... #...# #
      ... ... .###. #
    `),
    sheet('\u00c1\u00c9\u00cd\u00d3\u00da\u00dc\u00d1', -3, `
      ...#. ..#. .# ...#. ...#. ..... .##.#
      ..#.. .#.. #. ..#.. ..#.. .#.#. #..#.
      ..... .... .. ..... ..... ..... .....
      .###. #### #. .###. #...# #...# #...#
      #...# #... #. #...# #...# #...# ##..#
      #...# #... #. #...# #...# #...# ##..#
      #...# #... #. #...# #...# #...# #.#.#
      #...# #... #. #...# #...# #...# #.#.#
      ##### ###. #. #...# #...# #...# #.#.#
      #...# #... #. #...# #...# #...# #..##
      #...# #... #. #...# #...# #...# #..##
      #...# #... #. #...# #...# #...# #...#
      #...# #... #. #...# #...# #...# #...#
      #...# #### #. .###. .###. .###. #...#
    `),
  ],
);

// ---------------------------------------------------------------------------------------------------------
// FONT_DISPLAY - 10x14 heavy capitals with 3 px stems, 2 px bars and rounded bowls: the big shop signs
// (BAR LA GOTA, FARMACIA ...) and the game title. Draw it with tracking 2 (its default).
// ---------------------------------------------------------------------------------------------------------

const D_A = `
...###...
...###...
..#####..
..#####..
..##.##..
.###.###.
.###.###.
.###.###.
#########
#########
###...###
###...###
###...###
###...###`;
const D_E = `
#########
#########
###......
###......
###......
###......
#######..
#######..
###......
###......
###......
###......
#########
#########`;
const D_I = `
###
###
###
###
###
###
###
###
###
###
###
###
###
###`;
const D_O = `
..######..
.########.
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
.########.
..######..`;
const D_U = `
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
.########.
..######..`;
const D_N = `
###....###
####...###
####...###
#####..###
#####..###
######.###
######.###
###.######
###.######
###..#####
###..#####
###...####
###...####
###....###`;
/** Put an accent (rows of '#'/'.') above a glyph: accent rows, one empty row, then the letter. */
const accent = (acc, glyph, pad = 0) => {
  const g = glyph.trim().split('\n').map((l) => '.'.repeat(pad) + l + '.'.repeat(pad));
  const w = g[0].length;
  const a = acc.trim().split('\n').map((l) => { const left = (w - l.length) >> 1; return '.'.repeat(left) + l + '.'.repeat(w - l.length - left); });
  while (a.length < 3) a.unshift('.'.repeat(w));
  return [...a, '.'.repeat(w), ...g].join('\n');
};
const ACUTE = `
..###
.###.
###..`;
const UMLAUT = `
##..##
##..##`;
const TILDE = `
.###..##
##..###.`;

/** 10x14 heavy display capitals + digits + punctuation + Spanish capitals. Lowercase is drawn in capitals. @type {Font} */
export const FONT_DISPLAY = makeFont(
  { name: 'display', cap: 14, ascent: 4, descent: 2, lineHeight: 20, tracking: 2, space: 5, upperOnly: true },
  [
    stack('ABCDEFGHIJ', 0, `${D_A}

########..
#########.
###....###
###....###
###....###
###...###.
########..
########..
###...###.
###....###
###....###
###....###
#########.
########..

..######..
.########.
###....###
###....###
###.......
###.......
###.......
###.......
###.......
###.......
###....###
###....###
.########.
..######..

#######...
########..
###...###.
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###...###.
########..
#######...
${D_E}

#########
#########
###......
###......
###......
###......
#######..
#######..
###......
###......
###......
###......
###......
###......

..######..
.########.
###....###
###....###
###.......
###.......
###.......
###..#####
###..#####
###....###
###....###
###....###
.########.
..######..

###....###
###....###
###....###
###....###
###....###
###....###
##########
##########
###....###
###....###
###....###
###....###
###....###
###....###
${D_I}

.....###
.....###
.....###
.....###
.....###
.....###
.....###
.....###
.....###
.....###
###..###
###..###
########
.######.
`),
    stack('KLMNOPQRS', 0, `
###....###
###...###.
###..###..
###.###...
######....
#####.....
#####.....
######....
###.###...
###.###...
###..###..
###...###.
###....###
###....###

###......
###......
###......
###......
###......
###......
###......
###......
###......
###......
###......
###......
#########
#########

###.......###
####.....####
#####...#####
######.######
###.#####.###
###..###..###
###...#...###
###.......###
###.......###
###.......###
###.......###
###.......###
###.......###
###.......###
${D_N}
${D_O}

########..
#########.
###....###
###....###
###....###
###....###
#########.
########..
###.......
###.......
###.......
###.......
###.......
###.......

..######..
.########.
###....###
###....###
###....###
###....###
###....###
###....###
###....###
###.##.###
###.######
###..####.
.#########
..####.###

########..
#########.
###....###
###....###
###....###
###....###
#########.
########..
###.###...
###..###..
###..###..
###...###.
###...###.
###....###

..######..
.########.
###....###
###....###
###.......
####......
.#######..
..#######.
......####
.......###
###....###
###....###
.########.
..######..
`),
    stack('TUVWXYZ', 0, `
#########
#########
...###...
...###...
...###...
...###...
...###...
...###...
...###...
...###...
...###...
...###...
...###...
...###...
${D_U}

###...###
###...###
###...###
###...###
.###.###.
.###.###.
.###.###.
.###.###.
..##.##..
..#####..
..#####..
...###...
...###...
...###...

###.......###
###.......###
###.......###
###.......###
###.......###
###.......###
###.......###
###...#...###
###..###..###
###.#####.###
######.######
#####...#####
####.....####
###.......###

###...###
###...###
.###.###.
.###.###.
..#####..
..#####..
...###...
...###...
..#####..
..#####..
.###.###.
.###.###.
###...###
###...###

###...###
###...###
###...###
.###.###.
.###.###.
..#####..
..#####..
...###...
...###...
...###...
...###...
...###...
...###...
...###...

#########
#########
......###
.....###.
.....###.
....###..
...###...
...###...
..###....
.###.....
.###.....
###......
#########
#########
`),
    stack('0123456789', 0, `
..#####..
.#######.
###...###
###...###
###...###
###...###
###...###
###...###
###...###
###...###
###...###
###...###
.#######.
..#####..

..###..
.####..
#####..
#####..
..###..
..###..
..###..
..###..
..###..
..###..
..###..
..###..
#######
#######

..#####..
.#######.
###...###
###...###
......###
......###
.....###.
....###..
...###...
..###....
.###.....
###......
#########
#########

..#####..
.#######.
###...###
......###
......###
.....###.
...####..
...####..
.....###.
......###
......###
###...###
.#######.
..#####..

.....####.
....#####.
....#####.
...##.###.
...##.###.
..##..###.
..##..###.
.##...###.
##....###.
##########
##########
......###.
......###.
......###.

#########
#########
###......
###......
###......
#######..
########.
.....####
......###
......###
###...###
###...###
.#######.
..#####..

..#####..
.#######.
###...###
###......
###......
#######..
########.
###..####
###...###
###...###
###...###
###...###
.#######.
..#####..

#########
#########
......###
......###
.....###.
.....###.
....###..
....###..
...###...
...###...
...###...
..###....
..###....
..###....

..#####..
.#######.
###...###
###...###
###...###
.###.###.
..#####..
.#######.
###...###
###...###
###...###
###...###
.#######.
..#####..

..#####..
.#######.
###...###
###...###
###...###
###...###
####..###
.########
..#######
......###
......###
###...###
.#######.
..#####..
`),
    stack('.,:!\u00a1?\u00bf-\'&/+\u00ba\u00aa\u20ac', 0, `
...
...
...
...
...
...
...
...
...
...
...
###
###
###

...
...
...
...
...
...
...
...
...
...
...
###
###
###
.##
##.

...
...
...
...
###
###
###
...
...
...
...
###
###
###

###
###
###
###
###
###
###
###
###
.#.
...
###
###
###

###
###
###
...
.#.
###
###
###
###
###
###
###
###
###

..#####..
.#######.
###...###
###...###
......###
.....###.
....###..
...###...
...###...
...###...
.........
...###...
...###...
...###...

...###...
...###...
...###...
.........
...###...
...###...
...###...
..###....
.###.....
###......
###...###
###...###
.#######.
..#####..

......
......
......
......
......
......
######
######

###
###
###
.##
.#.

..#####....
.#######...
###...###..
###...###..
###...###..
.###.###...
..#####....
.######.###
###..######
###...####.
###....###.
###...####.
.##########
..#####.###

....###
....###
....###
...###.
...###.
...###.
..###..
..###..
..###..
.###...
.###...
###....
###....
###....

........
........
........
...##...
...##...
...##...
########
########
...##...
...##...
...##...

.####.
##..##
##..##
##..##
.####.
......
######

.####.
....##
.#####
##..##
.#####
......
######

...######.
..########
.###....##
.###......
.###......
#######...
#######...
.###......
#######...
#######...
.###......
.###....##
..########
...######.
`),
    stack('\u00c1\u00c9\u00cd\u00d3\u00da\u00dc\u00d1', -4, [
      accent(ACUTE, D_A), accent(ACUTE, D_E), accent(ACUTE, D_I, 1), accent(ACUTE, D_O), accent(ACUTE, D_U),
      accent(UMLAUT, D_U), accent(TILDE, D_N),
    ].join('\n\n')),
  ],
);

/** All fonts by name, for tools and galleries. */
export const FONTS = { tiny: FONT_TINY, small: FONT_SMALL, bold: FONT_BOLD, tall: FONT_TALL, display: FONT_DISPLAY };

// ---------------------------------------------------------------------------------------------------------
// Japanese and the invented glyphs (art in font_jp.js), merged into the fonts above
// ---------------------------------------------------------------------------------------------------------

/** Every kana the fonts know: katakana with voiced and small forms, ー and ・. */
export const JP_KANA = KANA11[0].replace('\ufe31', '') + 'ガギグゲゴザジズゼゾダヂヅデドバビブベボヴパピプペポ' + SMALL5[0];
/** The kanji of FONT_BOLD, FONT_TALL and FONT_DISPLAY. */
export const JP_KANJI = KANJI11[0];
/** The kanji FONT_SMALL draws at its own size (the others it borrows from FONT_TALL). */
export const JP_KANJI_SMALL = KANJI7[0];
/** First code point of the invented script: the glyph of Latin letter L is String.fromCharCode(GLYPH_BASE + code of L). */
export const GLYPH_BASE = 0xe000;

/**
 * Write a text in the invented futuristic script: every Latin letter (accents dropped) becomes its glyph, the rest
 * (digits, spaces, punctuation, Japanese) stays as it is. Example: toGlyphs('Neo 24') -> three glyphs, a space, 24.
 * @param {string} str @returns {string}
 */
export function toGlyphs(str) {
  let out = '';
  for (const ch of String(str)) {
    const b = ch.normalize('NFD').charAt(0).toUpperCase();
    out += b.length === 1 && b >= 'A' && b <= 'Z' ? String.fromCharCode(GLYPH_BASE + b.charCodeAt(0)) : ch;
  }
  return out;
}

/** a glyph moved dy rows down */
const shifted = (g, dy) => ({ w: g.w, y0: g.y0 + dy, rows: g.rows.slice() });

/** 2 px vertical stems: ink spreads one column to the right unless that would close a 1 px gap */
function emboldened(g) {
  return { w: g.w + 1, y0: g.y0, rows: g.rows.map((b) => b | ((b << 1) & ~(b >> 1))) };
}

/** the ink of a glyph as a set of 'x,y' (y relative to the cap line) */
function inkOf(g) {
  const ink = new Set();
  g.rows.forEach((b, r) => { for (let c = 0; c < g.w; c++) if (b & (1 << c)) ink.add(c + ',' + (g.y0 + r)); });
  return ink;
}

/** a glyph from a set of 'x,y' ink pixels */
function fromInk(ink, w) {
  let y0 = Infinity, y1 = -Infinity;
  for (const k of ink) { const y = +k.split(',')[1]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const rows = new Array(y1 - y0 + 1).fill(0);
  for (const k of ink) { const [x, y] = k.split(',').map(Number); rows[y - y0] |= 1 << x; }
  return { w, y0, rows };
}

/**
 * A voiced (゛) or half-voiced (゜) kana: the marks go in the top-right corner of the base glyph when that corner
 * is free, otherwise just above it (like an accent).
 * @param {Glyph} base @param {boolean} half @param {number} cap  cap height of the set (7 or 11)
 */
function withMarks(base, half, cap) {
  const ink = inkOf(base);
  const w = base.w + 1, x = w - 1;
  const marks = half ? [[x - 1, 0], [x - 2, 1], [x, 1], [x - 1, 2]] : cap > 8 ? [[x - 2, 0], [x - 2, 1], [x, 0], [x, 1]] : [[x - 2, 0], [x, 0]];
  const h = Math.max(...marks.map((m) => m[1])) + 1;
  const free = (dy) => {
    for (let yy = dy - 1; yy <= dy + h; yy++) for (let xx = x - 3; xx <= x; xx++) if (ink.has(xx + ',' + yy)) return false;
    return true;
  };
  const dy = free(0) ? 0 : -h - 1;
  for (const [mx, my] of marks) ink.add(mx + ',' + (my + dy));
  return fromInk(ink, w);
}

/** the glyph table of the Japanese set at one size */
function jpSet(name, kana, kanji, small, smallDy) {
  const g = parseGlyphs(name, [stack(kana[0], 0, kana[1]), stack(kanji[0], 0, kanji[1])]);
  const sm = parseGlyphs(name, [stack(small[0], 0, small[1])]);
  const cap = g['\u30a2'].rows.length;
  const SMALL_OF = small[0].length === 9 && small[0][0] === '\u30a1' ? null : 'アイウエオヤユヨツ';
  'ァィゥェォャュョッ'.split('').forEach((ch, i) => { g[ch] = shifted(sm[SMALL_OF ? SMALL_OF[i] : ch], smallDy); });
  const VOICED = { ガ: 'カ', ギ: 'キ', グ: 'ク', ゲ: 'ケ', ゴ: 'コ', ザ: 'サ', ジ: 'シ', ズ: 'ス', ゼ: 'セ', ゾ: 'ソ', ダ: 'タ', ヂ: 'チ',
    ヅ: 'ツ', デ: 'テ', ド: 'ト', バ: 'ハ', ビ: 'ヒ', ブ: 'フ', ベ: 'ヘ', ボ: 'ホ', ヴ: 'ウ' };
  for (const [v, b] of Object.entries(VOICED)) g[v] = withMarks(g[b], false, cap);
  for (const [v, b] of Object.entries({ パ: 'ハ', ピ: 'ヒ', プ: 'フ', ペ: 'ヘ', ポ: 'ホ' })) g[v] = withMarks(g[b], true, cap);
  return g;
}

/**
 * The invented script at one size: every 3 x 5 cell of font_jp.js becomes strokes between its ink cells (4-
 * neighbours, and diagonals where there is no square path), redrawn in a w x h box and thickened by bx / by px.
 * @param {Object<string, Glyph>} cells @param {number} w @param {number} h @param {number} bx @param {number} by
 */
function glyphSet(cells, w, h, bx, by) {
  const out = Object.create(null);
  for (const [ch, cell] of Object.entries(cells)) {
    const n = cell.rows.length;
    const on = (c, r) => c >= 0 && c < 3 && r >= 0 && r < n && !!(cell.rows[r] & (1 << c));
    const X = (c) => Math.round((c * (w - 1)) / 2), Y = (r) => cell.y0 + Math.round((r * (h - 1)) / 4);
    const ink = new Set();
    const line = (x0, y0, x1, y1) => {
      const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (;;) {
        ink.add(x0 + ',' + y0);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    };
    for (let r = 0; r < n; r++) for (let c = 0; c < 3; c++) {
      if (!on(c, r)) continue;
      ink.add(X(c) + ',' + Y(r));
      if (on(c + 1, r)) line(X(c), Y(r), X(c + 1), Y(r));
      if (on(c, r + 1)) line(X(c), Y(r), X(c), Y(r + 1));
      if (on(c + 1, r + 1) && !on(c + 1, r) && !on(c, r + 1)) line(X(c), Y(r), X(c + 1), Y(r + 1));
      if (on(c - 1, r + 1) && !on(c - 1, r) && !on(c, r + 1)) line(X(c), Y(r), X(c - 1), Y(r + 1));
    }
    const grown = new Set();
    for (const k of ink) {
      const [x, y] = k.split(',').map(Number);
      for (let j = 0; j <= by; j++) for (let i = 0; i <= bx; i++) grown.add((x + i) + ',' + (y + j));
    }
    out[String.fromCharCode(GLYPH_BASE + ch.charCodeAt(0))] = fromInk(grown, w + bx);
  }
  return out;
}

{
  const J11 = jpSet('jp11', KANA11, KANJI11, KANA7, 4);
  const J7 = jpSet('jp7', KANA7, KANJI7, SMALL5, 2);
  const cells = parseGlyphs('glyphs', [stack(GLYPHS[0], 0, GLYPHS[1])]);
  const add = (font, table, map = (g) => g) => { for (const [ch, g] of Object.entries(table)) if (!font.glyphs[ch]) font.glyphs[ch] = map(g); };
  add(FONT_TALL, J11);
  add(FONT_BOLD, J11, (g) => shifted(emboldened(g), -1));
  add(FONT_DISPLAY, J11, (g) => shifted(emboldened(g), 2));
  add(FONT_SMALL, J7);
  FONT_SMALL.borrow = FONT_TALL; FONT_SMALL.borrowDy = -2;
  FONT_TINY.borrow = FONT_SMALL; FONT_TINY.borrowDy = -1;
  add(FONT_TINY, glyphSet(cells, 3, 5, 0, 0));
  add(FONT_SMALL, glyphSet(cells, 5, 7, 0, 0));
  add(FONT_BOLD, glyphSet(cells, 5, 8, 1, 1));
  add(FONT_TALL, glyphSet(cells, 5, 11, 0, 0));
  add(FONT_DISPLAY, glyphSet(cells, 7, 13, 2, 1));
  for (const [name, top, art] of YEN) add(FONTS[name], parseGlyphs(name, [stack('\u00a5', top, art)]));
}
