import { beforeEach, describe, expect, it } from 'vitest';
import type { PublicVenue } from '../../../../src/modules/venues/venue.types.js';
import {
  admin,
  attendee,
  buildCatalog,
  type CatalogServices,
  eventInput,
  inDays,
  organizer,
  otherOrganizer,
  smallTheater,
} from '../../../helpers/catalog.js';

const DAY = 24 * 60 * 60 * 1_000;

describe('EventService', () => {
  let c: CatalogServices;
  let venue: PublicVenue;

  beforeEach(async () => {
    c = buildCatalog();
    venue = await c.venueService.create(organizer, {
      name: 'Cairo Opera House',
      city: 'Cairo',
      address: 'Zamalek',
      layout: smallTheater,
    });
  });

  describe('create', () => {
    it('stores a published event with a venue snapshot and the cheapest price', async () => {
      const event = await c.eventService.create(organizer, eventInput(venue.id));

      expect(event).toMatchObject({
        status: 'PUBLISHED',
        organizerId: organizer.userId,
        priceFrom: 50_000,
        venue: { id: venue.id, name: 'Cairo Opera House', city: 'Cairo', capacity: venue.capacity },
        publishedAt: c.clock.now().toISOString(),
      });
    });

    it('creates drafts when publish is false', async () => {
      const event = await c.eventService.create(
        organizer,
        eventInput(venue.id, { publish: false }),
      );

      expect(event).toMatchObject({ status: 'DRAFT', publishedAt: null });
    });

    it('rejects events in the past and unknown venues', async () => {
      await expect(
        c.eventService.create(organizer, eventInput(venue.id, { startsAt: inDays(-1) })),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(
        c.eventService.create(organizer, eventInput('ffffffffffffffffffffffff')),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });

    it('prevents double-booking a venue but allows back-to-back events', async () => {
      const first = await c.eventService.create(organizer, eventInput(venue.id));

      await expect(
        c.eventService.create(
          otherOrganizer,
          eventInput(venue.id, { startsAt: inDays(10, 21), endsAt: inDays(10, 23) }),
        ),
      ).rejects.toMatchObject({
        code: 'EVENT_SCHEDULE_CONFLICT',
        details: { eventId: first.id },
      });

      await expect(
        c.eventService.create(
          otherOrganizer,
          eventInput(venue.id, { startsAt: inDays(10, 22), endsAt: inDays(10, 23) }),
        ),
      ).resolves.toMatchObject({ status: 'PUBLISHED' });
    });

    it('ignores cancelled events when checking the schedule', async () => {
      const first = await c.eventService.create(organizer, eventInput(venue.id));
      await c.eventService.cancel(organizer, first.id);

      await expect(c.eventService.create(organizer, eventInput(venue.id))).resolves.toBeDefined();
    });
  });

  describe('listPublic', () => {
    beforeEach(async () => {
      await c.eventService.create(organizer, eventInput(venue.id, { title: 'Jazz Night' }));
      await c.eventService.create(
        organizer,
        eventInput(venue.id, {
          title: 'Stand-up Evening',
          category: 'COMEDY',
          startsAt: inDays(3),
          endsAt: inDays(3, 21),
          pricing: { currency: 'EGP', tiers: { STANDARD: 20_000 }, strategy: { type: 'FIXED' } },
          tags: ['comedy'],
        }),
      );
      await c.eventService.create(
        organizer,
        eventInput(venue.id, {
          title: 'Secret Draft',
          publish: false,
          startsAt: inDays(5),
          endsAt: inDays(5, 21),
        }),
      );
    });

    const list = (extra = {}) =>
      c.eventService.listPublic({ page: 1, limit: 10, sort: 'date', ...extra });

    it('shows only published, upcoming events sorted by date', async () => {
      const page = await list();
      expect(page.items.map((e) => e.title)).toEqual(['Stand-up Evening', 'Jazz Night']);
      expect(page.total).toBe(2);

      c.clock.advance(4 * DAY);
      expect((await list()).items.map((e) => e.title)).toEqual(['Jazz Night']);
    });

    it('filters by search text, category, price and date window', async () => {
      expect((await list({ q: 'JAZZ' })).items).toHaveLength(1);
      expect((await list({ q: 'opera' })).items).toHaveLength(2); // venue name
      expect((await list({ category: ['COMEDY'] })).items[0]?.title).toBe('Stand-up Evening');
      expect((await list({ maxPrice: 30_000 })).items.map((e) => e.title)).toEqual([
        'Stand-up Evening',
      ]);
      expect((await list({ to: inDays(4) })).items.map((e) => e.title)).toEqual([
        'Stand-up Evening',
      ]);
      expect((await list({ city: 'Alexandria' })).total).toBe(0);
    });

    it('sorts by price and paginates', async () => {
      const page = await list({ sort: '-price', limit: 1, page: 2 });
      expect(page).toMatchObject({ total: 2, page: 2, limit: 1 });
      expect(page.items.map((e) => e.title)).toEqual(['Stand-up Evening']);
    });
  });

  describe('listMine', () => {
    it("shows an organizer's own events in every status, and everything to admins", async () => {
      await c.eventService.create(organizer, eventInput(venue.id, { publish: false }));
      await c.eventService.create(
        otherOrganizer,
        eventInput(venue.id, { startsAt: inDays(20), endsAt: inDays(20, 22) }),
      );

      const mine = await c.eventService.listMine(organizer, { page: 1, limit: 10, sort: 'date' });
      expect(mine.items.map((e) => e.status)).toEqual(['DRAFT']);

      const drafts = await c.eventService.listMine(admin, {
        page: 1,
        limit: 10,
        sort: 'date',
        status: ['DRAFT'],
      });
      expect(drafts.total).toBe(1);
      expect(
        (await c.eventService.listMine(admin, { page: 1, limit: 10, sort: 'date' })).total,
      ).toBe(2);
    });
  });

  describe('getDetails', () => {
    it('returns the event with the full seat map', async () => {
      const event = await c.eventService.create(organizer, eventInput(venue.id));

      const details = await c.eventService.getDetails(event.id);
      expect(details.event.id).toBe(event.id);
      expect(details.venue.sections.flatMap((s) => s.rows)).toHaveLength(4);
    });

    it('serves repeat reads from the LRU cache', async () => {
      const event = await c.eventService.create(organizer, eventInput(venue.id));
      c.events.findByIdCalls = 0;
      c.venues.findByIdCalls = 0;

      await c.eventService.getDetails(event.id);
      await c.eventService.getDetails(event.id);
      await c.eventService.getDetails(event.id, attendee);

      expect(c.events.findByIdCalls).toBe(1);
      expect(c.venues.findByIdCalls).toBe(1);
      expect(c.cache.stats()).toMatchObject({ hits: 2, misses: 1 });
    });

    it('invalidates the cache on every write', async () => {
      const event = await c.eventService.create(organizer, eventInput(venue.id));
      await c.eventService.getDetails(event.id);

      await c.eventService.update(organizer, event.id, { title: 'Renamed' });
      expect((await c.eventService.getDetails(event.id)).event.title).toBe('Renamed');

      await c.eventService.cancel(organizer, event.id);
      expect((await c.eventService.getDetails(event.id)).event.status).toBe('CANCELLED');
    });

    it('hides drafts from everyone but the organizer and admins', async () => {
      const draft = await c.eventService.create(
        organizer,
        eventInput(venue.id, { publish: false }),
      );

      await expect(c.eventService.getDetails(draft.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(c.eventService.getDetails(draft.id, attendee)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(c.eventService.getDetails(draft.id, otherOrganizer)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(c.eventService.getDetails(draft.id, organizer)).resolves.toBeDefined();
      await expect(c.eventService.getDetails(draft.id, admin)).resolves.toBeDefined();
    });

    it('returns NOT_FOUND for unknown events', async () => {
      await expect(c.eventService.getDetails('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('update', () => {
    it('updates fields and recomputes priceFrom', async () => {
      const event = await c.eventService.create(organizer, eventInput(venue.id));

      const updated = await c.eventService.update(organizer, event.id, {
        pricing: {
          currency: 'USD',
          tiers: { STANDARD: 3_000, VIP: 1_500 },
          strategy: { type: 'FIXED' },
        },
        tags: ['jazz'],
      });
      expect(updated).toMatchObject({ priceFrom: 1_500, tags: ['jazz'] });
    });

    it('only lets the organizer or an admin edit', async () => {
      const event = await c.eventService.create(organizer, eventInput(venue.id));

      await expect(
        c.eventService.update(otherOrganizer, event.id, { title: 'Hijacked' }),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(
        c.eventService.update(admin, event.id, { title: 'Fixed typo' }),
      ).resolves.toMatchObject({ title: 'Fixed typo' });
    });

    it('validates the merged time window and re-checks the venue schedule', async () => {
      const event = await c.eventService.create(organizer, eventInput(venue.id));
      await c.eventService.create(
        organizer,
        eventInput(venue.id, { startsAt: inDays(11), endsAt: inDays(11, 22) }),
      );

      await expect(
        c.eventService.update(organizer, event.id, { endsAt: inDays(10, 18) }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
      await expect(
        c.eventService.update(organizer, event.id, {
          startsAt: inDays(11, 20),
          endsAt: inDays(11, 23),
        }),
      ).rejects.toMatchObject({ code: 'EVENT_SCHEDULE_CONFLICT' });
      // moving within its own slot does not clash with itself
      await expect(
        c.eventService.update(organizer, event.id, { endsAt: inDays(10, 23) }),
      ).resolves.toBeDefined();
    });

    it('allows moving a draft to another venue but not a published event', async () => {
      const other = await c.venueService.create(organizer, {
        name: 'Hall B',
        city: 'Giza',
        address: 'Dokki',
        layout: { type: 'FLAT', rows: 2, seatsPerRow: 4, aisleEvery: 0 },
      });
      const draft = await c.eventService.create(
        organizer,
        eventInput(venue.id, { publish: false }),
      );
      const live = await c.eventService.create(
        organizer,
        eventInput(venue.id, { startsAt: inDays(12), endsAt: inDays(12, 22) }),
      );

      await expect(
        c.eventService.update(organizer, draft.id, { venueId: other.id }),
      ).resolves.toMatchObject({ venue: { id: other.id, city: 'Giza', capacity: 8 } });
      await expect(
        c.eventService.update(organizer, live.id, { venueId: other.id }),
      ).rejects.toMatchObject({ code: 'EVENT_NOT_EDITABLE' });
    });

    it('refuses to edit cancelled or finished events', async () => {
      const cancelled = await c.eventService.create(organizer, eventInput(venue.id));
      await c.eventService.cancel(organizer, cancelled.id);
      const past = await c.eventService.create(
        organizer,
        eventInput(venue.id, { startsAt: inDays(1), endsAt: inDays(1, 22) }),
      );
      c.clock.advance(2 * DAY);

      await expect(
        c.eventService.update(organizer, cancelled.id, { title: 'Back on' }),
      ).rejects.toMatchObject({ code: 'EVENT_NOT_EDITABLE' });
      await expect(
        c.eventService.update(organizer, past.id, { title: 'Too late' }),
      ).rejects.toMatchObject({ code: 'EVENT_NOT_EDITABLE' });
    });
  });

  describe('status changes and deletion', () => {
    it('publishes drafts once and rejects invalid transitions', async () => {
      const draft = await c.eventService.create(
        organizer,
        eventInput(venue.id, { publish: false }),
      );

      await expect(c.eventService.publish(organizer, draft.id)).resolves.toMatchObject({
        status: 'PUBLISHED',
      });
      await expect(c.eventService.publish(organizer, draft.id)).rejects.toMatchObject({
        code: 'INVALID_STATUS_TRANSITION',
      });
      await c.eventService.cancel(organizer, draft.id);
      await expect(c.eventService.cancel(organizer, draft.id)).rejects.toMatchObject({
        code: 'INVALID_STATUS_TRANSITION',
      });
    });

    it('does not publish an event whose start has passed', async () => {
      const draft = await c.eventService.create(
        organizer,
        eventInput(venue.id, { publish: false, startsAt: inDays(1), endsAt: inDays(1, 22) }),
      );
      c.clock.advance(2 * DAY);

      await expect(c.eventService.publish(organizer, draft.id)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
      });
    });

    it('deletes drafts only', async () => {
      const draft = await c.eventService.create(
        organizer,
        eventInput(venue.id, { publish: false }),
      );
      const live = await c.eventService.create(
        organizer,
        eventInput(venue.id, { startsAt: inDays(12), endsAt: inDays(12, 22) }),
      );

      await expect(c.eventService.delete(organizer, live.id)).rejects.toMatchObject({
        code: 'EVENT_NOT_EDITABLE',
      });
      await c.eventService.delete(organizer, draft.id);
      expect(c.events.events.has(draft.id)).toBe(false);
      await expect(c.eventService.delete(organizer, draft.id)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });
  });
});
