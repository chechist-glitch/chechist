// AZAHAR audio - THE SHOPS: every shop of the street has its bed of sound and its radio (radio.js), in its place.
// From the street a shop is heard through its front (a low-pass: the club's kick thumps through the wall), louder at
// its door; going in, its sound opens up, moves to the ROOM bus (the room's own reverb, by its size) and the street
// is muffled behind (engine.updateSpace). Only the nearest MAX_BEDS shops have a voice.
//
//   const shops = new Shops(engine);  engine.addExtra(shops);
//   shops.setShops(slots)            // the slot records of CONTRATO.md (id, kind, x0, x1, doorX, doorW, roomH, size)
//   shops.inside = { id, k }         // the shop the player is in or going into, k 0..1 (set by bridge.js)

import { gain, biquadNode, panner, chain, toBuffer } from './graph.js';

const MAX_BEDS = 3;
/** what each kind of shop sounds like: radio style, radio level, beds (texture loops) and events */
const KINDS = {
  bar: { radio: 'jazz', rl: 0.5, loops: [['babble', 0.55]], grains: [['clinks', 0.9, 0.25]], wall: 600 },
  fideos: { radio: 'citypop', rl: 0.4, loops: [['sizzle', 0.55], ['steam', 0.25], ['babble', 0.25]], grains: [['clinks', 1.6, 0.18]], wall: 700 },
  recreativos: { radio: 'chip', rl: 0.5, loops: [['babble', 0.2]], beeps: 1.6, wall: 700 },
  salon: { radio: 'chip', rr: 0.94, rl: 0.4, loops: [['rattle', 0.45]], beeps: 1, coins: 0.5, wall: 650 },
  lavanderia: { radio: 'muzak', rl: 0.3, loops: [['tv', 0.25], ['drum', 0.6]], tumble: true, wall: 600 },
  club: { radio: 'techno', rl: 1.1, loops: [['babble', 0.3]], wall: 170, radius: 700 },
  super: { radio: 'muzak', rl: 0.35, loops: [['fridge', 0.4]], scan: 0.5, wall: 650 },
  kiosco: { radio: 'citypop', rr: 1.05, rl: 0.3, loops: [['tv', 0.3]], wall: 800 },
  taller: { radio: 'rock', rl: 0.35, loops: [['fridge', 0.2]], tools: 0.25, wall: 600 },
  capsulas: { radio: 'ambient', rl: 0.35, loops: [['fridge', 0.3]], wall: 600 },
  clinica: { radio: 'ambient', rl: 0.2, loops: [['fridge', 0.3]], monitor: 1, wall: 700 },
  farmacia: { radio: 'ambient', rl: 0.2, loops: [['fridge', 0.3]], scan: 0.2, wall: 700 },
};
/** size of the room -> engine.setRoom (0 small, 1 medium, 2 large) */
const SIZE = { kiosco: 0, pequeno: 0, mediano: 1, ancho: 2, doble: 2 };

