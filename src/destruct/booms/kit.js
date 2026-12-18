// AZAHAR destruction - BOOM KIT: what the explosion proposals (A..F, src/destruct/booms/proposals.js) are made of.
// Nothing here is faked by a shader: a blast is a cluster of fat ROUNDED BLOCKS, each a little PIXEL VOLUME (a sprite
// with heights: a dome of 1..6 lonchas), drawn by the engine like every other piece of the street - lit by the lights,
// throwing contact shadows on each other, occluded by what stands in front of it, out of focus where the lens says.
//
//   const kit = createBoomKit(engine, { seed });
//   kit.block({ x, y, z, vx, vy, vz, size, life, ramp: [['core', 0.1], ['orange', 0.4], ['char', 9]], ... })
//   kit.light({ x, y, z, color, intensity, radius, size, castShadow }, (t) => envelope, life, follow?)
//   kit.duck((t) => 0..0.95, life)       // the rest of the scene dims (engine.post.duck, renderer.js lightDuck)
//   kit.update(dt)                         // (scene.onUpdate)
//
// THE SHEET: one SpriteData, one texture, so a whole blast batches into a handful of draw calls. Rows = palettes (fire
// from white-yellow to dark red, charcoal smoke, ash, dust, stone, glass, plasma), columns = sizes in texels (SIZES).
// Every block has its pixel shading DRAWN (a lighter top-left rim, a darker bottom-right rim: three tones, no
// gradient) and a dome of heights, so it reads as a fat round lump in volume. Hot palettes glow (emissive map, hotter
// at the heart). Colour changes are FRAME changes (a block steps from one palette to the next), never a blend.
//
// Units: the blocks live on their own lit layer at z = 0, so x, y are world px and the depth of a block is its dz.
// Ground: y = 0 on the pavement (z > -16), -6 on the road.

import { createSpriteData, setRelief } from '../../art/spritedata.js';
import { glowDuck } from '../../engine/renderer.js';

export const SIZES = [3, 5, 7, 9, 12, 15, 19, 24, 30];
const CELL = 32;

// sRGB albedo, sRGB emissive (null = not glowing), emissive gain
export const PALETTES = {
  core:   [[255, 252, 214], [255, 246, 190], 1.5],
  cream:  [[255, 238, 186], [255, 226, 150], 1.15],
  yellow: [[255, 208, 84], [255, 196, 70], 0.9],
  orange: [[255, 140, 40], [255, 120, 30], 0.7],
  red:    [[212, 62, 30], [200, 50, 22], 0.42],
  ember:  [[116, 34, 24], [150, 34, 14], 0.22],
  char:   [[92, 85, 82], null, 0],
  soot:   [[64, 59, 58], null, 0],
  ash:    [[92, 88, 86], null, 0],
  dust:   [[128, 112, 92], null, 0],
  stone:  [[104, 98, 96], null, 0],
  glass:  [[190, 236, 255], [150, 220, 255], 0.5],
  magenta:[[255, 70, 210], [255, 60, 200], 1.3],
  cyan:   [[70, 236, 255], [60, 230, 255], 1.3],
  violet: [[132, 70, 214], [120, 60, 220], 0.8],
  white:  [[255, 255, 255], [255, 255, 255], 2.4],
  cold:   [[86, 100, 124], null, 0],
};
export const PAL = Object.keys(PALETTES);
// the glitch bars of the plasma blast (E): [w, h] in texels, row of their own, cyan and magenta
const BARS = [[24, 2], [40, 3], [16, 4], [56, 2], [32, 6]];

