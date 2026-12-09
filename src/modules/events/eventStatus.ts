import { AppError, ErrorCode } from '../../shared/errors/index.js';
import { EventStatus } from './event.types.js';

/**
 * Allowed event status changes. Deliberately a small table rather than a
 * State-pattern hierarchy: events have three states and no per-state
 * behaviour. (Bookings, with timers and side effects, get the State pattern.)
 */
const TRANSITIONS: Readonly<Record<EventStatus, readonly EventStatus[]>> = {
  DRAFT: [EventStatus.PUBLISHED, EventStatus.CANCELLED],
  PUBLISHED: [EventStatus.CANCELLED],
  CANCELLED: [],
};

export function canTransition(from: EventStatus, to: EventStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: EventStatus, to: EventStatus): void {
  if (!canTransition(from, to)) {
    throw new AppError(
      ErrorCode.INVALID_STATUS_TRANSITION,
      `An event cannot go from ${from} to ${to}`,
      { details: { from, to } },
    );
  }
}
