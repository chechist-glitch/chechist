// AZAHAR - shared constants. Everything (engine, art, content, game) agrees on these numbers.
//
// FINE-PIXEL SCALE: the frame is 320 art px tall (about 2.5 screen px per art px on a 1920 px wide screen),
// so there is room for a lot of fine detail. Scale reference: a person is 74 px tall.

/** Distance from the camera to the gameplay plane (z = 0), in world px. */
export const CAM_D = 384;

/** Height of the visible frame at z = 0 for camera.zoom = 1, in reference (art) px. */
export const VIEW_H = 320;

/** Default eye height (horizon height) of the camera above the ground, world px. */
export const EYE_Y = 166;

/** Default lens shift: the frame centre sits this many ref px above (+) / below (-) the horizon. */
export const SHIFT_Y = -70;

/** Frame aspect ratio limits (width / height). The frame is letterboxed inside the window. */
export const ASPECT_MIN = 1.6;
export const ASPECT_MAX = 2.39;

/** Parallax factor of depth z: a layer at depth z moves p(z) screen px per world px of camera travel. */
export const parallax = (z) => CAM_D / (CAM_D + z);

/** Linear HDR multiplier applied to emissive texels (after sRGB -> linear) before the sprite's own gain. */
export const EMISSIVE_SCALE = 6.0;

/** Depth written for "nothing here" (sky). */
export const Z_SKY = 30000;

/** Layers with z below this are FOREGROUND: rendered apart, blurred (out of focus) and composited on top. */
export const FG_Z = -112;

/** Depths of the shadow-caster planes. A sprite with caster = i is drawn into channel i of the caster mask
 *  and shadows are ray-cast against these planes. 0 = gameplay plane, 1 = road vehicles, 2 = facade
 *  overhangs (awnings, balconies, hanging signs), 3 = back of the plaza / alley. */
export const CASTER_Z = [0, -72, 25.6, 96];
