// AZAHAR engine - the CINE LENS: camera pitch (looking up / down), roll (dutch angle) and a fisheye-like barrel
// distortion, on top of the frozen projection of camera.js.
//
// WHY THIS IS EXACT AND NOT A FILTER. The scene is rendered by a camera that never rotates (every flat layer stays
// parallel to the image plane, which is what makes pixel volumes work). Turning a camera about its own centre does
// not change what it sees, only where each ray lands on the image: a pure rotation is a 2D projective map of the
// image (a homography), the same for every depth. So the renderer draws the usual unrotated view - a little larger
// than the screen, centred where the turned camera looks - and the last pass maps every screen pixel through
//   output pixel  ->  fit + barrel  ->  roll about the frame centre  ->  pitch homography  ->  yaw homography
//   ->  internal pixel.
// Facades are vertical planes; looked at from a low camera pitched up, their verticals converge upwards exactly as
// in a photograph. Parallax, lights, fog and reflections are untouched because they are computed before.
//
// UNITS. Frame coordinates are reference px at the gameplay plane (z = 0), origin at the frame centre, +y up. The
// focal length in those units is CAM_D. "Projective" coordinates are frame coordinates measured from the optical
// axis: P = (fx, fy + shiftY) (see camera.js). Output = what reaches the screen; internal = the rendered targets.
//
// Camera fields used (all live on engine.camera): pitch (radians, + = looking up), yaw (radians, + = looking to the
// right; turning about the vertical axis is the same exact homography as pitch, so a small yaw plus a sideways move
// of cam.x is an exact ORBIT of the flat layers around a point of the gameplay plane), roll (radians, + = the world
// appears turned clockwise), fisheye (0 = rectilinear, 0.1 = subtle, 0.25 = strong, 0.4 = extreme: the corners are
// pulled in by that fraction), shiftY (lens shift of the OUTPUT view, as before).

import { CAM_D } from '../constants.js';

const N_EDGE = 10;                        // boundary samples per edge used to bound the mapped region

/**
 * Map one output frame point through the lens. `L` = the solved lens (solveLens), `q` = output frame point.
 * @returns {boolean} false if the ray points behind the camera
 */
export function lensForward(L, qx, qy, out) {
  const b = L.fit * (1 + L.k2 * (qx * qx + qy * qy));
  const x1 = qx * b, y1 = qy * b;
  const x2 = L.cr * x1 - L.sr * y1, y2 = L.sr * x1 + L.cr * y1;
  const dy0 = y2 + L.shiftOut, dz0 = CAM_D;
  const dy = dy0 * L.cp + dz0 * L.sp, dz1 = -dy0 * L.sp + dz0 * L.cp;
  const dx = x2 * L.cy + dz1 * L.sy, dz = -x2 * L.sy + dz1 * L.cy;      // yaw (identity when yaw = 0)
  if (dz <= 1e-3) return false;
  out.x = CAM_D * dx / dz;                // projective coordinates of the unrotated camera
  out.y = CAM_D * dy / dz;
  return true;
}

/**
 * Inverse map: internal projective point (as returned by lensForward) -> output frame point.
 * @returns {boolean} false if the point is behind the turned camera
 */
export function lensInverse(L, px, py, out) {
  const dx1 = px * L.cy - CAM_D * L.sy, dz1 = px * L.sy + CAM_D * L.cy;   // undo the yaw
  if (dz1 <= 1e-3) return false;
  const dy = py * L.cp - dz1 * L.sp, dz = py * L.sp + dz1 * L.cp;
  if (dz <= 1e-3) return false;
  const x2 = CAM_D * dx1 / dz, y2 = CAM_D * dy / dz - L.shiftOut;
  const x1 = L.cr * x2 + L.sr * y2, y1 = -L.sr * x2 + L.cr * y2;
  // undo the barrel: q * fit * (1 + k2 |q|^2) = p1, solved for |q| by Newton on the radius
  const r1 = Math.hypot(x1, y1);
  if (r1 < 1e-9) { out.x = 0; out.y = 0; return true; }
  let r = r1 / L.fit;
  for (let i = 0; i < 8; i++) {
    const f = L.fit * r * (1 + L.k2 * r * r) - r1, df = L.fit * (1 + 3 * L.k2 * r * r);
    r -= f / df;
  }
  out.x = x1 * r / r1; out.y = y1 * r / r1;
  return true;
}

/**
 * Solve the lens of one frame: where to centre the internal view, how much margin it needs, the fit zoom.
 * @param {Object} cam       engine.camera (pitch, yaw, roll, fisheye, shiftY)
 * @param {number} halfW     output half width, frame units      @param {number} halfH  output half height
 * @param {number} availW    internal half width available        @param {number} availH internal half height
 * @param {Object} [L]       object to fill (reused per frame)
 * @returns {{on:boolean, fit:number, k2:number, cr:number, sr:number, cp:number, sp:number, cy:number, sy:number,
 *            shiftOut:number,
 *            shiftIn:number, needW:number, needH:number}}  needW / needH = internal half extents needed at fit 1
 */
export function solveLens(cam, halfW, halfH, availW, availH, L = {}) {
  const pitch = +cam.pitch || 0, roll = +cam.roll || 0, fish = Math.max(0, +cam.fisheye || 0), yaw = +cam.yaw || 0;
  L.on = pitch !== 0 || roll !== 0 || fish !== 0 || yaw !== 0;
  L.cp = Math.cos(pitch); L.sp = Math.sin(pitch);
  L.cy = Math.cos(yaw); L.sy = Math.sin(yaw);
  L.cr = Math.cos(roll); L.sr = Math.sin(roll);
  L.k2 = fish / (halfW * halfW + halfH * halfH);          // corners (|q| = half diagonal) move out by `fish`
  L.shiftOut = cam.shiftY;
  L.fit = 1;
  if (!L.on) {
    L.shiftIn = cam.shiftY; L.needW = halfW; L.needH = halfH;
    return L;
  }
  const t = { x: 0, y: 0 };
  const bound = () => {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let e = 0; e < 4; e++) {
      for (let i = 0; i <= N_EDGE; i++) {
        const u = i / N_EDGE * 2 - 1;
        const qx = e < 2 ? u * halfW : (e === 2 ? -halfW : halfW);
        const qy = e < 2 ? (e === 0 ? -halfH : halfH) : u * halfH;
        if (!lensForward(L, qx, qy, t)) continue;
        if (t.x < x0) x0 = t.x; if (t.x > x1) x1 = t.x;
        if (t.y < y0) y0 = t.y; if (t.y > y1) y1 = t.y;
      }
    }
    return { w: Math.max(-x0, x1), cy: (y0 + y1) / 2, h: (y1 - y0) / 2 };
  };
  let b = bound();
  L.needW = b.w; L.needH = b.h;
  // fit: shrink the sampled region until it lies inside the internal view (2 rounds: the map is nearly linear)
  for (let it = 0; it < 2; it++) {
    const s = Math.min(1, availW / b.w, availH / b.h);
    if (s >= 0.9999) break;
    L.fit *= s;
    b = bound();
  }
  L.shiftIn = b.cy;
  return L;
}
