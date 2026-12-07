import { beforeEach, describe, expect, it } from 'vitest';
import { HealthService } from '../../../../src/modules/health/health.service.js';
import { FakeDatabase, fixedClock } from '../../../helpers/fakes.js';

describe('HealthService', () => {
  let database: FakeDatabase;
  let service: HealthService;

  beforeEach(() => {
    database = new FakeDatabase();
    service = new HealthService(database, fixedClock(), 20);
  });

  it('reports liveness without touching the database', () => {
    database.failure = new Error('should not be called');

    expect(service.liveness()).toEqual({
      status: 'ok',
      uptimeSeconds: 42,
      timestamp: '2026-12-07T10:00:00.000Z',
    });
  });

  it('is ready when the database answers the ping', async () => {
    const report = await service.readiness();

    expect(report.status).toBe('ready');
    expect(report.checks.database).toEqual({ status: 'up', latencyMs: 3 });
  });

  it('is not ready when the database is disconnected', async () => {
    database.connected = false;

    const report = await service.readiness();

    expect(report.status).toBe('not_ready');
    expect(report.checks.database).toEqual({ status: 'down', error: 'not connected' });
  });

  it('is not ready when the ping fails', async () => {
    database.failure = new Error('connection reset');

    const report = await service.readiness();

    expect(report.checks.database).toEqual({ status: 'down', error: 'connection reset' });
  });

  it('is not ready when the ping exceeds the timeout', async () => {
    database.delayMs = 100;

    const report = await service.readiness();

    expect(report.status).toBe('not_ready');
    expect(report.checks.database.error).toMatch(/timed out after 20ms/);
  });
});
