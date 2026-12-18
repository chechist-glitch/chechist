#!/usr/bin/env node
/*
 * tools/sound.cjs - the sound of Azahar, rendered offline (no sound card), to listen to and to film.
 *
 *   DEMO   node tools/sound.cjs demo --only action [--seconds 22] [--out out/sound] [--query "rain=0.8"]
 *          renders a scenario of src/dev/audio_entry.js (action | powers | street3d | full | stress ...) to
 *          <out>/<only>.wav and its analysis report to <out>/<only>.png, and prints the page's numbers.
 *   FILM   node tools/sound.cjs film --query "script=armas&ui=0" --seconds 24 [--fps 30] [--size 1280x720] [--gpu 1]
 *          [--out out/sound] [--name armas] [--from 0]
 *          [--setup "<js with A = window.__azahar>"] [--input "<body of (t) => actions>"] [--picks "0.2:arpon,3:poder-2"]
 *          plays the game deterministically (manual=1, like tools/play_shots.cjs), one frame every 1/fps s, while
 *          src/audio/game.js logs every call to the sound (sound=log); then renders that log on a fresh engine
 *          (OfflineAudioContext) and muxes frames and sound with ffmpeg into <out>/<name>.mp4.
 *          It also keeps <out>/<name>.log.json (the calls) and <out>/<name>_frames.
 *   REMIX  node tools/sound.cjs remix --name armas [--out out/sound]
 *          renders that log again with the sound as it is now (after a change of the mix) and muxes it with the
 *          same frames: no filming.
 * ffmpeg: --ffmpeg <path> or the FFMPEG environment variable, else 'ffmpeg' on the PATH.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { buildHtml, parseArgs } = require('./build.cjs');
const { CHROMIUM_ARGS } = require('./shot.cjs');

const GPU_ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--autoplay-policy=no-user-gesture-required'];

async function demo(args) {
  const { chromium } = require('playwright');
  const out = path.resolve(args.out || 'out/sound');
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-sound-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry: 'src/dev/audio_entry.js', out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  const only = args.only || 'action';
  try {
    const page = await (await browser.newContext({ viewport: { width: 1500, height: 950 } })).newPage();
    page.on('console', (m) => console.log(`[page:${m.type()}] ${m.text()}`));
    page.on('pageerror', (e) => console.log('[page:exception] ' + (e.stack || e)));
    const q = `only=${only}&wav=1` + (args.seconds ? `&seconds=${args.seconds}` : '') + (args.query ? '&' + args.query : '');
    await page.goto('file://' + html + '?' + q, { waitUntil: 'load', timeout: 300000 });
    await page.waitForFunction(() => !!window.__wav || !!window.__failed, null, { timeout: 600000, polling: 200 });
    const b64 = await page.evaluate(() => window.__wav);
    if (!b64) throw new Error('no render');
    fs.writeFileSync(path.join(out, only + '.wav'), Buffer.from(b64, 'base64'));
    await page.screenshot({ path: path.join(out, only + '.png') });
    const log = await page.evaluate(() => (document.getElementById('log') || {}).textContent || '');
    console.log(log);
    console.log('wrote ' + path.join(out, only + '.wav'));
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function film(args) {
  const { chromium } = require('playwright');
  const out = path.resolve(args.out || 'out/sound');
  const name = args.name || 'film';
  const frames = path.join(out, name + '_frames');
  fs.rmSync(frames, { recursive: true, force: true });
  fs.mkdirSync(frames, { recursive: true });
  const [w, h] = String(args.size || '1280x720').split('x').map(Number);
  const fps = +(args.fps || 30), seconds = +(args.seconds || 20), from = +(args.from || 0);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-film-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry: args.entry || 'src/dev/play_entry.js', out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: args.gpu && String(args.gpu) !== '0' ? GPU_ARGS : CHROMIUM_ARGS });
  try {
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
    page.on('console', (m) => { if (m.type() === 'error' || args.verbose) console.log(`[page:${m.type()}] ${m.text()}`); });
    page.on('pageerror', (e) => console.log('[page:exception] ' + (e.stack || e)));
    await page.goto('file://' + html + '?manual=1&sound=log&' + String(args.query || ''), { waitUntil: 'load', timeout: 300000 });
    await page.waitForFunction(() => !!window.__ready, null, { timeout: 300000, polling: 100 });
    // the film's own direction: a setup (weather...), an input script (t) => actions, weapon picks "t:id,t:id"
    await page.evaluate(([setup, input, picks]) => {
      const A = window.__azahar, game = A.game;
      if (setup) new Function('A', setup)(A);
      if (input) game.input.script = new Function('t', input);
      if (picks) {
        const list = picks.split(',').map((s) => { const [t, id] = s.split(':'); return [+t, id]; }).sort((a, b) => a[0] - b[0]);
        game.abilities.push({ name: 'film-picks', update() { while (list.length && list[0][0] <= game.time) game.arsenal.select(list.shift()[1]); } });
      }
    }, [args.setup || '', args.input || '', args.picks || '']);
    const n = Math.round(seconds * fps);
    const t0 = Date.now();
    for (let i = 0; i < n; i++) {
      const t = from + i / fps;
      await page.evaluate((tt) => window.__azahar.at(tt), t);
      await page.screenshot({ path: path.join(frames, `f${String(i).padStart(5, '0')}.png`) });
      if (i % 60 === 0) console.log(`[film] ${i}/${n} t=${t.toFixed(2)} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
    console.log('[film] rendering the sound ...');
    const info = await page.evaluate(async ([a, b]) => window.__sound.renderLog(a, b), [from, from + seconds]);
    console.log('[film] ' + info.report);
    const b64 = await page.evaluate(() => window.__sound.wav);
    const wav = path.join(out, name + '.wav');
    fs.writeFileSync(wav, Buffer.from(b64, 'base64'));
    // the log, to mix the same film again later (remix) without filming it
    fs.writeFileSync(path.join(out, name + '.log.json'), await page.evaluate(([a, b, f]) => JSON.stringify({ from: a, to: b, fps: f, log: window.__sound.log }), [from, from + seconds, fps]));
    mux(args, frames, fps, wav, path.join(out, name + '.mp4'));
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Frames + sound -> mp4. */
function mux(args, frames, fps, wav, mp4) {
  const ff = args.ffmpeg || process.env.FFMPEG || 'ffmpeg';
  execFileSync(ff, ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(frames, 'f%05d.png'), '-i', wav,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-shortest', mp4], { stdio: 'inherit' });
  console.log('wrote ' + mp4);
}

/** REMIX: a filmed log rendered again with the mix as it is now, muxed with the same frames. */
async function remix(args) {
  const { chromium } = require('playwright');
  const out = path.resolve(args.out || 'out/sound'), name = args.name || 'film';
  const meta = JSON.parse(fs.readFileSync(path.join(out, name + '.log.json'), 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-remix-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry: 'src/dev/audio_entry.js', out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  try {
    const page = await (await browser.newContext()).newPage();
    page.on('pageerror', (e) => console.log('[page:exception] ' + (e.stack || e)));
    page.on('console', (m) => console.log(`[page:${m.type()}] ${m.text()}`));
    await page.goto('file://' + html + '?only=remix', { waitUntil: 'load', timeout: 300000 });
    await page.evaluate((m) => { window.__remix = m; }, meta);
    await page.waitForFunction(() => !!window.__wav, null, { timeout: 600000, polling: 200 });
    const wav = path.join(out, name + '.wav');
    fs.writeFileSync(wav, Buffer.from(await page.evaluate(() => window.__wav), 'base64'));
    mux(args, path.join(out, name + '_frames'), meta.fps, wav, path.join(out, name + '.mp4'));
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

async function main() {
  const mode = process.argv[2];
  const args = parseArgs(process.argv.slice(3));
  if (mode === 'demo') await demo(args);
  else if (mode === 'film') await film(args);
  else if (mode === 'remix') await remix(args);
  else { console.log('usage: node tools/sound.cjs demo|film [options] (see the header)'); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
