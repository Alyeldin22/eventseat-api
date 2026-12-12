import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/modules/users/user.types.js';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const API = '/api/v1';
const STARTS_AT = '2026-12-20T18:00:00.000Z';

describe('tickets and check-in over HTTP', () => {
  let t: TestApp;
  let eventId: string;
  const bearer = (sub: string, role: Role) =>
    `Bearer ${t.auth.accessTokens.sign({ sub, role }).token}`;
  const organizer = () => bearer('0000000000000000000000a1', 'ORGANIZER');
  const rivalOrganizer = () => bearer('0000000000000000000000a2', 'ORGANIZER');
  const buyer = () => bearer('0000000000000000000000a3', 'ATTENDEE');
  const stranger = () => bearer('0000000000000000000000b1', 'ATTENDEE');

  const buy = async (seatIds: string[]): Promise<string> => {
    const held = await request(t.app)
      .post(`${API}/bookings`)
      .set('Authorization', buyer())
      .send({ eventId, seatIds })
      .expect(201);
    const id = held.body.data.id as string;
    await request(t.app)
      .post(`${API}/bookings/${id}/confirm`)
      .set('Authorization', buyer())
      .expect(200);
    return id;
  };

  const openDoors = () => {
    const target = new Date(STARTS_AT).getTime() - 60 * 60 * 1_000;
    t.auth.clock.advance(target - t.auth.clock.now().getTime());
  };

  beforeEach(async () => {
    t = buildTestApp();
    const venue = await request(t.app)
      .post(`${API}/venues`)
      .set('Authorization', organizer())
      .send({
        name: 'Tiny Club',
        city: 'Cairo',
        address: 'Downtown',
        layout: { type: 'FLAT', rows: 1, seatsPerRow: 4, aisleEvery: 0 },
      })
      .expect(201);
    const event = await request(t.app)
      .post(`${API}/events`)
      .set('Authorization', organizer())
      .send({
        title: 'Acoustic Session',
        category: 'CONCERT',
        venueId: venue.body.data.id,
        startsAt: STARTS_AT,
        endsAt: '2026-12-20T20:00:00.000Z',
        pricing: { currency: 'EGP', tiers: { STANDARD: 10_000 } },
        publish: true,
      })
      .expect(201);
    eventId = event.body.data.id as string;
  });

  it('issues tickets at checkout and serves them to their holder with a QR code', async () => {
    const bookingId = await buy(['FLR-A-1', 'FLR-A-2']);

    const forBooking = await request(t.app)
      .get(`${API}/bookings/${bookingId}/tickets`)
      .set('Authorization', buyer())
      .expect(200);
    expect(forBooking.body.data).toHaveLength(2);
    expect(forBooking.body.data[0]).toMatchObject({
      bookingId,
      status: 'VALID',
      seat: { seatId: 'FLR-A-1', row: 'A', number: 1 },
      event: { id: eventId, title: 'Acoustic Session', startsAt: STARTS_AT },
    });

    const mine = await request(t.app)
      .get(`${API}/tickets/mine?status=VALID`)
      .set('Authorization', buyer())
      .expect(200);
    expect(mine.body.meta.pagination).toMatchObject({ total: 2, page: 1 });

    const ticketId = mine.body.data[0].id as string;
    const one = await request(t.app)
      .get(`${API}/tickets/${ticketId}`)
      .set('Authorization', buyer())
      .expect(200);
    expect(one.headers['cache-control']).toBe('private, no-store');
    expect(one.body.data.qrPayload).toBe(t.tickets.codec.encode(ticketId));
    expect(one.body.data.qrDataUrl).toMatch(/^data:image\/png;base64,/);

    await request(t.app)
      .get(`${API}/tickets/${ticketId}`)
      .set('Authorization', stranger())
      .expect(404);
    await request(t.app).get(`${API}/tickets/mine`).expect(401);
    await request(t.app)
      .get(`${API}/tickets/mine?status=LOST`)
      .set('Authorization', buyer())
      .expect(422);
  });

  it('checks a ticket in once and keeps the door totals', async () => {
    const bookingId = await buy(['FLR-A-1', 'FLR-A-2']);
    const [ticket] = await t.tickets.tickets.findByBooking(bookingId);
    openDoors();

    const scanned = await request(t.app)
      .post(`${API}/events/${eventId}/check-in`)
      .set('Authorization', organizer())
      .send({ code: t.tickets.codec.encode(ticket!.id) })
      .expect(200);
    expect(scanned.body.data).toMatchObject({
      ticket: { id: ticket!.id, status: 'CHECKED_IN' },
      summary: { issued: 2, checkedIn: 1, remaining: 1, voided: 0 },
    });

    const again = await request(t.app)
      .post(`${API}/events/${eventId}/check-in`)
      .set('Authorization', organizer())
      .send({ code: ticket!.shortCode })
      .expect(409);
    expect(again.body.error.code).toBe('TICKET_ALREADY_CHECKED_IN');

    const summary = await request(t.app)
      .get(`${API}/events/${eventId}/check-in`)
      .set('Authorization', organizer())
      .expect(200);
    expect(summary.body.data).toMatchObject({ checkedIn: 1, remaining: 1 });
  });

  it('explains every rejection with a stable code', async () => {
    await buy(['FLR-A-1']);
    const scan = (code: unknown, auth = organizer()) =>
      request(t.app)
        .post(`${API}/events/${eventId}/check-in`)
        .set('Authorization', auth)
        .send({ code });

    expect((await scan('ABCDE-12345')).body.error.code).toBe('CHECK_IN_CLOSED');
    openDoors();
    expect((await scan('ABCDE-12345')).body.error.code).toBe('TICKET_NOT_FOUND');
    expect((await scan('hello?')).status).toBe(422);
    expect((await scan('hello?')).body.error.code).toBe('TICKET_INVALID');
    expect((await scan('')).body.error.code).toBe('VALIDATION_ERROR');
    expect((await scan('ABCDE-12345', buyer())).status).toBe(403);
    expect((await scan('ABCDE-12345', rivalOrganizer())).status).toBe(403);
  });
});
