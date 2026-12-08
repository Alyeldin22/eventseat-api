import type { Clock } from '../time/clock.js';

export interface RateLimitDecision {
  allowed: boolean;
  /** Requests left in the current window (0 when blocked). */
  remaining: number;
  /** Seconds until the caller should retry (0 when allowed). */
  retryAfterSeconds: number;
}

interface WindowState {
  windowStart: number;
  current: number;
  previous: number;
}

/**
 * Sliding-window counter rate limiter (the approximation used by Cloudflare
 * and Redis-cell): keeps two fixed-window counters per key and weights the
 * previous window by how much of it still overlaps the sliding window.
 * O(1) time and memory per key, without the burst-at-the-boundary problem of
 * a plain fixed window.
 */
export class SlidingWindowRateLimiter {
  private readonly windows = new Map<string, WindowState>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly clock: Clock,
    /** Upper bound on tracked keys before stale ones are swept. */
    private readonly maxKeys = 10_000,
  ) {
    if (limit < 1 || windowMs < 1) {
      throw new RangeError('limit and windowMs must be positive');
    }
  }

  consume(key: string): RateLimitDecision {
    const now = this.clock.now().getTime();
    const state = this.roll(this.windows.get(key), now);

    const elapsed = (now - state.windowStart) / this.windowMs;
    const weighted = state.previous * (1 - elapsed) + state.current;

    if (weighted + 1 > this.limit) {
      this.windows.set(key, state);
      // Time until enough of the previous window slides out (or the current one ends).
      const retryAfterMs =
        state.previous > 0
          ? Math.max(
              0,
              (1 - (this.limit - 1 - state.current) / state.previous - elapsed) * this.windowMs,
            )
          : state.windowStart + this.windowMs - now;
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(Math.min(retryAfterMs, 2 * this.windowMs) / 1000)),
      };
    }

    state.current += 1;
    this.windows.set(key, state);
    this.sweepIfNeeded(now);
    return {
      allowed: true,
      remaining: Math.max(0, Math.floor(this.limit - weighted - 1)),
      retryAfterSeconds: 0,
    };
  }

  /** Forget a key, e.g. after a successful login. */
  reset(key: string): void {
    this.windows.delete(key);
  }

  get size(): number {
    return this.windows.size;
  }

  private roll(existing: WindowState | undefined, now: number): WindowState {
    const windowStart = now - (now % this.windowMs);
    if (!existing) {
      return { windowStart, current: 0, previous: 0 };
    }
    if (existing.windowStart === windowStart) {
      return existing;
    }
    const adjacent = existing.windowStart + this.windowMs === windowStart;
    return { windowStart, current: 0, previous: adjacent ? existing.current : 0 };
  }

  private sweepIfNeeded(now: number): void {
    if (this.windows.size <= this.maxKeys) {
      return;
    }
    const cutoff = now - 2 * this.windowMs;
    for (const [key, state] of this.windows) {
      if (state.windowStart < cutoff) {
        this.windows.delete(key);
      }
    }
  }
}
