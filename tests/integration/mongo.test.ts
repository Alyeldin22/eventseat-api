import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MongoConnection } from '../../src/infrastructure/database/MongoConnection.js';
import { HealthService } from '../../src/modules/health/health.service.js';
import { createLogger } from '../../src/shared/logger/logger.js';
import { systemClock } from '../../src/shared/time/clock.js';

const uri = process.env.MONGODB_URI;

/** Runs only where a real MongoDB is available (the CI service container). */
describe.runIf(uri)('MongoConnection (real MongoDB)', () => {
  let connection: MongoConnection;

  beforeAll(async () => {
    await MongoConnection.resetInstance();
    connection = MongoConnection.getInstance({
      uri: uri ?? '',
      logger: createLogger({ level: 'silent', pretty: false }),
      autoIndex: true,
    });
    await connection.connect();
  });

  afterAll(async () => {
    await MongoConnection.resetInstance();
  });

  it('returns the same instance every time', () => {
    expect(
      MongoConnection.getInstance({
        uri: 'mongodb://ignored',
        logger: createLogger({ level: 'silent', pretty: false }),
        autoIndex: false,
      }),
    ).toBe(connection);
  });

  it('pings the server', async () => {
    expect(connection.isConnected()).toBe(true);
    await expect(connection.ping()).resolves.toBeGreaterThanOrEqual(0);
  });

  it('reports readiness through the health service', async () => {
    const report = await new HealthService(connection, systemClock).readiness();

    expect(report.status).toBe('ready');
    expect(report.checks.database.status).toBe('up');
  });
});
