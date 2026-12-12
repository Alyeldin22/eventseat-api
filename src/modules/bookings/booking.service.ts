import { clampEnd, hasEnded, windowFrom } from '../../algorithms/timeWindow.js';
import { AppError, ErrorCode } from '../../shared/errors/index.js';
import { type DomainEventPublisher, noOpPublisher } from '../../shared/events/DomainEventBus.js';
import { mapPage, type Page } from '../../shared/http/pagination.js';
import type { Clock } from '../../shared/time/clock.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { canManage } from '../auth/ownership.js';
import type { EventRepository } from '../events/event.repository.js';
import { type Event, EventStatus } from '../events/event.types.js';
import { assertEventVisible } from '../events/eventVisibility.js';
import { type PricingService, quotedTier } from '../pricing/pricing.service.js';
import type { VenueRepository } from '../venues/venue.repository.js';
import { type BookingEventMap, SeatStatus } from './booking.events.js';
import type { BookingRepository } from './booking.repository.js';
import type { HoldSeatsInput, ListMyBookingsQuery } from './booking.schemas.js';
import {
  type BookedSeat,
  type Booking,
  type BookingAction,
  BookingStatus,
  type PublicBooking,
  type SeatAvailability,
  toPublicBooking,
} from './booking.types.js';
import { indexSeats } from './seatIndex.js';
import { SeatLockState, type SeatLockRepository } from './seatLock.repository.js';
import { type BookingTransition, bookingStateFor, type TransitionContext } from './state/index.js';

export interface BookingPolicy {
  /** How long held seats stay reserved for the buyer. */
  holdTtlMs: number;
  /** Most seats one booking may hold. */
  maxSeatsPerHold: number;
  /** Confirmed bookings can be cancelled until this long before the event. */
  cancellationCutoffMs: number;
}

/** Retries after an optimistic-concurrency conflict before giving up. */
const MAX_TRANSITION_ATTEMPTS = 3;
const DEFAULT_SWEEP_BATCH = 100;

export interface ExpirySweepResult {
  expired: number;
  skipped: number;
}

/**
 * Seat holds and the booking lifecycle.
 *
 * Two independent mechanisms keep the data consistent under concurrency:
 *   1. Seat locks (`SeatLockRepository`): one lock per seat per event,
 *      enforced by a unique index, so a seat is never held or sold twice.
 *   2. Booking versions (`BookingRepository.transition`): every status change
 *      is a compare-and-set on the version it read, so two requests acting on
 *      the same booking (double click, user vs. expiry job) cannot both win.
 *      The loser re-reads and re-evaluates the rules against the fresh state.
 *
 * What each status allows is decided by the State objects in `state/`.
 *
 * Every seat change and lifecycle step is published as a domain event
 * (`booking.events.ts`); the service does not know who listens.
 */
export class BookingService {
  constructor(
    private readonly bookings: BookingRepository,
    private readonly locks: SeatLockRepository,
    private readonly events: EventRepository,
    private readonly venues: VenueRepository,
    private readonly pricing: PricingService,
    private readonly clock: Clock,
    private readonly policy: BookingPolicy,
    private readonly domainEvents: DomainEventPublisher<BookingEventMap> = noOpPublisher(),
  ) {}

  /** Holds seats for the caller. All requested seats are held, or none. */
  async hold(actor: AuthPrincipal, input: HoldSeatsInput): Promise<PublicBooking> {
    if (input.seatIds.length > this.policy.maxSeatsPerHold) {
      throw new AppError(
        ErrorCode.HOLD_LIMIT_EXCEEDED,
        `At most ${this.policy.maxSeatsPerHold} seats can be held at once`,
        { details: { max: this.policy.maxSeatsPerHold } },
      );
    }

    const now = this.clock.now();
    const event = await this.requireBookableEvent(input.eventId, now);

    const existing = await this.bookings.findActiveHold(actor.userId, event.id, now);
    if (existing) {
      throw new AppError(
        ErrorCode.HOLD_ALREADY_ACTIVE,
        'You already have seats held for this event',
        { details: { bookingId: existing.id, expiresAt: existing.expiresAt.toISOString() } },
      );
    }

    const seats = await this.priceSeats(event, input.seatIds, now);
    // A hold never outlives the start of the event.
    const window = clampEnd(windowFrom(now, this.policy.holdTtlMs), event.startsAt);

    const booking = await this.bookings.create({
      userId: actor.userId,
      event: {
        id: event.id,
        title: event.title,
        startsAt: event.startsAt,
        endsAt: event.endsAt,
        venueName: event.venue.name,
        city: event.venue.city,
      },
      seats,
      currency: event.pricing.currency,
      total: seats.reduce((sum, seat) => sum + seat.price, 0),
      status: BookingStatus.HELD,
      heldAt: now,
      expiresAt: window.end,
      confirmedAt: null,
      cancelledAt: null,
      expiredAt: null,
    });

    let result;
    try {
      result = await this.locks.acquire({
        eventId: event.id,
        seatIds: input.seatIds,
        bookingId: booking.id,
        userId: actor.userId,
        expiresAt: window.end,
        now,
      });
    } catch (error) {
      await this.bookings.delete(booking.id);
      throw error;
    }
    if (!result.acquired) {
      await this.bookings.delete(booking.id);
      throw new AppError(ErrorCode.SEATS_UNAVAILABLE, 'Some of the seats are no longer available', {
        details: { seatIds: result.unavailable },
      });
    }
    await this.publishSeats(booking, SeatStatus.HELD, now);
    return this.present(booking, now);
  }

