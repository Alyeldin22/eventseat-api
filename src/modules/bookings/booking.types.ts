import type { Currency } from '../events/event.types.js';
import type { SeatCategory, SectionKind } from '../venues/venue.types.js';

/**
 * Booking lifecycle: HELD → CONFIRMED → CANCELLED, or HELD → CANCELLED / EXPIRED.
 * The behaviour of each status lives in `state/` (State pattern).
 */
export const BookingStatus = {
  HELD: 'HELD',
  CONFIRMED: 'CONFIRMED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
} as const;
export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];
export const BOOKING_STATUSES: readonly BookingStatus[] = Object.values(BookingStatus);

export const BOOKING_ACTIONS = ['confirm', 'cancel', 'expire'] as const;
export type BookingAction = (typeof BOOKING_ACTIONS)[number];

/** One seat in a booking, with the price fixed at the moment it was held. */
export interface BookedSeat {
  seatId: string;
  sectionCode: string;
  sectionName: string;
  /** Kind and index let clients translate the section name ("Stand 3"). */
  sectionKind: SectionKind;
  sectionIndex: number;
  row: string;
  number: number;
  category: SeatCategory;
  /** The organizer's tier price at the time of the hold, minor units. */
  basePrice: number;
  /** What the buyer pays after dynamic pricing, minor units. */
  price: number;
}

/** What a booking needs to know about its event without a lookup. */
export interface BookingEventSnapshot {
  id: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  venueName: string;
  city: string;
}

export interface Booking {
  id: string;
  userId: string;
  event: BookingEventSnapshot;
  seats: BookedSeat[];
  currency: Currency;
  /** Sum of seat prices, minor units. */
  total: number;
  status: BookingStatus;
  heldAt: Date;
  /** End of the hold window. Kept after confirmation for the record. */
  expiresAt: Date;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
  expiredAt: Date | null;
  /** Optimistic-concurrency token: every status change must name the version it read. */
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export type NewBooking = Omit<Booking, 'id' | 'version' | 'createdAt' | 'updatedAt'>;

export type BookingPatch = Partial<
  Pick<Booking, 'status' | 'confirmedAt' | 'cancelledAt' | 'expiredAt'>
>;

export interface PublicBooking {
  id: string;
  userId: string;
  event: {
    id: string;
    title: string;
    startsAt: string;
    endsAt: string;
    venueName: string;
    city: string;
  };
  seats: BookedSeat[];
  currency: Currency;
  total: number;
  status: BookingStatus;
  heldAt: string;
  expiresAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
  /** What the caller may do next, so the client does not duplicate the lifecycle rules. */
  actions: BookingAction[];
  createdAt: string;
  updatedAt: string;
}

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

export function toPublicBooking(booking: Booking, actions: BookingAction[]): PublicBooking {
  return {
    id: booking.id,
    userId: booking.userId,
    event: {
      ...booking.event,
      startsAt: booking.event.startsAt.toISOString(),
      endsAt: booking.event.endsAt.toISOString(),
    },
    seats: booking.seats,
    currency: booking.currency,
    total: booking.total,
    status: booking.status,
    heldAt: booking.heldAt.toISOString(),
    expiresAt: booking.expiresAt.toISOString(),
    confirmedAt: iso(booking.confirmedAt),
    cancelledAt: iso(booking.cancelledAt),
    expiredAt: iso(booking.expiredAt),
    actions,
    createdAt: booking.createdAt.toISOString(),
    updatedAt: booking.updatedAt.toISOString(),
  };
}

/** Live status of the seats of one event; seats not listed are free. */
export interface SeatAvailability {
  eventId: string;
  held: string[];
  sold: string[];
  /** Seats held by the caller (a subset of `held`). Empty for anonymous callers. */
  mine: string[];
}
