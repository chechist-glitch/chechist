// AZAHAR engine - shaders of the atmosphere / optics stage. Pass order and targets: see ../atmos.js.
//
// Everything here is "optical": it runs at screen resolution on continuous values (never snapped to the art grid),
// on top of the crisp pixel art that the G-buffer + lighting passes produced.

import { EMISSIVE_SCALE } from '../../constants.js';
import { FRAME_GLSL, NOISE_GLSL, SKY_GLSL, SHADOW_GLSL } from './common.js';

/** Interleaved gradient noise: a cheap, well distributed per-pixel random number (0..1). */
export const IGN_GLSL = `
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

/**
 * Height fog. Needs FRAME_GLSL.
 *   u_fog      = (density per world px, height falloff per world px, depth z where the fog starts, max opacity)
 *   u_fogColor = linear RGB of the unlit haze
 * fogTransmittance(P): fraction of the light of the world point P that reaches the camera.
 */
export const FOG_GLSL = `
uniform vec4 u_fog;
uniform vec3 u_fogColor;
float fogTransmittance(vec3 P) {
  vec3 C = cameraPos();
  vec3 d = P - C;
  float k = clamp((P.z - u_fog.z) / max(d.z, 1.0), 0.0, 1.0);    // part of the ray that lies beyond the start plane
  float ya = C.y + d.y * (1.0 - k);
  float dy = (P.y - ya) * u_fog.y;
  float e0 = exp(-max(ya, 0.0) * u_fog.y);
  float avg = abs(dy) > 1e-3 ? e0 * (1.0 - exp(-dy)) / dy : e0;  // mean density along the ray (exponential in height)
  return max(exp(-u_fog.x * length(d) * k * avg), 1.0 - u_fog.w);
}
`;

/**
 * Circle of confusion of the lens: a thin lens on the engine camera (../dof.js). Needs FRAME_GLSL.
 *   u_dof    = (aperture radius x CAM_D in world px^2, 1 / focus distance, near scale, near cap in reference px)
 *   u_dofMax = (largest near blur, largest far blur) in reference px
 * cocRef(z): signed blur RADIUS in reference px, negative = nearer than the focus plane, 0 only on it. In front of
 * the focus the blur grows PROGRESSIVELY (scaled, then easing towards the cap) instead of shooting up near the lens.
 */
export const COC_GLSL = `
uniform vec4 u_dof;
uniform vec2 u_dofMax;
float cocRef(float z) {
  float c = u_dof.x * (u_dof.y - 1.0 / max(u_cam.w + z, 1.0));
  if (c < 0.0 && u_dof.w > 0.0) c = -u_dof.w * tanh(-c * u_dof.z / u_dof.w);
  return clamp(c, -u_dofMax.x, u_dofMax.y);
}
`;

/** Lights reaching particles and rain (evaluated per vertex). u_plN lights, at most 8. */
export const PLIGHTS_GLSL = `
uniform vec4 u_plPos[8];    // xyz, radius
uniform vec4 u_plCol[8];    // rgb x intensity, falloff length
uniform vec4 u_plDir[8];    // spot direction, type (0 point, 1 spot)
uniform vec4 u_plCone[8];   // cos outer, cos inner, 0, 0
uniform int u_plN;
vec3 lightsAt(vec3 P) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < u_plN; i++) {
    vec3 d = u_plPos[i].xyz - P;
    float d2 = dot(d, d);
    float r2 = u_plPos[i].w * u_plPos[i].w;
    if (d2 >= r2) continue;
    float win = 1.0 - d2 / r2;
    float att = win * win / (1.0 + d2 / (u_plCol[i].w * u_plCol[i].w));
    if (u_plDir[i].w > 0.5) att *= smoothstep(u_plCone[i].x, u_plCone[i].y, dot(-d * inversesqrt(max(d2, 1e-4)), u_plDir[i].xyz));
    sum += u_plCol[i].rgb * att;
  }
  return sum;
}
`;

// ------------------------------------------------------------------------------------------ volumetric shafts

/**
 * In-scattered light of ONE light along the view ray of each pixel (additive, scissored, half resolution).
 * Light uniforms as in LIGHT_FS. u_vol = (steps, strength, noise amount, 0).
 */
export const VOL_FS = `
uniform sampler2D u_g3;
uniform vec4 u_lpos;
uniform vec4 u_lpos2;
uniform vec4 u_lcolor;
uniform vec4 u_ldir;
uniform vec4 u_lcone;
uniform vec4 u_vol;
uniform vec4 u_rainCur;   // rain curtains inside the beam: (amount, wind slant, fall speed, 0)
in vec2 v_uv;
out vec4 o_color;
${FRAME_GLSL}
${NOISE_GLSL}
${SHADOW_GLSL}
${IGN_GLSL}
${FOG_GLSL}
void main() {
  float zs = min(textureLod(u_g3, v_uv, 0.0).r, 8000.0);
  vec3 C = cameraPos();
  vec3 rd = worldFromFrame(fragToFrame(gl_FragCoord.xy), zs) - C;
  vec3 Lc = u_lpos.xyz;
  float R = u_lpos.w;
  bool tube = u_lpos2.w > 1.5;
  if (tube) { vec3 ab = u_lpos2.xyz - Lc; Lc += ab * 0.5; R += 0.5 * length(ab); }
  vec3 oc = C - Lc;
  float a = dot(rd, rd), b = dot(rd, oc), c = dot(oc, oc) - R * R;
  float disc = b * b - a * c;
  if (disc <= 0.0) discard;
  float sq = sqrt(disc);
  float t0 = max((-b - sq) / a, 0.0), t1 = min((-b + sq) / a, 1.0);
  if (t1 <= t0) discard;
  int n = int(u_vol.x);
  float dt = (t1 - t0) / float(n);
  float j = ign(gl_FragCoord.xy);
  float r2 = u_lpos.w * u_lpos.w;
  float acc = 0.0;
  for (int i = 0; i < n; i++) {
    vec3 S = C + rd * (t0 + (float(i) + j) * dt);
    vec3 Lp = u_lpos.xyz;
    if (tube) { vec3 ab = u_lpos2.xyz - Lp; Lp += ab * clamp(dot(S - Lp, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0); }
    vec3 d = Lp - S;
    float d2 = dot(d, d);
    if (d2 >= r2) continue;
    float win = 1.0 - d2 / r2;
    float att = win * win / (1.0 + d2 / (u_ldir.w * u_ldir.w));
    if (u_lpos2.w > 0.5 && u_lpos2.w < 1.5) att *= smoothstep(u_lcone.x - 0.2, u_lcone.y + 0.06, dot(-d * inversesqrt(max(d2, 1e-4)), u_ldir.xyz));
    if (att < 0.0005) continue;
    float dens = exp(-max(S.y, 0.0) * u_fog.y);
    if (u_vol.z > 0.0) {
      vec2 q = vec2(S.x + S.z * 0.37, S.y * 1.5 - S.z * 0.21) * 0.016 + vec2(u_time * 0.045, -u_time * 0.02);
      dens *= 1.0 + u_vol.z * (vnoise(q, 7) + 0.5 * vnoise(q * 2.3 + 9.1, 11) - 0.75) * 1.6;
    }
    if (u_rainCur.x > 0.0) {
      // sheets of rain: thin vertical streaks falling through the beam (stretched noise, slanted by the wind)
      vec2 qr = vec2((S.x - u_rainCur.y * S.y) * 0.42 + S.z * 0.17, (S.y + u_time * u_rainCur.z) * 0.0125);
      float st = vnoise(qr, 23) * 0.65 + vnoise(qr * vec2(2.7, 1.9) + 3.3, 29) * 0.35;
      dens *= 1.0 + u_rainCur.x * (smoothstep(0.52, 0.92, st) * 3.0 - 0.35);
    }
    if (u_lcone.z > 0.5) att *= castShadow(S, Lp, u_lcolor.w);
    acc += att * max(dens, 0.0);
  }
  o_color = vec4(u_lcolor.rgb * (acc * dt * sqrt(a) * u_fog.x * u_vol.y), 0.0);
}`;

// ---------------------------------------------------------------------------------------------- blur pyramid

/**
 * 13-tap downsample to half size (Jimenez). u_texel = 1 / source size.
 * u_pre = (threshold, knee, max value, 1 = apply the soft threshold): used for the first level of the bloom.
 */
export const PYR_DOWN_FS = `
uniform sampler2D u_src;
uniform vec2 u_texel;
uniform vec4 u_pre;
in vec2 v_uv;
out vec4 o_color;
vec3 s(float x, float y) { return textureLod(u_src, v_uv + vec2(x, y) * u_texel, 0.0).rgb; }
void main() {
  vec3 a = s(-2.0, 2.0), b = s(0.0, 2.0), c = s(2.0, 2.0);
  vec3 d = s(-2.0, 0.0), e = s(0.0, 0.0), f = s(2.0, 0.0);
  vec3 g = s(-2.0, -2.0), h = s(0.0, -2.0), i = s(2.0, -2.0);
  vec3 j = s(-1.0, 1.0), k = s(1.0, 1.0), l = s(-1.0, -1.0), m = s(1.0, -1.0);
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  col = max(col, vec3(0.0));
  if (u_pre.w > 0.5) {
    float lum = max(col.r, max(col.g, col.b));
    float soft = clamp(lum - u_pre.x + u_pre.y, 0.0, 2.0 * u_pre.y);
    soft = soft * soft / (4.0 * u_pre.y + 1e-4);
    col *= max(soft, lum - u_pre.x) / max(lum, 1e-4);
    col *= min(1.0, u_pre.z / max(max(col.r, max(col.g, col.b)), 1e-4));
  }
  o_color = vec4(col, 1.0);
}`;

/** 3 x 3 tent upsample of the next smaller level, added to the bound level. u_texel = 1 / source size. */
export const PYR_UP_FS = `
uniform sampler2D u_src;
uniform vec2 u_texel;
uniform float u_gain;
in vec2 v_uv;
out vec4 o_color;
vec4 s(float x, float y) { return textureLod(u_src, v_uv + vec2(x, y) * u_texel, 0.0); }
void main() {
  vec4 col = (s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0)) * 0.0625
           + (s(0.0, -1.0) + s(-1.0, 0.0) + s(1.0, 0.0) + s(0.0, 1.0)) * 0.125 + s(0.0, 0.0) * 0.25;
  o_color = col * u_gain;
}`;

// ------------------------------------------------------------------------------------------------------- fog

/**
 * Scene + haze. The haze takes the colour of the light around it: u_glow is a very wide blur of the lit scene
 * (every lamp and sign bleeds into the fog in front of it), u_vol the ray-marched shafts of the key lights.
 *   u_mix = (glow strength, shaft strength, 0, 0)
 * Writes rgb = colour, a = world depth z (read by the reflection pass and the lens).
 */
/**
 * Depth-aware 3 x 3 blur of the half-resolution shafts (hides the jitter pattern of the march without smearing
 * light across silhouettes). Writes rgb = light, a = the depth the texel was marched to.
 */
export const VOL_BLUR_FS = `
uniform sampler2D u_src;
uniform sampler2D u_g3;
uniform vec2 u_texel;
in vec2 v_uv;
out vec4 o_color;
void main() {
  float zc = textureLod(u_g3, v_uv, 0.0).r;
  vec3 acc = vec3(0.0);
  float ws = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 uv = v_uv + vec2(float(x), float(y)) * u_texel;
      float w = exp(-abs(textureLod(u_g3, uv, 0.0).r - zc) * 0.2);
      acc += textureLod(u_src, uv, 0.0).rgb * w;
      ws += w;
    }
  }
  o_color = vec4(acc / ws, zc);
}`;

export const FOG_FS = `
uniform sampler2D u_scene;
uniform sampler2D u_g3;
uniform sampler2D u_vol;
uniform sampler2D u_glow;
uniform vec4 u_mix;
uniform vec4 u_look;   // (layer contact shadow, emissive bleed, drifting fog banks, contact radius ref px)
in vec2 v_uv;
out vec4 o_color;
${FRAME_GLSL}
${NOISE_GLSL}
${FOG_GLSL}
// half-resolution shafts -> full resolution, each texel weighted by how close its depth is to this pixel's
vec3 shafts(float z) {
  ivec2 sz = textureSize(u_vol, 0);
  vec2 q = v_uv * vec2(sz) - 0.5;
  ivec2 b = ivec2(floor(q));
  vec2 f = q - vec2(b);
  vec3 acc = vec3(0.0);
  float ws = 0.0;
  for (int i = 0; i < 4; i++) {
    ivec2 o = ivec2(i & 1, i >> 1);
    vec4 t = texelFetch(u_vol, clamp(b + o, ivec2(0), sz - 1), 0);
    float w = (o.x == 1 ? f.x : 1.0 - f.x) * (o.y == 1 ? f.y : 1.0 - f.y) * (exp(-abs(t.a - z) * 0.2) + 1e-4);
    acc += t.rgb * w;
    ws += w;
  }
  return acc / max(ws, 1e-6);
}
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec3 col = texelFetch(u_scene, ip, 0).rgb;
  float z = texelFetch(u_g3, ip, 0).r;
  vec3 P = worldFromFrame(fragToFrame(gl_FragCoord.xy), z);
  float T = fogTransmittance(P);
  vec3 glow = textureLod(u_glow, v_uv, 0.0).rgb;
  if (u_look.x > 0.0 && z < 3000.0) {
    // contact shadow between layers: a texel just BEHIND the silhouette of a nearer layer gets darker (the
    // nearer layer shades it), more under it than above it; nothing for big depth jumps (open air)
    vec2 px = u_view.xy * 2.0 * u_res.zw;                      // reference px per target px
    float rad = u_look.w / (2.0 * u_view.y) * u_res.y;         // target px
    float occ = 0.0;
    for (int k = 0; k < 8; k++) {
      float a = float(k) * 0.785398 + 0.39;
      vec2 o = vec2(cos(a), sin(a) * 0.8 + 0.35) * rad * (0.55 + 0.45 * float(k & 1));
      float zn = texelFetch(u_g3, clamp(ip + ivec2(o), ivec2(0), ivec2(u_res.xy) - 1), 0).r;
      float dz = z - zn;
      occ += smoothstep(0.6, 6.0, dz) * (1.0 - smoothstep(30.0, 90.0, dz));
    }
    col *= 1.0 - u_look.x * min(occ / 8.0 * 1.6, 0.6);
  }
  float fogA = 1.0 - T;
  if (u_look.z > 0.0) {
    // drifting banks of mist: the haze thickens and thins slowly in world space
    vec2 q = vec2(P.x * 0.0045 + P.z * 0.0011 + u_time * 0.012, P.y * 0.009 - u_time * 0.004);
    float n = vnoise(q, 41) * 0.65 + vnoise(q * 2.3 + 5.1, 43) * 0.35;
    fogA = clamp(fogA * (1.0 + u_look.z * (n - 0.45) * 1.8), 0.0, 1.0);
  }
  col = col * (1.0 - fogA) + (u_fogColor + glow * u_mix.x) * fogA;
  col += glow * u_mix.x * u_look.y * (0.25 + 0.75 * fogA);        // emissives bleed into the haze around them
  vec3 sh = shafts(z) * u_mix.y;
  col += sh / (1.0 + dot(sh, vec3(0.3333)) / max(u_mix.z, 1e-3));   // soft ceiling: beams tint the air, never whitewash the art
  o_color = vec4(col, z);
}`;

// ------------------------------------------------------------------------------------------------ reflections

/**
 * Wet-ground reflections. The camera never rotates and reflective grounds are horizontal, so the mirror image of
 * anything appears in the SAME screen column, and the reflected ray of a ground pixel crosses the depth z of each
 * art layer at exactly one screen row:   row(z) = y0 * (2 * (D + zg) / (D + z) - 1)
 * (y0 = row of the ground pixel relative to the horizon, zg = its depth). One depth lookup per layer finds the
 * hit exactly, however thin the reflected thing is. Rough ground smears the image vertically (the long streaks of
 * wet asphalt); the result carries the OPTICAL depth of what is reflected, so the lens blurs far lights seen in a
 * puddle into bokeh discs.
 *   u_layerZ[u_layerN] = depths to test, ascending          u_refl = (strength, roughness blur, ripple warp, max lod)
 */
export const REFLECT_FS = `
uniform sampler2D u_scene;
uniform sampler2D u_g2;
uniform sampler2D u_g3;
uniform float u_layerZ[32];
uniform int u_layerN;
uniform vec4 u_refl;
uniform float u_glint;
in vec2 v_uv;
out vec4 o_color;
${FRAME_GLSL}
${NOISE_GLSL}
${SKY_GLSL}
${IGN_GLSL}
${FOG_GLSL}
vec2 frameToUv(vec2 fr) { return fr * u_view.zw * 0.5 + 0.5; }
void main() {
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec4 sc = texelFetch(u_scene, ip, 0);
  vec4 g3 = texelFetch(u_g3, ip, 0);
  vec2 f = fragToFrame(gl_FragCoord.xy);
  float y0 = f.y + u_cam.z;
  if (g3.b < 0.75 || u_refl.x <= 0.0 || y0 > -0.25) { o_color = sc; return; }
  vec4 g2 = texelFetch(u_g2, ip, 0);
  vec3 N = decodeNormal(g2.xy);
  float gloss = g2.b;
  float zg = g3.r;
  float wg = u_cam.w + zg;
  float flatN = smoothstep(0.55, 0.9, N.y);                 // tilted rim texels neither bend nor mirror the image
  vec2 warp = vec2(N.x, -N.z) * u_refl.z * mix(0.12, 1.0, smoothstep(0.6, 0.95, gloss)) * flatN;
  float wl = length(warp);
  if (wl > 0.2) warp *= 0.2 / wl;

  float zHit = -1.0;
  vec2 fHit = vec2(0.0);
  float zPrev = zg;
  for (int i = 0; i < u_layerN; i++) {
    float zl = u_layerZ[i];
    if (zl <= zg + 0.75) continue;
    float pl = u_cam.w / (u_cam.w + zl);
    vec2 fr = vec2(f.x, y0 * (2.0 * wg / (u_cam.w + zl) - 1.0) - u_cam.z) + warp * (zl - zg) * pl;
    vec2 uv = frameToUv(fr);
    if (uv.y >= 1.0) break;
    float eps = 1.0 + zl * 0.004;
    vec4 h3 = textureLod(u_g3, uv, 0.0);
    if (h3.r <= zl + eps && h3.r > zPrev + eps) {
      bool flat_ = h3.b > 0.4 && decodeNormal(textureLod(u_g2, uv, 0.0).xy).y > 0.7;   // another piece of ground
      if (!flat_) {
        // What was found may be a slice or a part standing IN FRONT of its layer plane (pixel volumes): move to the
        // row where the reflected ray really crosses its depth. Two fixed-point steps settle a stack a few px deep.
        float zs = h3.r;
        for (int it = 0; it < 2; it++) {
          if (zs <= zg + 0.75) break;
          vec2 fr2 = vec2(f.x, y0 * (2.0 * wg / (u_cam.w + zs) - 1.0) - u_cam.z) + warp * (zs - zg) * (u_cam.w / (u_cam.w + zs));
          vec2 uv2 = frameToUv(fr2);
          if (uv2.y >= 1.0) break;
          float z2 = textureLod(u_g3, uv2, 0.0).r;
          if (z2 > zl + eps || z2 <= zPrev + eps) break;      // nothing of this layer there: keep the last estimate
          fr = fr2;
          bool done = abs(z2 - zs) < 0.5;
          zs = z2;
          if (done) break;
        }
        zHit = zs; fHit = fr; break;
      }
    }
    zPrev = zl;
  }

  vec3 P = worldFromFrame(f, zg);
  float cosT = clamp(normalize(cameraPos() - P).y, 0.0, 1.0);
  float f0 = mix(0.05, 0.42, smoothstep(0.55, 0.98, gloss));
  float fres = f0 + (1.0 - f0) * pow(1.0 - cosT, 5.0);
  float R = clamp(fres * mix(0.3, 1.0, gloss) * mix(0.3, 1.0, flatN) * u_refl.x, 0.0, 0.92);

  // what a ray that leaves the picture sees: hazy sky
  vec3 miss = mix(u_fogColor, skyGradient(-y0 / u_cam.w), 0.4);
  vec3 refl = miss;
  float zo = 6000.0;
  if (zHit >= 0.0) {
    float rough = 1.0 - gloss;
    float pxr = u_res.y * 0.5 * u_view.w;                               // target px per reference px
    float tanT = u_refl.y * rough * rough * 0.35 + 0.003;
    float rad = min((zHit - zg) * tanT * u_cam.w / (u_cam.w + zHit), 9.0);   // reference px
    float lod = clamp(log2(max(rad * pxr, 1.0)) + rough * 1.5, 0.0, u_refl.w);
    float vr = rad * 4.0;
    float jit = ign(gl_FragCoord.xy + 17.0);
    vec3 acc = vec3(0.0);
    float ws = 0.0;
    for (int k = 0; k < 8; k++) {
      float o = (float(k) + jit) / 8.0 * 2.0 - 1.0;
      vec2 uv2 = frameToUv(fHit + vec2(0.0, o * vr));
      uv2.y = min(uv2.y, 0.999);
      float w = (1.0 - 0.7 * o * o) * step(zHit - 14.0 - zHit * 0.004, textureLod(u_g3, uv2, 0.0).r);
      acc += textureLod(u_scene, uv2, lod).rgb * w;
      ws += w;
    }
    vec2 uvh = frameToUv(fHit);
    refl = ws > 0.0 ? acc / ws : textureLod(u_scene, uvh, lod).rgb;
    float ef = smoothstep(1.0, 0.88, uvh.y) * smoothstep(0.0, 0.03, uvh.x) * smoothstep(1.0, 0.97, uvh.x);
    refl = mix(miss, refl, ef);
    zo = zHit;
  }
  vec3 col = sc.rgb * (1.0 - 0.55 * R) + refl * R;
  if (u_glint > 0.0 && R > 0.05) {
    // GLINTS of the wet ground: in a few world cells (~1.3 px) a ripple facet mirrors what the ground reflects very
    // brightly; they twinkle as the rain strikes them and as the camera moves. HDR: out of focus, bokeh (dof.js)
    ivec2 cq = ivec2(floor(P.xz * 0.75));
    float sw = floor(u_time * (0.5 + 1.5 * hash2i(cq, 11)) + hash2i(cq, 12) * 9.0)
             + floor(u_cam.x * 0.06 * u_cam.w / wg + hash2i(cq, 13) * 5.0);
    float on = step(0.975, hash2i(cq + ivec2(int(sw) * 7919, 0), 14));
    float lum = dot(refl, vec3(0.2126, 0.7152, 0.0722));
    col += refl * (on * u_glint * 18.0 * R * smoothstep(0.15, 0.6, lum) * smoothstep(0.5, 0.9, gloss));
  }
  o_color = vec4(col, mix(zg, zo, smoothstep(0.22, 0.5, R)));    // only real mirrors take the depth of what they show
}`;

// ------------------------------------------------------------------------------------- forward sprites, particles

/**
 * Sprites with blend 'add' / 'alpha' (holograms, glass, light cards). Uses SPRITE_VS. Unlit: albedo is shown as
 * radiance, emissive on top. v_misc = (emissive gain, caster, holo, 1 = additive).
 */
export const FORWARD_FS = `
uniform sampler2D u_albedo;
uniform sampler2D u_emissive;
uniform sampler2D u_g3;
uniform vec4 u_layer;
in vec2 v_t;
flat in vec4 v_frame;
flat in vec4 v_tint;
flat in vec4 v_misc;
flat in vec3 v_rot;
out vec4 o_color;
${FRAME_GLSL}
${FOG_GLSL}
void main() {
  vec2 size = v_frame.zw;
  vec2 fw = max(fwidth(v_t), vec2(1e-5));
  vec2 e = clamp(v_t / fw + 0.5, 0.0, 1.0) * clamp((size - v_t) / fw + 0.5, 0.0, 1.0);
  vec2 ts = vec2(v_frame.x + v_t.x, v_frame.y + size.y - v_t.y);
  vec2 c = floor(ts + 0.5);
  ts = c + clamp((ts - c) / min(fw, vec2(1.0)), -0.5, 0.5);
  ts = clamp(ts, v_frame.xy + 0.5, v_frame.xy + size - 0.5);
  vec2 uv = ts / vec2(textureSize(u_albedo, 0));
  vec4 alb = texture(u_albedo, uv);
  float cov = alb.a * e.x * e.y * v_tint.a;
  float zs = texelFetch(u_g3, ivec2(gl_FragCoord.xy), 0).r;
  cov *= clamp((zs - u_layer.z) * 0.5 + 1.0, 0.0, 1.0);          // hidden behind nearer opaque art
  if (cov < 0.003) discard;
  float ia = 1.0 / max(alb.a, 1e-4);
  vec3 em = min(texture(u_emissive, uv).rgb * ia, vec3(1.0));
  vec3 col = pow(alb.rgb * ia * v_tint.rgb, vec3(2.2)) + pow(em, vec3(2.2)) * (${EMISSIVE_SCALE.toFixed(3)} * v_misc.x);
  if (v_misc.z > 0.0) {
    float line = 0.5 + 0.5 * sin(v_t.y * 3.14159265 + u_time * 5.0);
    float roll = smoothstep(0.92, 1.0, sin(v_t.y * 0.07 - u_time * 1.7));
    float fl = 0.92 + 0.08 * sin(u_time * 43.0 + v_t.y * 0.5);
    col *= mix(1.0, (0.55 + 0.45 * line + 0.6 * roll) * fl, v_misc.z);
    cov *= mix(1.0, 0.78 + 0.22 * line, v_misc.z);
  }
  float T = fogTransmittance(worldFromFrame(fragToFrame(gl_FragCoord.xy), u_layer.z));
  col *= T;
  o_color = vec4(col * cov, cov * (1.0 - v_misc.w));
}`;

/**
 * Particles: instanced camera-facing quads. Per instance:
 *   a_pos   = (x, y, z world, size in world px)
 *   a_color = (r, g, b linear, alpha)
 *   a_misc  = (shape: 0 pixel / 1 soft puff, lit 0/1, additive 0/1, seed 0..1)
 * u_ambient = ambient light for lit particles.
 */
export const PARTICLE_VS = `
layout(location = 0) in vec4 a_pos;
layout(location = 1) in vec4 a_color;
layout(location = 2) in vec4 a_misc;
uniform vec3 u_ambient;
uniform vec2 u_pbk;    // bokeh of the additive particles in front of the focus: (radius scale, cap ref px), 0 = off
out vec2 v_q;
flat out vec4 v_color;
flat out vec4 v_misc;
flat out float v_z;
flat out float v_def;
${FRAME_GLSL}
${FOG_GLSL}
${COC_GLSL}
${PLIGHTS_GLSL}
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec3 P = a_pos.xyz;
  float p = u_cam.w / max(u_cam.w + P.z, 1.0);
  // ADDITIVE particles out of focus (sparks, tracers, bullets) open into their own disc: grown by their blur, the
  // energy spread over it (dof.js turns the same thing into bokeh for the lights of the layers)
  float half0 = a_pos.w * 0.5 * p, def = 0.0;
  if (a_misc.z > 0.5 && u_pbk.x > 0.0) {
    float raw = u_dof.x * (u_dof.y - 1.0 / max(u_cam.w + P.z, 1.0));
    def = raw < 0.0 ? min(-raw * u_pbk.x, u_pbk.y) : abs(cocRef(P.z));
  }
  float half1 = half0 + def;
  vec2 fr = frameFromWorld(P) + corner * half1;
  gl_Position = vec4(fr * u_view.zw, 0.0, 1.0);
  v_q = corner;
  vec3 light = vec3(1.0);
  if (a_misc.y > 0.5) light = u_ambient + lightsAt(P);
  float T = fogTransmittance(P);
  v_color = vec4(a_color.rgb * light * T + u_fogColor * (1.0 - T) * (1.0 - a_misc.z) * a_misc.y, a_color.a);
  v_def = def / max(half1, 1e-3);
  if (def > 0.0) v_color.rgb *= (half0 * half0) / (half1 * half1) * 1.27;   // the same energy on the disc (square -> disc)
  v_misc = a_misc;
  v_z = P.z;
}`;

export const PARTICLE_FS = `
uniform sampler2D u_g3;
in vec2 v_q;
flat in vec4 v_color;
flat in vec4 v_misc;
flat in float v_z;
flat in float v_def;
out vec4 o_color;
${NOISE_GLSL}
void main() {
  float a = 1.0;
  if (v_def > 0.25) {
    // out of focus: a round disc with the bright rim of the lens (energy-neutral profile)
    float r = length(v_q);
    if (r >= 1.0) discard;
    a = (1.0 - smoothstep(0.9, 1.0, r)) * (0.75 + 0.5 * smoothstep(0.55, 0.95, r)) * mix(1.0, 0.85, v_def);
  } else if (v_misc.x > 0.5) {
    float r = length(v_q);
    if (r >= 1.0) discard;
    float n = vnoise(v_q * 1.6 + v_misc.w * 61.0, 3) + 0.5 * vnoise(v_q * 3.7 - v_misc.w * 23.0, 5);
    a = smoothstep(1.0, 0.1, r + (n - 0.75) * 0.5);
    a *= a;
  }
  float zs = texelFetch(u_g3, ivec2(gl_FragCoord.xy), 0).r;
  a *= clamp((zs - v_z) / 8.0 + 0.5, 0.0, 1.0) * v_color.a;       // fades where it meets the scene
  if (a < 0.002) discard;
  o_color = vec4(v_color.rgb * a, a * (1.0 - v_misc.z));
}`;

/**
 * SMOKE AND STEAM PLUMES (scene.addPlume): one instanced quad per plume (and per depth sheet of a plume), a rising,
 * widening column whose density is domain-warped value noise advected upwards. Every pixel is lit on its own: the
 * key lights with a forward-scattering phase (a neon BEHIND the steam makes it glow), the wide blur of the lit scene
 * (the colour of the signs around it bleeds into the cloud), the volumetric shafts it stands in, ambient. A second,
 * offset density sample darkens the side away from the strongest light (self-shadowing), so a plume reads as a
 * volume without any shading baked into it.
 * Per instance:
 *   a_p0 = (x, y, z of the source, height h)         a_p1 = (base width, top width factor, wind bend, density)
 *   a_p2 = (r, g, b albedo, seed)                    a_p3 = (rise px/s, kind 0 steam / 1 smoke, lit 0/1, opacity)
 * u_plume = (strength, scene-glow gain, shaft gain, light gain)   u_glowNorm = normaliser of the glow pyramid
 */
export const PLUME_VS = `
layout(location = 0) in vec4 a_p0;
layout(location = 1) in vec4 a_p1;
layout(location = 2) in vec4 a_p2;
layout(location = 3) in vec4 a_p3;
out vec2 v_l;
flat out vec4 v_a;
flat out vec4 v_b;
flat out vec4 v_c;
flat out vec4 v_d;
${FRAME_GLSL}
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  float h = a_p0.w;
  float half_ = 0.5 * a_p1.x * max(a_p1.y, 1.0) + abs(a_p1.z) * h + 6.0 + 0.06 * h;
  float shift = a_p1.z * h * 0.5;
  vec2 l = vec2(shift + (corner.x * 2.0 - 1.0) * (half_ + abs(shift)), mix(-4.0, h, corner.y));
  vec3 P = vec3(a_p0.xy + l, a_p0.z);
  gl_Position = vec4(frameFromWorld(P) * u_view.zw, 0.0, 1.0);
  v_l = l;
  v_a = vec4(h, a_p1.x, a_p1.y, a_p1.z);
  v_b = vec4(a_p3.x, a_p1.w, a_p2.w, a_p3.y);
  v_c = vec4(a_p2.rgb, a_p3.z);
  v_d = vec4(a_p0.xyz, a_p3.w);
}`;

export const PLUME_FS = `
uniform sampler2D u_g3;
uniform sampler2D u_glow;
uniform sampler2D u_vol;
uniform vec4 u_plume;
uniform vec4 u_plumeLook;   // (diffuse 0..1, extra opacity, puffing 0..1, rolling billows 0..1); 0 = the first look
uniform vec4 u_plumeLook2;  // (swirl 0..1, light contrast 0..1, 0, 0): look 3
uniform float u_glowNorm;
uniform vec3 u_ambient;
in vec2 v_l;
flat in vec4 v_a;
flat in vec4 v_b;
flat in vec4 v_c;
flat in vec4 v_d;
out vec4 o_color;
${FRAME_GLSL}
${NOISE_GLSL}
${FOG_GLSL}
uniform vec4 u_plPos[8];
uniform vec4 u_plCol[8];
uniform vec4 u_plDir[8];
uniform vec4 u_plCone[8];
uniform int u_plN;
float fbm(vec2 p, int s) {
  float a = vnoise(p, s) * 0.5;
  a += vnoise(p * 2.03 + 7.1, s + 1) * 0.25;
  a += vnoise(p * 4.11 - 3.7, s + 2) * 0.125;
  a += vnoise(p * 8.07 + 1.3, s + 3) * 0.0625;
  return a / 0.9375;
}
// two octaves: for what is low-frequency anyway (the warp of the noise space, the soft billows, the self-shadow);
// the plumes were the most expensive part of the street (1.85 ms of 12.5 at 1920x804 on an RTX 2080 Ti)
float fbm2(vec2 p, int s) {
  return (vnoise(p, s) * 0.5 + vnoise(p * 2.03 + 7.1, s + 1) * 0.25) / 0.75;
}
void main() {
  float h = v_a.x, y = v_l.y;
  float v = y / h;
  if (v <= -0.02 || v >= 1.0) discard;
  float t = u_time;
  float kindv = mod(v_b.w, 2.0);
  float soft = floor(v_b.w / 2.0 + 0.01) / 8.0;               // out-of-focus plumes: less detail, softer edges
  int sd = int(v_b.z * 997.0);
  float ph = v_b.z * 6.2831853;
  float vc = clamp(v, 0.0, 1.0);
  // centre line: the wind bends it, a slow lazy sway that grows with height
  float cx = v_a.w * h * vc * vc + (sin(t * 0.43 + vc * 3.1 + ph) * 0.6 + sin(t * 0.91 + vc * 5.3 - ph) * 0.4) * (2.0 + 0.05 * h) * vc;
  float halfw = 0.5 * v_a.y * (1.0 + (v_a.z - 1.0) * pow(vc, 0.65));
  float x = v_l.x - cx;
  float u = x / max(halfw, 1.0);
  if (abs(u) > 2.2) discard;
  // advection: noise space rises with the gas; features grow as the column widens
  float sc = 1.0 / (6.0 + 0.55 * halfw) * (1.0 - 0.55 * soft);
  vec2 q = vec2(x * sc, (y - t * v_b.x) * sc * 0.8) + vec2(ph * 3.0, 0.0);
  if (u_plumeLook2.x > 0.0) {
    // swirl: the gas turns on itself as it rises (a slow vortex around the centre line, changing sense with height)
    float ang = u_plumeLook2.x * (0.9 * sin(t * 0.55 + y * 0.018 + ph) + 0.5 * sin(t * 1.1 - y * 0.041)) * (0.3 + vc);
    vec2 c0 = vec2(0.0, (y - t * v_b.x) * sc * 0.8);
    q = c0 + mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * (q - c0);
  }
  vec2 w = vec2(fbm2(q * 0.6 + vec2(0.0, t * 0.11), sd + 11), fbm2(q * 0.6 + vec2(5.2, -t * 0.09), sd + 17)) - 0.5;
  q += w * (0.9 + 0.8 * vc);
  float n = fbm(q, sd);
  float dif = u_plumeLook.x;
  if (dif > 0.0) n = mix(n, 0.6 * fbm2(q * 0.42 + vec2(1.7, -t * 0.05), sd + 5) + 0.4 * n, dif);   // big soft billows
  float top = 1.0 - smoothstep(mix(0.45, 0.12, dif), 1.0, v);
  float profile = exp(-u * u * mix(1.9, 1.15, dif)) * smoothstep(-0.02, 0.07, v) * top * top * (3.0 - 2.0 * top) / max(mix(1.0, 3.0 - 2.0 * top, dif), 1e-3);
  float breakup = mix(0.18, 0.55, vc) - 0.12 * dif;                 // the column tears into wisps as it rises
  float dens = profile * smoothstep(breakup - 0.25 * soft - 0.3 * dif, breakup + 0.45 + 0.35 * soft + 0.5 * dif, n) * (1.3 - 0.5 * vc);
  dens *= 1.0 - 0.55 * dif * vc;                                    // it thins out as it spreads: a long, soft dying
  if (u_plumeLook.z > 0.0) {
    // dynamic: the source puffs (thicker bands rise with the gas) and the whole plume breathes with the gusts
    float puff = sin((y - t * v_b.x) * 0.045 + ph * 5.0 + sin(t * 0.7 + ph) * 1.5);
    dens *= 1.0 + u_plumeLook.z * (0.55 * puff + 0.3 * sin(t * 0.9 + ph * 3.0));
  }
  float core = 0.0;
  if (u_plumeLook.w > 0.0) {
    // rolling billows: round puffs born at the source swell, rise and wear away; their outline is torn by the
    // same noise, so they read as gas, not as balls. Four per plume, out of step.
    float bill = 0.0;
    for (int k = 0; k < 4; k++) {
      float life = fract(t * v_b.x / (h * 0.9) + float(k) * 0.25 + v_b.z * 1.7);
      float by = life * h * 0.92;
      float bv = by / h;
      float bw = 0.5 * v_a.y * (1.0 + (v_a.z - 1.0) * pow(bv, 0.65));
      float bx = v_a.w * h * bv * bv + sin(float(k) * 2.1 + ph + t * 0.6) * bw * 0.35;
      float br = min(bw * (0.75 + 0.55 * life), h * 0.32);            // never taller than the plume's own box
      vec2 dd = vec2(v_l.x - bx, (y - by) * 1.15);
      float d = length(dd) / br + (n - 0.5) * 0.9;
      float b = smoothstep(1.0, 0.25, d) * smoothstep(0.0, 0.12, life) * pow(1.0 - life, 0.8);
      bill = max(bill, b);
    }
    core = bill;
    bill *= 1.0 - smoothstep(0.55, 0.97, v);                       // worn away before the top of the box
    dens = mix(dens, max(dens, bill * (1.35 - 0.5 * vc)), u_plumeLook.w);
  }
  float a = 1.0 - exp(-max(dens, 0.0) * v_b.y * 3.0 * (1.0 + u_plumeLook.y));
  // soft where it meets the scene (a stall roof, the ground)
  float zs = texelFetch(u_g3, ivec2(gl_FragCoord.xy), 0).r;
  a *= clamp((zs - v_d.z) / 10.0 + 0.3, 0.0, 1.0) * v_d.w * u_plume.x;
  if (a < 0.003) discard;

  vec3 P = vec3(v_d.xy + v_l, v_d.z);
  vec3 V = normalize(P - cameraPos());
  vec3 light = vec3(0.0);
  vec2 sdir = vec2(0.0, 1.0);
  float best = 0.0;
  float g = kindv > 0.5 ? 0.35 : 0.55;                              // steam scatters forward more than smoke
  for (int i = 0; i < u_plN; i++) {
    vec3 d = u_plPos[i].xyz - P;
    float d2 = dot(d, d);
    float r2 = u_plPos[i].w * u_plPos[i].w;
    if (d2 >= r2) continue;
    float win = 1.0 - d2 / r2;
    float att = win * win / (1.0 + d2 / (u_plCol[i].w * u_plCol[i].w));
    vec3 Ld = d * inversesqrt(max(d2, 1e-4));
    if (u_plDir[i].w > 0.5) att *= smoothstep(u_plCone[i].x, u_plCone[i].y, dot(-Ld, u_plDir[i].xyz));
    float c = dot(V, Ld);
    float hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.5;   // Henyey-Greenstein, x 2 pi
    vec3 li = u_plCol[i].rgb * att;
    light += li * (0.35 + hg);
    float lum = dot(li, vec3(0.33));
    if (lum > best) { best = lum; sdir = normalize(d.xy + vec2(0.0, 1e-3)); }
  }
  // self-shadowing: density a little way towards the strongest light
  float n2 = fbm2(q + sdir * 0.22, sd);
  float occ = smoothstep(breakup, breakup + 0.45, n2) * profile;
  light *= mix(1.0, 0.45, clamp(occ * v_b.y * 1.6, 0.0, 1.0));
  vec2 suv = gl_FragCoord.xy * u_res.zw;
  vec3 glow = textureLod(u_glow, suv, 0.0).rgb * u_glowNorm;
  vec3 sh = textureLod(u_vol, suv, 0.0).rgb;
  // denser gas (look 2) is lit by less of each light: it scatters more of it away before it reaches the camera
  float kl = 1.0 / (1.0 + 0.6 * u_plumeLook.y);
  if (u_plumeLook.y > 0.0) light /= 1.0 + dot(light, vec3(0.333)) * 0.6 * u_plumeLook.y;   // soft ceiling right at a lamp
  vec3 col = v_c.rgb * (u_ambient * 1.6 + (light * u_plume.w + glow * u_plume.y) * kl) + sh * u_plume.z * kl * (1.0 + 2.0 * (1.0 - a));
  if (u_plumeLook2.y > 0.0) {
    // cinema smoke: thick cores swallow the light, thin edges catch it (silver lining against the lamps)
    float thick = clamp(dens * v_b.y * 1.6 + core * 0.4, 0.0, 1.0);
    col *= mix(1.0, mix(1.45, 0.5, thick), u_plumeLook2.y);
  }
  if (v_c.a < 0.5) col = v_c.rgb;
  float T = fogTransmittance(P);
  col = col * T + u_fogColor * (1.0 - T) * 0.5;
  o_color = vec4(col * a, a);
}`;

/**
 * Rain: every instance is a falling streak generated from gl_InstanceID (no buffers). The drops live in a box that
 * follows the camera and wraps, are lit by the lights they fall through, and defocus like everything else.
 *   u_rain    = (speed px/s, wind slant, streak seconds, brightness)
 *   u_rainBox = (z near, z far, ground y, 0)
 */
export const RAIN_VS = `
uniform vec4 u_rain;
uniform vec4 u_rainBox;
uniform vec3 u_ambient;
out vec2 v_q;
flat out vec3 v_color;
flat out float v_z;
${FRAME_GLSL}
${FOG_GLSL}
${COC_GLSL}
${PLIGHTS_GLSL}
float h1(uint n, uint s) {
  uint h = (n * 0x9E3779B1u) ^ (s * 0x85EBCA77u + 0x7F4A7C15u);
  h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12; h *= 0x297A2D39u; h ^= h >> 15;
  return float(h >> 8) * (1.0 / 16777216.0);
}
void main() {
  uint id = uint(gl_InstanceID);
  float r0 = h1(id, 1u), r1 = h1(id, 2u), r2 = h1(id, 3u), r3 = h1(id, 4u);
  float z = mix(u_rainBox.x, u_rainBox.y, r1 * r1);
  float w = (u_cam.w + z) / u_cam.w;
  float top = u_cam.y + (u_view.y + u_cam.z) * w + 12.0;
  float fall = top - u_rainBox.z + 30.0;
  float speed = u_rain.x * (0.8 + 0.4 * r3);
  float d = mod(speed * u_time + r2 * 4096.0, fall);
  float y = top - d;
  float span = 2.0 * (u_view.x * w + abs(u_rain.y) * fall + 30.0);
  float left = u_cam.x - 0.5 * span;
  float x = left + mod(r0 * 8192.0 + u_rain.y * d - left, span);
  vec3 P = vec3(x, y, z);
  float p = 1.0 / w;
  float coc = abs(cocRef(z));
  float base = max(0.38, 0.75 * p);
  float halfW = base + coc;
  float len = speed * u_rain.z * p + coc;
  vec2 dir = normalize(vec2(u_rain.y, -1.0));
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 fr = frameFromWorld(P) + vec2(-dir.y, dir.x) * corner.x * halfW + dir * corner.y * len * 0.5;
  gl_Position = vec4(fr * u_view.zw, 0.0, 1.0);
  v_q = corner;
  vec3 light = u_ambient + lightsAt(P);
  v_color = light * (u_rain.w * fogTransmittance(P) * base / halfW * (0.6 + 0.8 * r3));
  v_z = z;
}`;

export const RAIN_FS = `
uniform sampler2D u_g3;
in vec2 v_q;
flat in vec3 v_color;
flat in float v_z;
out vec4 o_color;
void main() {
  float zs = texelFetch(u_g3, ivec2(gl_FragCoord.xy), 0).r;
  if (zs < v_z) discard;
  float a = (1.0 - abs(v_q.x)) * smoothstep(1.0, 0.2, abs(v_q.y));
  o_color = vec4(v_color * a, 0.0);
}`;

/**
 * Rain SPLASHES: every instance is a splash slot generated from gl_InstanceID (no buffers): at each cycle of its
 * period it lands at a new hashed spot of the ground band in front of the camera, throws a little crown (a ring
 * that opens and three droplets on parabolas) and fades. Drawn only where the scene there IS a surface at that
 * depth (the G-buffer depth matches): puddles, the road, the sidewalk, roofs of stalls in reach.
 *   u_splash = (period s, crown size world px, brightness, z far)   u_splashBox = (z near, x span factor, 0, 0)
 */
export const SPLASH_VS = `
uniform sampler2D u_g3;
uniform vec4 u_splash;
uniform vec4 u_splashBox;
uniform vec3 u_ambient;
out vec2 v_q;
flat out vec4 v_s;     // age 0..1, seed, z, size
flat out vec3 v_color;
${FRAME_GLSL}
${FOG_GLSL}
${PLIGHTS_GLSL}
float h1(uint n, uint s) {
  uint h = (n * 0x9E3779B1u) ^ (s * 0x85EBCA77u + 0x7F4A7C15u);
  h ^= h >> 15; h *= 0x2C1B3C6Du; h ^= h >> 12; h *= 0x297A2D39u; h ^= h >> 15;
  return float(h >> 8) * (1.0 / 16777216.0);
}
void main() {
  uint id = uint(gl_InstanceID);
  float T = u_splash.x * (0.7 + 0.6 * h1(id, 9u));
  float c = u_time / T + h1(id, 3u);
  uint k = uint(floor(c));
  float age = fract(c);
  float rz = h1(id * 7u + k, 5u);
  float z = mix(u_splashBox.x, u_splash.w, rz * rz);
  float w = (u_cam.w + z) / u_cam.w;
  float x = u_cam.x + (h1(id * 13u + k, 6u) - 0.5) * 2.0 * u_view.x * w * u_splashBox.y;
  // land ON the surface seen there: the depth of the G-buffer under the guessed spot (grounds only)
  vec2 f0 = frameFromWorld(vec3(x, 0.0, z));
  ivec2 ip = ivec2((f0 * u_view.zw * 0.5 + 0.5) * u_res.xy);
  vec4 g = texelFetch(u_g3, clamp(ip, ivec2(0), ivec2(u_res.xy) - 1), 0);
  float sz = u_splash.y * (0.7 + 0.6 * h1(id, 11u));
  if (g.b < 0.4 || abs(g.r - z) > 80.0 || any(lessThan(f0, -u_view.xy)) || any(greaterThan(f0, u_view.xy))) { gl_Position = vec4(-9.0, -9.0, 0.0, 1.0); return; }
  z = g.r;
  w = (u_cam.w + z) / u_cam.w;
  vec3 P = worldFromFrame(f0, z);
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2.0 - 1.0;
  vec2 fr = frameFromWorld(P) + vec2(corner.x * sz, (corner.y * 0.5 + 0.5) * sz * 1.2 - sz * 0.25) / w;
  gl_Position = vec4(fr * u_view.zw, 0.0, 1.0);
  v_q = vec2(corner.x * sz, ((corner.y * 0.5 + 0.5) * 1.2 - 0.25) * sz);
  v_s = vec4(age, h1(id * 5u + k, 8u), z, sz);
  v_color = (u_ambient + lightsAt(P + vec3(0.0, 4.0, 0.0))) * u_splash.z * fogTransmittance(P);
}`;

export const SPLASH_FS = `
uniform sampler2D u_g3;
in vec2 v_q;
flat in vec4 v_s;
flat in vec3 v_color;
out vec4 o_color;
void main() {
  float zs = texelFetch(u_g3, ivec2(gl_FragCoord.xy), 0).r;
  if (zs < v_s.z - 2.0 - abs(v_s.z) * 0.01) discard;               // something stands in front of it
  float age = v_s.x, sz = v_s.w;
  if (age > 0.6) discard;
  float a = age / 0.6;
  vec2 q = v_q;
  // the crown: a flattened ring opening on the ground
  float r = mix(0.3, 1.0, sqrt(a)) * sz * 0.75;
  float ring = smoothstep(0.75, 0.0, abs(length(vec2(q.x, q.y * 3.2)) - r)) * step(q.y, 0.6);
  // droplets thrown up and out
  float drops = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i) - 1.0 + (v_s.y - 0.5) * 0.6;
    vec2 d = vec2(fi * sz * 0.55 * a, sz * (1.5 * a - 1.6 * a * a) * (0.8 + 0.3 * abs(fi)));
    drops += smoothstep(0.7, 0.15, length(q - d));
  }
  float v = (ring * 0.7 + drops) * (1.0 - a) * (1.0 - a);
  if (v < 0.01) discard;
  o_color = vec4(v_color * v, 0.0);
}`;

// ------------------------------------------------------------------------------------------------------ lens

// The lens (depth of field by layers, bokeh) has its own file: ./dof.js.

// ------------------------------------------------------------------------------------------------------ final

/**
 * Bloom, exposure, filmic curve, grade -> the 'graded' target (display space, internal size; LENS_FS takes it to
 * the canvas).
 *   u_tone = (exposure, bloom strength, tonemap 0 ACES fit / 1 filmic, desaturation of the top)
 *   u_curve = filmic curve (a = toe contrast, d = shoulder, b, c from the white point and the mid grey, atmos.js) -
 *             applied to the brightest channel so the colour keeps its hue (a neon tube stays its colour)
 *   u_lens = (-, saturation, contrast, -)
 *   u_shadowTint / u_highTint = split toning (added in display space)
 *   u_lift = colour of the lifted blacks
 *   u_halo = HALATION (looks.js): (strength, scene radiance where it starts, mip level of the halo, 0), u_haloTint
 */
export const FINAL_FS = `
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform sampler2D u_lut;      // 32^3 grading LUT as 32 tiles of 32 x 32 side by side (atmos.js buildLut)
uniform float u_lutMix;
uniform vec4 u_tone;
uniform vec4 u_curve;
uniform vec4 u_varnish;   // the sheet over the picture: (scratches, smudges, reflection, -), 0 = off
uniform vec4 u_lens;
uniform vec3 u_shadowTint;
uniform vec3 u_highTint;
uniform vec3 u_lift;
uniform vec4 u_halo;
uniform vec3 u_haloTint;
in vec2 v_uv;
out vec4 o_color;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
// Lottes' curve: x^a / (x^(a d) b + c), through (0.18, mid) and (white, 1); a > 1 is a toe (deep blacks), d < 1 a
// long shoulder (the highlights roll off instead of clipping flat); b and c come from the CPU
float filmic(float x, vec4 k) {
  x = max(x, 0.0);
  return clamp(pow(x, k.x) / (pow(x, k.x * k.y) * k.z + k.w), 0.0, 1.0);
}
// THE VARNISH: a sheet of material in front of the lens, fixed to the frame. Its hairline scratches and the smudges
// on it scatter only the light that strong lights throw on it (the bloom round them): away from the neon it is
// invisible. And it reflects, faintly, the street's own glow (mirrored), more towards the frame's edges.
float vhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(vhash(i), vhash(i + vec2(1.0, 0.0)), f.x), mix(vhash(i + vec2(0.0, 1.0)), vhash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float scratch(vec2 px, float cell, float seed) {      // a short straight hairline in some cells of a grid
  vec2 c = floor(px / cell), q = px - (c + 0.5) * cell;
  if (vhash(c + seed) > 0.3) return 0.0;
  float a = vhash(c + seed + 7.3) * 3.14159;
  vec2 d = vec2(cos(a), sin(a));
  float along = dot(q, d), across = dot(q, vec2(-d.y, d.x)) - (vhash(c + seed + 3.1) - 0.5) * cell * 0.4;
  float len = cell * (0.18 + 0.24 * vhash(c + seed + 5.7));
  return exp(-across * across * 1.8) * smoothstep(len, len * 0.4, abs(along)) * (0.4 + vhash(c + seed + 9.1));
}
vec3 varnish(vec3 bl) {
  vec2 px = gl_FragCoord.xy;
  float s = scratch(px, 46.0, 1.0) + 0.8 * scratch(px + 17.0, 83.0, 4.0) + 0.6 * scratch(px.yx + 5.0, 61.0, 9.0);
  float sm = smoothstep(0.55, 0.9, vnoise(px / 230.0 + 3.0)) * (0.55 + 0.45 * vnoise(px / 31.0));
  vec2 m = (vec2(1.0 - v_uv.x, v_uv.y) - 0.5) * 0.9 + 0.5;
  vec3 rf = textureLod(u_bloom, m, 0.0).rgb * vec3(0.8, 0.9, 1.1);
  float rim = smoothstep(0.2, 0.75, length((v_uv - 0.5) * vec2(1.0, 0.6)));
  return bl * (s * u_varnish.x + sm * u_varnish.y) + rf * u_varnish.z * (0.3 + rim);
}
vec3 tonemap(vec3 col) {
  if (u_tone.z < 0.5) return aces(col);
  float peak = max(max(col.r, col.g), max(col.b, 1e-5));
  vec3 hue = col * (filmic(peak, u_curve) / peak);                        // the brightest channel on the curve
  vec3 per = vec3(filmic(col.r, u_curve), filmic(col.g, u_curve), filmic(col.b, u_curve));
  // near white the light washes out a little (film): mix in the per-channel curve where the picture is brightest
  float top = smoothstep(0.55, 1.0, max(max(hue.r, hue.g), hue.b));
  return mix(hue, per, top * u_tone.w);
}
void main() {
  vec3 col = textureLod(u_scene, v_uv, 0.0).rgb;
  vec3 bl = textureLod(u_bloom, v_uv, 0.0).rgb * u_tone.y;
  col += bl;
  if (u_varnish.x + u_varnish.y + u_varnish.z > 0.0) col += varnish(bl);
  col *= u_tone.x;
  if (u_halo.x > 0.0) {
    // halation: a tight warm halo around the strong lights only (film: light bounced back through the emulsion)
    vec3 h = textureLod(u_scene, v_uv, u_halo.z).rgb;
    col += u_haloTint * (max(max(h.r, h.g), h.b) - u_halo.y > 0.0 ? (max(max(h.r, h.g), h.b) - u_halo.y) * u_halo.x * u_tone.x : 0.0);
  }
  col = tonemap(col);
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = max(mix(vec3(l), col, u_lens.y), 0.0);
  col = pow(col, vec3(1.0 / 2.2));
  col = (col - 0.5) * u_lens.z + 0.5;
  float lg = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
  col += u_shadowTint * (1.0 - lg) * (1.0 - lg) + u_highTint * lg * lg;
  col = max(col, 0.0);
  if (u_lutMix > 0.0) {
    vec3 c = clamp(col, 0.0, 1.0) * 31.0;
    float b0 = floor(c.b), b1 = min(b0 + 1.0, 31.0), fb = c.b - b0;
    vec2 uv = (c.rg + 0.5) / vec2(1024.0, 32.0);
    vec3 l0 = textureLod(u_lut, uv + vec2(b0 * 32.0 / 1024.0, 0.0), 0.0).rgb;
    vec3 l1 = textureLod(u_lut, uv + vec2(b1 * 32.0 / 1024.0, 0.0), 0.0).rgb;
    col = mix(col, mix(l0, l1, fb), u_lutMix);
  }
  col += u_lift * (1.0 - col);
  o_color = vec4(col, 1.0);
}`;

/**
 * The CINE LENS output pass (lens.js): every screen pixel is mapped through fit + barrel, roll and the pitch
 * homography to the graded internal picture, sampled with a Catmull-Rom filter (9 bilinear taps; it keeps the pixel
 * art as crisp as a plain copy - at an unturned lens the taps land on texel centres and copy exactly), then
 * chromatic aberration (radial, in screen space), vignette and grain.
 * Uniforms: u_lq = (output half width, half height in frame units, fit, k2)
 *           u_lr = (cos roll, sin roll, cos pitch, sin pitch)
 *           u_ls = (shiftY of the output view, shiftY of the internal view, CAM_D, 1 = lens on)
 *           u_li = (1 / internal width, 1 / internal height in frame units, internal width, height in px)
 *           u_fin = (vignette, grain, chroma in internal px at the corners, noise seed)
 *           u_ly = (cos yaw, sin yaw, -, -)  (yaw: the turn about the vertical axis, lens.js; (1, 0) = none)
 *           u_heat = heat haze round one screen point (engine.post.heat, game/weapon.js: the muzzle flash):
 *                    (output uv x, y, radius in screen heights, strength in internal uv; 0 = off), u_heatT = time
 */
export const LENS_FS = `
uniform sampler2D u_src;
uniform vec4 u_heat;
uniform float u_heatT;
uniform vec4 u_ly;
uniform vec4 u_lq;
uniform vec4 u_lr;
uniform vec4 u_ls;
uniform vec4 u_li;
uniform vec4 u_fin;
uniform float u_lens2;   // 1 = film-like grain: strongest in the mid tones, little in the blacks and the highlights
in vec2 v_uv;
out vec4 o_color;
float hash(vec2 p, float s) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + s);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 lensUV(vec2 uv) {
  vec2 q = (uv - 0.5) * 2.0 * u_lq.xy;
  q *= u_lq.z * (1.0 + u_lq.w * dot(q, q));
  q = vec2(u_lr.x * q.x - u_lr.y * q.y, u_lr.y * q.x + u_lr.x * q.y);
  float dy0 = q.y + u_ls.x;
  float dy = dy0 * u_lr.z + u_ls.z * u_lr.w, dz1 = -dy0 * u_lr.w + u_ls.z * u_lr.z;
  float dx = q.x * u_ly.x + dz1 * u_ly.y, dz = -q.x * u_ly.y + dz1 * u_ly.x;
  vec2 P = u_ls.z * vec2(dx, dy) / max(dz, 1e-3);
  return vec2(P.x, P.y - u_ls.y) * u_li.xy + 0.5;
}
vec3 catmullRom(vec2 uv) {
  vec2 ts = u_li.zw;
  vec2 sp = uv * ts;
  vec2 t1 = floor(sp - 0.5) + 0.5;
  vec2 f = sp - t1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 p0 = (t1 - 1.0) / ts, p3 = (t1 + 2.0) / ts, p12 = (t1 + w2 / w12) / ts;
  vec3 c = textureLod(u_src, vec2(p0.x, p0.y), 0.0).rgb * (w0.x * w0.y)
         + textureLod(u_src, vec2(p12.x, p0.y), 0.0).rgb * (w12.x * w0.y)
         + textureLod(u_src, vec2(p3.x, p0.y), 0.0).rgb * (w3.x * w0.y)
         + textureLod(u_src, vec2(p0.x, p12.y), 0.0).rgb * (w0.x * w12.y)
         + textureLod(u_src, vec2(p12.x, p12.y), 0.0).rgb * (w12.x * w12.y)
         + textureLod(u_src, vec2(p3.x, p12.y), 0.0).rgb * (w3.x * w12.y)
         + textureLod(u_src, vec2(p0.x, p3.y), 0.0).rgb * (w0.x * w3.y)
         + textureLod(u_src, vec2(p12.x, p3.y), 0.0).rgb * (w12.x * w3.y)
         + textureLod(u_src, vec2(p3.x, p3.y), 0.0).rgb * (w3.x * w3.y);
  return max(c, 0.0);
}
void main() {
  vec2 d = v_uv - 0.5;
  float rr = dot(d, d) * 2.0;                                  // 0 at the centre, 1 in the corners
  vec2 uv = u_ls.w > 0.5 ? lensUV(v_uv) : (v_uv - 0.5) * 2.0 * u_lq.xy * u_li.xy + 0.5;
  if (u_heat.w > 0.0) {                                        // heat haze: rising ripples round one point
    vec2 hd = (v_uv - u_heat.xy) * vec2(u_lq.x / u_lq.y, 1.0);
    float hf = 1.0 - smoothstep(0.0, u_heat.z, length(hd));
    float ph = v_uv.y * 150.0 - u_heatT * 21.0;
    uv += u_heat.w * hf * hf * vec2(sin(ph + v_uv.x * 47.0), 0.55 * sin(ph * 1.37 + v_uv.x * 29.0 + 1.7));
  }
  vec3 col = catmullRom(uv);
  // lateral chromatic aberration: red and blue split radially, in screen directions (the difference of two
  // bilinear taps, so the centre stays exactly as crisp as the Catmull-Rom tap)
  vec2 off = d * rr * 1.414 * u_fin.z / u_li.zw;
  if (dot(off, off) * dot(u_li.zw, u_li.zw) > 0.01) {
    vec3 c0 = textureLod(u_src, uv, 0.0).rgb;
    col.r += textureLod(u_src, uv + off, 0.0).r - c0.r;
    col.b += textureLod(u_src, uv - off, 0.0).b - c0.b;
  }
  col = max(col, 0.0);
  col *= pow(1.0 - u_fin.x * smoothstep(0.2, 1.05, rr), 1.0 / 2.2);
  float lg = clamp(dot(col, vec3(0.299, 0.587, 0.114)), 0.0, 1.0);
  float n = hash(gl_FragCoord.xy, u_fin.w) + hash(gl_FragCoord.xy + 31.7, u_fin.w + 0.37) - 1.0;   // triangular
  col += n * (u_fin.y * (1.0 - 0.55 * lg) * mix(1.0, 0.45 + 2.2 * lg * (1.0 - lg), u_lens2) + 1.0 / 255.0);
  o_color = vec4(col, 1.0);
}`;

/** Debug: show an HDR texture with the plain curve. u_show = (gain, 1 = show alpha as blur radius, 0, 0). */
export const SHOW_FS = `
uniform sampler2D u_src;
uniform vec4 u_show;
in vec2 v_uv;
out vec4 o_color;
${FRAME_GLSL}
${COC_GLSL}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec4 s = textureLod(u_src, v_uv, 0.0);
  vec3 c = pow(aces(s.rgb * u_show.x), vec3(1.0 / 2.2));
  if (u_show.y > 0.5) {
    float k = cocRef(s.a);
    c = vec3(max(-k, 0.0) * 0.12, 0.0, max(k, 0.0) * 0.3) + 0.25 * c;
  }
  o_color = vec4(c, 1.0);
}`;
