import { Router } from 'express';
import { authenticate, type AccessTokenVerifier } from '../../middleware/authenticate.js';
import { requireRole } from '../../middleware/requireRole.js';
import type { UserController } from './user.controller.js';

/** User administration. Every route is ADMIN-only. */
export function userRoutes(controller: UserController, verifier: AccessTokenVerifier): Router {
  const router = Router();
  router.use(authenticate(verifier), requireRole('ADMIN'));
  router.get('/:id', controller.getById);
  router.patch('/:id/role', controller.changeRole);
  return router;
}
