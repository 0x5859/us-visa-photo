import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backgroundStats, faceLight, sharpness, toGray } from '../../src/pixels.js';

const S = 64;
function image(fn, size = S) {
  const d = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, g, b, a = 255] = fn(x, y);
    d.set([r, g, b, a], (y * size + x) * 4);
  }
  return d;
}
// Person occupies a centred column (x 24..39, y ≥ 20).
const person = (x, y) => x >= 24 && x < 40 && y >= 20;
const mask = (() => {
  const m = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) m[y * S + x] = person(x, y) ? 1 : 0;
  return m;
})();
const ALL = { x0: 0, y0: 0, x1: S, y1: S };

test('white background → bright, neutral, uniform, clean', () => {
  const s = backgroundStats(image((x, y) => (person(x, y) ? [90, 60, 50] : [245, 245, 245])), mask, S, ALL);
  assert.ok(s.meanL > 240 && s.chroma < 0.02 && s.std < 1 && s.edgeFrac === 0, JSON.stringify(s));
  assert.ok(Math.abs(s.shadowRatio - 1) < 0.01);
});

test('grey wall → meanL ≈ 128', () => {
  const s = backgroundStats(image(() => [128, 128, 128]), mask, S, ALL);
  assert.ok(Math.abs(s.meanL - 128) < 1);
});

test('beige wall has a measurable tint', () => {
  const s = backgroundStats(image(() => [230, 215, 190]), mask, S, ALL);
  assert.ok(s.chroma > 0.12 && s.chroma < 0.2, `chroma=${s.chroma}`);
});

test('striped background → many edges and high spread', () => {
  const s = backgroundStats(image((x) => (Math.floor(x / 3) % 2 ? [250, 250, 250] : [40, 40, 40])), mask, S, ALL);
  assert.ok(s.edgeFrac > 0.2 && s.std > 50, JSON.stringify(s));
});

test('shadow hugging the person lowers shadowRatio', () => {
  const near = (x, y) => !person(x, y) && x >= 16 && x < 48 && y >= 12;
  const s = backgroundStats(image((x, y) => (near(x, y) ? [180, 180, 180] : [230, 230, 230])), mask, S, ALL);
  assert.ok(s.shadowRatio < 0.9, `shadowRatio=${s.shadowRatio}`);
});

test('pixels outside the frame (alpha 0) are ignored', () => {
  const s = backgroundStats(image((x) => (x < 8 ? [0, 0, 0, 0] : [240, 240, 240])), mask, S, ALL);
  assert.ok(s.meanL > 239, `meanL=${s.meanL}`);
});

test('region limits the pixels used', () => {
  const s = backgroundStats(image((x) => (x < 32 ? [240, 240, 240] : [60, 60, 60])), mask, S, { x0: 0, y0: 0, x1: 20, y1: S });
  assert.ok(s.meanL > 239);
});

test('half-dark face → ratio > 1.4 and darker side reported in image terms', () => {
  const img = image((x) => (x < 32 ? [60, 60, 60] : [140, 140, 140]));
  const r = faceLight(img, S, S, { left: [{ x: 16, y: 32, r: 6 }], right: [{ x: 48, y: 32, r: 6 }] });
  assert.ok(r.ratio > 1.4, `ratio=${r.ratio}`);
  assert.equal(r.darkerSide, 'left');
  assert.ok(r.clipFrac === 0);
});

test('blown-out face reports clipped fraction', () => {
  const img = image(() => [255, 255, 255]);
  const r = faceLight(img, S, S, { left: [{ x: 16, y: 32, r: 6 }], right: [{ x: 48, y: 32, r: 6 }] });
  assert.ok(r.clipFrac > 0.99 && Math.abs(r.ratio - 1) < 1e-9);
});

test('blurred texture has lower sharpness than sharp texture', () => {
  const sharpImg = image((x, y) => ((x + y) % 2 ? [255, 255, 255] : [0, 0, 0]));
  const blurImg = image((x) => { const v = 128 + 60 * Math.sin(x / 6); return [v, v, v]; });
  assert.ok(sharpness(toGray(sharpImg, S, S), S, S) > 10 * sharpness(toGray(blurImg, S, S), S, S));
});
