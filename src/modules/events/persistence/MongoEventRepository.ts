import type { FilterQuery, SortOrder } from 'mongoose';
import { isValidObjectId } from '../../../infrastructure/database/mongoErrors.js';
import { type Page, type PageRequest, pageOffset } from '../../../shared/http/pagination.js';
import { escapeRegex } from '../../../shared/utils/escapeRegex.js';
import { FIXED_PRICING } from '../../pricing/pricing.types.js';
import type { EventFilter, EventRepository, EventSort } from '../event.repository.js';
import {
  type Event,
  type EventPatch,
  type EventPricing,
  EventStatus,
  type NewEvent,
} from '../event.types.js';
import { type EventDocument, EventModel } from './event.model.js';

const SORTS: Readonly<Record<EventSort, Record<string, SortOrder>>> = {
  date: { startsAt: 1, _id: 1 },
  '-date': { startsAt: -1, _id: -1 },
  price: { priceFrom: 1, startsAt: 1, _id: 1 },
  '-price': { priceFrom: -1, startsAt: 1, _id: 1 },
  newest: { createdAt: -1, _id: -1 },
};

/**
 * Drops unset tiers that Mongoose materialises as `undefined`/`null`, and
 * gives events stored before dynamic pricing the fixed strategy.
 */
function cleanPricing(
  pricing: Partial<EventPricing> & Pick<EventPricing, 'currency' | 'tiers'>,
): EventPricing {
  const tiers = Object.fromEntries(
    Object.entries(pricing.tiers).filter(([, value]) => typeof value === 'number'),
  ) as EventPricing['tiers'];
  return { currency: pricing.currency, tiers, strategy: pricing.strategy ?? { ...FIXED_PRICING } };
}

function toEvent(doc: EventDocument): Event {
  return {
    id: doc._id.toHexString(),
    title: doc.title,
    description: doc.description,
    category: doc.category,
    status: doc.status,
    organizerId: doc.organizerId.toHexString(),
    venue: {
      id: doc.venue.id.toHexString(),
      name: doc.venue.name,
      city: doc.venue.city,
      layoutType: doc.venue.layoutType,
      capacity: doc.venue.capacity,
    },
    startsAt: doc.startsAt,
    endsAt: doc.endsAt,
    pricing: cleanPricing(doc.pricing),
    priceFrom: doc.priceFrom,
    imageUrl: doc.imageUrl ?? null,
    tags: doc.tags,
    publishedAt: doc.publishedAt ?? null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toQuery(filter: EventFilter): FilterQuery<EventDocument> | null {
  const query: FilterQuery<EventDocument> = {};
  if (filter.q) {
    const pattern = new RegExp(escapeRegex(filter.q), 'i');
    query.$or = [
      { title: pattern },
      { tags: pattern },
      { 'venue.name': pattern },
      { 'venue.city': pattern },
    ];
  }
  if (filter.categories?.length) query.category = { $in: filter.categories };
  if (filter.statuses?.length) query.status = { $in: filter.statuses };
  if (filter.city) query['venue.city'] = new RegExp(`^${escapeRegex(filter.city)}$`, 'i');
  if (filter.organizerId) {
    if (!isValidObjectId(filter.organizerId)) return null;
    query.organizerId = filter.organizerId;
  }
  if (filter.venueId) {
    if (!isValidObjectId(filter.venueId)) return null;
    query['venue.id'] = filter.venueId;
  }
  if (filter.from || filter.to) {
    query.startsAt = {
      ...(filter.from ? { $gte: filter.from } : {}),
      ...(filter.to ? { $lt: filter.to } : {}),
    };
  }
  if (filter.maxPrice !== undefined) query.priceFrom = { $lte: filter.maxPrice };
  return query;
}

export class MongoEventRepository implements EventRepository {
  async create(data: NewEvent): Promise<Event> {
    const doc = await EventModel.create(data);
    return toEvent(doc.toObject<EventDocument>());
  }

  async findById(id: string): Promise<Event | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await EventModel.findById(id).lean<EventDocument>().exec();
    return doc ? toEvent(doc) : null;
  }

  async list(filter: EventFilter, sort: EventSort, page: PageRequest): Promise<Page<Event>> {
    const query = toQuery(filter);
    if (!query) return { items: [], total: 0, page: page.page, limit: page.limit };
    const [docs, total] = await Promise.all([
      EventModel.find(query)
        .sort(SORTS[sort])
        .skip(pageOffset(page))
        .limit(page.limit)
        .lean<EventDocument[]>()
        .exec(),
      EventModel.countDocuments(query).exec(),
    ]);
    return { items: docs.map(toEvent), total, page: page.page, limit: page.limit };
  }

  async update(id: string, patch: EventPatch): Promise<Event | null> {
    if (!isValidObjectId(id)) return null;
    const doc = await EventModel.findByIdAndUpdate(
      id,
      { $set: patch },
      { new: true, runValidators: true },
    )
      .lean<EventDocument>()
      .exec();
    return doc ? toEvent(doc) : null;
  }

  async delete(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) return false;
    const result = await EventModel.deleteOne({ _id: id }).exec();
    return result.deletedCount === 1;
  }

  async findOverlapping(
    venueId: string,
    startsAt: Date,
    endsAt: Date,
    excludeId?: string,
  ): Promise<Event | null> {
    if (!isValidObjectId(venueId)) return null;
    const query: FilterQuery<EventDocument> = {
      'venue.id': venueId,
      status: { $ne: EventStatus.CANCELLED },
      // Half-open intervals overlap when each starts before the other ends.
      startsAt: { $lt: endsAt },
      endsAt: { $gt: startsAt },
    };
    if (excludeId && isValidObjectId(excludeId)) query._id = { $ne: excludeId };
    const doc = await EventModel.findOne(query).sort({ startsAt: 1 }).lean<EventDocument>().exec();
    return doc ? toEvent(doc) : null;
  }

  async countByVenue(venueId: string): Promise<number> {
    if (!isValidObjectId(venueId)) return 0;
    return EventModel.countDocuments({ 'venue.id': venueId }).exec();
  }
}
