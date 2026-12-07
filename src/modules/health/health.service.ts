import type { Clock } from '../../shared/time/clock.js';
import { withTimeout } from '../../shared/utils/withTimeout.js';
import type {
  DatabaseHealthIndicator,
  DependencyCheck,
  LivenessReport,
  ReadinessReport,
} from './health.types.js';

export class HealthService {
  constructor(
    private readonly database: DatabaseHealthIndicator,
    private readonly clock: Clock,
    private readonly pingTimeoutMs = 2_000,
  ) {}

  /** Liveness: the process is up and the event loop answers. No I/O. */
  liveness(): LivenessReport {
    return {
      status: 'ok',
      uptimeSeconds: Math.floor(this.clock.uptimeSeconds()),
      timestamp: this.clock.now().toISOString(),
    };
  }

  /** Readiness: every dependency needed to serve traffic answers in time. */
  async readiness(): Promise<ReadinessReport> {
    const database = await this.checkDatabase();
    return {
      status: database.status === 'up' ? 'ready' : 'not_ready',
      checks: { database },
      timestamp: this.clock.now().toISOString(),
    };
  }

  private async checkDatabase(): Promise<DependencyCheck> {
    if (!this.database.isConnected()) {
      return { status: 'down', error: 'not connected' };
    }
    try {
      const latencyMs = await withTimeout(this.database.ping(), this.pingTimeoutMs);
      return { status: 'up', latencyMs };
    } catch (error) {
      return { status: 'down', error: error instanceof Error ? error.message : 'ping failed' };
    }
  }
}
