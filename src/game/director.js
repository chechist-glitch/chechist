// AZAHAR game - the CAMERA DIRECTOR: turns what the player does into a camera with the weight of a film camera.
// Every channel is a damped spring (springs.js) chasing a target, so nothing snaps; every number is in
// DIRECTOR_TUNING and can be changed live (director.tune).
//
//   FOLLOW   an OPERATOR a step behind: x chases the player on a slow spring, so the frame lets the player get
//            ahead when they set off and catches up (a hint past) when they stop - never losing them: the player is
//            kept within keepIn of the half width from the centre. A small lead towards the facing; y follows the
//            ground lazily (and only partly during a jump, so jumps read as jumps).
//   WIDE     the base shot is far back (zoom 0.72), low (hip height, y 20) and tilted up hard (pitch 12) and ORBITED: swung round to the player's right (orbitBase), it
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
//   ZOOM     every zoom pivots on the PLAYER (they keep their place on screen); a soft punch-in on jump (a kick to a spring: it overshoots and settles) that stays a little in while
//            airborne; pushed in while aiming, with a kick on the first shot of a burst only (held fire does not
//            pump); a small dip on landing; a touch wider when running.
//   SHAKE    camera trauma (cinecam.js createShake) on shots, landings and the 'shake' event of other systems.
//   FOCUS    the lens of engine.post (dof.js: focusZ, fStop): focused on the player's plane; running opens the
//            aperture (shallower focus, more bokeh); standing still for a moment RACKS the focus to the most
//            interesting thing nearby (a point of interest, else the shop windows), moving again racks back;
//            entering a shop racks from the player to the room. The pull runs in dioptres, like a focus puller's.
//   LENS     the house style: a low camera (about knee height) looking up (contrapicado), soft fisheye.
//   SIGHT    with the mouse / right stick (aim.js) the frame drifts a little towards the sight (no more than ~3 m,
//            slowly: it must not swim) and the focus goes to the depth of what is under it, the zone wide enough to
//            keep the player in focus too; the rest moves (crane, rack) wait while the sight moves.
//   CRANE    standing still for a while the camera sinks a little, tilts further up and widens, slowly, to show the
//            towers over the street; it comes back as soon as the player moves.
//   MODES    tune.mode: 'fija' a smooth dolly (no hand, level horizon, no lean or orbit in motion), 'operador' all of
//            the above (the default), 'mano' RUN AND GUN - a person running after the player with the camera:
//   HAND     he sees the player a moment late (handReact), runs with a top speed and limited acceleration and
//            braking, so the player gets away from him, he catches up in bursts (his push-off on each step) and
//            overshoots when they stop; every heel strike bobs the camera down, sways its roll to the side of the foot
//            and nods it (walking softly, running hard, a couple of dying steps when he stops); the horizon drifts
//            until he notices and puts it back; standing by an off-centre player he reframes with a clumsy jerk; a
//            big change of focus distance hunts (overshoots and searches back); jumps and climbs make him lift the
//            camera late and overshoot. handheld scales all of it (0 = locked off).
//   OPTIONS  DIRECTOR_OPTIONS lists every camera setting for the options menu; dir.get(key) / dir.set(key, v).
//   PRESET   dir.set('preset', 'carga') films the street EXACTLY as the loading screen (src/ui/loader_scene.js): zoom 1,
//            pitch 3, no roll, fisheye 0.08, a frontal shot (no orbit, no low angle), a light hand, no dynamic zoom
//            or reveal pulling out, the focus left to the lens zone; following the player and keeping the safe
//            frame. 'juego' puts every setting back. dir.onPreset(name, a) (the page) does the rest of the look:
//            exposure, bloom, vignette, focus zone, the screen's own resolution (a: how much of the preset, 0..1).
//            dir.setPreset(name, seconds) goes there smoothly: every setting blends, the page's look with it.
//   LOCK     dir.lock(cam) holds the camera on an exact shot (x, y, zoom, shiftY, pitch, roll, yaw, fisheye: the last
//            shot of the loading screen while the player sits waiting), written as it is - no hand, no shake, no
//            safe frame; dir.unlock(seconds) lets it go on a blend into the live camera (which kept following).
//   SAFE     the last word, after every effect (hits, hand, sight, zoom, orbit, reveal, lens): the whole player - and
//            the sight when it is near them - stays inside the frame less tune.safe of each edge. The frame slides
//            (across: x; up and down: the lens shift) and, if they cannot fit, widens. Measured with the real
//            projection (engine.project, the lens included), every drawn frame.
//   ACTION   the operator's zoom also reads the street: a lot happening round the player (blasts, collapses, cars,
//            people running: sub.action 0..1, game.js) pulls out to show it all; calm and still pushes in a little;
//            a narrow place (a room) has its own framing.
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
  // the mode ('fija' | 'operador' | 'mano', see MODES) and the strength of the camera hits / shakes and of the
  // moments of slow motion (game.cameraHit; 0 = none, 1 = as designed)
  mode: 'operador', hitScale: 1, slowMo: 1,
  // HAND (mode 'mano'): how late he reacts (s); his top speed, push-off and braking (px/s, px/s^2); the drift he lets
  // the player take before moving (fraction of the half width) and how far the player may get away (ditto); steps
  // per second walking / running; at a full run: bob (px), roll sway and pitch nod (degrees) per step, jolt
  // (trauma); the horizon drift he tolerates (degrees); seconds off-centre at rest before a clumsy reframe; focus
  // hunt (overshoot, fraction of the change); the damping of his vertical follow (low: he lifts late and overshoots)
  handReact: 0.22, handMaxV: 270, handAcc: 560, handBrake: 340, handDead: 0.1, handKeep: 0.44,
  handStepWalk: 1.7, handStepRun: 2.7, handBob: 4.2, handBobWalk: 1.4, handSway: 0.55, handNod: 0.4, handJolt: 0.09,
  handHorizon: 1.5, handReframe: 1.2, handHunt: 0.55, handLift: 0.55,
  // framing (the base camera: far back, LOW - at the hip or under it - looking up hard at the city, so the depth
  // of the layers, the balconies and what juts out over the street read; the lens shift keeps the player in frame)
  y: 20, shiftY: 30, zoom: 0.72, pitch: 12, fisheye: 0.11,
  followFreq: 0.95, followZeta: 0.85,          // x follow spring (Hz, damping): the operator a step behind
  keepIn: 0.34,                                // the player never further from the centre than this x half width
  lead: 18, leadIdle: 10, leadFreq: 0.45,      // look-ahead px when moving / standing (towards facing)
  yFollow: 0.55, yFollowAir: 0.25, yFreq: 0.55, // share of the player's height the camera follows
  // the operator's zoom (fractions of the zoom): interest pushes in, standing by a point of interest pushes in,
  // running pulls out; interest kicks (0..1) and its fade (s); the spring's speed (Hz)
  opIn: 0.08, opPoi: 0.16, opRun: 0.12, opJump: 0.35, opShoot: 0.3, opHit: 0.7, opDecay: 1.4, opFreq: 0.28,
  // the action round the player pulls out (fraction of the zoom at full action), calm pushes in (after calmAfter s)
  opAction: 0.32, opCalm: 0.1, calmAfter: 2.5,
  // the safe frame: share of the frame kept clear at each edge; the sight counts when this close to the player (px)
  safe: 0.15, safeSight: 260,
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
  // focus (world z) and f-number of the lens; running opens the aperture (f-number / (1 + runDof)); a focus zone
  // wider than 1 (the sight away from the player, a whole room inside a shop) stops down by as much
  fStop: 2, runDof: 0.35,
  rackAfter: 1.1, rackFreq: 0.55, rackBack: 1.5, rackZone: 0.7, // seconds still before racking; rack speed out / back
  poiRange: 260,                               // px: points of interest closer than this compete for the rack
  sightLead: 0.28, sightLeadMax: 120, sightLeadY: 0.2, sightFocus: 0.75,   // the frame towards the sight; focus share
  idleFocusZ: 38.4,                            // rack target with no point of interest: the shop windows
  fisheyeRun: 0.02,
  // crane at rest: seconds still before it starts, how far it goes (degrees of pitch, zoom fraction, px down)
  craneAfter: 1.6, cranePitch: 4, craneZoom: 0, craneY: 8, craneFreq: 0.22, craneBack: 0.7,
};

