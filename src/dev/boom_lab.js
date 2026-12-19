// AZAHAR dev - the EXPLOSION LAB, installed on the playable street (play_entry.js) as soon as the game exists. Imported
// by boom_lab_entry.js BEFORE play_entry.js: it catches window.__azahar the moment play_entry sets it.
//
// URL parameters (plus every parameter of play_entry.js: x, q, ui=0, manual=1 ...):
//   boom=A..F      the proposal (src/destruct/booms/*); boom=0 = the explosion the game has today (destruct.explode);
//                  boom=none = no blast (the street as it is: shadow comparisons)
//                  SECOND ROUND, physical voxels (src/destruct/booms/physical.js): boom=viento|pesada|ligera|fuego|humo|cadena
//                  THIRD ROUND, experiments with the real destruction (src/destruct/booms/scenarios.js):
//                  boom=acera|bombona|coche|escaparate|cornisa|calzada|lluvia|onda|techo   (real=0: keep the old visuals)
//                  FOURTH ROUND, techniques (src/destruct/booms/tech.js): boom=rejilla|automata|fluido|dibujada|cascotes|
//                  finas|hilos|luz|mezcla - the same real blast, wind 70 px/s, only the technique changes
//                  FIFTH ROUND, the fireball as a 3D fluid (src/destruct/booms/fireball.js): boom=gasolina|gas|seco|anillo|
//                  soplete|rodante|plasma|granada|enorme
//   viento=<px/s>  the wind of the force field (default: the proposal's own; + = to the right)   rafagas=0..1
//   t0=1           game time of the blast (s)            t=<s>  (with manual=1) draw the frame t seconds after the blast
//   loop=1         live: a blast every `every` seconds (default 4.5), cycling A..F with loop=all
//   bx=-100 bz=0   where: x from the player, depth (world px; the pavement is -16 .. 38)
//   sombras=1      more casters (people, traffic, furniture, the blocks: src/destruct/booms/shadows.js); 0 = as today
//   luces=0        1 = the strongest street lights in front of the facades cast shadows too
//   escala=1.3     size of the blasts (kit.scale)
//   duck=1         0 = no dimming of the rest of the scene during the flash
// window.__azahar.boom = { kit, fire(key), stats(), shadows }.

import { BOOMS, createBoomKit } from '../destruct/booms/index.js';
import { moreShadows } from '../destruct/booms/shadows.js';
import { PHYS } from '../destruct/booms/physical.js';
import { createVoxels } from '../destruct/booms/voxels.js';
import { installForces } from '../engine/forces.js';
import { SCEN, AT, bridgeDestruction, createShove } from '../destruct/booms/scenarios.js';
import { TECHS, createTech } from '../destruct/booms/tech.js';
import { KINDS, createFireballs } from '../destruct/booms/fireball.js';
import { blastLight } from '../destruct/booms/common.js';

const params = new URLSearchParams(location.search);
const num = (k, d) => (params.has(k) && isFinite(Number(params.get(k))) ? Number(params.get(k)) : d);
let az = null;
Object.defineProperty(window, '__azahar', {
  configurable: true,
  get() { return az; },
  set(v) { az = v; try { install(v); } catch (e) { console.error('[boom] ' + (e.stack || e)); } },
});

// t=<s> with manual=1: the page is ready only once it has drawn the frame t seconds after the blast
if (params.has('t') && params.get('manual') === '1') {
  let rd = false;
  Object.defineProperty(window, '__ready', { configurable: true, get() { return rd; },
    set(v) { if (v && az) az.at(num('t0', 1) + num('t', 0)); rd = v; } });
}

