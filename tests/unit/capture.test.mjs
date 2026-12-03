import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoCapture } from '../../src/capture.js';

const READY = (stableMs) => ({ ready: true, stableMs });
const NOT = { ready: false, stableMs: 0 };

test('fires after 800 ms stable + 3 s countdown', () => {
  const a = new AutoCapture();
  assert.equal(a.update(READY(0), 0).state, 'arming');
  assert.deepEqual(a.update(READY(800), 800), { state: 'countdown', count: 3 });
  assert.deepEqual(a.update(READY(1800), 1800), { state: 'countdown', count: 2 });
  assert.deepEqual(a.update(READY(3799), 3799), { state: 'countdown', count: 1 });
  assert.equal(a.update(READY(3800), 3800).state, 'fire');
});

test('not ready → idle', () => {
  assert.equal(new AutoCapture().update(NOT, 0).state, 'idle');
});

test('countdown cancels after 2 consecutive bad frames', () => {
  const a = new AutoCapture();
  a.update(READY(800), 800);
  assert.equal(a.update(NOT, 900).state, 'countdown');
  assert.equal(a.update(NOT, 1000).state, 'idle');
});

test('a single glitch is tolerated', () => {
  const a = new AutoCapture();
  a.update(READY(800), 800);
  a.update(NOT, 900);
  assert.equal(a.update(READY(0), 1000).state, 'countdown');
});

test('fires once until reset', () => {
  const a = new AutoCapture();
  a.update(READY(800), 0);
  assert.equal(a.update(READY(3800), 3000).state, 'fire');
  assert.equal(a.update(READY(4000), 3100).state, 'done');
  a.reset();
  assert.equal(a.update(READY(0), 5000).state, 'arming');
});
