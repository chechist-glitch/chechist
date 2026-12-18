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
//   LOOK     drawn in fat pixels (2 css px) like the sights: it sweeps open, the lit entry pulses.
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
  // the mouse, in css px of the window (the menu is centred on the player's screen point)
  if (typeof window !== 'undefined') window.addEventListener('mousemove', (e) => { mx = e.clientX; my = e.clientY; });

  // ---- the hum: two low sines through a gain, built on first use (a key or a button was pressed: sound may play)
  let audio = null;
  function hum(on) {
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
          if (hover >= 0 && hover !== game.arsenal.index) { game.arsenal.select(hover); game.cameraHit({ shake: 0.12, zoom: 0.025 }); flashT = 0; }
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
      }
      paint(now);
    },
    /** css px of the ring's centre: the player on screen, kept clear of the edges */
    centre() {
      const p = game.player, z = game.rooms ? game.rooms.z : 0, q = game.engine.project(p.x, p.y + 40, z);
      const r = game.engine.gl.canvas.getBoundingClientRect(), R = 170;
      return [Math.max(R + 20, Math.min(innerWidth - R - 20, r.left + q.x)), Math.max(R + 20, Math.min(innerHeight - R - 20, r.top + q.y))];
    },
  };

  function paint(now) {
    if (!g) return;
    const w = Math.ceil(innerWidth / PX), h = Math.ceil(innerHeight / PX);
    if (w !== W || h !== H) { cv.width = W = w; cv.height = H = h; }
    g.clearRect(0, 0, W, H);
    if (k <= 0 && flashT > 0.4) return;
    const list = game.arsenal.list, L = layout(list), c = wheel.centre(), cx = c[0] / PX, cy = c[1] / PX;
    const open = opened ? Math.min(1, (now - opened) / 0.28) : k;            // the sweep
    const R = 70 * (0.6 + 0.4 * k);
    g.imageSmoothingEnabled = false;
    // a dark disc behind, and the ring
    g.globalAlpha = 0.55 * k;
    g.fillStyle = '#04060c';
    g.beginPath(); g.arc(cx, cy, R + 26, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.5 * k;
    g.strokeStyle = '#2a3a48'; g.lineWidth = 1;
    g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke();
    // the slots, appearing one after the other round the ring
    L.slots.forEach((s, j) => {
      const appear = Math.max(0, Math.min(1, open * L.slots.length * 0.9 - j * 0.6));
      if (appear <= 0) return;
      const e = list[s.i], on = s.i === hover, act = s.i === game.arsenal.index, col = GROUP_COL[GROUP(e)];
      const pulse = on ? 0.5 + 0.5 * Math.sin(now * 9) : 0;
      const rr = R * (0.8 + 0.2 * appear) + (on ? 4 : 0), x = cx + Math.cos(s.a) * rr, y = cy - Math.sin(s.a) * rr;
      const size = on ? 11 + pulse * 1.5 : 8;
      g.globalAlpha = k * appear;
      g.fillStyle = on ? 'rgba(255,240,200,0.16)' : 'rgba(8,12,20,0.75)';
      g.fillRect(Math.round(x - size), Math.round(y - size), size * 2, size * 2);
      g.strokeStyle = on ? col : act ? '#6f8a8a' : '#24323e';
      g.strokeRect(Math.round(x - size) + 0.5, Math.round(y - size) + 0.5, size * 2 - 1, size * 2 - 1);
      g.fillStyle = col;
      g.font = `${on ? 13 : 10}px monospace`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      if (on) { g.shadowColor = col; g.shadowBlur = 4 + 4 * pulse; }
      g.fillText(e.glyph || '·', Math.round(x), Math.round(y) + 1);
      g.shadowBlur = 0;
      if (e.key !== null && e.key !== undefined) { g.font = '6px monospace'; g.fillStyle = '#8a9a8a'; g.fillText(e.key, Math.round(x + size - 3), Math.round(y + size - 3)); }
    });
    // the group labels, outside the ring at the middle of each group
    const seen = {};
    for (const s of L.slots) { const gi = GROUP(list[s.i]); (seen[gi] = seen[gi] || []).push(s.a); }
    g.font = '6px monospace'; g.fillStyle = '#7d93a0'; g.globalAlpha = 0.8 * k;
    for (const gi in seen) {
      if (!GROUP_NAME[gi]) continue;
      const as = seen[gi], a = (as[0] + as[as.length - 1]) / 2;
      g.fillText(GROUP_NAME[gi], Math.round(cx + Math.cos(a) * (R + 22)), Math.round(cy - Math.sin(a) * (R + 22)));
    }
    // the lit entry in the middle: name and one line
    if (hover >= 0 && list[hover]) {
      const e = list[hover];
      g.globalAlpha = k;
      g.fillStyle = GROUP_COL[GROUP(e)];
      g.font = '9px monospace';
      g.fillText(`${e.glyph || ''} ${e.name}`, Math.round(cx), Math.round(cy - 5));
      g.fillStyle = '#b8c6cc'; g.font = '6px monospace';
      g.fillText(e.desc || DESC[e.id] || '', Math.round(cx), Math.round(cy + 7));
    }
    // the pick: a quick bright ring
    if (flashT < 0.4) {
      g.globalAlpha = (1 - flashT / 0.4) * 0.9;
      g.strokeStyle = '#fff3d6';
      g.beginPath(); g.arc(cx, cy, R * (1 + flashT * 0.8), 0, Math.PI * 2); g.stroke();
    }
    g.globalAlpha = 1;
  }

  return wheel;
}
