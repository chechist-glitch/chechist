// AZAHAR - master layout of the level. Pure data: every content module and the game agree on these numbers.
//
// COORDINATES (see src/constants.js)
//   World: +X right, +Y up, +Z into the screen. Ground Y = 0. 1 world px = 1 art px at the gameplay plane z = 0.
//   Layer px: art on a layer of depth z is authored at (u, v) = (X * p, Y * p) with p = CAM_D / (CAM_D + z),
//   so every plane has the same pixel density on screen. For the street facades (z = 38.4) p = 384 / 422.4 and
//   therefore  world X = 1.1 * u  exactly.
//
// SCALE: fine pixels. The frame is 320 art px tall; a person is 74 px tall; a street door about 36 x 68;
//   ground floors 92 px, upper floors 74 px.
//
// COMPOSITION GUIDE (default camera: eye height 166, lens shift -70, zoom 1, frame 320 px tall)
//   Horizon-relative height of a point: hy = (Y - 166) * p. The frame shows hy from -230 (bottom) to +90 (top).
//   A layer's ground line (v = 0) sits at hy = -166 * p, and the layer px rows visible in the frame are
//   v in [-230 + 166 p, 90 + 166 p]:
//       layer       z       p       ground line hy   visible v (layer px)
//       fg2       -240    2.667        -443            213 .. 533     (only tall / hanging things show)
//       fg1       -144    1.600        -266             36 .. 356
//       road       -72    1.231        -204            -26 .. 294
//       kerb       -16    1.043        -173            -57 .. 263
//       play         0    1.000        -166            -64 .. 256
//       props       16    0.960        -159            -71 .. 249
//       overhang  25.6    0.9375       -156            -74 .. 246
//       facade    38.4    0.909        -151            -79 .. 241
//       back        96    0.800        -133            -97 .. 223
//       mid1       176    0.686        -114           -116 .. 204
//       mid2       320    0.545         -91           -140 .. 181
//       mid3       576    0.400         -66           -164 .. 156
//       far1      1120    0.255         -42           -188 .. 132
//       far2      2240    0.146         -24           -206 .. 114
//       far3      4800    0.074         -12           -218 .. 102
//       clouds   12800    0.029          -5           -225 ..  95
//   So the planes stack up towards the horizon like a raked stage: each farther plane starts higher on screen.
//   Everything below a far layer's ground line is covered by a dark, fogged "city floor" plane, so far art only
//   needs to exist from v = 0 upwards.
//   The plaza camera zooms out to 0.8 and the intro crane shot raises the eye to about 420, so author art
//   generously beyond those ranges (roofs must be finished, skylines need about 100 px of extra height).
//   Horizontal extent a layer must cover (camera X 384..2208, zoom down to 0.75, mouse peek):
//       u from 384 p - 560  to  2208 p + 560.

import { CAM_D } from '../constants.js';

/** Standard layers. Content may add its own extra layers at other depths (e.g. far air traffic). */
export const LAYERS = [
  // --- UNLIT: pre-lit night art; the engine adds fog by depth
  { name: 'clouds', z: 12800, lit: false },
  { name: 'far3', z: 4800, lit: false },   // megastructures on the horizon
  { name: 'far2', z: 2240, lit: false },   // skyline
  { name: 'far1', z: 1120, lit: false },   // near skyline
  { name: 'mid3', z: 576, lit: false },    // city blocks
  { name: 'mid2', z: 320, lit: false },    // elevated train viaduct + blocks
  { name: 'mid1', z: 176, lit: false },    // rooftops / second row right behind the street
  // --- LIT: the street, dynamically lit
  { name: 'back', z: 96, lit: true },      // alley end wall, plaza balustrade            (caster plane 3)
  { name: 'facade', z: 38.4, lit: true },  // street facades
  { name: 'overhang', z: 25.6, lit: true },// awnings, balconies, hanging signs, AC units  (caster plane 2)
  { name: 'props', z: 16, lit: true },     // things against the wall: terrace tables, benches, vending machines
  { name: 'play', z: 0, lit: true },       // the player and NPCs                          (caster plane 0)
  { name: 'kerb', z: -16, lit: true },     // lamp posts, kerb trees, bollards, parked scooter (kerb edge)
  { name: 'road', z: -72, lit: true },     // vehicles on the road                         (caster plane 1)
  // --- FOREGROUND: out of focus, drawn on top
  { name: 'fg1', z: -144, lit: true },
  { name: 'fg2', z: -240, lit: true },
];

