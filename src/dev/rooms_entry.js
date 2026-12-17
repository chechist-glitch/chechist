// AZAHAR dev - entry of the ROOMS SCENE (rooms_scene.js): the twelve walk-in rooms of the contract. Same page, keys
// and URL parameters as engine_entry.js, plus kinds=. Example:
//   node tools/shot.cjs --entry src/dev/rooms_entry.js --out <dir> --series "a:x=300&y=60&shift=0&zoom=1.6&t=1"

import { startDev } from './engine_entry.js';
import { buildRoomsScene } from './rooms_scene.js';

startDev(buildRoomsScene);
