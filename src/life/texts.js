// AZAHAR life - every word that life writes on the street (stall tickers, wall screens, vehicle liveries), in one table.
//
// Decided on 17-12-2026: the signs of the game go from Spanish to Japanese (katakana and kanji) and to an invented
// futuristic script. The Japanese text is ready below, written only with what src/art/font.js of the buildings
// session draws (docs/kit_api.md section 7: all katakana; 90 kanji in BOLD / TALL / DISPLAY, a few in SMALL; no
// hiragana; FONT_TINY has no Japanese). It is switched on with LANG = 'ja' once that font is in this branch; until
// then the Spanish text is drawn (an unknown character would come out as '?').
//
//   lifeText(key)   -> the value of `key` in the current language
//   lifeFont(size)  -> the font to draw it with: 'tiny' (dot screens, tickers), 'small', 'bold' and 'big' (liveries)
//   textBand(strs, font) -> { top, bottom } rows of ink of some strings relative to the cap line (kanji borrowed from
//                      a taller font stick out of the capitals: the tickers and screens are sized with this)

import * as FONT from '../art/font.js';
import { FONT_TINY, FONT_SMALL, FONT_BOLD, FONT_DISPLAY, layoutText } from '../art/font.js';

export const LANG = 'es';

/** text in the invented script ({ glyphs: 'LATIN' }), drawn with toGlyphs() of font.js once it is there */
const glyphs = (s) => ({ glyphs: s });

const TEXT = {
  // scrolling tickers under the stall canopies (one per stall)
  tickers: {
    es: ['FIDEOS 24H  CALDO 3E  ', 'PINCHOS  BRASA  2X1  ', 'FRUTA FRESCA  ZUMOS  ', 'RAMEN  GYOZAS  TE FRIO  ', 'BRASAS  MORUNO  CERVEZA  ', 'MANGOS  PITAYAS  COCOS  '],
    ja: ['ラーメン 24時間  スープ 300円  ', '焼鳥  二本  割引  ', 'フルーツ  生ジュース  特売  ', 'ラーメン  ギョーザ  茶 100円  ', '焼肉  生ビール  500円  ', glyphs('MANGO  COCO  FRESH  ')],
  },
  // wall / room screens: two words each, at most 4 kana or 2 kanji (the colour goes with the slide)
  ads: {
    es: [['NUBE', 'MOVIL'], ['CALDO', 'CALIENTE'], ['LOTO', 'HOY'], ['OJOS', 'NUEVOS'], ['VIAJA', 'A MARTE'], ['SUENO', 'SINTETICO']],
    ja: [['クラウド', 'スマホ'], ['スープ', '100円'], ['ロト', '本日'], ['ネオ', 'アイ'], ['マーズ', 'ツアー'], ['ドリーム', '特売']],
  },
  // liveries of the traffic sheet (src/art/traffic/vehicles.js)
  truck: { es: ['FRESCOS DEL SUR', 'REPARTO 24H'], ja: ['フレッシュ食品', '24時間営業'] },
  ambulance: { es: 'URGENCIAS', ja: '非常' },
  hauler: { es: 'CARGA', ja: glyphs('CARGO') },
  // the city kit's vehicles (src/art/city/vehicles.js, handed to life by the buildings session): what is drawn in
  // FONT_TINY (taxi sign, van slogans, courier boxes) goes into the invented glyphs, the van names into Japanese
  taxi: { es: 'TAXI', ja: glyphs('TAXI') },
  vanNames: { es: ['HIELO POLAR', 'TRANSPORTES LUNA', 'FRÍO NORTE', 'PAN DE NOCHE', 'CERRAJERO'], ja: ['ポーラーアイス', 'ルナ エクスプレス', 'ノルテ フィッシュ', 'ナイトパン', 'カギ 修理'] },
  vanSubs: { es: ['CUBITOS Y BARRAS', 'MUDANZAS 24H', 'PESCADO FRESCO', 'REPARTO DIARIO', 'URGENCIAS'], ja: ['CUBITOS Y BARRAS', 'MUDANZAS 24H', 'PESCADO FRESCO', 'REPARTO DIARIO', 'URGENCIAS'].map(glyphs) },
  boxWords: { es: ['YA VOY', 'RAYO', 'PIDE', 'VUELA', 'CALDO'], ja: ['YA VOY', 'RAYO', 'PIDE', 'VUELA', 'CALDO'].map(glyphs) },
};

// (looked up by name: toGlyphs only exists once the font of the buildings session is merged into this branch)
const TO_GLYPHS = 'toGlyphs';
const resolve = (v) => {
  if (Array.isArray(v)) return v.map(resolve);
  if (v && v.glyphs !== undefined) return typeof FONT[TO_GLYPHS] === 'function' ? FONT[TO_GLYPHS](v.glyphs) : v.glyphs;
  return v;
};

/** The text of `key` in the current language (falls back to Spanish). */
export function lifeText(key) {
  const t = TEXT[key];
  return resolve(t[LANG] === undefined ? t.es : t[LANG]);
}

/** The font for a size class (FONT_TINY has no Japanese: in Japanese the dot screens use FONT_SMALL). */
export function lifeFont(size = 'tiny') {
  const big = { small: FONT_SMALL, bold: FONT_BOLD, big: FONT_DISPLAY }[size];
  return big || (LANG === 'ja' ? FONT_SMALL : FONT_TINY);
}

/** Rows of ink of some strings relative to the cap line of the font: top <= 0, bottom >= font.cap. */
export function textBand(strs, font) {
  let top = 0, bottom = font.cap;
  for (const s of strs) layoutText(s, font, 0, 0, {}, (g) => { top = Math.min(top, g.y0); bottom = Math.max(bottom, g.y0 + g.rows.length); });
  return { top, bottom };
}
