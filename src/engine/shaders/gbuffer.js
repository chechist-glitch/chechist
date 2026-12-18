// AZAHAR engine - shaders of the G-buffer pass (steps 2-4), of PIXEL VOLUMES (stacks of flat slices) and of the
// caster mask.
//
// G-BUFFER LAYOUT (4 colour attachments, blending ONE / ONE_MINUS_SRC_ALPHA on all of them)
//   RT0 RGBA8   rgb = albedo of LIT surfaces, sRGB-encoded, premultiplied by coverage   a = total coverage (smooth)
//   RT1 RGBA16F rgb = linear HDR radiance that needs no lighting, premultiplied:         a = coverage (smooth)
//                     emissive texels AND the whole albedo of UNLIT (pre-lit) layers / grounds
//   RT2 RGBA8   rg = normal.xy encoded (see encodeNormal), b = gloss                     a = 1 (hard: written where
//                     the coverage of the fragment is >= 0.5, so normal, gloss, depth and flags of a pixel always
//                     belong to ONE surface. Blending normals by coverage was tried and rejected: the in-between
//                     normals of an edge pixel catch specular highlights that neither surface has = sparkling edges)
//   RT3 RGBA16F r = world z of the visible surface, g = lit amount (1 lit, 0 pre-lit), b = flags   a = 1 (hard)
//                     flags: 0 = sprite texel shown as a FACE, 0.25 = sprite texel shown as a CORE (side of a volume),
//                            0.5 = wall / non-reflective ground, 1 = reflective ground
//   Clear: RT0 = 0, RT1 = 0, RT2 = encoded (0, 0) with gloss 0, RT3 = (Z_SKY, 0, 0, 0).
//
// NOTE (deviation from the first design): unlit art writes BLACK albedo to RT0 and its colour to RT1. That keeps
// "lit or not" a smoothly blended quantity, so anti-aliased silhouettes between lit and unlit art never show a
// bright or dark fringe, and the lighting passes need no per-pixel "lit" branch (albedo 0 = nothing to light).
//
// PIXEL VOLUMES = STACKS OF FLAT SLICES ("lonchas"). Nothing is ray cast and nothing is embossed: a sprite whose
// SpriteData carries heights (sd.relief) is drawn as N ordinary flat instances, slice k = 0 .. N-1, each parallel
// to the screen at its own true-perspective depth (k slice spacings nearer than the sprite's plane). Every opaque
// texel has a face level f = round(height / step); slice k CONTAINS the texels with f >= k, so the stack is solid:
//   FACE  f == k : the texel's own surface -> its own colour, emissive, gloss; flat normal (authored normal x bump)
//   CORE  f >  k : the texel continues nearer; it only shows where the slices in front slide off it = the SIDE of
//                  the volume -> colour x sideTint, emissive x sideGlow, normal pointing sideways, gloss 0 (matte)
// Volume comes from honest things only: slices slide against and hide each other as the camera moves, each one is
// lit at its own depth, and nearer slices throw contact shadows on farther ones (light pass).
//
// ONE EDGE PER STACK. All the slices of a stack share the outlines of the art, and drawing N anti-aliased copies of
// an edge over each other would pile their coverage up (1 - (1 - c)^N: a hard, fat edge with the side colour in
// it). So an edge fragment of slice k also measures the coverage "beta" of slice k + 1 in the same pixel and keeps
// only what stays visible of itself, (c - beta) / (1 - beta) (see main): after the whole stack is drawn every slice
// contributes exactly the sliver of it that shows, and the silhouette has the coverage of ONE flat sprite edge.
//
// THE FRAGMENT of a slice decides membership per TEXEL, with the same "sharp bilinear" anti-aliasing as flat
// sprites: the 2 x 2 texel footprint of the sample position is classified (not in the slice / face / core) and each
// class takes exactly its bilinear share, so slice edges and face / core borders glide at sub-pixel camera steps.
// Per-texel data comes from the "relief map" of the texture (RGBA8, NEAREST, built on the CPU, see index.js):
//   R = height code of the texel (0 for transparent texels)
//   G = lowest code in the 3 x 3 neighbourhood, A = lowest code in the 5 x 5 neighbourhood (0 when any of those
//       texels is not fully opaque or lies outside the frame)
//   B = bits 0..7: the neighbour at (-1,0) (+1,0) (0,-1) (0,+1) (-1,-1) (+1,-1) (-1,+1) (+1,+1) (texture space,
//       +y = next row) has the same code
// Cost per slice fragment: 1 relief fetch, then
//   - DISCARD when the next nearer slice certainly covers it (the lowest neighbour level is above this slice and
//     the parallax between the two slices at this fragment is smaller than the neighbourhood): the hidden inside
//     of a stack costs one texture read and no blending;
//   - plateau interior (all footprint texels have the same code): 1 bilinear fetch of albedo + normal (+ emissive
//     only when the sprite glows) = 3..4 reads in total;
//   - a level edge: 1..3 more relief fetches and 1, 2 or 4 colour taps, plus 1..4 relief fetches for the coverage
//     of the next nearer slice.

