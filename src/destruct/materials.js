// AZAHAR destruction - MATERIALS: what every texel of the city is made of and how it breaks.
//
// A material is plain data (see MATERIALS below). The destruction system never asks the city kit for a material:
// it reads it off the pixels the kit already paints, so the kit stays untouched:
//   1. the GLOSS channel (normal.B) - every material ramp of the kit is painted with its own GLOSS value
//      (src/art/palette.js: brick 0.1, plaster 0.08, glass 0.92, wood 0.28 ...), so the nearest GLOSS entry
//      names the material of an ordinary texel;
//   2. the PIECE NAME (piece.name of the kit, e.g. 'edificio-tenement', 'neon', 'bombonas', 'coche-...') overrides
//      or remaps that guess: signs glow -> neon / screens, the paint of a car is sheet metal, a cable is a cable;
//   3. a target may force one material for all its texels (register(sprite, { material: 'tela' })).
// If a piece ever needs an explicit material, the kit may add piece.material (one string) - an additive field this
// module already honours (classifyTexel's `forced`).
//
// UNITS. strength = damage needed to tear one cell off (a grenade carries energy 100 at its centre); bond = how
// much of a blast the joints between two cells take before they let go (fraction of strength); density in g/cm3
// (only ratios matter: heavier pieces fly slower); restitution / friction are the bounce and the slide of loose
// pieces; thick = height in texels of a loose piece (its pixel volume: thick + 1 slices).

import { GLOSS } from '../art/palette.js';

/**
 * @typedef {Object} Material
 * @property {number} id
 * @property {string} name
 * @property {string} label     Spanish name
 * @property {number} density   g/cm3
 * @property {number} strength  damage that tears a cell off
 * @property {number} bond      joint strength, fraction of strength (low = cells let go of each other easily)
 * @property {number} restitution  bounce 0..1
 * @property {number} friction  0..1 (fraction of the sliding speed lost per bounce)
 * @property {number} drag      air drag of loose pieces, 1/s (cloth and leaves float)
 * @property {number[]} dust    linear RGB of its dust / smoke puffs (null = none)
 * @property {number} dustAmount  dust puffs per destroyed cell (0..3)
 * @property {number[]|null} spark  linear HDR RGB of its sparks (null = none)
 * @property {boolean} burns    catches fire
 * @property {number[]} core    sRGB of the broken inside (cavities left in the wall)
 * @property {string} pattern   how a sheet of it is cut into cells: 'brick' | 'grid' | 'voronoi' | 'splinter' | 'strips'
 * @property {number[]} cell    pattern size in texels [w, h] (voronoi: [spacing, spacing])
 * @property {number} thick     height in texels of a loose piece
 * @property {'crumble'|'shatter'|'bend'|'splinter'|'pop'|'tear'|'whip'} fracture  how it reacts (see FRACTURE)
 * @property {number} clump   most cells torn off together as one piece (a lump of concrete, a single brick, one splinter)
 */

/** How each fracture mode behaves (read by target.js / index.js). */
export const FRACTURE = {
  crumble: 'cells break off, the core shows in the crater, lots of dust',
  shatter: 'one hit cracks the whole pane: every connected cell of it falls as shards that bounce and slide',
  bend: 'below its strength it dents (the texels sink and darken) and throws sparks; above it, plates tear off',
  splinter: 'thin splinters along the grain, a little dust, can catch fire',
  pop: 'the tube bursts with a spark and a flash, the whole sign goes dark, glass shards fall',
  tear: 'rips in vertical slits, the rest keeps hanging from the top',
  whip: 'snaps; the free ends lash about and spark',
};

const D = (r, g, b) => [r, g, b];

/** The materials, by name. */
export const MATERIALS = {};
/** The materials, by id (Uint8 in the material maps). */
export const MATERIAL_LIST = [];

function def(name, o) {
  const m = { id: MATERIAL_LIST.length, name, ...o };
  MATERIALS[name] = m;
  MATERIAL_LIST.push(m);
  return m;
}

// id 0: nothing (transparent texels never get a material, but keep 0 free)
def('none', { label: 'nada', density: 0, strength: 1e9, bond: 1, restitution: 0, friction: 1, drag: 0, dust: null, dustAmount: 0, spark: null,
  burns: false, core: [0, 0, 0], pattern: 'grid', cell: [4, 4], thick: 0, fracture: 'crumble' });
