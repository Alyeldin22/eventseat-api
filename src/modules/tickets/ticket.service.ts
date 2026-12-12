import { isDuplicateKeyError } from '../../infrastructure/database/mongoErrors.js';
import { AppError, ErrorCode } from '../../shared/errors/index.js';
import { type DomainEventPublisher, noOpPublisher } from '../../shared/events/DomainEventBus.js';
import { mapPage, type Page } from '../../shared/http/pagination.js';
import type { Clock } from '../../shared/time/clock.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import { canManage } from '../auth/ownership.js';
import type { BookingRepository } from '../bookings/booking.repository.js';
import { type Booking, BookingStatus } from '../bookings/booking.types.js';
import { generateShortCode, type TicketCodec } from './security/TicketCodec.js';
import type { TicketEventMap } from './ticket.events.js';
import type { TicketRepository } from './ticket.repository.js';
import type { ListMyTicketsQuery } from './ticket.schemas.js';
import {
  type NewTicket,
  type PublicTicket,
  type Ticket,
  type TicketWithQr,
  toPublicTicket,
} from './ticket.types.js';
import type { TicketQrRenderer } from './TicketQrRenderer.js';

/** A short-code collision or a concurrent issue for the same booking: re-read and retry. */
const MAX_ISSUE_ATTEMPTS = 3;

const bySeat = (a: Ticket, b: Ticket): number => a.seat.seatId.localeCompare(b.seat.seatId);

/**
 * Tickets for confirmed bookings: one per seat, each with a signed QR code.
 *
 * Issuing is idempotent (unique booking + seat index), so it is safe to call
 * from the `booking.confirmed` observer and again when a holder opens their
 * booking: if the observer ever failed, the second call heals it.
 */
export class TicketService {
  constructor(
    private readonly tickets: TicketRepository,
    private readonly bookings: BookingRepository,
    private readonly codec: TicketCodec,
    private readonly qr: TicketQrRenderer,
    private readonly clock: Clock,
    private readonly domainEvents: DomainEventPublisher<TicketEventMap> = noOpPublisher(),
    private readonly newShortCode: () => string = generateShortCode,
  ) {}

  /** Makes sure every seat of a confirmed booking has a ticket; returns them all. */
  async issueForBooking(booking: Booking): Promise<Ticket[]> {
    if (booking.status !== BookingStatus.CONFIRMED) return this.tickets.findByBooking(booking.id);

    let lastError: unknown;
    for (let attempt = 0; attempt < MAX_ISSUE_ATTEMPTS; attempt += 1) {
      const existing = await this.tickets.findByBooking(booking.id);
      const issued = new Set(existing.map((ticket) => ticket.seat.seatId));
      const missing = booking.seats.filter((seat) => !issued.has(seat.seatId));
      if (missing.length === 0) return existing;

      try {
        const created = await this.tickets.createMany(
          missing.map((seat) => this.newTicket(booking, seat)),
        );
        await this.domainEvents.publish('tickets.issued', {
          bookingId: booking.id,
          userId: booking.userId,
          tickets: created,
        });
        return [...existing, ...created].sort(bySeat);
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        lastError = error;
      }
    }
    throw lastError;
  }

  /** The booking was cancelled: its unused tickets stop being valid. */
  voidForBooking(bookingId: string): Promise<number> {
    return this.tickets.voidByBooking(bookingId, this.clock.now());
  }

  async listMine(actor: AuthPrincipal, query: ListMyTicketsQuery): Promise<Page<PublicTicket>> {
    const page = await this.tickets.listByUser(actor.userId, query, {
      statuses: query.status,
      eventId: query.eventId,
    });
    return mapPage(page, toPublicTicket);
  }

  /** One ticket with its QR code. Holder or admin; anyone else gets a 404. */
  async getMine(actor: AuthPrincipal, id: string): Promise<TicketWithQr> {
    const ticket = await this.tickets.findById(id);
    if (!ticket || !canManage(actor, ticket.userId)) {
      throw new AppError(ErrorCode.TICKET_NOT_FOUND, 'Ticket not found');
    }
    const qrPayload = this.codec.encode(ticket.id);
    return {
      ...toPublicTicket(ticket),
      qrPayload,
      qrDataUrl: await this.qr.toDataUrl(qrPayload),
    };
  }

  /** The tickets of one of the caller's bookings (issuing any that are missing). */
  async forBooking(actor: AuthPrincipal, bookingId: string): Promise<PublicTicket[]> {
    const booking = await this.bookings.findById(bookingId);
    if (!booking || !canManage(actor, booking.userId))
      throw AppError.notFound('Booking', bookingId);
    const tickets = await this.issueForBooking(booking);
    return tickets.map(toPublicTicket);
  }

  private newTicket(booking: Booking, seat: Booking['seats'][number]): NewTicket {
    return {
      bookingId: booking.id,
      userId: booking.userId,
      event: booking.event,
      seat: {
        seatId: seat.seatId,
        sectionCode: seat.sectionCode,
        sectionName: seat.sectionName,
        sectionKind: seat.sectionKind,
        sectionIndex: seat.sectionIndex,
        row: seat.row,
        number: seat.number,
        category: seat.category,
      },
      shortCode: this.newShortCode(),
      issuedAt: this.clock.now(),
    };
  }
}
