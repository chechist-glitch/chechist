// AZAHAR game - PHYSICAL WEAPONS: five over-the-top tools that grab, pull, smash, blow and cut the street. They do
// nothing to the scene by themselves: they speak to the destruction system (src/destruct: impact, explode, cut,
// launch, its loose bodies) and to the camera (game.cameraHit). Everything that breaks stays in lonchas.
//
//   const bridge = attachDestruction(engine, game);
//   const gear = attachPhysicalWeapons(engine, game, bridge);    // registers them in game.arsenal
//
//   7 銛 ARPÓN   a hook on a steel cable. Into something loose (a sign, a lamp post, an awning, a car) it tears it
//                off and yanks it towards you; into a wall low down it rips a chunk out and drags the rubble; aimed UP
//                it bites high (a wall, a balcony, a scaffold) and holds: you SWING from it while the trigger is held
//                (let go to fly off).
//   8 磁 IMÁN    hold: everything metal around (cars, scooters, lamp posts, signs, air-con units) is torn loose and
//                the scrap circles you as a ball; let go: the whole ball is thrown where you aim.
//   9 槌 MAZO    hold to charge, let go to strike: what stands in front flies away in an arc, a charged blow goes
//                through the wall behind.
//     波 ONDA    (mouse wheel) a cone of air: stalls, bins and signs are swept down the street, the rubble is
//                pushed, the rain is blown sideways and the windows burst one after the other along the facade.
//     鋸 SIERRA  (mouse wheel) a spinning disc that bounces along the street, between the pavement and the facades,
//                cutting everything it touches for three seconds.
// Aim (arsenal.js): the sight (mouse / right stick: ctx.aim and ctx.target, the point of the world under it), or with
// the keys only horizontal, UP = 55 degrees up, DOWN in the air = 45 degrees down. The harpoon bites exactly where
// the sight is when there is something there; the magnet's ball lands there; the wave and the saw go towards it.
// STREET ONLY: inside a shop (game.rooms.phase !== 'street') they do not fire - the disc's bounce, the wave's windows
// and the reach of the hook and the hammer are built for the street's planes.
// BUDGET: no new pieces are torn off while the destruction has more than 1000 bodies or the particles pass 2200;
// at most a dozen whole pieces per action; one light (the disc's).

import { createSpriteData } from '../art/spritedata.js';
import { MATERIALS } from '../destruct/materials.js';

