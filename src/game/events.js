// AZAHAR game - a tiny event bus shared by the game systems and the other sessions' modules.
//
//   const bus = createBus();
//   const off = bus.on('impact', (e) => { ... });   // e = { x, y, z, dir: [dx, dy], energy }
//   bus.emit('impact', { x, y, z, dir, energy });
//
// Events of the game (the contract with the Destruction session, src/destruct/*):
//   'impact'  { x, y, z, dir: [dx, dy], energy, normal?: [nx, ny], target?: string }  a bullet hit something
//   'explode' { x, y, z, radius, energy }                                             something blew up
//   'shake'   { strength }               anyone -> the camera director (0..1, adds camera trauma)
//   'shoot'   { x, y, z, dir, weapon }   'jump' { x, y }   'land' { x, y, speed }
//   'enter' { shop }   'exit' { shop }   (rooms.js)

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
