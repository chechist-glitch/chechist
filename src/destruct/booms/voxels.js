// AZAHAR destruction - PHYSICAL VOXELS of a blast. Every voxel - fire, smoke, ash, dust, debris, spark - is a BODY:
// position, velocity, size, mass, and a temperature; nothing is an animation. Each step it is pushed by the air of the
// force field (src/engine/forces.js: the wind, its gusts and eddies, the shock waves, the hot gas expanding) according
// to its drag rate (light and small = carried away, heavy and big = barely moved), pulled by its weight, lifted by its
// heat, and it collides with the ground, the facade wall and the cornices / balconies / walkways (it bounces, rolls,
// stops; smoke slides along them). It COOLS (small ones faster) and changes colour and kind with its temperature:
// fire (white-yellow -> cream -> yellow -> orange -> red -> ember) becomes smoke (big) or ash (small); smoke drifts
// with the air, swells and thins out, and with no wind spreads sideways and sinks slowly (it is a little heavier than
// the air once it is cold); ash and debris fall, land and stay.
//
//   const vox = createVoxels(engine, kit, { world: { platforms, wallZ } });
//   vox.add({ type: 'fire', x, y, z, vx, vy, vz, size, T, group })
//   vox.update(dt)            // after forces.update(dt)
// Drawing: every voxel is a sprite of the kit's block sheet (one texture: a whole blast is a few draw calls), a dome
// of 1..4 lonchas, its palette picked from its kind and temperature. The shock fronts of forces.waves LIFT DUST from
// the ground where they pass (that is how the wave is seen), and wake everything they cross.

import { SIZES, sizeIndex, PALETTES } from './kit.js';
import { glowDuck } from '../../engine/renderer.js';

const G = 412;
// drag: rate k (1/s) of a voxel of 10 px (k scales as 10 / size: area over volume); weight: fraction of g left after
// the buoyancy of the air; lift: up acceleration per unit of temperature (x g); cool: temperature lost per second at
// 10 px (small ones cool faster); bounce, friction on the ground; life: seconds (shrinks away in its last 30 %)
const TYPES = {
  fire:   { drag: 2.6, weight: 0.12, lift: 1.5, cool: 0.62, bounce: 0, fric: 4, life: [2.6, 4] },
  smoke:  { drag: 3.4, weight: 0.07, lift: 0.9, cool: 0.45, bounce: 0, fric: 2, life: [2.4, 3.6] },
  ash:    { drag: 1.4, weight: 0.3, lift: 0.2, cool: 1.5, bounce: 0.1, fric: 6, life: [2.5, 3.5] },
  dust:   { drag: 2.4, weight: 0.12, lift: 0, cool: 0, bounce: 0, fric: 3, life: [1.3, 2.3] },
  debris: { drag: 0.06, weight: 1, lift: 0, cool: 0.5, bounce: 0.35, fric: 5, life: [3, 4.5] },
  spark:  { drag: 0.7, weight: 0.65, lift: 0, cool: 1.6, bounce: 0.3, fric: 6, life: [0.6, 1.3] },
  water:  { drag: 1.0, weight: 0.9, lift: 0, cool: 0, bounce: 0, fric: 8, life: [0.5, 0.9] },
  steam:  { drag: 3.0, weight: 0.02, lift: 1.6, cool: 0.9, bounce: 0, fric: 2, life: [0.8, 1.4] },
};
const FIRE_RAMP = [[0.86, 'core'], [0.73, 'cream'], [0.6, 'yellow'], [0.46, 'orange'], [0.34, 'red'], [0, 'ember']];

