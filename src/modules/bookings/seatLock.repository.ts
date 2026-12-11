export const SeatLockState = {
  HELD: 'HELD',
  SOLD: 'SOLD',
} as const;
export type SeatLockState = (typeof SeatLockState)[keyof typeof SeatLockState];
export const SEAT_LOCK_STATES: readonly SeatLockState[] = Object.values(SeatLockState);

export interface AcquireSeatsRequest {
  eventId: string;
  seatIds: readonly string[];
  bookingId: string;
  userId: string;
  expiresAt: Date;
  now: Date;
}

export type AcquireSeatsResult = { acquired: true } | { acquired: false; unavailable: string[] };

/** A seat that is not free right now. */
export interface ActiveSeatLock {
  seatId: string;
  state: SeatLockState;
  userId: string;
}

/**
 * One lock per (event, seat), enforced by the store itself (a unique index in
 * MongoDB). This is what guarantees a seat can never be held or sold twice,
 * whatever the number of API instances.
 */
export interface SeatLockRepository {
  /**
   * Locks every seat for the booking, or none of them. A seat whose hold has
   * expired is taken over; a running hold or a sold seat makes the request fail
   * with the list of seats that are unavailable.
   */
  acquire(request: AcquireSeatsRequest): Promise<AcquireSeatsResult>;
  /**
   * Turns the booking's held locks into sold ones if all `expectedCount` of
   * them are still held by it and unexpired. All-or-nothing: when any lock was
   * lost, the booking's remaining locks are released and false is returned.
   */
  sell(bookingId: string, expectedCount: number, now: Date): Promise<boolean>;
  /** Removes every lock of the booking; returns how many were removed. */
  release(bookingId: string): Promise<number>;
  /** Sold seats and unexpired holds for an event. */
  findActive(eventId: string, now: Date): Promise<ActiveSeatLock[]>;
  /** How many seats `findActive` would return, without loading them. */
  countActive(eventId: string, now: Date): Promise<number>;
}
