import type { AppDependencies } from './app.js';
import type { Env } from './config/env.js';
import { MongoConnection } from './infrastructure/database/MongoConnection.js';
import { HealthController } from './modules/health/health.controller.js';
import { HealthService } from './modules/health/health.service.js';
import { createLogger } from './shared/logger/logger.js';
import { systemClock } from './shared/time/clock.js';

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

  return {
    env,
    logger,
    database,
    corsOrigins: env.CORS_ORIGINS,
    controllers: {
      health: new HealthController(healthService),
    },
  };
}
