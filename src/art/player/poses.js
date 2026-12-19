// AZAHAR art - player: the POSES. A pose is a 2D skeleton seen from the side, facing right (+x), feet origin:
// hip position, torso lean, where each foot is (the legs are solved by two-bone IK, knees forward), arm angles
// (forward kinematics, or IK to the gun when aiming, or IK to hand targets: P.hands, for holds), and how the coat
// moves (flare = how far the tail swings back, lift = how far the hem rises). P.spin turns the whole drawing about
// P.pivot (a flip, a roll: drawn turned, texel by texel, never a rotated sprite); P.sling puts the carbine on the
// back (hands busy). Pure numbers; character.js draws them. The climbing numbers below (HANG, MANTLE, CLIMB) are
// shared with the controller (src/game/player.js), so the hands land exactly on what is held.
//
// SIZE: poses are authored in DESIGN px (the figure 74 tall) and drawn at SCALE: the character stands 58 px in the
// world (a door of 68 clears the head by a little, as 2.05 m does 1.75 m). The cels rasterise the shapes straight at
// that size (raster.js, scale) - native texels, not a shrunk picture. Everything exported for the game (HANG,
// MANTLE, CLIMB, GAIT_CYCLE, BODY) is in WORLD px.

/** design px -> world px */
export const SCALE = 58 / 74;

export const BONES = { thigh: 17.5, shin: 17, ankle: 2.5, upper: 12.5, fore: 12 };

/** animation clips: name -> number of frames (and seconds per frame for the time-driven ones); aim: false = the
 *  hands are busy (no aiming version of the arms) */
export const CLIPS = {
  idle: { n: 6, fps: 4 }, walk: { n: 8 }, run: { n: 8 }, jump: { n: 2 }, fall: { n: 2 }, land: { n: 2 }, crouch: { n: 2, fps: 2 },
  skid: { n: 2 }, crouchWalk: { n: 6 }, slide: { n: 2, aim: false }, longJump: { n: 2 }, flip: { n: 8, aim: false },
  roll: { n: 8, aim: false }, wallSlide: { n: 2, aim: false }, wallJump: { n: 2 }, hang: { n: 4, fps: 2.5, aim: false },
  shimmy: { n: 4, aim: false }, mantle: { n: 6, aim: false }, climb: { n: 6, aim: false },
  // seated on a stool: one 8 s cycle of gestures (frame = seconds); standing up from it
  sit: { n: 8, aim: false }, standUp: { n: 4, aim: false },
};
/** the seated pose: the seat's height above the feet (design px) when the caller gives none */
export const SEAT = 38;

// the climbing numbers in design px (the poses use these) ...
const HANG_D = { x: 10, y: 86 };
const MANTLE_D = { h: [86, 72, 58, 44, 30, 16], cx: [10, 10, 10, 8, 2, -5], over: 12 };
const CLIMB_D = { cycle: 30, hx: 8 };
// ... and in world px for the controller
/** hanging: the hands (on the edge) relative to the feet */
export const HANG = { x: HANG_D.x * SCALE, y: HANG_D.y * SCALE };
/** pulling up over an edge, frame by frame: height of the edge above the feet (h) and how far ahead of the body it is
 *  (cx; the body goes over it: 10 = against the wall, < 0 = already on top). The controller steps the body so the
 *  hands stay on the edge; it ends standing MANTLE.over px past the edge. */
export const MANTLE = { h: MANTLE_D.h.map((v) => v * SCALE), cx: MANTLE_D.cx.map((v) => v * SCALE), over: MANTLE_D.over * SCALE };
/** ladders and pipes: distance climbed per cycle (two hand-overs), how far ahead of the body the hands hold */
export const CLIMB = { cycle: CLIMB_D.cycle * SCALE, hx: CLIMB_D.hx * SCALE };
/** the body in world px (feet origin, facing right): height, chest, the hand of a hanging arm, the aiming shoulder */
export const BODY = { h: 58, chest: 46 * SCALE, hand: HANG.y, shoulder: [1.9, 44.5] };   // shoulder of the idle pose (per frame: sheet.shoulder)

/** gait of the walk and the run: stride half-length S, foot lift, share of the cycle in stance, heel kick.
 *  cycle = ground covered by one full cycle (two steps) without the planted foot sliding: 2 S / stance. */
