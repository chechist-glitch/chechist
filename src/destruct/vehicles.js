// AZAHAR destruction - THE VEHICLES of the street (Vida's traffic, src/life/traffic.js): every one is a stack of flat
// parts in its lane's layer; while it drives it is no target (its sprites move). A hit ('impact' / 'explode') on it
// stops it for good, the bus says 'vehicle-stopped' { vehicle }, and then its parts are registered, each one with
// its own behaviour, all of them sharing the vehicle's life (its group: enough damage and it burns, then blows up):
//   carroceria, chasis            the shell: dents (sheet metal bends), holes; through the holes the inside shows
//   puerta, capo, maletero,       knocked off whole at the second bullet or the first blast (they fly, clatter)
//   parachoques
//   rueda                         knocked off whole, spinning hard: it rolls away
//   motor, bateria                hit: it smokes and catches fire
//   ventanilla                    (a see-through sprite, not a slab): any hit on the vehicle near it bursts it
//   faro, piloto                  break like glass; their lights go out with them (the group's lights)
//   asiento, salpicadero, volante, conductor, interior   the inside: they break like anything else
// The hit that stopped it is struck again on its parts (it was dealt before they were targets).
//
//   const vehicles = attachVehicles(destruct, game);   // (game.js)   vehicles.remember(e) on every hit of the bus

const LOOSE = {
  puerta: { brk: 0, hp: 2, spin: 1.2 }, capo: { brk: 0, hp: 2, spin: 1.4 }, maletero: { brk: 0, hp: 2, spin: 1.4 },
  parachoques: { brk: 0, hp: 2, spin: 1.6 }, rueda: { brk: 0, hp: 1, spin: 4 },
};
const MAT = { chapa: 'chapa', metal: 'metal', cristal: 'cristal', plastico: 'plastico', tela: 'tela', neon: 'neon' };

/** @param {Object} destruct createDestruct(...) @param {Object} game createGame(...) (game.bus) */
export function attachVehicles(destruct, game) {
  const bus = game.bus, sys = destruct._sys, fx = sys.fx;
  if (!bus) return null;
  const done = new Set(), windows = [];
  let last = null;

  function register(v) {
    if (done.has(v)) return;
    done.add(v);
    const group = { targets: [], lights: (v.group && v.group.lights) || v.lights || [] };
    for (const pc of v.parts || []) {
      const part = pc.part || '';
      for (const s of pc.sprites) {
        if (s._dead) continue;
        if (s.blend !== 'opaque') { if (part === 'ventanilla' || /cristal/.test(pc.name)) windows.push({ v, s }); continue; }
        const t = destruct.register(s, { pieceName: pc.name, kind: 'vehicle', material: MAT[pc.material], group });
        if (!t) continue;
        group.targets.push(t);
        if (t.explosive && group.hp === undefined) group.hp = t.hp;
        t.vehicle = v; t.part = part;
        const L = LOOSE[part];
        if (L) t.loose = { material: MAT[pc.material] || 'chapa', thing: part, brk: L.brk, hp: L.hp, spin: L.spin, ownGroup: true };
      }
    }
  }

  // the hit that stopped it: struck again on its parts, now that they are targets
  bus.on('vehicle-stopped', (e) => {
    const v = e && e.vehicle;
    if (!v) return;
    register(v);
    const b = v.bounds ? v.bounds() : null;
    if (last && b && last.x > b.X0 - 30 && last.x < b.X1 + 30 && last.y > b.Y0 - 30 && last.y < b.Y1 + 30) {
      if (last.kind === 'impact') destruct.impact({ ...last.e, z: (b.zNear + b.zFar) / 2 });
    }
  });

  /** every hit of the bus passes here first (game.js): the windows burst, the engine smokes */
  function remember(kind, e) {
    last = { kind, e, x: e.x, y: e.y };
    const r = kind === 'explode' ? (e.radius || 60) : 14;
    for (let i = windows.length - 1; i >= 0; i--) {
      const w = windows[i], b = w.v.bounds();
      if (e.x < b.X0 - r || e.x > b.X1 + r || e.y < b.Y0 - r || e.y > b.Y1 + r) continue;
      w.s.visible = false;
      const zc = (b.zNear + b.zFar) / 2;
      fx.glitter(e.x, Math.max(b.Y0 + 8, Math.min(b.Y1, e.y)), zc - 4, 10);
      windows.splice(i, 1);
    }
  }

  // the engine: hit, it smokes and catches fire
  destruct.on('break', (e) => {
    const t = e && e.target;
    if (!t || !t.vehicle || (t.part !== 'motor' && t.part !== 'bateria') || t._burning) return;
    t._burning = true;
    const cx = (t.X0 + t.X1) / 2, cy = (t.Y0 + t.Y1) / 2;
    fx.fire(cx, cy, (t.zFront + t.zBase) / 2 - 2, 8, 0.8);
  });

  return { register, remember, get count() { return done.size; } };
}
