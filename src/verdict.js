// The one-line verdict and the layout grades on the review screen.
import { RULES } from './rules.js';
import { CROP } from './crop.js';

const within = (v, [lo, hi]) => v >= lo - 1e-9 && v <= hi + 1e-9;

/**
 * pass / warn / fail for the layout numbers. Values inside the official range but
 * outside the safety margin only warn: measurement error could push them out.
 * @param s {r, e, topMargin, centerOffset} (fractions of the crop side)
 */
export function layoutFacts({ r, e, topMargin, centerOffset }) {
  const grade = (v, official, safe) => (!within(v, official) ? 'fail' : within(v, safe) ? 'pass' : 'warn');
  return {
    head: grade(r, [RULES.head.min, RULES.head.max], CROP.r),
    eye: grade(e, [RULES.eye.min, RULES.eye.max], CROP.e),
    top: topMargin < 0 ? 'fail' : topMargin < CROP.topMargin ? 'warn' : 'pass',
    centre: Math.abs(centerOffset) > 0.05 ? 'warn' : 'pass',
  };
}

/**
 * @param s {checks, r, e, side, topMargin, centerOffset, encoded?: {ok}}
 * @returns {key, vars, tone: 'pass'|'warn'|'fail', reason?: check}
 */
export function verdictFor(s) {
  const blocking = s.checks.find((c) => c.blocking);
  if (blocking) return { key: 'verdict.retake', vars: {}, tone: 'fail', reason: blocking };
  const f = layoutFacts(s);
  if (f.top === 'fail') return { key: 'verdict.cutoff', vars: {}, tone: 'fail' };
  if (s.side < RULES.px.min * 0.98) return { key: 'verdict.lowres', vars: { px: Math.round(s.side) }, tone: 'fail' };
  if (f.head === 'fail' || f.eye === 'fail') return { key: 'verdict.layout', vars: {}, tone: 'fail' };
  if (s.encoded && !s.encoded.ok) return { key: 'verdict.file', vars: {}, tone: 'fail' };
  const warn = s.checks.some((c) => c.status === 'warn') || Object.values(f).includes('warn');
  return warn ? { key: 'verdict.notes', vars: {}, tone: 'warn' } : { key: 'verdict.ok', vars: {}, tone: 'pass' };
}
