// AZAHAR game - PLACEHOLDER WEAPON: a short carbine. Muzzle flash (a REAL light of the scene, plus a glowing star
// sprite), tracers flying along the walk plane, sparks and a flash where they hit, a brass casing. It only
// REPORTS what happens: the Destruction session (src/destruct/*) listens to the bus and breaks things.
//
//   emits  'shoot'   { x, y, z, dir: [dx, dy], weapon: 'carbine' }
//          'impact'  { x, y, z, dir: [dx, dy], energy, normal: [nx, ny], surface, target? }   bullet hit; surface:
//                    'solid' | 'floor' | 'wall' (the walk plane's own shapes) | 'target' (found by hitTest); target:
//                    ONLY the object weapon.hitTest returned (src/destruct reads e.target as one of its Targets)
//   hit test hook:   weapon.hitTest = (x, y, z, dx, dy, maxT) => ({ t, x, y, z?, normal?: [nx, ny], target? }) | null
//                    lets another system (Destruction's stalls, posts, shop windows) stop the bullet: the nearest of
//                    it and the walk plane's raycast wins. Without it bullets only meet the crates, the floor and the
//                    ends of the street.
//   explode helper:  weapon.explode(x, y, radius = 60, energy = 100) emits 'explode' { x, y, z, radius, energy } (a
//                    test button for the Destruction session; no grenade exists yet)
//   Units as src/destruct/index.js: world px, energy 30 = a bullet, 100 = a hand grenade at its centre.
//
// Engine cost: one forward layer (tracers + flash share one texture: one draw call), two pooled lights.

import { createSpriteData } from '../art/spritedata.js';
import { raycast } from './physics.js';
import { CAM_D } from '../constants.js';

export const WEAPON_TUNING = {
  rate: 9,            // shots per second while the trigger is held
  speed: 2600,        // tracer speed, px/s
  range: 900,
  spread: 0.018,      // radians
  energy: 30,         // per bullet, for 'impact' (src/destruct units: 30 = a bullet, 100 = a hand grenade)
  flashTime: 0.055, flashIntensity: 3.2, flashRadius: 150,
  recoil: 30,         // px/s pushed back on the player per shot (on the ground)
};

function makeFxSheet() {
  // frame 0: tracer streak 40 x 3 (hot core, orange tail); frame 1: muzzle star 17 x 17
  const W = 60, H = 17, sd = createSpriteData(W, H);
  const put = (x, y, r, g, b, a) => {
    const i = (y * W + x) * 4;
    sd.albedo[i] = r * a; sd.albedo[i + 1] = g * a; sd.albedo[i + 2] = b * a; sd.albedo[i + 3] = 255 * a;
    sd.emissive[i] = r * a; sd.emissive[i + 1] = g * a; sd.emissive[i + 2] = b * a;
  };
  for (let x = 0; x < 40; x++) {
    const u = x / 39;                                       // 0 = tail, 1 = head
    const k = Math.pow(u, 1.6);
    put(x, 1, 255, 150 + 100 * k, 60 + 180 * k, Math.min(1, 0.15 + k));
    if (u > 0.55) { put(x, 0, 255, 140, 50, (u - 0.55) * 0.9); put(x, 2, 255, 140, 50, (u - 0.55) * 0.9); }
  }
  for (let y = 0; y < 17; y++) for (let x = 0; x < 17; x++) {
    const dx = x - 8, dy = y - 8, r = Math.hypot(dx, dy);
    const ray = Math.max(Math.exp(-Math.abs(dy) * 1.3) * Math.max(0, 1 - Math.abs(dx) / 9), Math.exp(-Math.abs(dx) * 1.6) * Math.max(0, 1 - Math.abs(dy) / 6));
    const a = Math.min(1, Math.max(ray, Math.max(0, 1 - r / 4.5)));
    if (a > 0.04) put(43 + x, y, 255, 200 + 55 * Math.max(0, 1 - r / 3), 110 + 140 * Math.max(0, 1 - r / 2.5), a);
  }
  sd.frames = [{ x: 0, y: 0, w: 40, h: 3, ax: 39, ay: 1.5 }, { x: 43, y: 0, w: 17, h: 17, ax: 8.5, ay: 8.5 }];
  return sd;
}

