// AZAHAR - the "world" facade. Content modules (src/content/*.js) receive a world object in build(world) and use it
// to place art, lights, sounds and interactions; the game layer (src/game) reads the registries they fill.
//
// Coordinates: see src/constants.js and src/world/layout.js. WORLD = (X right, Y up, Z into the screen), ground Y = 0.
// LAYER PX of a layer at depth z: (u, v) = (X * p, Y * p) with p = CAM_D / (CAM_D + z). Art is authored in layer px.

import { CAM_D } from '../constants.js';
import * as L from './layout.js';

/** FNV-1a hash of a string -> uint32 (stable seeds from names). */
export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Small seeded RNG. Returns a function () -> [0, 1) with helpers: .range(a, b), .int(a, b) (inclusive), .pick(array), .chance(p). */
export function makeRng(seed) {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rnd.range = (lo, hi) => lo + (hi - lo) * rnd();
  rnd.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * rnd());
  rnd.pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  rnd.chance = (p) => rnd() < p;
  return rnd;
}

/**
 * @typedef {Object} Hotspot  Something the player can interact with (the game shows a prompt when the player is near).
 * @property {string} id
 * @property {number} x          world X of the thing
 * @property {number} [y]        world Y where the prompt / speech bubble floats (default 84: above a person's head)
 * @property {number} [radius]   interaction half-width in world px (default 26)
 * @property {string} label      short Spanish prompt, e.g. 'Hablar', 'Mirar', 'Acariciar', 'Leer'
 * @property {string} [name]     who / what it is, shown in the dialogue box, e.g. 'Churrero', 'Gato'
 * @property {Array<string>|function(Object):Array<string>} [lines]  dialogue lines (Spanish); a function may return
 *                               different lines each time (it receives the world). One line = one dialogue box.
 * @property {function(Object):void} [onUse]  side effect when used (start an animation, emit an event ...)
 * @property {boolean} [enabled] default true (live)
 */

/**
 * Creates the world facade over an engine.
 * @param {Object} engine  the object returned by createEngine()
 * @returns {Object} world
 *
 * world.engine, world.scene       the engine and its scene (use the scene directly for anything not wrapped here)
 * world.L                         the layout module (LAYERS, LAYER_Z, P, FLOOR, GROUND, WORLD, BUILDINGS, BUILDING, A, toU, toX ...)
 * world.layer(name[, z, lit])     a standard layer by name, or create / get an extra layer at depth z
 * world.p(layerName)              parallax factor of a layer
 * world.tex(src)                  SpriteData | Surface (anything with toSprite()) | engine texture -> engine texture (cached per source object)
 * world.put(layer, src, X, Y, opts)    add a sprite whose anchor sits at WORLD (X, Y) on the layer; opts = engine sprite options
 *                                      (frame, ax, ay, flipX, tint, alpha, emissive, caster, order, blend, holo, driver ...). Returns the live sprite.
 * world.putPx(layer, src, u, v, opts)  same, position given in LAYER PX (how facades and skylines are placed)
 * world.move(sprite, X[, Y])           move a sprite created by put / putPx to WORLD coordinates
 * world.animate(sprite, frames, fps[, { phase, loop = true, onEnd }])   frame animation driven by the world clock; returns a handle { stop() }
 * world.light(opts)               scene.addLight(opts) in WORLD coordinates (see the engine docs); returns the live light
 * world.ground(opts), world.wall(opts)   scene.addGround / scene.addWall, tex may be a Surface / SpriteData
 * world.flicker(opts), world.emitter(opts), world.spawn(opts)   pass-through to the scene
 * world.onUpdate(fn(time, dt))    per-frame callback (animate things by mutating sprites and lights)
 * world.rng(name)                 seeded RNG, stable per name (see makeRng)
 * world.time, world.dt            clock of the current frame (seconds)
 * world.player                    { x, y, vx, facing (1 | -1), moving, running, flashlight } - written by the game every frame;
 *                                 content may read it (a cat that looks at you, a drone that tracks you ...)
 * world.hotspot(h)                register an interaction (see Hotspot); returns h
 * world.sound({ type, x, radius, gain })   register a positional ambient sound; types: 'neon', 'bar', 'guitar', 'stall', 'vending',
 *                                 'drone', 'fountain', 'alley', 'ac'. Returns the live object (x may be moved).
 * world.shelter(x0, x1)           the sidewalk between these world X is under cover (awning, arcade): rain sounds muffled
 * world.sfx(name[, opts])         one-shot sound: 'step', 'thunder', 'train', 'scooter', 'talk', 'ui', 'flashlight', 'meow', 'door'; opts { x, gain }
 * world.say(x, y, text[, { color, time }])   short floating line of text in the world (ambient chatter); the game draws it
 * world.on(event, fn), world.emit(event, data)   tiny event bus between content and game ('sfx', 'say', 'lightning', ...)
 * world.actors                    free-form registry: content publishes things other modules or the game may need
 *                                 (e.g. world.actors.train = { sprite, x }, world.actors.playerSheet = SpriteData)
 * world.hotspots, world.sounds, world.shelters, world.errors   the registries
 */
