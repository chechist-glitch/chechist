// AZAHAR game - AIM: the mouse (or the gamepad's right stick) points anywhere on screen; the player turns to it, the
// arms and the gun follow it, shots and weapons go exactly there.
//
//   MOUSE   the cursor is replaced by a pixel-art SIGHT. The point under it is found at the DEPTH OF WHAT IS THERE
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

export const AIM_TUNING = {
  reach: 260,                 // pad: distance of the sight from the shoulder, px
  up: 85, down: -70,          // degrees the arm reaches up / down from the horizontal
  pickEvery: 3,               // steps between two picks of the scene under the sight (it scans the destructibles)
  idle: 1.5,                  // seconds without moving the mouse before the camera's rest moves (crane, rack) come back
};

const DEG = Math.PI / 180;

/** The sight: 15 x 15 pixel art, a ring of four ticks and a dot, light with a dark outline (reads on neon and dark). */
function drawSight(cv, color, locked) {
  const g = cv.getContext('2d'), N = 15, c = 7;
  g.clearRect(0, 0, N, N);
  const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
  const on = [];
  for (let i = 2; i <= 4; i++) on.push([c, c - i - 1], [c, c + i + 1], [c - i - 1, c], [c + i + 1, c]);
  if (locked) for (const [x, y] of [[c - 3, c - 3], [c + 3, c - 3], [c - 3, c + 3], [c + 3, c + 3]]) on.push([x, y]);
  on.push([c, c]);
  for (const [x, y] of on) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) px(x + dx, y + dy, 'rgba(8,10,16,0.85)');
  for (const [x, y] of on) px(x, y, color);
}

/**
 * @param {Object} game  createGame(...)
 * @param {{tune?: Object, sight?: boolean, help?: boolean}} [o]
 */
export function createAim(game, o = {}) {
  const T = { ...AIM_TUNING, ...(o.tune || {}) };
  const engine = game.engine, canvas = engine.gl.canvas;
  const doc = typeof document !== 'undefined' ? document : null;
  let mode = 'keys', cx = 0, cy = 0, moved = 99, n = 0, pickHit = null, sightKey = '';
  const target = { x: 0, y: 0, z: 0, hit: null }, plane = { x: 0, y: 0 };

  // ---- the sight (DOM, on top of the canvas; the system cursor is hidden over the game)
  let sight = null;
  if (o.sight !== false && doc) {
    sight = doc.createElement('canvas');
    sight.width = sight.height = 15;
    sight.style.cssText = 'position:fixed;left:0;top:0;width:45px;height:45px;margin:-22px 0 0 -22px;image-rendering:pixelated;'
      + 'pointer-events:none;z-index:6;display:none;';
    doc.body.appendChild(sight);
    canvas.style.cursor = 'none';
  }
  // ---- the help panel (H)
  let help = null;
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
      'CAMBIAR     rueda · 0 carabina · 1-6 poderes · 7 8 9 armas · Tab / Q',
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
      const p = game.player, input = game.input, z = game.rooms ? game.rooms.z : 0;
      moved += dt;
      const st = input.stick;
      if (st && (st[0] || st[1])) { mode = 'pad'; moved = 0; }
      else if (mode === 'pad' && !input.pad) mode = 'keys';
      if (mode === 'keys') { aim.active = false; p.aimLocal = null; p.aimAng = null; p.aimHit = null; p.aimPlane = null; return; }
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
      p.aimHit = target.hit ? target : null;
      p.aimPlane = [plane.x, plane.y];
    },
    /** Every drawn frame: the sight follows the cursor (or the stick's point). */
    draw() {
      if (!sight) return;
      if (mode === 'keys') { sight.style.display = 'none'; return; }
      let sx, sy;
      const r = canvas.getBoundingClientRect();
      if (mode === 'mouse') { sx = r.left + cx; sy = r.top + cy; } else {
        const q = engine.project(plane.x, plane.y, game.rooms ? game.rooms.z : 0);
        sx = r.left + q.x; sy = r.top + q.y;
      }
      const w = game.arsenal ? game.arsenal.active : null;
      const color = !w || w.carbine ? '#f4f7ff' : /^poder/.test(w.id) ? '#8ff4ff' : '#ffd27a';
      const key = color + (target.hit ? 1 : 0);
      if (key !== sightKey) { drawSight(sight, color, !!target.hit); sightKey = key; }
      sight.style.display = '';
      sight.style.transform = `translate(${Math.round(sx)}px, ${Math.round(sy)}px)`;
    },
  };
  return aim;
}