/** the zoom at which the frame is composed: other zooms pivot on the player (pose; a preset brings its own) */
const ZOOM_REF = DIRECTOR_TUNING.zoom;

/** the LOOK of the preset 'carga' (the page applies it: src/dev/play_entry.js dir.onPreset), the one source of
 *  these values: the loading screen ends on them too (src/ui/intro.js) */
export const PRESET_CARGA_LOOK = { exposure: 0.85, bloom: 0.3, vignette: 0.7, focusNear: -30, focusFar: 90, dofFar: 5, focusZ: null, fStop: 1.4 };

/** the camera of the loading screen (src/ui/loader_scene.js), as tune values: dir.set('preset', 'carga') */
export const PRESET_CARGA = {
  zoom: 1, zoomRef: 1, pitch: 3, fisheye: 0.08, fisheyeRun: 0, y: 84, shiftY: 0, orbit: 0, orbitBase: 0, dutch: 0, roll: 0,
  mode: 'operador', handheld: 0.25, opIn: 0, opPoi: 0, opCalm: 0, opAction: 0, opRun: 0, zoomRun: 0, zoomAir: 0, zoomAim: 0,
  revealZoom: 0, revealUp: 0, revealPitch: 0, cranePitch: 0, craneY: 0, craneZoom: 0, pitchVy: 0, sightLead: 0.12,
};

