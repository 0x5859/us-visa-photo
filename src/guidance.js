// Picks the one instruction to show/speak, with a short hold so the message
// doesn't flicker, and tracks how long the frame has been capture-ready.

export class Guide {
  constructor({ holdMs = 900 } = {}) {
    this.holdMs = holdMs;
    this.current = null;
    this.since = 0;
    this.readySince = null;
  }

  /**
   * @param checks result of evaluate(), in priority order
   * @param now    timestamp in ms
   * @returns {primary: check|null, ready: boolean, stableMs: number}
   */
  update(checks, now) {
    const rank = (c) => checks.findIndex((x) => x.id === c.id);
    const candidate = checks.find((c) => c.status === 'fail') ?? checks.find((c) => c.status === 'warn') ?? null;

    let primary = candidate;
    if (this.current && candidate && candidate.id !== this.current.id) {
      const cur = checks.find((c) => c.id === this.current.id);
      const unresolved = cur && (cur.status === 'fail' || cur.status === 'warn');
      const interrupt = candidate.status === 'fail' && rank(candidate) < rank(cur ?? candidate);
      if (unresolved && !interrupt && now - this.since < this.holdMs) primary = cur;
    }
    if (!primary || !this.current || primary.id !== this.current.id) this.since = now;
    this.current = primary;

    const still = checks.find((c) => c.id === 'still');
    const ready = !checks.some((c) => c.blocking) && (!still || still.status === 'pass');
    if (!ready) this.readySince = null;
    else if (this.readySince === null) this.readySince = now;
    return { primary, ready, stableMs: ready ? now - this.readySince : 0 };
  }

  reset() {
    this.current = null;
    this.readySince = null;
  }
}
