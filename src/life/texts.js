// AZAHAR life - every word that life writes on the street (stall tickers, wall screens, vehicle liveries), in one table.
//
// Decided on 17-12-2026: the signs of the game go from Spanish to Japanese (kanji and katakana) and to invented
// futuristic glyphs. The Japanese text is ready below; it is switched on with LANG = 'ja' once src/art/font.js
// draws kana and kanji (work of the buildings session). Until then the Spanish text is drawn, as the current fonts
// only have Latin letters (an unknown character would come out as '?').
//
//   lifeText(key) -> the value of `key` in the current language
//   lifeFont(size) -> the font to draw it with: 'tiny' (dot screens, tickers), 'small', 'bold' and 'big' (liveries)

import { FONT_TINY, FONT_SMALL, FONT_BOLD, FONT_DISPLAY, FONTS } from '../art/font.js';

export const LANG = 'es';

const TEXT = {
  // scrolling tickers under the stall canopies (one per stall)
  tickers: {
    es: ['FIDEOS 24H  CALDO 3E  ', 'PINCHOS  BRASA  2X1  ', 'FRUTA FRESCA  ZUMOS  ', 'RAMEN  GYOZAS  TE FRIO  ', 'BRASAS  MORUNO  CERVEZA  ', 'MANGOS  PITAYAS  COCOS  '],
    ja: ['ラーメン 24時間  スープ 300円  ', '焼鳥 炭火 二本で一本  ', '果物 新鮮 生ジュース  ', 'ラーメン 餃子 冷たいお茶  ', '串焼き 生ビール  ', 'マンゴー 椰子の実  '],
  },
  // wall / room screens: two words each (the colour goes with the slide, not with the language)
  ads: {
    es: [['NUBE', 'MOVIL'], ['CALDO', 'CALIENTE'], ['LOTO', 'HOY'], ['OJOS', 'NUEVOS'], ['VIAJA', 'A MARTE'], ['SUENO', 'SINTETICO']],
    ja: [['クラウド', '携帯'], ['スープ', '熱々'], ['ロト', '今日'], ['義眼', '新型'], ['火星', '旅行'], ['合成', '夢']],
  },
  // liveries of the traffic sheet (src/art/traffic/vehicles.js)
  truck: { es: ['FRESCOS DEL SUR', 'REPARTO 24H'], ja: ['南国青果', '配送 24時間'] },
  ambulance: { es: 'URGENCIAS', ja: '救急' },
  hauler: { es: 'CARGA', ja: '貨物' },
};

/** The text of `key` in the current language (falls back to Spanish). */
export function lifeText(key) {
  const t = TEXT[key];
  return t[LANG] === undefined ? t.es : t[LANG];
}

/** The font for a size class. With LANG = 'ja' it will be the font of src/art/font.js that has the kana / kanji. */
export function lifeFont(size = 'tiny') {
  if (LANG === 'ja' && FONTS.jp) return FONTS.jp;
  return { small: FONT_SMALL, bold: FONT_BOLD, big: FONT_DISPLAY }[size] || FONT_TINY;
}
