import type { Page, PageRequest } from '../../shared/http/pagination.js';
import type { Booking, BookingPatch, BookingStatus, NewBooking } from './booking.types.js';

export interface BookingRepository {
  create(data: NewBooking): Promise<Booking>;
  findById(id: string): Promise<Booking | null>;
  delete(id: string): Promise<boolean>;
  /** The user's bookings, newest first, optionally limited to some statuses. */
  listByUser(userId: string, page: PageRequest, statuses?: BookingStatus[]): Promise<Page<Booking>>;
  /** The user's still-running hold for an event, if any. */
  findActiveHold(userId: string, eventId: string, now: Date): Promise<Booking | null>;
  /** HELD bookings whose hold ended at or before `now`, oldest first. */
  findExpiredHolds(now: Date, limit: number): Promise<Booking[]>;
  /**
   * Optimistic concurrency: applies `patch` and bumps the version only if the
   * stored version is still `expectedVersion`. Returns null when another
   * writer got there first (or the booking is gone).
   */
  transition(id: string, expectedVersion: number, patch: BookingPatch): Promise<Booking | null>;
}
