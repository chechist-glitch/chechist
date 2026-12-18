// AZAHAR destruction - the EXPLOSION PROPOSALS (A..F), for the owner to choose one. Each one is a function
// (kit, X, Y, Z, o) -> { centre, shake } that builds a blast of voxel blocks with the kit (kit.js) at the point
// X, Y, Z (world px; Y on the ground). None of them is wired into the game yet: src/dev/boom_lab_entry.js shows them.
import { boomA, meta as mA } from './a_palomitas.js';
import { boomB, meta as mB } from './b_cupula.js';
import { boomC, meta as mC } from './c_escalones.js';
import { boomD, meta as mD } from './d_dirigida.js';
import { boomE, meta as mE } from './e_plasma.js';
import { boomF, meta as mF } from './f_grande.js';

export { createBoomKit } from './kit.js';
export const BOOMS = {
  A: { fn: boomA, ...mA }, B: { fn: boomB, ...mB }, C: { fn: boomC, ...mC },
  D: { fn: boomD, ...mD }, E: { fn: boomE, ...mE }, F: { fn: boomF, ...mF },
};
