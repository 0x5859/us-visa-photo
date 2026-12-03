// Photo checking without a live camera: uploads, the review screen, downloads,
// and the fallbacks when the camera can't be used.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINES, FIXTURES, assert, jpegInfo, launch, openApp, runCases } from './lib.mjs';

const F = (name) => join(FIXTURES, 'fixtures', name);
const OUT = '/tmp/visa_photo_work/downloads';

async function upload(page, file) {
  await page.waitForFunction(() => window.__visaPhoto?.vision, null, { timeout: 60000 });
  await page.setInputFiles('#file-pick', file);
}
async function uploadAndReview(page, file) {
  // The review screen may already be showing a previous photo: wait for a new analysis.
  await page.evaluate(() => { window.__prevStill = window.__visaPhoto?.lastStill ?? null; });
  await upload(page, file);
  await page.waitForFunction(() => window.__visaPhoto.lastStill && window.__visaPhoto.lastStill !== window.__prevStill, null, { timeout: 30000 });
  await page.waitForSelector('#screen-review:not([hidden])', { timeout: 30000 });
  await page.waitForFunction(() => window.__visaPhoto.review.state.encoded, null, { timeout: 30000 });
  return page.evaluate(() => window.__visaPhoto.review.state);
}
async function download(page, button) {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click(button)]);
  const path = join(OUT, `${Date.now()}-${dl.suggestedFilename()}`);
  await dl.saveAs(path);
  return { name: dl.suggestedFilename(), path, info: jpegInfo(readFileSync(path)) };
}
const inLayout = (s) => s.r >= 0.5 && s.r <= 0.69 && s.e >= 0.56 && s.e <= 0.69;

