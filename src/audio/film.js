// AZAHAR audio - renders a LOG of calls to the sound (what src/audio/game.js records in a capture, sound=log) on a
// fresh engine, offline: the sound of a film, in time with its frames. Used by game.js (sound.renderLog) and by
// src/dev/audio_entry.js (only=remix: the same log again after the mix has changed, without filming it again).

import { createAudio } from './audio.js';
import { wavBase64 } from './wav.js';

/** Seconds rendered before `from`, so the engine's fade-in and the long loops are settled when the film starts. */
const PREROLL = 2.5;

/**
 * @param {{t: number, call: Array}[]} log   the calls, with the game time of each
 * @param {number} from  @param {number} to   the film's span, game seconds
 * @param {{seed?: number, sampleRate?: number}} [o]
 * @returns {Promise<{wav: string, report: string, peakDb: number}>}  wav: 16-bit stereo, base64
 */
export async function renderLog(log, from, to, o = {}) {
  const sr = o.sampleRate || 48000;
  const script = [];
  for (const e of log) {
    // before the film: the state (emitters, settings) without the one-shots
    if (e.t < from - PREROLL) { if (e.call[0] !== 'trigger') script.push({ t: 0, call: e.call }); }
    else if (e.t <= to) script.push({ t: e.t - from + PREROLL, call: e.call });
  }
  const fresh = createAudio({ seed: o.seed === undefined ? 7 : o.seed });
  const res = await fresh.renderOffline(to - from + PREROLL, script, { sampleRate: sr, fresh: true });
  const i0 = Math.floor(PREROLL * sr);
  const L = res.left.subarray(i0), R = res.right.subarray(i0);
  let pk = 0;
  for (let i = 0; i < L.length; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  const peakDb = 20 * Math.log10(pk + 1e-9);
  return { wav: wavBase64(L, R, sr), peakDb, report: `${script.length} calls, ${(L.length / sr).toFixed(1)} s, peak ${peakDb.toFixed(1)} dBFS` };
}
