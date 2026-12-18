// AZAHAR game - the ARSENAL: one slot of weapons and powers, one trigger. Every weapon or power of any session plugs
// in with register(); the trigger (J / X / mouse button / gamepad X or RT) goes to the active one; the carbine of
// weapon.js is the entry 'carabina' and fires by itself when it is active.
//
//   const id = game.arsenal.register({
//     id: 'arpon', key: '7', name: 'ARPÓN', glyph: '銛',
//     fire(ctx)          trigger pressed                     ctx = { game, aim: [dx, dy], x, y, z, facing, t }
//     hold(dt, ctx)      every step while the trigger is held (charge, beam, magnet)
//     release(ctx)       trigger let go
//     update(dt, ctx)    every step whether active or not (what is still flying, swinging, falling)
//     select(), deselect()   when it becomes / stops being the active one
//   });
//   game.arsenal.select('arpon' | index)   game.arsenal.next(+1 | -1)   game.arsenal.active   game.arsenal.list
//
// CONTROLS: the digit of an entry picks it (the same digit again goes back to the carbine); the mouse wheel, Tab
// (next) and Q (previous), gamepad RB / LB walk the list. Keys agreed between the sessions: 0 the carbine, 1..6 the
// powers of src/destruct/powers.js, 7 8 9 the physical weapons; more entries are reached with the wheel.
// AIM: horizontal towards the facing; holding UP aims 55 degrees up, holding DOWN in the air 45 degrees down.
// HUD: one line at the bottom left, the active entry lit (DOM, pointer-events none; hud: false hides it).

const AIM_UP = 55 * Math.PI / 180, AIM_DOWN = -45 * Math.PI / 180;

/**
 * @param {Object} game  createGame(...)
 * @param {{hud?: boolean}} [o]
 */
export function createArsenal(game, o = {}) {
  const list = [{ id: 'carabina', key: '0', name: 'CARABINA', glyph: '銃', carbine: true }];
  let active = 0, hud = null;
  const ctx = { game, aim: [1, 0], x: 0, y: 0, z: 0, facing: 1, t: 0 };

  function drawHud() {
    if (!hud) return;
    hud.innerHTML = list.map((w, i) => {
      const on = i === active;
      const label = [w.key, w.glyph, w.name].filter((s) => s !== null && s !== undefined && s !== '').join(' ');
      return `<span style="padding:2px 6px;margin-right:3px;border:1px solid ${on ? '#ffd27a' : 'transparent'};color:${on ? '#fff3d6' : '#8a9a8a'};${on ? 'text-shadow:0 0 6px #ffb347;' : ''}">${label}</span>`;
    }).join('');
  }
  if (o.hud !== false && typeof document !== 'undefined') {
    hud = document.createElement('div');
    hud.style.cssText = 'position:fixed;left:8px;bottom:8px;font:11px monospace;letter-spacing:1px;pointer-events:none;'
      + 'background:rgba(0,4,8,0.45);padding:4px 6px;border-radius:2px;z-index:5;white-space:nowrap;';
    document.body.appendChild(hud);
  }

  function setActive(i) {
    if (i === active || i < 0 || i >= list.length) return;
    const was = list[active];
    if (was.deselect) was.deselect();
    active = i;
    if (list[i].select) list[i].select();
    drawHud();
  }
  const indexOf = (k) => (typeof k === 'number' ? k : list.findIndex((w) => w.id === k));

  const arsenal = {
    list,
    get active() { return list[active]; },
    get index() { return active; },
    get hud() { return hud; },
    /** Add a weapon or a power (see the header); returns its index. A digit key already taken is dropped. */
    register(w) {
      if (!w || !w.id) throw new Error('arsenal: an entry needs an id');
      const e = { ...w, key: w.key === undefined || w.key === null ? null : String(w.key) };
      if (e.key !== null && list.some((q) => q.key === e.key)) e.key = null;
      list.push(e);
      drawHud();
      return list.length - 1;
    },
    /** Pick an entry by id or index; picking the active one again gives the carbine back. */
    select(k) { const i = indexOf(k); setActive(i === active ? 0 : i); },
    /** Walk the list (+1 next, -1 previous). */
    next(d = 1) { setActive(((active + d) % list.length + list.length) % list.length); },
    /** One simulation step: the selection inputs, the trigger of the active entry (if enabled: not while a
     *  shop door owns the player), every entry's update. */
    update(dt, t, enabled = true) {
      const input = game.input, A = input.a, p = game.player;
      if (input.digit !== null && input.digit !== undefined) {
        const i = list.findIndex((w) => w.key === input.digit);
        if (i >= 0) setActive(i === active ? 0 : i);
      }
      if (A.next.pressed) arsenal.next(1);
      if (A.prev.pressed) arsenal.next(-1);
      if (input.wheel) arsenal.next(input.wheel > 0 ? 1 : -1);
      // the context of this step: where the hand is and where it points
      const ang = A.up.held ? AIM_UP : (A.down.held && !p.grounded ? AIM_DOWN : 0);
      ctx.facing = p.facing || 1;
      ctx.aim[0] = Math.cos(ang) * ctx.facing; ctx.aim[1] = Math.sin(ang);
      const m = game.avatar.muzzle(p);
      ctx.x = m[0]; ctx.y = m[1]; ctx.z = game.rooms ? game.rooms.z : 0; ctx.t = t;
      const w = list[active];
      if (!w.carbine) {
        const sh = A.shoot, live = p.control && enabled;
        if (sh.pressed && live && w.fire) w.fire(ctx);
        if (sh.held && live && w.hold) w.hold(dt, ctx);
        if (sh.released && w.release) w.release(ctx);
        if (sh.held || sh.pressed) p.aim = 0;              // the arms come up as for the carbine
      }
      for (const e of list) if (e.update) e.update(dt, ctx);
    },
  };
  drawHud();
  return arsenal;
}
