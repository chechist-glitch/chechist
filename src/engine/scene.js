// AZAHAR engine - scene: the retained description of what to draw. Pure data + tiny helpers, no GL here.
// Everything returned by the add* functions is a plain LIVE object: mutate its fields at any time and the
// next frame shows it.

/**
 * @typedef {Object} Sprite  an instance of a SpriteTex on a layer. Every field is live.
 * @property {import('./index.js').SpriteTex} tex
 * @property {number} x        LAYER PX position of the anchor (layer px: see common contract; at z = 0 = world px)
 * @property {number} y        LAYER PX, +y up, y = 0 is ground level at the layer's depth
 * @property {number} frame    index into tex.frames (clamped; fractional values are floored). No frames = whole image
 * @property {number|undefined} ax  anchor override, texels from the frame's LEFT (default: the frame's ax, else 0)
 * @property {number|undefined} ay  anchor override, texels from the frame's BOTTOM (default: the frame's ay, else 0)
 * @property {boolean} flipX   mirror around the anchor (normals are mirrored too)
 * @property {number} rot      rotation around the anchor, radians, counter-clockwise on screen
 * @property {number} scale    uniform scale around the anchor (1 = one texel per layer px)
 * @property {number[]} tint   [r, g, b] multiplies the albedo (sRGB values); may exceed 1 on unlit layers
 * @property {number} alpha    0..1 multiplies coverage
 * @property {number} emissive gain of the emissive map (multiplied by EMISSIVE_SCALE and by driver.value)
 * @property {number} caster   -1 = casts no shadow, 0..3 = channel of the caster mask (plane CASTER_Z[caster])
 * @property {number} dz       depth offset from the layer plane in WORLD px (negative = nearer the camera). The sprite
 *                             is drawn in true perspective at depth layer.z + dz (x engine.volumes.explode): slightly
 *                             larger / smaller on screen, sliding against its neighbours. Parts of a construction
 *                             that stand off (a balcony, a sign on its bracket, foliage clumps) are separate sprites
 *                             with their own dz. x, y stay LAYER PX: the sprite's plane is the world rectangle
 *                             ((x + s) / p, (y + t) / p, layer.z + dz) with p = parallax(layer.z). A part that must
 *                             touch a surface raised q texels on its layer sits at dz = -q / p.
 * @property {number} relief   depth multiplier of the PIXEL VOLUME of a sprite whose SpriteData has heights
 *                             (sd.relief): scales the spacing of its slices. 1 = as authored (one texel of height is
 *                             as deep as a texel is wide), 0 = draw it as one flat instance. Ignored by flat sprites.
 * @property {number} gap      the EXPLODED DRAWING of this sprite alone (default 0 = off): extra empty depth opened in
 *                             front of every flat layer of its volume, in units of that layer's own height. A face of
 *                             level L moves from L to L x (1 + gap) texels in front of the stack's back, the slices
 *                             under it (the side of that layer) stay packed right behind it - so every layer keeps
 *                             its own thickness and shows a gap of air, its cut edge and a contact shadow against
 *                             the layer behind. Unlike engine.volumes.explode it does NOT touch dz: parts placed
 *                             in front of the sprite must allow for its deeper relief themselves (placePiece of the
 *                             city kit does, see piece.gap in src/art/city/core.js). It combines with the global
 *                             explode (factor explode x (1 + gap)). Ignored by flat sprites.
 * @property {number|undefined} step  slice spacing of this sprite's volume in texels of height (default:
 *                             engine.volumes.step). Larger = fewer, thicker slices.
 * @property {number|undefined} bump  multiplies engine.volumes.bump for this sprite (default 1): how much of the
 *                             authored normal map tilts its faces.
 * @property {number} order    sort key inside the layer (higher = in front); ties keep insertion order.
 *                             Sprites of a layer draw sorted by dz (far first), then order, then insertion.
 * @property {boolean} visible
 * @property {'opaque'|'add'|'alpha'} blend  only 'opaque' sprites go to the G-buffer (others: forward pass)
 * @property {number} holo     0..1 hologram effect strength (forward pass)
 * @property {FlickerDriver|null} driver  multiplies emissive by driver.value
 * @property {Layer} layer
 */

