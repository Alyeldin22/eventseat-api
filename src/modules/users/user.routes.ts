import { type RequestHandler, Router } from 'express';
import { requireRole } from '../../middleware/requireRole.js';
import { Role } from './user.types.js';
import type { UserController } from './user.controller.js';

export function userRoutes(controller: UserController, authenticate: RequestHandler): Router {
  const router = Router();
  router.patch('/:id/role', authenticate, requireRole(Role.ADMIN), controller.changeRole);
  return router;
}
