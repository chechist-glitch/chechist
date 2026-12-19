// AZAHAR destruction - THE FIREBALL as a 3D FLUID on the GPU (fifth round, after the owner: «más espectacular la
// explosión del principio, de cómo se infla la bola de fuego»). A small grid of its own round each blast (4 px cells,
// 56 x 64 x 24: from the road to the facade), simulated at 90 steps a second: velocity, SOOT, HEAT and FUEL; the fuel
// burns into heat and soot, heat rises (buoyancy), curl-noise turbulence and vorticity confinement make the surface
// BOIL into lobes, the pressure projection makes it roll outwards and up (a ring when it lifts off), the push of the
// blast inflates it fast and the drag brakes it. Its core is the shared solver of src/destruct/smoke.js (advection,
// MacCormack, divergence, Jacobi, projection: copied, not imported, that file is not edited); the sources, forces and
// above all the DRAWING are its own.
//
// DRAWN AS PIXEL ART: one flat slice per depth layer of the grid (lonchas), each pixel (2 world px) takes ONE of a few
// palette tones - white, yellow, orange, red, dark red for the burning gas by its temperature; charcoal and black soot
// eating into it where it cools - and a hard coverage (ordered dithering on the thin edge, no soft alpha). Smoke is lit
// by the point lights (the fireball's own light from inside and below). Fire is HDR (it glows, blooms, lights).
//
//   const fb = createFireballs(engine, forces);    // null where the GPU cannot (float targets)
//   fb.blast({ x, y, z, kind })                      // kind: KINDS key (gasolina, gas, seco, anillo, soplete, rodante ...)
//   fb.update(dt)                                    // fixed steps of 1/90 s

import { FRAME_GLSL, NOISE_GLSL } from '../../engine/shaders/common.js';
import { FOG_GLSL, PLIGHTS_GLSL } from '../../engine/shaders/atmos.js';
import { FULLSCREEN_VS } from '../../engine/glx.js';

const MAX_EMIT = 12, STEP = 1 / 90;
const GRIDQ = { cell: 4, nx: 56, ny: 64, nz: 24, iters: 14 };

/** The kinds: how the gas is put in (fuel, heat, soot per second, radius, push out, push up, for how long, a
 *  stretch of the cloud), how it burns, rises and boils, and its palette. */
