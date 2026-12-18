// AZAHAR game - damped springs, the building block of the camera director (and of anything that should move with
// weight instead of snapping). Exact closed-form integration of x'' = -w^2 (x - target) - 2 zeta w x', so it is
// stable for any dt.
//
//   const s = spring(0, { freq: 2, zeta: 0.8 });   // freq in Hz (how fast it follows), zeta: 1 = no overshoot
//   s.target = 10;  s.update(dt);  s.value
//   s.kick(5);                                      // add velocity (a punch: it overshoots and settles back)

/**
 * @param {number} [value=0]
 * @param {{freq?:number, zeta?:number}} [o]  freq Hz (default 2), zeta damping ratio (default 1)
 */
export function spring(value = 0, o = {}) {
  const s = {
    value, velocity: 0, target: value,
    freq: o.freq === undefined ? 2 : o.freq,
    zeta: o.zeta === undefined ? 1 : o.zeta,
    kick(v) { s.velocity += v; return s; },
    snap(v = s.target) { s.value = s.target = v; s.velocity = 0; return s; },
    update(dt) {
      const w = 2 * Math.PI * Math.max(1e-3, s.freq), z = Math.max(0, s.zeta);
      const x0 = s.value - s.target, v0 = s.velocity;
      let x, v;
      if (z < 0.999) {
        const wd = w * Math.sqrt(1 - z * z), e = Math.exp(-z * w * dt), c = Math.cos(wd * dt), sn = Math.sin(wd * dt);
        const B = (v0 + z * w * x0) / wd;
        x = e * (x0 * c + B * sn);
        v = -z * w * x + e * (-x0 * wd * sn + B * wd * c);     // d/dt of e * (x0 c + B s)
      } else if (z > 1.001) {
        const r = Math.sqrt(z * z - 1), r1 = -w * (z - r), r2 = -w * (z + r);
        const c2 = (v0 - r1 * x0) / (r2 - r1), c1 = x0 - c2;
        const e1 = Math.exp(r1 * dt), e2 = Math.exp(r2 * dt);
        x = c1 * e1 + c2 * e2; v = c1 * r1 * e1 + c2 * r2 * e2;
      } else {
        const e = Math.exp(-w * dt), b = v0 + w * x0;
        x = (x0 + b * dt) * e; v = (b - w * (x0 + b * dt)) * e;
      }
      s.value = s.target + x; s.velocity = v;
      return s.value;
    },
  };
  return s;
}

/** Frame-rate independent exponential approach: the fraction of the way to go after dt with time constant tau. */
export const approach = (dt, tau) => 1 - Math.exp(-dt / Math.max(tau, 1e-4));
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