import { EMISSIVE_SCALE, CAM_D } from '../../constants.js';
import { FRAME_GLSL, NOISE_GLSL } from './common.js';

/** Rounding offset of the face level: level = floor(code x levelsPerCode + LEVEL_ROUND). Shared with the CPU. */
export const LEVEL_ROUND = 0.501;

/**
 * Instanced sprite quad: flat cards and the slices of pixel volumes. Per-instance data (7 x vec4 of u_inst, written by
 * SpriteList in spritelist.js):
 *   a_posAnchor = (x, y in layer px, anchor x, anchor y in texels from the frame's bottom-left)
 *   a_frame     = (frame x, y, w, h in texels, top-left origin)
 *   a_xform     = (cos rot, sin rot, scale (negative = flipX), slice spacing = world px of depth between this
 *                  slice and the next nearer one of its stack (0 = none))
 *   a_tint      = (r, g, b, alpha)
 *   a_misc      = (emissive gain x driver, caster channel, holo, additive flag: 1 when sprite.blend === 'add')
 *   a_vol       = (depth offset of THIS instance from the layer plane in world px (negative = nearer),
 *                  slice level k (-1 = the texture has no heights), levels per unit of relief-map R (0 = unsliced:
 *                  every texel is a face), bump factor for the authored normal)
 *   a_box       = (x0, y0, x1, y1) of the quad in frame texels, origin = the frame's bottom-left, +y up (the frame
 *                  rectangle, or the trimmed bounding box of a slice)
 * Uniforms: u_layer = (cam.x * p, cam.y * p, layer z, lit 0/1)        p = CAM_D / (CAM_D + layer z)
 *           u_proj  = (ndc per reference px x, y, target px per reference px, cam.shiftY)
 * An instance at depth offset d is magnified by k = (CAM_D + z) / (CAM_D + z + d) about the camera axis (true
 * perspective). The quad is grown by half a target pixel so its border is filtered like every texel edge.
 * Varyings (the fragment shaders of other stages may use any subset): v_t = position in frame texels (origin
 * bottom-left, +y up), v_frame = a_frame, v_tint = a_tint, v_misc = a_misc (v_misc.w = the additive flag),
 * v_rot = (cos, sin, flip sign), v_vol = (WORLD depth of the instance, slice level, levels per unit R, bump),
 * v_cam = (camera axis in frame texels x, y, parallax of the next nearer slice per texel of distance from the axis).
 */