export const KINDS = {
  // petrol: a wide, orange ball, lots of black smoke, a small mushroom
  gasolina: { fuel: 260, heat: 60, soot: 40, r: 26, push: 380, up: 60, dur: 0.12, stretch: [1.7, 0.8, 1.2], burn: 3.0, heatK: 4.0, sootK: 2.4,
    buoy: 30, vort: 4.5, turb: 160, keep: [0.93, 0.3, 0.45], tongues: 5, palette: 0 },
  // gas: a fast, thin front that sweeps along the street close to the ground, burns out quickly, little smoke
  gas: { fuel: 300, heat: 120, soot: 4, r: 18, push: 700, up: 10, dur: 0.1, stretch: [3.2, 0.5, 1.6], burn: 7.0, heatK: 5.0, sootK: 0.25,
    buoy: 22, vort: 3.0, turb: 120, keep: [0.75, 0.3, 0.3], tongues: 3, palette: 0 },
  // dry high explosive: a white flash, a short hot core, almost no fire (the dust and the debris do the rest)
  seco: { fuel: 40, heat: 260, soot: 25, r: 18, push: 600, up: 20, dur: 0.06, stretch: [1, 1, 1], burn: 9, heatK: 3, sootK: 1.2,
    buoy: 12, vort: 3.5, turb: 140, keep: [0.85, 0.18, 0.3], tongues: 0, palette: 0, dust: 3 },
  // a car's tank: a ball that lifts off and rolls into a RING of smoke, leaving a stem
  anillo: { fuel: 200, heat: 80, soot: 30, r: 20, push: 300, up: 260, dur: 0.14, stretch: [1.1, 0.9, 1.1], burn: 3.2, heatK: 4.5, sootK: 2.0,
    buoy: 55, vort: 6.0, turb: 90, keep: [0.94, 0.5, 0.45], tongues: 2, palette: 0 },
  // from inside a shop: a blowtorch out of the window, towards the street
  soplete: { fuel: 240, heat: 80, soot: 22, r: 14, push: 120, up: 20, dur: 0.35, stretch: [1, 0.8, 1], burn: 3.5, heatK: 4.0, sootK: 1.6,
    buoy: 28, vort: 4.0, turb: 140, keep: [0.92, 0.45, 0.45], tongues: 0, palette: 0, jet: [0.25, 0.05, -1], jetSpeed: 900 },
  // a rolling ball that crawls along the ground and climbs the facade
  rodante: { fuel: 220, heat: 60, soot: 26, r: 18, push: 220, up: 0, dur: 0.2, stretch: [1.4, 0.6, 1.2], burn: 2.6, heatK: 3.6, sootK: 1.8,
    buoy: 14, vort: 5.0, turb: 150, keep: [0.93, 0.5, 0.5], tongues: 3, palette: 0, jet: [0.15, 0, 1], jetSpeed: 380 },
  // cyberpunk plasma: violet and cyan gas, a hard bright core, little soot that glows magenta as it dies
  plasma: { fuel: 200, heat: 140, soot: 6, r: 20, push: 420, up: 40, dur: 0.1, stretch: [1, 1, 1], burn: 5.0, heatK: 5, sootK: 0.6,
    buoy: 16, vort: 7.0, turb: 220, keep: [0.85, 0.4, 0.4], tongues: 6, palette: 1 },
  // a chain: three blasts along the street (the lab fires them 0.35 s apart), each ball pushing the others' gas
  cadena: { fuel: 170, heat: 55, soot: 26, r: 15, push: 360, up: 50, dur: 0.1, stretch: [1.2, 0.9, 1.1], burn: 3.4, heatK: 4.0, sootK: 2.0,
    buoy: 28, vort: 4.5, turb: 150, keep: [0.92, 0.36, 0.45], tongues: 3, palette: 0 },
  // a small grenade
  granada: { fuel: 90, heat: 40, soot: 14, r: 11, push: 300, up: 40, dur: 0.08, stretch: [1, 1, 1], burn: 4.0, heatK: 4.0, sootK: 1.8,
    buoy: 26, vort: 4.0, turb: 140, keep: [0.9, 0.42, 0.4], tongues: 2, palette: 0 },
  // a huge one that covers the street (bigger cells: the same grid covers twice the space)
  enorme: { fuel: 360, heat: 90, soot: 45, r: 30, push: 520, up: 80, dur: 0.18, stretch: [1.5, 1, 1.2], burn: 2.6, heatK: 4.0, sootK: 2.4,
    buoy: 34, vort: 5.0, turb: 170, keep: [0.94, 0.45, 0.45], tongues: 8, palette: 0, cell: 8 },
};

// ---- the shared solver (copied from src/destruct/smoke.js)
const GRID_GLSL = `
uniform vec3 u_n;        // nx, ny, nz
uniform vec2 u_atlas;    // atlas size in texels (nx * nz, ny)
uniform float u_cell;    // world px per cell
uniform float u_dt;
ivec3 cellOf() { ivec2 f = ivec2(gl_FragCoord.xy); int nx = int(u_n.x); return ivec3(f.x % nx, f.y, f.x / nx); }
vec4 F(sampler2D t, ivec3 c) {
  c = clamp(c, ivec3(0), ivec3(u_n) - 1);
  return texelFetch(t, ivec2(c.z * int(u_n.x) + c.x, c.y), 0);
}
// trilinear sample at p (cell units, cell centres at i + 0.5); bilinear inside a slice, linear across slices
vec4 S(sampler2D t, vec3 p) {
  p = clamp(p, vec3(0.5), u_n - 0.5);
  float kz = p.z - 0.5, k0 = floor(kz), f = kz - k0, k1 = min(k0 + 1.0, u_n.z - 1.0);
  return mix(texture(t, vec2(k0 * u_n.x + p.x, p.y) / u_atlas), texture(t, vec2(k1 * u_n.x + p.x, p.y) / u_atlas), f);
}
`;

const ADVECT_FS = `
uniform sampler2D u_vel;
uniform sampler2D u_src;
uniform vec4 u_keep;     // what is left after one second, per channel
out vec4 o;
${GRID_GLSL}
void main() {
  ivec3 c = cellOf();
  vec3 p = vec3(c) + 0.5;
  vec3 v = F(u_vel, c).xyz / u_cell;
  o = S(u_src, p - v * u_dt) * pow(u_keep, vec4(u_dt));
}`;

