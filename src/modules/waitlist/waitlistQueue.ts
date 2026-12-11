import { ascendingBy, type Comparator, MinHeap, withTieBreaker } from '../../algorithms/minHeap.js';
import type { WaitlistEntry } from './waitlist.types.js';

type Queued = Pick<WaitlistEntry, 'id' | 'accessible' | 'joinedAt' | 'quantity'>;

/**
 * Queue order: buyers who need accessible seating first, then first come,
 * first served. The id breaks exact timestamp ties so the order is total and
 * the same on every run.
 */
export const waitlistOrder: Comparator<Queued> = withTieBreaker<Queued>(
  ascendingBy((entry) => (entry.accessible ? 0 : 1)),
  ascendingBy((entry) => entry.joinedAt.getTime()),
  (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
);

/** The whole queue in order: heapify O(n), then n pops O(n log n). */
export function queueOrder<T extends Queued>(entries: readonly T[]): T[] {
  return MinHeap.from(entries, waitlistOrder).drain();
}

/** 1-based place of `entry` among `entries` (O(n), no sorting needed). */
export function positionOf(entries: readonly Queued[], entry: Queued): number {
  let ahead = 0;
  for (const other of entries) {
    if (other.id !== entry.id && waitlistOrder(other, entry) < 0) ahead += 1;
  }
  return ahead + 1;
}

export interface OfferPlan<T> {
  offered: T[];
  /** Seats still free after the offers. */
  remaining: number;
}

/**
 * Which waiting entries get an offer when `freeSeats` seats open up.
 *
 * Entries come off a min-heap in queue order. An entry whose group fits is
 * offered; one that does not fit is passed over (it keeps its place for the
 * next release), so a smaller group behind it can use seats that would
 * otherwise stay empty. Stops as soon as no seats are left: only the entries
 * actually offered are popped, O(k log n) after an O(n) heapify.
 */
export function planOffers<T extends Queued>(
  waiting: readonly T[],
  freeSeats: number,
): OfferPlan<T> {
  const heap = MinHeap.from(waiting, waitlistOrder);
  const offered: T[] = [];
  let remaining = Math.max(0, Math.floor(freeSeats));
  while (remaining > 0 && !heap.isEmpty()) {
    const next = heap.pop()!;
    if (next.quantity <= remaining) {
      offered.push(next);
      remaining -= next.quantity;
    }
  }
  return { offered, remaining };
}
