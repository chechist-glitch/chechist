#!/usr/bin/env node
/*
 * tools/world.cjs - screenshot the level built from a CHOSEN SET of content modules (so a half-written module of
 * somebody else can never break your shots). It generates a throw-away entry that imports only the modules you
 * name from src/content/, boots them through src/dev/world_boot.js and captures the result with tools/shot.cjs.
 *
 *   node tools/world.cjs --modules look,sky,street_a --out shot.png [--query "x=400&t=3"] [shot options]
 *
 *   --modules a,b,c     names of files in src/content/ (without .js), built in this order. Put "look" first
 *                       (global light / fog / post settings) unless you are testing without it.
 *   --out <file|dir>    PNG file, or a directory when --series is used
 *   --query "..."       page parameters understood by src/dev/world_boot.js, e.g.
 *                         x=<camera world X>  y=<eye height>  zoom=<zoom>  shift=<lens shift>
 *                         t=<seconds>         fixed time: the scene is simulated from 0 to t, then that frame is drawn
 *                         debug=<view>        engine debug view (albedo, normal, depth, emissive, light, vol, ssr ...)
 *                         q=low|medium|high   quality preset
 *                         player=<world X>    show the player placeholder / sprite standing there
 *   --series "name:query;name2:query2"   several shots in one go (one page load each)
 *   --size 1280x536  --dpr 1  --eval "<js>"  --settle <ms>  --timeout <ms>  --allow-errors  --quiet
 *                       (same meaning as in tools/shot.cjs)
 *
 * Exit code 0 = shots written and no page errors.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { parseArgs, ROOT } = require('./build.cjs');
const shot = require('./shot.cjs');

if (require.main === module) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.modules || !args.out) {
    console.error('usage: node tools/world.cjs --modules look,sky,... --out <file.png | dir> [--query "x=400&t=3"] [--series "a:q;b:q"]');
    process.exit(2);
  }
  const names = String(args.modules).split(',').map((s) => s.trim()).filter(Boolean);
  const missing = names.filter((n) => !fs.existsSync(path.join(ROOT, 'src/content', n + '.js')));
  if (missing.length) {
    console.error(`[world] no such content module(s): ${missing.join(', ')} (looked in src/content/)`);
    process.exit(2);
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'azahar-world-'));
  const entry = path.join(tmpDir, 'entry.js');
  const boot = path.join(ROOT, 'src/dev/world_boot.js');
  const lines = [`import { bootWorld } from ${JSON.stringify(boot)};`];
  names.forEach((n, i) => lines.push(`import * as m${i} from ${JSON.stringify(path.join(ROOT, 'src/content', n + '.js'))};`));
  lines.push(`bootWorld([${names.map((n, i) => `{ id: ${JSON.stringify(n)}, mod: m${i} }`).join(', ')}]);`);
  fs.writeFileSync(entry, lines.join('\n') + '\n');
  const shotArgs = { ...args, entry, template: 'src/dev/blank.html' };
  delete shotArgs.modules;
  shot.run(shotArgs).then((failures) => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(failures ? 1 : 0);
  }).catch((e) => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    console.error('[world] ' + String(e && e.message ? e.message : e));
    process.exit(1);
  });
}
