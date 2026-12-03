import { createVision, VisionError } from './vision.js';
import { LiveSession } from './live.js';
import { RegionAnalyzer, makeCanvas } from './analyze.js';
import { analyzeStill } from './still.js';
import { Review } from './review.js';
import { Voice } from './voice.js';
import { cameraSupported } from './camera.js';
import { t } from './strings.js';

const $ = (id) => document.getElementById(id);
const app = (window.__visaPhoto = { vision: null, visionError: null, screen: 'start' });
const screens = { start: $('screen-start'), live: $('screen-live'), review: $('screen-review') };
const dialog = $('photo-dialog');
const voice = new Voice();
let live = null;
let review = null;
let region = null;

$('nojs')?.remove();

const FOCUS = { start: 'start-title', live: 'instruction', review: 'review-title' };

function show(name) {
  const changed = app.screen !== name;
  for (const [k, el] of Object.entries(screens)) el.hidden = k !== name;
  document.body.classList.toggle('on-stage', name === 'live');
  app.screen = name;
  window.scrollTo(0, 0);
  if (changed) $(FOCUS[name])?.focus({ preventScroll: true });
}

function busy(text) {
  $('busy').hidden = !text;
  if (text) $('busy-text').textContent = text;
}

const mode = () => document.querySelector('input[name="mode"]:checked')?.value ?? 'helper';

function notice(title, body) {
  const n = $('camera-notice');
  n.hidden = !title;
  n.replaceChildren();
  if (!title) return;
  const b = document.createElement('b');
  b.textContent = title;
  n.append(b, document.createTextNode(body));
}

// ── Face analysis (starts loading immediately) ──────────────────────────────
const engine = $('engine-status');
const visionReady = createVision()
  .then((v) => {
    app.vision = v;
    region = new RegionAnalyzer(v);
    engine.textContent = t('engine.ready');
    return v;
  })
  .catch((e) => {
    app.visionError = e;
    engine.textContent = t(e instanceof VisionError && e.code === 'unsupported' ? 'engine.unsupported' : 'engine.failed');
    engine.classList.add('error');
    console.warn(e);
    return null;
  });

async function ensureVision() {
  if (app.vision) return app.vision;
  busy(t('busy.loading'));
  let vision;
  try {
    vision = await visionReady;
  } finally {
    busy(null);
  }
  if (!vision) {
    show('start');
    notice(t('engine.failed.title'), t(app.visionError?.code === 'unsupported' ? 'engine.unsupported' : 'engine.failed'));
  }
  return vision;
}

function getLive(vision) {
  live ??= new LiveSession({
    vision,
    voice,
    els: {
      stage: $('stage'), video: $('video'), overlay: $('overlay'), thumb: $('thumb'),
      instruction: $('instruction'), checklist: $('checklist'), shutter: $('btn-shutter'),
      countdown: $('countdown'), flash: $('flash'), cameraSelect: $('camera-select'), flip: $('btn-flip'),
      zoomWrap: $('zoom-wrap'), zoom: $('zoom'),
    },
    onCapture: (canvas) => analyzeAndReview(canvas, 'camera'),
  });
  app.live = live;
  return live;
}

function getReview() {
  review ??= new Review({
    result: $('result'), guide: $('guide'), showGuide: $('show-guide'),
    headRange: $('head-range'), eyeRange: $('eye-range'), headOut: $('head-out'), eyeOut: $('eye-out'),
    resetBtn: $('btn-reset-crop'), verdict: $('verdict'), facts: $('facts'), reviewChecks: $('review-checks'),
    sizeSelect: $('size-select'), downloadBtn: $('btn-download'), sheetBtn: $('btn-sheet'),
    fileNote: $('file-note'), confirm: $('confirm'),
  });
  app.review = review;
  return review;
}

async function analyzeAndReview(canvas, source) {
  const vision = await ensureVision();
  if (!vision) return;
  busy(t('busy.measuring'));
  try {
    const still = await analyzeStill(vision, region, canvas, { mode: mode(), source });
    app.lastStill = still;
    getReview().open(still, canvas, { mode: mode() });
    const hasFace = !!still.head;
    for (const id of ['btn-download', 'btn-sheet', 'head-range', 'eye-range', 'btn-reset-crop', 'size-select']) $(id).disabled = !hasFace;
    show('review');
  } catch (e) {
    console.warn(e);
    live?.close();
    show('start');
    notice(t('analyze.failed.title'), t('analyze.failed'));
  } finally {
    busy(null);
  }
}

