// AZAHAR engine - GLSL chunks shared by several passes. Concatenate the chunks you need in front of a shader body
// (FRAME_GLSL first: the others use it).

import { CAM_D } from '../../constants.js';

/**
 * Frame uniforms + the projection contract. Set the uniforms with renderer.setFrameUniforms(program).
 *   u_cam  = (cam.x, cam.y, cam.shiftY, CAM_D)
 *   u_view = (viewW / 2, viewH / 2, 2 / viewW, 2 / viewH)      reference px
 *   u_res  = (w, h, 1 / w, 1 / h) of the target being drawn to, in px
 *   u_time = seconds
 */
export const FRAME_GLSL = `
uniform vec4 u_cam;
uniform vec4 u_view;
uniform vec4 u_res;
uniform float u_time;

// frame coordinates (reference px, centre origin, +y up) of a fragment of a full-frame target
vec2 fragToFrame(vec2 fragCoord) { return (fragCoord * u_res.zw * 2.0 - 1.0) * u_view.xy; }
// world position of the frame point f at world depth z
vec3 worldFromFrame(vec2 f, float z) {
  float w = (u_cam.w + z) / u_cam.w;
  return vec3(u_cam.xy + (f + vec2(0.0, u_cam.z)) * w, z);
}
// frame coordinates of a world point
vec2 frameFromWorld(vec3 P) {
  float p = u_cam.w / max(u_cam.w + P.z, 1.0);
  return (P.xy - u_cam.xy) * p - vec2(0.0, u_cam.z);
}
// world position of the camera
vec3 cameraPos() { return vec3(u_cam.xy, -u_cam.w); }
// G-buffer normal codec: xy stored as (n * 127 + 128) / 255 (128 = 0 exactly, like SpriteData); z points to the camera (<= 0)
vec2 encodeNormal(vec2 n) { return (n * 127.0 + 128.0) / 255.0; }
vec3 decodeNormal(vec2 e) {
  vec2 n = clamp((e * 255.0 - 128.0) / 127.0, -1.0, 1.0);
  return vec3(n, -sqrt(max(1.0 - dot(n, n), 0.0)));
}
`;

/** Integer hash + value noise (stable for large coordinates, identical on every GPU). */
export const NOISE_GLSL = `
float hash2i(ivec2 p, int seed) {
  uint h = (uint(p.x) * 0x9E3779B1u) ^ (uint(p.y) * 0x85EBCA77u) ^ (uint(seed) * 0xC2B2AE3Du);
  h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12; h *= 0x297A2D39u; h ^= h >> 15;
  return float(h >> 8) * (1.0 / 16777216.0);
}
// smooth value noise, 0..1, one feature per unit of p
float vnoise(vec2 p, int seed) {
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  ivec2 ip = ivec2(i);
  return mix(mix(hash2i(ip, seed), hash2i(ip + ivec2(1, 0), seed), u.x),
             mix(hash2i(ip + ivec2(0, 1), seed), hash2i(ip + ivec2(1, 1), seed), u.x), u.y);
}
`;

/**
 * Sky. Needs FRAME_GLSL + NOISE_GLSL. Uniforms set by renderer.setSkyUniforms(program).
 *   skyGradient(e): colour of the sky / haze at elevation e = tan(angle above the horizon)
 *                   = (frame.y + shiftY) / CAM_D. Use it for fog colour and reflection misses too.
 *   skyStars(q):    star field at q = (frame.x, frame.y + shiftY) in reference px (art-pixel grid, anti-aliased).
 */
export const SKY_GLSL = `
uniform vec3 u_skyTop;
uniform vec3 u_skyHorizon;
uniform vec3 u_skyGlow;
uniform float u_skyStars;

vec3 skyGradient(float e) {
  vec3 c = mix(u_skyHorizon, u_skyTop, 1.0 - exp(-max(e, 0.0) * 6.0));
  return c + u_skyGlow * exp(-abs(e) * 14.0);
}
float starAt(vec2 cell) {
  ivec2 ic = ivec2(cell);
  if (hash2i(ic, 17) >= u_skyStars * 0.004) return 0.0;
  float b = hash2i(ic, 31);
  float tw = 0.7 + 0.3 * sin(u_time * (0.6 + 2.0 * hash2i(ic, 47)) + 6.2831 * hash2i(ic, 59));
  return (0.12 + 1.5 * b * b * b) * tw;
}
vec3 skyStars(vec2 q) {
  float e = q.y / u_cam.w;
  if (e <= 0.02 || u_skyStars <= 0.0) return vec3(0.0);
  vec2 fw = 2.0 * u_view.xy * u_res.zw;               // reference px per target px (no derivatives needed)
  vec2 c = floor(q + 0.5);
  vec2 w = clamp((q - c) / min(fw, vec2(1.0)), -0.5, 0.5) + 0.5;
  float s = mix(mix(starAt(c + vec2(-1.0, -1.0)), starAt(c + vec2(0.0, -1.0)), w.x),
                mix(starAt(c + vec2(-1.0, 0.0)), starAt(c), w.x), w.y);
  return vec3(0.8, 0.9, 1.0) * s * smoothstep(0.02, 0.22, e);
}
`;

/**
 * Ray-cast shadows against the caster planes (step 5). Needs FRAME_GLSL. Uniforms set by
 * renderer.setShadowUniforms(program, unit):
 *   u_mask      caster mask (RGBA8, mipmapped, channel c = coverage of the casters of plane CASTER_Z[c])
 *   u_casterZ   the four plane depths
 *   u_maskInfo  (frame px -> mask uv scale x, y, mask texels per reference px, max lod)
 * castShadow(P, L, size) = visibility 0..1 of the light at L (source size in world px) from the world point P.
 */
export const SHADOW_GLSL = `
uniform sampler2D u_mask;
uniform vec4 u_casterZ;
uniform vec4 u_maskInfo;

float castShadow(vec3 P, vec3 L, float size) {
  float vis = 1.0;
  float dz = L.z - P.z;
  for (int c = 0; c < 4; c++) {
    float zc = u_casterZ[c];
    float a = zc - P.z;
    float b = L.z - zc;
    if (a * b <= 0.0 || abs(a) < 0.5 || abs(b) < 0.5) continue;     // the plane is not strictly between P and L
    vec3 Q = P + (L - P) * (a / dz);
    vec2 uv = frameFromWorld(Q) * u_maskInfo.xy + 0.5;
    float pen = size * abs(a) / abs(b) * (u_cam.w / (u_cam.w + zc)) * u_maskInfo.z;   // penumbra width, mask texels
    float lod = clamp(log2(max(pen, 1.0)), 0.0, u_maskInfo.w);
    float occ = textureLod(u_mask, uv, lod)[c];
    vec2 e = min(uv, 1.0 - uv);
    occ *= smoothstep(0.0, 0.02, min(e.x, e.y));                     // nothing is known outside the mask
    vis *= 1.0 - occ;
  }
  return vis;
}
`;

/** GLSL literal of CAM_D, for the rare shader that wants it as a constant. */
export const CAM_D_GLSL = CAM_D.toFixed(1);
