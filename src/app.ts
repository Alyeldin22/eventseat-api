import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import type { AccessTokenVerifier } from './middleware/authenticate.js';
import { CSRF_HEADER } from './middleware/requireCsrfHeader.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import { REQUEST_ID_HEADER, requestContext } from './middleware/requestContext.js';
import type { AuthRateLimiters } from './modules/auth/auth.routes.js';
import { apiRouter, type Controllers } from './routes.js';
import type { Logger } from './shared/logger/logger.js';

export const API_PREFIX = '/api/v1';

/** Everything the HTTP layer needs, already constructed by the container. */
export interface AppDependencies {
  logger: Logger;
  corsOrigins: readonly string[];
  controllers: Controllers;
  accessTokenVerifier: AccessTokenVerifier;
  authRateLimiters: AuthRateLimiters;
}

/**
 * Builds the Express application without starting it, so tests can drive it
 * with Supertest and fakes.
 */
export function createApp({
  logger,
  corsOrigins,
  controllers,
  accessTokenVerifier,
  authRateLimiters,
}: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestContext(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: [...corsOrigins],
      credentials: true,
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'Accept-Language',
        CSRF_HEADER,
        REQUEST_ID_HEADER,
      ],
      exposedHeaders: [REQUEST_ID_HEADER],
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.use(API_PREFIX, apiRouter(controllers, accessTokenVerifier, authRateLimiters));

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}
