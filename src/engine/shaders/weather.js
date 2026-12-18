// AZAHAR engine - shaders of the WEATHER (src/weather/render.js draws them through the hooks of atmos.js).
//
//   SHEETS_FS   rain curtains and ground fog in many depth sheets, far to near, in one full-screen pass
//   DROPS_VS/FS big out-of-focus drops right in front of the lens (drawn after the lens blur, over the foreground)
//   GLASS_VS/FS water running down the shop windows
//
// The sheets are a volume sampled at N depths. Every sheet is a SLAB of depth (its share of the range): the part
// of it in front of the surface seen at that pixel counts, so the ground gets the fog and the rain veil of exactly
// the depth it has (no bands), and a sheet behind an object never shows in front of it. Each sheet moves with its
// own parallax and is blurred like the lens blurs its depth: the rain has as many planes of parallax as sheets.

import { FRAME_GLSL, NOISE_GLSL } from './common.js';
import { COC_GLSL } from './atmos.js';

const HASH_GLSL = `
float wh1(uint n, uint s) {
  uint h = (n * 0x9E3779B1u) ^ (s * 0x85EBCA77u + 0x7F4A7C15u);
  h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12; h *= 0x297A2D39u; h ^= h >> 15;
  return float(h >> 8) * (1.0 / 16777216.0);
}
`;

/**
 * Rain curtains + ground fog, N depth sheets in one pass. Output premultiplied (rgb = light added, a = how much of
 * the scene the sheets hide), blended ONE / ONE_MINUS_SRC_ALPHA over the scene (alpha of the target kept).
 *   u_wr  = (rain amount 0..1.3, wind slant dx/dy, fall speed world px/s, streak brightness)
 *   u_wf  = (fog density per world px, fog height world px, fog drift world px/s, rain veil per world px)
 *   u_wl  = (glow gain, lightning flash, number of sheets, far z)
 *   u_wn  = (near z, streak density, cold 0..1, 0)
 *   u_fogLit = colour of the unlit weather fog / rain veil
 */
export const SHEETS_FS = `
uniform sampler2D u_g3;
uniform sampler2D u_glow;
uniform vec4 u_wr;
uniform vec4 u_wf;
uniform vec4 u_wl;
uniform vec4 u_wn;
uniform vec3 u_fogLit;
in vec2 v_uv;
out vec4 o_color;
${FRAME_GLSL}
${NOISE_GLSL}
${COC_GLSL}
${HASH_GLSL}
// one curtain of streaks at depth z (parallax p), layer coordinates q
float streaks(vec2 f, float p, float coc, float seed, float dens) {
  vec2 q = f + u_cam.xy * p;
  q.x += u_wr.y * q.y;                                    // the columns lean with the wind
  float cw = 1.6 + 4.2 * min(p, 1.4);                     // column spacing, ref px
  float col = floor(q.x / cw);
  uint ic = uint(int(col) + 100000), is = uint(seed);
  float h0 = wh1(ic, is), h1 = wh1(ic, is + 7u), h2 = wh1(ic, is + 13u);
  if (h0 > dens) return 0.0;
  float x = (col + 0.15 + 0.7 * h1) * cw;
  float wdt = max(0.18, 0.42 * p) + coc;                 // streak half width, ref px (wider when out of focus)
  float pxs = 1.2 * u_view.y * u_res.w;                  // ~ half a target pixel in ref px
  float we = max(wdt, pxs);
  float ax = clamp(1.0 - abs(q.x - x) / we, 0.0, 1.0) * (wdt / we) * (0.42 / max(wdt, 0.42));
  if (ax <= 0.0) return 0.0;
  float speed = u_wr.z * p * (0.85 + 0.3 * h2);
  float len = speed * 0.036 + 2.0 * coc + 1.0;
  float per = len * (2.0 + 5.0 * h1) + 6.0;
  float a = mod(q.y + u_time * speed + h2 * 977.0, per);
  if (a > len) return 0.0;
  return ax * sin(3.14159 * a / len) * (0.55 + 0.9 * h2);
}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  float zs = texelFetch(u_g3, ip, 0).r;
  vec2 f = fragToFrame(gl_FragCoord.xy);
  vec3 glow = textureLod(u_glow, v_uv, 0.0).rgb * u_wl.x;
  float rain = u_wr.x;
  int N = int(u_wl.z);
  float wn = u_cam.w + u_wn.x, wf = u_cam.w + u_wl.w;
  float lr = log(wf / wn);
  vec3 acc = vec3(0.0);
  float T = 1.0;
  for (int i = 0; i < 16; i++) {
    if (i >= N) break;
    float fi = float(i);
    float zA = wn * exp(lr * max(fi - 0.5, 0.0) / float(N - 1)) - u_cam.w;
    float zB = wn * exp(lr * min(fi + 0.5, float(N - 1)) / float(N - 1)) - u_cam.w;
    float z = wn * exp(lr * fi / float(N - 1)) - u_cam.w;
    float frac = clamp((zs - zA) / max(zB - zA, 1e-3), 0.0, 1.0);
    if (frac <= 0.0) break;                                // this sheet and every farther one lie behind the surface
    vec3 P = worldFromFrame(f, z);
    float p = u_cam.w / (u_cam.w + z);
    float thick = (zB - zA) * frac;
    // ground fog: thick at the ground, thinning with height, drifting with the wind in slow rolls
    float dens = 0.0;
    if (u_wf.x > 0.0) {
      float h = max(P.y, 0.0);
      vec2 nq = vec2((P.x - u_time * u_wf.z) * 0.0055 + fi * 3.7, P.y * 0.016 - u_time * 0.05);
      float n = vnoise(nq, 61) * 0.6 + vnoise(nq * 2.6 + 4.3, 67) * 0.4;
      float roll = exp(-h / max(u_wf.y * (0.75 + 0.6 * n), 1.0));
      dens += u_wf.x * roll * (0.25 + 1.5 * n * n);
    }
    dens += u_wf.w;                                        // the rain veil: heavy rain hides the back of the street
    float a = 1.0 - exp(-dens * thick);
    vec3 L = u_fogLit * (1.0 + 6.0 * u_wl.y) + glow;
    acc += T * a * L;
    // the curtain of this sheet (two interleaved sets of columns), lit by the light around it
    if (rain > 0.0) {
      float coc = abs(cocRef(z));
      float s = streaks(f, p, coc, fi * 31.0 + 3.0, u_wn.y) + streaks(f + vec2(0.37, 0.0), p, coc, fi * 31.0 + 17.0, u_wn.y * 0.6);
      acc += T * frac * s * u_wr.w * (L * 1.4 + glow * 2.5 + vec3(0.02, 0.025, 0.03) * (1.0 + 20.0 * u_wl.y));
    }
    T *= 1.0 - a;
  }
  o_color = vec4(acc, 1.0 - T);
}`;

