// AZAHAR destruction - the system and its public API. Everything in the city can break: every sprite of the kit
// is a slab of texels with heights (flat layers, "lonchas"), so breaking it means taking texels out of its
// texture and turning them into small loose slabs that fly, bounce and pile up at their real depth.
//
//   import { createDestruct, placeDestructible } from './destruct/index.js';
//   const destruct = createDestruct(engine, { events });             // events: optional bus with on(name, fn)
//   placeDestructible(destruct, facadeLayer, makeBuilding(...), u, 0); // placePiece + register every slab
//   destruct.register(sprite, { kind: 'explosive' });                  // or any live sprite by hand
//   destruct.explode({ x, y, z, radius: 60, energy: 100 });            // a grenade
//   destruct.impact({ x, y, z, dir: [dx, dy, dz], energy: 30 });       // a bullet
//   destruct.cut({ x0, y0, x1, y1, z, width: 2, energy: 80 });         // a blade / laser along a segment
//   destruct.tear({ x, y, z, r, point | dir, force, dt });             // every frame while a magnet / harpoon pulls:
//                                                                       // weakest joints first, small pieces fly off
//   destruct.crush({ x, y, z, r });                                    // the pieces there break up (a magnet's ball)
//   destruct.launch(target, [vx, vy, vz]);                             // tear a whole slab off and throw it
//   destruct.throwGrenade({ x, y, z, vx, vy, vz, fuse: 1.6 });         // a bouncing body that explodes
//   destruct.on('shake', ({ strength }) => ...);                       // camera shake for the gameplay session
//   (destruct.update(dt) runs by itself from scene.onUpdate unless { autoUpdate: false })
//
// Pieces of the system: materials.js (what things are made of), target.js (cells, bonds, support, holes),
// atlas.js (pixels of the loose pieces), physics.js (bodies, contacts, piles, sleep, debris layers), fx.js (flash,
// fire, smoke, sparks, dust), heaps.js (settled debris baked into static heaps). Units: world px (1 m = 42 px), seconds; energy 100 = a hand grenade at its centre.
//
// EVENTS emitted (destruct.on): 'shake' {strength 0..1.5, x, y, z} - 'explode' {x, y, z, radius, energy, chain}
//   - 'break' {target, material, count} - 'pop' {target} (a neon / screen dies) - 'ignite' {x, y, z} - 'bounce'.
// EVENTS listened (opts.events.on): 'explode' {x, y, z, radius, energy}, 'impact' {x, y, z, dir, energy}.
// BUDGET (measured on a desktop GPU, RTX 2080 Ti, 1280 x 536: a grenade keeps the frame under ~16 ms): the slabs of a
// blast are broken nearest first within opts.blastBudgetMs per update (default 2 ms; opts.immediate = all at once),
// the pieces are spawned over frames (opts.piecesPerFrame, default 120, and opts.spawnBudgetMs, default 1.5 ms) and
// the holes are uploaded as a few rectangles per slab, at most opts.uploadBudget texels per frame (default 24000).
// Bodies: opts.maxBodies (default 1500; the oldest sleeper makes room); dynamic lights: opts.maxLights (default 8).

import { Target } from './target.js';
import { createAtlas, SMALL_CELLS } from './atlas.js';
import { createPhysics } from './physics.js';
import { createFx } from './fx.js';
import { createHeaps } from './heaps.js';
import { createSmoke } from './smoke.js';
import { createCraters } from './craters.js';
import { MATERIAL_LIST, MATERIALS, materialOfName } from './materials.js';
import { placePiece, flattenPiece } from '../art/city/core.js';
import { createSpriteData } from '../art/spritedata.js';
import { parallax } from '../constants.js';

export { MATERIALS, MATERIAL_LIST } from './materials.js';

function makeRandom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** linear RGB (0..1) of an sRGB byte triple */
const lin = (r, g, b) => [Math.pow(r / 255, 2.2), Math.pow(g / 255, 2.2), Math.pow(b / 255, 2.2)];

/**
 * Create the destruction system on an engine.
 * @param {Object} engine
 * @param {{events?: {on: Function, emit?: Function}, ground?: (x: number, z: number) => number, maxBodies?: number,
 *          autoUpdate?: boolean, seed?: number, piecesPerFrame?: number}} [opts]
 */
