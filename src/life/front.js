// AZAHAR life - the LIGHT of the near pavement (the one on the camera's side of the road, out of the frame). The
// things on it are the ground session's (src/world, src/art/street); this module only lights them and the street:
//
//   shops        ZONES of light out of shops that are never seen: a warm bar door, the cyan of a convenience store,
//                the magenta of a sign, the green of a pharmacy cross, a lit doorway... spots near the lens aimed into
//                the street and down, so each throws a pool on the near pavement and colours the fronts of what stands
//                there - with dark gaps between the pools (claroscuro, never a flat fill). The magenta ones breathe
//                (a neon), one flickers (a tired tube).
//   glow         the street's own glow behind those things (the shopfronts across the road, bounced): faint lights over
//                the road that light their cut edges from behind (the rim of shaders/gbuffer.js)
// Every light goes through the life light budget and the look's reach (atmos.js POST_DEFAULTS).
//
//   installFront(engine, info, opts) -> { set(on), stats(), layers }

const ZONES = [
  // X (world), tone, kind: 'door' a lit doorway low and close, 'sign' a sign up high, 'window' a shop window
  [-160, 'warm', 'window'], [250, 'cyan', 'window'], [610, 'magenta', 'sign'], [930, 'warm', 'door'], [1360, 'green', 'sign'],
  [1720, 'cyan', 'window'], [2080, 'magenta', 'sign'], [2470, 'warm', 'door'], [2820, 'green', 'window'],
];
const TONE = { warm: [1.0, 0.62, 0.32], cyan: [0.35, 0.85, 1.0], magenta: [1.0, 0.3, 0.78], green: [0.4, 1.0, 0.55] };

export function installFront(engine, info, opts = {}) {
  const scene = engine.scene;
  const budget = opts.budget || { add: (l) => l, want: (l, on) => { l.enabled = on; } };
  const lights = [], updates = [];
  let enabled = true;

  // ---- the shops of the near pavement: their light comes from behind the camera, into the street and down
  ZONES.forEach(([X, tone, kind], k) => {
    const o = kind === 'door' ? { y: 34, z: -300, dirY: -0.5, angle: 0.62, intensity: 1.5, radius: 260 }
      : kind === 'sign' ? { y: 150, z: -320, dirY: -0.62, angle: 0.5, intensity: 1.7, radius: 340 }
        : { y: 70, z: -330, dirY: -0.38, angle: 0.58, intensity: 1.3, radius: 300 };
    const d = Math.hypot(o.dirY, 1);
    const l = budget.add(scene.addLight({ type: 'spot', x: X, y: o.y, z: o.z, dirX: 0, dirY: o.dirY / d, dirZ: 1 / d, angle: o.angle, softness: 0.75,
      color: TONE[tone], intensity: o.intensity, radius: o.radius, size: kind === 'door' ? 30 : 50, castShadow: false }), 1.0);
    lights.push(l);
    const i0 = o.intensity, ph = k * 1.7;
    if (tone === 'magenta') updates.push((t) => { l.intensity = i0 * (0.85 + 0.15 * Math.sin(t * 1.3 + ph)); });        // a neon breathing
    if (k === 4) updates.push((t) => { const f = Math.sin(t * 23) * Math.sin(t * 7.1 + 1.3); l.intensity = f > 0.93 ? i0 * 0.25 : i0; });   // a tired tube
  });

  // ---- the street's glow behind the things of the near pavement: their faces stay dark, their edges light up
  for (let X = -200, k = 0; X < 2800; X += 460, k++) {
    lights.push(budget.add(scene.addLight({ x: X, y: 70, z: -86, color: [[1.0, 0.55, 0.85], [0.55, 0.8, 1.0], [1.0, 0.75, 0.45]][k % 3], intensity: 0.4,
      radius: 300, size: 80, castShadow: false }), 0.7));
  }

  let cpuMs = 0;
  scene.onUpdate((t) => {
    t = Math.max(0, t);
    if (!enabled) return;
    const c0 = performance.now();
    for (const u of updates) u(t);
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  });
  function set(on) {
    enabled = on;
    for (const l of lights) budget.want(l, on);
  }
  return { set, layers: {}, stats: () => ({ zones: ZONES.length, lights: lights.length, cpuMs: +cpuMs.toFixed(3) }) };
}
