#!/usr/bin/env node
/*
 * tools/bench.cjs - frame times on the REAL GPU of this machine (headless Chromium on ANGLE / D3D11, not
 * SwiftShader). For every case it opens the page once, then:
 *   - sync:   draws n frames back to back, each followed by a 1-pixel readPixels (the GPU has to finish the frame),
 *             and reports ms per frame = CPU + GPU of the whole frame, plus engine.stats of the last one;
 *   - live:   (play pages only, live=1) lets the real requestAnimationFrame loop run for a few seconds and counts
 *             the frames it got (capped by the display rate of headless Chromium, 60 Hz).
 *
 *   node tools/bench.cjs [--entry src/dev/market_entry.js] [--cases "x=800;x=2400"] [--sizes 1280x536,1920x804]
 *        [--frames 120] [--live 4] [--gpu 0] [--volumes 1] [--json out.json]
 *   gpu 0 = SwiftShader, for comparison; volumes 1 = also engine.measureVolumes (overdraw of the lonchas)
 *
 * Pages: market_entry / engine_entry expose __azahar.frame(x, t); play_entry exposes __azahar.at(t). The case
 * string is the page query (x=..., q=low|medium|high, script=tour ...).
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { buildHtml, parseArgs } = require('./build.cjs');

const GPU_ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-vsync', '--disable-frame-rate-limit'];
const SOFT_ARGS = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'];

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = require('playwright');
  const entry = args.entry || 'src/dev/market_entry.js';
  const play = /play_entry/.test(entry);
  const cases = String(args.cases || (play ? 'x=620' : 'x=800')).split(';').map((s) => s.trim()).filter(Boolean);
  const sizes = String(args.sizes || '1280x536').split(',').map((s) => s.split('x').map(Number));
  const frames = Number(args.frames || 120), live = Number(args.live || 0);
  const gpu = args.gpu === undefined || String(args.gpu) !== '0';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-bench-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry, out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: gpu ? GPU_ARGS : SOFT_ARGS });
  const rows = [];
  try {
    for (const [w, h] of sizes) {
      for (const q of cases) {
        const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
        page.on('pageerror', (e) => console.log('[page:exception] ' + (e.stack || e)));
        page.on('console', (m) => { if (m.type() === 'error') console.log('[page:error] ' + m.text()); });
        const t0 = Date.now();
        const query = (play && !live ? 'manual=1&' : '') + q;
        await page.goto('file://' + html + '?' + query, { waitUntil: 'load', timeout: 300000 });
        await page.waitForFunction(() => !!window.__ready, null, { timeout: 300000, polling: 100 });
        const loadS = (Date.now() - t0) / 1000;
        const renderer = await page.evaluate(() => {
          const gl = window.__azahar.engine.gl, e = gl.getExtension('WEBGL_debug_renderer_info');
          return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        });
        let r;
        if (live) {
          r = await page.evaluate((secs) => new Promise((res) => {
            let n = 0, worst = 0, last = performance.now();
            const t0 = last;
            const f = (now) => {
              worst = Math.max(worst, now - last); last = now; n++;
              if (now - t0 < secs * 1000) requestAnimationFrame(f);
              else res({ fps: n / ((now - t0) / 1000), worstMs: worst, ...window.__azahar.engine.stats });
            };
            requestAnimationFrame(f);
          }), live);
        } else {
          r = await page.evaluate(({ n, play }) => {
            const A = window.__azahar, gl = A.engine.gl, px = new Uint8Array(4);
            const x0 = A.engine.camera.x;
            const one = (i) => {
              if (play) A.at(1 + i / 60);
              else A.frame(x0, 1 + i / 60);
              gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            };
            for (let i = 0; i < 10; i++) one(i);              // warm-up (shader compiles, first uploads)
            const times = [];
            let cpu = 0;
            for (let i = 0; i < n; i++) {
              const t = performance.now();
              one(10 + i);
              times.push(performance.now() - t);
              cpu += A.engine.stats.frameMs;
            }
            times.sort((a, b) => a - b);
            const avg = times.reduce((a, b) => a + b, 0) / n;
            return { avgMs: avg, p50: times[n >> 1], p95: times[Math.floor(n * 0.95)], cpuMs: cpu / n, ...A.engine.stats };
          }, { n: frames, play });
        }
        if (args.volumes) {
          r.vol = await page.evaluate(() => {
            const m = window.__azahar.engine.measureVolumes(1);
            return { overdraw: m.overdraw, maxOverdraw: m.maxOverdraw, slicePx: m.sliceFragments / m.pixels, corePx: m.coreFragments / m.pixels };
          });
        }
        const row = { size: `${w}x${h}`, case: q, load: loadS, renderer, ...r };
        rows.push(row);
        if (live) console.log(`[live] ${row.size} ${q}: ${r.fps.toFixed(1)} fps (worst ${r.worstMs.toFixed(1)} ms) draws=${r.drawCalls} lonchas=${r.lonchas} lights=${r.lights}`);
        if (r.vol) console.log(`[volumes] ${row.size} ${q}: overdraw avg ${r.vol.overdraw.toFixed(2)} max ${r.vol.maxOverdraw}, slice fragments ${r.vol.slicePx.toFixed(2)}/px, core ${r.vol.corePx.toFixed(2)}/px`);
        if (!live) console.log(`[sync] ${row.size} ${q}: ${r.avgMs.toFixed(2)} ms/frame (p50 ${r.p50.toFixed(2)}, p95 ${r.p95.toFixed(2)}) = ${(1000 / r.avgMs).toFixed(0)} fps | cpu ${r.cpuMs.toFixed(2)} ms | draws=${r.drawCalls} sprites=${r.sprites} lonchas=${r.lonchas} lights=${r.lights} | backing ${r.width}x${r.height} | load ${loadS.toFixed(1)} s`);
        await page.close();
      }
    }
    console.log('[bench] renderer: ' + (rows[0] && rows[0].renderer));
    if (args.json) fs.writeFileSync(path.resolve(args.json), JSON.stringify(rows, null, 1));
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