export function createDestruct(engine, opts = {}) {
  const listeners = {};
  const sys = {
    engine,
    rnd: makeRandom(opts.seed || 0xB00B5),
    targets: [],
    walls: [],
    _owned: new Set(),
    _dirty: new Set(),
    _stamp: 0,
    stats: { bodies: 0, awake: 0, asleep: 0, pending: 0, spawned: 0, uploads: 0, cpuMs: 0, peakMs: 0, explosions: 0, fires: 0 },
    groundAt: opts.ground || ((X, Z) => (Z < -16 ? -6 : 0)),
    pxPerRef: () => (engine.renderer && engine.renderer.frame && engine.renderer.frame.pxPerRef) || 2,
  };
  const rnd = sys.rnd;
  sys.atlas = createAtlas(engine);
  sys.phys = createPhysics(sys, { max: opts.maxBodies || 1500 });
  sys.fx = createFx(sys, { maxLights: opts.maxLights });
  // the holes blasts leave in the ground (craters.js)
  sys.craters = opts.craters === false ? null : createCraters(sys);
  const atlas = sys.atlas, phys = sys.phys, fx = sys.fx;
  sys.heaps = createHeaps(sys);
  // the voxel fluid of the smoke (GPU); null where the engine cannot (then the voxel puffs carry the smoke)
  sys.smoke = opts.smoke === false ? null : createSmoke(engine, sys, { quality: opts.smokeQuality });
  const queue = [];          // pieces waiting to be spawned: { t, cells, vx, vy, vz, va, cavity, big } -> { cap, ... }
  const enqueue = (q) => {
    const cap = capture(q.t, q.cells, q.cavity, q.big);
    if (!cap) return;
    q.cells = null;
    if (q.t.loose) cap.brk = q.t.loose.brk;
    if (q.t.roomTag) cap.tag = q.t.roomTag;
    if (q.rubble) cap.rubble = true;
    // a brick torn off hard breaks in two on the way out (a broken brick, not a clean one)
    if (q.split && cap.w >= 7) {
      const [a, b] = splitCap(cap, 3 + Math.floor(rnd() * (cap.w - 5)));
      queue.push({ ...q, cap: a, vx: q.vx - 15 - 25 * rnd(), va: q.va - 3 }, { ...q, cap: b, vx: q.vx + 15 + 25 * rnd(), va: q.va + 3 });
      return;
    }
    q.cap = cap;
    queue.push(q);
  };
  /** Cut a captured piece in two at column x: [left, right], each centred on its own texels. */
  function splitCap(cap, x) {
    const out = [];
    for (const [x0, x1] of [[0, x], [x, cap.w]]) {
      const w = x1 - x0, px = new Uint8Array(w * cap.h * 12);
      for (let y = 0; y < cap.h; y++) px.set(cap.px.subarray((y * cap.w + x0) * 12, (y * cap.w + x1) * 12), y * w * 12);
      out.push({ ...cap, w, px, x: cap.x + ((x0 + x1) / 2 - cap.w / 2) * cap.tw });
    }
    return out;
  }
  /** a piece made up elsewhere (a power's crater): cap = { w, h, px (12 bytes a texel, as capture), mat, x, y, z, tw } */
  sys.queuePiece = (cap, vx, vy, vz, va) => queue.push({ cap, vx, vy, vz, va });
  const MAX_CHUNKS = opts.maxChunks || 32;
  let chunksAlive = 0;
  const chunkPool = new Map();   // 'WxH' -> free textures of that size
  const timers = [];         // { t, fn }
  const perFrame = opts.piecesPerFrame || 120;
  const budgetMs = opts.spawnBudgetMs || 1.5;
  const blastBudgetMs = opts.blastBudgetMs || 2;
  const uploadBudget = opts.uploadBudget || 24000;
  const tmp = { x: 0, y: 0, z: 0 }, tmp2 = { x: 0, y: 0 };

  drawGrenade(atlas);
  drawSmokeVoxels(atlas);
  drawFlameVoxels(atlas);
  sys.smokeCells = [1, 2, 3, SMALL_CELLS, SMALL_CELLS + 1];
  sys.flameCells = [4, 5, 6, 7];
  /**
   * A FLAME VOXEL: a little opaque stack of lonchas that glows (white-yellow cooling to dark red), rises fast and
   * shrinks; most turn into a smoke voxel when they die. v = [vx, vy, vz] (default: a lick of flame going up).
   */
  sys.flame = (X, Y, Z, s = 1, v = null, smoke = 0.55, hueC = null) => phys.add({ hue: hueC,
    x: X, y: Y, z: Z, vx: v ? v[0] : (rnd() - 0.5) * 24 * s, vy: v ? v[1] : 30 + 50 * rnd() * s, vz: v ? v[2] : (rnd() - 0.5) * 10,
    a: rnd() * 6.28, va: (rnd() - 0.5) * 4, hw: 5 * s, hh: 5 * s, mat: 0, cell: sys.flameCells[Math.floor(rnd() * 4)], kind: 2,
    fuse: 0.3 + 0.4 * rnd(), grow: -0.55, texelWorld: 5 * s / 6, drag: 0, glow: 1.25 + 0.5 * rnd(), lift: 70,
    onDone: (x, y, z, size) => { if (rnd() < smoke) sys.smokeVoxel(x, y + 2, z, Math.max(4, size * 1.6)); },
  });
  /** A SMOKE VOXEL: an opaque, lit, chunky puff that rises, swells and shrinks away (no see-through fade). */
  sys.smokeVoxel = (X, Y, Z, half = 8, v = null, life = 0) => {
    const big = half > 9, cell = big ? SMALL_CELLS + (rnd() < 0.5 ? 0 : 1) : 1 + Math.floor(rnd() * 3);
    return phys.add({ x: X, y: Y, z: Z, vx: v ? v[0] : (rnd() - 0.5) * 14, vy: v ? v[1] : 12 + 14 * rnd(), vz: v ? v[2] : (rnd() - 0.5) * 8,
      a: rnd() * 6.28, va: (rnd() - 0.5) * 0.8, hw: half, hh: half, mat: 0, cell, kind: 2, fuse: life || 1.6 + 1.8 * rnd(), grow: 0.9 + 0.8 * rnd(),
      texelWorld: half / (big ? 12 : 6), drag: 0, lift: 18 });
  };

  /** hooks called with (X, Y, Z, R) at every blast and every shot, before it strikes (rooms.js, floors.js) */
  sys.blastHooks = [];
  sys.later = (dt, fn) => later(dt, fn);
  sys.emitShake = (strength) => emit('shake', { strength });
  function emit(name, e) {
    const l = listeners[name];
    if (l) for (const fn of l.slice()) fn(e);
    if (opts.events && typeof opts.events.emit === 'function' && (name === 'shake' || name === 'pop' || name === 'ignite')) opts.events.emit(name, e);
  }
  function later(dt, fn) { timers.push({ t: dt, fn }); }
  sys.later = later;

  // ------------------------------------------------------------------------------------------------ registration
  /**
   * Make a live sprite destructible.
   * @param {Object} sprite  engine sprite (or the result of placePiece: { sprites, lights })
   * @param {Object} [o]  { name / pieceName, kind, material, anchors, hp, explosive, lights, group }
   * @returns {Target|Target[]}
   */
  function register(sprite, o = {}) {
    if (sprite && Array.isArray(sprite.sprites)) {
      const group = { targets: [], lights: sprite.lights || [] };
      return sprite.sprites.map((s, i) => {
        const t = register(s, { ...o, group, lights: i === 0 ? sprite.lights : [], pieceName: (o.names && o.names[i]) || o.pieceName });
        if (t && t.explosive && group.hp === undefined) group.hp = t.hp;
        if (t) group.targets.push(t);
        return t;
      }).filter(Boolean);
    }
    if (sprite.blend && sprite.blend !== 'opaque') return null;
    // (the street's pieces say what they are made of: 'calle-<material>-<thing>')
    if (!o.material) { const mn = materialOfName(o.pieceName || sprite.kitPiece); if (mn) o = { ...o, material: mn }; }
    const t = new Target(sys, sprite, o);
    sys.targets.push(t);
    if (t.kind === 'building' && t.fw > 60 && t.fh > 60) {
      // the wall face of a facade (level 4 of the kit) stops flying pieces
      sys.walls.push({ target: t, z: t.zBase - 4 * t.perLevel, x0: t.X0, x1: t.X1, y0: t.Y0, y1: t.Y1 });
    }
    return t;
  }

  // ------------------------------------------------------------------------------------------------ pieces
  /**
   * Take cells out of their slab NOW (the hole shows this frame) and keep a copy of their pixels for the piece,
   * which is made later (spawnPiece, within the per-frame budget). Returns the copy, or null for crumbs.
   */
  function capture(t, cells, cavity, big, keep) {
    const { cBox, fw } = t;
    let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1, n = 0;
    for (const c of cells) {
      const b = c * 4;
      if (cBox[b] < bx0) bx0 = cBox[b]; if (cBox[b + 1] < by0) by0 = cBox[b + 1];
      if (cBox[b + 2] > bx1) bx1 = cBox[b + 2]; if (cBox[b + 3] > by1) by1 = cBox[b + 3];
      n += t.cN[c];
    }
    const w = bx1 - bx0 + 1, h = by1 - by0 + 1;
    // crumbs (a few texels) are not worth a body: they go as dust
    if (n < 5 || (!big && (w > 30 || h > 30))) { if (!keep) for (const c of cells) t.removeCell(c, cavity); return null; }
    const As = t.sd.albedo, Ns = t.sd.normal, Es = t.sd.emissive;
    let mBest = t.cMat[cells[0]], nBest = 0, minCode = 255;
    for (const c of cells) if (t.cN[c] > nBest) { nBest = t.cN[c]; mBest = t.cMat[c]; }
    for (const c of cells) for (let k = t.cStart[c]; k < t.cStart[c + 1]; k++) {
      const q = t.cTexels[k], si = t.sheetIndex(q % fw, (q / fw) | 0);
      if (As[si + 3] && Ns[si + 3] < minCode) minCode = Ns[si + 3];
    }
    if (minCode === 255) minCode = 0;
    const popped = t.popped || (t.group && t.group.popped && t.group.targets.length <= 8);
    const px = new Uint8Array(w * h * 12);     // per texel: albedo rgba, normal rgba (A = piece height), emissive rgb + 0
    for (const c of cells) {
      const cm = MATERIAL_LIST[t.cMat[c]];
      for (let k = t.cStart[c]; k < t.cStart[c + 1]; k++) {
        const q = t.cTexels[k], tx = q % fw, ty = (q / fw) | 0;
        const si = t.sheetIndex(tx, ty);
        if (!As[si + 3]) continue;
        const dx = t.sx > 0 ? tx - bx0 : bx1 - tx;
        const o = ((ty - by0) * w + dx) * 12;
        px[o] = As[si]; px[o + 1] = As[si + 1]; px[o + 2] = As[si + 2]; px[o + 3] = 255;
        px[o + 4] = t.sx > 0 ? Ns[si] : 255 - Ns[si]; px[o + 5] = Ns[si + 1]; px[o + 6] = Ns[si + 2];
        // its own little volume: the material's thickness + what it stood out of the piece's lowest texel (max 2,
        // a chunk keeps up to 5 levels of its relief)
        // (a small piece is one clean cube: the same thickness all over; a chunk keeps its relief)
        px[o + 7] = keep ? 4 : 4 * (cm.thick + (big ? Math.min(5, Math.round((Ns[si + 3] - minCode) * t.levelScale)) : 1));
        const ek = popped ? 0 : 0.3;
        px[o + 8] = Es[si] * ek; px[o + 9] = Es[si + 1] * ek; px[o + 10] = Es[si + 2] * ek;
      }
    }
    t.texelXY((bx0 + bx1) / 2, (by0 + by1) / 2, tmp);
    const cap = { w, h, px, mat: mBest, x: tmp.x, y: tmp.y, z: t.zOfCode(minCode), tw: t.texelWorld, big: !!big };
    if (!keep) for (const c of cells) t.removeCell(c, cavity);
    return cap;
  }

  /** A room's share of the pool (sys.roomCap): past it the room's oldest body goes (never the street's). */
  function roomRoom(cap) {
    if (!cap.tag || !sys.roomCap) return;
    while (phys.tagged(cap.tag) >= sys.roomCap) { const o = phys.oldestTagged(cap.tag); if (o < 0) break; phys.remove(o); }
  }
  /** Copy a captured piece into an atlas cell and make it a body. Returns the body, or -1 (atlas / pool full). */
  function spawnPiece(cap, vx, vy, vz, va) {
    roomRoom(cap);
    const { w, h, px } = cap;
    const cell = atlas.alloc(w, h);
    if (cell < 0) return -1;
    const r = atlas.rect(cell);
    const ox = r.x + ((r.s - w) >> 1), oy = r.y + ((r.s - h) >> 1);
    const D = atlas.sd, Ad = D.albedo, Nd = D.normal, Ed = D.emissive, DW = D.w;
    for (let y = 0; y < h; y++) {
      let o = y * w * 12, di = ((oy + y) * DW + ox) * 4;
      for (let x = 0; x < w; x++, o += 12, di += 4) {
        if (!px[o + 3]) continue;
        Ad[di] = px[o]; Ad[di + 1] = px[o + 1]; Ad[di + 2] = px[o + 2]; Ad[di + 3] = 255;
        Nd[di] = px[o + 4]; Nd[di + 1] = px[o + 5]; Nd[di + 2] = px[o + 6]; Nd[di + 3] = px[o + 7];
        Ed[di] = px[o + 8]; Ed[di + 1] = px[o + 9]; Ed[di + 2] = px[o + 10];
      }
    }
    atlas.touch(cell);
    const tw = cap.tw;
    const i = phys.add({ x: cap.x, y: cap.y, z: cap.z, vx, vy, vz, a: 0, va, hw: w * tw * 0.5, hh: h * tw * 0.5, mat: cap.mat, cell, texelWorld: tw, gen: cap.gen || 0, brk: cap.brk || 0, tag: cap.tag || 0 });
    if (i < 0) { atlas.free(cell); return -1; }
    sys.stats.spawned++;
    return i;
  }

  // ------------------------------------------------------------------------------------------------ chunks
  /** A texture of at least w x h texels for a chunk, from the pool (sizes in steps of 32, so they are reused). */
  function takeChunkTex(w, h) {
    const W = Math.ceil((w + 2) / 32) * 32, H = Math.ceil((h + 2) / 32) * 32, key = W + 'x' + H;
    const free = chunkPool.get(key);
    if (free && free.length) return free.pop();
    const sd = createSpriteData(W, H);
    for (let k = 3; k < sd.normal.length; k += 4) sd.normal[k] = 0;
    sd.frames = [{ x: 0, y: 0, w: W, h: H, ax: W / 2, ay: H / 2 }];
    sd.relief = { scale: 0.25, max: 0 };
    sd.name = 'trozo';
    const tex = engine.createTexture(sd);
    tex._poolKey = key;
    return tex;
  }
  sys._releaseChunk = (tex) => {
    chunksAlive--;
    const sd = tex.data;
    sd.albedo.fill(0); sd.emissive.fill(0);
    for (let k = 0; k < sd.normal.length; k += 4) { sd.normal[k] = 128; sd.normal[k + 1] = 128; sd.normal[k + 2] = 0; sd.normal[k + 3] = 0; }
    if (!chunkPool.has(tex._poolKey)) chunkPool.set(tex._poolKey, []);
    chunkPool.get(tex._poolKey).push(tex);
  };

  /** A captured big piece becomes ONE body with a texture of its own (it tips over, lands, maybe breaks up). */
  function spawnChunk(cap, vx, vy, vz, va) {
    roomRoom(cap);
    const { w, h, px } = cap;
    const tex = takeChunkTex(w, h), D = tex.data, DW = D.w;
    const ox = (DW - w) >> 1, oy = (D.h - h) >> 1;
    for (let y = 0; y < h; y++) {
      let o = y * w * 12, di = ((oy + y) * DW + ox) * 4;
      for (let x = 0; x < w; x++, o += 12, di += 4) {
        if (!px[o + 3]) continue;
        D.albedo[di] = px[o]; D.albedo[di + 1] = px[o + 1]; D.albedo[di + 2] = px[o + 2]; D.albedo[di + 3] = 255;
        D.normal[di] = px[o + 4]; D.normal[di + 1] = px[o + 5]; D.normal[di + 2] = px[o + 6]; D.normal[di + 3] = px[o + 7];
        D.emissive[di] = px[o + 8]; D.emissive[di + 1] = px[o + 9]; D.emissive[di + 2] = px[o + 10];
      }
    }
    // upload what this piece covers plus what the last one left there (a pooled texture is cleared in memory only)
    const u = tex._used, r = u ? { x: Math.min(u.x, ox), y: Math.min(u.y, oy), w: 0, h: 0 } : { x: ox, y: oy, w: 0, h: 0 };
    r.w = Math.max(u ? u.x + u.w : 0, ox + w) - r.x; r.h = Math.max(u ? u.y + u.h : 0, oy + h) - r.y;
    engine.updateTexture(tex, D, r);
    tex._used = { x: ox, y: oy, w, h };
    const tw = cap.tw, m = MATERIAL_LIST[cap.mat];
    chunksAlive++;
    const i = phys.add({ x: cap.x, y: cap.y, z: cap.z, vx, vy, vz, a: 0, va, hw: w * tw * 0.5, hh: h * tw * 0.5, mat: cap.mat, cell: -1, tex,
      texelWorld: tw, brittle: !cap.rubble && (m.fracture === 'crumble' || m.fracture === 'shatter' || m.fracture === 'splinter' || cap.brk > 0), brk: cap.brk || 0, tag: cap.tag || 0 });
    if (i < 0) { sys._releaseChunk(tex); return -1; }
    sys.stats.spawned++;
    return i;
  }

  /**
   * A brittle chunk landed hard: it breaks up into pieces of about a brick (its own pixels, cut on a grid of
   * its material's cell size), that carry on with its motion plus a burst, and puffs of its dust.
   */
  sys._shatter = (i, impact) => {
    const b = phys.body(i);
    if (!b || !b.tex) return false;
    const D = b.tex.data, W = D.w, H = D.h, m = MATERIAL_LIST[b.mat];
    const gw = Math.max(4, Math.min(10, m.cell[0] + 2)), gh = Math.max(4, Math.min(10, m.cell[1] + 3));
    const c = Math.cos(b.a), s = Math.sin(b.a), tw = b.texelWorld;
    phys.remove(i);
    let n = 0;
    for (let ty = 0; ty < H; ty += gh) for (let tx = 0; tx < W; tx += gw) {
      const w = Math.min(gw, W - tx), h = Math.min(gh, H - ty);
      const px = new Uint8Array(w * h * 12);
      let k = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const si = ((ty + y) * W + tx + x) * 4, o = (y * w + x) * 12;
        if (!D.albedo[si + 3]) continue;
        k++;
        px[o] = D.albedo[si]; px[o + 1] = D.albedo[si + 1]; px[o + 2] = D.albedo[si + 2]; px[o + 3] = 255;
        px[o + 4] = D.normal[si]; px[o + 5] = D.normal[si + 1]; px[o + 6] = D.normal[si + 2]; px[o + 7] = Math.min(D.normal[si + 3], 4 * (m.thick + 2));
        px[o + 8] = D.emissive[si]; px[o + 9] = D.emissive[si + 1]; px[o + 10] = D.emissive[si + 2];
      }
      if (k < 5) continue;
      // where this tile is in the world: rotate its offset from the chunk centre (the frame is drawn about its centre)
      const ux = (tx + w / 2 - W / 2) * tw, uy = (H / 2 - ty - h / 2) * tw;
      const X = b.x + ux * c - uy * s, Y = b.y + ux * s + uy * c;
      const sp = 40 + impact * 0.35 * rnd();
      const ang = Math.atan2(uy, ux) + (rnd() - 0.5);
      queue.push({ cap: { w, h, px, mat: b.mat, x: X, y: Math.max(Y, b.y - b.hh * 0.3), z: b.z + (rnd() - 0.5) * 6, tw, tag: b.tag },
        vx: b.vx * 0.6 + Math.cos(ang) * sp, vy: Math.abs(Math.sin(ang)) * sp * 0.6 + 20 * rnd(), vz: b.vz * 0.6 + (rnd() - 0.5) * 50, va: (rnd() - 0.5) * 14 });
      n++;
    }
    if (m.dust) fx.dust(b.x, b.y - b.hh * 0.5, b.z - 2, Math.min(14, 2 + n >> 1), m.dust, 14, Math.max(b.hw, 10));
    if (m.fracture === 'shatter') fx.glitter(b.x, b.y, b.z, Math.min(30, n * 2));
    emit('break', { target: null, material: m, count: n });
    return true;
  };

  /**
   * A loose component of a target falls: a small clump as one atlas piece, a big one WHOLE as a chunk (a lamp
   * post, a sign, a slab of wall: it tips over and lands, brittle ones break up), else (too big, or too many
   * chunks about) it crumbles into its cells. push = [vx, vy, vz] of a blast that set it loose.
   */
  /**
   * What lost its hold falls: small things whole, bigger ones as a chunk that tips over, huge ones in slabs of ~2.5 m.
   * o.rubble (a storey coming down): its slabs do not shatter when they land (they pile up as rubble) and what has
   * no chunk left for it goes in dust instead of falling cell by cell (the pool of bodies stays the street's).
   */
  function fall(t, comp, push, o = {}) {
    // (a slab torn by a collapse stays rubble: what then loses its hold on it falls the same way)
    if (t._rubble && !o.rubble) o = { ...o, rubble: true };
    let bx0 = 1e9, by0 = 1e9, bx1 = -1, by1 = -1, n = 0;
    const byMat = new Map();
    for (const c of comp) {
      const b = c * 4;
      bx0 = Math.min(bx0, t.cBox[b]); by0 = Math.min(by0, t.cBox[b + 1]); bx1 = Math.max(bx1, t.cBox[b + 2]); by1 = Math.max(by1, t.cBox[b + 3]);
      n += t.cN[c];
      byMat.set(t.cMat[c], (byMat.get(t.cMat[c]) || 0) + t.cN[c]);
    }
    // what it is mostly made of (a lamp post is steel, whatever glass its head has)
    let mid = t.cMat[comp[0]], most = 0;
    for (const [k, v] of byMat) if (v > most) { most = v; mid = k; }
    const m = MATERIAL_LIST[mid];
    const w = bx1 - bx0 + 1, h = by1 - by0 + 1;
    const pv = push || [0, 0, 0];
    if (t.loose) {
      const big = !(w < 28 && h < 28);
      if (!big || chunksAlive < MAX_CHUNKS) {
        const spin = (pv[0] >= 0 ? -1 : 1) * (1.5 + 4 * rnd()) * (t.loose.spin || 1);
        enqueue({ t, cells: comp, big, vx: pv[0], vy: pv[1], vz: pv[2], va: spin, cavity: false, burst: t._burst });
        return;
      }
    }
    // (a collapse keeps one small bit in four as a body: a lattice coming apart would be hundreds of them)
    if (o.rubble && w < 28 && h < 28 && rnd() < 0.75) { dustAway(t, comp); return; }
    if (w < 28 && h < 28 && comp.length <= 8 && m.fracture !== 'shatter') {
      enqueue({ t, cells: comp, vx: pv[0] + (rnd() - 0.5) * 30, vy: pv[1] + rnd() * 10, vz: pv[2] + (rnd() - 0.5) * 30, va: (rnd() - 0.5) * 3, cavity: false });
      return;
    }
    if (w <= 320 && h <= 384 && n >= 40 && chunksAlive < MAX_CHUNKS && m.fracture !== 'shatter') {
      // it tips over the way the blast pushed it (or either way)
      const dir = Math.abs(pv[0]) > 5 ? Math.sign(pv[0]) : (rnd() < 0.5 ? -1 : 1);
      enqueue({ t, cells: comp, big: true, vx: pv[0] + dir * (10 + 20 * rnd()), vy: pv[1] + 10 * rnd(), vz: pv[2] - 10 * rnd(), va: -dir * (0.4 + 0.8 * rnd()), cavity: false });
      return;
    }
    if ((w > 320 || h > 384) && n >= 400 && chunksAlive < MAX_CHUNKS && m.fracture !== 'shatter') {
      // too big for one piece (a storey of wall cut loose): it breaks along a grid into slabs of ~2.5 m that fall
      // together, each one whole
      const tiles = new Map();
      let nBig = 0;
      for (const c of comp) {
        const k = ((t.cCy[c] / 112) | 0) * 1024 + ((t.cCx[c] / 112) | 0);
        if (!tiles.has(k)) tiles.set(k, []);
        tiles.get(k).push(c);
      }
      for (const part of tiles.values()) {
        let pn = 0;
        for (const c of part) pn += t.cN[c];
        if (pn >= 40 && chunksAlive + nBig < MAX_CHUNKS) {
          nBig++;
          enqueue({ t, cells: part, big: true, vx: pv[0] + (rnd() - 0.5) * 30, vy: pv[1] + 10 * rnd(), vz: pv[2] - 15 * rnd(), va: (rnd() - 0.5) * 1.4, cavity: false, rubble: o.rubble });
        }
        else if (o.rubble || part.length > 80) dustAway(t, part);
        else for (const c of part) enqueue({ t, cells: [c], vx: pv[0] + (rnd() - 0.5) * 40, vy: pv[1] + rnd() * 20, vz: pv[2] + (rnd() - 0.5) * 40 - 10, va: (rnd() - 0.5) * 8, cavity: false });
      }
      return;
    }
    // (a big mass with no chunk left for it goes in dust: thousands of cells as bodies would fill the pool)
    if (o.rubble || comp.length > 80) { dustAway(t, comp); return; }
    for (const c of comp) enqueue({ t, cells: [c], vx: pv[0] + (rnd() - 0.5) * 40, vy: pv[1] + rnd() * 20, vz: pv[2] + (rnd() - 0.5) * 40 - 10, va: (rnd() - 0.5) * 8, cavity: false });
  }
  /** cells that go in a puff of their dust (no bodies) */
  function dustAway(t, cells) {
    if (!cells.length) return;
    t.cellWorld(cells[0], tmp);
    const m = MATERIAL_LIST[t.cMat[cells[0]]];
    for (const c of cells) t.removeCell(c, false);
    if (m.dust) fx.dust(tmp.x, tmp.y, Math.min(tmp.z, t.zBase - 2), Math.min(6, 1 + (cells.length >> 4)), m.dust, 26, 40);
  }

  /**
   * Queue loose cells of a target as pieces flying away from (X, Y, Z). Neighbouring loose cells of the same
   * material are torn off together as one piece, up to the material's `clump` (a lump of concrete, a brick, one
   * splinter), so a blast makes fewer, chunkier pieces.
   */
  function queueLoose(t, loose, X, Y, Z, R, kindOfHit, dir) {
    const front = Z < t.zBase - 1;
    const ratioOf = new Map();
    for (let k = 0; k < loose.length; k += 2) ratioOf.set(loose[k], loose[k + 1]);
    const taken = new Set();
    for (let k = 0; k < loose.length; k += 2) {
      const c = loose[k];
      if (taken.has(c)) continue;
      taken.add(c);
      const ratio = loose[k + 1];
      const m = MATERIAL_LIST[t.cMat[c]];
      const cells = [c];
      const want = 1 + Math.floor(rnd() * m.clump);
      if (want > 1) {
        let bx0 = t.cBox[c * 4], by0 = t.cBox[c * 4 + 1], bx1 = t.cBox[c * 4 + 2], by1 = t.cBox[c * 4 + 3];
        for (let h = 0; h < cells.length && cells.length < want; h++) {
          const a = cells[h];
          for (let q = t.adjStart[a]; q < t.adjStart[a + 1] && cells.length < want; q++) {
            const e = t.adjE[q], b = t.eA[e] === a ? t.eB[e] : t.eA[e];
            if (taken.has(b) || !ratioOf.has(b) || t.cMat[b] !== t.cMat[c]) continue;
            const o = b * 4;
            const nx0 = Math.min(bx0, t.cBox[o]), ny0 = Math.min(by0, t.cBox[o + 1]), nx1 = Math.max(bx1, t.cBox[o + 2]), ny1 = Math.max(by1, t.cBox[o + 3]);
            if (nx1 - nx0 > 18 || ny1 - ny0 > 18) continue;
            bx0 = nx0; by0 = ny0; bx1 = nx1; by1 = ny1;
            taken.add(b); cells.push(b);
          }
        }
      }
      t.cellWorld(c, tmp);
      let dx = tmp.x - X, dy = tmp.y - Y;
      const d = Math.hypot(dx, dy) + 1;
      dx /= d; dy /= d;
      const heavy = 1 / Math.sqrt(Math.max(0.3, m.density) / 2) / Math.pow(cells.length, 0.25);
      let sp, vz;
      if (kindOfHit === 'impact') {
        // chips fly back towards the shooter, spread
        sp = (60 + 120 * rnd()) * heavy;
        const bx = -(dir ? dir[0] : 0), by = -(dir ? dir[1] : 0);
        dx = dx * 0.5 + bx * 0.5 + (rnd() - 0.5) * 0.6; dy = dy * 0.5 + by * 0.5 + rnd() * 0.5;
        vz = -(40 + 100 * rnd());
        // (a shot flying towards the camera - dir[2] < 0 - carries some of them on, at the lens)
        if (dir && dir[2] < -0.2 && rnd() < 0.45) { dx = dir[0] + (rnd() - 0.5) * 0.5; dy = dir[1] + rnd() * 0.4; vz = dir[2] * (220 + 320 * rnd()); sp *= 1.6; }
      } else {
        sp = (90 + R * 2.4 * Math.min(1, ratio / 3) + 90 * rnd()) * Math.sqrt(Math.min(ratio, 4)) * heavy * 0.7;
        vz = (front ? -1 : 1) * (40 + 180 * rnd()) * Math.sqrt(Math.min(ratio, 4)) * heavy * (rnd() < 0.25 ? -0.6 : 1);
      }
      if (m.fracture === 'shatter') { sp *= 0.5; vz *= 0.5; }
      const cavity = t.kind === 'building' && ratio < 2.2;
      const split = cells.length === 1 && t.cWall && t.cWall[c] && ratio > 1.5 && rnd() < 0.55;
      enqueue({ t, cells, vx: dx * sp, vy: dy * sp + 30 * rnd(), vz, va: (rnd() - 0.5) * (6 + 18 * rnd()) / cells.length, cavity, split });
    }
  }

  /** Loose components after a support check: they fall where they are (fall()). */
  function queueFalling(t) {
    for (const comp of t.support()) fall(t, comp, null);
  }

  // ------------------------------------------------------------------------------------------------ reactions
  function reactions(t, out, X, Y, Z, isImpact) {
    // materials that react as a whole
    let popAt = -1, burnAt = -1;
    const scan = (c) => {
      const m = MATERIAL_LIST[t.cMat[c]];
      if (m.fracture === 'pop' && popAt < 0) popAt = c;
      if (m.burns && burnAt < 0 && rnd() < (isImpact ? 0.05 : 0.35)) burnAt = c;
    };
    for (let k = 0; k < out.loose.length; k += 2) scan(out.loose[k]);
    for (const c of out.dust) scan(c);
    // glass: one crack takes the whole pane
    const extra = [], covered = new Set();
    for (let k = 0; k < out.loose.length; k += 2) {
      const c = out.loose[k];
      if (MATERIAL_LIST[t.cMat[c]].fracture !== 'shatter' || covered.has(c)) continue;
      // the pane: connected glass around the hit, up to ~0.9 m across
      for (const g of t.region(c, 140, 40 / t.texelWorld)) { covered.add(g); if (g !== c && !out._in.has(g)) { out._in.add(g); extra.push(g, 1.1); } }
    }
    for (const v of extra) out.loose.push(v);
    // sparks from bent metal and from torn metal, dust from masonry
    let sparkN = out.dent.length * 2;
    const dustBy = new Map();
    const count = (c, w) => {
      const m = MATERIAL_LIST[t.cMat[c]];
      if (m.spark) sparkN += w;
      if (m.dust) dustBy.set(m, (dustBy.get(m) || 0) + m.dustAmount * w);
    };
    for (let k = 0; k < out.loose.length; k += 2) count(out.loose[k], 0.6);
    for (const c of out.dust) count(c, 1.4);
    // chips of brick and mortar from the bricks of a wall
    let bricks = 0;
    for (let k = 0; k < out.loose.length; k += 2) if (t.cWall && t.cWall[out.loose[k]]) bricks++;
    if (bricks) { chips(X, Y, Math.min(Z, t.zBase - 2), Math.min(36, bricks * 2), [0.42, 0.2, 0.13]); chips(X, Y, Math.min(Z, t.zBase - 2), Math.min(16, bricks), [0.5, 0.47, 0.42]); }
    for (const [m, n] of dustBy) {
      const puffs = sys.dustless ? (rnd() < 0.1 ? 1 : 0) : Math.min(isImpact ? 3 : 40, Math.round(n * (isImpact ? 0.5 : 0.2)) + 1);
      fx.dust(X, Y, Math.min(Z, t.zBase - 2), puffs, m.dust, isImpact ? 6 : 16, isImpact ? 6 : 40);
    }
    if (sparkN > 0) {
      const m = MATERIAL_LIST[t.cMat[out.dent[0] !== undefined ? out.dent[0] : out.loose[0] !== undefined ? out.loose[0] : out.dust[0]]];
      fx.sparks(X, Y, Z - 2, Math.min(60, Math.round(sparkN)), (m && m.spark) || [4, 2, 0.6], isImpact ? 160 : 300, 0.5);
    }
    let glassN = 0;
    for (let k = 0; k < out.loose.length; k += 2) if (MATERIAL_LIST[t.cMat[out.loose[k]]].fracture === 'shatter') glassN++;
    if (glassN) fx.glitter(X, Y, Z, Math.min(40, glassN));
    if (popAt >= 0) pop(t, popAt);
    if (burnAt >= 0 && !isImpact) {
      t.cellWorld(burnAt, tmp);
      fx.fire(tmp.x, Math.max(sys.groundAt(tmp.x, tmp.z, tmp.y), tmp.y - 6), tmp.z, 4 + rnd() * 6, 0.6 + rnd() * 0.5);
      emit('ignite', { x: tmp.x, y: tmp.y, z: tmp.z });
    }
    // chain reactions: gas bottles, cars
    // (the slabs of one Piece share one life: a car is one car)
    const owner = t.group || t;
    if (t.explosive && !owner.armed) {
      if (owner.hp === undefined) owner.hp = t.hp;
      owner.hp -= out.peak * (isImpact ? 0.6 : 1);
      if (owner.hp <= 0) arm(t);
    }
  }

  /** A neon / screen bursts: chispazo, stutter, dark. The whole sign (its group) goes out with it. */
  function pop(t, c) {
    // a small piece (a neon sign: its box, tubes and lettering) goes dark as a whole; in a building only this slab
    // and the lights that sit on it
    const g = t.group && t.group.targets.length <= 8 ? t.group : null;
    if (t.popped || (g && g.popped)) return;
    t.popped = true;
    if (g) g.popped = true;
    t.cellWorld(c, tmp);
    // colour of the tube: its emission
    const q = t.cTexels[t.cStart[c]];
    const si = t.sheetIndex(q % t.fw, (q / t.fw) | 0);
    const E = t.sd.emissive;
    let col = lin(E[si], E[si + 1], E[si + 2]);
    const mx = Math.max(col[0], col[1], col[2]);
    col = mx > 0.02 ? col.map((v) => v / mx) : [0.7, 0.9, 1];
    fx.zap(tmp.x, tmp.y, tmp.z, col, 1.2);
    const sprites = g ? g.targets.map((x) => x.sprite) : [t.sprite];
    const pool = g ? g.lights : t.group ? t.group.lights : t.lights;
    const lights = g ? pool : pool.filter((l) => l.x >= t.X0 - 4 && l.x <= t.X1 + 4 && l.y >= t.Y0 - 4 && l.y <= t.Y1 + 4);
    for (const l of lights) l._out = true;
    const set = (e, li) => { for (const s of sprites) { s.emissive = e; s.driver = null; } for (const l of lights) l.enabled = li; };
    set(2.2, true);
    later(0.05, () => set(0.15, false));
    later(0.11, () => set(1.4, true));
    later(0.17, () => set(0.3, false));
    later(0.24, () => { set(0, false); fx.sparks(tmp.x, tmp.y, tmp.z, 12, [col[0] * 3, col[1] * 3, col[2] * 3], 120, 0.2); });
    emit('pop', { target: t });
  }

  /**
   * The lights that sit on a slab (a lamp head, a shop's sign, the lamps of a stall) remember the texel under them
   * before the first edit; when that texel is knocked off (or falls away with its part), the light goes out with a
   * spark and a stutter.
   */
  function initLights(t) {
    t._lw = [];
    const pool = t.group ? t.group.lights : t.lights;
    if (!pool || !pool.length) return;
    const q = { x: 0, y: 0 }, A = t.sd.albedo;
    for (const l of pool) {
      t.worldToTexel(l.x, l.y, q);
      const cx = Math.floor(q.x), cy = Math.floor(q.y);
      let best = null, bd = 1e9;
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
        const tx = cx + dx, ty = cy + dy, d = dx * dx + dy * dy;
        if (tx < 0 || ty < 0 || tx >= t.fw || ty >= t.fh || d >= bd || !A[t.sheetIndex(tx, ty) + 3]) continue;
        best = [tx, ty]; bd = d;
      }
      if (best) t._lw.push({ l, tx: best[0], ty: best[1] });
    }
  }
  function watchLights(t) {
    const A = t.sd.albedo;
    for (const w of t._lw) {
      const l = w.l;
      if (l._out || A[t.sheetIndex(w.tx, w.ty) + 3]) continue;
      l._out = true;
      const c = l.color || [1, 0.8, 0.5], mx = Math.max(c[0], c[1], c[2], 1e-3);
      fx.zap(l.x, l.y, l.z, [c[0] / mx, c[1] / mx, c[2] / mx], 0.6);
      const i0 = l.intensity;
      l.intensity = i0 * 1.8;
      later(0.05, () => { l.enabled = false; });
      later(0.1, () => { l.enabled = true; l.intensity = i0 * 0.6; });
      later(0.16, () => { l.enabled = false; });
    }
  }

  /** What a slab must remember before its first edit: the lights on it, the things hung on it. */
  function firstLook(t) { initLights(t); initHung(t); }

  /**
   * THINGS FIXED TO A WALL (signs, screens, awnings, wall fixtures) hang on the building slab behind them: a few
   * points of their box where the wall is solid behind them are their brackets. When the wall under (almost) all
   * the brackets of one has been knocked away, it comes off WHOLE (a chunk: it tips, falls, maybe breaks up).
   */
  const HANGS = { sign: 1, screen: 1, fixture: 1, cloth: 1 };
  function initHung(t) {
    t._hung = [];
    if (t.kind !== 'building') return;
    for (const a of sys.targets) {
      if (!HANGS[a.kind] || a._host || a.zBase > t.zBase + 2 || a.X1 < t.X0 || a.X0 > t.X1 || a.Y1 < t.Y0 || a.Y0 > t.Y1) continue;
      const hold = [];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
        const X = a.X0 + (a.X1 - a.X0) * (0.2 + 0.3 * i), Y = a.Y0 + (a.Y1 - a.Y0) * (0.2 + 0.3 * j);
        if (t.solidAt(X, Y)) hold.push(X, Y);
      }
      if (hold.length < 4) continue;
      a._host = t; a._hold = hold;
      t._hung.push(a);
    }
  }
  function checkHung(t) {
    for (const a of t._hung) {
      if (a._fell) continue;
      let n = 0;
      for (let k = 0; k < a._hold.length; k += 2) if (t.solidAt(a._hold[k], a._hold[k + 1])) n++;
      if (n > (a._hold.length >> 1) * 0.25) continue;
      a._fell = true;
      a.prepare();
      if (!a._lw) firstLook(a);
      const comp = [];
      for (let c = 0; c < a.nc; c++) if (a.cAlive[c] && !a.cCavity[c]) comp.push(c);
      if (comp.length) fall(a, comp, [(rnd() - 0.5) * 40, 10, -20]);
    }
  }

  /** An explosive target was hit hard enough: gas goes off after a short hiss, a car burns first. */
  function arm(t) {
    const owner = t.group || t;
    owner.armed = true;
    t.armed = true;
    const e = t.explosive;
    // the whole piece: union of its slabs
    const list = t.group ? t.group.targets : [t];
    let X0 = 1e9, X1 = -1e9, Y0 = 1e9, Y1 = -1e9, zB = -1e9, zF = 1e9;
    for (const q of list) { X0 = Math.min(X0, q.X0); X1 = Math.max(X1, q.X1); Y0 = Math.min(Y0, q.Y0); Y1 = Math.max(Y1, q.Y1); zB = Math.max(zB, q.zBase); zF = Math.min(zF, q.zFront); }
    t = { X0, X1, Y0, Y1, zBase: zB, zFront: zF, kind: t.kind };
    const cx = (t.X0 + t.X1) / 2, cy = t.kind === 'vehicle' ? t.Y0 + (t.Y1 - t.Y0) * 0.45 : t.Y0 + (t.Y1 - t.Y0) * 0.5;
    const cz = (t.zBase + t.zFront) / 2;
    if (t.kind === 'vehicle') {
      fx.fire(cx + (t.X1 - t.X0) * 0.25 * (rnd() < 0.5 ? -1 : 1), t.Y0 + (t.Y1 - t.Y0) * 0.5, cz, e.delay + 6, 1.1);
      fx.fire(cx, t.Y0 + 4, cz - 2, e.delay + 3, 0.7);
    } else {
      fx.sparks(cx, cy + 6, cz, 10, [4, 2, 0.6], 80, 1);
      fx.fire(cx, cy + 4, cz, e.delay + 1.2, 0.5);
    }
    later(e.delay * (0.8 + 0.4 * rnd()), () => explode({ x: cx, y: cy, z: cz - 2, radius: e.radius, energy: e.energy, chain: true }));
  }

  // ------------------------------------------------------------------------------------------------ the API
  function hitTarget(t, X, Y, Z, R, energy, isImpact, dir) {
    // depth: only the targets whose slab lies inside the sphere
    const zNear = t.zFront, zFar = t.zBase;
    const dzDist = Z < zNear ? zNear - Z : Z > zFar ? Z - zFar : 0;
    if (dzDist >= R) return false;
    const rEff = Math.sqrt(R * R - dzDist * dzDist);
    if (X + rEff < t.X0 || X - rEff > t.X1 || Y + rEff < t.Y0 || Y - rEff > t.Y1) return false;
    const eEff = energy * (isImpact ? 1 : Math.pow(rEff / R, 1.5)) / ((t.rule && t.rule.tough) || 1);
    if (t.loose) return hitLoose(t, X, Y, Z, eEff, isImpact, dir);
    t.prepare();
    if (!t._lw) firstLook(t);
    t.worldToTexel(X, Y, tmp2);
    const rTex = rEff / t.texelWorld;
    const out = { loose: [], dust: [], dent: [], peak: 0, _in: null };
    const T = sys.trace, k0 = T && performance.now();
    t.blast(tmp2.x, tmp2.y, rTex, eEff, out, { rnd, pierce: isImpact });
    if (out.flake) flakeOff(t, out.flake, X, Y, Z, isImpact);
    const k1 = T && performance.now();
    out._in = new Set();
    for (let k = 0; k < out.loose.length; k += 2) out._in.add(out.loose[k]);
    reactions(t, out, X, Y, Z, isImpact);
    const k2 = T && performance.now();
    if (out.loose.length || out.dust.length) emit('break', { target: t, count: out.loose.length / 2 + out.dust.length });
    queueLoose(t, out.loose, X, Y, Z, R, isImpact ? 'impact' : 'blast', dir);
    if (T) T.push(['blast', +(k1 - k0).toFixed(2), 'react', +(k2 - k1).toFixed(2), 'loose', +(performance.now() - k2).toFixed(2), out.loose.length / 2, out.dust.length]);
    // loose cells are on their way out: they hold nothing any more
    const leaving = [];
    for (let k = 0; k < out.loose.length; k += 2) leaving.push(out.loose[k]);
    if (t._needSupport) {
      const comps = t.support(leaving);
      for (const comp of comps) {
        const cs = comp.filter((c) => !out._in.has(c));
        if (!cs.length) continue;
        // pushed away from the blast, harder the nearer it was
        t.cellWorld(cs[0], tmp);
        const dx = tmp.x - X, dy = tmp.y - Y, d = Math.hypot(dx, dy) + 1, k = isImpact ? 10 : 90 * Math.max(0, 1 - d / (R * 2.5));
        fall(t, cs, [dx / d * k, Math.max(0, dy / d) * k * 0.5, (Z < t.zBase ? 1 : -1) * k * 0.3]);
      }
    }
    if (t.cWall && !isImpact) loosenBricks(t, tmp2.x, tmp2.y, rTex);
    return true;
  }

  // ---- LOOSE THINGS (the objects of the rooms: a bottle, a plate, a stool, a TV, a lamp): each one is a body of
  // its own. A hit knocks it off whole (it flies, falls; glass and china burst where they land, a bottle hit by a
  // bullet bursts at once); a screen cracks and sparks, and only a blast throws it; a hanging lamp swings on its
  // cable and falls at the next hit (its light goes with it); a box spills what it held.
  const swings = [];
  function hitLoose(t, X, Y, Z, energy, isImpact, dir) {
    const L = t.loose, all = t.group && !L.ownGroup ? t.group.targets : [t];
    if (t._launched) return false;
    if (isImpact && L.hp > 1 && (t._hits = (t._hits || 0) + 1) < L.hp) { fx.sparks(X, Y, Z - 2, 6, [3.6, 2.4, 1.2], 120, 0.4); return true; }
    for (const q of all) if (q.dressPiece && !q.dressPiece.stopped) q.dressPiece.stop();
    const cx = (t.X0 + t.X1) / 2, cy = (t.Y0 + t.Y1) / 2;
    if (L.screen && (isImpact || energy < 90) && (t._cracks || 0) < 3) {
      t.prepare();
      if (!t._lw) firstLook(t);
      t._cracks = (t._cracks || 0) + 1;
      t.worldToTexel(X, Y, tmp2);
      t.crack(Math.max(0, Math.min(t.fw - 1, tmp2.x)), Math.max(0, Math.min(t.fh - 1, tmp2.y)), rnd, t._cracks >= 3 ? 0.15 : 0.6);
      fx.sparks(X, Y, Z - 2, 16, [2.0, 2.6, 3.6], 170, 0.6);
      fx.glitter(X, Y, Z - 1, 4);
      emit('break', { target: t, count: 1 });
      return true;
    }
    if (L.swing && !t._swing && energy < 140) { startSwing(t, all, dir ? dir[0] : Math.sign(cx - X) || 1, energy); fx.sparks(cx, t.Y1, Z - 2, 6, [3, 2.6, 1.4], 90, 0.3); return true; }
    // knocked off whole: along the shot, or away from the blast
    let vx, vy;
    if (isImpact) { const d = dir || [Math.sign(cx - X) || 1, 0], sp = 80 + energy * 3; vx = d[0] * sp; vy = 40 + Math.max(0, d[1]) * sp * 0.5 + 40 * rnd(); }
    else { const dx = cx - X, dy = cy - Y, d = Math.hypot(dx, dy) + 10, sp = Math.min(650, energy * 500 / d); vx = dx / d * sp; vy = Math.max(0, dy / d) * sp * 0.6 + 50 + sp * 0.25; }
    if (t._swing) stopSwing(t._swing);
    // a bottle (glass, china) shot point blank bursts where it stands
    if (isImpact && L.brk && L.brk < 100) for (const q of all) q._burst = true;
    let any = false;
    for (const q of all) any = launch(q, [vx * (0.9 + 0.2 * rnd()), vy, (rnd() - 0.5) * 20]) || any;
    if (!any) return false;
    if (L.box) for (const col of [[0.5, 0.12, 0.08], [0.85, 0.7, 0.2], [0.15, 0.3, 0.6]]) chips(cx, cy, t.zFront - 1, 5, col);
    for (const q of all) for (const Lt of q.lights) if (Lt.intensity > 0) { Lt.intensity = 0; fx.sparks(Lt.x, Lt.y, Lt.z, 10, [3, 2.6, 1.6], 120, 0.4); }
    emit('break', { target: t, count: 1 });
    return true;
  }
  /** A hanging thing starts swinging from the middle of its top: a damped pendulum (its sprites and its light). */
  function startSwing(t, all, side, energy) {
    const p = t.p;
    const px = (t.X0 + t.X1) / 2 * p, py = t.Y1 * p;
    const s = { all, ang: 0, av: side * (1.2 + Math.min(3, energy / 25)), len: Math.max(14, (t.Y1 - t.Y0) + 18) * p, px, py, t: 0,
      sprites: all.map((q) => ({ sp: q.sprite, x: q.sprite.x, y: q.sprite.y, rot: q.sprite.rot || 0 })),
      lights: [].concat(...all.map((q) => q.lights)).map((l) => ({ l, x: l.x, y: l.y })) };
    swings.push(s);
    for (const q of all) q._swing = s;
  }
  function stopSwing(s) {
    for (const e of s.sprites) { e.sp.x = e.x; e.sp.y = e.y; e.sp.rot = e.rot; }
    for (const e of s.lights) { e.l.x = e.x; e.l.y = e.y; }
    for (const q of s.all) q._swing = null;
    const i = swings.indexOf(s);
    if (i >= 0) swings.splice(i, 1);
  }
  function updateSwings(dt) {
    for (let i = swings.length - 1; i >= 0; i--) {
      const s = swings[i];
      s.t += dt;
      s.av += (-420 / s.len * Math.sin(s.ang) - s.av * 0.35) * dt;
      s.ang += s.av * dt;
      const c = Math.cos(s.ang), sn = Math.sin(s.ang);
      for (const e of s.sprites) {
        const ox = e.x - s.px, oy = e.y - s.py;
        e.sp.x = s.px + ox * c - oy * sn; e.sp.y = s.py + ox * sn + oy * c; e.sp.rot = e.rot + s.ang;
      }
      const p = s.all[0].p;
      for (const e of s.lights) {
        const ox = e.x - s.px / p, oy = e.y - s.py / p;
        e.l.x = s.px / p + ox * c - oy * sn; e.l.y = s.py / p + ox * sn + oy * c;
      }
      // it settles (and can be knocked again)
      if (s.t > 14 && Math.abs(s.av) < 0.05 && Math.abs(s.ang) < 0.02) stopSwing(s);
    }
  }

  /**
   * THE SKIN OF A WALL FLAKES OFF IN PLATES: the cells a blast cracked take the whole plate they belong to (cFlake)
   * with them; each plate (cut to pieces of at most ~24 texels) falls flat, a level thick, and the bricks are painted
   * in behind (target.paintMasonry). Render and plaster leave a powdery puff.
   */
  function flakeOff(t, cracked, X, Y, Z, isImpact, pull) {
    const plates = new Map();
    const want = new Set(cracked.map((c) => t.cFlake[c]));
    for (const c of cracked) if (!plates.has(t.cFlake[c])) plates.set(t.cFlake[c], []);
    // the rest of each plate (a small hit takes only the cracked cells)
    if (!isImpact) {
      for (let c = 0; c < t.nc; c++) if (t.cWall[c] && t.cLayer[c] === 0 && t.cAlive[c] && !t.cCavity[c] && want.has(t.cFlake[c])) plates.get(t.cFlake[c]).push(c);
    } else {
      for (const c of cracked) plates.get(t.cFlake[c]).push(c);
    }
    let n = 0;
    for (const cells of plates.values()) {
      // pieces of at most ~24 x 24 texels
      const parts = new Map();
      for (const c of cells) { const k = ((t.cCy[c] / 22) | 0) * 1024 + ((t.cCx[c] / 22) | 0); if (!parts.has(k)) parts.set(k, []); parts.get(k).push(c); }
      for (const part of parts.values()) {
        // (past ~24 plates a blast only bares the bricks: no more falling plates to copy)
        const cap = n < 24 ? capture(t, part, false, false, true) : null;
        for (const c of part) t.paintMasonry(c);
        if (!cap) continue;
        n++;
        t.cellWorld(part[0], tmp);
        const dx = tmp.x - X, d = Math.abs(dx) + 8;
        if (pull) { const v = pull(tmp.x, tmp.y, tmp.z); queue.push({ cap, vx: v[0], vy: v[1], vz: v[2], va: (rnd() - 0.5) * 5 }); continue; }
        queue.push({ cap, vx: dx / d * (20 + 60 * rnd()), vy: 10 + 40 * rnd(), vz: -(20 + 70 * rnd()), va: (rnd() - 0.5) * 5 });
      }
    }
    if (n) fx.dust(X, Y, Math.min(Z, t.zBase - 2), Math.min(8, 1 + n), MATERIALS.yeso.dust, 10, 14);
  }

  /**
   * AROUND THE HOLE THE BRICKS COME LOOSE: bricks of a wall near the blast that lost most of their joints but are
   * still held stick out a level (target.dislodge), and some of them drop on their own a moment later - a trickle of
   * bricks for a couple of seconds after the blast.
   */
  function loosenBricks(t, cx, cy, r) {
    const R2 = (r * 1.6) * (r * 1.6);
    let drips = 0;
    for (let c = 0; c < t.nc && drips < 14; c++) {
      if (!t.cWall[c] || t.cLayer[c] !== 1 || !t.cAlive[c] || t.cCavity[c] || t.cQueued[c]) continue;
      const dx = t.cCx[c] - cx, dy = t.cCy[c] - cy;
      if (dx * dx + dy * dy > R2) continue;
      let broken = 0, all = 0;
      for (let k = t.adjStart[c]; k < t.adjStart[c + 1]; k++) { all++; if (t.eHp[t.adjE[k]] <= 0) broken++; }
      if (!all || broken * 2 < all) continue;
      t.dislodge(c);
      if (rnd() < 0.55) {
        drips++;
        later(0.2 + 2.6 * rnd() * rnd(), () => {
          if (!t.cAlive[c] || t.cCavity[c] || t.cQueued[c]) return;
          t.cellWorld(c, tmp);
          enqueue({ t, cells: [c], vx: (rnd() - 0.5) * 20, vy: 0, vz: -(10 + 30 * rnd()), va: (rnd() - 0.5) * 6, cavity: true });
          fx.dust(tmp.x, tmp.y, tmp.z - 1, 1, MATERIALS.ladrillo.dust, 6, 4);
          chips(tmp.x, tmp.y, tmp.z, 3, [0.4, 0.18, 0.12]);
        });
      }
    }
  }

  /** Little lit chips (bits of brick, render, glass) that fly and fall. */
  function chips(X, Y, Z, n, color) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, sp = 40 + 120 * rnd();
      engine.scene.spawn({ x: X, y: Y, z: Z - 1, vx: Math.cos(a) * sp, vy: Math.abs(Math.sin(a)) * sp * 0.8 + 20, life: 0.6 + 0.8 * rnd(),
        size: [1.3, 1.1], color, alpha: [1, 1], gravity: 420, drag: 0.6, shape: 'pixel', lit: true, blend: 'alpha' });
    }
  }
  sys.chips = chips;

  /**
   * Hit every target in reach, nearest slab (in depth) first. A big solid slab between the blast and a target
   * shields it (a wall keeps the blast out of the room behind it, the body of a car its far side) - unless the
   * blast has already knocked a hole through it at that point.
   */
  function hitAll(list, X, Y, Z, R, E, isImpact, dir, deferred) {
    const near = [];
    for (const t of list) {
      const dzDist = Z < t.zFront ? t.zFront - Z : Z > t.zBase ? Z - t.zBase : 0;
      if (dzDist >= R || X + R < t.X0 || X - R > t.X1 || Y + R < t.Y0 || Y - R > t.Y1) continue;
      near.push({ t, dz: dzDist });
    }
    near.sort((a, b) => a.dz - b.dz);
    const job = { near, i: 0, X, Y, Z, R, E, isImpact, dir, any: false };
    if (deferred) { jobs.push(job); return true; }
    // a hit now (a bullet): a big slab whose cells are not built yet (a wall behind a sign: ~20 ms) is left to a
    // budgeted job of the next frames, the rest is hit at once
    const later = near.filter((q) => !q.t.ready && q.t.fw * q.t.fh > 20000);
    if (later.length) {
      job.near = near.filter((q) => !later.includes(q));
      jobs.push({ near: later, i: 0, X, Y, Z, R, E, isImpact, dir, any: false });
    }
    runJob(job, Infinity);
    return job.any || later.length > 0;
  }

  /** Work through a blast job, nearest slab first, until the time budget is spent. Returns true when done. */
  function runJob(job, budget) {
    const t0 = performance.now();
    const { near, X, Y, Z, R, E, isImpact, dir } = job;
    while (job.i < near.length) {
      if (job.i > 0 && performance.now() - t0 > budget) return false;
      const { t, dz } = near[job.i];
      // a slab whose cells are not built yet is built over the next frames (a big wall takes ~20 ms in all)
      // (and once built, it is broken in a later frame if the build used up this one)
      if (!t.ready && (!t.prepareSome(Math.max(0.5, budget - (performance.now() - t0))) || performance.now() - t0 > budget)) return false;
      let shield = 1;
      if (dz > 0.5) {
        const behind = Z < t.zFront;
        for (let j = 0; j < job.i; j++) {
          const s = near[j].t;
          if (s.fw * s.fh < 1500 || near[j].dz >= dz) continue;
          const between = behind ? s.zBase <= t.zFront + 0.5 : s.zFront >= t.zBase - 0.5;
          if (between && s.solidAt(X, Y)) shield *= 0.3;
        }
      }
      job.i++;
      if (shield < 0.05) continue;
      const th = performance.now();
      job.any = hitTarget(t, X, Y, Z, R, E * shield, isImpact, dir) || job.any;
      if (sys.trace) sys.trace.push([t.name, t.nc, +(performance.now() - th).toFixed(2)]);
    }
    return true;
  }
  const jobs = [];

  // ---- FIRE THAT SPREADS: every fire licks the things round it (upwards most), and what burns there (awnings, wood,
  // cardboard, plastic, signs, cars) catches - a new, smaller fire a cell further on, for a few seconds. Where it
  // burns, it chars. A few generations at most and at most SPREAD_CAP fires at once, then it dies out.
  const SPREAD_CAP = 9, SPREAD_GEN = 4;
  function burnableAt(X, Y, Z) {
    for (const t of sys.targets) {
      if (!t.ready || Z < t.zFront - 16 || Z > t.zBase + 16 || X < t.X0 || X > t.X1 || Y < t.Y0 || Y > t.Y1) continue;
      t.worldToTexel(X, Y, tmp2);
      const tx = Math.floor(tmp2.x), ty = Math.floor(tmp2.y);
      if (tx < 0 || ty < 0 || tx >= t.fw || ty >= t.fh) continue;
      const c = t.cellOf[ty * t.fw + tx];
      if (c >= 0 && MATERIAL_LIST[t.cMat[c]].burns) return t;
    }
    return null;
  }
  function spreadFires(dt) {
    const fires = fx.fireList;
    for (let i = 0; i < fires.length; i++) {
      const f = fires[i];
      if ((f.lick = (f.lick === undefined ? 0.8 : f.lick) - dt) > 0) continue;
      f.lick = 0.7 + 0.6 * rnd();
      const gen = f.gen || 0;
      // char what it stands on / in front of
      for (const t of sys.targets) {
        if (!t.ready || f.z < t.zFront - 16 || f.z > t.zBase + 16 || f.x < t.X0 - 20 || f.x > t.X1 + 20 || f.y + 30 < t.Y0 || f.y > t.Y1) continue;
        t.worldToTexel(f.x, f.y + 6 * f.size, tmp2);
        t.scorch(tmp2.x, tmp2.y, 12 * f.size * t.p / t.k, 0.22);
      }
      if (gen >= SPREAD_GEN || fires.length >= SPREAD_CAP || f.t > f.life - 1.5) continue;
      // a lick of flame: catches what burns there
      const X = f.x + (rnd() - 0.5) * 50 * f.size, Y = f.y + 2 + rnd() * 36 * f.size;
      let near = false;
      for (const g of fires) if (Math.abs(g.x - X) < 16 && Math.abs(g.y - Y) < 16 && Math.abs(g.z - f.z) < 24) { near = true; break; }
      if (near || !burnableAt(X, Y, f.z)) continue;
      const g = fx.fire(X, Y, f.z, 3 + 4 * rnd(), Math.max(0.45, f.size * (0.75 + 0.2 * rnd())));
      if (g) { g.gen = gen + 1; emit('ignite', { x: X, y: Y, z: f.z }); }
    }
  }

  /**
   * An explosion at a world point.
   * @param {{x: number, y: number, z: number, radius?: number, energy?: number, chain?: boolean, quiet?: boolean, crater?: boolean}} e
   *        radius in world px (default 60 = 1.4 m), energy 100 = a grenade; quiet = no fireball (pure damage);
   *        color = [r, g, b] the colour of its flash, fireball, flames and sparks (each weapon / power its own)
   */
  function explode(e) {
    const t0 = performance.now();
    const X = e.x, Y = e.y, Z = e.z, R = e.radius || 60, E = e.energy === undefined ? 100 : e.energy;
    sys.stats.explosions++;
    // (what is built only when something breaks into it: the rooms of the shops, the upper storeys)
    for (const h of sys.blastHooks) h(X, Y, Z, R);
    if (e.quiet && e.crater && sys.craters) sys.craters.blast(X, Y, Z, R, E);
    if (!e.quiet) {
      fx.explosion(X, Y, Z, R, E, e.color); voxelSmoke(X, Y, Z, R, E); bounceLight(X, Y, Z, R, E); flashCasters(X, Z, R, 0.6);
      if (sys.smoke) {
        // the fireball (fuel burning into heat: it rolls up into a mushroom) and the big smoke that climbs and stays
        const k = Math.min(2.5, E / 100);
        sys.smoke.emit({ x: X, y: Y + 6, z: Z, r: R * 0.55, fuel: 16 * k, heat: 30 * k, soot: 4 * k, push: R * 1.6, up: 60, dur: 0.2 });
        sys.smoke.emit({ x: X, y: Y + 12, z: Z - 4, r: R * 0.75, soot: 9 * k, heat: 8 * k, up: 30, dur: 1.3 });
      }
      fx.shockDust(X, sys.groundAt(X, Z, Y), Z, R, E);
      if (sys.craters && e.crater !== false) sys.craters.blast(X, Y, Z, R, E);
    }
    phys.blast(X, Y, Z, R * 1.8, E * 4);
    // the flash, the push and the shake are now; the slabs break over the next update(s) within the time budget
    hitAll(sys.targets, X, Y, Z, R, E, false, null, opts.immediate !== true);
    // the shake: stronger near the camera's plane and the middle of the frame
    const cam = engine.camera;
    const dist = Math.abs(Z) / 260 + Math.abs(X - cam.x) / 700;
    const strength = Math.min(1.5, (E / 100) * (R / 60) / (1 + dist));
    // (a quiet blast - pure damage, a power's own - leaves the camera to whoever set it off)
    if (!e.quiet) emit('shake', { strength, x: X, y: Y, z: Z });
    emit('explode', { x: X, y: Y, z: Z, radius: R, energy: E, chain: !!e.chain, quiet: !!e.quiet });
    sys.stats.lastExplodeMs = performance.now() - t0;
  }

  /**
   * SMOKE THAT STARTS AS VOXELS: the first puffs of a blast are little stacks of flat layers (the same lonchas as
   * everything else: chunky, pixel-sharp, lit and shadowed like a wall), that rise and swell; each one hands over
   * to a soft particle of its size when it dies, so the cloud goes from voxels to smooth smoke in about a second.
   */
  function voxelSmoke(X, Y, Z, R, E) {
    // a thick column of opaque voxels: they burst out, slow down, swell, rise and shrink away over 2 - 4 s; they
    // billow towards the street (out of a shop through its front), where they are seen
    const n = Math.min(40, Math.round(12 + 16 * E / 100)), out = Z > 28 ? 1.6 : 1;
    for (let k = 0; k < n; k++) {
      const ang = rnd() * Math.PI * 2, sp = R * (0.3 + 1.1 * rnd());
      const half = (rnd() < 0.45 ? 12 : 6) * (0.6 + 0.6 * rnd()) * Math.min(1.5, 0.7 + R / 140);
      sys.smokeVoxel(X + Math.cos(ang) * R * 0.2, Y + 6 + rnd() * R * 0.3, Z - 3 - rnd() * 12, half,
        [Math.cos(ang) * sp, Math.abs(Math.sin(ang)) * sp * 0.6 + 30, -(20 + 70 * rnd()) * out], 1.8 + 2.2 * rnd());
    }
  }

  /**
   * HARD SHADOWS FROM A BLAST: for the moment of the flash, the things around it (props, stalls, cars, signs, lamp
   * posts) cast shadows on the walls (the engine's caster planes: CASTER_Z), then go back to how the street had them.
   */
  const CASTER_PLANES = [0, -72, 25.6, 96];
  function flashCasters(X, Z, R, life) {
    let n = 0;
    for (const t of sys.targets) {
      if (n >= 40 || t.kind === 'building' || t.sprite.caster >= 0 || t._launched) continue;
      if (Math.abs((t.X0 + t.X1) / 2 - X) > R * 4 || Math.abs((t.zBase + t.zFront) / 2 - Z) > R * 2) continue;
      const zc = (t.zBase + t.zFront) / 2;
      let c = -1, best = 24;
      for (let k = 0; k < 4; k++) if (Math.abs(CASTER_PLANES[k] - zc) < best) { best = Math.abs(CASTER_PLANES[k] - zc); c = k; }
      if (c < 0) continue;
      const s = t.sprite;
      s.caster = c; n++;
      later(life, () => { if (s.caster === c) s.caster = -1; });
    }
  }

  /**
   * The blast lights the street like a real light source would after bouncing: besides the flash, short-lived
   * fill lights on the surfaces it hits (the wall behind, the ground under it), tinted by what they are made of -
   * a cheap one-bounce stand-in for ray-traced light. Uses the dynamic light budget of fx.js.
   */
  function bounceLight(X, Y, Z, R, E) {
    const k = Math.min(2, E / 100);
    // the wall behind the blast: the nearest facade wall face within reach
    let wall = null;
    for (const w of sys.walls) if (w.z > Z - 2 && w.z - Z < R * 2 && X >= w.x0 && X <= w.x1 && (!wall || w.z < wall.z)) wall = w;
    if (wall) {
      const c = surfaceColor(wall.target, X, Y);
      fx.glowLight(X, Y + R * 0.4, wall.z - 14, [c[0], c[1], c[2]], 2.2 * k, Math.min(R * 5, 420), 0.5);
    }
    const c = [1, 0.7, 0.45];
    fx.glowLight(X, sys.groundAt(X, Z, Y) + 6, Z - 20, c, 1.4 * k, Math.min(R * 4, 360), 0.4);
  }
  /** fireball light reflected by the colour of a slab at (X, Y): orange x albedo, normalised */
  function surfaceColor(t, X, Y) {
    const q = t.worldToTexel(X, Y, { x: 0, y: 0 });
    const tx = Math.max(0, Math.min(t.fw - 1, q.x | 0)), ty = Math.max(0, Math.min(t.fh - 1, q.y | 0));
    const sd = t.sprite.tex.data, i = ((t.fr.y + ty) * sd.w + t.fr.x + tx) * 4;
    const r = 0.4 + sd.albedo[i] / 255, g = 0.4 + sd.albedo[i + 1] / 255, b = 0.4 + sd.albedo[i + 2] / 255;
    const m = Math.max(r, g, b);
    return [r / m, 0.55 * g / m, 0.3 * b / m];
  }

  /**
   * A small hit (a bullet, a thrown brick): chips a few cells, sparks on metal, shatters glass, pops neon.
   * @param {{x: number, y: number, z: number, dir?: number[], energy?: number, radius?: number, target?: Target}} e
   */
  function impact(e) {
    const E = e.energy === undefined ? 30 : e.energy;
    const R = e.radius || 2.5 + Math.sqrt(E) * 0.35;
    const X = e.x, Y = e.y, Z = e.z;
    for (const h of sys.blastHooks) h(X, Y, Z, R);
    phys.blast(X, Y, Z, R * 3, E * 3);
    const any = hitAll(e.target ? [e.target] : sys.targets, X, Y, Z, R, E, true, e.dir);
    if (!any) fx.sparks(X, Y, Z, 4, [3, 2.4, 1.6], 120, 0.3);
    return any;
  }

  /**
   * Cut along a world segment at depth z (a blade, a laser): cells on the line go, what is left without support falls.
   * @param {{x0: number, y0: number, x1: number, y1: number, z: number, width?: number, depth?: number, energy?: number,
   *          lazy?: boolean}} e  width: half width in world px (default 1.5); depth: how far in z the cut reaches
   *        (default 20); energy > 0: what it cuts loose falls even from a building; lazy: unbuilt slabs wait
   */
  function cut(e) {
    const w = e.width || 1.5, depth = e.depth || 20, energy = e.energy || 0;
    for (const t of sys.targets) {
      if (e.z < t.zFront - depth || e.z > t.zBase + depth) continue;
      const xa = Math.min(e.x0, e.x1) - w, xb = Math.max(e.x0, e.x1) + w, ya = Math.min(e.y0, e.y1) - w, yb = Math.max(e.y0, e.y1) + w;
      if (xb < t.X0 || xa > t.X1 || yb < t.Y0 || ya > t.Y1) continue;
      // (lazy: a slab not built yet is built a little at a time and cut by a later call - a sweeping beam)
      if (e.lazy && !t.ready && !t.prepareSome(1)) continue;
      t.prepare();
      if (!t._lw) firstLook(t);
      const a = t.worldToTexel(e.x0, e.y0, { x: 0, y: 0 }), b = t.worldToTexel(e.x1, e.y1, { x: 0, y: 0 });
      const out = { loose: [], dust: [], dent: [], peak: 0 };
      t.cutCells(a.x, a.y, b.x, b.y, w / t.texelWorld, out);
      out._in = new Set();
      // (a sweeping beam cuts many times a second: it leaves a trickle of dust, not a cloud per cut)
      sys.dustless = !!e.lazy;
      reactions(t, out, (e.x0 + e.x1) / 2, (e.y0 + e.y1) / 2, e.z, true);
      sys.dustless = false;
      // a strong cut (energy) brings down what it cuts loose even from a building (up to ~1500 cells at once)
      if (energy > 0) t.holdOverride = 1500;
      queueFalling(t);
      t.holdOverride = 0;
    }
  }

  /**
   * TEAR - a magnet, a harpoon, a pushing wave: call it every frame while it pulls. Whatever lies within r of (x, y)
   * near depth z is put under tension (force per second, falling off to the edge), towards e.point (a magnet) or
   * along e.dir (a harpoon, a wave). The joints wear in proportion, so the WEAKEST GIVE FIRST: a window loses its
   * glass, then its putty and wood, its metal frame bends (dents) and only then tears off in bits; a wall sheds its
   * skin in plates, then its bricks one by one from the edge. What comes away flies off as SMALL pieces (a cell or a
   * small clump) towards the point / along dir - never the whole piece (launch() is that). Within ~2 ms a call and
   * at most ~24 pieces; the rest keeps its tension for the next frames.
   * @param {{x: number, y: number, z?: number, r?: number, point?: number[], dir?: number[], force?: number, dt?: number}} e
   *        r world px (default 40); point [x, y, z] or dir [dx, dy, dz]; force ~ 100 a hand's pull, 400 a strong
   *        magnet (per second); dt seconds of this frame (default 1/60)
   * @returns {number} the pieces torn off by this call
   */
  function tear(e) {
    const X = e.x, Y = e.y, Z = e.z || 0, r = e.r || 40, force = e.force === undefined ? 150 : e.force, F = force * (e.dt || 1 / 60);
    const speed = Math.min(520, 60 + 0.9 * force);
    // the velocity a piece leaves with: towards the point (faster the nearer it already is) or along dir
    const pull = (px, py, pz) => {
      if (e.point) {
        const dx = e.point[0] - px, dy = e.point[1] - py, dz = (e.point[2] || 0) - pz, d = Math.hypot(dx, dy, dz) + 1;
        return [dx / d * speed + (rnd() - 0.5) * 30, dy / d * speed + 20 + 20 * rnd(), dz / d * speed];
      }
      const D = e.dir || [0, 0, -1], l = Math.hypot(D[0], D[1], D[2] || 0) || 1;
      return [D[0] / l * speed + (rnd() - 0.5) * 40, D[1] / l * speed + 20 * rnd(), (D[2] || 0) / l * speed];
    };
    let torn = 0;
    const t0 = performance.now();
    for (const t of sys.targets) {
      if (torn >= 24 || performance.now() - t0 > 2) break;
      const dzD = Z < t.zFront ? t.zFront - Z : Z > t.zBase ? Z - t.zBase : 0;
      if (dzD > r || X + r < t.X0 || X - r > t.X1 || Y + r < t.Y0 || Y - r > t.Y1) continue;
      if (!t.ready && !t.prepareSome(0.5)) continue;
      if (!t._lw) firstLook(t);
      torn += tearTarget(t, X, Y, Z, Math.sqrt(r * r - dzD * dzD), F, pull, 24 - torn);
    }
    return torn;
  }

  function tearTarget(t, X, Y, Z, r, F, pull, budget) {
    const tens = t.cTens || (t.cTens = new Float32Array(t.nc));
    const q = t.worldToTexel(X, Y, { x: 0, y: 0 }), rT = r / t.texelWorld;
    const { gw, gh, gStart, gCells } = t, G = 16;
    const gx0 = Math.max(0, Math.floor((q.x - rT) / G)), gx1 = Math.min(gw - 1, Math.floor((q.x + rT) / G));
    const gy0 = Math.max(0, Math.floor((q.y - rT) / G)), gy1 = Math.min(gh - 1, Math.floor((q.y + rT) / G));
    const flakes = [], rips = [];
    for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) for (let k = gStart[gy * gw + gx]; k < gStart[gy * gw + gx + 1]; k++) {
      const c = gCells[k];
      if (!t.cAlive[c] || t.cQueued[c]) continue;
      const dx = t.cCx[c] - q.x, dy = t.cCy[c] - q.y, d = Math.sqrt(dx * dx + dy * dy);
      if (d > rT) continue;
      const f = F * (1 - d / rT) * (0.7 + 0.6 * rnd());
      tens[c] += f;
      // its joints wear: the weakest let go first
      for (let a = t.adjStart[c]; a < t.adjStart[c + 1]; a++) {
        const ed = t.adjE[a];
        if (t.eHp[ed] <= 0) continue;
        t.eHp[ed] -= f * 0.5;
        if (t.eHp[ed] <= 0) { t._needSupport = true; t._seeds.push(t.eA[ed], t.eB[ed]); }
      }
      if (t.cWall[c] && t.cLayer[c] === 0 && !t.cCavity[c]) {
        if (tens[c] > MATERIAL_LIST[t.cMat[c]].strength) flakes.push(c);
        continue;
      }
      const m = t.cWall[c] && !t.cCavity[c] ? MATERIALS.ladrillo : MATERIAL_LIST[t.cMat[c]];
      // metal bends (dents) under the pull before it tears
      if (m.fracture === 'bend' && tens[c] > m.strength * 0.45 && !(t.cBent && t.cBent[c])) {
        (t.cBent || (t.cBent = new Uint8Array(t.nc)))[c] = 1;
        t.dentCell(c, 2, 0.75);
      }
      if (tens[c] > m.strength * (t.cAnchor[c] ? 1.6 : 1)) rips.push(c);
    }
    let n = 0;
    if (flakes.length) flakeOff(t, flakes, X, Y, Z, true, pull);
    // the cells pulled hard enough come away, a cell or a small clump of one material at a time
    rips.sort((a, b) => tens[b] - tens[a]);
    const taken = new Set();
    for (const c of rips) {
      if (n >= budget || taken.has(c) || !t.cAlive[c] || t.cQueued[c]) continue;
      const cells = [c];
      taken.add(c);
      const want = 1 + Math.floor(rnd() * Math.min(3, MATERIAL_LIST[t.cMat[c]].clump));
      for (let a = t.adjStart[c]; a < t.adjStart[c + 1] && cells.length < want; a++) {
        const ed = t.adjE[a], o = t.eA[ed] === c ? t.eB[ed] : t.eA[ed];
        if (!taken.has(o) && t.cAlive[o] && t.cMat[o] === t.cMat[c] && tens[o] > MATERIAL_LIST[t.cMat[o]].strength * 0.6) { taken.add(o); cells.push(o); }
      }
      t.cellWorld(c, tmp);
      const v = pull(tmp.x, tmp.y, tmp.z);
      enqueue({ t, cells, vx: v[0], vy: v[1], vz: v[2], va: (rnd() - 0.5) * 8, cavity: t.kind === 'building' && !!t.cWall[c] });
      n++;
    }
    if (n) {
      t.cellWorld(rips[0], tmp);
      const m = MATERIAL_LIST[t.cMat[rips[0]]] || MATERIALS.yeso;
      if (m.dust && rnd() < 0.4) fx.dust(tmp.x, tmp.y, tmp.z - 1, 1, m.dust, 8, 6);
      if (m.spark && rnd() < 0.5) fx.sparks(tmp.x, tmp.y, tmp.z - 1, 3, m.spark, 120, 0.4);
      if (m.fracture === 'shatter') fx.glitter(tmp.x, tmp.y, tmp.z, 4);
      if (m.fracture === 'pop') pop(t, rips[0]);
    }
    // what lost its hold comes away too - in small pieces, towards the pull
    if (t._needSupport) {
      for (const comp of t.support()) {
        for (let k = 0; k < comp.length; k += 3) {
          const cells = comp.slice(k, k + 3);
          t.cellWorld(cells[0], tmp);
          const v = pull(tmp.x, tmp.y, tmp.z);
          if (n < budget) { enqueue({ t, cells, vx: v[0] * 0.7, vy: v[1] * 0.7, vz: v[2] * 0.7, va: (rnd() - 0.5) * 6, cavity: false }); n++; }
          else fall(t, comp.slice(k), [v[0] * 0.5, v[1] * 0.5, v[2] * 0.5]);
          if (n >= budget) break;
        }
      }
    }
    return n;
  }

  /**
   * FRAGMENTS: a piece (an atlas piece, not a chunk) that hits hard breaks into smaller ones by its material - glass
   * bursts into shards and glitter, wood splits into splinters along its length, brick and plaster crumble, metal
   * only bends at the first hard knock and comes apart in two at the next. Two generations at most; bits of fewer
   * than 5 texels become chips (particles); nothing breaks when the body pool is 85 % full.
   */
  sys._fragment = (i, impact) => {
    if (phys.awake + phys.asleep > phys.max * 0.85) return false;
    const b = phys.body(i);
    if (!b || b.tex || b.kind !== 0 || b.cell < 0 || b.gen >= 2) return false;
    const m = MATERIAL_LIST[b.mat];
    if (m.fracture === 'bend' && phys.knock(i) < 2) return false;
    const r = atlas.rect(b.cell), A = atlas.sd.albedo, N = atlas.sd.normal, E = atlas.sd.emissive, AW = atlas.sd.w;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let v = 0; v < r.s; v++) for (let u = 0; u < r.s; u++) if (A[((r.y + v) * AW + r.x + u) * 4 + 3]) { if (u < x0) x0 = u; if (u > x1) x1 = u; if (v < y0) y0 = v; if (v > y1) y1 = v; }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (x1 < 0 || (w < 6 && h < 6)) return false;
    // how it breaks: shards, splinters along the long side, crumbs, or two halves of metal
    let gw, gh;
    if (m.fracture === 'shatter') { gw = 3; gh = 3; }
    else if (m.fracture === 'splinter') { if (w >= h) { gw = Math.max(4, w >> 1); gh = 2; } else { gw = 2; gh = Math.max(4, h >> 1); } }
    else if (m.fracture === 'bend') { if (w >= h) { gw = Math.ceil(w / 2); gh = h; } else { gw = w; gh = Math.ceil(h / 2); } }
    else { gw = Math.max(3, Math.ceil(w / 2.5)); gh = Math.max(3, Math.ceil(h / 2.5)); }
    const c = Math.cos(b.a), sn = Math.sin(b.a), tw = b.texelWorld || 1, half = r.s / 2;
    phys.remove(i);
    let small = 0;
    for (let ty = y0; ty <= y1; ty += gh) for (let tx = x0; tx <= x1; tx += gw) {
      const pw = Math.min(gw, x1 + 1 - tx), ph = Math.min(gh, y1 + 1 - ty), px = new Uint8Array(pw * ph * 12);
      let k = 0;
      for (let v = 0; v < ph; v++) for (let u = 0; u < pw; u++) {
        const si = ((r.y + ty + v) * AW + r.x + tx + u) * 4, o = (v * pw + u) * 12;
        if (!A[si + 3]) continue;
        k++;
        px[o] = A[si]; px[o + 1] = A[si + 1]; px[o + 2] = A[si + 2]; px[o + 3] = 255;
        px[o + 4] = N[si]; px[o + 5] = N[si + 1]; px[o + 6] = N[si + 2]; px[o + 7] = N[si + 3];
        px[o + 8] = E[si]; px[o + 9] = E[si + 1]; px[o + 10] = E[si + 2];
      }
      if (!k) continue;
      const ux = (tx + pw / 2 - half) * tw, uy = (half - ty - ph / 2) * tw;
      const X = b.x + ux * c - uy * sn, Y = b.y + ux * sn + uy * c;
      if (k < 5) { small++; continue; }
      const sp = 30 + impact * 0.25 * rnd(), ang = Math.atan2(uy, ux) + (rnd() - 0.5);
      queue.push({ cap: { w: pw, h: ph, px, mat: b.mat, x: X, y: Y + 1, z: b.z, tw, gen: b.gen + 1, tag: b.tag },
        vx: b.vx * 0.5 + Math.cos(ang) * sp, vy: Math.abs(b.vy) * 0.3 + Math.abs(Math.sin(ang)) * sp * 0.6, vz: b.vz * 0.5 + (rnd() - 0.5) * 30, va: (rnd() - 0.5) * 12 });
    }
    // the chips take the colour of the piece (its first texel, in linear light)
    let ci = ((r.y + y0) * AW + r.x + x0) * 4;
    for (let v = 0; v < r.s * r.s && !A[ci + 3]; v++) ci = ((r.y + ((v / r.s) | 0)) * AW + r.x + (v % r.s)) * 4;
    const col = [Math.pow(A[ci] / 255, 2.2), Math.pow(A[ci + 1] / 255, 2.2), Math.pow(A[ci + 2] / 255, 2.2)];
    if (small) chips(b.x, b.y + 1, b.z, Math.min(12, small * 2), m.fracture === 'shatter' ? [0.9, 1, 1.1] : col);
    if (m.fracture === 'shatter') fx.glitter(b.x, b.y + 2, b.z, 6);
    if (m.dust) fx.dust(b.x, b.y, b.z - 1, 1, m.dust, 6, 6);
    if (m.spark) fx.sparks(b.x, b.y + 1, b.z, 3, m.spark, 100, 0.5);
    return true;
  };

  /** CRUSH: the pieces within r of (x, y, z) are struck hard (the ball of a magnet slamming into them): they break up. */
  function crush(e) {
    let n = 0;
    for (const i of phys.near(e.x, e.y, e.z || 0, e.r || 20, 24)) if (sys._fragment(i, e.impact || 320)) n++;
    return n;
  }

  /**
   * Tear a whole slab off (everything still on it) and throw it with v = [vx, vy, vz]: it flies as one piece (or as
   * a few slabs if it is very big). Powers use it to lift a car or suck a sign in. Returns false if nothing was left.
   * o: as fall() ({ rubble: true }: a storey coming down).
   */
  /**
   * Tear the cells of slab t inside the world box (x0, y0) - (x1, y1) off it, and let them fall with push = [vx, vy, vz]:
   * in big slabs of about 2.5 m that fall together (a storey coming down). Returns the number of cells.
   */
  function dropRegion(t, x0, y0, x1, y1, push, o = { rubble: true }) {
    if (t.rule && t.rule.tough) return 0;
    if (o.rubble) t._rubble = true;
    t.prepare();
    if (!t._lw) firstLook(t);
    const cells = [];
    for (let c = 0; c < t.nc; c++) {
      if (!t.cAlive[c] || t.cCavity[c] || t.cQueued[c]) continue;
      t.cellWorld(c, tmp);
      if (tmp.x >= x0 && tmp.x <= x1 && tmp.y >= y0 && tmp.y <= y1) cells.push(c);
    }
    if (cells.length) fall(t, cells, push, o);
    return cells.length;
  }

  /**
   * LOOSE PIECES ORBITING A POINT (a magnet): every body is pulled to a ring round (X, Y, Z) and carried round it,
   * slowly, by physics - gravity still acts, so the heavier ones (density x size) lag, swing out and sag; dt seconds.
   * o: radius (px, default 40), spin (rad / s, default 1.4), grip (how hard it holds, default 1).
   */
  function orbit(bodies, X, Y, Z, dt, o = {}) {
    const R0 = o.radius || 40, w = o.spin || 1.4, grip = o.grip || 1, now = performance.now() / 1000;
    bodies.forEach((i, k) => {
      const b = phys.body(i);
      if (!b || b.kind !== 0) return;
      const m = Math.max(0.25, MATERIAL_LIST[b.mat].density * b.hw * b.hh * 0.05), lag = 1 / Math.sqrt(m);
      const dx = b.x - X, dy = (b.y - Y) / 0.75, d = Math.hypot(dx, dy) + 1e-3;
      const ring = R0 + 22 * ((k * 0.618) % 1) + bodies.length * 0.25;
      const radial = (ring - d) * 2.6, tang = w * ring * (0.8 + 0.4 * ((k * 0.37) % 1));
      const tvx = (dx / d) * radial - (dy / d) * tang, tvy = ((dy / d) * radial + (dx / d) * tang) * 0.75;
      const tvz = (Z + Math.sin(k * 1.7 + now * w) * 10 - b.z) * 1.5;
      const a = Math.min(1, dt * 2.4 * lag * grip);
      phys.wake(i);
      // most of their weight is held (the heavy sag more)
      phys.vel(i, b.vx + (tvx - b.vx) * a, b.vy + (tvy - b.vy) * a + 412 * dt * (0.55 + 0.4 * Math.min(1, lag)), b.vz + (tvz - b.vz) * a);
    });
  }
  /** Throw bodies along (dx, dy) at speed px/s: the heavier go slower and drop sooner (they weigh). */
  function fling(bodies, dx, dy, speed, spread = 100) {
    for (const i of bodies) {
      const b = phys.body(i);
      if (!b || b.kind !== 0) continue;
      const m = Math.max(0.25, MATERIAL_LIST[b.mat].density * b.hw * b.hh * 0.05), k = 1 / (0.5 + 0.5 * Math.sqrt(m));
      phys.wake(i);
      phys.vel(i, dx * speed * k + (rnd() - 0.5) * spread, dy * speed * k + 40 + (rnd() - 0.5) * spread, (rnd() - 0.5) * spread * 0.6);
    }
  }

  function launch(t, v, o) {
    if (t._launched || (t.rule && t.rule.tough)) return false;
    for (const q of t.group ? t.group.targets : [t]) if (q.dressPiece && !q.dressPiece.stopped) q.dressPiece.stop();
    t.prepare();
    if (!t._lw) firstLook(t);
    const comp = [];
    for (let c = 0; c < t.nc; c++) if (t.cAlive[c] && !t.cCavity[c] && !t.cQueued[c]) comp.push(c);
    if (!comp.length) return false;
    t._launched = true;
    if (t.kind === 'explosive' && !(t.group || t).armed) arm(t);
    fall(t, comp, v, o);
    return true;
  }

  /**
   * Throw a grenade: a body that bounces (walls, ground, piles) and explodes when its fuse runs out.
   * @param {{x: number, y: number, z: number, vx: number, vy: number, vz: number, fuse?: number, radius?: number, energy?: number,
   *          contact?: boolean}} g  contact = goes off on the first hard bounce (an impact grenade)
   * @returns {number} body index
   */
  function throwGrenade(g) {
    const i = phys.add({ x: g.x, y: g.y, z: g.z, vx: g.vx, vy: g.vy, vz: g.vz, a: 0, va: (rnd() - 0.5) * 14, hw: 2.6, hh: 3.2,
      mat: MATERIALS.metal.id, cell: 0, kind: 1, fuse: g.fuse === undefined ? 1.6 : g.fuse, texelWorld: 1, drag: 0.05,
      onDone: (X, Y, Z) => { contact.delete(i); explode({ x: X, y: Y + 3, z: Z, radius: g.radius || 64, energy: g.energy === undefined ? 100 : g.energy }); } });
    if (i >= 0 && g.contact) contact.add(i);
    return i;
  }
  const contact = new Set();

  /**
   * What is under a point of the canvas: the nearest destructible texel along the view ray.
   * @param {number} cssX @param {number} cssY  CSS px inside the canvas
   * @returns {{x: number, y: number, z: number, target: Target}|null}
   */
  function pick(cssX, cssY) {
    let best = null;
    for (const t of sys.targets) {
      const zPlane = t.kind === 'building' ? t.zBase - 4 * t.perLevel : (t.zBase + t.zFront) / 2;
      const w = engine.unproject(cssX, cssY, zPlane);
      const code = t.solidAt(w.x, w.y);
      if (!code) continue;
      const z = t.zOfCode(code - 1);
      if (!best || z < best.z) best = { x: w.x, y: w.y, z, target: t };
    }
    return best;
  }

  /** Build the material maps / cells / bonds of every target now (load time), instead of on the first hit. */
  function prepareAll() { for (const t of sys.targets) { t.prepare(); if (!t._lw) firstLook(t); } }

  /**
   * Idle time: build the cells of the targets nearest the camera that are not ready yet, for at most `ms` (one
   * target at least), so the first grenade near them does not pay for it. Called by update() when nothing is
   * pending (opts.idlePrepare, default 1 ms; 0 = off). Returns how many targets are still waiting.
   */
  let idleList = [], idleKnown = 0, idleSort = 0;
  function prepareIdle(ms) {
    if (idleKnown !== sys.targets.length) { idleList = sys.targets.filter((t) => !t.ready && !t.noIdle); idleKnown = sys.targets.length; idleSort = 0; }
    while (idleList.length && idleList[idleList.length - 1].ready) idleList.pop();
    if (!idleList.length) return 0;
    const t0 = performance.now(), cx = engine.camera.x;
    // nearest the camera first (re-sorted now and then: the camera moves slowly compared with this)
    if (--idleSort <= 0) { idleList.sort((a, b) => Math.abs((b.X0 + b.X1) / 2 - cx) - Math.abs((a.X0 + a.X1) / 2 - cx)); idleSort = 30; }
    // (a big wall is built over several calls: at most ms of it each time)
    do {
      const t = idleList[idleList.length - 1];
      if (t.prepareSome(ms - (performance.now() - t0))) { idleList.pop(); if (!t._lw) firstLook(t); }
    } while (idleList.length && performance.now() - t0 < ms);
    return idleList.length;
  }
  const idleMs = opts.idlePrepare === undefined ? 1 : opts.idlePrepare;

  function update(dt) {
    const t0 = performance.now();
    for (let i = timers.length - 1; i >= 0; i--) {
      timers[i].t -= dt;
      if (timers[i].t <= 0) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
    }
    const tj = performance.now();
    while (jobs.length) {
      if (!runJob(jobs[0], Math.max(0.5, blastBudgetMs - (performance.now() - tj)))) break;
      jobs.shift();
    }
    const tq = performance.now();
    let n = 0;
    // pieces: at most perFrame, and no more than ~1.5 ms of copying per frame (the rest waits for the next frames)
    while (queue.length && n < perFrame && (n < 12 || performance.now() - tq < budgetMs)) {
      const q = queue.shift();
      if (q.cap.big) spawnChunk(q.cap, q.vx, q.vy, q.vz, q.va);
      else { const i = spawnPiece(q.cap, q.vx, q.vy, q.vz, q.va); if (q.burst && i >= 0) sys._fragment(i, 420); }
      n++;
    }
    // what lost its support this frame falls
    for (const t of sys._dirty) if (t._needSupport) queueFalling(t);
    const tp = performance.now();
    if (swings.length) updateSwings(dt);
    phys.update(dt);
    fx.update(dt);
    spreadFires(dt);
    if (sys.smoke) sys.smoke.update(dt);
    const tf = performance.now();
    // holes: at most uploadBudget texels a frame (the rest shows a frame later), always one target at least
    let area = 0;
    for (const t of sys._dirty) { if (t._lw && t._lw.length) watchLights(t); if (t._hung && t._hung.length) checkHung(t); }
    for (const t of sys._dirty) {
      if (area > 0 && area + t.dirtyArea > uploadBudget) continue;
      area += t.dirtyArea;
      t.flush();
      sys._dirty.delete(t);
    }
    sys.stats.uploads += atlas.flush();
    const st = sys.stats;
    st.blastMs = tq - tj; st.spawnMs = tp - tq; st.physMs = tf - tp; st.uploadMs = performance.now() - tf;
    st.awake = phys.awake; st.asleep = phys.asleep; st.bodies = phys.awake + phys.asleep; st.pending = queue.length + jobs.length; st.fires = fx.fires;
    st.cpuMs = performance.now() - t0;
    if (st.cpuMs > st.peakMs) st.peakMs = st.cpuMs;
    // settled debris is baked into static heaps (a few pieces a frame)
    if (opts.bake !== false) { const tb = performance.now(); st.baked = (st.baked || 0) + sys.heaps.bake(0.6); st.bakeMs = performance.now() - tb; }
    // idle: get the cells of the slabs near the camera ready before they are hit
    if (idleMs > 0 && !jobs.length && !queue.length && st.cpuMs < 3) { const ti = performance.now(); st.unprepared = prepareIdle(idleMs); st.idleMs = performance.now() - ti; }
  }

  /**
   * Run one small blast on a hidden throw-away slab, so that the JavaScript engine has compiled the hot paths
   * (cells, bonds, support, pieces) before the first real explosion: the first blast then costs what the others do.
   */
  function warmup() {
    const layer = engine.scene.addLayer({ name: 'destruct-warmup', z: 0 });
    layer.visible = false;
    const sd = createSpriteData(64, 64);
    for (let i = 0; i < 64 * 64; i++) {
      const k = i * 4, x = i % 64, y = (i / 64) | 0;
      sd.albedo[k] = 90 + (x * 7 % 40); sd.albedo[k + 1] = 80; sd.albedo[k + 2] = 70; sd.albedo[k + 3] = 255;
      sd.normal[k + 2] = [26, 31, 20, 204, 173][(x >> 4) + (y >> 5) & 3]; sd.normal[k + 3] = 4 * (1 + ((x ^ y) & 3));
    }
    sd.relief = { scale: 0.25, max: 4 };
    const sprite = layer.add(sd, { x: -1e5, y: 0 });
    const t = new Target(sys, sprite, { kind: 'building', name: 'warmup' });
    t.prepare();
    const saveQ = queue.splice(0), sp = sys.stats.spawned;
    for (let k = 0; k < 3; k++) hitTarget(t, t.X0 + 32 * t.texelWorld, t.Y0 + 32 * t.texelWorld, t.zBase - 1, 30, 120, k === 2, [0, 0, 1]);
    const bodies = [];
    // a part that falls whole (a chunk), so its paths are compiled too
    const comp = [];
    for (let c = 0; c < t.nc && comp.length < 60; c++) if (t.cAlive[c] && !t.cCavity[c]) comp.push(c);
    if (comp.length) enqueue({ t, cells: comp, big: true, vx: 0, vy: 0, vz: 0, va: 0, cavity: false });
    while (queue.length) { const q = queue.shift(); const i = q.cap.big ? spawnChunk(q.cap, 0, 0, 0, 0) : spawnPiece(q.cap, 0, 0, 0, 0); if (i >= 0) bodies.push(i); }
    t.support();
    for (const i of bodies) phys.remove(i);
    queue.push(...saveQ);
    sys.stats.spawned = sp;
    t.flush();                 // (compiles the upload path too)
    atlas.flush();
    sys._dirty.delete(t);
    sys._owned.delete(t.tex);
    engine.scene.removeLayer(layer);
  }
  if (opts.warmup !== false) warmup();

  sys._bounce = (i) => { if (contact.has(i)) phys.setFuse(i, 0); emit('bounce', {}); };
  sys._clink = (X, Y, Z, m) => fx.sparks(X, Y + 1, Z, 3, m.spark, 90, 0.4);

  if (opts.events && typeof opts.events.on === 'function') {
    opts.events.on('explode', (e) => explode(e));
    opts.events.on('impact', (e) => impact(e));
  }
  if (opts.autoUpdate !== false) engine.scene.onUpdate((time, dt) => update(dt));

  return {
    explode, impact, cut, launch, dropRegion, orbit, fling, tear, crush, update, register, throwGrenade, pick, prepareAll, prepareIdle,
    on(name, fn) { (listeners[name] || (listeners[name] = [])).push(fn); return fn; },
    off(name, fn) { const l = listeners[name]; if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); } },
    /** live numbers: bodies (awake + asleep), pending pieces, uploads, cpuMs of the last update, explosions ... */
    stats: sys.stats,
    targets: sys.targets,
    /** world px under the street at (x, z); replace to match a level */
    set ground(fn) { sys.groundAt = fn; },
    get ground() { return sys.groundAt; },
    _sys: sys,
  };
}

