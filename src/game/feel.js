// AZAHAR game - FEEL: the small things that make the controls read in the picture and in the hands. Pure reactions to
// what the player does; it changes nothing in the simulation.
//   STEPS    every footfall (the gait crosses a step) emits 'step' { x, y, z, run } on the bus (for sound and for the
//            street life) and, on the wet street, kicks up a few droplets; running splashes more.
//   SKID     turning round at speed scuffs a little spray from the feet.
//   JUMP     a puff at take-off; LAND: dust and spray that grow with the fall, and a rumble.
//   RUMBLE   the gamepad (input.rumble) on shots, landings and explosions.
// Particles are a few per event (engine particle system, atmos.js), lit by the street.
//
//   const feel = createFeel(engine, { bus, input });   every step: feel.update(dt, player, z, wet)

export const FEEL_TUNING = {
  stepDrops: 2, runDrops: 4,          // droplets per footfall (walk / run) on the wet street
  landDust: 5, landDrops: 7,          // at a hard landing (scaled by how hard)
  skidEvery: 0.045,                   // seconds between skid puffs
  rumbleShot: [0.05, 0.35, 50], rumbleLand: [0.5, 0.2, 110], rumbleExplode: [1, 0.6, 320],   // strong, weak, ms
};

/**
 * @param {Object} engine
 * @param {Object} o  { bus, input, tune }
 */
export function createFeel(engine, o) {
  const T = { ...FEEL_TUNING, ...(o.tune || {}) };
  const scene = engine.scene, bus = o.bus, input = o.input;
  let seed = 977, lastGait = 0, skidT = 0, z = 0, wet = true;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  function drops(x, y, n, spread, up) {
    for (let i = 0; i < n; i++) {
      scene.spawn({ x: x + (rnd() - 0.5) * 10, y: y + 1, z: z - 1.5, vx: (rnd() - 0.5) * spread, vy: up * (0.6 + 0.6 * rnd()),
        life: 0.25 + 0.2 * rnd(), size: [1, 0.7], color: [0.62, 0.7, 0.82], alpha: [0.75, 0], blend: 'alpha', lit: true,
        gravity: 900, drag: 1 });
    }
  }
  function dust(x, y, n, spread, k) {
    for (let i = 0; i < n; i++) {
      const s = rnd() < 0.5 ? -1 : 1;
      scene.spawn({ x: x + s * (3 + rnd() * 6), y: y + 2, z: z - 1, vx: s * spread * (0.5 + rnd()), vy: 8 + rnd() * 14,
        life: 0.45 + 0.35 * rnd(), size: [4 * k, 12 * k], color: [0.45, 0.48, 0.55], alpha: [0.36, 0], blend: 'alpha',
        shape: 'soft', lit: true, gravity: -12, drag: 3.5 });
    }
  }
  const rumble = (r) => input && input.rumble && input.rumble(r[0], r[1], r[2]);

  if (bus) {
    bus.on('jump', (e) => { dust(e.x, e.y, 2, 30, 0.7); if (wet) drops(e.x, e.y, 2, 80, 90); });
    bus.on('land', (e) => {
      const k = Math.max(0.25, e.k || 0);
      dust(e.x, e.y, Math.round(T.landDust * k) + 1, 60 * (0.5 + k), 0.8 + 0.5 * k);
      if (wet) drops(e.x, e.y, Math.round(T.landDrops * k) + 1, 160, 130 + 120 * k);
      if (k > 0.3) rumble([T.rumbleLand[0] * k, T.rumbleLand[1], T.rumbleLand[2]]);
    });
    bus.on('shoot', () => rumble(T.rumbleShot));
    bus.on('explode', () => rumble(T.rumbleExplode));
  }

  return {
    tune: T,
    /** one simulation step. @param {Object} p  the player @param {number} planeZ @param {boolean} isWet */
    update(dt, p, planeZ, isWet) {
      z = planeZ; wet = isWet;
      const sp = Math.abs(p.vx);
      // a footfall every half gait cycle (poses.js: one cycle = two steps)
      if (p.grounded && sp > 8) {
        const g = p.gait, prev = lastGait;
        const crossed = (prev < 0.5 && g >= 0.5) || g < prev;
        if (crossed) {
          const run = p.state === 'run';
          if (bus) bus.emit('step', { x: p.x, y: p.y, z, run });
          if (wet) drops(p.x - p.facing * 3, p.y, run ? T.runDrops : T.stepDrops, run ? 70 : 40, run ? 70 : 40);
        }
      }
      lastGait = p.gait;
      // skid: braking against the direction of motion at speed
      skidT -= dt;
      const braking = p.grounded && sp > p.tune.walk * 0.9 && (p.facing * p.vx < 0 || p.state === 'skid' || p.state === 'slide');
      if (braking && skidT <= 0) {
        skidT = T.skidEvery;
        dust(p.x + Math.sign(p.vx) * 6, p.y, 1, 40, 0.6);
        if (wet) drops(p.x, p.y, 2, 60, 50);
      }
    },
  };
}
