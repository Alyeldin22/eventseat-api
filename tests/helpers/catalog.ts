import { LruCache } from '../../src/algorithms/lruCache.js';
import type { AuthPrincipal } from '../../src/modules/auth/auth.types.js';
import type { CreateEventInput } from '../../src/modules/events/event.schemas.js';
import { EventService } from '../../src/modules/events/event.service.js';
import type { EventDetails } from '../../src/modules/events/event.types.js';
import { SeatLayoutFactory } from '../../src/modules/venues/layouts/SeatLayoutFactory.js';
import { VenueService } from '../../src/modules/venues/venue.service.js';
import type { LayoutConfig } from '../../src/modules/venues/venue.types.js';
import { InMemoryEventRepository, InMemoryVenueRepository } from './catalogFakes.js';
import { MutableClock } from './fakes.js';

export const organizer: AuthPrincipal = { userId: '0000000000000000000000a1', role: 'ORGANIZER' };
export const otherOrganizer: AuthPrincipal = {
  userId: '0000000000000000000000a2',
  role: 'ORGANIZER',
};
export const admin: AuthPrincipal = { userId: '0000000000000000000000ad', role: 'ADMIN' };
export const attendee: AuthPrincipal = { userId: '0000000000000000000000a3', role: 'ATTENDEE' };

export const smallTheater: LayoutConfig = {
  type: 'THEATER',
  orchestraRows: 3,
  balconyRows: 1,
  seatsPerRow: 6,
  rowWidening: 1,
  premiumRows: 1,
};

/** The MutableClock starts at 2026-12-09T10:00Z; these are comfortably in the future. */
export const inDays = (days: number, hour = 19): Date =>
  new Date(Date.UTC(2026, 11, 9 + days, hour, 0, 0));

export function eventInput(
  venueId: string,
  overrides: Partial<CreateEventInput> = {},
): CreateEventInput {
  return {
    title: 'Cairo Jazz Night',
    description: 'Live jazz by the Nile.',
    category: 'CONCERT',
    venueId,
    startsAt: inDays(10),
    endsAt: inDays(10, 22),
    pricing: {
      currency: 'EGP',
      tiers: { STANDARD: 50_000, PREMIUM: 90_000, VIP: 150_000 },
      strategy: { type: 'FIXED' },
    },
    imageUrl: null,
    tags: ['jazz', 'live'],
    publish: true,
    ...overrides,
  };
}

export interface CatalogServices {
  venues: InMemoryVenueRepository;
  events: InMemoryEventRepository;
  cache: LruCache<string, EventDetails>;
  clock: MutableClock;
  venueService: VenueService;
  eventService: EventService;
}

export function buildCatalog(): CatalogServices {
  const venues = new InMemoryVenueRepository();
  const events = new InMemoryEventRepository();
  const clock = new MutableClock();
  const cache = new LruCache<string, EventDetails>({ capacity: 10 });
  return {
    venues,
    events,
    cache,
    clock,
    venueService: new VenueService(venues, new SeatLayoutFactory(), events),
    eventService: new EventService(events, venues, clock, cache),
  };
}

export const HOLD_POLICY = {
  holdTtlMs: 10 * 60 * 1_000,
  maxSeatsPerHold: 6,
  cancellationCutoffMs: 24 * 60 * 60 * 1_000,
};