const MACCORMACK_FS = `
uniform sampler2D u_vel;
uniform sampler2D u_src;     // before
uniform sampler2D u_fwd;     // advected forward
uniform vec4 u_keep;
out vec4 o;
${GRID_GLSL}
void main() {
  ivec3 c = cellOf();
  vec3 p = vec3(c) + 0.5;
  vec3 v = F(u_vel, c).xyz / u_cell * u_dt;
  vec4 fw = F(u_fwd, c);
  vec4 back = S(u_fwd, p + v);
  vec4 r = fw + 0.5 * (F(u_src, c) - back);
  // never beyond the cells the forward step read from
  vec3 b = clamp(p - v, vec3(0.5), u_n - 0.5) - 0.5;
  ivec3 i0 = ivec3(floor(b));
  vec4 lo = vec4(1e9), hi = vec4(-1e9);
  for (int k = 0; k < 8; k++) {
    vec4 x = F(u_src, i0 + ivec3(k & 1, (k >> 1) & 1, k >> 2));
    lo = min(lo, x); hi = max(hi, x);
  }
  o = clamp(r, lo, hi) * pow(u_keep, vec4(u_dt));
}`;

const DIV_FS = `
uniform sampler2D u_vel;
out vec4 o;
${GRID_GLSL}
void main() {
  ivec3 c = cellOf();
  float dv = F(u_vel, c + ivec3(1, 0, 0)).x - F(u_vel, c - ivec3(1, 0, 0)).x
           + F(u_vel, c + ivec3(0, 1, 0)).y - F(u_vel, c - ivec3(0, 1, 0)).y
           + F(u_vel, c + ivec3(0, 0, 1)).z - F(u_vel, c - ivec3(0, 0, 1)).z;
  o = vec4(0.5 * dv / u_cell, 0.0, 0.0, 0.0);
}`;

const JACOBI_FS = `
uniform sampler2D u_p;
uniform sampler2D u_div;
out vec4 o;
${GRID_GLSL}
void main() {
  ivec3 c = cellOf();
  float s = F(u_p, c + ivec3(1, 0, 0)).r + F(u_p, c - ivec3(1, 0, 0)).r + F(u_p, c + ivec3(0, 1, 0)).r
          + F(u_p, c - ivec3(0, 1, 0)).r + F(u_p, c + ivec3(0, 0, 1)).r + F(u_p, c - ivec3(0, 0, 1)).r;
  // the top is open: pressure 0 there
  if (float(c.y) >= u_n.y - 1.0) { o = vec4(0.0); return; }
  o = vec4((s - F(u_div, c).r) / 6.0, 0.0, 0.0, 0.0);
}`;

const PROJECT_FS = `
uniform sampler2D u_vel;
uniform sampler2D u_p;
out vec4 o;
${GRID_GLSL}
void main() {
  ivec3 c = cellOf();
  vec3 g = vec3(F(u_p, c + ivec3(1, 0, 0)).r - F(u_p, c - ivec3(1, 0, 0)).r,
                F(u_p, c + ivec3(0, 1, 0)).r - F(u_p, c - ivec3(0, 1, 0)).r,
                F(u_p, c + ivec3(0, 0, 1)).r - F(u_p, c - ivec3(0, 0, 1)).r);
  o = vec4(F(u_vel, c).xyz - 0.5 * g * u_cell, 0.0);
}`;

const SLICE_VS = `
uniform vec4 u_dom;     // x0, y0, width, height (world px)
uniform vec4 u_domZ;    // z of the near face, depth of a slice, slices, 0
out vec3 v_P;
out vec2 v_uv;
flat out float v_k;
${FRAME_GLSL}
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  float k = u_domZ.z - 1.0 - float(gl_InstanceID);                    // far slices first
  vec3 P = vec3(u_dom.xy + corner * u_dom.zw, u_domZ.x + (k + 0.5) * u_domZ.y);
  gl_Position = vec4(frameFromWorld(P) * u_view.zw, 0.0, 1.0);
  v_P = P; v_uv = corner; v_k = k;
}`;

