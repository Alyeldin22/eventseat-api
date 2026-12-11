import { beforeEach, describe, expect, it } from 'vitest';
import type { PublicEvent } from '../../../../src/modules/events/event.types.js';
import { PricingService } from '../../../../src/modules/pricing/pricing.service.js';
import { BestSeatsService } from '../../../../src/modules/seating/bestSeats.service.js';
import { InMemorySeatLockRepository } from '../../../helpers/bookingFakes.js';
import {
  attendee,
  buildCatalog,
  type CatalogServices,
  eventInput,
  organizer,
  smallTheater,
} from '../../../helpers/catalog.js';

describe('BestSeatsService', () => {
  let c: CatalogServices;
  let locks: InMemorySeatLockRepository;
  let service: BestSeatsService;
  let event: PublicEvent;

  beforeEach(async () => {
    c = buildCatalog();
    locks = new InMemorySeatLockRepository();
    service = new BestSeatsService(
      c.events,
      c.venues,
      locks,
      new PricingService(c.events, locks, c.clock),
      c.clock,
      6,
    );
    // Orchestra rows A (6 seats, PREMIUM), B (7), C (8, ACCESSIBLE ends); balcony D (9, VIP).
    const venue = await c.venueService.create(organizer, {
      name: 'Cairo Opera House',
      city: 'Cairo',
      address: 'Zamalek',
      layout: smallTheater,
    });
    event = await c.eventService.create(organizer, eventInput(venue.id));
  });

  const suggest = (
    quantity: number,
    extra: Partial<Parameters<BestSeatsService['suggest']>[1]> = {},
  ) => service.suggest(event.id, { quantity, limit: 3, ...extra });

  it('puts a pair in the middle of the front row when the theatre is empty', async () => {
    const result = await suggest(2);
    expect(result).toMatchObject({ eventId: event.id, quantity: 2, currency: 'EGP' });
    const [best] = result.suggestions;
    expect(best!.seats.map((s) => s.seatId)).toEqual(['ORC-A-3', 'ORC-A-4']);
    expect(best!.seats[0]).toMatchObject({
      sectionKind: 'ORCHESTRA',
      row: 'A',
      category: 'PREMIUM',
      price: 90_000,
    });
    expect(best!.total).toBe(180_000);
    expect(result.suggestions.map((s) => s.seats[0]!.row)).toEqual(['A', 'B', 'C']);
  });

  it('works around taken seats', async () => {
    await locks.acquire({
      eventId: event.id,
      seatIds: ['ORC-A-3', 'ORC-A-4'],
      bookingId: 'b',
      userId: attendee.userId,
      expiresAt: new Date(c.clock.now().getTime() + 60_000),
      now: c.clock.now(),
    });
    const { suggestions } = await suggest(2);
    const ids = suggestions.flatMap((s) => s.seats.map((seat) => seat.seatId));
    expect(ids).not.toContain('ORC-A-3');
    expect(ids).not.toContain('ORC-A-4');
  });

  it('restricts suggestions to the chosen categories', async () => {
    const { suggestions } = await suggest(3, { category: ['VIP'] });
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]!.seats.every((s) => s.category === 'VIP')).toBe(true);
    expect(suggestions[0]!.seats.map((s) => s.number)).toEqual([4, 5, 6]);
  });

  it('rejects a group larger than one hold may be', async () => {
    await expect(suggest(7)).rejects.toMatchObject({ code: 'HOLD_LIMIT_EXCEEDED' });
  });

  it('refuses events that already started', async () => {
    c.clock.advance(11 * 24 * 60 * 60 * 1_000);
    await expect(suggest(2)).rejects.toMatchObject({ code: 'EVENT_NOT_BOOKABLE' });
  });

  it('reports a missing event', async () => {
    await expect(
      service.suggest('0000000000000000000000ff', { quantity: 1, limit: 3 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
