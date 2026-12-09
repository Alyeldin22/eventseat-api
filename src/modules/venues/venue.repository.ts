import type { Page, PageRequest } from '../../shared/http/pagination.js';
import type { NewVenue, Venue, VenueSummary } from './venue.types.js';

export interface VenueFilter {
  /** Case-insensitive match on name, city or address. */
  q?: string;
  city?: string;
  ownerId?: string;
}

/** Persistence contract for venues; `MongoVenueRepository` implements it. */
export interface VenueRepository {
  create(data: NewVenue): Promise<Venue>;
  findById(id: string): Promise<Venue | null>;
  /** Summaries only: the seat map is not loaded for lists. */
  list(filter: VenueFilter, page: PageRequest): Promise<Page<VenueSummary>>;
  delete(id: string): Promise<boolean>;
}

/** Answers "is anything still using this venue?" without the venue module knowing about events. */
export interface VenueUsageCounter {
  countByVenue(venueId: string): Promise<number>;
}
