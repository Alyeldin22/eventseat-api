import { findBestSeats } from '../../algorithms/bestSeats.js';
import { AppError, ErrorCode } from '../../shared/errors/index.js';
import type { Clock } from '../../shared/time/clock.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { indexSeats } from '../bookings/seatIndex.js';
import type { SeatLockRepository } from '../bookings/seatLock.repository.js';
import type { EventRepository } from '../events/event.repository.js';
import { EventStatus } from '../events/event.types.js';
import { assertEventVisible } from '../events/eventVisibility.js';
import { type PricingService, quotedTier } from '../pricing/pricing.service.js';
import type { VenueRepository } from '../venues/venue.repository.js';
import { candidateRows } from './seatCandidates.js';
import type { BestSeatsQuery } from './seating.schemas.js';
import type { BestSeatsResult, SeatSuggestion } from './seating.types.js';

/**
 * "Find the best N seats together": loads the seat map, live availability
 * and live prices, then runs the sliding-window algorithm in
 * `algorithms/bestSeats.ts`. Suggestions are advice, not holds; the buyer
 * holds them through the normal booking flow, which re-checks everything.
 */
export class BestSeatsService {
  constructor(
    private readonly events: EventRepository,
    private readonly venues: VenueRepository,
    private readonly locks: Pick<SeatLockRepository, 'findActive'>,
    private readonly pricing: PricingService,
    private readonly clock: Clock,
    private readonly maxGroupSize: number,
  ) {}

  async suggest(
    eventId: string,
    query: BestSeatsQuery,
    viewer?: AuthPrincipal,
  ): Promise<BestSeatsResult> {
    if (query.quantity > this.maxGroupSize) {
      throw new AppError(
        ErrorCode.HOLD_LIMIT_EXCEEDED,
        `At most ${this.maxGroupSize} seats can be held at once`,
        { details: { max: this.maxGroupSize } },
      );
    }

    const event = await this.events.findById(eventId);
    if (!event) throw AppError.notFound('Event', eventId);
    assertEventVisible(event, viewer);
    const now = this.clock.now();
    if (event.status !== EventStatus.PUBLISHED || event.startsAt <= now) {
      throw new AppError(ErrorCode.EVENT_NOT_BOOKABLE, 'Tickets for this event are not on sale', {
        details: { status: event.status },
      });
    }

    const venue = await this.venues.findById(event.venue.id);
    if (!venue) throw AppError.notFound('Venue', event.venue.id);

    const [locks, quote] = await Promise.all([
      this.locks.findActive(event.id, now),
      this.pricing.quoteEvent(event, now),
    ]);
    const priceOf = (category: Parameters<typeof quotedTier>[1]) =>
      quotedTier(quote, category).price;

    const rows = candidateRows(venue.layout, venue.sections, {
      taken: new Set(locks.map((lock) => lock.seatId)),
      priceOf,
      categories: query.category,
      maxPrice: query.maxPrice,
    });
    const blocks = findBestSeats(rows, query.quantity, { limit: query.limit });

    const index = indexSeats(venue.sections);
    const suggestions: SeatSuggestion[] = blocks.map((block) => ({
      seats: block.seatIds.map((id) => {
        const { section, row, seat } = index.get(id)!;
        const tier = quotedTier(quote, seat.category);
        return {
          seatId: seat.id,
          sectionCode: section.code,
          sectionName: section.name,
          sectionKind: section.kind,
          sectionIndex: section.index,
          row,
          number: seat.number,
          category: seat.category,
          basePrice: tier.basePrice,
          price: tier.price,
        };
      }),
      total: block.total,
      score: block.score,
      breakdown: block.breakdown,
    }));

    return {
      eventId: event.id,
      quantity: query.quantity,
      currency: event.pricing.currency,
      suggestions,
      quotedAt: now.toISOString(),
    };
  }
}
