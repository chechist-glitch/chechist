// AZAHAR - palette.js: the shared colour identity of the game. Every sprite takes its colours from here.
//
// PAL holds named RAMPS: arrays of '#rrggbb' strings ordered from DARK [0] to LIGHT [last], hue-shifted the
// pixel-art way (shadows drift to blue-violet, lights to warm yellow). Use 4-7 tones per material and index
// the ramps directly:  s.rect(x, y, w, h, PAL.whitewash[3]).
//
//   MATERIAL ramps (5 tones; 4 for the darkest materials) are the albedo of LIT sprites: intrinsic colours
//     under neutral light, fairly bright because the engine multiplies them by the light. The middle tone [2]
//     is the "local colour" of the material (for the pale ones - whitewash, plaster, albero, stone, tileWhite,
//     awningCream, paper, clothWhite - it is [3], with a single highlight tone above it). Use the dark tones
//     for joints, grooves, dirt, damp and gentle baked ambient occlusion - never for cast shadows.
//   NIGHT ramps are the final colours of the UNLIT far and mid layers.
//   NEON and WINDOW ramps go into the EMISSIVE channel (Mat field e).
//
// Need a tone that is not here? Use shift(colour, steps) / mix() from pix.js on a PAL colour rather than
// inventing a new hex, so everything stays in the family.

