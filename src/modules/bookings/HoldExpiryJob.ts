import type { Logger } from '../../shared/logger/logger.js';
import type { ExpirySweepResult } from './booking.service.js';

export interface HoldSweeper {
  expireDueHolds(limit?: number): Promise<ExpirySweepResult>;
}

export interface HoldExpiryJobOptions {
  intervalMs: number;
  /** Holds expired per database round trip. */
  batchSize: number;
  /** Upper bound of batches per tick, so one tick cannot run forever. */
  maxBatchesPerTick?: number;
}

/**
 * Background expiry of seat holds.
 *
 * Holds are also checked lazily (an expired hold can be taken over and never
 * confirms), so this job is housekeeping: it moves ended holds to EXPIRED and
 * frees their locks so the seat map is accurate. Ticks never overlap, and the
 * work is safe to run on every API instance because each expiry is a
 * version-checked update.
 */
export class HoldExpiryJob {
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<number> | null = null;

  constructor(
    private readonly sweeper: HoldSweeper,
    private readonly logger: Logger,
    private readonly options: HoldExpiryJobOptions,
  ) {}

  get isRunning(): boolean {
    return this.timer !== null;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.options.intervalMs);
    // Never keep the process alive just for this timer.
    this.timer.unref();
    this.logger.info({ intervalMs: this.options.intervalMs }, 'Hold expiry job started');
  }

  /** Stops scheduling and waits for a tick in progress to finish. */
  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.inFlight;
  }

  /** Runs one sweep unless one is already running. Resolves to the number of expired holds. */
  tick(): Promise<number> {
    this.inFlight ??= this.sweep().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async sweep(): Promise<number> {
    const { batchSize, maxBatchesPerTick = 10 } = this.options;
    let expired = 0;
    try {
      for (let batch = 0; batch < maxBatchesPerTick; batch += 1) {
        const result = await this.sweeper.expireDueHolds(batchSize);
        expired += result.expired;
        // A short batch means nothing else is due right now.
        if (result.expired + result.skipped < batchSize) break;
      }
      if (expired > 0) this.logger.info({ expired }, 'Expired seat holds');
    } catch (error) {
      this.logger.error({ err: error }, 'Hold expiry sweep failed');
    }
    return expired;
  }
}
