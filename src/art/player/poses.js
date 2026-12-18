// AZAHAR art - player: the POSES. A pose is a 2D skeleton seen from the side, facing right (+x), feet origin:
// hip position, torso lean, where each foot is (the legs are solved by two-bone IK, knees forward), arm angles
// (forward kinematics, or IK to the gun when aiming), and how the coat moves (flare = how far the tail swings
// back, lift = how far the hem rises). Pure numbers; character.js draws them.

export const BONES = { thigh: 17.5, shin: 17, ankle: 2.5, upper: 12.5, fore: 12 };

/** animation clips: name -> number of frames (and seconds per frame for the time-driven ones) */
export const CLIPS = {
  idle: { n: 6, fps: 4 }, walk: { n: 8 }, run: { n: 8 }, jump: { n: 2 }, fall: { n: 2 }, land: { n: 2 }, crouch: { n: 2, fps: 2 },
};

/** gait of the walk and the run: stride half-length S, foot lift, share of the cycle in stance, heel kick.
 *  cycle = ground covered by one full cycle (two steps) without the planted foot sliding: 2 S / stance. */
export const GAIT = {
  walk: { S: 12, lift: 4.5, st: 0.56, kick: 2 },
  run: { S: 15, lift: 7, st: 0.38, kick: 9 },
};
for (const k in GAIT) GAIT[k].cycle = 2 * GAIT[k].S / GAIT[k].st;

const TAU = Math.PI * 2;
const smooth = (u) => u * u * (3 - 2 * u);

/** foot of a gait cycle: phase 0..1 -> [x, y]; stance = share of the cycle on the ground */
function gaitFoot(ph, S, lift, stance, kick = 0) {
  ph = ((ph % 1) + 1) % 1;
  if (ph < stance) return [S - 2 * S * (ph / stance), 0];
  const u = (ph - stance) / (1 - stance);
  return [-S + 2 * S * smooth(u), lift * Math.sin(Math.PI * u) + kick * Math.sin(Math.PI * Math.min(1, u * 1.7)) * (1 - u)];
}
/** toe tilt of a gait foot (radians, + = toe down) */
function gaitTilt(ph, stance) {
  ph = ((ph % 1) + 1) % 1;
  if (ph < stance) { const u = ph / stance; return u > 0.7 ? (u - 0.7) * 1.4 : (u < 0.15 ? -0.25 * (1 - u / 0.15) : 0); }
  const u = (ph - stance) / (1 - stance);
  return 0.5 * (1 - u) - 0.3 * u;
}

/**
 * The pose of frame i of a clip.
 * @param {string} clip @param {number} i
 * @returns {{hip:number[], lean:number, feet:{front:number[], back:number[]}, tilt:{front:number, back:number},
 *            arms:{front:{sh:number, el:number}, back:{sh:number, el:number}}, coat:{flare:number, lift:number, sway:number}, head:number}}
 */
