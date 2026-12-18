// AZAHAR audio - THE CANYON: what the cyberpunk street sounds like around the player, on top of the rain and the far
// city of ambience.js.
//   traffic    every moving road vehicle near the listener (life/traffic.js) gets a voice: motor (custom wave), an
//              electric whine or a hover rotor by model, the hiss of tyres on the wet road; pitch by its Doppler
//              (exaggerated: the street's speeds are slow in world px), placed and panned live. At most TRAFFIC_VOICES.
//   overhead   flying cars passing over the canyon: a turbine whine gliding down, air, panned across, far and high
//   far city   sirens far off, a PA voice echoing between the towers, the wind singing in the gaps, a far train
//   street     pools of emitters reused for the nearest NEON signs, SCREENS, AIR CONDITIONERS and VENDING machines of
//              the street (the destruction's targets: a popped neon goes silent), crowd murmur round the stalls
//
//   const canyon = new Canyon(engine);  engine.addExtra(canyon);
//   canyon.world = { vehicles: () => [...], targets: () => [...], time: () => sceneTime }   (set by bridge.js)

import { gain, biquadNode, panner, chain } from './graph.js';

/** road voices at once */
const TRAFFIC_VOICES = 4;
/** the speed of sound used for the Doppler of the traffic (slow, so it can be heard at the street's speeds) */
const DOPPLER_C = 2400;
/** emitter pools: how many of each kind of street object sound at once (the nearest ones) */
const POOLS = { neon: 6, ac: 3, vending: 2, screen: 3 };

export class Canyon {
  /** @param {import('./engine.js').Engine} engine */
  constructor(engine) {
    this.e = engine;
    this.rng = engine.rng.fork('canyon');
    this.world = null;
    this.voices = new Map();     // vehicle -> voice
    this.pool = {};              // kind -> [emitter]
    this.lastScan = -1;
    this.next = { fly: 4, siren: 14, pa: 30, train: 50 };
    this.out = null;
  }

  start(t) {
    const e = this.e, ctx = e.ctx, bus = e.buses.ambience;
    this.t0 = t;
    // the wind in the gaps between the towers: two slow band-passes of the shared pink noise
    this.windOut = gain(ctx, 0);
    for (const [f, pan] of [[420, -0.5], [690, 0.55]]) {
      const bp = biquadNode(ctx, 'bandpass', f, 5), g = gain(ctx, 0.5), pn = panner(ctx, pan);
      chain(e.pink, bp, g, pn, this.windOut);
      e.mover(bp.frequency, t, f, f * 0.7, f * 1.4, 4, 9, this.rng.fork('wind' + f));
      e.mover(g.gain, t, 0.3, 0.05, 0.6, 3, 8, this.rng.fork('windg' + f));
    }
    chain(this.windOut, bus.dry);
    chain(this.windOut, gain(ctx, 0.6), bus.wet);
    this.windOut.gain.setTargetAtTime(0.05, t, 2);
    // the hum of the city: mains and a low drone of the towers' machinery
    this.humOut = gain(ctx, 0);
    const hum = ctx.createOscillator();
    hum.setPeriodicWave(e.wave('hum'));
    hum.frequency.value = 49;
    const hlp = biquadNode(ctx, 'lowpass', 300, 0.7);
    chain(hum, hlp, this.humOut, bus.dry);
    hum.start(t);
    e.noteSources(1, t, Infinity);
    this.humOut.gain.setTargetAtTime(0.025, t, 3);
  }

  update(now) {
    const e = this.e, s = e.state;
    if (!this.windOut) return;
    // the wind is stronger high up (the plaza, the roofs) and in a storm
    const high = Math.max(0, Math.min(1, ((s.listenerY || 0) - 60) / 400));
    this.windOut.gain.setTargetAtTime((0.04 + 0.12 * high + 0.08 * (s.wind || 0)) * (1 - 0.8 * (s.inside || 0)), now, 0.8);
    const w = this.world = s.world || this.world;
    if (!w) return;
    this.traffic(now);
    if (now - this.lastScan > 0.5) { this.lastScan = now; this.scan(now); }
    // occasional far things
    const el = now - this.t0;
    if (el > this.next.fly) { this.next.fly = el + this.rng.range(5, 14); this.flyover(now + 0.05); }
    if (el > this.next.siren) { this.next.siren = el + this.rng.range(28, 70); this.siren(now + 0.05); }
    if (el > this.next.pa) { this.next.pa = el + this.rng.range(35, 80); this.announce(now + 0.05); }
  }

