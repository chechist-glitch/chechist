// AZAHAR dev - entry of the FLOOR ROOMS SCENE (floors_scene.js): towers without facades, the room of every storey
// built by force. Same page, keys and URL parameters as engine_entry.js, plus towers= and light=. Example:
//   node tools/shot.cjs --entry src/dev/floors_entry.js --out <png> --query "x=560&y=1200&zoom=0.21&shift=0&t=1"

import { startDev } from './engine_entry.js';
import { buildFloorsScene } from './floors_scene.js';

startDev(buildFloorsScene);
