// Per-image analysis shared by the live view and the still photo: head top from
// the person mask, face light balance, sharpness and background statistics.
import { estimateHeadTop, headRoi, lightSamples } from './measure.js';
import { headTopFromMask } from './segment.js';
import { backgroundStats, faceLight, sharpness, toGray } from './pixels.js';
import { SEG_SIZE } from './vision.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/**
 * Draws a source rectangle that may extend past the source edges onto a w×h
 * destination (Safari draws nothing when the source rectangle is out of bounds).
 */
export function drawRegion(ctx, src, srcW, srcH, rx, ry, rw, rh, dw, dh) {
  ctx.clearRect(0, 0, dw, dh);
  const x0 = Math.max(0, rx);
  const y0 = Math.max(0, ry);
  const x1 = Math.min(srcW, rx + rw);
  const y1 = Math.min(srcH, ry + rh);
  if (x1 <= x0 || y1 <= y0) return;
  const sx = dw / rw;
  const sy = dh / rh;
  ctx.drawImage(src, x0, y0, x1 - x0, y1 - y0, (x0 - rx) * sx, (y0 - ry) * sy, (x1 - x0) * sx, (y1 - y0) * sy);
}

/** Index of the largest face (widest eye distance) in a landmarks list. */
export function pickFace(list) {
  let best = 0;
  let bestD = -1;
  list.forEach((lm, i) => {
    const a = lm[468] ?? lm[33];
    const b = lm[473] ?? lm[263];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export class RegionAnalyzer {
  constructor(vision) {
    this.vision = vision;
    this.roiCanvas = makeCanvas(SEG_SIZE, SEG_SIZE);
    this.roiCtx = this.roiCanvas.getContext('2d', { willReadFrequently: true });
    this.faceCanvas = makeCanvas(128, 128);
    this.faceCtx = this.faceCanvas.getContext('2d', { willReadFrequently: true });
  }

  /** Laplacian variance of a fixed 128-px crop of the central face (eyes, nose, mouth). */
  faceSharpness(src, frame, face) {
    const fw = face.faceRightX - face.faceLeftX;
    const fh = face.chinY - face.foreheadY;
    drawRegion(this.faceCtx, src, frame.w, frame.h, face.faceLeftX + 0.15 * fw, face.foreheadY + 0.12 * fh, 0.7 * fw, 0.8 * fh, 128, 128);
    return sharpness(toGray(this.faceCtx.getImageData(0, 0, 128, 128).data, 128, 128), 128, 128);
  }

  /**
   * @param src   video / canvas / bitmap at full frame resolution
   * @param frame {w, h}
   * @param face  result of measureFace
   * @returns {headTopY, headTopSource, light, sharp, bgFor(crop)}
   */
  measure(src, frame, face) {
    const roi = headRoi(face);
    drawRegion(this.roiCtx, src, frame.w, frame.h, roi.x, roi.y, roi.side, roi.side, SEG_SIZE, SEG_SIZE);
    const mask = this.vision.segment(this.roiCanvas);
    const rgba = this.roiCtx.getImageData(0, 0, SEG_SIZE, SEG_SIZE).data;
    const fromMask = mask ? headTopFromMask(mask, SEG_SIZE, roi, face) : null;

    const s = SEG_SIZE / roi.side;
    const toRoi = (d) => ({ x: (d.x - roi.x) * s, y: (d.y - roi.y) * s, r: Math.max(2, d.r * s) });
    const samples = lightSamples(face);
    const light = faceLight(rgba, SEG_SIZE, SEG_SIZE, {
      left: samples.left.map(toRoi),
      right: samples.right.map(toRoi),
    });

    const sharp = this.faceSharpness(src, frame, face);

    return {
      headTopY: fromMask ?? estimateHeadTop(face),
      headTopSource: fromMask != null ? 'mask' : 'estimate',
      light,
      sharp,
      bgFor(crop) {
        if (!mask) return null;
        return backgroundStats(rgba, mask, SEG_SIZE, {
          x0: (crop.left - roi.x) * s,
          y0: (crop.top - roi.y) * s,
          x1: (crop.left + crop.side - roi.x) * s,
          y1: (crop.top + crop.side - roi.y) * s,
        });
      },
    };
  }
}