def('ladrillo', { label: 'ladrillo', density: 1.9, strength: 40, bond: 0.55, restitution: 0.22, friction: 0.65, drag: 0.05,
  dust: D(0.20, 0.10, 0.07), dustAmount: 1.2, spark: null, burns: false, core: [74, 40, 34], pattern: 'brick', cell: [8, 3], thick: 2, fracture: 'crumble' });
def('hormigon', { label: 'hormigón', density: 2.4, strength: 60, bond: 0.75, restitution: 0.18, friction: 0.7, drag: 0.05,
  dust: D(0.16, 0.16, 0.16), dustAmount: 2.0, spark: null, burns: false, core: [70, 70, 72], pattern: 'grid', cell: [6, 6], thick: 3, fracture: 'crumble' });
def('yeso', { label: 'yeso', density: 1.1, strength: 15, bond: 0.35, restitution: 0.1, friction: 0.8, drag: 0.1,
  dust: D(0.30, 0.29, 0.27), dustAmount: 2.6, spark: null, burns: false, core: [96, 90, 82], pattern: 'grid', cell: [5, 5], thick: 1, fracture: 'crumble' });
def('azulejo', { label: 'azulejo', density: 2.0, strength: 22, bond: 0.3, restitution: 0.35, friction: 0.3, drag: 0.05,
  dust: D(0.22, 0.21, 0.2), dustAmount: 0.6, spark: null, burns: false, core: [110, 100, 88], pattern: 'grid', cell: [5, 5], thick: 1, fracture: 'crumble' });
def('cristal', { label: 'cristal', density: 2.5, strength: 4, bond: 0.1, restitution: 0.45, friction: 0.04, drag: 0.05,
  dust: null, dustAmount: 0, spark: D(1.6, 1.8, 2.0), burns: false, core: [0, 0, 0], pattern: 'grid', cell: [4, 4], thick: 0, fracture: 'shatter' });
def('metal', { label: 'metal', density: 7.8, strength: 110, bond: 1.0, restitution: 0.35, friction: 0.4, drag: 0.03,
  dust: null, dustAmount: 0, spark: D(4.0, 2.2, 0.7), burns: false, core: [40, 40, 44], pattern: 'grid', cell: [6, 6], thick: 1, fracture: 'bend' });
def('chapa', { label: 'chapa', density: 7.8, strength: 55, bond: 0.9, restitution: 0.3, friction: 0.4, drag: 0.15,
  dust: null, dustAmount: 0, spark: D(4.0, 2.0, 0.6), burns: false, core: [36, 36, 40], pattern: 'grid', cell: [6, 6], thick: 0, fracture: 'bend' });
def('madera', { label: 'madera', density: 0.7, strength: 25, bond: 0.5, restitution: 0.3, friction: 0.6, drag: 0.1,
  dust: D(0.14, 0.09, 0.05), dustAmount: 0.5, spark: null, burns: true, core: [92, 64, 38], pattern: 'splinter', cell: [2, 8], thick: 1, fracture: 'splinter' });
def('plastico', { label: 'plástico', density: 1.0, strength: 20, bond: 0.6, restitution: 0.55, friction: 0.5, drag: 0.2,
  dust: null, dustAmount: 0, spark: null, burns: true, core: [50, 50, 54], pattern: 'grid', cell: [5, 5], thick: 1, fracture: 'crumble' });
def('tela', { label: 'tela / toldo', density: 0.3, strength: 6, bond: 0.3, restitution: 0.05, friction: 0.9, drag: 2.2,
  dust: null, dustAmount: 0, spark: null, burns: true, core: [0, 0, 0], pattern: 'strips', cell: [2, 9], thick: 0, fracture: 'tear' });
def('neon', { label: 'neón', density: 2.5, strength: 6, bond: 0.2, restitution: 0.4, friction: 0.05, drag: 0.05,
  dust: null, dustAmount: 0, spark: D(2.5, 3.0, 3.5), burns: false, core: [0, 0, 0], pattern: 'grid', cell: [3, 3], thick: 0, fracture: 'pop' });