  async get(actor: AuthPrincipal, id: string): Promise<PublicBooking> {
    let booking = await this.requireVisible(actor, id);
    const now = this.clock.now();
    // Lazy expiry: never show a hold as running after it ended, even if the
    // background sweep has not reached it yet.
    if (booking.status === BookingStatus.HELD && hasEnded({ end: booking.expiresAt }, now)) {
      // If it changed meanwhile (e.g. the sweep expired it), show the fresh copy.
      booking = await this.run(booking, 'expire').catch(() => this.requireVisible(actor, id));
    }
    return this.present(booking, this.clock.now());
  }

  async listMine(actor: AuthPrincipal, query: ListMyBookingsQuery): Promise<Page<PublicBooking>> {
    const page = await this.bookings.listByUser(actor.userId, query, query.status);
    const now = this.clock.now();
    return mapPage(page, (booking) => this.present(booking, now));
  }

  /** Checkout: turns the hold into sold seats. */
  async confirm(actor: AuthPrincipal, id: string): Promise<PublicBooking> {
    const booking = await this.requireVisible(actor, id);
    if (booking.userId !== actor.userId) throw AppError.forbidden('Only the buyer can check out');
    return this.present(await this.run(booking, 'confirm'), this.clock.now());
  }

  /** Releases a hold, or cancels a confirmed booking before the cut-off. */
  async cancel(actor: AuthPrincipal, id: string): Promise<PublicBooking> {
    const booking = await this.requireVisible(actor, id);
    return this.present(await this.run(booking, 'cancel'), this.clock.now());
  }

  /** Background sweep: expires holds that ran out. Safe to run on several instances at once. */
  async expireDueHolds(limit = DEFAULT_SWEEP_BATCH): Promise<ExpirySweepResult> {
    const due = await this.bookings.findExpiredHolds(this.clock.now(), limit);
    let expired = 0;
    for (const booking of due) {
      try {
        const updated = await this.run(booking, 'expire');
        if (updated.status === BookingStatus.EXPIRED) expired += 1;
      } catch {
        // Someone else changed it first (confirmed in the last instant, another
        // sweeper expired it, or it was deleted); nothing left to do.
      }
    }
    return { expired, skipped: due.length - expired };
  }

  /** Which seats of an event are taken right now. Drafts are hidden like on the event page. */
  async availability(eventId: string, viewer?: AuthPrincipal): Promise<SeatAvailability> {
    const event = await this.events.findById(eventId);
    if (!event) throw AppError.notFound('Event', eventId);
    assertEventVisible(event, viewer);
    const locks = await this.locks.findActive(event.id, this.clock.now());
    const held: string[] = [];
    const sold: string[] = [];
    const mine: string[] = [];
    for (const lock of locks) {
      if (lock.state === SeatLockState.SOLD) {
        sold.push(lock.seatId);
      } else {
        held.push(lock.seatId);
        if (viewer && lock.userId === viewer.userId) mine.push(lock.seatId);
      }
    }
    return { eventId: event.id, held: held.sort(), sold: sold.sort(), mine: mine.sort() };
  }

  /**
   * Applies an action through the booking's State object, persists it with
   * a version check, then performs the seat side effect. On a version
   * conflict the booking is re-read and the action re-evaluated, so the
   * loser of a race gets the correct error for the new state.
   */
  private async run(initial: Booking, action: BookingAction): Promise<Booking> {
    let booking = initial;
    for (let attempt = 0; attempt < MAX_TRANSITION_ATTEMPTS; attempt += 1) {
      const transition = bookingStateFor(booking.status).apply(action, booking, this.context());
      const updated = await this.bookings.transition(booking.id, booking.version, transition.patch);
      if (updated) {
        const result = await this.applySeatEffect(updated, transition);
        await this.publishLifecycle(result, booking.status);
        return result;
      }

      const fresh = await this.bookings.findById(booking.id);
      if (!fresh) throw AppError.notFound('Booking', booking.id);
      booking = fresh;
    }
    throw AppError.conflict('The booking is being changed by another request; please retry');
  }

