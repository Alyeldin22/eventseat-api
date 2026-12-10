import { AppError, ErrorCode } from '../../../shared/errors/index.js';
import { type Booking, BookingStatus } from '../booking.types.js';
import { BookingState, type BookingTransition } from './BookingState.js';

/** Terminal: the hold ran out and the seats went back on sale. */
export class ExpiredState extends BookingState {
  readonly status = BookingStatus.EXPIRED;
  readonly locksSeats = false;
  readonly isFinal = true;

  /** A more useful error than a generic illegal transition: the buyer was simply too slow. */
  override confirm(booking: Booking): BookingTransition {
    throw new AppError(ErrorCode.BOOKING_EXPIRED, 'The seat hold has expired', {
      details: { expiresAt: booking.expiresAt.toISOString() },
    });
  }
}
