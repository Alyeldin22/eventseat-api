import { type FilterQuery, Types } from 'mongoose';
import { isValidObjectId } from '../../../infrastructure/database/mongoErrors.js';
import { type Page, type PageRequest, pageOffset } from '../../../shared/http/pagination.js';
import type { TicketCounts, TicketListFilter, TicketRepository } from '../ticket.repository.js';
import { type NewTicket, type Ticket, TicketStatus } from '../ticket.types.js';
import { type TicketDocument, TicketModel } from './ticket.model.js';

function toTicket(doc: TicketDocument): Ticket {
  return {
    id: doc._id.toHexString(),
    bookingId: doc.bookingId.toHexString(),
    userId: doc.userId.toHexString(),
    event: {
      id: doc.event.id.toHexString(),
      title: doc.event.title,
      startsAt: doc.event.startsAt,
      endsAt: doc.event.endsAt,
      venueName: doc.event.venueName,
      city: doc.event.city,
    },
    seat: {
      seatId: doc.seat.seatId,
      sectionCode: doc.seat.sectionCode,
      sectionName: doc.seat.sectionName,
      sectionKind: doc.seat.sectionKind,
      sectionIndex: doc.seat.sectionIndex,
      row: doc.seat.row,
      number: doc.seat.number,
      category: doc.seat.category,
    },
    shortCode: doc.shortCode,
    status: doc.status,
    issuedAt: doc.issuedAt,
    checkedInAt: doc.checkedInAt ?? null,
    checkedInBy: doc.checkedInBy?.toHexString() ?? null,
    voidedAt: doc.voidedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class MongoTicketRepository implements TicketRepository {
  async createMany(tickets: NewTicket[]): Promise<Ticket[]> {
    if (tickets.length === 0) return [];
    // Ordered: the first duplicate stops the batch and surfaces as an
    // E11000 error; the service re-reads what exists and retries the rest.
    const docs = await TicketModel.insertMany(
      tickets.map((ticket) => ({ ...ticket, status: TicketStatus.VALID })),
      { ordered: true },
    );
    return docs.map((doc) => toTicket(doc.toObject<TicketDocument>()));
  }

  async findById(id: string): Promise<Ticket | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await TicketModel.findById(id).lean<TicketDocument>().exec();
    return doc ? toTicket(doc) : null;
  }

  async findByShortCode(eventId: string, shortCode: string): Promise<Ticket | null> {
    if (!isValidObjectId(eventId)) return null;
    const doc = await TicketModel.findOne({ 'event.id': eventId, shortCode })
      .lean<TicketDocument>()
      .exec();
    return doc ? toTicket(doc) : null;
  }

  async findByBooking(bookingId: string): Promise<Ticket[]> {
    if (!isValidObjectId(bookingId)) return [];
    const docs = await TicketModel.find({ bookingId })
      .sort({ 'seat.seatId': 1 })
      .lean<TicketDocument[]>()
      .exec();
    return docs.map(toTicket);
  }

  async listByUser(
    userId: string,
    page: PageRequest,
    filter: TicketListFilter = {},
  ): Promise<Page<Ticket>> {
    if (!isValidObjectId(userId)) return { items: [], total: 0, ...page };
    const query: FilterQuery<TicketDocument> = { userId };
    if (filter.statuses?.length) query.status = { $in: filter.statuses };
    if (filter.eventId) {
      if (!isValidObjectId(filter.eventId)) return { items: [], total: 0, ...page };
      query['event.id'] = filter.eventId;
    }
    const [docs, total] = await Promise.all([
      TicketModel.find(query)
        .sort({ 'event.startsAt': 1, bookingId: 1, 'seat.seatId': 1 })
        .skip(pageOffset(page))
        .limit(page.limit)
        .lean<TicketDocument[]>()
        .exec(),
      TicketModel.countDocuments(query).exec(),
    ]);
    return { items: docs.map(toTicket), total, page: page.page, limit: page.limit };
  }

  async checkIn(id: string, by: string, at: Date): Promise<Ticket | null> {
    if (!isValidObjectId(id)) return null;
    // Conditional on VALID: of two simultaneous scans only one matches.
    const doc = await TicketModel.findOneAndUpdate(
      { _id: id, status: TicketStatus.VALID },
      { $set: { status: TicketStatus.CHECKED_IN, checkedInAt: at, checkedInBy: by } },
      { new: true },
    )
      .lean<TicketDocument>()
      .exec();
    return doc ? toTicket(doc) : null;
  }

  async voidByBooking(bookingId: string, at: Date): Promise<number> {
    if (!isValidObjectId(bookingId)) return 0;
    const result = await TicketModel.updateMany(
      { bookingId, status: TicketStatus.VALID },
      { $set: { status: TicketStatus.VOID, voidedAt: at } },
    ).exec();
    return result.modifiedCount;
  }

  async countByStatus(eventId: string): Promise<TicketCounts> {
    const counts: TicketCounts = { VALID: 0, CHECKED_IN: 0, VOID: 0 };
    if (!isValidObjectId(eventId)) return counts;
    const rows = await TicketModel.aggregate<{ _id: TicketStatus; count: number }>([
      { $match: { 'event.id': new Types.ObjectId(eventId) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]).exec();
    for (const row of rows) counts[row._id] = row.count;
    return counts;
  }
}
