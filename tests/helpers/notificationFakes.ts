import type { NotificationRepository } from '../../src/modules/notifications/notification.repository.js';
import type {
  NewNotification,
  Notification,
} from '../../src/modules/notifications/notification.types.js';
import type { RealtimeBroadcaster } from '../../src/realtime/RealtimeBroadcaster.js';
import { type Page, type PageRequest, pageOffset } from '../../src/shared/http/pagination.js';

export class InMemoryNotificationRepository implements NotificationRepository {
  readonly notifications = new Map<string, Notification>();
  private sequence = 0;

  create(data: NewNotification): Promise<Notification> {
    this.sequence += 1;
    const notification: Notification = {
      ...structuredClone(data),
      // Equal timestamps still sort by insertion, like ObjectIds.
      createdAt: new Date(data.createdAt.getTime() + this.sequence),
      id: 'n' + this.sequence.toString(16).padStart(23, '0'),
      readAt: null,
    };
    this.notifications.set(notification.id, notification);
    return Promise.resolve(structuredClone(notification));
  }

  listByUser(userId: string, page: PageRequest, unreadOnly: boolean): Promise<Page<Notification>> {
    const items = [...this.notifications.values()]
      .filter((n) => n.userId === userId && (!unreadOnly || n.readAt === null))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const start = pageOffset(page);
    return Promise.resolve({
      items: items.slice(start, start + page.limit).map((n) => structuredClone(n)),
      total: items.length,
      ...page,
    });
  }

  countUnread(userId: string): Promise<number> {
    return Promise.resolve(
      [...this.notifications.values()].filter((n) => n.userId === userId && n.readAt === null)
        .length,
    );
  }

  markRead(id: string, userId: string, at: Date): Promise<Notification | null> {
    const notification = this.notifications.get(id);
    if (!notification || notification.userId !== userId) return Promise.resolve(null);
    if (notification.readAt === null) notification.readAt = at;
    return Promise.resolve(structuredClone(notification));
  }

  markAllRead(userId: string, at: Date): Promise<number> {
    let changed = 0;
    for (const n of this.notifications.values()) {
      if (n.userId === userId && n.readAt === null) {
        n.readAt = at;
        changed += 1;
      }
    }
    return Promise.resolve(changed);
  }
}

/** Records every real-time message instead of sending it. */
export class RecordingBroadcaster implements RealtimeBroadcaster {
  readonly sent: { to: string; message: string; payload: unknown }[] = [];

  toEvent: RealtimeBroadcaster['toEvent'] = (eventId, message, payload) => {
    this.sent.push({ to: `event:${eventId}`, message, payload });
  };

  toUser: RealtimeBroadcaster['toUser'] = (userId, message, payload) => {
    this.sent.push({ to: `user:${userId}`, message, payload });
  };
}
