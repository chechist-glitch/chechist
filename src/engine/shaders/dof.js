// AZAHAR engine - shaders of the LENS (depth of field by layers). Pass order, targets and the lens model: ../dof.js.
//
// The picture is cut into SLABS by depth (by circle of confusion), each slab is blurred with its own aperture
// kernel and the slabs are put back far to near with premultiplied alpha. Units: the circle of confusion c is a
// signed RADIUS in full-resolution px (+ behind the focus plane, - in front of it); slabs live at half resolution.

import { FRAME_GLSL } from './common.js';
import { COC_GLSL } from './atmos.js';

/**
 * The slab ladder of one group of slabs (the main picture, or the foreground layers).
 *   u_lad  = (index of the zone F, number of slabs, R0 = radius of the zone F, full-res px per reference px)
 *   u_radF = radii of the far slabs (ascending, px)    u_radN = radii of the near slabs (ascending, px)
 *   u_ladN = (number of far radii, number of near radii)
 * Slab index order is far to near: 0 = the farthest far slab ... F ... the nearest near slab. ladderT(c) is the
 * continuous slab coordinate of a circle of confusion: a pixel is shared by the two slabs around it (tent).
 */
export const LADDER_GLSL = `
uniform vec4 u_lad;
uniform vec4 u_radF;
uniform vec4 u_radN;
uniform vec2 u_ladN;
uniform vec4 u_tilt;   // (largest extra blur px at the top, where it starts .. is full in output half heights, output half height ref px)
uniform vec4 u_bkn;    // near bokeh discs: (scale of the thin-lens radius, cap px, 0, 0)
float cocPx(float z) { return cocRef(z) * u_lad.w; }
// FIELD CURVATURE / light tilt-shift: the camera focuses on the player, low in the frame; towards the top of the frame
// the focus falls off a little more, on top of the depth
float tiltAt(vec2 fragCoord) { return u_tilt.x * smoothstep(u_tilt.y, u_tilt.z, fragToFrame(fragCoord).y / u_tilt.w); }
float withTilt(float c, float t) { return c < 0.0 ? c - t : c + t; }
// the disc of a LIGHT in front of the focus: the thin lens scaled, up to a cap of its own (the blur of the rest stays
// progressive, cocRef): what is right in front of the lens opens into big bokeh
float nearBokehPx(float z) { return -min(max(-u_dof.x * (u_dof.y - 1.0 / max(u_cam.w + z, 1.0)), 0.0) * u_lad.w * u_bkn.x, u_bkn.y); }
float ladderT(float c) {
  float ac = abs(c);
  if (ac <= u_lad.z) return u_lad.x;
  bool far = c > 0.0;
  vec4 R = far ? u_radF : u_radN;
  int n = int(far ? u_ladN.x : u_ladN.y);
  float s = far ? -1.0 : 1.0;
  float prev = u_lad.z;
  for (int i = 0; i < 4; i++) {
    if (i >= n) break;
    float r = R[i];
    if (ac <= r) return u_lad.x + s * (float(i) + (ac - prev) / max(r - prev, 1e-3));
    prev = r;
  }
  return u_lad.x + s * float(n);
}
`;

/**
 * The APERTURE: coverage of the offset o (in units of the blur radius) of a blur disc centred at the frame position
 * p (-1..1 across the frame, length 1 in the corners).
 *   u_ap = (sides: 0 = round, 4 = square, 5+ = blades; rotation (rad); roundness of the corners 0..1; cat's eye 0..1)
 * A polygon has the AREA of the round disc of the same radius (so the amount of blur does not change with the
 * shape): its corners reach apertureExt() > 1. Cat's eye (optical vignetting): towards the edges of the frame the
 * shape is cut by the rim of the lens barrel, a circle shifted outwards, as on real lenses.
 */
