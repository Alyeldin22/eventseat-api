import type {
  EventFilter,
  EventRepository,
  EventSort,
} from '../../src/modules/events/event.repository.js';
import {
  type Event,
  type EventPatch,
  EventStatus,
  type NewEvent,
} from '../../src/modules/events/event.types.js';
import type { VenueFilter, VenueRepository } from '../../src/modules/venues/venue.repository.js';
import {
  type NewVenue,
  toVenueSummary,
  type Venue,
  type VenueSummary,
} from '../../src/modules/venues/venue.types.js';
import { type Page, type PageRequest, pageOffset } from '../../src/shared/http/pagination.js';

const objectId = (n: number, prefix: string) =>
  prefix + n.toString(16).padStart(24 - prefix.length, '0');

function paginate<T>(items: T[], page: PageRequest): Page<T> {
  const start = pageOffset(page);
  return { items: items.slice(start, start + page.limit), total: items.length, ...page };
}

const includes = (haystack: string, needle: string) =>
  haystack.toLowerCase().includes(needle.toLowerCase());

export class InMemoryVenueRepository implements VenueRepository {
  readonly venues = new Map<string, Venue>();
  findByIdCalls = 0;
  private sequence = 0;

  create(data: NewVenue): Promise<Venue> {
    this.sequence += 1;
    const now = new Date();
    const venue: Venue = {
      ...data,
      id: objectId(this.sequence, 'a'),
      createdAt: now,
      updatedAt: now,
    };
    this.venues.set(venue.id, venue);
    return Promise.resolve(venue);
  }

  findById(id: string): Promise<Venue | null> {
    this.findByIdCalls += 1;
    return Promise.resolve(this.venues.get(id) ?? null);
  }

  list(filter: VenueFilter, page: PageRequest): Promise<Page<VenueSummary>> {
    const items = [...this.venues.values()]
      .filter((v) => !filter.q || [v.name, v.city, v.address].some((f) => includes(f, filter.q!)))
      .filter((v) => !filter.city || v.city.toLowerCase() === filter.city.toLowerCase())
      .filter((v) => !filter.ownerId || v.ownerId === filter.ownerId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(toVenueSummary);
    return Promise.resolve(paginate(items, page));
  }

  delete(id: string): Promise<boolean> {
    return Promise.resolve(this.venues.delete(id));
  }
}

const SORTERS: Record<EventSort, (a: Event, b: Event) => number> = {
  date: (a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
  '-date': (a, b) => b.startsAt.getTime() - a.startsAt.getTime(),
  price: (a, b) => a.priceFrom - b.priceFrom || a.startsAt.getTime() - b.startsAt.getTime(),
  '-price': (a, b) => b.priceFrom - a.priceFrom || a.startsAt.getTime() - b.startsAt.getTime(),
  newest: (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
};

export class InMemoryEventRepository implements EventRepository {
  readonly events = new Map<string, Event>();
  findByIdCalls = 0;
  private sequence = 0;

  create(data: NewEvent): Promise<Event> {
    this.sequence += 1;
    const now = new Date(Date.UTC(2026, 0, 1) + this.sequence * 1_000);
    const event: Event = {
      ...data,
      id: objectId(this.sequence, 'e'),
      createdAt: now,
      updatedAt: now,
    };
    this.events.set(event.id, event);
    return Promise.resolve(structuredClone(event));
  }

  findById(id: string): Promise<Event | null> {
    this.findByIdCalls += 1;
    const event = this.events.get(id);
    return Promise.resolve(event ? structuredClone(event) : null);
  }

  list(filter: EventFilter, sort: EventSort, page: PageRequest): Promise<Page<Event>> {
    const items = [...this.events.values()]
      .filter(
        (e) =>
          !filter.q ||
          [e.title, e.venue.name, e.venue.city, ...e.tags].some((f) => includes(f, filter.q!)),
      )
      .filter((e) => !filter.categories || filter.categories.includes(e.category))
      .filter((e) => !filter.statuses || filter.statuses.includes(e.status))
      .filter((e) => !filter.city || e.venue.city.toLowerCase() === filter.city.toLowerCase())
      .filter((e) => !filter.organizerId || e.organizerId === filter.organizerId)
      .filter((e) => !filter.venueId || e.venue.id === filter.venueId)
      .filter((e) => !filter.from || e.startsAt >= filter.from)
      .filter((e) => !filter.to || e.startsAt < filter.to)
      .filter((e) => filter.maxPrice === undefined || e.priceFrom <= filter.maxPrice)
      .sort(SORTERS[sort])
      .map((e) => structuredClone(e));
    return Promise.resolve(paginate(items, page));
  }

  update(id: string, patch: EventPatch): Promise<Event | null> {
    const event = this.events.get(id);
    if (!event) return Promise.resolve(null);
    const updated = { ...event, ...patch, updatedAt: new Date() };
    this.events.set(id, updated);
    return Promise.resolve(structuredClone(updated));
  }

  delete(id: string): Promise<boolean> {
    return Promise.resolve(this.events.delete(id));
  }

  findOverlapping(
    venueId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ): Promise<Event | null> {
    const clash = [...this.events.values()].find(
      (e) =>
        e.venue.id === venueId &&
        e.id !== excludeId &&
        e.status !== EventStatus.CANCELLED &&
        e.startsAt < endsAt &&
        e.endsAt > startsAt,
    );
    return Promise.resolve(clash ? structuredClone(clash) : null);
  }

  countByVenue(venueId: string): Promise<number> {
    return Promise.resolve([...this.events.values()].filter((e) => e.venue.id === venueId).length);
  }
}
