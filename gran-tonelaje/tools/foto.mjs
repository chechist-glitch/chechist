// Hace fotos de la escena sin pantalla. Uso: node tools/foto.mjs pagina.html salida.png ancho alto "codigo" ["codigo2" ...]
import { createRequire } from 'module';
import http from 'http';
import fs from 'fs';
import path from 'path';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.bin': 'application/octet-stream', '.jpg': 'image/jpeg' };
const srv = http.createServer((q, s) => {
  const f = path.join(root, decodeURIComponent(q.url.split('?')[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': mime[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(s);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const [page, out, w, h, ...codes] = process.argv.slice(2);
const b = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
p.on('console', (m) => { const t = m.text(); if (!/GPU stall|GL Driver Message/.test(t)) console.log('[pagina]', t.slice(0, 1800)); });
p.on('pageerror', (e) => console.log('[error]', String(e.stack || e).slice(0, 1800)));
await p.goto(`http://127.0.0.1:${srv.address().port}/${page}`);
await p.waitForFunction('window.listo===true', null, { timeout: 180000 });
let i = 0;
for (const c of codes) {
  const src = c.startsWith('@') ? fs.readFileSync(c.slice(1), 'utf8') : c;
  p.setDefaultTimeout(600000);
  const ms = await p.evaluate((q) => window.shot(q), src);
  const name = codes.length > 1 ? out.replace(/(\.\w+)$/, `_${i}$1`) : out;
  const data = await p.evaluate(() => document.querySelector('canvas').toDataURL('image/png'));
  fs.writeFileSync(name, Buffer.from(data.split(',')[1], 'base64'));
  console.log(name, Math.round(ms) + ' ms');
  i++;
}
await b.close(); srv.close();
