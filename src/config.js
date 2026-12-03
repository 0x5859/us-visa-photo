// Tunable thresholds for the live checks. Pairs are [pass limit, warn limit]:
// for "max" metrics value ≤ pass → pass, ≤ warn → warn, else fail; for "min"
// metrics (bgMeanL, bgShadow, sharp) value ≥ pass → pass, ≥ warn → warn, else fail.
export const THRESHOLDS = Object.freeze({
  yaw: [6, 10], // degrees
  pitch: [8, 12],
  roll: [4, 7],
  blink: [0.5, 0.65], // MediaPipe blendshape scores
  jawOpen: [0.12, 0.2],
  smile: [0.3, 0.5],
  gaze: 0.45, // warn above
  lightRatio: [1.2, 1.45], // brighter side ÷ darker side of the face
  faceDark: [55, 35], // mean face luma: warn below 55, fail below 35
  faceClip: [0.03, 0.08], // fraction of face samples at luma ≥ 250
  bgMeanL: [175, 145], // min
  bgChroma: [0.1, 0.18],
  bgStd: [10, 20],
  bgEdge: [0.02, 0.06],
  bgShadow: [0.93, 0.85], // min
  bgMinFrac: 0.05, // below this, too little background is visible to judge
  sharp: [80, 30], // min; Laplacian variance of the 128-px face crop
  motion: 0.02, // mean landmark speed, fraction of eye distance per frame
  distanceWarnM: 0.45,
  resolutionWarn: 700, // crop side in native pixels
});
