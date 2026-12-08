import { describe, expect, it } from 'vitest';
import { SlidingWindowRateLimiter } from '../../../../src/shared/security/rateLimiter.js';
import { MutableClock } from '../../../helpers/fakes.js';

// Start exactly on a window boundary so the arithmetic below is easy to follow.
const START = '2026-12-08T10:00:00.000Z';

describe('SlidingWindowRateLimiter', () => {
  it('allows up to the limit and then blocks', () => {
    const limiter = new SlidingWindowRateLimiter(3, 60_000, new MutableClock(START));

    const decisions = [1, 2, 3, 4].map(() => limiter.consume('ip'));

    expect(decisions.map((d) => d.allowed)).toEqual([true, true, true, false]);
    expect(decisions.map((d) => d.remaining)).toEqual([2, 1, 0, 0]);
    expect(decisions[3]?.retryAfterSeconds).toBe(60);
  });

  it('tracks keys independently', () => {
    const limiter = new SlidingWindowRateLimiter(1, 60_000, new MutableClock(START));

    expect(limiter.consume('a').allowed).toBe(true);
    expect(limiter.consume('b').allowed).toBe(true);
    expect(limiter.consume('a').allowed).toBe(false);
  });

  it('weights the previous window so bursts cannot double up at the boundary', () => {
    const clock = new MutableClock(START);
    const limiter = new SlidingWindowRateLimiter(10, 60_000, clock);
    for (let i = 0; i < 10; i += 1) limiter.consume('ip');

    // 15s into the next window, 75% of the previous 10 requests still count (7.5).
    clock.advanceSeconds(75);
    const allowed = [1, 2, 3, 4].map(() => limiter.consume('ip').allowed);

    expect(allowed).toEqual([true, true, false, false]);
  });

  it('forgets everything after two quiet windows', () => {
    const clock = new MutableClock(START);
    const limiter = new SlidingWindowRateLimiter(2, 60_000, clock);
    limiter.consume('ip');
    limiter.consume('ip');

    clock.advanceSeconds(120);

    expect(limiter.consume('ip')).toMatchObject({ allowed: true, remaining: 1 });
  });

  it('suggests a retry time within the window', () => {
    const clock = new MutableClock(START);
    const limiter = new SlidingWindowRateLimiter(10, 60_000, clock);
    for (let i = 0; i < 10; i += 1) limiter.consume('ip');
    clock.advanceSeconds(75);
    limiter.consume('ip');
    limiter.consume('ip');

    const blocked = limiter.consume('ip');

    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it('can reset a key', () => {
    const limiter = new SlidingWindowRateLimiter(1, 60_000, new MutableClock(START));
    limiter.consume('ip');

    limiter.reset('ip');

    expect(limiter.consume('ip').allowed).toBe(true);
  });

  it('sweeps stale keys once it tracks too many', () => {
    const clock = new MutableClock(START);
    const limiter = new SlidingWindowRateLimiter(5, 1_000, clock, 2);
    limiter.consume('a');
    limiter.consume('b');
    clock.advanceSeconds(5);

    limiter.consume('c');

    expect(limiter.size).toBe(1);
  });

  it('rejects nonsensical configuration', () => {
    expect(() => new SlidingWindowRateLimiter(0, 1_000, new MutableClock())).toThrow(RangeError);
  });
});
