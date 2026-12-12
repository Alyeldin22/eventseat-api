import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoNotificationRepository } from '../../src/modules/notifications/persistence/MongoNotificationRepository.js';
import { NotificationModel } from '../../src/modules/notifications/persistence/notification.model.js';

const uri = process.env.MONGODB_URI;
const oid = () => new mongoose.Types.ObjectId().toHexString();

describe.runIf(uri)('notification repository (real MongoDB)', () => {
  const repo = new MongoNotificationRepository();
  const t0 = new Date('2026-12-12T10:00:00.000Z');
  const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
  let userId: string;

  beforeAll(async () => {
    await mongoose.connect(uri ?? '', { dbName: 'eventseat-notifications-test', autoIndex: true });
    await NotificationModel.init();
  });

  beforeEach(async () => {
    userId = oid();
    await NotificationModel.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it('stores parameters as given and lists newest first', async () => {
    await repo.create({ userId, type: 'BOOKING_CONFIRMED', data: { seats: 2 }, createdAt: at(0) });
    await repo.create({ userId, type: 'HOLD_EXPIRED', data: {}, createdAt: at(5) });
    await repo.create({ userId: oid(), type: 'HOLD_EXPIRED', data: {}, createdAt: at(9) });

    const page = await repo.listByUser(userId, { page: 1, limit: 10 }, false);
    expect(page.total).toBe(2);
    expect(page.items.map((n) => n.type)).toEqual(['HOLD_EXPIRED', 'BOOKING_CONFIRMED']);
    expect(page.items[1]).toMatchObject({ data: { seats: 2 }, readAt: null, userId });
    expect(page.items[0]!.data).toEqual({});
  });

  it('marks read for the owner only and keeps the first read time', async () => {
    const n = await repo.create({ userId, type: 'HOLD_EXPIRED', data: {}, createdAt: at(0) });
    expect(await repo.markRead(n.id, oid(), at(1))).toBeNull();
    expect((await repo.markRead(n.id, userId, at(2)))?.readAt).toEqual(at(2));
    expect((await repo.markRead(n.id, userId, at(3)))?.readAt).toEqual(at(2));
    expect(await repo.markRead('bad-id', userId, at(3))).toBeNull();
  });

  it('counts and clears unread notifications', async () => {
    for (let i = 0; i < 3; i += 1) {
      await repo.create({ userId, type: 'HOLD_EXPIRED', data: {}, createdAt: at(i) });
    }
    expect(await repo.countUnread(userId)).toBe(3);
    expect(await repo.markAllRead(userId, at(10))).toBe(3);
    expect(await repo.countUnread(userId)).toBe(0);
    expect((await repo.listByUser(userId, { page: 1, limit: 10 }, true)).total).toBe(0);
  });
});
