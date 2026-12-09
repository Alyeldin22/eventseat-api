import { type RequestHandler, Router } from 'express';
import type { AuthController } from './modules/auth/auth.controller.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import type { HealthController } from './modules/health/health.controller.js';
import { healthRoutes } from './modules/health/health.routes.js';
import type { UserController } from './modules/users/user.controller.js';
import { userRoutes } from './modules/users/user.routes.js';

export interface Controllers {
  health: HealthController;
  auth: AuthController;
  users: UserController;
}

export interface Guards {
  /** Verifies the bearer access token. */
  authenticate: RequestHandler;
  /** Brute-force protection for login / register. */
  credentialRateLimit: RequestHandler;
}

/** Versioned API router. Each feature module contributes its own sub-router. */
export function apiRouter(controllers: Controllers, guards: Guards): Router {
  const router = Router();
  router.use('/health', healthRoutes(controllers.health));
  router.use('/auth', authRoutes(controllers.auth, guards));
  router.use('/users', userRoutes(controllers.users, guards.authenticate));
  return router;
}
