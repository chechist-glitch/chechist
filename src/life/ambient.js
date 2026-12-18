// AZAHAR life - AMBIENCE: everything that moves and blinks around the people.
//
//   installAmbient(engine, info, opts) -> { set(on), stats(), roomFx(room, slot, o), addScreen, addFan, addDrum }
//
//   (the traffic is its own system: traffic.js; what happens inside the shops is rooms.js, with the pieces below)
//   drones      small quadcopters with blinking navigation LEDs in front of the facades, three working up the
//               towers; a police drone sweeps the street with a spot
//   neons       some of the signs of the facades (told by their frame: long and glowing in colour) get a dying-neon /
//               buzz driver
//   LEDs        running LED strips under the stall canopies, scrolling tickers
//   screens     screens whose ads rotate, extractor fans that turn, washing drums with the wash tumbling (for rooms)
//   sway        the cables, festoons and laundry overhead bob in the wind
// Lights go through the life light budget (opts.budget, budget.js). The words are in texts.js.
//
// All the generated sprites share ONE small atlas, and each depth band is its own layer (one batch).
// Deterministic: fixed seeds, positions are pure functions of the scene time.

import { createSpriteData } from '../art/spritedata.js';
import { layoutText, measureText } from '../art/font.js';
import { P as parallax, LAYER_Z } from '../world/layout.js';
import { scanMarket } from './scan.js';
import { readWeather } from './weather.js';
import { lifeText, lifeFont, textBand } from './texts.js';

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
const TICKERS = lifeText('tickers');
const ADS = lifeText('ads').map(([a, b], i) => [a, b, [NEON.cyan, NEON.amber, NEON.magenta, NEON.green, NEON.white, NEON.magenta][i % 6]]);
const FREE = { add: (l) => l, want: (l, on) => { l.enabled = on; } };

