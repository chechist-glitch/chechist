// AZAHAR engine - shaders of the lighting pass (step 6) and of the simple resolve / debug views.

import { FRAME_GLSL, NOISE_GLSL, SKY_GLSL, SHADOW_GLSL } from './common.js';

/**
 * 6a. Base pass (fullscreen, no blending): ambient x albedo + unlit radiance (RT1) + sky behind partial coverage.
 *   u_g0..u_g3 = G-buffer, u_ambSky / u_ambGround = hemisphere ambient, u_lightOnly = 1 for the 'light' debug view
 *   (albedo replaced by 50% grey on lit surfaces, no emissive).
 */
export const BASE_FS = `
uniform sampler2D u_g0;
uniform sampler2D u_g1;
uniform sampler2D u_g2;
uniform sampler2D u_g3;
uniform vec3 u_ambSky;
uniform vec3 u_ambGround;
uniform float u_lightOnly;
out vec4 o_color;
${FRAME_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 g0 = texelFetch(u_g0, ip, 0);
  vec3 em = texelFetch(u_g1, ip, 0).rgb;
  vec4 g2 = texelFetch(u_g2, ip, 0);
  vec3 alb = pow(g0.rgb / max(g0.a, 1e-4), vec3(2.2)) * g0.a;
  if (u_lightOnly > 0.5) { alb = vec3(0.5 * g0.a * texelFetch(u_g3, ip, 0).g); em = vec3(0.0); }
  vec3 N = decodeNormal(g2.xy);
  vec3 col = alb * mix(u_ambGround, u_ambSky, N.y * 0.5 + 0.5) + em;
  if (g0.a < 0.999) {
    vec2 f = fragToFrame(gl_FragCoord.xy);
    vec2 q = vec2(f.x, f.y + u_cam.z);                 // horizon-relative position, reference px
    col += (skyGradient(q.y / u_cam.w) + skyStars(q)) * (1.0 - g0.a);
  }
  o_color = vec4(col, 1.0);
}`;

/**
 * 6b. One light, additive, scissored to its screen bounds.
 *   u_lpos   = (x, y, z, radius)                         world
 *   u_lpos2  = (x2, y2, z2, type)                        type: 0 point, 1 spot, 2 tube (second end point)
 *   u_lcolor = (rgb x intensity x driver, source size)
 *   u_ldir   = (spot direction normalised, falloff length h)
 *   u_lcone  = (cos outer angle, cos inner angle, castShadow 0/1, rim strength)
 *   u_lmisc  = (specular strength, lightOnly 0/1, 0, 0)
 */
export const LIGHT_FS = `
uniform sampler2D u_g0;
uniform sampler2D u_g2;
uniform sampler2D u_g3;
uniform vec4 u_lpos;
uniform vec4 u_lpos2;
uniform vec4 u_lcolor;
uniform vec4 u_ldir;
uniform vec4 u_lcone;
uniform vec4 u_lmisc;
out vec4 o_color;
${FRAME_GLSL}
${SHADOW_GLSL}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 g0 = texelFetch(u_g0, ip, 0);
  if (g0.a <= 0.0) discard;
  vec4 g3 = texelFetch(u_g3, ip, 0);
  vec3 P = worldFromFrame(fragToFrame(gl_FragCoord.xy), g3.r);

  vec3 Lp = u_lpos.xyz;
  if (u_lpos2.w > 1.5) {                                // tube: closest point of the segment
    vec3 ab = u_lpos2.xyz - Lp;
    Lp += ab * clamp(dot(P - Lp, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
  }
  vec3 d = Lp - P;
  float d2 = dot(d, d);
  float r2 = u_lpos.w * u_lpos.w;
  if (d2 >= r2) discard;
  float win = 1.0 - d2 / r2;
  float att = win * win / (1.0 + d2 / (u_ldir.w * u_ldir.w));
  vec3 Ld = d * inversesqrt(max(d2, 1e-4));
  if (u_lpos2.w > 0.5 && u_lpos2.w < 1.5) att *= smoothstep(u_lcone.x, u_lcone.y, dot(-Ld, u_ldir.xyz));
  if (att < 0.0004) discard;

  vec4 g2 = texelFetch(u_g2, ip, 0);
  vec3 alb = pow(g0.rgb / max(g0.a, 1e-4), vec3(2.2)) * g0.a;
  if (u_lmisc.y > 0.5) alb = vec3(0.5 * g0.a * g3.g);
  float gloss = g2.b;
  if (alb.r + alb.g + alb.b + gloss <= 0.0) discard;   // pre-lit art: nothing to light

  vec3 N = decodeNormal(g2.xy);
  float ndl = dot(N, Ld);
  float diff = clamp((ndl + 0.15) / 1.15, 0.0, 1.0);

  // rim (sprites only): lights beside or behind a sprite still catch its bevelled edges
  float rim = 0.0;
  if (g3.b < 0.25) {
    float k = 1.0 + N.z;                                // 0 for texels facing the camera, 1 for edge-on texels
    vec2 n2 = N.xy / max(length(N.xy), 1e-4);
    rim = clamp(dot(n2, Ld.xy) + 0.6 * max(Ld.z, 0.0), 0.0, 1.0) * k * k * u_lcone.w;
  }

  // specular: Blinn-Phong
  vec3 V = normalize(cameraPos() - P);
  vec3 H = normalize(Ld + V);
  float spec = pow(max(dot(N, H), 0.0), mix(8.0, 128.0, gloss)) * gloss * step(0.0, ndl) * u_lmisc.x * g0.a;

  float sh = 1.0;
  if (u_lcone.z > 0.5) sh = castShadow(P, Lp, u_lcolor.w);

  o_color = vec4(u_lcolor.rgb * (att * sh) * (alb * (diff + rim) + vec3(spec)), 0.0);
}`;

