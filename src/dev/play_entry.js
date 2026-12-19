// AZAHAR dev - PLAYABLE STREET: the night market (src/world/market.js) with the player, the camera director, the
// placeholder weapon and the twelve shops of the street, each with its walk-in room (makeRoom of the interiors kit,
// ref/interiores/CONTRATO.md).
//
// Controls (H shows / hides a help panel): A / D or arrows walk, Shift runs, Space / K jumps, S / down crouches.
//           MOVEMENT (src/game/player.js): S / down while sprinting slides; Space again in the air = a flip (double
//           jump), against a wall = a wall jump; edges are grabbed by themselves (W / up: over them, S / down: let
//           go, along them A / D); W / up at a ladder or a pipe climbs it, held at the foot of a stair walks up it.
//           The parkour course (src/game/course.js) stands at x 645 .. 865 (in place of the crates at 760), next
//           to the stair up to the elevated plaza; the pasarelas over the street beyond it.
//           MOUSE AIMS (src/game/aim.js): the sight follows it, the player turns to it, the left button fires the
//           active weapon or power at it (held: charge), the right button throws a grenade to the point under it.
//           E (or W / up) at a shop door goes in, E (or S / down) at the door comes out.
//           ARSENAL (src/game/arsenal.js): 0 the carbine, 1..6 the POWERS (src/destruct/powers.js), 7 8 9 the
//           physical weapons (src/game/physical.js), the wave and the saw on the wheel; the same digit again = the
//           carbine; mouse wheel, Q walk the list. WEAPON MENU (src/game/wheel.js): hold Tab or the middle button
//           (gamepad LB): slow motion, a ring of everything, let go to pick; a tap of Tab = next weapon.
//           Keys only: UP aims up, DOWN in the air aims down.
//           Gamepad: left stick, A jump, X / RT fire, B / LT run, right stick aims, RB next weapon, LB menu, Y grenade.
//           G throws a grenade at the shop in front (src/destruct/game.js). (dev) T = test explosion.
//
// URL parameters
//   x=<world x>|door|door:<shop id>   start position (default 620; door = a little left of the bar's door)
//   q=low|medium|high  quality preset
//   script=<name>      drive the input with a recorded script (tour | cine | enter | armas | parkour), deterministic
//   manual=1           do not start the real-time loop (captures: window.__azahar.at(t) advances and draws)
//   hud=1              stats line
//   cam=k:v,..  pl=k:v,..  gun=k:v,..   tuning overrides (DIRECTOR_TUNING / PLAYER_TUNING / WEAPON_TUNING)
//   course=0|1         the parkour course (default: on, except with the recorded scripts made before it: tour, cine,
//                      enter, armas keep the street they were timed on)
//   warm=0             skip the warm-up sweep of the street at load (game.warm)
//   ui=0               no arsenal HUD, no sight, no help panel (films)
//   rooms=0            keep the street's placeholder rooms (no walk-in rooms; to compare costs)
//   roomLights=<n>     lights of a room that stay on seen from the street (default 2); roomShadows=1: with shadows
//   loader=0           no loading screen (src/ui/loader.js; never with manual=1); loader=page: drawn on the page, not
//                      in a worker; loader=demo: only the loading screen, the load faked (demo:0.47 frozen at 47 %);
//                      loaderDebug=1: window.__loader tells its state and frame rate (scripted captures)
//   options=0          no options menu (src/ui/options.js; Esc opens it)
//   intro=0            no seated start (src/ui/intro.js: the game begins on the loading screen's corner, the noodle
//                      bar, sitting, until any key, button or click); intro=1 with manual=1 or a script forces it
//   formato=16:9|2.39:1|16:10|libre   res=540|720|900|1080|1440|0 (0 = native)   escalado=fsr|bicubic   nitidez=0..1
//                      the display (src/engine/display.js; default 16:9, 900p, FSR 1; manual=1: libre and native)
//   auto=0             no autoQuality (the internal resolution never drops by itself)
//   sound=log          nothing plays: every call to the sound is logged for tools/sound.cjs film (src/audio/game.js)
//
// window.__azahar = { engine, game, info, at(t) } ; at(t) advances the simulation to time t (never backwards),
// draws that frame and returns engine.stats. window.__ready = true after the first frame (and once the loading screen
// has gone, when there is one).
//
// Playable single-file build:  node tools/build.cjs --entry src/dev/play_entry.js --template src/dev/blank.html --out dist/play.html