function install(A) {
  const { engine, game } = A;
  const scene = engine.scene;
  const kit = createBoomKit(engine, { seed: num('seed', 7), scale: num('escala', 1.3) });
  const raw = (params.get('boom') || 'A');
  const tech = TECHS[raw.toLowerCase()] ? raw.toLowerCase() : null;
  const ball = KINDS[raw.toLowerCase()] ? raw.toLowerCase() : null;
  const scen = SCEN[raw.toLowerCase()] ? raw.toLowerCase() : null;
  const phys = PHYS[raw.toLowerCase()] ? raw.toLowerCase() : null;
  const key = ball || tech || scen || phys || raw.toUpperCase();
  // the force field and the physical voxels (second round)
  const forces = installForces(engine);
  const vox = createVoxels(engine, kit, { world: { platforms: (A.info && A.info.platforms) || [] }, caster: params.get('sombras') === '0' ? -1 : 0, draw: !tech });
  const ctx = { kit, vox, forces, game, A, engine, extra: {} };
  if (phys) forces.setWind({ ...PHYS[phys].wind });
  let shove = null, aimX = null, techLab = null, fb = null;
  if (ball) {
    // FIFTH ROUND, the fireball as a 3D fluid (src/destruct/booms/fireball.js): the real blast of the destruction, its
    // look a fluid ball of the chosen kind, the flash burnt white for two frames, the wave ahead lifting dust, debris
    // with smoke trails through the ball
    fb = createFireballs(engine, forces);
    forces.setWind({ x: num('viento', 25), gust: 0.3, turb: 8 });
    const sys = A.destruct.destruct._sys, K = KINDS[ball], rnd = kit.rnd;
    const exp0 = engine.post.exposure;
    const wallZ = ball === 'soplete' ? 400 : 36;
    sys.fx.explosion = (X, Y, Z, R, E) => {
      const big = ball === 'enorme' ? 2.2 : ball === 'granada' ? 0.5 : 1;
      const wv = forces.addWave({ x: X, y: Y + 4, z: Z, speed: 1300, reach: 300 * big, strength: 800 * Math.min(1.6, big), width: 50, life: 0.9, dust: (K.dust ? 520 : 200) * big });
      const ballObj = fb && fb.blast({ x: X, y: Y, z: Z, kind: ball, wave: wv, wallZ, seed: 7 });
      const c = { x: X, y: Y + K.r, z: Z };
      kit.task((t) => { c.y = Y + K.r + 70 * (1 - Math.exp(-t * 1.2)) * (K.up > 100 ? 2 : 1); }, 4);
      blastLight(kit, X, Y, Z, { centre: c, tempColor: true, ballSpec: 2.2, ballSize: 3, flashI: ball === 'seco' ? 26 : 16, ballI: ball === 'seco' ? 2 : 6 * big,
        ballLife: ball === 'seco' ? 0.6 : 2.2, radius: 700 * Math.sqrt(big), duck: 0.75, duckLife: 1.3,
        ball: K.palette ? [0.7, 0.3, 1] : undefined, flash: K.palette ? [0.85, 0.8, 1] : undefined });
      // the flash: one or two frames burnt white
      kit.task((t) => { engine.post.exposure = exp0 * (t < 0.03 ? 7 : t < 0.07 ? 3 : t < 0.12 ? 1.6 : 1); }, 0.13);
      // debris thrown through the ball, drawing smoke
      const nd = ball === 'seco' ? 40 : ball === 'granada' ? 8 : 18;
      for (let i = 0; i < nd; i++) { const a = Math.PI * (0.08 + 0.84 * rnd()), sp = (300 + 380 * rnd()) * Math.sqrt(big);
        vox.add({ type: 'debris', x: X, y: Y + 8, z: Z + (rnd() - 0.5) * 20, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: (rnd() - 0.6) * 240, size: 3 + 3 * rnd(), T: 0,
          pal: rnd() < 0.5 ? 'stone' : 'char', va: (rnd() - 0.5) * 18, smoking: 30 }); }
      for (let i = 0; i < (ball === 'seco' ? 10 : 30); i++) { const a = Math.PI * (0.05 + 0.9 * rnd()), sp = 350 + 400 * rnd();
        vox.add({ type: 'spark', x: X, y: Y + 14, z: Z - rnd() * 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vz: (rnd() - 0.5) * 200, size: 3, T: 1 }); }
      if (game.cameraHit) game.cameraHit({ shake: 0.25 * big, zoom: 0.006 });
    };
    sys.flame = () => null; sys.smokeVoxel = () => null;
    if (sys.smoke) sys.smoke.emit = () => {};
    if (ball === 'soplete') aimX = AT.escaparate(ctx, game.player.x + 90);
    if (ball === 'anillo') aimX = AT.coche(ctx, game.player.x - 100);
    if (aimX !== null) game.player.x = aimX + 30;
  }
  if (tech) {
    // FOURTH ROUND, the technique lab: the same real blast of the destruction, its look drawn by the technique
    techLab = createTech(ctx, tech);
    forces.setWind({ x: num('viento', 70), gust: 0.4, turb: 10 });
    const sys = A.destruct.destruct._sys;
    sys.fx.explosion = (X, Y, Z) => techLab.start(X, Y, Z);
    sys.flame = () => null; sys.smokeVoxel = () => null;
    if (sys.smoke) sys.smoke.emit = () => {};
    if (tech === 'luz') shove = createShove(ctx);
  }
  if (scen) {
    const S = SCEN[scen];
    forces.setWind({ ...S.wind });
    ctx.extra = { ...(S.extra || {}) };
    if (params.get('real') !== '0') bridgeDestruction(ctx);
    if (S.shove || params.get('empujon') === '1') shove = createShove(ctx);
    if (S.rain) { scene.rain.intensity = S.rain; engine.post.splashes = 1; vox.wet = true; }
    if (AT[scen]) { aimX = AT[scen](ctx, game.player.x + num('bx', -100)); game.player.x = aimX - 90; }
    if (S.walk) { const T0w = num('t0', 1.6); game.input.script = (t) => ({ right: t > T0w - 0.7 && t < T0w + 2.8 }); }
  }
  if (params.has('viento')) forces.setWind({ x: num('viento', 0) });
  if (params.has('rafagas')) forces.setWind({ gust: num('rafagas', 0) });
  const rain0 = scene.rain.wind || 0;
  const T0 = num('t0', SCEN[raw.toLowerCase()] ? 1.6 : 1), every = num('every', 4.5), loop = params.get('loop');
  const shadows = params.get('sombras') === '0' ? null : moreShadows(engine, { casters: true, lights: params.get('luces') === '1' });
  const noDuck = params.get('duck') === '0';
  let next = T0, k = 0, last = null;
  const order = phys ? Object.keys(PHYS) : Object.keys(BOOMS);
  const where = () => ({ x: aimX !== null ? aimX : game.player.x + num('bx', SCEN[key] && SCEN[key].walk ? 70 : KINDS[key] ? -30 : -100), y: 0, z: num('bz', 0) });

  function fire(which) {
    const w = where();
    last = { key: which, t: game.time, ...w };
    if (which === '0') {
      A.destruct.destruct.explode({ x: w.x, y: w.y + 6, z: w.z, radius: 64, energy: 100 });
      return;
    }
    if (KINDS[which]) {
      const ex = { x: w.x, y: 6, z: num('bz', -4), radius: 70, energy: which === 'seco' ? 240 : which === 'enorme' ? 260 : which === 'granada' ? 70 : 120 };
      if (which === 'soplete') { ex.z = 52; ex.y = 24; }
      if (which === 'anillo') { const t = A.destruct.destruct.targets.filter((q) => q.sprite && q.sprite.layer && q.sprite.layer.name === 'aparcados').reduce((b, q) => (!b || Math.abs((q.X0 + q.X1) / 2 - w.x) < Math.abs((b.X0 + b.X1) / 2 - w.x) ? q : b), null); if (t) ex.z = (t.zBase + t.zFront) / 2; ex.energy = 200; }
      if (which === 'cadena') { [-110, 0, 110].forEach((dx, i) => kit.after(i * 0.35, () => A.destruct.destruct.explode({ ...ex, x: w.x + dx, z: ex.z + (i - 1) * 6 }))); return; }
      A.destruct.destruct.explode(ex);
      return;
    }
    if (TECHS[which]) { A.destruct.destruct.explode({ x: w.x, y: 6, z: -4, radius: 70, energy: which === 'cascotes' ? 260 : 120 }); if (game.cameraHit) game.cameraHit({ shake: 0.2, zoom: 0.008 }); return; }
    if (SCEN[which]) { SCEN[which].fn(ctx, w.x); return; }
    if (PHYS[which]) {
      const r = PHYS[which].fn(ctx, w.x, w.y, w.z);
      if (r && r.shake && game.cameraHit) game.cameraHit({ shake: r.shake * 0.6, zoom: 0.01 });
      return;
    }
    const B = BOOMS[which];
    if (!B) { console.error('[boom] no proposal ' + which); return; }
    const r = B.fn(kit, w.x, w.y, w.z, {});
    if (r && r.shake && game.cameraHit) game.cameraHit({ shake: r.shake * 0.6, zoom: 0.01 });
  }

  let simMs = 0;
  scene.onUpdate((time, dt) => {
    const s0 = performance.now();
    if (time >= next && key !== 'NONE') {
      const which = loop === 'all' ? order[k++ % order.length] : key;
      fire(which);
      next = loop ? next + every : Infinity;
    }
    forces.update(dt);
    kit.update(dt);
    vox.update(dt);
    if (shove) shove.update(dt);
    if (techLab) techLab.update(dt);
    if (fb) fb.update(dt);
    if (noDuck) engine.post.duck = 0;
    // the rain leans with the wind, and a wave passing the camera throws it for a moment
    const cx = engine.camera.x, a = forces.air(cx, 80, -60);
    scene.rain.wind = Math.max(-1.1, Math.min(1.1, rain0 + a[0] / 260));
    if (shadows) shadows.update();
    simMs = performance.now() - s0;
  });

  A.boom = {
    kit, vox, forces, fire, shadows, get last() { return last; },
    stats() { const s = engine.stats; return { drawCalls: s.drawCalls, lonchas: s.lonchas, lights: s.lights, casters: s.casters, blocks: kit.blocks.length + vox.list.length, awake: vox.stats.awake, duck: engine.post.duck || 0, frameMs: s.frameMs, simMs: simMs }; },
  };

  // live page: buttons
  if (params.get('manual') !== '1' && params.get('ui') !== '0') {
    const bar = document.createElement('div');
    bar.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9;display:flex;gap:4px;font:12px monospace;';
    for (const kk of ['0', ...Object.keys(BOOMS), ...Object.keys(PHYS)]) {
      const b = document.createElement('button');
      b.textContent = kk === '0' ? 'actual' : PHYS[kk] ? PHYS[kk].name : kk + ' ' + BOOMS[kk].name;
      b.style.cssText = 'background:#111c;color:#fc8;border:1px solid #fc84;padding:3px 6px;cursor:pointer;';
      b.onclick = (e) => { e.stopPropagation(); if (PHYS[kk]) forces.setWind({ ...PHYS[kk].wind }); fire(kk); };
      bar.appendChild(b);
    }
    document.body.appendChild(bar);
  }
}
