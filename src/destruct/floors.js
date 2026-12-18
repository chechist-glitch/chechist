// AZAHAR destruction - THE UPPER STOREYS: behind every storey of the street's facades (plinths and tower shafts)
// there is a room and the structure of the building - the two leaves of the wall, the columns, the beams, the edge of
// the floor slab with its rebar, the pipes, the ducts, the cables (the city kit: floors.js, structure.js). They are
// placed the first time a blast or a shot reaches into that storey (sys.blastHooks) - a hole in a facade always
// opens onto something - and every piece is registered as a target of its own material:
//   muro (the leaves)         building: they break brick by brick along their joint map, like the skin
//   forjado                   concrete (the slab edge crumbles), ferralla: loose steel rods that fall
//   pilar, viga, tubo, conducto, ascensor   steel fixed in the structure (held where they touch: they bend, hang)
//   cable                     cables that droop and swing
//   the room's cards          building (its furniture is painted on them); the BACK wall of the room is never
//                             registered: whatever is blown away, the scene behind never shows through a storey
// A STOREY HOLDS ON ITS COLUMNS: when every column under a storey (floor.supports: the columns of the storey below)
// has been broken, that storey comes down - its stretch of facade torn into big slabs that fall together, its room
// and structure with it, a cloud of dust, the camera shaken - and so does every storey above it, one after the other.
// What is not under a broken column stays standing.
//
//   const floors = attachFloors(destruct, engine, market);   // market = buildMarket()'s info (floors, placeFloorRoom)
//   for (const p of floors.warm()) ...                       // at load: paints every storey's pieces (cached by the kit)
// Budget: a storey placed with its pieces cached costs 1-3 ms; at most BUILDS_PER_BLAST at once (the rest a frame
// later); unwarmed pieces cost 20-140 ms each (that is why warm() runs behind the loading screen).

import { makeFloorRoom } from '../art/city/floors.js';
import { makeFloorStructure } from '../art/city/structure.js';

const BUILDS_PER_BLAST = 6;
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
  const queue = [];
  let checkAt = -1, time = 0;

  /** place one storey and register its pieces */
  function build(f) {
    if (built.has(f.id)) return built.get(f.id);
    const r = place(engine, f, { light: false });
    const rec = { f, r, targets: [], fallen: false };
    built.set(f.id, rec);
    // the room's cards (the deepest is its back wall: left as it is)
    let back = -Infinity;
    for (const s of r.sprites) back = Math.max(back, s.dz || 0);
    for (const s of r.sprites) {
      if ((s.dz || 0) >= back - 0.5) continue;
      const t = destruct.register(s, { pieceName: 'sala-' + f.kind });
      if (t) { t.floor = f.id; rec.targets.push(t); }
    }
    // the structure, part by part
    const st = r.structure;
    if (st) st.sprites.forEach((s, i) => {
      const part = st.parts[i] || {}, how = PART[part.kind] || {};
      const t = destruct.register(s, { pieceName: 'estructura-' + (part.kind || 'pieza'), kind: how.kind, material: how.material });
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
  /** a storey comes down (and the storeys above it, one after the other) */
  function collapse(f, delay) {
    const rec = built.get(f.id) || build(f);
    if (rec.fallen) return;
    rec.fallen = true;
    const go = () => {
      const zf = f.zFacade === undefined ? 38.4 : f.zFacade;
      // its stretch of facade: the cells inside the storey's box, torn off in big slabs
      for (const t of destruct.targets) {
        if (t._launched || t.kind !== 'building' || t.floor || t.X1 < f.x0 || t.X0 > f.x1 || t.Y1 < f.y0 || t.Y0 > f.y1 || t.zFront > zf + 40) continue;
        destruct.dropRegion(t, f.x0, f.y0, f.x1, f.y1, [(rnd() - 0.5) * 40, -20, -30 * rnd()]);
      }
      // its room and structure
      for (const t of rec.targets) if (!t._launched) destruct.launch(t, [(rnd() - 0.5) * 60, -10 - 30 * rnd(), -20 * rnd()]);
      const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2;
      fx.dust(cx, cy, zf - 4, 26, [0.2, 0.19, 0.18], 48, (f.x1 - f.x0) * 0.8);
      fx.dust(cx, f.y0, zf - 8, 18, [0.17, 0.16, 0.15], 60, (f.x1 - f.x0));
      if (sys.smoke) sys.smoke.emit({ x: cx, y: cy, z: zf - 6, r: (f.x1 - f.x0) * 0.4, soot: 3, heat: 2, up: 30, push: 40, dur: 1.2 });
      sys.emitShake && sys.emitShake(Math.min(1, 0.5 + (f.x1 - f.x0) / 600));
      // the storeys above lose what held them
      for (const g of F) if (g.supports && g.supports.some((id) => rec.f.pillars && rec.f.pillars.some((p) => p.id === id))) collapse(g, 0.28);
    };
    if (delay) sys.later(delay, go); else go();
  }

  function update(dt) {
    time += dt;
    for (let k = 0; k < 2 && queue.length; k++) build(queue.shift());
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