/** Build the sheet: { sd, frame(pal, sizeIndex) -> frame index, bar(colour 0|1, k) -> frame index }. */
export function makeBlockSheet() {
  const nP = PAL.length, W = Math.max(SIZES.length * CELL, BARS.length * 64), H = (nP + 2) * CELL;
  const sd = createSpriteData(W, H);
  const heights = new Float32Array(W * H);
  const frames = [];
  const put = (x, y, rgb, em, h) => {
    const k = (y * W + x) * 4;
    sd.albedo[k] = rgb[0]; sd.albedo[k + 1] = rgb[1]; sd.albedo[k + 2] = rgb[2]; sd.albedo[k + 3] = 255;
    if (em) { sd.emissive[k] = em[0]; sd.emissive[k + 1] = em[1]; sd.emissive[k + 2] = em[2]; }
    sd.normal[k + 2] = 20;                  // matte
    heights[y * W + x] = h;
  };
  const mul = (c, k) => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
  for (let p = 0; p < nP; p++) {
    const [alb, em] = PALETTES[PAL[p]];
    for (let si = 0; si < SIZES.length; si++) {
      const S = SIZES[si], x0 = si * CELL + ((CELL - S) >> 1), y0 = p * CELL + ((CELL - S) >> 1), c = S / 2;
      const inside = (x, y) => {
        if (x < 0 || y < 0 || x >= S || y >= S) return false;
        if (S <= 3) return true;
        const u = (x + 0.5 - c) / c, v = (y + 0.5 - c) / c;
        const lump = 1 + (S > 8 ? 0.07 * Math.sin(Math.atan2(v, u) * 3 + p + si * 1.7) : 0);
        return Math.pow(Math.abs(u), 3.2) + Math.pow(Math.abs(v), 3.2) <= lump;
      };
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        if (!inside(x, y)) continue;
        const u = (x + 0.5 - c) / c, v = (y + 0.5 - c) / c, r = Math.min(1, Math.hypot(u, v) / 1.15);
        // three tones: the rim lit from the top-left, the body, the rim in shade at the bottom-right
        const tl = !inside(x - 1, y) || !inside(x, y - 1), br = !inside(x + 1, y) || !inside(x, y + 1);
        const tl2 = S > 9 && (!inside(x - 2, y) || !inside(x, y - 2)), br2 = S > 9 && (!inside(x + 2, y) || !inside(x, y + 2));
        let k = 1;
        if (br) k = 0.62; else if (br2 && !tl) k = 0.8; else if (tl) k = 1.22; else if (tl2) k = 1.1;
        // the hot heart of a glowing block
        const ek = em ? (r < 0.45 ? 1 : r < 0.8 ? 0.82 : 0.62) : 0;
        const h = S <= 3 ? 1 : Math.max(1, Math.round(S * 0.36 * Math.sqrt(Math.max(0, 1 - r * r))));
        put(x0 + x, y0 + y, mul(alb, k), em ? mul(em, ek) : null, h);
      }
      frames.push({ x: si * CELL, y: p * CELL, w: CELL, h: CELL, ax: CELL / 2, ay: CELL / 2 });
    }
  }
  // the glitch bars (E): flat (one loncha), scan lines every other row of the thicker ones
  const barBase = frames.length;
  for (let col = 0; col < 2; col++) {
    const [alb, em] = PALETTES[col ? 'magenta' : 'cyan'];
    for (let b = 0; b < BARS.length; b++) {
      const [bw, bh] = BARS[b], x0 = b * 64 + ((64 - bw) >> 1), y0 = (nP + col) * CELL + ((CELL - bh) >> 1);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        if (bh > 3 && y % 2 === 1) continue;
        if ((x * 7 + y * 3 + b) % 11 === 0) continue;   // dead pixels
        put(x0 + x, y0 + y, alb, mul(em, (x + b) % 5 === 0 ? 1 : 0.8), 1);
      }
      frames.push({ x: b * 64, y: (nP + col) * CELL, w: 64, h: CELL, ax: 32, ay: CELL / 2 });
    }
  }
  setRelief(sd, heights, 1);
  sd.frames = frames;
  const index = Object.fromEntries(PAL.map((n, i) => [n, i]));
  return { sd, frame: (pal, si) => index[pal] * SIZES.length + si, bar: (col, k) => barBase + col * BARS.length + k, index };
}

/** Index of the frame size nearest a size in texels (log scale). */
export function sizeIndex(s) {
  let best = 0, bd = 1e9;
  for (let i = 0; i < SIZES.length; i++) { const d = Math.abs(Math.log(Math.max(0.5, s) / SIZES[i])); if (d < bd) { bd = d; best = i; } }
  return best;
}

/** A seeded random (mulberry32). */
export function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export const groundAt = (z) => (z < -16 ? -6 : 0);

