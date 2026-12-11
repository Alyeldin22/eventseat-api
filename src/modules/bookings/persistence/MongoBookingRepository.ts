import type { FilterQuery } from 'mongoose';
import { isValidObjectId } from '../../../infrastructure/database/mongoErrors.js';
import { type Page, type PageRequest, pageOffset } from '../../../shared/http/pagination.js';
import type { BookingRepository } from '../booking.repository.js';
import {
  type Booking,
  type BookingPatch,
  BookingStatus,
  type NewBooking,
} from '../booking.types.js';
import { type BookingDocument, BookingModel } from './booking.model.js';

function toBooking(doc: BookingDocument): Booking {
  return {
    id: doc._id.toHexString(),
    userId: doc.userId.toHexString(),
    event: {
      id: doc.event.id.toHexString(),
      title: doc.event.title,
      startsAt: doc.event.startsAt,
      endsAt: doc.event.endsAt,
      venueName: doc.event.venueName,
      city: doc.event.city,
    },
    seats: doc.seats.map((seat) => ({
      seatId: seat.seatId,
      sectionCode: seat.sectionCode,
      sectionName: seat.sectionName,
      sectionKind: seat.sectionKind,
      sectionIndex: seat.sectionIndex,
      row: seat.row,
      number: seat.number,
      category: seat.category,
      basePrice: seat.basePrice ?? seat.price,
      price: seat.price,
    })),
    currency: doc.currency,
    total: doc.total,
    status: doc.status,
    heldAt: doc.heldAt,
    expiresAt: doc.expiresAt,
    confirmedAt: doc.confirmedAt ?? null,
    cancelledAt: doc.cancelledAt ?? null,
    expiredAt: doc.expiredAt ?? null,
    version: doc.version,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoBookingRepository implements BookingRepository {
  async create(data: NewBooking): Promise<Booking> {
    const doc = await BookingModel.create({ ...data, version: 0 });
    return toBooking(doc.toObject<BookingDocument>());
  }

  async findById(id: string): Promise<Booking | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await BookingModel.findById(id).lean<BookingDocument>().exec();
    return doc ? toBooking(doc) : null;
  }

  async delete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const result = await BookingModel.deleteOne({ _id: id }).exec();
    return result.deletedCount === 1;
  }

  async listByUser(
    userId: string,
    page: PageRequest,
    statuses?: BookingStatus[],
  ): Promise<Page<Booking>> {
    if (!isValidObjectId(userId)) return { items: [], total: 0, ...page };
    const query: FilterQuery<BookingDocument> = { userId };
    if (statuses?.length) query.status = { $in: statuses };
    const [docs, total] = await Promise.all([
      BookingModel.find(query)
        .sort({ createdAt: -1, _id: -1 })
        .skip(pageOffset(page))
        .limit(page.limit)
        .lean<BookingDocument[]>()
        .exec(),
      BookingModel.countDocuments(query).exec(),
    ]);
    return { items: docs.map(toBooking), total, page: page.page, limit: page.limit };
  }

  async findActiveHold(userId: string, eventId: string, now: Date): Promise<Booking | null> {
    if (!isValidObjectId(userId) || !isValidObjectId(eventId)) return null;
    const doc = await BookingModel.findOne({
      userId,
      'event.id': eventId,
      status: BookingStatus.HELD,
      expiresAt: { $gt: now },
    })
      .lean<BookingDocument>()
      .exec();
    return doc ? toBooking(doc) : null;
  }

  async findExpiredHolds(now: Date, limit: number): Promise<Booking[]> {
    const docs = await BookingModel.find({
      status: BookingStatus.HELD,
      expiresAt: { $lte: now },
    })
      .sort({ expiresAt: 1 })
      .limit(limit)
      .lean<BookingDocument[]>()
      .exec();
    return docs.map(toBooking);
  }

  async transition(
    id: string,
    expectedVersion: number,
    patch: BookingPatch,
  ): Promise<Booking | null> {
    if (!isValidObjectId(id)) return null;
    // Compare-and-set on the version: the filter only matches if nobody has
    // changed the booking since it was read.
    const doc = await BookingModel.findOneAndUpdate(
      { _id: id, version: expectedVersion },
      { $set: patch, $inc: { version: 1 } },
      { new: true, runValidators: true },
    )
      .lean<BookingDocument>()
      .exec();
    return doc ? toBooking(doc) : null;
  }
}
