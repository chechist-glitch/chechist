// AZAHAR dev - LIFE AND AMBIENCE test page: the night market (src/world/market.js) with every system of src/life/*
// on top, each one switchable.
//
// URL parameters: the ones of engine_entry.js (x, y, zoom, t, cine, debug, q, hud, ...) plus
//   smoke=0 | people=0 | amb=0 | rain=0 | ground=0 | shade=0 | traffic=0 | street=0 | rooms=0   start with it off
//   panel=1                                                     a small panel of check boxes (on / off at run time)
// Keys: 1..9 toggle the systems in the order of the panel.
// window.__life = the life object (life.set(name, on), life.stats()).
// Example: node tools/shot.cjs --entry src/dev/life_entry.js --out a.png --query "t=3&hud=1" --size 1280x536 --quiet

import { startDev } from './engine_entry.js';
import { buildMarket } from '../world/market.js';
import { installLife, SYSTEMS } from '../life/index.js';

const params = new URLSearchParams(location.search);
const KEYS = { smoke: 'smoke', people: 'people', ambient: 'amb', rain: 'rain', ground: 'ground', shade: 'shade', traffic: 'traffic', street: 'street', rooms: 'rooms' };

startDev((engine) => {
  const info = buildMarket(engine);
  const opts = {};
  for (const k of SYSTEMS) if (params.get(KEYS[k] || k) === '0') opts[k] = false;
  const life = installLife(engine, info, opts);
  window.__life = life;

  const boxes = {};
  if (params.get('panel') === '1') {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;right:6px;top:4px;z-index:9;color:#cfe;font:12px monospace;background:#0008;padding:4px 8px;';
    for (const k of SYSTEMS) {
      const lab = document.createElement('label');
      lab.style.display = 'block';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = life.state[k];
      cb.onchange = () => life.set(k, cb.checked);
      lab.append(cb, ' ' + k);
      el.appendChild(lab);
      boxes[k] = cb;
    }
    document.body.appendChild(el);
  }
  window.addEventListener('keydown', (ev) => {
    const i = '123456789'.indexOf(ev.key);
    if (i < 0 || i >= SYSTEMS.length) return;
    const k = SYSTEMS[i];
    life.set(k, !life.state[k]);
    if (boxes[k]) boxes[k].checked = life.state[k];
  });
  return info;
});
