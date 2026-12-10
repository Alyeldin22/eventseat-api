import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExpirySweepResult } from '../../../../src/modules/bookings/booking.service.js';
import { HoldExpiryJob, type HoldSweeper } from '../../../../src/modules/bookings/HoldExpiryJob.js';
import { createLogger } from '../../../../src/shared/logger/logger.js';

const logger = createLogger({ level: 'silent', pretty: false });

function sweeperReturning(...results: ExpirySweepResult[]): HoldSweeper & { calls: number[] } {
  const calls: number[] = [];
  return {
    calls,
    expireDueHolds: (limit = 100) => {
      calls.push(limit);
      return Promise.resolve(results.shift() ?? { expired: 0, skipped: 0 });
    },
  };
}

describe('HoldExpiryJob', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('sweeps on every interval once started, and stops cleanly', async () => {
    const sweeper = sweeperReturning({ expired: 2, skipped: 0 });
    const job = new HoldExpiryJob(sweeper, logger, { intervalMs: 1_000, batchSize: 50 });

    job.start();
    job.start(); // idempotent
    expect(job.isRunning).toBe(true);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(sweeper.calls).toEqual([50, 50, 50]);

    await job.stop();
    expect(job.isRunning).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(sweeper.calls).toHaveLength(3);
  });

  it('drains full batches within one tick, up to the cap', async () => {
    const full = { expired: 10, skipped: 0 };
    const sweeper = sweeperReturning(full, { expired: 8, skipped: 2 }, { expired: 3, skipped: 0 });
    const job = new HoldExpiryJob(sweeper, logger, { intervalMs: 1_000, batchSize: 10 });

    await expect(job.tick()).resolves.toBe(21);
    expect(sweeper.calls).toHaveLength(3);

    const endless = sweeperReturning(full, full, full, full);
    const capped = new HoldExpiryJob(endless, logger, {
      intervalMs: 1_000,
      batchSize: 10,
      maxBatchesPerTick: 2,
    });
    await expect(capped.tick()).resolves.toBe(20);
    expect(endless.calls).toHaveLength(2);
  });

  it('never runs two sweeps at once', async () => {
    let release!: () => void;
    const sweeper: HoldSweeper = {
      expireDueHolds: vi.fn(
        () =>
          new Promise<ExpirySweepResult>((resolve) => {
            release = () => resolve({ expired: 1, skipped: 0 });
          }),
      ),
    };
    const job = new HoldExpiryJob(sweeper, logger, { intervalMs: 1_000, batchSize: 10 });

    const first = job.tick();
    const second = job.tick();
    expect(second).toBe(first);
    release();
    await expect(first).resolves.toBe(1);
    expect(sweeper.expireDueHolds).toHaveBeenCalledTimes(1);
  });

  it('logs and survives a failing sweep', async () => {
    const sweeper: HoldSweeper = {
      expireDueHolds: () => Promise.reject(new Error('mongo down')),
    };
    const errors = vi.spyOn(logger, 'error');
    const job = new HoldExpiryJob(sweeper, logger, { intervalMs: 1_000, batchSize: 10 });

    await expect(job.tick()).resolves.toBe(0);
    expect(errors).toHaveBeenCalledWith(expect.anything(), 'Hold expiry sweep failed');
  });
});