export function createVoxels(engine, kit, o = {}) {
  const scene = engine.scene, forces = engine.forces;
  const layer = scene.addLayer({ name: 'voxels', z: 0, lit: true });
  const sheet = kit.sheet, rnd = kit.rnd;
  const world = o.world || {};
  const wallZ = world.wallZ === undefined ? 34 : world.wallZ;
  const shelves = (world.platforms || []).filter((p) => p.y > 8 && p.y < 400 && p.z < 60);
  const list = [];
  const air = [0, 0, 0];
  const V = { list, layer, max: o.max || 3000, peak: 0, dustK: o.dustK === undefined ? 1 : o.dustK, stats: { awake: 0 } };

  /** Add a voxel. q: type, x, y, z, vx, vy, vz, size (world px), T (temperature 0..1), group, pal (fixed palette for
   *  smoke / dust / debris), life, grow (size x per second, smoke and dust), smoking (debris trailing smoke) */
  V.add = (q) => {
    if (list.length >= V.max) return null;
    const P = TYPES[q.type || 'fire'];
    const v = { type: 'fire', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 8, T: 1, t: 0, life: P.life[0] + (P.life[1] - P.life[0]) * rnd(), rot: 0, va: 0,
      grow: 0, still: 0, asleep: false, group: null, pal: null, smoking: 0, sAcc: 0, ...q };
    v.s0 = v.size;
    v.wz = v.z < wallZ ? wallZ : Infinity;     // a blast inside a shop pours out through its front: no wall for it
    v.sprite = o.draw === false ? null : layer.add(sheet.sd, { x: v.x, y: v.y, dz: v.z, frame: 0, caster: o.caster === undefined ? 0 : o.caster });
    list.push(v);
    return v;
  };

  function becomes(v, type) {
    v.type = type; v.t = 0;
    const P = TYPES[type];
    v.life = P.life[0] + (P.life[1] - P.life[0]) * rnd();
    if (type === 'smoke') { v.pal = v.pal || (rnd() < 0.45 ? 'soot' : 'char'); v.grow = 0.35 + 0.3 * rnd(); v.T = Math.max(v.T, 0.15); }
    if (type === 'ash') { v.pal = 'ash'; v.size = Math.max(2.5, v.size * 0.6); }
  }

  function palette(v) {
    switch (v.type) {
      case 'fire': case 'spark': for (const [t, p] of FIRE_RAMP) if (v.T >= t) return p; return 'ember';
      case 'smoke': return v.T > 0.3 ? 'ember' : v.pal || 'char';
      case 'ash': return v.T > 0.4 ? 'red' : 'ash';
      case 'water': return 'glass';
      case 'steam': return v.t < 0.2 ? 'white' : 'ash';
      default: return v.pal || (v.type === 'dust' ? 'dust' : 'stone');
    }
  }

  function draw(v) {
    if (!v.sprite) return;
    const sp = v.sprite, q = v.t / v.life;
    let s = v.size;
    if (q > 0.7) s *= Math.max(0, (1 - q) / 0.3);
    if (s < 1.2) { sp.visible = false; return; }
    sp.visible = true;
    const hard = v.type === 'debris' || v.type === 'spark' || v.type === 'ash' || v.type === 'water';
    const si = hard ? Math.max(0, SIZES.findIndex((S) => S >= s) - (s < SIZES[0] ? 0 : 0)) : sizeIndex(s);
    const pal = palette(v);
    sp.frame = sheet.frame(pal, Math.max(0, si));
    sp.scale = hard ? 1 : s / SIZES[si];
    sp.step = SIZES[si] > 20 ? 3 : SIZES[si] > 11 ? 2 : 1;
    sp.x = v.x; sp.y = v.y; sp.dz = v.z; sp.rot = v.rot;
    const P = PALETTES[pal];
    sp.emissive = (P[1] ? P[2] : 0) / glowDuck(engine.post);
  }

  function groundAt(x, z) { return z < -16 ? -6 : 0; }

  V.update = (dt) => {
    if (dt <= 0) return;
    // the shock fronts lift dust from the ground where they pass (the visible wave)
    for (const wv of forces.waves) {
      if (wv.k < 0.15 || !wv.dust) continue;
      wv.acc = (wv.acc || 0) + dt * wv.dust * wv.k * (0.4 + wv.r / 80) * V.dustK;
      while (wv.acc >= 1) {
        wv.acc -= 1;
        const a = rnd() * Math.PI * 2, x = wv.x + Math.cos(a) * wv.r, z = wv.z + Math.sin(a) * wv.r * 0.6;
        if (z > wallZ - 2 || z < -130 || wv.y > 40) continue;
        const sp = Math.min(500, wv.v) * (0.25 + 0.25 * rnd());
        if (V.wet && rnd() < 0.6) { V.add({ type: 'water', x, y: groundAt(x, z) + 1, z, vx: Math.cos(a) * sp * 0.6, vy: 80 + 160 * rnd() * wv.k, vz: Math.sin(a) * sp * 0.3, size: 3, T: 0 }); continue; }
        V.add({ type: 'dust', x, y: groundAt(x, z) + 2, z, vx: Math.cos(a) * sp, vy: 30 + 90 * rnd() * wv.k, vz: Math.sin(a) * sp * 0.4,
          size: 5 + 6 * rnd(), grow: 0.6, pal: rnd() < 0.5 ? 'dust' : 'ash', T: 0 });
      }
    }
    let awake = 0;
    const waving = forces.waves.length > 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const v = list[i];
      v.t += dt;
      if (v.t >= v.life) { if (v.sprite) layer.remove(v.sprite); list.splice(i, 1); continue; }
      const P = TYPES[v.type];
      if (v.asleep) {
        if (!waving) { draw(v); continue; }
        forces.air(v.x, v.y, v.z, air);
        if (air[0] * air[0] + air[1] * air[1] < 140 * 140 * (v.type === 'debris' ? 9 : 1)) { draw(v); continue; }
        v.asleep = false;
      }
      awake++;
      // temperature, and the change of kind
      if (P.cool > 0) {
        v.T -= P.cool * dt * Math.min(3, 10 / Math.max(2, v.size)) * (v.type === 'smoke' ? 1 : 1);
        if (v.T < 0) v.T = 0;
        if (v.type === 'fire' && v.T < 0.22) becomes(v, v.size >= 6 ? 'smoke' : 'ash');
        else if (v.type === 'spark' && v.T < 0.25) becomes(v, 'ash');
      }
      if (v.grow > 0) v.size = Math.min(v.s0 * 2.4, v.size * (1 + v.grow * dt));
      // the air: drag towards its velocity, at a rate that falls with size
      forces.air(v.x, v.y, v.z, air);
      const k = Math.min(30, P.drag * 10 / Math.max(2, v.size));
      const e = Math.exp(-k * dt);
      v.vx = air[0] + (v.vx - air[0]) * e;
      v.vy = air[1] + (v.vy - air[1]) * e;
      v.vz = air[2] + (v.vz - air[2]) * e;
      // weight and heat (smoke: neutral while warm, a little heavy once cold: it sinks slowly)
      v.vy += (P.lift * v.T - P.weight) * G * dt;
      v.x += v.vx * dt; v.y += v.vy * dt; v.z += v.vz * dt;
      v.rot += v.va * dt;
      const r = v.size * 0.45;
      // the facade: a wall at the back of the pavement
      if (v.z > v.wz - r * 0.5) { v.z = v.wz - r * 0.5; v.vz = -Math.abs(v.vz) * P.bounce; v.vx *= 0.9; }
      // cornices, balconies, walkways: shelves to land on (from above)
      if (v.vy < 0) for (const sh of shelves) {
        if (v.x < sh.x0 || v.x > sh.x1 || Math.abs(v.z - sh.z) > 16) continue;
        const top = sh.y + r;
        if (v.y < top && v.y - v.vy * dt >= top - 0.5) { v.y = top; v.vy = -v.vy * P.bounce; if (Math.abs(v.vy) < 20) v.vy = 0; v.vx *= 0.7; }
      }
      // ... and from below: rising smoke and fire hit the underside and spill out sideways along it
      if (v.vy > 0 && (v.type === 'smoke' || v.type === 'fire' || v.type === 'steam' || v.type === 'dust')) for (const sh of shelves) {
        if (v.x < sh.x0 || v.x > sh.x1 || Math.abs(v.z - sh.z) > 18) continue;
        const bot = sh.y - 4 - r;
        if (v.y > bot && v.y - v.vy * dt <= bot + 0.5) { v.y = bot; v.vx += (v.x < (sh.x0 + sh.x1) / 2 ? -1 : 1) * Math.abs(v.vy) * 0.6; v.vy = -Math.abs(v.vy) * 0.1; }
      }
      // the ground: bounce, roll, stop
      const g = groundAt(v.x, v.z) + r;
      if (v.y < g) {
        v.y = g;
        if (v.vy < -40 && P.bounce > 0) { v.vy = -v.vy * P.bounce; v.va = v.vx / Math.max(1, r) * 0.7; }
        else v.vy = Math.max(0, v.vy);
        const f = Math.exp(-P.fric * dt);
        v.vx *= f; v.vz *= f;
        if (v.type === 'debris') v.va = v.vx / Math.max(1, r);
        // wet street: hot voxels touching it hiss into steam
        if (V.wet && v.type === 'fire' && v.T > 0.3 && rnd() < dt * 8) V.add({ type: 'steam', x: v.x, y: v.y, z: v.z - 1, vx: v.vx * 0.2, vy: 30, vz: 0, size: 5 + 4 * rnd(), T: 0.5, grow: 1.2 });
        if (v.type === 'water') { v.t = Math.max(v.t, v.life - 0.05); }
        if (v.type !== 'smoke' && v.type !== 'dust' && Math.abs(v.vx) + Math.abs(v.vz) + Math.abs(v.vy) < 6) {
          v.still += dt;
          if (v.still > 0.3) { v.asleep = true; v.va = 0; v.rot = Math.round(v.rot / (Math.PI / 2)) * (Math.PI / 2); }
        } else v.still = 0;
      }
      // a smoking piece of debris draws a trail of smoke voxels while it flies
      if (v.smoking > 0 && !v.asleep && v.t < v.life * 0.7) {
        v.sAcc += dt * v.smoking;
        while (v.sAcc >= 1) { v.sAcc -= 1; V.add({ type: 'smoke', x: v.x, y: v.y + 2, z: v.z + 1, vx: v.vx * 0.1, vy: 10, vz: 0, size: 3 + 2 * rnd(), T: 0.25, grow: 0.9, pal: 'char', life: 0.7 + 0.6 * rnd() }); }
      }
      draw(v);
    }
    // the groups (one per blast): the centre of their hot voxels, for the light that follows the fireball
    for (const v of list) if (v.group) { const g = v.group; if (g._f !== kit.time) { g._f = kit.time; g.n = 0; g.sx = 0; g.sy = 0; g.sz = 0; g.heat = 0; } }
    for (const v of list) {
      const g = v.group;
      if (!g || v.type !== 'fire' || !g._f) continue;
      g.n++; g.sx += v.x; g.sy += v.y; g.sz += v.z; g.heat += v.T;
    }
    for (const v of list) { const g = v.group; if (g && g._f === kit.time && g.n) { g.x = g.sx / g.n; g.y = g.sy / g.n; g.z = g.sz / g.n; } }
    V.stats.awake = awake;
    V.peak = Math.max(V.peak, list.length);
  };

  V.clear = () => { for (const v of list) if (v.sprite) layer.remove(v.sprite); list.length = 0; };
  V.palette = palette;
  /** visible size of a voxel now (shrinking at the end of its life) */
  V.sizeOf = (v) => { const q = v.t / v.life; return q > 0.7 ? v.size * Math.max(0, (1 - q) / 0.3) : v.size; };
  return V;
}
