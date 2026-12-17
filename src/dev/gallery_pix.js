// AZAHAR dev gallery for the pixel-art toolkit (src/art/pix.js, palette.js, font.js).
//   node tools/sprites.cjs --module src/dev/gallery_pix.js --out sheet.png --scale 4 --only study
// Sprites: pal_material, pal_light (palette swatches), primitives, dither, fonts, normals, sheet (frame test)
// and "study": a 150 x 128 piece of wall painted with the toolkit - read it as the reference example of how
// a lit sprite is built (colour + height + gloss + emission, weathering, edge treatment).

import { Surface, PATTERNS, shift } from '../art/pix.js';
import { PAL, PAL_FAMILIES, GLOSS, NEON } from '../art/palette.js';
import { FONT_TINY, FONT_SMALL, FONT_BOLD, FONT_TALL, FONT_DISPLAY } from '../art/font.js';

const BG = '#1d1d2a';
const INK = '#b9bdd6';

/** Swatch table of PAL ramps. emissive = also write the colours into the emissive channel. */
function swatches(names, cols, emissive) {
  const rowH = 10;
  const colW = 126;
  const rows = Math.ceil(names.length / cols);
  const s = new Surface(cols * colW + 4, rows * rowH + 4).clear(BG);
  names.forEach((name, i) => {
    const x = 4 + Math.floor(i / rows) * colW;
    const y = 3 + (i % rows) * rowH;
    s.text(name, x, y + 1, { font: FONT_TINY, mat: INK });
    PAL[name].forEach((c, k) => s.rect(x + 62 + k * 10, y, 10, 8, emissive && !name.endsWith('Off') ? { c, e: c } : c));
  });
  return s;
}

