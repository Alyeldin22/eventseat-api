import type { Page, PageRequest } from '../../shared/http/pagination.js';
import type { NewTicket, Ticket, TicketStatus } from './ticket.types.js';

export interface TicketListFilter {
  statuses?: TicketStatus[];
  eventId?: string;
}

export type TicketCounts = Record<TicketStatus, number>;

export interface TicketRepository {
  /**
   * Inserts tickets. A unique index on (booking, seat) makes issuing
   * idempotent and one on (event, short code) keeps codes unique; on any
   * duplicate the call throws a duplicate-key error and the caller retries.
   */
  createMany(tickets: NewTicket[]): Promise<Ticket[]>;
  findById(id: string): Promise<Ticket | null>;
  findByShortCode(eventId: string, shortCode: string): Promise<Ticket | null>;
  findByBooking(bookingId: string): Promise<Ticket[]>;
  /** The holder's tickets, soonest event first. */
  listByUser(userId: string, page: PageRequest, filter?: TicketListFilter): Promise<Page<Ticket>>;
  /**
   * Atomic VALID → CHECKED_IN. Returns null when the ticket is not VALID any
   * more (already scanned, voided), so a ticket can never be admitted twice.
   */
  checkIn(id: string, by: string, at: Date): Promise<Ticket | null>;
  /** VALID tickets of the booking become VOID; returns how many changed. */
  voidByBooking(bookingId: string, at: Date): Promise<number>;
  countByStatus(eventId: string): Promise<TicketCounts>;
}
