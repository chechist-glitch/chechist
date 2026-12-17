// AZAHAR engine - shaders of the G-buffer pass (steps 2-4) and of the caster mask (step 5).
//
// G-BUFFER LAYOUT (4 colour attachments, blending ONE / ONE_MINUS_SRC_ALPHA on all of them)
//   RT0 RGBA8   rgb = albedo of LIT surfaces, sRGB-encoded, premultiplied by coverage   a = total coverage (smooth)
//   RT1 RGBA16F rgb = linear HDR radiance that needs no lighting, premultiplied:         a = coverage (smooth)
//                     emissive texels AND the whole albedo of UNLIT (pre-lit) layers / grounds
//   RT2 RGBA8   rg = normal.xy encoded (see encodeNormal), b = gloss                     a = 1 where written (hard)
//   RT3 RGBA16F r = world z, g = lit amount (1 lit, 0 pre-lit), b = flags                a = 1 where written (hard)
//                     flags: 0 = sprite, 0.5 = wall / non-reflective ground, 1 = reflective ground
//   Clear: RT0 = 0, RT1 = 0, RT2 = encoded (0, 0) with gloss 0, RT3 = (Z_SKY, 0, 0, 0).
//
// NOTE (deviation from the first design): unlit art writes BLACK albedo to RT0 and its colour to RT1. That keeps
// "lit or not" a smoothly blended quantity, so anti-aliased silhouettes between lit and unlit art never show a
// bright or dark fringe, and the lighting passes need no per-pixel "lit" branch (albedo 0 = nothing to light).

import { EMISSIVE_SCALE } from '../../constants.js';
import { FRAME_GLSL, NOISE_GLSL } from './common.js';

/**
 * Instanced sprite quad. Per-instance attributes (5 x vec4, see SpriteList in renderer.js):
 *   a_posAnchor = (x, y in layer px, anchor x, anchor y in texels from the frame's bottom-left)
 *   a_frame     = (frame x, y, w, h in texels, top-left origin)
 *   a_xform     = (cos rot, sin rot, scale x (negative = flipX), scale y)
 *   a_tint      = (r, g, b, alpha)
 *   a_misc      = (emissive gain x driver, caster channel, holo, unused)
 * Uniforms: u_layer = (layer px of the frame centre: cam.x * p, cam.y * p + shiftY, layer z, lit 0/1)
 *           u_proj  = (ndc per reference px x, y, target px per reference px, unused)
 * The quad is grown by one target pixel on every side so that the analytic edge has room.
 */
export const SPRITE_VS = `
layout(location = 0) in vec4 a_posAnchor;
layout(location = 1) in vec4 a_frame;
layout(location = 2) in vec4 a_xform;
layout(location = 3) in vec4 a_tint;
layout(location = 4) in vec4 a_misc;
uniform vec4 u_layer;
uniform vec4 u_proj;
out vec2 v_t;            // texel coordinates inside the frame, origin bottom-left, +y up
flat out vec4 v_frame;
flat out vec4 v_tint;
flat out vec4 v_misc;
flat out vec3 v_rot;     // cos, sin, flip sign
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 size = a_frame.zw;
  vec2 s = a_xform.zw;
  vec2 pad = 1.0 / (max(abs(s), vec2(1e-4)) * u_proj.z);
  vec2 q = mix(-pad, size + pad, corner);
  vec2 l = (q - a_posAnchor.zw) * s;
  vec2 pos = a_posAnchor.xy + vec2(a_xform.x * l.x - a_xform.y * l.y, a_xform.y * l.x + a_xform.x * l.y);
  gl_Position = vec4((pos - u_layer.xy) * u_proj.xy, 0.0, 1.0);
  v_t = q;
  v_frame = a_frame;
  v_tint = a_tint;
  v_misc = a_misc;
  v_rot = vec3(a_xform.xy, s.x < 0.0 ? -1.0 : 1.0);
}`;

/**
 * Sprite fragment shader. Variants: (default) G-buffer; #define MASK = caster mask (coverage into channel a_misc.y).
 * Texel anti-aliasing ("sharp bilinear"): texels stay crisp, edges get exactly one screen pixel of filtering.
 * Textures are premultiplied by the albedo alpha at upload (see SpriteTex), so filtered samples divide cleanly.
 */
