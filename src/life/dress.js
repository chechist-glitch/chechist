// AZAHAR life - DRESSING THE SHOP ROOMS: on top of every room of the interiors kit (makeRoom, src/art/city/
// interiors.js - not touched here) a dense layer of things and life, in flat cards at many depths:
//   up high     cables, ducts, lanterns, a ceiling fan, hanging plants, a TV on its bracket (the free band above the
//               kit's furniture: always in view)
//   back wall   posters and stickers in Japanese and glyphs, neon signs, a clock, shelves - raised above whatever
//               the kit puts in front of them at that x, so they show
//   counters    taps, a till, glasses, bottles, bowls, condiments (on the top of the kit's counter cards, scanned)
//   in front    between the glass and the kit's first card, against the side walls (never in the doorway): a fish
//               tank, claw machines, fridges, crates, boxes, rubbish, plants - big and out of focus, framing the room
//   life        people at the room's spots and a few more, a cat, screens and LEDs animated, steam, fish, a fan
// and LIGHT with contrast: while the player is inside, small coloured lights come on where the things glow (neon,
// screens, the fridge, the burner, the fish tank), the ambient and the kit's glow go down, there is no rain between
// the lens and the room, less bloom and a little more contrast: pools of colour and corners in shadow instead of a
// room flooded with light. The fog, the haze, the exposure, the room's lamps and the dimming of the street belong to
// the game (src/game/rooms.js, game.rooms.tune): this module only sets their values (insideLight, dimStreet).
//
//   attachDress(engine, game, opts) -> { dressings, dress(built), show(d, on), pieces(built), stats(), tune }
//
// PIECES (for the destruction, src/destruct/*): every thing added to a room is a piece of its own, named
// 'sala-<material>-<cosa>' (material: vidrio, ceramica, madera, metal, plastico, papel, tela, pantalla). Its sprites
// carry the name as sprite.kitPiece (what the destruction reads) and the piece as sprite.dressPiece. The list of a
// room is room.dress (and built.dress): [{ name, material, thing, sprites, x, y, zRel, layer, animated, stop() }];
// stop() freezes the piece's own animation (a TV picture, the fish, a fan) so it can be broken and fall. When a room
// is dressed (the first time the player goes in) the game bus gets 'dressed' { shop, room, pieces }. The people and
// the cat are not pieces: when the shooting starts ('shoot' / 'impact' / 'explode' inside the room) the ones behind
// a counter crouch and the rest run away from the shot inside the room; the cat bolts; they calm down after a while.
//     game: createGame (src/game/game.js): game.rooms.built (the rooms, every card on a layer at its own depth) and
//           game.bus ('enter' / 'exit'). A room is dressed the FIRST time the player goes in (nothing is built for a
//           room never entered); its dressing shows while the player is in it, or going in / out, and hides after.
//     opts: { people } an existing people system (installLife().systems.people); without it one is made (atlas
//           only, no crowd: installPeople(..., { street: false })); { tune } see DRESS_TUNE.
// Deterministic (seeded per shop). Cost while inside: 12-20 small layers (one draw each), 3-6 small lights; measured in
// the bar at 1920x804 on an RTX 2080 Ti: +0.2 .. 0.6 ms (16.5 ms against 16.3 without).

import { makeDressSheet } from '../art/dress/items.js';
import { makeAnimalSheet } from '../art/people/animals.js';
import { installPeople } from './people.js';

const FAC = 38.4, CAM_D = 384;
const P = (z) => CAM_D / (CAM_D + z);
export const DRESS_TUNE = {
  /** the room's lamps while inside (game.rooms.tune.insideLight: the game's default is 0.8) */
  roomLight: 0.5,
  /** the street lights while inside (game.rooms.tune.dimStreet: the game's default is 0.55) */
  streetDim: 0.35,
  /** scene ambient while inside (x) */
  ambient: 0.5,
  /** the glow of the kit's cards while inside (x sprite emissive) */
  cardGlow: 0.85,
  /** indoors there is no rain between the lens and the room, less bloom, a little more contrast (the fog and the
   *  haze inside are the game's: game.rooms.tune.insideFog / insideHaze) */
  rain: 0, bloom: 0.65, contrast: 0.08,
  /** seconds of the blend between the street look and the room look */
  blend: 0.6,
  /** keep a room's dressing visible from the street once built */
  street: false,
};
const LC = { pink: [1.0, 0.25, 0.6], cyan: [0.3, 0.85, 1.0], amber: [1.0, 0.62, 0.25], red: [1.0, 0.2, 0.12], cold: [0.75, 0.9, 1.0], violet: [0.6, 0.35, 1.0], blue: [0.35, 0.5, 1.0], green: [0.3, 1.0, 0.5] };

