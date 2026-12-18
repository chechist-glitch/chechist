// AZAHAR - city kit, TOWERS: the high-rise shafts of the cyberpunk canyon. A street building of the kit
// (makeBuilding: ground floor with shops and a few storeys) is the plinth; makeShaft() is what stands on it -
// 12 to 40 more storeys in two or three stepped segments, each with its own material, window bands, services,
// signs and screens. Also here: the vertical neon / LED / lightbox signs of the towers, ad screens, holographic
// panels and the enclosed skybridges that join towers across the gaps.
//
// FLAT LAYERS, as everywhere in the kit (see core.js). One shaft segment is only a handful of slabs:
//   - the WALL slab: wall face LV.wall, frames / floor bands / pilasters up to LV.cornice; unlit windows are
//     painted in it on LV.glass; LIT windows are HOLES with their sashes and curtains on levels 1..2
//   - the ROOMS card (+dz, behind the wall): every lit interior of the segment on one card, painted with its side
//     walls on the margins, so every lit window slides against its frame like a real room
//   - the SERVICES slab (-dz, in front): AC boxes, pipes, cable bundles, junction boxes, small backlit signs
//   - child slabs further out: vertical signs on brackets, ad screens, a fire escape
// Upper segments are children of the one below with a positive dz (set back) and a narrower footprint.
// The exploded drawing (piece.gap) follows the buildings of the kit (BUILDING_GAP), so a tower stands next to
// its plinth with the same paper-layer depth.
//
// All text is invented, in Japanese or in the invented glyphs of font.js. No real brands.

import { valueNoise2, hash2, mix } from '../pix.js';
import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, FONT_SMALL, FONT_BOLD, FONT_TALL, FONT_DISPLAY } from '../font.js';
import { M, LV, LIGHT, GLOWS, Rng, Slab, edges, glow, dim, led, neonText, spill, textSize, neonRamp } from './core.js';
import { createSpriteData } from '../spritedata.js';
import { recordBond } from './bond.js';
import { BUILDING_GAP, FLOOR_H } from './buildings.js';
import { makeBladeSign, makeAdPanel, AD_BRANDS, SIGN_TEXTS } from './signs.js';
import { makeFireEscape, makeBalcony, makeACUnit } from './attachments.js';
import { drainpipe, conduit, cable, junctionBox, vent, grime, streaks, windowSpill as spillOn, washGlow, poolGlow } from './fixtures.js';

const IR = PAL.iron;
const GL = PAL.glass;

/** Segment styles of a shaft. */
export const SHAFT_STYLES = ['panel', 'ribbon', 'loggia', 'curtain', 'tile'];

/** Words for the vertical tower signs (invented businesses, Japanese). */
export const TOWER_WORDS = ['マンション', 'ホテル月', 'カラオケ屋', 'クリニック', '医院', 'カプセル宿', 'ジュク', '電子部品', 'タトゥー',
  'ネットカフェ', 'ビリヤード場', '電気', 'トケイ', 'メガネ', 'ホケン', 'ローン', 'ジム', 'スロット', '湯', '中華',
  '食堂', 'ベンゴシ', 'タロット', 'ビンゴ', '宿', 'リョウガエ', 'スマホ', 'ヘアサロン', 'サウナ', 'クリーニング', 'インプラント',
  'オフィス', 'テナント', 'カジノ', 'マージャン', 'クツ', '工場', 'ハーブ', 'ゴガク', 'ニュース', 'ザッカ', '金', 'ケバブ',
  '茶', 'ビール', 'テーラー', 'レコード', 'マンガ', 'ゲーム', 'ホイク', 'カギ', '焼鳥', '肉', '夜市', '映画', '竜', '花',
  '満室', '24時間', '本日休業'];
const KIT_WORDS = new Set(Object.values(SIGN_TEXTS).flat());
const SMALL_WORDS = ['クリニック', 'タロット', 'デンタル', 'ホケン', 'ジュク', 'マッサージ', 'ベンゴシ', 'オフィス', '7F', 'テナント',
  'ローン', 'ネイル', 'エイゴ', 'ホンヤク', 'ゴールド', 'コピー', 'インプラント', 'カウンセラー', 'メガネ', 'ジムショ'];

// lit-room colours (GLOWS keys) and how often they come up: warm homes most, then neon tints
const ROOM_COLS = ['warm', 'warm', 'warm', 'warm', 'amber', 'amber', 'amber', 'cool', 'cool', 'fluor', 'tv', 'tv', 'magenta', 'cyan'];
const OFFICE_COLS = ['white', 'cool', 'cool', 'fluor', 'white', 'cool', 'cyan'];
// the street's neon on the towers keeps to its three colours
const WASH_COLS = ['cyan', 'magenta', 'amber', 'cyan', 'magenta'];
const SIGN_COLS = ['magenta', 'cyan', 'amber', 'red', 'green', 'violet', 'white', 'blue'];
// short neons hung inside a window (a clinic, a bar, a fortune teller on the seventh floor)
const SMALL_NEON = ['バー', '占', '薬', '酒', '宿', '湯', 'ネイル', 'ゴールド', '24', 'OPEN', '麻雀', '茶', '鍵', '金'];

const MATS = {
  panel: () => [M.conc, M.concWarm, M.concDark, M.plasterBlue, M.plasterRose, M.plasterOchre, M.plasterGreen],
  ribbon: () => [M.metal, M.tileBlack, M.paintTeal, M.tileOx, M.paintBlue, M.metalPale],
  loggia: () => [M.conc, M.concDark, M.plasterGreen, M.concWarm, M.plaster],
  curtain: () => [M.frame, M.metal, M.paintBlack, M.tileBlack],
  tile: () => [M.tileTeal, M.tileBlue, M.tileCream, M.tileMustard, M.tileOx],
};

// rooms card: margins (px) around an opening that show the room's side walls, ceiling and floor
const CM = { x: 6, t: 2, b: 4 };
const CARD_DZ = 8;       // world px behind the wall slab
const SERV_DZ = -6;      // services slab in front of the wall face
// what stands proud of a segment's wall, each its own slab at its own depth (world px in front of the wall face):
// the grid of fins and ledges, the cornice, the drainpipe, AC units on brackets, a protruding module, balconies
const VOL_DZ = { pipe: -5, fins: -8, ac: -14, cornice: -13, module: -20, balcony: -28 };
const volCache = new Map();
const volPiece = (key, make) => { if (!volCache.has(key)) volCache.set(key, make()); return volCache.get(key); };

/**
 * The volume of a segment (see VOL_DZ): fins between the bays and ledges at every floor (one slab), the cornice of
 * its top, a drainpipe off the wall, a module that stands out over one column of bays (its windows sunk behind
 * it: the wall's own windows show through, with the module's reveals), balconies on another column, AC units on
 * brackets under some windows. Everything goes on b as parts.
 */
function volumeDress(ctx, bays, b, H, r, grip) {
  const { w, FH, style, R, floors, top } = ctx;
  const rowOf = (f) => top + (floors - f) * FH;                 // bottom row of floor f (0 = lowest)
  bays = bays.filter((q) => Number.isFinite(q.cx) && Number.isFinite(q.w));
  const cols = [...new Set(bays.map((q) => q.cx))].sort((a, c) => a - c);
  const wallM = (h) => ({ c: R[2], h, g: style === 'tile' ? GLOSS.tile : GLOSS.concrete });
  // fins and ledges
  const xs = cols.length >= 2 ? cols.slice(1).map((c, k) => Math.round((cols[k] + c) / 2) - 1) : [];
  if (style === 'curtain' || style === 'ribbon' || xs.length < 1) for (let x = 24 + r.int(0, 8); x < w - 10; x += 32) xs.push(x);
  const g = new Slab('torre-reticula', w, H);
  for (const x of [1, ...xs, w - 4]) g.s.rect(x, top, 3, H - top, { c: R[3], h: 2, g: GLOSS.concrete }).vline(x, top, H - top, { c: R[4], h: 2 }).vline(x + 2, top, H - top, { c: R[1], h: 2 });
  for (let f = 0; f < floors; f++) { const y = rowOf(f) - 5; g.s.rect(0, y, w, 3, { c: R[3], h: 2, g: GLOSS.concrete }).hline(0, y, w, { c: R[4], h: 2 }).hline(0, y + 2, w, { c: R[1], h: 2 }); }
  edges(g.s);
  b.attach(g.done(), 0, H, VOL_DZ.fins);
  // the cornice of the top of the segment, wider than the wall
  const cn = new Slab('torre-cornisa', w + 8, 7);
  cn.s.rect(0, 0, w + 8, 7, { c: R[3], h: 4, g: GLOSS.concrete }).hline(0, 0, w + 8, R[4]).hline(0, 6, w + 8, R[0]);
  edges(cn.s);
  b.attach(cn.done(), -4, top + 3, VOL_DZ.cornice);
  // a drainpipe standing off the wall
  const px = r.chance(0.5) ? r.int(4, 12) : w - r.int(8, 14);
  const dp = new Slab('torre-bajante', 5, H - top);
  dp.s.rect(1, 0, 3, H - top, { c: M.metal[2], h: 7, g: GLOSS.metal }).vline(1, 0, H - top, { c: M.metal[3], h: 7 });
  for (let y = 10; y < H - top; y += 37) dp.s.rect(0, y, 5, 2, { c: M.metal[1], h: 8, g: GLOSS.metal });
  b.attach(dp.done(), px, H, VOL_DZ.pipe);
  grip.climb.push({ kind: 'pipe', x0: px, x1: px + 5, top, bottom: H, dz: VOL_DZ.pipe });
  if (cols.length < 2 || floors < 3) return;
  const ww = bays[0].w, hh = bays[0].h, step = cols.length > 1 ? cols[1] - cols[0] : ww + 14;
  // a module standing out over one column of bays, for a run of floors
  const used = new Set();
  if (style !== 'curtain' && style !== 'ribbon' && cols.length >= 3 && r.chance(0.75)) {
    const ci = r.int(1, cols.length - 2), cx = cols[ci];
    used.add(ci);
    const f0 = r.int(0, Math.max(0, floors - 5)), f1 = Math.min(floors - 1, f0 + r.int(4, 12));
    const mw = Math.min(step + 6, w - 8), mx = Math.round(cx - mw / 2), yTop = rowOf(f1) - FH, mh = rowOf(f0) - yTop;
    const m = new Slab('torre-modulo', mw, mh);
    m.s.rect(0, 0, mw, mh, wallM(4));
    wallTex(m.s, mw, mh, style, R, r.fork('mtex'));
    for (const q of bays) if (q.cx === cx && q.f >= f0 && q.f <= f1) {
      const x = q.x - mx, y = q.y - yTop;
      m.s.frame(x - 2, y - 2, q.w + 4, q.h + 4, { c: R[3], h: LV.frame, g: GLOSS.concrete }, 2).rect(x - 3, y + q.h + 1, q.w + 6, 3, { c: R[4], h: LV.sill, g: GLOSS.concrete });
      m.s.rect(x, y, q.w, q.h, { erase: true });
    }
    m.s.rect(0, 0, mw, 3, { c: R[3], h: 7, g: GLOSS.concrete }).rect(0, mh - 3, mw, 3, { c: R[1], h: 7, g: GLOSS.concrete });
    edges(m.s);
    b.attach(m.done(), mx, rowOf(f0), VOL_DZ.module);
  }
  // balconies on another column, every other floor of a run
  if (style !== 'curtain' && r.chance(0.7)) {
    const free = cols.map((c, k) => k).filter((k) => !used.has(k));
    const ci = r.pick(free), cx = cols[ci];
    used.add(ci);
    const bw = Math.max(36, Math.min(64, step - 4)), seed = (ctx.seed % 7) + 1;
    const bal = volPiece('balcon:' + bw + ':' + seed, () => makeBalcony(900 + seed, { w: bw, clutter: 0.6 }));
    const f0 = r.int(0, Math.max(0, floors - 6));
    for (let f = f0; f < floors; f += r.pick([1, 2, 2])) if (r.chance(0.8)) {
      b.attach(bal, Math.round(cx - bw / 2), rowOf(f) - 4, VOL_DZ.balcony);
      grip.platforms.push({ kind: 'balcon', x0: Math.round(cx - bw / 2), x1: Math.round(cx + bw / 2), row: rowOf(f) - 4, dz: VOL_DZ.balcony });
    }
  }
  // AC units on brackets under some windows
  const ac = volPiece('ac:' + (ctx.seed % 3), () => makeACUnit(700 + (ctx.seed % 3), { size: 'small' }));
  for (const q of bays) if (!used.has(cols.indexOf(q.cx)) && r.chance(0.12)) b.attach(ac, q.cx + r.int(-4, 4), q.y + q.h + 12, VOL_DZ.ac);
}