export function installAmbient(engine, info, opts = {}) {
  const scene = engine.scene;
  const budget = opts.budget || FREE;
  const sheet = makeSheet();
  const font = lifeFont('tiny');
  const updates = [];
  const layers = {};
  const lights = [];
  const plumes = [];
  const drivers = [];
  const band = (name, z) => (layers[name] = layers[name] || scene.addLayer({ name, z, lit: true }));
  const light = (o, prio) => { const l = budget.add(scene.addLight(o), prio); lights.push(l); return l; };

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
  // scrolling ticker: a 44 x (rows of ink + 4) dot screen (9 tall with the tiny font), one frame per px of scroll
  const tb = textBand(TICKERS, font), TH = tb.bottom - tb.top + 4;
  const ticker = (text, col) => {
    const tw = [];
    layoutText(text, font, 0, 0, {}, (g, gx, gy) => tw.push([g, gx, gy]));
    let W = 0;
    for (const [g, gx] of tw) W = Math.max(W, gx + g.w + 1);
    const fr = [];
    const D = 44;
    for (let s = 0; s < W; s += 1) fr.push(sheet.add(D + 2, TH, (D + 2) >> 1, 0, (set) => {
      for (let y = 0; y < TH; y++) for (let x = 0; x < D + 2; x++) set(x, y, x === 0 || x === D + 1 || y === 0 || y === TH - 1 ? [36, 36, 40] : [12, 12, 16]);
      for (const [g, gx, gy] of tw) {
        for (let k = 0; k < 2; k++) {
          const ox = gx - s + k * W;
          for (let yy = 0; yy < g.rows.length; yy++) for (let xx = 0; xx < g.w; xx++) {
            if (!((g.rows[yy] >> xx) & 1)) continue;
            const X = ox + xx + 1, Y = gy + g.y0 + yy + 2 - tb.top;
            if (X >= 1 && X <= D && Y >= 1 && Y <= TH - 2) set(X, Y, col, col);
          }
        }
      }
    }));
    return fr;
  };
  // wall screen: SW x (24 + two text lines), slides of two words and a pictogram, cut by a short noise frame between
  // slides (28 x 36 with the tiny font; wider and taller when the words need it)
  const words = ADS.flatMap(([a, b]) => [a, b]);
  const ab = textBand(words, font), LH = ab.bottom - ab.top + 1;
  const SW = Math.max(28, ...words.map((w) => measureText(w, font).w + 4));
  const SH = 24 + 2 * LH + 2;
  const screen = (k0) => {
    const fr = [];
    for (let s = 0; s < 3; s++) {
      const [a, b, col] = ADS[(k0 + s) % ADS.length];
      const dimc = col.map((c) => c * 0.35);
      fr.push(sheet.add(SW, SH, SW >> 1, 0, (set) => {
        for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) set(x, y, x === 0 || x === SW - 1 || y === 0 || y === SH - 1 ? [44, 44, 50] : [10, 10, 14], x === 0 || x === SW - 1 || y === 0 || y === SH - 1 ? null : (y % 2 ? dimc.map((c) => c * 0.3) : null));
        // pictogram: a ring / a bowl / a planet
        const cx = SW >> 1, cy = 12;
        for (let y = 3; y < 21; y++) for (let x = cx - 11; x < cx + 11; x++) {
          const d = Math.hypot(x - cx, y - cy);
          const on = s === 0 ? Math.abs(d - 6) < 1 : s === 1 ? (y > cy && d < 7) || (y === cy && Math.abs(x - cx) < 8) : d < 5 || Math.abs((y - cy) - (x - cx) * 0.3) < 0.7 && d < 10;
          if (on) set(x, y, col, col);
        }
        let row = 23 - ab.top;
        for (const word of [a, b]) {
          const gl = [];
          layoutText(word, font, 0, 0, {}, (g, gx) => gl.push([g, gx]));
          let w = 0; for (const [g, gx] of gl) w = Math.max(w, gx + g.w);
          const ox = Math.max(1, (SW >> 1) - (w >> 1));
          for (const [g, gx] of gl) for (let yy = 0; yy < g.rows.length; yy++) for (let xx = 0; xx < g.w; xx++) if ((g.rows[yy] >> xx) & 1) set(ox + gx + xx, row + g.y0 + yy, [235, 235, 240], [220, 220, 230]);
          row += LH;
        }
      }));
      fr.push(sheet.add(SW, SH, SW >> 1, 0, (set) => {     // the cut between two slides: static
        for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
          const edge = x === 0 || x === SW - 1 || y === 0 || y === SH - 1;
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
  // washing machine porthole: chrome ring + dark glass (front), the wash behind it (rotating sprite), a glint
  const drumBox = sheet.add(19, 19, 9, 9, (set) => {
    for (let y = 0; y < 19; y++) for (let x = 0; x < 19; x++) {
      const d = Math.hypot(x - 9, y - 9);
      if (d <= 9.3 && d > 7.6) set(x, y, d > 8.6 ? [70, 72, 78] : [170, 174, 182]);
      else if (d <= 7.6) set(x, y, [16, 20, 30]);
    }
  });
  const drumWash = sheet.add(13, 13, 6, 6, (set) => {
    for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
      const dx = x - 6, dy = y - 6, d = Math.hypot(dx, dy);
      if (d > 6.3) continue;
      const a = Math.atan2(dy, dx);
      if (d > 2.5 && (Math.sin(a * 3 + d * 0.6) > 0.2 || (dy > 2 && d > 4))) set(x, y, [150 + 60 * Math.sin(a * 2), 140, 150 + 50 * Math.cos(a * 5)]);
    }
  });
  const drumGlass = sheet.add(15, 15, 7, 7, (set) => {
    for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) if (Math.abs(x - y + 3) < 1.2 && Math.hypot(x - 7, y - 7) < 6.5) set(x, y, [200, 220, 240], [40, 50, 60]);
  });

  const CH = { amber: chaser(96, NEON.amber), cyan: chaser(96, NEON.cyan), magenta: chaser(96, NEON.magenta), green: chaser(90, NEON.green) };
  const TK = TICKERS.map((t, i) => ticker(t, [NEON.red, NEON.amber, NEON.green, NEON.cyan, NEON.amber, NEON.magenta][i]));
  const SC = [screen(0), screen(2), screen(4)];
  const sd = sheet.build(512);
  const tex = scene._resolveTex(sd);

  // ----------------------------------------------------------------------------------------- stalls: LEDs
  const stallsL = band('amb_stalls', -1.5);
  const pS = parallax(stallsL.z);
  const STALLS = scanMarket(scene).stalls.map((q) => [q.X, q.w, q.h]);
  const chCols = ['amber', 'cyan', 'magenta', 'green', 'amber', 'cyan'];
  STALLS.forEach(([X, w, h], i) => {
    const frames = CH[chCols[i % chCols.length]];
    const len = sd.frames[frames[0]].w;
    const sc = (w - 16) / len;
    const sp = stallsL.add(tex, { x: (X - (w - 16) / 2) * pS, y: (h - 29) * pS, frame: frames[0], scale: sc * pS, emissive: 1.0, dz: -i * 0.3 });
    const tk = TK[i % TK.length];
    const tsp = stallsL.add(tex, { x: X * pS, y: (h - 11) * pS, frame: tk[0], scale: pS, emissive: 0.9, dz: -i * 0.3 - 0.1 });
    const speed = 7 + (i % 3) * 2, sp2 = 14 + i * 1.5;
    updates.push((t) => { sp.frame = frames[Math.floor(t * speed + i) % 8]; tsp.frame = tk[Math.floor(t * sp2) % tk.length]; });
  });

  // ------------------------------------------------------------------------- inside the shops: screens, fans, drums
  // (used by rooms.js and by roomFx: on any layer, at a dz; in a room of the street that is the FACADE layer, where
  //  the room's back wall is a sprite at dz = depth: anything in the room has to be between it and the glass)
  let nScreens = 0;
  /** an animated screen (rotating slides cut by static) at world X, Y (bottom centre), dz on layer L */
  function addScreen(L, X, Y, dz = 0, k = 0, scale = 1, lit = true) {
    const p = parallax(L.z), fr = SC[k % SC.length], i = nScreens++;
    const sp = L.add(tex, { x: X * p, y: Y * p, frame: fr[0], scale: p * scale, emissive: 0.8, dz });
    const l = lit ? light({ x: X, y: Y + SH * scale * 0.5, z: L.z + dz - 10, color: [0.4, 0.6, 1.0], intensity: 0.5, radius: 50 + 50 * scale, size: 8, castShadow: false }, 0.5) : null;
    const per = 4.5 + (i % 4), k2 = k % SC.length;
    updates.push((t) => {
      const c = (t + i * 1.7) / per, s = Math.floor(c) % 3, ph = c - Math.floor(c);
      const noise = ph > 0.96;
      sp.frame = fr[s * 2 + (noise ? 1 : 0)];
      sp.emissive = noise ? 0.6 : 0.8 + 0.08 * Math.sin(t * 9 + i);
      if (!l) return;
      const col = ADS[(k2 * 2 + s) % ADS.length][2];
      l.color[0] = col[0] / 255 * 0.8; l.color[1] = col[1] / 255 * 0.8; l.color[2] = col[2] / 255 * 0.8;
      l.intensity = noise ? 0.25 : 0.55;
    });
    return sp;
  }
  /** an extractor fan (housing + turning blades) */
  function addFan(L, X, Y, dz = 0, speed = 6, scale = 1) {
    const p = parallax(L.z);
    L.add(tex, { x: X * p, y: Y * p, frame: fanBox, scale: p * scale, dz });
    const bl = L.add(tex, { x: X * p, y: Y * p, frame: fanBlade, scale: p * scale, dz: dz - 0.4 });
    updates.push((t) => { bl.rot = -t * speed; });
  }
  /** the porthole of a washing machine with the wash tumbling behind the glass */
  function addDrum(L, X, Y, dz = 0, seed = 0, scale = 1) {
    const p = parallax(L.z);
    L.add(tex, { x: X * p, y: Y * p, frame: drumBox, scale: p * scale, dz });
    const w = L.add(tex, { x: X * p, y: Y * p, frame: drumWash, scale: p * scale, dz: dz - 0.3, tint: [[1, 0.6, 0.6], [0.6, 0.8, 1], [0.9, 0.9, 0.7]][seed % 3] });
    const sp = 2.2 + (seed % 3) * 0.7;
    updates.push((t) => { const c = (t * 0.05 + seed * 0.37) % 1; w.rot = c < 0.8 ? t * sp : t * sp * 3; });
    L.add(tex, { x: X * p, y: Y * p, frame: drumGlass, scale: p * scale, dz: dz - 0.6, emissive: 0.25 });
  }

  // ----------------------------------------------------------------------------------------- dying neons
  // the facades are packed into atlases (src/world/atlas.js): a sign is told by its frame - long (a fascia or a
  // blade), and a good part of it glowing in saturated colour (lit windows are squarer and mostly white / amber)
  const neonCache = new Map();          // texture -> Map(frame -> is a sign)
  const neonish = (s) => {
    const tex = s.tex, sd = tex && tex.data, f = tex && tex._frames && tex._frames[s.frame | 0];
    if (!f || !sd || !sd.emissive) return false;
    if (!neonCache.has(tex)) neonCache.set(tex, new Map());
    const cache = neonCache.get(tex), key = s.frame | 0;
    if (cache.has(key)) return cache.get(key);
    let ok = false;
    const area = f.w * f.h, asp = f.w / f.h;
    if (area >= 150 && area <= 6000 && (asp >= 2.2 || asp <= 0.45)) {
      let lit = 0, sat = 0, n = 0;
      for (let y = f.y; y < f.y + f.h; y += 2) for (let x = f.x; x < f.x + f.w; x += 2) {
        const i = (y * sd.w + x) * 4, r = sd.emissive[i], g = sd.emissive[i + 1], b = sd.emissive[i + 2];
        n++;
        const mx = Math.max(r, g, b);
        if (mx < 90) continue;
        lit++; sat += (mx - Math.min(r, g, b)) / mx;
      }
      ok = lit / n > 0.1 && sat / Math.max(lit, 1) > 0.35;
    }
    cache.set(key, ok);
    return ok;
  };
  const facade = scene.layer && scene.layer('facade');
  if (facade) {
    let k = 0;
    facade.sprites.forEach((s, i) => {
      if (k >= 14 || s.driver || !s.tex || s.blend === 'add') return;
      if (hashf(i * 7 + 3) > 0.4 || !neonish(s)) return;
      const d = scene.flicker({ type: k % 3 === 2 ? 'buzz' : 'neon', speed: 0.3 + 0.4 * hashf(i), depth: 0.7 + 0.25 * hashf(i + 5), seed: 900 + i });
      s.driver = d; s._ambDriver = d; drivers.push(s);
      k++;
    });
  }

  // ----------------------------------------------------------------------------------------- drones
  // in front of the facades, over the heads of the people (the street is a canyon: behind the front row nothing shows)
  const air = band('amb_drones', -14);
  const pD = parallax(air.z);
  const blink = scene.flicker({ type: 'blink', speed: 1.3, depth: 1, seed: 77 });
  const drones = [];
  for (let i = 0; i < 9; i++) {
    const b = air.add(tex, { x: 0, y: 0, frame: drone, scale: pD, dz: -i * 2 });
    const led = air.add(tex, { x: 0, y: 0, frame: droneLeds, scale: pD, dz: -i * 2 - 0.3, emissive: 1.5, driver: blink });
    drones.push({ b, led, i });
  }
  const police = light({ type: 'spot', x: 700, y: 300, z: air.z - 6, dirX: 0, dirY: -1, dirZ: 0.25, angle: 0.16, softness: 0.5,
    color: [0.75, 0.85, 1.0], intensity: 2.2, radius: 420, size: 3, volumetric: 0.55, castShadow: false }, 1.6);
  const strobe = light({ x: 700, y: 300, z: air.z - 4, color: [1.0, 0.15, 0.2], intensity: 1.0, radius: 90, size: 4, castShadow: false }, 1.2);
  updates.push((t) => {
    for (const d of drones) {
      const i = d.i, s = 0.05 + 0.03 * i, back = i % 2 === 0;
      const run = (t * (40 + 12 * i) + i * 700) % 2400;
      // (the last three work up the faces of the towers: seen when the camera rises)
      const high = i >= 6;
      const X = i === 0 ? 800 + 420 * Math.sin(t * 0.09) : high ? 800 + 520 * Math.sin(t * (0.05 + 0.02 * i) + i) : back ? 2100 - run : -300 + run;
      const Y = i === 0 ? 290 + 12 * Math.sin(t * 0.7) : high ? 430 + (i - 6) * 210 + 30 * Math.sin(t * 0.37 + i) : 190 + 34 * i + 8 * Math.sin(t * 1.3 + i);
      d.b.x = d.led.x = X * pD; d.b.y = d.led.y = Y * pD + Math.sin(t * 6 + i) * 0.3;
      d.b.rot = d.led.rot = 0.05 * Math.sin(t * s * 20 + i);
      if (i === 0) {
        police.x = strobe.x = X; police.y = strobe.y = Y - 4;
        police.dirX = 0.45 * Math.sin(t * 0.31); police.dirZ = 0.3 + 0.2 * Math.sin(t * 0.23);
        strobe.intensity = (t * 2.2) % 1 < 0.12 ? 1.6 : 0;
        strobe.color[0] = Math.floor(t * 2.2) % 2 ? 1 : 0.15; strobe.color[2] = Math.floor(t * 2.2) % 2 ? 0.2 : 1;
      }
    }
  });

  // ----------------------------------------------------------------------------------------- sway
  const swayL = ['wiresFar', 'wiresHigh', 'wiresMid', 'wiresNear', 'alley'].map((n) => scene.layer && scene.layer(n)).filter(Boolean);
  const swaying = [];
  let swayOff = false;
  for (const L of swayL) for (const s of L.sprites) swaying.push({ s, y0: s.y, rot0: s.rot, ph: hashf(swaying.length + 11) * 6.28, a: L.name === 'alley' ? 0.8 : L.name === 'wiresHigh' ? 0.9 : 0.5 });
  // (HANDED OVER to the Clima session, which sways signs, cables, trees, awnings and laundry with its wind: this
  //  stand-in stops as soon as a weather state is published)
  updates.push((t) => {
    if (readWeather(engine).published) { if (!swayOff) { swayOff = true; for (const q of swaying) q.s.y = q.y0; } return; }
    const wind = 0.6 + 0.4 * Math.sin(t * 0.21);
    for (const q of swaying) q.s.y = q.y0 + q.a * wind * Math.sin(t * 1.1 + q.ph);
  });

  // ----------------------------------------------------------------------------------------- run
  let enabled = true, cpuMs = 0;
  scene.onUpdate((t) => {
    t = Math.max(0, t);          // the first frame on a real GPU can come a hair before 0 (rAF time stamp)
    if (!enabled) return;
    const c0 = performance.now();
    for (const u of updates) u(t);
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  });

  /**
   * Effects of a room of the interiors kit (room.fx): steam / smoke -> plumes, screen -> a wall screen, fan, drum.
   * o.layer: the layer the room's cards are on (the facade, for placeRoom): the screens go on it at dz = zRel.
   */
  function roomFx(room, slot = {}, o = {}) {
    const FAC = LAYER_Z.facade;
    for (const f of room.fx || []) {
      const zRel = f.zRel || 40, z = FAC + zRel;
      const L = o.layer || band('amb_room_' + Math.round(z), z), dz = o.layer ? zRel - (o.layer.z - FAC) - 0.5 : 0;
      if (f.type === 'steam' || f.type === 'smoke') plumes.push(scene.addPlume({ x: f.x, y: f.y || 0, z, h: f.h || 70, w: f.w || 8, kind: f.type, density: 0.5, rise: 14, spread: 3, wind: 0.05 }));
      else if (f.type === 'screen') addScreen(L, f.x, f.y || 40, dz, f.k || 0, f.scale || 0.6);
      else if (f.type === 'fan') addFan(L, f.x, f.y || 60, dz, f.speed || 6, f.scale || 1);
      else if (f.type === 'drum') addDrum(L, f.x, f.y || 20, dz, f.seed || 0, f.scale || 1);
    }
  }

  function set(on) {
    enabled = on;
    for (const k in layers) layers[k].visible = on;
    for (const l of lights) budget.want(l, on);
    for (const p of plumes) p.enabled = on;
    for (const s of drivers) s.driver = on ? s._ambDriver : null;
    if (!on) for (const q of swaying) q.s.y = q.y0;
  }
  return {
    set, roomFx, addScreen, addFan, addDrum, layers,
    stats: () => ({ layers: Object.keys(layers).length, lights: lights.length, flickers: drivers.length, sway: swaying.length, atlas: `${sd.w}x${sd.h}`, cpuMs: +cpuMs.toFixed(3) }),
  };
}
