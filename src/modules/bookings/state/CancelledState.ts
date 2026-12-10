import { BookingStatus } from '../booking.types.js';
import { BookingState } from './BookingState.js';

/** Terminal: the seats went back on sale. */
export class CancelledState extends BookingState {
  readonly status = BookingStatus.CANCELLED;
  readonly locksSeats = false;
  readonly isFinal = true;
}