import { createEngine } from '../engine/index.js';
import { attachDisplay } from '../engine/display.js';
import { marketSteps } from '../world/market.js';
import { createGame } from '../game/game.js';
import { makeRoom } from '../art/city/interiors.js';
import { placePiece } from '../art/city/core.js';
import { makeCrates, makePallet, makeStoolSet } from '../art/city/props.js';
import { attachDestruction } from '../destruct/game.js';
import { attachPowers } from '../destruct/powers.js';
import { createHeights } from '../game/heights.js';
import { createBoot } from '../game/boot.js';
import { PRESET_CARGA_LOOK } from '../game/director.js';
import { attachPhysicalWeapons } from '../game/physical.js';
import { attachDress } from '../life/dress.js';
import { installGameLife } from '../life/game.js';
import { buildCourse } from '../game/course.js';
import { createLoader, IN_LOADER_WORKER, runLoaderScene } from '../ui/loader.js';
import { createOptions } from '../ui/options.js';
import { createIntro, INTRO } from '../ui/intro.js';
import { attachGameAudio } from '../audio/game.js';

/** Weapon picks of the recorded scripts: [time, arsenal id]. */
export const PICKS = {
  armas: [[0.2, 'arpon'], [3.6, 'iman'], [6.0, 'mazo'], [7.8, 'onda'], [9.0, 'sierra']],
};

/** Recorded input scripts: (t) => held actions. */
export const SCRIPTS = {
  // the camera tour: stand, run right with a jump, stop (the roll swings back), stand still (the focus racks to
  // the most interesting thing nearby), shoot a burst
  tour: (t) => ({
    right: t > 0.8 && t < 3.0, run: t > 0.8 && t < 3.0,
    jump: t > 1.75 && t < 2.05,
    shoot: t > 4.6 && t < 5.25,
  }),
  // the camera reel (x=560): walk, run right and jump the crates, stop (the dutch settles, the focus racks, the
  // camera cranes down), turn round and run back with a jump (the dutch swings over), hold the trigger two seconds
  cine: (t) => ({
    right: t > 0.5 && t < 3.3, run: (t > 1.3 && t < 3.3) || (t > 6.0 && t < 7.4),
    jump: (t > 1.95 && t < 2.3) || (t > 6.6 && t < 6.85),
    left: t > 6.0 && t < 7.4,
    shoot: t > 8.0 && t < 10.0,
  }),
  // (x=700) the physical weapons, one after the other (the weapon picks are in PICKS.armas): harpoon into a post,
  // harpoon up into the wall and swing, magnet held and thrown, hammer charged, wave, saw disc
  armas: (t) => ({
    shoot: (t > 0.4 && t < 0.5) || (t > 1.6 && t < 3.0) || (t > 3.8 && t < 5.4) || (t > 6.1 && t < 7.2) || (t > 8.0 && t < 8.1) || (t > 9.1 && t < 9.2),
    up: t > 1.5 && t < 1.75,
    right: t > 2.0 && t < 2.6,
  }),
  // (x=470) the PARKOUR course (src/game/course.js, player.js): sprint, slide under the scaffold, wall-jump up the gap
  // between the scaffold and the vending machine, flip, catch the fire escape in the air and climb it to the elevated
  // plaza, drop through the plaza onto the pasarela (a roll), run down its stair, skid and turn, long jump over the
  // crates, catch the edge of the pasarela, hand over hand along it, pull up onto it (9.9 s), a burst (the recoil)
  parkour: (t) => {
    const B = (a, b) => t > a && t < b;
    return {
      right: B(0.5, 2.92) || B(3.14, 6.75),
      left: B(2.95, 3.14) || B(6.95, 8.1) || B(9.0, 9.35),
      run: B(0.5, 2.0) || B(4.15, 6.75) || B(6.95, 8.1),
      down: B(1.32, 2.45) || B(4.5, 4.7),
      jump: B(2.8, 2.88) || B(2.89, 2.94) || B(3.1, 3.14) || B(3.34, 3.38) || B(4.5, 4.58) || B(7.67, 7.74) || B(8.5, 8.75),
      up: B(3.4, 4.0) || B(9.6, 9.8),
      shoot: B(10.3, 10.9),
    };
  },
  // (x=985) SEATED on a stool (player.sit), the boot's own seat: the waiting gestures for 7 s, then a key gets it up
  sentado: (t) => ({ right: t > 7.2 && t < 9.4, run: t > 7.8 && t < 9.4, jump: t > 8.7 && t < 8.9 }),
  // (x=door) walk to the bar's door, go in (the door opens, the wall fades, the focus racks to the back of the
  // room), walk along the bar and back to the door, come out
  enter: (t) => ({
    right: (t > 0.2 && t < 0.53) || (t > 3.0 && t < 3.5),
    up: t > 1.0 && t < 1.1,
    left: t > 4.2 && t < 4.7,
    down: t > 5.4 && t < 5.5,
  }),
};

