// The live camera screen: analyse frames, guide the person, capture.
import { measureFace, estimateDistanceM } from './measure.js';
import { solveCrop } from './crop.js';
import { CHECK_ORDER, evaluate } from './checks.js';
import { Guide } from './guidance.js';
import { AutoCapture } from './capture.js';
import { RegionAnalyzer, makeCanvas, pickFace } from './analyze.js';
import { drawOverlay, drawThumb } from './overlay.js';
import { listCameras, openCamera, stopStream, zoomCapability } from './camera.js';
import { t } from './strings.js';

const ANALYSIS_SIZE = 640; // long side of the frame copy fed to the landmarker
const HEAVY_MS = 200; // segmentation + pixel statistics interval
const SMOOTH = 0.4;
const LIVE_HIDDEN_WHEN_PASSING = new Set(['single', 'gaze', 'distance']);
const ICON = { pass: '#i-pass', warn: '#i-warn', fail: '#i-fail', na: '#i-na' };

const ema = (prev, next, a = SMOOTH) => (prev == null ? next : prev + a * (next - prev));
const nextFrame = (video) =>
  new Promise((resolve) => {
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(() => resolve());
    else setTimeout(resolve, 40);
  });

export class LiveSession {
  /**
   * @param els {stage, video, overlay, thumb, instruction, checklist, shutter, countdown, flash,
   *             cameraSelect, flip, voiceBtn, autoBtn, zoomWrap, zoom}
   * @param onCapture async (canvas) => void
   */
  constructor({ vision, els, voice, onCapture }) {
    this.vision = vision;
    this.els = els;
    this.voice = voice;
    this.onCapture = onCapture;
    this.region = new RegionAnalyzer(vision);
    this.guide = new Guide();
    this.auto = new AutoCapture();
    this.aCanvas = makeCanvas(ANALYSIS_SIZE, ANALYSIS_SIZE);
    this.aCtx = this.aCanvas.getContext('2d', { willReadFrequently: false });
    this.overlayCtx = els.overlay.getContext('2d');
    this.thumbCtx = els.thumb.getContext('2d');
    this.mode = 'helper';
    this.autoOn = true;
    this.running = false;
    this.items = new Map();
    this.buildChecklist();
    new ResizeObserver(() => this.resize()).observe(els.stage);
  }

  /** Opens (or switches) the camera and starts the loop. */
  async open({ mode, facing, deviceId }) {
    this.mode = mode ?? this.mode;
    this.captured = false;
    this.pause();
    stopStream(this.cam?.stream);
    this.els.instruction.textContent = t('live.starting');
    const cam = await openCamera({ facing, deviceId });
    this.cam = cam;
    const v = this.els.video;
    v.srcObject = cam.stream;
    await v.play().catch(() => {});
    await new Promise((resolve) => {
      const t0 = performance.now();
      const check = () => (v.videoWidth > 0 || performance.now() - t0 > 5000 ? resolve() : setTimeout(check, 50));
      check();
    });
    this.facing = cam.facing ?? facing;
    this.mirrored = cam.facing ? cam.facing === 'user' : this.mode === 'solo';
    this.els.stage.classList.toggle('mirrored', this.mirrored);
    await this.fillCameraList();
    this.setupZoom();
    this.resize();
    this.resume();
  }

  async fillCameraList() {
    const sel = this.els.cameraSelect;
    const cams = await listCameras();
    const current = this.cam?.settings?.deviceId;
    sel.replaceChildren(
      ...cams.map((c, i) => {
        const o = document.createElement('option');
        o.value = c.deviceId;
        o.textContent = c.label || `Camera ${i + 1}`;
        o.selected = c.deviceId === current;
        return o;
      }),
    );
    sel.parentElement.hidden = cams.length < 2;
    this.els.flip.hidden = cams.length < 2;
  }

  setupZoom() {
    const z = zoomCapability(this.cam?.track);
    this.els.zoomWrap.hidden = !z;
    if (!z) return;
    Object.assign(this.els.zoom, { min: z.min, max: z.max, step: z.step, value: this.cam.settings.zoom ?? z.min });
  }

  setZoom(value) {
    this.cam?.track?.applyConstraints({ advanced: [{ zoom: Number(value) }] }).catch(() => {});
  }

