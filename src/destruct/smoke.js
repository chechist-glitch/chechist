// AZAHAR destruction - SMOKE: a VOXEL FLUID on the GPU. The smoke of blasts and fires lives in a 3D grid in front of
// the facades (a few slices deep, very tall: the smoke climbs between the towers and is lost above the frame), and is
// simulated every 1/30 s on the GPU:
//   advection (semi-Lagrangian) of velocity and of (soot, heat, fuel)
//   fuel burns into heat and soot (a fireball), heat rises (buoyancy) and cools, soot weighs a little
//   curl-noise turbulence (it curls as it rises: vortices), the wind of the street
//   pressure projection (Jacobi): the smoke is incompressible, so it rolls round what it hits - the facades are a
//   wall at the back of the grid where they stand (open where there is a gap or an alley), the street a floor
//   the top is open and the smoke thins out (grows, spreads) as it climbs
// The grid lives in 2D textures (the z slices side by side). DRAWN AS SLICES: one quad per z slice of the grid, at
// its depth, with air between them (lonchas, like everything else), in the forward pass of the engine (after the
// particles, before depth of field / bokeh / bloom: the smoke is blurred and glows with the rest). Every pixel of a
// slice: occluded by the scene in front of it; lit by the key lights (an explosion's flash lights it from inside),
// by the blurred glow of the lit city behind it (neons tint it and show through, soft); self-shadowed by the soot
// above it; glowing orange where it is hot and white-yellow where fuel still burns; fogged like the rest.
//
//   const smoke = createSmoke(engine, sys);           // null without float render targets / the engine's hook
//   smoke.emit({ x, y, z, r, soot, heat, fuel, push, up, dur });   // a source for dur seconds (world px, per second)
//   smoke.update(dt)                                  // (index.js calls it)
// Budget: up to 2 grids (one per stretch of street with smoke), each nx x ny x nz cells of `cell` world px; quality
// low / medium / high = cells of 24 / 16 / 12 px. A grid with nothing in it for a while sleeps (no cost).
// Depth: a grid stands against the wall of the facade behind the first smoke put in it (whatever the depth of the
// street), from DEPTH px in front of it (more if the smoke starts further forward). Smoke made INSIDE a building (a
// blast in a shop) comes out in front of its facade, as if it poured out of the door and the broken windows.

import { FRAME_GLSL, NOISE_GLSL } from '../engine/shaders/common.js';
import { FOG_GLSL, PLIGHTS_GLSL } from '../engine/shaders/atmos.js';
import { FULLSCREEN_VS } from '../engine/glx.js';

const QUALITY = {
  low: { cell: 24, nx: 32, ny: 64, nz: 4, iters: 8 },
  medium: { cell: 16, nx: 48, ny: 96, nz: 6, iters: 12 },
  high: { cell: 12, nx: 64, ny: 128, nz: 8, iters: 16 },
};
const DEPTH = 84, DEPTH_MAX = 150, Y0 = -12, STEP = 1 / 30, MAX_EMIT = 12, SLEEP_AFTER = 30;

// ---------------------------------------------------------------------------------------------------- shaders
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

// the correction of MacCormack: forward result + half the error of going back, clamped to what was there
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

