// Turning a crop of the original image into the downloadable files.
import { makeCanvas } from './analyze.js';
import { encodeInWindow, normalizeJpeg, printSheetLayout } from './export.js';
import { RULES } from './rules.js';

/** High-quality square resample: halve repeatedly, then one final scale to n×n. */
export function renderCrop(src, crop, n) {
  const tol = 0.5;
  if (crop.left < -tol || crop.top < -tol || crop.left + crop.side > src.width + tol || crop.top + crop.side > src.height + tol) {
    throw new Error('Crop extends past the photo'); // never pad with invented pixels
  }
  let source = src;
  let sx = crop.left;
  let sy = crop.top;
  let s = crop.side;
  while (s > n * 2) {
    const half = Math.round(s / 2);
    const tmp = makeCanvas(half, half);
    const g = tmp.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, sx, sy, s, s, 0, 0, half, half);
    source = tmp;
    sx = 0;
    sy = 0;
    s = half;
  }
  const out = makeCanvas(n, n);
  const g = out.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, n, n);
  g.drawImage(source, sx, sy, s, s, 0, 0, n, n);
  return out;
}

export const toBlob = (canvas, type, quality) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode the image'))), type, quality));

async function finishJpeg(blob, dpi) {
  const bytes = normalizeJpeg(new Uint8Array(await blob.arrayBuffer()), dpi);
  return new Blob([bytes], { type: 'image/jpeg' });
}

/** The digital photo: n×n JPEG within the size window, density set to print at 2 in. */
export async function encodePhoto(src, crop, n) {
  const canvas = renderCrop(src, crop, n);
  const r = await encodeInWindow((q) => toBlob(canvas, 'image/jpeg', q), n, { margin: 512 });
  const blob = await finishJpeg(r.blob, Math.round(n / RULES.printInches));
  return {
    blob,
    canvas,
    bytes: blob.size,
    quality: r.quality,
    ratio: (n * n * 3) / blob.size,
    window: r.window,
    ok: blob.size >= r.window.min && blob.size <= r.window.max,
  };
}

/** 6×4 in sheet at 300 ppi with two 2×2 in photos and cut marks. */
export async function encodeSheet(src, crop) {
  const L = printSheetLayout();
  const c = makeCanvas(L.w, L.h);
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, L.w, L.h);
  const photo = renderCrop(src, crop, L.slots[0].size);
  g.strokeStyle = '#8b9196';
  g.lineWidth = 2;
  const gap = 14;
  const len = 40;
  for (const s of L.slots) {
    g.drawImage(photo, s.x, s.y);
    for (const [x, y, dx, dy] of [[s.x, s.y, -1, -1], [s.x + s.size, s.y, 1, -1], [s.x, s.y + s.size, -1, 1], [s.x + s.size, s.y + s.size, 1, 1]]) {
      g.beginPath();
      g.moveTo(x + dx * gap, y);
      g.lineTo(x + dx * (gap + len), y);
      g.moveTo(x, y + dy * gap);
      g.lineTo(x, y + dy * (gap + len));
      g.stroke();
    }
  }
  g.fillStyle = '#6b7177';
  g.font = "28px 'Inter', system-ui, sans-serif";
  g.textAlign = 'center';
  g.fillText('Print at 4 × 6 in (10 × 15 cm), actual size. Each photo is 2 × 2 in (51 × 51 mm): cut along the marks.', L.w / 2, L.h - 70);
  return finishJpeg(await toBlob(c, 'image/jpeg', 0.95), L.dpi);
}

export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
