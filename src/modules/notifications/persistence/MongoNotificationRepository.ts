import type { FilterQuery } from 'mongoose';
import { isValidObjectId } from '../../../infrastructure/database/mongoErrors.js';
import { type Page, type PageRequest, pageOffset } from '../../../shared/http/pagination.js';
import type { NotificationRepository } from '../notification.repository.js';
import type { NewNotification, Notification } from '../notification.types.js';
import { type NotificationDocument, NotificationModel } from './notification.model.js';

function toNotification(doc: NotificationDocument): Notification {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    type: doc.type,
    data: doc.data,
    readAt: doc.readAt ?? null,
    createdAt: doc.createdAt,
  };
}

export class MongoNotificationRepository implements NotificationRepository {
  async create(data: NewNotification): Promise<Notification> {
    const doc = await NotificationModel.create(data);
    return toNotification(doc.toObject<NotificationDocument>());
  }

  async listByUser(
    userId: string,
    page: PageRequest,
    unreadOnly: boolean,
  ): Promise<Page<Notification>> {
    if (!isValidObjectId(userId)) return { items: [], total: 0, ...page };
    const query: FilterQuery<NotificationDocument> = { userId };
    if (unreadOnly) query.readAt = null;
    const [docs, total] = await Promise.all([
      NotificationModel.find(query)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(page.limit)
        .lean<NotificationDocument[]>()
        .exec(),
      NotificationModel.countDocuments(query).exec(),
    ]);
    return { items: docs.map(toNotification), total, page: page.page, limit: page.limit };
  }

  async countUnread(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) return 0;
    return NotificationModel.countDocuments({ userId, readAt: null }).exec();
  }

  async markRead(id: string, userId: string, at: Date): Promise<Notification | null> {
    if (!isValidObjectId(id) || !isValidObjectId(userId)) return null;
    // Reading twice keeps the first read time.
    await NotificationModel.updateOne({ _id: id, userId, readAt: null }, { $set: { readAt: at } });
    const doc = await NotificationModel.findOne({ _id: id, userId })
      .lean<NotificationDocument>()
      .exec();
    return doc ? toNotification(doc) : null;
  }

  async markAllRead(userId: string, at: Date): Promise<number> {
    if (!isValidObjectId(userId)) return 0;
    const result = await NotificationModel.updateMany(
      { userId, readAt: null },
      { $set: { readAt: at } },
    ).exec();
    return result.modifiedCount;
  }
}
