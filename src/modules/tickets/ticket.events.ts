import type { Ticket } from './ticket.types.js';

/** Domain events published by the ticket module (Observer pattern). */
export interface TicketEventMap {
  /** A confirmed booking got its tickets (published once, by the call that created them). */
  'tickets.issued': { bookingId: string; userId: string; tickets: Ticket[] };
  /** A ticket was scanned at the door. */
  'ticket.checkedIn': { ticket: Ticket };
}