export const SPRITE_FS = `
uniform sampler2D u_albedo;
uniform sampler2D u_normal;
uniform sampler2D u_emissive;
uniform vec4 u_layer;
in vec2 v_t;
flat in vec4 v_frame;
flat in vec4 v_tint;
flat in vec4 v_misc;
flat in vec3 v_rot;
#ifdef MASK
layout(location = 0) out vec4 o_mask;
#else
layout(location = 0) out vec4 o_albedo;
layout(location = 1) out vec4 o_emissive;
layout(location = 2) out vec4 o_normal;
layout(location = 3) out vec4 o_depth;
#endif
${FRAME_GLSL}
void main() {
  vec2 size = v_frame.zw;
  vec2 fw = max(fwidth(v_t), vec2(1e-5));                       // texels per screen pixel
  // one-screen-pixel box edge of the frame rectangle
  vec2 e = clamp(v_t / fw + 0.5, 0.0, 1.0) * clamp((size - v_t) / fw + 0.5, 0.0, 1.0);
  float edge = e.x * e.y;
  // sharp bilinear
  vec2 ts = vec2(v_frame.x + v_t.x, v_frame.y + size.y - v_t.y);
  vec2 c = floor(ts + 0.5);
  ts = c + clamp((ts - c) / min(fw, vec2(1.0)), -0.5, 0.5);
  ts = clamp(ts, v_frame.xy + 0.5, v_frame.xy + size - 0.5);    // never bleed into a neighbouring frame
  vec2 uv = ts / vec2(textureSize(u_albedo, 0));
  vec4 alb = texture(u_albedo, uv);                             // sRGB colour x alpha, alpha
  float cov = alb.a * edge * v_tint.a;
  if (cov < 0.004) discard;
#ifdef MASK
  o_mask = cov * vec4(equal(vec4(v_misc.y), vec4(0.0, 1.0, 2.0, 3.0)));
#else
  float lit = u_layer.w;
  float hard = step(0.5, cov);
  float ia = 1.0 / max(alb.a, 1e-4);
  vec4 nrm = texture(u_normal, uv);
  vec3 n = nrm.rgb / max(nrm.a, 1e-4);
  vec3 em = min(texture(u_emissive, uv).rgb * ia, vec3(1.0));
  vec3 rad = pow(em, vec3(2.2)) * (${EMISSIVE_SCALE.toFixed(3)} * v_misc.x);
  vec3 col = alb.rgb * ia * v_tint.rgb;                         // straight sRGB albedo x tint
  if (lit < 0.5) {
    rad += pow(col, vec3(2.2));
    o_albedo = vec4(0.0, 0.0, 0.0, cov);
  } else {
    o_albedo = vec4(min(col, vec3(1.0)) * cov, cov);
  }
  o_emissive = vec4(rad * cov, cov);
  vec2 nxy = (n.xy * 255.0 - 128.0) / 127.0;
  nxy.x *= v_rot.z;
  nxy = vec2(v_rot.x * nxy.x - v_rot.y * nxy.y, v_rot.y * nxy.x + v_rot.x * nxy.y);
  nxy /= max(length(nxy), 1.0);
  o_normal = vec4(encodeNormal(nxy), n.b * lit, 1.0) * hard;
  o_depth = vec4(u_layer.z, lit, 0.0, 1.0) * hard;
#endif
}`;

/**
 * Ground / wall quad: any world-space parallelogram, drawn with true perspective.
 * Uniforms: u_origin + s * u_axisS + t * u_axisT (world), s, t = 0..1 over the 4 vertices of a triangle strip.
 */
export const PLANE_VS = `
uniform vec3 u_origin;
uniform vec3 u_axisS;
uniform vec3 u_axisT;
out vec3 v_world;
${FRAME_GLSL}
void main() {
  vec2 st = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec3 P = u_origin + u_axisS * st.x + u_axisT * st.y;
  float w = (u_cam.w + P.z) / u_cam.w;
  vec2 ndc = ((P.xy - u_cam.xy) / w - vec2(0.0, u_cam.z)) * u_view.zw;
  gl_Position = vec4(ndc * w, 0.0, w);          // w makes v_world interpolate perspective-correctly
  v_world = P;
}`;

/**
 * Ground / wall fragment shader.
 *   u_tU, u_tV : texel coordinate of the tile = (dot(world, u_tU), dot(world, u_tV))
 *   u_T, u_B, u_N : world directions of the tile's +x, of its "up" (texture row 0 side) and of the surface normal
 *   u_surf = (gloss multiplier, puddle amount 0..1 (0 = none), puddle seed, normal-map strength)
 *   u_kind = (lit 0/1, flags value written to RT3.b, rain intensity (stage E2: ripples), unused)
 *   u_tint = albedo tint
 */
