import { THRESHOLDS as T } from './config.js';

// Priority order: the first failing check becomes the spoken/primary instruction.
export const CHECK_ORDER = Object.freeze([
  'face', 'single', 'color', 'edited', 'framing', 'resolution', 'yaw', 'pitch', 'roll', 'eyes', 'mouth',
  'smile', 'gaze', 'light', 'exposure', 'background', 'sharp', 'still', 'distance',
]);

// Advisory checks never block capture.
const ADVISORY = new Set(['gaze', 'still', 'distance']);

const gradeMax = (v, [pass, warn]) => (v <= pass ? 'pass' : v <= warn ? 'warn' : 'fail');
const gradeMin = (v, [pass, warn]) => (v >= pass ? 'pass' : v >= warn ? 'warn' : 'fail');

// Unmirrored camera frame: image-left is the subject's right.
const subjectSide = (imageSide) => (imageSide === 'left' ? 'right' : 'left');

/**
 * Turn one frame's measurements into check results.
 * @param a   {faces, face, crop, bg, light, sharp, motion, distanceM, image?: {gray, transparent}}
 * @param ctx {mode: 'helper'|'solo'} (wording is resolved later by strings.t)
 * @returns   [{id, status: 'pass'|'warn'|'fail'|'na', key, vars, blocking}] in CHECK_ORDER
 */
export function evaluate(a, ctx = {}) {
  void ctx;
  const out = new Map();
  const set = (id, status, key = `${id}.ok`, vars = {}) =>
    out.set(id, { id, status, key, vars, blocking: status === 'fail' && !ADVISORY.has(id) });

  set('face', a.faces > 0 && a.face ? 'pass' : 'fail', a.faces > 0 ? 'face.ok' : 'face.none');
  if (!a.face) return finish(out);
  set('single', a.faces > 1 ? 'fail' : 'pass', a.faces > 1 ? 'single.many' : 'single.ok');
  if (a.image) {
    set('color', a.image.gray ? 'fail' : 'pass', a.image.gray ? 'image.gray' : 'color.ok');
    set('edited', a.image.transparent ? 'fail' : 'pass', a.image.transparent ? 'image.transparent' : 'edited.ok');
  }

  if (a.crop) {
    const framing = a.crop.issues.filter((i) => i !== 'too-far');
    if (framing.length) set('framing', 'fail', `frame.${framing[0]}`);
    else set('framing', 'pass');
    if (a.crop.issues.includes('too-far')) set('resolution', 'fail', 'res.low');
    else if (a.crop.side < T.resolutionWarn) set('resolution', 'warn', 'res.marginal');
    else set('resolution', 'pass');
  }

  const f = a.face;
  const b = f.blend ?? {};
  const s = (k) => b[k] ?? 0;
  set('yaw', gradeMax(Math.abs(f.yaw), T.yaw), 'pose.yaw', { dir: f.yaw > 0 ? 'right' : 'left' });
  set('pitch', gradeMax(Math.abs(f.pitch), T.pitch), f.pitch > 0 ? 'pose.pitch.up' : 'pose.pitch.down');
  set('roll', gradeMax(Math.abs(f.roll), T.roll), 'pose.roll', { dir: f.roll > 0 ? 'right' : 'left' });

  const blink = gradeMax(Math.max(s('eyeBlinkLeft'), s('eyeBlinkRight')), T.blink);
  set('eyes', blink, blink === 'fail' ? 'eyes.closed' : 'eyes.narrow');
  const jaw = gradeMax(s('jawOpen'), T.jawOpen);
  set('mouth', jaw, jaw === 'fail' ? 'mouth.open' : 'mouth.slight');
  const smile = gradeMax(Math.max(s('mouthSmileLeft'), s('mouthSmileRight')), T.smile);
  set('smile', smile, smile === 'fail' ? 'expr.smile' : 'expr.slight');

  const looks = ['Out', 'In', 'Up', 'Down'].flatMap((d) => [`eyeLook${d}Left`, `eyeLook${d}Right`]);
  const worstLook = looks.reduce((m, k) => (s(k) > s(m) ? k : m), looks[0]);
  if (s(worstLook) > T.gaze) set('gaze', 'warn', worstLook.startsWith('eyeLookDown') ? 'gaze.down' : 'gaze.away');
  else set('gaze', 'pass');

  if (a.light) {
    const lr = gradeMax(a.light.ratio, T.lightRatio);
    set('light', lr, lr === 'fail' ? 'light.uneven' : 'light.slight', { side: subjectSide(a.light.darkerSide) });
    if (a.light.clipFrac >= T.faceClip[1]) set('exposure', 'fail', 'exp.bright');
    else if (a.light.meanL < T.faceDark[1]) set('exposure', 'fail', 'exp.dark');
    else if (a.light.clipFrac >= T.faceClip[0]) set('exposure', 'warn', 'exp.glare');
    else if (a.light.meanL < T.faceDark[0]) set('exposure', 'warn', 'exp.dim');
    else set('exposure', 'pass');
  }

  if (a.bg && a.bg.frac >= T.bgMinFrac) {
    const parts = [
      [gradeMin(a.bg.meanL, T.bgMeanL), 'bg.dark', 'bg.dim'],
      [gradeMax(a.bg.chroma, T.bgChroma), 'bg.color', 'bg.tint'],
      [gradeMin(a.bg.shadowRatio, T.bgShadow), 'bg.shadow', 'bg.shadow.light'],
      // Edges mean objects or patterns; spread without edges means uneven light on the wall.
      [gradeMax(a.bg.edgeFrac, T.bgEdge), 'bg.busy', 'bg.busy.light'],
      [gradeMax(a.bg.std, T.bgStd), 'bg.uneven', 'bg.uneven.light'],
    ];
    const fail = parts.find((p) => p[0] === 'fail');
    const warn = parts.find((p) => p[0] === 'warn');
    if (fail) set('background', 'fail', fail[1]);
    else if (warn) set('background', 'warn', warn[2]);
    else set('background', 'pass');
  }

  if (a.sharp != null) {
    const sh = gradeMin(a.sharp, T.sharp);
    set('sharp', sh, sh === 'fail' ? 'sharp.blurry' : 'sharp.soft');
  }
  if (a.motion != null) set('still', a.motion <= T.motion ? 'pass' : 'warn', 'still.moving');
  if (a.distanceM != null) set('distance', a.distanceM < T.distanceWarnM ? 'warn' : 'pass', 'dist.close');

  return finish(out);
}

function finish(out) {
  return CHECK_ORDER.map(
    (id) => out.get(id) ?? { id, status: 'na', key: `${id}.na`, vars: {}, blocking: false },
  );
}
