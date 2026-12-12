import type { Page, PageRequest } from '../../shared/http/pagination.js';
import type { NewNotification, Notification } from './notification.types.js';

export interface NotificationRepository {
  create(data: NewNotification): Promise<Notification>;
  /** Newest first. */
  listByUser(userId: string, page: PageRequest, unreadOnly: boolean): Promise<Page<Notification>>;
  countUnread(userId: string): Promise<number>;
  /** Marks one of the user's notifications read; null if it is not theirs (or gone). */
  markRead(id: string, userId: string, at: Date): Promise<Notification | null>;
  /** Returns how many changed. */
  markAllRead(userId: string, at: Date): Promise<number>;
}
