// AZAHAR - city kit, BONDS: the joint map of the walls, so that src/destruct can break them brick by brick.
// A bond is the rule of a masonry / cladding pattern over a rectangle of a slab: the size of the units, the shift of
// every other course, the joint width and which side of the unit the joint is on. The wall painters of the kit
// (texBrick, texBlock, texTile, texConcrete, texCorrugated in buildings.js, wallTex in towers.js, the wall leaves
// of structure.js) record the bond of every area they paint (recordBond); Slab.done() hands them to the Piece as
// piece.bonds (all areas) and piece.bond (the largest), and to its SpriteData (sprite.bonds / sprite.bond).
//
// Bond = { kind, x, y, w, h, bw, bh, offset, ox, oy, mortar, joint }
//   kind   'ladrillo' (brick), 'bloque' (concrete block, ashlar), 'azulejo' (tile), 'chapa' (corrugated sheet),
//          'panel' (precast / formwork panels, drywall), 'vidrio' (glazing between mullions), 'papel' (wallpaper
//          strips), 'enfoscado' (render, plaster: no units)
//   x y w h   the area, slab texels, top-left origin (y down, as the slab's surface)
//   bw bh     unit size in texels (joint included)
//   offset    texels every ODD course is shifted to the LEFT (running bond: bw / 2; stack bond: 0)
//   ox oy     texels the pattern is shifted left / up at the area's origin
//   mortar    joint width in texels; joint: 'end' = the joint is the last column / row of each unit, 'start' = the first
// bondCell(bond, x, y) -> { id, row, col, mortar } for the slab texel (x, y), or null outside the area.

/** The bond kinds. */
export const BOND_KINDS = ['ladrillo', 'bloque', 'azulejo', 'chapa', 'panel', 'vidrio', 'papel', 'enfoscado'];

/**
 * Remember the bond of an area painted on a surface (see the header). @param {Object} s  Surface
 * @param {Object} b  bond fields; missing: offset 0, ox 0, oy 0, mortar 1, joint 'end'
 */
export function recordBond(s, b) {
  const bond = { offset: 0, ox: 0, oy: 0, mortar: 1, joint: 'end', ...b };
  for (const k of ['x', 'y', 'w', 'h', 'bw', 'bh', 'offset', 'ox', 'oy']) bond[k] = Math.round(bond[k]);
  if (bond.w <= 0 || bond.h <= 0) return;
  (s.bonds || (s.bonds = [])).push(bond);
}

/**
 * The unit of a bond at a slab texel.
 * @param {Object} b  a bond @param {number} x @param {number} y  slab texel (top-left origin)
 * @returns {{id: number, row: number, col: number, mortar: boolean}|null}  id: unique per unit of this bond
 *          (row * 65536 + col, col shifted so it is never negative); mortar: the texel is joint, not unit
 */
export function bondCell(b, x, y) {
  const lx = x - b.x, ly = y - b.y;
  if (lx < 0 || ly < 0 || lx >= b.w || ly >= b.h) return null;
  if (b.kind === 'enfoscado' || !(b.bw > 0) || !(b.bh > 0)) return { id: 0, row: 0, col: 0, mortar: false };
  const yy = ly + b.oy, row = Math.floor(yy / b.bh);
  const xx = lx + b.ox + (row & 1 ? b.offset : 0), col = Math.floor(xx / b.bw);
  const ix = xx - col * b.bw, iy = yy - row * b.bh, m = b.mortar;
  const mortar = b.joint === 'start' ? ix < m || iy < m : ix >= b.bw - m || iy >= b.bh - m;
  return { id: row * 65536 + col + 1024, row, col, mortar };
}

/**
 * The unit at a slab texel among the bonds of a piece (the last area painted wins, as on the slab).
 * @param {Object[]} bonds @param {number} x @param {number} y
 * @returns {{id: number, row: number, col: number, mortar: boolean, bond: Object}|null}  id unique within the piece
 */
export function bondAt(bonds, x, y) {
  if (!bonds) return null;
  for (let i = bonds.length - 1; i >= 0; i--) {
    const c = bondCell(bonds[i], x, y);
    if (c) return { ...c, id: c.id + i * 0x4000000, bond: bonds[i] };
  }
  return null;
}