const EMIT_FS = `
uniform sampler2D u_dens;
uniform sampler2D u_wall;
uniform vec4 u_ePos[${MAX_EMIT}];    // cell coords, radius (cells)
uniform vec4 u_eRate[${MAX_EMIT}];   // soot, heat, fuel per second, 0
uniform int u_eN;
out vec4 o;
${GRID_GLSL}
void main() {
  ivec3 c = cellOf();
  vec3 p = vec3(c) + 0.5;
  vec4 d = F(u_dens, c);
  // fuel burns into heat and soot
  float b = min(d.b, d.b * 2.6 * u_dt);
  d.b -= b; d.g += b * 5.0; d.r += b * 1.1;
  for (int i = 0; i < u_eN; i++) {
    float w = 1.0 - smoothstep(u_ePos[i].w * 0.4, u_ePos[i].w, distance(p, u_ePos[i].xyz));
    d.rgb += u_eRate[i].rgb * w * u_dt;
  }
  // lost above the frame and behind the gaps between the facades
  if (float(c.y) > u_n.y - 6.0) d.r *= 1.0 - 0.6 * u_dt * (float(c.y) - u_n.y + 6.0);
  if (c.z == int(u_n.z) - 1 && texelFetch(u_wall, c.xy, 0).r < 0.5) d *= 1.0 - 1.5 * u_dt;
  o = clamp(d, 0.0, 40.0);
}`;

