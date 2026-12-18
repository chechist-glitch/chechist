// AZAHAR weather - WIND SWAY of what hangs, sags and grows in the street.
//
// The kit pieces do not know what moves: this table says it, by piece name (sprite.kitPiece, set by the atlas
// placer). Every matched sprite gets a damped spring driven by the wind at its own X (so the gusts visibly run
// along the street), and the result moves the sprite RIGIDLY: a rotation about its pivot (sprite.rot plus the
// matching shift of its anchor) or a shift. The engine's sprite vertex shader already rotates every slice of a
// pixel volume about the anchor, so a whole stack of lonchas swings as one piece: no texel is ever deformed.
//
//   kind        pivot                              motion
//   colgante    top of the sprite at its anchor   swings about the pivot (hanging signs, blade signs, lamps)
//   tela        top edge at the anchor            lean + fast flutter (awnings, tarps, clothes)
//   vegetacion  base of the whole tree / plant    bends about the base, the higher parts more
//   catenaria   both ends                         sag bobs and the span drifts sideways (cables, festoons, lines)
//   suelto      its centre                        twitches in the gusts (loose papers and cardboard)
//
// Cost: one spring per sprite per frame on the CPU (a few hundred sprites: well under 0.1 ms).

import { parallax } from '../constants.js';

/** [name regexp, kind, stiffness (higher = leans less, swings faster), max displacement of the far end (layer px)] */
export const SWAY_TABLE = [
  [/^banderola$/, 'colgante', 2.2, 3.5],
  [/^rotulo-torre$/, 'colgante', 4.0, 3.0],
  [/^rotulo$/, 'colgante', 2.6, 3.0],
  [/^farol-de-brazo$/, 'colgante', 3.0, 1.5],
  [/^(toldo|lona)$/, 'tela', 3.0, 2.0],
  [/^(balcon|galeria)-colgado$/, 'tela', 1.6, 3.0],
  [/^marquesina$/, 'tela', 6.0, 0.8],
  [/^(cables|fg-cables|pasarela-guirnalda)$/, 'catenaria', 1.4, 3.0],
  [/^tendedero$/, 'catenaria', 1.1, 4.0],
  [/^(arbol-copa|arbol-orange|arbol-plane|palmera-maceta)$/, 'vegetacion', 1.8, 6.0],
  [/^fg-follaje-(top|bottom|frente|fondo)$/, 'vegetacion', 1.5, 7.0],
  [/^(basura-suelta|carton)$/, 'suelto', 8.0, 1.0],
];

const KINDS = { colgante: 0, tela: 1, vegetacion: 2, catenaria: 3, suelto: 4 };

function frameOf(s) {
  const fr = s.tex._frames;
  let i = s.frame | 0;
  if (i < 0) i = 0; else if (i >= fr.length) i = fr.length - 1;
  return fr[i];
}

/**
 * Find the swaying sprites of a scene.
 * @param {Object} scene
 * @param {Object} [o]  { table: SWAY_TABLE, layers: names to skip }
 * @returns {{items: Object[], count: Object, update: Function, reset: Function}}
 */