/** atlas thing -> [material, cosa] (variant-specific where it matters: the shelf of cans is metal) */
const PIECES = {
  shelfBottles: ['vidrio', 'estanteria-botellas'], shelfGoods: (i) => (i % 3 === 2 ? ['metal', 'estanteria-latas'] : ['plastico', 'estanteria-productos']),
  shelfJars: ['vidrio', 'estanteria-tarros'], shelfParts: ['metal', 'estanteria-piezas'], shelfManga: ['papel', 'estanteria-manga'],
  shelfMeds: ['papel', 'estanteria-medicinas'], fridge: ['vidrio', 'nevera'], vending: ['plastico', 'maquina-bebidas'], boxes: ['papel', 'cajas'],
  crate: ['plastico', 'caja-botellas'], poster: ['papel', 'poster'], stickers: ['papel', 'pegatinas'], neon: ['vidrio', 'neon'],
  cables: ['plastico', 'cables'], lantern: ['papel', 'farolillo'], plant: ['ceramica', 'maceta'], plantHang: ['ceramica', 'planta-colgante'],
  fan: ['metal', 'ventilador'], crt: ['pantalla', 'tele'], screen: ['pantalla', 'pantalla'], tank: ['vidrio', 'pecera'],
  noren: ['tela', 'noren'], norenBar: ['tela', 'noren'], pvc: ['plastico', 'cortina-tiras'], taps: ['metal', 'grifos'],
  till: ['plastico', 'caja-registradora'], glasses: ['vidrio', 'vasos'], bottles: ['vidrio', 'botellas'], bowl: ['ceramica', 'cuenco'],
  condiments: ['vidrio', 'salsas'], menu: ['madera', 'carta'], ashtray: ['vidrio', 'cenicero'], pot: ['metal', 'olla'],
  trash: ['plastico', 'basura'], baskets: ['plastico', 'cestas'], mags: ['papel', 'revistero'], clock: ['plastico', 'reloj'],
  duct: ['metal', 'conducto'], claw: ['vidrio', 'maquina-gancho'], claw2: ['vidrio', 'maquina-gancho'], pachinko: ['vidrio', 'pachinko'],
};
const pieceOf = (name, i) => { const p = PIECES[name]; return typeof p === 'function' ? p(i) : p || ['plastico', name]; };

const hashf = (n) => { let h = Math.imul(n | 0, 0x9E3779B1) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; return (h >>> 8) / 16777216; };

