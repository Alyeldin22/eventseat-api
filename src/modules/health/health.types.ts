/** What the health service needs from a database: nothing Mongoose-specific. */
export interface DatabaseHealthIndicator {
  isConnected(): boolean;
  ping(): Promise<number>;
}

export type DependencyStatus = 'up' | 'down';

export interface DependencyCheck {
  status: DependencyStatus;
  latencyMs?: number;
  error?: string;
}

export interface LivenessReport {
  status: 'ok';
  uptimeSeconds: number;
  timestamp: string;
}

export interface ReadinessReport {
  status: 'ready' | 'not_ready';
  checks: { database: DependencyCheck };
  timestamp: string;
}
