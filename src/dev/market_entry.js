// AZAHAR dev - entry of the NIGHT MARKET (src/world/market.js): the showcase street built from the city kit.
// Same page, keys and URL parameters as engine_entry.js (x, y, zoom, shift, pitch, roll, fish, t, debug, explode,
// cine, ...). Camera moves of the scene: cine=opening | market | walk | rise (with t=<seconds> to freeze a moment).
// Example:  node tools/shot.cjs --entry src/dev/market_entry.js --out <dir> --series "a:x=800&t=1;o:cine=opening&t=6"

import { startDev } from './engine_entry.js';
import { buildMarket } from '../world/market.js';

startDev(buildMarket);
