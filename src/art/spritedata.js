// AZAHAR - SpriteData: the one data contract between the art code (which draws) and the engine (which renders).

/**
 * @typedef {Object} SpriteFrame
 * @property {number} x  left of the frame inside the sheet, texels (top-left origin)
 * @property {number} y  top of the frame inside the sheet, texels
 * @property {number} w
 * @property {number} h
 * @property {number} [ax]  anchor x inside the frame, texels from the frame's LEFT (default 0)
 * @property {number} [ay]  anchor y inside the frame, texels from the frame's BOTTOM (default 0)
 */

/**
 * A sprite (or a sheet of frames) as three parallel RGBA8 pixel buffers of w*h texels.
 * Row 0 is the TOP row (canvas / ImageData convention).
 *
 * @typedef {Object} SpriteData
 * @property {number} w
 * @property {number} h
 * @property {Uint8ClampedArray} albedo
 *   sRGB colour + coverage. For LIT sprites this is the intrinsic material colour under neutral light
 *   (no baked night tint, no baked glow); for UNLIT layers it is the final pre-lit colour.
 *   Alpha is 0 or 255 for hard-edged pixel art (intermediate alpha only for unlit / forward-blended sprites).
 *   RGB MUST be 0 wherever alpha is 0 (the engine treats the buffer as premultiplied when filtering).
 * @property {Uint8ClampedArray} normal
 *   R,G = tangent-space normal x,y mapped from [-1,1] to [0,255] (x = right, y = UP on screen; flat = 128,128).
 *   The z component (towards the camera) is reconstructed as sqrt(1 - x^2 - y^2).
 *   B = gloss / wetness 0..255 (0 = matte plaster, 255 = mirror / glass / puddle).
 *   A = 255 for flat sprites. For RELIEF sprites (sd.relief set) A is the HEIGHT of the texel: see "Relief" below.
 * @property {Uint8ClampedArray} emissive
 *   RGB = emitted colour, sRGB encoded. The engine converts to linear and multiplies by EMISSIVE_SCALE and by
 *   the sprite instance's own gain, so (255,255,255) is ~6x white: strong bloom. A = 255.
 *   Must be 0 wherever albedo alpha is 0.
 * @property {SpriteFrame[]} [frames]  optional animation frames / sub-sprites
 * @property {Object} [meta]  free-form extras, e.g. named anchor points in texels (top-left origin): { door: [x, y] }
 */

/**
 * Allocate an empty (fully transparent, flat, non-emissive) SpriteData.
 * @param {number} w
 * @param {number} h
 * @returns {SpriteData}
 */
export function createSpriteData(w, h) {
  w = Math.max(1, w | 0);
  h = Math.max(1, h | 0);
  const n = w * h * 4;
  const albedo = new Uint8ClampedArray(n);
  const normal = new Uint8ClampedArray(n);
  const emissive = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i += 4) {
    normal[i] = 128;
    normal[i + 1] = 128;
    normal[i + 3] = 255;
    emissive[i + 3] = 255;
  }
  return { w, h, albedo, normal, emissive };
}

/**
 * Throws a descriptive Error if `sd` is not a well-formed SpriteData.
 * @param {SpriteData} sd
 * @param {string} [name]
 * @returns {SpriteData} the same object, for chaining
 */
export function validateSpriteData(sd, name = 'sprite') {
  if (!sd || typeof sd !== 'object') throw new Error(`${name}: not a SpriteData`);
  const { w, h } = sd;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) throw new Error(`${name}: bad size ${w}x${h}`);
  for (const key of ['albedo', 'normal', 'emissive']) {
    const buf = sd[key];
    if (!(buf instanceof Uint8ClampedArray) && !(buf instanceof Uint8Array)) throw new Error(`${name}: ${key} must be a Uint8ClampedArray`);
    if (buf.length !== w * h * 4) throw new Error(`${name}: ${key} has ${buf.length} bytes, expected ${w * h * 4}`);
  }
  if (sd.frames) {
    sd.frames.forEach((f, i) => {
      if (f.x < 0 || f.y < 0 || f.w < 1 || f.h < 1 || f.x + f.w > w || f.y + f.h > h) {
        throw new Error(`${name}: frame ${i} (${f.x},${f.y},${f.w},${f.h}) is outside the ${w}x${h} sheet`);
      }
    });
  }
  return sd;
}

/**
 * RELIEF SPRITES ('pixel volumes'). A sprite whose data has  sd.relief = { scale }  is not flat: every opaque texel is a
 * little COLUMN that rises from the sprite's reference plane towards the camera by  h = normal.A * scale  texels
 * (scale defaults to RELIEF_SCALE: quarter-texel steps, up to 63.75 texels). Quantised heights are the 'mini layers'
 * that give a layer its volume: a dome is a stack of shrinking discs. The engine ray-casts these columns per pixel, so the
 * camera sees their side faces, real parallax and occlusion inside the sprite, and lights catch their sides.
 * One texel of height is as deep as one texel is wide (on any layer), so volumes look the same on every plane.
 * Sprites without sd.relief are flat cards and normal.A is ignored.
 */
export const RELIEF_SCALE = 0.25;

/**
 * Turns a SpriteData into a relief sprite by writing per-texel heights into normal.A.
 * @param {SpriteData} sd
 * @param {Float32Array|function(number, number): number} heights  height in texels per texel (row 0 = top), or fn(x, y)
 * @param {number} [scale]  texels per unit of A (default RELIEF_SCALE)
 * @returns {SpriteData} the same object, with sd.relief = { scale, max } (max = tallest column in texels)
 */
export function setRelief(sd, heights, scale = RELIEF_SCALE) {
  const n = sd.w * sd.h;
  let max = 0;
  for (let i = 0; i < n; i++) {
    let h = typeof heights === 'function' ? heights(i % sd.w, (i / sd.w) | 0) : heights[i];
    if (!(h > 0) || sd.albedo[i * 4 + 3] === 0) h = 0;
    const a = Math.min(255, Math.round(h / scale));
    sd.normal[i * 4 + 3] = a;
    if (a * scale > max) max = a * scale;
  }
  sd.relief = { scale, max };
  return sd;
}
