// AZAHAR - street floor kit: everything that stands on the floor of the street, from the gutter across the road to the
// near pavement right in front of the lens. Original pixel art at the NEW scale (people 53 .. 61 px, a door 68: about
// 33 world px a metre), drawn NATIVELY for the depth it is placed at: every generator takes k = texels per world px,
// which is the parallax p of its layer (1 texel = 1 layer px = 1 reference px on screen, the density of the street).
// The same bollard is 29 texels tall in the gutter (k 1.1) and 77 on the pavement under the lens (k 2.7).
//
// VOLUME only with lonchas: flat slabs with a few integer levels (0 .. 3), and whatever stands deeper is a child slab
// at its own dz (world px, negative = nearer) with air between (the far wheel of a scooter, the back of a bench, the
// shell of a vending machine). The foreground places them with relief 0: there only the child slabs make the volume.
// GLOW: lamps, screens, LEDs, a lit cigarette, a phone are emissive texels only (no scene light): the lens turns
// them into the big bokeh of the foreground. A lamp post carries the spec of its street light (tag 'street'); the
// placement decides whether it becomes a light.
// NAMES: 'calle-<material>-<cosa>' for src/destruct (materials.js PIECE_RULES reads the behaviour from the word of
// the thing: bolardo, valla, barandilla, farola, caja, carton, palet, maceta, moto, bici, cable ...).
//
// Generators (seed, k, o) -> Piece, anchor bottom-centre unless noted:
//   makeBolardo {kind acero|hormigon|flex}   makeCono   makeValla {kind obra|barra}   makeBolsas {w}   makeCajas {w}
//   makePalet {load sacos|film}   makeContenedor {color}   makeMoto {side}   makeBici {side, cesta}   makeCarro
//   makeSenalCaida   makeCablesSuelo {w} (bottom-left)   makeBasura {w} (bottom-left)   makeFarola {side, color}
//   makeBarandilla {w} (bottom-left)   makeMaquina {color}   makeBanco   makeMaceta {kind}   makePosteSenal {kind}
//   makePersona {pose de-pie|movil|fuma}   makePersonaSentada   makeGato   makePerro
//   makeCablesColgando {w, drop, bulbs} (anchor TOP-left)   makeMarquesina {w} (anchor TOP-left)

import { PAL, GLOSS } from '../palette.js';
import { FONT_TINY, FONT_SMALL } from '../font.js';
import { mix, ramp } from '../pix.js';
import { M, Rng, Slab, edges, glow, dim, revolve, ball, GLOWS, LIGHT } from '../city/core.js';

const IR = PAL.iron;
const R5 = (c) => ramp(c, 5);
const ORANGE = R5(mix(PAL.orange[1], '#e0501a', 0.5));
const SAFETY = R5('#c9a41c');
const BAGS = [R5('#22252c'), R5('#1d2a3e'), R5('#3c3f48'), R5('#5a5e66'), R5('#2b3a2a')];
const CARD = R5('#7a5a35');
const COATS = [R5(PAL.coat[1]), R5(PAL.denim[1]), R5(PAL.olive[1]), R5(PAL.burgundy[1]), R5('#2a2c34'), R5('#5b4b3c')];
const HAIRS = [PAL.hair, PAL.hairBrown, PAL.hairGrey];
const SKINS = [PAL.skin, PAL.skinTan, PAL.skinDark];

/** sizes in world px -> texels at k (at least 1) */
const sizer = (k) => (v) => Math.max(1, Math.round(v * k));

/** a child slab of the same kit: piece + where its anchor goes on the parent surface + its dz */
function part(b, piece, x, y, dz) { b.attach(piece, x, y, dz); return b; }

// ------------------------------------------------------------------------------------------------- the gutter