export function createSway(scene, o = {}) {
  const table = o.table || SWAY_TABLE;
  const items = [];
  const groups = new Map();
  const count = { colgante: 0, tela: 0, vegetacion: 0, catenaria: 0, suelto: 0 };
  let seed = 1;
  for (const L of scene.layers) {
    const p = parallax(L.z);
    for (const s of L.sprites) {
      const name = s.kitPiece;
      if (!name || s._dead) continue;
      let row = null;
      for (const t of table) if (t[0].test(name)) { row = t; break; }
      if (!row) continue;
      const fr = frameOf(s);
      const sc = s.scale || 1, sx = s.flipX ? -sc : sc;
      const ax = s.ax === undefined ? fr.ax || 0 : s.ax, ay = s.ay === undefined ? fr.ay || 0 : s.ay;
      const it = {
        s, kind: KINDS[row[1]], k: row[2], max: row[3], L, p,
        x0: s.x, y0: s.y, rot0: s.rot || 0,
        // pivot relative to the anchor, layer px (top of the frame at the anchor's column)
        ox: 0, oy: (fr.h - ay) * sc, len: Math.max(4, fr.h * sc),
        th: 0, om: 0, ph: (seed++ * 0.6180339887 % 1) * 6.2832, gain: 1, group: null,
        bottom: s.y - ay * sc, top: s.y + (fr.h - ay) * sc, cx: s.x + (fr.w * 0.5 - ax) * sx,
      };
      if (it.kind === KINDS.catenaria) it.len = Math.max(4, fr.w * sc);
      if (it.kind === KINDS.suelto) { it.oy = (fr.h * 0.5 - ay) * sc; it.ox = (fr.w * 0.5 - ax) * sx; }
      if (it.kind === KINDS.vegetacion && s.kitGroup) {
        let g = groups.get(s.kitGroup);
        if (!g) { g = { items: [], bottom: Infinity, top: -Infinity, px: 0, hang: false }; groups.set(s.kitGroup, g); }
        g.items.push(it);
        it.group = g;
        if (name === 'fg-follaje-top') g.hang = true;
      }
      items.push(it);
      count[row[1]]++;
    }
  }
  // trees and plants: one pivot per piece (the base of the trunk, or the top for foliage hanging into the frame)
  for (const g of groups.values()) {
    let low = null;
    for (const it of g.items) {
      if (it.bottom < g.bottom) { g.bottom = it.bottom; low = it; }
      g.top = Math.max(g.top, it.top);
    }
    g.px = low.cx;
    g.py = g.hang ? g.top : g.bottom;
    g.h = Math.max(8, g.top - g.bottom);
    for (const it of g.items) {
      const mid = (it.bottom + it.top) * 0.5;
      const rel = g.hang ? (g.top - mid) / g.h : (mid - g.bottom) / g.h;
      it.gain = 0.3 + 0.9 * Math.max(0, Math.min(1, rel));
      it.len = g.h;
    }
  }

  /**
   * Advance the springs and move the sprites.
   * @param {number} t  time (s) @param {number} dt
   * @param {(X: number) => number} windAt  signed wind at world X (about -1.6 .. 1.6)
   * @param {number} strength  mean wind 0..1 (flutter amount)
   */
  function update(t, dt, windAt, strength) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    const nSub = dt > 0.034 ? 2 : 1, h = dt / nSub;
    for (let i = 0; i < items.length; i++) {
      const it = items[i], s = it.s;
      if (s._dead) continue;
      const X = (it.group ? it.group.px : it.cx) / it.p;
      const w = windAt(X);
      // spring: the wind pushes towards an equilibrium lean, gusts set it swinging; stiffness sets the pace
      const k = it.k * it.k * 6, c = 1.1 * it.k;
      const target = w * (0.8 + 0.2 * Math.sin(t * (1.3 + it.k * 0.4) + it.ph) * Math.min(1, Math.abs(w)));
      for (let j = 0; j < nSub; j++) {
        it.om += (k * (target - it.th) - c * it.om) * h;
        it.th += it.om * h;
      }
      const amt = Math.max(-1.6, Math.min(1.6, it.th));       // displacement of the far end, in units of it.max
      if (it.kind === KINDS.catenaria) {
        // the span is pinned at both ends: the sag lifts and drops, the middle drifts with the wind
        const bob = Math.sin(t * (1.6 + 0.5 * it.k) + it.ph) * (0.25 + 0.75 * Math.min(1, Math.abs(w)));
        s.x = it.x0 + amt * it.max * 0.35;
        s.y = it.y0 + (bob * 0.45 - Math.abs(amt) * 0.4) * it.max;
        continue;
      }
      let th = Math.atan2(amt * it.max * it.gain, it.len);   // the far end moves it.max layer px at amt = 1
      if (it.kind === KINDS.tela) th += Math.sin(t * 9.0 + it.ph) * Math.sin(t * 2.3 + it.ph * 1.7) * 0.6 * strength * strength * it.max / it.len;
      if (it.kind === KINDS.suelto) th = Math.max(0, Math.abs(w) - 0.7) * Math.sin(t * 13 + it.ph) * 0.5;
      if (it.kind === KINDS.vegetacion) th = -th + Math.sin(t * 3.1 + it.ph) * 0.15 * strength * it.max / it.len;
      // rotate about the pivot: the anchor moves so that the pivot stays where it was
      // u = pivot - anchor at rest (layer px); new anchor = pivot - R(th) u, and the sprite turns by th
      let ux, uy;
      if (it.group) { ux = it.group.px - it.x0; uy = it.group.py - it.y0; } else {
        const c0 = Math.cos(it.rot0), s0 = Math.sin(it.rot0);
        ux = c0 * it.ox - s0 * it.oy; uy = s0 * it.ox + c0 * it.oy;
      }
      const ct = Math.cos(th), st = Math.sin(th);
      s.x = it.x0 + ux - (ct * ux - st * uy);
      s.y = it.y0 + uy - (st * ux + ct * uy);
      s.rot = it.rot0 + th;
    }
  }

  /** Put every sprite back where it was. */
  function reset() {
    for (const it of items) { it.s.x = it.x0; it.s.y = it.y0; it.s.rot = it.rot0; it.th = 0; it.om = 0; }
  }

  return { items, count, update, reset };
}
