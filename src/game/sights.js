// AZAHAR game - the SIGHTS: one animated pixel-art sight per weapon and power, drawn on a transparent overlay the
// size of the window with fat pixels (1 overlay px = PX css px), dark-outlined so they read on neon and in the dark.
// Some reach into the world (the harpoon's cable, the wave's cone, the saw's bounces, the beam, the meteor's mark
// on the ground, the neon the storm will strike): their points are projected from world space (engine.project).
//
// Every sight GLOWS (each colour pixel also goes to a glow layer blurred on top, additive), and around them live the
// effects: a shock ring and sparks at the sight on every shot, a hit marker where each bullet lands (bigger on a
// thing that breaks), lock-on brackets that snap onto the thing under the sight, the weapon's big kanji popping
// beside the sight when it changes, and a trail of sparks when the sight is swept fast.
//
//   carabina   three arcs turning round a dot and four ticks, all thrown open by every shot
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
const TAU = Math.PI * 2;
const KANJI = '"Yu Gothic UI","Yu Gothic","Meiryo","MS Gothic","Noto Sans CJK JP",sans-serif';
const backOut = (x) => { const s = 1.70158; x = Math.min(1, Math.max(0, x)) - 1; return 1 + x * x * ((s + 1) * x + s); };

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
  // the glow layer: what is drawn in colour also lands here, then goes on top blurred (additive)
  const gcv = doc.createElement('canvas'), gg = gcv.getContext('2d');
  let W = 0, Hh = 0, lastShots = 0, kick = 0, tPrev = 0;
  // effects (overlay px): sparks, rings, hit markers, the weapon's kanji pop, the lock-on, the sweep trail
  const parts = [], rings = [], hits = [];
  let pop = null, lastId = null, lockKey = null, lockT = 0, lastX = null, lastY = 0;
  const spark = (x, y, vx, vy, life, col) => { if (parts.length < 300) parts.push({ x, y, vx, vy, life, age: 0, col }); };
  const sparks = (x, y, n, sp, col, life = 0.35) => { for (let i = 0; i < n; i++) { const a = Math.random() * TAU, s = sp * (0.3 + 0.7 * Math.random()); spark(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + 0.5 * Math.random()), col); } };
  // where each bullet lands: a hit marker (bigger on a thing that breaks)
  if (game.bus) game.bus.on('impact', (e) => {
    if (hits.length > 24) hits.shift();
    const q = proj(e.x, e.y, e.z === undefined ? 0 : e.z);
    hits.push({ x: q[0], y: q[1], t: sights.clock(), big: !!e.target });
  });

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
    g.fillStyle = col; gg.fillStyle = col;
    for (let i = 0; i < P.length; i += 2) { g.fillRect(P[i], P[i + 1], 1, 1); gg.fillRect(P[i], P[i + 1], 1, 1); }
    P.length = 0;
  }
  /** text with an ink outline, glowing */
  function label(s, x, y, font, col, alpha = 1) {
    g.font = gg.font = font; g.textAlign = gg.textAlign = 'center'; g.textBaseline = gg.textBaseline = 'middle';
    g.globalAlpha = gg.globalAlpha = alpha;
    g.lineWidth = 2; g.strokeStyle = INK; g.strokeText(s, x, y);
    g.fillStyle = gg.fillStyle = col; g.fillText(s, x, y); gg.fillText(s, x, y);
    g.globalAlpha = gg.globalAlpha = 1;
  }
  const proj = (x, y, z) => { const q = engine.project(x, y, z); const r = engine.gl.canvas.getBoundingClientRect(); return [(r.left + q.x) / PX, (r.top + q.y) / PX]; };

  const STYLES = {
    carabina(c) {
      const gap = 3 + Math.round(kick * 6), L = 4, R = 8 + kick * 7, base = (c.t * 95) % 360;
      for (let q = 0; q < 3; q++) ring(c.x, c.y, R, R, base + q * 120, base + q * 120 + 62);
      flush(c.lock ? 'rgba(255,214,120,0.9)' : 'rgba(120,220,255,0.85)');
      line(c.x - gap - L, c.y, c.x - gap, c.y); line(c.x + gap, c.y, c.x + gap + L, c.y);
      line(c.x, c.y - gap - L, c.x, c.y - gap); line(c.x, c.y + gap, c.x, c.y + gap + L);
      px(c.x, c.y);
      flush(c.lock ? '#fff4d0' : '#f2f8ff');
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
    /** real seconds (the sights live in real time); a capture may replace it */
    clock: () => performance.now() / 1000,
    /** Draw the sight of the active entry at (sx, sy) css px; mode 'keys' hides it. */
    draw(sx, sy, mode) {
      const w = Math.ceil(innerWidth / PX), h = Math.ceil(innerHeight / PX);
      if (w !== W || h !== Hh) { cv.width = W = w; cv.height = Hh = h; }
      if (gcv.width !== W || gcv.height !== Hh) { gcv.width = W; gcv.height = Hh; }
      g.clearRect(0, 0, W, Hh); gg.clearRect(0, 0, W, Hh);
      g.imageSmoothingEnabled = false;
      if (mode === 'keys') { lastX = null; return; }
      const now = sights.clock(), dt = Math.max(0, Math.min(0.1, now - tPrev));
      tPrev = now;
      const p = game.player, aim = game.aim, z = game.rooms ? game.rooms.z : 0;
      const entry = game.arsenal ? game.arsenal.active : null, id = entry ? entry.id : 'carabina';
      // the carbine's reticle opens on every shot
      const shots = game.weapon ? game.weapon.shots : 0;
      if (shots !== lastShots) {
        kick = Math.min(1, kick + 0.45); lastShots = shots;
        rings.push({ x: sx / PX, y: sy / PX, t: now, r0: 4, r1: 18, dur: 0.22, col: '#bff0ff' });
        sparks(sx / PX, sy / PX, 6, 90, '#ffe2a8', 0.25);
      }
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
      effects(now, dt, entry, id, aim);
      // the glow: the colour layer blurred twice on top, additive
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.filter = 'blur(1.5px)'; g.globalAlpha = 0.9; g.drawImage(gcv, 0, 0);
      g.filter = 'blur(5px)'; g.globalAlpha = 0.7; g.drawImage(gcv, 0, 0);
      g.restore();
    },
  };
  /** the effects around the sight (see the header) */
  function effects(now, dt, entry, id, aim) {
    // the weapon changed: its kanji pops beside the sight, with a ring
    if (id !== lastId) {
      if (lastId !== null && entry) { pop = { glyph: entry.glyph || '', name: entry.name || '', t: now }; rings.push({ x: c.x, y: c.y, t: now, r0: 6, r1: 34, dur: 0.4, col: '#ffffff' }); sparks(c.x, c.y, 18, 110, '#cfefff', 0.45); }
      lastId = id;
    }
    // the sight swept fast: a trail of sparks
    if (lastX !== null) {
      const d = Math.hypot(c.x - lastX, c.y - lastY);
      if (d > 5) for (let i = 0; i < Math.min(6, d / 5); i++) { const f = Math.random(); spark(lastX + (c.x - lastX) * f, lastY + (c.y - lastY) * f, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, 0.25, c.lock ? '#ffd27a' : '#8fe8ff'); }
    }
    lastX = c.x; lastY = c.y;
    // lock-on: brackets snap onto the thing under the sight (they fly in from wide)
    const T = aim && aim.target && aim.target.hit && aim.target.hit.target;
    if (T && T.X1 !== undefined) {
      if (T !== lockKey) { lockKey = T; lockT = now; }
      const a = proj(T.X0, T.Y1, T.z || 0), b = proj(T.X1, T.Y0, T.z || 0);
      let x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      if (x1 - x0 < 300 && y1 - y0 < 220) {
        const s = 1 + 1.4 * (1 - backOut(Math.min(1, (now - lockT) / 0.2))), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
        const hw = Math.max(5, (x1 - x0) / 2 + 2) * s, hh = Math.max(5, (y1 - y0) / 2 + 2) * s, bl = Math.max(3, Math.min(8, Math.min(hw, hh) * 0.5));
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          const X = mx + sx * hw, Y = my + sy * hh;
          line(X, Y, X - sx * bl, Y); line(X, Y, X, Y - sy * bl);
        }
        flush(`rgba(255,214,120,${(0.65 + 0.35 * Math.sin(now * 12)).toFixed(2)})`);
      }
    } else lockKey = null;
    // rings
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i], s = (now - r.t) / r.dur;
      if (s >= 1) { rings.splice(i, 1); continue; }
      const rr = r.r0 + (r.r1 - r.r0) * (1 - (1 - s) * (1 - s));
      ring(r.x, r.y, rr, rr, 0, 360, s > 0.5 ? 1 : 0);
      g.globalAlpha = gg.globalAlpha = 1 - s; flush(r.col); g.globalAlpha = gg.globalAlpha = 1;
    }
    // hit markers: an X that opens and fades; on a thing that breaks, bigger and ringed
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i], s = (now - h.t) / (h.big ? 0.4 : 0.28);
      if (s >= 1) { hits.splice(i, 1); continue; }
      if (s < 0.05 && !h.sp) { h.sp = true; sparks(h.x, h.y, h.big ? 10 : 5, h.big ? 120 : 70, h.big ? '#ffb060' : '#fff0d0', 0.3); }
      const a = (h.big ? 3 : 2) + 3 * s, b = a + (h.big ? 3 : 2);
      for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) line(h.x + sx * a, h.y + sy * a, h.x + sx * b, h.y + sy * b);
      if (h.big) ring(h.x, h.y, 4 + 9 * s);
      g.globalAlpha = gg.globalAlpha = 1 - s * s; flush(h.big ? '#ffc070' : '#ffffff'); g.globalAlpha = gg.globalAlpha = 1;
    }
    // the weapon's kanji, big, rising beside the sight
    if (pop) {
      const s = (now - pop.t) / 1;
      if (s >= 1) pop = null;
      else {
        const e = backOut(Math.min(1, s / 0.18)), y = c.y - 16 - 10 * s;
        label(pop.glyph, c.x + 18, y, `bold ${Math.round(10 + 8 * e)}px ${KANJI}`, '#ffffff', 1 - s * s);
        label(pop.name, c.x + 18, y + 13, '6px monospace', '#cfe6ff', (1 - s) * Math.min(1, s * 6));
      }
    }
    // sparks
    for (let i = parts.length - 1; i >= 0; i--) {
      const q = parts[i];
      q.age += dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 1 - Math.min(1, dt * 4); q.vy = q.vy * (1 - Math.min(1, dt * 4)) + 30 * dt;
      if (q.age >= q.life) { parts.splice(i, 1); continue; }
      const al = 1 - q.age / q.life;
      g.globalAlpha = gg.globalAlpha = al; g.fillStyle = gg.fillStyle = q.col;
      g.fillRect(Math.round(q.x), Math.round(q.y), 1, 1); gg.fillRect(Math.round(q.x), Math.round(q.y), 1, 1);
    }
    g.globalAlpha = gg.globalAlpha = 1;
  }

  return sights;
}
