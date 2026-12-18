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
uniform float u_glow;       // the duck of renderer.js (1 = off): emissive and sky dim while a blast flashes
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
  vec3 col = alb * mix(u_ambGround, u_ambSky, N.y * 0.5 + 0.5) + em * u_glow;
  if (g0.a < 0.999) {
    vec2 f = fragToFrame(gl_FragCoord.xy);
    vec2 q = vec2(f.x, f.y + u_cam.z);                 // horizon-relative position, reference px
    col += (skyGradient(q.y / u_cam.w) + skyStars(q)) * (1.0 - g0.a) * u_glow;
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
 *   u_lmisc  = (specular strength, lightOnly 0/1, specular model (look 2), glint strength (0 = off))
 *   u_contact = (steps (0 = off), reach in layer px, thickness in layer px, strength 0..1) of the screen-space
 *               contact shadows: a short ray marched from the shaded point towards the light through the G-buffer
 *               depth (RT3.r). Every slice of a pixel volume and every part with its own dz has its own depth
 *               there, so each layer of a stack throws a small accurate shadow on the layers behind it - a sill on
 *               the wall, a frame on the glass, a ball on the ground - from every shadow-casting light: this is
 *               what makes flat layers read as stacked. A sample is occluded when it lies BEHIND the visible
 *               surface by less than the thickness (things much nearer the camera are left to the caster planes).
 *               Samples crowd towards the shaded point (quadratic spacing) because the occluders are 1..12 texels
 *               away; lengths scale with depth so they stay constant in texels on every layer. Flat layers have
 *               constant depth, so there is no self-shadowing ("acne") to fight: the bias only covers the
 *               half-float depth step.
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
uniform vec4 u_contact;
uniform float u_trace;      // 1 = the short traced shadow of the layers for EVERY light, not only the shadow casters
out vec4 o_color;
${FRAME_GLSL}
${SHADOW_GLSL}
float glintHash(uint n, uint s) {
  n ^= s * 0x9E3779B9u; n ^= n >> 16; n *= 0x7FEB352Du; n ^= n >> 15; n *= 0x846CA68Bu; n ^= n >> 16;
  return float(n >> 8) * (1.0 / 16777216.0);
}
float contactShadow(vec3 P, vec3 Ld, float dist) {
  int n = int(u_contact.x);
  float wsc = (u_cam.w + P.z) / u_cam.w;                 // world px per layer px at this depth
  float thick = u_contact.z * wsc;
  // the ray comes nearer by -Ld.z per unit: once it is the thickness in front of P nothing in range can hide it
  float reach = min(min(u_contact.y * wsc, dist * 0.92), thick / max(-Ld.z, 1e-3));
  float bias = 0.25 * wsc + abs(P.z) * 0.0012;           // a quarter of a slice, above the half-float depth step
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float occ = 0.0;
  for (int i = 0; i < n; i++) {
    float f = (float(i) + 0.3 + 0.7 * jit) / float(n);
    vec3 S = P + Ld * (reach * f * f);
    vec2 uv = frameFromWorld(S) * u_view.zw * 0.5 + 0.5;
    if (uv.x <= 0.0 || uv.y <= 0.0 || uv.x >= 1.0 || uv.y >= 1.0) break;
    float d = S.z - texelFetch(u_g3, ivec2(uv * u_res.xy), 0).r;      // > 0: the sample is behind the visible surface
    if (d > bias && d < thick) {
      occ = max(occ, 1.0 - 0.5 * f);
      if (occ > 0.9) break;
    }
  }
  return 1.0 - occ * u_contact.w;
}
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

  // rim (sprite FACES only): lights beside or behind a card still catch its bevelled edges - as far as the bump
  // factor of the volumes leaves any tilt in the normal. CORE texels (flags 0.25) are real sides: no rim. The cut
  // edge of a flat card (flags 0.02 .. 0.12, gbuffer.js) carries its own gain: the back light of the claroscuro.
  float rim = 0.0;
  if (g3.b < 0.125) {
    float k = 1.0 + N.z;                                // 0 for texels facing the camera, 1 for edge-on texels
    vec2 n2 = N.xy / max(length(N.xy), 1e-4);
    float cut = g3.b > 0.015 ? (g3.b - 0.02) * 40.0 : 1.0;
    rim = clamp(dot(n2, Ld.xy) + 0.6 * max(Ld.z, 0.0), 0.0, 1.0) * k * k * u_lcone.w * cut;
  }

  // specular: Blinn-Phong
  vec3 V = normalize(cameraPos() - P);
  vec3 H = normalize(Ld + V);
  float sexp = mix(8.0, 128.0, gloss);
  float spec = pow(max(dot(N, H), 0.0), sexp) * gloss * step(0.0, ndl) * u_lmisc.x * g0.a;
  if (u_lmisc.z > 0.0) {
    // look 2: energy-normalised lobe (tight highlights on metal / glass / water are brighter, not just smaller),
    // Schlick fresnel (grazing light on the wet ground flares), and wet surfaces darken their diffuse (water
    // fills the pores: the colour deepens while the highlight takes the light)
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(H, V), 0.0, 1.0), 5.0);
    float norm = (sexp + 8.0) / 40.0;
    spec = mix(spec, spec * norm * (0.35 + 2.2 * fres), u_lmisc.z);
    alb *= mix(1.0, 1.0 - 0.35 * smoothstep(0.55, 0.95, gloss), u_lmisc.z);
  }
  // GLINTS: wet ground, puddles, metal, glass and car paint catch the light in tiny strong points - one microfacet
  // per world cell (~1.3 px), tilted at random, flashes when it lines up with this light and the camera. They twinkle
  // as the camera moves (the half vector turns) and as the rain strikes the facets anew; HDR, so out of focus they
  // open into bokeh (dof.js)
  if (u_lmisc.w > 0.0 && gloss > 0.3) {
    uvec3 q = uvec3(ivec3(floor(P * 0.75)));
    uint h = q.x * 0x9E3779B1u ^ q.y * 0x85EBCA77u ^ q.z * 0xC2B2AE3Du;
    float strike = floor(u_time * (0.4 + 1.6 * glintHash(h, 1u)) + glintHash(h, 2u) * 9.0);
    uint h2 = h ^ (uint(strike) * 0x27D4EB2Du);
    vec3 Nm = normalize(N + (vec3(glintHash(h2, 3u), glintHash(h2, 4u), glintHash(h2, 5u)) - 0.5) * 0.55);
    float g = pow(max(dot(Nm, H), 0.0), 2400.0) * smoothstep(0.45, 0.9, gloss) * step(0.0, ndl) * g0.a;
    spec += g * u_lmisc.w * u_lmisc.x * 90.0;        // x the light's own specular: a flash with specular 2 glints twice as hard
  }

  float sh = 1.0, cs = 1.0;
  if (u_lcone.z > 0.5) {
    sh = castShadow(P, Lp, u_lcolor.w);
    if (u_contact.x > 0.5 && ndl > 0.02 && sh > 0.02) cs = contactShadow(P, Ld, sqrt(d2));
  } else if (u_trace > 0.5 && u_contact.x > 0.5 && ndl > 0.02) cs = contactShadow(P, Ld, sqrt(d2));   // neons, signs ...

  o_color = vec4(u_lcolor.rgb * (att * sh) * (alb * (diff * cs + rim) + vec3(spec * cs)), 0.0);
}`;

/**
 * Simple resolve to the canvas + the debug views of stage E1.
 *   u_mode: 0 final (exposure, ACES fit, sRGB, dither)  1 albedo  2 normal  3 depth  4 emissive  5 gloss
 *           6 lit  7 flags  8 caster mask  9 coverage  10 raw HDR / 4
 *           11 lonchas: RT1 as written by the DEBUG_LONCHAS shader variants (every slice index of a pixel volume in
 *              its own flat colour, cores darker; sprites without heights dark grey; grounds / walls dim)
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
  } else if (u_mode == 11) {
    c = toSRGB(texelFetch(u_g1, ip, 0).rgb);
  } else {
    c = toSRGB(texelFetch(u_scene, ip, 0).rgb * 0.25);
  }
  o_color = vec4(c, 1.0);
}`;
