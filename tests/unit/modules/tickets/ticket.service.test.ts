import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../../../../src/modules/auth/auth.types.js';
import { admin, attendee } from '../../../helpers/catalog.js';
import { scriptedShortCodes } from '../../../helpers/ticketFakes.js';
import { buildTicketing, type Ticketing } from '../../../helpers/ticketing.js';

const MINUTE = 60_000;
const stranger: AuthPrincipal = { userId: '0000000000000000000000c1', role: 'ATTENDEE' };

describe('TicketService', () => {
  let t: Ticketing;

  beforeEach(async () => {
    t = await buildTicketing();
  });

  describe('issuing (TicketIssuer observer)', () => {
    it('issues one ticket per seat as soon as a booking is confirmed', async () => {
      const bookingId = await t.buy(attendee, ['ORC-A-1', 'BAL-D-2']);

      const tickets = await t.tickets.findByBooking(bookingId);
      expect(tickets).toHaveLength(2);
      expect(tickets.map((x) => x.seat.seatId)).toEqual(['BAL-D-2', 'ORC-A-1']);
      expect(tickets[0]).toMatchObject({
        bookingId,
        userId: attendee.userId,
        status: 'VALID',
        event: { id: t.event.id, title: 'Cairo Jazz Night', venueName: 'Cairo Opera House' },
        seat: { seatId: 'BAL-D-2', row: 'D', number: 2, category: 'VIP' },
        issuedAt: t.catalog.clock.now(),
      });
      expect(new Set(tickets.map((x) => x.shortCode)).size).toBe(2);
    });

    it('issues nothing for holds, releases or expiries', async () => {
      const held = await t.bookingService.hold(attendee, {
        eventId: t.event.id,
        seatIds: ['ORC-A-1'],
      });
      await t.bookingService.cancel(attendee, held.id);
      await t.bookingService.hold(attendee, { eventId: t.event.id, seatIds: ['ORC-A-2'] });
      t.catalog.clock.advance(11 * MINUTE);
      await t.bookingService.expireDueHolds();
      expect(t.tickets.tickets.size).toBe(0);
    });

    it('voids unused tickets when a confirmed booking is cancelled', async () => {
      const bookingId = await t.buy(attendee, ['ORC-A-1', 'ORC-A-2']);
      t.catalog.clock.advance(MINUTE);
      await t.bookingService.cancel(attendee, bookingId);

      const tickets = await t.tickets.findByBooking(bookingId);
      expect(tickets.map((x) => x.status)).toEqual(['VOID', 'VOID']);
      expect(tickets[0]!.voidedAt).toEqual(t.catalog.clock.now());
    });

    it('publishes tickets.issued once, from the call that created them', async () => {
      const issued = vi.fn();
      t.bus.subscribe('tickets.issued', issued);
      const bookingId = await t.buy(attendee, ['ORC-A-1']);
      await t.ticketService.forBooking(attendee, bookingId);

      expect(issued).toHaveBeenCalledTimes(1);
      expect(issued).toHaveBeenCalledWith(
        expect.objectContaining({ bookingId, userId: attendee.userId }),
      );
    });
  });

  describe('issueForBooking', () => {
    it('is idempotent and fills in seats that are missing', async () => {
      const bookingId = await t.buy(attendee, ['ORC-A-1', 'ORC-A-2']);
      const first = [...t.tickets.tickets.values()].find((x) => x.seat.seatId === 'ORC-A-2')!;
      t.tickets.tickets.delete(first.id);

      const booking = (await t.bookings.findById(bookingId))!;
      const again = await t.ticketService.issueForBooking(booking);
      const thrice = await t.ticketService.issueForBooking(booking);

      expect(again.map((x) => x.seat.seatId)).toEqual(['ORC-A-1', 'ORC-A-2']);
      expect(thrice.map((x) => x.id)).toEqual(again.map((x) => x.id));
      expect(t.tickets.tickets.size).toBe(2);
    });

    it('retries with fresh short codes after a collision', async () => {
      t = await buildTicketing({
        shortCodes: scriptedShortCodes(['AAAAA11111', 'AAAAA11111', 'BBBBB22222']),
      });
      await t.buy(attendee, ['ORC-A-1']);
      const second = await t.buy(stranger, ['ORC-A-2']);

      const [ticket] = await t.tickets.findByBooking(second);
      expect(ticket?.shortCode).toBe('BBBBB22222');
    });

    it('gives up after repeated collisions', async () => {
      t = await buildTicketing({ shortCodes: scriptedShortCodes(['AAAAA11111']) });
      await t.buy(attendee, ['ORC-A-1']);
      const held = await t.bookingService.hold(stranger, {
        eventId: t.event.id,
        seatIds: ['ORC-A-2'],
      });
      await t.bookingService.confirm(stranger, held.id);
      const booking = (await t.bookings.findById(held.id))!;
      await expect(t.ticketService.issueForBooking(booking)).rejects.toMatchObject({
        code: 11_000,
      });
    });

    it('does not issue for a booking that is not confirmed', async () => {
      const held = await t.bookingService.hold(attendee, {
        eventId: t.event.id,
        seatIds: ['ORC-A-1'],
      });
      const booking = (await t.bookings.findById(held.id))!;
      await expect(t.ticketService.issueForBooking(booking)).resolves.toEqual([]);
    });
  });

  describe('reading', () => {
    it('lists the holder’s tickets with display codes, filtered by status', async () => {
      const bookingId = await t.buy(attendee, ['ORC-A-1', 'ORC-A-2']);
      await t.buy(stranger, ['ORC-B-1']);

      const page = await t.ticketService.listMine(attendee, { page: 1, limit: 20 });
      expect(page.total).toBe(2);
      expect(page.items[0]).toMatchObject({
        bookingId,
        status: 'VALID',
        event: { id: t.event.id, startsAt: t.event.startsAt },
      });
      expect(page.items[0]!.shortCode).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
      expect(page.items[0]).not.toHaveProperty('userId');

      const voided = await t.ticketService.listMine(attendee, {
        page: 1,
        limit: 20,
        status: ['VOID'],
      });
      expect(voided.total).toBe(0);
    });

    it('shows one ticket with a QR code that check-in accepts', async () => {
      const bookingId = await t.buy(attendee, ['ORC-A-1']);
      const [ticket] = await t.tickets.findByBooking(bookingId);

      const mine = await t.ticketService.getMine(attendee, ticket!.id);
      expect(mine.qrPayload).toBe(t.codec.encode(ticket!.id));
      expect(t.codec.decode(mine.qrPayload)).toEqual({ kind: 'signed', ticketId: ticket!.id });
      expect(mine.qrDataUrl).toBe(
        `data:image/png;base64,${Buffer.from(mine.qrPayload).toString('base64')}`,
      );
      await expect(t.ticketService.getMine(admin, ticket!.id)).resolves.toMatchObject({
        id: ticket!.id,
      });
    });

    it('hides other people’s tickets and bookings behind a 404', async () => {
      const bookingId = await t.buy(attendee, ['ORC-A-1']);
      const [ticket] = await t.tickets.findByBooking(bookingId);
      await expect(t.ticketService.getMine(stranger, ticket!.id)).rejects.toMatchObject({
        code: 'TICKET_NOT_FOUND',
      });
      await expect(t.ticketService.getMine(attendee, 'missing')).rejects.toMatchObject({
        code: 'TICKET_NOT_FOUND',
      });
      await expect(t.ticketService.forBooking(stranger, bookingId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('returns the tickets of a booking, healing a missed issue', async () => {
      const bookingId = await t.buy(attendee, ['ORC-A-1', 'ORC-A-2']);
      t.tickets.tickets.clear();
      const tickets = await t.ticketService.forBooking(attendee, bookingId);
      expect(tickets.map((x) => x.seat.seatId)).toEqual(['ORC-A-1', 'ORC-A-2']);
    });
  });
});
