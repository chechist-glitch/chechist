// AZAHAR game - collision world of one walking plane (the street at z = 0, or the walk plane of a shop's room).
// Everything is axis-aligned and in WORLD px of that plane (+y up, ground y = 0):
//   solids   { x0, x1, y0, y1 }                 blocks from every side (crates, a kerb step, walls)
//   ledges   { x0, x1, y }                      one-way platforms: land on them from above, jump up through them,
//                                               drop through holding down + jump (entreplantas, tables, awnings)
//   ramps    { x0, x1, y0, y1 }                 walkable slopes from (x0, y0) to (x1, y1): stairs between floors
//   floorY   the ground (default 0)       x0, x1  hard limits of the plane (walls at the ends)
//   climbs   { kind, x0, x1, y0, y1, z }    what the climber holds (market.js buildMarket().climb): 'ledge' = a bar
//                                               along x to hang from (its top y1: the front edge of a pasarela, the floor
//                                               line of a facade); 'ladder' | 'pipe' | 'fireEscape' | 'wall' = columns
//                                               climbed up and down. z = the depth of the thing (0 = the walk plane).
//   platforms { x0, x1, y, z, kind }       what can be stood on up there: become one-way ledges.
// A 'fireEscape' that rises from the ground to a platform, no steeper than 2.2 : 1, is a STAIR: a ramp with gate = true,
// walked only once the player boards it (up at its foot) or comes down from above (moveBox option stairs). A steeper
// one (flights stacked up a tall wall) stays a column to climb.
//
// The player is a box { x (centre), y (feet), w, h }. moveBox resolves X then Y against the solids, then the
// ledges and ramps for downward motion. All O(number of shapes); a street has a few dozen.

/**
 * @param {Object} [o]  { solids, ledges, ramps, climbs (or climb), platforms, floorY = 0, x0 = -1e9, x1 = 1e9 }
 */
export function createWorld(o = {}) {
  const W = {
    solids: (o.solids || []).map((s) => ({ ...s })),
    ledges: (o.ledges || []).map((s) => ({ ...s })),
    ramps: (o.ramps || []).map((s) => ({ ...s })),
    climbs: (o.climbs || o.climb || []).map((s) => ({ ...s })),
    floorY: o.floorY || 0,
    x0: o.x0 === undefined ? -1e9 : o.x0,
    x1: o.x1 === undefined ? 1e9 : o.x1,
  };
  const plats = o.platforms || [];
  for (const p of plats) W.ledges.push({ x0: p.x0, x1: p.x1, y: p.y, z: p.z, kind: p.kind || 'platform' });
  // stairs: a fire escape standing on the ground whose top meets the end of a platform (it climbs towards it)
  for (const c of W.climbs) {
    if (c.kind !== 'fireEscape' || c.y0 > W.floorY + 4 || (c.y1 - c.y0) > 2.2 * (c.x1 - c.x0)) continue;
    const p = plats.find((q) => Math.abs(q.y - c.y1) < 8 && (Math.abs(q.x0 - c.x1) < 10 || Math.abs(q.x1 - c.x0) < 10));
    if (!p) continue;
    const right = Math.abs(p.x0 - c.x1) < 10, land = Math.min(16, (c.x1 - c.x0) * 0.25);
    c.stair = right ? 1 : -1;
    W.ramps.push(right ? { x0: c.x0, x1: c.x1 - land, y0: c.y0, y1: c.y1, gate: true, z: c.z }
      : { x0: c.x0 + land, x1: c.x1, y0: c.y1, y1: c.y0, gate: true, z: c.z });
    W.ledges.push(right ? { x0: c.x1 - land, x1: c.x1 + 1, y: c.y1, z: c.z, kind: 'landing' } : { x0: c.x0 - 1, x1: c.x0 + land, y: c.y1, z: c.z, kind: 'landing' });
  }
  return W;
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
 * @param {{dropThrough?: boolean, stepUp?: number, wasGrounded?: boolean, stairs?: boolean}} [o]  stepUp: how high a
 *        step the box climbs without jumping (default 6 px; a kerb); wasGrounded: snap down onto ramps / steps going
 *        down; stairs: the gated ramps (fire-escape stairs) count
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
      if (r.gate && !o.stairs) continue;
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

/** Is the rectangle clear of every solid? */
export function isFree(W, x0, x1, y0, y1) {
  for (const s of W.solids) if (overlaps(x0, x1, s.x0, s.x1) && overlaps(y0, y1, s.y0, s.y1)) return false;
  return true;
}

/**
 * The solid wall the box touches on side dir (+1 right, -1 left): its face is within `gap` px of the box side and
 * it covers at least half the box's height. Returns the solid or null. (The ends of the plane are not walls.)
 */
export function touchWall(W, b, dir, gap = 1.5) {
  const edge = b.x + dir * b.w / 2;
  for (const s of W.solids) {
    const d = dir > 0 ? s.x0 - edge : edge - s.x1;
    if (d < -1 || d > gap) continue;
    if (Math.min(b.y + b.h, s.y1) - Math.max(b.y, s.y0) >= b.h * 0.5) return s;
  }
  return null;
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
