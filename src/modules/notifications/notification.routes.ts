import { Router } from 'express';
import type { Guards } from '../../routes.js';
import type { NotificationController } from './notification.controller.js';

/** `/notifications`: the signed-in user's own feed. */
export function notificationRoutes(controller: NotificationController, guards: Guards): Router {
  const router = Router();
  router.use(guards.authenticate);
  router.get('/', controller.list);
  router.post('/read-all', controller.markAllRead);
  router.post('/:id/read', controller.markRead);
  return router;
}