function primitives() {
  const s = new Surface(300, 150).clear(BG);
  const A = PAL.tileYellow[2];
  const B = PAL.neonCyan[1];
  const C = PAL.flower[2];
  const lab = (t, x, y) => s.text(t, x, y, { font: FONT_TINY, mat: INK });
  lab('PX HLINE VLINE', 2, 2);
  s.px(4, 11, A).px(6, 11, B).px(8, 11, C).hline(12, 11, 16, A).vline(32, 9, 8, B);
  lab('RECT FRAME', 2, 20);
  s.rect(4, 28, 12, 8, A).frame(20, 28, 12, 8, B).frame(36, 27, 14, 10, C, 2);
  lab('ROUNDRECT R1-4', 2, 40);
  for (let r = 1; r <= 4; r++) s.roundRect(4 + (r - 1) * 15, 48, 12, 10, r, A).roundRect(4 + (r - 1) * 15, 60, 12, 10, r, B, true);
  lab('OVAL 3-12 / CIRCLE', 70, 2);
  let ox = 70;
  for (let d = 3; d <= 12; d++) { s.oval(ox, 10, d, d, A).oval(ox, 24, d, d, B, true); ox += d + 2; }
  s.ellipse(86, 46, 12, 5, C).ellipse(86, 46, 9, 3, { erase: true }).circle(112, 46, 6, A).circle(112, 46, 3, C).ellipse(132, 46, 4, 7, B, true);
  lab('LINE THICK 1-5', 70, 58);
  for (let i = 0; i < 9; i++) s.line(72, 68, 72 + Math.round(22 * Math.cos(i * Math.PI / 16)), 68 + Math.round(22 * Math.sin(i * Math.PI / 16)), i & 1 ? A : B);
  for (let t = 1; t <= 5; t++) s.line(100 + t * 9, 68, 108 + t * 9, 88, C, t);
  lab('POLY TRI POLYLINE', 2, 76);
  s.poly([4, 96, 12, 84, 24, 86, 30, 98, 18, 104, 10, 102], A).poly([[36, 84], [50, 88], [46, 102], [34, 98]], B, true)
    .tri(54, 104, 62, 84, 68, 104, C).polyline([4, 110, 12, 106, 20, 112, 30, 106, 40, 112], B, 2);
  lab('BEZIER SAG ARC SPIRAL', 160, 2);
  s.bezier(162, 26, 180, 4, 198, 26, A).sag(162, 12, 200, 14, 10, B).sag(162, 13, 200, 15, 6, C, 2)
    .arc(216, 20, 9, 9, 180, 360, A, 2).arc(216, 22, 14, 6, 0, 180, B)
    .spiral(244, 18, 9, 1, 0, 720, PAL.steel[3]).spiral(268, 18, 8, 1.5, 180, -450, C, 2);
  lab('ART + MIRROR + TILE', 160, 34);
  const motif = new Surface(8, 8).art(0, 0, ['.ab.', 'abba', 'bbab', '.aba'], { a: A, b: PAL.tileBlue[2] }).mirrorX().mirrorY();
  s.blit(motif, 162, 42).tile(motif, 174, 42, 36, 12, { ox: 3 }).blit(motif, 214, 42, { flipX: true, sx: 0, sy: 0, sw: 5, sh: 8 });
  lab('BRICKS', 226, 34);
  s.rect(226, 42, 50, 16, PAL.brick[0]).bricks(226, 42, 50, 16, 9, 4, (cx, cy, cw, ch, c, r, rnd) => s.rect(cx, cy, cw - 1, ch - 1, PAL.brick[1 + Math.floor(rnd * 3)]));
  lab('FILL(FN) BLOTCH STAIN SPECKLE NOISE', 160, 60);
  s.fill(162, 68, 20, 14, (x, y) => ((x >> 2) + (y >> 2)) & 1 ? A : PAL.tileBlue[2]);
  s.rect(186, 68, 110, 30, PAL.whitewash[3])
    .blotch(200, 82, 10, 7, PAL.moss[2], { seed: 2 }).blotch(224, 82, 10, 8, { sh: -1.5 }, { seed: 5, dither: 0.7, rough: 0.7 })
    .stain(240, 68, 28, { width: 5, seed: 3 }).stain(248, 68, 18, { width: 3, seed: 9, mat: { c: PAL.rust[2], a: 0.5, atop: true } })
    .speckle(256, 70, 18, 12, PAL.whitewash[1], { density: 0.08, size: 3 }).speckle(256, 84, 18, 12, PAL.whitewash[1], { density: 0.08 })
    .noise(278, 68, 18, 30, [PAL.whitewash[1], PAL.whitewash[2], PAL.whitewash[3], PAL.whitewash[4]], { scale: 7, seed: 4 });
  lab('TEXT SHADOW OUTLINE VERTICAL', 160, 102);
  s.text('BAR LA GOTA', 162, 112, { font: FONT_BOLD, mat: NEON.magenta.body, shadow: PAL.neonMagenta[0] })
    .text('TAPAS', 262, 110, { font: FONT_BOLD, mat: PAL.tileYellow[3], outline: PAL.iron[0], align: 'center' })
    .text('Churros 24h', 162, 128, { mat: PAL.awningCream[3], shadow: PAL.iron[0] })
    .text('HOTEL', 292, 104, { font: FONT_TINY, mat: NEON.cyan.bright, vertical: true, spacing: 1 });
  lab('OUTLINE / HIGHLIGHTEDGES', 2, 118);
  const blob = () => new Surface(22, 18).blotch(10, 9, 7, 5, PAL.leaf[2], { seed: 6, rough: 0.6 });
  s.blit(blob(), 2, 126).blit(blob().outline(PAL.leaf[0]), 26, 126).blit(blob().outline(PAL.leaf[0], { sides: 'br' }), 50, 126)
    .blit(blob().outline(PAL.leaf[4], { where: 'inside', sides: 'tl' }), 74, 126).blit(blob().highlightEdges(), 98, 126)
    .blit(blob().highlightEdges().outline(PAL.leaf[0], { sides: 'br', diagonal: true }), 122, 126);
  return s;
}

