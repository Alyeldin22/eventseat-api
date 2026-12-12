import type { RequestHandler } from 'express';
import { AppError } from '../../shared/errors/index.js';
import { sendSuccess } from '../../shared/http/apiResponse.js';
import { toPaginationMeta } from '../../shared/http/pagination.js';
import { parseOrThrow } from '../../shared/http/validate.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { listNotificationsQuerySchema } from './notification.schemas.js';
import type { NotificationService } from './notification.service.js';

function requireAuth(auth: AuthPrincipal | undefined): AuthPrincipal {
  if (!auth) throw AppError.unauthorized();
  return auth;
}

export class NotificationController {
  constructor(private readonly notifications: NotificationService) {}

  /** The feed; `meta.unread` drives the badge in the header. */
  list: RequestHandler = async (req, res) => {
    const query = parseOrThrow(listNotificationsQuerySchema, req.query);
    const { page, unread } = await this.notifications.list(requireAuth(res.locals.auth), query);
    res.setHeader('Cache-Control', 'no-store');
    sendSuccess(res, page.items, { meta: { pagination: toPaginationMeta(page), unread } });
  };

  markRead: RequestHandler<{ id: string }> = async (req, res) => {
    sendSuccess(
      res,
      await this.notifications.markRead(requireAuth(res.locals.auth), req.params.id),
    );
  };

  markAllRead: RequestHandler = async (_req, res) => {
    sendSuccess(res, await this.notifications.markAllRead(requireAuth(res.locals.auth)));
  };
}
