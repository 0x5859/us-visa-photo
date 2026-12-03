import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Guide } from '../../src/guidance.js';

const chk = (id, status, blocking = status === 'fail') => ({ id, status, key: id, vars: {}, blocking });
const ok = (ids) => ids.map((id) => chk(id, 'pass'));
const IDS = ['face', 'single', 'framing', 'yaw', 'eyes', 'mouth', 'gaze', 'still'];
const withStatus = (over) => IDS.map((id) => (over[id] ? chk(id, over[id]) : chk(id, 'pass')));

test('all good → ready, no primary', () => {
  const r = new Guide().update(ok(IDS), 0);
  assert.equal(r.ready, true);
  assert.equal(r.primary, null);
});

test('no face → primary is face', () => {
  const r = new Guide().update(withStatus({ face: 'fail' }), 0);
  assert.equal(r.primary.id, 'face');
  assert.equal(r.ready, false);
});

test('fails outrank warnings', () => {
  const r = new Guide().update(withStatus({ yaw: 'warn', mouth: 'fail' }), 0);
  assert.equal(r.primary.id, 'mouth');
});

test('resolved primary switches immediately', () => {
  const g = new Guide();
  g.update(withStatus({ yaw: 'fail' }), 0);
  const r = g.update(withStatus({ eyes: 'fail' }), 100);
  assert.equal(r.primary.id, 'eyes');
});

test('primary held 900 ms while unresolved', () => {
  const g = new Guide();
  g.update(withStatus({ eyes: 'warn' }), 0);
  assert.equal(g.update(withStatus({ eyes: 'warn', mouth: 'fail' }), 100).primary.id, 'eyes');
  assert.equal(g.update(withStatus({ eyes: 'warn', mouth: 'fail' }), 950).primary.id, 'mouth');
});

test('a higher-priority failure interrupts the hold', () => {
  const g = new Guide();
  g.update(withStatus({ eyes: 'fail' }), 0);
  assert.equal(g.update(withStatus({ eyes: 'fail', face: 'fail' }), 100).primary.id, 'face');
});

test('warn doesn\'t block ready', () => {
  const r = new Guide().update(withStatus({ gaze: 'warn' }), 0);
  assert.equal(r.ready, true);
  assert.equal(r.primary.id, 'gaze');
});

test('ready requires holding still', () => {
  const r = new Guide().update(withStatus({ still: 'warn' }), 0);
  assert.equal(r.ready, false);
});

test('stableMs accumulates while ready and resets when not', () => {
  const g = new Guide();
  g.update(ok(IDS), 0);
  assert.equal(g.update(ok(IDS), 500).stableMs, 500);
  assert.equal(g.update(withStatus({ yaw: 'fail' }), 600).stableMs, 0);
  g.update(ok(IDS), 700);
  assert.equal(g.update(ok(IDS), 800).stableMs, 100);
});
