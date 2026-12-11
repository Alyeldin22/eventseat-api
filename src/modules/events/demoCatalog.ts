import type { AuthPrincipal } from '../auth/auth.types.js';
import type { CreateVenueInput } from '../venues/venue.schemas.js';
import type { VenueService } from '../venues/venue.service.js';
import type { CreateEventInput } from './event.schemas.js';
import type { EventService } from './event.service.js';

const DAY_MS = 24 * 60 * 60 * 1_000;

const VENUES: readonly CreateVenueInput[] = [
  {
    name: 'Cairo Opera House',
    city: 'Cairo',
    address: 'Gezira, Zamalek',
    layout: {
      type: 'THEATER',
      orchestraRows: 14,
      balconyRows: 5,
      seatsPerRow: 18,
      rowWidening: 1,
      premiumRows: 3,
    },
  },
  {
    name: 'Borg El Arab Stadium',
    city: 'Alexandria',
    address: 'Borg El Arab',
    layout: { type: 'STADIUM', stands: 8, rowsPerStand: 12, seatsPerRow: 24, vipStands: [1, 5] },
  },
  {
    name: 'Greek Campus Hall',
    city: 'Cairo',
    address: 'Downtown',
    layout: { type: 'FLAT', rows: 12, seatsPerRow: 20, aisleEvery: 10 },
  },
];

type DemoEvent = Omit<CreateEventInput, 'venueId' | 'startsAt' | 'endsAt'> & {
  venue: string;
  inDays: number;
  hour: number;
  hours: number;
};

const EVENTS: readonly DemoEvent[] = [
  {
    venue: 'Cairo Opera House',
    title: 'Cairo Symphony: Winter Gala',
    description: 'Beethoven, Dvořák and Omar Khairat with the Cairo Symphony Orchestra.',
    category: 'CONCERT',
    inDays: 5,
    hour: 19,
    hours: 3,
    pricing: {
      currency: 'EGP',
      tiers: { STANDARD: 40_000, PREMIUM: 75_000, VIP: 120_000 },
      strategy: { type: 'EARLY_BIRD', daysBefore: 3, discountBps: 1_500 },
    },
    imageUrl: null,
    tags: ['classical', 'orchestra'],
    publish: true,
  },
  {
    venue: 'Cairo Opera House',
    title: 'Hamlet - Arabic Adaptation',
    description: 'A modern Arabic staging of the classic tragedy.',
    category: 'THEATER',
    inDays: 12,
    hour: 20,
    hours: 2,
    pricing: {
      currency: 'EGP',
      tiers: { STANDARD: 30_000, PREMIUM: 50_000 },
      strategy: { type: 'LAST_MINUTE', hoursBefore: 72, discountBps: 2_000, maxOccupancy: 0.7 },
    },
    imageUrl: null,
    tags: ['drama'],
    publish: true,
  },
  {
    venue: 'Borg El Arab Stadium',
    title: 'Alexandria Derby',
    description: 'Season highlight under the lights.',
    category: 'SPORTS',
    inDays: 9,
    hour: 18,
    hours: 2,
    pricing: {
      currency: 'EGP',
      tiers: { STANDARD: 15_000, VIP: 90_000 },
      strategy: {
        type: 'DEMAND',
        steps: [
          { occupancy: 0.5, adjustmentBps: 1_000 },
          { occupancy: 0.8, adjustmentBps: 2_500 },
        ],
      },
    },
    imageUrl: null,
    tags: ['football'],
    publish: true,
  },
  {
    venue: 'Greek Campus Hall',
    title: 'Frontend Cairo Meetup',
    description: 'Talks on Angular Signals, RTL layouts and accessible components.',
    category: 'CONFERENCE',
    inDays: 7,
    hour: 17,
    hours: 4,
    pricing: { currency: 'EGP', tiers: { STANDARD: 0 }, strategy: { type: 'FIXED' } },
    imageUrl: null,
    tags: ['angular', 'web'],
    publish: true,
  },
  {
    venue: 'Greek Campus Hall',
    title: 'Stand-up Night',
    description: 'Five comedians, one mic.',
    category: 'COMEDY',
    inDays: 3,
    hour: 21,
    hours: 2,
    pricing: { currency: 'EGP', tiers: { STANDARD: 25_000 }, strategy: { type: 'FIXED' } },
    imageUrl: null,
    tags: ['comedy'],
    publish: false,
  },
];

export interface DemoSeedResult {
  venuesCreated: number;
  eventsCreated: number;
}

/**
 * Idempotent demo data for local development and screenshots: venues are
 * matched by name, and events are only created for an organizer who has none.
 */
export async function seedDemoCatalog(
  venueService: VenueService,
  eventService: EventService,
  organizer: AuthPrincipal,
  now: Date,
): Promise<DemoSeedResult> {
  const existing = await venueService.list({ page: 1, limit: 100, mine: true }, organizer);
  const venueIds = new Map(existing.items.map((venue) => [venue.name, venue.id]));
  let venuesCreated = 0;
  for (const input of VENUES) {
    if (venueIds.has(input.name)) continue;
    const venue = await venueService.create(organizer, input);
    venueIds.set(venue.name, venue.id);
    venuesCreated += 1;
  }

  const mine = await eventService.listMine(organizer, { page: 1, limit: 1, sort: 'date' });
  if (mine.total > 0) return { venuesCreated, eventsCreated: 0 };

  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  let eventsCreated = 0;
  for (const { venue, inDays, hour, hours, ...input } of EVENTS) {
    const startsAt = new Date(midnight + inDays * DAY_MS + hour * 60 * 60 * 1_000);
    await eventService.create(organizer, {
      ...input,
      venueId: venueIds.get(venue) ?? '',
      startsAt,
      endsAt: new Date(startsAt.getTime() + hours * 60 * 60 * 1_000),
    });
    eventsCreated += 1;
  }
  return { venuesCreated, eventsCreated };
}
