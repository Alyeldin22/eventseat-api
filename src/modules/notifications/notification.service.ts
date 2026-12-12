import { AppError } from '../../shared/errors/index.js';
import { mapPage, type Page } from '../../shared/http/pagination.js';
import type { Clock } from '../../shared/time/clock.js';
import type { RealtimeBroadcaster } from '../../realtime/RealtimeBroadcaster.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { NotificationRepository } from './notification.repository.js';
import type { ListNotificationsQuery } from './notification.schemas.js';
import {
  type NotificationData,
  type NotificationType,
  type PublicNotification,
  toPublicNotification,
} from './notification.types.js';

export interface NotificationFeed {
  page: Page<PublicNotification>;
  unread: number;
}

/**
 * Stores a notification and pushes it to the user's open tabs at once. The
 * stored copy is the source of truth: a user who was offline sees it in the
 * feed later, and a missed push costs nothing.
 */
export class NotificationService {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly realtime: RealtimeBroadcaster,
    private readonly clock: Clock,
  ) {}

  async notify(
    userId: string,
    type: NotificationType,
    data: NotificationData,
  ): Promise<PublicNotification> {
    const created = await this.notifications.create({
      userId,
      type,
      data,
      createdAt: this.clock.now(),
    });
    const notification = toPublicNotification(created);
    this.realtime.toUser(userId, 'notification:new', notification);
    return notification;
  }

  async list(actor: AuthPrincipal, query: ListNotificationsQuery): Promise<NotificationFeed> {
    const [page, unread] = await Promise.all([
      this.notifications.listByUser(actor.userId, query, query.unread),
      this.notifications.countUnread(actor.userId),
    ]);
    return { page: mapPage(page, toPublicNotification), unread };
  }

  async markRead(actor: AuthPrincipal, id: string): Promise<PublicNotification> {
    const updated = await this.notifications.markRead(id, actor.userId, this.clock.now());
    if (!updated) throw AppError.notFound('Notification', id);
    return toPublicNotification(updated);
  }

  async markAllRead(actor: AuthPrincipal): Promise<{ updated: number }> {
    return { updated: await this.notifications.markAllRead(actor.userId, this.clock.now()) };
  }
}
