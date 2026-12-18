// AZAHAR life - RAIN of the street: switches on the engine's rain extras (atmos.js / gbuffer.js) and adds the drips.
//
//   splashes      crowns on the ground and in the puddles (engine.post.splashes)
//   ripples       rings that open on the puddles and make the exact reflections shiver (scene.rain.ripples)
//   curtains      sheets of rain falling through the light shafts (engine.post.rainCurtains)
//   drips         water running off the stall canopies, the bus shelter and the festoon cables (particles)
//
//   installRain(engine, info, opts) -> { set(on), stats() }
//
// HANDED OVER: the rain, the wet and the wind belong to the "Clima" session now. This stays as a stand-in (and as
// material for Clima: the engine options post.splashes / rainCurtains and scene.rain.ripples are ready to use):
// it switches itself off for good as soon as a weather state is published (engine.weather / scene.weather).

import { scanMarket } from './scan.js';
import { readWeather } from './weather.js';

export function installRain(engine, info, opts = {}) {
  const scene = engine.scene, post = engine.post;
  const before = { intensity: scene.rain.intensity, splashes: post.splashes, curtains: post.rainCurtains, ripples: scene.rain.ripples || 0 };
  const LOOK = { intensity: Math.max(scene.rain.intensity || 0, opts.rainIntensity || 0.42), splashes: 2600, curtains: 0.85, ripples: 0.55 };
  const emitters = [];
  const STALLS = scanMarket(scene).stalls.map((q) => [q.X, q.w, q.h]);
  const drip = (x, y, z, rate) => emitters.push(scene.addEmitter({
    x, y, z, rate, life: [0.5, 0.8], vel: [0, -30], spread: 0.05, gravity: 520, drag: 0, size: [1.2, 1.2], color: [0.55, 0.62, 0.7],
    alpha: [0.9, 0.7], blend: 'add', shape: 'pixel', lit: true, area: [2, 0],
  }));
  // canopy edges of the stalls: the two front corners and a few points along the front
  for (const [X, w, h] of STALLS) {
    for (const k of [-0.5, -0.2, 0.15, 0.5]) drip(X + k * (w - 4), h - 30, -9, k === -0.5 || k === 0.5 ? 3.2 : 1.4);
  }
  // the festoon cables over the street (wiresNear of the market, y 205 .. 220) and the edges of the shop canopies
  for (const x of [80, 260, 540, 700, 960, 1180, 1380]) drip(x, 205 + (x % 5) * 3, 4, 0.8);
  for (const sh of (info && info.shops) || []) drip(sh.x0 + 4, Math.min(sh.openH || 80, 88) + 4, 30, 1.6);

  function apply(on) {
    scene.rain.intensity = on ? LOOK.intensity : before.intensity;
    post.splashes = on ? LOOK.splashes : before.splashes;
    post.rainCurtains = on ? LOOK.curtains : before.curtains;
    scene.rain.ripples = on ? LOOK.ripples : before.ripples;
    for (const e of emitters) e.enabled = on;
  }
  apply(true);
  let handed = false;
  scene.onUpdate(() => {
    if (handed || !readWeather(engine).published) return;
    handed = true;
    for (const e of emitters) e.enabled = false;      // Clima drives the rain from now on; leave its values alone
  });
  return { set: apply, look: LOOK, stats: () => ({ intensity: scene.rain.intensity, splashes: Math.round(scene.rain.intensity * post.splashes), drips: emitters.length }) };
}