  // ------------------------------------------------------------------------------------------------ traffic
  traffic(now) {
    const e = this.e, s = e.state, w = this.world;
    const list = (w.vehicles && w.vehicles()) || [];
    const lx = s.listenerX, ly = s.listenerY || 0, lz = s.listenerZ || 0;
    const cands = [];
    for (const v of list) {
      if (v.stopped || !Number.isFinite(v.X)) continue;
      const z = v.layer ? v.layer.z : -72, y = v.model === 'hover' ? 30 : -6;
      const dx = v.X - lx, d = Math.hypot(dx, (y - ly) * 0.7, (z - lz) * 1.2);
      if (d < 900) cands.push({ v, d, dx, y, z });
    }
    cands.sort((a, b) => a.d - b.d);
    // (a voice belongs to a vehicle by its name: the same car keeps its voice whatever object carries it)
    const key = (v) => v.name || v.id || v;
    const keep = new Set(cands.slice(0, TRAFFIC_VOICES).map((c) => key(c.v)));
    for (const [k, voice] of this.voices) if (!keep.has(k)) { this.closeCar(voice, now); this.voices.delete(k); }
    for (const c of cands.slice(0, TRAFFIC_VOICES)) {
      let voice = this.voices.get(key(c.v));
      if (!voice) { voice = this.openCar(c.v, now); this.voices.set(key(c.v), voice); }
      // Doppler: the radial speed (away > 0)
      const vx = (c.v.dir || 1) * (c.v.speed || 150);
      const radial = c.d > 1 ? vx * c.dx / c.d : 0;
      const dop = DOPPLER_C / (DOPPLER_C + radial);
      const pl = e.place3(c.v.X, c.y, c.z, 900, 60);
      const t = now;
      voice.g.gain.setTargetAtTime(pl.gain * voice.level * (1 - 0.6 * (s.inside || 0)), t, 0.08);
      voice.pn.pan.setTargetAtTime(pl.pan, t, 0.08);
      voice.lp.frequency.setTargetAtTime(Math.min(9000, pl.lp), t, 0.1);
      const r = dop * e.rate;
      for (const [o, f] of voice.oscs) o.frequency.setTargetAtTime(f * r, t, 0.08);
      voice.hiss.playbackRate.setTargetAtTime(r, t, 0.1);
    }
  }

  openCar(v, now) {
    const e = this.e, ctx = e.ctx, bus = e.buses.ambience, m = v.model || 'sedan';
    const t = now + 0.02;
    const rng = this.rng;
    const g = gain(ctx, 0), pn = panner(ctx, 0), lp = biquadNode(ctx, 'lowpass', 4000, 0.6), wet = gain(ctx, 0.25);
    chain(lp, g, pn, bus.dry);
    chain(pn, wet, bus.wet);
    const oscs = [], nodes = [g, pn, lp, wet], sources = [];
    const big = /truck|van|bus/.test(m), hover = /hover/.test(m), ev = /coupe|ev|taxi/.test(m) || (v.o && v.o.neon), bike = /bike|moto/.test(m);
    // the motor (or the hover's rotor)
    const mf = hover ? 62 : big ? 34 : bike ? 58 : 44 + rng() * 8;
    const mo = ctx.createOscillator();
    mo.setPeriodicWave(e.wave(hover ? 'rotor' : 'motor'));
    mo.frequency.value = mf;
    const mg = gain(ctx, hover ? 0.22 : ev ? 0.1 : 0.26), mlp = biquadNode(ctx, 'lowpass', big ? 320 : 520, 0.7);
    chain(mo, mlp, mg, lp);
    oscs.push([mo, mf]); sources.push(mo); nodes.push(mg, mlp);
    // the electric / turbine whine
    if (ev || hover) {
      const wf = hover ? 780 + rng() * 200 : 520 + rng() * 300;
      const wo = ctx.createOscillator();
      wo.type = 'sine';
      wo.frequency.value = wf;
      const wg = gain(ctx, hover ? 0.05 : 0.035);
      chain(wo, wg, lp);
      oscs.push([wo, wf]); sources.push(wo); nodes.push(wg);
    }
    // tyres on the wet road (not the hover)
    const hiss = ctx.createBufferSource();
    hiss.buffer = e.buf('rainDense');
    hiss.loop = true;
    const hbp = biquadNode(ctx, 'bandpass', 1900, 0.35), hg = gain(ctx, hover ? 0.1 : 0.9);
    chain(hiss, hbp, hg, lp);
    nodes.push(hbp, hg);
    sources.push(hiss);
    for (const s of sources) s.start(t, s === hiss ? rng() * 3 : undefined);
    e.noteSources(sources.length, t, Infinity);
    return { g, pn, lp, oscs, hiss, sources, nodes, level: big ? 0.5 : 0.38, t0: t };
  }

