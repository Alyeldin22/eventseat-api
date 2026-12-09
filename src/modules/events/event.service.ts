import type { LruCache } from '../../algorithms/lruCache.js';
import { AppError, ErrorCode } from '../../shared/errors/index.js';
import { mapPage, type Page } from '../../shared/http/pagination.js';
import type { Clock } from '../../shared/time/clock.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { canManage } from '../auth/ownership.js';
import { Role } from '../users/user.types.js';
import type { VenueRepository } from '../venues/venue.repository.js';
import { toPublicVenue, type Venue } from '../venues/venue.types.js';
import type { EventFilter, EventRepository } from './event.repository.js';
import type {
  CreateEventInput,
  ListEventsQuery,
  ListMyEventsQuery,
  UpdateEventInput,
} from './event.schemas.js';
import {
  type Event,
  type EventDetails,
  type EventPatch,
  EventStatus,
  type EventVenueSnapshot,
  lowestPrice,
  type PublicEvent,
  toPublicEvent,
} from './event.types.js';
import { assertTransition } from './eventStatus.js';

function snapshot(venue: Venue): EventVenueSnapshot {
  return {
    id: venue.id,
    name: venue.name,
    city: venue.city,
    layoutType: venue.layout.type,
    capacity: venue.capacity,
  };
}

function notEditable(message: string): AppError {
  return new AppError(ErrorCode.EVENT_NOT_EDITABLE, message);
}

/**
 * Event catalogue and organizer CRUD.
 *
 * Event pages (event + full seat map) are the hottest read in the system, so
 * they are served from an LRU cache keyed by event id. Every write through
 * this service invalidates the entry; a short TTL bounds staleness when
 * several API instances run side by side.
 */
export class EventService {
  constructor(
    private readonly events: EventRepository,
    private readonly venues: VenueRepository,
    private readonly clock: Clock,
    private readonly detailsCache: LruCache<string, EventDetails>,
  ) {}

  /** Public catalogue: published events, upcoming unless `from` says otherwise. */
  async listPublic(query: ListEventsQuery): Promise<Page<PublicEvent>> {
    const filter: EventFilter = {
      statuses: [EventStatus.PUBLISHED],
      from: query.from ?? this.clock.now(),
      ...(query.to ? { to: query.to } : {}),
      ...(query.q ? { q: query.q } : {}),
      ...(query.category ? { categories: query.category } : {}),
      ...(query.city ? { city: query.city } : {}),
      ...(query.venueId ? { venueId: query.venueId } : {}),
      ...(query.maxPrice !== undefined ? { maxPrice: query.maxPrice } : {}),
    };
    const page = await this.events.list(filter, query.sort, query);
    return mapPage(page, toPublicEvent);
  }

  /** Organizer dashboard: every status. Admins see everyone's events. */
  async listMine(actor: AuthPrincipal, query: ListMyEventsQuery): Promise<Page<PublicEvent>> {
    const filter: EventFilter = {
      ...(actor.role === Role.ADMIN ? {} : { organizerId: actor.userId }),
      ...(query.q ? { q: query.q } : {}),
      ...(query.status ? { statuses: query.status } : {}),
    };
    const page = await this.events.list(filter, query.sort, query);
    return mapPage(page, toPublicEvent);
  }

  /** Event page. Drafts are visible to their organizer and admins only. */
  async getDetails(id: string, viewer?: AuthPrincipal): Promise<EventDetails> {
    let details = this.detailsCache.get(id);
    if (!details) {
      const event = await this.events.findById(id);
      if (!event) throw AppError.notFound('Event', id);
      const venue = await this.venues.findById(event.venue.id);
      if (!venue) throw AppError.notFound('Venue', event.venue.id);
      details = { event: toPublicEvent(event), venue: toPublicVenue(venue) };
      this.detailsCache.set(id, details);
    }

    const { event } = details;
    const isDraft = event.status === EventStatus.DRAFT;
    if (isDraft && !(viewer && canManage(viewer, event.organizerId))) {
      throw AppError.notFound('Event', id);
    }
    return details;
  }

