// AZAHAR dev - entry of the INTERIORS SCENE (interiors_scene.js). Same page, keys and URL parameters as
// engine_entry.js, plus kinds= and gap= (see the scene). Example:
//   node tools/shot.cjs --entry src/dev/interiors_entry.js --out <dir> --series "a:x=330&t=1;b:x=330&t=1&y=40&pitch=10&fish=0.18"

import { startDev } from './engine_entry.js';
import { buildInteriorsScene } from './interiors_scene.js';

startDev(buildInteriorsScene);
