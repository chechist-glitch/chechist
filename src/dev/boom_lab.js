// AZAHAR dev - the EXPLOSION LAB, installed on the playable street (play_entry.js) as soon as the game exists. Imported
// by boom_lab_entry.js BEFORE play_entry.js: it catches window.__azahar the moment play_entry sets it.
//
// URL parameters (plus every parameter of play_entry.js: x, q, ui=0, manual=1 ...):
//   boom=A..F      the proposal (src/destruct/booms/*); boom=0 = the explosion the game has today (destruct.explode);
//                  boom=none = no blast (the street as it is: shadow comparisons)
//   t0=1           game time of the blast (s)            t=<s>  (with manual=1) draw the frame t seconds after the blast
//   loop=1         live: a blast every `every` seconds (default 4.5), cycling A..F with loop=all
//   bx=-100 bz=0   where: x from the player, depth (world px; the pavement is -16 .. 38)
//   sombras=1      more casters (people, traffic, furniture, the blocks: src/destruct/booms/shadows.js); 0 = as today
//   luces=0        1 = the strongest street lights in front of the facades cast shadows too
//   escala=1.3     size of the blasts (kit.scale)
//   duck=1         0 = no dimming of the rest of the scene during the flash
// window.__azahar.boom = { kit, fire(key), stats(), shadows }.

import { BOOMS, createBoomKit } from '../destruct/booms/index.js';
import { moreShadows } from '../destruct/booms/shadows.js';

const params = new URLSearchParams(location.search);
const num = (k, d) => (params.has(k) && isFinite(Number(params.get(k))) ? Number(params.get(k)) : d);
let az = null;
Object.defineProperty(window, '__azahar', {
  configurable: true,
  get() { return az; },
  set(v) { az = v; try { install(v); } catch (e) { console.error('[boom] ' + (e.stack || e)); } },
});

// t=<s> with manual=1: the page is ready only once it has drawn the frame t seconds after the blast
if (params.has('t') && params.get('manual') === '1') {
  let rd = false;
  Object.defineProperty(window, '__ready', { configurable: true, get() { return rd; },
    set(v) { if (v && az) az.at(num('t0', 1) + num('t', 0)); rd = v; } });
}

function install(A) {
  const { engine, game } = A;
  const scene = engine.scene;
  const kit = createBoomKit(engine, { seed: num('seed', 7), scale: num('escala', 1.3) });
  const key = (params.get('boom') || 'A').toUpperCase();
  const T0 = num('t0', 1), every = num('every', 4.5), loop = params.get('loop');
  const shadows = params.get('sombras') === '0' ? null : moreShadows(engine, { casters: true, lights: params.get('luces') === '1' });
  const noDuck = params.get('duck') === '0';
  let next = T0, k = 0, last = null;
  const order = Object.keys(BOOMS);
  const where = () => ({ x: game.player.x + num('bx', -100), y: 0, z: num('bz', 0) });

  function fire(which) {
    const w = where();
    last = { key: which, t: game.time, ...w };
    if (which === '0') {
      A.destruct.destruct.explode({ x: w.x, y: w.y + 6, z: w.z, radius: 64, energy: 100 });
      return;
    }
    const B = BOOMS[which];
    if (!B) { console.error('[boom] no proposal ' + which); return; }
    const r = B.fn(kit, w.x, w.y, w.z, {});
    if (r && r.shake && game.cameraHit) game.cameraHit({ shake: r.shake * 0.6, zoom: 0.01 });
  }

  scene.onUpdate((time, dt) => {
    if (time >= next && key !== 'NONE') {
      const which = loop === 'all' ? order[k++ % order.length] : key;
      fire(which);
      next = loop ? next + every : Infinity;
    }
    kit.update(dt);
    if (noDuck) engine.post.duck = 0;
    if (shadows) shadows.update();
  });

  A.boom = {
    kit, fire, shadows, get last() { return last; },
    stats() { const s = engine.stats; return { drawCalls: s.drawCalls, lonchas: s.lonchas, lights: s.lights, casters: s.casters, blocks: kit.blocks.length, duck: engine.post.duck || 0, frameMs: s.frameMs }; },
  };

  // live page: buttons
  if (params.get('manual') !== '1' && params.get('ui') !== '0') {
    const bar = document.createElement('div');
    bar.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:9;display:flex;gap:4px;font:12px monospace;';
    for (const kk of ['0', ...order]) {
      const b = document.createElement('button');
      b.textContent = kk === '0' ? 'actual' : kk + ' ' + BOOMS[kk].name;
      b.style.cssText = 'background:#111c;color:#fc8;border:1px solid #fc84;padding:3px 6px;cursor:pointer;';
      b.onclick = (e) => { e.stopPropagation(); fire(kk); };
      bar.appendChild(b);
    }
    document.body.appendChild(bar);
  }
}
