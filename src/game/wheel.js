// AZAHAR game - the WEAPON MENU: a radial menu of everything in the arsenal, around the player, while the game
// crawls in slow motion.
//
//   OPEN     hold Tab, the middle mouse button or the gamepad's LB (a TAP of Tab still steps to the next weapon).
//            The game slows to timeScale 0.1 (game.js eases into it), the scene darkens and softens (game.draw reads
//            wheel.k), a low hum plays (Web Audio, if the page may play sound).
//   CHOOSE   the entries sit on a ring around the player, grouped by kind (the carbine, the powers, the physical
//            weapons: a gap and a label between the groups); the direction of the mouse from the centre (or of a
//            stick) lights one: its kanji grows, its name and one line about it show in the middle. Letting go picks
//            it, with a small camera hit. Any number of entries: the ring shares itself out.
//   LOOK     drawn in fat pixels (2 css px) like the sights, and loud: the street darkens round a burst of speed
//            lines and a shock ring, two neon rings turn against each other, the entries fly out of the centre on a
//            spring (one after the other) as hexagons with BIG glowing kanji; the lit one swells, splits its colour
//            (a glitch), gets a beam from the centre, its sector of the ring and sparks circling it, and its kanji
//            fills the middle of the ring; picking it flashes, bursts and flies its kanji to the centre.
//
//   const wheel = createWheel(game);   every step: wheel.update(dt) (the menu key)   every frame: wheel.draw()
//   (the choice and the picture follow the frame rate: at timeScale 0.1 the steps are few)   wheel.open, .k, .timeScale

const PX = 2;
const TAP = 0.18;            // seconds: a shorter press of Tab is a tap (next weapon)

/** one line about each entry (an entry may bring its own: entry.desc) */
const DESC = {
  carabina: 'Ráfaga corta. Rompe lo que toca.',
  'poder-1': 'Golpe al suelo: una onda levanta la calle.',
  'poder-2': 'Una roca en llamas cae donde apuntas.',
  'poder-3': 'Un haz que corta lo que cruza.',
  'poder-4': 'Rayos de neón en neón.',
  'poder-5': 'Un punto que se lo traga todo y revienta.',
  'poder-6': 'Sales disparado y arrasas.',
  arpon: 'Engancha y tira. Arriba, te columpias.',
  iman: 'Mantén: desmonta lo de alrededor. Suelta: lánzalo.',
  mazo: 'Mantén para cargar. Atraviesa paredes.',
  onda: 'Un cono de aire que barre la calle.',
  sierra: 'Un disco que rebota cortando.',
};
const GROUP = (w) => (w.carbine ? 0 : /^poder/.test(w.id) ? 1 : 2);
const GROUP_NAME = ['', 'PODERES', 'ARMAS'];
const GROUP_COL = ['#f4f7ff', '#8ff4ff', '#ffd27a'];
const GROUP_RGB = [[244, 247, 255], [143, 244, 255], [255, 210, 122]];
const TAU = Math.PI * 2;
const KANJI = '"Yu Gothic UI","Yu Gothic","Meiryo","MS Gothic","Noto Sans CJK JP",sans-serif';
const backOut = (x) => { const s = 1.70158; x = Math.min(1, Math.max(0, x)) - 1; return 1 + x * x * ((s + 1) * x + s); };
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

/**
 * @param {Object} game  createGame(...)
 * @param {{ui?: boolean}} [o]
 */
