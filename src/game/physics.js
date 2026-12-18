// AZAHAR game - collision world of one walking plane (the street at z = 0, or the walk plane of a shop's room).
// Everything is axis-aligned and in WORLD px of that plane (+y up, ground y = 0):
//   solids   { x0, x1, y0, y1 }                 blocks from every side (crates, a kerb step, walls)
//   ledges   { x0, x1, y }                      one-way platforms: land on them from above, jump up through them,
//                                               drop through holding down + jump (entreplantas, tables, awnings)
//   ramps    { x0, x1, y0, y1 }                 walkable slopes from (x0, y0) to (x1, y1): stairs between floors
//   floorY   the ground (default 0)       x0, x1  hard limits of the plane (walls at the ends)
//
// The player is a box { x (centre), y (feet), w, h }. moveBox resolves X then Y against the solids, then the
// ledges and ramps for downward motion. All O(number of shapes); a street has a few dozen.

/**
 * @param {Object} [o]  { solids, ledges, ramps, floorY = 0, x0 = -1e9, x1 = 1e9 }
 */
export function createWorld(o = {}) {
  return {
    solids: (o.solids || []).map((s) => ({ ...s })),
    ledges: (o.ledges || []).map((s) => ({ ...s })),
    ramps: (o.ramps || []).map((s) => ({ ...s })),
    floorY: o.floorY || 0,
    x0: o.x0 === undefined ? -1e9 : o.x0,
    x1: o.x1 === undefined ? 1e9 : o.x1,
  };
}

/** Height of a ramp at x, or -Infinity outside it. */
export function rampY(r, x) {
  if (x < r.x0 || x > r.x1) return -Infinity;
  return r.y0 + (r.y1 - r.y0) * (x - r.x0) / Math.max(r.x1 - r.x0, 1e-6);
}

const overlaps = (a0, a1, b0, b1) => a0 < b1 && a1 > b0;

/**
 * Move a box by (dx, dy) through the world. Mutates `b` (x, y) and returns contact flags.
 * @param {Object} W  createWorld
 * @param {{x:number, y:number, w:number, h:number}} b
 * @param {number} dx @param {number} dy
 * @param {{dropThrough?: boolean, stepUp?: number, wasGrounded?: boolean}} [o]  stepUp: how high a step the
 *        box climbs without jumping (default 6 px; a kerb); wasGrounded: snap down onto ramps / steps going down
 * @returns {{ground:boolean, ceiling:boolean, wallL:boolean, wallR:boolean, groundKind:string|null}}
 */
