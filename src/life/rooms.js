// AZAHAR life - what happens INSIDE the shops of the street: people, screens, fans, washing drums, steam.
//
//   installRooms(engine, info, opts, systems) -> { set(on), stats(), populate(slot, room) }
//
// For every shop slot of the street (info.shops, contract ref/interiores/CONTRATO.md) and its room (info.rooms, same id):
//   - a REAL room of the interiors kit (makeRoom: spots, fx) gets one person per spot and its effects;
//   - a PLACEHOLDER room of the street (storefront.js: a back wall card on the facade layer at dz = maxDepth and one
//     lamp) gets a little scene of its kind (RECIPES): a barman and two talking at the bar, the cook and two eating at
//     the noodle bar, players at the arcade machines, the wash turning in the laundrette ...
// Everything goes on the FACADE layer at dz = zRel, between the room's back wall and the glass (the engine paints a
// layer far to near by dz, with no depth test). Needs systems.people (populateRoom) and systems.ambient (screens ...).

import { LAYER_Z } from '../world/layout.js';

/**
 * Scenes of the placeholder rooms. people: [x (0..1 of the room width), pose, zRel (0..1 of the depth)];
 * fx: [type, x (0..1), y (world px), zRel (0..1), k (screen slides / drum seed), scale].
 */
const RECIPES = {
  bar: { people: [[0.18, 'front', 0.8], [0.45, 'talk', 0.45], [0.56, 'talk', 0.48], [0.82, 'phone', 0.4]], fx: [['screen', 0.7, 58, 0.97, 0, 0.8], ['fan', 0.3, 74, 0.97, 7]] },
  fideos: { people: [[0.22, 'cook', 0.8], [0.5, 'eat', 0.42], [0.68, 'eat', 0.46], [0.86, 'phone', 0.4]], fx: [['fan', 0.84, 70, 0.97, 9], ['steam', 0.22, 34, 0.75], ['screen', 0.5, 60, 0.97, 1, 0.6]] },
  taller: { people: [[0.3, 'front', 0.6], [0.72, 'phone', 0.4]], fx: [['screen', 0.2, 50, 0.97, 1, 0.5], ['screen', 0.5, 56, 0.97, 2, 0.45], ['fan', 0.85, 70, 0.97, 4]] },
  recreativos: { people: [[0.14, 'play', 0.62], [0.34, 'play', 0.62], [0.56, 'play', 0.62], [0.72, 'talk', 0.4], [0.8, 'talk', 0.42], [0.9, 'walk', 0.3]],
    fx: [['screen', 0.14, 34, 0.8, 0, 0.6], ['screen', 0.34, 34, 0.8, 1, 0.6], ['screen', 0.56, 34, 0.8, 2, 0.6], ['screen', 0.76, 34, 0.8, 0, 0.6], ['screen', 0.92, 34, 0.8, 1, 0.6]] },
  salon: { people: [[0.22, 'play', 0.6], [0.5, 'play', 0.6], [0.78, 'talk', 0.42], [0.88, 'talk', 0.45]], fx: [['screen', 0.22, 34, 0.8, 2, 0.6], ['screen', 0.5, 34, 0.8, 0, 0.6], ['screen', 0.5, 100, 0.97, 1, 1]] },
  lavanderia: { people: [[0.3, 'sit', 0.5], [0.72, 'phone', 0.4]], fx: [['drum', 0.18, 18, 0.95, 0], ['drum', 0.4, 18, 0.95, 1], ['drum', 0.62, 18, 0.95, 2], ['drum', 0.84, 18, 0.95, 3], ['drum', 0.4, 44, 0.95, 4], ['drum', 0.62, 44, 0.95, 5]] },
  farmacia: { people: [[0.35, 'front', 0.8], [0.66, 'idle', 0.4]], fx: [['screen', 0.8, 54, 0.97, 1, 0.5]] },
  kiosco: { people: [[0.5, 'front', 0.7]], fx: [['screen', 0.5, 58, 0.97, 2, 0.4]] },
  clinica: { people: [[0.28, 'sit', 0.55], [0.7, 'front', 0.8]], fx: [['screen', 0.45, 56, 0.97, 1, 0.55]] },
  capsulas: { people: [[0.3, 'walk', 0.5], [0.72, 'phone', 0.55]], fx: [['screen', 0.5, 120, 0.97, 2, 0.8], ['screen', 0.2, 56, 0.97, 0, 0.5]] },
  club: { people: [[0.25, 'talk', 0.5], [0.4, 'talk', 0.52], [0.7, 'smoke', 0.6]], fx: [['screen', 0.55, 58, 0.97, 2, 0.6]] },
  super: { people: [[0.12, 'walk', 0.45], [0.42, 'walk', 0.6], [0.66, 'idle', 0.5], [0.88, 'front', 0.8]], fx: [['screen', 0.88, 60, 0.97, 0, 0.5], ['screen', 0.3, 64, 0.97, 1, 0.6]] },
};

export function installRooms(engine, info, opts = {}, systems = {}) {
  const scene = engine.scene;
  const facade = scene.layer && scene.layer('facade');
  const ppl = systems.people, amb = systems.ambient;
  const shops = (info && info.shops) || [], rooms = (info && info.rooms) || [];
  const made = [];
  const plumes = [];
  let nReal = 0, placeholders = 0;

  /** Fill one shop: a real room (spots / fx) or the placeholder scene of its kind. */
  function populate(slot, room = rooms.find((r) => r.id === slot.id)) {
    if (!facade || !ppl) return [];
    const seed = 31 + shops.indexOf(slot) * 17;
    // buildMarket gives { id, room: makeRoom(...), sprites ... } for a real room, { id, sprites, light } for a placeholder
    const real = room && (room.room || (room.spots || room.layers ? room : null));
    if (real && (real.spots || real.layers)) {
      nReal++;
      const people = ppl.populateRoom(real, { layer: facade, seed });
      if (amb && real.fx) amb.roomFx(real, slot, { layer: facade });
      made.push(...people);
      return people;
    }
    const R = RECIPES[slot.kind];
    if (!R) return [];
    placeholders++;
    const x0 = slot.roomX0 + 6, x1 = slot.roomX1 - 6, D = slot.maxDepth || 160;
    const X = (k) => x0 + (x1 - x0) * k;
    const spots = R.people.map(([k, pose, z]) => ({ x: X(k), zRel: Math.round(D * z), pose, x0: X(Math.max(0, k - 0.18)), x1: X(Math.min(1, k + 0.18)) }));
    const people = ppl.populateRoom({ spots }, { layer: facade, seed, cut: 0 });
    made.push(...people);
    if (amb) {
      const fx = [];
      for (const [type, k, y, z, kk, sc] of R.fx) {
        if (type === 'steam') plumes.push(scene.addPlume({ x: X(k), y, z: LAYER_Z.facade + D * z, h: 60, w: 10, kind: 'steam', density: 0.55, rise: 12, spread: 3, wind: 0.05, color: [0.85, 0.86, 0.9], sheets: 1 }));
        else fx.push({ type, x: X(k), y: Math.min(y, (slot.ceilY || 92) - 16), zRel: Math.round(D * z), k: kk, seed: kk, scale: sc });
      }
      amb.roomFx({ fx }, slot, { layer: facade });
    }
    return people;
  }

  for (const slot of shops) populate(slot);

  function set(on) {
    for (const per of made) per.hidden = !on;
    for (const p of plumes) p.enabled = on;
  }
  return { set, populate, stats: () => ({ shops: shops.length, real: nReal, placeholders, people: made.length, plumes: plumes.length }) };
}
