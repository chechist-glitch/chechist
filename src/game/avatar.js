// AZAHAR game - the player's PUPPET on the engine: the eight flat layers of src/art/player as eight sprites of
// one texture on a layer of its own (they batch into one draw call), driven by the controller's state.
//
// The puppet layer lives at the depth of the plane the player walks on: z = 0 on the street, deeper inside a shop
// (rooms.js moves it; the perspective shrinks the character by itself). Positions are world px of that plane.

import { makePlayerSheet } from '../art/player/character.js';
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
  const av = {
    fill,
    sheet, layer, sprites,
    /** current clip and frame (for the muzzle / head points) */
    clip: 'idle', frame: 0, aim: false,
    /** world z of the plane the puppet stands on */
    get z() { return layer.z; },
    set z(v) { layer.z = v; },
    /** extra uniform scale (1; the shop entrance uses perspective, not this) */
    scale: 1,
    /** Pick the frame for the controller state and place the sprites. @param {Object} p  player.js */
    update(p, t) {
      const C = sheet.clips;
      let clip = p.state, i = 0;
      switch (clip) {
        case 'walk': case 'run': i = Math.floor(p.gait * C[clip].n) % C[clip].n; break;
        case 'jump': i = p.vy > 220 ? 0 : 1; break;
        case 'fall': i = Math.floor(p.stateTime * 8) % 2; break;
        case 'land': i = p.stateTime < 0.09 ? 0 : 1; break;
        case 'idle': case 'crouch': i = Math.floor(t * C[clip].fps) % C[clip].n; break;
        default: clip = 'idle';
      }
      av.clip = clip; av.frame = i; av.aim = p.aim < p.tune.aimHold;
      const pz = CAM_D / (CAM_D + layer.z);
      const flip = p.facing < 0;
      fill.x = p.x - p.facing * 26; fill.y = p.y + 58; fill.z = layer.z - 46;
      for (let k = 0; k < sprites.length; k++) {
        const s = sprites[k];
        s.frame = sheet.frame(sheet.parts[k], clip, i, av.aim);
        s.x = p.x * pz; s.y = p.y * pz;
        s.flipX = flip;
        s.scale = av.scale * pz;               // world px of its plane: the perspective shrinks it
        s.visible = av.visible !== false;
      }
    },
    /** World point of the muzzle (plane coordinates) for the current frame. */
    muzzle(p) {
      const m = sheet.muzzle(av.clip, av.frame, true);
      return [p.x + m[0] * p.facing * av.scale, p.y + m[1] * av.scale];
    },
    visible: true,
  };
  return av;
}
