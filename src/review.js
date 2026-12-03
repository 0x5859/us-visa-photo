// Review screen: the final crop, measurements, checks, adjustments and downloads.
import { RULES } from './rules.js';
import { adjustCrop, clampCrop, headTopMargin, insideFrame } from './crop.js';
import { encodePhoto, encodeSheet, renderCrop, saveBlob } from './render.js';
import { layoutFacts, verdictFor } from './verdict.js';
import { t } from './strings.js';

const ICON = { pass: '#i-pass', warn: '#i-warn', fail: '#i-fail', na: '#i-na' };
const SVG = 'http://www.w3.org/2000/svg';
const pct = (v) => `${(v * 100).toFixed(1)}%`;

function ratiosOf(head, c) {
  return { r: (head.chinY - head.topY) / c.side, e: (c.top + c.side - head.eyeY) / c.side };
}

function svg(tag, attrs, text) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
}

export class Review {
  constructor(els) {
    this.els = els;
    this.ctx = els.result.getContext('2d');
    els.headRange.addEventListener('input', () => this.adjust('r', els.headRange.value / 100));
    els.eyeRange.addEventListener('input', () => this.adjust('e', els.eyeRange.value / 100));
    els.resetBtn.addEventListener('click', () => this.setCrop({ ...this.start }));
    els.showGuide.addEventListener('change', () => { els.guide.style.display = els.showGuide.checked ? '' : 'none'; });
    els.sizeSelect.addEventListener('change', () => this.scheduleEncode());
    els.downloadBtn.addEventListener('click', () => this.download());
    els.sheetBtn.addEventListener('click', () => this.downloadSheet());
  }

  /** @param still result of analyzeStill; src the full-resolution canvas */
  open(still, src, { mode }) {
    this.src = src;
    this.mode = mode;
    this.still = still;
    this.frame = still.frame;
    this.head = still.head;
    this.encoded = null;
    for (const box of this.els.confirm.querySelectorAll('input')) box.checked = false;
    if (!this.head) {
      this.crop = null;
      this.renderEmpty();
      return;
    }
    // A crop that had to be shifted to fit stays inside the image; never padded.
    this.start = insideFrame(still.crop, this.frame) ? { ...still.crop } : clampCrop(still.crop, this.frame);
    this.setCrop({ ...this.start });
  }

  setCrop(c) {
    this.crop = { left: c.left, top: c.top, side: c.side };
    Object.assign(this, ratiosOf(this.head, this.crop));
    this.els.headRange.value = (this.r * 100).toFixed(1);
    this.els.eyeRange.value = (this.e * 100).toFixed(1);
    this.update();
  }

