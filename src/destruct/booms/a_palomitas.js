// BOOM A - PALOMITAS: the closest to the owner's reference. A cluster of fat round blocks that pops out in a few
// staggered bursts (popcorn), swells fast and ROLLS OVER ITSELF (the whole cluster turns round its centre) instead of
// shooting up. White-yellow heart, a cream layer, orange and red at the rim; it cools block by block from the outside
// in, to a low cloud of charcoal blocks that hangs and sheds wisps. Smoking debris and square embers fly out.
import { blastLight, smokingDebris, embers, wisps, dir3 } from './common.js';

export const meta = { key: 'A', name: 'Palomitas', life: 3.6 };

export function boomA(kit, X, Y, Z, o = {}) {
  const rnd = kit.rnd, R = o.R || 56;
  const c = { x: X, y: Y + 30, z: Z };
  const spin = { c, w: (rnd() < 0.5 ? -1 : 1) * 1.5 };
  // the centre lifts a little and the roll slows as it cools
  kit.task((t, dt) => { c.y += 22 * Math.exp(-t * 1.6) * dt; spin.w *= Math.exp(-dt * 0.9); }, 4);
  const cloud = [];
  const pop = (n, delay, rMul) => kit.after(delay, () => {
    for (let i = 0; i < n; i++) {
      const d = dir3(rnd, 0.6), f = 0.25 + 0.75 * Math.cbrt(rnd()), r = R * f * rMul;
      const a = 0.04 + 0.42 * (1 - f) + 0.08 * rnd();                // the heart stays hot longer
      const ramp = f < 0.55
        ? [['core', a], ['cream', a + 0.12], ['yellow', a + 0.24], ['orange', a + 0.38], ['red', a + 0.52], ['ember', a + 0.64], ['char', 99]]
        : [['cream', a * 0.4], ['yellow', a], ['orange', a + 0.16], ['red', a + 0.32], ['ember', a + 0.44], ['char', 99]];
      const drag = 7;
      const b = kit.block({ x: c.x + d[0] * 4, y: c.y + d[1] * 4, z: Z + d[2] * 10, vx: d[0] * r * drag, vy: d[1] * r * drag * 0.85, vz: d[2] * r * drag * 0.6,
        size: (f < 0.55 ? 19 : 14) + rnd() * 7, grow: [0.5, 1.55 + 0.3 * rnd(), 9], life: 2.6 + rnd() * 1.0, ramp, drag, buoy: 5,
        swirl: spin, shrink: 0.3 });
      if (b) cloud.push(b);
    }
  });
  pop(30, 0, 1); pop(14, 0.07, 0.8); pop(10, 0.15, 1.1); pop(6, 0.24, 0.7);
  blastLight(kit, X, Y, Z, { centre: c, ballLife: 1.8 });
  wisps(kit, cloud, 0.9, 3.2, 0.06, { cx: X });
  smokingDebris(kit, X, Y + 10, Z, 8, { speed: 300 });
  embers(kit, X, Y + 14, Z, 20, { speed: 340 });
  return { centre: c, shake: 0.3 };
}