  async create(actor: AuthPrincipal, input: CreateEventInput): Promise<PublicEvent> {
    const now = this.clock.now();
    this.assertInFuture(input.startsAt, now);
    const venue = await this.requireVenue(input.venueId);
    await this.assertVenueFree(venue.id, input.startsAt, input.endsAt);

    const event = await this.events.create({
      title: input.title,
      description: input.description,
      category: input.category,
      status: input.publish ? EventStatus.PUBLISHED : EventStatus.DRAFT,
      organizerId: actor.userId,
      venue: snapshot(venue),
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      pricing: input.pricing,
      priceFrom: lowestPrice(input.pricing),
      imageUrl: input.imageUrl,
      tags: input.tags,
      publishedAt: input.publish ? now : null,
    });
    return toPublicEvent(event);
  }

  async update(actor: AuthPrincipal, id: string, input: UpdateEventInput): Promise<PublicEvent> {
    const event = await this.requireManageable(actor, id);
    const now = this.clock.now();
    if (event.status === EventStatus.CANCELLED) {
      throw notEditable('Cancelled events cannot be edited');
    }
    if (event.endsAt <= now) {
      throw notEditable('Past events cannot be edited');
    }

    const { venueId, ...fields } = input;
    const patch: EventPatch = { ...fields };
    let venue = event.venue;

    if (venueId !== undefined && venueId !== event.venue.id) {
      if (event.status !== EventStatus.DRAFT) {
        throw notEditable('The venue can only change while the event is a draft');
      }
      venue = snapshot(await this.requireVenue(venueId));
      patch.venue = venue;
    }

    const startsAt = input.startsAt ?? event.startsAt;
    const endsAt = input.endsAt ?? event.endsAt;
    if (endsAt <= startsAt) {
      throw AppError.validation([
        { path: 'endsAt', code: 'custom', message: 'The event must end after it starts' },
      ]);
    }
    if (input.startsAt) this.assertInFuture(input.startsAt, now);
    if (input.startsAt || input.endsAt || patch.venue) {
      await this.assertVenueFree(venue.id, startsAt, endsAt, event.id);
    }
    if (input.pricing) patch.priceFrom = lowestPrice(input.pricing);

    return toPublicEvent(await this.save(id, patch));
  }

  async publish(actor: AuthPrincipal, id: string): Promise<PublicEvent> {
    const event = await this.requireManageable(actor, id);
    assertTransition(event.status, EventStatus.PUBLISHED);
    this.assertInFuture(event.startsAt, this.clock.now());
    return toPublicEvent(
      await this.save(id, { status: EventStatus.PUBLISHED, publishedAt: this.clock.now() }),
    );
  }

  async cancel(actor: AuthPrincipal, id: string): Promise<PublicEvent> {
    const event = await this.requireManageable(actor, id);
    assertTransition(event.status, EventStatus.CANCELLED);
    return toPublicEvent(await this.save(id, { status: EventStatus.CANCELLED }));
  }

  /** Only drafts are deleted; published events are cancelled so ticket holders are told. */
  async delete(actor: AuthPrincipal, id: string): Promise<void> {
    const event = await this.requireManageable(actor, id);
    if (event.status !== EventStatus.DRAFT) {
      throw notEditable('Only draft events can be deleted; cancel a published event instead');
    }
    await this.events.delete(id);
    this.detailsCache.delete(id);
  }

  private async save(id: string, patch: EventPatch): Promise<Event> {
    const updated = await this.events.update(id, patch);
    this.detailsCache.delete(id);
    if (!updated) throw AppError.notFound('Event', id);
    return updated;
  }

  private async requireManageable(actor: AuthPrincipal, id: string): Promise<Event> {
    const event = await this.events.findById(id);
    if (!event) throw AppError.notFound('Event', id);
    if (!canManage(actor, event.organizerId)) throw AppError.forbidden();
    return event;
  }

  private async requireVenue(id: string): Promise<Venue> {
    const venue = await this.venues.findById(id);
    if (!venue) throw AppError.notFound('Venue', id);
    return venue;
  }

  private assertInFuture(startsAt: Date, now: Date): void {
    if (startsAt <= now) {
      throw AppError.validation([
        { path: 'startsAt', code: 'custom', message: 'The event must start in the future' },
      ]);
    }
  }

  private async assertVenueFree(
    venueId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ): Promise<void> {
    const clash = await this.events.findOverlapping(venueId, startsAt, endsAt, excludeId);
    if (clash) {
      throw new AppError(
        ErrorCode.EVENT_SCHEDULE_CONFLICT,
        'The venue is already booked for another event at that time',
        {
          details: {
            eventId: clash.id,
            title: clash.title,
            startsAt: clash.startsAt.toISOString(),
            endsAt: clash.endsAt.toISOString(),
          },
        },
      );
    }
  }
}