const EMIT_FS = `
uniform sampler2D u_dens;
uniform vec4 u_ePos[${MAX_EMIT}];    // cell coords, radius (cells)
uniform vec4 u_eRate[${MAX_EMIT}];   // soot, heat, fuel per second, 0
uniform vec4 u_eStr[${MAX_EMIT}];    // stretch of the source (x, y, z), 0
uniform int u_eN;
uniform vec4 u_burn;                 // burn rate, heat per fuel, soot per fuel, wall slice
out vec4 o;
${GRID_GLSL}
void main() {
  ivec3 c = cellOf();
  vec3 p = vec3(c) + 0.5;
  vec4 d = F(u_dens, c);
  float b = min(d.b, d.b * u_burn.x * u_dt);
  d.b -= b; d.g += b * u_burn.y; d.r += b * u_burn.z;
  for (int i = 0; i < u_eN; i++) {
    vec3 r = (p - u_ePos[i].xyz) / u_eStr[i].xyz;
    float w = 1.0 - smoothstep(u_ePos[i].w * 0.4, u_ePos[i].w, length(r));
    d.rgb += u_eRate[i].rgb * w * u_dt;
  }
  if (float(c.y) > u_n.y - 4.0) d *= 1.0 - 0.8 * u_dt * (float(c.y) - u_n.y + 4.0);
  if (float(c.z) > u_burn.w) d *= 0.0;               // behind the facade wall
  o = clamp(d, 0.0, 60.0);
}`;

const FORCES_FS = `
uniform sampler2D u_vel;
uniform sampler2D u_dens;
uniform vec4 u_ePos[${MAX_EMIT}];
uniform vec4 u_ePush[${MAX_EMIT}];   // radial push, upward push, 0, 0 (world px / s)
uniform vec4 u_eDir[${MAX_EMIT}];    // a jet: direction, speed
uniform int u_eN;
uniform vec4 u_force;   // buoyancy of heat, soot weight, turbulence, wind (world px / s)
uniform float u_vort;
uniform float u_time;
uniform float u_wallK;
uniform vec4 u_wave;    // a shock front: centre (cells), radius (cells)
uniform float u_waveK;  // its push (world px / s)
out vec4 o;
${GRID_GLSL}
float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float wz(ivec3 c) {
  return 0.5 * (F(u_vel, c + ivec3(1, 0, 0)).y - F(u_vel, c - ivec3(1, 0, 0)).y - F(u_vel, c + ivec3(0, 1, 0)).x + F(u_vel, c - ivec3(0, 1, 0)).x) / u_cell;
}
vec3 curl(vec3 p) {
  const float e = 0.35;
  vec3 dx = vec3(e, 0, 0), dy = vec3(0, e, 0), dz = vec3(0, 0, e);
  vec3 o1 = vec3(31.4, 7.1, 0.0), o2 = vec3(-11.7, 19.3, 5.0);
  float a = (n3(p + dy + o2) - n3(p - dy + o2)) - (n3(p + dz + o1) - n3(p - dz + o1));
  float b = (n3(p + dz) - n3(p - dz)) - (n3(p + dx + o2) - n3(p - dx + o2));
  float c = (n3(p + dx + o1) - n3(p - dx + o1)) - (n3(p + dy) - n3(p - dy));
  return vec3(a, b, c) / (2.0 * e);
}
void main() {
  ivec3 c = cellOf();
  vec3 p = vec3(c) + 0.5;
  vec3 v = F(u_vel, c).xyz;
  vec4 d = F(u_dens, c);
  float hot = clamp(d.g * 0.08, 0.0, 1.0), stuff = clamp(d.r * 0.5 + d.g * 0.1 + d.b * 0.2, 0.0, 1.0);
  v.y += (u_force.x * min(d.g, 20.0) - u_force.y * min(d.r, 4.0)) * u_dt;
  v.x += u_force.w * u_dt * 2.0 * stuff;
  // the boiling surface: curl noise, strongest where it burns
  vec3 q = p * vec3(0.21, 0.19, 0.21) + vec3(0.0, -u_time * 0.9, u_time * 0.3);
  v += curl(q) * u_force.z * (0.35 + 0.65 * hot) * stuff * u_dt;
  float w0 = wz(c);
  vec2 gw = vec2(abs(wz(c + ivec3(1, 0, 0))) - abs(wz(c - ivec3(1, 0, 0))), abs(wz(c + ivec3(0, 1, 0))) - abs(wz(c - ivec3(0, 1, 0))));
  float gl = length(gw);
  if (gl > 1e-4) v.xy += u_vort * u_cell * vec2(gw.y, -gw.x) / gl * w0 * (0.3 + 0.7 * stuff) * u_dt;
  for (int i = 0; i < u_eN; i++) {
    vec3 r = p - u_ePos[i].xyz;
    float dd = length(r), w = 1.0 - smoothstep(u_ePos[i].w * 0.3, u_ePos[i].w * 1.4, dd);
    v += (r / max(dd, 0.5) * u_ePush[i].x + vec3(0.0, u_ePush[i].y, 0.0) + u_eDir[i].xyz * u_eDir[i].w) * w * u_dt * 7.0;
  }
  // the shock front pushes the gas it crosses
  float e = abs(distance(p, u_wave.xyz) - u_wave.w);
  if (u_waveK > 0.0 && e < 2.5) v += normalize(p - u_wave.xyz + 1e-3) * u_waveK * (1.0 - e / 2.5) * u_dt * 4.0;
  if (c.y == 0) v.y = max(v.y, 0.0);
  if (float(c.z) >= u_wallK) { v.z = min(v.z, 0.0); v.y += abs(v.z) * 0.5 * u_dt * 10.0; }   // the facade: it climbs it
  float s = length(v);
  if (s > 1100.0) v *= 1100.0 / s;
  o = vec4(v, 0.0);
}`;

