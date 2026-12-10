import { Router } from 'express';
import type { Guards } from '../../routes.js';
import type { BookingController } from './booking.controller.js';

/** `/bookings`: every route needs a signed-in user; ownership is checked by the service. */
export function bookingRoutes(controller: BookingController, guards: Guards): Router {
  const router = Router();
  router.use(guards.authenticate);
  router.post('/', controller.hold);
  router.get('/mine', controller.listMine);
  router.get('/:id', controller.get);
  router.post('/:id/confirm', controller.confirm);
  router.post('/:id/cancel', controller.cancel);
  return router;
}
