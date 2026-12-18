// AZAHAR game - the CAMERA DIRECTOR: turns what the player does into a camera with the weight of a film camera.
// Every channel is a damped spring (springs.js) chasing a target, so nothing snaps; every number is in
// DIRECTOR_TUNING and can be changed live (director.tune).
//
//   FOLLOW   an OPERATOR a step behind: x chases the player on a slow spring, so the frame lets the player get
//            ahead when they set off and catches up (a hint past) when they stop - never losing them: the player is
//            kept within keepIn of the half width from the centre. A small lead towards the facing; y follows the
//            ground lazily (and only partly during a jump, so jumps read as jumps).
//   WIDE     the base shot is far back (zoom 0.62, the frame raised: the street in its lower third) and ORBITED: swung round to the player's right (orbitBase), it
//            looks back along the street at an angle, the planes sliding past each other. The lens budget is shared
//            out (a wide field makes every turn of the lens cost more margin): a gentler tilt up and fisheye, a
//            smaller orbit when running, and the lens margins raised to 0.52 (reserve()).
//   REVEAL   a big blast (an 'explode' of energy >= 90, or a camera hit that shakes hard) pulls the camera far back
//            and up for a moment - look what you did - then it comes back on a slow spring.
//   INTEREST the OPERATOR'S ZOOM plays by itself, slowly: things happening (a jump, a burst, a hit, a blast)
//            raise an interest that fades in ~1.4 s and pushes in; standing still by something interesting pushes
//            in; running pulls out. It moves on a slow spring, never in a jump.
//   HANDHELD a camera on a shoulder, very light: slow wander of roll, pitch, sideways (travelling) and up and down
//            (pedestal) and a breath of zoom, from incommensurate sines; handheld = its intensity (0 = locked off).
//   DUTCH    a small resting tilt of the horizon towards the side the player faces (a dutch angle); it swings over
//            through the spring when the player turns round.
//   ROLL     on top of it the horizon leans into the motion (roll towards the side we move to) and swings back with
//            a little overshoot when we stop.
//   ORBIT    moving sideways swings the camera around the player: cam.x slides back by D sin(a) and the lens turns
//            by yaw = a (lens.js: an exact homography). The player stays put on screen while the planes behind
//            slide one way and the foreground the other: the street turns a little, real parallax.
//   ZOOM     a soft punch-in on jump (a kick to a spring: it overshoots and settles) that stays a little in while
//            airborne; pushed in while aiming, with a kick on the first shot of a burst only (held fire does not
//            pump); a small dip on landing; a touch wider when running.
//   SHAKE    camera trauma (cinecam.js createShake) on shots, landings and the 'shake' event of other systems.
//   FOCUS    engine.post focus zone (atmos.js depth of field): sharp on the player's plane; running shortens the
//            zone behind (the street goes soft); standing still for a moment RACKS the focus to the most
//            interesting thing nearby (a point of interest, else the shop windows), moving again racks back;
//            entering a shop racks from the player to the room. Running also opens the far blur (more bokeh).
//   LENS     the house style: a low camera (about knee height) looking up (contrapicado), soft fisheye.
//   SIGHT    with the mouse / right stick (aim.js) the frame drifts a little towards the sight (no more than ~3 m,
//            slowly: it must not swim) and the focus goes to the depth of what is under it, the zone wide enough to
//            keep the player in focus too; the rest moves (crane, rack) wait while the sight moves.
//   CRANE    standing still for a while the camera sinks a little, tilts further up and widens, slowly, to show the
//            towers over the street; it comes back as soon as the player moves.
//
//   const dir = createDirector(engine, { pois: [{ x, z, r, weight }] });
//   every simulation step:  dir.update(dt, t, subject)   subject = player-like { x, y, vx, vy, facing, grounded,
//                                                       running, still, aiming, z }
//   before drawing:         dir.apply()                 writes engine.camera and the focus of engine.post
//   (or, interpolating between two simulation steps: p0 = dir.pose(), step, p1 = dir.pose(), dir.write(p0, p1, alpha))
//   events:                 dir.punch('jump' | 'shoot' | 'land', k)   dir.shake(k)
//   framing override:       dir.frame({ x, y, zoom, focusZ, pitch, follow }) / dir.frame(null)  (shops)