export const GAIT = {
  walk: { S: 12, lift: 4.5, st: 0.56, kick: 2 },
  run: { S: 16, lift: 8.5, st: 0.36, kick: 11 },
};
for (const k in GAIT) GAIT[k].cycle = 2 * GAIT[k].S / GAIT[k].st;
/** world px covered by one gait cycle (the controller's walkCycle / runCycle / crouchCycle: the feet do not slide) */
export const GAIT_CYCLE = { walk: GAIT.walk.cycle * SCALE, run: GAIT.run.cycle * SCALE, crouch: 2 * 8 / 0.55 * SCALE };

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
 * @param {string} clip @param {number} i  @param {{seat?: number}} [o]  seat: the height of the seat above the feet (design
 *        px) for 'sit' and 'standUp'
 * @returns {{hip:number[], lean:number, feet:{front:number[], back:number[]}, tilt:{front:number, back:number},
 *            arms:{front:{sh:number, el:number}, back:{sh:number, el:number}}, coat:{flare:number, lift:number, sway:number}, head:number}}
 */
export function poseOf(clip, i, o = {}) {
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
    P.lean = run ? 0.3 : 0.08;
    const sw = Math.cos(TAU * ph) * (run ? 1.15 : 0.5);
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
  } else if (clip === 'crouchWalk') {
    // low steps under something: short stride, the hips bob a little
    P.feet.front = gaitFoot(ph, 8, 3.5, 0.55); P.feet.back = gaitFoot(ph + 0.5, 8, 3.5, 0.55);
    P.feet.front[0] += 1; P.feet.back[0] += 1;
    P.tilt.front = gaitTilt(ph, 0.55); P.tilt.back = gaitTilt(ph + 0.5, 0.55);
    P.hip = [0.5, 22.5 + 0.6 * (1 - Math.cos(2 * TAU * ph)) / 2];
    P.lean = 0.36;
    const sw = Math.cos(TAU * ph) * 0.3;
    P.arms = { front: { sh: 0.6 - sw, el: 0.9 }, back: { sh: 0.3 + sw, el: 0.75 } };
    P.coat = { flare: 0.2, lift: -6, sway: 0.5 * Math.sin(2 * TAU * ph) };
    P.head = 0.1;
  } else if (clip === 'skid') {
    // braking hard: heels dug in ahead, the body thrown back, arms out
    P.hip = [-3 + i, 30.5 + i];
    P.lean = -0.34 + 0.08 * i;
    P.feet = { front: [13, 0], back: [-5, 0] };
    P.tilt = { front: -0.4, back: 0.5 };
    P.arms = { front: { sh: 1.15, el: 0.45 }, back: { sh: -0.95, el: 0.55 } };
    P.coat = { flare: 0.05, lift: 3, sway: 2.5 };
    P.head = 0.05;
  } else if (clip === 'slide') {
    // on the hip: the front leg out along the ground, the back one folded, a hand trailing, the coat flying
    P.hip = [-4, 13 + 0.6 * i];
    P.lean = -0.82;
    P.feet = { front: [21, 1], back: [4, 0] };
    P.tilt = { front: -0.5, back: 0.3 };
    P.hands = { back: [-17, 2.5 + 0.5 * i] };
    P.arms.front = { sh: 1.45, el: 0.55 };
    P.coat = { flare: 1, lift: 6, sway: 0 };
    P.head = 0.34;
  } else if (clip === 'longJump') {
    // the long jump off the sprint: stretched out, arms reaching, then the legs come through for the landing
    P.hip = [0, 38];
    if (i === 0) {
      P.lean = 0.5; P.feet = { front: [11, 20], back: [-15, 15] }; P.tilt = { front: 0.2, back: 0.9 };
      P.arms = { front: { sh: 2.3, el: 0.3 }, back: { sh: 1.9, el: 0.4 } }; P.coat = { flare: 0.95, lift: 6, sway: 0 }; P.head = -0.25;
    } else {
      P.lean = 0.25; P.feet = { front: [14, 10], back: [6, 6] }; P.tilt = { front: -0.2, back: 0.3 };
      P.arms = { front: { sh: 0.9, el: 0.4 }, back: { sh: 0.5, el: 0.5 } }; P.coat = { flare: 0.75, lift: 8, sway: 0 }; P.head = -0.05;
    }
  } else if (clip === 'flip') {
    // the double jump: tucked (knees to the chest, hands on the shins), turning forward a full circle
    P.hip = [-1, 36]; P.lean = 0.6;
    P.feet = { front: [8, 25], back: [5, 23] }; P.tilt = { front: 0.5, back: 0.7 };
    P.hands = { front: [12, 35], back: [10, 33] };
    P.coat = { flare: 0.5, lift: 8, sway: 0 }; P.head = 0.3;
    P.spin = -TAU * i / n; P.pivot = [3, 40]; P.sling = true;
  } else if (clip === 'roll') {
    // the roll out of a long fall: a ball turning forward over the shoulder
    P.hip = [-2, 20]; P.lean = 1.1;
    P.feet = { front: [7, 8], back: [3, 6.5] }; P.tilt = { front: 0.6, back: 0.8 };
    P.hands = { front: [12, 13], back: [9, 11] };
    P.coat = { flare: 0.2, lift: 2, sway: 0 }; P.head = 0.8;
    P.spin = -TAU * i / n; P.pivot = [4, 23]; P.sling = true;
  } else if (clip === 'wallSlide') {
    // facing the wall (its face at +10): a hand and a foot pressed on it, leaning away, sliding down
    P.hip = [-1.5, 37 - i]; P.lean = -0.18;
    P.feet = { front: [10, 16 + i], back: [1, 3] }; P.tilt = { front: -0.9, back: 0.5 };
    P.hands = { front: [11, 64 + i] }; P.arms.back = { sh: -0.6, el: 0.5 };
    P.coat = { flare: 0.2, lift: 7, sway: 0 }; P.head = -0.2; P.sling = true;
  } else if (clip === 'wallJump') {
    // kicking off: the wall behind (-10), the body stretched away from it
    P.hip = [2, 38]; P.lean = i === 0 ? 0.35 : 0.2;
    P.feet = i === 0 ? { front: [7, 18], back: [-11, 8] } : { front: [6, 12], back: [-6, 6] };
    P.tilt = { front: 0.3, back: 1.0 };
    P.arms = i === 0 ? { front: { sh: 2.5, el: 0.3 }, back: { sh: -1.3, el: 0.4 } } : { front: { sh: 1.6, el: 0.6 }, back: { sh: -0.6, el: 0.5 } };
    P.coat = { flare: 0.8, lift: 5, sway: 0 }; P.head = -0.2;
  } else if (clip === 'hang' || clip === 'shimmy') {
    // hanging from an edge by the hands (HANG): the legs swing a little; along the edge the hands walk over
    const sw = clip === 'hang' ? Math.sin(TAU * ph) : 0.4 * Math.sin(TAU * ph), s2 = clip === 'shimmy' ? Math.sin(TAU * ph) : 0;
    P.hip = [0.5 + sw * 1.2, 41.5]; P.lean = -0.06;
    P.feet = { front: [4 + 2.5 * sw, 5], back: [-1 + 2 * sw, 7] }; P.tilt = { front: 0.7, back: 0.9 };
    P.hands = { front: [HANG_D.x + 2 + 3 * s2, HANG_D.y], back: [HANG_D.x - 3 + 3 * Math.sin(TAU * ph - 1.6), HANG_D.y] };
    P.coat = { flare: 0.15, lift: -2, sway: sw }; P.head = -0.3; P.sling = true;
  } else if (clip === 'mantle') {
    // up over an edge MANTLE.h[i] above the feet and MANTLE.cx[i] ahead: hands on it, then a knee, then a foot
    const h = MANTLE_D.h[i], cx = MANTLE_D.cx[i];
    const K = [
      { hip: [0.5, 41.5], lean: -0.06, f: [4, 5], b: [-1, 7], tf: 0.7, tb: 0.9, lift: -2, head: -0.3 },   // hang
      { hip: [1, 37], lean: 0.05, f: [9, 15], b: [1, 4], tf: -0.3, tb: 0.8, lift: 0, head: -0.15 },        // pull, a foot on the wall
      { hip: [1, 33], lean: 0.4, f: [10, 27], b: [0, 6], tf: -0.2, tb: 0.8, lift: 2, head: 0 },            // chest over, knee up
      { hip: [3, 35], lean: 0.75, f: [12, 44], b: [-2, 12], tf: 0.2, tb: 0.9, lift: 4, head: 0.15 },       // the knee comes over
      { hip: [2, 41], lean: 0.55, f: [6, 30], b: [-5, 16], tf: 0, tb: 0.9, lift: 3, head: 0.05 },          // a foot on top, push
      { hip: [0, 46], lean: 0.25, f: [2, 16], b: [-7, 12], tf: 0, tb: 0.6, lift: 1, head: 0 },             // standing up on it
    ][i];
    P.hip = K.hip; P.lean = K.lean; P.feet = { front: K.f, back: K.b }; P.tilt = { front: K.tf, back: K.tb };
    P.hands = i < 5 ? { front: [cx + 1.5, h], back: [cx - 1.5, h] } : { front: [cx + 3, h] };
    if (i === 5) P.arms.back = { sh: -0.5, el: 0.6 };
    P.coat = { flare: 0.25, lift: K.lift, sway: 0 }; P.head = K.head; P.sling = true;
  } else if (clip === 'sit' || clip === 'standUp') {
    // seated on a stool: the hips on the seat, the feet on its footrest (a high stool) or on the floor, the carbine on
    // the back. While WAITING (sit, i = seconds of an 8 s cycle): breathing all along, the foot tapping, the bowl
    // lifted and the noodles slurped, a look down at the travel device on the chest. STANDING UP (standUp, 4 keys):
    // seated - the weight forward over the feet, hands on the knees (anticipation) - the push up - up, a small stretch.
    const S = o.seat === undefined ? SEAT : o.seat, fy = Math.max(0, S - 26);
    const rest = { hip: [-2.5, S + 3.5], lean: 0.14, front: [8.5, fy], back: [3, fy ? fy + 1 : 0], hf: [9, S + 3.5], hb: [7, S + 2.5], head: 0.08 };
    P.coat = { flare: 0.05, lift: -3, sway: 0 }; P.sling = true; P.tilt = { front: 0, back: 0.2 };
    if (clip === 'sit') {
      const t = ((i % 8) + 8) % 8, win = (a, b) => { const r = 0.35; return smooth(Math.max(0, Math.min(1, (t - a) / r))) * smooth(Math.max(0, Math.min(1, (b - t) / r))); };
      const br = Math.sin(TAU * t / 3.2);
      P.hip = [rest.hip[0], rest.hip[1] + 0.5 * br]; P.lean = rest.lean + 0.02 * br; P.head = rest.head;
      P.feet = { front: [...rest.front], back: [...rest.back] };
      let hf = [...rest.hf], hb = [...rest.hb];
      // the foot taps
      const tap = win(0, 2.2) * Math.max(0, Math.sin(TAU * t * 2.2));
      P.tilt.front = -0.4 * tap; P.feet.front[1] += 1.4 * tap;
      // the bowl up to the chin, the chopsticks to the mouth twice
      const sl = win(2.2, 5);
      if (sl > 0) {
        const up = Math.max(0, Math.sin(TAU * (t - 2.4) / 1.3));
        hb = [hb[0] + (8.5 - hb[0]) * sl, hb[1] + (S + 13 - hb[1]) * sl];
        hf = [hf[0] + (6.5 + 3 * (1 - up) - hf[0]) * sl, hf[1] + (S + 14 + 11 * up - hf[1]) * sl];
        P.head = rest.head + (0.22 - 0.14 * up) * sl;
        if (sl > 0.5) P.bowl = true;
      }
      // a look down at the travel device on the chest, a hand on it
      const wa = win(5.2, 7.2);
      if (wa > 0) { hf = [hf[0] + (4.6 - hf[0]) * wa, hf[1] + (S + 17 - hf[1]) * wa]; P.head = P.head + 0.4 * wa; P.lean += 0.06 * wa; }
      P.hands = { front: hf, back: hb };
    } else {
      const K = [
        rest,
        { hip: [-0.5, S + 3], lean: 0.66, front: [6, 0], back: [-1, 0], hf: [8, S + 1.5], hb: [6, S + 1], head: 0.12 },
        { hip: [0.5, (S + 36) / 2 + 6], lean: 0.4, front: [5, 0], back: [-3, 0], head: 0 },
        { hip: [0, 37.6], lean: -0.06, front: [4.5, 0], back: [-4.5, 0], head: -0.08 },
      ][i];
      P.hip = K.hip; P.lean = K.lean; P.feet = { front: K.front, back: K.back }; P.head = K.head;
      if (K.hf) P.hands = { front: K.hf, back: K.hb };
      else { P.arms = i === 2 ? { front: { sh: -0.4, el: 0.5 }, back: { sh: -0.6, el: 0.4 } } : { front: { sh: 0.15, el: 0.25 }, back: { sh: -0.1, el: 0.2 } }; P.sling = i < 3; }
      if (i >= 2) P.coat = { flare: 0.2, lift: 1, sway: 0 };
    }
  } else if (clip === 'climb') {
    // a ladder or a pipe, side on: hand over hand, the opposite foot pushing
    const s = Math.sin(TAU * ph), c = Math.cos(TAU * ph);
    P.hip = [-1, 40 + 1.2 * c]; P.lean = 0.12;
    P.hands = { front: [CLIMB_D.hx, 74 + 7 * s], back: [CLIMB_D.hx - 1, 74 - 7 * s] };
    P.feet = { front: [CLIMB_D.hx - 2, 14 - 7 * s], back: [CLIMB_D.hx - 3, 14 + 7 * s] };
    P.tilt = { front: 0.1, back: 0.1 };
    P.coat = { flare: 0.15, lift: 0, sway: 0.5 * s }; P.head = -0.2; P.sling = true;
  }
  return P;
}
