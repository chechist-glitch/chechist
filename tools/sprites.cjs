#!/usr/bin/env node
/*
 * tools/sprites.cjs - render a CONTACT SHEET of procedural sprites to a PNG so you can look at your pixel art.
 * No WebGL involved: it draws the raw SpriteData channels with Canvas2D.
 *
 *   node tools/sprites.cjs --module src/dev/gallery_kit.js --out sheet.png [options]
 *
 *   --module <file>     ES module that exports a function returning sprites
 *   --export <name>     name of that export (default "previewSprites"). It may be async and must return either
 *                       { name: SpriteData, ... }  or  [[name, SpriteData], ...]
 *                       (a Surface-like object with a .toSprite() method is accepted in place of a SpriteData)
 *   --only a,b,c        keep only the sprites whose name contains one of these substrings
 *   --scale 3           integer zoom of the art pixels (default 3)
 *   --channels lit,albedo,emissive,normal   panels to draw per sprite, in order (default: all four)
 *   --width 1800        max sheet width in px before wrapping (default 1800)
 *   --bg "#1b1b26"      sheet background
 *
 * Panels: "albedo" (on a checkerboard so transparency shows), "lit" (software preview: night ambient +
 * warm key light from the upper left + cyan rim from the right + emissive), "emissive", "normal".
 * The sprite list with sizes and the generation time is printed to stdout.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { parseArgs, ROOT } = require('./build.cjs');
const shot = require('./shot.cjs');

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.module || !args.out) {
    console.error('usage: node tools/sprites.cjs --module <file.js> --out <sheet.png> [--export previewSprites] [--only a,b] [--scale 3]');
    process.exit(2);
  }
  const mod = path.resolve(ROOT, String(args.module));
  const sheet = path.resolve(ROOT, 'src/dev/contact_sheet.js');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-sprites-'));
  const entry = path.join(tmpDir, 'entry.js');
  const opts = {
    exportName: String(args.export || 'previewSprites'),
    only: args.only ? String(args.only).split(',').map((s) => s.trim()).filter(Boolean) : null,
    scale: Number(args.scale || 3),
    channels: String(args.channels || 'lit,albedo,emissive,normal').split(',').map((s) => s.trim()).filter(Boolean),
    width: Number(args.width || 1800),
    bg: String(args.bg || '#1b1b26'),
  };
  fs.writeFileSync(entry, `
import * as M from ${JSON.stringify(mod)};
import { renderContactSheet } from ${JSON.stringify(sheet)};
const opts = ${JSON.stringify(opts)};
(async () => {
  try {
    const fn = M[opts.exportName];
    if (typeof fn !== 'function') throw new Error('module has no exported function "' + opts.exportName + '"');
    const t0 = performance.now();
    const sprites = await fn();
    const ms = performance.now() - t0;
    console.log('generated in ' + ms.toFixed(1) + ' ms');
    renderContactSheet(sprites, opts);
  } catch (e) {
    console.error(e && e.stack ? e.stack : String(e));
  }
  window.__ready = true;
})();
`);
  shot.run({
    entry, template: 'src/dev/blank.html', out: path.resolve(String(args.out)),
    selector: '#sheet', size: '1900x1000', settle: 50, timeout: args.timeout,
  }).then((failures) => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(failures ? 1 : 0);
  }).catch((e) => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.error('[sprites] ' + String(e && e.message ? e.message : e));
    process.exit(1);
  });
}
