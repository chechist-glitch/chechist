// AZAHAR destruction - EXPLOSION EXPERIMENTS on the real street (third round, after the owner's notes): different
// KINDS of blast, each with the real destruction of the game (src/destruct: what breaks, breaks - glass, a car, a gas
// bottle, a storey) and its look made of PHYSICAL VOXELS (voxels.js) moved by the force field (src/engine/forces.js).
//
//   bridgeDestruction(ctx)   routes the destruction's own visuals to the voxels: every explosion it makes (grenades,
//                            gas bottles, cars going up in a chain) calls blast() instead of the old fireball and the
//                            fluid smoke; its flames (burning cars, wood, cloth) become fire voxels. Nothing of src/destruct
//                            is edited: the lab swaps the functions on the live system (sys.fx.explosion, sys.flame,
//                            sys.smokeVoxel, sys.smoke.emit). This is also how the chosen one would plug in.
//   createShove(ctx)         the shock fronts SHOVE the small things of the street (people, signs, awnings, trash,
//                            bollards): a spring kick on their tilt and position, by their size. A stand-in for the
//                            real hooks of Vida and Clima (ragdoll, sway), written so it survives their own updates.
//   SCEN[key].fn(ctx, X)     the experiments; ctx = { kit, vox, forces, game, A (window.__azahar), engine }

import { blast } from './physical.js';
import { parallax } from '../../constants.js';

/** Parameters of a blast for the destruction's radius R and energy E (a grenade: R 64..80, E 100..150). */
export function paramsFor(R, E, extra = {}) {
  const k = Math.min(2.2, Math.max(0.5, E / 120));
  return { fire: Math.round(240 * k), fs: 7 * Math.sqrt(k), smoke: Math.round(200 * k), ss: 10 * Math.sqrt(k), debris: Math.round(16 * k), ds: 4,
    sparks: Math.round(40 * k), speed: 230 + 90 * k, R: Math.min(80, R * 0.7), wave: 500 + 300 * k, reach: 200 + 110 * k, flow: 120 * k, ...extra };
}

export function bridgeDestruction(ctx) {
  const sys = ctx.A.destruct.destruct._sys, { vox, kit } = ctx, rnd = kit.rnd;
  ctx.extra = ctx.extra || {};
  sys.fx.explosion = (X, Y, Z, R, E) => { blast(ctx, X, Y, Z, paramsFor(R, E, ctx.extra)); if (ctx.game.cameraHit) ctx.game.cameraHit({ shake: Math.min(0.4, 0.2 * E / 100), zoom: 0.008 }); };
  sys.flame = (X, Y, Z, s = 1, v = null) => vox.add({ type: 'fire', x: X, y: Y, z: Z, vx: v ? v[0] * 0.6 : (rnd() - 0.5) * 20, vy: v ? v[1] * 0.6 : 30 + 40 * rnd(), vz: v ? v[2] * 0.6 : (rnd() - 0.5) * 20,
    size: 5 + 4 * s * rnd(), T: 0.75 + 0.2 * rnd() });
  sys.smokeVoxel = () => null;                    // the blast makes its own smoke, the fires make theirs by cooling
  if (sys.smoke) sys.smoke.emit = () => {};
}