  resize() {
    const r = this.els.stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.stageW = r.width;
    this.stageH = r.height;
    this.els.overlay.width = Math.round(r.width * dpr);
    this.els.overlay.height = Math.round(r.height * dpr);
    this.overlayCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  resetState() {
    this.guide.reset();
    this.auto.reset();
    this.prev = null;
    this.smooth = {};
    this.reg = null;
    this.bg = null;
    this.lastHeavy = -Infinity;
    this.k = null;
    this.lastSpoken = null;
    this.lastCount = null;
    this.els.countdown.textContent = '';
  }

  /** Restarts the loop, except while a captured photo is being measured or reviewed. */
  resume() {
    if (this.captured || this.shooting) return;
    this.resetState();
    if (this.running) return;
    this.running = true;
    this.wake();
    this.schedule();
  }

  /** Back to the live camera after reviewing a capture. */
  retake() {
    this.captured = false;
    this.resume();
  }

  pause() {
    this.running = false;
    this.voice.stop();
    this.els.countdown.textContent = '';
    this.wakeLock?.release?.().catch(() => {});
    this.wakeLock = null;
  }

  close() {
    this.pause();
    stopStream(this.cam?.stream);
    this.cam = null;
    this.els.video.srcObject = null;
  }

  async wake() {
    try {
      this.wakeLock = await navigator.wakeLock?.request('screen');
    } catch {
      /* not supported or not allowed: the screen may dim */
    }
  }

  schedule() {
    if (!this.running) return;
    const v = this.els.video;
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => this.tick());
    else requestAnimationFrame(() => this.tick());
  }

  tick() {
    if (!this.running) return;
    try {
      this.step(performance.now());
    } catch (e) {
      console.warn(e);
    }
    this.schedule();
  }

  step(now) {
    const v = this.els.video;
    if (!v.videoWidth || v.readyState < 2 || this.shooting) return;
    const frame = { w: v.videoWidth, h: v.videoHeight };
    const s = Math.min(1, ANALYSIS_SIZE / Math.max(frame.w, frame.h));
    const aw = Math.round(frame.w * s);
    const ah = Math.round(frame.h * s);
    if (this.aCanvas.width !== aw || this.aCanvas.height !== ah) {
      this.aCanvas.width = aw;
      this.aCanvas.height = ah;
    }
    this.aCtx.drawImage(v, 0, 0, aw, ah);
    const res = this.vision.detectVideo(this.aCanvas, now);
    const faces = res.faceLandmarks.length;

    let face = null;
    let crop = null;
    let headTopY = null;
    let motion = null;
    let distanceM = null;
    if (faces) {
      const i = pickFace(res.faceLandmarks);
      face = measureFace(res.faceLandmarks[i], res.facialTransformationMatrixes?.[i]?.data, res.faceBlendshapes?.[i]?.categories, frame);
      this.smoothFace(face);
      motion = this.motion(face, now);
      const faceH = face.chinY - face.foreheadY;
      const heavy = now - this.lastHeavy >= HEAVY_MS || this.k == null;
      if (heavy) {
        this.reg = this.region.measure(v, frame, face);
        this.k = (face.foreheadY - this.reg.headTopY) / faceH;
        this.lastHeavy = now;
      }
      headTopY = face.foreheadY - this.k * faceH;
      crop = solveCrop({ topY: headTopY, eyeY: face.eyeY, chinY: face.chinY, centerX: face.centerX }, frame);
      if (heavy) this.bg = this.reg.bgFor(crop);
      distanceM = estimateDistanceM(face.irisPx, frame);
    } else {
      this.prev = null;
      this.k = null;
    }

    const analysis = { faces, face, crop, bg: this.bg, light: this.reg?.light, sharp: this.reg?.sharp, motion, distanceM };
    const checks = evaluate(analysis, { mode: this.mode });
    const g = this.guide.update(checks, now);
    this.last = { analysis, checks, guide: g, frame, headTopY };
    this.render(now, frame, face, crop, headTopY, checks, g);
  }

  smoothFace(face) {
    const sm = this.smooth;
    for (const k of ['yaw', 'pitch', 'roll']) face[k] = sm[k] = ema(sm[k], face[k]);
    sm.blend ??= {};
    for (const [k, v] of Object.entries(face.blend)) face.blend[k] = sm.blend[k] = ema(sm.blend[k], v);
  }

  /** Mean landmark speed as a fraction of the eye distance per 33 ms. */
  motion(face, now) {
    const pts = [1, 33, 263, 152, 10].map((i) => ({ x: face.lm[i].x * face.frame.w, y: face.lm[i].y * face.frame.h }));
    let m = null;
    if (this.prev) {
      const dt = Math.max(8, now - this.prev.t);
      const d = pts.reduce((sum, p, i) => sum + Math.hypot(p.x - this.prev.pts[i].x, p.y - this.prev.pts[i].y), 0) / pts.length;
      m = this.smooth.motion = ema(this.smooth.motion, (d / face.ipd) * (33 / dt), 0.3);
    }
    this.prev = { pts, t: now };
    return m;
  }

