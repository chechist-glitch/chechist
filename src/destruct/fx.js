// AZAHAR destruction - FX: what a blast looks like, built only from engine features (lights + the CPU particles of
// atmos.js, scene.spawn). Nothing here touches pixels.
//   flash      a real point light, very bright for ~0.1 s (the street lights up, shadows jump), then the orange
//              light of the fireball that dies in ~0.8 s with a flicker
//   fireball   opaque FLAME VOXELS (index.js sys.flame) bursting out and cooling, a little soft glow; the smoke
//              is the opaque voxel column of index.js
//   sparks     additive pixels with gravity                               embers   slow floating sparks
//   dust       LIT puffs in the colour of what broke: they hang in the air and catch every light around (the
//              volumetric look of a dusty blast), fading over seconds
//   fires      burning spots (wood, cloth, plastic, plants, a car): flame voxels that turn to smoke voxels + a
//              flickering light, for seconds (index.js spreads them to what burns round them)
//   streaks    things that fly and leave a TRAIL: embers (a line of fading sparks behind them) and smoking bits of
//              debris (a dark chunk drawing a wisp of smoke, still smoking a while where it lands)
// Particle budget: lot(n) thins out the lit puffs once there are many particles about.
// Light budget: at most `maxLights` dynamic lights at once (createFx option, default 8; the oldest is dropped). Every
// one is a deferred light pass over its screen rectangle, so a blast (flash, fireball, two bounces) costs four.

