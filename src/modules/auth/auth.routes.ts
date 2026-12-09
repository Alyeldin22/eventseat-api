import { type RequestHandler, Router } from 'express';
import type { AuthController } from './auth.controller.js';

export interface AuthRouteGuards {
  authenticate: RequestHandler;
  credentialRateLimit: RequestHandler;
}

export function authRoutes(controller: AuthController, guards: AuthRouteGuards): Router {
  const router = Router();
  router.post('/register', guards.credentialRateLimit, controller.register);
  router.post('/login', guards.credentialRateLimit, controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', controller.logout);
  router.get('/me', guards.authenticate, controller.me);
  return router;
}