function dither() {
  const s = new Surface(290, 122).clear(BG);
  const a = PAL.tileBlue[1];
  const b = PAL.tileYellow[3];
  Object.keys(PATTERNS).forEach((name, i) => {
    const y = 3 + i * 11;
    s.text(name.toUpperCase(), 2, y + 2, { font: FONT_TINY, mat: INK });
    s.dither(34, y, 96, 9, a, b, (x) => (x - 34 + 0.5) / 96, { pattern: name });
  });
  const R = PAL.whitewash;
  [0, 0.5, 1].forEach((d, i) => {
    s.text('GRADIENT D ' + d, 136, 5 + i * 14, { font: FONT_TINY, mat: INK });
    s.gradient(186, 3 + i * 14, 100, 11, R, { dir: 'right', dither: d });
  });
  s.text('DOWN B8', 136, 49, { font: FONT_TINY, mat: INK }).gradient(186, 45, 30, 30, PAL.skyNight, { dir: 'down', dither: 1, pattern: 'bayer8' });
  s.text('RADIAL', 222, 49, { font: FONT_TINY, mat: INK }).gradient(250, 45, 30, 30, PAL.neonAmber.slice().reverse(), { t: (x, y) => Math.hypot(x - 264.5, y - 59.5) / 20, dither: 0.8 });
  s.text('AO', 2, 84, { font: FONT_TINY, mat: INK }).rect(34, 82, 60, 16, PAL.whitewash[3]).ao(34, 82, 60, 8).ao(34, 82, 6, 16, { from: 'left', steps: 2 });
  s.text('NOISE', 100, 84, { font: FONT_TINY, mat: INK })
    .noise(124, 82, 50, 16, PAL.stone, { scale: 9, seed: 3 }).noise(178, 82, 50, 16, PAL.stone, { scale: 9, seed: 3, dither: 0.8 })
    .noise(232, 82, 54, 16, [PAL.wood[1], PAL.wood[2], PAL.wood[2], PAL.wood[3]], { sx: 20, sy: 2, seed: 5 });
  s.text('SHIFT', 2, 106, { font: FONT_TINY, mat: INK });
  ['#cbc6ba', '#a35040', '#e0a92c', '#2f8a5d', '#2a4eae', '#d8354f', '#989a9c'].forEach((c, j) => {
    for (let k = -3; k <= 3; k++) s.rect(34 + j * 36 + (k + 3) * 5, 102, 5, 16, shift(c, k));
  });
  return s;
}

function fonts() {
  const s = new Surface(430, 250).clear(BG);
  const caps = 'EL VELOZ MURCI\u00c9LAGO HIND\u00da COM\u00cdA FELIZ\nCARDILLO Y KIWI. \u00a1LA CIG\u00dcE\u00d1A, \u00bfQU\u00c9? 1.\u00ba 2.\u00aa\n0123456789 12,50\u20ac + \u00c1\u00c9\u00cd\u00d3\u00da\u00dc\u00d1 & (24H) "A-Z"';
  let y = 5;
  s.text(caps, 4, y, { font: FONT_TINY, mat: PAL.whitewash[4] });
  y += 26;
  s.text('El veloz murci\u00e9lago hind\u00fa com\u00eda feliz cardillo y kiwi. La cig\u00fce\u00f1a tocaba el saxof\u00f3n\ndetr\u00e1s del palenque de paja. \u00a1A\u00f1o 2049! \u00bfQu\u00e9 tal, Hispalis Alta? 1.\u00ba 2.\u00aa 12,50 \u20ac\nABCDEFGHIJKLMN\u00d1OPQRSTUVWXYZ \u00c1\u00c9\u00cd\u00d3\u00da\u00dc 0123456789 !"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~\nabcdefghijklmn\u00f1opqrstuvwxyz \u00e1\u00e9\u00ed\u00f3\u00fa\u00fc \u2190\u2191\u2192\u2193 \u00ab\u00bb \u2026 \u00b7 \u2022', 4, y, { mat: PAL.whitewash[4] });
  y += 48;
  s.text(caps, 4, y, { font: FONT_BOLD, mat: PAL.tileYellow[3] });
  y += 44;
  s.text(caps, 4, y, { font: FONT_TALL, mat: PAL.neonCyan[2] });
  y += 50;
  s.text('EL VELOZ MURCI\u00c9LAGO HIND\u00da COM\u00cdA\nFELIZ CARDILLO Y KIWI. \u00a1CIG\u00dcE\u00d1A!\n\u00bfQU\u00c9? 0123456789 1.\u00ba 2.\u00aa 5\u20ac & A/Z+,:\'-', 4, y + 2, { font: FONT_DISPLAY, mat: PAL.neonMagenta[2] });
  return s;
}