export function createFx(sys, o = {}) {
  const MAX_LIGHTS = o.maxLights || 8;
  const engine = sys.engine, scene = engine.scene, rnd = sys.rnd;
  const lights = [];   // { light, t, life, kind, i0, color, fire }
  const fires = [];    // { x, y, z, t, life, size, acc, light }
  const streaks = [];  // { x, y, z, vx, vy, t, life, kind, acc, landed }
  const MAX_STREAKS = 48;

  function addLight(spec, life, kind) {
    if (lights.length >= MAX_LIGHTS) { const old = lights.shift(); scene.removeLight(old.light); if (old.fire) old.fire.light = null; }
    const light = scene.addLight(spec);
    // (out of the street's light look - shorter reach, softer - so a blast or a fire stands out of the dark street)
    light.lookFree = true;
    const L = { light, t: 0, life, kind, i0: spec.intensity, fire: null };
    lights.push(L);
    return L;
  }

  const P = {};
  // particle budget: the lit soft puffs (dust, smoke) are what the GPU pays for; past ~1600 live particles fewer new
  // ones are made, past ~2600 almost none (a chain of blasts or a power must not drown the frame)
  const lot = (n) => {
    const c = engine.particles ? engine.particles.count : 0;
    return c < 1600 ? n : c < 2600 ? Math.ceil(n * (2600 - c) / 1000 * 0.6) : (n > 0 && rnd() < 0.15 ? 1 : 0);
  };
  function spawn(o) { scene.spawn(o); }

  /** Sparks (additive pixels) at a point. */
  function sparks(X, Y, Z, n, color, speed = 260, up = 0.6) {
    for (let i = 0; i < n; i++) {
      const ang = rnd() * Math.PI * 2, sp = speed * (0.3 + 0.9 * rnd());
      P.x = X; P.y = Y; P.z = Z - 1;
      P.vx = Math.cos(ang) * sp; P.vy = Math.sin(ang) * sp * 0.8 + speed * up * rnd();
      P.life = 0.25 + 0.7 * rnd(); P.size = [1.4, 0.6]; P.color = color; P.alpha = [1, 0];
      P.gravity = 520; P.drag = 1.2; P.turbulence = 0; P.shape = 'pixel'; P.lit = false; P.blend = 'add';
      spawn(P);
    }
  }

  /**
   * Something flying that leaves a trail: kind 'ember' (a hot spark, its trail a line of fading sparks) or 'smoke'
   * (a dark bit of debris drawing a wisp of smoke; where it lands it smokes on for a while).
   */
  function streak(X, Y, Z, vx, vy, kind, life, color = null) {
    if (streaks.length >= MAX_STREAKS) return;
    streaks.push({ x: X, y: Y, z: Z, vx, vy, t: 0, life, kind, acc: 0, landed: false, color });
  }
  function updateStreaks(dt) {
    for (let i = streaks.length - 1; i >= 0; i--) {
      const s = streaks[i];
      s.t += dt;
      if (s.t >= s.life) { streaks.splice(i, 1); continue; }
      const q = s.t / s.life, ember = s.kind === 'ember';
      if (!s.landed) {
        s.vy -= (ember ? 300 : 520) * dt;
        const dr = Math.exp(-(ember ? 1.4 : 0.6) * dt);
        s.vx *= dr; s.vy *= dr;
        s.x += s.vx * dt; s.y += s.vy * dt;
        const gy = sys.groundAt(s.x, s.z, s.y);
        if (s.y <= gy) {
          s.y = gy;
          if (ember || Math.abs(s.vy) < 90) { s.landed = true; if (ember) s.life = Math.min(s.life, s.t + 0.4); }
          else { s.vy *= -0.3; s.vx *= 0.5; }
        }
      }
      // the head: a hot pixel / a dark chunk (a particle of one frame)
      P.x = s.x; P.y = s.y; P.z = s.z; P.vx = 0; P.vy = 0; P.gravity = 0; P.drag = 0; P.turbulence = 0;
      P.life = dt * 1.6; P.alpha = [1, 1];
      if (ember) { P.size = [1.6, 1.6]; P.color = s.color ? [1 + s.color[0] * 4, 1 + s.color[1] * 4 - q, 1 + s.color[2] * 4] : [5.0, 2.2 - q, 0.5]; P.shape = 'pixel'; P.lit = false; P.blend = 'add'; }
      else { P.size = [3, 3]; P.color = [0.05, 0.045, 0.04]; P.shape = 'pixel'; P.lit = true; P.blend = 'alpha'; }
      spawn(P);
      // the trail
      s.acc += dt * (ember ? 90 : s.landed ? 8 : 40) * (1 - q * 0.6);
      while (s.acc >= 1) {
        s.acc -= 1;
        if (ember) {
          if (s.landed) break;
          P.x = s.x - s.vx * dt * rnd(); P.y = s.y - s.vy * dt * rnd(); P.z = s.z;
          P.vx = 0; P.vy = 0; P.life = 0.12 + 0.12 * rnd(); P.size = [1.2, 0.6]; P.color = s.color ? [s.color[0] * 3.2, s.color[1] * 3.2, s.color[2] * 3.2] : [3.2, 1.1, 0.25]; P.alpha = [0.9, 0];
          P.gravity = 0; P.drag = 0; P.turbulence = 0; P.shape = 'pixel'; P.lit = false; P.blend = 'add';
        } else {
          if (lot(1) === 0) continue;
          P.x = s.x + (rnd() - 0.5) * 2; P.y = s.y + 2; P.z = s.z - 1;
          P.vx = -s.vx * 0.05 + (rnd() - 0.5) * 6; P.vy = 8 + 10 * rnd(); P.life = 0.9 + 0.8 * rnd();
          P.size = [3, 12 + 8 * rnd()]; const g = 0.07 + 0.04 * rnd(); P.color = [g, g * 0.95, g * 0.9]; P.alpha = [0.7 * (1 - q), 0];
          P.gravity = -18; P.drag = 1.6; P.turbulence = 14; P.shape = 'soft'; P.lit = true; P.blend = 'alpha';
        }
        spawn(P);
      }
    }
  }

  /** Lit dust puffs of a material colour that linger. */
  function dust(X, Y, Z, n, color, size = 14, spread = 10) {
    n = lot(n);
    for (let i = 0; i < n; i++) {
      P.x = X + (rnd() - 0.5) * spread; P.y = Y + (rnd() - 0.5) * spread; P.z = Z - 2 - rnd() * 6;
      P.vx = (rnd() - 0.5) * 60; P.vy = 8 + rnd() * 30;
      P.life = 3 + rnd() * 5; P.size = [size * (0.5 + 0.5 * rnd()), size * (2.2 + rnd() * 1.5)];
      const k = (0.8 + 0.4 * rnd()) * 2.2;
      P.color = [color[0] * k, color[1] * k, color[2] * k]; P.alpha = [0.6, 0];
      P.gravity = -3; P.drag = 1.8; P.turbulence = 14; P.shape = 'soft'; P.lit = true; P.blend = 'alpha';
      spawn(P);
    }
  }

  /** Glass glitter: small bright pixels that fall (shards catching the light). */
  function glitter(X, Y, Z, n) {
    for (let i = 0; i < n; i++) {
      P.x = X + (rnd() - 0.5) * 8; P.y = Y + (rnd() - 0.5) * 8; P.z = Z - 1;
      P.vx = (rnd() - 0.5) * 120; P.vy = rnd() * 80;
      P.life = 0.6 + rnd() * 0.8; P.size = [1.2, 1.0]; P.color = [0.9, 1.0, 1.1]; P.alpha = [0.9, 0];
      P.gravity = 400; P.drag = 0.5; P.turbulence = 0; P.shape = 'pixel'; P.lit = true; P.blend = 'add';
      spawn(P);
    }
  }

  /** The whole visual of an explosion. */
  function explosion(X, Y, Z, R, E, color) {
    const k = Math.min(2.5, E / 100), kl = Math.min(1.5, k);   // (the lights of a huge blast saturate)
    // a coloured blast (each weapon and power its own): its flash, fireball light, flames, glow and sparks
    const C = color ? (() => { const m = Math.max(color[0], color[1], color[2], 1e-3); return [color[0] / m, color[1] / m, color[2] / m]; })() : null;
    const flashC = C ? [0.45 + 0.55 * C[0], 0.45 + 0.55 * C[1], 0.45 + 0.55 * C[2]] : [1.0, 0.86, 0.62], ballC = C || [1.0, 0.42, 0.12];
    // flash: a real light, very bright, short, SMALL (hard-edged shadows) and a little in front of the blast (so the
    // things between it and the walls throw their shadows on them); then the fireball light
    addLight({ type: 'point', x: X, y: Y + 10, z: Z - 18, color: flashC, intensity: 11 * kl, radius: Math.min(R * 7, 520), size: 3,
      falloff: 0.2, castShadow: true, volumetric: 1.0 / Math.max(1, kl) }, 0.16, 'flash');
    addLight({ type: 'point', x: X, y: Y + 16, z: Z - 14, color: ballC, intensity: 3.4 * kl, radius: R * 4.5, size: 6,
      castShadow: true, volumetric: 1.2 }, 0.9 + 0.3 * k, 'fireball');
    // FIREBALL OF VOXELS: opaque glowing flame voxels bursting out, cooling and turning to smoke voxels
    if (sys.flame) {
      const nV = Math.round(14 + 14 * k);
      for (let i = 0; i < nV; i++) {
        const ang = rnd() * Math.PI * 2, sp = R * (0.5 + 1.4 * rnd());
        sys.flame(X + Math.cos(ang) * R * 0.1, Y + 6 + Math.sin(ang) * R * 0.1, Z - 4 - rnd() * 10, 1.1 + 0.9 * rnd() * Math.min(1.6, R / 60),
          [Math.cos(ang) * sp, Math.abs(Math.sin(ang)) * sp * 0.7 + R * 0.6, -(10 + 60 * rnd()) * (Z > 28 ? 1.6 : 1)], 0.7, C);
      }
    }
    // and a little soft glow around it (its puffs stop growing past a big grenade)
    const nF = Math.round(6 * k + 4), Rf = Math.min(R, 70);
    for (let i = 0; i < nF; i++) {
      const ang = rnd() * Math.PI * 2, sp = R * (0.6 + 1.6 * rnd());
      P.x = X + Math.cos(ang) * R * 0.15; P.y = Y + 6 + Math.sin(ang) * R * 0.12; P.z = Z - 4 - rnd() * 10;
      P.vx = Math.cos(ang) * sp; P.vy = Math.sin(ang) * sp * 0.7 + R * 0.8;
      P.life = 0.3 + 0.6 * rnd(); P.size = [Rf * 0.2, Rf * (0.5 + 0.45 * rnd())];
      const hot = rnd();
      P.color = C ? [C[0] * (1.2 + hot), C[1] * (1.2 + hot), C[2] * (1.2 + hot)] : hot < 0.25 ? [2.4, 1.7, 0.8] : hot < 0.7 ? [1.9, 0.75, 0.18] : [1.2, 0.32, 0.07]; P.alpha = [0.85, 0];
      P.gravity = -60; P.drag = 3.2; P.turbulence = 30; P.shape = 'soft'; P.lit = false; P.blend = 'add';
      spawn(P);
    }
    // smoke: the voxel column of index.js does it (opaque); only a few soft wisps here when there are no voxels
    const nS = sys.flame ? 0 : lot(Math.round(16 * k + 8));
    for (let i = 0; i < nS; i++) {
      const ang = rnd() * Math.PI * 2, sp = R * (0.3 + 0.9 * rnd());
      P.x = X + Math.cos(ang) * R * 0.3; P.y = Y + 10 + rnd() * R * 0.4; P.z = Z - 2 - rnd() * 14;
      P.vx = Math.cos(ang) * sp; P.vy = Math.abs(Math.sin(ang)) * sp * 0.5 + 25 + rnd() * 35;
      P.life = 3.5 + rnd() * 4; P.size = [R * 0.35, R * (1.3 + rnd())];
      const g = 0.16 + 0.1 * rnd();
      P.color = [g, g * 0.95, g * 0.9]; P.alpha = [0.8, 0];
      P.gravity = -14; P.drag = 1.4; P.turbulence = 26; P.shape = 'soft'; P.lit = true; P.blend = 'alpha';
      spawn(P);
    }
    // sparks and embers; embers with trails and smoking bits of debris thrown far
    sparks(X, Y + 4, Z - 2, Math.round(40 * k + 20), C ? [1 + C[0] * 4, 1 + C[1] * 4, 1 + C[2] * 4] : [5.0, 2.6, 0.8], R * 5, 0.8);
    for (let i = 0; i < Math.round(8 + 8 * k); i++) {
      const a = Math.PI * (0.1 + 0.8 * rnd()), sp = R * (3 + 5 * rnd());
      streak(X, Y + 6, Z - 3 - rnd() * 6, Math.cos(a) * sp, Math.sin(a) * sp, 'ember', 0.8 + 1.2 * rnd(), C);
    }
    for (let i = 0; i < Math.round(3 + 3 * k); i++) {
      const a = Math.PI * (0.15 + 0.7 * rnd()), sp = R * (2.5 + 3.5 * rnd());
      streak(X, Y + 6, Z - 3 - rnd() * 8, Math.cos(a) * sp, Math.sin(a) * sp, 'smoke', 3 + 3 * rnd());
    }
    for (let i = 0; i < Math.round(14 * k); i++) {
      P.x = X + (rnd() - 0.5) * R; P.y = Y + rnd() * R * 0.6; P.z = Z - 3;
      P.vx = (rnd() - 0.5) * 80; P.vy = 30 + rnd() * 60;
      P.life = 1.8 + rnd() * 2.2; P.size = [1.3, 0.8]; P.color = C ? [C[0] * 4, C[1] * 4, C[2] * 4] : [4.0, 1.6, 0.4]; P.alpha = [1, 0];
      P.gravity = 8; P.drag = 1.0; P.turbulence = 40; P.shape = 'pixel'; P.lit = false; P.blend = 'add';
      spawn(P);
    }
  }

  /** The pressure wave of a blast: a ring of dust lifted off the ground, running out fast and slowing down. */
  function shockDust(X, Y, Z, R, E) {
    const n = lot(Math.round(14 + 10 * Math.min(2, E / 100)));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.3, sp = R * (2.5 + 1.5 * rnd());
      P.x = X + Math.cos(a) * R * 0.3; P.y = Y + 2; P.z = Z + Math.sin(a) * 10;
      P.vx = Math.cos(a) * sp; P.vy = 6 + 18 * rnd();
      P.life = 1.2 + 1.2 * rnd(); P.size = [8, 26 + 16 * rnd()];
      const g = 0.16 + 0.06 * rnd(); P.color = [g * 1.1, g, g * 0.9]; P.alpha = [0.55, 0];
      P.gravity = 4; P.drag = 3.2; P.turbulence = 10; P.shape = 'soft'; P.lit = true; P.blend = 'alpha';
      spawn(P);
    }
  }

  /** One soft smoke puff (the hand-over of a voxel puff), lit, slow, long. */
  function puff(X, Y, Z, size) {
    if (!lot(1)) return;
    P.x = X; P.y = Y; P.z = Z - 1; P.vx = (rnd() - 0.5) * 20; P.vy = 18 + rnd() * 16;
    P.life = 3 + rnd() * 3; P.size = [size, size * 2.2];
    const g = 0.2 + 0.08 * rnd(); P.color = [g, g * 0.96, g * 0.92]; P.alpha = [0.85, 0];
    P.gravity = -10; P.drag = 1.2; P.turbulence = 22; P.shape = 'soft'; P.lit = true; P.blend = 'alpha';
    spawn(P);
  }

  /** A short-lived fill light (light bounced off a surface): rises fast, fades over `life` seconds. */
  function glowLight(X, Y, Z, color, intensity, radius, life) {
    addLight({ type: 'point', x: X, y: Y, z: Z, color, intensity, radius, size: radius * 0.1, castShadow: false, volumetric: 0.5 }, life, 'bounce');
  }

  /** A short chispazo: a bright small flash of a colour + sparks (neon tubes bursting, cables, metal). */
  function zap(X, Y, Z, color, strength = 1) {
    addLight({ type: 'point', x: X, y: Y, z: Z - 4, color, intensity: 4 * strength, radius: 160 * strength, size: 3, castShadow: false, volumetric: 0.8 }, 0.18, 'flash');
    sparks(X, Y, Z, Math.round(30 * strength), [color[0] * 4, color[1] * 4, color[2] * 4], 220, 0.4);
  }

  /** Start a fire at a point for `life` seconds. */
  function fire(X, Y, Z, life = 6, size = 1) {
    if (fires.length >= 12) return null;
    for (const f of fires) if (Math.abs(f.x - X) < 10 && Math.abs(f.y - Y) < 10 && Math.abs(f.z - Z) < 20) { f.life = Math.max(f.life, f.t + life); return f; }
    const f = { x: X, y: Y, z: Z, t: 0, life, size, acc: 0, light: null };
    const L = addLight({ type: 'point', x: X, y: Y + 8 * size, z: Z - 6, color: [1.0, 0.5, 0.16], intensity: 1.6 * size, radius: 130 * size, size: 4, castShadow: true, volumetric: 0.6 }, life + 0.5, 'fire');
    L.fire = f; f.light = L;
    fires.push(f);
    return f;
  }

  function update(dt) {
    updateStreaks(dt);
    for (let i = lights.length - 1; i >= 0; i--) {
      const L = lights[i];
      L.t += dt;
      const q = L.t / L.life;
      if (q >= 1) { scene.removeLight(L.light); if (L.fire) L.fire.light = null; lights.splice(i, 1); continue; }
      if (L.kind === 'bounce') L.light.intensity = L.i0 * Math.min(1, q * 12) * (1 - q) * (1 - q);
      else if (L.kind === 'flash') L.light.intensity = L.i0 * (1 - q) * (1 - q);
      else if (L.kind === 'fireball') L.light.intensity = L.i0 * (1 - q) * (0.75 + 0.25 * Math.sin(L.t * 47) * Math.sin(L.t * 31));
      else if (L.kind === 'fire') {
        const f = L.fire, fade = f ? Math.min(1, (f.life - f.t) / 1.0, f.t / 0.3) : 0;
        L.light.intensity = L.i0 * Math.max(0, fade) * (0.7 + 0.3 * Math.sin(L.t * 23 + 1) * Math.sin(L.t * 9.7));
      }
    }
    for (let i = fires.length - 1; i >= 0; i--) {
      const f = fires[i];
      f.t += dt;
      if (f.t >= f.life) { fires.splice(i, 1); continue; }
      const fade = Math.min(1, (f.life - f.t) / 1.5);
      if (sys.smoke && (f.smokeT = (f.smokeT || 0) - dt) <= 0) { f.smokeT = 0.25; sys.smoke.emit({ x: f.x, y: f.y + 10 * f.size, z: f.z - 2, r: 12 + 8 * f.size, soot: 5 * f.size * fade, heat: 4 * f.size * fade, up: 20, dur: 0.3 }); }
      // a fire is made of FLAME VOXELS (opaque, glowing, cooling to smoke voxels) and a few soft sparks of glow
      f.acc += dt * (sys.flame ? 16 : 40) * f.size * fade;
      while (f.acc >= 1) {
        f.acc -= 1;
        const s = f.size;
        if (sys.flame) { sys.flame(f.x + (rnd() - 0.5) * 12 * s, f.y + rnd() * 3, f.z - 2 - rnd() * 4, 0.7 + 0.6 * s * rnd(), null, 0.35); }
        if (!sys.flame || rnd() < 0.3) {
          P.x = f.x + (rnd() - 0.5) * 12 * s; P.y = f.y + rnd() * 3; P.z = f.z - 2 - rnd() * 4;
          P.vx = (rnd() - 0.5) * 16; P.vy = 30 + rnd() * 40 * s;
          P.life = 0.35 + rnd() * 0.45; P.size = [5 * s, 1.5 * s];
          P.color = rnd() < 0.3 ? [2.4, 1.6, 0.7] : [1.8, 0.6, 0.15]; P.alpha = [0.6, 0];
          P.gravity = -50; P.drag = 1.5; P.turbulence = 40; P.shape = 'soft'; P.lit = false; P.blend = 'add';
          spawn(P);
        }
        if (!sys.flame && rnd() < 0.25) {
          P.x = f.x + (rnd() - 0.5) * 8 * s; P.y = f.y + 18 * s; P.z = f.z - 3;
          P.vx = (rnd() - 0.5) * 12; P.vy = 20 + rnd() * 20; P.life = 2.5 + rnd() * 2; P.size = [8 * s, 30 * s];
          const g = 0.14; P.color = [g, g, g]; P.alpha = [0.65, 0];
          P.gravity = -10; P.drag = 1.0; P.turbulence = 20; P.shape = 'soft'; P.lit = true; P.blend = 'alpha';
          spawn(P);
        }
        if (rnd() < 0.08) sparks(f.x, f.y + 10 * s, f.z - 2, 1, [4, 1.6, 0.4], 50, 1.5);
      }
    }
  }

  return { explosion, shockDust, puff, glowLight, sparks, dust, glitter, zap, fire, streak, update, fireList: fires,
    get fires() { return fires.length; }, get lights() { return lights.length; }, get streaks() { return streaks.length; } };
}
