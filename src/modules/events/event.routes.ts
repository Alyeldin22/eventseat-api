import { Router } from 'express';
import { requireRole } from '../../middleware/requireRole.js';
import type { Guards } from '../../routes.js';
import { Role } from '../users/user.types.js';
import type { EventController } from './event.controller.js';

export function eventRoutes(controller: EventController, guards: Guards): Router {
  const router = Router();
  const organizer = [guards.authenticate, requireRole(Role.ORGANIZER, Role.ADMIN)];

  router.get('/', controller.list);
  router.get('/mine', ...organizer, controller.listMine);
  router.post('/', ...organizer, controller.create);
  router.get('/:id', guards.optionalAuthenticate, controller.get);
  router.patch('/:id', ...organizer, controller.update);
  router.post('/:id/publish', ...organizer, controller.publish);
  router.post('/:id/cancel', ...organizer, controller.cancel);
  router.delete('/:id', ...organizer, controller.remove);
  return router;
}
