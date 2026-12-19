// AZAHAR game - the PLAYER CONTROLLER of the side-scrolling walk plane. Pure simulation: it reads the input actions,
// moves a box through a physics world (physics.js) and exposes the state that the art (src/art/player) and the
// camera director read. It knows nothing about the engine.
//
// MOVES
//   ground   walk, sprint (it builds up: inertia), skid when letting go or reversing at speed, crouch and crouch-walk,
//            SLIDE (down while sprinting: low box, slides on and brakes by friction, under barriers and low decks)
//   air      jump (coyote time, buffer, variable height, a little hang at the top while held), LONG JUMP (jumping
//            out of a slide or after a moment at full sprint: flatter and longer), DOUBLE JUMP (a front flip),
//            WALL SLIDE (falling against a wall while pushing into it) and WALL JUMP (kick off it; a wall within
//            reach is enough), landing (a long fall moving = a ROLL that keeps the speed)
//   holds    LEDGE GRAB by itself when the hands meet an edge: the top corner of a solid you push into, the front
//            edge of a platform (world.climbs kind 'ledge'; deep ones, a facade, only with up). The height of the
//            edge decides: low = straight up over it (MANTLE, hands kept on it frame by frame), at reach = HANG
//            (left / right along it, up or jump = over it or to the next edge above, down = let go, away + jump =
//            kick off). COLUMNS (ladder, pipe, a fire escape that is not a stair): up / down along them, over the
//            top onto what is there, jump = off. STAIRS (a fire escape landing on a platform): walked; boarded by
//            holding up at the foot, or jumped onto.
//   ballistic  p.free (a rope swing, a throw): the controller leaves vx alone until the player lands.
//   seated     p.sit({ x, y }) puts the player on a stool (y: the seat's top; the feet on the floor below), waiting
//              with its gestures; p.stand() - or any key while p.control, unless sit(..., { auto: false }) - stands it
//              up with its anticipation and push (bus 'stand'), back to the normal moves (bus 'stood').
//              p.seated is true while sitting or getting up.
//
// The art reads p.state (and p.anim = { clip, frame } for the moves drawn step by step), the camera p.support.
// Units: world px of the walk plane (the player stands 58 px: poses.js SCALE), seconds. All tuning lives in
// PLAYER_TUNING and can be changed live (player.tune). The numbers below are written for the 74 px design figure;
// every LENGTH among them (speeds, accelerations, gravity, the box) is scaled once to the body (K), so the moves keep
// their timing and their distances shrink with the character.

import { moveBox, isFree, touchWall } from './physics.js';
import { HANG, MANTLE, CLIMB, SCALE as K, GAIT_CYCLE } from '../art/player/poses.js';

export const PLAYER_TUNING = {
  walk: 120, run: 255, crouchWalk: 54,          // top speeds, px/s
  accel: 2600, decel: 3000, turn: 5200,          // on the ground, px/s^2 (turn = braking to change direction)
  runAccel: 1400,                                // past walking speed the sprint still builds up (a little inertia)
  skid: 1700, skidMin: 200,                      // braking from a sprint skids (px/s^2) above this speed: short
  airAccel: 1500, airDecel: 800, airDrag: 90,    // airDrag: pushing along with more speed than a run (momentum)
  gravity: 2300, fallGravity: 1.4, maxFall: 1050, // fallGravity multiplies gravity once past the apex
  jumpSpeed: 608, runJumpBonus: 44,              // px/s up (jump ~ 80 px design, a bit more when running)
  jumpCut: 0.45,                                 // vy multiplier when jump is released while still rising
  apexV: 90, apexGravity: 0.6,                   // holding jump near the top (|vy| < apexV): gravity x apexGravity
  coyote: 0.1, buffer: 0.13,                     // seconds
  airJumps: 1, doubleJump: 585, flipTime: 0.34,  // jumps in the air (the flip), its speed and how long it turns
  longJumpAfter: 0.45, longJumpVy: 596, longJumpVx: 380,   // s at full sprint that make a jump long; its speeds
  slideMin: 150, slideBoost: 40, slideFriction: 190, slideStop: 60, slideMinTime: 0.3, slideH: 30,
  wallSlideMax: 150, wallJumpVx: 290, wallJumpVy: 625, wallLock: 0.15, wallJumpTime: 0.22, wallCoyote: 0.1,
  landHard: 760, landSoft: 357,                  // fall speed (px/s) of a hard / soft landing
  landTime: 0.12, landTimeSoft: 0.06,             // how long the landing pose holds (hard / soft)
  rollSpeed: 760, rollTime: 0.34, rollH: 40, rollMin: 170,  // a fall faster than rollSpeed while moving rolls
  grabV: 150,                                    // grabs only rising slower than this (near the top, falling)
  grabDepth: 16,                                 // holds deeper than this (a facade) only with up
  regrab: 0.3,                                   // s before grabbing again after letting go
  standTime: 0.52,                               // getting up off a stool
  mantleFrame: 0.046, shimmy: 80, climbUp: 105, climbDown: 150, hopTime: 0.18, hopReach: 100,
  w: 20, h: 68, crouchH: 44,                     // collision box
  aimHold: 0.4,                                  // seconds the arms stay up after a shot
};
const LENGTHS = ['walk', 'run', 'crouchWalk', 'accel', 'decel', 'turn', 'runAccel', 'skid', 'skidMin', 'airAccel', 'airDecel', 'airDrag',
  'gravity', 'maxFall', 'jumpSpeed', 'runJumpBonus', 'apexV', 'doubleJump', 'longJumpVy', 'longJumpVx', 'slideMin', 'slideBoost',
  'slideFriction', 'slideStop', 'slideH', 'wallSlideMax', 'wallJumpVx', 'wallJumpVy', 'landHard', 'landSoft', 'rollSpeed', 'rollH',
  'rollMin', 'grabV', 'shimmy', 'climbUp', 'climbDown', 'hopReach', 'w', 'h', 'crouchH'];
