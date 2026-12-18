// AZAHAR weather - install the weather on a built street.
//
//   const weather = installWeather(engine, info, { preset: 'noche-humeda' });
//   weather.set('tormenta', { transition: 8 });  weather.auto(true);
//
// Public state for every other system (people, smoke, sound): weather.rain, weather.wet, weather.wind
// ({ strength, dir, gust, x, at(X) }), weather.fog ({ density, height, cold }), weather.flash, weather.temp,
// weather.cold - see director.js. Also on engine.weather.
//
// What it drives every frame (scene.onUpdate):
//   rain        the engine's rain (streaks, splashes, ripples, curtains in the light shafts) + the depth sheets of
//               render.js (curtains at many depths, the veil that hides the back of the street), big drops in
//               front of the lens, water on the shop windows, drips and spouts from awnings, signs and cables,
//               water running along the gutter
//   wet         puddles grow and join, the ground darkens and shines, reflections get stronger, the kit's art darkens
//   fog         a bank of fog on the ground (sheets), thicker haze, halos round the neons, steam from the gullies
//   wind        sway.js (signs, cables, trees, awnings, clothes), the rain leans, the smoke bends, papers fly
//   lightning   a real light over the street, the sky and the haze flash (the towers stand out against it)
//
// opts: preset, seed, sheets (default true), sway (true), particles (true), plumes (true: bends every plume of
// the scene with the wind), life (true: takes over the rain system of src/life if it is installed).

import { createDirector } from './director.js';
import { createSway } from './sway.js';
import { installWeatherRender } from './render.js';
import { LAYER_Z } from '../world/layout.js';
import { parallax } from '../constants.js';

export { PRESETS, ORDER, LABELS } from './presets.js';

const lerp = (a, b, k) => a + (b - a) * k;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);

