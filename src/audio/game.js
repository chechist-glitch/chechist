// AZAHAR audio - the SOUND OF THE GAME: wires src/audio onto a running game. It owns the audio object (created at
// once, started at the first click or key), listens to the game's bus, to the destruction and to the arsenal, places
// the street's emitters and keeps them moving, and drives the listener, the space and the slow motion.
//
//   const sound = attachGameAudio(engine, game, { destruct, gear, info, options, mode });   (src/dev/play_entry.js)
//   sound.audio          the audio object (src/audio/audio.js); the options menu sets its volumes
//   game.sound           the same object (wheel.js leaves its own hum to it)
//   mode 'log'           captures (tools/sound.cjs film): nothing plays; every call to the sound is logged with the
//                        game time, and sound.renderLog(from, to) renders it offline on a fresh engine -> sound.wav
//
// WHAT HEARS WHAT
//   bus      shoot -> 'shot'; impact -> 'impact' by the target's material; jump, land, slide, grab, mantle, step ->
//            the player's foley (surface from the room, the platform or the wet street; rubble under the feet);
//            pop / ignite (forwarded by the destruction) -> a light dying / fire catching (a fire emitter that
//            burns down); vehicle-stopped -> a crash and, often, a car alarm; enter / exit -> the door; roomWrecked
//            -> that venue's front is open
//   destruct explode -> layered blast; break -> by material (where the last hit landed); its physics' landings
//            (sys.onLand) -> rubble settling; a storey falling (sys.onCollapse) -> the collapse
//   arsenal  the powers' fire (only when they really fire: not on cooldown), the physical weapons' fire / release,
//            and their state polled every frame (the harpoon's winch, the magnet's hold, the saw's disc)
//   wheel    open / close (a whoosh, a drone, the street slowed and dulled), the lit entry, the pick
//   player   the listener (the camera's x, the player's height and plane), the coat (rustles when the body turns or
//            jolts), climbing, the gadgets' hum
// EMITTERS   neon signs and screens, air conditioners, fans and vending machines (destruction targets, by name),
//            the venues (info.shops: club, bar, arcades, noodles ...), rain on glass, metal and tarps along the
//            facades, gutters, the market's murmur, every car and hover car on the road, the flyers in the sky.

import { createAudio } from './audio.js';
import { renderLog } from './film.js';
import { MATERIAL_LIST, materialOfName } from '../destruct/materials.js';

const FACADE_Z = 38.4;
/** the venues of the street's shops (info.shops[].kind) */
const VENUE = {
  bar: 'bar', club: 'club', recreativos: 'arcade', salon: 'pachinko', fideos: 'noodle', super: 'shop', kiosco: 'shop',
  farmacia: 'shop', clinica: 'shop', lavanderia: 'laundry', taller: 'garage', capsulas: 'hotel',
};
/** what the floor of each kind of room is */
const FLOOR = { bar: 'wood', fideos: 'wood', club: 'wood', taller: 'concrete', capsulas: 'tile' };
/** bigger rooms ring longer */
const HALLS = { club: 1, recreativos: 1, salon: 1, super: 1 };
/** materials by kind of target, when nothing else tells */
const KIND_MAT = { building: 'ladrillo', vehicle: 'chapa', sign: 'neon', screen: 'pantalla', cloth: 'tela', explosive: 'metal', fixture: 'metal', prop: 'madera' };

/**
 * @param {Object} engine   the render engine (scene, camera)
 * @param {Object} game     createGame(...)
 * @param {Object} [o]
 * @param {Object} [o.destruct]  attachDestruction(...) (its .destruct is the system)
 * @param {Object} [o.gear]      attachPhysicalWeapons(...) (harpoon, magnet, hammer, disc)
 * @param {Object} [o.info]      buildMarket()'s info (shops)
 * @param {Object} [o.options]   the options menu (its weather: the storm)
 * @param {string} [o.mode]      'log' for captures (see the header)
 * @param {number} [o.seed]
 */