const FORCES_FS = `
uniform sampler2D u_vel;
uniform sampler2D u_dens;
uniform sampler2D u_wall;
uniform vec4 u_ePos[${MAX_EMIT}];
uniform vec4 u_ePush[${MAX_EMIT}];   // radial push, upward push (world px / s), 0, 0
uniform int u_eN;
uniform vec4 u_force;   // buoyancy of heat, of soot, turbulence, wind
uniform float u_vort;    // vorticity confinement
uniform float u_spread;  // sideways spread of the soot up high
uniform float u_time;
out vec4 o;
${GRID_GLSL}
float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// spin of the flow in the plane of the screen (1/s)
float wz(ivec3 c) {
  return 0.5 * (F(u_vel, c + ivec3(1, 0, 0)).y - F(u_vel, c - ivec3(1, 0, 0)).y
              - F(u_vel, c + ivec3(0, 1, 0)).x + F(u_vel, c - ivec3(0, 1, 0)).x) / u_cell;
}
// curl of a noise potential: swirls without sources or sinks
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
  float stuff = clamp(d.r * 0.6 + d.g * 0.3, 0.0, 1.0);
  // hot rises fast, soot (still warm) keeps climbing gently; the street wind; curling turbulence where there is smoke
  v.y += (u_force.x * d.g + u_force.y * min(d.r, 3.0)) * u_dt;
  v.x += u_force.w * u_dt * (0.4 + 0.6 * stuff);
  vec3 q = vec3(p.xy * vec2(0.16, 0.09), p.z * 0.3) + vec3(0.0, -u_time * 0.35, u_time * 0.12);
  float hk = clamp(float(c.y) / (u_n.y * 0.5), 0.0, 1.0);
  v += curl(q) * u_force.z * stuff * u_dt * (0.5 + 0.5 * clamp(float(c.y) / 20.0, 0.0, 1.0) + 0.7 * hk);
  // a plume widens as it climbs: the smoke spreads out sideways from its dense core, more the higher it is
  v.x -= (F(u_dens, c + ivec3(1, 0, 0)).r - F(u_dens, c - ivec3(1, 0, 0)).r) * u_spread * hk * u_dt;
  // keep the vortices spinning: push towards the side of the stronger spin
  float w0 = wz(c);
  vec2 gw = vec2(abs(wz(c + ivec3(1, 0, 0))) - abs(wz(c - ivec3(1, 0, 0))), abs(wz(c + ivec3(0, 1, 0))) - abs(wz(c - ivec3(0, 1, 0))));
  float gl = length(gw);
  if (gl > 1e-4) v.xy += u_vort * u_cell * vec2(gw.y, -gw.x) / gl * w0 * (0.3 + 0.7 * stuff) * u_dt;
  for (int i = 0; i < u_eN; i++) {
    vec3 r = p - u_ePos[i].xyz;
    float dd = length(r), w = 1.0 - smoothstep(u_ePos[i].w * 0.3, u_ePos[i].w * 1.3, dd);
    v += (r / max(dd, 0.5) * u_ePush[i].x + vec3(0.0, u_ePush[i].y, 0.0)) * w * u_dt * 6.0;
  }
  // the street is a floor, the facades a wall at the back where they stand
  if (c.y == 0) v.y = max(v.y, 0.0);
  if (c.z == int(u_n.z) - 1 && texelFetch(u_wall, c.xy, 0).r > 0.5) v.z = min(v.z, 0.0);
  if (c.z == 0) v.z = max(v.z, -20.0);
  float s = length(v);
  if (s > 900.0) v *= 900.0 / s;
  o = vec4(v, 0.0);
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

const SLICE_FS = `
uniform sampler2D u_dens;
uniform sampler2D u_g3;
uniform sampler2D u_glow;
uniform float u_glowNorm;
uniform vec3 u_ambient;
uniform vec3 u_soot;     // albedo of the smoke
uniform vec3 u_sky;      // ambient from above
uniform vec3 u_ground;   // ambient from below (the lit street)
uniform vec4 u_look;     // opacity per unit of soot, glow gain, light gain, fire gain
uniform vec4 u_dom;      // x0, y0, width, height (world px)
uniform float u_pix;     // the smoke is sampled on a grid of u_pix world px: soft, but in pixels like the rest
in vec3 v_P;
in vec2 v_uv;
flat in float v_k;
out vec4 o_color;
${FRAME_GLSL}
${FOG_GLSL}
${PLIGHTS_GLSL}
${NOISE_GLSL}
uniform vec3 u_n;
uniform vec2 u_atlas;
// the point lights, each on the side of the billow that faces it (wrapped: smoke lets some through)
vec3 litBy(vec3 P, vec3 N) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < u_plN; i++) {
    vec3 d = u_plPos[i].xyz - P;
    float d2 = dot(d, d);
    float r2 = u_plPos[i].w * u_plPos[i].w;
    if (d2 >= r2) continue;
    float win = 1.0 - d2 / r2;
    float att = win * win / (1.0 + d2 / (u_plCol[i].w * u_plCol[i].w));
    vec3 L = d * inversesqrt(max(d2, 1e-4));
    if (u_plDir[i].w > 0.5) att *= smoothstep(u_plCone[i].x, u_plCone[i].y, dot(-L, u_plDir[i].xyz));
    sum += u_plCol[i].rgb * att * (0.3 + 0.7 * max(dot(N, L), 0.0));
  }
  return sum;
}
vec4 sl(vec2 q) {        // this slice, bilinear (q in cells)
  q = clamp(q, vec2(0.5), u_n.xy - 0.5);
  return texture(u_dens, vec2(v_k * u_n.x + q.x, q.y) / u_atlas);
}
void main() {
  vec2 wp = (floor(v_P.xy / u_pix) + 0.5) * u_pix;
  vec2 q = (wp - u_dom.xy) / u_dom.zw * u_n.xy;
  vec4 d = sl(q);
  float soft = clamp(q.y / u_n.y * 2.0 - 0.4, 0.0, 1.0) * 0.9;
  if (soft > 0.2) d = (d + sl(q + vec2(soft, soft)) + sl(q + vec2(-soft, soft)) + sl(q + vec2(soft, -soft)) + sl(q + vec2(-soft, -soft))) * 0.2;
  // detail of its own, drifting up, so the cells never show and the edges break into tufts
  float n = 0.65 * vnoise(wp * 0.03 + vec2(v_k * 13.0, -u_time * 0.3), 3) + 0.35 * vnoise(wp * 0.08 + vec2(v_k * 7.0, -u_time * 0.7), 4);
  float rho = max(d.r * (0.25 + 1.5 * n) - 0.06 - 0.6 * clamp(q.y / u_n.y * 1.6 - 0.3, 0.0, 1.0), 0.0);   // up high it breaks into tufts
  float a = 1.0 - exp(-rho * u_look.x);
  // a subtle touch of voxel: every block of the slice takes one of a few steps of density (a hair of jitter per
  // block so the steps never band), like the stacked cubes of the rest of the world
  a = clamp(floor(a * 7.0 + hash2i(ivec2(floor(v_P.xy / u_pix)), int(v_k) + 5) * 0.9) / 7.0, 0.0, 1.0);
  float zs = textureLod(u_g3, gl_FragCoord.xy * u_res.zw, 0.0).r;
  a *= clamp((zs - v_P.z) / 10.0 + 0.5, 0.0, 1.0);
  if (a < 0.004) discard;
  // the soot above it shades it (light comes mostly from above: the lamps, the glow of the sky)
  float above = sl(q + vec2(0.0, 1.5)).r + sl(q + vec2(0.0, 3.5)).r + 0.5 * sl(q + vec2(0.0, 6.0)).r;
  float shade = exp(-above * u_look.x * 0.45);
  // the billows: a normal from the slope of the smoke in this slice (facing the camera where it is flat)
  vec2 gr = vec2(sl(q + vec2(1.0, 0.0)).r - sl(q - vec2(1.0, 0.0)).r, sl(q + vec2(0.0, 1.0)).r - sl(q - vec2(0.0, 1.0)).r);
  vec3 N = normalize(vec3(-gr, -0.6 * max(d.r, 0.25)));
  vec3 light = mix(u_ground, u_sky, 0.5 + 0.5 * N.y) * (1.2 + 0.5 * max(-N.z, 0.0)) + litBy(v_P, N) * u_look.z;
  // the lit city behind it shows through, blurred and tinted (its glow pyramid at this pixel)
  vec3 glow = texture(u_glow, gl_FragCoord.xy * u_res.zw).rgb * u_glowNorm * u_look.y;
  vec3 col = u_soot * (light * (0.3 + 0.7 * shade) + glow);
  // fire inside: hot smoke glows orange, burning fuel white-yellow (it lights the smoke round it too)
  float T = d.g, fuel = d.b;
  col += (vec3(1.0, 0.33, 0.06) * smoothstep(12.0, 30.0, T) * 2.0 * (1.0 - smoothstep(0.22, 0.38, q.y / u_n.y)) * clamp(d.r * 0.4, 0.0, 1.0) + vec3(1.2, 0.8, 0.4) * min(fuel * 0.9, 3.0)) * u_look.w;
  float tr = fogTransmittance(v_P);
  col = col * tr + u_fogColor * (1.0 - tr) * 0.6;
  o_color = vec4(col * a, a);
}`;

// ---------------------------------------------------------------------------------------------------- the system
/**
 * @param {Object} engine @param {Object} sys  the destruction system (its targets give the facades)
 * @param {{quality?: 'low'|'medium'|'high'}} [o]
 */
export function createSmoke(engine, sys, o = {}) {
  const gl = engine.gl, glx = engine.glx, r = engine.renderer;
  if (!gl || !glx || !r || !r.forwardHooks || !gl.getExtension('EXT_color_buffer_float')) return null;
  const Q = QUALITY[o.quality || (engine.quality && engine.quality.name) || 'medium'] || QUALITY.medium;
  const P = {};
  const prog = (name, vs, fs) => P[name] || (P[name] = glx.program('humo-' + name, vs, fs));
  const grids = [];
  let time = 0, acc = 0, emitters = [], wind = 5;

  /**
   * The wall of the facade at X behind Z: the back of the nearest building slab there standing at or behind Z (its
   * front is what sticks out: balconies, sills, signs); Z inside the buildings: the front wall; none: 30 px behind Z.
   */
  function wallBehind(X, Z) {
    let zw = Infinity, zIn = -Infinity;
    for (const t of sys.targets) {
      if (t.kind !== 'building' || X < t.X0 || X > t.X1) continue;
      if (t.zBase >= Z - 8) { if (t.zBase < zw) zw = t.zBase; } else if (t.zBase > zIn) zIn = t.zBase;
    }
    return zw < Z + 200 ? zw : zIn > -Infinity ? zIn : Z + 30;
  }
  /** place grid g at X, its back against the facade behind (X, Z) */
  function place(g, X, Z) {
    g.x0 = X - g.nx * g.cell / 2;
    g.zF = wallBehind(X, Z) + 2;
    g.zN = Math.max(g.zF - DEPTH_MAX, Math.min(g.zF - DEPTH, Z - 40));
    g.dz = (g.zF - g.zN) / g.nz;
  }
  function makeGrid(X, Z) {
    const { cell, nx, ny, nz } = Q;
    const tgt = (n) => { const t = glx.createTarget('humo-' + n, [{ format: 'rgba16f', filter: 'linear' }]); t.resize(nx * nz, ny); return t; };
    const g = { x0: 0, y0: Y0, cell, nx, ny, nz, zN: 0, zF: 0, dz: 1,
      vel: [tgt('v0'), tgt('v1')], dens: [tgt('d0'), tgt('d1')], mc: tgt('mc'), prs: [tgt('p0'), tgt('p1')], div: tgt('div'),
      wall: gl.createTexture(), lastEmit: time, acc: 0, live: false };
    place(g, X, Z);
    wallOf(g);
    grids.push(g);
    return g;
  }
  /** where the facades stand behind the grid (a wall), from the destructible building slabs */
  function wallOf(g) {
    const m = new Uint8Array(g.nx * g.ny);
    for (const t of sys.targets) {
      if (t.kind !== 'building' || t.zFront > g.zF + 30 || t.zBase < g.zF - 10) continue;
      const i0 = Math.max(0, Math.floor((t.X0 - g.x0) / g.cell)), i1 = Math.min(g.nx - 1, Math.floor((t.X1 - g.x0) / g.cell));
      const j1 = Math.min(g.ny - 1, Math.floor((t.Y1 - g.y0) / g.cell));
      for (let i = i0; i <= i1; i++) for (let j = 0; j <= j1; j++) m[j * g.nx + i] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, g.wall);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, g.nx, g.ny, 0, gl.RED, gl.UNSIGNED_BYTE, m);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  }
  function clear(g) {
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    for (const t of [...g.vel, ...g.dens, ...g.prs, g.div, g.mc]) { glx.bindTarget(t); gl.clear(gl.COLOR_BUFFER_BIT); }
  }
  /** the grid for a point of the street: one that covers it well, else a new one (2 at most: the oldest moves) */
  function gridFor(X, Z) {
    // the same wall behind (smoke made inside a building belongs to the grid in front of its facade)
    const zw = wallBehind(X, Z) + 2;
    for (const g of grids) if (X > g.x0 + g.nx * g.cell * 0.12 && X < g.x0 + g.nx * g.cell * 0.88 && Math.abs(g.zF - zw) < 12) return g;
    if (grids.length < 2) { const g = makeGrid(X, Z); clear(g); return g; }
    // both in use: only one quiet for a while moves here (never wipe smoke still being made); else the nearest
    const g = grids[0].lastEmit < grids[1].lastEmit ? grids[0] : grids[1];
    if (g.live && time - g.lastEmit < 4) {
      const c = (q) => Math.abs(q.x0 + q.nx * q.cell / 2 - X);
      return c(grids[0]) < c(grids[1]) ? grids[0] : grids[1];
    }
    place(g, X, Z);
    wallOf(g);
    clear(g);
    return g;
  }

  /**
   * A source of smoke for dur seconds: soot (dark smoke), heat (it rises, glows), fuel (burns: a fireball), per
   * second; push = outward speed (a blast), up = upward speed; r world px.
   */
  function emit(e) {
    const g = gridFor(e.x, e.z || 0);
    g.lastEmit = time; g.live = true;
    emitters.push({ g, x: e.x, y: e.y, z: e.z || 0, r: e.r || 30, soot: e.soot || 0, heat: e.heat || 0, fuel: e.fuel || 0,
      push: e.push || 0, up: e.up || 0, t: e.dur || 0.3 });
  }

  function setGrid(p, g) {
    p.f3('u_n', g.nx, g.ny, g.nz); p.f2('u_atlas', g.nx * g.nz, g.ny); p.f1('u_cell', g.cell); p.f1('u_dt', STEP);
  }
  function setEmitters(p, g) {
    const pos = new Float32Array(MAX_EMIT * 4), rate = new Float32Array(MAX_EMIT * 4), push = new Float32Array(MAX_EMIT * 4);
    let n = 0;
    for (const e of emitters) {
      if (e.g !== g || n >= MAX_EMIT) continue;
      const kz = Math.min(g.nz - 1.5, Math.max(0.5, (e.z - g.zN) / g.dz));
      pos.set([(e.x - g.x0) / g.cell, (e.y - g.y0) / g.cell, kz, Math.max(1.2, e.r / g.cell)], n * 4);
      rate.set([e.soot, e.heat, e.fuel, 0], n * 4);
      push.set([e.push, e.up, 0, 0], n * 4);
      n++;
    }
    p.fv('u_ePos', 4, pos); p.fv('u_eRate', 4, rate); p.fv('u_ePush', 4, push); p.i1('u_eN', n);
  }
  function pass(p, out) { glx.bindTarget(out); glx.drawFullscreen(); }

  function stepGrid(g) {
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    let p;
    // advect velocity, then soot / heat / fuel by it
    p = prog('advect', FULLSCREEN_VS, ADVECT_FS).use(); setGrid(p, g);
    p.i1('u_vel', 0); p.i1('u_src', 1);
    glx.bindTex(0, g.vel[0].tex[0]); glx.bindTex(1, g.vel[0].tex[0]); p.f4('u_keep', 0.82, 0.82, 0.82, 1); pass(p, g.vel[1]);
    glx.bindTex(1, g.dens[0].tex[0]); p.f4('u_keep', 1, 1, 1, 1); pass(p, g.dens[1]);
    p = prog('maccormack', FULLSCREEN_VS, MACCORMACK_FS).use(); setGrid(p, g);
    p.i1('u_vel', 0); p.i1('u_src', 1); p.i1('u_fwd', 2); p.f4('u_keep', 0.9, 0.55, 0.4, 1);
    glx.bindTex(2, g.dens[1].tex[0]); pass(p, g.mc);
    // sources, combustion, losses
    p = prog('emit', FULLSCREEN_VS, EMIT_FS).use(); setGrid(p, g); setEmitters(p, g);
    p.i1('u_dens', 0); p.i1('u_wall', 1);
    glx.bindTex(0, g.mc.tex[0]); glx.bindTex(1, g.wall); pass(p, g.dens[0]);
    // forces
    p = prog('forces', FULLSCREEN_VS, FORCES_FS).use(); setGrid(p, g); setEmitters(p, g);
    p.i1('u_vel', 0); p.i1('u_dens', 1); p.i1('u_wall', 2);
    p.f4('u_force', 24, 7, 110, wind); p.f1('u_vort', 3.0); p.f1('u_spread', 45); p.f1('u_time', time);
    glx.bindTex(0, g.vel[1].tex[0]); glx.bindTex(1, g.dens[0].tex[0]); glx.bindTex(2, g.wall); pass(p, g.vel[0]);
    // pressure: divergence, Jacobi, projection
    p = prog('div', FULLSCREEN_VS, DIV_FS).use(); setGrid(p, g); p.i1('u_vel', 0);
    glx.bindTex(0, g.vel[0].tex[0]); pass(p, g.div);
    p = prog('jacobi', FULLSCREEN_VS, JACOBI_FS).use(); setGrid(p, g); p.i1('u_p', 0); p.i1('u_div', 1);
    glx.bindTex(1, g.div.tex[0]);
    for (let i = 0; i < Q.iters; i++) { glx.bindTex(0, g.prs[i & 1].tex[0]); pass(p, g.prs[(i + 1) & 1]); }
    p = prog('project', FULLSCREEN_VS, PROJECT_FS).use(); setGrid(p, g); p.i1('u_vel', 0); p.i1('u_p', 1);
    glx.bindTex(0, g.vel[0].tex[0]); glx.bindTex(1, g.prs[Q.iters & 1].tex[0]); pass(p, g.vel[1]);
    g.vel.reverse();
  }

  function update(dt) {
    let any = false;
    for (const g of grids) {
      if (!g.live) continue;
      if (time - g.lastEmit > SLEEP_AFTER) { g.live = false; continue; }
      any = true;
    }
    if (!any) { time += dt; emitters = []; return; }
    // fixed steps of 1/30 s (at most 2 a frame)
    acc = Math.min(acc + dt, STEP * 2);
    while (acc >= STEP) {
      for (const g of grids) if (g.live) stepGrid(g);
      acc -= STEP; time += STEP;
      for (const e of emitters) e.t -= STEP;
      emitters = emitters.filter((e) => e.t > 0);
    }
  }

  // the shaders are compiled now, while the street loads (the first blast must not wait for them)
  for (const [n, vs, fs] of [['advect', FULLSCREEN_VS, ADVECT_FS], ['maccormack', FULLSCREEN_VS, MACCORMACK_FS], ['emit', FULLSCREEN_VS, EMIT_FS],
    ['forces', FULLSCREEN_VS, FORCES_FS], ['div', FULLSCREEN_VS, DIV_FS], ['jacobi', FULLSCREEN_VS, JACOBI_FS],
    ['project', FULLSCREEN_VS, PROJECT_FS], ['slices', SLICE_VS, SLICE_FS]]) prog(n, vs, fs);

  // ---- drawn in the engine's forward pass: one quad per slice, far to near
  const vao = gl.createVertexArray();
  r.forwardHooks.push((ctx) => {
    const live = grids.filter((g) => g.live);
    if (!live.length) return;
    const p = prog('slices', SLICE_VS, SLICE_FS).use();
    glx.bindTarget(ctx.target);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    r.setFrameUniforms(p);
    ctx.setFog(p);
    ctx.setPLights(p);
    p.i1('u_dens', 0); p.i1('u_g3', 3); p.i1('u_glow', 5);
    glx.bindTex(3, ctx.depthTex); glx.bindTex(5, ctx.glowTex);
    p.f1('u_glowNorm', ctx.glowNorm || 1);
    const am = engine.scene.ambient;
    const ak = engine.post && engine.post.ambient !== undefined ? engine.post.ambient : 1;   // (the street's light look, as the base pass)
    p.f3('u_sky', am.sky[0] * ak, am.sky[1] * ak, am.sky[2] * ak); p.f3('u_ground', am.ground[0] * ak, am.ground[1] * ak, am.ground[2] * ak);
    p.f3('u_soot', 0.2, 0.19, 0.185);
    p.f4('u_look', 1.3, 0.55, 0.45, 1.0);
    p.f1('u_pix', 5);
    gl.bindVertexArray(vao);
    for (const g of live) {
      p.f3('u_n', g.nx, g.ny, g.nz); p.f2('u_atlas', g.nx * g.nz, g.ny);
      p.f4('u_dom', g.x0, g.y0, g.nx * g.cell, g.ny * g.cell);
      p.f4('u_domZ', g.zN, g.dz, g.nz, 0);
      glx.bindTex(0, g.dens[0].tex[0]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.nz);
      glx.drawCalls++;
    }
  });

  return { emit, update, _grids: grids, get wind() { return wind; }, set wind(v) { wind = v; }, get grids() { return grids.length; }, get live() { return grids.filter((g) => g.live).length; }, quality: Q };
}
