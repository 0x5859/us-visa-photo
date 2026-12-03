// Runs the browser suites against dist/us-visa-photo.html.
//   ENGINES=chromium,webkit node tests/e2e/run.mjs
// Chromium uses the installed Google Chrome; WebKit needs `npx playwright install webkit`.
// Fixtures are generated on first run into $VISA_FIXTURES (default /tmp/visa_photo_test).
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, ROOT } from './lib.mjs';

const node = (file) => spawnSync(process.execPath, [join(ROOT, 'tests', 'e2e', file)], { stdio: 'inherit', env: process.env });

if (!existsSync(join(FIXTURES, 'src', 'portrait.jpg'))) {
  console.log(`Missing source portraits in ${join(FIXTURES, 'src')}: download MediaPipe's test assets portrait.jpg and mozart_square.jpg from https://storage.googleapis.com/mediapipe-assets/`);
  process.exit(1);
}
execFileSync(process.execPath, [join(ROOT, 'build.mjs')], { stdio: 'inherit' });
if (!existsSync(join(FIXTURES, 'fixtures', 'exif_rotated.jpg'))) {
  if (node('fixtures.mjs').status) process.exit(1);
}
let failed = 0;
for (const suite of ['smoke.mjs', 'live.mjs', 'review.mjs']) failed += node(suite).status ? 1 : 0;
console.log(failed ? `\n${failed} suite(s) failed` : '\nAll browser suites passed');
process.exit(failed ? 1 : 0);
