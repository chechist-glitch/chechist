// AZAHAR game - THE START: the game opens where the loading screen left it - the camera preset 'carga' (director.js)
// and the player SITTING on a stool, waiting for anything: a key, a mouse button, a touch, a pad button. Then they
// stand up (Movimiento: player.sit / player.stand when there, and the bus 'seat' / 'wake') and the camera blends to
// the one chosen in the options (the normal one, or it stays 'carga').
//
//   game.boot = createBoot(game)            (src/dev/play_entry.js)
//   boot.seat({ x, y, z, facing })          the loading screen calls it when it hands over (src/ui/loader.js)
//   boot.waiting, boot.onWake = () => ...   every step: boot.update(dt)

export const BOOT_TUNING = {
  blend: 1.6,          // seconds of the camera's blend to the chosen one after the wake
  stand: 0.6,          // seconds the player is held while standing up when player.stand gives no time
};

export function createBoot(game, o = {}) {
  const T = { ...BOOT_TUNING, ...(o.tune || {}) };
  let waiting = false, chosen = 'juego', hold = 0, padWas = false;
  const doc = typeof window !== 'undefined' ? window : null;
  const any = (e) => {
    if (!waiting) return;
    if (e && e.type === 'keydown' && (e.repeat || e.code === 'F2' || e.code === 'Escape')) return;   // (the menus' own keys)
    boot.wake();
  };
  if (doc) for (const ev of ['keydown', 'mousedown', 'touchstart']) doc.addEventListener(ev, any, { passive: true });

  const boot = {
    tune: T,
    /** true while the player sits waiting for the first press */
    get waiting() { return waiting; },
    /** null, or () => ... called on the wake (the loading screen takes its last words down) */
    onWake: null,
    /** sit the player on a seat (world px: y = the seat) and wait; the camera is the loading screen's meanwhile */
    seat(at) {
      const p = game.player, d = game.director;
      chosen = d.get('preset') === 'carga' ? 'carga' : 'juego';        // what the options chose (they ran before)
      d.setPreset('carga');                                           // (not through the options: not saved)
      if (p.place) p.place(at.x, at.y === undefined ? p.y : at.y, p.world); else { p.x = at.x; if (at.y !== undefined) p.y = at.y; }
      if (at.facing) p.facing = at.facing;
      p.control = false; p.vx = 0;
      if (p.sit) p.sit(at);
      if (game.bus) game.bus.emit('seat', { x: p.x, y: p.y, z: at.z || 0, facing: p.facing });
      waiting = true;
    },
    /** the first press: stand up, the camera to the chosen one (also called by a pad button, boot.update) */
    wake() {
      if (!waiting) return;
      waiting = false;
      const p = game.player;
      if (game.bus) game.bus.emit('wake', { x: p.x, y: p.y });
      const d = p.stand ? p.stand() : null;
      hold = typeof d === 'number' && d > 0 ? d : T.stand;
      if (chosen !== 'carga') game.director.setPreset('juego', T.blend);
      if (boot.onWake) boot.onWake();
    },
    /** one step: keep the player seated while waiting (a pad button wakes), give the control back after standing */
    update(dt) {
      const p = game.player;
      if (waiting) {
        p.control = false; p.vx = 0;
        const pads = doc && doc.navigator && doc.navigator.getGamepads ? doc.navigator.getGamepads() : [];
        let down = false;
        for (const g of pads || []) if (g && g.buttons) for (const b of g.buttons) if (b && b.pressed) down = true;
        if (down && !padWas) boot.wake();
        padWas = down;
        return;
      }
      if (hold > 0 && (hold -= dt) <= 0) p.control = true;
    },
  };
  return boot;
}
