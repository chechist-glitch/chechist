// AZAHAR life - the PEOPLE of the street: crowds in several depth bands, stall keepers behind their counters,
// customers eating, people talking, smoking, on the phone, sitting, walking under (LED) umbrellas.
//
//   installPeople(engine, info, opts) -> { people, set(on), stats(), addPerson(o), populateRoom(room, slot) }
//
// One atlas (src/art/people/generator.js) for everybody. Every band is its own layer, so a band is ONE batch of
// instances (one draw call in the G-buffer); a person is a small stack of flat sprites (skin, legs, shirt, coat,
// hair, accessories), each with its own tint, a fraction of a world px apart (lonchas). The far bands use the
// half-resolution colour silhouettes of the atlas (one sprite per person, LOD).
// Deterministic: a fixed seed, positions are pure functions of the scene time.

import { makePeopleAtlas, POSES, OUTFITS, HAIR } from '../art/people/generator.js';
import { P as parallax } from '../world/layout.js';
import { scanMarket } from './scan.js';
import { readWeather } from './weather.js';

const SKIN = [[1.0, 0.86, 0.75], [0.93, 0.74, 0.6], [0.8, 0.6, 0.45], [0.62, 0.43, 0.31], [0.45, 0.31, 0.22], [0.98, 0.8, 0.7]];
const HAIRC = [[0.22, 0.16, 0.13], [0.12, 0.1, 0.1], [0.45, 0.3, 0.18], [0.75, 0.62, 0.42], [0.8, 0.8, 0.82], [0.9, 0.25, 0.55], [0.3, 0.75, 0.8], [0.55, 0.12, 0.1]];
const DARK = [[0.22, 0.23, 0.28], [0.15, 0.15, 0.18], [0.3, 0.27, 0.25], [0.2, 0.24, 0.3], [0.32, 0.32, 0.36], [0.25, 0.2, 0.18]];
const BRIGHT = [[0.75, 0.18, 0.2], [0.2, 0.55, 0.6], [0.85, 0.7, 0.2], [0.55, 0.25, 0.6], [0.85, 0.85, 0.88], [0.25, 0.4, 0.75], [0.9, 0.45, 0.15], [0.35, 0.6, 0.3]];
const HAIR_W = { short: 4, long: 2, bun: 2, crest: 1, bob: 2, cap: 2, beanie: 2, shaved: 2 };

function makeRng(seed) {
  let a = seed | 0;
  const r = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.pick = (arr) => arr[Math.floor(r() * arr.length) % arr.length];
  r.range = (a0, a1) => a0 + (a1 - a0) * r();
  return r;
}
const weighted = (rnd, w) => { let s = 0; for (const k in w) s += w[k]; let x = rnd() * s; for (const k in w) { x -= w[k]; if (x <= 0) return k; } return Object.keys(w)[0]; };

/**
 * @param {Object} engine
 * @param {Object} info   from buildMarket
 * @param {Object} [opts] { density: 1 = default crowd, seed }
 */