export const APERTURE_GLSL = `
uniform vec4 u_ap;
uniform vec4 u_ap2;   // (irregular edge 0..1, onion rings 0..1, dust 0..1, size of the scattered discs)
uniform vec4 u_ap3;   // (scratches 0..1, seed of the lens: which dust, scratches and wobble, 0, 0)
const float CAT_R = 1.12;
// the edge of a real iris is not a perfect line: a fixed wobble around it (same for every disc, as one lens)
float irisEdge(vec2 o) {
  float a = atan(o.y, o.x);
  float s = u_ap3.y * 1.618;
  return 1.0 + u_ap2.x * (0.035 * sin(3.0 * a + 1.3 + s) + 0.025 * sin(7.0 * a + 0.4 + 2.0 * s) + 0.018 * sin(13.0 * a + 2.1 + 3.0 * s)
                         + 0.012 * sin(23.0 * a + 4.0 + 5.0 * s));
}
vec2 catShift(vec2 p) { return p * (u_ap.w * 0.75); }
// polygon of circumradius 1 against the unit disc: area ratio
float polyArea() { return u_ap.x / 6.2831853 * sin(6.2831853 / u_ap.x); }
float apertureExt() { return u_ap.x >= 3.0 ? mix(inversesqrt(polyArea()), 1.0, u_ap.z) : 1.0; }
// distance in the metric of the aperture: <= 1 inside
float apertureDist(vec2 o) {
  float d = length(o);
  if (u_ap.x >= 3.0) {
    float seg = 6.2831853 / u_ap.x;
    float a = atan(o.y, o.x) - u_ap.y;
    float pa = mod(a, seg) - 0.5 * seg;
    d = mix(d * cos(pa) / cos(0.5 * seg) * sqrt(polyArea()), d, u_ap.z);
  }
  return d * irisEdge(o);
}
// soft = half width of the anti-aliased edge, in units of the radius
float aperture(vec2 o, vec2 p, float soft) {
  float m = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, apertureDist(o));
  if (u_ap.w > 0.0) m *= 1.0 - smoothstep(CAT_R - soft, CAT_R + soft, length(o + catShift(p)) / apertureExt());
  return m;
}
// area of the aperture relative to the round disc (energy normalisation of the scattered discs): the shape keeps
// the area of the disc; the cat's eye cuts it
float apertureArea(vec2 p) {
  float k = 1.0;
  float d = length(catShift(p));
  if (d > CAT_R - 1.0) {
    // intersection of the unit circle and the barrel circle (radius CAT_R) at distance d
    float r = 1.0, R = CAT_R;
    if (d >= r + R) return 1e-3;
    float a1 = r * r * acos(clamp((d * d + r * r - R * R) / (2.0 * d * r), -1.0, 1.0));
    float a2 = R * R * acos(clamp((d * d + R * R - r * r) / (2.0 * d * R), -1.0, 1.0));
    float a3 = 0.5 * sqrt(max((-d + r + R) * (d + r - R) * (d - r + R) * (d + r + R), 0.0));
    k *= (a1 + a2 - a3) / 3.14159265;
  }
  return max(k, 1e-3);
}
`;

/**
 * SPLIT of the main picture into the slabs, in one pass (half resolution, 4 full-res samples per texel, each shared
 * by the two slabs around its circle of confusion). Small lights that stand out from what is around them give their
 * excess to the bokeh sprites (they open into exact discs, see BOKEH_VS) instead of to the slab.
 *   u_src = lit scene, optical depth in alpha      u_mean = the scene before reflections (mipmapped): local level
 *   u_hi = (threshold, blur radius where the bokeh starts, .. where it is full, mip level of the local level)
 * At most 4 outputs per pass (all WebGL2 has for sure), so three variants of the same pass:
 *   default          o0..o3 = slabs 0..3 (premultiplied colour, coverage)
 *   #define SPLIT_B  o0, o1 = slabs 4, 5; o2, o3 = the KNOWN fraction of slabs 0..3, 4..5 (what is not hidden by
 *                    nearer slabs)
 *   #define SPLIT_H  o0 = only the bokeh excess (rgb) and its luminance x circle of confusion (a; mipmapped, the
 *                    mips sum it: circle of confusion = a / luminance) - the same excess the slabs leave out
 */
