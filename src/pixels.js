// Pixel statistics on small RGBA buffers (ImageData.data layout).

export const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

export function toGray(rgba, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = luma(rgba[j], rgba[j + 1], rgba[j + 2]);
  return g;
}

const EDGE_STEP = 40; // luma jump across 2 px that counts as an edge (objects, patterns)
const P_BG = 0.2;

/** Box dilation of a boolean grid by k pixels (separable max filter). */
function dilate(grid, size, k) {
  const tmp = new Uint8Array(size * size);
  const out = new Uint8Array(size * size);
  // Forward/backward passes per row, then per column: O(n) for any k.
  for (let y = 0; y < size; y++) {
    let last = -Infinity;
    for (let x = 0; x < size; x++) {
      if (grid[y * size + x]) last = x;
      if (x - last <= k) tmp[y * size + x] = 1;
    }
    last = Infinity;
    for (let x = size - 1; x >= 0; x--) {
      if (grid[y * size + x]) last = x;
      if (last - x <= k) tmp[y * size + x] = 1;
    }
  }
  for (let x = 0; x < size; x++) {
    let last = -Infinity;
    for (let y = 0; y < size; y++) {
      if (tmp[y * size + x]) last = y;
      if (y - last <= k) out[y * size + x] = 1;
    }
    last = Infinity;
    for (let y = size - 1; y >= 0; y--) {
      if (tmp[y * size + x]) last = y;
      if (last - y <= k) out[y * size + x] = 1;
    }
  }
  return out;
}

/**
 * Background statistics over pixels that are (a) inside region, (b) inside the
 * camera frame (alpha > 0) and (c) not the person (mask < 0.2).
 * @param rgba   Uint8ClampedArray(size*size*4)
 * @param mask   Float32Array(size*size) person probability
 * @param region {x0, y0, x1, y1} in mask pixels (x1/y1 exclusive)
 * @returns {meanL, chroma, std, edgeFrac, shadowRatio, n, frac} or null if no background is visible
 */
export function backgroundStats(rgba, mask, size, region) {
  const x0 = Math.max(0, Math.floor(region.x0));
  const y0 = Math.max(0, Math.floor(region.y0));
  const x1 = Math.min(size, Math.ceil(region.x1));
  const y1 = Math.min(size, Math.ceil(region.y1));
  const bg = new Uint8Array(size * size);
  const L = new Float32Array(size * size);
  const person = new Uint8Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const j = i * 4;
    L[i] = luma(rgba[j], rgba[j + 1], rgba[j + 2]);
    if (rgba[j + 3] > 0 && mask[i] < P_BG) bg[i] = 1;
    if (mask[i] >= 0.5) person[i] = 1;
  }
  let n = 0;
  let sumL = 0;
  let sumL2 = 0;
  let sumC = 0;
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * size + x;
      if (rgba[i * 4 + 3] > 0) total++;
      if (!bg[i]) continue;
      const j = i * 4;
      const mx = Math.max(rgba[j], rgba[j + 1], rgba[j + 2]);
      const mn = Math.min(rgba[j], rgba[j + 1], rgba[j + 2]);
      n++;
      sumL += L[i];
      sumL2 += L[i] * L[i];
      sumC += (mx - mn) / 255;
    }
  }
  if (n === 0) return null;
  const meanL = sumL / n;
  const std = Math.sqrt(Math.max(0, sumL2 / n - meanL * meanL));

  // Edges: only where the whole 3×3 neighbourhood is background, so the
  // silhouette and the frame border don't count.
  let edgeN = 0;
  let edges = 0;
  for (let y = Math.max(y0, 1); y < Math.min(y1, size - 1); y++) {
    for (let x = Math.max(x0, 1); x < Math.min(x1, size - 1); x++) {
      const i = y * size + x;
      if (!(bg[i] && bg[i - 1] && bg[i + 1] && bg[i - size] && bg[i + size])) continue;
      edgeN++;
      const g = Math.max(Math.abs(L[i + 1] - L[i - 1]), Math.abs(L[i + size] - L[i - size]));
      if (g > EDGE_STEP) edges++;
    }
  }

  // Shadow: background right around the person vs background further away.
  const k = Math.max(2, Math.round(0.08 * size));
  const near = dilate(person, size, k);
  const far = dilate(person, size, 2 * k);
  let nearSum = 0;
  let nearN = 0;
  let farSum = 0;
  let farN = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * size + x;
      if (!bg[i]) continue;
      if (near[i]) {
        nearSum += L[i];
        nearN++;
      } else if (!far[i]) {
        farSum += L[i];
        farN++;
      }
    }
  }
  const shadowRatio = nearN > 20 && farN > 20 ? nearSum / nearN / Math.max(farSum / farN, 1) : 1;

  return {
    meanL,
    chroma: sumC / n,
    std,
    edgeFrac: edgeN ? edges / edgeN : 0,
    shadowRatio,
    n,
    frac: total ? n / total : 0,
  };
}

/**
 * Light balance between the image-left and image-right sides of the face.
 * @param regions {left: [{x,y,r}], right: [{x,y,r}]} discs in buffer pixels
 * @returns {meanL, ratio, darkerSide: 'left'|'right', clipFrac} or null
 */
export function faceLight(rgba, w, h, regions) {
  const side = (discs) => {
    let sum = 0;
    let n = 0;
    let clip = 0;
    for (const d of discs) {
      const r2 = d.r * d.r;
      for (let y = Math.max(0, Math.floor(d.y - d.r)); y <= Math.min(h - 1, Math.ceil(d.y + d.r)); y++) {
        for (let x = Math.max(0, Math.floor(d.x - d.r)); x <= Math.min(w - 1, Math.ceil(d.x + d.r)); x++) {
          if ((x - d.x) ** 2 + (y - d.y) ** 2 > r2) continue;
          const j = (y * w + x) * 4;
          if (rgba[j + 3] === 0) continue;
          const l = luma(rgba[j], rgba[j + 1], rgba[j + 2]);
          sum += l;
          n++;
          if (l >= 250) clip++;
        }
      }
    }
    return { sum, n, clip, mean: n ? sum / n : 0 };
  };
  const a = side(regions.left);
  const b = side(regions.right);
  if (!a.n || !b.n) return null;
  const lo = Math.min(a.mean, b.mean);
  const hi = Math.max(a.mean, b.mean);
  return {
    meanL: (a.sum + b.sum) / (a.n + b.n),
    ratio: hi / Math.max(lo, 1),
    darkerSide: a.mean <= b.mean ? 'left' : 'right',
    clipFrac: (a.clip + b.clip) / (a.n + b.n),
  };
}

/** Variance of the 4-neighbour Laplacian (higher = sharper). */
export function sharpness(gray, w, h) {
  let n = 0;
  let sum = 0;
  let sum2 = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w] - 4 * gray[i];
      sum += lap;
      sum2 += lap * lap;
      n++;
    }
  }
  if (!n) return 0;
  const m = sum / n;
  return sum2 / n - m * m;
}
