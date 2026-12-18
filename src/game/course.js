// AZAHAR game - a small PARKOUR COURSE on the play plane of the street (z = 0) for the moves of player.js, between
// the shops' doors (pressing up at a door goes into the shop, so no ladder foot stands at one):
//   a SCAFFOLD   its first deck is low (a slide or a crouch gets under it, standing does not), the second one is a
//                platform; its right standard is a column to kick off
//   a BUS SHELTER  its side is a wall (wall jumps across the gap from the scaffold), its roof a place to stand
//   a LADDER     up the far side of the shelter, over the top onto the roof
// It places the pieces on the layer and returns their colliders and holds for the world (physics.js createWorld).
// When the street brings its own scaffolds and ladders (buildMarket().climb), this can go.

import { placePiece } from '../art/city/core.js';
import { makeScaffold, makeLadder } from '../art/city/attachments.js';
import { makeBusShelter } from '../art/city/props.js';

/**
 * @param {Object} layer  the play layer (z 0)
 * @param {{x?: number}} [o]  x: left end of the course (world px; default 660, between the doors of shop4 and shop5)
 * @returns {{solids: Object[], ledges: Object[], climbs: Object[], x0: number, x1: number}}
 */
export function buildCourse(layer, o = {}) {
  const X = o.x === undefined ? 660 : o.x;
  const solids = [], ledges = [], climbs = [];
  const put = (piece, x) => placePiece(layer, piece, x, 0, { caster: 0, lights: false });
  // the scaffold: deck 1 at 50 px, deck 2 at 122, the right standard a column from above deck 1 to the top rail
  const SW = 120, D1 = 50, LH = 72;
  put(makeScaffold(61, { w: SW, lifts: 2, firstH: D1, liftH: LH, net: false }), X);
  solids.push({ x0: X, x1: X + SW, y0: D1 - 4, y1: D1 });
  ledges.push({ x0: X, x1: X + SW, y: D1 + LH });
  climbs.push({ kind: 'ledge', x0: X, x1: X + SW, y0: D1 + LH - 4, y1: D1 + LH, z: 0 });
  solids.push({ x0: X + SW - 3, x1: X + SW, y0: D1 + 6, y1: D1 + LH + 30 });
  // the bus shelter, 60 px further: the gap between them is a chimney to wall-jump up
  const sh = makeBusShelter(62, { side: 'right' });
  const SX = X + SW + 60;
  put(sh, SX + (sh.ax || 0));
  solids.push({ x0: SX + 2, x1: SX + sh.w - 2, y0: 0, y1: sh.h - 2 });
  // the ladder on its far side
  const lx = SX + sh.w + 6;
  put(makeLadder(63, { h: sh.h + 12 }), lx);
  climbs.push({ kind: 'ladder', x0: lx - 7, x1: lx + 7, y0: 0, y1: sh.h - 2, z: 0 });
  return { solids, ledges, climbs, x0: X, x1: lx + 8 };
}
