// AZAHAR destruction - the PHYSICAL explosion proposals (second round): the same blast machinery for all - voxel
// bodies (voxels.js) moved by the force field (src/engine/forces.js) - and what changes between them is the PHYSICS:
// big or small voxels, heavy or light, more fire or more smoke, a strong or a weak shock wave, wind or none, and a
// chain of blasts whose waves push each other's smoke. Every one carries the light of the first round (blastLight:
// flash, fireball light following the hot voxels, embers light, the duck of the rest of the scene).
//
//   PHYS[key].fn(ctx, X, Y, Z)   ctx = { kit, vox, forces, game }   ->  { shake }
//   PHYS[key].wind               the wind it is shown with ({ x, gust, turb }, world px / s)

import { blastLight } from './common.js';

/**
 * One blast. p: fire (number of fire voxels), fs (their size), smoke, ss, debris, ds, sparks, speed (px/s of the
 * burst), R (radius of the fireball, for the light and the gas), wave (strength of the shock wave, px/s of air),
 * reach (px), dust (dust lifted per second of front), flow (the hot gas pushing out), heat (0..1 of the fire),
 * smoking (share of debris trailing smoke), light (blastLight options)
 */
export function blast(ctx, X, Y, Z, p) {
  const { kit, vox, forces } = ctx, rnd = kit.rnd;
  const group = { x: X, y: Y + (p.R || 40) * 0.5, z: Z };
  // DEPTH: the blast fills several layers of the street at once (sphere squashed only a little in z), so its voxels
  // stand in front of and behind the people, the cars and the lamp posts, and fly towards the camera and away
  const D = p.depth === undefined ? 1.1 : p.depth;
  const sphere = (sz = 0.5) => { const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u); return [s * Math.cos(a), u, s * Math.sin(a) * sz]; };
  const cy = Y + (p.lift0 === undefined ? 14 : p.lift0);
  for (let i = 0; i < (p.fire || 0); i++) {
    const d = sphere(D), f = Math.cbrt(rnd()), sp = p.speed * (0.25 + 0.75 * f);
    vox.add({ type: 'fire', x: X + d[0] * 5, y: cy + d[1] * 5, z: Z + d[2] * 8, vx: d[0] * sp, vy: d[1] * sp * 0.85 + 30, vz: d[2] * sp,
      size: (p.fs || 8) * (0.65 + 0.7 * rnd()), T: (p.heat || 1) * (0.78 + 0.22 * (1 - f)), group });
  }
  // smoke: what was already burnt in the blast, thrown out with it a moment later
  if (p.smoke) kit.task((t, dt) => {
    const n = Math.round(p.smoke * dt / 0.3 * (t < 0.3 ? 1 : 0));
    for (let i = 0; i < n; i++) {
      const d = sphere(D), sp = p.speed * (0.15 + 0.45 * rnd());
      vox.add({ type: 'smoke', x: X + d[0] * (p.R || 40) * 0.3, y: cy + 8 + d[1] * (p.R || 40) * 0.3, z: Z + d[2] * 14, vx: d[0] * sp, vy: d[1] * sp * 0.6 + 20, vz: d[2] * sp * 0.8,
        size: (p.ss || 10) * (0.7 + 0.6 * rnd()), T: 0.35 + 0.2 * rnd(), grow: 0.3 + 0.3 * rnd(), pal: rnd() < (p.soot || 0.4) ? 'soot' : 'char' });
    }
  }, 0.3);
  for (let i = 0; i < (p.debris || 0); i++) {
    const a = Math.PI * (0.08 + 0.84 * rnd()), sp = (p.debrisSpeed || 380) * (0.45 + 0.7 * rnd());
    vox.add({ type: 'debris', x: X + (rnd() - 0.5) * 10, y: Y + 6, z: Z - rnd() * 8, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: (rnd() - 0.62) * 260,
      size: (p.ds || 4) * (0.7 + 0.8 * rnd()), T: 0, pal: rnd() < 0.5 ? 'stone' : 'char', va: (rnd() - 0.5) * 18, smoking: rnd() < (p.smoking || 0.3) ? 26 : 0 });
  }
  for (let i = 0; i < (p.sparks || 0); i++) {
    const a = Math.PI * (0.05 + 0.9 * rnd()), sp = 300 + 380 * rnd();
    vox.add({ type: 'spark', x: X, y: cy, z: Z - rnd() * 6, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: -rnd() * 60, size: 3, T: 1 });
  }
  if (p.wave) forces.addWave({ x: X, y: Y + 4, z: Z, speed: p.waveSpeed || 1100, reach: p.reach || 300, strength: p.wave, width: p.width || 54, life: p.waveLife || 0.85, dust: p.dust === undefined ? 160 : p.dust });
  if (p.flow) forces.addFlow({ x: X, y: cy + 10, z: Z, strength: p.flow, radius: (p.R || 40) * 1.4, life: 1.4, rise: 0.15 });
  blastLight(kit, X, Y, Z, { centre: group, tempColor: true, ballSpec: 2.2, ballSize: 3, ...(p.light || {}) });
  return group;
}

