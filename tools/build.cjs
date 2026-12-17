#!/usr/bin/env node
/*
 * tools/build.cjs - bundle an ES-module entry into ONE self-contained HTML file (no external requests).
 *
 *   node tools/build.cjs [--entry src/main.js] [--out dist/index.html] [--template src/index.html] [--minify]
 *
 * The template must contain the marker  /*__BUNDLE__*\/  inside a <script> tag.
 * Also usable as a library:  const { buildHtml } = require('./build.cjs')
 */
const path = require('path');
const fs = require('fs');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const MARKER = '/*__BUNDLE__*/';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

/**
 * @param {{entry?:string, out?:string, template?:string, minify?:boolean, define?:Object}} o
 * @returns {Promise<{out:string, bytes:number, ms:number}>}
 */
async function buildHtml(o = {}) {
  const t0 = Date.now();
  const entry = path.resolve(ROOT, o.entry || 'src/main.js');
  const outFile = path.resolve(ROOT, o.out || 'dist/index.html');
  const template = path.resolve(ROOT, o.template || 'src/index.html');
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    write: false,
    minify: !!o.minify,
    legalComments: 'none',
    charset: 'utf8',
    logLevel: 'silent',
    define: o.define || {},
  }).catch((err) => {
    const msgs = (err.errors || []).map((e) => {
      const loc = e.location ? `${e.location.file}:${e.location.line}:${e.location.column}` : '';
      return `  ${loc} ${e.text}`;
    }).join('\n');
    throw new Error(`esbuild failed for ${path.relative(ROOT, entry)}\n${msgs || err.message}`);
  });
  let js = result.outputFiles[0].text;
  // never let the bundle close its own <script> tag or open an HTML comment
  js = js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const html = fs.readFileSync(template, 'utf8');
  if (!html.includes(MARKER)) throw new Error(`template ${template} lacks the ${MARKER} marker`);
  const page = html.split(MARKER).join(js);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, page);
  return { out: outFile, bytes: Buffer.byteLength(page), ms: Date.now() - t0 };
}

module.exports = { buildHtml, parseArgs, ROOT };

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  buildHtml({ entry: args.entry, out: args.out, template: args.template, minify: !!args.minify })
    .then((r) => console.log(`built ${path.relative(ROOT, r.out)}  ${(r.bytes / 1024).toFixed(1)} KB  ${r.ms} ms`))
    .catch((e) => { console.error(String(e.message || e)); process.exit(1); });
}
