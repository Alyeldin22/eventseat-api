import type { BookingStatus } from '../booking.types.js';
import type { BookingState } from './BookingState.js';
import { CancelledState } from './CancelledState.js';
import { ConfirmedState } from './ConfirmedState.js';
import { ExpiredState } from './ExpiredState.js';
import { HeldState } from './HeldState.js';

export type { BookingTransition, SeatEffect, TransitionContext } from './BookingState.js';
export { BookingState } from './BookingState.js';

/** One shared, stateless instance per status (flyweights). */
const STATES: Readonly<Record<BookingStatus, BookingState>> = {
  HELD: new HeldState(),
  CONFIRMED: new ConfirmedState(),
  CANCELLED: new CancelledState(),
  EXPIRED: new ExpiredState(),
};

export function bookingStateFor(status: BookingStatus): BookingState {
  return STATES[status];
}