/**
 * placePiece (city kit) + register every slab of the piece with its piece name, so materials and behaviour come
 * from the kit's own names. Same arguments as placePiece, plus o.destruct (options for register: kind, hp ...).
 * @returns {{sprites: Object[], lights: Object[], fx: Object[], targets: Target[]}}
 */
export function placeDestructible(destruct, layer, piece, x, y, o = {}) {
  const placed = placePiece(layer, piece, x, y, o);
  const k = o.scale === undefined ? 1 : o.scale;
  const names = flattenPiece(piece, k / parallax(layer.z), o.gap === undefined ? 1 : o.gap).map((n) => n.piece.name);
  const opt = { ...(o.destruct || {}), names };
  placed.targets = destruct.register(placed, opt);
  return placed;
}

/** Paint the grenade into atlas cell 0 (a small olive body with a lever, 3 texels deep). */
function drawGrenade(atlas) {
  const sd = atlas.sd, r = atlas.rect(0), W = sd.w;
  const rows = [
    '..##...',
    '.#ll#..',
    '..mm...',
    '.oooo..',
    'ooOOoo.',
    'oOOooo.',
    'ooooon.',
    'ooonnn.',
    '.onnn..',
  ];
  const C = { '#': [60, 62, 58], l: [120, 120, 110], m: [90, 92, 84], o: [66, 78, 44], O: [96, 110, 64], n: [40, 48, 28] };
  const ox = r.x + 4, oy = r.y + 3;
  rows.forEach((row, j) => [...row].forEach((ch, i) => {
    const c = C[ch];
    if (!c) return;
    const k = ((oy + j) * W + ox + i) * 4;
    sd.albedo[k] = c[0]; sd.albedo[k + 1] = c[1]; sd.albedo[k + 2] = c[2]; sd.albedo[k + 3] = 255;
    sd.normal[k + 2] = ch === 'l' || ch === 'O' ? 170 : 110; sd.normal[k + 3] = ch === 'O' ? 12 : 8;
  }));
  atlas.touch(0);
}

