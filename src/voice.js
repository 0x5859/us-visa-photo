// Spoken prompts for people standing away from the screen, plus a shutter click.

export class Voice {
  constructor({ synth } = {}) {
    this.enabled = false;
    this.lastText = '';
    this.lastAt = -Infinity;
    this.lastAny = -Infinity;
    this.synth = synth ?? (typeof speechSynthesis !== 'undefined' ? speechSynthesis : null);
    this.audio = null;
  }

  get supported() {
    return !!this.synth;
  }

  /** Call from a user gesture: iOS only allows speech and audio after one. */
  unlock() {
    try {
      if (this.synth) {
        const u = new SpeechSynthesisUtterance(' ');
        u.volume = 0;
        this.synth.speak(u);
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC && !this.audio) this.audio = new AC();
      this.audio?.resume?.();
    } catch {
      /* speech/audio unavailable: prompts stay visual */
    }
  }

  /**
   * Speak unless the same text was said in the last 6 s or anything in the last 2.5 s.
   * @returns true if it was spoken (callers retry later otherwise)
   */
  say(text, now = performance.now(), { force = false } = {}) {
    if (!this.enabled || !this.synth || !text) return false;
    if (!force && ((text === this.lastText && now - this.lastAt < 6000) || now - this.lastAny < 2500)) return false;
    this.synth.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/—/g, ',').replace(/[()]/g, ''));
    u.lang = 'en-US';
    u.rate = 1;
    const voice = this.synth.getVoices().find((v) => v.lang?.startsWith('en') && v.localService);
    if (voice) u.voice = voice;
    this.synth.speak(u);
    this.lastText = text;
    this.lastAt = now;
    this.lastAny = now;
    return true;
  }

  stop() {
    this.synth?.cancel();
  }

  /** Short shutter click made with Web Audio (no audio file needed). */
  click() {
    const ac = this.audio;
    if (!ac) return;
    try {
      const len = Math.floor(ac.sampleRate * 0.06);
      const buf = ac.createBuffer(1, len, ac.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
      const src = ac.createBufferSource();
      const gain = ac.createGain();
      gain.gain.value = 0.35;
      src.buffer = buf;
      src.connect(gain).connect(ac.destination);
      src.start();
    } catch {
      /* ignore */
    }
  }
}