let failed = 0;
for (const engine of ENGINES.filter((e) => e !== 'firefox')) {
  const browser = await launch(engine);
  const fresh = (opts) => openApp(browser, opts);

  failed += await runCases(`${engine} review`, [
    ['compliant upload: layout in range and a valid 600 px download', async () => {
      const { page } = await fresh();
      const s = await uploadAndReview(page, F('good.png'));
      assert(inLayout(s), `ratios ${s.r} ${s.e}`);
      const d = await download(page, '#btn-download');
      assert(d.name === 'us-visa-photo-600x600.jpg', d.name);
      const i = d.info;
      assert(i.width === 600 && i.height === 600 && i.components === 3, `dims ${i.width}x${i.height}x${i.components}`);
      assert(i.bytes >= 54000 && i.bytes <= 240000, `bytes ${i.bytes}`);
      assert(i.units === 1 && i.density[0] === 300 && i.density[1] === 300, `density ${i.units} ${i.density}`);
      assert(!i.exif, 'no EXIF');
      // Re-check the file the person would upload: kept as-is, no retake advice.
      const again = await uploadAndReview(page, d.path);
      assert(inLayout(again), `re-analysed ratios ${again.r} ${again.e}`);
      assert(Math.round(again.crop.side) === 600 && again.crop.left === 0 && again.crop.top === 0, `as-is crop ${JSON.stringify(again.crop)}`);
      const verdict = await page.textContent('#verdict');
      assert(!/Retake/.test(verdict), `re-check verdict: ${verdict}`);
      await page.context().close();
    }],
    ['larger sizes stay under 240 kB and above the 20:1 floor', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('good_portrait.png'));
      await page.selectOption('#size-select', '1000');
      const d = await download(page, '#btn-download');
      assert(d.info.width === 1000 && d.info.bytes <= 240000 && d.info.bytes >= 150000, `${d.info.width} ${d.info.bytes}`);
      assert(d.info.density[0] === 500, `density ${d.info.density}`);
      await page.context().close();
    }],
    ['sliders change the crop within the official ranges', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('good.png'));
      await page.$eval('#head-range', (el) => { el.value = '66'; el.dispatchEvent(new Event('input')); });
      let s = await page.evaluate(() => window.__visaPhoto.review.state);
      assert(Math.abs(s.r - 0.66) < 0.005, `r ${s.r}`);
      await page.$eval('#eye-range', (el) => { el.value = '58'; el.dispatchEvent(new Event('input')); });
      s = await page.evaluate(() => window.__visaPhoto.review.state);
      assert(Math.abs(s.e - 0.58) < 0.005, `e ${s.e}`);
      assert((await page.textContent('#head-out')).startsWith('66'), 'head readout');
      await page.click('#btn-reset-crop');
      s = await page.evaluate(() => window.__visaPhoto.review.state);
      assert(Math.abs(s.r - 0.59) < 0.01, `reset r ${s.r}`);
      await page.context().close();
    }],
    ['print sheet is a 6×4 in JPEG at 300 dpi', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('good.png'));
      const d = await download(page, '#btn-sheet');
      assert(d.name === 'us-visa-photo-4x6-print.jpg', d.name);
      assert(d.info.width === 1800 && d.info.height === 1200 && d.info.density[0] === 300, JSON.stringify(d.info));
      await page.context().close();
    }],
    ['phone photo with EXIF rotation is analysed upright', async () => {
      const { page } = await fresh();
      const s = await uploadAndReview(page, F('exif_rotated.jpg'));
      const frame = await page.evaluate(() => window.__visaPhoto.review.frame);
      assert(frame.w === 1080 && frame.h === 1920, `frame ${JSON.stringify(frame)}`);
      assert(inLayout(s), `ratios ${s.r} ${s.e}`);
      await page.context().close();
    }],
    ['small face in a large photo is still found', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('small_face.png'));
      const verdict = await page.textContent('#verdict');
      assert(!/No face/.test(verdict), verdict);
      assert(/Retake recommended/.test(verdict), `busy background and smile should fail: ${verdict}`);
      await page.context().close();
    }],
    ['photo without a face: clear message, downloads disabled', async () => {
      const { page } = await fresh();
      await upload(page, F('no_face.png'));
      await page.waitForSelector('#screen-review:not([hidden])', { timeout: 30000 });
      assert(/No face/.test(await page.textContent('#verdict')), 'verdict');
      assert(await page.isDisabled('#btn-download'), 'download disabled');
      await page.context().close();
    }],
    ['undecodable file: readable error on the start screen', async () => {
      const { page } = await fresh();
      await upload(page, F('not_an_image.jpg'));
      await page.waitForFunction(() => !document.getElementById('camera-notice').hidden, null, { timeout: 10000 });
      assert(/couldn.t be opened/.test(await page.textContent('#camera-notice')), 'notice');
      await page.context().close();
    }],
    ['sliders never move the crop outside the photo (off-centre subject)', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('off_left.png'));
      for (const [id, v] of [['#head-range', '61'], ['#eye-range', '60'], ['#head-range', '55'], ['#eye-range', '67']]) {
        await page.$eval(id, (el, val) => { el.value = val; el.dispatchEvent(new Event('input')); }, v);
        const s = await page.evaluate(() => ({ ...window.__visaPhoto.review.state, frame: window.__visaPhoto.review.frame }));
        assert(s.crop.left >= -0.5 && s.crop.left + s.crop.side <= s.frame.w + 0.5 && s.crop.top >= -0.5 && s.crop.top + s.crop.side <= s.frame.h + 0.5, `crop outside after ${id}=${v}: ${JSON.stringify(s.crop)}`);
      }
      const whiteCols = await page.evaluate(() => {
        const g = document.getElementById('result').getContext('2d');
        let white = 0;
        for (const x of [0, 1, 2, 597, 598, 599]) for (let y = 0; y < 600; y += 20) {
          const [r, gg, b] = g.getImageData(x, y, 1, 1).data;
          if (r === 255 && gg === 255 && b === 255) white++;
        }
        return white;
      });
      assert(whiteCols === 0, `${whiteCols} pure-white edge samples (padding)`);
      await page.context().close();
    }],
    ['sliders refuse a crop that cuts off the top of the head', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('good.png'));
      await page.$eval('#head-range', (el) => { el.value = '64'; el.dispatchEvent(new Event('input')); });
      await page.$eval('#eye-range', (el) => { el.value = '69'; el.dispatchEvent(new Event('input')); });
      const s = await page.evaluate(() => window.__visaPhoto.review.state);
      assert(s.topMargin >= 0.0199, `top margin ${s.topMargin}`);
      await page.context().close();
    }],
    ['hair touching the top edge: reported as cut off, not passed', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('hair_top.png'));
      assert(/Retake/.test(await page.textContent('#verdict')), 'verdict');
      const top = await page.evaluate(() => [...document.querySelectorAll('#facts dt')].find((d) => /Space above/.test(d.textContent))?.nextElementSibling?.dataset.s);
      assert(top === 'fail', `space-above row ${top}`);
      await page.context().close();
    }],
    ['grayscale photo is rejected for color', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('good_gray.png'));
      assert(/color/.test(await page.textContent('#verdict')), await page.textContent('#verdict'));
      await page.context().close();
    }],
    ['transparent (cut-out) background is flagged', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('cutout.png'));
      assert(/transparent/.test(await page.textContent('#verdict')), await page.textContent('#verdict'));
      await page.context().close();
    }],
    ['focus moves to the review heading; photo buttons show keyboard focus', async () => {
      const { page } = await fresh();
      await uploadAndReview(page, F('good.png'));
      assert((await page.evaluate(() => document.activeElement?.id)) === 'review-title', 'focus on review title');
      await page.click('#btn-other-photo');
      await page.focus('#file-pick');
      const outline = await page.$eval('#file-pick', (el) => getComputedStyle(el.parentElement).outlineStyle);
      assert(outline !== 'none', `outline ${outline}`);
      await page.context().close();
    }],
    ['face analysis unavailable: Start explains instead of doing nothing', async () => {
      const { page } = await fresh({ init: 'delete window.DecompressionStream;' });
      await page.waitForFunction(() => window.__visaPhoto?.visionError, null, { timeout: 30000 });
      await page.click('#btn-start');
      await page.waitForFunction(() => !document.getElementById('camera-notice').hidden, null, { timeout: 5000 });
      assert(/Face analysis/.test(await page.textContent('#camera-notice')), 'notice');
      await page.context().close();
    }],
    ['WebAssembly instantiation failure ends the loading state', async () => {
      const { page } = await fresh({
        init: 'const __i = WebAssembly.instantiate; WebAssembly.instantiate = (m, imp) => (m instanceof WebAssembly.Module ? Promise.reject(new Error("blocked")) : __i(m, imp));',
      });
      await page.waitForFunction(() => document.getElementById('engine-status').classList.contains('error'), null, { timeout: 30000 });
      await page.context().close();
    }],
    ['analysis error shows a message', async () => {
      const { page } = await fresh();
      await page.waitForFunction(() => window.__visaPhoto?.vision, null, { timeout: 60000 });
      await page.evaluate(() => { window.__visaPhoto.vision.detectImage = async () => { throw new Error('boom'); }; });
      await page.setInputFiles('#file-pick', F('good.png'));
      await page.waitForFunction(() => !document.getElementById('camera-notice').hidden, null, { timeout: 15000 });
      assert(/analysed/.test(await page.textContent('#camera-notice')), 'notice');
      assert(await page.isHidden('#busy'), 'busy overlay closed');
      await page.context().close();
    }],
    ['no camera API: notice on load and the photo dialog on start', async () => {
      const { page } = await fresh({ init: 'Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });' });
      assert(!(await page.isHidden('#camera-notice')), 'notice visible on load');
      await page.click('#btn-start');
      await page.waitForFunction(() => document.getElementById('photo-dialog').open, null, { timeout: 5000 });
      await page.context().close();
    }],
    ['camera permission denied: message and the photo dialog', async () => {
      const { page } = await fresh({
        init: 'Object.defineProperty(MediaDevices.prototype, "getUserMedia", { value: () => Promise.reject(new DOMException("no", "NotAllowedError")), configurable: true });',
      });
      await page.waitForFunction(() => window.__visaPhoto?.vision, null, { timeout: 60000 });
      await page.click('#btn-start');
      await page.waitForFunction(() => document.getElementById('photo-dialog').open, null, { timeout: 10000 });
      assert(/blocked/.test(await page.textContent('#camera-notice')), 'notice text');
      assert(await page.isHidden('#screen-live'), 'live screen closed');
      await page.context().close();
    }],
  ]);
  await browser.close();
}
process.exit(failed ? 1 : 0);