/** The exploded drawing of the kit's buildings, for a shaft segment and its parts. */
function explode(root, k = 1) {
  const G = BUILDING_GAP;
  root.gap = G.facade * k;
  root.gapAnchor = LV.wall;
  root.gapAir = G.air * k;
  root.gapBack = G.back;
  const walk = (p) => {
    for (const c of p.parts || []) {
      if (c.piece.gap === undefined && !c.piece.isSegment) { c.piece.gap = G.part * k; c.piece.gapAir = G.air * k * 0.6; }
      if (!c.piece.isSegment) walk(c.piece);
    }
  };
  walk(root);
}

// ---------------------------------------------------------------------------------------------------------
// Painters: rooms, glass, small services
// ---------------------------------------------------------------------------------------------------------

/** While a segment paints: the surface of its DEEP rooms card (the back walls of the rooms, ROOM_BACK_DZ behind the
 *  near card with the furniture and the people), so that every lit window shows a room in two layers. */
let ROOM_BACK = null;
const ROOM_BACK_DZ = 12;

/** A lit interior on the rooms card around the opening x, y, w, h (card coordinates = wall coordinates): the back
 *  wall, side walls, ceiling and floor on the deep card (ROOM_BACK, when a segment is painting), the things on s. */
function roomArt(s, x, y, w, h, gname, rnd, o = {}) {
  const G = GLOWS[gname] || GLOWS.warm;
  const k = o.k === undefined ? 0.55 : o.k;
  const bg = ROOM_BACK || s, m = ROOM_BACK ? 4 : 0;
  const X = x - CM.x - m, Y = y - CM.t - m, Wd = w + 2 * CM.x + 2 * m, Hd = h + CM.t + CM.b + 2 * m;
  bg.rect(X, Y, Wd, Hd, glow(mix(G[1], PAL.coat[1], 0.32), k * 0.6, 0));
  // side walls on the margins (darker), ceiling band, floor
  bg.rect(X, Y, CM.x + m - 1, Hd, glow(G[0], k * 1.2, 0)).rect(X + Wd - CM.x - m + 1, Y, CM.x + m - 1, Hd, glow(G[0], k * 1.2, 0));
  bg.rect(X, Y, Wd, CM.t + m + 2, glow(G[2], k * 0.9, 0));
  const fy = y + h - Math.max(3, Math.round(h * 0.16));
  bg.rect(X, fy, Wd, Y + Hd - fy, glow(G[0], k * 1.05, 0));
  if (ROOM_BACK && w > 10 && rnd.chance(0.5)) bg.rect(x + rnd.int(1, Math.max(1, w - 9)), y + 3, 7, 5, glow(rnd.pick([G[2], G[0], PAL.paper[2]]), k * 1.1, 0));   // a picture
  const dark = { c: PAL.coat[0], e: dim(G[0], 0.22), g: 0.1 };
  // the room's light is not even: a pool of light from its lamp (or the ceiling), sometimes a second, cooler one
  poolGlow(bg, x + rnd.int(2, Math.max(2, w - 2)), Y + 4, Wd * 0.55, Hd * 0.85, G[2], 0.46);
  if (rnd.chance(0.4)) poolGlow(bg, rnd.chance(0.5) ? X + 3 : X + Wd - 3, fy - 4, Wd * 0.3, Hd * 0.45, rnd.pick([GLOWS.tv[2], PAL.winCool[1], PAL.winAmber[1]]), 0.26);
  // two things in it, not one
  const items = o.kind ? [o.kind] : [rnd.pick(['lamp', 'shelf', 'person', 'tv', 'plant', 'bed', 'person', 'lamp'])];
  if (!o.kind && rnd.chance(0.6)) items.push(rnd.pick(['shelf', 'plant', 'bed', 'tv', 'person']));
  for (const q of items) {
  if (q === 'lamp' || q === 'person') {
    const lx = x + rnd.int(3, Math.max(3, w - 5));
    s.vline(lx, Y, rnd.int(3, 6), { c: IR[1], e: 0 });
    s.rect(lx - 1, Y + 5, 3, 2, { c: G[3], e: G[3] });
    s.rect(lx - 3, Y + 7, 7, 3, glow(G[2], k * 1.15, 0));
  }
  if (q === 'person' && w >= 12) {
    const px = x + rnd.int(4, Math.max(4, w - 6));
    const top = fy - Math.min(h - 4, rnd.int(18, 24));
    s.rect(px - 1, top, 4, 4, dark).rect(px - 3, top + 4, 8, fy - top - 4, dark);
  } else if (q === 'shelf') {
    for (let yy = y + 4; yy < fy - 3; yy += 6) {
      s.hline(X + 2, yy, Math.min(Wd - 4, rnd.int(10, 22)), { c: IR[1], e: dim(G[0], 0.3) });
      for (let xx = X + 3; xx < X + Math.min(Wd - 4, 20); xx += rnd.int(2, 4)) s.vline(xx, yy - 2, 2, { c: PAL.coat[1], e: dim(G[rnd.int(0, 2)], 0.6) });
    }
  } else if (q === 'tv') {
    const tw = Math.min(w - 4, 14);
    const tx = x + rnd.int(1, Math.max(1, w - tw - 1));
    const C = GLOWS.tv;
    s.rect(tx, fy - 13, tw, 9, { c: C[1], e: C[3] }).rect(tx + 1, fy - 12, tw - 2, 3, { c: C[2], e: dim(C[3], 0.8) });
    s.rect(tx + 2, fy - 4, tw - 4, 2, dark);
  } else if (q === 'plant') {
    const px = x + rnd.int(2, Math.max(2, w - 8));
    s.rect(px + 1, fy - 5, 5, 5, { c: M.terracotta[1], e: dim(G[0], 0.25) });
    for (let i = 0; i < 9; i++) s.px(px + rnd.int(0, 6), fy - 6 - rnd.int(0, 8), { c: PAL.leaf[1], e: dim(G[0], 0.3) });
  } else if (q === 'bed') {
    s.rect(X + 2, fy - 6, Math.min(Wd - 4, 26), 6, { c: M.canvasCream[1], e: dim(G[1], 0.45) });
  }
  }
}

/** Office floor behind curtain-wall glass: ceiling light strips, desks, monitors. */
function officeArt(s, x, y, w, h, gname, rnd) {
  const G = GLOWS[gname] || GLOWS.white;
  const X = x - CM.x, Y = y - CM.t, Wd = w + 2 * CM.x, Hd = h + CM.t + CM.b;
  s.rect(X, Y, Wd, Hd, glow(G[0], 0.6, 0));
  for (let yy = Y + 1; yy < Y + 6; yy += 3) for (let xx = X + 3; xx < X + Wd - 6; xx += 14) s.hline(xx, yy, 8, { c: G[3], e: dim(G[3], 0.9) });
  s.rect(X, Y + 7, Wd, Hd - 7, glow(G[1], 0.45, 0));
  const fy = y + h - 4;
  for (let xx = X + 2; xx < X + Wd - 8; xx += rnd.int(10, 16)) {
    s.rect(xx, fy - 7, 9, 2, { c: PAL.coat[0], e: dim(G[0], 0.25) });
    if (rnd.chance(0.7)) s.rect(xx + 2, fy - 12, 4, 4, { c: GLOWS.tv[1], e: GLOWS.tv[rnd.int(1, 3)] });
    if (rnd.chance(0.3)) s.rect(xx + 6, fy - 15, 3, 8, { c: PAL.coat[0], e: dim(G[0], 0.2) });
  }
}

