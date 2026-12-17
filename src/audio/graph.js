// AZAHAR audio - small Web Audio helpers shared by the engine modules: node factories, click-free envelopes,
// smoothed parameters and the exact make-up gain of DynamicsCompressorNode.
//
// AUTOMATION RULES followed everywhere (they keep a live AudioContext and an OfflineAudioContext identical):
//  - a parameter driven by the game state is ONLY ever touched with setTargetAtTime (class Smooth);
//  - a parameter with a scheduled envelope gets explicit anchors (setValueAtTime) before every ramp, and a
//    ramp is never scheduled after a setTargetAtTime on the same parameter;
//  - `.value = x` is only used while a node is being built, never afterwards.

/** How far ahead of the clock musical / ambient events are scheduled, seconds. */
export const LOOKAHEAD = 0.3;

/**
 * @param {BaseAudioContext} ctx @param {number} [value]
 * @returns {GainNode}
 */
export function gain(ctx, value = 1) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

/**
 * A BiquadFilterNode. NOTE: for 'lowpass' / 'highpass' the Web Audio Q is a resonance in dB:
 * -3 = Butterworth (no bump), 0 = slight bump; for the other types it is the usual linear Q.
 * @param {BaseAudioContext} ctx
 * @param {BiquadFilterType} type
 * @param {number} freq
 * @param {number} [q]
 * @param {number} [gainDb]
 * @returns {BiquadFilterNode}
 */
export function biquadNode(ctx, type, freq, q, gainDb) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = Math.min(freq, ctx.sampleRate * 0.45);
  f.Q.value = q === undefined ? (type === 'lowpass' || type === 'highpass' ? -3 : 1) : q;
  if (gainDb !== undefined) f.gain.value = gainDb;
  return f;
}

/** Stand-in for AudioParam where StereoPannerNode does not exist. */
const NO_PARAM = {
  value: 0,
  setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {},
  setTargetAtTime() {}, setValueCurveAtTime() {}, cancelScheduledValues() {},
};

/**
 * A StereoPannerNode; on browsers without it, a plain GainNode with a dummy `.pan` (the sound stays centred).
 * @param {BaseAudioContext} ctx @param {number} [pan] -1..1
 * @returns {StereoPannerNode}
 */
export function panner(ctx, pan = 0) {
  if (typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    return p;
  }
  const g = /** @type {any} */ (ctx.createGain());
  g.pan = NO_PARAM;
  return g;
}

/**
 * Connects nodes in series and returns the last one. An array element fans out / in: chain(a, [b, c], d)
 * connects a -> b -> d and a -> c -> d.
 * @param {...(AudioNode | AudioNode[])} nodes
 * @returns {AudioNode}
 */
export function chain(...nodes) {
  for (let i = 0; i + 1 < nodes.length; i++) {
    const from = Array.isArray(nodes[i]) ? nodes[i] : [nodes[i]];
    const to = Array.isArray(nodes[i + 1]) ? nodes[i + 1] : [nodes[i + 1]];
    for (const a of from) for (const b of to) a.connect(b);
  }
  const last = nodes[nodes.length - 1];
  return Array.isArray(last) ? last[0] : last;
}

/**
 * Wraps raw channel data in an AudioBuffer.
 * @param {BaseAudioContext} ctx
 * @param {Float32Array | Float32Array[]} channels  one array = mono
 * @param {number} [sampleRate]  rate of the data (default: the context rate)
 * @returns {AudioBuffer}
 */
export function toBuffer(ctx, channels, sampleRate) {
  const list = Array.isArray(channels) ? channels : [channels];
  const buf = ctx.createBuffer(list.length, list[0].length, sampleRate || ctx.sampleRate);
  for (let c = 0; c < list.length; c++) buf.getChannelData(c).set(list[c]);
  return buf;
}

/**
 * Percussive envelope on a gain parameter whose resting value is 0: linear attack to `peak`, then an
 * exponential fall towards 0 with time constant `tau`. Returns the time at which the level is below -60 dB.
 * @param {AudioParam} param @param {number} t  start time
 * @param {number} peak @param {number} attack  seconds @param {number} tau  seconds
 * @returns {number}
 */