export const PHYS = {
  // the first test: a medium blast in a STRONG SIDE WIND with gusts - the fire leans, the smoke streams away to the
  // right, the wave throws everything out first and the wind takes it back
  viento: {
    name: 'Viento lateral fuerte', wind: { x: 170, gust: 0.7, turb: 14 },
    fn: (ctx, X, Y, Z) => { blast(ctx, X, Y, Z, { fire: 260, fs: 8, smoke: 220, ss: 10, debris: 26, ds: 4, sparks: 40, speed: 300, R: 44, wave: 650, reach: 300, flow: 120 }); return { shake: 0.3 }; },
  },
  // big, heavy voxels and a weak wave, no wind: the fire is a few fat lumps that barely rise, the debris is big and
  // falls, bounces, rolls and stays; the smoke is thick and hangs low
  pesada: {
    name: 'Pesada', wind: { x: 0, gust: 0, turb: 5 },
    fn: (ctx, X, Y, Z) => { blast(ctx, X, Y, Z, { fire: 70, fs: 16, smoke: 60, ss: 18, debris: 40, ds: 8, debrisSpeed: 300, sparks: 10, speed: 240, R: 48, wave: 260, reach: 200, flow: 60, heat: 0.85, smoking: 0.5 }); return { shake: 0.35 }; },
  },
  // many small, light voxels and a strong wave, no wind: a cloud of fine grains thrown far by the wave, the smoke
  // spreads sideways and sinks slowly (no column)
  ligera: {
    name: 'Ligera', wind: { x: 0, gust: 0, turb: 8 },
    fn: (ctx, X, Y, Z) => { blast(ctx, X, Y, Z, { fire: 520, fs: 4.5, smoke: 420, ss: 6, debris: 12, ds: 3, sparks: 60, speed: 340, R: 44, wave: 900, reach: 360, dust: 260, flow: 180, soot: 0.3 }); return { shake: 0.3 }; },
  },
  // more fire than smoke: hot, it rises and burns out; a light breeze
  fuego: {
    name: 'Más fuego', wind: { x: 40, gust: 0.2, turb: 10 },
    fn: (ctx, X, Y, Z) => { blast(ctx, X, Y, Z, { fire: 420, fs: 9, smoke: 40, ss: 9, debris: 18, ds: 4, sparks: 90, speed: 320, R: 50, wave: 500, reach: 280, flow: 140, heat: 1, light: { ballLife: 2.2, ballDecay: 0.9 } }); return { shake: 0.3 }; },
  },
  // more smoke than fire: little flame, a lot of dark heavy smoke that hangs and is chased by gusts from the right
  humo: {
    name: 'Más humo', wind: { x: -90, gust: 1, turb: 16 },
    fn: (ctx, X, Y, Z) => { blast(ctx, X, Y, Z, { fire: 90, fs: 8, smoke: 520, ss: 13, debris: 20, ds: 4, sparks: 20, speed: 260, R: 46, wave: 450, reach: 260, flow: 110, heat: 0.8, soot: 0.7, smoking: 0.6, light: { ballLife: 1.1 } }); return { shake: 0.28 }; },
  },
  // a CHAIN: four blasts along the street, 0.45 s apart; each wave hits the smoke of the one before and throws it
  cadena: {
    name: 'Cadena', wind: { x: 25, gust: 0.2, turb: 8 },
    fn: (ctx, X, Y, Z) => {
      const step = [[-150, 0], [-50, 6], [50, -2], [150, 4]];
      step.forEach(([dx, dz], i) => ctx.kit.after(i * 0.45, () => {
        blast(ctx, X + dx, Y, Z + dz, { fire: 150, fs: 7, smoke: 150, ss: 10, debris: 12, ds: 4, sparks: 24, speed: 280, R: 38, wave: 800, reach: 280, flow: 110,
          light: { duck: i ? 0.45 : 0.7, embersLight: i === 3 ? 1 : 0 } });
        if (ctx.game && ctx.game.cameraHit) ctx.game.cameraHit({ shake: 0.18, zoom: 0.005 });
      }));
      return { shake: 0 };
    },
  },
};