export const SPLIT_FS = `
uniform sampler2D u_src;
uniform sampler2D u_mean;
uniform sampler2D u_g3;
uniform float u_refDof;
uniform vec4 u_hi;
uniform vec4 u_hiF;    // (threshold behind the focus, local contrast behind, local contrast in front, 0)
layout(location = 0) out vec4 o0;
#ifndef SPLIT_H
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
#endif
in vec2 v_uv;
${FRAME_GLSL}
${COC_GLSL}
${LADDER_GLSL}
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy) * 2;
  ivec2 mx = textureSize(u_src, 0) - 1;
  vec4 s0 = vec4(0.0), s1 = vec4(0.0), s2 = vec4(0.0), s3 = vec4(0.0), s4 = vec4(0.0), s5 = vec4(0.0);
  vec4 k03 = vec4(0.0);
  vec2 k45 = vec2(0.0);
  vec4 hi = vec4(0.0);
  float hiL = 0.0;
  float meanL = dot(textureLod(u_mean, v_uv, u_hi.w).rgb, LUM);
  float tilt = tiltAt(gl_FragCoord.xy);
  for (int i = 0; i < 4; i++) {
    vec4 s = texelFetch(u_src, min(ip + ivec2(i & 1, i >> 1), mx), 0);
    float zs = texelFetch(u_g3, min(ip + ivec2(i & 1, i >> 1), mx), 0).r;
    float c = withTilt(mix(cocPx(zs), cocPx(s.a), u_refDof), tilt);
    // lights in front of the focus open into discs easily; behind it only the ones that really stand out (calm)
    float thr = c < 0.0 ? max(u_hi.x, u_hiF.z * meanL) : max(u_hiF.x, u_hiF.y * meanL);
    float t = ladderT(c);
    vec3 rgb = max(s.rgb, vec3(0.0));
    float lum = dot(rgb, LUM);
    float e = max(lum - thr, 0.0) / max(lum, 1e-4) * smoothstep(u_hi.y, u_hi.z, abs(c));
    vec3 h = rgb * e;
    rgb -= h;
    float hl = dot(h, LUM);
    hi.rgb += h; hi.a += hl * (c < 0.0 ? min(c, withTilt(nearBokehPx(zs), tilt)) : c); hiL += hl;
#ifndef SPLIT_H
    vec4 c1 = vec4(rgb, 1.0);
    s0 += c1 * max(0.0, 1.0 - abs(t)); s1 += c1 * max(0.0, 1.0 - abs(t - 1.0)); s2 += c1 * max(0.0, 1.0 - abs(t - 2.0));
    s3 += c1 * max(0.0, 1.0 - abs(t - 3.0)); s4 += c1 * max(0.0, 1.0 - abs(t - 4.0)); s5 += c1 * max(0.0, 1.0 - abs(t - 5.0));
    k03 += clamp(vec4(0.0, 1.0, 2.0, 3.0) - t + 1.0, 0.0, 1.0);
    k45 += clamp(vec2(4.0, 5.0) - t + 1.0, 0.0, 1.0);
#endif
  }
#if defined(SPLIT_H)
  o0 = vec4(hi.rgb, hi.a) * 0.25;
#elif defined(SPLIT_B)
  o0 = s4 * 0.25; o1 = s5 * 0.25;
  o2 = k03 * 0.25;
  o3 = vec4(k45 * 0.25, 0.0, 0.0);
#else
  o0 = s0 * 0.25; o1 = s1 * 0.25; o2 = s2 * 0.25; o3 = s3 * 0.25;
#endif
}`;

/**
 * SPLIT of the foreground layers (already half resolution, premultiplied, lit apart): o0..o3 = the slabs;
 * variant #define SPLIT_K: o0 = the known fraction of the four slabs, o1 = bokeh excess and its luminance x circle
 * of confusion.
 *   u_color = lit foreground (premultiplied), u_g0 = its albedo (alpha = coverage), u_g3 = its depth
 */
