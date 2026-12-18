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
// Going into a shop, what stands in front of its OPENING (the stall on the pavement, a post) clears as well: the
// room is what the shot is about. Inside, the room's own cards in front of the player clear only where they hide
// the HEAD (a tall display panel does, a counter or a row of stools does not).
//
//   const occ = createOccluders(engine);   every step: occ.update(dt, player, planeZ, cameraPose, opening)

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
  const skip = (L) => L.name === 'facade' || L.name === 'player' || L.name === 'shots';
  const isRoom = (L) => !!(L.name && L.name.startsWith('room:'));
  const head = { x0: 0, x1: 0, y0: 0, y1: 0 };
  const box = { x0: 0, x1: 0, y0: 0, y1: 0 }, area = { x0: 0, x1: 0, y0: 0, y1: 0, on: false };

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
    const X0 = x0 - cx, X1 = x1 - cx, Y0 = y0 - cy, Y1 = y1 - cy;
    if (isRoom(L)) return X1 > head.x0 && X0 < head.x1 && Y1 > head.y0 && Y0 < head.y1;
    if (X1 > box.x0 && X0 < box.x1 && Y1 > box.y0 && Y0 < box.y1) return true;
    return area.on && X1 > area.x0 && X0 < area.x1 && Y1 > area.y0 && Y0 < area.y1;
  }

  return {
    tune: T,
    /**
     * @param {number} dt @param {Object} p  the player @param {number} planeZ  depth of the player's plane
     * @param {{x:number, y:number, shiftY:number}} [cam]  the camera of this step (default engine.camera)
     * @param {{x0:number, x1:number, y0:number, y1:number, z:number}} [opening]  a shop opening to keep clear too
     */
    update(dt, p, planeZ, cam = engine.camera, opening = null) {
      area.on = !!opening;
      if (opening) {
        const po = CAM_D / (CAM_D + opening.z);
        area.x0 = (opening.x0 - cam.x) * po; area.x1 = (opening.x1 - cam.x) * po;
        area.y0 = (opening.y0 - cam.y) * po - cam.shiftY; area.y1 = (opening.y1 - cam.y) * po - cam.shiftY;
      }
      const pz = CAM_D / (CAM_D + planeZ);
      const h = p.h || 68;
      box.x0 = (p.x - 16 - T.pad - cam.x) * pz; box.x1 = (p.x + 16 + T.pad - cam.x) * pz;
      box.y0 = (p.y + 8 - cam.y) * pz - cam.shiftY; box.y1 = (p.y + h + T.pad - cam.y) * pz - cam.shiftY;
      head.x0 = (p.x - 8 - cam.x) * pz; head.x1 = (p.x + 8 - cam.x) * pz;
      head.y0 = (p.y + h - 16 - cam.y) * pz - cam.shiftY; head.y1 = (p.y + h - 4 - cam.y) * pz - cam.shiftY;
      const kin = approach(dt, T.fadeIn), kout = approach(dt, T.fadeOut);
      const now = new Set();
      for (const L of engine.scene.layers) {
        if (L.z >= Math.max(planeZ, opening ? opening.z : -1e9) - 2 || !L.visible || skip(L)) continue;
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
