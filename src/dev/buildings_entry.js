// AZAHAR dev - entry of the BUILDINGS SCENE (buildings_scene.js): the 12 buildings of the city kit in a row on the
// facade layer, with the wet street, lamp posts and the atmosphere. Same page, keys and URL parameters as
// engine_entry.js (x, y, zoom, pitch, roll, fish, t, debug, explode, stats ...).
// Examples:
//   node tools/shot.cjs --entry src/dev/buildings_entry.js --out <dir> --series "a:x=400&t=1;b:x=400&t=1&debug=lonchas"
//   low cine camera:  x=400&t=1&y=40&pitch=10&roll=-3&fish=0.18
// World X of the middle of each building: window.__azahar.info.x (tenement-401, tenement-502, tile-418 ...).

import { startDev } from './engine_entry.js';
import { buildBuildingsScene } from './buildings_scene.js';

startDev(buildBuildingsScene);