export function createBoomKit(engine, o = {}) {
  const scene = engine.scene;
  const sheet = makeBlockSheet();
  const tex = engine.createTexture ? engine.createTexture(sheet.sd) : sheet.sd;
  const layer = scene.addLayer({ name: o.name || 'boom', z: 0, lit: true });
  const blocks = [], lights = [], ducks = [], tasks = [];
  const kit = { layer, sheet, blocks, rnd: seeded(o.seed || 7), time: 0, scale: o.scale || 1, maxBlocks: o.maxBlocks || 700, peak: { blocks: 0, lights: 0 } };

  /**
   * A block. o: x, y, z (world), vx, vy, vz, size (world px), life (s), ramp [[palette, until s], ...] (the last one
   * holds), grow [from, to, rate] (size multiplier easing from -> to), shrink (fraction of the life at the end where
   * it shrinks away), drag (1/s), grav (px/s^2 down), buoy (px/s^2 up), floor (bounce on the ground: 0..1 restitution,
   * undefined = rests), swirl { c: centre object {x, y}, w: rad/s } (the block turns round the centre: rolling),
   * snap (s: the block only moves and changes size on ticks of this period - stop motion), steps (sizes shrink to the
   * next frame size down instead of scaling), rot / va (rotation, rad/s), emis (glow gain), trail { every, fn(b) },
   * flick [palettes] (the palette flickers through these on ticks of `snap` or 1/12 s), bar (glitch bar frame index),
   * onDie(b), caster (shadow caster channel, default -1).
   */
  kit.block = (q) => {
    if (blocks.length >= kit.maxBlocks) return null;
    if (kit.scale !== 1) {
      // the whole blast bigger or smaller: sizes, speeds and accelerations (so the shapes scale as they move)
      const k = kit.scale;
      q = { ...q, size: (q.size || 8) * (q.bar >= 0 ? 1 : k), vx: (q.vx || 0) * k, vy: (q.vy || 0) * k, vz: (q.vz || 0) * k, grav: (q.grav || 0) * k, buoy: (q.buoy || 0) * k };
    }
    const b = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 8, life: 1, t: 0, ramp: [['orange', 9]], grow: null, shrink: 0.25,
      drag: 0, grav: 0, buoy: 0, floor: undefined, swirl: null, snap: 0, steps: false, rot: 0, va: 0, emis: 1, trail: null, tacc: 0,
      flick: null, bar: -1, onDie: null, caster: -1, tick: -1, sx: 0, sy: 0, sz: 0, ss: 0, ...q };
    b.sprite = layer.add(tex, { x: b.x, y: b.y, dz: b.z, frame: 0, caster: b.caster });
    blocks.push(b);
    place(b);
    return b;
  };

  /** A light with an envelope env(t) (multiplies its intensity), for `life` seconds; follow(L, t) may move it. */
  kit.light = (spec, env, life, follow = null) => {
    const L = scene.addLight({ type: 'point', falloff: 0.25, volumetric: 0.6, ...spec });
    L.lookFree = true;
    const rec = { L, i0: spec.intensity, env, life, t: 0, follow };
    lights.push(rec);
    apply(rec);
    return rec;
  };
  /** The rest of the scene dims by env(t) (0 .. 0.95) for `life` seconds (the strongest duck wins). */
  kit.duck = (env, life) => { ducks.push({ env, life, t: 0 }); };

  /** Run fn(t, dt) every step for `life` seconds (t from 0). */
  kit.task = (fn, life) => { tasks.push({ fn, life, t: 0 }); };
  /** Run fn once after `delay` seconds. */
  kit.after = (delay, fn) => { let done = false; kit.task((t) => { if (!done && t >= delay) { done = true; fn(); } }, delay + 0.001); };

  function apply(rec) {
    const q = rec.t;
    rec.L.intensity = rec.i0 * Math.max(0, rec.env(q));
    if (rec.follow) rec.follow(rec.L, q);
  }

  function palAt(b) {
    if (b.flick) { const k = Math.floor(b.t / (b.snap || 1 / 12)) % b.flick.length; return b.flick[k]; }
    for (const [p, until] of b.ramp) if (b.t < until) return p;
    return b.ramp[b.ramp.length - 1][0];
  }
  function sizeAt(b) {
    let s = b.size;
    if (b.grow) { const [g0, g1, k] = b.grow; s *= g1 + (g0 - g1) * Math.exp(-b.t * k); }
    const q = b.t / b.life, sh = b.shrink;
    if (sh > 0 && q > 1 - sh) s *= Math.max(0, (1 - q) / sh);
    return s;
  }
  function place(b) {
    const sp = b.sprite;
    const s = sizeAt(b);
    const pal = palAt(b);
    if (b.bar >= 0) {
      sp.frame = b.bar; sp.scale = 1;
    } else {
      let si = sizeIndex(s);
      if (b.steps) { si = 0; for (let i = SIZES.length - 1; i >= 0; i--) if (SIZES[i] <= s + 0.01) { si = i; break; } }
      sp.frame = sheet.frame(pal, si);
      sp.scale = b.steps ? 1 : s / SIZES[si];
      if (s < 1.2) sp.visible = false;
      // bigger blocks: thicker lonchas (3..4 slices a block: fat steps, not contour lines)
      sp.step = SIZES[si] > 20 ? 3 : SIZES[si] > 11 ? 2 : 1;
    }
    sp.x = b.snap ? b.sx : b.x; sp.y = b.snap ? b.sy : b.y; sp.dz = b.snap ? b.sz : b.z;
    sp.rot = b.rot;
    const P = PALETTES[pal] || PALETTES[b.bar >= 0 ? 'cyan' : 'orange'];
    // the blast's own glow does not dim with the duck (divide the gain back)
    sp.emissive = (P[1] ? P[2] : 0) * b.emis / glowDuck(engine.post);
  }

  kit.update = (dt) => {
    kit.time += dt;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const k = tasks[i];
      k.t += dt;
      k.fn(Math.min(k.t, k.life), dt);
      if (k.t >= k.life) tasks.splice(i, 1);
    }
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      b.t += dt;
      if (b.t >= b.life) { layer.remove(b.sprite); blocks.splice(i, 1); if (b.onDie) b.onDie(b); continue; }
      const dr = Math.exp(-b.drag * dt);
      b.vx *= dr; b.vy *= dr; b.vz *= dr;
      b.vy += (b.buoy - b.grav) * dt;
      if (b.swirl) {
        // turn round the centre in the x-y plane: the cluster ROLLS over itself
        const c = b.swirl.c, w = b.swirl.w * dt, dx = b.x - c.x, dy = b.y - c.y, cs = Math.cos(w), sn = Math.sin(w);
        b.x = c.x + dx * cs - dy * sn; b.y = c.y + dx * sn + dy * cs;
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      b.rot += b.va * dt;
      const g = groundAt(b.z) + (b.bar >= 0 ? 0 : sizeAt(b) * 0.4);
      if (b.y < g) {
        b.y = g;
        if (b.floor !== undefined && b.vy < -40) { b.vy *= -b.floor; b.vx *= 0.6; b.vz *= 0.6; b.va *= 0.5; }
        else { b.vy = Math.max(0, b.vy); b.vx *= Math.exp(-6 * dt); b.vz *= Math.exp(-6 * dt); b.va *= Math.exp(-6 * dt); }
      }
      if (b.trail) { b.tacc += dt; while (b.tacc >= b.trail.every) { b.tacc -= b.trail.every; b.trail.fn(b); } }
      const tick = b.snap ? Math.floor(b.t / b.snap) : 0;
      if (!b.snap || tick !== b.tick) { b.tick = tick; b.sx = Math.round(b.x); b.sy = Math.round(b.y); b.sz = b.z; }
      place(b);
    }
    for (let i = lights.length - 1; i >= 0; i--) {
      const r = lights[i];
      r.t += dt;
      if (r.t >= r.life) { scene.removeLight(r.L); lights.splice(i, 1); continue; }
      apply(r);
    }
    let d = 0;
    for (let i = ducks.length - 1; i >= 0; i--) {
      const u = ducks[i];
      u.t += dt;
      if (u.t >= u.life) { ducks.splice(i, 1); continue; }
      d = Math.max(d, u.env(u.t));
    }
    engine.post.duck = d;
    kit.peak.blocks = Math.max(kit.peak.blocks, blocks.length);
    kit.peak.lights = Math.max(kit.peak.lights, lights.length);
  };

  kit.clear = () => {
    for (const b of blocks) layer.remove(b.sprite);
    blocks.length = 0;
    for (const r of lights) scene.removeLight(r.L);
    lights.length = 0; ducks.length = 0; tasks.length = 0;
    engine.post.duck = 0;
  };
  return kit;
}
