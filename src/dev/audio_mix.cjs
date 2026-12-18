#!/usr/bin/env node
/*
 * src/dev/audio_mix.cjs - renders the game's sound offline in headless Chromium (src/dev/audio_entry.js, only=game:<scene>)
 * and writes, per scene, a WAV, an MP3 (ffmpeg) and the report (waveform + spectrogram) into out/sonido/.
 *
 *   node src/dev/audio_mix.cjs [calle locales combate musica]
 *
 * Nobody can hear a headless browser: these files are for the owner's ears and the spectrograms for ours.
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { buildHtml } = require('../../tools/build.cjs');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'out', 'sonido');

(async () => {
  const scenes = process.argv.slice(2).length ? process.argv.slice(2) : ['calle', 'locales', 'combate', 'musica'];
  fs.mkdirSync(OUT, { recursive: true });
  const html = path.join(OUT, 'audio.html');
  await buildHtml({ entry: 'src/dev/audio_entry.js', template: 'src/dev/blank.html', out: path.relative(ROOT, html) });
  const opts = { args: ['--autoplay-policy=no-user-gesture-required'] };
  // (a browser preinstalled elsewhere, when the project's playwright has none of its own)
  if (process.env.CHROME_PATH || fs.existsSync('/opt/pw-browsers/chromium')) opts.executablePath = process.env.CHROME_PATH || '/opt/pw-browsers/chromium';
  const browser = await chromium.launch(opts);
  for (const name of scenes) {
    const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
    page.on('console', (m) => { const t = m.text(); if (!/^\s*$/.test(t)) console.log(`[${name}] ${t}`); });
    page.on('pageerror', (e) => console.log(`[${name}] PAGE ERROR ${e.message}`));
    await page.goto('file://' + html + '?only=game:' + name);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 600000 });
    const b64 = await page.evaluate(() => window.__wav || '');
    if (b64) {
      const wav = path.join(OUT, name + '.wav');
      fs.writeFileSync(wav, Buffer.from(b64, 'base64'));
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '192k', path.join(OUT, name + '.mp3')]);
    }
    await page.screenshot({ path: path.join(OUT, name + '.png') });
    await page.close();
  }
  await browser.close();
  console.log('written to ' + OUT);
})().catch((e) => { console.error(e); process.exit(1); });
