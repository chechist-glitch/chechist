#!/usr/bin/env node
/*
 * tools/boom_shadows.cjs - the SHADOWS comparison of the explosion lab: the same frames of the game's street with the
 * shadows as they are today (sombras=0), with more casters (sombras=1: people, traffic, animals, furniture, the blast's
 * blocks) and with more casters + more shadow-casting street lights (sombras=1&luces=1). For each: the street before
 * the blast, the flash and the fireball (proposal `boom`), plus the cost of a frame (SwiftShader: the ratio counts).
 *   node tools/boom_shadows.cjs [--boom A] [--out out/booms/shadows]
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { buildHtml, parseArgs } = require('./build.cjs');
const { CHROMIUM_ARGS } = require('./shot.cjs');

const CONFIGS = [['antes', 'sombras=0'], ['casters', 'sombras=1'], ['casters_luces', 'sombras=1&luces=1']];
const TIMES = [['calle', 0.9], ['fogonazo', 1.04], ['bola', 1.3]];

async function main() {
  const a = parseArgs(process.argv.slice(2));
  const { chromium } = require('playwright');
  const out = path.resolve(a.out || 'out/booms/shadows');
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-shadow-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry: 'src/dev/boom_lab_entry.js', out: html, template: 'src/dev/blank.html' });
  const browser = await chromium.launch({ args: CHROMIUM_ARGS });
  const res = {};
  try {
    for (const [name, q] of CONFIGS.filter(([n]) => !a.only || String(a.only).split(',').includes(n))) {
      const page = await (await browser.newContext({ viewport: { width: 1280, height: 536 } })).newPage();
      page.on('pageerror', (e) => console.log('[page:exception] ' + (e.stack || e)));
      await page.goto(`file://${html}?manual=1&ui=0&boom=${a.boom || 'A'}&${q}`, { waitUntil: 'load', timeout: 400000 });
      await page.waitForFunction(() => !!window.__ready, null, { timeout: 400000, polling: 200 });
      res[name] = {};
      for (const [tn, t] of TIMES) {
        const st = await page.evaluate((t) => {
          const A = window.__azahar, e = A.engine, gl = e.gl, px = new Uint8Array(4);
          A.at(t);
          const t0 = performance.now();
          for (let k = 0; k < 3; k++) { A.game.draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
          const ms = (performance.now() - t0) / 3;
          const s = e.stats, sh = A.boom.shadows;
          return { ms, draws: s.drawCalls, lonchas: s.lonchas, casters: s.casters, lights: s.lights,
            shadowLights: e.renderer.visibleLights.filter((L) => L.castShadow).length, casterSprites: sh ? sh.count : 0, lightsSwitched: sh ? sh.lightCount : 0 };
        }, t);
        if (tn === 'calle') console.log('[shadows] lights with shadow: ' + JSON.stringify(await page.evaluate(() => window.__azahar.engine.renderer.visibleLights.filter((L) => L.castShadow).map((L) => [L.type, Math.round(L.x), Math.round(L.y), Math.round(L.z), +(L.intensity).toFixed(2), Math.round(L.radius), L.tag || '']))));
        await page.screenshot({ path: path.join(out, `${name}_${tn}.png`) });
        res[name][tn] = st;
        console.log(`[shadows] ${name} ${tn}: ${JSON.stringify(st)}`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(out, 'stats.json'), JSON.stringify(res, null, 1));
}
main().catch((e) => { console.error(e); process.exit(1); });
