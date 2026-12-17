// AZAHAR dev - PLAYABLE STREET: the night market (src/world/market.js) with the player, the camera director, the
// placeholder weapon and two test shops at the start of the street (src/game/testrooms.js, until the street gives
// `shops` and the kit gives makeRoom).
//
// Controls: A / D or arrows walk, Shift runs, Space / K jumps, J / X / mouse shoots, S / down crouches,
//           W / up at a shop door goes in, S / down at the door comes out. Gamepad: stick, A, X / RT, B / LT.
//           (dev) E = test explosion in front of the player.
//
// URL parameters
//   x=<world x>|door   start position (default 620; door = just left of the first test shop's door, at the start of the street)          q=low|medium|high   quality preset
//   script=<name>      drive the input with a recorded script (tour | enter), deterministic
//   manual=1           do not start the real-time loop (captures: window.__azahar.at(t) advances and draws)
//   hud=1              stats line
//   cam=k:v,..  pl=k:v,..  gun=k:v,..   tuning overrides (DIRECTOR_TUNING / PLAYER_TUNING / WEAPON_TUNING)
//   warm=0             skip the warm-up sweep of the street at load (game.warm)
//
// window.__azahar = { engine, game, info, at(t) } ; at(t) advances the simulation to time t (never backwards),
// draws that frame and returns engine.stats. window.__ready = true after the first frame.
//
// Playable single-file build:  node tools/build.cjs --entry src/dev/play_entry.js --template src/dev/blank.html --out dist/play.html

import { createEngine, clampAspect } from '../engine/index.js';
import { buildMarket } from '../world/market.js';
import { createGame } from '../game/game.js';
import { makeTestFrontage, makeTestRoom } from '../game/testrooms.js';
import { placePiece } from '../art/city/core.js';
import { makeCrates, makePallet } from '../art/city/props.js';
import { makeGroundTile, makeStreetGround } from '../art/city/ground.js';
import { CAM_D } from '../constants.js';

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
  // walk to the bar's door, go in, look around (the focus racks to the back), walk to the salon ... come out
  enter: (t) => ({
    right: t > 0.3 && t < 0.62,
    up: t > 1.4 && t < 1.5,
    left: t > 4.2 && t < 4.6,
    down: t > 5.4 && t < 5.5,
  }),
};

