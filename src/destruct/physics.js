// AZAHAR destruction - PHYSICS of loose pieces: 2.5D rigid bodies at their real depth.
//
// A body is (x, y, z, angle) + velocities, with a half size (hw, hh) in world px and a material (restitution,
// friction, drag). Fixed step (1/120 s, at most 6 steps per update), gravity 9.8 m/s2 = 412 px/s2 (1 m = 42 px).
// Contacts, all cheap and local:
//   ground   world height of the street at (x, z) (sidewalk 0, road -6 by default, configurable) PLUS the PILES:
//            a coarse grid (6 x 6 world px over x, z) that every piece raises by its thickness when it goes to sleep,
//            so later pieces land on top of earlier ones - the simplified piece-against-piece contact
//   walls    every destructible facade is a wall at its wall face: a piece moving into it bounces where the texel
//            in front is solid, and flies into the building where it was knocked through
// Pieces that stop (slow, on the ground, for 0.3 s) SLEEP: no cost until a blast wakes them. Rotation settles to the
// nearest side on the ground (a brick lies flat).
// Pool: at most `max` bodies (default 2000) awake or asleep; when full the oldest sleeper makes room.
// CHUNKS: a loose part too big for the debris atlas (a lamp post, a sign, a slab of wall) is a body with a texture of
// its own (index.js keeps a pool of them by size), still with heights; a brittle one breaks up when it lands hard.
// Drawing: every body is a sprite of the debris atlas on a DEBRIS LAYER: one per lit layer of the scene, placed a
// hair in front of it (z - 0.02), so a piece at depth Z is drawn right after everything farther than Z
// (the engine paints far to near, layer by layer). sprite.x / y = world x / y times p of that layer, dz = z - layer
// z, scale = p(layer) / p(source) (a texel keeps its world size), rot = angle. LOD: pieces that are less than ~3
// target px on screen are drawn flat (sprite.relief = 0, one instance instead of a stack).

import { parallax } from '../constants.js';
import { MATERIAL_LIST } from './materials.js';

const G = 412;
const FLAME_RGB = [1, 0.62, 0.24];   // the mean colour of the flame cells (index.js drawFlameVoxels)
const STEP = 1 / 120;
const PILE = 6;

