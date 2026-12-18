// AZAHAR game - a tiny event bus shared by the game systems and the other sessions' modules.
//
//   const bus = createBus();
//   const off = bus.on('impact', (e) => { ... });   // e = { x, y, z, dir: [dx, dy], energy }
//   bus.emit('impact', { x, y, z, dir, energy });
//
// Events of the game (the contract with the Destruction session, src/destruct/*). World px (1 m = 42 px), z = depth
// of the plane where it happens (0 on the street, 38.4 + zRel inside a shop); energy in src/destruct units:
// 30 = a bullet, 100 = a hand grenade at its centre.
//   'impact'  { x, y, z, dir: [dx, dy], energy, normal: [nx, ny], surface, target? }  a bullet hit something
//             (dir: unit vector of the shot; surface: 'solid' | 'floor' | 'wall' | 'target'; target: only an object
//             handed back by weapon.hitTest - src/destruct takes e.target as one of its Targets, never a string)
//   'explode' { x, y, z, radius, energy }                                             something blew up
//             (radius in world px, default 60)
//   'shake'   { strength }               anyone -> the camera director (0..1, adds camera trauma; more is capped)
//   'camhit'  { shake, zoom, flash, slow, slowTime }  anyone -> game.cameraHit: trauma, zoom punch (fraction, 0.06 =
//             6 % in), an exposure flash (0.35 = +35 % for an instant), a moment of slow motion (time scale, e.g.
//             0.25, for slowTime real seconds)
//   'shoot'   { x, y, z, dir, weapon }   'jump' { x, y, vx }   'land' { x, y, speed, k }   'step' { x, y, z, run }
//   'enter' { shop }   'exit' { shop }   (rooms.js; shop = the slot record of CONTRATO.md)

/** @returns {{on:(type:string, fn:Function) => () => void, emit:(type:string, ev?:Object) => void, off:(type:string, fn:Function) => void}} */
export function createBus() {
  const map = new Map();
  const bus = {
    on(type, fn) {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(fn);
      return () => bus.off(type, fn);
    },
    off(type, fn) {
      const a = map.get(type);
      if (!a) return;
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    emit(type, ev = {}) {
      const a = map.get(type);
      if (!a) return;
      for (const fn of a.slice()) fn(ev);
    },
  };
  return bus;
}
