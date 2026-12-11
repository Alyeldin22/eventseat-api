import mongoose from 'mongoose';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthPrincipal } from '../../src/modules/auth/auth.types.js';
import { BookingService } from '../../src/modules/bookings/booking.service.js';
import type { NewBooking } from '../../src/modules/bookings/booking.types.js';
import { BookingModel } from '../../src/modules/bookings/persistence/booking.model.js';
import { MongoBookingRepository } from '../../src/modules/bookings/persistence/MongoBookingRepository.js';
import { MongoSeatLockRepository } from '../../src/modules/bookings/persistence/MongoSeatLockRepository.js';
import { SeatLockModel } from '../../src/modules/bookings/persistence/seatLock.model.js';
import { EventModel } from '../../src/modules/events/persistence/event.model.js';
import { MongoEventRepository } from '../../src/modules/events/persistence/MongoEventRepository.js';
import { PricingService } from '../../src/modules/pricing/pricing.service.js';
import { SeatLayoutFactory } from '../../src/modules/venues/layouts/SeatLayoutFactory.js';
import { MongoVenueRepository } from '../../src/modules/venues/persistence/MongoVenueRepository.js';
import { VenueModel } from '../../src/modules/venues/persistence/venue.model.js';
import { HOLD_POLICY } from '../helpers/catalog.js';
import { MutableClock } from '../helpers/fakes.js';

const uri = process.env.MONGODB_URI;
const MINUTE = 60_000;
const oid = () => new mongoose.Types.ObjectId().toHexString();

/**
 * The guarantees that only a real MongoDB can prove: the unique index and
 * conditional upserts keep a seat from being held or sold twice under real
 * concurrency, and version-checked updates serialise booking changes.
 */
