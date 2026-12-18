// AZAHAR game - the PLAYER CONTROLLER of the side-scrolling walk plane: walk, run, jump (coyote time, jump buffer,
// variable height, a little hang at the top while the button is held), fall, land, crouch. Pure simulation: it
// reads the input actions, moves a box through a physics world (physics.js) and exposes the state that the art
// (src/art/player) and the camera director read.
// It knows nothing about the engine.
//
// Units: world px of the walk plane (1 m = 42 px, the player is 74 px tall), seconds. All tuning lives in
// PLAYER_TUNING and can be changed live (player.tune).

import { moveBox } from './physics.js';

export const PLAYER_TUNING = {
  walk: 104, run: 212, crouchWalk: 46,          // top speeds, px/s
  accel: 1500, decel: 1900, turn: 2600,          // on the ground, px/s^2 (turn = braking to change direction)
  airAccel: 950, airDecel: 500,
  gravity: 1750, fallGravity: 1.3, maxFall: 920, // fallGravity multiplies gravity once past the apex
  jumpSpeed: 530, runJumpBonus: 40,              // px/s up (jump ~ 80 px, a bit more when running)
  jumpCut: 0.45,                                 // vy multiplier when jump is released while still rising
  apexV: 90, apexGravity: 0.6,                   // holding jump near the top (|vy| < apexV): gravity x apexGravity
  coyote: 0.1, buffer: 0.13,                     // seconds
  landHard: 640, landSoft: 300,                  // fall speed (px/s) of a hard / soft landing
  landTime: 0.22, landTimeSoft: 0.1,             // how long the landing pose holds (hard / soft)
  w: 20, h: 68, crouchH: 44,                     // collision box
  aimHold: 0.4,                                  // seconds the arms stay up after a shot
  walkCycle: 43, runCycle: 79,                   // px per gait cycle (art/player/poses.js GAIT: feet do not slide)
};

/**
 * @param {Object} o
 * @param {number} [o.x=0] @param {number} [o.y=0]  start position (feet)
 * @param {Object} o.world   physics world (physics.js createWorld)
 * @param {Object} [o.bus]   event bus: emits 'jump', 'land'
 */