/**
 * Simple resolve to the canvas + the debug views of stage E1.
 *   u_mode: 0 final (exposure, ACES fit, sRGB, dither)  1 albedo  2 normal  3 depth  4 emissive  5 gloss
 *           6 lit  7 flags  8 caster mask  9 coverage  10 raw HDR / 4
 * Stage E2 replaces mode 0 with the full post chain (step 13) and adds its own views.
 */
export const RESOLVE_FS = `
uniform sampler2D u_scene;
uniform sampler2D u_g0;
uniform sampler2D u_g1;
uniform sampler2D u_g2;
uniform sampler2D u_g3;
uniform sampler2D u_mask;
uniform int u_mode;
uniform float u_exposure;
in vec2 v_uv;
out vec4 o_color;
${FRAME_GLSL}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 x) { return pow(max(x, vec3(0.0)), vec3(1.0 / 2.2)); }
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec3 c;
  if (u_mode == 0) {
    c = toSRGB(aces(texelFetch(u_scene, ip, 0).rgb * u_exposure));
    float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    c += (n - 0.5) / 255.0;
  } else if (u_mode == 1) {
    c = texelFetch(u_g0, ip, 0).rgb;
  } else if (u_mode == 2) {
    vec4 g2 = texelFetch(u_g2, ip, 0);
    vec3 N = decodeNormal(g2.xy);
    c = vec3(N.xy * 0.5 + 0.5, -N.z) * g2.a;
  } else if (u_mode == 3) {
    c = vec3(0.6 * u_cam.w / (u_cam.w + texelFetch(u_g3, ip, 0).r));
  } else if (u_mode == 4) {
    c = toSRGB(aces(texelFetch(u_g1, ip, 0).rgb));
  } else if (u_mode == 5) {
    c = vec3(texelFetch(u_g2, ip, 0).b);
  } else if (u_mode == 6) {
    c = vec3(texelFetch(u_g3, ip, 0).g);
  } else if (u_mode == 7) {
    c = vec3(texelFetch(u_g3, ip, 0).b);
  } else if (u_mode == 8) {
    vec4 m = texture(u_mask, (v_uv - 0.5) / 1.5 + 0.5);
    c = m.rgb + m.a * vec3(0.7, 0.7, 0.0) + 0.15 * texelFetch(u_g0, ip, 0).a;
  } else if (u_mode == 9) {
    c = vec3(texelFetch(u_g0, ip, 0).a);
  } else {
    c = toSRGB(texelFetch(u_scene, ip, 0).rgb * 0.25);
  }
  o_color = vec4(c, 1.0);
}`;
