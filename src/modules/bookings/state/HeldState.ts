import { hasEnded } from '../../../algorithms/timeWindow.js';
import { AppError, ErrorCode } from '../../../shared/errors/index.js';
import { type Booking, BookingStatus } from '../booking.types.js';
import { BookingState, type BookingTransition, type TransitionContext } from './BookingState.js';

/** Seats are reserved for the buyer until `expiresAt`. */
export class HeldState extends BookingState {
  readonly status = BookingStatus.HELD;
  readonly locksSeats = true;
  readonly isFinal = false;

  override confirm(booking: Booking, { now }: TransitionContext): BookingTransition {
    if (hasEnded({ end: booking.expiresAt }, now)) {
      throw new AppError(ErrorCode.BOOKING_EXPIRED, 'The seat hold has expired', {
        details: { expiresAt: booking.expiresAt.toISOString() },
      });
    }
    return this.transition(BookingStatus.CONFIRMED, 'SELL', { confirmedAt: now });
  }

  override cancel(_booking: Booking, { now }: TransitionContext): BookingTransition {
    return this.transition(BookingStatus.CANCELLED, 'RELEASE', { cancelledAt: now });
  }

  override expire(booking: Booking, ctx: TransitionContext): BookingTransition {
    if (!hasEnded({ end: booking.expiresAt }, ctx.now)) throw this.illegal('expire');
    return this.transition(BookingStatus.EXPIRED, 'RELEASE', { expiredAt: ctx.now });
  }
}