export function createPhysics(sys, o = {}) {
  const MAX = o.max || 2000;
  const f32 = () => new Float32Array(MAX);
  const x = f32(), y = f32(), z = f32(), vx = f32(), vy = f32(), vz = f32(), a = f32(), va = f32();
  const grow = f32(), life0 = f32(), hw = f32(), hh = f32(), still = f32(), fuse = f32(), born = f32(), pileH = f32(), scale0 = f32(), drag = f32();
  const mat = new Uint8Array(MAX), state = new Uint8Array(MAX), kind = new Uint8Array(MAX), bucketOf = new Array(MAX).fill(null);
  const cell = new Int32Array(MAX).fill(-1), pileKey = new Int32Array(MAX);
  const sprites = new Array(MAX).fill(null);
  const onDone = new Array(MAX).fill(null);
  const texs = new Array(MAX).fill(null);     // CHUNKS (a big piece that fell whole): their own texture, frame 0
  const brittle = new Uint8Array(MAX);        // a chunk that breaks up when it lands hard
  const hue = new Float32Array(MAX * 3);      // the colour of a flame voxel (0 = the fire's own white-orange-red)
  const brk = new Float32Array(MAX);          // landing speed it breaks at (0 = its kind's: 150 a chunk, 230 a piece)
  const tag = new Uint8Array(MAX), tagN = new Int32Array(256);   // the room a body belongs to (0 = the street), counts
  const glow = f32(), lift = f32();           // voxels (kind 2): flame glow (0 = smoke), rise (px/s2)
  const slept = f32();                        // time it went to sleep (heaps.js bakes the old sleepers)
  const gen = new Uint8Array(MAX), hits = new Uint8Array(MAX);   // pieces of pieces (fragments), hard knocks taken
  const free = [];
  for (let i = MAX - 1; i >= 0; i--) free.push(i);
  const piles = new Map();
  let acc = 0, time = 0, awake = 0, asleep = 0;
  const buckets = [];
  let layerCount = -1;

  // ---- debris layers: one per lit layer of the scene (layers added later get theirs on the next body)
  function makeBuckets() {
    const scene = sys.engine.scene;
    const have = new Set(buckets.map((b) => b.base));
    for (const l of scene.layers) {
      if (!l.lit || l._debris || l.z <= -112 || have.has(l.z)) continue;
      have.add(l.z);
      const layer = scene.addLayer({ name: 'escombros@' + l.z, z: l.z - 0.02, lit: true });
      layer._debris = true;
      buckets.push({ base: l.z, layer, p: parallax(layer.z) });
    }
    if (!buckets.length) {
      const layer = scene.addLayer({ name: 'escombros@0', z: -0.02, lit: true });
      layer._debris = true;
      buckets.push({ base: 0, layer, p: parallax(layer.z) });
    }
    buckets.sort((p, q) => q.base - p.base);
    layerCount = scene.layers.length;
  }
  /** the bucket for depth Z: the nearest layer at or behind Z */
  function bucketFor(Z) {
    let best = buckets[0];
    for (let i = 0; i < buckets.length; i++) if (buckets[i].base >= Z - 0.01) best = buckets[i];
    return best;
  }

  const pileAt = (X, Z) => piles.get(Math.floor(X / PILE) * 65536 + Math.floor(Z / PILE)) || 0;

  /**
   * Add a body. b = { x, y, z, vx, vy, vz, a, va, hw, hh, mat, cell (atlas cell), texelWorld (world px per texel),
   * kind (0 debris, 1 grenade, 2 smoke voxel), fuse, onDone(i), tex + brittle (a chunk: its own texture) }
   * @returns {number} body index or -1
   */
  function add(b) {
    if (sys.engine.scene.layers.length !== layerCount) makeBuckets();
    let i = free.pop();
    if (i === undefined) {
      // recycle the oldest sleeper
      let old = -1, t = Infinity;
      for (let k = 0; k < MAX; k++) if (state[k] === 2 && born[k] < t) { t = born[k]; old = k; }
      if (old < 0) return -1;
      remove(old);
      i = free.pop();
    }
    x[i] = b.x; y[i] = b.y; z[i] = b.z; vx[i] = b.vx || 0; vy[i] = b.vy || 0; vz[i] = b.vz || 0;
    a[i] = b.a || 0; va[i] = b.va || 0; hw[i] = b.hw; hh[i] = b.hh; mat[i] = b.mat || 0;
    kind[i] = b.kind || 0; fuse[i] = b.fuse || 0; life0[i] = b.fuse || 1; grow[i] = b.grow || 0; cell[i] = b.cell; born[i] = time; still[i] = 0; pileH[i] = 0;
    scale0[i] = b.texelWorld;              // world px per texel of the piece
    const m = MATERIAL_LIST[mat[i]];
    drag[i] = b.drag !== undefined ? b.drag : m.drag;
    onDone[i] = b.onDone || null;
    texs[i] = b.tex || null; brittle[i] = b.brittle ? 1 : 0; brk[i] = b.brk || 0; tag[i] = b.tag || 0;
    hue[i * 3] = b.hue ? b.hue[0] : 0; hue[i * 3 + 1] = b.hue ? b.hue[1] : 0; hue[i * 3 + 2] = b.hue ? b.hue[2] : 0; tagN[tag[i]]++; gen[i] = b.gen || 0; hits[i] = 0; glow[i] = b.glow || 0; lift[i] = b.lift === undefined ? 26 : b.lift;
    state[i] = 1; awake++;
    const L = bucketFor(z[i]);
    bucketOf[i] = L;
    sprites[i] = L.layer.add(texs[i] || sys.atlas.tex, { frame: texs[i] ? 0 : b.cell, x: x[i] * L.p, y: y[i] * L.p, dz: z[i] - L.layer.z, rot: a[i], scale: scale0[i] * L.p, caster: -1 });
    return i;
  }

  function remove(i, keepPile) {
    if (state[i] === 0) return;
    if (state[i] === 1) awake--; else asleep--;
    tagN[tag[i]]--; tag[i] = 0;
    if (!keepPile) unpile(i);
    pileH[i] = 0;
    state[i] = 0;
    const s = sprites[i];
    if (s) s.layer.remove(s);
    sprites[i] = null;
    if (texs[i]) { sys._releaseChunk(texs[i]); texs[i] = null; }
    else if (kind[i] === 0) sys.atlas.free(cell[i]);   // grenades and smoke use reserved cells
    cell[i] = -1;
    onDone[i] = null;
    free.push(i);
  }

  function unpile(i) {
    if (pileH[i] > 0) {
      const v = (piles.get(pileKey[i]) || 0) - pileH[i];
      if (v > 0.01) piles.set(pileKey[i], v); else piles.delete(pileKey[i]);
      pileH[i] = 0;
    }
  }

  function sleep(i) {
    state[i] = 2; awake--; asleep++; slept[i] = time;
    vx[i] = vy[i] = vz[i] = va[i] = 0;
    // raise the pile under it by its thickness (so the next pieces land on top)
    const key = Math.floor(x[i] / PILE) * 65536 + Math.floor(z[i] / PILE);
    // a pile only grows where pieces really stack: a thin layer per piece, and never taller than ~1/4 m
    const h = Math.min(hh[i], hw[i], 3) * 0.45;
    const cur = piles.get(key) || 0;
    const add = Math.max(0, Math.min(10, cur + h) - cur);
    piles.set(key, cur + add);
    pileKey[i] = key; pileH[i] = add;
    sync(i);
  }

  function wake(i) {
    if (state[i] !== 2) return;
    state[i] = 1; asleep--; awake++;
    unpile(i);
    still[i] = 0;
  }

  /** Push every body within radius r of (X, Y, Z) away (blast): wakes sleepers. */
  function blast(X, Y, Z, r, power) {
    const r2 = r * r;
    for (let i = 0; i < MAX; i++) {
      if (!state[i] || kind[i] === 2) continue;     // (smoke and flame voxels make their own way)
      const dx = x[i] - X, dy = y[i] - Y + 4, dz = z[i] - Z, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2) continue;
      wake(i);
      const d = Math.sqrt(d2) + 1, f = (1 - d / r) * power / Math.max(0.6, MATERIAL_LIST[mat[i]].density * 0.5 + 0.5);
      vx[i] += dx / d * f; vy[i] += Math.abs(dy / d) * f * 0.8 + f * 0.3; vz[i] += dz / d * f;
      va[i] += (sys.rnd() - 0.5) * f * 0.12;
    }
  }

  /** Pull every body within radius r of (X, Y, Z) towards it for dt seconds (an implosion): wakes sleepers. */
  function pull(X, Y, Z, r, power, dt) {
    const r2 = r * r;
    for (let i = 0; i < MAX; i++) {
      if (!state[i] || kind[i] !== 0) continue;
      const dx = X - x[i], dy = Y - y[i], dz = Z - z[i], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > r2 || d2 < 16) continue;
      wake(i);
      const d = Math.sqrt(d2), f = power * (0.4 + 0.6 * (1 - d / r)) * dt / d;
      vx[i] = vx[i] * 0.97 + dx * f; vy[i] = vy[i] * 0.97 + dy * f + 412 * dt * 0.8; vz[i] = vz[i] * 0.97 + dz * f;
      va[i] += (sys.rnd() - 0.5) * 0.6;
    }
  }

  function stepAll(h) {
    const walls = sys.walls;
    for (let i = 0; i < MAX; i++) {
      if (state[i] !== 1) continue;
      if (kind[i] === 2) {
        // a voxel puff (smoke, or a flame: glow > 0): rises, slows, swells (a flame shrinks); at the end of its
        // life it hands over (a flame to a smoke voxel)
        const k = Math.exp(-1.6 * h);
        vx[i] *= k; vz[i] *= k; vy[i] = vy[i] * k + lift[i] * h;
        x[i] += vx[i] * h; y[i] += vy[i] * h; z[i] += vz[i] * h; a[i] += va[i] * h;
        fuse[i] -= h;
        if (fuse[i] <= 0) { const cb = onDone[i]; const X = x[i], Y = y[i], Z = z[i], S = hw[i] * (1 + grow[i]); remove(i); if (cb) cb(X, Y, Z, S); }
        continue;
      }
      const m = MATERIAL_LIST[mat[i]];
      vy[i] -= G * h;
      if (drag[i] > 0) { const k = Math.exp(-drag[i] * h); vx[i] *= k; vy[i] *= k; vz[i] *= k; va[i] *= Math.exp(-drag[i] * 0.5 * h); }
      if (drag[i] > 1) {
        // cloth and leaves flutter on the way down
        const ph = born[i] * 13.1 + i;
        vx[i] += Math.sin(time * 5.3 + ph) * 90 * h;
        va[i] += Math.sin(time * 4.1 + ph * 1.7) * 6 * h;
      }
      const pz = z[i];
      x[i] += vx[i] * h; y[i] += vy[i] * h; z[i] += vz[i] * h; a[i] += va[i] * h;
      // walls: a facade's wall face
      for (let w = 0; w < walls.length; w++) {
        const W = walls[w];
        if (pz <= W.z && z[i] > W.z && x[i] >= W.x0 && x[i] <= W.x1 && y[i] >= W.y0 && y[i] <= W.y1) {
          if (W.target.solidAt(x[i], y[i])) {
            z[i] = W.z - 0.2;
            vz[i] = -vz[i] * m.restitution;
            vx[i] *= 1 - m.friction * 0.5; vy[i] *= 1 - m.friction * 0.3;
            va[i] = va[i] * 0.6 + (sys.rnd() - 0.5) * 4;
            if (kind[i] === 1) sys._bounce(i);
          }
        }
      }
      // ground (+ piles)
      const ext = Math.abs(hw[i] * Math.sin(a[i])) + Math.abs(hh[i] * Math.cos(a[i]));
      const gy = sys.groundAt(x[i], z[i], y[i]) + pileAt(x[i], z[i]);
      if (y[i] - ext <= gy) {
        y[i] = gy + ext;
        if (vy[i] < 0) {
          const impact = -vy[i];
          if (sys.onLand && impact > 40 && kind[i] === 0) sys.onLand(x[i], gy, z[i], mat[i], impact, hw[i] * hh[i]);   // (the sound)
          vy[i] = impact > 30 ? impact * m.restitution : 0;
          const fr = m.friction;
          vx[i] *= 1 - fr * 0.6; vz[i] *= 1 - fr * 0.6;
          // a bounce turns some of the slide into spin
          va[i] = va[i] * (1 - fr * 0.5) + (sys.rnd() - 0.5) * impact * 0.04 * (1 - fr * 0.5);
          if (impact > 90 && kind[i] === 1) sys._bounce(i);
          if (kind[i] === 1 && fuse[i] <= 0) continue;
          if (impact > 140 && m.spark && sys.rnd() < 0.3) sys._clink(x[i], gy, z[i], m);
          // a brittle chunk that lands hard breaks up into pieces (index.js)
          if (texs[i] && brittle[i] && impact > (brk[i] || 150) && sys._shatter(i, impact)) continue;
          // a piece that lands hard breaks into smaller ones by its material (index.js fragment)
          if (!texs[i] && kind[i] === 0 && impact > (brk[i] || 230) && sys._fragment && sys._fragment(i, impact)) continue;
        }
        // sliding friction while in contact; settle on a side
        const k = Math.exp(-m.friction * 10 * h);
        vx[i] *= k; vz[i] *= k;
        // settle on its long side: of the two nearest quarter turns, the one that lies flatter
        let side = Math.round(a[i] / (Math.PI / 2)) * (Math.PI / 2);
        if (hw[i] < hh[i] * 0.8 && (Math.round(side / (Math.PI / 2)) & 1) === 0) side += (a[i] > side ? 1 : -1) * Math.PI / 2;
        else if (hh[i] < hw[i] * 0.8 && (Math.round(side / (Math.PI / 2)) & 1) === 1) side += (a[i] > side ? 1 : -1) * Math.PI / 2;
        va[i] = va[i] * Math.exp(-6 * h) + (side - a[i]) * 40 * h;
        const sp = vx[i] * vx[i] + vy[i] * vy[i] + vz[i] * vz[i];
        if (sp < 400 && Math.abs(va[i]) < 1.2) still[i] += h; else still[i] = 0;
      } else still[i] = 0;
      if (kind[i] === 1) {
        fuse[i] -= h;
        if (fuse[i] <= 0) { const cb = onDone[i]; const X = x[i], Y = y[i], Z = z[i]; remove(i); if (cb) cb(X, Y, Z); continue; }
      } else if (still[i] > 0.3) {
        let q = Math.round(a[i] / (Math.PI / 2));
        if ((hw[i] < hh[i] * 0.8 && (q & 1) === 0) || (hh[i] < hw[i] * 0.8 && (q & 1) === 1)) q += 1;
        a[i] = q * (Math.PI / 2);
        y[i] = sys.groundAt(x[i], z[i], y[i]) + pileAt(x[i], z[i]) + ((q & 1) ? hw[i] : hh[i]);
        sleep(i); continue;
      }
      if (y[i] < -300 || z[i] < -110 || z[i] > 3000) remove(i);
    }
  }

  function sync(i) {
    const s = sprites[i];
    if (!s) return;
    const L = bucketFor(z[i]);
    if (L !== bucketOf[i]) {
      s.layer.remove(s);
      sprites[i] = L.layer.add(texs[i] || sys.atlas.tex, { frame: texs[i] ? 0 : cell[i], caster: -1 });
      bucketOf[i] = L;
    }
    const sp = sprites[i];
    sp.x = x[i] * L.p; sp.y = y[i] * L.p; sp.dz = z[i] - L.layer.z; sp.rot = a[i];
    let sw = 1;
    if (kind[i] === 2) {
      // a voxel swells (or shrinks) over its life and SHRINKS AWAY in its last quarter: it never turns see-through
      const u = 1 - fuse[i] / life0[i];
      sw = (1 + grow[i] * u) * Math.min(1, (1 - u) * 4);
      if (glow[i] > 0) {
        // a flame cools: white-yellow, orange, dark red
        const f = 1 - u;
        sp.emissive = glow[i] * (0.25 + 0.75 * f * f);
        const tn = sp.tint; tn[0] = 1; tn[1] = 0.35 + 0.65 * f; tn[2] = 0.12 + 0.88 * f * f;
        // (a coloured blast's flames: its colour, whiter while hot)
        // (the flame cells are painted orange: the colour is divided by that orange so it comes out as itself)
        if (hue[i * 3] || hue[i * 3 + 1] || hue[i * 3 + 2]) for (let c = 0; c < 3; c++) tn[c] = Math.min(6, (hue[i * 3 + c] * (0.6 + 0.4 * f) + 0.25 * f * f) / FLAME_RGB[c]);
      }
    }
    sp.scale = scale0[i] * L.p * sw;
    // LOD: tiny on screen -> one flat instance
    const px = Math.max(hw[i], hh[i]) * 2 * parallax(z[i]) * sys.pxPerRef();
    // (sleepers lie on the ground: once there are many, the small ones are drawn flat too)
    sp.relief = kind[i] === 2 ? 1 : px < 3 || (asleep > 500 && state[i] === 2 && px < 7) ? 0 : 1;
  }

  return {
    add, remove, blast, pull, wake,
    get awake() { return awake; }, get asleep() { return asleep; }, get max() { return MAX; },
    /** advance by dt seconds (fixed steps) and move the sprites */
    update(dt) {
      acc = Math.min(acc + dt, STEP * 6);
      let n = 0;
      while (acc >= STEP) { acc -= STEP; time += STEP; stepAll(STEP); n++; }
      if (n) for (let i = 0; i < MAX; i++) if (state[i] === 1) sync(i);
      return n;
    },
    /** state of body i: { x, y, z } (null if free) */
    pos(i) { return state[i] ? { x: x[i], y: y[i], z: z[i] } : null; },
    /** everything about body i (null if free) */
    body(i) {
      return state[i] ? { x: x[i], y: y[i], z: z[i], vx: vx[i], vy: vy[i], vz: vz[i], a: a[i], va: va[i], hw: hw[i], hh: hh[i], mat: mat[i],
        tex: texs[i], texelWorld: scale0[i], kind: kind[i], cell: cell[i], asleep: state[i] === 2, slept: slept[i], gen: gen[i], hits: hits[i], tag: tag[i] } : null;
    },
    /** count a hard knock on body i (metal bends at the first, comes apart at the next); returns the count */
    knock(i) { return state[i] ? ++hits[i] : 0;
    },
    /** bodies within r of (X, Y, Z), at most n (crush) */
    near(X, Y, Z, r, n) { const out = [], r2 = r * r; for (let i = 0; i < MAX && out.length < n; i++) { if (!state[i] || kind[i] !== 0) continue; const dx = x[i] - X, dy = y[i] - Y, dz = z[i] - Z; if (dx * dx + dy * dy + dz * dz <= r2) out.push(i); } return out; },
    /** the debris layer body i is drawn on */
    layerOf(i) { return state[i] && bucketOf[i] ? bucketOf[i].layer : null; },
    /** debris pieces of the atlas asleep for at least `age` seconds, at most n (heaps.js) */
    sleepers(age, n) { const out = []; for (let i = 0; i < MAX && out.length < n; i++) if (state[i] === 2 && kind[i] === 0 && !texs[i] && time - slept[i] >= age) out.push(i); return out; },
    /** live chunks (bodies with a texture of their own), oldest first */
    chunks() { const out = []; for (let i = 0; i < MAX; i++) if (state[i] && texs[i]) out.push(i); return out.sort((p, q) => born[p] - born[q]); },
    vel(i, X, Y, Z) { vx[i] = X; vy[i] = Y; vz[i] = Z; },
    /** bodies with tag k (a room's) */
    tagged(k) { return tagN[k]; },
    /** the oldest body with tag k (a sleeper first), or -1 */
    oldestTagged(k) {
      let best = -1, bs = 2, bt = Infinity;
      for (let i = 0; i < MAX; i++) {
        if (!state[i] || tag[i] !== k) continue;
        const st = state[i] === 2 ? 0 : 1, t0 = state[i] === 2 ? slept[i] : born[i];
        if (st < bs || (st === bs && t0 < bt)) { best = i; bs = st; bt = t0; }
      }
      return best;
    },
    /** call fn(i) for every body with tag k */
    eachTagged(k, fn) { if (tagN[k]) for (let i = 0; i < MAX; i++) if (state[i] && tag[i] === k) fn(i, state[i] === 2); },
    /** keep body i inside x0..x1, z0..z1 (the walls of a room): it bounces off them, slowed; true if it touched */
    keepIn(i, x0, x1, z0, z1) {
      let hit = false;
      if (x[i] < x0) { x[i] = x0; vx[i] = Math.abs(vx[i]) * 0.3; hit = true; } else if (x[i] > x1) { x[i] = x1; vx[i] = -Math.abs(vx[i]) * 0.3; hit = true; }
      if (z[i] < z0) { z[i] = z0; vz[i] = Math.abs(vz[i]) * 0.3; hit = true; } else if (z[i] > z1) { z[i] = z1; vz[i] = -Math.abs(vz[i]) * 0.3; hit = true; }
      return hit;
    },
    /**
     * Loose pieces near a point (the gameplay weapons grab, steer and throw them): indices of the bodies within r of
     * (X, Y, Z), at most max of them, nearest first; grenades and smoke puffs are left out. mats: only these
     * material ids (optional). Sleepers count (wake(i) before moving them).
     */
    near(X, Y, Z, r, max = 64, mats = null) {
      const r2 = r * r, out = [];
      for (let i = 0; i < MAX; i++) {
        if (!state[i] || kind[i] === 1 || kind[i] === 2 || (mats && !mats.includes(mat[i]))) continue;
        const dx = x[i] - X, dy = y[i] - Y, dz = z[i] - Z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= r2) out.push([d2, i]);
      }
      out.sort((p, q) => p[0] - q[0]);
      return out.slice(0, max).map((e) => e[1]);
    },
    /** set the fuse of a grenade body (0 = goes off on the next step) */
    setFuse(i, v) { if (state[i] && kind[i] === 1) fuse[i] = v; },
    get time() { return time; },
  };
}
