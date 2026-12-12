import { describe, expect, it, vi } from 'vitest';
import type {
  BookingEventMap,
  SeatStatus,
} from '../../../../src/modules/bookings/booking.events.js';
import { WaitlistPromoter } from '../../../../src/modules/waitlist/WaitlistPromoter.js';
import { DomainEventBus } from '../../../../src/shared/events/DomainEventBus.js';
import { createLogger } from '../../../../src/shared/logger/logger.js';

const change = (status: SeatStatus) => ({
  eventId: 'e1',
  bookingId: 'b1',
  userId: 'u1',
  seatIds: ['A-1'],
  status,
  at: new Date(),
});

describe('WaitlistPromoter', () => {
  it('promotes the waitlist only when seats are freed', async () => {
    const promote = vi.fn().mockResolvedValue([]);
    const bus = new DomainEventBus<BookingEventMap>();
    new WaitlistPromoter({ promote }, createLogger({ level: 'silent', pretty: false })).subscribe(
      bus,
    );

    await bus.publish('seats.changed', change('HELD'));
    await bus.publish('seats.changed', change('SOLD'));
    expect(promote).not.toHaveBeenCalled();

    await bus.publish('seats.changed', change('FREE'));
    expect(promote).toHaveBeenCalledWith('e1');
  });

  it('stops promoting once unsubscribed', async () => {
    const promote = vi.fn().mockResolvedValue([]);
    const bus = new DomainEventBus<BookingEventMap>();
    const unsubscribe = new WaitlistPromoter(
      { promote },
      createLogger({ level: 'silent', pretty: false }),
    ).subscribe(bus);
    unsubscribe();
    await bus.publish('seats.changed', change('FREE'));
    expect(promote).not.toHaveBeenCalled();
  });
});
