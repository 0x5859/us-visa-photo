// Live camera flow in Chrome with its fake camera fed by fixture clips,
// and in WebKit with a canvas stream standing in for the camera.
import { join } from 'node:path';
import { ENGINES, FIXTURES, assert, dataUrl, fakeCameraInit, launch, openApp, runCases, speechStub } from './lib.mjs';

const F = (name) => join(FIXTURES, 'fixtures', name);

/** Opens the app with a camera showing `fixture`; returns {browser, page, errors}. */
async function withCamera(engine, fixture, { width = 1920, height = 1080 } = {}) {
  if (engine === 'chromium') {
    const browser = await launch('chromium', { fakeVideo: F(`${fixture}.y4m`) });
    return { browser, ...(await openApp(browser)) };
  }
  const browser = await launch(engine);
  const init = fakeCameraInit({ src: dataUrl(F(`${fixture}.png`), 'image/png'), width, height });
  return { browser, ...(await openApp(browser, { init })) };
}

async function start(page, mode = 'helper') {
  await page.waitForFunction(() => window.__visaPhoto?.vision, null, { timeout: 60000 });
  await page.check(`input[name="mode"][value="${mode}"]`);
  await page.click('#btn-start');
  await page.waitForSelector('#screen-live:not([hidden])');
  await page.waitForFunction(() => window.__visaPhoto.live?.cam && document.getElementById('video').videoWidth > 0, null, { timeout: 15000 });
}


