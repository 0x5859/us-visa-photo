// Live overlay: the would-be 2×2 crop drawn around the head, with the eye band
// and head-height measurement, mapped onto the letterboxed (and maybe mirrored) video.
import { RULES } from './rules.js';

const COLORS = { pass: '#39b26f', warn: '#f0a531', fail: '#ff5f52', band: 'rgba(83, 189, 209, 0.20)', dim: '#7fd3e3' };
const MONO = "'JetBrains Mono', ui-monospace, Menlo, monospace";

/** Where the video content sits inside the stage (object-fit: contain). */
export function videoBox(stageW, stageH, vw, vh) {
  const scale = Math.min(stageW / vw, stageH / vh);
  const w = vw * scale;
  const h = vh * scale;
  return { scale, ox: (stageW - w) / 2, oy: (stageH - h) / 2, w, h };
}

function halo(ctx, draw, color, width) {
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = width + 3;
  draw();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  draw();
  ctx.stroke();
}

function pill(ctx, text, x, y, align, color) {
  ctx.font = `600 13px ${MONO}`;
  const w = ctx.measureText(text).width + 14;
  const left = align === 'right' ? x - w : x;
  ctx.fillStyle = 'rgba(10,14,18,0.78)';
  ctx.beginPath();
  ctx.roundRect ? ctx.roundRect(left, y - 11, w, 22, 6) : ctx.rect(left, y - 11, w, 22);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 7, y + 0.5);
}

/**
 * @param ctx   2D context of the overlay canvas, already scaled to CSS pixels
 * @param o     {stageW, stageH, frame:{w,h}, mirrored, face, crop, headTopY, state}
 */
export function drawOverlay(ctx, o) {
  ctx.clearRect(0, 0, o.stageW, o.stageH);
  const box = videoBox(o.stageW, o.stageH, o.frame.w, o.frame.h);
  const X = (x) => box.ox + (o.mirrored ? o.frame.w - x : x) * box.scale;
  const Y = (y) => box.oy + y * box.scale;

  if (!o.face || !o.crop) {
    // Where to put your face.
    const cx = box.ox + box.w / 2;
    const cy = box.oy + box.h * 0.42;
    const ry = box.h * 0.22;
    ctx.setLineDash([8, 8]);
    halo(ctx, () => { ctx.beginPath(); ctx.ellipse(cx, cy, ry * 0.74, ry, 0, 0, Math.PI * 2); }, 'rgba(255,255,255,0.85)', 2);
    ctx.setLineDash([]);
    return;
  }

  const c = o.crop;
  const xa = X(c.left);
  const xb = X(c.left + c.side);
  const x0 = Math.min(xa, xb);
  const S = c.side * box.scale;
  const y0 = Y(c.top);
  const color = COLORS[o.state] ?? COLORS.warn;

  // Dim everything outside the photo.
  ctx.fillStyle = 'rgba(6, 10, 13, 0.42)';
  ctx.beginPath();
  ctx.rect(box.ox, box.oy, box.w, box.h);
  ctx.rect(x0, y0, S, S);
  ctx.fill('evenodd');

  // Allowed eye band (56–69 % up from the bottom).
  const bandTop = y0 + S * (1 - RULES.eye.max);
  const bandBot = y0 + S * (1 - RULES.eye.min);
  ctx.fillStyle = COLORS.band;
  ctx.fillRect(x0, bandTop, S, bandBot - bandTop);

  // Crop marks at the corners.
  const m = Math.max(14, S * 0.09);
  const corners = [
    [x0, y0, 1, 1], [x0 + S, y0, -1, 1], [x0, y0 + S, 1, -1], [x0 + S, y0 + S, -1, -1],
  ];
  halo(ctx, () => {
    ctx.beginPath();
    for (const [x, y, dx, dy] of corners) {
      ctx.moveTo(x + dx * m, y);
      ctx.lineTo(x, y);
      ctx.lineTo(x, y + dy * m);
    }
  }, color, 3);

  // Measured eye line, head top and chin.
  const f = o.face;
  const fl = Math.min(X(f.faceLeftX), X(f.faceRightX));
  const fr = Math.max(X(f.faceLeftX), X(f.faceRightX));
  halo(ctx, () => { ctx.beginPath(); ctx.moveTo(fl, Y(f.eyeY)); ctx.lineTo(fr, Y(f.eyeY)); }, '#ffffff', 1.5);
  ctx.setLineDash([5, 5]);
  for (const y of [o.headTopY, f.chinY]) {
    halo(ctx, () => { ctx.beginPath(); ctx.moveTo(fl, Y(y)); ctx.lineTo(fr, Y(y)); }, 'rgba(255,255,255,0.9)', 1.25);
  }
  ctx.setLineDash([]);

  // Head-height bracket on the right, eye height on the left.
  const bx = Math.min(x0 + S + 12, o.stageW - 70);
  const yt = Y(o.headTopY);
  const yc = Y(f.chinY);
  halo(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(bx, yt); ctx.lineTo(bx, yc);
    ctx.moveTo(bx - 5, yt); ctx.lineTo(bx + 5, yt);
    ctx.moveTo(bx - 5, yc); ctx.lineTo(bx + 5, yc);
  }, COLORS.dim, 1.5);
  const headPct = (100 * (f.chinY - o.headTopY)) / c.side;
  const eyePct = (100 * (c.top + c.side - f.eyeY)) / c.side;
  const inHead = headPct >= RULES.head.min * 100 && headPct <= RULES.head.max * 100;
  const inEye = eyePct >= RULES.eye.min * 100 && eyePct <= RULES.eye.max * 100;
  pill(ctx, `head ${headPct.toFixed(0)}%`, bx + 8, (yt + yc) / 2, 'left', inHead ? COLORS.dim : COLORS.fail);
  pill(ctx, `eyes ${eyePct.toFixed(0)}%`, Math.max(x0 - 8, 76), Y(f.eyeY), 'right', inEye ? COLORS.dim : COLORS.fail);
}

/** Live preview of the cropped photo. */
export function drawThumb(ctx, video, frame, crop, mirrored) {
  const n = ctx.canvas.width;
  ctx.save();
  ctx.fillStyle = '#d9dee2';
  ctx.fillRect(0, 0, n, n);
  if (crop) {
    if (mirrored) {
      ctx.translate(n, 0);
      ctx.scale(-1, 1);
    }
    const x0 = Math.max(0, crop.left);
    const y0 = Math.max(0, crop.top);
    const x1 = Math.min(frame.w, crop.left + crop.side);
    const y1 = Math.min(frame.h, crop.top + crop.side);
    if (x1 > x0 && y1 > y0) {
      const s = n / crop.side;
      ctx.drawImage(video, x0, y0, x1 - x0, y1 - y0, (x0 - crop.left) * s, (y0 - crop.top) * s, (x1 - x0) * s, (y1 - y0) * s);
    }
  }
  ctx.restore();
}