function main() {
  const params = new URLSearchParams(location.search);
  const num = (k, d) => (params.has(k) && isFinite(Number(params.get(k))) ? Number(params.get(k)) : d);
  document.body.style.cssText = 'margin:0;background:#000;overflow:hidden;';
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
  const info = buildMarket(engine);
  const scene = engine.scene;

  // ---- where the facade row begins: the test shops go right before it (the street ground reaches x = -1024)
  const facade = scene.layers.find((l) => l.name === 'facade');
  const pf = CAM_D / (CAM_D + facade.z);
  let begin = Infinity;
  for (const s of facade.sprites) {
    const fr = s.tex.frames ? s.tex.frames[s.frame] || s.tex.frames[0] : { w: s.tex.w, ax: 0 };
    const ax = s.ax === undefined ? fr.ax || 0 : s.ax;
    begin = Math.min(begin, (s.x - ax * s.scale) / pf);
  }
  const front = makeTestFrontage(engine, Math.round(begin - 6 - 540));
  // the street ground ends at x = -1024 in market.js: carry it on under the test building
  const st = makeStreetGround(5, { w: 512, crossing: false });
  const GX0 = front.shops[0].roomX0 - 700, GX1 = -1024;
  for (const g of [st.road, st.sidewalk]) scene.addGround({ x0: GX0, x1: GX1, z0: g.info.z0, z1: g.info.z1, y: g.info.y, tex: g.sprite, tileW: g.info.tileW, tileD: g.info.tileD, gloss: 0.95, puddles: 0.6, seed: 4 });
  scene.addGround({ x0: GX0, x1: GX1, z0: -360, z1: st.road.info.z0, y: st.road.info.y, tex: makeGroundTile('asphalt', 4, { w: 128, d: 128 }).sprite, tileW: 128, tileD: 128, gloss: 0.9, puddles: 0.6, seed: 6 });
  const kerbL = scene.layers.find((l) => l.name === 'kerb'), pK = CAM_D / (CAM_D + kerbL.z);
  for (let X = GX1 - 512; X >= GX0 - 512; X -= 512) placePiece(kerbL, st.kerb, X * pK, -6 * pK, { scale: pK, lights: false });
  const chequer = makeGroundTile('chequer', 9, { w: 64, d: 64 });
  const plaster = makeGroundTile('concrete', 4, { w: 64, d: 64 });
  const roomFloor = (b) => {
    const s = b.slot;
    scene.addGround({ x0: s.roomX0, x1: s.roomX1, z0: b.z0, z1: b.z1, y: 0, tex: chequer.sprite, tileW: 32, tileD: 32, gloss: 0.7, puddles: 0, seed: 2 });
    for (const [x, f] of [[s.roomX0, 1], [s.roomX1, -1]]) scene.addWall({ x, z0: b.z0, z1: b.z1, y0: 0, y1: s.roomH + 70, tex: plaster.sprite, tileW: 64, tileH: 64, facing: f, tint: [0.45, 0.4, 0.42] });
  };

  // ---- things to jump on (crates and pallets on the play plane) and their colliders
  const play = scene.layers.find((l) => l.name === 'play');
  const solids = [];
  const obstacle = (piece, X) => {
    placePiece(play, piece, X, 0, { caster: 0, lights: false });
    const x0 = X - (piece.ax || 0), top = piece.h - 6;
    solids.push({ x0: x0 + 2, x1: x0 + piece.w - 2, y0: 0, y1: top });
  };
  obstacle(makeCrates(31, { w: 40 }), 760);
  obstacle(makePallet(8, { load: 'empty' }), 1010);
  obstacle(makeCrates(44, { w: 52 }), 1240);

  const x0 = front.shops[0].roomX0 - 30, x1 = 2400;
  const pois = [];
  if (info.anchors && info.anchors.alley) pois.push({ x: info.anchors.alley[0], z: info.anchors.alley[2] + 60, weight: 1.4, r: 220 });
  for (const s of front.shops) pois.push({ x: (s.x0 + s.x1) / 2, z: 38.4 + 60, weight: 1, r: 160 });

  // tuning from the URL: cam=pitch:9,dutch:2 (DIRECTOR_TUNING keys), pl=run:230 (PLAYER_TUNING), gun=rate:6
  const tuneOf = (k) => {
    const T = {};
    for (const kv of (params.get(k) || '').split(',')) { const [a, b] = kv.split(':'); if (a && b !== undefined && isFinite(+b)) T[a] = +b; }
    return T;
  };
  const game = createGame(engine, {
    tune: { camera: tuneOf('cam'), player: tuneOf('pl'), weapon: tuneOf('gun') },
    world: { solids, x0, x1 },
    start: { x: params.get('x') === 'door' ? front.shops[0].doorX - 22 : num('x', 620) },
    shops: front.shops, makeRoom: makeTestRoom, cutaways: front.sprites, roomFloor, pois,
    bounds: { x0: front.shops[0].roomX0 + 120, x1: 2300 },
  });
  const script = params.get('script');
  if (script && SCRIPTS[script]) game.input.script = SCRIPTS[script];
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyE') { const p = game.player; game.weapon.explode(p.x + p.facing * 60, 20); }
  });

  function layout() {
    const ww = window.innerWidth, wh = window.innerHeight;
    const aspect = clampAspect(ww / wh);
    let w = ww, h = Math.round(ww / aspect);
    if (h > wh) { h = wh; w = Math.round(wh * aspect); }
    canvas.style.left = Math.floor((ww - w) / 2) + 'px';
    canvas.style.top = Math.floor((wh - h) / 2) + 'px';
    engine.resize(w, h, window.devicePixelRatio || 1);
  }
  layout();
  window.addEventListener('resize', layout);

  window.__azahar = {
    engine, game, info, front,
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
  if (params.get('warm') !== '0') game.warm();
  game.draw();
  const s = engine.stats;
  console.log('[play] shops', front.shops.map((q) => q.id + ' door ' + q.doorX + '+' + q.doorW).join(', '));
  const lm = engine.renderer.lens;
  console.log(`[play] lens margins ${lm.marginX.toFixed(2)} x ${lm.marginY.toFixed(2)} (reserved for the director)`);
  console.log(`[play] ${s.width}x${s.height} drawCalls=${s.drawCalls} sprites=${s.sprites} lonchas=${s.lonchas} lights=${s.lights} cpuMs=${s.frameMs.toFixed(2)} glError=${engine.gl.getError()}`);
  window.__ready = true;
  if (params.get('manual') !== '1') {
    game.start();
    if (hud.parentNode) setInterval(() => {
      const st = engine.stats, p = game.player;
      hud.textContent = `${st.width}x${st.height} cpu ${st.frameMs.toFixed(1)} ms draws ${st.drawCalls} lonchas ${st.lonchas} lights ${st.lights} | ${p.state} x ${p.x.toFixed(0)} ${game.rooms.phase}`;
    }, 250);
  }
}

main();
