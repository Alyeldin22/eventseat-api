import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { HealthController } from '../../src/modules/health/health.controller.js';
import { HealthService } from '../../src/modules/health/health.service.js';
import { createLogger } from '../../src/shared/logger/logger.js';
import { FakeDatabase, fixedClock } from './fakes.js';

export interface TestApp {
  app: Express;
  database: FakeDatabase;
}

/** Builds the real Express app wired with in-memory fakes. */
export function buildTestApp(): TestApp {
  const database = new FakeDatabase();
  const healthService = new HealthService(database, fixedClock(), 50);
  const app = createApp({
    logger: createLogger({ level: 'silent', pretty: false }),
    corsOrigins: ['http://localhost:4200'],
    controllers: { health: new HealthController(healthService) },
  });
  return { app, database };
}