/** The light of a lit window on the wall round it: a halo round the frame and the light falling under the sill,
 *  emission on the wall's own texels (dithered, so the texture of the wall shows in it). */
function windowSpill(s, x, y, ww, hh, gname) {
  spillOn(s, x - 1, y - 1, ww + 2, hh + 2, (GLOWS[gname] || GLOWS.warm)[2], { r: 10, k: 0.28 });
}

/** Unlit window glass on the wall slab: dark pane with the sky's sheen, sometimes a blind or a curtain. */
function darkGlass(s, x, y, w, h, rnd, level = LV.glass) {
  s.rect(x, y, w, h, { c: GL[0], h: level, g: GLOSS.glass, e: 0 });
  s.rect(x, y, w, Math.max(2, Math.round(h * rnd.range(0.2, 0.45))), { c: GL[1], h: level, g: GLOSS.glass, e: 0 });
  const q = rnd.int(0, 5);
  if (q === 0) for (let yy = y + 1; yy < y + Math.round(h * 0.6); yy += 2) s.hline(x, yy, w, { c: M.paintCream[0], h: level + 1, e: 0 });
  else if (q === 1) s.rect(x, y, Math.max(2, w >> 2), h, { c: M.canvasRed[0], h: level + 1, e: 0 });
  else if (q === 2 && w > 6) s.line(x + w - 2, y + 1, x + 2, y + Math.min(h - 1, w), { c: GL[2], h: level, e: 0 });
}

/** A small split AC box (13 x 8) on the services slab, with its drip line. */
function acBox(s, x, y, rnd, lv = 3) {
  const A = rnd.pick([M.paintWhite, M.paintCream, M.metalPale, M.metal]);
  s.rect(x, y, 13, 8, { c: A[2], h: lv, g: GLOSS.paint }).hline(x, y, 13, A[4]).hline(x, y + 7, 13, A[0]);
  s.circle(x + 4, y + 4, 2, { c: IR[0], h: lv - 1, g: 0.2 });
  for (let yy = y + 2; yy < y + 7; yy += 2) s.hline(x + 8, yy, 4, A[1]);
  s.rect(x + 1, y + 8, 2, 1, { c: IR[2], h: lv, g: GLOSS.iron }).rect(x + 10, y + 8, 2, 1, { c: IR[2], h: lv, g: GLOSS.iron });
  if (rnd.chance(0.6)) s.vline(x + 12, y + 8, rnd.int(3, 12), { c: A[1], h: 1 });
  if (rnd.chance(0.35)) led(s, x + 11, y + 6, rnd.pick(['green', 'red']));
}

/** A small backlit box sign (lit or dead) on the services slab. */
function boxSign(s, x, y, text, gname, off, lv = 4) {
  const C = GLOWS[gname] || GLOWS.white;
  const ts = textSize(text, FONT_TINY);
  const w = ts.w + 6;
  s.rect(x, y, w, 10, { c: M.metal[1], h: lv, g: GLOSS.metal, e: 0 });
  s.rect(x + 1, y + 1, w - 2, 8, off ? { c: mix(C[2], IR[0], 0.7), h: lv - 1, g: GLOSS.glass, e: 0 } : { c: mix(C[2], IR[0], 0.5), e: dim(C[2], 0.55), h: lv - 1, g: GLOSS.glass });
  s.text(text, x + 3, y + 3, { font: FONT_TINY, mat: off ? { c: IR[1], e: 0 } : { c: IR[0], e: dim(C[0], 0.35) } });
  return w;
}

// ---------------------------------------------------------------------------------------------------------
// Segment floor plans
// ---------------------------------------------------------------------------------------------------------

/** Wall texture by style (colour only), with its bond (bond.js). */
function wallTex(s, w, h, style, R, rnd) {
  if (style === 'tile') {
    const size = rnd.pick([5, 6]);
    const joint = mix(R[2], R[1], 0.7);
    recordBond(s, { kind: 'azulejo', x: 0, y: 0, w, h, bw: size, bh: size });
    for (let xx = size - 1; xx < w; xx += size) s.vline(xx, 0, h, { c: joint, atop: true });
    for (let yy = size - 1; yy < h; yy += size) s.hline(0, yy, w, { c: joint, atop: true });
    s.noise(0, 0, w, h, [{ sh: 0.25, atop: true }, null, null, null, { sh: -0.3, atop: true }], { scale: 3, seed: rnd.int(1, 9999) });
  } else if (style === 'ribbon' || style === 'curtain') {
    recordBond(s, { kind: 'vidrio', x: 0, y: 0, w, h, bw: 8, bh: 37 });
    for (let xx = 3; xx < w; xx += 4) s.vline(xx, 0, h, { sh: (xx >> 2) & 1 ? 0.25 : -0.25, atop: true });
  } else {
    // precast panels in courses, every other course shifted by half a panel
    const pw = rnd.pick([40, 48, 56]), r0 = rnd.int(0, pw - 1), half = pw >> 1;
    recordBond(s, { kind: 'panel', x: 0, y: 0, w, h, bw: pw, bh: 37, ox: (pw - r0) % pw, offset: half, joint: 'start' });
    for (let py = 0, row = 0; py < h; py += 37, row++) {
      s.hline(0, py, w, { sh: -0.45, atop: true });
      for (let px = (((r0 - (row & 1 ? half : 0)) % pw) + pw) % pw; px < w; px += pw) s.vline(px, py, Math.min(37, h - py), { sh: -0.4, atop: true });
    }
    s.noise(0, 0, w, h, [{ sh: 0.3, atop: true }, null, null, { sh: -0.3, atop: true }], { scale: 14, seed: rnd.int(1, 9999) });
  }
  grime(s, 0, 0, w, h, rnd.int(1, 99999), 1);
  // weathering at the scale of a storey: patches of a different tone, rain streaks down from every ledge
  s.noise(0, 0, w, h, [{ sh: -0.3, atop: true }, null, null, null, { sh: 0.22, atop: true }], { scale: 9, seed: rnd.int(1, 9999), contrast: 1.3, dither: 0.4 });
  streaks(s, 0, 0, w, Math.min(h, 160), rnd.int(1, 99999), { density: 0.08 });
}

/**
 * Paint one segment: wall slab (b), rooms card (card), services slab (sv). y0 = top row of the floors.
 * Returns the list of bay centres per floor (for signs).
 */
