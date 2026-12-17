// AZAHAR dev - entry of the VOLUME LAB (vol_lab.js): the tech demo of pixel volumes as stacks of flat layers.
// Same page, keys and URL parameters as engine_entry.js (x, y, zoom, shift, t, debug, q, scale, vol, explode, bump,
// step, slices, contact, markers, bench, stats, only, hud). The ones that explain the system:
//   explode=3        pull every stack apart: the flat layers can be seen as layers
//   debug=lonchas    every slice index in its own flat colour, sides (cores) darker
//   vol=0            the same scene with every sprite as one flat card
//   bump=0           perfectly flat faces (default 0.25)
// Example:  node tools/shot.cjs --entry src/dev/vol_entry.js --out <dir> --series "a:x=330&t=1;b:x=330&t=1&explode=4"

import { startDev } from './engine_entry.js';
import { buildVolLab } from './vol_lab.js';

startDev(buildVolLab);
