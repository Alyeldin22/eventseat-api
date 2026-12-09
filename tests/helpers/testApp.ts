import type { Express } from 'express';
import { createApp } from '../../src/app.js';
import { authenticate } from '../../src/middleware/authenticate.js';
import { rateLimiter } from '../../src/middleware/rateLimit.js';
import { AuthController } from '../../src/modules/auth/auth.controller.js';
import { HealthController } from '../../src/modules/health/health.controller.js';
import { HealthService } from '../../src/modules/health/health.service.js';
import { UserController } from '../../src/modules/users/user.controller.js';
import { UserService } from '../../src/modules/users/user.service.js';
import { createLogger } from '../../src/shared/logger/logger.js';
import { type AuthFixture, buildAuthFixture } from './auth.js';
import { FakeDatabase, fixedClock } from './fakes.js';

export interface TestApp {
  app: Express;
  database: FakeDatabase;
  auth: AuthFixture;
}

export interface TestAppOptions {
  credentialRateLimit?: number;
}

/** Builds the real Express app wired with in-memory fakes. */
export function buildTestApp(options: TestAppOptions = {}): TestApp {
  const database = new FakeDatabase();
  const healthService = new HealthService(database, fixedClock(), 50);
  const auth = buildAuthFixture();
  const app = createApp({
    logger: createLogger({ level: 'silent', pretty: false }),
    corsOrigins: ['http://localhost:4200'],
    controllers: {
      health: new HealthController(healthService),
      auth: new AuthController(auth.service, {
        secure: false,
        sameSite: 'strict',
        path: '/api/v1/auth',
      }),
      users: new UserController(new UserService(auth.users)),
    },
    guards: {
      authenticate: authenticate(auth.accessTokens),
      credentialRateLimit: rateLimiter({
        windowMs: 60_000,
        limit: options.credentialRateLimit ?? 1_000,
      }),
    },
  });
  return { app, database, auth };
}