function paintFloors(ctx) {
  const { b, card, sv, w, floors, FH, style, R, rnd, lit, top } = ctx;
  const s = b.s, c = card.s, v = sv.s;
  const edge = 6;
  const yF = (f) => top + (floors - 1 - f) * FH;           // top row of floor f (0 = lowest)
  const isLit = (i, f) => 0.55 * valueNoise2(i * 0.7 + 1.3, f * 0.55 + 3.1, ctx.seed) + 0.45 * hash2(i, f, ctx.seed + 7) < lit;
  const roomCol = (i, f) => ROOM_COLS[(hash2(i * 3 + 1, f, ctx.seed + 11) * ROOM_COLS.length) | 0];
  const sash = rnd.pick([M.frame, M.metalPale, M.paintWhite, M.paintBlack]);
  // floor slab bands
  const band = (f) => {
    const y = yF(f) + FH - 5;
    s.rect(0, y, w, 5, { c: R[3], h: LV.band + 1, g: GLOSS.concrete }).hline(0, y, w, R[4]).hline(0, y + 4, w, R[1]);
    streaks(s, 0, y + 5, w, 8, rnd.int(1, 99999), { density: 0.05 });
  };
  const holeWin = (x, y, ww, hh, f, i, o = {}) => {
    const gname = o.col || roomCol(i, f);
    s.rect(x, y, ww, hh, { erase: true });
    (o.office ? officeArt : roomArt)(c, x, y, ww, hh, gname, rnd.fork('r' + f + ':' + i), o);
    card.used = true;
    // sashes in the hole (level 2) and maybe curtains (level 1)
    const fm = { c: sash[2], h: LV.sash, g: GLOSS.metal, e: 0 };
    if (!o.noFrame) s.frame(x, y, ww, hh, fm, 1);
    if (o.mullion !== false && ww > 14) s.vline(x + (ww >> 1), y, hh, fm);
    if (o.transom) s.hline(x, y + o.transom, ww, fm);
    if (!o.office && rnd.chance(0.35) && ww > 12) {
      const G = GLOWS[gname] || GLOWS.warm;
      const cw = rnd.int(3, Math.max(3, ww >> 2));
      const cm = { c: M.canvasCream[2], e: dim(G[2], 0.55), h: LV.leaf, g: GLOSS.cloth };
      s.rect(x + 1, y + 1, cw, hh - 2, cm).rect(x + ww - 1 - cw, y + 1, cw, hh - 2, cm);
      for (let yy = y + 1; yy < y + hh - 1; yy += 3) s.px(x + cw, yy, { c: M.canvasCream[1], e: dim(G[1], 0.4), h: LV.leaf });
    }
    if (!o.office) {
      // over or in some windows: a roller shutter half down, a grille, a neon in the glass
      const q = rnd.next(), fm2 = { c: sash[1], h: LV.sash + 1, g: GLOSS.metal, e: 0 };
      if (q < 0.12) {
        const sh = Math.round(hh * rnd.range(0.3, 0.7));
        s.rect(x, y, ww, sh, { c: M.metal[2], h: LV.sash + 1, g: GLOSS.metal, e: 0 });
        for (let yy = y + 1; yy < y + sh; yy += 2) s.hline(x, yy, ww, { c: M.metal[1], h: LV.sash + 1, e: 0 });
        s.hline(x, y + sh - 1, ww, { c: M.metalPale[3], h: LV.sash + 1, e: 0 });
      } else if (q < 0.24) {
        for (let xx = x + 2; xx < x + ww - 1; xx += 3) s.vline(xx, y, hh, { c: IR[2], h: LV.sash + 1, g: GLOSS.iron, e: 0 });
        s.hline(x, y + (hh >> 1), ww, fm2);
      } else if (q < 0.33 && ww >= 14) {
        const words = SMALL_NEON.filter((t) => textSize(t, FONT_SMALL).w <= ww - 4);
        if (words.length) neonText(s, rnd.pick(words), x + (ww >> 1), y + 3, { font: FONT_SMALL, color: rnd.pick(['magenta', 'cyan', 'amber', 'red']), level: LV.leaf, align: 'center' });
      }
      windowSpill(s, x, y, ww, hh, gname);
    }
    return gname;
  };
  const deadWin = (x, y, ww, hh, f, i) => {
    darkGlass(s, x, y, ww, hh, rnd.fork('d' + f + ':' + i));
    const fm = { c: sash[1], h: LV.sash, g: GLOSS.metal, e: 0 };
    s.frame(x, y, ww, hh, fm, 1);
    if (ww > 14) s.vline(x + (ww >> 1), y, hh, fm);
    if (hash2(i, f, ctx.seed + 31) < 0.06) {
      // boarded up: planks across, a poster on them
      for (let yy = y + 2; yy < y + hh - 3; yy += 5) s.rect(x - 1, yy, ww + 2, 4, { c: M.wood[(yy >> 2) % 3], h: LV.sash + 1, g: GLOSS.wood, e: 0 });
      if (ww > 10) s.rect(x + 2, y + 4, Math.min(ww - 4, 10), 12, { c: PAL.paper[2], h: LV.sash + 2, e: 0 });
    }
  };
  const frameAround = (x, y, ww, hh) => {
    s.frame(x - 2, y - 2, ww + 4, hh + 4, { c: R[3], h: LV.frame, g: GLOSS.concrete }, 2);
    s.rect(x - 3, y + hh + 1, ww + 6, 3, { c: R[4], h: LV.sill, g: GLOSS.concrete }).hline(x - 3, y + hh + 3, ww + 6, R[1]);
  };
  const bays = [];
  if (style === 'panel' || style === 'tile') {
    const bw = style === 'tile' ? rnd.pick([34, 38]) : rnd.pick([44, 48, 52]);
    const n = Math.max(2, Math.round((w - 2 * edge) / bw));
    const bx = (i) => Math.round(edge + ((w - 2 * edge) * i) / n);
    const ww = style === 'tile' ? 16 : Math.min(34, Math.round((w - 2 * edge) / n) - 14);
    const hh = style === 'tile' ? 20 : 38;
    const balc = new Set();
    if (style === 'panel') for (let k = rnd.int(0, 2); k > 0; k--) balc.add(rnd.int(0, n - 1));
    // the columns are not all alike: wide windows, narrow slots (a stair, a bathroom), the usual ones
    const bayW = (w - 2 * edge) / n;
    const colKind = Array.from({ length: n }, () => rnd.pick(['std', 'std', 'std', 'wide', 'slot']));
    for (let f = 0; f < floors; f++) {
      const y0w = yF(f) + (style === 'tile' ? 20 : 14);
      for (let i = 0; i < n; i++) {
        const cx = Math.round((bx(i) + bx(i + 1)) / 2), ck = colKind[i];
        const wi = ck === 'wide' ? Math.min(Math.round(bayW) - 8, ww + 12) : ck === 'slot' ? Math.max(8, Math.round(ww * 0.4)) : ww;
        const hi = ck === 'slot' ? hh + 6 : hh, y = ck === 'slot' ? y0w - 3 : y0w;
        const x = cx - (wi >> 1);
        frameAround(x, y, wi, hi);
        if (isLit(i, f)) holeWin(x, y, wi, hi, f, i, { transom: style === 'panel' && rnd.chance(0.3) ? 9 : 0, col: ck === 'slot' && rnd.chance(0.6) ? rnd.pick(['fluor', 'green', 'cool']) : undefined });
        else deadWin(x, y, wi, hi, f, i);
        bays.push({ f, cx, x, y, w: wi, h: hi });
        if (style === 'panel' && balc.has(i) && (f + i) % 2 === 0) {
          // a cage / railing bolted round the window (services slab, in front)
          const rx = x - 5, rw = ww + 10, ry = y + hh - 10;
          v.rect(rx, ry + 12, rw, 3, { c: IR[2], h: 6, g: GLOSS.iron }).hline(rx, ry + 12, rw, IR[4]);
          for (let xx = rx; xx < rx + rw; xx += 3) v.vline(xx, ry, 12, { c: IR[2], h: 6, g: GLOSS.iron });
          v.hline(rx, ry, rw, { c: IR[3], h: 6, g: GLOSS.iron });
          if (rnd.chance(0.6)) for (let k = 0; k < 4; k++) v.rect(rx + 2 + k * 6, ry + 4, 4, rnd.int(4, 8), { c: rnd.pick([M.canvasRed[2], M.cloth[3], M.canvasBlue[2], M.canvasGreen[2]]), h: 5, g: GLOSS.cloth });
        } else if (rnd.chance(style === 'panel' ? 0.3 : 0.12)) acBox(v, x + rnd.int(-2, Math.max(-2, ww - 11)), y + hh + 5, rnd);
      }
      band(f);
    }
    // pilasters between bays
    for (let i = 0; i <= n; i += style === 'tile' ? 1 : rnd.pick([1, 2])) s.rect(bx(i) - 2, top, 4, floors * FH, { c: R[2], h: LV.frame, g: GLOSS.concrete });
    if (style === 'tile') {
      // a glass-block stair slot glowing from inside
      const gx = bx(rnd.int(0, n - 1)) + 3;
      const GB = GLOWS[rnd.pick(['cool', 'fluor', 'cyan'])];
      s.rect(gx, top + 6, 8, floors * FH - 12, glow(GB[0], 0.85, 2));
      for (let y = top + 6; y < top + floors * FH - 6; y += 4) s.hline(gx, y, 8, { c: IR[1], e: 0 });
      s.vline(gx + 4, top + 6, floors * FH - 12, { c: IR[1], e: 0 });
      for (let f = 0; f < floors; f += 1) s.rect(gx, yF(f) + 24, 8, 14, { e: dim(GB[2], 0.9), atop: true });
    }
  } else if (style === 'ribbon') {
    const pane = rnd.pick([9, 10, 12]);
    const span = Math.floor((w - 2 * edge) / pane) * pane;
    const x0 = Math.round((w - span) / 2);
    for (let f = 0; f < floors; f++) {
      const y = yF(f) + 18, hh = 30;
      s.rect(0, yF(f) + 50, w, 19, { c: R[1], h: LV.band, g: GLOSS.metal });
      for (let xx = 2; xx < w; xx += 4) s.vline(xx, yF(f) + 51, 17, { c: R[2], atop: true });
      s.rect(x0 - 2, y - 2, span + 4, hh + 4, { c: R[3], h: LV.frame, g: GLOSS.metal });
      let i = 0;
      while (i < span / pane) {
        let k = i;
        if (isLit(i >> 1, f)) {
          while (k + 1 < span / pane && k - i < 7 && isLit((k + 1) >> 1, f)) k++;
          const gname = roomCol(i, f);
          holeWin(x0 + i * pane, y, (k - i + 1) * pane, hh, f, i, { col: gname, noFrame: true, mullion: false });
          for (let j = i; j <= k + 1; j++) s.vline(x0 + j * pane, y, hh, { c: sash[2], h: LV.sash, g: GLOSS.metal, e: 0 });
          s.hline(x0 + i * pane, y + 9, (k - i + 1) * pane, { c: sash[2], h: LV.sash, e: 0 });
        } else {
          deadWin(x0 + i * pane, y, pane, hh, f, i);
        }
        i = k + 1;
      }
      bays.push({ f, cx: w >> 1, x: x0, y, w: span, h: hh });
      if (rnd.chance(0.45)) acBox(v, x0 + rnd.int(0, Math.max(0, span - 14)), y + hh + 4, rnd);
      if (rnd.chance(0.25)) acBox(v, x0 + rnd.int(0, Math.max(0, span - 14)), y + hh + 4, rnd);
      band(f);
    }
    s.rect(0, top, edge - 1, floors * FH, { c: R[3], h: LV.pilaster, g: GLOSS.metal }).rect(w - edge + 1, top, edge - 1, floors * FH, { c: R[3], h: LV.pilaster, g: GLOSS.metal });
  } else if (style === 'loggia') {
    const pierStep = rnd.pick([64, 72, 84]);
    const n = Math.max(1, Math.round((w - 2 * edge) / pierStep));
    const px = (i) => Math.round(edge + ((w - 2 * edge) * i) / n);
    for (let f = 0; f < floors; f++) {
      const y = yF(f) + 6, hh = FH - 11;
      for (let i = 0; i < n; i++) {
        const x = px(i) + 3, ww = px(i + 1) - px(i) - 6;
        s.rect(x, y, ww, hh, { erase: true });
        card.used = true;
        // the back of the loggia: the flat's own wall with its window and door
        const lit1 = isLit(i * 2, f), lit2 = isLit(i * 2 + 1, f);
        const back = { c: mix(R[1], IR[0], 0.35), e: 0, g: GLOSS.plaster };
        c.rect(x - CM.x, y - CM.t, ww + 2 * CM.x, hh + CM.t + CM.b, back);
        c.rect(x - CM.x, y - CM.t, CM.x, hh + CM.t + CM.b, { c: mix(R[0], IR[0], 0.5), e: 0 }).rect(x + ww, y - CM.t, CM.x, hh + CM.t + CM.b, { c: mix(R[0], IR[0], 0.5), e: 0 });
        const dw = 14, wx = x + 6, dx = x + ww - dw - 8;
        if (lit1) roomArt(c, wx + CM.x, y + 14, Math.max(8, Math.min(26, ww - dw - 24)), 26, roomCol(i * 2, f), rnd.fork('lw' + f + i), { k: 0.6 });
        else c.rect(wx + CM.x, y + 14, Math.max(8, Math.min(26, ww - dw - 24)), 26, { c: GL[0], e: 0, g: GLOSS.glass });
        if (lit2) roomArt(c, dx + CM.x, y + 8, dw - 2 * CM.x + 8, hh - 8, roomCol(i * 2 + 1, f), rnd.fork('ld' + f + i), { k: 0.65, kind: rnd.pick(['person', 'lamp', 'empty']) });
        else c.rect(dx, y + 8, dw, hh - 8, { c: M.wood[1], e: 0, g: GLOSS.wood });
        // a lamp over the door makes the loggia glow
        if (lit1 || lit2) { const G = GLOWS[roomCol(i, f)]; c.rect(x + ww / 2 - 2, y, 4, 2, { c: G[3], e: G[3] }); c.rect(x, y + 2, ww, 6, { e: dim(G[1], 0.35), atop: true }); }
        // railing across the front (wall slab, level 8), clutter behind it (level 6)
        const ry = y + hh - 16;
        s.rect(x, ry, ww, 2, { c: IR[3], h: LV.sill, g: GLOSS.iron }).hline(x, ry, ww, IR[4]);
        s.rect(x, y + hh - 3, ww, 3, { c: R[3], h: LV.sill, g: GLOSS.concrete });
        for (let xx = x + 2; xx < x + ww - 1; xx += 3) s.vline(xx, ry + 2, 13, { c: IR[2], h: LV.sill, g: GLOSS.iron });
        const r = rnd.fork('cl' + f + i);
        if (r.chance(0.55)) { const lx0 = x + 3, lx1 = x + ww - 4; s.sag(lx0, y + 10, lx1, y + 10, 3, { c: IR[1], h: LV.frame }); for (let xx = lx0 + 3; xx < lx1 - 5; xx += r.int(6, 10)) s.rect(xx, y + 11, r.int(3, 6), r.int(6, 14), { c: r.pick([M.canvasRed[2], M.cloth[3], M.canvasBlue[2], M.canvasGreen[2], M.canvasOchre[2], M.cloth[2]]), h: LV.frame, g: GLOSS.cloth }); }
        if (r.chance(0.5)) for (let k = r.int(1, 3); k > 0; k--) { const qx = x + r.int(2, Math.max(2, ww - 8)); s.rect(qx, ry - 4, 6, 4, { c: M.terracotta[2], h: LV.frame }); for (let j = 0; j < 8; j++) s.px(qx + r.int(-1, 6), ry - 5 - r.int(0, 6), { c: PAL.leaf[r.int(1, 3)], h: LV.frame }); }
        bays.push({ f, cx: x + (ww >> 1), x, y, w: ww, h: hh });
      }
      band(f);
    }
    for (let i = 0; i <= n; i++) s.rect(px(i) - 3, top, 6, floors * FH, { c: R[2], h: LV.pilaster, g: GLOSS.concrete });
  } else {
    // curtain wall
    const mw = rnd.pick([22, 24, 28]);
    const n = Math.max(2, Math.floor((w - 8) / mw));
    const x0 = Math.round((w - n * mw) / 2);
    for (let f = 0; f < floors; f++) {
      const y = yF(f) + 4, hh = FH - 12;
      const floorLit = hash2(f, 3, ctx.seed) < lit * 0.9;
      const gname = OFFICE_COLS[(hash2(f, 9, ctx.seed) * OFFICE_COLS.length) | 0];
      let i = 0;
      while (i < n) {
        let k = i;
        const on = floorLit ? hash2(i >> 2, f, ctx.seed + 5) < 0.75 : hash2(i, f, ctx.seed + 5) < 0.12;
        if (on) {
          while (k + 1 < n && k - i < 5 && (floorLit ? hash2((k + 1) >> 2, f, ctx.seed + 5) < 0.75 : false)) k++;
          holeWin(x0 + i * mw, y, (k - i + 1) * mw, hh, f, i, { col: gname, office: true, noFrame: true, mullion: false });
        } else {
          s.rect(x0 + i * mw, y, mw, hh, { c: GL[0], h: LV.glass, g: GLOSS.glass, e: 0 });
          s.rect(x0 + i * mw, y, mw, Math.round(hh * (0.25 + 0.4 * valueNoise2(i * 0.3, f * 0.2, ctx.seed))), { c: GL[1], h: LV.glass, g: GLOSS.glass, e: 0 });
          if (hash2(i, f, ctx.seed + 2) > 0.85) s.line(x0 + i * mw + mw - 3, y + 2, x0 + i * mw + 3, y + mw - 2, { c: GL[2], h: LV.glass, e: 0 });
        }
        i = k + 1;
      }
      for (let j = 0; j <= n; j++) s.rect(x0 + j * mw - 1, y, 2, hh, { c: R[2], h: LV.band, g: GLOSS.metal, e: 0 });
      s.rect(0, yF(f) + FH - 8, w, 8, { c: R[1], h: LV.band, g: GLOSS.metal }).hline(0, yF(f) + FH - 8, w, R[3]);
      bays.push({ f, cx: w >> 1, x: x0, y, w: n * mw, h: hh });
      if (rnd.chance(0.3)) led(s, x0 + 3, yF(f) + FH - 5, rnd.pick(['red', 'green', 'amber']));
    }
    s.rect(0, top, 4, floors * FH, { c: R[3], h: LV.pilaster, g: GLOSS.metal }).rect(w - 4, top, 4, floors * FH, { c: R[3], h: LV.pilaster, g: GLOSS.metal });
  }
  return bays;
}

