import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, CHECK_ORDER } from '../../src/checks.js';
import { t } from '../../src/strings.js';

const good = () => ({
  faces: 1,
  face: {
    yaw: 0, pitch: 0, roll: 0,
    blend: { eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, jawOpen: 0.01, mouthSmileLeft: 0.02, mouthSmileRight: 0.02 },
  },
  crop: { ok: true, issues: [], side: 900, r: 0.59, e: 0.625 },
  bg: { meanL: 230, chroma: 0.02, std: 4, edgeFrac: 0, shadowRatio: 0.99, n: 5000, frac: 0.5 },
  light: { meanL: 140, ratio: 1.05, darkerSide: 'left', clipFrac: 0 },
  sharp: 500,
  motion: 0.005,
  distanceM: 1.0,
  image: { gray: false, transparent: false },
});
const run = (a, mode = 'solo') => Object.fromEntries(evaluate(a, { mode }).map((c) => [c.id, c]));
const msg = (c, mode = 'solo') => t(c.key, c.vars, mode);

test('checks come back in priority order', () => {
  assert.deepEqual(evaluate(good(), { mode: 'solo' }).map((c) => c.id), CHECK_ORDER);
});

test('all good → every check passes', () => {
  const r = run(good());
  for (const c of Object.values(r)) assert.equal(c.status, 'pass', `${c.id}: ${c.key}`);
});

test('no face → face fails and the rest are not applicable', () => {
  const r = run({ ...good(), faces: 0, face: null, crop: null });
  assert.equal(r.face.status, 'fail');
  assert.equal(r.face.blocking, true);
  assert.equal(r.yaw.status, 'na');
});

test('two faces → single fails (blocking)', () => {
  const r = run({ ...good(), faces: 2 });
  assert.equal(r.single.status, 'fail');
  assert.equal(r.single.blocking, true);
});

test('room-above: helper is told to aim higher, solo person to move down', () => {
  const a = { ...good(), crop: { ok: false, issues: ['room-above'], side: 700 } };
  assert.equal(run(a).framing.status, 'fail');
  assert.match(msg(run(a, 'helper').framing, 'helper'), /aim the camera a little higher/i);
  assert.match(msg(run(a, 'solo').framing, 'solo'), /move down/i);
});

test('direction words: face too near the image-left edge → solo "move to your left"', () => {
  const a = { ...good(), crop: { ok: false, issues: ['room-left'], side: 700 } };
  assert.match(msg(run(a).framing), /to your left/i);
  assert.match(msg(run(a, 'helper').framing, 'helper'), /camera a little to the left/i);
});

test('too far is reported as resolution, not framing', () => {
  const r = run({ ...good(), crop: { ok: false, issues: ['too-far'], side: 400 } });
  assert.equal(r.framing.status, 'pass');
  assert.equal(r.resolution.status, 'fail');
  assert.match(msg(r.resolution), /closer/i);
});

test('marginal resolution only warns', () => {
  const r = run({ ...good(), crop: { ok: true, issues: [], side: 640 } });
  assert.equal(r.resolution.status, 'warn');
  assert.equal(r.resolution.blocking, false);
});

test('yaw > 0 (turned to their left) → "turn … to your right"', () => {
  const a = good();
  a.face.yaw = 14;
  const r = run(a);
  assert.equal(r.yaw.status, 'fail');
  assert.match(msg(r.yaw), /to your right/i);
});

test('small yaw only warns', () => {
  const a = good();
  a.face.yaw = -8;
  assert.equal(run(a).yaw.status, 'warn');
});

test('chin down → raise chin; head tilted to left shoulder → toward right shoulder', () => {
  const a = good();
  a.face.pitch = 15;
  a.face.roll = 9;
  const r = run(a);
  assert.match(msg(r.pitch), /raise your chin/i);
  assert.match(msg(r.roll), /right shoulder/i);
});

