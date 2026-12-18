#!/usr/bin/env node
/*
 * tools/play_shots.cjs - a SEQUENCE of frames of the playable page from ONE page load (the street takes seconds
 * to build and 3-7 s per frame under SwiftShader). The page is opened with manual=1; for every time t the page's
 * window.__azahar.at(t) advances the deterministic simulation to t and draws, then the frame is captured.
 *
 *   node tools/play_shots.cjs --out <dir> --times "0.6,2.6,4.5" [--entry src/dev/play_entry.js]
 *        [--query "script=tour"] [--size 1280x536] [--prefix f] [--cost]   (cost: what the player adds per frame)
 *        [--gpu 1]   draw on this machine's GPU (ANGLE / D3D11) instead of SwiftShader: seconds instead of minutes
 *
 * Writes <dir>/<prefix>NN_<t>.png and prints the engine stats of each frame.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { buildHtml, parseArgs } = require('./build.cjs');
const { CHROMIUM_ARGS } = require('./shot.cjs');

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = require('playwright');
  const [w, h] = String(args.size || '1280x536').split('x').map(Number);
  const times = String(args.times || '0').split(',').map(Number);
  const out = path.resolve(args.out || 'out/play');
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-play-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry: args.entry || 'src/dev/play_entry.js', out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: args.gpu && String(args.gpu) !== '0' ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl'] : CHROMIUM_ARGS });
  let fail = 0;
  try {
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
    page.on('console', (m) => { if (m.type() === 'error' || !args.quiet) console.log(`[page:${m.type()}] ${m.text()}`); if (m.type() === 'error') fail++; });
    page.on('pageerror', (e) => { fail++; console.log('[page:exception] ' + (e.stack || e)); });
    await page.goto('file://' + html + '?manual=1&' + String(args.query || ''), { waitUntil: 'load', timeout: 300000 });
    await page.waitForFunction(() => !!window.__ready, null, { timeout: 300000, polling: 100 });
    for (let i = 0; i < times.length; i++) {
      const t0 = Date.now();
      const st = await page.evaluate((t) => window.__azahar.at(t), times[i]);
      const file = path.join(out, `${args.prefix || 'f'}${String(i).padStart(2, '0')}_${times[i]}.png`);
      await page.screenshot({ path: file });
      if (args.cost) console.log('[cost] player adds', JSON.stringify(await page.evaluate(() => window.__azahar.cost())));
      console.log(`[frame] t=${times[i]} ${path.basename(file)} draws=${st.drawCalls} lonchas=${st.lonchas} lights=${st.lights} cpu=${st.frameMs.toFixed(1)}ms glError=${st.glError} ${st.state} x=${st.x.toFixed(0)} y=${st.y.toFixed(0)} ${st.phase} (${Date.now() - t0} ms)`);
    }
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
