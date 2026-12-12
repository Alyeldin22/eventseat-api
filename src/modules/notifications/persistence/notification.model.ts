import { model, Schema, type Types } from 'mongoose';
import {
  NOTIFICATION_TYPES,
  type NotificationData,
  type NotificationType,
} from '../notification.types.js';

/** Notifications are a feed, not a record: MongoDB drops them after 90 days. */
const RETENTION_SECONDS = 90 * 24 * 60 * 60;

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, required: true, enum: NOTIFICATION_TYPES },
    data: { type: Schema.Types.Mixed, required: true, default: {} },
    readAt: { type: Date, default: null },
    createdAt: { type: Date, required: true },
  },
  { versionKey: false, minimize: false },
);

// The feed, newest first, and the unread badge.
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, readAt: 1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

export interface NotificationDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  type: NotificationType;
  data: NotificationData;
  readAt: Date | null;
  createdAt: Date;
}

export const NotificationModel = model('Notification', notificationSchema);
