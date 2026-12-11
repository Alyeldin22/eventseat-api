/**
 * Waitlist lifecycle:
 *   WAITING → OFFERED (seats freed up; the buyer has a window to book)
 *   WAITING / OFFERED → LEFT (the buyer gave up)
 *   OFFERED → EXPIRED (the window ran out)
 * Only WAITING and OFFERED entries are active; a user has at most one active
 * entry per event.
 */
export const WaitlistStatus = {
  WAITING: 'WAITING',
  OFFERED: 'OFFERED',
  LEFT: 'LEFT',
  EXPIRED: 'EXPIRED',
} as const;
export type WaitlistStatus = (typeof WaitlistStatus)[keyof typeof WaitlistStatus];
export const WAITLIST_STATUSES: readonly WaitlistStatus[] = Object.values(WaitlistStatus);
export const ACTIVE_WAITLIST_STATUSES: readonly WaitlistStatus[] = [
  WaitlistStatus.WAITING,
  WaitlistStatus.OFFERED,
];

export interface WaitlistEntry {
  id: string;
  eventId: string;
  userId: string;
  /** Seats wanted together. */
  quantity: number;
  /** Needs step-free / accessible seating; served first. */
  accessible: boolean;
  status: WaitlistStatus;
  joinedAt: Date;
  offeredAt: Date | null;
  offerExpiresAt: Date | null;
  leftAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewWaitlistEntry = Pick<
  WaitlistEntry,
  'eventId' | 'userId' | 'quantity' | 'accessible' | 'joinedAt'
>;

export type WaitlistPatch = Partial<
  Pick<WaitlistEntry, 'status' | 'offeredAt' | 'offerExpiresAt' | 'leftAt'>
>;

export interface PublicWaitlistEntry {
  id: string;
  eventId: string;
  userId: string;
  quantity: number;
  accessible: boolean;
  status: WaitlistStatus;
  /** 1-based place in the queue while WAITING; null otherwise. */
  position: number | null;
  joinedAt: string;
  offeredAt: string | null;
  offerExpiresAt: string | null;
}

const iso = (date: Date | null): string | null => date?.toISOString() ?? null;

export function toPublicWaitlistEntry(
  entry: WaitlistEntry,
  position: number | null,
): PublicWaitlistEntry {
  return {
    id: entry.id,
    eventId: entry.eventId,
    userId: entry.userId,
    quantity: entry.quantity,
    accessible: entry.accessible,
    status: entry.status,
    position,
    joinedAt: entry.joinedAt.toISOString(),
    offeredAt: iso(entry.offeredAt),
    offerExpiresAt: iso(entry.offerExpiresAt),
  };
}