export const SPLIT_FG_FS = `
uniform sampler2D u_color;
uniform sampler2D u_g0;
uniform sampler2D u_g3;
uniform sampler2D u_back;   // the picture behind (mipmapped)
uniform vec4 u_rim;         // (strength, width in half-res px, mip level of the light behind, 0)
uniform vec4 u_hi;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
#ifndef SPLIT_K
layout(location = 2) out vec4 o2;
layout(location = 3) out vec4 o3;
#endif
${FRAME_GLSL}
${COC_GLSL}
${LADDER_GLSL}
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  float cov = texelFetch(u_g0, ip, 0).a;
  vec3 rgb = max(texelFetch(u_color, ip, 0).rgb, vec3(0.0));
#ifndef SPLIT_K
  if (u_rim.x > 0.0 && cov > 0.0) {
    // RIM LIGHT: the light of the street behind wraps the edges of what is right in front of the lens, so its
    // blurred shape still reads (a backlit silhouette)
    vec2 tx = 1.0 / vec2(textureSize(u_g0, 0));
    vec2 uv = (vec2(ip) + 0.5) * tx;
    float nb = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      nb += textureLod(u_g0, uv + vec2(cos(a), sin(a)) * u_rim.y * tx, 0.0).a;
    }
    float edge = cov * clamp((cov - nb * 0.125) * 2.5, 0.0, 1.0);
    rgb += textureLod(u_back, uv, u_rim.z).rgb * (edge * u_rim.x);
  }
#endif
  float zf = texelFetch(u_g3, ip, 0).r;
  float tilt = tiltAt(gl_FragCoord.xy);
  float c = cov > 0.0 ? withTilt(cocPx(zf), tilt) : 0.0;
  float t = clamp(ladderT(c), 0.0, 3.0);
  float lum = dot(rgb, LUM) / max(cov, 1e-3);
  float e = max(lum - u_hi.x, 0.0) / max(lum, 1e-4);
  vec3 h = rgb * e;
  rgb -= h;
#ifdef SPLIT_K
  o0 = 1.0 - cov * (1.0 - clamp(vec4(0.0, 1.0, 2.0, 3.0) - t + 1.0, 0.0, 1.0));
  o1 = vec4(h, dot(h, LUM) * (c < 0.0 ? min(c, withTilt(nearBokehPx(zf), tilt)) : c));
#else
  vec4 c1 = vec4(rgb, cov);
  o0 = c1 * max(0.0, 1.0 - abs(t)); o1 = c1 * max(0.0, 1.0 - abs(t - 1.0));
  o2 = c1 * max(0.0, 1.0 - abs(t - 2.0)); o3 = c1 * max(0.0, 1.0 - abs(t - 3.0));
#endif
}`;

/**
 * BLUR of one slab with the aperture kernel (rings of taps on a mip level that matches the radius), with HOLE
 * FILLING: where nearer slabs hide this one its content is unknown, and is filled from the known neighbourhood
 * (pull: the coarsest-needed mip of content / known), so blurred layers never show black or halo edges.
 *   u_slab = the slab (mipmapped)   u_known = known fractions (mipmapped), u_kc picks this slab's channel
 *   u_blur = (radius in half-res px, mip level of the taps, first mip level of the fill, last mip level)
 *   u_rings = (rings of taps, skip mode: 0 none, 1 = skip where the pixel has nothing behind the zone F (far
 *              slabs), 2 = skip where the slab is empty around (near slabs), 0, 0)
 *   u_skip = channel selector of the known fraction tested by skip mode 1
 *   u_frame = (2 / target width, 2 / target height, sx, sy): p = (uv * 2 - 1) * (sx, sy) is the position in the
 *             OUTPUT frame (the cine lens margins left out) for the cat's eye
 */