export function attachDress(engine, game, opts = {}) {
  const scene = engine.scene;
  const tune = { ...DRESS_TUNE, ...(opts.tune || {}) };
  const art = makeDressSheet(7);
  const tex = scene._resolveTex(art.sd);
  const fr = (name, i = 0) => { const v = art.f[name]; return Array.isArray(v) ? v[Math.abs(i) % v.length] : v; };
  const frames = (name) => { const v = art.f[name]; return Array.isArray(v) ? v : [v]; };
  const dims = (name, i = 0) => art.sd.frames[fr(name, i)];
  const animals = makeAnimalSheet();
  const atex = scene._resolveTex(animals.sd);
  const people = opts.people || installPeople(engine, null, { street: false, seed: 4242 });
  const dressings = new Map();
  let active = null, cpuMs = 0;

  // ----------------------------------------------------------------------------------------------- one room
  function dress(b) {
    if (dressings.has(b)) return dressings.get(b);
    const room = b.room, slot = b.slot, kind = room.info.kind;
    const X0 = Math.round(slot.roomX0), X1 = Math.round(slot.roomX1), W = X1 - X0, D = room.info.depth;
    const H = room.info.storeys > 1 ? 166 : 92, walkZ = room.walk.zRel, seed = 101 + (slot.id ? +slot.id.replace(/\D/g, '') : 0) * 37;
    const dx0 = room.door.x - 12, dx1 = room.door.x + room.door.w + 12;
    const d = { b, layers: new Map(), sprites: [], names: [], pieces: [], lights: [], plumes: [], updates: [], people: [], glow: [], panic: 0 };
    const band = (zRel) => {
      zRel = Math.max(2, Math.min(D - 1, Math.round(zRel)));
      if (!d.layers.has(zRel)) d.layers.set(zRel, scene.addLayer({ name: `dress:${slot.id}:${zRel}`, z: FAC + zRel, lit: true }));
      return d.layers.get(zRel);
    };
    const X = (k) => X0 + W * k;
    const inDoor = (x, zRel, half = 8) => zRel < walkZ && x + half > dx0 && x - half < dx1;

    // the kit's cards (without the frame of the opening and the back wall): what stands in front of a thing
    const frameZ = (room.frame && room.frame.zRel) || 6;
    const kit = room.layers.filter((L) => L.piece && !/-marco$/.test(L.piece.name || '') && L.zRel < D - 1);
    const firstZ = kit.length ? Math.min(...kit.map((L) => L.zRel)) : D * 0.2;
    const frontZ = Math.max(frameZ + 3, Math.round((frameZ + firstZ) / 2));
    const card = (suffix) => room.layers.find((L) => L.piece && (L.piece.name || '').endsWith(suffix));
    /** the top of a kit card at world x (scans the card's own pixels: the first solid run from the top) */
    const topOf = (L, x, below = H - 1) => {
      if (!L) return null;
      const pc = L.piece, sd = pc.sprite || (pc.albedo ? pc : null);
      if (!sd || !sd.albedo) return null;
      const ax = pc.ax || 0, ay = pc.ay || 0, col = Math.round(x - L.x + ax);
      if (col < 0 || col >= sd.w) return null;
      for (let r = 0; r < sd.h - 4; r++) {
        const Y = L.y + (sd.h - r - ay);
        if (Y > below) continue;
        let solid = true;
        for (let k = 0; k < 4; k++) if (!sd.albedo[((r + k) * sd.w + col) * 4 + 3]) { solid = false; break; }
        if (solid) return Y;
      }
      return null;
    };
    /** how high the kit's cards in front of depth zRel reach over [x - w/2, x + w/2] */
    const clear = (x, zRel, w) => {
      let top = 0;
      for (const L of kit) {
        if (L.zRel >= zRel) continue;
        for (let xx = x - w / 2; xx <= x + w / 2; xx += 3) { const y = topOf(L, xx); if (y !== null && y > top) top = y; }
      }
      return top;
    };

    /** a frame of the dressing atlas at world (x, y), zRel: a new piece, or a part of o.part (a piece);
     *  o: { scale, flip, e (emissive gain), dz, driver, tint, part } */
    const put = (name, i, x, y, zRel, o = {}) => {
      const L = band(zRel), p = P(L.z);
      const s = L.add(tex, { frame: fr(name, i), x: x * p, y: y * p, scale: p * (o.scale || 1), flipX: !!o.flip, emissive: o.e === undefined ? 1 : o.e,
        dz: o.dz || 0, driver: o.driver || null, tint: o.tint });
      d.sprites.push(s); d.names.push(name + "@" + Math.round(x - X0) + "," + Math.round(y) + "," + Math.round(zRel));
      let pc = o.part;
      if (!pc) {
        const [material, thing] = pieceOf(name, i);
        pc = { name: `sala-${material}-${thing}`, material, thing, sprites: [], x, y, zRel, layer: L, animated: false, stopped: false,
          stop() { pc.stopped = true; } };
        d.pieces.push(pc);
      }
      pc.sprites.push(s); s.kitPiece = pc.name; s.dressPiece = pc;
      return s;
    };
    /** against a wall / on a bracket at depth zRel: raised above whatever the kit has in front (null = no room) */
    const wall = (name, i, x, zRel, y = 0, o = {}) => {
      const f = dims(name, i), y0 = Math.max(y, clear(x, zRel, f.w) + 2);
      if (y0 + f.h - f.ay > H - 1) return null;
      return put(name, i, x, y0 + f.ay, zRel, o);
    };
    /** the highest y that shows at depth zRel through the opening (seen from a camera about 52 px up), + a margin */
    const openTop = Math.min(H, (slot.openH || 80) - 2);
    const visTop = (zRel) => Math.min(H, 52 + (openTop - 52) * (CAM_D + FAC + zRel) / (CAM_D + FAC + frameZ));
    /** hung from above: the top of the frame just above what shows of the room at that depth (as if from the
     *  ceiling), `drop` px lower, whatever the frame's anchor */
    const hang = (name, i, x, zRel, drop = 0, o = {}) => { const f = dims(name, i); return put(name, i, x, Math.min(H - 1, visTop(zRel) + 4) - drop - (f.h - f.ay), zRel, o); };
    /** a CRT on its bracket under the ceiling, with its moving picture */
    const tvAt = (x, zRel, k0 = 0) => { const tv = hang('crt', 0, x, zRel, 4); const scr = hang('screen', k0, x - 2, zRel, 8, { dz: -0.4, e: 1.1, part: tv.dressPiece }); screenOn(scr, k0); return scr; };
    /** standing on the floor in front of the kit's furniture, against a side wall (null in the doorway) */
    const front = (name, i, x, o = {}) => {
      const f = dims(name, i);
      if (inDoor(x, frontZ, f.w / 2 + 2) || x - f.w / 2 < X0 + 8 || x + f.w / 2 > X1 - 8) return null;
      return put(name, i, x, (o.y || 0) + f.ay, o.z || frontZ, o);
    };
    /** fill the free stretches of the front band (left and right of the doorway) with a list of things, in order */
    const frontFill = (list, z = frontZ) => {
      const runs = [[X0 + 6, Math.min(X1 - 6, dx0)], [Math.max(X0 + 6, dx1), X1 - 6]].filter(([a, c]) => c - a > 12);
      let ri = 0, x = runs.length ? runs[0][0] : 0;
      for (const [n, i, o = {}] of list) {
        const f = dims(n, i);
        while (ri < runs.length && x + f.w > runs[ri][1]) { ri++; x = ri < runs.length ? runs[ri][0] : 0; }
        if (ri >= runs.length) break;
        const s = put(n, i, x + f.w / 2, (o.y || 0) + f.ay, z + (o.dz || 0), o);
        if (o.then) o.then(s, x + f.w / 2, z + (o.dz || 0));
        x += f.w + (o.gap === undefined ? 2 : o.gap);
      }
    };
    /** things in a row on top of a card: names = [[atlas name, variant], ...] spread over k0..k1 of the room */
    const onTop = (suffix, k0, k1, names, dz = 3) => {
      const L = card(suffix);
      if (!L) return;
      names.forEach(([n, i], j) => {
        const x = X(k0 + (k1 - k0) * (names.length > 1 ? j / (names.length - 1) : 0.5));
        const y = topOf(L, x, 70);
        if (y !== null && y > 18) put(n, i, x, y - 1, L.zRel + dz);
      });
    };
    /** a light that is on only while the player is in this room */
    const light = (x, y, zRel, col, intensity, radius, o = {}) => {
      const l = scene.addLight({ x, y, z: FAC + zRel - 4, color: col, intensity, radius, size: o.size || 4, castShadow: false, driver: o.driver || null, volumetric: o.vol || 0 });
      l.enabled = false; l._noDim = true;          // (the game dims the street lights while inside: not these)
      d.lights.push(l); return l;
    };
    /** an animation of the room; with a sprite: it belongs to that sprite's piece (stopped with piece.stop()) */
    const anim = (fn, sp) => {
      const pc = sp && sp.dressPiece;
      if (pc) pc.animated = true;
      d.updates.push(pc ? (t) => { if (!pc.stopped) fn(t); } : fn);
    };
    const person = (x, zRel, mode, o = {}) => {
      const L = band(zRel);
      const per = people.addPerson({ layer: L, X: x, mode, dir: o.dir || (hashf(x) < 0.5 ? -1 : 1), dz0: -2, seed: seed * 31 + d.people.length * 977,
        x0: o.x0, x1: o.x1, bounce: mode === 'walk', speed: o.speed || 20, outfit: o.outfit, cut: o.cut || 0, umbrella: false });
      d.people.push(per);
      return per;
    };
    const screenOn = (s, k0 = 0) => { const SF = frames('screen'); anim((t) => { const k = Math.floor(t / 2.6) + k0; s.frame = SF[(t % 2.6) < 0.12 ? k % 2 : 2 + (k % (SF.length - 2))]; }, s); };
    const R = { ...d, scene, X, W, D, H, X0, X1, walkZ, frontZ, seed, put, wall, hang, front, onTop, light, anim, person, inDoor, frames, fr, dims, band, card, topOf, clear, screenOn, tvAt, frontFill, visTop, back: D - 2, room, slot };

    // ---------------------------------------------------------------------------------- common to every room
    // up high: a duct and cables in front, cables further in, a fan in the middle, a hanging plant
    hang('duct', W > 200 ? 0 : 1, X(0.5), Math.max(frontZ + 4, 12));
    hang('cables', seed, X(0.3 + hashf(seed + 1) * 0.4), Math.max(walkZ * 0.5, 16), 2);
    hang('cables', seed + 1, X(0.55), D * 0.66, 3);
    if (W >= 110 && H < 120) { const fan = hang('fan', 0, X(0.5 + (hashf(seed + 2) - 0.5) * 0.3), D * 0.5); const ff = frames('fan'); anim((t) => { fan.frame = ff[Math.floor(t * 14) & 3]; }, fan); }
    if (W >= 120) hang('plantHang', seed, X(hashf(seed + 7) < 0.5 ? 0.14 : 0.86), D * 0.36, 2);
    // the back wall: posters and stickers above the furniture, a clock whose hands go round (a night in a minute)
    const nPost = Math.max(2, Math.round(W / 60));
    for (let i = 0; i < nPost; i++) {
      const k = Math.min(0.94, Math.max(0.06, (i + 0.5) / nPost + (hashf(seed + i) - 0.5) * 0.1));
      wall('poster', seed + i * 5, X(k), R.back - (i % 3) * 0.4, 28 + hashf(seed * 3 + i) * 12);
    }
    wall('stickers', seed, X(0.1 + hashf(seed + 9) * 0.8), R.back - 1.5, 20);
    if (W >= 110) {
      const cx0 = X(0.5 + (hashf(seed + 5) - 0.5) * 0.5), c = wall('clock', 0, cx0, R.back - 1, H - 24);
      if (c) {
        const cy0 = c.y / P(c.layer.z);
        const hh = put('hourHand', 0, cx0 - 0.5, cy0, R.back - 1, { dz: -0.3, part: c.dressPiece }), mm = put('minHand', 0, cx0 - 0.5, cy0, R.back - 1, { dz: -0.4, part: c.dressPiece });
        anim((t) => { mm.rot = -t * 0.25; hh.rot = -t * 0.25 / 12 - 1.3; }, c);
      }
    }
    const side = hashf(seed + 7) < 0.5 ? 0 : 1, at = (k) => X(side ? 1 - k : k);

    // ---------------------------------------------------------------------------------- by kind
    const K = RECIPES[kind];
    if (K) K(R);
    // the room's own effects (makeRoom fx: the kit marks where it steams, smokes or where a screen is painted)
    (room.fx || []).forEach((fx, i) => {
      if (fx.type === 'steam' || fx.type === 'smoke') {
        d.plumes.push(scene.addPlume({ x: fx.x, y: fx.y || 0, z: FAC + (fx.zRel || 40), h: 60, w: 9, kind: fx.type, density: fx.type === 'smoke' ? 0.45 : 0.6, rise: 12, spread: 3,
          wind: 0.04, color: fx.type === 'smoke' ? [0.6, 0.6, 0.64] : [0.86, 0.88, 0.92], sheets: 1 }));
      } else if (fx.type === 'screen') {
        const sc = put('screen', 2 + i, fx.x, (fx.y || 40) - 8, (fx.zRel || 40) - 1, { scale: 0.8, e: 1.1 });
        screenOn(sc, i * 3);
      }
    });
    // the room's spots (the kit puts the poses), on layers at their depth
    // (no counter cut: in the game the counter is a card on its own layer in front of the person, it hides the legs)
    for (const sp of room.spots || []) d.people.push(...people.populateRoom({ spots: [sp] }, { seed: seed + d.people.length, cut: 0 }));
    // a cat on the floor in front, or on a counter
    if (hashf(seed + 11) < 0.85) {
      const z = frontZ + 1, x = at(0.75), A = animals.anims;
      if (!inDoor(x, z, 8)) {
        const L = band(z), p = P(L.z);
        const c = L.add(atex, { frame: A.cat.sit[0], x: x * p, y: 0, scale: p, tint: [[0.95, 0.6, 0.3], [0.3, 0.3, 0.32], [0.9, 0.9, 0.88]][seed % 3], flipX: !side });
        d.sprites.push(c);
        d.cat = { s: c, x0: x, x: x, p, run: 0, dir: side ? 1 : -1, edge: side ? X1 - 4 : X0 + 4 };
        anim((t) => {
          const k = d.cat;
          if (!k.run) { c.frame = A.cat.sit[Math.floor(t * 0.6) & 1]; c.x = k.x0 * k.p; c.visible = true; return; }
          // bolting to the nearest wall, out of sight behind the furniture there
          c.frame = A.cat.walk[Math.floor(t * 16) & 3]; c.flipX = k.dir < 0;
          k.x = Math.abs(k.edge - k.x) < 3 ? k.edge : k.x + k.dir * 3.2;
          c.x = k.x * k.p; c.visible = k.x !== k.edge;
        });
      }
    }

    // ---------------------------------------------------------------------------------- the list, for the destruction
    room.dress = d.pieces; b.dress = d.pieces;
    d.calm = d.people.map((per) => ({ per, mode: per.mode, speed: per.speed, x0: per.x0, x1: per.x1, bounce: per.bounce, dir: per.dir, X: per.X }));
    d.room = { x0: room.walk.x0 + 4, x1: room.walk.x1 - 4 };
    // ---------------------------------------------------------------------------------- the glow of the kit's cards
    d.glow = b.sprites.map((s) => [s, s.emissive]);
    for (const L of d.layers.values()) L.visible = false;
    for (const pl of d.plumes) pl.enabled = false;
    for (const per of d.people) per.hidden = true;
    dressings.set(b, d);
    return d;
  }

  /** the things of a room on / off (the look of the light is blended apart, below) */
  function show(d, on) {
    for (const L of d.layers.values()) L.visible = on || tune.street;
    for (const l of d.lights) l.enabled = on;
    for (const pl of d.plumes) pl.enabled = on;
    for (const per of d.people) per.hidden = !(on || tune.street);
  }

  // ----------------------------------------------------------------------------------------------- the look
  // Blended over tune.blend seconds as the player goes in (game.rooms.phase entering / inside) and back out (leaving /
  // street). The street's values are taken when the blend starts and put back exactly when it ends.
  const post = engine.post;
  let look = 0, base = null, lit = null;
  if (game.rooms.tune) Object.assign(game.rooms.tune, { dimStreet: tune.streetDim, insideLight: tune.roomLight });
  // the look of the light (short reach, atmos.js) is for the set: the player's own fill keeps its reach
  if (game.avatar && game.avatar.fill) game.avatar.fill.lookFree = true;
  function applyLook(a) {
    const k = (v, f) => v * (1 - a * (1 - f));
    scene.rain.intensity = k(base.rain, tune.rain);
    post.splashes = k(base.splashes, tune.rain); post.rainCurtains = k(base.curtains, tune.rain);
    post.bloom = k(base.bloom, tune.bloom); post.contrast = base.contrast + tune.contrast * a;
    scene.ambient.sky = base.sky.map((c) => k(c, tune.ambient)); scene.ambient.ground = base.ground.map((c) => k(c, tune.ambient));
    if (lit) for (const [sp, e0] of lit.glow) sp.emissive = k(e0, tune.cardGlow);
  }
  function blendLook(dt) {
    const ph = game.rooms.phase, target = ph === 'entering' || ph === 'inside' ? 1 : 0;
    if (target && !base) {
      base = { rain: scene.rain.intensity, splashes: post.splashes || 0, curtains: post.rainCurtains || 0, bloom: post.bloom,
        contrast: post.contrast, sky: scene.ambient.sky.slice(), ground: scene.ambient.ground.slice() };
    }
    if (target && active) lit = active;
    if (!base) return;
    look = target ? Math.min(1, look + dt / tune.blend) : Math.max(0, look - dt / tune.blend);
    applyLook(look);
    if (!target && look <= 0) { applyLook(0); base = null; lit = null; }
  }

  const find = (shop) => game.rooms.built.find((b) => b.slot === shop || (shop && b.slot.id === shop.id));
  game.bus.on('enter', (e) => {
    const b = find(e.shop); if (!b) return;
    const fresh = !dressings.has(b), d = dress(b);
    if (active && active !== d) show(active, false);
    active = d; show(d, true);
    if (fresh) game.bus.emit('dressed', { shop: b.slot, room: b.room, pieces: d.pieces });
  });

  // ----------------------------------------------------------------------------------------------- the shooting
  // Inside the room the player is in: the people behind a counter (front poses) and the seated crouch; the others
  // run from the shot to the far wall and back and forth (inside the room); the cat bolts. PANIC_CALM seconds after
  // the last shot everybody goes back to what they were doing.
  const PANIC_CALM = 7;
  const scare = (e) => {
    const d = active;
    if (!d || game.rooms.phase !== 'inside') return;
    const sx = e && e.x !== undefined ? e.x : game.player.x;
    if (!d.panic) {
      for (const q of d.calm) {
        const per = q.per;
        if (per.mode === 'cook' || per.mode === 'serve' || per.mode === 'idleF' || per.mode === 'sit' || per.mode === 'eat') { per.mode = 'sit'; continue; }
        per.mode = 'walk'; per.bounce = true; per.x0 = d.room.x0; per.x1 = d.room.x1; per.pause = 0; per.nextStop = 1e9;
        per.speed = 95 * per.k; per.dir = per.X >= sx ? 1 : -1;
      }
      if (d.cat) d.cat.run = 1;
    }
    d.panic = PANIC_CALM;
  };
  for (const ev of ['shoot', 'impact', 'explode']) game.bus.on(ev, scare);
  scene.onUpdate((t, dt) => {
    const d = active;
    if (!d || !d.panic) return;
    d.panic = Math.max(0, d.panic - (dt || 0));
    if (d.panic > 0) return;
    for (const q of d.calm) Object.assign(q.per, { mode: q.mode, speed: q.speed, x0: q.x0, x1: q.x1, bounce: q.bounce, dir: q.dir, nextStop: 8 });
    if (d.cat) { d.cat.run = 0; d.cat.x = d.cat.x0; }
  });
  game.bus.on('exit', (e) => { const b = find(e.shop); const d = b && dressings.get(b); if (d) show(d, false); if (active === d) active = null; });

  scene.onUpdate((t, dt) => {
    blendLook(dt || 0);
    if (!active) return;
    const c0 = performance.now();
    t = Math.max(0, t);
    for (const u of active.updates) u(t);
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  });

  return {
    dressings, dress, show, tune,
    /** the pieces of a built room (dressed or not yet: []) */
    pieces: (b) => (dressings.get(b) || { pieces: [] }).pieces,
    stats: () => ({ look: +look.toFixed(2), rooms: dressings.size, active: active ? active.b.slot.id : null, layers: active ? active.layers.size : 0, sprites: active ? active.sprites.length : 0,
      lights: active ? active.lights.length : 0, people: active ? active.people.length : 0, atlas: art.size.join('x'), cpuMs: +cpuMs.toFixed(3) }),
  };
}

