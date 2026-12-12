import { contains } from '../../algorithms/timeWindow.js';
import { AppError, ErrorCode } from '../../shared/errors/index.js';
import { type DomainEventPublisher, noOpPublisher } from '../../shared/events/DomainEventBus.js';
import type { Clock } from '../../shared/time/clock.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { canManage } from '../auth/ownership.js';
import type { EventRepository } from '../events/event.repository.js';
import type { Event } from '../events/event.types.js';
import type { TicketCodec } from './security/TicketCodec.js';
import type { TicketEventMap } from './ticket.events.js';
import type { TicketRepository } from './ticket.repository.js';
import { type PublicTicket, type Ticket, TicketStatus, toPublicTicket } from './ticket.types.js';

export interface CheckInPolicy {
  /** The doors open this long before the event starts. */
  opensBeforeMs: number;
}

export interface CheckInSummary {
  eventId: string;
  /** Tickets that can still get in or already did. */
  issued: number;
  checkedIn: number;
  remaining: number;
  voided: number;
  opensAt: string;
  closesAt: string;
}

export interface CheckInResult {
  ticket: PublicTicket;
  summary: CheckInSummary;
}

/**
 * The door: organizers (of that event) and admins scan QR codes or type
 * short codes. Every rejection has its own error code, so the check-in
 * screen can tell staff exactly why ("already scanned at 19:42", "this
 * ticket is for another event", ...).
 */
export class CheckInService {
  constructor(
    private readonly tickets: TicketRepository,
    private readonly events: EventRepository,
    private readonly codec: TicketCodec,
    private readonly clock: Clock,
    private readonly policy: CheckInPolicy,
    private readonly domainEvents: DomainEventPublisher<TicketEventMap> = noOpPublisher(),
  ) {}

  async checkIn(actor: AuthPrincipal, eventId: string, code: string): Promise<CheckInResult> {
    const event = await this.requireManagedEvent(actor, eventId);
    const now = this.clock.now();
    const window = this.window(event);
    if (!contains(window, now)) {
      throw new AppError(ErrorCode.CHECK_IN_CLOSED, 'Check-in is not open for this event', {
        details: { opensAt: window.start.toISOString(), closesAt: window.end.toISOString() },
      });
    }

    const ticket = await this.find(event, code);
    if (ticket.event.id !== event.id) {
      throw new AppError(ErrorCode.TICKET_WRONG_EVENT, 'This ticket is for another event', {
        details: { eventTitle: ticket.event.title, startsAt: ticket.event.startsAt.toISOString() },
      });
    }

    const admitted = await this.tickets.checkIn(ticket.id, actor.userId, now);
    if (!admitted) {
      // Lost the race or it was never VALID: explain using the current state.
      const current = (await this.tickets.findById(ticket.id)) ?? ticket;
      throw this.rejection(current);
    }
    await this.domainEvents.publish('ticket.checkedIn', { ticket: admitted });
    return { ticket: toPublicTicket(admitted), summary: await this.summarize(event) };
  }

  async summary(actor: AuthPrincipal, eventId: string): Promise<CheckInSummary> {
    return this.summarize(await this.requireManagedEvent(actor, eventId));
  }

  private async find(event: Event, code: string): Promise<Ticket> {
    const decoded = this.codec.decode(code);
    if (decoded.kind === 'invalid') {
      throw new AppError(ErrorCode.TICKET_INVALID, 'This is not a valid EventSeat ticket');
    }
    const ticket =
      decoded.kind === 'signed'
        ? await this.tickets.findById(decoded.ticketId)
        : await this.tickets.findByShortCode(event.id, decoded.shortCode);
    if (!ticket) throw new AppError(ErrorCode.TICKET_NOT_FOUND, 'Ticket not found');
    return ticket;
  }

  private rejection(ticket: Ticket): AppError {
    if (ticket.status === TicketStatus.CHECKED_IN) {
      return new AppError(ErrorCode.TICKET_ALREADY_CHECKED_IN, 'Ticket was already checked in', {
        details: { checkedInAt: ticket.checkedInAt?.toISOString() ?? null },
      });
    }
    return new AppError(ErrorCode.TICKET_VOID, 'Ticket was cancelled', {
      details: { voidedAt: ticket.voidedAt?.toISOString() ?? null },
    });
  }

  private async summarize(event: Event): Promise<CheckInSummary> {
    const counts = await this.tickets.countByStatus(event.id);
    const window = this.window(event);
    return {
      eventId: event.id,
      issued: counts.VALID + counts.CHECKED_IN,
      checkedIn: counts.CHECKED_IN,
      remaining: counts.VALID,
      voided: counts.VOID,
      opensAt: window.start.toISOString(),
      closesAt: window.end.toISOString(),
    };
  }

  private window(event: Event): { start: Date; end: Date } {
    return {
      start: new Date(event.startsAt.getTime() - this.policy.opensBeforeMs),
      end: event.endsAt,
    };
  }

  /** Only the event's organizer or an admin; others get a 403 (the event itself is public). */
  private async requireManagedEvent(actor: AuthPrincipal, eventId: string): Promise<Event> {
    const event = await this.events.findById(eventId);
    if (!event) throw AppError.notFound('Event', eventId);
    if (!canManage(actor, event.organizerId)) throw AppError.forbidden();
    return event;
  }
}
