// AZAHAR game - PHYSICAL WEAPONS: five over-the-top tools that grab, pull, smash, blow and cut the street. They do
// nothing to the scene by themselves: they speak to the destruction system (src/destruct: impact, explode, cut,
// launch, its loose bodies) and to the camera (game.cameraHit). Everything that breaks stays in lonchas.
//
//   const bridge = attachDestruction(engine, game);
//   const gear = attachPhysicalWeapons(engine, game, bridge);    // registers them in game.arsenal
//
// Since destruct.tear (3e12d04) things come apart BIT BY BIT while a weapon pulls: the weakest joints first (glass,
// putty, the wood of a frame, the bricks at an edge), in small pieces that break up further when they hit.
//
//   7 銛 ARPÓN   a hook on a steel cable. While you hold, it TEARS along the cable at what it bit (a small loose
//                thing, a sign, a lamp, comes off whole); aimed UP
//                it bites high (a wall, a balcony, a scaffold) and holds: you SWING from it while the trigger is held
//                (let go to fly off).
//   8 磁 IMÁN    hold: everything around is torn towards you a piece at a time (windows lose their glass, then their
//                frames, walls their bricks...) and the pieces circle you as a ball; let go: the ball is thrown where
//                you aim and breaks up (destruct.crush) where it lands.
//   9 槌 MAZO    hold to charge, let go to strike: what stands in front is torn away in pieces in an arc, what is
//                loose there breaks up, a charged blow goes through the wall behind.
//     波 ONDA    (mouse wheel) a cone of air: what is in the cone is torn away from the front back, the rubble is
//                pushed, the rain is blown sideways and the windows give their glass one after the other.
//     鋸 SIERRA  (mouse wheel) a spinning disc that bounces along the street, between the pavement and the facades,
//                cutting everything it touches for three seconds and breaking up the pieces it meets.
// Aim (arsenal.js): the sight (mouse / right stick: ctx.aim and ctx.target, the point of the world under it), or with
// the keys only horizontal, UP = 55 degrees up, DOWN in the air = 45 degrees down. The harpoon bites exactly where
// the sight is when there is something there; the magnet's ball lands there; the wave and the saw go towards it.
// INSIDE A SHOP (game.rooms.phase !== 'street'; Destruction registers the room's walls and loose things as bodies)
// they all work on the room's plane (c.z), with ROOM.reach of the street's reach and ROOM.force of its force: the
// facade behind the street becomes the room's back wall (c.z + ROOM.back), the disc bounces between the room's floor,
// a low ceiling and the room's depth.
// BUDGET: no tearing while the destruction has more than 1000 bodies or the particles pass 2200; tear() is called
// at most every other step (it spends up to ~2 ms and 24 pieces a call); one light (the disc's).

import { createSpriteData } from '../art/spritedata.js';

const DEG = Math.PI / 180;
const FACADE_Z = 38.4;
// heights on the 58 px character (world px above the feet): the chest (the rope), the hand (the magnet's ball), the
// hammer's blow and its charge, and how high a hook must bite to swing
const CHEST = 34.5, HAND = 39, BLOW = 31, CHARGE = 33, HIGH = 63;
const ROOM = { reach: 0.55, force: 0.7, back: 30, ceil: 150 };

/**
 * @param {Object} engine @param {Object} game  createGame(...) @param {Object} bridge  attachDestruction(...)
 * @returns {{list: Object[]}}
 */
