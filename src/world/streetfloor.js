// AZAHAR - world: the FLOOR of the street full of things, in many depths, so that the bottom of the frame slides in
// parallax like the buildings do. Everything static is drawn by src/art/street/floor.js at the native density of its
// layer and goes through the market's atlas placer (atlas.js): every slab of a layer shares that layer's sheet, so a
// layer costs one draw call whatever it carries, and the same Piece objects are reused (the sheet keeps one frame).
//
//   the far gutter (main picture, in focus, breakable): the market's 'near' layer (z -44) at dz -12 .. +12, i.e.
//     z -32 .. -56, between the kerb of the shops and the traffic lanes (-72, -104): rubbish bins and bags, boxes,
//     pallets, cones and barriers round roadworks, a fallen sign, cables along the ground, parked scooters and bikes,
//     a street-food cart, bollards, litter with broken glass, a cat
//   the near pavement (foreground, blurred by the lens, z < -112): four depths only (the lens has three or four
//     foreground slabs), filled densely and TALL FIRST (the game's camera is low and looks up: only what rises off the
//     pavement comes into the frame): lamp posts, sign posts, people standing with their backs to us, vending machines,
//     tall plants, railings, bollards, bins with bags, benches with somebody on them, bikes, a cat, a dog; cables
//     strung between the lamp posts of a layer, bulbs on them; shop canopies coming in from above.
//     'fg1' (-144) every 14 .. 60 px, 'suelo-fg190' (-190) every 40 .. 120, 'fg2' (-240) every 90 .. 220, 'suelo-fg272'
//     (-272) a lamp post, a plant or a sign every 260 .. 520
// No new scene light: the glow is emissive (the lens makes the bokeh). The two street lights of the near pavement
// (they were the market's) now hang from lamp posts of this module.
// Pieces are named 'calle-<material>-<cosa>' (src/destruct reads them; the far gutter is in its reach, z -60 .. 60).
//
//   placeStreetFloor(scene, A, { near, fg1, fg2 }, { lamp }) -> { layers, set(on), stats() }  (before A.commit)
//   URL ?suelo=0 leaves it all out (to compare).

import { P } from './layout.js';
import { Rng } from '../art/city/core.js';
import {
  makeBolardo, makeCono, makeValla, makeBolsas, makeCajas, makePalet, makeContenedor, makeMoto, makeBici, makeCarro,
  makeSenalCaida, makeCablesSuelo, makeBasura, makeFarola, makeBarandilla, makeMaquina, makeBanco, makeMaceta,
  makePosteSenal, makePersona, makePersonaSentada, makeGato, makePerro, makeCablesColgando, makeMarquesina,
} from '../art/street/floor.js';

const MAKERS = {
  bolardo: makeBolardo, cono: makeCono, valla: makeValla, bolsas: makeBolsas, cajas: makeCajas, palet: makePalet,
  contenedor: makeContenedor, moto: makeMoto, bici: makeBici, carro: makeCarro, senalCaida: makeSenalCaida,
  cablesSuelo: makeCablesSuelo, basura: makeBasura, farola: makeFarola, barandilla: makeBarandilla, maquina: makeMaquina,
  banco: makeBanco, maceta: makeMaceta, posteSenal: makePosteSenal, persona: makePersona, personaSentada: makePersonaSentada,
  gato: makeGato, perro: makePerro, cablesColgando: makeCablesColgando, marquesina: makeMarquesina,
};
/** lettered pieces are never mirrored */
const NO_FLIP = new Set(['valla', 'carro', 'maquina', 'posteSenal', 'barandilla', 'marquesina', 'cajas', 'farola', 'moto', 'bici']);
/** the far gutter: depths inside the 'near' layer (z -44), far to near */
const GUTTER_DZ = [12, 7, 2, -4, -9, -12];
export const STREET_FLOOR_Z = { fg190: -190, fg272: -272 };

