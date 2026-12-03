// MediaPipe Face Landmarker + Selfie Segmenter, running from embedded assets.
import { FaceLandmarker, ImageSegmenter } from '@mediapipe/tasks-vision';
import { loadAsset, loadText } from './assets.js';

export class VisionError extends Error {
  constructor(code, cause) {
    super(code);
    this.code = code; // 'unsupported' | 'init-failed'
    this.cause = cause;
  }
}

export const SEG_SIZE = 256;

/**
 * Loads the models and returns
 *   detectVideo(source, tsMs) → FaceLandmarkerResult   (live, tracking between frames)
 *   detectImage(source)       → Promise<FaceLandmarkerResult>  (single still)
 *   segment(canvas)           → Float32Array(SEG_SIZE²) person probability
 */
export async function createVision() {
  if (typeof WebAssembly !== 'object' || typeof DecompressionStream !== 'function') {
    throw new VisionError('unsupported');
  }
  const [loader, wasmBytes, faceModel, segModel] = await Promise.all([
    loadText('a-loader'),
    loadAsset('a-wasm'),
    loadAsset('a-face'),
    loadAsset('a-seg'),
  ]);

  let wasmModule;
  try {
    // Compiled once, instantiated per task. Fails without WebAssembly SIMD.
    wasmModule = await WebAssembly.compile(wasmBytes);
  } catch (e) {
    throw new VisionError('unsupported', e);
  }

  // MediaPipe normally loads its loader script and .wasm by URL. From file://
  // that is impossible, so define the loader inline and hand it the compiled
  // module through Emscripten's instantiateWasm hook. MediaPipe clears both
  // globals after each task is created, so this runs before every create.
  const fileset = { wasmLoaderPath: '', wasmBinaryPath: 'vision_wasm_internal.wasm' };
  const prime = () => {
    let fail;
    const failed = new Promise((_, reject) => (fail = reject));
    failed.catch(() => {});
    const s = document.createElement('script');
    s.textContent = loader;
    document.head.appendChild(s);
    s.remove();
    self.Module = {
      // MediaPipe writes routine INFO lines to stderr; keep them out of the error log.
      printErr: (line) => (/^(INFO|I\d{4})\b/.test(line) ? console.debug : console.warn)(line),
      instantiateWasm(imports, done) {
        WebAssembly.instantiate(wasmModule, imports).then((inst) => done(inst, wasmModule), fail);
        return {};
      },
    };
    return failed;
  };

  const faceOptions = (delegate) => ({
    baseOptions: { modelAssetBuffer: faceModel, delegate },
    runningMode: 'VIDEO',
    numFaces: 2,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });

  let face = null;
  let delegate = null;
  let lastError = null;
  for (const d of ['GPU', 'CPU']) {
    try {
      const failed = prime();
      face = await Promise.race([FaceLandmarker.createFromOptions(fileset, faceOptions(d)), failed]);
      delegate = d;
      break;
    } catch (e) {
      lastError = e;
    }
  }
  if (!face) throw new VisionError('init-failed', lastError);

  let segmenter;
  try {
    const failed = prime();
    segmenter = await Promise.race([
      ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: segModel, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      }),
      failed,
    ]);
  } catch (e) {
    throw new VisionError('init-failed', e);
  }

  let lastTs = 0;
  const nextTs = (ts) => (lastTs = Math.max(ts, lastTs + 1));

  return {
    delegate,
    detectVideo(source, ts) {
      return face.detectForVideo(source, nextTs(ts));
    },
    async detectImage(source) {
      await face.setOptions({ runningMode: 'IMAGE' });
      try {
        return face.detect(source);
      } finally {
        await face.setOptions({ runningMode: 'VIDEO' });
      }
    },
    segment(canvas) {
      let out = null;
      segmenter.segment(canvas, (result) => {
        const m = result.confidenceMasks?.[0];
        if (m) out = m.getAsFloat32Array().slice();
      });
      return out;
    },
    close() {
      face.close();
      segmenter.close();
    },
  };
}
