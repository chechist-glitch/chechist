// AZAHAR dev - FLOOR ROOMS SCENE: the front buildings of the street with their facades taken off and the room of
// every storey built by force (floors.js: floorSlots + placeFloorRoom, the same calls as buildMarket). Shows what
// a blown-open tower holds and what all its rooms cost at once.
// URL: towers=b1,b3,b5 (ids below), peel=1 (layers peeled off in depth, room after room), light=1 (the one small light of every room), struct=0 (rooms without the
// structure inside the walls), cut=1 (the wall of every storey cut in steps: room, room-side finish, structure,
// inner leaf, skin, from left to right), plus the engine_entry parameters.
// The log prints the storeys, the kinds and the cost.

import { makeBuilding, GROUND_H, FLOOR_H } from '../art/city/buildings.js';
import { makeShaft } from '../art/city/towers.js';
import { floorSlots, placeFloorRoom } from '../art/city/floors.js';
import { linkSupports, makeFoundation, makeWallLeaf, WALL_DZ } from '../art/city/structure.js';
import { placePiece } from '../art/city/core.js';
import { makeStreetGround } from '../art/city/ground.js';
import { LAYER_Z, P } from '../world/layout.js';

// as in src/world/market.js (FRONT and FLOOR_KINDS_OF)
const DEFS = {
  b1: { seed: 519, style: 'tile', w: 336, floors: 5, tower: { x0: 30, x1: 318, floors: 26, dz: 10, styles: ['tile', 'curtain', 'panel'] },
    kinds: { first: ['capsulas'], base: ['hotel', 'capsulas'], tower: ['hotel', 'hotel', 'capsulas', 'escalera'] } },
  b2: { seed: 536, style: 'workshop', w: 281, floors: 3, tower: { x0: 16, x1: 236, floors: 14, dz: 16, styles: ['panel', 'loggia'] },
    kinds: { first: ['taller'], base: ['taller', 'almacen'], tower: ['taller', 'servidores', 'almacen', 'oficina'] } },
  b3: { seed: 587, style: 'galeria', w: 362, floors: 5, tower: { x0: 44, x1: 352, floors: 22, dz: 12, styles: ['ribbon', 'tile', 'curtain'] },
    kinds: { first: ['consulta', 'cocina'], base: ['consulta', 'vivienda'], tower: ['consulta', 'consulta', 'vivienda', 'oficina'] } },
  b4: { seed: 452, style: 'plaster', w: 320, floors: 3, tower: { x0: 50, x1: 286, floors: 16, dz: 14, styles: ['curtain', 'panel'] },
    kinds: { first: ['karaoke'], base: ['karaoke', 'almacen'], tower: ['karaoke', 'vivienda', 'abarrotada', 'karaoke'] } },
  b5: { seed: 570, style: 'glass', w: 300, floors: 5, tower: { x0: 22, x1: 280, floors: 22, dz: 10, styles: ['panel', 'loggia', 'ribbon'] },
    kinds: { first: ['gimnasio'], base: ['oficina', 'gimnasio'], tower: ['oficina', 'servidores', 'gimnasio', 'oficina'] } },
  b6: { seed: 888, style: 'tenement', w: 440, floors: 4, tower: { x0: 70, x1: 400, floors: 16, dz: 12, styles: ['tile', 'panel'] },
    kinds: { first: ['almacen'], base: ['karaoke', 'vivienda'], tower: ['vivienda', 'abarrotada', 'gimnasio', 'vivienda'] } },
};