/** A street bollard: brushed steel post with a reflective band, a concrete block, or a flexible yellow one. */
export function makeBolardo(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const kind = o.kind || rnd.pick(['acero', 'acero', 'hormigon', 'flex']);
  const conc = kind === 'hormigon';
  const w = q(conc ? 12 : 7), h = q(conc ? 20 : 29);
  const b = new Slab(conc ? 'calle-hormigon-bolardo' : 'calle-metal-bolardo', w + 2, h, { ax: 'center' });
  const s = b.s, cx = (w + 2) / 2;
  if (conc) {
    s.rect(1, q(2), w, h - q(2), { c: M.conc[2], h: 1, g: GLOSS.concrete }).rect(2, 0, w - 2, q(3), { c: M.conc[3], h: 1, g: GLOSS.concrete });
    s.rect(1, h - q(3), w, q(3), { c: M.conc[1], atop: true }).hline(2, q(2), w - 2, { c: M.conc[4], atop: true });
    s.noise(1, 0, w, h, [{ sh: -0.6, atop: true }, null, null, { sh: 0.4, atop: true }], { scale: 3, seed: rnd.int(1, 99) });
    for (let y = q(6); y < h - q(4); y += q(5)) s.hline(2, y, w - 2, { c: SAFETY[2], atop: true, g: GLOSS.glass });
  } else {
    const R = kind === 'flex' ? SAFETY : M.metalPale;
    revolve(s, cx, q(2), h - 1, w / 2, 2, 0, R, { g: kind === 'flex' ? GLOSS.plastic : GLOSS.metal });
    s.rect(Math.round(cx - w / 2 + 1), 0, w - 2, q(2) + 1, { c: R[3], h: 2, g: GLOSS.metal });
    s.rect(0, h - q(2), w + 2, q(2), { c: IR[1], h: 1, g: GLOSS.iron });
    const band = { c: kind === 'flex' ? M.paintBlack[2] : PAL.paper[4], atop: true, g: GLOSS.glass };
    s.rect(0, q(4), w + 2, q(2.5), band);
    if (kind === 'flex') s.rect(0, q(9), w + 2, q(2.5), band);
    s.stain(Math.round(cx), q(8), h - q(10), { width: 2, seed: rnd.int(1, 99) });
  }
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A traffic cone: orange, two reflective sleeves, black square base. */
export function makeCono(seed, k) {
  const rnd = new Rng(seed), q = sizer(k);
  const w = q(11), h = q(17), base = q(2);
  const b = new Slab('calle-plastico-cono', w + 2, h, { ax: 'center' });
  const s = b.s, cx = (w + 2) / 2;
  s.rect(0, h - base, w + 2, base, { c: M.paintBlack[1], h: 1, g: GLOSS.plastic });
  revolve(s, cx, 0, h - base - 1, (y) => 0.8 + (y / (h - base)) * (w / 2 - 0.6), 2, 0, ORANGE, { g: GLOSS.plastic });
  for (const t of [0.32, 0.6]) s.rect(0, Math.round(t * h), w + 2, q(2), { c: PAL.paper[4], atop: true, g: GLOSS.glass });
  if (rnd.chance(0.4)) s.stain(Math.round(cx), Math.round(h * 0.4), q(6), { width: 2, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/**
 * A roadworks barrier: 'obra' = striped board on two splayed legs with an amber lamp on top; 'barra' = the low
 * Japanese barrier bar on two weighted feet, yellow and black, with a blinking LED.
 */
export function makeValla(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const kind = o.kind || rnd.pick(['obra', 'barra']);
  const W = q(kind === 'obra' ? 42 : 52), H = q(kind === 'obra' ? 36 : 26);
  const b = new Slab('calle-metal-valla', W, H, { ax: 'center' });
  const s = b.s;
  const stripe = (x0, y0, w, h, A, B) => {
    s.rect(x0, y0, w, h, { c: A[2], h: 2, g: GLOSS.paint });
    for (let x = x0 - h; x < x0 + w; x += q(8)) s.poly([[x, y0 + h], [x + q(4), y0 + h], [x + q(4) + h, y0], [x + h, y0]], { c: B[2], atop: true });
    s.hline(x0, y0, w, { c: A[4], atop: true }).hline(x0, y0 + h - 1, w, { c: A[0], atop: true });
  };
  if (kind === 'obra') {
    // the legs splay behind the board: their own slab
    const legs = new Slab('calle-metal-valla-patas', W, H, { ax: 'center' });
    for (const x of [q(5), W - q(7)]) { legs.s.line(x, q(10), x - q(3), H - 1, { c: M.metal[1], h: 1, g: GLOSS.iron }, q(1.6)); legs.s.line(x + q(2), q(10), x + q(5), H - 1, { c: M.metal[1], h: 1, g: GLOSS.iron }, q(1.6)); }
    edges(legs.s);
    part(b, legs.done({ maxLevel: 2 }), W >> 1, H, 4);
    stripe(0, q(10), W, q(11), R5('#d8d8d0'), R5('#b0281e'));
    s.rect(q(3), q(22), q(3), H - q(22), { c: M.metal[2], h: 1, g: GLOSS.iron }).rect(W - q(6), q(22), q(3), H - q(22), { c: M.metal[2], h: 1, g: GLOSS.iron });
    s.text(rnd.pick(['コウジ', 'チュウイ']), W >> 1, q(12.5), { font: FONT_TINY, align: 'center', mat: { c: IR[0], atop: true } });
    // the lamp: a little amber dome on a bracket
    s.rect((W >> 1) - 1, q(6), q(1.6), q(4), { c: IR[1], h: 1 });
    s.circle(W >> 1, q(4), q(3), { c: '#6a3a10', e: GLOWS.amber[3], h: 3, g: GLOSS.glass });
    s.px(W >> 1, q(3), { c: '#ffe0a0', e: '#fff0c0' });
  } else {
    stripe(0, q(4), W, q(6), SAFETY, R5('#1c1c20'));
    for (const x of [q(4), W - q(12)]) {
      s.rect(x + q(3), q(10), q(2), H - q(15), { c: SAFETY[1], h: 1, g: GLOSS.plastic });
      s.rect(x, H - q(5), q(8), q(5), { c: M.paintBlack[2], h: 2, g: GLOSS.plastic }).hline(x, H - q(5), q(8), { c: M.paintBlack[4], atop: true });
    }
    s.rect(W - q(5), q(1), q(3), q(3), { c: '#601010', e: '#ff3020', h: 3, g: GLOSS.glass });
  }
  s.noise(0, 0, W, H, [{ sh: -0.7, atop: true }, null, null, null], { scale: 4, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A heap of rubbish bags, knotted, glossy; the back bags are their own slab. */
export function makeBolsas(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(o.w || rnd.int(30, 46)), H = q(o.h || 20);
  const b = new Slab('calle-plastico-bolsas', W, H, { ax: 'center' });
  const back = new Slab('calle-plastico-bolsas-fondo', W, H, { ax: 'center' });
  const bag = (sl, cx, r, R, lvl) => {
    const cy = H - r * 0.85;
    ball(sl.s, cx, cy, r, 2, lvl, R, { ry: r * 0.86, g: GLOSS.plastic });
    sl.s.rect(Math.round(cx - 1), Math.round(cy - r * 0.9 - q(2)), q(2), q(3), { c: R[1], h: lvl + 2, g: GLOSS.plastic });   // the knot
    sl.s.px(Math.round(cx - r * 0.35), Math.round(cy - r * 0.45), { c: R[4], atop: true, g: GLOSS.glass });
  };
  let x = q(4);
  while (x < W - q(4)) {
    const r = q(rnd.int(6, 10)), R = rnd.pick(BAGS);
    bag(rnd.chance(0.5) ? back : b, Math.min(W - r, x + r * 0.6), r, R, 0);
    x += r * 1.1;
  }
  // a couple on top
  for (let i = 0; i < 2; i++) { const r = q(rnd.int(5, 8)); bag(b, rnd.int(r, W - r), r, rnd.pick(BAGS), 1); }
  if (rnd.chance(0.6)) { const cx = rnd.int(q(6), W - q(10)); b.s.rect(cx, H - q(7), q(8), q(6), { c: CARD[2], h: 2, g: 0.1 }).hline(cx, H - q(7), q(8), { c: CARD[4], atop: true }); }
  edges(back.s); edges(b.s);
  part(b, back.done({ maxLevel: 3 }), W >> 1, H, 3);
  return b.done({ maxLevel: 3 });
}

/** Cardboard boxes and a plastic crate stacked against something, taped, a katakana label. */
export function makeCajas(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(o.w || rnd.int(28, 44)), H = q(o.h || rnd.int(20, 30));
  const b = new Slab('calle-carton-cajas', W, H, { ax: 'center' });
  const s = b.s;
  let x = 0;
  while (x < W - q(6)) {
    const bw = Math.min(W - x, q(rnd.int(11, 18))), bh = q(rnd.int(9, 16));
    const crate = rnd.chance(0.25);
    const R = crate ? rnd.pick([M.paintBlue, M.paintGreen, M.paintRed]) : CARD;
    s.rect(x, H - bh, bw, bh, { c: R[2], h: 1, g: crate ? GLOSS.plastic : 0.12 });
    s.hline(x, H - bh, bw, { c: R[4], atop: true }).vline(x + bw - 1, H - bh, bh, { c: R[0], atop: true });
    if (crate) for (let y = H - bh + q(2); y < H - 1; y += q(3)) s.hline(x + 1, y, bw - 2, { c: R[0], atop: true });
    else { s.vline(x + (bw >> 1), H - bh, bh, { c: '#a08850', atop: true, g: GLOSS.plastic }); if (rnd.chance(0.5)) s.rect(x + 2, H - bh + q(3), q(5), q(3), { c: PAL.paper[3], atop: true }); }
    // a second box on top now and then
    if (!crate && bh < q(13) && rnd.chance(0.5)) {
      const tw = bw - q(2), th = q(rnd.int(6, 9));
      s.rect(x + 1, H - bh - th, tw, th, { c: CARD[3], h: 2, g: 0.12 }).hline(x + 1, H - bh - th, tw, { c: CARD[4], atop: true });
      if (k > 1.4) s.text(rnd.pick(['ミカン', 'リンゴ', 'デンキ']), x + 1 + (tw >> 1), H - bh - th + 1, { font: FONT_TINY, align: 'center', mat: { c: CARD[0], atop: true } });
    }
    x += bw + rnd.int(0, 1);
  }
  s.noise(0, 0, W, H, [{ sh: -0.6, atop: true }, null, null, { sh: 0.3, atop: true }], { scale: 3, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A pallet with its load: sacks, or boxes wrapped in shiny film. */
export function makePalet(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(38), H = q(rnd.int(20, 30));
  const b = new Slab('calle-madera-palet', W, H, { ax: 'center' });
  const s = b.s, ph = q(4);
  s.rect(0, H - ph, W, q(1.5), { c: M.woodPale[2], h: 1, g: GLOSS.wood }).rect(0, H - q(1.5), W, q(1.5), { c: M.woodPale[1], h: 1, g: GLOSS.wood });
  for (const x of [0, (W >> 1) - q(2), W - q(4)]) s.rect(x, H - ph, q(4), ph, { c: M.woodPale[3], h: 2, g: GLOSS.wood });
  const load = o.load || rnd.pick(['sacos', 'film']);
  if (load === 'sacos') {
    for (let r = 0, y = H - ph; y > q(6); r++) {
      const sh = q(6);
      for (let x = r % 2 ? q(3) : 0; x < W - q(8); x += q(13)) {
        s.roundRect(x, y - sh, q(13), sh, q(2), { c: M.canvasCream[r % 2 ? 2 : 3], h: 1 + (r % 2), g: GLOSS.cloth });
        s.hline(x + q(2), y - sh + 1, q(9), { c: M.canvasCream[1], atop: true });
      }
      y -= sh;
    }
  } else {
    const top = q(4);
    s.rect(1, top, W - 2, H - ph - top, { c: CARD[2], h: 2, g: 0.12 });
    for (let y = top + q(6); y < H - ph; y += q(6)) s.hline(1, y, W - 2, { c: CARD[0], atop: true });
    for (let x = q(9); x < W - 2; x += q(9)) s.vline(x, top, H - ph - top, { c: CARD[1], atop: true });
    // the film: glossy streaks over everything
    s.rect(0, top - 1, W, H - ph - top + 1, { c: '#b8c8d0', a: 0.25, atop: true, g: GLOSS.glass });
    for (let i = 0; i < 4; i++) { const x = rnd.int(2, W - 4); s.line(x, top, x + q(3), H - ph - 1, { c: '#d8e4ea', atop: true, g: GLOSS.glass }); }
  }
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A wheelie bin, lid sometimes up with a bag in the mouth, a sticker, two wheels. */
export function makeContenedor(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const R = o.color ? M[o.color] : rnd.pick([M.paintGreen, M.metal, M.paintBlue, M.paintBlack]);
  const W = q(20), H = q(34);
  const b = new Slab('calle-plastico-contenedor', W + q(4), H + q(6), { ax: 'center' });
  const s = b.s, x0 = q(2), top = q(6);
  s.poly([[x0, top + q(2)], [x0 + W, top + q(2)], [x0 + W - q(1.5), H + q(6) - q(4)], [x0 + q(1.5), H + q(6) - q(4)]], { c: R[2], h: 1, g: GLOSS.plastic });
  s.rect(x0 - 1, top, W + 2, q(3), { c: R[3], h: 2, g: GLOSS.plastic });
  for (let y = top + q(8); y < H; y += q(7)) s.hline(x0 + 2, y, W - 4, { c: R[1], atop: true });
  if (rnd.chance(0.5)) {   // the lid stands open: a bag pokes out
    s.rect(x0 - 1, 0, W + 2, q(2), { c: R[3], h: 3, g: GLOSS.plastic });
    ball(s, x0 + W / 2, top + 1, q(6), 2, 2, rnd.pick(BAGS), { ry: q(4), g: GLOSS.plastic });
  }
  for (const x of [x0 + q(1), x0 + W - q(6)]) s.circle(x + q(2.5), H + q(6) - q(3), q(3), { c: IR[0], h: 2, g: GLOSS.plastic });
  s.rect(x0 + q(5), top + q(10), q(6), q(5), { c: PAL.paper[3], atop: true });
  s.noise(0, 0, W + q(4), H + q(6), [{ sh: -0.8, atop: true }, null, null, null], { scale: 4, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A parked scooter seen from the side: body, seat, bars, a dim headlamp; the far wheel and fork are a slab behind. */
export function makeMoto(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(56), H = q(36);
  const R = rnd.pick([M.paintRed, M.paintBlue, M.paintWhite, M.paintBlack, M.paintTeal, M.paintYellow]);
  const right = (o.side || (rnd.chance(0.5) ? 'right' : 'left')) === 'right';
  const X = (x) => (right ? x : W - 1 - x);
  const b = new Slab('calle-metal-moto', W, H, { ax: 'center' });
  const far = new Slab('calle-metal-moto-fondo', W, H, { ax: 'center' });
  const s = b.s, r = q(7.5), wy = H - r - 1;
  // far side: the other mirror, the far footboard edge, the stand
  far.s.circle(X(q(10)), wy, r, { c: IR[0], h: 1, g: 0.3 }).circle(X(W - q(11)), wy, r, { c: IR[0], h: 1, g: 0.3 });
  far.s.line(X(W - q(14)), q(4), X(W - q(9)), q(1), { c: IR[1], h: 1, g: GLOSS.metal }, q(1.2));
  edges(far.s);
  part(b, far.done({ maxLevel: 2 }), W >> 1, H, 4);
  // wheels
  for (const cx of [X(q(10)), X(W - q(11))]) {
    s.circle(cx, wy, r, { c: M.rubber[1], h: 2, g: 0.3 }).circle(cx, wy, r * 0.55, { c: M.metalPale[2], h: 3, g: GLOSS.metal });
    s.circle(cx, wy, r * 0.25, { c: IR[1], h: 3 }).circle(cx, wy, r, { c: M.rubber[3], atop: true }, true);
  }
  // body: rear cowl, footboard, front shield, seat, bars, headlamp
  s.poly([[X(q(4)), q(18)], [X(q(26)), q(16)], [X(q(30)), q(24)], [X(q(17)), H - q(10)], [X(q(3)), H - q(13)]], { c: R[2], h: 2, g: GLOSS.paint });
  s.rect(Math.min(X(q(16)), X(q(40))), H - q(11), q(24), q(3), { c: IR[2], h: 2, g: GLOSS.plastic });
  s.poly([[X(q(38)), H - q(10)], [X(q(42)), q(8)], [X(q(47)), q(7)], [X(q(46)), H - q(14)], [X(q(42)), H - q(9)]], { c: R[2], h: 2, g: GLOSS.paint });
  s.roundRect(Math.min(X(q(5)), X(q(25))), q(13), q(20), q(4), q(2), { c: M.paintBlack[1], h: 3, g: GLOSS.plastic });
  s.line(X(q(43)), q(7), X(q(41)), q(1), { c: IR[1], h: 3, g: GLOSS.metal }, q(1.4)).line(X(q(37)), q(2), X(q(46)), q(1), { c: IR[2], h: 3, g: GLOSS.metal }, q(1.2));
  s.rect(Math.min(X(q(45)), X(q(49))), q(9), q(4), q(3), { c: '#7a7050', e: dim(GLOWS.warm[2], 0.35), h: 3, g: GLOSS.glass });
  s.rect(Math.min(X(q(2)), X(q(5))), q(19), q(3), q(2), { c: '#501010', e: dim(PAL.neonRed[2], 0.5), h: 3, g: GLOSS.glass });
  s.line(X(q(18)), H - q(7), X(q(14)), H - 1, { c: IR[1], h: 2 }, q(1.2));    // the stand
  if (rnd.chance(0.5)) s.rect(Math.min(X(q(3)), X(q(13))), q(8), q(10), q(5), { c: rnd.pick([M.paintBlack, M.metal])[2], h: 3, g: GLOSS.plastic });   // top box
  s.noise(0, 0, W, H, [{ sh: -0.6, atop: true }, null, null, null], { scale: 5, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A parked bicycle: thin frame, spoked wheels, saddle, maybe a basket; the far pedal and crank behind. */
export function makeBici(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(54), H = q(33);
  const R = rnd.pick([M.paintRed, M.paintBlue, M.paintWhite, M.paintGreen, M.paintBlack, M.paintCream]);
  const right = (o.side || (rnd.chance(0.5) ? 'right' : 'left')) === 'right';
  const X = (x) => (right ? x : W - 1 - x);
  const b = new Slab('calle-metal-bici', W, H, { ax: 'center' });
  const far = new Slab('calle-metal-bici-fondo', W, H, { ax: 'center' });
  const s = b.s, r = q(10), wy = H - r - 1, th = Math.max(1, q(1.3));
  const fr = { c: R[2], h: 2, g: GLOSS.paint };
  const ax0 = X(q(11)), ax1 = X(W - q(11));
  far.s.line(X(q(26)), wy, X(q(22)), wy + q(4), { c: IR[1], h: 1 }, th).rect(X(q(22)) - q(2), wy + q(4), q(4), q(1.2), { c: IR[0], h: 1 });
  edges(far.s);
  part(b, far.done({ maxLevel: 2 }), W >> 1, H, 3);
  for (const cx of [ax0, ax1]) {
    s.circle(cx, wy, r, { c: M.rubber[1], h: 2, g: 0.3 }, true).circle(cx, wy, r - 1, { c: M.metalPale[1], h: 2, g: GLOSS.metal }, true);
    for (let a = 0; a < 8; a++) { const t = (a * Math.PI) / 4; s.line(cx, wy, cx + Math.cos(t) * (r - 1), wy + Math.sin(t) * (r - 1), { c: M.metalPale[0], h: 1, g: GLOSS.metal }); }
  }
  const bb = [X(q(26)), wy], seat = [X(q(21)), q(9)], head = [X(q(40)), q(8)];
  s.line(ax0, wy, bb[0], bb[1], fr, th).line(bb[0], bb[1], seat[0], seat[1], fr, th).line(seat[0], seat[1], ax0, wy, fr, th);
  s.line(seat[0], seat[1] + q(2), head[0], head[1] + q(2), fr, th).line(bb[0], bb[1], head[0], head[1] + q(4), fr, th).line(head[0], head[1], ax1, wy, fr, th);
  s.rect(seat[0] - q(3), seat[1] - q(2), q(7), q(2), { c: M.paintBlack[1], h: 3, g: GLOSS.plastic });
  s.line(head[0], head[1], head[0] + (right ? q(3) : -q(3)), head[1] - q(3), { c: IR[2], h: 3, g: GLOSS.metal }, th);
  s.circle(bb[0], bb[1], q(2.5), { c: IR[2], h: 3, g: GLOSS.metal });
  if (o.cesta || rnd.chance(0.5)) {
    const cx0 = Math.min(head[0] + (right ? q(1) : -q(10)), W - q(10));
    s.rect(cx0, head[1] + q(1), q(9), q(6), { c: M.metalPale[1], h: 3, g: GLOSS.metal });
    for (let x = cx0 + 1; x < cx0 + q(9); x += 2) s.vline(x, head[1] + q(1), q(6), { c: M.metalPale[3], atop: true });
  }
  s.px(X(q(2)), wy - q(2), { c: '#501010', e: dim(PAL.neonRed[2], 0.6), h: 3 });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A street-food cart parked for the night: a box on two wheels, a folded umbrella, a cloth with katakana, a dim lantern. */
export function makeCarro(seed, k) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(52), H = q(66);
  const b = new Slab('calle-madera-carro', W, H, { ax: 'center' });
  const s = b.s;
  const R = rnd.pick([M.woodPale, M.paintRed, M.paintTeal]);
  const boxY = H - q(30);
  s.rect(q(2), boxY, W - q(4), q(22), { c: R[2], h: 1, g: GLOSS.wood }).hline(q(2), boxY, W - q(4), { c: R[4], atop: true });
  for (let x = q(8); x < W - q(6); x += q(8)) s.vline(x, boxY + 1, q(21), { c: R[1], atop: true });
  s.rect(0, boxY - q(2), W, q(3), { c: M.metal[3], h: 2, g: GLOSS.metal });
  // the noren cloth hanging from the roof pole, lettered
  const C = rnd.pick([M.canvasBlue, M.canvasRed, M.canvasOchre]);
  s.rect(q(3), q(12), W - q(6), q(2), { c: IR[2], h: 2, g: GLOSS.iron });
  s.rect(q(6), q(14), W - q(12), q(12), { c: C[2], h: 1, g: GLOSS.cloth });
  for (let x = q(6) + q(9); x < W - q(6); x += q(9)) s.vline(x, q(14), q(12), { c: C[0], atop: true });
  s.text(rnd.pick(['ラーメン', 'ヤキトリ', 'オデン']), W >> 1, q(17), { font: k > 1.6 ? FONT_SMALL : FONT_TINY, align: 'center', mat: { c: C[4], atop: true } });
  for (const x of [q(3), W - q(5)]) s.rect(x, q(12), q(2), boxY - q(12), { c: IR[2], h: 1, g: GLOSS.iron });
  // the folded umbrella standing up at one end, the lantern at the other
  s.poly([[q(8), q(12)], [q(11), 0], [q(14), q(12)]], { c: rnd.pick([M.canvasCream, M.canvasRed])[2], h: 2, g: GLOSS.cloth });
  s.oval(W - q(14), q(1), q(8), q(10), { c: '#7a3018', e: dim(GLOWS.amber[3], 0.55), h: 3, g: GLOSS.cloth });
  s.hline(W - q(14), q(4), q(8), { c: '#3a1408', atop: true }).hline(W - q(14), q(7), q(8), { c: '#3a1408', atop: true });
  // wheels and the shaft
  s.circle(q(12), H - q(6), q(6), { c: M.rubber[1], h: 2, g: 0.3 }).circle(q(12), H - q(6), q(2.5), { c: M.metal[3], h: 3, g: GLOSS.metal });
  s.line(W - q(4), boxY + q(18), W - 1, H - 1, { c: IR[1], h: 2, g: GLOSS.iron }, q(1.5));
  s.noise(0, 0, W, H, [{ sh: -0.7, atop: true }, null, null, { sh: 0.3, atop: true }], { scale: 4, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A knocked-over sign: its pole lies along the gutter, the round plate rests tilted against the kerb. */
export function makeSenalCaida(seed, k) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(62), H = q(18);
  const b = new Slab('calle-metal-senal-caida', W, H, { ax: 'center' });
  const s = b.s;
  s.line(0, H - q(2), W - q(16), H - q(5), { c: M.metalPale[2], h: 1, g: GLOSS.metal }, q(2));
  s.rect(0, H - q(4), q(6), q(4), { c: M.conc[2], h: 2, g: GLOSS.concrete });       // the torn-up foot
  const cx = W - q(9), cy = H - q(9);
  s.ellipse(cx, cy, q(9), q(8), { c: PAL.paper[4], h: 2, g: GLOSS.glass });
  s.ellipse(cx, cy, q(7.5), q(6.5), { c: rnd.pick(['#a01818', '#1a4aa0']), h: 2, g: GLOSS.glass });
  s.line(cx - q(5), cy + q(4), cx + q(5), cy - q(4), { c: PAL.paper[4], h: 2, g: GLOSS.glass }, q(1.5));
  s.stain(cx, cy - q(6), q(10), { width: 3, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** Cables lying along the ground: two or three snaking lines, a taped joint, a junction box. Anchor bottom-left. */
export function makeCablesSuelo(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(o.w || 180), H = q(6);
  const b = new Slab('calle-cable-suelo', W, H);
  const s = b.s;
  const n = rnd.int(2, 3);
  for (let c = 0; c < n; c++) {
    const C = rnd.pick([IR[0], '#202a20', '#2a1c14', '#1a2030']);
    const ph = rnd.next() * 6, amp = rnd.next() * 1.6 + 0.5, f = 0.03 + rnd.next() * 0.04;
    for (let x = 0; x < W; x++) s.px(x, Math.round(H - 1.5 - amp * k * (1 + Math.sin(x * f / k + ph))), { c: C, h: 1, g: GLOSS.plastic });
  }
  for (let i = 0; i < 3; i++) s.rect(rnd.int(4, W - 8), H - q(3), q(4), q(2.5), { c: rnd.pick(['#b0901e', '#a02020', '#d8d8d0']), h: 2, g: GLOSS.plastic });
  const bx = rnd.int(W >> 2, (W * 3) >> 2);
  s.rect(bx, H - q(5), q(9), q(5), { c: M.metal[2], h: 2, g: GLOSS.metal }).hline(bx, H - q(5), q(9), { c: M.metal[4], atop: true });
  s.px(bx + q(2), H - q(3), { c: '#103010', e: '#30ff60', h: 3 });
  return b.done({ maxLevel: 2 });
}

/**
 * Litter along the ground: cans, cups, paper, flyers, butts, a bottle, BROKEN GLASS (glossy specks that catch the
 * light). Anchor bottom-left; low (5 .. 8 px), so it reads as lying on the ground from a standing camera.
 */
export function makeBasura(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(o.w || 160), H = q(8);
  const b = new Slab('calle-papel-basura', W, H);
  const s = b.s;
  const bits = [
    (x) => s.rect(x, H - q(4), q(2.5), q(4), { c: rnd.pick([M.paintRed[2], M.metalPale[3], M.paintGreen[2], M.paintBlue[2], '#c8a020']), h: 1, g: GLOSS.metal }).px(x, H - q(4), M.metalPale[4]),
    (x) => s.rect(x, H - q(2), q(6), q(2), { c: PAL.paper[rnd.int(2, 4)], h: 1, g: 0.1 }).px(x + 1, H - q(2), PAL.paper[1]),
    (x) => s.rect(x, H - q(2), q(7), q(1.5), { c: rnd.pick(['#d84080', '#40a0d8', '#e8d040']), h: 1, g: 0.2 }),
    (x) => s.rect(x, H - q(5), q(3), q(5), { c: PAL.paper[4], h: 1, g: 0.2 }).hline(x, H - q(5), q(3), M.paintRed[2]),
    (x) => s.hline(x, H - 1, q(2), { c: PAL.paper[4], h: 1 }).px(x + q(2), H - 1, { c: '#7a3010', e: o.lit ? '#ff6020' : 0 }),
    (x) => { for (let i = 0; i < q(4); i++) s.px(x + rnd.int(0, q(6)), H - 1 - rnd.int(0, q(1.5)), { c: rnd.pick(['#a8e0c8', '#d0f0ff', '#80c0a0']), h: 1, g: GLOSS.glass }); },
    (x) => s.rect(x, H - q(2.5), q(8), q(2.5), { c: '#3a5a30', h: 1, g: GLOSS.glass }).rect(x + q(8), H - q(2), q(2), q(1.5), { c: '#3a5a30', h: 1, g: GLOSS.glass }).px(x + q(2), H - q(2.5), { c: '#90c080', atop: true, g: GLOSS.glass }),
    (x) => s.rect(x, H - q(3), q(4), q(3), { c: rnd.pick(['#4a3a1c', '#5c4a20', '#3b3018']), h: 1, g: 0.1 }),
  ];
  for (let x = rnd.int(0, q(6)); x < W - q(12); x += q(rnd.int(4, 13))) rnd.pick(bits)(x);
  if (o.wet !== false) for (let x = 0; x < W;) { const sw = q(rnd.int(14, 50)); if (rnd.chance(0.5)) s.rect(x, H - 1, sw, 1, { c: PAL.coat[0], h: 0, g: GLOSS.wet, under: true }); x += sw + q(rnd.int(6, 30)); }
  return b.done({ maxLevel: 2 });
}

// ------------------------------------------------------------------------------------------- the near pavement

/**
 * A lamp post of the near pavement: banded foot, tall pole, an arm over the road ending in a flat head with its
 * lamp (emissive), stickers and a poster on the pole. Carries its street light (spot, tag 'street').
 */
export function makeFarola(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const key = o.color || rnd.pick(['sodium', 'cool', 'sodium']);
  const G = GLOWS[key];
  const H = q(o.h || 132), W = q(46);
  const right = (o.side || 'right') === 'right';
  const X = (x) => (right ? x : W - 1 - x);
  const b = new Slab('calle-metal-farola', W, H, { ax: right ? q(5) : W - 1 - q(5), casts: true });
  const s = b.s, cx = X(q(5)) + 0.5;
  revolve(s, cx, q(10), H - q(18), q(2), 2, 0, M.metal, { g: GLOSS.metal });
  revolve(s, cx, H - q(18), H - 1, q(3.5), 3, 0, M.metal, { g: GLOSS.metal });
  for (let y = H - q(15); y < H - q(3); y += q(4)) s.hline(Math.round(cx - q(3.5)), y, q(7), { c: SAFETY[2], atop: true, g: GLOSS.paint });
  s.rect(Math.round(cx - q(3)), H - q(48), q(6), q(10), { c: M.metalPale[2], h: 3, g: GLOSS.metal });       // the cabinet
  s.rect(Math.round(cx - q(2)), H - q(70), q(4), q(9), { c: rnd.pick(['#d8d0b8', '#c84040', '#40b0c0']), atop: true, g: 0.1 });   // a poster
  for (let i = 0; i < 3; i++) s.rect(Math.round(cx - 1), rnd.int(q(20), H - q(30)), q(2), q(2), { c: rnd.pick(['#e8e040', '#e84080', '#ffffff']), atop: true });
  // the arm and the head
  s.polyline([X(q(5)), q(12), X(q(5)), q(6), X(q(10)), q(2), X(q(36)), q(2)], { c: M.metal[2], h: 2, g: GLOSS.metal }, q(1.8));
  s.rect(Math.min(X(q(28)), X(q(44))), 0, q(16), q(4), { c: M.metal[1], h: 3, g: GLOSS.metal }).hline(Math.min(X(q(28)), X(q(44))), 0, q(16), { c: M.metal[4], atop: true });
  s.rect(Math.min(X(q(30)), X(q(42))), q(4), q(12), q(1.6), { c: PAL.paper[3], e: G[3], h: 3, g: GLOSS.glass });
  edges(s);
  b.light(X(q(36)) + 0.5, q(5), { type: 'spot', dir: [0, -1, 0], angle: 0.8, color: LIGHT[key], intensity: 1.3, radius: 210, volumetric: 0.5, dz: -4, tag: 'street' });
  return b.done({ maxLevel: 3 });
}

/** A run of kerb railing: square posts, a top rail and a mid rail, worn paint; anchor bottom-left. */
export function makeBarandilla(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(o.w || 120), H = q(32);
  const R = rnd.pick([M.paintWhite, M.metalPale, M.paintGreen]);
  const b = new Slab('calle-metal-barandilla', W, H);
  const s = b.s, pw = q(2.5);
  for (let x = 0; x <= W - pw; x += q(38)) s.rect(x, q(1), pw, H - q(1), { c: R[2], h: 2, g: GLOSS.paint }).vline(x, q(1), H - q(1), { c: R[4], atop: true });
  s.rect(0, 0, W, q(2.5), { c: R[3], h: 3, g: GLOSS.paint }).hline(0, 0, W, { c: R[4], atop: true });
  s.rect(0, q(14), W, q(2), { c: R[2], h: 2, g: GLOSS.paint });
  for (let x = rnd.int(4, 20); x < W - 6; x += rnd.int(16, 40)) s.rect(x, rnd.pick([0, q(14)]), q(rnd.int(3, 8)), q(2), { c: M.rust[2], atop: true, g: GLOSS.rust });
  if (rnd.chance(0.5)) { const x = rnd.int(q(10), W - q(30)); s.rect(x, q(3), q(12), q(8), { c: '#e8e0c8', h: 3, g: 0.1 }).text(rnd.pick(['ヒト', 'ミセ', 'バー']), x + q(6), q(4), { font: FONT_TINY, align: 'center', mat: { c: '#c02020', atop: true } }); }
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A drinks vending machine: lit product window, glowing top label, buttons, coin box; the shell is a slab behind. */
export function makeMaquina(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(32), H = q(58);
  const C = o.color ? M[o.color] : rnd.pick([M.paintRed, M.paintBlue, M.paintWhite, M.paintBlack]);
  const G = GLOWS[rnd.pick(['cool', 'warm', 'cool'])];
  const b = new Slab('calle-metal-maquina-expendedora', W, H, { ax: 'center', casts: true });
  const shell = new Slab('calle-metal-maquina-expendedora-fondo', W + q(2), H, { ax: 'center' });
  shell.s.rect(0, 0, W + q(2), H, { c: C[1], h: 1, g: GLOSS.paint }).rect(0, H - q(3), W + q(2), q(3), { c: IR[0], h: 1 });
  edges(shell.s);
  part(b, shell.done({ maxLevel: 2 }), W >> 1, H, 5);
  const s = b.s;
  s.rect(0, 0, W, H - q(3), { c: C[2], h: 1, g: GLOSS.paint }).hline(0, 0, W, { c: C[4], atop: true });
  s.rect(q(2), q(2), W - q(4), q(5), glow(G[2], 0.75, 2));
  s.text(rnd.pick(['ノミモノ', 'コーヒー', 'ジュース']), W >> 1, q(2.5), { font: k > 1.8 ? FONT_SMALL : FONT_TINY, align: 'center', mat: { c: PAL.paper[4], e: dim(G[3], 0.9), atop: true } });
  // the product window: three rows of little lit bottles and cans
  const wx = q(2), wy = q(9), ww = W - q(4), wh = q(26);
  s.rect(wx, wy, ww, wh, glow(G[1], 0.55, 1));
  for (let r = 0; r < 3; r++) {
    const ry = wy + q(2) + r * q(8);
    s.hline(wx, ry + q(6), ww, { c: G[2], e: dim(G[3], 0.6), atop: true });
    for (let x = wx + q(1.5); x < wx + ww - q(2); x += q(4)) {
      s.rect(x, ry + q(1), q(2.5), q(5), { c: rnd.pick(['#d03030', '#3070d0', '#e0c030', '#30a050', '#e8e8e8', '#202020']), e: dim(G[3], 0.25), h: 2, g: GLOSS.glass });
      s.px(x + q(1), ry + q(6.5), { c: '#40ff60', e: '#30ff50', atop: true });   // the little "available" LEDs
    }
  }
  s.rect(wx, wy, ww, 1, { c: '#ffffff', e: dim(G[3], 0.5), atop: true, g: GLOSS.glass });
  // the panel: buttons, coin slot, the drop flap
  s.rect(q(4), q(38), q(7), q(8), { c: IR[1], h: 2, g: GLOSS.metal }).rect(q(6), q(40), q(3), q(1.5), { c: '#100808', e: '#ff4020', atop: true });
  s.rect(W - q(12), q(37), q(9), q(4), { c: '#081810', e: '#20e060', h: 2, g: GLOSS.glass });
  s.rect(q(3), H - q(13), W - q(6), q(7), { c: IR[0], h: 0, g: GLOSS.plastic }).hline(q(3), H - q(13), W - q(6), { c: C[0], atop: true });
  for (let i = 0; i < 2; i++) s.rect(rnd.int(q(2), W - q(8)), rnd.int(q(38), H - q(16)), q(5), q(4), { c: rnd.pick(['#f0e040', '#f040a0', '#ffffff']), atop: true });
  s.noise(0, 0, W, H, [{ sh: -0.6, atop: true }, null, null, null, null], { scale: 5, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/**
 * A street bench: slatted seat, the back rest and rear legs a slab behind, the front legs a slab in front. back: true
 * = seen from behind (a bench of the near pavement faces the road): the back rest is the slab in front.
 */
export function makeBanco(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(56), H = q(28);
  const R = rnd.pick([M.woodPale, M.wood, M.paintGreen]), F = rnd.pick([M.metal, M.paintBlack]);
  const b = new Slab('calle-madera-banco', W, H, { ax: 'center' });
  const back = new Slab('calle-madera-banco-respaldo', W, H, { ax: 'center' });
  const front = new Slab('calle-metal-banco-patas', W, H, { ax: 'center' });
  for (let y = 0; y < q(12); y += q(4)) back.s.rect(q(2), y, W - q(4), q(3), { c: R[1], h: 1, g: GLOSS.wood }).hline(q(2), y, W - q(4), { c: R[3], atop: true });
  for (const x of [q(4), W - q(7)]) back.s.rect(x, 0, q(3), H, { c: F[1], h: 1, g: GLOSS.iron });
  edges(back.s);
  b.s.rect(0, q(14), W, q(5), { c: R[2], h: 2, g: GLOSS.wood }).hline(0, q(14), W, { c: R[4], atop: true }).hline(0, q(16), W, { c: R[1], atop: true });
  b.s.rect(q(2), q(19), W - q(4), q(1.5), { c: F[2], h: 1, g: GLOSS.iron });
  for (let x = q(6); x < W - q(6); x += rnd.int(q(8), q(18))) b.s.px(x, q(15), { c: R[0], atop: true });
  edges(b.s);
  for (const x of [q(4), W - q(7)]) front.s.rect(x, q(16), q(3), H - q(16), { c: F[2], h: 1, g: GLOSS.iron }).hline(x - 1, H - 1, q(5), { c: F[1], h: 1 });
  edges(front.s);
  part(b, back.done({ maxLevel: 2 }), W >> 1, H, o.back ? -5 : 6);
  part(b, front.done({ maxLevel: 2 }), W >> 1, H, o.back ? 4 : -4);
  return b.done({ maxLevel: 3 });
}

/** A potted plant: concrete tub or terracotta pot; the leaves are a slab in front and a slab behind. */
export function makeMaceta(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const kind = o.kind || rnd.pick(['palmera', 'arbusto', 'bambu']);
  const W = q(kind === 'bambu' ? 26 : 34), H = q(kind === 'palmera' ? 50 : kind === 'bambu' ? 58 : 36);
  const pot = rnd.pick([M.conc, M.terracotta, M.paintBlack]);
  const b = new Slab('calle-ceramica-maceta', W, H, { ax: 'center' });
  const leavesB = new Slab('calle-planta-hojas-fondo', W, H, { ax: 'center' });
  const leavesF = new Slab('calle-planta-hojas', W, H, { ax: 'center' });
  const ph = q(12), pw = q(kind === 'bambu' ? 18 : 22), px0 = (W - pw) >> 1;
  b.s.poly([[px0, H - ph], [px0 + pw, H - ph], [px0 + pw - q(2), H - 1], [px0 + q(2), H - 1]], { c: pot[2], h: 1, g: pot === M.terracotta ? GLOSS.brick : GLOSS.concrete });
  b.s.rect(px0 - 1, H - ph - q(2), pw + 2, q(2.5), { c: pot[3], h: 2, g: GLOSS.concrete }).hline(px0, H - ph + q(3), pw, { c: pot[1], atop: true });
  b.s.rect(px0 + q(2), H - ph - q(3), pw - q(4), q(1.5), { c: '#2a1e14', h: 1 });
  edges(b.s);
  const L = [PAL.leaf[0], PAL.leaf[1], PAL.leaf[2], PAL.leafLight[1], PAL.leafLight[2]];
  const leaf = (sl, x0, y0, x1, y1, tone, lv) => sl.s.line(x0, y0, x1, y1, { c: L[tone], h: lv, g: GLOSS.leaf }, Math.max(1, q(1.2)));
  const top = H - ph - q(2);
  if (kind === 'palmera') {
    const cx = W >> 1;
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.1 + 0.8 * (i / 8)), len = q(rnd.int(14, 22)), sl = i % 2 ? leavesB : leavesF;
      const ey = top - q(20) - Math.sin(a) * len * 0.5 + len * 0.4, tx = cx + (i - 4) * q(4);
      leaf(sl, cx, top - q(18), tx, ey, i % 2 ? 1 : 3, 1);
      for (let t = 0.3; t < 1; t += 0.18) { const lx = cx + (tx - cx) * t, ly = top - q(18) + (ey - top + q(18)) * t; leaf(sl, lx, ly, lx + q(3) * (i < 4 ? -1 : 1), ly + q(3), i % 2 ? 0 : 2, 1); }
    }
    b.s.line(W >> 1, top, W >> 1, top - q(18), { c: M.bark[2], h: 2, g: 0.2 }, q(2));
  } else if (kind === 'bambu') {
    for (let i = 0; i < 6; i++) {
      const x = px0 + q(2) + i * q(3), sl = i % 2 ? leavesB : leavesF, hgt = q(rnd.int(30, 44));
      sl.s.vline(x, top - hgt, hgt, { c: '#4a6a2a', h: 1, g: GLOSS.leaf });
      for (let y = top - hgt; y < top - q(4); y += q(5)) leaf(sl, x, y, x + (rnd.chance(0.5) ? q(5) : -q(5)), y + q(2), rnd.int(1, 3), 1);
    }
  } else {
    for (let i = 0; i < 26; i++) {
      const sl = i % 2 ? leavesB : leavesF, r = q(rnd.int(3, 6));
      ball(sl.s, rnd.int(q(5), W - q(5)), rnd.int(q(4), top - q(2)), r, 2, 0, [L[0], L[1], L[2], L[3], L[4]], { g: GLOSS.leaf });
    }
  }
  edges(leavesB.s); edges(leavesF.s);
  part(b, leavesB.done({ maxLevel: 2 }), W >> 1, H, 3);
  part(b, leavesF.done({ maxLevel: 2 }), W >> 1, H, -2);
  return b.done({ maxLevel: 3 });
}

/** A sign post: 'bus' (stop plate and a lit timetable), 'parada' (no-parking disc), 'aviso' (yellow warning). */
export function makePosteSenal(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const kind = o.kind || rnd.pick(['bus', 'parada', 'aviso']);
  const W = q(28), H = q(kind === 'bus' ? 88 : 80);
  const b = new Slab('calle-metal-poste-senal', W, H, { ax: 'center' });
  const s = b.s, cx = W >> 1;
  s.rect(cx - q(1.5), q(10), q(3), H - q(10), { c: M.metalPale[2], h: 2, g: GLOSS.metal }).vline(cx - q(1.5), q(10), H - q(10), { c: M.metalPale[4], atop: true });
  for (let y = H - q(20); y < H - q(2); y += q(6)) s.rect(cx - q(1.5), y, q(3), q(3), { c: PAL.paper[4], atop: true });
  s.rect(cx - q(2.5), H - q(2), q(5), q(2), { c: IR[1], h: 2 });
  if (kind === 'bus') {
    s.ellipse(cx, q(10), q(12), q(10), { c: PAL.paper[4], h: 3, g: GLOSS.glass });
    s.ellipse(cx, q(10), q(10.5), q(8.5), { c: '#1a6a3a', h: 3, g: GLOSS.glass });
    s.text('バス', cx, q(6), { font: FONT_SMALL, align: 'center', mat: { c: PAL.paper[4], atop: true } });
    s.rect(cx - q(7), q(30), q(14), q(18), { c: '#d8e8f0', e: dim(GLOWS.cool[2], 0.5), h: 3, g: GLOSS.glass });
    for (let y = q(32); y < q(46); y += q(3)) s.hline(cx - q(5), y, q(10), { c: '#304050', atop: true });
  } else if (kind === 'parada') {
    s.ellipse(cx, q(11), q(11), q(11), { c: '#b01818', h: 3, g: GLOSS.glass });
    s.ellipse(cx, q(11), q(8.5), q(8.5), { c: '#1a3a98', h: 3, g: GLOSS.glass });
    s.line(cx - q(6), q(17), cx + q(6), q(5), { c: '#b01818', h: 3, g: GLOSS.glass }, q(2));
    s.rect(cx - q(9), q(25), q(18), q(9), { c: PAL.paper[4], h: 3, g: GLOSS.glass }).text('8-20', cx, q(26.5), { font: FONT_TINY, align: 'center', mat: { c: '#1a3a98', atop: true } });
  } else {
    s.poly([[cx, 0], [cx + q(12), q(12)], [cx, q(24)], [cx - q(12), q(12)]], { c: SAFETY[3], h: 3, g: GLOSS.glass });
    s.poly([[cx, q(2)], [cx + q(10), q(12)], [cx, q(22)], [cx - q(10), q(12)]], { c: '#1a1a1a', atop: true }, true);
    s.rect(cx - q(1), q(6), q(2.5), q(8), { c: '#1a1a1a', atop: true }).rect(cx - q(1), q(16), q(2.5), q(2.5), { c: '#1a1a1a', atop: true });
  }
  s.stain(cx, q(20), q(16), { width: 2, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

// ------------------------------------------------------------------------------------------------- people, animals

const person = (rnd) => ({ coat: rnd.pick(COATS), legs: rnd.pick([R5('#22242c'), R5(PAL.denim[0]), R5('#3a3430'), R5('#4a4a52')]), hair: rnd.pick(HAIRS), skin: rnd.pick(SKINS) });

/**
 * Somebody standing with their back to the camera, looking down the street: head, hood or hair, jacket, trousers,
 * shoes. pose 'movil' (a phone lights the side of the head), 'fuma' (a lit cigarette), 'de-pie'. The near arm is a
 * slab in front, the far arm a slab behind.
 */
export function makePersona(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k), P = person(rnd);
  const pose = o.pose || rnd.pick(['de-pie', 'movil', 'fuma']);
  const tall = o.h || rnd.pick([53, 57, 61]);
  const W = q(24), H = q(tall);
  const b = new Slab('calle-tela-persona', W, H, { ax: 'center' });
  const armF = new Slab('calle-tela-persona-brazo', W, H, { ax: 'center' });
  const armB = new Slab('calle-tela-persona-brazo-fondo', W, H, { ax: 'center' });
  const s = b.s, cx = W / 2;
  const headR = q(4.2), headY = q(5);
  // legs and shoes
  s.rect(Math.round(cx - q(5)), H - q(25), q(4.5), q(23), { c: P.legs[2], h: 1, g: GLOSS.cloth }).rect(Math.round(cx + q(0.5)), H - q(25), q(4.5), q(23), { c: P.legs[1], h: 1, g: GLOSS.cloth });
  s.rect(Math.round(cx - q(5.5)), H - q(2.5), q(5), q(2.5), { c: IR[0], h: 2, g: GLOSS.plastic }).rect(Math.round(cx + q(0.5)), H - q(2.5), q(5), q(2.5), { c: IR[0], h: 2, g: GLOSS.plastic });
  // the jacket: shoulders, back, hem; a hood now and then
  s.poly([[cx - q(7), q(11)], [cx + q(7), q(11)], [cx + q(6.5), H - q(23)], [cx - q(6.5), H - q(23)]], { c: P.coat[2], h: 2, g: GLOSS.cloth });
  s.rect(Math.round(cx - q(7)), q(11), q(14), q(2), { c: P.coat[3], atop: true }).vline(Math.round(cx), q(14), H - q(40), { c: P.coat[1], atop: true });
  s.rect(Math.round(cx - q(6.5)), H - q(24), q(13), q(1.5), { c: P.coat[0], atop: true });
  // neck and head (seen from behind: the hair covers it)
  s.rect(Math.round(cx - q(1.5)), q(8.5), q(3), q(3), { c: P.skin[1], h: 2 });
  const hood = rnd.chance(0.3);
  ball(s, cx, headY, headR, 2, 2, hood ? P.coat : [P.hair[0], P.hair[1], P.hair[2], P.hair[3] || P.hair[2], P.hair[3] || P.hair[2]], { ry: headR * 1.1, g: hood ? GLOSS.cloth : 0.3 });
  if (!hood) s.px(Math.round(cx - headR - 0.5), headY + 1, { c: P.skin[1], h: 2 });   // an ear
  // arms
  armB.s.rect(Math.round(cx + q(5.5)), q(12), q(3), q(20), { c: P.coat[1], h: 1, g: GLOSS.cloth });
  armF.s.rect(Math.round(cx - q(8.5)), q(12), q(3), q(20), { c: P.coat[3], h: 1, g: GLOSS.cloth }).rect(Math.round(cx - q(8.5)), q(31), q(3), q(3), { c: P.skin[2], h: 1 });
  if (pose === 'movil') {
    armF.s.rect(Math.round(cx - q(8.5)), q(12), q(3), q(9), { erase: true });
    armF.s.line(cx - q(7), q(12), cx - q(5), q(7), { c: P.coat[3], h: 1, g: GLOSS.cloth }, q(3));
    armF.s.rect(Math.round(cx - q(6.5)), q(4), q(2), q(3.5), { c: '#203040', e: '#a0d0ff', h: 2, g: GLOSS.glass });
    s.rect(Math.round(cx - headR), headY - q(1), q(2), q(4), { c: P.hair[2], e: dim('#80b8ff', 0.35), atop: true });   // the screen lights the hair
  } else if (pose === 'fuma') {
    armB.s.rect(Math.round(cx + q(5.5)), q(12), q(3), q(20), { erase: true });
    armB.s.line(cx + q(7), q(12), cx + q(5), q(6), { c: P.coat[1], h: 1, g: GLOSS.cloth }, q(3));
    armB.s.px(Math.round(cx + q(7.5)), q(5.5), { c: '#802010', e: '#ff7020' }).px(Math.round(cx + q(7.5)) + 1, q(5.5), { c: '#e0e0d0' });
  }
  edges(s); edges(armF.s); edges(armB.s);
  part(b, armB.done({ maxLevel: 2 }), W >> 1, H, 3);
  part(b, armF.done({ maxLevel: 2 }), W >> 1, H, -3);
  return b.done({ maxLevel: 3 });
}

/** Somebody sitting with their back to the camera (on a bench, a crate, the kerb): bent back, head down a little. */
export function makePersonaSentada(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k), P = person(rnd);
  const W = q(24), H = q(o.h || 38);
  const b = new Slab('calle-tela-persona-sentada', W, H, { ax: 'center' });
  const s = b.s, cx = W / 2;
  s.poly([[cx - q(7.5), q(11)], [cx + q(7), q(11)], [cx + q(8), H - q(2)], [cx - q(8.5), H - q(2)]], { c: P.coat[2], h: 2, g: GLOSS.cloth });
  s.rect(Math.round(cx - q(7.5)), q(11), q(15), q(2), { c: P.coat[3], atop: true }).vline(Math.round(cx), q(14), H - q(18), { c: P.coat[1], atop: true });
  s.rect(Math.round(cx - q(8.5)), H - q(3), q(17), q(3), { c: P.legs[1], h: 2, g: GLOSS.cloth });
  ball(s, cx + q(0.5), q(6), q(4.2), 2, 2, [P.hair[0], P.hair[1], P.hair[2], P.hair[3] || P.hair[2], P.hair[3] || P.hair[2]], { ry: q(4.6), g: 0.3 });
  if (rnd.chance(0.5)) s.rect(Math.round(cx - q(4)), q(1), q(8), q(2.5), { c: rnd.pick(COATS)[3], atop: true, g: GLOSS.cloth });   // a beanie
  if (rnd.chance(0.5)) s.px(Math.round(cx + q(7)), q(13), { c: '#302010', e: '#60c0ff' });      // headphones LED
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A cat sitting with its back half turned, tail curled on the ground; eyes that catch the light. */
export function makeGato(seed, k) {
  const rnd = new Rng(seed), q = sizer(k);
  const fur = rnd.int(0, 3), F = [R5('#c07a3a'), R5('#3a3a3e'), R5('#d8d4cc'), R5('#7a6a5a')][fur];
  const W = q(20), H = q(17);
  const b = new Slab('calle-tela-gato', W, H, { ax: 'center' });
  const s = b.s;
  s.oval(q(3), q(6), q(11), H - q(6), { c: F[2], h: 1, g: 0.3 });                   // the body
  ball(s, q(8.5), q(5), q(3.5), 2, 1, F, { g: 0.3 });                               // the head
  s.poly([[q(5.5), q(3)], [q(6.5), 0], [q(8), q(2.5)]], { c: F[2], h: 2 }).poly([[q(9.5), q(2.5)], [q(11), 0], [q(11.5), q(3)]], { c: F[2], h: 2 });
  s.px(q(10.5), q(4.5), { c: '#c8e040', e: dim('#c8f060', 0.5), h: 3, g: GLOSS.glass });   // one eye catching the light
  for (let x = q(12); x < W - 1; x++) s.px(x, H - 1 - Math.round(Math.sin((x - q(12)) / q(3)) * q(1.5)), { c: F[1], h: 1 });   // the tail
  if (fur !== 1) for (let y = q(8); y < H - q(2); y += q(3)) s.hline(q(4), y, q(8), { c: F[0], atop: true });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** A dog lying down, head on its paws, a red collar. */
export function makePerro(seed, k) {
  const rnd = new Rng(seed), q = sizer(k);
  const F = rnd.pick([R5('#a07040'), R5('#2a2624'), R5('#c8b898')]);
  const W = q(36), H = q(14);
  const b = new Slab('calle-tela-perro', W, H, { ax: 'center' });
  const s = b.s;
  s.oval(q(6), q(3), q(24), H - q(3), { c: F[2], h: 1, g: 0.3 });
  ball(s, q(30), H - q(5), q(4.5), 2, 1, F, { ry: q(3.8), g: 0.3 });
  s.rect(q(32), H - q(2), q(4), q(2), { c: F[1], h: 2 }).oval(q(27), H - q(11), q(4), q(5), { c: F[0], h: 2 });   // paws, ear
  s.vline(q(26), H - q(9), q(6), { c: '#b02020', h: 2, g: GLOSS.plastic });
  s.line(q(6), H - q(4), 0, H - q(7), { c: F[1], h: 1 }, q(1.5));
  s.noise(0, 0, W, H, [{ sh: -0.6, atop: true }, null, null, { sh: 0.4, atop: true }], { scale: 3, seed: rnd.int(1, 99) });
  edges(s);
  return b.done({ maxLevel: 3 });
}

// --------------------------------------------------------------------------------------------- overhead, at the lens

/**
 * Cables hanging across in front of the camera: three or four sagging lines from a pole off the left to one off the
 * right, a taped bundle, a hanging tag and a few bare bulbs (emissive: big bokeh). Anchor TOP-left (y = the
 * attachment height on the left).
 */
export function makeCablesColgando(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(o.w || 300), drop = q(o.drop || 26), dy = q(o.dy === undefined ? rnd.int(-10, 10) : o.dy);
  const H = drop + Math.abs(dy) + q(16);
  const b = new Slab('calle-cable-colgado', W, H, { ay: H });
  const s = b.s;
  const y0 = dy < 0 ? -dy : 0, y1 = y0 + dy;
  const n = rnd.int(3, 4), cab = [];
  for (let c = 0; c < n; c++) {
    const dd = drop * (0.6 + 0.4 * rnd.next()), off = q(c * 2.5);
    s.sag(0, y0 + off, W - 1, y1 + off, dd, { c: rnd.pick([IR[0], '#1a1c22', '#24201a']), h: 1, g: GLOSS.plastic }, c === 0 ? Math.max(1, q(1.4)) : 1);
    cab.push({ off, dd });
  }
  const yAt = (x, c) => { const t = x / (W - 1), base = y0 + (y1 - y0) * t + cab[c].off; return base + cab[c].dd * 4 * t * (1 - t); };
  for (let i = 0; i < 3; i++) { const x = rnd.int(q(20), W - q(20)); s.rect(x, Math.round(yAt(x, 0)) - q(1.5), q(5), q(4), { c: rnd.pick(['#b0901e', '#202020', '#a02020']), h: 2, g: GLOSS.plastic }); }
  if (rnd.chance(0.7)) { const x = rnd.int(W >> 2, (W * 3) >> 2), y = Math.round(yAt(x, 0)); s.vline(x + q(2), y, q(4), { c: IR[1], h: 1 }).rect(x, y + q(4), q(6), q(8), { c: rnd.pick(['#d8d0b0', '#f0e040']), h: 2, g: 0.1 }).text('ー', x + q(3), y + q(5), { font: FONT_TINY, align: 'center', mat: { c: '#202020', atop: true } }); }
  const bulbs = o.bulbs === undefined ? rnd.int(2, 5) : o.bulbs;
  const G = GLOWS[rnd.pick(['warm', 'amber', 'warm', 'magenta'])];
  for (let i = 0; i < bulbs; i++) {
    const x = Math.round((W * (i + 0.5 + (rnd.next() - 0.5) * 0.4)) / bulbs), c = n - 1, y = Math.round(yAt(x, c));
    s.vline(x, y, q(3), { c: IR[0], h: 1 });
    s.circle(x, y + q(4), q(1.8), { c: G[2], e: G[3], h: 3, g: GLOSS.glass });
  }
  return b.done({ maxLevel: 3 });
}

/**
 * A piece of shop canopy coming into the frame from above: corrugated underside, a lip, a row of bulbs or an LED
 * strip under it (emissive), drips. Anchor TOP-left.
 */
export function makeMarquesina(seed, k, o = {}) {
  const rnd = new Rng(seed), q = sizer(k);
  const W = q(o.w || 130), H = q(18);
  const R = rnd.pick([M.metal, M.paintRed, M.paintGreen, M.canvasBlue]);
  const b = new Slab('calle-metal-marquesina', W, H, { ay: H });
  const s = b.s;
  s.rect(0, 0, W, q(11), { c: R[1], h: 1, g: GLOSS.metal });
  for (let x = 0; x < W; x += q(4)) s.vline(x, 0, q(11), { c: R[0], atop: true }).vline(x + 1, 0, q(11), { c: R[2], atop: true });
  s.rect(0, q(11), W, q(3), { c: R[3], h: 3, g: GLOSS.metal }).hline(0, q(11), W, { c: R[4], atop: true });
  const G = GLOWS[rnd.pick(['warm', 'cyan', 'magenta', 'warm'])];
  if (rnd.chance(0.5)) s.rect(q(2), q(14), W - q(4), q(1.5), { c: G[2], e: G[3], h: 2, g: GLOSS.glass });
  else for (let x = q(6); x < W - q(4); x += q(12)) s.circle(x, q(15.5), q(1.6), { c: G[2], e: G[3], h: 2, g: GLOSS.glass });
  for (let i = 0; i < 4; i++) s.px(rnd.int(2, W - 3), q(15) + rnd.int(1, q(2)), { c: '#8090a0', h: 1, g: GLOSS.wet });
  s.text(rnd.pick(['ミセ', 'ヤタイ', 'バー']), W - q(16), q(12), { font: FONT_TINY, align: 'center', mat: { c: R[0], atop: true } });
  edges(s);
  return b.done({ maxLevel: 3 });
}

/** Every generator by name (for the contact sheet and the placement tables). */
export const STREET_FLOOR = {
  bolardo: makeBolardo, cono: makeCono, valla: makeValla, bolsas: makeBolsas, cajas: makeCajas, palet: makePalet,
  contenedor: makeContenedor, moto: makeMoto, bici: makeBici, carro: makeCarro, senalCaida: makeSenalCaida,
  cablesSuelo: makeCablesSuelo, basura: makeBasura, farola: makeFarola, barandilla: makeBarandilla, maquina: makeMaquina,
  banco: makeBanco, maceta: makeMaceta, posteSenal: makePosteSenal, persona: makePersona, personaSentada: makePersonaSentada,
  gato: makeGato, perro: makePerro, cablesColgando: makeCablesColgando, marquesina: makeMarquesina,
};
