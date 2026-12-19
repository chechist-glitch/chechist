// AZAHAR game - THE START: the game opens where the loading screen left it - the camera preset 'carga' (director.js)
// and the player SITTING on a stool, waiting for anything: a key, a mouse button, a touch, a pad button. Then they
// stand up (Movimiento: player.sit / player.stand when there, and the bus 'seat' / 'wake') and the camera blends to
// the one chosen in the options (the normal one, or it stays 'carga').
//
//   game.boot = createBoot(game)            (src/dev/play_entry.js)
//   game.startSeated({ seat: { x, y, z, facing }, camera: 'carga' | { x, y, zoom, ... }, shot? })   the loading screen calls
//                                           it as it hands over (src/ui/loader.js); 'carga' = its last shot, held
//                                           exactly (director.lock) until the press, then let go on a blend
//   bus: 'intro:press' on the press (and 'wake', for Movimiento), 'intro:done' once the player has the control
//   boot.waiting, boot.onWake = () => ...   every step: boot.update(dt)

/** the last shot of the loading screen (src/ui/loader_scene.js): the camera while the player sits waiting */
export const LOADER_SHOT = { x: 1040, y: 84, zoom: 1.55, shiftY: 0, pitch: 1 * Math.PI / 180, roll: 0, yaw: 0, fisheye: 0.08 };

export const BOOT_TUNING = {
  blend: 1.6,          // seconds of the camera's blend to the chosen one after the wake
  stand: 0.6,          // seconds the player is held while standing up when player.stand gives no time
};

export function createBoot(game, o = {}) {
  const T = { ...BOOT_TUNING, ...(o.tune || {}) };
  let waiting = false, chosen = 'juego', hold = 0, padWas = false, seatAt = null;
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
    seat(at, o = {}) {
      const p = game.player, d = game.director;
      seatAt = { x: at.x, y: at.y === undefined ? p.y : at.y };
      chosen = d.get('preset') === 'carga' ? 'carga' : 'juego';        // what the options chose (they ran before)
      d.setPreset('carga');                                           // (not through the options: not saved)
      // (Movimiento's player.sit places them on the seat, feet on the floor, and holds them there; else held here)
      if (p.sit) p.sit(at);
      else { if (p.place) p.place(at.x, at.y === undefined ? p.y : at.y, p.world); else { p.x = at.x; if (at.y !== undefined) p.y = at.y; } if (at.facing) p.facing = at.facing; }
      p.control = false; p.vx = 0;
      if (game.bus) game.bus.emit('seat', { x: p.x, y: p.y, z: at.z || 0, facing: p.facing });
      const shot = o.shot || (o.camera === 'carga' ? LOADER_SHOT : o.camera && typeof o.camera === 'object' ? o.camera : null);
      // nothing of the game's own on screen while waiting: the sight, the help panel, the weapon bar
      if (game.aim && game.aim.hide) game.aim.hide(true);
      if (game.arsenal && game.arsenal.hide) game.arsenal.hide(true);
      if (shot && d.lock) d.lock(shot);
      waiting = true;
    },
    /** the first press: stand up, the camera to the chosen one (also called by a pad button, boot.update) */
    wake() {
      if (!waiting) return;
      waiting = false;
      const p = game.player;
      if (game.bus) { game.bus.emit('intro:press', { x: p.x, y: p.y }); game.bus.emit('wake', { x: p.x, y: p.y }); }
      if (game.director.unlock) game.director.unlock(T.blend);
      if (game.aim && game.aim.hide) game.aim.hide(false);
      if (game.arsenal && game.arsenal.hide) game.arsenal.hide(false);
      const d = p.stand ? p.stand() : null;
      hold = typeof d === 'number' && d > 0 ? d : T.stand;
      if (chosen !== 'carga') game.director.setPreset('juego', T.blend);
      if (boot.onWake) boot.onWake();
    },
    /** one step: keep the player seated while waiting (a pad button wakes), give the control back after standing */
    update(dt) {
      const p = game.player;
      if (waiting) {
        p.control = false; p.vx = 0; p.vy = 0;
        if (seatAt && !p.sit) { p.x = seatAt.x; p.y = seatAt.y; }          // (held on the seat until Movimiento sits them)
        const pads = doc && doc.navigator && doc.navigator.getGamepads ? doc.navigator.getGamepads() : [];
        let down = false;
        for (const g of pads || []) if (g && g.buttons) for (const b of g.buttons) if (b && b.pressed) down = true;
        if (down && !padWas) boot.wake();
        padWas = down;
        return;
      }
      if (hold > 0 && (hold -= dt) <= 0) { p.control = true; if (game.bus) game.bus.emit('intro:done', { x: p.x, y: p.y }); }
    },
  };
  game.startSeated = (q = {}) => boot.seat(q.seat || q, q);
  return boot;
}
