#!/usr/bin/env node
/*
 * tools/shot.cjs - bundle an entry into a throw-away single-file page, open it in headless Chromium
 * (software WebGL2 / SwiftShader) and save screenshots. Safe to run from several processes at once:
 * every run bundles into its own temp directory and never touches dist/.
 *
 *   node tools/shot.cjs --out shot.png [options]
 *
 *   --entry <file>        ES-module entry to bundle            (default src/main.js)
 *   --template <file>     HTML template with the bundle marker (default: src/index.html for src/main.js,
 *                                                               src/dev/blank.html for anything else)
 *   --html <file>         skip bundling and open this already-built page instead
 *   --query "a=1&b=2"     query string for the page URL
 *   --size 1280x536       viewport size in CSS px             (default 1280x536)
 *   --dpr 1               device pixel ratio                   (default 1)
 *   --eval "<js>"         JS evaluated in the page after it is ready and before the shot (may be async)
 *   --settle <ms>         extra wait before the shot           (default 150)
 *   --series "n1:q1;n2:q2"  several shots, one page load per query; --out is then a DIRECTORY (n1.png, n2.png, ...)
 *   --selector "#id"      capture only this element
 *   --full                capture the full scrollable page
 *   --timeout <ms>        ready timeout                        (default 180000)
 *   --allow-errors        do not fail on console errors / page errors
 *   --quiet               do not echo console.log lines from the page
 *   --gpu                 render on the real GPU (ANGLE / D3D11, as tools/bench.cjs) instead of SwiftShader:
 *                         many times faster, and the same limits as a real browser (SwiftShader only has 6 draw
 *                         buffers, a real GPU usually 8)
 *
 * READY PROTOCOL: the page must set  window.__ready = true  (or a Promise that resolves) once it has
 * rendered something worth capturing.
 *
 * Exit code 0 = shots written and no page errors; 1 otherwise. Page console output is echoed to stdout.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { buildHtml, parseArgs, ROOT } = require('./build.cjs');

const CHROMIUM_ARGS = [
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
  '--enable-webgl',
  '--autoplay-policy=no-user-gesture-required',
  '--allow-file-access-from-files',
];
const GPU_ARGS = [
  '--use-angle=d3d11',
  '--enable-gpu',
  '--ignore-gpu-blocklist',
  '--enable-webgl',
  '--autoplay-policy=no-user-gesture-required',
  '--allow-file-access-from-files',
];

async function run(args) {
  const { chromium } = require('playwright');
  const [w, h] = String(args.size || '1280x536').split('x').map(Number);
  const dpr = Number(args.dpr || 1);
  const timeout = Number(args.timeout || 180000);
  const settle = Number(args.settle === undefined ? 150 : args.settle);

  let htmlFile;
  let tmpDir = null;
  if (args.html) {
    htmlFile = path.resolve(ROOT, args.html);
  } else {
    const entry = args.entry || 'src/main.js';
    const isMain = path.resolve(ROOT, entry) === path.resolve(ROOT, 'src/main.js');
    const template = args.template || (isMain ? 'src/index.html' : 'src/dev/blank.html');
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-shot-'));
    htmlFile = path.join(tmpDir, 'index.html');
    const b = await buildHtml({ entry, out: htmlFile, template });
    console.log(`[shot] bundled ${entry} (${(b.bytes / 1024).toFixed(1)} KB, ${b.ms} ms)`);
  }

  const shots = [];
  if (args.series) {
    fs.mkdirSync(path.resolve(args.out), { recursive: true });
    for (const part of String(args.series).split(';')) {
      if (!part.trim()) continue;
      const i = part.indexOf(':');
      const name = (i < 0 ? part : part.slice(0, i)).trim();
      const query = i < 0 ? '' : part.slice(i + 1).trim();
      shots.push({ name, query, file: path.resolve(args.out, name + '.png') });
    }
  } else {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    shots.push({ name: 'shot', query: String(args.query || ''), file: path.resolve(args.out) });
  }

  const browser = await chromium.launch({ args: args.gpu ? GPU_ARGS : CHROMIUM_ARGS });
  let failures = 0;
  try {
    const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
    for (const shot of shots) {
      const page = await context.newPage();
      const errors = [];
      page.on('console', (m) => {
        const type = m.type();
        const text = m.text();
        if (type === 'error') { errors.push(text); console.log(`[page:error] ${text}`); }
        else if (type === 'warning') console.log(`[page:warn] ${text}`);
        else if (!args.quiet) console.log(`[page] ${text}`);
      });
      page.on('pageerror', (e) => { errors.push(String(e)); console.log(`[page:exception] ${e && e.stack ? e.stack : e}`); });
      const t0 = Date.now();
      const url = 'file://' + htmlFile + (shot.query ? '?' + shot.query : '');
      try {
        await page.goto(url, { waitUntil: 'load', timeout });
        await page.waitForFunction(() => !!window.__ready, null, { timeout, polling: 50 });
        await page.evaluate(() => Promise.resolve(window.__ready));
        if (args.eval) await page.evaluate(`(async () => { ${args.eval} })()`);
        if (settle > 0) await page.waitForTimeout(settle);
        if (args.selector) await page.locator(String(args.selector)).first().screenshot({ path: shot.file });
        else await page.screenshot({ path: shot.file, fullPage: !!args.full });
        console.log(`[shot] ${shot.name}: wrote ${shot.file} (${Date.now() - t0} ms)`);
      } catch (e) {
        failures++;
        console.log(`[shot] ${shot.name}: FAILED - ${String(e && e.message ? e.message : e).split('\n')[0]}`);
      }
      if (errors.length && !args['allow-errors']) failures++;
      await page.close();
    }
  } finally {
    await browser.close();
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return failures;
}

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.out) {
    console.error('usage: node tools/shot.cjs --out <file.png | dir> [--entry f] [--query q] [--series "a:q;b:q"] (see header of tools/shot.cjs)');
    process.exit(2);
  }
  run(args).then((failures) => process.exit(failures ? 1 : 0))
    .catch((e) => { console.error('[shot] ' + String(e && e.message ? e.message : e)); process.exit(1); });
}

module.exports = { run, CHROMIUM_ARGS };