export function createPlayer(o) {
  const T = { ...PLAYER_TUNING, ...(o.tune || {}) };
  const p = {
    tune: T,
    world: o.world,
    bus: o.bus || null,
    x: o.x || 0, y: o.y || 0, vx: 0, vy: 0,
    /** 1 = facing right, -1 = left */
    facing: 1,
    grounded: true, crouching: false, running: false, groundKind: 'floor',
    /** 'idle' | 'walk' | 'run' | 'jump' | 'fall' | 'land' | 'crouch' */
    state: 'idle',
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
    _coyote: 0, _buffer: 0, _landT: 0, _jumpHeld: false,
    get box() { return { x: p.x, y: p.y, w: T.w, h: p.crouching ? T.crouchH : T.h }; },
    get h() { return p.crouching ? T.crouchH : T.h; },
    /** One simulation step. @param {Object} input  input.js (actions) @param {number} dt */
    update(input, dt) {
      const A = input.a, ctl = p.control;
      const axis = ctl ? input.axis : 0;
      const wantDown = ctl && A.down.held;
      // ---- crouch (only on the ground; stands up only where there is room)
      if (p.grounded && wantDown && !p.crouching) p.crouching = true;
      else if (p.crouching && (!wantDown || !p.grounded)) {
        const tall = { x: p.x, y: p.y, w: T.w, h: T.h };
        const blocked = p.world.solids.some((s) => tall.x + T.w / 2 > s.x0 && tall.x - T.w / 2 < s.x1 && s.y0 < p.y + T.h && s.y0 >= p.y + T.crouchH - 1);
        if (!blocked) p.crouching = false;
      }
      p.running = ctl && A.run.held && !p.crouching;
      const top = p.crouching ? T.crouchWalk : (p.running ? T.run : T.walk) * Math.max(Math.abs(axis), axis !== 0 ? 0.35 : 0);
      const want = Math.sign(axis) * top;
      // ---- horizontal speed
      let acc;
      if (p.grounded) acc = want === 0 ? T.decel : (Math.sign(want) !== Math.sign(p.vx) && p.vx !== 0 ? T.turn : T.accel);
      else acc = want === 0 ? T.airDecel : T.airAccel;
      const dv = want - p.vx, step = acc * dt;
      if (!p.free) p.vx += Math.abs(dv) <= step ? dv : Math.sign(dv) * step;
      else if (axis !== 0) p.vx += Math.sign(axis) * T.airAccel * 0.25 * dt;        // a little steering
      if (axis !== 0 && (p.grounded || Math.sign(axis) !== p.facing)) p.facing = axis > 0 ? 1 : -1;
      // ---- jump: buffer + coyote, cut on release; down + jump drops through a ledge
      p._coyote = p.grounded ? T.coyote : Math.max(0, p._coyote - dt);
      p._buffer = ctl && A.jump.pressed ? T.buffer : Math.max(0, p._buffer - dt);
      let drop = false;
      if (p._buffer > 0 && p._coyote > 0) {
        if (wantDown && (p.groundKind === 'ledge' || p.groundKind === 'ramp')) { drop = true; p._buffer = 0; }
        else {
          p.vy = T.jumpSpeed + (p.running ? T.runJumpBonus * Math.min(1, Math.abs(p.vx) / T.run) : 0);
          p.grounded = false; p.crouching = false; p._coyote = 0; p._buffer = 0; p._jumpHeld = true;
          setState('jump');
          if (p.bus) p.bus.emit('jump', { x: p.x, y: p.y, vx: p.vx });
        }
      }
      if (p._jumpHeld && (!A.jump.held || !ctl) && p.vy > 0) { p.vy *= T.jumpCut; p._jumpHeld = false; }
      if (p.vy <= 0) p._jumpHeld = false;
      // ---- gravity
      if (!p.grounded || drop) {
        const hang = ctl && A.jump.held && Math.abs(p.vy) < T.apexV ? T.apexGravity : 1;   // a little float at the top
        p.vy -= T.gravity * (p.vy < 0 ? T.fallGravity : 1) * hang * dt;
      }
      else p.vy = -30;                                           // keep pressing on the ground (slopes)
      p.vy = Math.max(p.vy, -T.maxFall);
      // ---- move
      const fallV = -p.vy, was = p.grounded;
      const b = p.box;
      const c = moveBox(p.world, b, p.vx * dt, p.vy * dt, { dropThrough: drop, wasGrounded: was && !drop });
      p.x = b.x; p.y = b.y;
      if (c.wallL && p.vx < 0 || c.wallR && p.vx > 0) p.vx = 0;
      if (c.ceiling && p.vy > 0) p.vy = 0;
      p.grounded = c.ground && p.vy <= 0;
      p.groundKind = c.groundKind;
      if (p.grounded && p.free) p.free = false;
      if (p.grounded && !was) {
        p.landSpeed = fallV;
        p.landK = Math.max(0, Math.min(1, (fallV - T.landSoft) / (T.landHard - T.landSoft)));
        p.vy = 0;
        if (fallV > T.landSoft * 0.5) {
          p._landT = fallV > T.landSoft ? T.landTime * (0.5 + 0.5 * p.landK) : T.landTimeSoft;
          setState('land');
          if (p.bus) p.bus.emit('land', { x: p.x, y: p.y, speed: fallV, k: p.landK });
        }
      }
      // ---- animation state
      p.stateTime += dt;
      p.aim += dt;
      p._landT -= dt;
      const sp = Math.abs(p.vx);
      if (p.grounded) {
        p.gait = (p.gait + sp * dt / (sp > T.walk * 1.15 ? T.runCycle : T.walkCycle)) % 1;  // one cycle = two steps
        if (p.state === 'land' && p._landT > 0) { /* hold */ }
        else if (p.crouching) setState('crouch');
        else if (sp > T.walk * 1.15) setState('run');
        else if (sp > 8) setState('walk');
        else setState('idle');
      } else setState(p.vy > 0 ? 'jump' : 'fall');
      p.still = p.grounded && sp < 4 ? p.still + dt : 0;
    },
  };
  function setState(s) { if (p.state !== s) { p.state = s; p.stateTime = 0; } }
  return p;
}
