// Top of the head (including hair) from the person mask of the selfie segmenter.

const P_PERSON = 0.5;

/**
 * @param mask  Float32Array(size*size) person probability for the ROI image
 * @param size  mask width/height
 * @param roi   {x, y, side} frame-pixel square that was drawn into the mask
 * @param face  {foreheadY, chinY, faceLeftX, faceRightX} in frame px
 * @returns top-of-head y in frame px, or null when the mask is unusable
 */
export function headTopFromMask(mask, size, roi, face) {
  const s = size / roi.side;
  const faceW = face.faceRightX - face.faceLeftX;
  const faceH = face.chinY - face.foreheadY;
  const x0 = Math.max(0, Math.floor((face.faceLeftX + 0.2 * faceW - roi.x) * s));
  const x1 = Math.min(size - 1, Math.ceil((face.faceRightX - 0.2 * faceW - roi.x) * s));
  const fy = Math.min(size - 1, Math.floor((face.foreheadY - roi.y) * s));
  if (fy <= 4 || x1 < x0) return null;

  const solid = (x, y) => {
    for (let k = 0; k < 4; k++) {
      const yy = Math.min(y + k, size - 1);
      if (mask[yy * size + x] <= P_PERSON) return false;
    }
    return true;
  };
  const tops = [];
  for (let x = x0; x <= x1; x++) {
    for (let y = 0; y <= fy; y++) {
      if (solid(x, y)) {
        tops.push(y);
        break;
      }
    }
  }
  if (tops.length < 0.5 * (x1 - x0 + 1)) return null;
  tops.sort((a, b) => a - b);
  const t = tops[Math.floor(0.2 * (tops.length - 1))];
  if (t <= 1) return null; // touches the ROI edge: the head may continue beyond it
  const y = roi.y + t / s;
  const above = face.foreheadY - y;
  if (above < 0.1 * faceH || above > 1.15 * faceH) return null;
  return y;
}
