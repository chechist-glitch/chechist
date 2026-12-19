// AZAHAR game - AIM: the mouse (or the gamepad's right stick) points anywhere on screen; the player turns to it, the
// arms and the gun follow it, shots and weapons go exactly there.
//
//   MOUSE   the cursor is replaced by the SIGHT of the active weapon or power (sights.js, animated pixel art). The point under it is found at the DEPTH OF WHAT IS THERE
//           (aim.pick, given by whoever knows the scene: play_entry hands it destruct.pick), else on the player's
//           plane. Two points come out of it every step:
//             plane   the point of the player's plane under the sight (z = the plane): shots fly along it
//             target  { x, y, z, hit } the point of the world under the sight (hit: what is there, or null): the
//                     arsenal passes it to the weapons and the powers (ctx.target), a bullet that reaches the sight
//                     without meeting anything strikes it
//   PAD     the right stick aims from the shoulder (a point 260 px away on the plane), the sight is drawn there.
//   KEYS    with no mouse and no stick the aim is the facing, as before (aim.active = false).
// The player faces the sight (it may walk backwards); the arm's angle is kept within what an arm can do.
// HELP     a small panel with the controls, H shows / hides it.
//
//   const aim = createAim(game);   aim.pick = (cssX, cssY) => ({ x, y, z, ...}) | null
//   every step: aim.update(dt)  (after the player, before the arsenal and the weapon)   every frame: aim.draw()

import { createSights } from './sights.js';

export const AIM_TUNING = {
  reach: 260,                 // pad: distance of the sight from the shoulder, px
  up: 88, down: -84,          // degrees the arm reaches up / down from the horizontal (behind: the player turns round)
  pickEvery: 3,               // steps between two picks of the scene under the sight (it scans the destructibles)
  idle: 1.5,                  // seconds without moving the mouse before the camera's rest moves (crane, rack) come back
};

const DEG = Math.PI / 180;

/**
 * @param {Object} game  createGame(...)
 * @param {{tune?: Object, sight?: boolean, help?: boolean}} [o]
 */
// the guide's colour per weapon (laser), the powers' by default
const LASER = { carabina: [1, 0.22, 0.16], arpon: [0.45, 0.95, 1], iman: [0.4, 0.62, 1], mazo: [1, 0.62, 0.2], onda: [0.35, 1, 0.82], sierra: [1, 0.86, 0.25] };
const LASER_POWER = [0.6, 0.95, 1];

