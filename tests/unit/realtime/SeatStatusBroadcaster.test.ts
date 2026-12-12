import { describe, expect, it } from 'vitest';
import type { BookingEventMap } from '../../../src/modules/bookings/booking.events.js';
import type { RealtimeBroadcaster } from '../../../src/realtime/RealtimeBroadcaster.js';
import { NullBroadcaster } from '../../../src/realtime/RealtimeBroadcaster.js';
import { SeatStatusBroadcaster } from '../../../src/realtime/SeatStatusBroadcaster.js';
import { DomainEventBus } from '../../../src/shared/events/DomainEventBus.js';

class RecordingBroadcaster implements RealtimeBroadcaster {
  readonly sent: { to: string; message: string; payload: unknown }[] = [];
  toEvent: RealtimeBroadcaster['toEvent'] = (eventId, message, payload) => {
    this.sent.push({ to: `event:${eventId}`, message, payload });
  };
  toUser: RealtimeBroadcaster['toUser'] = (userId, message, payload) => {
    this.sent.push({ to: `user:${userId}`, message, payload });
  };
}

describe('SeatStatusBroadcaster', () => {
  it('turns seat changes into event-room deltas without the buyer id', async () => {
    const bus = new DomainEventBus<BookingEventMap>();
    const broadcaster = new RecordingBroadcaster();
    new SeatStatusBroadcaster(broadcaster).subscribe(bus);

    await bus.publish('seats.changed', {
      eventId: 'e1',
      bookingId: 'b1',
      userId: 'u1',
      seatIds: ['A-1'],
      status: 'SOLD',
      at: new Date('2026-12-12T10:00:00Z'),
    });

    expect(broadcaster.sent).toEqual([
      {
        to: 'event:e1',
        message: 'seats:changed',
        payload: {
          eventId: 'e1',
          seatIds: ['A-1'],
          status: 'SOLD',
          at: '2026-12-12T10:00:00.000Z',
        },
      },
    ]);
  });

  it('ignores lifecycle events that carry no seat delta', () => {
    const bus = new DomainEventBus<BookingEventMap>();
    const broadcaster = new RecordingBroadcaster();
    new SeatStatusBroadcaster(broadcaster).subscribe(bus);
    expect(bus.listenerCount('booking.confirmed')).toBe(0);
    expect(broadcaster.sent).toEqual([]);
  });

  it('has a null broadcaster for processes without a socket server', () => {
    const none = new NullBroadcaster();
    expect(() => {
      none.toEvent();
      none.toUser();
    }).not.toThrow();
  });
});
