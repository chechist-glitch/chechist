// AZAHAR game - the CAMERA DIRECTOR: turns what the player does into a camera with the weight of a film camera.
// Every channel is a damped spring (springs.js) chasing a target, so nothing snaps; every number is in
// DIRECTOR_TUNING and can be changed live (director.tune).
//
//   FOLLOW   x chases the player plus a LEAD (anticipation): the frame drifts ahead of where we are going, slowly,
//            so a change of direction is felt before it is seen. y follows the ground lazily (and only partly
//            during a jump, so jumps read as jumps).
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
  // framing (the base camera: low, looking up, soft fisheye)
  y: 36, shiftY: -46, zoom: 1.58, pitch: 11, fisheye: 0.16,
  followFreq: 1.6, followZeta: 0.95,           // x follow spring (Hz, damping)
  lead: 52, leadIdle: 22, leadFreq: 0.45,      // look-ahead px when moving / standing (towards facing)
  yFollow: 0.55, yFollowAir: 0.25, yFreq: 0.9, // share of the player's height the camera follows
  // dutch angle at rest (degrees, towards the facing) and roll into the motion (degrees at full run speed)
  dutch: 1.8, roll: 2.2, rollFreq: 0.7, rollZeta: 0.6,
  // orbit (degrees of yaw at full run speed; the camera slides back so the player's plane stays put)
  orbit: 4.2, orbitFreq: 0.45, orbitZeta: 0.85, orbitPivotZ: 0,
  // zoom (fractions of the base zoom)
  zoomRun: -0.04, zoomAir: 0.035, zoomAim: 0.05, zoomFreq: 1.1, zoomZeta: 0.9,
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
  craneAfter: 1.6, cranePitch: 5.5, craneZoom: 0.12, craneY: 10, craneFreq: 0.22, craneBack: 0.7,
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
  };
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
      for (const k of ['orbit', 'zoom', 'punch', 'pitch', 'run', 'air', 'aim', 'crane']) S[k].snap(0);
      S.roll.snap(T.dutch * (sub.facing || 1));
      S.focus.snap(sub.z || 0); S.zone.snap(1);
      last = sub;
    },
    /** Zoom punch: kind 'jump' | 'shoot' | 'land' (k scales it, default 1). */
    punch(kind, k = 1) {
      let v = kind === 'jump' ? T.punchJump : kind === 'shoot' ? T.punchShoot : kind === 'land' ? T.punchLand : 0;
      if (kind === 'shoot') { if (time - lastShot < T.burstGap) v = 0; lastShot = time; }
      S.punch.kick(v * k);
      if (kind === 'shoot') shaker.add(T.shakeShoot * k);
      if (kind === 'land') shaker.add(T.shakeLand * k);
    },
    /** Add camera trauma (0..1). */
    shake(k) { shaker.add(k); },
    /**
     * A camera hit for big moments (powers, blasts): trauma 0..1 and a zoom punch, as a fraction of the zoom
     * (0.05 = 5 % in for a moment; it overshoots and settles; negative = a kick out).
     */
    hit(shake = 0, zoom = 0) { if (shake > 0) shaker.add(shake); if (zoom) S.punch.kick(zoom * 32); },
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
      // vertical: follow the ground, less while airborne
      const yk = sub.grounded ? T.yFollow : T.yFollowAir;
      S.y.target = T.y + sub.y * yk + (sub.sight ? clamp((sub.sight.y - sub.y - 40) * T.sightLeadY, -25, 45) : 0);
      S.roll.target = T.dutch * sub.facing + T.roll * vn;
      S.orbit.target = T.orbit * vn;
      S.run.target = Math.min(1, Math.abs(vn) * (sub.running ? 1.2 : 0.6));
      S.air.target = sub.grounded ? 0 : 1;
      S.aim.target = sub.aiming ? 1 : 0;
      S.zoom.target = T.zoomRun * S.run.value + T.zoomAir * S.air.value + T.zoomAim * S.aim.value;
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
      const a = S.orbit.value * DEG;
      const pivotD = CAM_D + T.orbitPivotZ + (sub.z || 0);
      let x = S.x.value - Math.sin(a) * pivotD;
      const cr = S.crane.value;
      let y = S.y.value - T.craneY * cr, zoom = T.zoom * (1 + S.zoom.value) * (1 + S.punch.value) * (1 - T.craneZoom * cr);
      let pitch = T.pitch + S.pitch.value + T.cranePitch * cr;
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
      cam.roll = S.roll.value * (1 - m * 0.6) * DEG + shakeNow.roll;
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
      Object.assign(cam, { zoom: T.zoom * 0.9, shiftY: T.shiftY, pitch: (T.pitch + Math.max(T.pitchVy, T.cranePitch) + 1.2) * DEG,
        yaw: (T.orbit + 0.3) * DEG, roll: (T.dutch + T.roll * 1.3 + T.shakeRoll * 0.5) * DEG, fisheye: T.fisheye + T.fisheyeRun });
      const need = r.lensNeed(cam);
      engine.reserveLens(need.x, need.y);
      return need;
    },
  };
  return dir;
}

export { smoothstep };
