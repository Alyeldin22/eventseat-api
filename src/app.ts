import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { docsRoutes, DOCS_PATH } from './docs/docs.routes.js';
import { buildOpenApiDocument } from './docs/openapi.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import { REQUEST_ID_HEADER, requestContext } from './middleware/requestContext.js';
import { apiRouter, type Controllers, type Guards } from './routes.js';
import type { Logger } from './shared/logger/logger.js';

export const API_PREFIX = '/api/v1';
export const API_VERSION = '1.0.0';

/** Everything the HTTP layer needs, already constructed by the container. */
export interface AppDependencies {
  logger: Logger;
  corsOrigins: readonly string[];
  controllers: Controllers;
  guards: Guards;
}

/**
 * Builds the Express application without starting it, so tests can drive it
 * with Supertest and fakes.
 */
export function createApp({ logger, corsOrigins, controllers, guards }: AppDependencies): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(requestContext(logger));
  app.use(helmet());
  app.use(
    cors({
      origin: [...corsOrigins],
      credentials: true,
      exposedHeaders: [REQUEST_ID_HEADER],
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.use(API_PREFIX, apiRouter(controllers, guards));
  app.use(
    DOCS_PATH,
    docsRoutes(buildOpenApiDocument({ basePath: API_PREFIX, version: API_VERSION })),
  );

  app.use(notFoundHandler);
  app.use(errorHandler(logger));

  return app;
}
