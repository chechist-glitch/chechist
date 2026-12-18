// AZAHAR destruction - POWERS: six over-the-top powers for the game, made only of the destruction system (cells,
// whole pieces, debris, fx) and the engine (lights, particles, sprites). Everything that breaks stays in lonchas.
//
//   const bridge = attachDestruction(engine, game);
//   const powers = attachPowers(engine, game, bridge);   // { list, active, select(i), use(i), hud }
//
// CONTROLS: 1..6 pick a power, 0 (or the same key again) gives the carbine back; the trigger (J, X, mouse) unleashes
// the power instead of shooting. Gamepad: LB / RB cycle. powers.use(i) does it from scripts (captures).
//
//   1 震 PISOTÓN    ground pound: a shock ring runs along the street both ways, lifts cars, stalls and debris,
//                   every pane in reach bursts
//   2 隕 METEORITO  a burning rock falls from the sky ahead of the player, tears through awnings and cables on the
//                   way down and blows a crater (asphalt flies, fires stay)
//   3 断 RAYO       a cutting beam sweeps up from the hand: it slices whatever it crosses, facades included; what is
//                   cut loose comes down whole
//   4 雷 TORMENTA   lightning jumps from neon to neon, bursts every sign it touches and puts the lights out
//   5 縮 IMPLOSIÓN  a point ahead swallows debris, signs, stalls and cars, then bursts
//   6 突 EMBESTIDA  the player shoots off like a projectile and smashes through everything in the way
//   (from the weapon menu, no digit of their own:)
//   念 TELEQUINESIS what is under the sight (a car, a stall, a bottle) is torn off and floats where the sight goes
//                   while the trigger is held; let go and it flies that way
//   竜 TORNADO      a whirlwind that runs towards the sight tearing off awnings, signs, litter, stalls and cars and
//                   whirling them up with every loose piece round it
//   凍 CONGELACIÓN  a zone frosts over: what is in it turns to ice, and the next knock bursts it into shards
//   電 PULSO EM     the lights and the neons round the player go out (the city goes dark), the screens crack and
//                   fizz; a few seconds later it all comes back, flickering
//   (the weather:)
//   嵐 TORMENTA     a black cloud over the sight: a downpour, and lightning strikes one thing after another in it
//   雹 GRANIZO      hail pours on the zone under the sight: balls of ice that riddle the facades and burst
//   颶 HURACÁN      a hurricane down the street: everything loose is swept along, awnings, signs and litter are torn
//                   off and flung, the smoke streams away, the rain flies sideways
// METEOR: on the street it comes from the depth (from high above the far rows, through the facade in front of the
// street: the hole shows), inside a shop through the ceiling. Every power's blasts have its own colour (COL).
//
// CAMERA: every power hits the camera through game.cameraHit (trauma, zoom punch, exposure flash, a moment of slow
// motion in real time); a game without it gets the director's kicks and our own flash and slowed loop.
// AIM: use(i, ctx) - when ctx.target ({ x, y, z }: the world point under the mouse) is given, a power acts there (the
// meteor falls on it, the implosion opens on it, the beam points at it and follows it while the trigger is held -
// aim(ctx) each step -, the storm starts at the neon nearest it, the stomp sends its wave that way, the dash goes that
// way); without ctx, as before.
// INSIDE A SHOP they act in the room (space()): on its walk plane, against its back wall, among its things, with
// their reach and force scaled down to it; their light, bars and rock are drawn at the room's depth.
// ARSENAL: the gameplay session wraps the powers into its arsenal itself (attachPowers(..., { keys: false, hud: false })
// and powers.select / powers.use: keep that API). With o.arsenal = true they register themselves in game.arsenal.
// BUDGET: the destruction keeps its own (cell work, pieces, chunks, lights per frame); above ~1000 bodies or ~2200
// particles the powers stop adding extras (thrown pieces, particles).

import { createSpriteData } from '../art/spritedata.js';
import { parallax } from '../constants.js';
import { MATERIALS } from './materials.js';

const DEG = Math.PI / 180;
const smooth = (t) => t * t * (3 - 2 * t);

/**
 * @param {Object} engine @param {Object} game  createGame(...) @param {Object} bridge  attachDestruction(...)
 * @param {{keys?: boolean, hud?: boolean, arsenal?: boolean}} [o]  keys: false = no keyboard / gamepad (scripts only);
 *        hud: false = no HUD; arsenal: true = register in game.arsenal (off: the game wraps the powers itself)
 */