/**
 * Big drops right in front of the lens: out of focus, thick, lit by the light behind them (the glow of the scene
 * at their place on the screen). Instanced from gl_InstanceID; additive, drawn after the lens blur.
 *   u_drop = (fall speed world px/s, wind slant, brightness, glow normalisation)   u_dropBox = (z near, z far, 0, 0)
 */
export const DROPS_VS = `
uniform sampler2D u_glow;
uniform vec4 u_drop;
uniform vec4 u_dropBox;
uniform vec3 u_fogLit;
out vec2 v_q;
flat out vec3 v_color;
flat out float v_soft;
${FRAME_GLSL}
${COC_GLSL}
${HASH_GLSL}
void main() {
  uint id = uint(gl_InstanceID);
  float r0 = wh1(id, 1u), r1 = wh1(id, 2u), r2 = wh1(id, 3u), r3 = wh1(id, 4u);
  float z = mix(u_dropBox.x, u_dropBox.y, r1);
  float w = (u_cam.w + z) / u_cam.w;
  float p = 1.0 / w;
  // the drops live in screen space (the box follows the camera): frame coordinates, wrapped
  float speed = u_drop.x * p * (0.8 + 0.4 * r3);
  float H = 2.0 * u_view.y + 120.0, W = 2.0 * u_view.x + 120.0;
  float y = u_view.y + 60.0 - mod(u_time * speed + r2 * 5000.0, H);
  float x = -u_view.x - 60.0 + mod(r0 * 9000.0 + u_drop.y * (u_view.y + 60.0 - y) - u_cam.x * p, W);
  float coc = min(abs(cocRef(z)), 7.0);
  float halfW = 0.9 * p + coc;
  float len = speed * 0.03 + 2.0 * coc;
  vec2 dir = normalize(vec2(u_drop.y, -1.0));
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 fr = vec2(x, y) + vec2(-dir.y, dir.x) * corner.x * halfW + dir * corner.y * (len * 0.5 + halfW);
  gl_Position = vec4(fr * u_view.zw, 0.0, 1.0);
  v_q = vec2(corner.x, corner.y * (len * 0.5 + halfW) / max(halfW, 1e-3));
  vec2 uv = clamp(vec2(x, y) * u_view.zw * 0.5 + 0.5, 0.0, 1.0);
  vec3 g = textureLod(u_glow, uv, 0.0).rgb;
  v_color = (u_fogLit * 1.5 + g * u_drop.w * 2.0) * u_drop.z * (0.9 * p / halfW) * (0.4 + 0.6 * r3);
  v_soft = (len * 0.5 + halfW) / max(halfW, 1e-3);
}`;

