// AZAHAR destruction - THE ROOMS: inside the shops everything breaks too, every thing on its own.
//
//   const rooms = attachRooms(destruct, game, engine);   // (game.js does it)
//   every frame: rooms.update(dt)                         // (game.js, with the destruction's update)
//   rooms.march(x, y, z, dx, dy, maxT)                    // a shot inside: the first thing of the room it meets
//
// WHAT IS REGISTERED, one room at a time (never at load: the rooms stand behind the facades):
//   - when the player walks in ('enter' on the game bus): the room's own slabs (rooms.js buildRoom, layers
//     'room:<shop>:<zRel>'): its cards - walls, floor, ceiling, counters ('sala-<material>-<card>': the building
//     kind, they hole and crumble like a facade) - and the loose things of the kit ('sala-<material>-<thing>' with
//     piece.loose, src/art/city/interiors.js), each one a body of its own;
//   - when Vida dresses it ('dressed': src/life/dress.js): every piece of its dressing, a body of its own (the
//     sprites of one piece - a TV and its picture, a clock and its hands - share one life). An animated piece is
//     stopped (piece.stop()) at its first hit and never prepared in idle time before.
//   A loose thing is told by where it comes from, not by its name: the walls of a room are named by their material
//   too ('sala-madera-pared-...').
// HOW THEY BREAK (index.js hitLoose): a hit knocks the thing off whole - bottles fly off the shelf and burst on the
// floor, plates break where they land, stools tip over, boxes spill what they held; screens crack and spark (a
// blast throws them); lamps swing on their cable and fall at the next hit, their light with them.
// THE ROOM KEEPS ITS DEBRIS: the bodies inside bounce off its side walls and its front (they do not fly into the
// next shop or out onto the street), and the room has a pool of its own (ROOM_BODIES, added to the street's): past
// it the oldest sleepers of the room go.


// the materials of the loose things (Vida's and the kit's names) -> the destruction's
const LOOSE_MAT = { vidrio: 'cristal', ceramica: 'ceramica', madera: 'madera', metal: 'metal', plastico: 'plastico', papel: 'tela', tela: 'tela', pantalla: 'pantalla' };
// the landing speed (world px / s) they break at: glass and china off a shelf, a TV or a box thrown down
const BREAKS_AT = { cristal: 70, ceramica: 80, pantalla: 170, madera: 260 };
const SWINGS = /fluorescente|bombilla|lampara|farol|colgante|ventilador|foco|lampion|plafon/;
const BOXES = /caja|carton|bolsa|paquete|cesta|cajon|saco/;
const SPINS = /taburete|silla|banqueta|mesa/;
export const ROOM_BODIES = 260;

/**
 * @param {Object} destruct  createDestruct(...)
 * @param {Object} game      createGame(...) (game.rooms, game.bus)
 * @param {Object} engine
 * @returns {{update(dt: number): void, march: Function, registered: Set<string>}|null}
 */
export function attachRooms(destruct, game, engine) {
  const R = game.rooms, bus = game.bus, sys = destruct._sys, phys = sys.phys;
  if (!R || !R.built || !bus) return null;
  const registered = new Set(), dressed = new Set();
  const roomOf = (shop) => R.built.find((b) => b.slot === shop || (shop && b.slot.id === shop.id)) || null;

  /** Register one loose thing (its sprites share a life); returns its targets. */
  function registerLoose(b, sprites, name, material, thing, piece) {
    const mat = LOOSE_MAT[material] || 'plastico';
    const reg = destruct.register(sprites.length > 1 ? { sprites, lights: [] } : sprites[0], { pieceName: name, kind: 'prop', material: mat });
    const ts = (Array.isArray(reg) ? reg : [reg]).filter(Boolean);
    const loose = { material: mat, thing, brk: BREAKS_AT[mat] || 0, screen: mat === 'pantalla', swing: SWINGS.test(thing), box: BOXES.test(thing),
      spin: SPINS.test(thing) ? 1.6 : 1 };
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
      t.loose = loose; t.room = b.slot.id;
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
      if (p && p.loose) {
        const parts = name.split('-');
        registerLoose(b, [s], name, p.loose.material || parts[1], parts.slice(2).join('-'), null);
      } else {
        const t = destruct.register(s, { pieceName: name });
        if (t) t.room = b.slot.id;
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

  // ---- the debris stays in the room, and the room has its own share of the pool
  let tidy = 0;
  function update(dt) {
    const b = R.current;
    if (!b || R.phase === 'street') return;
    const w = b.room.walk || {}, x0 = Math.max(b.slot.x0, w.x0 === undefined ? b.slot.x0 : w.x0) + 3, x1 = Math.min(b.slot.x1, w.x1 === undefined ? b.slot.x1 : w.x1) - 3;
    const z0 = b.z0 + 10, z1 = b.z1 - 2;
    tidy += dt;
    const count = tidy > 0.5;
    const mine = count ? [] : null;
    for (let i = 0; i < phys.max; i++) {
      const q = phys.pos(i);
      if (!q || q.z < b.z0 + 6 || q.x < b.slot.x0 - 60 || q.x > b.slot.x1 + 60) continue;
      phys.keepIn(i, x0, x1, z0, z1);
      if (mine) mine.push(i);
    }
    if (!count) return;
    tidy = 0;
    if (mine.length > ROOM_BODIES) {
      const old = mine.map((i) => phys.body(i)).map((q, k) => [q && q.asleep ? q.slept : 1e9, mine[k]]).sort((p, q) => p[0] - q[0]);
      for (let k = 0; k < mine.length - ROOM_BODIES && old[k][0] < 1e9; k++) phys.remove(old[k][1]);
    }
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
    return best;
  }

  return { update, march, registered };
}