for (const k of LENGTHS) PLAYER_TUNING[k] = Math.round(PLAYER_TUNING[k] * K * 100) / 100;
// px per gait cycle (art/player/poses.js GAIT: the feet do not slide)
Object.assign(PLAYER_TUNING, { walkCycle: GAIT_CYCLE.walk, runCycle: GAIT_CYCLE.run, crouchCycle: GAIT_CYCLE.crouch });

const COLUMN = { ladder: 1, pipe: 1, wall: 1, fireEscape: 1 };

/**
 * @param {Object} o
 * @param {number} [o.x=0] @param {number} [o.y=0]  start position (feet)
 * @param {Object} o.world   physics world (physics.js createWorld)
 * @param {Object} [o.bus]   event bus: emits 'jump' {x, y, vx, kind: 'jump'|'long'|'double'|'wall'|'off'}, 'land'
 *                           {x, y, z, speed, k, roll, high} (z: depth of what it stands on; high: above the floor),
 *                           'slide', 'grab' {x, y, z, kind} (y, z: of the edge or column held), 'mantle' {x, y, z, high}
 *                           (up and standing on top of it)
 */
export function createPlayer(o) {
  const T = { ...PLAYER_TUNING, ...(o.tune || {}) };
  let hold = null;      // what the hands are on: { kind: 'corner'|'bar'|'column', x, y, dir, z, top, src, ... }
  let mant = null;      // a mantle in progress: { e, k, t }
  let hop = null;       // a reach from one edge to the next above: { e, y0, t }
  let seat = null;      // seated: { x, y (the seat's top), t (s seated), up (s getting up, or -1), auto }
  const emit = (k, e) => { if (p.bus) p.bus.emit(k, e); };
  const p = {
    tune: T,
    world: o.world,
    bus: o.bus || null,
    x: o.x || 0, y: o.y || 0, vx: 0, vy: 0,
    /** 1 = facing right, -1 = left */
    facing: 1,
    grounded: true, crouching: false, running: false, groundKind: 'floor',
    /** 'idle' | 'walk' | 'run' | 'skid' | 'crouch' | 'crouchWalk' | 'slide' | 'roll' | 'land' | 'jump' | 'longJump' |
     *  'flip' | 'fall' | 'wallSlide' | 'wallJump' | 'hang' | 'shimmy' | 'mantle' | 'climb' */
    state: 'idle',
    /** what moves the body: 'ground' | 'air' | 'slide' | 'roll' | 'hang' | 'mantle' | 'climb' */
    mode: 'ground',
    /** the frame of the moves the art draws step by step ({ clip, frame, f: the same as a continuous phase }), null
     *  for the others (the art reads state, gait, vy) */
    anim: null,
    /** depth of the body behind the walk plane (world px): a facade or a pipe being climbed; 0 elsewhere */
    depth: 0,
    /** seconds in the current state; phase of the gait cycle (0..1, advances with distance walked) */
    stateTime: 0, gait: 0,
    /** seconds since the last shot (aiming pose while < tune.aimHold) */
    aim: 99,
    /** speed of the last landing, px/s, and how hard it was (0..1) */
    landSpeed: 0, landK: 0,
    /** seconds standing still on the ground (the director racks focus after a while) */
    still: 0,
    /** false = ignore the input (a cut-scene: entering a shop) */
    control: true,
    /** true = BALLISTIC: the controller leaves vx alone (a rope swing, a throw) until the player lands */
    free: false,
    /** jumps left in the air (the double jump) */
    airJumps: T.airJumps,
    /** standing at the foot of a stair (W there walks up it: a shop door next to it should not take the W) */
    stairFoot: false,
    _coyote: 0, _buffer: 0, _landT: 0, _jumpHeld: false, _regrab: 0, _lock: 0, _flipT: 0, _wjT: 0, _wallT: 0, _wallDir: 0,
    _wallSlide: 0, _slideT: 0, _rollT: 0, _sprintT: 0, _long: false, _hangT: 0, _shimmy: 0, _climbD: 0, _skid: false,
    _lastX: o.x || 0, _lastY: o.y || 0, _world: o.world,
    /** what holds the body up: 'ground' | 'hang' (an edge) | 'climb' (a column, a mantle) | null (in the air) */
    get support() { return p.mode === 'hang' ? 'hang' : p.mode === 'climb' || p.mode === 'mantle' ? 'climb' : p.grounded ? 'ground' : null; },
    /** what the hands are on (hang / climb) or null */
    get hold() { return hold; },
    get box() { return { x: p.x, y: p.y, w: T.w, h: p.h }; },
    get h() { return p.mode === 'slide' ? T.slideH : p.mode === 'roll' ? T.rollH : p.crouching ? T.crouchH : T.h; },
    /** the height of the seat above the feet (design px) while seated or getting up, else null (poses.js 'sit') */
    get seatH() { return seat ? (seat.y - p.y) / K : null; },
    /** sitting on a stool or getting up from it */
    get seated() { return !!seat; },
    /**
     * Sit on a stool: stool = { x, y (the top of its seat, world px), z? (depth, default 0), facing? (1 / 'right',
     * -1 / 'left'), floor? (the floor under it, default the world's) }; o.auto = false: only stand() gets the player
     * up (default: any key does, while p.control).
     */
    sit(stool, o = {}) {
      p.place(stool.x, stool.floor === undefined ? (p.world.floorY || 0) : stool.floor);
      p.depth = stool.z || 0;
      const f = stool.facing;
      if (f) p.facing = f === 'left' || f < 0 ? -1 : 1;
      seat = { x: stool.x, y: stool.y, t: 0, up: -1, auto: o.auto !== false };
      p.mode = 'seated'; setState('seated');
      emit('sit', { x: p.x, y: stool.y });
    },
    /**
     * Get up off the stool (the anticipation, the push, a little stretch), then the normal moves; bus 'stood' when up.
     * @returns {number} the seconds until standing (0 when not seated)
     */
    stand() {
      if (!seat) return 0;
      if (seat.up < 0) { seat.up = 0; setState('standUp'); emit('stand', { x: p.x, y: p.y }); }
      return Math.max(0, T.standTime - seat.up);
    },
    standUp() { return p.stand(); },
    /**
     * Put the player somewhere by hand (out of a room onto its entrance, a respawn): standing there at rest, nothing
     * held, no jump pending. world: the world to walk in from now on (default: the current one).
     */
    place(x, y, world) {
      if (world) p.world = world;
      hold = null; mant = null; hop = null; seat = null;
      p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.grounded = true; p.mode = 'ground'; p.crouching = false; p.free = false;
      p.depth = 0; p.anim = null; p.airJumps = T.airJumps; p._buffer = 0; p._coyote = T.coyote; p._jumpHeld = false;
      p._flipT = 0; p._wjT = 0; p._long = false; p._lock = 0; p._regrab = 0.2; p._landT = 0;
      p._lastX = x; p._lastY = y; p._world = p.world; p.groundKind = y > (p.world.floorY || 0) + 0.5 ? 'ledge' : 'floor';
      setState('idle');
    },
    /** One simulation step. @param {Object} input  input.js (actions) @param {number} dt */
    update(input, dt) {
      const A = input.a, ctl = p.control;
      const I = {
        axis: ctl ? input.axis : 0, up: ctl && A.up.held, upP: ctl && A.up.pressed, down: ctl && A.down.held,
        downP: ctl && A.down.pressed, jump: ctl && A.jump.held, run: ctl && A.run.held,
      };
      p.stateTime += dt; p.aim += dt;
      p._buffer = ctl && A.jump.pressed ? T.buffer : Math.max(0, p._buffer - dt);
      for (const k of ['_regrab', '_lock', '_flipT', '_wjT', '_wallT', '_landT']) p[k] = Math.max(0, p[k] - dt);
      // something else moved the body (a dash, the harpoon) or swapped the world (a shop): let go of what is held
      if ((hold || mant || hop) && (p.world !== p._world || p.free || Math.abs(p.x - p._lastX) > 2 || Math.abs(p.y - p._lastY) > 2)) letGo();
      p._world = p.world;
      p.anim = null;
      if (seat) { stepSeat(input, dt); return; }
      if (hop) stepHop(dt);
      else if (p.mode === 'mantle') stepMantle(dt);
      else if (p.mode === 'hang') stepHang(I, dt);
      else if (p.mode === 'climb') stepClimb(I, dt);
      else stepBody(I, dt);
      p._lastX = p.x; p._lastY = p.y;
      // depth: a deep hold (a facade, a pipe on a tower) takes the body to it; elsewhere back to the walk plane
      const e = hold || (mant && mant.e) || (hop && hop.e);
      const dz = e && (e.z || 0) > T.grabDepth ? e.z - 4 : 0;
      p.depth += (dz - p.depth) * Math.min(1, dt * 9);
      // hands busy: no aiming pose (the shot still goes off from wherever the gun is)
      if (p.mode === 'hang' || p.mode === 'climb' || p.mode === 'mantle' || p.mode === 'slide' || p.mode === 'roll' ||
        p.state === 'flip' || p.state === 'wallSlide') p.aim = Math.max(p.aim, T.aimHold);
      p.still = p.grounded && p.mode === 'ground' && Math.abs(p.vx) < 4 ? p.still + dt : 0;
    },
  };
  function setState(s) { if (p.state !== s) { p.state = s; p.stateTime = 0; } }
  /** seated: the gestures' clock runs; any key (or standUp) gets up; getting up ends standing, at rest */
  function stepSeat(input, dt) {
    p.vx = 0; p.vy = 0; p.grounded = true; p.aim = Math.max(p.aim, T.aimHold);
    if (seat.up < 0) {
      seat.t += dt;
      if (seat.auto && p.control && (input.axis !== 0 || Object.values(input.a).some((q) => q.pressed))) p.stand();
      else { p.anim = { clip: 'sit', frame: Math.floor(seat.t) % 8, f: seat.t }; return; }
    }
    seat.up += dt;
    const u = Math.min(1, seat.up / T.standTime);
    p.anim = { clip: 'standUp', frame: Math.min(3, Math.floor(u * 3)), f: u * 3 };
    if (u >= 1) { seat = null; p.mode = 'ground'; p.anim = null; setState('idle'); p._regrab = 0.2; emit('stood', { x: p.x, y: p.y }); }
  }
  /** depth (z) of the one-way platform under the feet, 0 for the floor and solids */
  const zUnder = () => { const l = p.world.ledges.find((q) => Math.abs(q.y - p.y) < 1 && p.x >= q.x0 && p.x <= q.x1); return l && l.z ? l.z : 0; };
  const high = () => p.y > (p.world.floorY || 0) + 0.5;
  /** room for a box of height h at the current place */
  const room = (h, x = p.x, y = p.y) => isFree(p.world, x - T.w / 2, x + T.w / 2, y + 0.01, y + h);

  // ---------------------------------------------------------------------------------------------------------
  // ground and air
  // ---------------------------------------------------------------------------------------------------------
  function stepBody(I, dt) {
    const W = p.world;
    const axis = p._lock > 0 ? 0 : I.axis;
    const sp0 = Math.abs(p.vx);
    // ---- crouch (only on the ground; stands up only where there is room); down at a sprint slides
    // (down + jump on a ledge drops through it: that wins over a slide)
    const dropping = p._buffer > 0 && (p.groundKind === 'ledge' || p.groundKind === 'ramp');
    if (p.mode === 'ground' && p.grounded && I.down && !p.crouching) {
      if (I.downP && sp0 >= T.slideMin && !p.free && !dropping) startSlide();
      else p.crouching = true;
    } else if (p.mode === 'ground' && p.crouching && (!I.down || !p.grounded) && room(T.h)) p.crouching = false;
    p.running = I.run && !p.crouching;
    // ---- horizontal speed
    p._skid = false;
    if (p.mode === 'slide') {
      p._slideT += dt;
      const s = Math.sign(p.vx) || p.facing;
      p.vx = s * Math.max(0, Math.abs(p.vx) - T.slideFriction * (axis * s < 0 ? 2.2 : 1) * dt);
      p.facing = s;
      if (p._slideT > T.slideMinTime && (Math.abs(p.vx) < T.slideStop || (!I.down && Math.abs(p.vx) < T.run * 0.8))) {
        if (room(T.h) && !I.down) endSlide(false);
        else if (room(T.crouchH)) endSlide(true);
        else p.vx = s * Math.max(Math.abs(p.vx), T.slideStop);             // still under something: slide on through
      }
    } else if (p.mode === 'roll') {
      p._rollT += dt;
      const s = Math.sign(p.vx) || p.facing;
      p.vx = s * Math.max(T.rollMin * 0.6, Math.abs(p.vx) - 160 * K * dt);
      p.facing = s;
      if (p._rollT >= T.rollTime) { p.mode = 'ground'; p.crouching = !room(T.h); }
    } else if (p._lock > 0 && !p.grounded) {
      // just kicked off a wall: the kick carries, no steering
    } else if (!p.free) {
      const top = p.crouching ? T.crouchWalk : (p.running ? T.run : T.walk) * Math.max(Math.abs(axis), axis !== 0 ? 0.35 : 0);
      const want = Math.sign(axis) * top;
      let acc;
      if (p.grounded) {
        const braking = want === 0 || (Math.sign(want) !== Math.sign(p.vx) && p.vx !== 0);
        if (braking && sp0 > T.skidMin) { acc = T.skid; p._skid = true; }
        else if (want === 0) acc = T.decel;
        else if (Math.sign(want) !== Math.sign(p.vx) && p.vx !== 0) acc = T.turn;
        else acc = sp0 >= T.walk * 0.95 && Math.abs(want) > T.walk ? T.runAccel : T.accel;
      } else if (want !== 0 && Math.sign(want) === Math.sign(p.vx) && Math.abs(p.vx) > Math.abs(want)) acc = T.airDrag;   // momentum (a long jump, a kick) carries
      else acc = want === 0 ? T.airDecel : T.airAccel;
      const dv = want - p.vx, step = acc * dt;
      p.vx += Math.abs(dv) <= step ? dv : Math.sign(dv) * step;
    } else if (axis !== 0) p.vx += Math.sign(axis) * T.airAccel * 0.25 * dt;      // a little steering
    if (p._skid) p.facing = Math.sign(p.vx) || p.facing;                        // a skid faces where it slides
    else if (p.mode !== 'slide' && p.mode !== 'roll' && axis !== 0 && (p.grounded || Math.sign(axis) !== p.facing)) p.facing = axis > 0 ? 1 : -1;
    p._sprintT = p.grounded && p.running && Math.abs(p.vx) >= T.run * 0.95 ? p._sprintT + dt : p.grounded ? 0 : p._sprintT;
    // ---- walls within reach (wall slide, wall jump)
    const b0 = p.box;
    const wr = !p.grounded && touchWall(W, b0, 1, 3), wl = !p.grounded && touchWall(W, b0, -1, 3);
    if (wr || wl) { p._wallDir = wr && (!wl || p.facing > 0) ? 1 : -1; p._wallT = T.wallCoyote; }
    // ---- jump: buffer + coyote, cut on release; down + jump drops through a ledge; in the air: wall jump, flip
    p._coyote = p.grounded ? T.coyote : Math.max(0, p._coyote - dt);
    let drop = false;
    if (p._buffer > 0 && p._coyote > 0) {
      if (I.down && p.mode !== 'slide' && (p.groundKind === 'ledge' || p.groundKind === 'ramp')) { drop = true; p._buffer = 0; }
      else if (room(T.h)) {
        const long = p.mode === 'slide' || (p.running && p._sprintT >= T.longJumpAfter);
        const s = Math.sign(p.vx) || p.facing;
        if (long) { p.vy = T.longJumpVy; p.vx = s * Math.max(Math.abs(p.vx), T.longJumpVx); }
        else p.vy = T.jumpSpeed + (p.running ? T.runJumpBonus * Math.min(1, Math.abs(p.vx) / T.run) : 0);
        p._long = long; p._jumpHeld = !long;
        p.mode = 'air'; p.grounded = false; p.crouching = false; p._coyote = 0; p._buffer = 0; p.airJumps = T.airJumps; p._flipT = 0;
        emit('jump', { x: p.x, y: p.y, vx: p.vx, kind: long ? 'long' : 'jump' });
      }
    } else if (p._buffer > 0 && !p.grounded && p.mode === 'air' && !p.free) {
      if (p._wallT > 0) wallJump(p._wallDir);
      else if (p.airJumps > 0) {
        p.airJumps--; p.vy = T.doubleJump; p._flipT = T.flipTime; p._jumpHeld = false; p._long = false; p._buffer = 0; p._wjT = 0;
        emit('jump', { x: p.x, y: p.y, vx: p.vx, kind: 'double' });
      }
    }
    if (p._jumpHeld && !I.jump && p.vy > 0) { p.vy *= T.jumpCut; p._jumpHeld = false; }
    if (p.vy <= 0) p._jumpHeld = false;
    // ---- gravity; a wall slide brakes the fall
    if (!p.grounded || drop) {
      const hang = I.jump && Math.abs(p.vy) < T.apexV ? T.apexGravity : 1;   // a little float at the top
      p.vy -= T.gravity * (p.vy < 0 ? T.fallGravity : 1) * hang * dt;
    } else p.vy = -30;                                           // keep pressing on the ground (slopes)
    p._wallSlide = 0;
    if (!p.grounded && !p.free && p.mode === 'air' && p.vy < 0 && axis !== 0 && touchWall(W, b0, Math.sign(axis), 1.5)) {
      p._wallSlide = Math.sign(axis); p.vy = Math.max(p.vy, -T.wallSlideMax); p.facing = p._wallSlide;
      p._flipT = 0; p._long = false;
    }
    p.vy = Math.max(p.vy, -T.maxFall);
    // ---- stairs: walked once boarded (holding up at the foot) or from above the street floor
    p.stairFoot = p.grounded && atStairFoot(0);
    const stairs = p.y > W.floorY + 0.5 || (I.up && p.grounded && atStairFoot(axis));
    // ---- move
    const fallV = -p.vy, was = p.grounded;
    const b = p.box;
    const c = moveBox(W, b, p.vx * dt, p.vy * dt, { dropThrough: drop, wasGrounded: was && !drop, stairs });
    p.x = b.x; p.y = b.y;
    if (c.wallL && p.vx < 0 || c.wallR && p.vx > 0) { p.vx = 0; if (p.mode === 'slide' && room(T.crouchH)) endSlide(true); }
    if (c.ceiling && p.vy > 0) p.vy = 0;
    p.grounded = c.ground && p.vy <= 0;
    p.groundKind = c.groundKind;
    if (p.grounded && p.free) p.free = false;
    if (p.grounded && !was) land(fallV, I);
    if (!p.grounded && p.mode !== 'air') { if (p.mode === 'slide' || p.mode === 'roll') p.crouching = false; p.mode = 'air'; }
    if (p.grounded && p.mode === 'air') p.mode = 'ground';
    // ---- edges and columns in reach
    if (p.mode === 'air' && !p.free && p._regrab <= 0) {
      if (I.up && !I.down && p.vy <= T.grabV + 200) { const col = columnAt(I); if (col) return startClimb(col); }
      if (!I.down && p.vy <= T.grabV && tryGrab(I)) return;
    } else if (p.mode === 'ground' && I.up && !p.crouching && !p.free) {
      const col = columnAt(I);
      if (col && (I.upP || p.vx === 0 || Math.abs(p.vx) < T.walk)) return startClimb(col);
      const e = I.axis !== 0 && cornerAhead(Math.sign(I.axis), 26 * K, 64 * K);   // a chest-high wall: straight over it
      if (e && e.top !== null) return startMantle(e, e.y - p.y);
    }
    animate(dt);
  }

  function startSlide() {
    p.mode = 'slide'; p._slideT = 0; p.crouching = true;
    const s = Math.sign(p.vx) || p.facing;
    p.vx = s * Math.min(T.run + T.slideBoost, Math.abs(p.vx) + T.slideBoost);
    emit('slide', { x: p.x, y: p.y, vx: p.vx });
  }
  function endSlide(crouch) { p.mode = 'ground'; p.crouching = crouch; }

  function land(fallV, I) {
    p.landSpeed = fallV;
    p.landK = Math.max(0, Math.min(1, (fallV - T.landSoft) / (T.landHard - T.landSoft)));
    p.vy = 0; p.airJumps = T.airJumps; p._flipT = 0; p._wjT = 0; p._long = false;
    const moving = Math.abs(p.vx) > 60 * K || I.axis !== 0;
    if (fallV > T.rollSpeed && moving && room(T.rollH)) {
      p.mode = 'roll'; p._rollT = 0;
      const s = Math.sign(p.vx) || Math.sign(I.axis) || p.facing;
      p.vx = s * Math.max(Math.abs(p.vx), T.rollMin); p.facing = s;
      emit('land', { x: p.x, y: p.y, z: zUnder(), speed: fallV, k: p.landK, roll: true, high: high() });
      return;
    }
    p.mode = 'ground';
    if (I.down && Math.abs(p.vx) >= T.slideMin) { startSlide(); return; }
    if (fallV > T.landSoft * 0.5) {
      p._landT = fallV > T.landSoft ? T.landTime * (0.5 + 0.5 * p.landK) : T.landTimeSoft;
      setState('land');
      emit('land', { x: p.x, y: p.y, z: zUnder(), speed: fallV, k: p.landK, high: high() });
    }
  }

  function wallJump(d) {
    p.vx = -d * T.wallJumpVx; p.vy = T.wallJumpVy; p.facing = -d;
    p._lock = T.wallLock; p._wjT = T.wallJumpTime; p._flipT = 0; p._long = false; p._jumpHeld = false;
    p._buffer = 0; p._wallT = 0; p.airJumps = T.airJumps;
    emit('jump', { x: p.x, y: p.y, vx: p.vx, kind: 'wall' });
  }

  /** the low end of a stair (a gated ramp) within reach, walking towards it climbs */
  function atStairFoot(axis) {
    for (const r of p.world.ramps) {
      if (!r.gate) continue;
      const lowX = r.y0 < r.y1 ? r.x0 : r.x1, up = r.y0 < r.y1 ? 1 : -1;
      if (Math.abs(p.x - lowX) < 16 && (axis === 0 || Math.sign(axis) === up)) return true;
    }
    return false;
  }

  /** the animation state of the body (ground and air) */
  function animate(dt) {
    const sp = Math.abs(p.vx);
    if (p.mode === 'slide') { setState('slide'); p.anim = { clip: 'slide', frame: Math.floor(p.stateTime * 10) % 2, f: 0.5 + 0.5 * Math.sin(p.stateTime * 14) }; return; }
    if (p.mode === 'roll') { setState('roll'); const f = Math.min(7.99, p._rollT / T.rollTime * 8); p.anim = { clip: 'roll', frame: Math.floor(f), f }; return; }
    if (p.grounded) {
      const crouchMove = p.crouching && sp > 8;
      p.gait = (p.gait + sp * dt / (crouchMove ? T.crouchCycle : sp > T.walk * 1.15 ? T.runCycle : T.walkCycle)) % 1;  // one cycle = two steps
      if (p.state === 'land' && p._landT > 0) { /* hold */ }
      else if (p._skid) { setState('skid'); p.anim = { clip: 'skid', frame: Math.floor(p.stateTime * 12) % 2, f: 0.5 + 0.5 * Math.sin(p.stateTime * 20) }; }
      else if (crouchMove) { setState('crouchWalk'); p.anim = { clip: 'crouchWalk', frame: Math.floor(p.gait * 6) % 6, f: p.gait * 6 }; }
      else if (p.crouching) setState('crouch');
      else if (sp > T.walk * 1.15) setState('run');
      else if (sp > 8) setState('walk');
      else setState('idle');
      return;
    }
    if (p._wallSlide) { setState('wallSlide'); p.anim = { clip: 'wallSlide', frame: Math.floor(p.stateTime * 8) % 2, f: 0.5 + 0.5 * Math.sin(p.stateTime * 12) }; }
    else if (p._flipT > 0) { setState('flip'); const f = (1 - p._flipT / T.flipTime) * 8; p.anim = { clip: 'flip', frame: Math.min(7, Math.floor(f)), f }; }
    else if (p._wjT > 0) { setState('wallJump'); p.anim = { clip: 'wallJump', frame: p._wjT > T.wallJumpTime / 2 ? 0 : 1, f: 1 - p._wjT / T.wallJumpTime }; }
    else if (p._long && p.vy > -250 * K) { setState('longJump'); p.anim = { clip: 'longJump', frame: p.vy > 60 * K ? 0 : 1, f: Math.max(0, Math.min(1, 1 - p.vy / T.longJumpVy)) }; }
    else setState(p.vy > 0 ? 'jump' : 'fall');
  }

  // ---------------------------------------------------------------------------------------------------------
  // edges: corners of solids, bars along x (the front edge of a platform, the floor line of a facade)
  // ---------------------------------------------------------------------------------------------------------
  /** the platform standing on a bar (a one-way ledge at its height over x), or null */
  function topOfBar(c, x) {
    const l = p.world.ledges.find((q) => Math.abs(q.y - c.y1) <= 6 && x >= q.x0 && x <= q.x1);
    return l ? l.y : null;
  }
  /** the corner of a solid on side d whose top is hrel0..hrel1 above the feet, with the face within reach */
  function cornerAhead(d, hrel0, hrel1) {
    const W = p.world, front = p.x + d * T.w / 2;
    for (const s of W.solids) {
      const cx = d > 0 ? s.x0 : s.x1, gap = d * (cx - front);
      if (gap > 3 || gap < -1.5) continue;
      const hrel = s.y1 - p.y;
      if (hrel < hrel0 || hrel > hrel1) continue;
      if (s.y0 > p.y + 30 * K) continue;                              // an overhang, not a wall to climb
      if (s.x1 - s.x0 < 12) continue;                                 // a pole: a wall to kick off, not a top
      if (!isFree(W, Math.min(cx, cx + d * 8 * K), Math.max(cx, cx + d * 8 * K), s.y1 + 0.5, s.y1 + 26 * K)) continue;  // something on it
      const endX = cx + d * MANTLE.over;
      const top = room(T.crouchH, endX, s.y1) ? s.y1 : null;
      return { kind: 'corner', x: cx, y: s.y1, dir: d, z: 0, top, src: s };
    }
    return null;
  }
  function tryGrab(I) {
    // a wall pushed into (or slid down): its top corner
    for (const d of [1, -1]) {
      if (!(I.axis * d > 0 || p._wallSlide === d)) continue;
      const e = cornerAhead(d, 26 * K, HANG.y + 6 * K);
      if (!e) continue;
      const hrel = e.y - p.y;
      if (hrel <= 64 * K && e.top !== null) { startMantle(e, hrel); return true; }
      if (hrel >= HANG.y - 12 * K) { startHang(e); return true; }
    }
    // a bar along x: near ones by themselves (unless running past), deep ones (a facade) only with up
    for (const c of p.world.climbs) {
      if (c.kind !== 'ledge' || p.x < c.x0 + 4 || p.x > c.x1 - 4) continue;
      const deep = (c.z || 0) > T.grabDepth;
      if (deep ? !I.up : !(I.up || Math.abs(p.vx) < T.walk * 1.05)) continue;
      const hrel = c.y1 - p.y;
      if (hrel < 26 * K || hrel > HANG.y + 6 * K) continue;
      const top = topOfBar(c, p.x);
      const e = { kind: 'bar', x: p.x, y: c.y1, x0: c.x0, x1: c.x1, dir: p.facing, z: c.z || 0, top, src: c };
      // under a platform a jump catches its edge on the way down (hang); holding up goes straight over it
      if (hrel <= 64 * K && top !== null && I.up) { startMantle(e, hrel); return true; }
      if (hrel >= HANG.y - 12 * K) { startHang(e); return true; }
    }
    return false;
  }
  /** is the hold still there (crates break, holes open) */
  function holdValid(e) {
    const W = p.world;
    return e.kind === 'corner' ? W.solids.includes(e.src) : W.climbs.includes(e.src);
  }
  function letGo() {
    hold = null; mant = null; hop = null;
    if (p.mode === 'hang' || p.mode === 'mantle' || p.mode === 'climb') { p.mode = 'air'; p.grounded = false; }
  }
  function jumpOff(d) {
    hold = null; p.mode = 'air'; p.grounded = false;
    p.vy = d ? 440 * K : T.jumpSpeed * 0.92; p.vx = d * 200 * K;
    if (d) { p.facing = d; p._lock = 0.12; }
    p._regrab = d ? 0.25 : 0.12; p._buffer = 0; p.airJumps = T.airJumps; p._jumpHeld = false;
    emit('jump', { x: p.x, y: p.y, vx: p.vx, kind: 'off' });
  }

  function startHang(e) {
    if (e.kind === 'bar') e.face = p.facing;
    hold = e; p.mode = 'hang'; p.vx = 0; p.vy = 0; p.grounded = false; p.crouching = false; p.airJumps = T.airJumps;
    p._hangT = 0; p._flipT = 0; p._long = false;
    placeHang();
    emit('grab', { x: p.x, y: e.y, z: e.z || 0, kind: e.kind });
  }
  function placeHang() {
    const e = hold;
    p.y = e.y - HANG.y;
    if (e.kind === 'corner') { p.x = e.x - e.dir * HANG.x; p.facing = e.dir; } else p.facing = e.face || p.facing;
  }
  /** the next bar above the hold within reach (a facade climbed floor by floor) */
  function barAbove(e) {
    let best = null;
    for (const c of p.world.climbs) {
      if (c.kind !== 'ledge' || p.x < c.x0 + 4 || p.x > c.x1 - 4) continue;
      if (c.y1 > e.y + 20 * K && c.y1 <= e.y + T.hopReach && (!best || c.y1 < best.y1)) best = c;
    }
    return best;
  }
  /** a bar at height y over x (the next stretch of the same line) */
  function barAt(x, y) { return p.world.climbs.find((c) => c.kind === 'ledge' && Math.abs(c.y1 - y) < 3 && x >= c.x0 + 4 && x <= c.x1 - 4) || null; }
  const asBar = (c, x) => ({ kind: 'bar', x, y: c.y1, x0: c.x0, x1: c.x1, dir: p.facing, z: c.z || 0, top: topOfBar(c, x), src: c });

  function stepHang(I, dt) {
    p._hangT += dt;
    const e = hold;
    if (!holdValid(e)) { letGo(); animate(dt); return; }
    const toward = e.kind === 'corner' && I.axis * e.dir > 0, away = e.kind === 'corner' && I.axis * e.dir < 0;
    if (p._buffer > 0) {
      p._buffer = 0;
      if (away) return jumpOff(-e.dir);
      if (e.top !== null) return startMantle(e, HANG.y);
      const nb = barAbove(e);
      if (nb) return startHop(asBar(nb, p.x));
      return jumpOff(0);
    }
    if (I.downP) { letGo(); p._regrab = T.regrab; return; }
    if (p._hangT > 0.15 && (I.up || toward)) {
      if (e.top !== null) return startMantle(e, HANG.y);
      if (I.upP) { const nb = barAbove(e); if (nb) return startHop(asBar(nb, p.x)); }
    }
    let moving = false;
    if (e.kind === 'bar' && I.axis !== 0) {
      const nx = p.x + Math.sign(I.axis) * T.shimmy * dt;
      const c = nx >= e.x0 + 4 && nx <= e.x1 - 4 ? e.src : barAt(nx, e.y);
      if (c) {
        if (c !== e.src) hold = asBar(c, nx);
        p.x = nx; hold.x = nx; hold.top = topOfBar(hold.src, nx);
        hold.face = Math.sign(I.axis); p._shimmy += T.shimmy * dt; moving = true;
      }
    }
    placeHang();
    setState(moving ? 'shimmy' : 'hang');
    p.anim = moving ? { clip: 'shimmy', frame: Math.floor(p._shimmy / (11 * K)) % 4, f: p._shimmy / (11 * K) } : { clip: 'hang', frame: Math.floor(p._hangT * 2.5) % 4, f: p._hangT * 2.5 };
  }

  function startHop(e) {
    e.face = p.facing;
    hop = { e, y0: p.y, t: 0 };
    hold = null; p.mode = 'hang';
  }
  function stepHop(dt) {
    hop.t += dt;
    const u = Math.min(1, hop.t / T.hopTime), s = u * u * (3 - 2 * u);
    p.y = hop.y0 + (hop.e.y - HANG.y - hop.y0) * s;
    p.facing = hop.e.face;
    setState('hang');
    p.anim = u < 0.55 ? { clip: 'mantle', frame: 1 } : { clip: 'hang', frame: 0 };
    if (u >= 1) { const e = hop.e; hop = null; startHang(e); }
  }

  // ---------------------------------------------------------------------------------------------------------
  // the mantle: up over an edge, frame by frame with the hands kept on it (poses.js MANTLE)
  // ---------------------------------------------------------------------------------------------------------
  function startMantle(e, hrel) {
    let k = 0;
    while (k < MANTLE.h.length - 1 && MANTLE.h[k] > hrel + 4 * K) k++;
    hold = null; mant = { e, k, k0: k, t: 0, x0: p.x, face: e.kind === 'corner' ? e.dir : p.facing };
    p.mode = 'mantle'; p.vx = 0; p.vy = 0; p.grounded = false; p.crouching = false; p._flipT = 0; p._long = false;
    placeMantle();
    emit('grab', { x: p.x, y: e.y, z: e.z || 0, kind: e.kind });
  }
  function placeMantle() {
    const { e, k } = mant, u = Math.min(1, mant.t / T.mantleFrame), n = MANTLE.h.length;
    const h = MANTLE.h[k] + ((k + 1 < n ? MANTLE.h[k + 1] : 0) - MANTLE.h[k]) * u;
    p.y = e.top - h;
    if (e.kind === 'corner') { p.x = e.x - e.dir * (MANTLE.cx[k] + ((k + 1 < n ? MANTLE.cx[k + 1] : -MANTLE.over) - MANTLE.cx[k]) * u); p.facing = e.dir; }
    else if (e.endX !== null && e.endX !== undefined) {         // over the top of a column, across onto the platform beside it
      const q = Math.min(1, (k - mant.k0 + u) / Math.max(1, n - mant.k0)), sm = q * q * (3 - 2 * q);
      p.x = mant.x0 + (e.endX - mant.x0) * sm;
    }
  }
  function stepMantle(dt) {
    const e = mant.e;
    if (!holdValid(e)) { letGo(); return; }
    p.facing = mant.face;
    mant.t += dt;
    if (mant.t >= T.mantleFrame) {
      mant.t -= T.mantleFrame; mant.k++;
      if (mant.k >= MANTLE.h.length) {
        p.y = e.top;
        if (e.kind === 'corner') p.x = e.x + e.dir * MANTLE.over;
        else if (e.endX !== null && e.endX !== undefined) p.x = e.endX;
        mant = null; p.mode = 'ground'; p.grounded = true; p.vy = 0; p.vx = 0; p.crouching = !room(T.h);
        p.groundKind = e.kind === 'corner' ? 'solid' : 'ledge';
        setState('idle'); animate(0);
        emit('mantle', { x: p.x, y: p.y, z: zUnder(), high: high() });
        return;
      }
    }
    placeMantle();
    setState('mantle');
    p.anim = { clip: 'mantle', frame: mant.k, f: mant.k + Math.min(1, mant.t / T.mantleFrame) };
  }

  // ---------------------------------------------------------------------------------------------------------
  // columns: ladders, pipes, fire escapes that are not stairs
  // ---------------------------------------------------------------------------------------------------------
  function columnAt(I) {
    for (const c of p.world.climbs) {
      if (!COLUMN[c.kind] || c.stair) continue;
      if (p.x < c.x0 - 10 || p.x > c.x1 + 10) continue;
      if (p.y < c.y0 - 4 || p.y + HANG.y > c.y1 + 8) continue;
      if ((c.z || 0) > T.grabDepth && !I.up) continue;
      return c;
    }
    return null;
  }
  /** the solid a column stands against (a ladder on a wall): its side within 18 px of the column */
  function wallBy(c) {
    const cx = (c.x0 + c.x1) / 2;
    for (const s of p.world.solids) {
      if (s.y1 < c.y1 - 10 || s.y0 > c.y0 + 10 + HANG.y) continue;
      if (Math.abs(s.x1 - cx) < 18) return { s, dir: -1, x: s.x1 };
      if (Math.abs(s.x0 - cx) < 18) return { s, dir: 1, x: s.x0 };
    }
    return null;
  }
  function startClimb(c) {
    const wb = wallBy(c);
    if (wb) p.facing = wb.dir;
    hold = { kind: 'column', x: (c.x0 + c.x1) / 2, y: c.y1, z: c.z || 0, src: c, wall: wb, face: p.facing };
    p.mode = 'climb'; p.vx = 0; p.vy = 0; p.grounded = false; p.crouching = false; p._climbD = 0; p._flipT = 0; p._long = false;
    p.x = hold.x - p.facing * CLIMB.hx;
    p.y = Math.max(p.y, c.y0);
    emit('grab', { x: p.x, y: c.y1, z: c.z || 0, kind: c.kind });
  }
  function stepClimb(I, dt) {
    const e = hold, c = e.src, W = p.world;
    if (!holdValid(e)) { letGo(); animate(dt); return; }
    if (p._buffer > 0) {
      p._buffer = 0;
      return jumpOff(I.axis !== 0 ? Math.sign(I.axis) : (e.wall ? -e.wall.dir : -p.facing));
    }
    const k = c.kind === 'pipe' ? 0.8 : c.kind === 'fireEscape' ? 2.2 : 1;     // fire escapes: up the flights
    const v = (I.up ? T.climbUp * k : 0) - (I.down ? T.climbDown : 0);
    let ny = p.y + v * dt;
    const topY = c.y1 - HANG.y + 4 * K;
    if (ny >= topY) {
      ny = topY;
      if (I.up) {
        // over the top: the wall it stands on, or a platform there
        if (e.wall && Math.abs(e.wall.s.y1 - c.y1) < 12) {
          const s = e.wall.s, endX = e.wall.x + e.wall.dir * MANTLE.over;
          if (room(T.crouchH, endX, s.y1)) { p.y = ny; return startMantle({ kind: 'corner', x: e.wall.x, y: s.y1, dir: e.wall.dir, z: 0, top: s.y1, src: s }, s.y1 - ny); }
        }
        // a platform at the top: over it (one that starts beside the column: step across onto its end)
        const l = W.ledges.find((q) => Math.abs(q.y - c.y1) <= 10 && q.x0 <= c.x1 + 12 && q.x1 >= c.x0 - 12 && q.x1 - q.x0 > 24);
        if (l) {
          p.y = ny;
          const endX = p.x < l.x0 + 6 ? l.x0 + 10 * K : p.x > l.x1 - 6 ? l.x1 - 10 * K : null;
          if (endX !== null) p.facing = endX > p.x ? 1 : -1;
          return startMantle({ kind: 'bar', x: p.x, y: l.y, dir: p.facing, z: c.z || 0, top: l.y, src: c, endX }, l.y - ny);
        }
      }
    }
    const floor = Math.max(W.floorY, c.y0);
    if (ny <= floor) {
      ny = floor;
      if ((I.down || I.axis !== 0) && ny <= W.floorY + 0.5) { p.y = ny; letGo(); p.mode = 'ground'; p.grounded = true; p._regrab = 0.2; animate(dt); return; }
    }
    p._climbD += ny - p.y;
    p.y = ny;
    if (!e.wall && I.axis !== 0) e.face = Math.sign(I.axis);
    p.facing = e.face;
    p.x = e.x - p.facing * CLIMB.hx;
    setState('climb');
    const n = 6, fc = p._climbD / CLIMB.cycle * n, f = Math.floor(fc);
    p.anim = { clip: 'climb', frame: ((f % n) + n) % n, f: fc };
  }

  return p;
}
