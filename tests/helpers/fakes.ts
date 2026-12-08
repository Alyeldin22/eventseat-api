import type { DatabaseHealthIndicator } from '../../src/modules/health/health.types.js';
import type { Clock } from '../../src/shared/time/clock.js';

export class FakeDatabase implements DatabaseHealthIndicator {
  connected = true;
  latencyMs = 3;
  failure: Error | undefined;
  delayMs = 0;

  isConnected(): boolean {
    return this.connected;
  }

  async ping(): Promise<number> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }
    if (this.failure) {
      throw this.failure;
    }
    return this.latencyMs;
  }
}

export const fixedClock = (iso = '2026-12-07T10:00:00.000Z', uptime = 42.7): Clock => ({
  now: () => new Date(iso),
  uptimeSeconds: () => uptime,
});

/** A clock tests can move forward to exercise expiry logic. */
export class MutableClock implements Clock {
  private current: number;

  constructor(iso = '2026-12-08T10:00:00.000Z') {
    this.current = new Date(iso).getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  uptimeSeconds(): number {
    return 1;
  }

  advanceSeconds(seconds: number): void {
    this.current += seconds * 1000;
  }
}
