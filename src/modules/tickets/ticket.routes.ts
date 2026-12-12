import { Router } from 'express';
import { requireRole } from '../../middleware/requireRole.js';
import type { Guards } from '../../routes.js';
import { Role } from '../users/user.types.js';
import type { CheckInController, TicketController } from './ticket.controller.js';

/** `/tickets`: the signed-in holder's tickets; ownership is checked by the service. */
export function ticketRoutes(controller: TicketController, guards: Guards): Router {
  const router = Router();
  router.use(guards.authenticate);
  router.get('/mine', controller.listMine);
  router.get('/:id', controller.get);
  return router;
}

/** Mounted at `/events/:id/check-in`; organizers of the event and admins only. */
export function checkInRoutes(controller: CheckInController, guards: Guards): Router {
  const router = Router({ mergeParams: true });
  router.use(guards.authenticate, requireRole(Role.ORGANIZER, Role.ADMIN));
  router.get('/', controller.summary);
  router.post('/', controller.checkIn);
  return router;
}
