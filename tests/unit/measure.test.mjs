import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureFace, estimateHeadTop, estimateDistanceM, poseFromMatrix, headRoi } from '../../src/measure.js';
import { headTopFromMask } from '../../src/segment.js';

const FRAME = { w: 1000, h: 1000 };

// Synthetic frontal face in normalized coordinates (unmirrored camera frame).
function face({ dyRightEye = 0 } = {}) {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const set = (i, x, y) => { lm[i] = { x, y, z: 0 }; };
  set(468, 0.45, 0.45); // iris, image-left
  set(473, 0.55, 0.45 + dyRightEye); // iris, image-right
  set(469, 0.456, 0.45); set(471, 0.444, 0.45);
  set(474, 0.556, 0.45 + dyRightEye); set(476, 0.544, 0.45 + dyRightEye);
  set(10, 0.5, 0.35); // forehead
  set(152, 0.5, 0.65); // chin
  set(234, 0.40, 0.5); set(454, 0.60, 0.5); // cheek extremes
  set(1, 0.5, 0.52); // nose tip
  return lm;
}
const I = Array.from({ length: 16 }, (_, i) => (i % 5 === 0 ? 1 : 0));

test('level eyes → roll 0', () => {
  const f = measureFace(face(), I, [], FRAME);
  assert.ok(Math.abs(f.roll) < 1e-9);
});

test('image-right eye lower → roll > 0 (tilt toward subject\'s left shoulder)', () => {
  const f = measureFace(face({ dyRightEye: 0.02 }), I, [], FRAME);
  assert.ok(f.roll > 5, `roll=${f.roll}`);
});

test('eyeL is the image-left iris regardless of index order', () => {
  const lm = face();
  [lm[468], lm[473]] = [lm[473], lm[468]];
  const f = measureFace(lm, I, [], FRAME);
  assert.ok(f.eyeL.x < f.eyeR.x);
  assert.equal(f.eyeY, 450);
  assert.ok(Math.abs(f.ipd - 100) < 1e-9);
});

test('basic geometry in frame pixels', () => {
  const f = measureFace(face(), I, [{ categoryName: 'eyeBlinkLeft', score: 0.1 }], FRAME);
  assert.equal(f.chinY, 650);
  assert.equal(f.foreheadY, 350);
  assert.equal(f.centerX, 500);
  assert.ok(Math.abs(f.irisPx - 12) < 1e-9);
  assert.equal(f.blend.eyeBlinkLeft, 0.1);
});

test('identity matrix → yaw 0, pitch 0', () => {
  const p = poseFromMatrix(I);
  assert.ok(Math.abs(p.yaw) < 1e-9 && Math.abs(p.pitch) < 1e-9);
});

test('nose turned toward image right → yaw > 0 (subject turned to their left)', () => {
  const a = (15 * Math.PI) / 180;
  // Rotation about +Y, column-major 4×4.
  const m = [Math.cos(a), 0, -Math.sin(a), 0, 0, 1, 0, 0, Math.sin(a), 0, Math.cos(a), 0, 0, 0, -50, 1];
  const p = poseFromMatrix(m);
  assert.ok(Math.abs(p.yaw - 15) < 1e-6, `yaw=${p.yaw}`);
});

test('nose tipped down → pitch > 0 (chin down)', () => {
  const a = (10 * Math.PI) / 180;
  // Rotation about +X maps +Z (nose) to (0, -sin, cos): downward with Y up.
  const m = [1, 0, 0, 0, 0, Math.cos(a), Math.sin(a), 0, 0, -Math.sin(a), Math.cos(a), 0, 0, 0, -50, 1];
  const p = poseFromMatrix(m);
  assert.ok(Math.abs(p.pitch - 10) < 1e-6, `pitch=${p.pitch}`);
});

test('head top estimate sits above the forehead', () => {
  const f = measureFace(face(), I, [], FRAME);
  assert.ok(Math.abs(estimateHeadTop(f) - (350 - 0.33 * 300)) < 1e-9);
});

test('distance from iris size: 17.5 px iris in 1920 frame ≈ 1 m', () => {
  const d = estimateDistanceM(17.5, { w: 1920, h: 1080 });
  assert.ok(Math.abs(d - 1.0) < 0.03, `d=${d}`);
});

test('head ROI is square, centred on the face and reaches well above the forehead', () => {
  const f = measureFace(face(), I, [], FRAME);
  const roi = headRoi(f);
  assert.ok(Math.abs(roi.x + roi.side / 2 - 500) < 1e-9);
  // Big hair can put the top of the head ~1 face-height above the forehead,
  // and the crop can then reach ~1 face-height below the chin.
  assert.ok(roi.y < f.foreheadY - 1.1 * (f.chinY - f.foreheadY));
  assert.ok(roi.y + roi.side > f.chinY + 1.1 * (f.chinY - f.foreheadY));
});

// Mask helpers: person = disc (head) in a 256×256 ROI that maps 1:1 to frame px.
function discMask(cx, cy, r, size = 256) {
  const m = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    m[y * size + x] = (x - cx) ** 2 + (y - cy) ** 2 <= r * r ? 1 : 0;
  }
  return m;
}
const maskFace = { foreheadY: 110, chinY: 210, faceLeftX: 90, faceRightX: 166 };

test('mask top found within tolerance', () => {
  const y = headTopFromMask(discMask(128, 150, 80), 256, { x: 0, y: 0, side: 256 }, maskFace);
  assert.ok(y !== null && Math.abs(y - 71) <= 4, `y=${y}`);
});

test('mask top maps back through the ROI transform', () => {
  const y = headTopFromMask(discMask(128, 150, 80), 256, { x: 100, y: 200, side: 512 }, {
    foreheadY: 200 + 220, chinY: 200 + 420, faceLeftX: 100 + 180, faceRightX: 100 + 332,
  });
  assert.ok(y !== null && Math.abs(y - (200 + 2 * 71)) <= 8, `y=${y}`);
});

test('mask without a head returns null', () => {
  assert.equal(headTopFromMask(new Float32Array(256 * 256), 256, { x: 0, y: 0, side: 256 }, maskFace), null);
});

test('person touching the ROI top is rejected (head may be cut off)', () => {
  assert.equal(headTopFromMask(discMask(128, 120, 200), 256, { x: 0, y: 0, side: 256 }, maskFace), null);
});