test('blink 0.8 → eyes fail', () => {
  const a = good();
  a.face.blend.eyeBlinkRight = 0.8;
  const r = run(a);
  assert.equal(r.eyes.status, 'fail');
  assert.equal(r.eyes.blocking, true);
});

test('open mouth and smile fail', () => {
  const a = good();
  a.face.blend.jawOpen = 0.3;
  a.face.blend.mouthSmileLeft = 0.7;
  const r = run(a);
  assert.equal(r.mouth.status, 'fail');
  assert.equal(r.smile.status, 'fail');
});

test('looking down at the screen only warns', () => {
  const a = good();
  a.face.blend.eyeLookDownLeft = 0.6;
  const r = run(a);
  assert.equal(r.gaze.status, 'warn');
  assert.equal(r.gaze.blocking, false);
});

test('darker image-left side of the face is the subject\'s right side', () => {
  const r = run({ ...good(), light: { meanL: 120, ratio: 1.6, darkerSide: 'left', clipFrac: 0 } });
  assert.equal(r.light.status, 'fail');
  assert.match(msg(r.light), /your right side/i);
});

test('dark, tinted, busy and shadowed backgrounds each fail with their own message', () => {
  const cases = [
    [{ meanL: 120 }, /background/i, 'bg.dark'],
    [{ chroma: 0.3 }, /colou?r/i, 'bg.color'],
    [{ edgeFrac: 0.2 }, /plain/i, 'bg.busy'],
    [{ shadowRatio: 0.7 }, /shadow/i, 'bg.shadow'],
  ];
  for (const [patch, re, key] of cases) {
    const r = run({ ...good(), bg: { ...good().bg, ...patch } });
    assert.equal(r.background.status, 'fail', key);
    assert.equal(r.background.key, key);
    assert.match(msg(r.background), re);
  }
});

test('background not visible → not applicable', () => {
  assert.equal(run({ ...good(), bg: null }).background.status, 'na');
});

test('overexposed face fails exposure', () => {
  assert.equal(run({ ...good(), light: { meanL: 245, ratio: 1, darkerSide: 'left', clipFrac: 0.2 } }).exposure.status, 'fail');
});

test('moving → still warns; close distance warns', () => {
  const r = run({ ...good(), motion: 0.1, distanceM: 0.3 });
  assert.equal(r.still.status, 'warn');
  assert.equal(r.distance.status, 'warn');
});

test('smooth light gradient on the wall is reported as uneven light, not clutter', () => {
  const r = run({ ...good(), bg: { ...good().bg, std: 45, edgeFrac: 0 } });
  assert.equal(r.background.status, 'fail');
  assert.equal(r.background.key, 'bg.uneven');
  assert.match(msg(r.background), /evenly/i);
});

test('no face → message suggests coming closer', () => {
  const r = run({ ...good(), faces: 0, face: null, crop: null });
  assert.match(msg(r.face, 'solo'), /closer/i);
  assert.match(msg(r.face, 'helper'), /closer/i);
});

test('helper wording speaks about the subject in the third person', () => {
  const a = good();
  a.face.yaw = 14;
  assert.match(msg(run(a, 'helper').yaw, 'helper'), /their right/i);
  const l = run({ ...good(), light: { meanL: 120, ratio: 1.6, darkerSide: 'left', clipFrac: 0 } }, 'helper');
  assert.match(msg(l.light, 'helper'), /their right side/i);
});

test('grayscale photo fails the color check', () => {
  const r = run({ ...good(), image: { gray: true, transparent: false } });
  assert.equal(r.color.status, 'fail');
  assert.match(msg(r.color), /color/i);
});

test('transparent (removed) background fails the edited check', () => {
  const r = run({ ...good(), image: { gray: false, transparent: true } });
  assert.equal(r.edited.status, 'fail');
  assert.match(msg(r.edited), /transparent/i);
});

test('image checks are not applicable without image info (live frames)', () => {
  const { image, ...rest } = good();
  void image;
  const r = run(rest);
  assert.equal(r.color.status, 'na');
  assert.equal(r.edited.status, 'na');
});
