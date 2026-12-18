// AZAHAR destruction - THE STREET: make an already built scene destructible (the night market of
// src/world/market.js, or anything placed with placePiece / the world atlas placer), and fit the system to it.
//
//   const destruct = createDestruct(engine, { autoUpdate: false, maxBodies: 1200 });   // after the scene is built
//   const reg = makeSceneDestructible(destruct, engine);   // { targets, kinds: { 'farola-cobra': 'prop', ... } }
//
// WHAT IS REGISTERED: every opaque slab of the lit layers between zMin and zMax (default -60 .. 60: the facades at
// 38.4, the props against them, the market plane, the kerb and the near kerb) whose bottom is below yMax (default
// 230 world px: about two storeys - the tower shafts, the skybridges and the high cables stay out of reach) and
// that is in reach along the street (xMin .. xMax). Nothing is analysed or copied now: a slab builds its cells on
// the first hit (or in idle time) and is edited in its atlas sheet when it is the only user of its frame there
// (else it copies its frame out on its first edit).
// NAMES: the materials and the behaviour come from the kit piece names. Slabs placed by the world atlas placer carry
// them as sprite.kitPiece (and sprite.kitGroup = the placed piece: its slabs share one life and its lights).
// GROUND: the debris land on the scene's ground planes (scene.grounds: the road at -6, the pavement, the floors).

import { parallax } from '../constants.js';
import { LIVING } from './materials.js';

/**
 * @param {Object} destruct  createDestruct(...)
 * @param {Object} engine
 * @param {{zMin?: number, zMax?: number, yMax?: number, xMin?: number, xMax?: number, skip?: RegExp, exclude?: Object[],
 *          ground?: boolean}} [o]  skip: layer names left out (default: foreground, far rows, the alley, the player and
 *          the shots; wires above reach are left out by yMax anyway); exclude: layers left out (the game's puppet:
 *          an animated sprite must never be copied out); ground: false keeps the destruct's own ground function
 * @returns {{targets: Object[], kinds: Object, layers: string[]}}
 */
export function makeSceneDestructible(destruct, engine, o = {}) {
  const scene = engine.scene;
  const zMin = o.zMin === undefined ? -60 : o.zMin, zMax = o.zMax === undefined ? 60 : o.zMax;
  const yMax = o.yMax === undefined ? 230 : o.yMax;
  const xMin = o.xMin === undefined ? -1e9 : o.xMin, xMax = o.xMax === undefined ? 1e9 : o.xMax;
  const skip = o.skip || /^(fg|far|row|wall|alley|shots|escombros|destruct|player|room:)/;
  const exclude = new Set(o.exclude || []);
  const groups = new Map();
  const out = { targets: [], kinds: {}, layers: [] };
  // who uses each frame of each texture: a slab that is the only user of its frame in an atlas sheet of the scene
  // is edited in place (no copy, no new texture, its batch stays whole)
  const users = new Map();
  for (const l of scene.layers) for (const s of l.sprites) {
    if (s._dead) continue;
    const m = users.get(s.tex) || new Map();
    users.set(s.tex, m);
    m.set(s.frame | 0, (m.get(s.frame | 0) || 0) + 1);
  }
  for (const layer of scene.layers.slice()) {
    if (!layer.lit || layer._debris || exclude.has(layer) || layer.z < zMin || layer.z > zMax || skip.test(layer.name)) continue;
    out.layers.push(layer.name);
    const p = parallax(layer.z);
    for (const s of layer.sprites.slice()) {
      if (s._dead || !s.visible || s.blend !== 'opaque' || s.holo) continue;
      const fr = s.tex._frames[Math.max(0, Math.min(s.tex._frames.length - 1, s.frame | 0))];
      const ay = s.ay === undefined ? fr.ay : s.ay, ax = s.ax === undefined ? fr.ax : s.ax;
      const k = s.scale || 1;
      const Y0 = (s.y - ay * k) / p;
      const xa = (s.x - ax * k) / p, xb = (s.x + (fr.w - ax) * k) / p;
      if (Y0 > yMax || Math.max(xa, xb) < xMin || Math.min(xa, xb) > xMax) continue;
      if (fr.w * fr.h < 24) continue;
      const name = s.kitPiece || (s.tex.data && s.tex.data.name) || layer.name;
      if (LIVING.test(name)) continue;   // (a cat on a crate is no slab)
      let group = null;
      if (s.kitGroup) {
        group = groups.get(s.kitGroup);
        if (!group) { group = { targets: [], lights: s.kitGroup.lights || [] }; groups.set(s.kitGroup, group); }
      }
      const inPlace = !!s.kitGroup && s.tex.w * s.tex.h >= 512 * 512 && users.get(s.tex).get(s.frame | 0) === 1;
      const t = destruct.register(s, { pieceName: name, group, inPlace });
      if (!t) continue;
      if (group) { group.targets.push(t); if (t.explosive && group.hp === undefined) group.hp = t.hp; }
      out.targets.push(t);
      out.kinds[name] = t.kind;
    }
  }
  if (o.ground !== false && scene.grounds && scene.grounds.length) destruct.ground = groundOfScene(scene);
  return out;
}

/**
 * The height of the scene's ground at (x, z) under height y: the highest ground plane over that point that is not
 * above y + 8 (the road at -6, the pavement and the floors at 0, a mezzanine, a skybridge for what falls on it);
 * below them all, the lowest. Without y: the street's level (the highest plane up to 60). 0 where there is none.
 * @param {Object} scene @returns {(x: number, z: number, y?: number) => number}
 */
export function groundOfScene(scene) {
  const gs = scene.grounds.filter((g) => g.visible !== false && g.lit !== false).map((g) => ({
    x0: Math.min(g.x0, g.x1), x1: Math.max(g.x0, g.x1), z0: Math.min(g.z0, g.z1), z1: Math.max(g.z0, g.z1), y: g.y || 0,
  }));
  return (x, z, at = 60) => {
    let y = -Infinity, low = Infinity;
    const top = at + 8;
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i];
      if (x < g.x0 || x > g.x1 || z < g.z0 || z > g.z1) continue;
      if (g.y <= top && g.y > y) y = g.y;
      if (g.y < low) low = g.y;
    }
    return y > -Infinity ? y : low < Infinity ? low : 0;
  };
}
