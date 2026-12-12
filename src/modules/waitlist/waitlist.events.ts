import type { WaitlistEntry } from './waitlist.types.js';

/** Domain events published by `WaitlistService` (Observer pattern). */
export interface WaitlistEventMap {
  /** Seats were offered to a waiting buyer; they have until `entry.offerExpiresAt` to book. */
  'waitlist.offered': { entry: WaitlistEntry; eventTitle: string };
}