export const BLUR_FS = `
uniform sampler2D u_slab;
uniform sampler2D u_known;
uniform sampler2D u_knownSkip;
uniform vec4 u_kc;
uniform vec4 u_skip;
uniform vec4 u_blur;
uniform vec4 u_rings;
uniform vec4 u_frame;
in vec2 v_uv;
out vec4 o_color;
${APERTURE_GLSL}
void main() {
  vec2 uv = v_uv;
  if (u_rings.y == 1.0) {
    if (dot(texelFetch(u_knownSkip, ivec2(gl_FragCoord.xy), 0), u_skip) < 1e-4) { o_color = vec4(0.0); return; }
  } else if (u_rings.y == 2.0) {
    if (textureLod(u_slab, uv, u_blur.z).a < 1e-4) { o_color = vec4(0.0); return; }
  }
  // fill value: content per known area, from the finest level where enough of the neighbourhood is known
  vec4 fill = vec4(0.0);
  for (int L = 0; L < 12; L++) {
    float lv = u_blur.z + float(L);
    if (lv > u_blur.w) break;
    float k = dot(textureLod(u_known, uv, lv), u_kc);
    if (k > 0.02) { fill = textureLod(u_slab, uv, lv) / k; break; }
  }
  vec2 texel = 1.0 / vec2(textureSize(u_slab, 0));
  vec2 p = (uv * 2.0 - 1.0) * u_frame.zw;
  float R = u_blur.x;
  int nr = int(u_rings.x);
  float soft = 0.5 / max(float(nr), 1.0);
  vec4 acc = vec4(0.0);
  float ws = 0.0;
  float lb = u_blur.y;
  float ext = apertureExt();
  // centre tap
  {
    vec4 a = textureLod(u_slab, uv, lb);
    float k = dot(textureLod(u_known, uv, lb), u_kc);
    float w = aperture(vec2(0.0), p, soft);
    acc += w * (a + (1.0 - k) * fill); ws += w;
  }
  for (int i = 1; i <= 4; i++) {
    if (i > nr) break;
    float rr = float(i) / float(nr) * ext;
    int n = 6 * i;
    float a0 = float(i) * 0.6180339 * 6.2831853;
    for (int j = 0; j < 24; j++) {
      if (j >= n) break;
      float ang = a0 + 6.2831853 * float(j) / float(n);
      vec2 o = vec2(cos(ang), sin(ang)) * rr;
      float w = aperture(o, p, soft);
      if (w <= 0.0) continue;
      vec2 q = uv + o * R * texel;
      vec4 a = textureLod(u_slab, q, lb);
      float k = dot(textureLod(u_known, q, lb), u_kc);
      acc += w * (a + (1.0 - k) * fill);
      ws += w;
    }
  }
  o_color = acc / max(ws, 1e-4);
}`;

/**
 * BOKEH sprites: one instance per cell of 4 x 4 half-res texels of the bokeh excess (read from its mip level 1: four
 * fetches give the energy, the circle of confusion and the centroid of the cell). Cells with no excess are dropped;
 * the rest draw their exact disc - aperture shape, cat's eye, spherical aberration (bright rim behind the focus,
 * bright core in front) and axial chromatic aberration (purple fringe in front of the focus, green behind) - with
 * the energy of the cell spread over the disc area (it is conserved).
 *   u_hiTex = bokeh excess (rgb) + luminance x circle of confusion (a, full-res px), mipmapped
 *   u_bk = (0 = far discs to output 0 and near ones to output 1, 2 = all to output 0; spherical aberration 0..1;
 *           chromatic 0..1; 0)
 *   u_frame = as in BLUR_FS
 */
export const BOKEH_VS = `
uniform sampler2D u_hiTex;
uniform vec4 u_bk;
uniform vec4 u_frame;
out vec2 v_o;
flat out vec3 v_e;
flat out vec4 v_s;     // radius (target px), cat's eye position p (xy), sign of c
flat out vec3 v_area;  // aperture area x radius^2 of r, g, b
${APERTURE_GLSL}
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
void main() {
  ivec2 sz = textureSize(u_hiTex, 1);
  int cw = (sz.x + 1) / 2;
  ivec2 cell = ivec2(gl_InstanceID % cw, gl_InstanceID / cw);
  vec3 E = vec3(0.0);
  float cs = 0.0, ls = 0.0;
  vec2 cen = vec2(0.0);
  for (int i = 0; i < 4; i++) {
    ivec2 q = min(cell * 2 + ivec2(i & 1, i >> 1), sz - 1);
    vec4 h = texelFetch(u_hiTex, q, 1);
    float l = dot(h.rgb, LUM);
    E += h.rgb; cs += h.a; ls += l; cen += l * (vec2(q) * 2.0 + 1.0);
  }
  if (ls < 2.5e-4) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_o = vec2(0.0); v_e = vec3(0.0); v_s = vec4(0.0); v_area = vec3(1.0); return; }
  float c = cs / ls;
  cen /= ls;
  E *= 4.0;                                          // a level-1 texel is the mean of 2 x 2 half-res texels
  float r = max(abs(c) * 0.5 * (c < 0.0 ? u_ap2.w : 1.0), 0.75);   // half-res px (u_ap2.w: front discs a little larger)
  float ch = u_bk.z * 0.05;                          // channel radius spread
  float sg = c < 0.0 ? -1.0 : 1.0;
  vec3 sc = vec3(1.0 - sg * ch, 1.0 + sg * ch, 1.0 - sg * ch);   // green bigger behind the focus, smaller in front
  float ext = r * max(sc.g, sc.r) * apertureExt() + 1.5;
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 px = cen + corner * ext;
  gl_Position = vec4(px * u_frame.xy - 1.0, 0.0, 1.0);
  vec2 p = (cen * u_frame.xy - 1.0) * u_frame.zw;
  v_o = corner * ext;
  v_e = E;
  v_s = vec4(r, p, sg);
  float ar = apertureArea(p) * 3.14159265 * r * r;
  v_area = ar * sc * sc;
}`;

