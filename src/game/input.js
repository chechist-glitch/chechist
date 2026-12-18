// AZAHAR game - input: keyboard + gamepad (standard mapping) folded into a handful of ACTIONS, polled once per
// simulation step. Every action has  held  (boolean),  pressed  (went down this step) and  released.
//
//   Actions   left right up down   jump   run   shoot   alt   use   next prev   menu (wheel.js)
//   Keyboard  A D / arrows, W / up (enter a shop), S / down (crouch, leave a shop), E use (a shop door: in / out)
//             Space / K / Z jump,   Shift run,   J / X / left mouse button shoot,   right mouse button alt
//             (secondary: a grenade at the sight),   Tab or the middle mouse button: the weapon menu (held; a
//             tap of Tab = next weapon),   Q previous weapon
//   Gamepad   left stick or d-pad (stick pushed past 85 % also runs), A jump, X / RT shoot, B / LT run, RB / LB
//             next weapon, LB the weapon menu (held), right stick aims (input.stick: [x, y], y up, 0 inside the dead zone)
//   Also per poll: input.digit (the digit key pressed since the last poll, '0'..'9', or null) and input.wheel
//   (mouse wheel notches since the last poll, + = down / next).
//
// A SCRIPT can replace the devices (captures, demos, tests): input.script = (t) => ({ right: true, jump: t > 1 })
// is asked every step for the actions held at simulation time t; edges are derived the same way.

export const ACTIONS = ['left', 'right', 'up', 'down', 'jump', 'run', 'shoot', 'alt', 'use', 'next', 'prev', 'menu'];

const KEYMAP = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  Space: 'jump', KeyK: 'jump', KeyZ: 'jump',
  ShiftLeft: 'run', ShiftRight: 'run',
  KeyJ: 'shoot', KeyX: 'shoot',
  Tab: 'menu', KeyQ: 'prev', KeyE: 'use',
};

/**
 * @param {Window|EventTarget} [target=window]
 * @returns {Object} input: { a: {action: {held, pressed, released}}, axis (-1..1), poll(t), script, pad (bool) }
 */
export function createInput(target = typeof window !== 'undefined' ? window : null) {
  const keys = new Set();
  let mouse = false, mouseR = false, mouseM = false, digit = null, wheel = 0;
  const taps = new Set();     // keys that went down since the last poll: a tap shorter than a frame still counts
  const input = {
    /** per action: { held, pressed, released } */
    a: Object.fromEntries(ACTIONS.map((k) => [k, { held: false, pressed: false, released: false }])),
    /** analog horizontal axis -1..1 (keyboard gives -1 / 0 / 1) */
    axis: 0,
    /** digit key pressed since the last poll ('0'..'9') or null; mouse wheel notches since the last poll */
    digit: null, wheel: 0,
    /** the gamepad's right stick, [x, y] with y up, [0, 0] inside the dead zone */
    stick: [0, 0],
    /** true while a gamepad is connected and was used last */
    pad: false,
    /** null, or (t) => { action: boolean, ..., axis?: number }: replaces the devices */
    script: null,
    /**
     * Rumble the gamepad that was used last (no-op on keyboard, scripts, or browsers without vibrationActuator).
     * @param {number} strong 0..1 (low-frequency motor) @param {number} weak 0..1 (high-frequency) @param {number} ms
     */
    rumble(strong, weak, ms) {
      if (!input.pad || input.script || typeof navigator === 'undefined' || !navigator.getGamepads) return;
      for (const gp of navigator.getGamepads() || []) {
        const va = gp && gp.connected && gp.vibrationActuator;
        if (va && va.playEffect) va.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strong), weakMagnitude: Math.min(1, weak) }).catch(() => {});
      }
    },
    /** Read the devices (or the script) and update the action states. Call once per simulation step. */
    poll(t) {
      const now = {};
      let axis = 0;
      if (input.script) {
        const s = input.script(t) || {};
        for (const k of ACTIONS) now[k] = !!s[k];
        axis = s.axis !== undefined ? s.axis : (now.right ? 1 : 0) - (now.left ? 1 : 0);
      } else {
        for (const k of ACTIONS) now[k] = false;
        for (const code of keys) { const act = KEYMAP[code]; if (act) now[act] = true; }
        for (const code of taps) { const act = KEYMAP[code]; if (act) now[act] = true; }
        if (mouse) now.shoot = true;
        if (mouseR) now.alt = true;
        if (mouseM) now.menu = true;
        input.stick[0] = 0; input.stick[1] = 0;
        axis = (now.right ? 1 : 0) - (now.left ? 1 : 0);
        const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
        for (const gp of pads || []) {
          if (!gp || !gp.connected) continue;
          const b = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5));
          let ax = gp.axes[0] || 0;
          if (Math.abs(ax) < 0.2) ax = 0;
          if (b(14)) ax = -1;
          if (b(15)) ax = 1;
          const ay = gp.axes[1] || 0;
          const used = ax !== 0 || Math.abs(ay) > 0.5 || gp.buttons.some((x) => x && x.pressed);
          if (used) input.pad = true;
          if (ax !== 0) axis = ax;
          if (ax < -0.3) now.left = true;
          if (ax > 0.3) now.right = true;
          if (ay < -0.6 || b(12)) now.up = true;
          if (ay > 0.6 || b(13)) now.down = true;
          if (b(0)) now.jump = true;
          if (b(2) || b(7)) now.shoot = true;
          if (b(1) || b(6) || Math.abs(ax) > 0.85) now.run = true;
          if (b(5)) now.next = true;
          if (b(4)) now.menu = true;
          const rx = gp.axes[2] || 0, ry = gp.axes[3] || 0;
          if (Math.hypot(rx, ry) > 0.3) { input.stick[0] = rx; input.stick[1] = -ry; input.pad = true; }
        }
      }
      input.axis = Math.max(-1, Math.min(1, axis));
      taps.clear();
      input.digit = input.script ? null : digit; digit = null;
      input.wheel = input.script ? 0 : wheel; wheel = 0;
      for (const k of ACTIONS) {
        const st = input.a[k];
        st.pressed = now[k] && !st.held;
        st.released = !now[k] && st.held;
        st.held = now[k];
      }
      return input;
    },
  };
  if (target && target.addEventListener) {
    target.addEventListener('keydown', (e) => {
      if (KEYMAP[e.code]) { keys.add(e.code); if (!e.repeat) taps.add(e.code); input.pad = false; if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault(); }
      const m = /^(?:Digit|Numpad)([0-9])$/.exec(e.code);
      if (m && !e.repeat) digit = m[1];
    });
    target.addEventListener('keyup', (e) => keys.delete(e.code));
    target.addEventListener('blur', () => { keys.clear(); mouse = false; mouseR = false; });
    target.addEventListener('mousedown', (e) => { if (e.button === 0) mouse = true; if (e.button === 2) mouseR = true; if (e.button === 1) { mouseM = true; e.preventDefault(); } input.pad = false; });
    target.addEventListener('mouseup', (e) => { if (e.button === 0) mouse = false; if (e.button === 2) mouseR = false; if (e.button === 1) mouseM = false; });
    target.addEventListener('contextmenu', (e) => e.preventDefault());
    target.addEventListener('wheel', (e) => { wheel += Math.sign(e.deltaY); }, { passive: true });
  }
  return input;
}