function normals() {
  const s = new Surface(204, 36).clear({ c: PAL.stone[3], g: 0.3 });
  const lab = (t, i) => s.text(t, 4 + i * 34, 3, { font: FONT_TINY, mat: PAL.stone[0] });
  lab('DOME', 0); s.dome(16, 22, 10, 10, { depth: 8 });
  lab('PIT', 1); s.dome(50, 22, 10, 10, { depth: -8 });
  lab('H PIPE', 2); s.bevel(70, 17, 30, 10, { axis: 'y', depth: 5 });
  lab('V PIPE', 3); s.bevel(114, 10, 10, 24, { axis: 'x', depth: 5 });
  lab('PLATE', 4); s.bevel(140, 11, 26, 20, { depth: 3, width: 4, profile: 'linear' });
  lab('PILLOW', 5);
  const blob = new Surface(30, 24).blotch(15, 12, 10, 7, PAL.leaf[3], { seed: 4, rough: 0.5 }).heightFromAlpha({ depth: 5, width: 5 });
  s.blit(blob, 172, 10);
  return s;
}

function sheetTest() {
  const frames = [];
  for (let i = 0; i < 4; i++) {
    const f = new Surface(16, 20);
    f.circle(8, 6 + i * 3, 5, PAL.orange[2]).circle(6, 4 + i * 3, 1, PAL.orange[4]).heightFromAlpha({ depth: 4, width: 5 });
    f.ellipse(8, 18, 6 - i, 1, PAL.asphalt[0]);
    frames.push(f);
  }
  return Surface.sheet(frames, { pad: 2 });
}

// ---------------------------------------------------------------------------------------------------------
// The study
// ---------------------------------------------------------------------------------------------------------

/** One 10 x 10 azulejo: a 9 x 9 eight-point star plus the joint on its right / bottom side. */
function azulejo(swap) {
  const W = PAL.tileWhite;
  const main = swap ? PAL.tileGreen : PAL.tileBlue;
  const alt = swap ? PAL.tileBlue : PAL.tileGreen;
  return new Surface(10, 10)
    .rect(0, 0, 10, 10, { c: W[1], h: 0.2, g: 0.5 })                     // the joint
    .rect(0, 0, 9, 9, { c: W[3], h: 0.8, g: GLOSS.tile })
    .art(0, 0, `
      y..bbb..y
      .bbbwbbb.
      .bwwwwwb.
      bbwyyywbb
      bwwygywwb
      bbwyyywbb
      .bwwwwwb.
      .bbbwbbb.
      y..bbb..y`, { b: main[2], w: W[4], y: PAL.tileYellow[2], g: alt[2] })
    .px(8, 8, PAL.tileYellow[1]).hline(4, 8, 2, main[1]).vline(8, 4, 2, main[1])  // a hint of the glaze pooling
    .bevel(0, 0, 9, 9, { depth: 0.5, width: 1.5 });
}