export const BOKEH_FS = `
uniform vec4 u_bk;
in vec2 v_o;
flat in vec3 v_e;
flat in vec4 v_s;
flat in vec3 v_area;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
${APERTURE_GLSL}
float disc(vec2 o, float r, vec2 p, float sg) {
  float soft = 0.75 / r;
  float m = aperture(o / r, p, soft);
  if (m <= 0.0) return 0.0;
  vec2 u = o / r;
  float q = min(apertureDist(u), 1.0), q3 = q * q * q;
  // energy-neutral profile (the mean of 4 q^6 over the shape is 1): behind the focus a bright thin rim, in front a
  // brighter core (spherical aberration)
  float k = max(0.0, 1.0 + u_bk.y * sg * (4.0 * q3 * q3 - 1.0));
  // ONION RINGS of a moulded aspheric element: faint concentric ripples (they average out)
  k *= 1.0 + u_ap2.y * 0.22 * sin(q * 43.0 + 0.6);
  // DUST on the iris: a few soft specks fixed on the aperture, the same in every disc
  if (u_ap2.z > 0.0) {
    vec2 g = (u + 1.2) * 4.5;
    vec2 cell = floor(g);
    float hs = fract(sin(dot(cell + u_ap3.y * 7.31, vec2(127.1, 311.7))) * 43758.5453);
    if (hs < 0.22) {
      vec2 c0 = cell + 0.25 + 0.5 * vec2(fract(hs * 91.7), fract(hs * 57.3));
      float dd = length(g - c0) / (0.12 + 0.1 * fract(hs * 13.1));
      k *= 1.0 - u_ap2.z * 0.55 * (1.0 - smoothstep(0.6, 1.0, dd));
    }
  }
  // SCRATCHES / cleaning marks on the front element: a few thin streaks across the disc, some darker, some brighter
  if (u_ap3.x > 0.0) {
    for (int i = 0; i < 3; i++) {
      float fi = float(i) + u_ap3.y * 3.0;
      float an = fract(sin(fi * 12.9898) * 43758.5453) * 3.14159265;
      float off = (fract(sin(fi * 78.233) * 43758.5453) - 0.5) * 1.2;
      float dl = abs(dot(u, vec2(cos(an), sin(an))) - off);
      float sgn = i == 1 ? 0.6 : -1.0;
      k *= 1.0 + sgn * u_ap3.x * 0.35 * exp(-dl * dl * 900.0);
    }
  }
  return m * max(k, 0.0);
}
void main() {
  float r = v_s.x;
  float sg = v_s.w;
  float ch = u_bk.z * 0.05;
  vec3 sc = vec3(1.0 - sg * ch, 1.0 + sg * ch, 1.0 - sg * ch);
  vec3 m = vec3(disc(v_o, r * sc.r, v_s.yz, sg), disc(v_o, r * sc.g, v_s.yz, sg), disc(v_o, r * sc.b, v_s.yz, sg));
  if (m.r + m.g + m.b <= 0.0) discard;
  vec4 c = vec4(v_e * m / v_area, 0.0);
  bool near = u_bk.x < 1.0 && sg < 0.0;
  o0 = near ? vec4(0.0) : c;
  o1 = near ? c : vec4(0.0);
}`;