/** what a pose carries (dir.pose / dir.write) */
const CAM_FIELDS = ['x', 'y', 'zoom', 'shiftY', 'pitch', 'yaw', 'roll', 'fisheye'];
const POST_FIELDS = ['focusZ', 'fStop'];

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
  const dioptre = (z) => 1 / Math.max(CAM_D + z, 8);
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
    // the hand: steps (bob px, sway and nod degrees) and the horizon (degrees)
    bob: spring(0, { freq: 3.4, zeta: 0.42 }),
    sway: spring(0, { freq: 2.1, zeta: 0.38 }),
    nod: spring(0, { freq: 4.2, zeta: 0.45 }),
    hz: spring(0, { freq: 0.35, zeta: 0.6 }),
  };
  // the operator of mode 'mano': where he is, how fast he goes, his steps, his late view of the player (t, x, vx)
  const op = { x: 0, v: 0, phase: 0, foot: 1, hzT: 0, hzFix: -9, reframeT: -9, huntT: -9, huntA: 0, lastF: null, hist: [] };
  const halfW = (zoom, z) => (160 / zoom) * (engine.camera.aspect || 2.39) * (CAM_D + (z || 0)) / CAM_D;
  let revealUntil = -1, revealK = 0;
  let presetSaved = null;                          // the settings a preset replaced (dir.set('preset', ...))
  let blend = null;                                // a preset being blended in or out (dir.setPreset)
  let lockCam = null, lockK = 0, lockT = 0, lockDur = 0;   // an exact shot held (dir.lock) and its letting go
  const refOf = (v) => (v === undefined ? ZOOM_REF : v);
  let interest = 0, poiNear = 0;
  // the handheld wander: three slow incommensurate sines per channel, phases from the seed
  const ph = (i) => (((Math.sin((o.seed || 7) * 12.9898 + i * 78.233) * 43758.5453) % 1) + 1) % 1 * 6.2832;
  const wander = (t, ch) => Math.sin(t * 0.31 + ph(ch * 3)) * 0.55 + Math.sin(t * 0.67 + ph(ch * 3 + 1)) * 0.3 + Math.sin(t * 1.13 + ph(ch * 3 + 2)) * 0.15;
  const shaker = createShake({ seed: o.seed || 7, px: T.shakePx, roll: T.shakeRoll });
  const shake0 = { px: T.shakePx || 1, roll: T.shakeRoll || 1 };     // (the shaker was built at these: live scaling)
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
      Object.assign(op, { x: sub.x + lead, v: 0, hzT: 0, lastF: null }); op.hist.length = 0;
      for (const k of ['bob', 'sway', 'nod', 'hz']) S[k].snap(0);
      for (const k of ['orbit', 'zoom', 'punch', 'pitch', 'run', 'air', 'aim', 'crane', 'op', 'reveal']) S[k].snap(0);
      interest = 0;
      S.roll.snap(T.dutch * (sub.facing || 1));
      S.focus.snap(dioptre(sub.z || 0)); S.zone.snap(1);
      last = sub;
    },
    /** Zoom punch: kind 'jump' | 'shoot' | 'land' (k scales it, default 1). */
    punch(kind, k = 1) {
      let v = kind === 'jump' ? T.punchJump : kind === 'shoot' ? T.punchShoot : kind === 'land' ? T.punchLand : 0;
      if (kind === 'shoot') { if (time - lastShot < T.burstGap) v = 0; else interest += T.opShoot; lastShot = time; }
      if (kind === 'jump') interest += T.opJump * k;
      S.punch.kick(v * k);
      if (kind === 'shoot') shaker.add(T.shakeShoot * k * T.hitScale);
      if (kind === 'land') shaker.add(T.shakeLand * k * T.hitScale);
    },
    /** Add camera trauma (0..1). */
    shake(k) { shaker.add(k * T.hitScale); interest += Math.min(1, k) * 0.5; },
    /**
     * A camera hit for big moments (powers, blasts): trauma 0..1 and a zoom punch, as a fraction of the zoom
     * (0.05 = 5 % in for a moment; it overshoots and settles; negative = a kick out).
     */
    hit(shake = 0, zoom = 0) { if (shake > 0) { shaker.add(shake * T.hitScale); interest += T.opHit * Math.min(1, shake); } if (zoom) S.punch.kick(zoom * 32 * T.hitScale); if (shake >= 0.85) dir.reveal(Math.min(1, shake)); },
    /** a camera setting by key (DIRECTOR_OPTIONS): 'fov' is the vertical field of view in degrees, the rest are tune */
    get(key) { return key === 'fov' ? 2 * Math.atan(160 / (T.zoom * CAM_D)) / DEG : key === 'preset' ? (T.preset || 'juego') : T[key]; },
    /** null, or (name, a) => the page's part of a preset (exposure, bloom, focus, resolution): see PRESET */
    onPreset: null,
    /** hold the camera on an exact shot { x, y, zoom, shiftY, pitch, roll, yaw, fisheye } (see LOCK) */
    lock(cam) { lockCam = { ...cam }; lockK = 1; lockDur = 0; },
    /** let a held shot go, blending into the live camera in seconds */
    unlock(seconds = 1.6) { if (lockCam) { lockDur = Math.max(1e-3, seconds); lockT = 0; } },
    /** true while a shot is held (or being let go) */
    get locked() { return lockK > 0; },
    /** go to a preset ('carga' | 'juego') in seconds (0 = at once, as dir.set('preset', name)) */
    setPreset(name, seconds = 0) {
      const on = name === 'carga';
      if (!(seconds > 0)) { blend = null; dir.set('preset', on ? 'carga' : 'juego'); return; }
      if (!blend && on === (T.preset === 'carga')) return;
      const from = {}, to = {};
      if (on) {
        if (!presetSaved) { presetSaved = {}; for (const k in PRESET_CARGA) presetSaved[k] = T[k]; }
        for (const k in PRESET_CARGA) { from[k] = T[k]; to[k] = PRESET_CARGA[k]; }
      } else {
        for (const k in PRESET_CARGA) { from[k] = T[k]; to[k] = presetSaved ? presetSaved[k] : DIRECTOR_TUNING[k]; }
        presetSaved = null;
      }
      from.zoomRef = refOf(from.zoomRef); to.zoomRef = refOf(to.zoomRef);
      T.preset = on ? 'carga' : 'juego';
      blend = { from, to, t: 0, dur: seconds, on };
      if (on) dir.reserve();
    },
    /** set a camera setting by key (DIRECTOR_OPTIONS); lens settings re-reserve the lens margins */
    set(key, v) {
      // while a preset is on, its own settings are kept for when it goes off (the menu re-applies saved values)
      if (presetSaved && key !== 'preset') {
        const k = key === 'fov' ? 'zoom' : key, val = key === 'fov' ? 160 / (CAM_D * Math.tan(clamp(+v, 10, 150) * DEG / 2)) : key === 'mode' ? v : +v;
        if (k in PRESET_CARGA) { presetSaved[k] = val; return; }
      }
      if (key === 'fov') T.zoom = 160 / (CAM_D * Math.tan(clamp(+v, 10, 150) * DEG / 2));
      else if (key === 'mode') T.mode = v === 'fija' || v === 'mano' ? v : 'operador';
      else if (key === 'preset') {
        const on = v === 'carga';
        if (on && !presetSaved) { presetSaved = {}; for (const k in PRESET_CARGA) presetSaved[k] = T[k]; Object.assign(T, PRESET_CARGA); }
        else if (!on && presetSaved) { Object.assign(T, presetSaved); presetSaved = null; }
        T.preset = on ? 'carga' : 'juego';
        dir.reserve();
        if (dir.onPreset) dir.onPreset(T.preset);
        return;
      }
      else T[key] = +v;
      if (key === 'fov' || key === 'zoom' || key === 'fisheye' || key === 'pitch' || key === 'orbitBase' || key === 'orbit') dir.reserve();
      if (key === 'mode' && last) Object.assign(op, { x: S.x.value, v: 0 });
    },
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
      if (lockCam && lockDur > 0) {               // a held shot being let go
        lockT += dt;
        lockK = 1 - smoothstep(0, 1, lockT / lockDur);
        if (lockK <= 0) { lockK = 0; lockCam = null; }
      }
      if (blend) {                                 // a preset blending in or out
        blend.t += dt;
        const s = smoothstep(0, 1, blend.t / blend.dur);
        for (const k in blend.to) { const a = blend.from[k], b = blend.to[k]; T[k] = typeof a === 'number' && typeof b === 'number' ? lerp(a, b, s) : s >= 1 ? b : a; }
        if (dir.onPreset) dir.onPreset(T.preset, blend.on ? s : 1 - s);
        if (s >= 1) { if (!blend.on && T.zoomRef === ZOOM_REF) T.zoomRef = undefined; blend = null; dir.reserve(); }
      }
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
      const yk = climbing || (sub.y || 0) > 90 ? 1 : lerp(sub.grounded ? T.yFollow : T.yFollowAir, 1, clamp((sub.y || 0) / 160, 0, 1));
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
      const act = clamp(sub.action || 0, 0, 1), calm = (1 - act) * clamp(((sub.still || 0) - T.calmAfter) / 2, 0, 1);
      S.op.target = (T.opIn * Math.min(1, interest) + T.opPoi * poiNear + T.opCalm * calm) * (1 - S.reveal.value) * (1 - act)
        - T.opRun * S.run.value - T.opAction * act;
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
      S.focus.target = dioptre(fz); S.zone.target = zone;
      S.focus.freq = S.zone.freq = zone < 1 ? T.rackFreq : T.rackBack;       // pulling back to the player is quicker
      // framing override blends in (shops)
      S.frameMix.target = override ? 1 : 0;
      // the modes: 'fija' a smooth dolly; 'mano' a person running after the player
      const fixed = T.mode === 'fija', hand = T.mode === 'mano';
      S.x.freq = fixed ? T.followFreq * 1.6 : T.followFreq; S.x.zeta = fixed ? 1 : T.followZeta;
      S.y.freq = hand ? T.yFreq * 1.3 : T.yFreq; S.y.zeta = hand ? T.handLift : 1;
      if (fixed) { S.roll.target = 0; S.orbit.target = 0; S.pitch.target = 0; }
      if (hand) handStep(dt, sub); else { op.x = S.x.value; op.v = 0; S.hz.target = 0; }
      for (const k in S) S[k].update(dt);
      const sh = shaker.sample(t, dt), kp = (T.shakePx || 0) / shake0.px, kr = (T.shakeRoll || 0) / shake0.roll;
      shakeNow = { x: sh.x * kp, y: sh.y * kp, roll: sh.roll * kr, pitch: sh.pitch * kr };
    },
    /** Write the camera (engine.camera) and the focus (engine.post) of this moment. */
    apply() { if (last) dir.write(dir.pose(now)); },
    /**
     * The camera and focus of this moment as plain numbers (no engine state touched).
     * @param {Object} [out]
     * @returns {{x:number, y:number, zoom:number, shiftY:number, pitch:number, yaw:number, roll:number, fisheye:number,
     *            focusZ:number, fStop:number}}
     */
    pose(out = {}) {
      const sub = last, cam = out;
      if (!sub) return out;
      const m = S.frameMix.value, f = override || dir._lastOverride || null;
      if (override) dir._lastOverride = override;
      // orbit about a pivot on the player's plane: slide back by D sin(a), turn by a
      const a = (S.orbit.value + T.orbitBase) * DEG;
      const pivotD = CAM_D + T.orbitPivotZ + (sub.z || 0);
      const fixed = T.mode === 'fija', hand = T.mode === 'mano', hk = hand ? T.handheld * (1 - 0.6 * m) : 0;
      let x = (hand ? op.x : S.x.value) - Math.sin(a) * pivotD;
      const cr = S.crane.value;
      const rv = S.reveal.value;
      let y = S.y.value - T.craneY * cr + T.revealUp * rv + S.bob.value * hk, zoom = T.zoom * (1 + S.zoom.value) * (1 + S.punch.value) * (1 - T.craneZoom * cr) * (1 + S.op.value) * (1 - T.revealZoom * rv);
      let pitch = T.pitch + S.pitch.value + T.cranePitch * cr + T.revealPitch * rv + S.nod.value * hk;
      // every zoom (the operator's, a punch, a reveal, the menu's distance) closes on the PLAYER, not on the middle of
      // the frame: across, the centre moves so that the player keeps their place on screen (as at the house zoom);
      // up and down the lens shift does it (below), so the camera keeps its height and its look up
      const kz = zoom > 0 ? (T.zoomRef || ZOOM_REF) / zoom : 1;
      { const slide = Math.sin(a) * pivotD, px = sub.x; x = px - (px - (x + slide)) * kz - slide; }
      // the operator never loses the player: within keepIn of the half width from the centre (street only)
      if (m < 0.5) {
        const keep = (hand ? T.handKeep : T.keepIn) * halfW(zoom, sub.z);
        x = Math.max(sub.x - keep, Math.min(sub.x + keep, x));
      }
      // handheld: a light shoulder camera (less of it on a shop's framing)
      const hh = fixed ? 0 : T.handheld * (hand ? 1.5 : 1) * (1 - 0.5 * m);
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
      // the lens shift lifts the wide street shot (the street in the lower third); a framing (a shop) brings its own
      // (default 0: centred) - at a room's zoom the street's shift would push the room out of the bottom of the frame
      cam.shiftY = lerp(T.shiftY, f && f.shiftY !== undefined ? f.shiftY : 0, f ? m : 0);
      // (the vertical half of the zoom's pivot: the player's height on screen kept through the pitch homography)
      if (kz !== 1 && m < 1) {
        const Py = ((sub.y || 0) + 30 - y) * CAM_D / (CAM_D + (sub.z || 0)), A = CAM_D * Math.tan(Math.atan(Py / CAM_D) - pitch * DEG);
        cam.shiftY = lerp(A - (A - cam.shiftY) * kz, cam.shiftY, m);
      }
      cam.pitch = (pitch + shakeNow.pitch / DEG) * DEG;
      cam.yaw = a * (1 - m * 0.7);
      cam.roll = (S.roll.value * (1 - m * 0.6) + hr + (S.sway.value + S.hz.value) * hk) * DEG + shakeNow.roll;
      cam.fisheye = T.fisheye + T.fisheyeRun * S.run.value;
      // the lens: focused where the spring is (dioptres); running opens the aperture; a zone wider than 1 stops down
      // (the hand's focus hunts after a big change of distance: past the new focus, then back, dying out)
      const ht = time - op.huntT, hunt = hand && ht < 0.9 ? op.huntA * Math.exp(-ht / 0.22) * Math.sin(ht * 2 * Math.PI * 3.2) * Math.min(1, T.handheld) : 0;
      out.focusZ = 1 / Math.max(1e-5, S.focus.value + hunt) - CAM_D;
      out.fStop = T.fStop * Math.max(1, S.zone.value) / (1 + T.runDof * S.run.value);
      if (T.preset === 'carga') { out.focusZ = undefined; out.fStop = undefined; }   // (the lens zone of the preset)
      if (lockCam && lockK > 0) for (const f of CAM_FIELDS) if (lockCam[f] !== undefined) cam[f] = lerp(cam[f], lockCam[f], lockK);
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
      if (lockK < 0.01) dir.keepSafe();
    },
    /** SAFE: keep the player (and the near sight) inside the frame less tune.safe of each edge (see the header). */
    keepSafe() {
      const sub = last, cam = engine.camera;
      if (!sub || !(T.safe > 0) || !engine.project || !engine.gl) return;
      const cv = engine.gl.canvas, W = cv.clientWidth || cv.width, H = cv.clientHeight || cv.height;
      if (!W || !H) return;
      const z = sub.z || 0, lim = 1 - 2 * T.safe;
      const pts = [[sub.x, sub.y], [sub.x, sub.y + 58], [sub.x - 10, sub.y + 30], [sub.x + 10, sub.y + 30]];
      if (sub.sight && Math.hypot(sub.sight.x - sub.x, sub.sight.y - sub.y) < T.safeSight) pts.push([sub.sight.x, sub.sight.y, sub.sight.z]);
      const n = (X, Y, Z) => { const q = engine.project(X, Y, Z); return [q.x / W * 2 - 1, 1 - q.y / H * 2]; };
      const box = () => {
        let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
        for (const p of pts) { const [a, b] = n(p[0], p[1], p[2] === undefined ? z : p[2]); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); }
        return { x0, x1, y0, y1 };
      };
      for (let it = 0; it < 3; it++) {
        const b = box();
        // too big to fit: widen first
        const sw = (b.x1 - b.x0) / (2 * lim), sh = (b.y1 - b.y0) / (2 * lim), s = Math.max(sw, sh);
        if (s > 1) { cam.zoom /= s * 1.02; continue; }
        let dnx = 0, dny = 0;
        if (b.x1 > lim) dnx = lim - b.x1; else if (b.x0 < -lim) dnx = -lim - b.x0;
        if (b.y1 > lim) dny = lim - b.y1; else if (b.y0 < -lim) dny = -lim - b.y0;
        if (!dnx && !dny) return;
        // how the frame answers (the lens is not linear): one px of x, one unit of lens shift
        const [ax, ay] = n(sub.x, sub.y + 30, z);
        if (dnx) { cam.x += 1; const gx = n(sub.x, sub.y + 30, z)[0] - ax; cam.x -= 1; if (Math.abs(gx) > 1e-6) cam.x += dnx / gx; }
        if (dny) { cam.shiftY += 1; const gy = n(sub.x, sub.y + 30, z)[1] - ay; cam.shiftY -= 1; if (Math.abs(gy) > 1e-6) cam.shiftY += dny / gy; }
      }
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

  /** One step of the operator of mode 'mano' (see HAND). */
  function handStep(dt, sub) {
    // he sees the player a moment late
    const H = op.hist;
    H.push(time, sub.x, sub.vx || 0);
    while (H.length > 6 && H[3] <= time - T.handReact) H.splice(0, 3);
    const seenX = H[1], seenV = H[2];
    const hw = halfW(T.zoom, sub.z), e = seenX + S.lead.value - op.x;
    // he moves once the player drifts off his centre, matching their speed and closing the gap; he speeds up and
    // brakes like a person: limited, and speeding up in bursts with his push-off on each step
    let want = 0;
    if (Math.abs(e) > T.handDead * hw || Math.abs(op.v) > 25) want = clamp(e * 2.4 + seenV, -T.handMaxV, T.handMaxV);
    const speeding = Math.abs(want) > Math.abs(op.v) && (op.v === 0 || Math.sign(want) === Math.sign(op.v));
    const push = 0.45 + 0.55 * Math.abs(Math.sin(op.phase * Math.PI));
    const acc = (speeding ? T.handAcc * push : T.handBrake) * dt;
    op.v += clamp(want - op.v, -acc, acc);
    op.x += op.v * dt;
    const keep = T.handKeep * hw;                                       // never lose the player
    op.x = clamp(op.x, sub.x - keep, sub.x + keep);
    // standing by an off-centre player: a clumsy reframe, a jerk towards them that overshoots
    if (sub.still > T.handReframe && Math.abs(e) > 0.15 * hw && time - op.reframeT > 1.6) { op.v += Math.sign(e) * Math.min(240, Math.abs(e) * 4); op.reframeT = time; }
    // steps: each heel strike bobs the camera down, sways its roll to the side of the foot and nods it
    const sp = Math.abs(op.v), runK = clamp((sp - 60) / 170, 0, 1);
    const p0 = op.phase;
    op.phase += (sp > 16 ? lerp(T.handStepWalk, T.handStepRun, runK) : 0) * dt;
    if (Math.floor(op.phase) !== Math.floor(p0)) {
      op.foot = -op.foot;
      const amp = Math.min(1, sp / 70);
      S.bob.kick(-lerp(T.handBobWalk, T.handBob, runK) * amp * 2 * Math.PI * S.bob.freq);
      S.sway.kick(op.foot * T.handSway * lerp(0.4, 1, runK) * amp * 2 * Math.PI * S.sway.freq);
      S.nod.kick(T.handNod * lerp(0.35, 1, runK) * amp * 2 * Math.PI * S.nod.freq);
      if (runK > 0.3) shaker.add(T.handJolt * runK * T.handheld);
    }
    // the horizon drifts as he moves; past handHorizon degrees he notices and puts it back, overshooting a little
    op.hzT += wander(time * 2.3, 7) * dt * (0.6 + 2.2 * runK);
    if (Math.abs(S.hz.value) > T.handHorizon && time - op.hzFix > 0.8) { op.hzT = -Math.sign(S.hz.value) * 0.3 * T.handHorizon; op.hzFix = time; }
    S.hz.target = op.hzT;
    S.hz.freq = time - op.hzFix < 0.5 ? 2.2 : 0.35;
    // focus hunting after a big change of distance (pose() plays it)
    const fd = S.focus.target;
    if (op.lastF !== null && Math.abs(fd - op.lastF) / fd > 0.1) { op.huntT = time; op.huntA = (fd - op.lastF) * T.handHunt; }
    op.lastF = fd;
  }
  return dir;
}

