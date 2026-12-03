// Downloads the two MediaPipe models into vendor/models/ and pins their SHA-256.
// First run records vendor/models/SHA256SUMS; later runs verify against it.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'vendor', 'models');
const sumsFile = join(dir, 'SHA256SUMS');

const MODELS = {
  'face_landmarker.task':
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  'selfie_segmenter.tflite':
    'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite',
};

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

mkdirSync(dir, { recursive: true });
const pinned = existsSync(sumsFile)
  ? Object.fromEntries(
      readFileSync(sumsFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => l.split(/\s+/).reverse()),
    )
  : {};

for (const [name, url] of Object.entries(MODELS)) {
  const path = join(dir, name);
  let buf = existsSync(path) ? readFileSync(path) : null;
  if (!buf) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(path, buf);
  }
  const hash = sha256(buf);
  if (pinned[name] && pinned[name] !== hash) {
    throw new Error(`${name}: SHA-256 mismatch (expected ${pinned[name]}, got ${hash})`);
  }
  pinned[name] = hash;
  console.log(`${name}  ${buf.length} bytes  ${hash}  ok`);
}

writeFileSync(sumsFile, Object.entries(pinned).map(([n, h]) => `${h}  ${n}`).join('\n') + '\n');