export function createShove(ctx) {
  const { engine, forces } = ctx, scene = engine.scene;
  const st = new Map();       // sprite -> { mass, rot, vr, dx, vdx, base, mine, rbase, rmine, hit: Set }
  const cands = () => {
    const out = [];
    for (const L of scene.layers) {
      if (!L.lit || L.z < -110 || L.z > 34 || /^(facade|back|ground|wall|voxels|boom)/.test(L.name)) continue;
      for (const s of L.sprites) {
        if (s._dead || !s.visible) continue;
        const t = s.tex, f = t && t.frames && t.frames.length ? t.frames[Math.min(t.frames.length - 1, Math.max(0, s.frame | 0))] : t;
        const w = ((f && f.w) || 0) * (s.scale || 1), h = ((f && f.h) || 0) * (s.scale || 1);
        if (!w || w > 200 || h > 170) continue;
        out.push([s, L, w, h]);
      }
    }
    return out;
  };
  let list = null, age = 0;
  return {
    update(dt) {
      if (!forces.waves.length && !st.size) return;
      if (!list || (age += dt) > 0.5) { list = cands(); age = 0; }
      for (const wv of forces.waves) {
        if (wv.k < 0.15) continue;
        for (const [s, L, w, h] of list) {
          const p = parallax(L.z), X = s.x / p, Y = s.y / p + h * 0.4, Zs = L.z + (s.dz || 0);
          const dx = X - wv.x, dy = Y - wv.y, dz = (Zs - wv.z) * 1.4, d = Math.hypot(dx, dy, dz);
          if (Math.abs(d - wv.r) > wv.width) continue;
          let q = st.get(s);
          if (!q) { q = { mass: Math.max(1, w * h / 600), rot: 0, vr: 0, dx: 0, vdx: 0, hit: new Set() }; st.set(s, q); }
          if (q.hit.has(wv)) continue;
          q.hit.add(wv);
          const kick = wv.strength * wv.k / (1 + d / 220) / q.mass, dir = dx >= 0 ? 1 : -1;
          q.vr -= dir * kick * 0.004;              // tips away from the blast (negative rot = clockwise)
          q.vdx += dir * kick * 0.09;
        }
      }
      for (const [s, q] of st) {
        // springs back (people catch their balance, signs swing back), damped
        q.vr += (-q.rot * 60 - q.vr * 7) * dt; q.rot += q.vr * dt;
        q.vdx += (-q.dx * 30 - q.vdx * 6) * dt; q.dx += q.vdx * dt;
        q.rot = Math.max(-0.6, Math.min(0.6, q.rot));
        const bx = q.mine === undefined || s.x !== q.mine ? s.x : q.base;
        const br = q.rmine === undefined || s.rot !== q.rmine ? s.rot : q.rbase;
        q.base = bx; q.rbase = br;
        s.x = bx + q.dx; s.rot = br + q.rot;
        q.mine = s.x; q.rmine = s.rot;
        if (Math.abs(q.rot) + Math.abs(q.vr) + Math.abs(q.dx) + Math.abs(q.vdx) < 0.02 && !forces.waves.length) { s.x = bx; s.rot = br; st.delete(s); }
      }
    },
  };
}

const near = (list, x, f = (t) => (t.X0 + t.X1) / 2) => list.reduce((b, t) => (!b || Math.abs(f(t) - x) < Math.abs(f(b) - x) ? t : b), null);
const gasNear = (ctx, X) => near(ctx.A.destruct.destruct.targets.filter((t) => t.explosive && !(t.sprite && t.sprite.layer && t.sprite.layer.name === 'aparcados')), X);
const carNear = (ctx, X) => near(ctx.A.destruct.destruct.targets.filter((t) => t.sprite && t.sprite.layer && t.sprite.layer.name === 'aparcados'), X);
const shopNear = (ctx, X) => near(ctx.A.info.shops, X, (q) => (q.x0 + q.x1) / 2);
const roofNear = (ctx, X) => near((ctx.A.info.platforms || []).filter((p) => p.y > 50 && p.y < 200 && p.z < 40 && p.x1 - p.x0 > 60), X, (q) => (q.x0 + q.x1) / 2);
// where a scenario happens (the lab puts the player there before the blast, so the camera frames it)
export const AT = {
  bombona: (ctx, X) => { const t = gasNear(ctx, X); return t ? (t.X0 + t.X1) / 2 : X; },
  coche: (ctx, X) => { const t = carNear(ctx, X); return t ? (t.X0 + t.X1) / 2 : X; },
  escaparate: (ctx, X) => { const s = shopNear(ctx, X); return (s.x0 + s.x1) / 2; },
  techo: (ctx, X) => { const p = roofNear(ctx, X); return p ? (p.x0 + p.x1) / 2 : X; },
};

