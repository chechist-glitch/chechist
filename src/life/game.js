// AZAHAR life - the street's life IN THE GAME (src/dev/play_entry.js): the part of src/life that the game wants and
// can afford, on top of the market and the rooms the game already has.
//
//   installGameLife(engine, info, game, { people }) -> { systems, set(name, on), stats() }   (after attachDress)
//     ground    the worked asphalt of the road and the slabs of the near pavement, puddles, steam out of the grates
//     traffic   the fleet on the road (a hit stops a vehicle: 'vehicle-stopped' on game.bus), flyers overhead
//     front     the light of the near pavement: zones of colour out of shops never seen, the street's glow behind
//     street    pigeons, cats, rats, litter, steam drifting past the lens, people passing in front of the camera
// Left out on purpose: the rain (off in the game), the street crowd and the room people of installLife (the rooms are
// dressed by src/life/dress.js), the market's smoke (the market has its own).
// It emits 'vehicles' { vehicles } on game.bus once everything is placed (the destruction session takes them), and
// a shot under the sight at a moving vehicle stops it ('vehicle-stopped').
// URL ?vida=0 leaves it all out (to measure).

import { createLightBudget } from './budget.js';
import { installGround } from './asphalt.js';
import { installTraffic } from './traffic.js';
import { installStreet } from './street.js';
import { installFront } from './front.js';

export function installGameLife(engine, info, game, opts = {}) {
  const budget = createLightBudget(engine, { max: opts.maxLights === undefined ? 14 : opts.maxLights, maxVol: opts.maxVolumetric === undefined ? 2 : opts.maxVolumetric });
  const o = { ...opts, budget, bus: game && game.bus };
  const systems = {};
  systems.ground = installGround(engine, info, o);
  systems.traffic = installTraffic(engine, info, o);
  systems.front = installFront(engine, info, o);
  systems.street = installStreet(engine, info, o, { people: opts.people });
  engine.scene.onUpdate(() => budget.update());
  if (game) {
    game.traffic = systems.traffic;
    // a shot at a car: the sight only knows the targets of the destruction session (the lanes are not among them),
    // so at each shot the vehicle under the sight stops ('vehicle-stopped': from then on its parts are targets)
    if (game.aim && game.aim.pick && game.bus) {
      const pick0 = game.aim.pick;
      let last = null;
      game.aim.pick = (x, y) => { last = [x, y]; return pick0(x, y); };
      game.bus.on('shoot', () => { if (last) systems.traffic.hitAt(last[0], last[1]); });
    }
    if (game.bus) game.bus.emit('vehicles', { vehicles: systems.traffic.vehicles });
  }
  return {
    systems, budget,
    set(name, v) { if (systems[name]) systems[name].set(!!v); },
    stats() { const s = {}; for (const k in systems) s[k] = systems[k].stats(); s.budget = budget.stats(); return s; },
  };
}
