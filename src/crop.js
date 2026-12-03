import { RULES } from './rules.js';

// Search space sits inside the official ranges with a safety margin, so small
// measurement errors (hair top, chin) cannot push the photo out of spec.
export const CROP = Object.freeze({
  target: Object.freeze({ r: 0.59, e: 0.625 }),
  r: Object.freeze([0.53, 0.66]),
  e: Object.freeze([0.58, 0.67]),
  step: 0.0025,
  topMargin: 0.02, // free space above the hair, as a fraction of the side
});

const EPS = 1e-6;

/**
 * Crop square for a head-height ratio r and eye-height ratio e.
 * head = { topY, eyeY, chinY, centerX } in frame pixels.
 */
export function cropFromRatios(head, r, e) {
  const side = (head.chinY - head.topY) / r;
  return { left: head.centerX - side / 2, top: head.eyeY - (1 - e) * side, side };
}

function frameIssues(c, frame, minSide) {
  if (c.side > Math.min(frame.w, frame.h) + EPS) return ['too-close'];
  const issues = [];
  if (c.top < -EPS) issues.push('room-above');
  if (c.top + c.side > frame.h + EPS) issues.push('room-below');
  if (c.left < -EPS) issues.push('room-left');
  if (c.left + c.side > frame.w + EPS) issues.push('room-right');
  if (c.side < minSide - EPS) issues.push('too-far');
  return issues;
}

function feasible(head, c, frame, minSide) {
  return (
    frameIssues(c, frame, minSide).length === 0 &&
    head.topY - c.top >= CROP.topMargin * c.side - EPS
  );
}

/**
 * Best crop for a measured head inside a frame {w, h}.
 * Returns { ok, left, top, side, r, e, issues }. When no crop satisfies the
 * frame, margin and resolution constraints, returns the ideal crop with the
 * constraints it violates (these drive the framing instructions).
 */
export function solveCrop(head, frame, { minSide = RULES.px.min, rRange = CROP.r, eRange = CROP.e } = {}) {
  const { target, step } = CROP;
  let best = null;
  let bestCost = Infinity;
  for (let r = rRange[0]; r <= rRange[1] + EPS; r += step) {
    for (let e = eRange[0]; e <= eRange[1] + EPS; e += step) {
      const cost = (r - target.r) ** 2 + (e - target.e) ** 2;
      if (cost >= bestCost) continue;
      const c = cropFromRatios(head, r, e);
      if (feasible(head, c, frame, minSide)) {
        best = { ...c, r, e };
        bestCost = cost;
      }
    }
  }
  if (best) {
    // Remove sub-pixel float error so the crop never pokes outside the frame.
    best.left = Math.min(Math.max(best.left, 0), frame.w - best.side);
    best.top = Math.min(Math.max(best.top, 0), frame.h - best.side);
    return { ok: true, ...best, issues: [] };
  }

  const ideal = cropFromRatios(head, target.r, target.e);
  let issues = frameIssues(ideal, frame, minSide);
  // Too small even at the largest allowed crop → the person is too far away.
  if (!issues.includes('too-far') && (head.chinY - head.topY) / rRange[0] < minSide - EPS) {
    issues = ['too-far'];
  }
  // Too big even at the smallest allowed crop → too close.
  if ((head.chinY - head.topY) / rRange[1] > Math.min(frame.w, frame.h) + EPS) issues = ['too-close'];
  if (issues.length === 0) issues = ['composition'];
  return { ok: false, ...ideal, r: target.r, e: target.e, issues };
}

/** True when the crop square lies inside the frame (sub-pixel tolerance). */
export function insideFrame(c, frame) {
  return c.left >= -EPS && c.top >= -EPS && c.left + c.side <= frame.w + EPS && c.top + c.side <= frame.h + EPS;
}

/** Shift (and if necessary shrink) a crop so it lies inside the frame. */
export function clampCrop(c, frame) {
  const side = Math.min(c.side, frame.w, frame.h);
  return {
    left: Math.min(Math.max(c.left, 0), frame.w - side),
    top: Math.min(Math.max(c.top, 0), frame.h - side),
    side,
  };
}

/** Free space above the hair as a fraction of the crop side (negative: hair cut off). */
export function headTopMargin(head, c) {
  return (head.topY - c.top) / c.side;
}

/**
 * Crop for new ratios (r, e) on the review screen. Keeps the crop's horizontal
 * offset from the face (a crop that had to be shifted stays shifted) and slides
 * it sideways into the frame. Returns null when the crop would leave the image
 * or cut off the top of the head; the photo is never padded.
 */
export function adjustCrop(head, frame, current, r, e) {
  const base = cropFromRatios(head, r, e);
  const dx = current.left + current.side / 2 - head.centerX;
  const left = Math.min(Math.max(head.centerX + dx - base.side / 2, 0), frame.w - base.side);
  const c = { left, top: base.top, side: base.side };
  if (!insideFrame(c, frame) || headTopMargin(head, c) < CROP.topMargin - EPS) return null;
  return c;
}
