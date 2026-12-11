import {
  isDuplicateKeyError,
  isValidObjectId,
} from '../../../infrastructure/database/mongoErrors.js';
import {
  type AcquireSeatsRequest,
  type AcquireSeatsResult,
  type ActiveSeatLock,
  type SeatLockRepository,
  SeatLockState,
} from '../seatLock.repository.js';
import { type SeatLockDocument, SeatLockModel } from './seatLock.model.js';

/** Sold seats and holds that have not run out. Served by the `{ eventId, seatId }` index. */
function activeFilter(eventId: string, now: Date) {
  return {
    eventId,
    $or: [{ state: SeatLockState.SOLD }, { state: SeatLockState.HELD, expiresAt: { $gt: now } }],
  };
}

/**
 * Seat locks backed by a unique `{ eventId, seatId }` index.
 *
 * Acquiring one seat is a single conditional upsert:
 *   - no lock yet           → the upsert inserts one;
 *   - an expired hold       → the filter matches and the lock is taken over;
 *   - a running hold / sold → the filter does not match, the upsert tries to
 *                             insert and the unique index rejects it (E11000).
 * MongoDB applies each of these atomically, so two buyers racing for the same
 * seat can never both win, on one API instance or many.
 */
export class MongoSeatLockRepository implements SeatLockRepository {
  async acquire(request: AcquireSeatsRequest): Promise<AcquireSeatsResult> {
    const { eventId, bookingId, userId, expiresAt, now } = request;
    // A fixed order means two overlapping requests contend on the same first
    // seat, so one fails fast instead of both ending half-locked.
    const seatIds = [...new Set(request.seatIds)].sort();
    const locked: string[] = [];

    for (const seatId of seatIds) {
      try {
        await SeatLockModel.updateOne(
          { eventId, seatId, state: SeatLockState.HELD, expiresAt: { $lte: now } },
          { $set: { bookingId, userId, state: SeatLockState.HELD, expiresAt } },
          { upsert: true },
        ).exec();
        locked.push(seatId);
      } catch (error) {
        if (!isDuplicateKeyError(error)) {
          await this.releaseSeats(bookingId, locked);
          throw error;
        }
        await this.releaseSeats(bookingId, locked);
        const taken = await this.unavailableAmong(eventId, seatIds, now);
        // The colliding seat may have been freed a moment later; still report it.
        const unavailable = [...new Set([...taken, seatId])].sort();
        return { acquired: false, unavailable };
      }
    }
    return { acquired: true };
  }

  async sell(bookingId: string, expectedCount: number, now: Date): Promise<boolean> {
    if (!isValidObjectId(bookingId)) return false;
    const result = await SeatLockModel.updateMany(
      { bookingId, state: SeatLockState.HELD, expiresAt: { $gt: now } },
      { $set: { state: SeatLockState.SOLD }, $unset: { expiresAt: 1 } },
    ).exec();
    if (result.modifiedCount === expectedCount) return true;
    // Some hold was lost (taken over after it expired): undo the partial sale.
    await this.release(bookingId);
    return false;
  }

  async release(bookingId: string): Promise<number> {
    if (!isValidObjectId(bookingId)) return 0;
    const result = await SeatLockModel.deleteMany({ bookingId }).exec();
    return result.deletedCount;
  }

  async findActive(eventId: string, now: Date): Promise<ActiveSeatLock[]> {
    if (!isValidObjectId(eventId)) return [];
    const docs = await SeatLockModel.find(activeFilter(eventId, now), {
      seatId: 1,
      state: 1,
      userId: 1,
    })
      .lean<Pick<SeatLockDocument, 'seatId' | 'state' | 'userId'>[]>()
      .exec();
    return docs.map((doc) => ({
      seatId: doc.seatId,
      state: doc.state,
      userId: doc.userId.toHexString(),
    }));
  }

  async countActive(eventId: string, now: Date): Promise<number> {
    if (!isValidObjectId(eventId)) return 0;
    return SeatLockModel.countDocuments(activeFilter(eventId, now)).exec();
  }

  /** Only this booking's locks are removed, never a lock someone else just took. */
  private async releaseSeats(bookingId: string, seatIds: string[]): Promise<void> {
    if (seatIds.length === 0) return;
    await SeatLockModel.deleteMany({ bookingId, seatId: { $in: seatIds } }).exec();
  }

  private async unavailableAmong(eventId: string, seatIds: string[], now: Date): Promise<string[]> {
    const wanted = new Set(seatIds);
    const active = await this.findActive(eventId, now);
    return active
      .map((lock) => lock.seatId)
      .filter((id) => wanted.has(id))
      .sort();
  }
}