  closeCar(voice, now) {
    const e = this.e;
    voice.g.gain.setTargetAtTime(0, now, 0.1);
    const stop = now + 0.6;
    let left = voice.sources.length;
    e.endSources(left, voice.t0, stop);
    for (const s of voice.sources) {
      s.onended = () => { try { s.disconnect(); } catch (err) { /* gone */ } if (--left === 0) for (const n of voice.nodes) { try { n.disconnect(); } catch (err) { /* gone */ } } };
      s.stop(stop);
    }
  }

  // ------------------------------------------------------------------------------------------------ overhead
  /** a flying car crossing over the canyon (about 3.5 s): turbine whine with Doppler, air, panned across */
  flyover(t) {
    const e = this.e, ctx = e.ctx, bus = e.buses.ambience, rng = this.rng;
    if (!e.canSchedule()) return;
    const dur = rng.range(2.8, 4.5), dir = rng.chance(0.5) ? 1 : -1, far = rng.range(0.4, 1);
    const level = 0.12 * (1.2 - far * 0.6) * (1 - 0.7 * (e.state.inside || 0));
    const pn = panner(ctx, -0.9 * dir), g = gain(ctx, 0), lp = biquadNode(ctx, 'lowpass', 5000 - 3000 * far, 0.6), wet = gain(ctx, 0.5);
    chain(lp, g, pn, bus.dry);
    chain(pn, wet, bus.wet);
    pn.pan.setValueAtTime(-0.9 * dir, t);
    pn.pan.linearRampToValueAtTime(0.9 * dir, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(level, t + dur * 0.45);
    g.gain.linearRampToValueAtTime(0, t + dur);
    const f = rng.range(600, 1100) * e.rate;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f * 1.08, t);
    o.frequency.setTargetAtTime(f * 0.92, t + dur * 0.4, dur * 0.12);
    const og = gain(ctx, 0.06), obp = biquadNode(ctx, 'bandpass', f * 2, 3);
    chain(o, obp, og, lp);
    const air = ctx.createBufferSource();
    air.buffer = e.buf('white');
    air.loop = true;
    const abp = biquadNode(ctx, 'bandpass', 900, 0.7), ag = gain(ctx, 0.5);
    abp.frequency.setValueAtTime(1600, t);
    abp.frequency.linearRampToValueAtTime(500, t + dur);
    chain(air, abp, ag, lp);
    const rot = ctx.createOscillator();
    rot.setPeriodicWave(e.wave('rotor'));
    rot.frequency.setValueAtTime(70 * 1.06, t);
    rot.frequency.setTargetAtTime(70 * 0.94, t + dur * 0.4, dur * 0.12);
    const rg = gain(ctx, 0.2);
    chain(rot, rg, lp);
    for (const s of [o, air, rot]) { s.start(t); s.stop(t + dur + 0.05); }
    e.track([o, air, rot], [pn, g, lp, wet, og, obp, abp, ag, rg], t, t + dur);
  }

