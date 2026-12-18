// BOOM C - DESINTEGRACIÓN EN ESCALONES: stop motion. Everything moves on ticks of 1/12 s and on whole pixels; the
// blocks do not scale, they STEP DOWN through the sizes of the sheet (24 -> 19 -> 15 -> 12 -> 9 -> 7 -> 5 -> 3) as
// they cool through the palette, and a hot block that dies breaks into smaller ones. Square embers drop in steps.
// The light of the fireball steps with it.
import { blastLight, embers } from './common.js';

export const meta = { key: 'C', name: 'Escalones', life: 3.0 };

const TICK = 1 / 12;

export function boomC(kit, X, Y, Z, o = {}) {
  const rnd = kit.rnd, R = o.R || 44;
  const c = { x: X, y: Y + 30, z: Z };
  const piece = (x, y, z, vx, vy, size, life, hot, gen) => kit.block({ x, y, z, vx, vy, vz: 0, size, life, drag: 5, buoy: gen ? 10 : 4, snap: TICK, steps: true,
    grow: [1, 0.2, 1.4 / life], shrink: 0,
    ramp: hot ? [['core', 0.1], ['cream', 0.2], ['yellow', 0.35], ['orange', 0.55], ['red', 0.8], ['ember', 1.0], ['char', 99]]
      : [['orange', 0.1], ['red', 0.3], ['ember', 0.5], ['char', 99]],
    onDie: gen < 1 && size > 12 ? (b) => { for (let k = 0; k < 3; k++) piece(b.x, b.y, b.z, (rnd() - 0.5) * 60, 20 + 30 * rnd(), 9, 0.9 + 0.5 * rnd(), false, gen + 1); } : null });
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2, f = 0.2 + 0.8 * Math.sqrt(rnd()), r = R * f;
    const x = X + Math.round(Math.cos(a) * 4 / 6) * 6, y = c.y + Math.round(Math.sin(a) * 4 / 6) * 6;
    piece(x, y, Z + (rnd() - 0.5) * 12, Math.cos(a) * r * 5, Math.sin(a) * r * 5 * 0.85, f < 0.5 ? 24 : 19, 1.3 + rnd() * 0.9, f < 0.7, 0);
  }
  blastLight(kit, X, Y, Z, { centre: c, ballLife: 1.4, steps: TICK });
  embers(kit, X, Y + 14, Z, 22, { speed: 300, snap: TICK, trail: false });
  return { centre: c, shake: 0.28 };
}