/** Pipes, cable bundles, junction boxes and small signs on the services slab of a segment. */
function services(ctx, bays) {
  const { sv, w, floors, FH, rnd, top, style } = ctx;
  const v = sv.s;
  const H = top + floors * FH;
  const P = rnd.pick([M.metal, M.metalPale, M.paintBlack, M.rustDark]);
  // 1..3 vertical pipe runs the whole height
  const xs = [];
  for (let k = rnd.int(1, style === 'curtain' ? 1 : 3); k > 0; k--) {
    const x = rnd.int(4, w - 10);
    if (xs.some((q) => Math.abs(q - x) < 14)) continue;
    xs.push(x);
    if (rnd.chance(0.5)) drainpipe(v, x, top, H, P, rnd.fork('dp' + k));
    else conduit(v, [x, top, x, H - 2], P, { level: 3 });
  }
  // a bundle of cables hanging down one side, looping between the pipes
  const bx = rnd.chance(0.5) ? rnd.int(2, 10) : w - rnd.int(4, 12);
  for (let j = 0; j < 3; j++) v.vline(bx + j, top, H - top, { c: PAL.rubber[j & 1], h: 2 + j, g: 0.3 });
  for (let f = 0; f < floors; f += rnd.int(1, 3)) {
    const y = top + (floors - 1 - f) * FH + 4;
    if (xs.length && rnd.chance(0.6)) { const tx = rnd.pick(xs); cable(v, Math.min(bx, tx), y, Math.max(bx, tx), y + rnd.int(-3, 6), rnd.int(3, 9), PAL.rubber[rnd.int(0, 1)], 2); }
    if (rnd.chance(0.3)) junctionBox(v, bx + (bx < w / 2 ? 4 : -9), y + rnd.int(10, 40), M.metalPale);
  }
  // small backlit signs on the lowest floors (businesses upstairs)
  const low = bays.filter((q) => q.f < Math.min(floors, 5));
  for (let k = rnd.int(1, 3); k > 0 && low.length; k--) {
    const q = low[rnd.int(0, low.length - 1)];
    const word = rnd.pick(SMALL_WORDS);
    const ww = textSize(word, FONT_TINY).w + 6;
    const x = Math.max(2, Math.min(w - ww - 2, q.cx - (ww >> 1)));
    boxSign(v, x, q.y - 14, word, rnd.pick(['white', 'amber', 'cyan', 'magenta', 'green', 'red']), rnd.chance(0.12));
  }
  if (rnd.chance(0.5)) vent(v, rnd.int(10, w - 30), top + rnd.int(1, Math.max(1, floors - 1)) * FH - 20, 18, 10, M.metal);
}

// ---------------------------------------------------------------------------------------------------------
// Signs, screens, holograms
// ---------------------------------------------------------------------------------------------------------

/**
 * A tall vertical sign for a tower: big letters stacked top to bottom on a bracketed box. Anchor: the wall end
 * of the lowest bracket (bottom corner on `side`), like makeBladeSign.
 * @param {number} seed
 * @param {{text?: string, color?: string, color2?: string, style?: 'neon'|'led'|'box', side?: 'left'|'right', name?: string}} [o]
 * @returns {Object} Piece (one light, tag 'sign')
 */