export function installWeather(engine, info = {}, opts = {}) {
  const scene = engine.scene, post = engine.post;
  const d = createDirector({ preset: opts.preset || 'noche-humeda', seed: opts.seed || 7 });
  engine.weather = d;

  // the rain system of src/life switches the engine's rain on once; the weather drives it from now on
  if (opts.life !== false && info.life && info.life.systems && info.life.systems.rain) info.life.systems.rain.set(false);

  // ---- the look at rest (what the scene was built with): the weather scales from these
  const base = {
    fog: scene.fog.density, fogColor: (scene.fog.color || [0.04, 0.066, 0.1]).slice(), scatter: post.scatter,
    fogNoise: post.fogNoise || 0, reflections: post.reflections,
    sky: { top: scene.sky.top.slice(), horizon: scene.sky.horizon.slice(), glow: scene.sky.glow.slice() },
    ambSky: scene.ambient.sky.slice(), ambGround: scene.ambient.ground.slice(),
    grounds: scene.grounds.map((g) => ({ g, gloss: g.gloss, puddles: g.puddles, tint: g.tint.slice() })),
  };
  if (!scene.fog.color) scene.fog.color = base.fogColor.slice();

  // ---- live parameters of render.js
  const look = {
    enabled: true, sheets: opts.sheets !== false, rain: 0, slant: 0, fallSpeed: 560, streakBright: 0, streakDensity: 0,
    fogDens: 0, fogHeight: 60, fogDrift: 0, veil: 0, glowGain: 0.6, flash: 0, nSheets: 12, zNear: -90, zFar: 3600,
    cold: 0, fogLit: [0, 0, 0], drops: 0, dropBright: 0.5, glass: [], glassBright: 0.5, wet: 0, draws: 0,
  };
  const FAC = LAYER_Z.facade;
  for (const sh of info.shops || []) look.glass.push({ x0: sh.x0, x1: sh.x1, top: Math.min(sh.openH || 80, 100), z: FAC - 1.5 });
  const render = installWeatherRender(engine, look);

  // ---- wind sway
  const sway = opts.sway === false ? null : createSway(scene);

  // ---- lightning: one big light far above the street, off between flashes
  const bolt = scene.addLight({ type: 'point', x: 800, y: 1400, z: 160, color: [0.72, 0.8, 1.0], intensity: 0, radius: 6000,
    size: 300, falloff: 1, castShadow: false, volumetric: 0 });
  bolt.enabled = false;
  bolt.tag = 'weather';

  // ---- particles: drips and spouts, the gutter, papers; steam from the gullies
  const drips = [], spouts = [], gutter = [], vents = [];
  if (opts.particles !== false && sway) {
    let n = 0;
    for (const it of sway.items) {
      if (it.kind === 4 || it.kind === 2) continue;           // loose papers, plants
      const s = it.s, z = it.L.z + s.dz;
      if (z < -100 || z > 160) continue;
      const fr = s.tex._frames[s.frame | 0] || s.tex._frames[0];
      const sc = s.scale || 1, ax = s.ax === undefined ? fr.ax || 0 : s.ax, ay = s.ay === undefined ? fr.ay || 0 : s.ay;
      const xl = s.flipX ? s.x - (fr.w - ax) * sc : s.x - ax * sc, yb = s.y - ay * sc, w = fr.w * sc;
      const P = it.p;
      const pts = it.kind === 3 ? [0.3, 0.55, 0.8] : it.kind === 1 ? [0.04, 0.5, 0.96] : [0.5];
      for (const f of pts) {
        if (n++ > 90) break;
        const e = scene.addEmitter({
          x: (xl + w * f) / P, y: (yb + (it.kind === 3 ? 2 : 1)) / P, z, rate: 0, life: [0.45, 0.8], vel: [0, -40], spread: 0.04,
          gravity: 560, drag: 0, size: [1.1, 1.1], color: [0.5, 0.58, 0.68], alpha: [0.9, 0.6], blend: 'add', shape: 'pixel', lit: true, area: [1.5, 0],
        });
        e.enabled = false;
        drips.push({ e, it, base: it.kind === 1 ? 2.4 : 1.2 });
        // the corners of awnings and tarps pour a thin spout when it rains hard
        if (it.kind === 1 && (f === 0.04 || f === 0.96)) {
          const sp = scene.addEmitter({
            x: (xl + w * f) / P, y: yb / P, z, rate: 0, life: [0.35, 0.5], vel: [0, -90], spread: 0.02, gravity: 700,
            size: [1.2, 1.0], color: [0.55, 0.62, 0.72], alpha: [0.8, 0.5], blend: 'add', shape: 'pixel', lit: true, area: [1, 0],
          });
          sp.enabled = false;
          spouts.push(sp);
        }
      }
    }
    // water running along the gutter towards the drains (the road meets the kerb at z -16, y -6)
    for (let X = -200; X <= 2000; X += 110) {
      const e = scene.addEmitter({ x: X, y: -5.4, z: -19, rate: 0, life: [1.0, 1.6], vel: [32, 0], spread: 0.08, gravity: 0, drag: 0,
        size: [1.0, 0.8], color: [0.42, 0.5, 0.6], alpha: [0.7, 0.0], blend: 'add', shape: 'pixel', lit: true, area: [60, 0.4], depth: 4 });
      e.enabled = false;
      gutter.push(e);
    }
  }
  if (opts.plumes !== false) {
    // steam from the gullies and grates of the road (cold): low wide plumes that the fog swallows
    for (let i = 0; i < 9; i++) {
      const X = -120 + i * 250 + (i * 97) % 60;
      vents.push(scene.addPlume({ x: X, y: -6, z: -24 - (i % 3) * 22, h: 90, w: 26, spread: 2.6, wind: 0.1, rise: 9, density: 0, kind: 'steam',
        color: [0.78, 0.82, 0.88], sheets: 1, enabled: false }));
    }
  }
  let paperAcc = 0, paperSeed = 1;
  const PAPER = [[0.62, 0.6, 0.52], [0.5, 0.46, 0.38], [0.7, 0.7, 0.66], [0.34, 0.4, 0.3]];
  const prand = () => { paperSeed = (paperSeed * 16807) % 2147483647; return paperSeed / 2147483647; };

  // ---- wet darkens the kit's art (relative: other systems may change tints too)
  let artWet = 0;
  const art = [];
  for (const L of scene.layers) {
    if (!L.lit || L.z > 200 || L.z < -260) continue;
    for (const s of L.sprites) if (s.kitPiece) art.push(s);
  }

  // ---- every frame
  let cpu = 0, last = 0;
  scene.onUpdate((t, dt) => {
    const c0 = performance.now();
    d.focusX = engine.camera.x;
    d.update(t, dt);
    const rain = d.rain, R = Math.min(1, rain), wet = d.wet, fog = d.fog.density, cold = d.cold, flash = d.flash;
    const wx = d.wind.x, ws = d.wind.strength;

    // rain of the engine
    scene.rain.intensity = rain;
    scene.rain.wind = Math.max(-1.1, Math.min(1.1, wx * 0.7));
    post.rainDrops = 6000;
    // (the lightning is one of the lights the streaks pick up: keep them from turning into a white sheet)
    post.rainBrightness = (0.45 + 0.2 * R) / (1 + 7 * flash);
    post.splashes = rain > 0.01 ? 2600 + 3600 * R : 0;
    post.splashSize = 2.4 + 2.8 * R;
    post.splashPeriod = 0.6 - 0.25 * R;
    post.splashBrightness = (1.9 + 1.5 * R) / (1 + 5 * flash);
    post.splashDepth = 1;
    post.rainCurtains = 0.9 * clamp01(rain * 1.6);
    scene.rain.ripples = rain > 0.01 ? 0.3 + 0.55 * R : 0.08 * wet;
    scene.rain.rippleCell = 7 - 2.5 * R;

    // wet street
    for (const b of base.grounds) {
      const g = b.g;
      g.puddles = Math.min(0.9, b.puddles * (0.3 + 0.8 * wet) + 0.22 * wet * wet);
      g.gloss = b.gloss * (0.5 + 0.7 * wet);
      const k = 1 - 0.25 * wet;
      g.tint[0] = b.tint[0] * k; g.tint[1] = b.tint[1] * k; g.tint[2] = b.tint[2] * k;
    }
    post.reflections = base.reflections * (0.45 + 0.75 * wet);
    if (Math.abs(wet - artWet) > 0.01) {
      const k = (1 - 0.16 * wet) / (1 - 0.16 * artWet);
      for (const s of art) { s.tint[0] *= k; s.tint[1] *= k; s.tint[2] *= k; }
      artWet = wet;
    }

    // fog and haze; the cold turns the haze grey-white; the lightning lights it up
    scene.fog.density = base.fog * (1 + 7 * Math.pow(fog, 1.3) + 0.9 * R);
    const fc = scene.fog.color, coldC = [0.075, 0.088, 0.105];
    for (let i = 0; i < 3; i++) fc[i] = lerp(base.fogColor[i], coldC[i], clamp01(fog * (0.4 + 0.6 * cold))) * (1 + 0.25 * R) + flash * [0.06, 0.07, 0.095][i];
    post.scatter = base.scatter * (1 + 1.8 * fog + 0.3 * R);
    post.fogNoise = Math.max(base.fogNoise, 0.7 * fog);
    const sk = scene.sky;
    for (let i = 0; i < 3; i++) {
      sk.top[i] = base.sky.top[i] + flash * [0.25, 0.28, 0.4][i];
      sk.horizon[i] = base.sky.horizon[i] + flash * [0.45, 0.5, 0.65][i];
      sk.glow[i] = base.sky.glow[i] + flash * [0.3, 0.32, 0.45][i];
      scene.ambient.sky[i] = base.ambSky[i] + flash * [0.1, 0.11, 0.15][i];
      scene.ambient.ground[i] = base.ambGround[i] + flash * [0.04, 0.045, 0.06][i];
    }
    bolt.enabled = flash > 0.01;
    // high over the street and a little in front of the facades, so that it lights their faces and the wet ground
    bolt.intensity = flash * 1.5;
    bolt.x = d.strikeX; bolt.y = 700; bolt.z = -260;

    // the sheets, the drops on the lens, the glass
    look.rain = rain;
    look.slant = scene.rain.wind;
    look.streakBright = 0.32 + 0.18 * R;
    look.streakDensity = Math.min(0.85, 0.15 + 0.6 * rain);
    look.fogDens = 0.011 * Math.pow(fog, 1.4);
    look.fogHeight = d.fog.height;
    look.fogDrift = wx * 45 + 4;
    look.veil = 0.0008 * rain * rain + 0.0003 * fog * fog;
    look.glowGain = 0.5 * post.scatter;
    look.flash = flash;
    look.cold = cold;
    for (let i = 0; i < 3; i++) look.fogLit[i] = fc[i] * 0.9;
    look.drops = rain > 0.05 ? Math.round(8 + 46 * R * R) : 0;
    look.wet = wet;
    look.glassBright = 0.25 + 0.35 * R;

    // wind
    if (sway) sway.update(t, dt, d.wind.at, ws);
    if (opts.plumes !== false) {
      for (const pl of scene.plumes) {
        if (pl._w0 === undefined) pl._w0 = pl.wind;
        pl.wind = pl._w0 + wx * 0.9;
      }
      for (const v of vents) {
        v.enabled = cold * (0.3 + fog) > 0.05;
        v.density = 0.55 * clamp01(cold * (0.25 + fog));
        v.h = 70 + 60 * fog;
      }
    }
    // drips (keep dripping a while after the rain), spouts, the gutter
    const drip = R > 0.01 ? R : 0.25 * Math.max(0, wet - 0.4);
    for (const q of drips) { q.e.enabled = drip > 0.01; q.e.rate = q.base * drip * (1 + 2 * R); q.e.vel[0] = wx * 20; }
    for (const e of spouts) { e.enabled = R > 0.45; e.rate = 40 * (R - 0.4); e.vel[0] = wx * 25; }
    for (const e of gutter) { e.enabled = wet > 0.5 && R > 0.2; e.rate = 14 * R; }
    // papers and litter blown along the street
    if (dt > 0 && Math.abs(wx) > 0.45) {
      paperAcc += (Math.abs(wx) - 0.45) * 9 * dt;
      while (paperAcc >= 1) {
        paperAcc -= 1;
        const dir = wx > 0 ? 1 : -1, z = -60 + prand() * 120, p = parallax(z);
        const half = engine.camera.x !== undefined ? 330 / p : 400;
        scene.spawn({
          x: engine.camera.x - dir * half * (0.9 + 0.2 * prand()), y: 2 + prand() * 30, z,
          vx: wx * (140 + 80 * prand()), vy: 30 + 50 * prand(), life: 4 + 2 * prand(), size: [1.6 + prand() * 1.4, 1.4], color: PAPER[(prand() * 4) | 0],
          alpha: [1, 0.9], gravity: 26, drag: 0.15, turbulence: 140, blend: 'alpha', lit: true, shape: 'pixel',
        });
      }
    }
    cpu = cpu * 0.9 + (performance.now() - c0) * 0.1;
    last = performance.now() - c0;
  });

  d.look = look;
  d.sway = sway;
  d.render = render;
  d.bolt = bolt;
  d.stats = () => ({
    preset: d.name, rain: +d.rain.toFixed(3), wet: +d.wet.toFixed(3), wind: +d.wind.x.toFixed(3), fog: +d.fog.density.toFixed(3), flash: +d.flash.toFixed(3),
    draws: look.draws, cpuMs: +cpu.toFixed(3), cpuDrawMs: +(look.cpuDraw || 0).toFixed(3), cpuLastMs: +last.toFixed(3), sway: sway ? sway.items.length : 0, swayKinds: sway ? sway.count : null,
    emitters: drips.length + spouts.length + gutter.length, particles: engine.particles ? engine.particles.count : 0,
  });
  return d;
}