export function createAim(game, o = {}) {
  const T = { ...AIM_TUNING, ...(o.tune || {}) };
  const engine = game.engine, canvas = engine.gl.canvas;
  // THE GUIDE: a fine laser from the muzzle to the point in the world (3D, so it has depth, blurs with the layers and
  // follows a shot curving to the camera), pulses running along it, and a small coloured light where it lands
  const dot = engine.scene.addLight({ type: 'point', color: [1, 0.3, 0.2], intensity: 0, radius: 38, size: 2, castShadow: false, enabled: false });
  dot.lookFree = true;
  let guideT = 0;
  const doc = typeof document !== 'undefined' ? document : null;
  let mode = 'keys', cx = 0, cy = 0, moved = 99, n = 0, pickHit = null;
  const target = { x: 0, y: 0, z: 0, hit: null }, plane = { x: 0, y: 0 };

  // ---- the sights (sights.js: one per weapon and power, on an overlay; the system cursor is hidden over the game)
  const sights = o.sight !== false && doc ? createSights(game) : null;
  if (sights) canvas.style.cursor = 'none';
  // ---- the help panel (H)
  let help = null, hidden = false;
  if (o.help !== false && doc) {
    help = doc.createElement('div');
    help.style.cssText = 'position:fixed;right:8px;top:8px;font:11px/1.55 monospace;color:#cfe;background:rgba(0,4,8,0.62);'
      + 'padding:6px 9px;border-radius:2px;pointer-events:none;z-index:6;white-space:pre;';
    help.textContent = [
      'MOVERSE     A D / flechas   ·   CORRER  Mayús   ·   SALTAR  Espacio',
      'AGACHARSE   S / abajo       ·   PUERTA  E (o W / arriba, S / abajo)',
      'APUNTAR     ratón (o stick derecho)',
      'DISPARAR    clic izquierdo  ·   mantener: cargar (mazo, imán...)',
      'GRANADA     clic derecho, al punto de la mira',
      'CAMBIAR     rueda · 0 carabina · 1-6 poderes · 7 8 9 armas · Q',
      'MENÚ        mantén Tab o el botón central (cámara lenta), suelta para elegir',
      'AYUDA       H',
    ].join('\n');
    doc.body.appendChild(help);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      cx = e.clientX - r.left; cy = e.clientY - r.top;
      mode = 'mouse'; moved = 0;
    });
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyH' && !e.repeat && help) help.style.display = help.style.display === 'none' ? '' : 'none'; });
  }

  const aim = {
    tune: T, target, plane,
    /** (cssX, cssY) => { x, y, z, ... } | null: what is under a point of the canvas (set by the page) */
    pick: null,
    /** 'keys' | 'mouse' | 'pad' */
    get mode() { return mode; },
    /** true while the mouse or the stick aims (false: the facing aims) */
    active: false,
    /** true while the sight moved in the last T.idle seconds (the camera keeps its rest moves away) */
    get recent() { return mode !== 'keys' && moved < T.idle; },
    /** Put the sight at a canvas point (CSS px) as the mouse would (scripts, captures). */
    point(x, y) { cx = x; cy = y; mode = 'mouse'; moved = 0; },
    /** One simulation step. */
    update(dt) {
      const p = game.player, input = game.input, z = game.planeZ !== undefined ? game.planeZ : game.rooms ? game.rooms.z : 0;
      moved += dt;
      const st = input.stick;
      if (st && (st[0] || st[1])) { mode = 'pad'; moved = 0; }
      else if (mode === 'pad' && !input.pad) mode = 'keys';
      if (mode === 'keys') { aim.active = false; p.aimLocal = null; p.aimAng = null; p.aimHit = null; p.aimPlane = null; dot.enabled = false; return; }
      const sh = game.avatar.shoulder(p);
      if (mode === 'pad') {
        if (st[0] || st[1]) {
          const m = Math.hypot(st[0], st[1]);
          plane.x = sh[0] + st[0] / m * T.reach; plane.y = sh[1] + st[1] / m * T.reach;
        }
        Object.assign(target, { x: plane.x, y: plane.y, z, hit: null });
      } else {
        const w = engine.unproject(cx, cy, z);
        plane.x = w.x; plane.y = w.y;
        if (++n % T.pickEvery === 0) pickHit = aim.pick ? aim.pick(cx, cy) : null;
        if (pickHit) Object.assign(target, { x: pickHit.x, y: pickHit.y, z: pickHit.z, hit: pickHit });
        else Object.assign(target, { x: plane.x, y: plane.y, z, hit: null });
      }
      aim.active = true;
      // the player faces the sight; the arm's angle (facing-relative, up +) stays within reach
      if (p.control && Math.abs(plane.x - p.x) > 6) p.facing = plane.x > p.x ? 1 : -1;
      let a = Math.atan2(plane.y - sh[1], (plane.x - sh[0]) * p.facing);
      a = Math.max(T.down * DEG, Math.min(T.up * DEG, a));
      p.aimLocal = a;
      p.aimAng = p.facing > 0 ? a : Math.PI - a;
      // while the sight is in use the arms stay up, the gun on it: a shot always leaves the muzzle towards the sight
      // (player.js lowers them while the hands are busy: hanging, climbing, sliding, rolling, flipping)
      const busy = p.mode === 'hang' || p.mode === 'climb' || p.mode === 'mantle' || p.mode === 'slide' || p.mode === 'roll' ||
        p.state === 'flip' || p.state === 'wallSlide';
      if (aim.recent && p.control && !busy && p.tune) p.aim = Math.min(p.aim, p.tune.aimHold * 0.5);
      p.aimHit = target.hit ? target : null;
      p.aimPlane = [plane.x, plane.y];
      guide(dt, p, z);
    },
    /** the guide's light (a pointer light at the aimed point) */
    dot,
    /** Every drawn frame: the sight follows the cursor (or the stick's point). */
    /** hide the sight and the help panel (the start: the player sits waiting under the loading screen's shot) */
    hide(on) { hidden = !!on; if (help) help.style.visibility = on ? 'hidden' : ''; },
    draw() {
      if (!sights) return;
      if (hidden) { sights.draw(0, 0, 'keys'); return; }
      let sx = 0, sy = 0;
      const r = canvas.getBoundingClientRect();
      if (mode === 'mouse') { sx = r.left + cx; sy = r.top + cy; } else if (mode === 'pad') {
        const q = engine.project(plane.x, plane.y, game.rooms ? game.rooms.z : 0);
        sx = r.left + q.x; sy = r.top + q.y;
      }
      sights.draw(sx, sy, mode);
    },
    /** the sights (sights.js): aim.sights.find = (x, y, z) => the neon nearest a point (the storm's sight) */
    get sights() { return sights; },
  };
  /** the guide: the laser from the muzzle to where the shot goes, pulses along it, the light where it lands */
  function guide(dt, p, z) {
    guideT += dt;
    dot.enabled = false;
    const entry = game.arsenal ? game.arsenal.active : null, id = entry ? entry.id : 'carabina';
    if (!aim.recent || !p.control || (game.wheel && game.wheel.open) || p.aimAng === null || p.aimAng === undefined) return;
    const col = LASER[id] || LASER_POWER, scene = engine.scene;
    const [mx, my] = game.avatar.muzzle(p);
    // where it goes: a carbine shot that curves to the camera follows its 3D path, else the point under the sight
    let ex = target.x, ey = target.y, ez = target.z, lands = true;
    if (entry && entry.carbine && game.weapon && game.weapon.curvedPath) {
      const c = game.weapon.curvedPath(mx, my, z, p.aimAng);
      if (c) { ex = c.x; ey = c.y; ez = c.z; lands = c.end; }
    }
    const L = Math.hypot(ex - mx, ey - my, ez - z);
    if (L < 4) return;
    // a fine broken line whose dashes crawl towards the point, fading along it
    const n = Math.min(70, Math.ceil(L / 7)), crawl = Math.floor(guideT * 40);
    for (let i = 1; i <= n; i++) {
      if ((i - crawl) % 4 === 0) continue;
      const f = i / n, a = 0.9 * (1 - 0.35 * f);
      scene.spawn({ x: mx + (ex - mx) * f, y: my + (ey - my) * f, z: z + (ez - z) * f - 1, life: 1 / 60, size: [1.4, 1.4], color: col, alpha: [a, a], blend: 'add' });
    }
    // two pulses running along it
    const hot = [Math.min(1, col[0] * 1.2 + 0.25), Math.min(1, col[1] * 1.2 + 0.25), Math.min(1, col[2] * 1.2 + 0.25)];
    for (let k = 0; k < 2; k++) {
      const f = (guideT * 1.6 + k * 0.5) % 1;
      scene.spawn({ x: mx + (ex - mx) * f, y: my + (ey - my) * f, z: z + (ez - z) * f - 1, life: 1 / 60, size: [3.2, 3.2], color: hot, alpha: [1, 1], blend: 'add', shape: 'soft' });
    }
    // the point: a bright dot, and a small light on the wall or the floor where it lands
    if (lands) {
      const pulse = 0.8 + 0.2 * Math.sin(guideT * 18);
      scene.spawn({ x: ex, y: ey, z: ez - 2, life: 1 / 60, size: [4.6 * pulse, 4.6 * pulse], color: hot, alpha: [1, 1], blend: 'add', shape: 'soft' });
      Object.assign(dot, { x: ex, y: ey + 2, z: ez - 6, intensity: 2.2 * pulse, enabled: true });
      dot.color[0] = col[0]; dot.color[1] = col[1]; dot.color[2] = col[2];
    }
  }
  return aim;
}