/**
 * Full-resolution COMPOSITE of the main picture: the far slabs (behind everything, made opaque), the zone F at
 * full resolution (crisp, with a small gather for the slightly soft part and the fill of what nearer slabs hide),
 * then the near slabs.
 *   u_src = lit scene (optical depth in alpha)   u_far / u_near = the composited far / near slabs (half res)
 *   u_slabF / u_knownF = content and known fraction of the zone F (half res, mipmapped; u_kc picks the channel)
 *   u_cmp = (first mip level of the fill of F, last level, 0, 0)
 */
export const COMPOSITE_FS = `
uniform sampler2D u_src;
uniform sampler2D u_far;
uniform sampler2D u_near;
uniform sampler2D u_slabF;
uniform sampler2D u_knownF;
uniform sampler2D u_g3;
uniform float u_refDof;
uniform vec4 u_kc;
uniform vec4 u_cmp;
in vec2 v_uv;
out vec4 o_color;
${FRAME_GLSL}
${COC_GLSL}
${LADDER_GLSL}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 s = texelFetch(u_src, ip, 0);
  float c = withTilt(mix(cocPx(texelFetch(u_g3, ip, 0).r), cocPx(s.a), u_refDof), tiltAt(gl_FragCoord.xy));
  float t = ladderT(c);
  float F = u_lad.x;
  vec4 fa = textureLod(u_far, v_uv, 0.0);
  vec3 col = fa.a > 1e-4 ? fa.rgb / fa.a : vec3(0.0);
  float wF = max(0.0, 1.0 - abs(t - F));
  float KF = clamp(F - t + 1.0, 0.0, 1.0);
  vec3 rgbF = s.rgb;
  float ac = abs(c);
  if (wF > 0.0 && ac > 0.5) {
    // slightly out of focus: a small gather at full resolution among the pixels of the zone F
    float r = min(ac, u_lad.z);
    vec2 tx = 1.0 / vec2(textureSize(u_src, 0));
    vec3 acc = s.rgb;
    float ws = 1.0;
    for (int i = 0; i < 12; i++) {
      float rr = i < 4 ? 0.45 : 1.0;
      float ang = float(i) * (i < 4 ? 1.5707963 : 0.7853982) + (i < 4 ? 0.785 : 0.39);
      vec2 o = vec2(cos(ang), sin(ang)) * r * rr;
      vec4 q = textureLod(u_src, v_uv + o * tx, 0.0);
      float cq = cocPx(q.a);
      float w = step(r * rr - 0.5, abs(cq)) * step(abs(ladderT(cq) - F), 0.999);
      acc += q.rgb * w; ws += w;
    }
    rgbF = acc / ws;
  }
  vec4 fz = vec4(rgbF * wF, wF);
  if (KF < 0.999) {
    vec4 fill = vec4(0.0);
    for (int L = 0; L < 12; L++) {
      float lv = u_cmp.x + float(L);
      if (lv > u_cmp.y) break;
      float k = dot(textureLod(u_knownF, v_uv, lv), u_kc);
      if (k > 0.02) { fill = textureLod(u_slabF, v_uv, lv) / k; break; }
    }
    fz += (1.0 - KF) * fill;
  }
  col = fz.rgb + col * (1.0 - min(fz.a, 1.0));
  vec4 nr = textureLod(u_near, v_uv, 0.0);
  col = nr.rgb + col * (1.0 - min(nr.a, 1.0));
  o_color = vec4(col, 1.0);
}`;

/** Draw a (premultiplied) texture over the target, bilinear: the composited foreground slabs. */
export const OVER_FS = `
uniform sampler2D u_src;
in vec2 v_uv;
out vec4 o_color;
void main() { o_color = textureLod(u_src, v_uv, 0.0); }`;

/** The lens switched off: the foreground layers, sharp, over the scene (premultiplied colour + coverage). */
export const FG_SHARP_FS = `
uniform sampler2D u_color;
uniform sampler2D u_g0;
in vec2 v_uv;
out vec4 o_color;
void main() { o_color = vec4(textureLod(u_color, v_uv, 0.0).rgb, textureLod(u_g0, v_uv, 0.0).a); }`;

/** Copy (the lens off: the scene as it is). */
export const COPY_FS = `
uniform sampler2D u_src;
out vec4 o_color;
void main() { o_color = vec4(texelFetch(u_src, ivec2(gl_FragCoord.xy), 0).rgb, 1.0); }`;
