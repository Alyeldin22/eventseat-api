import type { AppDependencies } from './app.js';
import type { Env } from './config/env.js';
import { MongoConnection } from './infrastructure/database/MongoConnection.js';
import { LruCache } from './algorithms/lruCache.js';
import { authenticate, optionalAuthenticate } from './middleware/authenticate.js';
import { rateLimiter } from './middleware/rateLimit.js';
import { AuthController } from './modules/auth/auth.controller.js';
import { AuthService } from './modules/auth/auth.service.js';
import { MongoRefreshTokenRepository } from './modules/auth/persistence/MongoRefreshTokenRepository.js';
import { AccessTokenService } from './modules/auth/security/AccessTokenService.js';
import { ScryptPasswordHasher } from './modules/auth/security/PasswordHasher.js';
import { EventController } from './modules/events/event.controller.js';
import { EventService } from './modules/events/event.service.js';
import type { EventDetails } from './modules/events/event.types.js';
import { MongoEventRepository } from './modules/events/persistence/MongoEventRepository.js';
import { HealthController } from './modules/health/health.controller.js';
import { HealthService } from './modules/health/health.service.js';
import { MongoUserRepository } from './modules/users/persistence/MongoUserRepository.js';
import { UserController } from './modules/users/user.controller.js';
import { UserService } from './modules/users/user.service.js';
import { SeatLayoutFactory } from './modules/venues/layouts/SeatLayoutFactory.js';
import { MongoVenueRepository } from './modules/venues/persistence/MongoVenueRepository.js';
import { VenueController } from './modules/venues/venue.controller.js';
import { VenueService } from './modules/venues/venue.service.js';
import { createLogger } from './shared/logger/logger.js';
import { systemClock } from './shared/time/clock.js';

const DAY_MS = 24 * 60 * 60 * 1_000;
const FIFTEEN_MINUTES_MS = 15 * 60 * 1_000;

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

  const healthService = new HealthService(database, systemClock);

  const userRepository = new MongoUserRepository();
  const accessTokens = new AccessTokenService({
    secret: env.JWT_ACCESS_SECRET,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
  });
  const authService = new AuthService(
    userRepository,
    new MongoRefreshTokenRepository(),
    new ScryptPasswordHasher(),
    accessTokens,
    systemClock,
    { refreshTokenTtlMs: env.REFRESH_TOKEN_TTL_DAYS * DAY_MS },
  );

  const venueRepository = new MongoVenueRepository();
  const eventRepository = new MongoEventRepository();
  const venueService = new VenueService(venueRepository, new SeatLayoutFactory(), eventRepository);
  const eventDetailsCache = new LruCache<string, EventDetails>({
    capacity: env.EVENT_CACHE_SIZE,
    ttlMs: env.EVENT_CACHE_TTL_SECONDS * 1_000,
  });
  const eventService = new EventService(
    eventRepository,
    venueRepository,
    systemClock,
    eventDetailsCache,
  );

  return {
    env,
    logger,
    database,
    corsOrigins: env.CORS_ORIGINS,
    controllers: {
      health: new HealthController(healthService),
      auth: new AuthController(authService, {
        secure: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
        sameSite: env.COOKIE_SAME_SITE,
        path: '/api/v1/auth',
      }),
      users: new UserController(new UserService(userRepository)),
      venues: new VenueController(venueService),
      events: new EventController(eventService),
    },
    guards: {
      authenticate: authenticate(accessTokens),
      optionalAuthenticate: optionalAuthenticate(accessTokens),
      credentialRateLimit: rateLimiter({
        windowMs: FIFTEEN_MINUTES_MS,
        limit: env.AUTH_RATE_LIMIT_PER_15_MIN,
      }),
    },
  };
}
