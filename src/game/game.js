// AZAHAR game - the GAME: wires input, player, puppet, weapon, shops and the camera director onto an engine whose
// scene is already built (the street), and runs them on the fixed-step loop.
//
//   const game = createGame(engine, { world: { solids, ledges }, start: { x }, shops, makeRoom, cutaways, pois });
//   game.start();                 // real time (requestAnimationFrame)
//   game.advance(seconds);        // or by hand, deterministic (captures): then game.draw()
//   game.bus.on('impact', ...)    // the events (events.js)
//
// The flexible part: abilities (a dash, a power, a grapple...) are meant to plug in as `game.abilities`: objects
// with update(dt, game) called every step after the player; they read game.input and act on game.player /
// game.director / game.bus. None exists yet (the design is open); the weapon is the first such system.

import { createBus } from './events.js';
import { createInput } from './input.js';
import { createLoop } from './loop.js';
import { createWorld } from './physics.js';
import { createPlayer } from './player.js';
import { createAvatar } from './avatar.js';
import { createWeapon } from './weapon.js';
import { createDirector } from './director.js';
import { createRooms } from './rooms.js';

/**
 * @param {Object} engine
 * @param {Object} o
 * @param {Object} [o.world]      street collisions (physics.js createWorld options)
 * @param {{x:number, y?:number, facing?:number}} [o.start]
 * @param {Object[]} [o.shops]    slots (CONTRATO.md); with o.makeRoom
 * @param {Function} [o.makeRoom]
 * @param {Object[]} [o.cutaways] street sprites with .cutaway = slot id
 * @param {Object[]} [o.pois]     points of interest for the focus { x, z, r, weight }
 * @param {Function} [o.roomFloor] (builtRoom) => void, adds floor / wall planes to a room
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
  const rooms = createRooms(engine, { shops: o.shops || [], makeRoom: o.makeRoom, sprites: o.cutaways || [], bus, director, floor: o.roomFloor });
  for (const b of rooms.built) for (const p of b.room.pois || []) director.pois.push({ x: p.x, z: 38.4 + p.zRel, weight: p.weight, r: 200 });
  const weapon = createWeapon(engine, { bus, getWorld: () => player.world, getZ: () => rooms.z, tune: tune.weapon });
  director.reserve();

  bus.on('jump', () => director.punch('jump'));
  bus.on('land', (e) => director.punch('land', 0.4 + 0.6 * e.k));
  bus.on('shoot', () => director.punch('shoot'));
  bus.on('shake', (e) => director.shake(+e.strength || 0));

  const game = {
    engine, bus, input, player, avatar, weapon, director, rooms, world,
    /** extra systems: { update(dt, game) } (abilities, powers ... see the header) */
    abilities: [],
    /** simulation time */
    get time() { return loop.t; },
    step(dt, t) {
      input.poll(t);
      const busy = rooms.update(dt, player, input, avatar);
      if (!busy) player.update(input, dt);
      for (const a of game.abilities) a.update(dt, game);
      avatar.z = rooms.z;
      avatar.update(player, t);
      weapon.update(dt, player, avatar, input, !busy && rooms.phase !== 'entering');
      director.update(dt, t, { x: player.x, y: player.y, vx: player.vx, vy: player.vy, facing: player.facing,
        grounded: player.grounded, running: player.running, still: player.aim < 0.8 ? 0 : player.still, aiming: player.aim < player.tune.aimHold, z: rooms.z });
      engine.update(t, dt);
    },
    draw() { director.apply(); engine.draw(loop.t); },
    /**
     * Draw the whole set once behind the loading screen, so the first look at every part of the street does not
     * stall in the middle of play (the GPU realises textures, mipmaps and shader states on their first use: up to
     * ~0.6 s measured on a desktop GPU). Sweeps the camera over the director bounds, then puts it back.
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
  const loop = createLoop({ step: 1 / 120, update: (dt, t) => game.step(dt, t), render: () => game.draw() });
  game.loop = loop;
  director.snap({ x: player.x, y: player.y, facing: player.facing, z: 0 });
  avatar.update(player, 0);
  return game;
}