// ------------------------------------------------------------------------------------------------- recipes
// R: the room helpers (X(k) -> world x at k of the width; D depth; H ceiling; walkZ; frontZ; back; put / wall / hang /
// front / onTop / light / anim / person ...). Depths in zRel (px behind the glass): small = in front of the player.
const RECIPES = {
  bar(R) {
    const { X, D, H, put, hang, frontFill, onTop, light, anim, person, card, back, walkZ, frontZ } = R;
    const sh = card('-estantes'), shz = sh ? sh.zRel - 3 : back - 4, bz = (card('-barra') || { zRel: D * 0.3 }).zRel;
    if (hang('neon', 0, X(0.5), shz, 10)) light(X(0.5), R.visTop(shz) - 8, shz - 2, LC.pink, 1.1, 60);
    hang('neon', 6, X(0.9), shz, 6);
    R.tvAt(X(0.14), D * 0.33);
    const tl = light(X(0.14), R.visTop(D * 0.33) - 10, D * 0.33, LC.blue, 0.7, 45); anim((t) => { tl.intensity = 0.55 + 0.25 * Math.sin(t * 13) * Math.sin(t * 3.1); });
    hang('lantern', 2, X(0.34), D * 0.2, 2); hang('lantern', 2, X(0.7), D * 0.2, 2);
    light(X(0.52), R.visTop(D * 0.2) - 12, D * 0.2, LC.amber, 0.6, 55);
    onTop('-barra', 0.1, 0.9, [['taps', 0], ['glasses', 0], ['bottles', 0], ['ashtray', 0], ['till', 0], ['glasses', 1], ['bottles', 1]]);
    put('stickers', 0, X(0.62), 14, bz - 1); put('poster', 3, X(0.82), 10, bz - 1);
    frontFill([['tank', 0, { then: (s, x, z) => tank(R, s, x, z) }], ['crate', 0], ['crate', 1, { y: 10, gap: -24 }], ['trash', 0], ['plant', 1]]);
    const cz = (bz + frontZ) / 2 + 6;
    person(X(0.52), cz, 'idle', { dir: 1 }); person(X(0.6), cz + 1, 'talk', { dir: -1 }); person(X(0.78), cz + 2, 'phone');
    person(X(0.7), walkZ + 4, 'smoke');
  },
  fideos(R) {
    const { X, D, H, put, hang, frontFill, onTop, light, anim, person, frames, card, topOf, plumes, scene, back, walkZ, frontZ } = R;
    const kc = card('-cocina'), kz = kc ? kc.zRel + 3 : D * 0.78, bz = (card('-barra') || { zRel: D * 0.3 }).zRel;
    const PF = frames('pot');
    [0.32, 0.56].forEach((k, i) => {
      const y = (kc && topOf(kc, X(k), 70)) || 40;
      const pot = put('pot', i, X(k), y - 1, kz);
      anim((t) => { pot.frame = PF[Math.floor(t * 9 + i) % 3]; }, pot);
      plumes.push(scene.addPlume({ x: X(k), y: y + 22, z: FAC + kz - 2, h: 80, w: 12, kind: 'steam', color: [0.86, 0.88, 0.92], density: 0.7, rise: 14, spread: 3.2, wind: 0.04, sheets: 2 }));
    });
    const fire = light(X(0.44), 44, kz - 2, LC.amber, 1.0, 55); anim((t) => { fire.intensity = 0.8 + 0.25 * Math.sin(t * 17) + 0.15 * Math.sin(t * 7.3); });
    const nr = hang('noren', 0, X(0.86), back - 1); const NF = frames('noren'); anim((t) => { nr.frame = NF[Math.floor(t * 1.5) % 3]; }, nr);
    if (hang('neon', 1, X(0.3), kz - 4, 8)) light(X(0.3), R.visTop(kz) - 8, kz - 6, LC.amber, 0.9, 60);
    hang('lantern', 0, X(0.2), D * 0.2, 2); hang('lantern', 1, X(0.5), D * 0.2, 2); hang('lantern', 0, X(0.8), D * 0.2, 2);
    light(X(0.5), R.visTop(D * 0.2) - 12, D * 0.2, LC.red, 0.7, 70);
    onTop('-barra', 0.1, 0.9, [['bowl', 0], ['condiments', 0], ['bowl', 1], ['menu', 0], ['bowl', 0], ['condiments', 0]]);
    put('poster', 1, X(0.4), 12, bz - 1); put('stickers', 1, X(0.7), 10, bz - 1);
    R.tvAt(X(0.92), D * 0.42, 3);
    frontFill([['boxes', 0], ['crate', 1], ['plant', 0], ['trash', 2]]);
    const cz = (bz + frontZ) / 2 + 4;
    person(X(0.6), cz, 'eat'); person(X(0.74), cz + 1, 'eat', { dir: -1 }); person(X(0.86), cz + 2, 'phone');
  },
  super(R) {
    const { X, D, H, hang, frontFill, onTop, light, person, card, back, walkZ, frontZ } = R;
    const p0 = card('-pasillo0'), p1 = card('-pasillo1');
    frontFill([['fridge', 0, { then: (s, x, z) => light(x, 40, z, LC.cold, 1.0, 70) }], ['fridge', 1], ['shelfGoods', 2], ['baskets', 0], ['vending', 0, { then: (s, x, z) => light(x, 40, z, LC.red, 0.6, 40) }], ['mags', 0], ['boxes', 2], ['trash', 0]]);
    if (p1 && hang('neon', 2, X(0.3), p1.zRel - 3, 6)) light(X(0.3), R.visTop(p1.zRel) - 6, p1.zRel - 5, LC.cyan, 0.9, 60);
    if (p0 && hang('neon', 5, X(0.7), p0.zRel - 3, 6)) light(X(0.7), R.visTop(p0.zRel) - 6, p0.zRel - 5, LC.red, 0.7, 50);
    [0.2, 0.5, 0.8].forEach((k, i) => hang('cables', i, X(k), D * (0.3 + 0.2 * i)));
    onTop('-caja', 0.2, 0.4, [['till', 0], ['bottles', 1]]);
    person(X(0.6), walkZ + 4, 'walk', { x0: X(0.45), x1: X(0.9) }); person(X(0.35), walkZ + 8, 'phone'); person(X(0.15), walkZ + 6, 'walk', { x0: X(0.05), x1: X(0.4) });
  },
  recreativos(R) {
    const { X, D, H, put, hang, frontFill, light, anim, person, frames, card, back, walkZ } = R;
    const clawAt = (n, i, col) => (s, x, z) => {
      const F = frames(n), head = put('clawHead', 0, x, 62, z, { dz: -0.2, part: s.dressPiece });
      anim((t) => {
        s.frame = F[Math.floor(t * 6 + i) & 3];
        const c = (t * 0.18 + i * 0.4) % 1, sx = Math.sin(c * Math.PI * 2) * 13, dip = c > 0.7 && c < 0.85 ? Math.sin((c - 0.7) / 0.15 * Math.PI) * 18 : 0;
        head.x = (x + sx) * P(head.layer.z); head.y = (62 - dip) * P(head.layer.z);
      }, s);
      light(x, 50, z - 3, col, 0.9, 50);
    };
    frontFill([['claw', 0, { then: clawAt('claw', 0, LC.pink) }], ['claw2', 0, { then: clawAt('claw2', 1, LC.cyan) }], ['vending', 1], ['trash', 1], ['claw', 0, { then: clawAt('claw', 2, LC.pink) }], ['plant', 2]]);
    const f0 = card('-fila0');
    if (hang('neon', 3, X(0.5), (f0 ? f0.zRel : back) - 3, 4)) light(X(0.5), R.visTop(back) - 6, back - 6, LC.violet, 1.0, 70);
    [0.25, 0.75].forEach((k, i) => hang('cables', i + 1, X(k), D * (0.4 + 0.25 * i)));
    person(X(0.45), walkZ + 3, 'play'); person(X(0.56), walkZ + 4, 'talk', { dir: -1 }); person(X(0.3), walkZ + 5, 'walk', { x0: X(0.2), x1: X(0.8) }); person(X(0.7), walkZ + 6, 'play');
  },
  salon(R) {
    const { X, hang, frontFill, light, anim, frames, back } = R;
    const PF = frames('pachinko');
    frontFill([['pachinko', 0, { then: (s, x, z) => { anim((t) => { s.frame = PF[Math.floor(t * 5) & 1]; }, s); light(x, 40, z, LC.pink, 0.8, 50); } }],
      ['pachinko', 1, { then: (s, x, z) => { anim((t) => { s.frame = PF[Math.floor(t * 5 + 1) & 1]; }, s); light(x, 40, z, LC.amber, 0.8, 50); } }], ['trash', 0]]);
    hang('neon', 4, X(0.5), back - 1, 6);
  },
  kiosco(R) { const { X, hang, frontFill, light, back } = R; if (hang('neon', 4, X(0.5), back - 3, 6)) light(X(0.5), R.visTop(back) - 8, back - 5, LC.green, 0.6, 40); frontFill([['mags', 0]]); },
  capsulas(R) { const { frontFill, light } = R; frontFill([['vending', 0, { then: (s, x, z) => light(x, 40, z, LC.red, 0.6, 45) }], ['plant', 2], ['trash', 1]]); },
  farmacia(R) { const { X, frontFill, light, back } = R; frontFill([['shelfMeds', 0], ['plant', 0]]); light(X(0.5), 50, back - 6, LC.green, 0.6, 60); },
  clinica(R) { const { X, frontFill, light, back } = R; frontFill([['plant', 2], ['shelfMeds', 0]]); light(X(0.8), 50, back - 5, LC.cold, 0.5, 50); },
  taller(R) {
    const { X, D, frontFill, light } = R;
    frontFill([['shelfParts', 0], ['boxes', 0], ['crate', 0]]);
    R.tvAt(X(0.6), D * 0.5, 2); light(X(0.6), R.visTop(D * 0.5) - 10, D * 0.5, LC.cold, 0.6, 40);
  },
  lavanderia(R) { const { X, hang, frontFill, light, back } = R; frontFill([['mags', 0], ['shelfGoods', 1], ['plant', 1]]); if (hang('neon', 7, X(0.12), back - 1, 4)) light(X(0.12), R.visTop(back) - 10, back - 3, LC.cyan, 0.7, 50); },
  club(R) { const { X, D, hang, light } = R; if (hang('neon', 6, X(0.2), D * 0.3, 4)) light(X(0.2), R.visTop(D * 0.3) - 10, D * 0.3, LC.pink, 0.9, 50); hang('cables', 2, X(0.5), D * 0.5); },
};

/** the fish of a tank placed at (x, z): three fish swimming, bubbles rising, a cyan light */
function tank(R, tk, x, z) {
  const { put, anim, light, frames } = R;
  ['fishA', 'fishB', 'fishC'].forEach((n, i) => {
    const F = frames(n), f = put(n, 0, x, 24 + i * 5, z, { dz: -0.3, part: tk.dressPiece });
    anim((t) => {
      const a = t * (0.35 + i * 0.13) + i * 2.1, p = P(f.layer.z);
      f.x = (x + Math.sin(a) * 15) * p; f.y = (24 + i * 5 + Math.sin(t * 0.9 + i) * 2) * p;
      f.flipX = Math.cos(a) < 0; f.frame = F[Math.floor(t * 4 + i) & 1];
    }, tk);
  });
  for (let i = 0; i < 4; i++) {
    const s = put('bubble', 0, x - 12 + i * 6, 20, z, { dz: -0.5, part: tk.dressPiece });
    anim((t) => { const c = (t * 0.4 + i * 0.27) % 1; s.y = (20 + c * 20) * P(s.layer.z); s.visible = c < 0.95; }, tk);
  }
  light(x, 30, z - 4, LC.cyan, 0.8, 45);
}
