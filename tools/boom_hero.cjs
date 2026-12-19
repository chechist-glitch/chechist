#!/usr/bin/env node
/*
 * tools/boom_hero.cjs - the HERO clip of one explosion of the lab: a close, low camera (the blast a third to half of the
 * frame), first at real speed (2 s), then its first 0.75 s again at x4 slow motion, then the same blast in the game's
 * own shot. Two page loads (close camera / game camera); frames every 1/96 s for the first 0.75 s (the slow motion;
 * every 4th of them is also the real-speed clip), then every 1/24 s.
 *   node tools/boom_hero.cjs --boom gasolina [--name hero_gasolina] [--out ref/explosiones] [--slow 0.75] [--real 2]
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { buildHtml, parseArgs } = require('./build.cjs');
const { CHROMIUM_ARGS } = require('./shot.cjs');

const CLOSE = 'cam=zoom:1.3,y:2,shiftY:36,pitch:5,revealZoom:0,revealUp:0,revealPitch:0,opHit:0,opShoot:0';

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const { chromium } = require('playwright');
  const key = String(a.boom || 'gasolina'), name = a.name || `hero_${key}`;
  const T0 = Number(a.t0 || 1), slow = Number(a.slow || 0.75), real = Number(a.real || 2), game = Number(a.game || 1.5);
  const out = path.resolve(a.out || 'ref/explosiones'), work = path.resolve('out/booms/hero', key);
  fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(work, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-hero-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry: 'src/dev/boom_lab_entry.js', out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  const film = async (query, times, prefix) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 536 } })).newPage();
    page.on('pageerror', (e) => console.log('[page:exception] ' + (e.stack || e)));
    page.on('console', (m) => { if (m.type() === 'error') console.log('[page:error] ' + m.text()); });
    await page.goto(`file://${html}?manual=1&ui=0&boom=${key}&t0=${T0}&${query}&${a.query || ''}`, { waitUntil: 'load', timeout: 400000 });
    await page.waitForFunction(() => !!window.__ready, null, { timeout: 400000, polling: 200 });
    for (let i = 0; i < times.length; i++) {
      const st = await page.evaluate((t) => { window.__azahar.at(t); return window.__azahar.boom.stats(); }, T0 + times[i]);
      await page.screenshot({ path: path.join(work, `${prefix}${String(i).padStart(3, '0')}.png`) });
      if (i % 12 === 0) console.log(`[${key}] ${prefix} ${i}/${times.length} t=${times[i].toFixed(3)} draws=${st.drawCalls} lonchas=${st.lonchas} lights=${st.lights}`);
    }
    await page.close();
  };
  const tSlow = [], tReal = [];
  for (let t = -1 / 24; t < slow - 1e-6; t += 1 / 96) tSlow.push(+t.toFixed(5));
  for (let t = Math.ceil(slow * 24) / 24; t < real - 1e-6; t += 1 / 24) tReal.push(+t.toFixed(5));
  const tGame = [];
  for (let t = -1 / 24; t < game - 1e-6; t += 1 / 24) tGame.push(+t.toFixed(5));
  try {
    if (!a.skipClose) await film(CLOSE, [...tSlow, ...tReal], 'c');
    if (!a.skipGame) await film('', tGame, 'g');
  } finally { await browser.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
  // the sequences: real speed = every 4th slow frame + the rest; slow = all slow frames; game shot
  const seq = [];
  for (let i = 0; i < tSlow.length; i += 4) seq.push(`c${String(i).padStart(3, '0')}.png`);
  for (let i = 0; i < tReal.length; i++) seq.push(`c${String(tSlow.length + i).padStart(3, '0')}.png`);
  const lab = (file, text) => `file '${path.join(work, file)}'\nduration ${1 / 24}\n`;
  let list = '';
  for (const f of seq) list += lab(f);
  for (let i = 0; i < tSlow.length; i++) list += lab(`c${String(i).padStart(3, '0')}.png`);
  for (let i = 0; i < tGame.length; i++) list += lab(`g${String(i).padStart(3, '0')}.png`);
  fs.writeFileSync(path.join(work, 'list.txt'), list);
  const nR = seq.length, nS = tSlow.length;
  const tag = (txt, from, to) => `drawtext=text='${txt}':x=10:y=8:fontsize=18:fontcolor=white:box=1:boxcolor=black@0.55:enable='between(n,${from},${to})'`;
  const vf = [tag(`${key} - velocidad real`, 0, nR - 1), tag(`${key} - primer segundo x4`, nR, nR + nS - 1), tag(`${key} - plano de juego`, nR + nS, 99999)].join(',');
  const mp4 = path.join(out, `${name}.mp4`);
  for (const crf of [26, 30, 34]) {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(work, 'list.txt'), '-vf', vf, '-r', '24', '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
    if (fs.statSync(mp4).size < 2.4e6) break;
  }
  // strip: 6 moments of the slow motion
  const pick = [1, 6, 14, 26, 44, nS - 1].map((i) => path.join(work, `c${String(Math.min(nS - 1, i)).padStart(3, '0')}.png`));
  const strip = path.join(out, `${name}_tira.jpg`);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...pick.flatMap((p) => ['-i', p]), '-filter_complex',
    pick.map((_, k) => `[${k}]scale=640:-1[s${k}]`).join(';') + ';' + pick.map((_, k) => `[s${k}]`).join('') + 'xstack=inputs=6:layout=0_0|w0_0|w0+w1_0|0_h0|w0_h0|w0+w1_h0', '-q:v', '4', strip]);
  console.log(`[${key}] ${path.relative(process.cwd(), mp4)} ${(fs.statSync(mp4).size / 1e6).toFixed(2)} MB`);
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
