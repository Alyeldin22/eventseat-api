import type { DomainEventSubscriber, Unsubscribe } from '../../shared/events/DomainEventBus.js';
import type { Logger } from '../../shared/logger/logger.js';
import { type BookingEventMap, SeatStatus } from '../bookings/booking.events.js';
import type { WaitlistService } from './waitlist.service.js';

/**
 * Observer: whenever seats of an event are freed (a release, a cancellation
 * or an expired hold), offer them to the front of that event's waitlist.
 */
export class WaitlistPromoter {
  constructor(
    private readonly waitlist: Pick<WaitlistService, 'promote'>,
    private readonly logger: Logger,
  ) {}

  subscribe(bus: DomainEventSubscriber<BookingEventMap>): Unsubscribe {
    return bus.subscribe('seats.changed', async ({ eventId, status }) => {
      if (status !== SeatStatus.FREE) return;
      const offered = await this.waitlist.promote(eventId);
      if (offered.length > 0) {
        this.logger.info({ eventId, offers: offered.length }, 'waitlist offers made');
      }
    });
  }
}