/** Paint the flame voxels: 4 small cells (16) of tongues of 2x2 blocks, white-yellow at the core to orange at the rim,
 *  glowing (emissive), a plateau 1..4 texels high, so a flame is a little stack of flat layers like the smoke. */
function drawFlameVoxels(atlas) {
  const sd = atlas.sd, W = sd.w;
  let seed = 31;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (const cell of [4, 5, 6, 7]) {
    const r = atlas.rect(cell), S = r.s, c = S / 2;
    for (let by = 0; by < S; by += 2) for (let bx = 0; bx < S; bx += 2) {
      // a tongue: wide at the bottom, pointed at the top
      const dx = bx + 1 - c, up = (S - by) / S;
      const wdt = S * 0.36 * (0.35 + 0.65 * Math.min(1, (by + 2) / S * 1.3)) * (0.85 + 0.3 * rnd());
      if (Math.abs(dx + Math.sin(by * 0.6 + cell) * 1.5) > wdt || by < S * 0.08 * (1 + (cell & 1))) continue;
      const q = 1 - Math.abs(dx) / wdt, hot = Math.min(1, q * 0.8 + (1 - up) * 0.5);
      const h = Math.max(1, Math.round(3.5 * q + rnd()));
      const col = [255, 150 + 105 * hot, 40 + 170 * hot * hot];
      for (let yy = 0; yy < 2; yy++) for (let xx = 0; xx < 2; xx++) {
        const k = ((r.y + by + yy) * W + r.x + bx + xx) * 4;
        sd.albedo[k] = col[0]; sd.albedo[k + 1] = col[1]; sd.albedo[k + 2] = col[2]; sd.albedo[k + 3] = 255;
        sd.emissive[k] = col[0]; sd.emissive[k + 1] = col[1] * 0.9; sd.emissive[k + 2] = col[2] * 0.7;
        sd.normal[k] = 128; sd.normal[k + 1] = 128; sd.normal[k + 2] = 8; sd.normal[k + 3] = 4 * h;
      }
    }
    atlas.touch(cell);
  }
}

