// AZAHAR life - LIGHT BUDGET of the life systems. Every light a life system adds (vehicle lamps, drone spots, screens,
// room lamps ...) is registered here; each frame only the `max` most important of the ones that touch the frame stay
// on, and only the `maxVol` strongest of those keep their volumetric shaft. The others stop being LIGHTS (their
// sprites still glow through the emissive map), so what life costs in light passes is bounded whatever the traffic.
//
//   createLightBudget(engine, { max, maxVol }) -> { add(light, prio), want(light, on), update(), stats() }
//     add      register a light (prio: 2 = keep first, 0.5 = drop first); returns the light
//     want     the system's own switch for that light (a system turned off, a strobe between flashes ...)
//     update   rank and switch; call once per frame after every life system has moved its lights
//
// Measured on an RTX 2080 Ti at 1920x804 (cine shots): the market alone shows 50-57 lights; with life and no budget
// 71-86. The default budget keeps life to 14 lights, 3 of them volumetric.

const CAM_D = 384;

export function createLightBudget(engine, o = {}) {
  const items = [];
  const byLight = new Map();
  const ranked = [];
  let shown = 0, vols = 0;

  function add(l, prio = 1) {
    const it = { l, prio, vol: l.volumetric || 0, want: true, score: 0 };
    items.push(it); byLight.set(l, it);
    l.enabled = false;
    return l;
  }
  function want(l, on) { const it = byLight.get(l); if (it) it.want = !!on; }

  function update() {
    const cam = engine.camera, cv = engine.canvas;
    const W = parseFloat(cv.style.width) || cv.clientWidth || cv.width, H = parseFloat(cv.style.height) || cv.clientHeight || cv.height;
    // the frame on the plane z = 0 (lens included); at depth z it is that rectangle scaled about the camera by 1 / p
    const a = engine.unproject(0, 0, 0), b = engine.unproject(W, H, 0);
    const cx = cam.x, cy = cam.y;
    const xl = a.x - cx, xr = b.x - cx, yt = a.y - cy, yb = b.y - cy;
    ranked.length = 0;
    for (const it of items) {
      const l = it.l;
      it.score = 0;
      if (!it.want || !(l.intensity > 0)) continue;
      const p = CAM_D / (CAM_D + Math.max(l.z, -CAM_D + 40));
      const R = l.radius || 0;
      const dx = l.x - cx, dy = l.y - cy;
      if (dx + R < xl / p || dx - R > xr / p || dy - R > yt / p || dy + R < yb / p) continue;
      it.score = it.prio * l.intensity * Math.min(R * p, 420);
      ranked.push(it);
    }
    ranked.sort((u, v) => v.score - u.score);
    const max = api.max, maxVol = api.maxVol;
    shown = Math.min(max, ranked.length); vols = 0;
    for (let i = 0; i < ranked.length; i++) {
      const it = ranked[i], on = i < max;
      it.l.enabled = on;
      if (it.vol > 0) { const v = on && vols < maxVol; it.l.volumetric = v ? it.vol : 0; if (v) vols++; }
    }
    for (const it of items) if (!(it.score > 0)) it.l.enabled = false;
  }

  const api = {
    add, want, update,
    /** the budget (live: can be changed at run time) */
    max: o.max === undefined ? 14 : o.max, maxVol: o.maxVol === undefined ? 3 : o.maxVol,
    stats: () => ({ lights: items.length, shown, volumetric: vols, max: api.max, maxVol: api.maxVol }),
  };
  return api;
}
