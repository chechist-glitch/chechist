// AZAHAR life - people and ambience on top of a built street (src/world/market.js).
//
//   installLife(engine, info, opts) -> life
//     life.systems   { smoke, ... } each with set(on) and stats()
//     life.set(name, on)       switch one system on / off at run time
//     life.measure()           { drawCalls, sprites, cpuMs (scene update + life callbacks), ... }
//
// opts: { smoke: bool, ... } (default all on). Everything is deterministic (fixed seeds, no Math.random / Date) so
// that screenshots at a fixed t are reproducible.

import { installSmoke } from './smoke.js';
import { installPeople } from './people.js';
import { installAmbient } from './ambient.js';
import { installRain } from './rain.js';
import { installGround } from './asphalt.js';
import { installShade } from './shade.js';
import { installTraffic } from './traffic.js';
import { installStreet } from './street.js';

export const SYSTEMS = ['smoke', 'people', 'ambient', 'rain', 'ground', 'shade', 'traffic', 'street'];

export function installLife(engine, info, opts = {}) {
  const systems = {};
  const on = (k) => opts[k] !== false;
  systems.smoke = installSmoke(engine, info, opts, systems);   // reads systems.traffic / people lazily (disturbance)
  systems.people = installPeople(engine, info, opts);
  systems.ambient = installAmbient(engine, info, opts);
  systems.rain = installRain(engine, info, opts);
  systems.ground = installGround(engine, info, opts);
  systems.shade = installShade(engine, info, opts);
  systems.traffic = installTraffic(engine, info, opts);
  systems.street = installStreet(engine, info, opts, systems);

  const state = {};
  for (const k in systems) { state[k] = true; if (!on(k)) { systems[k].set(false); state[k] = false; } }

  return {
    systems, state,
    set(name, v) { if (!systems[name]) return; systems[name].set(!!v); state[name] = !!v; },
    stats() { const o = {}; for (const k in systems) o[k] = systems[k].stats(); return o; },
  };
}
