// AZAHAR audio - THE GAME BRIDGE: the sound of the playable street. It only LISTENS: the game's bus (src/game/events.js),
// the destruction's events, the arsenal's entries (wrapped, not changed), and it reads the game's state every frame.
// Nothing of the game changes because of it.
//
//   const audio = createAudio({ seed: 7, game: true });       // before the load; audio.start() at the first gesture
//   attachGameAudio(audio, { engine, game, destruct, info, options });   // once the game exists
//
// Every frame (engine.scene.onUpdate): the listener (the player: x, height, the depth of the plane they walk on), the
// camera (X on screen -> pan), inside / entering a shop (the street muffled, the room's reverb), slow motion (the
// weapon menu, a camera hit), the camera's REVEAL (the mix opens), the rain and the wind (scene.rain, or a weather
// system if there is one: engine.weather / game.weather), the music's state from a DANGER meter (shots, hits, blasts,
// powers push it up; it falls back in calm).
// Events -> sounds: see the tables below (surfaces of the steps, materials of the hits and the breaks).

import { MATERIAL_LIST } from '../destruct/materials.js';

/** the bank's hit / break sound of each destruction material */
const HIT = {
  ladrillo: 'hitBrick', hormigon: 'hitConcrete', yeso: 'hitConcrete', azulejo: 'hitGlass', cristal: 'hitGlass', metal: 'hitMetal',
  chapa: 'hitSheet', madera: 'hitWood', plastico: 'hitSoft', tela: 'hitSoft', neon: 'hitGlass', pantalla: 'hitGlass', cable: 'hitSheet',
  asfalto: 'hitGround', planta: 'hitSoft', ceramica: 'hitGlass', hielo: 'hitGlass',
};
const BREAK = {
  ladrillo: 'crumble', hormigon: 'crumble', yeso: 'crumble', azulejo: 'shatter', cristal: 'shatter', metal: 'clatter', chapa: 'clatter',
  madera: 'splinter', plastico: 'clatter', tela: 'rip', neon: 'pop', pantalla: 'sparks', cable: 'snap', asfalto: 'crumble', planta: 'rip',
  ceramica: 'shatter', hielo: 'ice',
};
/** the floor of each shop (steps inside) */
const FLOOR = { bar: 'stepWood', fideos: 'stepTile', lavanderia: 'stepTile', clinica: 'stepTile', farmacia: 'stepTile', super: 'stepTile',
  taller: 'stepIn', club: 'stepIn', recreativos: 'stepIn', salon: 'stepIn', kiosco: 'stepTile', capsulas: 'stepWood' };
/** the arsenal: what each entry sounds like (fire / hold loop / release) */
const ARSENAL = {
  arpon: { fire: [['harpoon', 1], ['clank', 0.7, 0.28, 'target']] },
  iman: { hold: 'magnet', release: 'throw' },
  mazo: { holdOnce: 'charge', release: 'slam' },
  onda: { fire: [['wave', 1]] },
  sierra: { fire: [['saw', 0.8, 0, 'loop:1.6'], ['grind', 0.7, 0.35, 'target']] },
  'poder-1': { fire: [['stomp', 1]] },
  'poder-2': { fire: [['fall', 0.9, 0, 'target']] },
  'poder-3': { fire: [['beam', 0.8, 0, 'loop:1.7']] },
  'poder-4': { fire: [['zap', 0.8, 0, 'target'], ['zap', 0.7, 0.25, 'target'], ['strike', 0.9, 0.45, 'target'], ['zap', 0.6, 0.8, 'target']] },
  'poder-5': { fire: [['suck', 1, 0, 'target']] },
  'poder-6': { fire: [['dash', 1]] },
  'poder-telequinesis': { hold: 'tele', release: 'throw' },
  'poder-tornado': { fire: [['gale', 0.9, 0, 'target']] },
  'poder-congelar': { fire: [['freeze', 1, 0, 'target']] },
  'poder-pulso': { fire: [['emp', 1]] },
  'poder-tormenta-local': { fire: [['strike', 0.9, 0.3, 'target'], ['strike', 0.8, 1.4, 'target'], ['zap', 0.7, 2.1, 'target'], ['strike', 0.9, 2.9, 'target']], rain: 4 },
  'poder-granizo': { fire: [['hail', 1, 0, 'target']] },
  'poder-huracan': { fire: [['gale', 1, 0], ['gale', 0.7, 2.5]] },
};