export const SPRITE_VS = `
layout(location = 1) in float a_base;   // first instance of the batch (a constant attribute, SpriteList.drawBatch)
uniform highp sampler2D u_inst;          // the list's instances, 7 texels each, 256 a row (SpriteList, unit 7)
uniform vec4 u_layer;
uniform vec4 u_proj;
out vec2 v_t;
flat out vec4 v_frame;
flat out vec4 v_tint;
flat out vec4 v_misc;
flat out vec3 v_rot;
flat out vec4 v_vol;
flat out vec3 v_cam;
void main() {
  int id = int(a_base + 0.5) + gl_InstanceID;
  ivec2 ic = ivec2((id & 255) * 7, id >> 8);
  vec4 a_posAnchor = texelFetch(u_inst, ic, 0), a_frame = texelFetch(u_inst, ic + ivec2(1, 0), 0);
  vec4 a_xform = texelFetch(u_inst, ic + ivec2(2, 0), 0), a_tint = texelFetch(u_inst, ic + ivec2(3, 0), 0);
  vec4 a_misc = texelFetch(u_inst, ic + ivec2(4, 0), 0), a_vol = texelFetch(u_inst, ic + ivec2(5, 0), 0);
  vec4 a_box = texelFetch(u_inst, ic + ivec2(6, 0), 0);
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  float sc = max(abs(a_xform.z), 1e-4);
  vec2 s = vec2(a_xform.z < 0.0 ? -sc : sc, sc);
  float wl = ${CAM_D.toFixed(1)} + u_layer.z;
  float ws = max(wl + a_vol.x, 1.0);
  float k = wl / ws;
  float m = 0.5 / (sc * k * max(u_proj.z, 1e-4)) + 0.01;          // half a target pixel, in texels
  vec2 q = mix(a_box.xy - m, a_box.zw + m, corner);
  vec2 l = (q - a_posAnchor.zw) * s;
  vec2 pos = a_posAnchor.xy + vec2(a_xform.x * l.x - a_xform.y * l.y, a_xform.y * l.x + a_xform.x * l.y);
  gl_Position = vec4(((pos - u_layer.xy) * k - vec2(0.0, u_proj.w)) * u_proj.xy, 0.0, 1.0);
  vec2 dl = u_layer.xy - a_posAnchor.xy;
  vec2 dr = vec2(a_xform.x * dl.x + a_xform.y * dl.y, a_xform.x * dl.y - a_xform.y * dl.x);
  v_t = q;
  v_frame = a_frame;
  v_tint = a_tint;
  v_misc = a_misc;
  v_rot = vec3(a_xform.xy, s.x < 0.0 ? -1.0 : 1.0);
  v_vol = vec4(u_layer.z + a_vol.x, a_vol.yzw);
  v_cam = vec3(dr / s + a_posAnchor.zw, a_xform.w / ws);
}`;

