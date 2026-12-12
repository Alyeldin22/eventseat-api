import type { Server } from 'node:http';
import { createApp } from './app.js';
import { loadEnv } from './config/env.js';
import { loadDotEnv } from './config/loadDotEnv.js';
import { createContainer, type Container } from './container.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

function registerShutdown(server: Server, container: Container): void {
  const { logger, database, jobs, realtime } = container;
  let shuttingDown = false;

  const shutdown = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down gracefully');

    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS).unref();

    // Closing the socket server also ends its connections, which lets server.close finish.
    void realtime.close();
    server.close(() => {
      jobs.holdExpiry
        .stop()
        .then(() => database.disconnect())
        .then(() => process.exit(0))
        .catch((error: unknown) => {
          logger.error({ err: error }, 'Error while closing MongoDB');
          process.exit(1);
        });
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'Unhandled promise rejection');
    shutdown('SIGTERM');
  });
}

async function bootstrap(): Promise<void> {
  loadDotEnv();
  const env = loadEnv();
  const container = createContainer(env);

  await container.database.connect();
  container.jobs.holdExpiry.start();

  const app = createApp(container);
  const server = app.listen(env.PORT);
  container.realtime.attach(server);
  server.on('listening', () => {
    container.logger.info({ port: env.PORT, env: env.NODE_ENV }, 'EventSeat API listening');
  });
  server.on('error', (error) => {
    container.logger.fatal({ err: error }, 'HTTP server error');
    process.exit(1);
  });

  registerShutdown(server, container);
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
