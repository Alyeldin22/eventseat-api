import { API_PREFIX, type AppDependencies } from './app.js';
import type { Env } from './config/env.js';
import { MongoConnection } from './infrastructure/database/MongoConnection.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthService } from './modules/auth/auth.service.js';
import { MongoRefreshTokenRepository } from './modules/auth/refreshToken.repository.js';
import { HealthController } from './modules/health/health.controller.js';
import { HealthService } from './modules/health/health.service.js';
import { UserController } from './modules/users/user.controller.js';
import { MongoUserRepository } from './modules/users/user.repository.js';
import { UserService } from './modules/users/user.service.js';
import { createLogger } from './shared/logger/logger.js';
import { JwtService } from './shared/security/jwt.js';
import { SlidingWindowRateLimiter } from './shared/security/rateLimiter.js';
import { ScryptPasswordHasher } from './shared/security/passwordHasher.js';
import { systemClock } from './shared/time/clock.js';

export const REFRESH_COOKIE_NAME = 'es_refresh';
const MINUTE_MS = 60_000;

export interface Container extends AppDependencies {
  env: Env;
  database: MongoConnection;
}

/**
 * Composition root: the only place that knows concrete implementations.
 * Everything else receives its collaborators through constructors.
 */
export function createContainer(env: Env): Container {
  const logger = createLogger({
    level: env.LOG_LEVEL,
    pretty: env.NODE_ENV === 'development',
  });

  const database = MongoConnection.getInstance({
    uri: env.MONGODB_URI,
    logger,
    autoIndex: env.NODE_ENV !== 'production',
  });

  // Repositories (the only classes that touch Mongoose models)
  const userRepository = new MongoUserRepository();
  const refreshTokenRepository = new MongoRefreshTokenRepository();

  // Services
  const healthService = new HealthService(database, systemClock);
  const jwt = new JwtService(
    { secret: env.JWT_ACCESS_SECRET, issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE },
    systemClock,
  );
  const authService = new AuthService(
    userRepository,
    refreshTokenRepository,
    new ScryptPasswordHasher(),
    jwt,
    systemClock,
    {
      accessTokenTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    },
  );
  const userService = new UserService(userRepository);

  return {
    env,
    logger,
    database,
    corsOrigins: env.CORS_ORIGINS,
    accessTokenVerifier: authService,
    authRateLimiters: {
      login: new SlidingWindowRateLimiter(10, 15 * MINUTE_MS, systemClock),
      register: new SlidingWindowRateLimiter(5, 60 * MINUTE_MS, systemClock),
    },
    controllers: {
      health: new HealthController(healthService),
      auth: new AuthController(authService, {
        name: REFRESH_COOKIE_NAME,
        secure: env.COOKIE_SECURE,
        sameSite: env.COOKIE_SAME_SITE,
        path: `${API_PREFIX}/auth`,
      }),
      users: new UserController(userService),
    },
  };
}
