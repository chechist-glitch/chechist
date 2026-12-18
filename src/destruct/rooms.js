// AZAHAR destruction - THE ROOMS: inside the shops everything breaks too, every thing on its own.
//
//   const rooms = attachRooms(destruct, game, engine);   // (game.js does it)
//   every frame: rooms.update()
//   rooms.march(x, y, z, dx, dy, maxT)                    // a shot inside: the first thing of the room it meets
//
// WHAT IS REGISTERED, one room at a time (never at load: the rooms stand behind the facades):
//   - when the player walks in ('enter' on the game bus), or a blast / a shot reaches it from the street (a grenade
//     thrown in through the door: sys.blastHooks): the room's own slabs (rooms.js buildRoom, layers
//     'room:<shop>:<zRel>'): its cards - walls, floor, ceiling, counters ('sala-<material>-<card>': the building
//     kind, they hole and crumble like a facade) - and the loose things of the kit ('sala-<material>-<thing>' with
//     piece.loose, src/art/city/interiors.js), each one a body of its own;
//   - when Vida dresses it ('dressed': src/life/dress.js): every piece of its dressing, a body of its own (the
//     sprites of one piece - a TV and its picture, a clock and its hands - share one life). An animated piece is
//     stopped (piece.stop()) at its first hit and never prepared in idle time before.
//   A loose thing is told by where it comes from, not by its name: the walls of a room are named by their material
//   too ('sala-madera-pared-...').
// The last layer behind ('estructura-muro-carga') is nearly indestructible (materials.js); the walls between the shops ('muro-local-<shop>', with their
// bond) are part of the room's cards: they break brick by brick like a facade.
// HOW THEY BREAK (index.js hitLoose): a hit knocks the thing off whole - bottles fly off the shelf and burst on the
// floor, plates break where they land, stools tip over, boxes spill what they held; screens crack and spark (a
// blast throws them); lamps swing on their cable and fall at the next hit, their light with them.
// FROM THE STREET: a blast or a shot that reaches into a shop registers it and has it dressed (Vida's dress API,
// rooms.setDress) and shown, so its things break too, seen through the broken front; aimed through the window, the
// bullets strike them (the sight picks what is under it at its depth). A shop with most of its things broken is
// WRECKED: its lights flicker out and the game hears 'roomWrecked' { shop } on its bus.
// THE ROOM KEEPS ITS DEBRIS: every body that comes from a room carries its tag (physics.js); while the player is
// inside they bounce off its side walls and its front (they do not fly into the next shop or out onto the street).
// Each room has a pool of its own (ROOM_BODIES, added to the street's): a new piece past it takes the place of the
// room's oldest one, never of the street's; walking out, what still moves in the room is taken away.


// the materials of the loose things (Vida's and the kit's names) -> the destruction's
const LOOSE_MAT = { vidrio: 'cristal', ceramica: 'ceramica', madera: 'madera', metal: 'metal', plastico: 'plastico', papel: 'tela', tela: 'tela', pantalla: 'pantalla' };
// the landing speed (world px / s) they break at: glass and china off a shelf, a TV or a box thrown down
const BREAKS_AT = { cristal: 70, ceramica: 80, pantalla: 170, madera: 260 };
const SWINGS = /fluorescente|bombilla|lampara|farol|colgante|ventilador|foco|lampion|plafon/;
const BOXES = /caja|carton|bolsa|paquete|cesta|cajon|saco/;
const SPINS = /taburete|silla|banqueta|mesa/;
export const ROOM_BODIES = 260;
/** an old solid fill behind a room ('sala-hormigon-relleno'): never registered. (The kit now ends every room in
 *  'estructura-muro-carga', registered but nearly indestructible: materials.js; its corridor and back room break.) */
export const FILL = /relleno/;
/** what a loose thing of a room is made of and how it breaks (rooms.js, floors.js) */
export function looseOf(material, thing) {
  const mat = LOOSE_MAT[material] || 'plastico';
  return { material: mat, thing, brk: BREAKS_AT[mat] || 0, screen: mat === 'pantalla', swing: SWINGS.test(thing), box: BOXES.test(thing), spin: SPINS.test(thing) ? 1.6 : 1 };
}

/**
 * @param {Object} destruct  createDestruct(...)
 * @param {Object} game      createGame(...) (game.rooms, game.bus)
 * @param {Object} engine
 * @returns {{update(): void, march: Function, registered: Set<string>}|null}
 */
