// AZAHAR game - the GAME: wires input, player, puppet, weapon, shops and the camera director onto an engine whose
// scene is already built (the street), and runs them on the fixed-step loop.
//
//   const game = createGame(engine, { world: { solids, ledges }, start: { x }, shops, makeRoom, cutaways, pois });
//   game.start();                 // real time (requestAnimationFrame)
//   game.advance(seconds);        // or by hand, deterministic (captures): then game.draw()
//   game.bus.on('impact', ...)    // the events (events.js)
//
// The simulation runs in fixed steps of 1/120 s (loop.js); every drawn frame shows the state between the last two
// steps (render interpolation of the camera and the puppet), so motion is even at 60, 75, 144 Hz or any rate.
//
// The flexible part: abilities (a dash, a power, a grapple...) are meant to plug in as `game.abilities`: objects
// with update(dt, game) called every step after the player; they read game.input and act on game.player /
// game.director / game.bus. None exists yet (the design is open); the weapon is the first such system.

import { createBus } from './events.js';
import { createInput } from './input.js';
import { createLoop } from './loop.js';
import { createWorld } from './physics.js';
import { createPlayer } from './player.js';
import { createPuppet as createAvatar } from '../art/player/puppet.js';   // the live puppet (avatar.js: the sheet one)
import { createWeapon } from './weapon.js';
import { createDirector } from './director.js';
import { createRooms } from './rooms.js';
import { createFeel } from './feel.js';
import { createOccluders } from './occluders.js';
import { createArsenal } from './arsenal.js';
import { createAim } from './aim.js';
import { createWheel } from './wheel.js';

/**
 * @param {Object} engine
 * @param {Object} o
 * @param {Object} [o.world]      street collisions (physics.js createWorld options)
 * @param {{x:number, y?:number, facing?:number}} [o.start]
 * @param {Object[]} [o.shops]    slots (CONTRATO.md); with o.makeRoom
 * @param {Function} [o.makeRoom]
 * @param {Object[]} [o.cutaways] street sprites with .cutaway = slot id, or groups { id, sprites } (market.js)
 * @param {Object[]} [o.doors]    the same for the doors of the slots (they open as the player goes in)
 * @param {Object[]} [o.placeholders]  the street's stand-in rooms { id, sprites, planes, light } (taken away)
 * @param {Object[]} [o.pois]     points of interest for the focus { x, z, r, weight }
 * @param {Function} [o.roomFloor] (builtRoom) => void, floor / wall planes for rooms that bring none
 * @param {Object} [o.roomTune]   rooms.js tuning (enterTime, dimStreet, zoomIn, streetLights, streetShadows)
 * @param {boolean} [o.hud]       false = no arsenal HUD
 * @param {Object} [o.input]      an input (default: keyboard + gamepad on window)
 * @param {{camera?:Object, player?:Object, weapon?:Object}} [o.tune]  overrides of DIRECTOR_TUNING / PLAYER_TUNING /
 *                                WEAPON_TUNING (given here, not changed later: springs and the lens reserve read them once)
 */
