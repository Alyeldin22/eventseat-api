import { beforeEach, describe, expect, it } from 'vitest';
import { NotificationService } from '../../../../src/modules/notifications/notification.service.js';
import { attendee } from '../../../helpers/catalog.js';
import { MutableClock } from '../../../helpers/fakes.js';
import {
  InMemoryNotificationRepository,
  RecordingBroadcaster,
} from '../../../helpers/notificationFakes.js';

const other = { userId: '0000000000000000000000c3', role: 'ATTENDEE' as const };

describe('NotificationService', () => {
  let repo: InMemoryNotificationRepository;
  let realtime: RecordingBroadcaster;
  let clock: MutableClock;
  let service: NotificationService;

  beforeEach(() => {
    repo = new InMemoryNotificationRepository();
    realtime = new RecordingBroadcaster();
    clock = new MutableClock();
    service = new NotificationService(repo, realtime, clock);
  });

  it('stores a notification and pushes it to the user’s room', async () => {
    const created = await service.notify(attendee.userId, 'HOLD_EXPIRED', { eventTitle: 'Gig' });

    expect(created).toMatchObject({
      type: 'HOLD_EXPIRED',
      data: { eventTitle: 'Gig' },
      readAt: null,
    });
    expect(realtime.sent).toEqual([
      { to: `user:${attendee.userId}`, message: 'notification:new', payload: created },
    ]);
    expect(repo.notifications.size).toBe(1);
  });

  it('lists the feed newest first with the unread count', async () => {
    await service.notify(attendee.userId, 'BOOKING_CONFIRMED', { seats: 1 });
    const second = await service.notify(attendee.userId, 'TICKET_CHECKED_IN', { row: 'A' });
    await service.notify(other.userId, 'HOLD_EXPIRED', {});

    const feed = await service.list(attendee, { page: 1, limit: 10, unread: false });
    expect(feed.unread).toBe(2);
    expect(feed.page.total).toBe(2);
    expect(feed.page.items.map((n) => n.type)).toEqual(['TICKET_CHECKED_IN', 'BOOKING_CONFIRMED']);

    await service.markRead(attendee, second.id);
    const unread = await service.list(attendee, { page: 1, limit: 10, unread: true });
    expect(unread.unread).toBe(1);
    expect(unread.page.items.map((n) => n.type)).toEqual(['BOOKING_CONFIRMED']);
  });

  it('marks read once, keeping the first read time, and only for the owner', async () => {
    const n = await service.notify(attendee.userId, 'HOLD_EXPIRED', {});
    const first = await service.markRead(attendee, n.id);
    clock.advance(60_000);
    const again = await service.markRead(attendee, n.id);
    expect(again.readAt).toBe(first.readAt);
    expect(first.readAt).not.toBeNull();

    await expect(service.markRead(other, n.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('marks everything read', async () => {
    await service.notify(attendee.userId, 'HOLD_EXPIRED', {});
    await service.notify(attendee.userId, 'HOLD_EXPIRED', {});
    await service.notify(other.userId, 'HOLD_EXPIRED', {});
    await expect(service.markAllRead(attendee)).resolves.toEqual({ updated: 2 });
    await expect(service.markAllRead(attendee)).resolves.toEqual({ updated: 0 });
    expect(await repo.countUnread(other.userId)).toBe(1);
  });
});