const PIXEL_FS = `
uniform sampler2D u_dens;
uniform sampler2D u_g3;
uniform vec3 u_sky;
uniform vec3 u_ground;
uniform vec4 u_dom;      // x0, y0, width, height (world px)
uniform float u_pix;     // world px per pixel of the drawing
uniform float u_glowK;   // the fire's own glow (divided back from the duck)
uniform int u_pal;       // 0 fire, 1 plasma
in vec3 v_P;
in vec2 v_uv;
flat in float v_k;
out vec4 o_color;
${FRAME_GLSL}
${FOG_GLSL}
${PLIGHTS_GLSL}
uniform vec3 u_n;
uniform vec2 u_atlas;
const float BAYER[16] = float[16](0.03, 0.53, 0.16, 0.66, 0.78, 0.28, 0.91, 0.41, 0.22, 0.72, 0.09, 0.59, 0.97, 0.47, 0.84, 0.34);
vec4 sl(vec2 q) {
  q = clamp(q, vec2(0.5), u_n.xy - 0.5);
  return texture(u_dens, vec2(v_k * u_n.x + q.x, q.y) / u_atlas);
}
vec3 litBy(vec3 P, vec3 N) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < u_plN; i++) {
    vec3 d = u_plPos[i].xyz - P;
    float d2 = dot(d, d), r2 = u_plPos[i].w * u_plPos[i].w;
    if (d2 >= r2) continue;
    float win = 1.0 - d2 / r2;
    float att = win * win / (1.0 + d2 / (u_plCol[i].w * u_plCol[i].w));
    vec3 L = d * inversesqrt(max(d2, 1e-4));
    sum += u_plCol[i].rgb * att * (0.25 + 0.75 * max(dot(N, L), 0.0));
  }
  return sum;
}
void main() {
  ivec2 px = ivec2(floor(v_P.xy / u_pix));
  vec2 wp = (vec2(px) + 0.5) * u_pix;
  vec2 q = (wp - u_dom.xy) / u_dom.zw * u_n.xy;
  vec4 d = sl(q);
  float soot = d.r, heat = d.g, fuel = d.b;
  float rho = soot * 1.1 + heat * 0.16 + fuel * 0.8;
  float th = BAYER[(px.y & 3) * 4 + (px.x & 3)];
  // hard coverage: in or out, with ordered dithering only on the thin edge
  if (rho < 0.14 + 0.16 * th) discard;
  float zs = textureLod(u_g3, gl_FragCoord.xy * u_res.zw, 0.0).r;
  if (zs < v_P.z - 2.0) discard;
  // how hot (burning gas) against how sooty (black eating in where it cools)
  float t = heat + fuel * 18.0;
  float black = soot / (soot + heat * 0.18 + fuel * 2.0 + 0.2);
  vec3 col;
  bool fire = t > 3.5 && black < 0.62 + 0.25 * th;
  if (fire) {
    // fire: posterized tones by temperature (one tone per pixel; the dither picks between neighbours)
    float k = clamp(t / 38.0 + (th - 0.5) * 0.12, 0.0, 1.0);
    vec3 c0, c1, c2, c3, c4;
    if (u_pal == 1) { c0 = vec3(0.35, 0.05, 0.5); c1 = vec3(0.7, 0.1, 0.9); c2 = vec3(1.0, 0.3, 0.95); c3 = vec3(0.4, 0.95, 1.0); c4 = vec3(0.95, 1.0, 1.0); }
    else { c0 = vec3(0.42, 0.06, 0.03); c1 = vec3(0.85, 0.2, 0.05); c2 = vec3(1.0, 0.5, 0.1); c3 = vec3(1.0, 0.8, 0.3); c4 = vec3(1.0, 0.97, 0.85); }
    col = k > 0.8 ? c4 : k > 0.55 ? c3 : k > 0.33 ? c2 : k > 0.16 ? c1 : c0;
    col *= (1.0 + 5.0 * k * k) * u_glowK;
  } else {
    // soot: charcoal and black, lit by the lights round it (the fireball's, from inside and below) and the ambient
    vec2 gr = vec2(sl(q + vec2(1.0, 0.0)).r - sl(q - vec2(1.0, 0.0)).r, sl(q + vec2(0.0, 1.0)).r - sl(q - vec2(0.0, 1.0)).r);
    vec3 N = normalize(vec3(-gr, -0.7));
    vec3 light = mix(u_ground, u_sky, 0.5 + 0.5 * N.y) * 1.5 + litBy(v_P, N) * 0.6;
    float tone = black > 0.85 + 0.1 * th ? 0.07 : black > 0.7 ? 0.12 : 0.18;
    col = vec3(tone, tone * 0.95, tone * 0.92) * light + (u_pal == 1 ? vec3(0.5, 0.05, 0.4) : vec3(0.6, 0.12, 0.03)) * clamp(heat * 0.08, 0.0, 0.5) * u_glowK;
  }
  float tr = fogTransmittance(v_P);
  col = col * tr + u_fogColor * (1.0 - tr) * 0.6;
  o_color = vec4(col, 1.0);
}`;