def('pantalla', { label: 'pantalla', density: 2.0, strength: 12, bond: 0.4, restitution: 0.3, friction: 0.2, drag: 0.05,
  dust: null, dustAmount: 0, spark: D(2.0, 2.6, 3.6), burns: false, core: [10, 10, 14], pattern: 'grid', cell: [4, 4], thick: 0, fracture: 'pop' });
def('cable', { label: 'cable', density: 3.0, strength: 10, bond: 0.95, restitution: 0.2, friction: 0.7, drag: 0.4,
  dust: null, dustAmount: 0, spark: D(3.0, 2.6, 1.4), burns: false, core: [0, 0, 0], pattern: 'grid', cell: [3, 3], thick: 0, fracture: 'whip' });
def('asfalto', { label: 'asfalto / adoquín', density: 2.3, strength: 70, bond: 0.7, restitution: 0.2, friction: 0.75, drag: 0.05,
  dust: D(0.09, 0.09, 0.1), dustAmount: 1.5, spark: null, burns: false, core: [30, 30, 34], pattern: 'grid', cell: [6, 6], thick: 2, fracture: 'crumble' });
def('planta', { label: 'tierra / planta', density: 0.6, strength: 5, bond: 0.3, restitution: 0.1, friction: 0.9, drag: 1.6,
  dust: D(0.08, 0.07, 0.05), dustAmount: 0.8, spark: null, burns: true, core: [40, 30, 20], pattern: 'grid', cell: [3, 3], thick: 0, fracture: 'crumble' });
// (added last: the ids above are the material maps' bytes) the china of the rooms: plates, cups, pots - it bursts
def('ceramica', { label: 'loza', density: 2.2, strength: 8, bond: 0.2, restitution: 0.3, friction: 0.3, drag: 0.05,
  dust: D(0.30, 0.29, 0.27), dustAmount: 0.3, spark: null, burns: false, core: [0, 0, 0], pattern: 'grid', cell: [4, 4], thick: 0, fracture: 'shatter' });
// what the freezing power leaves: anything frosted over bursts into shards of ice at a knock
def('hielo', { label: 'hielo', density: 0.9, strength: 5, bond: 0.12, restitution: 0.4, friction: 0.03, drag: 0.05,
  dust: D(0.55, 0.62, 0.7), dustAmount: 0.6, spark: null, burns: false, core: [0, 0, 0], pattern: 'grid', cell: [4, 4], thick: 0, fracture: 'shatter' });

// (the chunky materials break on a grid of square cells - clean voxel cubes - and not along Voronoi chunks: the
// owner wants crisp cubes, not ragged noise; makeKeyer's Voronoi stays for any material that asks for it)
const ID_YESO = MATERIALS.yeso.id, ID_HORMIGON = MATERIALS.hormigon.id, ID_LADRILLO = MATERIALS.ladrillo.id;

// most cells torn off together as one piece
for (const [k, v] of Object.entries({ ladrillo: 2, hormigon: 4, yeso: 4, azulejo: 2, cristal: 3, metal: 1, chapa: 1, madera: 1, plastico: 2,
  tela: 1, neon: 2, pantalla: 3, cable: 1, asfalto: 3, planta: 3 })) MATERIALS[k].clump = v;
MATERIALS.none.clump = 1;

/** Material of each GLOSS family of the kit (src/art/palette.js), for texels whose piece says nothing more. */
const GLOSS_MATERIAL = {
  matte: 'hormigon', cloth: 'tela', plaster: 'yeso', brick: 'ladrillo', concrete: 'hormigon', rust: 'metal', stone: 'hormigon',
  asphalt: 'asfalto', skin: 'plastico', wood: 'madera', leaf: 'planta', paint: 'chapa', plastic: 'plastico', iron: 'metal',
  metal: 'metal', tile: 'azulejo', wet: 'asfalto', glass: 'cristal',
};
// lookup table gloss byte -> material id (nearest GLOSS value; ties keep the first family, e.g. concrete before rust)
const GLOSS_LUT = new Uint8Array(256);
{
  const fams = Object.keys(GLOSS).filter((k) => GLOSS_MATERIAL[k]);
  for (let b = 0; b < 256; b++) {
    let best = 'hormigon', bd = 1e9;
    for (const f of fams) { const d = Math.abs(GLOSS[f] * 255 - b); if (d < bd - 1e-6) { bd = d; best = GLOSS_MATERIAL[f]; } }
    GLOSS_LUT[b] = MATERIALS[best].id;
  }
}