  render(now, frame, face, crop, headTopY, checks, g) {
    const display = crop ? this.smoothCrop(crop) : null;
    const state = !crop || !crop.ok ? 'fail' : g.ready ? 'pass' : 'warn';
    drawOverlay(this.overlayCtx, { stageW: this.stageW, stageH: this.stageH, frame, mirrored: this.mirrored, face, crop: display, headTopY, state });
    drawThumb(this.thumbCtx, this.els.video, frame, display, false); // the saved photo is never mirrored
    this.updateChecklist(checks);
    this.els.shutter.classList.toggle('ready', g.ready);

    let text;
    let tone = g.primary?.status ?? (g.ready ? 'pass' : 'warn');
    const a = this.autoOn ? this.auto.update(g, now) : { state: 'idle' };
    if (a.state === 'countdown') {
      text = t('live.holdStill');
      tone = 'pass';
      this.els.countdown.textContent = String(a.count);
      if (a.count !== this.lastCount) this.voice.say(String(a.count), now, { force: true });
      this.lastCount = a.count;
    } else {
      this.els.countdown.textContent = '';
      this.lastCount = null;
      if (g.primary && g.primary.status === 'fail') text = t(g.primary.key, g.primary.vars, this.mode);
      else if (g.ready) text = t(this.autoOn ? 'live.readyAuto' : 'live.readyManual');
      else if (g.primary) text = t(g.primary.key, g.primary.vars, this.mode);
      else text = t('live.looking');
    }
    if (this.els.instruction.textContent !== text) this.els.instruction.textContent = text;
    this.els.instruction.style.setProperty('--state', `var(--${tone})`);
    // Retried every frame until the voice's rate limit lets it through.
    if (a.state !== 'countdown' && text !== this.lastSpoken && this.voice.say(text, now)) this.lastSpoken = text;
    if (a.state === 'fire') this.shoot();
  }

  smoothCrop(c) {
    const p = this.dispCrop;
    if (!p || Math.abs(p.side - c.side) > c.side * 0.25) this.dispCrop = { ...c };
    else this.dispCrop = { ...c, left: ema(p.left, c.left, 0.5), top: ema(p.top, c.top, 0.5), side: ema(p.side, c.side, 0.5) };
    return this.dispCrop;
  }

  buildChecklist() {
    const ul = this.els.checklist;
    ul.replaceChildren();
    for (const id of CHECK_ORDER) {
      const li = document.createElement('li');
      li.className = 'check';
      li.dataset.id = id;
      li.dataset.s = 'na';
      li.innerHTML = `<span class="mark"><svg><use href="#i-na"/></svg></span><span class="text"><span class="label"></span><span class="msg"></span></span>`;
      li.querySelector('.label').textContent = t(`label.${id}`);
      ul.append(li);
      this.items.set(id, li);
    }
  }

  updateChecklist(checks) {
    for (const c of checks) {
      const li = this.items.get(c.id);
      if (!li) continue;
      li.hidden = LIVE_HIDDEN_WHEN_PASSING.has(c.id) && (c.status === 'pass' || c.status === 'na');
      if (li.dataset.s !== c.status) {
        li.dataset.s = c.status;
        li.querySelector('use').setAttribute('href', ICON[c.status]);
      }
      const msg = c.status === 'warn' || c.status === 'fail' ? t(c.key, c.vars, this.mode) : '';
      const el = li.querySelector('.msg');
      if (el.textContent !== msg) el.textContent = msg;
    }
  }

  /** Takes a short burst and keeps the sharpest frame with open eyes. */
  async shoot() {
    if (this.shooting || !this.cam) return;
    this.shooting = true;
    try {
      this.voice.click();
      this.els.flash.classList.remove('go');
      void this.els.flash.offsetWidth;
      this.els.flash.classList.add('go');
      const v = this.els.video;
      const frame = { w: v.videoWidth, h: v.videoHeight };
      let best = null;
      let bestScore = -Infinity;
      for (let i = 0; i < 4; i++) {
        if (i) await nextFrame(v);
        const c = makeCanvas(frame.w, frame.h);
        c.getContext('2d').drawImage(v, 0, 0);
        const score = this.scoreShot(c, frame);
        if (score > bestScore) {
          best = c;
          bestScore = score;
        }
      }
      this.pause();
      this.captured = true;
      await this.onCapture(best);
    } finally {
      this.shooting = false;
    }
  }

  scoreShot(canvas, frame) {
    this.aCtx.drawImage(canvas, 0, 0, this.aCanvas.width, this.aCanvas.height);
    const res = this.vision.detectVideo(this.aCanvas, performance.now());
    if (!res.faceLandmarks.length) return 0;
    const i = pickFace(res.faceLandmarks);
    const face = measureFace(res.faceLandmarks[i], null, res.faceBlendshapes?.[i]?.categories, frame);
    const blink = Math.max(face.blend.eyeBlinkLeft ?? 0, face.blend.eyeBlinkRight ?? 0);
    return (blink < 0.5 ? 1 : 0.1) * (1 + this.region.faceSharpness(canvas, frame, face));
  }
}
