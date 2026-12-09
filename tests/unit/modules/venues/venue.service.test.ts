import { beforeEach, describe, expect, it } from 'vitest';
import {
  admin,
  buildCatalog,
  type CatalogServices,
  eventInput,
  organizer,
  otherOrganizer,
  smallTheater,
} from '../../../helpers/catalog.js';

const venueInput = {
  name: 'Cairo Opera House',
  city: 'Cairo',
  address: 'Gezira, Zamalek',
  layout: smallTheater,
};

describe('VenueService', () => {
  let c: CatalogServices;

  beforeEach(() => {
    c = buildCatalog();
  });

  it('generates and stores the seat map with its capacity', async () => {
    const venue = await c.venueService.create(organizer, venueInput);

    expect(venue).toMatchObject({
      name: 'Cairo Opera House',
      layoutType: 'THEATER',
      ownerId: organizer.userId,
      capacity: 6 + 7 + 8 + 9,
    });
    expect(venue.sections.map((s) => s.code)).toEqual(['ORC', 'BAL']);
    expect(c.venues.venues.get(venue.id)?.sections).toHaveLength(2);
  });

  it('previews a layout without saving anything', () => {
    const preview = c.venueService.preview({
      type: 'FLAT',
      rows: 2,
      seatsPerRow: 5,
      aisleEvery: 0,
    });

    expect(preview.capacity).toBe(10);
    expect(c.venues.venues.size).toBe(0);
  });

  it('lists summaries with filters and pagination', async () => {
    await c.venueService.create(organizer, venueInput);
    await c.venueService.create(otherOrganizer, {
      ...venueInput,
      name: 'Alexandria Stadium',
      city: 'Alexandria',
    });

    const all = await c.venueService.list({ page: 1, limit: 10 });
    expect(all.total).toBe(2);
    expect(all.items[0]).not.toHaveProperty('sections');

    const alex = await c.venueService.list({ page: 1, limit: 10, city: 'alexandria' });
    expect(alex.items.map((v) => v.name)).toEqual(['Alexandria Stadium']);

    const mine = await c.venueService.list({ page: 1, limit: 10, mine: true }, organizer);
    expect(mine.items.map((v) => v.name)).toEqual(['Cairo Opera House']);
  });

  it('requires a signed-in caller for mine=true', async () => {
    await expect(c.venueService.list({ page: 1, limit: 10, mine: true })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('returns NOT_FOUND for unknown venues', async () => {
    await expect(c.venueService.getById('nope')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('lets the owner or an admin delete an unused venue', async () => {
    const first = await c.venueService.create(organizer, venueInput);
    const second = await c.venueService.create(organizer, venueInput);

    await expect(c.venueService.delete(otherOrganizer, first.id)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await c.venueService.delete(organizer, first.id);
    await c.venueService.delete(admin, second.id);
    expect(c.venues.venues.size).toBe(0);
  });

  it('refuses to delete a venue that events still use', async () => {
    const venue = await c.venueService.create(organizer, venueInput);
    await c.eventService.create(organizer, eventInput(venue.id));

    await expect(c.venueService.delete(organizer, venue.id)).rejects.toMatchObject({
      code: 'VENUE_IN_USE',
      details: { events: 1 },
    });
  });
});
