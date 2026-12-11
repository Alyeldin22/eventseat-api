import type {
  NewWaitlistEntry,
  WaitlistEntry,
  WaitlistPatch,
  WaitlistStatus,
} from './waitlist.types.js';

export interface WaitlistRepository {
  /**
   * Adds a WAITING entry. Returns null when the user already has an active
   * (WAITING or OFFERED) entry for the event; the store enforces this.
   */
  create(data: NewWaitlistEntry): Promise<WaitlistEntry | null>;
  /** The user's WAITING or OFFERED entry for the event. */
  findActive(eventId: string, userId: string): Promise<WaitlistEntry | null>;
  listByStatus(eventId: string, statuses: readonly WaitlistStatus[]): Promise<WaitlistEntry[]>;
  /**
   * Applies `patch` only if the entry is still in `from`: a status-guarded
   * compare-and-set, so a leave and an offer cannot both apply. Null when
   * the entry moved on (or does not exist).
   */
  transition(id: string, from: WaitlistStatus, patch: WaitlistPatch): Promise<WaitlistEntry | null>;
  /** OFFERED entries of the event whose offer ended at or before `now` become EXPIRED. */
  expireOffers(eventId: string, now: Date): Promise<number>;
}