/** The wall lantern as a separate prop: painted on a transparent surface, then blitted proud of the wall. */
function lantern() {
  const I = PAL.iron;
  const iron = { c: I[1], g: GLOSS.iron };
  const s = new Surface(24, 36);
  s.rect(0, 6, 3, 15, iron).px(1, 8, I[3]).px(1, 18, I[3])                    // wall plate with two rivets
    .rect(2, 10, 16, 2, iron)                                                // arm
    .spiral(9, 17, 5, 1, -90, 400, iron)                                     // volute under the arm
    .spiral(18, 8, 2, 1, 90, -200, iron)                                     // curl at the tip
    .vline(16, 12, 2, iron);                                                 // hook
  s.art(11, 14, `
    ....###....
    ...#####...
    ..#######..
    .#########.
    .#aaa#aaa#.
    .#aba#aba#.
    .#bcb#bcb#.
    .#bcb#bcb#.
    .#bcb#bcb#.
    .#bcb#bcb#.
    .#aba#aba#.
    .#aaa#aaa#.
    .#########.
    ..#######..
    ....###....
    .....#.....`, {
    '#': iron,
    a: { c: PAL.paper[2], e: PAL.winWarm[1], g: GLOSS.glass },
    b: { c: PAL.paper[3], e: PAL.winWarm[2], g: GLOSS.glass },
    c: { c: PAL.paper[4], e: PAL.winWarm[3], g: GLOSS.glass },
  });
  s.highlightEdges({ top: 2, left: 1, bottom: -1, right: -1 });
  s.heightFromAlpha({ depth: 2, width: 2 });
  return s;
}

