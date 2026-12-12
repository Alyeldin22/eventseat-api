import { AppError, ErrorCode } from '../../shared/errors/index.js';
import { type DomainEventPublisher, noOpPublisher } from '../../shared/events/DomainEventBus.js';
import type { Clock } from '../../shared/time/clock.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { canManage } from '../auth/ownership.js';
import type { EventRepository } from '../events/event.repository.js';
import { type Event, EventStatus } from '../events/event.types.js';
import { assertEventVisible } from '../events/eventVisibility.js';
import type { OccupancyReader } from '../pricing/pricing.service.js';
import type { WaitlistEventMap } from './waitlist.events.js';
import type { WaitlistRepository } from './waitlist.repository.js';
import type { JoinWaitlistInput } from './waitlist.schemas.js';
import {
  type PublicWaitlistEntry,
  toPublicWaitlistEntry,
  type WaitlistEntry,
  WaitlistStatus,
} from './waitlist.types.js';
import { planOffers, positionOf, queueOrder } from './waitlistQueue.js';

export interface WaitlistPolicy {
  /** How long an offered buyer has to book before the seats go to the next in line. */
  offerTtlMs: number;
  /** Largest group one entry may ask for (the hold limit). */
  maxQuantity: number;
}

/**
 * A priority waitlist per event. The queue is not kept in memory: each
 * operation loads the event's entries and builds a binary heap from them in
 * O(n) (see `waitlistQueue.ts`), so several API instances always agree.
 *
 * When seats are released (`promote`), the free seats not already promised
 * to earlier offers are handed to waiting entries in queue order. An offer
 * is a priority window, not a hold: the buyer still books through the normal
 * flow, which remains the only thing that can lock a seat.
 */
export class WaitlistService {
  constructor(
    private readonly waitlist: WaitlistRepository,
    private readonly events: EventRepository,
    private readonly occupancy: OccupancyReader,
    private readonly clock: Clock,
    private readonly policy: WaitlistPolicy,
    private readonly domainEvents: DomainEventPublisher<WaitlistEventMap> = noOpPublisher(),
  ) {}

  async join(
    actor: AuthPrincipal,
    eventId: string,
    input: JoinWaitlistInput,
  ): Promise<PublicWaitlistEntry> {
    if (input.quantity > this.policy.maxQuantity) {
      throw new AppError(
        ErrorCode.HOLD_LIMIT_EXCEEDED,
        `At most ${this.policy.maxQuantity} seats can be requested at once`,
        { details: { max: this.policy.maxQuantity } },
      );
    }
    const now = this.clock.now();
    const event = await this.requireOnSale(eventId, actor, now);
    await this.waitlist.expireOffers(event.id, now);

    const created = await this.waitlist.create({
      eventId: event.id,
      userId: actor.userId,
      quantity: input.quantity,
      accessible: input.accessible,
      joinedAt: now,
    });
    if (!created) {
      throw new AppError(ErrorCode.WAITLIST_ALREADY_JOINED, 'You are already on the waitlist', {
        details: { eventId: event.id },
      });
    }
    return this.present(created);
  }

  /** The caller's active entry with their place in the queue. */
  async mine(actor: AuthPrincipal, eventId: string): Promise<PublicWaitlistEntry> {
    await this.waitlist.expireOffers(eventId, this.clock.now());
    const entry = await this.waitlist.findActive(eventId, actor.userId);
    if (!entry) throw AppError.notFound('Waitlist entry');
    return this.present(entry);
  }

  async leave(actor: AuthPrincipal, eventId: string): Promise<PublicWaitlistEntry> {
    const entry = await this.waitlist.findActive(eventId, actor.userId);
    if (!entry) throw AppError.notFound('Waitlist entry');
    const left = await this.waitlist.transition(entry.id, entry.status, {
      status: WaitlistStatus.LEFT,
      leftAt: this.clock.now(),
    });
    // It changed meanwhile (an offer arrived or expired); show what it is now.
    if (!left) return this.mine(actor, eventId);
    return toPublicWaitlistEntry(left, null);
  }

