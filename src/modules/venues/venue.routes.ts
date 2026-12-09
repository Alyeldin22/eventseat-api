import { Router } from 'express';
import { requireRole } from '../../middleware/requireRole.js';
import type { Guards } from '../../routes.js';
import { Role } from '../users/user.types.js';
import type { VenueController } from './venue.controller.js';

export function venueRoutes(controller: VenueController, guards: Guards): Router {
  const router = Router();
  const organizer = [guards.authenticate, requireRole(Role.ORGANIZER, Role.ADMIN)];

  router.get('/', guards.optionalAuthenticate, controller.list);
  router.post('/', ...organizer, controller.create);
  router.post('/preview', ...organizer, controller.preview);
  router.get('/:id', controller.get);
  router.delete('/:id', ...organizer, controller.remove);
  return router;
}