export function createFireballs(engine, forces) {
  const gl = engine.gl, glx = engine.glx, r = engine.renderer;
  if (!gl || !glx || !r || !r.forwardHooks || !gl.getExtension('EXT_color_buffer_float')) return null;
  const P = {};
  const prog = (name, vs, fs) => P[name] || (P[name] = glx.program('bola-' + name, vs, fs));
  const balls = [];
  let time = 0, acc = 0;

  function makeGrid(K) {
    const cell = K.cell || GRIDQ.cell, { nx, ny, nz } = GRIDQ;
    const tgt = (n) => { const t = glx.createTarget('bola-' + n, [{ format: 'rgba16f', filter: 'linear' }]); t.resize(nx * nz, ny); return t; };
    const g = { cell, nx, ny, nz, vel: [tgt('v0'), tgt('v1')], dens: [tgt('d0'), tgt('d1')], mc: tgt('mc'), prs: [tgt('p0'), tgt('p1')], div: tgt('div') };
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    for (const t of [...g.vel, ...g.dens, ...g.prs, g.div, g.mc]) { glx.bindTarget(t); gl.clear(gl.COLOR_BUFFER_BIT); }
    return g;
  }

  /** A blast: { x, y, z, kind, wallZ (the facade, default 36), scale }. Returns the ball ({ x, y, z, t, ... }). */
  function blast(e) {
    const K0 = { ...KINDS[e.kind || 'gasolina'], ...(e.tune || {}) }, S = e.scale || 1.9;
    // (the kinds are written small; the lab's hero shot wants a ball half the frame tall)
    const K = { ...K0, r: K0.r * S, fuel: K0.fuel * S * S, heat: K0.heat * S * S, soot: K0.soot * S * S, push: K0.push * Math.sqrt(S), up: K0.up * Math.sqrt(S) };
    if (balls.length >= 3) { const old = balls.shift(); for (const t of [...old.g.vel, ...old.g.dens, ...old.g.prs, old.g.div, old.g.mc]) t.dispose && t.dispose(); }
    const g = makeGrid(K);
    const b = { K, g, x: e.x, y: e.y, z: e.z, t: 0, emit: [], wave: e.wave || null };
    g.x0 = e.x - g.nx * g.cell / 2; g.y0 = e.y - 6; g.zN = e.z - g.nz * g.cell * 0.55;
    g.wallK = Math.min(g.nz + 1, ((e.wallZ === undefined ? 36 : e.wallZ) - g.zN) / g.cell);
    const rnd = (() => { let s = (e.seed || 7) >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })();
    // the main charge
    b.emit.push({ x: e.x, y: e.y + K.r * 0.6, z: e.z, r: K.r, soot: K.soot, heat: K.heat, fuel: K.fuel, push: K.push, up: K.up, dur: K.dur, str: K.stretch, dir: K.jet ? [...K.jet, K.jetSpeed] : [0, 0, 0, 0] });
    // secondary tongues of fire: smaller charges a little out, pushing outwards, a moment later
    for (let i = 0; i < (K.tongues || 0); i++) {
      const a = rnd() * Math.PI * 2, el = (rnd() - 0.3) * 1.2, d = K.r * (0.8 + 0.6 * rnd());
      const dx = Math.cos(a) * Math.cos(el), dy = Math.sin(el), dz = Math.sin(a) * Math.cos(el) * 0.8;
      b.emit.push({ x: e.x + dx * d, y: e.y + K.r * 0.6 + dy * d, z: e.z + dz * d, r: K.r * 0.45, soot: K.soot * 0.3, heat: K.heat * 0.4, fuel: K.fuel * 0.35,
        push: K.push * 0.6, up: K.up * 0.5, dur: 0.08 + 0.1 * rnd(), delay: 0.05 + 0.12 * rnd(), str: [1, 1, 1], dir: [dx, dy, dz, K.push * 0.8] });
    }
    balls.push(b);
    return b;
  }

  function setGrid(p, g) { p.f3('u_n', g.nx, g.ny, g.nz); p.f2('u_atlas', g.nx * g.nz, g.ny); p.f1('u_cell', g.cell); p.f1('u_dt', STEP); }
  const pos = new Float32Array(MAX_EMIT * 4), rate = new Float32Array(MAX_EMIT * 4), push = new Float32Array(MAX_EMIT * 4), str = new Float32Array(MAX_EMIT * 4), dir = new Float32Array(MAX_EMIT * 4);
  function setEmitters(p, b) {
    const g = b.g;
    let n = 0;
    pos.fill(0); rate.fill(0); push.fill(0); str.fill(1); dir.fill(0);
    for (const e of b.emit) {
      if (n >= MAX_EMIT || b.t < (e.delay || 0) || b.t > (e.delay || 0) + e.dur) continue;
      pos.set([(e.x - g.x0) / g.cell, (e.y - g.y0) / g.cell, (e.z - g.zN) / g.cell, Math.max(1.2, e.r / g.cell)], n * 4);
      rate.set([e.soot, e.heat, e.fuel, 0], n * 4);
      push.set([e.push, e.up, 0, 0], n * 4);
      str.set([e.str[0], e.str[1], e.str[2], 0], n * 4);
      dir.set(e.dir, n * 4);
      n++;
    }
    p.fv('u_ePos', 4, pos); p.fv('u_eRate', 4, rate); p.fv('u_ePush', 4, push); p.fv('u_eStr', 4, str); p.fv('u_eDir', 4, dir); p.i1('u_eN', n);
  }
  function pass(out) { glx.bindTarget(out); glx.drawFullscreen(); }

  function stepBall(b) {
    const g = b.g, K = b.K;
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    let p = prog('advect', FULLSCREEN_VS, ADVECT_FS).use(); setGrid(p, g);
    p.i1('u_vel', 0); p.i1('u_src', 1);
    glx.bindTex(0, g.vel[0].tex[0]); glx.bindTex(1, g.vel[0].tex[0]); p.f4('u_keep', 0.5, 0.5, 0.5, 1); pass(g.vel[1]);
    glx.bindTex(1, g.dens[0].tex[0]); p.f4('u_keep', 1, 1, 1, 1); pass(g.dens[1]);
    p = prog('maccormack', FULLSCREEN_VS, MACCORMACK_FS).use(); setGrid(p, g);
    p.i1('u_vel', 0); p.i1('u_src', 1); p.i1('u_fwd', 2); p.f4('u_keep', K.keep[0], K.keep[1], K.keep[2], 1);
    glx.bindTex(2, g.dens[1].tex[0]); pass(g.mc);
    p = prog('emit', FULLSCREEN_VS, EMIT_FS).use(); setGrid(p, g); setEmitters(p, b);
    p.i1('u_dens', 0); p.f4('u_burn', K.burn, K.heatK, K.sootK, g.wallK);
    glx.bindTex(0, g.mc.tex[0]); pass(g.dens[0]);
    p = prog('forces', FULLSCREEN_VS, FORCES_FS).use(); setGrid(p, g); setEmitters(p, b);
    p.i1('u_vel', 0); p.i1('u_dens', 1);
    const wind = forces ? forces.windAt(b.x) : 0;
    p.f4('u_force', K.buoy, 6, K.turb, wind); p.f1('u_vort', K.vort); p.f1('u_time', time); p.f1('u_wallK', g.wallK);
    const wv = b.wave;
    if (wv && wv.k > 0.1) { p.f4('u_wave', (wv.x - g.x0) / g.cell, (wv.y - g.y0) / g.cell, (wv.z - g.zN) / g.cell, wv.r / g.cell); p.f1('u_waveK', wv.strength * wv.k * 0.15); }
    else p.f1('u_waveK', 0);
    glx.bindTex(0, g.vel[1].tex[0]); glx.bindTex(1, g.dens[0].tex[0]); pass(g.vel[0]);
    p = prog('div', FULLSCREEN_VS, DIV_FS).use(); setGrid(p, g); p.i1('u_vel', 0);
    glx.bindTex(0, g.vel[0].tex[0]); pass(g.div);
    p = prog('jacobi', FULLSCREEN_VS, JACOBI_FS).use(); setGrid(p, g); p.i1('u_p', 0); p.i1('u_div', 1);
    glx.bindTex(1, g.div.tex[0]);
    for (let i = 0; i < GRIDQ.iters; i++) { glx.bindTex(0, g.prs[i & 1].tex[0]); pass(g.prs[(i + 1) & 1]); }
    p = prog('project', FULLSCREEN_VS, PROJECT_FS).use(); setGrid(p, g); p.i1('u_vel', 0); p.i1('u_p', 1);
    glx.bindTex(0, g.vel[0].tex[0]); glx.bindTex(1, g.prs[GRIDQ.iters & 1].tex[0]); pass(g.vel[1]);
    g.vel.reverse();
  }

  function update(dt) {
    if (!balls.length) return;
    acc = Math.min(acc + dt, STEP * 6);
    while (acc >= STEP) {
      for (const b of balls) { stepBall(b); b.t += STEP; }
      acc -= STEP; time += STEP;
    }
    for (let i = balls.length - 1; i >= 0; i--) if (balls[i].t > 6) balls.splice(i, 1);
  }

  for (const [n, vs, fs] of [['advect', FULLSCREEN_VS, ADVECT_FS], ['maccormack', FULLSCREEN_VS, MACCORMACK_FS], ['emit', FULLSCREEN_VS, EMIT_FS],
    ['forces', FULLSCREEN_VS, FORCES_FS], ['div', FULLSCREEN_VS, DIV_FS], ['jacobi', FULLSCREEN_VS, JACOBI_FS],
    ['project', FULLSCREEN_VS, PROJECT_FS], ['pixel', SLICE_VS, PIXEL_FS]]) prog(n, vs, fs);

  const vao = gl.createVertexArray();
  r.forwardHooks.push((ctx) => {
    if (!balls.length) return;
    const p = prog('pixel', SLICE_VS, PIXEL_FS).use();
    glx.bindTarget(ctx.target);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    r.setFrameUniforms(p);
    ctx.setFog(p); ctx.setPLights(p);
    p.i1('u_dens', 0); p.i1('u_g3', 3);
    glx.bindTex(3, ctx.depthTex);
    const am = engine.scene.ambient, post = engine.post || {};
    const ak = post.ambient !== undefined ? post.ambient : 1;
    const duck = post.duck ? 1 - Math.min(0.95, post.duck) : 1;
    p.f3('u_sky', am.sky[0] * ak * duck, am.sky[1] * ak * duck, am.sky[2] * ak * duck); p.f3('u_ground', am.ground[0] * ak * duck, am.ground[1] * ak * duck, am.ground[2] * ak * duck);
    p.f1('u_pix', 2); p.f1('u_glowK', 1);
    gl.bindVertexArray(vao);
    for (const b of balls) {
      const g = b.g;
      p.i1('u_pal', b.K.palette || 0);
      p.f3('u_n', g.nx, g.ny, g.nz); p.f2('u_atlas', g.nx * g.nz, g.ny);
      p.f4('u_dom', g.x0, g.y0, g.nx * g.cell, g.ny * g.cell);
      p.f4('u_domZ', g.zN, g.cell, Math.min(g.nz, Math.floor(g.wallK) + 1), 0);
      glx.bindTex(0, g.dens[0].tex[0]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(g.nz, Math.floor(g.wallK) + 1));
      glx.drawCalls++;
    }
  });

  return { blast, update, balls, get live() { return balls.length; } };
}