/** Named colour ramps, dark to light. See the header comment for the conventions of each family. */
export const PAL = {
  // --- MATERIAL RAMPS - masonry and ground ---
  /** cal, the white of the facades: [3] is THE wall colour, [4] fresh highlights, [0..2] shade, damp and dirt */
  whitewash: ['#6d6a7d', '#8f8b95', '#b0acab', '#cbc6ba', '#e0d7c4'],
  /** cream / sand coloured render of the humbler walls */
  plaster: ['#6e5b5c', '#8f786d', '#af957c', '#c9ac86', '#e4c08e'],
  /** the yellow ochre of Seville: plinths, trims, frames around doors and windows */
  albero: ['#745230', '#8e6737', '#ad813b', '#d3a03c', '#efb43f'],
  /** roof tiles, flower pots, clay floor tiles */
  terracotta: ['#783636', '#954a3c', '#b9623f', '#db7a48', '#f58e50'],
  /** exposed brick (redder and darker than terracotta) */
  brick: ['#6a2a36', '#833b3c', '#a35040', '#c5674a', '#e27d54'],
  /** modern concrete, kerbs, lamp post bases */
  concrete: ['#616379', '#7a7c8a', '#989a9c', '#afaca7', '#c1bbb0'],
  /** warm limestone: plinths, door surrounds, steps, benches */
  stone: ['#5a5366', '#756e78', '#928a89', '#a89f94', '#c4b59f'],
  /** road surface */
  asphalt: ['#2b2b47', '#38394f', '#484a56', '#5c5c65', '#757279'],
  /** sidewalk slabs */
  pavement: ['#5a5667', '#716c74', '#8d8782', '#a79c8f', '#bdad99'],

  // --- MATERIAL RAMPS - wood and metal ---
  /** varnished door and shutter wood */
  wood: ['#5f3d36', '#78503c', '#96683f', '#b98249', '#d59753'],
  /** old dark doors, beams */
  woodDark: ['#39232d', '#4a3131', '#5e4133', '#7a5338', '#9a6a41'],
  /** wrought iron: railings, grilles, lamp brackets (near-black blue) */
  iron: ['#1a1c3c', '#232841', '#2f3546', '#404555', '#545868'],
  /** galvanised steel: AC units, ducts, shutters, poles */
  steel: ['#555c7f', '#6e7793', '#8d98a8', '#a5adb7', '#b9bdc3'],
  /** rust runs and corroded iron */
  rust: ['#692d2a', '#823e2d', '#a2532b', '#c86d34', '#e6843d'],
  /** copper pipes and pots */
  copper: ['#763e39', '#935240', '#b76c44', '#d7834c', '#f09654'],
  /** door knockers, handles, bells, plaques */
  brass: ['#7d5f35', '#9d793b', '#c49a3c', '#ddac3f', '#f0ba44'],
  /** green patina on copper and bronze */
  verdigris: ['#2c676c', '#43837d', '#5fa58e', '#7fba97', '#98ca9e'],

  // --- MATERIAL RAMPS - glass and glazed tile ---
  /** window glass of a dark room (dark teal). Lit windows: add a PAL.win* colour in the emissive channel */
  glass: ['#0f2741', '#193648', '#27474f', '#3a5a61', '#517277'],
  /** cobalt azulejo */
  tileBlue: ['#172088', '#1f359a', '#2a4eae', '#4268c8', '#6087e6'],
  /** azulejo yellow */
  tileYellow: ['#90682d', '#b48530', '#e0a92c', '#f4b72b', '#ffc54d'],
  /** azulejo copper green */
  tileGreen: ['#0b554a', '#126e54', '#2f8a5d', '#59a56a', '#79bb74'],
  /** azulejo white glaze (cooler than whitewash) */
  tileWhite: ['#777994', '#9b9eb1', '#c0c4cc', '#dde1df', '#eaeae1'],

  // --- MATERIAL RAMPS - fabric, plastic, paper ---
  /** awning canvas, bottle green */
  awningGreen: ['#014a43', '#175f4b', '#2f7852', '#56945f', '#79ae6d'],
  /** awning canvas, wine red */
  awningRed: ['#751530', '#902735', '#b23b37', '#d95541', '#f96e4c'],
  /** awning stripes, cream */
  awningCream: ['#796c6b', '#9c8d80', '#c0ae93', '#dcc8a0', '#efd5a3'],
  /** the green roller blinds (persianas) and painted shutters */
  persiana: ['#20504e', '#336758', '#4a8262', '#6e9e70', '#8cb37a'],
  /** crates, chairs, vending machines */
  plasticRed: ['#870d34', '#a62339', '#cc3a3c', '#f15546', '#fd7c63'],
  /** crates, bins, tarpaulins */
  plasticBlue: ['#123c94', '#1e53a9', '#2f6fc0', '#508ddc', '#6ba5f0'],
  /** butane bottles, warning signs, crates */
  plasticYellow: ['#91712e', '#b59032', '#e2b62e', '#f5c32c', '#fece4f'],
  /** posters, notices, lottery tickets */
  paper: ['#746e78', '#978f90', '#bab1a5', '#d6ccb4', '#e8d8b7'],
  /** tyres, cables, hoses, gaskets */
  rubber: ['#222132', '#2f2e35', '#3f3c40', '#534d4e'],

  // --- MATERIAL RAMPS - plants ---
  /** orange-tree foliage (dark, glossy) */
  leaf: ['#0f3630', '#1d4635', '#2f5a37', '#4c703d', '#6d8b48'],
  /** young leaves, geranium leaves, ferns */
  leafLight: ['#2e5936', '#43713b', '#5d8e3d', '#7fa745', '#9abb4d'],
  /** moss and algae in joints and damp corners */
  moss: ['#404d35', '#55623a', '#6f7c3c', '#919746', '#adac4f'],
  /** the fruit */
  orange: ['#984e2c', '#bc672e', '#e8862a', '#ff982b', '#ffb169'],
  /** geranium red-pink */
  flower: ['#8a1541', '#b01b48', '#d8354f', '#fc515a', '#fd8178'],

  // --- MATERIAL RAMPS - people ---
  /** skin, light */
  skin: ['#906666', '#b48377', '#e0a888', '#f4b68b', '#fec395'],
  /** skin, medium */
  skinTan: ['#7c4e4b', '#9a6555', '#c0835f', '#dc9766', '#f1a86d'],
  /** skin, dark */
  skinDark: ['#58333a', '#6f4440', '#8b5a45', '#ae7350', '#cf8c5d'],
  /** black / dark brown hair */
  hair: ['#241b2d', '#30272f', '#403437', '#544343'],
  /** brown hair */
  hairBrown: ['#553530', '#6c4731', '#8a5b36', '#ad7441'],
  /** grey hair */
  hairGrey: ['#5e5d7b', '#79798e', '#9a9aa3', '#b2aeb0'],
  /** cloth: dark navy-charcoal coats and jackets */
  coat: ['#212348', '#2d3151', '#3c4359', '#51566a', '#6a6e7f'],
  /** cloth: jeans, work shirts */
  denim: ['#283a71', '#374e80', '#4b6791', '#6883aa', '#869ec2'],
  /** cloth: olive drab */
  olive: ['#3f433a', '#535741', '#6c6f46', '#8f8a52', '#ada25d'],
  /** cloth: burgundy */
  burgundy: ['#50103a', '#641e41', '#7d2f46', '#9c414f', '#c05a5d'],
  /** cloth: shirts, sheets, laundry */
  clothWhite: ['#747594', '#9799b1', '#bcbecc', '#d8dadf', '#e6e4e3'],

  // --- NIGHT RAMPS - final colours of the UNLIT, pre-lit layers (z >= 176). Few tones, blue-violet masses ---
  /** nearest unlit layer: darkest, most contrast */
  nightNear: ['#0e0b1b', '#17142e', '#211e40', '#2a2a53', '#373a66'],
  /** middle distance */
  nightMid: ['#1b1730', '#252242', '#2e2d54', '#393b66', '#474c78'],
  /** far skyline: flat and hazy (the engine adds real fog on top) */
  nightFar: ['#2f2c4d', '#38365c', '#42436b', '#4e537a', '#5b638a'],
  /** night sky from the zenith [0] down to the city glow at the horizon [5] */
  skyNight: ['#050511', '#0f0b22', '#1d1333', '#2d1c44', '#412755', '#573366'],
  /** clouds lit from below by the city: dark body [0] to violet-pink underside [4] */
  cloudNight: ['#161326', '#2a203d', '#422f53', '#5c4069', '#795280'],

  // --- NEON - colours for the EMISSIVE channel: [0] dim glow / reflection, [1] tube body, [2] bright, [3] hot core.
  //     Each has a matching <name>Off ramp: the ALBEDO of the switched-off glass tube ([0] dark, [1] body, [2] glint) ---
  /** bar and club signs */
  neonMagenta: ['#7c1054', '#e2228c', '#ff62ba', '#ffd2ef'],
  neonMagentaOff: ['#7c4d80', '#a57098', '#c58db1'],
  /** holograms, tech shops, arrows */
  neonCyan: ['#0a5c72', '#14c6e0', '#70efff', '#dcffff'],
  neonCyanOff: ['#487392', '#6b9eaf', '#88b7c4'],
  /** bars, churros, bakery */
  neonAmber: ['#7c3c08', '#f08c1a', '#ffbf4c', '#fff0c2'],
  neonAmberOff: ['#7d6766', '#a98e78', '#c5a78d'],
  /** the pharmacy cross */
  neonGreen: ['#0a6232', '#20d062', '#7dff9c', '#e2ffe6'],
  neonGreenOff: ['#4a7776', '#6ea18c', '#8bbaa1'],
  /** hotel / pension signs, warnings, beacons */
  neonRed: ['#72101a', '#e82232', '#ff6c5c', '#ffd9ca'],
  neonRedOff: ['#7c4e6b', '#a6707e', '#c78d97'],
  /** tablao, arcades */
  neonViolet: ['#3c1a82', '#8a48f0', '#ba8cff', '#ecdeff'],
  neonVioletOff: ['#675697', '#8c7bb4', '#aa98ce'],
  /** cool white tubes and LED strips */
  neonWhite: ['#5c627a', '#c2cae2', '#e9edff', '#ffffff'],
  neonWhiteOff: ['#717493', '#9ca0b0', '#b5b6c2'],
  /** locutorio, police, cold signs */
  neonBlue: ['#10267c', '#2c5cf0', '#709cff', '#d9e7ff'],
  neonBlueOff: ['#515b97', '#7281b4', '#919ecf'],

  // --- WINDOW LIGHTS - colours for the EMISSIVE channel of lit windows: [0] dim (curtains, deep room) .. [3] bright.
  //     Paint the pane with PAL.glass (albedo) and add one of these as emission ---
  /** incandescent living rooms */
  winWarm: ['#5c3c1c', '#aa7630', '#e2aa52', '#ffda92'],
  /** deep orange: bars, sodium lamps, candles */
  winAmber: ['#5c2e0e', '#b25e16', '#ea8c22', '#ffb84a'],
  /** TV blue */
  winCool: ['#1c3260', '#30609e', '#5c96da', '#a2d2ff'],
  /** fluorescent kitchens and stairwells */
  winGreen: ['#1e4c36', '#3c8c5e', '#76ca92', '#c2f2ca'],
  /** party lights, neon spill */
  winMagenta: ['#4c1842', '#8c2c72', '#ca52a2', '#f292d2'],
};

