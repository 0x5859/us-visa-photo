import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byteWindow, encodeInWindow, normalizeJpeg, printSheetLayout } from '../../src/export.js';

const fakeBlob = (n) => ({ size: Math.round(n) });

test('600 px window is 54 000 … 240 000 bytes', () => {
  assert.deepEqual(byteWindow(600), { min: 54000, max: 240000 });
});

test('1200 px window minimum is 216 000 bytes', () => {
  assert.equal(byteWindow(1200).min, 216000);
});

test('encoder picks the highest quality that fits under the cap', async () => {
  const r = await encodeInWindow(async (q) => fakeBlob(q * 300000), 600);
  assert.ok(r.quality <= 0.8 && r.quality > 0.79, `q=${r.quality}`);
  assert.ok(r.bytes <= 240000);
  assert.equal(r.ok, true);
  assert.ok(Math.abs(r.ratio - (600 * 600 * 3) / r.bytes) < 1e-9);
});

test('full quality is used when it already fits', async () => {
  const r = await encodeInWindow(async (q) => fakeBlob(q * 100000), 600);
  assert.equal(r.quality, 1);
  assert.equal(r.ok, true);
});

test('ok is false when even quality 1 is below the 20:1 floor', async () => {
  const r = await encodeInWindow(async (q) => fakeBlob(q * 50000), 600);
  assert.equal(r.ok, false);
  assert.equal(r.quality, 1);
});

// Minimal JPEG byte streams.
const SOI = [0xff, 0xd8];
const APP0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
const APP1 = [0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
const REST = [0xff, 0xdb, 0x00, 0x04, 0x01, 0x02, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9];
const density = (u8) => {
  for (let p = 2; p < u8.length - 4;) {
    if (u8[p] !== 0xff) break;
    const len = (u8[p + 2] << 8) | u8[p + 3];
    if (u8[p + 1] === 0xe0) return { units: u8[p + 11], x: (u8[p + 12] << 8) | u8[p + 13], y: (u8[p + 14] << 8) | u8[p + 15] };
    p += 2 + len;
  }
  return null;
};

test('JFIF density patched to 300 dpi', () => {
  const out = normalizeJpeg(new Uint8Array([...SOI, ...APP0, ...REST]), 300);
  assert.deepEqual(density(out), { units: 1, x: 300, y: 300 });
  assert.equal(out.length, SOI.length + APP0.length + REST.length);
});

test('APP0 inserted when missing, EXIF removed', () => {
  const out = normalizeJpeg(new Uint8Array([...SOI, ...APP1, ...REST]), 300);
  assert.deepEqual(density(out), { units: 1, x: 300, y: 300 });
  assert.ok(!out.some((b, i) => b === 0xff && out[i + 1] === 0xe1), 'APP1 gone');
  assert.deepEqual([...out.slice(-REST.length)], REST);
});

test('sheet slots are 2 in at 300 dpi and inside the 6×4 in sheet', () => {
  const s = printSheetLayout();
  assert.equal(s.w, 1800);
  assert.equal(s.h, 1200);
  assert.equal(s.slots.length, 2);
  for (const slot of s.slots) {
    assert.equal(slot.size, 600);
    assert.ok(slot.x >= 0 && slot.y >= 0 && slot.x + slot.size <= s.w && slot.y + slot.size <= s.h);
  }
  assert.ok(s.slots[1].x - (s.slots[0].x + 600) >= 100, 'cutting gap');
});

test('margin leaves room for header changes after encoding', async () => {
  const r = await encodeInWindow(async (q) => fakeBlob(q * 300000), 600, { margin: 1000 });
  assert.ok(r.bytes <= 239000, `bytes=${r.bytes}`);
});
