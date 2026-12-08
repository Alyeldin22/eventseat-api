import { Router } from 'express';
import { authenticate, type AccessTokenVerifier } from '../../middleware/authenticate.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { requireCsrfHeader } from '../../middleware/requireCsrfHeader.js';
import type { SlidingWindowRateLimiter } from '../../shared/security/rateLimiter.js';
import type { AuthController } from './auth.controller.js';

/** Brute-force protection for the credential endpoints. */
export interface AuthRateLimiters {
  login: SlidingWindowRateLimiter;
  register: SlidingWindowRateLimiter;
}

export function authRoutes(
  controller: AuthController,
  verifier: AccessTokenVerifier,
  limiters: AuthRateLimiters,
): Router {
  const router = Router();
  router.post('/register', rateLimit(limiters.register, 'register'), controller.register);
  router.post('/login', rateLimit(limiters.login, 'login'), controller.login);
  router.post('/refresh', requireCsrfHeader, controller.refresh);
  router.post('/logout', requireCsrfHeader, controller.logout);
  router.post('/logout-all', authenticate(verifier), controller.logoutEverywhere);
  router.get('/me', authenticate(verifier), controller.me);
  return router;
}
