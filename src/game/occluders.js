// AZAHAR game - OCCLUDERS: what stands between the camera and the player (bollards, bins, lamp posts, parked
// scooters, the foreground pillars and cables) turns see-through while it covers the player, and comes back when
// the player has gone by - the film trick that keeps the hero readable in a street full of things.
//
// The test is exact on screen: every flat layer is a plane parallel to the image, so a sprite covers the player when
// their rectangles overlap in frame coordinates (camera.js); the cine lens (lens.js) maps the finished picture as a
// whole and keeps overlaps as they are. Every street layer in front of the player's plane is looked at (inside a
// shop that includes the stalls and crates of the pavement); the facade (its wall in front of a room is the
// cutaway's business, rooms.js), the room's own cards and the player's layers are left alone.
//
//   const occ = createOccluders(engine);   every step: occ.update(dt, player, planeZ, cameraPose)

import { CAM_D } from '../constants.js';
import { approach } from './springs.js';

export const OCCLUDER_TUNING = {
  alpha: 0.3,          // alpha of a sprite while it covers the player
  fadeIn: 0.12,        // seconds (time constant) to turn see-through / to come back
  fadeOut: 0.25,
  pad: 6,              // px of margin around the player's box (world px of the player's plane)
  maxW: 900,           // sprites wider than this (frame px) are ground strips or skies: never faded
};

/** @param {Object} engine @param {Object} [o]  { tune } */
export function createOccluders(engine, o = {}) {
  const T = { ...OCCLUDER_TUNING, ...(o.tune || {}) };
  const faded = new Set();
  const skip = (L) => L.name === 'facade' || L.name === 'player' || L.name === 'shots' || (L.name && L.name.startsWith('room:'));
  const box = { x0: 0, x1: 0, y0: 0, y1: 0 };

  /** frame rectangle of a sprite (frame coordinates, reference px; camera.js) */
  function covers(s, L, cam) {
    const tex = s.tex;
    const fr = tex.frames ? tex.frames[s.frame] || tex.frames[0] : null;
    const w = fr ? fr.w : tex.w, h = fr ? fr.h : tex.h;
    const ax = s.ax === undefined ? (fr && fr.ax) || 0 : s.ax, ay = s.ay === undefined ? (fr && fr.ay) || 0 : s.ay;
    const k = s.scale, pl = CAM_D / (CAM_D + L.z);
    if (w * k > T.maxW) return false;
    const cx = cam.x * pl, cy = cam.y * pl + cam.shiftY;
    const x0 = s.flipX ? s.x - (w - ax) * k : s.x - ax * k, x1 = x0 + w * k;
    const y0 = s.y - ay * k, y1 = y0 + h * k;
    return x1 - cx > box.x0 && x0 - cx < box.x1 && y1 - cy > box.y0 && y0 - cy < box.y1;
  }

  return {
    tune: T,
    /**
     * @param {number} dt @param {Object} p  the player @param {number} planeZ  depth of the player's plane
     * @param {{x:number, y:number, shiftY:number}} [cam]  the camera of this step (default engine.camera)
     */
    update(dt, p, planeZ, cam = engine.camera) {
      const pz = CAM_D / (CAM_D + planeZ);
      const h = p.h || 68;
      box.x0 = (p.x - 16 - T.pad - cam.x) * pz; box.x1 = (p.x + 16 + T.pad - cam.x) * pz;
      box.y0 = (p.y + 8 - cam.y) * pz - cam.shiftY; box.y1 = (p.y + h + T.pad - cam.y) * pz - cam.shiftY;
      const kin = approach(dt, T.fadeIn), kout = approach(dt, T.fadeOut);
      const now = new Set();
      for (const L of engine.scene.layers) {
        if (L.z >= planeZ - 2 || !L.visible || skip(L)) continue;
        for (const s of L.sprites) {
          if (!s.visible || s._dead || !covers(s, L, cam)) continue;
          if (s._occA === undefined) s._occA = s.alpha;
          now.add(s);
          faded.add(s);
        }
      }
      for (const s of faded) {
        const target = now.has(s) ? Math.min(s._occA, T.alpha) : s._occA;
        s.alpha += (target - s.alpha) * (now.has(s) ? kin : kout);
        if (!now.has(s) && Math.abs(s.alpha - s._occA) < 0.01) { s.alpha = s._occA; delete s._occA; faded.delete(s); }
      }
    },
  };
}
