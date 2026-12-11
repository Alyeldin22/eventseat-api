import { beforeEach, describe, expect, it } from 'vitest';
import type { PublicEvent } from '../../../../src/modules/events/event.types.js';
import { PricingService, quotedTier } from '../../../../src/modules/pricing/pricing.service.js';
import { InMemorySeatLockRepository } from '../../../helpers/bookingFakes.js';
import {
  attendee,
  buildCatalog,
  type CatalogServices,
  eventInput,
  inDays,
  organizer,
  otherOrganizer,
  smallTheater,
} from '../../../helpers/catalog.js';

const HOUR = 60 * 60 * 1_000;

describe('PricingService', () => {
  let c: CatalogServices;
  let locks: InMemorySeatLockRepository;
  let service: PricingService;
  let venueId: string;

  beforeEach(async () => {
    c = buildCatalog();
    locks = new InMemorySeatLockRepository();
    service = new PricingService(c.events, locks, c.clock);
    venueId = (
      await c.venueService.create(organizer, {
        name: 'Cairo Opera House',
        city: 'Cairo',
        address: 'Zamalek',
        layout: smallTheater, // 30 seats
      })
    ).id;
  });

  const create = (strategy: Parameters<typeof eventInput>[1] = {}, publish = true) =>
    c.eventService.create(organizer, eventInput(venueId, { ...strategy, publish }));

  /** Takes `count` seats of the event, as holds and sales would. */
  const take = async (event: PublicEvent, count: number) => {
    const seatIds = Array.from({ length: count }, (_, i) => `SEAT-${i}`);
    await locks.acquire({
      eventId: event.id,
      seatIds,
      bookingId: 'booking',
      userId: attendee.userId,
      expiresAt: new Date(c.clock.now().getTime() + HOUR),
      now: c.clock.now(),
    });
  };

  it('quotes base prices for a fixed-price event', async () => {
    const event = await create();
    const quote = await service.quote(event.id);
    expect(quote).toMatchObject({
      eventId: event.id,
      currency: 'EGP',
      strategy: { type: 'FIXED' },
      occupancy: 0,
      quotedAt: c.clock.now(),
    });
    expect(quote.tiers).toEqual([
      { category: 'STANDARD', basePrice: 50_000, price: 50_000, adjustments: [] },
      { category: 'PREMIUM', basePrice: 90_000, price: 90_000, adjustments: [] },
      { category: 'VIP', basePrice: 150_000, price: 150_000, adjustments: [] },
    ]);
  });

  it('raises prices as seats are taken under demand pricing', async () => {
    const event = await create({
      pricing: {
        currency: 'EGP',
        tiers: { STANDARD: 10_000 },
        strategy: {
          type: 'DEMAND',
          steps: [
            { occupancy: 0.5, adjustmentBps: 1_000 },
            { occupancy: 0.9, adjustmentBps: 3_000 },
          ],
        },
      },
    });
    expect((await service.quote(event.id)).tiers[0]!.price).toBe(10_000);

    await take(event, 15);
    const half = await service.quote(event.id);
    expect(half.occupancy).toBe(0.5);
    expect(half.tiers[0]).toMatchObject({
      price: 11_000,
      adjustments: [{ code: 'DEMAND', basisPoints: 1_000 }],
    });
  });

  it('ends the early-bird discount at its cut-off', async () => {
    // The event is 10 days away; the discount ends 7 days before it.
    const event = await create({
      pricing: {
        currency: 'EGP',
        tiers: { STANDARD: 10_000 },
        strategy: { type: 'EARLY_BIRD', daysBefore: 7, discountBps: 2_000 },
      },
    });
    expect((await service.quote(event.id)).tiers[0]!.price).toBe(8_000);
    c.clock.advance(4 * 24 * HOUR);
    expect((await service.quote(event.id)).tiers[0]!.price).toBe(10_000);
  });

  it('discounts at the last minute only while the event is not nearly full', async () => {
    const event = await create({
      startsAt: inDays(1, 20),
      endsAt: inDays(1, 23),
      pricing: {
        currency: 'EGP',
        tiers: { STANDARD: 10_000 },
        strategy: { type: 'LAST_MINUTE', hoursBefore: 48, discountBps: 3_000, maxOccupancy: 0.5 },
      },
    });
    expect((await service.quote(event.id)).tiers[0]!.price).toBe(7_000);
    await take(event, 15);
    expect((await service.quote(event.id)).tiers[0]!.price).toBe(10_000);
  });

  it('hides drafts from everyone but their organizer and admins', async () => {
    const draft = await create({}, false);
    await expect(service.quote(draft.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(service.quote(draft.id, otherOrganizer)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(service.quote(draft.id, organizer)).resolves.toMatchObject({ eventId: draft.id });
  });

  it('reports a missing event', async () => {
    await expect(service.quote('0000000000000000000000ff')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('falls back to the STANDARD tier for a category without its own price', async () => {
    const event = await create();
    const quote = await service.quote(event.id);
    expect(quotedTier(quote, 'ACCESSIBLE').category).toBe('STANDARD');
    expect(quotedTier(quote, 'VIP').price).toBe(150_000);
  });
});
