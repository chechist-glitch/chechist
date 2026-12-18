// AZAHAR weather - the DIRECTOR: the live weather state, the forecasts, smooth transitions and the automatic
// forecast. Pure state, no engine: src/weather/index.js applies it to the scene every frame.
//
//   const d = createDirector({ preset: 'noche-humeda', seed: 1 });
//   d.set('tormenta', { transition: 8 });     // blend to a preset over 8 s (0 = at once)
//   d.set({ rain: 0.7, wind: 0.4 }, { transition: 3 });   // or to any set of parameters (the rest stay)
//   d.auto(true, { min: 25, max: 50 });        // change forecast by itself every 25 .. 50 s
//   d.update(time, dt);                        // once per frame (deterministic for a given sequence of calls)
//
// Public read-only state (updated by update(); read by any system - people, smoke, sound):
//   d.rain                 0 .. 1.3  rain intensity now
//   d.wet                  0 .. 1    how wet everything is (soaks up while it rains, dries slowly)
//   d.wind                 { strength, dir, gust, x, at(X) }  x = signed wind at the camera now (gusts included,
//                          about -1.6 .. 1.6), at(X) = the same at world X (gusts run along the street)
//   d.fog                  { density 0..1, height world px, cold 0..1 }
//   d.flash                0 .. ~1.4  lightning brightness now (0 = none); d.strikeX = world X of the last bolt
//   d.temp, d.cold         degrees C, 0 .. 1
//   d.name                 the preset being shown or blended to ('' after a custom set)

import { PRESETS, PARAMS, ORDER } from './presets.js';

function makeRandom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hash1 = (n, seed) => {
  let h = (Math.imul(n | 0, 0x9E3779B1) ^ Math.imul((seed | 0) + 0x7F4A7C15, 0x85EBCA77)) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0;
  h ^= h >>> 12; h = Math.imul(h, 0x297A2D39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 8) / 16777216;
};
/** Smooth 1D value noise, 0..1. */
export function noise1(t, seed) {
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return hash1(i, seed) * (1 - u) + hash1(i + 1, seed) * u;
}
const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/** Speed at which the gusts travel along the street, world px / s, at wind 1. */
const GUST_SPEED = 260;

/**
 * @param {{preset?: string, seed?: number}} [o]
 */
