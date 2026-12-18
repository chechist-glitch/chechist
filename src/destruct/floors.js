// AZAHAR destruction - THE UPPER STOREYS: behind every storey of the street's facades (plinths and tower shafts)
// there is a room and the structure of the building - the two leaves of the wall, the columns, the beams, the edge of
// the floor slab with its rebar, the pipes, the ducts, the cables (the city kit: floors.js, structure.js). They are
// placed the first time a blast or a shot reaches into that storey (sys.blastHooks) - a hole in a facade always
// opens onto something - and every piece is registered as a target of its own material:
//   muro (the leaves)         building: they break brick by brick along their joint map, like the skin
//   forjado                   concrete (the slab edge crumbles), ferralla: loose steel rods that fall
//   pilar, viga, tubo, conducto, ascensor   steel fixed in the structure (held where they touch: they bend, hang)
//   cable                     cables that droop and swing
//   the room's cards          building (its furniture is painted on them): the room, its corridor, the room behind;
//                             the last layer ('estructura-muro-carga', the core, the party walls) is nearly
//                             indestructible (materials.js tough) - whatever is blown away, the scene behind never
//                             shows through a storey (old art without names: its deepest card is left alone)
//   its loose things          (sprite.kitLoose) a body each, as in the shops: bottles burst, screens crack ...
// A STOREY HOLDS ON ITS COLUMNS: when every column under a storey (floor.supports: the columns of the storey below)
// has been broken, that storey comes down - its stretch of facade torn into big slabs that fall together, its room
// and structure with it, a cloud of dust, the camera shaken - and so does every storey above it, one after the other.
// What is not under a broken column stays standing, and so does what is more than CASCADE storeys above the first to
// go (held by its core and its neighbours: the gap shows, the tower hangs over it).
//
//   const floors = attachFloors(destruct, engine, market);   // market = buildMarket()'s info (floors, placeFloorRoom)
//   for (const p of floors.warm()) ...                       // at load: paints every storey's pieces (cached by the kit)
// Budget: a storey placed with its pieces cached costs 1-3 ms; at most BUILDS_PER_BLAST at once (the rest a frame
// later); unwarmed pieces cost 20-140 ms each (that is why warm() runs behind the loading screen). The tall facade
// slabs of a building whose storeys were opened are prepared a little every frame (PREP_MS), and a falling storey
// waits for its slabs to be ready before it tears them (never a whole tower slab built in one frame). A falling
// storey throws its columns, beams, slab edge and cards as bodies; its small parts (pipes, cables, rods, ducts) go
// in its dust (the pool of bodies is the street's too).

import { makeFloorRoom } from '../art/city/floors.js';
import { makeFloorStructure } from '../art/city/structure.js';
import { FILL, looseOf } from './rooms.js';

const BUILDS_PER_BLAST = 6, PREP_MS = 2.5, CASCADE = 7;   // at most CASCADE storeys come down in one go: the rest stands on its core
const HEAVY = /pilar|viga|forjado|muro|^sala/;   // what of a falling storey falls as a body (the rest goes in its dust)
// the parts of the structure: how they are registered
const PART = {
  muro: { kind: 'building' },
  forjado: { kind: 'building', material: 'hormigon' },
  ferralla: { kind: 'prop', material: 'metal' },
  malla: { kind: 'fixture', material: 'metal' },
  pilar: { kind: 'fixture', material: 'metal' },
  viga: { kind: 'fixture', material: 'metal' },
  tubo: { kind: 'fixture', material: 'metal' },
  conducto: { kind: 'fixture', material: 'chapa' },
  cable: { kind: 'cable', material: 'cable' },
  bandeja: { kind: 'fixture', material: 'metal' },
  caja: { kind: 'fixture', material: 'metal' },
  ascensor: { kind: 'fixture' },
  nucleo: { kind: 'building', material: 'hormigon' },        // (tough by its name: materials.js - it stays standing)
  medianera: { kind: 'building' },
  escalera: { kind: 'fixture' },
};

/**
 * @param {Object} destruct  createDestruct(...)
 * @param {Object} engine
 * @param {{floors: Object[], placeFloorRoom: Function}} market
 */
