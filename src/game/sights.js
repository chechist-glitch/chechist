// AZAHAR game - the SIGHTS: one animated pixel-art sight per weapon and power, drawn on a transparent overlay the
// size of the window with fat pixels (1 overlay px = PX css px), dark-outlined so they read on neon and in the dark.
// Some reach into the world (the harpoon's cable, the wave's cone, the saw's bounces, the beam, the meteor's mark
// on the ground, the neon the storm will strike): their points are projected from world space (engine.project).
//
//   carabina   fine reticle, opens on every shot and closes again
//   arpon      a hook with the cable from the hand
//   iman       the field around the hand, beating (faster while it pulls)
//   mazo       the impact zone in front, filling as the blow charges
//   onda       the cone of air from the hand
//   sierra     the path of the disc and its bounces
//   poder-1    a ring around the player (the stomp)          poder-2   a target on the ground, a marker falling on it
//   poder-3    the beam's line                               poder-4   the neon nearest the sight, bracketed
//   poder-5    a vortex                                      poder-6   an arrow from the player
// Anything else: a plain cross.
//
//   const sights = createSights(game);   every frame: sights.draw(sx, sy, mode)   (css px of the sight)

const PX = 2;
const DEG = Math.PI / 180;
const INK = 'rgba(6,8,14,0.85)';

/**
 * @param {Object} game  createGame(...)
 * @param {{find?: Function}} [o]  find(x, y, z) => { X0, X1, Y0, Y1, z } | null: the neon nearest a point (storm)
 */
