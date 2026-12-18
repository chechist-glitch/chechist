// BOOM B - CÚPULA BAJA: a half dome of blocks pressed against the ground, wide and low, that cools fast to a flat
// cloud of charcoal blocks spreading over the pavement. The pressure wave is a ring of dust blocks running out along
// the ground, and chunks of stone tumble and bounce away.
import { blastLight, smokingDebris, embers, wisps, dustRing } from './common.js';

export const meta = { key: 'B', name: 'Cúpula baja', life: 3.2 };

export function boomB(kit, X, Y, Z, o = {}) {
  const rnd = kit.rnd, R = o.R || 58;
  const c = { x: X, y: Y + 14, z: Z };
  const dome = [];
  for (let i = 0; i < 54; i++) {
    const a = rnd() * Math.PI * 2, e = Math.asin(rnd()) * 0.95;   // elevation: denser near the ground
    const d = [Math.cos(a) * Math.cos(e), Math.sin(e) * 0.72, Math.sin(a) * Math.cos(e) * 0.5];
    const f = 0.45 + 0.55 * rnd(), r = R * f, drag = 8;
    const a0 = 0.03 + 0.2 * (1 - f) + 0.05 * rnd();
    const ramp = [['core', a0], ['cream', a0 + 0.08], ['yellow', a0 + 0.16], ['orange', a0 + 0.27], ['red', a0 + 0.38], ['ember', a0 + 0.48], ['char', 99]];
    const b = kit.block({ x: X + d[0] * 6, y: Y + 6 + d[1] * 6, z: Z + d[2] * 8, vx: d[0] * r * drag, vy: d[1] * r * drag, vz: d[2] * r * drag,
      size: 12 + rnd() * 7, grow: [0.6, 1.5, 10], life: 2.3 + rnd() * 0.9, ramp, drag, grav: 6, shrink: 0.35 });
    if (b) dome.push(b);
  }
  // after the burst the dome slumps and spreads: a flat cloud over the pavement
  kit.task((t, dt) => { if (t < 0.5) return; for (const b of dome) { b.vx += Math.sign(b.x - X) * 9 * dt; b.vy -= 3 * dt; } }, 3);
  dustRing(kit, X, Z, 30, { speed: 320 });
  // stone chunks, low and bouncing
  for (let i = 0; i < 14; i++) {
    const a = Math.PI * (rnd() < 0.5 ? 0.08 + 0.25 * rnd() : 0.67 + 0.25 * rnd()), sp = 170 + 160 * rnd();
    kit.block({ x: X, y: Y + 6, z: Z - rnd() * 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: -30 * rnd(), size: 4 + rnd() * 4, life: 2.6,
      ramp: [['stone', 9]], grav: 600, floor: 0.4, rot: rnd() * 6, va: (rnd() - 0.5) * 14, steps: true, shrink: 0.08 });
  }
  blastLight(kit, X, Y, Z, { centre: c, ballLife: 1.1, ballDecay: 2.4, flashY: 12 });
  wisps(kit, dome, 1.0, 2.8, 0.09, { cx: X });
  smokingDebris(kit, X, Y + 8, Z, 5, { speed: 260, a0: 0.2, a1: 0.8 });
  embers(kit, X, Y + 8, Z, 14, { speed: 300, a0: 0.1, a1: 0.9 });
  return { centre: c, shake: 0.35 };
}