export function createWheel(game, o = {}) {
  const doc = typeof document !== 'undefined' ? document : null;
  let cv = null, g = null, W = 0, H = 0;
  if (o.ui !== false && doc) {
    cv = doc.createElement('canvas');
    cv.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;image-rendering:pixelated;pointer-events:none;z-index:7;';
    doc.body.appendChild(cv);
    g = cv.getContext('2d');
  }
  let held = 0, opened = 0, k = 0, hover = -1, mx = 0, my = 0, flashT = 1, last = 0, lastDraw = 0;
  // effects: particles (overlay px, they outlive the menu a moment), the last hover change, the pick
  const parts = [];
  let hoverT = 0, lastHover = -1, burstAt = -1, pick = null;
  const spawn = (x, y, vx, vy, life, col, size = 1) => { if (parts.length < 500) parts.push({ x, y, vx, vy, life, age: 0, col, size }); };
  const burst = (x, y, n, sp, col, life = 0.6) => {
    for (let i = 0; i < n; i++) { const a = Math.random() * TAU, s = sp * (0.25 + 0.75 * Math.random()); spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.5 + 0.5 * Math.random()), col, Math.random() < 0.25 ? 2 : 1); }
  };
  // the mouse, in css px of the window (the menu is centred on the player's screen point)
  if (typeof window !== 'undefined') window.addEventListener('mousemove', (e) => { mx = e.clientX; my = e.clientY; });

  // ---- the hum: two low sines through a gain, built on first use (a key or a button was pressed: sound may play)
  let audio = null;
  function hum(on) {
    if (game.sound) return;                // (the game's sound plays the menu's own drone: src/audio/game.js)
    try {
      if (!audio && on) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ac = new AC(), gain = ac.createGain();
        gain.gain.value = 0;
        gain.connect(ac.destination);
        for (const [f, v] of [[55, 0.6], [82.4, 0.3], [110, 0.15]]) { const os = ac.createOscillator(), og = ac.createGain(); os.frequency.value = f; og.gain.value = v; os.connect(og); og.connect(gain); os.start(); }
        audio = { ac, gain };
      }
      if (audio) audio.gain.gain.setTargetAtTime(on ? 0.06 : 0, audio.ac.currentTime, on ? 0.12 : 0.2);
    } catch (e) { audio = null; }
  }

  /** the slots of the ring: angles per entry, a gap between the groups */
  function layout(list) {
    const groups = [];
    for (let i = 0; i < list.length; i++) { const gi = GROUP(list[i]); if (!groups[gi]) groups[gi] = []; groups[gi].push(i); }
    const gs = groups.filter(Boolean), gap = 0.5, n = list.length;
    const step = (Math.PI * 2 - gap * gs.length) / Math.max(1, n);
    const slots = [];
    let a = Math.PI / 2 + step / 2;                       // the carbine on top
    for (const grp of gs) {
      for (const i of grp) { slots.push({ i, a }); a -= step; }
      a -= gap;
    }
    return { slots, step };
  }

  const wheel = {
    /** real seconds (the menu lives in real time, not in the slowed game time); a capture may replace it */
    clock: () => performance.now() / 1000,
    /** true while the menu is open */
    get open() { return opened > 0; },
    /** the entry lit now (index in the arsenal, -1 none) */
    get hover() { return hover; },
    /** 0..1: how far it is open (game.draw darkens and softens the scene by it) */
    get k() { return k; },
    /** the time scale it asks for (game.js takes the slower of this and a camera hit's) */
    get timeScale() { return 1 - 0.9 * k; },
    /** One simulation step: open / close on the menu action, choose, pick on release. */
    update(dt) {
      const A = game.input.a;
      const now = wheel.clock(), rdt = Math.max(0, Math.min(0.1, now - (last || now)));
      last = now;
      if (A.menu.held) held += rdt; else held = 0;
      if (A.menu.held && held > TAP && !opened) { opened = now; hover = game.arsenal.index; hum(true); }
      if (A.menu.released) {
        if (opened) {
          if (hover >= 0 && hover !== game.arsenal.index) { game.arsenal.select(hover); game.cameraHit({ shake: 0.12, zoom: 0.025 }); flashT = 0; pick = { i: hover, t: wheel.clock(), done: false }; }
          opened = 0; hum(false);
        } else game.arsenal.next(1);                       // a tap of Tab
      }
    },
    /** Every drawn frame: the opening, the choice (mouse or stick direction from the centre) and the picture. */
    draw() {
      const list = game.arsenal.list;
      const now = wheel.clock(), rdt = Math.max(0, Math.min(0.1, now - (lastDraw || now)));
      lastDraw = now;
      k += ((opened ? 1 : 0) - k) * Math.min(1, rdt / (opened ? 0.08 : 0.12));
      if (k < 0.002) k = 0;
      flashT += rdt;
      for (let i = parts.length - 1; i >= 0; i--) {
        const q = parts[i];
        q.age += rdt; q.x += q.vx * rdt; q.y += q.vy * rdt; q.vx *= 1 - Math.min(1, rdt * 2.2); q.vy = q.vy * (1 - Math.min(1, rdt * 2.2)) - 12 * rdt;
        if (q.age >= q.life) parts.splice(i, 1);
      }
      if (opened && list.length) {
        const c = wheel.centre(), st = game.input.stick, ax = game.input.axis;
        let dx = mx - c[0], dy = my - c[1];
        if (st && (st[0] || st[1])) { dx = st[0]; dy = -st[1]; } else if (game.input.pad && ax) { dx = ax; dy = 0; }
        if (Math.hypot(dx, dy) > 24 || (st && (st[0] || st[1]))) {
          const ang = Math.atan2(-dy, dx), L = layout(list);
          let best = -1, bd = 9;
          for (const s of L.slots) { const d = Math.abs(Math.atan2(Math.sin(ang - s.a), Math.cos(ang - s.a))); if (d < bd) { bd = d; best = s.i; } }
          hover = best;
        }
        if (hover !== lastHover) { lastHover = hover; hoverT = now; burstAt = hover; }
      } else lastHover = -1;
      paint(now);
    },
    /** css px of the ring's centre: the player on screen, kept clear of the edges */
    centre() {
      const p = game.player, z = game.rooms ? game.rooms.z : 0, q = game.engine.project(p.x, p.y + 40, z);
      const r = game.engine.gl.canvas.getBoundingClientRect(), R = 236;
      return [Math.max(R + 20, Math.min(innerWidth - R - 20, r.left + q.x)), Math.max(R + 20, Math.min(innerHeight - R - 20, r.top + q.y))];
    },
  };

  function paint(now) {
    if (!g) return;
    const w = Math.ceil(innerWidth / PX), h = Math.ceil(innerHeight / PX);
    if (w !== W || h !== H) { cv.width = W = w; cv.height = H = h; }
    g.clearRect(0, 0, W, H);
    const picking = pick && now - pick.t < 0.6;
    if (k <= 0 && !parts.length && !picking) return;
    const list = game.arsenal.list, L = layout(list), c = wheel.centre(), cx = c[0] / PX, cy = c[1] / PX;
    const op = opened ? Math.min(1, (now - opened) / 0.42) : 1;                 // the opening, 0..1
    const R = 94 * (0.5 + 0.5 * backOut(op)) * (0.75 + 0.25 * k);
    // an entry's place: it flies out of the centre on a spring, one after the other; the lit one stands out
    const tileXY = (s, j) => {
      const ap = Math.max(0, Math.min(1, (op - j * 0.03) / 0.55)), rr = R * backOut(ap) + (s.i === hover ? 5 : 0);
      return [cx + Math.cos(s.a) * rr, cy - Math.sin(s.a) * rr, ap];
    };
    g.imageSmoothingEnabled = false;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineCap = 'butt';
    if (k > 0) {
      // the street darkens round the ring
      const bg = g.createRadialGradient(cx, cy, R * 0.2, cx, cy, Math.max(W, H) * 0.75);
      bg.addColorStop(0, `rgba(3,5,14,${(0.62 * k).toFixed(3)})`); bg.addColorStop(0.45, `rgba(2,3,10,${(0.5 * k).toFixed(3)})`);
      bg.addColorStop(1, `rgba(0,0,0,${(0.8 * k).toFixed(3)})`);
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      // speed lines: radial strokes turning slowly, a burst of them as it opens
      const fresh = opened ? Math.max(0, 1 - (now - opened) / 0.6) : 0;
      g.lineWidth = 1;
      for (let i = 0; i < 64; i++) {
        const a = i * 2.39996 + now * 0.08 * (i % 2 ? 1 : -1), r0 = R * 1.3 + ((i * 37) % 29), r1 = r0 + 10 + ((i * 53) % 46) + 70 * fresh;
        g.strokeStyle = rgba(i % 5 ? [110, 190, 255] : [255, 200, 120], (0.06 + 0.32 * fresh) * k);
        g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); g.stroke();
      }
      // the shock ring of the opening
      if (opened && now - opened < 0.55) {
        const s = (now - opened) / 0.55;
        g.strokeStyle = rgba([200, 248, 255], (1 - s) * 0.9); g.lineWidth = 3 * (1 - s) + 0.5;
        g.beginPath(); g.arc(cx, cy, R * (0.2 + 1.9 * s), 0, TAU); g.stroke();
      }
      // neon rings turning against each other, and ticks
      g.shadowColor = '#5fd8ff'; g.shadowBlur = 6; g.lineWidth = 1;
      g.strokeStyle = rgba([95, 216, 255], 0.6 * k);
      g.beginPath(); g.arc(cx, cy, R, 0, TAU); g.stroke();
      g.setLineDash([6, 4, 1, 4]); g.lineDashOffset = -now * 30;
      g.strokeStyle = rgba([160, 236, 255], 0.5 * k);
      g.beginPath(); g.arc(cx, cy, R + 7, 0, TAU); g.stroke();
      g.setLineDash([2, 6]); g.lineDashOffset = now * 22;
      g.strokeStyle = rgba([255, 200, 120], 0.45 * k);
      g.beginPath(); g.arc(cx, cy, R - 10, 0, TAU); g.stroke();
      g.setLineDash([]);
      for (let i = 0; i < 72; i++) {
        const a = i / 72 * TAU - now * 0.25, l = i % 6 ? 2 : 5;
        g.strokeStyle = rgba([120, 210, 255], (i % 6 ? 0.25 : 0.65) * k);
        g.beginPath(); g.moveTo(cx + Math.cos(a) * (R + 12), cy + Math.sin(a) * (R + 12)); g.lineTo(cx + Math.cos(a) * (R + 12 + l), cy + Math.sin(a) * (R + 12 + l)); g.stroke();
      }
      // the lit entry: its sector of the ring and a beam from the centre
      const hj = L.slots.findIndex((s) => s.i === hover);
      if (hj >= 0) {
        const hs = L.slots[hj], e = list[hs.i], col = GROUP_RGB[GROUP(e)], pulse = 0.5 + 0.5 * Math.sin(now * 10);
        g.shadowColor = GROUP_COL[GROUP(e)]; g.shadowBlur = 10;
        g.strokeStyle = rgba(col, (0.55 + 0.35 * pulse) * k); g.lineWidth = 4;
        g.beginPath(); g.arc(cx, cy, R + 3, -hs.a - L.step * 0.46, -hs.a + L.step * 0.46); g.stroke();
        const [tx, ty] = tileXY(hs, hj);
        const beam = g.createLinearGradient(cx, cy, tx, ty);
        beam.addColorStop(0, rgba(col, 0)); beam.addColorStop(1, rgba(col, 0.75 * k));
        g.strokeStyle = beam; g.lineWidth = 2;
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(tx, ty); g.stroke();
      }
      g.shadowBlur = 0;
      g.globalCompositeOperation = 'source-over';
      // the middle: the lit entry's kanji, huge and faint behind scanlines, its name and one line about it
      if (hover >= 0 && list[hover]) {
        const e = list[hover], gi = GROUP(e), pop = backOut(Math.min(1, (now - hoverT) / 0.22));
        const big = Math.round(R * 0.95 * (0.55 + 0.45 * pop));
        g.font = `bold ${big}px ${KANJI}`;
        g.globalAlpha = 0.36 * k; g.fillStyle = GROUP_COL[gi]; g.shadowColor = GROUP_COL[gi]; g.shadowBlur = 14;
        g.fillText(e.glyph || '', cx, cy - 4);
        g.shadowBlur = 0;
        g.globalAlpha = 0.25 * k; g.fillStyle = '#000';
        for (let y = Math.round(cy - big / 2); y < cy + big / 2; y += 2) g.fillRect(Math.round(cx - big / 2), y, big, 1);
        g.globalAlpha = k;
        g.font = 'bold 12px monospace'; g.fillStyle = '#ffffff'; g.shadowColor = GROUP_COL[gi]; g.shadowBlur = 6;
        g.fillText(e.name, Math.round(cx), Math.round(cy - 4));
        g.shadowBlur = 0;
        g.font = '6px monospace'; g.fillStyle = '#c8d6dc';
        g.fillText(e.desc || DESC[e.id] || '', Math.round(cx), Math.round(cy + 9));
      }
      // the entries: hexagons with big glowing kanji
      L.slots.forEach((s, j) => {
        const [x, y, ap] = tileXY(s, j);
        if (ap <= 0) return;
        const e = list[s.i], gi = GROUP(e), col = GROUP_RGB[gi], on = s.i === hover, act = s.i === game.arsenal.index;
        const swell = on ? backOut(Math.min(1, (now - hoverT) / 0.18)) : 0, size = (10.5 + 6 * swell) * (0.4 + 0.6 * ap);
        g.globalAlpha = k * Math.min(1, ap * 1.5);
        g.beginPath();
        for (let q = 0; q < 6; q++) { const a = q / 6 * TAU + Math.PI / 6; g[q ? 'lineTo' : 'moveTo'](x + Math.cos(a) * size, y + Math.sin(a) * size); }
        g.closePath();
        const fill = g.createLinearGradient(x, y - size, x, y + size);
        fill.addColorStop(0, rgba(col, on ? 0.4 : act ? 0.22 : 0.1)); fill.addColorStop(1, 'rgba(4,8,16,0.88)');
        g.fillStyle = fill; g.fill();
        g.lineWidth = 1; g.strokeStyle = on ? GROUP_COL[gi] : rgba(col, act ? 0.85 : 0.35);
        if (on || act) { g.shadowColor = GROUP_COL[gi]; g.shadowBlur = on ? 9 : 4; }
        g.stroke(); g.shadowBlur = 0;
        const glyph = e.glyph || '·';
        g.font = `bold ${Math.round(size * 1.3)}px ${KANJI}`;
        if (on) {                                                         // the colour splits, a glitch now and then
          const jx = Math.sin(now * 37) > 0.7 ? 2 : 1;
          g.globalCompositeOperation = 'lighter';
          g.fillStyle = 'rgba(255,40,100,0.75)'; g.fillText(glyph, x - jx, y + 1);
          g.fillStyle = 'rgba(40,220,255,0.75)'; g.fillText(glyph, x + jx, y + 1);
          g.globalCompositeOperation = 'source-over';
        }
        g.shadowColor = GROUP_COL[gi]; g.shadowBlur = on ? 10 : 4;
        g.fillStyle = on ? '#ffffff' : GROUP_COL[gi];
        g.fillText(glyph, x, y + 1);
        g.shadowBlur = 0;
        if (e.key !== null && e.key !== undefined) { g.font = '6px monospace'; g.fillStyle = '#8a9a8a'; g.fillText(e.key, Math.round(x + size - 2), Math.round(y + size - 2)); }
        if (on && Math.random() < 0.7) { const a = now * 6 + Math.random() * 0.5; spawn(x + Math.cos(a) * (size + 3), y + Math.sin(a) * (size + 3), -Math.sin(a) * 26, Math.cos(a) * 26, 0.4, GROUP_COL[gi]); }
        if (burstAt === s.i) { burst(x, y, 26, 120, GROUP_COL[gi], 0.6); burstAt = -1; }
        if (pick && !pick.done && pick.i === s.i) { burst(x, y, 70, 240, '#fff3d6', 0.8); Object.assign(pick, { done: true, x, y, glyph, col: GROUP_COL[gi] }); }
      });
      // the group labels, outside the ring at the middle of each group
      const seen = {};
      for (const s of L.slots) { const gi = GROUP(list[s.i]); (seen[gi] = seen[gi] || []).push(s.a); }
      g.font = '6px monospace'; g.fillStyle = '#7d93a0'; g.globalAlpha = 0.85 * k * op;
      for (const gi in seen) {
        if (!GROUP_NAME[gi]) continue;
        const as = seen[gi], a = (as[0] + as[as.length - 1]) / 2;
        g.fillText(GROUP_NAME[gi], Math.round(cx + Math.cos(a) * (R + 26)), Math.round(cy - Math.sin(a) * (R + 26)));
      }
      g.globalAlpha = 1;
    }
    // the pick: its kanji flies to the middle growing, and a bright ring opens
    if (picking && pick.done) {
      const s = (now - pick.t) / 0.6, e = Math.min(1, s * 1.6);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.max(0, 1 - s);
      g.strokeStyle = '#fff3d6'; g.lineWidth = 2 * (1 - s) + 0.5;
      g.beginPath(); g.arc(cx, cy, 20 + 140 * s, 0, TAU); g.stroke();
      g.font = `bold ${Math.round(16 + 50 * e)}px ${KANJI}`;
      g.fillStyle = pick.col; g.shadowColor = pick.col; g.shadowBlur = 16;
      g.fillText(pick.glyph, pick.x + (cx - pick.x) * e, pick.y + (cy - pick.y) * e);
      g.shadowBlur = 0; g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
    // the particles
    if (parts.length) {
      g.globalCompositeOperation = 'lighter';
      for (const q of parts) { g.globalAlpha = Math.max(0, 1 - q.age / q.life); g.fillStyle = q.col; g.fillRect(Math.round(q.x), Math.round(q.y), q.size, q.size); }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
  }

  return wheel;
}
