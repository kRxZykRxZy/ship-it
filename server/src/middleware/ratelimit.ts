/** Minimal in-memory sliding-window rate limiter keyed by ip + namespace. */

interface Bucket {
  windowStart: number;
  count: number;
}

export class RateLimiter {
  private buckets = new Map<string, Bucket>();
  constructor(
    private opts: { windowMs: number; max: number },
  ) {}

  /** Returns { ok, retryAfterMs }. */
  hit(key: string, now = Date.now()): { ok: boolean; retryAfterMs: number } {
    const bucket = this.buckets.get(key);
    if (!bucket || now - bucket.windowStart >= this.opts.windowMs) {
      this.buckets.set(key, { windowStart: now, count: 1 });
      return { ok: true, retryAfterMs: 0 };
    }
    if (bucket.count < this.opts.max) {
      bucket.count += 1;
      return { ok: true, retryAfterMs: 0 };
    }
    const retryAfterMs = this.opts.windowMs - (now - bucket.windowStart);
    if (retryAfterMs <= 0) {
      // window elapsed but stale bucket; reset
      this.buckets.set(key, { windowStart: now, count: 1 });
      return { ok: true, retryAfterMs: 0 };
    }
    return { ok: false, retryAfterMs };
  }

  prune(now = Date.now()): void {
    for (const [k, b] of this.buckets) {
      if (now - b.windowStart >= this.opts.windowMs) this.buckets.delete(k);
    }
  }
}