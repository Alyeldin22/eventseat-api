import type { SeatCategory, SectionKind } from '../venues/venue.types.js';
import { formatShortCode } from './security/TicketCodec.js';

/**
 * Ticket lifecycle: VALID → CHECKED_IN (scanned at the door) or
 * VALID → VOID (the booking was cancelled). Both end states are final.
 */
export const TicketStatus = {
  VALID: 'VALID',
  CHECKED_IN: 'CHECKED_IN',
  VOID: 'VOID',
} as const;
export type TicketStatus = (typeof TicketStatus)[keyof typeof TicketStatus];
export const TICKET_STATUSES: readonly TicketStatus[] = Object.values(TicketStatus);

export interface TicketSeat {
  seatId: string;
  sectionCode: string;
  sectionName: string;
  sectionKind: SectionKind;
  sectionIndex: number;
  row: string;
  number: number;
  category: SeatCategory;
}

export interface TicketEventSnapshot {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  venueName: string;
  city: string;
}

/** One admission: a confirmed booking gets one ticket per seat. */
export interface Ticket {
  id: string;
  bookingId: string;
  userId: string;
  event: TicketEventSnapshot;
  seat: TicketSeat;
  /** Human-typable code, unique per event, for when a QR code cannot be scanned. */
  shortCode: string;
  status: TicketStatus;
  issuedAt: Date;
  checkedInAt: Date | null;
  /** The organizer or admin who scanned it. */
  checkedInBy: string | null;
  voidedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewTicket = Pick<
  Ticket,
  'bookingId' | 'userId' | 'event' | 'seat' | 'shortCode' | 'issuedAt'
>;

export interface PublicTicket {
  id: string;
  bookingId: string;
  event: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string;
    venueName: string;
    city: string;
  };
  seat: TicketSeat;
  /** Formatted for display: `ABCDE-12345`. */
  shortCode: string;
  status: TicketStatus;
  issuedAt: string;
  checkedInAt: string | null;
  voidedAt: string | null;
}

/** A single ticket as its holder sees it: with the QR code to show at the door. */
export interface TicketWithQr extends PublicTicket {
  /** What the QR code encodes; check-in accepts it as the `code`. */
  qrPayload: string;
  /** `data:image/png;base64,...` rendering of `qrPayload`. */
  qrDataUrl: string;
}

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

export function toPublicTicket(ticket: Ticket): PublicTicket {
  return {
    id: ticket.id,
    bookingId: ticket.bookingId,
    event: {
      ...ticket.event,
      startsAt: ticket.event.startsAt.toISOString(),
      endsAt: ticket.event.endsAt.toISOString(),
    },
    seat: ticket.seat,
    shortCode: formatShortCode(ticket.shortCode),
    status: ticket.status,
    issuedAt: ticket.issuedAt.toISOString(),
    checkedInAt: iso(ticket.checkedInAt),
    voidedAt: iso(ticket.voidedAt),
  };
}
