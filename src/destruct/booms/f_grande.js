// BOOM F - GRANDE (cinematográfica): a big ball of fat blocks with a SHORT stem and a small mushroom cap that rolls
// out (two vortices: up the middle, down the outside), a dust ring on the ground, debris and embers; then a wide
// charcoal cloud spreads over the street and covers the towers for a while before it thins out. Stronger light,
// stronger duck.
import { blastLight, smokingDebris, embers, wisps, dustRing, dir3 } from './common.js';

export const meta = { key: 'F', name: 'Grande', life: 4.0 };

export function boomF(kit, X, Y, Z, o = {}) {
  const rnd = kit.rnd, R = o.R || 70;
  const c = { x: X, y: Y + 40, z: Z };
  const left = { c: { x: X - R * 0.55, y: c.y }, w: 1.7 }, right = { c: { x: X + R * 0.55, y: c.y }, w: -1.7 };
  kit.task((t, dt) => {
    const y = Y + 40 + 95 * (1 - Math.exp(-t * 1.5));
    c.y = y; left.c.y = y; right.c.y = y;
    left.c.x = X - R * (0.55 + 0.25 * t); right.c.x = X + R * (0.55 + 0.25 * t);
    left.w *= Math.exp(-dt * 0.7); right.w *= Math.exp(-dt * 0.7);
  }, 4.2);
  const cloud = [];
  for (let i = 0; i < 64; i++) {
    const d = dir3(rnd, 0.6), f = 0.25 + 0.75 * Math.cbrt(rnd()), r = R * f, drag = 6;
    const a = 0.04 + 0.32 * (1 - f) + 0.08 * rnd();
    const ramp = f > 0.7 ? [['yellow', a * 0.5], ['orange', a + 0.12], ['red', a + 0.3], ['ember', a + 0.5], ['char', 99]]
      : [['core', a], ['cream', a + 0.12], ['yellow', a + 0.24], ['orange', a + 0.4], ['red', a + 0.58], ['ember', a + 0.74], ['char', 99]];
    const b = kit.block({ x: c.x + d[0] * 6, y: c.y + d[1] * 6, z: Z + d[2] * 12, vx: d[0] * r * drag, vy: d[1] * r * drag * 0.8, vz: d[2] * r * drag * 0.5,
      size: 16 + rnd() * 9, grow: [0.5, 1.5, 7], life: 3.0 + rnd() * 1.0, ramp, drag, swirl: d[0] < 0 ? left : right, shrink: 0.3 });
    if (b) cloud.push(b);
  }
  // the short stem: blocks rising from the ground into the ball for most of a second
  let acc = 0;
  kit.task((t, dt) => {
    if (t < 0.12 || t > 0.9) return;
    acc += dt * 40;
    while (acc >= 1) {
      acc -= 1;
      kit.block({ x: X + (rnd() - 0.5) * 18, y: Y + 6, z: Z + (rnd() - 0.5) * 10, vx: (rnd() - 0.5) * 10, vy: (c.y - Y) * 2.2, vz: 0, size: 9 + rnd() * 5,
        grow: [0.8, 1.4, 3], life: 0.9 + rnd() * 0.5, drag: 2.2, ramp: [['orange', 0.12], ['red', 0.3], ['ember', 0.45], ['char', 99]], shrink: 0.4 });
    }
  }, 1);
  // the cloud that covers the towers
  kit.after(0.7, () => {
    for (let i = 0; i < 30; i++) {
      const side = rnd() < 0.5 ? -1 : 1;
      const b = kit.block({ x: c.x + side * rnd() * R, y: c.y + (rnd() - 0.3) * 30, z: Z + 4 + rnd() * 20, vx: side * (30 + 60 * rnd()), vy: 10 + 25 * rnd(), vz: 0,
        size: 18 + rnd() * 10, grow: [0.6, 2.0, 1.2], life: 2.8 + rnd() * 1.2, drag: 0.7, buoy: 4, ramp: [['ember', 0.08], [rnd() < 0.5 ? 'char' : 'soot', 99]], shrink: 0.35 });
      if (b) cloud.push(b);
    }
  });
  dustRing(kit, X, Z, 36, { speed: 380 });
  blastLight(kit, X, Y, Z, { centre: c, flashI: 20, ballI: 6.5, ballLife: 2.4, ballDecay: 1.2, radius: 760, duck: 0.72, duckLife: 1.3, flashY: 30 });
  wisps(kit, cloud, 1.0, 3.8, 0.05, { cx: X });
  smokingDebris(kit, X, Y + 12, Z, 12, { speed: 380 });
  embers(kit, X, Y + 20, Z, 30, { speed: 420 });
  return { centre: c, shake: 0.55 };
}
