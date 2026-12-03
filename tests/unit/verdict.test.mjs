import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutFacts, verdictFor } from '../../src/verdict.js';

const pass = (id) => ({ id, status: 'pass', key: `${id}.ok`, vars: {}, blocking: false });
const base = () => ({
  checks: [pass('face'), pass('yaw')],
  r: 0.59, e: 0.625, side: 700, topMargin: 0.08, centerOffset: 0,
  encoded: { ok: true },
});

test('all clean → ready', () => {
  assert.deepEqual(verdictFor(base()), { key: 'verdict.ok', vars: {}, tone: 'pass' });
});

test('a blocking check → retake, with that check as the reason', () => {
  const v = verdictFor({ ...base(), checks: [{ id: 'eyes', status: 'fail', key: 'eyes.closed', vars: {}, blocking: true }] });
  assert.equal(v.key, 'verdict.retake');
  assert.equal(v.tone, 'fail');
  assert.equal(v.reason.key, 'eyes.closed');
});

test('top of the head cut off → fail even when the ratios are in range', () => {
  assert.equal(verdictFor({ ...base(), topMargin: -0.02 }).key, 'verdict.cutoff');
});

test('crop under 600 source pixels → low-resolution verdict', () => {
  const v = verdictFor({ ...base(), side: 420 });
  assert.equal(v.key, 'verdict.lowres');
  assert.equal(v.vars.px, 420);
});

test('ratios outside the official range → layout verdict', () => {
  assert.equal(verdictFor({ ...base(), r: 0.72 }).key, 'verdict.layout');
});

test('file outside the size window → file verdict', () => {
  assert.equal(verdictFor({ ...base(), encoded: { ok: false } }).key, 'verdict.file');
});

test('ratio close to an official limit only warns', () => {
  const v = verdictFor({ ...base(), r: 0.685 });
  assert.equal(v.key, 'verdict.notes');
  assert.equal(v.tone, 'warn');
});

test('off-centre head warns', () => {
  assert.equal(verdictFor({ ...base(), centerOffset: 0.09 }).key, 'verdict.notes');
});

test('layoutFacts grades head, eye, top margin and centring', () => {
  const f = layoutFacts({ r: 0.685, e: 0.62, topMargin: -0.01, centerOffset: 0.02 });
  assert.equal(f.head, 'warn');
  assert.equal(f.eye, 'pass');
  assert.equal(f.top, 'fail');
  assert.equal(f.centre, 'pass');
});
