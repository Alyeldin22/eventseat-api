import { AppError, ErrorCode } from '../../../shared/errors/index.js';
import { type Booking, BookingStatus } from '../booking.types.js';
import { BookingState, type BookingTransition, type TransitionContext } from './BookingState.js';

/** Seats are sold. The buyer may still cancel until the cancellation cut-off. */
export class ConfirmedState extends BookingState {
  readonly status = BookingStatus.CONFIRMED;
  readonly locksSeats = true;
  readonly isFinal = false;

  override cancel(booking: Booking, ctx: TransitionContext): BookingTransition {
    const deadline = booking.event.startsAt.getTime() - ctx.cancellationCutoffMs;
    if (ctx.now.getTime() >= deadline) {
      throw new AppError(
        ErrorCode.BOOKING_NOT_CANCELLABLE,
        'Bookings can no longer be cancelled this close to the event',
        { details: { deadline: new Date(deadline).toISOString() } },
      );
    }
    return this.transition(BookingStatus.CANCELLED, 'RELEASE', { cancelledAt: ctx.now });
  }
}
