// BOOM E - PLASMA (cyberpunk): magenta, cyan and violet blocks that flicker from one to the other on every tick, spin
// fast as they open, then are sucked back to the heart and pop in a white burst. Glitch bars (like a screen breaking:
// lines of dead pixels) flash round it; the smoke is cold, blue-grey, and sinks. Its light flickers magenta / cyan.
import { blastLight, wisps } from './common.js';

export const meta = { key: 'E', name: 'Plasma', life: 3.0 };

export function boomE(kit, X, Y, Z, o = {}) {
  const rnd = kit.rnd, R = o.R || 50;
  const c = { x: X, y: Y + 34, z: Z };
  const spin = { c, w: 4 };
  const orb = [];
  const cycles = [['magenta', 'cyan', 'violet', 'magenta', 'white'], ['cyan', 'violet', 'magenta', 'cyan'], ['violet', 'magenta', 'cyan', 'white', 'cyan']];
  for (let i = 0; i < 40; i++) {
    const a = rnd() * Math.PI * 2, f = 0.5 + 0.5 * rnd(), r = R * f;
    const b = kit.block({ x: c.x, y: c.y, z: Z + (rnd() - 0.5) * 16, vx: Math.cos(a) * r * 8, vy: Math.sin(a) * r * 8, vz: 0,
      size: 8 + rnd() * 8, grow: [0.4, 1.3, 8], life: 0.95 + rnd() * 0.08, drag: 8, swirl: spin, shrink: 0.12, flick: cycles[i % 3], snap: 0.05 + 0.03 * rnd(), emis: 1.1 });
    if (b) orb.push(b);
  }
  // the implosion: at 0.62 s everything is pulled back into the heart
  kit.task((t, dt) => { if (t < 0.62) return; spin.w = 9; for (const b of orb) { b.vx += (c.x - b.x) * 60 * dt; b.vy += (c.y - b.y) * 60 * dt; b.drag = 4; } }, 1.0);
  // the pop
  kit.after(0.96, () => {
    for (let i = 0; i < 22; i++) {
      const a = rnd() * Math.PI * 2, sp = 300 + 300 * rnd();
      kit.block({ x: c.x, y: c.y, z: Z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, size: 3 + rnd() * 3, life: 0.4 + 0.4 * rnd(), drag: 3, steps: true,
        flick: ['white', 'cyan', 'white', 'magenta'], snap: 0.04, emis: 1.4, shrink: 0.3 });
    }
    kit.light({ x: c.x, y: c.y, z: Z - 14, color: [0.75, 0.95, 1], intensity: 12, radius: 520, size: 2, castShadow: true, volumetric: 0.15 }, (t) => Math.pow(1 - t / 0.16, 2), 0.16);
    kit.duck((t) => 0.6 * Math.pow(Math.max(0, 1 - t / 0.7), 1.5), 0.7);
    const cold = [];
    for (let i = 0; i < 26; i++) {
      const a = rnd() * Math.PI * 2, r = 30 + 40 * rnd();
      const b = kit.block({ x: c.x, y: c.y, z: Z + (rnd() - 0.5) * 10, vx: Math.cos(a) * r * 3, vy: Math.sin(a) * r * 2, vz: 0, size: 10 + rnd() * 7,
        grow: [0.5, 1.6, 4], life: 1.6 + rnd() * 0.8, drag: 3, grav: 6, ramp: [['white', 0.04], ['cyan', 0.1], ['cold', 99]], shrink: 0.4 });
      if (b) cold.push(b);
    }
    wisps(kit, cold, 0.4, 2, 0.08, { pal: 'cold', cx: c.x });
  });
  // glitch bars round it, for the first second
  let acc = 0;
  kit.task((t, dt) => {
    acc += dt * (t < 0.2 ? 40 : 14);
    while (acc >= 1) {
      acc -= 1;
      kit.block({ x: X + (rnd() - 0.5) * 220, y: Y + 10 + rnd() * 110, z: Z - 6 - rnd() * 20, size: 1, life: 0.05 + 0.1 * rnd(), bar: kit.sheet.bar(rnd() < 0.5 ? 0 : 1, Math.floor(rnd() * 5)), emis: 1.2, shrink: 0 });
    }
  }, 1.05);
  // the light: a magenta flash, then two lights in antiphase, magenta and cyan, stuttering
  blastLight(kit, X, Y, Z, { flash: [1, 0.55, 0.95], ball: [1, 0.25, 0.85], centre: c, ballLife: 1.0, ballDecay: 1.2, duck: 0.7, duckLife: 0.9, embersLight: 0 });
  kit.light({ x: X, y: Y + 34, z: Z - 12, color: [0.2, 0.9, 1], intensity: 4, radius: 380, size: 5, castShadow: true, volumetric: 0.2 },
    (t) => (Math.floor(t * 14) % 2 ? 1 : 0.15) * Math.max(0, 1 - t / 1.0), 1.0);
  return { centre: c, shake: 0.22 };
}