export const DROPS_FS = `
in vec2 v_q;
flat in vec3 v_color;
flat in float v_soft;
out vec4 o_color;
void main() {
  // a capsule: round ends, soft edges (the disc of the lens blur), a brighter rim
  float yy = max(abs(v_q.y) - (v_soft - 1.0), 0.0);
  float d = length(vec2(v_q.x, yy));
  if (d >= 1.0) discard;
  float a = smoothstep(1.0, 0.55, d) * (0.6 + 0.4 * smoothstep(0.4, 0.9, d));
  o_color = vec4(v_color * a, 0.0);
}`;

/**
 * Water on the shop windows: rivulets with a drop at their head running down the glass, still beads, all lit by
 * the light of the scene there. One instance per window, rectangles in u_glass[i] = (x0, x1, top y, z) world px
 * (bottom y = 0). Drawn only where the glass is the nearest thing (the G-buffer depth is at or behind it).
 *   u_gw = (wetness 0..1, rain 0..1.3, brightness, glow normalisation)
 */
export const GLASS_VS = `
uniform vec4 u_glass[16];
out vec3 v_world;
flat out float v_z;
${FRAME_GLSL}
void main() {
  vec4 g = u_glass[gl_InstanceID];
  vec2 st = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec3 P = vec3(mix(g.x, g.y, st.x), g.z * st.y, g.w);
  gl_Position = vec4(frameFromWorld(P) * u_view.zw, 0.0, 1.0);
  v_world = P;
  v_z = g.w;
}`;

export const GLASS_FS = `
uniform sampler2D u_g3;
uniform sampler2D u_glow;
uniform vec4 u_gw;
uniform vec3 u_fogLit;
in vec3 v_world;
flat in float v_z;
out vec4 o_color;
${FRAME_GLSL}
${HASH_GLSL}
void main() {
  float zs = texelFetch(u_g3, ivec2(gl_FragCoord.xy), 0).r;
  if (zs < v_z - 3.0) discard;                                    // something in front of the window
  vec2 P = v_world.xy;
  float wet = u_gw.x, rain = u_gw.y;
  float v = 0.0;
  // rivulets: 3 world px columns; some have a drop sliding down, wobbling, leaving a thin trail
  float cw = 3.0;
  float col = floor(P.x / cw);
  uint ic = uint(int(col) + 100000);
  float h0 = wh1(ic, 3u), h1 = wh1(ic, 5u), h2 = wh1(ic, 9u);
  if (h0 < 0.25 + 0.5 * min(rain, 1.0)) {
    float H = 110.0;
    float sp = 9.0 + 28.0 * h1 * h1;
    float yh = H - mod(u_time * sp + h2 * 300.0, H + 30.0);         // head of the drop
    float xc = (col + 0.3 + 0.4 * h1) * cw + 0.6 * sin(P.y * 0.21 + h2 * 6.28);
    float dx = abs(P.x - xc);
    float head = smoothstep(1.3, 0.3, length(vec2(dx, (P.y - yh) * 0.8)));
    float trail = smoothstep(0.55, 0.1, dx) * step(yh, P.y) * exp(-(P.y - yh) / (10.0 + 20.0 * h2));
    v += head * 1.3 + trail * 0.45;
  }
  // still beads on the glass
  vec2 bc = floor(P / vec2(2.5, 3.0));
  uvec2 ib = uvec2(ivec2(bc) + 100000);
  float b0 = wh1(ib.x * 7919u + ib.y, 21u);
  if (b0 < 0.18 * wet) {
    vec2 c = (bc + vec2(0.5)) * vec2(2.5, 3.0);
    v += smoothstep(0.9, 0.2, length(P - c)) * 0.7;
  }
  vec2 uv = gl_FragCoord.xy * u_res.zw;
  vec3 g = textureLod(u_glow, uv, 0.0).rgb;
  vec3 col3 = (u_fogLit * 3.0 + g * u_gw.w * 4.0) * v * u_gw.z * wet;
  o_color = vec4(col3, 0.0);
}`;