/** Ramp names by family (for galleries and tools). */
export const PAL_FAMILIES = {
  material: ['whitewash', 'plaster', 'albero', 'terracotta', 'brick', 'concrete', 'stone', 'asphalt', 'pavement', 'wood', 'woodDark', 'iron', 'steel', 'rust', 'copper', 'brass', 'verdigris', 'glass', 'tileBlue', 'tileYellow', 'tileGreen', 'tileWhite', 'awningGreen', 'awningRed', 'awningCream', 'persiana', 'plasticRed', 'plasticBlue', 'plasticYellow', 'paper', 'rubber', 'leaf', 'leafLight', 'moss', 'orange', 'flower', 'skin', 'skinTan', 'skinDark', 'hair', 'hairBrown', 'hairGrey', 'coat', 'denim', 'olive', 'burgundy', 'clothWhite'],
  night: ['nightNear', 'nightMid', 'nightFar', 'skyNight', 'cloudNight'],
  neon: ['neonMagenta', 'neonCyan', 'neonAmber', 'neonGreen', 'neonRed', 'neonViolet', 'neonWhite', 'neonBlue'],
  window: ['winWarm', 'winAmber', 'winCool', 'winGreen', 'winMagenta'],
};

/**
 * Suggested gloss values (Mat field g, 0 = matte .. 1 = mirror) so that the same material shines the same
 * everywhere. The engine also wets surfaces by itself where rain reaches them; this is the dry material.
 */
