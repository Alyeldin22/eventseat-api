import { beforeEach, describe, expect, it } from 'vitest';
import { NotificationService } from '../../../../src/modules/notifications/notification.service.js';
import {
  type NotifiableEvents,
  NotificationDispatcher,
} from '../../../../src/modules/notifications/NotificationDispatcher.js';
import { CheckInService } from '../../../../src/modules/tickets/checkIn.service.js';
import { DomainEventBus } from '../../../../src/shared/events/DomainEventBus.js';
import { attendee, organizer } from '../../../helpers/catalog.js';
import {
  InMemoryNotificationRepository,
  RecordingBroadcaster,
} from '../../../helpers/notificationFakes.js';
import { buildTicketing, type Ticketing } from '../../../helpers/ticketing.js';

const MINUTE = 60_000;

describe('NotificationDispatcher', () => {
  let t: Ticketing;
  let repo: InMemoryNotificationRepository;

  const feed = async () =>
    (await repo.listByUser(attendee.userId, { page: 1, limit: 50 }, false)).items
      .reverse()
      .map((n) => ({ type: n.type, data: n.data }));

  beforeEach(async () => {
    t = await buildTicketing();
    repo = new InMemoryNotificationRepository();
    const service = new NotificationService(repo, new RecordingBroadcaster(), t.catalog.clock);
    new NotificationDispatcher(service).subscribe(t.bus);
  });

  it('announces confirmations and cancellations of confirmed bookings', async () => {
    const bookingId = await t.buy(attendee, ['ORC-A-1', 'ORC-A-2']);
    await t.bookingService.cancel(attendee, bookingId);

    expect(await feed()).toEqual([
      {
        type: 'BOOKING_CONFIRMED',
        data: { bookingId, eventId: t.event.id, eventTitle: 'Cairo Jazz Night', seats: 2 },
      },
      {
        type: 'BOOKING_CANCELLED',
        data: {
          bookingId,
          eventId: t.event.id,
          eventTitle: 'Cairo Jazz Night',
          seats: 2,
          total: 180_000,
          currency: 'EGP',
        },
      },
    ]);
  });

  it('announces expired holds but not holds the buyer released', async () => {
    const released = await t.bookingService.hold(attendee, {
      eventId: t.event.id,
      seatIds: ['ORC-A-1'],
    });
    await t.bookingService.cancel(attendee, released.id);
    const lapsed = await t.bookingService.hold(attendee, {
      eventId: t.event.id,
      seatIds: ['ORC-A-2'],
    });
    t.catalog.clock.advance(11 * MINUTE);
    await t.bookingService.expireDueHolds();

    expect(await feed()).toEqual([
      {
        type: 'HOLD_EXPIRED',
        data: {
          bookingId: lapsed.id,
          eventId: t.event.id,
          eventTitle: 'Cairo Jazz Night',
          seats: 1,
        },
      },
    ]);
  });

  it('tells the holder when their ticket is scanned', async () => {
    const bookingId = await t.buy(attendee, ['ORC-A-1']);
    const [ticket] = await t.tickets.findByBooking(bookingId);
    const checkIn = new CheckInService(
      t.tickets,
      t.catalog.events,
      t.codec,
      t.catalog.clock,
      { opensBeforeMs: 30 * 24 * 60 * MINUTE },
      t.bus,
    );
    await checkIn.checkIn(organizer, t.event.id, t.codec.encode(ticket!.id));

    expect((await feed()).at(-1)).toEqual({
      type: 'TICKET_CHECKED_IN',
      data: {
        ticketId: ticket!.id,
        eventId: t.event.id,
        eventTitle: 'Cairo Jazz Night',
        sectionCode: 'ORC',
        row: 'A',
        number: 1,
      },
    });
  });

  it('tells a waiting buyer about an offer', async () => {
    const bus = t.bus;
    const offerExpiresAt = new Date('2026-12-09T10:30:00.000Z');
    await bus.publish('waitlist.offered', {
      eventTitle: 'Cairo Jazz Night',
      entry: {
        id: 'w1',
        eventId: t.event.id,
        userId: attendee.userId,
        quantity: 3,
        accessible: false,
        status: 'OFFERED',
        joinedAt: new Date(),
        offeredAt: new Date(),
        offerExpiresAt,
        leftAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    });
    expect(await feed()).toEqual([
      {
        type: 'WAITLIST_OFFER',
        data: {
          eventId: t.event.id,
          eventTitle: 'Cairo Jazz Night',
          quantity: 3,
          offerExpiresAt: offerExpiresAt.toISOString(),
        },
      },
    ]);
  });

  it('can be unsubscribed', () => {
    const bus = new DomainEventBus<NotifiableEvents>();
    const off = new NotificationDispatcher({
      notify: () => Promise.reject(new Error('should not be called')),
    }).subscribe(bus);
    off();
    expect(bus.listenerCount('booking.confirmed')).toBe(0);
    expect(bus.listenerCount('ticket.checkedIn')).toBe(0);
  });
});
