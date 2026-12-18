// AZAHAR destruction - BOOM proposals, shared parts: the light of a blast (the flash, the flickering light of the
// fireball, the duck of the rest of the scene), flying debris that draws a smoke trail, square embers with a trail of
// sparks, wisps shed by a hanging cloud, the dust ring of the pressure wave. All built from the kit's blocks.

/** Unit vector at random in a sphere-ish volume, depth squashed (`dz`) so the cluster stays near its plane. */
export function dir3(rnd, dz = 0.55) {
  const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u);
  return [s * Math.cos(a), u, s * Math.sin(a) * dz];
}

/**
 * The light of a blast. o: flash (colour), ball (colour), flashI (default 16), ballI (default 5), ballLife (s),
 * radius, duck (peak 0..0.95), duckLife (s, back to normal), centre ({x, y} the light of the fireball follows, + z),
 * flicker (1 = the fireball light trembles), steps (s: the fireball light changes only on ticks: stop motion)
 */
export function blastLight(kit, X, Y, Z, o = {}) {
  const flashLife = o.flashLife || 0.14;
  // the flash: very bright, very short, SMALL (hard shadows), a little in front of the blast so what stands between
  // it and the walls throws its shadow on them
  kit.light({ x: X, y: Y + (o.flashY || 22), z: Z - (o.flashZ || 16), color: o.flash || [1, 0.9, 0.7], intensity: o.flashI || 11,
    radius: (o.radius || 640) * 0.8 * (kit.scale || 1), size: 2, falloff: 0.1, castShadow: true, volumetric: 0.05, specular: 1.6 },
  (t) => { const q = t / flashLife; return q < 0.15 ? 1 : (1 - q) * (1 - q) * 1.2; }, flashLife);
  // the fireball: orange, trembling, dying over a second or two, following the cloud
  const c = o.centre;
  const life = o.ballLife || 1.6, st = o.steps || 0;
  kit.light({ x: X, y: Y + 26, z: Z - 12, color: o.ball || [1, 0.48, 0.16], intensity: o.ballI || 5, radius: (o.radius || 640) * 0.62 * (kit.scale || 1),
    size: o.ballSize || 5, falloff: 0.16, castShadow: true, volumetric: 0.25, specular: o.ballSpec || 1.4 },
  (t) => {
    const tt = st ? Math.floor(t / st) * st : t;
    const att = Math.min(1, tt / 0.05), dec = Math.exp(-tt * (o.ballDecay || 1.2)) * Math.max(0, 1 - tt / life);
    const fl = o.flicker === 0 ? 1 : 0.78 + 0.22 * Math.sin(tt * 53) * Math.sin(tt * 31 + 1);
    return att * dec * fl;
  }, life, (c || o.tempColor) ? (L, t) => {
    if (c) { L.x = c.x; L.y = c.y; L.z = (c.z === undefined ? Z : c.z) - 12; }
    // the colour temperature of the fireball: white in the flash, then orange, red, ember (what is round takes it)
    if (o.tempColor) { const K = tempColor(t); L.color[0] = K[0]; L.color[1] = K[1]; L.color[2] = K[2]; }
  } : null);
  // what keeps burning on the ground under the cloud: a low, dim, warm light that lights the smoke from below
  if (o.embersLight !== 0) kit.light({ x: X, y: Y + 6, z: Z - 6, color: o.ball || [1, 0.42, 0.12], intensity: 1.3, radius: 260 * (kit.scale || 1), size: 8, falloff: 0.2, castShadow: false, volumetric: 0 },
    (t) => Math.min(1, t / 0.4) * (0.8 + 0.2 * Math.sin(t * 19) * Math.sin(t * 7)) * Math.max(0, 1 - t / (o.embersLife || 3.4)), o.embersLife || 3.4);
  // the duck: the street lamps, neons, windows, sky dim while it flashes and come back in about a second
  const D = o.duck === undefined ? 0.7 : o.duck, dl = o.duckLife || 1.0;
  if (D > 0) kit.duck((t) => (t < 0.16 ? D * Math.min(1, t / 0.02) : D * Math.pow(Math.max(0, 1 - (t - 0.16) / (dl - 0.16)), 1.6)), dl);
}

const TEMP = [[0, [1, 0.96, 0.88]], [0.08, [1, 0.8, 0.5]], [0.3, [1, 0.5, 0.18]], [0.9, [0.95, 0.28, 0.08]], [1.8, [0.65, 0.13, 0.04]]];
/** Colour of the fireball light at t seconds: white -> orange -> red -> ember. */
export function tempColor(t) {
  for (let i = 1; i < TEMP.length; i++) if (t < TEMP[i][0]) { const [t0, a] = TEMP[i - 1], [t1, b] = TEMP[i], k = (t - t0) / (t1 - t0); return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; }
  return TEMP[TEMP.length - 1][1];
}

