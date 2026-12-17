// AZAHAR life - AMBIENCE: everything that moves and blinks around the people.
//
//   installAmbient(engine, info, opts) -> { set(on), stats(), roomFx(room, slot) }
//
//   traffic     cars, a van and scooters pass on the far lane with their headlamps on (volumetric spots through
//               the rain), tail lamps, exhaust plumes; pure functions of time, looping out of frame
//   drones      small quadcopters with blinking navigation LEDs; a police drone sweeps the street with a spot
//   neons       some of the small sign slabs of the facades get a dying-neon / buzz driver (with their light)
//   LEDs        running LED strips under the stall canopies, scrolling tickers, wall screens whose ads rotate
//   fans        extractor fans that turn (the steam of the noodle bar comes out of one)
//   sway        the cables, festoons and laundry overhead bob in the wind
//
// All the generated sprites share ONE small atlas, and each depth band is its own layer (one batch).
// Deterministic: fixed seeds, positions are pure functions of the scene time.

import { createSpriteData } from '../art/spritedata.js';
import { FONT_TINY, layoutText } from '../art/font.js';
import { makeCar, makeVan, makeScooter } from '../art/city/vehicles.js';
import { placePiece, LIGHT } from '../art/city/core.js';
import { P as parallax, LAYER_Z } from '../world/layout.js';

// --------------------------------------------------------------------------------------- a tiny sheet builder
function makeSheet() {
  const items = [];
  return {
    /** add a w x h frame drawn by fn(set) with set(x, y, albedo[r,g,b], emissive[r,g,b]?) (row 0 = top) */
    add(w, h, ax, ay, fn) {
      const alb = new Uint8ClampedArray(w * h * 4), emi = new Uint8ClampedArray(w * h * 4);
      fn((x, y, a, e) => {
        x |= 0; y |= 0;
        if (x < 0 || y < 0 || x >= w || y >= h) return;
        const i = (y * w + x) * 4;
        alb[i] = a[0]; alb[i + 1] = a[1]; alb[i + 2] = a[2]; alb[i + 3] = 255;
        if (e) { emi[i] = e[0]; emi[i + 1] = e[1]; emi[i + 2] = e[2]; } else { emi[i] = emi[i + 1] = emi[i + 2] = 0; }
      });
      items.push({ w, h, ax, ay, alb, emi });
      return items.length - 1;
    },
    build(W = 512) {
      const order = items.map((_, i) => i).sort((a, b) => items[b].h - items[a].h);
      let x = 0, y = 0, sh = 0;
      const pos = [];
      for (const i of order) { const it = items[i]; if (x + it.w + 1 > W) { x = 0; y += sh + 1; sh = 0; } pos[i] = [x, y]; x += it.w + 1; sh = Math.max(sh, it.h); }
      const sd = createSpriteData(W, y + sh + 1);
      sd.frames = items.map((it, i) => {
        const [px, py] = pos[i];
        for (let yy = 0; yy < it.h; yy++) for (let xx = 0; xx < it.w; xx++) {
          const si = (yy * it.w + xx) * 4, di = ((py + yy) * W + px + xx) * 4;
          if (!it.alb[si + 3]) continue;
          for (let q = 0; q < 4; q++) sd.albedo[di + q] = it.alb[si + q];
          for (let q = 0; q < 3; q++) sd.emissive[di + q] = it.emi[si + q];
          sd.normal[di + 2] = 90;
        }
        return { x: px, y: py, w: it.w, h: it.h, ax: it.ax, ay: it.ay };
      });
      return sd;
    },
  };
}

const hashf = (n) => { let h = Math.imul(n | 0, 0x9E3779B1) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; return (h >>> 8) / 16777216; };

const NEON = { cyan: [70, 235, 255], magenta: [255, 60, 200], amber: [255, 170, 40], red: [255, 50, 60], green: [80, 255, 140], white: [235, 240, 255] };
const TICKERS = ['FIDEOS 24H  CALDO 3E  ', 'PINCHOS  BRASA  2X1  ', 'FRUTA FRESCA  ZUMOS  ', 'RAMEN  GYOZAS  TE FRIO  ', 'BRASAS  MORUNO  CERVEZA  ', 'MANGOS  PITAYAS  COCOS  '];
const ADS = [
  ['NUBE', 'MOVIL', NEON.cyan], ['CALDO', 'CALIENTE', NEON.amber], ['LOTO', 'HOY', NEON.magenta], ['OJOS', 'NUEVOS', NEON.green],
  ['VIAJA', 'A MARTE', NEON.white], ['SUENO', 'SINTETICO', NEON.magenta],
];