import { spring, clamp, lerp, smoothstep } from './springs.js';
import { createShake } from '../engine/cinecam.js';
import { CAM_D } from '../constants.js';

const DEG = Math.PI / 180;

export const DIRECTOR_TUNING = {
  // framing (the base camera: far back, low, looking up at the city, soft fisheye)
  y: 40, shiftY: 80, zoom: 0.62, pitch: 7, fisheye: 0.11,
  followFreq: 0.95, followZeta: 0.85,          // x follow spring (Hz, damping): the operator a step behind
  keepIn: 0.34,                                // the player never further from the centre than this x half width
  lead: 18, leadIdle: 10, leadFreq: 0.45,      // look-ahead px when moving / standing (towards facing)
  yFollow: 0.55, yFollowAir: 0.25, yFreq: 0.55, // share of the player's height the camera follows
  // the operator's zoom (fractions of the zoom): interest pushes in, standing by a point of interest pushes in,
  // running pulls out; interest kicks (0..1) and its fade (s); the spring's speed (Hz)
  opIn: 0.22, opPoi: 0.16, opRun: 0.12, opJump: 0.35, opShoot: 0.3, opHit: 0.7, opDecay: 1.4, opFreq: 0.28,
  // handheld: intensity, and at 1 the wander of roll / pitch (degrees), sideways / up-down (px) and zoom (fraction)
  handheld: 1, hhRoll: 0.4, hhPitch: 0.25, hhX: 4, hhY: 3, hhZoom: 0.006,
  // dutch angle at rest (degrees, towards the facing) and roll into the motion (degrees at full run speed)
  dutch: 1.8, roll: 1.8, rollFreq: 0.7, rollZeta: 0.6,
  // orbit (degrees of yaw at full run speed; the camera slides back so the player's plane stays put)
  orbit: 2.5, orbitFreq: 0.45, orbitZeta: 0.85, orbitPivotZ: 0,
  orbitBase: -6,                               // a resting orbit (degrees; - = the camera swings to the player's right)
  lensMargin: 0.52,                            // lens margins (fraction) the director reserves: room for the orbit
  // reveal: zoom out (fraction), lift (px), extra tilt up (degrees), how long it holds (s), its spring (Hz)
  revealZoom: 0.4, revealUp: 40, revealPitch: 1.5, revealHold: 1.8, revealFreq: 0.55,
  // zoom (fractions of the base zoom)
  zoomRun: 0, zoomAir: 0.035, zoomAim: 0.03, zoomFreq: 1.1, zoomZeta: 0.9,
  punchJump: 1.3, punchShoot: 0.6, punchLand: -0.8, punchFreq: 3.0, punchZeta: 0.5,   // kicks (~4 %, ~1.5 %, ~-2.5 % of zoom)
  burstGap: 0.3,                               // seconds without shooting before a shot kicks the zoom again
  // shake (trauma 0..1)
  shakeShoot: 0.16, shakeLand: 0.42, shakePx: 4.5, shakeRoll: 1.2,
  // pitch reacts to the vertical motion (degrees per 1000 px/s of vy)
  pitchVy: 2.2, pitchFreq: 1.2,
  // focus (world z). zone around the focus depth: near / far extents; running shortens the far side
  focusNear: 26, focusFar: 40, runFar: 0.55, runDof: 0.6, runMaxFar: 0.6,   // runMaxFar: far blur cap x (1 + this) running
  rackAfter: 1.1, rackFreq: 0.55, rackBack: 1.5, rackZone: 0.7, // seconds still before racking; rack speed out / back;
  rackNear: 0.3,                               // zone x rackZone at the target; near blur x rackNear while racked
  poiRange: 260,                               // px: points of interest closer than this compete for the rack
  sightLead: 0.28, sightLeadMax: 120, sightLeadY: 0.2, sightFocus: 0.75,   // the frame towards the sight; focus share
  idleFocusZ: 38.4,                            // rack target with no point of interest: the shop windows
  fisheyeRun: 0.02,
  // crane at rest: seconds still before it starts, how far it goes (degrees of pitch, zoom fraction, px down)
  craneAfter: 1.6, cranePitch: 4, craneZoom: 0, craneY: 8, craneFreq: 0.22, craneBack: 0.7,
};