export function attachPowers(engine, game, bridge, o = {}) {
  const D = bridge.destruct, sys = D._sys, fx = sys.fx, phys = sys.phys, rnd = sys.rnd, scene = engine.scene;
  const later = (t, fn) => sys.later(t, fn);
  const busy = () => D.stats.bodies > 1000 || (engine.particles && engine.particles.count > 2200);

  // ---------------------------------------------------------------------------------------------- camera kicks
  let flash = 0, slowUntil = -1, timeScale = 1;
  const baseExposure = engine.post.exposure;
  /**
   * shake: trauma 0..1.5, punch: zoom kick (1 ~ 2 % of the zoom; negative kicks out), flash: exposure added (negative
   * darkens), slow: time scale for `slowFor` seconds. Through the game's camera hit (game.cameraHit: slow motion in
   * real time) when there is one, else the director and a slowed loop of our own.
   */
  function kick(k) {
    // (the slow motion starts just after the flash: a slowed flash would be a long white frame)
    if (game.cameraHit) {
      if (k.shake || k.punch || k.flash) game.cameraHit({ shake: Math.min(1, k.shake || 0), zoom: 0.02 * (k.punch || 0), flash: k.flash || 0 });
      if (k.slow) later(0.1, () => game.cameraHit({ slow: k.slow, slowTime: k.slowFor || 0.3 }));
      return;
    }
    if (k.flash && Math.abs(k.flash) > Math.abs(flash)) flash = k.flash;
    if (k.shake) game.director.shake(Math.min(1, k.shake));
    if (k.punch) game.director.punch('jump', k.punch);
    if (k.slow) later(0.1, () => { timeScale = k.slow; slowUntil = game.time + (k.slowFor || 0.3) * k.slow; });
  }
  if (!game.cameraHit) {
    // a game without camera hits: our own flash on the director's apply and our own slowed loop
    const apply = game.director.apply.bind(game.director);
    game.director.apply = () => {
      apply();
      // the flash dies over a few drawn frames (not game time: a slow-motion moment must not stretch it)
      engine.post.exposure = baseExposure * Math.max(0.35, 1 + flash);
      flash = Math.abs(flash) < 0.01 ? 0 : flash * 0.72;
    };
    const loop = game.loop, advance = loop.advance.bind(loop);
    loop.advance = (s) => {
      if (timeScale !== 1 && game.time >= slowUntil) timeScale = 1;
      return advance(s * timeScale);
    };
  }

  // ---------------------------------------------------------------------------------------------- beam sprites
  // a bright bar (white core, cyan rim, soft ends) drawn additive on a forward layer: beams and lightning
  const bar = createSpriteData(32, 7);
  for (let y = 0; y < 7; y++) for (let x = 0; x < 32; x++) {
    const r = Math.abs(y - 3) / 3.5, e = Math.min(1, (Math.min(x, 31 - x) + 0.5) / 1.5);
    const core = Math.max(0, 1 - r * 1.6), rim = Math.max(0, 1 - r) * 0.8;
    const a = Math.min(1, (core + rim) * e), i = (y * 32 + x) * 4;
    if (a < 0.03) continue;
    const c = [180 + 75 * core, 220 + 35 * core, 255];
    bar.albedo[i] = c[0] * a; bar.albedo[i + 1] = c[1] * a; bar.albedo[i + 2] = c[2] * a; bar.albedo[i + 3] = 255 * a;
    bar.emissive[i] = c[0] * a; bar.emissive[i + 1] = c[1] * a; bar.emissive[i + 2] = c[2] * a;
  }
  bar.frames = [{ x: 0, y: 0, w: 32, h: 7, ax: 0, ay: 3.5 }];
  const barTex = engine.createTexture(bar);
  // (on the walk plane: in focus with the player - a forward layer would be blurred into bokeh)
  const fxLayer = scene.addLayer({ name: 'poderes', z: 0, lit: false });
  let pF = parallax(fxLayer.z);
  const bars = [];
  for (let i = 0; i < 160; i++) bars.push(fxLayer.add(barTex, { blend: 'add', visible: false, emissive: 3, dz: 0 }));
  let barN = 0;
  /** a straight beam for this frame: bar segments laid end to end (a sprite scales uniformly: a long beam is many
   *  segments of 32 x k world px), thickness k */
  function beam(x0, y0, x1, y1, k = 1, tint, glow = 3) {
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.ceil(L / (24 * k))), rot = Math.atan2(y1 - y0, x1 - x0);
    for (let i = 0; i < n; i++) {
      const s = bars[barN++ % bars.length], a = i / n;
      s.visible = true; s.x = (x0 + (x1 - x0) * a) * pF; s.y = (y0 + (y1 - y0) * a) * pF; s.rot = rot; s.flipX = false;
      s.scale = pF * k; s.tint = tint || [1, 1, 1]; s.emissive = glow;
    }
  }
  /** a jagged bolt between two points */
  function bolt(x0, y0, x1, y1, tint) {
    let px = x0, py = y0;
    const n = 9, nx = -(y1 - y0), ny = x1 - x0, nl = Math.hypot(nx, ny) || 1;
    for (let i = 1; i <= n; i++) {
      const a = i / n, j = i === n ? 0 : (rnd() - 0.5) * 0.35 * Math.hypot(x1 - x0, y1 - y0) / n * 2;
      const qx = x0 + (x1 - x0) * a + nx / nl * j, qy = y0 + (y1 - y0) * a + ny / nl * j;
      beam(px, py, qx, qy, 0.55, tint, 3.2);
      px = qx; py = qy;
    }
  }

  // ---------------------------------------------------------------------------------------------- meteor rock
  // a lumpy rock of 2 x 2 blocks with heights (a stack of lonchas), dark basalt with glowing cracks
  const rockSD = createSpriteData(40, 40);
  {
    let seed = 77;
    const r2 = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let i = 3; i < rockSD.normal.length; i += 4) rockSD.normal[i] = 0;
    for (let by = 0; by < 40; by += 2) for (let bx = 0; bx < 40; bx += 2) {
      const dx = bx + 1 - 20, dy = by + 1 - 20, d = Math.hypot(dx, dy), R = 17 + 2.5 * Math.sin(Math.atan2(dy, dx) * 4) + r2() * 1.5;
      if (d > R) continue;
      const h = Math.max(1, Math.round(6 * (1 - d / R) + r2()));
      const crack = Math.abs(Math.sin(bx * 0.45 + by * 0.31) * Math.cos(by * 0.27 - bx * 0.12)) < 0.08;
      const v = 40 + 40 * (-(dx + dy) / 34 + 0.5) + 14 * r2();
      for (let yy = 0; yy < 2; yy++) for (let xx = 0; xx < 2; xx++) {
        const k = ((by + yy) * 40 + bx + xx) * 4;
        rockSD.albedo[k] = crack ? 255 : v; rockSD.albedo[k + 1] = crack ? 120 : v * 0.9; rockSD.albedo[k + 2] = crack ? 30 : v * 0.85; rockSD.albedo[k + 3] = 255;
        rockSD.normal[k] = 128; rockSD.normal[k + 1] = 128; rockSD.normal[k + 2] = 30; rockSD.normal[k + 3] = 4 * h;
        if (crack) { rockSD.emissive[k] = 255; rockSD.emissive[k + 1] = 110; rockSD.emissive[k + 2] = 20; }
      }
    }
    rockSD.frames = [{ x: 0, y: 0, w: 40, h: 40, ax: 20, ay: 20 }];
    rockSD.relief = { scale: 0.25, max: 6 };
  }
  const rockTex = engine.createTexture(rockSD);
  const rockLayer = scene.addLayer({ name: 'meteorito', z: 0, lit: true });
  let pR = parallax(rockLayer.z);

  // ---------------------------------------------------------------------------------------------- helpers
  const effects = [];               // { update(dt) -> false when done }
  const throws = [];                // slabs to tear off and throw: a few per step (each one copies its pixels)
  const toss = (t, v, delay = 0) => throws.push({ t, v, at: game.time + delay });
  const center = (t) => [(t.X0 + t.X1) / 2, (t.Y0 + t.Y1) / 2, (t.zFront + t.zBase) / 2];
  const LIFT = { vehicle: 1, prop: 1, explosive: 1, cloth: 1 };
  // (what lies flat on the ground - the kerb, litter - stays put)
  const liftable = (t) => t.fw < 300 && t.Y1 - t.Y0 > 14 && !/bordillo|basura|litter|suelo/.test(t.name);
  const ASPHALT = [[38, 38, 42], [30, 30, 34], [52, 50, 52], [24, 24, 28]];
  /** n pieces of asphalt and kerb flying out of a crater at (X, Z) */
  function crater(X, Z, n, speed) {
    for (let k = 0; k < n; k++) {
      const w = 4 + Math.floor(rnd() * 6), h = 3 + Math.floor(rnd() * 4), px = new Uint8Array(w * h * 12);
      const c = ASPHALT[k % ASPHALT.length];
      for (let i = 0; i < w * h; i++) {
        if ((i % w === 0 || i % w === w - 1) && rnd() < 0.4) continue;
        const o = i * 12, j = 0.8 + 0.4 * rnd();
        px[o] = c[0] * j; px[o + 1] = c[1] * j; px[o + 2] = c[2] * j; px[o + 3] = 255;
        px[o + 4] = 128; px[o + 5] = 128; px[o + 6] = 40; px[o + 7] = 4 * (2 + (rnd() < 0.5 ? 1 : 0));
      }
      const a = rnd() * Math.PI * 2, sp = speed * (0.4 + 0.8 * rnd());
      sys.queuePiece({ w, h, px, mat: MATERIALS.asfalto.id, x: X + Math.cos(a) * 12, y: 4, z: Z + Math.sin(a) * 8, tw: 1 },
        Math.cos(a) * sp, sp * (0.8 + rnd()), Math.sin(a) * sp * 0.5, (rnd() - 0.5) * 16);
    }
  }
  /** lights of the scene near (X, Y) go out with a stutter (not the player's own) */
  function blackout(X, Y, r, delay = 0) {
    for (const l of scene.lights) {
      if (l._out || l === game.avatar.fill || !l.enabled || Math.hypot(l.x - X, l.y - Y) > r) continue;
      if (l.z < -100 || l.z > 400) continue;
      l._out = true;
      const i0 = l.intensity;
      later(delay, () => { l.intensity = i0 * 2; });
      later(delay + 0.05, () => { l.enabled = false; });
      later(delay + 0.11, () => { l.enabled = true; l.intensity = i0 * 0.5; });
      later(delay + 0.18, () => { l.enabled = false; });
    }
  }
  /**
   * Where a power acts: the street (its plane z 0, the shop fronts behind it), or the room the player is in (its
   * walk plane, its back wall, its things; reach k, blast radius kr and force e scaled to it). The effect layers
   * are moved to that depth.
   */
  let S = null;
  function space() {
    const R = game.rooms, b = R && R.phase && R.phase !== 'street' ? R.current : null;
    S = !b ? { in: false, id: null, z: 0, front: 30, back: 34, top: 420, k: 1, kr: 1, e: 1, zMin: -1e9, zMax: 60, x0: -1e9, x1: 1e9 }
      : (() => {
        const w = b.room.walk || {}, z = R.z || 38.4 + (w.zRel || 60), back = b.z1 - 6;
        return { in: true, id: b.slot.id, z, front: back - 8, back, top: 110 * ((b.room.info && b.room.info.storeys) || 1), k: 0.45, kr: 0.7, e: 0.6,
          zMin: b.z0 + 4, zMax: b.z1, x0: w.x0 === undefined ? b.slot.x0 : w.x0, x1: w.x1 === undefined ? b.slot.x1 : w.x1 };
      })();
    if (fxLayer.z !== S.z) { fxLayer.z = S.z; pF = parallax(S.z); }
    if (rockLayer.z !== S.z) { rockLayer.z = S.z; pR = parallax(S.z); }
    return S;
  }
  /** the targets still standing whose box is within r of (X, Y) and kind in `kinds` (in the room, when inside) */
  function near(X, Y, r, kinds, zMax = S ? S.zMax : 60) {
    const out = [];
    for (const t of D.targets) {
      if (t._launched || (kinds && !kinds[t.kind]) || t.zFront > zMax || (S && S.in ? t.room !== S.id : t.room)) continue;
      const dx = Math.max(t.X0 - X, 0, X - t.X1), dy = Math.max(t.Y0 - Y, 0, Y - t.Y1);
      if (dx * dx + dy * dy <= r * r) out.push(t);
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------------- the powers
  /** the colour of every power's blasts (its flash, fireball, flames, sparks): each one its own */
  const COL = { stomp: [1, 0.7, 0.25], meteor: [1, 0.3, 0.08], ray: [0.3, 0.9, 1], storm: [0.55, 0.5, 1], implode: [0.75, 0.3, 1], dash: [1, 0.85, 0.5],
    tele: [0.4, 0.7, 1], tornado: [0.5, 0.95, 0.55], freeze: [0.6, 0.9, 1], pulse: [0.4, 0.6, 1], thunder: [0.75, 0.85, 1], hail: [0.7, 0.9, 1], hurricane: [0.4, 1, 0.8] };
  const P = game.player;
  const hand = () => [P.x + (P.facing || 1) * 14, P.y + 38];
  /** a light of a power: out of the street's light look (full reach), so it stands out of the dark street */
  const addL = (spec) => { const l = scene.addLight(spec); l.lookFree = true; return l; };
  // where the player aims (ctx.target of the game's arsenal), kept live while the trigger is held
  let aimCtx = null;
  const target = () => (aimCtx && aimCtx.target && isFinite(aimCtx.target.x) ? aimCtx.target : null);
  /** the side the target is on (or the facing) */
  const sideOf = (T) => (T ? (T.x >= P.x ? 1 : -1) : P.facing || 1);

  const stomp = {
    key: 1, glyph: '震', name: 'PISOTÓN', cool: 1.0,
    use() {
      const X = P.x, R = 320 * S.k, T = target(), aimSide = T ? sideOf(T) : 0;
      kick({ shake: 1.2, punch: 3.5, flash: 0.35, slow: 0.3, slowFor: 0.35 });
      fx.glowLight(X, 10, S.z, [1, 0.78, 0.55], 3.2, 340 * S.k, 0.45);
      fx.sparks(X, 2, S.z, 40, [4, 2.4, 1], 260 * S.kr, 0.4);
      // the shock ring runs out both ways: at the feet (hard), at the shop fronts (windows) and up the walls (panes)
      // (aimed: twice as far towards the aim, a short ring the other way)
      const sp = S;
      for (let k = 0; k <= (aimSide ? 10 : 6); k++) later(k * 0.055, () => {
        const d = k * 46 * sp.k, E = Math.max(60, 170 - k * 12) * sp.e;
        for (const s of k ? [-1, 1] : [0]) {
          if (aimSide && k > 3 && s !== aimSide) continue;
          const x = X + s * d;
          if (x < sp.x0 || x > sp.x1) continue;
          D.explode({ x, y: 4, z: sp.z + 2, radius: 42 * sp.kr, energy: E, quiet: true });
          D.explode({ x, y: 40, z: sp.front, radius: 38 * sp.kr, energy: E * 0.7, quiet: true });
          D.explode({ x, y: sp.in ? 70 : 130, z: sp.back, radius: 46 * sp.kr, energy: 14, quiet: true });
          if (!busy()) fx.dust(x, 2, sp.z, 3, [0.17, 0.16, 0.16], 20, 24);
        }
      });
      phys.blast(X, -10, S.z + 10, R + 80 * S.k, 1100 * S.e);
      // cars, stalls, bins ... are thrown up, nearest first and higher
      const lift = near(X, 0, R, LIFT).filter((t) => t.Y0 < 24 && t.fw * t.fh < 60000 && (t.loose || liftable(t))).sort((a, b) => Math.abs(center(a)[0] - X) - Math.abs(center(b)[0] - X));
      for (const t of lift.slice(0, busy() ? 4 : 14)) {
        const dx = center(t)[0] - X, k = 1 - Math.min(1, Math.abs(dx) / R);
        toss(t, [Math.sign(dx || 1) * (60 + 160 * k) * S.e, (220 + 420 * k) * S.e, -60 * k * S.e], Math.abs(dx) / (46 * S.k) * 0.055);
      }
    },
  };

  const meteor = {
    key: 2, glyph: '隕', name: 'METEORITO', cool: 1.6,
    use() {
      const sp = S, A = target(), dir = sideOf(A);
      const T = A ? [A.x, 0, Math.max(sp.in ? sp.zMin + 8 : -60, Math.min(sp.in ? sp.front : 60, A.z))] : [P.x + dir * 240 * sp.k, 0, sp.in ? sp.z + 10 : 18];
      // on the street it comes FROM THE DEPTH: from high above the far rows, straight through the facade in front of
      // it (the hole it punches shows), onto the street; inside a shop, through the ceiling
      const deep = !sp.in;
      const S0 = deep ? [T[0] + dir * 120, 620, T[2] + 900] : [T[0] - dir * 200 * sp.k, 420, T[2] - 58 * sp.k], dur = deep ? 1.35 : 0.62;
      // (from the depth: first to the point where it bursts out of the facade, high up, then down onto the street)
      const B = [T[0] + dir * 50, 300, 40];
      // (a deep one on a layer of its own, moved to its depth every frame and dropped when its glow is out)
      const RL = deep ? scene.addLayer({ name: 'meteorito-hondo', z: S0[2], lit: true }) : rockLayer;
      let pM = deep ? parallax(S0[2]) : pR;
      const z0 = RL.z;
      const rock = RL.add(rockTex, { x: S0[0] * pM, y: S0[1] * pM, dz: S0[2] - z0, scale: pM * 1.3 * (sp.in ? 0.75 : 1), caster: -1, emissive: 2.2 });
      const glow = addL({ type: 'point', x: S0[0], y: S0[1], z: S0[2] - 6, color: [1, 0.5, 0.15], intensity: 2.4, radius: 240 * sp.kr, size: 10, castShadow: true, volumetric: 0.35 });
      let t = 0, k = 0;
      kick({ shake: 0.2 });
      effects.push({
        update(dt) {
          t += dt;
          const a = Math.min(1, t / dur), e = a * a;
          let x, y, z;
          if (deep && a < 0.55) { const u = a / 0.55; x = S0[0] + (B[0] - S0[0]) * u; y = S0[1] + (B[1] - S0[1]) * u; z = S0[2] + (B[2] - S0[2]) * u; }
          else if (deep) { const u = (a - 0.55) / 0.45; x = B[0] + (T[0] - B[0]) * u; y = B[1] + (T[1] + 14 - B[1]) * u * u; z = B[2] + (T[2] - B[2]) * u; }
          else { x = S0[0] + (T[0] - S0[0]) * e; y = S0[1] + (T[1] + 14 - S0[1]) * e; z = S0[2] + (T[2] - S0[2]) * e; }
          if (deep) {
            // drawn at its own depth, so the buildings hide it until it bursts through
            RL.z = z; pM = parallax(z);
            rock.x = x * pM; rock.y = y * pM; rock.dz = 0; rock.scale = pM * 1.3;
            // through the facade in front of the street: a big hole, its pieces thrown out at the camera
            if (z < 70 && z > 0 && !rock._through) { rock._through = true; D.explode({ x, y, z: 40, radius: 62, energy: 260, quiet: true, crater: false }); fx.dust(x, y, 30, 12, [0.2, 0.19, 0.18], 30, 70); kick({ shake: 0.6 }); }
          } else { rock.x = x * pM; rock.y = y * pM; rock.dz = z - z0; }
          rock.rot += dt * 7;
          Object.assign(glow, { x, y: y + 6, z: z - 8 });
          // the burning trail: flame voxels that cool to smoke voxels (opaque, in lonchas)
          if (!busy() || k % 2 === 0) sys.flame(x + (rnd() - 0.5) * 10, y, z - 2, 1.3, [(rnd() - 0.5) * 40, 40 + rnd() * 40, (rnd() - 0.5) * 10], 0.6);
          // it tears through what hangs over the street on its way down (awnings, cables, bridges)
          if (y > 50 && k++ % 2 === 0) D.explode({ x, y, z, radius: 24, energy: 180, quiet: true });
          if (a < 1) return true;
          // impact
          // the damage of a huge blast, the look of a big one (a huge fireball lit by its own lights is a white screen)
          S = sp;
          D.explode({ x: T[0], y: 6, z: T[2], radius: 150 * sp.kr, energy: 300 * sp.e, quiet: true });
          D.explode({ x: T[0], y: 6, z: T[2], radius: 80 * sp.kr, energy: 150 * sp.e, color: COL.meteor });
          D.explode({ x: T[0] - 80 * sp.k, y: 30, z: sp.front, radius: 70 * sp.kr, energy: 200 * sp.e, quiet: true });
          D.explode({ x: T[0] + 80 * sp.k, y: 30, z: sp.front, radius: 70 * sp.kr, energy: 200 * sp.e, quiet: true });
          crater(T[0], T[2], Math.round((busy() ? 10 : 28) * sp.k), 320 * sp.kr);
          for (const q of near(T[0], 0, 220 * sp.k, LIFT).filter((t) => t.loose || liftable(t)).slice(0, busy() ? 3 : 10)) {
            const c = center(q), dx = c[0] - T[0], kk = 1 - Math.min(1, Math.abs(dx) / (220 * sp.k));
            toss(q, [Math.sign(dx || 1) * (120 + 200 * kk) * sp.e, (240 + 360 * kk) * sp.e, (c[2] - T[2]) * 2]);
          }
          for (let i = 0; i < 2; i++) fx.fire(T[0] + (rnd() - 0.5) * 120 * sp.k, 2, T[2] + (rnd() - 0.5) * 30 * sp.k, 6 + rnd() * 6, (0.8 + rnd() * 0.6) * sp.kr);
          fx.dust(T[0], 4, T[2], busy() ? 4 : 10, [0.16, 0.15, 0.15], 30, 120 * sp.k);
          kick({ shake: 1.5, punch: 4.5, flash: 0.45, slow: 0.4, slowFor: 0.4 });
          // the rock stays in its crater, glowing out
          if (deep) { RL.z = T[2]; pM = parallax(T[2]); rock.x = T[0] * pM; rock.y = 14 * pM; rock.dz = 0; rock.scale = pM * 1.3; }
          else { rock.y = 14 * pM; rock.dz = T[2] - z0; }
          let g = 0;
          effects.push({ update(d2) { g += d2; rock.emissive = 2.2 * Math.max(0, 1 - g / 8); glow.intensity = 1.2 * Math.max(0, 1 - g / 3); if (g < 8) return true; scene.removeLight(glow); if (RL !== rockLayer) scene.removeLayer(RL); return false; } });
          return false;
        },
      });
    },
  };

  const ray = {
    key: 3, glyph: '断', name: 'RAYO', cool: 1.7,
    use() {
      const sp = S, dir = P.facing || 1, dur = 1.35, L = 560 * (sp.in ? 0.6 : 1);
      const light = addL({ type: 'point', x: P.x, y: 60, z: sp.z - 6, color: [0.5, 0.85, 1], intensity: 3, radius: 300 * sp.kr, size: 8, castShadow: false, volumetric: 0.8 });
      let t = 0, n = 0;
      kick({ punch: 1, flash: 0.2 });
      P.aim = 0;
      effects.push({
        update(dt) {
          t += dt;
          const [x0, y0] = hand();
          const T = target();
          let x1, y1;
          if (T) {
            // towards the aim (it can be swept with the mouse while the trigger is held), as far as the beam reaches
            const dx = T.x - x0, dy = T.y - y0, d = Math.hypot(dx, dy) || 1;
            x1 = x0 + dx / d * L; y1 = y0 + dy / d * L;
            if (dx * (P.facing || 1) < 0) P.facing = dx < 0 ? -1 : 1;
          } else {
            const a = (-8 + 70 * smooth(Math.min(1, t / dur))) * DEG;
            x1 = x0 + Math.cos(a) * L * dir; y1 = y0 + Math.sin(a) * L;
          }
          beam(x0, y0, x1, y1, 1.4 + 0.3 * Math.sin(t * 60));
          Object.assign(light, { x: (x0 + x1) / 2, y: (y0 + y1) / 2, intensity: 2.6 + Math.sin(t * 50) * 0.6 });
          // it slices everything on the line, facades included; what it cuts loose comes down
          if (n++ % 2 === 0) D.cut(sp.in ? { x0: x0 + dir * 8, y0, x1, y1, z: (sp.z + sp.back) / 2, depth: sp.back - sp.z + 24, width: 2.6, energy: 1, lazy: true }
            : { x0: x0 + dir * 8, y0, x1, y1, z: 24, depth: 40, width: 2.6, energy: 1, lazy: true });
          if (!busy() && n % 3 === 0) { const u = 0.2 + 0.8 * rnd(); fx.sparks(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, sp.z + 20, 4, [1.5, 3.2, 4.5], 160, 0.6); }
          game.director.shake(0.06);
          if (t < dur) return true;
          scene.removeLight(light);
          return false;
        },
      });
    },
  };

  const storm = {
    key: 4, glyph: '雷', name: 'TORMENTA', cool: 2.0,
    use() {
      const [hx, hy] = hand();
      // the signs: a chain from the hand, each link to the nearest one left (within reach)
      const sp = S;
      const signs = D.targets.filter((t) => (sp.in ? t.room === sp.id && t.loose && (t.loose.screen || t.loose.swing) && !t._launched
        : (t.kind === 'sign' || t.kind === 'screen') && !t.room) && !t.popped && !(t.group && t.group.popped)
        && Math.abs(center(t)[0] - hx) < 700 * sp.k && center(t)[1] < sp.top);
      const chain = [];
      let at = [hx, hy];
      const T = target();
      if (T && signs.length) {
        // the first bolt goes to the sign nearest the aim (wherever it is in reach)
        let bi = 0, bd = 1e9;
        for (let i = 0; i < signs.length; i++) { const c = center(signs[i]), d = Math.hypot(c[0] - T.x, c[1] - T.y); if (d < bd) { bd = d; bi = i; } }
        const t0 = signs.splice(bi, 1)[0];
        for (let i = signs.length - 1; i >= 0; i--) if (t0.group && signs[i].group === t0.group) signs.splice(i, 1);
        chain.push(t0);
        at = center(t0);
      }
      while (chain.length < 10 && signs.length) {
        let bi = -1, bd = 1e9;
        for (let i = 0; i < signs.length; i++) { const c = center(signs[i]), d = Math.hypot(c[0] - at[0], c[1] - at[1]); if (d < bd) { bd = d; bi = i; } }
        if (bd > 380 * sp.k) break;
        const t = signs.splice(bi, 1)[0];
        // skip the other slabs of the same sign
        for (let i = signs.length - 1; i >= 0; i--) if (t.group && signs[i].group === t.group) signs.splice(i, 1);
        chain.push(t);
        at = center(t);
      }
      kick({ flash: 0.5, shake: 0.3 });
      let prev = [hx, hy];
      const tint = [0.85, 0.8, 1.3];
      chain.forEach((t, k) => {
        const from = prev, c = center(t);
        prev = c;
        later(k * 0.09, () => {
          let life = 0.16;
          effects.push({ update(dt) { life -= dt; bolt(from[0], from[1], c[0], c[1], tint); return life > 0; } });
          fx.zap(c[0], c[1], c[2], [0.7, 0.75, 1], 0.8);
          // a hit on its glowing tubes: the sign bursts (and its lights go with it)
          t.prepare();
          let cell = -1;
          for (let q = 0; q < t.nc; q++) if (t.cAlive[q] && (t.cMat[q] === MATERIALS.neon.id || t.cMat[q] === MATERIALS.pantalla.id)) { cell = q; break; }
          const w = cell >= 0 ? t.cellWorld(cell, { x: 0, y: 0, z: 0 }) : { x: c[0], y: c[1], z: c[2] };
          D.impact({ x: w.x, y: w.y, z: w.z, dir: [0, 0, 1], energy: 90, radius: 14, target: t });
          blackout(c[0], c[1], 150 * sp.k, 0.05);
          kick({ flash: 0.35, shake: 0.35 });
        });
      });
      // the street goes dark around the player after the last link
      later(chain.length * 0.09 + 0.1, () => { blackout(hx, hy, 420 * sp.k, 0); kick({ flash: -0.3 }); });
      if (!chain.length) {
        // nothing to jump to: it strikes the street ahead
        const X = hx + (P.facing || 1) * 160 * sp.k;
        let life = 0.2;
        effects.push({ update(dt) { life -= dt; bolt(X, sp.in ? sp.top : 700, X, 2, tint); return life > 0; } });
        D.explode({ x: X, y: 4, z: sp.z + 6, radius: 50 * sp.kr, energy: 120 * sp.e, color: COL.storm });
      }
    },
  };

  const implode = {
    key: 5, glyph: '縮', name: 'IMPLOSIÓN', cool: 2.6,
    use() {
      const sp = S, A = target(), dir = sideOf(A);
      const C = A ? [A.x, Math.max(30, A.y), Math.max(sp.in ? sp.zMin + 8 : -50, Math.min(sp.in ? sp.front : 60, A.z))] : [P.x + dir * 210 * sp.k, sp.in ? 50 : 70, sp.in ? sp.z + 10 : 16], dur = 1.15;
      const light = addL({ type: 'point', x: C[0], y: C[1], z: C[2] - 10, color: [0.6, 0.35, 1], intensity: 0.5, radius: 260 * sp.kr, size: 6, castShadow: true, volumetric: 1.2 });
      const prey = near(C[0], C[1], 320 * sp.k, { prop: 1, sign: 1, screen: 1, fixture: 1, vehicle: 1, explosive: 1, cloth: 1 })
        .filter((t) => t.fw * t.fh < 80000 && (t.loose || liftable(t))).sort((a, b) => Math.hypot(center(a)[0] - C[0], center(a)[1] - C[1]) - Math.hypot(center(b)[0] - C[0], center(b)[1] - C[1]));
      let t = 0, next = 0.1, taken = 0;
      kick({ flash: -0.25, punch: -1.2 });
      effects.push({
        update(dt) {
          t += dt;
          phys.pull(C[0], C[1], C[2], 340 * sp.k, 2600 * sp.e, dt);
          light.intensity = 0.5 + 4 * t / dur;
          game.director.shake(0.04);
          // it tears things off and swallows them
          if (t >= next && prey.length && taken < (busy() ? 3 : sp.in ? 16 : 10)) {
            next += 0.1;
            const q = prey.shift(), c = center(q), dx = C[0] - c[0], dy = C[1] - c[1], dz = C[2] - c[2], d = Math.hypot(dx, dy, dz) + 1;
            toss(q, [dx / d * 260, dy / d * 260 + 160, dz / d * 200]); taken++;
          }
          // the swirl: dark smoke and violet sparks falling in
          if (!busy()) for (let i = 0; i < 4; i++) {
            const a = rnd() * Math.PI * 2, r = (120 + 140 * rnd()) * sp.k, x = C[0] + Math.cos(a) * r, y = C[1] + Math.sin(a) * r * 0.6;
            const spd = 2.2 * r;
            scene.spawn({ x, y, z: C[2] - 4, vx: (C[0] - x) / r * spd - Math.sin(a) * 60, vy: (C[1] - y) / r * spd + Math.cos(a) * 60, life: 0.45, size: [10, 3], color: [0.1, 0.06, 0.14], alpha: [0.8, 0], gravity: 0, drag: 0, turbulence: 10, shape: 'soft', lit: true, blend: 'alpha' });
            scene.spawn({ x, y, z: C[2] - 6, vx: (C[0] - x) / r * spd, vy: (C[1] - y) / r * spd, life: 0.45, size: [1.6, 0.6], color: [2.4, 1.2, 4.0], alpha: [1, 0], gravity: 0, drag: 0, turbulence: 0, shape: 'pixel', lit: false, blend: 'add' });
          }
          if (t < dur) return true;
          scene.removeLight(light);
          S = sp;
          D.explode({ x: C[0], y: C[1] - 30, z: C[2], radius: 150 * sp.kr, energy: 260 * sp.e, quiet: true });
          D.explode({ x: C[0], y: C[1] - 30, z: C[2], radius: 85 * sp.kr, energy: 160 * sp.e, color: COL.implode });
          phys.blast(C[0], C[1], C[2], 420 * sp.k, 1600 * sp.e);
          fx.zap(C[0], C[1], C[2], [0.7, 0.4, 1], 2.5);
          kick({ shake: 1.4, punch: 4, flash: 0.6, slow: 0.3, slowFor: 0.4 });
          return false;
        },
      });
    },
  };

  const dash = {
    key: 6, glyph: '突', name: 'EMBESTIDA', cool: 1.0,
    use() {
      const sp = S, dir = sideOf(target()), dur = sp.in ? 0.3 : 0.42, speed = 1250 * (sp.in ? 0.7 : 1), W = game.player.world;
      P.facing = dir;
      let t = 0, ran = 0, lastHit = -1e9;
      P.control = false;
      kick({ punch: 2.5, shake: 0.4, flash: 0.15 });
      effects.push({
        update(dt) {
          t += dt;
          const step = speed * dt;
          P.x = Math.max(W.x0 + 12, Math.min(W.x1 - 12, P.x + dir * step));
          P.vx = dir * 200; ran += step;
          // a wake of sparks and dust
          if (!busy()) { fx.sparks(P.x - dir * 10, P.y + 30, sp.z - 2, 4, [3, 2.2, 1.4], 140, 0.5); fx.dust(P.x - dir * 20, 4, sp.z, 1, [0.16, 0.15, 0.15], 14, 10); }
          // it smashes what is in the way: the market, the props, the shop fronts beside the path
          if (ran - lastHit > 26) {
            lastHit = ran;
            S = sp;
            D.explode({ x: P.x + dir * 22, y: 36, z: sp.z + 4, radius: 46 * sp.kr, energy: 170 * sp.e, quiet: true });
            D.explode({ x: P.x + dir * 22, y: 30, z: sp.in ? sp.z + 30 : 26, radius: 36 * sp.kr, energy: 110 * sp.e, quiet: true });
            for (const q of near(P.x + dir * 24, 34, 26, LIFT, sp.in ? sp.zMax : 30).filter((t) => t.loose || liftable(t)).slice(0, 3)) toss(q, [dir * (420 + 200 * rnd()) * sp.e, (200 + 160 * rnd()) * sp.e, 40 * (rnd() - 0.3)]);
            game.director.shake(0.25);
          }
          if (t < dur) return true;
          P.control = true; P.vx = dir * 120;
          D.explode({ x: P.x + dir * 30, y: 30, z: sp.z + 6, radius: 70 * sp.kr, energy: 160 * sp.e, color: COL.dash });
          kick({ shake: 0.9, punch: 2.5, flash: 0.35, slow: 0.4, slowFor: 0.25 });
          return false;
        },
      });
    },
  };

  // ---------------------------------------------------------------------------------------------- new powers
  const clampZ = (z) => (S && S.in ? Math.max(S.zMin + 8, Math.min(S.front, z)) : Math.max(-60, Math.min(60, z)));
  const GRAB = { vehicle: 1, prop: 1, explosive: 1, sign: 1, screen: 1, fixture: 1, cloth: 1 };
  const nearest = (list, X, Y) => list.sort((a, b) => Math.hypot(center(a)[0] - X, center(a)[1] - Y) - Math.hypot(center(b)[0] - X, center(b)[1] - Y))[0];

  const held = { live: false, last: -1, used: false };
  const tele = {
    key: 7, id: 'telequinesis', glyph: '念', name: 'TELEQUINESIS', cool: 0.8, desc: 'Agarra lo que apuntas y lánzalo al soltar.',
    use() {
      const sp = S, T = target(), H = T ? { x: T.x, y: T.y, z: T.z } : { x: P.x + (P.facing || 1) * 140 * sp.k, y: 40, z: sp.z + 10 };
      let t = T && T.hit && T.hit.target;
      if (!t || t._launched || t.kind === 'building') t = nearest(near(H.x, H.y, 90 * sp.k + 40, GRAB).filter((q) => q.loose || liftable(q)), H.x, H.y);
      const c = t ? center(t) : [H.x, H.y, H.z], size = t ? Math.max(t.X1 - t.X0, t.Y1 - t.Y0) : 40;
      if (t) for (const q of t.group ? t.group.targets : [t]) toss(q, [0, 140, 0]);
      Object.assign(held, { live: true, last: -1, used: false });
      const bodies = [], off = new Map();   // the pieces and where each sits in the whole (a car stays a car)
      let tt = 0, thrown = false;
      const light = addL({ type: 'point', x: c[0], y: c[1], z: c[2] - 10, color: [0.55, 0.8, 1], intensity: 1.8, radius: 170 * sp.kr, size: 6, castShadow: false, volumetric: 0.6 });
      kick({ flash: 0.12, shake: 0.2 });
      effects.push({
        update(dt) {
          tt += dt; S = sp;
          // what flew off it (its pieces come out of the queue over a few frames), and the loose bits round it
          if (tt < 0.6) for (const i of phys.near(c[0], c[1], c[2], size * 0.75 + 20, 40)) {
            if (bodies.includes(i)) continue;
            const q = phys.pos(i);
            bodies.push(i); off.set(i, [(q.x - c[0]) * 0.8, (q.y - c[1]) * 0.8, (q.z - c[2]) * 0.8]);
          }
          const A = target(), [hx, hy] = hand();
          const to = A ? [A.x, Math.max(A.y, 24), clampZ(A.z)] : [hx + (P.facing || 1) * 70, hy + 30, c[2]];
          const go = thrown || tt > 6 || (held.used ? game.time - held.last > 0.2 : tt > 1.3);
          let mx = 0, my = 0, mz = 0, n = 0;
          for (const i of bodies) {
            const q = phys.pos(i);
            if (!q) continue;
            phys.wake(i);
            if (go) {
              const dx = to[0] - hx, dy = to[1] - hy, d = Math.hypot(dx, dy) || 1;
              phys.vel(i, dx / d * 950 * sp.e + (rnd() - 0.5) * 60, dy / d * 950 * sp.e + 80, (to[2] - q.z) * 2);
            } else {
              const wob = Math.sin(tt * 6) * 8, o = off.get(i);
              phys.vel(i, (to[0] + o[0] - q.x) * 5, (to[1] + o[1] + wob - q.y) * 5 + 30, (to[2] + o[2] - q.z) * 3);
            }
            mx += q.x; my += q.y; mz += q.z; n++;
          }
          if (n) Object.assign(light, { x: mx / n, y: my / n, z: mz / n - 10 });
          if (n && !busy() && rnd() < 0.5) fx.sparks(mx / n + (rnd() - 0.5) * size * 0.6, my / n + (rnd() - 0.5) * size * 0.4, mz / n - 2, 2, [1.6, 2.6, 4], 60, 0.2);
          if (go) { thrown = true; kick({ punch: 2, shake: 0.4 }); held.live = false; scene.removeLight(light); return false; }
          return true;
        },
      });
    },
  };

  const tornado = {
    key: 8, id: 'tornado', glyph: '竜', name: 'TORNADO', cool: 3.2, desc: 'Un remolino que avanza hacia la mira y se lo lleva todo.',
    use() {
      const sp = S, T = target(), dir = sideOf(T), dur = 5.5, R = 90 * sp.k + 25, H = sp.in ? sp.top : 460;
      const goal = T ? T.x : P.x + dir * 520 * sp.k, z = sp.in ? sp.z + 20 : Math.max(-40, Math.min(30, T ? T.z : 10));
      let x = P.x + dir * 80 * sp.k, t = 0, next = 0, grabbed = 0, puff = 0;
      kick({ shake: 0.5, punch: 1 });
      effects.push({
        update(dt) {
          t += dt; S = sp;
          const k = Math.min(1, t / 0.6) * Math.min(1, Math.max(0, (dur - t) / 0.8));
          x += Math.sign(goal - x) * Math.min(Math.abs(goal - x), 150 * sp.k * dt) + Math.sin(t * 2.3) * 40 * dt;
          x = Math.max(sp.x0 + 10, Math.min(sp.x1 - 10, x));
          // every loose piece in the funnel spins round it, climbing (higher up, wider)
          for (const i of phys.near(x, 80, z, R * 1.8, 90)) {
            const q = phys.pos(i);
            if (!q || q.y > H) continue;
            const dx = q.x - x, dz = q.z - z, d = Math.hypot(dx, dz) + 1, sw = 420 * k * sp.e;
            phys.wake(i);
            phys.vel(i, -dz / d * sw - dx * 2.4 * k, (170 + 120 * rnd()) * k - q.y * 0.22, dx / d * sw * 0.3 - dz * 2.4 * k);
          }
          // it tears things off as it goes (awnings, signs, litter, stalls, cars)
          if (t > next && grabbed < (busy() ? 6 : 18) && k > 0.5) {
            next = t + 0.12;
            const q = nearest(near(x, 30, R, GRAB).filter((u) => u.loose || u.kind === 'cloth' || liftable(u)), x, 30);
            if (q) { toss(q, [(rnd() - 0.5) * 140, 280 * sp.e, (rnd() - 0.5) * 60]); grabbed++; }
          }
          // and breaks what it brushes; its smoke column
          if ((puff += dt) > 0.25 && k > 0.3) {
            puff = 0;
            D.explode({ x, y: 22, z, radius: 30 * sp.kr + 10, energy: 50 * sp.e, quiet: true });
            if (sys.smoke) sys.smoke.emit({ x, y: 10, z, r: 26, soot: 2.5, heat: 5, up: 220, push: 60, dur: 0.3 });
          }
          // the funnel: dust and grit whirling up round it
          if (!busy()) for (let n = 0; n < 7; n++) {
            const h = rnd() * H * 0.85, rr = (14 + h * 0.2) * sp.k * (0.7 + 0.6 * rnd()) * k, a = rnd() * Math.PI * 2, g = 0.13 + 0.06 * rnd();
            scene.spawn({ x: x + Math.cos(a) * rr, y: h, z: z + Math.sin(a) * rr * 0.4 - 4, vx: -Math.sin(a) * 300 * k, vy: 70 + 50 * rnd(), life: 0.45 + 0.35 * rnd(),
              size: [6 + h * 0.04, 14 + h * 0.07], color: [g, g * 0.97, g * 0.94], alpha: [0.6, 0], gravity: -20, drag: 1.2, turbulence: 30, shape: 'soft', lit: true, blend: 'alpha' });
          }
          game.director.shake(0.05 * k);
          return t < dur;
        },
      });
    },
  };

  const freeze = {
    key: 9, id: 'congelar', glyph: '凍', name: 'CONGELACIÓN', cool: 2, desc: 'Escarcha una zona: al golpearla estalla en hielo.',
    use() {
      const sp = S, T = target(), dir = sideOf(T);
      const C = T ? [T.x, Math.max(12, T.y), T.z] : [P.x + dir * 170 * sp.k, 40, sp.in ? sp.z + 20 : 20], R = 110 * sp.k + 30;
      kick({ flash: 0.25, shake: 0.25 });
      fx.glowLight(C[0], C[1], C[2] - 12, [0.55, 0.8, 1.3], 3.2, 280 * sp.kr, 0.55);
      // the cold runs out from the point, a ring at a time
      for (let r = 1; r <= 4; r++) later(r * 0.07, () => { S = sp; frostAt(C, R * r / 4, sp); });
      // its breath: a low white mist and glittering crystals
      if (!busy()) for (let n = 0; n < 40; n++) {
        const a = rnd() * Math.PI * 2, rr = R * Math.sqrt(rnd());
        scene.spawn({ x: C[0] + Math.cos(a) * rr, y: Math.max(2, C[1] + Math.sin(a) * rr * 0.6), z: C[2] - 6, vx: Math.cos(a) * 30, vy: 6 + 10 * rnd(), life: 1.4 + rnd(),
          size: [10, 26], color: [0.5, 0.58, 0.68], alpha: [0.45, 0], gravity: 8, drag: 1.5, turbulence: 14, shape: 'soft', lit: true, blend: 'alpha' });
        if (n % 2) scene.spawn({ x: C[0] + Math.cos(a) * rr, y: C[1] + Math.sin(a) * rr * 0.6, z: C[2] - 8, vx: 0, vy: 4, life: 0.6 + 0.8 * rnd(),
          size: [1.4, 0.6], color: [2.6, 3.0, 3.6], alpha: [1, 0], gravity: 0, drag: 0, turbulence: 4, shape: 'pixel', lit: false, blend: 'add' });
      }
    },
  };
  const tmpW = { x: 0, y: 0 };
  /** what lies within R of C (in the room, inside) frosts over; at most a few unbuilt facades are left out */
  function frostAt(C, R, sp) {
    const ICE = MATERIALS.hielo.id;
    let n = 0;
    for (const t of D.targets) {
      if (t._launched || n > 28 || (sp.in ? t.room !== sp.id : t.room)) continue;
      const tz = (t.zFront + t.zBase) / 2;
      if (Math.abs(tz - C[2]) > R + 30 && !(t.kind === 'building' && C[2] < t.zBase + 10 && C[2] > t.zFront - R)) continue;
      const dx = Math.max(t.X0 - C[0], 0, C[0] - t.X1), dy = Math.max(t.Y0 - C[1], 0, C[1] - t.Y1);
      if (dx * dx + dy * dy > R * R || (!t.ready && t.fw * t.fh > 60000)) continue;
      t.prepare();
      n++;
      if (t.loose) t.loose = { ...t.loose, brk: 40, material: 'hielo', screen: false, swing: false };
      t.worldToTexel(C[0], C[1], tmpW);
      t.frost(tmpW.x, tmpW.y, R / t.texelWorld, ICE, rnd);
    }
  }

  const pulse = {
    key: 10, id: 'pulso', glyph: '電', name: 'PULSO EM', cool: 4, desc: 'Apaga luces y neones; las pantallas se funden.',
    use() {
      const sp = S, [hx, hy] = hand(), R = 520 * sp.k + 80;
      kick({ flash: -0.5, shake: 0.6, punch: -1.5 });
      fx.zap(hx, hy, sp.z - 4, [0.6, 0.8, 1.3], 2.2);
      // the ring of the pulse running out
      if (!busy()) for (let n = 0; n < 60; n++) {
        const a = (n / 60) * Math.PI * 2;
        scene.spawn({ x: hx, y: hy, z: sp.z - 6, vx: Math.cos(a) * R * 1.6, vy: Math.sin(a) * R * 0.9, life: 0.5, size: [2, 1], color: [2.0, 2.8, 4.0], alpha: [1, 0],
          gravity: 0, drag: 1.5, turbulence: 0, shape: 'pixel', lit: false, blend: 'add' });
      }
      const off = (on, back) => { later(back, () => on(0.3)); later(back + 0.08, () => on(0)); later(back + 0.2, () => on(0.6)); later(back + 0.27, () => on(0)); later(back + 0.45, () => on(1)); };
      // the lights (not the player's own) go out with a stutter and come back flickering
      for (const l of scene.lights) {
        if (l === game.avatar.fill || l._emp || !l.enabled || Math.hypot(l.x - hx, l.y - hy) > R) continue;
        l._emp = true;
        const i0 = l.intensity, d = Math.hypot(l.x - hx, l.y - hy) / R * 0.3;
        later(d, () => { l.intensity = i0 * 2.5; });
        later(d + 0.05, () => { l.enabled = false; });
        off((k) => { l.enabled = k > 0; l.intensity = i0 * Math.max(k, 0.01); if (k === 1) l._emp = false; }, d + 4 + 2 * rnd());
      }
      // the neons and the screens fizz (the screens crack)
      const arcs = [];
      for (const t of D.targets) {
        const glows = t.kind === 'sign' || t.kind === 'screen' || (t.loose && t.loose.screen);
        if (!glows || t._launched || (sp.in ? t.room !== sp.id : t.room)) continue;
        const c = center(t), dist = Math.hypot(c[0] - hx, c[1] - hy), d = dist / R * 0.3;
        if (dist > R) continue;
        later(d, () => { if (!busy()) fx.sparks(c[0], c[1], c[2] - 2, 6, [2, 2.6, 3.6], 120, 0.5); });
        if (t.kind === 'screen' || (t.loose && t.loose.screen)) later(d + 0.1, () => { t.prepare(); t.worldToTexel(c[0], c[1], tmpW); t.crack(Math.max(0, Math.min(t.fw - 1, tmpW.x)), Math.max(0, Math.min(t.fh - 1, tmpW.y)), rnd, 0.5); });
        if (arcs.length < 6 && rnd() < 0.5) arcs.push(c);
      }
      // and every glow of the city round it goes dark - neons, screens, lit windows (the sprites' own glow) - and
      // comes back a few seconds later, flickering
      const dark = [];
      for (const L of scene.layers) {
        if (L.z < -100 || L === fxLayer || L === game.avatar.layer || (game.weapon && L === game.weapon.layer) || /^(escombros|poderes|meteorito|player|shots)/.test(L.name)) continue;
        const pz = parallax(L.z);
        for (const s0 of L.sprites) {
          if (s0._emp || !s0.visible || s0._dead || s0.emissive === 0) continue;
          const dist = Math.hypot(s0.x / pz - hx, (s0.y / pz - hy) * 0.5);
          if (dist > R) continue;
          s0._emp = true;
          dark.push([s0, s0.emissive === undefined ? 1 : s0.emissive, dist / R * 0.35, 4 + 2 * rnd() + dist / R]);
        }
      }
      let tt = 0;
      effects.push({
        update(dt) {
          tt += dt;
          let live = false;
          for (const [s0, e0, t0, t1] of dark) {
            const u = tt - t1, k = tt < t0 ? 1 : u < 0 ? 0.03 : u < 0.08 ? 0.4 : u < 0.2 ? 0.03 : u < 0.27 ? 0.7 : u < 0.45 ? 0.03 : 1;
            s0.emissive = e0 * k;
            if (u < 0.45) live = true; else s0._emp = false;
          }
          return live;
        },
      });
      // a few arcs from the hand to what it kills
      let life = 0.3;
      if (arcs.length) effects.push({ update(dt) { life -= dt; for (const c of arcs) if (rnd() < 0.6) bolt(hx, hy, c[0], c[1], [0.7, 0.85, 1.4]); return life > 0; } });
    },
  };

  // ---------------------------------------------------------------------------------------------- the weather
  // (the street's rain and wind before any weather power: saved when the first starts, put back when the last ends,
  // however they overlap)
  const W = { n: 0, rain: 0, rainWind: 0, smoke: 5 };
  const weatherOn = () => {
    if (W.n++ === 0) { const r = scene.rain; W.rain = r ? r.intensity || 0 : 0; W.rainWind = r ? r.wind || 0 : 0; W.smoke = sys.smoke ? sys.smoke.wind : 5; }
  };
  const weatherOff = () => {
    if (--W.n > 0) return;
    W.n = 0;
    const r = scene.rain;
    if (r) { r.intensity = W.rain; r.wind = W.rainWind; }
    if (sys.smoke) sys.smoke.wind = W.smoke;
  };
  const thunder = {
    key: 11, id: 'tormenta-local', glyph: '嵐', name: 'TEMPORAL', cool: 4, desc: 'Una nube negra sobre la mira: aguacero y rayos.',
    use() {
      const sp = S, T = target(), dir = sideOf(T);
      const C = T ? [T.x, sp.in ? sp.z + 20 : Math.max(-20, Math.min(40, T.z))] : [P.x + dir * 260 * sp.k, sp.in ? sp.z + 20 : 20];
      const top = sp.in ? sp.top - 6 : 430, dur = 6.5, R = 170 * sp.k + 40, rain = scene.rain;
      weatherOn();
      const r0 = W.rain;
      let t = 0, next = 0.5, puff = 0;
      kick({ flash: -0.3, shake: 0.2 });
      effects.push({
        update(dt) {
          t += dt; S = sp;
          const k = Math.min(1, t / 0.8) * Math.min(1, Math.max(0, (dur - t) / 1));
          if (rain) rain.intensity = Math.max(rain.intensity || 0, r0 + (Math.max(r0, 1.2) - r0) * k);
          // the cloud: dark billows churning up high (particles: they leave no lasting veil)
          if ((puff += dt) > 0.18) {
            puff = 0;
            if (!busy()) for (let n = 0; n < 3; n++) scene.spawn({ x: C[0] + (rnd() - 0.5) * R * 1.4, y: top - rnd() * 50, z: C[1] - 4, vx: (rnd() - 0.5) * 30, vy: (rnd() - 0.5) * 8, life: 1.6, size: [30, 80], color: [0.05, 0.05, 0.07], alpha: [0.7 * k, 0], gravity: 0, drag: 1, turbulence: 20, shape: 'soft', lit: true, blend: 'alpha' });
          }
          // the strikes: one thing after another under the cloud
          if (t > next && k > 0.4) {
            next = t + 0.35 + 0.45 * rnd();
            const q = nearest(near(C[0] + (rnd() - 0.5) * R, 60, R * 0.7, null).filter((u) => !u._launched && u.kind !== 'cable'), C[0] + (rnd() - 0.5) * R, 120);
            const c = q ? center(q) : [C[0] + (rnd() - 0.5) * R, 4, C[1]];
            const hx = c[0], hy = q ? Math.min(c[1] + (q.Y1 - q.Y0) * 0.3, q.Y1) : 4;
            let life = 0.14;
            effects.push({ update(d2) { life -= d2; bolt(hx + (rnd() - 0.5) * 40, top, hx, hy, [0.8, 0.85, 1.3]); return life > 0; } });
            fx.glowLight(hx, Math.max(hy, 40), c[2] - 20, [0.7, 0.8, 1.2], 6, 420 * sp.kr, 0.12);
            D.explode({ x: hx, y: hy, z: c[2], radius: 28 * sp.kr + 6, energy: 130 * sp.e, color: COL.thunder });
            if (q) D.impact({ x: hx, y: hy, z: c[2], dir: [0, -1, 0], energy: 80, target: q });
            if (rnd() < 0.3) fx.fire(hx, Math.max(2, hy - 4), c[2], 3 + 3 * rnd(), 0.6);
            kick({ flash: 0.35, shake: 0.35 });
          }
          if (t < dur) return true;
          weatherOff();
          return false;
        },
      });
    },
  };

  const hail = {
    key: 12, id: 'granizo', glyph: '雹', name: 'GRANIZO', cool: 3.5, desc: 'Granizo sobre la zona: acribilla las fachadas.',
    use() {
      const sp = S, T = target(), dir = sideOf(T);
      const C = T ? [T.x, sp.in ? sp.z + 20 : Math.max(-20, Math.min(40, T.z))] : [P.x + dir * 220 * sp.k, sp.in ? sp.z + 20 : 20];
      const W = 150 * sp.k + 30, top = sp.in ? sp.top : 460, dur = 3.2, ICE = MATERIALS.hielo.id;
      let t = 0, acc = 0, hits = 0;
      kick({ shake: 0.2 });
      effects.push({
        update(dt) {
          t += dt; S = sp;
          const k = Math.min(1, t / 0.4) * Math.min(1, Math.max(0, (dur - t) / 0.6));
          // the falling hail (fast white streaks) and its balls of ice, that bounce and burst
          if (!busy()) for (let n = 0; n < 8 * k; n++) scene.spawn({ x: C[0] + (rnd() - 0.5) * W * 2, y: top * (0.6 + 0.4 * rnd()), z: C[1] - 6 - rnd() * 20, vx: 40, vy: -900, life: 0.7,
            size: [1.6, 1.2], color: [2.2, 2.5, 3], alpha: [1, 0.6], gravity: 300, drag: 0, turbulence: 0, shape: 'pixel', lit: false, blend: 'add' });
          acc += dt * 26 * k;
          while (acc >= 1) {
            acc -= 1;
            const w = 2 + Math.floor(rnd() * 3), px = new Uint8Array(w * w * 12);
            for (let i = 0; i < w * w; i++) { const o = i * 12, g = 200 + 40 * rnd(); px[o] = g * 0.85; px[o + 1] = g * 0.93; px[o + 2] = g; px[o + 3] = 255; px[o + 4] = 128; px[o + 5] = 128; px[o + 6] = 220; px[o + 7] = 8; }
            sys.queuePiece({ w, h: w, px, mat: ICE, x: C[0] + (rnd() - 0.5) * W * 2, y: top * 0.5, z: C[1] - rnd() * 30, tw: 1, brk: 60 }, 30 + (rnd() - 0.5) * 40, -650, (rnd() - 0.5) * 20, (rnd() - 0.5) * 10);
            // and it riddles what is under it: the facades, the stalls, the awnings
            const x = C[0] + (rnd() - 0.5) * W * 2, y = 10 + rnd() * (sp.in ? sp.top * 0.8 : 260);
            D.impact({ x, y, z: sp.in ? sp.back - 10 : (rnd() < 0.5 ? 36 : 14), dir: [0.1, -1, 0], energy: 20, radius: 3 });
            hits++;
          }
          game.director.shake(0.02 * k);
          return t < dur;
        },
      });
    },
  };

  const hurricane = {
    key: 13, id: 'huracan', glyph: '颶', name: 'HURACÁN', cool: 4, desc: 'Viento huracanado: arrastra todo calle abajo.',
    use() {
      const sp = S, T = target(), dir = sideOf(T), dur = 4.5, X0 = P.x, span = 700 * sp.k + 100, rain = scene.rain;
      weatherOn();
      const w0 = W.rainWind, smoke0 = W.smoke;
      let t = 0, next = 0, torn = 0;
      kick({ shake: 0.4 });
      effects.push({
        update(dt) {
          t += dt; S = sp;
          const k = Math.min(1, t / 0.7) * Math.min(1, Math.max(0, (dur - t) / 0.8));
          if (sys.smoke) sys.smoke.wind = smoke0 + dir * 140 * k;
          if (rain) rain.wind = w0 + dir * 1.6 * k;
          // everything loose is swept down the street
          for (const i of phys.near(X0 + dir * span * 0.3, 60, sp.z + 20, span, 220)) {
            const b = phys.body(i);
            if (!b || b.kind === 1) continue;
            phys.wake(i);
            phys.vel(i, b.vx + dir * 1500 * k * dt * sp.e, b.vy + 260 * k * dt, b.vz);
          }
          // awnings, signs, litter, stalls are torn off and flung
          if (t > next && torn < (busy() ? 8 : 24) && k > 0.5) {
            next = t + 0.1;
            const q = nearest(near(X0 + dir * (60 + rnd() * span * 0.6), 40, span * 0.4, { cloth: 1, sign: 1, prop: 1, fixture: 1 }).filter((u) => u.loose || u.kind === 'cloth' || liftable(u)), X0 + dir * 80, 40);
            if (q) { toss(q, [dir * (500 + 300 * rnd()) * sp.e, 160 + 160 * rnd(), (rnd() - 0.5) * 40]); torn++; }
          }
          // the wind itself: grit and drops streaking past
          if (!busy()) for (let n = 0; n < 10 * k; n++) scene.spawn({ x: X0 - dir * span * 0.6 + rnd() * span * 0.2 * dir, y: rnd() * 300, z: sp.z - 10 - rnd() * 40, vx: dir * (1200 + 600 * rnd()), vy: -40 + 80 * rnd(),
            life: 0.9, size: [1.6, 1.2], color: [0.55, 0.6, 0.62], alpha: [0.7, 0], gravity: 0, drag: 0, turbulence: 20, shape: 'pixel', lit: true, blend: 'alpha' });
          game.director.shake(0.04 * k);
          if (t < dur) return true;
          weatherOff();
          return false;
        },
      });
    },
  };

  const list = [stomp, meteor, ray, storm, implode, dash, tele, tornado, freeze, pulse, thunder, hail, hurricane];
  let active = 0;                   // 0 = the carbine, 1..6 a power
  const cool = new Array(list.length + 1).fill(0);

  // the game's arsenal, if asked (o.arsenal), does the picking, the trigger and the HUD (see the header)
  const arsenal = o.arsenal && game.arsenal && typeof game.arsenal.register === 'function' ? game.arsenal : null;
  if (arsenal) {
    for (const p of list) {
      arsenal.register({ id: 'poder-' + (p.id || p.key), key: p.key <= 6 ? String(p.key) : null, name: p.name, glyph: p.glyph, desc: p.desc,
        fire: (ctx) => use(p.key, ctx), hold: (dt, ctx) => aim(ctx), release: () => { if (p.key === tele.key) held.last = -1e9; } });
    }
  }

  // ---------------------------------------------------------------------------------------------- HUD
  let hud = null;
  function drawHud() {
    if (!hud) return;
    hud.innerHTML = [{ key: 0, glyph: '銃', name: 'CARABINA' }, ...list].map((p) => {
      const on = p.key === active;
      return `<span style="padding:2px 6px;margin-right:4px;border:1px solid ${on ? '#7ff' : 'transparent'};color:${on ? '#dff' : '#7a9'};${on ? 'text-shadow:0 0 6px #4ff;' : ''}">${p.key} ${p.glyph} ${p.name}</span>`;
    }).join('');
  }
  if (!arsenal && o.hud !== false && typeof document !== 'undefined') {
    hud = document.createElement('div');
    hud.style.cssText = 'position:fixed;left:8px;bottom:8px;font:11px monospace;letter-spacing:1px;pointer-events:none;'
      + 'background:rgba(0,4,8,0.45);padding:4px 6px;border-radius:2px;z-index:5;';
    document.body.appendChild(hud);
    drawHud();
  }

  function select(i) { active = i === active ? 0 : Math.max(0, Math.min(list.length, i)); drawHud(); }
  /** the live aim while the trigger is held (the game's ctx: { target: {x, y, z}, aim: [dx, dy], ... }) */
  function aim(ctx) { if (ctx) aimCtx = ctx; if (held.live) { held.last = game.time; held.used = true; } }
  function use(i = active, ctx = null) {
    const p = list[i - 1];
    if (!p || cool[i] > 0) return false;
    if (game.rooms && game.rooms.phase && game.rooms.phase !== 'street' && game.rooms.phase !== 'inside') return false;
    space();
    aimCtx = ctx;
    cool[i] = p.cool;
    p.use();
    return true;
  }

  // ---------------------------------------------------------------------------------------------- input + update
  let padPrev = [false, false];
  if (!arsenal && o.keys !== false && typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const m = /^(Digit|Numpad)([0-9])$/.exec(e.code);
      if (m) select(Number(m[2]));
      if (e.code === 'Backquote') select(0);
    });
  }
  game.abilities.push({
    name: 'poderes',
    update(dt) {
      for (let i = 0; i < cool.length; i++) cool[i] -= dt;
      const pads = !arsenal && o.keys !== false && typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
      const pad = pads && [...pads].find((q) => q && q.connected);
      if (pad) {
        const lb = !!(pad.buttons[4] && pad.buttons[4].pressed), rb = !!(pad.buttons[5] && pad.buttons[5].pressed);
        if (lb && !padPrev[0]) select((active + list.length) % (list.length + 1));
        if (rb && !padPrev[1]) select((active + 1) % (list.length + 1));
        padPrev = [lb, rb];
      }
      // with a power picked the trigger is the power's (the carbine, updated after the abilities, does not fire)
      const sh = game.input.a.shoot;
      if (active > 0 && !arsenal) {
        if (sh.pressed && P.control) use(active);
        sh.held = false; sh.pressed = false;
      }
      // the running effects (beams, the meteor, the implosion, the dash); the bars are redrawn every frame
      for (const s of bars) s.visible = false;
      barN = 0;
      for (let i = effects.length - 1; i >= 0; i--) if (!effects[i].update(dt)) effects.splice(i, 1);
      // the throws due: at most ~1.2 ms of them per step (a slab not built yet is built a little at a time first)
      const t0 = performance.now();
      for (let i = 0; i < throws.length && performance.now() - t0 < 1.2; i++) {
        const q = throws[i];
        if (q.at > game.time) continue;
        if (!q.t.ready && !q.t.prepareSome(0.8)) continue;
        D.launch(q.t, q.v);
        throws.splice(i--, 1);
      }
    },
  });

  return { list, get active() { return active; }, select, use, aim, kick, get hud() { return hud; } };
}