  /** a siren somewhere far in the city: a slow wail, filtered by the distance and washed in the canyon */
  siren(t) {
    const e = this.e, ctx = e.ctx, bus = e.buses.ambience, rng = this.rng;
    if (!e.canSchedule()) return;
    const dur = rng.range(6, 10), pan = rng.range(-0.8, 0.8);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    const base = rng.range(560, 680);
    for (let k = 0, tt = t; tt < t + dur; k++, tt += 1.6) {
      o.frequency.setValueAtTime(base, tt);
      o.frequency.linearRampToValueAtTime(base * 1.42, tt + 0.8);
      o.frequency.linearRampToValueAtTime(base, tt + 1.6);
    }
    const g = gain(ctx, 0), lp = biquadNode(ctx, 'lowpass', 1400, 0.7), pn = panner(ctx, pan), wet = gain(ctx, 1.4);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.03 * (1 - 0.7 * (e.state.inside || 0)), t + dur * 0.4);
    g.gain.linearRampToValueAtTime(0, t + dur);
    chain(o, lp, g, pn, bus.dry);
    chain(pn, wet, bus.wet);
    o.start(t); o.stop(t + dur + 0.05);
    e.track([o], [g, lp, pn, wet], t, t + dur);
  }

  /** the city's public address: a voice through a horn, echoing off the towers (no words: a murmur of syllables) */
  announce(t) {
    const e = this.e, ctx = e.ctx, bus = e.buses.ambience, rng = this.rng;
    if (!e.canSchedule()) return;
    const dur = rng.range(4, 6.5), pan = rng.range(-0.6, 0.6);
    // the chime first
    for (const [k, m] of [[0, 76], [0.32, 72], [0.64, 79]]) {
      const o = ctx.createOscillator(), g = gain(ctx, 0);
      o.type = 'sine';
      o.frequency.value = 440 * Math.pow(2, (m - 69) / 12);
      const tt = t + k;
      g.gain.setValueAtTime(0, tt);
      g.gain.linearRampToValueAtTime(0.02, tt + 0.01);
      g.gain.setTargetAtTime(0, tt + 0.02, 0.35);
      const pn = panner(ctx, pan), wet = gain(ctx, 1.5);
      chain(o, g, pn, bus.dry);
      chain(pn, wet, bus.wet);
      o.start(tt); o.stop(tt + 2);
      e.track([o], [g, pn, wet], tt, tt + 2);
    }
    const s = ctx.createBufferSource();
    s.buffer = e.buf('tv');
    const t1 = t + 1.2;
    const hp = biquadNode(ctx, 'highpass', 500, 0.7), bp = biquadNode(ctx, 'peaking', 1800, 1, 8), g = gain(ctx, 0.07 * (1 - 0.7 * (e.state.inside || 0)));
    const pn = panner(ctx, pan), wet = gain(ctx, 1.8);
    chain(s, hp, bp, g, pn, bus.dry);
    chain(pn, wet, bus.wet);
    chain(pn, gain(ctx, 0.5), e.echoIn);
    s.start(t1, rng() * 2, dur);
    s.stop(t1 + dur);
    e.track([s], [hp, bp, g, pn, wet], t1, t1 + dur);
  }

  // ------------------------------------------------------------------------------------------------ street objects
  /** reassign the pooled emitters to the nearest live objects of each kind */
  scan(now) {
    const e = this.e, s = e.state, w = this.world;
    if (!w.targets || !w.addEmitter) return;
    const all = w.targets();
    const lx = s.listenerX, ly = s.listenerY || 0, lz = s.listenerZ || 0;
    const by = { neon: [], ac: [], vending: [], screen: [] };
    for (const t of all) {
      if (t.popped || (t.group && t.group.popped) || t.room) continue;
      const k = kindOf(t);
      if (!k) continue;
      const x = (t.X0 + t.X1) / 2, y = (t.Y0 + t.Y1) / 2, z = t.zFront === undefined ? t.zBase || 0 : (t.zFront + (t.zBase || t.zFront)) / 2;
      const d = Math.hypot(x - lx, (y - ly) * 0.7, (z - lz) * 1.2);
      if (d < 700) by[k].push({ x, y, z, d, size: (t.X1 - t.X0) * (t.Y1 - t.Y0) });
    }
    for (const k in POOLS) {
      // the nearest ones, one per place (a sign of several slabs is one sign)
      const list = [];
      for (const c of by[k].sort((a, b) => a.d - b.d)) {
        if (list.length >= POOLS[k]) break;
        if (!list.some((q) => Math.abs(q.x - c.x) < 40 && Math.abs(q.y - c.y) < 40)) list.push(c);
      }
      const pool = this.pool[k] || (this.pool[k] = []);
      while (pool.length < POOLS[k]) pool.push(w.addEmitter({ type: k === 'screen' ? 'neon' : k, x: 0, y: 0, z: 0, gain: 0, radius: k === 'neon' ? 260 : 300 }));
      pool.forEach((em, i) => {
        const o = list[i];
        if (!o) { em.gain = 0; return; }
        em.x = o.x; em.y = o.y; em.z = o.z;
        // a big sign hums louder; a screen is a neon's buzz, a little brighter
        em.gain = k === 'neon' ? Math.min(1.6, 0.6 + o.size / 6000) : k === 'screen' ? 0.7 : 1;
      });
    }
  }
}

/** what kind of humming thing a destruction target is (null: none) */
function kindOf(t) {
  const n = t.name || '';
  if (t.kind === 'sign') return 'neon';
  if (t.kind === 'screen') return 'screen';
  if (/aire|climatiz|(^|-)ac(-|$)|split/.test(n)) return 'ac';
  if (/expendedora|vending|maquina/.test(n)) return 'vending';
  return null;
}
