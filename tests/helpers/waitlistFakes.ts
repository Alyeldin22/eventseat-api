import type { WaitlistRepository } from '../../src/modules/waitlist/waitlist.repository.js';
import {
  ACTIVE_WAITLIST_STATUSES,
  type NewWaitlistEntry,
  type WaitlistEntry,
  type WaitlistPatch,
  WaitlistStatus,
} from '../../src/modules/waitlist/waitlist.types.js';

const objectId = (n: number) => 'c' + n.toString(16).padStart(23, '0');

/** Same contract as the MongoDB implementation, including the one-active-entry rule. */
export class InMemoryWaitlistRepository implements WaitlistRepository {
  readonly entries = new Map<string, WaitlistEntry>();
  private sequence = 0;

  create(data: NewWaitlistEntry): Promise<WaitlistEntry | null> {
    const clash = [...this.entries.values()].some(
      (e) =>
        e.eventId === data.eventId &&
        e.userId === data.userId &&
        ACTIVE_WAITLIST_STATUSES.includes(e.status),
    );
    if (clash) return Promise.resolve(null);
    this.sequence += 1;
    const entry: WaitlistEntry = {
      ...data,
      id: objectId(this.sequence),
      status: WaitlistStatus.WAITING,
      offeredAt: null,
      offerExpiresAt: null,
      leftAt: null,
      createdAt: data.joinedAt,
      updatedAt: data.joinedAt,
    };
    this.entries.set(entry.id, entry);
    return Promise.resolve(structuredClone(entry));
  }

  findActive(eventId: string, userId: string): Promise<WaitlistEntry | null> {
    const found = [...this.entries.values()].find(
      (e) =>
        e.eventId === eventId && e.userId === userId && ACTIVE_WAITLIST_STATUSES.includes(e.status),
    );
    return Promise.resolve(found ? structuredClone(found) : null);
  }

  listByStatus(eventId: string, statuses: readonly WaitlistStatus[]): Promise<WaitlistEntry[]> {
    return Promise.resolve(
      [...this.entries.values()]
        .filter((e) => e.eventId === eventId && statuses.includes(e.status))
        .map((e) => structuredClone(e)),
    );
  }

  transition(
    id: string,
    from: WaitlistStatus,
    patch: WaitlistPatch,
  ): Promise<WaitlistEntry | null> {
    const entry = this.entries.get(id);
    if (!entry || entry.status !== from) return Promise.resolve(null);
    const updated = { ...entry, ...patch };
    this.entries.set(id, updated);
    return Promise.resolve(structuredClone(updated));
  }

  expireOffers(eventId: string, now: Date): Promise<number> {
    let count = 0;
    for (const entry of this.entries.values()) {
      if (
        entry.eventId === eventId &&
        entry.status === WaitlistStatus.OFFERED &&
        entry.offerExpiresAt! <= now
      ) {
        entry.status = WaitlistStatus.EXPIRED;
        count += 1;
      }
    }
    return Promise.resolve(count);
  }
}