/** Paint the smoke voxels: 3 small (16) and 2 big (32) cells of chunky grey blobs made of 2x2 blocks, each block a
 *  plateau 1..4 texels high (lighter at the top-left), so the puff is a little stack of flat layers. */
function drawSmokeVoxels(atlas) {
  const sd = atlas.sd, W = sd.w;
  let seed = 9;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (const cell of [1, 2, 3, SMALL_CELLS, SMALL_CELLS + 1]) {
    const r = atlas.rect(cell), S = r.s, c = S / 2, R0 = S * 0.42;
    for (let by = 0; by < S; by += 2) for (let bx = 0; bx < S; bx += 2) {
      const dx = bx + 1 - c, dy = by + 1 - c;
      const lumpy = R0 * (0.75 + 0.35 * Math.sin(Math.atan2(dy, dx) * 3 + cell) + 0.15 * rnd());
      const d = Math.hypot(dx, dy);
      if (d > lumpy) continue;
      const h = Math.max(1, Math.round(4 * (1 - d / lumpy) + rnd()));
      const shade = 0.75 + 0.25 * (-(dx + dy) / (2 * R0)) + 0.1 * rnd();
      const v = Math.max(60, Math.min(175, 130 * shade));
      for (let yy = 0; yy < 2; yy++) for (let xx = 0; xx < 2; xx++) {
        const k = ((r.y + by + yy) * W + r.x + bx + xx) * 4;
        sd.albedo[k] = v; sd.albedo[k + 1] = v * 0.97; sd.albedo[k + 2] = v * 0.93; sd.albedo[k + 3] = 255;
        sd.normal[k] = 128; sd.normal[k + 1] = 128; sd.normal[k + 2] = 8; sd.normal[k + 3] = 4 * h;
      }
    }
    atlas.touch(cell);
  }
}