export function placeStreetFloor(scene, A, layers, o = {}) {
  const off = typeof location !== 'undefined' && /[?&]suelo=0(&|$)/.test(location.search);
  const own = [];
  const handles = [];
  if (off) return { layers: {}, set() {}, stats: () => ({ off: true }) };
  const fg190 = scene.addLayer({ name: 'suelo-fg190', z: STREET_FLOOR_Z.fg190, lit: true });
  const fg272 = scene.addLayer({ name: 'suelo-fg272', z: STREET_FLOOR_Z.fg272, lit: true });
  own.push(fg190, fg272);
  const { near, fg1, fg2 } = layers;

  // one Piece per (kind, variant, layer, options): reused, so the layer's sheet keeps a single frame of it
  const cache = new Map();
  const piece = (kind, v, L, opts = {}) => {
    const key = kind + ':' + v + ':' + L.z + ':' + JSON.stringify(opts);
    if (!cache.has(key)) cache.set(key, MAKERS[kind](7919 * (v + 1) + kind.length * 131, P(L.z), opts));
    return cache.get(key);
  };
  const flatSprite = { relief: 0 };
  /** put a piece at world X (and height Y) of a layer */
  const put = (L, kind, v, X, Y = 0, p = {}) => {
    const pc = piece(kind, v, L, p.opts);
    const fg = L.z < -112;
    const h = A.place(L, pc, X * P(L.z), Y * P(L.z), {
      dz: p.dz || 0, flipX: !!p.flip && !NO_FLIP.has(kind), lights: p.lights || false, lightGain: p.lightGain, radiusGain: p.radiusGain,
      castShadow: p.castShadow, sprite: fg ? flatSprite : undefined, emissive: p.emissive,
    });
    handles.push(h);
    return h;
  };

  // ---- the far gutter: clusters walked along the street, every piece at one of the gutter depths
  const rnd = new Rng(4242);
  const dzAt = (i) => GUTTER_DZ[i % GUTTER_DZ.length];
  const CLUSTERS = [
    ['basura', 3], ['motos', 3], ['obra', 1.4], ['carro', 0.8], ['bolardos', 1.6], ['palet', 1], ['gato', 0.5], ['cajas', 1.2],
  ];
  const total = CLUSTERS.reduce((a, c) => a + c[1], 0);
  const pickCluster = () => { let r = rnd.next() * total; for (const c of CLUSTERS) if ((r -= c[1]) <= 0) return c[0]; return 'basura'; };
  for (let X = -700, i = 0; X < 2900; i++) {
    const c = pickCluster(), d0 = rnd.int(0, 5), v = rnd.int(0, 2);
    let w = 60;
    if (c === 'basura') {
      put(near, 'contenedor', v, X, 0, { dz: dzAt(d0) });
      put(near, 'bolsas', rnd.int(0, 2), X + 22, 0, { dz: dzAt(d0 + 2), flip: rnd.chance(0.5) });
      if (rnd.chance(0.6)) put(near, 'cajas', rnd.int(0, 2), X + 50, 0, { dz: dzAt(d0 + 1) });
      w = 80;
    } else if (c === 'motos') {
      const n = rnd.int(2, 3), side = rnd.chance(0.5) ? 'left' : 'right';
      for (let m = 0; m < n; m++) put(near, rnd.chance(0.7) ? 'moto' : 'bici', rnd.int(0, 2), X + m * 30, 0, { dz: GUTTER_DZ[(m * 2 + d0) % 4], opts: { side } });
      w = n * 30 + 40;
    } else if (c === 'obra') {
      put(near, 'valla', v, X + 24, 0, { dz: dzAt(d0) });
      for (let m = 0; m < 3; m++) put(near, 'cono', m, X + m * 26 - 4, 0, { dz: dzAt(d0 + 2 + m) });
      if (rnd.chance(0.5)) put(near, 'senalCaida', 0, X + 70, 0, { dz: dzAt(d0 + 4), flip: rnd.chance(0.5) });
      w = 110;
    } else if (c === 'carro') {
      put(near, 'carro', v, X, 0, { dz: dzAt(d0) });
      put(near, 'cajas', rnd.int(0, 2), X + 34, 0, { dz: dzAt(d0 + 2) });
      w = 76;
    } else if (c === 'bolardos') {
      const n = rnd.int(3, 5);
      for (let m = 0; m < n; m++) put(near, 'bolardo', v, X + m * 22, 0, { dz: -12 });
      w = n * 22 + 20;
    } else if (c === 'palet') {
      put(near, 'palet', v, X, 0, { dz: dzAt(d0) });
      put(near, 'bolsas', rnd.int(0, 2), X + 30, 0, { dz: dzAt(d0 + 3) });
      w = 64;
    } else if (c === 'gato') {
      put(near, 'cajas', v, X, 0, { dz: dzAt(d0) });
      put(near, 'gato', rnd.int(0, 1), X + 4, 20, { dz: dzAt(d0) - 2, flip: rnd.chance(0.5) });
      w = 40;
    } else {
      put(near, 'cajas', v, X, 0, { dz: dzAt(d0) });
      put(near, 'cajas', (v + 1) % 3, X + 26, 0, { dz: dzAt(d0 + 3) });
      w = 56;
    }
    X += w + rnd.int(18, 70);
  }
  // litter and cables along the whole gutter, behind everything
  for (let X = -720, i = 0; X < 2900; X += 150, i++) put(near, 'basura', i % 3, X, 0, { dz: 13 + (i % 2) });
  for (const X of [-300, 640, 1500, 2300]) put(near, 'cablesSuelo', X & 1, X, 0, { dz: 11 });

  // ---- the near pavement, fg1 (z -144): the street lights of the near pavement first (they were the market's)
  const lamp = o.lamp || {};
  const lit = (l) => l.tag === 'street';
  for (const [X, side] of [[380, 'left'], [1420, 'right']]) {
    const h = put(fg1, 'farola', side === 'left' ? 0 : 1, X, 0, { opts: { side }, lights: lit, lightGain: lamp.gain || 1.6, radiusGain: 1.5, castShadow: true });
    for (const l of h.lights) l.volumetric = 0.55;
  }

  // the rest of the near pavement is filled densely along the whole street with TALL things first: the game's
  // camera is low and looks up, so only what rises off the pavement comes into the frame (lamp posts, sign posts,
  // people standing, machines, tall plants, railings), and the low things are piled next to them
  const T = {
    farola: [46, 0.7], posteSenal: [26, 1.0], persona: [24, 1.3], maquina: [34, 0.6], maceta: [34, 1.0], barandilla: [0, 0.7],
    bolardos: [40, 0.8], basura: [62, 0.9], bici: [54, 0.45], moto: [56, 0.35], banco: [58, 0.45], cajas: [36, 0.4], gato: [20, 0.2], perro: [36, 0.2],
  };
  const lampsAt = new Map();
  const fill = (L, seed, x0, x1, gap, mix, keepOut = []) => {
    const r = new Rng(seed), lamps = [];
    const names = Object.keys(mix), sum = names.reduce((a, n) => a + mix[n], 0);
    const pick = () => { let v = r.next() * sum; for (const n of names) if ((v -= mix[n]) <= 0) return n; return names[0]; };
    let last = '';
    for (let X = x0; X < x1;) {
      let kind = pick();
      if (kind === last && kind !== 'persona') kind = pick();
      last = kind;
      if (keepOut.some((k) => Math.abs(k - X) < 60)) { X += 40; continue; }
      const v = r.int(0, 2), dz = [5, 2, 0, -3][r.int(0, 3)];
      let w = T[kind] ? T[kind][0] : 40;
      if (kind === 'farola') { put(L, 'farola', 2 + (v % 2), X, 0, { opts: { side: r.chance(0.5) ? 'left' : 'right' }, dz }); lamps.push(X); }
      else if (kind === 'posteSenal') put(L, 'posteSenal', v, X, 0, { opts: { kind: ['bus', 'parada', 'aviso'][v] }, dz });
      else if (kind === 'persona') put(L, 'persona', r.int(0, 5), X, 0, { opts: { pose: ['de-pie', 'movil', 'fuma'][r.int(0, 2)] }, dz });
      else if (kind === 'maquina') put(L, 'maquina', v, X, 0, { dz });
      else if (kind === 'maceta') put(L, 'maceta', v, X, 0, { opts: { kind: ['palmera', 'bambu', 'arbusto'][r.int(0, 2)] }, dz, flip: r.chance(0.5) });
      else if (kind === 'barandilla') { w = [90, 120, 150][v]; put(L, 'barandilla', v, X, 0, { opts: { w }, dz: dz + 6 }); }
      else if (kind === 'bolardos') { put(L, 'bolardo', v, X, 0, { dz: dz + 6 }); put(L, 'bolardo', v, X + 26, 0, { dz: dz + 6 }); }
      else if (kind === 'basura') { put(L, 'contenedor', v, X, 0, { dz }); put(L, 'bolsas', r.int(0, 2), X + 26, 0, { dz: dz - 2, flip: r.chance(0.5) }); }
      else if (kind === 'bici' || kind === 'moto') put(L, kind, v, X, 0, { opts: { side: r.chance(0.5) ? 'left' : 'right' }, dz });
      else if (kind === 'banco') {
        put(L, 'banco', v % 2, X, 0, { opts: { back: true }, dz });
        if (r.chance(0.7)) put(L, 'personaSentada', r.int(0, 3), X - 10 + r.int(0, 20), 12, { dz: dz + 1 });
      } else if (kind === 'cajas') put(L, 'cajas', v, X, 0, { dz });
      else if (kind === 'gato') put(L, 'gato', v % 2, X, 0, { dz, flip: r.chance(0.5) });
      else if (kind === 'perro') put(L, 'perro', v % 2, X, 0, { dz, flip: r.chance(0.5) });
      X += w + r.int(gap[0], gap[1]);
    }
    lampsAt.set(L, lamps);
    return lamps;
  };
  // the cables of a layer hang between two of its lamp posts, from the arms (about 128 px up)
  const strung = (L, lamps, y, seed) => {
    const r = new Rng(seed);
    for (let i = 0; i + 1 < lamps.length; i++) {
      const w = lamps[i + 1] - lamps[i];
      if (w < 160 || w > 760 || r.chance(0.25)) continue;
      put(L, 'cablesColgando', r.int(0, 3), lamps[i], y, { opts: { w, drop: Math.round(w * 0.06) + 14, dy: 0 }, dz: 6 });
    }
  };
  const all = { ...Object.fromEntries(Object.keys(T).map((n) => [n, T[n][1]])) };
  fill(fg1, 11, -700, 2900, [14, 60], all, [380, 1420]);
  strung(fg1, [...lampsAt.get(fg1), 380, 1420].sort((a, b) => a - b), 128, 21);
  strung(fg190, fill(fg190, 12, -720, 2900, [40, 120], { ...all, gato: 0, perro: 0.1, bici: 0.3, farola: 0.9 }), 128, 22);
  strung(fg2, fill(fg2, 13, -740, 2900, [90, 220], { farola: 0.8, posteSenal: 1, persona: 0.5, maceta: 1.1, barandilla: 0.6, bolardos: 0.8, maquina: 0.4, basura: 0.5 }), 128, 23);
  fill(fg272, 14, -700, 2900, [260, 520], { farola: 1, maceta: 1.2, posteSenal: 0.5 });
  // canopies of shops behind the camera coming into the top of the frame
  for (const [L, X0, step, y, seed] of [[fg2, -600, 520, 150, 31], [fg272, -400, 760, 136, 32]]) {
    const r = new Rng(seed);
    for (let X = X0 + r.int(0, 200); X < 2900; X += step + r.int(-120, 160)) put(L, 'marquesina', r.int(0, 3), X, y, { opts: { w: r.int(110, 190) }, dz: 4 });
  }

  let on = true;
  function set(v) {
    on = !!v;
    for (const L of own) L.visible = on;
    for (const h of handles) for (const s of h.sprites) s.visible = on;
    for (const h of handles) for (const l of h.lights || []) l.enabled = on;
  }
  return {
    layers: { fg190, fg272 },
    set,
    stats: () => ({ on, pieces: handles.length, sprites: handles.reduce((a, h) => a + h.sprites.length, 0), kinds: cache.size }),
  };
}
