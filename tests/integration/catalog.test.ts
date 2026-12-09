import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/modules/users/user.types.js';
import { buildTestApp, type TestApp } from '../helpers/testApp.js';

const API = '/api/v1';

const titles = (res: request.Response): string[] =>
  (res.body.data as { title: string }[]).map((e) => e.title);

describe('venues and events over HTTP', () => {
  let t: TestApp;
  const bearer = (sub: string, role: Role) =>
    `Bearer ${t.auth.accessTokens.sign({ sub, role }).token}`;
  const organizer = () => bearer('0000000000000000000000a1', 'ORGANIZER');
  const rival = () => bearer('0000000000000000000000a2', 'ORGANIZER');
  const attendee = () => bearer('0000000000000000000000a3', 'ATTENDEE');

  const venueBody = {
    name: 'Cairo Stadium',
    city: 'Cairo',
    address: 'Nasr City',
    layout: { type: 'STADIUM', stands: 4, rowsPerStand: 2, seatsPerRow: 5, vipStands: [1] },
  };

  const eventBody = (venueId: string, overrides: Record<string, unknown> = {}) => ({
    title: 'Derby Night',
    category: 'SPORTS',
    venueId,
    startsAt: '2026-12-20T17:00:00.000Z',
    endsAt: '2026-12-20T19:00:00.000Z',
    pricing: { currency: 'EGP', tiers: { STANDARD: 30_000, VIP: 120_000 } },
    tags: ['Football', 'football'],
    publish: true,
    ...overrides,
  });

  async function createVenue(): Promise<string> {
    const res = await request(t.app)
      .post(`${API}/venues`)
      .set('Authorization', organizer())
      .send(venueBody)
      .expect(201);
    return res.body.data.id as string;
  }

  beforeEach(() => {
    t = buildTestApp();
  });

  describe('venues', () => {
    it('creates a venue with a generated seat map', async () => {
      const res = await request(t.app)
        .post(`${API}/venues`)
        .set('Authorization', organizer())
        .send(venueBody);

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ layoutType: 'STADIUM', capacity: 40 });
      expect(res.body.data.sections).toHaveLength(4);
    });

    it('requires an organizer or admin to create venues', async () => {
      await request(t.app).post(`${API}/venues`).send(venueBody).expect(401);
      const res = await request(t.app)
        .post(`${API}/venues`)
        .set('Authorization', attendee())
        .send(venueBody);
      expect(res.status).toBe(403);
    });

    it('validates the layout per type', async () => {
      const res = await request(t.app)
        .post(`${API}/venues`)
        .set('Authorization', organizer())
        .send({ ...venueBody, layout: { type: 'STADIUM', stands: 1, rowsPerStand: 0 } });

      expect(res.status).toBe(422);
      const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
      expect(paths).toEqual(
        expect.arrayContaining(['layout.stands', 'layout.rowsPerStand', 'layout.seatsPerRow']),
      );
    });

    it('previews a layout', async () => {
      const res = await request(t.app)
        .post(`${API}/venues/preview`)
        .set('Authorization', organizer())
        .send({ type: 'FLAT', rows: 10, seatsPerRow: 12 });

      expect(res.status).toBe(200);
      expect(res.body.data.capacity).toBe(120);
    });

    it('lists venues with pagination meta and fetches one', async () => {
      const id = await createVenue();
      await createVenue();

      const list = await request(t.app).get(`${API}/venues?limit=1`).expect(200);
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).not.toHaveProperty('sections');
      expect(list.body.meta.pagination).toEqual({ page: 1, limit: 1, total: 2, totalPages: 2 });

      const one = await request(t.app).get(`${API}/venues/${id}`).expect(200);
      expect(one.body.data.sections[0].rows[0].seats[0].id).toBe('S1-A-1');
    });

    it('deletes unused venues and refuses venues with events', async () => {
      const unused = await createVenue();
      const used = await createVenue();
      await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(eventBody(used))
        .expect(201);

      await request(t.app)
        .delete(`${API}/venues/${unused}`)
        .set('Authorization', organizer())
        .expect(204);
      const res = await request(t.app)
        .delete(`${API}/venues/${used}`)
        .set('Authorization', organizer());
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('VENUE_IN_USE');
    });
  });

  describe('events', () => {
    let venueId: string;

    beforeEach(async () => {
      venueId = await createVenue();
    });

    it('runs the organizer lifecycle: draft → edit → publish → cancel', async () => {
      const created = await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(eventBody(venueId, { publish: false }))
        .expect(201);
      const id = created.body.data.id as string;
      expect(created.body.data).toMatchObject({
        status: 'DRAFT',
        priceFrom: 30_000,
        tags: ['football'],
      });

      // drafts are invisible to the public
      await request(t.app).get(`${API}/events/${id}`).expect(404);
      expect((await request(t.app).get(`${API}/events`)).body.data).toHaveLength(0);
      // ...but visible to their organizer
      await request(t.app).get(`${API}/events/${id}`).set('Authorization', organizer()).expect(200);

      const edited = await request(t.app)
        .patch(`${API}/events/${id}`)
        .set('Authorization', organizer())
        .send({ title: 'Cairo Derby' })
        .expect(200);
      expect(edited.body.data.title).toBe('Cairo Derby');

      await request(t.app)
        .post(`${API}/events/${id}/publish`)
        .set('Authorization', organizer())
        .expect(200);
      const details = await request(t.app).get(`${API}/events/${id}`).expect(200);
      expect(details.body.data.event.status).toBe('PUBLISHED');
      expect(details.body.data.venue.sections).toHaveLength(4);

      const cancelled = await request(t.app)
        .post(`${API}/events/${id}/cancel`)
        .set('Authorization', organizer())
        .expect(200);
      expect(cancelled.body.data.status).toBe('CANCELLED');

      const again = await request(t.app)
        .post(`${API}/events/${id}/publish`)
        .set('Authorization', organizer());
      expect(again.status).toBe(409);
      expect(again.body.error.code).toBe('INVALID_STATUS_TRANSITION');
    });

    it('lists published events with search, filters and pagination', async () => {
      await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(eventBody(venueId))
        .expect(201);
      await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(
          eventBody(venueId, {
            title: 'Laugh Out Loud',
            category: 'COMEDY',
            startsAt: '2026-12-22T17:00:00.000Z',
            endsAt: '2026-12-22T19:00:00.000Z',
            tags: [],
          }),
        )
        .expect(201);

      const all = await request(t.app).get(`${API}/events?limit=1&page=2`).expect(200);
      expect(titles(all)).toEqual(['Laugh Out Loud']);
      expect(all.body.meta.pagination).toEqual({ page: 2, limit: 1, total: 2, totalPages: 2 });

      const search = await request(t.app).get(`${API}/events?q=derby`).expect(200);
      expect(search.body.data).toHaveLength(1);

      const categories = await request(t.app)
        .get(`${API}/events?category=COMEDY,CONCERT`)
        .expect(200);
      expect(titles(categories)).toEqual(['Laugh Out Loud']);

      const regexSafe = await request(t.app).get(`${API}/events?q=${encodeURIComponent('.*')}`);
      expect(regexSafe.body.data).toHaveLength(0);

      const bad = await request(t.app).get(`${API}/events?category=OPERA&sort=random`);
      expect(bad.status).toBe(422);
    });

    it("lists an organizer's own events including drafts", async () => {
      await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(eventBody(venueId, { publish: false }))
        .expect(201);

      const mine = await request(t.app)
        .get(`${API}/events/mine`)
        .set('Authorization', organizer())
        .expect(200);
      expect(mine.body.data).toHaveLength(1);
      const theirs = await request(t.app)
        .get(`${API}/events/mine`)
        .set('Authorization', rival())
        .expect(200);
      expect(theirs.body.data).toHaveLength(0);
      await request(t.app).get(`${API}/events/mine`).set('Authorization', attendee()).expect(403);
    });

    it('stops other organizers from editing and reports schedule clashes', async () => {
      const created = await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(eventBody(venueId))
        .expect(201);

      const forbidden = await request(t.app)
        .patch(`${API}/events/${created.body.data.id}`)
        .set('Authorization', rival())
        .send({ title: 'Mine now' });
      expect(forbidden.status).toBe(403);

      const clash = await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', rival())
        .send(
          eventBody(venueId, {
            startsAt: '2026-12-20T18:00:00.000Z',
            endsAt: '2026-12-20T20:00:00.000Z',
          }),
        );
      expect(clash.status).toBe(409);
      expect(clash.body.error).toMatchObject({
        code: 'EVENT_SCHEDULE_CONFLICT',
        details: { eventId: created.body.data.id },
      });
    });

    it('validates the payload', async () => {
      const res = await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(
          eventBody(venueId, { endsAt: '2026-12-20T16:00:00.000Z', pricing: { currency: 'XYZ' } }),
        );

      expect(res.status).toBe(422);
      const paths = (res.body.error.details as { path: string }[]).map((d) => d.path);
      expect(paths).toEqual(expect.arrayContaining(['pricing.currency', 'pricing.tiers']));
    });

    it('deletes drafts and refuses to delete published events', async () => {
      const draft = await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(eventBody(venueId, { publish: false }))
        .expect(201);
      const live = await request(t.app)
        .post(`${API}/events`)
        .set('Authorization', organizer())
        .send(
          eventBody(venueId, {
            startsAt: '2026-12-21T17:00:00.000Z',
            endsAt: '2026-12-21T19:00:00.000Z',
          }),
        )
        .expect(201);

      await request(t.app)
        .delete(`${API}/events/${draft.body.data.id}`)
        .set('Authorization', organizer())
        .expect(204);
      const res = await request(t.app)
        .delete(`${API}/events/${live.body.data.id}`)
        .set('Authorization', organizer());
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EVENT_NOT_EDITABLE');
    });
  });
});