/** Every camera setting for the options menu (src/ui/options.js): dir.get(key) / dir.set(key, v). */
export const DIRECTOR_OPTIONS = [
  { key: 'preset', name: 'Cámara predefinida', type: 'select', values: [['juego', 'Juego'], ['carga', 'Carga (F2)']] },
  { key: 'mode', name: 'Cámara', type: 'select', values: [['fija', 'Fija'], ['operador', 'Operador'], ['mano', 'A mano corriendo']] },
  { key: 'zoom', name: 'Distancia (zoom)', type: 'range', min: 0.45, max: 1.3, step: 0.01 },
  { key: 'fov', name: 'Campo de visión (grados)', type: 'range', min: 35, max: 90, step: 1 },
  { key: 'fisheye', name: 'Ojo de pez', type: 'range', min: 0, max: 0.25, step: 0.005 },
  { key: 'y', name: 'Altura de la cámara (px sobre el suelo)', type: 'range', min: 5, max: 90, step: 1 },
  { key: 'pitch', name: 'Inclinación (grados, + = desde abajo)', type: 'range', min: -4, max: 18, step: 0.5 },
  { key: 'shiftY', name: 'Encuadre vertical', type: 'range', min: -20, max: 100, step: 1 },
  { key: 'orbitBase', name: 'Órbita (grados)', type: 'range', min: -12, max: 12, step: 0.5 },
  { key: 'orbit', name: 'Órbita al correr (grados)', type: 'range', min: 0, max: 6, step: 0.1 },
  { key: 'followFreq', name: 'Rapidez del seguimiento', type: 'range', min: 0.3, max: 2.5, step: 0.05 },
  { key: 'sightLead', name: 'Cuánto sigue a la mira', type: 'range', min: 0, max: 0.6, step: 0.01 },
  { key: 'handheld', name: 'Cámara al hombro / a mano', type: 'range', min: 0, max: 2.5, step: 0.05 },
  { key: 'hitScale', name: 'Golpes de cámara', type: 'range', min: 0, max: 2, step: 0.05 },
  { key: 'shakePx', name: 'Temblor (px)', type: 'range', min: 0, max: 10, step: 0.1 },
  { key: 'slowMo', name: 'Cámara lenta', type: 'range', min: 0, max: 1.5, step: 0.05 },
];

export { smoothstep };