export function createGame(engine, o = {}) {
  const bus = createBus();
  const input = o.input || createInput();
  const world = createWorld(o.world || {});
  const start = o.start || { x: 0 };
  const tune = o.tune || {};
  const player = createPlayer({ x: start.x, y: start.y || 0, world, bus, tune: tune.player });
  player.facing = start.facing || 1;
  const avatar = createAvatar(engine);
  const director = createDirector(engine, { pois: o.pois || [], bounds: o.bounds, tune: tune.camera });
  const rooms = createRooms(engine, { shops: o.shops || [], makeRoom: o.makeRoom, cutaways: o.cutaways, doors: o.doors,
    placeholders: o.placeholders, bus, director, floor: o.roomFloor, tune: o.roomTune });
  for (const b of rooms.built) for (const p of b.room.pois || []) director.pois.push({ x: p.x, z: 38.4 + p.zRel, weight: p.weight, r: 200 });
  // the depth of the player's plane: the street / a room's walk plane, plus how far into a facade a climb takes it
  // (inside a room of the upper storeys, heights.js: that room's plane)
  const baseZ = () => (game.heights && game.heights.z !== null ? game.heights.z : rooms.z);
  const planeZ = () => baseZ() + (player.depth || 0);
  const weapon = createWeapon(engine, { bus, getWorld: () => player.world, getZ: planeZ, tune: tune.weapon,
    room: () => (game.heights && game.heights.room) || (rooms.phase === 'street' ? null : { ceiling: rooms.ceiling, front: rooms.front }) });
  // the player always stands out from the street: a stronger eye light (lookFree: it keeps its reach under the look's
  // shorter lights); the rims are the puppet's own (two small back lights in the colours of the neon around them)
  if (avatar.fill) { avatar.fill.lookFree = true; avatar.fill.intensity *= 1.5; avatar.fill.radius = Math.max(avatar.fill.radius || 0, 110); }
  director.reserve();
  const feel = createFeel(engine, { bus, input });
  const occluders = createOccluders(engine);
  const pose0 = {}, pose1 = {};           // the camera one step ago and now (render interpolation)

  bus.on('jump', () => director.punch('jump'));
  bus.on('land', (e) => director.punch('land', 0.4 + 0.6 * e.k));
  bus.on('shoot', () => director.punch('shoot'));
  bus.on('shake', (e) => director.shake(+e.strength || 0));
  bus.on('explode', (e) => { if ((+e.energy || 0) >= 90) director.reveal(Math.min(1, e.energy / 150)); });   // look what you did
  bus.on('camhit', (e) => game.cameraHit(e));
  // ACTION round the player (director: a lot happening pulls the operator's zoom out): blasts near, shakes, things
  // breaking, plus game.activity() (the page: bodies tumbling, traffic), fading over a couple of seconds
  let actionPulse = 0;
  const near = (x) => (x === undefined ? 1 : Math.max(0, 1 - Math.abs(x - player.x) / 700));
  bus.on('explode', (e) => { actionPulse += Math.min(1, (+e.energy || 100) / 120) * near(e.x); });
  bus.on('shake', (e) => { actionPulse += 0.6 * Math.min(1, +e.strength || 0); });
  for (const ev of ['break', 'pop', 'ignite']) bus.on(ev, (e) => { actionPulse += 0.04 * near(e && e.x); });
  let slowLeft = 0, slowScale = 1, flash = 0;
  let dofBase = null;                              // engine.post.dof before the weapon menu softened it
  // slow motion has two owners: a camera hit (a moment) and the weapon menu (while it is open); the slower wins
  let baseExposure = engine.post.exposure === undefined ? 1 : engine.post.exposure;

  const game = {
    engine, bus, input, player, avatar, weapon, director, rooms, world, feel, occluders,
    /** the weapons and powers (arsenal.js): game.arsenal.register({ id, key, name, fire, hold, release, update }) */
    arsenal: null,
    /** the mouse / right-stick aim and the sight (aim.js): game.aim.target, game.aim.pick = (cssX, cssY) => ... */
    aim: null,
    /** the secondary action (right mouse button) when the active entry has no alt(ctx): set by the page */
    secondary: null,
    /** the street's exposure before the shop's eye, the flashes and the menu (a camera preset may change it) */
    get exposureBase() { return baseExposure; },
    set exposureBase(v) { baseExposure = +v || 1; },
    /** the start (boot.js: seated at the loading screen's camera until the first press), set by the page, or null */
    boot: null,
    /** null, or () => 0..1: what moves round the player beyond the events (the page: bodies tumbling, traffic) */
    activity: null,
    /** the ways in at height (heights.js, set by the page from the city's entrances), or null */
    heights: null,
    /** the weapon menu (wheel.js): Tab / middle button / LB held, slow motion while it is open */
    wheel: null,
    /** depth of the plane the player is on now (rooms.z + player.depth while climbing a facade) */
    get planeZ() { return planeZ(); },
    /** extra systems: { update(dt, game) } (abilities, powers ... see the header) */
    abilities: [],
    /**
     * CAMERA HIT for powers and blasts (also the bus event 'camhit' with the same fields): shake (0..1 trauma),
     * zoom (punch-in as a fraction of the zoom, e.g. 0.06; negative kicks out), flash (exposure added for an
     * instant, e.g. 0.35; negative darkens; it dies over a few drawn frames), slow (time scale of a moment of slow
     * motion, e.g. 0.25; 0 / 1 = none) for slowTime REAL seconds (default 0.25), then back to normal in ~0.15 s.
     * Slow motion acts on the real-time loop only (game.start); captures with game.advance stay in simulation time.
     */
    cameraHit({ shake = 0, zoom = 0, flash: fl = 0, slow = 0, slowTime = 0.25 } = {}) {
      director.hit(shake, zoom);
      if (Math.abs(fl) > Math.abs(flash)) flash = fl;
      // the strength of the slow motion (director.tune.slowMo: 0 = none, 1 = as asked, more = slower)
      const sm = director.tune.slowMo === undefined ? 1 : director.tune.slowMo;
      if (slow > 0 && slow < 1) slow = sm > 0 ? Math.max(0.05, 1 - (1 - slow) * sm) : 1;
      if (slow > 0 && slow < 1) { slowScale = Math.min(slowLeft > 0 ? slowScale : 1, slow); slowLeft = Math.max(slowLeft, slowTime); loop.timeScale = Math.min(loop.timeScale, slowScale); }
    },
    /** simulation time */
    get time() { return loop.t; },
    step(dt, t) {
      Object.assign(pose0, pose1);
      avatar.snapshot();
      input.poll(t);
      // the ways in at height (heights.js) first; the street's shops only while not up there
      const high = game.heights ? game.heights.update(dt, player, input) : false;
      const busy = high || (game.heights && game.heights.active ? false : rooms.update(dt, player, input, avatar));
      if (!busy) player.update(input, dt);
      for (const a of game.abilities) a.update(dt, game);
      if (game.boot) game.boot.update(dt);
      avatar.z = baseZ();
      avatar.update(player, t);
      game.aim.update(dt);
      const free = !busy && rooms.phase !== 'entering';
      game.wheel.update(dt);
      game.arsenal.update(dt, t, free && !game.wheel.open);
      weapon.update(dt, player, avatar, input, free && !!game.arsenal.active.carbine);
      const aim = game.aim, sight = aim.active && aim.recent;
      director.update(dt, t, { x: player.x, y: player.y, vx: player.vx, vy: player.vy, facing: player.facing,
        grounded: player.grounded, running: player.running, still: player.aim < 0.8 || sight ? 0 : player.still,
        aiming: player.aim < player.tune.aimHold, z: planeZ(), support: player.support,
        action: Math.min(1, actionPulse + (game.activity ? game.activity() : 0)),
        sight: sight ? { x: aim.plane.x, y: aim.plane.y, z: aim.target.z } : null });
      actionPulse = Math.min(1.5, actionPulse) * Math.exp(-dt / 2.5);
      director.pose(pose1);
      feel.update(dt, player, baseZ(), rooms.phase === 'street' && engine.scene.rain && engine.scene.rain.intensity > 0);
      occluders.update(dt, player, baseZ(), pose1, rooms.opening);
      engine.update(t, dt);
    },
    /** Draw the frame. alpha (0..1, default 1): where between the last two simulation steps it is shown. */
    draw(alpha = 1) {
      director.write(pose0, pose1, alpha);
      // exposure: the street's, x the eye adapting inside a shop (rooms.exposure), x the flash of a camera hit (it
      // dies per drawn frame, not game time)
      const mk = game.wheel ? game.wheel.k : 0;        // the weapon menu darkens and softens the scene
      engine.post.exposure = baseExposure * rooms.exposure * Math.max(0.35, 1 + flash) * (1 - 0.4 * mk);
      // the menu's softening scales the DOF it found when it opened (never the value of the last frame: that
      // compounded frame after frame and left the whole street blurred once the menu had been open)
      if (mk > 0) {
        if (dofBase === null) dofBase = engine.post.dof;
        engine.post.dof = dofBase * (1 + 2.5 * mk);
      } else if (dofBase !== null) { engine.post.dof = dofBase; dofBase = null; }
      if (flash) flash = Math.abs(flash) < 0.01 ? 0 : flash * 0.72;
      avatar.place(alpha);
      game.aim.draw();
      game.wheel.draw();
      engine.draw(loop.t - (1 - alpha) * loop.step);
    },
    /**
     * Draw the whole set once behind the loading screen, so the first look at every part of the street does not
     * stall in the middle of play (the GPU realises textures, mipmaps and shader states on their first use: a few
     * tens of ms each, measured on a desktop GPU). Sweeps the camera over the director bounds, then puts it back.
     */
    warm(o = {}) {
      const b = director.bounds || { x0: player.x - 600, x1: player.x + 600 };
      const step = o.step || 320, gl = engine.gl, px = new Uint8Array(4);
      const cam = engine.camera, keep = { ...cam };
      for (let x = b.x0; x <= b.x1 + step - 1; x += step) {
        director.apply();
        cam.x = Math.min(x, b.x1);
        engine.draw(loop.t);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      }
      Object.assign(cam, keep);
    },
    advance(seconds) { return loop.advance(seconds); },
    start() { loop.start(); },
  };
  const loop = createLoop({ step: 1 / 120, update: (dt, t) => game.step(dt, t), render: (t, alpha, fdt) => {
    // the moment of slow motion of a camera hit runs out in real time, then eases back to normal speed
    if (slowLeft > 0) slowLeft -= fdt;
    const want = Math.min(slowLeft > 0 ? slowScale : 1, game.wheel ? game.wheel.timeScale : 1);
    loop.timeScale += (want - loop.timeScale) * Math.min(1, fdt / (want < loop.timeScale ? 0.06 : 0.15));
    game.draw(alpha);
  } });
  game.loop = loop;
  game.arsenal = createArsenal(game, { hud: o.hud });
  game.aim = createAim(game, { sight: o.hud, help: o.hud });
  game.wheel = createWheel(game, { ui: o.hud });
  director.snap({ x: player.x, y: player.y, facing: player.facing, z: 0 });
  director.update(0, 0, { x: player.x, y: player.y, vx: 0, vy: 0, facing: player.facing, grounded: true, running: false, still: 0, z: 0 });
  director.pose(pose1); Object.assign(pose0, pose1);
  avatar.update(player, 0);
  avatar.snapshot();
  return game;
}
