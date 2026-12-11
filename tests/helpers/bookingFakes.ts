import type { BookingRepository } from '../../src/modules/bookings/booking.repository.js';
import type {
  Booking,
  BookingPatch,
  BookingStatus,
  NewBooking,
} from '../../src/modules/bookings/booking.types.js';
import {
  type AcquireSeatsRequest,
  type AcquireSeatsResult,
  type ActiveSeatLock,
  type SeatLockRepository,
  type SeatLockState,
} from '../../src/modules/bookings/seatLock.repository.js';
import { type Page, type PageRequest, pageOffset } from '../../src/shared/http/pagination.js';

const objectId = (n: number, prefix: string) =>
  prefix + n.toString(16).padStart(24 - prefix.length, '0');

export class InMemoryBookingRepository implements BookingRepository {
  readonly bookings = new Map<string, Booking>();
  private sequence = 0;

  create(data: NewBooking): Promise<Booking> {
    this.sequence += 1;
    const created = new Date(data.heldAt.getTime() + this.sequence);
    const booking: Booking = {
      ...structuredClone(data),
      id: objectId(this.sequence, 'b'),
      version: 0,
      createdAt: created,
      updatedAt: created,
    };
    this.bookings.set(booking.id, booking);
    return Promise.resolve(structuredClone(booking));
  }

  findById(id: string): Promise<Booking | null> {
    const booking = this.bookings.get(id);
    return Promise.resolve(booking ? structuredClone(booking) : null);
  }

  delete(id: string): Promise<boolean> {
    return Promise.resolve(this.bookings.delete(id));
  }

  listByUser(
    userId: string,
    page: PageRequest,
    statuses?: BookingStatus[],
  ): Promise<Page<Booking>> {
    const items = [...this.bookings.values()]
      .filter((b) => b.userId === userId && (!statuses || statuses.includes(b.status)))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const start = pageOffset(page);
    return Promise.resolve({
      items: items.slice(start, start + page.limit).map((b) => structuredClone(b)),
      total: items.length,
      ...page,
    });
  }

  findActiveHold(userId: string, eventId: string, now: Date): Promise<Booking | null> {
    const found = [...this.bookings.values()].find(
      (b) =>
        b.userId === userId && b.event.id === eventId && b.status === 'HELD' && b.expiresAt > now,
    );
    return Promise.resolve(found ? structuredClone(found) : null);
  }

  findExpiredHolds(now: Date, limit: number): Promise<Booking[]> {
    const due = [...this.bookings.values()]
      .filter((b) => b.status === 'HELD' && b.expiresAt <= now)
      .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
      .slice(0, limit);
    return Promise.resolve(due.map((b) => structuredClone(b)));
  }

  transition(id: string, expectedVersion: number, patch: BookingPatch): Promise<Booking | null> {
    const booking = this.bookings.get(id);
    if (!booking || booking.version !== expectedVersion) return Promise.resolve(null);
    const updated: Booking = {
      ...booking,
      ...patch,
      version: booking.version + 1,
      updatedAt: new Date(booking.updatedAt.getTime() + 1),
    };
    this.bookings.set(id, updated);
    return Promise.resolve(structuredClone(updated));
  }
}

interface StoredLock {
  eventId: string;
  seatId: string;
  bookingId: string;
  userId: string;
  state: SeatLockState;
  expiresAt?: Date;
}

/**
 * Same contract as the MongoDB implementation. Each call runs synchronously
 * inside one microtask, which makes it atomic just like a single MongoDB write.
 */
export class InMemorySeatLockRepository implements SeatLockRepository {
  readonly locks = new Map<string, StoredLock>();
  /** Set to make the next `acquire` throw, simulating a database failure. */
  failNextAcquire: Error | null = null;

  private static key(eventId: string, seatId: string): string {
    return `${eventId}:${seatId}`;
  }

  acquire(request: AcquireSeatsRequest): Promise<AcquireSeatsResult> {
    if (this.failNextAcquire) {
      const error = this.failNextAcquire;
      this.failNextAcquire = null;
      return Promise.reject(error);
    }
    const { eventId, bookingId, userId, expiresAt, now } = request;
    const seatIds = [...new Set(request.seatIds)].sort();
    const taken = seatIds.filter((seatId) => {
      const lock = this.locks.get(InMemorySeatLockRepository.key(eventId, seatId));
      return lock && !(lock.state === 'HELD' && lock.expiresAt! <= now);
    });
    if (taken.length > 0) return Promise.resolve({ acquired: false, unavailable: taken });
    for (const seatId of seatIds) {
      this.locks.set(InMemorySeatLockRepository.key(eventId, seatId), {
        eventId,
        seatId,
        bookingId,
        userId,
        state: 'HELD',
        expiresAt,
      });
    }
    return Promise.resolve({ acquired: true });
  }

  sell(bookingId: string, expectedCount: number, now: Date): Promise<boolean> {
    const held = [...this.locks.values()].filter(
      (l) => l.bookingId === bookingId && l.state === 'HELD' && l.expiresAt! > now,
    );
    if (held.length !== expectedCount) {
      void this.release(bookingId);
      return Promise.resolve(false);
    }
    for (const lock of held) {
      lock.state = 'SOLD';
      delete lock.expiresAt;
    }
    return Promise.resolve(true);
  }

  release(bookingId: string): Promise<number> {
    let removed = 0;
    for (const [key, lock] of this.locks) {
      if (lock.bookingId === bookingId) {
        this.locks.delete(key);
        removed += 1;
      }
    }
    return Promise.resolve(removed);
  }

  findActive(eventId: string, now: Date): Promise<ActiveSeatLock[]> {
    const active = [...this.locks.values()]
      .filter((l) => l.eventId === eventId && (l.state === 'SOLD' || l.expiresAt! > now))
      .map(({ seatId, state, userId }) => ({ seatId, state, userId }));
    return Promise.resolve(active);
  }

  async countActive(eventId: string, now: Date): Promise<number> {
    return (await this.findActive(eventId, now)).length;
  }

  /** Test hook: hands a seat's lock to another booking, as a takeover after expiry would. */
  steal(eventId: string, seatId: string, bookingId: string): void {
    const lock = this.locks.get(InMemorySeatLockRepository.key(eventId, seatId));
    if (lock) lock.bookingId = bookingId;
  }
}
