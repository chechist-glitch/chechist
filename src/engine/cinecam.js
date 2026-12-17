// AZAHAR engine - CINE CAMERA RIG: camera moves as keyframes, played back smoothly, with an optional hand-held drift.
//
//   const rig = createRig([
//     { t: 0, x: 300, y: 40, shiftY: -10, pitch: 11, roll: -3, fisheye: 0.18, zoom: 1.1 },   // low, looking up
//     { t: 6, x: 520, y: 70, pitch: 6, roll: 0 },                                             // crane up, level out
//     { t: 12, x: 900, y: 166, shiftY: -70, pitch: 0, fisheye: 0.08, zoom: 1 },               // street level
//   ], { shake: 0.6, seed: 3 });
//   rig.apply(engine.camera, timeSeconds);    // every frame, before engine.draw
//
// Keys: t (seconds) plus any of x, y, zoom, shiftY, pitch, yaw, roll (DEGREES here; the camera stores radians), fisheye.
// A field missing from a key keeps the value it has at that moment (the previous key's, or the camera's). Values
// move along a cubic through the keys (Catmull-Rom tangents, so the camera never stops at a key unless the key says
// hold: true) and come to rest at the first and the last key. `ease` on a key (0..1, default 0) slows the camera
// into that key. Hand-held drift (shake 0..1) adds slow, deterministic wander on position, pitch and roll - the
// breathing of a camera operator, not an earthquake.

const FIELDS = ['x', 'y', 'zoom', 'shiftY', 'pitch', 'yaw', 'roll', 'fisheye'];
const DEG = Math.PI / 180;

/**
 * @param {Object[]} keys  see the header; sorted by t here
 * @param {Object} [o]
 * @param {number} [o.shake=0]   hand-held drift amount (1 = about 1.5 px, 0.35 deg of pitch, 0.5 deg of roll)
 * @param {number} [o.seed=1]
 * @param {Object} [o.from]      camera values for fields that the first key leaves out (default: the engine defaults)
 * @returns {{duration:number, keys:Object[], apply:(cam:Object, t:number) => Object, sample:(t:number) => Object}}
 */
export function createRig(keys, o = {}) {
  if (!keys || !keys.length) throw new Error('createRig: at least one key');
  const base = { x: 0, y: 166, zoom: 1, shiftY: -70, pitch: 0, yaw: 0, roll: 0, fisheye: 0, ...(o.from || {}) };
  const ks = keys.slice().sort((a, b) => a.t - b.t).map((k) => ({ ...k }));
  let prev = base;
  for (const k of ks) {
    for (const f of FIELDS) if (k[f] === undefined) k[f] = prev[f];
    prev = k;
  }
  const n = ks.length, T = ks.map((k) => k.t);
  // tangents per field (value per second); zero at the ends and at hold keys
  const tan = ks.map((k, i) => {
    const m = {};
    for (const f of FIELDS) {
      if (i === 0 || i === n - 1 || k.hold) { m[f] = 0; continue; }
      const a = ks[i - 1], b = ks[i + 1];
      m[f] = (b[f] - a[f]) / Math.max(b.t - a.t, 1e-6) * (1 - Math.min(1, Math.max(0, k.ease || 0)));
    }
    return m;
  });
  const shake = Math.max(0, +o.shake || 0), seed = (o.seed | 0) || 1;
  const ph = (i) => ((Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453) % 1 + 1) % 1 * 6.2832;
  // three incommensurate slow sines per channel
  const wander = (t, ch) => (Math.sin(t * 0.53 + ph(ch * 3)) * 0.55 + Math.sin(t * 0.97 + ph(ch * 3 + 1)) * 0.3
    + Math.sin(t * 1.71 + ph(ch * 3 + 2)) * 0.15);

  const out = {};
  function sample(t) {
    let i = 0;
    while (i < n - 2 && t > T[i + 1]) i++;
    if (n === 1 || t <= T[0]) { for (const f of FIELDS) out[f] = ks[0][f]; }
    else if (t >= T[n - 1]) { for (const f of FIELDS) out[f] = ks[n - 1][f]; }
    else {
      const a = ks[i], b = ks[i + 1], h = Math.max(b.t - a.t, 1e-6), u = (t - a.t) / h;
      const u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      for (const f of FIELDS) out[f] = h00 * a[f] + h10 * h * tan[i][f] + h01 * b[f] + h11 * h * tan[i + 1][f];
    }
    if (shake > 0) {
      out.x += 1.5 * shake * wander(t, 0);
      out.y += 1.0 * shake * wander(t, 1);
      out.pitch += 0.35 * shake * wander(t, 2);
      out.roll += 0.5 * shake * wander(t, 3);
    }
    return out;
  }
  return {
    duration: T[n - 1],
    keys: ks,
    sample,
    /** Write the rig's camera at time t into `cam` (engine.camera). Returns cam. */
    apply(cam, t) {
      const s = sample(t);
      cam.x = s.x; cam.y = s.y; cam.zoom = Math.max(0.05, s.zoom); cam.shiftY = s.shiftY;
      cam.pitch = s.pitch * DEG; cam.yaw = s.yaw * DEG; cam.roll = s.roll * DEG; cam.fisheye = Math.max(0, s.fisheye);
      return cam;
    },
  };
}

