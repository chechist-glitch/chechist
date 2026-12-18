// AZAHAR engine - THE FORCE FIELD of the street: one place every system asks "how does the air move here, now?".
// Nothing here draws or moves anything by itself: the voxels of a blast, the smoke, the rain, the signs and cables of
// the weather, the people and the cars each sample it and move with it, each according to its own mass and drag.
//
//   const forces = installForces(engine);                 // engine.forces
//   forces.setWind({ x: 120, gust: 0.6, turb: 10 });      // background wind (world px / s, + = to the right)
//   forces.windSource((X, t) => vx)                       // or take it from the weather (src/weather: wind.at(X) x px)
//   forces.addWave({ x, y, z, speed: 900, reach: 320, strength: 700, width: 46, life: 0.9 })   // a shock wave
//   forces.addFlow({ x, y, z, strength: 160, radius: 120, life: 1.6 })   // hot gas expanding from a point (radial)
//   forces.air(x, y, z, out)  -> out = [vx, vy, vz]       // the air velocity at a point (world px / s)
//   forces.update(dt)                                     // once per frame (before the systems that sample it)
//
// A body follows the air with its own DRAG RATE k (1/s): dv/dt = (air - v) x k + its own gravity / lift. A light
// smoke voxel (k ~ 4..8) is carried by every gust and thrown by a wave; a heavy chunk (k ~ 0.05) barely notices.
//
// SHOCK WAVE: a spherical front leaving its centre at `speed`, slowing down as it nears `reach`; inside the shell
// (width) the air rushes outwards at `strength` px / s, fading with age and with distance. forces.waves is public, so
// a system can also react to the FRONT itself (dust lifted from the ground where it passes, people knocked over, a
// pane bursting): wave.r is its radius now, wave.v its speed, wave.k its strength left (0..1).
//
// Hooks ready for the other fronts (not wired here): the weather's sway (src/weather/sway.js takes a windAt(X)
// function: pass (X) => forces.air(X, 60, 0, tmp)[0] / WIND_PX), the rain's slant (scene.rain.wind), the people and
// the traffic of src/life (sample forces.waves: a front passing a person at k > 0.4 = stagger / fall).

const hash1 = (n, seed) => {
  let h = (Math.imul(n | 0, 0x9E3779B1) ^ Math.imul((seed | 0) + 0x7F4A7C15, 0x85EBCA77)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12;
  return (h >>> 8) / 16777216;
};
const noise1 = (t, seed) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return hash1(i, seed) * (1 - u) + hash1(i + 1, seed) * u; };

export function installForces(engine, o = {}) {
  const waves = [], flows = [];
  const F = {
    time: 0,
    /** background wind: mean x (px/s), gust 0..1 (bumps that travel along the street), turb (px/s of small eddies) */
    wind: { x: o.wind || 0, gust: o.gust || 0, turb: o.turb === undefined ? 6 : o.turb },
    waves, flows,
    source: null,
  };
  F.setWind = (w) => { Object.assign(F.wind, w); };
  F.windSource = (fn) => { F.source = fn; };

  /** The mean wind at X now (gusts included), px / s. */
  F.windAt = (X, t = F.time) => {
    if (F.source) return F.source(X, t);
    const w = F.wind;
    if (!w.x && !w.gust) return 0;
    const dir = w.x >= 0 ? 1 : -1, s = (X - dir * (180 + Math.abs(w.x)) * t) / 260;
    const g = Math.max(0, (noise1(s, 11) * 0.65 + noise1(s * 2.7 + 9.1, 13) * 0.35) * 1.9 - 0.75);
    return w.x * (0.85 + 0.15 * Math.sin(t * 0.7)) + dir * Math.max(40, Math.abs(w.x)) * w.gust * g * 1.4;
  };

  /** A shock wave. Returns the live wave ({ r, v, k, ... }). */
  F.addWave = (q) => {
    const wv = { x: 0, y: 0, z: 0, speed: 900, reach: 300, strength: 600, width: 44, life: 0.9, ...q, t: 0, r: 0, v: 0, k: 1 };
    waves.push(wv);
    return wv;
  };
  /** Hot gas expanding from a point: a radial outflow (and a little rise) that dies over `life`. */
  F.addFlow = (q) => {
    const fl = { x: 0, y: 0, z: 0, strength: 150, radius: 120, life: 1.5, rise: 0.2, ...q, t: 0, k: 1 };
    flows.push(fl);
    return fl;
  };

  const tmp = [0, 0, 0];
  /** Air velocity at (x, y, z), world px / s. */
  F.air = (x, y, z, out = tmp) => {
    const t = F.time, w = F.wind;
    let ax = F.windAt(x, t), ay = 0, az = 0;
    // small eddies: a slow 2D noise turning the flow (smoke curls even in still air)
    if (w.turb > 0) {
      const s = 0.011, q = t * 0.35;
      ax += w.turb * (noise1(x * s + q, 3) - 0.5 + noise1(y * s * 1.3 - q, 5) - 0.5);
      ay += w.turb * (noise1(x * s * 1.2 - q, 7) - 0.5 + noise1(y * s + q * 1.1, 9) - 0.5);
    }
    // wind is weaker near the ground (and the near-wall layer)
    const shelter = Math.min(1, Math.max(0.25, (y + 10) / 70));
    ax *= shelter;
    for (let i = 0; i < waves.length; i++) {
      const wv = waves[i];
      const dx = x - wv.x, dy = y - wv.y, dz = (z - wv.z) * 1.4, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-3;
      const e = Math.abs(d - wv.r);
      if (e > wv.width) continue;
      const shell = 1 - e / wv.width;
      const m = wv.strength * wv.k * shell * shell / (1 + d / 220);
      ax += dx / d * m; ay += dy / d * m; az += dz / d * m * 0.7;
    }
    for (let i = 0; i < flows.length; i++) {
      const fl = flows[i];
      const dx = x - fl.x, dy = y - fl.y, dz = z - fl.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1;
      if (d > fl.radius * 2.5) continue;
      const m = fl.strength * fl.k * Math.min(1, d / 20) * Math.exp(-d / fl.radius);
      ax += dx / d * m; ay += dy / d * m + fl.rise * m; az += dz / d * m * 0.5;
    }
    out[0] = ax; out[1] = ay; out[2] = az;
    return out;
  };

  F.update = (dt) => {
    F.time += dt;
    for (let i = waves.length - 1; i >= 0; i--) {
      const wv = waves[i];
      wv.t += dt;
      if (wv.t >= wv.life) { waves.splice(i, 1); continue; }
      // the front: fast at first, slowing towards its reach
      const tau = wv.reach / wv.speed;
      wv.r = wv.reach * (1 - Math.exp(-wv.t / tau));
      wv.v = wv.speed * Math.exp(-wv.t / tau);
      wv.k = Math.pow(1 - wv.t / wv.life, 1.5);
    }
    for (let i = flows.length - 1; i >= 0; i--) {
      const fl = flows[i];
      fl.t += dt;
      if (fl.t >= fl.life) { flows.splice(i, 1); continue; }
      fl.k = Math.pow(1 - fl.t / fl.life, 2);
    }
  };

  engine.forces = F;
  return F;
}
