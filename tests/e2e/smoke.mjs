// Smoke test: the single built file loads from file://, initialises MediaPipe from
// its embedded assets, detects a face, segments a person, and makes no network requests.
// Also probes the transformation-matrix axis convention that measure.js relies on.
import { join } from 'node:path';
import { ENGINES, FIXTURES, assert, dataUrl, launch, openApp, runCases } from './lib.mjs';

const portrait = dataUrl(join(FIXTURES, 'src', 'portrait.jpg'));

let failed = 0;
for (const engine of ENGINES) {
  const browser = await launch(engine);
  const { page, errors, network } = await openApp(browser);
  failed += await runCases(engine, [
    ['start screen is shown', async () => {
      await page.waitForSelector('#screen-start:not([hidden])', { timeout: 10000 });
      assert(await page.isVisible('#btn-start'), 'start button visible');
    }],
    ['face analysis initialises from embedded assets', async () => {
      await page.waitForFunction(() => window.__visaPhoto?.vision || window.__visaPhoto?.visionError, null, { timeout: 60000 });
      const err = await page.evaluate(() => window.__visaPhoto.visionError && String(window.__visaPhoto.visionError.cause ?? window.__visaPhoto.visionError));
      assert(!err, `vision error: ${err}`);
    }],
    ['detects one face with iris landmarks, blendshapes and a pose matrix', async () => {
      const r = await page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);
        const res = await window.__visaPhoto.vision.detectImage(c);
        return {
          faces: res.faceLandmarks.length,
          points: res.faceLandmarks[0]?.length,
          blend: res.faceBlendshapes[0]?.categories.length,
          matrix: res.facialTransformationMatrixes[0]?.data.length,
        };
      }, portrait);
      assert(r.faces === 1 && r.points === 478 && r.blend === 52 && r.matrix === 16, JSON.stringify(r));
    }],
    ['segments the person', async () => {
      const r = await page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        c.getContext('2d').drawImage(img, 0, 0, 256, 256);
        const m = window.__visaPhoto.vision.segment(c);
        let person = 0;
        for (const v of m) if (v > 0.5) person++;
        // centre column near the face should be person, top-left corner (flag) background
        return { n: m.length, frac: person / m.length, centre: m[128 * 256 + 128], corner: m[5 * 256 + 5] };
      }, portrait);
      assert(r.n === 65536 && r.frac > 0.2 && r.frac < 0.9 && r.centre > 0.5 && r.corner < 0.5, JSON.stringify(r));
    }],
    ['pose matrix is column-major with X right, Y up, camera looking down −Z', async () => {
      const r = await page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        // Head-and-shoulders crop of the portrait, placed off-centre in a larger
        // canvas (the face must stay large enough for the short-range detector).
        const crop = { x: 210, y: 0, w: 400, h: 460 };
        const place = async (dx, dy, angle = 0) => {
          const c = document.createElement('canvas');
          c.width = 1000;
          c.height = 1000;
          const g = c.getContext('2d');
          g.fillStyle = '#ddd';
          g.fillRect(0, 0, c.width, c.height);
          g.translate(500 + dx, 500 + dy);
          g.rotate(angle);
          g.drawImage(img, crop.x, crop.y, crop.w, crop.h, -crop.w / 2, -crop.h / 2, crop.w, crop.h);
          const res = await window.__visaPhoto.vision.detectImage(c);
          const lm = res.faceLandmarks[0];
          return { m: [...res.facialTransformationMatrixes[0].data], eyes: [lm[468], lm[473]] };
        };
        return {
          upperLeft: await place(-260, -230),
          lowerRight: await place(260, 230),
          clockwise: await place(0, 0, (10 * Math.PI) / 180),
        };
      }, portrait);
      const { upperLeft: ul, lowerRight: lr, clockwise: cw } = r;
      assert(Math.abs(ul.m[3]) < 1e-3 && Math.abs(ul.m[7]) < 1e-3 && Math.abs(ul.m[11]) < 1e-3, `bottom row/col-major: ${ul.m}`);
      assert(ul.m[12] < 0 && lr.m[12] > 0, `X right: ${ul.m[12]} ${lr.m[12]}`);
      assert(ul.m[13] > 0 && lr.m[13] < 0, `Y up: ${ul.m[13]} ${lr.m[13]}`);
      assert(ul.m[14] < 0, `in front of camera: ${ul.m[14]}`);
      // Clockwise on screen lowers the image-right eye (our roll > 0) and, with Y up,
      // is a negative rotation about +Z.
      const [a, b] = cw.eyes[0].x < cw.eyes[1].x ? cw.eyes : [cw.eyes[1], cw.eyes[0]];
      assert(b.y > a.y, 'image-right eye lower after clockwise rotation');
      assert(Math.atan2(cw.m[1], cw.m[0]) < 0, `roll about +Z negative: ${Math.atan2(cw.m[1], cw.m[0])}`);
    }],
    ['no console errors and no network requests', async () => {
      assert(network.length === 0, `network: ${network.join(', ')}`);
      assert(errors.length === 0, `console: ${errors.join(' | ')}`);
    }],
  ]);
  await browser.close();
}
process.exit(failed ? 1 : 0);