function study() {
  const W = 150;
  const H = 128;
  const WW = PAL.whitewash;
  const ST = PAL.stone;
  const AL = PAL.albero;
  const WO = PAL.wood;
  const WD = PAL.woodDark;
  const BR = PAL.brass;
  const IR = PAL.iron;
  const CU = PAL.copper;
  const s = new Surface(W, H);

  // 1. WHITEWASH: one calm colour, a few big soft patches, a little grit; rough relief.
  s.rect(0, 0, W, H, { c: WW[3], h: 0, g: GLOSS.plaster });
  s.blotch(46, 60, 40, 14, WW[4], { seed: 3, rough: 0.8, dither: 0.2 })          // a newer coat of lime
    .blotch(112, 30, 30, 22, WW[4], { seed: 11, rough: 0.8, dither: 0.2 });
  s.noise(0, 0, W, 80, [null, null, null, null, WW[2]], { scale: 30, seed: 5, dither: 0.2 });       // big grey clouds of dirt
  s.speckle(0, 0, W, 80, WW[2], { density: 0.003, size: 3, seed: 2 });
  s.heightNoise(0, 0, W, 80, { amp: 0.3, scale: 7, seed: 4, grain: 0.06 });

  // 2. A patch of fallen render showing the brick underneath (painted on its own surface with `atop`).
  const patch = new Surface(34, 22).blotch(17, 11, 12, 6, PAL.brick[0], { seed: 8, rough: 0.9 });
  patch.bricks(0, 0, 34, 22, 9, 4, (cx, cy, cw, ch, col, row, rnd) => {
    patch.rect(cx, cy, cw - 1, ch - 1, { c: PAL.brick[1 + Math.floor(rnd * 2.6)], atop: true, dh: 0.5 });
  }, { seed: 3 });
  patch.outline(WW[1], { where: 'inside', sides: 'tl' }).outline(WW[4], { where: 'inside', sides: 'b' });
  s.blit(patch, 20, 12, { dh: -1.4 });
  s.polyline([49, 28, 53, 33, 52, 38, 56, 43, 55, 48], { c: WW[1], dh: -0.8 })     // crack running down to the lintel
    .polyline([50, 28, 54, 33, 53, 38], WW[4]);

  // 3. DAMP: rising damp over the tiles, drips, salt bloom, moss.
  s.blotch(98, 77, 30, 9, { sh: -1, atop: true }, { seed: 6, rough: 0.9, dither: 0.3 })
    .blotch(100, 79, 17, 5, { sh: -1, atop: true }, { seed: 7, rough: 0.8, dither: 0.3 })
    .blotch(6, 76, 10, 6, { sh: -1, atop: true }, { seed: 12, rough: 0.9, dither: 0.3 });
  s.speckle(72, 66, 54, 5, WW[4], { density: 0.02, size: 2, seed: 9 })            // salt crystals above the tide line
    .speckle(92, 76, 30, 4, PAL.moss[1], { density: 0.06, size: 2, seed: 4 });

  // 4. AZULEJO DADO: rope border (cenefa) over two rows of star tiles.
  s.rect(0, 79, W, 5, { c: PAL.tileBlue[1], h: 1.2, g: GLOSS.tile });
  const ropeMats = [PAL.tileYellow[2], PAL.tileYellow[3], PAL.tileWhite[3], PAL.tileBlue[2], PAL.tileBlue[2], PAL.tileWhite[4]];
  s.fill(0, 80, W, 3, (x, y) => ropeMats[(((x - y * 2) % 6) + 6) % 6]);
  s.bevel(0, 79, W, 5, { axis: 'y', depth: 0.6, width: 2 });
  const tiles = [azulejo(false), azulejo(true)];
  for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 15; tx++) s.blit(tiles[(tx + ty) & 1], tx * 10, 84 + ty * 10);
  const chipped = new Surface(10, 10).rect(0, 0, 10, 10, { c: PAL.terracotta[1], h: 0.1, g: 0.1 }).noise(0, 0, 10, 10, [PAL.terracotta[0], PAL.terracotta[1], PAL.terracotta[2]], { scale: 3, seed: 2 });
  s.clipped(110, 94, 9, 9, () => s.blit(chipped, 110, 94).blit(tiles[1], 110, 94, { sx: 0, sy: 0, sw: 6, sh: 4 }).line(110, 98, 116, 93, PAL.tileWhite[4]));

  // 5. STONE PLINTH: cap moulding + two courses of blocks.
  s.rect(0, 104, W, 24, { c: ST[1], h: 1.6, g: GLOSS.stone });
  s.rect(0, 104, W, 3, { c: ST[3], h: 2.2 }).hline(0, 104, W, ST[4]).hline(0, 106, W, ST[2]).bevel(0, 104, W, 3, { axis: 'y', depth: 1.4 });
  s.bricks(0, 107, W, 21, 34, 11, (cx, cy, cw, ch, col, row, rnd) => {
    s.rect(cx, cy, cw - 1, ch - 1, { c: rnd < 0.3 ? ST[2] : ST[3], h: 2 }).bevel(cx, cy, cw - 1, ch - 1, { depth: 1.2, width: 2 })
      .hline(cx, cy, cw - 1, ST[4]);                                                               // light upper arris
  }, { seed: 5, offset: 0.4 });
  s.noise(0, 107, W, 21, [null, null, null, { sh: -0.6, atop: true }], { scale: 11, seed: 14 })
    .speckle(0, 108, W, 19, ST[1], { density: 0.008, size: 2, seed: 6 }).heightNoise(0, 107, W, 21, { amp: 0.4, scale: 3, grain: 0.12, seed: 2 })
    .ao(0, 122, W, 6, { from: 'bottom', steps: 1 }).speckle(0, 124, W, 4, PAL.moss[1], { density: 0.05, size: 2, seed: 8 });

  // 6. DOOR SURROUND: albero-painted moulding with a cornice, on stone feet.
  const paint = { c: AL[3], h: 2.4, g: GLOSS.paint };
  s.rect(14, 54, 5, 50, paint).rect(59, 54, 5, 50, paint).rect(12, 50, 54, 6, paint)
    .rect(11, 48, 56, 2, { c: AL[4], h: 3.4, g: GLOSS.paint })
    .vline(16, 56, 48, { c: AL[2], dh: -0.9 }).vline(61, 56, 48, { c: AL[2], dh: -0.9 }).hline(14, 53, 50, { c: AL[2], dh: -0.9 });
  s.art(13, 50, ['.#.', '#o#', '.#.'], { '#': AL[4], o: AL[1] }).art(62, 50, ['.#.', '#o#', '.#.'], { '#': AL[4], o: AL[1] });
  s.noise(12, 84, 54, 20, [null, null, null, { sh: -1, atop: true }], { scale: 6, seed: 3, dither: 0.8 });            // splash dirt low down
  s.px(14, 71, WW[3]).px(14, 72, WW[3]).px(15, 72, WW[2]).px(63, 88, WW[3]).px(63, 89, WW[2]);                       // chipped paint
  s.rect(13, 104, 7, 24, { c: ST[3], h: 3.4, g: GLOSS.stone }).rect(58, 104, 7, 24, { c: ST[3], h: 3.4, g: GLOSS.stone })
    .hline(13, 104, 7, ST[4]).hline(58, 104, 7, ST[4]).hline(13, 110, 7, ST[2]).hline(58, 110, 7, ST[2]);

  // 7. DOOR: recessed leaf with six sunk panels, studs, knocker, lock plate.
  s.rect(19, 56, 40, 72, { c: WD[0], h: -3.6, g: 0.1 });                                           // shadow gap
  s.rect(20, 57, 38, 68, { c: WO[2], h: -2.5, g: GLOSS.wood });
  s.noise(20, 57, 38, 68, [WO[1], WO[2], WO[2], WO[2], WO[3]], { sx: 2.2, sy: 26, seed: 8 });        // vertical grain
  const rails = [57, 76, 102, 121];
  for (const ry of rails) s.noise(20, ry, 38, 4, [WO[1], WO[2], WO[2], WO[3]], { sx: 24, sy: 1.6, seed: ry });
  const panel = (px, py, pw, ph, carved) => {
    s.rect(px, py, pw, ph, { c: WO[1], dh: -1.2 })
      .hline(px, py, pw, WD[1]).vline(px, py, ph, WD[1]).hline(px + 1, py + ph - 1, pw - 1, WO[3]).vline(px + pw - 1, py + 1, ph - 1, WO[3]);
    s.rect(px + 2, py + 2, pw - 4, ph - 4, { c: WO[2], dh: 0.9 })
      .noise(px + 2, py + 2, pw - 4, ph - 4, [WO[1], WO[2], WO[2], WO[3]], { sx: 2, sy: 18, seed: px + py })
      .hline(px + 2, py + 2, pw - 4, WO[4]).vline(px + 2, py + 3, ph - 5, WO[3])
      .hline(px + 3, py + ph - 3, pw - 5, WD[2]).vline(px + pw - 3, py + 3, ph - 5, WD[2]);
    if (carved) {
      const cx = px + (pw >> 1);
      const cy = py + (ph >> 1);
      s.poly([cx, cy - 6, cx + 3, cy, cx, cy + 6, cx - 3, cy], { c: WO[3], dh: 0.8 })
        .line(cx, cy + 6, cx + 3, cy, WD[2]).line(cx - 3, cy, cx, cy - 6, WO[4]).px(cx, cy, WD[2]);
    }
  };
  for (const px of [24, 41]) { panel(px, 61, 13, 15, false); panel(px, 80, 13, 22, true); panel(px, 106, 13, 15, false); }
  const stud = (x, y) => s.px(x, y, { c: BR[4], g: GLOSS.metal }).px(x + 1, y, { c: BR[2], g: GLOSS.metal }).px(x, y + 1, { c: BR[2], g: GLOSS.metal }).px(x + 1, y + 1, { c: BR[0], g: GLOSS.metal }).dome(x, y, 1, 1, { depth: 1 });
  for (const ry of rails) for (const sx of [21, 30, 38, 46, 55]) stud(sx, ry + 1);
  s.oval(36, 85, 6, 7, { c: BR[2], dh: 1.6, g: GLOSS.metal }, true).hline(37, 91, 4, BR[3]).px(36, 88, BR[3]).rect(38, 84, 2, 2, { c: BR[4], dh: 2, g: GLOSS.metal }).px(39, 85, BR[1]);  // knocker
  s.rect(54, 90, 3, 8, { c: IR[2], dh: 0.8, g: GLOSS.iron }).px(55, 92, IR[4]).vline(55, 94, 2, IR[0]).px(54, 90, IR[4]);                                                                // lock plate
  s.ao(20, 57, 38, 4, { steps: 1.6 }).ao(20, 116, 38, 9, { from: 'bottom', steps: 1.6 });
  s.rect(19, 125, 40, 3, { c: ST[2], h: 1.2, g: GLOSS.stone }).hline(19, 125, 40, ST[4]);          // threshold

  // 8. HOUSE NUMBER: a little azulejo plaque.
  s.rect(69, 58, 15, 12, { c: PAL.tileWhite[3], h: 1, g: GLOSS.tile }).frame(69, 58, 15, 12, PAL.tileBlue[2])
    .text('14', 77, 62, { font: FONT_TINY, mat: PAL.tileBlue[1], align: 'center' })
    .px(69, 58, PAL.tileYellow[2]).px(83, 58, PAL.tileYellow[2]).px(69, 69, PAL.tileYellow[2]).px(83, 69, PAL.tileYellow[2])
    .bevel(69, 58, 15, 12, { depth: 0.5, width: 1.5 });

  // 9. COPPER DOWNPIPE with iron brackets, a collar and verdigris.
  const pipeCols = [CU[0], CU[1], CU[2], CU[3], CU[2], CU[1], CU[0]];
  s.fill(127, 0, 7, H, (x) => pipeCols[x - 127]).rect(127, 0, 7, H, { g: GLOSS.metal })
    .bevel(127, 0, 7, H, { axis: 'x', depth: 3.5, mode: 'set', base: 1 });
  s.clipped(127, 0, 7, H, () => {
    s.blotch(130, 47, 4, 9, PAL.verdigris[2], { seed: 3, rough: 1, dither: 0.8 }).blotch(131, 78, 3, 14, PAL.verdigris[1], { seed: 5, rough: 1, dither: 0.7 })
      .stain(129, 44, 30, { width: 2, seed: 2, mat: PAL.verdigris[3] }).stain(132, 0, 26, { width: 2, seed: 7 });
  });
  s.rect(126, 42, 9, 3, { c: CU[1], hmax: 5.2, g: GLOSS.metal }).hline(126, 42, 9, CU[3]).hline(126, 44, 9, CU[0]);     // collar
  for (const by of [20, 70]) {
    s.rect(124, by, 13, 3, { c: IR[1], hmax: 5, g: GLOSS.iron }).hline(124, by, 13, IR[3]).px(125, by + 1, IR[4]).px(135, by + 1, IR[4]);
    s.stain(125, by + 3, 16, { width: 2, seed: by, mat: { c: PAL.rust[1], a: 0.45, atop: true } });
  }
  s.stain(135, 45, 30, { width: 3, seed: 21 });                                                   // water run beside the pipe

  // 10. CABLE with clips, then the LANTERN prop.
  s.sag(0, 5, 88, 19, 6, { c: PAL.rubber[0], hmax: 1.5, g: 0.3 });
  const cableY = (x) => Math.round(5 + 14 * (x / 88) + 24 * (x / 88) * (1 - x / 88));
  for (const cx of [14, 44, 72]) s.rect(cx, cableY(cx) - 1, 2, 3, { c: PAL.steel[2], hmax: 2, g: GLOSS.metal }).px(cx, cableY(cx) - 1, PAL.steel[4]);
  s.stain(89, 36, 26, { width: 3, seed: 4, mat: { c: PAL.rust[2], a: 0.4, atop: true } }).stain(89, 36, 14, { width: 2, seed: 5 });
  s.blit(lantern(), 88, 14, { dh: 3 });

  // 11. EDGES from the relief: light top / left, dark bottom / right, plus contact occlusion.
  s.highlightEdges({ by: 'height', x: 0, y: 48, w: 68, h: 80, top: 1, left: 1, bottom: -1.5, right: -1 });
  s.highlightEdges({ by: 'height', x: 0, y: 104, w: W, h: 24, top: 0, left: 0, bottom: -1, right: -1 });
  s.occlude({ steps: 1.2, min: 1.5 });
  return s;
}

/** @returns {Object<string, import('../art/pix.js').Surface|import('../art/spritedata.js').SpriteData>} */
export function previewSprites() {
  return {
    pal_material: swatches(PAL_FAMILIES.material, 3, false),
    pal_light: swatches([...PAL_FAMILIES.night, ...PAL_FAMILIES.window, ...PAL_FAMILIES.neon.flatMap((n) => [n, n + 'Off'])], 2, true),
    primitives: primitives(),
    dither: dither(),
    fonts: fonts(),
    normals: normals(),
    sheet: sheetTest(),
    study: study(),
  };
}