export class Shops {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine) {
    this.e = engine;
    this.rng = engine.rng.fork('shops');
    this.list = [];
    this.beds = new Map();
    this.inside = null;
    this.radioBufs = new Map();
    this.lastPick = -1;
  }

  /** @param {Array} slots */
  setShops(slots) {
    this.list = slots.map((s) => ({ id: s.id, kind: s.kind, x: s.doorX !== undefined ? s.doorX + (s.doorW || 30) / 2 : (s.x0 + s.x1) / 2,
      x0: s.x0, x1: s.x1, size: s.size || (s.roomH > 120 ? 'doble' : 'mediano'), def: KINDS[s.kind] || KINDS.capsulas }));
  }

  /** the room size of a shop (0..2) */
  roomSize(id) {
    const s = this.list.find((q) => q.id === id);
    return s ? (SIZE[s.size] === undefined ? 1 : SIZE[s.size]) : 1;
  }

  radio(style) {
    let b = this.radioBufs.get(style);
    const r = this.e.assets.radios && this.e.assets.radios[style];
    if (!b && r) { b = toBuffer(this.e.ctx, [r.data], r.rate); this.radioBufs.set(style, b); }
    return b;
  }

  update(now) {
    const e = this.e, s = e.state;
    if (s.shops && s.shops !== this._src) { this._src = s.shops; this.setShops(s.shops); }
    this.inside = s.insideShop || null;
    if (this.inside && this.inside.id !== this._room) { this._room = this.inside.id; e.setRoom(this.roomSize(this.inside.id)); }
    if (!this.list.length) return;
    const inId = this.inside && this.inside.id, inK = this.inside ? this.inside.k : 0;
    // the nearest shops (and always the one the player is in) get a bed
    if (now - this.lastPick > 0.4) {
      this.lastPick = now;
      const near = this.list.map((q) => ({ q, d: q.id === inId ? -1 : Math.abs(q.x - s.listenerX) - Math.max(0, (q.def.radius || 480) - 480) }))
        .filter((c) => c.d < 620).sort((a, b) => a.d - b.d).slice(0, MAX_BEDS).map((c) => c.q);
      const want = new Set(near.map((q) => q.id));
      for (const [id, bed] of this.beds) if (!want.has(id)) { this.closeBed(bed, now); this.beds.delete(id); }
      for (const q of near) if (!this.beds.has(q.id)) this.beds.set(q.id, this.openBed(q, now + 0.02));
    }
    for (const [id, bed] of this.beds) {
      const q = bed.q, k = id === inId ? inK : 0, def = q.def;
      // from the street: by the distance to its door (y at the door's height, z at the shop front)
      const pl = e.place3(q.x, 30, 40, def.radius || 480, 40);
      const outside = pl.gain * (1 - 0.85 * (s.inside || 0) * (1 - k));
      const lvl = outside * (1 - k) + k;
      bed.g.gain.setTargetAtTime(lvl, now, 0.15);
      bed.pn.pan.setTargetAtTime(pl.pan * (1 - k), now, 0.15);
      // the front: muffled from the street, open inside
      bed.wall.frequency.setTargetAtTime(def.wall * Math.pow(18000 / def.wall, k), now, 0.2);
      bed.toStreet.gain.setTargetAtTime(1 - k, now, 0.15);
      bed.toRoom.gain.setTargetAtTime(k, now, 0.15);
    }
  }

  openBed(q, t) {
    const e = this.e, ctx = e.ctx, def = q.def, rng = this.rng.fork(q.id);
    const input = gain(ctx, 1);
    const wall = biquadNode(ctx, 'lowpass', def.wall, 0.7);
    const g = gain(ctx, 0), pn = panner(ctx, 0);
    const toStreet = gain(ctx, 1), toRoom = gain(ctx, 0), sw = gain(ctx, 0.2), rw = gain(ctx, 0.35);
    chain(input, wall, g, pn);
    chain(pn, toStreet, e.buses.ambience.dry);
    chain(toStreet, sw, e.buses.ambience.wet);
    chain(pn, toRoom, e.buses.roomAmb.dry);
    chain(toRoom, rw, e.buses.roomAmb.wet);
    const sources = [], nodes = [input, wall, g, pn, toStreet, toRoom, sw, rw], procs = [];
    // the radio, through a small speaker (the club: a big rig)
    const rb = this.radio(def.radio);
    if (rb) {
      const src = ctx.createBufferSource();
      src.buffer = rb;
      src.loop = true;
      e.rated(src.playbackRate, def.rr || 1);
      const club = q.kind === 'club';
      const hp = biquadNode(ctx, 'highpass', club ? 30 : 280, 0.7), pk = biquadNode(ctx, 'peaking', club ? 70 : 1800, 1, club ? 5 : 5), lp = biquadNode(ctx, 'lowpass', club ? 12000 : 4500, 0.7);
      const rg = gain(ctx, def.rl);
      chain(src, hp, pk, lp, rg, input);
      src.start(t, rng() * rb.duration);
      sources.push(src); nodes.push(hp, pk, lp, rg);
    }
    // texture loops
    for (const [name, lv] of def.loops || []) {
      let src;
      if (name === 'steam' || name === 'fridge' || name === 'drum') {
        src = ctx.createBufferSource();
        src.buffer = e.buf(name === 'drum' ? 'brown' : 'pink');
        src.loop = true;
        const f = name === 'steam' ? biquadNode(ctx, 'highpass', 3500, 0.7) : name === 'drum' ? biquadNode(ctx, 'lowpass', 140, 1) : biquadNode(ctx, 'bandpass', 120, 4);
        const lg = gain(ctx, lv);
        if (name === 'steam') e.mover(lg.gain, t, lv, lv * 0.2, lv, 1.5, 4, rng.fork('steam'));
        chain(src, f, lg, input);
        nodes.push(f, lg);
        if (name === 'fridge') {
          const hum = ctx.createOscillator();
          hum.setPeriodicWave(e.wave('hum'));
          hum.frequency.value = 49;
          const hg = gain(ctx, lv * 0.15);
          chain(hum, hg, input);
          hum.start(t);
          sources.push(hum); nodes.push(hg);
        }
      } else {
        src = ctx.createBufferSource();
        src.buffer = e.buf(name);
        src.loop = true;
        const lg = gain(ctx, lv);
        chain(src, lg, input);
        nodes.push(lg);
      }
      src.start(t, rng() * src.buffer.duration);
      sources.push(src);
    }
    const fx = e.fxPlayer;
    const every = (mean, fn) => procs.push(e.addProcess(t + rng.exp(mean), (tt, now) => { if (tt < now) tt = now + 0.02; fn(tt); return tt + rng.exp(mean); }));
    // events: glasses and bowls, arcade beeps, coins, the laundry's drums, the scanner, the monitor, tools
    for (const [list, mean, lv] of def.grains || []) {
      const bufs = e.bufs(list);
      every(mean, (tt) => this.grain(bufs[rng.int(bufs.length)], input, tt, rng.range(0.8, 1.25), lv * (0.4 + rng())));
    }
    if (def.beeps) every(1 / def.beeps * 0.7, (tt) => this.beep(input, tt, rng, 'arcade'));
    if (def.coins) every(2.5, (tt) => { for (let k = 0; k < 4 + rng.int(6); k++) this.beep(input, tt + k * 0.06, rng, 'coin'); });
    if (def.scan) every(1.5 / def.scan, (tt) => this.beep(input, tt, rng, 'scan'));
    if (def.monitor) every(1.05, (tt) => this.beep(input, tt, rng, 'monitor'));
    if (def.tumble) every(0.42, (tt) => fx && this.grain(fx.buffer('hitSoft', rng.int(3)), input, tt, 0.45 + 0.1 * rng(), 0.18));
    if (def.tools && fx) every(4, (tt) => this.grain(fx.buffer(rng.chance(0.4) ? 'grind' : 'clank', rng.int(2)), input, tt, rng.range(0.9, 1.1), def.tools * 0.6));
    e.noteSources(sources.length, t, Infinity);
    return { q, input, wall, g, pn, toStreet, toRoom, sources, nodes, procs, t0: t };
  }

  grain(buf, dest, t, rate, level) {
    if (!buf) return;
    const e = this.e, ctx = e.ctx, s = ctx.createBufferSource(), g = gain(ctx, level);
    s.buffer = buf;
    s.playbackRate.value = rate * e.rate;
    chain(s, g, dest);
    const end = t + buf.duration / s.playbackRate.value;
    s.start(t); s.stop(end);
    e.track([s], [g], t, end);
  }

  /** short synthetic beeps: arcade cabinets, coins, a scanner, a heart monitor */
  beep(dest, t, rng, kind) {
    const e = this.e, ctx = e.ctx, o = ctx.createOscillator(), g = gain(ctx, 0);
    let f, dur, lv;
    let slide = 0;
    if (kind === 'arcade') { o.type = 'square'; f = 440 * Math.pow(2, rng.int(24) / 12); dur = rng.range(0.05, 0.2); lv = 0.05; if (rng.chance(0.4)) slide = rng.chance(0.5) ? 2 : 0.5; }
    else if (kind === 'coin') { o.type = 'square'; f = rng.chance(0.5) ? 1975.5 : 2637; dur = 0.05; lv = 0.04; }
    else if (kind === 'scan') { o.type = 'sine'; f = 1850; dur = 0.12; lv = 0.06; }
    else { o.type = 'sine'; f = 988; dur = 0.09; lv = 0.05; }
    o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(f * slide, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(lv, t + 0.003);
    g.gain.setValueAtTime(lv, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    chain(o, g, dest);
    o.start(t); o.stop(t + dur + 0.03);
    e.track([o], [g], t, t + dur + 0.03);
  }

  closeBed(bed, now) {
    const e = this.e;
    bed.g.gain.setTargetAtTime(0, now, 0.15);
    for (const p of bed.procs) p.dead = true;
    const stop = now + 0.8;
    let left = bed.sources.length;
    e.endSources(left, bed.t0, stop);
    for (const s of bed.sources) {
      if (s.playbackRate) e.unrate(s.playbackRate);
      s.onended = () => { try { s.disconnect(); } catch (err) { /* gone */ } if (--left === 0) for (const n of bed.nodes) { try { n.disconnect(); } catch (err) { /* gone */ } } };
      s.stop(stop);
    }
  }
}