  private async applySeatEffect(booking: Booking, transition: BookingTransition): Promise<Booking> {
    switch (transition.seats) {
      case 'RELEASE':
        await this.locks.release(booking.id);
        await this.publishSeats(booking, SeatStatus.FREE, this.clock.now());
        return booking;
      case 'NONE':
        return booking;
      case 'SELL': {
        const now = this.clock.now();
        if (await this.locks.sell(booking.id, booking.seats.length, now)) {
          await this.publishSeats(booking, SeatStatus.SOLD, now);
          return booking;
        }
        // The hold was lost between the check and the sale (it expired and
        // someone else took a seat). Compensate: the booking ends as EXPIRED.
        // This is the one write that bypasses the State objects, on purpose.
        await this.bookings.transition(booking.id, booking.version, {
          status: BookingStatus.EXPIRED,
          expiredAt: now,
        });
        throw new AppError(ErrorCode.BOOKING_EXPIRED, 'The seat hold has expired', {
          details: { expiresAt: booking.expiresAt.toISOString() },
        });
      }
    }
  }

  /**
   * The change has already happened when these run; the bus contains
   * failing observers, so a broken listener never turns a successful
   * checkout or release into an error for the buyer.
   */
  private publishSeats(booking: Booking, status: SeatStatus, at: Date): Promise<void> {
    return this.domainEvents.publish('seats.changed', {
      eventId: booking.event.id,
      bookingId: booking.id,
      userId: booking.userId,
      seatIds: booking.seats.map((seat) => seat.seatId),
      status,
      at,
    });
  }

  private async publishLifecycle(booking: Booking, previousStatus: BookingStatus): Promise<void> {
    switch (booking.status) {
      case BookingStatus.CONFIRMED:
        await this.domainEvents.publish('booking.confirmed', { booking });
        return;
      case BookingStatus.CANCELLED:
        await this.domainEvents.publish('booking.cancelled', { booking, previousStatus });
        return;
      case BookingStatus.EXPIRED:
        await this.domainEvents.publish('booking.expired', { booking });
        return;
      case BookingStatus.HELD:
        return;
    }
  }

  private present(booking: Booking, now: Date): PublicBooking {
    const actions = bookingStateFor(booking.status).availableActions(booking, {
      ...this.context(),
      now,
    });
    return toPublicBooking(booking, actions);
  }

  private context(): TransitionContext {
    return { now: this.clock.now(), cancellationCutoffMs: this.policy.cancellationCutoffMs };
  }

  /** Owner or admin; anyone else gets a 404 so booking ids cannot be probed. */
  private async requireVisible(actor: AuthPrincipal, id: string): Promise<Booking> {
    const booking = await this.bookings.findById(id);
    if (!booking || !canManage(actor, booking.userId)) throw AppError.notFound('Booking', id);
    return booking;
  }

  private async requireBookableEvent(id: string, now: Date): Promise<Event> {
    const event = await this.events.findById(id);
    if (!event) throw AppError.notFound('Event', id);
    if (event.status !== EventStatus.PUBLISHED || event.startsAt <= now) {
      throw new AppError(ErrorCode.EVENT_NOT_BOOKABLE, 'Tickets for this event are not on sale', {
        details: { status: event.status },
      });
    }
    return event;
  }

  /**
   * Looks up every seat in the venue map and fixes its price: the event's
   * pricing strategy is evaluated once, at the moment of the hold, and the
   * buyer pays that price even if demand moves before checkout.
   */
  private async priceSeats(
    event: Event,
    seatIds: readonly string[],
    now: Date,
  ): Promise<BookedSeat[]> {
    const venue = await this.venues.findById(event.venue.id);
    if (!venue) throw AppError.notFound('Venue', event.venue.id);
    const index = indexSeats(venue.sections);

    const unknown = seatIds.filter((id) => !index.has(id));
    if (unknown.length > 0) {
      throw AppError.validation(
        [{ path: 'seatIds', code: 'custom', message: 'Unknown seats for this venue' }],
        `Unknown seats: ${unknown.join(', ')}`,
      );
    }
    const quote = await this.pricing.quoteEvent(event, now);
    return seatIds.map((id) => {
      const { section, row, seat } = index.get(id)!;
      const tier = quotedTier(quote, seat.category);
      return {
        seatId: seat.id,
        sectionCode: section.code,
        sectionName: section.name,
        sectionKind: section.kind,
        sectionIndex: section.index,
        row,
        number: seat.number,
        category: seat.category,
        basePrice: tier.basePrice,
        price: tier.price,
      };
    });
  }
}
