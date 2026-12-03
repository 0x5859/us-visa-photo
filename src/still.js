// Full analysis of one still image (a captured frame or an uploaded photo).
import { measureFace, estimateDistanceM, estimateHeadTop } from './measure.js';
import { headTopMargin, solveCrop } from './crop.js';
import { evaluate } from './checks.js';
import { RULES } from './rules.js';
import { makeCanvas, pickFace } from './analyze.js';

const DETECT_MAX = 1600; // detection input size; landmarks are resolution-independent

/**
 * @param vision  createVision() result
 * @param region  RegionAnalyzer
 * @param src     canvas with the full-resolution image
 * @param source  'camera' (a captured frame) or 'upload' (an existing photo)
 * @returns {faces, face, head, crop, analysis, checks, frame, headTopSource}
 */
export async function analyzeStill(vision, region, src, { mode = 'solo', source = 'camera' } = {}) {
  const frame = { w: src.width, h: src.height };
  const image = imageInfo(src);
  const found = await detectFace(vision, src, frame);
  if (!found) {
    return { faces: 0, frame, checks: evaluate({ faces: 0, face: null, image }, { mode }) };
  }
  const { faces } = found;
  const face = measureFace(found.landmarks, found.matrix, found.blendshapes, frame);
  const reg = region.measure(src, frame, face);
  const head = { topY: reg.headTopY, eyeY: face.eyeY, chinY: face.chinY, centerX: face.centerX };
  // Person mask reaching the top edge: the hair continues outside the photo.
  if (head.topY <= 1) head.topY = Math.min(estimateHeadTop(face), -1);

  // Uploads can be any size, so solve without the resolution floor and report
  // resolution separately; fall back to the full official range if needed.
  let crop = solveCrop(head, frame, { minSide: 0 });
  // An upload that is already a compliant square photo is checked as-is, not re-cropped.
  const asIs = source === 'upload' ? asIsCrop(head, frame) : null;
  if (asIs) crop = asIs;
  if (!crop.ok) {
    const wide = solveCrop(head, frame, {
      minSide: 0,
      rRange: [RULES.head.min, RULES.head.max],
      eRange: [RULES.eye.min, RULES.eye.max],
    });
    if (wide.ok) crop = wide;
  }
  const issues = [...crop.issues];
  // Up to 2 % enlargement is tolerated (rounding in other tools' crops).
  if (crop.side < RULES.px.min * 0.98 && !issues.includes('too-far')) issues.push('too-far');

  const analysis = {
    faces,
    face,
    crop: { ...crop, issues },
    bg: reg.bgFor(crop),
    light: reg.light,
    sharp: reg.sharp,
    motion: null,
    // The distance estimate assumes an uncropped camera frame.
    distanceM: source === 'upload' ? null : estimateDistanceM(face.irisPx, frame),
    image,
  };
  return {
    faces,
    face,
    head,
    crop,
    analysis,
    checks: evaluate(analysis, { mode }),
    frame,
    headTopSource: reg.headTopSource,
  };
}

/** Draws a square window of src (frame px) into a canvas of at most DETECT_MAX px. */
function windowCanvas(src, x, y, side) {
  const n = Math.min(DETECT_MAX, Math.round(side));
  const c = makeCanvas(n, n);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, x, y, side, side, 0, 0, n, n);
  return c;
}

/**
 * Face landmarks in full-frame normalized coordinates. The face detector sees the
 * whole image at low resolution, so small faces (half-body photos) are searched
 * again in enlarged windows of the upper half of the photo.
 */
async function detectFace(vision, src, frame) {
  const scale = Math.min(1, DETECT_MAX / Math.max(frame.w, frame.h));
  let input = src;
  if (scale < 1) {
    input = makeCanvas(frame.w * scale, frame.h * scale);
    const g = input.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0, input.width, input.height);
  }
  const pick = (res, map) => {
    if (!res.faceLandmarks.length) return null;
    const i = pickFace(res.faceLandmarks);
    return {
      faces: res.faceLandmarks.length,
      landmarks: map ? res.faceLandmarks[i].map(map) : res.faceLandmarks[i],
      matrix: res.facialTransformationMatrixes?.[i]?.data,
      blendshapes: res.faceBlendshapes?.[i]?.categories,
    };
  };
  const whole = pick(await vision.detectImage(input));
  if (whole) return whole;

  const side = 0.5 * Math.min(frame.w, frame.h);
  const xs = [0.5, 0.25, 0.75].map((f) => Math.min(Math.max(f * frame.w - side / 2, 0), frame.w - side));
  const ys = [0, 0.25 * (frame.h - side)];
  for (const y of ys) {
    for (const x of xs) {
      const map = (p) => ({ x: (x + p.x * side) / frame.w, y: (y + p.y * side) / frame.h, z: (p.z * side) / frame.w });
      const hit = pick(await vision.detectImage(windowCanvas(src, x, y, side)), map);
      if (hit) return hit;
    }
  }
  return null;
}

/** A square 600–1200 px photo whose layout is already within the official ranges. */
function asIsCrop(head, frame) {
  if (frame.w !== frame.h || frame.w < RULES.px.min || frame.w > RULES.px.max) return null;
  const c = { left: 0, top: 0, side: frame.w };
  const r = (head.chinY - head.topY) / c.side;
  const e = (c.side - head.eyeY) / c.side;
  const ok = r >= RULES.head.min && r <= RULES.head.max && e >= RULES.eye.min && e <= RULES.eye.max && headTopMargin(head, c) >= 0;
  return ok ? { ...c, ok: true, r, e, issues: [] } : null;
}

/** Colour and transparency of the whole image, from a 64×64 copy. */
function imageInfo(src) {
  const n = 64;
  const c = makeCanvas(n, n);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src, 0, 0, n, n);
  const d = g.getImageData(0, 0, n, n).data;
  let chroma = 0;
  let clear = 0;
  for (let i = 0; i < d.length; i += 4) {
    chroma += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
    if (d[i + 3] < 250) clear++;
  }
  const px = d.length / 4;
  return { gray: chroma / px / 255 < 0.012, transparent: clear / px > 0.005 };
}
