// Sonido sintetizado al vuelo: motores que se notan en el pecho, cañones, salto y la bocina.
export class Sound {
  constructor() { this.on = false; this.vol = 0.8; }
  start() {
    if (this.on) { this.c.resume && this.c.resume(); return; }
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return; const c = (this.c = new A()); this.on = true;
    const lim = c.createDynamicsCompressor(); lim.threshold.value = -14; lim.ratio.value = 8; lim.attack.value = 0.003; lim.release.value = 0.22; this.master = c.createGain(); this.master.gain.value = this.vol; this.master.connect(lim); lim.connect(c.destination);
    const n = (this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate)), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const br = (this.brown = c.createBuffer(1, c.sampleRate * 4, c.sampleRate)), b = br.getChannelData(0); let l = 0; for (let i = 0; i < b.length; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = l * 3.4; }
    // reverberacion metalica del casco
    const ir = c.createBuffer(2, c.sampleRate * 2.6, c.sampleRate); for (let k = 0; k < 2; k++) { const q = ir.getChannelData(k); for (let i = 0; i < q.length; i++) { const t = i / c.sampleRate; q[i] = (Math.random() * 2 - 1) * Math.exp(-t * 2.6) * (0.6 + 0.4 * Math.sin(t * 1900 + k)); } }
    this.rev = c.createConvolver(); this.rev.buffer = ir; const rg = c.createGain(); rg.gain.value = 0.34; this.rev.connect(rg); rg.connect(this.master);
    const loop = (buf, f, q, type, g) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const w = c.createBiquadFilter(); w.type = type; w.frequency.value = f; w.Q.value = q; const a = c.createGain(); a.gain.value = g; s.connect(w); w.connect(a); a.connect(this.master); s.start(); return { s, w, a }; };
    this.eng = loop(br, 95, 0.7, 'lowpass', 0.0); this.roar = loop(n, 420, 0.6, 'bandpass', 0.0); this.air = loop(n, 2600, 0.5, 'highpass', 0.004); this.tun = loop(n, 900, 1.2, 'bandpass', 0);
    this.osc = [31, 46.5, 62.3].map((f, i) => { const o = c.createOscillator(); o.type = i === 2 ? 'sawtooth' : 'triangle'; o.frequency.value = f; const w = c.createBiquadFilter(); w.type = 'lowpass'; w.frequency.value = 160; const g = c.createGain(); g.gain.value = 0; o.connect(w); w.connect(g); g.connect(this.master); o.start(); return { o, g, w, f }; });
    this.beat = 0; this.next = c.currentTime + 0.1; this.music = 0;
  }
  env(g, t, a, p, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(p, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  burst(buf, f0, f1, d, g, o = {}) { if (!this.on) return; const c = this.c, t = c.currentTime + (o.at || 0), s = c.createBufferSource(); s.buffer = buf; s.playbackRate.value = o.rate || 1; const w = c.createBiquadFilter(); w.type = o.type || 'lowpass'; w.Q.value = o.q || 0.8; w.frequency.setValueAtTime(f0, t); w.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d); const a = c.createGain(); this.env(a, t, o.a || 0.004, g, d); const p = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (p.pan) p.pan.value = o.pan || 0; s.connect(w); w.connect(a); a.connect(p); p.connect(this.master); if (o.rev !== 0) p.connect(this.rev); s.start(t, Math.random()); s.stop(t + d + 0.1); }
  tone(f0, f1, d, g, o = {}) { if (!this.on) return; const c = this.c, t = c.currentTime + (o.at || 0), q = c.createOscillator(); q.type = o.type || 'sine'; q.frequency.setValueAtTime(f0, t); q.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + d); const a = c.createGain(); this.env(a, t, o.a || 0.004, g, d); const p = c.createStereoPanner ? c.createStereoPanner() : c.createGain(); if (p.pan) p.pan.value = o.pan || 0; q.connect(a); a.connect(p); p.connect(this.master); if (o.rev) p.connect(this.rev); q.start(t); q.stop(t + d + 0.1); }
  cannon(pan = 0, k = 1) { this.tone(130, 30, 0.42, 0.75 * k, { pan }); this.burst(this.noise, 2600, 120, 0.36, 0.5 * k, { pan }); this.burst(this.brown, 700, 60, 0.7, 0.7 * k, { pan }); this.tone(410, 180, 0.10, 0.12 * k, { type: 'square', pan, rev: 1 }); }
  enemy(pan = 0) { this.burst(this.noise, 1500, 200, 0.30, 0.16, { pan }); this.tone(90, 40, 0.3, 0.2, { pan }); }
  boom(k = 1, pan = 0) { this.tone(78, 20, 1.3, 0.9 * k, { pan }); this.burst(this.brown, 1500, 45, 1.9, 1.1 * k, { pan }); this.burst(this.noise, 3400, 160, 0.55, 0.34 * k, { pan }); for (let i = 0; i < 4; i++) this.burst(this.noise, 5000, 1500, 0.08, 0.10 * k, { at: 0.12 + Math.random() * 0.7, pan, type: 'bandpass', q: 4 }); }
  hit(pan = 0, shield = true) { if (shield) { this.tone(620, 130, 0.5, 0.26, { type: 'triangle', pan, rev: 1 }); this.burst(this.noise, 4200, 700, 0.35, 0.22, { type: 'bandpass', q: 1.6, pan }); this.tone(64, 34, 0.5, 0.6, { pan }); } else { this.boom(0.75, pan); this.tone(210, 92, 0.5, 0.25, { type: 'sawtooth', pan, rev: 1 }); } }
  parry(pan = 0) { for (const [f, d] of [[1320, 0.9], [1980, 0.7], [2640, 0.5], [3300, 0.35]]) this.tone(f, f * 0.995, d, 0.13, { pan, rev: 1 }); this.tone(96, 30, 0.6, 0.9, { pan }); this.burst(this.noise, 9000, 1200, 0.25, 0.25, { type: 'highpass', pan }); }
  good() { this.tone(880, 880, 0.10, 0.20, { type: 'square' }); this.tone(1320, 1320, 0.18, 0.20, { type: 'square', at: 0.07 }); this.burst(this.noise, 3000, 900, 0.09, 0.4, { type: 'bandpass', q: 3 }); }
  bad() { this.tone(150, 92, 0.34, 0.26, { type: 'sawtooth' }); this.burst(this.noise, 900, 300, 0.2, 0.3); }
  click(f = 1800) { this.burst(this.noise, f, f * 0.5, 0.04, 0.3, { type: 'bandpass', q: 3, rev: 0 }); }
  whoosh(pan = 0, k = 1) { this.burst(this.noise, 260, 1700, 0.24, 0.20 * k, { type: 'bandpass', q: 0.9, a: 0.12, pan }); this.burst(this.noise, 1700, 160, 0.5, 0.26 * k, { type: 'bandpass', q: 0.9, at: 0.18, pan }); }
  alarm(pan) { for (const a of [0, 0.17, 0.34]) this.tone(960, 720, 0.12, 0.13, { type: 'square', at: a, pan }); }
  horn() { if (!this.on) return; for (const f of [185, 233, 277, 370]) for (const dt of [-3, 3]) this.tone(f + dt * 0.4, f * 0.985 + dt * 0.4, 1.25, 0.12, { type: 'sawtooth', a: 0.05, rev: 1 }); this.burst(this.noise, 900, 700, 1.1, 0.06, { type: 'bandpass', a: 0.05 }); }
  lever() { this.burst(this.noise, 2200, 300, 0.10, 0.7, { type: 'bandpass', q: 2 }); this.tone(92, 48, 0.25, 0.7); this.burst(this.noise, 5200, 2400, 0.05, 0.4, { at: 0.09, type: 'bandpass', q: 3 }); }
  charge(d) { if (!this.on) return; this.tone(42, 420, d, 0.30, { type: 'sawtooth', a: d * 0.8 }); this.tone(63, 900, d, 0.16, { type: 'square', a: d * 0.9, rev: 1 }); this.burst(this.noise, 200, 7000, d, 0.4, { type: 'bandpass', q: 1.2, a: d * 0.92 }); }
  jump() { this.tone(170, 18, 2.6, 1.0); this.burst(this.brown, 5000, 50, 3.0, 1.3); this.burst(this.noise, 9000, 300, 1.4, 0.55); this.tone(1200, 60, 0.9, 0.2, { type: 'sawtooth', rev: 1 }); }
  exit() { this.tone(40, 95, 0.5, 0.8); this.burst(this.noise, 400, 6000, 0.45, 0.5, { type: 'bandpass', a: 0.38 }); this.tone(130, 22, 2.0, 1.0, { at: 0.42 }); this.burst(this.brown, 3000, 50, 2.4, 1.2, { at: 0.42 }); }
  radio() { this.burst(this.noise, 1900, 1700, 0.10, 0.16, { type: 'bandpass', q: 2.5, rev: 0 }); for (let i = 0; i < 9; i++) this.tone(170 + Math.random() * 120, 150 + Math.random() * 90, 0.09, 0.05, { type: 'sawtooth', at: 0.14 + i * 0.11 }); this.burst(this.noise, 1500, 1900, 0.12, 0.13, { type: 'bandpass', q: 2.5, at: 1.2, rev: 0 }); }
  beep(hi) { this.tone(hi ? 1180 : 590, hi ? 1180 : 590, hi ? 0.7 : 0.22, 0.24, { type: 'square' }); }
  // s: velocidad 0..1, warp 0..1, esfuerzo del giro 0..1
  update(s, warp, strain, power, mus) {
    if (!this.on) return; const c = this.c, t = c.currentTime, k = (p, v, q = 0.12) => p.setTargetAtTime(v, t, q);
    k(this.eng.a.gain, 0.55 + 0.35 * s + 0.3 * warp); k(this.eng.w.frequency, 80 + 90 * s + 140 * warp + 60 * strain); k(this.roar.a.gain, 0.018 + 0.05 * s * power + 0.06 * strain); k(this.roar.w.frequency, 300 + 380 * s + 500 * warp); k(this.tun.a.gain, 0.13 * warp); k(this.tun.w.frequency, 700 + 500 * Math.sin(t * 0.9) * warp + 900 * warp);
    this.osc.forEach((o, i) => { k(o.g.gain, [0.20, 0.12, 0.05][i] * (0.6 + 0.6 * s + 0.4 * warp)); k(o.o.frequency, o.f * (0.86 + 0.32 * s + 0.55 * warp + 0.05 * strain)); });
    // pulso: bajo y percusion que suben con la tension
    this.music += (mus - this.music) * 0.02; const bpm = 132, st = 60 / bpm / 4; if (this.next < t - 0.3) this.next = t + 0.05;
    while (this.next < t + 0.12) { const i = this.beat++ % 32, at = this.next - t, m = this.music; if (m > 0.04) { const root = [41.2, 41.2, 49, 36.7][(this.beat >> 5) % 4]; if (i % 4 === 0) { this.tone(120, 38, 0.20, 0.42 * m, { at }); } if ([2, 3, 6, 7, 10, 11, 14, 15].includes(i % 16)) this.tone(root * 2, root * 2, 0.10, 0.11 * m, { type: 'sawtooth', at }); if (i % 8 === 4) this.burst(this.noise, 2600, 900, 0.14, 0.13 * m, { type: 'bandpass', at }); if (i % 2 === 1) this.burst(this.noise, 9000, 8000, 0.03, 0.05 * m, { type: 'highpass', at, rev: 0 }); } this.next += st; }
  }
}
