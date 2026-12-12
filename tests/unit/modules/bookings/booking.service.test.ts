import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthPrincipal } from '../../../../src/modules/auth/auth.types.js';
import type {
  BookingEventMap,
  SeatsChanged,
} from '../../../../src/modules/bookings/booking.events.js';
import { BookingService } from '../../../../src/modules/bookings/booking.service.js';
import { DomainEventBus } from '../../../../src/shared/events/DomainEventBus.js';
import { PricingService } from '../../../../src/modules/pricing/pricing.service.js';
import type { PublicEvent } from '../../../../src/modules/events/event.types.js';
import {
  InMemoryBookingRepository,
  InMemorySeatLockRepository,
} from '../../../helpers/bookingFakes.js';
import {
  admin,
  attendee,
  buildCatalog,
  type CatalogServices,
  eventInput,
  HOLD_POLICY,
  inDays,
  organizer,
  smallTheater,
} from '../../../helpers/catalog.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const rival: AuthPrincipal = { userId: '0000000000000000000000b1', role: 'ATTENDEE' };

describe('BookingService', () => {
  let c: CatalogServices;
  let bookings: InMemoryBookingRepository;
  let locks: InMemorySeatLockRepository;
  let service: BookingService;
  let event: PublicEvent;

  const hold = (who: AuthPrincipal, seatIds: string[], eventId = event.id) =>
    service.hold(who, { eventId, seatIds });

  beforeEach(async () => {
    c = buildCatalog();
    bookings = new InMemoryBookingRepository();
    locks = new InMemorySeatLockRepository();
    service = new BookingService(
      bookings,
      locks,
      c.events,
      c.venues,
      new PricingService(c.events, locks, c.clock),
      c.clock,
      HOLD_POLICY,
    );
    const venue = await c.venueService.create(organizer, {
      name: 'Cairo Opera House',
      city: 'Cairo',
      address: 'Zamalek',
      layout: smallTheater,
    });
    event = await c.eventService.create(organizer, eventInput(venue.id));
  });

  describe('hold', () => {
    it('holds seats with prices fixed per seat type and a 10-minute window', async () => {
      const booking = await hold(attendee, ['ORC-A-1', 'ORC-C-1', 'BAL-D-2']);

      expect(booking).toMatchObject({
        status: 'HELD',
        userId: attendee.userId,
        currency: 'EGP',
        total: 90_000 + 50_000 + 150_000,
        heldAt: c.clock.now().toISOString(),
        expiresAt: new Date(c.clock.now().getTime() + 10 * MINUTE).toISOString(),
        actions: ['confirm', 'cancel'],
        event: { id: event.id, title: 'Cairo Jazz Night', venueName: 'Cairo Opera House' },
      });
      expect(booking.seats[2]).toMatchObject({ sectionKind: 'BALCONY', sectionIndex: 1 });
      expect(booking.seats.map((s) => [s.seatId, s.category, s.price, s.row])).toEqual([
        ['ORC-A-1', 'PREMIUM', 90_000, 'A'],
        ['ORC-C-1', 'ACCESSIBLE', 50_000, 'C'], // falls back to STANDARD
        ['BAL-D-2', 'VIP', 150_000, 'D'],
      ]);
      await expect(service.availability(event.id, attendee)).resolves.toEqual({
        eventId: event.id,
        held: ['BAL-D-2', 'ORC-A-1', 'ORC-C-1'],
        sold: [],
        mine: ['BAL-D-2', 'ORC-A-1', 'ORC-C-1'],
      });
    });

    it('charges the dynamic price at the moment of the hold and keeps it', async () => {
      const surge = await c.eventService.create(
        organizer,
        eventInput(event.venue.id, {
          startsAt: inDays(20),
          endsAt: inDays(20, 22),
          pricing: {
            currency: 'EGP',
            tiers: { STANDARD: 50_000 },
            strategy: { type: 'DEMAND', steps: [{ occupancy: 0.1, adjustmentBps: 2_000 }] },
          },
        }),
      );
      // Capacity 30: the first 3 seats (10 %) still sell at the base price.
      const first = await hold(attendee, ['ORC-B-1', 'ORC-B-2', 'ORC-B-3'], surge.id);
      expect(first.seats.map((s) => [s.basePrice, s.price])).toEqual([
        [50_000, 50_000],
        [50_000, 50_000],
        [50_000, 50_000],
      ]);
      const second = await hold(rival, ['ORC-B-5'], surge.id);
      expect(second.seats[0]).toMatchObject({ basePrice: 50_000, price: 60_000 });
      expect(second.total).toBe(60_000);
      // The first buyer's price does not move after the fact.
      expect((await service.get(attendee, first.id)).total).toBe(150_000);
    });

    it('never gives a held seat to someone else, and leaves no booking behind', async () => {
      await hold(attendee, ['ORC-A-1', 'ORC-A-2']);

      await expect(hold(rival, ['ORC-A-2', 'ORC-A-3'])).rejects.toMatchObject({
        code: 'SEATS_UNAVAILABLE',
        details: { seatIds: ['ORC-A-2'] },
      });
      expect(bookings.bookings.size).toBe(1);
      // All or nothing: the free seat in the failed request was not kept.
      const seen = await service.availability(event.id, rival);
      expect(seen).toMatchObject({ held: ['ORC-A-1', 'ORC-A-2'], mine: [] });
    });

    it('lets two buyers race for one seat with exactly one winner', async () => {
      const results = await Promise.allSettled([
        hold(attendee, ['ORC-B-4']),
        hold(rival, ['ORC-B-4']),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
      expect(bookings.bookings.size).toBe(1);
    });

    it('clamps the hold so it never outlives the event start', async () => {
      const soon = await c.eventService.create(
        organizer,
        eventInput(event.venue.id, {
          startsAt: new Date(c.clock.now().getTime() + 4 * MINUTE),
          endsAt: new Date(c.clock.now().getTime() + 2 * HOUR),
        }),
      );
      const booking = await hold(attendee, ['ORC-A-1'], soon.id);
      expect(booking.expiresAt).toBe(soon.startsAt);
    });

    it('rejects too many seats, unknown seats and a second running hold', async () => {
      await expect(
        hold(attendee, [
          'ORC-B-1',
          'ORC-B-2',
          'ORC-B-3',
          'ORC-B-4',
          'ORC-B-5',
          'ORC-B-6',
          'ORC-B-7',
        ]),
      ).rejects.toMatchObject({ code: 'HOLD_LIMIT_EXCEEDED', details: { max: 6 } });
      await expect(hold(attendee, ['ORC-A-1', 'ZZZ-9-9'])).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        message: expect.stringContaining('ZZZ-9-9'),
      });

      const first = await hold(attendee, ['ORC-A-1']);
      await expect(hold(attendee, ['ORC-A-2'])).rejects.toMatchObject({
        code: 'HOLD_ALREADY_ACTIVE',
        details: { bookingId: first.id },
      });
      // Once the first hold has run out a new one is fine.
      c.clock.advance(10 * MINUTE);
      await expect(hold(attendee, ['ORC-A-2'])).resolves.toMatchObject({ status: 'HELD' });
    });

    it('only sells published events that have not started', async () => {
      const draft = await c.eventService.create(
        organizer,
        eventInput(event.venue.id, {
          publish: false,
          startsAt: new Date('2026-12-30T18:00:00Z'),
          endsAt: new Date('2026-12-30T20:00:00Z'),
        }),
      );
      await expect(hold(attendee, ['ORC-A-1'], draft.id)).rejects.toMatchObject({
        code: 'EVENT_NOT_BOOKABLE',
        details: { status: 'DRAFT' },
      });

      await c.eventService.cancel(organizer, event.id);
      await expect(hold(attendee, ['ORC-A-1'])).rejects.toMatchObject({
        code: 'EVENT_NOT_BOOKABLE',
      });
      await expect(hold(attendee, ['ORC-A-1'], 'ffffffffffffffffffffffff')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('removes the booking again when locking fails unexpectedly', async () => {
      locks.failNextAcquire = new Error('database down');
      await expect(hold(attendee, ['ORC-A-1'])).rejects.toThrow('database down');
      expect(bookings.bookings.size).toBe(0);
    });

    it('takes over seats whose hold expired', async () => {
      await hold(attendee, ['ORC-A-1']);
      c.clock.advance(10 * MINUTE);

      await expect(hold(rival, ['ORC-A-1'])).resolves.toMatchObject({ status: 'HELD' });
    });
  });

  describe('confirm', () => {
    it('sells the held seats', async () => {
      const held = await hold(attendee, ['ORC-A-1', 'ORC-A-2']);
      c.clock.advance(9 * MINUTE);

      const confirmed = await service.confirm(attendee, held.id);

      expect(confirmed).toMatchObject({
        status: 'CONFIRMED',
        confirmedAt: c.clock.now().toISOString(),
        actions: ['cancel'],
      });
      const seats = await service.availability(event.id);
      expect(seats).toMatchObject({ held: [], sold: ['ORC-A-1', 'ORC-A-2'] });
    });

    it('fails once the hold has expired, and the booking then reads as EXPIRED', async () => {
      const held = await hold(attendee, ['ORC-A-1']);
      c.clock.advance(10 * MINUTE);

      await expect(service.confirm(attendee, held.id)).rejects.toMatchObject({
        code: 'BOOKING_EXPIRED',
      });
      await expect(service.get(attendee, held.id)).resolves.toMatchObject({
        status: 'EXPIRED',
        expiredAt: c.clock.now().toISOString(),
        actions: [],
      });
      expect(locks.locks.size).toBe(0);
    });

    it('expires the booking instead of selling when a seat lock was lost', async () => {
      const held = await hold(attendee, ['ORC-A-1', 'ORC-A-2']);
      locks.steal(event.id, 'ORC-A-2', 'b-someone-else');

      await expect(service.confirm(attendee, held.id)).rejects.toMatchObject({
        code: 'BOOKING_EXPIRED',
      });
      expect(bookings.bookings.get(held.id)?.status).toBe('EXPIRED');
      const seats = await service.availability(event.id);
      expect(seats.sold).toEqual([]);
      expect(seats.held).toEqual(['ORC-A-2']); // still the other booking's
    });

    it('lets only one of two simultaneous confirmations win', async () => {
      const held = await hold(attendee, ['ORC-A-1']);

      const results = await Promise.allSettled([
        service.confirm(attendee, held.id),
        service.confirm(attendee, held.id),
      ]);

      expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
      const loser = results.find((r) => r.status === 'rejected');
      expect(loser?.reason).toMatchObject({ code: 'INVALID_STATUS_TRANSITION' });
      expect(bookings.bookings.get(held.id)?.version).toBe(1);
    });

    it('is for the buyer only; others cannot even see the booking', async () => {
      const held = await hold(attendee, ['ORC-A-1']);

      await expect(service.confirm(rival, held.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(service.get(rival, held.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(service.confirm(admin, held.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.get(admin, held.id)).resolves.toMatchObject({ id: held.id });
    });
  });

  describe('cancel', () => {
    it('releases a hold so the seats are free again', async () => {
      const held = await hold(attendee, ['ORC-A-1']);

      await expect(service.cancel(attendee, held.id)).resolves.toMatchObject({
        status: 'CANCELLED',
        actions: [],
      });
      await expect(hold(rival, ['ORC-A-1'])).resolves.toMatchObject({ status: 'HELD' });
    });

    it('cancels confirmed bookings only before the cut-off', async () => {
      const first = await hold(attendee, ['ORC-A-1']);
      await service.confirm(attendee, first.id);
      await expect(service.cancel(attendee, first.id)).resolves.toMatchObject({
        status: 'CANCELLED',
      });
      expect(locks.locks.size).toBe(0);

      const second = await hold(attendee, ['ORC-A-2']);
      await service.confirm(attendee, second.id);
      // The event starts 10 days after the clock's start; move into the last 24h.
      c.clock.advance(9.5 * 24 * HOUR);
      await expect(service.cancel(attendee, second.id)).rejects.toMatchObject({
        code: 'BOOKING_NOT_CANCELLABLE',
      });
    });

    it('can be done by an admin, and not twice', async () => {
      const held = await hold(attendee, ['ORC-A-1']);
      await service.cancel(admin, held.id);
      await expect(service.cancel(attendee, held.id)).rejects.toMatchObject({
        code: 'INVALID_STATUS_TRANSITION',
      });
    });
  });

  describe('domain events', () => {
    let bus: DomainEventBus<BookingEventMap>;
    let seen: string[];

    beforeEach(() => {
      bus = new DomainEventBus<BookingEventMap>();
      seen = [];
      bus.subscribe('seats.changed', (e) => {
        seen.push(`seats:${e.status}:${e.seatIds.join(',')}`);
      });
      bus.subscribe('booking.confirmed', ({ booking }) => {
        seen.push(`confirmed:${booking.status}`);
      });
      bus.subscribe('booking.cancelled', ({ booking, previousStatus }) => {
        seen.push(`cancelled:${previousStatus}->${booking.status}`);
      });
      bus.subscribe('booking.expired', ({ booking }) => {
        seen.push(`expired:${booking.status}`);
      });
      service = new BookingService(
        bookings,
        locks,
        c.events,
        c.venues,
        new PricingService(c.events, locks, c.clock),
        c.clock,
        HOLD_POLICY,
        bus,
      );
    });

    it('publishes held, sold and freed seats with the lifecycle step behind them', async () => {
      const held = await hold(attendee, ['ORC-A-1', 'ORC-A-2']);
      await service.confirm(attendee, held.id);
      await service.cancel(attendee, held.id);

      expect(seen).toEqual([
        'seats:HELD:ORC-A-1,ORC-A-2',
        'seats:SOLD:ORC-A-1,ORC-A-2',
        'confirmed:CONFIRMED',
        'seats:FREE:ORC-A-1,ORC-A-2',
        'cancelled:CONFIRMED->CANCELLED',
      ]);
    });

    it('publishes releases and expiries of holds', async () => {
      const first = await hold(attendee, ['ORC-A-1']);
      await service.cancel(attendee, first.id);
      await hold(rival, ['ORC-A-2']);
      c.clock.advance(11 * MINUTE);
      await service.expireDueHolds();

      expect(seen).toEqual([
        'seats:HELD:ORC-A-1',
        'seats:FREE:ORC-A-1',
        'cancelled:HELD->CANCELLED',
        'seats:HELD:ORC-A-2',
        'seats:FREE:ORC-A-2',
        'expired:EXPIRED',
      ]);
    });

    it('names the event, booking and buyer on seat changes', async () => {
      const changes: SeatsChanged[] = [];
      bus.subscribe('seats.changed', (e) => {
        changes.push(e);
      });
      const held = await hold(attendee, ['ORC-A-1']);
      expect(changes).toEqual([
        {
          eventId: event.id,
          bookingId: held.id,
          userId: attendee.userId,
          seatIds: ['ORC-A-1'],
          status: 'HELD',
          at: c.clock.now(),
        },
      ]);
    });

    it('publishes nothing when a hold fails', async () => {
      await hold(attendee, ['ORC-A-1']);
      seen.length = 0;
      await expect(hold(rival, ['ORC-A-1'])).rejects.toMatchObject({ code: 'SEATS_UNAVAILABLE' });
      expect(seen).toEqual([]);
    });

    it('cannot be broken by a failing observer', async () => {
      bus.subscribe('seats.changed', () => Promise.reject(new Error('observer down')));
      const held = await hold(attendee, ['ORC-A-1']);
      await expect(service.cancel(attendee, held.id)).resolves.toMatchObject({
        status: 'CANCELLED',
      });
    });
  });

  describe('expireDueHolds', () => {
    it('expires only holds that ran out and frees their seats', async () => {
      const a = await hold(attendee, ['ORC-A-1']);
      const b = await hold(rival, ['ORC-A-2']);
      await service.confirm(rival, b.id);
      c.clock.advance(5 * MINUTE);
      const other = await c.eventService.create(
        organizer,
        eventInput(event.venue.id, {
          startsAt: new Date('2026-12-25T18:00:00Z'),
          endsAt: new Date('2026-12-25T20:00:00Z'),
        }),
      );
      const late = await hold(attendee, ['ORC-A-1'], other.id);
      c.clock.advance(5 * MINUTE);

      await expect(service.expireDueHolds()).resolves.toEqual({ expired: 1, skipped: 0 });

      expect(bookings.bookings.get(a.id)?.status).toBe('EXPIRED');
      expect(bookings.bookings.get(b.id)?.status).toBe('CONFIRMED');
      expect(bookings.bookings.get(late.id)?.status).toBe('HELD');
      await expect(service.availability(event.id)).resolves.toMatchObject({
        held: [],
        sold: ['ORC-A-2'],
      });
      await expect(service.expireDueHolds()).resolves.toEqual({ expired: 0, skipped: 0 });
    });

    it('skips holds another worker changed in the meantime', async () => {
      const held = await hold(attendee, ['ORC-A-1']);
      c.clock.advance(11 * MINUTE);
      // Another instance expires it between our read and our write.
      const stale = await bookings.findExpiredHolds(c.clock.now(), 10);
      await bookings.transition(held.id, 0, { status: 'EXPIRED', expiredAt: c.clock.now() });
      bookings.findExpiredHolds = () => Promise.resolve(stale);

      await expect(service.expireDueHolds()).resolves.toEqual({ expired: 0, skipped: 1 });
    });
  });

  describe('listMine and availability', () => {
    it('lists the caller’s bookings newest first, filtered by status', async () => {
      const a = await hold(attendee, ['ORC-A-1']);
      await service.cancel(attendee, a.id);
      const b = await hold(attendee, ['ORC-A-2']);
      await hold(rival, ['ORC-A-3']);

      const all = await service.listMine(attendee, { page: 1, limit: 10 });
      expect(all.items.map((x) => x.id)).toEqual([b.id, a.id]);
      const held = await service.listMine(attendee, { page: 1, limit: 10, status: ['HELD'] });
      expect(held.items.map((x) => x.id)).toEqual([b.id]);
    });

    it('hides draft events from everyone but their organizer', async () => {
      const draft = await c.eventService.create(
        organizer,
        eventInput(event.venue.id, {
          publish: false,
          startsAt: new Date('2026-12-30T18:00:00Z'),
          endsAt: new Date('2026-12-30T20:00:00Z'),
        }),
      );
      await expect(service.availability(draft.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(service.availability(draft.id, attendee)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(service.availability(draft.id, organizer)).resolves.toMatchObject({
        held: [],
      });
    });
  });
});
