import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/modules/users/user.types.js';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const API = '/api/v1';
const MINUTE = 60_000;

describe('bookings over HTTP', () => {
  let t: TestApp;
  let eventId: string;
  const bearer = (sub: string, role: Role) =>
    `Bearer ${t.auth.accessTokens.sign({ sub, role }).token}`;
  const organizer = () => bearer('0000000000000000000000a1', 'ORGANIZER');
  const buyer = () => bearer('0000000000000000000000a3', 'ATTENDEE');
  const rival = () => bearer('0000000000000000000000b1', 'ATTENDEE');

  const holdSeats = (auth: string, seatIds: string[]) =>
    request(t.app).post(`${API}/bookings`).set('Authorization', auth).send({ eventId, seatIds });

  beforeEach(async () => {
    t = buildTestApp();
    const venue = await request(t.app)
      .post(`${API}/venues`)
      .set('Authorization', organizer())
      .send({
        name: 'Downtown Hall',
        city: 'Cairo',
        address: 'Tahrir',
        layout: { type: 'FLAT', rows: 2, seatsPerRow: 4, aisleEvery: 0 },
      })
      .expect(201);
    const event = await request(t.app)
      .post(`${API}/events`)
      .set('Authorization', organizer())
      .send({
        title: 'Stand-up Night',
        category: 'COMEDY',
        venueId: venue.body.data.id,
        startsAt: '2026-12-20T18:00:00.000Z',
        endsAt: '2026-12-20T20:00:00.000Z',
        pricing: { currency: 'EGP', tiers: { STANDARD: 25_000 } },
        publish: true,
      })
      .expect(201);
    eventId = event.body.data.id as string;
  });

  it('runs the whole flow: seat map → hold → checkout → sold', async () => {
    const seatId = 'FLR-A-1';
    const before = await request(t.app).get(`${API}/events/${eventId}/seats`).expect(200);
    expect(before.body.data).toEqual({ eventId, held: [], sold: [], mine: [] });
    expect(before.headers['cache-control']).toBe('no-store');
    expect(before.body.meta.serverTime).toBe('2026-12-09T10:00:00.000Z');

    const held = await holdSeats(buyer(), [seatId, 'FLR-A-2']);
    expect(held.status).toBe(201);
    expect(held.body.data).toMatchObject({
      status: 'HELD',
      total: 50_000,
      expiresAt: '2026-12-09T10:10:00.000Z',
      actions: ['confirm', 'cancel'],
    });
    expect(held.body.meta).toEqual({ serverTime: '2026-12-09T10:00:00.000Z' });
    const bookingId = held.body.data.id as string;

    const mine = await request(t.app)
      .get(`${API}/events/${eventId}/seats`)
      .set('Authorization', buyer())
      .expect(200);
    expect(mine.body.data).toMatchObject({ held: [seatId, 'FLR-A-2'], mine: [seatId, 'FLR-A-2'] });

    const taken = await holdSeats(rival(), [seatId]);
    expect(taken.status).toBe(409);
    expect(taken.body.error).toMatchObject({
      code: 'SEATS_UNAVAILABLE',
      details: { seatIds: [seatId] },
    });

    t.auth.clock.advance(5 * MINUTE);
    const confirmed = await request(t.app)
      .post(`${API}/bookings/${bookingId}/confirm`)
      .set('Authorization', buyer())
      .expect(200);
    expect(confirmed.body.data).toMatchObject({ status: 'CONFIRMED', actions: ['cancel'] });

    const after = await request(t.app).get(`${API}/events/${eventId}/seats`).expect(200);
    expect(after.body.data).toMatchObject({ held: [], sold: [seatId, 'FLR-A-2'] });

    const list = await request(t.app)
      .get(`${API}/bookings/mine?status=CONFIRMED`)
      .set('Authorization', buyer())
      .expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.meta.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
  });

  it('expires an unpaid hold so the seats go back on sale', async () => {
    const held = await holdSeats(buyer(), ['FLR-B-3']);
    const bookingId = held.body.data.id as string;
    t.auth.clock.advance(10 * MINUTE);

    const late = await request(t.app)
      .post(`${API}/bookings/${bookingId}/confirm`)
      .set('Authorization', buyer());
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe('BOOKING_EXPIRED');

    const read = await request(t.app)
      .get(`${API}/bookings/${bookingId}`)
      .set('Authorization', buyer())
      .expect(200);
    expect(read.body.data).toMatchObject({ status: 'EXPIRED', actions: [] });

    await holdSeats(rival(), ['FLR-B-3']).expect(201);
  });

  it('releases seats when the buyer cancels a hold', async () => {
    const held = await holdSeats(buyer(), ['FLR-A-4']);
    await request(t.app)
      .post(`${API}/bookings/${held.body.data.id}/cancel`)
      .set('Authorization', buyer())
      .expect(200);

    await holdSeats(rival(), ['FLR-A-4']).expect(201);
  });

  it('validates input and enforces the hold rules', async () => {
    await request(t.app)
      .post(`${API}/bookings`)
      .send({ eventId, seatIds: ['FLR-A-1'] })
      .expect(401);

    const dupes = await holdSeats(buyer(), ['FLR-A-1', 'FLR-A-1']);
    expect(dupes.status).toBe(422);
    expect(dupes.body.error.code).toBe('VALIDATION_ERROR');

    const empty = await holdSeats(buyer(), []);
    expect(empty.status).toBe(422);

    const unknown = await holdSeats(buyer(), ['NOPE-1']);
    expect(unknown.status).toBe(422);

    await holdSeats(buyer(), ['FLR-A-1']).expect(201);
    const again = await holdSeats(buyer(), ['FLR-A-2']);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('HOLD_ALREADY_ACTIVE');
  });

  it('keeps bookings private to their owner', async () => {
    const held = await holdSeats(buyer(), ['FLR-A-1']);
    const id = held.body.data.id as string;

    await request(t.app).get(`${API}/bookings/${id}`).set('Authorization', rival()).expect(404);
    await request(t.app)
      .post(`${API}/bookings/${id}/cancel`)
      .set('Authorization', rival())
      .expect(404);
    await request(t.app).get(`${API}/bookings/not-an-id`).set('Authorization', buyer()).expect(404);
  });

  it('returns 404 for the seats of unknown events', async () => {
    await request(t.app).get(`${API}/events/ffffffffffffffffffffffff/seats`).expect(404);
  });
});