  /** Organizer view: offers first, then the waiting queue in order. */
  async queue(actor: AuthPrincipal, eventId: string): Promise<PublicWaitlistEntry[]> {
    const event = await this.events.findById(eventId);
    if (!event) throw AppError.notFound('Event', eventId);
    if (!canManage(actor, event.organizerId)) throw AppError.forbidden();
    await this.waitlist.expireOffers(event.id, this.clock.now());

    const entries = await this.waitlist.listByStatus(event.id, [
      WaitlistStatus.OFFERED,
      WaitlistStatus.WAITING,
    ]);
    const offered = queueOrder(entries.filter((e) => e.status === WaitlistStatus.OFFERED));
    const waiting = queueOrder(entries.filter((e) => e.status === WaitlistStatus.WAITING));
    return [
      ...offered.map((entry) => toPublicWaitlistEntry(entry, null)),
      ...waiting.map((entry, i) => toPublicWaitlistEntry(entry, i + 1)),
    ];
  }

  /** Organizer action: run a promotion now (e.g. after releasing seats by hand). */
  async promoteAs(actor: AuthPrincipal, eventId: string): Promise<PublicWaitlistEntry[]> {
    const event = await this.events.findById(eventId);
    if (!event) throw AppError.notFound('Event', eventId);
    if (!canManage(actor, event.organizerId)) throw AppError.forbidden();
    const offered = await this.promote(event.id);
    return offered.map((entry) => toPublicWaitlistEntry(entry, null));
  }

  /**
   * Offers free seats to the front of the queue. Called whenever seats are
   * released. Returns the entries that received an offer.
   */
  async promote(eventId: string): Promise<WaitlistEntry[]> {
    const now = this.clock.now();
    const event = await this.events.findById(eventId);
    if (!event || event.status !== EventStatus.PUBLISHED || event.startsAt <= now) return [];

    await this.waitlist.expireOffers(event.id, now);
    const [taken, entries] = await Promise.all([
      this.occupancy.countActive(event.id, now),
      this.waitlist.listByStatus(event.id, [WaitlistStatus.OFFERED, WaitlistStatus.WAITING]),
    ]);
    const promised = entries
      .filter((entry) => entry.status === WaitlistStatus.OFFERED)
      .reduce((sum, entry) => sum + entry.quantity, 0);
    const free = event.venue.capacity - taken - promised;
    if (free <= 0) return [];

    const waiting = entries.filter((entry) => entry.status === WaitlistStatus.WAITING);
    const { offered } = planOffers(waiting, free);
    const offerExpiresAt = new Date(now.getTime() + this.policy.offerTtlMs);

    const results: WaitlistEntry[] = [];
    for (const entry of offered) {
      const updated = await this.waitlist.transition(entry.id, WaitlistStatus.WAITING, {
        status: WaitlistStatus.OFFERED,
        offeredAt: now,
        offerExpiresAt,
      });
      // Null: the buyer left in the meantime; their seats simply stay free.
      if (updated) {
        results.push(updated);
        await this.domainEvents.publish('waitlist.offered', {
          entry: updated,
          eventTitle: event.title,
        });
      }
    }
    return results;
  }

  private async present(entry: WaitlistEntry): Promise<PublicWaitlistEntry> {
    if (entry.status !== WaitlistStatus.WAITING) return toPublicWaitlistEntry(entry, null);
    const waiting = await this.waitlist.listByStatus(entry.eventId, [WaitlistStatus.WAITING]);
    return toPublicWaitlistEntry(entry, positionOf(waiting, entry));
  }

  private async requireOnSale(eventId: string, viewer: AuthPrincipal, now: Date): Promise<Event> {
    const event = await this.events.findById(eventId);
    if (!event) throw AppError.notFound('Event', eventId);
    assertEventVisible(event, viewer);
    if (event.status !== EventStatus.PUBLISHED || event.startsAt <= now) {
      throw new AppError(ErrorCode.EVENT_NOT_BOOKABLE, 'Tickets for this event are not on sale', {
        details: { status: event.status },
      });
    }
    return event;
  }
}