async function main() {
  const params = new URLSearchParams(location.search);
  const num = (k, d) => (params.has(k) && isFinite(Number(params.get(k))) ? Number(params.get(k)) : d);
  document.body.style.cssText = 'margin:0;background:#000;overflow:hidden;';
  // ---- the loading screen (src/ui/loader.js): the load runs in steps, the screen draws and plays in between; the
  //      shares of the bar follow the times measured on a desktop (the street ~82 %, the game ~11 %, the GPU ~6 %)
  const lp = params.get('loader') || '';
  const loader = params.get('manual') !== '1' && lp !== '0' ? createLoader({ worker: lp !== 'page', debug: params.get('loaderDebug') === '1' }) : null;
  if (loader && lp.startsWith('demo')) return demoLoad(loader, lp);
  const stamps = params.get('loaderDebug') === '1' ? (window.__steps = []) : null;    // [ms, p, step] of every step
  const at = async (p, step) => { if (stamps) stamps.push([performance.now(), p, step]); if (loader) { loader.progress(p, step); await loader.breathe(); } };
  if (loader) await loader.ready;
  try { await load(params, num, loader, at); } catch (e) { if (loader) loader.remove(); throw e; }
}

async function load(params, num, loader, at) {
  await at(0, 'engine');
  const app = document.getElementById('app') || document.body;
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;display:block;';
  app.appendChild(canvas);
  const hud = document.createElement('div');
  hud.style.cssText = 'position:absolute;left:6px;top:4px;color:#9fb;font:11px monospace;text-shadow:0 0 2px #000;pointer-events:none;';
  if (params.get('hud') === '1') app.appendChild(hud);

  let engine;
  try { engine = createEngine(canvas); } catch (e) { app.textContent = e.userMessage || String(e); app.style.color = '#fff'; throw e; }
  if (params.get('q')) engine.setQuality(params.get('q'));
  let info;
  for (const it = marketSteps(engine); ;) {
    const r = it.next();
    if (r.done) { info = r.value; break; }
    await at(0.003 + 0.824 * r.value[0], r.value[1]);
  }
  const scene = engine.scene;


  // ---- things to jump on (crates and pallets on the play plane) and their colliders
  const play = scene.layers.find((l) => l.name === 'play');
  const solids = [];
  const obstacle = (piece, X) => {
    placePiece(play, piece, X, 0, { caster: 0, lights: false });
    const x0 = X - (piece.ax || 0), top = piece.h - 6;
    solids.push({ x0: x0 + 2, x1: x0 + piece.w - 2, y0: 0, y1: top });
  };
  const sc = params.get('script'), withCourse = params.has('course') ? params.get('course') !== '0' : !sc || sc === 'parkour';
  if (!withCourse) obstacle(makeCrates(31, { w: 40 }), 760);
  const course = withCourse ? buildCourse(play) : { solids: [], ledges: [], climbs: [] };   // scaffold, bus shelter, ladder
  obstacle(makePallet(8, { load: 'empty' }), 1010);
  obstacle(makeCrates(44, { w: 52 }), 1240);

  // the walkable street: from the first shop to the last one (the ground of market.js runs -1024 .. 2560)
  const shops = info.shops;
  const x0 = shops[0].x0 - 60, x1 = shops[shops.length - 1].x1 + 60;
  const pois = [];
  if (info.anchors && info.anchors.alley) pois.push({ x: info.anchors.alley[0], z: info.anchors.alley[2] + 60, weight: 1.4, r: 220 });
  for (const s of shops) pois.push({ x: (s.x0 + s.x1) / 2, z: 38.4 + Math.min(110, s.maxDepth * 0.5), weight: 1, r: 160 });
  const doorAt = (id) => { const s = shops.find((q) => q.id === id) || shops[0]; return s.doorX + s.doorW / 2 - 34; };
  const xp = params.get('x') || '';
  // the seated start (src/ui/intro.js): on the loading screen's corner, unless the page asks for another start
  const introOn = params.get('intro') === '1' || (params.get('intro') !== '0' && params.get('manual') !== '1' && !params.get('script') && !params.has('x'));
  const startX = introOn ? INTRO.seat.x : xp === 'door' ? doorAt('shop7') : xp.startsWith('door:') ? doorAt(xp.slice(5)) : num('x', 620);

  // tuning from the URL: cam=pitch:9,dutch:2 (DIRECTOR_TUNING keys), pl=run:230 (PLAYER_TUNING), gun=rate:6
  const tuneOf = (k) => {
    const T = {};
    for (const kv of (params.get(k) || '').split(',')) { const [a, b] = kv.split(':'); if (a && b !== undefined && isFinite(+b)) T[a] = +b; }
    return T;
  };
  await at(0.828, 'game');
  const game = createGame(engine, {
    tune: { camera: tuneOf('cam'), player: tuneOf('pl'), weapon: tuneOf('gun') },
    hud: params.get('ui') === '0' ? false : undefined,
    world: { solids: [...solids, ...course.solids], ledges: course.ledges, climbs: [...(info.climb || []), ...course.climbs], platforms: info.platforms || [], x0, x1 },
    start: { x: startX },
    shops: params.get('rooms') === '0' ? [] : shops, makeRoom, cutaways: info.cutaways, doors: info.doors, placeholders: info.rooms, pois,
    roomTune: { streetLights: num('roomLights', 2), streetShadows: params.get('roomShadows') === '1' },
    bounds: { x0: x0 + 200, x1: x1 - 200 },
  });
  await at(0.871, 'destruct');
  const destruct = attachDestruction(engine, game, { market: info });   // the street breaks (bullets, grenades, explosions)
  // the rooms and the structure of the upper storeys, painted now (placed on the first hole: src/destruct/floors.js)
  if (destruct.floors && params.get('floorsWarm') !== '0') for (const p of destruct.floors.warm()) await at(0.871 + 0.016 * p, 'destruct');
  // the powers register themselves in the arsenal (1..6; their own picker, keys and HUD stay off)
  await at(0.911, 'powers');
  if (!game.arsenal) throw new Error('play: the game has no arsenal');
  const powers = attachPowers(engine, game, destruct, { arsenal: true });
  const gear = attachPhysicalWeapons(engine, game, destruct);   // 7 harpoon, 8 magnet, 9 hammer; wave and saw on the wheel
  // the sight finds what is under it at its own depth (the nearest destructible texel along the view ray)
  game.aim.pick = (cx, cy) => destruct.destruct.pick(cx, cy);
  if (destruct.muzzleSmoke) game.weapon.smoke = destruct.muzzleSmoke;   // the carbine's barrel smoke (Destruction's)
  // what moves round the player (the director's zoom pulls out with it): bodies tumbling, traffic going by
  game.activity = () => {
    const st = destruct.destruct.stats || {}, bodies = Math.min(1, (st.awake || 0) / 180);
    const tr = game.traffic;
    let cars = 0;
    if (tr && tr.vehicles) for (const v of tr.vehicles) if (Math.abs((v.x || 0) - game.player.x) < 500 && Math.abs(v.speed || v.vx || 0) > 20) cars += 0.2;
    return Math.min(1, 0.8 * bodies + Math.min(0.5, cars));
  };
  // the ways in at height (src/game/heights.js): the city's entrances into the rooms of the upper storeys, built by the
  // destruction's floors (every piece a target); what stands in front of a room fades while the player is in it
  if (info.entrances && destruct.floors) {
    game.heights = createHeights(game, { entrances: info.entrances, floors: info.floors || destruct.floors.floors,
      build: (f) => { const r = destruct.floors.build(f); return r && r.r ? { walk: r.r.room.walk, sprites: r.r.sprites } : null; },
      // (everything of the building in front of the room's plane - facade slabs, the wall leaves of the storeys'
      // structure, balconies, air conditioners, signs on the wall - from just off the street to the room; not its cards)
      cover: (q) => destruct.destruct.targets.filter((t) => t.zBase > 4 && t.zBase < q.z - 1 &&
        t.X0 < q.x1 && t.X1 > q.x0 && t.Y0 < q.y1 && t.Y1 > q.y0).map((t) => t.sprite) });
  }
  // holes: the front of a room (its cutaway wall, its door and the ground-floor wall they sit in, as destruction
  // pieces) broken through where the player stands - nothing solid across a body's width from over a low sill (14 px)
  // to over the head - lets them in and out there
  const frontOf = new Map();
  game.rooms.openAt = (b, x) => {
    let ts = frontOf.get(b);
    const all = destruct.destruct.targets, n = all.length;
    if (!ts || ts.n !== n) {
      const sp = new Set([...(b.cutaways || []), ...(b.doors || [])]);
      const own = all.filter((t) => sp.has(t.sprite)), z = own.length ? own[0].zBase : null;
      ts = own.concat(z === null ? [] : all.filter((t) => !sp.has(t.sprite) && t.kind === 'building' && Math.abs(t.zBase - z) < 4 &&
        t.X0 < b.slot.x1 && t.X1 > b.slot.x0 && t.Y0 < 20));
      ts.n = n; frontOf.set(b, ts);
    }
    const here = ts.filter((t) => x >= t.X0 && x <= t.X1);
    if (!here.length) return false;
    for (const t of here) for (let y = 14; y <= 50; y += 6) for (const ox of [-6, 0, 6]) if (t.solidAt(x + ox, y)) return false;
    return true;
  };
  // the storm's sight brackets the neon nearest the point under it (what the storm strikes first)
  if (game.aim.sights) game.aim.sights.find = (x, y, z) => {
    let best = null, bd = 260;
    for (const t of destruct.destruct.targets) {
      if ((t.kind !== 'sign' && t.kind !== 'screen') || t.popped || (t.group && t.group.popped)) continue;
      const d = Math.hypot((t.X0 + t.X1) / 2 - x, (t.Y0 + t.Y1) / 2 - y);
      if (d < bd) { bd = d; best = t; }
    }
    return best && { X0: best.X0, X1: best.X1, Y0: best.Y0, Y1: best.Y1, z: (best.zFront + best.zBase) / 2 };
  };
  // right button: a grenade lobbed to the point under the sight, going off where it lands
  game.secondary = (c) => {
    const T = c.target, hx = c.x, hy = c.y, hz = c.z - 2;
    const d = Math.hypot(T.x - hx, T.y - hy), tf = Math.max(0.45, Math.min(1.1, d / 520)), G = 412;
    destruct.destruct.throwGrenade({ x: hx, y: hy, z: hz, vx: (T.x - hx) / tf, vy: (T.y - hy) / tf + 0.5 * G * tf, vz: (T.z - hz) / tf,
      fuse: tf + 0.6, contact: true, energy: destruct.grenade.energy, radius: destruct.grenade.radius });
    game.cameraHit({ shake: 0.06, zoom: 0.01 });
  };
  await at(0.912, 'dress');
  const dress = attachDress(engine, game);      // the rooms dressed: things, life, light (src/life/dress.js)
  if (destruct.rooms) destruct.rooms.setDress(dress);   // (a shop broken into from the street is dressed too)
  // the street's life (src/life/game.js): asphalt, traffic, the near pavement, animals; ?vida=0 leaves it out
  const life = params.get('vida') === '0' ? null : installGameLife(engine, info, game, { people: dress.people });
  // the display (src/engine/display.js): 16:9 letterboxed, a fixed internal resolution upscaled to the screen (FSR 1),
  // F11 full screen; captures (manual=1) keep the free window at native resolution unless the URL says otherwise
  const manual = params.get('manual') === '1';
  const display = attachDisplay(engine, canvas, {
    format: params.get('formato') || (manual ? 'libre' : undefined),
    height: params.has('res') ? num('res', 900) : (manual ? 0 : undefined),
    upscaler: params.get('escalado') || undefined,
    sharpness: params.has('nitidez') ? num('nitidez', 0.5) : undefined,
    button: !manual && params.get('ui') !== '0',
  });
  // the options menu (src/ui/options.js): the saved settings apply now, before the GPU warm-up; Esc once the game runs
  // (options=0: none; manual=1: the saved settings are not read, the captures stay the same)
  // the sound of the game (src/audio/game.js): the street's emitters, the events, the listener; the options set its volumes
  const sound = attachGameAudio(engine, game, { destruct, gear, info, mode: params.get('sound'), options: () => options });
  // the camera preset 'carga' (F2, or Cámara in the options): the director films as the loading screen
  // (src/ui/loader_scene.js); here the rest of its look - exposure, bloom, vignette, the focus zone and the screen's own
  // resolution - put back as it was when it goes off
  // (a: how much of the preset's look, 0..1 - the director blends it in and out with dir.setPreset)
  let presetWas = null;
  game.director.onPreset = (name, a) => {
    const post = engine.post;
    if (a === undefined) a = name === 'carga' ? 1 : 0;
    if (a > 0 && !presetWas) {
      presetWas = { exposure: game.exposureBase, bloom: post.bloom, vignette: post.vignette, focusNear: post.focusNear, focusFar: post.focusFar,
        dofFar: post.dofFar, focusZ: post.focusZ, fStop: post.fStop, height: display ? display.values.height : null };
      const LK = PRESET_CARGA_LOOK;
      Object.assign(post, { focusNear: LK.focusNear, focusFar: LK.focusFar, dofFar: LK.dofFar });
      if (name === 'carga') Object.assign(post, { focusZ: LK.focusZ, fStop: LK.fStop });
      if (display) display.set({ height: 0 });
    }
    if (!presetWas) return;
    const w = presetWas, L = (x, y) => x + (y - x) * a;
    if (a <= 0) {
      presetWas = null;
      game.exposureBase = w.exposure;
      Object.assign(post, { bloom: w.bloom, vignette: w.vignette, focusNear: w.focusNear, focusFar: w.focusFar, dofFar: w.dofFar, focusZ: w.focusZ, fStop: w.fStop });
      if (display && w.height !== null) display.set({ height: w.height });
      return;
    }
    game.exposureBase = L(w.exposure, PRESET_CARGA_LOOK.exposure);
    post.bloom = L(w.bloom, PRESET_CARGA_LOOK.bloom); post.vignette = L(w.vignette, PRESET_CARGA_LOOK.vignette);
  };
  const options = params.get('options') === '0' ? null : createOptions(engine, game, { storage: params.get('manual') !== '1', display, audio: sound.audio });
  // the start (src/game/boot.js): the loading screen hands over with game.boot.seat(...) - the player sitting, the
  // camera its own - and the first press stands them up; boot=x[,y[,z]] (dev) sits them there without it
  game.boot = createBoot(game);
  if (params.get('boot')) { const [bx, by, bz] = params.get('boot').split(',').map(Number); game.startSeated({ seat: { x: bx, y: by || 0, z: bz || 0, facing: 1 }, camera: 'carga' }); }
  // F2: the camera preset 'carga' on / off (through the options, which save it)
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F2' || e.repeat) return;
    e.preventDefault();
    const v = game.director.get('preset') === 'carga' ? 'juego' : 'carga';
    if (options) options.set('cam:preset', v); else game.director.set('preset', v);
  });
  const intro = introOn ? createIntro(engine, game, { info }) : null;      // its stools and signs, before the GPU warm-up
  const script = params.get('script');
  if (script && SCRIPTS[script]) game.input.script = SCRIPTS[script];
  if (script === 'sentado') {                            // the boot's stools (the loading scene's set, its left seat)
    placePiece(play, makeStoolSet(3, { n: 3, table: true }), startX + 15, 0, { caster: 0, lights: false });
    game.player.sit({ x: startX, y: 15, z: 0, facing: 'right' });
  }
  if (script && PICKS[script]) {
    const picks = PICKS[script].slice();
    game.abilities.push({ name: 'picks', update() { while (picks.length && picks[0][0] <= game.time) game.arsenal.select(picks.shift()[1]); } });
  }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyT') { const p = game.player; game.weapon.explode(p.x + p.facing * 60, 20); }
  });

  window.__azahar = {
    engine, game, info, destruct, powers, gear, dress, life, options, display, sound,
    /** draw calls / lonchas / CPU ms the player (puppet + shots + fill light) adds to the current frame */
    cost() {
      game.draw();
      const a = { ...engine.stats };
      game.avatar.layer.visible = false; game.weapon.layer.visible = false; game.avatar.fill.enabled = false;
      game.draw();
      const b = { ...engine.stats };
      game.avatar.layer.visible = true; game.weapon.layer.visible = true; game.avatar.fill.enabled = true;
      game.draw();
      return { drawCalls: a.drawCalls - b.drawCalls, lonchas: a.lonchas - b.lonchas, lights: a.lights - b.lights, cpuMs: a.frameMs - b.frameMs };
    },
    at(t) {
      if (t > game.time) game.advance(t - game.time);
      game.draw();
      return { ...engine.stats, glError: engine.gl.getError(), phase: game.rooms.phase, state: game.player.state, x: game.player.x, y: game.player.y };
    },
  };
  if (params.get('warm') !== '0') {
    // game.warm sweeps the camera over the director's bounds: narrowed here to one stop per call, the loading screen
    // moves on between them
    const d = game.director, B = d.bounds, x0 = B ? B.x0 : game.player.x - 600, x1 = B ? B.x1 : game.player.x + 600;
    for (let x = x0; x <= x1 + 319; x += 320) {
      await at(0.938 + 0.06 * (x - x0) / (x1 - x0 + 320), 'warm');
      d.bounds = { x0: Math.min(x, x1), x1: Math.min(x, x1) };
      game.warm();
    }
    d.bounds = B;
  }
  game.draw();
  const s = engine.stats;
  console.log('[play] shops', shops.map((q) => q.id + ' door ' + q.doorX + '+' + q.doorW).join(', '));
  const lm = engine.renderer.lens;
  console.log(`[play] lens margins ${lm.marginX.toFixed(2)} x ${lm.marginY.toFixed(2)} (reserved for the director)`);
  console.log(`[play] ${s.width}x${s.height} drawCalls=${s.drawCalls} sprites=${s.sprites} lonchas=${s.lonchas} lights=${s.lights} cpuMs=${s.frameMs.toFixed(2)} glError=${engine.gl.getError()}`);
  const go = () => {
    game.start();
    // autoQuality (src/engine/index.js): from here on, the internal resolution drops by itself where a machine does
    // not reach 60 fps (auto=0: never)
    engine.autoQuality = params.get('auto') !== '0';
    if (hud.parentNode) setInterval(() => {
      const st = engine.stats, p = game.player;
      hud.textContent = `${st.width}x${st.height} cpu ${st.frameMs.toFixed(1)} ms draws ${st.drawCalls} lonchas ${st.lonchas} lights ${st.lights} | ${p.state} x ${p.x.toFixed(0)} ${game.rooms.phase}`;
    }, 250);
  };
  // the game starts under the loading screen, on its corner and in its shot (seated: src/ui/intro.js), then the screen
  // fades away over it
  const start = () => { go(); if (intro) intro.begin(); };
  if (loader) { loader.progress(1, 'done'); await loader.finish({ start, lights: canvas }); }
  window.__ready = true;
  if (!loader && params.get('manual') !== '1') start();
  else if (!loader && intro) intro.begin();             // manual=1&intro=1: the seat and the shot (captures)
  if (options && params.get('manual') !== '1') options.listen();
}

/** loader=demo[:p]: only the loading screen, the load faked (p: frozen there); window.__ready after a second. */
async function demoLoad(loader, spec) {
  const keys = ['engine', 'far', 'back', 'front', 'rooms', 'tower', 'plaza', 'stalls', 'atlas', 'game', 'destruct', 'dress', 'warm'];
  const fixed = spec.includes(':') ? Number(spec.split(':')[1]) : -1;
  await loader.ready;
  setTimeout(() => { window.__ready = true; }, 1000);
  for (const t0 = performance.now(); ;) {
    const p = fixed >= 0 ? fixed : Math.min(1, (performance.now() - t0) / 20000);
    loader.progress(p, keys[Math.min(keys.length - 1, Math.floor(p * keys.length))]);
    if (p >= 1) { await loader.finish(); return; }
    await new Promise((r) => setTimeout(r, 150));
  }
}

// the same bundle runs again as the loading screen's worker (src/ui/loader.js): there it only draws the screen
if (IN_LOADER_WORKER) runLoaderScene(self); else main();
