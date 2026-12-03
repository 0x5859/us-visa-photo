// Shared helpers for the Playwright end-to-end tests (run against dist/ over file://).
import { chromium, firefox, webkit } from 'playwright';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const DIST = join(ROOT, 'dist', 'us-visa-photo.html');
export const PAGE_URL = pathToFileURL(DIST).href;
export const FIXTURES = process.env.VISA_FIXTURES ?? '/tmp/visa_photo_test';

export const ENGINES = (process.env.ENGINES ?? 'chromium,webkit,firefox').split(',');

/** Launch an engine. Chromium uses the installed Chrome; fakeVideo is a .y4m for its fake camera. */
export async function launch(engine, { fakeVideo } = {}) {
  if (engine === 'chromium') {
    const args = ['--use-fake-ui-for-media-stream', '--allow-file-access-from-files'];
    if (fakeVideo) args.push('--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${fakeVideo}`);
    return chromium.launch({ channel: 'chrome', args });
  }
  if (engine === 'webkit') return webkit.launch();
  if (engine === 'firefox') {
    return firefox.launch({
      firefoxUserPrefs: { 'media.navigator.permission.disabled': true, 'media.navigator.streams.fake': true },
    });
  }
  throw new Error(`unknown engine ${engine}`);
}

/** Open the built page and record console errors and any non-local requests. */
export async function openApp(browser, { viewport = { width: 1280, height: 860 }, init } = {}) {
  if (!existsSync(DIST)) throw new Error(`Build first: ${DIST} missing`);
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors = [];
  const network = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => {
    const u = r.url();
    if (!/^(file|data|blob|about):/.test(u)) network.push(u);
  });
  await page.goto(PAGE_URL);
  return { context, page, errors, network };
}

export const dataUrl = (path, type = 'image/jpeg') => `data:${type};base64,${readFileSync(path).toString('base64')}`;

/** Minimal test runner: named async cases, prints ✔/✖, exits non-zero on failure. */
export async function runCases(title, cases) {
  let failed = 0;
  for (const [name, fn] of cases) {
    const t0 = Date.now();
    try {
      await fn();
      console.log(`✔ ${title}: ${name} (${Date.now() - t0} ms)`);
    } catch (e) {
      failed++;
      console.log(`✖ ${title}: ${name}\n   ${String(e?.stack ?? e).split('\n').slice(0, 4).join('\n   ')}`);
    }
  }
  return failed;
}

export function assert(cond, msg) {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

/** Width, height, JFIF density and size of a JPEG buffer. */
export function jpegInfo(buf) {
  const info = { bytes: buf.length, width: 0, height: 0, density: null, units: null, exif: false };
  if (buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('not a JPEG');
  for (let p = 2; p + 4 <= buf.length;) {
    if (buf[p] !== 0xff) break;
    const m = buf[p + 1];
    const len = buf.readUInt16BE(p + 2);
    if (m === 0xe0 && buf.toString('latin1', p + 4, p + 8) === 'JFIF') {
      info.units = buf[p + 11];
      info.density = [buf.readUInt16BE(p + 12), buf.readUInt16BE(p + 14)];
    }
    if (m === 0xe1) info.exif = true;
    if (m >= 0xc0 && m <= 0xc2) {
      info.height = buf.readUInt16BE(p + 5);
      info.width = buf.readUInt16BE(p + 7);
      info.components = buf[p + 9];
    }
    if (m === 0xda) break;
    p += 2 + len;
  }
  return info;
}

/** Init script: replace the camera with a canvas stream showing an image (for engines without a fake camera). */
export function fakeCameraInit({ src, width, height, next = null, switchMs = 0 }) {
  return `(() => {
    const src = ${JSON.stringify(src)};
    const next = ${JSON.stringify(next)};
    const define = (name, value) => Object.defineProperty(MediaDevices.prototype, name, { value, configurable: true, writable: true });
    define('getUserMedia', async () => {
      const load = async (s) => { const i = new Image(); i.src = s; await i.decode(); return i; };
      let img = await load(src);
      if (next) load(next).then((n) => setTimeout(() => { img = n; }, ${switchMs}));
      const c = document.createElement('canvas');
      c.width = ${width}; c.height = ${height};
      const g = c.getContext('2d');
      const draw = () => { g.drawImage(img, 0, 0, c.width, c.height); requestAnimationFrame(draw); };
      draw();
      return c.captureStream(30);
    });
    define('enumerateDevices', async () => [{ kind: 'videoinput', deviceId: 'fake', label: 'Test camera', groupId: 'g' }]);
  })();`;
}

/** Init script: record what the page speaks instead of speaking it. */
export const speechStub = `Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
  speak(u) { (window.__spoken ||= []).push({ text: u.text, t: performance.now() }); },
  cancel() {}, getVoices() { return []; },
} }); window.SpeechSynthesisUtterance ||= class { constructor(t) { this.text = t; } };`;
