import type { Booking, BookingStatus } from './booking.types.js';

/** What a seat looks like to everyone else after a change. */
export const SeatStatus = {
  HELD: 'HELD',
  SOLD: 'SOLD',
  FREE: 'FREE',
} as const;
export type SeatStatus = (typeof SeatStatus)[keyof typeof SeatStatus];

export interface SeatsChanged {
  eventId: string;
  bookingId: string;
  /** The buyer behind the change; never broadcast to other clients. */
  userId: string;
  seatIds: string[];
  status: SeatStatus;
  at: Date;
}

/**
 * Domain events published by `BookingService` (Observer pattern). Observers
 * subscribe in the composition root: real-time seat broadcasts, ticket
 * issuing, notifications and the waitlist.
 */
export interface BookingEventMap {
  /** Seats were held, sold or freed. */
  'seats.changed': SeatsChanged;
  /** A hold was checked out. */
  'booking.confirmed': { booking: Booking };
  /** A hold was released or a confirmed booking cancelled; `previousStatus` tells which. */
  'booking.cancelled': { booking: Booking; previousStatus: BookingStatus };
  /** A hold ran out before checkout. */
  'booking.expired': { booking: Booking };
}