// ── Start screen ─────────────────────────────────────────────────────────────
function cameraUnavailableReason() {
  if (location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return 'notice.http';
  return 'notice.unsupported';
}

if (!cameraSupported()) notice(t('notice.noLive'), t(cameraUnavailableReason()));

$('btn-start').addEventListener('click', async () => {
  voice.unlock();
  notice(null);
  if (!cameraSupported()) {
    notice(t('notice.noLive'), t(cameraUnavailableReason()));
    openPhotoDialog(t('dialog.noLive'));
    return;
  }
  const vision = await ensureVision();
  if (!vision) return;
  const session = getLive(vision);
  voice.enabled = mode() === 'solo' && voice.supported;
  syncToggles();
  show('live');
  try {
    await session.open({ mode: mode(), facing: mode() === 'solo' ? 'user' : 'environment' });
  } catch (e) {
    console.warn(e);
    session.close();
    show('start');
    notice(t(`camera.${e.code ?? 'failed'}.title`), t(`camera.${e.code ?? 'failed'}`));
    if (e.code !== 'busy') openPhotoDialog(t('dialog.noLive'));
  }
});

$('btn-photo').addEventListener('click', () => openPhotoDialog());

// ── Photo dialog (camera app / existing photo) ──────────────────────────────
function openPhotoDialog(text) {
  $('photo-dialog-text').textContent = text ?? t('dialog.default');
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

for (const id of ['file-camera', 'file-pick']) {
  $(id).addEventListener('change', async (ev) => {
    const input = ev.currentTarget;
    const file = input.files?.[0];
    dialog.close?.();
    input.value = '';
    if (!file) return;
    const vision = await ensureVision();
    if (!vision) return;
    let canvas;
    busy(t('busy.opening'));
    try {
      canvas = await decodeImage(file);
    } catch (e) {
      console.warn(e);
      busy(null);
      live?.close();
      show('start');
      notice(t('notice.decode.title'), t('notice.decode'));
      return;
    }
    busy(null);
    live?.close();
    await analyzeAndReview(canvas, 'upload');
  });
}

/** Decodes a photo (EXIF orientation applied) into a canvas, at most 4000 px on the long side. */
async function decodeImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = Math.min(1, 4000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = makeCanvas(img.naturalWidth * s, img.naturalHeight * s);
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ── Live screen controls ─────────────────────────────────────────────────────
function syncToggles() {
  $('btn-voice').setAttribute('aria-pressed', String(voice.enabled));
  $('btn-voice').hidden = !voice.supported;
  $('btn-auto').setAttribute('aria-pressed', String(live?.autoOn ?? true));
}

$('btn-live-back').addEventListener('click', () => {
  live?.close();
  show('start');
});
$('btn-shutter').addEventListener('click', () => live?.shoot());
/** Switching cameras stops the old stream first; if the new one fails, explain and go back. */
function switchCamera(opts) {
  live?.open(opts).catch((e) => {
    console.warn(e);
    live.close();
    show('start');
    notice(t(`camera.${e.code ?? 'failed'}.title`), t(`camera.${e.code ?? 'failed'}`));
  });
}
$('btn-flip').addEventListener('click', () => switchCamera({ facing: live?.facing === 'user' ? 'environment' : 'user' }));
$('camera-select').addEventListener('change', (e) => switchCamera({ deviceId: e.target.value }));
$('zoom').addEventListener('input', (e) => live?.setZoom(e.target.value));
$('btn-voice').addEventListener('click', () => {
  voice.enabled = !voice.enabled;
  if (voice.enabled) voice.unlock();
  else voice.stop();
  syncToggles();
});
$('btn-auto').addEventListener('click', () => {
  if (!live) return;
  live.autoOn = !live.autoOn;
  live.auto.reset();
  syncToggles();
});

document.addEventListener('keydown', (e) => {
  if (app.screen !== 'live') return;
  if (e.code === 'Space' || e.code === 'Enter') {
    // Keys on a focused control belong to that control.
    if (e.target.closest?.('button, select, input, a, label, summary')) return;
    e.preventDefault();
    live?.shoot();
  } else if (e.code === 'Escape') {
    live?.close();
    show('start');
  }
});

document.addEventListener('visibilitychange', () => {
  if (!live || app.screen !== 'live') return;
  if (document.hidden) live.pause();
  else live.resume();
});

// ── Review screen ────────────────────────────────────────────────────────────
$('btn-review-back').addEventListener('click', () => {
  live?.close();
  show('start');
});
$('btn-retake').addEventListener('click', async () => {
  if (live?.cam) {
    show('live');
    live.retake();
  } else {
    show('start');
    $('btn-start').click();
  }
});
$('btn-other-photo').addEventListener('click', () => openPhotoDialog());

show('start');
