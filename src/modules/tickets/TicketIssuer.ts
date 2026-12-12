import type { DomainEventSubscriber, Unsubscribe } from '../../shared/events/DomainEventBus.js';
import type { BookingEventMap } from '../bookings/booking.events.js';
import { BookingStatus } from '../bookings/booking.types.js';
import type { TicketService } from './ticket.service.js';

/**
 * Observer: issues tickets when a booking is confirmed and voids them when a
 * confirmed booking is cancelled. Runs inside the publishing request, so the
 * buyer's checkout response is only sent once the tickets exist.
 */
export class TicketIssuer {
  constructor(
    private readonly tickets: Pick<TicketService, 'issueForBooking' | 'voidForBooking'>,
  ) {}

  subscribe(bus: DomainEventSubscriber<BookingEventMap>): Unsubscribe {
    const offConfirmed = bus.subscribe('booking.confirmed', async ({ booking }) => {
      await this.tickets.issueForBooking(booking);
    });
    const offCancelled = bus.subscribe('booking.cancelled', async ({ booking, previousStatus }) => {
      if (previousStatus === BookingStatus.CONFIRMED) await this.tickets.voidForBooking(booking.id);
    });
    return () => {
      offConfirmed();
      offCancelled();
    };
  }
}
