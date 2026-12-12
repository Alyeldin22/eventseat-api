/**
 * In-app notifications. The server stores a type and plain parameters, never
 * a sentence: the web app renders `notifications.<TYPE>` in the reader's
 * language with these parameters.
 */
export const NotificationType = {
  BOOKING_CONFIRMED: 'BOOKING_CONFIRMED',
  BOOKING_CANCELLED: 'BOOKING_CANCELLED',
  HOLD_EXPIRED: 'HOLD_EXPIRED',
  WAITLIST_OFFER: 'WAITLIST_OFFER',
  TICKET_CHECKED_IN: 'TICKET_CHECKED_IN',
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];
export const NOTIFICATION_TYPES: readonly NotificationType[] = Object.values(NotificationType);

export type NotificationData = Record<string, string | number | boolean | null>;

export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  data: NotificationData;
  readAt: Date | null;
  createdAt: Date;
}

export type NewNotification = Pick<Notification, 'userId' | 'type' | 'data' | 'createdAt'>;

export interface PublicNotification {
  id: string;
  type: NotificationType;
  data: NotificationData;
  readAt: string | null;
  createdAt: string;
}

export function toPublicNotification(notification: Notification): PublicNotification {
  return {
    id: notification.id,
    type: notification.type,
    data: notification.data,
    readAt: notification.readAt?.toISOString() ?? null,
    createdAt: notification.createdAt.toISOString(),
  };
}
