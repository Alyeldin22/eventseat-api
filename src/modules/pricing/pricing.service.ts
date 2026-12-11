import { AppError } from '../../shared/errors/index.js';
import type { Clock } from '../../shared/time/clock.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { EventRepository } from '../events/event.repository.js';
import type { Event } from '../events/event.types.js';
import { assertEventVisible } from '../events/eventVisibility.js';
import type { SeatCategory } from '../venues/venue.types.js';
import { quoteTiers } from './priceCalculator.js';
import type { PricingStrategyConfig, TierQuote } from './pricing.types.js';
import { pricingStrategyFor } from './strategies/index.js';

/** How many seats of an event are taken (held or sold) right now. */
export interface OccupancyReader {
  countActive(eventId: string, now: Date): Promise<number>;
}

export interface EventPriceQuote {
  eventId: string;
  currency: Event['pricing']['currency'];
  strategy: PricingStrategyConfig;
  /** Seats held or sold / capacity, 0..1, rounded to 4 decimals. */
  occupancy: number;
  quotedAt: Date;
  tiers: TierQuote[];
}

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/**
 * Current ticket prices. The event's stored strategy config is turned into a
 * strategy object (`pricingStrategyFor`) and evaluated against live occupancy
 * and the clock, so every caller - the price list, seat holds, best-seat
 * suggestions - sees the same price at the same moment.
 */
export class PricingService {
  constructor(
    private readonly events: EventRepository,
    private readonly occupancy: OccupancyReader,
    private readonly clock: Clock,
  ) {}

  /** Public price list. Drafts are hidden like on the event page. */
  async quote(eventId: string, viewer?: AuthPrincipal): Promise<EventPriceQuote> {
    const event = await this.events.findById(eventId);
    if (!event) throw AppError.notFound('Event', eventId);
    assertEventVisible(event, viewer);
    return this.quoteEvent(event);
  }

  async quoteEvent(event: Event, now: Date = this.clock.now()): Promise<EventPriceQuote> {
    const taken = await this.occupancy.countActive(event.id, now);
    const capacity = event.venue.capacity;
    const occupancy = capacity > 0 ? Math.min(1, taken / capacity) : 0;
    const strategy = pricingStrategyFor(event.pricing.strategy);
    return {
      eventId: event.id,
      currency: event.pricing.currency,
      strategy: event.pricing.strategy,
      occupancy: round4(occupancy),
      quotedAt: now,
      tiers: quoteTiers(event.pricing.tiers, strategy, {
        now,
        startsAt: event.startsAt,
        occupancy,
      }),
    };
  }
}

/** Price of a seat category in a quote, falling back to STANDARD like the base prices do. */
export function quotedTier(quote: EventPriceQuote, category: SeatCategory): TierQuote {
  return (
    quote.tiers.find((tier) => tier.category === category) ??
    quote.tiers.find((tier) => tier.category === 'STANDARD')!
  );
}
