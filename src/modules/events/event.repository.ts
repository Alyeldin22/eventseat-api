import type { Page, PageRequest } from '../../shared/http/pagination.js';
import type { VenueUsageCounter } from '../venues/venue.repository.js';
import type { Event, EventCategory, EventPatch, EventStatus, NewEvent } from './event.types.js';

export const EVENT_SORTS = ['date', '-date', 'price', '-price', 'newest'] as const;
export type EventSort = (typeof EVENT_SORTS)[number];

export interface EventFilter {
  /** Case-insensitive match on title, tags, venue name or city. */
  q?: string;
  categories?: EventCategory[];
  statuses?: EventStatus[];
  city?: string;
  organizerId?: string;
  venueId?: string;
  /** Events starting at or after this instant. */
  from?: Date;
  /** Events starting before this instant. */
  to?: Date;
  maxPrice?: number;
}

export interface EventRepository extends VenueUsageCounter {
  create(data: NewEvent): Promise<Event>;
  findById(id: string): Promise<Event | null>;
  list(filter: EventFilter, sort: EventSort, page: PageRequest): Promise<Page<Event>>;
  /** Returns the updated event, or null when it no longer exists. */
  update(id: string, patch: EventPatch): Promise<Event | null>;
  delete(id: string): Promise<boolean>;
  /**
   * A non-cancelled event at the venue whose [startsAt, endsAt) overlaps the
   * given window, ignoring `excludeId` (the event being edited).
   */
  findOverlapping(
    venueId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ): Promise<Event | null>;
}
