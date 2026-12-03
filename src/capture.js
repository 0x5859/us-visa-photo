// Hands-free capture: once the frame has been ready for armMs, count down and fire.
export class AutoCapture {
  constructor({ armMs = 800, countdownMs = 3000, cancelAfter = 2 } = {}) {
    this.armMs = armMs;
    this.countdownMs = countdownMs;
    this.cancelAfter = cancelAfter;
    this.reset();
  }

  reset() {
    this.startedAt = null;
    this.bad = 0;
    this.fired = false;
  }

  /** @returns {state: 'idle'|'arming'|'countdown'|'fire'|'done', count?} */
  update({ ready, stableMs }, now) {
    if (this.fired) return { state: 'done' };
    if (this.startedAt === null) {
      if (!ready) return { state: 'idle' };
      if (stableMs < this.armMs) return { state: 'arming' };
      this.startedAt = now;
      this.bad = 0;
    } else if (!ready) {
      this.bad++;
      if (this.bad >= this.cancelAfter) {
        this.startedAt = null;
        return { state: 'idle' };
      }
    } else {
      this.bad = 0;
    }
    const left = this.countdownMs - (now - this.startedAt);
    if (left <= 0) {
      this.fired = true;
      return { state: 'fire' };
    }
    return { state: 'countdown', count: Math.ceil(left / 1000) };
  }
}
