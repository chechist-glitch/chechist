// AZAHAR - MORE SHADOWS (a proposal, switched from the lab: src/dev/boom_lab_entry.js). The engine throws shadows by
// four CASTER PLANES (constants.js CASTER_Z: 0 the play plane, 1 the road, 2 the overhangs, 3 the back): a sprite with
// caster = i is drawn into channel i of the caster mask and the lights cast rays against those planes. Today almost
// nothing in the street is a caster (the player, the lamp posts, a few props and the parked cars): the people, the
// traffic, the animals, the stalls and most of the street furniture throw no shadow at all - which is why a blast
// (or a lamp) barely draws a shadow behind anything.
//
//   const sh = moreShadows(engine, { casters: true, lights: true });
//   sh.update()      // every frame (new people / cars appear): cheap, a pass over the sprites of a few dozen layers
//   sh.off()         // everything back as it was
//
// casters: every SMALL sprite (a frame under 200 x 160 texels: people, cars, animals, props, furniture, the voxel
//   blocks of a blast) on a lit layer of the street between the road and the facades becomes a caster on the plane
//   nearest its depth. Big slabs (facades, walls, grounds) are left alone: they would shadow themselves.
// lights: the street lamps and the shop lights near the camera cast shadows too (castShadow on the `n` strongest
//   point / spot lights in front of the play plane that do not already). Each one costs its shadow lookups over its
//   screen rectangle.
// The real fix for later (engine): give the people and the traffic their caster in Vida's spawners (people.js,
//   traffic.js, street.js: { caster: 0 } / { caster: 1 }), and make the lamp spots of market.js castShadow.

import { CASTER_Z } from '../../constants.js';

const planeOf = (z) => {
  if (z > 20 && z < 34) return 2;
  if (z <= -40) return 1;
  return 0;
};

export function moreShadows(engine, o = {}) {
  const scene = engine.scene;
  const changed = new Map();     // sprite -> previous caster
  const lit = new Set();         // lights we switched on
  const bigFrame = (s) => {
    const t = s.tex, f = t && t.frames && t.frames.length ? t.frames[Math.min(t.frames.length - 1, Math.max(0, s.frame | 0))] : t;
    const w = (f && f.w) || (t && t.w) || 0, h = (f && f.h) || (t && t.h) || 0;
    return w * (s.scale || 1) > 200 || h * (s.scale || 1) > 160;
  };
  const layers = () => scene.layers.filter((l) => l.lit && l.z > -110 && l.z < 34 && !/^(facade|back|ground|wall|sky)/.test(l.name));
  const sh = { on: true, casters: o.casters !== false, lights: !!o.lights, count: 0, lightCount: 0 };

  sh.update = () => {
    if (!sh.on) return;
    if (sh.casters) {
      for (const L of layers()) {
        const c = planeOf(L.z);
        for (const s of L.sprites) {
          if (s._dead || s.caster >= 0 || s.blend !== 'opaque' || changed.has(s)) continue;
          if (bigFrame(s)) continue;
          changed.set(s, s.caster);
          s.caster = c;
        }
      }
      sh.count = changed.size;
    }
    if (sh.lights && !sh._lightsDone) {
      sh._lightsDone = true;
      // lights IN FRONT of the people (street lamps on the kerb, lights over the road, the near pavement's shop lights):
      // only those can throw what stands on the pavement back onto the facades and the ground behind it
      const cand = scene.lights.filter((L) => !L.castShadow && L.enabled !== false && (L.type === 'spot' || L.type === 'point') && L.z < -4 && L.z > -260 && L.y < 260);
      const score = (L) => L.intensity * L.radius * (L.color[0] + L.color[1] + L.color[2]);
      cand.sort((a, b) => score(b) - score(a));
      for (const L of cand.slice(0, o.n || 14)) { L.castShadow = true; lit.add(L); }
      sh.lightCount = lit.size;
    }
  };
  sh.off = () => {
    sh.on = false;
    for (const [s, c] of changed) s.caster = c;
    changed.clear();
    for (const L of lit) L.castShadow = false;
    lit.clear();
  };
  sh.planes = CASTER_Z;
  return sh;
}
