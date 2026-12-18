// AZAHAR destruction - CRATERS: a blast at the ground leaves a hole in it. The ground is the scene's planes (the
// road, the pavement, the floors of the rooms: tiles repeated along the street), so a crater is a small plane of its
// own laid just over the ground: a copy of exactly the texels it covers (of the ground, or of the craters already
// there) with the crater painted on it, in pixels like the rest:
//   the pit       dark and scorched, its sides shaded as a bowl (a normal map: the lights of the street see it)
//   the rim       the surface broken into slabs, lifted and tilted, black cracks between them
//   the cracks    jagged lines running out over the ground          the scorch   soot fading out round it
//   the LIPS      seen from the street the ground is nearly edge on, so a flat hole would hardly show: the broken
//                 surface stands up round it in two cards of lonchas (slabs of the ground's own colours, lifted,
//                 tilted, chunky in depth), one at its near edge (it hides the bottom of the pit) and one at its far
//                 edge (its scorched inner face towards the camera)
// It also throws chunks of what it was made of (the ground's own colours) and a puff of its dust.
//
//   const craters = createCraters(sys);   craters.blast(X, Y, Z, R, E)   // (index.js explode: every blast near the ground)
// It is dry and matt where it burnt (no reflections of the wet street on it; the puddles stay where they were).
// Budget: a crater is a plane (one draw) with a texture of its own (~2 x 1.8 R texels a side, at most 256); at most
// MAX_CRATERS, then the oldest goes.

import { createSpriteData } from '../art/spritedata.js';
import { MATERIALS } from './materials.js';
import { parallax } from '../constants.js';

const MAX_CRATERS = 28;