export function moveBox(W, b, dx, dy, o = {}) {
  const res = { ground: false, ceiling: false, wallL: false, wallR: false, groundKind: null };
  const hw = b.w / 2, stepUp = o.stepUp === undefined ? 6 : o.stepUp;
  // ---- X
  let nx = b.x + dx;
  for (const s of W.solids) {
    if (!overlaps(b.y, b.y + b.h, s.y0, s.y1)) continue;
    if (!overlaps(nx - hw, nx + hw, s.x0, s.x1)) continue;
    // a low step: climb it instead of stopping
    if (s.y1 - b.y <= stepUp && o.wasGrounded && !W.solids.some((t) => t !== s && overlaps(nx - hw, nx + hw, t.x0, t.x1) && overlaps(s.y1, s.y1 + b.h, t.y0, t.y1))) {
      b.y = s.y1;
      continue;
    }
    if (dx > 0 && b.x + hw <= s.x0 + 1e-6) { nx = s.x0 - hw; res.wallR = true; }
    else if (dx < 0 && b.x - hw >= s.x1 - 1e-6) { nx = s.x1 + hw; res.wallL = true; }
  }
  if (nx - hw < W.x0) { nx = W.x0 + hw; res.wallL = true; }
  if (nx + hw > W.x1) { nx = W.x1 - hw; res.wallR = true; }
  b.x = nx;
  // ---- Y
  const y0 = b.y;
  let ny = b.y + dy;
  for (const s of W.solids) {
    if (!overlaps(b.x - hw, b.x + hw, s.x0, s.x1)) continue;
    if (dy <= 0 && y0 >= s.y1 - 1e-6 && ny < s.y1) { ny = s.y1; res.ground = true; res.groundKind = 'solid'; }
    else if (dy > 0 && y0 + b.h <= s.y0 + 1e-6 && ny + b.h > s.y0) { ny = s.y0 - b.h; res.ceiling = true; }
  }
  if (dy <= 0) {
    if (!o.dropThrough) {
      // walking (not falling) onto a ledge a little higher steps up onto it, like a kerb: the top of a stair
      const lift = o.wasGrounded ? stepUp : 0;
      for (const l of W.ledges) {
        if (b.x < l.x0 || b.x > l.x1) continue;
        if (y0 >= l.y - lift - 1e-6 && ny < l.y) { ny = l.y; res.ground = true; res.groundKind = 'ledge'; }
      }
    }
    for (const r of W.ramps) {
      if (o.dropThrough) break;
      const ry = rampY(r, b.x);
      if (ry === -Infinity) continue;
      // standing on it, landing on it, or following it up / down while walking
      const slope = Math.abs(r.y1 - r.y0) / Math.max(r.x1 - r.x0, 1e-6);
      const tol = o.wasGrounded ? 3 + Math.abs(dx) * slope * 1.5 : 1e-6;
      if (y0 >= ry - tol && ny <= ry + (o.wasGrounded ? tol : 0)) { ny = ry; res.ground = true; res.groundKind = 'ramp'; }
    }
    if (ny <= W.floorY) { ny = W.floorY; res.ground = true; res.groundKind = res.groundKind || 'floor'; }
  }
  b.y = ny;
  return res;
}

/** Is the box standing on something at its current position (probe 1 px down)? */
export function onGround(W, b) {
  const t = { ...b };
  return moveBox(W, t, 0, -1).ground && Math.abs(t.y - b.y) <= 1.01;
}

/**
 * First solid hit by a ray (bullets). Returns { t, x, y, nx, ny, shape } or null. Ledges are ignored (bullets
 * fly over tables), the floor counts.
 */
export function raycast(W, x, y, dx, dy, maxT) {
  let best = null;
  const test = (t, nx, ny, shape) => { if (t >= 0 && t <= maxT && (!best || t < best.t)) best = { t, x: x + dx * t, y: y + dy * t, nx, ny, shape }; };
  for (const s of W.solids) {
    // slab method
    let t0 = -Infinity, t1 = Infinity, nx = 0, ny = 0;
    if (Math.abs(dx) < 1e-9) { if (x < s.x0 || x > s.x1) continue; } else {
      let a = (s.x0 - x) / dx, b = (s.x1 - x) / dx, n = -Math.sign(dx);
      if (a > b) [a, b] = [b, a];
      if (a > t0) { t0 = a; nx = n; ny = 0; }
      t1 = Math.min(t1, b);
    }
    if (Math.abs(dy) < 1e-9) { if (y < s.y0 || y > s.y1) continue; } else {
      let a = (s.y0 - y) / dy, b = (s.y1 - y) / dy;
      if (a > b) [a, b] = [b, a];
      if (a > t0) { t0 = a; nx = 0; ny = -Math.sign(dy); }
      t1 = Math.min(t1, b);
    }
    if (t0 <= t1 && t0 >= 0) test(t0, nx, ny, s);
  }
  if (dy < 0) test((W.floorY - y) / dy, 0, 1, null);
  if (dx > 0 && W.x1 < 1e8) test((W.x1 - x) / dx, -1, 0, null);
  if (dx < 0 && W.x0 > -1e8) test((W.x0 - x) / dx, 1, 0, null);
  return best;
}