/**
 * @typedef {Object} Light  every field is live.
 * @property {'point'|'spot'|'tube'} type
 * @property {number} x  WORLD position @property {number} y @property {number} z
 * @property {number[]} color     linear RGB
 * @property {number} intensity   1 = a surface right at the source receives exactly `color` (albedo x colour); may exceed 1
 * @property {number} radius      world px; the light reaches exactly 0 here
 * @property {number} size        world px; physical size of the source: width of shadow penumbrae, and a floor for
 *                                the falloff length
 * @property {number} falloff     0..1, default 0.3: the inverse-square core is 1 / (1 + (d / h)^2) with
 *                                h = max(size, falloff * radius). Smaller = hotter near the source, darker far away
 * @property {boolean} castShadow
 * @property {number} volumetric  0.. strength of the light shaft in fog (stage E2)
 * @property {number} rim         strength of the rim term on sprites (default 1)
 * @property {number} specular    strength of the specular term (default 1)
 * @property {FlickerDriver|null} driver  multiplies intensity by driver.value
 * @property {number} dirX  spot direction (need not be normalised) @property {number} dirY @property {number} dirZ
 * @property {number} angle       spot cone half-angle, radians
 * @property {number} softness    0..1 fraction of the cone that is the soft edge (0 = hard disc, 1 = fades from the axis)
 * @property {number} x2  tube: second end point (WORLD) @property {number} y2 @property {number} z2
 * @property {boolean} enabled
 */

/**
 * @typedef {Object} FlickerDriver
 * @property {number} value  current multiplier (about 0..1.1), refreshed by scene.update() from the frame time
 */

