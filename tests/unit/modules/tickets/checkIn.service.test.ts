import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthPrincipal } from '../../../../src/modules/auth/auth.types.js';
import { CheckInService } from '../../../../src/modules/tickets/checkIn.service.js';
import { formatShortCode } from '../../../../src/modules/tickets/security/TicketCodec.js';
import type { Ticket } from '../../../../src/modules/tickets/ticket.types.js';
import {
  admin,
  attendee,
  eventInput,
  organizer,
  otherOrganizer,
} from '../../../helpers/catalog.js';
import { buildTicketing, type Ticketing } from '../../../helpers/ticketing.js';

const HOUR = 60 * 60 * 1_000;
const DOORS_OPEN_BEFORE = 6 * HOUR;
const friend: AuthPrincipal = { userId: '0000000000000000000000c2', role: 'ATTENDEE' };

describe('CheckInService', () => {
  let t: Ticketing;
  let service: CheckInService;
  let ticket: Ticket;

  /** Moves the clock to `ms` relative to the start of the event. */
  const atStart = (ms = 0) => {
    const target = new Date(t.event.startsAt).getTime() + ms;
    t.catalog.clock.advance(target - t.catalog.clock.now().getTime());
  };
  const scan = (code: string, who: AuthPrincipal = organizer, eventId = t.event.id) =>
    service.checkIn(who, eventId, code);

  beforeEach(async () => {
    t = await buildTicketing();
    service = new CheckInService(
      t.tickets,
      t.catalog.events,
      t.codec,
      t.catalog.clock,
      { opensBeforeMs: DOORS_OPEN_BEFORE },
      t.bus,
    );
    const bookingId = await t.buy(attendee, ['ORC-A-1', 'ORC-A-2']);
    [ticket] = (await t.tickets.findByBooking(bookingId)) as [Ticket];
    atStart(-HOUR);
  });

  it('admits a ticket by its QR payload and reports the door totals', async () => {
    const result = await scan(t.codec.encode(ticket.id));

    expect(result.ticket).toMatchObject({
      id: ticket.id,
      status: 'CHECKED_IN',
      checkedInAt: t.catalog.clock.now().toISOString(),
      seat: { seatId: 'ORC-A-1' },
    });
    expect(result.summary).toEqual({
      eventId: t.event.id,
      issued: 2,
      checkedIn: 1,
      remaining: 1,
      voided: 0,
      opensAt: new Date(new Date(t.event.startsAt).getTime() - DOORS_OPEN_BEFORE).toISOString(),
      closesAt: t.event.endsAt,
    });
    expect((await t.tickets.findById(ticket.id))?.checkedInBy).toBe(organizer.userId);
  });

  it('admits a ticket by its typed short code, in any format', async () => {
    const typed = formatShortCode(ticket.shortCode).toLowerCase();
    await expect(scan(` ${typed} `)).resolves.toMatchObject({ ticket: { id: ticket.id } });
  });

  it('never admits the same ticket twice', async () => {
    await scan(t.codec.encode(ticket.id));
    t.catalog.clock.advance(60_000);
    await expect(scan(t.codec.encode(ticket.id))).rejects.toMatchObject({
      code: 'TICKET_ALREADY_CHECKED_IN',
      details: { checkedInAt: new Date(t.catalog.clock.now().getTime() - 60_000).toISOString() },
    });
  });

  it('lets one of two simultaneous scans through', async () => {
    const results = await Promise.allSettled([
      scan(t.codec.encode(ticket.id)),
      scan(formatShortCode(ticket.shortCode)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('rejects tickets of cancelled bookings', async () => {
    t.catalog.clock.advance(-9 * 24 * HOUR); // back before the cancellation cut-off
    await t.bookingService.cancel(attendee, ticket.bookingId);
    atStart(-HOUR);
    await expect(scan(t.codec.encode(ticket.id))).rejects.toMatchObject({ code: 'TICKET_VOID' });
  });

  it('rejects forged codes, unknown short codes and deleted tickets', async () => {
    await expect(scan('ES1.' + ticket.id + '.forgedsignature000000')).rejects.toMatchObject({
      code: 'TICKET_INVALID',
    });
    await expect(scan('hello')).rejects.toMatchObject({ code: 'TICKET_INVALID' });
    await expect(scan('ZZZZZ-ZZZZZ')).rejects.toMatchObject({ code: 'TICKET_NOT_FOUND' });
    await expect(scan(t.codec.encode('0000000000000000000000ff'))).rejects.toMatchObject({
      code: 'TICKET_NOT_FOUND',
    });
  });

  it('rejects a ticket for another event of the same organizer', async () => {
    // Same evening, another hall: both doors are open at once.
    const hall = await t.catalog.venueService.create(organizer, {
      name: 'Small Hall',
      city: 'Cairo',
      address: 'Zamalek',
      layout: { type: 'FLAT', rows: 2, seatsPerRow: 4, aisleEvery: 2 },
    });
    const other = await t.catalog.eventService.create(
      organizer,
      eventInput(hall.id, { title: 'Oud Evening' }),
    );
    await expect(scan(t.codec.encode(ticket.id), organizer, other.id)).rejects.toMatchObject({
      code: 'TICKET_WRONG_EVENT',
      details: { eventTitle: 'Cairo Jazz Night' },
    });
    // A short code is looked up within the event, so it is simply unknown there.
    await expect(scan(ticket.shortCode, organizer, other.id)).rejects.toMatchObject({
      code: 'TICKET_NOT_FOUND',
    });
  });

  it('only opens the doors from shortly before the start until the end', async () => {
    atStart(-DOORS_OPEN_BEFORE - 1);
    await expect(scan(t.codec.encode(ticket.id))).rejects.toMatchObject({
      code: 'CHECK_IN_CLOSED',
      details: { closesAt: t.event.endsAt },
    });
    atStart(-DOORS_OPEN_BEFORE);
    await expect(scan(t.codec.encode(ticket.id))).resolves.toBeDefined();

    const [second] = (await t.tickets.findByBooking(ticket.bookingId)).slice(1);
    t.catalog.clock.advance(new Date(t.event.endsAt).getTime() - t.catalog.clock.now().getTime());
    await expect(scan(t.codec.encode(second!.id))).rejects.toMatchObject({
      code: 'CHECK_IN_CLOSED',
    });
  });

  it('is for the event organizer and admins only', async () => {
    await expect(scan(t.codec.encode(ticket.id), otherOrganizer)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(scan(t.codec.encode(ticket.id), friend)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(service.summary(otherOrganizer, t.event.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(scan(t.codec.encode(ticket.id), admin)).resolves.toBeDefined();
    await expect(scan('x', organizer, '0000000000000000000000ee')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('publishes ticket.checkedIn for observers', async () => {
    const checkedIn = vi.fn();
    t.bus.subscribe('ticket.checkedIn', checkedIn);
    await scan(t.codec.encode(ticket.id));
    expect(checkedIn).toHaveBeenCalledWith({
      ticket: expect.objectContaining({ id: ticket.id, status: 'CHECKED_IN' }) as unknown,
    });
  });

  it('summarises the door before anyone arrives', async () => {
    await expect(service.summary(organizer, t.event.id)).resolves.toMatchObject({
      issued: 2,
      checkedIn: 0,
      remaining: 2,
      voided: 0,
    });
  });
});
