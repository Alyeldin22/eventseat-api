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
