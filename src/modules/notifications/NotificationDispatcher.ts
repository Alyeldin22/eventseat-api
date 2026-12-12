import type { DomainEventSubscriber, Unsubscribe } from '../../shared/events/DomainEventBus.js';
import type { BookingEventMap } from '../bookings/booking.events.js';
import { type Booking, BookingStatus } from '../bookings/booking.types.js';
import type { TicketEventMap } from '../tickets/ticket.events.js';
import type { WaitlistEventMap } from '../waitlist/waitlist.events.js';
import type { NotificationService } from './notification.service.js';
import { type NotificationData, NotificationType } from './notification.types.js';

export type NotifiableEvents = BookingEventMap & TicketEventMap & WaitlistEventMap;

const aboutBooking = (booking: Booking): NotificationData => ({
  bookingId: booking.id,
  eventId: booking.event.id,
  eventTitle: booking.event.title,
  seats: booking.seats.length,
});

/**
 * Observer: turns domain events into notifications for the person they
 * concern. A buyer releasing their own hold is not news to them, so only
 * cancellations of confirmed bookings are announced.
 */
export class NotificationDispatcher {
  constructor(private readonly notifications: Pick<NotificationService, 'notify'>) {}

  subscribe(bus: DomainEventSubscriber<NotifiableEvents>): Unsubscribe {
    const subscriptions = [
      bus.subscribe('booking.confirmed', async ({ booking }) => {
        await this.notifications.notify(
          booking.userId,
          NotificationType.BOOKING_CONFIRMED,
          aboutBooking(booking),
        );
      }),
      bus.subscribe('booking.cancelled', async ({ booking, previousStatus }) => {
        if (previousStatus !== BookingStatus.CONFIRMED) return;
        await this.notifications.notify(booking.userId, NotificationType.BOOKING_CANCELLED, {
          ...aboutBooking(booking),
          total: booking.total,
          currency: booking.currency,
        });
      }),
      bus.subscribe('booking.expired', async ({ booking }) => {
        await this.notifications.notify(
          booking.userId,
          NotificationType.HOLD_EXPIRED,
          aboutBooking(booking),
        );
      }),
      bus.subscribe('waitlist.offered', async ({ entry, eventTitle }) => {
        await this.notifications.notify(entry.userId, NotificationType.WAITLIST_OFFER, {
          eventId: entry.eventId,
          eventTitle,
          quantity: entry.quantity,
          offerExpiresAt: entry.offerExpiresAt?.toISOString() ?? null,
        });
      }),
      bus.subscribe('ticket.checkedIn', async ({ ticket }) => {
        await this.notifications.notify(ticket.userId, NotificationType.TICKET_CHECKED_IN, {
          ticketId: ticket.id,
          eventId: ticket.event.id,
          eventTitle: ticket.event.title,
          sectionCode: ticket.seat.sectionCode,
          row: ticket.seat.row,
          number: ticket.seat.number,
        });
      }),
    ];
    return () => {
      for (const unsubscribe of subscriptions) unsubscribe();
    };
  }
}