export function installPeople(engine, info, opts = {}) {
  const scene = engine.scene;
  const t0 = performance.now();
  const atlas = makePeopleAtlas();
  const sd = atlas.sd;
  // counter cuts of the front-view poses (stall keepers), made before the texture is uploaded
  // (37 = the counter carts of the market's stalls, 46 = a bar / shop counter of the interiors kit)
  const CUTS = [37, 46];
  const cutTab = new Map();
  const SIZES = atlas.SIZES;
  for (const cut of CUTS) SIZES.forEach((S, sz) => OUTFITS.forEach((O, oi) => {
    if (S.outfits && !S.outfits.includes(oi)) return;
    for (const pose of ['cook', 'serve', 'idleF']) for (let f = 0; f < POSES[pose].n; f++) for (const m of [1, 2, 3, 4]) {
      cutTab.set(`${cut}|${sz}|${oi}|${m}|${pose}|${f}`, atlas.cutFrame(atlas.frame(oi, m, pose, f, sz), cut));
    }
  }));
  const frameOf = (per, m, pose, f) => (per.cut ? cutTab.get(`${per.cut}|${per.size}|${per.outfit}|${m}|${pose}|${f}`) ?? -1 : atlas.frame(per.outfit, m, pose, f, per.size));
  const tex = scene._resolveTex(sd);
  const genMs = performance.now() - t0;
  const rnd = makeRng(opts.seed || 1717);
  const density = opts.density === undefined ? 1 : opts.density;
  const people = [];
  const layers = {};
  const band = (name, z) => (layers[name] = layers[name] || scene.addLayer({ name, z, lit: true }));
  let cpuMs = 0;

  // ------------------------------------------------------------------------------------------- a person
  /**
   * @param {Object} o  layer, X (world), dz0, mode 'walk' | 'idle' | 'talk' | 'phone' | 'smoke' | 'eat' | 'sit' |
   *                    'cook' | 'serve' | 'idleF', dir (+1 right / -1 left), speed (px/s for a 74 px person: it goes
   *                    with the height), x0 / x1 (walk range), umbrella, lod, size (index of atlas.SIZES; default:
   *                    one in 14 a child, the adults spread over the three heights)
   * Every person is drawn at its NATIVE size (atlas.SIZES: 53, 57, 61 px adults, 42 px children): the sprites are
   * never scaled beyond the depth of their layer.
   */
  function addPerson(o) {
    const layer = o.layer, p = parallax(layer.z);
    const r = makeRng(o.seed || Math.floor(rnd() * 1e9));
    const kidRoll = r(), hRoll = r();
    const size = o.size !== undefined ? o.size : kidRoll < 0.07 ? 3 : hRoll < 0.3 ? 0 : hRoll < 0.7 ? 1 : 2;
    const SZ = SIZES[size], kid = !!SZ.kid, k = SZ.h / 74;
    let outfit = o.outfit === undefined ? (SZ.outfits ? r.pick(SZ.outfits) : Math.floor(r() * OUTFITS.length)) : o.outfit;
    if (SZ.outfits && !SZ.outfits.includes(outfit)) outfit = SZ.outfits[outfit % SZ.outfits.length];
    const O = OUTFITS[outfit];
    const per = {
      layer, X: o.X, dir: o.dir || (r() < 0.5 ? -1 : 1), speed: (o.speed || r.range(34, 52) * (kid ? 0.85 : 1)) * k,
      mode: o.mode || 'walk', x0: o.x0 === undefined ? -400 : o.x0, x1: o.x1 === undefined ? 2000 : o.x1,
      dist: r() * 400, phase: r() * 10, rate: r.range(0.8, 1.3), k, size, p, outfit, parts: [], lod: !!o.lod, umbrella: false, hasUmb: !!o.umbrella, umbAt: o.umbrella === true ? 0.02 : 0.04 + r() * 0.4, breathT: r() * 4,
      pause: 0, nextStop: r.range(6, 30), seedR: r, smokeT: r() * 3, Y: o.Y || 0, cut: o.cut === true ? 37 : (o.cut || 0),
      bounce: !!o.bounce,
    };
    const dz0 = o.dz0 || 0;
    if (per.lod) {
      const v = Math.floor(r() * 8);
      per.lodV = v;
      per.parts.push(layer.add(tex, { x: 0, y: 0, dz: dz0, scale: p * 2, tint: [0.9, 0.9, 0.95] }));
    } else {
      const skin = r.pick(SKIN), coat = r() < 0.3 ? r.pick(BRIGHT) : r.pick(DARK);
      const upper = r() < 0.45 ? r.pick(BRIGHT) : r.pick(DARK), lower = r() < 0.2 ? r.pick(BRIGHT) : r.pick(DARK);
      const add = (kind, tint, dz, extra = {}) => { const sp = layer.add(tex, { x: 0, y: 0, dz: dz0 + dz, scale: p, tint, ...extra }); sp._k = kind; per.parts.push(sp); return sp; };
      per.skin = add('skin', skin, 0);
      per.lower = add('lower', lower, -0.3);
      per.upper = add('upper', upper, -0.6);
      if (O.outer) per.outer = add('outer', coat, -0.9);
      if (O.upper !== 'hoodie' && !(kid && r() < 0.3)) {
        const style = o.hair || weighted(r, HAIR_W);
        per.hairF = { side: atlas.hair(style, 'side', size), front: atlas.hair(style, 'front', size) };
        per.hair = add('hair', r() < 0.12 ? r.pick(BRIGHT) : r.pick(HAIRC), -1.2);
      }
      // cyberpunk extras: a visor or an implant, a bag or a pack with LEDs, a phone, an umbrella
      if (r() < 0.12) per.visor = add('acc', [1, 1, 1], -1.4, { frame: atlas.acc(r() < 0.6 ? 'visorCyan' : 'visorRed'), emissive: 0.8 });
      else if (r() < 0.12) per.implant = add('acc', [1, 1, 1], -1.4, { frame: atlas.acc('implant'), emissive: 0.7 });
      if (r() < 0.25) per.bag = add('acc', r.pick(DARK).map((c) => c * 1.4), -1.0, { frame: atlas.acc(r() < 0.5 ? 'bag' : (r() < 0.5 ? 'backpack' : 'pack'), size), emissive: 0.6 });
      if (per.hasUmb) {
        const led = r();
        per.umb = add('acc', r.pick(DARK).map((c) => c * 1.3), -1.6, { frame: atlas.acc(led < 0.35 ? 'umbPlain' : led < 0.6 ? 'umbCyan' : led < 0.8 ? 'umbMagenta' : 'umbAmber', size), emissive: 0.9 });
      }
      if (per.mode === 'phone') per.phone = add('acc', [1, 1, 1], -1.5, { frame: atlas.acc('phone'), emissive: 0.55 });
      if (per.mode === 'smoke') per.ember = add('acc', [1, 1, 1], -1.5, { frame: atlas.acc('ember'), emissive: 1.2 });
      if (per.mode === 'eat') per.bowl = add('acc', [0.9, 0.85, 0.8], -1.5, { frame: atlas.acc('bowl') });
    }
    people.push(per);
    place(per, 0);
    return per;
  }

  const posePos = { side: true };
  /** Pose and frame of a person at time t (pure). */
  function poseOf(per, t) {
    t = Math.max(0, t);         // the first frame of a real GPU can come a hair BEFORE t = 0 (rAF time stamp)
    const m = per.mode;
    if (m === 'walk') return per.pause > 0 ? [per.umbrella ? 'umbIdle' : 'idle', Math.floor(t * 0.8 + per.phase) & 1]
      : [per.umbrella ? 'umb' : 'walk', Math.floor(per.dist / (58 * per.k) * 8) & 7];
    const rate = per.rate;
    switch (m) {
      case 'talk': return ['talk', Math.floor(t * 2.6 * rate + per.phase) % 4];
      case 'smoke': { const c = (t * 0.33 * rate + per.phase) % 1; return ['smoke', c < 0.5 ? 0 : c < 0.62 ? 1 : c < 0.8 ? 2 : 3]; }
      case 'eat': return ['eat', ((t * 0.7 * rate + per.phase) % 1) < 0.35 ? 1 : 0];
      case 'phone': return ['phone', ((t * 0.4 + per.phase) % 1) < 0.15 ? 1 : 0];
      case 'sit': return ['sit', Math.floor(t * 0.5 + per.phase) & 1];
      case 'cook': return ['cook', Math.floor(t * 3.2 * rate + per.phase) % 4];
      case 'serve': return ['serve', ((t * 0.3 + per.phase) % 1) < 0.3 ? 1 : 0];
      case 'idleF': return ['idleF', Math.floor(t * 0.6 + per.phase) & 1];
      case 'play': return ['phone', ((t * 1.7 + per.phase) % 1) < 0.5 ? 1 : 0];
      case 'umbIdle': return [per.umbrella ? 'umbIdle' : 'idle', Math.floor(t * 0.6 + per.phase) & 1];
      default: return ['idle', Math.floor(t * 0.6 + per.phase) & 1];
    }
  }

  function place(per, t) {
    if (per.hidden) { for (const sp of per.parts) sp.visible = false; return; }
    const [pose, f] = poseOf(per, t);
    const p = per.p, sc = p, flip = per.dir < 0;
    const x = per.X * p, y = per.Y * p;
    if (per.lod) {
      const lp = pose === 'umb' || pose === 'walk' ? pose : 'idle';
      const sp = per.parts[0];
      sp.frame = atlas.lod(per.lodV, lp === 'umb' && per.lodV >= 8 ? 'walk' : lp, lp === 'idle' ? f & 1 : f);
      if (sp.frame < 0) sp.frame = atlas.lod(per.lodV, 'idle', 0);
      sp.x = x; sp.y = y; sp.flipX = flip;
      return;
    }
    const an = atlas.anchor(per.outfit, pose, f, per.size);
    if (!an) return;
    const view = POSES[pose].view;
    const fl = flip && view === 'side';
    const setPart = (sp, frame) => {
      if (!sp) return;
      sp.visible = frame >= 0;
      if (frame >= 0) sp.frame = frame;
      sp.x = x; sp.y = y; sp.flipX = fl;
    };
    setPart(per.skin, frameOf(per, 1, pose, f));
    setPart(per.lower, frameOf(per, 2, pose, f));
    setPart(per.upper, frameOf(per, 3, pose, f));
    setPart(per.outer, frameOf(per, 4, pose, f));
    const at = (sp, q, frame) => {
      if (!sp) return;
      sp.visible = true;
      if (frame !== undefined) sp.frame = frame;
      sp.x = x + (fl ? -q[0] : q[0]) * sc; sp.y = y + q[1] * sc; sp.flipX = fl;
    };
    per.headW = [(x + (fl ? -1 : 1) * (an.head[0] + (view === 'side' ? 4.5 : 0)) * sc) / p, (y + (an.head[1] - 3) * sc) / p, per.layer.z + (per.parts[0].dz || 0) - 2];
    if (per.hair) { at(per.hair, an.head, per.hairF[view]); per.hair.rot = view === 'side' ? (fl ? an.tilt : -an.tilt) * 0.9 : 0; }
    if (per.visor) { at(per.visor, an.eye); per.visor.visible = view === 'side'; }
    if (per.implant) { at(per.implant, [an.head[0] - 1.2, an.head[1] + 0.4]); per.implant.visible = view === 'side'; }
    if (per.bag) { at(per.bag, pose === 'sit' ? [an.hip[0] - 1, an.hip[1] + 2] : an.back); per.bag.visible = view === 'side'; }
    if (per.umb) { at(per.umb, an.handN); per.umb.visible = pose === 'umb' || pose === 'umbIdle'; }
    if (per.phone) at(per.phone, an.handN);
    if (per.ember) at(per.ember, an.handN);
    if (per.bowl) at(per.bowl, an.handF);
    // a puff of smoke when the cigarette leaves the mouth
    if (per.ember && pose === 'smoke' && f === 3 && t - per.smokeT > 1.5) {
      per.smokeT = t;
      const wx = (per.ember.x) / p, wy = (per.ember.y) / p + 2;
      for (let k = 0; k < 3; k++) {
        scene.spawn({ x: wx + (fl ? -3 : 3), y: wy + k, z: per.layer.z + (per.parts[0].dz || 0) - 2, vx: (fl ? -6 : 6) + k * 2, vy: 7 + k * 2,
          life: 2.6 + k * 0.4, size: [2, 12 + k * 3], color: [0.75, 0.76, 0.8], alpha: [0.28, 0], shape: 'soft', lit: true, blend: 'alpha', drag: 0.6, turbulence: 4 });
      }
    }
  }

  function update(t, dt) {
    const c0 = performance.now();
    const W = readWeather(engine);
    for (const per of people) {
      // the weather (Clima): umbrellas open when it rains enough for this person; breath in the cold
      per.umbrella = per.hasUmb && W.rain > per.umbAt;
      if (W.cold > 0.3 && !per.lod && per.layer.z < 30 && t - per.breathT > 2.6 + per.rate * 1.5) {
        per.breathT = t;
        const head = per.headW;
        if (head) scene.spawn({ x: head[0], y: head[1], z: head[2], vx: (per.dir || 1) * (6 + 4 * per.rate), vy: 3, life: 1.3 + W.cold, size: [1.2, 5 + 4 * W.cold],
          color: [0.85, 0.88, 0.92], alpha: [0.22 * W.cold + 0.06, 0], shape: 'soft', lit: true, blend: 'alpha', drag: 1.2, turbulence: 3 });
      }
      if (per.mode === 'walk') {
        if (per.pause > 0) { per.pause -= dt; if (per.pause <= 0) per.nextStop = per.seedR.range(10, 35); }
        else {
          per.X += per.dir * per.speed * dt;
          per.dist += per.speed * dt;
          per.nextStop -= dt;
          if (per.nextStop <= 0 && !per.lod) per.pause = per.seedR.range(1.5, 5);
          if (per.bounce) {                           // inside a room: turn round at the walls
            if (per.X > per.x1) { per.X = per.x1; per.dir = -1; } else if (per.X < per.x0) { per.X = per.x0; per.dir = 1; }
          } else if (per.X > per.x1) per.X -= per.x1 - per.x0;
          else if (per.X < per.x0) per.X += per.x1 - per.x0;
        }
      }
      place(per, t);
    }
    cpuMs = cpuMs * 0.9 + (performance.now() - c0) * 0.1;
  }
  scene.onUpdate((t, dt) => { if (enabled) update(Math.max(0, t), dt); });

  // ------------------------------------------------------------------------------------------- the street
  const N = (n) => Math.round(n * density);
  if (opts.street !== false) buildStreet();
  function buildStreet() {
  // facade side, behind the stalls (z 9): walkers and people at the shop doors
  const back = band('ppl_back', 9);
  for (let i = 0; i < N(26); i++) addPerson({ layer: back, X: -300 + rnd() * 2200, dz0: -(i % 7) * 1.7, umbrella: rnd() < 0.4 });
  // at the shop doors (info.shops of the street): someone on the phone, smoking, a pair talking; a doorman at the club
  const DOOR = ['phone', 'smoke', 'talk', 'idle', 'phone', 'talk', 'smoke', 'idle'];
  ((info && info.shops) || []).forEach((sh, i) => {
    const dx = sh.doorX + (sh.doorW || 36) * (i % 2 ? 1.3 : -0.3);
    if (sh.kind === 'club') { addPerson({ layer: back, X: sh.doorX + (sh.doorW || 36) + 8, mode: 'idleF', outfit: 5, dz0: -2 }); return; }
    if (i % 3 === 2) return;
    const mode = DOOR[i % DOOR.length];
    addPerson({ layer: back, X: dx, mode, dir: i % 2 ? -1 : 1, dz0: -2 - (i % 4) * 1.6 });
    if (mode === 'talk') addPerson({ layer: back, X: dx + (i % 2 ? -18 : 18), mode: 'talk', dir: i % 2 ? 1 : -1, dz0: -2.8 - (i % 4) * 1.6 });
  });
  // stall keepers behind the counters (front view) and their customers
  const staff = band('ppl_stalls', -4);
  // the stalls are read back from the scene (scan.js); each already has a vendor painted in its middle third, so
  // the keepers stand at the sides, cut at the counter
  const M = scanMarket(scene);
  M.stalls.forEach(({ X, w, kind }, i) => {
    const side = i % 2 ? 1 : -1, mode = kind === 'fruit' ? 'serve' : 'cook';
    addPerson({ layer: staff, X: X + side * w * 0.36, mode, dz0: -i * 1.7, outfit: [0, 1, 6, 7, 2, 3][i % 6], cut: true });
    if (i % 2 === 0) addPerson({ layer: staff, X: X - side * w * 0.38, mode: 'idleF', dz0: -i * 1.7 - 0.8, outfit: [8, 10][(i / 2) % 2], cut: true });
  });
  // the sidewalk in front of the stalls (z -9): the main crowd, customers, groups
  const front = band('ppl_front', -9);
  for (let i = 0; i < N(34); i++) addPerson({ layer: front, X: -300 + rnd() * 2200, dz0: -(i % 9) * 1.7, umbrella: rnd() < 0.6 });
  const groups = [];
  M.stalls.forEach(({ X, kind }, i) => {
    if (kind !== 'fruit') groups.push([X - 22, 'eat', 1], [X + 26, 'eat', -1]);
    else groups.push([X + 10, 'phone', 1]);
    groups.push([X + 120 + i * 7, i % 2 ? 'smoke' : 'talk', -1], [X + 142 + i * 7, 'talk', 1]);
  });
  groups.push([880, 'umbIdle', 1], [1460, 'phone', -1], [300, 'talk', 1], [322, 'talk', -1]);
  groups.forEach(([X, mode, dir], i) => addPerson({ layer: front, X, mode, dir, dz0: -1 - (i % 6) * 1.7, umbrella: mode === 'umbIdle' }));
  // sitting at the stools
  const seats = band('ppl_seats', -2);
  M.stools.forEach((X, k) => [[-12, 1], [12, -1]].forEach(([dx, dir], j) => addPerson({ layer: seats, X: X + dx, mode: 'sit', dir, dz0: -(k * 2 + j) * 1.7 })));
  // the road edge (z -56): a few crossing under umbrellas
  const road = band('ppl_road', -56);
  for (let i = 0; i < N(5); i++) addPerson({ layer: road, X: -300 + rnd() * 2200, dz0: -i * 1.7, umbrella: true, speed: 55 });
  // far: the alley and the sidewalk of the second row, as silhouettes
  const alley = info && info.anchors && info.anchors.alley;
  if (alley) {
    const far = band('ppl_alley', 200);
    for (let i = 0; i < N(4); i++) addPerson({ layer: far, X: alley[0] + (rnd() - 0.5) * 30, mode: i < 2 ? 'idle' : 'walk', lod: true, dz0: -i * 1.7, x0: alley[0] - 25, x1: alley[0] + 25, speed: 18 });
  }
  const row2 = band('ppl_row2', 322);
  for (let i = 0; i < N(24); i++) addPerson({ layer: row2, X: -400 + rnd() * 2400, lod: true, dz0: -(i % 6) * 1.7, mode: rnd() < 0.2 ? 'idle' : 'walk' });
  }

  // ------------------------------------------------------------------------------------------- rooms
  /**
   * People inside a shop room of the interiors kit (makeRoom of src/art/city/interiors.js): one person per
   * room.spots entry ({ x, y, zRel, pose }), or a few along room.walk when the room declares no spots.
   * placeRoom() puts the cards of the room on the FACADE layer at dz = zRel (the engine paints far to near with no
   * depth test), so the people must go on that same layer, at their own dz between the cards: pass it as
   * opts.layer. Without it each depth gets a layer of its own (fine for rooms drawn on their own layers).
   * Poses of the contract (Spanish) and of the generator are both understood.
   * @param {Object} room  @param {{layer?: Object, seed?: number}} [opts]
   */
  const ROOM_POSE = {
    'sentado': 'sit', 'tumbado': 'sit', 'de pie': 'idle', 'detrás del mostrador': 'serve', 'jugando': 'play', 'portero': 'idleF',
    'bajando': 'idle', 'cajera': 'serve', 'hablando': 'talk', 'comiendo': 'eat', 'cocinando': 'cook', 'fumando': 'smoke', 'móvil': 'phone',
    stand: 'idle', idle: 'idle', sit: 'sit', serve: 'serve', cook: 'cook', talk: 'talk', phone: 'phone', eat: 'eat', front: 'idleF', play: 'play', smoke: 'smoke', walk: 'walk', 'andando': 'walk',
  };
  const BEHIND = new Set(['serve', 'cook']);
  function populateRoom(room, o = {}) {
    const FAC = 38.4;
    const spots = room.spots && room.spots.length ? room.spots
      : (room.walk ? [0.25, 0.6, 0.8].map((k) => ({ x: room.walk.x0 + (room.walk.x1 - room.walk.x0) * k, zRel: room.walk.zRel, pose: 'idle' })) : []);
    const made = [];
    spots.forEach((sp, i) => {
      const ps = String(sp.pose || '').toLowerCase();
      const mode = ROOM_POSE[ps] || (/sentad|tumbad/.test(ps) ? 'sit' : /cocin/.test(ps) ? 'cook'
        : /camarer|mostrador|cajer|dependient|farmac|recepcion/.test(ps) ? 'serve' : /jug/.test(ps) ? 'play'
        : /portero|esper|trabaj|encargad/.test(ps) ? 'idleF' : /habl/.test(ps) ? 'talk' : /comprand/.test(ps) ? 'phone'
        : /comiend/.test(ps) ? 'eat' : 'idle');
      const zRel = sp.zRel || 40;
      let L, dz0;
      if (o.layer) { L = o.layer; dz0 = zRel - (L.z - FAC) - 1.5 - (i % 3) * 0.2; }
      else { L = band('ppl_room_' + Math.round(FAC + zRel), FAC + zRel); dz0 = -i * 1.7; }
      made.push(addPerson({ layer: L, X: sp.x, Y: sp.y || 0, mode, dir: sp.dir || (i % 2 ? -1 : 1), dz0, cut: BEHIND.has(mode) ? (o.cut === undefined ? 46 : o.cut) : 0, seed: (o.seed || 1) * 7919 + i * 104729,
        x0: sp.x0 !== undefined ? sp.x0 : sp.x - 30, x1: sp.x1 !== undefined ? sp.x1 : sp.x + 30, bounce: mode === 'walk', speed: sp.speed || (mode === 'walk' ? 22 : undefined) }));
    });
    return made;
  }

  let enabled = true;
  function set(on) {
    enabled = on;
    for (const k in layers) layers[k].visible = on;
    // people on layers of others (in the rooms, on the facade): their own sprites
    for (const per of people) if (layers[per.layer.name] !== per.layer) for (const sp of per.parts) sp.visible = on;
  }
  return {
    people, atlas, layers, addPerson, populateRoom, set,
    stats: () => ({ people: people.length, sprites: people.reduce((a, q) => a + q.parts.length, 0), layers: Object.keys(layers).length,
      atlas: atlas.size.join('x'), frames: sd.frames.length, genMs: +genMs.toFixed(1), cpuMs: +cpuMs.toFixed(3) }),
  };
}
