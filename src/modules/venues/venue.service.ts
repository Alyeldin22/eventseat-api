import { AppError, ErrorCode } from '../../shared/errors/index.js';
import type { Page } from '../../shared/http/pagination.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { canManage } from '../auth/ownership.js';
import type { SeatLayoutFactory } from './layouts/SeatLayoutFactory.js';
import type { VenueRepository, VenueUsageCounter } from './venue.repository.js';
import type { CreateVenueInput, ListVenuesQuery } from './venue.schemas.js';
import {
  type LayoutConfig,
  type PublicVenue,
  toPublicVenue,
  type Venue,
  type VenueLayout,
  type VenueSummary,
} from './venue.types.js';

export class VenueService {
  constructor(
    private readonly venues: VenueRepository,
    private readonly layouts: SeatLayoutFactory,
    private readonly usage: VenueUsageCounter,
  ) {}

  /** Generates the seat map from the layout config and stores it with the venue. */
  async create(actor: AuthPrincipal, input: CreateVenueInput): Promise<PublicVenue> {
    const { sections, capacity } = this.layouts.create(input.layout);
    const venue = await this.venues.create({
      name: input.name,
      city: input.city,
      address: input.address,
      ownerId: actor.userId,
      layout: input.layout,
      sections,
      capacity,
    });
    return toPublicVenue(venue);
  }

  /** Lets the organizer form show the seat count before anything is saved. */
  preview(layout: LayoutConfig): VenueLayout {
    return this.layouts.create(layout);
  }

  async list(query: ListVenuesQuery, actor?: AuthPrincipal): Promise<Page<VenueSummary>> {
    if (query.mine && !actor) throw AppError.unauthorized();
    return this.venues.list(
      {
        ...(query.q ? { q: query.q } : {}),
        ...(query.city ? { city: query.city } : {}),
        ...(query.mine && actor ? { ownerId: actor.userId } : {}),
      },
      { page: query.page, limit: query.limit },
    );
  }

  async getById(id: string): Promise<PublicVenue> {
    return toPublicVenue(await this.require(id));
  }

  /** Domain lookup used by the events module (keeps `Venue` internal to services). */
  async require(id: string): Promise<Venue> {
    const venue = await this.venues.findById(id);
    if (!venue) throw AppError.notFound('Venue', id);
    return venue;
  }

  /** Owners (or admins) may delete a venue that no event uses. */
  async delete(actor: AuthPrincipal, id: string): Promise<void> {
    const venue = await this.require(id);
    if (!canManage(actor, venue.ownerId)) throw AppError.forbidden();
    const inUse = await this.usage.countByVenue(id);
    if (inUse > 0) {
      throw new AppError(ErrorCode.VENUE_IN_USE, 'This venue still has events', {
        details: { events: inUse },
      });
    }
    await this.venues.delete(id);
  }
}