export function attachGameAudio(engine, game, o = {}) {
  const seed = o.seed === undefined ? 7 : o.seed;
  const logMode = o.mode === 'log';
  const real = createAudio({ seed });
  const clock = () => game.time || 0;
  const audio = logMode ? recorder(real, clock) : real;
  const D = o.destruct && o.destruct.destruct, sys = D && D._sys;
  const scene = engine.scene, player = game.player;
  const rooms = game.rooms;

  // ---------------------------------------------------------------------------------------------- emitters
  const E = [];                                         // every emitter the glue made
  const add = (opts) => { const em = audio.addEmitter(opts); em._last = {}; E.push(em); return em; };
  /** sets fields of an emitter (logged in log mode when they really changed) */
  function set(em, fields) {
    let ch = null;
    for (const k in fields) {
      const v = fields[k], w = em[k];
      if (v === w) continue;
      if (typeof v === 'number' && typeof w === 'number' && Math.abs(v - w) < (k === 'x' ? 0.75 : 0.008)) continue;
      em[k] = v;
      (ch || (ch = {}))[k] = v;
    }
    if (ch && logMode) audio.setEmitterLog(em, ch);
  }
  const drop = (em) => { const i = E.indexOf(em); if (i >= 0) E.splice(i, 1); if (audio.removeEmitter) audio.removeEmitter(em); else em.remove(); };

  // the street's things, from the destruction's targets (by kind and by name)
  const byTarget = new Map();
  if (D) {
    let nNeon = 0, nAc = 0;
    const seen = new Set();
    for (const t of D.targets) {
      if (t.zBase > 160 || t.popped) continue;
      const name = String(t.name || '').toLowerCase();
      const cx = (t.X0 + t.X1) / 2, cy = (t.Y0 + t.Y1) / 2, cz = (t.zFront + t.zBase) / 2;
      let type = null;
      if ((t.kind === 'sign' || t.kind === 'screen') && nNeon < 48) type = 'neon';
      else if (/(^|-)(ac|aire)(-|$)|acondicionado/.test(name) && nAc < 14) type = 'ac';
      else if (/ventil|extractor/.test(name) && nAc < 14) type = 'fan';
      else if (/expendedora|vending/.test(name) && nAc < 14) type = 'vending';
      if (!type) continue;
      const key = t.group || t;
      if (seen.has(key)) continue;
      seen.add(key);
      if (type === 'neon') nNeon++; else nAc++;
      const em = add({ type, x: cx, y: cy, z: cz, room: roomAt(cx, cz), gain: type === 'neon' ? 0.8 + 0.4 * Math.min(1, (t.X1 - t.X0) / 80) : 1 });
      byTarget.set(key, em);
    }
  }
  // the venues: what goes on inside each shop, through its walls and its door
  const venues = new Map();
  for (const s of (o.info && o.info.shops) || []) {
    const kind = VENUE[s.kind];
    if (!kind) continue;
    const x = (s.x0 + s.x1) / 2, door = s.doorX !== undefined ? s.doorX + (s.doorW || 0) / 2 : x;
    audio.setVenue(s.id, { door, open: 0 });
    venues.set(s.id, add({ type: 'venue', kind, x, y: 30, z: FACADE_Z + Math.min(60, (s.maxDepth || 80) * 0.4), room: s.id, gain: 1 }));
    // rain on its window
    add({ type: 'rainSurface', surface: 'glass', x, y: 45, z: FACADE_Z - 2, gain: 0.8 });
  }
  // the street furniture of the rain: metal and tarp over the pavement, gutters down the facades
  {
    const shops = (o.info && o.info.shops) || [];
    const x0 = shops.length ? shops[0].x0 : -600, x1 = shops.length ? shops[shops.length - 1].x1 : 2400;
    let k = 0;
    for (let x = x0 + 80; x < x1; x += 290) add({ type: 'rainSurface', surface: (k++ % 3 === 2) ? 'tarp' : 'metal', x, y: 92, z: 24, gain: 0.9 });
    for (let x = x0 + 200; x < x1; x += 430) add({ type: 'gutter', x, y: 4, z: 34, gain: 0.9 });
    // the market's murmur along the pavement, and people round the doors of the places that have them
    for (let x = x0 + 400; x < x1; x += 900) add({ type: 'crowd', x, y: 30, z: 26, intensity: 0.4, gain: 0.8 });
    for (const s of shops) {
      if (!/^(bar|club|fideos|recreativos|salon|kiosco)$/.test(s.kind)) continue;
      const door = s.doorX !== undefined ? s.doorX + (s.doorW || 0) / 2 : (s.x0 + s.x1) / 2;
      add({ type: 'crowd', x: door, y: 30, z: 18, intensity: s.kind === 'club' || s.kind === 'bar' ? 0.7 : 0.45 });
    }
    // air conditioners and fans on the low storeys' facades (one in two storeys, at a seeded spot), and the vending
    // machine of the parkour course (the solid by the stair: about 60 px tall, a machine's width)
    let k2 = 0;
    for (const f of (o.info && o.info.floors) || []) {
      if (!(f.y0 < 260) || f.x1 - f.x0 < 60 || (k2++ % 2)) continue;
      const u = ((k2 * 0.618) % 1) * 0.7 + 0.15;
      add({ type: k2 % 5 === 0 ? 'fan' : 'ac', x: f.x0 + (f.x1 - f.x0) * u, y: f.y0 + 22, z: (f.zFacade || FACADE_Z) - 2 });
    }
    for (const s of (game.world && game.world.solids) || []) {
      if (s.y0 === 0 && s.y1 > 45 && s.y1 < 90 && s.x1 - s.x0 > 20 && s.x1 - s.x0 < 50 && s.x0 > 700 && s.x0 < 1000) { add({ type: 'vending', x: (s.x0 + s.x1) / 2, y: 30, z: 0 }); break; }
    }
  }
  // the traffic: one emitter per vehicle (its voice only exists near the camera)
  const cars = [], flies = [];
  function addTraffic() {
    const traffic = game.traffic;
    if (!traffic || cars.length) return;
    for (const v of traffic.vehicles || []) {
      const hover = v.model === 'hover';
      cars.push({ v, em: add({ type: hover ? 'hover' : 'car', model: v.model, electric: !!(v.o && (v.o.ev || v.o.neon)), x: v.X, y: v.y + 8, z: v.layer.z, vx: v.dir * v.speed, speed: v.speed, gain: hover ? 1 : 1 }) });
    }
    for (const f of traffic.fliers || []) {
      const z = f.L ? f.L.z : 600;
      flies.push({ v: f, em: add({ type: 'flyer', x: f.X, y: f.y, z, vx: f.dir * f.speed, gain: z < 0 ? 0.8 : 1.4 }) });
    }
  }
  // the player's gadgets
  const gadget = add({ type: 'gadget', x: player.x, y: player.y + 34, z: 0, intensity: 0 });

  // ---------------------------------------------------------------------------------------------- helpers
  /** the shop whose room is at (x, z) (z behind the facade), or null */
  function roomAt(x, z) {
    if (!(z >= FACADE_Z - 1)) return null;
    for (const s of (o.info && o.info.shops) || []) if (x >= s.x0 && x <= s.x1) return s.id;
    return null;
  }
  const matCache = new WeakMap();
  /** the material of a destruction target (forced, its rule, its name, its texels, its kind) */
  function matOf(t) {
    if (!t) return null;
    let m = matCache.get(t);
    if (m) return m;
    if (t.forced && MATERIAL_LIST[t.forced]) m = MATERIAL_LIST[t.forced].name;
    if (!m && t.rule && t.rule.base && MATERIAL_LIST.some((q) => q.name === t.rule.base)) m = t.rule.base;
    if (!m) m = materialOfName(t.name);
    if (!m && t.mat && t.mat.length) {
      const h = new Uint32Array(MATERIAL_LIST.length);
      const step = Math.max(1, Math.floor(t.mat.length / 400));
      for (let i = 0; i < t.mat.length; i += step) h[t.mat[i]]++;
      let best = 0;
      for (let i = 1; i < h.length; i++) if (h[i] > h[best]) best = i;
      if (best > 0) m = MATERIAL_LIST[best].name;
    }
    if (!m) m = KIND_MAT[t.kind] || 'hormigon';
    matCache.set(t, m);
    return m;
  }
  const P = () => ({ x: player.x, y: player.y, z: game.planeZ || 0, room: rooms && rooms.phase !== 'street' && rooms.current ? rooms.current.slot.id : null });
  const here = () => (rooms && rooms.phase !== 'street' && rooms.current ? rooms.current.slot.id : null);
  /** what the player stands on */
  function surface() {
    if (rooms && rooms.phase !== 'street' && rooms.current) return FLOOR[rooms.current.slot.kind] || 'tile';
    if (game.heights && game.heights.room) return 'tile';
    if (player.y > 4) {
      for (const p of (game.world && game.world.platforms) || []) {
        if (player.x >= p.x0 && player.x <= p.x1 && Math.abs(player.y - p.y) < 6) return /pasarela|fireEscape|andamio|scaffold|mirador/.test(p.kind || '') ? 'metal' : 'concrete';
      }
      return 'metal';
    }
    return 'concrete';
  }
  const wetness = () => (rooms && rooms.phase !== 'street' ? 0 : 0.35 + 0.65 * Math.min(1, (scene.rain.intensity || 0) / 0.6));
  // rubble on the ground (where pieces came to rest), for the crunch under the feet
  const rubble = new Float32Array(256 * 2);
  let nRubble = 0;
  const onRubble = () => {
    const z = game.planeZ || 0;
    for (let i = 0; i < Math.min(nRubble, 256); i++) if (Math.abs(rubble[2 * i] - player.x) < 18 && Math.abs(rubble[2 * i + 1] - z) < 24) return true;
    return false;
  };
  const tr = (name, op) => audio.trigger(name, op);
  /** a setter called only when its arguments change (the log keeps only changes) */
  const lastPut = {};
  const put = (name, ...a) => { const k = a.join(','); if (lastPut[name] !== k) { lastPut[name] = k; audio[name](...a); } };

  // ---------------------------------------------------------------------------------------------- the bus
  const bus = game.bus;
  let lastHit = null;
  bus.on('shoot', (e) => { tr('shot', { x: e.x, y: e.y, z: e.z, room: here() }); gadgetK = Math.min(1, gadgetK + 0.15); });
  bus.on('impact', (e) => {
    lastHit = { x: e.x, y: e.y, z: e.z, t: clock() };
    const mat = e.target ? matOf(e.target) : e.surface === 'floor' ? 'asfalto' : 'hormigon';
    tr('impact', { x: e.x, y: e.y, z: e.z, mat, surface: e.surface, energy: e.energy, room: roomAt(e.x, e.z) });
  });
  bus.on('step', (e) => tr('step', { x: e.x, y: e.y, z: e.z, room: here(), run: !!e.run, surface: surface(), wet: wetness(), debris: onRubble() }));
  bus.on('jump', (e) => tr('jump', { ...P(), kind: e.kind, surface: surface() }));
  bus.on('land', (e) => tr('land2', { ...P(), k: e.k, roll: !!e.roll, surface: surface(), wet: wetness(), debris: onRubble() }));
  bus.on('slide', () => tr('slide', { ...P(), wet: wetness() }));
  let grabKind = '';
  bus.on('grab', (e) => { grabKind = e.kind || ''; tr('grab', { ...P(), kind: grabKind }); });
  bus.on('mantle', () => tr('mantle', P()));
  bus.on('enter', (e) => { if (e.shop) tr('door', { x: e.shop.doorX || player.x, gain: 0.7, creak: true }); });
  bus.on('exit', (e) => { if (e.shop) tr('door', { x: e.shop.doorX || player.x, gain: 0.6, creak: false }); });
  bus.on('roomWrecked', (e) => { if (e.shop && venues.has(e.shop.id)) audio.setVenue(e.shop.id, { door: e.shop.doorX || 0, open: 1 }); });
  // (the destruction keeps 'pop' and 'ignite' to itself unless it was made with the bus: listen to it directly)
  (D || bus).on('pop', (e) => {
    const t = e.target;
    if (!t) return;
    const x = (t.X0 + t.X1) / 2, y = (t.Y0 + t.Y1) / 2, z = (t.zFront + t.zBase) / 2;
    tr('pop', { x, y, z, room: roomAt(x, z) });
    const em = byTarget.get(t.group || t) || byTarget.get(t);
    if (em) { byTarget.delete(t.group || t); drop(em); }
  });
  // fires: a fire emitter per blaze (merged), burning down over ~10 s unless fed again
  const fires = [];
  (D || bus).on('ignite', (e) => {
    const now = clock();
    tr('ignite', { x: e.x, y: e.y, z: e.z, room: roomAt(e.x, e.z) });
    let f = fires.find((q) => Math.abs(q.x - e.x) < 90 && Math.abs(q.z - e.z) < 40);
    if (!f) {
      if (fires.length >= 6) { const old = fires.shift(); drop(old.em); }
      f = { x: e.x, y: e.y, z: e.z, k: 0, until: 0, em: add({ type: 'fire', x: e.x, y: e.y, z: e.z, room: roomAt(e.x, e.z), intensity: 0 }) };
      fires.push(f);
    }
    f.k = Math.min(1.2, f.k + 0.4);
    f.until = now + 10;
  });
  // cars hit: a crash, and often an alarm going off for a while
  const alarms = [];
  bus.on('vehicle-stopped', (e) => {
    const v = e.vehicle;
    if (!v) return;
    const x = v.X, y = (v.y || 0) + 12, z = v.layer ? v.layer.z : -72;
    tr('crash', { x, y, z });
    const c = cars.find((q) => q.v === v);
    if (c) set(c.em, { stopped: true, speed: 30, gain: 0.45 });
    if (alarmRng() < 0.6) alarms.push({ until: clock() + 10 + 6 * alarmRng(), em: add({ type: 'alarm', x, y, z, gain: 0.9 }) });
  });
  let ar = (seed * 2654435761) >>> 0;
  const alarmRng = () => { ar = (Math.imul(ar ^ (ar >>> 15), 2246822507) + 0x9e3779b9) >>> 0; return ar / 4294967296; };

  // ---------------------------------------------------------------------------------------------- destruction
  const lands = [];                                     // this frame's landings, the hardest few
  if (D) {
    D.on('explode', (e) => {
      lastHit = { x: e.x, y: e.y, z: e.z, t: clock(), r: e.radius || 60 };
      tr('explode', { x: e.x, y: e.y, z: e.z, energy: e.energy, radius: e.radius, room: roomAt(e.x, e.z) });
      gadgetK = Math.min(1, gadgetK + 0.3);
    });
    D.on('break', (e) => {
      const t = e.target;
      const mat = (e.material && e.material.name) || matOf(t) || 'hormigon';
      let x, y, z;
      const h = lastHit, near = h && clock() - h.t < 0.12;
      if (t) {
        if (near && h.x >= t.X0 - 20 && h.x <= t.X1 + 20) { x = h.x; y = h.y; z = h.z; }
        else { x = (t.X0 + t.X1) / 2; y = (t.Y0 + t.Y1) / 2; z = (t.zFront + t.zBase) / 2; }
      } else if (near) { x = h.x; y = h.y; z = h.z; } else return;
      tr('break', { x, y, z, mat, count: e.count || 1, room: roomAt(x, z) });
    });
    if (sys) {
      sys.onLand = (x, y, z, m, impact, size) => {
        if (lands.length < 24) lands.push({ x, y, z, mat: (MATERIAL_LIST[m] || MATERIAL_LIST[1]).name, impact, size });
        else if (impact > lands[23].impact) lands[23] = { x, y, z, mat: (MATERIAL_LIST[m] || MATERIAL_LIST[1]).name, impact, size };
        const i = nRubble++ & 255;
        rubble[2 * i] = x; rubble[2 * i + 1] = z;
      };
      sys.onCollapse = (x, y, z, width) => tr('collapse', { x, y, z, width });
    }
  }

  // ---------------------------------------------------------------------------------------------- the arsenal
  let gadgetK = 0;
  const gear = o.gear || {};
  function wrapArsenal() {
    const ars = game.arsenal;
    if (!ars) return;
    for (const w of ars.list) {
      if (w._sound) continue;
      w._sound = true;
      const id = w.id, fire = w.fire, release = w.release;
      if (/^poder-/.test(id) && fire) {
        w.fire = (c) => {
          const r = fire(c);
          if (r !== false) {
            const T = c.target || {};
            tr('power', { id, x: T.x === undefined ? c.x : T.x, y: T.y === undefined ? c.y : T.y, z: T.z === undefined ? c.z : T.z, px: c.x, py: c.y, pz: c.z,
              dir: c.facing || 1, dur: rooms && rooms.phase !== 'street' ? 0.62 : 1.35, room: here() });
            gadgetK = 1;
          }
          return r;
        };
      } else if (['arpon', 'iman', 'mazo', 'onda', 'sierra'].indexOf(id) >= 0) {
        if (fire) w.fire = (c) => { const r = fire(c); if (r !== false) tr('weapon', { id, phase: id === 'mazo' ? 'charge' : 'fire', x: c.x, y: c.y, z: c.z, room: here() }); return r; };
        if (release && (id === 'iman' || id === 'mazo' || id === 'arpon')) {
          w.release = (c) => {
            const was = id === 'iman' ? gear.magnet && gear.magnet.on : id === 'mazo' ? gear.hammer && gear.hammer.on : gear.harpoon && gear.harpoon.state !== 'idle';
            const k = gear.hammer ? gear.hammer.charge || 0 : 0;
            const r = release(c);
            if (was) tr('weapon', { id, phase: 'release', x: c.x, y: c.y, z: c.z, k: Math.min(1, k), room: here() });
            return r;
          };
        }
      }
    }
  }
  // what the physical weapons do over time
  const tools = { winch: null, magnet: null, saw: null };
  let harpoonState = 'idle', discVy = 0;
  function toolTick() {
    const H = gear.harpoon, M = gear.magnet, Dk = gear.disc;
    const p = P();
    if (H) {
      if (H.state !== harpoonState) {
        if ((H.state === 'pull' || H.state === 'swing') && harpoonState === 'fly') tr('weapon', { id: 'arpon', phase: 'bite', x: H.x, y: H.y, z: H.z, room: here() });
        harpoonState = H.state;
      }
      const k = H.state === 'pull' ? 1 : H.state === 'swing' ? 0.35 : H.state === 'fly' ? 0.6 : 0;
      tools.winch = toolEm(tools.winch, k > 0, 'winch', p, k);
    }
    if (M) tools.magnet = toolEm(tools.magnet, !!M.on, 'magnet', p, Math.min(1, 0.25 + (M.n || 0) / 14));
    if (Dk) {
      tools.saw = toolEm(tools.saw, !!Dk.on, 'saw', { x: Dk.x, y: Dk.y, z: Dk.z, room: here() }, sawLoad);
      if (Dk.on && discVy < 0 && Dk.vy > 0) tr('weapon', { id: 'sierra', phase: 'bounce', x: Dk.x, y: Dk.y, z: Dk.z, room: here() });
      discVy = Dk.vy || 0;
    }
    sawLoad *= 0.85;
  }
  let sawLoad = 0;
  // the disc bites: a break around it loads the motor (it drops and grinds)
  if (D) D.on('break', (e) => { const Dk = gear.disc, t = e.target; if (Dk && Dk.on && t && Dk.x > t.X0 - 30 && Dk.x < t.X1 + 30) sawLoad = Math.min(1, sawLoad + 0.35); });
  function toolEm(em, on, type, at, k) {
    if (on && !em) em = add({ type, x: at.x, y: at.y + 30, z: at.z, room: at.room, intensity: k });
    if (em) {
      if (on) set(em, { x: at.x, y: at.y + (type === 'saw' ? 0 : 30), z: at.z, intensity: k });
      else { drop(em); em = null; }
    }
    return em;
  }

  // ---------------------------------------------------------------------------------------------- every frame
  let lastVx = 0, lastVy = 0, jolt = 0, lastRustle = -1, lastClimb = -1, lastSpace = '', wheelOpen = false, wheelHover = -1, arsIdx = -1;
  function sync() {
    const now = clock();
    addTraffic();
    wrapArsenal();
    const cam = engine.camera || {};
    const pz = game.planeZ || 0;
    put('setListener', Math.round((cam.x === undefined ? player.x : cam.x) * 2) / 2, Math.round(player.y + 30), Math.round(pz * 2) / 2, Math.round((cam.zoom || 1) * 200) / 200);
    // the space: the street, a room (small or big), the corridors of the upper storeys
    let space = 'street', inside = null;
    if (rooms && rooms.phase !== 'street' && rooms.current) {
      const s = rooms.current.slot, info = (rooms.current.room && rooms.current.room.info) || {};
      space = HALLS[s.kind] || (info.storeys || 1) > 1 ? 'hall' : 'room';
      inside = s.id;
    } else if (game.heights && game.heights.room) { space = 'hall'; inside = 'storey'; }
    const key = space + ':' + inside;
    if (key !== lastSpace) { lastSpace = key; audio.setSpace(space, inside); }
    put('setRain', Math.round(Math.min(1, (scene.rain.intensity || 0) / 0.6) * 200) / 200);
    put('setWind', Math.round(Math.min(1, Math.abs(scene.rain.wind || 0) * 2.2) * 100) / 100);
    const opt = typeof o.options === 'function' ? o.options() : o.options;
    put('setStorm', !!(opt && opt.values && opt.values.weather === 'storm'));
    put('setTimeScale', Math.round((game.wheel ? game.wheel.timeScale : 1) * 100) / 100);
    // the traffic
    for (const c of cars) { const v = c.v; set(c.em, { x: v.X, y: v.y + 8, z: v.layer.z, vx: v.stopped ? 0 : v.dir * v.speed }); }
    for (const c of flies) { const v = c.v; set(c.em, { x: v.X, y: v.y }); }
    // fires burning down, alarms running out
    for (let i = fires.length - 1; i >= 0; i--) {
      const f = fires[i], left = f.until - now;
      const k = left <= 0 ? 0 : f.k * Math.min(1, left / 5);
      set(f.em, { intensity: k });
      if (left <= 0) { drop(f.em); fires.splice(i, 1); }
    }
    for (let i = alarms.length - 1; i >= 0; i--) if (now > alarms[i].until) { drop(alarms[i].em); alarms.splice(i, 1); }
    // the rubble that landed this frame
    if (lands.length) {
      for (const l of lands) tr('land', { x: l.x, y: l.y, z: l.z, mat: l.mat, impact: l.impact, size: l.size, room: roomAt(l.x, l.z) });
      lands.length = 0;
    }
    toolTick();
    // the player: the coat when the body jolts or turns, the hands and feet climbing, the gadgets
    const dvx = player.vx - lastVx, dvy = player.vy - lastVy;
    lastVx = player.vx; lastVy = player.vy;
    jolt = jolt * 0.8 + Math.abs(dvx) + 0.4 * Math.abs(dvy);
    if (jolt > 90 && now - lastRustle > 0.12) { lastRustle = now; tr('rustle', { ...P(), k: Math.min(0.24, jolt / 900) }); jolt *= 0.3; }
    const climbing = player.mode === 'climb' || (player.mode === 'hang' && Math.abs(player.vx) > 8);
    if (climbing && (Math.abs(player.vy) > 6 || Math.abs(player.vx) > 8) && now - lastClimb > 0.3) { lastClimb = now; tr('climb', { ...P(), kind: grabKind }); }
    gadgetK *= 0.985;
    set(gadget, { x: player.x, y: player.y + 34, z: pz, room: here(), intensity: Math.min(1, gadgetK + Math.abs(player.vx) / 900) });
    // the weapon menu
    const W = game.wheel;
    if (W) {
      if (W.open !== wheelOpen) { wheelOpen = W.open; tr('ui2', { kind: wheelOpen ? 'wheelOpen' : 'wheelClose' }); tr('wheel', { on: wheelOpen }); }
      if (wheelOpen && W.hover !== undefined && W.hover !== wheelHover) { if (wheelHover >= 0) tr('ui2', { kind: 'wheelHover' }); wheelHover = W.hover; }
      if (!wheelOpen) wheelHover = -1;
    }
    if (game.arsenal && game.arsenal.index !== arsIdx) {
      if (arsIdx >= 0) { tr(wheelOpen || (W && W.k > 0.05) ? 'ui2' : 'gadget', wheelOpen || (W && W.k > 0.05) ? { kind: 'wheelPick' } : { ...P(), kind: 'charge' }); }
      arsIdx = game.arsenal.index;
    }
  }

  // ---------------------------------------------------------------------------------------------- running
  const sound = {
    audio,
    /** (log mode) the calls, renderLog(from, to) -> { report }, then .wav (base64) */
    log: logMode ? audio.log : null,
    wav: null,
    /** (live) what the sound costs the main thread per frame, ms (the mixing itself runs on the audio thread) */
    cpuMs: 0,
    async renderLog(from = 0, to = 10, opts = {}) {
      const r = await renderLog(audio.log, from, to, { seed, sampleRate: opts.sampleRate });
      sound.wav = r.wav;
      return { report: r.report };
    },
  };
  game.sound = sound;
  if (game.weapon) game.weapon.onWhoosh = (pan, near) => tr('flyby', { pan, near });
  if (logMode) {
    // captures: the game's own clock, 30 times per (game) second
    let acc = 0;
    game.abilities.push({ name: 'sonido', update(dt) { acc += dt; if (acc >= 1 / 30) { acc = 0; sync(); } } });
    if (typeof window !== 'undefined') window.__sound = sound;
  } else {
    // live: the sound starts with the first click or key (browsers allow it only then); it follows the real frames
    const wake = () => {
      real.start();
      window.removeEventListener('pointerdown', wake, true);
      window.removeEventListener('keydown', wake, true);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', wake, true);
      window.addEventListener('keydown', wake, true);
      const frame = () => {
        requestAnimationFrame(frame);
        if (!real.started) return;
        const t0 = performance.now();
        sync();
        real.update();
        sound.cpuMs += (performance.now() - t0 - sound.cpuMs) * 0.05;      // main-thread cost per frame (smoothed)
      };
      requestAnimationFrame(frame);
      // the sound's assets are made now, behind the loading screen (its last steps), so the first click is instant
      if (!real.started) real.prepare(48000);
    }
  }
  return sound;
}