export function makeTowerSign(seed, o = {}) {
  const rnd = new Rng(seed);
  const text = o.text || rnd.pick(TOWER_WORDS);
  const color = o.color || rnd.pick(SIGN_COLS);
  const color2 = o.color2 || rnd.pick(SIGN_COLS.filter((c) => c !== color));
  const style = o.style || rnd.pick(['neon', 'neon', 'led', 'box']);
  const side = o.side || (rnd.chance(0.5) ? 'left' : 'right');
  const font = style === 'led' ? FONT_TALL : FONT_DISPLAY;
  const k = style === 'led' ? 2 : 1;
  const ts = textSize(text, font, { vertical: true, spacing: 4 });
  const bw = ts.w * k + 14, bh = ts.h * k + 22;
  const arm = 9;
  const b = new Slab(o.name || 'rotulo-torre', bw + arm, bh, { ax: side === 'left' ? 0 : bw + arm - 1, ay: 10 });
  const s = b.s;
  const bx = side === 'left' ? arm : 0, ax = side === 'left' ? 0 : bw;
  for (const ay of [10, Math.round(bh / 2), bh - 12]) {
    s.rect(ax, ay, arm, 2, { c: IR[2], h: 1, g: GLOSS.iron }).hline(ax, ay, arm, IR[4]);
    s.line(ax + (side === 'left' ? 0 : arm - 1), ay + 8, ax + (side === 'left' ? arm - 1 : 0), ay + 1, { c: IR[1], h: 1, g: GLOSS.iron });
  }
  const N = neonRamp(color), N2 = neonRamp(color2);
  if (style === 'box') {
    s.rect(bx, 0, bw, bh, { c: M.metal[1], h: 2, g: GLOSS.metal, e: 0 });
    s.rect(bx + 2, 2, bw - 4, bh - 4, { c: mix(N[2], '#ffffff', 0.3), e: dim(mix(N[2], '#ffffff', 0.35), 0.62), h: 2, g: GLOSS.glass });
    s.rect(bx + 2, 2, bw - 4, Math.round(bh * 0.25), { e: dim(mix(N[3], '#ffffff', 0.4), 0.75), atop: true });
    s.frame(bx, 0, bw, bh, { c: M.metal[3], h: 4, g: GLOSS.metal, e: 0 }, 2);
    s.text(text, bx + Math.round(bw / 2), 11, { font, mat: { c: IR[0], e: dim(N[0], 0.5), h: 3 }, align: 'center', vertical: true, spacing: 4 });
  } else if (style === 'led') {
    s.rect(bx, 0, bw, bh, { c: IR[0], h: 2, g: 0.2, e: 0 });
    s.frame(bx, 0, bw, bh, { c: M.metal[2], h: 4, g: GLOSS.metal, e: 0 }, 2);
    // dark LED dots everywhere, lit ones where the letters are (2 x 2 per font pixel, 1 px gaps)
    const mx = bx + 4, my = 6, cols = Math.floor((bw - 8) / 2), rows = Math.floor((bh - 12) / 2);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) s.px(mx + i * 2, my + j * 2, { c: mix(N[0], IR[0], 0.6), h: 3, e: 0 });
    const tmp = new Slab('tmp', ts.w + 2, ts.h + 8);
    tmp.s.text(text, 1 + (ts.w >> 1), 3, { font, mat: '#ffffff', align: 'center', vertical: true, spacing: 4 });
    const A = tmp.s.albedo;
    const ox = Math.round((cols - ts.w - 2) / 2);
    for (let y = 0; y < tmp.h; y++) for (let x = 0; x < tmp.w; x++) {
      if (!A[(y * tmp.w + x) * 4 + 3]) continue;
      const qx = mx + (x + ox) * 2, qy = my + y * 2;
      if (qy < bh - 6) s.px(qx, qy, { c: N[2], e: N[3], h: 3 });
    }
  } else {
    s.rect(bx, 0, bw, bh, { c: IR[0], h: 2, g: 0.2, e: 0 });
    s.rect(bx + 2, 2, bw - 4, bh - 4, { c: mix(IR[1], N[0], 0.25), h: 2, g: 0.3, e: 0 });
    s.frame(bx, 0, bw, bh, { c: M.metal[2], h: 3, g: GLOSS.metal, e: 0 }, 2);
    neonText(s, text, bx + Math.round(bw / 2), 11, { font, color, level: 5, align: 'center', vertical: true, spacing: 4, dead: rnd.chance(0.25) ? [rnd.int(0, text.length - 1)] : [] });
    s.frame(bx + 4, 4, bw - 8, bh - 8, { c: N2[1], e: N2[2], h: 5, g: GLOSS.glass }, 1);
    spill(s, { k: 0.22 });
  }
  edges(s);
  b.light(bx + bw / 2, 12, { type: 'tube', x2: bx + bw / 2, y2: bh - 12, color: LIGHT[color] || LIGHT.magenta, intensity: 1.2, radius: 150, dz: -10, flicker: style === 'neon' ? 'neon' : null, tag: 'sign' });
  return b.done();
}

const SCREEN_THEMES = {
  zumo: { text: ['ジュース', 'オービタ'], c1: 'amber', c2: 'magenta', icon: 'can' },
  luna: { text: ['ムーン', 'ツアー'], c1: 'violet', c2: 'cyan', icon: 'moon' },
  credito: { text: ['ローン', '0%'], c1: 'green', c2: 'white', icon: 'bars' },
  fideos: { text: ['ラーメン', '24時間'], c1: 'red', c2: 'amber', icon: 'bowl' },
  nube: { text: ['クラウド', 'ブルー'], c1: 'blue', c2: 'cyan', icon: 'wave' },
  seguro: { text: ['ホケン', 'セーフ'], c1: 'cyan', c2: 'white', icon: 'eye' },
};
export const SCREEN_KINDS = Object.keys(SCREEN_THEMES);

/**
 * A video screen / backlit advert for a tower face: steel frame, a gradient picture, big lettering.
 * Anchor bottom-centre. @param {number} seed @param {{kind?: string, w?: number, h?: number, name?: string}} [o]
 * @returns {Object} Piece (one light, tag 'sign')
 */
export function makeScreen(seed, o = {}) {
  const rnd = new Rng(seed);
  const kind = o.kind || rnd.pick(SCREEN_KINDS);
  const T = SCREEN_THEMES[kind];
  const w = o.w || rnd.int(90, 150), h = o.h || rnd.int(110, 190);
  const b = new Slab(o.name || 'pantalla-' + kind, w, h, { ax: 'center' });
  const s = b.s;
  const A = neonRamp(T.c1), B = neonRamp(T.c2);
  s.rect(0, 0, w, h, { c: M.metal[1], h: 2, g: GLOSS.metal, e: 0 });
  const ix = 3, iy = 3, iw = w - 6, ih = h - 6;
  // gradient picture: dark at the top to the first colour at the bottom
  const steps = [dim(A[0], 0.35), dim(A[0], 0.55), dim(A[1], 0.55), dim(A[1], 0.7), dim(A[2], 0.7)];
  s.gradient(ix, iy, iw, ih, steps.map((e) => ({ c: mix(e, IR[0], 0.3), e, h: 2 })), { dither: 1 });
  const cx = ix + (iw >> 1), cy = iy + Math.round(ih * 0.38), r = Math.round(Math.min(iw, ih) * 0.22);
  const hi = { c: B[2], e: B[2], h: 2 }, hot = { c: B[3], e: B[3], h: 2 };
  if (T.icon === 'moon') { s.circle(cx, cy, r, hi); s.circle(cx + Math.round(r * 0.45), cy - Math.round(r * 0.3), r, { c: A[0], e: dim(A[1], 0.6), h: 2 }); }
  else if (T.icon === 'can') { s.rect(cx - (r >> 1), cy - r, r, 2 * r, hi); s.rect(cx - (r >> 1), cy - r, r, 3, hot); s.rect(cx - (r >> 1) + 2, cy - r + 6, 2, 2 * r - 10, hot); }
  else if (T.icon === 'bowl') { s.ellipse(cx, cy + 2, r, r >> 1, hi); s.rect(cx - r, cy - 2, 2 * r, 4, { c: A[0], e: dim(A[1], 0.6), h: 2 }); for (let k = -1; k <= 1; k++) s.line(cx + k * 5, cy - r, cx + k * 5 + 3, cy - 3, hot); }
  else if (T.icon === 'bars') { for (let k = 0; k < 4; k++) s.rect(cx - r + k * Math.round(r / 2), cy + r - (k + 1) * Math.round(r / 2), Math.max(2, Math.round(r / 2) - 2), (k + 1) * Math.round(r / 2), k === 3 ? hot : hi); }
  else if (T.icon === 'wave') { for (let k = 0; k < 3; k++) s.sag(ix + 4, cy - 8 + k * 7, ix + iw - 5, cy - 8 + k * 7, -5, k === 1 ? hot : hi, 2); }
  else { s.ellipse(cx, cy, r, Math.round(r * 0.55), hi); s.circle(cx, cy, Math.round(r * 0.35), { c: A[0], e: dim(A[0], 0.6), h: 2 }); s.px(cx - 1, cy - 1, hot); }
  // lettering
  const font = iw >= 100 ? FONT_DISPLAY : FONT_BOLD;
  let ty = iy + Math.round(ih * 0.64);
  for (const line of T.text) {
    s.text(line, cx, ty, { font, mat: { c: '#ffffff', e: mix(B[3], '#ffffff', 0.5), h: 3 }, align: 'center', shadow: { c: IR[0], e: dim(A[0], 0.3), h: 2 } });
    ty += font.cap + 5;
  }
  // scanlines and the frame
  for (let y = iy + 1; y < iy + ih; y += 2) s.hline(ix, y, iw, { sh: -0.35, atop: true });
  s.frame(0, 0, w, h, { c: M.metal[3], h: 4, g: GLOSS.metal, e: 0 }, 2).frame(2, 2, w - 4, h - 4, { c: IR[0], h: 3, e: 0 });
  edges(s);
  b.light(w * 0.5, h * 0.3, { type: 'tube', x2: w * 0.5, y2: h * 0.8, color: LIGHT[T.c1] || LIGHT.white, intensity: 1.3, radius: 140 + Math.round(w * 0.5), dz: -10, tag: 'sign' });
  return b.done();
}

/**
 * A holographic panel: a flat SpriteData meant for an ADDITIVE sprite (layer.add(sd, { blend: 'add', holo })).
 * Thin frame of light, scanlines, a word and a symbol, all emissive. Anchor bottom-centre.
 * @param {number} seed @param {{w?: number, h?: number, color?: string, text?: string}} [o]
 * @returns {Object} SpriteData
 */
