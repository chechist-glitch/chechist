// AZAHAR life - the WEATHER as the life systems read it. The weather itself belongs to the "Clima" session
// (rain, wet, fog, wind, the swaying of signs / cables / trees / awnings / laundry); this only READS the state it
// publishes, every frame, with defaults while it does not exist yet.
//
//   readWeather(engine) -> { wind, rain, wet, fog, cold, published }
//     wind   horizontal wind, + = to the right, in "plume lean" units (world px of drift per px of height, ~ -1..1);
//            accepts weather.wind as a number or as { x } / { speed, dir }
//     rain   0..1        wet  0..1        fog  0..1
//     cold   0..1 (from weather.cold, or from weather.temp in degrees C: 12 C -> 0, 0 C -> 1)
//     published  true when a weather state exists (engine.weather or scene.weather)
// Defaults (no weather yet): the scene's own rain and wind (scene.rain.intensity / wind, scene.wind), cold 0.35.

const OUT = { wind: 0.1, rain: 0, wet: 0.8, fog: 0.5, cold: 0.35, published: false };

export function readWeather(engine) {
  const scene = engine.scene;
  const W = engine.weather || scene.weather;
  if (!W) {
    OUT.published = false;
    OUT.wind = scene.wind !== undefined ? scene.wind : (scene.rain.wind || 0.1);
    OUT.rain = scene.rain.intensity || 0;
    OUT.wet = 0.8; OUT.fog = 0.5; OUT.cold = 0.35;
    return OUT;
  }
  OUT.published = true;
  const w = W.wind;
  OUT.wind = typeof w === 'number' ? w : w ? (w.x !== undefined ? w.x : (w.speed || 0) * (w.dir === undefined ? 1 : Math.sign(Math.cos(w.dir)) || 1)) : 0;
  OUT.rain = W.rain === undefined ? (scene.rain.intensity || 0) : (typeof W.rain === 'number' ? W.rain : W.rain.intensity || 0);
  OUT.wet = W.wet === undefined ? OUT.rain : W.wet;
  OUT.fog = W.fog === undefined ? 0.5 : (typeof W.fog === 'number' ? W.fog : W.fog.density || 0.5);
  OUT.cold = W.cold !== undefined ? W.cold : W.temp !== undefined ? Math.max(0, Math.min(1, (12 - W.temp) / 12)) : 0.35;
  return OUT;
}