const DEG = Math.PI / 180;
const FACADE_Z = 38.4;
const METAL = /farol|poste|lamp|aire|parab|jaula|marquesina|escala|conducto|banderola|letrero|rotulo|neon|directorio|bici|moto|scoot|bolard|papelera|cubo|valla|vending|maquina|bombona|andamio|barandilla|cartel/;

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
  const metalMats = [MATERIALS.metal.id, MATERIALS.chapa.id];
  const centre = (t) => ({ x: (t.X0 + t.X1) / 2, y: (t.Y0 + t.Y1) / 2, z: (t.zFront + t.zBase) / 2 });
  const loose = (t) => t.kind !== 'building' && !t._launched;
  const isMetal = (t) => t.kind === 'vehicle' || t.kind === 'sign' || METAL.test(t.name);
  const street = () => !game.rooms || game.rooms.phase === 'street';
  /** an arsenal entry that only fires, holds and lets go on the street */
  const streetOnly = (w) => {
    for (const k of ['fire', 'hold', 'release']) if (w[k]) { const f = w[k]; w[k] = (...a) => (street() || k === 'release' ? f(...a) : undefined); }
    return w;
  };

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
      Object.assign(H, { state: 'fly', x: c.x, y: c.y, z: c.z, vx: c.aim[0] * 1500, vy: c.aim[1] * 1500, t: 0, target: null, hold: true, zMax: H.goal || c.aim[1] <= 0.3 ? c.z + 24 : 60, free: c.aim[1] > 0.3 ? 230 : 0 });   // aimed up it flies 230 px before it can bite (the wall is everywhere)
      game.cameraHit({ shake: 0.12, zoom: 0.015 });
    },
    release() { H.hold = false; if (H.state === 'swing') detach(true); },
    update(dt, c) {
      if (H.state === 'idle') return;
      H.t += dt;
      const hx = c.x, hy = c.y, hz = c.z;
      if (H.state === 'fly') {
        const nx = H.x + H.vx * dt, ny = H.y + H.vy * dt, len = Math.hypot(nx - H.x, ny - H.y);
        H.free -= len; H.travel += len;
        // with a point under the sight the hook goes there, over whatever stands in between; else the first thing
        let hit = H.goal ? null : H.free > 0 ? null : march(H.x, H.y, (nx - H.x) / len, (ny - H.y) / len, len, -40, H.zMax);
        if (H.goal && H.travel >= H.goal.dist) hit = { x: H.goal.x, y: H.goal.y, z: H.goal.z, target: H.goal.target };
        if (hit) attach(hit);
        else if (H.t > 0.5 || ny < -6) { detach(); return; }
        else { H.x = nx; H.y = ny; }
      } else if (H.state === 'swing') {
        // the rope is a distance constraint on the player's chest: taut, it takes the outward speed away
        const cx = P.x, cy = P.y + 44, dx = cx - H.x, dy = cy - H.y, d = Math.hypot(dx, dy);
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
      } else if (H.state === 'pull' && H.t > 0.14) {
        yank();
        detach();
        return;
      }
      // the cable, and a bright tip
      line(hx, hy, hz - 1, H.x, H.y, H.z - 1, [0.78, 0.82, 0.9], 4);
      scene.spawn({ x: H.x, y: H.y, z: H.z - 2, life: 0.02, size: [2.2, 2.2], color: [1, 0.85, 0.5], alpha: [1, 1], blend: 'add' });
    },
  };
  function attach(hit) {
    Object.assign(H, { x: hit.x, y: hit.y, z: hit.z, target: hit.target, t: 0 });
    fx.sparks(hit.x, hit.y, hit.z - 2, 10, [3, 2.4, 1.6], 220, 0.4);
    if (hit.y > P.y + 80) {                                   // up high: it holds, and you swing
      H.state = 'swing';
      H.L = Math.hypot(P.x - hit.x, P.y + 44 - hit.y);
      H.Lt = Math.max(60, Math.min(H.L * 0.9, hit.y - 44 - 40));  // the winch yanks the player up to this length
      P.free = true; P.grounded = false; P.vy = Math.max(P.vy, 140);
      game.cameraHit({ shake: 0.25, zoom: 0.03 });
    } else H.state = 'pull';
  }
  function detach(fling) {
    if (fling && H.state === 'swing') { P.free = true; P.vy += 60; game.cameraHit({ zoom: -0.02 }); }
    H.state = 'idle'; H.target = null;
  }
  /** pull: tear the hooked piece off towards the player; a wall gives up a chunk of itself */
  function yank() {
    const t = H.target, dx = P.x - H.x, dir = Math.sign(dx) || 1;
    if (t && loose(t) && !busy()) D.launch(t, [dir * (380 + Math.min(300, Math.abs(dx))), 300, -60]);
    else {
      const w = 15, h = 12, z = H.z;
      for (const [x0, y0, x1, y1] of [[-w, -h, w, -h], [w, -h, w, h], [w, h, -w, h], [-w, h, -w, -h]]) {
        D.cut({ x0: H.x + x0, y0: H.y + y0, x1: H.x + x1, y1: H.y + y1, z, width: 2, depth: 16, energy: 60 });
      }
      at(0.05, () => { for (const i of phys.near(H.x, H.y, z, 40, 40)) { phys.wake(i); phys.vel(i, dir * (260 + 200 * rnd()), 120 + 160 * rnd(), -40 - 60 * rnd()); } });
      fx.dust(H.x, H.y, z - 3, 10, [0.5, 0.48, 0.45], 14, 10);
    }
    game.cameraHit({ shake: 0.35, zoom: 0.035 });
  }

  // ================================================================================================== 8 IMÁN
  const M = { on: false, pulled: 0, cool: 0, spin: 0, ball: [] };
  const magnet = {
    id: 'iman', key: '8', name: 'IMÁN', glyph: '磁',
    fieldR: 70,                                        // (sights.js: the field drawn around the hand, at the ball's size)
    get pulling() { return M.on; },
    fire() { M.on = true; M.pulled = 0; M.cool = 0; },
    hold(dt, c) {
      const C = { x: P.x + c.facing * 6, y: P.y + 50, z: c.z - 6 };
      M.cool -= dt; M.spin += dt * 5.5;
      // tear the nearest metal thing loose, one every 0.12 s, a dozen at most
      if (M.cool <= 0 && M.pulled < 12 && !busy()) {
        let best = null, bd = 280;
        for (const t of D.targets) {
          if (!loose(t) || !isMetal(t) || t.zBase < c.z - 90 || t.zFront > c.z + 70) continue;
          const q = centre(t), d = Math.hypot(q.x - C.x, q.y - C.y);
          if (d < bd) { bd = d; best = t; }
        }
        if (best) {
          const q = centre(best), d = Math.max(20, bd);
          D.launch(best, [(C.x - q.x) / d * 420, (C.y - q.y) / d * 420 + 160, (C.z - q.z) * 2]);
          fx.sparks(q.x, q.y, q.z - 2, 6, [1.2, 1.8, 3], 160, 0.2);
          M.pulled++; M.cool = 0.12;
        } else M.cool = 0.2;
      }
      // the scrap in reach circles the hand as a ball
      M.ball = phys.near(C.x, C.y, C.z, 320, 90, metalMats);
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
      const C = { x: P.x + c.facing * 6, y: P.y + 50, z: c.z - 6 };
      const ball = phys.near(C.x, C.y, C.z, 340, 90, metalMats);
      for (const i of ball) { phys.wake(i); phys.vel(i, c.aim[0] * (950 + 250 * rnd()) + (rnd() - 0.5) * 120, c.aim[1] * 950 + 60 + (rnd() - 0.5) * 120, 40 + (rnd() - 0.5) * 80); }
      // where the ball lands it hits like a car: the point under the sight, else the first thing along the throw
      const g = c.target && c.target.hit;
      const hit = g ? { x: c.target.x, y: c.target.y, z: c.target.z, t: Math.hypot(c.target.x - C.x, c.target.y - C.y) }
        : march(C.x, C.y, c.aim[0], c.aim[1], 760, -40, c.aim[1] > 0.3 ? 60 : c.z + 24);
      if (hit && ball.length) {
        const n = ball.length;
        at(hit.t / 1000, () => {
          D.impact({ x: hit.x, y: hit.y, z: hit.z, dir: [c.aim[0], c.aim[1], 0], energy: 40 + 9 * Math.min(n, 40), radius: 6 + Math.min(n, 40) * 0.35 });
          phys.blast(hit.x, hit.y, hit.z, 90, 500);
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
      const fxp = { x: P.x + c.facing * 20, y: P.y + 42, z: c.z - 6 };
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
      const S = { x: P.x + f * 28, y: P.y + 40, z: c.z };
      // what stands in front flies away in an arc (nearest first)
      const reach = 70 + 150 * k, cand = [];
      for (const t of D.targets) {
        if (!loose(t) || t.zFront > S.z + 60 || t.zBase < S.z - 40) continue;
        const q = centre(t), ahead = (q.x - P.x) * f;
        if (ahead < -10 || ahead > reach || Math.abs(q.y - S.y) > 70 + 60 * k) continue;
        cand.push([ahead, t]);
      }
      cand.sort((a, b) => a[0] - b[0]);
      if (!busy()) for (const [ahead, t] of cand.slice(0, 6)) {
        const fall = 1 - ahead / (reach * 1.4);
        D.launch(t, [f * (380 + 720 * k) * fall, 260 + 380 * k, 140 + 260 * k]);
      }
      D.impact({ x: S.x, y: S.y, z: S.z, dir: [f, 0, 0.3], energy: 40 + 160 * k, radius: 8 + 16 * k });
      // a charged blow goes through the wall behind
      if (k > 0.35) D.explode({ x: S.x + f * 16, y: S.y, z: FACADE_Z + (c.z > 0 ? c.z - FACADE_Z + 40 : 0), radius: 14 + 26 * k, energy: 80 + 220 * k, quiet: true });
      phys.blast(S.x, S.y, S.z, 90 + 120 * k, 300 + 600 * k);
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
    range: 560,                                        // (sights.js: the cone)
    fire(c) {
      if (waveCool > 0) return;
      waveCool = 0.8;
      const O = { x: c.x, y: c.y, z: c.z }, dx = c.aim[0], dy = c.aim[1], range = 560, half = 24 * DEG, speed = 900;
      // the front: soft streaks of air fanning out
      for (let i = 0; i < 26; i++) {
        const a = Math.atan2(dy, dx) + (rnd() * 2 - 1) * half, sp = speed * (0.7 + 0.4 * rnd());
        scene.spawn({ x: O.x, y: O.y + (rnd() - 0.5) * 10, z: O.z - 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.6, size: [6, 34], color: [0.6, 0.72, 0.95], alpha: [0.42, 0], blend: 'add', shape: 'soft', drag: 1.4 });
        scene.spawn({ x: O.x, y: O.y + (rnd() - 0.5) * 16, z: O.z - 3, vx: Math.cos(a) * sp * 1.2, vy: Math.sin(a) * sp * 1.2, life: 0.35, size: [1.6, 0.6], color: [1.4, 1.6, 2], alpha: [1, 0], blend: 'add', drag: 0.5 });
      }
      // swept down the street: everything loose in the cone, as the front gets there
      const hits = [];
      for (const t of D.targets) {
        if (!loose(t) || t.zFront > O.z + 90 || t.zBase < O.z - 90) continue;
        const q = centre(t), vx = q.x - O.x, vy = q.y - O.y, d = Math.hypot(vx, vy);
        if (d > range || d < 4) continue;
        const ang = Math.acos(Math.max(-1, Math.min(1, (vx * dx + vy * dy) / d)));
        if (ang < half) hits.push([d, t]);
      }
      hits.sort((a, b) => a[0] - b[0]);
      for (const [d, t] of hits.slice(0, 12)) {
        at(d / speed, () => {
          if (busy()) return;
          const k = 1 - 0.6 * d / range;
          D.launch(t, [dx * 900 * k, dy * 900 * k + 200, 60 + 80 * rnd()]);
        });
      }
      // the rubble is pushed, the windows burst one after the other along the facade
      for (let s = 40; s <= range; s += 34) {
        const X = O.x + dx * s, Y = O.y + dy * s;
        at(s / speed, () => {
          phys.blast(X, Y, O.z, 70, 520);
          for (const h of [Y - 16, Y + 36, Y + 80, Y + 124]) {
            if (h < 8) continue;
            D.explode({ x: X, y: h, z: FACADE_Z, radius: 24, energy: 26, quiet: true });
            fx.glitter(X, h, FACADE_Z - 6, 5);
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
  const W = game.player.world;
  const saw = {
    id: 'sierra', key: null, name: 'SIERRA', glyph: '鋸',
    fire(c) {
      if (Dk.on) return;
      Object.assign(Dk, { on: true, x: c.x + c.facing * 8, y: Math.max(14, c.y), z: c.z - 2, vx: c.aim[0] * 640, vy: c.aim[1] * 640 + 60, vz: 110, t: 0 });
      game.cameraHit({ shake: 0.15, zoom: 0.02 });
    },
    update(dt) {
      if (!Dk.on) { discSprite.visible = false; discLight.enabled = false; return; }
      Dk.t += dt;
      const x0 = Dk.x, y0 = Dk.y;
      Dk.vy -= 260 * dt;
      Dk.x += Dk.vx * dt; Dk.y += Dk.vy * dt; Dk.z += Dk.vz * dt;
      if (Dk.y < 10) { Dk.y = 10; Dk.vy = Math.abs(Dk.vy) * 0.85 + 140; fx.sparks(Dk.x, 2, Dk.z, 6, [3, 2, 1], 220, 0.8); }
      if (Dk.y > 270) { Dk.y = 270; Dk.vy = -Math.abs(Dk.vy); }
      if (Dk.z > 34 || Dk.z < -14) { Dk.vz = -Dk.vz; Dk.z = Math.max(-14, Math.min(34, Dk.z)); game.director.shake(0.06); }
      if (Dk.x < W.x0 + 20 || Dk.x > W.x1 - 20) Dk.vx = -Dk.vx;
      D.cut({ x0, y0, x1: Dk.x, y1: Dk.y, z: Dk.z, width: 3.5, depth: 12, energy: 60, lazy: true });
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

  const list = [harpoon, magnet, hammer, wave, saw].map(streetOnly);
  for (const w of list) game.arsenal.register(w);
  game.abilities.push({            // the clock of the delayed hits
    name: 'armas-fisicas',
    update() {
      for (let i = later.length - 1; i >= 0; i--) if (later[i].t <= game.time) { const fn = later[i].fn; later.splice(i, 1); fn(); }
    },
  });
  return { list, harpoon: H, magnet: M, hammer: K, disc: Dk };
}
