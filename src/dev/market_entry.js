// AZAHAR dev - entry of the NIGHT MARKET (src/world/market.js): the showcase street built from the city kit, with all
// of its life (src/life/*: people, traffic, flying cars, smoke, rain, what happens inside the shops ...).
// Same page, keys and URL parameters as engine_entry.js (x, y, zoom, shift, pitch, roll, fish, t, debug, explode,
// cine, ...). Camera moves of the scene: cine=opening | market | walk | rise (with t=<seconds> to freeze a moment).
// Example:  node tools/shot.cjs --entry src/dev/market_entry.js --out <dir> --series "a:x=800&t=1;o:cine=opening&t=6"
// (life_entry.js is the same street with every life system switchable, for testing; life=0 = the bare street, to
// measure it alone)

import { startDev } from './engine_entry.js';
import { buildMarket } from '../world/market.js';
import { installLife } from '../life/index.js';

startDev((engine) => {
  const info = buildMarket(engine);
  if (new URLSearchParams(location.search).get('life') !== '0') info.life = installLife(engine, info);
  return info;
});