/** what a pose carries (dir.pose / dir.write) */
const CAM_FIELDS = ['x', 'y', 'zoom', 'shiftY', 'pitch', 'yaw', 'roll', 'fisheye'];
const POST_FIELDS = ['focusNear', 'focusFar', 'dof', 'dofNear', 'dofMaxFar'];

/**
 * @param {Object} engine
 * @param {Object} [o]
 * @param {Object} [o.tune]   overrides of DIRECTOR_TUNING
 * @param {{x:number, z:number, r?:number, weight?:number, y?:number}[]} [o.pois]  points of interest to rack to
 * @param {{x0:number, x1:number}} [o.bounds]  limits of the camera x
 * @param {number} [o.seed=7]
 */
export function createDirector(engine, o = {}) {
  const T = { ...DIRECTOR_TUNING, ...(o.tune || {}) };
  const post = engine.post;
  const base = { dof: post.dof === undefined ? 1 : post.dof, dofFar: post.dofFar, dofNear: post.dofNear, dofMaxFar: post.dofMaxFar };
  const S = {
    x: spring(0, { freq: T.followFreq, zeta: T.followZeta }),
    lead: spring(0, { freq: T.leadFreq, zeta: 1 }),
    y: spring(0, { freq: T.yFreq, zeta: 1 }),
    roll: spring(0, { freq: T.rollFreq, zeta: T.rollZeta }),
    orbit: spring(0, { freq: T.orbitFreq, zeta: T.orbitZeta }),
    zoom: spring(0, { freq: T.zoomFreq, zeta: T.zoomZeta }),
    punch: spring(0, { freq: T.punchFreq, zeta: T.punchZeta }),
    pitch: spring(0, { freq: T.pitchFreq, zeta: 1 }),
    focus: spring(0, { freq: T.rackFreq, zeta: 1 }),
    zone: spring(1, { freq: T.rackFreq, zeta: 1 }),
    run: spring(0, { freq: 1.2, zeta: 1 }),
    air: spring(0, { freq: 1.4, zeta: 1 }),
    aim: spring(0, { freq: 1.6, zeta: 1 }),
    crane: spring(0, { freq: T.craneFreq, zeta: 1 }),
    frameMix: spring(0, { freq: 0.9, zeta: 1 }),
    op: spring(0, { freq: T.opFreq, zeta: 1 }),
    reveal: spring(0, { freq: T.revealFreq, zeta: 1 }),
  };
  let revealUntil = -1, revealK = 0;
  let interest = 0, poiNear = 0;
  // the handheld wander: three slow incommensurate sines per channel, phases from the seed
  const ph = (i) => (((Math.sin((o.seed || 7) * 12.9898 + i * 78.233) * 43758.5453) % 1) + 1) % 1 * 6.2832;
  const wander = (t, ch) => Math.sin(t * 0.31 + ph(ch * 3)) * 0.55 + Math.sin(t * 0.67 + ph(ch * 3 + 1)) * 0.3 + Math.sin(t * 1.13 + ph(ch * 3 + 2)) * 0.15;
  const shaker = createShake({ seed: o.seed || 7, px: T.shakePx, roll: T.shakeRoll });
  let override = null, last = null, time = 0, shakeNow = { x: 0, y: 0, roll: 0, pitch: 0 };
  let poiNow = null, lastShot = -99;
  const now = {};

  const dir = {
    tune: T,
    springs: S,
    pois: o.pois || [],
    /** null, or { x0, x1 }: limits of cam.x (the frame never shows past the ends of the set) */
    bounds: o.bounds || null,
    /** the point of interest the focus is racked to (null = the player) */
    get rackedTo() { return poiNow; },
    /** Snap every spring to the subject (first frame, teleports). */
    snap(sub) {
      const lead = sub.facing * T.leadIdle;
      S.lead.snap(lead); S.x.snap(sub.x + lead); S.y.snap(T.y + sub.y * T.yFollow);
      for (const k of ['orbit', 'zoom', 'punch', 'pitch', 'run', 'air', 'aim', 'crane', 'op', 'reveal']) S[k].snap(0);
      interest = 0;
      S.roll.snap(T.dutch * (sub.facing || 1));
      S.focus.snap(sub.z || 0); S.zone.snap(1);
      last = sub;
    },
    /** Zoom punch: kind 'jump' | 'shoot' | 'land' (k scales it, default 1). */
    punch(kind, k = 1) {
      let v = kind === 'jump' ? T.punchJump : kind === 'shoot' ? T.punchShoot : kind === 'land' ? T.punchLand : 0;
      if (kind === 'shoot') { if (time - lastShot < T.burstGap) v = 0; else interest += T.opShoot; lastShot = time; }
      if (kind === 'jump') interest += T.opJump * k;
      S.punch.kick(v * k);
      if (kind === 'shoot') shaker.add(T.shakeShoot * k);
      if (kind === 'land') shaker.add(T.shakeLand * k);
    },
    /** Add camera trauma (0..1). */
    shake(k) { shaker.add(k); interest += Math.min(1, k) * 0.5; },
    /**
     * A camera hit for big moments (powers, blasts): trauma 0..1 and a zoom punch, as a fraction of the zoom
     * (0.05 = 5 % in for a moment; it overshoots and settles; negative = a kick out).
     */
    hit(shake = 0, zoom = 0) { if (shake > 0) { shaker.add(shake); interest += T.opHit * Math.min(1, shake); } if (zoom) S.punch.kick(zoom * 32); if (shake >= 0.85) dir.reveal(Math.min(1, shake)); },
    /** REVEAL: pull far back and up for a moment (a big blast: look what you did). k 0..1 (how far). */
    reveal(k = 1) { revealUntil = Math.max(revealUntil, time + T.revealHold); revealK = Math.max(revealK * (time < revealUntil ? 1 : 0), k); },
    /** Framing override (a shop interior): { x, y, zoom, focusZ, pitch, follow (0..1 of the player's x kept) }. */
    frame(f) { override = f ? { follow: 0.35, ...f } : null; },
    /**
     * One simulation step.
     * @param {number} dt @param {number} t
     * @param {{x:number, y:number, vx:number, vy:number, facing:number, grounded:boolean, running:boolean, still:number, z?:number}} sub
     */
    update(dt, t, sub) {
      if (!last) dir.snap(sub);
      last = sub; time = t;
      const runSpeed = 212;
      const vn = clamp(sub.vx / runSpeed, -1, 1);
      // anticipation: lead towards the facing, longer the faster we go
      S.lead.target = sub.sight ? clamp((sub.sight.x - sub.x) * T.sightLead, -T.sightLeadMax, T.sightLeadMax)
        : sub.facing * lerp(T.leadIdle, T.lead, Math.min(1, Math.abs(vn) * 1.4));
      S.x.target = sub.x + S.lead.value;
      // vertical: follow the ground, less while airborne; climbing or hanging (player.support) all of it, and more
      // of it the higher the player is (balconies, roofs: the frame must not lose them)
      const climbing = sub.support === 'hang' || sub.support === 'climb';
      const yk = climbing ? 1 : lerp(sub.grounded ? T.yFollow : T.yFollowAir, 1, clamp((sub.y || 0) / 160, 0, 1));
      S.y.target = T.y + sub.y * yk + (sub.sight ? clamp((sub.sight.y - sub.y - 40) * T.sightLeadY, -25, 45) : 0);
      S.roll.target = T.dutch * sub.facing + T.roll * vn;
      S.orbit.target = T.orbit * vn;
      S.run.target = Math.min(1, Math.abs(vn) * (sub.running ? 1.2 : 0.6));
      S.air.target = sub.grounded ? 0 : 1;
      S.aim.target = sub.aiming ? 1 : 0;
      S.zoom.target = T.zoomRun * S.run.value + T.zoomAir * S.air.value + T.zoomAim * S.aim.value;
      // the operator's zoom: interest (fading), a point of interest close while standing still, running
      interest = Math.min(1.5, interest) * Math.exp(-dt / T.opDecay);
      if (sub.still > 0.8) {
        poiNear = 0;
        for (const p of dir.pois) { const r = p.r || T.poiRange, d = Math.abs(p.x - sub.x); if (d < r) poiNear = Math.max(poiNear, (p.weight || 1) * (1 - d / r)); }
        poiNear = Math.min(1, poiNear) * Math.min(1, (sub.still - 0.8) / 1.5);
      } else poiNear = 0;
      S.reveal.target = time < revealUntil ? revealK : 0;
      S.op.target = (T.opIn * Math.min(1, interest) + T.opPoi * poiNear) * (1 - S.reveal.value) - T.opRun * S.run.value;
      S.pitch.target = clamp(sub.vy / 1000, -1, 1) * T.pitchVy;
      const resting = !override && sub.still > T.craneAfter;
      S.crane.target = resting ? 1 : 0;
      S.crane.freq = resting ? T.craneFreq : T.craneBack;
      // focus: player's plane, or a rack to the most interesting thing nearby once we stand still
      let fz = sub.z || 0, zone = 1;
      if (sub.sight) { fz = lerp(fz, sub.sight.z, T.sightFocus); zone = 1 + Math.abs(sub.sight.z - (sub.z || 0)) / 45; }
      poiNow = null;
      if (override && override.focusZ !== undefined) { fz = override.focusZ; zone = override.zone || T.rackZone; }
      else if (sub.still > T.rackAfter) {
        let best = null, bs = 0;
        for (const p of dir.pois) {
          const d = Math.abs(p.x - sub.x - sub.facing * 40);
          const r = p.r || T.poiRange;
          if (d > r) continue;
          const s = (p.weight || 1) * (1 - d / r);
          if (s > bs) { bs = s; best = p; }
        }
        poiNow = best;
        fz = best ? best.z : T.idleFocusZ;
        zone = T.rackZone;
      }
      S.focus.target = fz; S.zone.target = zone;
      S.focus.freq = S.zone.freq = zone < 1 ? T.rackFreq : T.rackBack;       // pulling back to the player is quicker
      // framing override blends in (shops)
      S.frameMix.target = override ? 1 : 0;
      for (const k in S) S[k].update(dt);
      shakeNow = shaker.sample(t, dt);
    },
    /** Write the camera (engine.camera) and the focus (engine.post) of this moment. */
    apply() { if (last) dir.write(dir.pose(now)); },
    /**
     * The camera and focus of this moment as plain numbers (no engine state touched).
     * @param {Object} [out]
     * @returns {{x:number, y:number, zoom:number, shiftY:number, pitch:number, yaw:number, roll:number, fisheye:number,
     *            focusNear:number, focusFar:number, dof:number, dofNear:number, dofMaxFar:number}}
     */
    pose(out = {}) {
      const sub = last, cam = out;
      if (!sub) return out;
      const m = S.frameMix.value, f = override || dir._lastOverride || null;
      if (override) dir._lastOverride = override;
      // orbit about a pivot on the player's plane: slide back by D sin(a), turn by a
      const a = (S.orbit.value + T.orbitBase) * DEG;
      const pivotD = CAM_D + T.orbitPivotZ + (sub.z || 0);
      let x = S.x.value - Math.sin(a) * pivotD;
      const cr = S.crane.value;
      const rv = S.reveal.value;
      let y = S.y.value - T.craneY * cr + T.revealUp * rv, zoom = T.zoom * (1 + S.zoom.value) * (1 + S.punch.value) * (1 - T.craneZoom * cr) * (1 + S.op.value) * (1 - T.revealZoom * rv);
      let pitch = T.pitch + S.pitch.value + T.cranePitch * cr + T.revealPitch * rv;
      // the operator never loses the player: within keepIn of the half width from the centre (street only)
      if (m < 0.5) {
        const halfW = (160 / zoom) * (engine.camera.aspect || 2.39) * (CAM_D + (sub.z || 0)) / CAM_D, keep = T.keepIn * halfW;
        x = Math.max(sub.x - keep, Math.min(sub.x + keep, x));
      }
      // handheld: a light shoulder camera (less of it on a shop's framing)
      const hh = T.handheld * (1 - 0.5 * m);
      let hr = 0, hp = 0;
      if (hh > 0) {
        x += T.hhX * hh * wander(time, 0); y += T.hhY * hh * wander(time, 1);
        hr = T.hhRoll * hh * wander(time, 2); hp = T.hhPitch * hh * wander(time, 3);
        zoom *= 1 + T.hhZoom * hh * wander(time, 4);
      }
      pitch += hp;
      if (f && m > 1e-4) {
        const fx = lerp(f.x, sub.x, f.follow);
        x = lerp(x, fx, m); y = lerp(y, f.y === undefined ? y : f.y, m);
        zoom = lerp(zoom, (f.zoom || zoom) * (1 + S.punch.value), m);
        if (f.pitch !== undefined) pitch = lerp(pitch, f.pitch, m);
      }
      if (dir.bounds) x = Math.max(dir.bounds.x0, Math.min(dir.bounds.x1, x));
      cam.x = x + shakeNow.x; cam.y = y + shakeNow.y; cam.zoom = zoom;
      cam.shiftY = T.shiftY;
      cam.pitch = (pitch + shakeNow.pitch / DEG) * DEG;
      cam.yaw = a * (1 - m * 0.7);
      cam.roll = (S.roll.value * (1 - m * 0.6) + hr) * DEG + shakeNow.roll;
      cam.fisheye = T.fisheye + T.fisheyeRun * S.run.value;
      // focus zone: around the focus depth; narrower while racked; running shortens it behind
      const fz = S.focus.value, zk = S.zone.value, run = S.run.value;
      out.focusNear = fz - T.focusNear * zk;
      out.focusFar = fz + T.focusFar * zk * (1 - T.runFar * run);
      out.dof = base.dof * (1 + T.runDof * run);
      out.dofMaxFar = base.dofMaxFar === undefined ? undefined : base.dofMaxFar * (1 + T.runMaxFar * run);
      const racked = Math.max(0, Math.min(1, (1 - zk) / Math.max(1e-3, 1 - T.rackZone)));
      out.dofNear = base.dofNear * (1 - (1 - T.rackNear) * racked);
      return out;
    },
    /**
     * Write a pose to engine.camera / engine.post; with a second pose and alpha (0..1), the blend of the two
     * (render interpolation between the last two simulation steps).
     */
    write(p0, p1 = p0, alpha = 1) {
      const cam = engine.camera, k = p1 === p0 ? 1 : alpha;
      for (const f of CAM_FIELDS) cam[f] = lerp(p0[f], p1[f], k);
      for (const f of POST_FIELDS) if (p1[f] !== undefined) post[f] = lerp(p0[f] === undefined ? p1[f] : p0[f], p1[f], k);
    },
    /** The largest lens margins the director can ask for (to reserve them once: no resize mid-game). */
    reserve() {
      const r = engine.renderer, cam = { ...engine.camera };
      if (r.lens && T.lensMargin > r.lens.maxMargin) r.lens.maxMargin = T.lensMargin;   // room for the orbit
      Object.assign(cam, { zoom: T.zoom * (1 - T.revealZoom), shiftY: T.shiftY, pitch: (T.pitch + Math.max(T.pitchVy, T.cranePitch) + 1.2) * DEG,
        yaw: (T.orbit + Math.abs(T.orbitBase) + 0.3) * DEG, roll: (T.dutch + T.roll * 1.3 + T.shakeRoll * 0.5) * DEG, fisheye: T.fisheye + T.fisheyeRun });
      const need = r.lensNeed(cam);
      engine.reserveLens(need.x, need.y);
      return need;
    },
  };
  return dir;
}

export { smoothstep };
