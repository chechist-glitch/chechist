// AZAHAR dev - WEATHER test page: the night market (src/world/market.js) with its life and the weather (src/weather).
// Same page, keys and URL parameters as market_entry.js / engine_entry.js, plus:
//   wx=<preset>            start with this forecast (presets.js: noche-humeda, llovizna, lluvia, chaparron, diluvio,
//                          tormenta, niebla, ventolera, lluvia-viento, niebla-llovizna, temporal)
//   wx2=<preset>&wxat=<s>&wxt=<s>   at time wxat, blend to wx2 over wxt seconds (transition test)
//   auto=1                 automatic forecast
//   strike=<s>             a lightning strike at that time (for a shot: t = strike + 0.03)
//   life=0                 the bare street (no people, traffic, smoke)
//   wx=off                 no weather at all (to measure its cost)
//   panel=0                no on-screen panel
//   focus=<near>,<far>     zone in focus, world z (close-ups)
// Keys: 1..9, 0, ' (and the panel buttons) = the forecasts in order; A = automatic forecast on/off; L = lightning;
// [ / ] = shorter / longer transition (default 6 s); W = flip the wind.
// Example: node tools/shot.cjs --entry src/dev/weather_entry.js --out /tmp/wx --series "a:wx=tormenta&x=800&t=4;b:wx=niebla&x=800&t=4"

import { startDev } from './engine_entry.js';
import { buildMarket } from '../world/market.js';
import { installLife } from '../life/index.js';
import { installWeather, ORDER, LABELS } from '../weather/index.js';

startDev((engine) => {
  const q = new URLSearchParams(location.search);
  const info = buildMarket(engine);
  if (q.get('life') !== '0') info.life = installLife(engine, info);
  if (q.get('wx') === 'off') return info;               // the street without weather, to measure what it costs
  const wx = installWeather(engine, info, { preset: q.get('wx') || 'noche-humeda' });
  wx.set(q.get('wx') || 'noche-humeda', { transition: 0 });
  info.weather = wx;

  // focus=<near>,<far>: the zone in focus (world z), e.g. a close-up of the puddles
  if (q.get('focus')) { const [a, b] = q.get('focus').split(',').map(Number); Object.assign(engine.post, { focusNear: a, focusFar: b }); }

  // scripted moments (deterministic, for shots and clips)
  const at = [];
  if (q.get('wx2')) at.push({ t: +(q.get('wxat') || 1), run: () => wx.set(q.get('wx2'), { transition: +(q.get('wxt') || 6) }) });
  if (q.get('strike')) at.push({ t: +q.get('strike'), run: () => wx.strike() });
  if (q.get('auto') === '1') wx.auto(true);
  engine.scene.onUpdate((t) => { for (const a of at) if (!a.done && t >= a.t) { a.done = true; a.run(); } });

  // ---- keys and panel
  let trans = 6;
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', "'"];
  window.addEventListener('keydown', (e) => {
    const i = keys.indexOf(e.key);
    if (i >= 0 && ORDER[i]) wx.set(ORDER[i], { transition: trans });
    if (e.key === 'a' || e.key === 'A') wx.auto(!wx.autoOn);
    if (e.key === 'l' || e.key === 'L') wx.strike();
    if (e.key === '[') trans = Math.max(0, trans - 2);
    if (e.key === ']') trans = Math.min(30, trans + 2);
    if (e.key === 'w' || e.key === 'W') wx.set({ windDir: -wx.params.windDir }, { transition: trans });
  });
  if (q.get('panel') !== '0' && !navigator.webdriver) {
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;right:6px;top:6px;z-index:9;display:flex;flex-direction:column;gap:3px;font:11px monospace;';
    const info2 = document.createElement('div');
    info2.style.cssText = 'color:#9fb;text-shadow:0 0 2px #000;text-align:right;';
    ORDER.forEach((name, i) => {
      const b = document.createElement('button');
      b.textContent = `${keys[i]} ${LABELS[name]}`;
      b.style.cssText = 'font:11px monospace;background:#0b1220cc;color:#cde;border:1px solid #345;padding:2px 6px;text-align:left;cursor:pointer;';
      b.onclick = () => wx.set(name, { transition: trans });
      box.appendChild(b);
    });
    const auto = document.createElement('button');
    auto.textContent = 'A parte automático';
    auto.style.cssText = 'font:11px monospace;background:#0b1220cc;color:#fd8;border:1px solid #543;padding:2px 6px;cursor:pointer;';
    auto.onclick = () => wx.auto(!wx.autoOn);
    box.appendChild(auto);
    box.appendChild(info2);
    document.body.appendChild(box);
    setInterval(() => {
      const s = wx.stats();
      info2.textContent = `${LABELS[s.preset] || s.preset}${wx.autoOn ? ' (auto)' : ''} · lluvia ${s.rain.toFixed(2)} · mojado ${s.wet.toFixed(2)} · viento ${s.wind.toFixed(2)} · niebla ${s.fog.toFixed(2)} · ${s.cpuMs.toFixed(2)} ms · transición ${trans} s`;
    }, 250);
  }
  return info;
});
