export interface RateLimitResult {
  ok: boolean;
  retryAfterSeconds: number;
  scope?: 'minute' | 'day';
}

/**
 * In-memory fixed-window limiter: N per minute and M per day, per key (IP).
 * Each server instance keeps its own counts, which is fine for one Node
 * server. On serverless, swap this for a shared store (e.g. Upstash Redis).
 */
export class RateLimiter {
  private minute = new Map<string, { start: number; count: number }>();
  private day = new Map<string, { start: number; count: number }>();

  constructor(
    private readonly perMinute: number,
    private readonly perDay: number,
    private readonly now: () => number = Date.now,
  ) {}

  hit(key: string): RateLimitResult {
    const t = this.now();
    const check = (
      store: Map<string, { start: number; count: number }>,
      windowMs: number,
      limit: number,
    ): number | null => {
      if (limit <= 0) return null;
      let w = store.get(key);
      if (!w || t - w.start >= windowMs) {
        w = { start: t, count: 0 };
        store.set(key, w);
      }
      if (w.count >= limit) return Math.ceil((w.start + windowMs - t) / 1000);
      return null;
    };
    const dayWait = check(this.day, 86_400_000, this.perDay);
    if (dayWait !== null) return { ok: false, retryAfterSeconds: dayWait, scope: 'day' };
    const minWait = check(this.minute, 60_000, this.perMinute);
    if (minWait !== null) return { ok: false, retryAfterSeconds: minWait, scope: 'minute' };
    this.minute.get(key)!.count++;
    this.day.get(key)!.count++;
    this.sweep(t);
    return { ok: true, retryAfterSeconds: 0 };
  }

  private lastSweep = 0;
  private sweep(t: number) {
    if (t - this.lastSweep < 60_000) return;
    this.lastSweep = t;
    for (const [k, w] of this.minute) if (t - w.start >= 60_000) this.minute.delete(k);
    for (const [k, w] of this.day) if (t - w.start >= 86_400_000) this.day.delete(k);
  }
}