/**
 * What a piece of the kit is, from its name: { base?: material for every texel, remap?: {material: material},
 * glow?: material of its emissive texels, kind?: behaviour of the whole target }. First match wins.
 * kind: 'building' (anchored at the bottom and both sides), 'sign' (neon: pops), 'screen', 'explosive' (gas),
 * 'vehicle' (burns, then explodes), 'cloth' (hangs from the top), 'cable' (held at both ends), 'prop' (stands),
 * 'fixture' (fixed to a wall: held all round).
 */
// (whole words of the name: 'carton' is no car and 'lavanderia' no van; the street's own slab names - planta-baja,
// corte-shopN, puerta-shopN, interior-... - are parts of the building)
const W = (s) => new RegExp('(^|-)(' + s + ')(-|$)');
export const PIECE_RULES = [
  // the last layer at the back of a building (its load-bearing wall 'estructura-muro-carga', its core
  // 'estructura-nucleo-*', its party walls 'estructura-medianera-*'): nearly indestructible
  // (tough: blasts reach it with a fraction of their energy, nothing throws it) - the skeleton that stays standing
  // when everything in front of it has come down
  [/^estructura-(muro-carga|nucleo|medianera)/, { kind: 'building', tough: 14 }],
  [/^edificio|^anexo|^fachada|^facade|^muro|^pared|^room|^sala|^tienda|^local|^escaparate|^planta-baja|^corte-|^puerta-|^interior|^oficina|^torre-/, { kind: 'building' }],
  [/neon|rotulo|letrero|luminoso|cartel|lightbox|blade|^cruz|menu-/, { kind: 'sign', glow: 'neon', remap: { hormigon: 'chapa', yeso: 'chapa', ladrillo: 'chapa' } }],
  [W('pantalla|anuncio|ticker|led|panel|tv|monitor'), { kind: 'screen', glow: 'pantalla' }],
  [W('bombonas?|butano|gas'), { kind: 'explosive', remap: { chapa: 'metal', plastico: 'metal', hormigon: 'metal' } }],
  [W('coche|car|furgo|furgoneta|van|taxi|vehiculo|vehicle|camion|truck'), { kind: 'vehicle', remap: { metal: 'chapa', hormigon: 'chapa', yeso: 'chapa', asfalto: 'plastico', tela: 'plastico' } }],
  [W('moto|scooter|bici'), { kind: 'prop', remap: { hormigon: 'chapa', yeso: 'plastico' } }],
  [/toldo|awning|lona|tarp|tendedero|laundry|ropa|cortina/, { kind: 'cloth', base: 'tela', remap: { metal: 'metal' } }],
  [/cable|tendido|span|festoon|guirnalda/, { kind: 'cable', remap: { tela: 'cable', yeso: 'cable', hormigon: 'cable', madera: 'cable', plastico: 'cable', chapa: 'cable' } }],
  // things fixed to a wall: held wherever they touch the border of their slab (they fall once cut loose all round)
  [/^balcon|^marquesina|^aire|^conducto|^parabolica|^banderola|^andamio|^farol-de-brazo|^jaula|^escala|^galeria-|^directorio$/,
    { kind: 'fixture', remap: { hormigon: 'metal', yeso: 'metal', chapa: 'metal' } }],
  [/puesto|stall|mesa|table|taburete|stool|silla|caja|cajas|crate|pallet|palet|carton/, { kind: 'prop', remap: { hormigon: 'madera', yeso: 'madera' } }],
  [W('planta|maceta|plant|arbol|tree|jardin|palmera'), { kind: 'prop', remap: { hormigon: 'planta', yeso: 'planta', madera: 'planta' } }],
  [/farola|lamp|semaforo|bolardo|bollard|hidrante|hydrant|valla|barandilla|escalera|deposito|placas/, { kind: 'prop', remap: { hormigon: 'metal', yeso: 'metal', chapa: 'metal' } }],
];
const BACK_WALL = { kind: 'building' };