export function createWorld(engine) {
  const scene = engine.scene;
  const layers = {};
  const depth = {};
  const texCache = new WeakMap();
  const spriteP = new WeakMap();
  const anims = [];
  const listeners = {};

  const world = {
    engine, scene, L, layers,
    time: 0, dt: 0,
    player: { x: L.WORLD.spawnX, y: 0, vx: 0, facing: 1, moving: false, running: false, flashlight: false },
    hotspots: [], sounds: [], shelters: [], errors: [], actors: {}, timings: {}, buildMs: 0,

    layer(name, z, lit = true) {
      let l = layers[name];
      if (!l) {
        if (typeof z !== 'number') throw new Error('world.layer: unknown layer "' + name + '" (give a depth to create it)');
        l = layers[name] = scene.addLayer({ name, z, lit });
        depth[name] = z;
      }
      return l;
    },
    p(name) {
      world.layer(name);
      return CAM_D / (CAM_D + depth[name]);
    },
    tex(src) {
      if (!src) throw new Error('world.tex: missing source');
      let t = texCache.get(src);
      if (t) return t;
      if (typeof src.toSprite === 'function') t = engine.createTexture(src.toSprite());
      else if (src.albedo && src.normal && src.emissive) t = engine.createTexture(src);
      else t = src;
      texCache.set(src, t);
      return t;
    },
    put(layerName, src, X, Y, opts) {
      const p = world.p(layerName);
      const s = layers[layerName].add(world.tex(src), Object.assign({}, opts, { x: X * p, y: Y * p }));
      spriteP.set(s, p);
      return s;
    },
    putPx(layerName, src, u, v, opts) {
      const p = world.p(layerName);
      const s = layers[layerName].add(world.tex(src), Object.assign({}, opts, { x: u, y: v }));
      spriteP.set(s, p);
      return s;
    },
    move(sprite, X, Y) {
      const p = spriteP.get(sprite) || 1;
      sprite.x = X * p;
      if (Y !== undefined) sprite.y = Y * p;
    },
    animate(sprite, frames, fps, o = {}) {
      const a = { sprite, frames, fps, phase: o.phase || 0, loop: o.loop !== false, onEnd: o.onEnd || null, t0: world.time, dead: false };
      anims.push(a);
      return { stop() { a.dead = true; } };
    },
    light: (o) => scene.addLight(o),
    removeLight: (l) => scene.removeLight(l),
    ground: (o) => scene.addGround(Object.assign({}, o, { tex: world.tex(o.tex) })),
    wall: (o) => scene.addWall(Object.assign({}, o, { tex: world.tex(o.tex) })),
    flicker: (o) => scene.flicker(o),
    emitter: (o) => scene.addEmitter(o),
    spawn: (o) => scene.spawn(o),
    onUpdate: (fn) => scene.onUpdate(fn),
    rng: (name) => makeRng(hashStr(String(name))),

    hotspot(h) {
      const hs = Object.assign({ y: 84, radius: 26, label: 'Mirar', enabled: true }, h);
      world.hotspots.push(hs);
      return hs;
    },
    sound(s) {
      const snd = Object.assign({ radius: 220, gain: 1 }, s);
      world.sounds.push(snd);
      return snd;
    },
    shelter(x0, x1) { world.shelters.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1) }); },
    sfx(name, o) { world.emit('sfx', Object.assign({ name }, o)); },
    say(x, y, text, o) { world.emit('say', Object.assign({ x, y, text, time: 2.6 }, o)); },
    on(ev, fn) { (listeners[ev] || (listeners[ev] = [])).push(fn); return world; },
    emit(ev, data) {
      const ls = listeners[ev];
      if (ls) for (let i = 0; i < ls.length; i++) ls[i](data);
    },
  };

  for (const l of L.LAYERS) world.layer(l.name, l.z, l.lit);

  // world clock + frame animations (registered first, so it runs before the content callbacks)
  scene.onUpdate((t, dt) => {
    world.time = t;
    world.dt = dt;
    for (let i = anims.length - 1; i >= 0; i--) {
      const a = anims[i];
      if (a.dead) { anims.splice(i, 1); continue; }
      const n = a.frames.length;
      let k = Math.floor((t - a.t0 + a.phase) * a.fps);
      if (a.loop) k = ((k % n) + n) % n;
      else if (k >= n) {
        a.sprite.frame = a.frames[n - 1];
        anims.splice(i, 1);
        if (a.onEnd) a.onEnd();
        continue;
      } else if (k < 0) k = 0;
      a.sprite.frame = a.frames[k];
    }
  });

  return world;
}

/**
 * Runs the content modules in order. A module is { id, mod } where mod.build(world) may be async.
 * A failing module is logged and skipped (the rest of the level still builds).
 * @param {Object} world
 * @param {Array<{id: string, mod: {build: function(Object): (void|Promise<void>)}}>} modules
 * @param {function(number, string): void} [onProgress]  called with (fraction 0..1, id of the module about to run)
 */
export async function buildWorld(world, modules, onProgress) {
  const t0 = performance.now();
  for (let i = 0; i < modules.length; i++) {
    const { id, mod } = modules[i];
    if (onProgress) onProgress(i / modules.length, id);
    await new Promise((r) => setTimeout(r, 0));
    const t = performance.now();
    try {
      await mod.build(world);
    } catch (err) {
      world.errors.push({ id, err });
      console.error('[azahar] content module "' + id + '" failed:', err);
    }
    world.timings[id] = Math.round(performance.now() - t);
  }
  world.buildMs = Math.round(performance.now() - t0);
  if (onProgress) onProgress(1, '');
}
