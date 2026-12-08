import { Router } from 'express';
import type { AccessTokenVerifier } from './middleware/authenticate.js';
import type { AuthController } from './modules/auth/auth.controller.js';
import { authRoutes, type AuthRateLimiters } from './modules/auth/auth.routes.js';
import type { HealthController } from './modules/health/health.controller.js';
import { healthRoutes } from './modules/health/health.routes.js';
import type { UserController } from './modules/users/user.controller.js';
import { userRoutes } from './modules/users/user.routes.js';

export interface Controllers {
  health: HealthController;
  auth: AuthController;
  users: UserController;
}

/** Versioned API router. Each feature module contributes its own sub-router. */
export function apiRouter(
  controllers: Controllers,
  verifier: AccessTokenVerifier,
  authRateLimiters: AuthRateLimiters,
): Router {
  const router = Router();
  router.use('/health', healthRoutes(controllers.health));
  router.use('/auth', authRoutes(controllers.auth, verifier, authRateLimiters));
  router.use('/users', userRoutes(controllers.users, verifier));
  return router;
}
