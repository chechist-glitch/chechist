// AZAHAR weather - the forecasts ("partes"). Every preset is a full set of the director's TARGET parameters; the
// director blends between them (weather.set(name, { transition: seconds })).
//
//   rain      0 .. 1.3   rain intensity (1 = a heavy shower, > 1 = a downpour that blots out the street)
//   wind      0 .. 1     mean wind strength          windDir  +1 = towards +X (to the right), -1 = to the left
//   gust      0 .. 1     gustiness: how strong the gusts that run along the street are, on top of the mean
//   fog       0 .. 1     ground fog density          fogHeight  world px: how high the fog bank reaches
//   cold      0 .. 1     cold (breath and vents steam, the fog turns grey-white)
//   lightning 0 .. 1     lightning rate (1 = a strike every few seconds)
//   temp      degrees C  for whoever wants a number (people, HUD)
//   wetMin    0 .. 1     the street is at least this wet (it rained before): the floor of weather.wet
//
// Names are the ones used in the dev page and in weather.set(). Combinations are presets too.

export const PARAMS = ['rain', 'wind', 'windDir', 'gust', 'fog', 'fogHeight', 'cold', 'lightning', 'temp', 'wetMin'];

const BASE = { rain: 0, wind: 0.12, windDir: 1, gust: 0.2, fog: 0.1, fogHeight: 60, cold: 0.2, lightning: 0, temp: 13, wetMin: 0 };

export const PRESETS = {
  /** the night after the rain: no rain, everything still wet and shining, a light breeze */
  'noche-humeda': { ...BASE, wetMin: 0.6, fog: 0.18 },
  /** drizzle: fine rain, faint splashes, a little mist */
  llovizna: { ...BASE, rain: 0.2, wind: 0.15, fog: 0.28, wetMin: 0.3, temp: 11 },
  /** soft rain: the same rain, less intense */
  lluvia: { ...BASE, rain: 0.5, wind: 0.22, gust: 0.3, fog: 0.16, wetMin: 0.3, temp: 12 },
  /** a heavy shower: thick curtains, everything soaked */
  chaparron: { ...BASE, rain: 0.9, wind: 0.32, gust: 0.4, fog: 0.12, wetMin: 0.4, temp: 12 },
  /** a downpour ("lluvia a muerte"): rain that keeps getting harder, the back of the street lost in the water */
  diluvio: { ...BASE, rain: 1.3, wind: 0.38, gust: 0.5, fog: 0.2, wetMin: 0.5, lightning: 0.25, temp: 12 },
  /** a storm: heavy rain, strong gusty wind and lightning */
  tormenta: { ...BASE, rain: 1.05, wind: 0.62, gust: 0.75, fog: 0.1, wetMin: 0.5, lightning: 1, temp: 14 },
  /** cold fog: no rain, a thick bank of fog on the ground, vents and breath steaming, the neons haloed */
  niebla: { ...BASE, rain: 0, wind: 0.04, gust: 0.05, fog: 1, fogHeight: 120, cold: 1, wetMin: 0.35, temp: 1 },
  /** a gale: no rain, everything that hangs swings, papers fly */
  ventolera: { ...BASE, rain: 0, wind: 1, gust: 1, fog: 0, wetMin: 0.15, temp: 10 },
  // ---- combinations
  /** rain driven sideways by the wind */
  'lluvia-viento': { ...BASE, rain: 0.65, wind: 0.85, gust: 0.9, fog: 0.08, wetMin: 0.4, temp: 11 },
  /** cold fog with drizzle */
  'niebla-llovizna': { ...BASE, rain: 0.18, wind: 0.06, gust: 0.1, fog: 0.85, fogHeight: 60, cold: 0.8, wetMin: 0.4, temp: 3 },
  /** everything at once: downpour, gale and lightning */
  temporal: { ...BASE, rain: 1.3, wind: 1, gust: 1, fog: 0.15, wetMin: 0.6, lightning: 1, temp: 13 },
};

/** The order of the dev page keys (1 .. 9, 0, -) and of the automatic forecast. */
export const ORDER = ['noche-humeda', 'llovizna', 'lluvia', 'chaparron', 'diluvio', 'tormenta', 'niebla', 'ventolera',
  'lluvia-viento', 'niebla-llovizna', 'temporal'];

/** Spanish labels for the dev page. */
export const LABELS = {
  'noche-humeda': 'noche húmeda', llovizna: 'llovizna', lluvia: 'lluvia suave', chaparron: 'chaparrón', diluvio: 'lluvia a muerte',
  tormenta: 'tormenta', niebla: 'niebla de frío', ventolera: 'ventolera', 'lluvia-viento': 'lluvia con viento',
  'niebla-llovizna': 'niebla y llovizna', temporal: 'temporal',
};
