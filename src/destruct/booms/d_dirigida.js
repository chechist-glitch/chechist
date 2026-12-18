// BOOM D - DIRIGIDA: the blast comes out of the wall. A jet of fire blocks bursts from the facade into the street
// (towards the camera and to one side) for a third of a second, stops, cools and curls up as a charcoal cloud; a spray
// of glass blocks glittering as they fall and bounce, and fast sparks.
import { blastLight, smokingDebris, wisps } from './common.js';

export const meta = { key: 'D', name: 'Dirigida', life: 3.2 };

export function boomD(kit, X, Y, Z, o = {}) {
  const rnd = kit.rnd, side = o.side || 1;
  // from the wall (z ~ 30, at window height), into the street: +x (or -x) and towards the camera
  const ox = X, oy = Y + (o.h || 30), oz = o.wallZ || 30;
  const D = [0.62 * side, 0.1, -0.78];
  const head = { x: ox, y: oy, z: oz };
  const cloud = [];
  let acc = 0;
  kit.task((t, dt) => {
    if (t > 0.34) return;
    acc += dt * 230;
    while (acc >= 1) {
      acc -= 1;
      const sp = 340 + 220 * rnd(), j = 0.32;
      const d = [D[0] + (rnd() - 0.5) * j, D[1] + (rnd() - 0.5) * j * 1.4, D[2] + (rnd() - 0.5) * j];
      const a = 0.05 + 0.1 * rnd() + t * 0.3;
      const b = kit.block({ x: ox + (rnd() - 0.5) * 8, y: oy + (rnd() - 0.5) * 8, z: oz, vx: d[0] * sp, vy: d[1] * sp, vz: d[2] * sp,
        size: 9 + rnd() * 6, grow: [0.5, 1.7 + 0.4 * rnd(), 5], life: 2.2 + rnd() * 0.9, drag: 3.4, buoy: 14, shrink: 0.35,
        ramp: [['core', a], ['cream', a + 0.08], ['yellow', a + 0.16], ['orange', a + 0.3], ['red', a + 0.45], ['ember', a + 0.55], ['char', 99]] });
      if (b) cloud.push(b);
    }
  }, 0.36);
  // the head of the jet (the fire light follows it)
  kit.task((t) => { head.x = ox + D[0] * 120 * (1 - Math.exp(-t * 5)); head.y = oy + 10 + 30 * t; head.z = oz + D[2] * 110 * (1 - Math.exp(-t * 5)); }, 3);
  // glass: a spray of little blocks that glitter (their palette flickers) as they fall
  for (let i = 0; i < 56; i++) {
    const sp = 160 + 260 * rnd(), j = 0.9;
    const d = [D[0] + (rnd() - 0.5) * j, 0.35 + rnd() * 0.6, D[2] + (rnd() - 0.5) * j * 0.6];
    kit.block({ x: ox + (rnd() - 0.5) * 30, y: oy + (rnd() - 0.5) * 24, z: oz - 2, vx: d[0] * sp, vy: d[1] * sp, vz: d[2] * sp * 0.5,
      size: rnd() < 0.7 ? 3 : 5, life: 1.2 + rnd() * 1.2, grav: 620, drag: 0.3, floor: 0.25, steps: true, shrink: 0.1,
      flick: rnd() < 0.5 ? ['glass', 'glass', 'white', 'glass', 'stone'] : ['glass', 'stone', 'glass', 'glass'], snap: 0, emis: 0.8 });
  }
  // sparks: fast, small, hot
  for (let i = 0; i < 26; i++) {
    const sp = 420 + 300 * rnd(), d = [D[0] + (rnd() - 0.5) * 0.6, D[1] + rnd() * 0.5, D[2] + (rnd() - 0.5) * 0.6];
    kit.block({ x: ox, y: oy, z: oz - 2, vx: d[0] * sp, vy: d[1] * sp, vz: d[2] * sp, size: 3, life: 0.35 + 0.4 * rnd(), grav: 380, drag: 1.6, steps: true,
      ramp: [['core', 0.15], ['yellow', 0.3], ['orange', 9]], emis: 1.5, shrink: 0.2,
      trail: { every: 0.02, fn: (b) => kit.block({ x: b.x, y: b.y, z: b.z, size: 2.6, life: 0.12, ramp: [['yellow', 0.05], ['orange', 9]], steps: true, shrink: 0.5 }) } });
  }
  blastLight(kit, ox + D[0] * 30, oy - 30, oz + D[2] * 30, { centre: head, ballLife: 1.6, flashY: 30, flashZ: 0 });
  wisps(kit, cloud, 0.9, 3, 0.07, { cx: head.x, wind: 8 * side });
  smokingDebris(kit, ox, oy, oz - 4, 6, { speed: 320, vx: 120 * side, a0: 0.2, a1: 0.7, vz: 120 });
  return { centre: head, shake: 0.26 };
}
