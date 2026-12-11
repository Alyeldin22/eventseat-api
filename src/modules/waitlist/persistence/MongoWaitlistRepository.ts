import {
  isDuplicateKeyError,
  isValidObjectId,
} from '../../../infrastructure/database/mongoErrors.js';
import type { WaitlistRepository } from '../waitlist.repository.js';
import {
  ACTIVE_WAITLIST_STATUSES,
  type NewWaitlistEntry,
  type WaitlistEntry,
  type WaitlistPatch,
  WaitlistStatus,
} from '../waitlist.types.js';
import { type WaitlistEntryDocument, WaitlistEntryModel } from './waitlistEntry.model.js';

const isActive = (status: WaitlistStatus): boolean => ACTIVE_WAITLIST_STATUSES.includes(status);

function toEntry(doc: WaitlistEntryDocument): WaitlistEntry {
  return {
    id: doc._id.toHexString(),
    eventId: doc.eventId.toHexString(),
    userId: doc.userId.toHexString(),
    quantity: doc.quantity,
    accessible: doc.accessible,
    status: doc.status,
    joinedAt: doc.joinedAt,
    offeredAt: doc.offeredAt ?? null,
    offerExpiresAt: doc.offerExpiresAt ?? null,
    leftAt: doc.leftAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoWaitlistRepository implements WaitlistRepository {
  async create(data: NewWaitlistEntry): Promise<WaitlistEntry | null> {
    try {
      const doc = await WaitlistEntryModel.create({
        ...data,
        status: WaitlistStatus.WAITING,
        active: true,
      });
      return toEntry(doc.toObject<WaitlistEntryDocument>());
    } catch (error) {
      if (isDuplicateKeyError(error)) return null;
      throw error;
    }
  }

  async findActive(eventId: string, userId: string): Promise<WaitlistEntry | null> {
    if (!isValidObjectId(eventId) || !isValidObjectId(userId)) return null;
    const doc = await WaitlistEntryModel.findOne({ eventId, userId, active: true })
      .lean<WaitlistEntryDocument>()
      .exec();
    return doc ? toEntry(doc) : null;
  }

  async listByStatus(
    eventId: string,
    statuses: readonly WaitlistStatus[],
  ): Promise<WaitlistEntry[]> {
    if (!isValidObjectId(eventId)) return [];
    const docs = await WaitlistEntryModel.find({ eventId, status: { $in: statuses } })
      .lean<WaitlistEntryDocument[]>()
      .exec();
    return docs.map(toEntry);
  }

  async transition(
    id: string,
    from: WaitlistStatus,
    patch: WaitlistPatch,
  ): Promise<WaitlistEntry | null> {
    if (!isValidObjectId(id)) return null;
    const set = patch.status ? { ...patch, active: isActive(patch.status) } : patch;
    const doc = await WaitlistEntryModel.findOneAndUpdate(
      { _id: id, status: from },
      { $set: set },
      { new: true },
    )
      .lean<WaitlistEntryDocument>()
      .exec();
    return doc ? toEntry(doc) : null;
  }

  async expireOffers(eventId: string, now: Date): Promise<number> {
    if (!isValidObjectId(eventId)) return 0;
    const result = await WaitlistEntryModel.updateMany(
      { eventId, status: WaitlistStatus.OFFERED, offerExpiresAt: { $lte: now } },
      { $set: { status: WaitlistStatus.EXPIRED, active: false } },
    ).exec();
    return result.modifiedCount;
  }
}