export const SCEN = {
  // a grenade on the pavement; the player walks right through it, so the camera pans (parallax, depth of field)
  acera: { name: 'Granada en la acera (cámara en movimiento)', wind: { x: 0, gust: 0, turb: 8 }, walk: true,
    fn: (ctx, X) => ctx.A.destruct.destruct.explode({ x: X, y: 6, z: -6, radius: 70, energy: 120 }) },
  // a gas bottle of the street hit hard: it hisses, then goes off (the destruction's own chain)
  bombona: { name: 'Bombona de gas', wind: { x: 0, gust: 0, turb: 8 },
    fn: (ctx, X) => {
      const d = ctx.A.destruct.destruct, t = gasNear(ctx, X);
      if (t && Math.abs((t.X0 + t.X1) / 2 - X) < 700) {
        console.log(`[scen] bombona: ${t.name} at x ${((t.X0 + t.X1) / 2).toFixed(0)}`);
                d.explode({ x: (t.X0 + t.X1) / 2, y: (t.Y0 + t.Y1) / 2, z: t.zFront - 2, radius: 40, energy: 60 });
      } else { console.log('[scen] bombona: none near, a big blast instead'); d.explode({ x: X, y: 10, z: -6, radius: 90, energy: 220 }); }
    } },
  // the parked car at the kerb blows up (and burns)
  coche: { name: 'Coche que revienta', wind: { x: 0, gust: 0, turb: 8 },
    fn: (ctx, X) => {
      const d = ctx.A.destruct.destruct, t = carNear(ctx, X);
      const cx = t ? (t.X0 + t.X1) / 2 : X, cz = t ? (t.zBase + t.zFront) / 2 : -60;
      console.log(`[scen] coche: ${t ? t.name : 'none'} at x ${cx.toFixed(0)} z ${cz.toFixed(0)}`);
      d.explode({ x: cx, y: 8, z: cz, radius: 90, energy: 200 });
    } },
  // inside a shop: the window bursts out into the street
  escaparate: { name: 'Dentro de un local (revienta el escaparate)', wind: { x: 0, gust: 0, turb: 8 },
    fn: (ctx, X) => {
      const s = shopNear(ctx, X), sx = (s.x0 + s.x1) / 2;
      ctx.A.destruct.destruct.explode({ x: sx, y: 22, z: 52, radius: 70, energy: 140 });
    } },
  // up on a storey: debris falls into the street
  cornisa: { name: 'En una planta alta (cascotes a la calle)', wind: { x: 0, gust: 0, turb: 8 },
    fn: (ctx, X) => ctx.A.destruct.destruct.explode({ x: X, y: 128, z: 30, radius: 80, energy: 160 }) },
  // in the middle of the road, between the cars
  calzada: { name: 'En medio de la calzada', wind: { x: 0, gust: 0, turb: 8 },
    fn: (ctx, X) => ctx.A.destruct.destruct.explode({ x: X, y: 0, z: -70, radius: 70, energy: 130 }) },
  // heavy rain and wet ground: the wave throws water up off the puddles, the hot voxels hiss into steam
  lluvia: { name: 'Lluvia fuerte y charcos', wind: { x: 30, gust: 0.3, turb: 10 }, rain: 1,
    fn: (ctx, X) => ctx.A.destruct.destruct.explode({ x: X, y: 6, z: -8, radius: 70, energy: 120 }) },
  // the wave going through the street furniture, the signs and the people (they stagger) - a strong wave, little fire
  onda: { name: 'La onda empuja (gente, carteles, basura)', wind: { x: 0, gust: 0, turb: 8 }, shove: true, extra: { wave: 1300, reach: 420, fire: 140, smoke: 120 },
    fn: (ctx, X) => ctx.A.destruct.destruct.explode({ x: X, y: 6, z: -4, radius: 60, energy: 110 }) },
  // smoke against a ceiling: a blast under the elevated walkway / a balcony; the smoke hits its underside and spills out
  techo: { name: 'Humo bajo una pasarela', wind: { x: 0, gust: 0, turb: 8 }, extra: { smoke: 420, fire: 160, ss: 12 },
    fn: (ctx, X) => {
      const p = roofNear(ctx, X);
      const px = p ? (p.x0 + p.x1) / 2 : X, pz = p ? p.z : 0;
      console.log(`[scen] techo: ${p ? p.kind + ' y ' + p.y.toFixed(0) + ' z ' + p.z.toFixed(0) : 'none'} at x ${px.toFixed(0)}`);
      ctx.A.destruct.destruct.explode({ x: px, y: 6, z: pz - 2, radius: 60, energy: 110 });
    } },
};