export function attachFloors(destruct, engine, market) {
  const sys = destruct._sys, F = market && market.floors, place = market && market.placeFloorRoom;
  if (!F || !F.length || !place) return null;
  const fx = sys.fx, rnd = sys.rnd;
  const built = new Map();            // floor id -> { f, r, targets, pillars: [targets] }
  const byId = new Map(F.map((f) => [f.id, f]));
  const pillarT = new Map();          // pillar id -> its target
  const queue = [], prep = [], drops = [], fallenP = new Set();
  let checkAt = -1, time = 0;
  /** the facade slabs over a storey (not its own pieces) */
  const facadeOf = (f) => {
    const zf = f.zFacade === undefined ? 38.4 : f.zFacade;
    return destruct.targets.filter((t) => !t._launched && t.kind === 'building' && !t.floor && t.X1 >= f.x0 && t.X0 <= f.x1 && t.Y1 >= f.y0 && t.Y0 <= f.y1 && t.zFront <= zf + 40);
  };

  /** place one storey and register its pieces */
  function build(f) {
    if (built.has(f.id)) return built.get(f.id);
    const r = place(engine, f, { light: false });
    const rec = { f, r, targets: [], fallen: false };
    built.set(f.id, rec);
    // the facade slabs of its building (the tall tower slabs too): prepared a little every frame from now on
    for (const t of facadeOf({ ...f, y0: -1e9, y1: 1e9 })) if (!t.ready && !prep.includes(t)) prep.push(t);
    // the room's cards (the deepest is its back wall: left as it is)
    let back = -Infinity;
    for (const s of r.sprites) back = Math.max(back, s.dz || 0);
    const named = r.sprites.some((s) => s.kitPiece);
    for (const s of r.sprites) {
      const name = s.kitPiece || 'sala-' + f.kind;
      if (FILL.test(name) || (!named && (s.dz || 0) >= back - 0.5)) continue;
      if (s.kitLoose) {
        const parts = name.split('-'), loose = looseOf(s.kitLoose.material || parts[1], parts.slice(2).join('-'));
        const t = destruct.register(s, { pieceName: name, kind: 'prop', material: loose.material });
        if (t) { t.floor = f.id; t.loose = loose; rec.targets.push(t); }
        continue;
      }
      const t = destruct.register(s, { pieceName: name });
      if (t) { t.floor = f.id; rec.targets.push(t); }
    }
    // the structure, part by part
    const st = r.structure;
    if (st) st.sprites.forEach((s, i) => {
      const part = st.parts[i] || {}, how = PART[part.kind] || {};
      const name = s.kitPiece || 'estructura-' + (part.kind || 'pieza');
      const t = destruct.register(s, { pieceName: name, kind: /^estructura-(muro-carga|nucleo|medianera)/.test(name) ? 'building' : how.kind, material: how.material });
      if (!t) return;
      t.floor = f.id;
      rec.targets.push(t);
      if (part.kind === 'pilar' && part.id) { t.pillar = part.id; pillarT.set(part.id, t); }
    });
    return rec;
  }

  /** the storeys a blast at (X, Y, Z) of radius R reaches into */
  function hook(X, Y, Z, R) {
    let n = 0;
    for (const f of F) {
      if (built.has(f.id) || X + R < f.x0 || X - R > f.x1 || Y + R < f.y0 || Y - R > f.y1) continue;
      const zf = f.zFacade === undefined ? 38.4 : f.zFacade;
      if (Z > zf + (f.depth || 150) + R || Z < zf - R - 60) continue;
      if (n++ < BUILDS_PER_BLAST) build(f); else if (!queue.includes(f)) queue.push(f);
    }
    // whether a storey lost the last of its columns: looked at a little later (the blast's cells are taken by then)
    if (pillarT.size) checkAt = time + 0.35;
  }
  (sys.blastHooks || (sys.blastHooks = [])).push(hook);

  // ---- a storey holds on its columns
  const broken = (id) => {
    if (id.startsWith('cimiento')) return false;
    const t = pillarT.get(id);
    if (!t || !t.ready || !t.nc) return false;
    let alive = 0;
    for (let c = 0; c < t.nc; c++) if (t.cAlive[c]) alive++;
    return t._launched || alive < t.nc * 0.4;
  };
  function check() {
    for (const f of F) {
      if (!f.supports || !f.supports.length || (built.get(f.id) || {}).fallen) continue;
      if (f.supports.every(broken)) collapse(f, 0);
    }
  }
  const gone = (id) => fallenP.has(id) || broken(id);
  /** a storey comes down (and the storeys above it, one after the other) */
  function collapse(f, delay, depth = 0) {
    const rec = built.get(f.id) || build(f);
    if (rec.fallen) return;
    rec.fallen = true;
    const go = () => {
      const zf = f.zFacade === undefined ? 38.4 : f.zFacade;
      // its stretch of facade: the cells inside the storey's box, torn off in big slabs (the slabs not ready yet
      // tear when they are: update)
      for (const t of facadeOf(f)) {
        if (t.ready) destruct.dropRegion(t, f.x0, f.y0, f.x1, f.y1, [(rnd() - 0.5) * 40, -20, -30 * rnd()]);
        else { drops.push({ t, f }); if (!prep.includes(t)) prep.unshift(t); }
      }
      // its room and structure: the heavy parts fall as bodies, the small ones go in the dust; its floor goes
      for (const t of rec.targets) {
        if (t._launched || (t.rule && t.rule.tough)) continue;   // (the core and the party walls stay standing)
        if (HEAVY.test(t.name)) destruct.launch(t, [(rnd() - 0.5) * 60, -10 - 30 * rnd(), -20 * rnd()], { rubble: true });
        else { t._launched = true; t.sprite.visible = false; }
      }
      for (const g of rec.r.grounds || []) g.visible = false;
      for (const p of f.pillars || []) fallenP.add(p.id);
      const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2;
      fx.dust(cx, cy, zf - 4, 26, [0.2, 0.19, 0.18], 48, (f.x1 - f.x0) * 0.8);
      fx.dust(cx, f.y0, zf - 8, 18, [0.17, 0.16, 0.15], 60, (f.x1 - f.x0));
      if (sys.smoke) sys.smoke.emit({ x: cx, y: cy, z: zf - 6, r: (f.x1 - f.x0) * 0.4, soot: 3, heat: 2, up: 30, push: 40, dur: 1.2 });
      sys.emitShake && sys.emitShake(Math.min(1, 0.5 + (f.x1 - f.x0) / 600));
      if (sys.onCollapse) sys.onCollapse(cx, cy, zf, f.x1 - f.x0);   // (the sound)
      // the storeys above that lost the last of what held them (a storey on two halves stands while one is left)
      for (const g of F) if (g.supports && g.supports.length && !(built.get(g.id) || {}).fallen && g.supports.some((id) => fallenP.has(id)) && g.supports.every(gone) && depth + 1 < CASCADE) collapse(g, 0.28, depth + 1);
    };
    if (delay) sys.later(delay, go); else go();
  }

  function update(dt) {
    time += dt;
    for (let k = 0; k < 2 && queue.length; k++) build(queue.shift());
    // the facade slabs to come: a little of one every frame; a waiting drop tears its slab once it is ready
    if (prep.length) {
      const t = prep[0];
      if (t._launched || t.ready || t.prepareSome(PREP_MS)) prep.shift();
    }
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      if (d.t._launched) { drops.splice(i, 1); continue; }
      if (!d.t.ready) continue;
      destruct.dropRegion(d.t, d.f.x0, d.f.y0, d.f.x1, d.f.y1, [(rnd() - 0.5) * 40, -20, -30 * rnd()]);
      drops.splice(i, 1);
      break;
    }
    if (checkAt >= 0 && time >= checkAt) { checkAt = -1; check(); }
  }

  /** at load: paint the pieces of every storey (the kit caches them by kind and size); yields 0..1 */
  function* warm() {
    for (let i = 0; i < F.length; i++) {
      const f = F[i];
      makeFloorRoom(f.kind, f, f.seed || 1);
      makeFloorStructure(f, {});
      yield (i + 1) / F.length;
    }
  }

  return { warm, update, build, collapse, built, floors: F, get count() { return built.size; } };
}