export function createSights(game, o = {}) {
  const engine = game.engine, doc = typeof document !== 'undefined' ? document : null;
  if (!doc) return { draw() {}, find: null };
  const cv = doc.createElement('canvas');
  cv.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;image-rendering:pixelated;pointer-events:none;z-index:6;';
  doc.body.appendChild(cv);
  const g = cv.getContext('2d');
  let W = 0, Hh = 0, lastShots = 0, kick = 0, tPrev = 0;

  // ---- fat-pixel primitives (overlay px), every shape drawn in ink first, one px around, then in colour
  const P = [];
  const px = (x, y) => P.push(x | 0, y | 0);
  function line(x0, y0, x1, y1, dash = 0) {
    x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let e = dx + dy, n = 0;
    for (let k = 0; k < 2000; k++) {
      if (!dash || (n++ % (dash * 2)) < dash) px(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x0 += sx; }
      if (e2 <= dx) { e += dx; y0 += sy; }
    }
  }
  function ring(cx, cy, r, ry = r, from = 0, to = 360, step = 0) {
    const n = Math.max(12, Math.round(Math.max(r, ry) * 6));
    for (let i = 0; i <= n; i++) {
      const a = (from + (to - from) * i / n) * DEG;
      if (step && (i % (step * 2)) >= step) continue;
      px(cx + Math.cos(a) * r, cy - Math.sin(a) * ry);
    }
  }
  function flush(col) {
    g.fillStyle = INK;
    for (let i = 0; i < P.length; i += 2) g.fillRect(P[i] - 1, P[i + 1] - 1, 3, 3);
    g.fillStyle = col;
    for (let i = 0; i < P.length; i += 2) g.fillRect(P[i], P[i + 1], 1, 1);
    P.length = 0;
  }
  const proj = (x, y, z) => { const q = engine.project(x, y, z); const r = engine.gl.canvas.getBoundingClientRect(); return [(r.left + q.x) / PX, (r.top + q.y) / PX]; };

  const STYLES = {
    carabina(c) {
      const gap = 3 + Math.round(kick * 5), L = 4;
      line(c.x - gap - L, c.y, c.x - gap, c.y); line(c.x + gap, c.y, c.x + gap + L, c.y);
      line(c.x, c.y - gap - L, c.x, c.y - gap); line(c.x, c.y + gap, c.x, c.y + gap + L);
      px(c.x, c.y);
      flush(c.lock ? '#ffffff' : '#e8eefc');
    },
    arpon(c) {
      line(c.hx, c.hy, c.x, c.y, 2); flush('rgba(200,210,225,0.9)');
      // a hook: shank and two barbs
      line(c.x, c.y - 5, c.x, c.y + 2); line(c.x, c.y + 2, c.x - 3, c.y - 1); line(c.x, c.y + 2, c.x + 3, c.y - 1);
      line(c.x - 2, c.y - 5, c.x + 2, c.y - 5);
      flush(c.lock ? '#ffd27a' : '#e0c894');
    },
    iman(c) {
      const w = c.weapon, on = w && w.pulling, beat = 0.5 + 0.5 * Math.sin(c.t * (on ? 14 : 5));
      const r = c.fieldR * (0.92 + 0.08 * beat);
      ring(c.hx, c.hy, r, r, 0, 360, on ? 0 : 3); flush(`rgba(140,200,255,${0.45 + 0.4 * beat})`);
      ring(c.x, c.y, 3); px(c.x, c.y); flush('#9fd8ff');
    },
    mazo(c) {
      const k = c.weapon ? c.weapon.charge || 0 : 0;
      const f = c.facing, x0 = c.fx, y0 = c.fy, R = c.reach;
      ring(x0, y0, R, R * 0.8, f > 0 ? -40 : 140, f > 0 ? 40 : 220, 0); flush('rgba(255,190,120,0.6)');
      if (k > 0) { ring(x0, y0, R * k, R * 0.8 * k, f > 0 ? -40 : 140, f > 0 ? 40 : 220); flush(k > 0.98 ? '#fff0c0' : '#ffb347'); }
      px(c.x, c.y); flush('#ffd27a');
    },
    onda(c) {
      const a = Math.atan2(-(c.y - c.hy), c.x - c.hx), R = c.coneR;
      const e = (s) => [c.hx + Math.cos(a + s) * R, c.hy - Math.sin(a + s) * R];
      const [ax, ay] = e(24 * DEG), [bx, by] = e(-24 * DEG);
      line(c.hx, c.hy, ax, ay, 3); line(c.hx, c.hy, bx, by, 3);
      ring(c.hx, c.hy, R, R, (a / DEG) - 24, (a / DEG) + 24, 2);
      flush('rgba(170,200,255,0.75)');
      px(c.x, c.y); flush('#cfe0ff');
    },
    sierra(c) {
      for (let i = 1; i < c.path.length; i++) line(c.path[i - 1][0], c.path[i - 1][1], c.path[i][0], c.path[i][1], 1);
      flush('rgba(255,170,90,0.7)');
      ring(c.x, c.y, 3); px(c.x, c.y); flush('#ffb070');
    },
    'poder-1'(c) {
      const r = c.stompR * (0.6 + 0.4 * ((c.t * 1.2) % 1));
      ring(c.fx2, c.fy2, r, r * 0.25); flush('rgba(140,240,255,0.7)');
      ring(c.fx2, c.fy2, c.stompR, c.stompR * 0.25, 0, 360, 2); flush('rgba(140,240,255,0.35)');
      px(c.x, c.y); flush('#8ff4ff');
    },
    'poder-2'(c) {
      ring(c.gx, c.gy, 7, 2.5); ring(c.gx, c.gy, 3, 1); flush('#ff9a6a');
      const k = (c.t * 0.9) % 1, my = c.gy - 40 * (1 - k);
      line(c.gx, my - 4, c.gx, my); line(c.gx - 2, my - 2, c.gx, my); line(c.gx + 2, my - 2, c.gx, my);
      flush('#ffd0a0');
      px(c.x, c.y); flush('#8ff4ff');
    },
    'poder-3'(c) {
      const dx = c.x - c.hx, dy = c.y - c.hy, d = Math.hypot(dx, dy) || 1, L = 2000;
      line(c.hx, c.hy, c.hx + dx / d * L, c.hy + dy / d * L, 1 + ((c.t * 8) | 0) % 2);
      flush('rgba(160,240,255,0.65)');
      ring(c.x, c.y, 2); flush('#cfffff');
    },
    'poder-4'(c) {
      if (c.neon) {
        const [x0, y0, x1, y1] = c.neon, b = 3, w = 1 + ((c.t * 6) | 0) % 2;
        for (const [x, y, sx, sy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
          line(x - sx * w, y - sy * w, x - sx * w + sx * b, y - sy * w); line(x - sx * w, y - sy * w, x - sx * w, y - sy * w + sy * b);
        }
        flush('#ffffff');
        line(c.x, c.y, (x0 + x1) / 2, (y0 + y1) / 2, 2); flush('rgba(190,220,255,0.5)');
      }
      px(c.x, c.y); ring(c.x, c.y, 2); flush('#cfe6ff');
    },
    'poder-5'(c) {
      for (let k = 0; k < 3; k++) {
        const a0 = c.t * 4 + k * 2.094;
        for (let i = 0; i < 9; i++) { const r = 2 + i * 1.1, a = a0 + i * 0.45; px(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r); }
      }
      flush('#c9a0ff');
    },
    'poder-6'(c) {
      const dx = c.x - c.hx, dy = c.y - c.hy, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const L = Math.min(40, d), s = c.hx + ux * 8, t = c.hy + uy * 8, ex = s + ux * L, ey = t + uy * L;
      line(s, t, ex, ey); line(ex, ey, ex - ux * 4 - uy * 3, ey - uy * 4 + ux * 3); line(ex, ey, ex - ux * 4 + uy * 3, ey - uy * 4 - ux * 3);
      flush('#8ff4ff');
      px(c.x, c.y); flush('#8ff4ff');
    },
    cross(c) { line(c.x - 4, c.y, c.x + 4, c.y); line(c.x, c.y - 4, c.x, c.y + 4); flush('#f4f7ff'); },
  };

  const c = { x: 0, y: 0, hx: 0, hy: 0, fx: 0, fy: 0, fx2: 0, fy2: 0, gx: 0, gy: 0, t: 0, lock: false, facing: 1, weapon: null,
    path: [], fieldR: 0, coneR: 0, reach: 0, stompR: 0, neon: null };
  const sights = {
    find: o.find || null,
    /** Draw the sight of the active entry at (sx, sy) css px; mode 'keys' hides it. */
    draw(sx, sy, mode) {
      const w = Math.ceil(innerWidth / PX), h = Math.ceil(innerHeight / PX);
      if (w !== W || h !== Hh) { cv.width = W = w; cv.height = Hh = h; }
      g.clearRect(0, 0, W, Hh);
      if (mode === 'keys') return;
      const now = performance.now() / 1000, dt = Math.min(0.1, now - tPrev);
      tPrev = now;
      const p = game.player, aim = game.aim, z = game.rooms ? game.rooms.z : 0;
      const entry = game.arsenal ? game.arsenal.active : null, id = entry ? entry.id : 'carabina';
      // the carbine's reticle opens on every shot
      const shots = game.weapon ? game.weapon.shots : 0;
      if (shots !== lastShots) { kick = Math.min(1, kick + 0.45); lastShots = shots; }
      kick = Math.max(0, kick - dt * 3);
      Object.assign(c, { x: sx / PX, y: sy / PX, t: now, lock: !!(aim && aim.target.hit), facing: p.facing || 1, weapon: entry });
      const m = game.avatar.muzzle(p);
      [c.hx, c.hy] = proj(m[0], m[1], z);
      const scale = (wx) => Math.abs(proj(p.x + wx, p.y, z)[0] - proj(p.x, p.y, z)[0]);
      if (id === 'iman') c.fieldR = scale(entry.fieldR || 280);
      if (id === 'onda') c.coneR = scale(entry.range || 560);
      if (id === 'mazo') {
        const k = entry.charge || 0;
        c.reach = Math.max(6, scale(70 + 150 * k));
        [c.fx, c.fy] = proj(p.x + c.facing * 28, p.y + 40, z);
      }
      if (id === 'poder-1') { c.stompR = scale(220); [c.fx2, c.fy2] = proj(p.x, p.y + 2, z); }
      if (id === 'poder-2' && aim) [c.gx, c.gy] = proj(aim.target.x, 2, Math.max(-60, aim.target.z));
      if (id === 'poder-4' && sights.find && aim) {
        const n = sights.find(aim.target.x, aim.target.y, aim.target.z);
        if (n) { const a = proj(n.X0, n.Y1, n.z), b = proj(n.X1, n.Y0, n.z); c.neon = [a[0], a[1], b[0], b[1]]; } else c.neon = null;
      }
      if (id === 'sierra' && p.aimAng !== null && p.aimAng !== undefined) {
        // the disc's path (physical.js: 640 px/s, gravity 260, bounces in saw.box(): the street's or the room's)
        c.path.length = 0;
        const B = entry.box ? entry.box() : { floor: 10, ceil: 270, vk: 1 };
        let x = m[0], y = Math.max(B.floor + 4, m[1]), vx = Math.cos(p.aimAng) * 640 * B.vk, vy = Math.sin(p.aimAng) * 640 + 60;
        for (let i = 0; i < 48; i++) {
          const h = 1 / 40;
          vy -= 260 * h; x += vx * h; y += vy * h;
          if (y < B.floor) { y = B.floor; vy = Math.abs(vy) * 0.85 + 140; }
          if (y > B.ceil) { y = B.ceil; vy = -Math.abs(vy); }
          c.path.push(proj(x, y, z));
        }
      }
      (STYLES[id] || STYLES.cross)(c);
    },
  };
  return sights;
}