export function attachPhysicalWeapons(engine, game, bridge) {
  const D = bridge.destruct, sys = D._sys, fx = sys.fx, phys = sys.phys, scene = engine.scene;
  const P = game.player;
  let seed = 4242;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const busy = () => D.stats.bodies > 1000 || (engine.particles && engine.particles.count > 2200);
  const later = [];                                   // [{ t, fn }] on the game clock
  const at = (dt, fn) => later.push({ t: game.time + dt, fn });
  const loose = (t) => t.kind !== 'building' && !t._launched;
  const inside = () => !!game.rooms && game.rooms.phase !== 'street';
  const R = () => (inside() ? ROOM.reach : 1), F = () => (inside() ? ROOM.force : 1);
  /** the wall behind: the street's facade, or the room's back wall */
  const backZ = (c) => (inside() ? c.z + ROOM.back : FACADE_Z);

  /** The first solid destructible texel along a ray (x, y) + s (dx, dy), s <= maxT, of slabs between zMin and zMax,
   *  at least minY high. */
  function march(x, y, dx, dy, maxT, zMin = -40, zMax = 60, minY = -1e9) {
    let best = null;
    for (const t of D.targets) {
      if (t.zFront > zMax || t.zBase < zMin) continue;
      let t0 = 0, t1 = best ? best.t : maxT;
      if (Math.abs(dx) > 1e-9) { let a = (t.X0 - x) / dx, b = (t.X1 - x) / dx; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (x < t.X0 || x > t.X1) continue;
      if (Math.abs(dy) > 1e-9) { let a = (t.Y0 - y) / dy, b = (t.Y1 - y) / dy; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); } else if (y < t.Y0 || y > t.Y1) continue;
      if (t0 > t1) continue;
      const step = Math.max(0.8, t.texelWorld * 0.8);
      for (let s = t0; s <= t1; s += step) {
        const X = x + dx * s, Y = y + dy * s;
        if (Y < minY) continue;
        const code = t.solidAt(X, Y);
        if (!code) continue;
        const Z = t.zOfCode(code - 1);
        if (Z < zMin || Z > zMax) continue;
        best = { t: s, x: X, y: Y, z: Z, target: t };
        break;
      }
    }
    return best;
  }

  /** A line of short-lived particles from a to b (a cable, a beam): exact in depth, one step long. */
  function line(ax, ay, az, bx, by, bz, color, every = 4, alpha = 1) {
    const n = Math.max(2, Math.min(160, Math.round(Math.hypot(bx - ax, by - ay, bz - az) / every)));
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      scene.spawn({ x: ax + (bx - ax) * k, y: ay + (by - ay) * k, z: az + (bz - az) * k, life: 0.02, size: [1, 1], color, alpha: [alpha, alpha], blend: 'alpha', lit: true });
    }
  }

  // ================================================================================================= 7 ARPÓN
  const H = { state: 'idle', x: 0, y: 0, z: 0, vx: 0, vy: 0, t: 0, L: 0, target: null, hold: false };
  const harpoon = {
    id: 'arpon', key: '7', name: 'ARPÓN', glyph: '銛',
    fire(c) {
      if (H.state !== 'idle') { detach(); return; }
      // at the sight: the hook flies to the point under it and bites there, whatever its depth
      const g = c.target && c.target.hit, q = game.aim && game.aim.active ? game.aim.plane : null;
      H.goal = g && q ? { x: c.target.x, y: c.target.y, z: c.target.z, target: g.target, dist: Math.hypot(q.x - c.x, q.y - c.y) } : null;
      H.travel = 0;
      // else, flat, it flies along the street (stalls, posts, signs: not the facade behind); aimed up, into the wall
      const room = inside();
      Object.assign(H, { state: 'fly', x: c.x, y: c.y, z: c.z, vx: c.aim[0] * 1500, vy: c.aim[1] * 1500, t: 0, target: null, hold: true, zMin: room ? c.z - 40 : -40, zMax: H.goal || room || c.aim[1] <= 0.3 ? c.z + 24 : 60, free: !room && c.aim[1] > 0.3 ? 230 : 0 });   // aimed up it flies 230 px before it can bite (the wall is everywhere)
      game.cameraHit({ shake: 0.12, zoom: 0.015 });
    },
    release() { H.hold = false; if (H.state === 'swing') detach(true); else if (H.state === 'pull') detach(); },
    update(dt, c) {
      if (H.state === 'idle') return;
      H.t += dt;
      const hx = c.x, hy = c.y, hz = c.z;
      if (H.state === 'fly') {
        const nx = H.x + H.vx * dt, ny = H.y + H.vy * dt, len = Math.hypot(nx - H.x, ny - H.y);
        H.free -= len; H.travel += len;
        // with a point under the sight the hook goes there, over whatever stands in between; else the first thing
        let hit = H.goal ? null : H.free > 0 ? null : march(H.x, H.y, (nx - H.x) / len, (ny - H.y) / len, len, H.zMin, H.zMax);
        if (H.goal && H.travel >= H.goal.dist) hit = { x: H.goal.x, y: H.goal.y, z: H.goal.z, target: H.goal.target };
        if (hit) attach(hit);
        else if (H.t > 0.5 * R() || ny < -6) { detach(); return; }
        else { H.x = nx; H.y = ny; }
      } else if (H.state === 'swing') {
        // the rope is a distance constraint on the player's chest: taut, it takes the outward speed away
        const cx = P.x, cy = P.y + CHEST, dx = cx - H.x, dy = cy - H.y, d = Math.hypot(dx, dy);
        // the winch: fast up to a length whose lowest point clears the street, then slowly while held
        H.L = H.L > H.Lt ? Math.max(H.Lt, H.L - 650 * dt) : Math.max(60, H.L - 20 * dt);
        if (d > H.L) {
          const nx = dx / d, ny = dy / d, k = d - H.L;
          P.x -= nx * k; P.y = Math.max(0, P.y - ny * k);
          const vr = P.vx * nx + P.vy * ny;
          if (vr > 0) { P.vx -= vr * nx; P.vy -= vr * ny; }
          P.grounded = false; P.free = true;
          P.vx += (game.input.axis || 0) * 420 * dt;               // pump the swing
        }
        if (!H.hold) detach(true);
      } else if (H.state === 'pull') {
        if (!H.hold || H.t > 3) { detach(); return; }
        if (H.t > 0.12 && (H.n = (H.n || 0) + 1) % 2 === 0) yank(dt * 2);
        if (H.state === 'idle') return;
      }
      // the cable, and a bright tip
      line(hx, hy, hz - 1, H.x, H.y, H.z - 1, [0.78, 0.82, 0.9], 4);
      scene.spawn({ x: H.x, y: H.y, z: H.z - 2, life: 0.02, size: [2.2, 2.2], color: [1, 0.85, 0.5], alpha: [1, 1], blend: 'add' });
    },
  };
  function attach(hit) {
    Object.assign(H, { x: hit.x, y: hit.y, z: hit.z, target: hit.target, t: 0 });
    fx.sparks(hit.x, hit.y, hit.z - 2, 10, [3, 2.4, 1.6], 220, 0.4);
    if (hit.y > P.y + HIGH) {                                 // up high: it holds, and you swing
      H.state = 'swing';
      H.L = Math.hypot(P.x - hit.x, P.y + CHEST - hit.y);
      H.Lt = Math.max(60, Math.min(H.L * 0.9, hit.y - CHEST - 32));  // the winch yanks the player up to this length
      P.free = true; P.grounded = false; P.vy = Math.max(P.vy, 140);
      game.cameraHit({ shake: 0.25, zoom: 0.03 });
    } else H.state = 'pull';
  }
  function detach(fling) {
    if (fling && H.state === 'swing') { P.free = true; P.vy += 60; game.cameraHit({ zoom: -0.02 }); }
    H.state = 'idle'; H.target = null;
  }
  /** pull, every other step while held: tear along the cable towards the player; a small loose thing comes whole */
  function yank(dt) {
    const t = H.target, dx = P.x - H.x, dy = P.y + CHEST - H.y, d = Math.hypot(dx, dy) || 1;
    if (t && loose(t) && (t.X1 - t.X0) * (t.Y1 - t.Y0) < 1800 && H.t > 0.3) {
      if (!busy()) D.launch(t, [dx / d * 520, dy / d * 520 + 200, -60]);
      game.cameraHit({ shake: 0.3, zoom: 0.03 });
      detach();
      return;
    }
    if (busy()) return;
    const n = D.tear({ x: H.x, y: H.y, z: H.z, r: 24, dir: [dx / d, dy / d, -0.35], force: 420 * F(), dt });
    if (n) { fx.dust(H.x, H.y, H.z - 3, 1, [0.5, 0.48, 0.45], 10, 6); game.director.shake(0.02 + Math.min(0.08, n * 0.01)); }
  }

  // ================================================================================================== 8 IMÁN
  const M = { on: false, pulled: 0, cool: 0, spin: 0, ball: [] };
  const magnet = {
    id: 'iman', key: '8', name: 'IMÁN', glyph: '磁',
    get fieldR() { return 70 * R(); },                 // (sights.js: the field drawn around the hand, at the ball's size)
    get pulling() { return M.on; },
    fire() { M.on = true; M.pulled = 0; M.n = 0; },
    hold(dt, c) {
      const C = { x: P.x + c.facing * 6, y: P.y + HAND, z: c.z - 6 }, r = R();
      M.spin += dt * 5.5;
      // the field tears everything around towards the hand, a piece at a time (every third step: tear is costly;
      // never past ~700 loose bodies, so the rest of the street can still break)
      if (++M.n % 3 === 0 && !busy() && D.stats.bodies < 700) {
        const k = Math.min(1, 0.25 + M.n / 360);                // it bites harder the longer you hold (full in 3 s)
        const n = D.tear({ x: C.x, y: C.y + 30 * r, z: C.z + 20, r: 240 * r, point: [C.x, C.y, C.z], force: 380 * k * F(), dt: dt * 3 });
        M.pulled += n;
        if (n && rnd() < 0.4) fx.sparks(C.x + (rnd() - 0.5) * 200 * r, C.y + rnd() * 120 * r, C.z + 20, 3, [1.2, 1.8, 3], 120, 0.2);
      }
      // the pieces in reach circle the hand as a ball
      M.ball = phys.near(C.x, C.y, C.z, 320 * r, 90);
      const n = M.ball.length;
      M.ball.forEach((i, k) => {
        const b = phys.body(i);
        if (!b) return;
        const th = M.spin + k * 2.399, r = 26 + 22 * ((k * 0.618) % 1) + n * 0.25;
        const tx = C.x + Math.cos(th) * r, ty = C.y + Math.sin(th) * r * 0.75, tz = C.z - 6 + Math.sin(th) * 8;
        phys.wake(i);
        const cl = (v) => Math.max(-900, Math.min(900, v));
        phys.vel(i, cl((tx - b.x) * 9), cl((ty - b.y) * 9), cl((tz - b.z) * 9));
      });
      // the field: blue sparks spiralling in, and a hum in the camera
      for (let k = 0; k < 2; k++) {
        const a = rnd() * 6.283, r = 60 + rnd() * 80;
        scene.spawn({ x: C.x + Math.cos(a) * r, y: C.y + Math.sin(a) * r * 0.7, z: C.z - 4, vx: -Math.cos(a) * r * 3, vy: -Math.sin(a) * r * 2, life: 0.3, size: [1.2, 0.4], color: [0.5, 0.8, 1.6], alpha: [0.9, 0], blend: 'add', drag: 1 });
      }
      if (rnd() < 0.1) game.director.shake(0.04 + n * 0.002);
    },
    release(c) {
      if (!M.on) return;
      M.on = false;
      const C = { x: P.x + c.facing * 6, y: P.y + HAND, z: c.z - 6 }, f = F(), room = inside();
      const ball = phys.near(C.x, C.y, C.z, 340 * R(), 90);
      for (const i of ball) { phys.wake(i); phys.vel(i, (c.aim[0] * (950 + 250 * rnd()) + (rnd() - 0.5) * 120) * f, (c.aim[1] * 950 + 60 + (rnd() - 0.5) * 120) * f, 40 + (rnd() - 0.5) * 80); }
      // where the ball lands it hits like a car: the point under the sight, else the first thing along the throw
      const g = c.target && c.target.hit;
      const hit = g ? { x: c.target.x, y: c.target.y, z: c.target.z, t: Math.hypot(c.target.x - C.x, c.target.y - C.y) }
        : march(C.x, C.y, c.aim[0], c.aim[1], 760 * R(), room ? c.z - 40 : -40, !room && c.aim[1] > 0.3 ? 60 : c.z + 24);
      if (hit && ball.length) {
        const n = ball.length;
        at(hit.t / 1000, () => {
          D.impact({ x: hit.x, y: hit.y, z: hit.z, dir: [c.aim[0], c.aim[1], 0], energy: (40 + 9 * Math.min(n, 40)) * f, radius: 6 + Math.min(n, 40) * 0.35 });
          D.crush({ x: hit.x, y: hit.y, z: hit.z, r: 60 * (room ? ROOM.reach : 1) });   // the ball breaks up against it
          phys.blast(hit.x, hit.y, hit.z, 90, 500 * f);
          game.cameraHit({ shake: 0.3 + Math.min(0.4, n * 0.01) });
        });
      }
      game.cameraHit({ shake: 0.35, zoom: -0.04, slow: ball.length > 10 ? 0.5 : 0, slowTime: 0.14 });
    },
  };

  // =================================================================================================== 9 MAZO
  const K = { charge: 0, on: false };
  const hammer = {
    id: 'mazo', key: '9', name: 'MAZO', glyph: '槌',
    get charge() { return K.on ? K.charge : 0; },       // (sights.js: the impact zone fills with it)
    fire() { K.on = true; K.charge = 0; },
    hold(dt, c) {
      if (!K.on) return;
      K.charge = Math.min(1, K.charge + dt / 1.1);
      const fxp = { x: P.x + c.facing * 20, y: P.y + CHARGE, z: c.z - 6 };
      if (rnd() < 0.3 + K.charge) {
        const a = rnd() * 6.283, r = 18 * (1 - K.charge * 0.5);
        scene.spawn({ x: fxp.x + Math.cos(a) * r, y: fxp.y + Math.sin(a) * r, z: fxp.z, vx: -Math.cos(a) * 60, vy: -Math.sin(a) * 60, life: 0.25, size: [1.4, 0.4], color: [2.4, 1.2 + K.charge, 0.4], alpha: [1, 0], blend: 'add' });
      }
      if (K.charge > 0.98 && rnd() < 0.15) game.director.shake(0.05);
    },
    release(c) {
      if (!K.on) return;
      K.on = false;
      const k = Math.max(0.15, K.charge), f = c.facing;
      K.charge = 0;
      const S = { x: P.x + f * 28, y: P.y + BLOW, z: c.z }, fk = F();
      // what stands in front is torn away in pieces, in an arc; what is loose there breaks up
      const reach = (70 + 150 * k) * R();
      if (!busy()) {
        // (one tear per step, near to far: each can spend ~2 ms)
        [[0.25, 0, 0.5], [0.6, 0.2, 0.45], [0.9, -0.1, 0.4]].forEach(([ax, ay, rr], i) => at(i * 0.017, () => {
          D.tear({ x: P.x + f * reach * ax, y: S.y + 40 * ay, z: S.z + 10, r: (26 + 50 * k) * (rr + 0.5), dir: [f, 0.35, 0.45], force: (2500 + 6500 * k) * fk, dt: 0.1 });
        }));
        at(0.06, () => D.crush({ x: P.x + f * reach * 0.5, y: S.y, z: S.z, r: reach * 0.6 }));
      }
      D.impact({ x: S.x, y: S.y, z: S.z, dir: [f, 0, 0.3], energy: (40 + 160 * k) * fk, radius: 8 + 16 * k });
      // a charged blow goes through the wall behind
      if (k > 0.35) D.explode({ x: S.x + f * 16, y: S.y, z: inside() ? backZ(c) : FACADE_Z + (c.z > 0 ? c.z - FACADE_Z + 40 : 0), radius: (14 + 26 * k) * R(), energy: (80 + 220 * k) * fk, quiet: true, color: [1, 0.68, 0.28] });   // amber
      phys.blast(S.x, S.y, S.z, (90 + 120 * k) * R(), (300 + 600 * k) * fk);
      fx.dust(S.x, P.y + 4, S.z - 2, Math.round(10 + 20 * k), [0.42, 0.42, 0.46], 18, 30);
      fx.sparks(S.x, S.y, S.z - 2, Math.round(8 + 20 * k), [3, 2, 1], 320, 0.5);
      fx.glowLight(S.x, S.y, S.z - 2, [1, 0.7, 0.4], 0.8 * k, 110, 0.1);
      P.vx -= f * 110 * k;
      game.cameraHit({ shake: 0.3 + 0.6 * k, zoom: 0.03 + 0.05 * k, slow: k > 0.6 ? 0.35 : 0, slowTime: 0.18 });
    },
  };

  // =================================================================================================== 0 ONDA
  let waveCool = 0;
  const baseWind = scene.rain ? scene.rain.wind || 0 : 0;
  let gust = 0;
  const wave = {
    id: 'onda', key: null, name: 'ONDA', glyph: '波',
    get range() { return 560 * R(); },                 // (sights.js: the cone)
    fire(c) {
      if (waveCool > 0) return;
      waveCool = 0.8;
      const O = { x: c.x, y: c.y, z: c.z }, dx = c.aim[0], dy = c.aim[1], range = 560 * R(), half = 24 * DEG, speed = 900, fk = F(), BZ = backZ(c);
      // the front: soft streaks of air fanning out
      for (let i = 0; i < 26; i++) {
        const a = Math.atan2(dy, dx) + (rnd() * 2 - 1) * half, sp = speed * (0.7 + 0.4 * rnd());
        scene.spawn({ x: O.x, y: O.y + (rnd() - 0.5) * 10, z: O.z - 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.6, size: [6, 34], color: [0.6, 0.72, 0.95], alpha: [0.42, 0], blend: 'add', shape: 'soft', drag: 1.4 });
        scene.spawn({ x: O.x, y: O.y + (rnd() - 0.5) * 16, z: O.z - 3, vx: Math.cos(a) * sp * 1.2, vy: Math.sin(a) * sp * 1.2, life: 0.35, size: [1.6, 0.6], color: [1.4, 1.6, 2], alpha: [1, 0], blend: 'add', drag: 0.5 });
      }
      // as the front gets there: what is in the cone is torn along it (wider and weaker with the distance), the
      // rubble is pushed, the windows give their glass towards the street one after the other
      // (the street and the facade on alternate steps of the front: one tear at a time, each can spend ~2 ms)
      let i = 0;
      for (let s = 40; s <= range; s += 34, i++) {
        const X = O.x + dx * s, Y = O.y + dy * s, k = 1 - 0.6 * s / range, w = 30 + s * Math.tan(half) * 0.6, odd = i % 2;
        at(s / speed, () => {
          phys.blast(X, Y, O.z, 70, 520 * fk);
          if (busy()) return;
          if (!odd) D.tear({ x: X, y: Y, z: O.z + 14, r: w, dir: [dx, dy, 0.25], force: 2600 * k * fk, dt: 0.1 });
          else if (Y + 60 > 8) {
            D.tear({ x: X, y: Y + 60 * R(), z: BZ, r: 46, dir: [dx * 0.5, dy * 0.5, -0.8], force: 1600 * k * fk, dt: 0.1 });
            fx.glitter(X, Y + 60 * R(), BZ - 6, 4);
          }
        });
      }
      gust = 1;
      game.cameraHit({ shake: 0.45, zoom: -0.05, slow: 0.6, slowTime: 0.12 });
    },
    update(dt) {
      waveCool -= dt;
      if (scene.rain && gust > 0) { gust = Math.max(0, gust - dt * 0.9); scene.rain.wind = baseWind + 2.2 * Math.sign(P.facing || 1) * gust * gust; }
    },
  };

  // ================================================================================================= SIERRA
  const discSD = createSpriteData(15, 15);
  for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) {
    const dx = x - 7, dy = y - 7, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const tooth = r < 7.4 && (r < 6 || Math.cos(a * 12) > 0.1);
    if (!tooth) continue;
    const i = (y * 15 + x) * 4, hub = r < 2, rim = r > 5.2;
    const c = hub ? [60, 62, 70] : rim ? [230, 236, 245] : [150, 158, 172];
    discSD.albedo[i] = c[0]; discSD.albedo[i + 1] = c[1]; discSD.albedo[i + 2] = c[2]; discSD.albedo[i + 3] = 255;
    if (rim) { discSD.emissive[i] = 255; discSD.emissive[i + 1] = 140; discSD.emissive[i + 2] = 60; }
    discSD.normal[i] = 128; discSD.normal[i + 1] = 128; discSD.normal[i + 2] = 200; discSD.normal[i + 3] = 255;
  }
  discSD.frames = [{ x: 0, y: 0, w: 15, h: 15, ax: 7.5, ay: 7.5 }];
  const discTex = engine.createTexture(discSD);
  const discLayer = scene.addLayer({ name: 'sierra', z: 0, lit: true });
  const discSprite = discLayer.add(discTex, { visible: false, emissive: 2.5 });
  const discLight = scene.addLight({ type: 'point', color: [1, 0.6, 0.3], intensity: 0, radius: 120, size: 3, castShadow: false, enabled: false });
  const Dk = { on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, rot: 0 };
  const saw = {
    id: 'sierra', key: null, name: 'SIERRA', glyph: '鋸',
    /** its box: the street (pavement to y 270), or the room (its floor to a low ceiling); vk scales its speed
     *  (sights.js draws the path with it) */
    box() { const room = inside(), fl = room ? (P.world.floorY || 0) : 0; return { floor: fl + 10, ceil: room ? fl + ROOM.ceil : 270, vk: room ? ROOM.reach ** 0.5 : 1 }; },
    fire(c) {
      if (Dk.on) return;
      const room = inside(), B = saw.box();
      Object.assign(Dk, { floor: B.floor, ceil: B.ceil, zLo: room ? c.z - 14 : -14, zHi: room ? c.z + 24 : 34 });   // and its depth
      Object.assign(Dk, { on: true, x: c.x + c.facing * 8, y: Math.max(B.floor + 4, c.y), z: c.z - 2, vx: c.aim[0] * 640 * B.vk, vy: c.aim[1] * 640 + 60, vz: 110 * (room ? 0.5 : 1), t: 0 });
      game.cameraHit({ shake: 0.15, zoom: 0.02 });
    },
    update(dt) {
      if (!Dk.on) { discSprite.visible = false; discLight.enabled = false; return; }
      Dk.t += dt;
      const x0 = Dk.x, y0 = Dk.y;
      Dk.vy -= 260 * dt;
      Dk.x += Dk.vx * dt; Dk.y += Dk.vy * dt; Dk.z += Dk.vz * dt;
      const W = P.world;
      if (Dk.y < Dk.floor) { Dk.y = Dk.floor; Dk.vy = Math.abs(Dk.vy) * 0.85 + 140; fx.sparks(Dk.x, Dk.floor - 8, Dk.z, 6, [3, 2, 1], 220, 0.8); }
      if (Dk.y > Dk.ceil) { Dk.y = Dk.ceil; Dk.vy = -Math.abs(Dk.vy); }
      if (Dk.z > Dk.zHi || Dk.z < Dk.zLo) { Dk.vz = -Dk.vz; Dk.z = Math.max(Dk.zLo, Math.min(Dk.zHi, Dk.z)); game.director.shake(0.06); }
      if (Dk.x < W.x0 + 20 || Dk.x > W.x1 - 20) Dk.vx = -Dk.vx;
      D.cut({ x0, y0, x1: Dk.x, y1: Dk.y, z: Dk.z, width: 3.5, depth: 12, energy: 60, lazy: true });
      if ((Dk.n = (Dk.n || 0) + 1) % 12 === 0) D.crush({ x: Dk.x, y: Dk.y, z: Dk.z, r: 16 });
      if (rnd() < 0.6) fx.sparks(Dk.x, Dk.y, Dk.z - 2, 2, [3, 1.8, 0.8], 200, 0.3);
      Dk.rot += dt * 40;
      const p = 384 / (384 + Dk.z);
      discLayer.z = Dk.z;
      Object.assign(discSprite, { visible: true, x: Dk.x * p, y: Dk.y * p, rot: Dk.rot, scale: p * 2.4 });
      Object.assign(discLight, { enabled: true, intensity: 2, x: Dk.x, y: Dk.y, z: Dk.z - 8 });
      scene.spawn({ x: Dk.x, y: Dk.y, z: Dk.z - 1, life: 0.12, size: [16, 22], color: [1, 0.55, 0.25], alpha: [0.22, 0], blend: 'add', shape: 'soft' });
      if (Dk.t > 3.2) {
        Dk.on = false;
        fx.sparks(Dk.x, Dk.y, Dk.z, 18, [3, 2, 1], 300, 0.5);
        game.cameraHit({ shake: 0.2 });
      }
    },
  };

  const list = [harpoon, magnet, hammer, wave, saw];
  for (const w of list) game.arsenal.register(w);
  game.abilities.push({            // the clock of the delayed hits
    name: 'armas-fisicas',
    update() {
      for (let i = later.length - 1; i >= 0; i--) if (later[i].t <= game.time) { const fn = later[i].fn; later.splice(i, 1); fn(); }
    },
  });
  return { list, harpoon: H, magnet: M, hammer: K, disc: Dk };
}