/** Depth of a standard layer by name. */
export const LAYER_Z = Object.fromEntries(LAYERS.map((l) => [l.name, l.z]));

/** Parallax factor p of a depth. */
export const P = (z) => CAM_D / (CAM_D + z);

/** World X <-> facade px (the 'facade' layer, z = 38.4). */
export const FACADE_Z = 38.4;
export const toU = (worldX) => worldX / 1.1;
export const toX = (u) => u * 1.1;

/** Floor heights of street facades in facade px. */
export const FLOOR = { ground: 92, upper: 74, parapet: 12 };
/** Total facade height for a number of floors (1 = ground floor only): 2 -> 178, 3 -> 252. */
export const facadeHeight = (floors) => FLOOR.ground + (floors - 1) * FLOOR.upper + FLOOR.parapet;

/** Ground planes (world units). Sidewalk at Y = 0, road 6 px lower; the kerb is the step between them at Z = -16. */
export const GROUND = {
  road: { x0: -700, x1: 3300, z0: -128, z1: -16, y: -6 },
  sidewalk: { x0: -700, x1: 3300, z0: -16, z1: 38.4, y: 0 },
  alley: { x0: 950.4, x1: 1056, z0: 38.4, z1: 96, y: 0 },
  plaza: { x0: 1355.2, x1: 1848, z0: 38.4, z1: 96, y: 0 },
};

/** Where the player can walk and where the camera can look (world X). */
export const WORLD = {
  minX: 147,
  maxX: 2445,
  camMinX: 384,
  camMaxX: 2208,
  spawnX: 330,
};

/**
 * The street, left to right. Building bounds are in FACADE PX (u); world X = 1.1 * u.
 * floors: 2 -> 178 px tall (sky and skyline visible above), 3 -> 252 px tall (fills the frame).
 * owner: the content module that builds it.
 */
export const BUILDINGS = [
  { id: 'obras', u0: -288, u1: 160, floors: 3, owner: 'street_a', note: 'building under renovation: scaffold, tarps, holo-tape barrier. Left end of the level.' },
  { id: 'casa', u0: 160, u1: 464, floors: 3, owner: 'street_a', note: "old residential house: the player's doorway, balconies with geraniums, persianas, AC units" },
  { id: 'bar', u0: 464, u1: 864, floors: 2, owner: 'street_a', note: 'BAR LA GOTA: wide lit shopfront, neon sign, awning, terrace' },
  { id: 'callejon', u0: 864, u1: 960, gap: true, owner: 'street_b', note: 'dead-end alley: floor to z = 96, end wall on the back layer, laundry lines, steam, a cat' },
  { id: 'farmacia', u0: 960, u1: 1232, floors: 3, owner: 'street_b', note: 'tiled pharmacy with an animated LED cross; clean cold light' },
  { id: 'plaza', u0: 1232, u1: 1680, gap: true, owner: 'street_b', note: 'PLAZA DEL AZAHAR: open square with fountain, orange trees, balustrade at z = 96 and the big view of the city' },
  { id: 'mercado', u0: 1680, u1: 2064, floors: 2, owner: 'street_c', note: 'concrete arcade with stalls: churros stand, lottery booth, shuttered shop with graffiti' },
  { id: 'estacion', u0: 2064, u1: 2336, floors: 2, owner: 'street_c', note: 'tram / metro stop entrance (closed shutter, LED timetable), big holo ad panel' },
  { id: 'final', u0: 2336, u1: 2656, floors: 3, owner: 'street_c', note: 'dark filler building closing the right end; restricted-zone barrier in front' },
];

/** Building lookup by id, with world-X bounds added. */
export const BUILDING = Object.fromEntries(BUILDINGS.map((b) => [b.id, { ...b, x0: b.u0 * 1.1, x1: b.u1 * 1.1 }]));

/**
 * Named anchor points (WORLD coordinates unless a key says u/v = facade px). Modules must respect these so that
 * things made by different authors line up (an NPC sits where the bench is, a light where the lamp is ...).
 */
