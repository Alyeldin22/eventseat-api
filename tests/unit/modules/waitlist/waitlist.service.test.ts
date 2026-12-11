import { beforeEach, describe, expect, it } from 'vitest';
import type { AuthPrincipal } from '../../../../src/modules/auth/auth.types.js';
import type { PublicEvent } from '../../../../src/modules/events/event.types.js';
import { WaitlistService } from '../../../../src/modules/waitlist/waitlist.service.js';
import { InMemorySeatLockRepository } from '../../../helpers/bookingFakes.js';
import {
  admin,
  attendee,
  buildCatalog,
  type CatalogServices,
  eventInput,
  organizer,
  otherOrganizer,
} from '../../../helpers/catalog.js';
import { InMemoryWaitlistRepository } from '../../../helpers/waitlistFakes.js';

const MINUTE = 60_000;
const buyer = (n: number): AuthPrincipal => ({
  userId: `0000000000000000000000${n.toString(16).padStart(2, '0')}`,
  role: 'ATTENDEE',
});

describe('WaitlistService', () => {
  let c: CatalogServices;
  let locks: InMemorySeatLockRepository;
  let entries: InMemoryWaitlistRepository;
  let service: WaitlistService;
  let event: PublicEvent;

  beforeEach(async () => {
    c = buildCatalog();
    locks = new InMemorySeatLockRepository();
    entries = new InMemoryWaitlistRepository();
    service = new WaitlistService(entries, c.events, locks, c.clock, {
      offerTtlMs: 30 * MINUTE,
      maxQuantity: 6,
    });
    const venue = await c.venueService.create(organizer, {
      name: 'Tiny Club',
      city: 'Cairo',
      address: 'Downtown',
      layout: { type: 'FLAT', rows: 1, seatsPerRow: 4, aisleEvery: 0 },
    });
    event = await c.eventService.create(organizer, eventInput(venue.id));
  });

  /** Fills the 4-seat club, one booking per seat. */
  const sellOut = async () => {
    for (let n = 1; n <= 4; n += 1) {
      await locks.acquire({
        eventId: event.id,
        seatIds: [`FLR-A-${n}`],
        bookingId: `booking-${n}`,
        userId: attendee.userId,
        expiresAt: new Date(c.clock.now().getTime() + 60 * MINUTE),
        now: c.clock.now(),
      });
    }
  };
  const join = (who: AuthPrincipal, quantity = 1, accessible = false) =>
    service.join(who, event.id, { quantity, accessible });

  describe('join', () => {
    it('queues the buyer and reports their place', async () => {
      const first = await join(buyer(1), 2);
      c.clock.advance(MINUTE);
      const second = await join(buyer(2));
      expect(first).toMatchObject({ status: 'WAITING', position: 1, quantity: 2 });
      expect(second).toMatchObject({ status: 'WAITING', position: 2, offeredAt: null });
    });

    it('puts accessible needs ahead of earlier buyers', async () => {
      await join(buyer(1));
      c.clock.advance(MINUTE);
      const accessible = await join(buyer(2), 1, true);
      expect(accessible.position).toBe(1);
      expect((await service.mine(buyer(1), event.id)).position).toBe(2);
    });

    it('allows one active entry per buyer and event', async () => {
      await join(buyer(1));
      await expect(join(buyer(1), 3)).rejects.toMatchObject({ code: 'WAITLIST_ALREADY_JOINED' });
    });

    it('lets a buyer join again after leaving', async () => {
      await join(buyer(1));
      await service.leave(buyer(1), event.id);
      await expect(join(buyer(1))).resolves.toMatchObject({ status: 'WAITING' });
    });

    it('rejects groups over the hold limit and events not on sale', async () => {
      await expect(join(buyer(1), 7)).rejects.toMatchObject({ code: 'HOLD_LIMIT_EXCEEDED' });
      await c.eventService.cancel(organizer, event.id);
      await expect(join(buyer(1))).rejects.toMatchObject({ code: 'EVENT_NOT_BOOKABLE' });
    });

    it('hides drafts and reports missing events', async () => {
      const draft = await c.eventService.create(
        organizer,
        eventInput(event.venue.id, {
          publish: false,
          startsAt: new Date('2026-12-25T18:00:00Z'),
          endsAt: new Date('2026-12-25T20:00:00Z'),
        }),
      );
      await expect(
        service.join(buyer(1), draft.id, { quantity: 1, accessible: false }),
      ).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      await expect(
        service.join(buyer(1), '0000000000000000000000ff', { quantity: 1, accessible: false }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('promote', () => {
    it('offers nothing while the event is sold out', async () => {
      await sellOut();
      await join(buyer(1));
      expect(await service.promote(event.id)).toEqual([]);
    });

    it('offers released seats in queue order with a time limit', async () => {
      await sellOut();
      await join(buyer(1), 2);
      c.clock.advance(MINUTE);
      await join(buyer(2), 1);
      c.clock.advance(MINUTE);
      await join(buyer(3), 1);

      await locks.release('booking-1');
      await locks.release('booking-2');
      const offered = await service.promote(event.id);

      expect(offered.map((e) => e.userId)).toEqual([buyer(1).userId]);
      expect(offered[0]).toMatchObject({
        status: 'OFFERED',
        offeredAt: c.clock.now(),
        offerExpiresAt: new Date(c.clock.now().getTime() + 30 * MINUTE),
      });
      // The two free seats are promised; a second run offers nothing more.
      expect(await service.promote(event.id)).toEqual([]);
      expect((await service.mine(buyer(2), event.id)).position).toBe(1);
    });

    it('passes over a group that does not fit and serves a smaller one', async () => {
      await sellOut();
      await join(buyer(1), 3);
      c.clock.advance(MINUTE);
      await join(buyer(2), 1);
      await locks.release('booking-4');

      const offered = await service.promote(event.id);
      expect(offered.map((e) => e.userId)).toEqual([buyer(2).userId]);
      expect(await service.mine(buyer(1), event.id)).toMatchObject({
        status: 'WAITING',
        position: 1,
      });
    });

    it('frees promised seats again when an offer expires', async () => {
      await sellOut();
      await join(buyer(1));
      c.clock.advance(MINUTE);
      await join(buyer(2));
      await locks.release('booking-1');
      await service.promote(event.id);

      c.clock.advance(31 * MINUTE);
      expect((await service.mine(buyer(2), event.id)).position).toBe(1);
      const next = await service.promote(event.id);
      expect(next.map((e) => e.userId)).toEqual([buyer(2).userId]);
      await expect(service.mine(buyer(1), event.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect([...entries.entries.values()].find((e) => e.userId === buyer(1).userId)?.status).toBe(
        'EXPIRED',
      );
    });

    it('does nothing for missing, cancelled or past events', async () => {
      expect(await service.promote('0000000000000000000000ff')).toEqual([]);
      await join(buyer(1));
      c.clock.advance(11 * 24 * 60 * MINUTE);
      expect(await service.promote(event.id)).toEqual([]);
    });
  });

  describe('leave', () => {
    it('leaves the queue and moves everyone behind up', async () => {
      await join(buyer(1));
      c.clock.advance(MINUTE);
      await join(buyer(2));
      const left = await service.leave(buyer(1), event.id);
      expect(left).toMatchObject({ status: 'LEFT', position: null });
      expect((await service.mine(buyer(2), event.id)).position).toBe(1);
    });

    it('can give up an offer', async () => {
      await join(buyer(1));
      await service.promote(event.id);
      await expect(service.leave(buyer(1), event.id)).resolves.toMatchObject({ status: 'LEFT' });
    });

    it('reports when the buyer is not on the list', async () => {
      await expect(service.leave(buyer(1), event.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('organizer views', () => {
    it('lists offers first, then the queue with positions', async () => {
      await sellOut();
      await join(buyer(1));
      c.clock.advance(MINUTE);
      await join(buyer(2));
      c.clock.advance(MINUTE);
      await join(buyer(3), 1, true);
      await locks.release('booking-1');
      await service.promote(event.id);

      const queue = await service.queue(organizer, event.id);
      expect(queue.map((e) => [e.userId, e.status, e.position])).toEqual([
        [buyer(3).userId, 'OFFERED', null],
        [buyer(1).userId, 'WAITING', 1],
        [buyer(2).userId, 'WAITING', 2],
      ]);
      await expect(service.queue(admin, event.id)).resolves.toHaveLength(3);
    });

    it('lets the organizer run a promotion and keeps others out', async () => {
      await join(buyer(1));
      const offers = await service.promoteAs(organizer, event.id);
      expect(offers).toMatchObject([{ userId: buyer(1).userId, status: 'OFFERED' }]);
      await expect(service.queue(otherOrganizer, event.id)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await expect(service.promoteAs(otherOrganizer, event.id)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      await expect(service.queue(organizer, '0000000000000000000000ff')).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });
  });
});
