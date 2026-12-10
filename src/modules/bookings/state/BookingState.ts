import { AppError, ErrorCode } from '../../../shared/errors/index.js';
import {
  BOOKING_ACTIONS,
  type Booking,
  type BookingAction,
  type BookingPatch,
  type BookingStatus,
} from '../booking.types.js';

const PAST_TENSE: Readonly<Record<BookingAction, string>> = {
  confirm: 'confirmed',
  cancel: 'cancelled',
  expire: 'expired',
};

/** What must happen to the booking's seat locks when a transition is applied. */
export type SeatEffect = 'SELL' | 'RELEASE' | 'NONE';

export interface TransitionContext {
  now: Date;
  /** Confirmed bookings can be cancelled until this long before the event starts. */
  cancellationCutoffMs: number;
}

/** A decided, not yet persisted, status change. The service applies it. */
export interface BookingTransition {
  from: BookingStatus;
  to: BookingStatus;
  seats: SeatEffect;
  patch: BookingPatch;
}

/**
 * State pattern: one object per booking status decides which actions are
 * legal and what they do. States are stateless flyweights; the booking data
 * comes in as an argument and the result is a plain `BookingTransition`, so
 * the rules are pure and the service owns persistence and side effects.
 *
 * Every action is illegal by default; each concrete state overrides only what
 * it allows.
 */
export abstract class BookingState {
  abstract readonly status: BookingStatus;
  /** Whether the booking's seats are locked (held or sold) in this state. */
  abstract readonly locksSeats: boolean;
  /** Terminal states accept no further action. */
  abstract readonly isFinal: boolean;

  confirm(_booking: Booking, _ctx: TransitionContext): BookingTransition {
    throw this.illegal('confirm');
  }

  cancel(_booking: Booking, _ctx: TransitionContext): BookingTransition {
    throw this.illegal('cancel');
  }

  expire(_booking: Booking, _ctx: TransitionContext): BookingTransition {
    throw this.illegal('expire');
  }

  /** Dispatches an action by name. */
  apply(action: BookingAction, booking: Booking, ctx: TransitionContext): BookingTransition {
    switch (action) {
      case 'confirm':
        return this.confirm(booking, ctx);
      case 'cancel':
        return this.cancel(booking, ctx);
      case 'expire':
        return this.expire(booking, ctx);
    }
  }

  /** Actions that would succeed right now; `expire` is internal and never offered. */
  availableActions(booking: Booking, ctx: TransitionContext): BookingAction[] {
    return BOOKING_ACTIONS.filter((action) => {
      if (action === 'expire') return false;
      try {
        this.apply(action, booking, ctx);
        return true;
      } catch {
        return false;
      }
    });
  }

  protected transition(
    to: BookingStatus,
    seats: SeatEffect,
    patch: BookingPatch,
  ): BookingTransition {
    return { from: this.status, to, seats, patch: { ...patch, status: to } };
  }

  protected illegal(action: BookingAction): AppError {
    return new AppError(
      ErrorCode.INVALID_STATUS_TRANSITION,
      `A ${this.status.toLowerCase()} booking cannot be ${PAST_TENSE[action]}`,
      { details: { from: this.status, action } },
    );
  }
}