export function poseOf(clip, i) {
  const n = CLIPS[clip].n, ph = i / n;
  const P = { hip: [0, 36], lean: 0.04, feet: { front: [4.5, 0], back: [-4.5, 0] }, tilt: { front: 0, back: 0 },
    arms: { front: { sh: 0.12, el: 0.25 }, back: { sh: -0.08, el: 0.2 } }, coat: { flare: 0.1, lift: 0, sway: 0 }, head: 0 };
  if (clip === 'idle') {
    const b = Math.sin(TAU * ph);
    P.hip = [0, 35.8 + 0.45 * b];
    P.arms.front.sh = 0.12 + 0.04 * b; P.arms.back.sh = -0.08 - 0.03 * b;
    P.coat.sway = 0.4 * b; P.head = 0.03 * b;
  } else if (clip === 'walk' || clip === 'run') {
    const run = clip === 'run';
    const { S, lift, st, kick } = GAIT[clip];
    P.feet.front = gaitFoot(ph, S, lift, st, kick);
    P.feet.back = gaitFoot(ph + 0.5, S, lift, st, kick);
    P.tilt.front = gaitTilt(ph, st); P.tilt.back = gaitTilt(ph + 0.5, st);
    const c2 = Math.cos(2 * TAU * ph);
    P.hip = run ? [1.5, 32.8 + 1.5 * (1 - c2) / 2] : [0.5, 34.2 + 0.7 * (1 - c2) / 2];
    P.lean = run ? 0.22 : 0.07;
    const sw = Math.cos(TAU * ph) * (run ? 0.95 : 0.45);
    P.arms.front = { sh: -sw + (run ? 0.2 : 0.05), el: run ? 1.6 : 0.3 + (sw < 0 ? 0.25 : 0.05) };
    P.arms.back = { sh: sw + (run ? 0.2 : 0.0), el: run ? 1.6 : 0.3 + (sw > 0 ? 0.25 : 0.05) };
    P.coat = run ? { flare: 0.85 + 0.15 * Math.sin(2 * TAU * ph), lift: 3.5 + 1.8 * Math.sin(2 * TAU * ph + 1), sway: 1 }
      : { flare: 0.3 + 0.08 * Math.sin(2 * TAU * ph), lift: 0.6, sway: 0.5 * Math.sin(2 * TAU * ph) };
    P.head = run ? -0.12 : -0.02;
  } else if (clip === 'jump') {
    P.hip = [0, 38];
    P.feet = i === 0 ? { front: [6.5, 11], back: [-4, 4] } : { front: [5, 8], back: [-6.5, 9] };
    P.tilt = { front: 0.3, back: 0.6 };
    P.lean = 0.06;
    P.arms = i === 0 ? { front: { sh: 0.95, el: 0.8 }, back: { sh: -0.75, el: 0.4 } } : { front: { sh: 1.3, el: 0.6 }, back: { sh: -0.35, el: 0.5 } };
    P.coat = i === 0 ? { flare: 0.35, lift: -4, sway: 0 } : { flare: 0.6, lift: 1, sway: 0 };
  } else if (clip === 'fall') {
    P.hip = [0, 38];
    P.feet = i === 0 ? { front: [4.5, 2.5], back: [-6, 6] } : { front: [5.5, 1], back: [-5, 4] };
    P.tilt = { front: 0.2, back: 0.5 };
    P.lean = 0.02;
    P.arms = { front: { sh: 1.75 + 0.1 * i, el: 0.45 }, back: { sh: -1.3 - 0.1 * i, el: 0.3 } };
    P.coat = { flare: 0.7, lift: 6 + 2 * i, sway: 0 };
    P.head = 0.08;
  } else if (clip === 'land') {
    P.hip = i === 0 ? [0.5, 26] : [0.5, 31.5];
    P.lean = i === 0 ? 0.4 : 0.2;
    P.feet = { front: [8, 0], back: [-7, 0] };
    P.tilt = { front: 0, back: 0.25 };
    P.arms = i === 0 ? { front: { sh: 0.75, el: 0.95 }, back: { sh: -0.35, el: 0.5 } } : { front: { sh: 0.4, el: 0.6 }, back: { sh: -0.2, el: 0.35 } };
    P.coat = { flare: 0.2, lift: i === 0 ? -3 : -1, sway: 0 };
    P.head = 0.1;
  } else if (clip === 'crouch') {
    P.hip = [0.5, 22.5 + 0.4 * i];
    P.lean = 0.32;
    P.feet = { front: [8.5, 0], back: [-7.5, 0] };
    P.tilt = { front: 0, back: 0.45 };
    P.arms = { front: { sh: 0.6, el: 0.9 }, back: { sh: 0.3, el: 0.75 } };
    P.coat = { flare: 0.15, lift: -6, sway: 0 };
    P.head = 0.12;
  }
  return P;
}