/** @param {Object} sys  the destruction system (index.js) */
export function createCraters(sys) {
  const engine = sys.engine, scene = engine.scene, rnd = sys.rnd;
  const craters = [];   // { g: ground plane, sd, x0, x1, z0, z1, W, H }

  const mod = (a, n) => ((a % n) + n) % n;
  /** the texel index of a plane's tile under world (x, z): [column, row] */
  function texelOf(g, sd, x, z) {
    return [mod(Math.floor(x * sd.w / g.tileW), sd.w), mod(Math.floor(-z * sd.h / g.tileD), sd.h)];
  }
  /** what lies at world (x, z) on the ground plane `base`: the newest crater over it, else the ground itself */
  function sourceAt(base, x, z) {
    for (let k = craters.length - 1; k >= 0; k--) {
      const c = craters[k];
      if (c.base === base && x >= c.x0 && x < c.x1 && z >= c.z0 && z < c.z1) return c.g;
    }
    return base;
  }
  /** the ground plane under (X, Z), highest at or below Y */
  function groundUnder(X, Y, Z) {
    let best = null;
    for (const g of scene.grounds) {
      if (g._crater || g.visible === false || g.lit === false || !g.tex || !g.tex.data) continue;
      if (X < Math.min(g.x0, g.x1) || X > Math.max(g.x0, g.x1) || Z < Math.min(g.z0, g.z1) || Z > Math.max(g.z0, g.z1) || g.y > Y + 4) continue;
      if (!best || g.y > best.y) best = g;
    }
    return best;
  }

  /**
   * A blast at (X, Y, Z) of radius R and energy E: a crater if it went off near the ground and hard enough.
   * @returns {Object|null} the crater
   */
  function blast(X, Y, Z, R, E) {
    if (E < 70) return null;
    const base = groundUnder(X, Y, Z);
    if (!base || Y - base.y > R * 0.6) return null;
    const Rc = Math.max(10, Math.min(72, R * 0.42 * Math.sqrt(E / 100)));
    const bz0 = Math.min(base.z0, base.z1), bz1 = Math.max(base.z0, base.z1), bx0 = Math.min(base.x0, base.x1), bx1 = Math.max(base.x0, base.x1);
    const x0 = Math.max(bx0, X - Rc * 1.9), x1 = Math.min(bx1, X + Rc * 1.9);
    const z0 = Math.max(bz0, Z - Rc * 1.9), z1 = Math.min(bz1 - 0.05, Z + Rc * 1.9);
    if (x1 - x0 < 4 || z1 - z0 < 4) return null;
    const bsd = base.tex.data;
    const dX = bsd.w / base.tileW, dZ = bsd.h / base.tileD;           // texels per world px of the ground
    const W = Math.max(4, Math.min(256, Math.ceil((x1 - x0) * dX))), H = Math.max(4, Math.min(256, Math.ceil((z1 - z0) * dZ)));
    const sd = createSpriteData(W, H);
    const g = { tileW: x1 - x0, tileD: z1 - z0 };
    const i0 = Math.floor(x0 * W / g.tileW), r0 = Math.floor(-z1 * H / g.tileD);
    const A = sd.albedo, N = sd.normal, Em = sd.emissive;
    // 1. what was there, texel for texel
    for (let n = 0; n < H; n++) {
      const rr = r0 + n, z = -(rr + 0.5) * g.tileD / H, row = mod(rr, H);
      for (let m = 0; m < W; m++) {
        const cc = i0 + m, x = (cc + 0.5) * g.tileW / W, col = mod(cc, W);
        const src = sourceAt(base, x, z), ssd = src.tex.data, [u, v] = texelOf(src, ssd, x, z);
        const si = (v * ssd.w + u) * 4, di = (row * W + col) * 4;
        for (let k = 0; k < 4; k++) { A[di + k] = ssd.albedo[si + k]; N[di + k] = ssd.normal[si + k]; Em[di + k] = ssd.emissive[si + k]; }
        if (!A[di + 3]) A[di + 3] = 255;
      }
    }
    // 2. the crater, in world terms over those texels: cracks first (a mask), then pit, rim and scorch
    const crack = new Uint8Array(W * H);
    const cellOf = (x, z) => { const cc = Math.floor(x * W / g.tileW), rr = Math.floor(-z * H / g.tileD); return mod(rr, H) * W + mod(cc, W); };
    const inside = (x, z) => x >= x0 && x < x1 && z >= z0 && z < z1;
    for (let k = 0, n = 7 + Math.floor(rnd() * 5); k < n; k++) {
      let a = (k / n) * Math.PI * 2 + rnd() * 0.6, x = X + Math.cos(a) * Rc * 0.5, z = Z + Math.sin(a) * Rc * 0.5;
      const len = Rc * (1.0 + 0.8 * rnd());
      for (let s = 0; s < len; s += 0.7) {
        a += (rnd() - 0.5) * 0.5; x += Math.cos(a) * 0.7; z += Math.sin(a) * 0.7;
        if (!inside(x, z)) break;
        crack[cellOf(x, z)] = 1;
        if (rnd() < 0.04) { const b = a + (rnd() < 0.5 ? 0.9 : -0.9); for (let q = 0; q < 6; q++) { const bx = x + Math.cos(b) * q * 0.7, bz = z + Math.sin(b) * q * 0.7; if (inside(bx, bz)) crack[cellOf(bx, bz)] = 1; } }
      }
    }
    // slabs of the rim: a coarse grid jittered per crater
    const slab = 3 + Math.floor(Rc / 16), sj = rnd() * 100;
    const h2 = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7 + sj) * 43758.5453; return s - Math.floor(s); };
    for (let n = 0; n < H; n++) {
      const rr = r0 + n, z = -(rr + 0.5) * g.tileD / H, row = mod(rr, H);
      for (let m = 0; m < W; m++) {
        const cc = i0 + m, x = (cc + 0.5) * g.tileW / W, col = mod(cc, W), di = (row * W + col) * 4;
        const dx = x - X, dz = z - Z, d = Math.hypot(dx, dz), q = d / Rc;
        if (q > 1.9) continue;
        const grain = h2(Math.floor(x / 2), Math.floor(z / 2));
        let k = 1, nx = 0, nz = 0;
        // dry and dusty where it burnt (the wet street's reflections would hide it): the gloss goes
        if (q < 0.62) {
          // the pit: black and burnt, deeper in the middle, a bowl
          const depth = 1 - q / 0.62;
          k = 0.16 + 0.22 * (1 - depth) + 0.1 * grain;
          const s = 0.55 * (q / 0.62) + 0.15;
          nx = -dx / (d + 1e-3) * s; nz = -dz / (d + 1e-3) * s;
        } else if (q < 1.05) {
          // the rim: broken slabs, each lifted and tilted its own way, the soot on them fading out
          const sx = Math.floor((x + h2(Math.floor(z / slab), 3) * slab) / slab), sz = Math.floor(z / (slab * 0.8));
          const lift = h2(sx, sz), tilt = h2(sz, sx) * Math.PI * 2;
          k = (0.55 + 0.35 * (q - 0.62) / 0.43) * (0.85 + 0.35 * lift);
          nx = dx / (d + 1e-3) * 0.45 + Math.cos(tilt) * 0.25; nz = dz / (d + 1e-3) * 0.45 + Math.sin(tilt) * 0.25;
          // the gap between two slabs
          const ex = (x + h2(Math.floor(z / slab), 3) * slab) / slab - sx, ez = z / (slab * 0.8) - sz;
          if (ex < 0.16 || ez < 0.18) { k = 0.12; nx *= 0.3; nz *= 0.3; }
        } else {
          // the scorch round it, in blocks of 2 x 2 (the grain of the soot)
          const f = 1 - (q - 1.05) / 0.85;
          k = 1 - 0.55 * f * f * (0.6 + 0.4 * grain);
        }
        if (crack[row * W + col] && q > 0.5) { k = Math.min(k, 0.1); nx *= 0.2; nz *= 0.2; }
        A[di] *= k; A[di + 1] *= k * 0.97; A[di + 2] *= k * 0.94;
        if (k < 0.5) { Em[di] *= k; Em[di + 1] *= k; Em[di + 2] *= k; }
        if (nx || nz) {
          const a = N[di + 3] / 255 || 1;
          N[di] = (128 + Math.max(-1, Math.min(1, nx)) * 127) * a; N[di + 1] = (128 + Math.max(-1, Math.min(1, nz)) * 127) * a;
        }
        N[di + 2] *= q < 1.05 ? 0.12 : Math.min(1, 0.25 + 0.75 * (q - 1.05) / 0.85);
      }
    }
    // 3. on the ground, just over it, drawn after it
    const plane = scene.addGround({ x0, x1, z0, z1, y: base.y + 0.02, tex: sd, tileW: g.tileW, tileD: g.tileD, gloss: base.gloss,
      puddles: base.puddles, seed: base.seed, lit: base.lit, reflective: base.reflective, tint: base.tint });
    plane._crater = true;
    const c = { g: plane, base, x0, x1, z0, z1, X, Z, Rc, layer: lips(base, X, Z, Rc, z0, z1) };
    craters.push(c);
    while (craters.length > MAX_CRATERS) drop(craters.shift());
    // 4. chunks of what was there and its dust
    chunks(base, X, Z, Rc, E);
    return c;
  }

  /** the two broken lips of a crater: a layer of its own at its middle, the cards at the near and far edge */
  function lips(base, X, Z, Rc, z0, z1) {
    const layer = scene.addLayer({ name: 'crater@' + Z.toFixed(0), z: Z, lit: true }), p = parallax(Z), bsd = base.tex.data;
    const make = (dz, inner) => {
      const zz = Z + dz;
      if (zz < z0 + 1 || zz > z1 - 1) return;
      const half = Math.sqrt(Math.max(0, 1 - (dz / (Rc * 1.0)) ** 2)) * Rc * 1.02, w = Math.max(6, Math.round(half * 2)), hMax = Math.round(4 + Rc * 0.2);
      const sd = createSpriteData(w, hMax + 2);
      const H = sd.h;
      for (let i = 3; i < sd.normal.length; i += 4) sd.normal[i] = 0;
      let x = 0;
      while (x < w) {
        // one slab: its width, its height (lower at the ends of the lip), its tilt, its depth in lonchas
        const sw = 2 + Math.floor(rnd() * 5), u = (x + sw / 2) / w * 2 - 1, end = Math.sqrt(Math.max(0, 1 - u * u));
        const top = Math.max(1, Math.round(hMax * end * (0.35 + 0.65 * rnd()))), tilt = (rnd() - 0.5) * 1.4, lv = 1 + Math.floor(rnd() * 3);
        const [su, sv] = texelOf(base, bsd, X - half + x, zz);
        for (let k = 0; k < sw && x + k < w; k++) {
          const hh = Math.max(0, Math.min(hMax, Math.round(top + tilt * (k - sw / 2))));
          for (let y = 0; y < hh; y++) {
            const ti = ((H - 1 - y) * w + x + k) * 4, si = (mod(sv + y, bsd.h) * bsd.w + mod(su + k, bsd.w)) * 4;
            // the edge of a slab and its gaps are dark; the inner face (far lip) and the top are scorched
            const shade = (k === 0 ? 0.55 : 1) * (y >= hh - 1 ? (inner ? 0.35 : 0.8) : inner ? 0.42 + 0.2 * (y / hMax) : 0.9 + 0.15 * rnd());
            sd.albedo[ti] = Math.min(255, bsd.albedo[si] * shade + 6); sd.albedo[ti + 1] = Math.min(255, bsd.albedo[si + 1] * shade + 5);
            sd.albedo[ti + 2] = Math.min(255, bsd.albedo[si + 2] * shade + 4); sd.albedo[ti + 3] = 255;
            sd.normal[ti] = 128 + Math.round(tilt * 40); sd.normal[ti + 1] = y >= hh - 1 ? 200 : 128; sd.normal[ti + 2] = 30; sd.normal[ti + 3] = 4 * lv;
          }
        }
        x += sw;
      }
      sd.frames = [{ x: 0, y: 0, w, h: H, ax: w / 2, ay: 1 }];
      sd.relief = { scale: 0.25, max: 6 };
      layer.add(sd, { x: X * p, y: base.y * p, dz, scale: p, caster: -1 });
    };
    make(Rc * 0.85, true);
    make(-Rc * 0.9, false);
    return layer;
  }

  function drop(c) {
    scene.removePlane(c.g);
    if (c.layer) scene.removeLayer(c.layer);
    const t = c.g.tex, gl = engine.gl;
    if (t && gl) for (const k of ['albedo', 'normal', 'emissive', 'reliefMap']) if (t[k] && typeof t[k] === 'object' && !(t[k] instanceof Uint8ClampedArray)) { try { gl.deleteTexture(t[k]); } catch (e) { /* not a GL texture */ } }
  }

  /** chunks of the ground thrown out of the crater, in its own colours */
  function chunks(base, X, Z, Rc, E) {
    const bsd = base.tex.data, n = Math.round(Math.min(22, 6 + Rc * 0.25) * Math.min(1.5, E / 120));
    const mat = base.y < -2 ? MATERIALS.asfalto.id : MATERIALS.hormigon.id;
    for (let k = 0; k < n; k++) {
      const w = 3 + Math.floor(rnd() * Math.min(8, Rc / 5)), h = 2 + Math.floor(rnd() * 4), px = new Uint8Array(w * h * 12);
      const a = rnd() * Math.PI * 2, sx = X + Math.cos(a) * Rc * 0.4, sz = Z + Math.sin(a) * Rc * 0.3;
      const [u, v] = texelOf(base, bsd, sx, sz);
      for (let i = 0; i < w * h; i++) {
        if ((i % w === 0 || i % w === w - 1) && rnd() < 0.4) continue;
        const si = (mod(v + Math.floor(i / w), bsd.h) * bsd.w + mod(u + (i % w), bsd.w)) * 4, o = i * 12, j = 0.8 + 0.3 * rnd();
        px[o] = bsd.albedo[si] * j; px[o + 1] = bsd.albedo[si + 1] * j; px[o + 2] = bsd.albedo[si + 2] * j; px[o + 3] = 255;
        px[o + 4] = 128; px[o + 5] = 128; px[o + 6] = 40; px[o + 7] = 4 * (2 + (rnd() < 0.5 ? 1 : 0));
      }
      const sp = (90 + 3.2 * Rc) * (0.5 + 0.7 * rnd());
      sys.queuePiece({ w, h, px, mat, x: sx, y: base.y + 3, z: sz, tw: 1 }, Math.cos(a) * sp, sp * (0.9 + 0.8 * rnd()), Math.sin(a) * sp * 0.4, (rnd() - 0.5) * 16);
    }
    const g = base.y < -2 ? 0.1 : 0.17;
    sys.fx.dust(X, base.y + 2, Z - 2, Math.min(10, 3 + Math.round(Rc / 10)), [g, g * 0.96, g * 0.92], 18 + Rc * 0.4, Rc * 1.6);
  }

  return { blast, get count() { return craters.length; }, list: craters };
}