/**
 * @param {Object} audio   createAudio({ game: true })
 * @param {{engine: Object, game: Object, destruct?: Object, info?: Object, options?: Object}} o
 */
export function attachGameAudio(audio, o) {
  const { engine, game } = o;
  const bridge = o.destruct || null, D = bridge && bridge.destruct;
  const bus = game.bus, p = game.player, scene = engine.scene;
  const S = {
    danger: 0, duck: 0, inside: 0, insideId: null, phase: 'street', rainBoost: 0, lastStepSide: 0, climbY: 0,
    lastState: '', wheelOpen: false, optionsOpen: false, view: { t: -1 }, fires: [], grenade: null, cpuMs: 0, frames: 0,
  };
  const off = [];
  const on = (type, fn) => { if (bus) off.push(bus.on(type, fn)); };
  const play = (name, q) => audio.play(name, q);
  const here = (x, y, z) => ({ x, y: y || 0, z: z || 0 });
  const danger = (k) => { S.danger = Math.min(1.6, S.danger + k); };

  // ---- the world the canyon reads (traffic, the street's humming objects) and the shops
  audio.setWorld({
    vehicles: () => (game.traffic && game.traffic.vehicles) || [],
    targets: () => (D && D.targets) || [],
    addEmitter: (q) => audio.addEmitter(q),
  });
  const slots = (o.info && o.info.shops) || [];
  audio.setShops(slots);

  // ---- surfaces of the steps
  const room = () => (S.insideId ? slots.find((s) => s.id === S.insideId) : null);
  function stepSound(x, y) {
    const r = room();
    if (r) return FLOOR[r.kind] || 'stepIn';
    if (S.insideFloor) return 'stepIn';
    if (y > 40) {
      // up on the course's scaffold, a fire escape, the pasarelas: metal; the plaza: concrete
      const plat = game.world && game.world.platforms;
      if (plat && plat.some && plat.some((q) => q.metal)) return 'stepMetal';
      return y > 200 ? 'stepIn' : 'stepMetal';
    }
    // the street is wet: now and then a puddle
    const wet = Math.sin(x * 0.031) + Math.sin(x * 0.0123 + 1.7);
    return wet > 1.25 ? 'stepPuddle' : 'stepWet';
  }

  // ---- the player's body
  on('step', (e) => {
    const name = stepSound(e.x, e.y);
    play(name, { ...here(e.x, e.y, e.z), gain: e.run ? 0.55 : 0.38, rate: e.run ? 1.04 : 1, pitch: 0.06, prio: 1, room: !!S.insideId, near: 200 });
  });
  on('jump', (e) => {
    const name = e.kind === 'wall' ? 'wallkick' : e.kind === 'double' ? 'flip' : 'jump';
    play(name, { ...here(e.x, e.y, game.rooms ? game.rooms.z : 0), gain: 0.5, prio: 1, room: !!S.insideId, near: 200 });
  });
  on('land', (e) => {
    const k = Math.min(1, Math.abs(e.speed || 0) / 700);
    play(e.roll ? 'roll' : 'land', { ...here(e.x, e.y, e.z), gain: 0.3 + 0.6 * k, rate: 1.05 - 0.15 * k, prio: 1, room: !!S.insideId, near: 200 });
    play(stepSound(e.x, e.y), { ...here(e.x, e.y, e.z), gain: 0.4 + 0.3 * k, rate: 0.9, prio: 0, room: !!S.insideId, near: 200 });
  });
  on('slide', (e) => play('slide', { ...here(e.x, e.y, 0), gain: 0.55, prio: 1, room: !!S.insideId, near: 200 }));
  on('grab', (e) => play(/ladder|pipe|escalera|tubo/.test(e.kind || '') ? 'climb' : 'grab', { ...here(e.x, e.y, e.z), gain: 0.5, prio: 1, near: 200 }));
  on('mantle', (e) => play('mantle', { ...here(e.x, e.y, e.z), gain: 0.5, prio: 1, near: 200 }));

  // ---- weapons and hits
  on('shoot', (e) => {
    if (e.weapon && e.weapon !== 'carbine') return;
    play('gun', { ...here(e.x, e.y, e.z), gain: 0.85, pitch: 0.04, prio: 3, echo: S.insideId ? 0 : 0.45, wet: 0.35, room: !!S.insideId, near: 300 });
    play('casing', { x: p.x - p.facing * 10, y: p.y, z: e.z || 0, gain: 0.25, delay: 0.32 + 0.1 * Math.random(), prio: 0, room: !!S.insideId, near: 200 });
    danger(0.08);
  });
  on('impact', (e) => {
    const m = matOf(e.target, e.surface);
    const name = HIT[m] || 'hitConcrete';
    const k = Math.min(1.4, (e.energy || 30) / 40);
    play(name, { ...here(e.x, e.y, e.z), gain: 0.45 * k, prio: 1, room: inRoom(e.z) });
    if ((m === 'metal' || m === 'chapa') && Math.random() < 0.18) play('ric', { ...here(e.x, e.y, e.z), gain: 0.35, prio: 0, delay: 0.02 });
    danger(0.03);
  });
  on('explode', (e) => explosion(e));
  const inRoom = (z) => !!S.insideId && (z || 0) > 20;
  function explosion(e) {
    const E = e.energy || 100, R = e.radius || 60;
    const s = audio.state, d = Math.hypot(e.x - s.listenerX, (e.y - s.listenerY) * 0.7, ((e.z || 0) - s.listenerZ) * 1.2);
    const big = Math.min(1.3, E / 110), near = Math.max(0, 1 - d / 1600);
    const q = { ...here(e.x, e.y, e.z), radius: 4200, near: 250 + R, travel: true, prio: 3, room: inRoom(e.z) };
    if (d < 1400) play('boom', { ...q, gain: 0.95 * big, rate: 1.06 - 0.18 * Math.min(1, E / 200), pitch: 0.06, echo: 0.55, wet: 0.5 });
    play('boomFar', { ...q, gain: (d < 1400 ? 0.45 : 0.9) * big, rate: 0.95, echo: 0.8, wet: 0.8, radius: 9000 });
    if (E >= 60) play('debris', { ...q, gain: 0.55 * big, delay: 0.18 + 0.1 * Math.random(), prio: 1, pitch: 0.08 });
    if (E >= 120) play('debris', { ...q, gain: 0.4 * big, delay: 0.6 + 0.2 * Math.random(), prio: 0, pitch: 0.08, x: e.x + 40 });
    // the music ducks under the blast; a big one near gets the score's hit
    S.duck = Math.max(S.duck, Math.min(1, 0.4 + 0.6 * big) * (0.4 + 0.6 * near));
    if (E >= 90 && d < 1500) audio.hit(Math.min(1, big * (0.5 + 0.5 * near)));
    danger(0.25 + 0.35 * big * near);
  }

  // ---- the destruction's own events: what breaks, by material; neons bursting; fire; the grenade bouncing
  const lastBreak = new Map();
  if (D && D.on) {
    D.on('break', (e) => {
      const t = e.target, mat = e.material ? e.material.name : matOf(t);
      const name = BREAK[mat];
      if (!name) return;
      const now = performance.now(), key = name, prev = lastBreak.get(key) || 0;
      if (now - prev < 70) return;
      lastBreak.set(key, now);
      const pos = t ? { x: (t.X0 + t.X1) / 2, y: (t.Y0 + t.Y1) / 2, z: t.zBase || 0 } : { x: p.x, y: 30, z: 0 };
      const k = Math.min(1, 0.35 + Math.sqrt(e.count || 1) / 10);
      play(name, { ...pos, gain: 0.6 * k, prio: 1, room: inRoom(pos.z), pitch: 0.08 });
      if (mat === 'cable' || mat === 'pantalla') play('sparks', { ...pos, gain: 0.4, prio: 0, delay: 0.05 });
    });
    D.on('pop', (e) => {
      const t = e.target;
      if (!t) return;
      const pos = { x: (t.X0 + t.X1) / 2, y: (t.Y0 + t.Y1) / 2, z: t.zBase || 0 };
      play(t.kind === 'screen' ? 'sparks' : 'pop', { ...pos, gain: 0.7, prio: 2, room: inRoom(pos.z) });
      play('hiss', { ...pos, gain: 0.35, prio: 0, delay: 0.05 });
    });
    D.on('ignite', (e) => {
      play('hitSoft', { ...here(e.x, e.y, e.z), gain: 0.5, rate: 0.6, prio: 1 });   // the whoomp
      S.fires.push({ x: e.x, y: e.y, z: e.z || 0, until: performance.now() + 14000 });
    });
    D.on('bounce', () => {
      const g = S.grenade;
      play('bounce', g ? { x: g.x, y: g.y, z: g.z, gain: 0.55, prio: 1 } : { gain: 0.3, prio: 1 });
    });
  }
  // the grenade: where it was thrown to (the bounces sound there)
  if (D && D.throwGrenade && !D.throwGrenade.__audio) {
    const th = D.throwGrenade;
    D.throwGrenade = (q) => {
      const tf = q.fuse ? Math.max(0.4, q.fuse - 0.6) : 0.8;
      S.grenade = { x: q.x + (q.vx || 0) * tf, y: 10, z: q.z + (q.vz || 0) * tf };
      play('throw', { x: q.x, y: q.y, z: q.z, gain: 0.35, rate: 1.2, prio: 1 });
      return th(q);
    };
    D.throwGrenade.__audio = true;
  }

  // ---- the arsenal: every entry wrapped (fire / hold / release / select)
  const loops = {};
  if (game.arsenal && game.arsenal.list) {
    for (const w of game.arsenal.list) {
      if (w.__audio) continue;
      w.__audio = true;
      const def = ARSENAL[w.id];
      const fire0 = w.fire, hold0 = w.hold, rel0 = w.release, sel0 = w.select;
      w.select = function (...a) { play('uiTick', { gain: 0.35, variant: 1, prio: 2 }); return sel0 ? sel0.apply(this, a) : undefined; };
      if (!def) continue;
      if (fire0) w.fire = function (ctx, ...a) {
        const r = fire0.call(this, ctx, ...a);
        if (r !== false && def.fire) for (const [name, g, delay = 0, where] of def.fire) arsenalSound(name, g, delay, where, ctx);
        if (r !== false) { danger(0.3); if (def.rain) S.rainBoost = Math.max(S.rainBoost, def.rain); }
        return r;
      };
      if (def.hold || def.holdOnce) w.hold = function (dt, ctx, ...a) {
        const r = hold0 ? hold0.call(this, dt, ctx, ...a) : undefined;
        if (def.hold && !loops[w.id]) loops[w.id] = audio.loop(def.hold, { ...posOf(ctx, 'hand'), gain: 0.6 });
        else if (def.hold && loops[w.id]) loops[w.id].set({ ...posOf(ctx, 'target') });
        if (def.holdOnce && !loops[w.id]) { loops[w.id] = { stop() {} }; play(def.holdOnce, { ...posOf(ctx, 'hand'), gain: 0.5, prio: 2, pitch: 0 }); }
        return r;
      };
      if (def.release || def.hold) w.release = function (ctx, ...a) {
        if (loops[w.id]) { loops[w.id].stop(0.2); loops[w.id] = null; }
        if (def.release) arsenalSound(def.release, 0.9, 0, def.release === 'slam' ? 'target' : 'hand', ctx);
        return rel0 ? rel0.call(this, ctx, ...a) : undefined;
      };
    }
  }
  function posOf(ctx, where) {
    const t = ctx && ctx.target;
    if (where === 'target' && t) return { x: t.x, y: t.y, z: t.z || 0 };
    return { x: (ctx && ctx.x) || p.x, y: (ctx && ctx.y) || p.y + 30, z: (ctx && ctx.z) || 0 };
  }
  function arsenalSound(name, g, delay, where, ctx) {
    const pos = posOf(ctx, where === 'target' ? 'target' : 'hand');
    if (where && where.startsWith('loop:')) {
      const dur = +where.slice(5), L = audio.loop(name, { ...pos, gain: g });
      setTimeout(() => L.stop(0.3), dur * 1000);
      return;
    }
    play(name, { ...pos, gain: g, delay, prio: 2, radius: 2600, echo: 0.2 });
  }
  // the grenade of the right button (the game's secondary): the throw is in throwGrenade above

  // ---- shops and the rooms of the upper storeys
  on('enter', (e) => {
    if (e.shop) { S.insideId = e.shop.id; S.insideFloor = false; }
    else { S.insideId = null; S.insideFloor = true; }
    audio.trigger('door', { x: p.x, gain: 0.5, creak: false });
  });
  on('exit', () => { S.insideId = null; S.insideFloor = false; audio.trigger('door', { x: p.x, gain: 0.4, creak: false }); });

  // ---- every frame
  let lastT = performance.now();
  function frame() {
    const t0 = performance.now(), dt = Math.min(0.1, (t0 - lastT) / 1000);
    lastT = t0;
    if (!audio.started) return;
    const s = audio.state, rooms = game.rooms;
    // the listener: the player, at the depth of the plane under them
    const z = rooms ? rooms.z || 0 : 0;
    audio.setListener3(p.x, p.y, z);
    // the camera: its X and the half-width of the view in world px (every quarter second)
    if (t0 - S.view.t > 250 && engine.unproject) {
      S.view.t = t0;
      try {
        const cv = engine.canvas || engine.gl.canvas, w = cv.clientWidth || cv.width, h = cv.clientHeight || cv.height;
        const a = engine.unproject(0, h / 2, z), b = engine.unproject(w, h / 2, z);
        if (a && b && Number.isFinite(a.x) && Number.isFinite(b.x)) audio.setView((a.x + b.x) / 2, Math.max(200, Math.abs(b.x - a.x) / 2));
      } catch (err) { /* no projection yet */ }
    }
    // inside: the phase of the rooms (entering / leaving ramp over ~0.6 s), or a room of the upper storeys
    const ph = rooms ? rooms.phase : 'street';
    const wantIn = (ph === 'inside' || ph === 'entering') || S.insideFloor ? 1 : 0;
    S.inside += (wantIn - S.inside) * Math.min(1, dt / 0.35);
    if (ph === 'street' && !S.insideFloor) S.insideId = null;
    if (!S.insideId && rooms && rooms.current && ph !== 'street') S.insideId = rooms.current.slot && rooms.current.slot.id;
    audio.setInsideShop(S.insideId, S.inside);
    // slow motion: the loop's time scale (the weapon menu: 0.1)
    const ts = game.loop ? game.loop.timeScale : 1;
    const slow = Math.max(0, Math.min(1, (1 - ts) / 0.9));
    // the reveal of the camera
    const rv = game.director && game.director.springs && game.director.springs.reveal ? Math.max(0, Math.min(1, game.director.springs.reveal.value)) : 0;
    // the weather: a weather system if there is one, else the scene's rain
    const W = engine.weather || game.weather || null;
    const rain = W && W.rain !== undefined ? W.rain : Math.min(1, ((scene.rain && scene.rain.intensity) || 0) / 0.6);
    const wind = W && W.wind !== undefined ? W.wind : (scene.rain && scene.rain.wind) || 0;
    S.rainBoost = Math.max(0, S.rainBoost - dt);
    audio.setRain(Math.min(1, rain + (S.rainBoost > 0 ? 0.6 : 0)));
    audio.setShelter(S.inside);
    // danger -> the music's state; the duck falls back
    S.danger = Math.max(0, S.danger - dt * (S.danger > 0.8 ? 0.12 : 0.08));
    S.duck = Math.max(0, S.duck - dt * 0.8);
    audio.setSpace({ inside: S.inside, slow, reveal: rv, duck: S.duck, combat: Math.min(1, S.danger), tension: Math.min(1, S.danger * 2.2), wind });
    // states of the player that are not events: skidding, climbing
    const st = p.state;
    if (st === 'skid' && S.lastState !== 'skid') play('skid', { x: p.x, y: p.y, z, gain: 0.45, prio: 1, room: !!S.insideId, near: 200 });
    if (st === 'climb') { if (Math.abs(p.y - S.climbY) > 22) { S.climbY = p.y; play('climb', { x: p.x, y: p.y, z, gain: 0.35, prio: 1, near: 200 }); } } else S.climbY = p.y;
    S.lastState = st;
    // the weapon menu and the options panel
    const wo = !!(game.wheel && game.wheel.open);
    if (wo !== S.wheelOpen) { S.wheelOpen = wo; play(wo ? 'uiOpen' : 'uiClose', { gain: 0.5, prio: 3 }); }
    const oo = !!(o.options && o.options.isOpen);
    if (oo !== S.optionsOpen) { S.optionsOpen = oo; play('uiPanel', { gain: 0.5, variant: oo ? 0 : 1, prio: 3 }); }
    // fires: a crackling loop at the nearest burning place (fires die out on their own after a while)
    S.fires = S.fires.filter((f) => f.until > t0);
    const fires = (D && D.stats && D.stats.fires) || 0;
    if (S.fires.length && fires > 0) {
      let best = S.fires[0], bd = 1e9;
      for (const f of S.fires) { const d = Math.abs(f.x - p.x); if (d < bd) { bd = d; best = f; } }
      if (!S.fireLoop || !S.fireLoop.alive) S.fireLoop = audio.loop('fire', { x: best.x, y: best.y, z: best.z, gain: 0.8, radius: 900 });
      else S.fireLoop.set({ x: best.x, y: best.y, z: best.z, gain: Math.min(1.2, 0.5 + fires * 0.1) });
    } else if (S.fireLoop && S.fireLoop.alive) { S.fireLoop.stop(1.5); S.fireLoop = null; }
    audio.update();
    S.cpuMs += performance.now() - t0;
    S.frames++;
  }
  if (scene && scene.onUpdate) scene.onUpdate(frame);
  else { const raf = () => { frame(); requestAnimationFrame(raf); }; requestAnimationFrame(raf); }

  return {
    state: S,
    /** main-thread cost of the bridge per frame (ms, mean since the last call) */
    cost() { const v = S.frames ? S.cpuMs / S.frames : 0; S.cpuMs = 0; S.frames = 0; return v; },
    detach() { for (const f of off) f(); },
    explosion,
  };
}

/** the main material of a destruction target (by texel count), or of a bare surface */
export function matOf(t, surface) {
  if (t && t.materialCount) {
    let best = 0, bi = 0;
    for (let i = 1; i < t.materialCount.length; i++) if (t.materialCount[i] > best) { best = t.materialCount[i]; bi = i; }
    if (best > 0 && MATERIAL_LIST[bi]) return MATERIAL_LIST[bi].name;
  }
  if (surface === 'floor') return 'asfalto';
  return 'hormigon';
}
