#!/usr/bin/env node
/*
 * tools/perf.cjs - where the time of the playable street goes, on the REAL GPU (ANGLE / D3D11, as tools/bench.cjs).
 *
 *   node tools/perf.cjs live    [--cases "q1;q2"] [--size 1920x1080] [--secs 5] [--rounds 1] [--trace] [--vsync] [--setup "js"]
 *        the real requestAnimationFrame loop with no 60 Hz cap (the headroom: mean fps; its percentiles are queueing
 *        artefacts) or, with --vsync, at the display's 60 Hz (the pacing: p95 / p99 / worst frame); --trace prints
 *        a line a second (fps, internal resolution, autoQuality step, GPU ms). Cases are page queries (loader=0 added);
 *        a case "boom:<query>" also sets off an explosion round the player every 0.7 s (destruction, smoke, debris)
 *   node tools/perf.cjs passes  [--query q] [--size ..] [--frames 30] [--setup "js"]
 *        GPU time of each render target per frame (a timer query per glx.bindTarget span), manual=1
 *   node tools/perf.cjs ab      [--query q] [--size ..] [--rounds 6] [--frames 16] --configs "name=js|name=js"
 *        configurations applied in turn IN ONE PAGE (A B A B ...): per config the lowest per-round median of the
 *        frame time (CPU + GPU, synced) and of the GPU time - the fair way to compare on a shared machine
 *   node tools/perf.cjs batches [--query q] [--size ..]
 *        G-buffer draw items grouped by layer (batches, instances, distinct textures)
 *
 * In every snippet: A = window.__azahar, E = A.engine, r = E.renderer. Snippets of 'passes' / 'ab' run with
 * manual=1 (the page is driven by A.at(t)); 'live' pages run the game (add script=..., auto=0 ...).
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { buildHtml, parseArgs } = require('./build.cjs');

const GPU_ARGS = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-webgl', '--disable-gpu-vsync', '--disable-frame-rate-limit'];
const VSYNC_ARGS = GPU_ARGS.slice(0, 4);

async function open(browser, html, size, query) {
  const [w, h] = size.split('x').map(Number);
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  page.on('pageerror', (e) => console.log('[page:exception] ' + (e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page:error] ' + m.text()); });
  await page.goto('file://' + html + '?' + query, { waitUntil: 'load', timeout: 300000 });
  await page.waitForFunction(() => !!window.__ready, null, { timeout: 300000, polling: 100 });
  return page;
}

async function live(page, secs, trace) {
  return page.evaluate(({ secs, trace }) => new Promise((res) => {
    const E = window.__azahar.engine, dts = [], lines = [];
    let t0 = 0, last = 0, tl = 0, n = 0;
    const f = (now) => {
      if (!t0) { t0 = last = tl = now; requestAnimationFrame(f); return; }
      dts.push(now - last); last = now; n++;
      if (trace && now - tl >= 1000) {
        const s = E.stats;
        lines.push(`  ${((now - t0) / 1000).toFixed(0)}s ${(n * 1000 / (now - tl)).toFixed(0)} fps | ${s.width}x${s.height} step ${s.autoScale} ${E.quality.name} gpu ${(+s.gpuMs).toFixed(1)} ms cpu ${s.frameMs.toFixed(1)} ms draws ${s.drawCalls}`);
        n = 0; tl = now;
      }
      if (now - t0 < secs * 1000) requestAnimationFrame(f);
      else {
        const s = dts.slice().sort((a, b) => a - b), q = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
        const st = E.stats;
        res({ fps: dts.length / ((now - t0) / 1000), p50: q(0.5), p95: q(0.95), p99: q(0.99), worst: s[s.length - 1], lines,
          draws: st.drawCalls, lonchas: st.lonchas, lights: st.lights, internal: st.width + 'x' + st.height });
      }
    };
    requestAnimationFrame(f);
  }), { secs, trace });
}

const PASSES_JS = async ({ N, setup }) => {
  const A = window.__azahar, E = A.engine, gl = E.gl, glx = E.glx, r = E.renderer, px = new Uint8Array(4);
  if (setup) (new Function('A', 'E', 'r', setup))(A, E, r);
  const X = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let t = A.game.time + 0.5;
  for (let i = 0; i < 6; i++) { A.at(t += 1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }
  const frames = [], wall = [];
  let cur = null, list = null;
  const bt = glx.bindTarget;
  glx.bindTarget = function (tg) {
    if (cur) gl.endQuery(X.TIME_ELAPSED_EXT);
    cur = gl.createQuery(); gl.beginQuery(X.TIME_ELAPSED_EXT, cur);
    list.push([tg ? tg.name : 'canvas', cur]);
    return bt.call(this, tg);
  };
  for (let i = 0; i < N; i++) {
    list = []; cur = null;
    const a = performance.now();
    A.at(t += 1 / 60);
    if (cur) { gl.endQuery(X.TIME_ELAPSED_EXT); cur = null; }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    wall.push(performance.now() - a);
    frames.push(list);
  }
  glx.bindTarget = bt;
  await new Promise((res) => setTimeout(res, 300));
  const per = {}, totals = [];
  for (const f of frames) {
    const acc = {};
    let tot = 0;
    for (const [name, q] of f) {
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6, key = name.replace(/\d+$/, '#');
      acc[key] = (acc[key] || 0) + ms; tot += ms;
    }
    for (const k in acc) (per[k] = per[k] || []).push(acc[k]);
    totals.push(tot);
  }
  const med = (a) => { const b = a.slice().sort((x, y) => x - y); return +b[b.length >> 1].toFixed(2); };
  const by = {};
  for (const k of Object.keys(per).sort((a, b) => med(per[b]) - med(per[a]))) by[k] = med(per[k]);
  const s = E.stats;
  return { gpu: med(totals), wall: med(wall), cpu: +s.frameMs.toFixed(2), draws: s.drawCalls, lonchas: s.lonchas, lights: s.lights, internal: s.width + 'x' + s.height, by };
};

const AB_JS = async ({ cfgs, R, N }) => {
  const A = window.__azahar, E = A.engine, r = E.renderer, gl = E.gl, px = new Uint8Array(4);
  const X = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let t = A.game.time + 0.5;
  const out = {};
  for (const [name] of cfgs) out[name] = { wall: [], gpu: [], stats: null };
  const run = (n) => {
    const ws = [], qs = [];
    for (let i = 0; i < n; i++) {
      const a = performance.now(), q = gl.createQuery();
      gl.beginQuery(X.TIME_ELAPSED_EXT, q);
      A.at(t += 1 / 60);
      gl.endQuery(X.TIME_ELAPSED_EXT); qs.push(q);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      ws.push(performance.now() - a);
    }
    return { ws, qs };
  };
  const med = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
  for (let k = 0; k < R; k++) {
    for (const [name, js] of cfgs) {
      (new Function('A', 'E', 'r', js))(A, E, r);
      run(4);
      const { ws, qs } = run(N);
      await new Promise((res) => setTimeout(res, 50));
      const g = qs.map((q) => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) ? gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6 : NaN).filter(isFinite);
      out[name].wall.push(med(ws)); out[name].gpu.push(g.length ? med(g) : NaN);
      out[name].stats = { ...E.stats };
    }
  }
  const fin = {};
  for (const [name] of cfgs) {
    const o = out[name], s = o.stats;
    fin[name] = { wall: +Math.min(...o.wall).toFixed(2), gpu: +Math.min(...o.gpu).toFixed(2), internal: s.width + 'x' + s.height, draws: s.drawCalls, lonchas: s.lonchas, lights: s.lights };
  }
  return fin;
};

const BATCHES_JS = () => {
  const A = window.__azahar, E = A.engine, L = E.renderer.lists.gbuffer;
  A.at(A.game.time + 0.5);
  const by = {};
  for (let i = 0; i < L.items; i++) {
    const ref = L.ref[i];
    const name = L.kind[i] === 0 ? (ref.name || ('z' + ref.z)).replace(/:\d+$/, ':*') : (L.kind[i] === 1 ? 'GROUND' : 'WALL');
    const b = by[name] || (by[name] = { batches: 0, inst: 0, tex: new Set(), layers: new Set() });
    b.batches++; b.inst += L.n[i]; b.tex.add(L.tex[i].albedo || L.tex[i]); b.layers.add(ref);
  }
  return { items: L.items, rows: Object.entries(by).map(([k, v]) => [k, v.layers.size, v.batches, v.inst, v.tex.size]).sort((a, b) => b[2] - a[2]) };
};

async function main() {
  const [mode = 'live', ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  const size = String(args.size || '1920x1080');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-perf-'));
  const html = path.join(tmp, 'index.html');
  await buildHtml({ entry: args.entry || 'src/dev/play_entry.js', out: html, template: 'src/dev/blank.html' });
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: args.vsync ? VSYNC_ARGS : GPU_ARGS });
  try {
    if (mode === 'live') {
      const cases = String(args.cases || 'x=620').split(';').filter(Boolean);
      for (let k = 0; k < Number(args.rounds || 1); k++) {
        for (const c of cases) {
          const boom = c.startsWith('boom:'), q = boom ? c.slice(5) : c;
          const page = await open(browser, html, size, 'loader=0&' + q);
          if (boom) await page.evaluate(() => { const A = window.__azahar; let k = 0; setInterval(() => { const p = A.game.player; k++; A.game.weapon.explode(p.x + (k % 2 ? 80 : -70), 20 + (k % 3) * 15); }, 700); });
          if (args.setup) await page.evaluate(args.setup);
          const r = await live(page, Number(args.secs || 5), !!args.trace);
          console.log(`[live${args.vsync ? ' 60Hz' : ''}] ${size} ${c}: ${r.fps.toFixed(1)} fps | p50 ${r.p50.toFixed(1)} p95 ${r.p95.toFixed(1)} p99 ${r.p99.toFixed(1)} worst ${r.worst.toFixed(0)} ms | ${r.internal} draws ${r.draws} lonchas ${r.lonchas} lights ${r.lights}`);
          for (const l of r.lines) console.log(l);
          await page.close();
        }
      }
    } else {
      const page = await open(browser, html, size, 'manual=1&' + String(args.query || 'x=620'));
      if (mode === 'passes') console.log(JSON.stringify(await page.evaluate(PASSES_JS, { N: Number(args.frames || 30), setup: args.setup || '' })));
      else if (mode === 'ab') {
        const cfgs = String(args.configs || '').split('|').filter(Boolean).map((s) => { const i = s.indexOf('='); return [s.slice(0, i), s.slice(i + 1)]; });
        const res = await page.evaluate(AB_JS, { cfgs, R: Number(args.rounds || 6), N: Number(args.frames || 16) });
        for (const k in res) console.log(k.padEnd(16), JSON.stringify(res[k]));
      } else if (mode === 'batches') {
        const r = await page.evaluate(BATCHES_JS);
        console.log('G-buffer items', r.items, '| layer | layers | batches | instances | textures');
        for (const o of r.rows) console.log(o.join(' | '));
      } else throw new Error('perf: unknown mode ' + mode);
    }
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
