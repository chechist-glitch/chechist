// AZAHAR engine - shaders of the TRACED REFLECTIONS of glossy surfaces (glass, metal, car paint, tiles, plastic,
// screens): rays marched in world space against the depth of the stacked layers (screen space). Pass order: ../ssr.js.
// The wet ground keeps its own exact per-layer reflection (atmos.js REFLECT_FS).

import { FRAME_GLSL } from './common.js';
import { IGN_GLSL } from './atmos.js';

/**
 * The material of a glossy texel from its gloss (RT2.b): roughness = 1 - gloss, reflectance at normal incidence f0
 * from plastic (0.04) to mirror-like metal / glass (0.6), Schlick fresnel on top. The scale Vida's materials use:
 * glass ~0.95, metal / car paint 0.8-0.9, tiles / plastic 0.6-0.7, matte <= 0.3 (no reflection).
 */
const MATERIAL_GLSL = `
float reflectance(float gloss, float cosT) {
  float f0 = mix(0.04, 0.6, smoothstep(0.72, 1.0, gloss));
  return (f0 + (1.0 - f0) * pow(1.0 - clamp(cosT, 0.0, 1.0), 5.0)) * smoothstep(0.35, 0.7, gloss);
}
`;

/**
 * TRACE (half resolution): for the glossiest of the 2 x 2 full-res texels, march the reflected ray in world space; a
 * hit is a sample that lies behind the visible surface by less than the thickness of a layer. The hit colour is read
 * from the lit scene (mipmapped: rough surfaces read a coarser level, a cone), the rays that leave the picture fade
 * to a blurred image of the surroundings.
 *   u_scene = lit scene before the reflections (mipmapped)   u_g2 / u_g3 = G-buffer (full res)
 *   u_ssr = (steps, strength, top mip level, layer thickness)   u_full = (full-res width, height, frame noise seed, 0)
 * Output: reflected radiance x reflectance (premultiplied, rgb), world depth of the surface (a; 0 = nothing).
 */
export const SSR_TRACE_FS = `
uniform sampler2D u_scene;
uniform sampler2D u_g2;
uniform sampler2D u_g3;
uniform vec4 u_ssr;
uniform vec4 u_full;
out vec4 o_color;
${FRAME_GLSL}
${IGN_GLSL}
${MATERIAL_GLSL}
void main() {
  ivec2 base = ivec2(gl_FragCoord.xy) * 2;
  ivec2 mx = ivec2(u_full.xy) - 1;
  ivec2 ip = base;
  float gloss = -1.0;
  for (int i = 0; i < 4; i++) {
    ivec2 q = min(base + ivec2(i & 1, i >> 1), mx);
    float g = texelFetch(u_g2, q, 0).b;
    if (g > gloss) { gloss = g; ip = q; }
  }
  vec4 g3 = texelFetch(u_g3, ip, 0);
  // matte, the wet ground (REFLECT_FS has it), the sky, pre-lit art: nothing to trace
  if (gloss < 0.35 || g3.b > 0.75 || g3.r > 20000.0 || g3.g < 0.5) { o_color = vec4(0.0); return; }
  vec3 N = decodeNormal(texelFetch(u_g2, ip, 0).xy);
  vec2 f = ((vec2(ip) + 0.5) / u_full.xy * 2.0 - 1.0) * u_view.xy;
  vec3 P = worldFromFrame(f, g3.r);
  vec3 V = normalize(P - cameraPos());
  vec3 R = reflect(V, N);
  float rough = 1.0 - gloss;
  float thick = u_ssr.w + abs(P.z) * 0.01;
  float eps = 1.0 + abs(P.z) * 0.002;
  float t = 2.0 + 2.5 * ign(gl_FragCoord.xy + u_full.z * 17.0);
  float hit = 0.0, tHit = 0.0;
  vec2 uvHit = vec2(0.0);
  for (int i = 0; i < 32; i++) {
    if (float(i) >= u_ssr.x) break;
    vec3 S = P + R * t;
    if (S.z < -u_cam.w + 8.0) break;                                // behind the lens
    vec2 uv = frameFromWorld(S) * u_view.zw * 0.5 + 0.5;
    if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) break;
    float d = S.z - texelFetch(u_g3, ivec2(uv * u_full.xy), 0).r;   // > 0: behind the surface seen there
    if (d > eps && d < thick) { hit = 1.0; uvHit = uv; tHit = t; break; }
    t *= 1.42;
  }
  float top = u_ssr.z;
  vec3 col;
  // what the ray finds (a cone for rough surfaces), else a blurred image of what is around
  vec2 uvP = (f * u_view.zw) * 0.5 + 0.5;
  vec3 env = textureLod(u_scene, clamp(uvP + R.xy * 0.08, 0.001, 0.999), top).rgb * 0.45;
  if (hit > 0.0) {
    float lod = clamp(log2(1.0 + rough * rough * tHit * 0.6), 0.0, top);
    vec2 e = abs(uvHit * 2.0 - 1.0);
    float fade = (1.0 - smoothstep(0.82, 1.0, max(e.x, e.y))) * (1.0 - smoothstep(0.6, 1.0, tHit / 400.0));
    col = mix(env, textureLod(u_scene, uvHit, lod).rgb, fade);
  } else col = env;
  float F = reflectance(gloss, dot(-V, N)) * u_ssr.y;
  o_color = vec4(col * F, g3.r);
}`;