export function attachRooms(destruct, game, engine) {
  const R = game.rooms, bus = game.bus, sys = destruct._sys, phys = sys.phys;
  if (!R || !R.built || !bus) return null;
  const registered = new Set(), dressed = new Set(), wrecked = new Set();
  let dressAPI = null;
  const roomOf = (shop) => R.built.find((b) => b.slot === shop || (shop && b.slot.id === shop.id)) || null;
  const tagOf = (b) => Math.min(255, R.built.indexOf(b) + 1);
  sys.roomCap = ROOM_BODIES;
  const own = (t, b) => { t.room = b.slot.id; t.roomTag = tagOf(b); };

  /** Register one loose thing (its sprites share a life); returns its targets. */
  function registerLoose(b, sprites, name, material, thing, piece) {
    const loose = looseOf(material, thing);
    const reg = destruct.register(sprites.length > 1 ? { sprites, lights: [] } : sprites[0], { pieceName: name, kind: 'prop', material: loose.material });
    const ts = (Array.isArray(reg) ? reg : [reg]).filter(Boolean);
    // a lamp takes the light that hangs from it (the nearest of the room's lights, a hand's breadth away)
    let light = null;
    if (loose.swing && ts[0]) {
      const t = ts[0], cx = (t.X0 + t.X1) / 2, cy = (t.Y0 + t.Y1) / 2;
      let best = 40;
      for (const l of b.lights) {
        const d = Math.hypot(l.x - cx, l.y - cy, (l.z - t.zFront) * 0.5);
        if (d < best) { best = d; light = l; }
      }
    }
    for (const t of ts) {
      t.loose = loose; own(t, b);
      if (piece) { t.dressPiece = piece; if (piece.animated) t.noIdle = true; }
      if (light && t === ts[0]) t.lights = [light];
    }
    return ts;
  }

  /** The room's own slabs: its cards (part of the building) and the kit's loose things. */
  function registerRoom(b) {
    if (registered.has(b.slot.id)) return;
    registered.add(b.slot.id);
    // which placed piece each sprite comes from (its texture's data), else the order they were placed in
    const byData = new Map(), pieces = b.room.layers.filter((L) => L.piece).map((L) => L.piece);
    for (const p of pieces) if (p.sprite) byData.set(p.sprite, p);
    const ordered = pieces.length === b.sprites.length;
    b.sprites.forEach((s, i) => {
      if (s._dead || s.blend !== 'opaque') return;
      const p = byData.get(s.tex.data) || (ordered ? pieces[i] : null);
      const name = (p && p.name) || s.kitPiece || 'sala-pared';
      if (FILL.test(name)) return;
      if (p && p.loose) {
        const parts = name.split('-');
        registerLoose(b, [s], name, p.loose.material || parts[1], parts.slice(2).join('-'), null);
      } else {
        const t = destruct.register(s, { pieceName: name });
        if (t) own(t, b);
      }
    });
  }

  /** Vida's dressing of a room: every piece on its own. */
  function registerDress(b, pieces) {
    if (!b || dressed.has(b.slot.id) || !pieces) return;
    dressed.add(b.slot.id);
    for (const pc of pieces) {
      const sprites = pc.sprites.filter((s) => !s._dead && s.blend === 'opaque');
      if (sprites.length) registerLoose(b, sprites, pc.name, pc.material, pc.thing || '', pc);
    }
  }

  bus.on('enter', (e) => {
    const b = roomOf(e.shop);
    if (!b) return;
    registerRoom(b);
    if (b.dress || b.room.dress) registerDress(b, b.dress || b.room.dress);
  });
  bus.on('dressed', (e) => { const b = roomOf(e.shop); if (b) { registerRoom(b); registerDress(b, e.pieces); } });
  // walking out: what still flies about in the room goes (what lies on its floor stays)
  bus.on('exit', (e) => { const b = roomOf(e.shop); if (b) phys.eachTagged(tagOf(b), (i, asleep) => { if (!asleep) phys.remove(i); }); });
  // a blast or a shot from the street that reaches into a room: registered, dressed and shown (once)
  (sys.blastHooks || (sys.blastHooks = [])).push((X, Y, Z, r) => {
    for (const b of R.built) {
      if (dressed.has(b.slot.id) || X + r < b.slot.x0 || X - r > b.slot.x1 || Z + r < b.z0 || Z - r > b.z1) continue;
      registerRoom(b);
      if (dressAPI && !b.dress && !b.room.dress && R.current !== b) {
        try { const d = dressAPI.dress(b); dressAPI.show(d, true); registerDress(b, d.pieces); } catch (e) { /* the dressing is Vida's: never break the game for it */ }
      }
      if (b.dress || b.room.dress) registerDress(b, b.dress || b.room.dress);
    }
  });

  // ---- a shop with most of its things broken is wrecked: its lights flicker out
  let wreckT = 0;
  function wreckCheck() {
    for (const b of R.built) {
      const id = b.slot.id;
      if (!registered.has(id) || wrecked.has(id)) continue;
      let n = 0, gone = 0;
      for (const t of sys.targets) if (t.room === id && t.loose) { n++; if (t._launched) gone++; }
      if (n < 6 || gone < n * 0.65) continue;
      wrecked.add(id);
      for (const l of b.lights) {
        const i0 = l.intensity;
        sys.later(0.05, () => { l.intensity = i0 * 2; }); sys.later(0.12, () => { l.intensity = 0.05; });
        sys.later(0.3, () => { l.intensity = i0 * 0.6; }); sys.later(0.42, () => { l.intensity = 0; l.enabled = false; });
      }
      if (b.i0) b.i0 = b.i0.map(() => 0);   // (rooms.js eases the room lights back to these)
      bus.emit('roomWrecked', { shop: b.slot });
    }
  }

  // ---- the debris stays in the room (the share of the pool: index.js spawnPiece / spawnChunk, sys.roomCap)
  function update() {
    if ((wreckT += 1 / 60) > 0.5) { wreckT = 0; wreckCheck(); }
    const b = R.current;
    if (!b || R.phase === 'street') return;
    const w = b.room.walk || {}, x0 = Math.max(b.slot.x0, w.x0 === undefined ? b.slot.x0 : w.x0) + 3, x1 = Math.min(b.slot.x1, w.x1 === undefined ? b.slot.x1 : w.x1) - 3;
    const z0 = b.z0 + 10, z1 = b.z1 - 2;
    phys.eachTagged(tagOf(b), (i, asleep) => { if (!asleep) phys.keepIn(i, x0, x1, z0, z1); });
  }

  // ---- shots inside: the first thing of the room under the shot on screen, whatever its depth (a bottle on the
  // back shelf, a lamp under the ceiling), found along the ray mapped onto each thing's own plane
  function march(x, y, z, dx, dy, maxT) {
    const b = R.current;
    if (!b || R.phase !== 'inside') return null;
    const id = b.slot.id, s0 = engine.project(x, y, z), s1 = engine.project(x + dx * 100, y + dy * 100, z);
    let best = null;
    for (const t of sys.targets) {
      if (t.room !== id || !t.loose || t._launched) continue;
      const zt = (t.zFront + t.zBase) / 2;
      const a = engine.unproject(s0.x, s0.y, zt), c = engine.unproject(s1.x, s1.y, zt);
      const ux = (c.x - a.x) / 100, uy = (c.y - a.y) / 100;
      let t0 = 0, t1 = best ? best.t : maxT;
      if (Math.abs(ux) > 1e-9) { let p = (t.X0 - a.x) / ux, q = (t.X1 - a.x) / ux; if (p > q) [p, q] = [q, p]; t0 = Math.max(t0, p); t1 = Math.min(t1, q); } else if (a.x < t.X0 || a.x > t.X1) continue;
      if (Math.abs(uy) > 1e-9) { let p = (t.Y0 - a.y) / uy, q = (t.Y1 - a.y) / uy; if (p > q) [p, q] = [q, p]; t0 = Math.max(t0, p); t1 = Math.min(t1, q); } else if (a.y < t.Y0 || a.y > t.Y1) continue;
      if (t0 > t1) continue;
      const step = Math.max(0.4, t.texelWorld * 0.7 / Math.max(0.2, Math.hypot(ux, uy)));
      for (let st = t0; st <= t1; st += step) {
        const X = a.x + ux * st, Y = a.y + uy * st;
        if (t.solidAt(X, Y)) { best = { t: st, x: X, y: Y, z: zt, target: t }; break; }
      }
    }
    if (best) return best;
    // nothing loose on the way: the bullet ends where the shot ends (at the side wall, or its range), in the
    // nearest of the room's walls behind that point (a hole in the back wall, the counter, the shelves)
    const w = b.room.walk || {}, xa = w.x0 === undefined ? b.slot.x0 : w.x0, xb = w.x1 === undefined ? b.slot.x1 : w.x1;
    let end = maxT - 0.5;
    if (dx > 1e-6) end = Math.min(end, (xb - x) / dx); else if (dx < -1e-6) end = Math.min(end, (xa - x) / dx);
    if (!(end > 0)) return null;
    const se = engine.project(x + dx * end, y + dy * end, z);
    for (const t of sys.targets) {
      if (t.room !== id || t.loose || t.zBase < z - 10) continue;
      const zt = t.kind === 'building' ? t.zBase - 4 * t.perLevel : (t.zFront + t.zBase) / 2, p = engine.unproject(se.x, se.y, zt);
      if (!t.solidAt(p.x, p.y)) continue;
      if (!best || zt < best.z) best = { t: end, x: p.x, y: p.y, z: zt, target: t };
    }
    return best;
  }

  return { update, march, registered, wrecked, /** Vida's dress API (src/life/dress.js): dress(b), show(d, on) */ setDress(d) { dressAPI = d; } };
}
