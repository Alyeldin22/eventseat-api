import type { BookingEventMap } from '../modules/bookings/booking.events.js';
import type { DomainEventSubscriber, Unsubscribe } from '../shared/events/DomainEventBus.js';
import type { RealtimeBroadcaster } from './RealtimeBroadcaster.js';

/**
 * Observer: forwards every seat change to the clients watching that event,
 * as a delta. Clients apply it to the snapshot they loaded over HTTP and
 * reload the snapshot after a reconnect, so a missed message heals itself.
 */
export class SeatStatusBroadcaster {
  constructor(private readonly broadcaster: RealtimeBroadcaster) {}

  subscribe(bus: DomainEventSubscriber<BookingEventMap>): Unsubscribe {
    return bus.subscribe('seats.changed', ({ eventId, seatIds, status, at }) => {
      this.broadcaster.toEvent(eventId, 'seats:changed', {
        eventId,
        seatIds,
        status,
        at: at.toISOString(),
      });
    });
  }
}