const SPRITE_IO = `
uniform sampler2D u_albedo;
uniform sampler2D u_normal;
uniform sampler2D u_emissive;
uniform sampler2D u_relief;
uniform vec4 u_layer;
uniform vec4 u_side;       // sideTint r, g, b, sideGlow
uniform float u_cut;       // gain of the light on the CUT EDGE of flat cards (0 = off; see the flat path of SPRITE_FS)
in vec2 v_t;
flat in vec4 v_frame;
flat in vec4 v_tint;
flat in vec4 v_misc;
flat in vec3 v_rot;
flat in vec4 v_vol;
flat in vec3 v_cam;
#ifdef MASK
layout(location = 0) out vec4 o_mask;
#else
layout(location = 0) out vec4 o_albedo;
layout(location = 1) out vec4 o_emissive;
layout(location = 2) out vec4 o_normal;
layout(location = 3) out vec4 o_depth;
${FRAME_GLSL}
#ifdef DEBUG_LONCHAS
const vec3 RAMP[12] = vec3[12](
  vec3(0.92, 0.26, 0.28), vec3(0.96, 0.56, 0.20), vec3(0.96, 0.84, 0.26), vec3(0.60, 0.86, 0.28),
  vec3(0.24, 0.78, 0.42), vec3(0.20, 0.80, 0.76), vec3(0.26, 0.58, 0.96), vec3(0.42, 0.40, 0.96),
  vec3(0.68, 0.40, 0.96), vec3(0.92, 0.40, 0.84), vec3(0.98, 0.50, 0.62), vec3(0.80, 0.80, 0.86));
#endif
// Shared tail. a = sRGB albedo premultiplied by its alpha, alpha (= coverage before the tint); e = emissive, sRGB
// encoded, premultiplied the same way; nxy = normal.xy in sprite space; core = share of the coverage that is CORE.
void finish(vec4 a, vec3 e, vec2 nxy, float gloss, float core) {
  float cov = a.a * v_tint.a;
  float hard = step(0.5, cov);
#if defined(COUNT)
  o_albedo = vec4(1.0, v_vol.z > 0.0 ? 1.0 : 0.0, core > 0.5 ? 1.0 : 0.0, 0.0) / 255.0;
  o_emissive = vec4(0.0); o_normal = vec4(0.0); o_depth = vec4(0.0);
#elif defined(DEBUG_LONCHAS)
  vec3 c = v_vol.y < 0.0 ? vec3(0.17, 0.17, 0.19) : RAMP[int(mod(v_vol.y, 12.0))] * mix(1.0, 0.4, core);
  o_albedo = vec4(0.0, 0.0, 0.0, cov);
  o_emissive = vec4(pow(c, vec3(2.2)) * cov, cov);
  o_normal = vec4(encodeNormal(vec2(0.0)), 0.0, 1.0) * hard;
  o_depth = vec4(v_vol.x, 0.0, 0.0, 1.0) * hard;
#else
  float lit = u_layer.w;
  float ia = 1.0 / max(a.a, 1e-4);
  vec3 rad = pow(min(e * ia, vec3(1.0)), vec3(2.2)) * (${EMISSIVE_SCALE.toFixed(3)} * v_misc.x);
  vec3 col = a.rgb * ia * v_tint.rgb;                           // straight sRGB albedo x tint
  if (lit < 0.5) {
    rad += pow(col, vec3(2.2));
    o_albedo = vec4(0.0, 0.0, 0.0, cov);
  } else {
    o_albedo = vec4(min(col, vec3(1.0)) * cov, cov);
  }
  o_emissive = vec4(rad * cov, cov);
  nxy.x *= v_rot.z;
  nxy = vec2(v_rot.x * nxy.x - v_rot.y * nxy.y, v_rot.y * nxy.x + v_rot.x * nxy.y);
  nxy /= max(length(nxy), 1.0);
  o_normal = vec4(encodeNormal(nxy), gloss * lit, 1.0) * hard;
  o_depth = vec4(v_vol.x, lit, core > 0.5 ? 0.25 : 0.0, 1.0) * hard;
#endif
}
#endif
`;

/**
 * Sprite fragment shader. Variants (#define):
 *   (none)         flat sprites: one sharp-bilinear fetch per map - the fast path of everything that is not a stack
 *   VOL            batches that contain slices of pixel volumes (see the header); instances with v_vol.z == 0 inside
 *                  such a batch still take the flat path
 *   MASK           caster mask (coverage into the channel of the sprite's caster plane); flat only: slice 0
 *   DEBUG_LONCHAS  the 'lonchas' debug view: RT1 = one flat colour per slice index (12-colour ramp), cores darker,
 *                  sprites without heights dark grey
 *   COUNT          overdraw statistics: RT0 += (1, 1 if slice of a stack, 1 if core, 0) / 255 per fragment (the
 *                  pass switches to additive blending, see renderer.readVolumeStats)
 * Texel anti-aliasing ("sharp bilinear"): texels stay crisp, edges get exactly one screen pixel of filtering.
 * Textures are premultiplied by the albedo alpha at upload (see SpriteTex), so filtered samples divide cleanly.
 * Uniforms: u_albedo, u_normal, u_emissive, u_relief (VOL only), u_layer (see SPRITE_VS), u_side = (sideTint, sideGlow).
 */
