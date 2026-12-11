import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/modules/users/user.types.js';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const API = '/api/v1';

describe('waitlist over HTTP', () => {
  let t: TestApp;
  let eventId: string;
  const bearer = (sub: string, role: Role) =>
    `Bearer ${t.auth.accessTokens.sign({ sub, role }).token}`;
  const organizer = () => bearer('0000000000000000000000a1', 'ORGANIZER');
  const stranger = () => bearer('0000000000000000000000a2', 'ORGANIZER');
  const buyer = () => bearer('0000000000000000000000a3', 'ATTENDEE');
  const waiter = () => bearer('0000000000000000000000b1', 'ATTENDEE');
  const waitlist = () => `${API}/events/${eventId}/waitlist`;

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

  it('offers released seats to the front of the queue automatically', async () => {
    const held = await request(t.app)
      .post(`${API}/bookings`)
      .set('Authorization', buyer())
      .send({ eventId, seatIds: ['FLR-A-1', 'FLR-A-2'] })
      .expect(201);

    const joined = await request(t.app)
      .post(waitlist())
      .set('Authorization', waiter())
      .send({ quantity: 2 })
      .expect(201);
    expect(joined.body.data).toMatchObject({
      status: 'WAITING',
      position: 1,
      quantity: 2,
      accessible: false,
    });

    await request(t.app)
      .post(`${API}/bookings/${held.body.data.id}/cancel`)
      .set('Authorization', buyer())
      .expect(200);

    const mine = await request(t.app).get(`${waitlist()}/me`).set('Authorization', waiter());
    expect(mine.status).toBe(200);
    expect(mine.body.data).toMatchObject({
      status: 'OFFERED',
      position: null,
      offeredAt: '2026-12-09T10:00:00.000Z',
      offerExpiresAt: '2026-12-09T10:30:00.000Z',
    });

    const queue = await request(t.app)
      .get(waitlist())
      .set('Authorization', organizer())
      .expect(200);
    expect(queue.body.data).toHaveLength(1);
  });

  it('refuses a second entry, and lets the buyer leave', async () => {
    await request(t.app).post(waitlist()).set('Authorization', waiter()).send({ quantity: 1 });
    const again = await request(t.app)
      .post(waitlist())
      .set('Authorization', waiter())
      .send({ quantity: 1 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('WAITLIST_ALREADY_JOINED');

    const left = await request(t.app)
      .delete(`${waitlist()}/me`)
      .set('Authorization', waiter())
      .expect(200);
    expect(left.body.data.status).toBe('LEFT');
    await request(t.app).get(`${waitlist()}/me`).set('Authorization', waiter()).expect(404);
  });

  it('validates input and requires sign-in', async () => {
    await request(t.app).post(waitlist()).send({ quantity: 1 }).expect(401);
    const bad = await request(t.app)
      .post(waitlist())
      .set('Authorization', waiter())
      .send({ quantity: 0, vip: true });
    expect(bad.status).toBe(422);
  });

  it('keeps the queue and manual promotion for the event organizer', async () => {
    await request(t.app).get(waitlist()).set('Authorization', waiter()).expect(403);
    await request(t.app).get(waitlist()).set('Authorization', stranger()).expect(403);
    await request(t.app).post(waitlist()).set('Authorization', waiter()).send({ quantity: 1 });
    const promoted = await request(t.app)
      .post(`${waitlist()}/promote`)
      .set('Authorization', organizer())
      .expect(200);
    expect(promoted.body.data).toMatchObject([{ status: 'OFFERED', quantity: 1 }]);
  });
});
