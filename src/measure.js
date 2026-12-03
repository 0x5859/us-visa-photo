// Face geometry from MediaPipe Face Landmarker output, in frame pixels of the
// unmirrored camera image (x right, y down).
//
// Sign conventions (subject's point of view):
//   yaw   > 0  head turned toward the subject's left (nose toward image right)
//   pitch > 0  chin down
//   roll  > 0  head tilted toward the subject's left shoulder (image-right eye lower)

export const LM = Object.freeze({
  irisA: 468, irisB: 473, irisAEdges: [469, 471], irisBEdges: [474, 476],
  eyeCornersA: [33, 133], eyeCornersB: [362, 263],
  chin: 152, forehead: 10, cheekA: 234, cheekB: 454, nose: 1,
  eyeOuterA: 33, eyeOuterB: 263, mouthA: 61, mouthB: 291,
});

// MediaPipe's facial transformation matrix: column-major 4×4, metric space with
// X right, Y up, Z toward the viewer (confirmed by the e2e pose probe).
export const MATRIX = Object.freeze({ colMajor: true, yUp: true });

const deg = (r) => (r * 180) / Math.PI;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** Yaw and pitch (degrees) from the transformation matrix. */
export function poseFromMatrix(m) {
  if (!m || m.length < 16) return { yaw: 0, pitch: 0, ok: false };
  const at = (r, c) => (MATRIX.colMajor ? m[c * 4 + r] : m[r * 4 + c]);
  // Third column = direction the face's forward axis points in camera space.
  const dx = at(0, 2);
  const dy = at(1, 2);
  const dz = at(2, 2);
  return {
    yaw: deg(Math.atan2(dx, dz)),
    pitch: deg(Math.atan2(MATRIX.yUp ? -dy : dy, Math.hypot(dx, dz))),
    ok: true,
  };
}

/** Landmark i in frame pixels. */
export function point(face, i) {
  const p = face.lm[i];
  return { x: p.x * face.frame.w, y: p.y * face.frame.h };
}

/**
 * @param lm         normalized landmarks (478 with iris refinement)
 * @param matrix     facial transformation matrix data (16 numbers) or null
 * @param blendshapes [{categoryName, score}]
 * @param frame      {w, h} pixel size of the analysed image
 */
export function measureFace(lm, matrix, blendshapes, frame) {
  const P = (i) => ({ x: lm[i].x * frame.w, y: lm[i].y * frame.h });
  const hasIris = lm.length >= 478;
  const a = hasIris ? P(LM.irisA) : mid(P(LM.eyeCornersA[0]), P(LM.eyeCornersA[1]));
  const b = hasIris ? P(LM.irisB) : mid(P(LM.eyeCornersB[0]), P(LM.eyeCornersB[1]));
  const [eyeL, eyeR] = a.x <= b.x ? [a, b] : [b, a];
  const ipd = dist(eyeL, eyeR);
  const irisPx = hasIris
    ? (dist(P(LM.irisAEdges[0]), P(LM.irisAEdges[1])) + dist(P(LM.irisBEdges[0]), P(LM.irisBEdges[1]))) / 2
    : (ipd * 11.7) / 63;
  const c1 = P(LM.cheekA).x;
  const c2 = P(LM.cheekB).x;
  const faceLeftX = Math.min(c1, c2);
  const faceRightX = Math.max(c1, c2);
  const pose = poseFromMatrix(matrix);
  const blend = {};
  for (const c of blendshapes ?? []) blend[c.categoryName] = c.score;
  return {
    lm,
    frame,
    eyeL,
    eyeR,
    eyeY: (eyeL.y + eyeR.y) / 2,
    eyeMidX: (eyeL.x + eyeR.x) / 2,
    ipd,
    irisPx,
    chinY: P(LM.chin).y,
    foreheadY: P(LM.forehead).y,
    faceLeftX,
    faceRightX,
    centerX: (faceLeftX + faceRightX) / 2,
    roll: deg(Math.atan2(eyeR.y - eyeL.y, eyeR.x - eyeL.x)),
    yaw: pose.yaw,
    pitch: pose.pitch,
    poseOk: pose.ok,
    blend,
  };
}

/** Fallback top of head when the person mask is unusable. */
export function estimateHeadTop(face) {
  return face.foreheadY - 0.33 * (face.chinY - face.foreheadY);
}

/** Square region (frame px) around the head used for segmentation and background analysis. */
export function headRoi(face) {
  const faceH = face.chinY - face.foreheadY;
  const side = 3.4 * faceH;
  return { x: face.centerX - side / 2, y: face.foreheadY - 1.2 * faceH, side };
}

/** Rough camera distance in metres from iris diameter (≈11.7 mm) and a typical field of view. */
export function estimateDistanceM(irisPx, frame) {
  const focalPx = 0.78 * Math.max(frame.w, frame.h);
  return (focalPx * 0.0117) / Math.max(irisPx, 1e-6);
}

/**
 * Sample discs (frame px) for comparing light on the two sides of the face:
 * cheeks and upper forehead, grouped by image side.
 */
export function lightSamples(face) {
  const r = 0.07 * (face.faceRightX - face.faceLeftX);
  const fore = point(face, LM.forehead);
  const side = (eyeOuter, mouth, cheek) => {
    const e = point(face, eyeOuter);
    const m = point(face, mouth);
    const c = point(face, cheek);
    const cm = mid(e, m);
    return [
      { x: cm.x + 0.25 * (c.x - cm.x), y: cm.y + 0.25 * (c.y - cm.y), r },
      { x: fore.x + 0.3 * (e.x - fore.x), y: fore.y + 0.3 * (e.y - fore.y), r: r * 0.8 },
    ];
  };
  const a = side(LM.eyeOuterA, LM.mouthA, LM.cheekA);
  const b = side(LM.eyeOuterB, LM.mouthB, LM.cheekB);
  return a[0].x <= b[0].x ? { left: a, right: b } : { left: b, right: a };
}
