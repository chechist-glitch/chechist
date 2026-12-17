// Scratch: render a scene's camera move (dev page cine shots) as numbered PNG frames.
// usage: node tools/cine.cjs <entry> <shot> <outDir> [fps=30] [w=1280] [h=536] [first=0] [end=all] [query]
const path = require('path'), fs = require('fs');
const REPO = path.resolve(__dirname, '..');
const { buildHtml } = require(REPO + '/tools/build.cjs');
const { CHROMIUM_ARGS } = require(REPO + '/tools/shot.cjs');
const { chromium } = require(require.resolve('playwright', { paths: [REPO] }));
(async () => {
  const [entry, shot, out] = process.argv.slice(2, 5);
  const fps = Number(process.argv[5] || 30), W = Number(process.argv[6] || 1280), H = Number(process.argv[7] || 536);
  const first = Number(process.argv[8] || 0), endArg = process.argv[9], query = process.argv[10] || '';
  fs.mkdirSync(out, { recursive: true });
  const html = path.join(out, 'page.html');
  await buildHtml({ entry, out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  const page = await (await browser.newContext({ viewport: { width: W, height: H } })).newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[engine]')) console.log('[page]', m.text()); });
  page.on('pageerror', (e) => console.log('[exception]', String(e)));
  await page.goto('file://' + html + '?t=0&cine=' + shot + (query ? '&' + query : ''));
  await page.waitForFunction(() => !!window.__ready, null, { timeout: 180000 });
  const dur = await page.evaluate((s) => window.__azahar.shotLength(s), shot);
  const n = Math.round(dur * fps) + 1, end = Math.min(n, endArg ? Number(endArg) : n);
  const t0 = Date.now();
  for (let i = first; i < end; i++) {
    const url = await page.evaluate(({ s, t }) => { window.__azahar.shot(s, t); return window.__azahar.engine.gl.canvas.toDataURL('image/png'); }, { s: shot, t: i / fps });
    fs.writeFileSync(path.join(out, 'f' + String(i).padStart(4, '0') + '.png'), Buffer.from(url.split(',')[1], 'base64'));
    if (i % 30 === 0) console.log('[cine] frame', i, 'of', n, Math.round((Date.now() - t0) / 1000) + ' s');
  }
  console.log('[cine] done', n, 'frames, glError=' + await page.evaluate(() => window.__azahar.engine.gl.getError()));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
