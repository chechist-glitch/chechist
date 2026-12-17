// AZAHAR life - read the market back from the scene instead of copying its positions: the food stalls (their
// body slab, about 98 texels tall, with a counter slab ~48 tall a few px in front at the same X), their kind
// (the grill smokes, the noodle stall steams), and the stool sets (low slabs ~24 tall on the market plane).
//
//   scanMarket(scene) -> { stalls: [{ X, w, h (top of the canopy), kind }], stools: [X] }      world px (the play layer is at z 0)

const FALLBACK = { stalls: [{ X: 110, w: 112, h: 112, kind: 'noodles' }, { X: 430, w: 112, h: 112, kind: 'grill' }, { X: 690, w: 116, h: 112, kind: 'fruit' }], stools: [548] };

export function scanMarket(scene) {
  const play = scene.layer && scene.layer('play');
  if (!play) return FALLBACK;
  const p = 384 / (384 + play.z);
  const fr = (s) => s.tex._frames[Math.max(0, Math.min(s.tex._frames.length - 1, s.frame | 0))];
  const all = play.sprites.filter((s) => !s._dead).map((s) => ({ s, f: fr(s), X: s.x / p }));
  const stalls = [], stools = [];
  for (const a of all) {
    if (a.f.h >= 90 && a.f.h <= 120 && a.f.w >= 70 && a.f.w <= 150 && Math.abs(a.s.dz) < 1) {
      const counter = all.find((b) => b !== a && Math.abs(b.X - a.X) < 8 && b.f.h >= 40 && b.f.h <= 56 && b.s.dz < 0);
      if (!counter) continue;
      stalls.push({ X: a.X, w: a.f.w + 12, h: a.f.h, kind: 'fruit' });
    } else if (a.f.h <= 30 && a.f.w >= 50 && Math.abs(a.s.dz) < 1) stools.push(a.X);
  }
  for (const st of stalls) {
    for (const e of scene.emitters) {
      if (e.shape !== 'soft' || Math.abs(e.x - st.X) > st.w / 2 || Math.abs(e.z) > 40) continue;
      st.kind = e.color[0] < 0.7 ? 'grill' : 'noodles';
    }
  }
  stalls.sort((a, b) => a.X - b.X);
  return stalls.length ? { stalls, stools } : FALLBACK;
}