/**
 * The audio object of a capture: every call is logged with the game time (and applied to the real object's state,
 * which never starts), so the film can be rendered offline afterwards.
 */
function recorder(real, clock) {
  const log = [];
  let ids = 0;
  const rec = (...call) => log.push({ t: clock(), call });
  const pass = (name) => (...a) => { rec(name, ...a); return real[name](...a); };
  return {
    log,
    get started() { return false; },
    get muted() { return real.muted; },
    get state() { return real.state; },
    start: () => Promise.resolve(false),
    prepare: () => Promise.resolve(),
    update() {},
    stats: () => real.stats(),
    musicInfo: () => null,
    setListener: pass('setListener'), setMuted: pass('setMuted'), setVolume: pass('setVolume'), setRain: pass('setRain'),
    setShelter: pass('setShelter'), setMusic: pass('setMusic'), setBusVolume: pass('setBusVolume'), setSpace: pass('setSpace'),
    setTimeScale: pass('setTimeScale'), setWind: pass('setWind'), setStorm: pass('setStorm'), setVenue: pass('setVenue'),
    duck() {},
    trigger(name, op) { rec('trigger', name, op ? { ...op } : {}); return true; },
    addEmitter(op) {
      const id = 'e' + ids++;
      const em = real.addEmitter(op);
      em._id = id;
      rec('addEmitter', { ...op, id });
      return em;
    },
    setEmitterLog(em, fields) { rec('setEmitter', em._id, fields); },
    removeEmitter(em) { rec('removeEmitter', em._id); em.remove(); },
  };
}
