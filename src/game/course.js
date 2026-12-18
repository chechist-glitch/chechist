// AZAHAR game - a small PARKOUR COURSE on the play plane of the street (z = 0) for the moves of player.js, between
// the door of shop4 and the stair up to the elevated plaza (market.js; pressing up at a door goes into the shop,
// so no ladder foot stands at one):
//   a SCAFFOLD   its first deck is low (a slide or a crouch gets under it, standing does not), the second one is a
//                platform reached by its ladder; its right standard is a column to kick off
//   a VENDING MACHINE  a wall across a narrow gap from the column (wall jumps up the gap), its top a step towards
//                the plaza stair
// It places the pieces on the layer and returns their colliders and holds for the world (physics.js createWorld).

import { placePiece } from '../art/city/core.js';
import { makeScaffold, makeLadder } from '../art/city/attachments.js';
import { makeVendingMachine } from '../art/city/props.js';

/**
 * @param {Object} layer  the play layer (z 0)
 * @param {{x?: number}} [o]  x: left end of the course (world px; default 645, just past the door of shop4)
 * @returns {{solids: Object[], ledges: Object[], climbs: Object[], x0: number, x1: number}}
 */
export function buildCourse(layer, o = {}) {
  const X = o.x === undefined ? 645 : o.x;
  const solids = [], ledges = [], climbs = [];
  const put = (piece, x) => placePiece(layer, piece, x, 0, { caster: 0, lights: false });
  // the scaffold: deck 1 at 50 px, deck 2 at 122, the right standard a column from above deck 1 to the top rail
  const SW = 120, D1 = 50, LH = 72;
  put(makeScaffold(61, { w: SW, lifts: 2, firstH: D1, liftH: LH, net: false }), X);
  solids.push({ x0: X, x1: X + SW, y0: D1 - 4, y1: D1 });
  ledges.push({ x0: X, x1: X + SW, y: D1 + LH });
  climbs.push({ kind: 'ledge', x0: X, x1: X + SW, y0: D1 + LH - 4, y1: D1 + LH, z: 0 });
  solids.push({ x0: X + SW - 3, x1: X + SW, y0: D1 + 6, y1: D1 + LH + 30 });
  // its ladder, inside the first bay, up to the top deck
  const lx = X + 8;
  put(makeLadder(63, { h: D1 + LH + 10 }), lx);
  climbs.push({ kind: 'ladder', x0: lx - 7, x1: lx + 7, y0: 0, y1: D1 + LH, z: 0 });
  // the vending machine across the gap
  const vm = makeVendingMachine(62, { kind: 'drinks' });
  const VX = X + SW + 59;
  put(vm, VX + (vm.ax || 0));
  solids.push({ x0: VX + 1, x1: VX + vm.w - 1, y0: 0, y1: vm.h - 2 });
  return { solids, ledges, climbs, x0: X, x1: VX + vm.w };
}
