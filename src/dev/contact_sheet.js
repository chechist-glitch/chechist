// AZAHAR dev tool - draws SpriteData channels side by side on a Canvas2D "contact sheet" (used by tools/sprites.cjs).

/**
 * @param {Object|Array} sprites  { name: SpriteData } or [[name, SpriteData], ...]; objects with .toSprite() are accepted
 * @param {{scale?:number, channels?:string[], width?:number, bg?:string, only?:string[]|null}} [opts]
 * @returns {HTMLCanvasElement}
 */
export function renderContactSheet(sprites, opts = {}) {
  const scale = Math.max(1, opts.scale | 0 || 3);
  const channels = opts.channels && opts.channels.length ? opts.channels : ['lit', 'albedo', 'emissive', 'normal'];
  const maxW = opts.width || 1800;
  const bg = opts.bg || '#1b1b26';
  let list = Array.isArray(sprites) ? sprites : Object.entries(sprites || {});
  list = list.map(([name, s]) => [name, s && typeof s.toSprite === 'function' ? s.toSprite() : s]);
  if (opts.only) list = list.filter(([name]) => opts.only.some((o) => name.includes(o)));

  const PAD = 10;
  const LABEL = 14;
  const GAP = 4;
  const cells = [];
  let x = PAD;
  let y = PAD;
  let rowH = 0;
  let sheetW = PAD;
  for (const [name, sd] of list) {
    if (!sd || !sd.albedo) { console.error(`contact sheet: "${name}" is not a SpriteData`); continue; }
    const cw = channels.length * sd.w * scale + (channels.length - 1) * GAP;
    const ch = sd.h * scale + LABEL;
    if (x > PAD && x + cw + PAD > maxW) { x = PAD; y += rowH + PAD; rowH = 0; }
    cells.push({ name, sd, x, y });
    x += cw + PAD * 2;
    sheetW = Math.max(sheetW, x);
    rowH = Math.max(rowH, ch);
    console.log(`sprite ${name}: ${sd.w}x${sd.h}${sd.frames ? ' frames=' + sd.frames.length : ''}`);
  }
  const canvas = document.createElement('canvas');
  canvas.id = 'sheet';
  canvas.width = Math.max(64, Math.min(sheetW, 16000));
  canvas.height = Math.max(64, Math.min(y + rowH + PAD, 16000));
  canvas.style.imageRendering = 'pixelated';
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = '11px monospace';
  ctx.textBaseline = 'top';

  for (const cell of cells) {
    const { sd } = cell;
    let cx = cell.x;
    ctx.fillStyle = '#9aa0bd';
    ctx.fillText(`${cell.name}  ${sd.w}x${sd.h}  [${channels.join(' | ')}]`, cell.x, cell.y);
    for (const chn of channels) {
      const img = channelImage(sd, chn);
      const tmp = document.createElement('canvas');
      tmp.width = sd.w;
      tmp.height = sd.h;
      tmp.getContext('2d').putImageData(img, 0, 0);
      const top = cell.y + LABEL;
      if (chn === 'albedo') drawChecker(ctx, cx, top, sd.w * scale, sd.h * scale, scale * 4);
      else { ctx.fillStyle = chn === 'lit' ? '#07080f' : '#000'; ctx.fillRect(cx, top, sd.w * scale, sd.h * scale); }
      ctx.drawImage(tmp, cx, top, sd.w * scale, sd.h * scale);
      if (sd.frames && chn === 'albedo') {
        ctx.strokeStyle = 'rgba(255,80,160,0.55)';
        ctx.lineWidth = 1;
        for (const f of sd.frames) ctx.strokeRect(cx + f.x * scale + 0.5, top + f.y * scale + 0.5, f.w * scale - 1, f.h * scale - 1);
      }
      cx += sd.w * scale + GAP;
    }
  }
  (document.getElementById('app') || document.body).appendChild(canvas);
  return canvas;
}

function drawChecker(ctx, x, y, w, h, s) {
  for (let j = 0; j * s < h; j++) {
    for (let i = 0; i * s < w; i++) {
      ctx.fillStyle = (i + j) & 1 ? '#3a3a4a' : '#2c2c3a';
      ctx.fillRect(x + i * s, y + j * s, Math.min(s, w - i * s), Math.min(s, h - j * s));
    }
  }
}

const lin = (v) => Math.pow(v / 255, 2.2);
const enc = (v) => Math.round(255 * Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2));

/** Build an ImageData visualising one channel of a SpriteData. */
function channelImage(sd, chn) {
  const { w, h, albedo, normal, emissive } = sd;
  const out = new ImageData(w, h);
  const o = out.data;
  // software "night street" preview light rig
  const amb = [0.07, 0.09, 0.16];
  const keyDir = norm3([-0.55, 0.6, 0.58]);   // from the upper left, in front of the sprite
  const keyCol = [1.25, 0.82, 0.46];
  const rimDir = norm3([0.9, 0.2, -0.38]);    // from the right, slightly behind
  const rimCol = [0.25, 0.75, 0.95];
  for (let i = 0; i < w * h * 4; i += 4) {
    const a = albedo[i + 3];
    if (chn === 'albedo') {
      o[i] = albedo[i]; o[i + 1] = albedo[i + 1]; o[i + 2] = albedo[i + 2]; o[i + 3] = a;
    } else if (chn === 'emissive') {
      o[i] = emissive[i]; o[i + 1] = emissive[i + 1]; o[i + 2] = emissive[i + 2]; o[i + 3] = 255;
    } else if (chn === 'normal') {
      o[i] = normal[i]; o[i + 1] = normal[i + 1]; o[i + 2] = normal[i + 2]; o[i + 3] = a ? 255 : 40;
    } else { // lit
      if (!a) { o[i + 3] = 0; continue; }
      const nx = normal[i] / 127.5 - 1;
      const ny = normal[i + 1] / 127.5 - 1;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      const gloss = normal[i + 2] / 255;
      const kd = Math.max(0, nx * keyDir[0] + ny * keyDir[1] + nz * keyDir[2]);
      const nl = Math.hypot(nx, ny) + 1e-5;
      const rim = Math.max(0, (nx / nl) * rimDir[0] + (ny / nl) * rimDir[1]) * (1 - nz) * (1 - nz) * 2.2
        + Math.max(0, nx * rimDir[0] + ny * rimDir[1] + nz * rimDir[2]);
      const hx = keyDir[0];
      const hy = keyDir[1];
      const hz = keyDir[2] + 1;
      const hl = Math.hypot(hx, hy, hz);
      const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), 8 + gloss * 80) * gloss * 0.8;
      const rgb = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const alb = lin(albedo[i + c]);
        let v = alb * (amb[c] + keyCol[c] * kd + rimCol[c] * rim) + keyCol[c] * spec + lin(emissive[i + c]) * 4.0;
        v = v / (1 + v * 0.6); // soft tonemap
        rgb[c] = v;
      }
      o[i] = enc(rgb[0]); o[i + 1] = enc(rgb[1]); o[i + 2] = enc(rgb[2]); o[i + 3] = 255;
    }
  }
  return out;
}

function norm3(v) {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
}
