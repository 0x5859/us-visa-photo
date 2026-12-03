import { RULES } from './rules.js';

/** Allowed file size for a square JPEG of the given side (bytes). */
export function byteWindow(side) {
  return { min: Math.ceil((side * side * 3) / RULES.maxCompression), max: RULES.maxBytes };
}

/**
 * Highest JPEG quality whose file fits under the size cap.
 * @param encode async (quality 0..1) => Blob
 * @param margin bytes kept free under the cap (for metadata edits after encoding)
 * @returns {blob, quality, bytes, ratio, ok, window}
 */
export async function encodeInWindow(encode, side, { iterations = 7, margin = 0 } = {}) {
  const win = byteWindow(side);
  const cap = win.max - margin;
  const attempt = async (q) => {
    const blob = await encode(q);
    return { blob, quality: q, bytes: blob.size };
  };
  let best = await attempt(1);
  if (best.bytes > cap) {
    let lo = 0.5;
    let hi = 1;
    let fit = null;
    for (let i = 0; i < iterations; i++) {
      const mid = (lo + hi) / 2;
      const r = await attempt(mid);
      if (r.bytes <= cap) {
        fit = r;
        lo = mid;
      } else hi = mid;
    }
    best = fit ?? (await attempt(0.5));
  }
  return {
    ...best,
    ratio: (side * side * 3) / best.bytes,
    ok: best.bytes >= win.min && best.bytes <= win.max,
    window: win,
  };
}

const isJfif = (seg) =>
  seg.length >= 18 && seg[4] === 0x4a && seg[5] === 0x46 && seg[6] === 0x49 && seg[7] === 0x46 && seg[8] === 0;

const jfifSegment = (dpi) =>
  new Uint8Array([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01,
    dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0x00, 0x00]);

/**
 * Sets the JFIF pixel density (so a 600-px photo prints at 2 in) and drops
 * APP1 (EXIF/XMP) segments, which could carry a conflicting resolution or
 * private metadata. Pixel data is untouched.
 */
export function normalizeJpeg(u8, dpi) {
  if (u8[0] !== 0xff || u8[1] !== 0xd8) throw new Error('Not a JPEG file');
  const parts = [u8.subarray(0, 2)];
  let p = 2;
  let hasJfif = false;
  while (p + 4 <= u8.length && u8[p] === 0xff) {
    const marker = u8[p + 1];
    if (marker === 0xff) {
      p++; // fill byte
      continue;
    }
    if (marker === 0xda) break; // start of scan: the rest is image data
    const len = (u8[p + 2] << 8) | u8[p + 3];
    const seg = u8.subarray(p, p + 2 + len);
    if (marker === 0xe0 && isJfif(seg) && !hasJfif) {
      const s = seg.slice();
      s[11] = 1; // dots per inch
      s[12] = dpi >> 8;
      s[13] = dpi & 255;
      s[14] = dpi >> 8;
      s[15] = dpi & 255;
      parts.push(s);
      hasJfif = true;
    } else if (marker !== 0xe1) {
      parts.push(seg);
    }
    p += 2 + len;
  }
  parts.push(u8.subarray(p));
  if (!hasJfif) parts.splice(1, 0, jfifSegment(dpi));
  const out = new Uint8Array(parts.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of parts) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}

/** 6 × 4 in landscape sheet at 300 ppi with two 2 × 2 in photos side by side. */
export function printSheetLayout() {
  const dpi = RULES.printDpi;
  const w = 6 * dpi;
  const h = 4 * dpi;
  const size = RULES.printInches * dpi;
  const gap = dpi / 2;
  const x0 = (w - 2 * size - gap) / 2;
  const y = (h - size) / 2;
  return { w, h, dpi, slots: [{ x: x0, y, size }, { x: x0 + size + gap, y, size }] };
}
