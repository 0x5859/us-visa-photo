// Builds test images in $VISA_FIXTURES/fixtures (default /tmp/visa_photo_test/fixtures):
// a "compliant" person composited on an off-white wall plus variants that should
// each trip one check, as PNG and as .y4m clips for Chrome's fake camera.
// Source portraits are MediaPipe's public test assets (src/mozart_square.jpg, src/portrait.jpg).
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIXTURES, dataUrl, launch, openApp } from './lib.mjs';

const out = join(FIXTURES, 'fixtures');
mkdirSync(out, { recursive: true });

const browser = await launch('chromium');
const { page } = await openApp(browser);
await page.waitForFunction(() => window.__visaPhoto?.vision, null, { timeout: 60000 });

const images = await page.evaluate(async ({ mozart, portrait }) => {
  const load = async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    return img;
  };
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const v = window.__visaPhoto.vision;
  const moz = await load(mozart);
  const W = moz.naturalWidth;
  const H = moz.naturalHeight;

  // Person cut-out from the selfie segmenter.
  const small = canvas(256, 256);
  small.getContext('2d').drawImage(moz, 0, 0, 256, 256);
  const mask = v.segment(small);
  const alpha = canvas(256, 256);
  const id = alpha.getContext('2d').createImageData(256, 256);
  mask.forEach((p, i) => { id.data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, (p - 0.3) / 0.4)) * 255); });
  alpha.getContext('2d').putImageData(id, 0, 0);
  const person = canvas(W, H);
  const pg = person.getContext('2d');
  pg.drawImage(moz, 0, 0);
  pg.globalCompositeOperation = 'destination-in';
  pg.drawImage(alpha, 0, 0, W, H);

  // The painted head is turned ~12°. Mirror its image-left half across the nose
  // bridge to get a frontal (symmetric) face for the compliant fixture.
  const lm0 = (await v.detectImage(moz)).faceLandmarks[0];
  const mid = lm0[168].x * W;
  const sym = canvas(W, H);
  const sg = sym.getContext('2d');
  sg.drawImage(person, 0, 0, mid, H, 0, 0, mid, H);
  sg.translate(2 * mid, 0);
  sg.scale(-1, 1);
  sg.drawImage(person, 0, 0, mid, H, 0, 0, mid, H);
  pg.globalCompositeOperation = 'copy';
  pg.drawImage(sym, 0, 0);

  // Face geometry in the source, to place the head precisely.
  const lm = (await v.detectImage(person)).faceLandmarks[0];
  const fore = lm[10].y * H;
  const chin = lm[152].y * H;
  const cx = (lm[234].x + lm[454].x) / 2 * W;

  const scene = ({ w = 1920, h = 1080, faceFrac = 0.27, foreFrac = 0.3, wall = '#f1f0ec', dx = 0, count = 1, marker = true } = {}) => {
    const c = canvas(w, h);
    const g = c.getContext('2d');
    g.fillStyle = wall;
    g.fillRect(0, 0, w, h);
    const s = (faceFrac * h) / (chin - fore);
    for (let k = 0; k < count; k++) {
      const off = count === 1 ? 0 : (k - (count - 1) / 2) * w * 0.38;
      g.drawImage(person, w / 2 + dx + off - cx * s, foreFrac * h - fore * s, W * s, H * s);
    }
    if (marker) {
      // Orientation marker in the top-left corner, far from the face.
      g.fillStyle = '#202020';
      g.fillRect(24, 24, 56, 56);
    }
    return c;
  };
  const variant = (base, fn) => {
    const c = canvas(base.width, base.height);
    fn(c.getContext('2d'), base);
    return c;
  };

  const good = scene();
  const res = {
    good,
    good_portrait: scene({ w: 1080, h: 1920, faceFrac: 0.17, foreFrac: 0.33 }),
    dark_bg: scene({ wall: '#3b4046' }),
    two_faces: scene({ count: 2, faceFrac: 0.22 }),
    too_far: scene({ faceFrac: 0.1, foreFrac: 0.4 }),
    too_close: scene({ faceFrac: 0.62, foreFrac: 0.2 }),
    tilted: variant(good, (g, b) => {
      g.fillStyle = '#f1f0ec';
      g.fillRect(0, 0, b.width, b.height);
      g.translate(b.width / 2, b.height * 0.45);
      g.rotate((10 * Math.PI) / 180);
      g.drawImage(b, -b.width / 2, -b.height * 0.45);
    }),
    blurred: variant(good, (g, b) => {
      g.filter = 'blur(7px)';
      g.drawImage(b, 0, 0);
    }),
    uneven: variant(good, (g, b) => {
      g.drawImage(b, 0, 0);
      const grad = g.createLinearGradient(b.width * 0.42, 0, b.width * 0.58, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0.6)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'multiply';
      g.fillStyle = grad;
      g.fillRect(0, 0, b.width, b.height);
    }),
  };
  const por = await load(portrait);
  // Head and shoulders of the official portrait, filling the frame height: busy background, toothy smile.
  res.busy_smile = variant(canvas(1920, 1080), (g) => {
    g.fillStyle = '#7a2a22';
    g.fillRect(0, 0, 1920, 1080);
    const src = { x: 150, y: 0, w: 520, h: 620 };
    const s = 1080 / src.h;
    g.drawImage(por, src.x, src.y, src.w, src.h, (1920 - src.w * s) / 2, 0, src.w * s, 1080);
  });
  // Whole portrait letterboxed: the face is too small for a single full-frame detection.
  res.small_face = variant(canvas(1920, 1080), (g) => {
    g.fillStyle = '#7a2a22';
    g.fillRect(0, 0, 1920, 1080);
    const s = 1080 / por.naturalHeight;
    g.drawImage(por, (1920 - por.naturalWidth * s) / 2, 0, por.naturalWidth * s, 1080);
  });
  res.off_left = scene({ dx: -700 });
  res.hair_top = scene({ foreFrac: 0.08 });
  res.good_gray = variant(good, (g, b) => {
    g.filter = 'grayscale(1)';
    g.drawImage(b, 0, 0);
  });
  res.cutout = scene({ wall: 'rgba(0,0,0,0)', marker: false });
  res.no_face = variant(canvas(1600, 1200), (g) => {
    g.fillStyle = '#e9e7e1';
    g.fillRect(0, 0, 1600, 1200);
  });
  return Object.fromEntries(Object.entries(res).map(([k, c]) => [k, c.toDataURL('image/png')]));
}, { mozart: dataUrl(join(FIXTURES, 'src', 'mozart_square.jpg')), portrait: dataUrl(join(FIXTURES, 'src', 'portrait.jpg')) });

for (const [name, url] of Object.entries(images)) {
  const png = join(out, `${name}.png`);
  writeFileSync(png, Buffer.from(url.split(',')[1], 'base64'));
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', png, '-frames:v', '1', '-pix_fmt', 'yuv420p', join(out, `${name}.y4m`)]);
  console.log(`${name}.png / .y4m`);
}
await browser.close();

// Phone-style JPEG stored sideways with EXIF orientation 6, and a file that isn't an image.
execFileSync('uv', ['run', '--no-project', '--with', 'pillow', 'python', '-c', `
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert('RGB').rotate(90, expand=True)
exif = Image.Exif(); exif[0x0112] = 6
im.save(sys.argv[2], quality=92, exif=exif)
`, join(out, 'good_portrait.png'), join(out, 'exif_rotated.jpg')]);
writeFileSync(join(out, 'not_an_image.jpg'), Buffer.from('this is not a JPEG file'.repeat(40)));
console.log('exif_rotated.jpg, not_an_image.jpg');