export const SPRITE_FS = `
${SPRITE_IO}
#ifdef VOL
vec4 g_af, g_ac, g_nf, g_nc;
vec3 g_ef, g_ec;
vec2 g_isz;
bool bit(int b, int i) { return ((b >> i) & 1) != 0; }
float levelAt(ivec2 p) { return floor(texelFetch(u_relief, p, 0).r * v_vol.z + ${LEVEL_ROUND}); }
float classOf(float f) { return f < v_vol.y ? 0.0 : (f > v_vol.y ? 2.0 : 1.0); }   // 0 not in the slice, 1 face, 2 core
// one bilinear tap at p (texture texels) with weight w, all of class cl
void tap(vec2 p, float w, float cl) {
  if (w <= 0.0 || cl < 0.5) return;
  vec2 uv = p * g_isz;
  vec4 a = textureLod(u_albedo, uv, 0.0) * w;
  vec4 n = textureLod(u_normal, uv, 0.0) * w;
  vec3 e = v_misc.x > 0.0 ? textureLod(u_emissive, uv, 0.0).rgb * w : vec3(0.0);
  if (cl < 1.5) { g_af += a; g_nf += n; g_ef += e; } else { g_ac += a; g_nc += n; g_ec += e; }
}
#endif
void main() {
  vec2 size = v_frame.zw;
  vec2 fw = max(fwidth(v_t), vec2(1e-5));                       // texels per screen pixel
  // one-screen-pixel box edge of the frame rectangle
  vec2 e2 = clamp(v_t / fw + 0.5, 0.0, 1.0) * clamp((size - v_t) / fw + 0.5, 0.0, 1.0);
  float edge = e2.x * e2.y;
  if (edge <= 0.0) discard;
  // sharp bilinear
  vec2 ts = vec2(v_frame.x + v_t.x, v_frame.y + size.y - v_t.y);
  vec2 c = floor(ts + 0.5);
  vec2 tf = c + clamp((ts - c) / min(fw, vec2(1.0)), -0.5, 0.5);
  tf = clamp(tf, v_frame.xy + 0.5, v_frame.xy + size - 0.5);    // never bleed into a neighbouring frame
  vec2 isz = 1.0 / vec2(textureSize(u_albedo, 0));
#if defined(VOL) && !defined(MASK)
  if (v_vol.z > 0.0) {
    g_af = vec4(0.0); g_ac = vec4(0.0); g_nf = vec4(0.0); g_nc = vec4(0.0); g_ef = vec3(0.0); g_ec = vec3(0.0);
    g_isz = isz;
    vec2 g = floor(tf - 0.5);
    vec2 w = tf - 0.5 - g;                       // weight of texel g + 1; 0 = the sample lies well inside texel g
    vec2 hi = step(0.5, w);                      // 1 = the sample lies in texel g + 1
    ivec2 ic = ivec2(g + hi);                    // the texel under the sample
    vec4 r = texelFetch(u_relief, ic, 0);
    // completely covered by the next nearer slice? Its footprint here stays inside the 3 x 3 (5 x 5) neighbourhood
    // while the parallax between the two slices is below 0.5 (1.5) texels. v_cam.z = 0: no slice in front.
    vec2 par = (v_t - v_cam.xy) * v_cam.z;
    float p2 = dot(par, par);
    float low = v_cam.z <= 0.0 ? 0.0 : (p2 <= 0.25 ? r.g : (p2 <= 2.25 ? r.a : 0.0));
    if (low * v_vol.z + ${LEVEL_ROUND} >= v_vol.y + 1.0) discard;
    float cC = classOf(floor(r.r * v_vol.z + ${LEVEL_ROUND}));
    int bits = int(r.b * 255.0 + 0.5);
    bool nx = w.x > 0.0, ny = w.y > 0.0;         // the footprint spans two texels in x / in y
    int bx = hi.x > 0.5 ? 0 : 1, by = hi.y > 0.5 ? 0 : 1;      // side of the other texel: 0 = -, 1 = +
    float beta = 0.0;                            // share of this pixel that the next nearer slice covers
    if ((!nx || bit(bits, bx)) && (!ny || bit(bits, 2 + by)) && (!(nx && ny) || bit(bits, 4 + bx + 2 * by))) {
      if (cC < 0.5) discard;
      tap(tf, 1.0, cC);                          // plateau: one tap
    } else {
      ivec2 ox = ivec2(2 * bx - 1, 0), oy = ivec2(0, 2 * by - 1);
      float cX = cC, cY = cC, cD = cC;           // classes of the x neighbour, the y neighbour, the diagonal one
      if (nx) cX = classOf(levelAt(ic + ox));
      if (ny) cY = classOf(levelAt(ic + oy));
      if (nx && ny) cD = classOf(levelAt(ic + ox + oy)); else cD = nx ? cX : cY;
      vec2 wc = mix(1.0 - w, w, hi);             // weight of the centre texel's column / row
      vec2 pc = vec2(ic) + 0.5;
      if (cC == cX && cY == cD) {                // rows are uniform: one tap per row, filtered along x
        tap(vec2(tf.x, pc.y), wc.y, cC);
        tap(vec2(tf.x, pc.y + float(oy.y)), 1.0 - wc.y, cY);
      } else if (cC == cY && cX == cD) {         // columns are uniform
        tap(vec2(pc.x, tf.y), wc.x, cC);
        tap(vec2(pc.x + float(ox.x), tf.y), 1.0 - wc.x, cX);
      } else {
        tap(pc, wc.x * wc.y, cC);
        tap(pc + vec2(ox), (1.0 - wc.x) * wc.y, cX);
        tap(pc + vec2(oy), wc.x * (1.0 - wc.y), cY);
        tap(pc + vec2(ox + oy), (1.0 - wc.x) * (1.0 - wc.y), cD);
      }
      if (v_cam.z > 0.0) {
        // An edge pixel is shared with the next nearer slice, which holds this slice's CORE texels shifted by the
        // parallax and is drawn over it. Its coverage here = the bilinear share of its texels at ITS sample position.
        vec2 t2 = vec2(v_frame.x + v_t.x - par.x, v_frame.y + size.y - v_t.y + par.y);
        vec2 c2 = floor(t2 + 0.5);
        vec2 f2 = clamp(c2 + clamp((t2 - c2) / min(fw, vec2(1.0)), -0.5, 0.5), v_frame.xy + 0.5, v_frame.xy + size - 0.5);
        vec2 g2 = floor(f2 - 0.5), w2 = f2 - 0.5 - g2;
        ivec2 i2 = ivec2(g2);
        float up = v_vol.y + 1.0;
        float b0 = step(up, levelAt(i2));
        float b1 = w2.x > 0.0 ? step(up, levelAt(i2 + ivec2(1, 0))) : b0;
        float b2 = w2.y > 0.0 ? step(up, levelAt(i2 + ivec2(0, 1))) : b0;
        float b3 = w2.x > 0.0 && w2.y > 0.0 ? step(up, levelAt(i2 + ivec2(1, 1))) : b0;
        beta = mix(mix(b0, b1, w2.x), mix(b2, b3, w2.x), w2.y);
      }
    }
    // What is left of this slice in the pixel once the next one is on top: the nearer slice hides the core share
    // first (they are the same texels), then the rest. Dividing by (1 - beta) undoes the blend-over that follows,
    // so a stack of slices that share an edge ends up with exactly ONE texel-anti-aliased edge (no build-up of
    // coverage, no side colour bleeding into an edge seen head-on).
    float af = g_af.a, ac = g_ac.a, at = af + ac;
    float cv = max(ac - beta, 0.0), fv = max(at - beta, 0.0) - cv, vis = fv + cv;
    float keep = edge / max(1.0 - beta, 1e-3);
    if (vis * keep * v_tint.a < 0.004) discard;
    float kf = af > 0.0 ? fv / af : 0.0, kc = ac > 0.0 ? cv / ac : 0.0;
    vec2 nf = af > 0.0 ? ((g_nf.rg / af) * 255.0 - 128.0) / 127.0 * v_vol.w : vec2(0.0);
    vec2 nc = vec2(0.0);
    if (ac > 0.0) {
      // sides face where the authored normal leans, else towards the camera axis (that is why they are visible)
      nc = ((g_nc.rg / ac) * 255.0 - 128.0) / 127.0;
      float l = length(nc);
      vec2 ax = v_cam.xy - v_t;
      nc = (l > 0.08 ? nc / l : ax / max(length(ax), 1e-4)) * 0.894;
    }
    // Colour is blended by share; normal and gloss are those of the LARGER share (a pixel is lit as one surface: an
    // in-between normal would catch highlights that neither the face nor the side has). Sides are matte (gloss 0):
    // they are often slivers thinner than a pixel, and a highlight on a sliver sparkles when the camera moves.
    bool side = cv > fv;
    // THE CUT EDGE of a slice (as of the flat cards, see the flat path): a face texel on the outline of its slice (a
    // 4-neighbour of a lower level, or outside the frame) is the cut of that loncha, facing out sideways and matte;
    // the flag in RT3.b carries the rim gain to the light pass. Neighbours with the same code need no read (bits).
    float gface = g_nf.b / max(af, 1e-4), cutV = 0.0;
    if (!side && u_cut > 0.0 && cC > 0.5 && cC < 1.5 && (bits & 15) != 15) {
      ivec2 lo = ivec2(v_frame.xy), hi = lo + ivec2(v_frame.zw) - 1;
      float k = v_vol.y;
      float aL = bit(bits, 0) ? 1.0 : (ic.x > lo.x && levelAt(ic + ivec2(-1, 0)) >= k ? 1.0 : 0.0);
      float aR = bit(bits, 1) ? 1.0 : (ic.x < hi.x && levelAt(ic + ivec2(1, 0)) >= k ? 1.0 : 0.0);
      float aU = bit(bits, 2) ? 1.0 : (ic.y > lo.y && levelAt(ic + ivec2(0, -1)) >= k ? 1.0 : 0.0);   // texture -y = up
      float aD = bit(bits, 3) ? 1.0 : (ic.y < hi.y && levelAt(ic + ivec2(0, 1)) >= k ? 1.0 : 0.0);
      vec2 ed = vec2(aL - aR, aD - aU);
      float el = length(ed);
      if (el > 0.5) { nf = ed / el * 0.93; gface = 0.0; cutV = 0.02 + min(u_cut, 4.0) / 40.0; }
    }
    finish(vec4(g_af.rgb * kf + g_ac.rgb * (u_side.rgb * kc), vis) * keep, (g_ef * kf + g_ec * (u_side.w * kc)) * keep,
      side ? nc : nf, side ? 0.0 : gface, cv / vis);
    if (cutV > 0.0) o_depth.b = cutV * o_depth.a;
    return;
  }
#endif
  vec2 uv = tf * isz;
  vec4 alb = textureLod(u_albedo, uv, 0.0) * edge;              // sRGB colour x alpha, alpha
  if (alb.a * v_tint.a < 0.004) discard;
#ifdef MASK
  o_mask = (alb.a * v_tint.a) * vec4(equal(vec4(v_misc.y), vec4(0.0, 1.0, 2.0, 3.0)));
#else
  vec4 nrm = textureLod(u_normal, uv, 0.0);
  vec3 n = nrm.rgb / max(nrm.a, 1e-4);
  vec3 em = v_misc.x > 0.0 ? textureLod(u_emissive, uv, 0.0).rgb * edge : vec3(0.0);
  vec2 nxy = (n.xy * 255.0 - 128.0) / 127.0 * v_vol.w;
  // THE CUT EDGE of a flat card: a card has a thickness, and the texels along its outline are that cut, facing out
  // sideways. Their normal turns to the outline (4 alpha reads of the frame's own texels, outside the frame = air),
  // so a light behind or beside the card draws its outline (back light, claroscuro), and a flag in RT3.b carries the
  // gain of that rim to the light pass (0.02 + gain / 40: still a FACE for every other reader of the flags). The cut
  // is matte: a highlight on a one-texel sliver would sparkle as the camera moves (the sides of the volumes are too).
  float cutF = 0.0;
  if (u_cut > 0.0) {
    ivec2 c = ivec2(floor(tf)), lo = ivec2(v_frame.xy), hi = lo + ivec2(v_frame.zw) - 1;
    float aL = c.x > lo.x ? texelFetch(u_albedo, c + ivec2(-1, 0), 0).a : 0.0;
    float aR = c.x < hi.x ? texelFetch(u_albedo, c + ivec2(1, 0), 0).a : 0.0;
    float aU = c.y > lo.y ? texelFetch(u_albedo, c + ivec2(0, -1), 0).a : 0.0;    // texture -y = up on screen
    float aD = c.y < hi.y ? texelFetch(u_albedo, c + ivec2(0, 1), 0).a : 0.0;
    vec2 ed = vec2(aL - aR, aD - aU);
    float el = length(ed);
    if (el > 0.5) { nxy = ed / el * 0.93; cutF = 0.02 + min(u_cut, 4.0) / 40.0; }
  }
  finish(alb, em, nxy, cutF > 0.0 ? 0.0 : n.b, 0.0);   // the cut is matte, like the sides of the volumes
  if (cutF > 0.0) o_depth.b = cutF * o_depth.a;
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
 * Ground / wall fragment shader. #define DEBUG_LONCHAS = dimmed variant for the 'lonchas' debug view,
 * #define COUNT = overdraw statistics (see SPRITE_FS).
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
uniform vec2 u_ripple;   // rain ripples on puddles: (strength, cell size world px)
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
    // rain ripples: rings that open on the water of the puddles (and, faintly, on the wet ground around them);
    // the reflection pass bends the mirrored image with this normal, so the reflections shiver with the rain
    if (u_kind.z > 0.0 && u_ripple.x > 0.0) {
      vec2 wp = v_world.xz / u_ripple.y;
      vec2 cell = floor(wp);
      vec2 rip = vec2(0.0);
      for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 cc = cell + vec2(float(i), float(j));
        ivec2 ic = ivec2(cc);
        float h0 = hash2i(ic, 71), h1 = hash2i(ic, 73), h2 = hash2i(ic, 79);
        float per = 0.9 + 0.8 * h2;
        float age = fract(u_time / per + h0);
        vec2 ctr = cc + vec2(h1, fract(h0 * 7.13));
        vec2 dv = (wp - ctr) * u_ripple.y;
        dv.y *= 0.5;                                   // the grid is 1 x 2 world px: rings stay round on screen
        float d = length(dv);
        float rad = age * u_ripple.y * 0.9;
        float ring = exp(-(d - rad) * (d - rad) * 1.4) * (1.0 - age) * (1.0 - age);
        rip += (d > 1e-3 ? dv / d : vec2(0.0)) * ring;
      }
      nt += rip * u_ripple.x * u_kind.z * mix(0.15, 1.0, pd.x);
    }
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
#if defined(COUNT)
  o_albedo = vec4(1.0, 0.0, 0.0, 0.0) / 255.0;
  o_emissive = vec4(0.0); o_normal = vec4(0.0); o_depth = vec4(0.0);
#elif defined(DEBUG_LONCHAS)
  o_albedo = vec4(0.0, 0.0, 0.0, 1.0);
  o_emissive = vec4(col * 0.04, 1.0);
  o_normal = vec4(encodeNormal(vec2(0.0)), 0.0, 1.0);
  o_depth = vec4(v_world.z, 0.0, u_kind.y, 1.0);
#endif
}`;
