import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MongoEventRepository } from '../../src/modules/events/persistence/MongoEventRepository.js';
import { EventModel } from '../../src/modules/events/persistence/event.model.js';
import type { NewEvent } from '../../src/modules/events/event.types.js';
import { SeatLayoutFactory } from '../../src/modules/venues/layouts/SeatLayoutFactory.js';
import { MongoVenueRepository } from '../../src/modules/venues/persistence/MongoVenueRepository.js';
import { VenueModel } from '../../src/modules/venues/persistence/venue.model.js';
import type { LayoutConfig, Venue } from '../../src/modules/venues/venue.types.js';

const uri = process.env.MONGODB_URI;
const ownerId = new mongoose.Types.ObjectId().toHexString();
const page = { page: 1, limit: 10 };
const at = (day: number, hour: number) => new Date(Date.UTC(2027, 0, day, hour));

/** Query behaviour only a real MongoDB can prove: filters, sorting, overlap queries, nested casting. */
describe.runIf(uri)('catalog repositories (real MongoDB)', () => {
  const venues = new MongoVenueRepository();
  const events = new MongoEventRepository();
  const factory = new SeatLayoutFactory();

  beforeAll(async () => {
    await mongoose.connect(uri ?? '', { dbName: 'eventseat-catalog-test', autoIndex: true });
    await Promise.all([VenueModel.init(), EventModel.init()]);
  });

  beforeEach(async () => {
    await Promise.all([VenueModel.deleteMany({}), EventModel.deleteMany({})]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const createVenue = (name: string, city: string, layout: LayoutConfig): Promise<Venue> =>
    venues.create({
      name,
      city,
      address: `${name} street`,
      ownerId,
      layout,
      ...factory.create(layout),
    });

  const newEvent = (venue: Venue, overrides: Partial<NewEvent> = {}): NewEvent => ({
    title: 'Opening Night',
    description: '',
    category: 'THEATER',
    status: 'PUBLISHED',
    organizerId: ownerId,
    venue: {
      id: venue.id,
      name: venue.name,
      city: venue.city,
      layoutType: venue.layout.type,
      capacity: venue.capacity,
    },
    startsAt: at(10, 18),
    endsAt: at(10, 21),
    pricing: { currency: 'EGP', tiers: { STANDARD: 10_000 }, strategy: { type: 'FIXED' } },
    priceFrom: 10_000,
    imageUrl: null,
    tags: [],
    publishedAt: at(1, 0),
    ...overrides,
  });

  describe('MongoVenueRepository', () => {
    it('round-trips the generated seat map', async () => {
      const layout: LayoutConfig = {
        type: 'THEATER',
        orchestraRows: 2,
        balconyRows: 1,
        seatsPerRow: 4,
        rowWidening: 1,
        premiumRows: 1,
      };
      const created = await createVenue('Opera', 'Cairo', layout);
      const found = await venues.findById(created.id);

      expect(found?.layout).toEqual(layout);
      expect(found?.capacity).toBe(4 + 5 + 6);
      expect(found?.sections).toEqual(factory.create(layout).sections);
      expect(found?.ownerId).toBe(ownerId);
    });

    it('lists summaries without seats, filtered and sorted by name', async () => {
      const flat = { type: 'FLAT', rows: 1, seatsPerRow: 2, aisleEvery: 0 } as const;
      await createVenue('Zamalek Hall', 'Cairo', flat);
      await createVenue('Bibliotheca Hall', 'Alexandria', flat);
      await createVenue('Abdeen Hall', 'Cairo', flat);

      const cairo = await venues.list({ city: 'cairo' }, page);
      expect(cairo.items.map((v) => v.name)).toEqual(['Abdeen Hall', 'Zamalek Hall']);
      expect(cairo.items[0]).not.toHaveProperty('sections');
      expect(cairo.total).toBe(2);

      const search = await venues.list({ q: 'biblio' }, page);
      expect(search.items.map((v) => v.city)).toEqual(['Alexandria']);
      expect((await venues.list({ ownerId: 'bad-id' }, page)).total).toBe(0);
    });

    it('deletes by id and ignores invalid ids', async () => {
      const venue = await createVenue('Temp', 'Giza', {
        type: 'FLAT',
        rows: 1,
        seatsPerRow: 1,
        aisleEvery: 0,
      });
      await expect(venues.delete('not-an-id')).resolves.toBe(false);
      await expect(venues.delete(venue.id)).resolves.toBe(true);
      await expect(venues.findById(venue.id)).resolves.toBeNull();
    });
  });

  describe('MongoEventRepository', () => {
    let venue: Venue;

    beforeEach(async () => {
      venue = await createVenue('Arena', 'Cairo', {
        type: 'STADIUM',
        stands: 2,
        rowsPerStand: 1,
        seatsPerRow: 3,
        vipStands: [],
      });
    });

    it('stores ids as strings and leaves unset price tiers out', async () => {
      const created = await events.create(newEvent(venue));
      const found = await events.findById(created.id);

      expect(found?.venue.id).toBe(venue.id);
      expect(found?.organizerId).toBe(ownerId);
      expect(found?.pricing).toEqual({
        currency: 'EGP',
        tiers: { STANDARD: 10_000 },
        strategy: { type: 'FIXED' },
      });
    });

    it('round-trips the pricing strategy and reads legacy events as fixed-price', async () => {
      const strategy = {
        type: 'DEMAND' as const,
        steps: [{ occupancy: 0.5, adjustmentBps: 1_500 }],
      };
      const base = newEvent(venue);
      const created = await events.create({ ...base, pricing: { ...base.pricing, strategy } });
      expect((await events.findById(created.id))?.pricing.strategy).toEqual(strategy);

      await EventModel.updateOne({ _id: created.id }, { $unset: { 'pricing.strategy': 1 } });
      expect((await events.findById(created.id))?.pricing.strategy).toEqual({ type: 'FIXED' });
    });

    it('filters by status, category, city, dates, price and text, then sorts and paginates', async () => {
      await events.create(
        newEvent(venue, { title: 'Early Show', startsAt: at(5, 18), endsAt: at(5, 20) }),
      );
      await events.create(
        newEvent(venue, {
          title: 'Comedy Night',
          category: 'COMEDY',
          startsAt: at(6, 18),
          endsAt: at(6, 20),
          priceFrom: 5_000,
          tags: ['standup'],
        }),
      );
      await events.create(
        newEvent(venue, {
          title: 'Hidden',
          status: 'DRAFT',
          startsAt: at(7, 18),
          endsAt: at(7, 20),
        }),
      );

      const published = await events.list({ statuses: ['PUBLISHED'] }, 'date', page);
      expect(published.items.map((e) => e.title)).toEqual(['Early Show', 'Comedy Night']);

      const byPrice = await events.list({ statuses: ['PUBLISHED'] }, 'price', page);
      expect(byPrice.items[0]?.title).toBe('Comedy Night');

      expect((await events.list({ categories: ['COMEDY'] }, 'date', page)).total).toBe(1);
      expect((await events.list({ q: 'STANDUP' }, 'date', page)).total).toBe(1);
      expect((await events.list({ q: 'arena' }, 'date', page)).total).toBe(3);
      expect((await events.list({ city: 'CAIRO' }, 'date', page)).total).toBe(3);
      expect((await events.list({ from: at(6, 0), to: at(7, 0) }, 'date', page)).total).toBe(1);
      expect((await events.list({ maxPrice: 6_000 }, 'date', page)).total).toBe(1);
      expect((await events.list({ q: '.*' }, 'date', page)).total).toBe(0);

      const second = await events.list({}, '-date', { page: 2, limit: 2 });
      expect(second).toMatchObject({ total: 3, page: 2, limit: 2 });
      expect(second.items.map((e) => e.title)).toEqual(['Early Show']);
    });

    it('finds overlapping, non-cancelled events at the same venue only', async () => {
      const main = await events.create(newEvent(venue));
      const other = await createVenue('Other', 'Giza', {
        type: 'FLAT',
        rows: 1,
        seatsPerRow: 1,
        aisleEvery: 0,
      });

      await expect(events.findOverlapping(venue.id, at(10, 20), at(10, 23))).resolves.toMatchObject(
        {
          id: main.id,
        },
      );
      // touching boundaries do not overlap
      await expect(events.findOverlapping(venue.id, at(10, 21), at(10, 23))).resolves.toBeNull();
      await expect(events.findOverlapping(venue.id, at(10, 15), at(10, 18))).resolves.toBeNull();
      // the event itself and other venues are ignored
      await expect(
        events.findOverlapping(venue.id, at(10, 19), at(10, 20), main.id),
      ).resolves.toBeNull();
      await expect(events.findOverlapping(other.id, at(10, 19), at(10, 20))).resolves.toBeNull();

      await events.update(main.id, { status: 'CANCELLED' });
      await expect(events.findOverlapping(venue.id, at(10, 19), at(10, 20))).resolves.toBeNull();
    });

    it('updates with validation, deletes and counts by venue', async () => {
      const created = await events.create(newEvent(venue));

      await expect(events.update(created.id, { title: 'Renamed' })).resolves.toMatchObject({
        title: 'Renamed',
      });
      await expect(events.update(created.id, { status: 'BOGUS' as never })).rejects.toThrow();
      await expect(events.countByVenue(venue.id)).resolves.toBe(1);
      await expect(events.delete(created.id)).resolves.toBe(true);
      await expect(events.update(created.id, { title: 'Gone' })).resolves.toBeNull();
      await expect(events.countByVenue(venue.id)).resolves.toBe(0);
    });
  });
});