describe.runIf(uri)('bookings (real MongoDB)', () => {
  const locks = new MongoSeatLockRepository();
  const bookings = new MongoBookingRepository();
  const now = new Date('2026-12-09T10:00:00.000Z');
  const later = (minutes: number) => new Date(now.getTime() + minutes * MINUTE);
  let eventId: string;

  const acquire = (seatIds: string[], bookingId = oid(), at = now, ttlMinutes = 10) =>
    locks.acquire({
      eventId,
      seatIds,
      bookingId,
      userId: oid(),
      expiresAt: new Date(at.getTime() + ttlMinutes * MINUTE),
      now: at,
    });

  beforeAll(async () => {
    await mongoose.connect(uri ?? '', { dbName: 'eventseat-bookings-test', autoIndex: true });
    await Promise.all([
      SeatLockModel.init(),
      BookingModel.init(),
      VenueModel.init(),
      EventModel.init(),
    ]);
  });

  beforeEach(async () => {
    eventId = oid();
    await Promise.all([
      SeatLockModel.deleteMany({}),
      BookingModel.deleteMany({}),
      VenueModel.deleteMany({}),
      EventModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  describe('MongoSeatLockRepository', () => {
    it('gives a contested seat to exactly one of many concurrent buyers', async () => {
      const results = await Promise.all(Array.from({ length: 25 }, () => acquire(['A-1'])));

      expect(results.filter((r) => r.acquired)).toHaveLength(1);
      expect(results.filter((r) => !r.acquired)).toHaveLength(24);
      expect(await SeatLockModel.countDocuments({ eventId })).toBe(1);
    });

    it('never double-locks seats when overlapping multi-seat requests race', async () => {
      const requests = [
        ['A-1', 'A-2', 'A-3'],
        ['A-3', 'A-4'],
        ['A-2', 'A-5'],
        ['A-5', 'A-6', 'A-1'],
        ['A-6'],
      ];
      const ids = requests.map(() => oid());
      const results = await Promise.all(requests.map((seats, i) => acquire(seats, ids[i])));

      const docs = await SeatLockModel.find({ eventId }).lean();
      const seatIds = docs.map((d) => d.seatId);
      expect(new Set(seatIds).size).toBe(seatIds.length);
      // Every winner holds all its seats; every loser holds none.
      results.forEach((result, i) => {
        const held = docs.filter((d) => d.bookingId.toHexString() === ids[i]).map((d) => d.seatId);
        expect(held.sort()).toEqual(result.acquired ? [...requests[i]!].sort() : []);
      });
    });

    it('reports every unavailable seat and keeps nothing on failure', async () => {
      await acquire(['B-2', 'B-4']);
      const result = await acquire(['B-1', 'B-2', 'B-3', 'B-4']);

      expect(result).toEqual({ acquired: false, unavailable: ['B-2', 'B-4'] });
      expect(await SeatLockModel.countDocuments({ eventId })).toBe(2);
    });

    it('takes over an expired hold but never a sold seat', async () => {
      const first = oid();
      await acquire(['C-1'], first);
      await acquire(['C-2']);
      expect(await locks.sell(first, 1, later(1))).toBe(true);

      const late = later(11);
      await expect(acquire(['C-2'], oid(), late)).resolves.toEqual({ acquired: true });
      await expect(acquire(['C-1'], oid(), late)).resolves.toEqual({
        acquired: false,
        unavailable: ['C-1'],
      });
    });

    it('sells all of a booking’s seats or none', async () => {
      const winner = oid();
      await acquire(['D-1', 'D-2'], winner);
      expect(await locks.sell(winner, 2, later(5))).toBe(true);
      const sold = await SeatLockModel.find({ bookingId: winner }).lean();
      expect(sold.every((d) => d.state === 'SOLD' && d.expiresAt === undefined)).toBe(true);

      const loser = oid();
      await acquire(['D-3', 'D-4'], loser);
      // D-4's hold runs out and another buyer takes it over.
      await SeatLockModel.updateOne({ eventId, seatId: 'D-4' }, { expiresAt: now });
      await acquire(['D-4'], oid(), later(1));

      expect(await locks.sell(loser, 2, later(2))).toBe(false);
      expect(await SeatLockModel.countDocuments({ bookingId: loser })).toBe(0);
    });

    it('lists sold seats and running holds only', async () => {
      const buyer = oid();
      await locks.acquire({
        eventId,
        seatIds: ['E-1'],
        bookingId: oid(),
        userId: buyer,
        expiresAt: later(10),
        now,
      });
      const soldBooking = oid();
      await acquire(['E-2'], soldBooking);
      await locks.sell(soldBooking, 1, now);
      await acquire(['E-3'], oid(), now, 1);

      const active = await locks.findActive(eventId, later(2));
      expect(active.sort((a, b) => a.seatId.localeCompare(b.seatId))).toEqual([
        { seatId: 'E-1', state: 'HELD', userId: buyer },
        { seatId: 'E-2', state: 'SOLD', userId: expect.any(String) },
      ]);
    });

    it('has the unique seat index and a TTL safety net for orphaned holds', async () => {
      const indexes = await SeatLockModel.collection.indexes();
      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { eventId: 1, seatId: 1 }, unique: true }),
          expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 3_600 }),
        ]),
      );
    });
  });

  describe('MongoBookingRepository', () => {
    const newBooking = (overrides: Partial<NewBooking> = {}): NewBooking => ({
      userId: oid(),
      event: {
        id: eventId,
        title: 'Jazz',
        startsAt: later(60 * 24),
        endsAt: later(60 * 26),
        venueName: 'Opera',
        city: 'Cairo',
      },
      seats: [
        {
          seatId: 'A-1',
          sectionCode: 'ORC',
          sectionName: 'Orchestra',
          sectionKind: 'ORCHESTRA',
          sectionIndex: 1,
          row: 'A',
          number: 1,
          category: 'STANDARD',
          basePrice: 10_000,
          price: 10_000,
        },
      ],
      currency: 'EGP',
      total: 10_000,
      status: 'HELD',
      heldAt: now,
      expiresAt: later(10),
      confirmedAt: null,
      cancelledAt: null,
      expiredAt: null,
      ...overrides,
    });

    it('applies a transition only against the version it read', async () => {
      const booking = await bookings.create(newBooking());
      expect(booking.version).toBe(0);

      const [a, b] = await Promise.all([
        bookings.transition(booking.id, 0, { status: 'CONFIRMED', confirmedAt: later(1) }),
        bookings.transition(booking.id, 0, { status: 'CANCELLED', cancelledAt: later(1) }),
      ]);

      const winners = [a, b].filter((x) => x !== null);
      expect(winners).toHaveLength(1);
      expect(winners[0]?.version).toBe(1);
      expect(await bookings.transition(booking.id, 0, { status: 'EXPIRED' })).toBeNull();
    });

    it('finds running holds per user and event, and holds that are due', async () => {
      const userId = oid();
      const running = await bookings.create(newBooking({ userId }));
      const due = await bookings.create(newBooking({ expiresAt: later(1) }));
      await bookings.create(newBooking({ status: 'CONFIRMED', expiresAt: later(1) }));

      expect((await bookings.findActiveHold(userId, eventId, later(5)))?.id).toBe(running.id);
      expect(await bookings.findActiveHold(userId, eventId, later(10))).toBeNull();
      expect((await bookings.findExpiredHolds(later(5), 10)).map((x) => x.id)).toEqual([due.id]);
    });
  });

  describe('BookingService end to end', () => {
    it('sells a seat once when many buyers hold and check out at the same time', async () => {
      const clock = new MutableClock(now);
      const venues = new MongoVenueRepository();
      const events = new MongoEventRepository();
      const layout = { type: 'FLAT' as const, rows: 1, seatsPerRow: 4, aisleEvery: 0 };
      const venue = await venues.create({
        name: 'Hall',
        city: 'Cairo',
        address: 'Downtown',
        ownerId: oid(),
        layout,
        ...new SeatLayoutFactory().create(layout),
      });
      const event = await events.create({
        title: 'Sold-out show',
        description: '',
        category: 'COMEDY',
        status: 'PUBLISHED',
        organizerId: venue.ownerId,
        venue: {
          id: venue.id,
          name: venue.name,
          city: venue.city,
          layoutType: 'FLAT',
          capacity: venue.capacity,
        },
        startsAt: later(60 * 24),
        endsAt: later(60 * 26),
        pricing: { currency: 'EGP', tiers: { STANDARD: 20_000 }, strategy: { type: 'FIXED' } },
        priceFrom: 20_000,
        imageUrl: null,
        tags: [],
        publishedAt: now,
      });
      const pricing = new PricingService(events, locks, clock);
      const service = new BookingService(
        bookings,
        locks,
        events,
        venues,
        pricing,
        clock,
        HOLD_POLICY,
      );
      const seat = venue.sections[0]!.rows[0]!.seats[0]!.id;
      const buyers: AuthPrincipal[] = Array.from({ length: 12 }, () => ({
        userId: oid(),
        role: 'ATTENDEE',
      }));

      const holds = await Promise.allSettled(
        buyers.map((buyer) => service.hold(buyer, { eventId: event.id, seatIds: [seat] })),
      );
      const won = holds.filter((h) => h.status === 'fulfilled');
      expect(won).toHaveLength(1);
      expect(await BookingModel.countDocuments()).toBe(1);

      const winner = buyers[holds.indexOf(won[0]!)]!;
      const bookingId = (won[0] as PromiseFulfilledResult<{ id: string }>).value.id;
      const confirms = await Promise.allSettled([
        service.confirm(winner, bookingId),
        service.confirm(winner, bookingId),
      ]);
      expect(confirms.filter((c) => c.status === 'fulfilled')).toHaveLength(1);
      await expect(service.availability(event.id)).resolves.toMatchObject({ sold: [seat] });
    });
  });
});