/**
 * TEMPORAL accumulation (half resolution): the trace of this frame blended with the history reprojected to where
 * this surface was last frame (the camera moves, the layers have parallax), the history dropped where the depth
 * does not match (something moved in front).
 *   u_cur = this frame's trace   u_hist = last frame's accumulation
 *   u_prev = (camera x, camera y, shiftY, 0) of last frame   u_prevView = (half width, half height, 0, 0) of last frame
 *   u_acc = (history weight, 0, 0, 0)
 */
export const SSR_TEMPORAL_FS = `
uniform sampler2D u_cur;
uniform sampler2D u_hist;
uniform vec4 u_prev;
uniform vec4 u_prevView;
uniform vec4 u_acc;
out vec4 o_color;
${FRAME_GLSL}
void main() {
  vec4 c = texelFetch(u_cur, ivec2(gl_FragCoord.xy), 0);
  if (c.a <= 0.0 || u_acc.x <= 0.0) { o_color = c; return; }
  vec3 P = worldFromFrame(fragToFrame(gl_FragCoord.xy), c.a);
  float p = u_cam.w / max(u_cam.w + P.z, 1.0);
  vec2 fp = (P.xy - u_prev.xy) * p - vec2(0.0, u_prev.z);
  vec2 uv = fp / u_prevView.xy * 0.5 + 0.5;
  if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) { o_color = c; return; }
  vec4 h = textureLod(u_hist, uv, 0.0);
  float ok = step(abs(h.a - c.a), 2.0 + abs(c.a) * 0.02);
  o_color = vec4(mix(c.rgb, h.rgb, u_acc.x * ok), c.a);
}`;

/**
 * COMPOSITE (full resolution, additive over the lit scene): the accumulated reflection, upsampled, kept to the
 * glossy texels of the full-res G-buffer (no bleeding onto matte neighbours).
 *   u_refl = accumulated reflection (half res)
 */
export const SSR_COMPOSITE_FS = `
uniform sampler2D u_refl;
uniform sampler2D u_g2;
uniform sampler2D u_g3;
in vec2 v_uv;
out vec4 o_color;
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  float gloss = texelFetch(u_g2, ip, 0).b;
  vec4 g3 = texelFetch(u_g3, ip, 0);
  if (gloss < 0.35 || g3.b > 0.75) discard;
  vec4 r = textureLod(u_refl, v_uv, 0.0);
  o_color = vec4(r.rgb * smoothstep(0.35, 0.7, gloss), 0.0);
}`;