export function buildFloorsScene(engine) {
  const scene = engine.scene;
  const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '');
  const ids = (params.get('towers') || 'b1,b3,b5').split(',').filter((id) => DEFS[id]);
  const light = params.get('light') === '1', structure = params.get('struct') !== '0', cut = params.get('cut') === '1';
  const WALL_OF = { tenement: ['panel', 'ladrillo'], tile: ['azulejo', 'bloque'], workshop: ['chapa', 'bloque'], galeria: ['azulejo', 'ladrillo'],
    plaster: ['enfoscado', 'ladrillo'], glass: ['vidrio', 'panel'], panel: ['panel', 'bloque'], loggia: ['panel', 'bloque'], ribbon: ['vidrio', 'panel'], curtain: ['vidrio', 'panel'] };
  const wallOf = (style) => { const [skin, inner] = WALL_OF[style] || ['panel', 'bloque']; return { skin, inner }; };
  scene.ambient.sky = [0.06, 0.07, 0.12];
  scene.ambient.ground = [0.025, 0.022, 0.034];
  engine.post.exposure = 1.0;
  const facade = scene.addLayer({ name: 'facade', z: LAYER_Z.facade });
  const pF = P(LAYER_Z.facade);
  const all = [];
  let u = 0, top = 0;
  const t0 = performance.now();
  for (const id of ids) {
    const d = DEFS[id];
    const b = makeBuilding(d.seed, { style: d.style, w: d.w, floors: d.floors, roof: false, billboard: false });
    const t = d.tower;
    const sh = makeShaft(d.seed + 3, { w: t.x1 - t.x0, floors: t.floors, styles: t.styles, gap: 0.55, lit: 0.6 });
    const y0 = b.h - 8, K = d.kinds;
    all.push(...floorSlots({ id: id + '-base', building: id, x0: u / pF, x1: (u + b.w) / pF, y: GROUND_H / pF, floorH: FLOOR_H / pF, floors: b.info.floors - 1,
      zFacade: LAYER_Z.facade, depth: 150, kinds: (f, r) => K.first[f - 1] || r.pick(K.base), wall: wallOf(d.style) }));
    let next = b.info.floors;
    sh.info.segments.forEach((s, i) => {
      all.push(...floorSlots({ id: id + '-t' + i, building: id, x0: (u + t.x0 + s.x0) / pF, x1: (u + t.x0 + s.x1) / pF, y: (y0 + s.y0) / pF,
        floorH: sh.info.floorH / pF, floors: s.floors, zFacade: LAYER_Z.facade + t.dz + s.dz, depth: 140, firstFloor: next, kinds: K.tower, wall: wallOf(s.style) }));
      next += s.floors;
    });
    top = Math.max(top, (y0 + sh.info.h) / pF);
    placePiece(facade, makeFoundation(id, b.w), u, 0, { dz: 3, lights: false });
    u += b.w + 60;
  }
  linkSupports(all);
  const tDesc = performance.now();
  // peel=1: layers peeled off in depth, room after room: the whole room / without its own cards (the corridor shows)
  // / without the corridor too (the room behind) / only the last layer (the bearing wall, the core)
  const peel = params.get('peel') === '1';
  const keep = (k) => (L) => { const n = L.piece.name || ''; if (k === 0) return true; if (/^estructura-/.test(n)) return true; if (k === 3) return false; if (/-trasera-/.test(n)) return true; if (k === 2) return false; return /-pasillo-/.test(n); };
  const built = all.map((f, i) => placeFloorRoom(engine, f, { layer: facade, light, structure, walls: !cut, filter: peel ? keep(i % 4) : undefined }));
  if (cut) {
    // the wall in steps: the finish from 1/4 of the storey, the inner leaf from 1/2, the skin from 3/4
    for (const f of all) {
      const W = Math.round(f.x1 - f.x0), H = Math.round(f.y1 - f.y0);
      const skin = f.wall.skin === 'enfoscado' ? 'yeso' : f.wall.skin || 'panel';
      for (const [kind, from, dz] of [[f.wall.finish, 0.25, WALL_DZ.yeso], [f.wall.inner, 0.5, WALL_DZ.bloque], [skin, 0.75, 0]]) {
        const x0 = Math.round(f.x0 + W * from), w = Math.round(f.x0 + W) - x0;
        placePiece(facade, makeWallLeaf(kind, w, H, 0), x0 * pF, f.y0 * pF, { dz: f.zFacade - facade.z + dz, scale: pF, lights: false });
      }
    }
  }
  const tBuild = performance.now();
  const kinds = {};
  for (const f of all) kinds[f.kind] = (kinds[f.kind] || 0) + 1;
  const textures = new Set(built.flatMap((r) => r.pieces.map((p) => p.sprite || p)));
  console.log(`[floors] ${all.length} storeys (${ids.join(', ')}), ${textures.size} distinct cards, describe ${(tDesc - t0).toFixed(0)} ms, build ${(tBuild - tDesc).toFixed(0)} ms (${((tBuild - tDesc) / all.length).toFixed(1)} ms per room)`);
  console.log('[floors] kinds ' + JSON.stringify(kinds) + ', structure sprites ' + built.reduce((a, r) => a + (r.structure ? r.structure.sprites.length : 0), 0));
  const W = u / pF;
  const ground = makeStreetGround(5, { w: 2048 });
  scene.addGround({ x0: -800, x1: W + 800, z0: -16, z1: LAYER_Z.facade, tex: ground.sidewalk.sprite, tileW: 2048, tileD: 64, gloss: 0.9, puddles: 0.5, seed: 2 });
  scene.addGround({ x0: -800, x1: W + 800, z0: -640, z1: -16, y: -6, tex: ground.road.sprite, tileW: 2048, tileD: 128, gloss: 0.95, puddles: 0.6, seed: 6 });
  scene.addLight({ x: W / 2, y: top * 0.6, z: -500, color: [0.35, 0.45, 0.9], intensity: 0.35, radius: 9000, size: 30, castShadow: false });
  scene.fog.density = 0.0006;
  return { floors: all, top, width: W };
}
