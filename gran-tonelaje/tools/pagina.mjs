// Abre el juego de verdad (con su bucle), pulsa teclas y saca pantallazos con los rotulos incluidos.
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.woff2': 'font/woff2' };
const srv = http.createServer((q, s) => { const f = path.join(root, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const [out, w = 960, h = 540] = process.argv.slice(2);
const b = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } }); let bad = 0;
p.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver Message/.test(t)) console.log('[pagina]', m.type(), t.slice(0, 400)); if (m.type() === 'error') bad++; }); p.on('pageerror', (e) => { bad++; console.log('[error]', String(e.stack || e).slice(0, 900)); });
p.on('requestfailed', (r) => console.log('[fallo]', r.url())); p.on('response', (r) => { if (r.status() >= 400) console.log('[http]', r.status(), r.url()); });
p.setDefaultTimeout(120000); const t0 = Date.now(); await p.goto(`http://127.0.0.1:${srv.address().port}/index.html?k=${process.argv[5] || 0.4}`); await p.waitForFunction('window.G && G.phase==="titulo" && document.getElementById("tit").classList.contains("on")'); console.log('arranca en', ((Date.now() - t0) / 1000).toFixed(1), 's'); await p.waitForTimeout(1500);
await p.screenshot({ path: `${out}_titulo.png` });
await p.evaluate(() => { G.snd.start = () => {}; }); await p.click('#ir'); await p.waitForTimeout(2500); console.log('fase', await p.evaluate('G.phase'), 'escala', await p.evaluate('E.W+"x"+E.H'));
await p.evaluate(() => { G.auto = true; for (let i = 0; i < 60 * 9; i++) G.update(1 / 60); G.auto = false; }); await p.keyboard.down('KeyD'); await p.waitForTimeout(1200); console.log('girando', await p.evaluate('G.ix.toFixed(2)+" "+G.phase')); await p.keyboard.up('KeyD'); await p.screenshot({ path: `${out}_tramo.png` });
await p.evaluate(() => { G.energy = 1; G.ready = true; }); await p.keyboard.press('Space'); await p.waitForTimeout(400); console.log('palanca ->', await p.evaluate('G.phase')); await p.evaluate(() => { while (G.phase !== 'salto') G.update(1 / 60); for (let i = 0; i < 60; i++) G.update(1 / 60); }); await p.keyboard.press('KeyA'); await p.evaluate(() => { let n = 0; while (!G.warnV && n++ < 900) G.update(1 / 60); while (G.warnV && G.warnV.t > 0.5) G.update(1 / 60); G.look = G.warnV ? G.warnV.r.side : G.look; for (let i = 0; i < 4; i++) G.update(1 / 60); }); await p.waitForTimeout(700); await p.screenshot({ path: `${out}_salto.png` });
await p.evaluate(() => { G.pl = 1; G.raceT = 118.4; G.stat = { par: 6, rec: 14, hits: 40, kills: 2 }; G.phase = 'fin'; G.ui.results(G); }); await p.waitForTimeout(900); await p.screenshot({ path: `${out}_final.png` });
console.log('errores', bad); await b.close(); srv.close();