export function makeHoloPanel(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = o.w || rnd.int(60, 110), h = o.h || rnd.int(70, 140);
  const N = neonRamp(o.color || rnd.pick(['cyan', 'cyan', 'magenta', 'violet', 'green']));
  const b = new Slab('holo', w, h, { ax: 'center' });
  const s = b.s;
  const faint = { c: N[0], e: dim(N[1], 0.35) }, mid = { c: N[1], e: dim(N[2], 0.7) }, hot = { c: N[2], e: N[3] };
  for (let y = 0; y < h; y += 2) s.hline(0, y, w, faint);
  s.frame(0, 0, w, h, mid, 1);
  for (const [x, y] of [[0, 0], [w - 4, 0], [0, h - 1], [w - 4, h - 1]]) s.hline(x, y, 4, hot);
  const text = o.text || rnd.pick(['営業中', '特売', '新', '12F', '24H', '入口', '割引', '空室']);
  s.text(text, w >> 1, h - 18, { font: FONT_BOLD, mat: hot, align: 'center' });
  const cx = w >> 1, cy = Math.round(h * 0.42), r = Math.round(Math.min(w, h) * 0.24);
  const q = rnd.int(0, 2);
  if (q === 0) { s.circle(cx, cy, r, mid, true); s.circle(cx, cy, r - 4, hot, true); s.line(cx - r, cy, cx + r, cy, mid); }
  else if (q === 1) { s.poly([cx, cy - r, cx + r, cy + r, cx - r, cy + r], mid, true); s.poly([cx, cy - r + 6, cx + r - 6, cy + r - 3, cx - r + 6, cy + r - 3], hot, true); }
  else { for (let k = 0; k < 5; k++) s.rect(cx - r + k * Math.round(r / 2.5), cy + r - (k + 1) * Math.round(r / 3), Math.max(2, Math.round(r / 3)), (k + 1) * Math.round(r / 3), k & 1 ? mid : hot); }
  // flicker gaps
  for (let k = rnd.int(2, 4); k > 0; k--) s.rect(0, rnd.int(0, h - 3), w, rnd.int(1, 2), { c: N[0], e: dim(N[0], 0.2) });
  return b.done().sprite;
}

// ---------------------------------------------------------------------------------------------------------
// The shaft
// ---------------------------------------------------------------------------------------------------------

function segmentPieces(seed, seg, o, i, nSeg) {
  const rnd = new Rng(seed);
  const w = seg.x1 - seg.x0;
  const FH = o.floorH;
  const cap = i === nSeg - 1 ? 14 : 8;
  const H = cap + seg.f * FH;
  const R = seg.R;
  const b = new Slab((o.name || 'torre') + '-tramo' + i, w, H);
  const card = new Slab('torre-salas', w, H);
  const cardB = new Slab('torre-salas-fondo', w, H);
  const sv = new Slab('torre-servicios', w, H);
  const s = b.s;
  s.rect(0, 0, w, H, { c: R[2], h: LV.wall, g: seg.style === 'tile' ? GLOSS.tile : seg.style === 'ribbon' || seg.style === 'curtain' ? GLOSS.metal : GLOSS.concrete });
  wallTex(s, w, H, seg.style, R, rnd.fork('tex'));
  const ctx = { b, card, sv, w, floors: seg.f, FH, style: seg.style, R, rnd: rnd.fork('fl'), lit: o.lit, top: cap, seed: rnd.seed };
  // what a climber can grab (climb) or stand on (platforms), in segment rows from the top (see makeShaft info)
  const grip = { climb: [], platforms: [] };
  ROOM_BACK = cardB.s;
  let bays;
  try { bays = paintFloors(ctx); } finally { ROOM_BACK = null; }
  // crown: a ledge (setback below the next segment) or the parapet of the roof with a beacon
  s.rect(0, 0, w, 4, { c: R[3], h: LV.cornice, g: GLOSS.concrete }).hline(0, 3, w, R[1]);
  if (i === nSeg - 1) {
    s.rect(0, 4, w, cap - 4, { c: R[1], h: LV.frame, g: GLOSS.concrete });
    for (const x of [3, w - 6]) s.rect(x, 0, 3, 3, { c: PAL.neonRed[1], e: PAL.neonRed[3], h: LV.cornice });
    b.fxAt(4, 1, 'beacon', -2).fxAt(w - 5, 1, 'beacon', -2);
  } else {
    s.rect(0, 4, w, cap - 4, { c: R[1], h: LV.band, g: GLOSS.concrete });
    for (let x = rnd.int(6, 30); x < w - 20; x += rnd.int(30, 60)) acBox(sv.s, x, 0, rnd.fork('ra' + x), 5);
  }
  services(ctx, bays);
  edges(s);
  // the street's neon on the shaft: a coloured edge light down one side, and (lowest segment) the glow of the street
  // washing up its first storeys
  {
    const lr = rnd.fork('neonwash');
    if (lr.chance(0.7)) {
      const G = GLOWS[lr.pick(WASH_COLS)] || GLOWS.magenta, left = lr.chance(0.5), bw = Math.min(w >> 2, 26);
      washGlow(s, left ? 0 : w - bw, cap, bw, H - cap, G[2], 0.18, left ? 'left' : 'right');
    }
    if (i === 0) washGlow(s, 0, H - 110, w, 110, (GLOWS[lr.pick(['amber', 'amber', 'magenta'])] || GLOWS.amber)[2], 0.12, 'down');
  }
  // vertical signs, a screen or an advert, a fire escape (lowest segment)
  const r = rnd.fork('dress');
  const used = [];
  const free = (x0, y0, x1, y1) => !used.some((u) => x0 < u[2] && u[0] < x1 && y0 < u[3] && u[1] < y1);
  const nSigns = i === nSeg - 1 && nSeg > 1 ? r.int(0, 1) : r.int(1, o.signs);
  for (let k = 0; k < nSigns; k++) {
    const left = r.chance(0.5);
    const big = r.chance(0.6);
    // blade signs take the short words only; words of the kit's own sign pools are left to the plinths
    const pool = TOWER_WORDS.filter((t) => !KIT_WORDS.has(t) && (big || t.length <= 9));
    const fresh = pool.filter((t) => !o.usedText.has(t));
    const word = r.pick(fresh.length ? fresh : pool);
    o.usedText.add(word);
    const sign = big ? makeTowerSign(r.int(1, 99999), { text: word, side: left ? 'left' : 'right' }) : makeBladeSign(r.int(1, 99999), { text: word, font: 'display', side: left ? 'left' : 'right' });
    const x = left ? r.int(2, 18) : w - r.int(2, 18);
    const yb = H - r.int(0, Math.max(0, seg.f - 3)) * FH - r.int(6, 40);      // bottom of the sign (rows from top)
    const sx0 = left ? x : x - sign.w, sx1 = left ? x + sign.w : x;
    if (yb - sign.h < cap || !free(sx0, yb - sign.h, sx1, yb)) continue;
    used.push([sx0, yb - sign.h, sx1, yb]);
    b.attach(sign, x, yb - 10, -r.int(34, 56));          // banderolas stand well off the wall, on their brackets
  }
  if (r.chance(o.ads)) {
    const aw = Math.min(w - 40, r.int(96, 150)), ah = r.int(90, 170);
    const cx = r.int(20 + (aw >> 1), Math.max(21 + (aw >> 1), w - 20 - (aw >> 1)));
    const yb = H - r.int(1, Math.max(1, seg.f - 3)) * FH + 8;
    if (yb - ah > cap && free(cx - aw / 2, yb - ah, cx + aw / 2, yb)) {
      used.push([cx - aw / 2, yb - ah, cx + aw / 2, yb]);
      const ad = r.chance(0.5) ? makeScreen(r.int(1, 99999), { w: aw, h: ah }) : makeAdPanel(r.int(1, 99999), { brand: r.pick(AD_BRANDS), w: aw, h: ah });
      b.attach(ad, cx, yb, -10);
    }
  }
  if (r.chance(0.5)) {
    const hw = r.int(46, 80), hh = r.int(60, 110);
    const cx = r.int(10 + (hw >> 1), Math.max(11 + (hw >> 1), w - 10 - (hw >> 1)));
    const yb = H - r.int(1, Math.max(1, seg.f - 2)) * FH + 10;
    if (yb - hh > cap && free(cx - hw / 2, yb - hh, cx + hw / 2, yb)) {
      used.push([cx - hw / 2, yb - hh, cx + hw / 2, yb]);
      o.holo.push({ seg: i, sd: makeHoloPanel(r.int(1, 99999), { w: hw, h: hh }), x: cx, y: yb, dz: -30 });
    }
  }
  if (i === 0 && o.fire) {
    const fl = Math.min(seg.f, r.int(4, 7));
    const fw = 78;
    const fx = r.chance(0.5) ? r.int(12, 30) : w - fw - r.int(12, 30);
    if (free(fx, H - fl * FH, fx + fw, H)) {
      b.attach(makeFireEscape(r.int(1, 99999), { floors: fl, floorH: FH, w: fw }), fx, H - 2, -16);
      grip.climb.push({ kind: 'fireEscape', x0: fx, x1: fx + fw, top: H - fl * FH, bottom: H, dz: -16 });
    }
  }
  volumeDress(ctx, bays, b, H, rnd.fork('vol'), grip);
  if (card.used) { b.attach(cardB.done(), 0, H, CARD_DZ + ROOM_BACK_DZ); b.attach(card.done(), 0, H, CARD_DZ); }
  b.attach(sv.done(), 0, H, SERV_DZ);
  const p = b.done();
  p.isSegment = true;
  explode(p, o.gap);
  return { piece: p, bays, H, grip };
}

