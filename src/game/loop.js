// AZAHAR game - FIXED-STEP game loop. The simulation always advances in steps of exactly `step` seconds (default
// 1/120), whatever the display rate, so jumps are the same height at 30, 60 or 144 fps and a recorded input
// script replays exactly. Rendering happens once per animation frame with `alpha` = how far we are between the
// last two steps (0..1), for systems that want to interpolate.
//
//   const loop = createLoop({ step: 1 / 120, update(dt, t) { ... }, render(t, alpha, frameDt) { ... } });
//   loop.start();          // requestAnimationFrame driven
//   loop.advance(0.5);     // or drive it by hand (captures): runs the steps of 0.5 s and nothing else
//   loop.timeScale = 0.25; // slow motion in real time (start() only: advance() is always simulation seconds)

/**
 * @param {Object} o
 * @param {number} [o.step=1/120]     simulation step, seconds
 * @param {number} [o.maxSteps=12]    most steps per animation frame (a long stall does not snowball)
 * @param {(dt:number, t:number) => void} o.update   one simulation step; t = simulation time after the step
 * @param {(t:number, alpha:number, frameDt:number) => void} [o.render]
 */
export function createLoop(o) {
  const step = o.step || 1 / 120, maxSteps = o.maxSteps || 12;
  let acc = 0, last = 0, raf = 0;
  const loop = {
    step,
    /** simulation time, seconds */
    t: 0,
    /** number of steps run so far */
    steps: 0,
    running: false,
    /** simulation seconds per real second while start()ed (1 = normal; < 1 slow motion) */
    timeScale: 1,
    /** Run the simulation steps that fit in `seconds` (plus what was left over before). Returns the steps run. */
    advance(seconds) {
      acc += Math.max(0, seconds);
      let n = 0;
      while (acc >= step - 1e-9 && n < maxSteps * 1000) {
        acc -= step;
        loop.t += step;
        loop.steps++;
        o.update(step, loop.t);
        n++;
      }
      return n;
    },
    start() {
      if (loop.running) return;
      loop.running = true;
      last = performance.now();
      const frame = (now) => {
        if (!loop.running) return;
        const fdt = Math.min(0.25, (now - last) / 1000);
        last = now;
        acc = Math.min(acc, step * maxSteps);
        loop.advance(Math.min(fdt, step * maxSteps) * Math.max(0, loop.timeScale));
        if (o.render) o.render(loop.t, acc / step, fdt);
        raf = requestAnimationFrame(frame);
      };
      raf = requestAnimationFrame(frame);
    },
    stop() { loop.running = false; cancelAnimationFrame(raf); },
  };
  return loop;
}