export const A = {
  // --- casa (street_a)
  casaDoor: { u: 288, x: 316.8 },               // the player's doorway; the player spawns just right of it
  casaLamp: { u: 326, v: 84, x: 358.6, y: 92.4 },   // bracket lamp beside the door (warm)

  // --- bar (street_a)
  barWindow1: { u0: 492, u1: 636 },             // big shop window, world X 541..700
  barDoor: { u: 678, x: 745.8 },                // glass door, about 38 px wide
  barWindow2: { u0: 720, u1: 836 },             // second window, world X 792..920
  barSign: { u: 646, v: 122 },                  // centre of the main neon sign above the door
  barTerrace: [                                  // table centres on the props layer (z = 16), world X
    { x: 579 }, { x: 659 }, { x: 838 },
  ],
  barSmoker: { x: 787 },                        // NPC leaning on the wall beside the door (props layer)
  barPatrons: [{ x: 563, table: 0 }, { x: 595, table: 0 }, { x: 854, table: 2 }],   // seated NPCs

  // --- callejon (street_b)
  alley: { x0: 950.4, x1: 1056, cx: 1003 },
  alleyCat: { x: 989, z: 54 },
  alleySteam: { x: 1037, y: 10, z: 64 },
  alleyLamp: { x: 1011, y: 112, z: 90 },        // lamp on the end wall

  // --- farmacia (street_b)
  farmaciaWindow: { u0: 992, u1: 1120 },        // world X 1091..1232
  farmaciaDoor: { u: 1165, x: 1281.5 },
  farmaciaCross: { u: 976, v: 166 },            // LED cross on a bracket near the left corner, overhang layer
  farmaciaVending: { x: 1331 },                 // vending machine on the props layer

  // --- plaza (street_b)
  plaza: { x0: 1355.2, x1: 1848, cx: 1602 },
  plazaBalustrade: { x0: 1373, x1: 1830, z: 96 },
  plazaFountain: { x: 1602, z: 67 },
  plazaTrees: [{ x: 1443, z: 54 }, { x: 1766, z: 54 }],   // orange trees inside the plaza
  plazaBench: { x: 1699, z: 16 },               // tiled bench where the guitarist sits
  plazaCouple: { x: 1494, z: 93 },              // two people leaning on the balustrade, looking at the city

  // --- mercado (street_c)
  churros: { x0: 1914, x1: 2019, x: 1968 },     // churros stand (props layer), vendor behind the counter
  churrosCustomer: { x: 2032 },
  loteria: { x: 2109 },                         // lottery booth
  mercadoShutter: { u0: 1944, u1: 2035 },       // roll-down shutter with graffiti
  mercadoVending: { x: 2227 },

  // --- estacion (street_c)
  estacionEntrance: { u0: 2096, u1: 2240 },     // world X 2306..2464
  estacionAd: { u: 2285, v: 96 },               // holo ad panel
  drone: { x: 2397, y: 134, z: -6 },            // patrol drone hover point (its searchlight sweeps the pavement)
  barrierRight: { x: 2464 },
  barrierLeft: { x: 125 },

  // --- streetscape (kerb layer z = -16 unless noted)
  lampPosts: [{ x: 480 }, { x: 976 }, { x: 1523 }, { x: 1888 }, { x: 2291 }],   // light head about 154 px high, arm over the road
  kerbTrees: [{ x: 240 }, { x: 899 }, { x: 2141 }],                              // orange trees in kerb pits
  parkedScooter: { x: 2195 },
  bins: [{ x: 419 }, { x: 1347 }, { x: 1869 }],

  // --- far view
  megatower: { u: 480, layer: 'far2' },         // the landmark tower, visible above the bar and from the plaza
  viaduct: { v: 93, layer: 'mid2' },            // elevated train line crossing the whole view
};

/** Camera moods by zone (world X ranges). The camera rig blends between them. */
export const CAMERA_ZONES = [
  { id: 'street', x0: -1e9, x1: 1e9, zoom: 1.0, eye: 166, shift: -70 },
  { id: 'alley', x0: 960, x1: 1050, zoom: 1.06, eye: 166, shift: -64 },
  { id: 'plaza', x0: 1408, x1: 1800, zoom: 0.8, eye: 173, shift: -48 },
  { id: 'estacion', x0: 2304, x1: 2464, zoom: 0.92, eye: 166, shift: -64 },
];
