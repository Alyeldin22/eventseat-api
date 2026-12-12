import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/modules/users/user.types.js';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const API = '/api/v1';
const BUYER_ID = '0000000000000000000000a3';
const WAITER_ID = '0000000000000000000000b1';

describe('notifications over HTTP', () => {
  let t: TestApp;
  let eventId: string;
  const bearer = (sub: string, role: Role) =>
    `Bearer ${t.auth.accessTokens.sign({ sub, role }).token}`;
  const organizer = () => bearer('0000000000000000000000a1', 'ORGANIZER');
  const buyer = () => bearer(BUYER_ID, 'ATTENDEE');
  const waiter = () => bearer(WAITER_ID, 'ATTENDEE');

  beforeEach(async () => {
    t = buildTestApp();
    const venue = await request(t.app)
      .post(`${API}/venues`)
      .set('Authorization', organizer())
      .send({
        name: 'Tiny Club',
        city: 'Cairo',
        address: 'Downtown',
        layout: { type: 'FLAT', rows: 1, seatsPerRow: 2, aisleEvery: 0 },
      })
      .expect(201);
    const event = await request(t.app)
      .post(`${API}/events`)
      .set('Authorization', organizer())
      .send({
        title: 'Acoustic Session',
        category: 'CONCERT',
        venueId: venue.body.data.id,
        startsAt: '2026-12-20T18:00:00.000Z',
        endsAt: '2026-12-20T20:00:00.000Z',
        pricing: { currency: 'EGP', tiers: { STANDARD: 10_000 } },
        publish: true,
      })
      .expect(201);
    eventId = event.body.data.id as string;
  });

  it('notifies the buyer on checkout and pushes it to their open tabs', async () => {
    const held = await request(t.app)
      .post(`${API}/bookings`)
      .set('Authorization', buyer())
      .send({ eventId, seatIds: ['FLR-A-1'] })
      .expect(201);
    await request(t.app)
      .post(`${API}/bookings/${held.body.data.id}/confirm`)
      .set('Authorization', buyer())
      .expect(200);

    const feed = await request(t.app)
      .get(`${API}/notifications`)
      .set('Authorization', buyer())
      .expect(200);
    expect(feed.headers['cache-control']).toBe('no-store');
    expect(feed.body.meta).toMatchObject({ unread: 1, pagination: { total: 1 } });
    expect(feed.body.data[0]).toMatchObject({
      type: 'BOOKING_CONFIRMED',
      data: { bookingId: held.body.data.id, eventTitle: 'Acoustic Session', seats: 1 },
      readAt: null,
    });
    expect(t.notifications.realtime.sent).toContainEqual({
      to: `user:${BUYER_ID}`,
      message: 'notification:new',
      payload: feed.body.data[0],
    });

    const id = feed.body.data[0].id as string;
    const read = await request(t.app)
      .post(`${API}/notifications/${id}/read`)
      .set('Authorization', buyer())
      .expect(200);
    expect(read.body.data.readAt).toBe('2026-12-09T10:00:00.000Z');
    await request(t.app)
      .post(`${API}/notifications/${id}/read`)
      .set('Authorization', waiter())
      .expect(404);

    const unread = await request(t.app)
      .get(`${API}/notifications?unread=true`)
      .set('Authorization', buyer())
      .expect(200);
    expect(unread.body.data).toEqual([]);
    expect(unread.body.meta.unread).toBe(0);
  });

  it('tells a waiting buyer when released seats are offered to them', async () => {
    const held = await request(t.app)
      .post(`${API}/bookings`)
      .set('Authorization', buyer())
      .send({ eventId, seatIds: ['FLR-A-1', 'FLR-A-2'] })
      .expect(201);
    await request(t.app)
      .post(`${API}/events/${eventId}/waitlist`)
      .set('Authorization', waiter())
      .send({ quantity: 2 })
      .expect(201);
    await request(t.app)
      .post(`${API}/bookings/${held.body.data.id}/cancel`)
      .set('Authorization', buyer())
      .expect(200);

    const feed = await request(t.app)
      .get(`${API}/notifications`)
      .set('Authorization', waiter())
      .expect(200);
    expect(feed.body.data).toEqual([
      expect.objectContaining({
        type: 'WAITLIST_OFFER',
        data: {
          eventId,
          eventTitle: 'Acoustic Session',
          quantity: 2,
          offerExpiresAt: '2026-12-09T10:30:00.000Z',
        },
      }),
    ]);

    const all = await request(t.app)
      .post(`${API}/notifications/read-all`)
      .set('Authorization', waiter())
      .expect(200);
    expect(all.body.data).toEqual({ updated: 1 });
  });

  it('requires a signed-in user and a valid query', async () => {
    await request(t.app).get(`${API}/notifications`).expect(401);
    await request(t.app)
      .get(`${API}/notifications?unread=maybe`)
      .set('Authorization', buyer())
      .expect(422);
  });
});
