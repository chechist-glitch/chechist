// AZAHAR dev - contact sheet of the street floor kit (src/art/street/floor.js): every generator at the densities of
// the layers it goes on, each piece flattened with its child slabs (bake.js).
//   node tools/sprites.cjs --module src/dev/street_sheet.js --out out/suelo/hoja.png --channels lit,albedo --scale 2

import { STREET_FLOOR } from '../art/street/floor.js';
import { bakePiece } from '../world/bake.js';

export function previewSprites() {
  const out = [];
  const ks = { gutter: 1.13, fg1: 1.6, fg2: 2.67 };
  const far = ['bolardo', 'cono', 'valla', 'bolsas', 'cajas', 'palet', 'contenedor', 'moto', 'bici', 'carro', 'senalCaida', 'cablesSuelo', 'basura'];
  const near = ['farola', 'barandilla', 'maquina', 'banco', 'maceta', 'posteSenal', 'persona', 'personaSentada', 'gato', 'perro', 'cablesColgando', 'marquesina'];
  for (const name of far) for (const s of [1, 2]) out.push([`${name}-${s}@gutter`, bakePiece(STREET_FLOOR[name](s, ks.gutter), { levels: false }).sprite]);
  for (const name of near) for (const s of [1, 2]) out.push([`${name}-${s}@fg1`, bakePiece(STREET_FLOOR[name](s, ks.fg1), { levels: false }).sprite]);
  for (const name of ['persona', 'maquina', 'bolardo', 'moto']) out.push([`${name}-3@fg2`, bakePiece(STREET_FLOOR[name](3, ks.fg2), { levels: false }).sprite]);
  return out;
}
