// AZAHAR life - the NEAR STREET: everything alive at the bottom of the frame and right in front of the lens.
//
//   animals      pigeons pecking in flocks that take off and come back, cats that stroll and sit, a dog walking
//                with its owner, rats dashing along the gutter, a pigeon and a cat out of focus in front of the lens
//   foreground   people passing in front of the camera (z -150 .. -190: big, lit apart, disc-blurred by the lens),
//                junk on the near pavement (bags, boxes, crates, a bin), litter blown along the ground, steam
//                drifting right past the lens (soft plumes)
//
//   installStreet(engine, info, opts, systems) -> { set(on), stats() }
// Uses the people system (systems.people) for the passers-by and the dog's owner. Deterministic: positions are
// pure functions of the scene time.

import { makeAnimalSheet } from '../art/people/animals.js';
import { makeRubbishPile, makeCrates, makeBin, makeDebris } from '../art/city/props.js';
import { makeCardboard } from '../world/clutter.js';
import { createPlacer } from '../world/atlas.js';
import { P as parallax } from '../world/layout.js';

const FUR = { cat: [[0.95, 0.6, 0.3], [0.3, 0.3, 0.32], [0.9, 0.9, 0.88], [0.6, 0.5, 0.42]], dog: [[0.7, 0.5, 0.3], [0.25, 0.22, 0.2], [0.85, 0.8, 0.7]],
  pigeon: [[0.75, 0.78, 0.85], [0.6, 0.62, 0.7], [0.85, 0.85, 0.9]], rat: [[0.5, 0.45, 0.42], [0.4, 0.37, 0.36]] };

const hashf = (n) => { let h = Math.imul(n | 0, 0x9E3779B1) >>> 0; h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D) >>> 0; h ^= h >>> 12; return (h >>> 8) / 16777216; };