export function installAmbient(engine, info, opts = {}) {
  const scene = engine.scene;
  const sheet = makeSheet();
  const updates = [];
  const layers = {};
  const lights = [];
  const plumes = [];
  const drivers = [];
  const band = (name, z) => (layers[name] = layers[name] || scene.addLayer({ name, z, lit: true }));

  // ---------------------------------------------------------------------------------------------- frames
  // LED chaser strip: n frames, a lit LED every 4 px running along
  const chaser = (len, col) => {
    const fr = [];
    for (let f = 0; f < 8; f++) fr.push(sheet.add(len, 2, 0, 2, (set) => {
      for (let x = 0; x < len; x++) {
        set(x, 0, [40, 40, 46]);
        if (x % 4 === 1) { const on = ((x >> 2) + f) % 8 < 3; set(x, 1, on ? col : [50, 50, 56], on ? col : null); }
        else set(x, 1, [30, 30, 34]);
      }
    }));
    return fr;
  };
  // scrolling ticker: a 44 x 9 dot screen, one frame per px of scroll
  const ticker = (text, col) => {
    const tw = [];
    layoutText(text, FONT_TINY, 0, 0, {}, (g, gx, gy) => tw.push([g, gx, gy]));
    let W = 0;
    for (const [g, gx] of tw) W = Math.max(W, gx + g.w + 1);
    const fr = [];
    const D = 44;
    for (let s = 0; s < W; s += 1) fr.push(sheet.add(D + 2, 9, (D + 2) >> 1, 0, (set) => {
      for (let y = 0; y < 9; y++) for (let x = 0; x < D + 2; x++) set(x, y, x === 0 || x === D + 1 || y === 0 || y === 8 ? [36, 36, 40] : [12, 12, 16]);
      for (const [g, gx, gy] of tw) {
        for (let k = 0; k < 2; k++) {
          const ox = gx - s + k * W;
          for (let yy = 0; yy < g.rows.length; yy++) for (let xx = 0; xx < g.w; xx++) {
            if (!((g.rows[yy] >> xx) & 1)) continue;
            const X = ox + xx + 1, Y = gy + g.y0 + yy + 2;
            if (X >= 1 && X <= D && Y >= 1 && Y <= 7) set(X, Y, col, col);
          }
        }
      }
    }));
    return fr;
  };
  // wall screen: 26 x 34, slides of two words and a pictogram, cut by a short noise frame between slides
  const screen = (k0) => {
    const fr = [];
    for (let s = 0; s < 3; s++) {
      const [a, b, col] = ADS[(k0 + s) % ADS.length];
      const dimc = col.map((c) => c * 0.35);
      fr.push(sheet.add(28, 36, 14, 0, (set) => {
        for (let y = 0; y < 36; y++) for (let x = 0; x < 28; x++) set(x, y, x === 0 || x === 27 || y === 0 || y === 35 ? [44, 44, 50] : [10, 10, 14], x === 0 || x === 27 || y === 0 || y === 35 ? null : (y % 2 ? dimc.map((c) => c * 0.3) : null));
        // pictogram: a ring / a bowl / a planet
        const cx = 14, cy = 12;
        for (let y = 3; y < 21; y++) for (let x = 3; x < 25; x++) {
          const d = Math.hypot(x - cx, y - cy);
          const on = s === 0 ? Math.abs(d - 6) < 1 : s === 1 ? (y > cy && d < 7) || (y === cy && Math.abs(x - cx) < 8) : d < 5 || Math.abs((y - cy) - (x - cx) * 0.3) < 0.7 && d < 10;
          if (on) set(x, y, col, col);
        }
        let row = 23;
        for (const word of [a, b]) {
          const gl = [];
          layoutText(word, FONT_TINY, 0, 0, {}, (g, gx) => gl.push([g, gx]));
          let w = 0; for (const [g, gx] of gl) w = Math.max(w, gx + g.w);
          const ox = Math.max(1, 14 - (w >> 1));
          for (const [g, gx] of gl) for (let yy = 0; yy < g.rows.length; yy++) for (let xx = 0; xx < g.w; xx++) if ((g.rows[yy] >> xx) & 1) set(ox + gx + xx, row + g.y0 + yy, [235, 235, 240], [220, 220, 230]);
          row += 6;
        }
      }));
      fr.push(sheet.add(28, 36, 14, 0, (set) => {     // the cut between two slides: static
        for (let y = 0; y < 36; y++) for (let x = 0; x < 28; x++) {
          const edge = x === 0 || x === 27 || y === 0 || y === 35;
          const n = hashf(x * 131 + y * 7 + s * 9001);
          set(x, y, edge ? [44, 44, 50] : [20, 20, 24], edge ? null : (n > 0.55 ? [n * 160, n * 170, n * 200] : null));
        }
      }));
    }
    return fr;
  };
  // drone: body, two rotor discs (blur), nav LEDs (emissive, blink by driver on a separate sprite)
  const drone = sheet.add(15, 6, 7, 3, (set) => {
    for (let x = 4; x < 11; x++) { set(x, 2, [46, 48, 56]); set(x, 3, [36, 38, 44]); }
    for (let x = 5; x < 10; x++) set(x, 4, [28, 28, 32]);
    for (let x = 0; x < 15; x++) if (x < 5 || x > 9) set(x, 1, [70, 72, 80]);
    set(2, 2, [50, 50, 56]); set(12, 2, [50, 50, 56]);
    set(7, 5, [200, 200, 210], [200, 220, 255]);
  });
  const droneLeds = sheet.add(15, 6, 7, 3, (set) => { set(0, 1, [255, 40, 40], [255, 40, 40]); set(14, 1, [40, 255, 90], [40, 255, 90]); });
  // extractor fan: housing ring + blades (rotating sprite)
  const fanBox = sheet.add(17, 17, 8, 8, (set) => {
    for (let y = 0; y < 17; y++) for (let x = 0; x < 17; x++) {
      const d = Math.hypot(x - 8, y - 8);
      if (x === 0 || y === 0 || x === 16 || y === 16) set(x, y, [80, 82, 88]);
      else if (d > 7.2) set(x, y, [58, 60, 66]);
      else if (d > 6.3) set(x, y, [30, 30, 34]);
    }
  });
  const fanBlade = sheet.add(13, 13, 6, 6, (set) => {
    for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
      const dx = x - 6, dy = y - 6, d = Math.hypot(dx, dy);
      if (d > 6.2) continue;
      const a = Math.atan2(dy, dx) + d * 0.08;
      const blade = Math.cos(a * 4) > 0.35;
      if (d < 1.6) set(x, y, [120, 122, 130]);
      else if (blade) set(x, y, [96, 98, 106]);
    }
  });

  const CH = { amber: chaser(96, NEON.amber), cyan: chaser(96, NEON.cyan), magenta: chaser(96, NEON.magenta), green: chaser(90, NEON.green) };
  const TK = TICKERS.map((t, i) => ticker(t, [NEON.red, NEON.amber, NEON.green, NEON.cyan, NEON.amber, NEON.magenta][i]));
  const SC = [screen(0), screen(2), screen(4)];
  const sd = sheet.build(512);
  const tex = scene._resolveTex(sd);

  // ----------------------------------------------------------------------------------------- stalls: LEDs
  const stallsL = band('amb_stalls', -1.5);
  const pS = parallax(stallsL.z);
  const STALLS = [[110, 112], [430, 112], [690, 116], [1050, 102], [1290, 122], [1560, 112]];
  const chCols = ['amber', 'cyan', 'magenta', 'green', 'amber', 'cyan'];
  STALLS.forEach(([X, w], i) => {
    const frames = CH[chCols[i]];
    const len = sd.frames[frames[0]].w;
    const sc = (w - 16) / len;
    const sp = stallsL.add(tex, { x: (X - (w - 16) / 2) * pS, y: 83 * pS, frame: frames[0], scale: sc * pS, emissive: 1.0, dz: -i * 0.3 });
    const tk = TK[i];
    const tsp = stallsL.add(tex, { x: X * pS, y: 101 * pS, frame: tk[0], scale: pS, emissive: 0.9, dz: -i * 0.3 - 0.1 });
    const speed = 7 + (i % 3) * 2, sp2 = 14 + i * 1.5;
    updates.push((t) => { sp.frame = frames[Math.floor(t * speed + i) % 8]; tsp.frame = tk[Math.floor(t * sp2) % tk.length]; });
  });

  // -------------------------------------------------------------------------------------- facade: screens, fans
  const wallL = band('amb_wall', LAYER_Z.facade - 3);
  const pW = parallax(wallL.z);
  [[602, 128, 0], [1232, 150, 1], [300, 170, 2]].forEach(([X, Y, k], i) => {
    const fr = SC[k];
    const sp = wallL.add(tex, { x: X * pW, y: Y * pW, frame: fr[0], scale: pW, emissive: 0.8 });
    const l = scene.addLight({ x: X, y: Y + 18, z: wallL.z - 10, color: [0.4, 0.6, 1.0], intensity: 0.5, radius: 70, size: 10, castShadow: false });
    lights.push(l);
    const per = 4.5 + i;
    updates.push((t) => {
      const c = (t + i * 1.7) / per, s = Math.floor(c) % 3, ph = c - Math.floor(c);
      const noise = ph > 0.96;
      sp.frame = fr[s * 2 + (noise ? 1 : 0)];
      sp.emissive = noise ? 0.6 : 0.8 + 0.08 * Math.sin(t * 9 + i);
      const col = ADS[(k * 2 + s) % ADS.length][2];
      l.color[0] = col[0] / 255 * 0.8; l.color[1] = col[1] / 255 * 0.8; l.color[2] = col[2] / 255 * 0.8;
      l.intensity = noise ? 0.25 : 0.55;
    });
  });
  [[868, 98], [140, 205]].forEach(([X, Y], i) => {
    wallL.add(tex, { x: X * pW, y: Y * pW, frame: fanBox, scale: pW, dz: 0 });
    const bl = wallL.add(tex, { x: X * pW, y: Y * pW, frame: fanBlade, scale: pW, dz: -0.4 });
    const w = 5.5 + i * 2;
    updates.push((t) => { bl.rot = -t * w; });
  });

  // ----------------------------------------------------------------------------------------- dying neons
  const facade = scene.layer && scene.layer('facade');
  if (facade) {
    let k = 0;
    facade.sprites.forEach((s, i) => {
      if (s.driver || !s.tex || s.tex.glow === false) return;
      const f = s.tex._frames && s.tex._frames[0];
      if (!f || f.w * f.h > 5000 || f.w * f.h < 120) return;
      if (hashf(i * 7 + 3) > 0.22) return;
      const d = scene.flicker({ type: k % 3 === 2 ? 'buzz' : 'neon', speed: 0.3 + 0.4 * hashf(i), depth: 0.7 + 0.25 * hashf(i + 5), seed: 900 + i });
      s.driver = d; s._ambDriver = d; drivers.push(s);
      k++;
    });
  }

  // ----------------------------------------------------------------------------------------- traffic
  const traffic = band('amb_traffic', -108);
  const pT = parallax(traffic.z);
  const LOOP = [-900, 2600];
  const vehicles = [];
  const addVehicle = (piece, dir, speed, phase, exhaust) => {
    const r = placePiece(traffic, piece, 0, -4 * pT, { caster: -1, lights: (l) => l.tag === 'vehicle' || l.type === 'spot', lightGain: 1.4 });
    const v = { r, dir, speed, phase, sx: r.sprites.map((s) => s.x), lx: r.lights.map((l) => l.x), pl: null, X: 0 };
    for (const l of r.lights) { if (l.type === 'spot') l.volumetric = 0.7; lights.push(l); }
    if (exhaust) {
      v.pl = scene.addPlume({ x: 0, y: 6, z: traffic.z + 4, h: 46, w: 5, spread: 4.5, wind: -dir * 1.4, rise: 9, density: 0.4, kind: 'smoke', color: [0.62, 0.62, 0.66], sheets: 1 });
      plumes.push(v.pl);
    }
    vehicles.push(v);
  };
  addVehicle(makeCar(71, { body: 'saloon', roof: 'taxi', side: 'right', lights: 'on' }), 1, 150, 0, true);
  addVehicle(makeVan(72, { livery: 2, side: 'left', lights: 'on' }), -1, 120, 1700, true);
  addVehicle(makeScooter(73, { delivery: true, side: 'right', lights: 'on' }), 1, 210, 2300, false);
  addVehicle(makeCar(74, { body: 'hatch', side: 'left', lights: 'on' }), -1, 165, 600, true);
  updates.push((t) => {
    const L = LOOP[1] - LOOP[0];
    for (const v of vehicles) {
      const d = (v.speed * t + v.phase) % L;
      const X = v.dir > 0 ? LOOP[0] + d : LOOP[1] - d;
      v.X = X;
      v.r.sprites.forEach((s, i) => { s.x = v.sx[i] + X * pT; s.y = -4 * pT + Math.sin(t * 23 + v.phase) * 0.15; });
      v.r.lights.forEach((l, i) => { l.x = v.lx[i] + X; });
      if (v.pl) { v.pl.x = X - v.dir * 34; v.pl.enabled = enabled; }
    }
  });

  // ----------------------------------------------------------------------------------------- drones
  const air = band('amb_drones', 140);
  const pD = parallax(air.z);
  const blink = scene.flicker({ type: 'blink', speed: 1.3, depth: 1, seed: 77 });
  const drones = [];
  for (let i = 0; i < 5; i++) {
    const b = air.add(tex, { x: 0, y: 0, frame: drone, scale: pD, dz: -i * 2 });
    const led = air.add(tex, { x: 0, y: 0, frame: droneLeds, scale: pD, dz: -i * 2 - 0.3, emissive: 1.5, driver: blink });
    drones.push({ b, led, i });
  }
  const police = scene.addLight({ type: 'spot', x: 700, y: 330, z: air.z - 20, dirX: 0, dirY: -1, dirZ: -0.4, angle: 0.16, softness: 0.5,
    color: [0.75, 0.85, 1.0], intensity: 2.2, radius: 520, size: 3, volumetric: 0.55, castShadow: false });
  lights.push(police);
  const strobe = scene.addLight({ x: 700, y: 330, z: air.z - 4, color: [1.0, 0.15, 0.2], intensity: 1.0, radius: 90, size: 4, castShadow: false });
  lights.push(strobe);
  updates.push((t) => {
    for (const d of drones) {
      const i = d.i, s = 0.05 + 0.03 * i;
      const X = i === 0 ? 700 + 380 * Math.sin(t * 0.09) : -200 + ((t * (40 + 12 * i) + i * 700) % 2200);
      const Y = i === 0 ? 300 + 12 * Math.sin(t * 0.7) : 240 + 60 * i + 8 * Math.sin(t * 1.3 + i);
      d.b.x = d.led.x = X * pD; d.b.y = d.led.y = Y * pD + Math.sin(t * 6 + i) * 0.3;
      d.b.rot = d.led.rot = 0.05 * Math.sin(t * s * 20 + i);
      if (i === 0) {
        police.x = strobe.x = X; police.y = strobe.y = Y - 4;
        police.dirX = 0.45 * Math.sin(t * 0.31); police.dirZ = -0.35 + 0.2 * Math.sin(t * 0.23);
        strobe.intensity = (t * 2.2) % 1 < 0.12 ? 1.6 : 0;
        strobe.color[0] = Math.floor(t * 2.2) % 2 ? 1 : 0.15; strobe.color[2] = Math.floor(t * 2.2) % 2 ? 0.2 : 1;
      }
    }
  });

  // ----------------------------------------------------------------------------------------- sway
  const swayL = ['wiresFar', 'wiresMid', 'wiresNear', 'alley'].map((n) => scene.layer && scene.layer(n)).filter(Boolean);
  const swaying = [];
  for (const L of swayL) for (const s of L.sprites) swaying.push({ s, y0: s.y, rot0: s.rot, ph: hashf(swaying.length + 11) * 6.28, a: L.name === 'alley' ? 0.8 : 0.5 });
  updates.push((t) => {
    const wind = 0.6 + 0.4 * Math.sin(t * 0.21);
    for (const q of swaying) q.s.y = q.y0 + q.a * wind * Math.sin(t * 1.1 + q.ph);
  });

  // ----------------------------------------------------------------------------------------- run
  let enabled = true, cpuMs = 0;
  scene.onUpdate((t) => {
    if (!enabled) return;
    const c0 = performance.now();
    for (const u of updates) u(t);
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  });

  /** Effects of a room of the interiors kit: steam / smoke -> plumes, flicker -> drivers, screen -> a wall screen. */
  function roomFx(room, slot = {}) {
    const FAC = LAYER_Z.facade;
    for (const f of room.fx || []) {
      const z = FAC + (f.zRel || 40);
      if (f.type === 'steam' || f.type === 'smoke') plumes.push(scene.addPlume({ x: f.x, y: f.y || 0, z, h: f.h || 70, w: f.w || 8, kind: f.type, density: 0.5, rise: 14, spread: 3, wind: 0.05 }));
      else if (f.type === 'screen') { const L = band('amb_room_' + Math.round(z), z); L.add(tex, { x: f.x * parallax(z), y: (f.y || 40) * parallax(z), frame: SC[0][0], scale: parallax(z) * (f.scale || 0.6), emissive: 0.8 }); }
    }
  }

  function set(on) {
    enabled = on;
    for (const k in layers) layers[k].visible = on;
    for (const l of lights) l.enabled = on;
    for (const p of plumes) p.enabled = on;
    for (const s of drivers) s.driver = on ? s._ambDriver : null;
    if (!on) for (const q of swaying) q.s.y = q.y0;
  }
  return {
    set, roomFx, layers,
    stats: () => ({ layers: Object.keys(layers).length, lights: lights.length, flickers: drivers.length, vehicles: vehicles.length, sway: swaying.length, atlas: `${sd.w}x${sd.h}`, cpuMs: +cpuMs.toFixed(3) }),
  };
}