export function envPerc(param, t, peak, attack, tau) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setTargetAtTime(0, t + attack, tau);
  return t + attack + tau * 7;
}

/**
 * Attack / hold / release envelope with linear ramps on a gain parameter whose resting value is 0.
 * @param {AudioParam} param @param {number} t @param {number} peak
 * @param {number} attack @param {number} hold @param {number} release
 * @returns {number} end time (level is exactly 0 from there on)
 */
export function envAHR(param, t, peak, attack, hold, release) {
  param.setValueAtTime(0, t);
  param.linearRampToValueAtTime(peak, t + attack);
  param.setValueAtTime(peak, t + attack + hold);
  param.linearRampToValueAtTime(0, t + attack + hold + release);
  return t + attack + hold + release;
}

/**
 * A parameter that follows game state: set() schedules a setTargetAtTime only when the target really changed,
 * so calling it every frame is free.
 */
export class Smooth {
  /**
   * @param {AudioParam} param
   * @param {number} value   initial value (written to param.value)
   * @param {number} tau     default smoothing time constant, seconds
   * @param {number} [eps]   smallest change worth scheduling (absolute; default 0.0005)
   */
  constructor(param, value, tau, eps = 0.0005) {
    this.param = param;
    this.tau = tau;
    this.eps = eps;
    this.target = value;
    param.value = value;
  }

  /**
   * @param {number} value  new target
   * @param {number} now    engine time
   * @param {number} [tau]  override of the time constant
   */
  set(value, now, tau) {
    if (!(Math.abs(value - this.target) > this.eps)) return;
    this.target = value;
    this.param.setTargetAtTime(value, now, tau || this.tau);
  }
}

/**
 * The make-up gain DynamicsCompressorNode applies on its own (it depends only on threshold, knee and ratio).
 * This reproduces the algorithm of the Web Audio specification / the Blink, Gecko and WebKit kernel, so the
 * engine can divide it out again and keep unity gain below the threshold.
 * @param {number} threshold  dB
 * @param {number} knee       dB
 * @param {number} ratio
 * @returns {number} linear gain
 */
export function compressorMakeup(threshold, knee, ratio) {
  const toLin = (db) => Math.pow(10, db / 20);
  const toDb = (x) => 20 * Math.log10(x);
  const linearThreshold = toLin(threshold);
  const kneeThresholdDb = threshold + knee;
  const kneeThreshold = toLin(kneeThresholdDb);
  const slope = 1 / ratio;
  const kneeCurve = (x, k) => (x < linearThreshold ? x : linearThreshold + (1 - Math.exp(-k * (x - linearThreshold))) / k);
  const slopeAt = (x, k) => {
    if (x < linearThreshold) return 1;
    const x2 = x * 1.001;
    return (toDb(kneeCurve(x2, k)) - toDb(kneeCurve(x, k))) / (toDb(x2) - toDb(x));
  };
  let minK = 0.1, maxK = 10000, k = 5;
  for (let i = 0; i < 15; i++) {
    if (slopeAt(kneeThreshold, k) < slope) maxK = k; else minK = k;
    k = Math.sqrt(minK * maxK);
  }
  const yKneeThresholdDb = toDb(kneeCurve(kneeThreshold, k));
  const saturate = (x) => (x < kneeThreshold ? kneeCurve(x, k) : toLin(yKneeThresholdDb + slope * (toDb(x) - kneeThresholdDb)));
  return Math.pow(1 / saturate(1), 0.6);
}

/**
 * Transfer curve of the final safety ceiling (WaveShaperNode): exactly linear up to `knee`, then a tanh
 * shoulder that never exceeds `ceiling`.
 * @param {number} knee     e.g. 0.6
 * @param {number} ceiling  e.g. 0.88
 * @param {number} [points]
 * @returns {Float32Array}
 */
export function ceilingCurve(knee, ceiling, points = 8193) {
  const curve = new Float32Array(points);
  const span = ceiling - knee;
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1)) * 2 - 1;
    const a = Math.abs(x);
    curve[i] = a <= knee ? x : Math.sign(x) * (knee + span * Math.tanh((a - knee) / span));
  }
  return curve;
}
