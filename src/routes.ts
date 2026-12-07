import { Router } from 'express';
import type { HealthController } from './modules/health/health.controller.js';
import { healthRoutes } from './modules/health/health.routes.js';

export interface Controllers {
  health: HealthController;
}

/** Versioned API router. Each feature module contributes its own sub-router. */
export function apiRouter(controllers: Controllers): Router {
  const router = Router();
  router.use('/health', healthRoutes(controllers.health));
  return router;
}
