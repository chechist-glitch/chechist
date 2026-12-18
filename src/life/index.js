// AZAHAR life - people and ambience on top of a built street (src/world/market.js).
//
//   installLife(engine, info, opts) -> life
//     life.systems   { smoke, ... } each with set(on) and stats()
//     life.set(name, on)       switch one system on / off at run time
//     life.stats()             the stats of every system, and of the light budget
//
// opts: { smoke: bool, ... } (default all on); maxLights / maxVolumetric: the light budget of life (budget.js).
// Everything is deterministic (fixed seeds, no Math.random / Date) so that screenshots at a fixed t are reproducible.
//
// Cost measured on an RTX 2080 Ti (headless Chromium on ANGLE / D3D11, 1920x804, cine shots, each frame waited for):
// the market alone 10.4 ms in the worst shot (opening), with all of life and no light budget 13.6 ms.

import { installSmoke } from './smoke.js';
import { installPeople } from './people.js';
import { installAmbient } from './ambient.js';
import { installRain } from './rain.js';
import { installGround } from './asphalt.js';
import { installShade } from './shade.js';
import { installTraffic } from './traffic.js';
import { installStreet } from './street.js';
import { installRooms } from './rooms.js';
import { createLightBudget } from './budget.js';

export const SYSTEMS = ['smoke', 'people', 'ambient', 'rain', 'ground', 'shade', 'traffic', 'street', 'rooms'];

export function installLife(engine, info, opts = {}) {
  const systems = {};
  const on = (k) => opts[k] !== false;
  const budget = createLightBudget(engine, { max: opts.maxLights, maxVol: opts.maxVolumetric });
  opts = { ...opts, budget };
  systems.smoke = installSmoke(engine, info, opts, systems);   // reads systems.traffic / people lazily (disturbance)
  systems.people = installPeople(engine, info, opts);
  systems.ambient = installAmbient(engine, info, opts);
  systems.rain = installRain(engine, info, opts);
  systems.ground = installGround(engine, info, opts);
  systems.shade = installShade(engine, info, opts);
  systems.traffic = installTraffic(engine, info, opts);
  systems.street = installStreet(engine, info, opts, systems);
  systems.rooms = installRooms(engine, info, opts, systems);
  // after every system has moved its lights: keep the ones that matter in this frame
  engine.scene.onUpdate(() => budget.update());

  const state = {};
  for (const k in systems) { state[k] = true; if (!on(k)) { systems[k].set(false); state[k] = false; } }

  return {
    systems, state, budget,
    set(name, v) { if (!systems[name]) return; systems[name].set(!!v); state[name] = !!v; },
    stats() { const o = {}; for (const k in systems) o[k] = systems[k].stats(); o.budget = budget.stats(); return o; },
  };
}