export function createDirector(o = {}) {
  const rnd = makeRandom(o.seed || 7);
  const cur = { ...PRESETS[o.preset || 'noche-humeda'] };   // the parameters now
  let from = { ...cur }, to = { ...cur }, t0 = 0, dur = 0, blending = false;
  let time = 0, started = false;
  let autoOn = false, autoMin = 25, autoMax = 50, autoNext = 0, autoIdx = 0;
  let strikeAcc = 0, strikeNeed = 0.5, strikeT = -99, strikeSeed = 1;

  const wind = {
    strength: cur.wind, dir: cur.windDir, gust: cur.gust, x: 0,
    /** Signed wind at world X now (mean + the gust passing there). */
    at(X) { return windAt(X, time); },
  };
  const fog = { density: cur.fog, height: cur.fogHeight, cold: cur.cold };

  const d = {
    name: o.preset || 'noche-humeda',
    rain: cur.rain, wet: Math.max(cur.wetMin, cur.rain > 0 ? 0.5 : cur.wetMin), wind, fog,
    flash: 0, strikeX: 0, temp: cur.temp, cold: cur.cold,
    /** the parameters now (read-only) */
    params: cur,
    /** the camera X the public wind.x is measured at (index.js keeps it on the camera) */
    focusX: 0,

    /**
     * Change the weather.
     * @param {string|Object} target  a preset name (presets.js) or an object of parameters
     * @param {{transition?: number}} [opt]  seconds of the blend (default 6; 0 = at once)
     */
    set(target, opt = {}) {
      let p;
      if (typeof target === 'string') {
        p = PRESETS[target];
        if (!p) throw new Error('weather: no preset "' + target + '"');
        d.name = target;
      } else { p = target; d.name = ''; }
      from = { ...cur };
      to = { ...cur };
      for (const k of PARAMS) if (p[k] !== undefined) to[k] = p[k];
      dur = opt.transition === undefined ? 6 : Math.max(0, opt.transition);
      t0 = time;
      blending = true;
      if (dur === 0) {
        step(0);
        // at once = as if it had been like this for a while: the street is as wet as this weather makes it
        d.wet = Math.max(cur.wetMin, cur.rain > 0.02 ? Math.min(1, 0.35 + cur.rain) : Math.min(d.wet, Math.max(cur.wetMin, 0.2)));
      }
      return d;
    },

    /** Automatic forecast: on = change preset by itself every min .. max seconds (deterministic order). */
    auto(on = true, opt = {}) {
      autoOn = !!on;
      if (opt.min) autoMin = opt.min;
      if (opt.max) autoMax = Math.max(opt.max, autoMin);
      autoIdx = Math.max(0, ORDER.indexOf(d.name));
      autoNext = time + autoMin + (autoMax - autoMin) * rnd();
      return d;
    },
    get autoOn() { return autoOn; },
    /** 0..1 progress of the current blend (1 = settled). */
    get progress() { return blending ? Math.min(1, (time - t0) / Math.max(dur, 1e-6)) : 1; },

    /** Force a lightning strike now (dev page / scripted moments). */
    strike() { strikeT = time; strikeSeed++; d.strikeX = d.focusX + (hash1(strikeSeed, 5) - 0.5) * 900; },

    update(t, dt) {
      if (!started) { started = true; time = t; t0 = t; }
      time = t;
      dt = Math.max(0, Math.min(dt || 0, 0.25));
      step(dt);
    },
  };

  function windAt(X, t) {
    const dir = cur.windDir >= 0 ? 1 : -1;
    const w = cur.wind;
    // the mean breathes slowly; gusts are bumps of a noise field that travels along the street with the wind
    const mean = w * (0.8 + 0.2 * Math.sin(t * 0.23) + 0.1 * Math.sin(t * 0.61 + 1.3));
    const s = (X - dir * GUST_SPEED * (0.4 + w) * t) / 300;
    const n = noise1(s, 11) * 0.65 + noise1(s * 2.7 + 9.1, 13) * 0.35;
    const g = Math.max(0, n * 1.9 - 0.75);                    // 0 most of the time, up to ~1.1 inside a gust
    return dir * (mean + cur.gust * (0.25 + 0.75 * w) * g * 1.3);
  }

  function step(dt) {
    // blend of the parameters
    if (blending) {
      const k = dur > 0 ? smooth((time - t0) / dur) : 1;
      for (const key of PARAMS) cur[key] = from[key] + (to[key] - from[key]) * k;
      cur.windDir = (time - t0) / Math.max(dur, 1e-6) < 0.5 ? from.windDir : to.windDir;
      if (k >= 1) blending = false;
    }
    // automatic forecast
    if (autoOn && time >= autoNext) {
      autoIdx = (autoIdx + 1 + Math.floor(rnd() * 3)) % ORDER.length;
      d.set(ORDER[autoIdx], { transition: 6 + 8 * rnd() });
      autoNext = time + autoMin + (autoMax - autoMin) * rnd();
    }

    // wetness: soaks up fast while it rains, dries slowly (never below wetMin)
    const r = cur.rain;
    if (r > 0.02) d.wet += (Math.min(1, 0.35 + r) - d.wet) * (1 - Math.exp(-dt * (0.08 + 0.35 * r)));
    else d.wet += (0 - d.wet) * (1 - Math.exp(-dt * 0.004 * (1 + 2 * cur.wind)));
    if (d.wet < cur.wetMin) d.wet += (cur.wetMin - d.wet) * (1 - Math.exp(-dt * 0.5));
    d.wet = Math.min(1, Math.max(0, d.wet));

    // lightning: strikes at random intervals while lightning > 0; each is two or three pulses
    // (an accumulator that follows the rate as it is now: one strike every ~6 s on average at lightning = 1)
    const L = cur.lightning;
    if (L > 0.01) {
      strikeAcc += dt * L / 6;
      if (strikeAcc >= strikeNeed) { d.strike(); strikeAcc = 0; strikeNeed = 0.35 + 1.3 * rnd(); }
    }
    const a = time - strikeT;
    let f = 0;
    if (a >= 0 && a < 1.6) {
      const n = 2 + Math.floor(hash1(strikeSeed, 3) * 2);
      for (let i = 0; i < n; i++) {
        const ti = i * (0.09 + 0.12 * hash1(strikeSeed, 20 + i));
        if (a >= ti) f = Math.max(f, (i === 0 ? 1.4 : 0.6 + 0.6 * hash1(strikeSeed, 30 + i)) * Math.exp(-(a - ti) * (i === n - 1 ? 5 : 16)));
      }
    }
    d.flash = f;

    // public state
    d.rain = r;
    wind.strength = cur.wind; wind.dir = cur.windDir >= 0 ? 1 : -1; wind.gust = cur.gust;
    wind.x = windAt(d.focusX, time);
    fog.density = cur.fog; fog.height = cur.fogHeight; fog.cold = cur.cold;
    d.temp = cur.temp; d.cold = cur.cold;
  }

  return d;
}
