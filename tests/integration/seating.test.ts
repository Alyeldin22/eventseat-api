import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/modules/users/user.types.js';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const API = '/api/v1';

describe('pricing and best seats over HTTP', () => {
  let t: TestApp;
  let eventId: string;
  let venueId: string;
  const bearer = (sub: string, role: Role) =>
    `Bearer ${t.auth.accessTokens.sign({ sub, role }).token}`;
  const organizer = () => bearer('0000000000000000000000a1', 'ORGANIZER');
  const buyer = () => bearer('0000000000000000000000a3', 'ATTENDEE');

  const createEvent = (body: Record<string, unknown>) =>
    request(t.app)
      .post(`${API}/events`)
      .set('Authorization', organizer())
      .send({
        title: 'Stand-up Night',
        category: 'COMEDY',
        venueId,
        startsAt: '2026-12-20T18:00:00.000Z',
        endsAt: '2026-12-20T20:00:00.000Z',
        pricing: { currency: 'EGP', tiers: { STANDARD: 20_000 } },
        publish: true,
        ...body,
      });

  beforeEach(async () => {
    t = buildTestApp();
    const venue = await request(t.app)
      .post(`${API}/venues`)
      .set('Authorization', organizer())
      .send({
        name: 'Downtown Hall',
        city: 'Cairo',
        address: 'Tahrir',
        // 2 rows of 8 seats, an aisle after every 4.
        layout: { type: 'FLAT', rows: 2, seatsPerRow: 8, aisleEvery: 4 },
      })
      .expect(201);
    venueId = venue.body.data.id as string;
    eventId = (
      await createEvent({
        pricing: {
          currency: 'EGP',
          tiers: { STANDARD: 20_000 },
          strategy: { type: 'DEMAND', steps: [{ occupancy: 0.25, adjustmentBps: 1_500 }] },
        },
      }).expect(201)
    ).body.data.id as string;
  });

  describe('GET /events/:id/pricing', () => {
    it('returns the current price list with the strategy and its adjustments', async () => {
      const before = await request(t.app).get(`${API}/events/${eventId}/pricing`).expect(200);
      expect(before.headers['cache-control']).toBe('no-store');
      expect(before.body.data).toEqual({
        eventId,
        currency: 'EGP',
        strategy: { type: 'DEMAND', steps: [{ occupancy: 0.25, adjustmentBps: 1_500 }] },
        occupancy: 0,
        quotedAt: '2026-12-09T10:00:00.000Z',
        tiers: [{ category: 'STANDARD', basePrice: 20_000, price: 20_000, adjustments: [] }],
      });

      await request(t.app)
        .post(`${API}/bookings`)
        .set('Authorization', buyer())
        .send({ eventId, seatIds: ['FLR-A-1', 'FLR-A-2', 'FLR-A-3', 'FLR-A-4'] })
        .expect(201);

      const after = await request(t.app).get(`${API}/events/${eventId}/pricing`).expect(200);
      expect(after.body.data.occupancy).toBe(0.25);
      expect(after.body.data.tiers[0]).toEqual({
        category: 'STANDARD',
        basePrice: 20_000,
        price: 23_000,
        adjustments: [{ code: 'DEMAND', basisPoints: 1_500 }],
      });
    });

    it('defaults events created without a strategy to fixed pricing', async () => {
      const fixed = await createEvent({
        startsAt: '2026-12-21T18:00:00.000Z',
        endsAt: '2026-12-21T20:00:00.000Z',
      }).expect(201);
      expect(fixed.body.data.pricing.strategy).toEqual({ type: 'FIXED' });
    });

    it('rejects an invalid strategy with a validation error', async () => {
      const res = await createEvent({
        startsAt: '2026-12-22T18:00:00.000Z',
        endsAt: '2026-12-22T20:00:00.000Z',
        pricing: {
          currency: 'EGP',
          tiers: { STANDARD: 1 },
          strategy: { type: 'EARLY_BIRD', daysBefore: 0, discountBps: 100 },
        },
      });
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 404 for a draft seen by someone else', async () => {
      const draft = await createEvent({
        publish: false,
        startsAt: '2026-12-23T18:00:00.000Z',
        endsAt: '2026-12-23T20:00:00.000Z',
      }).expect(201);
      await request(t.app).get(`${API}/events/${draft.body.data.id}/pricing`).expect(404);
    });
  });

  describe('GET /events/:id/best-seats', () => {
    it('suggests the best block per row, never across an aisle', async () => {
      const res = await request(t.app)
        .get(`${API}/events/${eventId}/best-seats`)
        .query({ quantity: 4 })
        .expect(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.body.data).toMatchObject({ eventId, quantity: 4, currency: 'EGP' });
      const suggestions = res.body.data.suggestions as {
        seats: { seatId: string; price: number }[];
        total: number;
        score: number;
      }[];
      expect(suggestions).toHaveLength(2);
      // Each half of a row sits between an aisle and a wall; front row first.
      expect(suggestions[0]!.seats.map((s) => s.seatId)).toEqual([
        'FLR-A-1',
        'FLR-A-2',
        'FLR-A-3',
        'FLR-A-4',
      ]);
      expect(suggestions[1]!.seats[0]!.seatId).toMatch(/^FLR-B-/);
      expect(suggestions[0]!.total).toBe(80_000);
      expect(suggestions[0]!.score).toBeGreaterThan(suggestions[1]!.score);
    });

    it('skips taken seats and prices suggestions with the live strategy', async () => {
      await request(t.app)
        .post(`${API}/bookings`)
        .set('Authorization', buyer())
        .send({ eventId, seatIds: ['FLR-A-1', 'FLR-A-5', 'FLR-B-1', 'FLR-B-5'] })
        .expect(201);

      const res = await request(t.app)
        .get(`${API}/events/${eventId}/best-seats`)
        .query({ quantity: 3, limit: 5 })
        .expect(200);
      const suggestions = res.body.data.suggestions as {
        seats: { seatId: string; basePrice: number; price: number }[];
      }[];
      expect(suggestions).toHaveLength(2);
      for (const suggestion of suggestions) {
        expect(suggestion.seats).toHaveLength(3);
        for (const seat of suggestion.seats) {
          expect(['FLR-A-1', 'FLR-A-5', 'FLR-B-1', 'FLR-B-5']).not.toContain(seat.seatId);
          expect(seat).toMatchObject({ basePrice: 20_000, price: 23_000 });
        }
      }
    });

    it('returns no suggestions when no block is wide enough', async () => {
      const res = await request(t.app)
        .get(`${API}/events/${eventId}/best-seats?quantity=5`)
        .expect(200);
      expect(res.body.data.suggestions).toEqual([]);
    });

    it('filters by budget', async () => {
      const res = await request(t.app)
        .get(`${API}/events/${eventId}/best-seats?quantity=2&maxPrice=19999`)
        .expect(200);
      expect(res.body.data.suggestions).toEqual([]);
    });

    it('validates the query and the group size limit', async () => {
      const missing = await request(t.app).get(`${API}/events/${eventId}/best-seats`);
      expect(missing.status).toBe(422);
      const tooMany = await request(t.app).get(`${API}/events/${eventId}/best-seats?quantity=7`);
      expect(tooMany.status).toBe(422);
      expect(tooMany.body.error).toMatchObject({
        code: 'HOLD_LIMIT_EXCEEDED',
        details: { max: 6 },
      });
      const badCategory = await request(t.app).get(
        `${API}/events/${eventId}/best-seats?quantity=2&category=GOLD`,
      );
      expect(badCategory.status).toBe(422);
    });

    it('refuses events that are not on sale', async () => {
      const draft = await createEvent({
        publish: false,
        startsAt: '2026-12-24T18:00:00.000Z',
        endsAt: '2026-12-24T20:00:00.000Z',
      }).expect(201);
      const res = await request(t.app)
        .get(`${API}/events/${draft.body.data.id}/best-seats?quantity=2`)
        .set('Authorization', organizer());
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EVENT_NOT_BOOKABLE');
    });
  });
});
