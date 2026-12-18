#!/usr/bin/env node
/*
 * tools/boom_clips.cjs - film the explosion proposals of the lab (src/dev/boom_lab_entry.js) on the game's street:
 * one page load per proposal, `frames` frames at `fps` from just before the blast, then an MP4 (H.264, under 2 MB),
 * a strip of 6 frames and the stats of every frame (draws, lonchas, lights, blocks, duck, CPU ms of the draw), plus
 * the cost of the worst frame against the same frame without the blast (SwiftShader here: only the RATIO means
 * something; tools/bench.cjs on a real GPU gives fps).
 *
 *   node tools/boom_clips.cjs --boom A [--frames 66] [--fps 24] [--size 1280x536] [--out ref/explosiones] [--query "..."]
 *        [--work out/booms/clips] [--gpu 1] [--encode 1]   (encode: only the MP4 and strip, from frames already filmed)
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFileSync } = require('child_process');
const { buildHtml, parseArgs } = require('./build.cjs');
const { CHROMIUM_ARGS } = require('./shot.cjs');

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const { chromium } = require('playwright');
  const key = String(a.boom || 'A'), fps = Number(a.fps || 24);
  let n = Number(a.frames || 66);
  const [w, h] = String(a.size || '1280x536').split('x').map(Number);
  const T0 = Number(a.t0 || 1), start = T0 - 2 / fps;
  const out = path.resolve(a.out || 'ref/explosiones'), work = path.resolve(a.work || 'out/booms/clips', key);
  fs.mkdirSync(out, { recursive: true }); fs.mkdirSync(work, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-boom-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry: 'src/dev/boom_lab_entry.js', out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: a.gpu && String(a.gpu) !== '0' ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl'] : CHROMIUM_ARGS });
  const rows = [];
  if (a.encode) {
    // only (re)build the MP4 and the strip from the frames already in `work`
    n = fs.readdirSync(work).filter((f) => /^f\d{3}\.png$/.test(f)).length;
  } else try {
    const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log(`[page:error] ${m.text()}`); });
    page.on('pageerror', (e) => console.log('[page:exception] ' + (e.stack || e)));
    await page.goto(`file://${html}?manual=1&ui=0&boom=${key}&t0=${T0}&${a.query || ''}`, { waitUntil: 'load', timeout: 400000 });
    await page.waitForFunction(() => !!window.__ready, null, { timeout: 400000, polling: 200 });
    for (let i = 0; i < n; i++) {
      const t = +(start + i / fps).toFixed(4);
      const st = await page.evaluate((t) => { window.__azahar.at(t); return window.__azahar.boom.stats(); }, t);
      await page.screenshot({ path: path.join(work, `f${String(i).padStart(3, '0')}.png`) });
      rows.push({ i, t: +(t - T0).toFixed(3), ...st });
      if (i % 6 === 0) console.log(`[${key}] ${i}/${n} t=${(t - T0).toFixed(2)} draws=${st.drawCalls} lonchas=${st.lonchas} lights=${st.lights} blocks=${st.blocks} duck=${st.duck.toFixed(2)}`);
    }
    // the worst frame: the most lonchas; its cost against the same frame with the blast hidden (several draws each)
    const worst = rows.reduce((b, r) => (r.lonchas > b.lonchas ? r : b), rows[0]);
    const cost = await page.evaluate(() => {
      const A = window.__azahar, e = A.engine, gl = e.gl, px = new Uint8Array(4);
      const timed = () => { const t0 = performance.now(); for (let k = 0; k < 3; k++) { A.game.draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t0) / 3; };
      timed();
      const withB = timed(), sWith = { ...e.stats };
      const L = A.boom.kit.layer, lights = A.boom.kit.blocks.length;
      L.visible = false;
      const withoutB = timed(), sWithout = { ...e.stats };
      L.visible = true;
      return { msWith: withB, msWithout: withoutB, drawsWith: sWith.drawCalls, drawsWithout: sWithout.drawCalls, lonchasWith: sWith.lonchas, lonchasWithout: sWithout.lonchas, blocks: lights };
    });
    fs.writeFileSync(path.join(work, 'stats.json'), JSON.stringify({ key, fps, rows, worst, cost }, null, 1));
    console.log(`[${key}] worst t=${worst.t}: draws ${worst.drawCalls} lonchas ${worst.lonchas} lights ${worst.lights} blocks ${worst.blocks}; cost ${JSON.stringify(cost)}`);
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  // MP4 under 2 MB, and a strip of 6 frames
  const name = a.name || `boom_${key}`;
  const mp4 = path.join(out, `${name}.mp4`);
  for (const crf of [26, 30, 34, 38]) {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-framerate', String(fps), '-i', path.join(work, 'f%03d.png'), '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', mp4]);
    if (fs.statSync(mp4).size < 1.9e6) break;
  }
  const pick = (a.strip ? String(a.strip).split(',').map(Number) : [0.04, 0.25, 0.6, 1.1, 1.8, 2.5]).map((s) => Math.min(n - 1, Math.round((s - start + T0) * fps)));
  const inputs = [];
  for (const i of pick) inputs.push('-i', path.join(work, `f${String(i).padStart(3, '0')}.png`));
  const strip = path.join(out, `${name}_tira.jpg`);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...inputs, '-filter_complex',
    pick.map((_, k) => `[${k}]scale=640:-1[s${k}]`).join(';') + ';' + pick.map((_, k) => `[s${k}]`).join('') + `xstack=inputs=6:layout=0_0|w0_0|w0+w1_0|0_h0|w0_h0|w0+w1_h0`, '-q:v', '4', strip]);
  console.log(`[${key}] ${path.relative(process.cwd(), mp4)} ${(fs.statSync(mp4).size / 1e6).toFixed(2)} MB, ${path.relative(process.cwd(), strip)} ${(fs.statSync(strip).size / 1e6).toFixed(2)} MB`);
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