export function installStreet(engine, info, opts = {}, systems = {}) {
  const scene = engine.scene;
  const sheet = makeAnimalSheet();
  const tex = scene._resolveTex(sheet.sd);
  const A = sheet.anims;
  const layers = {};
  const band = (name, z) => (layers[name] = layers[name] || scene.addLayer({ name, z, lit: true }));
  const updates = [];
  const plumes = [];
  let enabled = true;
  const sprite = (L, frame, tint, o = {}) => L.add(tex, { frame, scale: parallax(L.z) * (o.scale || 1), tint, dz: o.dz || 0 });

  // ---- pigeons: flocks on the sidewalk that peck, shuffle, take off together and land again
  const side = band('ani_side', -12);
  const flock = (X0, n, seed, L = side) => {
    const p = parallax(L.z);
    const birds = [];
    for (let i = 0; i < n; i++) birds.push({ s: sprite(L, A.pigeon.walk[0], FUR.pigeon[i % 3], { dz: -i * 0.6 }), dx: (hashf(seed + i) - 0.5) * 60, ph: hashf(seed * 7 + i) * 10, dir: hashf(seed + 31 * i) < 0.5 ? -1 : 1 });
    const period = 16 + hashf(seed) * 6;
    updates.push((t) => {
      const c = ((t + seed) % period) / period;                       // 0 .. 0.72 on the ground, then away and back
      for (const b of birds) {
        let X = X0 + b.dx, Y = 0, fr, flip = b.dir < 0;
        if (c < 0.72) {
          const k = Math.floor(t * 2.2 + b.ph);
          const peck = (k % 5) < 2;
          X += Math.sin(t * 0.4 + b.ph) * 8;
          flip = Math.cos(t * 0.4 + b.ph) * b.dir < 0;
          fr = peck ? A.pigeon.peck[k & 1] : A.pigeon.walk[k & 1];
        } else {
          const u = (c - 0.72) / 0.28;                                 // up and away, then glide back down
          const away = Math.sin(u * Math.PI);
          X += b.dir * away * 420; Y = away * 260 + Math.sin(u * 30 + b.ph) * 2;
          fr = A.pigeon.fly[Math.floor(t * 12 + b.ph) & 1];
          flip = b.dir < 0 ? u < 0.5 : u >= 0.5;
        }
        b.s.frame = fr; b.s.x = X * p; b.s.y = Y * p; b.s.flipX = flip;
      }
    });
  };
  flock(330, 6, 3);
  flock(880, 5, 11);
  flock(1420, 7, 23);

  // ---- cats: stroll a little way, sit for a while, stroll on
  const cat = (X0, range, seed, L = side) => {
    const p = parallax(L.z), s = sprite(L, A.cat.walk[0], FUR.cat[seed % 4]);
    updates.push((t) => {
      const per = 18, c = ((t + seed * 3) % per) / per;
      const walk = c < 0.45;
      const k = walk ? c / 0.45 : 1;
      const dir = Math.floor((t + seed * 3) / per) % 2 ? -1 : 1;
      const X = X0 + (dir > 0 ? k : 1 - k) * range;
      s.frame = walk ? A.cat.walk[Math.floor(t * 7) & 3] : A.cat.sit[Math.floor(t * 0.7) & 1];
      s.x = X * p; s.flipX = dir < 0;
    });
  };
  cat(600, 120, 1);
  cat(1180, 90, 2);

  // ---- rats along the gutter: dash, freeze, dash
  const kerbL = band('ani_kerb', -19);
  [[200, 5], [980, 9]].forEach(([X0, seed]) => {
    const p = parallax(kerbL.z), s = sprite(kerbL, A.rat.run[0], FUR.rat[seed % 2]);
    updates.push((t) => {
      const per = 7, c = ((t + seed) % per) / per;
      const dir = Math.floor((t + seed) / per) % 2 ? -1 : 1;
      const prog = c < 0.25 ? c / 0.25 * 0.5 : c < 0.45 ? 0.5 : c < 0.7 ? 0.5 + (c - 0.45) / 0.25 * 0.5 : 1;
      const X = X0 + (dir > 0 ? prog : 1 - prog) * 260;
      const moving = (c < 0.25) || (c > 0.45 && c < 0.7);
      s.frame = A.rat.run[moving ? Math.floor(t * 16) & 1 : 0];
      s.x = X * p; s.flipX = dir < 0;
      s.visible = enabled && c < 0.85;                                  // gone into the drain for a moment
    });
  });

  // ---- a dog walking with its owner (a walker of the people system on the sidewalk band)
  const ppl = systems.people;
  if (ppl) {
    const front = ppl.layers.ppl_front;
    if (front) {
      const owner = ppl.addPerson({ layer: front, X: 500, mode: 'walk', dir: 1, speed: 36, dz0: -3.3, outfit: 4 });
      owner.nextStop = 1e9;
      const dogL = band('ani_dog', -10);
      const p = parallax(dogL.z), s = sprite(dogL, A.dog.walk[0], FUR.dog[0]);
      updates.push((t) => {
        const X = owner.X + owner.dir * 26;          // a short lead (people of ~57 px, the dog ~34)
        s.frame = A.dog.walk[Math.floor(owner.dist / 9) & 3];
        s.x = X * p; s.flipX = owner.dir < 0;
      });
    }
    // ---- people passing right in front of the lens (blurred by the lens: foreground layers)
    const fgA = band('ppl_fg1', -150), fgB = band('ppl_fg2', -195);
    for (let i = 0; i < 4; i++) ppl.addPerson({ layer: i % 2 ? fgB : fgA, X: -300 + i * 620, dir: i % 2 ? -1 : 1, speed: 48 + i * 6, dz0: -i * 1.7, umbrella: i % 2 === 0, x0: -700, x1: 2300 });
  }

  // ---- out of focus, right in front of the lens: a pigeon and a sitting cat on the near strip
  const nearL = band('ani_fg', -170);
  flock(760, 2, 41, nearL);
  {
    const p = parallax(nearL.z), s = sprite(nearL, A.cat.sit[0], FUR.cat[1]);
    s.x = 1180 * p; s.y = -6 * p; s.flipX = true;
    updates.push((t) => { s.frame = A.cat.sit[Math.floor(t * 0.5) & 1]; });
  }

  // ---- litter blown along the ground
  const litter = [];
  for (let i = 0; i < 6; i++) {
    const L = i < 4 ? side : nearL, p = parallax(L.z);
    const s = sprite(L, A.litter[i % 3], [0.9, 0.88, 0.82]);
    litter.push(s);
    const seed = 70 + i, sp = 26 + hashf(seed) * 30;
    updates.push((t) => {
      const gust = 0.5 + 0.5 * Math.sin(t * 0.37 + seed);
      const X = -400 + ((t * sp * (0.6 + gust) + hashf(seed) * 2400) % 2600);
      const hop = Math.max(0, Math.sin(t * 3.1 + seed)) * 6 * gust;
      s.x = X * p; s.y = ((L === nearL ? -6 : 0) + hop) * p; s.rot = t * (1.5 + gust * 3) * (i % 2 ? 1 : -1);
    });
  }

  // ---- the near pavement right in front of the lens (z -190, between the market's foreground layers): rubbish
  //      bags, boxes, crates, a bin, broken things - big, dark and out of focus, framing the bottom of the low shots.
  //      One atlas: one draw call.
  {
    const pave = band('life_pave', -190), pP = parallax(pave.z), A = createPlacer();
    const junk = [[makeRubbishPile(91, { w: 70 }), 60], [makeCardboard(92, { w: 56 }), 300], [makeCrates(93, { w: 40 }), 640],
      [makeRubbishPile(94, { w: 60 }), 900], [makeBin(95, { kind: 'wheelie' }), 1240], [makeDebris(96, { w: 80 }), 1500], [makeCardboard(97, { w: 48 }), 1780],
      [makeRubbishPile(98, { w: 54 }), 2050]];
    for (const [piece, X] of junk) A.place(pave, piece, X * pP, -4 * pP, { lights: false, scale: pP * 0.6, tint: [0.85, 0.85, 0.92] });
    A.commit();
  }

  // ---- steam drifting right past the lens (soft, out-of-focus plumes, blown sideways)
  [[420, -205, 0.9], [1150, -240, 1.0], [-50, -225, 0.8], [780, -215, 0.85]].forEach(([x, z, k]) =>
    plumes.push(scene.addPlume({ x, y: -6, z, h: 220 * k, w: 70 * k, spread: 2.2, wind: 0.9, rise: 10, density: 0.22, kind: 'steam',
      color: [0.75, 0.8, 0.88], sheets: 1, soft: 1 })));

  let cpuMs = 0;
  scene.onUpdate((t) => {
    t = Math.max(0, t);
    if (!enabled) return;
    const c0 = performance.now();
    for (const u of updates) u(t);
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  });
  function set(on) {
    enabled = on;
    for (const k in layers) layers[k].visible = on;
    for (const p of plumes) p.enabled = on;
  }
  return { set, layers, stats: () => ({ layers: Object.keys(layers).length, plumes: plumes.length, cpuMs: +cpuMs.toFixed(3) }) };
}