export const PLANE_FS = `
uniform sampler2D u_albedo;
uniform sampler2D u_normal;
uniform sampler2D u_emissive;
uniform vec3 u_tU;
uniform vec3 u_tV;
uniform vec3 u_T;
uniform vec3 u_B;
uniform vec3 u_N;
uniform vec4 u_surf;
uniform vec4 u_kind;
uniform vec3 u_tint;
in vec3 v_world;
layout(location = 0) out vec4 o_albedo;
layout(location = 1) out vec4 o_emissive;
layout(location = 2) out vec4 o_normal;
layout(location = 3) out vec4 o_depth;
${FRAME_GLSL}
${NOISE_GLSL}
// puddle (x) and damp ring (y) of one cell of the 1 x 2 world px puddle grid: hard 0/1 values = pixelated outlines
vec2 puddleAt(vec2 cell) {
  vec2 w = vec2(cell.x + 0.5, cell.y * 2.0 + 1.0);
  int seed = int(u_surf.z);
  float n = vnoise(w / 57.0, seed) * 0.6 + vnoise(w / 21.0 + 13.7, seed + 5) * 0.4;
  float th = mix(0.80, 0.42, u_surf.y);
  return vec2(step(th, n), step(th - 0.05, n));
}
void main() {
  // texel-AA tile lookup; when the tile is minified the mip chain (+ anisotropy) takes over
  vec2 t = vec2(dot(v_world, u_tU), dot(v_world, u_tV));
  vec2 fw = max(fwidth(t), vec2(1e-5));
  vec2 c = floor(t + 0.5);
  vec2 ts = c + clamp((t - c) / min(fw, vec2(1.0)), -0.5, 0.5);
  vec2 isz = 1.0 / vec2(textureSize(u_albedo, 0));
  vec2 gx = dFdx(t) * isz, gy = dFdy(t) * isz;
  vec2 uv = ts * isz;
  vec4 alb = textureGrad(u_albedo, uv, gx, gy);
  vec4 nrm = textureGrad(u_normal, uv, gx, gy);
  vec3 em = textureGrad(u_emissive, uv, gx, gy).rgb;
  vec3 n = nrm.rgb / max(nrm.a, 1e-4);
  vec2 nt = clamp((n.xy * 255.0 - 128.0) / 127.0, -1.0, 1.0) * u_surf.w;
  float gloss = clamp(n.b * u_surf.x, 0.0, 1.0);
  vec3 col = alb.rgb * u_tint;

  // wetness: pixelated puddles, anti-aliased like texels (4 nearest cells of the puddle grid)
  vec2 pd = vec2(0.0);
  if (u_surf.y > 0.0) {
    vec2 g = vec2(dot(v_world, u_T), dot(v_world, u_B) * 0.5);
    vec2 gfw = max(fwidth(g), vec2(1e-5));
    vec2 gc = floor(g + 0.5);
    vec2 w = clamp((g - gc) / min(gfw, vec2(1.0)), -0.5, 0.5) + 0.5;
    pd = mix(mix(puddleAt(gc + vec2(-1.0, -1.0)), puddleAt(gc + vec2(0.0, -1.0)), w.x),
             mix(puddleAt(gc + vec2(-1.0, 0.0)), puddleAt(gc), w.x), w.y);
    gloss = mix(mix(gloss, min(gloss + 0.22, 1.0), pd.y), 1.0, pd.x);
    col *= mix(1.0, 0.85, pd.y) * mix(1.0, 0.62, pd.x);
    nt *= 1.0 - pd.x;
    // STAGE E2 (step 7): when u_kind.z (rain intensity) > 0 add animated concentric ripples to nt inside puddles.
  }

  vec3 N = normalize(u_T * nt.x + u_B * nt.y + u_N * sqrt(max(1.0 - dot(nt, nt), 0.0)));
  N.z = min(N.z, 0.0);                                  // the G-buffer normal always faces the camera
  vec2 nxy = N.xy / max(length(N), 1e-4);

  float lit = u_kind.x;
  vec3 rad = pow(min(em, vec3(1.0)), vec3(2.2)) * ${EMISSIVE_SCALE.toFixed(3)};
  if (lit < 0.5) {
    rad += pow(col, vec3(2.2));
    o_albedo = vec4(0.0, 0.0, 0.0, 1.0);
  } else {
    o_albedo = vec4(min(col, vec3(1.0)), 1.0);
  }
  o_emissive = vec4(rad, 1.0);
  o_normal = vec4(encodeNormal(nxy), gloss * lit, 1.0);
  o_depth = vec4(v_world.z, lit, u_kind.y, 1.0);
}`;
