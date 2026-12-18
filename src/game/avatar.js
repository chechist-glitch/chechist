// AZAHAR game - the player's PUPPET on the engine: the eight flat layers of src/art/player as eight sprites of
// one texture on a layer of its own (they batch into one draw call), driven by the controller's state.
//
// The puppet layer lives at the depth of the plane the player walks on: z = 0 on the street, deeper inside a shop
// (rooms.js moves it; the perspective shrinks the character by itself). Positions are world px of that plane.
//
// Render interpolation: update() (every simulation step) decides the frame and where the puppet IS; place(alpha)
// (every drawn frame) puts the sprites between where it was one step ago (snapshot()) and where it is now.
//
// FREE AIM (aim.js): while the arms are up and the player has an aim angle (player.aimLocal, up +, relative to the
// facing), the aiming arms and the gun turn about the SHOULDER to point at the sight; muzzle() follows them.

import { makePlayerSheet, AIM_PARTS } from '../art/player/character.js';
import { CAM_D } from '../constants.js';

/**
 * @param {Object} engine
 * @param {Object} [o]  { z = 0, sheet (makePlayerSheet(), shared) }
 */
export function createAvatar(engine, o = {}) {
  const sheet = o.sheet || makePlayerSheet();
  const tex = engine.createTexture(sheet.sd);
  const layer = engine.scene.addLayer({ name: 'player', z: o.z || 0, lit: true });
  const sprites = sheet.parts.map((part, k) => layer.add(tex, { dz: sheet.dz[part], order: k, caster: 0 }));
  // a soft fill that follows the character (cinema "eye light"): cool, no shadow, small radius - it lifts the
  // silhouette off the busy street without flattening the neon lighting
  const fill = engine.scene.addLight({ type: 'point', color: [0.62, 0.74, 1.0], intensity: o.fill === undefined ? 0.75 : o.fill, radius: 95, size: 10, castShadow: false, rim: 1.6 });
  fill._noDim = true;
  const cur = { x: 0, y: 0, z: o.z || 0, aim: null }, prev = { ...cur };
  const aimIdx = sheet.parts.map((n, k) => (AIM_PARTS.includes(n) ? k : -1)).filter((k) => k >= 0);
  // the shoulder in feet space (facing right) of the current frame: the gun of the aiming pose sits 30.1 px along
  // the arm from it (character.js skeleton: wrist = shoulder + (15.5, -3.2), muzzle = wrist + (14.6, 2.3))
  const SH_TO_MUZZLE = sheet.shToMuzzle || [23.59, -0.71];   // shoulder to muzzle (src/art/player: the 58 px character)
  const shoulderLocal = () => { const m = sheet.muzzle(av.clip, av.frame, true); return [m[0] - SH_TO_MUZZLE[0], m[1] - SH_TO_MUZZLE[1]]; };
  const av = {
    fill,
    /** where the fill light sits: depth in front of the puppet's plane (world px; rooms.js brings it closer inside) */
    fillDz: -46,
    sheet, layer, sprites,
    /** current clip and frame (for the muzzle / head points) */
    clip: 'idle', frame: 0, aim: false,
    /** world z of the plane the puppet stands on */
    get z() { return cur.z; },
    set z(v) { cur.z = v; },
    /** extra uniform scale (1; the shop entrance uses perspective, not this) */
    scale: 1,
    /** Pick the frame for the controller state and place the sprites. @param {Object} p  player.js */
    update(p, t) {
      const C = sheet.clips;
      let clip = p.state, i = 0;
      // the moves the controller draws step by step (player.js p.anim: flips, holds, the mantle...)
      if (p.anim && C[p.anim.clip]) { clip = p.anim.clip; i = Math.max(0, Math.min(C[clip].n - 1, p.anim.frame | 0)); }
      else switch (clip) {
        case 'walk': case 'run': i = Math.floor(p.gait * C[clip].n) % C[clip].n; break;
        case 'jump': i = p.vy > 220 ? 0 : 1; break;
        case 'fall': i = Math.floor(p.stateTime * 8) % 2; break;
        case 'land': i = p.stateTime < 0.09 ? 0 : 1; break;
        case 'idle': case 'crouch': i = Math.floor(t * C[clip].fps) % C[clip].n; break;
        default: clip = 'idle';
      }
      av.clip = clip; av.frame = i; av.aim = p.aim < p.tune.aimHold && C[clip].aim !== false;
      cur.z += p.depth || 0;                                    // a facade being climbed takes the body deeper
      const flip = p.facing < 0;
      cur.x = p.x; cur.y = p.y; cur.facing = p.facing;
      cur.aim = av.aim && p.aimLocal !== null && p.aimLocal !== undefined ? p.aimLocal : null;
      for (let k = 0; k < sprites.length; k++) {
        const s = sprites[k];
        s.frame = sheet.frame(sheet.parts[k], clip, i, av.aim);
        s.flipX = flip;
        s.visible = av.visible !== false;
      }
      av.place(1);
    },
    /** Remember where the puppet is (call once at the start of every simulation step). */
    snapshot() { prev.x = cur.x; prev.y = cur.y; prev.z = cur.z; },
    /** Put the sprites between the last two steps (alpha 0 = one step ago, 1 = now). */
    place(alpha = 1) {
      const x = prev.x + (cur.x - prev.x) * alpha, y = prev.y + (cur.y - prev.y) * alpha;
      const z = prev.z + (cur.z - prev.z) * alpha;
      layer.z = z;
      const pz = CAM_D / (CAM_D + z);
      fill.x = x - (cur.facing || 1) * 20; fill.y = y + 45; fill.z = z + av.fillDz;
      for (const s of sprites) { s.x = x * pz; s.y = y * pz; s.scale = av.scale * pz; s.ax = undefined; s.ay = undefined; s.rot = 0; }   // world px of its plane
      // free aim: the arms and the gun turn about the shoulder (the sprite's anchor moved there)
      if (cur.aim !== null) {
        const sh = shoulderLocal(), f = cur.facing || 1;
        for (const k of aimIdx) {
          const s = sprites[k], fr = s.tex.frames ? s.tex.frames[s.frame] : null;
          if (!fr) continue;
          s.ax = (fr.ax || 0) + sh[0]; s.ay = (fr.ay || 0) + sh[1];
          s.x = (x + sh[0] * f * av.scale) * pz; s.y = (y + sh[1] * av.scale) * pz;
          s.rot = f > 0 ? cur.aim : -cur.aim;               // (the engine turns a sprite counterclockwise for +rot)
        }
      }
    },
    /** World point of the muzzle (plane coordinates) for the current frame. */
    muzzle(p) {
      const m = sheet.muzzle(av.clip, av.frame, true), a = p.aimLocal;
      if (a === null || a === undefined) return [p.x + m[0] * p.facing * av.scale, p.y + m[1] * av.scale];
      const sh = shoulderLocal(), c = Math.cos(a), s = Math.sin(a);
      const vx = SH_TO_MUZZLE[0], vy = SH_TO_MUZZLE[1];
      return [p.x + (sh[0] + c * vx - s * vy) * p.facing * av.scale, p.y + (sh[1] + s * vx + c * vy) * av.scale];
    },
    /** World point of the shoulder (the pivot of the free aim) for the current frame. */
    shoulder(p) {
      const sh = shoulderLocal();
      return [p.x + sh[0] * p.facing * av.scale, p.y + sh[1] * av.scale];
    },
    visible: true,
  };
  return av;
}
