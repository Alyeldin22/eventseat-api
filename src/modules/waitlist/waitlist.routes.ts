import { Router } from 'express';
import { requireRole } from '../../middleware/requireRole.js';
import type { Guards } from '../../routes.js';
import { Role } from '../users/user.types.js';
import type { WaitlistController } from './waitlist.controller.js';

/** Mounted at `/events/:id/waitlist`; `mergeParams` exposes the event id. */
export function waitlistRoutes(controller: WaitlistController, guards: Guards): Router {
  const router = Router({ mergeParams: true });
  const organizer = requireRole(Role.ORGANIZER, Role.ADMIN);
  router.use(guards.authenticate);
  router.post('/', controller.join);
  router.get('/me', controller.mine);
  router.delete('/me', controller.leave);
  router.get('/', organizer, controller.queue);
  router.post('/promote', organizer, controller.promote);
  return router;
}