/** Living things are never slabs to break (a cat on a crate, a passer-by, a dog): their piece names. */
export const LIVING = /(^|-)(gato|perro|persona|gente|peaton)(-|$)/;

// the material words of the street's pieces ('calle-<material>-<thing>', the street floor session) -> ours
const NAME_MAT = { madera: 'madera', metal: 'metal', chapa: 'chapa', plastico: 'plastico', tela: 'tela', papel: 'tela', carton: 'tela',
  vidrio: 'cristal', cristal: 'cristal', hormigon: 'hormigon', piedra: 'hormigon', ladrillo: 'ladrillo', ceramica: 'ceramica', neon: 'neon', planta: 'planta' };
/**
 * The material a piece's NAME gives ('calle-<material>-<thing>'), or null (then the texels' gloss decides). The
 * kind still comes from PIECE_RULES (a bollard stands, a cable hangs).
 * @param {string} name @returns {string|null}
 */
export function materialOfName(name) {
  const m = /^calle-([a-z]+)-/.exec(String(name || '').toLowerCase());
  return m && NAME_MAT[m[1]] ? NAME_MAT[m[1]] : null;
}

/**
 * The rule of a piece name (see PIECE_RULES), or {} for anything else.
 * @param {string} name @returns {{kind?: string, base?: string, remap?: Object, glow?: string}}
 */
export function pieceRule(name) {
  // the back face of a piece (the kit names it '<piece>-fondo') behaves like the piece; the back wall of a room
  // ('bar-fondo', 'taller-fondo': no rule of its own) is part of the building
  const full = String(name || '').toLowerCase(), n = full.replace(/-fondo$/, '');
  for (const [re, r] of PIECE_RULES) if (re.test(n)) return r;
  return n !== full ? BACK_WALL : {};
}

/**
 * Material id of one texel.
 * @param {number} gloss   normal.B byte @param {number} glowMax  max of the emissive RGB bytes
 * @param {Object} rule    pieceRule() of its piece @param {number} [forced]  material id that overrides everything
 * @param {number} [r] @param {number} [g]  albedo red / green bytes (tell brick from plaster)
 * @returns {number}
 */
export function classifyTexel(gloss, glowMax, rule, forced, r = 0, g = 0) {
  if (forced) return forced;
  if (rule.glow && glowMax > 70) return MATERIALS[rule.glow].id;
  if (rule.base) {
    const g = MATERIAL_LIST[GLOSS_LUT[gloss]].name;
    if (!(rule.remap && rule.remap[g])) return MATERIALS[rule.base].id;
  }
  let id = GLOSS_LUT[gloss];
  // the kit paints brick infill with the plaster / concrete gloss: brick is told apart by its colour (the brick
  // ramps keep green under ~0.66 of red; plaster and concrete ramps sit at 0.74 .. 0.95)
  if ((id === ID_YESO || id === ID_HORMIGON) && r > 45 && g < r * 0.66) id = ID_LADRILLO;
  if (rule.remap) { const r = rule.remap[MATERIAL_LIST[id].name]; if (r) id = MATERIALS[r].id; }
  return id;
}

/**
 * classifyTexel as a table for one rule: index (gloss << 2) | (glow > 70 ? 2 : 0) | (brick-coloured ? 1 : 0), where
 * brick-coloured = red > 45 and green < 0.66 red. Cached on the rule (forced materials need no table).
 * @param {Object} rule @param {number} [forced] @returns {Uint8Array}
 */
export function classifyLUT(rule, forced) {
  if (forced) return (LUTS.forced[forced] || (LUTS.forced[forced] = new Uint8Array(1024).fill(forced)));
  let lut = LUTS.byRule.get(rule);
  if (!lut) {
    lut = new Uint8Array(1024);
    for (let k = 0; k < 1024; k++) lut[k] = classifyTexel(k >> 2, k & 2 ? 255 : 0, rule, 0, k & 1 ? 200 : 0, k & 1 ? 60 : 0);
    LUTS.byRule.set(rule, lut);
  }
  return lut;
}
const LUTS = { forced: [], byRule: new Map() };

/** @param {string|number} m  name or id @returns {Material} */
export function material(m) { return typeof m === 'number' ? MATERIAL_LIST[m] : MATERIALS[m]; }
