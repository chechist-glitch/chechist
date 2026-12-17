// AZAHAR engine - camera: the frozen projection contract (see src/constants.js) in one place.
//
//   The camera sits at (cam.x, cam.y, -CAM_D), looks along +Z and never rotates.
//   p(z) = CAM_D / (CAM_D + z)
//   frame coordinates (reference px, origin at the frame centre, +y up):
//       fx = (X - cam.x) * p(Z)          fy = (Y - cam.y) * p(Z) - cam.shiftY
//   viewH = VIEW_H / cam.zoom, viewW = viewH * cam.aspect, ndc = (fx / (viewW / 2), fy / (viewH / 2)).

import { CAM_D, VIEW_H, EYE_Y, SHIFT_Y } from '../constants.js';

/**
 * @typedef {Object} Camera
 * @property {number} x       world X of the eye (the frame centre looks at this X on every plane)
 * @property {number} y       eye height = horizon height in world px (default EYE_Y)
 * @property {number} zoom    pure magnification (1 = the frame is VIEW_H reference px tall)
 * @property {number} shiftY  lens shift in reference px (default SHIFT_Y = -70: frame centre 70 px below the horizon)
 * @property {number} aspect  frame width / height; written by engine.resize
 * @property {number} pitch   CINE LENS (lens.js): radians, + = the camera looks up (verticals converge upwards)
 * @property {number} yaw     radians, + = the camera looks to the right (turn about the vertical axis; with a
 *                            sideways move of x it makes an exact orbit, see lens.js)
 * @property {number} roll    radians, + = the world appears turned clockwise (dutch angle)
 * @property {number} fisheye barrel distortion: the corners are pulled in by this fraction (0 = none, 0.1 subtle,
 *                            0.25 strong). The three are applied to the finished picture, exactly (see lens.js);
 *                            worldToFrame / frameToWorld below ignore them (they describe the unturned camera)
 */

/** @returns {Camera} */
export function createCamera() {
  return { x: 0, y: EYE_Y, zoom: 1, shiftY: SHIFT_Y, aspect: 16 / 9, pitch: 0, yaw: 0, roll: 0, fisheye: 0 };
}

/** Height of the frame in reference px. @param {Camera} cam */
export const viewHeight = (cam) => VIEW_H / Math.max(cam.zoom, 1e-4);
/** Width of the frame in reference px. @param {Camera} cam */
export const viewWidth = (cam) => viewHeight(cam) * cam.aspect;

/**
 * World point -> frame coordinates (reference px, centre origin, +y up). Returns p(Z) (<= 0 means behind the camera).
 * @param {Camera} cam
 * @param {number} X @param {number} Y @param {number} Z
 * @param {{x:number, y:number}} out
 * @returns {number} the perspective scale p(Z)
 */
export function worldToFrame(cam, X, Y, Z, out) {
  const w = CAM_D + Z;
  const p = w > 1e-3 ? CAM_D / w : 0;
  out.x = (X - cam.x) * p;
  out.y = (Y - cam.y) * p - cam.shiftY;
  return p;
}

/**
 * Frame coordinates -> world XY on the plane of depth Z.
 * @param {Camera} cam
 * @param {number} fx @param {number} fy  frame coordinates (reference px, centre origin, +y up)
 * @param {number} Z
 * @param {{x:number, y:number}} out
 */
export function frameToWorld(cam, fx, fy, Z, out) {
  const w = (CAM_D + Z) / CAM_D;
  out.x = cam.x + fx * w;
  out.y = cam.y + (fy + cam.shiftY) * w;
  return out;
}