/**
 * The largest lens margins a rig needs (sampled), to pass to engine.reserveLens before playing it.
 * @param {Object} engine @param {Object} rig  @param {number} [steps=60]
 * @returns {{x:number, y:number}}
 */
export function rigMargins(engine, rig, steps = 60) {
  const cam = { ...engine.camera };
  let mx = 0, my = 0;
  const r = engine.renderer;
  for (let i = 0; i <= steps; i++) {
    rig.apply(cam, rig.duration * i / steps);
    const m = r.lensNeed(cam);
    mx = Math.max(mx, m.x); my = Math.max(my, m.y);
  }
  return { x: mx, y: my };
}

/**
 * Camera SHAKE for gameplay hits (shots, landings, explosions): "trauma" that the caller adds and that decays on its
 * own; the shake is trauma^2 times smooth deterministic noise, so small hits barely move the frame and big ones
 * rattle it. Unlike the slow hand-held drift of createRig this is fast (about 14 Hz) and dies out in ~0.4 s.
 *
 *   const shake = createShake({ seed: 7 });
 *   shake.add(0.3);                         // on a shot; Destruccion's `shake {strength}` event maps here too
 *   const s = shake.sample(time, dt);       // every step: { x, y, roll, pitch } offsets (px, px, rad, rad)
 *
 * @param {Object} [o]
 * @param {number} [o.seed=1]
 * @param {number} [o.decay=2.2]   trauma lost per second
 * @param {number} [o.freq=14]     noise frequency, Hz
 * @param {number} [o.px=5]        largest position offset at trauma 1, reference px
 * @param {number} [o.roll=1.6]    largest roll at trauma 1, degrees
 * @param {number} [o.pitch=0.8]   largest pitch at trauma 1, degrees
 * @returns {{trauma:number, add:(k:number) => void, sample:(t:number, dt:number) => {x:number, y:number, roll:number, pitch:number}}}
 */
export function createShake(o = {}) {
  const seed = (o.seed | 0) || 1, decay = o.decay === undefined ? 2.2 : o.decay, freq = o.freq || 14;
  const px = o.px === undefined ? 5 : o.px, rollMax = (o.roll === undefined ? 1.6 : o.roll) * DEG;
  const pitchMax = (o.pitch === undefined ? 0.8 : o.pitch) * DEG;
  // smooth 1D value noise per channel
  const h = (i, ch) => { const v = Math.sin((i + ch * 101.7 + seed * 17.13) * 12.9898) * 43758.5453; return (v - Math.floor(v)) * 2 - 1; };
  const noise = (t, ch) => { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return h(i, ch) * (1 - u) + h(i + 1, ch) * u; };
  const out = { x: 0, y: 0, roll: 0, pitch: 0 };
  const sh = {
    trauma: 0,
    add(k) { sh.trauma = Math.min(1, sh.trauma + Math.max(0, +k || 0)); },
    sample(t, dt) {
      sh.trauma = Math.max(0, sh.trauma - decay * (dt || 0));
      const a = sh.trauma * sh.trauma, ft = t * freq;
      out.x = px * a * noise(ft, 0); out.y = px * a * noise(ft, 1);
      out.roll = rollMax * a * noise(ft, 2); out.pitch = pitchMax * a * noise(ft, 3);
      return out;
    },
  };
  return sh;
}