  /** Slider change: moves as far toward the requested value as the photo allows. */
  adjust(which, value) {
    const make = (v) => adjustCrop(this.head, this.frame, this.crop, which === 'r' ? v : this.r, which === 'e' ? v : this.e);
    let c = make(value);
    if (!c) {
      let lo = which === 'r' ? this.r : this.e;
      let hi = value;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        const m = make(mid);
        if (m) {
          c = m;
          lo = mid;
        } else hi = mid;
      }
    }
    this.setCrop(c ?? this.crop);
  }

  layout() {
    const topMargin = headTopMargin(this.head, this.crop);
    const centerOffset = (this.crop.left + this.crop.side / 2 - this.head.centerX) / this.crop.side;
    return { r: this.r, e: this.e, side: this.crop.side, topMargin, centerOffset };
  }

  update() {
    if (!insideFrame(this.crop, this.frame)) this.crop = clampCrop(this.crop, this.frame);
    this.els.headOut.textContent = pct(this.r);
    this.els.eyeOut.textContent = pct(this.e);
    this.ctx.drawImage(renderCrop(this.src, this.crop, 600), 0, 0);
    this.drawGuide();
    this.renderChecks();
    this.encoded = null;
    this.renderFacts();
    this.scheduleEncode();
  }

  drawGuide() {
    const g = this.els.guide;
    g.replaceChildren();
    const n = 600;
    const yOf = (y) => ((y - this.crop.top) / this.crop.side) * n;
    const f = layoutFacts(this.layout());
    const okHead = f.head !== 'fail' && f.top !== 'fail';
    const okEye = f.eye !== 'fail';
    const bad = 'var(--fail)';
    g.append(
      svg('rect', { class: 'band', x: 0, y: n * (1 - RULES.eye.max), width: n, height: n * (RULES.eye.max - RULES.eye.min) }),
      svg('line', { x1: 0, x2: n, y1: n * (1 - RULES.eye.max), y2: n * (1 - RULES.eye.max), stroke: 'currentColor', 'stroke-dasharray': '6 6', 'stroke-width': 1.5 }),
      svg('line', { x1: 0, x2: n, y1: n * (1 - RULES.eye.min), y2: n * (1 - RULES.eye.min), stroke: 'currentColor', 'stroke-dasharray': '6 6', 'stroke-width': 1.5 }),
    );
    const top = Math.max(2, yOf(this.head.topY));
    const chin = yOf(this.head.chinY);
    const eye = yOf(this.head.eyeY);
    const hc = okHead ? 'currentColor' : bad;
    const tag = (x, y, text, ok, anchor = 'start') => {
      const w = text.length * 12.2 + 16;
      const left = anchor === 'end' ? x - w : x;
      g.append(
        svg('rect', { class: 'tag', x: left, y: y - 17, width: w, height: 30, rx: 7 }),
        svg('text', { x: left + 8, y: y + 5, fill: ok ? '#8fdff0' : '#ff9b92' }, text),
      );
    };
    g.append(
      svg('line', { x1: 380, x2: 560, y1: top, y2: top, stroke: hc }),
      svg('line', { x1: 380, x2: 560, y1: chin, y2: chin, stroke: hc }),
      svg('path', { d: `M548 ${top}V${chin}M538 ${top}h20M538 ${chin}h20`, stroke: hc }),
      svg('line', { x1: 40, x2: 230, y1: eye, y2: eye, stroke: okEye ? 'currentColor' : bad }),
    );
    tag(534, (top + chin) / 2, `head ${pct(this.r)}`, okHead, 'end');
    tag(44, eye - 26, `eyes ${pct(this.e)}`, okEye);
  }

  renderChecks() {
    const ul = this.els.reviewChecks;
    ul.replaceChildren();
    const rank = { fail: 0, warn: 1, pass: 2 };
    const shown = this.still.checks.filter((c) => c.status !== 'na').sort((a, b) => rank[a.status] - rank[b.status]);
    for (const c of shown) {
      const li = document.createElement('li');
      li.className = 'check';
      li.dataset.s = c.status;
      li.innerHTML = `<span class="mark"><svg><use href="${ICON[c.status]}"/></svg></span><span class="text"><span class="label"></span><span class="msg"></span></span>`;
      li.querySelector('.label').textContent = t(`label.${c.id}`);
      if (c.status !== 'pass') li.querySelector('.msg').textContent = t(c.key, c.vars, this.mode);
      ul.append(li);
    }
  }

  size() {
    return Number(this.els.sizeSelect.value) || RULES.px.min;
  }

  renderFacts() {
    const n = this.size();
    const L = this.layout();
    const f = layoutFacts(L);
    const allowed = (range, grade) => t('fact.allowed', { range }) + (grade === 'warn' ? `, ${t('fact.nearLimit')}` : '');
    const rows = [
      [t('fact.head'), pct(this.r), allowed('50–69%', f.head), f.head],
      [t('fact.eye'), pct(this.e), allowed('56–69%', f.eye), f.eye],
      [t('fact.top'), pct(Math.max(L.topMargin, 0)), f.top === 'fail' ? t('fact.topCut') : '', f.top],
      [t('fact.centre'), pct(Math.abs(L.centerOffset)), f.centre === 'warn' ? t('fact.offCentre', { pct: (Math.abs(L.centerOffset) * 100).toFixed(0) }) : '', f.centre],
      [t('fact.size'), `${n} × ${n} px`, t('fact.allowed', { range: '600–1200 px' }), 'pass'],
      [t('fact.detail'), `${Math.round(this.crop.side)} px`, this.crop.side >= n ? t('fact.noUpscale') : t('fact.upscaled'),
        this.crop.side >= RULES.px.min * 0.98 ? (this.crop.side >= n * 0.98 ? 'pass' : 'warn') : 'fail'],
    ];
    if (this.encoded) {
      const e = this.encoded;
      rows.push(
        [t('fact.file'), `${(e.bytes / 1000).toFixed(0)} kB`, t('fact.allowed', { range: `${Math.ceil(e.window.min / 1000)}–240 kB` }), e.ok ? 'pass' : 'fail'],
        [t('fact.compression'), `${e.ratio.toFixed(1)} : 1`, t('fact.allowed', { range: '≤ 20 : 1' }), e.ratio <= RULES.maxCompression ? 'pass' : 'fail'],
      );
    } else {
      rows.push([t('fact.file'), '…', '', 'na']);
    }
    rows.push([t('fact.format'), 'JPEG, sRGB, 24-bit', '', 'pass']);
    const dl = this.els.facts;
    dl.replaceChildren();
    for (const [label, value, note, s] of rows) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.className = 'check';
      dd.dataset.s = s;
      dd.innerHTML = `<span class="mark"><svg><use href="${ICON[s]}"/></svg></span><span class="num"></span><span class="allowed"></span>`;
      dd.querySelector('.num').textContent = value;
      dd.querySelector('.allowed').textContent = note;
      dl.append(dt, dd);
    }
    this.renderVerdict();
  }

  renderVerdict() {
    const v = verdictFor({ checks: this.still.checks, ...this.layout(), encoded: this.encoded });
    const vars = v.reason ? { reason: t(v.reason.key, v.reason.vars, this.mode) } : v.vars;
    this.els.verdict.textContent = t(v.key, vars);
    this.els.verdict.style.setProperty('--state', `var(--${v.tone})`);
  }

  scheduleEncode() {
    clearTimeout(this.encodeTimer);
    const token = (this.token = {});
    this.els.fileNote.textContent = t('file.preparing');
    this.encodeTimer = setTimeout(async () => {
      try {
        const n = this.size();
        const enc = await encodePhoto(this.src, this.crop, n);
        if (token !== this.token) return;
        this.encoded = { ...enc, n };
        this.renderFacts();
        this.els.fileNote.textContent = t('file.note', { name: `us-visa-photo-${n}x${n}.jpg`, kb: (enc.bytes / 1000).toFixed(0) });
      } catch (e) {
        console.warn(e);
        this.els.fileNote.textContent = t('file.error');
      }
    }, 250);
  }

  async download() {
    const n = this.size();
    try {
      if (!this.encoded || this.encoded.n !== n) {
        const enc = await encodePhoto(this.src, this.crop, n);
        this.encoded = { ...enc, n };
        this.renderFacts();
      }
      saveBlob(this.encoded.blob, `us-visa-photo-${n}x${n}.jpg`);
    } catch (e) {
      console.warn(e);
      this.els.fileNote.textContent = t('file.error');
    }
  }

  async downloadSheet() {
    try {
      saveBlob(await encodeSheet(this.src, this.crop), 'us-visa-photo-4x6-print.jpg');
    } catch (e) {
      console.warn(e);
      this.els.fileNote.textContent = t('file.error');
    }
  }

  renderEmpty() {
    this.ctx.fillStyle = '#e4e8ea';
    this.ctx.fillRect(0, 0, 600, 600);
    this.els.guide.replaceChildren();
    this.els.facts.replaceChildren();
    this.renderChecks();
    this.els.verdict.textContent = t('verdict.noFace');
    this.els.verdict.style.setProperty('--state', 'var(--fail)');
    this.els.fileNote.textContent = '';
  }

  /** For tests and debugging. */
  get state() {
    const L = this.crop && this.head ? this.layout() : {};
    return {
      r: this.r, e: this.e, crop: this.crop, topMargin: L.topMargin, centerOffset: L.centerOffset,
      encoded: this.encoded && { bytes: this.encoded.bytes, n: this.encoded.n, ok: this.encoded.ok },
    };
  }
}
