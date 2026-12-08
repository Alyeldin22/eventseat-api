import type { Express } from 'express';
import { API_PREFIX, createApp } from '../../src/app.js';
import { AuthController } from '../../src/modules/auth/auth.controller.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import { HealthController } from '../../src/modules/health/health.controller.js';
import { HealthService } from '../../src/modules/health/health.service.js';
import { UserController } from '../../src/modules/users/user.controller.js';
import { UserService } from '../../src/modules/users/user.service.js';
import { createLogger } from '../../src/shared/logger/logger.js';
import { JwtService } from '../../src/shared/security/jwt.js';
import { SlidingWindowRateLimiter } from '../../src/shared/security/rateLimiter.js';
import { FakeDatabase, MutableClock, fixedClock } from './fakes.js';
import {
  FakePasswordHasher,
  InMemoryRefreshTokenRepository,
  InMemoryUserRepository,
} from './inMemoryRepositories.js';

export const TEST_REFRESH_COOKIE = 'es_refresh';

export interface TestApp {
  app: Express;
  database: FakeDatabase;
  users: InMemoryUserRepository;
  refreshTokens: InMemoryRefreshTokenRepository;
  clock: MutableClock;
}

/** Builds the real Express app wired with in-memory fakes. */
export function buildTestApp(options: { loginLimit?: number } = {}): TestApp {
  const database = new FakeDatabase();
  const users = new InMemoryUserRepository();
  const refreshTokens = new InMemoryRefreshTokenRepository();
  const clock = new MutableClock();

  const healthService = new HealthService(database, fixedClock(), 50);
  const jwt = new JwtService(
    {
      secret: 'test-secret-that-is-at-least-32-characters',
      issuer: 'eventseat-api',
      audience: 'eventseat-web',
    },
    clock,
  );
  const authService = new AuthService(users, refreshTokens, new FakePasswordHasher(), jwt, clock, {
    accessTokenTtlSeconds: 900,
    refreshTokenTtlDays: 7,
  });

  const app = createApp({
    logger: createLogger({ level: 'silent', pretty: false }),
    corsOrigins: ['http://localhost:4200'],
    accessTokenVerifier: authService,
    authRateLimiters: {
      login: new SlidingWindowRateLimiter(options.loginLimit ?? 1_000, 60_000, clock),
      register: new SlidingWindowRateLimiter(1_000, 60_000, clock),
    },
    controllers: {
      health: new HealthController(healthService),
      auth: new AuthController(authService, {
        name: TEST_REFRESH_COOKIE,
        secure: false,
        sameSite: 'strict',
        path: `${API_PREFIX}/auth`,
      }),
      users: new UserController(new UserService(users)),
    },
  });
  return { app, database, users, refreshTokens, clock };
}
