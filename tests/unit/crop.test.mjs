import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../../src/rules.js';
import { adjustCrop, clampCrop, cropFromRatios, headTopMargin, insideFrame, solveCrop } from '../../src/crop.js';

const HD = { w: 1920, h: 1080 };
const head = (topY, h, centerX = 960, eyeFrac = 0.5) => ({
  topY, chinY: topY + h, eyeY: topY + eyeFrac * h, centerX,
});
const ratiosOf = (hd, c) => ({
  r: (hd.chinY - hd.topY) / c.side,
  e: (c.top + c.side - hd.eyeY) / c.side,
});

test('cropFromRatios places eye line and head size exactly', () => {
  const hd = head(240, 400);
  const c = cropFromRatios(hd, 0.6, 0.62);
  const { r, e } = ratiosOf(hd, c);
  assert.ok(Math.abs(r - 0.6) < 1e-9);
  assert.ok(Math.abs(e - 0.62) < 1e-9);
  assert.ok(Math.abs(c.left + c.side / 2 - 960) < 1e-9);
});

test('centred head in 1920×1080 → ok, r≈0.59, e≈0.625', () => {
  const res = solveCrop(head(240, 400), HD);
  assert.equal(res.ok, true);
  assert.deepEqual(res.issues, []);
  assert.ok(Math.abs(res.r - 0.59) < 0.003, `r=${res.r}`);
  assert.ok(Math.abs(res.e - 0.625) < 0.003, `e=${res.e}`);
});

test('ratios of returned crop are within RULES', () => {
  for (const [top, h, cx] of [[240, 400, 960], [60, 420, 700], [300, 330, 1200], [120, 600, 960]]) {
    const hd = head(top, h, cx);
    const res = solveCrop(hd, HD);
    if (!res.ok) continue;
    const { r, e } = ratiosOf(hd, res);
    assert.ok(r >= RULES.head.min && r <= RULES.head.max, `r=${r}`);
    assert.ok(e >= RULES.eye.min && e <= RULES.eye.max, `e=${e}`);
  }
});

test('crop always contains head top with margin and stays inside the frame', () => {
  for (let top = 10; top < 500; top += 37) {
    for (const h of [330, 420, 520, 640]) {
      const hd = head(top, h, 900, 0.55);
      const res = solveCrop(hd, HD);
      if (!res.ok) continue;
      assert.ok(hd.topY - res.top >= 0.02 * res.side - 1e-9, 'margin above head');
      assert.ok(res.top >= -1e-9 && res.left >= -1e-9, 'inside top/left');
      assert.ok(res.top + res.side <= HD.h + 1e-9 && res.left + res.side <= HD.w + 1e-9, 'inside bottom/right');
      assert.ok(res.side >= RULES.px.min, 'resolution');
    }
  }
});

test('prefers the nearest feasible crop when the ideal one is clipped', () => {
  const res = solveCrop(head(40, 400), HD);
  assert.equal(res.ok, true);
  assert.ok(res.e > 0.625, `e=${res.e}`);
  assert.ok(res.top >= 0);
});

test('infeasible: needs room above', () => {
  const res = solveCrop(head(5, 400), HD);
  assert.equal(res.ok, false);
  assert.ok(res.issues.includes('room-above'), res.issues.join());
});

test('infeasible: needs room below', () => {
  const res = solveCrop(head(560, 400), HD);
  assert.equal(res.ok, false);
  assert.ok(res.issues.includes('room-below'), res.issues.join());
});

test('infeasible: needs room on the image-left side', () => {
  const res = solveCrop(head(240, 400, 100), HD);
  assert.equal(res.ok, false);
  assert.deepEqual(res.issues, ['room-left']);
});

test('too close: head 900 px tall in 1080p', () => {
  const res = solveCrop(head(90, 900), HD);
  assert.equal(res.ok, false);
  assert.deepEqual(res.issues, ['too-close']);
});

test('too far: head 200 px tall', () => {
  const res = solveCrop(head(400, 200), HD);
  assert.equal(res.ok, false);
  assert.deepEqual(res.issues, ['too-far']);
});

test('portrait frame crop (1080×1920)', () => {
  const res = solveCrop(head(700, 500, 540), { w: 1080, h: 1920 });
  assert.equal(res.ok, true);
  assert.ok(res.side <= 1080);
});

test('minSide option lowers the resolution floor for uploads', () => {
  const hd = head(400, 200);
  assert.equal(solveCrop(hd, HD).ok, false);
  assert.equal(solveCrop(hd, HD, { minSide: 0 }).ok, true);
});

test('official-range fallback finds a crop the safety range cannot', () => {
  // Head 715 px tall in a 1080-px frame: needs r > 0.66 (outside the safety range, inside 0.69).
  const hd = head(40, 715, 960, 0.5);
  assert.deepEqual(solveCrop(hd, HD).issues, ['too-close']);
  const wide = solveCrop(hd, HD, { rRange: [RULES.head.min, RULES.head.max], eRange: [RULES.eye.min, RULES.eye.max] });
  assert.equal(wide.ok, true);
  const { r, e } = ratiosOf(hd, wide);
  assert.ok(r <= RULES.head.max + 1e-9 && e <= RULES.eye.max + 1e-9, `r=${r} e=${e}`);
});

test('insideFrame accepts crops on the edge and rejects ones past it', () => {
  assert.equal(insideFrame({ left: 0, top: 0, side: 1080 }, HD), true);
  assert.equal(insideFrame({ left: -1, top: 0, side: 600 }, HD), false);
  assert.equal(insideFrame({ left: 1400, top: 0, side: 600 }, HD), false);
});

test('clampCrop shifts, then shrinks, a crop into the frame', () => {
  assert.deepEqual(clampCrop({ left: -50, top: 600, side: 600 }, HD), { left: 0, top: 480, side: 600 });
  assert.deepEqual(clampCrop({ left: 100, top: -10, side: 1300 }, HD), { left: 100, top: 0, side: 1080 });
});

test('headTopMargin is negative when the hair is cut off', () => {
  const hd = head(100, 400);
  assert.ok(headTopMargin(hd, { left: 0, top: 120, side: 700 }) < 0);
  assert.ok(Math.abs(headTopMargin(hd, { left: 0, top: 30, side: 700 }) - 0.1) < 1e-9);
});

test('adjustCrop keeps a shifted crop shifted and inside the frame', () => {
  // Face near the image-left edge: the recommended crop had to move right.
  const hd = head(240, 400, 250);
  const current = { left: 0, top: 186, side: 678 };
  const c = adjustCrop(hd, HD, current, 0.6, 0.625);
  assert.ok(c && insideFrame(c, HD), JSON.stringify(c));
  assert.ok(Math.abs((hd.chinY - hd.topY) / c.side - 0.6) < 1e-9);
});

test('adjustCrop refuses a crop that would cut off the head', () => {
  const hd = head(240, 400);
  const current = cropFromRatios(hd, 0.59, 0.625);
  // Head 64 %, eyes 69 %: hair top above the crop.
  assert.equal(adjustCrop(hd, HD, current, 0.64, 0.69), null);
});

test('adjustCrop refuses a crop that cannot fit vertically', () => {
  const hd = head(40, 900);
  assert.equal(adjustCrop(hd, HD, { left: 0, top: 0, side: 1080 }, 0.53, 0.6), null);
});