let failed = 0;
for (const engine of ENGINES.filter((e) => e !== 'firefox')) {
  failed += await runCases(`${engine} live`, [
    ['compliant subject: auto-capture opens the review with in-range layout', async () => {
      const { browser, page, errors } = await withCamera(engine, 'good');
      try {
        await start(page, 'solo');
        assert(await page.evaluate(() => document.getElementById('stage').classList.contains('mirrored')), 'solo preview is mirrored');
        await page.waitForSelector('#screen-review:not([hidden])', { timeout: 25000 });
        const verdict = await page.textContent('#verdict');
        assert(!/Retake/.test(verdict), `verdict: ${verdict}`);
        const r = await page.evaluate(() => window.__visaPhoto.review.state);
        assert(r.r >= 0.5 && r.r <= 0.69 && r.e >= 0.56 && r.e <= 0.69, `ratios ${r.r} ${r.e}`);
        // Preview was mirrored, the captured photo must not be: the corner marker stays top-left.
        const px = await page.evaluate(() => {
          const c = window.__visaPhoto.review.src;
          const g = c.getContext('2d');
          return [g.getImageData(50, 50, 1, 1).data[0], g.getImageData(c.width - 50, 50, 1, 1).data[0]];
        });
        assert(px[0] < 90 && px[1] > 180, `marker pixels ${px}`);
        assert(errors.length === 0, errors.join(' | '));
      } finally {
        await browser.close();
      }
    }],
    ['dark background: instruction names it and nothing is captured', async () => {
      const { browser, page } = await withCamera(engine, 'dark_bg');
      try {
        await start(page);
        await page.waitForFunction(() => /Background/.test(document.getElementById('instruction').textContent), null, { timeout: 10000 });
        await page.waitForTimeout(5000);
        assert(await page.isHidden('#screen-review'), 'review must not open');
        const bg = await page.getAttribute('[data-id="background"]', 'data-s');
        assert(bg === 'fail', `background check ${bg}`);
      } finally {
        await browser.close();
      }
    }],
    ['manual shutter works even when checks fail, and the review says why', async () => {
      const { browser, page } = await withCamera(engine, 'dark_bg');
      try {
        await start(page);
        await page.waitForFunction(() => window.__visaPhoto.live?.last?.analysis?.faces === 1, null, { timeout: 10000 });
        await page.click('#btn-shutter');
        await page.waitForSelector('#screen-review:not([hidden])', { timeout: 15000 });
        const verdict = await page.textContent('#verdict');
        assert(/Retake recommended/.test(verdict) && /Background/.test(verdict), `verdict: ${verdict}`);
      } finally {
        await browser.close();
      }
    }],
    ['retake returns to the live camera', async () => {
      const { browser, page } = await withCamera(engine, 'dark_bg');
      try {
        await start(page);
        await page.waitForFunction(() => window.__visaPhoto.live?.last?.analysis?.faces === 1, null, { timeout: 10000 });
        await page.click('#btn-shutter');
        await page.waitForSelector('#screen-review:not([hidden])', { timeout: 15000 });
        await page.click('#btn-retake');
        await page.waitForSelector('#screen-live:not([hidden])');
        await page.waitForFunction(() => /Background/.test(document.getElementById('instruction').textContent), null, { timeout: 10000 });
      } finally {
        await browser.close();
      }
    }],
    ['Enter on a focused button does that button, not the shutter', async () => {
      const { browser, page } = await withCamera(engine, 'dark_bg');
      try {
        await start(page);
        const before = await page.getAttribute('#btn-auto', 'aria-pressed');
        await page.focus('#btn-auto');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(800);
        assert((await page.getAttribute('#btn-auto', 'aria-pressed')) !== before, 'auto toggled');
        assert(await page.isHidden('#screen-review'), 'no photo taken');
      } finally {
        await browser.close();
      }
    }],
    ['switching the tab away and back while measuring does not restart the camera', async () => {
      const { browser, page } = await withCamera(engine, 'dark_bg');
      try {
        await start(page);
        await page.waitForFunction(() => window.__visaPhoto.live?.last?.analysis?.faces === 1, null, { timeout: 10000 });
        // Hide and show the tab exactly when measuring starts.
        await page.evaluate(() => {
          const L = window.__visaPhoto.live;
          const measure = L.onCapture;
          L.onCapture = async (canvas) => {
            const flip = (h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); };
            flip(true);
            flip(false);
            return measure(canvas);
          };
        });
        await page.click('#btn-shutter');
        await page.waitForSelector('#screen-review:not([hidden])', { timeout: 15000 });
        await page.waitForTimeout(1500);
        assert((await page.evaluate(() => window.__visaPhoto.live.running)) === false, 'live loop must stay paused');
      } finally {
        await browser.close();
      }
    }],
    ['a failed camera switch returns to the start screen with a message', async () => {
      const wrap = 'const __g = MediaDevices.prototype.getUserMedia; Object.defineProperty(MediaDevices.prototype, "getUserMedia", { configurable: true, value: function (c) { return c?.video?.deviceId?.exact === "broken" ? Promise.reject(new DOMException("in use", "NotReadableError")) : __g.call(this, c); } });';
      const browser = await launch(engine, engine === 'chromium' ? { fakeVideo: F('dark_bg.y4m') } : {});
      const init = engine === 'chromium' ? wrap : fakeCameraInit({ src: dataUrl(F('dark_bg.png'), 'image/png'), width: 1920, height: 1080 }) + wrap;
      const { page } = await openApp(browser, { init });
      try {
        await start(page);
        await page.evaluate(() => {
          const sel = document.getElementById('camera-select');
          sel.append(new Option('Broken camera', 'broken'));
          sel.value = 'broken';
          sel.dispatchEvent(new Event('change'));
        });
        await page.waitForSelector('#screen-start:not([hidden])', { timeout: 10000 });
        assert(!(await page.isHidden('#camera-notice')), 'notice shown');
      } finally {
        await browser.close();
      }
    }],
    ['solo voice speaks a new instruction once the speaking gap has passed', async () => {
      const browser = await launch(engine);
      const init = speechStub + fakeCameraInit({
        src: dataUrl(F('tilted.png'), 'image/png'), next: dataUrl(F('dark_bg.png'), 'image/png'), switchMs: 1500, width: 1920, height: 1080,
      });
      const { page } = await openApp(browser, { init });
      try {
        await start(page, 'solo');
        await page.waitForFunction(() => (window.__spoken ?? []).some((s) => /Background/.test(s.text)), null, { timeout: 12000 });
      } finally {
        await browser.close();
      }
    }],
    ...(engine === 'webkit'
      ? [['portrait camera (1080×1920) frames and captures', async () => {
          const { browser, page } = await withCamera(engine, 'good_portrait', { width: 1080, height: 1920 });
          try {
            await start(page);
            await page.waitForSelector('#screen-review:not([hidden])', { timeout: 25000 });
            const r = await page.evaluate(() => ({ ...window.__visaPhoto.review.state, frame: window.__visaPhoto.review.frame }));
            assert(r.frame.w === 1080 && r.frame.h === 1920, `frame ${JSON.stringify(r.frame)}`);
            assert(r.r >= 0.5 && r.r <= 0.69 && r.e >= 0.56 && r.e <= 0.69, `ratios ${r.r} ${r.e}`);
          } finally {
            await browser.close();
          }
        }]]
      : []),
  ]);
}
process.exit(failed ? 1 : 0);