const hash1 = (n, seed) => {
  let h = (Math.imul(n | 0, 0x9E3779B1) ^ Math.imul((seed | 0) + 0x7F4A7C15, 0x85EBCA77)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0;
  h ^= h >>> 12; h = Math.imul(h, 0x297A2D39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 8) / 16777216;
};
const smoothNoise = (t, seed) => {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return hash1(i, seed) * (1 - u) + hash1(i + 1, seed) * u;
};

/** Value of a flicker driver at time t (seconds). Pure function of t. */
function flickerValue(d, t) {
  const depth = d.depth, s = d.seed, tt = t * d.speed;
  switch (d.type) {
    case 'pulse':
      return 1 - depth * (0.5 - 0.5 * Math.cos(tt * Math.PI * 2 + s));
    case 'blink': {
      const ph = tt + hash1(1, s);
      return ph - Math.floor(ph) < 0.5 ? 1 : 1 - depth;
    }
    case 'tv':
      return 1 - depth * (0.55 * smoothNoise(tt * 7.0, s) + 0.25 * hash1(Math.floor(tt * 23.0), s + 9));
    case 'buzz':
      return 1 - depth * (0.22 * hash1(Math.floor(tt * 50.0), s) + 0.1 * (0.5 + 0.5 * Math.sin(tt * 314.0)));
    case 'neon':
    default: {
      // steady with a faint hum; every few seconds a short burst of stutters, sometimes a full drop-out
      let v = 1 - 0.04 * depth * (0.5 + 0.5 * Math.sin(tt * 377.0 + s));
      const slot = Math.floor(tt / 1.3);
      if (hash1(slot, s) < 0.45) {
        const start = (slot + 0.15 + 0.6 * hash1(slot, s + 1)) * 1.3;
        const len = 0.18 + 0.3 * hash1(slot, s + 2);
        if (tt >= start && tt < start + len) {
          const k = hash1(Math.floor((tt - start) * 28.0), s + slot * 7 + 3);
          v *= k < 0.35 ? 1 - depth * 0.9 : (k < 0.6 ? 1 - depth * 0.45 : 1);
        }
      }
      return v;
    }
  }
}

/**
 * A plane of sprites at one depth.
 */
export class Layer {
  /**
   * @param {Scene} scene
   * @param {{name?: string, z: number, lit?: boolean}} o
   */
  constructor(scene, o) {
    this.scene = scene;
    /** @type {string} */
    this.name = o.name || `layer${scene.layers.length}`;
    /** depth in world px (live; layers re-sort when it changes). z < FG_Z = foreground layer. */
    this.z = +o.z || 0;
    /** true = dynamically lit; false = pre-lit art (its albedo is shown as is, ignoring lights and ambient) */
    this.lit = o.lit !== false;
    this.visible = true;
    /** @type {Sprite[]} kept sorted by (dz descending, order, insertion) by the renderer. Sprites removed with
     *  remove() stay in the array (flagged) until the next frame or the next compact(): use layer.count. */
    this.sprites = [];
    this._seq = 0;
    this._dead = 0;
    this._kind = 0;       // drawable kind: 0 layer, 1 ground, 2 wall
    this._id = scene._nextId++;
  }

  /**
   * Add a sprite.
   * @param {import('../art/spritedata.js').SpriteData | import('./index.js').SpriteTex | {toSprite: Function}} src
   *        SpriteData (uploaded once and cached per object), a SpriteTex from engine.createTexture, or an object
   *        with a toSprite() method returning SpriteData.
   * @param {Partial<Sprite>} [o]  x, y (LAYER PX of the anchor), frame = 0, ax, ay, flipX = false, rot = 0, scale = 1,
   *        tint = [1,1,1], alpha = 1, emissive = 1, caster = -1, order = 0, visible = true, blend = 'opaque',
   *        dz = 0, relief = 1, gap = 0, step = undefined, bump = undefined,
   *        holo = 0, driver = null
   * @returns {Sprite} live object
   * COST: O(1) (a push). Thousands of adds per frame are fine: the renderer re-sorts a layer only when its order
   * actually changed (new sprites that belong at the end - same dz / order as the last one - cost nothing).
   */
  add(src, o = {}) {
    const s = {
      tex: this.scene._resolveTex(src),
      x: o.x || 0, y: o.y || 0,
      frame: o.frame || 0,
      ax: o.ax, ay: o.ay,
      flipX: !!o.flipX,
      rot: o.rot || 0,
      scale: o.scale === undefined ? 1 : o.scale,
      tint: o.tint ? [o.tint[0], o.tint[1], o.tint[2]] : [1, 1, 1],
      alpha: o.alpha === undefined ? 1 : o.alpha,
      emissive: o.emissive === undefined ? 1 : o.emissive,
      caster: o.caster === undefined ? -1 : o.caster,
      dz: o.dz || 0,
      relief: o.relief === undefined ? 1 : o.relief,
      gap: o.gap > 0 ? o.gap : 0,
      step: o.step,
      bump: o.bump,
      order: o.order || 0,
      visible: o.visible !== false,
      blend: o.blend || 'opaque',
      holo: o.holo || 0,
      driver: o.driver || null,
      layer: this,
      _seq: this._seq++,
      _dead: false,
    };
    this.sprites.push(s);
    return s;
  }

  /**
   * Remove a sprite added with add(). COST: O(1) - the sprite is only flagged (and hidden); the array is compacted
   * once, in one pass, before the next frame is drawn. Safe to call thousands of times per frame (debris).
   * @param {Sprite} sprite
   */
  remove(sprite) {
    if (!sprite || sprite.layer !== this || sprite._dead) return;
    sprite._dead = true;
    sprite.visible = false;
    this._dead++;
  }

  /** Number of live sprites. */
  get count() { return this.sprites.length - this._dead; }

  /** Drop the sprites flagged by remove() from the array now (the renderer calls this every frame when needed). */
  compact() {
    if (!this._dead) return;
    const a = this.sprites;
    let j = 0;
    for (let i = 0; i < a.length; i++) if (!a[i]._dead) a[j++] = a[i];
    a.length = j;
    this._dead = 0;
  }

  /** Remove every sprite. */
  clear() {
    const a = this.sprites;
    for (let i = 0; i < a.length; i++) a[i]._dead = true;
    a.length = 0;
    this._dead = 0;
  }
}

/**
 * The scene graph: layers of sprites, ground / wall planes, lights, look settings and per-frame callbacks.
 */
export class Scene {
  /** @param {(src: any) => import('./index.js').SpriteTex} resolveTex  turns SpriteData / SpriteTex into a SpriteTex */
  constructor(resolveTex) {
    this._resolveTex = resolveTex;
    this._nextId = 1;
    /** @type {Layer[]} */ this.layers = [];
    /** @type {Object[]} */ this.grounds = [];
    /** @type {Object[]} */ this.walls = [];
    /** @type {Light[]} */ this.lights = [];
    /** layers + grounds + walls; the renderer keeps it sorted far to near */
    this._drawables = [];
    this._updates = [];
    /** @type {FlickerDriver[]} */ this._flickers = [];
    /** @type {Object[]} particle emitters (simulated and drawn by the forward pass, stage E2) */
    this.emitters = [];
    /** particles queued by scene.spawn() until the particle system takes them (stage E2) */
    this._spawnQueue = [];

    /** Hemisphere ambient light, linear RGB: `sky` reaches normals pointing up, `ground` normals pointing down. */
    this.ambient = { sky: [0.055, 0.075, 0.13], ground: [0.03, 0.028, 0.04] };
    /** Sky: linear RGB gradient from `horizon` to `top`, a `glow` band hugging the horizon, `stars` density 0..1. */
    this.sky = { top: [0.008, 0.012, 0.035], horizon: [0.05, 0.04, 0.085], glow: [0.16, 0.07, 0.09], stars: 0.6 };
    /** Fog (stage E2). density per world px of view distance, heightFalloff per world px of height, tint multiplies the fog colour. */
    this.fog = { density: 0.0009, heightFalloff: 0.004, tint: [1, 1, 1] };
    /** Rain (stage E2). intensity 0..1, wind = horizontal slant in px per px of fall. */
    this.rain = { intensity: 0, wind: 0 };
  }

  /**
   * Create a layer of sprites at depth z.
   * @param {{name?: string, z: number, lit?: boolean}} o  lit = true: dynamically lit; false: pre-lit art.
   *        z may be any depth; layers draw far to near; z < FG_Z makes a foreground layer.
   * @returns {Layer}
   */
  addLayer(o) {
    const l = new Layer(this, o);
    this.layers.push(l);
    this._drawables.push(l);
    return l;
  }

  /** Find a layer by name. @param {string} name @returns {Layer|undefined} */
  layer(name) {
    for (let i = 0; i < this.layers.length; i++) if (this.layers[i].name === name) return this.layers[i];
    return undefined;
  }

  /** Remove a layer and all its sprites. @param {Layer} layer */
  removeLayer(layer) {
    let i = this.layers.indexOf(layer); if (i >= 0) this.layers.splice(i, 1);
    i = this._drawables.indexOf(layer); if (i >= 0) this._drawables.splice(i, 1);
  }

  /**
   * Add a horizontal ground rectangle (WORLD coordinates) drawn as a true perspective plane.
   * Sorts with the layers by its FAR edge z1 (before a layer of equal z).
   * @param {Object} o
   * @param {number} o.x0 @param {number} o.x1  world X extent
   * @param {number} o.z0 @param {number} o.z1  world Z extent (z0 = near edge, z1 = far edge)
   * @param {number} [o.y=0]         world height of the plane
   * @param {*} o.tex                tile: SpriteData or SpriteTex (whole image; row 0 lies on the FAR side)
   * @param {number} [o.tileW]       world px covered by one tile along X (default: tex.w)
   * @param {number} [o.tileD]       world px covered by one tile along Z (default: tex.h)
   * @param {number} [o.gloss=0.6]   multiplies the tile's gloss channel outside puddles
   * @param {number} [o.puddles=0.5] 0..1 amount of puddles (0 = none); needs reflective = true
   * @param {number} [o.seed=1]      puddle pattern seed
   * @param {boolean} [o.lit=true]   false = pre-lit art (dark far "city floor")
   * @param {boolean} [o.reflective=true]  true: flags = 1 (SSR + puddles); false: flags = 0.5
   * @param {number[]} [o.tint=[1,1,1]]
   * @returns {Object} the live ground object (same fields, plus visible)
   */
  addGround(o) {
    const tex = this._resolveTex(o.tex);
    const g = {
      x0: o.x0, x1: o.x1, z0: o.z0, z1: o.z1, y: o.y || 0, tex,
      tileW: o.tileW || tex.w, tileD: o.tileD || tex.h,
      gloss: o.gloss === undefined ? 0.6 : o.gloss,
      puddles: o.puddles === undefined ? 0.5 : o.puddles,
      seed: o.seed === undefined ? 1 : o.seed,
      lit: o.lit !== false,
      reflective: o.reflective !== false,
      tint: o.tint ? [o.tint[0], o.tint[1], o.tint[2]] : [1, 1, 1],
      visible: true,
      _kind: 1, _id: this._nextId++,
    };
    this.grounds.push(g);
    this._drawables.push(g);
    return g;
  }

  /**
   * Add a vertical wall rectangle in the plane X = x (WORLD coordinates), drawn with true perspective:
   * the side wall of an alley, the flank of a building seen through a gap. Sorts like a ground by its far edge z1.
   * @param {Object} o
   * @param {number} o.x             world X of the plane
   * @param {number} o.z0 @param {number} o.z1  world Z extent (near, far)
   * @param {number} o.y0 @param {number} o.y1  world Y extent (bottom, top)
   * @param {*} o.tex                tile: SpriteData or SpriteTex; texture x runs along +Z, row 0 is the TOP
   * @param {number} [o.tileW]       world px covered by one tile along Z (default: tex.w)
   * @param {number} [o.tileH]       world px covered by one tile along Y (default: tex.h)
   * @param {number} [o.facing=1]    +1: the wall looks towards +X (visible when camera.x > x); -1: towards -X.
   *                                 It is culled when the camera is on its back side.
   * @param {number} [o.gloss=0.3]   multiplies the tile's gloss channel
   * @param {boolean} [o.lit=true]
   * @param {number[]} [o.tint=[1,1,1]]
   * @returns {Object} the live wall object
   */
  addWall(o) {
    const tex = this._resolveTex(o.tex);
    const w = {
      x: o.x, z0: o.z0, z1: o.z1, y0: o.y0, y1: o.y1, tex,
      tileW: o.tileW || tex.w, tileH: o.tileH || tex.h,
      facing: o.facing === undefined ? 1 : (o.facing < 0 ? -1 : 1),
      gloss: o.gloss === undefined ? 0.3 : o.gloss,
      lit: o.lit !== false,
      tint: o.tint ? [o.tint[0], o.tint[1], o.tint[2]] : [1, 1, 1],
      visible: true,
      _kind: 2, _id: this._nextId++,
    };
    this.walls.push(w);
    this._drawables.push(w);
    return w;
  }

  /** Remove a ground or a wall. @param {Object} plane */
  removePlane(plane) {
    for (const arr of [this.grounds, this.walls, this._drawables]) {
      const i = arr.indexOf(plane);
      if (i >= 0) arr.splice(i, 1);
    }
  }

  /**
   * Add a dynamic light (WORLD coordinates). See the Light typedef for every field and its default.
   * @param {Partial<Light>} o  type = 'point', x, y, z, color = [1,1,1], intensity = 1, radius = 120, size = 6,
   *        falloff = 0.3, castShadow = true, volumetric = 0, rim = 1, specular = 1, driver = null,
   *        spot: dirX = 0, dirY = -1, dirZ = 0, angle = 0.6 (half-angle, radians), softness = 0.5,
   *        tube: x2, y2, z2 (default = x, y, z)
   * @returns {Light} live object
   */
  addLight(o = {}) {
    const d = (v, def) => (v === undefined ? def : v);
    const l = {
      type: o.type || 'point',
      x: o.x || 0, y: o.y || 0, z: o.z || 0,
      color: o.color ? [o.color[0], o.color[1], o.color[2]] : [1, 1, 1],
      intensity: d(o.intensity, 1),
      radius: d(o.radius, 120),
      size: d(o.size, 6),
      falloff: d(o.falloff, 0.3),
      castShadow: o.castShadow !== false,
      volumetric: o.volumetric || 0,
      rim: d(o.rim, 1),
      specular: d(o.specular, 1),
      driver: o.driver || null,
      dirX: d(o.dirX, 0), dirY: d(o.dirY, -1), dirZ: d(o.dirZ, 0),
      angle: d(o.angle, 0.6),
      softness: d(o.softness, 0.5),
      x2: d(o.x2, o.x || 0), y2: d(o.y2, o.y || 0), z2: d(o.z2, o.z || 0),
      enabled: o.enabled !== false,
    };
    this.lights.push(l);
    return l;
  }

  /** @param {Light} light */
  removeLight(light) {
    const i = this.lights.indexOf(light);
    if (i >= 0) this.lights.splice(i, 1);
  }

  /**
   * Register a per-frame callback, called by engine.render / engine.update before drawing.
   * @param {(time: number, dt: number) => void} fn  time and dt in seconds
   * @returns {() => void} call it to unregister
   */
  onUpdate(fn) {
    this._updates.push(fn);
    return () => { const i = this._updates.indexOf(fn); if (i >= 0) this._updates.splice(i, 1); };
  }

  /**
   * Create a flicker driver: an object whose .value is refreshed every frame as a pure function of time.
   * Reference it from sprite.driver (multiplies emissive) and light.driver (multiplies intensity) so a sign and
   * its light flicker together.
   * @param {Object} [o]
   * @param {'neon'|'buzz'|'tv'|'pulse'|'blink'} [o.type='neon']  neon: steady with occasional stutter bursts;
   *        buzz: fast small jitter; tv: restless smooth changes; pulse: sine; blink: square wave
   * @param {number} [o.seed=1]
   * @param {number} [o.speed=1]  time scale (pulse / blink: cycles per second)
   * @param {number} [o.depth=1]  0..1 how far the value dips below 1
   * @returns {FlickerDriver} { value, type, seed, speed, depth } (all live)
   */
  flicker(o = {}) {
    const d = {
      type: o.type || 'neon',
      seed: o.seed === undefined ? 1 : o.seed,
      speed: o.speed === undefined ? 1 : o.speed,
      depth: o.depth === undefined ? 1 : o.depth,
      value: 1,
    };
    this._flickers.push(d);
    return d;
  }

  /**
   * Particle emitter (STUB in stage E1: the object is stored with its defaults but nothing is simulated or drawn).
   * @param {Object} o  { x, y, z, rate, life:[a,b], vel:[vx,vy], spread, gravity, drag, size:[start,end],
   *        color:[r,g,b], alpha:[start,end], blend:'add'|'alpha', shape:'pixel'|'soft', lit:false, turbulence, max }
   * @returns {Object} live emitter: the fields above + enabled + burst(n)
   */
  addEmitter(o = {}) {
    const e = Object.assign({
      x: 0, y: 0, z: 0, rate: 10, life: [1, 2], vel: [0, 10], spread: 0.3, gravity: 0, drag: 0,
      size: [1, 1], color: [1, 1, 1], alpha: [1, 0], blend: 'add', shape: 'pixel', lit: false, turbulence: 0, max: 256,
    }, o);
    e.enabled = o.enabled !== false;
    e._burst = 0;
    /** Emit n particles at once on the next update. @param {number} n */
    e.burst = (n) => { e._burst += n | 0; };
    this.emitters.push(e);
    return e;
  }

  /** @param {Object} emitter */
  removeEmitter(emitter) {
    const i = this.emitters.indexOf(emitter);
    if (i >= 0) this.emitters.splice(i, 1);
  }

  /**
   * Spawn one particle (STUB in stage E1: ignored).
   * @param {Object} p  { x, y, z, vx, vy, life, size:[start,end], color, alpha:[start,end], blend, shape, gravity, drag, lit }
   */
  spawn(p) {
    if (this._spawnQueue.length < 4096) this._spawnQueue.push(p);
  }

  /**
   * Advance the scene: refresh flicker drivers (pure function of time), then run the onUpdate callbacks.
   * engine.render calls this; call it directly to simulate without drawing.
   * @param {number} time seconds @param {number} dt seconds
   */
  update(time, dt) {
    const f = this._flickers;
    for (let i = 0; i < f.length; i++) f[i].value = flickerValue(f[i], time);
    const u = this._updates;
    for (let i = 0; i < u.length; i++) u[i](time, dt);
    this._spawnQueue.length = 0;   // stage E2: hand these to the particle system instead
  }
}