/**
 * @param {Object} engine
 * @param {Object} o  { bus, getWorld: () => physics world, getZ: () => plane depth }
 */
export function createWeapon(engine, o) {
  const T = { ...WEAPON_TUNING, ...(o.tune || {}) };
  const scene = engine.scene, bus = o.bus;
  const tex = engine.createTexture(makeFxSheet());
  const layer = scene.addLayer({ name: 'shots', z: 0, lit: false });
  const flash = layer.add(tex, { frame: 1, blend: 'add', visible: false, emissive: 2.2, dz: -7 });
  const tracers = [];
  for (let i = 0; i < 10; i++) tracers.push({ s: layer.add(tex, { frame: 0, blend: 'add', visible: false, emissive: 2.6, dz: -6 }), live: false });
  const mLight = scene.addLight({ type: 'point', color: [1, 0.72, 0.38], intensity: 0, radius: T.flashRadius, size: 3, falloff: 0.4, castShadow: true, enabled: false });
  const iLight = scene.addLight({ type: 'point', color: [1, 0.62, 0.3], intensity: 0, radius: 70, size: 2, castShadow: false, enabled: false });
  let cool = 0, flashT = 1, impactT = 1, seed = 12345, shots = 0;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

  function sparks(x, y, z, nx, ny, n, hot) {
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(ny, nx) + (rnd() - 0.5) * 2.2, sp = 80 + 260 * rnd();
      scene.spawn({ x, y, z: z - 2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp + 40, life: 0.15 + 0.3 * rnd(),
        size: [1.4, 0.6], color: hot ? [1, 0.7, 0.35] : [0.9, 0.85, 0.8], alpha: [1, 0], blend: 'add', gravity: 600, drag: 2 });
    }
    // a puff of dust
    for (let i = 0; i < 3; i++) {
      scene.spawn({ x, y, z: z - 1, vx: nx * 20 + (rnd() - 0.5) * 30, vy: ny * 20 + 10 + rnd() * 10, life: 0.5 + 0.4 * rnd(),
        size: [3, 9], color: [0.25, 0.26, 0.3], alpha: [0.35, 0], blend: 'alpha', shape: 'soft', lit: true, gravity: -10, drag: 3 });
    }
  }

  function fire(player, avatar, dir) {
    const z = o.getZ(), [mx, my] = avatar.muzzle(player);
    // free aim (aim.js): the angle of the sight, else the facing
    const base = player.aimAng === null || player.aimAng === undefined ? (dir > 0 ? 0 : Math.PI) : player.aimAng;
    const ang = base + (rnd() - 0.5) * 2 * T.spread;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    let hit = raycast(o.getWorld(), mx, my, dx, dy, T.range);
    if (w.hitTest) {
      const h = w.hitTest(mx, my, z, dx, dy, hit ? hit.t : T.range);
      if (h && h.t >= 0 && (!hit || h.t < hit.t)) {
        const n = h.normal || [-dx, -dy];
        hit = { t: h.t, x: h.x, y: h.y, z: h.z, nx: n[0], ny: n[1], shape: null, target: h.target, ext: true };
      }
    }
    // the sight: a shot that gets to the point under it without meeting anything strikes what is there, at its depth
    const S = player.aimHit, Q = player.aimPlane;
    if (S && Q) {
      const tq = Math.hypot(Q[0] - mx, Q[1] - my);
      if (tq < T.range && (!hit || hit.t > tq)) hit = { t: tq, x: S.x, y: S.y, z: S.z, nx: -dx, ny: -dy, shape: null, target: S.hit && S.hit.target, ext: true };
    }
    const len = hit ? hit.t : T.range;
    const tr = tracers.find((t) => !t.live) || tracers[shots % tracers.length];
    Object.assign(tr, { live: true, x: mx, y: my, dx, dy, d: 0, len, hit, z });
    flashT = 0;
    Object.assign(mLight, { x: mx + dx * 4, y: my, z: z - 8, enabled: true });
    flash.rot = rnd() * 0.6 - 0.3;
    flash.flipX = dir < 0;
    shots++;
    // the casing: a little brass spark thrown up and back
    scene.spawn({ x: mx - dir * 12, y: my + 1, z: z - 3, vx: -dir * (40 + 40 * rnd()), vy: 90 + 60 * rnd(), life: 0.7,
      size: [1, 1], color: [0.9, 0.7, 0.3], alpha: [1, 0.6], blend: 'alpha', lit: true, gravity: 700, drag: 0.5 });
    if (bus) bus.emit('shoot', { x: mx, y: my, z, dir: [dx, dy], weapon: 'carbine' });
    if (player.grounded) player.vx -= dir * T.recoil;
  }

  const w = {
    tune: T, layer,
    /** null, or (x, y, z, dx, dy, maxT) => { t, x, y, z?, normal?, target? } | null (see the header) */
    hitTest: null,
    get shots() { return shots; },
    /** one simulation step */
    update(dt, player, avatar, input, enabled = true) {
      cool -= dt;
      if (enabled && input.a.shoot.held && cool <= 0 && player.control) {
        cool = 1 / T.rate;
        player.aim = 0;
        avatar.update(player, 0);          // the aiming arms, so the muzzle is right on the first shot
        fire(player, avatar, player.facing);
      }
      const z = o.getZ(), pz = CAM_D / (CAM_D + z);
      layer.z = z;
      // muzzle flash: light + star, a few frames
      flashT += dt;
      const fk = Math.max(0, 1 - flashT / T.flashTime);
      mLight.intensity = T.flashIntensity * fk * fk;
      mLight.enabled = fk > 0;
      flash.visible = fk > 0.15;
      if (flash.visible) { flash.x = mLight.x * pz; flash.y = mLight.y * pz; flash.scale = (0.7 + 0.5 * fk) * pz; flash.alpha = fk; }
      impactT += dt;
      const ik = Math.max(0, 1 - impactT / 0.08);
      iLight.intensity = 1.8 * ik; iLight.enabled = ik > 0;
      for (const t of tracers) {
        if (!t.live) { t.s.visible = false; continue; }
        t.d += T.speed * dt;
        const head = Math.min(t.d, t.len);
        const hx = t.x + t.dx * head, hy = t.y + t.dy * head;
        const s = t.s;
        s.visible = true;
        s.x = hx * pz; s.y = hy * pz;
        s.rot = -Math.atan2(t.dy, t.dx);
        s.flipX = false;
        s.scale = Math.min(1, head / 40 + 0.2) * pz;
        if (t.d >= t.len) {
          t.live = false; s.visible = false;
          if (t.hit) {
            const h = t.hit;
            const hz = h.z === undefined ? t.z : h.z;
            sparks(h.x, h.y, hz, h.nx, h.ny, 7, true);
            Object.assign(iLight, { x: h.x + h.nx * 3, y: h.y + h.ny * 3, z: hz - 4 });
            impactT = 0;
            if (bus) {
              const e = { x: h.x, y: h.y, z: hz, dir: [t.dx, t.dy], energy: T.energy, normal: [h.nx, h.ny],
                surface: h.ext ? 'target' : h.shape ? 'solid' : (h.ny > 0.5 ? 'floor' : 'wall') };
              if (h.target) e.target = h.target;
              bus.emit('impact', e);
            }
          }
        }
      }
    },
    /** Emit an 'explode' event (a test hook for the Destruction session) with sparks and a big shake. */
    explode(x, y, radius = 60, energy = 100) {
      const z = o.getZ();
      sparks(x, y, z, 0, 1, 24, true);
      if (bus) { bus.emit('explode', { x, y, z, radius, energy }); bus.emit('shake', { strength: Math.min(1, 0.6 * energy / 100) }); }
    },
  };
  return w;
}