export const GLOSS = {
  matte: 0.04, cloth: 0.05, plaster: 0.08, brick: 0.1, concrete: 0.12, rust: 0.12, stone: 0.16, asphalt: 0.2,
  skin: 0.22, wood: 0.28, leaf: 0.36, paint: 0.42, plastic: 0.55, iron: 0.5, metal: 0.68, tile: 0.8, wet: 0.86,
  glass: 0.92,
};

/**
 * Ready-made neon Mats, one set per neon colour (keys: magenta, cyan, amber, green, red, violet, white, blue).
 *   off    - the tube switched off (albedo only, glassy)
 *   dim / body / bright / core - a glowing tube: albedo of the glass + emission of increasing strength.
 * A convincing tube is a 1 px 'core' line inside a 'body' line 3 px thick (or 'body' with 'bright' ends
 * for 1-2 px tubes). The halo around it is made by the engine's bloom - never paint glow into the albedo.
 * Example: s.line(4, 9, 40, 9, NEON.magenta.body, 3).line(5, 9, 39, 9, NEON.magenta.core);
 * @type {Object<string, {off: Object, dim: Object, body: Object, bright: Object, core: Object}>}
 */
export const NEON = {};
for (const name of PAL_FAMILIES.neon) {
  const on = PAL[name];
  const off = PAL[name + 'Off'];
  NEON[name.slice(4).toLowerCase()] = {
    off: { c: off[1], e: 0, g: GLOSS.glass },
    dim: { c: off[0], e: on[0], g: GLOSS.glass },
    body: { c: off[1], e: on[1], g: GLOSS.glass },
    bright: { c: off[2], e: on[2], g: GLOSS.glass },
    core: { c: off[2], e: on[3], g: GLOSS.glass },
  };
}
