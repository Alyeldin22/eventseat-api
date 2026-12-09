import { describe, expect, it } from 'vitest';
import { seedDemoCatalog } from '../../../../src/modules/events/demoCatalog.js';
import { buildCatalog, organizer } from '../../../helpers/catalog.js';

describe('seedDemoCatalog', () => {
  it('creates venues and future events once, then does nothing', async () => {
    const c = buildCatalog();

    const first = await seedDemoCatalog(c.venueService, c.eventService, organizer, c.clock.now());
    expect(first).toEqual({ venuesCreated: 3, eventsCreated: 5 });

    const published = await c.eventService.listPublic({ page: 1, limit: 20, sort: 'date' });
    expect(published.total).toBe(4);
    expect(published.items.every((e) => new Date(e.startsAt) > c.clock.now())).toBe(true);

    const second = await seedDemoCatalog(c.venueService, c.eventService, organizer, c.clock.now());
    expect(second).toEqual({ venuesCreated: 0, eventsCreated: 0 });
  });
});
