import { Router } from 'express';
import { authenticate, type AccessTokenVerifier } from '../../middleware/authenticate.js';
import { requireCsrfHeader } from '../../middleware/requireCsrfHeader.js';
import type { AuthController } from './auth.controller.js';

export function authRoutes(controller: AuthController, verifier: AccessTokenVerifier): Router {
  const router = Router();
  router.post('/register', controller.register);
  router.post('/login', controller.login);
  router.post('/refresh', requireCsrfHeader, controller.refresh);
  router.post('/logout', requireCsrfHeader, controller.logout);
  router.post('/logout-all', authenticate(verifier), controller.logoutEverywhere);
  router.get('/me', authenticate(verifier), controller.me);
  return router;
}