/**
 * A tower shaft for the top of a street building: 12 .. 40 storeys in 1 .. 3 stepped segments.
 * Anchor bottom-left = the roof line of the plinth at its left end. Upper segments are child slabs, set back
 * (positive dz) and narrower.
 * @param {number} seed
 * @param {Object} [o]
 * @param {number} [o.w]        width px of the lowest segment (default 300)
 * @param {number} [o.floors]   storeys (default 14 .. 24)
 * @param {number} [o.floorH]   storey height px (default FLOOR_H = 74; smaller for far rows)
 * @param {number} [o.segments] 1 .. 3 (default by height)
 * @param {string[]} [o.styles] style per segment (default seeded from SHAFT_STYLES)
 * @param {number} [o.lit]      share of lit windows (default 0.58)
 * @param {number} [o.signs]    most vertical signs per segment (default 2)
 * @param {number} [o.ads]      chance of a screen / advert per segment (default 0.6)
 * @param {boolean} [o.fire]    fire escape on the lowest segment (default seeded)
 * @param {number} [o.gap]      factor on the exploded drawing (default 1)
 * @param {Set<string>} [o.usedText]  words already on the street (shared, so no two signs say the same)
 * @returns {Object} Piece, info: { w, h, floors, floorH, segments: [{x0, x1, y0, y1, dz, style, floors}], holo: [{seg, sd, x, y, dz}] }
 *          (the storeys of a segment fill it from y0 up, floorH each; the rest at its top is the cornice)
 *          holo: additive hologram panels to add with layer.add(sd, { blend: 'add', holo }) at (x, y) relative to the
 *          anchor of segment `seg` (x from its left, y = rows from its TOP: use info.segments to rebase)
 */
export function makeShaft(seed, o = {}) {
  const rnd = new Rng(seed);
  const W = Math.round(o.w || 300);
  const floors = Math.max(4, Math.round(o.floors || rnd.int(14, 24)));
  const nSeg = Math.max(1, Math.min(3, o.segments || (floors >= 18 ? 3 : floors >= 9 ? 2 : 1)));
  const opts = {
    floorH: o.floorH || FLOOR_H, lit: o.lit === undefined ? 0.58 : o.lit, signs: o.signs === undefined ? 2 : o.signs,
    ads: o.ads === undefined ? 0.6 : o.ads, fire: o.fire === undefined ? rnd.chance(0.5) : o.fire, gap: o.gap === undefined ? 1 : o.gap,
    usedText: o.usedText instanceof Set ? o.usedText : new Set(), holo: [], name: o.name,
  };
  const segs = [];
  let left = floors, x0 = 0, x1 = W, dz = 0;
  let prevStyle = null;
  for (let i = 0; i < nSeg; i++) {
    const f = i === nSeg - 1 ? left : Math.max(3, Math.round((floors / nSeg) * rnd.range(0.8, 1.2)));
    left -= f;
    let style = (o.styles && o.styles[i]) || rnd.pick(SHAFT_STYLES);
    if (style === prevStyle && !(o.styles && o.styles[i])) style = SHAFT_STYLES[(SHAFT_STYLES.indexOf(style) + 1 + rnd.int(0, 3)) % SHAFT_STYLES.length];
    prevStyle = style;
    segs.push({ f, x0, x1, dz, style, R: rnd.pick(MATS[style]()) });
    if (i < nSeg - 1) {
      const il = rnd.pick([0, 6, 12, 20, 30]), ir = rnd.pick([0, 6, 12, 20, 30]);
      if (x1 - x0 - il - ir >= 150) { x0 += il; x1 -= ir; }
      dz += rnd.pick([6, 10, 14]);
    }
  }
  const built = segs.map((sg, i) => segmentPieces(rnd.int(1, 999999), sg, opts, i, nSeg));
  // chain: segment i + 1 stands on top of segment i (its anchor on the top edge of i), set back
  for (let i = nSeg - 1; i > 0; i--) {
    const lo = built[i - 1].piece, sg = segs[i], pv = segs[i - 1];
    lo.parts = lo.parts || [];
    lo.parts.push({ piece: built[i].piece, dx: sg.x0 - pv.x0, dy: built[i - 1].H, dz: sg.dz - pv.dz });
    lo.parts.sort((a, b) => b.dz - a.dz);
  }
  const p = built[0].piece;
  const segY = built.map((q, i) => built.slice(0, i).reduce((a, z) => a + z.H, 0));
  let y = 0;
  p.info = {
    w: W, floors, floorH: opts.floorH, h: built.reduce((a, q) => a + q.H, 0),
    segments: segs.map((sg, i) => { const r = { x0: sg.x0, x1: sg.x1, y0: y, y1: y + built[i].H, dz: sg.dz, style: sg.style, floors: sg.f }; y += built[i].H; return r; }),
    holo: opts.holo,
    // climbable things and platforms of the shaft: x from its left, y up from its bottom (texels), dz from its face
    climb: segs.flatMap((sg, i) => built[i].grip.climb.map((c) => ({ kind: c.kind, x0: sg.x0 + c.x0, x1: sg.x0 + c.x1, y0: segY[i] + built[i].H - c.bottom, y1: segY[i] + built[i].H - c.top, dz: sg.dz + c.dz }))),
    platforms: segs.flatMap((sg, i) => built[i].grip.platforms.map((c) => ({ kind: c.kind, x0: sg.x0 + c.x0, x1: sg.x0 + c.x1, y: segY[i] + built[i].H - c.row, dz: sg.dz + c.dz }))),
  };
  return p;
}

// ---------------------------------------------------------------------------------------------------------
// Skybridge
// ---------------------------------------------------------------------------------------------------------

/**
 * An enclosed skybridge between two towers: a glazed box with a lit corridor, structural chords, a truss
 * underneath and the end bearings. Anchor bottom-left. @param {number} seed
 * @param {{w?: number, h?: number, lit?: number, color?: string, name?: string}} [o]  h: box height (default 34..46)
 * @returns {Object} Piece (flat-ish, levels 0..8)
 */
export function makeSkybridge(seed, o = {}) {
  const rnd = new Rng(seed);
  const w = Math.round(o.w || 160), hb = o.h || rnd.int(34, 46), tr = rnd.int(10, 16);
  const H = hb + tr + 4;
  const b = new Slab(o.name || 'pasarela', w, H);
  const s = b.s;
  const R = rnd.pick([M.metal, M.concDark, M.paintBlack, M.tileBlack]);
  const G = GLOWS[o.color || rnd.pick(['cool', 'fluor', 'warm', 'cyan', 'white'])];
  s.rect(0, 0, w, hb, { c: R[2], h: LV.wall, g: GLOSS.metal });
  s.rect(0, 0, w, 5, { c: R[3], h: LV.cornice, g: GLOSS.metal }).hline(0, 4, w, R[1]);
  const gy = 9, gh = hb - 17;
  s.rect(4, gy, w - 8, gh, { c: G[0], e: dim(G[1], 0.75), h: LV.glass, g: GLOSS.glass });
  s.rect(4, gy, w - 8, 3, { c: G[2], e: dim(G[3], 0.85), h: LV.glass });
  s.rect(4, gy + gh - 4, w - 8, 4, { c: G[0], e: dim(G[0], 0.7), h: LV.glass });
  for (let x = 4 + rnd.int(4, 20); x < w - 12; x += rnd.int(16, 40)) {
    if (rnd.chance(0.55)) s.rect(x, gy + gh - 15, 3, 3, { c: PAL.coat[0], e: dim(G[0], 0.2), h: LV.leaf }).rect(x - 1, gy + gh - 12, 5, 8, { c: PAL.coat[0], e: dim(G[0], 0.2), h: LV.leaf });
  }
  for (let x = 4; x < w - 4; x += 12) s.rect(x, gy, 2, gh, { c: R[3], h: LV.sash, g: GLOSS.metal, e: 0 });
  s.rect(0, hb - 8, w, 8, { c: R[1], h: LV.band, g: GLOSS.metal }).hline(0, hb - 8, w, R[3]);
  // truss under the deck
  const bar = { c: R[1], h: LV.frame, g: GLOSS.iron };
  s.hline(0, hb + tr, w, bar).hline(0, hb + tr + 1, w, { c: R[0], h: LV.frame });
  for (let x = 0; x < w - 1; x += tr * 2) { s.line(x, hb, x + tr, hb + tr, bar); s.line(x + tr, hb + tr, Math.min(w - 1, x + 2 * tr), hb, bar); }
  for (let x = 0; x < w; x += tr) s.vline(x, hb, tr, { c: R[0], h: LV.band });
  s.rect(0, 0, 6, H - 2, { c: R[3], h: LV.pilaster, g: GLOSS.metal }).rect(w - 6, 0, 6, H - 2, { c: R[3], h: LV.pilaster, g: GLOSS.metal });
  for (const x of [8, w - 10]) s.rect(x, gy + gh + 1, 2, 2, { c: PAL.neonRed[1], e: PAL.neonRed[3], h: LV.frame });
  edges(s);
  return b.done();
}

/**
 * A flat SpriteData of n x n glowing pixels (a beacon dot / a window light) - for blinking sprites on far rows.
 * @param {number[]} rgb @param {number} [r]
 */
export function makeGlowDot(rgb, r = 1) {
  const n = 2 * r + 1, sd = createSpriteData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = (x - r) * (x - r) + (y - r) * (y - r);
    if (d > r * r + 0.5) continue;
    const k = d === 0 ? 1 : 0.75;
    const i = (y * n + x) * 4;
    sd.albedo[i] = rgb[0]; sd.albedo[i + 1] = rgb[1]; sd.albedo[i + 2] = rgb[2]; sd.albedo[i + 3] = 255;
    sd.emissive[i] = Math.round(rgb[0] * k); sd.emissive[i + 1] = Math.round(rgb[1] * k); sd.emissive[i + 2] = Math.round(rgb[2] * k);
  }
  sd.frames = [{ x: 0, y: 0, w: n, h: n, ax: r + 0.5, ay: r + 0.5 }];
  return sd;
}