/** Chunks thrown out that draw a smoke trail (dark blocks puffing ash blocks behind them). */
export function smokingDebris(kit, X, Y, Z, n, o = {}) {
  const rnd = kit.rnd;
  for (let i = 0; i < n; i++) {
    const a = Math.PI * ((o.a0 ?? 0.12) + ((o.a1 ?? 0.88) - (o.a0 ?? 0.12)) * rnd()), sp = (o.speed || 280) * (0.6 + 0.7 * rnd());
    kit.block({ x: X, y: Y, z: Z - rnd() * 10, vx: Math.cos(a) * sp + (o.vx || 0), vy: Math.sin(a) * sp, vz: -(o.vz || 40) * rnd(),
      size: 4 + rnd() * 3, life: 1.6 + rnd() * 1.4, ramp: [[o.pal || 'char', 9]], grav: 520, drag: 0.4, floor: 0.3, shrink: 0.1,
      rot: rnd() * 6, va: (rnd() - 0.5) * 16, steps: true,
      trail: { every: 0.035, fn: (b) => { if (b.t > b.life * 0.8) return; kit.block({ x: b.x, y: b.y + 2, z: b.z + 1, vx: (rnd() - 0.5) * 10, vy: 10 + rnd() * 10,
        size: 3 + rnd() * 2, grow: [1, 2.1, 2], life: 0.55 + rnd() * 0.5, ramp: [['ash', 0.25], [o.trail || 'char', 9]], drag: 1.5, buoy: 8, shrink: 0.5 }); } } });
  }
}

/** Square embers: hot little blocks flung out, falling, cooling, drawing a line of sparks. */
export function embers(kit, X, Y, Z, n, o = {}) {
  const rnd = kit.rnd, pals = o.pals || [['core', 0.12], ['yellow', 0.3], ['orange', 0.6], ['red', 9]];
  for (let i = 0; i < n; i++) {
    const a = Math.PI * ((o.a0 ?? 0.05) + ((o.a1 ?? 0.95) - (o.a0 ?? 0.05)) * rnd()), sp = (o.speed || 320) * (0.5 + 0.8 * rnd());
    kit.block({ x: X, y: Y, z: Z - rnd() * 8, vx: Math.cos(a) * sp + (o.vx || 0), vy: Math.sin(a) * sp, vz: -rnd() * 40,
      size: 3, life: 0.7 + rnd() * 0.9, ramp: pals, grav: 320, drag: 1.1, shrink: 0.2, emis: 1.4, steps: true, snap: o.snap || 0,
      trail: o.trail === false ? null : { every: 0.03, fn: (b) => kit.block({ x: b.x, y: b.y, z: b.z, size: 2.6, life: 0.16, ramp: [[o.spark || 'orange', 0.08], ['red', 9]], shrink: 0.6, steps: true }) } });
  }
}

/** Wisps: small blocks shed by a hanging cloud, drifting up and away and shrinking (from t0 to t1, every `every` s). */
export function wisps(kit, from, t0, t1, every = 0.07, o = {}) {
  const rnd = kit.rnd;
  let acc = 0;
  kit.task((t, dt) => {
    if (t < t0) return;
    acc += dt;
    while (acc >= every) {
      acc -= every;
      const src = from.filter((b) => b.t < b.life * 0.85 && b.sprite.visible);
      if (!src.length) return;
      const b = src[Math.floor(rnd() * src.length)];
      const side = b.x > (o.cx ?? b.x) ? 1 : -1;
      kit.block({ x: b.x + (rnd() - 0.5) * b.size * 0.6, y: b.y + b.size * 0.3, z: b.z - 1, vx: side * (12 + 22 * rnd()) + (o.wind || 0), vy: 14 + 18 * rnd(),
        size: 5 + rnd() * 5, grow: [0.8, 1.4, 2], life: 0.8 + rnd() * 0.7, ramp: [[o.pal || 'char', 9]], drag: 1.0, buoy: 6, shrink: 0.55 });
    }
  }, t1);
}

/** The pressure wave: a ring of dust blocks running out along the ground, slowing, swelling, settling. */
export function dustRing(kit, X, Z, n, o = {}) {
  const rnd = kit.rnd;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rnd() * 0.25, sp = (o.speed || 300) * (0.75 + 0.5 * rnd());
    kit.block({ x: X + Math.cos(a) * 8, y: 4, z: Z + Math.sin(a) * 6, vx: Math.cos(a) * sp, vy: 10 + 20 * rnd(), vz: Math.sin(a) * sp * 0.35,
      size: 7 + rnd() * 5, grow: [0.6, 2.2, 2.2], life: 1.5 + rnd() * 1.1, ramp: [[o.pal || 'dust', 0.6], [o.pal2 || 'ash', 9]], drag: 3.2, buoy: 4, shrink: 0.4 });
  }
}
